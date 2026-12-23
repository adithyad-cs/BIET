'use strict';
/*
 * PlatformStore — the v3 platform tables (docs/03 §3, §11; docs/02 §5.3).
 * One in-memory cache serves every read synchronously in both modes. In MySQL mode each write goes to the database
 * first with conn.execute and positional `?` placeholders (table and column names come only from PLATFORM_TABLES),
 * then to the cache. In JSON mode the cache is the store, and `snapshot()` / `restore()` let JsonStore persist it.
 */
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const SEED_PATH = path.join(__dirname, '..', 'data', 'platform-seed.json');
const CHUNK_BYTES = 262144;
const MAX_UNDERLAY_BYTES = 6291456;
const MAX_CHUNKS = 24;
const UNDERLAY_MIMES = ['image/png', 'image/webp', 'image/jpeg', 'image/svg+xml'];

// Table specifications: the only source of SQL identifiers in this module.
const PLATFORM_TABLES = {
  staff: {
    table: 'staff_assignments', id: 'staff_id', prefix: 'st_', soft: true,
    cols: ['staff_id', 'building_id', 'node_code', 'full_name', 'full_name_kn', 'designation', 'department', 'seat_label', 'aliases',
      'is_active', 'updated_by', 'created_at', 'updated_at'],
    json: ['aliases'], flags: ['is_active'], times: ['created_at', 'updated_at']
  },
  overrides: {
    table: 'room_overrides', key: ['building_id', 'node_code'], soft: false,
    cols: ['building_id', 'node_code', 'display_name', 'display_name_kn', 'aliases', 'description', 'description_kn', 'updated_by', 'updated_at'],
    json: ['aliases'], flags: [], times: ['updated_at']
  },
  timetable: {
    table: 'timetable_entries', id: 'entry_id', prefix: 'tt_', soft: true,
    cols: ['entry_id', 'building_id', 'node_code', 'day_of_week', 'start_min', 'end_min', 'title', 'title_kn', 'course_code', 'faculty', 'batch',
      'is_sample', 'is_active', 'updated_by', 'updated_at'],
    json: [], flags: ['is_sample', 'is_active'], times: ['updated_at']
  },
  announcements: {
    table: 'announcements', id: 'announcement_id', prefix: 'an_', soft: true,
    cols: ['announcement_id', 'building_id', 'severity', 'title_en', 'title_kn', 'body_en', 'body_kn', 'starts_at', 'ends_at', 'is_active',
      'updated_by', 'created_at', 'updated_at'],
    json: [], flags: ['is_active'], times: ['starts_at', 'ends_at', 'created_at', 'updated_at']
  },
  assets: {
    table: 'safety_assets', id: 'asset_id', prefix: 'sa_', soft: true,
    cols: ['asset_id', 'building_id', 'floor_code', 'asset_type', 'x', 'y', 'label_en', 'label_kn', 'survey_status', 'note', 'is_active',
      'updated_by', 'updated_at'],
    json: [], flags: ['is_active'], times: ['updated_at']
  },
  kb: {
    table: 'kb_overrides', id: 'entry_id', soft: false,
    cols: ['entry_id', 'payload_json', 'updated_by', 'updated_at'], json: ['payload_json'], flags: [], times: ['updated_at']
  }
};
// Columns the database fills itself (defaults / ON UPDATE); never sent on INSERT or UPDATE.
const AUTO_COLS = new Set(['created_at', 'updated_at']);

// Every statement this module runs against a platform table, fixed once at load from the constant specifications
// above. No request value ever becomes part of SQL text: requests only bind values to '?' placeholders.
const STMT = Object.freeze(Object.fromEntries(Object.keys(PLATFORM_TABLES).map((kind) => {
  const spec = PLATFORM_TABLES[kind];
  const ins = spec.cols.filter((c) => !AUTO_COLS.has(c));
  const upd = spec.id ? ins.filter((c) => c !== spec.id) : [];
  const keyCols = spec.key || (spec.id ? [spec.id] : []);
  const ups = ins.filter((c) => keyCols.indexOf(c) < 0);
  return [kind, Object.freeze({
    select: 'SELECT ' + spec.cols.join(', ') + ' FROM ' + spec.table,
    insertCols: Object.freeze(ins),
    insert: 'INSERT INTO ' + spec.table + ' (' + ins.join(', ') + ') VALUES (' + ins.map(() => '?').join(', ') + ')',
    insertIgnore: 'INSERT IGNORE INTO ' + spec.table + ' (' + ins.join(', ') + ') VALUES (' + ins.map(() => '?').join(', ') + ')',
    upsertCols: Object.freeze(ups),
    upsert: 'INSERT INTO ' + spec.table + ' (' + ins.join(', ') + ') VALUES (' + ins.map(() => '?').join(', ') + ')' +
      ' ON DUPLICATE KEY UPDATE ' + ups.map((c) => c + ' = ?').join(', '),
    updateCols: Object.freeze(upd),
    update: spec.id ? 'UPDATE ' + spec.table + ' SET ' + upd.map((c) => c + ' = ?').join(', ') + ' WHERE ' + spec.id + ' = ?' : null,
    softDelete: spec.id ? 'UPDATE ' + spec.table + ' SET is_active = 0, updated_by = ? WHERE ' + spec.id + ' = ?' : null,
    hardDelete: spec.id ? 'DELETE FROM ' + spec.table + ' WHERE ' + spec.id + ' = ?' : null
  })];
})));

function nowIso(clock) { return new Date(clock()).toISOString(); }
function newId(prefix) { return prefix + crypto.randomBytes(8).toString('hex'); }
function iso(v) {
  if (v === null || v === undefined) { return null; }
  if (v instanceof Date) { return v.toISOString(); }
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}
function sqlTime(v) {
  // TIMESTAMP(3) literal in UTC (the pool runs with timezone 'Z').
  if (!v) { return null; }
  return new Date(v).toISOString().replace('T', ' ').replace('Z', '');
}
function keyOf(spec, row) { return spec.key ? spec.key.map((k) => row[k]).join('\u0000') : row[spec.id]; }

class PlatformStore {
  constructor(opts) {
    const o = opts || {};
    this.AppError = o.AppError;
    this.mode = o.mode || 'json';
    this.clock = o.clock || Date.now;
    this.logger = o.logger || null;
    this.withConnection = o.withConnection || null;
    this.onChange = o.onChange || null;
    this.rows = {};
    Object.keys(PLATFORM_TABLES).forEach((k) => { this.rows[k] = new Map(); });
    this.studio = new Map();
    this.underlays = new Map();
    this.chunks = new Map();
    this.revision = 0;
  }

  sql() { return this.mode === 'mysql'; }

  err(status, code, message, details) { return new this.AppError(status, code, message, details); }

  changed() {
    this.revision++;
    if (this.onChange) { this.onChange(); }
  }

  // ---------------------------------------------------------------- loading, seeding, persistence

  fromDb(kind, r) {
    const spec = PLATFORM_TABLES[kind];
    const row = {};
    spec.cols.forEach((c) => {
      let v = r[c];
      if (spec.json.includes(c)) { v = typeof v === 'string' ? JSON.parse(v) : (v === undefined ? null : v); }
      else if (spec.flags.includes(c)) { v = v ? 1 : 0; }
      else if (spec.times.includes(c)) { v = iso(v); }
      else if (v === undefined) { v = null; }
      row[c] = v;
    });
    if (kind === 'assets') { row.x = Number(row.x); row.y = Number(row.y); }
    return row;
  }

  async load() {
    if (!this.sql()) { return; }
    await this.withConnection(async (conn) => {
      for (const kind of Object.keys(PLATFORM_TABLES)) {
        const spec = PLATFORM_TABLES[kind];
        const [rows] = await conn.execute(STMT[kind].select, []);
        const map = new Map();
        rows.forEach((r) => { const row = this.fromDb(kind, r); map.set(keyOf(spec, row), row); });
        this.rows[kind] = map;
      }
      const [studio] = await conn.execute(
        'SELECT building_id, origin, status, revision, base_graph_version, payload_json, published_json, published_revision, published_at, updated_by, updated_at FROM studio_graphs', []);
      const sm = new Map();
      studio.forEach((r) => {
        sm.set(r.building_id, {
          building_id: r.building_id, origin: r.origin, status: r.status, revision: Number(r.revision), base_graph_version: r.base_graph_version,
          payload: JSON.parse(r.payload_json), published: r.published_json ? JSON.parse(r.published_json) : null,
          published_revision: r.published_revision === null ? null : Number(r.published_revision), published_at: iso(r.published_at),
          updated_by: r.updated_by, updated_at: iso(r.updated_at)
        });
      });
      this.studio = sm;
      const [uls] = await conn.execute(
        'SELECT underlay_id, building_id, floor_code, mime, byte_size, sha256, chunk_count, width_px, height_px, source_name, status, created_by, created_at FROM map_underlays', []);
      const um = new Map();
      uls.forEach((r) => {
        um.set(r.underlay_id, {
          underlay_id: r.underlay_id, building_id: r.building_id, floor_code: r.floor_code, mime: r.mime, byte_size: Number(r.byte_size), sha256: r.sha256,
          chunk_count: Number(r.chunk_count), width_px: Number(r.width_px), height_px: Number(r.height_px), source_name: r.source_name, status: r.status,
          created_by: r.created_by, created_at: iso(r.created_at)
        });
      });
      this.underlays = um;
    });
    this.changed();
  }

  // Seed rows are inserted once by fixed id; an existing row (edited or soft-deleted) is never touched (docs/03 §11.3).
  async seed(seedData, buildingIds) {
    const data = seedData || PlatformStore.loadSeed();
    const known = new Set(buildingIds || []);
    const plan = [];
    (data.safety_assets || []).forEach((a) => { if (known.has(a.building_id)) { plan.push(['assets', a]); } });
    (data.timetable || []).forEach((t) => { if (known.has(t.building_id)) { plan.push(['timetable', t]); } });
    let inserted = 0;
    for (const [kind, raw] of plan) {
      const spec = PLATFORM_TABLES[kind];
      const row = this.normalise(kind, Object.assign({ is_active: 1, updated_by: 'seed' }, raw));
      if (this.rows[kind].has(keyOf(spec, row))) { continue; }
      if (this.sql()) {
        const st = STMT[kind];
        await this.withConnection((conn) => conn.execute(st.insertIgnore, st.insertCols.map((c) => this.toDb(kind, c, row[c]))));
      }
      inserted++;
    }
    if (this.sql() && inserted) { await this.load(); return inserted; }
    plan.forEach(([kind, raw]) => {
      const spec = PLATFORM_TABLES[kind];
      const row = this.normalise(kind, Object.assign({ is_active: 1, updated_by: 'seed' }, raw));
      if (!this.rows[kind].has(keyOf(spec, row))) { this.rows[kind].set(keyOf(spec, row), row); }
    });
    if (inserted) { this.changed(); }
    return inserted;
  }

  static loadSeed(file) { return JSON.parse(fs.readFileSync(file || SEED_PATH, 'utf8')); }

  normalise(kind, raw) {
    const spec = PLATFORM_TABLES[kind];
    const row = {};
    const now = nowIso(this.clock);
    spec.cols.forEach((c) => {
      let v = raw[c];
      if (v === undefined) { v = null; }
      if (spec.json.includes(c) && v === null && c === 'aliases') { v = []; }
      if (spec.flags.includes(c)) { v = v ? 1 : 0; }
      if (c === 'created_at' || c === 'updated_at') { v = raw[c] ? iso(raw[c]) : now; }
      row[c] = v;
    });
    return row;
  }

  toDb(kind, col, v) {
    const spec = PLATFORM_TABLES[kind];
    if (v === undefined) { return null; }
    if (spec.json.includes(col)) { return v === null ? null : JSON.stringify(v); }
    if (spec.times.includes(col)) { return sqlTime(v); }
    return v;
  }

  snapshot() {
    const rows = {};
    Object.keys(this.rows).forEach((k) => { rows[k] = Array.from(this.rows[k].values()); });
    const chunks = {};
    this.chunks.forEach((m, id) => { chunks[id] = Array.from(m.entries()); });
    return { rows, studio: Array.from(this.studio.values()), underlays: Array.from(this.underlays.values()), chunks };
  }

  restore(saved) {
    if (!saved || typeof saved !== 'object') { return; }
    Object.keys(PLATFORM_TABLES).forEach((k) => {
      const spec = PLATFORM_TABLES[k];
      const list = saved.rows && Array.isArray(saved.rows[k]) ? saved.rows[k] : [];
      const map = new Map();
      list.forEach((r) => { if (r && typeof r === 'object') { map.set(keyOf(spec, r), r); } });
      this.rows[k] = map;
    });
    this.studio = new Map((Array.isArray(saved.studio) ? saved.studio : []).map((r) => [r.building_id, r]));
    this.underlays = new Map((Array.isArray(saved.underlays) ? saved.underlays : []).map((r) => [r.underlay_id, r]));
    this.chunks = new Map(Object.keys(saved.chunks || {}).map((id) => [id, new Map(saved.chunks[id])]));
    this.changed();
  }

  // ---------------------------------------------------------------- generic rows

  list(kind, buildingId) {
    const out = [];
    this.rows[kind].forEach((r) => {
      if (buildingId !== undefined && buildingId !== null && r.building_id !== buildingId) { return; }
      if (PLATFORM_TABLES[kind].soft && !r.is_active) { return; }
      out.push(r);
    });
    return out;
  }

  get(kind, id) {
    const r = this.rows[kind].get(id);
    if (!r || (PLATFORM_TABLES[kind].soft && !r.is_active)) { return null; }
    return r;
  }

  async create(kind, fields, actor) {
    const spec = PLATFORM_TABLES[kind];
    const raw = Object.assign({}, fields, { is_active: 1, updated_by: actor });
    if (spec.id && !raw[spec.id]) { raw[spec.id] = newId(spec.prefix); }
    const row = this.normalise(kind, raw);
    if (this.sql()) {
      const st = STMT[kind];
      await this.withConnection((conn) => conn.execute(st.insert, st.insertCols.map((c) => this.toDb(kind, c, row[c]))));
    }
    this.rows[kind].set(keyOf(spec, row), row);
    this.changed();
    return row;
  }

  async update(kind, id, patch, actor) {
    const spec = PLATFORM_TABLES[kind];
    const cur = this.get(kind, id);
    if (!cur) { throw this.err(404, 'ENTITY_NOT_FOUND', `Unknown ${kind} id '${id}'.`); }
    const cols = spec.cols.filter((c) => Object.prototype.hasOwnProperty.call(patch, c) && c !== spec.id && !AUTO_COLS.has(c) && c !== 'updated_by');
    const next = Object.assign({}, cur);
    cols.forEach((c) => { next[c] = patch[c] === undefined ? null : patch[c]; });
    next.updated_by = actor;
    next.updated_at = nowIso(this.clock);
    if (this.sql()) {
      // The fixed statement writes every writable column from the merged row; unchanged columns keep their values.
      const st = STMT[kind];
      await this.withConnection((conn) => conn.execute(st.update, st.updateCols.map((c) => this.toDb(kind, c, next[c])).concat([id])));
    }
    this.rows[kind].set(id, next);
    this.changed();
    return next;
  }

  async remove(kind, id, actor) {
    const spec = PLATFORM_TABLES[kind];
    if (!this.get(kind, id)) { throw this.err(404, 'ENTITY_NOT_FOUND', `Unknown ${kind} id '${id}'.`); }
    if (spec.soft) {
      if (this.sql()) {
        await this.withConnection((conn) => conn.execute(STMT[kind].softDelete, [actor, id]));
      }
      const r = Object.assign({}, this.rows[kind].get(id), { is_active: 0, updated_by: actor, updated_at: nowIso(this.clock) });
      this.rows[kind].set(id, r);
    } else {
      if (this.sql()) { await this.withConnection((conn) => conn.execute(STMT[kind].hardDelete, [id])); }
      this.rows[kind].delete(id);
    }
    this.changed();
    return true;
  }

  // Bulk import: optionally soft-delete a selection of a building's rows, then insert the new ones, in one transaction.
  async importRows(kind, buildingId, rows, actor, replaceFilter) {
    const spec = PLATFORM_TABLES[kind];
    const fresh = rows.map((f) => {
      const raw = Object.assign({}, f, { building_id: buildingId, is_active: 1, updated_by: actor });
      raw[spec.id] = raw[spec.id] || newId(spec.prefix);
      return this.normalise(kind, raw);
    });
    const doomed = replaceFilter ? this.list(kind, buildingId).filter(replaceFilter).map((r) => r[spec.id]) : [];
    if (this.sql()) {
      const st = STMT[kind];
      await this.withConnection(async (conn) => {
        for (const id of doomed) { await conn.execute(st.softDelete, [actor, id]); }
        for (const row of fresh) {
          await conn.execute(st.insert, st.insertCols.map((c) => this.toDb(kind, c, row[c])));
        }
      }, { transaction: true });
    }
    const now = nowIso(this.clock);
    doomed.forEach((id) => { this.rows[kind].set(id, Object.assign({}, this.rows[kind].get(id), { is_active: 0, updated_by: actor, updated_at: now })); });
    fresh.forEach((r) => { this.rows[kind].set(r[spec.id], r); });
    this.changed();
    return { imported: fresh.length, replaced: doomed.length };
  }

  // ---------------------------------------------------------------- room overrides and KB edits (upserts)

  async putOverride(buildingId, nodeCode, fields, actor) {
    const key = buildingId + '\u0000' + nodeCode;
    const cur = this.rows.overrides.get(key) || { building_id: buildingId, node_code: nodeCode, display_name: null, display_name_kn: null, aliases: [], description: null, description_kn: null };
    const next = this.normalise('overrides', Object.assign({}, cur, fields, { building_id: buildingId, node_code: nodeCode, updated_by: actor, updated_at: null }));
    if (this.sql()) {
      const st = STMT.overrides;
      await this.withConnection((conn) => conn.execute(st.upsert,
        st.insertCols.map((c) => this.toDb('overrides', c, next[c])).concat(st.upsertCols.map((c) => this.toDb('overrides', c, next[c])))));
    }
    this.rows.overrides.set(key, next);
    this.changed();
    return next;
  }

  async deleteOverride(buildingId, nodeCode) {
    const key = buildingId + '\u0000' + nodeCode;
    if (!this.rows.overrides.has(key)) { throw this.err(404, 'ENTITY_NOT_FOUND', `No override for '${nodeCode}'.`); }
    if (this.sql()) {
      await this.withConnection((conn) => conn.execute('DELETE FROM room_overrides WHERE building_id = ? AND node_code = ?', [buildingId, nodeCode]));
    }
    this.rows.overrides.delete(key);
    this.changed();
    return true;
  }

  getOverride(buildingId, nodeCode) { return this.rows.overrides.get(buildingId + '\u0000' + nodeCode) || null; }

  async putKb(entryId, payload, actor) {
    const row = this.normalise('kb', { entry_id: entryId, payload_json: payload, updated_by: actor });
    if (this.sql()) {
      const body = JSON.stringify(payload);
      await this.withConnection((conn) => conn.execute(
        'INSERT INTO kb_overrides (entry_id, payload_json, updated_by) VALUES (?, ?, ?) ON DUPLICATE KEY UPDATE payload_json = ?, updated_by = ?',
        [entryId, body, actor, body, actor]));
    }
    this.rows.kb.set(entryId, row);
    this.changed();
    return row;
  }

  async deleteKb(entryId) {
    if (!this.rows.kb.has(entryId)) { throw this.err(404, 'ENTITY_NOT_FOUND', `No edit for knowledge entry '${entryId}'.`); }
    if (this.sql()) { await this.withConnection((conn) => conn.execute('DELETE FROM kb_overrides WHERE entry_id = ?', [entryId])); }
    this.rows.kb.delete(entryId);
    this.changed();
    return true;
  }

  // ---------------------------------------------------------------- Map Studio (docs/03 §11.2)

  listStudio() { return Array.from(this.studio.values()).sort((a, b) => (a.building_id < b.building_id ? -1 : 1)); }

  getStudio(buildingId) { return this.studio.get(buildingId) || null; }

  published() { return this.listStudio().filter((r) => r.published); }

  async saveStudioDraft(buildingId, origin, revision, payload, baseVersion, actor) {
    const cur = this.studio.get(buildingId);
    const curRev = cur ? cur.revision : 0;
    if (revision !== curRev) {
      throw this.err(409, 'REVISION_CONFLICT', `The Studio record is at revision ${curRev}; reload it before saving.`, { field: 'revision', current: curRev });
    }
    if (cur && cur.origin !== origin) {
      throw this.err(400, 'VALIDATION_ERROR', 'The origin of an existing Studio record cannot change.', [{ field: 'origin', rule: cur.origin }]);
    }
    const now = nowIso(this.clock);
    const same = cur && cur.published && JSON.stringify(cur.published) === JSON.stringify(payload);
    const next = {
      building_id: buildingId, origin, status: same ? 'PUBLISHED' : 'DRAFT', revision: curRev + 1,
      base_graph_version: cur && cur.base_graph_version ? cur.base_graph_version : (baseVersion || null),
      payload, published: cur ? cur.published : null, published_revision: cur ? cur.published_revision : null,
      published_at: cur ? cur.published_at : null, updated_by: actor, updated_at: now
    };
    if (this.sql()) {
      const body = JSON.stringify(payload);
      await this.withConnection(async (conn) => {
        if (cur) {
          const [res] = await conn.execute(
            'UPDATE studio_graphs SET status = ?, revision = ?, payload_json = ?, updated_by = ? WHERE building_id = ? AND revision = ?',
            [next.status, next.revision, body, actor, buildingId, curRev]);
          if (!res.affectedRows) { throw this.err(409, 'REVISION_CONFLICT', 'The Studio record changed on another instance; reload it.', { field: 'revision' }); }
        } else {
          await conn.execute(
            'INSERT INTO studio_graphs (building_id, origin, status, revision, base_graph_version, payload_json, updated_by) VALUES (?, ?, ?, ?, ?, ?, ?)',
            [buildingId, origin, next.status, next.revision, next.base_graph_version, body, actor]);
        }
      }, { transaction: true });
    }
    this.studio.set(buildingId, next);
    this.changed();
    return next;
  }

  // `buildingRow` (MySQL, CUSTOM_BUILDING only): the buildings row to upsert so hazards and SOS alerts satisfy their foreign keys.
  async publishStudio(buildingId, revision, actor, buildingRow) {
    const cur = this.studio.get(buildingId);
    if (!cur) { throw this.err(404, 'ENTITY_NOT_FOUND', `No Studio record for '${buildingId}'.`); }
    if (revision !== cur.revision) {
      throw this.err(409, 'REVISION_CONFLICT', `The Studio record is at revision ${cur.revision}; reload it before publishing.`, { field: 'revision', current: cur.revision });
    }
    const now = nowIso(this.clock);
    const next = Object.assign({}, cur, { status: 'PUBLISHED', published: cur.payload, published_revision: cur.revision, published_at: now, updated_by: actor, updated_at: now });
    if (this.sql()) {
      await this.withConnection(async (conn) => {
        await conn.execute(
          'UPDATE studio_graphs SET status = ?, published_json = payload_json, published_revision = revision, published_at = ?, updated_by = ? WHERE building_id = ? AND revision = ?',
          ['PUBLISHED', sqlTime(now), actor, buildingId, revision]);
        if (buildingRow) {
          const b = buildingRow;
          const vals = [b.name, b.name_kn, b.short_name, b.campus, b.default_floor, b.m_per_unit, b.viewbox_w, b.viewbox_h, b.north_deg, b.assembly_point];
          await conn.execute(
            `INSERT INTO buildings (building_id, name, name_kn, short_name, campus, default_floor, m_per_unit, viewbox_w, viewbox_h, north_deg, assembly_point, hazard_presets, is_active)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)
             ON DUPLICATE KEY UPDATE name = ?, name_kn = ?, short_name = ?, campus = ?, default_floor = ?, m_per_unit = ?, viewbox_w = ?, viewbox_h = ?,
               north_deg = ?, assembly_point = ?, is_active = 1, state_version = state_version + 1`,
            [buildingId].concat(vals, ['[]'], vals));
        }
      }, { transaction: true });
    }
    this.studio.set(buildingId, next);
    this.changed();
    return next;
  }

  async deleteStudio(buildingId) {
    const cur = this.studio.get(buildingId);
    if (!cur) { throw this.err(404, 'ENTITY_NOT_FOUND', `No Studio record for '${buildingId}'.`); }
    if (this.sql()) {
      await this.withConnection(async (conn) => {
        await conn.execute('DELETE FROM studio_graphs WHERE building_id = ?', [buildingId]);
        if (cur.origin === 'CUSTOM_BUILDING') { await conn.execute('UPDATE buildings SET is_active = 0 WHERE building_id = ?', [buildingId]); }
      }, { transaction: true });
    }
    this.studio.delete(buildingId);
    this.changed();
    return cur;
  }

  // ---------------------------------------------------------------- underlays (docs/03 §11.4, docs/04 §11.9)

  listUnderlays(buildingId) {
    return Array.from(this.underlays.values()).filter((u) => !buildingId || u.building_id === buildingId)
      .sort((a, b) => (a.created_at < b.created_at ? 1 : -1));
  }

  getUnderlay(id) { return this.underlays.get(id) || null; }

  async createUnderlay(meta, actor) {
    const row = Object.assign({}, meta, { underlay_id: newId('ul_'), status: 'UPLOADING', created_by: actor, created_at: nowIso(this.clock) });
    if (this.sql()) {
      await this.withConnection((conn) => conn.execute(
        `INSERT INTO map_underlays (underlay_id, building_id, floor_code, mime, byte_size, sha256, chunk_count, width_px, height_px, source_name, status, created_by)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'UPLOADING', ?)`,
        [row.underlay_id, row.building_id, row.floor_code, row.mime, row.byte_size, row.sha256, row.chunk_count, row.width_px, row.height_px, row.source_name || null, actor]));
    } else {
      this.chunks.set(row.underlay_id, new Map());
    }
    this.underlays.set(row.underlay_id, row);
    this.changed();
    return row;
  }

  async putUnderlayChunk(id, idx, b64) {
    const u = this.underlays.get(id);
    if (!u) { throw this.err(404, 'ENTITY_NOT_FOUND', `Unknown underlay '${id}'.`); }
    if (u.status !== 'UPLOADING') { throw this.err(409, 'UNDERLAY_INCOMPLETE', 'This underlay is already finalised.'); }
    if (this.sql()) {
      await this.withConnection((conn) => conn.execute(
        'INSERT INTO map_underlay_chunks (underlay_id, chunk_index, data_b64) VALUES (?, ?, ?) ON DUPLICATE KEY UPDATE data_b64 = ?', [id, idx, b64, b64]));
    } else {
      this.chunks.get(id).set(idx, b64);
      this.changed();
    }
    return true;
  }

  async readChunks(id) {
    if (this.sql()) {
      return this.withConnection(async (conn) => {
        const [rows] = await conn.execute('SELECT chunk_index, data_b64 FROM map_underlay_chunks WHERE underlay_id = ? ORDER BY chunk_index', [id]);
        return rows.map((r) => [Number(r.chunk_index), r.data_b64]);
      });
    }
    const m = this.chunks.get(id) || new Map();
    return Array.from(m.entries()).sort((a, b) => a[0] - b[0]);
  }

  // Reassemble and check (count, size, SHA-256, file signature); on a mismatch the upload is discarded.
  async finalizeUnderlay(id, checkSignature) {
    const u = this.underlays.get(id);
    if (!u) { throw this.err(404, 'ENTITY_NOT_FOUND', `Unknown underlay '${id}'.`); }
    if (u.status === 'READY') { return u; }
    const chunks = await this.readChunks(id);
    const have = new Set(chunks.map((c) => c[0]));
    const missing = [];
    for (let i = 0; i < u.chunk_count; i++) { if (!have.has(i)) { missing.push(i); } }
    if (missing.length) { throw this.err(409, 'UNDERLAY_INCOMPLETE', `Chunks missing: ${missing.join(', ')}.`, { missing }); }
    const buf = Buffer.concat(chunks.filter((c) => c[0] < u.chunk_count).map((c) => Buffer.from(c[1], 'base64')));
    const digest = crypto.createHash('sha256').update(buf).digest('hex');
    let problem = null;
    if (buf.length !== u.byte_size) { problem = `size ${buf.length} bytes, declared ${u.byte_size}`; }
    else if (digest !== u.sha256) { problem = 'SHA-256 does not match'; }
    else if (checkSignature && !checkSignature(buf, u.mime)) { problem = `the file is not a valid ${u.mime}`; }
    if (problem) {
      await this.deleteUnderlay(id);
      throw this.err(422, 'UNDERLAY_REJECTED', `Underlay rejected: ${problem}. Upload it again.`);
    }
    if (this.sql()) { await this.withConnection((conn) => conn.execute("UPDATE map_underlays SET status = 'READY' WHERE underlay_id = ?", [id])); }
    const next = Object.assign({}, u, { status: 'READY' });
    this.underlays.set(id, next);
    this.changed();
    return next;
  }

  async readUnderlay(id) {
    const u = this.underlays.get(id);
    if (!u || u.status !== 'READY') { return null; }
    const chunks = await this.readChunks(id);
    return { meta: u, body: Buffer.concat(chunks.map((c) => Buffer.from(c[1], 'base64'))) };
  }

  async deleteUnderlay(id) {
    if (!this.underlays.has(id)) { throw this.err(404, 'ENTITY_NOT_FOUND', `Unknown underlay '${id}'.`); }
    if (this.sql()) {
      await this.withConnection(async (conn) => {
        await conn.execute('DELETE FROM map_underlay_chunks WHERE underlay_id = ?', [id]);
        await conn.execute('DELETE FROM map_underlays WHERE underlay_id = ?', [id]);
      }, { transaction: true });
    }
    this.underlays.delete(id);
    this.chunks.delete(id);
    this.changed();
    return true;
  }
}

module.exports = { PlatformStore, PLATFORM_TABLES, CHUNK_BYTES, MAX_UNDERLAY_BYTES, MAX_CHUNKS, UNDERLAY_MIMES, SEED_PATH };
