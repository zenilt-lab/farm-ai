"""Numbers and dates the way Indian farmers read them."""

from __future__ import annotations

from datetime import date, datetime, timedelta, timezone

INDIA_TIME = timezone(timedelta(hours=5, minutes=30))

_WEEKDAYS = {
    "en": ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"],
    "gu": ["સોમ", "મંગળ", "બુધ", "ગુરુ", "શુક્ર", "શનિ", "રવિ"],
    "hi": ["सोम", "मंगल", "बुध", "गुरु", "शुक्र", "शनि", "रवि"],
}
_MONTHS = {
    "en": ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"],
    "gu": ["જાન્યુ", "ફેબ્રુ", "માર્ચ", "એપ્રિલ", "મે", "જૂન", "જુલાઈ", "ઓગસ્ટ", "સપ્ટે", "ઓક્ટો", "નવે", "ડિસે"],
    "hi": ["जन", "फर", "मार्च", "अप्रैल", "मई", "जून", "जुलाई", "अगस्त", "सित", "अक्टू", "नव", "दिस"],
}
_LAKH = {"en": "lakh", "gu": "લાખ", "hi": "लाख"}
_CRORE = {"en": "crore", "gu": "કરોડ", "hi": "करोड़"}
_LITRES = {"en": "litres", "gu": "લિટર", "hi": "लीटर"}


def today_in_india() -> date:
    """The server clock is UTC, which is still yesterday in India until 5:30 am."""
    return datetime.now(INDIA_TIME).date()


def indian_number(value: float) -> str:
    """1234567 -> 12,34,567"""
    digits = str(abs(round(value)))
    head, tail = digits[:-3], digits[-3:]
    groups = []
    while head:
        groups.insert(0, head[-2:])
        head = head[:-2]
    return ("-" if round(value) < 0 else "") + ",".join([*groups, tail])


def litres_text(litres: float, lang: str = "en") -> str:
    if litres >= 1e7:
        amount = f"{round(litres / 1e7, 2):g} {_CRORE[lang]}"
    elif litres >= 1e5:
        amount = f"{round(litres / 1e5, 1):g} {_LAKH[lang]}"
    else:
        amount = indian_number(round(litres, -2))
    return f"{amount} {_LITRES[lang]}"


def day_text(day: date, lang: str = "en") -> str:
    return f"{_WEEKDAYS[lang][day.weekday()]} {day.day} {_MONTHS[lang][day.month - 1]}"
