# 01 — Product Requirements Document (PRD)

**Project:** Smart Indoor Wayfinding and Safe Emergency Route Planning
**Institution:** Bapuji Institute of Engineering and Technology (BIET), Davangere, Karnataka
**Scope owner:** Department of Computer Science & Engineering (Administrative Block: the CSE second floor from `Adm-2Flr.pdf`; ground and first floors as stair/lift pass-throughs until their CAD arrives)
**Document status:** DRAFT v1.0 — awaiting approval (Step 1 of the 2-step governance protocol)
**Date:** 2026-12-12
**Related specifications:** `02_SYSTEM_ARCHITECTURE.md`, `03_DATABASE_SCHEMA_AND_GRAPH.md`, `04_API_AND_ROUTING_SPEC.md`, `05_UI_UX_DESIGN_SYSTEM.md`, `06_VOICE_AI_AND_CCTV_SPEC.md`, `07_TEST_PLAN_AND_ACCEPTANCE.md`, `08_DEPLOYMENT_AND_SCALING.md`

> **Governance rule.** Documents 01–08 are the single source of truth. Step 2 code may not add a feature, endpoint, field, file or dependency that these documents do not define. If a gap turns up during implementation, the document is changed first, then the code.

---

## 1. Problem statement

First-time visitors to the CSE department in the Administrative Block (parents at admissions and parent–teacher meetings, guest lecturers, recruiters, exam invigilators, new students) cannot find rooms quickly. Signage is sparse, room numbers do not follow a pattern visitors can guess, and the people they would ask are often in class. Three groups have it worst:

1. **Elderly parents and visitors.** They walk slowly, read small signage with difficulty, and are uncomfortable asking strangers.
2. **Wheelchair users and people who cannot use stairs.** They need step-free routes (ramp, lift). Most directions people give assume stairs.
3. **Everyone, during an emergency.** In a fire or smoke event, occupants need the nearest *safe* exit, not the nearest exit. Lifts must not be used. People who cannot use stairs need a protected refuge and a way to call for rescue.

The product is a web app that needs no installation and runs on any phone or laptop. It gives:

- QR-verified "You Are Here" positioning.
- Turn-by-turn indoor routes that avoid crowds.
- Accessible routing.
- A bilingual English and Kannada voice assistant.
- An emergency evacuation mode with a defined Shelter-in-Place fallback (`NO_SAFE_ROUTE`).

## 2. Goals and non-goals

### 2.1 Goals (Phase 1)

| ID | Goal | Measured by |
|---|---|---|
| G1 | A first-time visitor reaches any mapped destination on the CSE floor without asking anyone | Field trial: ≥ 90% task success, median ≤ 3 min from scanning the entrance QR to arrival (TC-UX-01) |
| G2 | Wheelchair users get only step-free routes | 0 stairs/steps segments in any accessible-profile route (TC-R-02, TC-R-10) |
| G3 | During an emergency, every occupant gets a safe exit route or a defined shelter instruction within 2 s | Route returned in ≤ 2 s, online or offline (TC-E-01…TC-E-09, TC-O-02) |
| G4 | Voice works in English, Kannada and mixed "Kanglish" | ≥ 85% intent accuracy on the 40-utterance corpus in `06` §4.9 (TC-V-01…TC-V-12) |
| G5 | Deployable at zero cost and survives database outages | Runs on Render free tier + TiDB Cloud Starter; works with the DB offline (TC-D-01, TC-D-02) |
| G6 | Adding a building requires data rows only | Adding the test fixture building `TEST_ANNEX` requires 0 code changes (TC-D-05) |

### 2.2 Non-goals (Phase 1)

- Outdoor campus routing between blocks (Phase 2: see `08` §9).
- Continuous positioning (BLE beacons, Wi-Fi RTT, PDR). Position comes from QR scans, manual selection, or tapping the map.
- Integration with real CCTV streams (RTSP/NVR) or the fire-alarm panel. Phase 1 uses **simulated CCTV density sliders** and a **live laptop-webcam AI people counter** as the stand-in for camera analytics.
- User accounts or login for visitors. Only safety officers use a shared admin key (`04` §2.2).
- Replacing emergency services. The SOS feature tells the Campus Rescue Team; the UI always shows national emergency numbers **112** (ERSS), **101** (Fire) and **108** (Ambulance).

## 3. Scope

| In scope (Phase 1) | Detail |
|---|---|
| Building | `CSE_BLOCK`: Ground (`G`), First (`1F`), Second (`2F`) floors |
| Graph | Dataset 3.0.0: `CSE_BLOCK` from the CAD drawing `Adm-2Flr.pdf` (second floor) plus two placeholder levels: 83 navigation nodes, 86 physical segments (172 directed arcs), **5 QR anchors**, 1 refuge (the Designated Wait Point, pending Gate A4), 6 exits (`03` §5); and the synthetic `DEMO_ACCESS_BLOCK` (`03` §10), clearly labelled, which illustrates 1:12 ramps and the step-free profile without inventing anything on BIET's real building |
| Pages | `index.html` (landing), `navigator.html` (map + voice + CCTV/hazard drawer), `qr-plaques.html` (A4 plaque generator), `dashboard.html` (building statistics, v3), `admin.html` (admin console with Map Studio, v3), joined by one top navigation |
| Backend | Node.js + Express REST API, MySQL (TiDB Cloud Starter or local) with automatic JSON fallback |
| Languages | English (`en-IN`), Kannada (`kn-IN`), mixed Kanglish input |
| Devices | Android/iOS phones (Chrome, Safari, Samsung Internet), desktop/laptop (Chrome, Edge, Firefox, Safari) |

## 4. Personas

### P1 — Ramesh, first-time visitor / parent (age 48)
- **Context:** Arrives for a parent–teacher meeting. Has an Android phone with mobile data. Has never been inside the Administrative Block.
- **Goal:** Reach H.O.D A239 or a named classroom such as A245.
- **Pain points:** No idea of the floor layout. Hesitant to download apps. Mixes Kannada and English.
- **Needs:** Scan a QR at the entrance and immediately see a route. Plain-language steps that mention landmarks. Kanglish voice ("HoD room ge route torsi").
- **Success:** Arrives without asking anyone. Never sees a login screen.

### P2 — Savitramma, elderly parent (age 67)
- **Context:** Accompanies a grandchild at admission time. Reduced vision, slow walking pace, gets tired on stairs.
- **Goal:** Reach the Department Office and a washroom. Avoid long stair climbs.
- **Needs:** Large text (≥ 17 px body, 18 px instructions). Spoken guidance in Kannada (TTS). The option to prefer the lift. Big touch targets (≥ 48 px). High-contrast map. ETA based on a slower walking speed (0.8 m/s in the accessible profile).
- **Success:** Uses voice only, without touching small controls.

### P3 — Imran, wheelchair user (student, age 20)
- **Context:** Daily user. Needs step-free routes. On 2F the passage to the Aryabhata Seminar Hall (3 steps) and the east corridor (4 steps) are not step-free; the ground floor is not drawn yet (CAD pending).
- **Goal:** Reach Class Room A245 on 2F from the Ground Entrance.
- **Needs:** An **Accessible profile** that never routes over stairs or steps. Lift routing. A clear statement when no accessible route exists (e.g., lift out of service). In an emergency on an upper floor, direction to the Designated Wait Point plus one-tap SOS.
- **Success:** 100% of suggested routes are step-free. Emergency guidance never suggests the lift.

### P4 — Ananya, first-year student (age 18)
- **Context:** Week 1 of semester. Timetable lists "A245", "A247 & A248", "Aryabhata Seminar Hall".
- **Goal:** Find classrooms and halls between back-to-back classes. Avoid crowded corridors and staircases at changeover.
- **Needs:** Fast search. Crowd-aware routing that is on by default. Voice ("Where is classroom A241?"). Placement information on demand ("What is the placement of this college?").
- **Success:** Finds a room in under 30 s from opening the app.

### P5 — Dr. Kavya, faculty member (age 39)
- **Context:** Guides guest lecturers and invigilators. Prints QR plaques for the department. Demonstrates the system to visitors.
- **Goal:** Print and install QR plaques, share deep links ("meet me at the Aryabhata Seminar Hall"), and run demos.
- **Needs:** A printable A4 plaque generator. Deep links with `?to=` that open a route straight away. A demo mode with webcam AI and hazard toggles that do **not** affect other users.
- **Success:** Prints the full plaque set in one session. Demos cannot disturb live users.

### P6 — Mr. Prakash, campus safety officer (age 52)
- **Context:** Responsible for evacuation drills and incident response.
- **Goal:** During an incident, mark blocked corridors, stairs and exits, see crowd levels, and receive SOS alerts with exact locations.
- **Needs:** An admin-key-protected **Live Control** that persists hazards for **all** users. A rescue-alert queue with floor, room and coordinates. Alerts must not be lost if the database is temporarily down.
- **Success:** A hazard set by the officer changes every user's evacuation route within 10 s. Every SOS is recorded.

## 5. Key user journeys

| ID | Journey | Persona | Flow summary | Primary tests |
|---|---|---|---|---|
| J1 | QR entry → HoD | P1 | Scans the plaque at the Ground Entrance → `navigator.html?qr=G_ENTRANCE` → pulsing "You Are Here (QR Verified)" → searches "HoD" → route up the Central Staircase → arrives at H.O.D A239 (63.9 m) | TC-Q-01, TC-R-05 |
| J2 | Step-free to a 2F classroom | P3 | Accessible profile on → destination A245 → lift G→2F → Corr-Ad1, Corr-Ad2, Corr-Ad4, Corr-Ad5 → Class Room A245 (111 m) | TC-R-02 |
| J3 | Kanglish voice | P1, P2 | Mic → "Staff room ellide?" → nearest staff room resolved (Staff A238, 64 m) → spoken reply in Kannada if a `kn-IN` voice exists, otherwise English | TC-V-02 |
| J4 | Crowd reroute | P4 | Route uses the Central Staircase → CAM-01 (Corr-Ad2) density rises to 0.8 → automatic reroute outside to Staircase A2d (+15 m), announced by toast + voice | TC-C-02 |
| J5 | Fire evacuation | All | EMERGENCY EXIT button → nearest safe exit, lifts excluded, stairs only downward, hazards avoided | TC-E-01…TC-E-04 |
| J6 | No safe route | P3, any | All exits unreachable or no accessible exit → `NO_SAFE_ROUTE` → route to the Designated Wait Point on the same floor, or shelter-in-place card → one-tap SOS | TC-E-05…TC-E-08 |
| J7 | Plaque printing | P5 | `qr-plaques.html` → choose floors → print A4 plaques; warning if printed from a localhost origin | TC-P-01, TC-P-02 |
| J8 | Live incident control | P6 | Enter admin key → toggle "Smoke — Central Staircase (by the Lift)" → all clients poll `/api/status` → evacuation routes update | TC-A-01, TC-A-02 |

## 6. Functional requirements

Priority uses MoSCoW: **M** = Must, **S** = Should, **C** = Could. Every *Must* requirement has at least one test case in `07`.

### 6.1 Landing page — `public/index.html` (FR-L)

| ID | Requirement | Pri |
|---|---|---|
| FR-L-01 | Slim navy top bar: identity "BIET · CSE Wayfinding", EN/ಕನ್ನಡ switch and one primary "Open map →". No other buttons | M |
| FR-L-02 | Two-column hero over a muted, autoplaying, looping, `playsinline` background `<video>`, a `poster` and a deep slate-navy scrim (alpha 0.92). Video is skipped with reduced motion or Save-Data; the poster always renders (`05` §7.2) | M |
| FR-L-03 | Hero search: type a room name, number or alias (EN or KN) and open its route (`navigator.html?to=<code>`); category chips; an "Emergency? Find the nearest exit" button (`?emergency=1`); and a live route preview from the Ground Entrance with four sample 2F destinations (`?from=G_ENTRANCE&to=<code>`) | M |
| FR-L-04 | Interactive 2.5D floor-stack explorer (G, 1F, 2F) drawn from `/api/graph`, with a floor panel listing each room and its walking distance from the Main Entrance, each opening that route. "Open this floor" → `navigator.html?floor=<code>`. Fully keyboard operable | M |
| FR-L-05 | Three plain benefit cards: step-free routes, English and ಕನ್ನಡ voice, the safest way out in an emergency. Visitor pages carry no QR counts, demo shortcuts or system data | M |
| FR-L-06 | Navy footer: institution, emergency numbers 112 / 101 / 108, links (Open map, Emergency exit), a small staff link to the plaques page, and the app version (`v2.0.1`) in the bottom line | M |

### 6.2 Navigator map — `public/navigator.html` (FR-M)

| ID | Requirement | Pri |
|---|---|---|
| FR-M-01 | Interactive inline-SVG architectural floor plan generated from data (`floors.plan_json` + nodes). Walls, door openings with swing arcs, stairs, lift, ramp, service-space hatching, labels (`05` §8) | M |
| FR-M-02 | Pan and zoom: pointer drag, wheel or trackpad, pinch on touch, double-tap zoom, +/− buttons, "Fit floor", "Fit route". Zoom range 0.5×–6× of floor-fit | M |
| FR-M-03 | Floor switcher pills `G`, `1F`, `2F` (48 × 48 px minimum). Active floor shown with an ink-filled pill; floors on the current route marked with a route-colour dot | M |
| FR-M-04 | Mobile (< 900 px): full-viewport map (`100dvh`), floating floor pills, 56 px voice mic FAB, persistent top-right **EMERGENCY EXIT** button, draggable bottom sheet with three snap points (peek / half / full) | M |
| FR-M-05 | Desktop (≥ 900 px): 56 px top utility bar, 390 px left control sidebar, SVG canvas, floating Turn-by-Turn & Audio Guidance card | M |
| FR-M-06 | On portrait phones the plan is rotated 90° so the long corridor runs top-to-bottom. Labels stay upright and the north arrow stays correct (`05` §8.6) | M |
| FR-M-07 | Destination search with type-ahead over names, room numbers and aliases (English, Kanglish and Kannada script), grouped by floor, keyboard navigable | M |
| FR-M-08 | Tapping a room on the map selects it as the destination and shows a place card (name, room no., floor, "Route here") | M |
| FR-M-09 | Route display: casing + coloured line by profile (standard = cobalt, accessible = teal, evacuation = exit green). Animated direction chevrons are disabled under reduced motion. Start and end pins. Floor-change markers at stairs and lift | M |
| FR-M-10 | Turn-by-turn list with landmark phrasing, floor changes, distance and ETA. Steps can be tapped to zoom to that step | M |
| FR-M-11 | Audio guidance: "Speak steps" reads the current instruction through TTS. Next/previous step controls | M |
| FR-M-12 | Profile toggle: **Standard** / **Accessible (step-free)**. Toggle "Avoid crowds" (default ON) | M |
| FR-M-13 | Live status polling (`GET /api/status`) every 10 s while the page is visible, 2 s in emergency mode. Crowd overlays and hazards re-render. Active route recomputed when state changes | M |

### 6.3 Routing (FR-R)

| ID | Requirement | Pri |
|---|---|---|
| FR-R-01 | Crowd-weighted Dijkstra with `W_eff = distance × (1 + 1.5 × crowd_density)` (`04` §6) | M |
| FR-R-02 | Accessible profile excludes `STAIRS` and `STEPS` segments and nodes flagged `is_accessible = 0` | M |
| FR-R-03 | Blocked segments and nodes (hazards) are always excluded | M |
| FR-R-04 | Non-transit nodes (rooms, exits, refuges, washrooms) are only route endpoints, never pass-through points | M |
| FR-R-05 | Deterministic results: identical input gives an identical route (tie-break rules `04` §6.7) | M |
| FR-R-06 | `NO_ROUTE` with a reason (e.g., `NO_ACCESSIBLE_PATH`) instead of an error when no path exists | M |
| FR-R-07 | Server computes routes. If the API is unreachable or slow (> 4 s), the client computes the same route locally with the same isomorphic router module and the cached graph (`02` §6) | M |
| FR-R-08 | Reroute notice when a recomputed route changes: toast + optional voice, e.g., "Rerouted: crowd at 2F — 10'0" Wide Corridor Corr-Ad2. Via Staircase A2d, +15 m" | M |

### 6.4 QR positioning (FR-Q)

| ID | Requirement | Pri |
|---|---|---|
| FR-Q-01 | Deep link `navigator.html?qr=<CODE>` validates the code against QR anchors (or refuge nodes, for the optional SOS plaque), sets the start, switches to its floor, centres it, and shows a pulsing "You Are Here (QR Verified)" radar | M |
| FR-Q-02 | Unknown or non-anchor codes show a non-blocking error with a location picker. They never crash the page | M |
| FR-Q-03 | In-app camera scanner modal (`html5-qrcode`, loaded only on demand) accepts (a) same-scheme navigator URLs with `qr` param, (b) bare anchor codes. Every other payload is rejected as "Not a BIET wayfinding QR" (anti-phishing) | M |
| FR-Q-04 | Manual fallback when the camera is denied or unavailable: code entry + grouped location list | M |
| FR-Q-05 | `?from=<code>` sets the start as "Manually selected" (no QR-verified badge) | M |
| FR-Q-06 | All QR content and API calls resolve via `window.location.origin` and relative paths. No hostnames in code | M |
| FR-Q-07 | `?to=` survives a QR scan (`?qr=X&to=Y`, or a scan inside the app while a destination is set): the route is drawn at once (`04` §8) | M |
| FR-Q-08 | Share "I am here" and "Meet me here" links by WhatsApp, SMS, copy and the system share sheet (`04` §8.5) | S |

### 6.5 Voice assistant — `public/voice.js` (FR-V)

| ID | Requirement | Pri |
|---|---|---|
| FR-V-01 | Speech-to-text through the Web Speech API in `en-IN` or `kn-IN` (user-selectable chip; default from `navigator.language`) | M |
| FR-V-02 | Text-to-speech through `speechSynthesis`: `kn-IN` voice if installed, else `en-IN`, else default English. Spoken text always mirrored on screen | M |
| FR-V-03 | Typed text fallback box, always available, using the same intent engine | M |
| FR-V-04 | Fuzzy intent engine for English, Kannada script and romanized Kanglish (`06` §4): navigate, where-is, emergency exit, accessibility toggle, placement/campus info, floor info, SOS, stop/repeat/help | M |
| FR-V-05 | Room-number understanding: digits, Kannada numerals (೧೨೩), English and Kannada number words (`06` §4.6) | M |
| FR-V-06 | Placement knowledge answers from `data/knowledge-base.json`, with provenance shown on screen (`06` §5) | M |
| FR-V-07 | Ambiguous queries (e.g., "CSE lab") resolve to the nearest match by route cost and offer alternatives as chips | M |

### 6.6 CCTV AI & hazard control drawer — `public/cctv.js` (FR-C)

| ID | Requirement | Pri |
|---|---|---|
| FR-C-01 | Live laptop-webcam AI people counter: `@tensorflow/tfjs` + `@tensorflow-models/coco-ssd` loaded only when the user taps "Start webcam AI". Draws person bounding boxes. Headcount smoothed and mapped to the selected camera zone's density | M |
| FR-C-02 | Simulated CCTV density sliders `CAM-01`…`CAM-04` (0–100%) that change routing in real time | M |
| FR-C-03 | Hazard toggles: smoke/fire per staircase core, corridor zones, exit blocked, lift out of service (`03` §9 presets) | M |
| FR-C-04 | **Simulation scope by default:** drawer changes apply only to this browser (sent as request-scoped overrides). Shown by a "SIMULATION — only you see this" ribbon | M |
| FR-C-05 | **Live scope** with admin key: changes persist on the server and apply to every user. Shown by a crimson "LIVE CONTROL" ribbon | M |
| FR-C-06 | Webcam frames are processed on-device only. No image or video leaves the browser | M |

### 6.7 Emergency (FR-E)

| ID | Requirement | Pri |
|---|---|---|
| FR-E-01 | Persistent **EMERGENCY EXIT** button (mobile top-right; desktop top bar) reachable in one tap from any state | M |
| FR-E-02 | Evacuation route to the nearest reachable exit by `W_eff`. Lifts excluded. Stairs traversed **downward only**. Hazards excluded | M |
| FR-E-03 | Accessible evacuation: only accessible exits. On upper floors this yields `NO_SAFE_ROUTE` + refuge (assisted evacuation) | M |
| FR-E-04 | `NO_SAFE_ROUTE` fallback: nearest reachable refuge **on the same or a lower floor**; otherwise shelter-in-place at the current location, with the protocol card (`04` §7.6) | M |
| FR-E-05 | One-tap SOS → `POST /api/rescue-alerts` with node, floor, coordinates, needs and message. Reference number shown. Queued offline and retried | M |
| FR-E-06 | Emergency screen shows 112 / 101 / 108 as `tel:` links and the configured campus security number if set | M |
| FR-E-07 | Emergency UI: exit-green route, crimson hazards, "Do not use lifts" banner, large-type instructions, auto-advance TTS when audio is enabled | M |
| FR-E-08 | At the exit: one short status title ("At Safe Exit · Assembly Point A"), the full instruction once inside the card, and a single green "✓ I am safe — exit emergency mode" button | M |

### 6.8 Safety officer / admin (FR-A)

| ID | Requirement | Pri |
|---|---|---|
| FR-A-01 | Admin key entry in the drawer (stored in `sessionStorage` only), validated through `GET /api/admin/verify` | M |
| FR-A-02 | Persist hazards (`PUT /api/hazards`), clear hazards (`DELETE /api/hazards`), set CCTV density (`PUT /api/cctv/:feedCode`) | M |
| FR-A-03 | Rescue alert queue: list OPEN/ACKNOWLEDGED alerts, acknowledge, resolve (`GET`/`PATCH /api/rescue-alerts`) | M |
| FR-A-04 | Admin endpoints disabled (HTTP 503 `ADMIN_DISABLED`) when `ADMIN_API_KEY` is not configured | M |

### 6.9 QR plaque generator — `public/qr-plaques.html` (FR-P)

| ID | Requirement | Pri |
|---|---|---|
| FR-P-01 | One print-ready A4 portrait plaque per QR anchor, generated from `/api/graph`. Each has a BIET CSE header band, location name, floor badge, 80 mm QR (error-correction H) encoding `${origin}/navigator.html?qr=${code}`, bilingual scan instruction, mini "You Are Here" floor plan, emergency strip, and node code | M |
| FR-P-02 | Filters: building (demo buildings separate), floor(s), select all/none, an unchecked "Include Refuge / Wait Point SOS plaque" toggle, and an installer index page (checklist of code, location, mounting note). Default set for `CSE_BLOCK`: 5 plaques | M |
| FR-P-03 | Warning banner and print confirmation when the origin is `localhost`, `127.0.0.1`, `*.local`, or a private IPv4 range | M |
| FR-P-04 | Optional "Base URL override" field (defaults to `window.location.origin`), for printing production plaques from a staging deployment | S |

### 6.10 PWA and offline (FR-O)

| ID | Requirement | Pri |
|---|---|---|
| FR-O-01 | `public/manifest.json` (name, short_name, icons 192/512 + maskable, `start_url` `/navigator.html?source=pwa`, `display: standalone`, theme colour) | M |
| FR-O-02 | Service worker `public/sw.js`: pre-caches the app shell, caches `/api/graph` (stale-while-revalidate), never caches POST or admin responses | M |
| FR-O-03 | Offline: map, search, routing and evacuation work from the cache. SOS queued and sent on reconnect. An "Offline — showing last known hazards" banner appears | M |

### 6.11 Data and expansion (FR-D)

| ID | Requirement | Pri |
|---|---|---|
| FR-D-01 | All building data keyed by `building_id`. A new building requires only rows in `buildings`, `floors`, `nodes`, `edges`, `cctv_feeds` | M |
| FR-D-02 | `data/campus-graph.json` is the canonical dataset. `seed.sql` is generated from it. `npm run verify:data` fails on drift | M |
| FR-D-03 | Dual-mode persistence: MySQL when reachable, else JSON/in-memory with an identical dataset. The mode is reported by `/api/health` | M |

### 6.12 Platform (v3.0.0, FR-X)

| ID | Requirement | Pri |
|---|---|---|
| FR-X-01 | Dashboard (`dashboard.html`): floors mapped vs pending, per-floor table, room types, staff rooms with faculty, exits / accessible exits / stairs / lifts / validated ramps / refuges / anchors, safety assets; live strip (hazards, SOS counts only, CCTV levels, classes in session vs free rooms, data source, `graph_version`); printable A4 report; all numbers from `GET /api/dashboard`; demo buildings never mixed into real counts (`05` §14.2) | M |
| FR-X-02 | Admin console (`admin.html`) behind `X-Admin-Key` (session only), with the tabs of `05` §14.3 | M |
| FR-X-03 | Staff seating with CSV template, import preview and export; reflected in navigator search, the room sheet and voice "Where is <teacher>?" | M |
| FR-X-04 | Room details and aliases that never change `graph_version` or QR URLs | M |
| FR-X-05 | Timetable with "In Session" / "Available Now" pills and voice "Is <room> free?" / "Find an empty classroom"; the shipped sample schedule is tagged as a sample | M |
| FR-X-06 | Bilingual announcements shown below the emergency and incident banners | S |
| FR-X-07 | Safety assets (extinguisher, hose reel, first aid) on their own layer; demo locations labelled "pending survey"; always on in emergency | S |
| FR-X-08 | Knowledge-base editor that keeps each entry's provenance | S |
| FR-X-09 | Live command map: hazards with confirmation, CCTV, SOS pins with timers and Ack/Resolve/Cancel | M |
| FR-X-10 | Floor Map Studio: import PDF/DXF/SVG/PNG/JPEG, 2-point calibration, trace nodes/edges/rooms with 1:12 ramp indicator, V01–V20 pre-flight, draft/publish/revert/delete/export; published maps survive restarts | M |
| FR-X-11 | `DEMO_ACCESS_BLOCK` with building switcher, "SYNTHETIC DEMO" banner and the "Compare Standard vs. Step-Free" card | M |
| FR-X-12 | Smoke-spread simulation in the CCTV drawer (simulation scope only) | S |
| FR-X-13 | Unified top navigation on all five pages, without overflow at 320–412 px | M |

## 7. Non-functional requirements

| ID | Category | Requirement | Verification |
|---|---|---|---|
| NFR-01 | Performance | Server route computation ≤ 20 ms p95 for the 42-node graph. API p95 ≤ 300 ms (warm instance) | TC-NF-01 |
| NFR-02 | Performance | Landing LCP ≤ 2.5 s, navigator interactive ≤ 3.5 s on a mid-range Android over 4G (Lighthouse mobile profile). Initial JS ≤ 120 KB gzip, excluding on-demand TF.js and QR libraries | TC-NF-02 |
| NFR-03 | Resilience | App fully functional with MySQL unreachable (JSON mode). Render cold start (≈ 50 s) does not block evacuation thanks to client-side routing | TC-D-01, TC-O-02 |
| NFR-04 | Accessibility | WCAG 2.2 AA: contrast (`05` §3.4), keyboard operation, visible focus, ARIA live regions for route updates, ≥ 48 × 48 px targets, reduced-motion support, no colour-only signalling | TC-AX-01…05 |
| NFR-05 | Security | Admin key compared in constant time. Per-IP rate limits on route computation, SOS and failed admin keys, set so that they never cut off live hazard data, on-device routing or the correct admin key for people who share a campus IP (`04` §2.3). Strict CSP. No secrets in client code. Input validation on every endpoint | TC-S-01…04 |
| NFR-06 | Privacy | No visitor accounts or tracking cookies. Webcam inference on-device only. SOS stores location + optional message only. The STT disclosure states that browser speech services may process audio in the cloud (`06` §3.4) | TC-S-05 |
| NFR-07 | Portability | Zero hostnames in code. Origin-relative URLs. Same build runs on `localhost`, `*.onrender.com`, and `wayfinding.bietdvg.edu` | TC-Q-06 |
| NFR-08 | Localization | All UI strings and spoken templates in `en` and `kn`. Kannada strings reviewed by a native-speaking faculty member before go-live | TC-V-12, Gate A7 |
| NFR-09 | Maintainability | No `TODO`/placeholder code. Graph and seed verifiers in CI. Isomorphic router covered by unit tests (`node --test`) | TC-D-03 |
| NFR-10 | Compatibility | Last 2 versions of Chrome, Edge, Firefox, Safari; Samsung Internet ≥ 23; iOS Safari ≥ 16.4. Voice STT degrades gracefully to text where unsupported (e.g., Firefox) | TC-V-10 |
| NFR-11 | Observability | `GET /api/health` (DB mode, version, uptime). Structured JSON logs. Rescue alerts logged at `warn` level | TC-D-04 |
| NFR-12 | Data integrity | Rescue alerts never silently dropped: if a MySQL write fails, the alert goes to an in-memory outbox retried every 15 s, and the response flags `persisted: "memory"` | TC-E-10 |

## 8. Phase 1 SRS alignment (traceability)

The left column restates the Phase 1 SRS clauses as given in the project brief. If the department's formal SRS uses different clause numbers, only the left column changes. Requirement IDs stay stable.

| SRS clause (from brief) | Satisfied by | Spec |
|---|---|---|
| SRS-01 Frontend: semantic HTML5, vanilla CSS3 (variables, Grid/Flexbox, media queries, no CSS frameworks), vanilla ES6+, inline SVG plans | FR-M-01, NFR-02 | `05`, `02` §4 |
| SRS-02 Backend: Node.js + Express REST API (`server.js`) | FR-R-*, FR-A-* | `02` §5, `04` |
| SRS-03 Database: MySQL via `mysql2/promise` with TLS for TiDB Cloud Starter and local MySQL; `schema.sql`, `seed.sql` | FR-D-02, FR-D-03 | `03` §3–4, `08` §3 |
| SRS-04 Dual-mode resilience (`db.js`) with identical dataset fallback | FR-D-03, NFR-03 | `02` §5.3 |
| SRS-05 Building modularity by `building_id`; no routing-engine changes for new blocks | FR-D-01 | `02` §8, `08` §9 |
| SRS-06 Origin-relative URLs for domain migration | FR-Q-06, NFR-07 | `02` §9 |
| SRS-07 `render.yaml`, `.env.example`, `manifest.json` | FR-O-01 | `08` §2, §5 |
| SRS-08 Swiss architectural design language, banned patterns, palette | NFR-04 | `05` |
| SRS-09 Mobile and desktop layouts; 48 px targets | FR-M-04, FR-M-05 | `05` §6 |
| SRS-10 Three pages: landing, navigator, plaques | FR-L-*, FR-M-*, FR-P-* | `05` §7 |
| SRS-11 QR deep links + camera scanner + manual fallback | FR-Q-* | `04` §8 |
| SRS-12 Bilingual voice (STT/TTS) with Kanglish | FR-V-* | `06` §2–4 |
| SRS-13 Placement knowledge base | FR-V-06 | `06` §5 |
| SRS-14 Webcam AI people counter + simulated CCTV sliders | FR-C-01, FR-C-02 | `06` §6–7 |
| SRS-15 Fire/smoke & exit blockers, `NO_SAFE_ROUTE`, SOS dispatch | FR-C-03, FR-E-* | `04` §7 |
| SRS-16 Printable A4 QR plaques via `qrcode` CDN | FR-P-* | `05` §7.4, `08` §6 |
| SRS-17 Free deployment (Render + TiDB) | G5 | `08` |

## 9. Assumptions and verification gates (anti-hallucination register)

Facts that cannot be verified from this repository are **data with provenance**, not truths. Each gate must be signed off before public launch (Release criterion RC-6).

| Gate | Assumption in dataset 2.0.0 | Owner who verifies | Where it lives |
|---|---|---|---|
| A1 | 2F geometry is extracted from `Adm-2Flr.pdf` (one uniform scale, 0.1604 m per PDF point, within ±0.41 % of the two 10'0" widths and four of five printed areas). Open on site: the `G`/`1F` layouts (placeholders hold only the stacked cores; the lift–Central Staircase lobbies on 1F and G are assumed); the outdoor links between ground exits (estimated lengths); the height and direction of the two flights of steps (passage and east corridor; modelled as not step-free); whether the library and the north wing really have no 2F corridor door (the drawing shows none); door swing sides; true north (no north arrow) | BIET Estate / Civil maintenance + CSE project team (site survey, `08` §7) | `data/campus-graph.json` → `floors.plan_json`, node `x,y`, `OUTDOOR` and `STEPS` edges |
| A2 | Room numbers and names exactly as printed in `Adm-2Flr.pdf` (A238–A248, `Semr-Adm`, Store A 242). The east wing (both H.O.D rooms, the two CLASS ROOMs, STAFF, G.TOILET/L.TOILET, Drawing Hall), IGNOU, the library and the five Staff cubicles have no printed numbers and keep `room_no = NULL` | HoD, CSE | `nodes.room_no`, `nodes.name` |
| A3 | 2026 placement figures: 639 placed, 54 drives, 180+ recruiters, ₹40 LPA highest, ₹5.54 LPA average, 184 CSE offers (TCS, Cognizant, Infosys, LTIMindtree, HashedIn, IBM, Deloitte, KPMG, Mercedes-Benz), T&P Dean Dr. Nirmala C R. **Supplied by the project owner; marked "pending T&P sign-off" until confirmed** | Training & Placement Cell | `data/knowledge-base.json` (`provenance` block) |
| A4 | The Designated Wait Point in Corr-Ad1 beside the Central Staircase is a suitable area of rescue assistance, and its protocol wording (`04` §7.6) is approved | Campus fire/safety officer | `nodes.is_refuge`, `03` §5.8 |
| A5 | Assembly Point A (to be designated) | Campus safety officer | `buildings.assembly_point` |
| A6 | Campus security phone number. **Not invented**: empty by default, configured through `CAMPUS_SECURITY_PHONE` | Campus administration | env var |
| A7 | Kannada UI and voice strings | Native-speaking faculty reviewer | `I18N` dictionary in `public/common.js`, voice templates in `public/voice.js`, instruction templates in `services/router.js` |
| A8 | Hero background video source licence (CC0 or equivalent) and availability | Project team | `landing.js` `HERO_VIDEO_SOURCES`, `08` §8 |
| A9 | Domain `wayfinding.bietdvg.edu` is available and a DNS CNAME can be added | BIET IT administrator | `08` §4 |

## 10. Success metrics (post-launch)

| Metric | Target (first 60 days) | Source |
|---|---|---|
| QR plaque scans per week (navigator opened with a valid `?qr=`) | ≥ 200 during admission season | `qr_open` server log lines, which hold only the anchor code (`02` §13), counted weekly (`08` §3.7) |
| Route success (route requested → arrival step reached) | ≥ 80% | Moderated field sessions run like TC-UX-01 (`08` §3.7). Phase 1 collects no client analytics |
| Accessible-route violations | 0 | Automated graph check + user reports |
| Evacuation-drill time to exit (drill groups using the app vs. not) | No worse than control; target −10% | Safety officer drill report |
| Voice intent accuracy (field sample, 100 utterances) | ≥ 80% | Moderated field session: the tester notes each request and how the app understood it. The app stores no transcripts (`06` §3.4) |

## 11. Release criteria (Phase 1 Definition of Done)

- **RC-1** All *Must* FRs implemented. All `07` test cases with priority P0 pass. No P1 failures open.
- **RC-2** `npm test`, `npm run verify:data`, `npm run verify:graph` pass.
- **RC-3** Lighthouse (mobile): Performance ≥ 85, Accessibility ≥ 95, Best Practices ≥ 95 on landing and navigator.
- **RC-4** Deployed on Render with TiDB. `/api/health` reports `db_mode: "mysql"`. Fallback verified by revoking DB credentials in staging.
- **RC-5** The 5 default plaques (plus the Wait Point SOS plaque once Gate A4 is signed) printed from the production origin. Every plaque scanned on Android and iOS during the installation walk (`08` §6.4).
- **RC-6** Verification gates A1–A9 signed off, or explicitly waived in writing by the HoD for a pilot.

## 12. Glossary

| Term | Meaning |
|---|---|
| Node | A navigation point: room door point, corridor junction, stair landing, lift lobby, exit, refuge |
| Segment / edge | Undirected physical connection between two nodes. The router expands each into two directed arcs |
| QR anchor | Node with a printed plaque. Scanning it sets a verified position |
| Refuge (area of rescue assistance) | Fire-rated room where people who cannot use stairs wait for assisted evacuation |
| `W_eff` | Effective (crowd-weighted) edge cost used by Dijkstra |
| `NO_SAFE_ROUTE` | Evacuation outcome when no exit is reachable under emergency constraints. Triggers refuge or shelter-in-place |
| Kanglish | Mixed Kannada–English speech or text, e.g., "HoD room ge route torsi" |
| Simulation scope | Drawer changes applied only to the current browser session |
| Live scope | Admin-key-authorised changes persisted server-side for all users |
