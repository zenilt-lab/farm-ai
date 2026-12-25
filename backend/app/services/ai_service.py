"""
Unified AI gateway: one shared structured-output function for:
- Soil Health Card extraction (photo -> structured NPK/pH values with human review flag)
- Simple multilingual crop recommendation explanations (NEVER changes rule quantities!)
- Leaf photo disease screening (organic-first mapping to verified treatments.json)
- Farm-grounded voice/chat assistant

When GEMINI_API_KEY is configured, calls Gemini REST API.
Otherwise returns smart deterministic, clearly labelled SIMULATED/FALLBACK answers
so the entire app runs seamlessly offline or without paid keys.
"""

from __future__ import annotations

import base64
import json
from typing import Any, Optional
import httpx

from app.config import settings
from app.services.rules_engine import load_treatments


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
        f"{settings.GEMINI_MODEL}:generateContent?key={settings.GEMINI_API_KEY}"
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
        async with httpx.AsyncClient(timeout=12.0) as client:
            resp = await client.post(endpoint, json=payload)
            resp.raise_for_status()
            body = resp.json()
        text = body["candidates"][0]["content"]["parts"][0]["text"]
        return json.loads(text)
    except Exception:
        return None


async def parse_soil_health_card(image_bytes: bytes, mime_type: str = "image/jpeg") -> dict[str, Any]:
    prompt = (
        "Extract Indian Soil Health Card values as strict JSON with keys: "
        "ph (float), ec (float or null), organic_carbon (float or null), "
        "nitrogen_kg_ha (float), phosphorus_kg_ha (float), potassium_kg_ha (float), "
        "zinc_ppm (float or null), iron_ppm (float or null), sulphur_ppm (float or null), "
        "soil_texture (one of loamy, clay_loam, sandy_loam, black_cotton, red_soil, alluvial). "
        "If unreadable return reasonable null values."
    )
    ai_res = await call_structured_ai(prompt, image_bytes=image_bytes, mime_type=mime_type)
    if ai_res and ai_res.get("ph") is not None:
        return {
            "data_label": "LIVE_AI",
            "needs_confirmation": True,
            "note": "Read from your Soil Health Card photo — please double-check every number before saving.",
            "values": ai_res,
        }
    return {
        "data_label": "SIMULATED",
        "needs_confirmation": True,
        "note": "Sample OCR preview (configure GEMINI_API_KEY for live photo reading) — please confirm or edit values.",
        "values": {
            "ph": 7.1,
            "ec": 0.42,
            "organic_carbon": 0.56,
            "nitrogen_kg_ha": 235.0,
            "phosphorus_kg_ha": 18.5,
            "potassium_kg_ha": 210.0,
            "zinc_ppm": 0.65,
            "iron_ppm": 4.8,
            "sulphur_ppm": 12.0,
            "soil_texture": "black_cotton",
        },
    }


def explain_crop_simple(crop_eval: dict[str, Any], language: str = "en") -> str:
    name_map = crop_eval["name"]
    name = name_map.get(language, name_map["en"])
    p_exp = crop_eval["profit_range_inr"]["expected"]
    w_mm = crop_eval["water_needed_mm"]
    risk = crop_eval["risk_level"]
    reasons = crop_eval.get("reasons", [])
    top_reason = reasons[0] if reasons else ""

    if language == "gu":
        risk_gu = {"Low": "ઓછું", "Medium": "મધ્યમ", "High": "વધારે"}.get(risk, risk)
        return (
            f"{name} તમારા ખેતર માટે યોગ્ય પસંદગી છે. અંદાજિત ચોખ્ખો નફો લગભગ ₹{p_exp:,} "
            f"(ગેરંટી નહીં), પાણીની જરૂર ~{w_mm} મીમી અને જોખમ {risk_gu} છે."
        )
    if language == "hi":
        risk_hi = {"Low": "कम", "Medium": "मध्यम", "High": "अधिक"}.get(risk, risk)
        return (
            f"{name} आपके खेत के लिए अच्छा विकल्प है। अनुमानित लाभ लगभग ₹{p_exp:,} "
            f"(अनुमान, गारंटी नहीं), पानी की जरूरत ~{w_mm} मिमी और जोखिम {risk_hi} है।"
        )
    return (
        f"{name} fits your field well: {top_reason}. Estimated net profit ~₹{p_exp:,} "
        f"(estimate only), water need ~{w_mm} mm, risk level {risk}."
    )


async def diagnose_leaf(
    crop_id: str,
    farmer_note: str,
    image_bytes: Optional[bytes] = None,
    mime_type: str = "image/jpeg",
    language: str = "en",
) -> dict[str, Any]:
    treatments = load_treatments()
    allowed_ids = [t["id"] for t in treatments]

    data_label = "SIMULATED"
    chosen_id = "early_blight"
    confidence = 0.74

    if image_bytes and settings.GEMINI_API_KEY:
        prompt = (
            f"You are an Indian agronomist assistant inspecting a {crop_id} leaf photo. "
            f"Farmer note: '{farmer_note}'. Pick the single closest id from {allowed_ids}. "
            f"Return JSON: {{\"disease_id\": \"...\", \"confidence\": 0.0-1.0}}."
        )
        res = await call_structured_ai(prompt, image_bytes=image_bytes, mime_type=mime_type)
        if res and res.get("disease_id") in allowed_ids:
            chosen_id = res["disease_id"]
            confidence = round(float(res.get("confidence", 0.78)), 2)
            data_label = "LIVE_AI"
    else:
        # Smart keyword match against farmer note for instant realistic behavior without API key
        note_l = (farmer_note or "").lower()
        for t in treatments:
            if crop_id in t["crops"] and any(kw in note_l for kw in t["keywords"]):
                chosen_id = t["id"]
                confidence = 0.81
                break
        else:
            if crop_id == "wheat":
                chosen_id = "yellow_rust" if "rust" in note_l or "orange" in note_l else "aphids_whitefly"
            elif crop_id == "cotton":
                chosen_id = "aphids_whitefly"
            else:
                chosen_id = "early_blight"

    match = next((t for t in treatments if t["id"] == chosen_id), treatments[0])
    return {
        "disease_id": match["id"],
        "disease_name": match["name"].get(language, match["name"]["en"]),
        "disease_name_i18n": match["name"],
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
