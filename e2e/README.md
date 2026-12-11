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

## With Docker (`docker compose up`)

The app runs in Docker; the tests run on your computer (Node 18+), against `http://127.0.0.1:8092`.

1. In your local `.env` (never `.env.production`), add:

```
ENABLE_AUTH_BYPASS=1
FRONTEND_DIST=1
```

2. Build the frontend on your computer. `docker-compose.yml` mounts the project folder over `/app`, which hides the
   copy built inside the image, so the app serves whatever `web_dist/` is in your folder:

```bash
cd frontend && npm ci && npm run build
```

3. Restart the app so it reads `.env` again (`restart` does not re-read it):

```bash
docker compose up -d --build
```

4. Check the test sign-in is on: http://127.0.0.1:8092/api/auth/bypass should sign you in, not give "Not Found".
5. Run the tests: `cd e2e && npm test`.

Afterwards remove the two lines from `.env` and run `docker compose up -d` again. Rebuild the frontend (step 2) after
every pull, or the tests check an older build. Leaving `FRONTEND_DIST=1` out tests the source pages instead.
