from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session

from app.database import get_db
from app.models import Alert, Farm, User
from app.schemas import AlertOut
from app.security import get_current_user

router = APIRouter(tags=["Alerts"])


@router.get("/farms/{farm_id}/alerts", response_model=list[AlertOut])
def list_alerts(farm_id: int, db: Session = Depends(get_db), current_user: User = Depends(get_current_user)):
    farm = db.query(Farm).filter(Farm.id == farm_id, Farm.user_id == current_user.id).first()
    if not farm:
        raise HTTPException(status_code=404, detail="Farm not found.")
    return db.query(Alert).filter(Alert.farm_id == farm_id).order_by(Alert.created_at.desc()).all()


@router.post("/alerts/{alert_id}/read", response_model=AlertOut)
def mark_read(alert_id: int, db: Session = Depends(get_db), current_user: User = Depends(get_current_user)):
    alert = db.query(Alert).filter(Alert.id == alert_id).first()
    if not alert:
        raise HTTPException(status_code=404, detail="Alert not found.")
    farm = db.query(Farm).filter(Farm.id == alert.farm_id, Farm.user_id == current_user.id).first()
    if not farm:
        raise HTTPException(status_code=403, detail="Not authorized.")
    alert.read = True
    db.commit()
    db.refresh(alert)
    return alert
