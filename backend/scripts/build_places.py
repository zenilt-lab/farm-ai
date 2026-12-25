"""Builds app/data/places_in.json: where Indian districts and towns are, to find how far a market is.

Source: GeoNames (https://www.geonames.org, CC BY 4.0). Download and unzip
https://download.geonames.org/export/dump/IN.zip and .../admin1CodesASCII.txt, then run:
    python scripts/build_places.py IN.txt admin1CodesASCII.txt
"""

import json
import re
import sys
from pathlib import Path


def key(name: str) -> str:
    return re.sub(r"[^a-z]", "", name.lower())


states = {}
for line in open(sys.argv[2], encoding="utf-8"):
    code, name = line.split("\t")[:2]
    if code.startswith("IN."):
        states[code[3:]] = key(name)

places = {name: {"districts": {}, "towns": {}} for name in states.values()}
ranked = []
for line in open(sys.argv[1], encoding="utf-8"):
    f = line.rstrip("\n").split("\t")
    kind, people = f[7], int(f[14] or 0)
    if f[10] not in states or not (kind in ("ADM2", "ADM3") or (f[6] == "P" and (people > 0 or kind.startswith("PPLA")))):
        continue
    ranked.append((people if f[6] == "P" else -1, f))

for _, f in sorted(ranked, key=lambda r: r[0]):  # the biggest place wins when two share a name
    state = places[states[f[10]]]
    spot = [round(float(f[4]), 3), round(float(f[5]), 3)]
    # GeoNames also lists other spellings, such as Junagarh for Junagadh
    names = {key(n) for n in [f[2], *f[3].split(",")] if n.isascii() and len(key(n)) > 2}
    group = state["districts"] if f[7] == "ADM2" else state["towns"]
    for name in names - {key(f[2])}:
        group.setdefault(name, spot)
    group[key(f[2])] = spot

out = Path(__file__).resolve().parents[1] / "app" / "data" / "places_in.json"
out.write_text(json.dumps(places, separators=(",", ":"), sort_keys=True), encoding="utf-8")
print(out, out.stat().st_size, "bytes", {s: (len(p["districts"]), len(p["towns"])) for s, p in places.items() if s in ("gujarat", "madhyapradesh")})
