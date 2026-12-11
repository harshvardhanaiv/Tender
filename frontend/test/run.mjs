// Runs the React + TypeScript unit tests (frontend/test/*.test.ts[x]) with Node's own test runner.
// esbuild turns each test file (and what it imports from src/) into one plain .mjs file in frontend/.test-build/ first
// (inside frontend/ so the files find react in frontend/node_modules; the folder is removed afterwards).
// Run: cd frontend && npm test
import { build } from "esbuild";
import { spawnSync } from "node:child_process";
import { mkdirSync, readdirSync, rmSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const files = readdirSync(here).filter((f) => /\.test\.tsx?$/.test(f));
const out = path.join(here, "..", ".test-build");
rmSync(out, { recursive: true, force: true });
mkdirSync(out);
try {
  await build({
    entryPoints: files.map((f) => path.join(here, f)),
    outdir: out, outExtension: { ".js": ".mjs" },
    bundle: true, format: "esm", platform: "node", target: "node20", jsx: "automatic",
    packages: "external", logLevel: "error",
    define: { "process.env.NODE_ENV": '"test"' },
  });
  const built = readdirSync(out).filter((f) => f.endsWith(".mjs")).map((f) => path.join(out, f));
  const r = spawnSync(process.execPath, ["--test", ...built], { stdio: "inherit" });
  process.exitCode = r.status ?? 1;
} finally {
  rmSync(out, { recursive: true, force: true });
}
