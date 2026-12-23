# Smart Indoor Wayfinding and Safe Emergency Route Planning

BIET Davangere · Department of Computer Science & Engineering · Administrative Block, second floor (from the CAD drawing `Adm-2Flr.pdf`; the ground and first floors are stair/lift pass-throughs until their CAD arrives).

A web app for finding your way on the CSE floor of the Administrative Block and for leaving it safely in an emergency:

- **QR-verified positioning.** 5 printed plaques at the decision points; scanning one opens the navigator at that spot.
- **Dashboard and admin console (v3).** Building statistics, staff seating, room details, timetable ("Is it free?"), announcements, safety assets, knowledge-base edits, a live command map and the Floor Map Studio (calibrate-and-trace).
- **Synthetic Access Demo Block.** A clearly labelled demo building that shows 1:12 ramps and compares standard and step-free routes; BIET's real building has no ramp and gets none.
- **Step-free and crowd-aware routes.** Crowd density changes route costs as `d × (1 + 1.5ρ)`.
- **Bilingual guidance.** Turn-by-turn steps and a voice assistant in English and ಕನ್ನಡ.
- **Live hazards and webcam crowd counting.** The webcam count runs in the browser; video never leaves the device.
- **Emergency mode.** Exits, a designated wait point, shelter-in-place guidance and SOS alerts, which are queued while offline.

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
| D1 Crowd reroute | Open `/navigator.html?qr=G_ENTRANCE` and choose "Class Room A245". Open **CCTV & Hazards** and set CAM-01 to 80 %. Then press **Reset simulation** | Up the Central Staircase, 91 m. After CAM-01 at 80 %: "Rerouted: crowd at 2F — 10'0" Wide Corridor Corr-Ad2", +15 m, outside to Staircase A2d and up it, 106 m. Reset restores the 91 m route |
| D2 No flip-flop | Same start. Set CAM-01 to 60 %, then 65 %, 45 % and 40 % | Stays on the Central Staircase at 60 %; switches to Staircase A2d at 65 %; stays at 45 %; returns at 40 % ("a faster route is clear", −15 m) |
| D3 Webcam | In **CCTV & Hazards**, choose **Start webcam AI** (zone CAM-01, saturation 5) with four people in view; then **Stop** | ρ settles near 80 % and the D1 reroute happens. **Stop** restores CAM-01. Needs a laptop camera and access to the pinned CDNs |
| D4 Fire drill | Open `/navigator.html?from=2F_CLASSROOM_A247_A248` and press **EMERGENCY EXIT**. Toggle **Smoke — Central Staircase (by the Lift)**, then also **Smoke — Staircase A2d (south-west)** | Central Staircase (ground exit), 55 m. After the first smoke: Staircase A2d (ground exit), 82 m. After both: East Staircase (ground exit), 92 m, over the four steps east of the H.O.D suite |
| D5 No safe route | From `2F_CLASSROOM_A247_A248`, toggle **Drill — All 2F Stairs Blocked**, press **EMERGENCY EXIT**, then **Send SOS** | "Go to Designated Wait Point – Corr-Ad1 (pending Gate A4 sign-off)", 19 m. A reference such as `SOS-261222-K7QX`. In live scope the alert appears in the rescue queue |
| D6 Step-free evacuation | Open `/navigator.html?from=2F_CLASSROOM_A245&profile=accessible` and press **EMERGENCY EXIT** | "No step-free exit is reachable from here". Route to the Designated Wait Point, 50 m |
| D7 Voice in two languages | With the start at `G_ENTRANCE`, open the voice assistant and ask "HoD room ge route torsi". Switch to ಕನ್ನಡ and ask "ಲೈಬ್ರರಿ ಎಲ್ಲಿದೆ?". Then ask "Emergency exit yavdu?" | A route of 64 m to H.O.D A239. "ಕೇಂದ್ರ ಗ್ರಂಥಾಲಯ – ಪುಸ್ತಕ ವಿಭಾಗ — ಎರಡನೇ ಮಹಡಿ, ಗ್ರಂಥಾಲಯ ಮೆಟ್ಟಿಲು ಹತ್ತಿರ, ನಿಮ್ಮಿಂದ 103 ಮೀಟರ್.". Emergency mode starts |

## Project structure

```text
server.js              Express app: security headers, rate limits, REST API, static hosting, /lib/router.js
db.js                  Data store: MySQL (TiDB) or JSON fallback, live-state cache, SOS outbox
services/router.js     Routing and evacuation engine (UMD; the same file runs in Node and the browser)
services/platform-*.js v3 platform API (dashboard, staff, rooms, timetable, notices, safety assets, KB edits, Map Studio)
data/                  campus-graph.json (dataset 3.0.0: CSE_BLOCK 2F from Adm-2Flr.pdf + synthetic DEMO_ACCESS_BLOCK),
                       knowledge-base.json (bw-kb/1), platform-seed.json (demo safety pins, sample timetable)
schema.sql, seed.sql   Database schema; seed generated from the dataset
scripts/               build-seed.js, verify-graph.js, smoke.js
public/                index.html, navigator.html, qr-plaques.html, dashboard.html, admin.html with their CSS and JS,
                       tokens.css and common.js (shared), voice.js, cctv.js, sw.js, manifest.json,
                       icons/, media/hero-poster.svg, fonts/ (Public Sans, Noto Sans Kannada; SIL OFL 1.1)
tests/                 node --test suites: router, voice-intents, client-logic, data, api
docs/                  The approved specification
```

## Before go-live

These items are open verification gates (`docs/07` §9):

- **Floor plans.** The second floor comes from `Adm-2Flr.pdf` (scale proof in `docs/03` §5.0). The ground and first floor CAD, the assumed first-floor core link and the plan orientation are open (Gate A1); room numbers and functions await the HoD (Gate A2).
- **Safety sign-offs.** The Designated Wait Point (Gate A4) and Assembly Point A (Gate A5) await the campus safety officer.
- **Placement figures.** These are pending sign-off by the Training & Placement cell (Gate A3).
- **Kannada text.** All Kannada strings are pending review by a native speaker (Gate A7).
- **Campus security number.** It stays hidden until `CAMPUS_SECURITY_PHONE` is set with a confirmed number (Gate A6).
- **Hero video.** No video ships. The start page shows the poster until a cleared clip is added under Gate A8 (`docs/08` §8).

`data/runtime-state.json` (JSON-mode persistence) and `.env` are local files. Never commit them.
