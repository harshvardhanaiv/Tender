"""Where a search result is, for the "within N miles" filter in Tender search.

Notices rarely carry coordinates, so each is placed from the best thing it says:

  1. a full postcode in its location or title                          (the point of the postcode)
  2. a county, city or region named in its location ("UKH3 - Essex")   (the area's centre, approximate)
  3. the buyer: the stored buyer position, else the place in its name  (approximate)
  4. the portal's country, for the portals that serve one (Ireland, Northern Ireland, Scotland, Wales)  (very wide)

A notice that none of these places is returned as None and the page keeps it, labelled "distance unknown". The same is
true of national frameworks, and of central government buyers on the UK-wide, Scottish and Welsh portals: the buyer's
office says nothing about where that work is.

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
# More towns and council areas. Read in a notice's location, and in a buyer's name only when it is a public or housing
# body: a company called Preston or Halifax need not be there.
TOWNS: dict[str, tuple[float, float, float]] = {
    # England: metropolitan boroughs and unitary areas
    "newcastle": (54.98, -1.61, 10), "newcastle-under-lyme": (53.01, -2.23, 10), "newcastle under lyme": (53.01, -2.23, 10),
    "gateshead": (54.95, -1.60, 12), "north tyneside": (55.02, -1.50, 8), "south tyneside": (54.97, -1.43, 8),
    "hartlepool": (54.69, -1.21, 8), "middlesbrough": (54.57, -1.23, 6), "stockton-on-tees": (54.57, -1.32, 10),
    "redcar": (54.58, -1.02, 15), "darlington": (54.52, -1.55, 10), "bolton": (53.58, -2.43, 9), "bury": (53.59, -2.30, 7),
    "oldham": (53.54, -2.11, 8), "rochdale": (53.61, -2.16, 9), "stockport": (53.41, -2.16, 8), "tameside": (53.48, -2.08, 7),
    "trafford": (53.42, -2.35, 8), "wigan": (53.55, -2.63, 9), "salford": (53.49, -2.35, 8), "knowsley": (53.44, -2.85, 7),
    "sefton": (53.50, -3.00, 14), "st helens": (53.45, -2.73, 8), "wirral": (53.37, -3.07, 12), "barnsley": (53.55, -1.48, 12),
    "doncaster": (53.52, -1.13, 15), "rotherham": (53.43, -1.36, 11), "calderdale": (53.72, -1.96, 12), "halifax": (53.72, -1.86, 6),
    "kirklees": (53.61, -1.78, 12), "huddersfield": (53.65, -1.78, 8), "dudley": (52.51, -2.08, 7), "sandwell": (52.51, -2.01, 6),
    "walsall": (52.59, -1.98, 7), "black country": (52.54, -2.05, 14), "nuneaton": (52.52, -1.47, 8),
    "blackburn": (53.75, -2.48, 8), "blackpool": (53.82, -3.05, 5), "warrington": (53.39, -2.59, 9), "halton": (53.35, -2.70, 8),
    "telford": (52.68, -2.45, 12), "stoke on trent": (53.00, -2.18, 8), "north lincolnshire": (53.59, -0.65, 20),
    "grimsby": (53.57, -0.08, 7), "scunthorpe": (53.59, -0.65, 7), "bracknell": (51.41, -0.75, 7), "wokingham": (51.41, -0.83, 9),
    "maidenhead": (51.52, -0.72, 6), "bournemouth": (50.72, -1.88, 8), "poole": (50.72, -1.98, 8), "torbay": (50.46, -3.55, 9),
    # England: towns and districts
    "preston": (53.76, -2.70, 7), "burnley": (53.79, -2.24, 6), "lancaster": (54.05, -2.80, 15), "carlisle": (54.89, -2.93, 20),
    "kendal": (54.33, -2.75, 8), "barrow-in-furness": (54.11, -3.23, 10), "chester": (53.19, -2.89, 10),
    "chester-le-street": (54.86, -1.57, 5), "crewe": (53.10, -2.44, 6), "macclesfield": (53.26, -2.13, 7),
    "southport": (53.65, -3.01, 5), "harrogate": (53.99, -1.54, 20), "scarborough": (54.28, -0.40, 15),
    "chesterfield": (53.24, -1.42, 7), "mansfield": (53.14, -1.20, 6), "lincoln": (53.23, -0.54, 8),
    "loughborough": (52.77, -1.21, 6), "hinckley": (52.54, -1.37, 8), "northampton": (52.24, -0.90, 8),
    "kettering": (52.40, -0.73, 9), "corby": (52.49, -0.70, 6), "bedford": (52.14, -0.47, 12), "huntingdon": (52.33, -0.18, 15),
    "king's lynn": (52.75, 0.40, 15), "kings lynn": (52.75, 0.40, 15), "breckland": (52.62, 0.87, 22),
    "great yarmouth": (52.61, 1.73, 10), "lowestoft": (52.48, 1.75, 6), "bury st edmunds": (52.25, 0.71, 8),
    "stevenage": (51.90, -0.20, 5), "watford": (51.66, -0.40, 5), "st albans": (51.75, -0.34, 9), "harlow": (51.77, 0.10, 6),
    "basildon": (51.58, 0.46, 8), "braintree": (51.88, 0.55, 15), "crawley": (51.11, -0.19, 6), "guildford": (51.24, -0.57, 12),
    "woking": (51.32, -0.56, 6), "maidstone": (51.27, 0.52, 12), "canterbury": (51.28, 1.08, 14), "dover": (51.13, 1.31, 10),
    "hastings": (50.86, 0.58, 5), "eastbourne": (50.77, 0.29, 5), "worthing": (50.82, -0.37, 5), "chichester": (50.84, -0.78, 18),
    "basingstoke": (51.27, -1.09, 12), "winchester": (51.06, -1.31, 15), "salisbury": (51.07, -1.80, 20),
    "taunton": (51.02, -3.10, 12), "yeovil": (50.94, -2.63, 7), "frome": (51.23, -2.32, 6), "cheltenham": (51.90, -2.08, 6),
    "stroud": (51.75, -2.22, 12), "worcester": (52.19, -2.22, 6), "hereford": (52.06, -2.72, 8), "shrewsbury": (52.71, -2.75, 12),
    "stafford": (52.81, -2.12, 15), "lichfield": (52.68, -1.83, 10), "tamworth": (52.63, -1.69, 5),
    # Wales
    "merthyr tydfil": (51.75, -3.38, 8), "aberfan": (51.69, -3.35, 3), "rhondda cynon taf": (51.62, -3.42, 18),
    "neath port talbot": (51.65, -3.75, 18), "neath": (51.66, -3.81, 6), "bridgend": (51.51, -3.58, 12),
    "caerphilly": (51.66, -3.23, 12), "torfaen": (51.70, -3.04, 10), "monmouthshire": (51.78, -2.87, 25),
    "blaenau gwent": (51.77, -3.20, 8), "vale of glamorgan": (51.44, -3.40, 17), "carmarthen": (51.86, -4.31, 12),
    "abergele": (53.28, -3.58, 5), "aberystwyth": (52.42, -4.08, 8), "llandudno": (53.32, -3.83, 5),
    "north wales": (53.10, -3.60, 80), "mid wales": (52.35, -3.60, 60), "east wales": (52.10, -3.20, 100),
    "south wales": (51.65, -3.50, 70), "west wales": (51.90, -4.50, 70),
    # Scotland
    "inverness": (57.48, -4.22, 15), "paisley": (55.85, -4.42, 6), "kilmarnock": (55.61, -4.50, 7),
    "livingston": (55.88, -3.52, 6), "dunbartonshire": (55.95, -4.30, 20), "clackmannanshire": (56.12, -3.75, 10),
}
_PUBLIC_BODY = re.compile(
    r"\b(council|borough|district|university|college|school|academy|nhs|hospital|police|fire|housing|homes)\b", re.I)

# A portal that serves one country: the last resort for a notice that nothing else places
PORTAL_COUNTRY: dict[str, tuple[str, tuple[float, float, float]]] = {
    "etenders_ie": ("Ireland", (53.35, -7.70, 220)),
    "etenders_ni": ("Northern Ireland", (54.65, -6.70, 90)),
    "pcs": ("Scotland", (56.80, -4.20, 290)),
    "sell2wales": ("Wales", (52.30, -3.70, 135)),
}
# Their buyers are all in that country, central government included
_ONE_COUNTRY_PORTALS = {"etenders_ie", "etenders_ni"}

# The UK's regions by the first letters of their notice codes ("UKM - Scotland"): centre, reach, and the box
# (south, west, north, east) the page measures to, because a circle covering a region reaches far beyond its edges
# (the South West's came within 50 miles of Maldon).
REGION_CODES: dict[str, tuple[float, float, float, tuple[float, float, float, float]]] = {
    "UKC": (55.00, -1.80, 110, (54.45, -2.69, 55.81, -0.79)), "UKD": (54.00, -2.70, 140, (52.95, -3.64, 55.19, -1.91)),
    "UKE": (53.85, -1.10, 110, (53.30, -2.57, 54.56, 0.15)), "UKF": (52.95, -0.80, 120, (51.98, -2.04, 53.62, 0.36)),
    "UKG": (52.55, -2.10, 100, (51.83, -3.24, 53.23, -1.17)), "UKH": (52.25, 0.45, 110, (51.45, -0.75, 52.99, 1.77)),
    "UKI": (51.51, -0.12, 25, (51.28, -0.51, 51.70, 0.34)), "UKJ": (51.20, -0.70, 130, (50.57, -1.96, 52.20, 1.45)),
    "UKK": (51.00, -3.00, 200, (49.95, -5.72, 52.11, -1.49)), "UKL": (52.30, -3.70, 135, (51.37, -5.35, 53.44, -2.65)),
    "UKM": (56.80, -4.20, 290, (54.63, -7.66, 60.86, -0.73)), "UKN": (54.65, -6.70, 90, (54.02, -8.18, 55.31, -5.43)),
}
_REGION_CODE = re.compile(r"^\s*(UK[C-N])([0-9A-Z]{0,3})\b")


def _load_itl() -> dict[str, list]:
    """The smaller region codes ("UKJ44" East Kent, "UKJ22" East Sussex) with their centres, from the table the page also
    uses for their names (web/itl-regions.js). Without it every code counted as its whole region: anything coded in the
    South East was "about 35 mi" from north London (client re-test 4 Dec, C1)."""
    import os
    path = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "web", "itl-regions.js")
    try:
        text = open(path, encoding="utf-8").read()
        return json.loads(text.split("/*ITL-JSON*/", 1)[1].split("/*ITL-JSON-END*/", 1)[0])
    except Exception as exc:  # noqa: BLE001 - the whole regions still place a notice
        print(f"[distance] region table not read: {exc}", flush=True)
        return {}


ITL = _load_itl()


def region_of(part: str) -> tuple[list[float], str, bool] | None:
    """A region code at the start of one location entry: (point, name, whole_region). The smallest code the table knows
    is used; a code it only knows by its first letters is the whole region (a box)."""
    m = _REGION_CODE.match(str(part or "").upper())
    if not m:
        return None
    code = m.group(1) + m.group(2)
    for size in range(len(code), 3, -1):
        hit = ITL.get(code[:size])
        if hit and len(hit) >= 4:
            return [float(hit[1]), float(hit[2]), float(hit[3])], hit[0], False
    name = (ITL.get(m.group(1)) or [m.group(1)])[0]
    return list(REGION_CODES[m.group(1)]), name, True
_AREA_PATTERN = re.compile(
    r"(?<![a-z])(" + "|".join(re.escape(n) for n in sorted(AREAS, key=len, reverse=True)) + r")(?![a-z])")
_TOWN_PATTERN = re.compile(
    r"(?<![a-z])(" + "|".join(re.escape(n) for n in sorted({**AREAS, **TOWNS}, key=len, reverse=True)) + r")(?![a-z])")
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


def areas_in(text: str, towns: bool = False) -> list[list[float]]:
    """The places named in `text`; with `towns`, the longer list of TOWNS too."""
    pattern = _TOWN_PATTERN if towns else _AREA_PATTERN
    names = dict.fromkeys(pattern.findall(str(text or "").lower()))
    return [list(AREAS.get(n) or TOWNS[n]) for n in names]


Position = Callable[[str], "tuple[float, float, bool] | None"]


def places_in_location(part: str) -> list[list[float]]:
    """One entry of a notice's location: the areas it names, else its region, else nothing."""
    named = areas_in(part, towns=True)
    if named:
        return named
    found = region_of(part)
    return [found[0]] if found else []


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
            out = {"points": [pt for hits in found for pt in hits], "basis": "area named in the notice", "approx": True}
            codes = [region_of(p) for p in parts if not areas_in(p, towns=True)]
            whole = [c[1] for c in codes if c and c[2]]
            if whole:
                # only a whole region is named: the work could be anywhere in it, so it is never "about N mi" (C1)
                out["basis"] = "the notice names only " + " and ".join(dict.fromkeys(whole))
                out["region"] = True
            elif codes and len(codes) == len(parts):
                out["basis"] = "region in the notice: " + ", ".join(dict.fromkeys(c[1] for c in codes if c))
            return out
        if len(parts) > 1:  # one of the entries cannot be placed ("the whole UK"): the work could be anywhere
            return None

    source = row.get("source")
    if source in _NATIONAL_SOURCES:
        return None
    buyer = str(row.get("contracting_authority") or "").strip()
    national = bool(_NATIONAL_BUYER.search(buyer))
    found = _from_buyer(buyer, source, buyer_position, buyer_place) if buyer and not national else None
    if found:
        return found
    if source in PORTAL_COUNTRY and (source in _ONE_COUNTRY_PORTALS or not national):
        country, area = PORTAL_COUNTRY[source]
        return {"points": [list(area)], "basis": f"{country}, going by the portal", "approx": True}
    return None


def _from_buyer(buyer: str, source: Any, buyer_position: Position, buyer_place: Position | None) -> dict[str, Any] | None:
    # the longer list is of places in Great Britain: not for a buyer on an Irish portal
    towns = source not in _ONE_COUNTRY_PORTALS and bool(_PUBLIC_BODY.search(buyer))
    named = areas_in(buyer, towns=towns)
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
