'use strict';
// v3.0.0 platform (docs/07 §6.14): TC-PL-01…17 and TC-V-13. Every server runs from createApp({ dataset }) in JSON mode with
// persistence off, or through an in-memory runtimeIO: no database, no file writes.
const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { createApp } = require('../server.js');
const db = require('../db.js');
const R = require('../services/router.js');
const V = require('../public/voice.js');
const BW = require('../public/common.js');
const L = require('../public/cctv.js');
const PA = require('../services/platform-api.js');

const ROOT = path.join(__dirname, '..');
const KEY = 'test-admin-key-0123456789abcdef';
const admin = { 'X-Admin-Key': KEY, 'X-Admin-Actor': 'tester' };
const WED_1015 = Date.parse('2026-12-23T04:45:00.000Z');
const clone = (x) => JSON.parse(JSON.stringify(x));
const dataset = db.loadDataset();
const payloadOf = (bid) => db.buildGraphPayload(db.datasetMeta(dataset), db.rowsFromDataset(dataset, bid));
const cse = payloadOf('CSE_BLOCK');
const demo = payloadOf('DEMO_ACCESS_BLOCK');

async function start(opts) {
  const o = opts || {};
  const app = await createApp(Object.assign({
    config: { ADMIN_API_KEY: o.key === undefined ? KEY : o.key, LOG_LEVEL: 'warn' }, clock: o.clock || (() => WED_1015),
    logStream: { write: () => {} }
  }, o.app || {}));
  const server = await new Promise((resolve) => { const s = app.listen(0, '127.0.0.1', () => resolve(s)); });
  const port = server.address().port;
  const base = `http://127.0.0.1:${port}`;
  const call = async (method, url, body, headers) => {
    const init = { method, headers: Object.assign({}, headers || {}) };
    if (body !== undefined) { init.headers['Content-Type'] = init.headers['Content-Type'] || 'application/json'; init.body = typeof body === 'string' ? body : JSON.stringify(body); }
    const res = await fetch(base + url, init);
    const buf = Buffer.from(await res.arrayBuffer());
    let json = null;
    try { json = JSON.parse(buf.toString('utf8')); } catch (err) { json = null; }
    return { status: res.status, headers: res.headers, json, text: buf.toString('utf8'), buf };
  };
  const stop = async () => { await new Promise((r) => server.close(r)); await app.locals.close(); };
  return { app, port, call, stop };
}

// A small valid building in dataset form (the TEST_ANNEX shape of tests/data.test.js with its own codes).
function studioBuilding(id, prefix) {
  const P = prefix;
  const plan = (spaces, exits) => ({ schema: 'bw-plan/1', outline: [[40, 100], [560, 100], [560, 300], [40, 300]], corridor: { rect: [40, 180, 520, 40] },
    spaces, doors: [], stairs: [], lifts: [], ramps: [], steps: [], exits });
  const n = (code, floor, type, name, x, y, flags) => Object.assign({ code: P + code, floor, type, name, name_kn: name + ' (KN)', room_no: null, x, y,
    is_exit: 0, is_accessible: 1, is_refuge: 0, is_qr_anchor: 0, is_transit: ['LOBBY', 'CORRIDOR', 'STAIRS', 'LIFT', 'RAMP'].includes(type) ? 1 : 0, aliases: [] }, flags || {});
  const e = (code, from, to, type, d, wp, extra) => Object.assign({ code: P + code, from: P + from, to: P + to, type, distance_m: d, rise_m: 0,
    is_accessible: type === 'STAIRS' || type === 'STEPS' ? 0 : 1, waypoints: wp || [], cctv: null }, extra || {});
  return {
    building_id: id, name: 'Studio Annex', name_kn: 'ಸ್ಟುಡಿಯೋ ಕಟ್ಟಡ', short_name: 'Studio Annex', campus: 'Studio test', default_floor: 'G',
    m_per_unit: 0.06, viewbox: [0, 0, 600, 400], north_deg: 0, assembly_point: 'Studio test assembly point',
    floors: [
      { floor_code: 'G', level_index: 0, name: 'Ground Floor', name_kn: 'ನೆಲ ಮಹಡಿ', short_label: 'G', elevation_m: 0,
        plan: plan([{ id: P + 'S01', kind: 'CLASSROOM', node: P + 'G_CR', room_no: P + '01', label: 'Room 01', label_kn: 'ಕೊಠಡಿ 01', rect: [150, 100, 150, 80] }],
          [{ node: P + 'G_ENT', x: 300, y: 300, orient: 'h', w: 30 }, { node: P + 'G_EXIT', x: 560, y: 200, orient: 'v', w: 24 }]) },
      { floor_code: '1F', level_index: 1, name: 'First Floor', name_kn: 'ಮೊದಲ ಮಹಡಿ', short_label: '1F', elevation_m: 3.6,
        plan: plan([
          { id: P + 'S11', kind: 'CLASSROOM', node: P + '1F_CR', room_no: P + '11', label: 'Room 11', label_kn: 'ಕೊಠಡಿ 11', rect: [150, 100, 150, 80] },
          { id: P + 'S12', kind: 'REFUGE', node: P + '1F_REFUGE', room_no: P + '12', label: 'Refuge', label_kn: 'ಆಶ್ರಯ', rect: [250, 220, 100, 80] }
        ], []) }
    ],
    nodes: [
      n('G_ENT', 'G', 'ENTRANCE', 'Studio Entrance', 300, 290, { is_exit: 1, is_qr_anchor: 1 }),
      n('G_EXIT', 'G', 'EXIT', 'Studio East Exit', 550, 200, { is_exit: 1 }),
      n('G_LOBBY', 'G', 'LOBBY', 'Studio Lobby', 300, 200),
      n('G_STAIR', 'G', 'STAIRS', 'Studio Stair', 100, 200),
      n('G_LIFT', 'G', 'LIFT', 'Studio Lift', 420, 150),
      n('G_CR', 'G', 'CLASSROOM', 'Studio Room 01', 200, 130, { room_no: P + '01' }),
      n('1F_LOBBY', '1F', 'LOBBY', 'Studio First Lobby', 300, 200, { is_qr_anchor: 1 }),
      n('1F_STAIR', '1F', 'STAIRS', 'Studio Stair 1F', 100, 200),
      n('1F_LIFT', '1F', 'LIFT', 'Studio Lift 1F', 420, 150),
      n('1F_REFUGE', '1F', 'REFUGE', 'Studio Refuge', 300, 260, { room_no: P + '12', is_refuge: 1 }),
      n('1F_CR', '1F', 'CLASSROOM', 'Studio Room 11', 200, 130, { room_no: P + '11' })
    ],
    edges: [
      e('E01', 'G_ENT', 'G_LOBBY', 'CORRIDOR', 5.4), e('E02', 'G_LOBBY', 'G_STAIR', 'CORRIDOR', 12.0), e('E03', 'G_LOBBY', 'G_EXIT', 'CORRIDOR', 15.0),
      e('E04', 'G_LOBBY', 'G_LIFT', 'CORRIDOR', 10.2, [[420, 200]]), e('E05', 'G_LOBBY', 'G_CR', 'DOORWAY', 10.2, [[200, 200]]),
      e('E06', '1F_LOBBY', '1F_STAIR', 'CORRIDOR', 12.0), e('E07', '1F_LOBBY', '1F_LIFT', 'CORRIDOR', 10.2, [[420, 200]]),
      e('E08', '1F_LOBBY', '1F_REFUGE', 'DOORWAY', 3.6), e('E09', '1F_LOBBY', '1F_CR', 'DOORWAY', 10.2, [[200, 200]]),
      e('E10', 'G_STAIR', '1F_STAIR', 'STAIRS', 18.0), e('E11', 'G_LIFT', '1F_LIFT', 'LIFT', 30.0)
    ],
    cctv_feeds: [], hazard_presets: []
  };
}

function memoryIO() { let text = null; return { read: () => { if (text === null) { throw new Error('ENOENT'); } return text; }, write: (t) => { text = t; } }; }

// ---------------------------------------------------------------- TC-PL-01, TC-PL-03 (data and router)

test('TC-PL-01 CSE_BLOCK has exactly the five anchors of docs/03 §5.7; the Wait Point is a refuge, not an anchor', () => {
  const anchors = cse.nodes.filter((n) => n.is_qr_anchor).map((n) => n.code).sort();
  assert.deepEqual(anchors, ['2F_CORR_AD1_LIFT', '2F_CORR_AD1_PASS', '2F_CORR_AD5_E', '2F_CORR_E_STAIR', 'G_ENTRANCE']);
  assert.equal(cse.nodes.filter((n) => !n.is_qr_anchor).length, 78);
  const wait = cse.nodes.find((n) => n.code === '2F_WAIT_POINT');
  assert.deepEqual([wait.is_refuge, wait.is_qr_anchor], [1, 0]);
  assert.ok(!dataset.buildings.find((b) => b.building_id === 'CSE_BLOCK').is_demo);
});

test('TC-PL-03 DEMO_ACCESS_BLOCK: flags, 1:12 ramps, standard vs step-free, lift never used in an emergency', () => {
  const b = dataset.buildings.find((x) => x.building_id === 'DEMO_ACCESS_BLOCK');
  assert.equal(b.is_demo, true);
  assert.equal(b.reference_model, true);
  assert.equal(b.short_name, 'Access Demo Block');
  assert.equal(b.demo_banner, "SYNTHETIC DEMO — Illustrates 1:12 Universal Design ramps (not BIET's real Admin Block)");
  assert.ok(b.nodes.every((n) => n.code.startsWith('DA_')) && b.edges.every((e) => e.code.startsWith('DA_')));
  assert.deepEqual(b.cctv_feeds.map((f) => f.feed_code), ['DA-CAM-01']);
  for (const c of ['DA_G_MAIN_ENT', 'DA_G_RAMP', 'DA_1F_LAB', 'DA_G_EXIT_W', 'DA_G_EXIT_E']) { assert.ok(b.nodes.some((n) => n.code === c), c); }
  assert.deepEqual(b.floors.map((f) => f.floor_code), ['G', '1F', '2F']);
  for (const f of ['G', '1F', '2F']) { assert.ok(b.nodes.some((n) => n.floor === f && n.is_qr_anchor), `anchor on ${f}`); }
  for (const f of ['1F', '2F']) { assert.ok(b.nodes.some((n) => n.floor === f && n.is_refuge), `refuge on ${f}`); }
  const ramps = b.edges.filter((e) => e.type === 'RAMP');
  assert.deepEqual(ramps.map((e) => [e.code, Math.abs(e.rise_m), e.distance_m]), [['DA_E03', 0.45, 6], ['DA_E07', 0.35, 4.2], ['DA_E09', 0.3, 4.75]]);
  ramps.forEach((e) => assert.ok(Math.abs(e.rise_m) / e.distance_m <= 1 / 12 + 1e-9, e.code));
  assert.equal(b.nodes.find((n) => n.code === 'DA_G_EXIT_E').is_accessible, 0);
  assert.equal(b.nodes.find((n) => n.code === 'DA_G_EXIT_W').is_accessible, 1);

  const g = R.createGraph(demo);
  const st = R.mergeState(null, null);
  const edgeType = (c) => demo.edges.find((e) => e.code === c).type;
  const std = R.route(g, { from: 'DA_G_MAIN_ENT', to: 'DA_G_LOBBY', profile: 'standard' }, st);
  const acc = R.route(g, { from: 'DA_G_MAIN_ENT', to: 'DA_G_LOBBY', profile: 'accessible' }, st);
  assert.deepEqual([std.status, std.route.distance_m], ['OK', 18]);
  assert.deepEqual(std.route.edges.map(edgeType), ['STEPS', 'STEPS']);
  assert.deepEqual([acc.status, acc.route.distance_m], ['OK', 36]);
  assert.ok(acc.route.edges.includes('DA_E03') && acc.route.edges.includes('DA_E07'));
  assert.ok(!acc.route.edges.some((c) => edgeType(c) === 'STEPS' || edgeType(c) === 'STAIRS'));
  const up = R.route(g, { from: 'DA_G_MAIN_ENT', to: 'DA_2F_LAB', profile: 'accessible' }, st);
  assert.ok(up.route.edges.some((c) => edgeType(c) === 'LIFT') && !up.route.edges.some((c) => edgeType(c) === 'STAIRS'));
  const ev = R.evacuate(g, { from: 'DA_2F_LAB', profile: 'accessible' }, st);
  assert.equal(ev.status, 'NO_SAFE_ROUTE');
  assert.equal(ev.shelter.code, 'DA_2F_REFUGE');
  assert.ok(!(ev.route ? ev.route.edges : []).some((c) => edgeType(c) === 'LIFT'));
  const closed = R.mergeState({ state_version: 1, densities: {}, blocked_edges: ['DA_E03'], blocked_nodes: [] }, null);
  const r2 = R.route(g, { from: 'DA_G_MAIN_ENT', to: 'DA_G_LOBBY', profile: 'accessible' }, closed);
  assert.deepEqual([r2.status, r2.reason], ['NO_ROUTE', 'NO_ACCESSIBLE_PATH']);
});

test('TC-PL-12 smoke-spread waves grow outward from the seed segment without repeats', () => {
  const waves = L.smokeWaves(cse, 'E04', 4);
  assert.equal(waves.length, 4);
  assert.deepEqual(waves[0], ['E04']);
  const seen = new Set();
  const ends = (c) => { const e = cse.edges.find((x) => x.code === c); return [e.from, e.to]; };
  waves.forEach((w, k) => {
    assert.deepEqual(w, w.slice().sort());
    w.forEach((c) => { assert.ok(!seen.has(c), `${c} repeated`); seen.add(c); });
    if (k > 0) {
      const prevNodes = new Set(waves[k - 1].flatMap(ends));
      w.forEach((c) => assert.ok(ends(c).some((n) => prevNodes.has(n)), `${c} is adjacent to wave ${k}`));
    }
  });
  assert.deepEqual(L.smokeWaves(cse, 'NOPE', 4), []);
});

// ---------------------------------------------------------------- TC-PL-04 buildings and dashboard

test('TC-PL-04 buildings order and dashboard isolation (demo never mixed into real counts)', async () => {
  const s = await start();
  try {
    const b = await s.call('GET', '/api/buildings');
    assert.equal(b.json.default_building_id, 'CSE_BLOCK');
    assert.deepEqual(b.json.buildings.map((x) => [x.building_id, x.is_demo, x.source]), [['CSE_BLOCK', false, 'DATASET'], ['DEMO_ACCESS_BLOCK', true, 'DATASET']]);
    assert.match(b.json.buildings[1].demo_banner, /^SYNTHETIC DEMO/);
    const g = await s.call('GET', '/api/graph');
    assert.equal(g.json.building.building_id, 'CSE_BLOCK');
    assert.equal(g.json.building.is_demo, false);
    const d = await s.call('GET', '/api/dashboard');
    assert.equal(d.status, 200);
    assert.equal(d.json.building.building_id, 'CSE_BLOCK');
    assert.deepEqual(d.json.buildings.map((x) => x.building_id), ['CSE_BLOCK']);
    assert.equal(d.json.totals.nodes, 83);
    assert.equal(d.json.totals.qr_anchors, 5);
    assert.equal(d.json.totals.ramps_validated, 0);
    assert.deepEqual([d.json.totals.floors, d.json.totals.floors_mapped, d.json.totals.floors_pending], [3, 1, 2]);
    assert.equal(d.json.totals.exits, 6);
    assert.equal(d.json.totals.accessible_exits, 1);
    assert.equal(d.json.totals.refuges, 1);
    assert.equal(d.json.totals.safety_assets.pending_survey, 6);
    assert.equal(d.json.live.timetable.has_timetable, true);
    assert.ok(d.json.live.timetable.in_session >= 1);
    const sos = await s.call('POST', '/api/rescue-alerts', { client_ref: crypto.randomUUID(), node_code: '2F_WAIT_POINT', source: 'MANUAL_SOS', message: 'private text' });
    assert.equal(sos.status, 201);
    const d2 = await s.call('GET', '/api/dashboard?building_id=CSE_BLOCK');
    assert.equal(d2.json.live.sos_open, 1);
    assert.ok(!d2.text.includes('private text') && !d2.text.includes(sos.json.alert.reference), 'counts only');
    const dd = await s.call('GET', '/api/dashboard?building_id=DEMO_ACCESS_BLOCK');
    assert.equal(dd.json.building.is_demo, true);
    assert.equal(dd.json.totals.ramps_validated, 3);
    assert.equal(dd.json.totals.nodes, 62);
    assert.equal(dd.json.live.sos_open, 0);
    const inc = await s.call('GET', '/api/dashboard?include_demo=1');
    assert.deepEqual(inc.json.buildings.map((x) => x.building_id), ['CSE_BLOCK', 'DEMO_ACCESS_BLOCK']);
    assert.equal(inc.json.totals.nodes, 83);
  } finally { await s.stop(); }
});

// ---------------------------------------------------------------- TC-PL-05 staff

test('TC-PL-05 staff CRUD, CSV preview and commit, search and voice', async () => {
  const s = await start();
  try {
    const bad = await s.call('POST', '/api/admin/staff', { building_id: 'CSE_BLOCK', node_code: '2F_WC_GENTS', full_name: 'X' }, admin);
    assert.equal(bad.status, 400);
    const unknown = await s.call('POST', '/api/admin/staff', { building_id: 'CSE_BLOCK', node_code: 'NOPE_X', full_name: 'X' }, admin);
    assert.equal(unknown.status, 404);
    const noKey = await s.call('POST', '/api/admin/staff', { building_id: 'CSE_BLOCK', node_code: '2F_STAFF_A238', full_name: 'X' });
    assert.equal(noKey.status, 401);
    const c = await s.call('POST', '/api/admin/staff', { building_id: 'CSE_BLOCK', node_code: '2F_STAFF_A238', full_name: 'Dr. Kavya Rao', designation: 'Assistant Professor', department: 'CSE' }, admin);
    assert.equal(c.status, 201);
    assert.match(c.json.staff.staff_id, /^st_[0-9a-f]{16}$/);
    assert.equal(c.json.staff.room_no, 'A238');
    const u = await s.call('PUT', `/api/admin/staff/${c.json.staff.staff_id}`, { seat_label: 'Cubicle 3' }, admin);
    assert.deepEqual([u.status, u.json.staff.seat_label, u.json.staff.updated_by], [200, 'Cubicle 3', 'tester']);
    const n = await s.call('GET', '/api/nodes?q=kavya');
    assert.equal(n.json.results[0].code, '2F_STAFF_A238');

    const csv = 'full_name,full_name_kn,designation,department,room,seat_label,aliases\r\n"Prof. Arun, K",,Professor,CSE,A239,,arun sir;ak\r\nNobody,,,,A999,,\r\n';
    const pv = await s.call('POST', '/api/admin/staff/import', { building_id: 'CSE_BLOCK', csv, mode: 'preview' }, admin);
    assert.equal(pv.status, 200);
    assert.deepEqual([pv.json.valid, pv.json.invalid], [1, 1]);
    assert.equal(pv.json.rows[0].staff.full_name, 'Prof. Arun, K');
    assert.deepEqual(pv.json.rows[0].staff.aliases, ['arun sir', 'ak']);
    assert.equal(pv.json.rows[1].line, 3);
    assert.match(pv.json.rows[1].errors[0].rule, /A999/);
    const cm = await s.call('POST', '/api/admin/staff/import', { building_id: 'CSE_BLOCK', csv, mode: 'commit' }, admin);
    assert.equal(cm.status, 400);
    assert.equal((await s.call('GET', '/api/staff')).json.staff.length, 1, 'nothing imported');
    const good = 'full_name,full_name_kn,designation,department,room,seat_label,aliases\nProf. Arun K,,Professor,CSE,A239,,\n';
    const cm2 = await s.call('POST', '/api/admin/staff/import', { building_id: 'CSE_BLOCK', csv: good, mode: 'commit', replace: true }, admin);
    assert.deepEqual(cm2.json, { imported: 1, replaced: 1 });
    const list = await s.call('GET', '/api/staff?building_id=CSE_BLOCK');
    assert.deepEqual(list.json.staff.map((x) => [x.full_name, x.node_code]), [['Prof. Arun K', '2F_HOD_A239']]);
    const del = await s.call('DELETE', `/api/admin/staff/${list.json.staff[0].staff_id}`, undefined, admin);
    assert.equal(del.status, 200);
    assert.equal((await s.call('GET', '/api/staff')).json.staff.length, 0);
  } finally { await s.stop(); }
});

test('TC-V-13 set P (docs/06 §9.4): staff names, room availability and the unchanged step-free modifier', () => {
  const idx = V.buildIndex(cse, null, { staff: [{ staff_id: 'st_0000000000000001', node_code: '2F_STAFF_A238', full_name: 'Dr. Kavya Rao', aliases: [] }] });
  const ctx = { start: 'G_ENTRANCE' };
  const p = (u) => V.parse(u, idx, ctx);
  const p1 = p('Where is Kavya Rao?');
  assert.deepEqual([p1.intent, p1.target.codes, p1.target.staff[0].full_name], ['WHERE_IS', ['2F_STAFF_A238'], 'Dr. Kavya Rao']);
  const p2 = p('Where is Dr. Kavya');
  assert.deepEqual([p2.intent, p2.target.codes], ['WHERE_IS', ['2F_STAFF_A238']]);
  assert.ok(p2.target.staff);
  const p3 = p('Take me to Kavya');
  assert.deepEqual([p3.intent, p3.target.codes], ['NAVIGATE', ['2F_STAFF_A238']]);
  const p4 = p('Is A245 free?');
  assert.deepEqual([p4.intent, p4.target.codes], ['ROOM_FREE', ['2F_CLASSROOM_A245']]);
  const p5 = p('Is room 241 free now');
  assert.deepEqual([p5.intent, p5.target.codes], ['ROOM_FREE', ['2F_CLASSROOM_A241']]);
  assert.deepEqual([p('Find an empty classroom').intent, p('Find an empty classroom').room_type], ['FIND_FREE_ROOM', 'CLASSROOM']);
  assert.equal(p('ಖಾಲಿ ತರಗತಿ ಎಲ್ಲಿದೆ').intent, 'FIND_FREE_ROOM');
  const p8 = p('Take me to A245 step free');
  assert.deepEqual([p8.intent, p8.target.codes, p8.profile], ['NAVIGATE', ['2F_CLASSROOM_A245'], 'accessible']);
  const rooms = PA.timetableView(cse, require('../data/platform-seed.json').timetable.filter((t) => t.building_id === 'CSE_BLOCK').map((t) => Object.assign({ is_active: 1 }, t)), new Date(WED_1015)).rooms;
  assert.equal(rooms.find((x) => x.node_code === '2F_CLASSROOM_A245').state, 'IN_SESSION');
  assert.equal(rooms.find((x) => x.node_code === '2F_CLASSROOM_A241').state, 'AVAILABLE');
});

// ---------------------------------------------------------------- TC-PL-06 overrides and timetable

test('TC-PL-06 room overrides leave the graph untouched; timetable states, overlap and import', async () => {
  const s = await start();
  try {
    const g1 = await s.call('GET', '/api/graph?building_id=CSE_BLOCK');
    const put = await s.call('PUT', '/api/admin/room-overrides/2F_CLASSROOM_A245?building_id=CSE_BLOCK', { display_name: 'Cloud Computing Lab', aliases: ['cloud lab', 'ಕ್ಲೌಡ್ ಲ್ಯಾಬ್'] }, admin);
    assert.equal(put.status, 200);
    assert.equal(put.json.override.display_name, 'Cloud Computing Lab');
    const g2 = await s.call('GET', '/api/graph?building_id=CSE_BLOCK');
    assert.equal(g2.text, g1.text, 'graph body byte-identical');
    assert.equal(g2.headers.get('etag'), g1.headers.get('etag'));
    assert.equal(g2.json.graph_version, g1.json.graph_version);
    assert.equal((await s.call('GET', '/api/nodes?q=cloud%20lab')).json.results[0].code, '2F_CLASSROOM_A245');
    assert.equal((await s.call('GET', '/api/room-overrides')).json.overrides.length, 1);
    assert.equal((await s.call('PUT', '/api/admin/room-overrides/NOPE_X', { display_name: 'x' }, admin)).status, 404);
    assert.equal((await s.call('DELETE', '/api/admin/room-overrides/2F_CLASSROOM_A245', undefined, admin)).status, 200);
    assert.equal((await s.call('GET', '/api/nodes?q=cloud%20lab')).json.results.length, 0);

    const tt = await s.call('GET', '/api/timetable?building_id=CSE_BLOCK&now=2026-12-23T04:45:00Z');
    assert.deepEqual([tt.json.day_of_week, tt.json.time, tt.json.time_zone, tt.json.has_timetable], [3, '10:15', 'Asia/Kolkata', true]);
    const a245 = tt.json.rooms.find((x) => x.node_code === '2F_CLASSROOM_A245');
    assert.deepEqual([a245.state, a245.current.start, a245.current.end, a245.current.is_sample], ['IN_SESSION', '10:00', '11:00', true]);
    const a241 = tt.json.rooms.find((x) => x.node_code === '2F_CLASSROOM_A241');
    assert.deepEqual([a241.state, a241.next.start], ['AVAILABLE', '14:00']);
    assert.ok(tt.json.rooms.every((x) => ['CLASSROOM', 'LAB', 'HALL'].includes(cse.nodes.find((n) => n.code === x.node_code).type)));
    const clash = await s.call('POST', '/api/admin/timetable', { building_id: 'CSE_BLOCK', node_code: '2F_CLASSROOM_A245', day_of_week: 3, start: '10:30', end: '11:30', title: 'Data Structures' }, admin);
    assert.deepEqual([clash.status, clash.json.error.code], [409, 'TIMETABLE_OVERLAP']);
    const ok = await s.call('POST', '/api/admin/timetable', { building_id: 'CSE_BLOCK', node_code: '2F_CLASSROOM_A241', day_of_week: 3, start: '10:00', end: '10:50', title: 'Data Structures', course_code: 'BCS304' }, admin);
    assert.equal(ok.status, 201);
    const tt2 = await s.call('GET', '/api/timetable?now=2026-12-23T04:45:00Z');
    assert.equal(tt2.json.rooms.find((x) => x.node_code === '2F_CLASSROOM_A241').state, 'IN_SESSION');
    assert.equal((await s.call('POST', '/api/admin/timetable', { building_id: 'CSE_BLOCK', node_code: '2F_STAFF_A238', day_of_week: 1, start: '09:00', end: '10:00', title: 'x' }, admin)).status, 400);
    const csv = 'room,day,start,end,title,title_kn,course_code,faculty,batch\nA243,Mon,09:00,10:00,Maths,,,,\nA243,Mon,09:30,10:30,Clash,,,,\n';
    const pv = await s.call('POST', '/api/admin/timetable/import', { building_id: 'CSE_BLOCK', csv, mode: 'preview' }, admin);
    assert.deepEqual([pv.status, pv.json.valid, pv.json.invalid], [200, 1, 1]);
    const csv2 = 'room,day,start,end,title,title_kn,course_code,faculty,batch\nA243,Mon,09:00,10:00,Maths,,,,\n';
    const cm = await s.call('POST', '/api/admin/timetable/import', { building_id: 'CSE_BLOCK', csv: csv2, mode: 'commit', replace: true }, admin);
    assert.deepEqual(cm.json, { imported: 1, replaced: 1 });
    const after = await s.call('GET', '/api/timetable');
    assert.ok(after.json.entries.some((e) => e.is_sample), 'sample rows kept on replace');
    assert.equal(after.json.entries.filter((e) => !e.is_sample).length, 1);
  } finally { await s.stop(); }
});

// ---------------------------------------------------------------- TC-PL-07 announcements

test('TC-PL-07 announcements: NOTICE before INFO, window respected, admin sees all', async () => {
  const s = await start();
  try {
    const mk = (b) => s.call('POST', '/api/admin/announcements', Object.assign({ building_id: 'CSE_BLOCK' }, b), admin);
    assert.equal((await mk({ severity: 'INFO', title_en: 'Library open late' })).status, 201);
    assert.equal((await mk({ severity: 'NOTICE', title_en: 'Fire drill at 3 pm', title_kn: 'ಮಧ್ಯಾಹ್ನ 3 ಕ್ಕೆ ಅಗ್ನಿ ಅಭ್ಯಾಸ' })).status, 201);
    assert.equal((await mk({ severity: 'NOTICE', title_en: 'Old notice', starts_at: '2026-12-01T00:00:00Z', ends_at: '2026-12-02T00:00:00Z' })).status, 201);
    assert.equal((await mk({ severity: 'INFO', title_en: 'Future', starts_at: '2027-01-10T00:00:00Z' })).status, 201);
    assert.equal((await mk({ severity: 'URGENT', title_en: 'x' })).status, 400);
    assert.equal((await mk({ severity: 'INFO', title_en: 'x', starts_at: '2027-01-02T00:00:00Z', ends_at: '2027-01-01T00:00:00Z' })).status, 400);
    const pub = await s.call('GET', '/api/announcements?building_id=CSE_BLOCK');
    assert.deepEqual(pub.json.announcements.map((a) => [a.severity, a.title_en]), [['NOTICE', 'Fire drill at 3 pm'], ['INFO', 'Library open late']]);
    const all = await s.call('GET', '/api/admin/announcements?building_id=CSE_BLOCK', undefined, admin);
    assert.equal(all.json.announcements.length, 4);
    assert.equal((await s.call('GET', '/api/admin/announcements')).status, 401);
    assert.equal((await s.call('GET', '/api/announcements?building_id=DEMO_ACCESS_BLOCK')).json.announcements.length, 0);
  } finally { await s.stop(); }
});

// ---------------------------------------------------------------- TC-PL-08 auth before body parse

function slowPost(port, urlPath, headers, total) {
  return new Promise((resolve, reject) => {
    const req = http.request({ host: '127.0.0.1', port, path: urlPath, method: 'PUT', headers: Object.assign({ 'Content-Type': 'application/json', 'Content-Length': total }, headers) });
    let sentAll = false;
    req.on('response', (res) => {
      let text = '';
      res.on('data', (d) => { text += d; });
      res.on('end', () => { resolve({ status: res.statusCode, json: JSON.parse(text), sentAll }); req.destroy(); });
    });
    req.on('error', (err) => { if (err.code !== 'ECONNRESET' && err.code !== 'EPIPE') { reject(err); } });
    req.write('{"building_id":"');
    const t = setTimeout(() => { sentAll = true; req.end('x'.repeat(total - 17) + '"'); }, 1500);
    if (t.unref) { t.unref(); }
  });
}

test('TC-PL-08 admin upload routes refuse unauthenticated callers before reading the body; size limits', async () => {
  const off = await start({ key: '' });
  try {
    const r = await slowPost(off.port, '/api/admin/studio/draft', {}, 300000);
    assert.deepEqual([r.status, r.json.error.code, r.sentAll], [503, 'ADMIN_DISABLED', false]);
  } finally { await off.stop(); }
  const s = await start();
  try {
    const none = await slowPost(s.port, '/api/admin/studio/draft', {}, 300000);
    assert.deepEqual([none.status, none.json.error.code, none.sentAll], [401, 'ADMIN_KEY_INVALID', false]);
    const wrong = await slowPost(s.port, '/api/admin/underlays/init', { 'X-Admin-Key': KEY + 'x' }, 300000);
    assert.deepEqual([wrong.status, wrong.json.error.code, wrong.sentAll], [401, 'ADMIN_KEY_INVALID', false]);
    const big = JSON.stringify({ building_id: 'X', pad: 'x'.repeat(300000) });
    const okKey = await s.call('POST', '/api/admin/studio/validate', big, admin);
    assert.deepEqual([okKey.status, okKey.json.error.code], [404, 'ENTITY_NOT_FOUND'], 'an authenticated 300 KB body is read and validated');
    const pub = await s.call('POST', '/api/route', JSON.stringify({ from: 'G_ENTRANCE', to: '2F_HOD_A239', pad: 'x'.repeat(20000) }));
    assert.deepEqual([pub.status, pub.json.error.code], [413, 'PAYLOAD_TOO_LARGE']);
    const huge = await s.call('PUT', '/api/admin/studio/draft', JSON.stringify({ pad: 'x'.repeat(600000) }), admin);
    assert.deepEqual([huge.status, huge.json.error.code], [413, 'PAYLOAD_TOO_LARGE']);
    assert.match(huge.json.error.message, /512 KB/);
    const smallAdmin = await s.call('POST', '/api/admin/staff', JSON.stringify({ building_id: 'CSE_BLOCK', pad: 'x'.repeat(20000) }), admin);
    assert.equal(smallAdmin.status, 413, 'non-upload admin routes keep 16 KB');
  } finally { await s.stop(); }
});

// ---------------------------------------------------------------- TC-PL-09 underlays

test('TC-PL-09 underlay chunks reassemble exactly; SVG gets a sandbox CSP; bad uploads are rejected', async () => {
  const s = await start();
  try {
    const body = Buffer.concat([Buffer.from([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A]), crypto.randomBytes(600000)]);
    const sha = crypto.createHash('sha256').update(body).digest('hex');
    const init = await s.call('POST', '/api/admin/underlays/init', { building_id: 'CSE_BLOCK', floor_code: 'G', mime: 'image/png', byte_size: body.length, sha256: sha, chunk_count: 3, width_px: 2400, height_px: 1600, source_name: 'ground.png' }, admin);
    assert.equal(init.status, 201);
    assert.equal(init.json.chunk_bytes, 262144);
    const id = init.json.underlay.underlay_id;
    assert.match(id, /^ul_[0-9a-f]{16}$/);
    const part = (i) => body.subarray(i * 262144, Math.min(body.length, (i + 1) * 262144)).toString('base64');
    assert.equal((await s.call('POST', `/api/admin/underlays/${id}/finalize`, undefined, admin)).status, 409);
    for (const i of [2, 0, 1]) { assert.equal((await s.call('PUT', `/api/admin/underlays/${id}/chunks/${i}`, { data_b64: part(i) }, admin)).status, 200); }
    assert.equal((await s.call('PUT', `/api/admin/underlays/${id}/chunks/0`, { data_b64: part(2) }, admin)).status, 400, 'wrong chunk length');
    const fin = await s.call('POST', `/api/admin/underlays/${id}/finalize`, undefined, admin);
    assert.deepEqual([fin.status, fin.json.underlay.status], [200, 'READY']);
    const got = await s.call('GET', `/api/underlays/${id}`);
    assert.equal(got.status, 200);
    assert.ok(got.buf.equals(body), 'byte-identical');
    assert.equal(got.headers.get('content-type'), 'image/png');
    assert.equal(got.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(got.headers.get('cache-control'), 'public, max-age=300');

    const svg = Buffer.from('<?xml version="1.0"?>\n<!-- plan -->\n<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"><rect width="10" height="10"/></svg>');
    const si = await s.call('POST', '/api/admin/underlays/init', { building_id: 'CSE_BLOCK', floor_code: '1F', mime: 'image/svg+xml', byte_size: svg.length, sha256: crypto.createHash('sha256').update(svg).digest('hex'), chunk_count: 1, width_px: 10, height_px: 10 }, admin);
    const sid = si.json.underlay.underlay_id;
    await s.call('PUT', `/api/admin/underlays/${sid}/chunks/0`, { data_b64: svg.toString('base64') }, admin);
    assert.equal((await s.call('POST', `/api/admin/underlays/${sid}/finalize`, undefined, admin)).status, 200);
    const sg = await s.call('GET', `/api/underlays/${sid}`);
    assert.equal(sg.headers.get('content-type'), 'image/svg+xml');
    assert.equal(sg.headers.get('content-security-policy'), "default-src 'none'; style-src 'unsafe-inline'");

    const up = async (buf, mime, sha) => {
      const r = await s.call('POST', '/api/admin/underlays/init', { building_id: 'CSE_BLOCK', floor_code: 'G', mime, byte_size: buf.length, sha256: sha || crypto.createHash('sha256').update(buf).digest('hex'), chunk_count: 1, width_px: 5, height_px: 5 }, admin);
      await s.call('PUT', `/api/admin/underlays/${r.json.underlay.underlay_id}/chunks/0`, { data_b64: buf.toString('base64') }, admin);
      return [r.json.underlay.underlay_id, await s.call('POST', `/api/admin/underlays/${r.json.underlay.underlay_id}/finalize`, undefined, admin)];
    };
    const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A]), Buffer.alloc(32)]);
    const [, wrongHash] = await up(png, 'image/png', '0'.repeat(64));
    assert.deepEqual([wrongHash.status, wrongHash.json.error.code], [422, 'UNDERLAY_REJECTED']);
    const [rid, wrongType] = await up(png, 'image/jpeg');
    assert.equal(wrongType.status, 422);
    assert.equal((await s.call('GET', `/api/underlays/${rid}`)).status, 404, 'a rejected upload is discarded');
    const [, entity] = await up(Buffer.from('<!DOCTYPE svg [<!ENTITY a "b">]><svg></svg>'), 'image/svg+xml');
    assert.equal(entity.status, 422);
    assert.equal((await s.call('POST', '/api/admin/underlays/init', { building_id: 'CSE_BLOCK', floor_code: 'G', mime: 'text/html', byte_size: 10, sha256: '0'.repeat(64), chunk_count: 1, width_px: 5, height_px: 5 }, admin)).status, 400);
    assert.equal((await s.call('DELETE', `/api/admin/underlays/${id}`, undefined, admin)).status, 200);
    assert.equal((await s.call('GET', `/api/underlays/${id}`)).status, 404);
  } finally { await s.stop(); }
});

// ---------------------------------------------------------------- TC-PL-10 Map Studio

test('TC-PL-10 Studio draft, validation, publish, restart survival, overlay and delete', async () => {
  const io = memoryIO();
  const mkStore = async () => { const st = new db.JsonStore({ dataset: clone(dataset), persist: true, runtimeIO: io, clock: () => WED_1015, reason: 'forced' }); await st.init(); return st; };
  const s = await start({ app: { store: await mkStore() } });
  let s2 = null;
  try {
    const good = studioBuilding('STUDIO_ANNEX', 'SX_');
    const bad = clone(good);
    const ramp = bad.edges.find((e) => e.code === 'SX_E03');
    ramp.type = 'RAMP'; ramp.rise_m = 1.67;
    const d1 = await s.call('PUT', '/api/admin/studio/draft', { building_id: 'STUDIO_ANNEX', origin: 'CUSTOM_BUILDING', revision: 0, payload: bad }, admin);
    assert.deepEqual([d1.status, d1.json.record.revision, d1.json.record.status], [200, 1, 'DRAFT']);
    const stale = await s.call('PUT', '/api/admin/studio/draft', { building_id: 'STUDIO_ANNEX', origin: 'CUSTOM_BUILDING', revision: 0, payload: good }, admin);
    assert.deepEqual([stale.status, stale.json.error.code], [409, 'REVISION_CONFLICT']);
    const v = await s.call('POST', '/api/admin/studio/validate', { building_id: 'STUDIO_ANNEX' }, admin);
    assert.equal(v.json.ok, false);
    const v05 = v.json.errors.find((e) => e.rule === 'V05');
    assert.ok(v05 && v05.codes.includes('SX_E03'), JSON.stringify(v.json.errors));
    const blocked = await s.call('POST', '/api/admin/studio/publish', { building_id: 'STUDIO_ANNEX', revision: 1 }, admin);
    assert.deepEqual([blocked.status, blocked.json.error.code], [422, 'GRAPH_INVALID']);
    assert.equal((await s.call('PUT', '/api/admin/studio/draft', { building_id: 'CSE_BLOCK', origin: 'CUSTOM_BUILDING', revision: 0, payload: good }, admin)).status, 400);
    const clashCodes = clone(good);
    clashCodes.nodes[2].code = 'G_ENTRANCE';
    assert.equal((await s.call('POST', '/api/admin/studio/validate', { building_id: 'STUDIO_ANNEX', payload: clashCodes }, admin)).json.ok, false, 'codes stay globally unique');
    const d2 = await s.call('PUT', '/api/admin/studio/draft', { building_id: 'STUDIO_ANNEX', origin: 'CUSTOM_BUILDING', revision: 1, payload: good }, admin);
    assert.equal(d2.json.record.revision, 2);
    assert.equal((await s.call('POST', '/api/admin/studio/validate', { building_id: 'STUDIO_ANNEX' }, admin)).json.ok, true);
    const pub = await s.call('POST', '/api/admin/studio/publish', { building_id: 'STUDIO_ANNEX', revision: 2 }, admin);
    assert.equal(pub.status, 200);
    assert.equal(pub.json.record.status, 'PUBLISHED');
    const bl = await s.call('GET', '/api/buildings');
    assert.deepEqual(bl.json.buildings.map((b) => [b.building_id, b.source]), [['CSE_BLOCK', 'DATASET'], ['STUDIO_ANNEX', 'STUDIO'], ['DEMO_ACCESS_BLOCK', 'DATASET']]);
    const route = await s.call('POST', '/api/route', { from: 'SX_G_ENT', to: 'SX_1F_CR' });
    assert.equal(route.json.status, 'OK');
    const exp = await s.call('GET', '/api/admin/studio/export?building_id=STUDIO_ANNEX&which=published', undefined, admin);
    assert.match(exp.headers.get('content-disposition'), /campus-graph\.STUDIO_ANNEX\.json/);
    assert.equal(exp.json.buildings[0].building_id, 'STUDIO_ANNEX');

    // Overlay: a dataset building with a traced change on a placeholder floor.
    const overlay = clone(dataset.buildings.find((b) => b.building_id === 'CSE_BLOCK'));
    overlay.nodes.find((n) => n.code === '1F_LIFT').name = 'Lift - First Floor (traced)';
    const o1 = await s.call('PUT', '/api/admin/studio/draft', { building_id: 'CSE_BLOCK', origin: 'OVERLAY_FLOOR', revision: 0, payload: overlay }, admin);
    assert.equal(o1.json.record.base_graph_version, cse.graph_version);
    const o2 = await s.call('POST', '/api/admin/studio/publish', { building_id: 'CSE_BLOCK', revision: 1 }, admin);
    assert.equal(o2.status, 200);
    assert.notEqual(o2.json.graph_version, cse.graph_version);
    const g = await s.call('GET', '/api/graph?building_id=CSE_BLOCK');
    assert.deepEqual([g.json.building.source, g.json.nodes.find((n) => n.code === '1F_LIFT').name], ['STUDIO', 'Lift - First Floor (traced)']);
    const list = await s.call('GET', '/api/admin/studio', undefined, admin);
    assert.equal(list.json.json_mode_ephemeral, true);
    assert.deepEqual(list.json.records.map((r) => [r.building_id, r.origin, r.dataset_changed]), [['CSE_BLOCK', 'OVERLAY_FLOOR', false], ['STUDIO_ANNEX', 'CUSTOM_BUILDING', false]]);

    await s.stop();
    s2 = await start({ app: { store: await mkStore() } });
    const after = await s2.call('GET', '/api/buildings');
    assert.ok(after.json.buildings.some((b) => b.building_id === 'STUDIO_ANNEX' && b.source === 'STUDIO'), 'published building survives a restart');
    assert.equal((await s2.call('GET', '/api/graph?building_id=CSE_BLOCK')).json.building.source, 'STUDIO');
    const del = await s2.call('DELETE', '/api/admin/studio/CSE_BLOCK', undefined, admin);
    assert.deepEqual(del.json, { deleted: true, restored: 'DATASET' });
    const back = await s2.call('GET', '/api/graph?building_id=CSE_BLOCK');
    assert.deepEqual([back.json.building.source, back.json.graph_version], ['DATASET', cse.graph_version]);
    assert.equal((await s2.call('DELETE', '/api/admin/studio/STUDIO_ANNEX', undefined, admin)).json.restored, null);
    assert.equal((await s2.call('GET', '/api/graph?building_id=STUDIO_ANNEX')).status, 404);
  } finally {
    if (s2) { await s2.stop(); } else { await s.stop(); }
  }
});

// ---------------------------------------------------------------- TC-PL-11 deep links and share links (client logic)

test('TC-PL-11 ?to= survives a QR scan, refuges are accepted, share links are origin-relative', () => {
  assert.deepEqual(BW.parseQrPayload('https://wayfinding.bietdvg.edu/navigator.html?qr=G_ENTRANCE&to=2F_CLASSROOM_A245', cse, 'https:'),
    { ok: true, code: 'G_ENTRANCE', to: '2F_CLASSROOM_A245' });
  assert.deepEqual(BW.parseQrPayload('https://x.edu/navigator.html?qr=G_ENTRANCE&to=NOPE_X', cse, 'https:'), { ok: true, code: 'G_ENTRANCE' });
  assert.deepEqual(BW.parseQrPayload('2F_WAIT_POINT', cse, 'https:'), { ok: true, code: '2F_WAIT_POINT' });
  assert.deepEqual(BW.parseQrPayload('2F_HOD_A239', cse, 'https:'), { ok: false, reason: 'NOT_ANCHOR', code: '2F_HOD_A239' });
  const d = BW.resolveDeepLink('?qr=G_ENTRANCE&to=2F_CLASSROOM_A245', cse);
  assert.deepEqual([d.start, d.to, d.startError], [{ code: 'G_ENTRANCE', verified: true }, '2F_CLASSROOM_A245', false]);
  assert.deepEqual(BW.resolveDeepLink('?qr=2F_WAIT_POINT', cse).start, { code: '2F_WAIT_POINT', verified: true });
  assert.equal(BW.resolveDeepLink('?qr=2F_HOD_A239', cse).startError, true);
  assert.deepEqual(BW.resolveDeepLink('?from=2F_HOD_A239&floor=2F&building=CSE_BLOCK&share=here', cse).start, { code: '2F_HOD_A239', verified: false });
  for (const origin of ['https://wayfinding.bietdvg.edu', 'http://localhost:3000/']) {
    const o = origin.replace(/\/+$/, '');
    const here = BW.shareLinks(origin, 'here', '2F_HOD_A239', '2F', 'CSE_BLOCK', 'I am here:');
    assert.equal(here.url, `${o}/navigator.html?from=2F_HOD_A239&floor=2F&building=CSE_BLOCK&share=here`);
    assert.equal(here.whatsapp, 'https://wa.me/?text=' + encodeURIComponent('I am here: ' + here.url));
    assert.equal(here.sms, 'sms:?body=' + encodeURIComponent('I am here: ' + here.url));
    assert.equal(BW.shareLinks(origin, 'meet', 'DA_2F_LAB', '2F', 'DEMO_ACCESS_BLOCK', '').url, `${o}/navigator.html?to=DA_2F_LAB&building=DEMO_ACCESS_BLOCK&share=meet`);
  }
});

// ---------------------------------------------------------------- TC-PL-14, TC-PL-15, TC-PL-16, TC-PL-17

test('TC-PL-14 dashboard.html and admin.html carry the strict CSP', async () => {
  const s = await start();
  try {
    const want = {};
    Object.entries(require('../server.js').CSP_DIRECTIVES).forEach(([k, v]) => { want[k.replace(/[A-Z]/g, (c) => '-' + c.toLowerCase())] = v.join(' '); });
    for (const page of ['/dashboard.html', '/admin.html']) {
      const r = await s.call('GET', page);
      assert.equal(r.status, 200, page);
      assert.match(r.headers.get('content-type'), /text\/html/);
      assert.match(r.headers.get('cache-control'), /no-cache/);
      const got = {};
      String(r.headers.get('content-security-policy')).split(';').map((x) => x.trim()).filter(Boolean).forEach((x) => { const [k, ...v] = x.split(/\s+/); got[k] = v.join(' '); });
      assert.deepEqual(got, want, page);
    }
  } finally { await s.stop(); }
});

test('TC-PL-15 the service worker precaches the v3 shell and never caches admin, uploads or writes', () => {
  const sw = fs.readFileSync(path.join(ROOT, 'public', 'sw.js'), 'utf8');
  const shell = sw.match(/const SHELL = \[([\s\S]*?)\];/)[1];
  for (const f of ['/dashboard.html', '/dashboard.css', '/dashboard.js', '/admin.html', '/admin.css', '/admin.js', '/studio.js']) { assert.ok(shell.includes(`'${f}'`), f); }
  assert.match(sw, /\/api\/admin\//);
  assert.match(sw, /\/api\/underlays\//);
  assert.match(sw, /req\.method !== 'GET'/);
});

test('TC-PL-16 CSV parsing (RFC 4180) and formula-safe export', () => {
  assert.deepEqual(PA.parseCsv('\uFEFFa,b,c\r\n"x, y","say ""hi""",\n\n1,2,3\n'), [['a', 'b', 'c'], ['x, y', 'say "hi"', ''], ['1', '2', '3']]);
  assert.deepEqual(PA.parseCsv('a\n"multi\nline"'), [['a'], ['multi\nline']]);
  assert.equal(BW.toCsv([['=SUM(A1)', '+1', '-2', '@x', 'plain', 'a,b']]), "'=SUM(A1),'+1,'-2,'@x,plain,\"a,b\"\r\n");
  assert.deepEqual([PA.parseHhmm('09:05'), PA.parseHhmm('24:00'), PA.parseHhmm('25:00'), PA.hhmm(605)], [545, 1440, null, '10:05']);
  assert.deepEqual(PA.localClock(new Date(WED_1015)), { day: 3, minute: 615, time: '10:15' });
});

test('TC-PL-17 KB edits keep provenance and revert to the file exactly', async () => {
  const s = await start();
  try {
    const file = fs.readFileSync(path.join(ROOT, 'data', 'knowledge-base.json'), 'utf8');
    assert.equal((await s.call('GET', '/api/knowledge')).text, file);
    const put = await s.call('PUT', '/api/admin/knowledge/placement.highest', { answer_en: 'The highest package for the 2026 batch is ₹40 LPA (edited).' }, admin);
    assert.equal(put.status, 200);
    assert.deepEqual([put.json.entry.source, put.json.entry.edited.by], ['TP2026', 'tester']);
    const kb = await s.call('GET', '/api/knowledge');
    assert.equal(kb.json.overrides, 1);
    const e = kb.json.entries.find((x) => x.id === 'placement.highest');
    assert.deepEqual([e.source, e.intent, e.facet], ['TP2026', 'PLACEMENT_INFO', 'HIGHEST']);
    assert.match(e.answer_en, /edited/);
    assert.equal(kb.headers.get('cache-control'), 'public, max-age=300');
    assert.equal((await s.call('PUT', '/api/admin/knowledge/placement.highest', { source: 'PROJECT_DOCS' }, admin)).status, 400);
    assert.equal((await s.call('PUT', '/api/admin/knowledge/nope', { answer_en: 'x' }, admin)).status, 404);
    assert.equal((await s.call('DELETE', '/api/admin/knowledge/placement.highest', undefined, admin)).status, 200);
    assert.equal((await s.call('GET', '/api/knowledge')).text, file);
  } finally { await s.stop(); }
});

test('Platform seed (docs/03 §11.3): rows are inserted once and a deleted seed row stays deleted', async () => {
  const io = memoryIO();
  const mk = async () => { const st = new db.JsonStore({ dataset: clone(dataset), persist: true, runtimeIO: io, clock: () => WED_1015 }); await st.init(); return st; };
  const a = await mk();
  assert.equal(a.platform.list('assets').length, 12);
  assert.equal(a.platform.list('timetable').length, 16);
  await a.platform.remove('assets', 'seed-sa-cse-01', 'tester');
  await a.close();
  const b = await mk();
  assert.equal(b.platform.list('assets').length, 11);
  assert.equal(b.platform.get('assets', 'seed-sa-cse-01'), null);
  await b.close();
});

test('TC-PL-13 version 3.0.0 in package.json, package-lock.json, sw.js and the landing footer', () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
  const lock = JSON.parse(fs.readFileSync(path.join(ROOT, 'package-lock.json'), 'utf8'));
  assert.equal(pkg.version, '3.0.0');
  assert.equal(lock.version, '3.0.0');
  assert.equal(lock.packages[''].version, '3.0.0');
  assert.match(fs.readFileSync(path.join(ROOT, 'public', 'sw.js'), 'utf8'), /^const APP_VERSION = '3\.0\.0';$/m);
  assert.match(fs.readFileSync(path.join(ROOT, 'public', 'index.html'), 'utf8'), /<p id="footer-version" class="tabular">v3\.0\.0<\/p>/);
  assert.deepEqual(Object.keys(pkg.devDependencies || {}), [], 'zero devDependencies');
  const v = fs.readFileSync(path.join(ROOT, 'public', 'vendor', 'pdfjs', 'VERSION'), 'utf8');
  assert.match(v, /^pdfjs-dist 6\.5\.438/);
  for (const f of ['pdf.min.mjs', 'pdf.worker.min.mjs']) {
    const want = crypto.createHash('sha384').update(fs.readFileSync(path.join(ROOT, 'public', 'vendor', 'pdfjs', f))).digest('base64');
    assert.ok(v.includes(`sha384 ${f}: ${want}`), `${f} hash recorded in VERSION`);
  }
  assert.ok(fs.existsSync(path.join(ROOT, 'public', 'vendor', 'pdfjs', 'LICENSE')));
});

test('TC-PL-20 Studio logic: ASCII DXF parsing, 1:12 gradient indicator, orthogonal waypoints, code suggestions', () => {
  const SL = require('../public/studio.js');
  const dxf = ['0', 'SECTION', '2', 'HEADER', '9', '$INSUNITS', '70', '4', '0', 'ENDSEC',
    '0', 'SECTION', '2', 'ENTITIES',
    '0', 'LINE', '8', 'WALLS', '10', '0', '20', '0', '11', '10000', '21', '0',
    '0', 'LWPOLYLINE', '90', '4', '70', '1', '10', '0', '20', '0', '10', '10000', '20', '0', '10', '10000', '20', '6000', '10', '0', '20', '6000',
    '0', 'POLYLINE', '70', '0', '0', 'VERTEX', '10', '1000', '20', '1000', '0', 'VERTEX', '10', '1000', '20', '5000', '0', 'SEQEND',
    '0', 'TEXT', '10', '2000', '20', '3000', '40', '250', '1', 'A241',
    '0', 'MTEXT', '10', '6000', '20', '3000', '40', '250', '1', '{\\fArial;Staff}\\PRoom',
    '0', 'ENDSEC', '0', 'EOF'].join('\r\n');
  const d = SL.parseDxf(dxf);
  assert.deepEqual([d.units, d.unit_m], [4, 0.001]);
  assert.equal(d.segments.length, 1 + 4 + 1);
  assert.deepEqual(d.bounds, { minX: 0, minY: 0, maxX: 10000, maxY: 6000 });
  assert.deepEqual(d.texts.map((t) => t.text), ['A241', 'Staff Room']);
  assert.deepEqual(SL.gradeOf(0.45, 6), { ratio: 0.075, label: '1:13.3', ok: true });
  assert.equal(SL.gradeOf(0.35, 4.2).ok, true);
  assert.deepEqual([SL.gradeOf(0.5, 4.8).label, SL.gradeOf(0.5, 4.8).ok], ['1:9.6', false]);
  assert.deepEqual(SL.orthoWaypoints([0, 0], [10, 0]), []);
  assert.deepEqual(SL.orthoWaypoints([0, 0], [10, 5]), [[10, 0]]);
  assert.equal(SL.suggestCode('NB', 'G', 'CLASSROOM', {}), 'NB_G_CR1');
  assert.equal(SL.suggestCode('', '1F', 'CORRIDOR', { '1F_CORR1': true }), '1F_CORR2');
  assert.ok(SL.CODE_RE.test(SL.suggestCode('NB', 'G', 'LIFT', {})));
});

test('UX-G2 v3 colour pairs (pills, tags, notices, demo banner, nav on navy) keep at least 4.5:1', () => {
  const lum = (hex) => {
    const c = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4)));
    return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
  };
  const ratio = (a, b) => { const x = lum(a); const y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
  const css = fs.readFileSync(path.join(ROOT, 'public', 'tokens.css'), 'utf8');
  const t = {};
  for (const m of css.matchAll(/--(c-[a-z0-9-]+):\s*(#[0-9A-Fa-f]{6})\s*;/g)) { t[m[1]] = m[2]; }
  const pairs = [
    ['IN_SESSION pill', t['c-crimson-ink'], t['c-crimson-50']], ['AVAILABLE pill', t['c-exit-ink'], t['c-exit-50']],
    ['demo tag', t['c-amber-ink'], t['c-amber-50']], ['sample tag', t['c-route-active'], t['c-route-50']], ['tag', t['c-muted'], t['c-corridor']],
    ['demo banner', t['c-ink'], t['c-amber-50']], ['NOTICE strip', t['c-ink'], t['c-amber-50']], ['INFO strip', t['c-ink'], '#F8FAFC'],
    ['nav on navy', t['c-on-dark'], t['c-navy-900']], ['nav on navy-800', t['c-on-dark'], t['c-navy-800']], ['nav on navy blue', t['c-on-dark'], t['c-navy-blue']],
    ['selected tab', t['c-route-active'], t['c-route-50']], ['grade ok', t['c-exit-ink'], '#FFFFFF'], ['grade bad', t['c-crimson-ink'], '#FFFFFF'],
    ['pending note', t['c-amber-ink'], '#FFFFFF'], ['dashboard muted on slate', t['c-muted'], t['c-slate-canvas']]
  ];
  for (const [name, fg, bg] of pairs) { assert.ok(fg && bg, name); assert.ok(ratio(fg, bg) >= 4.5, `${name}: ${ratio(fg, bg).toFixed(2)}`); }
});

test('TC-PL-21 copy: seed asset labels name the place only; counted nouns agree with their number', () => {
  const seed = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'data', 'platform-seed.json'), 'utf8'));
  assert.ok(seed.safety_assets.length >= 6);
  seed.safety_assets.forEach((a) => {
    assert.doesNotMatch(a.label_en, /pending survey|demo location|synthetic/i, a.asset_id);
    assert.ok(!a.label_kn.includes('ಸಮೀಕ್ಷೆ ಬಾಕಿ') && !a.label_kn.includes('ಕೃತಕ'), a.asset_id);
    assert.ok(!a.label_en.startsWith(BW.t('asset.' + a.asset_type, 'en')), a.asset_id + ' repeats its type');
    assert.ok(!a.label_kn.startsWith(BW.t('asset.' + a.asset_type, 'kn')), a.asset_id + ' repeats its type (KN)');
  });
  const src = fs.readFileSync(path.join(__dirname, '..', 'public', 'common.js'), 'utf8');
  assert.doesNotMatch(src, /^\s*"[\w.]+": "[^"\n]*\((?:s|ಗಳು|ಗಳ)\)[^"\n]*",?$/m, 'no "(s)" plurals in UI strings');
  assert.equal(BW.tn('dash.k.lifts', 1, 'en'), '1 lift');
  assert.equal(BW.tn('dash.k.lifts', 0, 'en'), '0 lifts');
  assert.equal(BW.tn('dash.k.lifts', 3, 'en'), '3 lifts');
  assert.equal(BW.tn('dash.k.hose', 1, 'en'), '1 hose reel');
  assert.equal(BW.tn('dash.k.aid', 2, 'en'), '2 first-aid boxes');
  assert.equal(BW.tn('cmp.flights', 1, 'en'), '1 stair flight');
  ['dash.k.floors_n', 'dash.k.nodes', 'dash.k.segments', 'dash.k.lifts', 'dash.k.ext', 'dash.k.hose', 'dash.k.aid', 'cmp.risers', 'cmp.flights',
    'cmp.flights_short', 'admin.csv.valid', 'admin.csv.rows', 'admin.csv.commit', 'admin.csv.replace', 'admin.lv.active', 'admin.lv.people',
    'studio.vertical', 'studio.cal_pick', 'studio.outline_pts'].forEach((k) => {
    ['_one', '_other'].forEach((suf) => {
      ['en', 'kn'].forEach((l) => {
        assert.notEqual(BW.t(k + suf, l), k + suf, `${k}${suf} (${l})`);
        assert.ok(src.split('"' + k + suf + '"').length - 1 === 2, `${k}${suf} defined once in EN and once in KN`);
      });
    });
  });
});
