"""
Photo storage. Uses a public Supabase Storage bucket when configured, so photos survive
server restarts. Otherwise saves to the local disk (fine for development only).
"""

from __future__ import annotations

import secrets
from pathlib import Path
from typing import Optional

import httpx
from fastapi import HTTPException

from app.config import settings

_CONTENT_TYPES = {".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".png": "image/png", ".webp": "image/webp"}


def uses_supabase() -> bool:
    return bool(settings.SUPABASE_URL and settings.SUPABASE_SECRET_KEY)


def _supabase_headers(content_type: str) -> dict[str, str]:
    key = settings.SUPABASE_SECRET_KEY
    headers = {"apikey": key, "Content-Type": content_type}
    # New "sb_secret_" keys are not JWTs and must only go in apikey; legacy service_role keys need both.
    if not key.startswith("sb_"):
        headers["Authorization"] = f"Bearer {key}"
    return headers


def save_photo(data: bytes, filename: Optional[str], subdir: str) -> str:
    """Stores the photo under an unguessable name and returns its URL (or /uploads path). Blocking."""
    if len(data) > settings.MAX_UPLOAD_MB * 1024 * 1024:
        raise HTTPException(status_code=413, detail=f"Photo exceeds {settings.MAX_UPLOAD_MB} MB limit.")
    ext = Path(filename or "photo.jpg").suffix.lower()
    if ext not in _CONTENT_TYPES:
        ext = ".jpg"
    name = f"{secrets.token_hex(12)}{ext}"

    if uses_supabase():
        base = f"{settings.SUPABASE_URL.rstrip('/')}/storage/v1/object"
        bucket = settings.SUPABASE_BUCKET
        try:
            resp = httpx.post(
                f"{base}/{bucket}/{subdir}/{name}",
                content=data,
                headers=_supabase_headers(_CONTENT_TYPES[ext]),
                timeout=30.0,
            )
            resp.raise_for_status()
        except httpx.HTTPError as exc:
            raise HTTPException(status_code=502, detail="Could not save the photo. Please try again.") from exc
        return f"{base}/public/{bucket}/{subdir}/{name}"

    folder = settings.upload_path / subdir
    folder.mkdir(parents=True, exist_ok=True)
    (folder / name).write_bytes(data)
    return f"/uploads/{subdir}/{name}"
