"""Town and county suggestions for the "Measure from" boxes: typing "esse" offers "Essex", "Chelmsford, Essex"...

The common places are listed here, so they come back at once; anything smaller (a village) is asked of postcodes.io.
A suggestion carries its own position, and `find` reads a saved "Town, County" label back.
"""
from __future__ import annotations

import json
import urllib.parse
import urllib.request
from typing import Any, Callable

from tender_app.notice_distance import AREAS, TOWNS
from tender_app.town_coords import TOWN_COORDS

LIMIT = 8

# county -> its towns, the larger ones first (the order they are offered in)
_COUNTY_TOWNS: dict[str, str] = {
    "essex": "chelmsford, colchester, southend, basildon, brentwood, leigh-on-sea, braintree, harlow, maldon, clacton-on-sea, "
             "billericay, witham, harwich, thurrock",
    "kent": "maidstone, canterbury, dover, ashford, tunbridge wells, dartford, gravesend, medway, margate, folkestone, sevenoaks",
    "hertfordshire": "watford, st albans, stevenage, hemel hempstead, welwyn garden city, hertford, bishop's stortford",
    "suffolk": "ipswich, bury st edmunds, lowestoft, sudbury, felixstowe",
    "norfolk": "norwich, great yarmouth, king's lynn, thetford",
    "cambridgeshire": "cambridge, peterborough, huntingdon, ely",
    "bedfordshire": "bedford, luton, dunstable",
    "buckinghamshire": "milton keynes, aylesbury, high wycombe",
    "berkshire": "reading, slough, maidenhead, bracknell, wokingham, newbury, windsor",
    "surrey": "guildford, woking, epsom, redhill, camberley",
    "hampshire": "southampton, portsmouth, basingstoke, winchester, andover, fareham",
    "west sussex": "crawley, worthing, chichester, horsham", "east sussex": "brighton, eastbourne, hastings, lewes",
    "oxfordshire": "oxford, banbury, abingdon",
    "northamptonshire": "northampton, kettering, corby, wellingborough",
    "leicestershire": "leicester, loughborough, hinckley", "warwickshire": "warwick, rugby, nuneaton, stratford-upon-avon",
    "derbyshire": "derby, chesterfield", "nottinghamshire": "nottingham, mansfield, newark",
    "lincolnshire": "lincoln, grantham, boston, skegness",
    "staffordshire": "stoke-on-trent, stafford, lichfield, tamworth", "shropshire": "shrewsbury, telford",
    "worcestershire": "worcester, redditch, kidderminster", "gloucestershire": "gloucester, cheltenham, stroud",
    "somerset": "bath, taunton, yeovil, frome, weston-super-mare", "wiltshire": "swindon, salisbury, chippenham",
    "dorset": "bournemouth, poole, weymouth, dorchester", "devon": "exeter, plymouth, torbay, barnstaple",
    "cornwall": "truro, penzance, st austell", "cheshire": "chester, crewe, macclesfield, warrington",
    "lancashire": "preston, blackburn, blackpool, burnley, lancaster", "cumbria": "carlisle, kendal, barrow-in-furness",
    "greater manchester": "manchester, salford, bolton, stockport, wigan, oldham, rochdale, bury",
    "merseyside": "liverpool, southport, st helens", "west yorkshire": "leeds, bradford, wakefield, huddersfield, halifax",
    "south yorkshire": "sheffield, doncaster, rotherham, barnsley", "north yorkshire": "york, harrogate, scarborough",
    "east riding of yorkshire": "hull, beverley, bridlington",
    "tyne and wear": "newcastle upon tyne, sunderland, gateshead", "durham": "darlington, hartlepool, chester-le-street",
    "west midlands": "birmingham, coventry, wolverhampton, walsall, dudley, solihull",
}
# places the other lists do not hold: (lat, lon)
_MORE: dict[str, tuple[float, float]] = {
    "brentwood": (51.62, 0.30), "leigh-on-sea": (51.54, 0.65), "clacton-on-sea": (51.79, 1.16), "billericay": (51.63, 0.42),
    "witham": (51.80, 0.64), "harwich": (51.94, 1.28), "ashford": (51.15, 0.87), "tunbridge wells": (51.13, 0.26),
    "dartford": (51.45, 0.22), "gravesend": (51.44, 0.37), "margate": (51.39, 1.39), "folkestone": (51.08, 1.17),
    "sevenoaks": (51.27, 0.19), "hemel hempstead": (51.75, -0.47), "welwyn garden city": (51.80, -0.20),
    "hertford": (51.80, -0.08), "bishop's stortford": (51.87, 0.16), "sudbury": (52.04, 0.73), "felixstowe": (51.96, 1.35),
    "thetford": (52.41, 0.75), "ely": (52.40, 0.26), "dunstable": (51.89, -0.52), "aylesbury": (51.82, -0.81),
    "high wycombe": (51.63, -0.75), "newbury": (51.40, -1.32), "windsor": (51.48, -0.61), "epsom": (51.33, -0.27),
    "redhill": (51.24, -0.17), "camberley": (51.34, -0.74), "andover": (51.21, -1.48), "fareham": (50.85, -1.18),
    "horsham": (51.06, -0.33), "lewes": (50.87, 0.01), "banbury": (52.06, -1.34), "abingdon": (51.67, -1.28),
    "wellingborough": (52.30, -0.69), "warwick": (52.28, -1.58), "rugby": (52.37, -1.26), "stratford-upon-avon": (52.19, -1.71),
    "newark": (53.08, -0.81), "grantham": (52.91, -0.64), "boston": (52.98, -0.03), "skegness": (53.14, 0.34),
    "redditch": (52.31, -1.94), "kidderminster": (52.39, -2.25), "weston-super-mare": (51.35, -2.98),
    "chippenham": (51.46, -2.12), "weymouth": (50.61, -2.46), "dorchester": (50.71, -2.44), "barnstaple": (51.08, -4.06),
    "truro": (50.26, -5.05), "penzance": (50.12, -5.54), "st austell": (50.34, -4.79), "beverley": (53.84, -0.43),
    "bridlington": (54.08, -0.19), "newcastle upon tyne": (54.98, -1.61), "west midlands": (52.49, -1.85),
}
_IRISH: dict[str, tuple[float, float]] = {
    "dublin": (53.35, -6.26), "cork": (51.90, -8.48), "galway": (53.27, -9.06), "limerick": (52.66, -8.63),
    "waterford": (52.26, -7.11), "kilkenny": (52.65, -7.25), "wexford": (52.34, -6.46), "sligo": (54.27, -8.47),
    "drogheda": (53.72, -6.35), "dundalk": (54.00, -6.40), "athlone": (53.42, -7.94), "ennis": (52.84, -8.98),
    "tralee": (52.27, -9.70), "carlow": (52.84, -6.93), "naas": (53.22, -6.66), "letterkenny": (54.95, -7.73),
}
# area names that are not somewhere to measure from, and second spellings of one listed under its first
_NOT_OFFERED = {"west midlands county", "tyneside", "black country", "newcastle", "newcastle under lyme", "stoke on trent",
                "kings lynn", "kingston upon hull", "north wales", "mid wales", "east wales", "south wales", "west wales"}
_SMALL_WORDS = {"on", "upon", "under", "in", "le", "of", "and"}


def _title(name: str) -> str:
    def word(w: str, first: bool) -> str:
        return w if (w in _SMALL_WORDS and not first) else w[:1].upper() + w[1:]
    return " ".join("-".join(word(p, i == 0 and j == 0) for j, p in enumerate(w.split("-")))
                    for i, w in enumerate(name.split(" ")))


def _build() -> list[dict[str, Any]]:
    county_of = {t.strip(): county for county, towns in _COUNTY_TOWNS.items() for t in towns.split(",")}
    where: dict[str, tuple[float, float]] = {}
    for name, (lat, lon, _slack) in {**TOWNS, **AREAS}.items():
        where[name] = (lat, lon)
    for name, (lat, lon, _label) in TOWN_COORDS.items():
        where.setdefault(name, (lat, lon))
    where.update(_MORE)
    where.update(_IRISH)
    order = {name: i for i, name in enumerate(county_of)}
    out = []
    for name, (lat, lon) in where.items():
        if name in _NOT_OFFERED:
            continue
        county = county_of.get(name, "")
        label = f"{_title(name)}, {_title(county)}" if county else _title(name)
        if name in _IRISH:
            label = f"{_title(name)}, Ireland"
        out.append({"name": name, "county": county, "label": label, "lat": lat, "lon": lon,
                    "order": order.get(name, len(order))})
    return out


PLACES = _build()


def listed(q: str) -> list[dict[str, Any]]:
    """The listed places for what has been typed: that place, places starting so, then the towns of a county starting so,
    then names with a later word starting so."""
    ranked = []
    for p in PLACES:
        name, county = p["name"], p["county"]
        if name == q or p["label"].lower() == q:
            rank = 0
        elif name.startswith(q) or p["label"].lower().startswith(q):
            rank = 1
        elif county.startswith(q):
            rank = 2
        elif any(w.startswith(q) for w in name.replace("-", " ").split()[1:]):
            rank = 3
        else:
            continue
        ranked.append((rank, p["order"], name, p))
    return [{k: r[3][k] for k in ("label", "lat", "lon")} for r in sorted(ranked, key=lambda r: r[:3])]


_remote_cache: dict[str, list[dict[str, Any]]] = {}


def postcodes_io(q: str, timeout: float = 3.0) -> list[dict[str, Any]]:
    if q in _remote_cache:
        return _remote_cache[q]
    try:
        with urllib.request.urlopen(f"https://api.postcodes.io/places?q={urllib.parse.quote(q)}&limit={LIMIT}",
                                    timeout=timeout) as resp:
            hits = json.loads(resp.read().decode("utf-8")).get("result") or []
    except Exception as exc:  # noqa: BLE001 - the listed places still answer
        print(f"[places] lookup failed: {exc}", flush=True)
        return []
    out = [{"label": ", ".join(x for x in (h.get("name_1"), h.get("county_unitary") or h.get("region")) if x),
            "lat": h["latitude"], "lon": h["longitude"]}
           for h in hits if h.get("name_1") and h.get("latitude") is not None and h.get("longitude") is not None]
    if len(_remote_cache) > 5000:
        _remote_cache.clear()
    _remote_cache[q] = out
    return out


def _clean(text: str) -> str:
    return " ".join(str(text or "").lower().split())[:60]


def suggest(text: str, remote: Callable[[str], list[dict[str, Any]]] = postcodes_io) -> list[dict[str, Any]]:
    q = _clean(text)
    if len(q) < 2 or any(c.isdigit() for c in q):  # a postcode is typed in full, not picked
        return []
    out = listed(q)[:LIMIT]
    if len(out) < LIMIT and len(q) >= 3:
        seen = {p["label"].split(",")[0].lower() for p in out}
        out += [p for p in remote(q.split(",")[0]) if p["label"].split(",")[0].lower() not in seen][:LIMIT - len(out)]
    return out


def find(label: str, remote: Callable[[str], list[dict[str, Any]]] = postcodes_io) -> dict[str, Any] | None:
    """The place a "Town, County" label names, or None."""
    q = _clean(label)
    name = q.split(",")[0].strip()
    if len(name) < 2:
        return None
    for hits in (listed(q), None):
        for p in hits if hits is not None else remote(name):
            if p["label"].lower() == q:
                return p
    return None
