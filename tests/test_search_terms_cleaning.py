"""Client search on 3 Dec 2026: text pasted from WhatsApp carried an invisible word joiner (U+2060) into the portals,
and "M&E" matched any notice with a word starting with m and one starting with e (1,013 Contracts Finder rows)."""
from tender_app.search_terms import clean_text, parse_operators, split_terms, term_matches

WJ = chr(0x2060)
ZWSP = chr(0x200B)
BOM = chr(0xFEFF)
SOFT_HYPHEN = chr(0x00AD)


def test_invisible_characters_are_removed_from_terms():
    q = f"{WJ}Residential refurbishment and retrofit, {WJ}Domestic and commercial heating upgrades{ZWSP}"
    assert split_terms(q) == ["residential refurbishment and retrofit", "domestic and commercial heating upgrades"]
    assert parse_operators(f"{BOM}boiler{SOFT_HYPHEN} replacement")[0] == "boiler replacement"


def test_clean_text_keeps_ordinary_text():
    assert clean_text("Café, M&E – works") == "Café, M&E – works"
    assert clean_text(None) == ""


def test_abbreviation_does_not_match_unrelated_words():
    assert not term_matches("m&e", "grounds maintenance contract east midlands")
    assert not term_matches("r&d", "road resurfacing district wide")


def test_abbreviation_matches_its_own_forms():
    assert term_matches("m&e", "mechanical and electrical (m&e) works")
    assert term_matches("m&e", "m & e services at the town hall")
    assert term_matches("m&e", "planned m&amp;e maintenance")
    assert term_matches("m&e works", "m&e works at schools")
    assert not term_matches("m&e works", "m&e survey only")


def test_longer_ampersand_phrases_unchanged():
    assert term_matches("print and signage", "print & signage framework")
    assert term_matches("print & signage", "print and signage framework")
    assert term_matches("health & safety", "health and safety training")
