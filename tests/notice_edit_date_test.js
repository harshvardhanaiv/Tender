// A Find a Tender notice dated after its own deadline was edited since; the card must not read as published then.
const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const path = require("path");
const app = fs.readFileSync(path.join(__dirname, "..", "web", "app.js"), "utf8").replace(/\r\n/g, "\n");
const grab = (name) => app.match(new RegExp(`^function ${name}\\([\\s\\S]*?\\n}\\n`, "m"))[0];
const { editedAfterDeadline, deadlineName } = new Function(
  `${["_calendarDate", "parseDate", "editedAfterDeadline", "deadlineName"].map(grab).join("")}
   return { editedAfterDeadline, deadlineName };`)();

const pme = { source: "find_tender", date_published: "02/12/2026 11:26:00", submission_deadline: "26/11/2026 23:59:00",
  notice_type: "UK2: Preliminary market engagement notice", status: "Active" };

test("an engagement notice edited after its deadline is marked and its deadline named", () => {
  assert.strictEqual(editedAfterDeadline(pme), true);
  assert.strictEqual(deadlineName(pme), "Engagement deadline");
});

test("ordinary dates, awards, corrections and other portals are left alone", () => {
  assert.strictEqual(editedAfterDeadline({ ...pme, date_published: "22/10/2026 19:24:00" }), false);
  assert.strictEqual(editedAfterDeadline({ ...pme, date_published: "26/11/2026 09:00:00" }), false, "same day");
  assert.strictEqual(editedAfterDeadline({ ...pme, notice_type: "UK6: Contract award notice", status: "Awarded" }), false);
  assert.strictEqual(editedAfterDeadline({ ...pme, status: "Corrigendum" }), false);
  assert.strictEqual(editedAfterDeadline({ ...pme, source: "pcs" }), false);
  assert.strictEqual(editedAfterDeadline({ ...pme, submission_deadline: "" }), false);
  assert.strictEqual(deadlineName({ notice_type: "UK4: Tender notice" }), "Deadline");
});
