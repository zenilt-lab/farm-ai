"""
Deterministic Agronomy Rules Engine.

IMPORTANT RULE:
All seed, FYM, fertilizer (N/P/K -> Urea/DAP/MOP bags), spray, and water quantities
come strictly from verified agriculture rule JSON files — NEVER from AI.
"""

from __future__ import annotations

import json
import math
from datetime import date, timedelta
from pathlib import Path
from typing import Any, Optional

from app.services.formatting import indian_number, litres_text

RULES_DIR = Path(__file__).resolve().parent.parent / "rules"

# Fertilizer nutrient contents (standard Indian commercial bags)
UREA_N_PCT = 0.46  # 45 kg bag
DAP_N_PCT = 0.18   # 50 kg bag
DAP_P_PCT = 0.46
MOP_K_PCT = 0.60   # 50 kg bag

# Usual sowing months by season, with a few weeks either side
SOWING_MONTHS = {"Kharif": (5, 6, 7, 8), "Rabi": (10, 11, 12), "Zaid": (2, 3, 4), "Summer": (1, 2, 3)}

_CACHE: dict[str, Any] = {}


def load_all_crops() -> dict[str, dict[str, Any]]:
    if "crops" in _CACHE:
        return _CACHE["crops"]
    crops: dict[str, dict[str, Any]] = {}
    for f in sorted(RULES_DIR.glob("*.json")):
        if f.name in ("treatments.json", "leaf_advice.json", "price_crops.json"):
            continue
        data = json.loads(f.read_text(encoding="utf-8"))
        crops[data["crop_id"]] = data
    _CACHE["crops"] = crops
    return crops


def load_crop(crop_id: str) -> dict[str, Any]:
    crops = load_all_crops()
    if crop_id not in crops:
        raise ValueError(f"Unknown crop rule: {crop_id}")
    return crops[crop_id]


def for_sowing(crop_rule: dict[str, Any], sowing_date: Optional[date]) -> dict[str, Any]:
    """Some crops grow in two seasons, with other water, fertilizer and harvest. This is the plan for the day of sowing."""
    other = crop_rule.get("other_season")
    if other and sowing_date and sowing_date.month in other["sowing_months"]:
        return {**crop_rule, **other}
    return crop_rule


def load_treatments() -> list[dict[str, Any]]:
    if "treatments" in _CACHE:
        return _CACHE["treatments"]
    data = json.loads((RULES_DIR / "treatments.json").read_text(encoding="utf-8"))
    _CACHE["treatments"] = data["diseases"]
    return _CACHE["treatments"]


def soil_rating(nutrient: str, value: float) -> str:
    """Standard Indian Soil Health Card Low / Medium / High bands (kg/ha)."""
    if nutrient == "n":
        if value < 280:
            return "Low"
        if value <= 560:
            return "Medium"
        return "High"
    if nutrient == "p":
        if value < 11:
            return "Low"
        if value <= 25:
            return "Medium"
        return "High"
    if nutrient == "k":
        if value < 120:
            return "Low"
        if value <= 280:
            return "Medium"
        return "High"
    return "Medium"


def _adjustment_factor(rating: str) -> float:
    """ICAR STCR-inspired Soil Health Card multiplier."""
    if rating == "Low":
        return 1.25  # +25% to overcome deficiency
    if rating == "High":
        return 0.75  # -25% to avoid wastage & lodging
    return 1.0


def compute_adjusted_npk(
    crop_rule: dict[str, Any],
    area_ha: float,
    soil_test: Optional[dict[str, Any]] = None,
) -> dict[str, Any]:
    rdf = crop_rule["fertilizer_rdf_kg_per_ha"]
    if soil_test:
        r_n = soil_rating("n", float(soil_test["nitrogen_kg_ha"]))
        r_p = soil_rating("p", float(soil_test["phosphorus_kg_ha"]))
        r_k = soil_rating("k", float(soil_test["potassium_kg_ha"]))
        source_note = "Adjusted using your Soil Health Card (Low +25%, Medium 100%, High -25%)"
    else:
        r_n = r_p = r_k = "Medium"
        source_note = "Standard RDF (no Soil Health Card yet — add one for exact NPK adjustment)"

    adj_n_ha = round(rdf["n"] * _adjustment_factor(r_n), 1)
    adj_p_ha = round(rdf["p"] * _adjustment_factor(r_p), 1)
    adj_k_ha = round(rdf["k"] * _adjustment_factor(r_k), 1)

    total_n = round(adj_n_ha * area_ha, 1)
    total_p = round(adj_p_ha * area_ha, 1)
    total_k = round(adj_k_ha * area_ha, 1)

    # Convert P via DAP (46% P, 18% N), remaining N via Urea (46% N), K via MOP (60% K)
    dap_kg = round(total_p / DAP_P_PCT, 1)
    n_from_dap = dap_kg * DAP_N_PCT
    remaining_n = max(0.0, total_n - n_from_dap)
    urea_kg = round(remaining_n / UREA_N_PCT, 1)
    mop_kg = round(total_k / MOP_K_PCT, 1)

    return {
        "area_ha": round(area_ha, 4),
        "ratings": {"n": r_n, "p": r_p, "k": r_k},
        "total_nutrients_kg": {"n": total_n, "p": total_p, "k": total_k},
        "commercial_kg": {"urea": urea_kg, "dap": dap_kg, "mop": mop_kg},
        "bags": {
            "urea_45kg": round(urea_kg / 45.0, 2),
            "dap_50kg": round(dap_kg / 50.0, 2),
            "mop_50kg": round(mop_kg / 50.0, 2),
        },
        "adjustment_note": source_note,
    }


# How far the expected harvest falls from the usual one towards a bad season
YIELD_LOSS = {"season_bad": 0.5, "water_short": 0.35, "soil_bad": 0.25, "ph_bad": 0.15}


def yield_per_ha(crop_rule: dict[str, Any], problems: list[str], own_yield: Optional[float] = None) -> dict[str, float]:
    """Quintals from one hectare. What this land really gave last time is the best guide of all."""
    if own_yield:
        return {"low": own_yield * 0.75, "expected": own_yield, "high": own_yield * 1.2}
    y = crop_rule["yield_qtl_per_ha"]
    lost = min(1.0, sum(YIELD_LOSS.get(p, 0) for p in problems))
    return {
        "low": y["low"] * (1 - 0.2 * lost),
        "expected": y["expected"] - (y["expected"] - y["low"]) * lost,
        "high": y["high"] - (y["high"] - y["expected"]) * lost,
    }


def costs_per_ha(crop_rule: dict[str, Any], own_parts: Optional[dict[str, float]] = None) -> dict[str, float]:
    """Every part of the cost, with the farmer's own number where there is one."""
    usual = {k: v for k, v in crop_rule["cost_estimate_inr_per_ha"].items() if k not in ("total", "note")}
    return {**usual, **{k: v for k, v in (own_parts or {}).items() if k in usual}}


WATER_SUPPLY_MM = {"low": 460, "medium": 560, "high": 900}


def water_factor(farming_method: str) -> float:
    return 0.65 if farming_method in ("drip", "polyhouse") else 1.0


def irrigation_plan(crop_rule: dict[str, Any], farming_method: str) -> tuple[int, int]:
    """How often the farmer gives water, and how many mm in all: the same as the jobs in the plan. Rain is not in it."""
    turns = [s["quantity_rule"]["per_ha_mm"] for s in crop_rule["schedule"] if (s.get("quantity_rule") or {}).get("type") == "water_mm"]
    return len(turns), round(sum(turns) * water_factor(farming_method))


def usual_sowing_months(crop_rule: dict[str, Any]) -> Optional[tuple[int, ...]]:
    """The crop's own months where its source names them, in both seasons if it has two, else those of its season."""
    own = [*crop_rule.get("sowing_months", ()), *(crop_rule.get("other_season") or {}).get("sowing_months", ())]
    return tuple(sorted(set(own))) if own else SOWING_MONTHS.get(crop_rule["season"].split()[0])


def evaluate_crop_fit(
    crop_rule: dict[str, Any],
    area_ha: float,
    soil_type: str,
    water_availability: str,
    soil_test: Optional[dict[str, Any]] = None,
    farming_method: str = "drip",
    sowing_date: Optional[date] = None,
    rent_inr: float = 0,
    price_per_qtl: Optional[float] = None,
    own: Optional[dict[str, Any]] = None,
    price_jumps: bool = False,
    price_range: Optional[tuple[float, float]] = None,
) -> dict[str, Any]:
    """Deterministically score crop suitability, profit range, water demand, and risk."""
    score = 50.0
    reasons: list[str] = []
    # The same reasons as codes, so the app can show them in the farmer's language
    fit_notes: list[dict[str, Any]] = []

    if soil_type in crop_rule["suitable_soil_types"]:
        score += 18
        reasons.append(f"Fits {soil_type.replace('_', ' ')} soil well")
        fit_notes.append({"code": "soil_ok", "good": True})
    else:
        score -= 10
        reasons.append(f"Sub-optimal match for {soil_type.replace('_', ' ')} soil")
        fit_notes.append({"code": "soil_bad", "good": False})

    if soil_test and crop_rule.get("optimal_ph"):  # left out where no source gives a range
        ph_lo, ph_hi = crop_rule["optimal_ph"]
        ph = float(soil_test["ph"])
        if ph_lo <= ph <= ph_hi:
            score += 14
            reasons.append(f"Soil pH {ph} is inside ideal range ({ph_lo}–{ph_hi})")
            fit_notes.append({"code": "ph_ok", "good": True})
        else:
            score -= 10
            reasons.append(f"Soil pH {ph} is outside ideal range ({ph_lo}–{ph_hi})")
            fit_notes.append({"code": "ph_bad", "good": False})

    # Water match & drip savings
    base_water_mm = crop_rule["water_need_mm"]
    eff_water_mm = round(base_water_mm * water_factor(farming_method))
    avail_mm = WATER_SUPPLY_MM.get(water_availability, 560)
    if eff_water_mm <= avail_mm:
        score += 16
        reasons.append(f"Your {water_availability} water supply is enough")
        fit_notes.append({"code": "water_ok", "good": True})
    else:
        score -= 18
        reasons.append(f"Needs more water than a {water_availability} supply usually gives")
        fit_notes.append({"code": "water_short", "good": False})

    sowing_months = usual_sowing_months(crop_rule)
    if farming_method == "polyhouse" and "Year-round" in crop_rule["season"]:
        sowing_months = None
    wrong_season = bool(sowing_date and sowing_months and sowing_date.month not in sowing_months)
    if wrong_season:
        score -= 30
        reasons.insert(0, f"This is not the usual sowing time for a {crop_rule['season']} crop")
        fit_notes.insert(0, {"code": "season_bad", "good": False})
    elif sowing_date and sowing_months:
        fit_notes.insert(0, {"code": "season_ok", "good": True})

    # Profit estimation (ALWAYS marked as estimate!)
    own = own or {}
    y = yield_per_ha(crop_rule, [n["code"] for n in fit_notes if not n["good"]], own.get("yield_qtl"))
    price = price_per_qtl or crop_rule["reference_msp_or_modal_inr_per_qtl"]
    costs = costs_per_ha(crop_rule, own.get("parts"))
    cost_total = sum(costs.values()) * area_ha + rent_inr
    price_low, price_high = price_range or (price, price)
    # A bad season is a small harvest or a low price, whichever costs more. Both at once is rare.
    rev_low = min(y["low"] * price, y["expected"] * price_low) * area_ha
    rev_exp = y["expected"] * area_ha * price
    rev_high = max(y["high"] * price, y["expected"] * price_high) * area_ha
    profit_low = round(rev_low - cost_total)
    profit_exp = round(rev_exp - cost_total)
    profit_high = round(rev_high - cost_total)

    # Slight boost for healthy expected return/risk
    if profit_exp > 0:
        score += min(12, profit_exp / max(1.0, area_ha * 15000))

    risk = crop_rule["risk_base"]
    if eff_water_mm > avail_mm or wrong_season:
        risk = "High"
    elif risk == "High" and farming_method == "polyhouse":
        risk = "Medium"

    if price_jumps:
        risk = "Medium" if risk == "Low" else risk
        fit_notes.append({"code": "price_jumps", "good": False})
    if crop_rule.get("heat_stress_threshold_c"):
        fit_notes.append({"code": "heat", "good": False, "temp_c": crop_rule["heat_stress_threshold_c"]})
    if profit_low < 0:
        fit_notes.append({"code": "can_lose", "good": False})

    waterings, given_mm = irrigation_plan(crop_rule, farming_method)
    water_liters = round(given_mm * 10_000 * area_ha)
    return {
        "crop_id": crop_rule["crop_id"],
        "name": crop_rule["name"],
        "season": crop_rule["season"],
        "sowing_months": list(usual_sowing_months(crop_rule) or ()),
        "duration_days": crop_rule["duration_days"],
        "score": round(max(10, min(99, score)), 1),
        "water_needed_mm": eff_water_mm,
        "water_liters_total_estimate": water_liters,
        "water_liters_per_watering": round(water_liters / max(1, waterings)),
        "water_level": crop_rule["water_level"],
        "irrigation_count": waterings,
        "risk_level": risk,
        "yield_qtl_range": {
            "low": round(y["low"] * area_ha, 1),
            "expected": round(y["expected"] * area_ha, 1),
            "high": round(y["high"] * area_ha, 1),
        },
        "cost_estimate_inr": round(cost_total),
        "cost_breakdown_inr": {
            **{k: round(v * area_ha) for k, v in costs.items()},
            **({"rent": round(rent_inr)} if rent_inr else {}),
        },
        "own_cost_parts": sorted(own.get("parts") or {}),
        "own_yield": bool(own.get("yield_qtl")),
        "profit_range_inr": {
            "low": profit_low,
            "expected": profit_exp,
            "high": profit_high,
        },
        "reference_price_inr_per_qtl": price,
        "market_note": crop_rule["market_note"],
        "is_estimate": True,
        "rule_source": crop_rule["source"],
        "reasons": reasons,
        "fit_notes": fit_notes,
    }


PREPARE_DAYS = 3  # to plough, buy and treat seed before sowing


def possible_sowing_date(crop_rule: dict[str, Any], wanted: date, today: date) -> date:
    """The wanted date, or the first one that leaves time to prepare. A date already past was really sown then."""
    if wanted < today:
        return wanted
    nursery_days = max((-s["day_offset"] for s in crop_rule["schedule"] if s["category"] == "nursery"), default=0)
    return max(wanted, today + timedelta(days=max(PREPARE_DAYS, nursery_days)))


def fit_to_today(tasks: list[dict[str, Any]], sowing_date: date, today: date) -> None:
    """A new plan never starts with late jobs: work before a past sowing is skipped, other work begins today."""
    for task in tasks:
        if task["due_date"] >= today:
            continue
        if sowing_date < today:
            task["status"] = "skipped"
        else:
            task["due_date"] = task["original_date"] = today


def generate_plan_tasks(
    crop_rule: dict[str, Any],
    sowing_date: date,
    area_ha: float,
    soil_test: Optional[dict[str, Any]] = None,
    farming_method: str = "drip",
) -> tuple[dict[str, Any], list[dict[str, Any]]]:
    """Generate deterministic dated tasks & commercial quantities from verified rules."""
    npk = compute_adjusted_npk(crop_rule, area_ha, soil_test)
    seed_kg = round(crop_rule["seed_rate_kg_per_ha"] * area_ha, 2)
    fym_kg = round(crop_rule["fertilizer_rdf_kg_per_ha"]["fym_tonnes"] * 1000 * area_ha)
    factor = water_factor(farming_method)

    tasks: list[dict[str, Any]] = []
    for item in crop_rule["schedule"]:
        due = sowing_date + timedelta(days=int(item["day_offset"]))
        qr = item.get("quantity_rule", {})
        qtype = qr.get("type", "")
        q_text = qr.get("label", "")
        q_break: dict[str, Any] = {}

        if qtype == "fym":
            qty = round(qr["per_ha"] * area_ha)
            q_text = f"{indian_number(qty)} kg well-rotted FYM / compost ({round(qty/1000, 2)} tonnes)"
            q_break = {"fym_kg": qty}
        elif qtype == "seed":
            qty = round(qr["per_ha"] * area_ha, 2)
            q_text = f"{qty} kg {qr.get('what', 'certified seed')}"
            q_break = {"seed_kg": qty}
            per_kg = qr.get("trichoderma_g_per_kg", 4)
            if per_kg:
                grams = round(qty * per_kg, 1)
                q_text += f" (+ Trichoderma {per_kg} g/kg = {grams} g)"
                q_break["trichoderma_g"] = grams
        elif qtype == "fertilizer_basal":
            nf = float(qr.get("n_fraction", 0.5))
            pf = float(qr.get("p_fraction", 1.0))
            kf = float(qr.get("k_fraction", 1.0))
            dap_kg = round((npk["total_nutrients_kg"]["p"] * pf) / DAP_P_PCT, 1)
            n_from_dap = dap_kg * DAP_N_PCT
            urea_kg = round(max(0.0, npk["total_nutrients_kg"]["n"] * nf - n_from_dap) / UREA_N_PCT, 1)
            mop_kg = round((npk["total_nutrients_kg"]["k"] * kf) / MOP_K_PCT, 1)
            q_text = (
                f"DAP: {dap_kg} kg ({round(dap_kg/50, 2)} bag) · "
                f"Urea: {urea_kg} kg ({round(urea_kg/45, 2)} bag) · "
                f"MOP: {mop_kg} kg ({round(mop_kg/50, 2)} bag)"
            )
            q_break = {"dap_kg": dap_kg, "urea_kg": urea_kg, "mop_kg": mop_kg}
        elif qtype == "fertilizer_top_n":
            nf = float(qr.get("n_fraction", 0.25))
            urea_kg = round((npk["total_nutrients_kg"]["n"] * nf) / UREA_N_PCT, 1)
            q_text = f"Urea: {urea_kg} kg ({round(urea_kg/45, 2)} bag of 45 kg)"
            q_break = {"urea_kg": urea_kg}
        elif qtype == "water_mm":
            mm = round(float(qr["per_ha_mm"]) * factor, 1)
            liters = round(mm * 10_000 * area_ha)
            q_text = litres_text(liters)
            q_break = {"depth_mm": mm, "liters_total": liters}
        elif qtype == "spray_ml":
            ml = round(float(qr["per_ha_ml"]) * area_ha)
            wl = round(float(qr["water_l_per_ha"]) * area_ha)
            q_text = f"{indian_number(ml)} ml Neem Oil in {indian_number(wl)} L water ({qr.get('label', '')})"
            q_break = {"neem_oil_ml": ml, "water_l": wl}

        tasks.append(
            {
                "due_date": due,
                "original_date": due,
                "category": item["category"],
                "title": item["title"]["en"],
                "title_i18n": item["title"],
                "description": item["description"]["en"],
                "description_i18n": item["description"],
                "quantity_text": q_text,
                "quantity_breakdown": q_break,
                "rule_source": item.get("source", crop_rule["source"]),
                "is_organic": item["category"] in ("spraying", "land_preparation", "nursery", "watering", "sowing", "seed_quantity", "field_work", "harvest", "selling"),
                "weather_sensitive": item.get("weather_sensitive", []),
                "priority": "normal",
            }
        )

    summary = {
        "crop_id": crop_rule["crop_id"],
        "area_ha": round(area_ha, 4),
        "seed_kg": seed_kg,
        "fym_kg": fym_kg,
        "duration_days": crop_rule["duration_days"],
        "npk": npk,
        "water_needed_mm": round(crop_rule["water_need_mm"] * factor),
        "rule_source": crop_rule["source"],
        "quantities_from_ai": False,
    }
    return summary, tasks
