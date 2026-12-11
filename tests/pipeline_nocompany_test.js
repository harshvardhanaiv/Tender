// 10 Dec: the Pipeline "no company" bar lists each tender with its own company menu and a tick box, so a user with
// several companies can set each tender to the one it is for, and cards with no company are outlined on the board.
// Run: node tests/pipeline_nocompany_test.js
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const app = require("../frontend/joined-files.cjs").readJoined("app.js").replace(/\r\n/g, "\n");
const fn = (name) => {
  const start = app.indexOf(`function ${name}(`);
  assert.ok(start >= 0, `${name} not found`);
  return app.slice(start, app.indexOf("\n}\n", start) + 3);
};
const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const build = (state) => new Function("state", "esc",
  ["pipelineCompanyNames", "pipelineCompanyOptions", "pipelineCompanyOptionsView", "pipelineNoCompanyItems", "pipelineNoCompanyModel", "pipelineNoCompanyView", "pipelineNoCompanyBarHtml"].map(fn).join("\n") + "; return pipelineNoCompanyBarHtml;")(state, esc);

const profiles = [{ id: 1, name: "AIVHUB LTD" }, { id: 2, name: "TVD Driveways Ltd" }];
const state = {
  companyProfiles: profiles,
  pipeline: {
    a: { tender_key: "a", title: "Roof works", contracting_authority: "Kent CC", company: "" },
    b: { tender_key: "b", title: "Driveway <repairs>", company: "  " },
    c: { tender_key: "c", title: "Set already", company: "AIVHUB LTD" },
  },
};
const html = build(state)();
assert.match(html, /<strong>2<\/strong> tracked tenders have no company set/);
assert.equal((html.match(/data-nocompany-tick/g) || []).length, 2, "one tick box per tender without a company");
assert.equal((html.match(/data-nocompany-one=/g) || []).length, 2, "one company menu per tender");
assert.ok(html.includes('data-nocompany-one="a"') && html.includes('data-nocompany-one="b"'));
assert.ok(!html.includes('data-nocompany-one="c"'), "a tender with a company is not listed");
assert.ok(html.includes("Driveway &lt;repairs&gt;"), "titles are escaped");
assert.ok(html.includes("Kent CC"), "the buyer helps tell tenders apart");
assert.match(html, /Apply to ticked/);
assert.ok(html.includes("data-nocompany-all"), "a select-all box when there are several");
assert.ok(!/Set all of them to/.test(html), "no longer sets every tender to the same company without a choice");

// one tender: no select-all box
const one = build({ companyProfiles: profiles, pipeline: { a: state.pipeline.a } })();
assert.match(one, /<strong>1<\/strong> tracked tender has no company set/);
assert.ok(!one.includes("data-nocompany-all"));

// nothing to show without companies or without such tenders
assert.equal(build({ companyProfiles: [], pipeline: state.pipeline })(), "");
assert.equal(build({ companyProfiles: profiles, pipeline: { c: state.pipeline.c } })(), "");

// the bulk Apply uses only the ticked tenders, and the board marks cards with no company
const wire = fn("wirePipelineNoCompanyBar");
assert.ok(wire.includes("pipelineNoCompanyTicked(bar)") && wire.includes("setPipelineCompany(keys, pick)"));
assert.ok(wire.includes("setPipelineCompany([t.dataset.nocompanyOne], t.value)"), "each tender's own menu saves it alone");
assert.ok(app.includes('" dash-card--nocompany"'), "cards without a company are highlighted");
console.log("pipeline_nocompany_test: ok");
