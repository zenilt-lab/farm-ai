from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session

from app.database import get_db
from app.models import Farm, PlanTask, SeasonPlan, SoilTest, User
from app.schemas import AssistantRequest
from app.security import get_current_user
from app.services.ai_service import answer_farm_question
from app.services.formatting import today_in_india

router = APIRouter(prefix="/assistant", tags=["Voice & Chat Assistant"])


@router.post("/ask")
async def ask_assistant(
    payload: AssistantRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    farm = db.query(Farm).filter(Farm.id == payload.farm_id, Farm.user_id == current_user.id).first()
    if not farm:
        raise HTTPException(status_code=404, detail="Farm not found.")

    active_plan = (
        db.query(SeasonPlan)
        .filter(SeasonPlan.farm_id == farm.id, SeasonPlan.status == "active")
        .order_by(SeasonPlan.created_at.desc())
        .first()
    )
    today_tasks = []
    plan_summary = {}
    if active_plan:
        plan_summary = {
            "crop_name": active_plan.crop_name,
            "sowing_date": str(active_plan.sowing_date),
            "quantities_summary": active_plan.quantities_summary,
        }
        rows = (
            db.query(PlanTask)
            .filter(PlanTask.plan_id == active_plan.id, PlanTask.status == "pending")
            .order_by(PlanTask.due_date.asc())
            .limit(4)
            .all()
        )
        today_tasks = [
            {
                "title": r.title,
                "due_date": str(r.due_date),
                "quantity_text": r.quantity_text,
                "is_today": r.due_date <= today_in_india(),
            }
            for r in rows
        ]

    latest_soil = (
        db.query(SoilTest)
        .filter(SoilTest.farm_id == farm.id)
        .order_by(SoilTest.tested_on.desc())
        .first()
    )
    context = {
        "farm_name": farm.name,
        "village": farm.village,
        "area_ha": farm.area_ha,
        "soil_type": farm.soil_type,
        "water_source": farm.water_source,
        "latest_soil": {
            "ph": latest_soil.ph,
            "n": latest_soil.nitrogen_kg_ha,
            "p": latest_soil.phosphorus_kg_ha,
            "k": latest_soil.potassium_kg_ha,
        }
        if latest_soil
        else None,
        "weather_current": (farm.env_snapshot or {}).get("current", {}),
        "active_plan_summary": plan_summary,
        "today_tasks": today_tasks,
    }
    return await answer_farm_question(message=payload.message, context=context, language=payload.language)
