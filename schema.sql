-- schema.sql — Smart Indoor Wayfinding (BIET CSE) — schema v3 (v1 tables + v3 platform tables)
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
