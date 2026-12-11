// Files the browser loads as one file but that are kept as numbered parts in web/ (frontend Phase 1, 11 Dec 2026).
// web/joined-files.json maps a served name ("app.js") to the folder of its parts ("js/app"); the parts are joined in
// name order with nothing added. Used by build.mjs and the tests; tender_app/joined_files.py does the same for the
// development server.
const fs = require("node:fs");
const path = require("node:path");

const WEB = path.resolve(__dirname, "..", "web");

function joinedMap(webDir = WEB) {
  const file = path.join(webDir, "joined-files.json");
  if (!fs.existsSync(file)) return {}; // a folder with no joined files
  const data = JSON.parse(fs.readFileSync(file, "utf8"));
  return Object.fromEntries(Object.entries(data).filter(([k]) => !k.startsWith("_")));
}

function partFiles(name, webDir = WEB) {
  const folder = path.join(webDir, joinedMap(webDir)[name]);
  const ext = path.extname(name);
  return fs.readdirSync(folder).filter((f) => path.extname(f) === ext).sort().map((f) => path.join(folder, f));
}

function readJoined(name, webDir = WEB) {
  return partFiles(name, webDir).map((f) => fs.readFileSync(f, "utf8")).join("");
}

module.exports = { WEB, joinedMap, partFiles, readJoined };
