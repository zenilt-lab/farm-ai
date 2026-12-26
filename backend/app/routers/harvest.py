from __future__ import annotations

from datetime import datetime, timedelta, timezone
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy.orm import Session

from app.database import get_db
from app.models import Farm, SeasonPlan, User
from app.schemas import CostsUpdate
from app.security import get_current_user
from app.services.market_service import estimate_harvest_and_mandis
from app.services.price_crops import price_crops
from app.services.own_costs import save_crop, save_transport

router = APIRouter(prefix="/farms/{farm_id}", tags=["Harvest, Mandis & Monitoring"])


def _owned_farm(db: Session, farm_id: int, user_id: int) -> Farm:
    farm = db.query(Farm).filter(Farm.id == farm_id, Farm.user_id == user_id).first()
    if not farm:
        raise HTTPException(status_code=404, detail="Farm not found.")
    return farm


@router.get("/harvest-estimate")
def harvest_estimate(
    farm_id: int,
    crop_id: str = Query(default="wheat"),
    area_ha: Optional[float] = Query(default=None, gt=0),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    farm = _owned_farm(db, farm_id, current_user.id)
    if crop_id not in price_crops():
        raise HTTPException(status_code=404, detail="Unknown crop.")
    eff_area = area_ha or (farm.area_ha if farm.area_ha > 0 else 1.0)
    planted = (
        db.query(SeasonPlan).filter(SeasonPlan.farm_id == farm.id, SeasonPlan.crop_id == crop_id).order_by(SeasonPlan.id.desc()).first()
    )
    return estimate_harvest_and_mandis(
        db,
        crop_id=crop_id,
        area_ha=eff_area,
        farm=farm,
        method=planted.farming_method if planted else "drip",
        sowing_date=planted.sowing_date if planted else None,
    )


@router.put("/costs")
def update_costs(
    farm_id: int,
    payload: CostsUpdate,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """The farmer's real transport, costs and last harvest. They replace the usual numbers everywhere."""
    farm = _owned_farm(db, farm_id, current_user.id)
    try:
        if payload.transport:
            save_transport(farm, payload.transport)
        if payload.crop:
            save_crop(farm, payload.crop)
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))
    db.commit()
    return farm.own_costs or {}


@router.get("/plot-health")
def plot_health(
    farm_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Satellite NDVI & simulated polyhouse readings clearly labelled as SIMULATED until live APIs wired."""
    farm = _owned_farm(db, farm_id, current_user.id)
    now = datetime.now(timezone.utc)
    plots = farm.plots or []
    ndvi_items = []
    for idx, p in enumerate(plots):
        val = round(0.62 + (idx % 3) * 0.08, 2)
        ndvi_items.append(
            {
                "plot_id": p.id,
                "plot_name": p.name,
                "ndvi": val,
                "status": "Healthy" if val >= 0.65 else "Watch moisture",
                "farming_method": p.farming_method,
            }
        )
    if not ndvi_items:
        ndvi_items.append({"plot_id": None, "plot_name": farm.name, "ndvi": 0.68, "status": "Healthy", "farming_method": "drip"})

    # 12-hour simulated polyhouse sensor series
    sensors = [
        {
            "time": (now - timedelta(hours=11 - i)).strftime("%H:00"),
            "temp_c": round(24.5 + (i % 6) * 1.1, 1),
            "humidity_pct": round(68 - (i % 5) * 3.2, 1),
            "soil_moisture_pct": round(52 + (i % 4) * 2.5, 1),
        }
        for i in range(12)
    ]

    return {
        "data_label": "SIMULATED",
        "source": "Simulated NDVI & Polyhouse Sensor Preview (label clearly shown to farmer)",
        "updated_at": now.isoformat(),
        "plots_ndvi": ndvi_items,
        "polyhouse_readings": sensors,
    }
