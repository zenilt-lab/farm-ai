"""One phone number, however it was typed."""

from __future__ import annotations

import re

from sqlalchemy import or_
from sqlalchemy.orm import Session

from app.models import User


def india_mobile(typed: str) -> str | None:
    """The 10 digits of an Indian mobile number: +91 98250 12345, 098250 12345 and 9825012345 are the same."""
    digits = re.sub(r"\D", "", typed)
    if len(digits) == 12 and digits.startswith("91"):
        digits = digits[2:]
    elif len(digits) == 11 and digits.startswith("0"):
        digits = digits[1:]
    return digits if re.fullmatch(r"[6-9]\d{9}", digits) else None


def accounts_with(db: Session, typed: str) -> list[User]:
    """Accounts with this number. One whose owner proved the number comes first, then the one with most farms."""
    typed = typed.strip()
    mobile = india_mobile(typed)
    if not mobile:
        return db.query(User).filter(User.phone == typed).all()
    rows = db.query(User).filter(or_(User.phone == typed, User.phone.like(f"%{mobile[-1]}")), User.is_demo.is_(False)).all()
    same = [u for u in rows if india_mobile(u.phone) == mobile]
    return sorted(same, key=lambda u: (u.phone_verified_at is None, -len(u.farms), u.id))
