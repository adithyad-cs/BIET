# 07 — Test Plan and Acceptance Criteria

**Status:** v3.0 (app 3.0.0, dataset 3.0.0) · **Date:** 2026-12-23
**Depends on:** `01`–`06` · **Verifies:** every FR and NFR in `01`, the contracts in `02`–`06`, and the release criteria RC-1…RC-6 (`01` §11)

---

## 1. Purpose and scope

This plan defines how the Step 2 build is proven correct before release. Every expected value in this document was computed with the reference build on the canonical dataset (dataset 2.0.0 from `Adm-2Flr.pdf`, `03` §5 and §8), or is quoted from a section of `03`–`06` that was. A test that fails here means the build is wrong, or the spec is wrong and must be corrected first. Nobody may change an expected value just to make a test pass.

In scope: routing and evacuation, QR entry, the navigator UI, voice and the knowledge base, webcam and simulated CCTV, admin and SOS flows, plaques, offline and PWA behaviour, accessibility, security, privacy, performance and deployment.

Out of scope for Phase 1: outdoor routing (`08` §9), certified people counting (`06` §6.1), and load testing beyond the budgets in §6.12.

## 2. Strategy

### 2.1 Test levels

| Level | Code | Tooling | Runs |
|---|---|---|---|
| Unit | U | Node's built-in `node --test`, no test framework dependency (`02` AP-7). Files: `tests/router.test.js`, `tests/voice-intents.test.js`, `tests/client-logic.test.js`, `tests/data.test.js` | `npm test`, every commit (CI) |
| API / integration | A | `tests/api.test.js`: `createApp({ dataset })` from `server.js` on an ephemeral port in JSON mode, called with the built-in `fetch` | `npm test`, every commit |
| Data verification | DV | `npm run verify:graph` (rules V01–V20, `03` §7) and `npm run verify:data` (regenerated `seed.sql` equals the committed one) | Every commit |
| Manual scripted | M | A written script per test case, run in real browsers on the devices of §3. Results go into the test report (§11) | Each release candidate |
| Field | F | On site in the Administrative Block with printed plaques and real users | Before go-live |

### 2.2 Priorities

| Priority | Meaning | Release rule (`01` RC-1) |
|---|---|---|
| **P0** | Safety, correctness or a release-blocking requirement | Must pass |
| **P1** | Important quality requirement | No failures open at release |
| **P2** | Desirable | Tracked; may ship with a recorded known issue |

### 2.3 Determinism

- Routing is deterministic (`04` §6.7), so routing expectations are exact values. Distances are compared to 1 decimal place and costs to 2.
- Property tests use a seeded pseudo-random generator (mulberry32, seed `20261212`), so a failing case can be replayed.
- Voice tests inject `ctx.now` (`06` §8). No test depends on the wall clock, the network or a speech engine.

## 3. Environments and devices

| Environment | Purpose | Notes |
|---|---|---|
| Local | Unit, API, DV | Node 24 LTS (`08` §1). `npm install && npm test` with no database: JSON mode |
| Local + MySQL 8 | TC-D-02 against MySQL | `DB_MODE=mysql`, local MySQL 8.4 container on `127.0.0.1` with `MYSQL_SSL=false` (`08` §1.7); the CI `mysql` job does the same (`08` §1.5) |
| Staging (Render + TiDB Cloud Starter) | M, A against the deployed build, TC-D-02, TC-NF-01 | Same `render.yaml` as production, separate TiDB database (`08` §3) |
| Production | Smoke checks after deploy, F | `08` §3.6 |

**Device and browser matrix** (NFR-10):

| Class | Device examples | Browsers |
|---|---|---|
| Android low-end | 3 GB RAM, Android 11+ | Chrome (latest 2), Samsung Internet ≥ 23 |
| Android mid-range | 6 GB RAM, Android 13+ | Chrome (latest 2) |
| iPhone | iOS 16.4+ | Safari |
| Laptop | Windows 11 and macOS with webcam | Chrome, Edge, Firefox, Safari (latest 2) |

Firefox is in the matrix to prove the typed fallback when speech recognition is missing (TC-V-10).

## 4. Test data and fixtures

| Fixture | Content | Used by |
|---|---|---|
| Canonical dataset | `data/campus-graph.json` 3.0.0: `CSE_BLOCK` from `Adm-2Flr.pdf` (83 nodes, 86 segments, 5 QR anchors, 4 feeds, 11 presets) and the synthetic `DEMO_ACCESS_BLOCK` (62 nodes, 67 segments, 6 QR anchors, 1 feed, 3 presets, `03` §10) | All |
| Platform seed | `data/platform-seed.json`: 12 safety assets (6 on `CSE_BLOCK` 2F, 6 on the demo block, all `PENDING_SURVEY`) and 16 sample timetable sessions (`03` §11.3) | TC-PL-* |
| Platform clock | Wednesday 2026-12-23 10:15 Asia/Kolkata (`2026-12-23T04:45:00Z`) for every timetable assertion | TC-PL-06, TC-V-13 |
| Hazard presets | The 11 presets of `03` §9 | TC-E-*, TC-C-*, TC-A-01 |
| Reference states | none · CAM-01 = 0.8 · CAM-01 = 0.8 + CAM-04 = 0.8 · SMOKE_STAIRS_C · LIFT_OUT · DRILL_ALL_2F_STAIRS | TC-R-08, TC-E-* |
| Voice corpus | 40 utterances (`06` §4.9.1) and set S, 34 checks (`06` §4.9.2) | TC-V-01, TC-V-12 |
| `TEST_ANNEX` | A minimal second building defined inside `tests/data.test.js` that satisfies V01–V20: 2 floors with their own plan outline and spaces; 11 nodes (G: entrance, exit, lobby, stairs, lift, classroom; 1F: lobby, stairs, lift, refuge, classroom); 11 segments; 1 feed; every code prefixed `TA_` | TC-D-05 |
| Knowledge base | `data/knowledge-base.json` v1.0 (`06` §5.5) | TC-V-08, TC-D-06 |
| Demo URLs | `navigator.html?qr=G_ENTRANCE`, `?from=2F_CLASSROOM_A247_A248`, `?from=2F_CLASSROOM_A245&profile=accessible` (rooms are not QR anchors, `03` §5.7) | M cases |

## 5. Entry and exit criteria

**Entry** (a release candidate may be tested when): CI is green (`npm test`, `npm run verify:graph`, `npm run verify:data`); the build is deployed to staging; the gates register (§9) lists the status of every gate.

**Exit** (the candidate may be released when): every P0 test passes; no P1 failure is open; RC-1…RC-6 have evidence (§10); the test report (§11) is signed by the project lead.

## 6. Test cases

Columns: **P** priority (§2.2), **L** level (§2.1). Distances are `distance_m`, costs are `cost` (`04` §6.10). "Standard" and "accessible" are the routing profiles.

### 6.1 Routing (TC-R)

| ID | P | L | Covers | Setup and steps | Expected result |
|---|---|---|---|---|---|
| TC-R-01 | P0 | U | FR-D-02, `03` §5 | Load `data/campus-graph.json` with `createGraph` | `CSE_BLOCK`: 83 nodes (G 7, 1F 6, 2F 70), 86 segments, 172 arcs, exactly 5 QR anchors (`G_ENTRANCE`, `2F_CORR_AD1_LIFT`, `2F_CORR_AD1_PASS`, `2F_CORR_AD5_E`, `2F_CORR_E_STAIR`; G 1, 1F 0, 2F 4), zero RAMP nodes or segments, 6 exits (`G_ENTRANCE` and the five `G_EXIT_STAIRS_*`), 1 refuge (`2F_WAIT_POINT`), 4 feeds, 11 presets; floors `G` and `1F` have `plan.is_placeholder = true` |
| TC-R-02 | P0 | U, M | J2, FR-R-02, G2 | Route `G_ENTRANCE → 2F_CLASSROOM_A245`, accessible, no crowd | Path `G_ENTRANCE → G_LIFT → 1F_LIFT → 2F_LIFT → 2F_CORR_AD1_LIFT → 2F_CORR_AD2_A247 → 2F_CORR_AD3_JN → 2F_CORR_AD2_A240 → 2F_CORR_AD2_A246 → 2F_CORR_AD4_JN → 2F_CORR_AD4_A241 → 2F_CORR_AD5_E → 2F_CLASSROOM_A245`; 111 m; `eta_s` 139. No `STAIRS` or `STEPS` edge. M: teal route, "Step-free" chip, card "111 m · 2 min · via Lift" |
| TC-R-03 | P0 | U | FR-R-01, `04` §6.3 | For every edge with a feed, set ρ ∈ {0, 0.4, 0.7, 1.0}; then repeat with `avoid_crowds: false` | Arc weight = `d × (1 + 1.5ρ)` (to 1e-9); with `avoid_crowds: false`, weight = `d`. The Central Staircase path `G_ENTRANCE → 2F_CLASSROOM_A245` costs `91 + 29.4ρ`: 114.52 at ρ = 0.8 |
| TC-R-04 | P0 | U | `04` §6 | Standard and accessible routes from `G_ENTRANCE`, no crowd | Standard: `G_LIFT` 5 · `2F_LIFT` 57.6 · `2F_HOD_A239` 63.9 · `2F_STAFF_A240` 69.1 · `2F_WC_GENTS` 73.2 · `2F_CLASSROOM_A241` 81.1 · `2F_CLASSROOM_A245` 91 · `2F_CLASSROOM_A247_A248` 59.9 · `2F_ARYABHATA_HALL` 81.3 · `2F_DRAWING_HALL` 90.8 · `2F_CENTRAL_LIBRARY` 103.1 · `2F_IGNOU` 73.6. Accessible: `G_LIFT` 5 · `2F_LIFT` 65 · `2F_HOD_A239` 83.9 · `2F_STAFF_A240` 89.1 · `2F_WC_GENTS` 93.2 · `2F_CLASSROOM_A241` 101.1 · `2F_CLASSROOM_A245` 111 · `2F_CLASSROOM_A247_A248` 79.9 · `2F_ARYABHATA_HALL` `NO_ROUTE` / `DESTINATION_NOT_ACCESSIBLE` · `2F_DRAWING_HALL` `NO_ROUTE` / `DESTINATION_NOT_ACCESSIBLE` · `2F_CENTRAL_LIBRARY` `NO_ROUTE` / `DESTINATION_NOT_ACCESSIBLE` · `2F_IGNOU` `NO_ROUTE` / `DESTINATION_NOT_ACCESSIBLE` |
| TC-R-05 | P0 | A, M | J1, FR-M-07…09 | M: open `navigator.html?qr=G_ENTRANCE`, type "HoD", choose the first result. A: `POST /api/route {from: G_ENTRANCE, to: 2F_HOD_A239}` | Path `G_ENTRANCE → G_EXIT_STAIRS_C → 1F_STAIRS_C → 2F_STAIRS_C → 2F_CORR_AD1_STAIR → 2F_CORR_AD1_C2 → 2F_CORR_AD1_C1 → 2F_CORR_AD1_LIFT → 2F_CORR_AD2_A247 → 2F_CORR_AD3_JN → 2F_CORR_AD3 → 2F_HOD_A239`, 63.9 m. Card title "To H.O.D A239"; meta line starts "64 m · 1 min". Instructions in order: `DEPART`; `STAIRS_UP`; `CONTINUE`; `TURN_RIGHT`; `TURN_RIGHT`; `ARRIVE` |
| TC-R-06 | P0 | A | FR-R-06, `04` §4.7 | Five requests: (a) accessible + `LIFT_OUT`, `G_ENTRANCE → 2F_CLASSROOM_A245`; (b) standard + `DRILL_ALL_2F_STAIRS` + `LIFT_OUT`, `2F_CLASSROOM_A245 → G_ENTRANCE`; (c) `simulation.blocked_nodes: [G_EXIT_STAIRS_A2D]`, `G_ENTRANCE → G_EXIT_STAIRS_A2D`; (d) `blocked_nodes: [2F_CLASSROOM_A241]`, `2F_CLASSROOM_A241 → 2F_HOD_A239`; (e) accessible, `G_ENTRANCE → 2F_ARYABHATA_HALL` | `NO_ROUTE` with reasons (a) `NO_ACCESSIBLE_PATH`, blocking factor preset `LIFT_OUT` (`E78`, `E79`); (b) `NO_PATH`; (c) `DESTINATION_BLOCKED`; (d) `ORIGIN_BLOCKED`; (e) `DESTINATION_NOT_ACCESSIBLE` (the hall is behind the 3 passage steps). Each response carries the EN and KN messages of `04` §4.7 |
| TC-R-07 | P0 | A | FR-V-07, `04` §4.7 | `POST /api/route {from: G_ENTRANCE, to_any: [the six toilets]}` | Destination `2F_WC_GENTS`, 73.2 m. `candidates` in order `2F_WC_GENTS` 73.2, `2F_WC_LADIES` 76.5, `2F_WC_N_GENTS` 77.2, `2F_WC_N_LADIES` 80.5, `2F_WC_E_GENTS` 89.9, `2F_WC_E_LADIES` 96.3, all `reachable: true` |
| TC-R-08 | P0 | U, A, M | FR-R-05, `04` §6.7 | For all 83 × 82 ordered pairs × 2 profiles × the 6 reference states (§4): compare `POST /api/route` with a direct call of the browser module `/lib/router.js`. M: 5 pairs in the Chrome and Safari consoles | Byte-identical `route.nodes`, `route.edges`, `distance_m` and `cost` in every case (server ≡ client) |
| TC-R-09 | P0 | U | FR-M-10, `04` §6.10–6.11 | Route `G_ENTRANCE → 2F_CLASSROOM_A245`, standard, CAM-01 = 0.8 | Response equals the example in `04` §4.7: 4 instructions (`DEPART`, `STAIRS_UP`, `CONTINUE`, `ARRIVE`) with exactly the texts shown there in EN and KN; one `floor_changes` entry (Staircase A2d, G → 2F, `levels` 2, `direction` UP); 106.3 m; warnings `["CROWD_DETOUR"]`; the ground leg uses the OUTDOOR phrase |
| TC-R-10 | P0 | U | G2, FR-R-02, FR-R-04 | Property test: every ordered pair of accessible nodes, accessible profile, no hazards; plus 500 seeded random hazard and density states | No route contains a `STAIRS` or `STEPS` edge or a node with `is_accessible = 0`. Every interior node of every route is a transit node. Every pair of accessible nodes is connected with no hazards (V10) |

### 6.2 Emergency evacuation and SOS (TC-E)

| ID | P | L | Covers | Setup and steps | Expected result |
|---|---|---|---|---|---|
| TC-E-01 | P0 | U, A | J5, FR-E-02 | `POST /api/evacuate {from: 2F_CLASSROOM_A247_A248}`, standard, no hazards | `SAFE_ROUTE` to `G_EXIT_STAIRS_C`: `2F_CLASSROOM_A247_A248 → 2F_CORR_AD2_A247 → 2F_CORR_AD1_LIFT → 2F_CORR_AD1_C1 → 2F_CORR_AD1_C2 → 2F_CORR_AD1_STAIR → 2F_STAIRS_C → 1F_STAIRS_C → G_EXIT_STAIRS_C`, 54.5 m (the example in `04` §4.8) |
| TC-E-02 | P0 | U | FR-E-02, V11 | Property test: evacuation from every node, both profiles, no hazards | No `LIFT` edge. Every `STAIRS` arc descends. Standard: `SAFE_ROUTE` from all 83 nodes (longest `2F_ARYABHATA_HALL` → `G_EXIT_STAIRS_C`, 75.9 m). Accessible: `SAFE_ROUTE` from `G_ENTRANCE` and `G_LIFT`; `NO_SAFE_ROUTE` / `NO_ACCESSIBLE_EXIT` / `REFUGE` `2F_WAIT_POINT` from the other 47 accessible 2F nodes; `IN_PLACE` from `1F_LIFT` (no refuge on its floor or below, R2) |
| TC-E-03 | P0 | U, M | J5, FR-C-03 (demo D4, `06` §7.7) | From `2F_CLASSROOM_A247_A248`: (1) `SMOKE_STAIRS_C`; (2) `SMOKE_STAIRS_C` + `SMOKE_STAIRS_A2D`. M: run demo D4 | (1) `SAFE_ROUTE` to `G_EXIT_STAIRS_A2D` via Corr-Ad4/Ad5 and Staircase A2d, 82.1 m. (2) `SAFE_ROUTE` to `G_EXIT_STAIRS_E` over the east steps and down the East Staircase, 92.1 m. M: each change shows a reroute toast at once (`06` §7.3) |
| TC-E-04 | P0 | U | FR-R-03 | Property test: 500 seeded random sets of 1–6 blocked edges and 0–2 blocked nodes, from random origins, both profiles | No returned path contains a blocked edge or a blocked node (the origin excepted, `04` §6.4). The status agrees with the decision table of `04` §7.5 |
| TC-E-05 | P0 | U, M | J6, FR-E-04, FR-E-05 (demo D5) | From `2F_CLASSROOM_A247_A248` with `DRILL_ALL_2F_STAIRS`, standard. M: run demo D5 | `NO_SAFE_ROUTE`, reason `ALL_EXITS_BLOCKED`, shelter `REFUGE` `2F_WAIT_POINT`: `2F_CLASSROOM_A247_A248 → 2F_CORR_AD2_A247 → 2F_CORR_AD1_LIFT → 2F_CORR_AD1_C1 → 2F_CORR_AD1_C2 → 2F_CORR_AD1_STAIR → 2F_CORR_AD1_WAIT → 2F_WAIT_POINT`, 18.6 m. M: shelter card "Go to Designated Wait Point – Corr-Ad1 (pending Gate A4 sign-off)"; **Send SOS** returns a reference matching `^SOS-\d{6}-[0-9A-HJKMNP-TV-Z]{4}$` |
| TC-E-06 | P0 | U, A, M | J6, FR-E-03 (demo D6) | `POST /api/evacuate {from: 2F_CLASSROOM_A245, profile: accessible}` | `NO_SAFE_ROUTE`, reason `NO_ACCESSIBLE_EXIT`, shelter `REFUGE` `2F_WAIT_POINT`: `2F_CLASSROOM_A245 → 2F_CORR_AD5_E → 2F_CORR_AD4_A241 → 2F_CORR_AD4_JN → 2F_CORR_AD2_A246 → 2F_CORR_AD2_A240 → 2F_CORR_AD3_JN → 2F_CORR_AD2_A247 → 2F_CORR_AD1_LIFT → 2F_CORR_AD1_C1 → 2F_CORR_AD1_C2 → 2F_CORR_AD1_STAIR → 2F_CORR_AD1_WAIT → 2F_WAIT_POINT`, 49.7 m; `sos_prefill` with `source: NO_SAFE_ROUTE` and `needs: ["WHEELCHAIR"]` (the example in `04` §4.8) |
| TC-E-07 | P0 | U | J6 | From `2F_STORE_A242` with `SMOKE_STAIRS_A2D` + `FIRE_CORR_AD5`, standard | `NO_SAFE_ROUTE`, `ALL_EXITS_BLOCKED`, shelter `IN_PLACE` at `2F_STORE_A242`, distance 0 (the Wait Point lies beyond the fire) |
| TC-E-08 | P0 | U, M | J6, `04` §7.5 | From `G_LIFT` with all six ground exits blocked (`blocked_nodes`), standard | `NO_SAFE_ROUTE`, `ALL_EXITS_BLOCKED`, `IN_PLACE` at `G_LIFT`. The route never climbs to the 2F Wait Point. M: the IN_PLACE card shows the SOS block first and the checklist of `04` §7.6 |
| TC-E-09 | P0 | M | FR-E-01, G3, `05` §7.3.8 | Enter emergency mode four ways: the **EMERGENCY EXIT** button, `?emergency=1`, the voice phrase "Emergency exit yavdu?", and **Evacuate now** on a live incident banner. Measure the time from the tap to the drawn route | Each way enters emergency mode with one action. The route is drawn ≤ 2 s after the tap (local computation, `04` §7.8). The live incident banner offers evacuation and never forces it. Polling runs every 2 s. Leaving needs the "I am safe" confirmation, whose default focus is **Stay in emergency mode** |
| TC-E-10 | P0 | A | FR-E-05, NFR-12 | (1) `POST /api/rescue-alerts` (valid body); (2) the same `client_ref` again; (3) with a MySQL pool that fails on write; (4) in JSON mode | (1) `201`, reference pattern as TC-E-05, `persisted: "mysql"`. (2) `200`, the same reference, no new row. (3) `201`, `persisted: "memory"`; the outbox writes the alert within 15 s of the pool recovering. (4) `persisted: "json"`. The alert is logged at `warn` without the message text |
| TC-E-11 | P1 | U | `03` §5.6 (placeholder link) | From `1F_LIFT`, standard, no hazards | `SAFE_ROUTE` to `G_EXIT_STAIRS_C`: `1F_LIFT → 1F_STAIRS_C → G_EXIT_STAIRS_C` over the assumed 1F core lobby `E80` (Gate A1), 27.5 m |
| TC-E-12 | P0 | M | FR-E-06, FR-E-07 | Emergency mode on a phone, with and without `CAMPUS_SECURITY_PHONE` set; then arrive at an exit | Banner "EMERGENCY — Do not use lifts · Follow the green route". `tel:` buttons 112, 101 and 108; "Campus Security" only when configured (Gate A6). Exit-green route with chevrons; the lift has a crimson ✕. After arrival: the assembly-point text of `05` §7.3.8 and **I am safe** |
| TC-E-13 | P1 | U | Accessible evacuation on the placeholder ground level and behind steps | Evacuate from `G_ENTRANCE` and `G_LIFT` (accessible), `2F_ARYABHATA_HALL` (accessible) and `2F_DRAWING_HALL` (standard) | `G_ENTRANCE` accessible → `SAFE_ROUTE` at the origin, 0 m. `G_LIFT` accessible → `G_ENTRANCE`, 5 m. `2F_ARYABHATA_HALL` accessible → `NO_SAFE_ROUTE` / `NO_ACCESSIBLE_EXIT` / `IN_PLACE` (behind the passage steps). `2F_DRAWING_HALL` standard → `G_EXIT_STAIRS_E`, 47.8 m |

### 6.3 QR entry and URLs (TC-Q)

| ID | P | L | Covers | Setup and steps | Expected result |
|---|---|---|---|---|---|
| TC-Q-01 | P0 | M | J1, FR-Q-01 | Open `navigator.html?qr=G_ENTRANCE` on a phone | Floor G shown (placeholder: ghost footprint and stacked cores, caption "Administrative Block · Ground Floor — Stair/Lift Exits (CAD Pending)") and centred on the entrance. Pulsing "You Are Here (QR Verified)" marker; badge "QR verified · just now". The address bar changes to `?from=G_ENTRANCE` (`04` §8.2), so a reload shows a manual start without the verified badge |
| TC-Q-02 | P0 | M | FR-Q-02, FR-Q-05 | Open `?qr=2F_HOD_A239` (a node that is not an anchor), `?qr=NOPE`, then `?from=2F_HOD_A239` | First two: toast "That location code isn't recognised" and the location picker; no script error in the console. `?from=2F_HOD_A239`: start set as "Manually selected", no verified badge |
| TC-Q-03 | P0 | U | FR-Q-03, `04` §8.3 | `BW.parseQrPayload(text, graph, 'https:')` with: `2F_CORR_AD1_LIFT`; `https://wayfinding.bietdvg.edu/navigator.html?qr=2F_CORR_AD1_LIFT`; `https://biet-wayfinding.onrender.com/navigator.html?qr=G_ENTRANCE`; `http://wayfinding.bietdvg.edu/navigator.html?qr=G_ENTRANCE`; `https://example.com/login?qr=G_ENTRANCE`; `2F_HOD_A239`; `hello` | Accepted, codes `2F_CORR_AD1_LIFT`, `2F_CORR_AD1_LIFT`, `G_ENTRANCE` (applied in place, never navigated to). Rejected: the `http:` URL on an `https:` page, the URL whose path is not `/navigator.html`, and `hello`, all with "Not a BIET wayfinding QR code."; `2F_HOD_A239` because it is not an anchor |
| TC-Q-04 | P1 | M | FR-Q-04 | Open the scanner and deny camera permission; repeat on a laptop with no camera | The manual fallback opens: code entry plus the location list grouped by floor. Choosing a location sets a manual start |
| TC-Q-05 | P1 | M | `05` §7.3.11 | Scan a plaque, then wait 10 minutes (or advance the clock in DevTools) | Badge changes to "Scanned 10 min ago"; banner "Your position was scanned 10 min ago. Scan a nearby plaque to update." |
| TC-Q-06 | P0 | U, M | FR-Q-06, NFR-07 | U: scan `public/`, `services/` and `server.js` for host names. M: generate plaques on `localhost`, on the Render URL and on the final domain, and scan one of each | U: no host name other than the pinned CDNs, `storage.googleapis.com`, the WhatsApp share target `wa.me` (an external app link, `04` §8.5, never a host of this site) and `tel:`/`sms:` links; share and plaque links are built from `location.origin`. M: each plaque encodes the origin it was generated on, and every API call is origin-relative |

### 6.4 Voice and knowledge base (TC-V)

| ID | P | L | Covers | Setup and steps | Expected result |
|---|---|---|---|---|---|
| TC-V-01 | P0 | U | G4, FR-V-04 | `VoiceIntent.parse` over the 40-utterance corpus of `06` §4.9.1, with `ctx.start = G_ENTRANCE` | Each row's intent, target codes (as a set), profile, facet and floor as in the table. Acceptance gate: ≥ 34 of 40 (CI fails below). Release requirement: 40 of 40 |
| TC-V-02 | P0 | M | J3, FR-V-02, FR-V-07 | Start at `G_ENTRANCE`; UI in English; ask "Staff room ellide?" by voice (or typed). Repeat with the UI in Kannada on a device with and without a Kannada voice | Card: "The nearest is Staff A238, on the second floor, 64 m from you." with chips for the other three staff rooms. Kannada: "ಹತ್ತಿರದದು ಸಿಬ್ಬಂದಿ ಕೊಠಡಿ A238 — ಎರಡನೇ ಮಹಡಿ, ನಿಮ್ಮಿಂದ 64 ಮೀಟರ್."; spoken in Kannada where a voice exists, otherwise the text only with the note of `06` §3.3 |
| TC-V-03 | P1 | M | Demo D7 (`06` §7.7) | Run demo D7 | As written in D7: a route of 64 m to H.O.D A239; the Kannada library answer with "ನಿಮ್ಮಿಂದ 103 ಮೀಟರ್"; emergency mode starts and speaks its first step |
| TC-V-04 | P0 | U | FR-V-05, `06` §4.6 | Every example in `06` §4.6, plus: "1 23", "12 3", "twelve three", "one twenty three", "೧೨೩", "nooru ippattu mooru", "ಇನ್ನೂರ ಇಪ್ಪತ್ಮೂರು", "g zero two", "A 241", "two forty seven", "ಎ ಎರಡು ನಾಲ್ಕು ಒಂದು" | `123`, `123`, `123`, `123`, `123`, `123`, `223`, `g02`, `a241`, `247`, `a241`, and every §4.6 example as written. Room keys (`06` §4.5.1): "247" and "248" both resolve to `2F_CLASSROOM_A247_A248` at level room |
| TC-V-05 | P0 | U | `06` §4.2–4.4 | Every example row in `06` §4.2, §4.3 and §4.4.1 | Each tokenisation, transliteration and phonetic key exactly as written |
| TC-V-06 | P0 | U, A | FR-M-07, `06` §4.5.2 | `rankPlaces` and `GET /api/nodes?q=` with: "hod", "toilet", "dra", "cent lib", "libary", "245", "247", "dept off" | "hod": `2F_HOD_A239` 0.95, `2F_HOD_E_EAST` and `2F_HOD_E_WEST` 0.85, `2F_CLASSROOM_S_HOD` 0.75 (the example in `04` §4.5). "toilet": the six toilets at 0.95, then `2F_CORR_E_WC` 0.75. "dra": `2F_DRAWING_HALL` (prefix). "cent lib": `2F_CENTRAL_LIBRARY` (token prefix, 0.75). "libary": `2F_CENTRAL_LIBRARY` (fuzzy, 0.6445). "245": `2F_CLASSROOM_A245` (room, 1.00). "247": `2F_CLASSROOM_A247_A248` (room, 1.00). "dept off": no result. The API and the search box return the same order |
| TC-V-07 | P0 | U | `06` §4.8 | Render every worked answer of `06` §4.8 from its `ParseResult` and the route result | Exactly the EN and KN strings in that table, character for character |
| TC-V-08 | P0 | U, M | FR-V-06, `06` §5 | Ask "What is the placement of this college?", "What is the highest package?", "Which companies recruited CSE students?", "Who is the dean", "How many companies came?", "What is the average package"; then ask "What is the hostel fee?" | Entries `placement.overview`, `placement.highest`, `placement.cse`, `placement.contact`, `placement.recruiters`, `placement.average`, each with its fact table and the provenance line "Source: BIET Training & Placement cell, 2026 batch (figures pending T&P sign-off)". The pending speech note is spoken once per session. The hostel question parses as `UNKNOWN` and answers `voice.unknown`; no fact is invented |
| TC-V-09 | P1 | M | FR-V-01, FR-V-02, FR-M-11, `06` §3 | Chrome on Android: deny the mic; stay silent; speak a long route; start the mic while an answer is being spoken; open `?emergency=1` from a cold link without tapping | Messages exactly as in `06` §3.1. Long answers are split into chunks of at most 160 characters, and none is cut off. Starting the mic stops the speech (barge-in). Without a tap, **Tap to hear** appears within 1.5 s |
| TC-V-10 | P0 | M | FR-V-03, NFR-10 | Firefox (no `SpeechRecognition`) and Chrome | Firefox: no mic buttons; the voice panel opens in typed mode, and typed questions work. Chrome: the mic and the typed box both work and give the same answers |
| TC-V-11 | P1 | M | `06` §3.5 | On the Android mid-range device, with `localStorage['bw.debug'] = '1'`, type each corpus utterance | Parse plus place resolution ≤ 50 ms for every utterance (read from the debug log). The reference is 2.2 ms median on the development container with dataset 2.0.0 (`06` §4.9) |
| TC-V-12 | P0 | U, M | NFR-08, `05` §10 (3.1.1, 3.1.2) | U: set S (34 checks, `06` §4.9.2); key parity between `en` and `kn` in `I18N` and `VOICE_TEXT`. M: switch the UI language | 34 of 34 pass. Every key exists in both languages and no value is empty. `<html lang>` follows the UI language, and mixed fragments carry their own `lang`. Native review signed (Gate A7, §9) |

### 6.5 CCTV, webcam and rerouting (TC-C)

| ID | P | L | Covers | Setup and steps | Expected result |
|---|---|---|---|---|---|
| TC-C-01 | P0 | M | FR-C-02, FR-C-04 | Browser A: drawer in simulation scope, move CAM-01 to 80 %. Browser B: same route open | A: value "80%", level chip "HEAVY", `aria-valuetext` "80 percent, heavy crowd", source "Simulated", ribbon "SIMULATION — only you see this". B: nothing changes. **Reset simulation** in A restores the route |
| TC-C-02 | P0 | U, M | J4, FR-R-08 (demo D1) | Route `G_ENTRANCE → 2F_CLASSROOM_A245`; set CAM-01 = 0.8 | 91 m via the Central Staircase → 106.3 m outside to Staircase A2d and up it, warnings `["CROWD_DETOUR"]`, toast "Rerouted: crowd at 2F — 10'0" Wide Corridor Corr-Ad2", "+15 m". With audio on, the toast is spoken |
| TC-C-03 | P0 | U, M | `06` §7.3 (demo D2) | U: `shouldReroute` over the table of `06` §7.3 (CAM-01 at 0, 40, 45, 60, 65 and 80 %, current path Central Staircase or Staircase A2d). M: run demo D2 | Exactly the table's outcomes: from the Central Staircase the route switches at 65 % and above; from Staircase A2d it switches back at 40 % and below; at 45 % and 60 % it stays. Reasons: CROWD going to A2d, FASTER coming back |
| TC-C-04 | P0 | M | FR-C-01, FR-C-06 (demo D3) | Laptop Chrome: **Start webcam AI**, zone CAM-01, saturation 5, four people in view for 10 s; close the drawer; **Stop** from the chip. Repeat with the camera denied, and with the camera in use by another app | Boxes drawn with "person NN%" chips. Smoothed count within ±1 of 4 after 5 s; ρ about 80 %; the D1 reroute happens. The map chip "Webcam AI on · CAM-01 · …" stays after the drawer closes. Stop releases the camera (indicator off) and restores CAM-01. The DevTools network log shows no request carrying image or video data. Error messages exactly as in `06` §6.3 |
| TC-C-05 | P0 | A, M | FR-C-05, FR-M-13 | Admin verifies the key in browser A, switches to live scope and sets CAM-01 to 80 %. Browser B has the route `G_ENTRANCE → 2F_CLASSROOM_A245` open. Then press Undo in A within 5 s | A: `PUT /api/cctv/CAM-01` with `source: "MANUAL"`, toast "CAM-01 set to 80% for everyone · Undo", crimson LIVE ribbon. B: reroute toast within ≤ 10 s (≤ 2 s in emergency mode). Undo restores the old value, and B returns to the Central Staircase at its next poll |
| TC-C-06 | P1 | U, M | `06` §7.2 | Route `2F_DRAWING_HALL → 2F_CLASSROOM_A244` with CAM-01 = 0.8 | Path unchanged (the spine has no alternative), 108.2 m, cost 131.72; warnings include `CROWD_HEAVY_ON_ROUTE` and not `CROWD_DETOUR`; chip "Crowded on route" |
| TC-C-07 | P0 | U | `06` §6.8 | `CctvLogic` functions with boundary inputs | `ema(null, 4) = 4`; `ema(4, 0) = 2.8`; `densityFromCount(4, 5) = 0.8`; `densityFromCount(9, 5) = 1`; saturation 1 → clamped to 2; `shouldPublish(0.5, 0.54, t, t + 5000) = false`; `shouldPublish(0.5, 0.55, t, t + 1999) = false`; `shouldPublish(0.5, 0.55, t, t + 2000) = true`; `nextDelay(300, 'webgl') = 200`; `nextDelay(450, 'webgl') = 500`; `nextDelay(100, 'cpu') = 1000`; `keepPerson({class: 'person', score: 0.55}) = true` |

### 6.6 Data, persistence and operations (TC-D)

| ID | P | L | Covers | Setup and steps | Expected result |
|---|---|---|---|---|---|
| TC-D-01 | P0 | A, M | G5, FR-D-03, NFR-03 | A: `DB_MODE=json`; then `DB_MODE=auto` with no `MYSQL_HOST`. M: staging with `DB_MODE=auto` and the TiDB password revoked, then restored; then `DB_MODE=mysql` with the password revoked | `/api/health` reports `db_mode: "json"`, `durable: false` and the reason (`forced`, `unconfigured`, `unreachable`). Graph, route, evacuate, status, knowledge, SOS and admin endpoints all work. After the password is restored and the service restarts, `db_mode` is `"mysql"`. Strict `DB_MODE=mysql` with no database exits with code 1 (`02` §5.3) |
| TC-D-02 | P0 | A, M | SRS-03, FR-D-02, RC-4 | Fresh TiDB Cloud Starter database over TLS (`MYSQL_SSL=true`, port 4000) with `DB_AUTO_MIGRATE=true` and `DB_AUTO_SEED=true`; then the same against local MySQL 8 (CI job, `08` §1.5). Then set an SOS, a hazard and a live density, change one edge's `distance_m` in the dataset and restart | Schema and seed applied without error. `/api/health` reports `db_mode: "mysql"`. `GET /api/graph` is byte-identical to JSON mode, and `graph_version` matches. After the restart the building has been reseeded: `graph_version` equals the changed dataset's, `state_version` has increased, the SOS and the hazard are unchanged, and the feed keeps its density (`03` §4) |
| TC-D-03 | P0 | DV, U | NFR-09, `03` §7 | `npm run verify:graph`, `npm run verify:data`, and a scan of the source for placeholder comments | All rules V01–V20 pass on the canonical dataset; each rule also has a failing fixture that it catches (V12: a mapped upper floor without a refuge fails, a mapped floor without a QR anchor fails; the same floors marked `plan.is_placeholder = true` pass). The regenerated `seed.sql` equals the committed file. No `TODO`, `FIXME`, "implement later" or placeholder text in any source file. `public/sw.js` declares the `APP_VERSION` of `package.json` (`08` §5.3) |
| TC-D-04 | P1 | A | NFR-11 | `GET /api/health`; trigger an SOS; request `/navigator.html?qr=G_ENTRANCE&lang=kn` and `/navigator.html?qr=XX_NONE`; send `SIGTERM` | Health has every field of `04` §4.1 (`status`, `app_version`, `router_version`, `db_mode`, `db`, `outbox_pending`, `admin_enabled`, `uptime_s`, `server_time`), and answers `503 SHUTTING_DOWN` during shutdown. Logs are one JSON object per line. The SOS log line is at `warn` with reference, node and floor, and without the message text. The first navigator request writes one `qr_open` line holding only `G_ENTRANCE`; the unknown code writes none. Shutdown flushes the outbox and exits within 5 s (`02` §13) |
| TC-D-05 | P0 | U, A | G6, FR-D-01 | Add the `TEST_ANNEX` fixture (§4) to the dataset in memory; run the verifier, the router and `createApp({ dataset })` | No code changes. V01–V20 pass. `GET /api/buildings` lists both buildings, and `GET /api/graph?building_id=TEST_ANNEX` returns the annex only. Standard routes work inside the annex. Standard evacuation from the 1F classroom is `SAFE_ROUTE` by the stairs; accessible evacuation from it is `NO_SAFE_ROUTE` with the annex refuge (the lift is excluded). `?qr=TA_…` resolves the building from the code |
| TC-D-06 | P0 | U | FR-V-06, `06` §5.2 | Load `data/knowledge-base.json` | Schema `bw-kb/1`; ids unique; every `source` exists; exactly one entry per placement facet; answers ≤ 320 characters; every number in `answer_en` also appears in `answer_kn`; a pending source has its pending fields, and a verified one has `verified_by` and `verified_on` |

### 6.7 Admin and live control (TC-A)

| ID | P | L | Covers | Setup and steps | Expected result |
|---|---|---|---|---|---|
| TC-A-01 | P0 | A, M | J8, FR-A-02, FR-M-13 | Browser B has the route `G_ENTRANCE → 2F_CLASSROOM_A245` (via the Central Staircase). In browser A (live scope) toggle **Smoke — Central Staircase (by the Lift)**, confirm **Publish to everyone** | `PUT /api/hazards` succeeds; toast "Published · state version {v}". `/api/status` shows `incident.active: true` and blocked `E72`, `E73`. Within ≤ 10 s, B shows the incident banner "Fire alert: Smoke — Central Staircase (by the Lift). Evacuate now." and the toast "Rerouted: Central Staircase is blocked", +15 m (106.3 m via Staircase A2d) |
| TC-A-02 | P0 | A, M | FR-A-03 | Send an SOS; acknowledge it; resolve it; try to acknowledge the resolved alert | The queue shows the alert newest first with reference, location, needs, people, message and age. Transitions `OPEN → ACKNOWLEDGED → RESOLVED` succeed; the last call returns `409 INVALID_TRANSITION`. Resolve and Cancel ask for confirmation |
| TC-A-03 | P0 | A | `04` §5.2–5.4 | Invalid live writes: CCTV with both `people_count` and `crowd_density`; `crowd_density: 1.2`; unknown feed; `source: "CAMERA"`; hazards with an unknown code; 201 hazard entries; MySQL write failure | `400 VALIDATION_ERROR` (or `404` for unknown codes) with the error envelope of `04` §2.4. The DB failure answers `503 DB_UNAVAILABLE`, and nothing is applied |

### 6.8 QR plaques (TC-P)

| ID | P | L | Covers | Setup and steps | Expected result |
|---|---|---|---|---|---|
| TC-P-01 | P0 | U, M | J7, FR-P-01, FR-P-02 | U: `BW.plaqueUrl(origin, code)` for every anchor. M: open `qr-plaques.html` on staging, select all floors, print to PDF | U: `${origin}/navigator.html?qr=${encodeURIComponent(code)}`. M: 5 A4 portrait pages for `CSE_BLOCK` (6 with the Wait Point SOS toggle on; the demo building only when selected in the building filter) (210 × 297 mm), one per anchor, the count and the floor filters built from `GET /api/graph`; each QR decodes to the staging URL for its code; `2F_WAIT_POINT` uses the SOS-first variant (`05` §7.4.3); the installer index page works |
| TC-P-02 | P0 | M | FR-P-03, FR-P-04 | Open the page on `localhost`; then enter an invalid base URL override; then a valid `https://` one | Warning banner, and printing asks for confirmation. The invalid override shows an inline error with a suggested fix. The valid override changes every QR to that origin |
| TC-P-03 | P1 | F | UX-G6, RC-5 | Print one plaque, mount it at 1.30 m, scan it from 0.5, 1.0 and 1.5 m with the three phone classes of §3 | Every scan opens the navigator with the verified start. Results are logged in `08` §6.4 |

### 6.9 Offline and PWA (TC-O)

| ID | P | L | Covers | Setup and steps | Expected result |
|---|---|---|---|---|---|
| TC-O-01 | P0 | M | FR-O-02, FR-O-03 | Visit the navigator once online; switch the phone to airplane mode; reload | The navigator loads from the service worker. Map, search, routing and evacuation work; routes show the "Computed on device" chip, and the banner "Offline — showing last known hazards" appears after 2 failed polls |
| TC-O-02 | P0 | M | G3, FR-R-07, NFR-03 | Make the API unreachable (block it in DevTools, or a suspended Render instance), then press **EMERGENCY EXIT** at `2F_CLASSROOM_A247_A248` | The evacuation route is drawn ≤ 2 s after the tap from the local router (55 m to the Central Staircase ground exit) |
| TC-O-03 | P0 | M | FR-O-03, FR-E-05 | In airplane mode press **Send SOS**; then go back online | "Saved — will send automatically when you are back online". Within 15 s of reconnecting it is sent once, with the same `client_ref`, and the reference appears. The queue never shows a duplicate |
| TC-O-04 | P1 | M | FR-O-01 | Chrome DevTools → Application → Manifest; install on Android | Manifest valid: name, short name, icons 192, 512 and maskable 512, `start_url` as in `08` §5. The app installs and opens standalone |

### 6.10 Accessibility (TC-AX)

The checks map to the WCAG 2.2 AA table in `05` §10.

| ID | P | L | Covers | Setup and steps | Expected result |
|---|---|---|---|---|---|
| TC-AX-01 | P0 | M | NFR-04 (1.1.1, 1.3.1, 4.1.2, 4.1.3) | axe-core (browser extension) on landing, navigator (idle, routing, emergency, NO_SAFE_ROUTE, drawer open) and plaques; NVDA + Chrome and VoiceOver + Safari through J1 | No serious or critical axe issues. Landmarks and headings as listed in `05` §10. The route summary, step changes, reroutes and SOS result are announced through the live regions |
| TC-AX-02 | P0 | U | 1.4.3, 1.4.11, UX-G2 | Contrast unit test that reads the colour tokens from `tokens.css` | Every pair in `05` §3.4 meets its ratio (text ≥ 4.5:1, large text and graphics ≥ 3:1) |
| TC-AX-03 | P0 | M | 1.4.1 | Greyscale view (DevTools rendering emulation) of a crowded route, a hazard and the emergency route | Crowd levels, hazards and route types remain distinguishable by text, pattern or marker |
| TC-AX-04 | P0 | M | 1.4.4, 1.4.10, 1.4.12, 2.3.3 | 200 % zoom; 320 CSS px width; text-spacing bookmarklet; `prefers-reduced-motion: reduce` | No loss of content or function and no horizontal scrolling except the map. With reduced motion: no pulse, draw-in, chevron drift or hero video |
| TC-AX-05 | P0 | M | 2.1.1, 2.1.2, 2.4.x, 2.5.7, 2.5.8, UX-G4 | Keyboard only through J1, J2 and J5; measure targets | Every function is reachable and operable; focus is always visible (3 px ring) and never hidden by the sheet; dialogs trap focus and Esc closes them; every drag has a single-pointer alternative; every target ≥ 48 × 48 px. The log is the UX-G4 evidence |

### 6.11 Security and privacy (TC-S)

| ID | P | L | Covers | Setup and steps | Expected result |
|---|---|---|---|---|---|
| TC-S-01 | P0 | A | NFR-05, FR-A-01, FR-A-04 | Admin calls with: no `ADMIN_API_KEY`; a 20-character key configured; a wrong key; 11 wrong keys from one IP within 15 minutes, then the correct key from the same IP | `503 ADMIN_DISABLED` for the first two. `401 ADMIN_KEY_INVALID` for a wrong key. After 10 failures, requests from that IP without the correct key get `429 RATE_LIMITED` until the 15-minute window ends, and the correct key still gets `200`. The comparison uses SHA-256 digests and `crypto.timingSafeEqual` (code review). The key never appears in logs |
| TC-S-02 | P0 | A, M | NFR-05, `05` §10 (3.3.1) | Invalid bodies on every public endpoint: both `to` and `to_any`; `to_any` with 21 codes; unknown codes in `simulation`; SOS with `people_count: 0`, 6 `needs` or a 281-character message. M: invalid SOS details, admin key and base URL in the UI | `400 VALIDATION_ERROR` (or `404 NODE_NOT_FOUND`) with the error envelope. The UI shows each error inline, in text, with a suggested fix |
| TC-S-03 | P0 | A, M | NFR-05, `04` §2.3 | From one IP: 200 `GET /api/status` requests within 60 s; 601 `POST /api/route` requests within 60 s; 21 new SOS alerts within 10 minutes, then, with a `SMOKE` hazard active, more new alerts in the same window; replays of a known `client_ref`. M: make `POST /api/route` answer `429` (DevTools override), then choose a destination; send an SOS while the limit is reached | Every status request gets `200`. Route request 601 gets `429` with `Retry-After`. Without an incident the 21st new SOS gets `429`; with the incident active, alerts are accepted until 200 have been accepted in the window, and the next one gets `429`. Replays are not counted. M: the route appears with the "Computed on device" chip. The SOS shows "Too many SOS requests from this network. Call 112 now." with call buttons, and is sent again after `Retry-After` |
| TC-S-04 | P0 | A, M | NFR-05, `02` §10.2 | Inspect response headers; scan the HTML; tamper with a CDN file (DevTools local override) | The CSP header equals `02` §10.2; HSTS in production. No inline `<script>`, `<style>` or `style=""`. The tampered library fails its integrity check, and the feature reports "Could not load a required library" |
| TC-S-05 | P0 | M | NFR-06, FR-C-06, `06` §3.4 | Cookies and storage after a full session; network log during webcam use and voice use | No cookies (no `Set-Cookie`, `document.cookie` empty). No request carries images, video or audio. The one-line speech notice appears on first mic use, and "About voice" shows the full text. An SOS stores only the node, needs, people count and the optional message |

### 6.12 Performance and compatibility (TC-NF)

| ID | P | L | Covers | Setup and steps | Expected result |
|---|---|---|---|---|---|
| TC-NF-01 | P0 | U, A | NFR-01 | U: 10,000 seeded random route requests in process. A: 200 sequential `POST /api/route` calls to a warm staging instance | U: p95 ≤ 20 ms (expected well under 1 ms, `04` §6.8). A: p95 ≤ 300 ms |
| TC-NF-02 | P1 | M | NFR-02, RC-3, `02` §14 | Lighthouse mobile profile on landing and navigator (staging, warm); gzip sizes of the files in `02` §14 | Performance ≥ 85, Accessibility ≥ 95, Best Practices ≥ 95; LCP ≤ 2.5 s; navigator interactive ≤ 3.5 s. Every asset within its budget in `02` §14 |
| TC-NF-03 | P1 | M | NFR-10 | J1 and J5 on every browser of §3 | Both journeys pass on each. Speech recognition may be missing (TC-V-10); nothing else may be |

### 6.13 User experience (TC-UX)

| ID | P | L | Covers | Setup and steps | Expected result |
|---|---|---|---|---|---|
| TC-UX-01 | P1 | F | G1 | Field trial with 20 first-time visitors (mix of personas, `01` §4). Each starts at the entrance plaque and finds 3 assigned destinations on 2F, one in each wing (CSE wing A241–A245, central spine, east wing), without help | ≥ 90 % of tasks succeed; median time from scan to arrival ≤ 3 min. Observations go into the test report |
| TC-UX-02 | P1 | M | FR-L-01…06, `05` §7.1–7.2, WCAG 2.2.2 | Open the landing page on phone and desktop; use the pause control; set reduced motion; remove the hero video files | Top bar, the two-column hero with the room search, category chips, emergency button and the live route preview, the 2.5D floor stack with its floor panel, the three benefit cards and footer as in `05` §7. The video is muted, looping and `playsinline`, under the navy scrim (alpha 0.92); the pause control works; with reduced motion or no video, the poster shows. None of the banned styles appear (dark mode, neon gradients, glassmorphism, particles) |
| TC-UX-03 | P0 | M | UX-G1…G6, `05` §13 | Collect the evidence for each design gate | Every gate has evidence attached and is signed in §9 |
| TC-UX-04 | P0 | U, M | `03` §6, `05` §8, UX-G6 | U: render `BW.buildFloorSVG` for 2F, 1F and G from the canonical dataset. M: Chromium at 1440 × 900 and 390 × 844, fit view and zoomed into the central spine (A240, A239, A238, Lift, A246, A247 & A248, the five Staff cubicles); overlay the 2F render on the rasterised `Adm-2Flr.pdf` | 2F draws the CAD wall mass, 212 columns, 129 window runs, 5 staircases with their treads (three with curved landings), the two flights of steps, hatched UPS and Electrical rooms and the dashed Wait Point zone. Labels show name, room number and printed m² where room allows; the collision check reports 0 overlapping and 0 clipped labels in every view. G and 1F show the ghost footprint, the stacked cores and their "(CAD Pending)" caption; 2F shows "Administrative Block · Second Floor — CSE". The overlay shows walls, doors and stairs on the CAD lines |
| TC-UX-05 | P0 | M | FR-E-08, `05` §7.3.8 | Phone 390 × 844: start an evacuation and arrive at the exit (or open `?from=G_ENTRANCE&emergency=1`) | The sheet title reads "At Safe Exit · Assembly Point A" once; the full instruction appears once inside the card; there is exactly one green button "✓ I am safe — exit emergency mode" |

### 6.14 v3.0.0 platform (TC-PL) and additions

All U and A cases run inside `npm test`: `createApp({ dataset })` in JSON mode with persistence off (no database, no file writes). File: `tests/platform.test.js` unless noted.

| ID | P | L | Covers | Setup and steps | Expected result |
|---|---|---|---|---|---|
| TC-PL-01 | P0 | U | `03` §5.7 | Canonical dataset | `CSE_BLOCK` has exactly the five anchors of `03` §5.7; the other 78 nodes are 0; `2F_WAIT_POINT` is a refuge and not an anchor; `PlaqueRegistry` lists the same five codes |
| TC-PL-02 | P0 | U | `03` §7 V12 (`tests/data.test.js`) | Fixtures: a mapped floor with no anchor; a mapped upper floor with no refuge; the same floors with `plan.is_placeholder = true`; `TEST_ANNEX` unchanged | First two fail with `V12`; the placeholder variants pass; `TEST_ANNEX` passes V01–V20 |
| TC-PL-03 | P0 | U | `03` §10 | Router over `DEMO_ACCESS_BLOCK` | `is_demo` and `reference_model` true; codes `DA_`-prefixed; every RAMP segment ≤ 1:12 (`DA_E03` 1:13.3, `DA_E07` 1:12.0, `DA_E09` 1:15.8); the step-free route `DA_G_MAIN_ENT → DA_G_LOBBY` is 36.0 m using `DA_E03` and `DA_E07` and no STEPS; standard is 18.0 m over both STEPS; step-free `→ DA_2F_LAB` uses the lift and no STAIRS; accessible evacuation from `DA_2F_LAB` is `NO_SAFE_ROUTE` sheltering at `DA_2F_REFUGE` (lift never used); `DA_RAMP_CLOSED` makes the accessible route `NO_ROUTE` / `NO_ACCESSIBLE_PATH`; V05–V20 report 0 errors and 0 warnings |
| TC-PL-04 | P0 | A | `04` §4.3, §11.1 | `GET /api/buildings`; `GET /api/dashboard`; `GET /api/dashboard?building_id=DEMO_ACCESS_BLOCK`; `GET /api/dashboard?include_demo=1` | `default_building_id` `CSE_BLOCK`, first in the list, `is_demo` false, `source` `DATASET`; the CSE dashboard counts 83 nodes, 5 anchors, 0 validated ramps and lists no demo building; the demo dashboard counts 3 validated ramps and `is_demo` true; `include_demo=1` adds the demo building to `buildings` only; SOS figures are counts (no reference, message or needs in the body) |
| TC-PL-05 | P0 | A | `04` §11.2–11.4, `06` §9.1 | Staff create, update, delete; invalid room; CSV preview with one bad row; commit with errors; commit valid; replace; then `VoiceIntent` with the staff rows | 201/200/200; `400 VALIDATION_ERROR` for an AMENITY or unknown room; preview marks only the bad line; commit with errors writes nothing; replace soft-deletes earlier rows; `GET /api/staff` returns the expected rows with room names; "Where is Kavya Rao?" resolves to the room with `target.staff` |
| TC-PL-06 | P0 | A | `04` §11.5–11.6 | Room override PUT/DELETE; compare `/api/graph` body, `ETag` and `graph_version` before and after; `GET /api/nodes?q=<override alias>`; timetable CRUD, overlap, import; `GET /api/timetable?now=2026-12-23T04:45:00Z` | Graph byte-identical and `graph_version` unchanged; the alias finds the room; overlap → `409 TIMETABLE_OVERLAP`; `2F_CLASSROOM_A245` IN_SESSION 10:00–11:00 (sample), `2F_CLASSROOM_A241` AVAILABLE |
| TC-PL-07 | P0 | A | `04` §11.7 | Announcements: one INFO, one NOTICE, one expired, one scheduled in the future | Public list = NOTICE then INFO (newest first within a severity); expired and future rows absent; the admin list shows all four |
| TC-PL-08 | P0 | A | `04` §11.0, §2.4 | Without `ADMIN_API_KEY`: `PUT /api/admin/studio/draft` with a 300 KB body. With a key: the same body without the key header, with a wrong key, then with the right key; a 20 KB body on `POST /api/route`; a 600 KB body to the studio with the right key | 503 `ADMIN_DISABLED`; 401 `ADMIN_KEY_INVALID`, 401; then accepted (200 or a validation answer); public route 413; 600 KB → 413 `PAYLOAD_TOO_LARGE`. The unauthenticated requests are answered before the body is read (the test streams the body slowly and the answer arrives first) |
| TC-PL-09 | P0 | A | `04` §11.9 | Underlay init → 3 chunks (out of order) → finalize → GET; an SVG underlay; a wrong SHA-256; a missing chunk; a PNG declared as JPEG | GET returns the exact bytes with `Content-Type`, `nosniff`, `Cache-Control: public, max-age=300`; the SVG response carries `Content-Security-Policy: default-src 'none'; style-src 'unsafe-inline'`; wrong hash → `422 UNDERLAY_REJECTED`; missing chunk → `409 UNDERLAY_INCOMPLETE`; wrong signature → 422 |
| TC-PL-10 | P0 | A | `04` §11.8, `03` §11.2 | Studio: save a CUSTOM_BUILDING draft (2 floors, valid), stale revision, validate an invalid draft (a 1:9 ramp), publish, then close the store and build a **new** `JsonStore` from the state it saved (persistence on, through an in-memory `runtimeIO`, so no file is written); overlay a placeholder floor of a copy of the dataset; delete | 409 `REVISION_CONFLICT`; validate lists `V05` with the ramp's edge code in `codes`; publish of the invalid draft → 422 `GRAPH_INVALID`; after publish `/api/buildings` lists it with `source: "STUDIO"` and routes work; the new store (restart) still serves it; the overlay is served instead of the dataset building with its own `graph_version`; delete restores the dataset building |
| TC-PL-11 | P0 | U | `04` §8.1–8.3, `05` §14.4 | `BW.parseQrPayload` with a scanned URL carrying `to=`; `BW.resolveDeepLink` for `?qr=G_ENTRANCE&to=2F_CLASSROOM_A245`, `?qr=2F_WAIT_POINT`; `BW.shareLinks(origin, …)` | `to` is kept (and taken from the scanned URL when present); the refuge is accepted as a verified start; share URLs are exactly those of `04` §8.5 for the given origin |
| TC-PL-12 | P0 | U | `06` §9.3 | `CctvLogic.smokeWaves(CSE payload, 'E04', 4)` | Wave 1 `[E04]`; every later wave holds only segments adjacent to the previous wave and not seen before, sorted; no segment appears twice |
| TC-PL-13 | P0 | U | UX-G1, UX-G2, TC-S-04, TC-Q-06, TC-D-03 (`tests/data.test.js`) | The scans over all five pages and their CSS/JS, `dashboard.html` and `admin.html` included | No inline script/style/`style=""`, no emoji or U+2600–27BF glyph, radii and `!important` within limits, no host but the allowed ones, no placeholder comment; version 3.0.0 in `package.json`, `package-lock.json`, `sw.js` and the landing footer |
| TC-PL-14 | P0 | A | `02` §10.2 | `GET /dashboard.html`, `/admin.html` | 200, `Content-Security-Policy` equal to `CSP_DIRECTIVES` directive by directive, `Cache-Control: no-cache` |
| TC-PL-15 | P0 | U | `02` §4.4 | `public/sw.js` | The shell lists `dashboard.html`, `dashboard.css`, `dashboard.js`, `admin.html`, `admin.css`, `admin.js`, `studio.js`; requests to `/api/admin/`, `/api/underlays/` and every non-GET request bypass the caches |
| TC-PL-16 | P0 | U | `04` §11.4 | `PlatformApi.parseCsv` with quotes, escaped quotes, CRLF, BOM, an empty trailing line; export of `=SUM(A1)` | Fields exactly as RFC 4180; the exported cell is `'=SUM(A1)` |
| TC-PL-17 | P0 | A | `04` §11.7 | KB edit of `placement.highest`; attempt to change `source`; delete | Merged entry keeps `source` `TP2026` and gains `edited`; `source` change → 400; delete restores the file text exactly |
| TC-V-13 | P0 | U | `06` §9.4 | Set P | 8 of 8; the corpus of §4.9.1 still 40/40 and set S 34/34 |
| TC-PL-20 | P0 | U | `05` §14.7 | `StudioLogic.parseDxf` on an ASCII DXF with `$INSUNITS`, LINE, closed LWPOLYLINE, POLYLINE/VERTEX, TEXT and MTEXT; `gradeOf`, `orthoWaypoints`, `suggestCode` | Units millimetres; 6 segments; bounds; texts with MTEXT formatting stripped; 0.45 m over 6 m → 1:13.3 within 1:12, 0.5 over 4.8 → 1:9.6 too steep; an L-shaped waypoint for a diagonal; codes valid and unique |
| TC-PL-21 | P1 | U | `03` §11.3, `05` §14.1, §14.6, §14.8 | Read `data/platform-seed.json` and the i18n tables of `public/common.js`; call `BW.tn` (the pure form of `BW.trn`) | Every seed safety-asset label names the place only: it neither starts with its type name ("Fire extinguisher") nor repeats "demo location — pending survey" or "synthetic", in EN and KN. No UI string uses a "(s)" / "(ಗಳು)" plural. `BW.tn` gives "1 lift", "0 lifts", "3 lifts", "1 hose reel", "2 first-aid boxes", "1 stair flight", and every counted key has `_one` and `_other` in both languages |
| TC-PL-18 | P1 | M | `05` §14 | Screens of `05` §14.13 in Chromium at 2× device scale; collision audit | 0 overlapping labels/chips, 0 clipped text, 0 console errors, 0 CSP violations |
| TC-PL-19 | P1 | DB | `03` §3 | Run `schema.sql` twice against MySQL 8.4 (container) and start the app against it | Both runs succeed; 16 tables; the app seeds and serves both buildings; v2.0.1's `ensureSchema` finds all its 7 tables |

## 7. Traceability

**Goals and journeys** (`01` §2, §5)

| Item | Test cases |
|---|---|
| G1 first-time visitor success | TC-UX-01 |
| G2 step-free routes only | TC-R-02, TC-R-10 |
| G3 evacuation route ≤ 2 s, online or offline | TC-E-01…TC-E-13, TC-O-02 |
| G4 voice accuracy | TC-V-01…TC-V-12 |
| G5 zero cost, survives DB outage | TC-D-01, TC-D-02 |
| G6 new building = data only | TC-D-05 |
| J1 QR entry → HoD | TC-Q-01, TC-R-05 |
| J2 step-free to 2F lab | TC-R-02 |
| J3 Kanglish voice | TC-V-02 |
| J4 crowd reroute | TC-C-02 |
| J5 fire evacuation | TC-E-01…TC-E-04 |
| J6 no safe route | TC-E-05…TC-E-08 |
| J7 plaque printing | TC-P-01, TC-P-02 |
| J8 live incident control | TC-A-01, TC-A-02 |

**Functional requirements** (`01` §6)

| Requirements | Test cases |
|---|---|
| FR-L-01…06 (landing) | TC-UX-02, TC-AX-01, TC-NF-02 |
| FR-M-01…06 (map, layout, floors) | TC-UX-03, TC-AX-04, TC-AX-05 |
| FR-M-07 (search) | TC-V-06 |
| FR-M-08…10 (selection, route display, steps) | TC-R-05, TC-R-02, TC-R-09 |
| FR-M-11 (audio guidance) | TC-V-09 |
| FR-M-12 (profile, avoid crowds) | TC-R-02, TC-R-03 |
| FR-M-13 (polling) | TC-A-01, TC-C-05 |
| FR-R-01 (weights) | TC-R-03 |
| FR-R-02 (step-free) | TC-R-02, TC-R-10 |
| FR-R-03 (hazards excluded) | TC-E-04 |
| FR-R-04 (transit-only interiors) | TC-R-10 |
| FR-R-05 (determinism) | TC-R-08 |
| FR-R-06 (`NO_ROUTE` reasons) | TC-R-06 |
| FR-R-07 (client fallback) | TC-O-01, TC-O-02 |
| FR-R-08 (reroute notice) | TC-C-02, TC-C-03, TC-A-01 |
| FR-Q-01…06 | TC-Q-01…TC-Q-06 |
| FR-V-01, FR-V-02 | TC-V-09, TC-V-02 |
| FR-V-03 | TC-V-10 |
| FR-V-04 | TC-V-01, TC-V-05, TC-V-12 |
| FR-V-05 | TC-V-04 |
| FR-V-06 | TC-V-08, TC-D-06 |
| FR-V-07 | TC-V-02, TC-R-07 |
| FR-C-01, FR-C-06 | TC-C-04, TC-C-07, TC-S-05 |
| FR-C-02, FR-C-04 | TC-C-01, TC-C-02, TC-C-03 |
| FR-C-03 | TC-E-03, TC-A-01 |
| FR-C-05 | TC-C-05 |
| FR-E-01 | TC-E-09 |
| FR-E-02 | TC-E-01, TC-E-02 |
| FR-E-03, FR-E-04 | TC-E-05…TC-E-08, TC-E-13 |
| FR-E-05 | TC-E-05, TC-E-10, TC-O-03 |
| FR-E-06, FR-E-07 | TC-E-12 |
| FR-A-01, FR-A-04 | TC-S-01 |
| FR-A-02 | TC-A-01, TC-A-03 |
| FR-A-03 | TC-A-02 |
| FR-P-01…04 | TC-P-01, TC-P-02, TC-P-03 |
| FR-O-01…03 | TC-O-01…TC-O-04 |
| FR-D-01 (building modularity) | TC-D-05 |
| FR-D-02 (canonical dataset, seed drift) | TC-D-03, TC-R-01 |
| FR-D-03 (dual-mode persistence) | TC-D-01, TC-D-02 |

**Non-functional requirements** (`01` §7)

| NFR | Test cases | NFR | Test cases |
|---|---|---|---|
| NFR-01 performance (server) | TC-NF-01 | NFR-07 portability | TC-Q-06 |
| NFR-02 performance (web) | TC-NF-02 | NFR-08 localisation | TC-V-12 |
| NFR-03 resilience | TC-D-01, TC-O-02 | NFR-09 maintainability | TC-D-03 |
| NFR-04 accessibility | TC-AX-01…TC-AX-05 | NFR-10 compatibility | TC-V-10, TC-NF-03 |
| NFR-05 security | TC-S-01…TC-S-04 | NFR-11 observability | TC-D-04 |
| NFR-06 privacy | TC-S-05 | NFR-12 data integrity | TC-E-10 |

## 8. Defect management

| Severity | Definition | Examples | Rule |
|---|---|---|---|
| S1 Critical | Could put someone in danger, or lose an SOS | An evacuation route through a lift or a blocked element; an SOS reported as sent but not stored | Stop testing that area; fix before anything else |
| S2 Major | A requirement fails with no workaround | No step-free route where one exists; a wrong room location; a Kannada string with the wrong meaning | Must be fixed before release |
| S3 Minor | A requirement fails with a workaround, or a cosmetic fault in a safety screen | A misaligned label in emergency mode | Fix, or record as a known issue with the project lead's approval |
| S4 Trivial | Cosmetic, outside safety screens | Spacing on the plaque index page | Backlog |

A defect is logged with the test case ID, build version (`app_version` and `graph_version`), device and browser, steps, expected and actual result, and a screenshot or log. Expected values come from this document; when the spec itself is wrong, the spec is corrected first and the change is recorded in the test report.

**Known non-defects** (do not log):

- In Chrome, TensorFlow.js triggers a CSP console message about WebAssembly. The library catches the error and works normally (`06` §6.2).
- Firefox has no speech recognition, so it shows no mic buttons (TC-V-10).
- Some devices have no Kannada voice. English speech with the on-screen notice is the specified behaviour (`06` §3.3).
- The first request to a sleeping Render free instance can take about 50 s. The client router covers routing and evacuation meanwhile (`08` §3).

## 9. Verification gates register

The anti-hallucination gates of `01` §9 and the design gates of `05` §13. A gate is closed only with the named evidence and a signature. RC-6 (`01` §11) allows a written waiver by the HoD for a pilot; a waiver is recorded in the Status column with its scope and date.

| Gate | What is confirmed | Owner | Evidence | Status | Signed (name, date) |
|---|---|---|---|---|---|
| A1 | Floor geometry: the 2F plan from `Adm-2Flr.pdf` (0.1604 m/pt, `03` §5.0) checked on site; ground and first floor CAD (both are placeholders); the assumed 1F core link `E80`; the plan orientation (`north_deg` 0 = sheet up) | BIET Estate / Civil + project team | G and 1F CAD drawings, the site-survey sheet and a calibrated `campus-graph.json` (`08` §7) | Open | |
| A2 | Room numbers and room functions: the unnumbered east-wing rooms, the stale "A242 9.51m²" and "Ladies Toilet A241 9.51m²" annotations, the printed seminar code "Semr-Adm" and the cubicle areas (`03` §5.0) | HoD, CSE | Signed room list; `PROJECT_DOCS` source set to `VERIFIED` (`06` §5.7) | Open | |
| A3 | 2026 placement figures and the T&P Dean's name | Training & Placement cell | Written confirmation; `TP2026` source set to `VERIFIED` (`06` §5.7) | Open — figures shown with "pending T&P sign-off" | |
| A4 | The Designated Wait Point (Corr-Ad1, by the Central Staircase) is acceptable as an area of rescue assistance | Campus fire / safety officer | Inspection note; the "pending Gate A4 sign-off" text removed from the node name | Open | |
| A5 | Assembly Point A is designated (the dataset names no place yet) | Campus safety officer | Confirmation note naming the place; `buildings.assembly_point` updated | Open | |
| A6 | Campus security phone number | Campus administration | Number set in `CAMPUS_SECURITY_PHONE` (`08` §2.2); until then the button stays hidden | Open | |
| A7 | Kannada UI, voice and instruction strings | Native-speaking faculty reviewer | Review sheet of `I18N`, `VOICE_TEXT`, router templates and `knowledge-base.json` | Open | |
| A8 | Hero video licence and availability | Project team | Licence record (`08` §8) | Open | |
| A9 | Domain `wayfinding.bietdvg.edu` and its CNAME | BIET IT administrator | DNS record and TLS check (`08` §4) | Open | |
| UX-G1 | Design lint patterns | Developer | `npm test` output | Open | |
| UX-G2 | Contrast pairs | Developer | TC-AX-02 output | Open | |
| UX-G3 | Screenshot review (360 × 800 and 1440 × 900) | Project team | Screenshot set | Open | |
| UX-G4 | Keyboard-only walkthrough of J1, J2, J5 | Tester | TC-AX-05 log | Open | |
| UX-G5 | Kannada strings reviewed | Native-speaking faculty reviewer | Same evidence as A7 | Open | |
| UX-G6 | Printed plaque scan test | Tester | TC-P-03 log (`08` §6.4) | Open | |

## 10. Release checklist (`01` §11)

| Criterion | Evidence |
|---|---|
| RC-1 All Must FRs; all P0 tests pass; no P1 failures open | The test report (§11) with every case of §6 |
| RC-2 `npm test`, `npm run verify:data`, `npm run verify:graph` pass | CI run of the release commit |
| RC-3 Lighthouse mobile: Performance ≥ 85, Accessibility ≥ 95, Best Practices ≥ 95 | TC-NF-02 reports for landing and navigator |
| RC-4 Render + TiDB, `db_mode: "mysql"`, fallback verified in staging | TC-D-01, TC-D-02 |
| RC-5 33 plaques printed from the production origin and scanned on Android and iOS during the installation walk | TC-P-01 on production; the `08` §6.4 log |
| RC-6 Gates A1–A9 signed or waived in writing | §9 register |

## 11. Test report template

```text
Release candidate:  app_version ……  graph_version ……  commit ……
Environment:        staging URL ……  DB mode ……  date ……
Tester(s):          ……

Summary:            P0 …/…  passed   P1 …/…  passed   P2 …/…  passed
Open defects:       S1 …  S2 …  S3 …  S4 …   (IDs)
Voice:              corpus …/40   set S …/34
Gates:              closed …/15   waived ……

Per case:           ID | result (PASS / FAIL / BLOCKED / N/A) | device + browser | defect ID | notes
Spec corrections:   section | old value | new value | reason
Sign-off:           project lead …… date ……
```
