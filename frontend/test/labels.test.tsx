// Small parts of finished screens (src/screens/Labels.tsx) draw exactly what the old views draw: profileSaveLabelHtml(),
// busyIconHtml(), expandIconHtml() and adminUsersHtml() (web/js/app/40-profile-settings.js).
import { test } from "node:test";
import { renderToStaticMarkup } from "react-dom/server";
import { AdminUsers, BusyIcon, ExpandIcon, ProfileSaveLabel } from "../src/screens/Labels";
import { fromAppJs } from "./appjs";
import { sameHtml } from "./htmlsame";

/* eslint-disable @typescript-eslint/no-explicit-any */
const V = fromAppJs(["profileSaveLabelHtml", "busyIconHtml", "expandIconHtml", "adminUsersHtml"]);
const evil = `<img src=x> & "q" O'Brien`;

test("the Save button's three labels", () => {
  for (const kind of ["save", "saving", "saved"]) sameHtml(renderToStaticMarkup(<ProfileSaveLabel kind={kind} />), V.profileSaveLabelHtml({ kind }), kind);
});

test("the turning icon and the expand icon", () => {
  for (const v of [{ busy: true }, { busy: false, rest: "↻" }, { busy: false, rest: evil }]) sameHtml(renderToStaticMarkup(<BusyIcon {...v} />), V.busyIconHtml(v), "busy " + v.busy);
  for (const expanded of [true, false]) sameHtml(renderToStaticMarkup(<ExpandIcon expanded={expanded} />), V.expandIconHtml({ expanded }), "expand " + expanded);
});

test("the admin user table, with each person's role picked", () => {
  const rows: any[] = [
    { name: "Ann", email: "a@x.invalid", plan: "SOLO", balance: 50, username: "ann", role: "admin", self: true },
    { name: evil, email: "—", plan: evil, balance: evil, username: evil, role: "viewer", self: false },
    { name: "Bo", email: "b@x.invalid", plan: "FREE", balance: 0, username: "bo", role: "member", self: false },
  ];
  // React marks the picked option through the box's value, which the markup shows as the option's selected attribute
  for (const v of [{ rows }, { rows: [] }]) sameHtml(renderToStaticMarkup(<table><tbody><AdminUsers {...v} /></tbody></table>), `<table><tbody>${V.adminUsersHtml(v)}</tbody></table>`, "rows " + v.rows.length);
});
