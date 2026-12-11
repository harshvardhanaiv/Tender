// Takes pure view functions out of the old app.js parts (web/js/app/*.js are plain scripts, not modules) so a test can
// call them: each named function is cut out of the joined app.js and evaluated with esc() and whatever else is given.
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const require = createRequire(import.meta.url);
const joined: string = require(path.join(here, "..", "joined-files.cjs")).readJoined("app.js");

export function fromAppJs(names: string[], extra = ""): Record<string, (...a: any[]) => any> { // eslint-disable-line @typescript-eslint/no-explicit-any
  const src = ["esc", ...names].map((n) => {
    const m = joined.match(new RegExp(`\\n((?:async )?function ${n}\\([^)]*\\) \\{[\\s\\S]*?\\n\\})\\n`));
    if (!m) throw new Error(`no function ${n} in app.js`);
    return m[1];
  }).join("\n");
  // eslint-disable-next-line @typescript-eslint/no-implied-eval
  return new Function(`${extra}\n${src}\nreturn {${names.join(",")}};`)();
}
