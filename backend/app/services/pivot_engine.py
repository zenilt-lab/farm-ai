"""Adds an urgent organic-first job to the plan when a disease is found."""

from __future__ import annotations

from typing import Any
from sqlalchemy.orm import Session

from app.models import Alert, PlanTask, SeasonPlan
from app.services.formatting import today_in_india


def add_disease_task(db: Session, plan: SeasonPlan, disease_name: str = "") -> dict[str, Any]:
    today = today_in_india()
    label = disease_name.strip() or "Leaf Spot / Pest"
    urgent = PlanTask(
        plan_id=plan.id,
        due_date=today,
        original_date=today,
        category="treatment",
        title=f"Urgent Organic First: Inspect & treat {label}",
        title_i18n={
            "en": f"Urgent Organic First: Inspect & treat {label}",
            "gu": f"તાત્કાલિક ઓર્ગેનિક ઉપાય: {label} ની તપાસ અને છંટકાવ",
            "hi": f"तत्काल जैविक उपचार: {label} की जांच और छिड़काव",
        },
        description="Apply organic neem oil (3 ml/L) or Trichoderma (5 g/L) first in cool evening. Avoid chemical spray unless severe.",
        description_i18n={
            "en": "Apply organic neem oil (3 ml/L) or Trichoderma (5 g/L) first in cool evening.",
            "gu": "સાંજે ઓર્ગેનિક લીમડાનું તેલ (3 મિલી/લિટર) અથવા ટ્રાયકોડર્મા (5 ગ્રામ/લિટર) છાંટો.",
            "hi": "शाम को जैविक नीम तेल (3 मिली/लीटर) या ट्राइकोडर्मा (5 ग्राम/लीटर) छिड़कें।",
        },
        quantity_text="Organic spray first — check Leaf Doctor for exact dose",
        quantity_breakdown={"priority_mode": "organic_first"},
        rule_source="NCONF Organic-First Protocol",
        status="pending",
        moved_reason=f"Added due to detected {label}",
        priority="urgent",
        is_organic=True,
        weather_sensitive=["rain"],
    )
    db.add(urgent)
    alert_title = f"Disease Pivot: {label}"
    alert_msg = f"Organic-first treatment task added for today on {plan.crop_name} to control {label}."

    wa_text = f"🌾 FARM AI Alert — {alert_title}\n{alert_msg}\nOpen your plan for today's checklist."
    db.add(
        Alert(
            farm_id=plan.farm_id,
            kind="pivot",
            severity="urgent",
            title=alert_title,
            message=alert_msg,
            whatsapp_preview=wa_text,
        )
    )
    db.commit()
    return {
        "event_type": "disease",
        "moved_count": 0,
        "moved_tasks": [],
        "urgent_tasks_added": [urgent.title],
        "alert_title": alert_title,
        "whatsapp_preview": wa_text,
    }
