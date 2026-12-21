# Smart Indoor Wayfinding and Safe Emergency Route Planning

BIET Davangere · Department of Computer Science & Engineering · CSE Block (ground, first and second floors).

A web app for finding your way inside the CSE Block and for leaving it safely in an emergency:

- **QR-verified positioning.** 26 printed plaques; scanning one opens the navigator at that spot.
- **Step-free and crowd-aware routes.** Crowd density changes route costs as `d × (1 + 1.5ρ)`.
- **Bilingual guidance.** Turn-by-turn steps and a voice assistant in English and ಕನ್ನಡ.
- **Live hazards and webcam crowd counting.** The webcam count runs in the browser; video never leaves the device.
- **Emergency mode.** Exits, refuge areas, shelter-in-place guidance and SOS alerts, which are queued while offline.

The approved specification lives in [`docs/`](docs/) (`01_PRD.md` … `08_DEPLOYMENT_AND_SCALING.md`). Code follows those documents. Any change to behaviour is made in the documents first, then in the code.

## Requirements

- Node.js 24 LTS; Node 22 also works. npm comes with Node.
- No database is needed to run the app. Without MySQL settings it runs in **JSON mode** (`docs/02` §5.3).

## Run it

```bash
npm ci                     # install the five dependencies from package-lock.json
npm start                  # http://localhost:3000 (JSON mode, live control disabled)
```

To use live control (publishing hazards, live crowd values, the rescue queue), set an admin key of at least 24 characters:

```bash
ADMIN_API_KEY="$(node -e "console.log(require('crypto').randomBytes(32).toString('base64url'))")" npm start
```

Every setting is listed in `.env.example`; copy it to `.env` for local development. For MySQL 8 or TiDB Cloud, set `DB_MODE`, `MYSQL_*` and `MYSQL_SSL` as `docs/08` §1.7 and §2.4 describe. The schema and seed are applied automatically.

## Checks

| Command | What it does |
|---|---|
| `npm test` | Runs every unit and API test: router, voice corpus (40 utterances) and set S (34 checks), client logic, data and design gates, and the in-process API |
| `npm run verify:graph` | Integrity rules V01–V20 on `data/campus-graph.json` (`docs/03` §7) |
| `npm run verify:data` | Checks that the committed `seed.sql` equals one regenerated from the dataset |
| `npm run build:seed` | Regenerates `seed.sql` after a dataset change |
| `npm run smoke -- http://localhost:3000 --expect-db json` | Runs the post-deploy smoke checks against a running server (`docs/08` §3.6) |

## Pages

| Page | URL |
|---|---|
| Start page | `/` |
| Navigator | `/navigator.html` (parameters: `qr`, `from`, `to`, `floor`, `profile`, `emergency`, `voice`, `lang`, `demo`; `docs/04` §8.1) |
| QR plaques (A4, print) | `/qr-plaques.html` |

## Demo scripts (`docs/06` §7.7)

Start the server with an admin key (above) to use live scope. Every demo also works in simulation scope with no key.

| Demo | Steps | Expected |
|---|---|---|
| D1 Crowd reroute | Open `/navigator.html?qr=G_MAIN_ENT`, search "201" and choose AI & Machine Learning Lab. Open **CCTV & Hazards**, set CAM-02 to 80 %, then set CAM-03 to 80 %. Finally press **Reset simulation** | 75 m via Main Staircase A. Then "Rerouted: crowd at Main Staircase A Core. Via West Staircase, +10 m" (85 m). Then via the Lift (96 m). Reset returns the 75 m route |
| D2 No flip-flop | Same start. Set CAM-02 to 20 %, then 25 %, 15 % and 10 % | Stays at 20 %; switches to the West Staircase at 25 %; stays at 15 %; returns at 10 % ("a faster route is clear", −10 m) |
| D3 Webcam | In **CCTV & Hazards**, choose **Start webcam AI** (zone CAM-02, saturation 5) with four people in view; then **Stop** | ρ settles near 80 % and the D1 reroute happens. **Stop** restores CAM-02. Needs a laptop camera and access to the pinned CDNs |
| D4 Fire drill | Open `/navigator.html?from=2F_LAB_AI` and press **EMERGENCY EXIT**. Toggle **Smoke — West Staircase**. Set CAM-02 to 100 % | West Fire Exit, 54 m. After the smoke: Main Entrance via Main Staircase A, 75 m. After CAM-02 at 100 %: East Fire Exit, 82 m |
| D5 No safe route | From `2F_LAB_AI`, toggle **Drill: all stairs 2F→1F blocked**, press **EMERGENCY EXIT**, then **Send SOS** | "Go to Refuge Area R-2 (Room 222)", 22 m. A reference such as `SOS-261212-K7QX`. In live scope the alert appears in the rescue queue |
| D6 Step-free evacuation | Open `/navigator.html?from=1F_CR_123&profile=accessible` and press **EMERGENCY EXIT** | "No step-free exit is reachable from here". Route to Refuge Area R-1 (Room 122), 22 m |
| D7 Voice in two languages | With the start at `G_MAIN_ENT`, open the voice assistant and ask "HoD room ge route torsi". Switch to ಕನ್ನಡ and ask "ಲೈಬ್ರರಿ ಎಲ್ಲಿದೆ?". Then ask "Emergency exit yavdu?" | A route of 26 m to the HoD Chamber. "ವಿಭಾಗ ಗ್ರಂಥಾಲಯ ಮತ್ತು ವಾಚನಾಲಯ (221) — ಎರಡನೇ ಮಹಡಿ, ಪಶ್ಚಿಮ ಮೆಟ್ಟಿಲು ಹತ್ತಿರ, ನಿಮ್ಮಿಂದ 75 ಮೀಟರ್.". Emergency mode starts |

## Project structure

```text
server.js              Express app: security headers, rate limits, REST API, static hosting, /lib/router.js
db.js                  Data store: MySQL (TiDB) or JSON fallback, live-state cache, SOS outbox
services/router.js     Routing and evacuation engine (UMD; the same file runs in Node and the browser)
data/                  campus-graph.json (Reference Model v1.0) and knowledge-base.json (bw-kb/1)
schema.sql, seed.sql   Database schema; seed generated from the dataset
scripts/               build-seed.js, verify-graph.js, smoke.js
public/                index.html, navigator.html, qr-plaques.html with their CSS and JS,
                       tokens.css and common.js (shared), voice.js, cctv.js, sw.js, manifest.json,
                       icons/, media/hero-poster.svg, fonts/ (Public Sans, Noto Sans Kannada; SIL OFL 1.1)
tests/                 node --test suites: router, voice-intents, client-logic, data, api
docs/                  The approved specification
```

## Before go-live

These items are open verification gates (`docs/07` §9):

- **Floor plans.** The plans are a Reference Model pending a site survey (`docs/08` §7).
- **Placement figures.** These are pending sign-off by the Training & Placement cell (Gate A3).
- **Kannada text.** All Kannada strings are pending review by a native speaker (Gate A7).
- **Campus security number.** It stays hidden until `CAMPUS_SECURITY_PHONE` is set with a confirmed number (Gate A6).
- **Hero video.** No video ships. The start page shows the poster until a cleared clip is added under Gate A8 (`docs/08` §8).

`data/runtime-state.json` (JSON-mode persistence) and `.env` are local files. Never commit them.
