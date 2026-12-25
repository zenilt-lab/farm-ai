"""Mandi prices seeding and harvest income estimator (always labelled as estimates)."""

from __future__ import annotations

from datetime import date
from typing import Any
from sqlalchemy.orm import Session

from app.models import Farm, MandiPrice
from app.services.geometry import haversine_m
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


# [latitude, longitude], to show how far each market really is from the farmer's own farm
MANDI_LOCATIONS = {
    "Gondal APMC": (21.96, 70.80), "Gondal Sub-Yard": (21.96, 70.80),
    "Rajkot Bedi APMC": (22.36, 70.83), "Rajkot Vegetable Yard": (22.29, 70.83),
    "Junagadh APMC": (21.52, 70.46), "Anand APMC": (22.56, 72.95),
    "Botad APMC": (22.17, 71.67), "Ahmedabad Jamalpur": (23.01, 72.58),
}
ROAD_FACTOR = 1.3  # roads are longer than a straight line


def rent_for(farm: Farm, area_ha: float) -> float:
    """This land's share of the season's rent. Nothing on the farmer's own land."""
    if farm.ownership != "rented" or not farm.rent_inr:
        return 0
    return farm.rent_inr * min(1.0, area_ha / farm.area_ha) if farm.area_ha else farm.rent_inr


def _distance_and_transport(row: MandiPrice, farm: Farm) -> tuple[int, int]:
    """Rough road distance in km, and a rough cost to carry one quintal that far."""
    lat, lon = MANDI_LOCATIONS[row.mandi_name]
    km = round(haversine_m(farm.latitude, farm.longitude, lat, lon) / 1000 * ROAD_FACTOR)
    return km, round(25 + 1.15 * km)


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


def estimate_harvest_and_mandis(db: Session, crop_id: str, area_ha: float, farm: Farm) -> dict[str, Any]:
    seed_mandi_prices(db)
    crop = load_crop(crop_id)
    y = crop["yield_qtl_per_ha"]
    cost_est = round(crop["cost_estimate_inr_per_ha"]["total"] * area_ha + rent_for(farm, area_ha))

    rows = db.query(MandiPrice).filter(MandiPrice.crop_id == crop_id).all()
    mandis = []
    for r in rows:
        km, transport = _distance_and_transport(r, farm)
        net_per_qtl = round(r.modal_price_inr_per_qtl - transport)
        mandis.append(
            {
                "id": r.id,
                "mandi_name": r.mandi_name,
                "district": r.district,
                "distance_km": km,
                "modal_price_inr_per_qtl": r.modal_price_inr_per_qtl,
                "min_price_inr_per_qtl": r.min_price_inr_per_qtl,
                "max_price_inr_per_qtl": r.max_price_inr_per_qtl,
                "transport_cost_per_qtl": transport,
                "net_price_inr_per_qtl": net_per_qtl,
                "price_date": str(r.price_date),
                "source": r.source,
                "is_sample": r.is_sample,
            }
        )
    mandis.sort(key=lambda m: m["net_price_inr_per_qtl"], reverse=True)
    # Sample prices must not change the income. The crop page uses the same reference price, so both pages agree.
    is_live = bool(mandis) and not mandis[0]["is_sample"]
    best_net = mandis[0]["net_price_inr_per_qtl"] if is_live else crop["reference_msp_or_modal_inr_per_qtl"]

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
