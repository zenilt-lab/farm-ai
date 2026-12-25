from __future__ import annotations

from datetime import date
from typing import Optional
from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy.orm import Session

from app.database import get_db
from app.models import Farm, SoilTest, User
from app.security import get_current_user
from app.services.ai_service import explain_crop_simple
from app.services.formatting import today_in_india
from app.services.market_service import income_price, markets_for, rent_for
from app.services.rules_engine import evaluate_crop_fit, load_all_crops, possible_sowing_date

router = APIRouter(prefix="/crops", tags=["Crops"])


@router.get("")
def list_crops():
    crops = load_all_crops()
    return [
        {
            "crop_id": c["crop_id"],
            "name": c["name"],
            "season": c["season"],
            "duration_days": c["duration_days"],
            "water_need_mm": c["water_need_mm"],
            "water_level": c["water_level"],
            "risk_base": c["risk_base"],
            "source": c["source"],
        }
        for c in crops.values()
    ]


@router.get("/recommendations")
def recommend_crops(
    farm_id: int = Query(...),
    area_ha: Optional[float] = Query(default=None, gt=0),
    farming_method: str = Query(default="drip"),
    sowing_date: Optional[date] = Query(default=None),
    language: str = Query(default="en", pattern="^(en|gu|hi)$"),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    farm = db.query(Farm).filter(Farm.id == farm_id, Farm.user_id == current_user.id).first()
    if not farm:
        raise HTTPException(status_code=404, detail="Farm not found.")

    eff_area = area_ha or (farm.area_ha if farm.area_ha > 0 else 1.0)
    latest_soil = (
        db.query(SoilTest)
        .filter(SoilTest.farm_id == farm.id)
        .order_by(SoilTest.tested_on.desc(), SoilTest.id.desc())
        .first()
    )
    soil_dict = (
        {
            "ph": latest_soil.ph,
            "nitrogen_kg_ha": latest_soil.nitrogen_kg_ha,
            "phosphorus_kg_ha": latest_soil.phosphorus_kg_ha,
            "potassium_kg_ha": latest_soil.potassium_kg_ha,
        }
        if latest_soil
        else None
    )

    crops = load_all_crops()
    ranked = []
    today = today_in_india()
    for rule in crops.values():
        sow_on = possible_sowing_date(rule, sowing_date or today, today)
        ev = evaluate_crop_fit(
            rule,
            area_ha=eff_area,
            soil_type=farm.soil_type,
            water_availability=farm.water_availability,
            soil_test=soil_dict,
            farming_method=farming_method,
            sowing_date=sow_on,
            rent_inr=rent_for(farm, eff_area),
            price_per_qtl=income_price(rule, markets_for(db, rule["crop_id"], farm)),
        )
        ev["simple_explanation"] = explain_crop_simple(ev, language=language)
        ev["sowing_date"] = sow_on
        ranked.append(ev)

    ranked.sort(key=lambda c: (c["risk_level"] == "High", -c["score"]))  # a risky crop is never suggested first
    return {
        "farm_id": farm.id,
        "area_ha": round(eff_area, 4),
        "soil_test_used": latest_soil is not None,
        "disclaimer": "Profit, yield, and price ranges are advisory estimates (not guaranteed). Seed & fertilizer rules are verified ICAR/SAU data.",
        "top_3": ranked[:3],
        "all_options": ranked,
    }
