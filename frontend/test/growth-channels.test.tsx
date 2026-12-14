// Growth Studio's Social, Calls and Inbox panes and the services picker lists (src/screens/GrowthChannels.tsx) draw
// exactly what web/growth-channels.js, web/growth-inbox.js and web/growth-services.js draw from the same models.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { renderToStaticMarkup } from "react-dom/server";
import { CallsPane, InboxPane, ServicesCpv, ServicesList, SocialPane } from "../src/screens/GrowthChannels";
import { sameHtml } from "./htmlsame";

/* eslint-disable @typescript-eslint/no-explicit-any */
const here = path.dirname(fileURLToPath(import.meta.url));
const require = createRequire(import.meta.url);
const web = (f: string) => require(path.join(here, "..", "..", "web", f));
const C: any = web("growth-channels.js");
const I: any = web("growth-inbox.js");
const S: any = web("growth-services.js");
// odd and hostile states: the same ones that checked the HTML did not change when the views were split into models
const F: any = require(path.join(here, "..", "..", "frontend", "test", "growth-channels.fixtures.cjs"));

test("the Social tab is drawn exactly as growth-channels.js draws it", () => {
  for (const [i, m] of F.channels.entries()) {
    const v = C.socialView(m);
    sameHtml(renderToStaticMarkup(<SocialPane {...v} />), C.socialPaneHtml(v), `social ${i}`);
  }
});

test("the Calls tab is drawn exactly as growth-channels.js draws it", () => {
  for (const [i, m] of F.channels.entries()) {
    const v = C.callsView(m);
    sameHtml(renderToStaticMarkup(<CallsPane {...v} />), C.callsPaneHtml(v), `calls ${i}`);
  }
});

test("every panel under a post is drawn exactly as before", () => {
  const base = F.channels.find((m: any) => m.social && m.social.posts.length);
  let n = 0;
  for (const panel of ["approve", "edit", "ai", "time"]) {
    for (const status of ["writing", "needs_approval", "approved", "scheduled", "published"]) {
      const m = { ...base, social: { ...base.social, panel, posts: [{ ...base.social.posts[0], status }] } };
      const v = C.socialView(m);
      sameHtml(renderToStaticMarkup(<SocialPane {...v} />), C.socialPaneHtml(v), `${panel} ${status}`);
      n++;
    }
  }
  assert.equal(n, 20);
});

test("the Inbox tab is drawn exactly as growth-inbox.js draws it", () => {
  for (const [i, m] of F.inbox.entries()) {
    const v = I.inboxView(m);
    sameHtml(renderToStaticMarkup(<InboxPane {...v} />), I.inboxPaneHtml(v), `inbox ${i}`);
  }
});

test("the services picker lists are drawn exactly as growth-services.js draws them", () => {
  for (const [i, f] of F.services.entries()) {
    const groups = S.listModel(f.ids, f.items, f.query);
    sameHtml(renderToStaticMarkup(<ServicesList groups={groups} />), S.listHtml(groups), `services ${i}`);
    const rows = S.cpvModel(f.query, f.cpv);
    sameHtml(renderToStaticMarkup(<ServicesCpv rows={rows} />), S.cpvHtml(rows), `cpv ${i}`);
    sameHtml(renderToStaticMarkup(<ServicesCpv rows={rows} searching />), S.cpvHtml(rows, true), `cpv searching ${i}`);
  }
});

test("while the CPV search is running it says so, never \"No CPV description matches\" (live test 14 Dec)", () => {
  const rows = S.cpvModel("solar", []);
  const searching = renderToStaticMarkup(<ServicesCpv rows={rows} searching />);
  assert.match(searching, /Searching the contracts data/);
  assert.doesNotMatch(searching, /No CPV description matches/);
  assert.match(renderToStaticMarkup(<ServicesCpv rows={rows} />), /No CPV description matches/);
  assert.equal(renderToStaticMarkup(<ServicesCpv rows={S.cpvModel("so", [])} searching />), "", "nothing under 3 characters");
});

test("no markup from the data reaches the page", () => {
  const all = [
    ...F.channels.map((m: any) => renderToStaticMarkup(<SocialPane {...C.socialView(m)} />) + renderToStaticMarkup(<CallsPane {...C.callsView(m)} />)),
    ...F.inbox.map((m: any) => renderToStaticMarkup(<InboxPane {...I.inboxView(m)} />)),
    ...F.services.map((f: any) => renderToStaticMarkup(<ServicesList groups={S.listModel(f.ids, f.items, f.query)} />) + renderToStaticMarkup(<ServicesCpv rows={S.cpvModel(f.query, f.cpv)} />)),
  ].join("");
  assert.equal(all.includes("<img src=x"), false);
  assert.equal(all.includes('onerror="'), false);
  assert.equal(all.includes("javascript:"), false, "only https links are drawn");
  assert.equal(all.includes("data:text/html"), false, "only a picture's data URL is drawn");
});

test("typing does not change a form's nonce, so React keeps the box the user is typing in", () => {
  const m = F.channels.find((x: any) => x.social && x.social.form.how === "mine");
  const v1 = C.socialView(m);
  const v2 = C.socialView({ ...m, social: { ...m.social, form: { ...m.social.form, caption: "typed more" } } });
  assert.equal(v1.composer.nonce, v2.composer.nonce);
  assert.equal(v2.composer.caption, "typed more");
  const c1 = C.callsView(m), c2 = C.callsView({ ...m, calls: { ...m.calls, form: { ...m.calls.form, goal: "typed" } } });
  assert.equal(c1.form.nonce, c2.form.nonce);
});
