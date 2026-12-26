from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.orm import Session

from app.database import get_db
from app.demo_seed import create_demo_farmer
from app.models import User
from app.schemas import TokenResponse, UserLogin, UserOut, UserPrefsUpdate, UserRegister
from app.security import create_access_token, get_current_user, hash_password, verify_password
from app.services.phones import accounts_with

router = APIRouter(prefix="/auth", tags=["Auth"])


@router.post("/register", response_model=TokenResponse, status_code=status.HTTP_201_CREATED)
def register(payload: UserRegister, db: Session = Depends(get_db)):
    phone = payload.phone.strip()
    if accounts_with(db, phone):
        raise HTTPException(status_code=400, detail="This phone number is already registered.")
    user = User(
        name=payload.name.strip(),
        phone=phone,
        password_hash=hash_password(payload.password),
        language=payload.language,
        area_unit=payload.area_unit,
    )
    db.add(user)
    db.commit()
    db.refresh(user)
    token = create_access_token(user.id, user.phone)
    return TokenResponse(access_token=token, user=UserOut.model_validate(user))


@router.post("/login", response_model=TokenResponse)
def login(payload: UserLogin, db: Session = Depends(get_db)):
    # The same number can be typed with or without +91 and spaces
    user = next((u for u in accounts_with(db, payload.phone)[:5] if verify_password(payload.password, u.password_hash)), None)
    if not user:
        raise HTTPException(status_code=401, detail="Invalid phone number or password.")
    token = create_access_token(user.id, user.phone)
    return TokenResponse(access_token=token, user=UserOut.model_validate(user))


@router.post("/demo", response_model=TokenResponse)
def demo_login(db: Session = Depends(get_db)):
    """One-tap private Demo Farmer account pre-loaded with a realistic Gujarat farm, soil card, plan & alerts."""
    user = create_demo_farmer(db)
    token = create_access_token(user.id, user.phone)
    return TokenResponse(access_token=token, user=UserOut.model_validate(user))


@router.get("/me", response_model=UserOut)
def get_me(current_user: User = Depends(get_current_user)):
    return UserOut.model_validate(current_user)


@router.patch("/me", response_model=UserOut)
def update_prefs(
    payload: UserPrefsUpdate,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    if payload.language is not None:
        current_user.language = payload.language
    if payload.area_unit is not None:
        current_user.area_unit = payload.area_unit
    if payload.name is not None:
        current_user.name = payload.name.strip()
    db.commit()
    db.refresh(current_user)
    return UserOut.model_validate(current_user)
