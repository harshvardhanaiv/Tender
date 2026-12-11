// Company profiles list (src/screens/CompanyProfiles.tsx) draws exactly what cpProfilesListHtml() draws.
import { test } from "node:test";
import assert from "node:assert/strict";
import { renderToStaticMarkup } from "react-dom/server";
import { CompanyLookupResults, CompanyProfiles } from "../src/screens/CompanyProfiles";
import { fromAppJs } from "./appjs";
import { sameHtml } from "./htmlsame";

/* eslint-disable @typescript-eslint/no-explicit-any */
const CP = fromAppJs(["cpProfilesListHtml", "_cpInitials", "_cpAvatarGradient", "companyNameKey"],
  `const _CP_AVATAR_GRADIENTS = ["linear-gradient(135deg,#534AB7 0%,#7c72d8 100%)","linear-gradient(135deg,#0ea5e9 0%,#38bdf8 100%)","linear-gradient(135deg,#16a34a 0%,#4ade80 100%)","linear-gradient(135deg,#d97706 0%,#fbbf24 100%)","linear-gradient(135deg,#dc2626 0%,#f87171 100%)","linear-gradient(135deg,#7c3aed 0%,#a78bfa 100%)","linear-gradient(135deg,#0891b2 0%,#22d3ee 100%)"];`);
const evil = `<img src=x onerror=alert(1)> & "q"`;
const profiles: any[] = [
  { id: 1, name: "Acme Ltd", is_default: true, org_name: "Acme Group", business_type: "Construction", document_count: 4, answer_count: 12 },
  { id: 2, name: "Acme Limited", profile_text: "We build roads and bridges across the north of England, with a focus on safe and quiet work near homes.", document_count: 0 },
  { id: 3, name: "Solo", company_type: "Charity" },
  { id: 4, name: "", organization_name: "Org only" },
  { id: 5, name: evil, org_name: evil, business_type: evil, profile_text: evil, document_count: 1, answer_count: 0 },
  { id: 6, name: "  Spaced   name  here " },
];

test("the profiles list is drawn exactly as 35-company-profile-modal.js draws it", () => {
  for (const list of [profiles, [], profiles.slice(0, 1), profiles.slice(1)]) {
    sameHtml(renderToStaticMarkup(<CompanyProfiles profiles={list} />), CP.cpProfilesListHtml({ profiles: list }), `${list.length} profiles`, { space: true });
  }
});

test("nothing from the server is drawn as markup", () => {
  assert.ok(!renderToStaticMarkup(<CompanyProfiles profiles={profiles} />).includes("<img"));
});

const FORM = fromAppJs(["cpChResultsHtml"]);

test("the company search results in step 1 are drawn exactly as 35-company-profile-modal.js draws them", () => {
  const companies: any[] = [
    { title: "ACME LTD", company_number: "01234567", status_text: "Active" },
    { title: "O'Brien & Sons Limited", company_number: "NI000123" },
    { title: evil, company_number: evil, status_text: evil, extra: { nested: "x" } },
    {},
  ];
  for (const list of [companies, companies.slice(0, 1), []]) {
    const v = { companies: list };
    sameHtml(renderToStaticMarkup(<CompanyLookupResults {...v} />), FORM.cpChResultsHtml(v), `${list.length} companies`, { space: true });
  }
  const html = renderToStaticMarkup(<CompanyLookupResults companies={companies} />);
  assert.ok(!html.includes("<img"));
});
