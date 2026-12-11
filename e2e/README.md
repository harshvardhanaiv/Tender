# Browser tests of the main flows

Run against a **local** app, never the live site: they sign in through `/api/auth/bypass`, which only exists when the
app runs with `ENABLE_AUTH_BYPASS=1`.

One-off setup:

```bash
cd e2e && npm install && npx playwright install chromium
```

Order matters: build, start the app, **then** run the tests in a second terminal. The tests check whatever app answers on
port 8092, so if they run before the server is started they test an older server (or fail to connect).

1. Build the frontend:

```bash
cd frontend && npm ci && npm run build
```

2. Start the app as production serves it (built frontend), with the test sign-in on and the background jobs and
   emails off, so a test run never emails real users:

Mac/Linux:

```bash
ENABLE_AUTH_BYPASS=1 FRONTEND_DIST=1 ENABLE_SCHEDULERS=0 ENABLE_EMAIL_SCHEDULER=0 EMAIL_DRY_RUN=1 PORT=8092 python server.py
```

Windows PowerShell (from the project folder):

```powershell
$env:ENABLE_AUTH_BYPASS="1"; $env:FRONTEND_DIST="1"; $env:ENABLE_SCHEDULERS="0"; $env:ENABLE_EMAIL_SCHEDULER="0"; $env:EMAIL_DRY_RUN="1"; $env:PORT="8092"; python server.py
```

The `$env:` settings stay for that PowerShell window only; close it (or open a new one) before starting the app
normally.

3. In a second terminal:

```bash
cd e2e && npm test
```

Settings: `BASE_URL` (default `http://localhost:8092`); `LEAFLET_DIR` serves the map library from a local folder for a
machine without internet. The company test needs a test user with at least two company profiles and is skipped
otherwise. Running the same tests without `FRONTEND_DIST=1` checks the source pages and the fallbacks.
