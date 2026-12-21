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
