"""
Unified AI gateway: one shared structured-output function for:
- Soil Health Card extraction (photo -> structured NPK/pH values with human review flag)
- Simple multilingual crop recommendation explanations (NEVER changes rule quantities!)
- Leaf photo disease screening (organic-first mapping to verified treatments.json)
- Farm-grounded voice/chat assistant

When GEMINI_API_KEY is configured, calls Gemini REST API.
Otherwise photo reading reports that nothing was read (it never invents a result),
and the assistant answers from the farmer's own saved data.
"""

from __future__ import annotations

import base64
import json
import logging
from typing import Any, Optional
import httpx

from app.config import settings
from app.services.formatting import indian_number, litres_text
from app.services.rules_engine import load_treatments

logger = logging.getLogger("uvicorn.error")


async def call_structured_ai(
    prompt: str,
    image_bytes: Optional[bytes] = None,
    mime_type: str = "image/jpeg",
) -> Optional[dict[str, Any]]:
    """Optional Gemini structured JSON call. Returns None when unconfigured or unreachable."""
    if not settings.GEMINI_API_KEY:
        return None
    endpoint = (
        f"https://generativelanguage.googleapis.com/v1beta/models/"
        f"{settings.GEMINI_MODEL}:generateContent"
    )
    parts: list[dict[str, Any]] = [{"text": prompt}]
    if image_bytes:
        parts.append(
            {
                "inline_data": {
                    "mime_type": mime_type,
                    "data": base64.b64encode(image_bytes).decode("ascii"),
                }
            }
        )
    payload = {
        "contents": [{"parts": parts}],
        "generationConfig": {"response_mime_type": "application/json", "temperature": 0.2},
    }
    try:
        async with httpx.AsyncClient(timeout=30.0) as client:
            resp = await client.post(endpoint, json=payload, headers={"x-goog-api-key": settings.GEMINI_API_KEY})
            resp.raise_for_status()
            body = resp.json()
        text = body["candidates"][0]["content"]["parts"][0]["text"]
        return json.loads(text)
    except Exception as exc:
        logger.warning("Gemini request failed (%s): %s", settings.GEMINI_MODEL, exc)
        return None


_SOIL_LIMITS = {
    "ph": (3.5, 10.5),
    "ec": (0, 20),
    "organic_carbon": (0, 5),
    "nitrogen_kg_ha": (0, 1200),
    "phosphorus_kg_ha": (0, 500),
    "potassium_kg_ha": (0, 1500),
    "zinc_ppm": (0, 50),
    "iron_ppm": (0, 100),
    "sulphur_ppm": (0, 100),
}
_SOIL_TEXTURES = ("loamy", "clay_loam", "sandy_loam", "black_cotton", "red_soil", "alluvial")


def _number_in_range(value: Any, low: float, high: float) -> Optional[float]:
    try:
        number = float(value)
    except (TypeError, ValueError):
        return None
    return number if low <= number <= high else None


async def parse_soil_health_card(image_bytes: bytes, mime_type: str = "image/jpeg") -> dict[str, Any]:
    """Reads the card photo. Values it could not read stay None; they are never filled with sample numbers."""
    prompt = (
        "Extract Indian Soil Health Card values as strict JSON with keys: "
        "ph, ec, organic_carbon, nitrogen_kg_ha, phosphorus_kg_ha, potassium_kg_ha, "
        "zinc_ppm, iron_ppm, sulphur_ppm (each a float or null), "
        f"soil_texture (one of {', '.join(_SOIL_TEXTURES)}, or null). "
        "Use null for anything not clearly readable on the card. Never guess or estimate a value."
    )
    ai_res = await call_structured_ai(prompt, image_bytes=image_bytes, mime_type=mime_type)
    if not isinstance(ai_res, dict):
        ai_res = {}
    values: dict[str, Any] = {k: _number_in_range(ai_res.get(k), lo, hi) for k, (lo, hi) in _SOIL_LIMITS.items()}
    if any(v is not None for v in values.values()):
        texture = ai_res.get("soil_texture")
        values["soil_texture"] = texture if texture in _SOIL_TEXTURES else None
        return {
            "data_label": "LIVE_AI",
            "needs_confirmation": True,
            "note": "Read from your card. Check every number, and fill in any that are blank.",
            "values": values,
        }
    return {
        "data_label": "NOT_READ",
        "needs_confirmation": True,
        "note": "We could not read this card. Please type the numbers from your card below.",
        "values": {**values, "soil_texture": None},
    }


def explain_crop_simple(crop_eval: dict[str, Any], language: str = "en") -> str:
    name_map = crop_eval["name"]
    name = name_map.get(language, name_map["en"])
    profit = indian_number(crop_eval["profit_range_inr"]["expected"])
    water = litres_text(crop_eval["water_liters_total_estimate"], language)
    good_fit = crop_eval["score"] >= 60
    risk = crop_eval["risk_level"]
    reasons = crop_eval.get("reasons", [])
    top_reason = reasons[0] if reasons else ""

    if language == "gu":
        risk_gu = {"Low": "ઓછું", "Medium": "મધ્યમ", "High": "વધારે"}.get(risk, risk)
        return (
            f"{name} તમારા ખેતર માટે {'યોગ્ય' if good_fit else 'બહુ યોગ્ય નહીં એવી'} પસંદગી છે. અંદાજિત નફો લગભગ ₹{profit} "
            f"(ગેરંટી નહીં), પાણીની જરૂર {water} અને જોખમ {risk_gu} છે."
        )
    if language == "hi":
        risk_hi = {"Low": "कम", "Medium": "मध्यम", "High": "अधिक"}.get(risk, risk)
        return (
            f"{name} आपके खेत के लिए {'अच्छा' if good_fit else 'कम उपयुक्त'} विकल्प है। अनुमानित लाभ लगभग ₹{profit} "
            f"(अनुमान, गारंटी नहीं), पानी की जरूरत {water} और जोखिम {risk_hi} है।"
        )
    return (
        f"{name} {'suits' if good_fit else 'does not suit'} your field: {top_reason}. Estimated profit about ₹{profit} "
        f"(not guaranteed), water needed {water}, risk {risk}."
    )


# Only these results name a disease, so only these may add a treatment to the plan.
TRUSTED_LEAF_LABELS = ("LIVE_AI", "NOTE_MATCH")
_MIN_LEAF_CONFIDENCE = 0.5

_LEAF_NOT_IDENTIFIED = {
    "name": {"en": "Not identified", "gu": "ઓળખી શકાયું નથી", "hi": "पहचान नहीं हो सकी"},
    "advice": {
        "en": "We could not identify a problem. Take a clear close-up photo in daylight, describe what you see, or show the leaf to your local agriculture officer.",
        "gu": "અમે સમસ્યા ઓળખી શક્યા નથી. દિવસના અજવાળામાં નજીકથી સ્પષ્ટ ફોટો લો, શું દેખાય છે તે લખો, અથવા પાન તમારા ખેતીવાડી અધિકારીને બતાવો.",
        "hi": "हम समस्या पहचान नहीं सके। दिन की रोशनी में पास से साफ फोटो लें, जो दिखे वह लिखें, या पत्ती अपने कृषि अधिकारी को दिखाएं।",
    },
}


def _match_farmer_note(crop_id: str, farmer_note: str) -> Optional[dict[str, Any]]:
    """Best keyword match from the farmer's own words. Never concludes that a leaf is healthy."""
    note = (farmer_note or "").lower()
    best, best_hits = None, 0
    for t in load_treatments():
        if t["id"] == "healthy_leaf" or crop_id not in t["crops"]:
            continue
        hits = sum(kw in note for kw in t["keywords"])
        if hits > best_hits:
            best, best_hits = t, hits
    return best


async def diagnose_leaf(
    crop_id: str,
    farmer_note: str,
    image_bytes: Optional[bytes] = None,
    mime_type: str = "image/jpeg",
    language: str = "en",
) -> dict[str, Any]:
    """Names a disease only from a real AI reading or the farmer's own description; otherwise says so."""
    options = {t["id"]: t for t in load_treatments() if crop_id in t["crops"]}
    match: Optional[dict[str, Any]] = None
    confidence = 0.0
    data_label = "NOT_IDENTIFIED"

    if image_bytes:
        prompt = (
            f"You are an Indian agronomist assistant inspecting a {crop_id} leaf photo. "
            f"Farmer note: {json.dumps(farmer_note, ensure_ascii=False)}. "
            f"Pick the id that matches the photo from {[*options, 'unknown']}. "
            "Use 'unknown' if the photo is not a leaf, is unclear, or fits none of them. "
            'Return JSON: {"disease_id": "...", "confidence": 0.0-1.0}.'
        )
        res = await call_structured_ai(prompt, image_bytes=image_bytes, mime_type=mime_type)
        if isinstance(res, dict):
            score = _number_in_range(res.get("confidence"), 0, 1) or 0.0
            candidate = options.get(str(res.get("disease_id")))
            if candidate and score >= _MIN_LEAF_CONFIDENCE:
                match, confidence, data_label = candidate, round(score, 2), "LIVE_AI"

    if match is None:
        match = _match_farmer_note(crop_id, farmer_note)
        if match:
            data_label = "NOTE_MATCH"

    if match is None:
        return {
            "disease_id": "unknown",
            "disease_name": _LEAF_NOT_IDENTIFIED["name"][language],
            "severity": "Unknown",
            "confidence": 0.0,
            "symptoms": _LEAF_NOT_IDENTIFIED["advice"][language],
            "organic_options": [],
            "inorganic_options": [],
            "data_label": data_label,
        }
    return {
        "disease_id": match["id"],
        "disease_name": match["name"].get(language, match["name"]["en"]),
        "severity": match["severity"],
        "confidence": confidence,
        "symptoms": match["symptoms"].get(language, match["symptoms"]["en"]),
        "organic_options": match["organic_first"],
        "inorganic_options": match["inorganic_fallback"],
        "data_label": data_label,
    }


async def answer_farm_question(
    message: str,
    context: dict[str, Any],
    language: str = "en",
) -> dict[str, Any]:
    """Answers farmer voice/text questions strictly grounded in their own farm data."""
    if settings.GEMINI_API_KEY:
        prompt = (
            f"You are FARM AI, a friendly, concise helper speaking to an Indian farmer in language='{language}'. "
            "Keep answer under 3 short simple sentences. NEVER invent fertilizer/spray quantities — "
            "refer strictly to the quantities in the provided farm context JSON. "
            f"Farm Context: {json.dumps(context, default=str)}\n"
            f"Farmer asked: {message}\n"
            "Return JSON: {\"reply\": \"...\"}"
        )
        res = await call_structured_ai(prompt)
        if res and res.get("reply"):
            return {"reply": res["reply"], "data_label": "LIVE_AI", "language": language}

    # Deterministic grounded reply fallback (works 100% offline/free!)
    msg_l = message.lower()
    farm_name = context.get("farm_name", "your farm")
    today_tasks = context.get("today_tasks", [])
    weather = context.get("weather_current", {})
    temp = weather.get("temp_c", "—")
    plan_summary = context.get("active_plan_summary", {})
    crop_name = plan_summary.get("crop_name", "")

    if any(k in msg_l for k in ["task", "today", "do", "કામ", "આજે", "काम", "आज"]):
        if today_tasks:
            first = today_tasks[0]
            if language == "gu":
                reply = f"આજે {farm_name} પર {len(today_tasks)} કામ છે. પહેલું: {first['title']} ({first['quantity_text']})."
            elif language == "hi":
                reply = f"आज {farm_name} पर {len(today_tasks)} काम हैं। पहला: {first['title']} ({first['quantity_text']})।"
            else:
                reply = f"You have {len(today_tasks)} pending task(s) on {farm_name}. First up: {first['title']} — {first['quantity_text']}."
        else:
            reply = (
                "આજે કોઈ બાકી કામ નથી! તમારા પાકની દેખરેખ રાખો."
                if language == "gu"
                else "आज कोई काम बाकी नहीं है! खेत की निगरानी करते रहें।"
                if language == "hi"
                else f"No urgent pending tasks right now for {farm_name}. Keep monitoring soil moisture!"
            )
    elif any(k in msg_l for k in ["weather", "rain", "water", "temp", "વરસાદ", "હવામાન", "પાણી", "बारिश", "मौसम", "पानी"]):
        if language == "gu":
            reply = f"હાલમાં {farm_name} નું તાપમાન લગભગ {temp}°C છે. વરસાદની આગાહી હોય તો છંટકાવ અને પિયત રોકો."
        elif language == "hi":
            reply = f"अभी {farm_name} का तापमान लगभग {temp}°C है। बारिश का अनुमान हो तो छिड़काव और सिंचाई रोक दें।"
        else:
            reply = f"Current temperature near {farm_name} is ~{temp}°C. If rain is forecast, use the Weather Pivot button to pause spraying and watering."
    elif any(k in msg_l for k in ["fertilizer", "urea", "dap", "seed", "ખાતર", "યુરિયા", "બિયારણ", "खाद", "यूरिया", "बीज"]):
        npk = (plan_summary.get("quantities_summary") or {}).get("npk", {})
        bags = npk.get("bags", {})
        if crop_name and bags:
            reply = (
                f"તમારા {crop_name} પ્લાન (ICAR નિયમ મુજબ) માટે કુલ જરૂર: યુરિયા {bags.get('urea_45kg')} થેલી, DAP {bags.get('dap_50kg')} થેલી, MOP {bags.get('mop_50kg')} થેલી."
                if language == "gu"
                else f"आपकी {crop_name} योजना (सत्यापित नियम अनुसार) में कुल जरूरत: यूरिया {bags.get('urea_45kg')} बोरी, DAP {bags.get('dap_50kg')} बोरी, MOP {bags.get('mop_50kg')} बोरी।"
                if language == "hi"
                else f"Per your verified rule plan for {crop_name}: Urea {bags.get('urea_45kg')} bags (45 kg), DAP {bags.get('dap_50kg')} bags (50 kg), MOP {bags.get('mop_50kg')} bags (50 kg). Always follow your split dates."
            )
        else:
            reply = "Create a Season Plan first so I can read your exact verified fertilizer bags from your Soil Health Card."
    elif any(k in msg_l for k in ["disease", "leaf", "organic", "pest", "રોગ", "પાન", "ઓર્ગેનિક", "रोग", "पत्ती", "जैविक"]):
        reply = (
            "પાનનો ફોટો પાડીને Leaf Doctor માં અપલોડ કરો. અમે પહેલાં ઓર્ગેનિક ઉપાય (લીમડાનું તેલ, ટ્રાયકોડર્મા) બતાવીએ છીએ."
            if language == "gu"
            else "पत्ती की फोटो Leaf Doctor में अपलोड करें। हम सबसे पहले जैविक उपाय (नीम तेल, ट्राइकोडर्मा) बताते हैं।"
            if language == "hi"
            else "Open Crop Health and take a clear photo of the leaf. FARM AI always suggests organic-first options (Neem oil, Trichoderma, sticky traps) before chemicals."
        )
    else:
        reply = (
            f"નમસ્તે! {farm_name} વિશે તમે આજનું કામ, હવામાન, ખાતર, રોગ અથવા મંડી ભાવ પૂછી શકો છો."
            if language == "gu"
            else f"नमस्ते! {farm_name} के बारे में आप आज का काम, मौसम, खाद, रोग या मंडी भाव पूछ सकते हैं।"
            if language == "hi"
            else f"Hello! For {farm_name}, you can ask me about today's tasks, weather, verified fertilizer bags, leaf health, or mandi price estimates."
        )

    return {"reply": reply, "data_label": "GROUNDED_FALLBACK", "language": language}
