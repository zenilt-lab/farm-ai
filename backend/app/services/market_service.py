"""Mandi prices seeding and harvest income estimator (always labelled as estimates)."""

from __future__ import annotations

from datetime import date
from typing import Any
from sqlalchemy.orm import Session

from app.models import MandiPrice
from app.services.rules_engine import load_crop


DEFAULT_MANDIS = [
    # Wheat
    ("wheat", "Gondal APMC", "Rajkot", 18, 2510, 2320, 2650, 45),
    ("wheat", "Rajkot Bedi APMC", "Rajkot", 32, 2580, 2360, 2720, 75),
    ("wheat", "Junagadh APMC", "Junagadh", 64, 2495, 2290, 2600, 120),
    ("wheat", "Anand APMC", "Anand", 110, 2540, 2340, 2680, 160),
    # Groundnut
    ("groundnut", "Gondal APMC", "Rajkot", 18, 6820, 6100, 7200, 50),
    ("groundnut", "Rajkot Bedi APMC", "Rajkot", 32, 6950, 6250, 7350, 80),
    ("groundnut", "Junagadh APMC", "Junagadh", 64, 6880, 6150, 7280, 120),
    # Cotton
    ("cotton", "Rajkot Bedi APMC", "Rajkot", 32, 7240, 6800, 7580, 85),
    ("cotton", "Gondal APMC", "Rajkot", 18, 7180, 6750, 7450, 50),
    ("cotton", "Botad APMC", "Botad", 92, 7320, 6900, 7640, 145),
    # Tomato
    ("tomato", "Rajkot Vegetable Yard", "Rajkot", 32, 1120, 680, 1450, 95),
    ("tomato", "Gondal Sub-Yard", "Rajkot", 18, 980, 620, 1280, 55),
    ("tomato", "Ahmedabad Jamalpur", "Ahmedabad", 185, 1340, 850, 1680, 240),
]


def seed_mandi_prices(db: Session) -> None:
    if db.query(MandiPrice).count() > 0:
        return
    today = date.today()
    for row in DEFAULT_MANDIS:
        db.add(
            MandiPrice(
                crop_id=row[0],
                mandi_name=row[1],
                district=row[2],
                distance_km=row[3],
                modal_price_inr_per_qtl=row[4],
                min_price_inr_per_qtl=row[5],
                max_price_inr_per_qtl=row[6],
                transport_cost_per_qtl=row[7],
                price_date=today,
                source="Sample reference mandi prices (connect DATA_GOV_IN_API_KEY for live Agmarknet feed)",
                is_sample=True,
            )
        )
    db.commit()


def estimate_harvest_and_mandis(db: Session, crop_id: str, area_ha: float) -> dict[str, Any]:
    seed_mandi_prices(db)
    crop = load_crop(crop_id)
    y = crop["yield_qtl_per_ha"]
    cost_est = round(crop["cost_estimate_inr_per_ha"]["total"] * area_ha)

    rows = db.query(MandiPrice).filter(MandiPrice.crop_id == crop_id).all()
    mandis = []
    for r in rows:
        net_per_qtl = round(r.modal_price_inr_per_qtl - r.transport_cost_per_qtl)
        mandis.append(
            {
                "id": r.id,
                "mandi_name": r.mandi_name,
                "district": r.district,
                "distance_km": r.distance_km,
                "modal_price_inr_per_qtl": r.modal_price_inr_per_qtl,
                "min_price_inr_per_qtl": r.min_price_inr_per_qtl,
                "max_price_inr_per_qtl": r.max_price_inr_per_qtl,
                "transport_cost_per_qtl": r.transport_cost_per_qtl,
                "net_price_inr_per_qtl": net_per_qtl,
                "price_date": str(r.price_date),
                "source": r.source,
                "is_sample": r.is_sample,
            }
        )
    mandis.sort(key=lambda m: m["net_price_inr_per_qtl"], reverse=True)
    best_net = mandis[0]["net_price_inr_per_qtl"] if mandis else crop["reference_msp_or_modal_inr_per_qtl"]

    y_low = round(y["low"] * area_ha, 1)
    y_exp = round(y["expected"] * area_ha, 1)
    y_high = round(y["high"] * area_ha, 1)

    return {
        "crop_id": crop_id,
        "crop_name": crop["name"],
        "area_ha": round(area_ha, 4),
        "is_estimate": True,
        "disclaimer": "All yield, income, and mandi values are advisory estimates — never guaranteed profit.",
        "yield_qtl_range": {"low": y_low, "expected": y_exp, "high": y_high},
        "cost_estimate_inr": cost_est,
        "best_mandi": mandis[0] if mandis else None,
        "income_range_inr": {
            "gross_low": round(y_low * best_net),
            "gross_expected": round(y_exp * best_net),
            "gross_high": round(y_high * best_net),
            "net_low": round(y_low * best_net - cost_est),
            "net_expected": round(y_exp * best_net - cost_est),
            "net_high": round(y_high * best_net - cost_est),
        },
        "mandis": mandis,
    }
