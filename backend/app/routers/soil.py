from __future__ import annotations

import secrets
from pathlib import Path
from fastapi import APIRouter, Depends, File, HTTPException, UploadFile
from sqlalchemy.orm import Session

from app.config import settings
from app.database import get_db
from app.models import Farm, SoilTest, User
from app.schemas import SoilTestCreate, SoilTestOut
from app.security import get_current_user
from app.services.ai_service import parse_soil_health_card
from app.services.rules_engine import soil_rating

router = APIRouter(prefix="/farms/{farm_id}/soil-tests", tags=["Soil Tests"])


def _owned_farm(db: Session, farm_id: int, user_id: int) -> Farm:
    farm = db.query(Farm).filter(Farm.id == farm_id, Farm.user_id == user_id).first()
    if not farm:
        raise HTTPException(status_code=404, detail="Farm not found.")
    return farm


@router.get("", response_model=list[SoilTestOut])
def list_soil_tests(farm_id: int, db: Session = Depends(get_db), current_user: User = Depends(get_current_user)):
    _owned_farm(db, farm_id, current_user.id)
    return (
        db.query(SoilTest)
        .filter(SoilTest.farm_id == farm_id)
        .order_by(SoilTest.tested_on.desc(), SoilTest.id.desc())
        .all()
    )


@router.post("", response_model=SoilTestOut, status_code=201)
def create_soil_test(
    farm_id: int,
    payload: SoilTestCreate,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    farm = _owned_farm(db, farm_id, current_user.id)
    test = SoilTest(farm_id=farm.id, **payload.model_dump())
    db.add(test)
    # Keep farm's soil texture in sync with latest verified soil test
    if payload.soil_texture:
        farm.soil_type = payload.soil_texture
    db.commit()
    db.refresh(test)
    return test


@router.post("/scan-card")
async def scan_soil_health_card(
    farm_id: int,
    file: UploadFile = File(...),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    _owned_farm(db, farm_id, current_user.id)
    data = await file.read()
    if len(data) > settings.MAX_UPLOAD_MB * 1024 * 1024:
        raise HTTPException(status_code=413, detail=f"Image exceeds {settings.MAX_UPLOAD_MB} MB limit.")
    ext = Path(file.filename or "card.jpg").suffix.lower()
    if ext not in (".jpg", ".jpeg", ".png", ".webp"):
        ext = ".jpg"
    folder = settings.upload_path / "soil_cards"
    folder.mkdir(parents=True, exist_ok=True)
    name = f"{secrets.token_hex(12)}{ext}"
    (folder / name).write_bytes(data)

    parsed = await parse_soil_health_card(data, mime_type=file.content_type or "image/jpeg")
    parsed["card_photo_url"] = f"/uploads/soil_cards/{name}"
    vals = parsed["values"]
    parsed["ratings"] = {
        "n": soil_rating("n", float(vals.get("nitrogen_kg_ha") or 300)),
        "p": soil_rating("p", float(vals.get("phosphorus_kg_ha") or 18)),
        "k": soil_rating("k", float(vals.get("potassium_kg_ha") or 200)),
    }
    return parsed
