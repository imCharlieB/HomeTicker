# HomeTicker

A sports ticker and Home Assistant dashboard for stretched bar displays (1920x380, 3840x380 and similar).

HomeTicker runs as a single Docker container on your home server. It rotates live and upcoming scores one league at a time in a full-width scrolling marquee, and any browser on your network can show the ticker. The usual setup is an Android signage display running Fully Kiosk Browser. You configure everything from a web setup UI.

---

## What It Does

- Scrolling sports ticker: one league at a time, rotating through the leagues you enable
- Live game details: baseball diamond, football down and clock, hockey period and more
- Team-aware card styling: cards tint to team colors, with large logos and standings
- Racing support: F1 constructors, NASCAR and IndyCar, with race context and TV info
- Home Assistant sensors and alerts on the display
- Web setup UI: configure leagues, display, theme and services from any browser on your network
- Team logo cache: logos are downloaded once and served locally
- Dark, light and team-color themes, with an optional watermark

---

## Install with Portainer

GitHub builds the HomeTicker image on every update and publishes it as `ghcr.io/imcharlieb/hometicker:edge`, so Portainer only pulls it.

1. In Portainer, go to **Stacks → Add stack** and name it `hometicker`.
2. Choose **Repository**: repository `https://github.com/imCharlieB/HomeTicker`, reference `refs/heads/main`, compose path `docker-compose.yml`.
3. Click **Deploy the stack**, then open `http://<server-address>:8010/setup`.

Optional environment variables (add them in step 2, under **Environment variables**):

| Variable | Default | What it does |
|---|---|---|
| `PORT` | `8010` | The port HomeTicker runs on. Change it if something else on your server already uses 8010; then open `http://<server-address>:<PORT>/setup`. (Portainer itself uses 8000.) |
| `TZ` | `America/New_York` | Your timezone, for example `America/Chicago`. It decides which games count as "today". |

**Update:** open the stack and click **Pull and redeploy** with **Re-pull image** on. Open displays reload by themselves when they detect the new build.

Your settings and cached data (`config.json`, logos, team metadata and the runtime cache) live in the `hometicker_data` volume, so updates keep them.

---

## Install with Docker Compose

Same image, from the command line:

```bash
curl -O https://raw.githubusercontent.com/imCharlieB/HomeTicker/main/docker-compose.yml
docker compose up -d
```

Update with `docker compose pull && docker compose up -d`.

To build the image yourself from a checkout instead of pulling it:

```bash
git clone https://github.com/imCharlieB/HomeTicker.git
cd HomeTicker
docker compose -f docker-compose.yml -f compose.build.yaml up -d --build
```

---

## Show the Ticker on a Display (Fully Kiosk Browser)

1. Install **Fully Kiosk Browser** on the Android display.
2. Set the **Start URL** to `http://<server-address>:8010/?kiosk=1`.
   - `?kiosk=1` hides the cursor and scrollbars.
3. In Fully Kiosk settings, turn on fullscreen, keep the screen on, and launch on boot.
4. In the HomeTicker setup UI under **Display**, set the width and height to match the panel (for example 1920 × 380). Leave them at 0 to use the display's own size.

Any other browser works too: open `http://<server-address>:8010/` for the ticker.

---

## Setup UI

Open `http://<server-address>:8010/setup`.

Sections:
- **Overview**: first-run checklist and section status
- **Display**: monitor mode, width and height, layout and panels
- **Theme**: dark, light or team-color mode, watermark
- **Services**: Home Assistant connection and sensors
- **Ticker**: enable leagues, set their order, per-league options, sync team logos

---

## Home Assistant Integration

HomeTicker ships a custom Home Assistant integration that adds native entities, with no REST command YAML needed.

**What it gives you:**

- `switch.hometicker_display`: an on/off state for the display that you can use in dashboards and automations
- `hometicker.notify` service: send an alert to the display from any automation, with an optional severity level and auto-dismiss time
- `hometicker.clear_alert` service: dismiss a persistent alert by its key
- Sensor mirroring: pick HA devices or entities in the integration options, and their values are pushed to the display when they change. Choose where each sensor appears from the HomeTicker setup UI under **Services**.

### Install via HACS

1. In Home Assistant, open **HACS → Integrations → ⋮ → Custom repositories**.
2. Add `https://github.com/imCharlieB/HomeTicker` with category **Integration**.
3. Search for **HomeTicker** in HACS and install it.
4. Restart Home Assistant.
5. Go to **Settings → Devices & Services → Add integration** and search for **HomeTicker**.
6. Enter your HomeTicker URL (for example `http://192.168.1.x:8010`). The integration checks that it can reach the server.
7. Open the integration options to choose which HA entities to mirror to the display.

### Manual install (without HACS)

Copy the `custom_components/hometicker/` folder into your Home Assistant `config/custom_components/` directory, restart HA, then follow steps 5–7 above.

### Using the notify service

From an automation action or **Developer Tools → Actions**:

```yaml
service: hometicker.notify
data:
  message: "Leak detected in basement"
  level: warning      # info | warning | critical
  ttl: 60             # seconds on screen; 0 = stays until cleared
```

The alert appears as a banner on the display and disappears when the TTL runs out.

---

## Local Development

Run the backend and frontend separately:

```powershell
# Terminal 1: backend
cd backend
uvicorn app.main:app --reload

# Terminal 2: frontend
cd frontend
npm install
npm run dev
```

Open the Vite URL in your browser. The frontend proxies `/api` requests to the backend on port `8000`.

Backend tests:

```powershell
cd backend
python -m pytest tests/
```

---

## File Layout

```
backend/              Python/FastAPI backend: ESPN data, logo cache, config API
frontend/             React/Vite app: ticker display and setup UI
custom_components/    Home Assistant integration (hometicker)
Dockerfile            Multi-stage image: builds the frontend, runs the backend on port 8010
docker-compose.yml    Compose file / Portainer stack (pulls the published image)
compose.build.yaml    Override to build the image locally instead
.github/workflows/    Builds and publishes the image to ghcr.io on every push to main

config.json       Your saved settings (created on first run)
logos/            Cached team and league logos
team-meta/        Cached team metadata per league
runtime-cache/    Short-lived scoreboard cache
```

When `DATA_DIR` is set (the Docker image sets it to `/data`), `config.json`, `logos/`, `team-meta/` and `runtime-cache/` are kept there instead of at the repo root. They are created on first start, so you don't need to make them yourself.
