# Frontend build (speed plan, Day 1, 10 Dec 2026)

`web/` is still the source. Edit files there as before. Production serves a **built copy** in `web_dist/`, which
`frontend/build.mjs` makes inside the Docker image:

- **Minified:** each `.js` and `.css` file is minified on its own. The scripts are classic scripts that share global
  names, so they are not bundled; only names inside functions are shortened. `app.js` goes from 1.72 MB to 1.14 MB.
- **Versioned by content:** every local `<script src>` and stylesheet link in the HTML pages gets `?v=<hash of the file>`.
  The browser keeps these files for a year (`Cache-Control: immutable`). A changed file gets a new hash, so users get it
  on their next page load. In production the hand-bumped `?v=` numbers in `web/index.html` no longer matter; keep bumping
  them for local development without the build.
- **Pre-compressed:** `.br` and `.gz` copies are written at build time and sent as they are. Flask no longer compresses
  scripts on every request. `app.js` goes over the network as 233 KB (brotli) instead of about 450 KB.

## Commands

```bash
cd frontend && npm ci && npm run build     # writes ../web_dist
FRONTEND_DIST=1 python server.py           # serve the built copy locally, as production does
python server.py                           # serve web/ as it is (default without FRONTEND_DIST=1)
```

The Dockerfile builds the frontend in a Node stage and sets `FRONTEND_DIST=1`, so `deploy.sh` and
`docker compose up --build` need no change. If a script does not parse, the build fails, so the deploy stops before
the running site is replaced.

**Rollback without a code change:** add `FRONTEND_DIST=0` to `.env.production` and restart. The app then serves `web/`
as before.

## Map library

Leaflet and its marker-cluster plugin (5 CDN files) no longer block the first paint. `window.tfLeaflet()` in
`index.html` loads them after the page is up. A map opened earlier waits for them (`window.tfWhenLeaflet`) and is then
drawn. If the CDN cannot be reached, the maps show the same "map library failed to load" message as before.

# React + TypeScript (Day 2, 10 Dec 2026)

New screens are written in React + TypeScript in `frontend/src/` and live inside the same page as the current app,
one screen at a time. The build bundles them into `web_dist/react/`:

- `react/islands.js` (1 KB): loaded by the app page as a module script after the current scripts. It holds the shared
  company store and `window.TFReact`, the door through which the current app hands a part of the page to React.
- `react/chunks/*.js`: React itself and the screens (60 KB brotli). Fetched only the first time a React screen opens,
  so the first page load does not grow. Their names carry a hash, so they are cached for a year.

`npm run build` type-checks first (`tsc`), so a type error stops the Docker build and the deploy, like a syntax error.

## The company store

`frontend/src/store/company.ts` (Zustand). The current app still owns the company choice: `web/app.js` publishes every
change of `state.activeProfileId` / `state.companyProfiles` as a `tf:company` event (and in `window.tfCompany`), and the
store follows it. React screens read it with `useCompany((s) => s.activeId)` and change it with
`companyStore.getState().chooseCompany(id)`, which goes through the app's own handler. When the screens that set the
company move to React, the store becomes the owner and the event goes the other way.

## Screens in React

| Screen | React file | Fallback |
|---|---|---|
| Billing & credits → Credit history | `src/screens/CreditHistory.tsx` | `loadCreditHistory()` in `app.js` draws the same list when React is not there (source pages, or the file did not load) |

To move the next screen: write it under `src/screens/`, add a `mountX(el)` in `src/screens/mount.tsx` and in
`window.TFReact` (`src/islands.ts`), and call it from the old code with the old code as fallback. Remove the fallback
once the screen has run in production for a while.

React screens show only in the built app (`FRONTEND_DIST=1`); `python server.py` without it serves the old versions.

## Browser tests of the main flows

`e2e/main-flows.test.mjs` (Playwright): the app opens without JavaScript errors, every sidebar page opens, Billing shows
the credit history (drawn by React in the built app), changing the search company updates the page and the store,
History opens, the buyer map draws. Run them against a local app before each deploy; see `e2e/README.md`.
