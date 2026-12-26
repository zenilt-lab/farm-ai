from pathlib import Path
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", env_file_encoding="utf-8", extra="ignore")

    APP_NAME: str = "FARM AI API"
    APP_VERSION: str = "1.0.0"
    API_V1_PREFIX: str = "/api/v1"

    DATABASE_URL: str = "sqlite:///./data/farmai.db"
    DB_POOL_SIZE: int = 2
    DB_MAX_OVERFLOW: int = 3

    REDIS_URL: str = ""

    JWT_SECRET_KEY: str = "dev-secret-change-in-production-farmai-2026-minimum-32"
    JWT_ALGORITHM: str = "HS256"
    JWT_EXPIRE_MINUTES: int = 60 * 24 * 7

    ALLOWED_ORIGINS: str = "*"
    UPLOAD_DIR: str = "./uploads"
    MAX_UPLOAD_MB: int = 10

    # Supabase Storage for photos (empty = local disk, which free hosts wipe on restart)
    SUPABASE_URL: str = ""
    SUPABASE_SECRET_KEY: str = ""
    SUPABASE_BUCKET: str = "farm-photos"

    GEMINI_API_KEY: str = ""
    # Tried in this order. The light models answer in seconds; the biggest free ones are often overloaded.
    GEMINI_MODELS: str = "gemini-3.5-flash-lite,gemini-3.1-flash-lite"
    GEMINI_LEAF_MODELS: str = "gemini-3.1-flash-lite,gemini-3.5-flash-lite"  # best order in our leaf photo test

    DATA_GOV_IN_API_KEY: str = ""
    # SHA-256 of the WhatsApp gateway's own token. It only lets us recognise the gateway, so it may be public.
    WHATSAPP_GATEWAY_HASH: str = "88cc0eb25cb90b69d0ce51afafd4d7884279721ef5de14fa45e719d0906101a0"
    PUBLIC_WEB_BASE_URL: str = "http://localhost:5173"

    @property
    def upload_path(self) -> Path:
        p = Path(self.UPLOAD_DIR)
        p.mkdir(parents=True, exist_ok=True)
        return p

    @property
    def origins_list(self) -> list[str]:
        raw = (self.ALLOWED_ORIGINS or "*").strip()
        if raw == "*":
            return ["*"]
        return [o.strip() for o in raw.split(",") if o.strip()]


settings = Settings()
