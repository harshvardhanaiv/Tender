"""Which counties a notice belongs to, for the county filter in Tender search (client feedback, 3 Dec 2026: R1.3, R1.4).

The filter used to look for a county's name anywhere in the notice, so a Kent notice that only said "Medway" or "Sandwich"
was lost, and a Norfolk County Council notice that mentioned Suffolk in its description was shown for Suffolk. Now the
places are read from the fields that say where the work is, and the page gets the same answer in row["place"]
(web/uk_counties.js applies the same rule when the selection changes without a new search):

  at      counties named by the notice's location (county, town, council area or postcode)
  wide    the location also has an entry that is no single county: a region, a nation, "United Kingdom", or nothing
  own     counties named by the buyer's name
  public  the buyer is a council, police or fire body, so the county in its name is where it works
  nhs     the buyer is an NHS body: its name places a notice that has no other place, but rules nothing out
  buyer   the county of the buyer's address, read for notices that say the work can be anywhere
"""
from __future__ import annotations

import re
from typing import Any, Iterable

from .place_suggest import _COUNTY_TOWNS

# places the town list does not hold, read only in location fields and buyer names
_EXTRA_PLACES: dict[str, tuple[str, ...]] = {
    "kent": ("medway", "tonbridge", "gravesham", "thanet", "ramsgate", "broadstairs", "swale", "sittingbourne", "rochester",
             "chatham", "gillingham", "sandwich", "deal town", "faversham", "whitstable", "herne bay", "hythe", "tonbridge and malling",
             "dartford", "gravesend", "sevenoaks", "folkestone"),
    # S2 (v1 re-test, 18 Dec 2026): Tendring District Council named no county, so its notice was counted as "no location"
    "essex": ("tendring", "uttlesford", "epping forest", "rochford", "castle point", "chigwell", "loughton", "saffron walden",
              "frinton", "walton-on-the-naze", "burnham-on-crouch", "canvey island", "southend-on-sea"),
    "suffolk": ("babergh", "mid suffolk", "waveney", "forest heath", "st edmundsbury", "suffolk coastal", "haverhill", "newmarket",
                "stowmarket", "woodbridge", "beccles", "bungay", "halesworth", "leiston", "aldeburgh", "framlingham"),
}
# ITL codes that lie inside one county
_CODE_COUNTY = (("UKJ4", "Kent"), ("UKH3", "Essex"), ("UKH14", "Suffolk"), ("UKH15", "Norfolk"), ("UKH16", "Norfolk"),
                ("UKH17", "Norfolk"))
# Postcode areas that lie (almost) wholly in one county (S2, 9 Dec 2026: 43 notices were hidden as "no location stated"
# in an Essex / Kent / Suffolk search though the buyer's postcode said where they were)
_POSTCODE_COUNTY = {
    "CT": "Kent", "ME": "Kent", "SS": "Essex", "CM": "Essex", "CO": "Essex", "IP": "Suffolk", "NR": "Norfolk",
    "CB": "Cambridgeshire", "LU": "Bedfordshire", "MK": "Buckinghamshire", "OX": "Oxfordshire", "RG": "Berkshire",
    "SG": "Hertfordshire", "AL": "Hertfordshire", "WD": "Hertfordshire", "NN": "Northamptonshire", "B": "West Midlands",
    "M": "Greater Manchester", "L": "Merseyside", "LS": "West Yorkshire", "BD": "West Yorkshire", "S": "South Yorkshire",
    "BS": "Bristol", "EX": "Devon", "PL": "Devon", "TQ": "Devon", "TR": "Cornwall", "NG": "Nottinghamshire",
    "LE": "Leicestershire", "DE": "Derbyshire", "CH": "Cheshire", "ST": "Staffordshire", "WR": "Worcestershire",
    "HR": "Herefordshire", "GL": "Gloucestershire", "SN": "Wiltshire", "SP": "Wiltshire", "BA": "Somerset",
    "TA": "Somerset", "DT": "Dorset", "BH": "Dorset", "SO": "Hampshire", "PO": "Hampshire", "LN": "Lincolnshire",
    "YO": "North Yorkshire", "HU": "East Riding of Yorkshire", "CA": "Cumbria", "LA": "Lancashire", "PR": "Lancashire",
    "BB": "Lancashire", "FY": "Lancashire", "DH": "Durham", "DL": "Durham", "SY": "Shropshire", "TF": "Shropshire",
    "E": "Greater London", "EC": "Greater London", "N": "Greater London", "NW": "Greater London", "SE": "Greater London",
    "SW": "Greater London", "W": "Greater London", "WC": "Greater London",
}
# Areas split between counties, by district number: (first, last, county)
_POSTCODE_DISTRICT = {
    "TN": ((1, 18, "Kent"), (19, 22, "East Sussex"), (23, 30, "Kent"), (31, 40, "East Sussex")),
    "DA": ((1, 4, "Kent"), (5, 8, "Greater London"), (9, 13, "Kent"), (14, 18, "Greater London")),
    "RM": ((1, 14, "Greater London"), (15, 20, "Essex")),
    "BR": ((1, 8, "Greater London"),),
}
_POSTCODE = re.compile(r"\b([A-Z]{1,2})(\d{1,2})[A-Z]?\s*\d[A-Z]{2}\b")


def postcode_county(area: str, district: str) -> str | None:
    if area in _POSTCODE_COUNTY:
        return _POSTCODE_COUNTY[area]
    num = int(district) if district.isdigit() else -1
    return next((c for lo, hi, c in _POSTCODE_DISTRICT.get(area, ()) if lo <= num <= hi), None)
_BROAD = re.compile(r"^\s*(UK\s*-|UK[C-N]\s*-)|^\s*(united kingdom|great britain|england|scotland|wales|northern ireland)\s*$", re.I)
_ITL1 = re.compile(r"\bUK[C-N](?=\s*-|\b)")
# Bodies that work where their name says: "London Borough of Merton", "Diocese of Norwich" (TF-R1: with no place of their own
# these were counted as "no location stated" in a Kent search). Not NHS trusts: North East London NHS Foundation Trust also
# runs services in Essex, so its name is no guide; its address is read instead.
_PUBLIC = re.compile(r"\b(county council|borough council|district council|city council|council|constabulary|police|fire (and|&) rescue"
                     r"|london borough|royal borough|borough of|university|diocese|combined authority"
                     # S2: homes, colleges and schools are named for where they work too ("Wellingborough Homes", "Trafford College")
                     r"|homes|college|school|academy|academies|hospice)\b", re.I)
# Portals that carry one nation's notices: a notice there that names no place is in that nation
NATION_PORTALS = {"pcs": "Scotland", "sell2wales": "Wales", "etenders_ni": "Northern Ireland", "etenders_ie": "Ireland"}
# NHS bodies: the counties in the name ("East Suffolk and North Essex NHS Foundation Trust") put a notice in those counties
# (S2), but never rule a county out or become its location, since a trust can work across a border (NELFT works in Essex)
_NHS = re.compile(r"\bnhs\b|\bintegrated care board\b|\bhospitals?\b|\bhealth(care)? (trust|board)\b", re.I)
_NATION_IN_NAME = (("Northern Ireland", re.compile(r"\bnorthern ireland\b|\bhsc\b", re.I)),
                   ("Scotland", re.compile(r"\bscot(land|tish)\b", re.I)),
                   ("Wales", re.compile(r"\bwales\b|\bwelsh\b|\bcymru\b", re.I)))


def _county_nations() -> dict[str, str]:
    """County -> nation, read from the page's county list (web/uk_counties.js) so the two never differ."""
    import os
    path = os.path.join(os.path.dirname(__file__), "..", "web", "uk_counties.js")
    try:
        with open(path, encoding="utf-8") as fh:
            text = fh.read()
    except OSError:
        return {}
    return {m.group(1).lower(): m.group(2) for m in re.finditer(r'\{\s*name:\s*"([^"]+)",\s*region:\s*"([^"]+)"', text)}


COUNTY_NATION = _county_nations()


def nation_elsewhere(row: dict[str, Any], selected: Iterable[str]) -> bool:
    """A notice that names no place, but whose portal (Public Contracts Scotland) or buyer's name (National Museums
    Scotland) puts it in a nation none of whose counties is selected: it is somewhere else, not "no location" (TF-R1)."""
    nation = NATION_PORTALS.get(str(row.get("source") or "").lower())
    if not nation:
        name = str(row.get("contracting_authority") or "")
        nation = next((n for n, rx in _NATION_IN_NAME if rx.search(name)), None)
    if not nation:
        return False
    return not any(COUNTY_NATION.get(c.lower()) == nation for c in selected)


class CountyPlaces:
    """Built once from the server's county names and aliases."""

    def __init__(self, aliases: dict[str, list[str]], special: dict[str, str], counties: Iterable[str] = ()):
        self.aliases = aliases
        self.special = special
        names = set(aliases) | {c for c in counties} | {t.title() for t in _COUNTY_TOWNS}
        self._canonical = {n.lower(): n for n in names}
        for n in aliases:
            self._canonical[n.lower()] = n
        self._cache: dict[str, re.Pattern[str] | None] = {}
        self._names = sorted(set(self._canonical.values()))
        # Live test 22 Dec: every search poll re-read the place of every row (~350,000 pattern checks, 80% of a poll's
        # time); the same buyer names and locations come back on each poll, so the answer for a text is remembered.
        self._named: dict[str, tuple[str, ...]] = {}

    def _place_regex(self, county: str) -> re.Pattern[str] | None:
        key = county.lower().strip()
        if key not in self._cache:
            terms = [key]
            terms += [a.lower() for a in self.aliases.get(self._canonical.get(key, county), [])]
            terms += [t.strip() for t in _COUNTY_TOWNS.get(key, "").split(",") if t.strip()]
            terms += _EXTRA_PLACES.get(key, ())
            parts = [self.special.get(t) or r"\b" + re.escape(t) + r"\b" for t in dict.fromkeys(terms)]
            self._cache[key] = re.compile("|".join(parts), re.I) if parts else None
        return self._cache[key]

    def named_in(self, text: str) -> list[str]:
        """Every county a place field or buyer name points to."""
        text = str(text or "")
        if not text.strip():
            return []
        hit = self._named.get(text)
        if hit is not None:
            return list(hit)
        found = [name for name in self._names if (rx := self._place_regex(name)) and rx.search(text)]
        upper = text.upper()
        found += [county for code, county in _CODE_COUNTY if code in upper]
        found += [c for area, district in _POSTCODE.findall(upper) if (c := postcode_county(area, district))]
        result = tuple(dict.fromkeys(found))
        if len(self._named) >= 50000:
            self._named.clear()
        self._named[text] = result
        return list(result)

    def place_of(self, row: dict[str, Any]) -> dict[str, Any]:
        at: list[str] = []
        wide = False
        entries = [e for field in ("location", "region") for e in str(row.get(field) or "").split(";") if e.strip()]
        for entry in entries:
            named = self.named_in(entry)
            at += named
            if not named or _BROAD.match(entry) and not any(code in entry.upper() for code, _ in _CODE_COUNTY):
                wide = True
        buyer_name = str(row.get("contracting_authority") or "")
        buyer_address = " ".join(str(row.get(k) or "") for k in ("buyer_locality", "buyer_postcode", "buyer_region_code"))
        return {
            # S2: a national framework (Government Commercial Agency) is open to buyers anywhere: UK-wide, not "no location"
            "national": is_national_framework(row),
            "at": list(dict.fromkeys(at)),
            "wide": wide or not entries,
            "own": self.named_in(buyer_name),
            "public": bool(_PUBLIC.search(buyer_name)),
            "nhs": bool(_NHS.search(buyer_name)),
            "buyer": self.named_in(buyer_address),
        }


NATIONAL_FRAMEWORK_LOCATION = "UK-wide framework"


def is_national_framework(row: dict[str, Any] | None) -> bool:
    row = row or {}
    return str(row.get("source") or "").lower() == "gca_agreements" or row.get("location_source") == "national framework"


def mark_national_framework(row: dict[str, Any]) -> bool:
    """A framework from the Government Commercial Agency names no place because it covers the whole UK: say so, so it is
    neither counted nor hidden as "no location stated" (S2). True when set."""
    if is_national_framework(row) and row_place_unstated(row):
        row["location"] = NATIONAL_FRAMEWORK_LOCATION
        row["location_source"] = "national framework"
        return True
    return False


_UNSTATED = re.compile(r"^(?:location\s+)?(?:not\s+(?:stated|specified|available|known|provided)|unspecified|unknown|n/?a|none|-+)$"
                       r"|^(?:uk\s*-\s*)?(?:uk|united kingdom|gb|great britain)(?:\s*\(uk\))?$", re.I)


def place_unstated(text: Any) -> bool:
    """The text names no place: empty, "Location not specified", "UK - United Kingdom" (TF-R1: Find a Tender's live rows
    say "Location not specified" where the saved copy says "County Hall, Maidstone"). Several entries ("a; b") are
    unstated only when every one of them is."""
    parts = [p.strip() for p in str(text or "").split(";") if p.strip()]
    return not parts or all(_UNSTATED.match(p) for p in parts)


def row_place_unstated(row: dict[str, Any] | None) -> bool:
    """Neither the notice's location nor its region names a place."""
    if not row:
        return True
    return place_unstated(row.get("location")) and place_unstated(row.get("region"))


def buyer_counties(place: dict[str, Any]) -> list[str]:
    """The counties a notice with no place of its own is in by its buyer: the buyer's address, or a council / police /
    fire body's own name (Kent County Council -> Kent)."""
    return list(place.get("buyer") or []) or (list(place.get("own") or []) if place.get("public") else [])


_ADDRESS_FIELDS = ("buyer_address", "address", "contact_address", "buyer_town", "buyer_city", "delivery_address",
                   "place_of_performance", "nuts", "nuts_code", "description")


def postcode_counties(row: dict[str, Any]) -> list[str]:
    """S2: a UK postcode anywhere on the notice (the buyer's address in the description, a delivery address)."""
    found: list[str] = []
    for k in _ADDRESS_FIELDS:
        text = str(row.get(k) or "").upper()
        if not text:
            continue
        for area, district in _POSTCODE.findall(text[:20000]):
            c = postcode_county(area, district)
            if c and c not in found:
                found.append(c)
    return found


_TITLE_TOWN = re.compile(r"^\s*GB\s*-\s*([^:]{2,40}):")


def title_counties(row: dict[str, Any], places: "CountyPlaces") -> list[str]:
    """S2: Contracts Finder titles start with the town: "GB-Southend: M1920-03 ...". Read only that prefix."""
    m = _TITLE_TOWN.match(str(row.get("title") or ""))
    return places.named_in(m.group(1)) if m else []


def buyer_key(name: Any) -> str:
    """One key per buyer across portals: "London Borough of Harrow" and "Harrow Council" are one buyer (S4)."""
    t = str(name or "").lower().replace("&", " and ")
    t = re.sub(r"\b(the|london borough of|royal borough of|borough of|city of|county of|metropolitan|borough|district|county|"
               r"city|council|cc|bc|dc|mbc|ltd|limited|plc|uk)\b", " ", t)
    return re.sub(r"[^a-z0-9]+", " ", t).strip()


def fill_from_same_buyer(rows: list[dict[str, Any]], places: "CountyPlaces") -> int:
    """S2: a notice with no place takes the county the same buyer's other notices in the results give. Returns how many."""
    known: dict[str, list[str]] = {}
    for r in rows:
        if row_place_unstated(r):
            continue
        pl = places.place_of(r)
        counties = (pl.get("buyer") or []) or ([] if pl.get("wide") else (pl.get("at") or []))
        key = buyer_key(r.get("contracting_authority"))
        if key and counties and len(counties) <= 2:
            known.setdefault(key, counties)
    n = 0
    for r in rows:
        if not row_place_unstated(r):
            continue
        counties = known.get(buyer_key(r.get("contracting_authority")))
        if counties:
            r["location"] = ", ".join(counties)
            r["location_source"] = "the buyer's other notices"
            n += 1
    return n


def place_from_buyer(row: dict[str, Any], places: "CountyPlaces") -> bool:
    """A notice that names no place of its own takes its buyer's county as its location, with the buyer's town when it is
    known ("Maidstone, Kent", from "buyer's address"), before it is called "no location" (TF-R1). True when set."""
    if not row_place_unstated(row):
        return False
    place = places.place_of(row)
    counties = buyer_counties(place)
    source = None
    if not counties:
        counties = postcode_counties(row)
        source = "postcode on the notice" if counties else None
    if not counties:
        counties = title_counties(row, places)
        source = "town in the title" if counties else None
    if not counties:
        return False
    town = str(row.get("buyer_locality") or "").strip()
    lower = {c.lower() for c in counties}
    row["location"] = ", ".join(([town.title() if town.isupper() else town] if town and town.lower() not in lower else []) + counties)
    row["location_source"] = source or ("buyer's address" if row.get("buyer_locality") or row.get("buyer_postcode") else "buyer")
    return True


def is_nationwide(location: str) -> bool:
    """The location says the work can be anywhere: "United Kingdom", or most of the UK's regions listed together."""
    text = str(location or "")
    if re.search(r"(^|;)\s*(UK\s*-\s*)?United Kingdom\s*($|;)", text, re.I):
        return True
    return len(set(_ITL1.findall(text.upper()))) >= 6


def decide(place: dict[str, Any], selected: Iterable[str], mentioned: bool) -> bool | None:
    """True: in the selected counties. False: it is somewhere else. None: nothing here decides it.
    `mentioned` says whether the notice's wording names a selected county."""
    chosen = {c.lower() for c in selected}
    hit = lambda key: any(c.lower() in chosen for c in place.get(key) or ())
    if hit("at") or hit("buyer"):
        return True
    if place.get("national") and not place.get("at"):
        return True
    if place.get("at") and not place.get("wide"):
        return False
    if place.get("own"):
        if hit("own"):
            return True
        if place.get("public") and not place.get("nhs"):
            return False
    return True if mentioned else None
