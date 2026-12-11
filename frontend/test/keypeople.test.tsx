// Key people (src/screens/KeyPeople.tsx) draws exactly what bodyHtml() in web/key-people.js draws.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { renderToStaticMarkup } from "react-dom/server";
import { KeyPeople } from "../src/screens/KeyPeople";
import { sameHtml } from "./htmlsame";

/* eslint-disable @typescript-eslint/no-explicit-any */
const here = path.dirname(fileURLToPath(import.meta.url));
const require = createRequire(import.meta.url);
const KP: any = require(path.join(here, "..", "..", "web", "key-people.js"));

const now = Date.parse("2026-12-10T12:00:00Z");
const evil = `<img src=x onerror=alert(1)> & "q"`;
const people: any[] = [
  { id: 1, name: "Sam Hughes", role: "Technical Manager", years_experience: 12, has_cv: true, cv_filename: "sam.pdf",
    qualifications: [{ name: "18th Edition", number: "A1", expires: "2027-12-01" }, { name: "CSCS Gold", expires: "2026-12-20" },
      { name: "Old card", expires: "2025-01-01" }, { name: "No expiry" }, { name: "Given status", status: "valid", expires: "bad" }] },
  { id: 2, name: "Ana", role: "", years_experience: 0, qualifications: [] },
  { id: 3, name: evil, role: evil, years_experience: null, has_cv: true, cv_filename: evil, summary: evil, qualifications: [{ name: evil, number: evil, expires: "2027-01-01" }] },
];
const states: any[] = [
  { pid: "", people: [] },
  { pid: "7", people: [] },
  { pid: "7", people },
  { pid: "7", people, editing: { qualifications: [] }, msg: "" },
  { pid: "7", people: [], editing: { qualifications: [] }, msg: "Enter the person's name." },
  { pid: "7", people, editing: structuredClone(people[0]), msg: "Read from the CV: check the details below, then Save changes." },
  { pid: "7", people, editing: { ...structuredClone(people[2]) }, msg: "Could not save. Try again." },
  { pid: "7", people, editing: { ...people[1], years_experience: "" }, msg: "The CV was saved, but its text could not be read." },
  { pid: "7", people, editing: { id: 99 }, msg: "" },
  { pid: "7", people, editing: null, msg: "Upload over 5 MB" },
];

test("every state is drawn exactly as key-people.js draws it", () => {
  for (const [i, st0] of states.entries()) {
    const st = { ...st0, now };
    sameHtml(renderToStaticMarkup(<KeyPeople {...st} />), KP.bodyHtml(st), `state ${i}`, { space: true });
  }
});

test("expiry status reads the same", () => {
  const M: any = KP;
  for (const d of ["2025-01-01", "2026-12-10", "2027-01-30", "2027-06-01", "", "x"]) {
    const a = renderToStaticMarkup(<KeyPeople pid="1" now={now} people={[{ id: 1, qualifications: [{ name: "q", expires: d }] }]} />);
    const st = M.statusOf(d, now);
    assert.ok(st ? a.includes("kp-q--" + st) : !a.includes("kp-q--"), d);
  }
});

test("nothing from the server is drawn as markup", () => {
  const html = renderToStaticMarkup(<KeyPeople pid="7" now={now} people={people} editing={people[2]} msg={evil} />);
  assert.ok(!html.includes("<img"));
});
