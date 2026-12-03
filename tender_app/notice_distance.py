"""Where a search result is, for the "within N miles" filter in Tender search.

Notices rarely carry coordinates, so each is placed from the best thing it says:

  1. a full postcode in its location or title                          (the point of the postcode)
  2. a county, city or region named in its location ("UKH3 - Essex")   (the area's centre, approximate)
  3. the buyer: the stored buyer position, else the place in its name  (approximate)

A notice that none of these places is returned as None and the page keeps it, labelled "distance unknown". The same is
true of notices for the whole UK, of national frameworks and of central government buyers: the buyer's office says
nothing about where that work is.

A location is {"points": [[lat, lon, slack_km], ...], "basis": str, "approx": bool}. `slack_km` is roughly how far an
area reaches from its centre, so a county is not ruled out because its middle is a little beyond the limit.
"""
from __future__ import annotations

import json
import re
import threading
import urllib.request
from typing import Any, Callable

# name -> (lat, lon, slack_km). Centres are approximate.
AREAS: dict[str, tuple[float, float, float]] = {
    # England: counties
    "bedfordshire": (52.03, -0.45, 20), "berkshire": (51.45, -1.00, 25), "buckinghamshire": (51.80, -0.80, 30),
    "cambridgeshire": (52.33, 0.05, 35), "cheshire": (53.21, -2.58, 30), "cornwall": (50.40, -4.90, 50),
    "cumbria": (54.55, -3.05, 55), "derbyshire": (53.13, -1.60, 35), "devon": (50.75, -3.80, 55), "dorset": (50.78, -2.33, 35),
    "durham": (54.70, -1.65, 30), "east sussex": (50.93, 0.26, 30), "essex": (51.77, 0.57, 35), "gloucestershire": (51.83, -2.17, 35),
    "hampshire": (51.06, -1.25, 40), "herefordshire": (52.08, -2.75, 30), "hertfordshire": (51.81, -0.22, 25),
    "isle of wight": (50.69, -1.30, 15), "kent": (51.23, 0.72, 45), "lancashire": (53.85, -2.65, 40),
    "leicestershire": (52.70, -1.10, 30), "lincolnshire": (53.10, -0.20, 60), "norfolk": (52.67, 1.00, 45),
    "north yorkshire": (54.15, -1.35, 65), "northamptonshire": (52.30, -0.80, 30), "northumberland": (55.30, -2.00, 55),
    "nottinghamshire": (53.10, -1.00, 30), "oxfordshire": (51.76, -1.28, 30), "rutland": (52.65, -0.63, 12),
    "shropshire": (52.65, -2.73, 35), "somerset": (51.10, -2.90, 40), "south yorkshire": (53.47, -1.30, 25),
    "staffordshire": (52.83, -2.03, 35), "suffolk": (52.19, 1.00, 40), "surrey": (51.25, -0.43, 25),
    "warwickshire": (52.28, -1.58, 30), "west sussex": (50.93, -0.46, 35), "west yorkshire": (53.76, -1.65, 25),
    "wiltshire": (51.30, -1.95, 35), "worcestershire": (52.20, -2.20, 25), "east riding of yorkshire": (53.85, -0.45, 35),
    "tyne and wear": (54.95, -1.55, 18), "merseyside": (53.42, -2.95, 18), "greater manchester": (53.50, -2.30, 22),
    "west midlands county": (52.49, -1.85, 20), "tyneside": (54.98, -1.60, 15),
    # England: cities and unitary areas often named on their own
    "london": (51.51, -0.12, 25), "birmingham": (52.49, -1.89, 12), "manchester": (53.48, -2.24, 10), "liverpool": (53.41, -2.98, 10),
    "leeds": (53.80, -1.55, 15), "sheffield": (53.38, -1.47, 12), "bristol": (51.45, -2.59, 10), "nottingham": (52.95, -1.15, 8),
    "leicester": (52.64, -1.13, 8), "derby": (52.92, -1.47, 8), "southampton": (50.91, -1.40, 8), "portsmouth": (50.80, -1.09, 6),
    "plymouth": (50.38, -4.14, 8), "brighton": (50.82, -0.14, 8), "milton keynes": (52.04, -0.76, 12), "luton": (51.88, -0.42, 6),
    "swindon": (51.56, -1.78, 10), "reading": (51.45, -0.97, 6), "slough": (51.51, -0.59, 5), "southend": (51.54, 0.71, 7),
    "thurrock": (51.49, 0.35, 10), "medway": (51.39, 0.53, 10), "peterborough": (52.57, -0.24, 12), "york": (53.96, -1.08, 10),
    "hull": (53.75, -0.34, 8), "bradford": (53.80, -1.75, 12), "coventry": (52.41, -1.51, 8), "wakefield": (53.68, -1.50, 12),
    "sunderland": (54.91, -1.38, 8), "newcastle upon tyne": (54.98, -1.61, 10), "stoke-on-trent": (53.00, -2.18, 8),
    "bath": (51.38, -2.36, 10), "oxford": (51.75, -1.26, 6), "cambridge": (52.21, 0.12, 6), "norwich": (52.63, 1.30, 6),
    "ipswich": (52.06, 1.15, 6), "chelmsford": (51.74, 0.47, 12), "colchester": (51.89, 0.90, 12), "maldon": (51.73, 0.68, 14),
    "exeter": (50.72, -3.53, 7), "gloucester": (51.86, -2.24, 6), "solihull": (52.41, -1.78, 8), "wolverhampton": (52.59, -2.13, 7),
    # Wales
    "cardiff": (51.48, -3.18, 10), "swansea": (51.62, -3.94, 15), "newport": (51.59, -3.00, 10), "wrexham": (53.05, -3.00, 18),
    "gwynedd": (52.90, -3.90, 45), "powys": (52.35, -3.40, 60), "carmarthenshire": (51.86, -4.30, 35),
    "pembrokeshire": (51.80, -4.95, 30), "ceredigion": (52.25, -4.05, 35), "flintshire": (53.17, -3.14, 18),
    "denbighshire": (53.10, -3.35, 22), "conwy": (53.14, -3.77, 25), "anglesey": (53.27, -4.35, 18),
    # Scotland
    "edinburgh": (55.95, -3.19, 12), "glasgow": (55.86, -4.25, 12), "aberdeen": (57.15, -2.10, 10), "dundee": (56.46, -2.97, 8),
    "aberdeenshire": (57.28, -2.40, 55), "highland": (57.40, -4.70, 130), "fife": (56.21, -3.15, 30), "angus": (56.70, -2.90, 30),
    "perth and kinross": (56.55, -3.80, 55), "stirling": (56.20, -4.20, 35), "falkirk": (56.00, -3.78, 12),
    "dumfries": (55.07, -3.80, 60), "scottish borders": (55.55, -2.80, 45), "argyll": (56.10, -5.40, 80),
    "ayrshire": (55.50, -4.50, 35), "lanarkshire": (55.65, -3.85, 30), "renfrewshire": (55.85, -4.55, 18),
    "inverclyde": (55.92, -4.75, 12), "west lothian": (55.90, -3.55, 15), "east lothian": (55.95, -2.75, 18),
    "midlothian": (55.83, -3.10, 12), "moray": (57.45, -3.25, 35), "orkney": (59.00, -3.00, 45), "shetland": (60.30, -1.30, 55),
    # Northern Ireland
    "belfast": (54.60, -5.93, 12),
}
# The UK's regions by the first letters of their notice codes ("UKM - Scotland"): wide, so a long reach
REGION_CODES: dict[str, tuple[float, float, float]] = {
    "UKC": (55.00, -1.80, 110), "UKD": (54.00, -2.70, 140), "UKE": (53.85, -1.10, 110), "UKF": (52.95, -0.80, 120),
    "UKG": (52.55, -2.10, 100), "UKH": (52.25, 0.45, 110), "UKI": (51.51, -0.12, 25), "UKJ": (51.20, -0.70, 130),
    "UKK": (51.00, -3.00, 200), "UKL": (52.30, -3.70, 135), "UKM": (56.80, -4.20, 290), "UKN": (54.65, -6.70, 90),
}
_REGION_CODE = re.compile(r"^\s*(UK[C-N])[0-9A-Z]{0,2}\b")
_AREA_PATTERN = re.compile(
    r"(?<![a-z])(" + "|".join(re.escape(n) for n in sorted(AREAS, key=len, reverse=True)) + r")(?![a-z])")
_POSTCODE = re.compile(r"\b([A-Z]{1,2}\d[A-Z\d]?)\s?(\d[A-Z]{2})\b")
_NO_PLACE = {"", "location not specified", "not specified", "not available", "n/a"}
# Their address is not where the work is.
_NATIONAL_BUYER = re.compile(
    r"\b(ministry|department (for|of)|home office|cabinet office|crown commercial|government commercial|hm |his majesty|"
    r"nhs england|nhs supply chain|network rail|national highways|environment agency|government)\b", re.I)
_NATIONAL_SOURCES = {"gca_agreements"}

_postcode_cache: dict[str, tuple[float, float] | None] = {}
_postcode_lock = threading.Lock()
_POSTCODE_CACHE_MAX = 20000


def postcode_in(row: dict[str, Any]) -> str:
    for key in ("buyer_postcode_of_works", "postcode", "location", "title"):
        m = _POSTCODE.search(str(row.get(key) or ""))
        if m:
            return f"{m.group(1)} {m.group(2)}"
    return ""


def lookup_postcodes(postcodes: list[str], *, timeout: float = 4.0) -> None:
    """Fill the cache for `postcodes` from postcodes.io, 100 to a request. A request that fails is not cached, so it is
    tried again next time; the notices fall back to their area or buyer meanwhile."""
    with _postcode_lock:
        wanted = sorted({p for p in postcodes if p and p not in _postcode_cache})
        if len(_postcode_cache) > _POSTCODE_CACHE_MAX:
            _postcode_cache.clear()
    for start in range(0, len(wanted), 100):
        batch = wanted[start:start + 100]
        try:
            req = urllib.request.Request("https://api.postcodes.io/postcodes", data=json.dumps({"postcodes": batch}).encode(),
                                         headers={"Content-Type": "application/json"})
            with urllib.request.urlopen(req, timeout=timeout) as resp:
                answers = json.loads(resp.read().decode("utf-8")).get("result") or []
        except Exception as exc:  # noqa: BLE001 - placing by postcode is a refinement
            print(f"[distance] postcode lookup failed: {exc}", flush=True)
            return
        with _postcode_lock:
            for item in answers:
                hit = item.get("result") or {}
                lat, lon = hit.get("latitude"), hit.get("longitude")
                _postcode_cache[item.get("query")] = (lat, lon) if lat is not None and lon is not None else None


def areas_in(text: str) -> list[list[float]]:
    names = dict.fromkeys(_AREA_PATTERN.findall(str(text or "").lower()))
    return [list(AREAS[n]) for n in names]


Position = Callable[[str], "tuple[float, float, bool] | None"]


def places_in_location(part: str) -> list[list[float]]:
    """One entry of a notice's location: the areas it names, else its region, else nothing."""
    named = areas_in(part)
    if named:
        return named
    code = _REGION_CODE.match(str(part or "").upper())
    return [list(REGION_CODES[code.group(1)])] if code else []


def locate(row: dict[str, Any], buyer_position: Position, buyer_place: Position | None = None) -> dict[str, Any] | None:
    """`buyer_position(name)` is the stored (lat, lon, approximate) of a buyer; `buyer_place(name)` is the last resort,
    a position worked out from a place word in the name. Either returns None when it does not know."""
    pc = postcode_in(row)
    if pc:
        hit = _postcode_cache.get(pc)
        if hit:
            return {"points": [[hit[0], hit[1], 0]], "basis": f"postcode {pc}", "approx": False}

    place = str(row.get("location") or "").strip()
    if place.lower() not in _NO_PLACE:
        parts = [p for p in place.split(";") if p.strip()]
        found = [places_in_location(p) for p in parts]
        if parts and all(found):
            return {"points": [pt for hits in found for pt in hits], "basis": "area named in the notice", "approx": True}
        if len(parts) > 1:  # one of the entries cannot be placed ("the whole UK"): the work could be anywhere
            return None

    if row.get("source") in _NATIONAL_SOURCES:
        return None
    buyer = str(row.get("contracting_authority") or "").strip()
    if not buyer or _NATIONAL_BUYER.search(buyer):
        return None
    named = areas_in(buyer)
    stored = buyer_position(buyer)
    if stored:
        # a position that is only an area's centre reaches as far as the area the buyer is named after
        county = "county council" in buyer.lower()  # "London Borough of Merton" does not reach as far as London
        slack = max([8.0] + [pt[2] for pt in named if county]) if stored[2] else 0
        return {"points": [[stored[0], stored[1], slack]], "basis": "buyer's address", "approx": True}
    if named:
        return {"points": named, "basis": "buyer's area", "approx": True}
    placed = buyer_place(buyer) if buyer_place else None
    if placed:
        return {"points": [[placed[0], placed[1], 10]], "basis": "buyer's area", "approx": True}
    return None


def locate_all(rows: list[dict[str, Any]], buyer_position: Position, buyer_place: Position | None = None) -> dict[str, Any]:
    """{row["key"]: location or None} for a batch from the search page."""
    lookup_postcodes([postcode_in(r) for r in rows])
    return {str(r.get("key")): locate(r, buyer_position, buyer_place) for r in rows if r.get("key")}
