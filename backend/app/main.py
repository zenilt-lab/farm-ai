from contextlib import asynccontextmanager
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles

from app.config import settings
from app.database import Base, SessionLocal, engine
from app.routers import alerts, assistant, auth, crops, farms, harvest, health, plans, soil
from app.services.market_service import seed_mandi_prices
from app.services.storage import uses_supabase


@asynccontextmanager
async def lifespan(_app: FastAPI):
    Base.metadata.create_all(bind=engine)
    db = SessionLocal()
    try:
        seed_mandi_prices(db)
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

# Photos saved on local disk (development); with Supabase configured they are served from its bucket
app.mount("/uploads", StaticFiles(directory=str(settings.upload_path)), name="uploads")

prefix = settings.API_V1_PREFIX
app.include_router(auth.router, prefix=prefix)
app.include_router(farms.router, prefix=prefix)
app.include_router(soil.router, prefix=prefix)
app.include_router(crops.router, prefix=prefix)
app.include_router(plans.router, prefix=prefix)
app.include_router(plans.share_router)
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
        "photo_storage": "SUPABASE" if uses_supabase() else "LOCAL_DISK",
        "ai_mode": "LIVE_GEMINI" if settings.GEMINI_API_KEY else "GROUNDED_FALLBACK",
        "mandi_mode": "LIVE_AGMARKNET" if settings.DATA_GOV_IN_API_KEY else "SAMPLE_REFERENCE",
    }
