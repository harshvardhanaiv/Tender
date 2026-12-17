"""The tender notice index (docs/PORTAL_INDEX_DESIGN.md, steps 1 and 2): normalising OCDS releases and storing them.

Run: python tests/test_tender_index.py   (the database half needs the dev database; it uses its own source name and cleans up)
"""
import os
import sys
import unittest
from datetime import datetime, timedelta, timezone

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from tender_app import tender_index as ti  # noqa: E402

NOW = datetime(2026, 10, 30, 12, 0, tzinfo=timezone.utc)


def release(**over):
    base = {
        "ocid": "ocds-h6vhtk-zz0001", "id": "abc-123-1", "date": "2026-10-29T09:00:00Z", "tag": ["tender"],
        "buyer": {"name": "Leeds City Council"},
        "tender": {"title": "Business intelligence platform", "description": "A BI and analytics platform.", "status": "active",
                   "tenderPeriod": {"endDate": "2026-11-13T12:00:00Z"}, "value": {"amount": 250000, "currency": "GBP"},
                   "items": [{"classification": {"id": "72316000", "description": "Data analysis services"},
                              "deliveryAddresses": [{"region": "UKE4", "locality": "Leeds", "postalCode": "LS1 1UR"}]}]},
    }
    base.update(over)
    return base


def test_an_invitation_with_a_future_deadline_is_open():
    n = ti.normalise_release(release(), "zz_test", "Test", now=NOW)
    assert n["status"] == "open" and n["notice_type"] == "tender"
    assert n["deadline_at"].date().isoformat() == "2026-11-13" and n["published_at"].date().isoformat() == "2026-10-29"
    assert n["value"] == 250000 and n["currency"] == "GBP"
    assert n["postcode"] == "LS1 1UR" and "Leeds" in n["location_text"] and n["cpv_codes"].startswith("72316000")
    assert n["contracting_authority"] == "Leeds City Council"


def test_award_notices_and_notices_without_a_deadline_are_never_open():
    """Re-test T1: PCS 'Award of ...' notices with no deadline filled Opportunities."""
    award = ti.normalise_release(release(tag=["award"]), "zz_test", "Test", now=NOW)
    assert award["status"] == "awarded" and award["notice_type"] == "award"
    titled = release()
    titled["tender"] = {**titled["tender"], "title": "Award of Intelligent Email Security"}
    assert ti.normalise_release(titled, "zz_test", "Test", now=NOW)["status"] == "awarded"
    nodl = release()
    nodl["tender"] = {k: v for k, v in nodl["tender"].items() if k != "tenderPeriod"}
    assert ti.normalise_release(nodl, "zz_test", "Test", now=NOW)["status"] == "closed"
    past = release()
    past["tender"] = {**past["tender"], "tenderPeriod": {"endDate": "2026-10-01T12:00:00Z"}}
    assert ti.normalise_release(past, "zz_test", "Test", now=NOW)["status"] == "closed"
    today = release()
    today["tender"] = {**today["tender"], "tenderPeriod": {"endDate": "2026-10-30T09:00:00Z"}}
    assert ti.normalise_release(today, "zz_test", "Test", now=NOW)["status"] == "open", "a deadline today is still open"


def test_cancelled_and_complete_tenders_are_not_open_and_a_release_without_an_id_is_skipped():
    for status, expected in (("cancelled", "cancelled"), ("withdrawn", "cancelled"), ("complete", "closed")):
        r = release()
        r["tender"] = {**r["tender"], "status": status}
        assert ti.normalise_release(r, "zz_test", "Test", now=NOW)["status"] == expected, status
    assert ti.normalise_release({"tender": {"title": "x"}}, "zz_test", "Test") is None


def test_a_missing_address_gives_empty_location_not_a_made_up_one():
    r = release()
    r["tender"] = {**r["tender"], "items": []}
    n = ti.normalise_release(r, "zz_test", "Test", now=NOW)
    assert n["location_text"] == "" and n["region"] == "" and n["postcode"] == ""


def _conn():
    try:
        from tender_app.db import get_db_connection
        return get_db_connection()
    except (Exception, SystemExit) as exc:
        raise unittest.SkipTest(f"no database: {exc}")


def test_storing_a_notice_twice_updates_it_and_expiry_closes_it():
    conn = _conn()
    cur = conn.cursor()
    try:
        ti.ensure_tables(cur)
        cur.execute("DELETE FROM tender_notices WHERE source = 'zz_test'")
        soon = datetime.now(timezone.utc) + timedelta(days=5)
        r = release()
        r["tender"] = {**r["tender"], "tenderPeriod": {"endDate": soon.strftime("%Y-%m-%dT%H:%M:%SZ")}}
        n = ti.normalise_release(r, "zz_test", "Test")
        assert ti.upsert_notices(cur, [n]) == (1, 1)
        n["title"] = "Business intelligence platform (amended)"
        assert ti.upsert_notices(cur, [n]) == (1, 0), "the second write is an update, not a new row"
        cur.execute("SELECT count(*), max(title), max(status) FROM tender_notices WHERE source = 'zz_test'")
        assert cur.fetchone() == (1, "Business intelligence platform (amended)", "open")
        cur.execute("SELECT count(*) FROM tender_notices WHERE source = 'zz_test' AND search_tsv @@ websearch_to_tsquery('english', 'analytics')")
        assert cur.fetchone()[0] == 1, "the text index finds the notice by a word in its description"
        assert ti.close_expired(cur, now=soon + timedelta(days=1)) >= 1
        cur.execute("SELECT status, closed_at IS NOT NULL FROM tender_notices WHERE source = 'zz_test'")
        assert cur.fetchone() == ("closed", True)
        assert ti.close_unseen(cur, "zz_test", datetime.now(timezone.utc) + timedelta(days=1)) == 0, "only open notices are closed as unseen"
    finally:
        conn.rollback()
        cur.execute("DELETE FROM tender_notices WHERE source = 'zz_test'")
        conn.commit()
        conn.close()


def test_a_failing_feed_is_recorded_not_raised_and_keeps_what_it_wrote():
    conn = _conn()
    conn.close()

    def batches(state):
        yield [release(ocid="ocds-zz-1"), release(ocid="ocds-zz-2")]
        raise RuntimeError("the feed stopped answering")

    out = ti._ingest(_conn, "zz_test", batches, lambda r: ti.normalise_release(r, "zz_test", "Test"))
    assert out["ok"] is False and out["complete"] is False and out["seen"] == 2 and "stopped answering" in out["error"], out
    c = _conn()
    cur = c.cursor()
    cur.execute("SELECT count(*) FROM tender_notices WHERE source = 'zz_test'")
    assert cur.fetchone()[0] == 2, "the two notices written before the failure are kept"
    cur.execute("SELECT ok, complete, rows_seen FROM index_runs WHERE source = 'zz_test' ORDER BY id DESC LIMIT 1")
    assert cur.fetchone() == (False, False, 2)
    cur.execute("DELETE FROM tender_notices WHERE source = 'zz_test'")
    cur.execute("DELETE FROM index_runs WHERE source = 'zz_test'")
    c.commit()
    c.close()


def test_infinity_in_a_feed_is_stored_as_null():
    """Find a Tender sends an unbounded maximumParticipants as Infinity; Postgres rejects it in JSON."""
    r = release()
    r["tender"] = {**r["tender"], "techniques": {"frameworkAgreement": {"maximumParticipants": float("inf")}}}
    conn = _conn()
    cur = conn.cursor()
    try:
        ti.ensure_tables(cur)
        cur.execute("DELETE FROM tender_notices WHERE source = 'zz_test'")
        assert ti.upsert_notices(cur, [ti.normalise_release(r, "zz_test", "Test", now=NOW)]) == (1, 1)
    finally:
        conn.rollback()
        conn.close()


def test_planning_notices_are_early_signals_and_an_older_release_never_overwrites_a_newer_one():
    plan = ti.normalise_release(release(tag=["planning"]), "zz_test", "Test", now=NOW)
    assert plan["notice_type"] == "planning" and plan["status"] == "planned"
    upd = ti.normalise_release(release(tag=["tenderUpdate"]), "zz_test", "Test", now=NOW)
    assert upd["notice_type"] == "tender" and upd["status"] == "open"
    conn = _conn()
    cur = conn.cursor()
    try:
        ti.ensure_tables(cur)
        cur.execute("DELETE FROM tender_notices WHERE source = 'zz_test'")
        newer = ti.normalise_release(release(date="2026-10-29T12:00:00Z", tag=["award"]), "zz_test", "Test", now=NOW)
        older = ti.normalise_release(release(date="2026-10-20T12:00:00Z"), "zz_test", "Test", now=NOW)
        assert ti.upsert_notices(cur, [newer]) == (1, 1)
        assert ti.upsert_notices(cur, [older]) == (1, 0)
        cur.execute("SELECT status FROM tender_notices WHERE source = 'zz_test'")
        assert cur.fetchone()[0] == "awarded", "the award release is newer, so the earlier tender release must not reopen it"
    finally:
        conn.rollback()
        conn.close()


def test_stored_pcs_notices_are_marked_saved_with_their_time():
    """A notice read from the stored list says so, and when it was read, so the portal chip shows "saved results from ..." (R1.2)."""
    seen = datetime(2026, 12, 3, 14, 5)

    class Cur:
        def execute(self, sql, params):
            self.sql = sql

        def fetchall(self):
            return [({"title": "Cleaning", "source": "pcs"}, seen)]

    rows = ti.search_notices(Cur(), ["cleaning"], ["pcs"])
    assert rows[0]["from_saved"] is True
    assert rows[0]["indexed_at"] == seen.isoformat()


ENGLAND = ["UKC", "UKD", "UKE", "UKF", "UKG", "UKH", "UKI", "UKJ", "UKK"]


def roade_release(ocid="ocds-zz-roade-1"):
    """Find a Tender 116852-2026 as its API gives it (16 Dec): delivery in every English region, buyer in Northampton."""
    return {
        "ocid": ocid, "id": "116852-2026", "date": "2026-12-10T08:11:00Z", "tag": ["tender"],
        "buyer": {"name": "Roade Parish Council"},
        "parties": [{"name": "Roade Parish Council", "roles": ["buyer"],
                     "address": {"streetAddress": "Roade Parish Council, PO Box 847", "locality": "Northampton",
                                 "postalCode": "NN7 9AB", "country": "GB", "region": "UKF24"}}],
        "tender": {"title": "Grass Cutting and Grounds Maintenance Tender - Roade Village zzroadetest", "status": "active",
                   "tenderPeriod": {"endDate": "2027-01-15T12:00:00Z"},
                   "items": [{"deliveryAddresses": [{"region": r, "country": "GB"} for r in ENGLAND]}]},
    }


def test_every_delivery_region_is_kept_not_only_the_first():
    """16 Dec, live: Roade (Northamptonshire) showed as North East England, the first of its nine delivery regions."""
    n = ti.normalise_release(roade_release(), "find_tender", "Find a Tender", now=NOW)
    assert n["location_text"] == "; ".join(ENGLAND), n["location_text"]
    assert n["region"] == "", "nine regions are not one region"
    from tender_app.county_match import is_nationwide
    assert is_nationwide(n["location_text"])
    assert ti.buyer_place_fields(roade_release()["parties"][0]["address"], n["location_text"]) == {
        "buyer_locality": "Northampton", "buyer_postcode": "NN7 9AB", "buyer_region_code": "UKF24"}
    one = ti.normalise_release(release(), "zz_test", "Test", now=NOW)
    assert one["location_text"] == "Leeds, UKE4, LS1 1UR" and one["region"] == "Yorkshire and The Humber"
    assert ti.buyer_place_fields({"locality": "Leeds"}, one["location_text"]) == {}, "a notice with its own place keeps it"


def test_a_notice_stored_with_only_its_first_region_reads_back_with_all_of_them():
    conn = _conn()
    cur = conn.cursor()
    try:
        ti.ensure_tables(cur)
        cur.execute("DELETE FROM tender_notices WHERE resource_id LIKE 'ocds-zz-roade-%'")
        n = ti.normalise_release(roade_release(), "find_tender", "Find a Tender", now=NOW)
        ti.upsert_notices(cur, [n])
        old = ti.normalise_release(roade_release("ocds-zz-roade-2"), "find_tender", "Find a Tender", now=NOW)
        ti.upsert_notices(cur, [old])
        cur.execute("UPDATE tender_notices SET location_text = 'UKC' WHERE resource_id = 'ocds-zz-roade-2'")  # as stored before the fix
        rows = {r["resource_id"]: r for r in ti.stored_rows(cur, ["zzroadetest"], ["find_tender"])}
        assert set(rows) == {"ocds-zz-roade-1", "ocds-zz-roade-2"}, set(rows)
        for r in rows.values():
            assert r["location"] == "; ".join(ENGLAND), r["location"]
            assert (r["buyer_locality"], r["buyer_postcode"], r["buyer_region_code"]) == ("Northampton", "NN7 9AB", "UKF24")
        cpv = ti._stored_where(cur, "resource_id LIKE %s", ["ocds-zz-roade-%"], ["find_tender"], 10)
        assert {r["location"] for r in cpv} == {"; ".join(ENGLAND)}
    finally:
        conn.rollback()
        cur.execute("DELETE FROM tender_notices WHERE resource_id LIKE 'ocds-zz-roade-%'")
        conn.commit()
        conn.close()


ROADE_TEXT = ("Roade Parish Council invites quotations from suitably qualified and experienced contractors for grass cutting and "
              "associated grounds maintenance within Roade. " + "Cut verges to 50mm and remove arisings. " * 90 +
              "Blow leaves on the morning of Remembrance Sunday to ensure the area is clean and presentable. " +
              "Strim around the war memorial, trees and benches. " * 60)


def test_a_passing_mention_is_not_what_a_notice_is_about():
    """16 Dec, live: "cleaning" listed Roade's grass cutting, whose long description says once "the area is clean"."""
    roade = {"title": "Grass Cutting and Grounds Maintenance Tender - Roade Village", "description": ROADE_TEXT,
             "contracting_authority": "Roade Parish Council", "cpv_codes": "77314000"}
    assert not ti.is_about(roade, ["cleaning"])
    for term in ("grass cutting", "grounds maintenance", "Roade", "verges"):
        assert ti.is_about(roade, [term]), term
    assert ti.is_about(roade, ["cleaning", "grass"]), "comma terms are alternatives"
    deep = "x " * 1500
    for row in ({"title": "Provision of Office Cleaners", "description": deep},  # a form of the word in the title
                {"title": "Facilities services", "description": "Lot 1 covers window cleaning at all sites. " + deep},  # opens it
                {"title": "FM contract", "description": deep + " cleaning " + deep + " cleaning of gutters"},  # twice
                {"title": "FM contract", "description": deep + " cleaning", "cpv_codes": "79993000,90910000"},  # cleaning CPV
                {"title": "Hard FM", "description": deep + " cleaning", "location": "Cleaning Way, Leeds"},  # the place
                {"title": "Hard FM", "description": "The building is in Leeds."}):  # no sign of the word: matched elsewhere
        assert ti.is_about(row, ["cleaning"]), row["title"]
    print("ok: a passing mention deep in a long description is not a match; titles, openings, repeats, CPV and places are")


TENNIS_TEXT = ("To tender for a new concessions contract to be the operator for the Bristol Parks Tennis Contract. The operator "
               "will be responsible for the day to day running of the courts, including managing memberships, bookings and "
               "carrying out routine day to day cleaning. This contract will cover Canford Park, Dingle Close, Eastville "
               "Park, Redcatch Park and St George Park tennis courts.")
FOOTPATH_TEXT = ("Sleaford Town Council is seeking suitably experienced and qualified contractors to undertake the installation "
                 "of a new footpath at George Street Recreation Ground, Sleaford.\nThe works will provide a connection between "
                 "the existing footpath within the recreation ground and the Stamford Close entrance.\nThe contract will include "
                 "the provision of all necessary labour, plant, materials and associated works required to complete the "
                 "installation, including:\nSite preparation and setting out of the proposed footpath.\nReinstatement of areas "
                 "disturbed by the works.\nRemoval of surplus materials and waste and leaving the site clean, tidy and safe for "
                 "public use.\nThe contractor will also be responsible for appropriate site management and public safety.")


def test_one_mention_in_a_short_description_is_not_what_it_is_about():
    """17 Dec, live retest 7.2: "cleaning" still listed the Bristol tennis court operator and a footpath in Sleaford:
    their descriptions are short, so one mention anywhere in them counted as the opening."""
    assert not ti.is_about({"title": "Bristol Tennis Court Operator", "description": TENNIS_TEXT}, ["cleaning"])
    assert not ti.is_about({"title": "Installation of New Footpath at George Street Recreation Ground, Sleaford",
                            "description": FOOTPATH_TEXT}, ["cleaning"])
    assert ti.is_about({"title": "Bristol Tennis Court Operator", "description": TENNIS_TEXT}, ["tennis"])
    filler = "The supplier will provide the services described in the specification to the required standard. " * 4
    assert ti.is_about({"title": "Housing services", "description": filler + "Lot 4: window cleaning of the blocks."}, ["cleaning"]), \
        "a listed lot deeper down still counts"
    assert ti.is_about({"title": "Facilities support", "description": "Daily cleaning of the offices. " + filler}, ["cleaning"])
    print("ok: one mention in a short description no longer counts; openings and listed lots do")


def test_a_word_in_another_sense_is_not_a_match():
    """16 Dec, live retest 8.1: "cleaning" listed an energy project in Cambodia for its "clean energy"."""
    deep = "x " * 1500
    cambodia = {"title": "Energy System Readiness for Targeted Electric Mobility Pilots in Cambodia",
                "description": "Support to expand clean energy access and electric mobility. " + deep + " clean energy."}
    assert not ti.is_about(cambodia, ["cleaning"])
    assert ti.is_about(cambodia, ["clean energy"]), "searched together, the phrase is what was asked for"
    for row in ({"title": "Water mains", "description": "Clean water main laying. " + deep},
                {"title": "Engine overhaul", "description": deep + " strip, clean, and fit new parts"},
                {"title": "IT support", "description": "The service must integrate cleanly with NHS systems. " + deep}):
        assert not ti.is_about(row, ["cleaning"]), row["title"]
    for row in ({"title": "Clean and tidy: grounds", "description": deep},
                {"title": "Hard FM", "description": "Daily cleaning of the offices and clean air monitoring. " + deep}):
        assert ti.is_about(row, ["cleaning"]), row["title"]
    print("ok: a word in another sense (clean energy, clean water) is not a match")


def test_stored_search_marks_a_passing_mention():
    conn = _conn()
    cur = conn.cursor()
    try:
        ti.ensure_tables(cur)
        cur.execute("DELETE FROM tender_notices WHERE resource_id LIKE 'ocds-zz-clean-%'")
        grass = roade_release("ocds-zz-clean-1")
        grass["tender"]["description"] = ROADE_TEXT
        office = roade_release("ocds-zz-clean-2")
        office["tender"].update(title="Office Cleaning Services - zzroadetest", description="Daily cleaning of council offices.")
        ti.upsert_notices(cur, [ti.normalise_release(r, "find_tender", "Find a Tender", now=NOW) for r in (grass, office)])
        # a passing mention is kept but marked, so the page lists it with the weaker matches (live retest of #152)
        got = {r["resource_id"]: r for r in ti.stored_rows(cur, ["cleaning"], ["find_tender"], limit=5000)}
        assert not got["ocds-zz-clean-2"].get("passing_mention"), got["ocds-zz-clean-2"]
        assert got["ocds-zz-clean-1"].get("passing_mention") is True, got["ocds-zz-clean-1"]
        found = {r["resource_id"] for r in ti.stored_rows(cur, ["grass cutting"], ["find_tender"], limit=5000)}
        assert "ocds-zz-clean-1" in found, found
    finally:
        conn.rollback()
        cur.execute("DELETE FROM tender_notices WHERE resource_id LIKE 'ocds-zz-clean-%'")
        conn.commit()
        conn.close()
    print("ok: the saved-notice search leaves out a notice that only mentions the word in passing")


if __name__ == "__main__":
    failures = 0
    for name, fn in sorted(globals().items()):
        if name.startswith("test_") and callable(fn):
            try:
                fn()
                print("ok   ", name)
            except unittest.SkipTest as exc:
                print("skip ", name, exc)
            except Exception as exc:  # noqa: BLE001
                failures += 1
                print("FAIL ", name, repr(exc)[:300])
    sys.exit(1 if failures else 0)
