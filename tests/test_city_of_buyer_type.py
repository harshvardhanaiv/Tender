"""Run: python tests/test_city_of_buyer_type.py   "City of Lincoln" on its own is a council (29 Dec 2026)."""
import os
import sys

sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), "..")))
from etenders_scraper.awards import classify_buyer_type  # noqa: E402

COUNCIL = "Local Government / Council"


def test_a_city_on_its_own_is_a_council():
    for name in ("City of Lincoln", "CITY OF LINCOLN ", "City Of Sunderland", "City Of Stoke-on-Trent", "City of Wolverhampton", "City of York",
                 "The City Of London", "City of London Corporation", "City of Westminster", "City of Doncaster", "City and County of Swansea",
                 "The Mayor and Commonalty and Citizens of the City of London", "The Mayor and Commonality and Citizens of the City of London"):
        assert classify_buyer_type(name) == COUNCIL, (name, classify_buyer_type(name))


def test_other_bodies_named_after_a_city_are_not():
    for name, want in (("City of Glasgow College", "Education & Academies"), ("City of London Academy", "Education & Academies"),
                       ("City of London Corporation (City of London Police)", "Police & Emergency Services"), ("City of London Police", "Police & Emergency Services")):
        assert classify_buyer_type(name) == want, (name, classify_buyer_type(name))
    for name in ("City of London Academies", "City of London Academies Trust Cleaning Tender", "HULL UK CITY OF CULTURE 2017 LIMITED", "City of London Sinfonia",
                 "City of Dublin Education and Training Board", "Edinburgh UNESCO City of Literature Trust", "Nottinghamshire and City of Nottingham Fire Authority"):
        assert classify_buyer_type(name) != COUNCIL, name


if __name__ == "__main__":
    test_a_city_on_its_own_is_a_council()
    test_other_bodies_named_after_a_city_are_not()
    print("test_city_of_buyer_type: all passed")
