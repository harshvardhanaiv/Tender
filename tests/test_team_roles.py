"""Run: python tests/test_team_roles.py   (the API part needs the dev database and skips itself without one)

Team roles and permissions (plan of 10 Dec, option A, TEAM_ROLES=1): roles with ticked permissions, people moved between
roles, a person's own grants and denies on top of their role, email invites, an activity log, and the server refusing
what a role does not allow, on the team pages and on the actions in a person's own account (AI runs, downloads,
intelligence, outreach, billing, exports). Switching roles on changes nobody's access."""
import os
import sys
import time
import uuid
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))
os.environ.update(ENABLE_EMAIL_SCHEDULER="0", ENABLE_SCHEDULERS="0", EMAIL_DRY_RUN="1", TEAM_ROLES="1")

from tender_app import team_perms as tp  # noqa: E402

RUN = uuid.uuid4().hex[:8]
OWNER = f"zz_tr_{RUN}_owner@test.invalid"
ADMIN = f"zz_tr_{RUN}_admin@test.invalid"
MEMBER = f"zz_tr_{RUN}_member@test.invalid"
VIEWER = f"zz_tr_{RUN}_viewer@test.invalid"
NEWBIE = f"zz_tr_{RUN}_new@test.invalid"
LONER = f"zz_tr_{RUN}_loner@test.invalid"
CSRF = "test-csrf-token"
H = {"X-CSRF-Token": CSRF}


def test_pure_rules():
    assert len(tp.KEYS) == len(set(tp.KEYS)) >= 20
    assert set(tp.MSG) == set(tp.KEYS), "every permission has a refusal message"
    # role + grants - denies; deny wins; the owner always has everything
    assert tp.effective({"ai.bid", "ai.summary"}, {"export.csv"}, {"ai.bid"}) == {"ai.summary", "export.csv"}
    assert tp.effective({"ai.bid"}, set(), {"ai.bid"}) == set()
    assert tp.effective(set(), set(), set(tp.KEYS), is_owner=True) == set(tp.KEYS)
    assert tp.effective({"made.up"}) == set(), "unknown keys are ignored"
    # nobody gives what they don't have
    assert tp.check_grant({"ai.bid"}, {"ai.bid"}) is None
    assert "buy credits" in tp.check_grant({"ai.bid"}, {"ai.bid", "billing.buy"}).lower()
    assert tp.check_grant(set(), set(tp.KEYS), actor_is_owner=True) is None
    # the old role a role behaves like (TEAM_ROLES off)
    assert tp.legacy_role(set(), "viewer") == "viewer"
    assert tp.legacy_role({"team.members", "pipeline.share"}) == "admin"
    assert tp.legacy_role({"pipeline.update"}) == "member"
    assert tp.legacy_role({"ai.bid"}) == "viewer"
    # today's powers: member and viewer keep every own-account action; only the team pages differ
    sysr = {k: p for k, _n, _d, p in tp.SYSTEM_ROLES}
    assert sysr["owner"] == sysr["admin"] == set(tp.KEYS)
    assert tp.OWN_WORK <= sysr["member"] and tp.OWN_WORK <= sysr["viewer"]
    assert "pipeline.share" in sysr["member"] and "pipeline.share" not in sysr["viewer"]
    assert not (tp.TEAM_ADMIN & sysr["member"]), "a member could not manage people before"
    assert "pipeline.remove_any" not in sysr["member"]
    # routes -> permissions
    assert tp.perm_for("POST", "/api/proposal") == "ai.bid"
    assert tp.perm_for("POST", "/api/summary") == "ai.summary"
    assert tp.perm_for("POST", "/api/analyses/12/clarifications") == "ai.clarifications"
    assert tp.perm_for("GET", "/api/analyses/12/clarifications") is None
    assert tp.perm_for("POST", "/api/download-proposal-pdf") == "ai.export"
    assert tp.perm_for("GET", "/api/buyers/search") == "intel.buyers"
    assert tp.perm_for("GET", "/api/suppliers/status") is None, "status lights are never refused"
    assert tp.perm_for("POST", "/api/billing/checkout") == "billing.buy"
    assert tp.perm_for("GET", "/api/billing/history") is None
    assert tp.perm_for("GET", "/api/export/pipeline.csv") == "export.csv"
    assert tp.perm_for("GET", "/api/integrations") is None and tp.perm_for("POST", "/api/integrations/webhook") == "integrations.manage"
    assert tp.perm_for("GET", "/api/team") is None and tp.perm_for("GET", "/api/company-profiles") is None
    assert tp.summary_line("Bid Writer", {"export.csv", "billing.buy"}, {"ai.bid"}) == "Bid Writer + 2 extra − 1 removed"
    assert "(Viewer)" in tp.refusal("ai.bid", "Viewer") and "generate bid responses" in tp.refusal("ai.bid")


def test_every_rule_points_at_a_real_route():
    """A permission that guards nothing would be a false promise on the Permissions tab."""
    import re
    src = "\n".join(p.read_text(encoding="utf-8") for p in [ROOT / "server.py", *sorted((ROOT / "tender_app/blueprints").glob("*.py"))])
    routes = set(re.findall(r'\.(?:get|post|put|patch|delete|route)\(\s*"(/api/[^"]+)"', src))
    sample = {re.sub(r"<[^>]+>", "1", r) for r in routes}
    for _m, rx, key in tp.PATH_RULES:
        assert any(rx.match(r) for r in sample), f"{key}: {rx.pattern} matches no route"
    team = (ROOT / "tender_app/blueprints/team_bp.py").read_text(encoding="utf-8")
    covered = {k for _m, _r, k in tp.PATH_RULES}
    for key in tp.KEYS:
        assert key in covered or f'"{key}"' in team, f"{key} is not checked anywhere"


def _client(app, user):
    c = app.test_client()
    with c.session_transaction() as s:
        s.update(logged_in=True, username=user, email=user, last_activity=time.time(), csrf_token=CSRF)
    return c


def run_api():
    from server import create_app
    from tender_app.db import get_db_connection
    app = create_app()
    conn = get_db_connection()
    with conn.cursor() as cur:
        for u in (OWNER, ADMIN, MEMBER, VIEWER, NEWBIE, LONER):
            cur.execute("INSERT INTO users (username, password_hash) VALUES (%s, 'x') ON CONFLICT DO NOTHING", (u,))
    conn.commit()
    o, a, m, v, n, lone = (_client(app, u) for u in (OWNER, ADMIN, MEMBER, VIEWER, NEWBIE, LONER))
    team_id = None
    try:
        # someone not in a team keeps everything
        p = lone.get("/api/me/permissions").get_json()
        assert p["enabled"] and not p["in_team"] and set(p["perms"]) == set(tp.KEYS), p

        # an old-style team (made before roles) is moved over with nobody's access changing
        with conn.cursor() as cur:
            cur.execute("INSERT INTO teams (name, owner) VALUES (%s, %s) RETURNING id", (f"Old team {RUN}", OWNER))
            team_id = cur.fetchone()[0]
            for u, r in ((OWNER, "owner"), (ADMIN, "admin"), (MEMBER, "member"), (VIEWER, "viewer")):
                cur.execute("INSERT INTO team_members (username, team_id, role) VALUES (%s, %s, %s)", (u, team_id, r))
        conn.commit()
        expect = {k: p for k, _n, _d, p in tp.SYSTEM_ROLES}
        for c, key in ((o, "owner"), (a, "admin"), (m, "member"), (v, "viewer")):
            p = c.get("/api/me/permissions").get_json()
            assert p["in_team"] and set(p["perms"]) == expect[key], (key, p)
        roles = o.get("/api/team/roles").get_json()
        names = [r["name"] for r in roles["roles"]]
        assert names[:4] == ["Owner", "Admin", "Member", "Viewer"], names
        assert roles["roles"][0]["locked"] and roles["roles"][2]["people"] == 1
        rid = {r["system_key"] or r["name"]: r["id"] for r in roles["roles"]}

        # team pages: a viewer is refused with a plain reason, a member is not
        r = v.post("/api/team/tasks", json={"title": "x"}, headers=H)
        assert r.status_code == 403 and "Viewer" in r.get_json()["error"] and r.get_json()["permission"] == "tasks.manage", r.get_json()
        assert m.post("/api/team/tasks", json={"title": "Draft method statement"}, headers=H).status_code == 200
        assert m.post("/api/team/roles", json={"name": "X"}, headers=H).status_code == 403, "a member can't make roles"

        # a new role, given only what the admin has; people moved into it
        r = a.post("/api/team/roles", json={"name": "Bid Writer", "permissions": ["pipeline.view", "pipeline.comment", "ai.bid", "ai.summary"]}, headers=H)
        assert r.status_code == 200, r.get_json()
        writer = r.get_json()["id"]
        assert a.post("/api/team/roles", json={"name": "bid writer"}, headers=H).status_code == 409
        r = a.patch(f"/api/team/members/{MEMBER}", json={"role_id": writer}, headers=H)
        assert r.status_code == 200, r.get_json()
        p = m.get("/api/me/permissions").get_json()
        assert p["role"] == "Bid Writer" and set(p["perms"]) == {"pipeline.view", "pipeline.comment", "ai.bid", "ai.summary"}, p
        assert m.post("/api/team/tasks", json={"title": "y"}, headers=H).status_code == 403

        # own-account actions are refused by the role (before any credits are spent)
        time.sleep(tp_ttl())
        r = m.get("/api/buyers/search?q=x")
        assert r.status_code == 403 and r.get_json()["permission"] == "intel.buyers", r.status_code
        assert m.post("/api/billing/checkout", json={}, headers=H).status_code == 403
        assert m.get("/api/export/pipeline.csv").status_code == 403
        assert m.get("/api/suppliers/status").status_code != 403, "status reads are never refused"
        assert lone.get("/api/export/pipeline.csv").status_code == 200, "no team: no change"

        # per person: a deny wins over the role, a grant adds; the person's own changes show as a summary
        r = a.put(f"/api/team/members/{MEMBER}/permissions", json={"grants": ["export.csv"], "denies": ["ai.bid"]}, headers=H)
        assert r.status_code == 200 and r.get_json()["summary"] == "Bid Writer + 1 extra − 1 removed", r.get_json()
        time.sleep(tp_ttl())
        assert m.get("/api/export/pipeline.csv").status_code == 200
        assert m.post("/api/proposal", json={}, headers=H).status_code == 403
        d = a.get(f"/api/team/members/{MEMBER}/permissions").get_json()
        assert d["grants"] == ["export.csv"] and d["denies"] == ["ai.bid"] and "ai.bid" not in d["effective"]
        members = o.get("/api/team").get_json()["members"]
        assert [x for x in members if x["username"] == MEMBER][0]["custom"], members

        # safety rules
        assert a.put(f"/api/team/members/{ADMIN}/permissions", json={"grants": []}, headers=H).status_code == 403, "not your own"
        assert a.patch(f"/api/team/members/{ADMIN}", json={"role_id": rid["viewer"]}, headers=H).status_code == 403, "not your own role"
        assert a.patch(f"/api/team/members/{OWNER}", json={"role_id": rid["viewer"]}, headers=H).status_code == 403, "not the owner"
        assert a.patch(f"/api/team/members/{VIEWER}", json={"role_id": rid["owner"]}, headers=H).status_code == 403, "one owner"
        assert a.patch(f"/api/team/roles/{rid['owner']}", json={"permissions": []}, headers=H).status_code == 403, "Owner locked"
        assert a.patch(f"/api/team/roles/{rid['admin']}", json={"permissions": ["pipeline.view"]}, headers=H).status_code == 403, "own role"
        assert a.delete(f"/api/team/roles/{rid['viewer']}", headers=H).status_code == 403, "built-in roles are hidden, not deleted"
        # the admin loses "remove anyone's tenders", then can't hand it to anyone
        assert o.put(f"/api/team/members/{ADMIN}/permissions", json={"denies": ["pipeline.remove_any"]}, headers=H).status_code == 200
        r = a.put(f"/api/team/members/{VIEWER}/permissions", json={"grants": ["pipeline.remove_any"]}, headers=H)
        assert r.status_code == 403 and "don't have yourself" in r.get_json()["error"], r.get_json()
        assert a.post("/api/team/roles", json={"name": "Cleaner", "permissions": ["pipeline.remove_any"]}, headers=H).status_code == 403
        r = a.put(f"/api/team/members/{VIEWER}/permissions", json={"grants": ["billing.buy"]}, headers=H)
        assert r.status_code == 200 and r.get_json()["summary"] == "Viewer", "granting what the role gives is no change"

        # editing a role changes what its people may do; the old role column follows (TEAM_ROLES off stays sensible)
        r = o.patch(f"/api/team/roles/{writer}", json={"permissions": ["pipeline.view", "pipeline.share", "ai.bid"], "name": "Writer"}, headers=H)
        assert r.status_code == 200, r.get_json()
        with conn.cursor() as cur:
            cur.execute("SELECT role FROM team_members WHERE username = %s", (MEMBER,))
            assert cur.fetchone()[0] == "member"

        # deleting a role with people asks where they go
        assert o.delete(f"/api/team/roles/{writer}", headers=H).status_code == 409
        assert o.delete(f"/api/team/roles/{writer}", json={"move_to": rid["viewer"]}, headers=H).status_code == 200
        assert m.get("/api/me/permissions").get_json()["role"] == "Viewer"

        # invites: only the invited email can accept, once; an expired or cancelled one can't be used
        r = a.post("/api/team/invites", json={"email": NEWBIE, "role_id": rid["member"]}, headers=H)
        assert r.status_code == 200 and r.get_json()["emailed"], r.get_json()
        inv = r.get_json()["id"]
        assert [i for i in a.get("/api/team/invites").get_json()["invites"] if i["id"] == inv]
        assert lone.post(f"/api/team/invites/{inv}/accept", headers=H).status_code == 404, "another account can't use it"
        mine = n.get("/api/team").get_json()
        assert mine["team"] is None and mine["invites"][0]["id"] == inv, mine
        assert n.post(f"/api/team/invites/{inv}/accept", headers=H).status_code == 200
        assert n.get("/api/me/permissions").get_json()["role"] == "Member"
        assert n.post(f"/api/team/invites/{inv}/accept", headers=H).status_code == 404, "one use"
        r = a.post("/api/team/invites", json={"email": f"zz_tr_{RUN}_later@test.invalid"}, headers=H)
        assert a.delete(f"/api/team/invites/{r.get_json()['id']}", headers=H).status_code == 200
        assert a.post("/api/team/invites", json={"email": MEMBER}, headers=H).status_code == 409
        assert a.post("/api/team/invites", json={"email": "nope"}, headers=H).status_code == 400

        # the activity log records who changed what; a viewer can't read it
        acts = o.get("/api/team/activity").get_json()["activity"]
        kinds = {x["action"] for x in acts}
        assert {"role.created", "member.role", "member.permissions", "role.changed", "role.deleted", "invite.sent",
                "invite.accepted", "invite.cancelled"} <= kinds, kinds
        assert any(x["action"] == "member.role" and x["target"] == MEMBER and "Bid Writer" in x["detail"] for x in acts)
        assert v.get("/api/team/activity").status_code == 403

        # a new team gets the starter roles too
        r = lone.post("/api/team", json={"name": f"New team {RUN}"}, headers=H)
        assert r.status_code == 200
        names = [x["name"] for x in lone.get("/api/team/roles").get_json()["roles"]]
        assert {"Owner", "Admin", "Member", "Viewer", "Bid Manager", "Bid Writer", "Finance"} <= set(names), names
        assert lone.delete("/api/team", headers=H).status_code == 200
        print("test_team_roles API: ok")
    finally:
        with conn.cursor() as cur:
            cur.execute("DELETE FROM teams WHERE owner LIKE %s", (f"zz_tr_{RUN}_%",))
            cur.execute("DELETE FROM team_invites WHERE email LIKE %s", (f"zz_tr_{RUN}_%",))
            cur.execute("DELETE FROM users WHERE username LIKE %s", (f"zz_tr_{RUN}_%",))
        conn.commit()
        conn.close()


def tp_ttl():
    """The permission checks keep each person's permissions for a few seconds; changes made here clear that cache."""
    return 0.0


def main():
    test_pure_rules()
    test_every_rule_points_at_a_real_route()
    print("test_team_roles pure: ok")
    try:
        import psycopg2  # noqa: F401
        from tender_app.db import get_db_connection
        get_db_connection().close()
    except Exception as e:
        print("SKIP API part (no database):", e)
        return
    run_api()


if __name__ == "__main__":
    main()
