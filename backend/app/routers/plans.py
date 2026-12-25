from __future__ import annotations

import secrets
from datetime import datetime, timedelta
from typing import Any, Optional

from fastapi import APIRouter, Depends, File, Form, HTTPException, Query, UploadFile
from fastapi.concurrency import run_in_threadpool
from fastapi.responses import HTMLResponse
from sqlalchemy.orm import Session

from app.database import get_db
from app.models import Farm, PlanTask, SeasonPlan, SoilTest, User
from app.schemas import PivotRequest, PlanTaskOut, SeasonPlanCreate, SeasonPlanOut
from app.security import get_current_user
from app.services.pivot_engine import apply_pivot
from app.services.rules_engine import generate_plan_tasks, load_crop
from app.services.share_page import render_checklist, render_missing
from app.services.storage import save_photo

router = APIRouter(tags=["Season Plans & Tasks"])
share_router = APIRouter(tags=["Shared Checklist Page"])


def _owned_farm(db: Session, farm_id: int, user_id: int) -> Farm:
    farm = db.query(Farm).filter(Farm.id == farm_id, Farm.user_id == user_id).first()
    if not farm:
        raise HTTPException(status_code=404, detail="Farm not found.")
    return farm


@router.get("/farms/{farm_id}/plans", response_model=list[SeasonPlanOut])
def list_plans(farm_id: int, db: Session = Depends(get_db), current_user: User = Depends(get_current_user)):
    _owned_farm(db, farm_id, current_user.id)
    plans = db.query(SeasonPlan).filter(SeasonPlan.farm_id == farm_id).order_by(SeasonPlan.created_at.desc()).all()
    for p in plans:
        p.tasks.sort(key=lambda t: (t.due_date, t.priority != "urgent", t.id))
    return plans


@router.post("/farms/{farm_id}/plans", response_model=SeasonPlanOut, status_code=201)
def create_plan(
    farm_id: int,
    payload: SeasonPlanCreate,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    farm = _owned_farm(db, farm_id, current_user.id)
    try:
        crop_rule = load_crop(payload.crop_id)
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))

    area_ha = payload.area_ha or (farm.area_ha if farm.area_ha > 0 else 1.0)
    soil = None
    if payload.soil_test_id:
        soil = db.query(SoilTest).filter(SoilTest.id == payload.soil_test_id, SoilTest.farm_id == farm.id).first()
    if not soil:
        soil = (
            db.query(SoilTest)
            .filter(SoilTest.farm_id == farm.id)
            .order_by(SoilTest.tested_on.desc(), SoilTest.id.desc())
            .first()
        )
    soil_dict = (
        {
            "ph": soil.ph,
            "nitrogen_kg_ha": soil.nitrogen_kg_ha,
            "phosphorus_kg_ha": soil.phosphorus_kg_ha,
            "potassium_kg_ha": soil.potassium_kg_ha,
        }
        if soil
        else None
    )

    summary, task_dicts = generate_plan_tasks(
        crop_rule=crop_rule,
        sowing_date=payload.sowing_date,
        area_ha=area_ha,
        soil_test=soil_dict,
        farming_method=payload.farming_method,
    )

    plan = SeasonPlan(
        farm_id=farm.id,
        plot_id=payload.plot_id,
        crop_id=crop_rule["crop_id"],
        crop_name=crop_rule["name"]["en"],
        sowing_date=payload.sowing_date,
        area_ha=round(area_ha, 4),
        soil_test_id=soil.id if soil else None,
        farming_method=payload.farming_method,
        rule_source=crop_rule["source"],
        quantities_summary=summary,
        share_token=secrets.token_urlsafe(18),
        status="active",
    )
    db.add(plan)
    db.flush()

    for td in task_dicts:
        db.add(PlanTask(plan_id=plan.id, **td))

    db.commit()
    db.refresh(plan)
    plan.tasks.sort(key=lambda t: (t.due_date, t.id))
    return plan


@router.post("/plans/{plan_id}/pivot")
def trigger_pivot(
    plan_id: int,
    payload: PivotRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    plan = db.query(SeasonPlan).filter(SeasonPlan.id == plan_id).first()
    if not plan:
        raise HTTPException(status_code=404, detail="Plan not found.")
    _owned_farm(db, plan.farm_id, current_user.id)

    event_type = payload.event_type
    rain_mm = payload.rain_mm
    max_temp_c = payload.max_temp_c
    if event_type == "auto_weather":
        farm = db.query(Farm).filter(Farm.id == plan.farm_id).first()
        env = (farm.env_snapshot or {}) if farm else {}
        is_fresh = farm and farm.env_updated_at and datetime.utcnow() - farm.env_updated_at < timedelta(hours=24)
        if env.get("data_label") != "LIVE" or not is_fresh:
            return {
                "event_type": "none",
                "moved_count": 0,
                "message": "No fresh live forecast, so no tasks were moved. Refresh the weather on the Soil & Water page, then try again.",
            }
        fc = env.get("forecast_5d", [])
        heavy_rain = next((d for d in fc if (d.get("rain_mm") or 0) >= 8), None)
        hot_day = next((d for d in fc if (d.get("temp_max_c") or 0) >= 36), None)
        if heavy_rain:
            event_type = "rain"
            rain_mm = float(heavy_rain["rain_mm"])
        elif hot_day:
            event_type = "heat"
            max_temp_c = float(hot_day["temp_max_c"])
        else:
            return {"event_type": "none", "moved_count": 0, "message": "Weather looks calm! No schedule pivot needed today."}

    return apply_pivot(
        db=db,
        plan=plan,
        event_type=event_type,
        rain_mm=rain_mm,
        max_temp_c=max_temp_c,
        disease_name=payload.disease_name,
        shift_days=payload.shift_days,
    )


@router.post("/tasks/{task_id}/complete", response_model=PlanTaskOut)
async def complete_task(
    task_id: int,
    completed_by: str = Form(default="Farmer"),
    photo: Optional[UploadFile] = File(default=None),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    task = db.query(PlanTask).filter(PlanTask.id == task_id).first()
    if not task:
        raise HTTPException(status_code=404, detail="Task not found.")
    plan = db.query(SeasonPlan).filter(SeasonPlan.id == task.plan_id).first()
    _owned_farm(db, plan.farm_id, current_user.id)

    if photo and photo.filename:
        data = await photo.read()
        task.proof_photo_url = await run_in_threadpool(save_photo, data, photo.filename, "task_proofs")

    task.status = "done"
    task.completed_at = datetime.utcnow()
    task.completed_by = completed_by.strip() or current_user.name
    db.commit()
    db.refresh(task)
    return task


@router.post("/tasks/{task_id}/reopen", response_model=PlanTaskOut)
def reopen_task(
    task_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    task = db.query(PlanTask).filter(PlanTask.id == task_id).first()
    if not task:
        raise HTTPException(status_code=404, detail="Task not found.")
    plan = db.query(SeasonPlan).filter(SeasonPlan.id == task.plan_id).first()
    _owned_farm(db, plan.farm_id, current_user.id)
    task.status = "pending"
    task.completed_at = None
    db.commit()
    db.refresh(task)
    return task


def _shared_checklist(db: Session, share_token: str) -> Optional[dict[str, Any]]:
    plan = db.query(SeasonPlan).filter(SeasonPlan.share_token == share_token).first()
    if not plan:
        return None
    farm = db.query(Farm).filter(Farm.id == plan.farm_id).first()
    tasks = db.query(PlanTask).filter(PlanTask.plan_id == plan.id).order_by(PlanTask.due_date.asc(), PlanTask.id.asc()).all()
    return {
        "farm_name": farm.name if farm else "Farm",
        "village": farm.village if farm else "",
        "crop_name": plan.crop_name,
        "sowing_date": str(plan.sowing_date),
        "area_ha": plan.area_ha,
        "farming_method": plan.farming_method,
        "rule_source": plan.rule_source,
        "read_only": True,
        "tasks": [
            {
                "id": t.id,
                "due_date": str(t.due_date),
                "category": t.category,
                "title": t.title,
                "title_i18n": t.title_i18n,
                "description": t.description,
                "description_i18n": t.description_i18n,
                "quantity_text": t.quantity_text,
                "status": t.status,
                "moved_reason": t.moved_reason,
                "priority": t.priority,
                "is_organic": t.is_organic,
            }
            for t in tasks
        ],
    }


@router.get("/shared/{share_token}")
def get_shared_tasks(share_token: str, db: Session = Depends(get_db)):
    """Public read-only no-login endpoint for family/workers."""
    data = _shared_checklist(db, share_token)
    if not data:
        raise HTTPException(status_code=404, detail="Share link not found or expired.")
    return data


@share_router.get("/share/{share_token}", response_class=HTMLResponse)
def shared_tasks_page(
    share_token: str,
    lang: str = Query(default="en", pattern="^(en|gu|hi)$"),
    db: Session = Depends(get_db),
):
    """The page a shared link opens in any browser. Served here because the APK has no public web address."""
    data = _shared_checklist(db, share_token)
    if not data:
        return HTMLResponse(render_missing(lang), status_code=404)
    return HTMLResponse(render_checklist(data, lang))
