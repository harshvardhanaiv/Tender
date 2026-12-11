// frontend/build.mjs (Day 1 speed plan, 10 Dec): minifies each file on its own (shared globals keep their names),
// versions every local script/stylesheet by content hash, and writes .br/.gz copies. Skipped when esbuild is not
// installed (cd frontend && npm ci).
const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const zlib = require("node:zlib");
const { execFileSync } = require("node:child_process");

const ROOT = path.resolve(__dirname, "..");
const hasEsbuild = fs.existsSync(path.join(ROOT, "frontend", "node_modules", "esbuild"));

test("build: minified, versioned by content, pre-compressed, globals kept", { skip: !hasEsbuild && "esbuild not installed" }, () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "tfbuild-"));
  const src = path.join(tmp, "web"), out = path.join(tmp, "web_dist");
  fs.mkdirSync(path.join(src, "sub"), { recursive: true });
  const big = "// a comment that goes\n" + Array.from({ length: 80 }, (_, i) => `function sharedHelper${i}(longArgumentName) { return longArgumentName + ${i}; }`).join("\n");
  fs.writeFileSync(path.join(src, "a.js"), big + "\nconst SHARED_STATE = { n: 1 };\n");
  fs.writeFileSync(path.join(src, "b.css"), ".x  {  color : red ; }\n".repeat(80));
  fs.writeFileSync(path.join(src, "index.html"),
    '<body><link rel="stylesheet" href="/b.css?v=3"><script src="/a.js?v=12"></script><script src="https://cdn.example/x.js"></script>' + " ".repeat(1200) + "</body>");
  fs.writeFileSync(path.join(src, "sub", "other.html"), "<body>no React here</body>");
  execFileSync(process.execPath, [path.join(ROOT, "frontend", "build.mjs")], { env: { ...process.env, WEB_SRC: src, WEB_OUT: out }, stdio: "pipe" });

  const js = fs.readFileSync(path.join(out, "a.js"), "utf8");
  assert.ok(js.length < big.length, "minified");
  assert.ok(!js.includes("a comment that goes"), "comments removed");
  assert.ok(js.includes("function sharedHelper7(") && js.includes("SHARED_STATE"), "top-level names other scripts use are kept");
  const html = fs.readFileSync(path.join(out, "index.html"), "utf8");
  assert.match(html, /src="\/a\.js\?v=[0-9a-f]{10}"/);
  assert.match(html, /href="\/b\.css\?v=[0-9a-f]{10}"/);
  assert.ok(html.includes('src="https://cdn.example/x.js"'), "other hosts left alone");
  assert.equal(zlib.brotliDecompressSync(fs.readFileSync(path.join(out, "a.js.br"))).toString("utf8"), js);
  assert.equal(zlib.gunzipSync(fs.readFileSync(path.join(out, "a.js.gz"))).toString("utf8"), js);
  assert.ok(fs.existsSync(path.join(out, ".build.json")));

  // Day 2: the React part is bundled; the app page loads its small entry, React itself is a separate chunk
  assert.match(html, /<script type="module" src="\/react\/islands\.js\?v=[0-9a-f]{10}"><\/script>\n<\/body>/);
  assert.ok(!fs.readFileSync(path.join(out, "sub", "other.html"), "utf8").includes("islands"), "only the app page loads it");
  const entry = fs.readFileSync(path.join(out, "react", "islands.js"), "utf8");
  assert.ok(entry.length < 5000, "entry stays small: " + entry.length);
  assert.ok(!/createRoot|react-dom/.test(entry), "React is not in the entry");
  const chunks = fs.readdirSync(path.join(out, "react", "chunks")).filter((f) => f.endsWith(".js"));
  assert.ok(chunks.some((f) => /^mount-[A-Z0-9]+\.js$/.test(f)), "React screens in a hashed chunk: " + chunks);
  fs.rmSync(tmp, { recursive: true, force: true });
});

// Frontend Phase 1 (11 Dec): a file kept as numbered parts (web/joined-files.json) is built as one joined file, and
// the parts and the list are not copied.
test("build: parts listed in joined-files.json become one file", { skip: !hasEsbuild && "esbuild not installed" }, () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "tfbuild-"));
  const src = path.join(tmp, "web"), out = path.join(tmp, "web_dist");
  fs.mkdirSync(path.join(src, "js", "main"), { recursive: true });
  fs.writeFileSync(path.join(src, "joined-files.json"), JSON.stringify({ _about: "test", "main.js": "js/main" }));
  fs.writeFileSync(path.join(src, "js", "main", "02-second.js"), "function secondPart() { return firstPart() + 1; }\n");
  fs.writeFileSync(path.join(src, "js", "main", "01-first.js"), "function firstPart() { return 1; }\n");
  fs.writeFileSync(path.join(src, "index.html"), '<body><script src="/main.js?v=1"></script></body>');
  execFileSync(process.execPath, [path.join(ROOT, "frontend", "build.mjs")], { env: { ...process.env, WEB_SRC: src, WEB_OUT: out }, stdio: "pipe" });

  const js = fs.readFileSync(path.join(out, "main.js"), "utf8");
  assert.ok(js.indexOf("function firstPart(") >= 0 && js.indexOf("function firstPart(") < js.indexOf("function secondPart("), "joined in name order");
  assert.ok(!fs.existsSync(path.join(out, "js")), "the parts are not copied");
  assert.ok(!fs.existsSync(path.join(out, "joined-files.json")), "the list is not copied");
  assert.match(fs.readFileSync(path.join(out, "index.html"), "utf8"), /src="\/main\.js\?v=[0-9a-f]{10}"/);
  fs.rmSync(tmp, { recursive: true, force: true });
});
