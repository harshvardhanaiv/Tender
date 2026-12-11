// Compares two pieces of HTML as a browser would read them: attribute order, quoting, `disabled` vs `disabled=""`,
// `<input>` vs `<input/>` and how characters are escaped do not count. Used to check that a React screen draws exactly
// what the old HTML-string version drew.
const ENT: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " };
const decode = (s: string) =>
  s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e: string) =>
    e[0] === "#" ? String.fromCodePoint(e[1] === "x" || e[1] === "X" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10)) : ENT[e.toLowerCase()] ?? m);

/** One line per tag or text run, attributes sorted, entities decoded */
export function canonicalHtml(html: string): string[] {
  const out: string[] = [];
  let text = "";
  const flush = () => { if (text) out.push("#" + text); text = ""; };
  for (const tok of html.match(/<!--[\s\S]*?-->|<\/?[a-zA-Z][^>]*>|[^<]+|</g) || []) {
    if (tok.startsWith("<!--")) continue;
    const m = /^<(\/?)([a-zA-Z][\w-]*)([\s\S]*?)\/?>$/.exec(tok);
    if (!m) { text += decode(tok); continue; }
    flush();
    if (m[1]) { out.push(`</${m[2].toLowerCase()}>`); continue; }
    const attrs: string[] = [];
    for (const a of m[3].matchAll(/([^\s=\/"']+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+)))?/g)) {
      attrs.push(`${a[1].toLowerCase()}=${JSON.stringify(decode(a[2] ?? a[3] ?? a[4] ?? ""))}`);
    }
    out.push(`<${m[2].toLowerCase()} ${attrs.sort().join(" ")}>`);
    // void elements: <input> has no closing tag in either form
  }
  flush();
  return out;
}
