# 03 — Database Schema and Navigation Graph

**Status:** v3.0 · **Date:** 2026-12-23
**Dataset:** Administrative Block, Computer Science Department — **dataset 3.0.0** (the 2.0.0 topology with **5** QR anchors, §5.7) plus the synthetic `DEMO_ACCESS_BLOCK` (§10). `2F` comes from the CAD drawing `Adm-2Flr.pdf`; `G` and `1F` are placeholder levels that hold only the stacked stair and lift cores until their CAD arrives (Gate A1)
**Depends on:** `01`, `02` · **Feeds:** `04`, `05`, `06`, `07`

> Every coordinate and area in §5–§6 was extracted programmatically from the vectors of `Adm-2Flr.pdf` (§5.0), and every route figure was produced by the routing engine over this exact dataset (2026-12-22), not calculated by hand. `07` repeats the same figures as acceptance values.

---

## 1. Conventions

### 1.1 Plan coordinate system

| Property | Value |
|---|---|
| Space | SVG user units ("plan units", `u`). Origin top-left. **+x = east, +y = south** (screen-down) |
| Plan north | Up (−y) = sheet-up of `Adm-2Flr.pdf`, `buildings.north_deg = 0`. The drawing has no north arrow, so true orientation stays open (Gate A1) |
| Scale | `buildings.m_per_unit = 0.1` → 1 u = 10 cm. One uniform transform from PDF points: `x_u = (x_pt − 75.0) × 1.604`, `y_u = (y_pt − 30.5) × 1.604` (0.1604 m per point, same in x and y, §5.0) |
| Floor canvas | `viewBox="0 0 1029 886"`: the padded drawing frame (102.9 m × 88.6 m), not the building. All three floors share one frame so vertical cores stack exactly. The building footprint inside it is the outline below |
| Building outline | Concave polygon of the outer wall faces, 436 vertices including the three curved stair landings; bounding box x 16.6 → 1014.2, y 17.3 → 871.7 = **99.8 m × 85.4 m**. The courtyard between the library, the north wing, the passage and the spine is outside the outline |
| Spine corridor | `10'0" WIDE CORRIDOR` (clear 3.06 m), centreline **y = 460.9**, from the west end wall (x 207.6) to the Drawing Hall door (x 911.0). Corr-Ad1 widens to 6.4 m in front of the lift and the Central Staircase |
| Node placement | Room-type nodes sit on their door axis, 2.0 m inside the door (mid-depth in rooms shallower than 4 m). Corridor nodes sit on the corridor centreline at each door axis or junction |
| Storey height | 3.6 m (G = 0.00, 1F = +3.60, 2F = +7.20); `G` and `1F` levels are not drawn in `Adm-2Flr.pdf` (Gate A1) |
| Precision | Coordinates rounded to 0.1 u (1 cm) |

### 1.2 Code naming

| Entity | Pattern | Examples | Uniqueness |
|---|---|---|---|
| Building | `^[A-Z][A-Z0-9_]{1,31}$` | `CSE_BLOCK`, `MECH_BLOCK` | Global |
| Floor code | `G`, `<n>F`, `B<n>` | `G`, `1F`, `2F` | Per building |
| Node | `^[A-Z0-9]+(?:_[A-Z0-9]+){1,4}$`, ≤ 40 chars | `G_ENTRANCE`, `2F_CORR_AD1_LIFT`, `2F_CLASSROOM_A241` | **Global**. New buildings prefix a tag: `ME_G_ENTRANCE` |
| Edge | `E\d{2,3}` (CSE), `<TAG>_E\d{2,3}` (others) | `E01`, `ME_E07` | Global |
| CCTV feed | `CAM-\d{2}` (CSE), `<TAG>-CAM-\d{2}` | `CAM-02` | Global |
| Room number | Exactly as printed in the CAD, with the space after the block letter removed (`A 240` → `A240`). Combined rooms keep the printed form (`A247 & A248`, 11 chars). Codes such as `Semr-Adm` are kept as printed. Rooms printed without a number have `room_no = NULL`: numbers are never invented | `A241`, `A247 & A248`, `Semr-Adm` | Per building |

Node codes may start with a digit (`1F_…`). Front-end code therefore never uses node codes as HTML `id`s. It uses `data-code="…"` attributes (`05` §8.2).

### 1.3 Distances

`edges.distance_m` is a **walk-equivalent length in metres** at the reference walking speed 1.2 m/s:

| Edge type | distance_m rule |
|---|---|
| `CORRIDOR`, `DOORWAY`, `STEPS`, `RAMP` | Polyline length `A → waypoints… → B` × `m_per_unit`, rounded to 0.1 m |
| `STAIRS` (per storey) | **18.0 m**. One 3.6 m storey = 2 flights × 12 risers ≈ 10 m along the slope at ≈ 0.7 m/s ≈ 14.3 s ≈ 17.2 m level-equivalent, rounded up |
| `LIFT` (per storey) | **30.0 m**. ≈ 18 s mean wait + ≈ 5 s door/travel ≈ 25 s × 1.2 m/s. Applied per storey, which is conservative for multi-storey trips and biases able-bodied users toward stairs |
| `OUTDOOR` | Orthogonal (x then y) distance between the two ground points × `m_per_unit`, rounded to 0.1 m. Dataset 2.0.0 uses it only on the placeholder ground level, between the stair exits and the entrance: an **estimate** until the ground-floor CAD or site survey (Gate A1). V06–V08 do not check `OUTDOOR` geometry |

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

-- ---------------------------------------------------------------------------------------------
-- schema v3 (app 3.0.0) — platform tables. Additive only: no existing table, column or row changes,
-- so app 2.0.1 runs unchanged against a v3 database. building_id and node_code are checked by the
-- server against the served graph (docs/03 §11), not by foreign keys, because a Map Studio building
-- exists only in studio_graphs until it is published.

CREATE TABLE IF NOT EXISTS staff_assignments (
  staff_id        VARCHAR(40)   NOT NULL,
  building_id     VARCHAR(32)   NOT NULL,
  node_code       VARCHAR(40)   NOT NULL,
  full_name       VARCHAR(120)  NOT NULL,
  full_name_kn    VARCHAR(160)  NULL,
  designation     VARCHAR(120)  NULL,
  department      VARCHAR(80)   NULL,
  seat_label      VARCHAR(60)   NULL,
  aliases         JSON          NOT NULL,
  is_active       TINYINT(1)    NOT NULL DEFAULT 1,
  updated_by      VARCHAR(60)   NOT NULL,
  created_at      TIMESTAMP(3)  NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at      TIMESTAMP(3)  NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (staff_id),
  KEY ix_staff_room (building_id, node_code)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS room_overrides (
  building_id     VARCHAR(32)   NOT NULL,
  node_code       VARCHAR(40)   NOT NULL,
  display_name    VARCHAR(120)  NULL,
  display_name_kn VARCHAR(200)  NULL,
  aliases         JSON          NOT NULL,
  description     VARCHAR(400)  NULL,
  description_kn  VARCHAR(600)  NULL,
  updated_by      VARCHAR(60)   NOT NULL,
  updated_at      TIMESTAMP(3)  NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (building_id, node_code)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS timetable_entries (
  entry_id        VARCHAR(40)   NOT NULL,
  building_id     VARCHAR(32)   NOT NULL,
  node_code       VARCHAR(40)   NOT NULL,
  day_of_week     TINYINT       NOT NULL,
  start_min       SMALLINT      NOT NULL,
  end_min         SMALLINT      NOT NULL,
  title           VARCHAR(120)  NOT NULL,
  title_kn        VARCHAR(160)  NULL,
  course_code     VARCHAR(24)   NULL,
  faculty         VARCHAR(120)  NULL,
  batch           VARCHAR(60)   NULL,
  is_sample       TINYINT(1)    NOT NULL DEFAULT 0,
  is_active       TINYINT(1)    NOT NULL DEFAULT 1,
  updated_by      VARCHAR(60)   NOT NULL,
  updated_at      TIMESTAMP(3)  NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (entry_id),
  KEY ix_tt_room (building_id, node_code, day_of_week),
  CONSTRAINT ck_tt_day  CHECK (day_of_week BETWEEN 1 AND 7),
  CONSTRAINT ck_tt_span CHECK (start_min >= 0 AND end_min <= 1440 AND start_min < end_min)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS announcements (
  announcement_id VARCHAR(40)   NOT NULL,
  building_id     VARCHAR(32)   NOT NULL,
  severity        ENUM('INFO','NOTICE') NOT NULL DEFAULT 'INFO',
  title_en        VARCHAR(120)  NOT NULL,
  title_kn        VARCHAR(200)  NULL,
  body_en         VARCHAR(500)  NULL,
  body_kn         VARCHAR(800)  NULL,
  starts_at       TIMESTAMP(3)  NULL,
  ends_at         TIMESTAMP(3)  NULL,
  is_active       TINYINT(1)    NOT NULL DEFAULT 1,
  updated_by      VARCHAR(60)   NOT NULL,
  created_at      TIMESTAMP(3)  NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at      TIMESTAMP(3)  NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (announcement_id),
  KEY ix_ann_building (building_id, is_active)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS safety_assets (
  asset_id        VARCHAR(40)   NOT NULL,
  building_id     VARCHAR(32)   NOT NULL,
  floor_code      VARCHAR(8)    NOT NULL,
  asset_type      ENUM('EXTINGUISHER','HOSE_REEL','FIRST_AID') NOT NULL,
  x               DECIMAL(8,2)  NOT NULL,
  y               DECIMAL(8,2)  NOT NULL,
  label_en        VARCHAR(120)  NOT NULL,
  label_kn        VARCHAR(200)  NULL,
  survey_status   ENUM('PENDING_SURVEY','VERIFIED') NOT NULL DEFAULT 'PENDING_SURVEY',
  note            VARCHAR(200)  NULL,
  is_active       TINYINT(1)    NOT NULL DEFAULT 1,
  updated_by      VARCHAR(60)   NOT NULL,
  updated_at      TIMESTAMP(3)  NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (asset_id),
  KEY ix_asset_floor (building_id, floor_code)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS kb_overrides (
  entry_id        VARCHAR(64)   NOT NULL,
  payload_json    MEDIUMTEXT    NOT NULL,
  updated_by      VARCHAR(60)   NOT NULL,
  updated_at      TIMESTAMP(3)  NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (entry_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS studio_graphs (
  building_id        VARCHAR(32)   NOT NULL,
  origin             ENUM('OVERLAY_FLOOR','CUSTOM_BUILDING') NOT NULL,
  status             ENUM('DRAFT','PUBLISHED') NOT NULL DEFAULT 'DRAFT',
  revision           INT           NOT NULL DEFAULT 1,
  base_graph_version CHAR(12)      NULL,
  payload_json       MEDIUMTEXT    NOT NULL,
  published_json     MEDIUMTEXT    NULL,
  published_revision INT           NULL,
  published_at       TIMESTAMP(3)  NULL,
  updated_by         VARCHAR(60)   NOT NULL,
  updated_at         TIMESTAMP(3)  NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (building_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS map_underlays (
  underlay_id     VARCHAR(40)   NOT NULL,
  building_id     VARCHAR(32)   NOT NULL,
  floor_code      VARCHAR(8)    NOT NULL,
  mime            ENUM('image/png','image/webp','image/jpeg','image/svg+xml') NOT NULL,
  byte_size       INT UNSIGNED  NOT NULL,
  sha256          CHAR(64)      NOT NULL,
  chunk_count     SMALLINT UNSIGNED NOT NULL,
  width_px        INT UNSIGNED  NOT NULL,
  height_px       INT UNSIGNED  NOT NULL,
  source_name     VARCHAR(160)  NULL,
  status          ENUM('UPLOADING','READY') NOT NULL DEFAULT 'UPLOADING',
  created_by      VARCHAR(60)   NOT NULL,
  created_at      TIMESTAMP(3)  NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (underlay_id),
  KEY ix_underlay_floor (building_id, floor_code)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS map_underlay_chunks (
  underlay_id     VARCHAR(40)   NOT NULL,
  chunk_index     SMALLINT UNSIGNED NOT NULL,
  data_b64        MEDIUMTEXT    NOT NULL,
  PRIMARY KEY (underlay_id, chunk_index),
  CONSTRAINT fk_chunk_underlay FOREIGN KEY (underlay_id) REFERENCES map_underlays (underlay_id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
```

The v3 tables are created by the same `CREATE TABLE IF NOT EXISTS` run as the v1 tables (`db.js` `ensureSchema`, whose `TABLES` list now names all 16 tables, so an existing v2 database gains the nine new tables on the first v3 boot). No statement alters, drops or rewrites an existing table, and none uses stored procedures, triggers, events, spatial types or JSON column defaults, so the file runs unchanged on MySQL 8.4 and TiDB v7.5+.

### 3.1 Column semantics that matter to the engine

| Column | Meaning |
|---|---|
| `nodes.is_transit` | 1 = a path may pass **through** this node (corridors, lobbies, stair landings, lift lobbies, ramps). 0 = endpoint only (rooms, exits, refuges, washrooms) |
| `nodes.is_accessible` | 0 = step-free users must not start, pass or end here (e.g., `2F_ARYABHATA_HALL`, reached only over the 3 passage steps) |
| `nodes.is_exit` | Final exit to open air (evacuation target) |
| `nodes.is_refuge` | Fire-rated area of rescue assistance (`NO_SAFE_ROUTE` target) |
| `nodes.is_qr_anchor` | A default plaque exists (§5.7). `?qr=` is accepted for these and for refuge nodes (`is_refuge = 1`), which may carry an optional SOS plaque (`04` §8.2) |
| `edges.is_accessible` | 0 for `STAIRS` and `STEPS`. 1 otherwise |
| `edges.rise_m` | Signed level change in metres from `from_node` to `to_node` **within a floor** (`STEPS`, `RAMP`). Used for "up/down" wording and riser count (`04` §6.11). 0 for every other type. Dataset 2.0.0: 0 on every edge, including both `STEPS` edges, because `Adm-2Flr.pdf` prints no levels; the router then words them without direction or count (`04` §6.11, Gate A1) |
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

### 3.3 Platform queries (`services/platform-store.js`, MySQL mode)

Every v3 statement goes through `conn.execute(sql, params)` with positional `?` placeholders. Every statement's text is fixed once at module load (`STMT`, frozen, built only from the constant specification `PLATFORM_TABLES`); no request value ever becomes part of SQL text, and every value is a bound parameter. The v1 queries above keep their named-placeholder `conn.query` form.

```sql
-- load one table at boot and on every snapshot refresh (5 min); inactive rows are filtered in memory
SELECT staff_id, building_id, node_code, full_name, … FROM staff_assignments;
-- create
INSERT INTO safety_assets (asset_id, building_id, floor_code, asset_type, x, y, label_en, label_kn, survey_status, note, is_active, updated_by)
VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?);
-- update: one fixed statement per table writes every writable column from the merged row
UPDATE safety_assets SET building_id = ?, floor_code = ?, asset_type = ?, x = ?, y = ?, label_en = ?, label_kn = ?, survey_status = ?,
  note = ?, is_active = ?, updated_by = ? WHERE asset_id = ?;
-- delete: soft for staff, timetable, announcements and safety assets; hard for overrides
UPDATE timetable_entries SET is_active = 0, updated_by = ? WHERE entry_id = ?;
DELETE FROM room_overrides WHERE building_id = ? AND node_code = ?;
-- seed rows (§11.3): insert once by fixed id; a soft-deleted seed row is never re-inserted
INSERT IGNORE INTO safety_assets (asset_id, …) VALUES (?, …);
-- underlay chunks
INSERT INTO map_underlay_chunks (underlay_id, chunk_index, data_b64) VALUES (?, ?, ?)
  ON DUPLICATE KEY UPDATE data_b64 = ?;                                  -- the value is bound twice; no VALUES()
SELECT chunk_index, data_b64 FROM map_underlay_chunks WHERE underlay_id = ? ORDER BY chunk_index;
```

## 4. Seeding strategy

- **Source of truth:** `data/campus-graph.json` (§8).
- **`seed.sql` is generated** by `npm run build:seed` (`node scripts/build-seed.js --write`, which writes UTF-8 with LF line endings whatever the shell). `npm run verify:data` (`node scripts/build-seed.js --check`) exits non-zero if the committed `seed.sql` differs from a fresh generation. It compares after normalising line endings to LF, so a Windows checkout does not report false drift (CI gate, FR-D-02).
- **Idempotent and topology-safe.** Per building, in one transaction: `DELETE FROM edges`, `nodes`, `cctv_feeds`, `floors` for that `building_id` (child-first), then `INSERT … ON DUPLICATE KEY UPDATE` for the `buildings` row, then insert floors, feeds, nodes and edges. `rescue_alerts` and `hazard_events` are **never** touched by seeding.
- **No hard-coded surrogate IDs.** Foreign keys resolve through codes, so seeds for different buildings never collide:

```sql
INSERT INTO nodes (code, building_id, floor_id, type, name, name_kn, room_no, x, y,
                   is_exit, is_accessible, is_refuge, is_qr_anchor, is_transit, aliases)
SELECT 'G_ENTRANCE', 'CSE_BLOCK', f.floor_id, 'ENTRANCE', 'Ground Entrance – Lift Lobby', 'ನೆಲ ಮಹಡಿ ಪ್ರವೇಶ – ಲಿಫ್ಟ್ ಲಾಬಿ', NULL, 452.1, 432.3,
       1, 1, 0, 1, 1, '["entrance","main entrance","ground entrance","lift lobby ground","ಪ್ರವೇಶ"]'
FROM floors f WHERE f.building_id = 'CSE_BLOCK' AND f.floor_code = 'G';

INSERT INTO edges (code, building_id, from_node_id, to_node_id, type, distance_m, rise_m, is_accessible, waypoints, cctv_feed_id)
SELECT 'E28', 'CSE_BLOCK', a.node_id, b.node_id, 'STEPS', 6.70, 0.00, 0, '[]',
       (SELECT feed_id FROM cctv_feeds WHERE feed_code = 'CAM-03')
FROM nodes a JOIN nodes b ON a.code = '2F_CORR_AD1_PASS' AND b.code = '2F_PASSAGE_N_S';
```

- **Auto-seed at boot** (`DB_AUTO_SEED=true`, default): `db.js` runs the same logic in code for each building of the dataset when `nodes` has no rows for it, or when the topology stored in the database has a different `graph_version` from the dataset (`02` §11). A fresh TiDB instance therefore works on first deploy, and a dataset change reaches the database with the next deploy, without manual SQL (`08` §3.5).
- **Reseed details.** The transaction first locks the building row (`SELECT … FOR UPDATE`), so instances that boot together reseed one after another, and the second finds nothing to do. The `buildings` upsert sets `state_version = state_version + 1`, so polling clients notice the change. When `db.js` reseeds, it carries each feed's live values (`people_count`, `crowd_density`, `source`) over by `feed_code`. Active hazards are kept; one whose element code no longer exists has no effect on routing and stays listed until it is cleared.

- **Platform rows are never touched by the dataset seed.** `ensureSeed` deletes and reinserts only `floors`, `cctv_feeds`, `nodes` and `edges` of a dataset building. Staff, room overrides, timetables, announcements, safety assets, KB overrides, Studio graphs and underlays live in the v3 tables (§3), keyed by node **code**, so a reseed, a restart or a new `graph_version` leaves them in place. A row whose `node_code` no longer exists in the served graph is kept in the table and reported by the admin page as "orphaned" (it is not served to the navigator).
- **Published Studio graphs are merged at read time** (§11.2): the seed never writes them into `nodes`/`edges`, and a reseed can never overwrite them.

## 5. Navigation graph manifest — Administrative Block, Computer Science Department (Adm-2Flr.pdf, dataset 3.0.0)

### 5.0 Source drawing and extraction

`Adm-2Flr.pdf` is a single-page vector export of the second-floor CAD plan (792 × 612 pt). It has **no text layer** (`pdftotext` returns nothing; PyMuPDF finds 0 words): every label is a filled vector glyph. The dataset was built without eyeballing:

| Step | Method | Result |
|---|---|---|
| Vectors | PyMuPDF `get_drawings()` | 3 105 black strokes, 1 108 black glyph fills, 679 red strokes + 212 red fills (structural columns), 14 Bézier curves (three curved stair landings) |
| Labels | Glyph fills redrawn alone at 600 DPI, clustered, OCR'd with Tesseract 5.3.4 (rotated for vertical text); every room label then checked at 600 DPI, the doubtful ones at 2400 DPI | 204 label blocks; inventory in §6.3 |
| Walls | Parallel black lines paired at the wall-thickness classes found in the drawing (1.44 pt = 0.23 m brick, 1.32, 0.96, 0.72, 0.48 pt partitions), merged with the columns and the curved landing walls, junction notches closed (1.5 pt) | Wall mass stored as `plan.walls_d` (§6.1) |
| Rooms and doors | Rays cast from each label to the wall faces; openings found by walking each room side at 0.12 pt steps | Room rectangles/polygons and 37 door openings with CAD widths |
| Windows | Glazing lines lying strictly inside the wall mass, merged per wall run | 129 window runs |
| Scale | One uniform factor for x and y, fitted to the two `10'0"` clear widths and five printed room areas (median of the seven implied factors) | **0.1604 m per PDF point** |

**Scale proof** (0.1604 m/pt; computed from the CAD faces, compared with the printed values):

| Reference | Printed | Computed | Error |
|---|---|---|---|
| `10'0" WIDE CORRIDOR`, clear (y 308.28 → 327.36 pt) | 3.048 m | 3.060 m | +0.41 % |
| `10'0" WIDE PASSAGE`, clear (x 398.52 → 417.48 pt) | 3.048 m | 3.041 m | −0.22 % |
| Central Library Books Section | 608.02 m² | 608.35 m² | +0.05 % |
| Class Room A245 | 155.16 m² | 155.11 m² | −0.03 % |
| CLASS ROOM A241 | 123.68 m² | 123.68 m² | 0.00 % |
| Class Room A247 & A248 | 118.78 m² | 118.97 m² | +0.16 % |
| ARYABHATA SEMINAR HALL | 191.07 m² | 186.54 m² | −2.37 % (the printed figure exceeds its drawn wall faces; kept as printed) |

The library's CAD area includes the UPS bay, which has no wall on its library side in the drawing, and excludes the stair bay (variants: excluding the UPS bay 587.50 m², including the stair bay 620.35 m²).

**600 DPI findings** (each confirmed on the vectors as well):

| Question | Finding | Modelled as |
|---|---|---|
| `Class Room A243` area | Printed **74.65 m²** (not 74.05); CAD 74.23 m² | `area_m2 "74.65"` |
| The five `Staff` cubicles south of Corr-Ad1 | Printed 10.24 · 14.35 · 10.24 · 14.35 · 10.24 m² (west → east); CAD 9.70 · 14.34 · 11.43 · 14.34 · 10.20 m². Pitch ≈ 3.2 m; cubicles 2 and 4 are pentagons with a diagonal outer wall; one 1.06 m opening each in a 0.48 pt partition along Corr-Ad1 | 5 `OFFICE` nodes, `room_no NULL` |
| Nook above the spine `Ladies Toilet` | Two orphan annotations, "A242 9.51m²" and "Ladies Toilet A241 9.51m²", sit in the open area between the library and Staff A240 with **no enclosing walls**; they clash with Store A 242 and CLASS ROOM A241 | Not a space (stale drafting annotation) |
| Hatched strip across the corridor east of the H.O.D suite | **5 parallel lines** spanning the full 3.06 m corridor (x 500.64 → 508.20 pt) at 0.29–0.31 m spacing — the same 1.92 pt pitch as every stair tread in the drawing. No RAMP text, no arrow, no gate symbol, no joint line | `STEPS` edge, not accessible; direction and height unknown (Gate A1) |
| Passage `Corr-EXT.` south end | 4 lines at the same tread pitch across the full passage width (y 282.12 → 287.88 pt) | `STEPS` edge, not accessible (Gate A1) |
| Far-west staircase at the library | Enclosed on north, west (two W windows) and south; both flights run east–west with the landing on the west; **it opens east straight into the library**. The library has no other opening on 2F | Library reached only by its own staircase (`2F_STAIRS_LIB`) |
| North-west wing (Corr-EXT.2, IGNOU, north toilets; not the Aryabhata hall) | Its walls are continuous towards the library, the Aryabhata hall and the courtyard; its only opening on 2F is the North Staircase | Reached on 2F only by the North Staircase. The Aryabhata Seminar Hall is a separate block: the 10'0" passage Corr-EXT. links it to the central spine, with 3 treads that block wheelchair access |
| Seminar hall code | Printed **`Semr-Adm`** (2400 DPI), not `Sem-Adm` | `room_no "Semr-Adm"`; `sem-adm` kept as a search alias |
| Other labels | `ELECTRICAL ROOM` (not "Electric"); east toilets `G.TOILET` and `L.TOILET` (overlapping text); `staircase A2d 18.98m²` rotated in the south-west landing; a mirrored duplicate "W2" on the library west wall | As printed |
| Unlabelled duct | A 0.58 m strip with rungs at 0.52 m beside the north Ladies Toilet | Drawn as linework; not a space |


### 5.1 Summary

| Metric | Value |
|---|---|
| Source drawing | `Adm-2Flr.pdf` — "Computer Science Department, Second Floor", Administrative Block, BIET Davanagere. One page, 792 × 612 pt, no text layer (labels are vector glyphs, read by OCR and confirmed at 600/2400 DPI, §5.0) |
| Floors | 3: `G` (level 0, **placeholder**), `1F` (level 1, **placeholder**), `2F` (level 2, full CAD) |
| Nodes | **83** (G = 7, 1F = 6, 2F = 70) |
| Physical segments (rows in `edges`) | **86** → **172 directed arcs** in the router |
| Segment types | CORRIDOR 37 · DOORWAY 31 · STEPS 2 · STAIRS 10 · LIFT 2 · OUTDOOR 4 |
| Node types | CORRIDOR 33 · OFFICE 14 · STAIRS 10 · CLASSROOM 7 · AMENITY 6 · EXIT 5 · LIFT 3 · HALL 2 · REFUGE 1 · LIBRARY 1 · ENTRANCE 1 |
| QR anchors | **5** (G = 1: `G_ENTRANCE`; 2F = 4; 1F = 0, a placeholder level — §5.7). Dataset 2.0.0 had 33 |
| Exits | 6: `G_ENTRANCE` (accessible) and one discharge per staircase: `G_EXIT_STAIRS_LIB`, `G_EXIT_STAIRS_N`, `G_EXIT_STAIRS_C`, `G_EXIT_STAIRS_A2D`, `G_EXIT_STAIRS_E` (not flagged accessible: ground conditions unknown) |
| Refuges | 1: `2F_WAIT_POINT` — Designated Wait Point in Corr-Ad1 beside the Central Staircase, **pending safety officer sign-off (Gate A4)** |
| Vertical cores | 5 staircases (Library, North, Central, A2d south-west, East) + 1 lift, stacked 1-to-1 on `1F` and `G` |
| Step-free zone (accessible profile) | Lift core, Corr-Ad1/Ad2/Ad3/Ad4/Ad5, SW passage, east H.O.D suite and the rooms on them. **Not step-free on 2F:** Passage Corr-EXT. + Aryabhata Seminar Hall (3 steps), east wing (4 steps), north wing and library (staircase only) |
| Accessible nodes | 50, mutually reachable (V10) |
| Total horizontal walkable length | 313.5 m (2F CORRIDOR + DOORWAY + STEPS polylines) |

### 5.2 Floors

| floor_code | level_index | name | elevation_m | `plan.is_placeholder` | Content |
|---|---|---|---|---|---|
| `G` | 0 | Ground Floor | 0.00 | true | Ground Entrance (lift lobby) + one exit at the foot of each staircase. Zero rooms. Outdoor links between exits and the entrance (estimated, Gate A1) |
| `1F` | 1 | First Floor | 3.60 | true | Stair landings and lift stop stacked on the 2F cores, plus one assumed core lobby between the lift and the Central Staircase. Zero rooms |
| `2F` | 2 | Second Floor | 7.20 | false | Full plan from Adm-2Flr.pdf: every room, corridor, door, window, column and staircase |

### 5.3 Node manifest (83 nodes)

Coordinates are plan units (§1.1). `Acc` = `is_accessible`, `QR` = `is_qr_anchor`. Room-type nodes sit on their door axis, 2.0 m inside the door (mid-depth in rooms shallower than 4 m). Corridor nodes sit on the corridor centreline at each door axis or junction.

| # | Code | Floor | Type | Name (EN) | Name (KN) | Room | x | y | Exit | Acc | Refuge | QR | Transit |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| 1 | `2F_CORR_AD2_W` | 2F | CORRIDOR | Corridor Corr-Ad2 – west end | ಕಾರಿಡಾರ್ Corr-Ad2 – ಪಶ್ಚಿಮ ತುದಿ | – | 216.3 | 460.9 | – | ✔ | – | – | ✔ |
| 2 | `2F_CORR_AD4_JN` | 2F | CORRIDOR | Corridor Corr-Ad2 – Corr-Ad4 junction | ಕಾರಿಡಾರ್ Corr-Ad2 – Corr-Ad4 ಸಂಧಿ | – | 239.2 | 460.9 | – | ✔ | – | – | ✔ |
| 3 | `2F_CORR_AD2_A246` | 2F | CORRIDOR | Corridor Corr-Ad2 – by Staff A246 | ಕಾರಿಡಾರ್ Corr-Ad2 – A246 ಬಳಿ | – | 262 | 460.9 | – | ✔ | – | – | ✔ |
| 4 | `2F_CORR_AD2_A240` | 2F | CORRIDOR | Corridor Corr-Ad2 – by Staff A240 | ಕಾರಿಡಾರ್ Corr-Ad2 – A240 ಬಳಿ | – | 294.8 | 460.9 | – | ✔ | – | – | ✔ |
| 5 | `2F_CORR_AD3_JN` | 2F | CORRIDOR | Corridor Corr-Ad2 – Corr-Ad3 junction | ಕಾರಿಡಾರ್ Corr-Ad2 – Corr-Ad3 ಸಂಧಿ | – | 370.2 | 460.9 | – | ✔ | – | – | ✔ |
| 6 | `2F_CORR_AD2_A247` | 2F | CORRIDOR | Corridor Corr-Ad2 – by Class Room A247 & A248 | ಕಾರಿಡಾರ್ Corr-Ad2 – A247 ಬಳಿ | – | 386.6 | 460.9 | – | ✔ | – | – | ✔ |
| 7 | `2F_CORR_AD3` | 2F | CORRIDOR | Corridor Corr-Ad3 | ಕಾರಿಡಾರ್ Corr-Ad3 | – | 370.2 | 438 | – | ✔ | – | – | ✔ |
| 8 | `2F_CORR_AD1_LIFT` | 2F | CORRIDOR | Corridor Corr-Ad1 – Lift lobby | ಕಾರಿಡಾರ್ Corr-Ad1 – ಲಿಫ್ಟ್ ಲಾಬಿ | – | 435.8 | 460.9 | – | ✔ | – | ✔ | ✔ |
| 9 | `2F_CORR_AD1_C1` | 2F | CORRIDOR | Corridor Corr-Ad1 – by Staff cubicle 1 | ಕಾರಿಡಾರ್ Corr-Ad1 – ಸಿಬ್ಬಂದಿ ಕ್ಯೂಬಿಕಲ್ 1 ಬಳಿ | – | 445.7 | 460.9 | – | ✔ | – | – | ✔ |
| 10 | `2F_CORR_AD1_C2` | 2F | CORRIDOR | Corridor Corr-Ad1 – by Staff cubicle 2 | ಕಾರಿಡಾರ್ Corr-Ad1 – ಸಿಬ್ಬಂದಿ ಕ್ಯೂಬಿಕಲ್ 2 ಬಳಿ | – | 457 | 460.9 | – | ✔ | – | – | ✔ |
| 11 | `2F_CORR_AD1_STAIR` | 2F | CORRIDOR | Corridor Corr-Ad1 – Central Staircase | ಕಾರಿಡಾರ್ Corr-Ad1 – ಕೇಂದ್ರ ಮೆಟ್ಟಿಲು | – | 468.5 | 460.9 | – | ✔ | – | – | ✔ |
| 12 | `2F_CORR_AD1_WAIT` | 2F | CORRIDOR | Corridor Corr-Ad1 – by the Wait Point | ಕಾರಿಡಾರ್ Corr-Ad1 – ಕಾಯುವ ಸ್ಥಳದ ಬಳಿ | – | 501.7 | 460.9 | – | ✔ | – | – | ✔ |
| 13 | `2F_CORR_AD1_C3` | 2F | CORRIDOR | Corridor Corr-Ad1 – by Staff cubicle 3 | ಕಾರಿಡಾರ್ Corr-Ad1 – ಸಿಬ್ಬಂದಿ ಕ್ಯೂಬಿಕಲ್ 3 ಬಳಿ | – | 511.2 | 460.9 | – | ✔ | – | – | ✔ |
| 14 | `2F_CORR_AD1_C4` | 2F | CORRIDOR | Corridor Corr-Ad1 – by Staff cubicle 4 | ಕಾರಿಡಾರ್ Corr-Ad1 – ಸಿಬ್ಬಂದಿ ಕ್ಯೂಬಿಕಲ್ 4 ಬಳಿ | – | 522.7 | 460.9 | – | ✔ | – | – | ✔ |
| 15 | `2F_CORR_AD1_PASS` | 2F | CORRIDOR | Corridor Corr-Ad1 – Passage steps | ಕಾರಿಡಾರ್ Corr-Ad1 – ಪ್ಯಾಸೇಜ್ ಮೆಟ್ಟಿಲುಗಳು | – | 534.1 | 460.9 | – | ✔ | – | ✔ | ✔ |
| 16 | `2F_CORR_AD1_C5` | 2F | CORRIDOR | Corridor Corr-Ad1 – by Staff cubicle 5 | ಕಾರಿಡಾರ್ Corr-Ad1 – ಸಿಬ್ಬಂದಿ ಕ್ಯೂಬಿಕಲ್ 5 ಬಳಿ | – | 555.4 | 460.9 | – | ✔ | – | – | ✔ |
| 17 | `2F_CORR_HOD_E` | 2F | CORRIDOR | Corridor – by the east H.O.D suite | ಕಾರಿಡಾರ್ – ಪೂರ್ವ ವಿಭಾಗ ಮುಖ್ಯಸ್ಥರ ಕೊಠಡಿಗಳ ಬಳಿ | – | 632.4 | 460.9 | – | ✔ | – | – | ✔ |
| 18 | `2F_HOD_E_PASS` | 2F | CORRIDOR | Passage – east H.O.D suite | ಪ್ಯಾಸೇಜ್ – ಪೂರ್ವ ವಿಭಾಗ ಮುಖ್ಯಸ್ಥರ ಕೊಠಡಿಗಳು | – | 632.4 | 438 | – | ✔ | – | – | ✔ |
| 19 | `2F_CORR_AD4_A241` | 2F | CORRIDOR | Corridor Corr-Ad4 – by Class Room A241 | ಕಾರಿಡಾರ್ Corr-Ad4 – A241 ಬಳಿ | – | 239.2 | 526.1 | – | ✔ | – | – | ✔ |
| 20 | `2F_CORR_AD5_E` | 2F | CORRIDOR | Corridor Corr-Ad5 – east | ಕಾರಿಡಾರ್ Corr-Ad5 – ಪೂರ್ವ | – | 239.2 | 608.3 | – | ✔ | – | ✔ | ✔ |
| 21 | `2F_CORR_AD5_W` | 2F | CORRIDOR | Corridor Corr-Ad5 – west | ಕಾರಿಡಾರ್ Corr-Ad5 – ಪಶ್ಚಿಮ | – | 180.1 | 608.3 | – | ✔ | – | – | ✔ |
| 22 | `2F_PASSAGE_SW_N` | 2F | CORRIDOR | Passage – north end (Store A242, A243) | ಪ್ಯಾಸೇಜ್ – ಉತ್ತರ ತುದಿ | – | 180.1 | 657.5 | – | ✔ | – | – | ✔ |
| 23 | `2F_PASSAGE_SW_S` | 2F | CORRIDOR | Passage – south end (A244) | ಪ್ಯಾಸೇಜ್ – ದಕ್ಷಿಣ ತುದಿ | – | 180.1 | 761.1 | – | ✔ | – | – | ✔ |
| 24 | `2F_PASSAGE_N_S` | 2F | CORRIDOR | 10'0" Wide Passage Corr-EXT. – south | ಪ್ಯಾಸೇಜ್ Corr-EXT. – ದಕ್ಷಿಣ | – | 534.1 | 393.8 | – | – | – | – | ✔ |
| 25 | `2F_PASSAGE_N_N` | 2F | CORRIDOR | 10'0" Wide Passage Corr-EXT. – Aryabhata foyer | ಪ್ಯಾಸೇಜ್ Corr-EXT. – ಆರ್ಯಭಟ ಮುಂಭಾಗ | – | 534.1 | 227 | – | – | – | – | ✔ |
| 26 | `2F_CORR_E_STAFF` | 2F | CORRIDOR | East Corridor – by Staff room | ಪೂರ್ವ ಕಾರಿಡಾರ್ – ಸಿಬ್ಬಂದಿ ಕೊಠಡಿ ಬಳಿ | – | 720.1 | 460.9 | – | – | – | – | ✔ |
| 27 | `2F_CORR_E_CR` | 2F | CORRIDOR | East Corridor – by Class Room | ಪೂರ್ವ ಕಾರಿಡಾರ್ – ತರಗತಿ ಕೊಠಡಿ ಬಳಿ | – | 763.5 | 460.9 | – | – | – | – | ✔ |
| 28 | `2F_CORR_E_WC` | 2F | CORRIDOR | East Corridor – toilets | ಪೂರ್ವ ಕಾರಿಡಾರ್ – ಶೌಚಾಲಯಗಳು | – | 796.3 | 460.9 | – | – | – | – | ✔ |
| 29 | `2F_CORR_E_STAIR` | 2F | CORRIDOR | East Corridor – East Staircase | ಪೂರ್ವ ಕಾರಿಡಾರ್ – ಪೂರ್ವ ಮೆಟ್ಟಿಲು | – | 861.7 | 460.9 | – | – | – | ✔ | ✔ |
| 30 | `2F_CORR_E_END` | 2F | CORRIDOR | East Corridor – Drawing Hall | ಪೂರ್ವ ಕಾರಿಡಾರ್ – ಡ್ರಾಯಿಂಗ್ ಹಾಲ್ | – | 894.6 | 460.9 | – | – | – | – | ✔ |
| 31 | `2F_CORR_EXT2_W` | 2F | CORRIDOR | Corridor Corr-EXT.2 – west (IGNOU) | ಕಾರಿಡಾರ್ Corr-EXT.2 – ಪಶ್ಚಿಮ | – | 370.2 | 198.6 | – | – | – | – | ✔ |
| 32 | `2F_CORR_EXT2_STAIR` | 2F | CORRIDOR | Corridor Corr-EXT.2 – North Staircase | ಕಾರಿಡಾರ್ Corr-EXT.2 – ಉತ್ತರ ಮೆಟ್ಟಿಲು | – | 403 | 198.6 | – | – | – | – | ✔ |
| 33 | `2F_CORR_EXT2_E` | 2F | CORRIDOR | Corridor Corr-EXT.2 – east | ಕಾರಿಡಾರ್ Corr-EXT.2 – ಪೂರ್ವ | – | 468.5 | 198.6 | – | – | – | – | ✔ |
| 34 | `2F_LIFT` | 2F | LIFT | Lift | ಲಿಫ್ಟ್ | – | 435.8 | 398.3 | – | ✔ | – | – | ✔ |
| 35 | `2F_STAIRS_C` | 2F | STAIRS | Central Staircase (by the Lift) | ಕೇಂದ್ರ ಮೆಟ್ಟಿಲು (ಲಿಫ್ಟ್ ಪಕ್ಕ) | – | 468.5 | 394.9 | – | ✔ | – | – | ✔ |
| 36 | `2F_STAIRS_A2D` | 2F | STAIRS | Staircase A2d (south-west) | ಮೆಟ್ಟಿಲು A2d (ನೈಋತ್ಯ) | – | 108.8 | 608.3 | – | ✔ | – | – | ✔ |
| 37 | `2F_STAIRS_E` | 2F | STAIRS | East Staircase | ಪೂರ್ವ ಮೆಟ್ಟಿಲು | – | 861.7 | 411.7 | – | – | – | – | ✔ |
| 38 | `2F_STAIRS_N` | 2F | STAIRS | North Staircase | ಉತ್ತರ ಮೆಟ್ಟಿಲು | – | 403 | 235.3 | – | – | – | – | ✔ |
| 39 | `2F_STAIRS_LIB` | 2F | STAIRS | Library Staircase (far west) | ಗ್ರಂಥಾಲಯ ಮೆಟ್ಟಿಲು (ಪಶ್ಚಿಮ) | – | 49.8 | 198.6 | – | – | – | – | ✔ |
| 40 | `2F_WAIT_POINT` | 2F | REFUGE | Designated Wait Point – Corr-Ad1 (pending Gate A4 sign-off) | ನಿಗದಿತ ಕಾಯುವ ಸ್ಥಳ – Corr-Ad1 (ಗೇಟ್ A4 ಅನುಮೋದನೆ ಬಾಕಿ) | – | 501.7 | 427.1 | – | ✔ | ✔ | – | – |
| 41 | `2F_CENTRAL_LIBRARY` | 2F | LIBRARY | Central Library Books Section | ಕೇಂದ್ರ ಗ್ರಂಥಾಲಯ – ಪುಸ್ತಕ ವಿಭಾಗ | – | 85 | 198.6 | – | – | – | – | – |
| 42 | `2F_IGNOU` | 2F | OFFICE | IGNOU | ಇಗ್ನೋ (IGNOU) | – | 347.4 | 161.1 | – | – | – | – | – |
| 43 | `2F_WC_N_GENTS` | 2F | AMENITY | Gents Toilet – North wing | ಪುರುಷರ ಶೌಚಾಲಯ – ಉತ್ತರ ವಿಭಾಗ | – | 407.6 | 140.3 | – | – | – | – | – |
| 44 | `2F_WC_N_LADIES` | 2F | AMENITY | Ladies Toilet – North wing | ಮಹಿಳೆಯರ ಶೌಚಾಲಯ – ಉತ್ತರ ವಿಭಾಗ | – | 430.3 | 140.3 | – | – | – | – | – |
| 45 | `2F_ARYABHATA_HALL` | 2F | HALL | Aryabhata Seminar Hall | ಆರ್ಯಭಟ ಸೆಮಿನಾರ್ ಸಭಾಂಗಣ | Semr-Adm | 534.1 | 193.8 | – | – | – | – | – |
| 46 | `2F_WC_LADIES` | 2F | AMENITY | Ladies Toilet – Corr-Ad2 | ಮಹಿಳೆಯರ ಶೌಚಾಲಯ – Corr-Ad2 | – | 216.3 | 428 | – | ✔ | – | – | – |
| 47 | `2F_WC_GENTS` | 2F | AMENITY | Gents Toilet – Corr-Ad2 | ಪುರುಷರ ಶೌಚಾಲಯ – Corr-Ad2 | – | 239.2 | 437.9 | – | ✔ | – | – | – |
| 48 | `2F_STAFF_A240` | 2F | OFFICE | Staff A240 | ಸಿಬ್ಬಂದಿ ಕೊಠಡಿ A240 | A240 | 294.8 | 423.2 | – | ✔ | – | – | – |
| 49 | `2F_HOD_A239` | 2F | OFFICE | H.O.D A239 | ವಿಭಾಗ ಮುಖ್ಯಸ್ಥರ ಕೊಠಡಿ A239 | A239 | 332.6 | 438 | – | ✔ | – | – | – |
| 50 | `2F_STAFF_A238` | 2F | OFFICE | Staff A238 | ಸಿಬ್ಬಂದಿ ಕೊಠಡಿ A238 | A238 | 407.7 | 438 | – | ✔ | – | – | – |
| 51 | `2F_HOD_E_WEST` | 2F | OFFICE | H.O.D – east suite, west room | ವಿಭಾಗ ಮುಖ್ಯಸ್ಥರ ಕೊಠಡಿ – ಪೂರ್ವ, ಪಶ್ಚಿಮ ಕೊಠಡಿ | – | 594.8 | 438 | – | ✔ | – | – | – |
| 52 | `2F_HOD_E_EAST` | 2F | OFFICE | H.O.D – east suite, east room | ವಿಭಾಗ ಮುಖ್ಯಸ್ಥರ ಕೊಠಡಿ – ಪೂರ್ವ, ಪೂರ್ವ ಕೊಠಡಿ | – | 670 | 438 | – | ✔ | – | – | – |
| 53 | `2F_CLASSROOM_E_NORTH` | 2F | CLASSROOM | Class Room – East wing | ತರಗತಿ ಕೊಠಡಿ – ಪೂರ್ವ ವಿಭಾಗ | – | 763.5 | 423.2 | – | – | – | – | – |
| 54 | `2F_DRAWING_HALL` | 2F | HALL | Drawing Hall | ಡ್ರಾಯಿಂಗ್ ಹಾಲ್ | – | 931 | 460.9 | – | – | – | – | – |
| 55 | `2F_CLASSROOM_A241` | 2F | CLASSROOM | Class Room A241 | ತರಗತಿ ಕೊಠಡಿ A241 | A241 | 202.7 | 526.1 | – | ✔ | – | – | – |
| 56 | `2F_STAFF_A246` | 2F | OFFICE | Staff A246 | ಸಿಬ್ಬಂದಿ ಕೊಠಡಿ A246 | A246 | 262 | 498.3 | – | ✔ | – | – | – |
| 57 | `2F_CLASSROOM_A247_A248` | 2F | CLASSROOM | Class Room A247 & A248 | ತರಗತಿ ಕೊಠಡಿ A247 ಮತ್ತು A248 | A247 & A248 | 386.6 | 498.3 | – | ✔ | – | – | – |
| 58 | `2F_STAFF_CUBICLE_1` | 2F | OFFICE | Staff cubicle 1 | ಸಿಬ್ಬಂದಿ ಕ್ಯೂಬಿಕಲ್ 1 | – | 445.7 | 492.9 | – | ✔ | – | – | – |
| 59 | `2F_STAFF_CUBICLE_2` | 2F | OFFICE | Staff cubicle 2 | ಸಿಬ್ಬಂದಿ ಕ್ಯೂಬಿಕಲ್ 2 | – | 457 | 492.9 | – | ✔ | – | – | – |
| 60 | `2F_STAFF_CUBICLE_3` | 2F | OFFICE | Staff cubicle 3 | ಸಿಬ್ಬಂದಿ ಕ್ಯೂಬಿಕಲ್ 3 | – | 511.2 | 492.9 | – | ✔ | – | – | – |
| 61 | `2F_STAFF_CUBICLE_4` | 2F | OFFICE | Staff cubicle 4 | ಸಿಬ್ಬಂದಿ ಕ್ಯೂಬಿಕಲ್ 4 | – | 522.7 | 492.9 | – | ✔ | – | – | – |
| 62 | `2F_STAFF_CUBICLE_5` | 2F | OFFICE | Staff cubicle 5 | ಸಿಬ್ಬಂದಿ ಕ್ಯೂಬಿಕಲ್ 5 | – | 555.4 | 492.9 | – | ✔ | – | – | – |
| 63 | `2F_CLASSROOM_S_HOD` | 2F | CLASSROOM | Class Room – opposite H.O.D suite | ತರಗತಿ ಕೊಠಡಿ – ವಿಭಾಗ ಮುಖ್ಯಸ್ಥರ ಕೊಠಡಿ ಎದುರು | – | 632.4 | 498.3 | – | ✔ | – | – | – |
| 64 | `2F_STAFF_EAST` | 2F | OFFICE | Staff – East wing | ಸಿಬ್ಬಂದಿ ಕೊಠಡಿ – ಪೂರ್ವ ವಿಭಾಗ | – | 720.1 | 498.3 | – | – | – | – | – |
| 65 | `2F_WC_E_GENTS` | 2F | AMENITY | Gents Toilet (G.TOILET) – East wing | ಪುರುಷರ ಶೌಚಾಲಯ – ಪೂರ್ವ ವಿಭಾಗ | – | 829 | 518.8 | – | – | – | – | – |
| 66 | `2F_WC_E_LADIES` | 2F | AMENITY | Ladies Toilet (L.TOILET) – East wing | ಮಹಿಳೆಯರ ಶೌಚಾಲಯ – ಪೂರ್ವ ವಿಭಾಗ | – | 861.7 | 518.8 | – | – | – | – | – |
| 67 | `2F_STORE_A242` | 2F | OFFICE | Store A242 | ಉಗ್ರಾಣ A242 | A242 | 119.7 | 647.2 | – | ✔ | – | – | – |
| 68 | `2F_CLASSROOM_A243` | 2F | CLASSROOM | Class Room A243 | ತರಗತಿ ಕೊಠಡಿ A243 | A243 | 165.2 | 695 | – | ✔ | – | – | – |
| 69 | `2F_CLASSROOM_A245` | 2F | CLASSROOM | Class Room A245 | ತರಗತಿ ಕೊಠಡಿ A245 | A245 | 239.2 | 662.3 | – | ✔ | – | – | – |
| 70 | `2F_CLASSROOM_A244` | 2F | CLASSROOM | Class Room A244 | ತರಗತಿ ಕೊಠಡಿ A244 | A244 | 180.1 | 793.3 | – | ✔ | – | – | – |
| 71 | `1F_STAIRS_LIB` | 1F | STAIRS | Library Staircase – First Floor landing | ಗ್ರಂಥಾಲಯ ಮೆಟ್ಟಿಲು – ಮೊದಲ ಮಹಡಿ ತಂಗುದಾಣ | – | 49.8 | 198.6 | – | – | – | – | ✔ |
| 72 | `1F_STAIRS_N` | 1F | STAIRS | North Staircase – First Floor landing | ಉತ್ತರ ಮೆಟ್ಟಿಲು – ಮೊದಲ ಮಹಡಿ ತಂಗುದಾಣ | – | 403 | 235.3 | – | – | – | – | ✔ |
| 73 | `1F_STAIRS_C` | 1F | STAIRS | Central Staircase – First Floor landing | ಕೇಂದ್ರ ಮೆಟ್ಟಿಲು – ಮೊದಲ ಮಹಡಿ ತಂಗುದಾಣ | – | 468.5 | 394.9 | – | – | – | – | ✔ |
| 74 | `1F_STAIRS_A2D` | 1F | STAIRS | Staircase A2d – First Floor landing | ಮೆಟ್ಟಿಲು A2d – ಮೊದಲ ಮಹಡಿ ತಂಗುದಾಣ | – | 108.8 | 608.3 | – | – | – | – | ✔ |
| 75 | `1F_STAIRS_E` | 1F | STAIRS | East Staircase – First Floor landing | ಪೂರ್ವ ಮೆಟ್ಟಿಲು – ಮೊದಲ ಮಹಡಿ ತಂಗುದಾಣ | – | 861.7 | 411.7 | – | – | – | – | ✔ |
| 76 | `1F_LIFT` | 1F | LIFT | Lift – First Floor | ಲಿಫ್ಟ್ – ಮೊದಲ ಮಹಡಿ | – | 435.8 | 398.3 | – | ✔ | – | – | ✔ |
| 77 | `G_EXIT_STAIRS_LIB` | G | EXIT | Library Staircase (ground exit) | ಗ್ರಂಥಾಲಯ ಮೆಟ್ಟಿಲು (ನೆಲ ಮಹಡಿ ನಿರ್ಗಮನ) | – | 49.8 | 198.6 | ✔ | – | – | – | ✔ ¹ |
| 78 | `G_EXIT_STAIRS_N` | G | EXIT | North Staircase (ground exit) | ಉತ್ತರ ಮೆಟ್ಟಿಲು (ನೆಲ ಮಹಡಿ ನಿರ್ಗಮನ) | – | 403 | 235.3 | ✔ | – | – | – | ✔ ¹ |
| 79 | `G_EXIT_STAIRS_C` | G | EXIT | Central Staircase (ground exit) | ಕೇಂದ್ರ ಮೆಟ್ಟಿಲು (ನೆಲ ಮಹಡಿ ನಿರ್ಗಮನ) | – | 468.5 | 394.9 | ✔ | – | – | – | ✔ ¹ |
| 80 | `G_EXIT_STAIRS_A2D` | G | EXIT | Staircase A2d (ground exit) | ಮೆಟ್ಟಿಲು A2d (ನೆಲ ಮಹಡಿ ನಿರ್ಗಮನ) | – | 108.8 | 608.3 | ✔ | – | – | – | ✔ ¹ |
| 81 | `G_EXIT_STAIRS_E` | G | EXIT | East Staircase (ground exit) | ಪೂರ್ವ ಮೆಟ್ಟಿಲು (ನೆಲ ಮಹಡಿ ನಿರ್ಗಮನ) | – | 861.7 | 411.7 | ✔ | – | – | – | ✔ ¹ |
| 82 | `G_LIFT` | G | LIFT | Lift – Ground Floor | ಲಿಫ್ಟ್ – ನೆಲ ಮಹಡಿ | – | 435.8 | 398.3 | – | ✔ | – | – | ✔ |
| 83 | `G_ENTRANCE` | G | ENTRANCE | Ground Entrance – Lift Lobby | ನೆಲ ಮಹಡಿ ಪ್ರವೇಶ – ಲಿಫ್ಟ್ ಲಾಬಿ | – | 452.1 | 432.3 | ✔ | ✔ | – | ✔ | ✔ ¹ |

¹ `transit_override` `{ "value": 1 }` — the ground discharge points lie on the outdoor walk between exits and the entrance, so routes may pass through them (V15).

### 5.4 Alias vocabulary (search + voice)

Aliases are stored per node (`nodes.aliases`, JSON array). Shared category aliases ("washroom", "classroom", "staff room", "stairs") stay on ≤ 8 nodes each (V20); the voice engine ranks them by distance (`06` §4). Nodes without aliases are reached by name or QR.

| Code | Aliases |
|---|---|
| `2F_CORR_AD2_W` | corr-ad2 west · west end corridor |
| `2F_CORR_AD4_JN` | corr-ad4 junction |
| `2F_CORR_AD3_JN` | corr-ad2 · 10 feet corridor · ten feet wide corridor |
| `2F_CORR_AD3` | corr-ad3 |
| `2F_CORR_AD1_LIFT` | lift lobby · corr-ad1 |
| `2F_CORR_AD4_A241` | corr-ad4 |
| `2F_CORR_AD5_E` | corr-ad5 |
| `2F_PASSAGE_SW_N` | passage |
| `2F_PASSAGE_N_S` | corr-ext · wide passage |
| `2F_PASSAGE_N_N` | aryabhata foyer |
| `2F_CORR_E_WC` | east corridor |
| `2F_CORR_EXT2_W` | corr-ext.2 · north corridor |
| `2F_LIFT` | lift · elevator · ಲಿಫ್ಟ್ |
| `2F_STAIRS_C` | central staircase · main stairs · stairs |
| `2F_STAIRS_A2D` | staircase a2d · a2d · south west stairs · stairs |
| `2F_STAIRS_E` | east staircase · stairs |
| `2F_STAIRS_N` | north staircase · stairs |
| `2F_STAIRS_LIB` | library staircase · library stairs |
| `2F_WAIT_POINT` | wait point · refuge · area of rescue assistance · safe waiting area |
| `2F_CENTRAL_LIBRARY` | library · central library · books section · library books · ಗ್ರಂಥಾಲಯ |
| `2F_IGNOU` | ignou · ignou centre · ignou study centre · open university |
| `2F_WC_N_GENTS` | gents toilet north · north gents toilet · washroom · toilet |
| `2F_WC_N_LADIES` | ladies toilet north · north ladies toilet · washroom · toilet |
| `2F_ARYABHATA_HALL` | aryabhata · aryabhata hall · seminar hall · aryabhata seminar hall · semr-adm · sem-adm · seminar · ಸೆಮಿನಾರ್ ಹಾಲ್ |
| `2F_WC_LADIES` | ladies toilet · ladies washroom · washroom · toilet · ಶೌಚಾಲಯ |
| `2F_WC_GENTS` | gents toilet · gents washroom · washroom · toilet · ಶೌಚಾಲಯ |
| `2F_STAFF_A240` | staff a240 · staff room a240 · staff room · faculty room |
| `2F_HOD_A239` | hod · h.o.d · hod a239 · hod office · head of department · department office · hod cabin · ವಿಭಾಗ ಮುಖ್ಯಸ್ಥರು |
| `2F_STAFF_A238` | staff a238 · staff room a238 · staff room · faculty room |
| `2F_HOD_E_WEST` | east hod · hod east west room · hod suite |
| `2F_HOD_E_EAST` | east hod · hod east east room · hod suite |
| `2F_CLASSROOM_E_NORTH` | east class room · east wing classroom · classroom |
| `2F_DRAWING_HALL` | drawing hall · drawing · drawing room · ಡ್ರಾಯಿಂಗ್ ಹಾಲ್ |
| `2F_CLASSROOM_A241` | a241 · class room a241 · classroom a241 · classroom |
| `2F_STAFF_A246` | staff a246 · staff room a246 · staff room · faculty room |
| `2F_CLASSROOM_A247_A248` | a247 · a248 · a247 a248 · class room a247 · class room a248 · classroom a247 a248 · classroom |
| `2F_STAFF_CUBICLE_1` | staff cubicle 1 · staff cubicle · cubicle 1 |
| `2F_STAFF_CUBICLE_2` | staff cubicle 2 · staff cubicle · cubicle 2 |
| `2F_STAFF_CUBICLE_3` | staff cubicle 3 · staff cubicle · cubicle 3 |
| `2F_STAFF_CUBICLE_4` | staff cubicle 4 · staff cubicle · cubicle 4 |
| `2F_STAFF_CUBICLE_5` | staff cubicle 5 · staff cubicle · cubicle 5 |
| `2F_CLASSROOM_S_HOD` | class room opposite hod · south class room · classroom |
| `2F_STAFF_EAST` | east staff · east staff room · staff room |
| `2F_WC_E_GENTS` | g.toilet · g toilet · east gents toilet · washroom · toilet |
| `2F_WC_E_LADIES` | l.toilet · l toilet · east ladies toilet · washroom · toilet |
| `2F_STORE_A242` | store · store a242 · a242 · store room |
| `2F_CLASSROOM_A243` | a243 · class room a243 · classroom a243 · classroom |
| `2F_CLASSROOM_A245` | a245 · class room a245 · classroom a245 · classroom |
| `2F_CLASSROOM_A244` | a244 · class room a244 · classroom a244 · classroom |
| `G_EXIT_STAIRS_LIB` | exit · ground exit |
| `G_EXIT_STAIRS_N` | exit · ground exit |
| `G_EXIT_STAIRS_C` | exit · ground exit |
| `G_EXIT_STAIRS_A2D` | exit · ground exit |
| `G_EXIT_STAIRS_E` | exit · ground exit |
| `G_ENTRANCE` | entrance · main entrance · ground entrance · lift lobby ground · ಪ್ರವೇಶ |

### 5.5 Edge manifest (86 physical segments → 172 directed arcs)

Horizontal distances are polyline lengths × 0.1 m; waypoints keep every same-floor segment axis-aligned. `rise_m` is 0 on every edge: the two `STEPS` edges have no printed level marks in the CAD (Gate A1). `STAIRS` = 18.0 m and `LIFT` = 30.0 m per storey (§1.3). `OUTDOOR` edges have no waypoints (drawn straight on the placeholder ground plan); their distance is the orthogonal distance between the two ground points (estimate, Gate A1). Every row is bidirectional in standard mode; the emergency rules of `04` §7.2 restrict `STAIRS` arcs to descent and remove `LIFT` arcs.

| Edge | From | To | Type | distance_m | Acc | CCTV | Waypoints |
|---|---|---|---|---|---|---|---|
| `E01` | `2F_CORR_AD2_W` | `2F_CORR_AD4_JN` | CORRIDOR | 2.3 | ✔ | CAM-01 | – |
| `E02` | `2F_CORR_AD4_JN` | `2F_CORR_AD2_A246` | CORRIDOR | 2.3 | ✔ | CAM-01 | – |
| `E03` | `2F_CORR_AD2_A246` | `2F_CORR_AD2_A240` | CORRIDOR | 3.3 | ✔ | CAM-01 | – |
| `E04` | `2F_CORR_AD2_A240` | `2F_CORR_AD3_JN` | CORRIDOR | 7.5 | ✔ | CAM-01 | – |
| `E05` | `2F_CORR_AD3_JN` | `2F_CORR_AD2_A247` | CORRIDOR | 1.6 | ✔ | CAM-01 | – |
| `E06` | `2F_CORR_AD2_A247` | `2F_CORR_AD1_LIFT` | CORRIDOR | 4.9 | ✔ | CAM-01 | – |
| `E07` | `2F_CORR_AD1_LIFT` | `2F_CORR_AD1_C1` | CORRIDOR | 1.0 | ✔ | CAM-02 | – |
| `E08` | `2F_CORR_AD1_C1` | `2F_CORR_AD1_C2` | CORRIDOR | 1.1 | ✔ | CAM-02 | – |
| `E09` | `2F_CORR_AD1_C2` | `2F_CORR_AD1_STAIR` | CORRIDOR | 1.2 | ✔ | CAM-02 | – |
| `E10` | `2F_CORR_AD1_STAIR` | `2F_CORR_AD1_WAIT` | CORRIDOR | 3.3 | ✔ | CAM-02 | – |
| `E11` | `2F_CORR_AD1_WAIT` | `2F_CORR_AD1_C3` | CORRIDOR | 1.0 | ✔ | CAM-02 | – |
| `E12` | `2F_CORR_AD1_C3` | `2F_CORR_AD1_C4` | CORRIDOR | 1.2 | ✔ | CAM-02 | – |
| `E13` | `2F_CORR_AD1_C4` | `2F_CORR_AD1_PASS` | CORRIDOR | 1.1 | ✔ | CAM-02 | – |
| `E14` | `2F_CORR_AD1_PASS` | `2F_CORR_AD1_C5` | CORRIDOR | 2.1 | ✔ | CAM-02 | – |
| `E15` | `2F_CORR_AD1_C5` | `2F_CORR_HOD_E` | CORRIDOR | 7.7 | ✔ | CAM-02 | – |
| `E16` | `2F_CORR_HOD_E` | `2F_CORR_E_STAFF` | STEPS | 8.8 | – | – | – |
| `E17` | `2F_CORR_E_STAFF` | `2F_CORR_E_CR` | CORRIDOR | 4.3 | ✔ | – | – |
| `E18` | `2F_CORR_E_CR` | `2F_CORR_E_WC` | CORRIDOR | 3.3 | ✔ | – | – |
| `E19` | `2F_CORR_E_WC` | `2F_CORR_E_STAIR` | CORRIDOR | 6.5 | ✔ | – | – |
| `E20` | `2F_CORR_E_STAIR` | `2F_CORR_E_END` | CORRIDOR | 3.3 | ✔ | – | – |
| `E21` | `2F_CORR_AD3_JN` | `2F_CORR_AD3` | CORRIDOR | 2.3 | ✔ | – | – |
| `E22` | `2F_CORR_HOD_E` | `2F_HOD_E_PASS` | CORRIDOR | 2.3 | ✔ | – | – |
| `E23` | `2F_CORR_AD4_JN` | `2F_CORR_AD4_A241` | CORRIDOR | 6.5 | ✔ | CAM-04 | – |
| `E24` | `2F_CORR_AD4_A241` | `2F_CORR_AD5_E` | CORRIDOR | 8.2 | ✔ | CAM-04 | – |
| `E25` | `2F_CORR_AD5_E` | `2F_CORR_AD5_W` | CORRIDOR | 5.9 | ✔ | CAM-04 | – |
| `E26` | `2F_CORR_AD5_W` | `2F_PASSAGE_SW_N` | CORRIDOR | 4.9 | ✔ | CAM-04 | – |
| `E27` | `2F_PASSAGE_SW_N` | `2F_PASSAGE_SW_S` | CORRIDOR | 10.4 | ✔ | – | – |
| `E28` | `2F_CORR_AD1_PASS` | `2F_PASSAGE_N_S` | STEPS | 6.7 | – | CAM-03 | – |
| `E29` | `2F_PASSAGE_N_S` | `2F_PASSAGE_N_N` | CORRIDOR | 16.7 | ✔ | CAM-03 | – |
| `E30` | `2F_CORR_EXT2_W` | `2F_CORR_EXT2_STAIR` | CORRIDOR | 3.3 | ✔ | – | – |
| `E31` | `2F_CORR_EXT2_STAIR` | `2F_CORR_EXT2_E` | CORRIDOR | 6.6 | ✔ | – | – |
| `E32` | `2F_CORR_AD1_LIFT` | `2F_LIFT` | CORRIDOR | 6.3 | ✔ | CAM-02 | – |
| `E33` | `2F_CORR_AD1_STAIR` | `2F_STAIRS_C` | CORRIDOR | 6.6 | ✔ | CAM-02 | – |
| `E34` | `2F_CORR_AD1_WAIT` | `2F_WAIT_POINT` | DOORWAY | 3.4 | ✔ | CAM-02 | – |
| `E35` | `2F_CORR_AD5_W` | `2F_STAIRS_A2D` | CORRIDOR | 7.1 | ✔ | CAM-04 | – |
| `E36` | `2F_CORR_E_STAIR` | `2F_STAIRS_E` | CORRIDOR | 4.9 | ✔ | – | – |
| `E37` | `2F_CORR_EXT2_STAIR` | `2F_STAIRS_N` | CORRIDOR | 3.7 | ✔ | – | – |
| `E38` | `2F_STAIRS_LIB` | `2F_CENTRAL_LIBRARY` | DOORWAY | 3.5 | ✔ | – | – |
| `E39` | `2F_CORR_AD2_W` | `2F_WC_LADIES` | DOORWAY | 3.3 | ✔ | – | – |
| `E40` | `2F_CORR_AD2_A246` | `2F_WC_GENTS` | DOORWAY | 4.6 | ✔ | – | `[[262.0,437.9]]` |
| `E41` | `2F_CORR_AD2_A246` | `2F_STAFF_A246` | DOORWAY | 3.7 | ✔ | – | – |
| `E42` | `2F_CORR_AD2_A240` | `2F_STAFF_A240` | DOORWAY | 3.8 | ✔ | – | – |
| `E43` | `2F_CORR_AD3` | `2F_HOD_A239` | DOORWAY | 3.8 | ✔ | – | – |
| `E44` | `2F_CORR_AD3` | `2F_STAFF_A238` | DOORWAY | 3.8 | ✔ | – | – |
| `E45` | `2F_CORR_AD2_A247` | `2F_CLASSROOM_A247_A248` | DOORWAY | 3.7 | ✔ | – | – |
| `E46` | `2F_CORR_AD1_C1` | `2F_STAFF_CUBICLE_1` | DOORWAY | 3.2 | ✔ | – | – |
| `E47` | `2F_CORR_AD1_C2` | `2F_STAFF_CUBICLE_2` | DOORWAY | 3.2 | ✔ | – | – |
| `E48` | `2F_CORR_AD1_C3` | `2F_STAFF_CUBICLE_3` | DOORWAY | 3.2 | ✔ | – | – |
| `E49` | `2F_CORR_AD1_C4` | `2F_STAFF_CUBICLE_4` | DOORWAY | 3.2 | ✔ | – | – |
| `E50` | `2F_CORR_AD1_C5` | `2F_STAFF_CUBICLE_5` | DOORWAY | 3.2 | ✔ | – | – |
| `E51` | `2F_HOD_E_PASS` | `2F_HOD_E_WEST` | DOORWAY | 3.8 | ✔ | – | – |
| `E52` | `2F_HOD_E_PASS` | `2F_HOD_E_EAST` | DOORWAY | 3.8 | ✔ | – | – |
| `E53` | `2F_CORR_HOD_E` | `2F_CLASSROOM_S_HOD` | DOORWAY | 3.7 | ✔ | – | – |
| `E54` | `2F_CORR_E_STAFF` | `2F_STAFF_EAST` | DOORWAY | 3.7 | ✔ | – | – |
| `E55` | `2F_CORR_E_CR` | `2F_CLASSROOM_E_NORTH` | DOORWAY | 3.8 | ✔ | – | – |
| `E56` | `2F_CORR_E_WC` | `2F_WC_E_GENTS` | DOORWAY | 9.1 | ✔ | – | `[[796.3,501.3],[829.0,501.3]]` |
| `E57` | `2F_CORR_E_END` | `2F_WC_E_LADIES` | DOORWAY | 9.1 | ✔ | – | `[[894.6,501.3],[861.7,501.3]]` |
| `E58` | `2F_CORR_E_END` | `2F_DRAWING_HALL` | DOORWAY | 3.6 | ✔ | – | – |
| `E59` | `2F_CORR_AD4_A241` | `2F_CLASSROOM_A241` | DOORWAY | 3.7 | ✔ | – | – |
| `E60` | `2F_CORR_AD5_E` | `2F_CLASSROOM_A245` | DOORWAY | 5.4 | ✔ | CAM-04 | – |
| `E61` | `2F_PASSAGE_SW_N` | `2F_STORE_A242` | DOORWAY | 7.1 | ✔ | – | `[[180.1,647.2]]` |
| `E62` | `2F_PASSAGE_SW_N` | `2F_CLASSROOM_A243` | DOORWAY | 5.2 | ✔ | – | `[[165.2,657.5]]` |
| `E63` | `2F_PASSAGE_SW_S` | `2F_CLASSROOM_A244` | DOORWAY | 3.2 | ✔ | – | – |
| `E64` | `2F_PASSAGE_N_N` | `2F_ARYABHATA_HALL` | DOORWAY | 3.3 | ✔ | CAM-03 | – |
| `E65` | `2F_CORR_EXT2_W` | `2F_IGNOU` | DOORWAY | 6.0 | ✔ | – | `[[347.4,198.6]]` |
| `E66` | `2F_CORR_EXT2_W` | `2F_WC_N_GENTS` | DOORWAY | 9.6 | ✔ | – | `[[370.2,159.8],[407.6,159.8]]` |
| `E67` | `2F_CORR_EXT2_E` | `2F_WC_N_LADIES` | DOORWAY | 9.6 | ✔ | – | `[[468.5,159.8],[430.3,159.8]]` |
| `E68` | `2F_STAIRS_LIB` | `1F_STAIRS_LIB` | STAIRS | 18.0 | – | – | – |
| `E69` | `1F_STAIRS_LIB` | `G_EXIT_STAIRS_LIB` | STAIRS | 18.0 | – | – | – |
| `E70` | `2F_STAIRS_N` | `1F_STAIRS_N` | STAIRS | 18.0 | – | – | – |
| `E71` | `1F_STAIRS_N` | `G_EXIT_STAIRS_N` | STAIRS | 18.0 | – | – | – |
| `E72` | `2F_STAIRS_C` | `1F_STAIRS_C` | STAIRS | 18.0 | – | – | – |
| `E73` | `1F_STAIRS_C` | `G_EXIT_STAIRS_C` | STAIRS | 18.0 | – | – | – |
| `E74` | `2F_STAIRS_A2D` | `1F_STAIRS_A2D` | STAIRS | 18.0 | – | – | – |
| `E75` | `1F_STAIRS_A2D` | `G_EXIT_STAIRS_A2D` | STAIRS | 18.0 | – | – | – |
| `E76` | `2F_STAIRS_E` | `1F_STAIRS_E` | STAIRS | 18.0 | – | – | – |
| `E77` | `1F_STAIRS_E` | `G_EXIT_STAIRS_E` | STAIRS | 18.0 | – | – | – |
| `E78` | `2F_LIFT` | `1F_LIFT` | LIFT | 30.0 | ✔ | – | – |
| `E79` | `1F_LIFT` | `G_LIFT` | LIFT | 30.0 | ✔ | – | – |
| `E80` | `1F_LIFT` | `1F_STAIRS_C` | CORRIDOR | 9.5 | ✔ | – | `[[435.8,427.5],[468.5,427.5]]` |
| `E81` | `G_LIFT` | `G_ENTRANCE` | CORRIDOR | 5.0 | ✔ | – | `[[435.8,432.3]]` |
| `E82` | `G_EXIT_STAIRS_C` | `G_ENTRANCE` | CORRIDOR | 5.4 | ✔ | – | `[[468.5,432.3]]` |
| `E83` | `G_EXIT_STAIRS_LIB` | `G_ENTRANCE` | OUTDOOR | 63.6 | ✔ | – | – |
| `E84` | `G_EXIT_STAIRS_N` | `G_ENTRANCE` | OUTDOOR | 24.6 | ✔ | – | – |
| `E85` | `G_EXIT_STAIRS_A2D` | `G_ENTRANCE` | OUTDOOR | 51.9 | ✔ | – | – |
| `E86` | `G_EXIT_STAIRS_E` | `G_ENTRANCE` | OUTDOOR | 43.0 | ✔ | – | – |


### 5.6 Topology diagrams

Vertical connectors (not drawn on any single plan): `STAIRS` 2F→1F→G for each of the five staircases (`E68`–`E77`), `LIFT` 2F→1F→G (`E78`, `E79`). Placeholder links (Gate A1): `E80` 1F lift ↔ Central Staircase landing, `E81` G lift ↔ entrance, `E82` Central Staircase exit ↔ entrance, `OUTDOOR` `E83`–`E86` from the Library, North, A2d and East staircase exits to `G_ENTRANCE`.

**Second floor (2F) — spine, west to east.** Node codes drop their `2F_` / `2F_CORR_` prefix; `══` marks the two `STEPS` edges.

```text
 LT     GT/A246   A240      Corr-Ad3     A247     LIFT  C1  C2  STAIR-C  WAIT  C3  C4  PASS        C5      HOD-suite   [STEPS]  STAFF-E  CR-E  WC(G/L)  STAIR-E  DRAWING
  │         │       │      (A239·A238)      │        │   │   │     │       │   │   │    │          │         │  CR-S              │        │       │         │        │
AD2_W ─ AD4_JN ─ A246 ─ A240 ─ AD3_JN ─ A247 ─ AD1_LIFT ─ C1 ─ C2 ─ STAIR ─ WAIT ─ C3 ─ C4 ─ PASS ─ C5 ─ HOD_E ══E16══ E_STAFF ─ E_CR ─ E_WC ─ E_STAIR ─ E_END
          │                                                                               ║E28
     Corr-Ad4 ── AD4_A241 (A241) ── AD5_E (A245) ── AD5_W ── STAIRS_A2D               PASSAGE_N_S ── PASSAGE_N_N ── Aryabhata Seminar Hall
                                                       │
                                    PASSAGE_SW_N (Store A242, A243) ── PASSAGE_SW_S (A244)
```

**Second floor (2F) — separate zones reached only by a staircase**

```text
North wing:  IGNOU · Gents/Ladies Toilet – North wing ── CORR_EXT2_W ─ CORR_EXT2_STAIR ─ CORR_EXT2_E ;  CORR_EXT2_STAIR ── STAIRS_N ── 1F_STAIRS_N ── G_EXIT_STAIRS_N
Library:     Central Library Books Section ── STAIRS_LIB ── 1F_STAIRS_LIB ── G_EXIT_STAIRS_LIB
```

**Placeholder levels (1F, G)**

```text
1F:  STAIRS_LIB   STAIRS_N   STAIRS_C ──E80── LIFT   STAIRS_A2D   STAIRS_E      (landings only)
G:   EXIT_STAIRS_LIB ┐  EXIT_STAIRS_N ┐  EXIT_STAIRS_C ──E82── ENTRANCE ──E81── LIFT   ┌ EXIT_STAIRS_A2D  ┌ EXIT_STAIRS_E
                     └────────────────┴──────── OUTDOOR E83–E86 to ENTRANCE ───────┴──────────────────┘
```

### 5.7 QR anchor registry (5 default plaques)

Dataset 3.0.0 keeps exactly **five** `is_qr_anchor = 1` nodes on `CSE_BLOCK`. Fewer, better-placed plaques are cheaper to install and audit, and every one of them sits at a decision point a first-time visitor actually reaches. The other 28 nodes that were anchors in dataset 2.0.0 are `is_qr_anchor = 0`; their codes are unchanged. No 2.0.0 plaque was installed (RC-5 was still open); a 2.0.0 test print for one of those nodes now shows "That location code isn't recognised" and the location picker (`04` §8.2), so test prints must be regenerated from 3.0.0. The placeholder `1F` has no anchor (V12 exempts placeholder floors, §7).

Plaque centre **1.30 m** above finished floor, so it can be scanned standing or seated. Plaques are never mounted on doors. The plaques page builds its list, floor filters and counts from `GET /api/graph` (every node with `is_qr_anchor = 1`); `qr-plaques.js` keeps only the mounting notes below as `PlaqueRegistry`, and `tests/client-logic.test.js` checks that the registry and the dataset list the same anchors.

| # | Code | Floor | Plaque title | Why this node | Mounting position (from `Adm-2Flr.pdf`; confirm on site) |
|---|---|---|---|---|---|
| 1 | `G_ENTRANCE` | G | Ground Entrance – Lift Lobby | Arrival point of every visitor; start of the smoke check S4 | Ground lift lobby, wall facing the lift doors (ground CAD pending) |
| 2 | `2F_CORR_AD1_LIFT` | 2F | Corridor Corr-Ad1 – Lift lobby | Central stair/lift core junction: where the lift opens on 2F, next to the Central Staircase, Staff A238/A239/A240 | Corr-Ad1 front wall of Staff A238, west of the lift door, facing the lobby |
| 3 | `2F_CORR_AD5_E` | 2F | Corridor Corr-Ad5 – east | South-west wing junction: between Class Room A241 (via Corr-Ad4) and A245, on the way to Staircase A2d and the passage to A242–A244 | Corr-Ad5 east end wall between its two W2 windows, facing west |
| 4 | `2F_CORR_AD1_PASS` | 2F | Corridor Corr-Ad1 – Passage steps | North approach: foot of the 10'0" passage to the Aryabhata foyer. The Central Library and the north-west wing have **no 2F corridor link** (each is reached only by its own staircase, §5.0), so no corridor node can serve them; of the candidate hubs this one gives the lowest mean walking distance from any 2F node to its nearest anchor (25.5 m, against 26.1 m for `2F_CORR_AD2_W`) | Corr-Ad1 courtyard wall, west of the foot of the passage steps |
| 5 | `2F_CORR_E_STAIR` | 2F | East Corridor – East Staircase | East junction: the East Staircase, the east-wing classrooms, the east H.O.D suite and the Drawing Hall approach | East corridor, on the stair-core wall beside the East Staircase opening, facing west down the corridor |

**Optional SOS plaque.** `2F_WAIT_POINT` (the refuge, §5.8) is **not** a QR anchor. The plaques page offers an unchecked toggle "Include Refuge / Wait Point SOS plaque (2F_WAIT_POINT)"; when it is on, the page adds the SOS-first plaque variant for every refuge node of the selected building. `?qr=` accepts refuge codes (`04` §8.2), so that plaque opens the navigator at the Wait Point with the SOS card. Mount it on the Corr-Ad1 courtyard wall inside the marked Wait Point zone, only after Gate A4 sign-off.

**Plaque URL.** `${baseUrl}/navigator.html?qr=${encodeURIComponent(code)}` (`04` §8.4). Synthetic buildings (`is_demo = true`, §10) are listed only when the page's building filter selects them, never mixed into the default `CSE_BLOCK` print set.

### 5.8 Exits, refuges and emergency semantics

| Node | Role | Accessible | Emergency notes |
|---|---|---|---|
| `G_ENTRANCE` | Ground entrance at the lift lobby + final exit | ✔ | The only accessible exit; reached from 2F by the lift, which is removed in emergency mode |
| `G_EXIT_STAIRS_C` | Discharge of the Central Staircase | ✘ (ground conditions unknown) | Nearest exit for the lift core, Corr-Ad1/Ad2, the passage and the Aryabhata hall |
| `G_EXIT_STAIRS_A2D` | Discharge of Staircase A2d | ✘ | Nearest exit for Corr-Ad4/Ad5, A241, A243–A245, Store A242 |
| `G_EXIT_STAIRS_E` | Discharge of the East Staircase | ✘ | Nearest exit for the east wing (Drawing Hall, east classroom, staff room, east toilets) |
| `G_EXIT_STAIRS_N` | Discharge of the North Staircase | ✘ | Only exit route for the north wing |
| `G_EXIT_STAIRS_LIB` | Discharge of the Library Staircase | ✘ | Only exit route for the Central Library Books Section |
| `2F_WAIT_POINT` | Designated Wait Point (area of rescue assistance), Corr-Ad1 beside the Central Staircase | ✔ | **Pending safety officer sign-off (Gate A4).** Target for step-free users on 2F, who have no step-free exit once the lift is withdrawn. Users behind steps (Aryabhata hall, east wing) cannot reach it step-free and shelter in place with Rescue SOS |
| `*_LIFT` | Lift stop | ✔ | `LIFT` arcs removed in emergency mode |

**Assembly point** (`buildings.assembly_point`): "Assembly Point A — to be designated by the safety officer (Gate A5); verify on site". It is shown after a `SAFE_ROUTE` is completed.

### 5.9 CCTV feeds and coverage

Capacity is 0.5 persons per m² of the printed corridor area each camera covers (ρ = 1.0 at capacity), a working value until the integrator measures each zone during the site survey (`08` §7).

| Feed | Name | Name (KN, Gate A7) | Floor | Icon (x, y) | Capacity (persons) | Covers edges | Why this zone |
|---|---|---|---|---|---|---|---|
| `CAM-01` | 2F — 10'0" Wide Corridor Corr-Ad2 | ಎರಡನೇ ಮಹಡಿ — 10 ಅಡಿ ಅಗಲದ ಕಾರಿಡಾರ್ Corr-Ad2 | 2F | (312.8, 460.9) | 32 | `E01`, `E02`, `E03`, `E04`, `E05`, `E06` | Spine of the floor (Corr-Ad2, 65.00 m²): every trip between the CSE wing and the lift core passes here. Showcase: G → A245 detours via Staircase A2d at ρ 0.8 |
| `CAM-02` | 2F — Lift & Central Staircase core (Corr-Ad1) | ಎರಡನೇ ಮಹಡಿ — ಲಿಫ್ಟ್ ಮತ್ತು ಕೇಂದ್ರ ಮೆಟ್ಟಿಲು (Corr-Ad1) | 2F | (489.2, 432.3) | 51 | `E07`, `E08`, `E09`, `E10`, `E11`, `E12`, `E13`, `E14`, `E15`, `E32`, `E33`, `E34` | Lift and Central Staircase core (Corr-Ad1, 102.20 m²): changeover bottleneck and the Wait Point |
| `CAM-03` | 2F — 10'0" Wide Passage Corr-EXT. to Aryabhata Seminar Hall | ಎರಡನೇ ಮಹಡಿ — ಆರ್ಯಭಟ ಸಭಾಂಗಣದ ಪ್ಯಾಸೇಜ್ Corr-EXT. | 2F | (534.1, 312) | 30 | `E28`, `E29`, `E64` | Only way to the Aryabhata Seminar Hall (Corr-EXT., 60.40 m²): event surges; no alternative → warn only |
| `CAM-04` | 2F — CSE wing corridors Corr-Ad4 & Corr-Ad5 | ಎರಡನೇ ಮಹಡಿ — CSE ವಿಭಾಗದ ಕಾರಿಡಾರ್‌ಗಳು Corr-Ad4 ಮತ್ತು Corr-Ad5 | 2F | (216.5, 608.3) | 55 | `E23`, `E24`, `E25`, `E26`, `E35`, `E60` | CSE wing corridors Corr-Ad4 (30.20 m²) + Corr-Ad5 (80.01 m²): A241–A245 changeovers |

Density from a headcount: `ρ = min(1, people_count / capacity_persons)`. The live webcam AI uses its own saturation count (`06` §6.4) and writes ρ directly.

## 6. Floor plan geometry — `floors.plan_json`

### 6.1 Schema (`bw-plan/2`)

Plans are stored in plan units (§1.1). `2F` carries the full CAD geometry; `G` and `1F` are placeholders.

```json
{
  "schema": "bw-plan/2",
  "source": "Adm-2Flr.pdf", "m_per_pt": 0.1604,
  "outline": [[195.0,380.1], …],
  "walls_d": "M…Z",
  "spaces": [
    {"id": "A241", "kind": "CLASSROOM", "node": "2F_CLASSROOM_A241", "room_no": "A241", "label": "Class Room A241", "label_kn": "ತರಗತಿ ಕೊಠಡಿ A241",
     "area_m2": "123.68", "area_cad_m2": 123.68, "rect": [92.8,478.3,128.8,96.0], "label_at": [151.4,535.4]},
    {"id": "SC2", "kind": "OFFICE", "node": "2F_STAFF_CUBICLE_2", "label": "Staff", "area_m2": "14.35", "rect": […], "pts": [[…]], "label_rect": […]},
    {"id": "UPS-W", "kind": "SERVICE", "label": "UPS", "area_m2": "18.58", "rect": […]},
    {"id": "WAIT", "kind": "REFUGE", "node": "2F_WAIT_POINT", "zone": 1, "label": "Designated Wait Point", "rect": […]}
  ],
  "circulation": [{"id": "CORR-AD1", "label": "Corr-Ad1", "area_m2": "102.20", "rect": […], "label_at": […]}],
  "doors":   [{"x": 222.7, "y": 526.1, "w": 12.1, "orient": "v", "into": [-1, 0], "space": "A241", "type": "D4"}],
  "windows": [[x1,y1,x2,y2], …],
  "columns": [[x,y,w,h], …],
  "stairs":  [{"id": "STAIR-C", "node": "2F_STAIRS_C", "rect": […], "treads": [[x1,y1,x2,y2], …], "divider": […], "landing_d": "M…C…", "landing_outer_d": "M…C…"}],
  "steps":   [{"id": "STEPS-EAST", "rect": […], "lines": [[x1,y1,x2,y2], …], "level_change": "unverified"}],
  "lifts":   [{"id": "LIFT", "node": "2F_LIFT", "rect": […], "shaft": […]}],
  "fixtures": {"lines": [[x1,y1,x2,y2], …]},
  "title": {"text": "Computer Science Department · Second Floor", "at": [490.7,679.6]}
}
```

| Element | Rule |
|---|---|
| `outline` | Concave polygon of the outer wall faces (window frames removed). Drives the slab, its shadow and V08. The courtyard is outside it |
| `walls_d` | The wall mass as SVG path data (even-odd), extracted from the CAD (§5.0). The renderer fills it; door openings are the gaps the CAD leaves, so walls are never stroked from room rectangles |
| `spaces[].kind` | `CLASSROOM`, `LAB`, `OFFICE`, `HALL`, `LIBRARY`, `AMENITY`, `REFUGE`, `SERVICE` (hatched, non-routable) |
| `spaces[].rect` / `pts` | `rect` = `[x, y, w, h]` bounding box (always present). `pts` = polygon when the room is not a rectangle (library L-shape, Staff A240 with its notch, cubicles 2 and 4) |
| `spaces[].label_at` | The CAD label's centre: the renderer anchors the label there. `label_rect` = the largest rectangle inside a non-rectangular room, used to fit the label |
| `spaces[].area_m2` | The printed area as a string, exactly as on the drawing. `area_cad_m2` = area computed from the CAD faces at 0.1604 m/pt (reference only) |
| `spaces[].node` | Links the space to its navigation node (tap-to-select, highlight). Toilets inside the H.O.D suites, the UPS rooms and the Electrical Room have no node, so search never offers them |
| `spaces[].zone` | 1 = a marked floor zone without walls (the Designated Wait Point), drawn dashed |
| `circulation[]` | Corridor areas with their CAD ids (`Corr-Ad1` …) and printed areas, for labels only. The floor slab under them is the corridor fill |
| `doors[]` | Opening centre `x,y`, clear width `w` (CAD gap), wall `orient` (`h`/`v`), `into` = unit normal pointing into the room it serves, `space`, CAD door type (`D`, `D2`, `D3`, `D4`; absent when unlabelled). Leaf and swing arc are drawn into the room; the CAD gives no swing side, so this is a rendering convention |
| `windows[]` | Glazing runs `[x1,y1,x2,y2]` along the wall centre |
| `columns[]` | All 212 structural columns `[x,y,w,h]` (red in the CAD), including the free-standing grid inside the library |
| `stairs[]` | Core rectangle, the CAD tread lines, the flight divider and, for the three curved landings, the inner and outer landing walls as cubic Bézier path data copied from the drawing. `label`/`up_at` for Staircase A2d |
| `steps[]` | The two flights of steps with their drawn lines. `level_change: "unverified"` until surveyed |
| `lifts[]` | Shaft rectangle and node |
| `fixtures.lines` | Duct rungs and WC cross marks from the CAD |
| `is_placeholder` | `true` on `G` and `1F`: the plan carries `caption`, `caption_kn`, the 2F `outline` as a ghost footprint, `cores` (stair and lift rectangles stacked from 2F) and, on `G`, `exits[]` (`node`, `x`, `y`). Placeholder plans have no spaces, so no room is invented (V12, V17) |

### 6.2 Second floor — space inventory

Every space of `Adm-2Flr.pdf`, west to east by wing. `Printed m²` is the drawing's figure; `CAD m²` is computed from the wall faces.

| Space | CAD label | Kind | Node | Room no | Printed m² | CAD m² | Door(s) (CAD type, clear width) |
|---|---|---|---|---|---|---|---|
| `LIB` | Central Library Books Section | LIBRARY | `2F_CENTRAL_LIBRARY` | – | 608.02 | 586.74 | – |
| `UPS-W` | UPS | SERVICE | – | – | 18.58 | 20.84 | none on 2F (open bay) |
| `IGNOU` | IGNOU | OFFICE | `2F_IGNOU` | – | 60.74 | 60.64 | opening 0.98 m |
| `WC-NG` | Gents Toilet | AMENITY | `2F_WC_N_GENTS` | – | 18.00 | 11.55 | D2 1.44 m |
| `WC-NL` | Ladies Toilet | AMENITY | `2F_WC_N_LADIES` | – | 18.00 | 8.50 | D2 1.44 m |
| `SEM` | Aryabhata Seminar Hall | HALL | `2F_ARYABHATA_HALL` | Semr-Adm | 191.07 | 186.54 | opening 2.06 m |
| `WC-SL` | Ladies Toilet | AMENITY | `2F_WC_LADIES` | – | 9.51 | 9.25 | D2 1.06 m |
| `WC-SG` | Gents Toilet | AMENITY | `2F_WC_GENTS` | – | 9.51 | 9.31 | D2 1.02 m |
| `A240` | Staff A240 | OFFICE | `2F_STAFF_A240` | A240 | 37.17 | 33.96 | D2 1.06 m |
| `A239` | H.O.D A239 | OFFICE | `2F_HOD_A239` | A239 | 18.58 | 19.20 | D2 1.05 m |
| `A239A` | Toilet A239A | AMENITY | – | A239A | 3.25 | 4.45 | D 0.90 m |
| `A238A` | Toilet A238A | AMENITY | – | A238A | 3.25 | 4.51 | D 0.90 m |
| `A238` | Staff A238 | OFFICE | `2F_STAFF_A238` | A238 | 18.58 | 19.32 | D2 1.05 m |
| `HOD-E1` | H.O.D | OFFICE | `2F_HOD_E_WEST` | – | – | 19.20 | D2 1.05 m |
| `HOD-E2` | H.O.D | OFFICE | `2F_HOD_E_EAST` | – | – | 19.20 | D2 1.05 m |
| `WC-HE1` | (unlabelled) | AMENITY | – | – | – | 4.45 | D 0.90 m |
| `WC-HE2` | (unlabelled) | AMENITY | – | – | – | 4.51 | D 0.90 m |
| `CR-EN` | Class Room | CLASSROOM | `2F_CLASSROOM_E_NORTH` | – | – | 123.68 | D3 1.19 m |
| `ELEC` | Electrical Room | SERVICE | – | – | – | 9.25 | D2 1.06 m |
| `UPS-E` | UPS | SERVICE | – | – | – | 9.31 | D2 1.07 m |
| `DRAW` | Drawing Hall | HALL | `2F_DRAWING_HALL` | – | – | 217.71 | D4 2.04 m |
| `A241` | Class Room A241 | CLASSROOM | `2F_CLASSROOM_A241` | A241 | 123.68 | 123.68 | D4 1.21 m |
| `A246` | Staff A246 | OFFICE | `2F_STAFF_A246` | A246 | 28.92 | 28.28 | D2 1.07 m |
| `A247` | Class Room A247 & A248 | CLASSROOM | `2F_CLASSROOM_A247_A248` | A247 & A248 | 118.78 | 118.97 | D2 1.34 m; D2 1.34 m |
| `SC1` | Staff | OFFICE | `2F_STAFF_CUBICLE_1` | – | 10.24 | 9.72 | opening 1.06 m |
| `SC2` | Staff | OFFICE | `2F_STAFF_CUBICLE_2` | – | 14.35 | 14.35 | opening 1.06 m |
| `SC3` | Staff | OFFICE | `2F_STAFF_CUBICLE_3` | – | 10.24 | 11.45 | opening 1.08 m |
| `SC4` | Staff | OFFICE | `2F_STAFF_CUBICLE_4` | – | 14.35 | 14.63 | opening 1.06 m |
| `SC5` | Staff | OFFICE | `2F_STAFF_CUBICLE_5` | – | 10.24 | 10.21 | opening 1.06 m |
| `CR-ES` | Class Room | CLASSROOM | `2F_CLASSROOM_S_HOD` | – | – | 123.86 | D3 1.21 m |
| `STAFF-E` | Staff | OFFICE | `2F_STAFF_EAST` | – | – | 40.10 | D2 0.92 m |
| `WC-EG` | G.TOILET | AMENITY | `2F_WC_E_GENTS` | – | – | 13.87 | D2 1.06 m |
| `WC-EL` | L.TOILET | AMENITY | `2F_WC_E_LADIES` | – | – | 13.87 | D2 1.06 m |
| `A242` | Store A242 | OFFICE | `2F_STORE_A242` | A242 | 14.40 | 13.93 | opening 0.98 m |
| `A243` | Class Room A243 | CLASSROOM | `2F_CLASSROOM_A243` | A243 | 74.65 | 74.32 | opening 0.98 m |
| `A245` | Class Room A245 | CLASSROOM | `2F_CLASSROOM_A245` | A245 | 155.16 | 155.11 | opening 2.06 m |
| `A244` | Class Room A244 | CLASSROOM | `2F_CLASSROOM_A244` | A244 | 92.22 | 92.25 | D2 1.04 m |
| `WAIT` | Designated Wait Point | REFUGE | `2F_WAIT_POINT` | – | – | 6.16 | – |

Circulation areas:

| Id | CAD label | Printed m² | CAD m² |
|---|---|---|---|
| `CORR-EXT2` | Corr-EXT.2 | 170.00 | 119.83 |
| `CORR-EXT` | Corr-EXT. | 60.40 | 59.82 |
| `CORR-AD2` | Corr-Ad2 | 65.00 | 65.21 |
| `CORR-AD1` | Corr-Ad1 | 102.20 | 103.51 |
| `CORR-AD3` | Corr-Ad3 | 9.99 | 10.01 |
| `CORR-AD4` | Corr-Ad4 | 30.20 | 30.75 |
| `CORR-AD5` | Corr-Ad5 | 80.01 | 81.54 |
| `PASSAGE-SW` | Passage | 31.89 | 32.21 |
| `CORR-HODE` | (unlabelled) | – | 10.01 |
| `CORR-E` | CORRIDOR | – | 154.34 |
| `TOILET-LOBBY-N` | (unlabelled) | – | 7.17 |
| `NOTCH-A240` | (unlabelled) | – | 5.60 |

`CORR-EXT2` (printed 170.00 m²) measures 119.8 m² between its drawn walls; the printed figure is kept as printed. `Passage` 31.89 m² is the lobby in front of Store A242 and A243 plus the strip between A243 and A245.

### 6.3 Labels

Space labels show the CAD name, the room number and the printed area (`05` §8.5). Service rooms keep their CAD names: `UPS`, `Electrical Room`. Toilets inside the H.O.D suites keep their CAD names (`Toilet A239A`, `Toilet A238A`); the two in the east suite are unlabelled in the drawing and stay unlabelled.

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
| V08 | Nodes and waypoints of same-floor edges lie inside the floor outline (`OUTDOOR` edges run outside it and are not checked) | E |
| V09 | Standard profile: graph is connected | E |
| V10 | Accessible profile: all accessible nodes are mutually reachable | E |
| V11 | Standard evacuation from every node (no hazards) returns `SAFE_ROUTE` | E |
| V12 | Every **mapped** floor (one whose `plan_json.is_placeholder` is not `true`, §6.1) has ≥ 1 QR anchor, and every mapped non-ground floor has ≥ 1 refuge. A placeholder floor holds only stair and lift cores pending its CAD and needs neither. A mapped floor without an anchor, or a mapped upper floor without a refuge, fails (`tests/data.test.js` carries a failing fixture for each) | E |
| V13 | Every building has ≥ 2 exits, ≥ 1 of them accessible | E |
| V14 | `is_qr_anchor = 1` only for types ENTRANCE, EXIT, LOBBY, CORRIDOR, STAIRS, LIFT, REFUGE | E |
| V15 | `is_transit` defaults hold (transit ⇔ type ∈ {LOBBY, CORRIDOR, STAIRS, LIFT, RAMP}) unless the node carries `"transit_override": {"value": 0\|1, "reason": "…"}` in the dataset (dataset 2.0.0: the five ground stair exits and `G_ENTRANCE`, §5.3) | E |
| V16 | Every `edges.cctv` refers to an existing feed in the same building | E |
| V17 | `plan_json.spaces[].node` refers to a node on the same floor. Every routable room-type node has exactly one space | E |
| V18 | `room_no` unique per building | E |
| V19 | Every node has `name_kn` (non-empty) | E |
| V20 | Every alias, lower-cased and NFKC-normalised, resolves to ≤ 8 nodes. Shared category aliases such as "cse lab" are allowed, and the voice engine disambiguates by distance | W |

## 8. Canonical dataset file — `data/campus-graph.json`

```json
{
  "schema_version": "bw-dataset/1",
  "dataset_version": "3.0.0",
  "reference_model": true,
  "notes": "CSE_BLOCK: 2F sourced from Adm-2Flr.pdf CAD (vector extraction, 0.1604 m per PDF point); G/1F CAD, east-wing room numbers, step heights and safety sign-offs pending verification (Gates A1/A2/A4). DEMO_ACCESS_BLOCK is a synthetic universal-design model (is_demo) and describes no BIET building.",
  "constants": { "stair_equiv_m": 18.0, "lift_equiv_m": 30.0, "walk_speed_mps": 1.2, "accessible_speed_mps": 0.8 },
  "buildings": [
    {
      "building_id": "CSE_BLOCK",
      "name": "Administrative Block — Computer Science Department",
      "name_kn": "ಆಡಳಿತ ಕಟ್ಟಡ — ಕಂಪ್ಯೂಟರ್ ಸೈನ್ಸ್ ವಿಭಾಗ",
      "short_name": "Admin Block · CSE",
      "campus": "BIET Davanagere",
      "default_floor": "2F",
      "m_per_unit": 0.1,
      "viewbox": [0, 0, 1029, 886],
      "north_deg": 0,
      "assembly_point": "Assembly Point A — to be designated by the safety officer (Gate A5); verify on site",
      "floors": [ { "floor_code": "2F", "level_index": 2, "name": "Second Floor", "name_kn": "…", "short_label": "2F", "elevation_m": 7.2, "plan": { "schema": "bw-plan/2" } } ],
      "nodes": [ { "code": "2F_CLASSROOM_A241", "floor": "2F", "type": "CLASSROOM", "name": "Class Room A241", "name_kn": "ತರಗತಿ ಕೊಠಡಿ A241", "room_no": "A241", "x": 202.7, "y": 526.1, "is_exit": 0, "is_accessible": 1, "is_refuge": 0, "is_qr_anchor": 0, "is_transit": 0, "aliases": ["a241", "class room a241"] } ],
      "edges": [ { "code": "E28", "from": "2F_CORR_AD1_PASS", "to": "2F_PASSAGE_N_S", "type": "STEPS", "distance_m": 6.7, "rise_m": 0, "is_accessible": 0, "waypoints": [], "cctv": "CAM-03" } ],
      "cctv_feeds": [ { "feed_code": "CAM-01", "floor": "2F", "name": "2F — 10'0\" Wide Corridor Corr-Ad2", "name_kn": "…", "x": 312.8, "y": 460.9, "capacity_persons": 32 } ],
      "hazard_presets": [ { "code": "SMOKE_STAIRS_C", "label": "Smoke — Central Staircase (by the Lift)", "label_kn": "ಹೊಗೆ — ಕೇಂದ್ರ ಮೆಟ್ಟಿಲು (ಲಿಫ್ಟ್ ಪಕ್ಕ)", "hazard_type": "SMOKE", "edges": ["E72", "E73"], "nodes": [] } ]
    }
  ]
}
```

The arrays above are abbreviated in this document. Their full contents are exactly §5.2–§5.9, §6 and §9. The API shape served to clients is defined in `04` §4.4. The server maps each preset's `label` to `label_en` there.

## 9. Hazard presets (`buildings.hazard_presets`)

Presets are one-tap bundles in the hazard drawer. Each still resolves to explicit edge and node codes.

| Preset code | Label (EN) | Label (KN) | hazard_type | Edges | Nodes |
|---|---|---|---|---|---|
| `SMOKE_STAIRS_C` | Smoke — Central Staircase (by the Lift) | ಹೊಗೆ — ಕೇಂದ್ರ ಮೆಟ್ಟಿಲು (ಲಿಫ್ಟ್ ಪಕ್ಕ) | SMOKE | E72, E73 | — |
| `SMOKE_STAIRS_A2D` | Smoke — Staircase A2d (south-west) | ಹೊಗೆ — ಮೆಟ್ಟಿಲು A2d (ನೈಋತ್ಯ) | SMOKE | E74, E75 | — |
| `SMOKE_STAIRS_E` | Smoke — East Staircase | ಹೊಗೆ — ಪೂರ್ವ ಮೆಟ್ಟಿಲು | SMOKE | E76, E77 | — |
| `SMOKE_STAIRS_N` | Smoke — North Staircase | ಹೊಗೆ — ಉತ್ತರ ಮೆಟ್ಟಿಲು | SMOKE | E70, E71 | — |
| `FIRE_CORR_AD2` | Fire — 10'0" Wide Corridor Corr-Ad2 | ಬೆಂಕಿ — ಕಾರಿಡಾರ್ Corr-Ad2 | FIRE | E04, E05 | — |
| `FIRE_CORR_AD1` | Fire — Corridor Corr-Ad1 (Lift lobby) | ಬೆಂಕಿ — ಕಾರಿಡಾರ್ Corr-Ad1 (ಲಿಫ್ಟ್ ಲಾಬಿ) | FIRE | E07, E08, E09 | — |
| `FIRE_CORR_AD5` | Fire — Corridor Corr-Ad5 (CSE wing) | ಬೆಂಕಿ — ಕಾರಿಡಾರ್ Corr-Ad5 | FIRE | E25 | — |
| `BLOCK_PASSAGE_STEPS` | Passage steps to Aryabhata blocked | ಆರ್ಯಭಟ ಪ್ಯಾಸೇಜ್ ಮೆಟ್ಟಿಲುಗಳು ಮುಚ್ಚಿವೆ | BLOCKED | E28 | — |
| `LIFT_OUT` | Lift out of service | ಲಿಫ್ಟ್ ಸೇವೆಯಲ್ಲಿಲ್ಲ | OUT_OF_SERVICE | E78, E79 | — |
| `BLOCK_ENTRANCE` | Ground Entrance blocked | ನೆಲ ಮಹಡಿ ಪ್ರವೇಶ ಮುಚ್ಚಿದೆ | BLOCKED | — | G_ENTRANCE |
| `DRILL_ALL_2F_STAIRS` | Drill — All 2F Stairs Blocked | ಅಭ್ಯಾಸ — ಎರಡನೇ ಮಹಡಿಯ ಎಲ್ಲಾ ಮೆಟ್ಟಿಲುಗಳು ಮುಚ್ಚಿವೆ | BLOCKED | E68, E70, E72, E74, E76 | — |

`DRILL_ALL_2F_STAIRS` blocks the top flight of all five staircases: standard evacuation from any 2F node then returns `NO_SAFE_ROUTE` (lifts are never used in an emergency), which exercises the Wait Point and Rescue SOS path (`04` §7, `07` TC-E-06).

Individual edges and nodes can also be toggled directly by tapping them on the map while the drawer is in "Edit hazards" mode (`05` §7.3.4).

## 10. `DEMO_ACCESS_BLOCK` — synthetic universal-design reference model

> **SYNTHETIC DEMO — Illustrates 1:12 Universal Design ramps (not BIET's real Admin Block).** Nothing in this section describes a BIET building. It exists because the real Administrative Block has **no ramp** (`CSE_BLOCK` keeps zero ramps, §5.1), yet the step-free profile, ramp gradients, the "Compare Standard vs. Step-Free" card (`05` §14.6) and the lift-exclusion rule in emergencies need a building in which they can be shown and tested.

### 10.1 Flags and identity

| Field | Value |
|---|---|
| `building_id` | `DEMO_ACCESS_BLOCK` (codes prefixed `DA_`, edges `DA_E01`…`DA_E67`, feed `DA-CAM-01`) |
| `is_demo` | `true` — excluded from the dashboard's real counts unless it is selected (`04` §11.1), never in the default plaque set (§5.7), always shown with the demo banner |
| `reference_model` | `true` |
| `short_name` | Access Demo Block |
| `demo_banner` / `demo_banner_kn` | "SYNTHETIC DEMO — Illustrates 1:12 Universal Design ramps (not BIET's real Admin Block)" / Kannada equivalent |
| `campus` | Synthetic demo (not a BIET building) |
| `m_per_unit` | 0.05 (viewbox 1000 × 640 units = 50 m × 32 m) |
| Floors | `G` (0, 0.00 m), `1F` (1, 3.60 m), `2F` (2, 7.20 m); all three are mapped (`bw-plan/1`) |
| Nodes / segments | 62 nodes, 67 segments (134 directed arcs) |
| Node types | CORRIDOR 24 · CLASSROOM 7 · STAIRS 6 · LOBBY 4 · OFFICE 4 · AMENITY 3 · LIFT 3 · LAB 2 · EXIT 2 · RAMP 2 · REFUGE 2 · ENTRANCE 1 · HALL 1 · LIBRARY 1 |
| Segment types | CORRIDOR 35 · DOORWAY 20 · STAIRS 4 · STEPS 3 · RAMP 3 · LIFT 2 |
| QR anchors | 6: `DA_G_MAIN_ENT`, `DA_G_LOBBY`, `DA_1F_LOBBY`, `DA_1F_REFUGE`, `DA_2F_LOBBY`, `DA_2F_REFUGE` (every floor has one) |
| Exits | 3: `DA_G_MAIN_ENT` (step-free by the front ramp), `DA_G_EXIT_W` (step-free, 1:15.8 discharge ramp), `DA_G_EXIT_E` (3 external steps, **not** accessible) |
| Refuges | `DA_1F_REFUGE`, `DA_2F_REFUGE` (fire-rated refuge rooms on the lobby) |

### 10.2 Level changes on the ground floor

| Segment | What it is | rise_m | Horizontal run | Gradient | Risers (rise ÷ 0.15, `04` §6.11) |
|---|---|---|---|---|---|
| `DA_E01` | Front steps, entrance → foyer | +0.45 | 9.00 m | — (STEPS) | 3 |
| `DA_E03` | Front ramp beside the steps | +0.45 | 6.00 m | **1:13.3** (0.075) | — |
| `DA_E05` | Split-level steps, foyer → central lobby | +0.35 | 9.00 m | — (STEPS) | 2 |
| `DA_E07` | Interior split-level ramp | +0.35 | 4.20 m | **1:12.0** (0.0833, the V05 limit) | — |
| `DA_E09` | West discharge ramp, corridor → `DA_G_EXIT_W` | −0.30 | 4.75 m | **1:15.8** (0.0632) | — |
| `DA_E10` | East external steps, corridor → `DA_G_EXIT_E` | −0.45 | 1.75 m | — (STEPS) | 3 |

Every ramp passes V05 (|rise| ÷ run ≤ 1/12). The demo's plan (`bw-plan/1`) draws the ramps, the steps (`plan.steps[].risers`, linked to their segment by `plan.steps[].edge`), both staircases and the lift on every floor.

### 10.3 Reference routes (router output over dataset 3.0.0; acceptance values in `07` §6.14)

| From → To | Standard | Step-free (accessible) | Steps avoided |
|---|---|---|---|
| `DA_G_MAIN_ENT` → `DA_G_LOBBY` | 18.0 m, 15 s (front steps + split-level steps) | 36.0 m, 45 s (front ramp + split-level ramp) | 5 risers |
| `DA_G_MAIN_ENT` → `DA_2F_LAB` | 77.8 m, 65 s (front steps, split-level ramp, West Staircase 2 flights) | 130.3 m, 163 s (both ramps, lift G → 2F) | 3 risers + 2 stair flights |
| `DA_G_MAIN_ENT` → `DA_1F_CLASS_SE` | 67.5 m, 56 s | 90.5 m, 113 s (lift G → 1F) | 5 risers + 1 stair flight |

| Evacuation (no hazards) | Standard | Accessible |
|---|---|---|
| from `DA_2F_LAB` | `SAFE_ROUTE` 62.5 m via the West Staircase to `DA_G_EXIT_W` | `NO_SAFE_ROUTE` / `NO_ACCESSIBLE_EXIT` → shelter at `DA_2F_REFUGE` (22.3 m): the lift is never used in an emergency (`04` §7.2) |
| from `DA_1F_CLASS_SE` | `SAFE_ROUTE` | `NO_SAFE_ROUTE` → `DA_1F_REFUGE` (22.0 m) |
| from `DA_G_SEMINAR` | `SAFE_ROUTE` | `SAFE_ROUTE` 7.8 m over the west discharge ramp |

With the preset `DA_RAMP_CLOSED` (front ramp blocked), the accessible route `DA_G_MAIN_ENT` → `DA_G_LOBBY` returns `NO_ROUTE` / `NO_ACCESSIBLE_PATH`: the steps are never offered to a step-free user.

### 10.4 Hazard presets

| Preset code | Label (EN) | hazard_type | Edges |
|---|---|---|---|
| `DA_SMOKE_STAIR_W` | Smoke — Demo West Staircase | SMOKE | DA_E62, DA_E63 |
| `DA_LIFT_OUT` | Demo lift out of service | OUT_OF_SERVICE | DA_E66, DA_E67 |
| `DA_RAMP_CLOSED` | Demo front ramp closed | BLOCKED | DA_E03 |

### 10.5 Node manifest (62 nodes)

| Code | Floor | Type | Name (EN) | Name (KN) | Room | x | y | Exit | Acc | Refuge | QR |
|---|---|---|---|---|---|---|---|---|---|---|---|
| `DA_G_MAIN_ENT` | G | ENTRANCE | Demo Main Entrance | ಪ್ರದರ್ಶನ ಮುಖ್ಯ ಪ್ರವೇಶ | – | 500 | 590 | ✔ | ✔ | – | ✔ |
| `DA_G_RAMP` | G | RAMP | Front Ramp (1:13.3) | ಮುಂಭಾಗದ ಇಳಿಜಾರು (1:13.3) | – | 600 | 590 | – | ✔ | – | – |
| `DA_G_RAMP_TOP` | G | CORRIDOR | Front Ramp – top landing | ಮುಂಭಾಗದ ಇಳಿಜಾರು – ಮೇಲಿನ ತಂಗುದಾಣ | – | 600 | 470 | – | ✔ | – | – |
| `DA_G_FOYER` | G | LOBBY | Demo Foyer | ಪ್ರದರ್ಶನ ಮುಂಭಾಗದ ಕೋಣೆ | – | 500 | 410 | – | ✔ | – | – |
| `DA_G_IRAMP_FOOT` | G | RAMP | Split-level Ramp (1:12) | ಒಳಗಿನ ಇಳಿಜಾರು (1:12) | – | 420 | 410 | – | ✔ | – | – |
| `DA_G_IRAMP_TOP` | G | CORRIDOR | Split-level Ramp – top landing | ಒಳಗಿನ ಇಳಿಜಾರು – ಮೇಲಿನ ತಂಗುದಾಣ | – | 420 | 326 | – | ✔ | – | – |
| `DA_G_EXIT_W` | G | EXIT | Demo West Exit (ramp 1:15.8) | ಪ್ರದರ್ಶನ ಪಶ್ಚಿಮ ನಿರ್ಗಮನ (ಇಳಿಜಾರು) | – | 75 | 230 | ✔ | ✔ | – | – |
| `DA_G_EXIT_E` | G | EXIT | Demo East Exit (3 steps) | ಪ್ರದರ್ಶನ ಪೂರ್ವ ನಿರ್ಗಮನ (3 ಮೆಟ್ಟಿಲು) | – | 935 | 230 | ✔ | – | – | – |
| `DA_G_LOBBY` | G | LOBBY | Demo Central Lobby | ಪ್ರದರ್ಶನ ಕೇಂದ್ರ ಲಾಬಿ | – | 500 | 230 | – | ✔ | – | ✔ |
| `DA_G_CORR_170` | G | CORRIDOR | Demo Corridor – G x170 | ಪ್ರದರ್ಶನ ಕಾರಿಡಾರ್ – ನೆಲ x170 | – | 170 | 230 | – | ✔ | – | – |
| `DA_G_CORR_315` | G | CORRIDOR | Demo Corridor – G x315 | ಪ್ರದರ್ಶನ ಕಾರಿಡಾರ್ – ನೆಲ x315 | – | 315 | 230 | – | ✔ | – | – |
| `DA_G_CORR_455` | G | CORRIDOR | Demo Corridor – G x455 | ಪ್ರದರ್ಶನ ಕಾರಿಡಾರ್ – ನೆಲ x455 | – | 455 | 230 | – | ✔ | – | – |
| `DA_G_CORR_595` | G | CORRIDOR | Demo Corridor – G x595 | ಪ್ರದರ್ಶನ ಕಾರಿಡಾರ್ – ನೆಲ x595 | – | 595 | 230 | – | ✔ | – | – |
| `DA_G_CORR_705` | G | CORRIDOR | Demo Corridor – G x705 | ಪ್ರದರ್ಶನ ಕಾರಿಡಾರ್ – ನೆಲ x705 | – | 705 | 230 | – | ✔ | – | – |
| `DA_G_CORR_820` | G | CORRIDOR | Demo Corridor – G x820 | ಪ್ರದರ್ಶನ ಕಾರಿಡಾರ್ – ನೆಲ x820 | – | 820 | 230 | – | ✔ | – | – |
| `DA_G_CORR_900` | G | CORRIDOR | Demo Corridor – G x900 | ಪ್ರದರ್ಶನ ಕಾರಿಡಾರ್ – ನೆಲ x900 | – | 900 | 230 | – | ✔ | – | – |
| `DA_G_STAIR_W` | G | STAIRS | Demo West Staircase | ಪ್ರದರ್ಶನ ಪಶ್ಚಿಮ ಮೆಟ್ಟಿಲು | – | 315 | 185 | – | ✔ | – | – |
| `DA_G_STAIR_E` | G | STAIRS | Demo East Staircase | ಪ್ರದರ್ಶನ ಪೂರ್ವ ಮೆಟ್ಟಿಲು | – | 900 | 185 | – | ✔ | – | – |
| `DA_G_LIFT` | G | LIFT | Demo Lift | ಪ್ರದರ್ಶನ ಲಿಫ್ಟ್ | – | 595 | 175 | – | ✔ | – | – |
| `DA_1F_CORR_170` | 1F | CORRIDOR | Demo Corridor – 1F x170 | ಪ್ರದರ್ಶನ ಕಾರಿಡಾರ್ – 1ನೇ ಮಹಡಿ x170 | – | 170 | 230 | – | ✔ | – | – |
| `DA_1F_CORR_315` | 1F | CORRIDOR | Demo Corridor – 1F x315 | ಪ್ರದರ್ಶನ ಕಾರಿಡಾರ್ – 1ನೇ ಮಹಡಿ x315 | – | 315 | 230 | – | ✔ | – | – |
| `DA_1F_CORR_455` | 1F | CORRIDOR | Demo Corridor – 1F x455 | ಪ್ರದರ್ಶನ ಕಾರಿಡಾರ್ – 1ನೇ ಮಹಡಿ x455 | – | 455 | 230 | – | ✔ | – | – |
| `DA_1F_CORR_595` | 1F | CORRIDOR | Demo Corridor – 1F x595 | ಪ್ರದರ್ಶನ ಕಾರಿಡಾರ್ – 1ನೇ ಮಹಡಿ x595 | – | 595 | 230 | – | ✔ | – | – |
| `DA_1F_CORR_705` | 1F | CORRIDOR | Demo Corridor – 1F x705 | ಪ್ರದರ್ಶನ ಕಾರಿಡಾರ್ – 1ನೇ ಮಹಡಿ x705 | – | 705 | 230 | – | ✔ | – | – |
| `DA_1F_CORR_820` | 1F | CORRIDOR | Demo Corridor – 1F x820 | ಪ್ರದರ್ಶನ ಕಾರಿಡಾರ್ – 1ನೇ ಮಹಡಿ x820 | – | 820 | 230 | – | ✔ | – | – |
| `DA_1F_CORR_900` | 1F | CORRIDOR | Demo Corridor – 1F x900 | ಪ್ರದರ್ಶನ ಕಾರಿಡಾರ್ – 1ನೇ ಮಹಡಿ x900 | – | 900 | 230 | – | ✔ | – | – |
| `DA_1F_STAIR_W` | 1F | STAIRS | Demo West Staircase – 1F | ಪ್ರದರ್ಶನ ಪಶ್ಚಿಮ ಮೆಟ್ಟಿಲು – 1ನೇ ಮಹಡಿ | – | 315 | 185 | – | ✔ | – | – |
| `DA_1F_STAIR_E` | 1F | STAIRS | Demo East Staircase – 1F | ಪ್ರದರ್ಶನ ಪೂರ್ವ ಮೆಟ್ಟಿಲು – 1ನೇ ಮಹಡಿ | – | 900 | 185 | – | ✔ | – | – |
| `DA_1F_LIFT` | 1F | LIFT | Demo Lift – 1F | ಪ್ರದರ್ಶನ ಲಿಫ್ಟ್ – 1ನೇ ಮಹಡಿ | – | 595 | 175 | – | ✔ | – | – |
| `DA_1F_LOBBY` | 1F | LOBBY | Demo Lobby – 1F | ಪ್ರದರ್ಶನ ಲಾಬಿ – 1ನೇ ಮಹಡಿ | – | 500 | 230 | – | ✔ | – | ✔ |
| `DA_2F_CORR_170` | 2F | CORRIDOR | Demo Corridor – 2F x170 | ಪ್ರದರ್ಶನ ಕಾರಿಡಾರ್ – 2ನೇ ಮಹಡಿ x170 | – | 170 | 230 | – | ✔ | – | – |
| `DA_2F_CORR_315` | 2F | CORRIDOR | Demo Corridor – 2F x315 | ಪ್ರದರ್ಶನ ಕಾರಿಡಾರ್ – 2ನೇ ಮಹಡಿ x315 | – | 315 | 230 | – | ✔ | – | – |
| `DA_2F_CORR_455` | 2F | CORRIDOR | Demo Corridor – 2F x455 | ಪ್ರದರ್ಶನ ಕಾರಿಡಾರ್ – 2ನೇ ಮಹಡಿ x455 | – | 455 | 230 | – | ✔ | – | – |
| `DA_2F_CORR_595` | 2F | CORRIDOR | Demo Corridor – 2F x595 | ಪ್ರದರ್ಶನ ಕಾರಿಡಾರ್ – 2ನೇ ಮಹಡಿ x595 | – | 595 | 230 | – | ✔ | – | – |
| `DA_2F_CORR_705` | 2F | CORRIDOR | Demo Corridor – 2F x705 | ಪ್ರದರ್ಶನ ಕಾರಿಡಾರ್ – 2ನೇ ಮಹಡಿ x705 | – | 705 | 230 | – | ✔ | – | – |
| `DA_2F_CORR_820` | 2F | CORRIDOR | Demo Corridor – 2F x820 | ಪ್ರದರ್ಶನ ಕಾರಿಡಾರ್ – 2ನೇ ಮಹಡಿ x820 | – | 820 | 230 | – | ✔ | – | – |
| `DA_2F_CORR_900` | 2F | CORRIDOR | Demo Corridor – 2F x900 | ಪ್ರದರ್ಶನ ಕಾರಿಡಾರ್ – 2ನೇ ಮಹಡಿ x900 | – | 900 | 230 | – | ✔ | – | – |
| `DA_2F_STAIR_W` | 2F | STAIRS | Demo West Staircase – 2F | ಪ್ರದರ್ಶನ ಪಶ್ಚಿಮ ಮೆಟ್ಟಿಲು – 2ನೇ ಮಹಡಿ | – | 315 | 185 | – | ✔ | – | – |
| `DA_2F_STAIR_E` | 2F | STAIRS | Demo East Staircase – 2F | ಪ್ರದರ್ಶನ ಪೂರ್ವ ಮೆಟ್ಟಿಲು – 2ನೇ ಮಹಡಿ | – | 900 | 185 | – | ✔ | – | – |
| `DA_2F_LIFT` | 2F | LIFT | Demo Lift – 2F | ಪ್ರದರ್ಶನ ಲಿಫ್ಟ್ – 2ನೇ ಮಹಡಿ | – | 595 | 175 | – | ✔ | – | – |
| `DA_2F_LOBBY` | 2F | LOBBY | Demo Lobby – 2F | ಪ್ರದರ್ಶನ ಲಾಬಿ – 2ನೇ ಮಹಡಿ | – | 500 | 230 | – | ✔ | – | ✔ |
| `DA_G_CLASS` | G | CLASSROOM | Demo Classroom DG-01 | ಪ್ರದರ್ಶನ ತರಗತಿ DG-01 | DG-01 | 170 | 175 | – | ✔ | – | – |
| `DA_G_READING` | G | LIBRARY | Demo Reading Room | ಪ್ರದರ್ಶನ ವಾಚನಾಲಯ | DG-02 | 455 | 175 | – | ✔ | – | – |
| `DA_G_WC` | G | AMENITY | Demo Accessible Washroom – G | ಪ್ರದರ್ಶನ ಸುಗಮ್ಯ ಶೌಚಾಲಯ – ನೆಲ | – | 705 | 175 | – | ✔ | – | – |
| `DA_G_HELP` | G | OFFICE | Demo Help Desk | ಪ್ರದರ್ಶನ ಸಹಾಯ ಕೇಂದ್ರ | DG-03 | 820 | 175 | – | ✔ | – | – |
| `DA_G_SEMINAR` | G | HALL | Demo Seminar Hall | ಪ್ರದರ್ಶನ ಸೆಮಿನಾರ್ ಸಭಾಂಗಣ | DG-04 | 170 | 290 | – | ✔ | – | – |
| `DA_G_RECEPTION` | G | OFFICE | Demo Reception | ಪ್ರದರ್ಶನ ಸ್ವಾಗತ ಕಚೇರಿ | DG-05 | 820 | 290 | – | ✔ | – | – |
| `DA_1F_LAB` | 1F | LAB | Demo Computer Lab D1-01 | ಪ್ರದರ್ಶನ ಕಂಪ್ಯೂಟರ್ ಲ್ಯಾಬ್ D1-01 | D1-01 | 170 | 175 | – | ✔ | – | – |
| `DA_1F_CLASS_N` | 1F | CLASSROOM | Demo Classroom D1-02 | ಪ್ರದರ್ಶನ ತರಗತಿ D1-02 | D1-02 | 455 | 175 | – | ✔ | – | – |
| `DA_1F_WC` | 1F | AMENITY | Demo Accessible Washroom – 1F | ಪ್ರದರ್ಶನ ಸುಗಮ್ಯ ಶೌಚಾಲಯ – 1ನೇ ಮಹಡಿ | – | 705 | 175 | – | ✔ | – | – |
| `DA_1F_STAFF` | 1F | OFFICE | Demo Staff Room D1-03 | ಪ್ರದರ್ಶನ ಸಿಬ್ಬಂದಿ ಕೊಠಡಿ D1-03 | D1-03 | 820 | 175 | – | ✔ | – | – |
| `DA_1F_CLASS_SW` | 1F | CLASSROOM | Demo Classroom D1-04 | ಪ್ರದರ್ಶನ ತರಗತಿ D1-04 | D1-04 | 170 | 290 | – | ✔ | – | – |
| `DA_1F_REFUGE` | 1F | REFUGE | Demo Fire-rated Refuge Room – 1F | ಪ್ರದರ್ಶನ ಅಗ್ನಿ-ನಿರೋಧಕ ಆಶ್ರಯ ಕೊಠಡಿ – 1ನೇ ಮಹಡಿ | D1-RF | 500 | 290 | – | ✔ | ✔ | ✔ |
| `DA_1F_CLASS_SE` | 1F | CLASSROOM | Demo Classroom D1-05 | ಪ್ರದರ್ಶನ ತರಗತಿ D1-05 | D1-05 | 820 | 290 | – | ✔ | – | – |
| `DA_2F_LAB` | 2F | LAB | Demo Computer Lab D2-01 | ಪ್ರದರ್ಶನ ಕಂಪ್ಯೂಟರ್ ಲ್ಯಾಬ್ D2-01 | D2-01 | 170 | 175 | – | ✔ | – | – |
| `DA_2F_CLASS_N` | 2F | CLASSROOM | Demo Classroom D2-02 | ಪ್ರದರ್ಶನ ತರಗತಿ D2-02 | D2-02 | 455 | 175 | – | ✔ | – | – |
| `DA_2F_WC` | 2F | AMENITY | Demo Accessible Washroom – 2F | ಪ್ರದರ್ಶನ ಸುಗಮ್ಯ ಶೌಚಾಲಯ – 2ನೇ ಮಹಡಿ | – | 705 | 175 | – | ✔ | – | – |
| `DA_2F_STAFF` | 2F | OFFICE | Demo Staff Room D2-03 | ಪ್ರದರ್ಶನ ಸಿಬ್ಬಂದಿ ಕೊಠಡಿ D2-03 | D2-03 | 820 | 175 | – | ✔ | – | – |
| `DA_2F_CLASS_SW` | 2F | CLASSROOM | Demo Classroom D2-04 | ಪ್ರದರ್ಶನ ತರಗತಿ D2-04 | D2-04 | 170 | 290 | – | ✔ | – | – |
| `DA_2F_REFUGE` | 2F | REFUGE | Demo Fire-rated Refuge Room – 2F | ಪ್ರದರ್ಶನ ಅಗ್ನಿ-ನಿರೋಧಕ ಆಶ್ರಯ ಕೊಠಡಿ – 2ನೇ ಮಹಡಿ | D2-RF | 500 | 290 | – | ✔ | ✔ | ✔ |
| `DA_2F_CLASS_SE` | 2F | CLASSROOM | Demo Classroom D2-05 | ಪ್ರದರ್ಶನ ತರಗತಿ D2-05 | D2-05 | 820 | 290 | – | ✔ | – | – |
| `DA_G_CORR_420` | G | CORRIDOR | Demo Corridor – G x420 | ಪ್ರದರ್ಶನ ಕಾರಿಡಾರ್ – ನೆಲ x420 | – | 420 | 230 | – | ✔ | – | – |

### 10.6 Segment manifest (67 segments)

| Code | From | To | Type | distance_m | rise_m | Acc | CCTV |
|---|---|---|---|---|---|---|---|
| `DA_E01` | `DA_G_MAIN_ENT` | `DA_G_FOYER` | STEPS | 9.00 | 0.45 | – | – |
| `DA_E02` | `DA_G_MAIN_ENT` | `DA_G_RAMP` | CORRIDOR | 5.00 | 0.00 | ✔ | – |
| `DA_E03` | `DA_G_RAMP` | `DA_G_RAMP_TOP` | RAMP | 6.00 | 0.45 | ✔ | – |
| `DA_E04` | `DA_G_RAMP_TOP` | `DA_G_FOYER` | CORRIDOR | 8.00 | 0.00 | ✔ | – |
| `DA_E05` | `DA_G_FOYER` | `DA_G_LOBBY` | STEPS | 9.00 | 0.35 | – | – |
| `DA_E06` | `DA_G_FOYER` | `DA_G_IRAMP_FOOT` | CORRIDOR | 4.00 | 0.00 | ✔ | – |
| `DA_E07` | `DA_G_IRAMP_FOOT` | `DA_G_IRAMP_TOP` | RAMP | 4.20 | 0.35 | ✔ | – |
| `DA_E08` | `DA_G_IRAMP_TOP` | `DA_G_CORR_420` | CORRIDOR | 4.80 | 0.00 | ✔ | – |
| `DA_E09` | `DA_G_CORR_170` | `DA_G_EXIT_W` | RAMP | 4.75 | -0.30 | ✔ | – |
| `DA_E10` | `DA_G_CORR_900` | `DA_G_EXIT_E` | STEPS | 1.75 | -0.45 | – | – |
| `DA_E11` | `DA_G_CORR_170` | `DA_G_CORR_315` | CORRIDOR | 7.25 | 0.00 | ✔ | – |
| `DA_E12` | `DA_G_CORR_315` | `DA_G_CORR_420` | CORRIDOR | 5.25 | 0.00 | ✔ | DA-CAM-01 |
| `DA_E13` | `DA_G_CORR_420` | `DA_G_CORR_455` | CORRIDOR | 1.75 | 0.00 | ✔ | DA-CAM-01 |
| `DA_E14` | `DA_G_CORR_455` | `DA_G_LOBBY` | CORRIDOR | 2.25 | 0.00 | ✔ | DA-CAM-01 |
| `DA_E15` | `DA_G_LOBBY` | `DA_G_CORR_595` | CORRIDOR | 4.75 | 0.00 | ✔ | – |
| `DA_E16` | `DA_G_CORR_595` | `DA_G_CORR_705` | CORRIDOR | 5.50 | 0.00 | ✔ | – |
| `DA_E17` | `DA_G_CORR_705` | `DA_G_CORR_820` | CORRIDOR | 5.75 | 0.00 | ✔ | – |
| `DA_E18` | `DA_G_CORR_820` | `DA_G_CORR_900` | CORRIDOR | 4.00 | 0.00 | ✔ | – |
| `DA_E19` | `DA_1F_CORR_170` | `DA_1F_CORR_315` | CORRIDOR | 7.25 | 0.00 | ✔ | – |
| `DA_E20` | `DA_1F_CORR_315` | `DA_1F_CORR_455` | CORRIDOR | 7.00 | 0.00 | ✔ | – |
| `DA_E21` | `DA_1F_CORR_455` | `DA_1F_LOBBY` | CORRIDOR | 2.25 | 0.00 | ✔ | – |
| `DA_E22` | `DA_1F_LOBBY` | `DA_1F_CORR_595` | CORRIDOR | 4.75 | 0.00 | ✔ | – |
| `DA_E23` | `DA_1F_CORR_595` | `DA_1F_CORR_705` | CORRIDOR | 5.50 | 0.00 | ✔ | – |
| `DA_E24` | `DA_1F_CORR_705` | `DA_1F_CORR_820` | CORRIDOR | 5.75 | 0.00 | ✔ | – |
| `DA_E25` | `DA_1F_CORR_820` | `DA_1F_CORR_900` | CORRIDOR | 4.00 | 0.00 | ✔ | – |
| `DA_E26` | `DA_2F_CORR_170` | `DA_2F_CORR_315` | CORRIDOR | 7.25 | 0.00 | ✔ | – |
| `DA_E27` | `DA_2F_CORR_315` | `DA_2F_CORR_455` | CORRIDOR | 7.00 | 0.00 | ✔ | – |
| `DA_E28` | `DA_2F_CORR_455` | `DA_2F_LOBBY` | CORRIDOR | 2.25 | 0.00 | ✔ | – |
| `DA_E29` | `DA_2F_LOBBY` | `DA_2F_CORR_595` | CORRIDOR | 4.75 | 0.00 | ✔ | – |
| `DA_E30` | `DA_2F_CORR_595` | `DA_2F_CORR_705` | CORRIDOR | 5.50 | 0.00 | ✔ | – |
| `DA_E31` | `DA_2F_CORR_705` | `DA_2F_CORR_820` | CORRIDOR | 5.75 | 0.00 | ✔ | – |
| `DA_E32` | `DA_2F_CORR_820` | `DA_2F_CORR_900` | CORRIDOR | 4.00 | 0.00 | ✔ | – |
| `DA_E33` | `DA_G_STAIR_W` | `DA_G_CORR_315` | CORRIDOR | 2.25 | 0.00 | ✔ | – |
| `DA_E34` | `DA_G_STAIR_E` | `DA_G_CORR_900` | CORRIDOR | 2.25 | 0.00 | ✔ | – |
| `DA_E35` | `DA_G_LIFT` | `DA_G_CORR_595` | CORRIDOR | 2.75 | 0.00 | ✔ | – |
| `DA_E36` | `DA_1F_STAIR_W` | `DA_1F_CORR_315` | CORRIDOR | 2.25 | 0.00 | ✔ | – |
| `DA_E37` | `DA_1F_STAIR_E` | `DA_1F_CORR_900` | CORRIDOR | 2.25 | 0.00 | ✔ | – |
| `DA_E38` | `DA_1F_LIFT` | `DA_1F_CORR_595` | CORRIDOR | 2.75 | 0.00 | ✔ | – |
| `DA_E39` | `DA_2F_STAIR_W` | `DA_2F_CORR_315` | CORRIDOR | 2.25 | 0.00 | ✔ | – |
| `DA_E40` | `DA_2F_STAIR_E` | `DA_2F_CORR_900` | CORRIDOR | 2.25 | 0.00 | ✔ | – |
| `DA_E41` | `DA_2F_LIFT` | `DA_2F_CORR_595` | CORRIDOR | 2.75 | 0.00 | ✔ | – |
| `DA_E42` | `DA_G_CLASS` | `DA_G_CORR_170` | DOORWAY | 2.75 | 0.00 | ✔ | – |
| `DA_E43` | `DA_G_READING` | `DA_G_CORR_455` | DOORWAY | 2.75 | 0.00 | ✔ | – |
| `DA_E44` | `DA_G_WC` | `DA_G_CORR_705` | DOORWAY | 2.75 | 0.00 | ✔ | – |
| `DA_E45` | `DA_G_HELP` | `DA_G_CORR_820` | DOORWAY | 2.75 | 0.00 | ✔ | – |
| `DA_E46` | `DA_G_SEMINAR` | `DA_G_CORR_170` | DOORWAY | 3.00 | 0.00 | ✔ | – |
| `DA_E47` | `DA_G_RECEPTION` | `DA_G_CORR_820` | DOORWAY | 3.00 | 0.00 | ✔ | – |
| `DA_E48` | `DA_1F_LAB` | `DA_1F_CORR_170` | DOORWAY | 2.75 | 0.00 | ✔ | – |
| `DA_E49` | `DA_1F_CLASS_N` | `DA_1F_CORR_455` | DOORWAY | 2.75 | 0.00 | ✔ | – |
| `DA_E50` | `DA_1F_WC` | `DA_1F_CORR_705` | DOORWAY | 2.75 | 0.00 | ✔ | – |
| `DA_E51` | `DA_1F_STAFF` | `DA_1F_CORR_820` | DOORWAY | 2.75 | 0.00 | ✔ | – |
| `DA_E52` | `DA_1F_CLASS_SW` | `DA_1F_CORR_170` | DOORWAY | 3.00 | 0.00 | ✔ | – |
| `DA_E53` | `DA_1F_REFUGE` | `DA_1F_LOBBY` | DOORWAY | 3.00 | 0.00 | ✔ | – |
| `DA_E54` | `DA_1F_CLASS_SE` | `DA_1F_CORR_820` | DOORWAY | 3.00 | 0.00 | ✔ | – |
| `DA_E55` | `DA_2F_LAB` | `DA_2F_CORR_170` | DOORWAY | 2.75 | 0.00 | ✔ | – |
| `DA_E56` | `DA_2F_CLASS_N` | `DA_2F_CORR_455` | DOORWAY | 2.75 | 0.00 | ✔ | – |
| `DA_E57` | `DA_2F_WC` | `DA_2F_CORR_705` | DOORWAY | 2.75 | 0.00 | ✔ | – |
| `DA_E58` | `DA_2F_STAFF` | `DA_2F_CORR_820` | DOORWAY | 2.75 | 0.00 | ✔ | – |
| `DA_E59` | `DA_2F_CLASS_SW` | `DA_2F_CORR_170` | DOORWAY | 3.00 | 0.00 | ✔ | – |
| `DA_E60` | `DA_2F_REFUGE` | `DA_2F_LOBBY` | DOORWAY | 3.00 | 0.00 | ✔ | – |
| `DA_E61` | `DA_2F_CLASS_SE` | `DA_2F_CORR_820` | DOORWAY | 3.00 | 0.00 | ✔ | – |
| `DA_E62` | `DA_G_STAIR_W` | `DA_1F_STAIR_W` | STAIRS | 18.00 | 0.00 | – | – |
| `DA_E63` | `DA_1F_STAIR_W` | `DA_2F_STAIR_W` | STAIRS | 18.00 | 0.00 | – | – |
| `DA_E64` | `DA_G_STAIR_E` | `DA_1F_STAIR_E` | STAIRS | 18.00 | 0.00 | – | – |
| `DA_E65` | `DA_1F_STAIR_E` | `DA_2F_STAIR_E` | STAIRS | 18.00 | 0.00 | – | – |
| `DA_E66` | `DA_G_LIFT` | `DA_1F_LIFT` | LIFT | 30.00 | 0.00 | ✔ | – |
| `DA_E67` | `DA_1F_LIFT` | `DA_2F_LIFT` | LIFT | 30.00 | 0.00 | ✔ | – |

## 11. Platform data (v3.0.0)

### 11.1 What lives where

| Data | Table | Keyed by | Served by | Changes `graph_version`? |
|---|---|---|---|---|
| Staff seating | `staff_assignments` | `staff_id` (`st_` + 16 hex), room by `node_code` | `GET /api/staff` | No |
| Room details and aliases | `room_overrides` | (`building_id`, `node_code`) | `GET /api/room-overrides` | **No** — the graph and its QR URLs stay byte-identical; the client and the server search index merge the override at read time |
| Timetable | `timetable_entries` | `entry_id`; day 1–7 (ISO, Monday = 1); minutes after local midnight, campus time zone `Asia/Kolkata` | `GET /api/timetable` | No |
| Announcements | `announcements` | `announcement_id` | `GET /api/announcements` | No |
| Safety assets | `safety_assets` | `asset_id`; plan coordinates on a floor | `GET /api/safety-assets` (never inside `/api/graph`, so its gzip budget is unchanged) | No |
| Knowledge-base edits | `kb_overrides` | KB `entry_id` | merged into `GET /api/knowledge` | No |
| Map Studio graphs | `studio_graphs` | `building_id` | merged into `/api/buildings` and `/api/graph` once published | Yes, for that building only (its own hash) |
| Map underlays | `map_underlays` + `map_underlay_chunks` | `underlay_id` (`ul_` + 16 hex) | `GET /api/underlays/:id` | No |

Every write records `updated_by` (the `X-Admin-Actor` header, else `admin`). The server validates `building_id` against the served buildings and `node_code` against that building's served graph before it writes.

### 11.2 Studio graphs and the read-time merge

- `payload_json` holds the **draft**: one complete building in dataset form (`building_id`, names, `m_per_unit`, `viewbox`, `floors` with `plan`, `nodes`, `edges`, `cctv_feeds`, `hazard_presets`) plus `base_graph_version`, the dataset graph it started from. `published_json` holds the last published copy; `status` is `PUBLISHED` when the draft equals it, else `DRAFT`.
- **Origin `OVERLAY_FLOOR`** (Option A) starts from a dataset building and replaces one floor (typically a placeholder such as `CSE_BLOCK` `G` or `1F`) with a traced plan (`bw-plan/1`, spaces as rectangles). The building keeps its `building_id`, its other floors, its feeds and its presets. **Origin `CUSTOM_BUILDING`** (Option B) is a new building with a new `building_id`, no feeds and no presets.
- **Publish** runs V01–V20 (§7) on the candidate together with every other served building (codes stay globally unique), refuses on any error, then stores `published_json`. Both stores then serve the published copy in `listBuildings()` and `getGraph()` with `source: "STUDIO"` in place of the dataset building of the same id (`source: "DATASET"`), recomputing its `graph_version` from its own rows. The dataset seed never sees it, so restarts and reseeds keep it.
- In MySQL mode a `CUSTOM_BUILDING` publish also upserts its `buildings` row (metadata only, `hazard_presets = '[]'`) so that hazards and SOS alerts in it satisfy their foreign keys; deleting the Studio building sets that row's `is_active = 0` and never deletes `hazard_events` or `rescue_alerts` rows.
- **Revert / Delete** (`DELETE /api/admin/studio/:buildingId`) removes the Studio record: an overlay falls back to the dataset building; a custom building disappears.
- If the dataset building changed after an overlay was published (its current dataset `graph_version` differs from `base_graph_version`), the admin page shows "Dataset changed since publish" with Revert.

### 11.3 Seed rows

The repository ships `data/platform-seed.json`. At boot each store inserts its rows **once, by fixed id** (`INSERT IGNORE`); a row an admin soft-deletes stays deleted, and an edited seed row is never overwritten.

| Seed | Building | Rows | Marking |
|---|---|---|---|
| Safety assets | `CSE_BLOCK` 2F | 6 (3 extinguishers, 1 hose reel, 2 first-aid boxes) at corridor junctions | `survey_status = PENDING_SURVEY`; each label names the place only ("Corr-Ad2, by Staff A240"), because the card already shows the type as its title and the amber "Demo location — pending survey" badge (`05` §14.8) on every pin until an admin marks it `VERIFIED`. Lists and pin tooltips put the type first ("Fire extinguisher — Corr-Ad2, by Staff A240") |
| Safety assets | `DEMO_ACCESS_BLOCK` | 6 | `PENDING_SURVEY`, synthetic building |
| Timetable | `CSE_BLOCK` 2F classrooms | 8 sample sessions | `is_sample = 1`, title "Sample session (demo — edit in Admin)", no course codes and no faculty names; the navigator shows a "Sample" badge on them |
| Timetable | `DEMO_ACCESS_BLOCK` | 8 sample sessions | `is_sample = 1` |

No staff names, announcements or room overrides are seeded: the department enters real staff seating itself (CSV template, `04` §11.4).

### 11.4 Underlays

An underlay is the background image an admin traces over in the Studio (PNG, WebP, JPEG or SVG; a PDF is rasterised in the browser by pdf.js to at most 2400 px on the long side and uploaded as PNG or WebP). Limits: ≤ 6 MB decoded, split into ≤ 24 chunks of ≤ 256 KB decoded each, sent base64 in JSON. `finalize` reassembles the chunks, checks the count, the byte size and the SHA-256, sniffs the bytes against the declared MIME type and marks the row `READY`. Underlays are working files: the navigator never shows them.
