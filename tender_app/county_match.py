"""Which counties a notice belongs to, for the county filter in Tender search (client feedback, 3 Dec 2026: R1.3, R1.4).

The filter used to look for a county's name anywhere in the notice, so a Kent notice that only said "Medway" or "Sandwich"
was lost, and a Norfolk County Council notice that mentioned Suffolk in its description was shown for Suffolk. Now the
places are read from the fields that say where the work is, and the page gets the same answer in row["place"]
(web/uk_counties.js applies the same rule when the selection changes without a new search):

  at      counties named by the notice's location (county, town, council area or CT / ME / SS postcode)
  wide    the location also has an entry that is no single county: a region, a nation, "United Kingdom", or nothing
  own     counties named by the buyer's name
  public  the buyer is a council, police or fire body, so the county in its name is where it works
  buyer   the county of the buyer's address, read for notices that say the work can be anywhere
"""
from __future__ import annotations

import re
from typing import Any, Iterable

from .place_suggest import _COUNTY_TOWNS

# places the town list does not hold, read only in location fields and buyer names
_EXTRA_PLACES: dict[str, tuple[str, ...]] = {
    "kent": ("medway", "tonbridge", "gravesham", "thanet", "ramsgate", "broadstairs", "swale", "sittingbourne", "rochester",
             "chatham", "gillingham", "sandwich", "deal town", "faversham", "whitstable", "herne bay"),
}
# ITL codes that lie inside one county
_CODE_COUNTY = (("UKJ4", "Kent"), ("UKH3", "Essex"), ("UKH14", "Suffolk"), ("UKH15", "Norfolk"), ("UKH16", "Norfolk"),
                ("UKH17", "Norfolk"))
_POSTCODE_COUNTY = {"CT": "Kent", "ME": "Kent", "SS": "Essex"}
_POSTCODE = re.compile(r"\b([A-Z]{1,2})\d[A-Z\d]?\s*\d[A-Z]{2}\b")
_BROAD = re.compile(r"^\s*(UK\s*-|UK[C-N]\s*-)|^\s*(united kingdom|great britain|england|scotland|wales|northern ireland)\s*$", re.I)
_ITL1 = re.compile(r"\bUK[C-N](?=\s*-|\b)")
_PUBLIC = re.compile(r"\b(county council|borough council|district council|city council|council|constabulary|police|fire (and|&) rescue)\b", re.I)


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
        found = [name for name in sorted(set(self._canonical.values())) if (rx := self._place_regex(name)) and rx.search(text)]
        upper = text.upper()
        found += [county for code, county in _CODE_COUNTY if code in upper]
        found += [_POSTCODE_COUNTY[m] for m in _POSTCODE.findall(upper) if m in _POSTCODE_COUNTY]
        return list(dict.fromkeys(found))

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
            "at": list(dict.fromkeys(at)),
            "wide": wide or not entries,
            "own": self.named_in(buyer_name),
            "public": bool(_PUBLIC.search(buyer_name)),
            "buyer": self.named_in(buyer_address),
        }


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
    if place.get("at") and not place.get("wide"):
        return False
    if place.get("own"):
        if hit("own"):
            return True
        if place.get("public"):
            return False
    return True if mentioned else None
