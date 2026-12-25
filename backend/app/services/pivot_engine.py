"""Dynamic season plan pivot engine for rain, heatwaves, and disease alerts."""

from __future__ import annotations

from datetime import date, timedelta
from typing import Any
from sqlalchemy.orm import Session

from app.models import Alert, PlanTask, SeasonPlan


def apply_pivot(
    db: Session,
    plan: SeasonPlan,
    event_type: str,
    rain_mm: float = 25.0,
    max_temp_c: float = 39.0,
    disease_name: str = "",
    shift_days: int = 2,
) -> dict[str, Any]:
    """
    Moves upcoming pending weather-sensitive tasks and logs clear farmer-friendly reasons.
    Also creates an Alert with a ready-to-send WhatsApp/SMS preview.
    """
    today = date.today()
    window_end = today + timedelta(days=7)
    pending_tasks = (
        db.query(PlanTask)
        .filter(
            PlanTask.plan_id == plan.id,
            PlanTask.status == "pending",
            PlanTask.due_date >= today - timedelta(days=2),
            PlanTask.due_date <= window_end,
        )
        .all()
    )

    moved: list[dict[str, Any]] = []
    created_urgent: list[str] = []

    if event_type == "rain":
        reason = f"Moved +{shift_days}d because {int(rain_mm)} mm rain is forecast"
        for t in pending_tasks:
            sens = t.weather_sensitive or []
            if "rain" in sens or t.category in ("spraying", "watering", "fertilizer"):
                old_d = t.due_date
                t.due_date = t.due_date + timedelta(days=shift_days)
                t.moved_reason = reason
                moved.append({"task_id": t.id, "title": t.title, "from": str(old_d), "to": str(t.due_date), "reason": reason})
        alert_title = f"Rain Pivot: {len(moved)} task(s) rescheduled"
        alert_msg = f"Because ~{int(rain_mm)} mm rain is expected, spraying/watering/fertilizer tasks were shifted by {shift_days} days to prevent runoff and save cost."

    elif event_type == "heat":
        reason = f"Adjusted for heatwave ({max_temp_c:.0f}°C max temp) — shift spray/sowing & cool early morning"
        for t in pending_tasks:
            if t.category in ("spraying", "sowing", "nursery"):
                old_d = t.due_date
                t.due_date = t.due_date + timedelta(days=max(1, shift_days - 1))
                t.moved_reason = reason
                moved.append({"task_id": t.id, "title": t.title, "from": str(old_d), "to": str(t.due_date), "reason": reason})
        # Add urgent early-morning cooling irrigation task
        cooling = PlanTask(
            plan_id=plan.id,
            due_date=today,
            original_date=today,
            category="watering",
            title="Heat Alert: Early morning light irrigation",
            title_i18n={
                "en": "Heat Alert: Early morning light irrigation",
                "gu": "ગરમીની ચેતવણી: વહેલી સવારે હળવું પિયત",
                "hi": "गर्मी अलर्ट: सुबह जल्दी हल्की सिंचाई",
            },
            description="Irrigate before 8 AM to protect flowering & reduce canopy heat stress.",
            description_i18n={
                "en": "Irrigate before 8 AM to protect flowering & reduce canopy heat stress.",
                "gu": "સવારે 8 વાગ્યા પહેલાં પિયત આપો જેથી ફૂલ અને પાક ગરમીથી બચે.",
                "hi": "सुबह 8 बजे से पहले सिंचाई करें ताकि फसल लू से बचे।",
            },
            quantity_text="Light cooling irrigation (~25-30 mm)",
            quantity_breakdown={"depth_mm": 25},
            rule_source="ICAR Heatwave Contingency Advisory",
            status="pending",
            moved_reason=f"Added due to heatwave ({max_temp_c:.0f}°C)",
            priority="urgent",
            is_organic=True,
            weather_sensitive=[],
        )
        db.add(cooling)
        created_urgent.append(cooling.title)
        alert_title = f"Heat Pivot: {max_temp_c:.0f}°C Advisory Active"
        alert_msg = f"High heat detected ({max_temp_c:.0f}°C). {len(moved)} task(s) delayed and an early-morning cooling irrigation was added for today."

    else:  # disease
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
        created_urgent.append(urgent.title)
        alert_title = f"Disease Pivot: {label}"
        alert_msg = f"Organic-first treatment task added for today on {plan.crop_name} to control {label}."

    wa_text = f"🌾 FARM AI Alert — {alert_title}\n{alert_msg}\nOpen your plan for today's checklist."
    alert = Alert(
        farm_id=plan.farm_id,
        kind="pivot",
        severity="warning" if event_type != "disease" else "urgent",
        title=alert_title,
        message=alert_msg,
        whatsapp_preview=wa_text,
    )
    db.add(alert)
    db.commit()

    return {
        "event_type": event_type,
        "moved_count": len(moved),
        "moved_tasks": moved,
        "urgent_tasks_added": created_urgent,
        "alert_title": alert_title,
        "whatsapp_preview": wa_text,
    }
