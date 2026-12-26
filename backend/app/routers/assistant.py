from fastapi import APIRouter, Depends, HTTPException
from fastapi.concurrency import run_in_threadpool
from sqlalchemy.orm import Session

from app.database import get_db
from app.models import Farm, PlanTask, SoilTest, User
from app.schemas import AssistantRequest
from app.security import get_current_user
from app.services.ai_service import answer_farm_question
from app.services.formatting import today_in_india
from app.services.market_service import markets_for
from app.services.price_talk import talk_about_prices
from app.services.rules_engine import load_crop
from app.services.weather_moves import current_plans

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

    lang = payload.language
    price_answer = await talk_about_prices(db, farm, payload.message, lang, payload.asked and payload.asked.model_dump())
    if price_answer:
        return {**price_answer, "data_label": "SAVED_PRICES", "language": lang}

    today = today_in_india()
    plans = current_plans(db, farm.id)
    names = {p.id: load_crop(p.crop_id)["name"][lang] for p in plans}
    jobs = (
        db.query(PlanTask)
        .filter(PlanTask.plan_id.in_(names), PlanTask.status == "pending")
        .order_by(PlanTask.due_date, PlanTask.id)
        .limit(6)
        .all()
    )
    today_tasks = [
        {
            "crop": names[r.plan_id],
            "title": r.title_i18n.get(lang, r.title),
            "due_date": str(r.due_date),
            "quantity_text": r.quantity_text,
            "is_today": r.due_date <= today,
        }
        for r in jobs
    ]
    prices = []
    for crop_id in dict.fromkeys(p.crop_id for p in plans):
        prices += [
            {
                "crop": load_crop(crop_id)["name"][lang],
                "market": m["mandi_name"],
                "distance_km": m["distance_km"],
                "price_inr_per_quintal": m["modal_price_inr_per_qtl"],
                **({"price_after_transport_inr_per_quintal": m["net_price_inr_per_qtl"]} if m["transport_cost_per_qtl"] is not None else {}),
                "price_date": m["price_date"],
                "is_sample_not_real": m["is_sample"],
            }
            for m in (await run_in_threadpool(markets_for, db, crop_id, farm))[:3]
        ]

    latest_soil = (
        db.query(SoilTest)
        .filter(SoilTest.farm_id == farm.id)
        .order_by(SoilTest.tested_on.desc())
        .first()
    )
    env = farm.env_snapshot or {}
    if env.get("data_label") != "LIVE":
        env = {}  # sample weather must not be told as real

    def from_today(days: list[dict]) -> list[dict]:
        return [d for d in days if d["date"] >= str(today)]

    context = {
        "farm_name": farm.name,
        "village": farm.village,
        "area_ha": farm.area_ha,
        "soil_type": farm.soil_type,
        "water_source": farm.water_source,
        "water_near_farm": [lm.label for lm in farm.landmarks if lm.kind in ("pond", "river", "canal", "water")],
        "latest_soil": {
            "ph": latest_soil.ph,
            "n": latest_soil.nitrogen_kg_ha,
            "p": latest_soil.phosphorus_kg_ha,
            "k": latest_soil.potassium_kg_ha,
        }
        if latest_soil
        else None,
        "weather_current": env.get("current", {}),
        "weather_next_days": from_today(env.get("forecast_5d", [])),
        "weather_dangers_now": env.get("dangers", []),
        "good_days_for_work": from_today(env.get("good_days", [])),
        "active_plan_summary": {
            "crop_name": names[plans[0].id],
            "sowing_date": str(plans[0].sowing_date),
            "quantities_summary": plans[0].quantities_summary,
        }
        if plans
        else {},
        "today": f"{today:%A} {today}",
        "today_tasks": today_tasks,
        "market_prices_best_first": prices,
    }
    return await answer_farm_question(message=payload.message, context=context, language=payload.language)
