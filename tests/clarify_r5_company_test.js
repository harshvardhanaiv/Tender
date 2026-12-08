// N2/F4: a company chosen for a tender reads back as that company straight away (no reload needed).
// Run: node tests/clarify_r5_company_test.js
const fs = require("fs"), vm = require("vm"), path = require("path");
const src = fs.readFileSync(path.join(__dirname, "..", "web", "app.js"), "utf8");
const grab = (name) => { const i = src.indexOf(`function ${name}(`); let d = 0, j = src.indexOf("{", i);
  for (let k = j; k < src.length; k++) { if (src[k] === "{") d++; else if (src[k] === "}" && --d === 0) return src.slice(i, k + 1); } };
const store = {}; const saved = [];
const ctx = { state: { userPrefs: { tf_bid_profiles: JSON.stringify({ "find_tender:ocds-thanet": "1" }) },
                       companyProfiles: [{ id: 1, name: "Solitaire" }, { id: 2, name: "Priority Plumbing" }] },
  lsGet: (k, d) => (k in store ? store[k] : d), lsSet: (k, v) => { store[k] = v; }, savePrefsToServer: (p) => saved.push(p),
  BID_PROFILE_PREF: "tf_bid_profiles", BID_PROFILE_KEEP: 200, JSON };
vm.createContext(ctx);
vm.runInContext(["bidProfileMap", "rememberedBidProfile", "rememberBidProfile"].map(grab).join("\n"), ctx);
const assert = (c, m) => { if (!c) { console.error("FAIL:", m); process.exit(1); } };
assert(ctx.rememberedBidProfile("find_tender:ocds-thanet") === "1", "starts as Solitaire");
ctx.rememberBidProfile("find_tender:ocds-thanet", "2");
assert(ctx.rememberedBidProfile("find_tender:ocds-thanet") === "2", "reads back Priority Plumbing at once");
assert(JSON.parse(saved[0].tf_bid_profiles)["find_tender:ocds-thanet"] === "2", "saved to the server");
console.log("ok: the company picked for a tender is the one every page reads (N2)");
