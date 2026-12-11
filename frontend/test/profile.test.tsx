// My Profile country cards (src/screens/Profile.tsx) draw exactly what profileCountryCardsHtml() in 08-portals-countries.js draws.
import { test } from "node:test";
import assert from "node:assert/strict";
import { renderToStaticMarkup } from "react-dom/server";
import { ProfileCountries } from "../src/screens/Profile";
import { fromAppJs } from "./appjs";
import { sameHtml } from "./htmlsame";

/* eslint-disable @typescript-eslint/no-explicit-any */
const P = fromAppJs(["profileCountryCardsHtml"],
  'const FLAG_IMG_STYLE = "vertical-align: middle; margin-right: 6px; border-radius: 2px; box-shadow: 0 0 1px rgba(0,0,0,0.3); display: inline-block; object-fit: cover;";');
// React's server renderer puts <link rel="preload"> hints for images first; drawing in the page (createRoot) adds none.
const noPreload = (h: string) => h.replace(/<link rel="preload"[^>]*\/>/g, "");
const evil = `<img src=x onerror=alert(1)> & "q" ')`;

const cards: any[] = [
  { name: "United Kingdom", isDefault: true, on: true, portals: "5 portals available · Find a Tender, Contracts Finder, PCS, Sell2Wales, eTenders NI",
    flag: { src: "/flags/uk.svg", alt: "United Kingdom" } },
  { name: "France", isDefault: false, on: false, portals: "1 portal · BOAMP", flag: { src: "/flags/france.svg", alt: "France" } },
  { name: "Nowhere", isDefault: false, on: true, portals: "0 portal · ", flag: null },
  { name: evil, isDefault: false, on: false, portals: evil, flag: { src: evil, alt: evil } },
];

test("the country cards are drawn exactly as 08-portals-countries.js draws them", () => {
  const views: any[] = [{ cards: [] }, { cards }, { cards: cards.slice(0, 1) }];
  for (const [i, v] of views.entries()) sameHtml(noPreload(renderToStaticMarkup(<ProfileCountries {...v} />)), P.profileCountryCardsHtml(v), `cards ${i}`, { space: true });
});

test("nothing from the server is drawn as markup", () => {
  assert.ok(!noPreload(renderToStaticMarkup(<ProfileCountries cards={cards} />)).includes("<img src=x"));
  assert.ok(!P.profileCountryCardsHtml({ cards }).includes("<img src=x"));
});
