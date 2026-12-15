// Builds web/ into web_dist/ for production (Day 1 speed plan, 10 Dec 2026).
//
// - Every .js and .css file is minified on its own. The scripts are classic scripts that share globals, so they are
//   not bundled or wrapped: esbuild's transform keeps top-level names and only shortens names inside functions.
// - Every <script src> / <link href> in the HTML pages gets ?v=<hash of the file>, so a changed file always has a new
//   URL and an unchanged one can be cached by the browser for a year (no more hand-bumped ?v= numbers in production).
// - .br and .gz copies are written next to each text file, so the server sends them as they are instead of
//   compressing on every request.
//
// - The React + TypeScript part (frontend/src, Day 2) is bundled into react/: a small islands.js that every app page
//   loads as a module, and chunks/ that are fetched only when a React screen first opens. The chunk names carry
//   their hash, so they are cached for a year too.
//
// web/ stays the source: local development and the Node/Python tests read it directly.
// Run: cd frontend && npm ci && npm run build
import { build, transform } from "esbuild";
import { createHash } from "node:crypto";
import { promises as fs } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import zlib from "node:zlib";
import { createRequire } from "node:module";

const { joinedMap, readJoined } = createRequire(import.meta.url)("./joined-files.cjs");

const here = path.dirname(fileURLToPath(import.meta.url));
const SRC = path.resolve(process.env.WEB_SRC || path.join(here, "..", "web"));
const OUT = path.resolve(process.env.WEB_OUT || path.join(here, "..", "web_dist"));
const COMPRESS = new Set([".js", ".css", ".html", ".svg", ".json", ".txt", ".xml", ".map"]);

async function walk(dir) {
  const out = [];
  for (const ent of await fs.readdir(dir, { withFileTypes: true })) {
    const p = path.join(dir, ent.name);
    if (ent.isDirectory()) out.push(...(await walk(p)));
    else out.push(p);
  }
  return out;
}

const hash = (buf) => createHash("sha256").update(buf).digest("hex").slice(0, 10);

async function main() {
  const t0 = Date.now();
  await fs.rm(OUT, { recursive: true, force: true });
  // app.js and styles.css are kept as numbered parts (web/joined-files.json): the parts are joined into one file
  // here, and the part folders and the list itself are not copied.
  const joined = joinedMap(SRC);
  const partDirs = Object.values(joined).map((d) => path.join(SRC, d) + path.sep);
  const isPart = (f) => partDirs.some((d) => f.startsWith(d)) || path.relative(SRC, f) === "joined-files.json";
  const files = [
    ...(await walk(SRC)).filter((f) => !isPart(f)),
    ...Object.keys(joined).map((name) => path.join(SRC, name)),
  ];
  let before = 0, after = 0;
  const versions = new Map(); // "/app.js" -> hash

  for (const file of files) {
    const rel = path.relative(SRC, file);
    const dest = path.join(OUT, rel);
    await fs.mkdir(path.dirname(dest), { recursive: true });
    const ext = path.extname(file).toLowerCase();
    let data = joined[rel.split(path.sep).join("/")] ? Buffer.from(readJoined(rel, SRC), "utf8") : await fs.readFile(file);
    if ((ext === ".js" || ext === ".css") && !file.endsWith(".min.js") && !file.endsWith(".min.css")) {
      before += data.length;
      try {
        const res = await transform(data.toString("utf8"), { loader: ext.slice(1), minify: true, legalComments: "none", charset: "utf8" });
        data = Buffer.from(res.code, "utf8");
      } catch (err) {
        // A file that does not parse would also fail in the browser: stop the build (and so the deploy) here.
        console.error(`Could not minify ${rel}:`, err.message);
        process.exit(1);
      }
      after += data.length;
    }
    await fs.writeFile(dest, data);
    if (ext === ".js" || ext === ".css") versions.set("/" + rel.split(path.sep).join("/"), hash(data));
  }

  // React + TypeScript part
  const react = await build({
    entryPoints: [path.join(here, "src", "islands.ts")],
    outdir: path.join(OUT, "react"),
    bundle: true, splitting: true, format: "esm", minify: true, target: "es2020", legalComments: "none", charset: "utf8",
    entryNames: "[name]", chunkNames: "chunks/[name]-[hash]",
    define: { "process.env.NODE_ENV": '"production"' },
    metafile: true, logLevel: "error",
  });
  const reactSizes = {};
  for (const [out, info] of Object.entries(react.metafile.outputs)) reactSizes[path.relative(OUT, out).split(path.sep).join("/")] = info.bytes;
  versions.set("/react/islands.js", hash(await fs.readFile(path.join(OUT, "react", "islands.js"))));

  // Version every local script and stylesheet the pages load
  const pages = files.filter((f) => f.endsWith(".html"));
  let refs = 0;
  for (const page of pages) {
    const dest = path.join(OUT, path.relative(SRC, page));
    const pageDir = "/" + path.relative(SRC, path.dirname(page)).split(path.sep).join("/");
    let html = await fs.readFile(dest, "utf8");
    // the app page (index.html at the top), the public pricing page and the buyer workspace load the React part after their own scripts
    if (pageDir === "/" && ["index.html", "pricing.html", "buyer-workspace.html"].includes(path.basename(page)) && html.includes("</body>")) {
      html = html.replace("</body>", `  <script type="module" src="/react/islands.js"></script>\n</body>`);
    }
    html = html.replace(/\b(src|href)="((?!https?:|\/\/|data:)[^"?#]+\.(?:js|css))(?:\?[^"#]*)?"/g, (m, attr, url) => {
      const abs = url.startsWith("/") ? url : path.posix.join(pageDir === "/" ? "/" : pageDir, url);
      const v = versions.get(path.posix.normalize(abs));
      if (!v) return m;
      refs++;
      return `${attr}="${url}?v=${v}"`;
    });
    await fs.writeFile(dest, html);
  }

  // Pre-compressed copies
  let compressed = 0;
  for (const file of await walk(OUT)) {
    if (!COMPRESS.has(path.extname(file).toLowerCase())) continue;
    const data = await fs.readFile(file);
    if (data.length < 1024) continue;
    await fs.writeFile(file + ".gz", zlib.gzipSync(data, { level: 9 }));
    await fs.writeFile(file + ".br", zlib.brotliCompressSync(data, {
      params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 11, [zlib.constants.BROTLI_PARAM_SIZE_HINT]: data.length },
    }));
    compressed++;
  }

  const kb = (n) => `${Math.round(n / 1024)} KB`;
  const manifest = { built_at: new Date().toISOString(), files: files.length, versioned_refs: refs, js_css_before: before, js_css_after: after, react: reactSizes };
  await fs.writeFile(path.join(OUT, ".build.json"), JSON.stringify(manifest, null, 1));
  console.log(`web_dist built in ${Date.now() - t0} ms: ${files.length} files, JS+CSS ${kb(before)} -> ${kb(after)}, `
    + `${refs} versioned references, ${compressed} pre-compressed; React part: `
    + Object.entries(reactSizes).map(([f, n]) => `${f} ${kb(n)}`).join(", "));
}

main().catch((err) => { console.error(err); process.exit(1); });
