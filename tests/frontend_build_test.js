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
    '<link rel="stylesheet" href="/b.css?v=3"><script src="/a.js?v=12"></script><script src="https://cdn.example/x.js"></script>' + " ".repeat(1200));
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
  fs.rmSync(tmp, { recursive: true, force: true });
});
