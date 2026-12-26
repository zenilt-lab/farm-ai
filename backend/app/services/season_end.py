"""Adds the harvest and selling jobs to plans that were made before these jobs existed."""

from __future__ import annotations

from sqlalchemy.orm import Session

from app.models import PlanTask, SeasonPlan
from app.services.rules_engine import for_sowing, generate_plan_tasks, load_crop

END_JOBS = ("harvest", "selling")


def add_missing_end_jobs(db: Session) -> int:
    """Safe to run at every start: a plan that has a harvest job is left alone."""
    has_harvest = db.query(PlanTask.plan_id).filter(PlanTask.category == "harvest")
    plans = db.query(SeasonPlan).filter(SeasonPlan.id.not_in(has_harvest)).all()
    for plan in plans:
        _, jobs = generate_plan_tasks(for_sowing(load_crop(plan.crop_id), plan.sowing_date), plan.sowing_date, plan.area_ha, farming_method=plan.farming_method)
        for job in jobs:
            if job["category"] in END_JOBS:
                db.add(PlanTask(plan_id=plan.id, **job))
    db.commit()
    return len(plans)
