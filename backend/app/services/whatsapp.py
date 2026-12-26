"""Asks our WhatsApp gateway (whatsapp-gateway/, built on OpenWA-OTP) to send and check sign-in codes."""

from __future__ import annotations

import threading
import time
from collections import defaultdict, deque

import httpx
from sqlalchemy.orm import Session

from app.models import WhatsAppGateway

SLUG = "farm-ai"
WAKE_SECONDS = 110  # the free gateway sleeps when nobody signs in
CONNECT_SECONDS = 40  # after waking, until WhatsApp itself is connected
HOUR = 3600

_lock = threading.Lock()
_sent: dict[str, deque[float]] = defaultdict(deque)
_places = threading.BoundedSemaphore(8)  # people waiting for the gateway at the same time
_last_wake = 0.0


class WhatsAppProblem(Exception):
    def __init__(self, code: str, status: int = 503, wait: int | None = None):
        super().__init__(code)
        self.code, self.status, self.wait = code, status, wait


def gateway(db: Session) -> tuple[str, str] | None:
    """Address and key, or None while no WhatsApp number is connected. Gives the database connection back."""
    row = db.get(WhatsAppGateway, 1)
    found = (row.url.rstrip("/"), row.api_key) if row and row.linked and row.url and row.api_key else None
    db.close()
    return found


def allow(key: str, most: int, seconds: int = HOUR) -> None:
    now = time.monotonic()
    with _lock:
        if len(_sent) > 5000:
            for old in [k for k, times in _sent.items() if not times or times[-1] < now - HOUR]:
                del _sent[old]
        times = _sent[key]
        while times and times[0] <= now - seconds:
            times.popleft()
        if len(times) >= most:
            raise WhatsAppProblem("too_many", 429, int(seconds - (now - times[0])) + 1)
        times.append(now)


def wake(url: str) -> None:
    """Called when someone opens the sign-in screen, so the gateway is ready when they need it."""
    global _last_wake
    if time.monotonic() - _last_wake < 300:
        return
    _last_wake = time.monotonic()
    try:
        httpx.get(f"{url}/health", timeout=WAKE_SECONDS)
    except httpx.HTTPError:
        pass


def _wait_until_ready(url: str) -> None:
    started = time.monotonic()
    awake_at = None
    while True:
        now = time.monotonic()
        try:
            res = httpx.get(f"{url}/health", timeout=60)
            if res.status_code == 200 and res.json().get("service") == "openwa-otp":
                if res.json().get("whatsappReady"):
                    return
                awake_at = awake_at or now
        except (httpx.HTTPError, ValueError):
            pass
        if now - started > WAKE_SECONDS or (awake_at and now - awake_at > CONNECT_SECONDS):
            raise WhatsAppProblem("unavailable")
        time.sleep(2)


def _post(target: tuple[str, str], action: str, body: dict) -> tuple[int, dict]:
    url, key = target
    try:
        res = httpx.post(f"{url}/api/v1/apps/{SLUG}/{action}", json=body, headers={"x-api-key": key}, timeout=60)
        data = res.json()
    except (httpx.HTTPError, ValueError):
        raise WhatsAppProblem("unavailable") from None
    return res.status_code, data if isinstance(data, dict) else {}


def send_code(target: tuple[str, str], mobile: str) -> int:
    """Sends a code and returns for how many seconds it works."""
    if not _places.acquire(blocking=False):
        raise WhatsAppProblem("unavailable")
    try:
        _wait_until_ready(target[0])
        status, data = _post(target, "send-otp", {"phone": f"91{mobile}"})
    finally:
        _places.release()
    if status == 200 and data.get("ok"):
        return int(data.get("expiresIn") or 300)
    if status == 429 and data.get("retryAfter"):
        raise WhatsAppProblem("wait", 429, int(data["retryAfter"]))
    if status == 400 and "not registered on WhatsApp" in str(data.get("error")):
        raise WhatsAppProblem("not_on_whatsapp", 400)
    raise WhatsAppProblem("unavailable")


def check_code(target: tuple[str, str], mobile: str, code: str) -> None:
    status, data = _post(target, "verify-otp", {"phone": f"91{mobile}", "otp": code})
    if status == 200 and data.get("ok") is True and data.get("verified") is True:
        return
    if status == 400 and data.get("attemptsLeft"):
        raise WhatsAppProblem("wrong_code", 400)
    if status == 400 or (status == 429 and "invalid attempts" in str(data.get("error"))):
        raise WhatsAppProblem("code_expired", 400)  # too old, used, or guessed too often: a new one is needed
    raise WhatsAppProblem("unavailable")
