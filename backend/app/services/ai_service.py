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

import asyncio
import base64
import json
import logging
from typing import Any, Optional
import httpx

from app.config import settings
from app.services.formatting import indian_number, litres_text
from app.services.leaf_model import second_opinion
from app.services.rules_engine import load_treatments

logger = logging.getLogger("uvicorn.error")


async def call_structured_ai(
    prompt: str,
    image_bytes: Optional[bytes] = None,
    mime_type: str = "image/jpeg",
    models: Optional[str] = None,
) -> Optional[dict[str, Any]]:
    """Optional Gemini structured JSON call. Returns None when unconfigured or unreachable."""
    if not settings.GEMINI_API_KEY:
        return None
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
    for model in filter(None, (m.strip() for m in (models or settings.GEMINI_MODELS).split(","))):
        try:
            async with httpx.AsyncClient(timeout=12.0) as client:
                resp = await client.post(
                    f"https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent",
                    json=payload,
                    headers={"x-goog-api-key": settings.GEMINI_API_KEY},
                )
                resp.raise_for_status()
                body = resp.json()
            answer = json.loads("".join(p.get("text", "") for p in body["candidates"][0]["content"]["parts"]))
            if isinstance(answer, dict):
                return answer
            logger.warning("Gemini %s gave an answer of the wrong kind", model)
        except httpx.HTTPStatusError as exc:
            logger.warning("Gemini %s refused: %s", model, exc.response.status_code)
        except Exception as exc:
            logger.warning("Gemini %s failed: %s", model, type(exc).__name__)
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


# Common problems without a checked treatment in treatments.json. The app says the name and sends the farmer
# to an expert, instead of forcing the photo onto the nearest disease it can treat.
_OTHER_PROBLEMS: dict[str, dict[str, Any]] = {
    "late_blight": {"crops": ["tomato"], "look": "large water-soaked grey-brown patches", "en": "Late blight", "gu": "પાછોતરો સુકારો (લેટ બ્લાઈટ)", "hi": "पछेती झुलसा (लेट ब्लाइट)"},
    "leaf_curl_virus": {"crops": ["tomato", "cotton"], "look": "leaves curled up, small, thick or yellow veins", "en": "Leaf curl virus", "gu": "પાન કોકડાવાનો વાયરસ", "hi": "पत्ती मरोड़ वायरस"},
    "bacterial_spot": {"crops": ["tomato", "cotton"], "look": "small dark greasy spots, or angular water-soaked spots between the veins", "en": "Bacterial leaf spot", "gu": "બેક્ટેરિયાથી થતા પાનનાં ટપકાં", "hi": "जीवाणु पत्ती धब्बा"},
    "leaf_mold": {"crops": ["tomato"], "look": "yellow patches above, olive mould below", "en": "Leaf mold", "gu": "પાનની ફૂગ (લીફ મોલ્ડ)", "hi": "पत्ती फफूंद (लीफ मोल्ड)"},
    "brown_rust": {"crops": ["wheat"], "look": "scattered round orange-brown pustules", "en": "Brown (leaf) rust", "gu": "બદામી ગેરુ", "hi": "भूरा रतुआ"},
    "black_rust": {"crops": ["wheat"], "look": "long dark brown pustules, also on the stem", "en": "Black (stem) rust", "gu": "કાળો ગેરુ", "hi": "काला रतुआ"},
    "powdery_mildew": {"crops": ["wheat", "tomato", "cotton", "groundnut"], "look": "white powder", "en": "Powdery mildew", "gu": "ભૂકી છારો", "hi": "चूर्णिल आसिता"},
    "groundnut_rust": {"crops": ["groundnut"], "look": "many tiny orange-brown pustules, mostly below the leaf", "en": "Groundnut rust", "gu": "મગફળીનો ગેરુ", "hi": "मूंगफली का रतुआ"},
    "leaf_miner": {"crops": ["tomato", "groundnut", "cotton"], "look": "winding white lines or folded leaflets", "en": "Leaf miner", "gu": "પાન કોરીયું", "hi": "पत्ती सुरंगक"},
    "spider_mites": {"crops": ["tomato", "cotton", "groundnut"], "look": "fine yellow dots and webbing", "en": "Spider mites", "gu": "પાન કથીરી", "hi": "मकड़ी (माइट)"},
    "nutrient_shortage": {"crops": ["wheat", "tomato", "cotton", "groundnut"], "look": "yellowing without powder or spots", "en": "Shortage of plant food", "gu": "પોષક તત્ત્વની ખામી", "hi": "पोषक तत्व की कमी"},
    "septoria": {"crops": ["tomato", "wheat"], "look": "many small spots with a grey centre, or long tan blotches with tiny black dots", "en": "Septoria leaf spot", "gu": "સેપ્ટોરિયા પાનનાં ટપકાં", "hi": "सेप्टोरिया पत्ती धब्बा"},
    "mosaic_virus": {"crops": ["tomato"], "look": "light and dark green patches, twisted leaf", "en": "Mosaic virus", "gu": "મોઝેક વાયરસ", "hi": "मोज़ेक वायरस"},
    "jassids": {"crops": ["cotton"], "look": "leaf edges yellow, then bronze or red, curling down", "en": "Jassids (leaf hoppers)", "gu": "લીલા તડતડીયા (જેસિડ)", "hi": "हरा फुदका (जैसिड)"},
    "leaf_reddening": {"crops": ["cotton"], "look": "the whole leaf turns red or purple", "en": "Leaf reddening", "gu": "પાન લાલ થવાં", "hi": "पत्तियां लाल होना"},
    "herbicide_damage": {"crops": ["cotton"], "look": "new leaves narrow and stretched like fingers", "en": "Weed-killer damage", "gu": "નીંદણનાશક દવાથી નુકસાન", "hi": "खरपतवारनाशक से नुकसान"},
    "rosette_virus": {"crops": ["groundnut"], "look": "short bushy plant with pale, patchy leaves", "en": "Rosette virus", "gu": "રોઝેટ વાયરસ", "hi": "रोज़ेट वायरस"},
}
_LEAF_MAYBE = {
    "name": {"en": "Maybe: {problem}", "gu": "કદાચ: {problem}", "hi": "शायद: {problem}"},
    "advice": {
        "en": "This looks like {problem}, but we are not sure. Do not spray yet. Show the leaf to your agriculture officer today.",
        "gu": "આ {problem} જેવું લાગે છે, પણ ખાતરી નથી. હમણાં છંટકાવ ન કરો. આજે જ પાન તમારા ખેતીવાડી અધિકારીને બતાવો.",
        "hi": "यह {problem} जैसा लगता है, पर पक्का नहीं है। अभी छिड़काव न करें। आज ही पत्ती अपने कृषि अधिकारी को दिखाएं।",
    },
}

# Measured on 66 tomato field photos (Dec 2026): when both checks gave the same name it was right 24 of 28 times.
# When they differed, one of the two names was right 27 of 38 times. One check alone is right a little over half the time,
# on every crop. So a photo result is always a "maybe", and never leads to a chemical.
_CHECKS_AGREE = {
    "en": "Two checks gave the same answer.",
    "gu": "બે તપાસમાં એક જ જવાબ આવ્યો.",
    "hi": "दो जांचों में एक ही जवाब आया।",
}
_EITHER = {"en": "{} or {}", "gu": "{} અથવા {}", "hi": "{} या {}"}
_CHECKS_DIFFER = {
    "en": "Two checks gave different answers: {problem}. Do not spray yet. Take one more close photo in daylight, or show the leaf to your agriculture officer.",
    "gu": "બે તપાસમાં જુદા જવાબ આવ્યા: {problem}. હમણાં છંટકાવ ન કરો. દિવસના અજવાળામાં નજીકથી બીજો ફોટો લો, અથવા પાન તમારા ખેતીવાડી અધિકારીને બતાવો.",
    "hi": "दो जांचों में अलग जवाब आए: {problem}। अभी छिड़काव न करें। दिन की रोशनी में पास से एक और फोटो लें, या पत्ती अपने कृषि अधिकारी को दिखाएं।",
}
_COMPARE_FIRST = {
    "en": "Look for this: {symptoms} The photo check is often wrong. If it does not match, do nothing yet. Ask your agriculture officer before using any chemical.",
    "gu": "આ નિશાની જુઓ: {symptoms} ફોટો તપાસ ઘણી વાર ખોટી પડે છે. મેળ ન ખાય તો હમણાં કંઈ ન કરો. કોઈ પણ રાસાયણિક દવા પહેલાં ખેતીવાડી અધિકારીને પૂછો.",
    "hi": "यह निशानी देखें: {symptoms} फोटो जांच कई बार गलत होती है। मेल न खाए तो अभी कुछ न करें। कोई भी रासायनिक दवा से पहले कृषि अधिकारी से पूछें।",
}
_NO_PROBLEM_SEEN = {
    "name": {"en": "No clear problem seen", "gu": "કોઈ ચોખ્ખી તકલીફ દેખાતી નથી", "hi": "कोई साफ समस्या नहीं दिखी"},
    "advice": {
        "en": "The photo check can miss a disease. If the plant looks sick to you, show the leaf to your agriculture officer.",
        "gu": "ફોટો તપાસમાં રોગ ચૂકી જવાય છે. છોડ તમને બીમાર લાગે તો પાન ખેતીવાડી અધિકારીને બતાવો.",
        "hi": "फोटो जांच में रोग छूट सकता है। पौधा आपको बीमार लगे तो पत्ती कृषि अधिकारी को दिखाएं।",
    },
}

_LEAF_CHECK_BUSY = {
    "name": {"en": "Photo not checked", "gu": "ફોટો તપાસાયો નથી", "hi": "फोटो की जांच नहीं हुई"},
    "advice": {
        "en": "The photo check is busy now. Your photo is fine. Try again after some time, or write what you see.",
        "gu": "ફોટો તપાસ અત્યારે વ્યસ્ત છે. તમારો ફોટો બરાબર છે. થોડી વાર પછી ફરી પ્રયત્ન કરો, અથવા શું દેખાય છે તે લખો.",
        "hi": "फोटो जांच अभी व्यस्त है। आपकी फोटो ठीक है। कुछ देर बाद फिर कोशिश करें, या जो दिखे वह लिखें।",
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
    not_found = _LEAF_NOT_IDENTIFIED
    agreed = False  # both photo checks gave the same name
    problem: Optional[str] = None  # named by the photo check, but without a checked treatment

    if image_bytes:
        others = {k: [v["en"], v["look"]] for k, v in _OTHER_PROBLEMS.items() if crop_id in v["crops"]}
        prompt = (
            f"You are an Indian plant doctor inspecting a photo of a {crop_id} plant. "
            f"Farmer note: {json.dumps(farmer_note, ensure_ascii=False)}. "
            "First write what is really visible: spots (shape, rings, colour, dry or water-soaked), powder, insects, curling. "
            f"Then pick one id from {[*options, *others, 'unknown']}. "
            f"What they look like: {json.dumps({k: [t['name']['en'], t['symptoms']['en']] for k, t in options.items()} | others)}. "
            "Choose insects only if you can see insects, honeydew or their damage. "
            "An evenly green leaf without spots or insects is healthy, even if it is slightly bent or shiny. "
            "Use 'unknown' if the photo is not this crop, is unclear, or shows something not in the list. A wrong name makes the farmer buy the wrong spray. "
            'Return JSON: {"seen": "...", "disease_id": "...", "confidence": 0.0-1.0}.'
        )
        res, second = await asyncio.gather(
            call_structured_ai(prompt, image_bytes=image_bytes, mime_type=mime_type, models=settings.GEMINI_LEAF_MODELS),
            asyncio.to_thread(second_opinion, crop_id, image_bytes),
        )
        if res is None and settings.GEMINI_API_KEY:
            not_found = _LEAF_CHECK_BUSY  # do not blame the farmer's photo
        if isinstance(res, dict):
            score = _number_in_range(res.get("confidence"), 0, 1) or 0.0
            candidate = options.get(str(res.get("disease_id")))
            first = candidate["id"] if candidate else res.get("disease_id") if res.get("disease_id") in others else None
            agreed = first is not None and first == second
            if candidate and candidate["id"] == "healthy_leaf":
                not_found = _NO_PROBLEM_SEEN  # what the farmer wrote still counts more
            elif first and score >= _MIN_LEAF_CONFIDENCE and second not in (None, first, "healthy_leaf"):
                # two different names: say both, and offer no treatment
                names = [options[i]["name"][language] if i in options else _OTHER_PROBLEMS[i][language] for i in (first, second)]
                problem = _EITHER[language].format(*names)
                not_found = {
                    "name": {language: _LEAF_MAYBE["name"][language].format(problem=problem)},
                    "advice": {language: _CHECKS_DIFFER[language].format(problem=problem)},
                }
            elif candidate and score >= _MIN_LEAF_CONFIDENCE:
                match, confidence, data_label = candidate, round(score, 2), "LIVE_AI"
            elif res.get("disease_id") in others and score >= _MIN_LEAF_CONFIDENCE:
                problem = _OTHER_PROBLEMS[res["disease_id"]][language]
                not_found = {part: {language: text[language].format(problem=problem)} for part, text in _LEAF_MAYBE.items()}
                if agreed:
                    not_found["advice"][language] = f"{_CHECKS_AGREE[language]} {not_found['advice'][language]}"

    if match is None and problem is None:
        match = _match_farmer_note(crop_id, farmer_note)
        if match:
            data_label = "NOTE_MATCH"

    if match is None:
        return {
            "disease_id": "unknown",
            "disease_name": not_found["name"][language],
            "severity": "Unknown",
            "confidence": 0.0,
            "symptoms": not_found["advice"][language],
            "organic_options": [],
            "inorganic_options": [],
            "data_label": data_label,
        }
    name = match["name"].get(language, match["name"]["en"])
    symptoms = match["symptoms"].get(language, match["symptoms"]["en"])
    chemicals = match["inorganic_fallback"]
    if data_label == "LIVE_AI":
        chemicals = []
        name = _LEAF_MAYBE["name"][language].format(problem=name)
        symptoms = _COMPARE_FIRST[language].format(symptoms=symptoms)
        if agreed:
            symptoms = f"{_CHECKS_AGREE[language]} {symptoms}"
    return {
        "disease_id": match["id"],
        "disease_name": name,
        "severity": match["severity"],
        "confidence": confidence,
        "symptoms": symptoms,
        "organic_options": match["organic_first"],
        "inorganic_options": chemicals,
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
            f"You are FARM AI, a helper talking with an Indian farmer. Answer only in "
            f"{ {'gu': 'simple spoken Gujarati', 'hi': 'simple spoken Hindi', 'en': 'simple English'}[language] }. "
            "The answer is read aloud: at most 3 short sentences, easy village words, no lists, symbols or English terms. "
            "Use only the farm facts below. Never invent an amount, price, date or medicine; if the facts do not have it, say so. "
            "Say prices for one quintal, and say when a price is only a sample. "
            "Never name a chemical for a sick plant: tell the farmer to take a leaf photo in the app or ask the agriculture officer. "
            "The question was heard by a phone, so a word may be slightly wrong. "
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
    today_tasks = [j for j in context.get("today_tasks", []) if j.get("is_today", True)]
    weather = context.get("weather_current", {})
    temp = weather.get("temp_c", "—")
    plan_summary = context.get("active_plan_summary", {})
    crop_name = plan_summary.get("crop_name", "")

    if context.get("market_prices_best_first") and any(k in msg_l for k in ["price", "market", "mandi", "sell", "ભાવ", "બજાર", "भाव", "मंडी"]):
        best = context["market_prices_best_first"][0]
        price = f"₹{indian_number(best['price_inr_per_quintal'])}"
        sample = best["is_sample_not_real"]
        if language == "gu":
            reply = f"{best['crop']}: {best['market']} માં એક ક્વિન્ટલનો ભાવ {price} છે." + (" આ નમૂનાનો ભાવ છે, સાચો નથી." if sample else "")
        elif language == "hi":
            reply = f"{best['crop']}: {best['market']} में एक क्विंटल का भाव {price} है।" + (" यह नमूना भाव है, असली नहीं।" if sample else "")
        else:
            reply = f"{best['crop']}: the price at {best['market']} is {price} for one quintal." + (" This is a sample, not a real price." if sample else "")
    elif any(k in msg_l for k in ["weather", "rain", "water", "temp", "વરસાદ", "હવામાન", "પાણી", "बारिश", "मौसम", "पानी"]):
        if language == "gu":
            reply = f"હાલમાં {farm_name} નું તાપમાન લગભગ {temp}°C છે. વરસાદની આગાહી હોય તો છંટકાવ અને પિયત રોકો."
        elif language == "hi":
            reply = f"अभी {farm_name} का तापमान लगभग {temp}°C है। बारिश का अनुमान हो तो छिड़काव और सिंचाई रोक दें।"
        else:
            reply = f"Current temperature near {farm_name} is ~{temp}°C. If rain is forecast, stop spraying and watering."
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
    elif any(k in msg_l for k in ["task", "today", "do", "કામ", "આજે", "काम", "आज"]):
        if today_tasks:
            first = today_tasks[0]
            if language == "gu":
                reply = f"આજે {farm_name} પર {len(today_tasks)} કામ છે. પહેલું: {first['title']} ({first['quantity_text']})."
            elif language == "hi":
                reply = f"आज {farm_name} पर {len(today_tasks)} काम हैं। पहला: {first['title']} ({first['quantity_text']})।"
            else:
                reply = f"Jobs today on {farm_name}: {len(today_tasks)}. First: {first['title']} ({first['quantity_text']})."
        else:
            reply = (
                "આજે કોઈ બાકી કામ નથી! તમારા પાકની દેખરેખ રાખો."
                if language == "gu"
                else "आज कोई काम बाकी नहीं है! खेत की निगरानी करते रहें।"
                if language == "hi"
                else f"There is no work today on {farm_name}."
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
