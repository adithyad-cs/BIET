'use strict';
/*
 * Platform API (docs/04 §11): dashboard, staff seating, room details, timetable, announcements, safety assets,
 * knowledge-base edits, Floor Map Studio and underlays. Mounted by createApp() in server.js before the admin router.
 * Every write goes through DataStore.platform (services/platform-store.js); this module never builds SQL.
 */
const crypto = require('crypto');
const express = require('express');
const Router = require('./router.js');
const { verifyDataset } = require('../scripts/verify-graph.js');
const { CHUNK_BYTES, MAX_UNDERLAY_BYTES, MAX_CHUNKS, UNDERLAY_MIMES } = require('./platform-store.js');

// Admin upload groups: the global 16 KB parser skips them; their routes authenticate first, then parse 512 KB (docs/04 §11.0).
const ADMIN_UPLOAD_PATH = /^\/api\/admin\/(?:underlays(?:\/|$)|studio(?:\/|$)|staff\/import$|timetable\/import$)/;
const TIME_ZONE = 'Asia/Kolkata';
const ROOM_TYPES = ['CLASSROOM', 'LAB', 'OFFICE', 'HALL', 'LIBRARY', 'AMENITY', 'REFUGE'];
const STAFF_ROOM_TYPES = ['OFFICE', 'CLASSROOM', 'LAB', 'HALL', 'LIBRARY'];
const TIMETABLE_ROOM_TYPES = ['CLASSROOM', 'LAB', 'HALL'];
const ASSET_TYPES = ['EXTINGUISHER', 'HOSE_REEL', 'FIRST_AID'];
const SURVEY = ['PENDING_SURVEY', 'VERIFIED'];
const SEVERITIES = ['INFO', 'NOTICE'];
const DAY_NAMES = { mon: 1, tue: 2, wed: 3, thu: 4, fri: 5, sat: 6, sun: 7 };
const KB_TEXT = ['title_en', 'title_kn'];
const KB_LONG = ['answer_en', 'answer_kn', 'speech_en', 'speech_kn'];
const STUDIO_ID = /^[A-Z][A-Z0-9_]{2,31}$/;
const CSV_MAX_ROWS = 500;

// ------------------------------------------------------------------ pure helpers (exported for tests)

// RFC 4180: comma separator, double-quote quoting with "" escapes, CRLF or LF records, optional UTF-8 BOM.
function parseCsv(text) {
  const s = String(text || '').replace(/^\uFEFF/, '');
  const rows = [];
  let row = []; let field = ''; let i = 0; let quoted = false;
  while (i < s.length) {
    const c = s[i];
    if (quoted) {
      if (c === '"') {
        if (s[i + 1] === '"') { field += '"'; i += 2; continue; }
        quoted = false; i++; continue;
      }
      field += c; i++; continue;
    }
    if (c === '"' && field === '') { quoted = true; i++; continue; }
    if (c === ',') { row.push(field); field = ''; i++; continue; }
    if (c === '\r' && s[i + 1] === '\n') { row.push(field); rows.push(row); row = []; field = ''; i += 2; continue; }
    if (c === '\n' || c === '\r') { row.push(field); rows.push(row); row = []; field = ''; i++; continue; }
    field += c; i++;
  }
  if (field !== '' || row.length) { row.push(field); rows.push(row); }
  return rows.filter((r) => !(r.length === 1 && r[0].trim() === ''));
}

function hhmm(min) { return String(Math.floor(min / 60)).padStart(2, '0') + ':' + String(min % 60).padStart(2, '0'); }
function parseHhmm(v) {
  const m = /^([01]?\d|2[0-3]):([0-5]\d)$/.exec(String(v || '').trim());
  if (m) { return Number(m[1]) * 60 + Number(m[2]); }
  return String(v || '').trim() === '24:00' ? 1440 : null;
}

// Weekday (ISO, Monday = 1) and minutes after local midnight in the campus time zone.
function localClock(date) {
  const parts = {};
  new Intl.DateTimeFormat('en-GB', { timeZone: TIME_ZONE, weekday: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
    .formatToParts(date).forEach((p) => { parts[p.type] = p.value; });
  const day = DAY_NAMES[String(parts.weekday).slice(0, 3).toLowerCase()];
  const minute = Number(parts.hour) * 60 + Number(parts.minute);
  return { day, minute, time: hhmm(minute) };
}

function signatureOk(buf, mime) {
  if (mime === 'image/png') { return buf.length > 8 && buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A])); }
  if (mime === 'image/jpeg') { return buf.length > 3 && buf[0] === 0xFF && buf[1] === 0xD8 && buf[2] === 0xFF; }
  if (mime === 'image/webp') { return buf.length > 12 && buf.toString('ascii', 0, 4) === 'RIFF' && buf.toString('ascii', 8, 12) === 'WEBP'; }
  if (mime === 'image/svg+xml') {
    const t = buf.toString('utf8');
    if (/<!DOCTYPE|<!ENTITY/i.test(t)) { return false; }
    let body = t.replace(/^\uFEFF/, '').replace(/^\s*<\?xml[^>]*\?>/, '');
    let prev;
    do { prev = body; body = body.replace(/^\s*<!--[\s\S]*?-->/, ''); } while (body !== prev);
    return /^\s*<svg[\s>]/i.test(body);
  }
  return false;
}

function entryTime(e) { return { start: hhmm(e.start_min), end: hhmm(e.end_min) }; }

function publicEntry(e) {
  return Object.assign({ entry_id: e.entry_id, node_code: e.node_code, day_of_week: e.day_of_week }, entryTime(e), {
    title: e.title, title_kn: e.title_kn, course_code: e.course_code, faculty: e.faculty, batch: e.batch, is_sample: !!e.is_sample
  });
}

// Room states for one building at one instant (docs/04 §11.6).
function timetableView(payload, rows, now) {
  const clock = localClock(now);
  const has = rows.length > 0;
  const today = rows.filter((e) => e.day_of_week === clock.day).sort((a, b) => a.start_min - b.start_min);
  const rooms = !has ? [] : payload.nodes.filter((n) => TIMETABLE_ROOM_TYPES.includes(n.type)).map((n) => {
    const mine = today.filter((e) => e.node_code === n.code);
    const cur = mine.find((e) => e.start_min <= clock.minute && clock.minute < e.end_min) || null;
    const next = mine.find((e) => e.start_min > clock.minute) || null;
    return {
      node_code: n.code, state: cur ? 'IN_SESSION' : 'AVAILABLE',
      current: cur ? Object.assign({ entry_id: cur.entry_id, title: cur.title, title_kn: cur.title_kn, is_sample: !!cur.is_sample }, entryTime(cur)) : null,
      next: next ? Object.assign({ entry_id: next.entry_id, title: next.title, title_kn: next.title_kn, is_sample: !!next.is_sample }, entryTime(next)) : null
    };
  });
  return {
    building_id: payload.building.building_id, now: now.toISOString(), time_zone: TIME_ZONE, day_of_week: clock.day, time: clock.time,
    has_timetable: has,
    entries: rows.slice().sort((a, b) => (a.day_of_week - b.day_of_week) || (a.start_min - b.start_min) || (a.node_code < b.node_code ? -1 : 1)).map(publicEntry),
    rooms
  };
}

function rampOk(e) { return e.type === 'RAMP' && e.distance_m > 0 && Math.abs(Number(e.rise_m || 0)) / e.distance_m <= 1 / 12 + 1e-9; }

// Statistics of one building (docs/04 §11.1). `live`, `alerts`, `tt` and `assets` are already scoped to it.
function dashboardStats(payload, opts) {
  const o = opts || {};
  const isRoom = (n) => ROOM_TYPES.includes(n.type);
  const assets = o.assets || [];
  const staff = o.staff || [];
  const roomTypes = {};
  const floors = payload.floors.slice().sort((a, b) => a.level_index - b.level_index).map((f) => {
    const on = payload.nodes.filter((n) => n.floor === f.floor_code);
    const types = {};
    on.filter(isRoom).forEach((n) => { types[n.type] = (types[n.type] || 0) + 1; roomTypes[n.type] = (roomTypes[n.type] || 0) + 1; });
    return {
      floor_code: f.floor_code, name: f.name, name_kn: f.name_kn, level_index: f.level_index, mapped: !(f.plan && f.plan.is_placeholder === true),
      nodes: on.length, rooms: on.filter(isRoom).length, room_types: types,
      exits: on.filter((n) => n.is_exit).length, refuges: on.filter((n) => n.is_refuge).length, qr_anchors: on.filter((n) => n.is_qr_anchor).length,
      stairs: on.filter((n) => n.type === 'STAIRS').length, lifts: on.filter((n) => n.type === 'LIFT').length,
      safety_assets: assets.filter((a) => a.floor_code === f.floor_code).length
    };
  });
  const offices = payload.nodes.filter((n) => n.type === 'OFFICE');
  const withStaff = new Set(staff.map((s) => s.node_code));
  const byType = {};
  ASSET_TYPES.forEach((t) => { byType[t] = assets.filter((a) => a.asset_type === t).length; });
  byType.pending_survey = assets.filter((a) => a.survey_status === 'PENDING_SURVEY').length;
  const exits = payload.nodes.filter((n) => n.is_exit);
  const mapped = floors.filter((f) => f.mapped).length;
  return {
    floors,
    totals: {
      floors: floors.length, floors_mapped: mapped, floors_pending: floors.length - mapped, nodes: payload.nodes.length, segments: payload.edges.length,
      rooms: payload.nodes.filter(isRoom).length, room_types: roomTypes,
      exits: exits.length, accessible_exits: exits.filter((n) => n.is_accessible).length,
      stairs: Math.max(0, ...floors.map((f) => f.stairs)), lifts: Math.max(0, ...floors.map((f) => f.lifts)),
      ramps_validated: payload.edges.filter(rampOk).length,
      refuges: payload.nodes.filter((n) => n.is_refuge).length, qr_anchors: payload.nodes.filter((n) => n.is_qr_anchor).length,
      staff_rooms: offices.length, staff_rooms_with_faculty: offices.filter((n) => withStaff.has(n.code)).length, staff_assigned: staff.length,
      safety_assets: byType
    }
  };
}

function nodeCodesIn(message, codes) {
  const found = [];
  (String(message).match(/[A-Za-z0-9_-]+/g) || []).forEach((t) => { if (codes.has(t) && !found.includes(t)) { found.push(t); } });
  return found;
}

// ------------------------------------------------------------------ router

function createPlatformRouter(ctx) {
  const { store, entryFor, buildings, requireAdmin, validationError, stripControl, isPlainObject, asyncH, AppError, logger, clock, defaultBuildingId } = ctx;
  const P = store.platform;
  const r = express.Router();
  const noStore = (req, res, next) => { res.setHeader('Cache-Control', 'no-store'); next(); };
  const json512 = express.json({ limit: '512kb', strict: false });
  const admin = [requireAdmin, noStore];
  const upload = [requireAdmin, noStore, json512];
  const actorOf = (req) => req.actor || 'admin';
  const now = () => new Date(clock());

  function body(req) {
    if (!isPlainObject(req.body)) { throw validationError({ field: 'body', rule: 'JSON object required', message: 'The request body must be a JSON object.' }); }
    return req.body;
  }
  // Optional or required text: control characters stripped, trimmed, length checked; '' becomes null.
  function text(b, field, max, required) {
    const v = b[field];
    if (v === undefined || v === null || v === '') {
      if (required) { throw validationError({ field, rule: `required, 1 to ${max} characters` }); }
      return null;
    }
    if (typeof v !== 'string') { throw validationError({ field, rule: 'string' }); }
    const t = stripControl(v).trim();
    if (!t) { if (required) { throw validationError({ field, rule: `required, 1 to ${max} characters` }); } return null; }
    if (t.length > max) { throw validationError({ field, rule: `at most ${max} characters` }); }
    return t;
  }
  function list(b, field, maxItems, maxLen) {
    const v = b[field];
    if (v === undefined || v === null) { return []; }
    if (!Array.isArray(v) || v.length > maxItems) { throw validationError({ field, rule: `array of at most ${maxItems} strings` }); }
    const out = [];
    v.forEach((x, i) => {
      if (typeof x !== 'string') { throw validationError({ field: `${field}[${i}]`, rule: 'string' }); }
      const t = stripControl(x).trim();
      if (t.length > maxLen) { throw validationError({ field: `${field}[${i}]`, rule: `at most ${maxLen} characters` }); }
      if (t && !out.includes(t)) { out.push(t); }
    });
    return out;
  }
  function pick(b, fields) { const o = {}; fields.forEach((f) => { if (Object.prototype.hasOwnProperty.call(b, f)) { o[f] = true; } }); return o; }
  function needSome(b, fields) {
    if (!fields.some((f) => Object.prototype.hasOwnProperty.call(b, f))) { throw validationError({ field: fields[0], rule: `at least one of ${fields.join(', ')}` }); }
  }
  function roomOf(entry, code, types, field) {
    const n = typeof code === 'string' ? entry.nodeByCode.get(code) : null;
    if (!n) { throw new AppError(404, 'NODE_NOT_FOUND', `Unknown node code '${code}' in ${entry.id}.`, { field: field || 'node_code' }); }
    if (types && !types.includes(n.type)) { throw validationError({ field: field || 'node_code', rule: `a node of type ${types.join(', ')}` }); }
    return n;
  }
  function owned(kind, id, entryId) {
    const row = P.get(kind, id);
    if (!row || (entryId && row.building_id !== entryId)) { throw new AppError(404, 'ENTITY_NOT_FOUND', `Unknown id '${id}'.`); }
    return row;
  }
  function buildingQuery(req) { return entryFor(req.query.building_id); }

  // ---------------------------------------------------------------- dashboard (§11.1)

  r.get('/dashboard', asyncH(async (req, res) => {
    const entry = buildingQuery(req);
    const includeDemo = req.query.include_demo === '1';
    const p = entry.payload;
    const [live, alerts] = await Promise.all([
      store.getLiveState(entry.id),
      store.listRescueAlerts({ buildingId: entry.id, status: ['OPEN', 'ACKNOWLEDGED'], limit: 500 })
    ]);
    const stats = dashboardStats(p, { assets: P.list('assets', entry.id), staff: staffRows(entry) });
    const tt = timetableView(p, P.list('timetable', entry.id), now());
    const byFeed = new Map(live.feeds.map((f) => [f.feed_code, f]));
    res.setHeader('Cache-Control', 'no-cache');
    res.json(Object.assign({
      building: { building_id: entry.id, name: p.building.name, short_name: p.building.short_name, is_demo: !!p.building.is_demo, source: p.building.source },
      buildings: buildings().filter((e) => includeDemo || !e.payload.building.is_demo)
        .map((e) => ({ building_id: e.id, short_name: e.payload.building.short_name, is_demo: !!e.payload.building.is_demo })),
      graph_version: p.graph_version, dataset_version: p.dataset_version, data_source: store.getMode(), generated_at: now().toISOString()
    }, stats, {
      live: {
        state_version: live.state_version,
        incident: live.hazards.some((h) => h.hazard_type === 'FIRE' || h.hazard_type === 'SMOKE'),
        hazards_active: live.hazards.length,
        sos_open: alerts.filter((a) => a.status === 'OPEN').length,
        sos_acknowledged: alerts.filter((a) => a.status === 'ACKNOWLEDGED').length,
        cctv: p.cctv_feeds.map((f) => {
          const l = byFeed.get(f.feed_code) || {};
          return { feed_code: f.feed_code, name: f.name, name_kn: f.name_kn, level: Router.crowdLevel(Number(l.crowd_density) || 0), people_count: Number(l.people_count) || 0, source: l.source || 'SIMULATED' };
        }),
        timetable: { has_timetable: tt.has_timetable, in_session: tt.rooms.filter((x) => x.state === 'IN_SESSION').length, available: tt.rooms.filter((x) => x.state === 'AVAILABLE').length }
      }
    }));
  }));

  // ---------------------------------------------------------------- staff (§11.2–11.4)

  function staffView(entry, s) {
    const n = entry.nodeByCode.get(s.node_code);
    return {
      staff_id: s.staff_id, node_code: s.node_code, room_no: n.room_no || null, floor: n.floor, room_name: n.name, room_name_kn: n.name_kn,
      full_name: s.full_name, full_name_kn: s.full_name_kn, designation: s.designation, department: s.department, seat_label: s.seat_label,
      aliases: s.aliases || [], updated_by: s.updated_by, updated_at: s.updated_at
    };
  }
  function staffRows(entry) {
    const level = {};
    entry.payload.floors.forEach((f) => { level[f.floor_code] = f.level_index; });
    return P.list('staff', entry.id).filter((s) => entry.nodeByCode.has(s.node_code)).map((s) => staffView(entry, s))
      .sort((a, b) => (level[a.floor] - level[b.floor]) || (a.room_name < b.room_name ? -1 : a.room_name > b.room_name ? 1 : 0) ||
        (a.full_name < b.full_name ? -1 : a.full_name > b.full_name ? 1 : 0));
  }
  function staffFields(entry, b, partial) {
    const f = {};
    if (!partial || 'node_code' in b) { f.node_code = roomOf(entry, b.node_code, STAFF_ROOM_TYPES).code; }
    if (!partial || 'full_name' in b) { f.full_name = text(b, 'full_name', 120, true); }
    if (!partial || 'full_name_kn' in b) { f.full_name_kn = text(b, 'full_name_kn', 160); }
    if (!partial || 'designation' in b) { f.designation = text(b, 'designation', 120); }
    if (!partial || 'department' in b) { f.department = text(b, 'department', 80); }
    if (!partial || 'seat_label' in b) { f.seat_label = text(b, 'seat_label', 60); }
    if (!partial || 'aliases' in b) { f.aliases = list(b, 'aliases', 8, 40); }
    return f;
  }

  r.get('/staff', (req, res) => {
    const entry = buildingQuery(req);
    res.setHeader('Cache-Control', 'no-cache');
    res.json({ building_id: entry.id, staff: staffRows(entry) });
  });

  r.post('/admin/staff', admin, asyncH(async (req, res) => {
    const b = body(req);
    const entry = entryFor(b.building_id);
    const row = await P.create('staff', Object.assign({ building_id: entry.id }, staffFields(entry, b, false)), actorOf(req));
    res.status(201).json({ staff: staffView(entry, row) });
  }));
  r.put('/admin/staff/:id', admin, asyncH(async (req, res) => {
    const b = body(req);
    const cur = owned('staff', req.params.id);
    const entry = entryFor(cur.building_id);
    needSome(b, ['node_code', 'full_name', 'full_name_kn', 'designation', 'department', 'seat_label', 'aliases']);
    const row = await P.update('staff', cur.staff_id, staffFields(entry, b, true), actorOf(req));
    res.json({ staff: staffView(entry, row) });
  }));
  r.delete('/admin/staff/:id', admin, asyncH(async (req, res) => {
    const cur = owned('staff', req.params.id);
    await P.remove('staff', cur.staff_id, actorOf(req));
    res.json({ deleted: true });
  }));

  const STAFF_HEADER = ['full_name', 'full_name_kn', 'designation', 'department', 'room', 'seat_label', 'aliases'];
  const TT_HEADER = ['room', 'day', 'start', 'end', 'title', 'title_kn', 'course_code', 'faculty', 'batch'];

  function csvRows(b, header) {
    const csv = b.csv;
    if (typeof csv !== 'string' || !csv.trim()) { throw validationError({ field: 'csv', rule: 'CSV text required' }); }
    if (csv.length > 400000) { throw validationError({ field: 'csv', rule: 'at most 400 000 characters' }); }
    if (b.mode !== 'preview' && b.mode !== 'commit') { throw validationError({ field: 'mode', rule: 'preview | commit' }); }
    const rows = parseCsv(csv);
    const head = (rows.shift() || []).map((h) => h.trim().toLowerCase());
    const missing = header.filter((h) => !head.includes(h));
    if (missing.length) { throw validationError({ field: 'csv', rule: `header must contain ${header.join(',')}; missing ${missing.join(',')}` }); }
    if (rows.length > CSV_MAX_ROWS) { throw validationError({ field: 'csv', rule: `at most ${CSV_MAX_ROWS} data rows` }); }
    return rows.map((cells, i) => { const o = {}; head.forEach((h, k) => { o[h] = cells[k] === undefined ? '' : cells[k]; }); return { line: i + 2, raw: o }; });
  }
  function roomByText(entry, v, types) {
    const t = String(v || '').trim();
    if (entry.nodeByCode.has(t)) { const n = entry.nodeByCode.get(t); return types.includes(n.type) ? n : null; }
    const key = t.toLowerCase().replace(/[\s-]/g, '');
    return entry.payload.nodes.find((n) => n.room_no && types.includes(n.type) && String(n.room_no).toLowerCase().replace(/[\s-]/g, '') === key) || null;
  }
  function rowErrors(fn) {
    try { return { ok: true, value: fn() }; } catch (err) {
      if (err instanceof AppError) { return { ok: false, errors: Array.isArray(err.details) ? err.details : [{ field: (err.details && err.details.field) || 'row', rule: err.message }] }; }
      throw err;
    }
  }
  function importAnswer(rows, mode) {
    const valid = rows.filter((x) => x.ok).length;
    return { rows, valid, invalid: rows.length - valid, mode };
  }

  r.post('/admin/staff/import', upload, asyncH(async (req, res) => {
    const b = body(req);
    const entry = entryFor(b.building_id);
    const rows = csvRows(b, STAFF_HEADER).map(({ line, raw }) => {
      const out = rowErrors(() => {
        const n = roomByText(entry, raw.room, STAFF_ROOM_TYPES);
        if (!n) { throw validationError({ field: 'room', rule: `unknown room '${String(raw.room).trim()}'` }); }
        return Object.assign({ node_code: n.code }, staffFields(entry, {
          node_code: n.code, full_name: raw.full_name, full_name_kn: raw.full_name_kn, designation: raw.designation, department: raw.department,
          seat_label: raw.seat_label, aliases: String(raw.aliases || '').split(';').map((x) => x.trim()).filter(Boolean)
        }, false));
      });
      return out.ok ? { line, ok: true, staff: out.value } : { line, ok: false, errors: out.errors };
    });
    if (b.mode === 'preview') { return res.json(importAnswer(rows, 'preview')); }
    const bad = rows.filter((x) => !x.ok);
    if (bad.length) {
      throw new AppError(400, 'VALIDATION_ERROR', `${bad.length} row(s) have errors; nothing was imported.`,
        bad.map((x) => ({ field: `line ${x.line}`, rule: x.errors.map((e) => `${e.field}: ${e.rule}`).join('; ') })));
    }
    const result = await P.importRows('staff', entry.id, rows.map((x) => x.staff), actorOf(req), b.replace === true ? () => true : null);
    logger.info({ msg: 'staff_import', building_id: entry.id, imported: result.imported, replaced: result.replaced });
    return res.json(result);
  }));

  // ---------------------------------------------------------------- room overrides (§11.5)

  r.get('/room-overrides', (req, res) => {
    const entry = buildingQuery(req);
    res.setHeader('Cache-Control', 'no-cache');
    res.json({ building_id: entry.id, overrides: P.list('overrides', entry.id).filter((o) => entry.nodeByCode.has(o.node_code)) });
  });
  r.put('/admin/room-overrides/:nodeCode', admin, asyncH(async (req, res) => {
    const b = body(req);
    const entry = buildingQuery(req);
    const n = roomOf(entry, req.params.nodeCode, null, 'nodeCode');
    const fields = ['display_name', 'display_name_kn', 'aliases', 'description', 'description_kn'];
    needSome(b, fields);
    const has = pick(b, fields);
    const f = {};
    if (has.display_name) { f.display_name = text(b, 'display_name', 120); }
    if (has.display_name_kn) { f.display_name_kn = text(b, 'display_name_kn', 200); }
    if (has.aliases) { f.aliases = list(b, 'aliases', 12, 40); }
    if (has.description) { f.description = text(b, 'description', 400); }
    if (has.description_kn) { f.description_kn = text(b, 'description_kn', 600); }
    res.json({ override: await P.putOverride(entry.id, n.code, f, actorOf(req)) });
  }));
  r.delete('/admin/room-overrides/:nodeCode', admin, asyncH(async (req, res) => {
    const entry = buildingQuery(req);
    await P.deleteOverride(entry.id, req.params.nodeCode);
    res.json({ deleted: true });
  }));

  // ---------------------------------------------------------------- timetable (§11.6)

  function ttFields(entry, b, partial, cur) {
    const f = {};
    if (!partial || 'node_code' in b) { f.node_code = roomOf(entry, b.node_code, TIMETABLE_ROOM_TYPES).code; }
    if (!partial || 'day_of_week' in b) {
      if (!Number.isInteger(b.day_of_week) || b.day_of_week < 1 || b.day_of_week > 7) { throw validationError({ field: 'day_of_week', rule: 'integer 1 (Monday) to 7 (Sunday)' }); }
      f.day_of_week = b.day_of_week;
    }
    if (!partial || 'start' in b) { const v = parseHhmm(b.start); if (v === null || v >= 1440) { throw validationError({ field: 'start', rule: 'HH:MM' }); } f.start_min = v; }
    if (!partial || 'end' in b) { const v = parseHhmm(b.end); if (v === null || v === 0) { throw validationError({ field: 'end', rule: 'HH:MM' }); } f.end_min = v; }
    const start = f.start_min !== undefined ? f.start_min : cur.start_min;
    const end = f.end_min !== undefined ? f.end_min : cur.end_min;
    if (!(start < end)) { throw validationError({ field: 'end', rule: 'later than start' }); }
    if (!partial || 'title' in b) { f.title = text(b, 'title', 120, true); }
    if (!partial || 'title_kn' in b) { f.title_kn = text(b, 'title_kn', 160); }
    if (!partial || 'course_code' in b) { f.course_code = text(b, 'course_code', 24); }
    if (!partial || 'faculty' in b) { f.faculty = text(b, 'faculty', 120); }
    if (!partial || 'batch' in b) { f.batch = text(b, 'batch', 60); }
    return f;
  }
  function checkOverlap(entryId, f, ignoreId) {
    const clash = P.list('timetable', entryId).find((e) => e.entry_id !== ignoreId && e.node_code === f.node_code && e.day_of_week === f.day_of_week &&
      e.start_min < f.end_min && f.start_min < e.end_min);
    if (clash) {
      throw new AppError(409, 'TIMETABLE_OVERLAP', `That room already has a session ${hhmm(clash.start_min)}–${hhmm(clash.end_min)} on that day.`, { conflicts_with: clash.entry_id });
    }
  }

  r.get('/timetable', (req, res) => {
    const entry = buildingQuery(req);
    let at = now();
    if (req.query.now !== undefined) {
      at = new Date(String(req.query.now));
      if (Number.isNaN(at.getTime())) { throw validationError({ field: 'now', rule: 'ISO 8601 time' }); }
    }
    const rows = P.list('timetable', entry.id).filter((e) => entry.nodeByCode.has(e.node_code));
    res.setHeader('Cache-Control', 'no-cache');
    res.json(timetableView(entry.payload, rows, at));
  });
  r.post('/admin/timetable', admin, asyncH(async (req, res) => {
    const b = body(req);
    const entry = entryFor(b.building_id);
    const f = ttFields(entry, b, false, {});
    checkOverlap(entry.id, f, null);
    const row = await P.create('timetable', Object.assign({ building_id: entry.id, is_sample: 0 }, f), actorOf(req));
    res.status(201).json({ entry: publicEntry(row) });
  }));
  r.put('/admin/timetable/:id', admin, asyncH(async (req, res) => {
    const b = body(req);
    const cur = owned('timetable', req.params.id);
    const entry = entryFor(cur.building_id);
    needSome(b, ['node_code', 'day_of_week', 'start', 'end', 'title', 'title_kn', 'course_code', 'faculty', 'batch']);
    const f = ttFields(entry, b, true, cur);
    checkOverlap(entry.id, Object.assign({}, cur, f), cur.entry_id);
    const row = await P.update('timetable', cur.entry_id, f, actorOf(req));
    res.json({ entry: publicEntry(row) });
  }));
  r.delete('/admin/timetable/:id', admin, asyncH(async (req, res) => {
    const cur = owned('timetable', req.params.id);
    await P.remove('timetable', cur.entry_id, actorOf(req));
    res.json({ deleted: true });
  }));
  r.post('/admin/timetable/import', upload, asyncH(async (req, res) => {
    const b = body(req);
    const entry = entryFor(b.building_id);
    const accepted = [];
    const rows = csvRows(b, TT_HEADER).map(({ line, raw }) => {
      const out = rowErrors(() => {
        const n = roomByText(entry, raw.room, TIMETABLE_ROOM_TYPES);
        if (!n) { throw validationError({ field: 'room', rule: `unknown classroom, lab or hall '${String(raw.room).trim()}'` }); }
        const dayText = String(raw.day || '').trim().toLowerCase();
        const day = DAY_NAMES[dayText.slice(0, 3)] || (/^[1-7]$/.test(dayText) ? Number(dayText) : null);
        if (!day) { throw validationError({ field: 'day', rule: 'Mon…Sun or 1…7' }); }
        const f = ttFields(entry, { node_code: n.code, day_of_week: day, start: raw.start, end: raw.end, title: raw.title, title_kn: raw.title_kn,
          course_code: raw.course_code, faculty: raw.faculty, batch: raw.batch }, false, {});
        const keep = b.replace === true ? P.list('timetable', entry.id).filter((e) => e.is_sample) : P.list('timetable', entry.id);
        const clash = keep.concat(accepted).find((e) => e.node_code === f.node_code && e.day_of_week === f.day_of_week && e.start_min < f.end_min && f.start_min < e.end_min);
        if (clash) { throw new AppError(409, 'TIMETABLE_OVERLAP', `overlaps ${hhmm(clash.start_min)}–${hhmm(clash.end_min)}`, { field: 'start' }); }
        accepted.push(f);
        return f;
      });
      return out.ok ? { line, ok: true, entry: Object.assign({ node_code: out.value.node_code, day_of_week: out.value.day_of_week }, entryTime(out.value), { title: out.value.title }), value: out.value }
        : { line, ok: false, errors: out.errors };
    });
    if (b.mode === 'preview') { return res.json(importAnswer(rows.map((x) => { const y = Object.assign({}, x); delete y.value; return y; }), 'preview')); }
    const bad = rows.filter((x) => !x.ok);
    if (bad.length) {
      throw new AppError(400, 'VALIDATION_ERROR', `${bad.length} row(s) have errors; nothing was imported.`,
        bad.map((x) => ({ field: `line ${x.line}`, rule: x.errors.map((e) => `${e.field}: ${e.rule}`).join('; ') })));
    }
    const result = await P.importRows('timetable', entry.id, rows.map((x) => Object.assign({ is_sample: 0 }, x.value)), actorOf(req),
      b.replace === true ? (e) => !e.is_sample : null);
    return res.json(result);
  }));

  // ---------------------------------------------------------------- announcements, safety assets, KB edits (§11.7)

  function annView(a) {
    return {
      announcement_id: a.announcement_id, building_id: a.building_id, severity: a.severity, title_en: a.title_en, title_kn: a.title_kn, body_en: a.body_en, body_kn: a.body_kn,
      starts_at: a.starts_at, ends_at: a.ends_at, updated_by: a.updated_by, created_at: a.created_at, updated_at: a.updated_at
    };
  }
  function annFields(b, partial, cur) {
    const f = {};
    if (!partial || 'severity' in b) { if (!SEVERITIES.includes(b.severity)) { throw validationError({ field: 'severity', rule: 'INFO | NOTICE' }); } f.severity = b.severity; }
    if (!partial || 'title_en' in b) { f.title_en = text(b, 'title_en', 120, true); }
    if (!partial || 'title_kn' in b) { f.title_kn = text(b, 'title_kn', 200); }
    if (!partial || 'body_en' in b) { f.body_en = text(b, 'body_en', 500); }
    if (!partial || 'body_kn' in b) { f.body_kn = text(b, 'body_kn', 800); }
    ['starts_at', 'ends_at'].forEach((k) => {
      if (partial && !(k in b)) { return; }
      if (b[k] === undefined || b[k] === null || b[k] === '') { f[k] = null; return; }
      const d = new Date(String(b[k]));
      if (Number.isNaN(d.getTime())) { throw validationError({ field: k, rule: 'ISO 8601 time' }); }
      f[k] = d.toISOString();
    });
    const s = f.starts_at !== undefined ? f.starts_at : (cur ? cur.starts_at : null);
    const e = f.ends_at !== undefined ? f.ends_at : (cur ? cur.ends_at : null);
    if (s && e && !(s < e)) { throw validationError({ field: 'ends_at', rule: 'later than starts_at' }); }
    return f;
  }
  r.get('/announcements', (req, res) => {
    const entry = buildingQuery(req);
    const t = now().toISOString();
    const active = P.list('announcements', entry.id).filter((a) => (!a.starts_at || a.starts_at <= t) && (!a.ends_at || t < a.ends_at))
      .sort((a, b) => ((a.severity === 'NOTICE' ? 0 : 1) - (b.severity === 'NOTICE' ? 0 : 1)) || (a.created_at < b.created_at ? 1 : a.created_at > b.created_at ? -1 : 0))
      .slice(0, 5).map(annView);
    res.setHeader('Cache-Control', 'no-cache');
    res.json({ building_id: entry.id, announcements: active });
  });
  r.get('/admin/announcements', admin, (req, res) => {
    const entry = buildingQuery(req);
    res.json({ building_id: entry.id, announcements: P.list('announcements', entry.id).sort((a, b) => (a.created_at < b.created_at ? 1 : -1)).map(annView) });
  });
  r.post('/admin/announcements', admin, asyncH(async (req, res) => {
    const b = body(req);
    const entry = entryFor(b.building_id);
    const row = await P.create('announcements', Object.assign({ building_id: entry.id }, annFields(b, false, null)), actorOf(req));
    res.status(201).json({ announcement: annView(row) });
  }));
  r.put('/admin/announcements/:id', admin, asyncH(async (req, res) => {
    const b = body(req);
    const cur = owned('announcements', req.params.id);
    needSome(b, ['severity', 'title_en', 'title_kn', 'body_en', 'body_kn', 'starts_at', 'ends_at']);
    res.json({ announcement: annView(await P.update('announcements', cur.announcement_id, annFields(b, true, cur), actorOf(req))) });
  }));
  r.delete('/admin/announcements/:id', admin, asyncH(async (req, res) => {
    const cur = owned('announcements', req.params.id);
    await P.remove('announcements', cur.announcement_id, actorOf(req));
    res.json({ deleted: true });
  }));

  function assetView(a) {
    return { asset_id: a.asset_id, floor_code: a.floor_code, asset_type: a.asset_type, x: a.x, y: a.y, label_en: a.label_en, label_kn: a.label_kn,
      survey_status: a.survey_status, note: a.note, updated_by: a.updated_by, updated_at: a.updated_at };
  }
  function assetFields(entry, b, partial) {
    const f = {};
    const vb = entry.payload.building.viewbox;
    if (!partial || 'floor_code' in b) {
      if (!entry.payload.floors.some((fl) => fl.floor_code === b.floor_code)) { throw validationError({ field: 'floor_code', rule: 'a floor of the building' }); }
      f.floor_code = b.floor_code;
    }
    if (!partial || 'asset_type' in b) { if (!ASSET_TYPES.includes(b.asset_type)) { throw validationError({ field: 'asset_type', rule: ASSET_TYPES.join(' | ') }); } f.asset_type = b.asset_type; }
    [['x', vb[0], vb[0] + vb[2]], ['y', vb[1], vb[1] + vb[3]]].forEach(([k, lo, hi]) => {
      if (partial && !(k in b)) { return; }
      if (typeof b[k] !== 'number' || !Number.isFinite(b[k]) || b[k] < lo || b[k] > hi) { throw validationError({ field: k, rule: `number within the viewbox (${lo} to ${hi})` }); }
      f[k] = Math.round(b[k] * 100) / 100;
    });
    if (!partial || 'label_en' in b) { f.label_en = text(b, 'label_en', 120, true); }
    if (!partial || 'label_kn' in b) { f.label_kn = text(b, 'label_kn', 200); }
    if (!partial || 'survey_status' in b) {
      const v = b.survey_status === undefined ? 'PENDING_SURVEY' : b.survey_status;
      if (!SURVEY.includes(v)) { throw validationError({ field: 'survey_status', rule: SURVEY.join(' | ') }); }
      f.survey_status = v;
    }
    if (!partial || 'note' in b) { f.note = text(b, 'note', 200); }
    return f;
  }
  r.get('/safety-assets', (req, res) => {
    const entry = buildingQuery(req);
    const floors = new Set(entry.payload.floors.map((f) => f.floor_code));
    res.setHeader('Cache-Control', 'no-cache');
    res.json({ building_id: entry.id, assets: P.list('assets', entry.id).filter((a) => floors.has(a.floor_code)).map(assetView) });
  });
  r.post('/admin/safety-assets', admin, asyncH(async (req, res) => {
    const b = body(req);
    const entry = entryFor(b.building_id);
    res.status(201).json({ asset: assetView(await P.create('assets', Object.assign({ building_id: entry.id }, assetFields(entry, b, false)), actorOf(req))) });
  }));
  r.put('/admin/safety-assets/:id', admin, asyncH(async (req, res) => {
    const b = body(req);
    const cur = owned('assets', req.params.id);
    needSome(b, ['floor_code', 'asset_type', 'x', 'y', 'label_en', 'label_kn', 'survey_status', 'note']);
    res.json({ asset: assetView(await P.update('assets', cur.asset_id, assetFields(entryFor(cur.building_id), b, true), actorOf(req))) });
  }));
  r.delete('/admin/safety-assets/:id', admin, asyncH(async (req, res) => {
    const cur = owned('assets', req.params.id);
    await P.remove('assets', cur.asset_id, actorOf(req));
    res.json({ deleted: true });
  }));

  r.put('/admin/knowledge/:entryId', admin, asyncH(async (req, res) => {
    const b = body(req);
    const file = store.fileKnowledge().data;
    const base = file.entries.find((e) => e.id === req.params.entryId);
    if (!base) { throw new AppError(404, 'ENTITY_NOT_FOUND', `Unknown knowledge entry '${req.params.entryId}'.`); }
    ['id', 'intent', 'facet', 'source'].forEach((k) => { if (k in b) { throw validationError({ field: k, rule: 'cannot be edited (provenance is kept)' }); } });
    needSome(b, KB_TEXT.concat(KB_LONG, ['facts']));
    const cur = P.get('kb', base.id);
    const payload = Object.assign({}, cur ? cur.payload_json : {});
    KB_TEXT.forEach((k) => { if (k in b) { payload[k] = text(b, k, 120, true); } });
    KB_LONG.forEach((k) => { if (k in b) { payload[k] = text(b, k, 1000, k === 'answer_en' || k === 'answer_kn'); } });
    if ('facts' in b) {
      if (!Array.isArray(b.facts) || b.facts.length > 12) { throw validationError({ field: 'facts', rule: 'array of at most 12 facts' }); }
      payload.facts = b.facts.map((f, i) => {
        if (!isPlainObject(f)) { throw validationError({ field: `facts[${i}]`, rule: 'object' }); }
        const o = {};
        ['label_en', 'label_kn', 'value_en', 'value_kn'].forEach((k) => { o[k] = text(f, k, 120, true); });
        return o;
      });
    }
    await P.putKb(base.id, payload, actorOf(req));
    res.json({ entry: store.getKnowledge().data.entries.find((e) => e.id === base.id) });
  }));
  r.delete('/admin/knowledge/:entryId', admin, asyncH(async (req, res) => {
    await P.deleteKb(req.params.entryId);
    res.json({ deleted: true });
  }));

  // ---------------------------------------------------------------- Floor Map Studio (§11.8)

  function datasetForm(payload) {
    // A served payload back into dataset form (feeds, presets with `label`).
    return {
      building_id: payload.building.building_id, name: payload.building.name, name_kn: payload.building.name_kn, short_name: payload.building.short_name,
      campus: payload.building.campus, default_floor: payload.building.default_floor, m_per_unit: payload.building.m_per_unit,
      viewbox: payload.building.viewbox, north_deg: payload.building.north_deg, assembly_point: payload.building.assembly_point,
      floors: payload.floors, nodes: payload.nodes, edges: payload.edges, cctv_feeds: payload.cctv_feeds,
      hazard_presets: (payload.building.hazard_presets || []).map((p) => ({ code: p.code, label: p.label_en || p.label, label_kn: p.label_kn, hazard_type: p.hazard_type, edges: p.edges, nodes: p.nodes }))
    };
  }
  function shapeErrors(bid, p) {
    const errs = [];
    const need = (cond, msg) => { if (!cond) { errs.push({ rule: 'SHAPE', message: msg, codes: [] }); } };
    need(isPlainObject(p), 'payload must be an object');
    if (!isPlainObject(p)) { return errs; }
    need(p.building_id === bid, 'payload.building_id must equal building_id');
    ['name', 'short_name', 'campus', 'default_floor'].forEach((k) => need(typeof p[k] === 'string' && p[k].length > 0 && p[k].length <= 160, `${k} must be a non-empty string`));
    need(typeof p.m_per_unit === 'number' && p.m_per_unit > 0 && p.m_per_unit < 10, 'm_per_unit must be a positive number (calibrate the drawing)');
    need(Array.isArray(p.viewbox) && p.viewbox.length === 4 && p.viewbox.every((v) => typeof v === 'number' && Number.isFinite(v)) && p.viewbox[2] > 0 && p.viewbox[3] > 0, 'viewbox must be [x, y, w, h]');
    need(Array.isArray(p.floors) && p.floors.length >= 1 && p.floors.length <= 12, 'floors must hold 1 to 12 floors');
    need(Array.isArray(p.nodes) && p.nodes.length >= 2 && p.nodes.length <= 2000, 'nodes must hold 2 to 2000 nodes');
    need(Array.isArray(p.edges) && p.edges.length >= 1 && p.edges.length <= 4000, 'edges must hold 1 to 4000 segments');
    need(p.cctv_feeds === undefined || Array.isArray(p.cctv_feeds), 'cctv_feeds must be an array');
    need(p.hazard_presets === undefined || Array.isArray(p.hazard_presets), 'hazard_presets must be an array');
    if (Array.isArray(p.floors)) {
      p.floors.forEach((f, i) => {
        need(isPlainObject(f) && typeof f.floor_code === 'string' && Number.isInteger(f.level_index) && typeof f.name === 'string' && typeof f.name_kn === 'string' &&
          typeof f.short_label === 'string' && typeof f.elevation_m === 'number', `floors[${i}] needs floor_code, level_index, name, name_kn, short_label, elevation_m`);
        need(isPlainObject(f) && isPlainObject(f.plan) && (f.plan.schema === 'bw-plan/1' || f.plan.schema === 'bw-plan/2') && Array.isArray(f.plan.outline) && f.plan.outline.length >= 3,
          `floors[${i}].plan needs a schema and an outline of at least 3 points`);
      });
    }
    if (Array.isArray(p.nodes)) {
      p.nodes.forEach((n, i) => need(isPlainObject(n) && typeof n.code === 'string' && typeof n.floor === 'string' && typeof n.type === 'string' && typeof n.x === 'number' && typeof n.y === 'number' &&
        typeof n.name === 'string' && Array.isArray(n.aliases), `nodes[${i}] needs code, floor, type, name, x, y and aliases`));
    }
    if (Array.isArray(p.edges)) {
      p.edges.forEach((e, i) => need(isPlainObject(e) && typeof e.code === 'string' && typeof e.from === 'string' && typeof e.to === 'string' && typeof e.type === 'string' &&
        typeof e.distance_m === 'number' && Array.isArray(e.waypoints), `edges[${i}] needs code, from, to, type, distance_m and waypoints`));
    }
    return errs;
  }
  // Every other served building in dataset form (a published overlay replaces its dataset building).
  function otherBuildings(bid) {
    const out = store.dataset.buildings.filter((b) => b.building_id !== bid).map((b) => {
      const rec = P.getStudio(b.building_id);
      return rec && rec.published ? rec.published : b;
    });
    P.published().forEach((rec) => {
      if (rec.building_id !== bid && !store.dataset.buildings.some((b) => b.building_id === rec.building_id)) { out.push(rec.published); }
    });
    return out;
  }
  function validatePayload(bid, payload) {
    const shape = shapeErrors(bid, payload);
    if (shape.length) { return { ok: false, errors: shape, warnings: [] }; }
    const ds = { schema_version: 'bw-dataset/1', dataset_version: store.dataset.dataset_version, reference_model: true, constants: store.dataset.constants,
      buildings: otherBuildings(bid).concat([Object.assign({ cctv_feeds: [], hazard_presets: [] }, payload)]) };
    let result;
    try { result = verifyDataset(ds); } catch (err) {
      return { ok: false, errors: [{ rule: 'SHAPE', message: `The graph could not be checked: ${err.message}`, codes: [] }], warnings: [] };
    }
    const codes = new Set(payload.nodes.map((n) => n.code).concat(payload.edges.map((e) => e.code)));
    const map = (m) => { const rule = m.slice(0, 3); return { rule, message: m.slice(4), codes: nodeCodesIn(m, codes) }; };
    return { ok: result.errors.length === 0, errors: result.errors.map(map), warnings: result.warnings.map(map) };
  }
  function recordView(rec) {
    const ds = store.datasetGraph(rec.building_id);
    return {
      building_id: rec.building_id, origin: rec.origin, status: rec.status, revision: rec.revision, published_revision: rec.published_revision, published_at: rec.published_at,
      base_graph_version: rec.base_graph_version, dataset_graph_version: ds ? ds.graph_version : null,
      dataset_changed: !!(ds && rec.base_graph_version && ds.graph_version !== rec.base_graph_version), updated_by: rec.updated_by, updated_at: rec.updated_at
    };
  }
  function underlayView(u) {
    return { underlay_id: u.underlay_id, building_id: u.building_id, floor_code: u.floor_code, mime: u.mime, byte_size: u.byte_size, sha256: u.sha256,
      chunk_count: u.chunk_count, width_px: u.width_px, height_px: u.height_px, source_name: u.source_name, status: u.status, created_by: u.created_by, created_at: u.created_at };
  }

  r.get('/admin/studio', upload, (req, res) => {
    if (req.query.building_id !== undefined) {
      const rec = P.getStudio(String(req.query.building_id));
      if (!rec) { throw new AppError(404, 'ENTITY_NOT_FOUND', `No Studio record for '${req.query.building_id}'.`); }
      return res.json({ record: recordView(rec), draft: rec.payload, published: rec.published });
    }
    return res.json({ json_mode_ephemeral: store.getMode() === 'json', records: P.listStudio().map(recordView), underlays: P.listUnderlays().map(underlayView) });
  });
  r.put('/admin/studio/draft', upload, asyncH(async (req, res) => {
    const b = body(req);
    const bid = typeof b.building_id === 'string' ? b.building_id : '';
    if (!STUDIO_ID.test(bid)) { throw validationError({ field: 'building_id', rule: '^[A-Z][A-Z0-9_]{2,31}$' }); }
    if (b.origin !== 'OVERLAY_FLOOR' && b.origin !== 'CUSTOM_BUILDING') { throw validationError({ field: 'origin', rule: 'OVERLAY_FLOOR | CUSTOM_BUILDING' }); }
    if (!Number.isInteger(b.revision) || b.revision < 0) { throw validationError({ field: 'revision', rule: 'integer ≥ 0 (0 for a new record)' }); }
    const datasetB = store.dataset.buildings.find((x) => x.building_id === bid);
    if (b.origin === 'OVERLAY_FLOOR' && !datasetB) { throw validationError({ field: 'building_id', rule: 'an overlay must name a dataset building' }); }
    if (b.origin === 'CUSTOM_BUILDING' && datasetB) { throw validationError({ field: 'building_id', rule: 'a new building cannot reuse a dataset building id' }); }
    const shape = shapeErrors(bid, b.payload);
    if (shape.length) { throw new AppError(400, 'VALIDATION_ERROR', shape[0].message, shape.map((e) => ({ field: 'payload', rule: e.message }))); }
    const base = datasetB ? store.datasetGraph(bid).graph_version : null;
    const rec = await P.saveStudioDraft(bid, b.origin, b.revision, b.payload, base, actorOf(req));
    res.json({ record: recordView(rec) });
  }));
  r.post('/admin/studio/validate', upload, (req, res) => {
    const b = body(req);
    const bid = String(b.building_id || '');
    let payload = b.payload;
    if (payload === undefined) {
      const rec = P.getStudio(bid);
      if (!rec) { throw new AppError(404, 'ENTITY_NOT_FOUND', `No Studio record for '${bid}'.`); }
      payload = rec.payload;
    }
    res.json(validatePayload(bid, payload));
  });
  r.post('/admin/studio/publish', upload, asyncH(async (req, res) => {
    const b = body(req);
    const bid = String(b.building_id || '');
    const rec = P.getStudio(bid);
    if (!rec) { throw new AppError(404, 'ENTITY_NOT_FOUND', `No Studio record for '${bid}'.`); }
    if (!Number.isInteger(b.revision)) { throw validationError({ field: 'revision', rule: 'integer' }); }
    if (b.revision !== rec.revision) {
      throw new AppError(409, 'REVISION_CONFLICT', `The Studio record is at revision ${rec.revision}; reload it before publishing.`, { field: 'revision', current: rec.revision });
    }
    const v = validatePayload(bid, rec.payload);
    if (!v.ok) { throw new AppError(422, 'GRAPH_INVALID', `Publishing is blocked: ${v.errors.length} check(s) failed.`, v.errors); }
    const p = rec.payload;
    const row = store.getMode() === 'mysql' && rec.origin === 'CUSTOM_BUILDING' ? {
      name: p.name, name_kn: p.name_kn || null, short_name: p.short_name, campus: p.campus, default_floor: p.default_floor, m_per_unit: p.m_per_unit,
      viewbox_w: Math.round(p.viewbox[2]), viewbox_h: Math.round(p.viewbox[3]), north_deg: p.north_deg || 0, assembly_point: p.assembly_point || null
    } : null;
    const next = await P.publishStudio(bid, b.revision, actorOf(req), row);
    const served = store.getGraph(bid);
    logger.info({ msg: 'studio_published', building_id: bid, revision: next.published_revision, graph_version: served.graph_version });
    res.json({ record: recordView(next), graph_version: served.graph_version });
  }));
  r.delete('/admin/studio/:buildingId', upload, asyncH(async (req, res) => {
    const rec = await P.deleteStudio(req.params.buildingId);
    res.json({ deleted: true, restored: rec.origin === 'OVERLAY_FLOOR' ? 'DATASET' : null });
  }));
  r.get('/admin/studio/export', upload, (req, res) => {
    const bid = String(req.query.building_id || '');
    const rec = P.getStudio(bid);
    let building = null;
    if (rec) { building = req.query.which === 'published' ? rec.published : rec.payload; }
    if (!building && store.dataset.buildings.some((b) => b.building_id === bid)) { building = datasetForm(store.getGraph(bid)); }
    if (!building) { throw new AppError(404, 'ENTITY_NOT_FOUND', `Nothing to export for '${bid}'.`); }
    const file = {
      schema_version: 'bw-dataset/1', dataset_version: store.dataset.dataset_version, reference_model: true,
      notes: `Exported from the Floor Map Studio on ${now().toISOString()}. Review it against docs/03 before adding it to data/campus-graph.json.`,
      constants: store.dataset.constants, buildings: [building]
    };
    res.setHeader('Content-Disposition', `attachment; filename="campus-graph.${bid}.json"`);
    res.type('application/json').send(JSON.stringify(file, null, 2) + '\n');
  });

  // ---------------------------------------------------------------- underlays (§11.9)

  r.post('/admin/underlays/init', upload, asyncH(async (req, res) => {
    const b = body(req);
    const bid = String(b.building_id || '');
    const knownBuilding = buildings().some((e) => e.id === bid) || !!P.getStudio(bid) || STUDIO_ID.test(bid);
    if (!knownBuilding) { throw validationError({ field: 'building_id', rule: 'a building id' }); }
    if (typeof b.floor_code !== 'string' || !/^[A-Z0-9]{1,8}$/.test(b.floor_code)) { throw validationError({ field: 'floor_code', rule: '1 to 8 letters or digits' }); }
    if (!UNDERLAY_MIMES.includes(b.mime)) { throw validationError({ field: 'mime', rule: UNDERLAY_MIMES.join(' | ') }); }
    if (!Number.isInteger(b.byte_size) || b.byte_size < 1 || b.byte_size > MAX_UNDERLAY_BYTES) { throw validationError({ field: 'byte_size', rule: `1 to ${MAX_UNDERLAY_BYTES}` }); }
    if (typeof b.sha256 !== 'string' || !/^[0-9a-f]{64}$/.test(b.sha256)) { throw validationError({ field: 'sha256', rule: '64 lowercase hex digits' }); }
    const want = Math.ceil(b.byte_size / CHUNK_BYTES);
    if (b.chunk_count !== want || want > MAX_CHUNKS) { throw validationError({ field: 'chunk_count', rule: `must be ${want} (ceil(byte_size / ${CHUNK_BYTES})), at most ${MAX_CHUNKS}` }); }
    ['width_px', 'height_px'].forEach((k) => { if (!Number.isInteger(b[k]) || b[k] < 1 || b[k] > 4096) { throw validationError({ field: k, rule: '1 to 4096' }); } });
    const u = await P.createUnderlay({ building_id: bid, floor_code: b.floor_code, mime: b.mime, byte_size: b.byte_size, sha256: b.sha256, chunk_count: b.chunk_count,
      width_px: b.width_px, height_px: b.height_px, source_name: text(b, 'source_name', 160) }, actorOf(req));
    res.status(201).json({ underlay: underlayView(u), chunk_bytes: CHUNK_BYTES });
  }));
  r.put('/admin/underlays/:id/chunks/:idx', upload, asyncH(async (req, res) => {
    const b = body(req);
    const u = P.getUnderlay(req.params.id);
    if (!u) { throw new AppError(404, 'ENTITY_NOT_FOUND', `Unknown underlay '${req.params.id}'.`); }
    const idx = /^\d{1,3}$/.test(req.params.idx) ? Number(req.params.idx) : -1;
    if (idx < 0 || idx >= u.chunk_count) { throw validationError({ field: 'idx', rule: `0 to ${u.chunk_count - 1}` }); }
    if (typeof b.data_b64 !== 'string' || !/^[A-Za-z0-9+/]*={0,2}$/.test(b.data_b64)) { throw validationError({ field: 'data_b64', rule: 'base64' }); }
    const size = Buffer.from(b.data_b64, 'base64').length;
    const expect = idx < u.chunk_count - 1 ? CHUNK_BYTES : u.byte_size - CHUNK_BYTES * (u.chunk_count - 1);
    if (size !== expect) { throw validationError({ field: 'data_b64', rule: `decodes to ${expect} bytes (got ${size})` }); }
    await P.putUnderlayChunk(u.underlay_id, idx, b.data_b64);
    res.json({ received: idx });
  }));
  r.post('/admin/underlays/:id/finalize', upload, asyncH(async (req, res) => {
    const u = await P.finalizeUnderlay(req.params.id, signatureOk);
    res.json({ underlay: underlayView(u) });
  }));
  r.delete('/admin/underlays/:id', upload, asyncH(async (req, res) => {
    await P.deleteUnderlay(req.params.id);
    res.json({ deleted: true });
  }));
  r.get('/underlays/:id', asyncH(async (req, res) => {
    const found = await P.readUnderlay(req.params.id);
    if (!found) { throw new AppError(404, 'ENTITY_NOT_FOUND', `Unknown underlay '${req.params.id}'.`); }
    res.setHeader('Content-Type', found.meta.mime);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'public, max-age=300');
    res.setHeader('ETag', `"${found.meta.sha256.slice(0, 32)}"`);
    if (found.meta.mime === 'image/svg+xml') { res.setHeader('Content-Security-Policy', "default-src 'none'; style-src 'unsafe-inline'"); }
    res.end(found.body);
  }));

  return r;
}

module.exports = {
  createPlatformRouter, ADMIN_UPLOAD_PATH, parseCsv, parseHhmm, hhmm, localClock, signatureOk, timetableView, dashboardStats, TIME_ZONE,
  sha256Hex: (buf) => crypto.createHash('sha256').update(buf).digest('hex')
};
