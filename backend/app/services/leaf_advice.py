"""What to do about a leaf problem: natural steps first, a registered chemical or a fertilizer last."""

from __future__ import annotations

import json
from functools import lru_cache
from pathlib import Path
from typing import Any

_FILE = Path(__file__).resolve().parents[1] / "rules" / "leaf_advice.json"
_PUMP_LITRES = 15

_UNITS = {"ml": {"en": "ml", "gu": "મિલી", "hi": "मिली"}, "g": {"en": "g", "gu": "ગ્રામ", "hi": "ग्राम"}}
_DOSE = {
    "en": "{one} {unit} in 1 litre of water ({pump} {unit} in a 15 litre pump)",
    "gu": "1 લિટર પાણીમાં {one} {unit} (15 લિટરના પંપમાં {pump} {unit})",
    "hi": "1 लीटर पानी में {one} {unit} (15 लीटर के पंप में {pump} {unit})",
}
_ONLY_IF = {
    "en": "Only if it is still spreading after {days} days, and your agriculture officer agrees that it is this problem.",
    "gu": "{days} દિવસ પછી પણ વધતું હોય અને ખેતીવાડી અધિકારી કહે કે આ જ તકલીફ છે, તો જ.",
    "hi": "{days} दिन बाद भी बढ़ रहा हो और कृषि अधिकारी कहें कि यही समस्या है, तभी।",
}
_WAIT = {
    "en": "Do not harvest for {days} days after spraying.",
    "gu": "છંટકાવ પછી {days} દિવસ સુધી પાક ન લો.",
    "hi": "छिड़काव के बाद {days} दिन तक फसल न तोड़ें।",
}
_WAIT_ON_PACK = {
    "en": "Before harvest, wait the days written on the pack.",
    "gu": "પાક લેતાં પહેલાં પેકેટ પર લખેલા દિવસ રાહ જુઓ.",
    "hi": "फसल तोड़ने से पहले पैकेट पर लिखे दिन रुकें।",
}
_SAFE = {"en": "Wear gloves and a mask.", "gu": "હાથમોજાં અને માસ્ક પહેરો.", "hi": "दस्ताने और मास्क पहनें।"}
_BEES = {
    "en": "Spray in the evening and never on open flowers: it kills bees.",
    "gu": "સાંજે છાંટો, ખીલેલાં ફૂલ પર ક્યારેય નહીં: મધમાખી મરે છે.",
    "hi": "शाम को छिड़कें, खिले फूलों पर कभी नहीं: मधुमक्खियां मरती हैं।",
}


@lru_cache(maxsize=1)
def _rules() -> dict[str, Any]:
    return json.loads(_FILE.read_text(encoding="utf-8"))


def _for_crop(table: dict[str, Any], crop_id: str) -> Any:
    return table.get(crop_id) or table.get("*")


def natural_steps(problem_id: str, crop_id: str, language: str) -> list[dict[str, Any]]:
    rules = _rules()
    problem = rules["problems"].get(problem_id)
    if not problem:
        return []
    steps = [rules["steps"][key] for key in _for_crop(problem["steps"], crop_id) or []]
    return [{"name": s["name"][language], "dose": s["how"][language], "timing": s["when"][language], "source": s["source"]} for s in steps]


def last_choice(problem_id: str, crop_id: str, language: str) -> list[dict[str, Any]]:
    """Empty when no use is registered for this crop and problem: the app then names no chemical at all."""
    rules = _rules()
    problem = rules["problems"].get(problem_id)
    key = _for_crop(problem["last"], crop_id) if problem else None
    if not key:
        return []
    only_if = _ONLY_IF[language].format(days=problem["again_days"])
    if key in rules["fertilizers"]:
        item = rules["fertilizers"][key]
        return [{"name": item["name"][language], "dose": item["how"][language], "when": only_if, "safety_note": "", "source": item["source"]}]
    item = rules["sprays"][key]
    dose = _DOSE[language].format(one=f"{item['amount']:g}", pump=f"{item['amount'] * _PUMP_LITRES:g}", unit=_UNITS[item["unit"]][language])
    wait = _WAIT[language].format(days=item["wait_days"]) if item["wait_days"] else _WAIT_ON_PACK[language]
    notes = [_SAFE[language], wait, *([_BEES[language]] if item.get("bees") else [])]
    return [{"name": item["name"], "dose": dose, "when": only_if, "safety_note": " ".join(notes), "source": "CIB&RC, 30/09/2026"}]


def shared_first_steps(problem_ids: tuple[str, str], crop_id: str, language: str) -> list[dict[str, Any]]:
    """Two possible problems: only the first, harmless step of each."""
    steps: list[dict[str, Any]] = []
    for problem_id in problem_ids:
        steps += [s for s in natural_steps(problem_id, crop_id, language)[:1] if s not in steps]
    return steps
