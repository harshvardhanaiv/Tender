"""Faults seen on live on 29 Dec 2026: Contracts Finder details waited 20 s (N1), raw dates on buyer cards (N5).
Run: python tests/test_live_fixes_dec29.py"""
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
from etenders_scraper.sources import contracts_finder as cf  # noqa: E402
from tender_app import buyer_fit  # noqa: E402

NID = "391faed5-4417-4d64-a3c7-c1a21c3d5fab"
OCID = "ocds-b5fd17-ae61228f-8d96-4b37-a03a-dd473090074c"
NOTICE = {"notice": {"id": NID, "title": "Cleaning", "description": "warden&#039;s flat", "organisationName": "Clearsprings", "valueLow": 1, "valueHigh": 0,
                     "cpvCodes": ["90911100"], "cpvDescription": "Accommodation cleaning services", "ojeuContractType": "Services",
                     "deadlineDate": "2027-01-15T00:00:00Z", "publishedDate": "2026-12-10T14:10:02Z", "start": "2027-02-22T00:00:00Z", "end": "2028-12-31T00:00:00Z",
                     "contactDetails": {"name": "", "email": "a@example.com", "phone": "+44000000000"}}}


def test_notice_is_read():
    d = cf.notice_to_detail(NOTICE, OCID)
    assert d["resource_id"] == OCID and d["description"] == "warden's flat" and d["contact_email"] == "a@example.com"
    assert d["cpv_codes"] == "90911100 - Accommodation cleaning services" and d["detail_url"].endswith("/Notice/" + NID)
    assert "estimated_value_eur" not in d and "contact_phone" not in d, "a value of 1 and an all-zero phone say nothing"
    big = {"notice": {**NOTICE["notice"], "valueLow": 1000, "valueHigh": 250000, "contactDetails": {"phone": "+44 113 496 0000"}}}
    d = cf.notice_to_detail(big, OCID)
    assert d["estimated_value_eur"] == "250000 GBP" and d["contact_phone"] == "+44 113 496 0000"
    assert cf.notice_to_detail({}, OCID) is None


def test_the_web_address_gives_the_notice_id():
    asked = []
    real, cf._published_notice = cf._published_notice, lambda i: asked.append(i) or NOTICE
    try:
        assert cf.fetch_contracts_finder_details(OCID, f"https://www.contractsfinder.service.gov.uk/Notice/{NID}")["title"] == "Cleaning"
    finally:
        cf._published_notice = real
    assert asked == [NID]


def test_dates_are_written_out():
    assert buyer_fit.day_month_year("2027-06-30") == "30 Jun 2027" and buyer_fit.day_month_year("soon") == "soon"


if __name__ == "__main__":
    for name, fn in list(globals().items()):
        if name.startswith("test_"):
            fn(); print("ok", name)
