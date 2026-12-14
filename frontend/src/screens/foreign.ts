// Elements whose insides React leaves to the old code: React draws the element, then old code fills or changes it (the
// message editor, a formatted preview filled by GrowthView.fillRich, a watchlist button kept in step by watchlist.js).
// mount.tsx does not count changes inside these as the old code changing React's markup.
const foreign = new WeakSet<Node>();

/** A ref: React draws the element, the old code owns what happens inside it */
export function keepOut(el: Element | null): void {
  if (el) foreign.add(el);
}

/** True if node is such an element or inside one */
export function insideForeign(node: Node | null): boolean {
  for (let n = node; n; n = n.parentNode) if (foreign.has(n)) return true;
  return false;
}
