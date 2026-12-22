# 04 — REST API Contracts and Routing Specification

**Status:** v2.0 · **Date:** 2026-12-22 · dataset 2.0.0 (`Adm-2Flr.pdf`), router 1.1.0
**Depends on:** `02`, `03` · **Verified by:** `07` (every numeric example here is a prototype-engine output over the `03` dataset)

---

## 1. Conventions

| Item | Rule |
|---|---|
| Base path | `/api` (same origin; no CORS headers emitted; cross-origin browser calls are therefore blocked by default) |
| Media type | Request and response bodies `application/json; charset=utf-8`. Requests with a body and another `Content-Type` → `415` |
| Naming | `snake_case` fields; node/edge/feed **codes** are the public identifiers (surrogate DB ids never leave the server) |
| Units | Distances in metres (1 decimal), durations in seconds (integer), densities 0–1 (3 decimals), coordinates in plan units |
| Time | ISO-8601 UTC with milliseconds, e.g. `2026-12-12T10:15:02.120Z` |
| Versioning | Response header `API-Version: 1`. Breaking changes ship under `/api/v2` |
| Bilingual text | Any human-readable string produced by the server is returned as a pair `*_en` / `*_kn` |
| Request ID | Every response carries `X-Request-Id`; error bodies repeat it |

## 2. Cross-cutting rules

### 2.1 Headers

| Header | Direction | Use |
|---|---|---|
| `Content-Type: application/json` | → | Required on POST/PUT/PATCH |
| `X-Admin-Key: <secret>` | → | Admin endpoints only |
| `X-Admin-Actor: <label ≤ 60 chars>` | → | Optional human label written to `hazard_events.set_by` / alert notes (default `"admin"`) |
| `If-None-Match` | → | `GET /api/graph` conditional request |
| `ETag`, `Cache-Control` | ← | See `02` §11 |
| `Retry-After` | ← | With `429` and `503` |

### 2.2 Admin authentication

`X-Admin-Key` is compared with `ADMIN_API_KEY` using SHA-256 digests and `crypto.timingSafeEqual`. If `ADMIN_API_KEY` is unset or shorter than 24 characters, every admin endpoint returns `503 ADMIN_DISABLED`. After 10 failed attempts from one IP within 15 minutes, admin requests from that IP **without the correct key** get `429 RATE_LIMITED` with `Retry-After` until the 15-minute window ends. A request with the correct key is always served: many people can share one campus IP, and someone else's failed guesses must never lock the safety officer out. Guessing is infeasible anyway, because the key is random and at least 24 characters long (`08` §2.3).

### 2.3 Rate limits (per client IP, in-memory fixed windows)

Many people reach the server from one public IP: everyone on the campus Wi-Fi, and mobile users behind carrier NAT. The limits are therefore set so that a shared IP never cuts anyone off from live hazard information, a route, an SOS during an incident, or the admin controls (`08` §9.3). They rely on `req.ip` being the caller's public address, which every new deployment checks (`02` §5.1, `08` §3.6).

| Scope | Limit per IP | When exceeded |
|---|---|---|
| Reads served from memory: `GET /api/health`, `/api/config`, `/api/buildings`, `/api/graph`, `/api/status`, `/api/cctv`, `/api/knowledge` | None | — |
| Computed requests: `GET /api/nodes`, `GET /api/nodes/:code`, `POST /api/route`, `POST /api/evacuate` | 600 / 60 s | `429`. The navigator then computes the route on the device (`02` §6) |
| `POST /api/rescue-alerts`: accepted new alerts | 20 / 10 min, or 200 / 10 min while the alert's building has an active incident (§4.9). Replays of a known `client_ref` are not counted | `429`. The browser keeps the alert queued and sends it again after `Retry-After` (`05` §7.3.10) |
| Admin endpoints | None for requests with the correct key. Failed authentications: 10 / 15 min (§2.2) | `429` for requests without the correct key until the window ends |

Every `429` carries `Retry-After` and the error envelope of §2.4. Counters are kept in memory per instance (`08` §9.3).

### 2.4 Error envelope and codes

```json
{ "error": { "code": "NODE_NOT_FOUND", "message": "Unknown node code '2F_CLASSROOM_A299'.", "details": { "field": "to" }, "request_id": "0b6f6a0e-2f8c-4c0e-9f3e-2a7d1c9e5b11" } }
```

| HTTP | `code` | When |
|---|---|---|
| 400 | `INVALID_JSON` | Body is not valid JSON |
| 400 | `VALIDATION_ERROR` | Missing/invalid field; `details` lists `{field, rule}` entries |
| 401 | `ADMIN_KEY_INVALID` | Missing or wrong `X-Admin-Key` |
| 404 | `NOT_FOUND` | Unknown `/api` path |
| 404 | `BUILDING_NOT_FOUND`, `NODE_NOT_FOUND`, `FEED_NOT_FOUND`, `ALERT_NOT_FOUND` | Referenced entity does not exist |
| 409 | `INVALID_TRANSITION` | Rescue-alert status change not allowed (§5.6) |
| 409 | `BUILDING_MISMATCH` | Codes in one request belong to different buildings |
| 413 | `PAYLOAD_TOO_LARGE` | Body > 16 KB |
| 415 | `UNSUPPORTED_MEDIA_TYPE` | Body without `application/json` |
| 429 | `RATE_LIMITED` | §2.3 |
| 500 | `INTERNAL_ERROR` | Unhandled error (no stack trace in production) |
| 503 | `DB_UNAVAILABLE` | Admin write could not be persisted (MySQL mode) |
| 503 | `ADMIN_DISABLED` | `ADMIN_API_KEY` not configured |
| 503 | `SHUTTING_DOWN` | Graceful shutdown in progress |

**Domain outcomes are not errors.** "No path", "no safe route" and similar results return `200` with a `status` field (`OK`, `NO_ROUTE`, `SAFE_ROUTE`, `NO_SAFE_ROUTE`).

## 3. Endpoint catalogue

| # | Method & path | Auth | Purpose |
|---|---|---|---|
| 4.1 | `GET /api/health` | — | Liveness, DB mode, versions |
| 4.2 | `GET /api/config` | — | Client configuration (emergency numbers, poll intervals) |
| 4.3 | `GET /api/buildings` | — | Building list |
| 4.4 | `GET /api/graph?building_id=` | — | Full graph + floor plans for rendering and local routing |
| 4.5 | `GET /api/nodes?q=&building_id=&floor=&type=&limit=` | — | Node search |
| 4.6 | `GET /api/nodes/:code` | — | Node lookup (QR resolution) |
| 4.7 | `POST /api/route` | — | Crowd-weighted route (single or nearest-of-set destination) |
| 4.8 | `POST /api/evacuate` | — | Emergency evacuation / `NO_SAFE_ROUTE` |
| 4.9 | `GET /api/status?building_id=` | — | Live crowd + hazard state (polled) |
| 4.10 | `GET /api/cctv?building_id=` | — | CCTV feeds with live density |
| 4.11 | `GET /api/knowledge` | — | Placement & campus knowledge base |
| 4.12 | `POST /api/rescue-alerts` | — | SOS dispatch (rate-limited, idempotent) |
| 5.1 | `GET /api/admin/verify` | Admin | Validate admin key |
| 5.2 | `PUT /api/hazards` | Admin | Replace active hazard set |
| 5.3 | `DELETE /api/hazards?building_id=` | Admin | Clear all hazards |
| 5.4 | `PUT /api/cctv/:feedCode` | Admin | Set live headcount/density |
| 5.5 | `GET /api/rescue-alerts?building_id=&status=&limit=` | Admin | Rescue queue |
| 5.6 | `PATCH /api/rescue-alerts/:reference` | Admin | Acknowledge / resolve / cancel |

Static mappings (not JSON): `GET /lib/router.js` → `services/router.js`; `GET /` → `public/index.html`; everything else from `public/`.

## 4. Public endpoints

### 4.1 `GET /api/health`

`200` always while serving (JSON mode is a valid degraded mode); `503 SHUTTING_DOWN` during shutdown.

```json
{
  "status": "ok",
  "app_version": "1.0.0",
  "router_version": "1.1.0",
  "db_mode": "mysql",
  "db": { "connected": true, "latency_ms": 38, "durable": true, "reason": null },
  "outbox_pending": 0,
  "admin_enabled": true,
  "uptime_s": 5231,
  "server_time": "2026-12-12T10:15:02.120Z"
}
```

In JSON mode: `"db_mode": "json", "db": { "connected": false, "latency_ms": null, "durable": false, "reason": "unconfigured" | "unreachable" | "forced" }`. In MySQL mode, `connected` and `latency_ms` come from a `SELECT 1` ping whose result is reused for 15 s, so frequent health checks do not use up database quota (`08` §3.4).

### 4.2 `GET /api/config`

```json
{
  "app_version": "1.0.0",
  "default_building_id": "CSE_BLOCK",
  "poll_interval_s": 10,
  "poll_interval_emergency_s": 2,
  "route_timeout_ms": 4000,
  "emergency_numbers": [
    { "label_en": "Emergency (ERSS)", "label_kn": "ತುರ್ತು ಸಹಾಯ (ERSS)", "number": "112" },
    { "label_en": "Fire", "label_kn": "ಅಗ್ನಿಶಾಮಕ", "number": "101" },
    { "label_en": "Ambulance", "label_kn": "ಆಂಬ್ಯುಲೆನ್ಸ್", "number": "108" }
  ],
  "campus_security_phone": null,
  "hero_video_sources": [
    { "src": "/media/hero.mp4", "type": "video/mp4" }
  ]
}
```

`campus_security_phone` comes from env `CAMPUS_SECURITY_PHONE`; `null` when unset (never invented; Gate A6). `hero_video_sources` is built once at boot, in order: `/media/hero.webm` (`video/webm`) and `/media/hero.mp4` (`video/mp4`), each listed only if the file exists in `public/media/`; then env `HERO_VIDEO_URL` (accepted only when it parses as an `https:` URL ending in `.mp4` or `.webm`, type inferred from the extension). Empty array when none is available, in which case the landing page shows the poster only (`05` §7.2). Cache: `public, max-age=300`.

### 4.3 `GET /api/buildings`

```json
{ "buildings": [ { "building_id": "CSE_BLOCK", "name": "Administrative Block — Computer Science Department", "short_name": "Admin Block · CSE", "campus": "BIET Davanagere", "default_floor": "2F", "floors": ["G", "1F", "2F"] } ] }
```

### 4.4 `GET /api/graph?building_id=CSE_BLOCK`

`building_id` optional (default `default_building_id`). Supports `If-None-Match` → `304`. Unknown building → `404 BUILDING_NOT_FOUND`.

```json
{
  "graph_version": "3f9a1c0b7d2e",
  "dataset_version": "2.0.0",
  "reference_model": true,
  "constants": { "alpha": 1.5, "stair_equiv_m": 18.0, "lift_equiv_m": 30.0, "walk_speed_mps": 1.2, "accessible_speed_mps": 0.8 },
  "building": {
    "building_id": "CSE_BLOCK", "name": "…", "name_kn": "…", "short_name": "Admin Block · CSE", "campus": "BIET Davanagere",
    "default_floor": "2F", "m_per_unit": 0.1, "viewbox": [0,  0,  1029,  886], "north_deg": 0,
    "assembly_point": "Assembly Point A — to be designated by the safety officer (Gate A5); verify on site",
    "hazard_presets": [ { "code": "SMOKE_STAIRS_C", "label_en": "Smoke — Central Staircase (by the Lift)", "label_kn": "ಹೊಗೆ — ಕೇಂದ್ರ ಮೆಟ್ಟಿಲು (ಲಿಫ್ಟ್ ಪಕ್ಕ)", "hazard_type": "SMOKE", "edges": ["E72", "E73"], "nodes": [] } ]
  },
  "floors": [ { "floor_code": "2F", "level_index": 2, "name": "Second Floor", "name_kn": "ಎರಡನೇ ಮಹಡಿ", "short_label": "2F", "elevation_m": 7.2, "plan": { "schema": "bw-plan/2", "caption": "Second Floor — Computer Science Department (Adm-2Flr.pdf)", "outline": [[195.0,380.1], …], "walls_d": "M…Z", "spaces": [ "… 03 §6 …" ] } } ],
  "nodes": [ { "code": "2F_CLASSROOM_A241", "floor": "2F", "type": "CLASSROOM", "name": "Class Room A241", "name_kn": "ತರಗತಿ ಕೊಠಡಿ A241", "room_no": "A241", "x": 202.7, "y": 526.1, "is_exit": 0, "is_accessible": 1, "is_refuge": 0, "is_qr_anchor": 0, "is_transit": 0, "aliases": ["a241", "…"] } ],
  "edges": [ { "code": "E28", "from": "2F_CORR_AD1_PASS", "to": "2F_PASSAGE_N_S", "type": "STEPS", "distance_m": 6.7, "rise_m": 0, "is_accessible": 0, "waypoints": [], "cctv": "CAM-03" } ],
  "cctv_feeds": [ { "feed_code": "CAM-02", "floor": "2F", "name": "2F — Lift & Central Staircase core (Corr-Ad1)", "name_kn": "ಎರಡನೇ ಮಹಡಿ — ಲಿಫ್ಟ್ ಮತ್ತು ಕೇಂದ್ರ ಮೆಟ್ಟಿಲು (Corr-Ad1)", "x": 489.2, "y": 432.3, "capacity_persons": 51 } ]
}
```

(Arrays abbreviated here; the live payload contains all 3 floors, 42 nodes, 48 edges, 4 feeds, 12 presets. Size ≈ 20 KB gzip.)

### 4.5 `GET /api/nodes` — search

| Query | Rule |
|---|---|
| `q` | 1–60 chars, optional |
| `building_id` | optional |
| `floor` | optional floor code |
| `type` | optional comma list of node types |
| `qr_only` | `1` → anchors only |
| `limit` | 1–50, default 10 |

Ranking: `VoiceIntent.rankPlaces` (`06` §4.5.2). The server loads the same UMD file as the search box and the voice resolver (`require('./public/voice.js')`), so all three rank identically. Levels: exact `room_no` (1.00) > exact name or alias (0.95) > category word (0.90) > name/alias prefix (0.85) > token prefix (0.75) > fuzzy bigram Dice ≥ 0.6 (0.60–0.74). Ties → floor level, then code. Transit nodes (`is_transit = 1`) are returned only at the room, exact, category or prefix levels. Without `q`: all matching nodes ordered by floor level, then code.

In the example, H.O.D A239 matches its alias `hod` exactly (0.95), the two east-suite rooms match because their names start with "H.O.D" (prefix, 0.85), and the classroom opposite the suite matches on a later word (token prefix, 0.75).

```json
{ "query": "hod", "results": [
  { "code": "2F_HOD_A239", "name": "H.O.D A239", "name_kn": "…", "room_no": "A239", "floor": "2F", "type": "OFFICE", "score": 0.95 },
  { "code": "2F_HOD_E_EAST", "name": "H.O.D – east suite, east room", "name_kn": "…", "room_no": null, "floor": "2F", "type": "OFFICE", "score": 0.85 },
  { "code": "2F_HOD_E_WEST", "name": "H.O.D – east suite, west room", "name_kn": "…", "room_no": null, "floor": "2F", "type": "OFFICE", "score": 0.85 },
  { "code": "2F_CLASSROOM_S_HOD", "name": "Class Room – opposite H.O.D suite", "name_kn": "…", "room_no": null, "floor": "2F", "type": "CLASSROOM", "score": 0.75 }
] }
```

### 4.6 `GET /api/nodes/:code`

`?anchor=1` additionally requires `is_qr_anchor = 1` (used by QR resolution) → otherwise `404 NODE_NOT_FOUND` with `details.reason = "NOT_QR_ANCHOR"`.

```json
{ "node": { "code": "2F_CORR_AD1_LIFT", "building_id": "CSE_BLOCK", "floor": "2F", "type": "CORRIDOR", "name": "Corridor Corr-Ad1 – Lift lobby", "name_kn": "ಕಾರಿಡಾರ್ Corr-Ad1 – ಲಿಫ್ಟ್ ಲಾಬಿ", "x": 435.8, "y": 460.9, "is_qr_anchor": 1, "is_exit": 0, "is_refuge": 0, "is_accessible": 1 } }
```

### 4.7 `POST /api/route`

**Request**

| Field | Type | Required | Rule |
|---|---|---|---|
| `building_id` | string | no | If given, must match the building of `from` (else `409 BUILDING_MISMATCH`) |
| `from` | node code | yes | Must exist |
| `to` | node code | one of `to` / `to_any` | Must exist |
| `to_any` | node code[] (1–20) | one of | Route to the cheapest reachable member (nearest washroom, staff room, …) |
| `profile` | `"standard"` \| `"accessible"` | no | Default `"standard"` |
| `avoid_crowds` | boolean | no | Default `true`; `false` → ρ = 0 everywhere |
| `simulation` | object | no | `{ "densities": {feed: 0..1}, "blocked_edges": [≤ 64 codes], "blocked_nodes": [≤ 64 codes] }`; merged per §6.2 (can only add restrictions) |

```json
{ "from": "G_ENTRANCE", "to": "2F_CLASSROOM_A245", "profile": "standard", "avoid_crowds": true,
  "simulation": { "densities": { "CAM-01": 0.8 }, "blocked_edges": [], "blocked_nodes": [] } }
```

**Response `200` — `status: "OK"`** (the example is the crowd reroute of TC-C-02)

```json
{
  "status": "OK",
  "request": {"building_id":"CSE_BLOCK","from":"G_ENTRANCE","to":"2F_CLASSROOM_A245","profile":"standard","avoid_crowds":true},
  "destination": {"code":"2F_CLASSROOM_A245","name":"Class Room A245","name_kn":"ತರಗತಿ ಕೊಠಡಿ A245","floor":"2F","room_no":"A245"},
  "route": {
    "nodes": ["G_ENTRANCE","G_EXIT_STAIRS_A2D","1F_STAIRS_A2D","2F_STAIRS_A2D","2F_CORR_AD5_W","2F_CORR_AD5_E","2F_CLASSROOM_A245"],
    "edges": ["E85","E75","E74","E35","E25","E60"],
    "distance_m": 106.3,
    "cost": 106.3,
    "eta_s": 89,
    "floors": ["G","2F"],
    "segments": [
      {"floor":"G","nodes":["G_ENTRANCE","G_EXIT_STAIRS_A2D"],"polyline":[[452.1,432.3],[108.8,608.3]],"distance_m":51.9},
      {"floor":"2F","nodes":["2F_STAIRS_A2D","2F_CORR_AD5_W","2F_CORR_AD5_E","2F_CLASSROOM_A245"],"polyline":[[108.8,608.3],[239.2,608.3],[239.2,662.3]],"distance_m":18.4}
    ],
    "floor_changes": [
      {"via":"STAIRS","connector":"Staircase A2d","connector_kn":"ಮೆಟ್ಟಿಲು A2d","from_floor":"G","to_floor":"2F","levels":2,"direction":"UP","edges":["E75","E74"],"from_node":"G_EXIT_STAIRS_A2D","to_node":"2F_STAIRS_A2D"}
    ],
    "crowd": {"level":"CLEAR","max_density":0,"max_feed":null,"delay_factor":1,"feeds_on_route":[{"feed_code":"CAM-04","density":0}],"avoided_feeds":[{"feed_code":"CAM-01","density":0.8}]},
    "instructions": [
      { "index": 0, "type": "DEPART", "floor": "G", "node": "G_ENTRANCE", "distance_m": 51.9, "focus": [452.1,432.3],
        "text_en": "Start at Ground Entrance – Lift Lobby. Go outside and walk about 52 m to Staircase A2d.",
        "text_kn": "ಪ್ರಾರಂಭ: ನೆಲ ಮಹಡಿ ಪ್ರವೇಶ – ಲಿಫ್ಟ್ ಲಾಬಿ. ಹೊರಗೆ ಹೋಗಿ, ಸುಮಾರು 52 ಮೀಟರ್ ನಡೆದು ಮೆಟ್ಟಿಲು A2d ತಲುಪಿ." },
      { "index": 1, "type": "STAIRS_UP", "floor": "G", "node": "G_EXIT_STAIRS_A2D", "distance_m": 36, "focus": [108.8,608.3],
        "text_en": "Take Staircase A2d up 2 floors to Second Floor.",
        "text_kn": "ಮೆಟ್ಟಿಲು A2d ಮೂಲಕ 2 ಮಹಡಿ ಮೇಲಕ್ಕೆ ಹತ್ತಿ — ಎರಡನೇ ಮಹಡಿ." },
      { "index": 2, "type": "CONTINUE", "floor": "2F", "node": "2F_STAIRS_A2D", "distance_m": 13, "focus": [108.8,608.3],
        "text_en": "Leave the stairs and walk 13 m along the corridor toward Class Room A245.",
        "text_kn": "ಮೆಟ್ಟಿಲಿನಿಂದ ಹೊರಬಂದು ಕಾರಿಡಾರ್‌ನಲ್ಲಿ ತರಗತಿ ಕೊಠಡಿ A245 ಕಡೆಗೆ 13 ಮೀಟರ್ ನಡೆಯಿರಿ." },
      { "index": 3, "type": "ARRIVE", "floor": "2F", "node": "2F_CLASSROOM_A245", "distance_m": 5.4, "focus": [239.2,662.3],
        "text_en": "Class Room A245 is on your right.",
        "text_kn": "ತರಗತಿ ಕೊಠಡಿ A245 ನಿಮ್ಮ ಬಲಭಾಗದಲ್ಲಿದೆ." }
    ]
  },
  "candidates": null,
  "warnings": ["CROWD_DETOUR"],
  "effective_state": {"state_version":0,"blocked_edges":[],"blocked_nodes":[],"densities":{"CAM-01":0.8,"CAM-02":0,"CAM-03":0,"CAM-04":0}},
  "router_version": "1.1.0",
  "computed_by": "server"
}
```

Notes on the example: `crowd.feeds_on_route` summarises only feeds covering edges **of the chosen route**. The reroute avoided CAM-01 (Corr-Ad2), so CAM-01 is absent there and appears in `avoided_feeds` (§6.10 item 8). The ground-level leg is an `OUTDOOR` edge, so its instruction uses the OUTDOOR phrase and the edge's estimated length. Instruction texts are generated by the rules in §6.11.

With `to_any`, the response adds `"candidates": [{ "code", "cost", "distance_m", "reachable" }]` sorted by cost, and `destination` is the winner. Unreachable candidates are listed with `"reachable": false`.

**Response `200` — `status: "NO_ROUTE"`**

```json
{
  "status": "NO_ROUTE",
  "reason": "NO_ACCESSIBLE_PATH",
  "message_en": "No step-free route is available right now (Lift out of service). Please ask staff at the department office or call campus security.",
  "message_kn": "ಈಗ ಮೆಟ್ಟಿಲು ಇಲ್ಲದ ದಾರಿ ಲಭ್ಯವಿಲ್ಲ (ಲಿಫ್ಟ್ ಸೇವೆಯಲ್ಲಿಲ್ಲ). ದಯವಿಟ್ಟು ವಿಭಾಗದ ಕಚೇರಿಯಲ್ಲಿ ಸಿಬ್ಬಂದಿಯನ್ನು ವಿಚಾರಿಸಿ ಅಥವಾ ಕ್ಯಾಂಪಸ್ ಭದ್ರತೆಗೆ ಕರೆ ಮಾಡಿ.",
  "blocking_factors": [{"kind":"HAZARD","preset_code":"LIFT_OUT","edges":["E78","E79"]}],
  "request": {"from":"G_ENTRANCE","to":"2F_CLASSROOM_A245","profile":"accessible","avoid_crowds":true},
  "router_version": "1.1.0",
  "computed_by": "server"
}
```

`reason` ∈ `NO_PATH` | `NO_ACCESSIBLE_PATH` | `DESTINATION_BLOCKED` | `ORIGIN_BLOCKED` | `DESTINATION_NOT_ACCESSIBLE`, decided in this order: `ORIGIN_BLOCKED` when `from ∈ B_N`; `DESTINATION_BLOCKED` when `to` (or every `to_any` member) is in `B_N`; `DESTINATION_NOT_ACCESSIBLE` when the profile is accessible and `to` (or every `to_any` member) has `is_accessible = 0`; `NO_ACCESSIBLE_PATH` when the profile is accessible and the same request in the standard profile finds a path; otherwise `NO_PATH`. `blocking_factors` lists active hazards whose removal would restore a path (computed by re-running once without hazards; omitted when none). A factor is a hazard preset whose elements are all blocked (`{ "kind": "HAZARD", "preset_code", "edges", "nodes" }`, `nodes` only when non-empty), or a single blocked element that no fully blocked preset covers (`preset_code: null`). Only factors with an element on the hazard-free path are listed, presets first in preset order, then single elements by code.

| `reason` | `message_en` | `message_kn` |
|---|---|---|
| `NO_PATH` | No route is available right now{factors}. Please ask staff at the department office or call campus security. | ಈಗ ದಾರಿ ಲಭ್ಯವಿಲ್ಲ{factors}. ದಯವಿಟ್ಟು ವಿಭಾಗದ ಕಚೇರಿಯಲ್ಲಿ ಸಿಬ್ಬಂದಿಯನ್ನು ವಿಚಾರಿಸಿ ಅಥವಾ ಕ್ಯಾಂಪಸ್ ಭದ್ರತೆಗೆ ಕರೆ ಮಾಡಿ. |
| `NO_ACCESSIBLE_PATH` | No step-free route is available right now{factors}. Please ask staff at the department office or call campus security. | ಈಗ ಮೆಟ್ಟಿಲು ಇಲ್ಲದ ದಾರಿ ಲಭ್ಯವಿಲ್ಲ{factors}. ದಯವಿಟ್ಟು ವಿಭಾಗದ ಕಚೇರಿಯಲ್ಲಿ ಸಿಬ್ಬಂದಿಯನ್ನು ವಿಚಾರಿಸಿ ಅಥವಾ ಕ್ಯಾಂಪಸ್ ಭದ್ರತೆಗೆ ಕರೆ ಮಾಡಿ. |
| `DESTINATION_BLOCKED` | {dest} is closed because of a hazard. With `to_any`: Every place you asked for is closed because of a hazard. | ಅಪಾಯದ ಕಾರಣ {dest} ಈಗ ಮುಚ್ಚಲಾಗಿದೆ. With `to_any`: ನೀವು ಕೇಳಿದ ಎಲ್ಲಾ ಸ್ಥಳಗಳು ಅಪಾಯದ ಕಾರಣ ಈಗ ಮುಚ್ಚಲಾಗಿವೆ. |
| `ORIGIN_BLOCKED` | Your location is marked as a hazard. Press EMERGENCY EXIT. | ನಿಮ್ಮ ಸ್ಥಳದಲ್ಲಿ ಅಪಾಯ ಗುರುತಿಸಲಾಗಿದೆ. ತುರ್ತು ನಿರ್ಗಮನ ಬಟನ್ ಒತ್ತಿ. |
| `DESTINATION_NOT_ACCESSIBLE` | {dest} cannot be reached step-free. With `to_any`: None of the places you asked for can be reached step-free. | {dest} ಅನ್ನು ಮೆಟ್ಟಿಲು ಇಲ್ಲದೆ ತಲುಪಲು ಸಾಧ್ಯವಿಲ್ಲ. With `to_any`: ನೀವು ಕೇಳಿದ ಯಾವ ಸ್ಥಳವನ್ನೂ ಮೆಟ್ಟಿಲು ಇಲ್ಲದೆ ತಲುಪಲು ಸಾಧ್ಯವಿಲ್ಲ. |

`{dest}` is the destination's full name with its room number (§6.11 name forms). `{factors}` is " (" + the factor labels joined by ", " + ")", or empty when there are none. A preset factor's label is the preset's `label_en` / `label_kn`; a single element's label is EN "{name} blocked" / KN "{name} ಮುಚ್ಚಲಾಗಿದೆ", where `{name}` is the short form of the node, or of the edge's `from` node.

`from == to` returns `status: "OK"` with a single `ARRIVE` instruction ("You are at …") and `distance_m: 0`.

### 4.8 `POST /api/evacuate`

**Request**

| Field | Type | Required | Rule |
|---|---|---|---|
| `from` | node code | yes | The user's current node. A **blocked origin is still allowed** (you must be able to leave it) |
| `profile` | `"standard"` \| `"accessible"` | no | Default `"standard"` |
| `building_id`, `simulation` | as §4.7 | no | |

**Response `200` — `SAFE_ROUTE`** (TC-E-01)

```json
{
  "status": "SAFE_ROUTE",
  "request": {"building_id":"CSE_BLOCK","from":"2F_CLASSROOM_A247_A248","profile":"standard"},
  "exit": {"code":"G_EXIT_STAIRS_C","name":"Central Staircase (ground exit)","name_kn":"ಕೇಂದ್ರ ಮೆಟ್ಟಿಲು (ನೆಲ ಮಹಡಿ ನಿರ್ಗಮನ)","is_accessible":0},
  "route": {
    "nodes": ["2F_CLASSROOM_A247_A248","2F_CORR_AD2_A247","2F_CORR_AD1_LIFT","2F_CORR_AD1_C1","2F_CORR_AD1_C2","2F_CORR_AD1_STAIR","2F_STAIRS_C","1F_STAIRS_C","G_EXIT_STAIRS_C"],
    "edges": ["E45","E06","E07","E08","E09","E33","E72","E73"],
    "distance_m": 54.5, "cost": 54.5, "eta_s": 45, "floors": ["2F"],
    "segments": [ "… as §4.7 …" ], "floor_changes": [ "… DOWN, 2 levels …" ], "crowd": { "level": "CLEAR" },
    "instructions": [ "… last instruction type EXIT_BUILDING …" ]
  },
  "advisories": [
    {"code":"NO_LIFTS","text_en":"Do not use the lifts.","text_kn":"ಲಿಫ್ಟ್ ಬಳಸಬೇಡಿ."},
    {"code":"WALK","text_en":"Walk quickly — do not run.","text_kn":"ಓಡಬೇಡಿ, ವೇಗವಾಗಿ ನಡೆಯಿರಿ."},
    {"code":"CLOSE_DOORS","text_en":"Close doors behind you.","text_kn":"ಹಿಂದಿನ ಬಾಗಿಲುಗಳನ್ನು ಮುಚ್ಚಿ."},
    {"code":"STAY_LOW","text_en":"If there is smoke, stay low.","text_kn":"ಹೊಗೆ ಇದ್ದರೆ ತಗ್ಗಿ ನಡೆಯಿರಿ."},
    {"code":"ASSEMBLY","text_en":"Go to the assembly point and do not re-enter the building.","text_kn":"ಒಟ್ಟುಗೂಡುವ ಸ್ಥಳಕ್ಕೆ ಹೋಗಿ; ಮತ್ತೆ ಒಳಗೆ ಬರಬೇಡಿ."}
  ],
  "assembly_point": "Assembly Point A — to be designated by the safety officer (Gate A5); verify on site",
  "sos_recommended": false,
  "effective_state": {"state_version":0,"blocked_edges":[],"blocked_nodes":[],"densities":{"CAM-01":0,"CAM-02":0,"CAM-03":0,"CAM-04":0}},
  "router_version": "1.1.0",
  "computed_by": "server"
}
```

**Response `200` — `NO_SAFE_ROUTE`** (TC-E-06: wheelchair user in Class Room A245)

```json
{
  "status": "NO_SAFE_ROUTE",
  "reason": "NO_ACCESSIBLE_EXIT",
  "request": {"building_id":"CSE_BLOCK","from":"2F_CLASSROOM_A245","profile":"accessible"},
  "shelter": {"mode":"REFUGE","code":"2F_WAIT_POINT","name":"Designated Wait Point – Corr-Ad1 (pending Gate A4 sign-off)","name_kn":"ನಿಗದಿತ ಕಾಯುವ ಸ್ಥಳ – Corr-Ad1 (ಗೇಟ್ A4 ಅನುಮೋದನೆ ಬಾಕಿ)","floor":"2F"},
  "route": { "nodes": ["2F_CLASSROOM_A245","2F_CORR_AD5_E","2F_CORR_AD4_A241","2F_CORR_AD4_JN","2F_CORR_AD2_A246","2F_CORR_AD2_A240","2F_CORR_AD3_JN","2F_CORR_AD2_A247","2F_CORR_AD1_LIFT","2F_CORR_AD1_C1","2F_CORR_AD1_C2","2F_CORR_AD1_STAIR","2F_CORR_AD1_WAIT","2F_WAIT_POINT"], "edges": ["E60","E24","E23","E02","E03","E04","E05","E06","E07","E08","E09","E10","E34"], "distance_m": 49.7, "cost": 49.7, "eta_s": 62, "floors": ["2F"], "instructions": [ "… last instruction type ENTER_REFUGE …" ] },
  "protocol": { "mode": "REFUGE", "title_en": "Go to the refuge area and wait for rescue", "title_kn": "ಆಶ್ರಯ ಪ್ರದೇಶಕ್ಕೆ ಹೋಗಿ ರಕ್ಷಣೆಗಾಗಿ ಕಾಯಿರಿ", "steps_en": [ "… §7.6 …" ], "steps_kn": [ "… §7.6 …" ] },
  "sos_recommended": true,
  "sos_prefill": {"source":"NO_SAFE_ROUTE","node_code":"2F_WAIT_POINT","needs":["WHEELCHAIR"]},
  "router_version": "1.1.0",
  "computed_by": "server"
}
```

`shelter.mode = "IN_PLACE"` responses have `"route": null`, `shelter.code = from`, and `sos_prefill.node_code = from`. `reason` ∈ `ALL_EXITS_BLOCKED` | `NO_ACCESSIBLE_EXIT` (§7.4).

### 4.9 `GET /api/status?building_id=CSE_BLOCK`

`Cache-Control: no-store`. Polled by clients (`02` §7.2).

```json
{
  "building_id": "CSE_BLOCK",
  "state_version": 14,
  "graph_version": "3f9a1c0b7d2e",
  "densities": { "CAM-01": 0.1, "CAM-02": 0.8, "CAM-03": 0.0, "CAM-04": 0.0 },
  "feeds": [ { "feed_code": "CAM-02", "people_count": 12, "crowd_density": 0.8, "level": "HEAVY", "source": "WEBCAM_AI", "updated_at": "2026-12-12T10:14:58.004Z" } ],
  "hazards": [ { "hazard_id": 31, "target_kind": "EDGE", "target_code": "E72", "hazard_type": "SMOKE", "preset_code": "SMOKE_STAIRS_C", "note": "Drill", "created_at": "2026-12-12T10:12:00.000Z" } ],
  "blocked_edges": ["E72", "E73"],
  "blocked_nodes": [],
  "incident": { "active": true, "types": ["SMOKE"], "summary_en": "Smoke — Central Staircase (by the Lift)", "summary_kn": "ಹೊಗೆ — ಕೇಂದ್ರ ಮೆಟ್ಟಿಲು (ಲಿಫ್ಟ್ ಪಕ್ಕ)" },
  "stale": false,
  "db_mode": "mysql",
  "server_time": "2026-12-12T10:15:02.120Z"
}
```

`incident.active` is `true` when any `FIRE` or `SMOKE` hazard is active; clients then show the crimson live-incident banner with a one-tap "Evacuate now" (they never force-switch modes). `stale: true` means the server is serving its last good state after a DB read failure. Rescue alerts are **never** exposed here.

### 4.10 `GET /api/cctv?building_id=CSE_BLOCK`

```json
{ "feeds": [ { "feed_code": "CAM-01", "name": "G — Entrance Foyer & Lobby", "floor": "G", "x": 470, "y": 330, "capacity_persons": 40, "people_count": 4, "crowd_density": 0.1, "level": "CLEAR", "source": "SIMULATED", "covers_edges": ["E14", "E15", "E16"], "updated_at": "…" } ] }
```

Level thresholds: `CLEAR` ρ < 0.40 ≤ `MODERATE` < 0.70 ≤ `HEAVY`.

### 4.11 `GET /api/knowledge`

Returns `data/knowledge-base.json` verbatim (schema in `06` §5.2). `Cache-Control: public, max-age=3600`.

### 4.12 `POST /api/rescue-alerts`

| Field | Type | Required | Rule |
|---|---|---|---|
| `client_ref` | UUID v4 string | yes | Idempotency key (generated in browser via `crypto.randomUUID()`) |
| `node_code` | node code | yes | Must exist; server copies `building_id`, `floor_code`, `x`, `y` from it |
| `source` | `MANUAL_SOS` \| `NO_SAFE_ROUTE` \| `REFUGE` \| `VOICE` | yes | |
| `people_count` | integer 1–500 | no | Default 1 |
| `needs` | array of `WHEELCHAIR` \| `INJURY` \| `SMOKE_EXPOSURE` \| `MEDICAL` \| `OTHER` | no | Default `[]`; at most 5 entries; duplicates are collapsed |
| `message` | string ≤ 280 | no | Trimmed; control characters stripped |
| `client_ts` | ISO time | no | Stored in logs only (clock skew diagnostics) |

```json
{ "client_ref": "c1a8f2e4-5b7d-4e2a-9c3b-7f1e2d4a6b80", "node_code": "2F_WAIT_POINT", "source": "NO_SAFE_ROUTE",
  "people_count": 2, "needs": ["WHEELCHAIR"], "message": "Two of us at the Wait Point by the Central Staircase, smoke in Corr-Ad2", "client_ts": "2026-12-12T10:16:40.000Z" }
```

**`201 Created`** (new) or **`200 OK`** (replay of a known `client_ref`):

```json
{
  "alert": { "reference": "SOS-261212-K7QX", "status": "OPEN", "node_code": "2F_WAIT_POINT", "floor_code": "2F", "x": 501.7, "y": 427.1, "people_count": 2, "needs": ["WHEELCHAIR"], "created_at": "2026-12-12T10:16:40.512Z" },
  "persisted": "mysql",
  "message_en": "Rescue team alerted. Reference SOS-261212-K7QX. Stay where you are, keep the door closed, and call 112 if you can.",
  "message_kn": "ರಕ್ಷಣಾ ತಂಡಕ್ಕೆ ತಿಳಿಸಲಾಗಿದೆ. ಉಲ್ಲೇಖ SOS-261212-K7QX. ನೀವು ಇರುವಲ್ಲೇ ಇರಿ, ಬಾಗಿಲು ಮುಚ್ಚಿಡಿ, ಸಾಧ್ಯವಾದರೆ 112 ಗೆ ಕರೆ ಮಾಡಿ."
}
```

`reference` format: `SOS-YYMMDD-XXXX` (4 chars from Crockford base32, cryptographically random, unique-key retry on collision). `persisted` ∈ `mysql` | `memory` (outbox, retried every 15 s) | `json` (JSON mode). The browser queues the request in `localStorage` when offline and retries with the same `client_ref` (`navigator.onLine` event + every 15 s).

## 5. Admin endpoints (require `X-Admin-Key`)

### 5.1 `GET /api/admin/verify`
`200 { "ok": true, "actor_header_supported": true, "client_ip": "203.0.113.24" }` or `401 ADMIN_KEY_INVALID` / `503 ADMIN_DISABLED`. `client_ip` is `req.ip` as the rate limiters see it; the deploy check compares it with the caller's real public address (`08` §3.6).

### 5.2 `PUT /api/hazards` — replace the active set

```json
{ "building_id": "CSE_BLOCK",
  "hazards": [
    { "target_kind": "EDGE", "target_code": "E72", "hazard_type": "SMOKE", "preset_code": "SMOKE_STAIRS_C", "note": "Drill 12-Dec" },
    { "target_kind": "EDGE", "target_code": "E73", "hazard_type": "SMOKE", "preset_code": "SMOKE_STAIRS_C", "note": "Drill 12-Dec" } ] }
```

Rules: ≤ 200 entries; codes must exist in the building (`404 NODE_NOT_FOUND` / `VALIDATION_ERROR` naming the code); duplicates collapsed. One transaction: clear previous actives, insert new rows, increment `state_version` (`03` §3.2). Response `200` = the new `GET /api/status` body. MySQL failure → `503 DB_UNAVAILABLE` (nothing applied).

### 5.3 `DELETE /api/hazards?building_id=CSE_BLOCK`
Clears all active hazards (`cleared_at`, `cleared_by` set). `200` = new status body.

### 5.4 `PUT /api/cctv/:feedCode`

```json
{ "people_count": 12, "source": "WEBCAM_AI" }
```

Exactly one of `people_count` (0–5000) or `crowd_density` (0–1). `ρ = min(1, people_count / capacity_persons)`; when density is given, `people_count = round(ρ × capacity)`. `source` ∈ `SIMULATED` | `WEBCAM_AI` | `MANUAL` | `CCTV_ANALYTICS`. Response `200 { "feed": { …as §4.10… }, "state_version": 15 }`. Client throttle: ≤ 1 request / 2 s per feed.

### 5.5 `GET /api/rescue-alerts?building_id=CSE_BLOCK&status=OPEN,ACKNOWLEDGED&limit=50`
Newest first; includes outbox (`persisted: "memory"`) alerts not yet in MySQL.

```json
{ "alerts": [ { "reference": "SOS-261212-K7QX", "status": "OPEN", "source": "NO_SAFE_ROUTE", "node_code": "2F_WAIT_POINT", "node_name": "Designated Wait Point – Corr-Ad1 (pending Gate A4 sign-off)", "floor_code": "2F", "x": 501.7, "y": 427.1, "people_count": 2, "needs": ["WHEELCHAIR"], "message": "Two of us at the Wait Point by the Central Staircase, smoke in Corr-Ad2", "created_at": "…", "acknowledged_at": null, "resolved_at": null, "persisted": "mysql" } ] }
```

### 5.6 `PATCH /api/rescue-alerts/:reference`

```json
{ "status": "ACKNOWLEDGED", "note": "Team 2 dispatched via East Staircase" }
```

Allowed transitions: `OPEN → ACKNOWLEDGED | RESOLVED | CANCELLED`; `ACKNOWLEDGED → RESOLVED | CANCELLED`; terminal states reject changes with `409 INVALID_TRANSITION`. Timestamps `acknowledged_at` / `resolved_at` set by the server. Response `200 { "alert": {…} }`.

## 6. Routing mathematics

### 6.1 Definitions

| Symbol | Meaning |
|---|---|
| `V` | Nodes of one building (42 for `CSE_BLOCK`) |
| `S` | Undirected segments (48); `s = {u, v}` with length `d(s) = distance_m` |
| `A` | Directed arcs: every `s = {u, v}` yields `(u → v, s)` and `(v → u, s)` (96) |
| `ℓ(v)` | `level_index` of the floor of `v` |
| `f(s)` | CCTV feed covering `s`, or ∅ |
| `τ(v)` | `is_transit` |
| `σ = (B_E, B_N, ρ)` | Effective state: blocked segments, blocked nodes, feed densities |

### 6.2 Effective state (merge of live and simulation)

```text
B_E   = live.blocked_edges ∪ sim.blocked_edges
B_N   = live.blocked_nodes ∪ sim.blocked_nodes
ρ[f]  = clamp( max(live.density[f] ?? 0, sim.density[f] ?? 0), 0, 1 )
```

Simulation can only add restrictions (AP-5). Unknown codes in `simulation` → `400 VALIDATION_ERROR`.

### 6.3 Effective edge weight

For an arc `a = (u → v, s)`:

```text
ρ(a)      = ρ[f(s)]   if avoid_crowds = true and f(s) ≠ ∅,   else 0
W_eff(a)  = d(s) × (1 + α × ρ(a)),          α = 1.5
```

Consequences: `1 ≤ W_eff / d ≤ 2.5`; all weights are strictly positive, so Dijkstra is exact. A fully saturated segment of length `d` is avoided whenever a detour adds less than `1.5 × d` metres.

### 6.4 Feasible arcs per mode

| Mode | Arc `(u → v, s)` is feasible iff |
|---|---|
| Standard | `s ∉ B_E` ∧ `u ∉ B_N` ∧ `v ∉ B_N` |
| Accessible | Standard ∧ `s.is_accessible = 1` ∧ `u.is_accessible = 1` ∧ `v.is_accessible = 1` |
| Emergency (adds to the chosen profile) | `s.type ≠ LIFT` ∧ (`s.type ≠ STAIRS` ∨ `ℓ(v) < ℓ(u)`), and the origin node is exempt from `B_N` |

### 6.5 Admissible paths and objective

A path `P = (v₀ = o, v₁, …, v_k = t)` is admissible iff every arc is feasible and every **interior** node is a transit node (`τ(vᵢ) = 1` for `0 < i < k`). The router returns

```text
P* = argmin  C(P) = Σ W_eff(aᵢ)          and reports   D(P) = Σ d(sᵢ)   (distance_m)
```

### 6.6 Algorithm (identical in `services/router.js` for server and browser)

```text
function shortestTree(graph, o, feasible):
  dist[o] = 0; len[o] = 0; heap = MinHeap ordered by (cost, nodeCode)
  heap.push(0, o)
  while heap not empty:
    (c, u) = heap.pop()
    if settled[u]: continue
    settled[u] = true
    if u ≠ o and τ(u) = 0: continue                 // endpoints are never expanded
    for (u → v, s) in adj[u]  (sorted by code(v), then code(s)):
      if not feasible(u, v, s): continue
      nc = c + W_eff(u → v, s)
      if nc < dist[v] − 1e-9:                      // strict improvement
        dist[v] = nc; len[v] = len[u] + d(s); prev[v] = (u, s); heap.push(nc, v)
  return dist, len, prev
```

Single destination: read `prev` back from `t`. Multi-target (`to_any`, evacuation): pick the best candidate by §6.7 and read back from it. The binary heap is implemented in-module (no dependencies).

### 6.7 Determinism and tie-breaking

1. Adjacency lists sorted by neighbour code (ASCII), then segment code.
2. Heap order: cost, then node code.
3. Strict improvement threshold `1e-9`: among equal-cost paths, the first one found is kept.
4. Candidate choice (multi-target): lower cost (tolerance `1e-6`) → lower `distance_m` → accessible node first → lower code.

Same input + same state ⇒ byte-identical `route.nodes` on server and browser (TC-R-08).

### 6.8 Complexity and budget

`O((|V| + |A|) log |V|)`. For 83 nodes and 172 arcs one query costs well under 1 ms in Node 22/24 and modern mobile browsers. Server budget NFR-01 (≤ 20 ms p95) therefore leaves ample headroom for multi-building graphs of several thousand nodes.

### 6.9 Worked example — crowd rerouting (`G_ENTRANCE → 2F_CLASSROOM_A245`, standard profile)

| Path via | D (m) | C at ρ = 0 | C with CAM-01 = 0.8 | C with CAM-01 = 0.8 and CAM-04 = 0.8 |
|---|---|---|---|---|
| Central Staircase (E82, E73, E72, E33, E09, E08, E07, E06, E05, E04, E03, E02, E23, E24, E60) | 91 | **91** ✔ | 114.52 | 138.64 |
| Staircase A2d (outdoor link + south-west stair) (E85, E75, E74, E35, E25, E60) | 106.3 | 106.3 | **106.3** ✔ | **128.38** ✔ |
| Lift (E81, E79, E78, E32, E06, E05, E04, E03, E02, E23, E24, E60) | 111 | 111 | 134.52 | 158.64 |

Central Staircase cost with CAM-01 = ρ: `91 + 19.6 × 1.5ρ = 91 + 29.4ρ`; it loses to Staircase A2d (106.3) above **ρ ≈ 0.520**. Test cases therefore use ρ ∈ {0, 0.8, 1.0} to stay far from crossovers.

### 6.10 Route assembly

1. **Path** from `prev`: `route.nodes`, `route.edges`.
2. **Segments:** split into maximal runs of same-floor (non-vertical) edges, one `segments[]` entry per run. A floor visited only by passing through stairs/lift (e.g., 1F on a G→2F trip) gets no segment. Consecutive vertical edges of one connector merge into one `floor_changes[]` entry (`levels`, `direction`). The connector label is the origin node's name up to the first `" ("` or `" - "` (e.g., "West Staircase (Fire Escape)" → "West Staircase").
3. **Polyline:** for each horizontal edge in travel order append `from`, `waypoints` (reversed when traversed `to → from`), `to`; drop consecutive duplicates.
4. **Simplify:** repeatedly delete an interior vertex when it is collinear with its neighbours (`|cross| < 1e-6`). This removes straight pass-through vertices **and** spur back-tracks such as `(730,260) → (500,260) → (515,260)` → `(730,260) → (515,260)`.
5. **Metrics:** `distance_m` (1 dp), `cost` (2 dp), `eta_s = round(distance_m / v)`, `v = 1.2 m/s` (standard) or `0.8 m/s` (accessible).
6. **Crowd summary:** `feeds_on_route` = feeds covering route edges with current ρ; `max_density`, `max_feed`, `level` (CLEAR/MODERATE/HEAVY), `delay_factor = cost / distance_m` (2 dp).
7. **Warnings**, in this order: `CROWD_HEAVY_ON_ROUTE` (max ρ ≥ 0.70) or else `CROWD_MODERATE_ON_ROUTE` (≥ 0.40), `CROWD_DETOUR`, `LIVE_INCIDENT_ACTIVE` (the live state has an active incident), `STATE_STALE` (the live state is `stale`). Whether the dataset is survey-calibrated is reported once, by the graph's `reference_model` flag (§4.4), not per route.
8. **Crowd detour:** when any density is above 0, the router runs the same request once more with every density at 0. If that crowd-free path differs from the chosen one, the response adds `CROWD_DETOUR`, and `crowd.avoided_feeds` lists the feeds with ρ > 0 that cover an edge of the crowd-free path but no edge of the chosen path, highest ρ first. The summary card's chip "Avoiding crowd at {zone}" names the first of them (`05` §7.3.3).

### 6.11 Turn-by-turn instruction generation

**Geometry.** Plan coordinates are y-down. Heading `θ = atan2(dy, dx)`. At a polyline vertex, `Δ = normalize(θ_out − θ_in)` into `(−180°, 180°]`; **Δ > 0 is a right turn**, Δ < 0 a left turn (walking east then south ⇒ Δ = +90° ⇒ right). Side of a point `T` relative to travel direction `d` from point `P`: `z = d.x·(T.y − P.y) − d.y·(T.x − P.x)`; `z > 0` ⇒ right, `z < 0` ⇒ left.

**Classification.** `|Δ| < 30°` straight · `30° ≤ |Δ| < 150°` turn left/right · `|Δ| ≥ 150°` turn around.

**Generation rules.**

| Step | Rule |
|---|---|
| DEPART | First instruction at the start node; phrase chosen by the first edge type: `STEPS` → "go up/down the *n* steps" (`n = round(|rise_m| / 0.15)`), or STEPS_LEVEL ("take the steps") when the edge has `rise_m = 0` because no level is recorded; `RAMP` → "take the ramp up/down"; `OUTDOOR` → OUTDOOR ("go outside and walk about *d* m to *X*"); `DOORWAY` out of a room → LEAVE_ROOM ("leave the room, turn left/right…"; WALK instead when the heading change after the doorway is < 30°, i.e. straight across), otherwise WALK |
| TURN_LEFT / TURN_RIGHT / U_TURN | At every simplified-polyline vertex with `|Δ| ≥ 30°` except the final doorway turn into the destination |
| Target name *X* | First node after the vertex whose type is not `CORRIDOR`/`LOBBY`; if the route takes a vertical connector there, the connector label |
| Passing landmarks | Room-type nodes joined by a `DOORWAY` edge to spine nodes passed straight through on the leg (not the destination); max 2, nearest first; side by `z` |
| STAIRS_UP / STAIRS_DOWN / LIFT_UP / LIFT_DOWN | One per `floor_changes[]` entry; lift text names the button (`G` for level 0, else the level number) |
| After a floor change | "Leave the stairs/lift and walk *d* m toward *X*" (facing unknown, so no left/right) |
| ARRIVE | Destination side from the final doorway turn (`z`), or "straight ahead" when `|Δ| < 30°` |
| EXIT_BUILDING / ENTER_REFUGE | Replace ARRIVE in evacuation results (§7) |
| Merging | A leg shorter than 2 m (other than the last) merges into the next instruction. The merged instruction keeps the type, `node` and `focus` of the short leg and the sum of both distances. Its text is a prefix plus the next instruction's text: after a short TURN, EN "Turn {left/right}, then immediately " + the next text with its first letter in lower case, KN "{ಎಡಕ್ಕೆ/ಬಲಕ್ಕೆ} ತಿರುಗಿ, ತಕ್ಷಣ " + the next text; after a short U_TURN, EN "Turn around, then immediately ", KN "ಹಿಂದಕ್ಕೆ ತಿರುಗಿ, ತಕ್ಷಣ "; after a short DEPART, the DEPART sentence "Start at {start}." / "ಪ್ರಾರಂಭ: {start}." followed by the next text. Consecutive `CONTINUE` legs merge, keeping the first leg's phrase with the summed distance |
| Distances | Spoken/printed as `Math.round(d)` metres; omitted below 1 m |

**Templates** (Kannada uses separable postpositions `ಕಡೆಗೆ` "toward" and `ಮೂಲಕ` "via" so any name inflects correctly; all strings pass native review, Gate A7):

| Type | English | Kannada |
|---|---|---|
| DEPART | Start at {start}. | ಪ್ರಾರಂಭ: {start}. |
| WALK | Walk {d} m{along} toward {X}. | {along}{X} ಕಡೆಗೆ {d} ಮೀಟರ್ ನಡೆಯಿರಿ. |
| LEAVE_ROOM | Leave the room, turn {left/right} and walk {d} m{along} toward {X}. | ಕೊಠಡಿಯಿಂದ ಹೊರಬಂದು {ಎಡಕ್ಕೆ/ಬಲಕ್ಕೆ} ತಿರುಗಿ, {along}{X} ಕಡೆಗೆ {d} ಮೀಟರ್ ನಡೆಯಿರಿ. |
| STEPS | Go {up/down} the {n} steps into {X}. | {n} ಮೆಟ್ಟಿಲು {ಹತ್ತಿ/ಇಳಿದು} — {X} ಕಡೆಗೆ. |
| STEPS_LEVEL | Take the steps toward {X}. | ಮೆಟ್ಟಿಲುಗಳ ಮೂಲಕ {X} ಕಡೆಗೆ ಹೋಗಿ. |
| OUTDOOR | Go outside and walk about {d} m to {X}. | ಹೊರಗೆ ಹೋಗಿ, ಸುಮಾರು {d} ಮೀಟರ್ ನಡೆದು {X} ತಲುಪಿ. |
| RAMP | Take the ramp {up/down} toward {X}. | ಇಳಿಜಾರಿನ ಮೂಲಕ {ಮೇಲಕ್ಕೆ/ಕೆಳಕ್ಕೆ} — {X} ಕಡೆಗೆ ಹೋಗಿ. |
| TURN | Turn {left/right} and walk {d} m{along} toward {X}. | {ಎಡಕ್ಕೆ/ಬಲಕ್ಕೆ} ತಿರುಗಿ, {along}{X} ಕಡೆಗೆ {d} ಮೀಟರ್ ನಡೆಯಿರಿ. |
| U_TURN | Turn around and walk {d} m{along} toward {X}. | ಹಿಂದಕ್ಕೆ ತಿರುಗಿ, {along}{X} ಕಡೆಗೆ {d} ಮೀಟರ್ ನಡೆಯಿರಿ. |
| STEPS_ON_WAY (suffix) | Inserted before the final full stop of a WALK, TURN, U_TURN, LEAVE_ROOM or LEAVE_CONNECTOR leg that crosses a `STEPS` edge: ", taking the steps on the way" | One sentence appended: "ದಾರಿಯಲ್ಲಿ ಮೆಟ್ಟಿಲುಗಳಿವೆ." |
| PASS (suffix) | Inserted before the final full stop: ", passing {A} on your {left/right}" and, for a second landmark, " and {B} on your {left/right}" | One sentence appended per landmark: "{A} ನಿಮ್ಮ {ಎಡಭಾಗದಲ್ಲಿ/ಬಲಭಾಗದಲ್ಲಿ} ಇರುತ್ತದೆ." |
| STAIRS | Take {connector} {up/down} {n} floor(s) to {floor}. | {connector} ಮೂಲಕ {n} ಮಹಡಿ {ಮೇಲಕ್ಕೆ ಹತ್ತಿ/ಕೆಳಕ್ಕೆ ಇಳಿಯಿರಿ} — {floor}. |
| LIFT | Take the lift {up/down} to {floor} (press {btn}). | ಲಿಫ್ಟ್ ಬಳಸಿ — {floor} (ಬಟನ್ {btn}). |
| LEAVE_CONNECTOR | Leave the {stairs/lift} and walk {d} m{along} toward {X}. | {ಮೆಟ್ಟಿಲಿನಿಂದ/ಲಿಫ್ಟ್‌ನಿಂದ} ಹೊರಬಂದು {along}{X} ಕಡೆಗೆ {d} ಮೀಟರ್ ನಡೆಯಿರಿ. |
| ARRIVE | {dest} is on your {left/right}. / {dest} is straight ahead. | {dest} ನಿಮ್ಮ {ಎಡಭಾಗದಲ್ಲಿದೆ/ಬಲಭಾಗದಲ್ಲಿದೆ}. / {dest} ನೇರವಾಗಿ ಮುಂದಿದೆ. |
| ARRIVE_SAME | You are at {dest}. | ನೀವು ಈಗ {dest} ಬಳಿ ಇದ್ದೀರಿ. |
| EXIT_BUILDING | Leave the building through {exit}. Then go to {assembly}. | {exit} ಮೂಲಕ ಹೊರಗೆ ಹೋಗಿ. ಒಟ್ಟುಗೂಡುವ ಸ್ಥಳ: {assembly}. |
| ENTER_REFUGE | Go to {refuge} and wait there for the rescue team. | {refuge} ಕಡೆಗೆ ಹೋಗಿ, ಅಲ್ಲೇ ರಕ್ಷಣಾ ತಂಡಕ್ಕಾಗಿ ಕಾಯಿರಿ. |

Each instruction carries `index`, `type`, `floor`, `node`, `distance_m` (leg length), `focus` `[x, y]` (map zoom target), `text_en`, `text_kn`.

**Instruction `type` (closed enum) and the templates each type uses.** The first column of the template table is a *phrase key*, not a type.

| `type` | Phrase keys used |
|---|---|
| `DEPART` | DEPART, followed by the first-leg phrase: STEPS or STEPS_LEVEL (first edge `STEPS`), RAMP (first edge `RAMP`), OUTDOOR (first edge `OUTDOOR`), LEAVE_ROOM (first edge `DOORWAY` out of a room, unless straight across), otherwise WALK |
| `CONTINUE` | WALK (a straight leg), STEPS, STEPS_LEVEL or RAMP (a straight leg that starts with that edge type), OUTDOOR (any leg that starts with an `OUTDOOR` edge, after a turn too: outdoor legs never name a side), LEAVE_CONNECTOR (the first leg after a floor change) |
| `TURN_LEFT`, `TURN_RIGHT` | TURN (+ PASS) |
| `U_TURN` | U_TURN (+ PASS) |
| `STAIRS_UP`, `STAIRS_DOWN` | STAIRS |
| `LIFT_UP`, `LIFT_DOWN` | LIFT |
| `ARRIVE` | ARRIVE, or ARRIVE_SAME when `from = to` |
| `EXIT_BUILDING`, `ENTER_REFUGE` | The phrase key of the same name |

**Name forms.** `{X}`, `{A}`, `{B}` and `{connector}` use the *short form* of a node name: the text before the first `" - "` or `" – "` separator (either language; the dataset 2.0.0 names use `" – "`), with one trailing parenthetical removed. "Gents Toilet – North wing" becomes "Gents Toilet", and "Staircase A2d (south-west)" becomes "Staircase A2d". `{start}`, `{dest}`, `{exit}` and `{refuge}` use the full name, and `{dest}` appends ` ({room_no})` when the node has a room number that the name does not already contain. "Aryabhata Seminar Hall" becomes "Aryabhata Seminar Hall (Semr-Adm)". `{floor}` is `floors.name` / `floors.name_kn`.

**`{along}`.** EN `" along the corridor"`, KN `"ಕಾರಿಡಾರ್‌ನಲ್ಲಿ "`, inserted only when every edge of the leg is of type `CORRIDOR` and every node on it is of type `CORRIDOR`, `LOBBY` or `STAIRS`. Otherwise it is empty.

## 7. Emergency evacuation and `NO_SAFE_ROUTE`

### 7.1 Entry points

EMERGENCY EXIT button (one tap, any state) · `navigator.html?emergency=1` · voice intent `EMERGENCY_EXIT` · "Evacuate now" on the live-incident banner. If no start is known, the client first shows a large-type location picker (floor → nearest landmark) and the QR scanner shortcut; nothing else is asked.

### 7.2 Emergency constraints

| Rule | Constraint | Rationale |
|---|---|---|
| R1 | `LIFT` arcs removed | Lifts must not be used during a fire |
| R2 | `STAIRS` arcs only where `ℓ(v) < ℓ(u)` (descent) | Smoke rises; evacuation never sends occupants upward. Also confines refuge search to the same or lower floors |
| R3 | `B_E`, `B_N` excluded; the **origin** is exempt from `B_N` | Users must be able to leave a node where a hazard is reported |
| R4 | Accessible profile adds the accessible filter (§6.4) | No stairs/steps; inaccessible exits excluded |
| R5 | `W_eff` crowd weighting stays active | Avoids congested stairs during egress |
| R6 | Non-transit rule applies | Exits and refuges are endpoints only |

### 7.3 Exit selection

```text
X = { v ∈ V : is_exit(v) ∧ v ∉ B_N ∧ (profile ≠ accessible ∨ is_accessible(v)) }
run shortestTree(o) with emergency feasibility
if X ∩ reached ≠ ∅:  SAFE_ROUTE to argmin by §6.7 (cost → distance → accessible → code)
if o ∈ X:            SAFE_ROUTE with route.nodes = [o], distance 0, instruction EXIT_BUILDING
```

### 7.4 `NO_SAFE_ROUTE` decision

```text
reason = NO_ACCESSIBLE_EXIT   if profile = accessible and a standard-profile emergency search from o reaches some exit
       = ALL_EXITS_BLOCKED    otherwise
R = { v : is_refuge(v) ∧ v ∉ B_N ∧ (profile ≠ accessible ∨ is_accessible(v)) } ∩ reached
if o is a refuge:   shelter = REFUGE at o (route.nodes = [o])
elif R ≠ ∅:         shelter = REFUGE at argmin(R) with its route          (same or lower floor by R2)
else:               shelter = IN_PLACE at o, route = null
sos_recommended = true
```

### 7.5 Decision table (outcomes verified on the dataset)

| Situation | Outcome |
|---|---|
| Exit reachable under R1–R6 | `SAFE_ROUTE` |
| Standard user, every exit unreachable, refuge reachable on same/lower floor | `NO_SAFE_ROUTE` / `ALL_EXITS_BLOCKED` / `REFUGE` |
| Standard user, no exit and no refuge reachable | `NO_SAFE_ROUTE` / `ALL_EXITS_BLOCKED` / `IN_PLACE` |
| Step-free user on 2F (stairs excluded, lift excluded) | `NO_SAFE_ROUTE` / `NO_ACCESSIBLE_EXIT` / `REFUGE` (`2F_WAIT_POINT`) when it is reachable step-free; `IN_PLACE` behind steps (Aryabhata hall, east wing) |
| Ground-floor user, all exits blocked | `IN_PLACE` (R2 forbids climbing to a refuge) |

### 7.6 Shelter protocols (shown as a full-screen card, read aloud when audio is on)

**REFUGE** — "Go to the refuge area and wait for rescue" / "ಆಶ್ರಯ ಪ್ರದೇಶಕ್ಕೆ ಹೋಗಿ ರಕ್ಷಣೆಗಾಗಿ ಕಾಯಿರಿ". Dataset 2.0.0 has one refuge, the Designated Wait Point: a marked zone in Corr-Ad1 without a door, so the steps below say nothing about closing a door. The wording waits for the safety officer's sign-off with the zone itself (Gate A4).

| # | English | Kannada |
|---|---|---|
| 1 | Go to {refuge} now. Do not use the lift. | {refuge} — ಈಗಲೇ ಅಲ್ಲಿಗೆ ಹೋಗಿ. ಲಿಫ್ಟ್ ಬಳಸಬೇಡಿ. |
| 2 | Wait inside the marked zone, clear of the walkway. If smoke reaches you, cover your nose and mouth with cloth and stay low. | ಗುರುತಿಸಿದ ಸ್ಥಳದೊಳಗೆ, ನಡೆದಾರಿಯಿಂದ ದೂರ ಕಾಯಿರಿ. ಹೊಗೆ ಬಂದರೆ ಬಟ್ಟೆಯಿಂದ ಮೂಗು ಮತ್ತು ಬಾಯಿ ಮುಚ್ಚಿ, ಕೆಳಗೆ ಬಾಗಿ ಇರಿ. |
| 3 | Tap SOS so the Campus Rescue Team knows you are there. Call 112 if you can. | ನೀವು ಅಲ್ಲಿದ್ದೀರಿ ಎಂದು ರಕ್ಷಣಾ ತಂಡಕ್ಕೆ ತಿಳಿಸಲು SOS ಒತ್ತಿ. ಸಾಧ್ಯವಾದರೆ 112 ಗೆ ಕರೆ ಮಾಡಿ. |
| 4 | Stay where rescuers can see you and signal to them (wave a cloth, use the phone torch). | ರಕ್ಷಕರಿಗೆ ಕಾಣುವಂತೆ ಇದ್ದು ಸಂಕೇತ ನೀಡಿ (ಬಟ್ಟೆ ಅಲ್ಲಾಡಿಸಿ, ಫೋನ್ ಟಾರ್ಚ್ ಬಳಸಿ). |
| 5 | Wait for the rescue team. | ರಕ್ಷಣಾ ತಂಡ ಬರುವವರೆಗೆ ಕಾಯಿರಿ. |

**IN_PLACE** — "Shelter in place" / "ಇರುವ ಸ್ಥಳದಲ್ಲೇ ಸುರಕ್ಷಿತವಾಗಿರಿ"

| # | English | Kannada |
|---|---|---|
| 1 | Stay in this room and close the door. Do not open it if it feels hot. | ಈ ಕೊಠಡಿಯಲ್ಲೇ ಇರಿ, ಬಾಗಿಲು ಮುಚ್ಚಿ. ಬಾಗಿಲು ಬಿಸಿಯಾಗಿದ್ದರೆ ತೆರೆಯಬೇಡಿ. |
| 2 | Block the gap under the door with cloth (wet, if possible). | ಬಾಗಿಲಿನ ಕೆಳಗಿನ ಸಂದನ್ನು ಬಟ್ಟೆಯಿಂದ ಮುಚ್ಚಿ (ಸಾಧ್ಯವಾದರೆ ಒದ್ದೆ ಬಟ್ಟೆ). |
| 3 | If there is smoke, stay low near the floor. | ಹೊಗೆ ಇದ್ದರೆ ನೆಲದ ಹತ್ತಿರ ತಗ್ಗಿ ಇರಿ. |
| 4 | Tap SOS to send your exact location. Call 112 (Fire: 101). | ನಿಮ್ಮ ಸ್ಥಳವನ್ನು ಕಳುಹಿಸಲು SOS ಒತ್ತಿ. 112 (ಅಗ್ನಿಶಾಮಕ: 101) ಗೆ ಕರೆ ಮಾಡಿ. |
| 5 | Signal from a window (wave a cloth, use the phone torch). On the ground floor, leave through a window only if it is safe. | ಕಿಟಕಿಯಿಂದ ಸಂಕೇತ ನೀಡಿ (ಬಟ್ಟೆ ಅಲ್ಲಾಡಿಸಿ, ಫೋನ್ ಟಾರ್ಚ್ ಬಳಸಿ). ನೆಲ ಮಹಡಿಯಲ್ಲಿ ಸುರಕ್ಷಿತವಾಗಿದ್ದರೆ ಮಾತ್ರ ಕಿಟಕಿಯ ಮೂಲಕ ಹೊರಬನ್ನಿ. |

### 7.7 Worked evacuation examples (router outputs over dataset 2.0.0; acceptance values in `07`)

| From | Profile | Hazards / crowd | Status | Target | Path | distance_m |
|---|---|---|---|---|---|---|
| `2F_CLASSROOM_A247_A248` | standard | none | SAFE_ROUTE | `G_EXIT_STAIRS_C` | 2F_CLASSROOM_A247_A248 → 2F_CORR_AD2_A247 → 2F_CORR_AD1_LIFT → 2F_CORR_AD1_C1 → 2F_CORR_AD1_C2 → 2F_CORR_AD1_STAIR → 2F_STAIRS_C → 1F_STAIRS_C → G_EXIT_STAIRS_C | 54.5 |
| `2F_CLASSROOM_A247_A248` | standard | SMOKE_STAIRS_C | SAFE_ROUTE | `G_EXIT_STAIRS_A2D` | 2F_CLASSROOM_A247_A248 → 2F_CORR_AD2_A247 → 2F_CORR_AD3_JN → 2F_CORR_AD2_A240 → 2F_CORR_AD2_A246 → 2F_CORR_AD4_JN → 2F_CORR_AD4_A241 → 2F_CORR_AD5_E → 2F_CORR_AD5_W → 2F_STAIRS_A2D → 1F_STAIRS_A2D → G_EXIT_STAIRS_A2D | 82.1 |
| `2F_CLASSROOM_A247_A248` | standard | SMOKE_STAIRS_C + SMOKE_STAIRS_A2D | SAFE_ROUTE | `G_EXIT_STAIRS_E` | 2F_CLASSROOM_A247_A248 → 2F_CORR_AD2_A247 → 2F_CORR_AD1_LIFT → 2F_CORR_AD1_C1 → 2F_CORR_AD1_C2 → 2F_CORR_AD1_STAIR → 2F_CORR_AD1_WAIT → 2F_CORR_AD1_C3 → 2F_CORR_AD1_C4 → 2F_CORR_AD1_PASS → 2F_CORR_AD1_C5 → 2F_CORR_HOD_E → 2F_CORR_E_STAFF → 2F_CORR_E_CR → 2F_CORR_E_WC → 2F_CORR_E_STAIR → 2F_STAIRS_E → 1F_STAIRS_E → G_EXIT_STAIRS_E | 92.1 |
| `2F_CLASSROOM_A247_A248` | standard | DRILL_ALL_2F_STAIRS | NO_SAFE_ROUTE (ALL_EXITS_BLOCKED) | REFUGE `2F_WAIT_POINT` | 2F_CLASSROOM_A247_A248 → 2F_CORR_AD2_A247 → 2F_CORR_AD1_LIFT → 2F_CORR_AD1_C1 → 2F_CORR_AD1_C2 → 2F_CORR_AD1_STAIR → 2F_CORR_AD1_WAIT → 2F_WAIT_POINT | 18.6 |
| `2F_CLASSROOM_A245` | accessible | none | NO_SAFE_ROUTE (NO_ACCESSIBLE_EXIT) | REFUGE `2F_WAIT_POINT` | 2F_CLASSROOM_A245 → 2F_CORR_AD5_E → 2F_CORR_AD4_A241 → 2F_CORR_AD4_JN → 2F_CORR_AD2_A246 → 2F_CORR_AD2_A240 → 2F_CORR_AD3_JN → 2F_CORR_AD2_A247 → 2F_CORR_AD1_LIFT → 2F_CORR_AD1_C1 → 2F_CORR_AD1_C2 → 2F_CORR_AD1_STAIR → 2F_CORR_AD1_WAIT → 2F_WAIT_POINT | 49.7 |
| `2F_ARYABHATA_HALL` | accessible | none | NO_SAFE_ROUTE (NO_ACCESSIBLE_EXIT) | IN_PLACE `2F_ARYABHATA_HALL` | — | 0 |
| `2F_ARYABHATA_HALL` | standard | none | SAFE_ROUTE | `G_EXIT_STAIRS_C` | 2F_ARYABHATA_HALL → 2F_PASSAGE_N_N → 2F_PASSAGE_N_S → 2F_CORR_AD1_PASS → 2F_CORR_AD1_C4 → 2F_CORR_AD1_C3 → 2F_CORR_AD1_WAIT → 2F_CORR_AD1_STAIR → 2F_STAIRS_C → 1F_STAIRS_C → G_EXIT_STAIRS_C | 75.9 |
| `2F_CLASSROOM_A241` | standard | none | SAFE_ROUTE | `G_EXIT_STAIRS_A2D` | 2F_CLASSROOM_A241 → 2F_CORR_AD4_A241 → 2F_CORR_AD5_E → 2F_CORR_AD5_W → 2F_STAIRS_A2D → 1F_STAIRS_A2D → G_EXIT_STAIRS_A2D | 60.9 |
| `2F_DRAWING_HALL` | standard | none | SAFE_ROUTE | `G_EXIT_STAIRS_E` | 2F_DRAWING_HALL → 2F_CORR_E_END → 2F_CORR_E_STAIR → 2F_STAIRS_E → 1F_STAIRS_E → G_EXIT_STAIRS_E | 47.8 |
| `2F_CENTRAL_LIBRARY` | standard | none | SAFE_ROUTE | `G_EXIT_STAIRS_LIB` | 2F_CENTRAL_LIBRARY → 2F_STAIRS_LIB → 1F_STAIRS_LIB → G_EXIT_STAIRS_LIB | 39.5 |
| `2F_IGNOU` | standard | none | SAFE_ROUTE | `G_EXIT_STAIRS_N` | 2F_IGNOU → 2F_CORR_EXT2_W → 2F_CORR_EXT2_STAIR → 2F_STAIRS_N → 1F_STAIRS_N → G_EXIT_STAIRS_N | 49 |
| `G_ENTRANCE` | standard | none | SAFE_ROUTE | `G_ENTRANCE` | — | 0 |

### 7.8 Client behaviour in emergency mode

- Starts a **local** evacuation computation immediately and the server request in parallel; renders the first result, replaces it with the server's if it arrives within 4 s and differs.
- Poll interval 2 s; any `state_version` change recomputes and, if the target or path changes, announces "Route changed: {reason}".
- UI: exit-green route, crimson hazards, persistent "Do not use lifts" banner, step list in 20 px type, auto-advancing TTS when audio is on, always-visible SOS and 112/101/108 call buttons.
- Leaving emergency mode requires an explicit "I am safe / Exit emergency mode" confirmation.

## 8. QR deep-link and URL contract (`navigator.html`)

### 8.1 Parameters

| Param | Value | Effect |
|---|---|---|
| `qr` | QR-anchor code | Verified start: floor switch, centre, pulsing "You Are Here (QR Verified)" |
| `from` | node code | Manual start (no verified badge) |
| `to` | node code | Destination; routes immediately when a start exists |
| `floor` | floor code | Initial floor when no start is given |
| `profile` | `standard` \| `accessible` | Initial profile |
| `emergency` | `1` | Enter emergency mode (after start resolution) |
| `voice` | `1` | Open the voice panel (microphone still requires a tap) |
| `lang` | `en` \| `kn` | UI and speech language |
| `demo` | `1` | "DEMO" badge; drawer opens in simulation scope |
| `building` | building id | Only needed when neither `qr` nor `from` identifies the building |

### 8.2 Resolution algorithm

1. Load `/api/graph` (cache-first via SW/localStorage, revalidate).
2. Start: `qr` wins over `from`. Validate against the loaded graph (`is_qr_anchor = 1` for `qr`; any node for `from`). Invalid → non-blocking toast "That location code isn't recognised" + location picker; never an exception.
3. On success with `qr`: set `start.verified = true`, `start.verifiedAt = now`, then `history.replaceState` rewrites the URL to `?from=<code>` (+ other params) so a later reload does not falsely re-assert a fresh QR verification. The badge reads "QR verified · just now" and ages to "Scanned 12 min ago" after 10 minutes.
4. Apply `profile`, `lang`, `to`, `emergency`, `voice`, `demo` in that order.
5. Unknown parameters are ignored silently.

### 8.3 In-app scanner payload validation

```text
payload = trim(decodedText)
if /^[A-Z0-9]+(?:_[A-Z0-9]+){1,4}$/ matches payload            → code = payload
else try url = new URL(payload):
     require url.protocol ∈ {https:}  (http: allowed only when location.protocol is http:)
     require url.pathname ends with "/navigator.html"
     code = url.searchParams.get("qr")
else reject: "Not a BIET wayfinding QR code."
require graph.nodes[code].is_qr_anchor = 1                           else reject
apply in place (no navigation, even if url.origin ≠ location.origin) → no redirect-based phishing
```

### 8.4 QR payload format

`${origin}/navigator.html?qr=${encodeURIComponent(code)}` — e.g. `https://wayfinding.bietdvg.edu/navigator.html?qr=2F_CORR_AD1_LIFT` (QR version ≈ 7 at error-correction level H; 45 modules).

## 9. Isomorphic router module contract (`services/router.js` ≡ `/lib/router.js`)

UMD export: `module.exports` in Node, `window.WayfindingRouter` in browsers. No I/O, no globals beyond the export, no dependencies.

| Function | Signature | Notes |
|---|---|---|
| `version` | `'1.0.0'` | Returned as `router_version` |
| `createGraph` | `(graphPayload) → Graph` | Accepts the `GET /api/graph` body; builds indexes, sorted adjacency, arc list |
| `mergeState` | `(live, sim) → State` | §6.2 |
| `route` | `(graph, request, state) → RouteResponse` | Same body as `POST /api/route` minus `computed_by` |
| `evacuate` | `(graph, request, state) → EvacuationResponse` | Same body as `POST /api/evacuate` minus `computed_by` |
| `nearest` | `(graph, from, candidateCodes, profile, state) → [{code, cost, distance_m, reachable}]` | Used by voice disambiguation and `to_any` |
| `pathCost` | `(graph, path {nodes, edges}, request, state) → {valid, cost, distance_m, invalid_at}` | Cost of a **given** path under the request's mode, profile and `avoid_crowds` (§6.3–6.5). `valid: false` when an arc is infeasible or blocked, or the path is not contiguous; `invalid_at` is the first offending node or edge code, else `null` |
| `shouldReroute` | `(graph, active {status, nodes, edges}, next, request, state) → {reroute, reason, element, feed, current}` | Reroute hysteresis of `06` §7.3. `active` is the remaining part of the shown path, `next` the new route or evacuation response. `reason` ∈ `STATUS` \| `BLOCKED` \| `CROWD` \| `FASTER` \| `null`; `element` is set for `BLOCKED`, `feed` for `CROWD`; `current` is the `pathCost` result for `active` |
| `crowdLevel` | `(ρ) → 'CLEAR' \| 'MODERATE' \| 'HEAVY'` | Thresholds 0.40 / 0.70 |
| `RouterError` | `class { code, field, message }` | Codes `NODE_NOT_FOUND`, `VALIDATION_ERROR`, `BUILDING_MISMATCH`; the server maps them to HTTP 404/400/409 |

## 10. Polling and state synchronisation

| Rule | Value |
|---|---|
| Interval | 10 s normal, 2 s emergency, paused while `document.hidden` |
| Change detection | `state_version` differs → merge live state, recompute active route; `graph_version` differs → refetch `/api/graph` then recompute |
| Errors | Exponential backoff 10 → 20 → 40 → 60 s cap (emergency: fixed 5 s); banner "Offline — showing last known hazards" after 2 consecutive failures. An answer whose `server_time` equals the previous answer's is the service worker's stored copy (`02` §4.4): its hazards are used as the last known state, but the poll counts as failed |
| Recompute origin | The active route's start or, in step mode, the node of the current step (`06` §7.3) |
| Reroute decision | A recomputation caused by a state change goes through `shouldReroute` (`06` §7.3): the shown path is kept unless it became invalid, the status changed, or the new path is cheaper by more than `max(2.0, 3 %)` of its current cost. A kept path still gets its cost, crowd summary and warnings refreshed from `pathCost`. A new destination, a new start, a profile change or entering emergency mode always takes the optimal path |
| Reroute notice | Only when a different path is adopted (not for a status change, where the shelter card or route card replaces the other): toast, live-region text (polite; assertive in emergency mode, `05` §10) and, with audio on, speech: "Rerouted: {reason}. Via {via}, {±Δd} m", with the reason texts of `06` §7.3 |
