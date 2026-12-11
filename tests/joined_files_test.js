/* Frontend Phase 1 (11 Dec 2026): app.js and styles.css are kept as numbered parts (web/js/app/, web/css/styles/)
   and joined in name order by the dev server (tender_app/joined_files.py) and the build (frontend/build.mjs).
   Run: node tests/joined_files_test.js */
const assert = require("node:assert");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const { test } = require("node:test");
const { WEB, joinedMap, partFiles, readJoined } = require("../frontend/joined-files.cjs");

for (const [name, dir] of Object.entries(joinedMap())) {
  test(`${name}: no second copy in web/ (edit the parts in web/${dir}/)`, () => {
    assert.ok(!fs.existsSync(path.join(WEB, name)), `web/${name} is back: its parts in web/${dir}/ are the source`);
  });

  test(`${name}: parts are named NN-name and numbered once each`, () => {
    const files = partFiles(name).map((f) => path.basename(f));
    assert.ok(files.length > 1, "no parts found");
    const ext = path.extname(name).replace(".", "\\.");
    for (const f of files) assert.match(f, new RegExp(`^\\d{2}-[a-z0-9-]+${ext}$`), `${f}: name it like 07-search-chips${path.extname(name)}`);
    const nums = files.map((f) => f.slice(0, 2));
    assert.strictEqual(new Set(nums).size, nums.length, "two parts share a number: the join order would be unclear");
    for (const f of partFiles(name)) assert.ok(fs.readFileSync(f, "utf8").endsWith("\n"), `${path.basename(f)} must end with a new line`);
  });
}

test("app.js: every part is whole top-level code, and the joined file parses", () => {
  for (const f of partFiles("app.js")) {
    assert.doesNotThrow(() => new vm.Script(fs.readFileSync(f, "utf8"), { filename: f }),
      `${path.basename(f)} does not parse on its own: a function or block is cut between two parts`);
  }
  assert.doesNotThrow(() => new vm.Script(readJoined("app.js"), { filename: "app.js" }));
});

test("styles.css: the joined file is the parts in order with nothing added", () => {
  const parts = partFiles("styles.css").map((f) => fs.readFileSync(f, "utf8"));
  assert.strictEqual(readJoined("styles.css"), parts.join(""));
});
