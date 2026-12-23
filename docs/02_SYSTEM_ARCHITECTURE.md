# 02 — System Architecture

**Status:** v3.0 (app 3.0.0, dataset 3.0.0) · **Date:** 2026-12-23
**Depends on:** `01_PRD.md` · **Feeds:** `03`, `04`, `07`, `08`

---

## 1. Architecture principles

| # | Principle | Consequence |
|---|---|---|
| AP-1 | **Data, not code, describes buildings** | Routing, rendering, QR plaques and voice vocabulary are all derived from the graph dataset. A new block means new rows only (§8) |
| AP-2 | **One routing engine, two runtimes** | `services/router.js` is an isomorphic (UMD) module. The server runs it for normal requests. The browser runs the same file when the server is cold, slow or offline (§6). Results are identical by construction |
| AP-3 | **Fail safe, not fail closed** | DB down → JSON mode. API down → client routing. Camera denied → manual location. STT unsupported → text box. No single failure blocks evacuation guidance |
| AP-4 | **Origin-relative everything** | No hostname appears in code. `fetch('/api/...')`, `new URL('/navigator.html', location.origin)`. Domain migration needs zero edits (§9) |
| AP-5 | **Simulation cannot weaken safety** | Request-scoped overrides can add hazards and raise crowd density. They can never remove a live hazard or lower live density (§7.3) |
| AP-6 | **Minimal dependencies** | Server: `express`, `mysql2`, `helmet`, `compression`, `dotenv`. Browser: no framework. Heavy libraries (TF.js, COCO-SSD, html5-qrcode, qrcode) are loaded on demand from pinned CDN URLs |
| AP-7 | **Deterministic and testable** | Pure functions for routing, instruction generation and intent parsing, tested with Node's built-in `node --test` (no test framework dependency) |

## 2. High-level architecture

```mermaid
flowchart LR
  subgraph Client["Browser (phone / laptop) — vanilla HTML/CSS/JS"]
    L["index.html + landing.js<br/>hero, floor-stack explorer"]
    N["navigator.html + navigator.js<br/>SVG map, search, route UI"]
    V["voice.js<br/>STT/TTS + intent engine"]
    C["cctv.js<br/>COCO-SSD webcam + sliders + hazards"]
    P["qr-plaques.html<br/>A4 plaque generator"]
    CM["common.js<br/>API client, i18n, cache"]
    RL["/lib/router.js<br/>(same file as services/router.js)"]
    SW["sw.js<br/>app-shell + graph cache"]
  end
  subgraph Server["Render.com web service — Node.js 24 LTS"]
    S["server.js<br/>Express app, middleware, REST routes"]
    R["services/router.js<br/>crowd-weighted Dijkstra, evacuation"]
    D["db.js<br/>DataStore adapter (MySQL | JSON)"]
    J["data/campus-graph.json<br/>data/knowledge-base.json"]
  end
  DB[("TiDB Cloud Starter<br/>MySQL-compatible, TLS")]
  CDN["jsDelivr / unpkg (pinned)<br/>tfjs, coco-ssd, html5-qrcode, qrcode"]
  GCS["storage.googleapis.com<br/>COCO-SSD model weights"]

  L & N & P --> CM
  N --> V & C & RL
  CM -- "HTTPS /api/*" --> S
  S --> R
  S --> D
  D -- "mysql2/promise + TLS" --> DB
  D -. "fallback / seed" .-> J
  C -. "on demand" .-> CDN
  C -. "model.json + shards" .-> GCS
  N -. "scanner on demand" .-> CDN
  P -. "qrcode@1.4.4" .-> CDN
  SW -. "caches" .-> CM
```

### 2.1 Runtime topology

| Environment | Web | Database | URL |
|---|---|---|---|
| Local dev | `npm start` (port `3000`) | Local MySQL 8 **or** none (JSON mode) | `http://localhost:3000` |
| Staging/Prod (Phase 1) | Render free web service (1 instance, 512 MB) | TiDB Cloud Starter (serverless, TLS, port 4000) | `https://biet-wayfinding.onrender.com` |
| Prod (custom domain) | Same service | Same | `https://wayfinding.bietdvg.edu` (CNAME → Render) |

## 3. Component inventory

| Component | File(s) | Responsibility |
|---|---|---|
| HTTP server | `server.js` | Express app. Security headers, compression, JSON parsing (16 KB limit; 512 KB on the admin upload routes after authentication, §5.1), rate limiting, admin auth, REST routes, static hosting, `/lib/router.js` mapping, error handler, graceful shutdown |
| Platform API | `services/platform-api.js` | v3 routes of `04` §11: dashboard, staff, room overrides, timetable, announcements, safety assets, KB edits, Map Studio, underlays. Mounted by `createApp` before the admin router |
| Platform store | `services/platform-store.js` | v3 tables (`03` §3, §11): an in-memory cache used by both stores, written through to MySQL with `conn.execute` and `?` placeholders, or to `data/runtime-state.json` in JSON mode when persistence is on. Seeds `data/platform-seed.json` once by fixed id |
| Data adapter | `db.js` | `DataStore` interface with `MySqlStore` and `JsonStore` implementations, mode selection, auto-seed, live-state cache, alert outbox, and the read-time merge of published Studio graphs (`03` §11.2) |
| Routing engine | `services/router.js` | Graph indexing, constraint filtering, crowd-weighted Dijkstra, evacuation/refuge selection, polyline building, turn-by-turn instructions (en/kn). UMD, no Node APIs |
| Canonical dataset | `data/campus-graph.json` | Buildings, floors (+ `plan_json`), nodes, edges, CCTV feeds, hazard presets |
| Knowledge base | `data/knowledge-base.json` | Placement and campus facts with provenance (`06` §5). Admin edits live in `kb_overrides` and are merged on read |
| Platform seed | `data/platform-seed.json` | Demo safety-asset pins (pending survey) and the sample timetable (`03` §11.3) |
| Seed builder | `scripts/build-seed.js` | Generates `seed.sql` from the canonical dataset. `--check` mode detects drift |
| Graph verifier | `scripts/verify-graph.js` | Integrity rules (`03` §7) |
| Smoke checker | `scripts/smoke.js` | Checks a running deployment from outside: health, config, graph, route, evacuation, status, security headers, manifest and service worker (`08` §3.6). Uses only Node built-ins and the app's own modules |
| Design tokens | `public/tokens.css` | `@font-face`, colour/type/spacing tokens, base reset, focus ring and shared components (buttons, chips, toasts, banners, the unified top navigation) for all five pages (`05` §12, §14.1) |
| Shared client lib | `public/common.js` | `api()` with timeouts/retry, graph cache (memory + `localStorage` + SW), i18n dictionary, `escapeHTML`, formatters, toast, origin helpers, the top-navigation language toggle, the inline SVG icon set, and the floor-plan renderer `buildFloorSVG` used by every page that draws a plan (`05` §8). Its pure helpers (`parseQrPayload`, `plaqueUrl`, formatters) are also exported UMD-style as `BW` so Node tests can load them |
| Landing | `public/index.html`, `landing.css`, `landing.js` | Hero video logic, quick-start, floor-stack explorer, health/version footer |
| Navigator | `public/navigator.html`, `navigator.css`, `navigator.js` | App state store, SVG renderer, pan/zoom, search, QR handling, route UI, emergency UI, bottom sheet, polling |
| Voice | `public/voice.js` | Intent engine (UMD, testable) + STT/TTS controller + voice panel UI |
| CCTV & hazards | `public/cctv.js` | Drawer UI, COCO-SSD webcam counter, density sliders, hazard toggles, simulation/live scope, rescue queue (admin) |
| Plaques | `public/qr-plaques.html`, `qr-plaques.css`, `qr-plaques.js` | Generates printable A4 plaques from `/api/graph`. CSS and JS are external files so the CSP never needs `'unsafe-inline'` |
| Dashboard | `public/dashboard.html`, `dashboard.css`, `dashboard.js` | Building statistics and live counts from `GET /api/dashboard`, printable A4 report (`05` §14.2) |
| Admin console | `public/admin.html`, `admin.css`, `admin.js` | Key sign-in, announcements, staff seating, room details, timetable, safety assets, KB editor, live command map (`05` §14.3) |
| Map Studio | `public/studio.js`, `public/vendor/pdfjs/` | Calibrate-and-trace floor editor inside the admin console; pdf.js 6.5.438 vendored same-origin, loaded on demand (`05` §14.7) |
| PWA | `public/manifest.json`, `public/sw.js`, `public/icons/*` | Installability, offline shell, graph caching |
| Tests | `tests/*.test.js` | Router, API (in-process server on an ephemeral port, JSON mode; `server.js` exports `createApp({ dataset })` and listens only when run directly), voice intents, client logic (`BW`, `CctvLogic`), data verification |

> **Approved-additions notice.** The brief's target tree is extended with `data/`, `scripts/`, `tests/`, `public/tokens.css`, `public/common.js`, `public/sw.js`, `public/qr-plaques.css`, `public/qr-plaques.js`, `public/icons/`, `public/media/`, `public/fonts/`, `README.md`, `.gitignore`, `package-lock.json`, `.github/workflows/ci.yml`, `scripts/smoke.js`. Each addition exists to satisfy a stated requirement (dataset synchronisation FR-D-02, offline/PWA FR-O-*, testability NFR-09, self-hosted fonts NFR-02, strict CSP NFR-05, reproducible installs and the CI gate RC-2, production smoke checks `08` §3.6). Approving this document approves these additions.

## 4. Frontend architecture

### 4.1 Script loading

All first-party scripts are classic scripts loaded with `defer` (no bundler, no build step), in dependency order:

| Page | Scripts (in order) |
|---|---|
| `index.html` | `common.js`, `/lib/router.js`, `landing.js` (the live preview card and the floor inspector compute routes on the device) |
| `navigator.html` | `common.js`, `/lib/router.js`, `voice.js`, `cctv.js`, `navigator.js` |
| `qr-plaques.html` | `common.js`, `/lib/router.js`, `qr-plaques.js`. The router computes each plaque's emergency strip at print time (`05` §7.4.2). `qrcode@1.4.4` is loaded with a dynamic `<script>` once the graph arrives |
| `dashboard.html` | `common.js`, `dashboard.js` |
| `admin.html` | `common.js`, `/lib/router.js`, `admin.js`, `studio.js`. `studio.js` imports `/vendor/pdfjs/pdf.min.mjs` with a dynamic `import()` only when a PDF is opened |

On-demand third-party libraries are injected by `common.loadScript(url, {integrity})` only when needed (pinned versions, `crossorigin="anonymous"`):

| Library | URL (pinned) | Global | Loaded when | `integrity` (SRI, SHA-384) |
|---|---|---|---|---|
| html5-qrcode 2.3.9 | `https://unpkg.com/html5-qrcode@2.3.9/html5-qrcode.min.js` | `Html5Qrcode` | User opens "Scan QR" | `sha384-8GEJdirt7OvFgxhruTRoBm/DjHR65UAExCYejP7ePTa5Pk+iF2/UNJdpS4sZvmLj` |
| TensorFlow.js 4.22.0 | `https://cdn.jsdelivr.net/npm/@tensorflow/tfjs@4.22.0/dist/tf.min.js` | `tf` | User taps "Start webcam AI" | `sha384-vE8hbVJ4lezako5rlvE7bY0BVzWlFhZncPlckrqNwcUQpVtgbENTgZ8TBbnPjZre` |
| COCO-SSD 2.2.3 | `https://cdn.jsdelivr.net/npm/@tensorflow-models/coco-ssd@2.2.3/dist/coco-ssd.min.js` | `cocoSsd` | After TF.js loads | `sha384-7qLdgfEQyO9ZQi9ArRHigK+IBto4XPk468jAqc+fnsXaZIcMAhQeLwzggRK7aESl` |
| qrcode 1.4.4 | `https://cdn.jsdelivr.net/npm/qrcode@1.4.4/build/qrcode.min.js` | `QRCode` | Plaque page load | `sha384-0RsG1yo/crf/1Qc14sho26SXXOTngNCjgJw7fuvXBt9W/OChF/Ijx+aUuBDqQwEk` |

**pdf.js (Map Studio only) is vendored, not loaded from a CDN.** `public/vendor/pdfjs/` holds `pdf.min.mjs`, `pdf.worker.min.mjs`, `standard_fonts/`, `LICENSE` (Apache-2.0) and `VERSION` from the npm tarball `pdfjs-dist@6.5.438` (fetched from registry.npmjs.org on 2026-12-23; the `VERSION` file records the SHA-384 of both scripts, computed with `openssl dgst -sha384 -binary <file> | openssl base64 -A`). Same-origin files need no SRI and no CSP change: the module is fetched from `'self'` and its worker runs from `'self'` (`worker-src 'self'`). Version 6.5.438 is newer than 4.2.67, the first release without CVE-2024-4367 (arbitrary script execution from a crafted font); the Studio also passes `disableFontFace: true` (glyphs drawn as paths, no font loading), `useWasm: false` (no WebAssembly, which the CSP does not allow) and leaves `enableXfa` off. The vendored files are third-party code: the first-party lints (UX-G1, TC-S-04, TC-Q-06, TC-D-03) scan `.js`, `.css` and `.html`, and the vendored scripts are `.mjs`.

These paths were checked against the published npm tarballs on 2026-12-12, and the SRI hashes were computed from the same files (`openssl dgst -sha384 -binary <file> | openssl base64 -A`). Sizes: html5-qrcode 376,021 B, tf.min.js 1,469,843 B, coco-ssd.min.js 9,299 B, qrcode.min.js 55,131 B. A CDN that serves different bytes fails the integrity check, and the feature then reports "Could not load a required library" instead of running unverified code. `qrcode@1.5.x` **no longer ships a browser bundle**, so 1.4.4 is pinned on purpose. COCO-SSD's default base `lite_mobilenet_v2` fetches weights from `https://storage.googleapis.com/tfjs-models/savedmodel/ssdlite_mobilenet_v2/model.json`.

### 4.2 Navigator state model

`navigator.js` keeps one immutable-update store (`createStore(initial)`) with subscribe/dispatch. Rendering is a pure function of state. There is no framework.

```text
state = {
  building_id: 'CSE_BLOCK', graph: Graph|null, graphVersion: string,
  floor: 'G'|'1F'|'2F',
  start: { code, verified: boolean, source: 'qr'|'manual'|'tap'|'voice' } | null,
  destination: { code } | null,
  profile: 'standard'|'accessible', avoidCrowds: true,
  emergency: false,
  route: RouteResult|null, routeSource: 'server'|'local', routeStale: false,
  live: { densities: {CAM-xx: number}, blockedEdges: string[], blockedNodes: string[], stateVersion: number, fetchedAt: ISO },
  sim:  { densities: {...}, blockedEdges: [...], blockedNodes: [...] },   // simulation scope
  scope: 'simulation'|'live', adminKeyPresent: boolean,
  ui: { sheet: 'peek'|'half'|'full', drawerOpen, voiceOpen, scannerOpen, stepIndex, lang: 'en'|'kn', toast },
  net: { online: boolean, apiHealthy: boolean, dbMode: 'mysql'|'json'|null }
}
```

Effects (fetching, TTS, polling) subscribe to state slices. Route recomputation is debounced by 300 ms. Slider-driven density changes are debounced by 600 ms.

### 4.3 Rendering pipeline (SVG)

1. `buildFloorSVG(graph, floorCode)` creates the static architectural layers once per floor and caches them as a `DocumentFragment` (`05` §8 layer order).
2. Dynamic layers (crowd, hazard, route, labels, you-are-here) are re-rendered on relevant state changes only.
3. Pan/zoom updates the outer `<svg viewBox>`. Label font sizes are counter-scaled on `requestAnimationFrame` so the rendered size stays ≥ 11 px.
4. Portrait rotation (`05` §8.6) is a single transform on `#plan-root`. Hit-testing uses SVG's native event targeting, so no coordinate math is needed for taps.

### 4.4 Service worker (`public/sw.js`)

| Request | Strategy |
|---|---|
| App shell (`/`, `/index.html`, `/navigator.html`, `/qr-plaques.html`, `/dashboard.html`, `/admin.html`, CSS, first-party JS including `studio.js`, `/lib/router.js`, fonts, icons, poster) | Pre-cached on install (versioned cache `bw-shell-v<APP_VERSION>`). Network-first for HTML, cache-first for static assets. The vendored pdf.js is not pre-cached (1.7 MB, admin only); the browser HTTP cache keeps it |
| `GET /api/graph` | Stale-while-revalidate (`bw-data`) |
| `GET /api/status`, `GET /api/knowledge`, and the v3 public reads `GET /api/staff`, `/api/room-overrides`, `/api/timetable`, `/api/announcements`, `/api/safety-assets`, `/api/dashboard` | Network-first with a 3 s timeout, then cache |
| Every non-GET request (writes and uploads), `/api/admin/*` (any method, Studio and underlay uploads included), `/api/underlays/*`, `/api/rescue-alerts` (any method), `/api/hazards`, `PUT /api/cctv/*` | **Never cached** (network only) |
| Third-party CDN scripts and model weights | Not intercepted. The browser HTTP cache handles them |

## 5. Backend architecture

### 5.1 Middleware order (`server.js`)

1. `app.disable('x-powered-by')`; `app.set('trust proxy', TRUST_PROXY)`. The default `1` trusts one proxy hop in front of the app. The rate limits depend on `req.ip` being the caller's public address, so every new deployment checks it (`08` §3.6).
2. Request ID (`crypto.randomUUID()`) plus a structured access log line on finish (`{t, id, method, path, status, ms}`). Query strings are never logged; the one exception is the anchor code of a plaque scan (§13).
3. `helmet()` with the CSP in §10.2. `compression()`.
4. `express.json({ limit: '16kb' })` for every `/api` path except the admin upload groups matched by `ADMIN_UPLOAD_PATH` (`/api/admin/underlays*`, `/api/admin/studio/*`, `/api/admin/staff/import`, `/api/admin/timetable/import`). Those run `requireAdmin` first and only then `express.json({ limit: '512kb' })`, so an unauthenticated caller is refused (`401`/`503`/`429`) before its body is read (`04` §11.0). Invalid JSON → `400 INVALID_JSON`.
5. Rate limiters of `04` §2.3 (in-memory fixed windows per IP). Reads served from memory, including the `/api/status` poll, are never limited. Exceeding a limit → `429 RATE_LIMITED` with `Retry-After`.
6. Routes: public API → platform API (`services/platform-api.js`; its admin routes carry `requireAdmin`) → admin API (`requireAdmin`) → `/lib/router.js` → static `public/` with cache headers (§11).
7. `404` JSON for unknown `/api/*`. `404` HTML page fallback for other paths (redirects to `/`).
8. Central error handler: maps known `AppError` codes. Unknown errors → `500 INTERNAL_ERROR` without stack traces in production.

### 5.2 Module boundaries

```text
server.js ──uses──► db.js (DataStore)       ──► mysql2/promise | data/*.json
          ──uses──► services/router.js     (pure; receives graph + state)
          ──reads─► data/knowledge-base.json (via DataStore.getKnowledge(), KB edits merged)
          ──mounts► services/platform-api.js ──uses──► DataStore.platform (services/platform-store.js)
                                             ──uses──► scripts/verify-graph.js (Studio pre-flight)
```

`server.js` and `platform-api.js` never build SQL. `router.js` never does I/O. `db.js` never knows routing rules.

### 5.3 Dual-mode DataStore (`db.js`)

**Interface** (both implementations; every method async):

| Method | Returns |
|---|---|
| `init()` | `{ mode, details }`. Connects, verifies schema, auto-seeds |
| `getMode()` | `'mysql' \| 'json'` |
| `listBuildings()` | `Building[]`, the default building first, published Studio graphs merged in (`source: "STUDIO"`) |
| `getGraph(buildingId)` | `{ building, floors, nodes, edges, cctv_feeds, hazard_presets, graph_version }` |
| `getLiveState(buildingId)` | `{ densities, blockedEdges, blockedNodes, hazards[], state_version, updated_at }` |
| `setHazards(buildingId, {blockedEdges, blockedNodes, hazardType, note, actor})` | new live state |
| `clearHazards(buildingId, actor)` | new live state |
| `setFeedDensity(feedCode, {people_count?, crowd_density?, source})` | updated feed |
| `createRescueAlert(alert)` | `{ alert, persisted: 'mysql' \| 'memory' }` |
| `listRescueAlerts({buildingId, status})` | `RescueAlert[]` |
| `updateRescueAlert(id, {status, actor, note})` | `RescueAlert` |
| `getKnowledge()` | `{ text, data }`: the KB with the `kb_overrides` edits merged (`04` §4.11) |
| `platform` | The `PlatformStore` of `services/platform-store.js`: `list(table, buildingId)`, `get`, `create`, `update`, `remove`, `replaceAll`, Studio (`listStudio`, `getStudio`, `saveStudioDraft`, `publishStudio`, `deleteStudio`) and underlay (`createUnderlay`, `putUnderlayChunk`, `finalizeUnderlay`, `readUnderlay`, `deleteUnderlay`) methods. Reads are synchronous from its cache; writes are async |
| `defaultBuildingId()` | The first non-demo **dataset** building (`CSE_BLOCK`), independent of the store's sort order |
| `health()` | `{ mode, connected, latency_ms, outbox_pending }` |
| `close()` | graceful pool shutdown |

**Mode selection algorithm (`init`)**

```text
if DB_MODE == 'json'                         → JsonStore (forced)
else if MYSQL_HOST is empty                  → JsonStore (reason: 'unconfigured')
else try within DB_CONNECT_TIMEOUT_MS (5000):
       create pool (ssl when MYSQL_SSL=true; minVersion TLSv1.2; rejectUnauthorized true)
       SELECT 1
       verify tables exist (buildings, floors, nodes, edges, cctv_feeds, rescue_alerts, hazard_events,
         staff_assignments, room_overrides, timetable_entries, announcements, safety_assets, kb_overrides,
         studio_graphs, map_underlays, map_underlay_chunks)
         missing tables and DB_AUTO_MIGRATE=true → execute schema.sql statements
       for each building in data/campus-graph.json: if DB_AUTO_SEED=true and (no nodes stored for it,
         or stored graph_version ≠ dataset graph_version) → (re)seed it in one transaction (03 §4)
       → MySqlStore
     on any failure → log warn {reason}, JsonStore (reason: 'unreachable'),
       and if DB_MODE == 'mysql' (strict) → exit(1) instead (for CI against real DB)
```

**JSON mode semantics.** The dataset is loaded from `data/campus-graph.json`. Mutable runtime state (densities, hazards, alerts) lives in memory and is written to `data/runtime-state.json` at most once every 2 s (best effort, atomic rename). On Render the filesystem is ephemeral, so JSON-mode runtime state does **not** survive restarts. `/api/health` reports this as `durable: false`.

**Runtime failover (MySQL mode).** Reads of the static graph come from an in-memory snapshot loaded at boot (refreshed every 300 s or when `graph_version` changes), so routing never waits on the database. Live-state reads use a 2 s TTL cache. If a live-state query fails, the last good state is served with `stale: true`. If a rescue-alert insert fails, the alert goes to the **outbox** (memory), the response says `persisted: "memory"`, and a timer retries every 15 s until the insert succeeds (idempotent via `client_ref` UNIQUE key). Hazard writes that fail return `503 DB_UNAVAILABLE`. A safety officer must know when a hazard did not persist.

**Connection settings (mysql2/promise; checked against mysql2 3.26.6):** `connectionLimit: 5`, `maxIdle: 2`, `idleTimeout: 60000`, `waitForConnections: true`, `queueLimit: 50`, `connectTimeout: DB_CONNECT_TIMEOUT_MS` (5000), `enableKeepAlive: true`, `namedPlaceholders: true`, `timezone: 'Z'`, `decimalNumbers: true`, `ssl: MYSQL_SSL === 'true' ? { minVersion: 'TLSv1.2', rejectUnauthorized: true, verifyIdentity: true, ca: MYSQL_SSL_CA (optional PEM) } : undefined`.

- TiDB Cloud Starter uses Let's Encrypt certificates, which chain to a public root, so Node's default CA store is enough. `MYSQL_SSL_CA` is only for private CAs.
- `verifyIdentity: true` is required. Without it, mysql2 checks the certificate chain but not the host name.
- `MYSQL_SSL=false` is accepted only when `MYSQL_HOST` is a loopback host (`localhost`, `127.0.0.1`, `::1`), as with a local or CI MySQL container (`08` §1.5, §1.7). For loopback only, `db.js` sets `allowPublicKeyRetrieval: true`. Without it, mysql2 refuses the RSA key exchange that MySQL 8.4's default `caching_sha2_password` plugin needs on a connection without TLS. For any other host with `MYSQL_SSL=false`, `db.js` logs an `error` and does not connect; it continues as if the database were unreachable. Database credentials therefore never cross a network in clear text.
- mysql2 runs its idle-connection reaper only when `maxIdle` is below `connectionLimit`. The reaper then closes free connections idle for more than `idleTimeout` (60 s). That is well before the TiDB public endpoint's 340 s idle cut-off, which TCP keep-alive cannot prevent (`08` §3.4).
- Every database call goes through one `withConnection` helper. It destroys, instead of releasing, a connection first used more than 300 s earlier. TiDB Cloud recommends a maximum connection lifetime because it may close connections that are older than 30 minutes.
- A read that fails with a connection-level error (`PROTOCOL_CONNECTION_LOST`, `ECONNRESET`, `EPIPE`, `ETIMEDOUT`) is retried once on a new connection. A write is retried once only if the connection fails while its transaction is being started. Any later failure follows the failover rules above.

## 6. Isomorphic routing and offline fallback

```mermaid
sequenceDiagram
  participant U as User
  participant N as navigator.js
  participant API as server.js
  participant LR as /lib/router.js (browser)
  U->>N: choose destination
  N->>API: POST /api/route {from,to,profile,avoid_crowds,simulation}
  alt response within 4 s
    API-->>N: 200 {status:"OK", route…}
    N->>N: render (routeSource='server')
  else timeout / network error / 429 / 5xx
    N->>LR: Router.route(cachedGraph, request, mergeState(cachedLive, sim))
    LR-->>N: same RouteResult shape
    N->>N: render + badge "Computed on device"
  end
```

- The router file is served by Express at `/lib/router.js` with `Cache-Control: public, max-age=300` and pre-cached by the SW.
- `Router.version` (semver string) is included in every route response. The client logs a console warning if the server and local versions differ (stale cache). The SW update cycle resolves it.
- **Evacuation always starts a local computation in parallel** with the server request and renders whichever result arrives first (the server result replaces the local one if it arrives within 4 s). On a Render cold start the user gets guidance immediately.

## 7. Live state, simulation scope and propagation

### 7.1 State sources

| Source | Who can write | Persisted | Visible to |
|---|---|---|---|
| Live hazards (`hazard_events` active rows) | Admin (X-Admin-Key) | Yes (DB or JSON memory) | Everyone, via `/api/status` |
| Live densities (`cctv_feeds.crowd_density`) | Admin, or the admin's webcam AI counter in live scope | Yes | Everyone |
| Simulation overrides | Any user, in the drawer | No (browser memory only) | Only that browser |

### 7.2 Propagation

Clients poll `GET /api/status?building_id=…` every 10 s (every 2 s in emergency mode; paused when `document.hidden`). The response carries `state_version`. If it changed, the client merges the new live state and recomputes the active route; the shown path changes only under the reroute hysteresis rule (`06` §7.3). A live change therefore reaches every client within ≤ 10 s (≤ 2 s during an emergency). Server-Sent Events are deliberately not used. Render free instances and some campus proxies handle long-lived connections poorly, and polling is enough at this scale (`08` §9.4 covers when to move to SSE).

### 7.3 Merge rule (both runtimes)

```text
effective.blockedEdges = live.blockedEdges ∪ sim.blockedEdges
effective.blockedNodes = live.blockedNodes ∪ sim.blockedNodes
effective.density[f]   = max(live.density[f] ?? 0, sim.density[f] ?? 0)   for each feed f
```

Simulation can never reopen a live-blocked element or hide a live crowd (AP-5).

## 8. Modular building ("plugin") architecture

A **building plugin** is purely data:

| Data | Table / file | Notes |
|---|---|---|
| Building record | `buildings` | `building_id` (e.g., `MECH_BLOCK`), name, `m_per_unit`, viewBox, assembly point |
| Floors | `floors` | `level_index` drives up/down wording and the descent-only emergency rule |
| Plan geometry | `floors.plan_json` | Outline, spaces, doors, stairs, lifts, ramps (`03` §6) |
| Nodes & edges | `nodes`, `edges` | Node `code` is **globally unique**. New buildings prefix codes with a short building tag (`ME_G_ENTRANCE`). The CSE building keeps un-prefixed codes |
| Cameras | `cctv_feeds` | Optional |

Engine guarantees that make this work:

- The router reads only generic attributes (`type`, `is_accessible`, `is_transit`, `is_exit`, `is_refuge`, `level_index`, `distance_m`, `cctv_feed`). There are no building-specific branches.
- The renderer draws any `plan_json` that matches the schema.
- **Map Studio (v3)** creates a building at runtime without a release: Option B (`CUSTOM_BUILDING`) traces a new building over an underlay and publishes it to `studio_graphs`; it is served beside the dataset buildings after passing V01–V20 (`03` §11.2). Option A (`OVERLAY_FLOOR`) replaces a placeholder floor of a dataset building. Export writes a `campus-graph.json`-shaped file, so a Studio building can later become dataset data through the normal spec-first route (`08` §9.1).
- The QR param `?qr=CODE` resolves the building automatically from the node (codes are globally unique), so plaques never need a building parameter.
- Voice vocabulary is built at runtime from node names and aliases.
- Inter-building connectors (Phase 2): an edge whose endpoints are in different buildings, of type `OUTDOOR` (`08` §9.2). The routing algorithm needs no change, because buildings are only node partitions. The graph payload, the route API and the UI need the Phase 2 changes listed in `08` §9.2. Phase 1 serves one building per graph, and its navigator has no building switcher (`08` §9.1).

## 9. URL strategy and domain migration

| Rule | Implementation |
|---|---|
| API calls | Relative: `fetch('/api/route', …)` |
| Page links | Relative: `href="navigator.html?qr=G_ENTRANCE"` |
| QR payload | `new URL('/navigator.html?qr=' + encodeURIComponent(code), window.location.origin).href` (plaque page; optional override FR-P-04) |
| Manifest | `"start_url": "/navigator.html?source=pwa"`, `"scope": "/"` |
| Server | Binds `process.env.PORT` (Render injects it). No `BASE_URL` needed for routing. `PUBLIC_BASE_URL` (optional) is used only in log lines and the startup banner |
| Canonical host | Optional `CANONICAL_HOST=wayfinding.bietdvg.edu`: when set, requests on other hosts (e.g., `*.onrender.com`) get `301` to the canonical host for **HTML pages only**. API calls are never redirected, so old installed PWAs keep working |

Migration path `localhost → biet-wayfinding.onrender.com → wayfinding.bietdvg.edu` changes only DNS and env vars (`08` §4). Printed plaques must be generated **from the final production origin** (FR-P-03).

## 10. Security architecture

### 10.1 Threats and controls

| Threat | Control |
|---|---|
| Public user tampering with hazards/densities for everyone | Writes require `X-Admin-Key`, compared with `crypto.timingSafeEqual` on SHA-256 digests. Admin routes disabled when `ADMIN_API_KEY` is unset (`503 ADMIN_DISABLED`) |
| SOS spam / flooding | 20 new alerts / 10 min / IP, or 200 while the building has an active incident (`04` §2.3). Body ≤ 16 KB. Message ≤ 280 chars. Node must exist. Duplicate `client_ref` returns the original alert (idempotent) |
| One person on a shared campus IP (NAT) using up a limit for everyone | Live-state reads are never limited. A `429` on a route request makes the client route on the device. Failed admin keys never block the correct key (`04` §2.2–2.3) |
| Malicious QR codes (phishing) | Scanner accepts only navigator URLs with a valid anchor code, or bare codes. It never navigates to arbitrary URLs (FR-Q-03) |
| XSS via names, aliases, alert messages | All dynamic text inserted with `textContent` or `escapeHTML`. No `innerHTML` with data. Strict CSP |
| Admin key leakage | Key kept in `sessionStorage` only (cleared when the tab closes), sent only over HTTPS in production (HSTS via helmet), never logged |
| SQL injection | Parameterised queries only. The v3 platform store uses `conn.execute` with `?` placeholders; the v1 queries in `db.js` use mysql2 named placeholders (`namedPlaceholders: true`) through `conn.query`, which escapes every value client-side. Table and column names come from constants in code, never from input |
| Large-body denial of service on admin uploads | Authentication before the body is read on the 512 KB routes (§5.1); 16 KB everywhere else |
| Script in an uploaded SVG underlay | Served with `Content-Security-Policy: default-src 'none'; style-src 'unsafe-inline'` and `nosniff`, shown only through `<img>` / `<image href>`, never inserted as markup; `<!DOCTYPE`/`<!ENTITY` refused (`04` §11.9) |
| Malicious PDF opened in the Studio | pdf.js 6.5.438 (≥ 4.2.67, CVE-2024-4367 fixed), `disableFontFace: true`, `useWasm: false`, XFA off, runs only in the admin console |
| Spreadsheet formula injection from a CSV export | Cells starting with `=`, `+`, `-`, `@` are prefixed with `'` on export (`04` §11.4) |
| Personal data on public endpoints | `GET /api/dashboard` returns SOS counts only; staff entries carry name, designation and room, never phone or e-mail (no such columns exist) |
| Clickjacking | `frame-ancestors 'none'` |
| Webcam privacy | Frames processed in-browser. Nothing uploaded. Camera indicator and stop button always visible |

### 10.2 Content Security Policy

```text
default-src 'self';
script-src 'self' https://cdn.jsdelivr.net https://unpkg.com;
style-src 'self';
img-src 'self' data: blob:;
font-src 'self';
media-src 'self' https: blob:;
connect-src 'self' https://storage.googleapis.com https://cdn.jsdelivr.net https://unpkg.com;
worker-src 'self' blob:;
frame-ancestors 'none'; base-uri 'self'; form-action 'self'; object-src 'none'
```

The policy is identical on all five pages (`/`, `/navigator.html`, `/qr-plaques.html`, `/dashboard.html`, `/admin.html`): `server.js` exports it as `CSP_DIRECTIVES`, and smoke check S8 compares every directive of the served header with it for `/`, `/dashboard.html` and `/admin.html` (`08` §3.6). v3 needed no new source: the vendored pdf.js is same-origin. The one exception is `GET /api/underlays/:id` for an SVG, which carries its own stricter policy (§10.1).

Notes: `media-src https:` permits the configurable remote hero video (`05` §7.2). TF.js may create blob workers, hence `worker-src blob:`. No inline `<script>` or `<style>` blocks and no `style=""` attributes on any page, so the CSP keeps `'self'` without `'unsafe-inline'`. Dynamic SVG geometry uses presentation attributes (`x`, `fill`, `transform`), which CSP does not restrict.

## 11. Caching and versioning

| Resource | Header |
|---|---|
| HTML | `Cache-Control: no-cache` (always revalidated) |
| `/sw.js` | `Cache-Control: no-cache` |
| CSS/JS/fonts/icons/media | `Cache-Control: public, max-age=86400` + `ETag` |
| `GET /api/graph` | `ETag: "<graph_version>"`, `Cache-Control: no-cache`, `304` on match |
| `GET /api/status` | `Cache-Control: no-store` |
| Admin, POST responses | `Cache-Control: no-store` |

`graph_version` is the first 12 hex characters of SHA-256 over the canonical JSON serialisation of the building's floors, nodes, edges and feeds (sorted keys and rows). It changes only when topology changes. `db.js` exports this computation as `graphVersionOf(dataset, buildingId)`. Both stores, the tests and `scripts/smoke.js` use it (`08` §3.6), so a value is never computed two different ways.

## 12. Configuration

All configuration comes from environment variables. The full table with defaults is in `08` §2.2. Key names: `PORT`, `NODE_ENV`, `DB_MODE` (`auto`|`mysql`|`json`), `MYSQL_HOST`, `MYSQL_PORT`, `MYSQL_USER`, `MYSQL_PASSWORD`, `MYSQL_DATABASE`, `MYSQL_SSL`, `MYSQL_SSL_CA`, `DB_CONNECT_TIMEOUT_MS`, `DB_AUTO_MIGRATE`, `DB_AUTO_SEED`, `ADMIN_API_KEY`, `CAMPUS_SECURITY_PHONE`, `HERO_VIDEO_URL`, `CANONICAL_HOST`, `PUBLIC_BASE_URL`, `TRUST_PROXY`, `LOG_LEVEL`.

## 13. Error handling and observability

- Error envelope (all non-2xx JSON): `{ "error": { "code": "NODE_NOT_FOUND", "message": "…", "details": {…}, "request_id": "…" } }`. The full code list is in `04` §2.4.
- Logs: one JSON object per line, `level` ∈ {debug, info, warn, error}. Startup banner includes the DB mode and reason. Rescue alerts are logged at `warn` with id, node and floor (no message text).
- `GET /api/health` is the Render health check. It returns `200` in both DB modes (JSON mode is a valid degraded state) and only returns `503` while the process is shutting down.
- Graceful shutdown on `SIGTERM`: stop accepting connections, flush the outbox (≤ 5 s), close the pool, exit.
- **Plaque scans.** A `GET /navigator.html` whose `qr` parameter names a QR anchor of a loaded building writes one `info` line `{"evt":"qr_open","code":"<anchor code>"}`. No other query value, no client address and no other identifier is logged. These lines are the only usage measure Phase 1 collects (`01` §10, `08` §3.7).

## 14. Performance budget

| Asset | Budget (gzip) |
|---|---|
| `common.js` + `navigator.js` + `voice.js` + `cctv.js` + `router.js` | ≤ 110 KB |
| `tokens.css` + `navigator.css` | ≤ 22 KB |
| `landing.js` + `landing.css` | ≤ 30 KB |
| `GET /api/graph` payload (`CSE_BLOCK`, dataset 3.0.0; staff, timetables, announcements, KB, safety assets and underlays are served by their own endpoints) | ≤ 25 KB gzip (3.0.0: 18,924 B) |
| Fonts (Public Sans variable Latin subset + Noto Sans Kannada subset) | ≤ 140 KB, `font-display: swap` |
| Hero poster (WebP/SVG) | ≤ 180 KB |

## 15. Authoritative directory tree (Step 2 output)

```text
.
├── README.md
├── package.json
├── package-lock.json              # written by npm, committed (npm ci)
├── .env.example
├── .gitignore
├── .github/
│   └── workflows/
│       └── ci.yml                 # CI gate (08 §1.5)
├── render.yaml
├── schema.sql
├── seed.sql                       # generated by scripts/build-seed.js (committed)
├── db.js
├── server.js
├── services/
│   ├── router.js                  # UMD; also served at /lib/router.js
│   ├── platform-api.js            # v3 routes (04 §11)
│   └── platform-store.js          # v3 tables, cache, seed (03 §11)
├── data/
│   ├── campus-graph.json          # canonical dataset 3.0.0 (CSE_BLOCK 2F from Adm-2Flr.pdf + synthetic DEMO_ACCESS_BLOCK)
│   ├── knowledge-base.json        # placement & campus facts with provenance
│   └── platform-seed.json         # demo safety-asset pins and sample timetable (03 §11.3)
├── scripts/
│   ├── build-seed.js
│   ├── verify-graph.js
│   └── smoke.js                   # post-deploy smoke checks (08 §3.6)
├── tests/
│   ├── router.test.js
│   ├── api.test.js
│   ├── voice-intents.test.js
│   ├── client-logic.test.js
│   ├── data.test.js
│   └── platform.test.js           # v3 modules (07 §6.14)
├── docs/
│   └── 01_PRD.md … 08_DEPLOYMENT_AND_SCALING.md
└── public/
    ├── manifest.json
    ├── sw.js
    ├── tokens.css                 # shared design tokens + base components (05 §12)
    ├── common.js
    ├── index.html   landing.css   landing.js
    ├── navigator.html   navigator.css   navigator.js
    ├── voice.js
    ├── cctv.js
    ├── qr-plaques.html   qr-plaques.css   qr-plaques.js
    ├── dashboard.html    dashboard.css    dashboard.js
    ├── admin.html        admin.css        admin.js     studio.js
    ├── vendor/pdfjs/  pdf.min.mjs  pdf.worker.min.mjs  standard_fonts/  LICENSE  VERSION   # pdfjs-dist 6.5.438
    ├── icons/   icon.svg  icon-192.png  icon-512.png  icon-maskable-512.png
    ├── media/   hero-poster.svg  (hero.mp4 optional, see 05 §7.2)
    └── fonts/   PublicSans-Variable.woff2  NotoSansKannada-Variable.woff2  OFL.txt
```

## 16. Architecture decision record (summary)

| ADR | Decision | Alternatives rejected | Rationale |
|---|---|---|---|
| ADR-01 | Undirected segments in DB, expanded to arcs in memory | Directed rows | Prevents forward/reverse rows drifting apart (e.g., blocked on one direction only by mistake). Emergency direction rules are applied by the engine, not stored |
| ADR-02 | Isomorphic UMD router | Server-only routing | Render cold starts (~50 s) and campus Wi-Fi dead zones must not delay evacuation |
| ADR-03 | Polling `/api/status` | WebSockets/SSE | Free-tier friendly, proxy friendly, enough for ≤ 10 s propagation |
| ADR-04 | Canonical JSON + generated `seed.sql` | Hand-maintained SQL + JSON | Guarantees the "same dataset" requirement mechanically |
| ADR-05 | Plain `x,y` decimals (plan units) | MySQL spatial types | TiDB does not support spatial types. Plan units also map 1:1 onto SVG |
| ADR-06 | Admin key (shared secret) | Full user auth | Phase 1 has a single operator role. Key rotation documented in `08` §2.3 |
| ADR-07 | Globally unique node codes | Building-scoped codes | Plaque URLs stay short and never need a building parameter |
| ADR-08 | Self-hosted fonts | Google Fonts CDN | Offline emergency use, no third-party dependency on the critical path |
| ADR-09 | Platform data (staff, overrides, timetable, notices, safety assets, KB edits, Studio graphs) in their own tables, merged at read time | Writing them into `nodes`/`edges` or the dataset file | A reseed or a new `graph_version` can never overwrite them; `graph_version` and QR URLs stay stable when room details change; rollback to 2.0.1 ignores the new tables |
| ADR-10 | Vendored pdf.js 6.5.438, same-origin | CDN with SRI | No CSP change, works without the CDN, version pinned in the repository |
| ADR-11 | Calibrate-and-trace Studio | Automatic "AI" plan extraction | Honest: a person traces and the V01–V20 pre-flight checks it; nothing is guessed from pixels |
