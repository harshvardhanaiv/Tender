// Run: node tests/team_supplier_polish_dec23_test.js
// Live test 23 Dec, Team › Suppliers: three small fixes.
//   1. Notes, ratings and documents show a member's own name (from /api/team "names"), not their login email.
//   2. Pressing a button on a supplier's card clears the "Saved" / error lines already shown, in every part of the card.
//   3. The delete-supplier box says everything that goes with the supplier (the database cascades all of it).
"use strict";
const assert = require("assert");
const fs = require("fs");
const path = require("path");

const ROOT = path.join(__dirname, "..");
const read = (...p) => fs.readFileSync(path.join(ROOT, ...p), "utf8");
let n = 0;
function t(name, fn) { fn(); n++; console.log("ok -", name); }

const team = read("web", "team.js");
const sup = read("web", "team-suppliers.js");
const extras = read("web", "team-supplier-extras.js");
const docs = read("web", "team-supplier-docs.js");
const bp = read("tender_app", "blueprints", "team_bp.py");

t("TFTeam.who gives the member's name, else the login", () => {
  const m = team.match(/who: (function \(username\) \{[^\n]*\})/);
  assert.ok(m, "TFTeam.who exists");
  const make = (data) => new Function("T", "return " + m[1])({ data });
  const who = make({ names: { "jane@example.com": "Jane Smith" } });
  assert.strictEqual(who("jane@example.com"), "Jane Smith");
  assert.strictEqual(who("bob@example.com"), "bob@example.com", "no name set: the login");
  assert.strictEqual(who(""), "");
  assert.strictEqual(who(null), "");
  assert.strictEqual(make(null)("bob@example.com"), "bob@example.com", "before /api/team has loaded");
  assert.strictEqual(make({})("bob@example.com"), "bob@example.com", "an older server without names");
});

t("every author line goes through who()", () => {
  for (const [file, src] of [["team-suppliers.js", sup], ["team-supplier-extras.js", extras], ["team-supplier-docs.js", docs]]) {
    assert.ok(/function who\(u\) \{ return root\.TFTeam && root\.TFTeam\.who \? root\.TFTeam\.who\(u\) : \(u \|\| ""\); \}/.test(src), file + " has who()");
  }
  assert.ok(sup.includes("Added by ' + esc(who(s.created_by))"), "supplier card");
  assert.ok(sup.includes('var by = a.by_user ? esc(who(a.by_user)) : "";') && sup.includes('(by ? " · " + by : "")'), "contact history");
  assert.ok(sup.includes('esc(who(a.by_user)) + "\'s")'), "reply read from someone's mailbox");
  assert.ok(extras.includes('esc(who(r.by_user)) + " · "'), "job ratings");
  assert.ok(docs.includes("Added by ' + esc(who(d.created_by))") && docs.includes('", last changed by " + esc(who(d.updated_by))'), "documents");
  for (const src of [sup, extras, docs]) {
    assert.ok(!/esc\((a|r)\.by_user\)/.test(src) && !/esc\((s|d)\.created_by\)/.test(src) && !/esc\(d\.updated_by\)/.test(src), "no raw login left");
  }
});

t("/api/team sends names for the team's members only", () => {
  assert.ok(bp.includes('out["names"] = _member_names(cur, team["id"])'));
  const fn = bp.slice(bp.indexOf("def _member_names"), bp.indexOf('@team_bp.get("/api/team")'));
  assert.ok(fn.includes("JOIN team_members m ON m.username = u.username") && fn.includes("WHERE m.team_id = %s"), "members of this team only");
  assert.ok(fn.includes("COALESCE(TRIM(u.display_name), '') <> ''"), "only people who set a name");
  assert.ok(fn.includes("rollback()") && fn.includes("return {}"), "a failure leaves the names out, not the whole team page");
});

t("a button press on the card clears the old messages everywhere", () => {
  assert.ok(sup.includes('body.addEventListener("click", clearOldMessages, true)'), "capture phase, before the button's own handler");
  const fn = sup.slice(sup.indexOf("function clearOldMessages"), sup.indexOf("function load()"));
  assert.ok(fn.includes('S.view !== "card"') && fn.includes('closest("button")'), "only button presses on a supplier's card");
  assert.ok(fn.includes('S.msg = ""; S.err = "";'));
  assert.ok(fn.includes('"TFTeamSupExtras", "TFTeamSupDocs"') && fn.includes("clearMessages()"), "ratings, reply check and documents too");
  assert.ok(fn.includes(`'.tm-ok[role="status"], .tm-err[role="alert"]'`) && fn.includes("el.remove()"), "lines already on screen go");
  assert.ok(extras.includes('api.clearMessages = function () { Object.keys(R).forEach(function (k) { R[k].msg = ""; R[k].err = ""; }); H.msg = ""; H.err = ""; };'));
  assert.ok(docs.includes('api.clearMessages = function () { Object.keys(D).forEach(function (k) { D[k].msg = ""; D[k].err = ""; }); };'));
});

t("the delete box names everything that goes with the supplier", () => {
  const i = sup.indexOf('ask("Delete " + s.name + "?"');
  const text = sup.slice(i, i + 400);
  for (const w of ["contact", "contact history", "documents", "job ratings", "quotes on your quote requests", "can't be undone"]) {
    assert.ok(text.includes(w), "mentions " + w);
  }
});

console.log(n + " passed");
