# Browser tests of the main flows

Run against a **local** app, never the live site: they sign in through `/api/auth/bypass`, which only exists when the
app runs with `ENABLE_AUTH_BYPASS=1`.

One-off setup:

```bash
cd e2e && npm install && npx playwright install chromium
```

Start the app as production serves it (built frontend), with the test sign-in on:

```bash
cd frontend && npm ci && npm run build
```

```bash
ENABLE_AUTH_BYPASS=1 FRONTEND_DIST=1 PORT=8092 python server.py
```

Then, in another terminal:

```bash
cd e2e && npm test
```

Settings: `BASE_URL` (default `http://localhost:8092`); `LEAFLET_DIR` serves the map library from a local folder for a
machine without internet. The company test needs a test user with at least two company profiles and is skipped
otherwise. Running the same tests without `FRONTEND_DIST=1` checks the source pages and the fallbacks.
