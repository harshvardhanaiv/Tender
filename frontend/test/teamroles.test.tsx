// Team roles tabs (src/screens/TeamRoles.tsx) draw exactly what the pure views in web/team-roles.js draw.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { renderToStaticMarkup } from "react-dom/server";
import { TeamActivity, TeamForm, TeamInviteBar, TeamRoleMembers, TeamRoles } from "../src/screens/TeamRoles";
import { sameHtml } from "./htmlsame";

/* eslint-disable @typescript-eslint/no-explicit-any */
const here = path.dirname(fileURLToPath(import.meta.url));
const require = createRequire(import.meta.url);
const repo = path.join(here, "..", "..");
const g: any = globalThis;
g.window = g;
g.TFTeam = { esc: (s: any) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" } as any)[c]) };
if (!g.document) g.document = { readyState: "loading", addEventListener() { /* no page */ } };
const TR: any = require(path.join(repo, "web", "team-roles.js"));
const evil = `<img src=x onerror=alert(1)> & "q" O'Brien`;
const same = (a: any, b: string, l: string) => sameHtml(renderToStaticMarkup(a), b, l, { space: true });

const catalogue = [
  { key: "search.run", label: "Run searches", group: "Search" }, { key: "bid.run", label: "Write bids", group: "Bids", credits: true },
  { key: "bid.export", label: "Export bids", group: "Bids" }, { key: "team.roles", label: evil, group: evil },
];
const groups = ["Search", "Bids", evil];
const roles = [
  { id: 1, name: "Owner", locked: true, system_key: "owner", permissions: [], people: 1 },
  { id: 2, name: "Admin", system_key: "admin", description: "Runs the team", permissions: ["search.run", "bid.run", "bid.export", "team.roles"], people: 2 },
  { id: 3, name: "Member", system_key: "member", permissions: ["search.run"], people: 1 },
  { id: 4, name: evil, description: evil, hidden: true, permissions: ["bid.run"], people: 0 },
  { id: 5, name: "Bid writer", permissions: [], people: 0 },
];
const members = [
  { username: "ann.lee@x.com", role_id: 1, role_name: "Owner", system_key: "owner", credits_month: 12 },
  { username: "bob@x.com", role_id: 2, role_name: "Admin", system_key: "admin", custom: true },
  { username: "cy@x.com", role_id: 3, role_name: "Member", system_key: "member", credits_month: 3 },
  { username: evil, role_id: 4, role_name: evil },
];

test("roles tab in every combination", () => {
  let n = 0;
  for (const sel of [1, 2, 3, 4, 5, 99]) for (const tab of ["people", "perms"]) for (const canRoles of [true, false]) for (const canAssign of [true, false])
    for (const [myRoleId, isOwner] of [[2, false], [3, false], [1, true]] as [number, boolean][]) for (const me of ["bob@x.com", "zz"]) {
      const role = roles.filter((r) => r.id === sel)[0];
      for (const draft of role ? [role.locked ? catalogue.map((c) => c.key) : role.permissions, ["bid.export"]] : [[]]) {
        const v = { roles, sel, tab, canRoles, canAssign, members, me, myRoleId, isOwner, catalogue, groups, perms: ["search.run", "bid.run"], draft };
        same(<TeamRoles {...v} />, TR.rolesHtml(v), `roles ${n++}`);
      }
    }
  const empty = { roles: [], sel: null, tab: "people", members: [], catalogue, groups, perms: [], draft: [] };
  same(<TeamRoles {...empty} />, TR.rolesHtml(empty), "no roles");
});

test("members tab with roles", () => {
  const invites = [{ id: 7, email: "new@x.com", role: "Member", expires_at: "2026-12-20T10:00:00Z" }, { id: 8, email: evil, role: evil, expired: true }];
  for (const canAdd of [true, false]) for (const canAssign of [true, false]) for (const isOwner of [true, false]) for (const me of ["ann.lee@x.com", "cy@x.com", "zz"])
    for (const inv of [invites, []]) for (const rs of [roles, roles.filter((r) => r.system_key !== "member")]) {
      const v = { members, me, roles: rs, invites: inv, canAdd, canAssign, roleName: me === "zz" ? "" : evil, isOwner };
      same(<TeamRoleMembers {...v} />, TR.membersRolesHtml(v), `members ${canAdd} ${canAssign} ${isOwner} ${me}`);
    }
});

test("activity log", () => {
  const activity = [
    { at: "2026-12-10T09:30:12Z", actor: "ann", action: "member.role", target: "bob", detail: "Member → Admin" },
    { at: "2026-12-10T10:00:00Z", actor: "cy", action: "invite.accepted", target: "cy" },
    { at: null, actor: evil, action: evil, target: evil, detail: evil },
  ];
  for (const actUser of ["", "bob@x.com", evil, "gone@x.com"]) for (const a of [activity, []]) {
    const v = { members, actUser, activity: a };
    same(<TeamActivity {...(v as any)} />, TR.activityHtml(v), `activity ${actUser}`);
  }
});

test("nothing from the server is drawn as markup", () => {
  const v: any = { roles, sel: 4, tab: "perms", canRoles: true, canAssign: true, members, me: "bob@x.com", myRoleId: 2, catalogue, groups, perms: [], draft: [] };
  const html = renderToStaticMarkup(<TeamRoles {...v} />) + renderToStaticMarkup(<TeamRoleMembers members={members} roles={roles} invites={[]} canAdd canAssign />);
  assert.ok(!html.includes("<img"));
});

test("the invitation bar and the small form dialogs", () => {
  same(<TeamInviteBar />, TR.inviteBarHtml(), "invite bar");
  const roles = [{ id: 1, name: "Owner", locked: true }, { id: 2, name: evil }, { id: 3, name: "Hidden", hidden: true }, { id: 4, name: "Bid Writer" }];
  const forms: any[] = [
    { title: "New role", okLabel: "Create role", fields: [{ t: "input", label: "Name", key: "n", max: 60, placeholder: "e.g. Bid Writer" }, { t: "input", label: "What is it for? (optional)", key: "d", max: 300 },
      { t: "select", label: "Start from", key: "c", options: [{ value: "", text: "No permissions" }].concat(roles.map((r) => ({ value: String(r.id), text: r.name + "'s permissions" }))) }] },
    { title: evil, okLabel: "Save", fields: [{ t: "input", label: "Name", key: "n", max: 60, value: evil }, { t: "input", label: "What is it for?", key: "d", max: 300, value: "" }] },
    { title: "Delete " + evil + "?", okLabel: "Move them and delete", fields: [{ t: "p", text: "2 people have this role. Choose the role they move to." },
      { t: "select", label: "", key: "m", options: TR.roleOptionList(roles, 3).map((o: any) => ({ ...o })) }] },
    { title: "Delete?", okLabel: evil, fields: [{ t: "select", label: "", key: "m", options: [] }] },
  ];
  const item = (o: any) => ({ key: "k", label: "Read", credits: false, has: "Role: yes", editable: true, st: "role", fromRole: true, canAllow: true, allowed: true, ...o });
  forms.push({ title: evil + "'s permissions", okLabel: "Save", boxClass: "tr-dlg", fields: [{ t: "perms", sum: evil, groups: [
    { name: evil, items: [item({}), item({ key: "a", st: "deny", credits: true }), item({ key: "b", fromRole: false, st: "grant", has: "Role: no" }), item({ key: evil, fromRole: false, canAllow: false, st: "role" })] },
    { name: "Viewer", items: [item({ editable: false, allowed: false }), item({ key: "z", editable: false, has: "Owner: yes" })] }] }] });
  for (const v of forms) same(<TeamForm {...v} />, TR.formHtml(v), "form " + v.title);
  assert.deepEqual(TR.roleOptionList(roles, 3).map((o: any) => o.value + (o.selected ? "*" : "")), ["2", "3*", "4"]);
  assert.deepEqual(TR.roleOptionList(roles, null).map((o: any) => o.value), ["2", "4"]);
});
