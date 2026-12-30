// The new look (web/new-look.js, web/new-look.css). Run: node tests/new_look_test.js
// It must stay off unless someone switches it on, must not touch the old look, and must have its words in every language.
const assert = require("assert");
const fs = require("fs");
const path = require("path");
const vm = require("vm");
const read = (f) => fs.readFileSync(path.join(__dirname, "..", "web", f), "utf8");

// ── The switch in index.html ──
const html = read("index.html");
const start = html.lastIndexOf("<script", html.indexOf("LOOK_DEFAULT"));
const code = html.slice(html.indexOf(">", start) + 1, html.indexOf("</script>", start));
function look(search, stored) {
  const classes = new Set(), saved = Object.assign({}, stored);
  const win = { location: { search, pathname: "/", hash: "", href: "http://x/" + search } };
  win.self = win.top = win.parent = win.window = win;
  const ctx = Object.assign(win, {
    document: { documentElement: { classList: { add: (...c) => c.forEach((x) => classes.add(x)), contains: (c) => classes.has(c), toggle: (c, on) => (on ? classes.add(c) : classes.delete(c)) } } },
    localStorage: { getItem: (k) => (k in saved ? saved[k] : null), setItem: (k, v) => { saved[k] = String(v); }, removeItem: (k) => { delete saved[k]; } },
    URLSearchParams, URL, history: { replaceState() {} },
  });
  vm.runInNewContext(code, ctx);
  return classes.has("tf-new");
}
assert.strictEqual(look("", {}), false, "off by default");
assert.strictEqual(look("?look=new", {}), true, "on by address");
assert.strictEqual(look("", { tf_look: "new" }), true, "remembered");
assert.strictEqual(look("?look=old", { tf_look: "new" }), false, "and off again");
assert.strictEqual(look("?look=new", { tf_role: "buyer" }), false, "not for the buyer side");

// ── Every rule stays under the switch ──
const css = read("new-look.css").replace(/\/\*[\s\S]*?\*\//g, "");
const selectors = css.match(/[^{};]+(?=\{)/g).map((s) => s.trim()).filter((s) => s && !s.startsWith("@"));
assert.ok(selectors.length > 80);
selectors.forEach((group) => {
  let depth = 0, one = "";
  const list = [];
  for (const ch of group) { if (ch === "(") depth++; if (ch === ")") depth--; if (ch === "," && !depth) { list.push(one); one = ""; } else one += ch; }
  list.concat(one).forEach((s) => assert.ok(s.trim().startsWith("html.tf-new"), "not under html.tf-new: " + s.trim()));
});

// ── Its words exist in all three languages ──
const words = read("translations.js");
const used = [...new Set((read("new-look.js") + html).match(/\blook_[a-z_]+\b/g))];
assert.ok(used.length >= 10);
used.forEach((k) => {
  const n = (words.match(new RegExp("\\b" + k + "\\b[\"']?\\s*:", "g")) || []).length;
  assert.strictEqual(n, 3, k + " is in " + n + " of 3 languages");
});
console.log("new_look_test: ok");
