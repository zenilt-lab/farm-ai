"""Plain HTML checklist for shared links, so family and workers can open them without the app."""

from __future__ import annotations

from html import escape
from typing import Any

_TEXT = {
    "en": {"readonly": "Shared checklist (view only)", "sown": "Sown", "done": "Done", "moved": "Moved",
           "missing": "This link is not valid or has expired."},
    "gu": {"readonly": "શેર કરેલી કામની યાદી (ફક્ત જોવા માટે)", "sown": "વાવણી", "done": "પૂર્ણ", "moved": "તારીખ બદલાઈ",
           "missing": "આ લિંક માન્ય નથી અથવા તેની મુદત પૂરી થઈ ગઈ છે."},
    "hi": {"readonly": "साझा की गई काम की सूची (केवल देखने के लिए)", "sown": "बुवाई", "done": "पूरा", "moved": "तारीख बदली",
           "missing": "यह लिंक मान्य नहीं है या इसकी अवधि समाप्त हो गई है।"},
}

_CSS = """
body{margin:0;background:#F0FDF4;color:#14532D;font:16px/1.45 system-ui,sans-serif}
main{max-width:32rem;margin:auto;padding:1rem}
header{background:#15803D;color:#fff;border-radius:1.25rem;padding:1.25rem;margin-bottom:1rem}
h1{margin:.25rem 0;font-size:1.5rem}header p{margin:0;font-size:.9rem}
article{background:#fff;border:1px solid #BBF7D0;border-radius:1rem;padding:1rem;margin-bottom:.75rem}
article.done{opacity:.65}h2{margin:.25rem 0;font-size:1.05rem}article p{margin:.35rem 0}
.date{font-size:.85rem;font-weight:700;color:#15803D}.qty{background:#F0FDF4;border-radius:.6rem;padding:.5rem .75rem;font-weight:600}
.moved{color:#92400E;font-size:.85rem}
"""


def _page(lang: str, title: str, body: str) -> str:
    return (
        f'<!DOCTYPE html><html lang="{lang}"><head><meta charset="utf-8">'
        '<meta name="viewport" content="width=device-width,initial-scale=1">'
        '<meta name="robots" content="noindex"><meta name="referrer" content="no-referrer">'
        f"<title>{escape(title)}</title><style>{_CSS}</style></head><body><main>{body}</main></body></html>"
    )


def render_missing(lang: str) -> str:
    return _page(lang, "FARM AI", f"<article><p>{escape(_TEXT[lang]['missing'])}</p></article>")


def render_checklist(data: dict[str, Any], lang: str) -> str:
    text = _TEXT[lang]
    cards = []
    for task in data["tasks"]:
        done = task["status"] == "done"
        title = (task["title_i18n"] or {}).get(lang) or task["title"]
        description = (task["description_i18n"] or {}).get(lang) or task["description"]
        card = f'<article class="{"done" if done else ""}"><div class="date">{escape(task["due_date"])}'
        card += f" · ✓ {escape(text['done'])}" if done else ""
        card += f"</div><h2>{escape(title)}</h2><p>{escape(description)}</p>"
        if task["quantity_text"]:
            card += f'<p class="qty">{escape(task["quantity_text"])}</p>'
        if task["moved_reason"]:
            card += f'<p class="moved">{escape(text["moved"])}: {escape(task["moved_reason"])}</p>'
        cards.append(card + "</article>")
    header = (
        f"<header><p>{escape(text['readonly'])}</p><h1>{escape(data['farm_name'])}</h1>"
        f"<p>{escape(data['village'])} · {escape(data['crop_name'])} · {escape(text['sown'])} {escape(data['sowing_date'])}</p></header>"
    )
    return _page(lang, f"{data['farm_name']} — FARM AI", header + "".join(cards))
