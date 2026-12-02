"use strict";
/* Run: node tests/planning_headline_test.js
   Planning leads are listed under a short heading, not the whole legal description. */
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const src = fs.readFileSync(path.join(__dirname, "..", "web", "planning.js"), "utf8").replace(/\r\n/g, "\n");
const start = src.indexOf("  function leadHeadline(");
const leadHeadline = eval("(" + src.slice(start, src.indexOf("\n  }\n", start) + 4) + ")");

const long = "Reserved Matters following Outline Application CB/12/03613/OUT (Outline planning permission with the details of access, appearance, landscaping, layout and scale reserved for later determination.) for 120 dwellings";
assert.equal(leadHeadline(long), "Reserved matters: 120 dwellings");
assert.equal(leadHeadline("Full planning application for the erection of 40 homes"), "Erection of 40 homes");
assert.equal(leadHeadline("Demolition of garage"), "Demolition of garage");
assert.equal(leadHeadline("Reserved matters of Phase 2"), "Reserved matters: Phase 2");
assert.equal(leadHeadline("Reserved matters following Application CB/23/01719/VOC for 30 flats"), "Reserved matters: 30 flats");
assert.equal(leadHeadline("The proposed development would comprise up to 675 new homes"), "Up to 675 new homes");
const cut = leadHeadline("Erection of " + "several new buildings ".repeat(20));
assert.ok(cut.length <= 112 && cut.endsWith("…"), cut);
assert.equal(leadHeadline(""), "");
console.log("planning headline ok");
