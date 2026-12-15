// Team panel (src/screens/Team.tsx) draws exactly what the pure views in web/team.js draw.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { renderToStaticMarkup } from "react-dom/server";
import { TeamAsk, TeamComments, TeamFrame, TeamIntegrations, TeamInvite, TeamMembers, TeamNote, TeamPipeline, TeamStart, TeamTabs, TeamTasks } from "../src/screens/Team";
import { sameHtml } from "./htmlsame";

/* eslint-disable @typescript-eslint/no-explicit-any */
const here = path.dirname(fileURLToPath(import.meta.url));
const require = createRequire(import.meta.url);
const repo = path.join(here, "..", "..");
const g: any = globalThis;
// team-roles.js gives team.js its invitations list (TFTeamRoles.invitesHtml); load it with a TFTeam to lean on
g.TFTeam = { esc: (s: any) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" } as any)[c]) };
const TM: any = require(path.join(repo, "web", "team.js"));
const evil = `<img src=x onerror=alert(1)> & "q"`;
const members = [{ username: "ann.lee@x.com", role: "owner" }, { username: "bob@x.com", role: "admin" }, { username: "cy@x.com", role: "member" },
  { username: "dee@x.com", role: "viewer" }, { username: evil, role: "weird" }];
const items = [
  { tender_key: "fts:1", title: "Roads", contracting_authority: "Leeds", source: "fts", added_by: "ann.lee@x.com", submission_deadline: "12/12/2026", stage: "bidding", assignee: "bob@x.com", comment_count: 2 },
  { tender_key: "cf:2", title: "", contracting_authority: "", added_by: "cy@x.com", stage: "nope", assignee: "nobody" },
  { tender_key: evil, title: evil, contracting_authority: evil, source: evil, added_by: evil, submission_deadline: evil, stage: "won", assignee: evil, comment_count: 0 },
];
const tasks = [{ id: 1, title: "Write Q3", assignee: "bob@x.com", due: "2026-12-12", done: false, tender_key: "fts:1" },
  { id: 2, title: evil, assignee: "", due: "", done: true, tender_key: "zz" }];
const S = (v: any) => ({ ...v });
const same = (a: any, b: string, l: string) => sameHtml(renderToStaticMarkup(a), b, l, { space: true });

test("set-up steps and tabs", () => {
  same(<TeamStart invites={[]} />, TM.noTeamHtml({ invites: [] }), "start");
  for (const added of [[], ["a@x.com", evil]]) same(<TeamInvite added={added} />, TM.inviteStepHtml({ added }), "invite");
  const tabs: [string, string][] = [["pipeline", "Shared pipeline (3)"], ["tasks", "Tasks (1 open)"], ["members", evil]];
  for (const tab of ["pipeline", "members", "x"]) same(<TeamTabs tabs={tabs} tab={tab} />, TM.tabsHtml({ tabs, tab }), "tabs " + tab);
});

test("invitations are drawn as team-roles.js draws them", () => {
  g.window = g; // team-roles.js reads window.TFTeam; its start waits for a page that never loads here
  g.document = { readyState: "loading", addEventListener() { /* no page */ } };
  require(path.join(repo, "web", "team-roles.js"));
  const invites = [{ id: 4, invited_by: "ann", team: "Bid team", role: "Member" }, { id: 5, invited_by: evil, team: evil, role: evil }];
  same(<TeamStart invites={invites} />, TM.noTeamHtml({ invites }), "start with invites");
});

test("shared pipeline in every permission combination", () => {
  let n = 0;
  for (const hidden of [false, true]) for (const canShare of [false, true]) for (const canUpdate of [false, true]) for (const canRemoveAny of [false, true])
    for (const list of [items, []]) for (const me of ["cy@x.com", "zz"]) {
      const v = S({ hidden, items: list, members, me, open: { "fts:1": true, [evil]: true }, canShare, canUpdate, canRemoveAny });
      same(<TeamPipeline {...v} />, TM.pipelineHtml(v), `pipeline ${n++}`);
    }
});

test("comments, tasks and members", () => {
  const comments: any[] = [{ username: "ann", created_at: "2026-12-10T09:30:12Z", body: "Hi\nthere" }, { username: evil, created_at: null, body: evil }];
  for (const c of [comments, []]) for (const canComment of [true, false]) same(<TeamComments comments={c} canComment={canComment} />, TM.commentsHtml({ comments: c, canComment }), "comments");
  for (const canManage of [true, false]) for (const t of [tasks, []]) for (const me of ["bob@x.com", "nobody"]) {
    const v = { tasks: t, items, members, me, canManage };
    same(<TeamTasks {...v} />, TM.tasksHtml(v), "tasks");
  }
  for (const isAdmin of [true, false]) for (const owner of [true, false]) for (const me of ["ann.lee@x.com", "cy@x.com", "zz"]) for (const m of [members, members.slice(0, 1)]) {
    const v = { members: m, me, isAdmin, owner };
    same(<TeamMembers {...v} />, TM.membersHtml(v), `members ${isAdmin} ${owner} ${me}`);
  }
});

test("nothing from the server is drawn as markup", () => {
  const html = renderToStaticMarkup(<TeamPipeline items={items} members={members} open={{}} canShare canUpdate />) + renderToStaticMarkup(<TeamTasks tasks={tasks} items={items} members={members} canManage />);
  assert.ok(!html.includes("<img"));
});

test("the panel frame, the confirm box, the loading / error line and the Integrations page", () => {
  for (const title of ["Team workspace", "Integrations", evil]) for (const page of [true, false]) {
    same(<TeamFrame title={title} sub={page ? evil : ""} page={page} />, TM.frameHtml({ title, sub: page ? evil : "", page }), "frame " + title);
  }
  for (const okLabel of ["", "Delete role", evil]) for (const danger of [false, true]) {
    same(<TeamAsk title={evil} message={evil} okLabel={okLabel} danger={danger} />, TM.askHtml({ title: evil, message: evil, okLabel, danger }), "ask " + okLabel);
  }
  for (const kind of ["loading", "error"]) same(<TeamNote kind={kind} text={evil} />, TM.noteHtml({ kind, text: evil }), "note " + kind);
  let n = 0;
  for (const d of [{}, { calendar_url: "/api/calendar/abc.ics?x=" + encodeURIComponent(evil), webhook: { url: evil } }, { calendar_url: "/c.ics", webhook: null }]) {
    const base = S(TM.integrationsModel(d, "https://app.example"));
    for (const extra of [{}, { menu: true, copied: true, copyNote: "Link copied", msg: { text: evil, bad: true } }, { msg: { text: "Saved.", bad: false } }]) {
      const v = { ...base, ...extra };
      same(<TeamIntegrations v={v} />, TM.integrationsHtml(v), `integrations ${n++}`);
    }
  }
  const v = S(TM.integrationsModel({ calendar_url: "/c.ics" }, "http://app.example"));
  assert.equal(v.webcal, "webcal://app.example/c.ics");
  assert.equal(v.google, "https://calendar.google.com/calendar/r?cid=" + encodeURIComponent("webcal://app.example/c.ics"));
});
