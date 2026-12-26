from __future__ import annotations

from datetime import date
from typing import Optional
from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy.orm import Session

from app.database import get_db
from app.models import Farm, SoilTest, User
from app.security import get_current_user
from app.services.ai_service import explain_crop_simple
from app.services.market_service import crop_outlook
from app.services.rules_engine import load_all_crops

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
    soil_test_used = db.query(SoilTest.id).filter(SoilTest.farm_id == farm.id).first() is not None

    crops = load_all_crops()
    ranked = []
    for rule in crops.values():
        ev = crop_outlook(db, farm, rule, eff_area, farming_method, sowing_date)
        ev["simple_explanation"] = explain_crop_simple(ev, language=language)
        ranked.append(ev)

    ranked.sort(key=lambda c: (c["risk_level"] == "High", -c["score"]))  # a risky crop is never suggested first
    return {
        "farm_id": farm.id,
        "area_ha": round(eff_area, 4),
        "soil_test_used": soil_test_used,
        "disclaimer": "Profit, yield, and price ranges are advisory estimates (not guaranteed). Seed and fertilizer amounts come from ICAR, university and state guides, some from outside Gujarat. Confirm them with your KVK.",
        "top_3": ranked[:3],
        "all_options": ranked,
    }
