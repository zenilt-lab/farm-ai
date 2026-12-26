"""Talks about mandi prices: asks which crop if the farmer did not say, then compares markets from the farm.

The answers are fixed sentences with saved prices, so the AI can never invent a price. It only helps to
understand a question that was heard slightly wrong, and the name of a place.
"""

from __future__ import annotations

import re
from datetime import date
from difflib import get_close_matches
from typing import Any, Optional

from fastapi.concurrency import run_in_threadpool
from sqlalchemy.orm import Session

from app.models import Farm
from app.services.ai_service import call_structured_ai
from app.services.formatting import day_text, indian_number, today_in_india
from app.services.market_service import compare_markets
from app.services.price_crops import crop_name, crops_heard, price_crops

COMMON_CROPS = ("wheat", "cotton", "groundnut", "cumin", "onion", "sesame", "castor", "tomato")  # offered as buttons
MOST_CHOICES = 8
# "ભાવ" is price, but Bhavnagar is a town and "પ્રભાવ" is an effect
PRICE_WORDS = r"\bprices?\b|\brates?\b|\bmandi|\bmarket|\bbhaa?v\b|(?<![\u0900-\u0AFF])(?:ભાવ(?!નગર)|भाव(?!नगर)|દામ|दाम|રેટ|रेट)|બજાર|માર્કેટ|મંડી|मंडी|मण्डी|बाज़ार|बाजार"
SELL_WORDS = r"\bsell|\bselling|\bvech|\bbech|વેચ|बेच"
NOT_CROP_WORDS = r"\burea|\bdap\b|\bfertili[sz]er|\bseeds?\b|યુરિયા|ખાતર|બિયારણ|यूरिया|खाद|बीज"
# These crops are themselves seeds, so "cumin seed price" is about the crop
SOLD_AS_SEED = r"(?:castor|cumm?in|mustard|sesame|coriander|fenugreek|methi|dill|guar) seeds?|(?:धनिया|ग्वार)(?: का| के)? बीज|ગુવાર(?:ના)? ?બીજ"

TEXT = {
    "en": {
        "which_price": "Which crop's price do you want?",
        "which_sell": "Which crop do you want to sell?",
        "unknown": "I do not have the price of that crop. Say another one.",
        "none": "I have no price for {crop} now. Please ask the market.",
        "price": "{crop} near {farm}, for one quintal: {list}.",
        "one": "{market} {price}",
        "most": "After transport, {market} gives you the most.",
        "sell": "Sell {crop} at {market}, about {km} km from {farm}. After transport you get about {net} for one quintal.",
        "others": "Others after transport: {list}.",
        "far": "{market} is about {km} km away, but gives about {gain} more for one quintal after transport. Call that market before you go.",
        "sell_ask": "Sell {crop} at {market}, about {km} km from {farm}. The price there is {net} for one quintal, before transport.",
        "others_ask": "Other markets: {list}.",
        "far_ask": "{market} is about {km} km away and pays {price}. Ask the transport cost and call that market before you go.",
        "tell_transport": "Write your transport cost on the Sell page, then I can tell you what is left for you.",
        "place": "{crop} at {market}: {price} for one quintal.",
        "no_place": "I have no {crop} price from {place} now.",
        "old": "The price at {market} is from {day}.",
        "sample": "These are sample prices, not real. Ask the market first.",
    },
    "gu": {
        "which_price": "કયા પાકનો ભાવ જોઈએ છે?",
        "which_sell": "કયો પાક વેચવો છે?",
        "unknown": "મારી પાસે તે પાકનો ભાવ નથી. બીજો પાક બોલો.",
        "none": "{crop} નો ભાવ હમણાં મળ્યો નથી. બજારમાં પૂછો.",
        "price": "{farm} પાસે {crop} નો એક ક્વિન્ટલનો ભાવ: {list}.",
        "one": "{market} {price}",
        "most": "ભાડું કાઢ્યા પછી સૌથી વધુ {market} માં મળે છે.",
        "sell": "{crop} {market} માં વેચો. તે {farm} થી લગભગ {km} કિલોમીટર છે. ભાડું કાઢ્યા પછી એક ક્વિન્ટલના લગભગ {net} મળે.",
        "others": "ભાડા પછી બીજા બજાર: {list}.",
        "far": "{market} લગભગ {km} કિલોમીટર દૂર છે, પણ ભાડા પછી એક ક્વિન્ટલે લગભગ {gain} વધુ મળે. જતાં પહેલાં ત્યાં ફોન કરીને પૂછો.",
        "sell_ask": "{crop} {market} માં વેચો. તે {farm} થી લગભગ {km} કિલોમીટર છે. ત્યાં એક ક્વિન્ટલનો ભાવ {net} છે, ભાડું કાઢ્યા પહેલાં.",
        "others_ask": "બીજા બજાર: {list}.",
        "far_ask": "{market} લગભગ {km} કિલોમીટર દૂર છે અને ત્યાં ભાવ {price} છે. જતાં પહેલાં ભાડું પૂછો અને ત્યાં ફોન કરો.",
        "tell_transport": "વેચાણના પાના પર તમારું ભાડું લખો, પછી હું કહીશ કે તમારા હાથમાં કેટલા આવશે.",
        "place": "{market} માં {crop} નો એક ક્વિન્ટલનો ભાવ {price} છે.",
        "no_place": "{place} નો {crop} નો ભાવ હમણાં મળ્યો નથી.",
        "old": "{market} નો ભાવ {day} નો છે.",
        "sample": "આ નમૂનાના ભાવ છે, સાચા નથી. પહેલાં બજારમાં પૂછો.",
    },
    "hi": {
        "which_price": "किस फसल का भाव चाहिए?",
        "which_sell": "कौन सी फसल बेचनी है?",
        "unknown": "मेरे पास उस फसल का भाव नहीं है। दूसरी फसल बोलें।",
        "none": "{crop} का भाव अभी नहीं मिला। मंडी में पूछें।",
        "price": "{farm} के पास {crop} का एक क्विंटल का भाव: {list}।",
        "one": "{market} {price}",
        "most": "भाड़ा निकालकर सबसे ज़्यादा {market} में मिलता है।",
        "sell": "{crop} {market} में बेचें। यह {farm} से लगभग {km} किलोमीटर है। भाड़ा निकालकर एक क्विंटल के लगभग {net} मिलेंगे।",
        "others": "भाड़े के बाद दूसरी मंडियां: {list}।",
        "far": "{market} लगभग {km} किलोमीटर दूर है, लेकिन भाड़े के बाद एक क्विंटल पर लगभग {gain} ज़्यादा मिलेंगे। जाने से पहले वहां फोन करके पूछें।",
        "sell_ask": "{crop} {market} में बेचें। यह {farm} से लगभग {km} किलोमीटर है। वहां एक क्विंटल का भाव {net} है, भाड़ा निकालने से पहले।",
        "others_ask": "दूसरी मंडियां: {list}।",
        "far_ask": "{market} लगभग {km} किलोमीटर दूर है और वहां भाव {price} है। जाने से पहले भाड़ा पूछें और वहां फोन करें।",
        "tell_transport": "बिक्री वाले पेज पर अपना भाड़ा लिखें, फिर मैं बताऊंगा कि आपके हाथ में कितना आएगा।",
        "place": "{market} में {crop} का एक क्विंटल का भाव {price} है।",
        "no_place": "{place} से {crop} का भाव अभी नहीं मिला।",
        "old": "{market} का भाव {day} का है।",
        "sample": "ये नमूना भाव हैं, असली नहीं। पहले मंडी में पूछें।",
    },
}


def _has(pattern: str, message: str) -> bool:
    return re.search(pattern, message, re.I) is not None


def _choices(farm: Farm, lang: str) -> list[str]:
    """The farmer's own crops first, then the ones most farmers here sell."""
    own = [plan.crop_id for plan in farm.plans if plan.crop_id in price_crops()]
    return [crop_name(crop_id, lang) for crop_id in list(dict.fromkeys([*own, *COMMON_CROPS]))[:MOST_CHOICES]]


def _rupees(value: float) -> str:
    return f"₹{indian_number(value)}"


def spoken_name(row: dict[str, Any]) -> str:
    """"Rajkot(Veg.Sub Yard) APMC" -> "Rajkot", because the answer is read aloud."""
    name = re.sub(r"\bAPMC\b|\(.*", " ", row["mandi_name"], flags=re.I)
    if _has(r"agricultural produce", name) or not name.strip():
        name = row["district"]
    name = " ".join(name.split()).strip(" ,.-")
    return name.title() if name.isupper() else name


async def _understand(message: str, was_asked: bool) -> Optional[dict[str, Any]]:
    return await call_structured_ai(
        "An Indian farmer spoke to a farm app. A phone wrote it down, so a word may be slightly wrong. "
        + ("The app had just asked which crop they want a mandi price for. " if was_asked else "")
        + "Say what they want. Return JSON: "
        '{"wants": "price" (a crop\'s mandi price) | "sell" (where to sell a crop) | "other" (anything else, also the price of fertilizer), '
        f'"crop": one of {", ".join(price_crops())} | "another" (a crop not in this list) | null, '
        '"place": the town or district they named, in English letters, or null}. '
        'Asking a price without saying of what, such as "what is price", is "price" with a null crop. '
        "Use null for the crop when they did not name one. Never guess it.\n"
        f"Farmer said: {message}",
        seconds=4,  # then the plain words decide, so the farmer does not wait
    )


def _market_at(place: str, rows: list[dict[str, Any]]) -> Optional[dict[str, Any]]:
    """The market the farmer named. Spelling differs, such as Mehsana and Mahesana."""
    names: dict[str, dict[str, Any]] = {}
    for row in rows:  # nearest first
        names.setdefault(row["district"].lower(), row)
    for row in reversed(rows):  # a town's own market wins over its district
        names[spoken_name(row).lower()] = row
    close = get_close_matches(place.lower().strip(), names, n=1, cutoff=0.8)
    return names[close[0]] if close else None


def _answer(crop_id: str, wants: str, place: Optional[str], found: dict[str, Any], farm: Farm, lang: str) -> str:
    say = TEXT[lang]
    crop = crop_name(crop_id, lang)
    local, far = found["local"], found["far"]
    ask = "" if found["transport_known"] else "_ask"  # without the real transport cost, only market prices are told
    if not local:
        return say["none"].format(crop=crop)
    best = local[0]
    parts, used = [], list(local)
    named = _market_at(place, found["all"]) if place else None
    if named:
        parts.append(say["place"].format(crop=crop, market=spoken_name(named), price=_rupees(named["modal_price_inr_per_qtl"])))
        used.append(named)
    elif place:
        parts.append(say["no_place"].format(crop=crop, place=place))

    def listed(rows: list[dict[str, Any]], key: str) -> str:
        return ", ".join(say["one"].format(market=spoken_name(m), price=_rupees(m[key])) for m in rows)

    if wants == "sell":
        parts.append(
            say["sell" + ask].format(
                crop=crop, market=spoken_name(best), km=best["distance_km"], farm=farm.name, net=_rupees(best["net_price_inr_per_qtl"])
            )
        )
        if local[1:]:
            parts.append(say["others" + ask].format(list=listed(local[1:], "net_price_inr_per_qtl")))
    elif not named:
        parts.append(say["price"].format(crop=crop, farm=farm.name, list=listed(local, "modal_price_inr_per_qtl")))
        if local[1:] and not ask:
            pays_most = max(local, key=lambda m: m["net_price_inr_per_qtl"])
            parts.append(say["most"].format(market=spoken_name(pays_most)))
    if far and (wants == "sell" or not named):
        parts.append(
            say["far" + ask].format(
                market=spoken_name(far), km=far["distance_km"], gain=_rupees(far["gain_inr_per_qtl"]), price=_rupees(far["modal_price_inr_per_qtl"])
            )
        )
        used.append(far)
    if ask and wants == "sell":
        parts.append(say["tell_transport"])
    if best["is_sample"]:
        parts.append(say["sample"])
    else:
        today = today_in_india()
        old = next((m for m in used if m["price_date"] != str(today)), None)
        if old:
            parts.append(say["old"].format(market=spoken_name(old), day=day_text(date.fromisoformat(old["price_date"]), lang)))
    return " ".join(parts)


async def talk_about_prices(
    db: Session, farm: Farm, message: str, lang: str, asked: Optional[dict[str, Any]] = None
) -> Optional[dict[str, Any]]:
    """The answer, or a question back. None when the farmer is asking about something else."""
    crops = crops_heard(message)
    just_a_crop = bool(crops) and len(message.split()) <= 2
    sell = _has(SELL_WORDS, message)
    about_price = (sell or _has(PRICE_WORDS, message)) and not _has(NOT_CROP_WORDS, re.sub(SOLD_AS_SEED, " ", message, flags=re.I))
    if not (about_price or asked or just_a_crop):
        return None

    wants = "sell" if sell else (asked or {}).get("wants", "price")
    place = (asked or {}).get("place")
    unknown = False
    if not just_a_crop:
        heard = await _understand(message, bool(asked))
        if heard:
            if heard.get("wants") == "other" and not crops:
                return None
            if heard.get("wants") == "sell":
                wants = "sell"
            place = str(heard["place"])[:60] if heard.get("place") else place
            if not crops and heard.get("crop") in price_crops():
                crops = [heard["crop"]]
            unknown = not crops and heard.get("crop") == "another"
        elif not crops and not about_price:
            return None  # an answer to our question that says something else

    if not crops:
        question = "unknown" if unknown else f"which_{wants}"
        return {
            "reply": TEXT[lang][question],
            "asked": {"wants": wants, "place": place},
            "choices": _choices(farm, lang),
        }
    answers = [
        _answer(crop, wants, place, await run_in_threadpool(compare_markets, db, crop, farm), farm, lang) for crop in crops[:2]
    ]
    return {"reply": " ".join(answers)}
