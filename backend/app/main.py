from contextlib import asynccontextmanager
from fastapi import Depends, FastAPI, HTTPException, Response
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles
from sqlalchemy.orm import Session

from app.config import settings
from app.database import SessionLocal, engine, get_db, prepare_database
from app.models import StoredPhoto
from app.routers import alerts, assistant, auth, crops, farms, harvest, health, helpers, plans, soil, whatsapp
from app.services.market_service import seed_mandi_prices
from app.services.season_end import add_missing_end_jobs
from app.services.storage import backend_name


@asynccontextmanager
async def lifespan(_app: FastAPI):
    prepare_database()
    db = SessionLocal()
    try:
        seed_mandi_prices(db)
        add_missing_end_jobs(db)
    finally:
        db.close()
    yield


app = FastAPI(
    title=settings.APP_NAME,
    version=settings.APP_VERSION,
    description="FARM AI — Verified-rule agriculture planner, organic-first crop doctor, dynamic weather pivot, and voice assistant API.",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.origins_list,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# Photos saved on local disk (development)
app.mount("/uploads", StaticFiles(directory=str(settings.upload_path)), name="uploads")


@app.get("/photos/{path:path}", tags=["Photos"])
def get_photo(path: str, db: Session = Depends(get_db)):
    """Photos kept in the database. Names are random, so only someone given the link can open one."""
    photo = db.get(StoredPhoto, path)
    if not photo:
        raise HTTPException(status_code=404, detail="Photo not found.")
    headers = {"Cache-Control": "public, max-age=31536000, immutable", "X-Content-Type-Options": "nosniff"}
    return Response(photo.data, media_type=photo.content_type, headers=headers)


prefix = settings.API_V1_PREFIX
app.include_router(auth.router, prefix=prefix)
app.include_router(whatsapp.router, prefix=prefix)
app.include_router(farms.router, prefix=prefix)
app.include_router(soil.router, prefix=prefix)
app.include_router(crops.router, prefix=prefix)
app.include_router(plans.router, prefix=prefix)
app.include_router(plans.share_router)
app.include_router(helpers.router, prefix=prefix)
app.include_router(health.router, prefix=prefix)
app.include_router(harvest.router, prefix=prefix)
app.include_router(assistant.router, prefix=prefix)
app.include_router(alerts.router, prefix=prefix)


@app.get("/health", tags=["Health"])
def health_check():
    return {
        "status": "ok",
        "service": settings.APP_NAME,
        "version": settings.APP_VERSION,
        "database": engine.dialect.name,
        "photo_storage": backend_name(),
        "ai_mode": "LIVE_GEMINI" if settings.GEMINI_API_KEY else "GROUNDED_FALLBACK",
        "mandi_mode": "LIVE_AGMARKNET" if settings.DATA_GOV_IN_API_KEY else "SAMPLE_REFERENCE",
    }
