from __future__ import annotations

import secrets
from datetime import date
from pathlib import Path
from typing import Optional

from fastapi import APIRouter, Depends, File, Form, HTTPException, UploadFile
from sqlalchemy.orm import Session

from app.config import settings
from app.database import get_db
from app.models import Alert, Farm, LeafCheck, PlanTask, SeasonPlan, User
from app.schemas import LeafCheckOut
from app.security import get_current_user
from app.services.ai_service import diagnose_leaf

router = APIRouter(tags=["Crop Health (Organic First)"])


def _owned_farm(db: Session, farm_id: int, user_id: int) -> Farm:
    farm = db.query(Farm).filter(Farm.id == farm_id, Farm.user_id == user_id).first()
    if not farm:
        raise HTTPException(status_code=404, detail="Farm not found.")
    return farm


@router.get("/farms/{farm_id}/leaf-checks", response_model=list[LeafCheckOut])
def list_leaf_checks(farm_id: int, db: Session = Depends(get_db), current_user: User = Depends(get_current_user)):
    _owned_farm(db, farm_id, current_user.id)
    return (
        db.query(LeafCheck)
        .filter(LeafCheck.farm_id == farm_id)
        .order_by(LeafCheck.created_at.desc())
        .all()
    )


@router.post("/farms/{farm_id}/leaf-check", response_model=LeafCheckOut, status_code=201)
async def create_leaf_check(
    farm_id: int,
    crop_id: str = Form(default="tomato"),
    farmer_note: str = Form(default=""),
    language: str = Form(default="en"),
    plot_id: Optional[int] = Form(default=None),
    photo: Optional[UploadFile] = File(default=None),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    farm = _owned_farm(db, farm_id, current_user.id)
    photo_url = None
    image_bytes = None
    mime_type = "image/jpeg"

    if photo and photo.filename:
        image_bytes = await photo.read()
        mime_type = photo.content_type or "image/jpeg"
        if len(image_bytes) > settings.MAX_UPLOAD_MB * 1024 * 1024:
            raise HTTPException(status_code=413, detail=f"Photo exceeds {settings.MAX_UPLOAD_MB} MB limit.")
        ext = Path(photo.filename).suffix.lower()
        if ext not in (".jpg", ".jpeg", ".png", ".webp"):
            ext = ".jpg"
        folder = settings.upload_path / "leaves"
        folder.mkdir(parents=True, exist_ok=True)
        name = f"{secrets.token_hex(12)}{ext}"
        (folder / name).write_bytes(image_bytes)
        photo_url = f"/uploads/leaves/{name}"

    diag = await diagnose_leaf(
        crop_id=crop_id,
        farmer_note=farmer_note,
        image_bytes=image_bytes,
        mime_type=mime_type,
        language=language,
    )

    check = LeafCheck(
        farm_id=farm.id,
        plot_id=plot_id,
        crop_id=crop_id,
        photo_url=photo_url,
        farmer_note=farmer_note.strip(),
        disease_id=diag["disease_id"],
        disease_name=diag["disease_name"],
        severity=diag["severity"],
        confidence=diag["confidence"],
        symptoms=diag["symptoms"],
        organic_options=diag["organic_options"],
        inorganic_options=diag["inorganic_options"],
        data_label=diag["data_label"],
    )
    db.add(check)
    db.commit()
    db.refresh(check)
    return check


@router.post("/leaf-checks/{check_id}/add-treatment-task")
def add_treatment_task(
    check_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    check = db.query(LeafCheck).filter(LeafCheck.id == check_id).first()
    if not check:
        raise HTTPException(status_code=404, detail="Leaf check not found.")
    _owned_farm(db, check.farm_id, current_user.id)

    plan = (
        db.query(SeasonPlan)
        .filter(SeasonPlan.farm_id == check.farm_id, SeasonPlan.status == "active")
        .order_by(SeasonPlan.created_at.desc())
        .first()
    )
    if not plan:
        raise HTTPException(status_code=400, detail="Create an active Season Plan first to add a treatment task.")

    first_org = check.organic_options[0] if check.organic_options else {"name": "Neem Oil 1500 ppm", "dose": "3 ml/L water", "source": "NCONF"}
    today = date.today()
    task = PlanTask(
        plan_id=plan.id,
        due_date=today,
        original_date=today,
        category="treatment",
        title=f"Organic Treatment: {first_org['name']} ({check.disease_name})",
        title_i18n={
            "en": f"Organic Treatment: {first_org['name']} ({check.disease_name})",
            "gu": f"ઓર્ગેનિક ઉપાય: {first_org['name']} ({check.disease_name})",
            "hi": f"जैविक उपचार: {first_org['name']} ({check.disease_name})",
        },
        description=f"Organic first! {first_org.get('timing', 'Spray in evening.')} Avoid chemical spray unless severe and confirmed locally.",
        description_i18n={
            "en": f"Organic first! {first_org.get('timing', 'Spray in evening.')}",
            "gu": f"પહેલાં ઓર્ગેનિક ઉપાય! {first_org.get('timing', 'સાંજે છંટકાવ કરો.')}",
            "hi": f"पहले जैविक उपाय! {first_org.get('timing', 'शाम को छिड़काव करें।')}",
        },
        quantity_text=first_org["dose"],
        quantity_breakdown={"priority_mode": "organic_first", "option": first_org["name"]},
        rule_source=first_org.get("source", "NCONF Organic Protocol"),
        status="pending",
        moved_reason=f"Added from Leaf Doctor check (#{check.id})",
        priority="urgent",
        is_organic=True,
        weather_sensitive=["rain"],
    )
    db.add(task)
    db.add(
        Alert(
            farm_id=check.farm_id,
            kind="disease",
            severity="warning" if check.severity != "High" else "urgent",
            title=f"Leaf Check Task Added: {check.disease_name}",
            message=f"Added organic-first treatment ({first_org['name']}) to today's tasks.",
            whatsapp_preview=f"🌿 FARM AI Leaf Alert\nDetected: {check.disease_name}\nFirst try (Organic): {first_org['name']} — {first_org['dose']}",
        )
    )
    db.commit()
    db.refresh(task)
    return {"task_id": task.id, "title": task.title, "due_date": str(task.due_date)}
