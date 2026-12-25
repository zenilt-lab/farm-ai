"""Decides which jobs should wait for rain or heat, and warns the farmer about it."""

from __future__ import annotations

from datetime import date, datetime, timedelta
from statistics import median
from typing import Any, NamedTuple, Optional

from sqlalchemy.orm import Session

from app.models import Alert, Farm, PlanTask, SeasonPlan
from app.services.formatting import day_text, litres_text, today_in_india

HEAVY_RAIN_MM = 8
HOT_DAY_C = 36
FORECAST_MAX_AGE = timedelta(hours=24)
_OVERDUE_DAYS = 2  # a job missed by this much is still waiting to be done
_COOLING_MM = 25

_RAIN_CATEGORIES = ("spraying", "watering", "fertilizer")
_HEAT_CATEGORIES = ("spraying", "sowing", "nursery")

_TEXT = {
    "en": {
        "rain_title": "Rain expected on {day}",
        "rain_body": "About {amount} mm of rain. Do not spray, water or put fertilizer just before it.",
        "heat_title": "Very hot on {day}",
        "heat_body": "Up to {amount}°C. Water early in the morning. Do not spray in the afternoon.",
        "rain_reason": "Rain on {day}",
        "heat_reason": "Very hot on {day}",
        "moved_title": "Jobs moved because of the weather: {count}",
        "app": "FARM AI",
    },
    "gu": {
        "rain_title": "{day} ના રોજ વરસાદની શક્યતા",
        "rain_body": "આશરે {amount} મીમી વરસાદ. તેની પહેલાં છંટકાવ, પિયત કે ખાતર ન આપો.",
        "heat_title": "{day} ના રોજ ખૂબ ગરમી",
        "heat_body": "{amount}°C સુધી. વહેલી સવારે પાણી આપો. બપોરે છંટકાવ ન કરો.",
        "rain_reason": "{day} ના રોજ વરસાદ",
        "heat_reason": "{day} ના રોજ ખૂબ ગરમી",
        "moved_title": "હવામાનને કારણે {count} કામની તારીખ બદલાઈ",
        "app": "FARM AI",
    },
    "hi": {
        "rain_title": "{day} को बारिश की संभावना",
        "rain_body": "लगभग {amount} मिमी बारिश। उससे ठीक पहले छिड़काव, सिंचाई या खाद न डालें।",
        "heat_title": "{day} को बहुत गर्मी",
        "heat_body": "{amount}°C तक। सुबह जल्दी पानी दें। दोपहर में छिड़काव न करें।",
        "rain_reason": "{day} को बारिश",
        "heat_reason": "{day} को बहुत गर्मी",
        "moved_title": "मौसम के कारण {count} काम की तारीख बदली",
        "app": "FARM AI",
    },
}


class Move(NamedTuple):
    task: PlanTask
    new_date: date
    reason: str


class RiskyDays(NamedTuple):
    rain: dict[date, float]
    heat: dict[date, float]


def likely_rain_mm(d: dict[str, Any]) -> float:
    """The middle of three separate forecasts, so two of them must agree. Else the usual forecast."""
    return median(d["rain_by_model"]) if d.get("rain_by_model") else d.get("rain_mm") or 0


def risky_days(env: dict[str, Any], today: Optional[date] = None) -> RiskyDays:
    today = today or today_in_india()
    rain, heat = {}, {}
    for d in env.get("forecast_5d", []):
        day = date.fromisoformat(d["date"])
        if day < today:
            continue
        if likely_rain_mm(d) >= HEAVY_RAIN_MM:
            rain[day] = likely_rain_mm(d)
        if (d.get("temp_max_c") or 0) >= HOT_DAY_C:
            heat[day] = d["temp_max_c"]
    return RiskyDays(rain, heat)


def forecast_is_usable(farm: Farm) -> bool:
    """Jobs must never move because of a sample or old forecast."""
    return bool(
        (farm.env_snapshot or {}).get("data_label") == "LIVE"
        and farm.env_updated_at
        and datetime.utcnow() - farm.env_updated_at < FORECAST_MAX_AGE
    )


def current_plans(db: Session, farm_id: int) -> list[SeasonPlan]:
    """The newest plan for each plot (and for the whole farm), newest first."""
    rows = (
        db.query(SeasonPlan)
        .filter(SeasonPlan.farm_id == farm_id)
        .order_by(SeasonPlan.created_at.desc(), SeasonPlan.id.desc())
        .all()
    )
    newest: dict[Optional[int], SeasonPlan] = {}
    for plan in rows:
        newest.setdefault(plan.plot_id, plan)
    return list(newest.values())


def planned_moves(tasks: list[PlanTask], days: RiskyDays, lang: str = "en", today: Optional[date] = None) -> list[Move]:
    """
    Moves each sensitive job to its next free day. Running it again changes nothing,
    because a moved job no longer sits on a risky day.
    """
    today = today or today_in_india()
    text = _TEXT[lang]
    # Rain spoils a job done the day before, on the day, or on the wet soil the day after.
    rain_blocked = {d + timedelta(days=i): d for d in days.rain for i in (1, 0, -1)}
    moves = []
    for task in tasks:
        if task.status != "pending" or task.due_date < today - timedelta(days=_OVERDUE_DAYS):
            continue
        sensitive = task.weather_sensitive or []
        blocked: dict[date, str] = {}
        if "heat" in sensitive or task.category in _HEAT_CATEGORIES:
            blocked.update({d: text["heat_reason"].format(day=day_text(d, lang)) for d in days.heat})
        if "rain" in sensitive or task.category in _RAIN_CATEGORIES:
            blocked.update({d: text["rain_reason"].format(day=day_text(cause, lang)) for d, cause in rain_blocked.items()})
        start = day = max(task.due_date, today)
        while day in blocked:
            day += timedelta(days=1)
        if day != start:
            moves.append(Move(task, day, blocked[start]))
    return moves


def _message(title: str, body: str) -> dict[str, str]:
    return {"title": title, "message": body, "whatsapp_preview": f"🌾 FARM AI — {title}\n{body}".strip()}


def _recent_titles(db: Session, farm: Farm) -> set[str]:
    since = datetime.utcnow() - timedelta(days=7)
    return {a.title for a in db.query(Alert).filter(Alert.farm_id == farm.id, Alert.created_at >= since)}


def save_phone_alerts(db: Session, farm: Farm, alerts: list[dict[str, str]]) -> None:
    """Keeps the dangers the phone found, each one once."""
    recent = _recent_titles(db, farm)
    for title, body in {a["title"]: a["message"] for a in alerts}.items():
        if title not in recent:
            db.add(Alert(farm_id=farm.id, kind="weather", severity="warning", **_message(title, body)))
    db.commit()


def record_weather_alerts(db: Session, farm: Farm, lang: str = "en") -> None:
    """For older apps, which do not look for dangers: warns about the first rainy and the first very hot day."""
    days = risky_days(farm.env_snapshot or {})
    text = _TEXT[lang]
    recent = _recent_titles(db, farm)
    for kind, found in (("rain", days.rain), ("heat", days.heat)):
        if not found:
            continue
        day = min(found)
        title = text[f"{kind}_title"].format(day=day_text(day, lang))
        if title in recent:
            continue
        body = text[f"{kind}_body"].format(amount=round(found[day]))
        db.add(Alert(farm_id=farm.id, kind="weather", severity="warning", **_message(title, body)))
    db.commit()


def _add_cooling_water(db: Session, plan: SeasonPlan, reason: str, today: date) -> Optional[PlanTask]:
    title = {
        "en": "Give light water early in the morning",
        "gu": "વહેલી સવારે હળવું પાણી આપો",
        "hi": "सुबह जल्दी हल्का पानी दें",
    }
    if any(t.title == title["en"] and t.due_date == today for t in plan.tasks):
        return None
    description = {
        "en": "Finish before 8 am. It protects the crop from the heat.",
        "gu": "સવારે 8 વાગ્યા પહેલાં પૂરું કરો. તેનાથી પાક ગરમીથી બચે છે.",
        "hi": "सुबह 8 बजे से पहले पूरा करें। इससे फसल गर्मी से बचती है।",
    }
    litres = round(_COOLING_MM * 10_000 * plan.area_ha)
    task = PlanTask(
        plan_id=plan.id, due_date=today, original_date=today, category="watering",
        title=title["en"], title_i18n=title, description=description["en"], description_i18n=description,
        quantity_text=litres_text(litres), quantity_breakdown={"depth_mm": _COOLING_MM, "liters_total": litres},
        rule_source="ICAR Heatwave Contingency Advisory", status="pending", moved_reason=reason,
        priority="urgent", is_organic=True, weather_sensitive=["rain"],
    )
    db.add(task)
    return task


def apply_weather_moves(db: Session, farm: Farm, plans: list[SeasonPlan], lang: str = "en") -> dict[str, Any]:
    today = today_in_india()
    days = risky_days(farm.env_snapshot or {}, today)
    moved, added = [], []
    for plan in plans:
        for move in planned_moves(plan.tasks, days, lang, today):
            moved.append({"task_id": move.task.id, "title": move.task.title, "from": str(move.task.due_date),
                          "to": str(move.new_date), "reason": move.reason})
            move.task.due_date, move.task.moved_reason = move.new_date, move.reason
        growing = plan.sowing_date <= today and any(t.status == "pending" for t in plan.tasks)
        if today in days.heat and growing:
            task = _add_cooling_water(db, plan, _TEXT[lang]["heat_reason"].format(day=day_text(today, lang)), today)
            if task:
                added.append(task.title)
    title = _TEXT[lang]["moved_title"].format(count=len(moved))
    if moved:
        body = "\n".join(dict.fromkeys(m["reason"] for m in moved))
        db.add(Alert(farm_id=farm.id, kind="pivot", severity="warning", **_message(title, body)))
    db.commit()
    return {
        "event_type": "rain" if days.rain else "heat" if days.heat else "none",
        "moved_count": len(moved),
        "moved_tasks": moved,
        "urgent_tasks_added": added,
        "alert_title": title if moved else None,
    }
