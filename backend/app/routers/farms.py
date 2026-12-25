from __future__ import annotations

from datetime import datetime
from typing import Optional

from fastapi import APIRouter, Depends, File, HTTPException, Query, UploadFile
from sqlalchemy.orm import Session

from app.database import get_db
from app.models import Farm, Landmark, Plot, User
from app.schemas import LANG_PATTERN, FarmCreate, FarmOut, FarmUpdate, ForecastIn, LandmarkCreate, LandmarkOut, PlotCreate, PlotOut, PlotUpdate
from app.security import get_current_user
from app.services.geometry import calculate_polygon_metrics, centroid, leaves_area
from app.services.storage import save_photo
from app.services.weather_moves import (
    apply_weather_moves,
    current_plans,
    forecast_is_usable,
    planned_moves,
    record_weather_alerts,
    risky_days,
    save_phone_alerts,
)
from app.services.weather_service import build_live_snapshot, fetch_farm_environment

router = APIRouter(prefix="/farms", tags=["Farms"])


_SAME_WEATHER_DEG = 0.05  # about 5 km


def _owned_farm(db: Session, farm_id: int, user_id: int) -> Farm:
    farm = db.query(Farm).filter(Farm.id == farm_id, Farm.user_id == user_id).first()
    if not farm:
        raise HTTPException(status_code=404, detail="Farm not found.")
    return farm


def _save_environment(db: Session, farm: Farm, env: dict) -> dict:
    farm.env_snapshot = env
    farm.elevation_m = env.get("elevation_m")
    farm.env_updated_at = datetime.utcnow()
    db.commit()
    return env


@router.get("", response_model=list[FarmOut])
def list_farms(db: Session = Depends(get_db), current_user: User = Depends(get_current_user)):
    return db.query(Farm).filter(Farm.user_id == current_user.id).order_by(Farm.created_at.desc()).all()


@router.post("", response_model=FarmOut, status_code=201)
def create_farm(
    payload: FarmCreate,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    metrics = calculate_polygon_metrics(payload.boundary_geojson)
    lat, lng = payload.latitude, payload.longitude
    c = centroid(payload.boundary_geojson)
    if c and payload.boundary_geojson:
        lat, lng = c

    farm = Farm(
        user_id=current_user.id,
        name=payload.name.strip(),
        village=payload.village.strip(),
        district=payload.district.strip(),
        state=payload.state.strip(),
        latitude=lat,
        longitude=lng,
        boundary_geojson=payload.boundary_geojson,
        mapping_method=payload.mapping_method,
        area_ha=metrics["area_ha"],
        perimeter_m=metrics["perimeter_m"],
        soil_type=payload.soil_type,
        water_source=payload.water_source,
        water_availability=payload.water_availability,
        setup_step=1,
    )
    db.add(farm)
    db.commit()
    db.refresh(farm)
    return farm


@router.get("/{farm_id}", response_model=FarmOut)
def get_farm(farm_id: int, db: Session = Depends(get_db), current_user: User = Depends(get_current_user)):
    return _owned_farm(db, farm_id, current_user.id)


@router.patch("/{farm_id}", response_model=FarmOut)
def update_farm(
    farm_id: int,
    payload: FarmUpdate,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    farm = _owned_farm(db, farm_id, current_user.id)
    data = payload.model_dump(exclude_unset=True)
    for k, v in data.items():
        setattr(farm, k, v)
    if "boundary_geojson" in data and data["boundary_geojson"] is not None:
        metrics = calculate_polygon_metrics(data["boundary_geojson"])
        farm.area_ha = metrics["area_ha"]
        farm.perimeter_m = metrics["perimeter_m"]
        c = centroid(data["boundary_geojson"])
        if c:
            moved_far = abs(farm.latitude - c[0]) > _SAME_WEATHER_DEG or abs(farm.longitude - c[1]) > _SAME_WEATHER_DEG
            farm.latitude, farm.longitude = c
            if moved_far:
                farm.env_snapshot, farm.env_updated_at = {}, None  # that forecast was for another place
    db.commit()
    db.refresh(farm)
    return farm


@router.delete("/{farm_id}", status_code=204)
def delete_farm(farm_id: int, db: Session = Depends(get_db), current_user: User = Depends(get_current_user)):
    farm = _owned_farm(db, farm_id, current_user.id)
    db.delete(farm)
    db.commit()
    return None


@router.post("/{farm_id}/land-plan", response_model=FarmOut)
def upload_land_plan(
    farm_id: int,
    file: UploadFile = File(...),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    farm = _owned_farm(db, farm_id, current_user.id)
    farm.land_plan_photo_url = save_photo(file.file.read(), file.filename, "land_plans")
    db.commit()
    db.refresh(farm)
    return farm


@router.get("/{farm_id}/environment")
async def get_farm_environment(
    farm_id: int,
    refresh: bool = False,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    farm = _owned_farm(db, farm_id, current_user.id)
    if not refresh and farm.env_snapshot and farm.env_snapshot.get("forecast_5d"):
        return farm.env_snapshot
    env = await fetch_farm_environment(farm.latitude, farm.longitude)
    if env["data_label"] != "LIVE" and (farm.env_snapshot or {}).get("data_label") == "LIVE":
        return farm.env_snapshot  # an older real forecast (shown with its time) beats a sample one
    return _save_environment(db, farm, env)


@router.post("/{farm_id}/environment")
def save_farm_environment(
    farm_id: int,
    payload: ForecastIn,
    lang: str = Query(default="en", pattern=LANG_PATTERN),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Saves a forecast the phone fetched itself, because Open-Meteo rate-limits shared server addresses."""
    farm = _owned_farm(db, farm_id, current_user.id)
    data = payload.model_dump(mode="json")
    env = _save_environment(db, farm, build_live_snapshot(data))
    if payload.alerts is None:
        record_weather_alerts(db, farm, lang)
    else:
        save_phone_alerts(db, farm, data["alerts"])
    return env


@router.get("/{farm_id}/weather-moves")
def preview_weather_moves(
    farm_id: int,
    lang: str = Query(default="en", pattern=LANG_PATTERN),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Jobs that should wait because of the forecast. Nothing changes until the farmer agrees."""
    farm = _owned_farm(db, farm_id, current_user.id)
    if not forecast_is_usable(farm):
        return []
    days = risky_days(farm.env_snapshot)
    return [
        {"task_id": m.task.id, "title_i18n": m.task.title_i18n, "from": m.task.due_date, "to": m.new_date, "reason": m.reason}
        for plan in current_plans(db, farm.id)
        for m in planned_moves(plan.tasks, days, lang)
    ]


@router.post("/{farm_id}/weather-moves")
def accept_weather_moves(
    farm_id: int,
    lang: str = Query(default="en", pattern=LANG_PATTERN),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    farm = _owned_farm(db, farm_id, current_user.id)
    if not forecast_is_usable(farm):
        raise HTTPException(status_code=409, detail="No fresh live forecast, so no jobs were moved.")
    return apply_weather_moves(db, farm, current_plans(db, farm.id), lang)


def _check_plot_is_in_farm(farm: Farm, border: list[list[float]]) -> None:
    if len(farm.boundary_geojson or []) >= 3 and leaves_area(border, farm.boundary_geojson):
        raise HTTPException(status_code=400, detail="This plot goes outside your farm. Move its corners inside.")


@router.post("/{farm_id}/plots", response_model=PlotOut, status_code=201)
def add_plot(
    farm_id: int,
    payload: PlotCreate,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    farm = _owned_farm(db, farm_id, current_user.id)
    _check_plot_is_in_farm(farm, payload.boundary_geojson)
    plot = Plot(
        farm_id=farm.id,
        name=payload.name.strip(),
        boundary_geojson=payload.boundary_geojson,
        area_ha=calculate_polygon_metrics(payload.boundary_geojson)["area_ha"],
        farming_method=payload.farming_method,
        current_crop_id=payload.current_crop_id,
        notes=payload.notes,
    )
    db.add(plot)
    db.commit()
    db.refresh(plot)
    return plot


@router.patch("/{farm_id}/plots/{plot_id}", response_model=PlotOut)
def update_plot(
    farm_id: int,
    plot_id: int,
    payload: PlotUpdate,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    farm = _owned_farm(db, farm_id, current_user.id)
    plot = db.query(Plot).filter(Plot.id == plot_id, Plot.farm_id == farm.id).first()
    if not plot:
        raise HTTPException(status_code=404, detail="Plot not found.")
    if payload.boundary_geojson:
        _check_plot_is_in_farm(farm, payload.boundary_geojson)
    for key, value in payload.model_dump(exclude_unset=True, exclude_none=True).items():
        setattr(plot, key, value)
    if payload.boundary_geojson:
        plot.area_ha = calculate_polygon_metrics(payload.boundary_geojson)["area_ha"]
    db.commit()
    db.refresh(plot)
    return plot


@router.delete("/{farm_id}/plots/{plot_id}", status_code=204)
def delete_plot(
    farm_id: int,
    plot_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    farm = _owned_farm(db, farm_id, current_user.id)
    plot = db.query(Plot).filter(Plot.id == plot_id, Plot.farm_id == farm.id).first()
    if not plot:
        raise HTTPException(status_code=404, detail="Plot not found.")
    db.delete(plot)
    db.commit()
    return None


@router.post("/{farm_id}/landmarks", response_model=LandmarkOut, status_code=201)
def add_landmark(
    farm_id: int,
    payload: LandmarkCreate,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    farm = _owned_farm(db, farm_id, current_user.id)
    lm = Landmark(
        farm_id=farm.id,
        kind=payload.kind,
        label=payload.label.strip(),
        latitude=payload.latitude,
        longitude=payload.longitude,
        notes=payload.notes,
    )
    db.add(lm)
    db.commit()
    db.refresh(lm)
    return lm


@router.post("/{farm_id}/landmarks/{landmark_id}/photo", response_model=LandmarkOut)
def upload_landmark_photo(
    farm_id: int,
    landmark_id: int,
    file: UploadFile = File(...),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    farm = _owned_farm(db, farm_id, current_user.id)
    lm = db.query(Landmark).filter(Landmark.id == landmark_id, Landmark.farm_id == farm.id).first()
    if not lm:
        raise HTTPException(status_code=404, detail="Landmark not found.")
    lm.photo_url = save_photo(file.file.read(), file.filename, "landmarks")
    db.commit()
    db.refresh(lm)
    return lm


@router.delete("/{farm_id}/landmarks/{landmark_id}", status_code=204)
def delete_landmark(
    farm_id: int,
    landmark_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    farm = _owned_farm(db, farm_id, current_user.id)
    lm = db.query(Landmark).filter(Landmark.id == landmark_id, Landmark.farm_id == farm.id).first()
    if not lm:
        raise HTTPException(status_code=404, detail="Landmark not found.")
    db.delete(lm)
    db.commit()
    return None
