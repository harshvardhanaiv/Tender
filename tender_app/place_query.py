"""A trade and a place typed together: "cleaner in berkshire" -> the trade "cleaner" and the county Berkshire.

The supplier searches read the place as a word that had to appear in a contract's title, so "cleaner in berkshire" listed
laundry and catering firms from anywhere (31 Dec 2026). A place is only read where one was meant: after "in", "near" and
the like, or a county's name at the end. Anything else ("software in education") is left as typed.
"""
from __future__ import annotations

import re
from dataclasses import dataclass, field
from typing import Any, Optional

from .county_match import _POSTCODE_COUNTY, COUNTY_NATION
from .notice_distance import AREAS
from .place_suggest import _COUNTY_TOWNS, PLACES

NEAR_COUNTY_TOWN_KM = 12.0
NEAR_TOWN_KM = 16.0

_LEAD = r"(?:based\s+in|in\s+or\s+near|in|near|around|across|within|throughout)"
_SPLIT = re.compile(rf"^(.*\S)\s+{_LEAD}\s+(?:the\s+)?(\S.*)$", re.I)
# counties whose name is also an everyday word or a first name: read as a place only after "in", "near"...
_WORDS_TOO = {"cork", "clare", "down", "kerry", "highland", "angus", "moray", "mayo", "bristol", "durham", "stirling"}

_REGION_COUNTIES = {
    "north east": ("tyne and wear", "durham", "northumberland"),
    "north west": ("greater manchester", "merseyside", "lancashire", "cheshire", "cumbria"),
    "yorkshire": ("west yorkshire", "south yorkshire", "north yorkshire", "east riding of yorkshire"),
    "east midlands": ("derbyshire", "nottinghamshire", "leicestershire", "lincolnshire", "northamptonshire", "rutland"),
    "west midlands": ("west midlands", "staffordshire", "shropshire", "warwickshire", "worcestershire", "herefordshire"),
    "east anglia": ("norfolk", "suffolk", "cambridgeshire"),
    "east of england": ("norfolk", "suffolk", "cambridgeshire", "essex", "hertfordshire", "bedfordshire"),
    "south east": ("kent", "surrey", "east sussex", "west sussex", "hampshire", "berkshire", "buckinghamshire", "oxfordshire", "isle of wight"),
    "south west": ("devon", "cornwall", "somerset", "dorset", "wiltshire", "gloucestershire", "bristol"),
}
_REGION_COUNTIES["midlands"] = _REGION_COUNTIES["east midlands"] + _REGION_COUNTIES["west midlands"]
_REGION_COUNTIES["yorkshire and the humber"] = _REGION_COUNTIES["yorkshire"]
_SUSSEX = {"sussex": ("east sussex", "west sussex")}
# nation -> (postcode areas, words in a buyer's name)
_NATIONS = {
    "scotland": (("AB", "DD", "DG", "EH", "FK", "G", "HS", "IV", "KA", "KW", "KY", "ML", "PA", "PH", "TD", "ZE"), ("scotland", "scottish")),
    "wales": (("CF", "LD", "LL", "NP", "SA"), ("wales", "welsh", "cymru")),
    "northern ireland": (("BT",), ("northern ireland",)),
    "ireland": ((), ("ireland", "irish")),
}


@dataclass
class Place:
    label: str
    counties: list[str] = field(default_factory=list)      # as the county filter names them
    points: list[tuple[float, float, float]] = field(default_factory=list)   # latitude, longitude, km
    names: list[str] = field(default_factory=list)         # in an address or a contract title
    buyer_names: list[str] = field(default_factory=list)   # in a buyer's name only ("reading" is an ordinary word in a title)
    postcodes: list[str] = field(default_factory=list)     # postcode areas, read when a company has no map position
    regions: list[str] = field(default_factory=list)       # the supplier's region column


_TOWN = {p["name"]: p for p in PLACES}
_COUNTIES = set(_COUNTY_TOWNS) | {c for c in COUNTY_NATION}


def _county(name: str) -> Place:
    towns = [t.strip() for t in _COUNTY_TOWNS.get(name, "").split(",") if t.strip()]
    points = [(_TOWN[t]["lat"], _TOWN[t]["lon"], NEAR_COUNTY_TOWN_KM) for t in towns if t in _TOWN]
    if not points and name in AREAS:
        points = [AREAS[name]]
    elif not points and name in _TOWN:
        points = [(_TOWN[name]["lat"], _TOWN[name]["lon"], NEAR_TOWN_KM)]
    title = name.title().replace(" And ", " and ").replace(" Of ", " of ")
    return Place(title, [title], points, [name], [name] + towns,
                 [a for a, c in _POSTCODE_COUNTY.items() if c.lower() == name])


def _one(text: str) -> Optional[Place]:
    t = re.sub(r"[^a-z' -]", " ", text.lower())
    t = re.sub(r"\s+", " ", t).strip()
    t = re.sub(r"^(?:county of|the)\s+|\s+(?:area|region|county|uk)$", "", t).strip()
    if t in ("london", "greater london"):
        return Place("London", ["Greater London"], [AREAS["london"]], ["london"], ["london"],
                     [a for a, c in _POSTCODE_COUNTY.items() if c == "Greater London"], ["London"])
    if t in _NATIONS:
        areas, words = _NATIONS[t]
        return Place(t.title(), [c.title().replace(" And ", " and ").replace(" Of ", " of ") for c, n in COUNTY_NATION.items() if n.lower() == t], [],
                     [t], list(words), list(areas), [t.title()])
    group = _REGION_COUNTIES.get(t) or _SUSSEX.get(t)
    if group:
        return _join(("the " if t not in ("yorkshire", "sussex", "east anglia", "east of england") else "") + t.title().replace(" And The ", " and the ").replace(" Of ", " of "),
                     [_county(c) for c in group], [] if t in _SUSSEX else [t.title().replace("Yorkshire", "Yorkshire and The Humber") if t == "yorkshire" else t.title()])
    if t in _COUNTIES:
        return _county(t)
    town = _TOWN.get(t)
    if town:
        county = town["county"].title().replace(" And ", " and ").replace(" Of ", " of ")
        return Place(town["label"].split(",")[0], [county] if county else [], [(town["lat"], town["lon"], NEAR_TOWN_KM)], [], [t], [])
    return None


def _join(label: str, places: list[Place], regions: list[str]) -> Place:
    out = Place(label, regions=list(regions))
    for p in places:
        for key in ("counties", "points", "names", "buyer_names", "postcodes", "regions"):
            have = getattr(out, key)
            have += [x for x in getattr(p, key) if x not in have]
    return out


def find_place(text: str) -> Optional[Place]:
    """A county, town, region or nation, or several joined by "and" / commas. None unless every part is known."""
    whole = _one(text)
    if whole:
        return whole
    parts = [p for p in re.split(r"\s*(?:,|&|\band\b|\bor\b)\s*", text, flags=re.I) if p.strip()]
    if not 2 <= len(parts) <= 6:
        return None
    found = [_one(p) for p in parts]
    if not all(found):
        return None
    return _join(", ".join(p.label for p in found[:-1]) + " and " + found[-1].label, found, [])


def split_trade_place(q: Any) -> tuple[str, Optional[Place]]:
    """("cleaner", Berkshire) for "cleaner in berkshire"; (the text, None) when no place was meant."""
    text = re.sub(r"\s+", " ", str(q or "")).strip().strip(".,;")
    m = _SPLIT.match(text)
    if m:
        place = find_place(m.group(2))
        if not place:   # "West Berkshire", "south Essex": read as the county
            part = re.sub(r"^(?:(?:north|south|east|west|mid|central)[ -]?)+", "", m.group(2), flags=re.I)
            place = _one(part) if part != m.group(2) and part.lower() in _COUNTY_TOWNS else None
        return (m.group(1).strip(" ,;"), place) if place else (text, None)
    words = text.split(" ")
    for n in (4, 3, 2, 1):   # "cleaning berkshire": a county's name at the end, longest first
        if len(words) > n:
            tail = " ".join(words[-n:]).lower()
            if tail in _COUNTIES and tail not in _WORDS_TOO:
                return " ".join(words[:-n]).strip(" ,;&"), _county(tail)
    return text, None


# Someone who does the work, for the work: contracts are titled "Cleaning Services", hardly ever "Cleaner".
_WORK = {"electrician": "electrical", "electricians": "electrical", "carpenter": "carpentry", "carpenters": "carpentry",
         "joiner": "joinery", "joiners": "joinery", "glazier": "glazing", "glaziers": "glazing", "architect": "architectural",
         "architects": "architectural", "solicitor": "legal", "solicitors": "legal", "accountant": "accountancy",
         "accountants": "accountancy", "caterer": "catering", "caterers": "catering", "plasterer": "plastering",
         "plasterers": "plastering", "surveyor": "surveying", "surveyors": "surveying", "decorator": "decorating",
         "decorators": "decorating", "roofer": "roofing", "roofers": "roofing", "builder": "building", "builders": "building",
         "plumber": "plumbing", "plumbers": "plumbing", "cleaner": "cleaning", "cleaners": "cleaning", "painter": "painting",
         "painters": "painting", "gardener": "grounds maintenance", "gardeners": "grounds maintenance",
         "landscaper": "landscaping", "landscapers": "landscaping", "scaffolder": "scaffolding", "scaffolders": "scaffolding"}


def work_word(word: str) -> str:
    return _WORK.get(word.lower(), word)


# ── the suppliers of a trade in a place ──────────────────────────────────────────────────────

_POSTCODE_SQL = r"\m[A-Z]{1,2}[0-9][A-Z0-9]? *[0-9][A-Z]{2}\M"


def _any_word(names: list[str], after: str = "") -> str:
    """A PostgreSQL pattern that finds one of these names as whole words; matches nothing when there are none."""
    return r"\m(" + "|".join(re.escape(n).replace(r"\ ", " ") for n in names) + r")\M" + after if names else r"a\A"


def based_sql(place: Place) -> tuple[str, list[Any]]:
    """Is supplier `s` in or near the place: by its map position; by its address or postcode; by its region."""
    tests, params = [], []
    if place.points:
        near = []
        for lat, lon, km in place.points:
            near.append("(s.latitude BETWEEN %s AND %s AND power((s.latitude - %s) * 111.2, 2) "
                        "+ power((s.longitude - %s) * 111.2 * cos(radians(%s)), 2) <= %s)")
            params += [lat - km / 111.0, lat + km / 111.0, lat, lon, lat, km * km]
        # a region's centre is not where the company is
        tests.append("(s.geo_accuracy IS DISTINCT FROM 'region_centroid' AND (" + " OR ".join(near) + "))")
    # "Reading Road, Leeds" and "Kent Street" are not in Reading or Kent
    tests.append("coalesce(s.address, '') ~* %s")
    params.append(_any_word(place.names or place.buyer_names, r"(?! *(road|rd|street|st|lane|avenue|ave|way|close|drive|house|terrace|place)\M)"))
    if place.postcodes:
        tests.append("(" + ("(s.latitude IS NULL OR s.geo_accuracy = 'region_centroid') AND " if place.points else "") + "coalesce(s.address, '') ~* %s)")
        params.append(r"\m(" + "|".join(place.postcodes) + r")[0-9][A-Z0-9]? *[0-9][A-Z]{2}\M")
    if place.regions:
        tests.append("regexp_replace(coalesce(s.region, ''), '^UK[A-Z0-9]* - ', '') = ANY(%s)")
        params.append(place.regions)
    return "(" + " OR ".join(tests) + ")", params


def suppliers_in_place(cur: Any, words: list[str], place: Place, *, since: str = "", until: str = "", large: bool = False,
                       limit: int = 300, unknown: int = 15) -> list[dict]:
    """Suppliers that won work of this trade and are in or near the place, or won it from a buyer there; best first.
    After them, marked located=False, up to `unknown` that won the work and whose location is not on record."""
    from .team_suppliers import (_house_number, clean_email, clean_phone, clean_url, one_line, plausible_sme, word_pattern, word_regex)
    words = [w for w in dict.fromkeys(work_word(w) for w in words) if w]
    if not words:
        return []
    pats, regs = [word_pattern(w) for w in words], [word_regex(w) for w in words]
    each = " + ".join("(txt ~ %s)::int" for _ in regs)
    dates, date_params = "", []
    if since:
        dates, date_params = dates + " AND date_signed >= %s", date_params + [since]
    if until:
        dates, date_params = dates + " AND date_signed <= %s", date_params + [until + "T99"]
    based, based_params = based_sql(place)
    cur.execute(
        f"""WITH a AS MATERIALIZED (
                SELECT supplier_id, tender_title, authority_name, date_signed,
                       lower(coalesce(tender_title, '') || ' ' || coalesce(cpv_description, '')) AS txt
                  FROM contract_awards
                 WHERE supplier_id IS NOT NULL AND lower(coalesce(tender_title, '') || ' ' || coalesce(cpv_description, '')) LIKE ANY(%s){dates}),
            m AS MATERIALIZED (SELECT * FROM a WHERE {each} >= %s),
            h AS (SELECT supplier_id, count(*) AS n, count(*) FILTER (WHERE here) AS here, max(tender_title) AS example,
                         max(tender_title) FILTER (WHERE here) AS example_here, max(date_signed) AS latest
                    FROM (SELECT m.*, (coalesce(authority_name, '') ~* %s OR coalesce(tender_title, '') ~* %s) AS here FROM m) x
                   GROUP BY supplier_id),
            r AS (SELECT s.id, s.name, s.company_number, s.region, s.email, s.phone, s.website, s.sme_status,
                         coalesce(st.total_awards, 0) AS total, coalesce(st.total_value, 0) AS value,
                         h.n, h.here, coalesce(h.example_here, h.example) AS example, h.latest, {based} AS based,
                         ((s.latitude IS NULL OR s.geo_accuracy = 'region_centroid') AND coalesce(s.address, '') !~* %s AND coalesce(s.region, '') IN ('', 'UK')) AS unknown
                    FROM h JOIN suppliers s ON s.id = h.supplier_id
                    LEFT JOIN supplier_stats st ON st.supplier_id = s.id
                   WHERE coalesce(st.listable, true) AND (%s OR NOT coalesce(st.group_large, false)))
            SELECT * FROM r WHERE based OR here > 0 OR unknown""",
        [pats] + date_params + regs + [len(words) if len(words) < 3 else 2, _any_word(place.buyer_names), _any_word(place.names)]
        + based_params + [_POSTCODE_SQL, large])
    rows = []
    for (sid, name, cnum, region, email, phone, website, sme, total, value, n, here, example, latest, is_based, _unknown) in cur.fetchall():
        located = bool(is_based or here)
        focus = min(1.0, n / max(int(total or 0), int(n), 1))
        rows.append({"supplier_id": sid, "name": name, "company_number": _house_number(cnum), "region": region or "",
                     "email": clean_email(email), "phone": clean_phone(phone), "website": clean_url(website),
                     "sme": plausible_sme(sme, value, total), "awards": int(n), "here": int(here or 0), "based": bool(is_based),
                     "located": located, "total_awards": int(total or 0), "example": one_line(example, 160), "latest": (latest or "")[:10],
                     "matched": list(words),
                     "score": round((4 if is_based else 0) + 3 * min(int(here or 0), 5) + min(int(n), 20) / 5 * (0.25 + focus), 3)})
    rows.sort(key=lambda r: (not r["located"], -r["score"], -r["awards"], r["name"] or ""))
    sure = [r for r in rows if r["located"]][:limit]
    return sure + [r for r in rows if not r["located"]][:unknown]
