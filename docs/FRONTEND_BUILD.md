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
