'use strict';
/*
 * Dual-mode DataStore (docs/02 §5.3): MySqlStore (TiDB Cloud Starter or MySQL 8) and JsonStore.
 * Configuration comes only from the object passed to createStore(); this module never reads process.env.
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { PlatformStore } = require('./services/platform-store.js');

const ROOT = __dirname;
const DATASET_PATH = path.join(ROOT, 'data', 'campus-graph.json');
const KNOWLEDGE_PATH = path.join(ROOT, 'data', 'knowledge-base.json');
const SCHEMA_PATH = path.join(ROOT, 'schema.sql');
const RUNTIME_PATH = path.join(ROOT, 'data', 'runtime-state.json');

const ALPHA = 1.5;
const LIVE_TTL_MS = 2000;
const SNAPSHOT_REFRESH_MS = 300000;
const HEALTH_PING_TTL_MS = 15000;
const OUTBOX_RETRY_MS = 15000;
const CONNECTION_MAX_AGE_MS = 300000;
const JSON_SAVE_INTERVAL_MS = 2000;
const TABLES = ['buildings', 'floors', 'nodes', 'edges', 'cctv_feeds', 'rescue_alerts', 'hazard_events',
  'staff_assignments', 'room_overrides', 'timetable_entries', 'announcements', 'safety_assets', 'kb_overrides',
  'studio_graphs', 'map_underlays', 'map_underlay_chunks'];
const KB_EDITABLE = ['title_en', 'title_kn', 'answer_en', 'answer_kn', 'speech_en', 'speech_kn', 'facts'];
const CONNECTION_ERRORS = new Set(['PROTOCOL_CONNECTION_LOST', 'ECONNRESET', 'EPIPE', 'ETIMEDOUT', 'ECONNREFUSED']);
const CROCKFORD = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
const TRANSITIONS = { OPEN: ['ACKNOWLEDGED', 'RESOLVED', 'CANCELLED'], ACKNOWLEDGED: ['RESOLVED', 'CANCELLED'], RESOLVED: [], CANCELLED: [] };

class AppError extends Error {
  constructor(status, code, message, details) {
    super(message || code);
    this.status = status;
    this.code = code;
    this.details = details || null;
  }
}

// ------------------------------------------------------------------ canonical data helpers

function sortKeysDeep(v) {
  if (Array.isArray(v)) { return v.map(sortKeysDeep); }
  if (v && typeof v === 'object') {
    const out = {};
    Object.keys(v).sort().forEach((k) => { out[k] = sortKeysDeep(v[k]); });
    return out;
  }
  return v;
}

function canonicalJson(v) {
  if (Array.isArray(v)) { return '[' + v.map(canonicalJson).join(',') + ']'; }
  if (v && typeof v === 'object') {
    return '{' + Object.keys(v).sort().map((k) => JSON.stringify(k) + ':' + canonicalJson(v[k])).join(',') + '}';
  }
  return JSON.stringify(v === undefined ? null : v);
}

const num = (v) => (v === null || v === undefined ? v : Number(v));
const flag = (v) => (v ? 1 : 0);
const byCode = (k) => (a, b) => (a[k] < b[k] ? -1 : a[k] > b[k] ? 1 : 0);

function floorRow(f) {
  return {
    floor_code: f.floor_code, level_index: num(f.level_index), name: f.name, name_kn: f.name_kn,
    short_label: f.short_label, elevation_m: num(f.elevation_m), plan: sortKeysDeep(f.plan || f.plan_json || {})
  };
}
function nodeRow(n) {
  return {
    code: n.code, floor: n.floor, type: n.type, name: n.name, name_kn: n.name_kn,
    room_no: n.room_no === undefined ? null : n.room_no, x: num(n.x), y: num(n.y),
    is_exit: flag(n.is_exit), is_accessible: flag(n.is_accessible), is_refuge: flag(n.is_refuge),
    is_qr_anchor: flag(n.is_qr_anchor), is_transit: flag(n.is_transit), aliases: (n.aliases || []).slice()
  };
}
function edgeRow(e) {
  return {
    code: e.code, from: e.from, to: e.to, type: e.type, distance_m: num(e.distance_m), rise_m: num(e.rise_m || 0),
    is_accessible: flag(e.is_accessible), waypoints: (e.waypoints || []).map((p) => [num(p[0]), num(p[1])]),
    cctv: e.cctv || null
  };
}
function feedRow(f) {
  return {
    feed_code: f.feed_code, floor: f.floor, name: f.name, name_kn: f.name_kn === undefined ? null : f.name_kn,
    x: num(f.x), y: num(f.y), capacity_persons: num(f.capacity_persons)
  };
}
function presetRow(p) {
  return {
    code: p.code, label_en: p.label_en || p.label, label_kn: p.label_kn, hazard_type: p.hazard_type,
    edges: (p.edges || []).slice(), nodes: (p.nodes || []).slice()
  };
}

function graphVersionFromRows(rows) {
  const body = canonicalJson({
    floors: rows.floors.map(floorRow).sort(byCode('floor_code')),
    nodes: rows.nodes.map(nodeRow).sort(byCode('code')),
    edges: rows.edges.map(edgeRow).sort(byCode('code')),
    feeds: rows.feeds.map(feedRow).sort(byCode('feed_code'))
  });
  return crypto.createHash('sha256').update(body, 'utf8').digest('hex').slice(0, 12);
}

function datasetBuilding(dataset, buildingId) {
  const b = dataset.buildings.find((x) => x.building_id === buildingId);
  if (!b) { throw new AppError(404, 'BUILDING_NOT_FOUND', `Unknown building '${buildingId}'.`); }
  return b;
}

function rowsFromDataset(dataset, buildingId) {
  const b = datasetBuilding(dataset, buildingId);
  return {
    building: {
      building_id: b.building_id, name: b.name, name_kn: b.name_kn, short_name: b.short_name, campus: b.campus,
      default_floor: b.default_floor, m_per_unit: num(b.m_per_unit), viewbox: b.viewbox.map(num), north_deg: num(b.north_deg || 0),
      assembly_point: b.assembly_point === undefined ? null : b.assembly_point
    },
    floors: b.floors, nodes: b.nodes, edges: b.edges, feeds: b.cctv_feeds || [], presets: b.hazard_presets || []
  };
}

function graphVersionOf(dataset, buildingId) {
  return graphVersionFromRows(rowsFromDataset(dataset, buildingId));
}

function buildGraphPayload(meta, rows) {
  const floors = rows.floors.map(floorRow).sort((a, b) => a.level_index - b.level_index);
  const level = {};
  floors.forEach((f) => { level[f.floor_code] = f.level_index; });
  const nodes = rows.nodes.map(nodeRow).sort((a, b) => (level[a.floor] - level[b.floor]) || (a.code < b.code ? -1 : a.code > b.code ? 1 : 0));
  return {
    graph_version: graphVersionFromRows(rows),
    dataset_version: meta.dataset_version,
    reference_model: !!meta.reference_model,
    constants: {
      alpha: ALPHA,
      stair_equiv_m: num(meta.constants.stair_equiv_m),
      lift_equiv_m: num(meta.constants.lift_equiv_m),
      walk_speed_mps: num(meta.constants.walk_speed_mps),
      accessible_speed_mps: num(meta.constants.accessible_speed_mps)
    },
    building: {
      building_id: rows.building.building_id, name: rows.building.name, name_kn: rows.building.name_kn,
      short_name: rows.building.short_name, campus: rows.building.campus, default_floor: rows.building.default_floor,
      m_per_unit: rows.building.m_per_unit, viewbox: rows.building.viewbox, north_deg: rows.building.north_deg,
      assembly_point: rows.building.assembly_point, hazard_presets: rows.presets.map(presetRow)
    },
    floors,
    nodes,
    edges: rows.edges.map(edgeRow).sort(byCode('code')),
    cctv_feeds: rows.feeds.map(feedRow).sort(byCode('feed_code'))
  };
}

function datasetMeta(dataset) {
  return { dataset_version: dataset.dataset_version, reference_model: dataset.reference_model, constants: dataset.constants };
}

// ------------------------------------------------------------------ building payload decoration and the Studio merge (docs/03 §11.2)

// is_demo, source and the demo banner are read-time fields: they never enter graph_version.
function decorate(payload, src, source) {
  const b = payload.building;
  b.is_demo = !!(src && src.is_demo === true);
  b.source = source;
  if (b.is_demo) {
    b.demo_banner = src.demo_banner || null;
    b.demo_banner_kn = src.demo_banner_kn || null;
  }
  return payload;
}

function rowsFromBuilding(b) {
  return {
    building: {
      building_id: b.building_id, name: b.name, name_kn: b.name_kn, short_name: b.short_name, campus: b.campus,
      default_floor: b.default_floor, m_per_unit: num(b.m_per_unit), viewbox: b.viewbox.map(num), north_deg: num(b.north_deg || 0),
      assembly_point: b.assembly_point === undefined ? null : b.assembly_point
    },
    floors: b.floors, nodes: b.nodes, edges: b.edges, feeds: b.cctv_feeds || [], presets: b.hazard_presets || []
  };
}

// Shared by both stores: published Studio graphs replace or join the dataset buildings at read time.
const MergedReads = {
  studioPayloads() {
    const meta = datasetMeta(this.dataset);
    const out = new Map();
    this.platform.published().forEach((r) => {
      const cached = this.studioCache.get(r.building_id);
      if (cached && cached.rev === r.published_revision) { out.set(r.building_id, cached.payload); return; }
      const payload = decorate(buildGraphPayload(meta, rowsFromBuilding(r.published)), null, 'STUDIO');
      this.studioCache.set(r.building_id, { rev: r.published_revision, payload });
      out.set(r.building_id, payload);
    });
    Array.from(this.studioCache.keys()).forEach((bid) => { if (!out.has(bid)) { this.studioCache.delete(bid); } });
    return out;
  },
  defaultBuildingId() {
    const first = this.dataset.buildings.find((b) => b.is_demo !== true);
    return first ? first.building_id : (this.dataset.buildings[0] ? this.dataset.buildings[0].building_id : null);
  },
  listBuildings() {
    const merged = new Map(Object.keys(this.payloads).map((bid) => [bid, this.payloads[bid]]));
    this.studioPayloads().forEach((p, bid) => merged.set(bid, p));
    const def = this.defaultBuildingId();
    const rank = (p) => (p.building.building_id === def ? 0 : p.building.is_demo ? 2 : 1);
    return Array.from(merged.values()).sort((a, b) => (rank(a) - rank(b)) ||
      (a.building.building_id < b.building.building_id ? -1 : a.building.building_id > b.building.building_id ? 1 : 0));
  },
  getGraph(buildingId) {
    const studio = this.studioPayloads().get(buildingId);
    if (studio) { return studio; }
    const p = this.payloads[buildingId];
    if (!p) { throw new AppError(404, 'BUILDING_NOT_FOUND', `Unknown building '${buildingId}'.`); }
    return p;
  },
  datasetGraph(buildingId) { return this.payloads[buildingId] || null; },
  // The knowledge base with the admin's kb_overrides merged in (docs/04 §4.11); the file text verbatim when there are none.
  getKnowledge() {
    const edits = this.platform.list('kb');
    if (!edits.length) { return this.kb; }
    if (this.kbCache && this.kbCache.rev === this.platform.revision) { return this.kbCache.kb; }
    const data = JSON.parse(this.kb.text);
    const byId = new Map(edits.map((e) => [e.entry_id, e]));
    let n = 0;
    data.entries = data.entries.map((e) => {
      const o = byId.get(e.id);
      if (!o) { return e; }
      n++;
      const next = Object.assign({}, e);
      KB_EDITABLE.forEach((k) => { if (o.payload_json && Object.prototype.hasOwnProperty.call(o.payload_json, k)) { next[k] = o.payload_json[k]; } });
      next.edited = { by: o.updated_by, at: o.updated_at };
      return next;
    });
    data.overrides = n;
    const kb = { text: JSON.stringify(data, null, 2) + '\n', data };
    this.kbCache = { rev: this.platform.revision, kb };
    return kb;
  },
  fileKnowledge() { return this.kb; }
};

function loadDataset(file) {
  return JSON.parse(fs.readFileSync(file || DATASET_PATH, 'utf8'));
}

function loadKnowledge(file) {
  const text = fs.readFileSync(file || KNOWLEDGE_PATH, 'utf8');
  return { text, data: JSON.parse(text) };
}

function nowIso(clock) { return new Date(clock()).toISOString(); }

function newReference(clock) {
  const d = new Date(clock());
  const yymmdd = String(d.getUTCFullYear() % 100).padStart(2, '0') + String(d.getUTCMonth() + 1).padStart(2, '0') + String(d.getUTCDate()).padStart(2, '0');
  let tail = '';
  for (let i = 0; i < 4; i++) { tail += CROCKFORD[crypto.randomInt(32)]; }
  return `SOS-${yymmdd}-${tail}`;
}

function checkTransition(from, to) {
  if (!TRANSITIONS[from] || !TRANSITIONS[from].includes(to)) {
    throw new AppError(409, 'INVALID_TRANSITION', `An alert in status ${from} cannot become ${to}.`);
  }
}

// ------------------------------------------------------------------ live state (shared shape)

function freshLive(rows, clock) {
  const feeds = {};
  rows.feeds.forEach((f) => {
    feeds[f.feed_code] = { people_count: 0, crowd_density: 0, source: 'SIMULATED', updated_at: nowIso(clock) };
  });
  return { state_version: 0, feeds, hazards: [], updated_at: nowIso(clock) };
}

function liveView(live, stale) {
  return {
    state_version: live.state_version,
    feeds: Object.keys(live.feeds).sort().map((code) => Object.assign({ feed_code: code }, live.feeds[code])),
    hazards: live.hazards.map((h) => Object.assign({}, h)),
    updated_at: live.updated_at,
    stale: !!stale
  };
}

function publicAlert(a) {
  return {
    reference: a.reference, client_ref: a.client_ref, building_id: a.building_id, status: a.status, source: a.source,
    node_code: a.node_code, floor_code: a.floor_code, x: num(a.x), y: num(a.y), people_count: num(a.people_count),
    needs: Array.isArray(a.needs) ? a.needs.slice() : [], message: a.message === undefined ? null : a.message,
    status_note: a.status_note === undefined ? null : a.status_note,
    created_at: a.created_at, acknowledged_at: a.acknowledged_at || null, resolved_at: a.resolved_at || null,
    updated_at: a.updated_at || a.created_at, persisted: a.persisted
  };
}

// ------------------------------------------------------------------ JSON store

class JsonStore {
  constructor(opts) {
    const o = opts || {};
    this.mode = 'json';
    this.reason = o.reason || 'unconfigured';
    this.dataset = o.dataset || loadDataset();
    this.kb = o.knowledge || loadKnowledge();
    this.persist = o.persist === true;
    this.runtimePath = o.runtimePath || RUNTIME_PATH;
    // Where the runtime state is read and written; tests pass an in-memory implementation (no file is written).
    this.io = o.runtimeIO || {
      read: () => fs.readFileSync(this.runtimePath, 'utf8'),
      write: (text) => { const tmp = this.runtimePath + '.tmp'; fs.writeFileSync(tmp, text, 'utf8'); fs.renameSync(tmp, this.runtimePath); }
    };
    this.clock = o.clock || Date.now;
    this.logger = o.logger || null;
    this.payloads = {};
    this.live = {};
    this.alerts = [];
    this.hazardHistory = [];
    this.nextHazardId = 1;
    this.saveTimer = null;
    this.dirty = false;
    this.studioCache = new Map();
    this.kbCache = null;
    this.platformSeed = o.platformSeed;
    this.platform = new PlatformStore({ AppError, mode: 'json', clock: this.clock, logger: this.logger, onChange: () => this.scheduleSave() });
  }

  async init() {
    const meta = datasetMeta(this.dataset);
    this.dataset.buildings.forEach((b) => {
      const rows = rowsFromDataset(this.dataset, b.building_id);
      this.payloads[b.building_id] = decorate(buildGraphPayload(meta, rows), b, 'DATASET');
      this.live[b.building_id] = freshLive(rows, this.clock);
    });
    if (this.persist) { this.loadRuntime(); }
    await this.platform.seed(this.platformSeed, this.dataset.buildings.map((b) => b.building_id));
    return { mode: 'json', details: { reason: this.reason } };
  }

  loadRuntime() {
    let saved;
    try {
      saved = JSON.parse(this.io.read());
    } catch (err) {
      return;
    }
    if (!saved || typeof saved !== 'object') { return; }
    Object.keys(saved.live || {}).forEach((bid) => {
      const cur = this.live[bid];
      const s = saved.live[bid];
      if (!cur || !s) { return; }
      cur.state_version = Number(s.state_version) || 0;
      Object.keys(s.feeds || {}).forEach((f) => { if (cur.feeds[f]) { cur.feeds[f] = Object.assign({}, cur.feeds[f], s.feeds[f]); } });
      cur.hazards = Array.isArray(s.hazards) ? s.hazards : [];
      cur.updated_at = s.updated_at || cur.updated_at;
    });
    this.alerts = Array.isArray(saved.alerts) ? saved.alerts : [];
    this.nextHazardId = Number(saved.next_hazard_id) || 1;
    if (saved.platform) { this.platform.restore(saved.platform); }
    Object.keys(saved.live || {}).forEach((bid) => {
      if (this.live[bid] || !saved.live[bid]) { return; }
      const s = saved.live[bid];
      this.live[bid] = { state_version: Number(s.state_version) || 0, feeds: s.feeds || {}, hazards: Array.isArray(s.hazards) ? s.hazards : [], updated_at: s.updated_at || nowIso(this.clock) };
    });
  }

  scheduleSave() {
    if (!this.persist) { return; }
    this.dirty = true;
    if (this.saveTimer) { return; }
    this.saveTimer = setTimeout(() => { this.saveTimer = null; this.saveNow(); }, JSON_SAVE_INTERVAL_MS);
    if (this.saveTimer.unref) { this.saveTimer.unref(); }
  }

  saveNow() {
    if (!this.persist || !this.dirty) { return; }
    this.dirty = false;
    const body = JSON.stringify({ live: this.live, alerts: this.alerts, next_hazard_id: this.nextHazardId, platform: this.platform.snapshot() });
    try {
      this.io.write(body);
    } catch (err) {
      if (this.logger) { this.logger.warn({ msg: 'runtime_state_write_failed', error: err.code || err.message }); }
    }
  }

  getMode() { return 'json'; }

  // Live state of a building; a published Studio building gets a fresh one on first use.
  liveOf(buildingId) {
    if (!this.live[buildingId]) {
      const p = this.getGraph(buildingId);
      const feeds = {};
      p.cctv_feeds.forEach((f) => { feeds[f.feed_code] = { people_count: 0, crowd_density: 0, source: 'SIMULATED', updated_at: nowIso(this.clock) }; });
      this.live[buildingId] = { state_version: 0, feeds, hazards: [], updated_at: nowIso(this.clock) };
    }
    return this.live[buildingId];
  }

  async getLiveState(buildingId) {
    this.getGraph(buildingId);
    return liveView(this.liveOf(buildingId), false);
  }

  async setHazards(buildingId, entries, actor) {
    const live = this.liveOf(buildingId);
    const now = nowIso(this.clock);
    live.hazards.forEach((h) => { this.hazardHistory.push(Object.assign({}, h, { cleared_at: now, cleared_by: actor })); });
    live.hazards = entries.map((e) => ({
      hazard_id: this.nextHazardId++, target_kind: e.target_kind, target_code: e.target_code, hazard_type: e.hazard_type,
      preset_code: e.preset_code || null, note: e.note || null, set_by: actor, created_at: now
    }));
    live.state_version += 1;
    live.updated_at = now;
    this.scheduleSave();
    return liveView(live, false);
  }

  async clearHazards(buildingId, actor) { return this.setHazards(buildingId, [], actor); }

  async setFeedDensity(buildingId, feedCode, values) {
    const live = this.liveOf(buildingId);
    const now = nowIso(this.clock);
    live.feeds[feedCode] = { people_count: values.people_count, crowd_density: values.crowd_density, source: values.source, updated_at: now };
    live.state_version += 1;
    live.updated_at = now;
    this.scheduleSave();
    return { feed: Object.assign({ feed_code: feedCode }, live.feeds[feedCode]), state_version: live.state_version };
  }

  async findAlertByClientRef(clientRef) {
    const a = this.alerts.find((x) => x.client_ref === clientRef);
    return a ? publicAlert(a) : null;
  }

  async createRescueAlert(alert) {
    const existing = this.alerts.find((x) => x.client_ref === alert.client_ref);
    if (existing) { return { alert: publicAlert(existing), persisted: existing.persisted, created: false }; }
    let reference;
    do { reference = newReference(this.clock); } while (this.alerts.some((x) => x.reference === reference));
    const now = nowIso(this.clock);
    const row = Object.assign({}, alert, {
      reference, status: 'OPEN', status_note: null, created_at: now, acknowledged_at: null, resolved_at: null,
      updated_at: now, persisted: 'json'
    });
    this.alerts.push(row);
    this.scheduleSave();
    return { alert: publicAlert(row), persisted: 'json', created: true };
  }

  async listRescueAlerts(q) {
    return this.alerts
      .filter((a) => (!q.buildingId || a.building_id === q.buildingId) && (!q.status || q.status.includes(a.status)))
      .sort((a, b) => (a.created_at < b.created_at ? 1 : a.created_at > b.created_at ? -1 : (a.reference < b.reference ? 1 : -1)))
      .slice(0, q.limit || 50)
      .map(publicAlert);
  }

  async updateRescueAlert(reference, change) {
    const a = this.alerts.find((x) => x.reference === reference);
    if (!a) { throw new AppError(404, 'ALERT_NOT_FOUND', `Unknown alert '${reference}'.`); }
    checkTransition(a.status, change.status);
    const now = nowIso(this.clock);
    a.status = change.status;
    a.status_note = change.note || a.status_note || null;
    if (change.status === 'ACKNOWLEDGED') { a.acknowledged_at = now; }
    if (change.status === 'RESOLVED' || change.status === 'CANCELLED') { a.resolved_at = now; }
    a.updated_at = now;
    this.scheduleSave();
    return publicAlert(a);
  }

  async health() {
    return { mode: 'json', connected: false, latency_ms: null, durable: false, reason: this.reason, outbox_pending: 0 };
  }

  async close() {
    if (this.saveTimer) { clearTimeout(this.saveTimer); this.saveTimer = null; }
    this.saveNow();
  }
}

// ------------------------------------------------------------------ alert outbox (MySQL mode)

class Outbox {
  constructor(insertFn, opts) {
    const o = opts || {};
    this.insertFn = insertFn;
    this.items = new Map();
    this.logger = o.logger || null;
    this.retryMs = o.retryMs || OUTBOX_RETRY_MS;
    this.timer = null;
    this.flushing = null;
  }

  get size() { return this.items.size; }

  add(alert) {
    this.items.set(alert.client_ref, alert);
    this.start();
  }

  get(clientRef) { return this.items.get(clientRef) || null; }

  findByReference(reference) {
    for (const a of this.items.values()) { if (a.reference === reference) { return a; } }
    return null;
  }

  list() { return Array.from(this.items.values()); }

  start() {
    if (this.timer || !this.items.size) { return; }
    this.timer = setInterval(() => { this.flush(); }, this.retryMs);
    if (this.timer.unref) { this.timer.unref(); }
  }

  stop() {
    if (this.timer) { clearInterval(this.timer); this.timer = null; }
  }

  async flush() {
    if (this.flushing) { return this.flushing; }
    this.flushing = (async () => {
      for (const [ref, alert] of Array.from(this.items.entries())) {
        try {
          await this.insertFn(alert);
          this.items.delete(ref);
          if (this.logger) { this.logger.info({ msg: 'outbox_flushed', reference: alert.reference }); }
        } catch (err) {
          if (this.logger) { this.logger.warn({ msg: 'outbox_retry_failed', reference: alert.reference, error: err.code || err.message }); }
          break;
        }
      }
      if (!this.items.size) { this.stop(); }
    })().finally(() => { this.flushing = null; });
    return this.flushing;
  }
}

// ------------------------------------------------------------------ MySQL store

function isConnectionError(err) {
  return !!err && (CONNECTION_ERRORS.has(err.code) || err.fatal === true);
}

function splitSql(text) {
  return text
    .split('\n')
    .filter((line) => !/^\s*--/.test(line))
    .join('\n')
    .split(/;\s*(?:\n|$)/)
    .map((s) => s.trim())
    .filter(Boolean);
}

function isLoopback(host) {
  return host === 'localhost' || host === '127.0.0.1' || host === '::1';
}

class MySqlStore {
  constructor(config, deps) {
    const d = deps || {};
    this.mode = 'mysql';
    this.config = config;
    this.dataset = d.dataset || loadDataset();
    this.kb = d.knowledge || loadKnowledge();
    this.logger = d.logger || null;
    this.clock = d.clock || Date.now;
    this.mysql = d.mysql || null;
    this.pool = d.pool || null;
    this.firstUse = new WeakMap();
    this.payloads = {};
    this.graphCheckedAt = 0;
    this.liveCache = {};
    this.lastGoodLive = {};
    this.lastAlertList = new Map();
    this.healthCache = null;
    this.refreshTimer = null;
    this.outbox = new Outbox((a) => this.insertAlertRow(a), { logger: this.logger });
    this.studioCache = new Map();
    this.kbCache = null;
    this.platformSeed = d.platformSeed;
    this.platform = new PlatformStore({ AppError, mode: 'mysql', clock: this.clock, logger: this.logger, withConnection: (fn, opts) => this.withConnection(fn, opts) });
  }

  log(level, obj) { if (this.logger) { this.logger[level](obj); } }

  createPool() {
    const c = this.config;
    const mysql = this.mysql || require('mysql2/promise');
    const sslOn = c.MYSQL_SSL === 'true' || c.MYSQL_SSL === true;
    const opts = {
      host: c.MYSQL_HOST, port: Number(c.MYSQL_PORT || 3306), user: c.MYSQL_USER, password: c.MYSQL_PASSWORD,
      database: c.MYSQL_DATABASE || 'biet_wayfinding',
      connectionLimit: 5, maxIdle: 2, idleTimeout: 60000, waitForConnections: true, queueLimit: 50,
      connectTimeout: Number(c.DB_CONNECT_TIMEOUT_MS || 5000), enableKeepAlive: true, namedPlaceholders: true,
      timezone: 'Z', decimalNumbers: true, charset: 'utf8mb4'
    };
    if (sslOn) {
      opts.ssl = { minVersion: 'TLSv1.2', rejectUnauthorized: true, verifyIdentity: true };
      if (c.MYSQL_SSL_CA) { opts.ssl.ca = c.MYSQL_SSL_CA; }
    } else {
      if (!isLoopback(c.MYSQL_HOST)) {
        const err = new Error('MYSQL_SSL=false is accepted only for a loopback MYSQL_HOST.');
        err.code = 'INSECURE_REMOTE_DB';
        throw err;
      }
      opts.allowPublicKeyRetrieval = true;
    }
    return mysql.createPool(opts);
  }

  async withConnection(fn, opts) {
    const o = opts || {};
    const attempt = async () => {
      const conn = await this.pool.getConnection();
      if (!this.firstUse.has(conn.connection || conn)) { this.firstUse.set(conn.connection || conn, this.clock()); }
      let started = false;
      try {
        if (o.transaction) {
          await conn.beginTransaction();
          started = true;
        }
        const result = await fn(conn);
        if (o.transaction) { await conn.commit(); }
        return result;
      } catch (err) {
        if (o.transaction && started) {
          try { await conn.rollback(); } catch (rollbackErr) { this.log('warn', { msg: 'rollback_failed', error: rollbackErr.code || rollbackErr.message }); }
        }
        err.beforeStart = o.transaction ? !started : false;
        throw err;
      } finally {
        const born = this.firstUse.get(conn.connection || conn) || this.clock();
        if (this.clock() - born > CONNECTION_MAX_AGE_MS) { conn.destroy(); } else { conn.release(); }
      }
    };
    try {
      return await attempt();
    } catch (err) {
      const retry = isConnectionError(err) && (!o.transaction || err.beforeStart);
      if (!retry) { throw err; }
      return attempt();
    }
  }

  async init() {
    const c = this.config;
    if (!this.pool) { this.pool = this.createPool(); }
    const timeoutMs = Number(c.DB_CONNECT_TIMEOUT_MS || 5000);
    let timer;
    const boot = (async () => {
      await this.withConnection((conn) => conn.query('SELECT 1'));
      await this.ensureSchema();
      const meta = datasetMeta(this.dataset);
      for (const b of this.dataset.buildings) {
        await this.ensureSeed(b.building_id, meta);
      }
      await this.refreshSnapshots();
      await this.platform.seed(this.platformSeed, this.dataset.buildings.map((b) => b.building_id));
    })();
    const timeout = new Promise((resolve, reject) => {
      timer = setTimeout(() => {
        const err = new Error('Database did not answer within DB_CONNECT_TIMEOUT_MS.');
        err.code = 'ETIMEDOUT';
        reject(err);
      }, Math.max(timeoutMs * 6, 30000));
    });
    try {
      await Promise.race([boot, timeout]);
    } finally {
      clearTimeout(timer);
    }
    this.refreshTimer = setInterval(() => {
      this.refreshSnapshots().catch((err) => this.log('warn', { msg: 'snapshot_refresh_failed', error: err.code || err.message }));
    }, SNAPSHOT_REFRESH_MS);
    if (this.refreshTimer.unref) { this.refreshTimer.unref(); }
    return { mode: 'mysql', details: { host: c.MYSQL_HOST } };
  }

  async ensureSchema() {
    const existing = await this.withConnection(async (conn) => {
      const [rows] = await conn.query('SELECT TABLE_NAME AS t FROM information_schema.TABLES WHERE TABLE_SCHEMA = DATABASE()');
      return new Set(rows.map((r) => String(r.t).toLowerCase()));
    });
    const missing = TABLES.filter((t) => !existing.has(t));
    if (!missing.length) { return; }
    if (String(this.config.DB_AUTO_MIGRATE) === 'false') {
      const err = new Error('Missing tables: ' + missing.join(', ') + ' (DB_AUTO_MIGRATE=false).');
      err.code = 'SCHEMA_MISSING';
      throw err;
    }
    const statements = splitSql(fs.readFileSync(SCHEMA_PATH, 'utf8'));
    await this.withConnection(async (conn) => {
      for (const s of statements) { await conn.query(s); }
    });
    this.log('info', { msg: 'schema_created', tables: missing });
  }

  async loadRows(conn, buildingId) {
    const [[b]] = await conn.query(
      'SELECT building_id, name, name_kn, short_name, campus, default_floor, m_per_unit, viewbox_w, viewbox_h, north_deg, assembly_point, hazard_presets FROM buildings WHERE building_id = :b',
      { b: buildingId });
    if (!b) { return null; }
    const [floors] = await conn.query('SELECT floor_id, floor_code, level_index, name, name_kn, short_label, elevation_m, plan_json FROM floors WHERE building_id = :b', { b: buildingId });
    const floorById = {};
    floors.forEach((f) => { floorById[f.floor_id] = f.floor_code; });
    const [nodes] = await conn.query(
      'SELECT node_id, code, floor_id, type, name, name_kn, room_no, x, y, is_exit, is_accessible, is_refuge, is_qr_anchor, is_transit, aliases FROM nodes WHERE building_id = :b',
      { b: buildingId });
    const nodeById = {};
    nodes.forEach((n) => { nodeById[n.node_id] = n.code; });
    const [feeds] = await conn.query('SELECT feed_id, feed_code, floor_id, name, name_kn, x, y, capacity_persons FROM cctv_feeds WHERE building_id = :b', { b: buildingId });
    const feedById = {};
    feeds.forEach((f) => { feedById[f.feed_id] = f.feed_code; });
    const [edges] = await conn.query(
      'SELECT code, from_node_id, to_node_id, type, distance_m, rise_m, is_accessible, waypoints, cctv_feed_id FROM edges WHERE building_id = :b',
      { b: buildingId });
    const parse = (v) => (typeof v === 'string' ? JSON.parse(v) : v);
    return {
      building: {
        building_id: b.building_id, name: b.name, name_kn: b.name_kn, short_name: b.short_name, campus: b.campus,
        default_floor: b.default_floor, m_per_unit: num(b.m_per_unit), viewbox: [0, 0, num(b.viewbox_w), num(b.viewbox_h)],
        north_deg: num(b.north_deg), assembly_point: b.assembly_point
      },
      presets: parse(b.hazard_presets) || [],
      floors: floors.map((f) => ({
        floor_code: f.floor_code, level_index: f.level_index, name: f.name, name_kn: f.name_kn, short_label: f.short_label,
        elevation_m: num(f.elevation_m), plan: parse(f.plan_json)
      })),
      nodes: nodes.map((n) => ({
        code: n.code, floor: floorById[n.floor_id], type: n.type, name: n.name, name_kn: n.name_kn, room_no: n.room_no,
        x: num(n.x), y: num(n.y), is_exit: n.is_exit, is_accessible: n.is_accessible, is_refuge: n.is_refuge,
        is_qr_anchor: n.is_qr_anchor, is_transit: n.is_transit, aliases: parse(n.aliases) || []
      })),
      edges: edges.map((e) => ({
        code: e.code, from: nodeById[e.from_node_id], to: nodeById[e.to_node_id], type: e.type, distance_m: num(e.distance_m),
        rise_m: num(e.rise_m), is_accessible: e.is_accessible, waypoints: parse(e.waypoints) || [],
        cctv: e.cctv_feed_id === null ? null : feedById[e.cctv_feed_id]
      })),
      feeds: feeds.map((f) => ({
        feed_code: f.feed_code, floor: floorById[f.floor_id], name: f.name, name_kn: f.name_kn, x: num(f.x), y: num(f.y),
        capacity_persons: num(f.capacity_persons)
      }))
    };
  }

  async ensureSeed(buildingId, meta) {
    const ds = rowsFromDataset(this.dataset, buildingId);
    const wanted = graphVersionFromRows(ds);
    const b = datasetBuilding(this.dataset, buildingId);
    const result = await this.withConnection(async (conn) => {
      await conn.query(
        `INSERT INTO buildings (building_id, name, name_kn, short_name, campus, default_floor, m_per_unit, viewbox_w, viewbox_h, north_deg, assembly_point, hazard_presets)
         VALUES (:b, :name, :name_kn, :short_name, :campus, :default_floor, :m, :vw, :vh, :north, :assembly, :presets)
         ON DUPLICATE KEY UPDATE is_active = 1`,
        buildingParams(b));
      await conn.query('SELECT state_version FROM buildings WHERE building_id = :b FOR UPDATE', { b: buildingId });
      const stored = await this.loadRows(conn, buildingId);
      const storedVersion = stored && stored.nodes.length ? graphVersionFromRows(stored) : null;
      if (storedVersion === wanted) { return { seeded: false, version: wanted }; }
      if (String(this.config.DB_AUTO_SEED) === 'false') {
        return { seeded: false, mismatch: true, stored: storedVersion, version: wanted };
      }
      const [liveFeeds] = await conn.query('SELECT feed_code, people_count, crowd_density, source FROM cctv_feeds WHERE building_id = :b', { b: buildingId });
      const carry = {};
      liveFeeds.forEach((f) => { carry[f.feed_code] = f; });
      await seedBuilding(conn, b, carry);
      return { seeded: true, from: storedVersion, version: wanted };
    }, { transaction: true });
    if (result.seeded) { this.log('info', { msg: 'building_seeded', building_id: buildingId, from_graph_version: result.from, graph_version: result.version }); }
    if (result.mismatch) { this.log('warn', { msg: 'graph_version_mismatch', building_id: buildingId, stored: result.stored, dataset: result.version }); }
    return result;
  }

  async refreshSnapshots() {
    const meta = datasetMeta(this.dataset);
    const next = {};
    await this.withConnection(async (conn) => {
      const [rows] = await conn.query('SELECT building_id FROM buildings WHERE is_active = 1 ORDER BY building_id');
      for (const r of rows) {
        const loaded = await this.loadRows(conn, r.building_id);
        if (loaded && loaded.nodes.length) {
          const src = this.dataset.buildings.find((b) => b.building_id === r.building_id) || null;
          next[r.building_id] = decorate(buildGraphPayload(meta, loaded), src, 'DATASET');
        }
      }
    });
    this.payloads = next;
    this.graphCheckedAt = this.clock();
    await this.platform.load();
  }

  getMode() { return 'mysql'; }

  async readLive(buildingId) {
    return this.withConnection(async (conn) => {
      const [[b]] = await conn.query('SELECT state_version, updated_at FROM buildings WHERE building_id = :b', { b: buildingId });
      const [feeds] = await conn.query('SELECT feed_code, people_count, crowd_density, source, updated_at FROM cctv_feeds WHERE building_id = :b AND is_active = 1', { b: buildingId });
      const [haz] = await conn.query(
        'SELECT hazard_id, target_kind, target_code, hazard_type, preset_code, note, set_by, created_at FROM hazard_events WHERE building_id = :b AND cleared_at IS NULL ORDER BY hazard_id',
        { b: buildingId });
      const live = { state_version: Number(b ? b.state_version : 0), feeds: {}, hazards: [], updated_at: b ? new Date(b.updated_at).toISOString() : nowIso(this.clock) };
      feeds.forEach((f) => {
        live.feeds[f.feed_code] = {
          people_count: Number(f.people_count), crowd_density: num(f.crowd_density), source: f.source,
          updated_at: new Date(f.updated_at).toISOString()
        };
      });
      live.hazards = haz.map((h) => ({
        hazard_id: Number(h.hazard_id), target_kind: h.target_kind, target_code: h.target_code, hazard_type: h.hazard_type,
        preset_code: h.preset_code, note: h.note, set_by: h.set_by, created_at: new Date(h.created_at).toISOString()
      }));
      return live;
    });
  }

  async getLiveState(buildingId) {
    this.getGraph(buildingId);
    const cached = this.liveCache[buildingId];
    const now = this.clock();
    if (cached && now - cached.at < LIVE_TTL_MS) { return liveView(cached.live, cached.stale); }
    try {
      const live = await this.readLive(buildingId);
      this.lastGoodLive[buildingId] = live;
      this.liveCache[buildingId] = { at: now, live, stale: false };
      return liveView(live, false);
    } catch (err) {
      this.log('warn', { msg: 'live_state_read_failed', building_id: buildingId, error: err.code || err.message });
      const last = this.lastGoodLive[buildingId] || freshLive(rowsFromDataset(this.dataset, buildingId), this.clock);
      this.liveCache[buildingId] = { at: now, live: last, stale: true };
      return liveView(last, true);
    }
  }

  invalidateLive(buildingId) { delete this.liveCache[buildingId]; }

  async setHazards(buildingId, entries, actor) {
    try {
      await this.withConnection(async (conn) => {
        await conn.query('UPDATE hazard_events SET cleared_at = CURRENT_TIMESTAMP(3), cleared_by = :actor WHERE building_id = :b AND cleared_at IS NULL',
          { b: buildingId, actor });
        for (const e of entries) {
          await conn.query(
            `INSERT INTO hazard_events (building_id, target_kind, target_code, hazard_type, preset_code, note, set_by)
             VALUES (:b, :kind, :code, :type, :preset, :note, :actor)`,
            { b: buildingId, kind: e.target_kind, code: e.target_code, type: e.hazard_type, preset: e.preset_code || null, note: e.note || null, actor });
        }
        await conn.query('UPDATE buildings SET state_version = state_version + 1 WHERE building_id = :b', { b: buildingId });
      }, { transaction: true });
    } catch (err) {
      this.log('error', { msg: 'hazard_write_failed', building_id: buildingId, error: err.code || err.message });
      throw new AppError(503, 'DB_UNAVAILABLE', 'The hazard change could not be saved. Nothing was applied.');
    }
    this.invalidateLive(buildingId);
    return this.getLiveState(buildingId);
  }

  async clearHazards(buildingId, actor) { return this.setHazards(buildingId, [], actor); }

  async setFeedDensity(buildingId, feedCode, values) {
    try {
      await this.withConnection(async (conn) => {
        await conn.query('UPDATE cctv_feeds SET people_count = :count, crowd_density = :density, source = :source WHERE feed_code = :feed AND building_id = :b',
          { count: values.people_count, density: values.crowd_density, source: values.source, feed: feedCode, b: buildingId });
        await conn.query('UPDATE buildings SET state_version = state_version + 1 WHERE building_id = :b', { b: buildingId });
      }, { transaction: true });
    } catch (err) {
      this.log('error', { msg: 'feed_write_failed', feed: feedCode, error: err.code || err.message });
      throw new AppError(503, 'DB_UNAVAILABLE', 'The crowd value could not be saved.');
    }
    this.invalidateLive(buildingId);
    const live = await this.getLiveState(buildingId);
    const f = live.feeds.find((x) => x.feed_code === feedCode);
    return { feed: f, state_version: live.state_version };
  }

  async insertAlertRow(a) {
    await this.withConnection(async (conn) => {
      try {
        await conn.query(
          `INSERT INTO rescue_alerts (reference, client_ref, building_id, node_code, floor_code, x, y, source, people_count, needs, message,
             status, status_note, created_at, acknowledged_at, resolved_at)
           VALUES (:reference, :client_ref, :b, :node, :floor, :x, :y, :source, :people, :needs, :message,
             :status, :status_note, :created_at, :ack, :res)`,
          {
            reference: a.reference, client_ref: a.client_ref, b: a.building_id, node: a.node_code, floor: a.floor_code, x: a.x, y: a.y,
            source: a.source, people: a.people_count, needs: JSON.stringify(a.needs || []), message: a.message || null,
            status: a.status || 'OPEN', status_note: a.status_note || null, created_at: new Date(a.created_at),
            ack: a.acknowledged_at ? new Date(a.acknowledged_at) : null, res: a.resolved_at ? new Date(a.resolved_at) : null
          });
      } catch (err) {
        if (err.code === 'ER_DUP_ENTRY' && /client_ref/.test(err.message)) { return; }
        throw err;
      }
    });
  }

  rowToAlert(r) {
    const parse = (v) => (typeof v === 'string' ? JSON.parse(v) : v);
    const iso = (v) => (v ? new Date(v).toISOString() : null);
    return {
      reference: r.reference, client_ref: r.client_ref, building_id: r.building_id, status: r.status, source: r.source,
      node_code: r.node_code, floor_code: r.floor_code, x: num(r.x), y: num(r.y), people_count: Number(r.people_count),
      needs: parse(r.needs) || [], message: r.message, status_note: r.status_note, created_at: iso(r.created_at),
      acknowledged_at: iso(r.acknowledged_at), resolved_at: iso(r.resolved_at), updated_at: iso(r.updated_at), persisted: 'mysql'
    };
  }

  async findAlertByClientRef(clientRef) {
    const pending = this.outbox.get(clientRef);
    if (pending) { return publicAlert(pending); }
    try {
      const rows = await this.withConnection(async (conn) => {
        const [r] = await conn.query('SELECT * FROM rescue_alerts WHERE client_ref = :c', { c: clientRef });
        return r;
      });
      return rows.length ? publicAlert(this.rowToAlert(rows[0])) : null;
    } catch (err) {
      this.log('warn', { msg: 'alert_lookup_failed', error: err.code || err.message });
      return null;
    }
  }

  async createRescueAlert(alert) {
    const existing = await this.findAlertByClientRef(alert.client_ref);
    if (existing) { return { alert: existing, persisted: existing.persisted, created: false }; }
    const now = nowIso(this.clock);
    for (let attempt = 0; attempt < 5; attempt++) {
      const row = Object.assign({}, alert, {
        reference: newReference(this.clock), status: 'OPEN', status_note: null, created_at: now,
        acknowledged_at: null, resolved_at: null, updated_at: now
      });
      try {
        await this.insertAlertRow(row);
        const stored = await this.findAlertByClientRef(alert.client_ref);
        if (stored && stored.reference !== row.reference) { return { alert: stored, persisted: 'mysql', created: false }; }
        row.persisted = 'mysql';
        return { alert: publicAlert(row), persisted: 'mysql', created: true };
      } catch (err) {
        if (err.code === 'ER_DUP_ENTRY' && /reference/.test(err.message)) { continue; }
        this.log('warn', { msg: 'alert_insert_failed_outboxed', reference: row.reference, error: err.code || err.message });
        row.persisted = 'memory';
        this.outbox.add(row);
        return { alert: publicAlert(row), persisted: 'memory', created: true };
      }
    }
    throw new AppError(500, 'INTERNAL_ERROR', 'Could not allocate a unique alert reference.');
  }

  async listRescueAlerts(q) {
    const key = JSON.stringify(q);
    let rows;
    try {
      rows = await this.withConnection(async (conn) => {
        const params = { b: q.buildingId, limit: Number(q.limit || 50) };
        let sql = 'SELECT * FROM rescue_alerts WHERE building_id = :b';
        if (q.status && q.status.length) {
          sql += ' AND status IN (' + q.status.map((s, i) => { params['s' + i] = s; return ':s' + i; }).join(', ') + ')';
        }
        sql += ' ORDER BY created_at DESC, alert_id DESC LIMIT ' + Math.max(1, Math.min(200, params.limit));
        const [r] = await conn.query(sql, params);
        return r.map((x) => this.rowToAlert(x));
      });
      this.lastAlertList.set(key, rows);
    } catch (err) {
      this.log('warn', { msg: 'alert_list_failed', error: err.code || err.message });
      rows = this.lastAlertList.get(key) || [];
    }
    const pending = this.outbox.list().filter((a) => a.building_id === q.buildingId && (!q.status || q.status.includes(a.status)));
    const seen = new Set(rows.map((r) => r.client_ref));
    const merged = rows.concat(pending.filter((p) => !seen.has(p.client_ref)));
    return merged
      .sort((a, b) => (a.created_at < b.created_at ? 1 : a.created_at > b.created_at ? -1 : (a.reference < b.reference ? 1 : -1)))
      .slice(0, q.limit || 50)
      .map(publicAlert);
  }

  async updateRescueAlert(reference, change) {
    const pending = this.outbox.findByReference(reference);
    if (pending) {
      checkTransition(pending.status, change.status);
      const now = nowIso(this.clock);
      pending.status = change.status;
      pending.status_note = change.note || pending.status_note || null;
      if (change.status === 'ACKNOWLEDGED') { pending.acknowledged_at = now; }
      if (change.status === 'RESOLVED' || change.status === 'CANCELLED') { pending.resolved_at = now; }
      pending.updated_at = now;
      return publicAlert(pending);
    }
    let updated;
    try {
      updated = await this.withConnection(async (conn) => {
        const [rows] = await conn.query('SELECT * FROM rescue_alerts WHERE reference = :r FOR UPDATE', { r: reference });
        if (!rows.length) { throw new AppError(404, 'ALERT_NOT_FOUND', `Unknown alert '${reference}'.`); }
        checkTransition(rows[0].status, change.status);
        const sets = ['status = :status', 'status_note = COALESCE(:note, status_note)'];
        if (change.status === 'ACKNOWLEDGED') { sets.push('acknowledged_at = CURRENT_TIMESTAMP(3)'); }
        if (change.status === 'RESOLVED' || change.status === 'CANCELLED') { sets.push('resolved_at = CURRENT_TIMESTAMP(3)'); }
        await conn.query('UPDATE rescue_alerts SET ' + sets.join(', ') + ' WHERE reference = :r', { status: change.status, note: change.note || null, r: reference });
        const [after] = await conn.query('SELECT * FROM rescue_alerts WHERE reference = :r', { r: reference });
        return this.rowToAlert(after[0]);
      }, { transaction: true });
    } catch (err) {
      if (err instanceof AppError) { throw err; }
      this.log('error', { msg: 'alert_update_failed', reference, error: err.code || err.message });
      throw new AppError(503, 'DB_UNAVAILABLE', 'The alert change could not be saved.');
    }
    return publicAlert(updated);
  }

  async health() {
    const now = this.clock();
    if (!this.healthCache || now - this.healthCache.at >= HEALTH_PING_TTL_MS) {
      const t0 = Date.now();
      let connected = false; let latency = null;
      try {
        await this.withConnection((conn) => conn.query('SELECT 1'));
        connected = true;
        latency = Date.now() - t0;
      } catch (err) {
        this.log('warn', { msg: 'health_ping_failed', error: err.code || err.message });
      }
      this.healthCache = { at: now, connected, latency };
    }
    return {
      mode: 'mysql', connected: this.healthCache.connected, latency_ms: this.healthCache.latency,
      durable: true, reason: null, outbox_pending: this.outbox.size
    };
  }

  async close() {
    if (this.refreshTimer) { clearInterval(this.refreshTimer); this.refreshTimer = null; }
    if (this.outbox.size) {
      await Promise.race([this.outbox.flush(), new Promise((resolve) => { const t = setTimeout(resolve, 5000); if (t.unref) { t.unref(); } })]);
    }
    this.outbox.stop();
    if (this.pool) {
      try { await this.pool.end(); } catch (err) { this.log('warn', { msg: 'pool_close_failed', error: err.code || err.message }); }
    }
  }
}

function buildingParams(b) {
  return {
    b: b.building_id, name: b.name, name_kn: b.name_kn || null, short_name: b.short_name, campus: b.campus,
    default_floor: b.default_floor, m: b.m_per_unit, vw: b.viewbox[2], vh: b.viewbox[3], north: b.north_deg || 0,
    assembly: b.assembly_point === undefined ? null : b.assembly_point,
    presets: JSON.stringify((b.hazard_presets || []).map((p) => ({ code: p.code, label: p.label, label_kn: p.label_kn, hazard_type: p.hazard_type, edges: p.edges, nodes: p.nodes })))
  };
}

// In-code seeding (docs/03 §4): child-first delete, building upsert, then floors, feeds, nodes, edges.
async function seedBuilding(conn, b, carry) {
  const bid = b.building_id;
  await conn.query('DELETE FROM edges WHERE building_id = :b', { b: bid });
  await conn.query('DELETE FROM nodes WHERE building_id = :b', { b: bid });
  await conn.query('DELETE FROM cctv_feeds WHERE building_id = :b', { b: bid });
  await conn.query('DELETE FROM floors WHERE building_id = :b', { b: bid });
  await conn.query(
    `INSERT INTO buildings (building_id, name, name_kn, short_name, campus, default_floor, m_per_unit, viewbox_w, viewbox_h, north_deg, assembly_point, hazard_presets, state_version)
     VALUES (:b, :name, :name_kn, :short_name, :campus, :default_floor, :m, :vw, :vh, :north, :assembly, :presets, 1)
     ON DUPLICATE KEY UPDATE name = VALUES(name), name_kn = VALUES(name_kn), short_name = VALUES(short_name), campus = VALUES(campus),
       default_floor = VALUES(default_floor), m_per_unit = VALUES(m_per_unit), viewbox_w = VALUES(viewbox_w), viewbox_h = VALUES(viewbox_h),
       north_deg = VALUES(north_deg), assembly_point = VALUES(assembly_point), hazard_presets = VALUES(hazard_presets),
       state_version = state_version + 1`,
    buildingParams(b));
  const floorId = {};
  for (const f of b.floors) {
    const [r] = await conn.query(
      `INSERT INTO floors (building_id, floor_code, level_index, name, name_kn, short_label, elevation_m, plan_json)
       VALUES (:b, :code, :level, :name, :name_kn, :short, :elev, :plan)`,
      { b: bid, code: f.floor_code, level: f.level_index, name: f.name, name_kn: f.name_kn, short: f.short_label, elev: f.elevation_m, plan: JSON.stringify(f.plan) });
    floorId[f.floor_code] = r.insertId;
  }
  const feedId = {};
  for (const f of b.cctv_feeds || []) {
    const c = carry[f.feed_code];
    const [r] = await conn.query(
      `INSERT INTO cctv_feeds (feed_code, building_id, floor_id, name, name_kn, x, y, capacity_persons, people_count, crowd_density, source)
       VALUES (:code, :b, :floor, :name, :name_kn, :x, :y, :cap, :count, :density, :source)`,
      { code: f.feed_code, b: bid, floor: floorId[f.floor], name: f.name, name_kn: f.name_kn || null, x: f.x, y: f.y, cap: f.capacity_persons,
        count: c ? c.people_count : 0, density: c ? c.crowd_density : 0, source: c ? c.source : 'SIMULATED' });
    feedId[f.feed_code] = r.insertId;
  }
  const nodeId = {};
  for (const n of b.nodes) {
    const [r] = await conn.query(
      `INSERT INTO nodes (code, building_id, floor_id, type, name, name_kn, room_no, x, y, is_exit, is_accessible, is_refuge, is_qr_anchor, is_transit, aliases)
       VALUES (:code, :b, :floor, :type, :name, :name_kn, :room, :x, :y, :exit, :acc, :refuge, :qr, :transit, :aliases)`,
      { code: n.code, b: bid, floor: floorId[n.floor], type: n.type, name: n.name, name_kn: n.name_kn, room: n.room_no === undefined ? null : n.room_no,
        x: n.x, y: n.y, exit: flag(n.is_exit), acc: flag(n.is_accessible), refuge: flag(n.is_refuge), qr: flag(n.is_qr_anchor),
        transit: flag(n.is_transit), aliases: JSON.stringify(n.aliases || []) });
    nodeId[n.code] = r.insertId;
  }
  for (const e of b.edges) {
    await conn.query(
      `INSERT INTO edges (code, building_id, from_node_id, to_node_id, type, distance_m, rise_m, is_accessible, waypoints, cctv_feed_id)
       VALUES (:code, :b, :from, :to, :type, :dist, :rise, :acc, :wp, :feed)`,
      { code: e.code, b: bid, from: nodeId[e.from], to: nodeId[e.to], type: e.type, dist: e.distance_m, rise: e.rise_m || 0,
        acc: flag(e.is_accessible), wp: JSON.stringify(e.waypoints || []), feed: e.cctv ? feedId[e.cctv] : null });
  }
}

// ------------------------------------------------------------------ mode selection (docs/02 §5.3)

async function createStore(config, deps) {
  const c = config || {};
  const d = deps || {};
  const mode = c.DB_MODE || 'auto';
  const json = (reason) => new JsonStore({
    dataset: d.dataset, knowledge: d.knowledge, persist: d.persist === true, runtimePath: d.runtimePath,
    clock: d.clock, logger: d.logger, platformSeed: d.platformSeed, reason
  });
  let store;
  if (mode === 'json') { store = json('forced'); }
  else if (!c.MYSQL_HOST) {
    if (mode === 'mysql') {
      const err = new Error('DB_MODE=mysql needs MYSQL_HOST.');
      err.code = 'DB_UNREACHABLE';
      throw err;
    }
    store = json('unconfigured');
  } else {
    const sql = new MySqlStore(c, d);
    try {
      await sql.init();
      return sql;
    } catch (err) {
      const insecure = err.code === 'INSECURE_REMOTE_DB';
      if (d.logger) {
        d.logger[insecure ? 'error' : 'warn']({ msg: insecure ? 'mysql_ssl_required' : 'mysql_unreachable', error: err.code || err.message });
      }
      try { if (sql.pool) { await sql.pool.end(); } } catch (closeErr) { if (d.logger) { d.logger.warn({ msg: 'pool_close_failed', error: closeErr.code || closeErr.message }); } }
      if (mode === 'mysql') {
        const fatal = new Error('Database unreachable and DB_MODE=mysql.');
        fatal.code = 'DB_UNREACHABLE';
        fatal.cause = err;
        throw fatal;
      }
      store = json('unreachable');
    }
  }
  await store.init();
  return store;
}

Object.assign(JsonStore.prototype, MergedReads);
Object.assign(MySqlStore.prototype, MergedReads);

module.exports = {
  AppError,
  JsonStore,
  MySqlStore,
  Outbox,
  createStore,
  loadDataset,
  loadKnowledge,
  buildGraphPayload,
  rowsFromDataset,
  rowsFromBuilding,
  decorate,
  datasetMeta,
  graphVersionOf,
  graphVersionFromRows,
  canonicalJson,
  sortKeysDeep,
  newReference,
  splitSql,
  DATASET_PATH,
  KNOWLEDGE_PATH,
  SCHEMA_PATH,
  RUNTIME_PATH
};
