// Compares two pieces of HTML as a browser would read them: attribute order, quoting, `disabled` vs `disabled=""`,
// `<input>` vs `<input/>` and how characters are escaped do not count. Used to check that a React screen draws exactly
// what the old HTML-string version drew.
const ENT: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: "\u00a0", rarr: "→", larr: "←", ldquo: "“",
  rdquo: "”", lsquo: "‘", rsquo: "’", hellip: "…", mdash: "—", ndash: "–", middot: "·", times: "×", pound: "£", bull: "•", copy: "©" };
const decode = (s: string) =>
  s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e: string) =>
    e[0] === "#" ? String.fromCodePoint(e[1] === "x" || e[1] === "X" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10)) : ENT[e.toLowerCase()] ?? m);

const VOID = new Set(["area", "base", "br", "col", "embed", "hr", "img", "input", "link", "meta", "source", "track", "wbr"]);

/** One line per tag or text run, attributes sorted, entities decoded */
export function canonicalHtml(html: string, opts: { space?: boolean } = {}): string[] {
  const out: string[] = [];
  let text = "";
  // opts.space: the line breaks and indents of the old templates do not count. Runs of white space read as one space
  // (as the browser shows them) and a run of white space alone between two tags is dropped (it sits between block or
  // flex boxes in these screens, where the browser drops it too). A space at the end of a word still counts.
  const flush = () => {
    if (opts.space) { text = text.replace(/\s+/g, " "); if (text === " ") text = ""; }
    if (text) out.push("#" + text);
    text = "";
  };
  for (const tok of html.match(/<!--[\s\S]*?-->|<\/?[a-zA-Z][^>]*>|[^<]+|</g) || []) {
    if (tok.startsWith("<!--")) continue;
    const m = /^<(\/?)([a-zA-Z][\w-]*)([\s\S]*?)\/?>$/.exec(tok);
    if (!m) { text += decode(tok); continue; }
    flush();
    if (m[1]) { out.push(`</${m[2].toLowerCase()}>`); continue; }
    const attrs: string[] = [];
    for (const a of m[3].matchAll(/([^\s=\/"']+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+)))?/g)) {
      const name = a[1].toLowerCase();
      let value = decode(a[2] ?? a[3] ?? a[4] ?? "");
      // style="a: b; c:d;" and React's "a:b;c:d" are the same rules
      if (name === "style") value = value.split(";").map((r) => r.trim().replace(/\s*:\s*/, ":")).filter(Boolean).join(";");
      attrs.push(`${name}=${JSON.stringify(value)}`);
    }
    const tag = m[2].toLowerCase();
    out.push(`<${tag} ${attrs.sort().join(" ")}>`);
    // <path .../> in SVG is an empty element, as React's <path ...></path> is (HTML's void elements have no end tag either way)
    if (/\/>$/.test(tok) && !VOID.has(tag)) out.push(`</${tag}>`);
    // void elements: <input> has no closing tag in either form
  }
  flush();
  return out;
}

/** Fails with the first differing line, and a little of what came before it */
export function sameHtml(react: string, old: string, label: string, opts: { space?: boolean } = {}): void {
  const a = canonicalHtml(react, opts), b = canonicalHtml(old, opts);
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    if (a[i] !== b[i]) throw new Error(`${label}: differs at #${i}\n react: ${a[i]}\n   old: ${b[i]}\n context: ${b.slice(Math.max(0, i - 3), i).join(" | ")}`);
  }
}
