from __future__ import annotations

import secrets
from datetime import datetime
from typing import Any, Optional

from fastapi import APIRouter, Depends, File, Form, HTTPException, Query, UploadFile
from fastapi.concurrency import run_in_threadpool
from fastapi.responses import HTMLResponse
from sqlalchemy.orm import Session

from app.database import get_db
from app.models import Farm, FarmHelper, PlanTask, Plot, SeasonPlan, SoilTest, User
from app.schemas import PivotRequest, PlanTaskOut, SeasonPlanCreate, SeasonPlanOut
from app.security import get_current_user
from app.services.formatting import litres_text, today_in_india
from app.services.pivot_engine import add_disease_task
from app.services.rules_engine import fit_to_today, for_sowing, generate_plan_tasks, load_crop, possible_sowing_date
from app.services.share_page import render_checklist, render_missing
from app.services.storage import save_photo
from app.services.weather_moves import apply_weather_moves, current_plans, forecast_is_usable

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
    plans = current_plans(db, farm_id)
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

    plot = None
    if payload.plot_id:
        plot = db.query(Plot).filter(Plot.id == payload.plot_id, Plot.farm_id == farm.id).first()
        if not plot:
            raise HTTPException(status_code=404, detail="Plot not found.")
    area_ha = payload.area_ha or (plot.area_ha if plot else 0) or farm.area_ha or 1.0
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

    today = today_in_india()
    sowing_date = possible_sowing_date(crop_rule, payload.sowing_date, today)
    crop_rule = for_sowing(crop_rule, sowing_date)
    summary, task_dicts = generate_plan_tasks(
        crop_rule=crop_rule,
        sowing_date=sowing_date,
        area_ha=area_ha,
        soil_test=soil_dict,
        farming_method=payload.farming_method,
    )
    fit_to_today(task_dicts, sowing_date, today)

    plan = SeasonPlan(
        farm_id=farm.id,
        plot_id=payload.plot_id,
        crop_id=crop_rule["crop_id"],
        crop_name=crop_rule["name"]["en"],
        sowing_date=sowing_date,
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

    if payload.event_type == "disease":
        return add_disease_task(db, plan, payload.disease_name)

    farm = plan.farm
    if not forecast_is_usable(farm):
        return {
            "event_type": "none",
            "moved_count": 0,
            "message": "No fresh live forecast, so no tasks were moved. Refresh the weather, then try again.",
        }
    return apply_weather_moves(db, farm, [plan], payload.language)


def _task_i_may_do(db: Session, task_id: int, user: User) -> tuple[PlanTask, Optional[FarmHelper]]:
    """The farmer's own job, or one that was given to this person after they said yes."""
    task = db.query(PlanTask).filter(PlanTask.id == task_id).first()
    if not task:
        raise HTTPException(status_code=404, detail="Task not found.")
    if task.helper_id:
        helper = db.query(FarmHelper).filter(FarmHelper.id == task.helper_id, FarmHelper.user_id == user.id, FarmHelper.status == "yes").first()
        if helper:
            return task, helper
    _owned_farm(db, task.plan.farm_id, user.id)
    return task, None


@router.post("/tasks/{task_id}/complete", response_model=PlanTaskOut)
async def complete_task(
    task_id: int,
    completed_by: str = Form(default="Farmer"),
    photo: Optional[UploadFile] = File(default=None),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    task, helper = _task_i_may_do(db, task_id, current_user)

    if photo and photo.filename:
        data = await photo.read()
        task.proof_photo_url = await run_in_threadpool(save_photo, data, photo.filename, "task_proofs")

    task.status = "done"
    task.completed_at = datetime.utcnow()
    task.completed_by = helper.name if helper else completed_by.strip() or current_user.name
    db.commit()
    db.refresh(task)
    return task


@router.post("/tasks/{task_id}/reopen", response_model=PlanTaskOut)
def reopen_task(
    task_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    task, _ = _task_i_may_do(db, task_id, current_user)
    task.status = "pending"
    task.completed_at = None
    task.completed_by = None
    db.commit()
    db.refresh(task)
    return task


def _quantity_text(task: PlanTask, lang: str) -> str:
    litres = (task.quantity_breakdown or {}).get("liters_total")
    return litres_text(litres, lang) if litres else task.quantity_text  # older plans saved water in mm


def _shared_checklist(db: Session, share_token: str, lang: str = "en") -> Optional[dict[str, Any]]:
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
                "quantity_text": _quantity_text(t, lang),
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
    data = _shared_checklist(db, share_token, lang)
    if not data:
        return HTMLResponse(render_missing(lang), status_code=404)
    return HTMLResponse(render_checklist(data, lang))
