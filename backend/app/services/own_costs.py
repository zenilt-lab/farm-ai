"""What the farmer really pays and harvests. Real answers always win over the usual numbers of the area.

Saved on the farm as:
{"transport": {"Gondal APMC|Rajkot": {"trip_inr": 1500, "load_qtl": 20, "km": 18}},
 "crops": {"wheat": {"parts": {"seed": 5000}, "yield_qtl": 33}}}      (crop numbers are for one hectare)
"""

from __future__ import annotations

from typing import Any, Optional

from app.models import Farm
from app.schemas import CropCosts, TransportCost
from app.services.rules_engine import load_crop

LOADING_SHARE = 0.25  # loading costs the same for a short and a long trip
NOT_PARTS = ("total", "note")


def _key(mandi_name: str, district: str) -> str:
    return f"{mandi_name}|{district}"


def save_transport(farm: Farm, answer: TransportCost) -> None:
    saved = dict(farm.own_costs or {})
    trips = dict(saved.get("transport") or {})
    trips[_key(answer.mandi_name, answer.district)] = {
        "trip_inr": answer.trip_inr, "load_qtl": answer.load_qtl, "km": answer.distance_km,
    }
    farm.own_costs = {**saved, "transport": trips}


def save_crop(farm: Farm, answer: CropCosts) -> None:
    allowed = [k for k in load_crop(answer.crop_id)["cost_estimate_inr_per_ha"] if k not in NOT_PARTS]
    unknown = set(answer.parts) - set(allowed)
    if unknown:
        raise ValueError(f"Unknown cost: {sorted(unknown)[0]}")
    saved = dict(farm.own_costs or {})
    crops = dict(saved.get("crops") or {})
    crops[answer.crop_id] = {
        "parts": {k: v / answer.area_ha for k, v in answer.parts.items() if v is not None},
        **({"yield_qtl": answer.harvest_qtl / answer.area_ha} if answer.harvest_qtl else {}),
    }
    farm.own_costs = {**saved, "crops": crops}


def crop_answers(farm: Farm, crop_id: str) -> dict[str, Any]:
    return ((farm.own_costs or {}).get("crops") or {}).get(crop_id) or {}


def own_trip(farm: Farm, mandi_name: str, district: str) -> Optional[dict[str, Any]]:
    return ((farm.own_costs or {}).get("transport") or {}).get(_key(mandi_name, district))


def transport_known(farm: Farm) -> bool:
    return bool((farm.own_costs or {}).get("transport"))


def transport_per_qtl(farm: Farm, mandi_name: str, district: str, km: float) -> Optional[float]:
    """Rupees to carry one quintal there: the farmer's own number, or one worked out from their trip to another market."""
    own = own_trip(farm, mandi_name, district)
    if own:
        return own["trip_inr"] / own["load_qtl"]
    trips = ((farm.own_costs or {}).get("transport") or {}).values()
    if not trips:
        return None
    closest = min(trips, key=lambda trip: abs(trip["km"] - km))
    share = LOADING_SHARE + (1 - LOADING_SHARE) * km / max(closest["km"], 1)
    return closest["trip_inr"] / closest["load_qtl"] * share
