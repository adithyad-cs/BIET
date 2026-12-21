# 03 — Database Schema and Navigation Graph

**Status:** DRAFT v1.0 — awaiting approval · **Date:** 2026-12-12
**Dataset:** BIET CSE Block — **Reference Model v1.0** (schematic; calibrate per `08` §7 before public launch, Gate A1)
**Depends on:** `01`, `02` · **Feeds:** `04`, `05`, `06`, `07`

> Every coordinate, distance and route figure in this document was produced by a prototype of the routing engine run over this exact dataset (2026-12-12), not calculated by hand. `07` repeats the same figures as acceptance values.

---

## 1. Conventions

### 1.1 Plan coordinate system

| Property | Value |
|---|---|
| Space | SVG user units ("plan units", `u`). Origin top-left. **+x = east, +y = south** (screen-down) |
| Plan north | Up (−y), `buildings.north_deg = 0`. True orientation of the real block is to be confirmed during the site survey (Gate A1) |
| Scale | `buildings.m_per_unit = 0.06` → 1 u = 6 cm, 100 u = 6.0 m |
| Floor canvas | `viewBox="0 0 1000 520"` (all three floors share one frame so vertical cores stack exactly) |
| Building outline | x 40 → 960, y 120 → 400 → **920 × 280 u = 55.2 m × 16.8 m** |
| Corridor (spine) | y 240 → 280 (2.4 m wide), centreline **y = 260**, x 110 → 890 (G: continues to the exits at x 40 and 960) |
| North rooms / south rooms | y 120 → 240 (7.2 m deep) / y 280 → 400 (7.2 m deep) |
| Node placement | Room-type nodes sit 3.0 m (50 u) inside their door: north rooms at y = 190, south rooms at y = 330. Spine nodes sit on y = 260 |
| Storey height | 3.6 m (G = 0.00, 1F = +3.60, 2F = +7.20) |

### 1.2 Code naming

| Entity | Pattern | Examples | Uniqueness |
|---|---|---|---|
| Building | `^[A-Z][A-Z0-9_]{1,31}$` | `CSE_BLOCK`, `MECH_BLOCK` | Global |
| Floor code | `G`, `<n>F`, `B<n>` | `G`, `1F`, `2F` | Per building |
| Node | `^[A-Z0-9]+(?:_[A-Z0-9]+){1,4}$`, ≤ 40 chars | `G_MAIN_ENT`, `1F_CORR_1`, `1F_CR_123` | **Global**. New buildings prefix a tag: `ME_G_MAIN_ENT` |
| Edge | `E\d{2,3}` (CSE), `<TAG>_E\d{2,3}` (others) | `E01`, `ME_E07` | Global |
| CCTV feed | `CAM-\d{2}` (CSE), `<TAG>-CAM-\d{2}` | `CAM-02` | Global |
| Room number | Floor prefix + position: north side `x01–x19` west→east, south side `x21–x39` west→east. Floor prefix `G`, `1`, `2` | `G01`, `123`, `222` | Per building |

Node codes may start with a digit (`1F_…`). Front-end code therefore never uses node codes as HTML `id`s. It uses `data-code="…"` attributes (`05` §8.2).

### 1.3 Distances

`edges.distance_m` is a **walk-equivalent length in metres** at the reference walking speed 1.2 m/s:

| Edge type | distance_m rule |
|---|---|
| `CORRIDOR`, `DOORWAY`, `STEPS`, `RAMP` | Polyline length `A → waypoints… → B` × `m_per_unit`, rounded to 0.1 m |
| `STAIRS` (per storey) | **18.0 m**. One 3.6 m storey = 2 flights × 12 risers ≈ 10 m along the slope at ≈ 0.7 m/s ≈ 14.3 s ≈ 17.2 m level-equivalent, rounded up |
| `LIFT` (per storey) | **30.0 m**. ≈ 18 s mean wait + ≈ 5 s door/travel ≈ 25 s × 1.2 m/s. Applied per storey, which is conservative for multi-storey trips and biases able-bodied users toward stairs |

## 2. Entity–relationship model

```mermaid
erDiagram
  buildings ||--o{ floors : has
  buildings ||--o{ nodes : contains
  buildings ||--o{ edges : contains
  buildings ||--o{ cctv_feeds : monitors
  buildings ||--o{ hazard_events : records
  buildings ||--o{ rescue_alerts : receives
  floors ||--o{ nodes : "located on"
  floors ||--o{ cctv_feeds : "mounted on"
  nodes ||--o{ edges : "from_node_id"
  nodes ||--o{ edges : "to_node_id"
  cctv_feeds ||--o{ edges : "covers (0..1 per edge)"

  buildings {
    varchar building_id PK
    varchar name
    decimal m_per_unit
    int viewbox_w
    int viewbox_h
    json hazard_presets
    bigint state_version
  }
  floors {
    int floor_id PK
    varchar building_id FK
    varchar floor_code
    smallint level_index
    json plan_json
  }
  nodes {
    int node_id PK
    varchar code UK
    int floor_id FK
    enum type
    decimal x
    decimal y
    tinyint is_exit
    tinyint is_accessible
    tinyint is_refuge
    tinyint is_qr_anchor
    tinyint is_transit
    json aliases
  }
  edges {
    int edge_id PK
    varchar code UK
    int from_node_id FK
    int to_node_id FK
    enum type
    decimal distance_m
    tinyint is_accessible
    json waypoints
    int cctv_feed_id FK
  }
  cctv_feeds {
    int feed_id PK
    varchar feed_code UK
    smallint capacity_persons
    smallint people_count
    decimal crowd_density
    enum source
  }
  hazard_events {
    bigint hazard_id PK
    enum target_kind
    varchar target_code
    enum hazard_type
    timestamp cleared_at
  }
  rescue_alerts {
    bigint alert_id PK
    varchar reference UK
    varchar client_ref UK
    varchar node_code
    varchar floor_code
    enum status
  }
```

Design notes:

- **Seven tables.** Beyond the five named in the brief, `buildings` is the plugin root (FR-D-01) and `hazard_events` is the audit trail of every hazard set and cleared, which a safety review needs.
- **Rescue alerts and hazard events store codes, not FKs to nodes or edges.** An alert is a historical record and must survive a topology re-seed. `node_code`, `floor_code`, `x`, `y` are copied from the node when the alert is created.
- **Edges are undirected rows** (ADR-01). Direction rules (descent-only stairs in emergencies) belong to the engine (`04` §7.2).
- **No spatial types** (ADR-05). TiDB does not support them, and plan units map directly to SVG.

## 3. DDL — `schema.sql` (authoritative)

Target engines: **MySQL 8.0.16+** and **TiDB v7.5+ (TiDB Cloud Starter)**. The statements avoid stored procedures, triggers, events, spatial types and JSON default values, none of which TiDB supports or allows. `CHECK` constraints are enforced by MySQL 8 and ignored by TiDB unless `tidb_enable_check_constraint=ON`. `scripts/verify-graph.js` enforces the same rules independently (§7).

```sql
-- schema.sql — Smart Indoor Wayfinding (BIET CSE) — schema v1
SET NAMES utf8mb4;

CREATE TABLE IF NOT EXISTS buildings (
  building_id     VARCHAR(32)   NOT NULL,
  name            VARCHAR(160)  NOT NULL,
  name_kn         VARCHAR(200)  NULL,
  short_name      VARCHAR(60)   NOT NULL,
  campus          VARCHAR(120)  NOT NULL,
  default_floor   VARCHAR(8)    NOT NULL,
  m_per_unit      DECIMAL(8,5)  NOT NULL,
  viewbox_w       INT           NOT NULL,
  viewbox_h       INT           NOT NULL,
  north_deg       DECIMAL(5,1)  NOT NULL DEFAULT 0.0,
  assembly_point  VARCHAR(200)  NULL,
  hazard_presets  JSON          NOT NULL,
  state_version   BIGINT        NOT NULL DEFAULT 0,
  is_active       TINYINT(1)    NOT NULL DEFAULT 1,
  created_at      TIMESTAMP(3)  NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at      TIMESTAMP(3)  NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (building_id),
  CONSTRAINT ck_building_scale CHECK (m_per_unit > 0)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS floors (
  floor_id        INT           NOT NULL AUTO_INCREMENT,
  building_id     VARCHAR(32)   NOT NULL,
  floor_code      VARCHAR(8)    NOT NULL,
  level_index     SMALLINT      NOT NULL,
  name            VARCHAR(60)   NOT NULL,
  name_kn         VARCHAR(80)   NOT NULL,
  short_label     VARCHAR(8)    NOT NULL,
  elevation_m     DECIMAL(6,2)  NOT NULL,
  plan_json       JSON          NOT NULL,
  PRIMARY KEY (floor_id),
  UNIQUE KEY uq_floor_code  (building_id, floor_code),
  UNIQUE KEY uq_floor_level (building_id, level_index),
  CONSTRAINT fk_floor_building FOREIGN KEY (building_id)
    REFERENCES buildings (building_id) ON DELETE CASCADE ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS cctv_feeds (
  feed_id          INT           NOT NULL AUTO_INCREMENT,
  feed_code        VARCHAR(24)   NOT NULL,
  building_id      VARCHAR(32)   NOT NULL,
  floor_id         INT           NOT NULL,
  name             VARCHAR(120)  NOT NULL,
  name_kn          VARCHAR(160)  NULL,
  x                DECIMAL(8,2)  NOT NULL,
  y                DECIMAL(8,2)  NOT NULL,
  capacity_persons SMALLINT UNSIGNED NOT NULL,
  people_count     SMALLINT UNSIGNED NOT NULL DEFAULT 0,
  crowd_density    DECIMAL(4,3)  NOT NULL DEFAULT 0.000,
  source           ENUM('SIMULATED','WEBCAM_AI','CCTV_ANALYTICS','MANUAL') NOT NULL DEFAULT 'SIMULATED',
  is_active        TINYINT(1)    NOT NULL DEFAULT 1,
  updated_at       TIMESTAMP(3)  NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (feed_id),
  UNIQUE KEY uq_feed_code (feed_code),
  KEY ix_feed_building (building_id),
  CONSTRAINT fk_feed_building FOREIGN KEY (building_id) REFERENCES buildings (building_id) ON DELETE CASCADE,
  CONSTRAINT fk_feed_floor    FOREIGN KEY (floor_id)    REFERENCES floors (floor_id)       ON DELETE CASCADE,
  CONSTRAINT ck_feed_density  CHECK (crowd_density >= 0 AND crowd_density <= 1),
  CONSTRAINT ck_feed_capacity CHECK (capacity_persons > 0)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS nodes (
  node_id        INT           NOT NULL AUTO_INCREMENT,
  code           VARCHAR(40)   NOT NULL,
  building_id    VARCHAR(32)   NOT NULL,
  floor_id       INT           NOT NULL,
  type           ENUM('ENTRANCE','EXIT','LOBBY','CORRIDOR','STAIRS','LIFT','RAMP','AMENITY',
                      'REFUGE','CLASSROOM','LAB','OFFICE','HALL','LIBRARY') NOT NULL,
  name           VARCHAR(120)  NOT NULL,
  name_kn        VARCHAR(200)  NOT NULL,
  room_no        VARCHAR(12)   NULL,
  x              DECIMAL(8,2)  NOT NULL,
  y              DECIMAL(8,2)  NOT NULL,
  is_exit        TINYINT(1)    NOT NULL DEFAULT 0,
  is_accessible  TINYINT(1)    NOT NULL DEFAULT 1,
  is_refuge      TINYINT(1)    NOT NULL DEFAULT 0,
  is_qr_anchor   TINYINT(1)    NOT NULL DEFAULT 0,
  is_transit     TINYINT(1)    NOT NULL DEFAULT 0,
  aliases        JSON          NOT NULL,
  description    VARCHAR(255)  NULL,
  PRIMARY KEY (node_id),
  UNIQUE KEY uq_node_code (code),
  UNIQUE KEY uq_node_room (building_id, room_no),
  KEY ix_node_floor (building_id, floor_id),
  KEY ix_node_type  (building_id, type),
  CONSTRAINT fk_node_building FOREIGN KEY (building_id) REFERENCES buildings (building_id) ON DELETE CASCADE,
  CONSTRAINT fk_node_floor    FOREIGN KEY (floor_id)    REFERENCES floors (floor_id)       ON DELETE CASCADE,
  CONSTRAINT ck_node_flags CHECK (is_exit IN (0,1) AND is_accessible IN (0,1) AND is_refuge IN (0,1)
                                  AND is_qr_anchor IN (0,1) AND is_transit IN (0,1))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
-- uq_node_room: MySQL/TiDB allow multiple NULL room_no values, so only numbered rooms must be unique.

CREATE TABLE IF NOT EXISTS edges (
  edge_id        INT           NOT NULL AUTO_INCREMENT,
  code           VARCHAR(40)   NOT NULL,
  building_id    VARCHAR(32)   NOT NULL,
  from_node_id   INT           NOT NULL,
  to_node_id     INT           NOT NULL,
  type           ENUM('CORRIDOR','DOORWAY','STEPS','RAMP','STAIRS','LIFT','OUTDOOR') NOT NULL,
  distance_m     DECIMAL(7,2)  NOT NULL,
  rise_m         DECIMAL(5,2)  NOT NULL DEFAULT 0.00,
  is_accessible  TINYINT(1)    NOT NULL DEFAULT 1,
  waypoints      JSON          NOT NULL,
  cctv_feed_id   INT           NULL,
  notes          VARCHAR(160)  NULL,
  PRIMARY KEY (edge_id),
  UNIQUE KEY uq_edge_code (code),
  UNIQUE KEY uq_edge_pair (from_node_id, to_node_id),
  KEY ix_edge_to (to_node_id),
  KEY ix_edge_building (building_id),
  CONSTRAINT fk_edge_building FOREIGN KEY (building_id)  REFERENCES buildings (building_id) ON DELETE CASCADE,
  CONSTRAINT fk_edge_from     FOREIGN KEY (from_node_id) REFERENCES nodes (node_id)        ON DELETE CASCADE,
  CONSTRAINT fk_edge_to       FOREIGN KEY (to_node_id)   REFERENCES nodes (node_id)        ON DELETE CASCADE,
  CONSTRAINT fk_edge_feed     FOREIGN KEY (cctv_feed_id) REFERENCES cctv_feeds (feed_id)   ON DELETE SET NULL,
  CONSTRAINT ck_edge_distinct CHECK (from_node_id <> to_node_id),
  CONSTRAINT ck_edge_distance CHECK (distance_m > 0)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS hazard_events (
  hazard_id      BIGINT        NOT NULL AUTO_INCREMENT,
  building_id    VARCHAR(32)   NOT NULL,
  target_kind    ENUM('EDGE','NODE') NOT NULL,
  target_code    VARCHAR(40)   NOT NULL,
  hazard_type    ENUM('FIRE','SMOKE','BLOCKED','OUT_OF_SERVICE','OTHER') NOT NULL,
  preset_code    VARCHAR(40)   NULL,
  note           VARCHAR(200)  NULL,
  set_by         VARCHAR(60)   NOT NULL,
  created_at     TIMESTAMP(3)  NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  cleared_at     TIMESTAMP(3)  NULL,
  cleared_by     VARCHAR(60)   NULL,
  PRIMARY KEY (hazard_id),
  KEY ix_hazard_active (building_id, cleared_at),
  CONSTRAINT fk_hazard_building FOREIGN KEY (building_id) REFERENCES buildings (building_id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS rescue_alerts (
  alert_id        BIGINT        NOT NULL AUTO_INCREMENT,
  reference       VARCHAR(24)   NOT NULL,
  client_ref      VARCHAR(64)   NOT NULL,
  building_id     VARCHAR(32)   NOT NULL,
  node_code       VARCHAR(40)   NOT NULL,
  floor_code      VARCHAR(8)    NOT NULL,
  x               DECIMAL(8,2)  NOT NULL,
  y               DECIMAL(8,2)  NOT NULL,
  source          ENUM('MANUAL_SOS','NO_SAFE_ROUTE','REFUGE','VOICE') NOT NULL,
  people_count    SMALLINT UNSIGNED NOT NULL DEFAULT 1,
  needs           JSON          NOT NULL,
  message         VARCHAR(280)  NULL,
  status          ENUM('OPEN','ACKNOWLEDGED','RESOLVED','CANCELLED') NOT NULL DEFAULT 'OPEN',
  status_note     VARCHAR(200)  NULL,
  created_at      TIMESTAMP(3)  NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  acknowledged_at TIMESTAMP(3)  NULL,
  resolved_at     TIMESTAMP(3)  NULL,
  updated_at      TIMESTAMP(3)  NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (alert_id),
  UNIQUE KEY uq_alert_reference (reference),
  UNIQUE KEY uq_alert_client_ref (client_ref),
  KEY ix_alert_queue (building_id, status, created_at),
  CONSTRAINT fk_alert_building FOREIGN KEY (building_id) REFERENCES buildings (building_id) ON DELETE CASCADE,
  CONSTRAINT ck_alert_people CHECK (people_count BETWEEN 1 AND 500)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
```

### 3.1 Column semantics that matter to the engine

| Column | Meaning |
|---|---|
| `nodes.is_transit` | 1 = a path may pass **through** this node (corridors, lobbies, stair landings, lift lobbies, ramps). 0 = endpoint only (rooms, exits, refuges, washrooms) |
| `nodes.is_accessible` | 0 = step-free users must not start, pass or end here (e.g., `G_EXIT_E` opens onto 3 external steps) |
| `nodes.is_exit` | Final exit to open air (evacuation target) |
| `nodes.is_refuge` | Fire-rated area of rescue assistance (`NO_SAFE_ROUTE` target) |
| `nodes.is_qr_anchor` | A plaque exists. `?qr=` accepted only for these |
| `edges.is_accessible` | 0 for `STAIRS` and `STEPS`. 1 otherwise |
| `edges.rise_m` | Signed level change in metres from `from_node` to `to_node` **within a floor** (`STEPS`, `RAMP`). Used for "up/down" wording and riser count (`04` §6.11). 0 for every other type. Dataset v1.0: `E14` +0.45 (G_MAIN_ENT → G_LOBBY, 3 risers), `E16` +0.45 (G_RAMP → G_LOBBY) |
| `edges.waypoints` | Intermediate plan points `[[x,y],…]` for same-floor rendering and length. `[]` for straight or vertical edges |
| `edges.cctv_feed_id` | Camera whose density applies to this edge (0..1 camera per edge) |
| `cctv_feeds.crowd_density` | ρ ∈ [0, 1], live value used in `W_eff` |
| `buildings.state_version` | Incremented in the same transaction as any hazard or density change. Clients compare it to detect change |

### 3.2 Canonical write queries (`db.js`, MySQL mode)

```sql
-- Live state read (2 s TTL cache)
SELECT state_version FROM buildings WHERE building_id = :b;
SELECT feed_code, people_count, crowd_density, source, updated_at FROM cctv_feeds WHERE building_id = :b AND is_active = 1;
SELECT hazard_id, target_kind, target_code, hazard_type, preset_code, note, set_by, created_at
  FROM hazard_events WHERE building_id = :b AND cleared_at IS NULL ORDER BY hazard_id;

-- PUT /api/hazards (replace active set) — one transaction
UPDATE hazard_events SET cleared_at = CURRENT_TIMESTAMP(3), cleared_by = :actor
 WHERE building_id = :b AND cleared_at IS NULL;                       -- then insert the new set
INSERT INTO hazard_events (building_id, target_kind, target_code, hazard_type, preset_code, note, set_by)
VALUES (:b, :kind, :code, :type, :preset, :note, :actor);              -- one row per target
UPDATE buildings SET state_version = state_version + 1 WHERE building_id = :b;

-- PUT /api/cctv/:feedCode — one transaction
UPDATE cctv_feeds SET people_count = :count, crowd_density = :density, source = :source
 WHERE feed_code = :feed AND building_id = :b;
UPDATE buildings SET state_version = state_version + 1 WHERE building_id = :b;

-- POST /api/rescue-alerts (idempotent on client_ref)
INSERT INTO rescue_alerts (reference, client_ref, building_id, node_code, floor_code, x, y, source,
                           people_count, needs, message)
VALUES (:reference, :client_ref, :b, :node, :floor, :x, :y, :source, :people, :needs, :message);
-- on ER_DUP_ENTRY for client_ref: SELECT … WHERE client_ref = :client_ref and return it (200, not 201)
```

## 4. Seeding strategy

- **Source of truth:** `data/campus-graph.json` (§8).
- **`seed.sql` is generated** by `npm run build:seed` (`node scripts/build-seed.js --write`, which writes UTF-8 with LF line endings whatever the shell). `npm run verify:data` (`node scripts/build-seed.js --check`) exits non-zero if the committed `seed.sql` differs from a fresh generation. It compares after normalising line endings to LF, so a Windows checkout does not report false drift (CI gate, FR-D-02).
- **Idempotent and topology-safe.** Per building, in one transaction: `DELETE FROM edges`, `nodes`, `cctv_feeds`, `floors` for that `building_id` (child-first), then `INSERT … ON DUPLICATE KEY UPDATE` for the `buildings` row, then insert floors, feeds, nodes and edges. `rescue_alerts` and `hazard_events` are **never** touched by seeding.
- **No hard-coded surrogate IDs.** Foreign keys resolve through codes, so seeds for different buildings never collide:

```sql
INSERT INTO nodes (code, building_id, floor_id, type, name, name_kn, room_no, x, y,
                   is_exit, is_accessible, is_refuge, is_qr_anchor, is_transit, aliases)
SELECT 'G_MAIN_ENT', 'CSE_BLOCK', f.floor_id, 'ENTRANCE', 'Main Entrance', 'ಮುಖ್ಯ ದ್ವಾರ', NULL, 500, 385,
       1, 1, 0, 1, 0, '["main entrance","entrance","main gate","front door","entry","mukhya dvara","ಮುಖ್ಯ ದ್ವಾರ"]'
FROM floors f WHERE f.building_id = 'CSE_BLOCK' AND f.floor_code = 'G';

INSERT INTO edges (code, building_id, from_node_id, to_node_id, type, distance_m, rise_m, is_accessible, waypoints, cctv_feed_id)
SELECT 'E16', 'CSE_BLOCK', a.node_id, b.node_id, 'RAMP', 11.10, 0.45, 1, '[[440,260]]',
       (SELECT feed_id FROM cctv_feeds WHERE feed_code = 'CAM-01')
FROM nodes a JOIN nodes b ON a.code = 'G_RAMP' AND b.code = 'G_LOBBY';
```

- **Auto-seed at boot** (`DB_AUTO_SEED=true`, default): `db.js` runs the same logic in code for each building of the dataset when `nodes` has no rows for it, or when the topology stored in the database has a different `graph_version` from the dataset (`02` §11). A fresh TiDB instance therefore works on first deploy, and a dataset change reaches the database with the next deploy, without manual SQL (`08` §3.5).
- **Reseed details.** The transaction first locks the building row (`SELECT … FOR UPDATE`), so instances that boot together reseed one after another, and the second finds nothing to do. The `buildings` upsert sets `state_version = state_version + 1`, so polling clients notice the change. When `db.js` reseeds, it carries each feed's live values (`people_count`, `crowd_density`, `source`) over by `feed_code`. Active hazards are kept; one whose element code no longer exists has no effect on routing and stays listed until it is cleared.

## 5. Navigation graph manifest — BIET CSE Block (Reference Model v1.0)

### 5.1 Summary

| Metric | Value |
|---|---|
| Floors | 3 (`G` level 0, `1F` level 1, `2F` level 2) |
| Nodes | **42** (G = 16, 1F = 13, 2F = 13) |
| Physical segments (rows in `edges`) | **48** → **96 directed arcs** in the router (the brief's "~95 edges") |
| Segment types | CORRIDOR 21 · DOORWAY 17 · STEPS 1 · RAMP 1 · STAIRS 6 · LIFT 2 |
| Node types | STAIRS 9 · CORRIDOR 6 · LOBBY 3 · LIFT 3 · AMENITY 3 · LAB 4 · CLASSROOM 4 · OFFICE 2 · REFUGE 2 · EXIT 2 · ENTRANCE 1 · RAMP 1 · HALL 1 · LIBRARY 1 |
| QR anchors | **26** (all ENTRANCE, EXIT, LOBBY, CORRIDOR, STAIRS, LIFT, REFUGE nodes) |
| Exits | 3: `G_MAIN_ENT` (accessible via ramp), `G_EXIT_W` (accessible, level threshold), `G_EXIT_E` (**not** accessible, 3 external steps) |
| Refuges | 2: `1F_REFUGE` (Room 122), `2F_REFUGE` (Room 222), fire-rated, south-facade windows (Gate A4) |
| Vertical cores | West Staircase (fire escape), Main Staircase A (central), East Staircase (fire escape), Lift (central) |
| Total horizontal walkable length | 297.6 m |
| Verified invariants | Fully connected (standard). All 41 accessible nodes (every node except `G_EXIT_E`) mutually reachable (accessible profile). Standard evacuation = `SAFE_ROUTE` from all 42 nodes (longest: `2F_WC` → `G_MAIN_ENT`, 65.1 m). Accessible evacuation: 15 ground-floor nodes → exits; 26 upper-floor nodes → own-floor refuge |

### 5.2 Floors

| floor_code | level_index | name | name_kn | elevation_m | Function summary |
|---|---|---|---|---|---|
| `G` | 0 | Ground Floor | ನೆಲ ಮಹಡಿ | 0.00 | Entrance foyer (3 steps + 1:12 ramp), lobby, HoD & department office, Seminar Hall, Lab 1, Faculty Room, 2 fire exits |
| `1F` | 1 | First Floor | ಮೊದಲ ಮಹಡಿ | 3.60 | Teaching floor: Classrooms 101, 121, 123; Lab 2; Refuge R-1 (122) |
| `2F` | 2 | Second Floor | ಎರಡನೇ ಮಹಡಿ | 7.20 | AI & ML Lab (201), Project & Research Lab (202), Library (221), Classroom 223; Refuge R-2 (222) |

### 5.3 Node manifest (42 nodes)

Coordinates are plan units (`§1.1`). `Acc` = `is_accessible`, `QR` = `is_qr_anchor`. Room-type nodes are placed 3.0 m inside the door; the door itself is at the same x on the corridor wall (y = 240 north, y = 280 south).

| # | Code | Floor | Type | Name (EN) | Name (KN) | Room | x | y | Exit | Acc | Refuge | QR | Transit |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| 1 | `G_MAIN_ENT` | G | ENTRANCE | Main Entrance | ಮುಖ್ಯ ದ್ವಾರ | – | 500 | 385 | ✔ | ✔ | – | ✔ | – |
| 2 | `G_RAMP` | G | RAMP | Foyer Ramp (1:12) | ಪ್ರವೇಶ ಇಳಿಜಾರು (1:12) | – | 440 | 385 | – | ✔ | – | – | ✔ |
| 3 | `G_LOBBY` | G | LOBBY | Ground Floor Central Lobby | ನೆಲ ಮಹಡಿ ಕೇಂದ್ರ ಲಾಬಿ | – | 500 | 260 | – | ✔ | – | ✔ | ✔ |
| 4 | `G_STAIR_A` | G | STAIRS | Main Staircase A | ಮುಖ್ಯ ಮೆಟ್ಟಿಲು A | – | 455 | 190 | – | ✔ | – | ✔ | ✔ |
| 5 | `G_LIFT` | G | LIFT | Lift - Ground Floor | ಲಿಫ್ಟ್ – ನೆಲ ಮಹಡಿ | – | 515 | 190 | – | ✔ | – | ✔ | ✔ |
| 6 | `G_WC` | G | AMENITY | Accessible Washroom (G) | ಸುಗಮ್ಯ ಶೌಚಾಲಯ (ನೆಲ ಮಹಡಿ) | – | 560 | 190 | – | ✔ | – | – | – |
| 7 | `G_CORR_1` | G | CORRIDOR | Ground Floor West Corridor | ನೆಲ ಮಹಡಿ ಪಶ್ಚಿಮ ಕಾರಿಡಾರ್ | – | 270 | 260 | – | ✔ | – | ✔ | ✔ |
| 8 | `G_CORR_2` | G | CORRIDOR | Ground Floor East Corridor | ನೆಲ ಮಹಡಿ ಪೂರ್ವ ಕಾರಿಡಾರ್ | – | 730 | 260 | – | ✔ | – | ✔ | ✔ |
| 9 | `G_STAIR_W` | G | STAIRS | West Staircase (Fire Escape) | ಪಶ್ಚಿಮ ಮೆಟ್ಟಿಲು (ಅಗ್ನಿ ನಿರ್ಗಮನ) | – | 75 | 260 | – | ✔ | – | ✔ | ✔ |
| 10 | `G_EXIT_W` | G | EXIT | West Fire Exit | ಪಶ್ಚಿಮ ಅಗ್ನಿ ನಿರ್ಗಮನ ದ್ವಾರ | – | 40 | 260 | ✔ | ✔ | – | ✔ | – |
| 11 | `G_STAIR_E` | G | STAIRS | East Staircase (Fire Escape) | ಪೂರ್ವ ಮೆಟ್ಟಿಲು (ಅಗ್ನಿ ನಿರ್ಗಮನ) | – | 925 | 260 | – | ✔ | – | ✔ | ✔ |
| 12 | `G_EXIT_E` | G | EXIT | East Fire Exit | ಪೂರ್ವ ಅಗ್ನಿ ನಿರ್ಗಮನ ದ್ವಾರ | – | 960 | 260 | ✔ | – | – | ✔ | – |
| 13 | `G_SEMINAR` | G | HALL | CSE Seminar Hall | ಸಿಎಸ್‌ಇ ಸೆಮಿನಾರ್ ಹಾಲ್ | G01 | 270 | 190 | – | ✔ | – | – | – |
| 14 | `G_LAB_1` | G | LAB | Computer Lab 1 - Programming Lab | ಕಂಪ್ಯೂಟರ್ ಲ್ಯಾಬ್ 1 – ಪ್ರೋಗ್ರಾಮಿಂಗ್ ಲ್ಯಾಬ್ | G21 | 270 | 330 | – | ✔ | – | – | – |
| 15 | `G_HOD` | G | OFFICE | HoD Chamber & CSE Department Office | ವಿಭಾಗ ಮುಖ್ಯಸ್ಥರ ಕೊಠಡಿ ಮತ್ತು ಸಿಎಸ್‌ಇ ವಿಭಾಗ ಕಚೇರಿ | G02 | 730 | 190 | – | ✔ | – | – | – |
| 16 | `G_FACULTY` | G | OFFICE | Faculty Room (Ground Floor) | ಅಧ್ಯಾಪಕರ ಕೊಠಡಿ (ನೆಲ ಮಹಡಿ) | G23 | 730 | 330 | – | ✔ | – | – | – |
| 17 | `1F_STAIR_W` | 1F | STAIRS | West Staircase - 1F Landing | ಪಶ್ಚಿಮ ಮೆಟ್ಟಿಲು – ಮೊದಲ ಮಹಡಿ | – | 75 | 260 | – | ✔ | – | ✔ | ✔ |
| 18 | `1F_CORR_1` | 1F | CORRIDOR | First Floor West Corridor | ಮೊದಲ ಮಹಡಿ ಪಶ್ಚಿಮ ಕಾರಿಡಾರ್ | – | 270 | 260 | – | ✔ | – | ✔ | ✔ |
| 19 | `1F_LOBBY` | 1F | LOBBY | First Floor Central Lobby | ಮೊದಲ ಮಹಡಿ ಕೇಂದ್ರ ಲಾಬಿ | – | 500 | 260 | – | ✔ | – | ✔ | ✔ |
| 20 | `1F_CORR_2` | 1F | CORRIDOR | First Floor East Corridor | ಮೊದಲ ಮಹಡಿ ಪೂರ್ವ ಕಾರಿಡಾರ್ | – | 730 | 260 | – | ✔ | – | ✔ | ✔ |
| 21 | `1F_STAIR_E` | 1F | STAIRS | East Staircase - 1F Landing | ಪೂರ್ವ ಮೆಟ್ಟಿಲು – ಮೊದಲ ಮಹಡಿ | – | 925 | 260 | – | ✔ | – | ✔ | ✔ |
| 22 | `1F_STAIR_A` | 1F | STAIRS | Main Staircase A - 1F Landing | ಮುಖ್ಯ ಮೆಟ್ಟಿಲು A – ಮೊದಲ ಮಹಡಿ | – | 455 | 190 | – | ✔ | – | ✔ | ✔ |
| 23 | `1F_LIFT` | 1F | LIFT | Lift - First Floor | ಲಿಫ್ಟ್ – ಮೊದಲ ಮಹಡಿ | – | 515 | 190 | – | ✔ | – | ✔ | ✔ |
| 24 | `1F_WC` | 1F | AMENITY | Washroom (1F) | ಶೌಚಾಲಯ (ಮೊದಲ ಮಹಡಿ) | – | 560 | 190 | – | ✔ | – | – | – |
| 25 | `1F_REFUGE` | 1F | REFUGE | Refuge Area R-1 (Room 122) | ಆಶ್ರಯ ಪ್ರದೇಶ R-1 (ಕೊಠಡಿ 122) | 122 | 500 | 330 | – | ✔ | ✔ | ✔ | – |
| 26 | `1F_CR_101` | 1F | CLASSROOM | Classroom 101 | ತರಗತಿ ಕೊಠಡಿ 101 | 101 | 270 | 190 | – | ✔ | – | – | – |
| 27 | `1F_LAB_2` | 1F | LAB | Computer Lab 2 - Networks & DBMS Lab | ಕಂಪ್ಯೂಟರ್ ಲ್ಯಾಬ್ 2 – ನೆಟ್‌ವರ್ಕ್ಸ್ ಮತ್ತು ಡಿಬಿಎಂಎಸ್ ಲ್ಯಾಬ್ | 102 | 730 | 190 | – | ✔ | – | – | – |
| 28 | `1F_CR_121` | 1F | CLASSROOM | Classroom 121 | ತರಗತಿ ಕೊಠಡಿ 121 | 121 | 270 | 330 | – | ✔ | – | – | – |
| 29 | `1F_CR_123` | 1F | CLASSROOM | Classroom 123 | ತರಗತಿ ಕೊಠಡಿ 123 | 123 | 730 | 330 | – | ✔ | – | – | – |
| 30 | `2F_STAIR_W` | 2F | STAIRS | West Staircase - 2F Landing | ಪಶ್ಚಿಮ ಮೆಟ್ಟಿಲು – ಎರಡನೇ ಮಹಡಿ | – | 75 | 260 | – | ✔ | – | ✔ | ✔ |
| 31 | `2F_CORR_1` | 2F | CORRIDOR | Second Floor West Corridor | ಎರಡನೇ ಮಹಡಿ ಪಶ್ಚಿಮ ಕಾರಿಡಾರ್ | – | 270 | 260 | – | ✔ | – | ✔ | ✔ |
| 32 | `2F_LOBBY` | 2F | LOBBY | Second Floor Central Lobby | ಎರಡನೇ ಮಹಡಿ ಕೇಂದ್ರ ಲಾಬಿ | – | 500 | 260 | – | ✔ | – | ✔ | ✔ |
| 33 | `2F_CORR_2` | 2F | CORRIDOR | Second Floor East Corridor | ಎರಡನೇ ಮಹಡಿ ಪೂರ್ವ ಕಾರಿಡಾರ್ | – | 730 | 260 | – | ✔ | – | ✔ | ✔ |
| 34 | `2F_STAIR_E` | 2F | STAIRS | East Staircase - 2F Landing | ಪೂರ್ವ ಮೆಟ್ಟಿಲು – ಎರಡನೇ ಮಹಡಿ | – | 925 | 260 | – | ✔ | – | ✔ | ✔ |
| 35 | `2F_STAIR_A` | 2F | STAIRS | Main Staircase A - 2F Landing | ಮುಖ್ಯ ಮೆಟ್ಟಿಲು A – ಎರಡನೇ ಮಹಡಿ | – | 455 | 190 | – | ✔ | – | ✔ | ✔ |
| 36 | `2F_LIFT` | 2F | LIFT | Lift - Second Floor | ಲಿಫ್ಟ್ – ಎರಡನೇ ಮಹಡಿ | – | 515 | 190 | – | ✔ | – | ✔ | ✔ |
| 37 | `2F_WC` | 2F | AMENITY | Washroom (2F) | ಶೌಚಾಲಯ (ಎರಡನೇ ಮಹಡಿ) | – | 560 | 190 | – | ✔ | – | – | – |
| 38 | `2F_REFUGE` | 2F | REFUGE | Refuge Area R-2 (Room 222) | ಆಶ್ರಯ ಪ್ರದೇಶ R-2 (ಕೊಠಡಿ 222) | 222 | 500 | 330 | – | ✔ | ✔ | ✔ | – |
| 39 | `2F_LAB_AI` | 2F | LAB | AI & Machine Learning Lab | ಎಐ ಮತ್ತು ಮಷೀನ್ ಲರ್ನಿಂಗ್ ಲ್ಯಾಬ್ | 201 | 270 | 190 | – | ✔ | – | – | – |
| 40 | `2F_LAB_PROJ` | 2F | LAB | Project & Research Lab | ಪ್ರಾಜೆಕ್ಟ್ ಮತ್ತು ಸಂಶೋಧನಾ ಲ್ಯಾಬ್ | 202 | 730 | 190 | – | ✔ | – | – | – |
| 41 | `2F_LIBRARY` | 2F | LIBRARY | Department Library & Reading Room | ವಿಭಾಗ ಗ್ರಂಥಾಲಯ ಮತ್ತು ವಾಚನಾಲಯ | 221 | 270 | 330 | – | ✔ | – | – | – |
| 42 | `2F_CR_223` | 2F | CLASSROOM | Classroom 223 (Smart Classroom) | ತರಗತಿ ಕೊಠಡಿ 223 (ಸ್ಮಾರ್ಟ್ ತರಗತಿ) | 223 | 730 | 330 | – | ✔ | – | – | – |


### 5.4 Alias vocabulary (search + voice)

Aliases are stored per node (`nodes.aliases`, JSON array). Romanized Kanglish forms are written in the loose transliteration used by the intent engine (`06` §4.3); Kannada-script aliases are transliterated by the same engine at index time. Corridor nodes have no aliases; they are addressed by QR or by name. Kannada-script spellings of English loanwords (ಲೈಬ್ರರಿ, ಲಾಬಿ, ಸ್ಟೇರ್‌ಕೇಸ್ …) are listed explicitly because a `kn-IN` recogniser writes English words that way and their transliterations do not always meet the English keys (`06` §4.3, "Loanwords").

| Code | Aliases (search + voice vocabulary) |
|---|---|
| `G_MAIN_ENT` | main entrance · entrance · main gate · front door · entry · mukhya dvara · ಮುಖ್ಯ ದ್ವಾರ · ಮೇನ್ ಎಂಟ್ರೆನ್ಸ್ · ಎಂಟ್ರೆನ್ಸ್ |
| `G_RAMP` | ramp · wheelchair ramp · ilijaru |
| `G_LOBBY` | lobby · reception · help desk · central lobby · ಲಾಬಿ · ರಿಸೆಪ್ಷನ್ |
| `G_STAIR_A` | main stairs · staircase a · stairs · mettilu · ಮೆಟ್ಟಿಲು · ಮೇನ್ ಸ್ಟೇರ್‌ಕೇಸ್ |
| `G_LIFT` | lift · elevator · ಲಿಫ್ಟ್ |
| `G_WC` | washroom · toilet · restroom · bathroom · shauchalaya · ಶೌಚಾಲಯ |
| `G_STAIR_W` | west stairs · west staircase · ವೆಸ್ಟ್ ಸ್ಟೇರ್‌ಕೇಸ್ |
| `G_EXIT_W` | west exit · fire exit west |
| `G_STAIR_E` | east stairs · east staircase · ಈಸ್ಟ್ ಸ್ಟೇರ್‌ಕೇಸ್ |
| `G_EXIT_E` | east exit · fire exit east |
| `G_SEMINAR` | seminar hall · seminar · auditorium · conference hall · ಸೆಮಿನಾರ್ ಹಾಲ್ |
| `G_LAB_1` | lab 1 · programming lab · computer lab · cse lab · ಲ್ಯಾಬ್ |
| `G_HOD` | hod · hod room · hod cabin · head of department · department office · cse office · office · kacheri · ಎಚ್‌ಒಡಿ · ಕಚೇರಿ · ಹೆಚ್‌ಒಡಿ · ಸಿಎಸ್‌ಇ ಆಫೀಸ್ · ಡಿಪಾರ್ಟ್‌ಮೆಂಟ್ ಆಫೀಸ್ |
| `G_FACULTY` | faculty room · staff room · teachers room · professors · ಫ್ಯಾಕಲ್ಟಿ ರೂಮ್ · ಸ್ಟಾಫ್ ರೂಮ್ |
| `1F_STAIR_W` | west stairs · west staircase · ವೆಸ್ಟ್ ಸ್ಟೇರ್‌ಕೇಸ್ |
| `1F_LOBBY` | lobby · central lobby · ಲಾಬಿ |
| `1F_STAIR_E` | east stairs · east staircase · ಈಸ್ಟ್ ಸ್ಟೇರ್‌ಕೇಸ್ |
| `1F_STAIR_A` | main stairs · staircase a · stairs · mettilu · ಮೇನ್ ಸ್ಟೇರ್‌ಕೇಸ್ |
| `1F_LIFT` | lift · elevator · ಲಿಫ್ಟ್ |
| `1F_WC` | washroom · toilet · restroom · bathroom · shauchalaya · ಶೌಚಾಲಯ |
| `1F_REFUGE` | refuge · refuge area · safe room · ashraya · ಆಶ್ರಯ · ರೆಫ್ಯೂಜ್ ಏರಿಯಾ |
| `1F_CR_101` | classroom 101 · room 101 |
| `1F_LAB_2` | lab 2 · networks lab · dbms lab · computer lab · cse lab · ಲ್ಯಾಬ್ |
| `1F_CR_121` | classroom 121 · room 121 |
| `1F_CR_123` | classroom 123 · room 123 |
| `2F_STAIR_W` | west stairs · west staircase · ವೆಸ್ಟ್ ಸ್ಟೇರ್‌ಕೇಸ್ |
| `2F_LOBBY` | lobby · central lobby · ಲಾಬಿ |
| `2F_STAIR_E` | east stairs · east staircase · ಈಸ್ಟ್ ಸ್ಟೇರ್‌ಕೇಸ್ |
| `2F_STAIR_A` | main stairs · staircase a · stairs · mettilu · ಮೇನ್ ಸ್ಟೇರ್‌ಕೇಸ್ |
| `2F_LIFT` | lift · elevator · ಲಿಫ್ಟ್ |
| `2F_WC` | washroom · toilet · restroom · bathroom · shauchalaya · ಶೌಚಾಲಯ |
| `2F_REFUGE` | refuge · refuge area · safe room · ashraya · ಆಶ್ರಯ · ರೆಫ್ಯೂಜ್ ಏರಿಯಾ |
| `2F_LAB_AI` | ai lab · ml lab · machine learning lab · ai ml lab · computer lab · cse lab · ಲ್ಯಾಬ್ · ಎಐ ಲ್ಯಾಬ್ |
| `2F_LAB_PROJ` | project lab · research lab · computer lab · cse lab · ಲ್ಯಾಬ್ · ಪ್ರಾಜೆಕ್ಟ್ ಲ್ಯಾಬ್ |
| `2F_LIBRARY` | library · reading room · granthalaya · ಗ್ರಂಥಾಲಯ · ಲೈಬ್ರರಿ |
| `2F_CR_223` | classroom 223 · room 223 · smart classroom |


### 5.5 Edge manifest (48 physical segments → 96 directed arcs)

Horizontal distances are polyline lengths × 0.06 m; waypoints make every same-floor segment axis-aligned (orthogonal routing lines). `rise_m` is 0 for every edge except `E14` (+0.45) and `E16` (+0.45). `STAIRS` = 18.0 m and `LIFT` = 30.0 m per storey (§1.3). Every row is bidirectional in standard mode; the emergency rules of `04` §7.2 restrict `STAIRS` arcs to descent and remove `LIFT` arcs.

| Edge | From | To | Type | distance_m | Acc | CCTV | Waypoints |
|---|---|---|---|---|---|---|---|
| `E01` | `G_EXIT_W` | `G_STAIR_W` | CORRIDOR | 2.1 | ✔ | – | – |
| `E02` | `G_STAIR_W` | `G_CORR_1` | CORRIDOR | 11.7 | ✔ | CAM-03 | – |
| `E03` | `G_CORR_1` | `G_LOBBY` | CORRIDOR | 13.8 | ✔ | CAM-03 | – |
| `E04` | `G_LOBBY` | `G_CORR_2` | CORRIDOR | 13.8 | ✔ | – | – |
| `E05` | `G_CORR_2` | `G_STAIR_E` | CORRIDOR | 11.7 | ✔ | – | – |
| `E06` | `G_STAIR_E` | `G_EXIT_E` | CORRIDOR | 2.1 | ✔ | – | – |
| `E07` | `G_LOBBY` | `G_STAIR_A` | CORRIDOR | 6.9 | ✔ | – | `[[455,260]]` |
| `E08` | `G_LOBBY` | `G_LIFT` | CORRIDOR | 5.1 | ✔ | – | `[[515,260]]` |
| `E09` | `G_LOBBY` | `G_WC` | DOORWAY | 7.8 | ✔ | – | `[[560,260]]` |
| `E10` | `G_CORR_1` | `G_SEMINAR` | DOORWAY | 4.2 | ✔ | – | – |
| `E11` | `G_CORR_1` | `G_LAB_1` | DOORWAY | 4.2 | ✔ | – | – |
| `E12` | `G_CORR_2` | `G_HOD` | DOORWAY | 4.2 | ✔ | – | – |
| `E13` | `G_CORR_2` | `G_FACULTY` | DOORWAY | 4.2 | ✔ | – | – |
| `E14` | `G_MAIN_ENT` | `G_LOBBY` | STEPS | 7.5 | – | CAM-01 | – |
| `E15` | `G_MAIN_ENT` | `G_RAMP` | CORRIDOR | 3.6 | ✔ | CAM-01 | – |
| `E16` | `G_RAMP` | `G_LOBBY` | RAMP | 11.1 | ✔ | CAM-01 | `[[440,260]]` |
| `E17` | `1F_STAIR_W` | `1F_CORR_1` | CORRIDOR | 11.7 | ✔ | – | – |
| `E18` | `1F_CORR_1` | `1F_LOBBY` | CORRIDOR | 13.8 | ✔ | CAM-04 | – |
| `E19` | `1F_LOBBY` | `1F_CORR_2` | CORRIDOR | 13.8 | ✔ | CAM-04 | – |
| `E20` | `1F_CORR_2` | `1F_STAIR_E` | CORRIDOR | 11.7 | ✔ | – | – |
| `E21` | `1F_LOBBY` | `1F_STAIR_A` | CORRIDOR | 6.9 | ✔ | – | `[[455,260]]` |
| `E22` | `1F_LOBBY` | `1F_LIFT` | CORRIDOR | 5.1 | ✔ | – | `[[515,260]]` |
| `E23` | `1F_LOBBY` | `1F_WC` | DOORWAY | 7.8 | ✔ | – | `[[560,260]]` |
| `E24` | `1F_LOBBY` | `1F_REFUGE` | DOORWAY | 4.2 | ✔ | – | – |
| `E25` | `1F_CORR_1` | `1F_CR_101` | DOORWAY | 4.2 | ✔ | – | – |
| `E26` | `1F_CORR_1` | `1F_CR_121` | DOORWAY | 4.2 | ✔ | – | – |
| `E27` | `1F_CORR_2` | `1F_LAB_2` | DOORWAY | 4.2 | ✔ | – | – |
| `E28` | `1F_CORR_2` | `1F_CR_123` | DOORWAY | 4.2 | ✔ | – | – |
| `E29` | `2F_STAIR_W` | `2F_CORR_1` | CORRIDOR | 11.7 | ✔ | – | – |
| `E30` | `2F_CORR_1` | `2F_LOBBY` | CORRIDOR | 13.8 | ✔ | – | – |
| `E31` | `2F_LOBBY` | `2F_CORR_2` | CORRIDOR | 13.8 | ✔ | – | – |
| `E32` | `2F_CORR_2` | `2F_STAIR_E` | CORRIDOR | 11.7 | ✔ | – | – |
| `E33` | `2F_LOBBY` | `2F_STAIR_A` | CORRIDOR | 6.9 | ✔ | – | `[[455,260]]` |
| `E34` | `2F_LOBBY` | `2F_LIFT` | CORRIDOR | 5.1 | ✔ | – | `[[515,260]]` |
| `E35` | `2F_LOBBY` | `2F_WC` | DOORWAY | 7.8 | ✔ | – | `[[560,260]]` |
| `E36` | `2F_LOBBY` | `2F_REFUGE` | DOORWAY | 4.2 | ✔ | – | – |
| `E37` | `2F_CORR_1` | `2F_LAB_AI` | DOORWAY | 4.2 | ✔ | – | – |
| `E38` | `2F_CORR_1` | `2F_LIBRARY` | DOORWAY | 4.2 | ✔ | – | – |
| `E39` | `2F_CORR_2` | `2F_LAB_PROJ` | DOORWAY | 4.2 | ✔ | – | – |
| `E40` | `2F_CORR_2` | `2F_CR_223` | DOORWAY | 4.2 | ✔ | – | – |
| `E41` | `G_STAIR_W` | `1F_STAIR_W` | STAIRS | 18.0 | – | – | – |
| `E42` | `1F_STAIR_W` | `2F_STAIR_W` | STAIRS | 18.0 | – | – | – |
| `E43` | `G_STAIR_A` | `1F_STAIR_A` | STAIRS | 18.0 | – | CAM-02 | – |
| `E44` | `1F_STAIR_A` | `2F_STAIR_A` | STAIRS | 18.0 | – | CAM-02 | – |
| `E45` | `G_STAIR_E` | `1F_STAIR_E` | STAIRS | 18.0 | – | – | – |
| `E46` | `1F_STAIR_E` | `2F_STAIR_E` | STAIRS | 18.0 | – | – | – |
| `E47` | `G_LIFT` | `1F_LIFT` | LIFT | 30.0 | ✔ | – | – |
| `E48` | `1F_LIFT` | `2F_LIFT` | LIFT | 30.0 | ✔ | – | – |

### 5.6 Topology diagrams

Vertical connectors (not drawn on any single plan): `E41` G_STAIR_W–1F_STAIR_W, `E42` 1F_STAIR_W–2F_STAIR_W, `E43` G_STAIR_A–1F_STAIR_A, `E44` 1F_STAIR_A–2F_STAIR_A, `E45` G_STAIR_E–1F_STAIR_E, `E46` 1F_STAIR_E–2F_STAIR_E, `E47` G_LIFT–1F_LIFT, `E48` 1F_LIFT–2F_LIFT.

**Ground floor (G).** Foyer detail: `E14` G_MAIN_ENT–G_LOBBY (STEPS, 3 risers, 7.5 m), `E15` G_MAIN_ENT–G_RAMP (3.6 m), `E16` G_RAMP–G_LOBBY (RAMP 1:12, 11.1 m).

```text
                              G_SEMINAR (G01)     [G_STAIR_A · G_LIFT · G_WC]        G_HOD (G02)
                                     │ E10                     │ E07·E08·E09              │ E12
G_EXIT_W ─E01─ G_STAIR_W ──E02── G_CORR_1 ───────E03─────── G_LOBBY ───────E04─────── G_CORR_2 ───────E05─────── G_STAIR_E ──E06── G_EXIT_E
                                     │ E11                     │ E14·E15·E16              │ E13
                               G_LAB_1 (G21)         [G_MAIN_ENT · G_RAMP]         G_FACULTY (G23)
```

**First floor (1F)**

```text
                1F_CR_101 (101)       [1F_STAIR_A · 1F_LIFT · 1F_WC]       1F_LAB_2 (102)
                       │ E25                         │ E21·E22·E23                │ E27
1F_STAIR_W ──E17── 1F_CORR_1 ────────E18──────── 1F_LOBBY ────────E19──────── 1F_CORR_2 ──E20── 1F_STAIR_E
                       │ E26                         │ E24                        │ E28
                1F_CR_121 (121)               1F_REFUGE (122)              1F_CR_123 (123)
```

**Second floor (2F)**

```text
                2F_LAB_AI (201)       [2F_STAIR_A · 2F_LIFT · 2F_WC]      2F_LAB_PROJ (202)
                       │ E37                         │ E33·E34·E35                │ E39
2F_STAIR_W ──E29── 2F_CORR_1 ────────E30──────── 2F_LOBBY ────────E31──────── 2F_CORR_2 ──E32── 2F_STAIR_E
                       │ E38                         │ E36                        │ E40
               2F_LIBRARY (221)               2F_REFUGE (222)              2F_CR_223 (223)
```

### 5.7 QR anchor registry (26 plaques)

Plaque centre **1.30 m** above finished floor, so it can be scanned standing or seated. Plaques must not be mounted on doors, because opened doors hide them. The installer index page (FR-P-02) prints this table as a checklist. `qr-plaques.js` carries the table as `PlaqueRegistry` (UMD, so `tests/data.test.js` checks that it lists exactly the 26 anchors).

| # | Code | Plaque title | Mounting position (Reference Model; confirm on site) |
|---|---|---|---|
| 1 | `G_MAIN_ENT` | Main Entrance | Foyer wall immediately inside the main doors, right-hand side on entry |
| 2 | `G_LOBBY` | Ground Floor Central Lobby | Lobby wall facing the foyer steps, between Stair A and the lift |
| 3 | `G_STAIR_A` | Main Staircase A — Ground | Stair A ground landing, wall beside the first riser |
| 4 | `G_LIFT` | Lift — Ground Floor | Beside the lift call button (centre 1.20 m for seated users) |
| 5 | `G_CORR_1` | Ground Floor West Corridor | Corridor wall between Seminar Hall (G01) and Lab 1 (G21) doors |
| 6 | `G_CORR_2` | Ground Floor East Corridor | Corridor wall between HoD Office (G02) and Faculty Room (G23) doors |
| 7 | `G_STAIR_W` | West Staircase — Ground | West stair hall, wall facing the corridor fire doors |
| 8 | `G_EXIT_W` | West Fire Exit | Inside the west exit door, beside the push bar |
| 9 | `G_STAIR_E` | East Staircase — Ground | East stair hall, wall facing the corridor fire doors |
| 10 | `G_EXIT_E` | East Fire Exit | Inside the east exit door, beside the push bar |
| 11 | `1F_STAIR_W` | West Staircase — 1F | West stair landing, wall facing the corridor |
| 12 | `1F_CORR_1` | First Floor West Corridor | Between Classroom 101 and Classroom 121 doors |
| 13 | `1F_LOBBY` | First Floor Central Lobby | Lobby wall opposite Stair A arrival |
| 14 | `1F_CORR_2` | First Floor East Corridor | Between Lab 2 (102) and Classroom 123 doors |
| 15 | `1F_STAIR_E` | East Staircase — 1F | East stair landing, wall facing the corridor |
| 16 | `1F_STAIR_A` | Main Staircase A — 1F | Stair A 1F landing |
| 17 | `1F_LIFT` | Lift — First Floor | Beside the lift call button (1.20 m) |
| 18 | `1F_REFUGE` | Refuge Area R-1 (Room 122) | Inside Room 122 beside the door. **SOS-first plaque variant** (`05` §7.4) |
| 19 | `2F_STAIR_W` | West Staircase — 2F | West stair landing |
| 20 | `2F_CORR_1` | Second Floor West Corridor | Between AI & ML Lab (201) and Library (221) doors |
| 21 | `2F_LOBBY` | Second Floor Central Lobby | Lobby wall opposite Stair A arrival |
| 22 | `2F_CORR_2` | Second Floor East Corridor | Between Project Lab (202) and Classroom 223 doors |
| 23 | `2F_STAIR_E` | East Staircase — 2F | East stair landing |
| 24 | `2F_STAIR_A` | Main Staircase A — 2F | Stair A 2F landing |
| 25 | `2F_LIFT` | Lift — Second Floor | Beside the lift call button (1.20 m) |
| 26 | `2F_REFUGE` | Refuge Area R-2 (Room 222) | Inside Room 222 beside the door. **SOS-first plaque variant** |

### 5.8 Exits, refuges and emergency semantics

| Node | Role | Accessible | Emergency notes |
|---|---|---|---|
| `G_MAIN_ENT` | Main entrance + final exit | ✔ (reach it via ramp `E15`/`E16`; steps `E14` excluded for step-free users) | Primary exit for the central core |
| `G_EXIT_W` | Fire exit (west facade) | ✔ level threshold | Exit for the west wing and West Staircase |
| `G_EXIT_E` | Fire exit (east facade) | ✘ 3 external steps | Excluded for step-free users (node flag) |
| `1F_REFUGE` | Area of rescue assistance, Room 122 | ✔ | Fire-rated, south windows above the porch for aerial rescue (Gate A4). Target for step-free users on 1F |
| `2F_REFUGE` | Area of rescue assistance, Room 222 | ✔ | Same, 2F |
| `*_LIFT` | Lift lobby | ✔ | `LIFT` arcs removed in emergency mode (lifts are not used during a fire) |

**Assembly point** (`buildings.assembly_point`): "Assembly Point A — main drive lawn, south of CSE Block (verify on site)" (Gate A5). It is shown after a `SAFE_ROUTE` is completed.

### 5.9 CCTV feeds and coverage

| Feed | Name | Name (KN, Gate A7) | Floor | Icon (x, y) | Capacity (persons = ρ 1.0) | Covers edges | Why this zone |
|---|---|---|---|---|---|---|---|
| `CAM-01` | G — Entrance Foyer & Lobby | ನೆಲ ಮಹಡಿ — ಪ್ರವೇಶ ಮತ್ತು ಲಾಬಿ | G | (470, 330) | 40 | `E14`, `E15`, `E16` | Entry surge at 08:45 and during events |
| `CAM-02` | Main Staircase A Core (G–2F) | ಮುಖ್ಯ ಮೆಟ್ಟಿಲು A (G–2F) | G | (455, 150) | 15 | `E43`, `E44` | Main stair is the changeover bottleneck. Showcase reroute to West/East stairs |
| `CAM-03` | G — West Corridor | ನೆಲ ಮಹಡಿ — ಪಶ್ಚಿಮ ಕಾರಿಡಾರ್ | G | (270, 250) | 30 | `E02`, `E03` | Seminar Hall + Lab 1 crowds. Forces lift/East alternative when combined with CAM-02 |
| `CAM-04` | 1F — Central Corridor | ಮೊದಲ ಮಹಡಿ — ಕೇಂದ್ರ ಕಾರಿಡಾರ್ | 1F | (500, 250) | 30 | `E18`, `E19` | Teaching-floor changeover. Demonstrates "crowded, no alternative → warn only" |

Density from a headcount: `ρ = min(1, people_count / capacity_persons)`. The live webcam AI uses its own saturation count (`06` §6.4) and writes ρ directly.

## 6. Floor plan geometry — `floors.plan_json`

### 6.1 Schema (`bw-plan/1`)

```json
{
  "schema": "bw-plan/1",
  "outline": [[40,120],[960,120],[960,400],[40,400]],
  "corridor": {"rect": [110,240,780,40]},
  "spaces": [
    {"id": "G01", "kind": "HALL", "node": "G_SEMINAR", "label": "Seminar Hall", "label_kn": "ಸೆಮಿನಾರ್ ಹಾಲ್", "room_no": "G01", "rect": [110,120,250,120]},
    {"id": "G-ELEC", "kind": "SERVICE", "label": "Electrical", "label_kn": "ವಿದ್ಯುತ್ ಕೊಠಡಿ", "rect": [360,120,60,120]}
  ],
  "doors":  [{"x": 270, "y": 240, "w": 20, "orient": "h", "swing": "in"}],
  "stairs": [{"id": "STAIR_A", "rect": [420,120,70,120], "label": "Stair A", "node": "G_STAIR_A"}],
  "lifts":  [{"id": "LIFT", "rect": [490,120,50,120], "shaft": [497,130,36,46], "node": "G_LIFT"}],
  "ramps":  [{"id": "RAMP", "rect": [428,285,24,100], "dir": "N", "slope": "1:12", "node": "G_RAMP"}],
  "steps":  [{"rect": [465,292,70,18], "risers": 3, "dir": "N"}],
  "exits":  [{"node": "G_EXIT_W", "x": 40, "y": 260, "orient": "v", "w": 24}]
}
```

| Element | Rule |
|---|---|
| `rect` | `[x, y, width, height]` in plan units |
| `spaces[].kind` | `CLASSROOM`, `LAB`, `OFFICE`, `HALL`, `LIBRARY`, `AMENITY`, `REFUGE`, `FOYER`, `SERVICE` (hatched, non-routable), `STAIR`, `LIFT` |
| `spaces[].node` | Optional. Links the space to its navigation node (tap-to-select, highlight). Must be on the same floor |
| `spaces[].kind` `STAIR` / `LIFT` | The enclosure of a stair hall, Stair A or the lift lobby, drawn with walls like any space. The fixtures inside (treads, shaft) come from `stairs[]` and `lifts[]` |
| `spaces[].label`, `label_kn` | A space linked to a node takes the node's short form (`04` §6.11): `name` / `name_kn` before the first " - " or " – ", without a trailing parenthetical. Service spaces use the labels of §6.3 |
| `doors[]` | Opening centre `x,y` on a wall. `w` = clear width (20 u = 1.2 m; 30 u double door). `orient` `h` (on a horizontal wall) or `v`. `swing`: `in` = the leaf opens away from the corridor, into the room or stair hall; `out` = into the corridor, or outside for a door on the outline; `none` = an opening without a leaf. Stair-hall fire doors swing `in` (away from the corridor, the direction of escape); exits and the main doors swing `out` |
| `exits[]` | Final exit doors on the outline. Rendered with the exit-green marker |
| Walls | Not stored. The renderer strokes the outline (2.5 px) and every space rectangle (1.5 px) with `vector-effect: non-scaling-stroke`, then cuts door openings (`05` §8.3) |

### 6.2 Common layout (all floors)

| Zone | Rect `[x,y,w,h]` | Notes |
|---|---|---|
| West stair hall | `[40,120,70,280]` | West Staircase (fire escape), a `STAIR` space linked to the floor's west stair node. Flights (`stairs[]`) `[40,120,70,116]`. Fire doors across the corridor at x = 110 (`w` 36, `orient` v, `swing` in) |
| NW room | `[110,120,250,120]` | Door (270, 240) |
| NW service | `[360,120,60,120]` | Door (390, 240), hatched |
| Stair A | `[420,120,70,120]` | `STAIR` space and flights (`stairs[]`) on the same rect. Door (455, 240) |
| Lift lobby + shaft | `[490,120,50,120]`, shaft `[497,130,36,46]` | `LIFT` space; lobby opening (515, 240), `w` 24, `swing` none |
| Washroom | `[540,120,40,120]` | `AMENITY` space. Door (560, 240) |
| NE service | `[580,120,60,120]` | Door (610, 240), hatched |
| NE room | `[640,120,250,120]` | Door (730, 240) |
| Corridor | `[110,240,780,40]` | Centreline y = 260, dashed guide |
| SW room | `[110,280,250,120]` | Door (270, 280) |
| SW service | `[360,280,60,120]` | Door (390, 280), hatched |
| Core south | `[420,280,160,120]` | G: Entrance foyer (open to corridor between x 440–560). 1F/2F: Refuge room, door (500, 280) |
| SE service | `[580,280,60,120]` | Door (610, 280), hatched |
| SE room | `[640,280,250,120]` | Door (730, 280) |
| East stair hall | `[890,120,70,280]` | East Staircase (fire escape), a `STAIR` space. Flights `[890,120,70,116]`. Fire doors at x = 890 (`w` 36, `orient` v, `swing` in) |

### 6.3 Per-floor space assignment

| Zone | G | 1F | 2F |
|---|---|---|---|
| NW room | G01 Seminar Hall (`G_SEMINAR`) | 101 Classroom (`1F_CR_101`) | 201 AI & ML Lab (`2F_LAB_AI`) |
| NW service | Electrical Room | Electrical Room | Electrical Room |
| NE service | Server Room (Restricted) | Network Rack Room | Network Rack Room |
| NE room | G02 HoD Chamber & Dept. Office (`G_HOD`) | 102 Lab 2 (`1F_LAB_2`) | 202 Project & Research Lab (`2F_LAB_PROJ`) |
| SW room | G21 Lab 1 (`G_LAB_1`) | 121 Classroom (`1F_CR_121`) | 221 Library & Reading Room (`2F_LIBRARY`) |
| SW service | UPS & Battery Room | Store | Store |
| Core south | Entrance Foyer (`kind` FOYER): opening to corridor (500, 280) `w` 120 `swing` none; steps `[465,292,70,18]` (3 risers); ramp `[428,285,24,100]` (N, 1:12); main doors (500, 400) `w` 30 `swing` out | 122 Refuge Area R-1 (`1F_REFUGE`) | 222 Refuge Area R-2 (`2F_REFUGE`) |
| SE service | Records Store | Janitor | Janitor |
| SE room | G23 Faculty Room (`G_FACULTY`) | 123 Classroom (`1F_CR_123`) | 223 Smart Classroom (`2F_CR_223`) |
| Exits | West (40, 260), East (960, 260), Main (500, 400) | — | — |

Ground-floor corridor rect is `[40,240,920,40]` (it runs through both stair halls to the exits). The west and east exit doors are `w` 24, `orient` v, `swing` out. Service spaces are drawn and labelled but have no navigation node, so search never offers them. The entrance foyer is linked to `G_MAIN_ENT`.

Service-space labels (Kannada pending Gate A7):

| Label (EN) | Label (KN) |
|---|---|
| Electrical Room | ವಿದ್ಯುತ್ ಕೊಠಡಿ |
| Server Room (Restricted) | ಸರ್ವರ್ ಕೊಠಡಿ (ನಿರ್ಬಂಧಿತ) |
| Network Rack Room | ನೆಟ್‌ವರ್ಕ್ ರ್ಯಾಕ್ ಕೊಠಡಿ |
| UPS & Battery Room | ಯುಪಿಎಸ್ ಮತ್ತು ಬ್ಯಾಟರಿ ಕೊಠಡಿ |
| Store | ಉಗ್ರಾಣ |
| Records Store | ದಾಖಲೆಗಳ ಉಗ್ರಾಣ |
| Janitor | ಸ್ವಚ್ಛತಾ ಸಾಮಗ್ರಿ ಕೊಠಡಿ |

## 7. Integrity rules — `scripts/verify-graph.js`

Run by `npm run verify:graph` and `tests/data.test.js`. **E** = error (fails CI), **W** = warning.

| ID | Rule | Level |
|---|---|---|
| V01 | Node codes unique, match §1.2 pattern, ≤ 40 chars | E |
| V02 | Edge endpoints exist and belong to the edge's building (except `OUTDOOR`) | E |
| V03 | No self-loops. No duplicate segments in either direction | E |
| V04 | `CORRIDOR`/`DOORWAY`/`STEPS`/`RAMP` connect nodes on the same floor. `STAIRS`/`LIFT` connect floors with \|Δlevel\| = 1 | E |
| V05 | `is_accessible = 0` iff type ∈ {STAIRS, STEPS}. `rise_m ≠ 0` only for STEPS/RAMP, and RAMP gradient `|rise_m| / horizontal run ≤ 1/12` | E |
| V06 | Horizontal `distance_m` = polyline length × `m_per_unit` ± 0.15 m. STAIRS = 18.0. LIFT = 30.0 | E |
| V07 | Every polyline segment is axis-aligned (orthogonal routing) | W |
| V08 | Nodes and waypoints lie inside the floor outline | E |
| V09 | Standard profile: graph is connected | E |
| V10 | Accessible profile: all accessible nodes are mutually reachable | E |
| V11 | Standard evacuation from every node (no hazards) returns `SAFE_ROUTE` | E |
| V12 | Every floor has ≥ 1 QR anchor. Every non-ground floor has ≥ 1 refuge | E |
| V13 | Every building has ≥ 2 exits, ≥ 1 of them accessible | E |
| V14 | `is_qr_anchor = 1` only for types ENTRANCE, EXIT, LOBBY, CORRIDOR, STAIRS, LIFT, REFUGE | E |
| V15 | `is_transit` defaults hold (transit ⇔ type ∈ {LOBBY, CORRIDOR, STAIRS, LIFT, RAMP}) unless the node carries `"transit_override": {"value": 0\|1, "reason": "…"}` in the dataset (none in v1.0) | E |
| V16 | Every `edges.cctv` refers to an existing feed in the same building | E |
| V17 | `plan_json.spaces[].node` refers to a node on the same floor. Every routable room-type node has exactly one space | E |
| V18 | `room_no` unique per building | E |
| V19 | Every node has `name_kn` (non-empty) | E |
| V20 | Every alias, lower-cased and NFKC-normalised, resolves to ≤ 8 nodes. Shared category aliases such as "cse lab" are allowed, and the voice engine disambiguates by distance | W |

## 8. Canonical dataset file — `data/campus-graph.json`

```json
{
  "schema_version": "bw-dataset/1",
  "dataset_version": "1.0.0",
  "reference_model": true,
  "notes": "BIET CSE Block Reference Model v1.0 — schematic geometry pending site survey (docs/08 §7).",
  "constants": { "stair_equiv_m": 18.0, "lift_equiv_m": 30.0, "walk_speed_mps": 1.2, "accessible_speed_mps": 0.8 },
  "buildings": [
    {
      "building_id": "CSE_BLOCK",
      "name": "Department of Computer Science & Engineering Block",
      "name_kn": "ಕಂಪ್ಯೂಟರ್ ಸೈನ್ಸ್ ಮತ್ತು ಎಂಜಿನಿಯರಿಂಗ್ ವಿಭಾಗದ ಕಟ್ಟಡ",
      "short_name": "CSE Block",
      "campus": "BIET Davanagere",
      "default_floor": "G",
      "m_per_unit": 0.06,
      "viewbox": [0, 0, 1000, 520],
      "north_deg": 0,
      "assembly_point": "Assembly Point A — main drive lawn, south of CSE Block (verify on site)",
      "floors": [ { "floor_code": "G", "level_index": 0, "name": "Ground Floor", "name_kn": "ನೆಲ ಮಹಡಿ", "short_label": "G", "elevation_m": 0.0, "plan": { "schema": "bw-plan/1" } } ],
      "nodes": [ { "code": "G_MAIN_ENT", "floor": "G", "type": "ENTRANCE", "name": "Main Entrance", "name_kn": "ಮುಖ್ಯ ದ್ವಾರ", "room_no": null, "x": 500, "y": 385, "is_exit": 1, "is_accessible": 1, "is_refuge": 0, "is_qr_anchor": 1, "is_transit": 0, "aliases": ["main entrance"] } ],
      "edges": [ { "code": "E16", "from": "G_RAMP", "to": "G_LOBBY", "type": "RAMP", "distance_m": 11.1, "rise_m": 0.45, "is_accessible": 1, "waypoints": [[440, 260]], "cctv": "CAM-01" } ],
      "cctv_feeds": [ { "feed_code": "CAM-01", "floor": "G", "name": "G — Entrance Foyer & Lobby", "x": 470, "y": 330, "capacity_persons": 40 } ],
      "hazard_presets": [ { "code": "SMOKE_STAIR_A", "label": "Smoke — Main Staircase A", "label_kn": "ಹೊಗೆ — ಮುಖ್ಯ ಮೆಟ್ಟಿಲು A", "hazard_type": "SMOKE", "edges": ["E43", "E44"], "nodes": [] } ]
    }
  ]
}
```

The arrays above are abbreviated in this document. Their full contents are exactly §5.2–§5.9, §6 and §9. The API shape served to clients is defined in `04` §4.4. The server maps each preset's `label` to `label_en` there.

## 9. Hazard presets (`buildings.hazard_presets`)

Presets are one-tap bundles in the hazard drawer. Each still resolves to explicit edge and node codes.

| Preset code | Label (EN) | Label (KN) | hazard_type | Edges | Nodes |
|---|---|---|---|---|---|
| `SMOKE_STAIR_A` | Smoke — Main Staircase A | ಹೊಗೆ — ಮುಖ್ಯ ಮೆಟ್ಟಿಲು A | SMOKE | E43, E44 | — |
| `SMOKE_STAIR_W` | Smoke — West Staircase | ಹೊಗೆ — ಪಶ್ಚಿಮ ಮೆಟ್ಟಿಲು | SMOKE | E41, E42 | — |
| `SMOKE_STAIR_E` | Smoke — East Staircase | ಹೊಗೆ — ಪೂರ್ವ ಮೆಟ್ಟಿಲು | SMOKE | E45, E46 | — |
| `FIRE_G_EAST` | Fire — Ground East Corridor | ಬೆಂಕಿ — ನೆಲ ಮಹಡಿ ಪೂರ್ವ ಕಾರಿಡಾರ್ | FIRE | E04, E05 | — |
| `FIRE_G_WEST` | Fire — Ground West Corridor | ಬೆಂಕಿ — ನೆಲ ಮಹಡಿ ಪಶ್ಚಿಮ ಕಾರಿಡಾರ್ | FIRE | E02, E03 | — |
| `FIRE_1F_CENTRAL` | Fire — First Floor Central Corridor | ಬೆಂಕಿ — ಮೊದಲ ಮಹಡಿ ಕೇಂದ್ರ ಕಾರಿಡಾರ್ | FIRE | E18, E19 | — |
| `FIRE_2F_WEST` | Fire — Second Floor West Corridor | ಬೆಂಕಿ — ಎರಡನೇ ಮಹಡಿ ಪಶ್ಚಿಮ ಕಾರಿಡಾರ್ | FIRE | E30 | — |
| `BLOCK_MAIN_ENT` | Main Entrance blocked | ಮುಖ್ಯ ದ್ವಾರ ಮುಚ್ಚಿದೆ | BLOCKED | — | G_MAIN_ENT |
| `BLOCK_EXIT_W` | West Exit blocked | ಪಶ್ಚಿಮ ನಿರ್ಗಮನ ಮುಚ್ಚಿದೆ | BLOCKED | — | G_EXIT_W |
| `BLOCK_EXIT_E` | East Exit blocked | ಪೂರ್ವ ನಿರ್ಗಮನ ಮುಚ್ಚಿದೆ | BLOCKED | — | G_EXIT_E |
| `LIFT_OUT` | Lift out of service | ಲಿಫ್ಟ್ ಸೇವೆಯಲ್ಲಿಲ್ಲ | OUT_OF_SERVICE | E47, E48 | — |
| `ALL_2F_FLIGHTS` | Drill: all stairs 2F→1F blocked | ಅಭ್ಯಾಸ: 2F→1F ಎಲ್ಲಾ ಮೆಟ್ಟಿಲು ಮುಚ್ಚಿದೆ | SMOKE | E42, E44, E46 | — |

Individual edges and nodes can also be toggled directly by tapping them on the map while the drawer is in "Edit hazards" mode (`05` §7.3.4).
