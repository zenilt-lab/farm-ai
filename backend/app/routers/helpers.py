"""People who do jobs on a farm from their own account."""

from __future__ import annotations

import re
from typing import Any

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session

from app.database import get_db
from app.models import Farm, FarmHelper, PlanTask, SeasonPlan, User
from app.schemas import AssignRequest, HelperAnswer, HelperCreate, HelperOut, PlanTaskOut
from app.security import get_current_user
from app.services.formatting import today_in_india

router = APIRouter(tags=["Helpers"])
MOST_HELPERS = 20


def _owned_farm(db: Session, farm_id: int, user_id: int) -> Farm:
    farm = db.query(Farm).filter(Farm.id == farm_id, Farm.user_id == user_id).first()
    if not farm:
        raise HTTPException(status_code=404, detail="Farm not found.")
    return farm


def _digits(phone: str) -> str:
    return re.sub(r"\D", "", phone)[-10:]  # +91 98250 12345 and 9825012345 are the same person


def _find_user(db: Session, phone: str) -> User | None:
    wanted = _digits(phone)
    if len(wanted) < 6:
        return None
    # The last digits narrow it down in the database; spaces and +91 are compared here
    rows = db.query(User).filter(User.phone.like(f"%{wanted[-1]}"), User.is_demo.is_(False)).all()
    same = [u for u in rows if _digits(u.phone) == wanted]
    return min(same, key=lambda u: (u.phone_verified_at is None, u.id), default=None)  # a proved number wins


def _take_jobs_back(db: Session, helper: FarmHelper) -> None:
    db.query(PlanTask).filter(PlanTask.helper_id == helper.id).update({"helper_id": None}, synchronize_session=False)


@router.get("/farms/{farm_id}/helpers", response_model=list[HelperOut])
def list_helpers(farm_id: int, db: Session = Depends(get_db), current_user: User = Depends(get_current_user)):
    return sorted(_owned_farm(db, farm_id, current_user.id).helpers, key=lambda h: h.id)


@router.post("/farms/{farm_id}/helpers", response_model=HelperOut, status_code=201)
def add_helper(
    farm_id: int, payload: HelperCreate, db: Session = Depends(get_db), current_user: User = Depends(get_current_user)
):
    """Asks a person who has an account. The farmer sees only the name they typed, never the one in the account."""
    farm = _owned_farm(db, farm_id, current_user.id)
    if current_user.is_demo:
        raise HTTPException(status_code=403, detail="demo")
    if len(farm.helpers) >= MOST_HELPERS:
        raise HTTPException(status_code=400, detail="too_many")
    person = _find_user(db, payload.phone)
    if not person:
        raise HTTPException(status_code=404, detail="no_account")
    if person.id == current_user.id:
        raise HTTPException(status_code=400, detail="yourself")
    helper = next((h for h in farm.helpers if h.user_id == person.id), None)
    if not helper:
        helper = FarmHelper(farm_id=farm.id, user_id=person.id)
        db.add(helper)
    helper.name = payload.name.strip() or "?"
    db.commit()
    db.refresh(helper)
    return helper


@router.delete("/farms/{farm_id}/helpers/{helper_id}", status_code=204)
def remove_helper(
    farm_id: int, helper_id: int, db: Session = Depends(get_db), current_user: User = Depends(get_current_user)
):
    farm = _owned_farm(db, farm_id, current_user.id)
    helper = db.query(FarmHelper).filter(FarmHelper.id == helper_id, FarmHelper.farm_id == farm.id).first()
    if not helper:
        raise HTTPException(status_code=404, detail="Person not found.")
    _take_jobs_back(db, helper)
    db.delete(helper)
    db.commit()


@router.post("/tasks/{task_id}/assign", response_model=PlanTaskOut)
def assign_task(
    task_id: int, payload: AssignRequest, db: Session = Depends(get_db), current_user: User = Depends(get_current_user)
):
    task = db.query(PlanTask).filter(PlanTask.id == task_id).first()
    if not task:
        raise HTTPException(status_code=404, detail="Task not found.")
    farm = _owned_farm(db, task.plan.farm_id, current_user.id)
    if payload.helper_id is not None and payload.helper_id not in {h.id for h in farm.helpers}:
        raise HTTPException(status_code=404, detail="Person not found.")
    task.helper_id = payload.helper_id
    db.commit()
    db.refresh(task)
    return task


@router.get("/my-jobs")
def my_jobs(db: Session = Depends(get_db), current_user: User = Depends(get_current_user)) -> list[dict[str, Any]]:
    """Farms of other people that ask for my help, and the jobs they gave me."""
    today = today_in_india()
    result = []
    for helper in db.query(FarmHelper).filter(FarmHelper.user_id == current_user.id).order_by(FarmHelper.id):
        farm, jobs = helper.farm, []
        if helper.status == "yes":
            rows = (
                db.query(PlanTask, SeasonPlan)
                .join(SeasonPlan, SeasonPlan.id == PlanTask.plan_id)
                .filter(PlanTask.helper_id == helper.id, PlanTask.status.in_(("pending", "done")))
                .order_by(PlanTask.due_date, PlanTask.id)
            )
            plots = {p.id: p.name for p in farm.plots}
            jobs = [
                {
                    **PlanTaskOut.model_validate(task).model_dump(mode="json"),
                    "crop_id": plan.crop_id,
                    "plot_name": plots.get(plan.plot_id),
                }
                for task, plan in rows
                if task.status == "pending" or (task.completed_at and (today - task.completed_at.date()).days <= 1)
            ]
        result.append(
            {
                "helper_id": helper.id,
                "status": helper.status,
                "farm_name": farm.name,
                "village": farm.village,
                "owner_name": farm.owner.name,
                "owner_phone": farm.owner.phone,
                # Where to go, only after saying yes
                "latitude": farm.latitude if helper.status == "yes" else None,
                "longitude": farm.longitude if helper.status == "yes" else None,
                "jobs": jobs,
            }
        )
    return result


@router.post("/my-jobs/{helper_id}", status_code=204)
def answer_farm(
    helper_id: int, payload: HelperAnswer, db: Session = Depends(get_db), current_user: User = Depends(get_current_user)
):
    """Yes: I help on this farm. No, also later: I stop, and the farmer gets the jobs back."""
    helper = db.query(FarmHelper).filter(FarmHelper.id == helper_id, FarmHelper.user_id == current_user.id).first()
    if not helper:
        raise HTTPException(status_code=404, detail="Farm not found.")
    if payload.yes:
        helper.status = "yes"
    else:
        _take_jobs_back(db, helper)
        db.delete(helper)
    db.commit()
