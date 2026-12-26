"""Sign in with a code sent on WhatsApp, and the door through which our gateway keeps its files."""

from __future__ import annotations

import base64
import binascii
import hashlib
import hmac
import re
import time
from datetime import datetime

from fastapi import APIRouter, BackgroundTasks, Depends, Header, HTTPException, Request
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.config import settings
from app.database import get_db
from app.models import User, WhatsAppGateway
from app.schemas import (
    GatewayClaim,
    GatewaySave,
    TokenResponse,
    UserOut,
    WhatsAppNewPerson,
    WhatsAppPassword,
    WhatsAppStart,
    WhatsAppVerified,
    WhatsAppVerify,
)
from app.security import create_access_token, create_phone_ticket, hash_password, read_phone_ticket
from app.services import whatsapp
from app.services.phones import accounts_with, india_mobile
from app.services.whatsapp import WhatsAppProblem

router = APIRouter(tags=["WhatsApp sign-in"])
NO_PASSWORD = "none"  # verify_password never accepts this


def _refuse(problem: WhatsAppProblem) -> HTTPException:
    headers = {"Retry-After": str(problem.wait)} if problem.wait else None
    return HTTPException(status_code=problem.status, detail=problem.code, headers=headers)


def _mobile(typed: str) -> str:
    mobile = india_mobile(typed)
    if not mobile:
        raise HTTPException(status_code=400, detail="bad_number")
    return mobile


def _caller(request: Request) -> str:
    return request.headers.get("cf-connecting-ip") or (request.client.host if request.client else "?")


def _gateway(db: Session) -> tuple[str, str]:
    target = whatsapp.gateway(db)
    if not target:
        raise HTTPException(status_code=503, detail="unavailable")
    return target


def _session(user: User) -> TokenResponse:
    return TokenResponse(access_token=create_access_token(user.id, user.phone), user=UserOut.model_validate(user))


def _proved(ticket: str) -> str:
    mobile = read_phone_ticket(ticket)
    if not mobile:
        raise HTTPException(status_code=400, detail="code_expired")
    return mobile


@router.get("/auth/options")
def sign_in_options(background: BackgroundTasks, db: Session = Depends(get_db)):
    target = whatsapp.gateway(db)
    if target:
        background.add_task(whatsapp.wake, target[0])
    return {"whatsapp": bool(target)}


@router.post("/auth/whatsapp/start")
def send_code(payload: WhatsAppStart, request: Request, db: Session = Depends(get_db)):
    mobile = _mobile(payload.phone)
    target = _gateway(db)
    try:
        whatsapp.allow(f"ip:{_caller(request)}", 15)
        whatsapp.allow(f"to:{mobile}", 5)
        return {"expires_in": whatsapp.send_code(target, mobile)}
    except WhatsAppProblem as problem:
        raise _refuse(problem) from None


@router.post("/auth/whatsapp/verify", response_model=WhatsAppVerified)
def verify_code(payload: WhatsAppVerify, request: Request, db: Session = Depends(get_db)):
    mobile = _mobile(payload.phone)
    code = re.sub(r"\D", "", payload.code)
    if len(code) != 6:
        raise HTTPException(status_code=400, detail="wrong_code")
    target = _gateway(db)
    try:
        whatsapp.allow(f"try:{_caller(request)}", 40)
        whatsapp.check_code(target, mobile, code)
    except WhatsAppProblem as problem:
        raise _refuse(problem) from None

    ticket = create_phone_ticket(mobile)
    found = accounts_with(db, mobile)
    if not found:
        return WhatsAppVerified(ticket=ticket)
    user = found[0]
    had_password = user.password_hash != NO_PASSWORD
    first_time = user.phone_verified_at is None
    if first_time:
        # Until now anyone could have made this account with someone else's number, so what they know stops working
        user.phone_verified_at = datetime.utcnow()
        user.password_hash = NO_PASSWORD
        user.sessions_from = int(time.time())
        db.commit()
        db.refresh(user)
    return WhatsAppVerified(
        ticket=ticket, session=_session(user), ask_password=first_time, old_password_off=first_time and had_password
    )


@router.post("/auth/whatsapp/finish", response_model=TokenResponse)
def finish_new_account(payload: WhatsAppNewPerson, db: Session = Depends(get_db)):
    mobile = _proved(payload.ticket)
    name = payload.name.strip()
    if len(name) < 2:
        raise HTTPException(status_code=400, detail="bad_name")
    proved = [u for u in accounts_with(db, mobile) if u.phone_verified_at]
    if proved:  # tapped twice
        return _session(proved[0])
    language = payload.language if payload.language in ("en", "gu", "hi") else "en"
    user = User(name=name, phone=mobile, password_hash=NO_PASSWORD, language=language, phone_verified_at=datetime.utcnow())
    db.add(user)
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        raise HTTPException(status_code=409, detail="code_expired") from None
    db.refresh(user)
    return _session(user)


@router.post("/auth/whatsapp/password", response_model=TokenResponse)
def set_password(payload: WhatsAppPassword, db: Session = Depends(get_db)):
    """A new password for the person who just proved the number. Other phones are signed out."""
    mobile = _proved(payload.ticket)
    user = next((u for u in accounts_with(db, mobile) if u.phone_verified_at), None)
    if not user:
        raise HTTPException(status_code=400, detail="code_expired")
    user.password_hash = hash_password(payload.password)
    user.sessions_from = int(time.time())
    db.commit()
    db.refresh(user)
    return _session(user)


# --- only for our own gateway ---


def _only_gateway(x_gateway_token: str = Header("")) -> None:
    given = hashlib.sha256(x_gateway_token.encode()).hexdigest()
    if not settings.WHATSAPP_GATEWAY_HASH or not hmac.compare_digest(given, settings.WHATSAPP_GATEWAY_HASH):
        raise HTTPException(status_code=404, detail="Not Found")


@router.post("/whatsapp-gateway/claim", dependencies=[Depends(_only_gateway)], include_in_schema=False)
def claim(payload: GatewayClaim, db: Session = Depends(get_db)):
    """A starting gateway takes over from the copy before it and gets the saved files."""
    row = db.get(WhatsAppGateway, 1)
    if not row:
        row = WhatsAppGateway(id=1)
        db.add(row)
    row.instance = payload.instance
    files = base64.b64encode(row.files).decode() if row.files else ""
    db.commit()
    return {"files": files}


@router.put("/whatsapp-gateway/files", dependencies=[Depends(_only_gateway)], status_code=204, include_in_schema=False)
def save_files(payload: GatewaySave, db: Session = Depends(get_db)):
    row = db.query(WhatsAppGateway).filter(WhatsAppGateway.id == 1).with_for_update().first()
    if not row or row.instance != payload.instance:
        raise HTTPException(status_code=409, detail="replaced")
    try:
        row.files = base64.b64decode(payload.files, validate=True)
    except binascii.Error:
        raise HTTPException(status_code=400, detail="bad_files") from None
    row.url, row.api_key, row.linked, row.updated_at = payload.url, payload.api_key, payload.linked, datetime.utcnow()
    db.commit()
