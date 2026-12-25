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

RULES_DIR = Path(__file__).resolve().parent.parent / "rules"

# Fertilizer nutrient contents (standard Indian commercial bags)
UREA_N_PCT = 0.46  # 45 kg bag
DAP_N_PCT = 0.18   # 50 kg bag
DAP_P_PCT = 0.46
MOP_K_PCT = 0.60   # 50 kg bag

_CACHE: dict[str, Any] = {}


def load_all_crops() -> dict[str, dict[str, Any]]:
    if "crops" in _CACHE:
        return _CACHE["crops"]
    crops: dict[str, dict[str, Any]] = {}
    for f in sorted(RULES_DIR.glob("*.json")):
        if f.name == "treatments.json":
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


def evaluate_crop_fit(
    crop_rule: dict[str, Any],
    area_ha: float,
    soil_type: str,
    water_availability: str,
    soil_test: Optional[dict[str, Any]] = None,
    farming_method: str = "drip",
) -> dict[str, Any]:
    """Deterministically score crop suitability, profit range, water demand, and risk."""
    score = 50.0
    reasons: list[str] = []

    if soil_type in crop_rule["suitable_soil_types"]:
        score += 18
        reasons.append(f"Fits {soil_type.replace('_', ' ')} soil well")
    else:
        score -= 10
        reasons.append(f"Sub-optimal match for {soil_type.replace('_', ' ')} soil")

    ph_lo, ph_hi = crop_rule["optimal_ph"]
    if soil_test:
        ph = float(soil_test["ph"])
        if ph_lo <= ph <= ph_hi:
            score += 14
            reasons.append(f"Soil pH {ph} is inside ideal range ({ph_lo}–{ph_hi})")
        else:
            score -= 10
            reasons.append(f"Soil pH {ph} is outside ideal range ({ph_lo}–{ph_hi})")

    # Water match & drip savings
    base_water_mm = crop_rule["water_need_mm"]
    eff_water_mm = round(base_water_mm * (0.65 if farming_method in ("drip", "polyhouse") else 1.0))
    water_map = {"low": 460, "medium": 560, "high": 900}
    avail_mm = water_map.get(water_availability, 560)
    if eff_water_mm <= avail_mm:
        score += 16
        reasons.append(f"Water need (~{eff_water_mm} mm) matches your {water_availability} water availability")
    else:
        score -= 18
        reasons.append(f"Needs ~{eff_water_mm} mm water, higher than typical {water_availability} supply")

    # Profit estimation (ALWAYS marked as estimate!)
    y = crop_rule["yield_qtl_per_ha"]
    price = crop_rule["reference_msp_or_modal_inr_per_qtl"]
    cost_total = crop_rule["cost_estimate_inr_per_ha"]["total"] * area_ha
    rev_low = y["low"] * area_ha * price
    rev_exp = y["expected"] * area_ha * price
    rev_high = y["high"] * area_ha * price
    profit_low = round(rev_low - cost_total)
    profit_exp = round(rev_exp - cost_total)
    profit_high = round(rev_high - cost_total)

    # Slight boost for healthy expected return/risk
    if profit_exp > 0:
        score += min(12, profit_exp / max(1.0, area_ha * 15000))

    risk = crop_rule["risk_base"]
    if eff_water_mm > avail_mm:
        risk = "High"
    elif risk == "High" and farming_method == "polyhouse":
        risk = "Medium"

    return {
        "crop_id": crop_rule["crop_id"],
        "name": crop_rule["name"],
        "season": crop_rule["season"],
        "duration_days": crop_rule["duration_days"],
        "score": round(max(10, min(99, score)), 1),
        "water_needed_mm": eff_water_mm,
        "water_liters_total_estimate": round(eff_water_mm * 10_000 * area_ha),
        "water_level": crop_rule["water_level"],
        "irrigation_count": crop_rule["irrigation_count"],
        "risk_level": risk,
        "yield_qtl_range": {
            "low": round(y["low"] * area_ha, 1),
            "expected": round(y["expected"] * area_ha, 1),
            "high": round(y["high"] * area_ha, 1),
        },
        "cost_estimate_inr": round(cost_total),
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
    }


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
    water_factor = 0.65 if farming_method in ("drip", "polyhouse") else 1.0

    tasks: list[dict[str, Any]] = []
    for item in crop_rule["schedule"]:
        due = sowing_date + timedelta(days=int(item["day_offset"]))
        qr = item.get("quantity_rule", {})
        qtype = qr.get("type", "")
        q_text = qr.get("label", "")
        q_break: dict[str, Any] = {}

        if qtype == "fym":
            qty = round(qr["per_ha"] * area_ha)
            q_text = f"{qty:,} kg well-rotted FYM / compost ({round(qty/1000, 2)} tonnes)"
            q_break = {"fym_kg": qty}
        elif qtype == "seed":
            qty = round(qr["per_ha"] * area_ha, 2)
            q_text = f"{qty} kg certified seed (+ Trichoderma 4 g/kg = {round(qty * 4, 1)} g)"
            q_break = {"seed_kg": qty, "trichoderma_g": round(qty * 4, 1)}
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
            mm = round(float(qr["per_ha_mm"]) * water_factor, 1)
            liters = round(mm * 10_000 * area_ha)
            method_note = " (drip saving applied)" if water_factor < 1.0 else ""
            q_text = f"~{mm} mm (~{liters:,} L total){method_note}"
            q_break = {"depth_mm": mm, "liters_total": liters}
        elif qtype == "spray_ml":
            ml = round(float(qr["per_ha_ml"]) * area_ha)
            wl = round(float(qr["water_l_per_ha"]) * area_ha)
            q_text = f"{ml:,} ml Neem Oil in {wl:,} L water ({qr.get('label', '')})"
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
                "is_organic": item["category"] in ("spraying", "land_preparation", "nursery", "watering", "sowing", "seed_quantity"),
                "weather_sensitive": item.get("weather_sensitive", []),
                "priority": "normal",
            }
        )

    summary = {
        "crop_id": crop_rule["crop_id"],
        "area_ha": round(area_ha, 4),
        "seed_kg": seed_kg,
        "fym_kg": fym_kg,
        "npk": npk,
        "water_needed_mm": round(crop_rule["water_need_mm"] * water_factor),
        "rule_source": crop_rule["source"],
        "quantities_from_ai": False,
    }
    return summary, tasks
