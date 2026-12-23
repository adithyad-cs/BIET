'use strict';
// API and integration (docs/07 §2.1 level A): createApp({ dataset }) on an ephemeral port in JSON mode, called with fetch.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { createApp } = require('../server.js');
const db = require('../db.js');
const R = require('../services/router.js');
const V = require('../public/voice.js');

const ROOT = path.join(__dirname, '..');
const KEY = 'test-admin-key-0123456789abcdef';
const CSP = "default-src 'self'; script-src 'self' https://cdn.jsdelivr.net https://unpkg.com; style-src 'self'; img-src 'self' data: blob:; font-src 'self'; media-src 'self' https: blob:; connect-src 'self' https://storage.googleapis.com https://cdn.jsdelivr.net https://unpkg.com; worker-src 'self' blob:; frame-ancestors 'none'; base-uri 'self'; form-action 'self'; object-src 'none'";
const SOS_REF = /^SOS-\d{6}-[0-9A-HJKMNP-TV-Z]{4}$/;
const dataset = db.loadDataset();
const payload = db.buildGraphPayload(db.datasetMeta(dataset), db.rowsFromDataset(dataset, 'CSE_BLOCK'));
const graph = R.createGraph(payload);

async function start(opts) {
  const o = opts || {};
  const logs = [];
  const app = await createApp(Object.assign({ config: { ADMIN_API_KEY: o.key === undefined ? KEY : o.key, LOG_LEVEL: 'info' }, logStream: { write: (s) => logs.push(s) } }, o.app || {}));
  const server = await new Promise((resolve) => { const s = app.listen(0, '127.0.0.1', () => resolve(s)); });
  const base = `http://127.0.0.1:${server.address().port}`;
  const call = async (method, url, body, headers) => {
    const init = { method, headers: Object.assign({}, headers || {}) };
    if (body !== undefined) {
      if (!init.headers['Content-Type']) { init.headers['Content-Type'] = 'application/json'; }
      init.body = typeof body === 'string' ? body : JSON.stringify(body);
    }
    const res = await fetch(base + url, init);
    const text = await res.text();
    let json = null;
    try { json = text ? JSON.parse(text) : null; } catch (err) { json = null; }
    return { status: res.status, headers: res.headers, json, text };
  };
  const stop = async () => { await new Promise((r) => server.close(r)); await app.locals.close(); };
  return { app, base, call, stop, logs: () => logs.map((l) => JSON.parse(l)), raw: logs };
}
const admin = { 'X-Admin-Key': KEY };
function uuid() { return require('node:crypto').randomUUID(); }
// Directive-by-directive comparison: helmet joins directives with ';' and docs/02 §10.2 writes '; '.
function cspMap(header) {
  const map = {};
  String(header || '').split(';').map((d) => d.trim()).filter(Boolean).forEach((d) => { const [k, ...v] = d.split(/\s+/); map[k] = v.join(' '); });
  return map;
}

test('health, config, buildings, graph with ETag, router file, static headers and error envelopes', async () => {
  const s = await start();
  try {
    const h = await s.call('GET', '/api/health');
    assert.equal(h.status, 200);
    for (const k of ['status', 'app_version', 'router_version', 'db_mode', 'db', 'outbox_pending', 'admin_enabled', 'uptime_s', 'server_time']) { assert.ok(k in h.json, k); }
    assert.equal(h.json.app_version, JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8')).version);
    assert.deepEqual([h.json.db_mode, h.json.db.durable, h.json.db.reason], ['json', false, 'forced']);
    const c = await s.call('GET', '/api/config');
    assert.equal(c.json.campus_security_phone, null);
    assert.deepEqual(c.json.emergency_numbers.map((n) => n.number), ['112', '101', '108']);
    assert.deepEqual(c.json.hero_video_sources, []);
    const b = await s.call('GET', '/api/buildings');
    assert.deepEqual(b.json.buildings.map((x) => x.building_id), ['CSE_BLOCK', 'DEMO_ACCESS_BLOCK']);
    assert.equal(b.json.default_building_id, 'CSE_BLOCK');
    const g = await s.call('GET', '/api/graph');
    assert.equal(g.status, 200);
    assert.equal(g.json.nodes.length, 83);
    assert.equal(g.json.edges.length, 86);
    assert.equal(g.json.building.hazard_presets.length, 11);
    assert.equal(g.json.building.viewbox.join(' '), '0 0 1029 886');
    assert.deepEqual(g.json.floors.map((f) => [f.floor_code, f.plan.schema, f.plan.is_placeholder === true]), [['G', 'bw-plan/2', true], ['1F', 'bw-plan/2', true], ['2F', 'bw-plan/2', false]]);
    assert.ok(require('node:zlib').gzipSync(g.text).length <= 25 * 1024, 'GET /api/graph gzip ≤ 25 KB (docs/02 §12)');
    assert.equal(g.json.graph_version, db.graphVersionOf(dataset, 'CSE_BLOCK'));
    assert.equal(g.headers.get('etag'), `"${g.json.graph_version}"`);
    const g304 = await s.call('GET', '/api/graph', undefined, { 'If-None-Match': g.headers.get('etag') });
    assert.equal(g304.status, 304);
    assert.equal((await s.call('GET', '/api/graph?building_id=NOPE')).json.error.code, 'BUILDING_NOT_FOUND');
    const lib = await s.call('GET', '/lib/router.js');
    assert.equal(lib.text, fs.readFileSync(path.join(ROOT, 'services', 'router.js'), 'utf8'));
    assert.equal(lib.headers.get('cache-control'), 'public, max-age=300');
    assert.equal((await s.call('GET', '/sw.js')).headers.get('cache-control'), 'no-cache');
    assert.match((await s.call('GET', '/manifest.json')).headers.get('content-type'), /application\/manifest\+json/);
    const nf = await s.call('GET', '/api/nope');
    assert.equal(nf.status, 404);
    assert.ok(nf.json.error.code && nf.json.error.message && nf.json.error.request_id);
    const page404 = await s.call('GET', '/missing-page');
    assert.equal(page404.status, 404);
    assert.match(page404.text, /notfound/);
    const unsupported = await s.call('POST', '/api/route', 'from=G_ENTRANCE', { 'Content-Type': 'text/plain' });
    assert.equal(unsupported.status, 415);
    const badJson = await s.call('POST', '/api/route', '{bad');
    assert.equal(badJson.json.error.code, 'INVALID_JSON');
  } finally { await s.stop(); }
});

test('TC-S-04 (A) security headers: the CSP equals docs/02 §10.2', async () => {
  const s = await start();
  try {
    for (const url of ['/', '/navigator.html', '/qr-plaques.html', '/api/health']) {
      const r = await s.call('GET', url);
      assert.deepEqual(cspMap(r.headers.get('content-security-policy')), cspMap(CSP), url);
      assert.equal(r.headers.get('x-content-type-options'), 'nosniff');
      assert.ok(r.headers.get('referrer-policy'));
      assert.equal(r.headers.get('x-powered-by'), null);
      assert.equal(r.headers.get('set-cookie'), null);
    }
  } finally { await s.stop(); }
});

test('TC-R-05 / TC-R-06 / TC-R-07 / TC-E-01 / TC-E-06 computed endpoints', async () => {
  const s = await start();
  try {
    const r5 = await s.call('POST', '/api/route', { from: 'G_ENTRANCE', to: '2F_HOD_A239' });
    assert.equal(r5.status, 200);
    assert.deepEqual(r5.json.route.nodes, ['G_ENTRANCE', 'G_EXIT_STAIRS_C', '1F_STAIRS_C', '2F_STAIRS_C', '2F_CORR_AD1_STAIR', '2F_CORR_AD1_C2', '2F_CORR_AD1_C1',
      '2F_CORR_AD1_LIFT', '2F_CORR_AD2_A247', '2F_CORR_AD3_JN', '2F_CORR_AD3', '2F_HOD_A239']);
    assert.equal(r5.json.route.distance_m, 63.9);
    assert.equal(r5.json.route.instructions[0].text_en, 'Start at Ground Entrance – Lift Lobby. Turn left and walk 4 m toward Central Staircase.');
    assert.deepEqual(r5.json.route.instructions.map((i) => i.type), ['DEPART', 'STAIRS_UP', 'CONTINUE', 'TURN_RIGHT', 'TURN_RIGHT', 'ARRIVE']);
    assert.deepEqual([r5.json.computed_by, r5.json.router_version], ['server', R.version]);
    const sim = (edges, nodes) => ({ densities: {}, blocked_edges: edges || [], blocked_nodes: nodes || [] });
    const cases = [
      [{ from: 'G_ENTRANCE', to: '2F_CLASSROOM_A245', profile: 'accessible', simulation: sim(['E78', 'E79']) }, 'NO_ACCESSIBLE_PATH'],
      [{ from: '2F_CLASSROOM_A245', to: 'G_ENTRANCE', simulation: sim(['E68', 'E70', 'E72', 'E74', 'E76', 'E78', 'E79']) }, 'NO_PATH'],
      [{ from: 'G_ENTRANCE', to: 'G_EXIT_STAIRS_A2D', simulation: sim([], ['G_EXIT_STAIRS_A2D']) }, 'DESTINATION_BLOCKED'],
      [{ from: '2F_CLASSROOM_A241', to: '2F_HOD_A239', simulation: sim([], ['2F_CLASSROOM_A241']) }, 'ORIGIN_BLOCKED'],
      [{ from: 'G_ENTRANCE', to: '2F_ARYABHATA_HALL', profile: 'accessible' }, 'DESTINATION_NOT_ACCESSIBLE']
    ];
    for (const [body, reason] of cases) {
      const r = await s.call('POST', '/api/route', body);
      assert.equal(r.status, 200, reason);
      assert.equal(r.json.status, 'NO_ROUTE');
      assert.equal(r.json.reason, reason);
      assert.ok(r.json.message_en && r.json.message_kn);
    }
    const a = await s.call('POST', '/api/route', cases[0][0]);
    assert.deepEqual(a.json.blocking_factors, [{ kind: 'HAZARD', preset_code: 'LIFT_OUT', edges: ['E78', 'E79'] }]);
    const b = await s.call('POST', '/api/route', cases[1][0]);
    assert.ok(b.json.blocking_factors.length > 0);
    const toilets = payload.nodes.filter((n) => n.type === 'AMENITY').map((n) => n.code);
    const r7 = await s.call('POST', '/api/route', { from: 'G_ENTRANCE', to_any: toilets });
    assert.equal(r7.json.destination.code, '2F_WC_GENTS');
    assert.deepEqual(r7.json.candidates.map((c) => [c.code, c.distance_m, c.reachable]), [
      ['2F_WC_GENTS', 73.2, true], ['2F_WC_LADIES', 76.5, true], ['2F_WC_N_GENTS', 77.2, true],
      ['2F_WC_N_LADIES', 80.5, true], ['2F_WC_E_GENTS', 89.9, true], ['2F_WC_E_LADIES', 96.3, true]
    ]);
    const e1 = await s.call('POST', '/api/evacuate', { from: '2F_CLASSROOM_A247_A248' });
    assert.equal(e1.json.status, 'SAFE_ROUTE');
    assert.equal(e1.json.exit.code, 'G_EXIT_STAIRS_C');
    assert.equal(e1.json.route.distance_m, 54.5);
    assert.equal(e1.json.assembly_point, payload.building.assembly_point);
    assert.match(e1.json.assembly_point, /^Assembly Point A — .*Gate A5/);
    const e6 = await s.call('POST', '/api/evacuate', { from: '2F_CLASSROOM_A245', profile: 'accessible' });
    assert.deepEqual([e6.json.status, e6.json.reason, e6.json.shelter.code, e6.json.route.distance_m], ['NO_SAFE_ROUTE', 'NO_ACCESSIBLE_EXIT', '2F_WAIT_POINT', 49.7]);
    assert.deepEqual(e6.json.sos_prefill, { source: 'NO_SAFE_ROUTE', node_code: '2F_WAIT_POINT', needs: ['WHEELCHAIR'] });
  } finally { await s.stop(); }
});

test('TC-R-08 (A) server answers equal the browser module for a seeded sample of pairs, profiles and states', async () => {
  const s = await start();
  try {
    const vm = require('node:vm');
    const src = (await s.call('GET', '/lib/router.js')).text;
    const sandbox = { window: {} };
    sandbox.self = sandbox.window;
    vm.createContext(sandbox);
    vm.runInContext(src, sandbox);
    const B = sandbox.window.WayfindingRouter;
    const bGraph = B.createGraph((await s.call('GET', '/api/graph')).json);
    const sims = [{}, { densities: { 'CAM-01': 0.8 } }, { densities: { 'CAM-01': 0.8, 'CAM-04': 0.8 } }, { blocked_edges: ['E72', 'E73'] }, { blocked_edges: ['E78', 'E79'] }, { blocked_edges: ['E68', 'E70', 'E72', 'E74', 'E76'] }];
    const codes = payload.nodes.map((n) => n.code);
    let seed = 20261212;
    const rnd = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };
    for (let i = 0; i < 240; i++) {
      const from = codes[Math.floor(rnd() * codes.length)];
      const to = codes[Math.floor(rnd() * codes.length)];
      if (from === to) { continue; }
      const simulation = Object.assign({ densities: {}, blocked_edges: [], blocked_nodes: [] }, sims[i % sims.length]);
      const profile = i % 2 ? 'accessible' : 'standard';
      const server = (await s.call('POST', '/api/route', { from, to, profile, simulation })).json;
      const local = B.route(bGraph, { from, to, profile }, B.mergeState(null, simulation));
      const pick = (x) => JSON.stringify(x.route ? [x.status, x.route.nodes, x.route.edges, x.route.distance_m, x.route.cost] : [x.status, x.reason]);
      assert.equal(pick(server), pick(local), `${from}→${to} ${profile} ${JSON.stringify(simulation)}`);
    }
  } finally { await s.stop(); }
});

test('TC-V-06 (A) GET /api/nodes ranks exactly like the search box', async () => {
  const s = await start();
  try {
    const index = V.buildIndex(payload, db.loadKnowledge().data);
    for (const q of ['hod', 'toilet', 'dra', 'cent lib', 'libary', '245', '247', 'dept off', 'ಲೈಬ್ರರಿ']) {
      const api = (await s.call('GET', '/api/nodes?limit=50&q=' + encodeURIComponent(q))).json.results.map((r) => [r.code, r.score]);
      const box = V.searchPlaces(q, index, 50).map((r) => [r.code, r.score]);
      assert.deepEqual(api, box, q);
    }
    const hod = (await s.call('GET', '/api/nodes?q=hod')).json.results;
    assert.deepEqual(hod.slice(0, 4).map((r) => [r.code, r.score]), [['2F_HOD_A239', 0.95], ['2F_HOD_E_EAST', 0.85], ['2F_HOD_E_WEST', 0.85], ['2F_CLASSROOM_S_HOD', 0.75]]);
    assert.equal((await s.call('GET', '/api/nodes?qr_only=1&limit=50')).json.results.length, 5);
    const anchor = await s.call('GET', '/api/nodes/2F_HOD_A239?anchor=1');
    assert.equal(anchor.status, 404);
    assert.equal(anchor.json.error.details.reason, 'NOT_QR_ANCHOR');
    assert.equal((await s.call('GET', '/api/nodes/2F_CORR_AD1_LIFT?anchor=1')).json.node.building_id, 'CSE_BLOCK');
    assert.equal((await s.call('GET', '/api/nodes?limit=99')).status, 400);
  } finally { await s.stop(); }
});

test('TC-E-10 (A) SOS: created, replayed, JSON mode, and logged without the message text', async () => {
  const s = await start();
  try {
    const body = { client_ref: uuid(), node_code: '2F_WAIT_POINT', source: 'NO_SAFE_ROUTE', people_count: 2, needs: ['WHEELCHAIR'], message: 'Two of us at the wait point, smoke in corridor', client_ts: '2026-12-22T10:16:40.000Z' };
    const first = await s.call('POST', '/api/rescue-alerts', body);
    assert.equal(first.status, 201);
    assert.match(first.json.alert.reference, SOS_REF);
    assert.equal(first.json.persisted, 'json');
    assert.deepEqual([first.json.alert.node_code, first.json.alert.floor_code, first.json.alert.x, first.json.alert.y], ['2F_WAIT_POINT', '2F', 501.7, 427.1]);
    assert.ok(first.json.message_en.includes(first.json.alert.reference));
    const again = await s.call('POST', '/api/rescue-alerts', body);
    assert.equal(again.status, 200);
    assert.equal(again.json.alert.reference, first.json.alert.reference);
    const list = await s.call('GET', '/api/rescue-alerts?building_id=CSE_BLOCK&status=OPEN,ACKNOWLEDGED', undefined, admin);
    assert.equal(list.json.alerts.filter((a) => a.reference === first.json.alert.reference).length, 1);
    const line = s.logs().find((l) => l.msg === 'rescue_alert');
    assert.equal(line.level, 'warn');
    assert.deepEqual([line.reference, line.node, line.floor], [first.json.alert.reference, '2F_WAIT_POINT', '2F']);
    assert.ok(!s.raw.join('').includes('smoke in corridor'), 'the message text is never logged');
  } finally { await s.stop(); }
});

test('TC-E-10 (3) a failed database write goes to the outbox and is written when the pool recovers', async () => {
  const rows = [];
  let failing = true;
  const conn = {
    connection: {},
    query: async (sql, params) => {
      if (/^\s*INSERT INTO rescue_alerts/i.test(sql)) {
        if (failing) { throw Object.assign(new Error('Lock wait timeout exceeded'), { code: 'ER_LOCK_WAIT_TIMEOUT' }); }
        rows.push(Object.assign({}, params, { needs: params.needs }));
        return [{ affectedRows: 1 }];
      }
      if (/FROM rescue_alerts WHERE client_ref/i.test(sql)) {
        return [rows.filter((r) => r.client_ref === params.c).map((r) => ({
          reference: r.reference, client_ref: r.client_ref, building_id: r.b, status: r.status, source: r.source, node_code: r.node, floor_code: r.floor,
          x: r.x, y: r.y, people_count: r.people, needs: r.needs, message: r.message, status_note: null, created_at: r.created_at,
          acknowledged_at: null, resolved_at: null, updated_at: r.created_at
        }))];
      }
      return [[]];
    },
    beginTransaction: async () => {}, commit: async () => {}, rollback: async () => {}, release: () => {}, destroy: () => {}
  };
  const store = new db.MySqlStore({ MYSQL_HOST: '127.0.0.1' }, { pool: { getConnection: async () => conn, end: async () => {} }, dataset, knowledge: db.loadKnowledge() });
  try {
    const alert = { client_ref: uuid(), building_id: 'CSE_BLOCK', node_code: '2F_WAIT_POINT', floor_code: '2F', x: 501.7, y: 427.1, source: 'MANUAL_SOS', people_count: 1, needs: [], message: null };
    const created = await store.createRescueAlert(alert);
    assert.deepEqual([created.created, created.persisted], [true, 'memory']);
    assert.match(created.alert.reference, SOS_REF);
    assert.equal(store.outbox.size, 1);
    const replay = await store.createRescueAlert(alert);
    assert.deepEqual([replay.created, replay.alert.reference], [false, created.alert.reference]);
    failing = false;
    await store.outbox.flush();
    assert.equal(store.outbox.size, 0);
    assert.equal(rows.length, 1);
    assert.equal(rows[0].reference, created.alert.reference);
  } finally { store.outbox.stop(); }
});

test('TC-D-01 (A) JSON fallback reasons and strict MySQL mode', async () => {
  const deps = { dataset, knowledge: db.loadKnowledge() };
  const forced = await db.createStore({ DB_MODE: 'json' }, deps);
  const unconfigured = await db.createStore({ DB_MODE: 'auto', MYSQL_HOST: '' }, deps);
  for (const [store, reason] of [[forced, 'forced'], [unconfigured, 'unconfigured']]) {
    const h = await store.health();
    assert.deepEqual([h.mode, h.durable, h.reason], ['json', false, reason]);
    await store.close();
  }
  await assert.rejects(db.createStore({ DB_MODE: 'mysql', MYSQL_HOST: '' }, deps), (err) => err.code === 'DB_UNREACHABLE');
  const s = await start({ app: { store: await db.createStore({ DB_MODE: 'auto' }, deps) } });
  try {
    assert.equal((await s.call('GET', '/api/health')).json.db.reason, 'unconfigured');
    for (const [m, u, b] of [['GET', '/api/graph'], ['POST', '/api/route', { from: 'G_ENTRANCE', to: '2F_HOD_A239' }], ['POST', '/api/evacuate', { from: '2F_HOD_A239' }], ['GET', '/api/status'], ['GET', '/api/knowledge']]) {
      assert.equal((await s.call(m, u, b)).status, 200, u);
    }
  } finally { await s.stop(); }
});

test('TC-D-04 (A) structured logs: qr_open, SOS line, one JSON object per line; 503 while shutting down', async () => {
  const s = await start();
  try {
    await s.call('GET', '/navigator.html?qr=G_ENTRANCE&lang=kn');
    await s.call('GET', '/navigator.html?qr=XX_NONE');
    const lines = s.logs();
    assert.ok(s.raw.every((l) => l.endsWith('\n') && l.trim().split('\n').length === 1));
    const qr = lines.filter((l) => l.evt === 'qr_open');
    assert.equal(qr.length, 1);
    assert.deepEqual(Object.keys(qr[0]).sort(), ['code', 'evt', 'level', 't']);
    assert.equal(qr[0].code, 'G_ENTRANCE');
    s.app.locals.state.shuttingDown = true;
    const h = await s.call('GET', '/api/health');
    assert.equal(h.status, 503);
    assert.equal(h.json.error.code, 'SHUTTING_DOWN');
  } finally { await s.stop(); }
});

test('TC-D-05 (A) a second building is served with no code changes', async () => {
  const d = JSON.parse(JSON.stringify(dataset));
  // The TEST_ANNEX fixture is defined once, in tests/data.test.js (docs/07 §4), and evaluated here in isolation.
  const src = fs.readFileSync(path.join(__dirname, 'data.test.js'), 'utf8').match(/function testAnnex\(\) \{[\s\S]*?\n\}\n/)[0];
  d.buildings.push(require('node:vm').runInNewContext(src + '\ntestAnnex();'));
  const s = await start({ app: { dataset: d } });
  try {
    const b = await s.call('GET', '/api/buildings');
    assert.deepEqual(b.json.buildings.map((x) => x.building_id).sort(), ['CSE_BLOCK', 'DEMO_ACCESS_BLOCK', 'TEST_ANNEX']);
    const g = await s.call('GET', '/api/graph?building_id=TEST_ANNEX');
    assert.equal(g.json.building.building_id, 'TEST_ANNEX');
    assert.equal(g.json.nodes.length, 11);
    assert.ok(g.json.nodes.every((n) => n.code.startsWith('TA_')));
    const r = await s.call('POST', '/api/route', { from: 'TA_G_ENT', to: 'TA_1F_CR' });
    assert.equal(r.json.status, 'OK');
    assert.equal(r.json.request.building_id, 'TEST_ANNEX');
    assert.equal((await s.call('POST', '/api/evacuate', { from: 'TA_1F_CR' })).json.status, 'SAFE_ROUTE');
    const acc = await s.call('POST', '/api/evacuate', { from: 'TA_1F_CR', profile: 'accessible' });
    assert.deepEqual([acc.json.status, acc.json.shelter.code], ['NO_SAFE_ROUTE', 'TA_1F_REFUGE']);
    assert.equal((await s.call('GET', '/api/nodes/TA_1F_LOBBY?anchor=1')).json.node.building_id, 'TEST_ANNEX');
    assert.equal((await s.call('POST', '/api/route', { building_id: 'CSE_BLOCK', from: 'TA_G_ENT', to: 'TA_1F_CR' })).json.error.code, 'BUILDING_MISMATCH');
  } finally { await s.stop(); }
});

test('TC-A-01 (A) publishing smoke in the Central Staircase reroutes everyone via Staircase A2d', async () => {
  const s = await start();
  try {
    const before = await s.call('POST', '/api/route', { from: 'G_ENTRANCE', to: '2F_CLASSROOM_A245' });
    assert.equal(before.json.route.distance_m, 91);
    const hz = ['E72', 'E73'].map((c) => ({ target_kind: 'EDGE', target_code: c, hazard_type: 'SMOKE', preset_code: 'SMOKE_STAIRS_C', note: 'Drill' }));
    const put = await s.call('PUT', '/api/hazards', { building_id: 'CSE_BLOCK', hazards: hz }, admin);
    assert.equal(put.status, 200);
    assert.ok(put.json.state_version > 0);
    const st = (await s.call('GET', '/api/status?building_id=CSE_BLOCK')).json;
    assert.equal(st.incident.active, true);
    assert.deepEqual(st.blocked_edges, ['E72', 'E73']);
    assert.equal(st.incident.summary_en, 'Smoke — Central Staircase (by the Lift)');
    const after = await s.call('POST', '/api/route', { from: 'G_ENTRANCE', to: '2F_CLASSROOM_A245' });
    assert.equal(after.json.route.distance_m, 106.3);
    assert.equal(after.json.route.floor_changes[0].connector, 'Staircase A2d');
    assert.ok(after.json.warnings.includes('LIVE_INCIDENT_ACTIVE'));
    const state = R.mergeState({ state_version: st.state_version, densities: st.densities, blocked_edges: st.blocked_edges, blocked_nodes: st.blocked_nodes, incident: st.incident }, null);
    const d = R.shouldReroute(graph, { status: 'OK', nodes: before.json.route.nodes, edges: before.json.route.edges }, after.json, { profile: 'standard', avoid_crowds: true }, state);
    assert.deepEqual([d.reroute, d.reason, d.element], [true, 'BLOCKED', 'E73']);
    assert.equal(V.shortName(graph.byCode[graph.edgeByCode.E73.from].name), 'Central Staircase');
    assert.equal(d.current.distance_m, null, 'a blocked path has no cost');
    // The toast's +15 m comes from the remaining length of the blocked path (docs/06 §7.3).
    const oldLength = before.json.route.edges.reduce((sum, c) => sum + graph.edgeByCode[c].distance_m, 0);
    assert.equal(Math.round(after.json.route.distance_m - oldLength), 15);
    const cleared = await s.call('DELETE', '/api/hazards?building_id=CSE_BLOCK', undefined, admin);
    assert.deepEqual(cleared.json.blocked_edges, []);
    assert.equal(cleared.json.incident.active, false);
  } finally { await s.stop(); }
});

test('TC-C-05 (A) live crowd value from the admin applies to everyone', async () => {
  const s = await start();
  try {
    const put = await s.call('PUT', '/api/cctv/CAM-01', { crowd_density: 0.8, source: 'MANUAL' }, admin);
    assert.equal(put.status, 200);
    assert.deepEqual([put.json.feed.feed_code, put.json.feed.crowd_density, put.json.feed.source, put.json.feed.people_count], ['CAM-01', 0.8, 'MANUAL', 26]);
    const st = (await s.call('GET', '/api/status')).json;
    assert.equal(st.densities['CAM-01'], 0.8);
    assert.equal(st.feeds.find((f) => f.feed_code === 'CAM-01').level, 'HEAVY');
    const r = await s.call('POST', '/api/route', { from: 'G_ENTRANCE', to: '2F_CLASSROOM_A245' });
    assert.equal(r.json.route.distance_m, 106.3);
    const cctv = (await s.call('GET', '/api/cctv')).json.feeds.find((f) => f.feed_code === 'CAM-01');
    assert.deepEqual(cctv.covers_edges, ['E01', 'E02', 'E03', 'E04', 'E05', 'E06']);
    const undo = await s.call('PUT', '/api/cctv/CAM-01', { crowd_density: 0, source: 'MANUAL' }, admin);
    assert.equal(undo.json.feed.crowd_density, 0);
    assert.equal((await s.call('POST', '/api/route', { from: 'G_ENTRANCE', to: '2F_CLASSROOM_A245' })).json.route.distance_m, 91);
    const pc = await s.call('PUT', '/api/cctv/CAM-03', { people_count: 15, source: 'CCTV_ANALYTICS' }, admin);
    assert.equal(pc.json.feed.crowd_density, 0.5);
  } finally { await s.stop(); }
});

test('TC-A-02 (A) rescue queue transitions', async () => {
  const s = await start();
  try {
    const a1 = (await s.call('POST', '/api/rescue-alerts', { client_ref: uuid(), node_code: '2F_WAIT_POINT', source: 'REFUGE' })).json.alert.reference;
    const a2 = (await s.call('POST', '/api/rescue-alerts', { client_ref: uuid(), node_code: '2F_CLASSROOM_A241', source: 'MANUAL_SOS', needs: ['INJURY'], people_count: 3, message: 'Update to ' + a1 + ': three of us now' })).json.alert.reference;
    const list = (await s.call('GET', '/api/rescue-alerts?building_id=CSE_BLOCK&status=OPEN,ACKNOWLEDGED&limit=50', undefined, admin)).json.alerts;
    assert.deepEqual(list.slice(0, 2).map((a) => a.reference), [a2, a1]);
    const top = list[0];
    for (const k of ['reference', 'status', 'source', 'node_code', 'node_name', 'floor_code', 'people_count', 'needs', 'message', 'created_at']) { assert.ok(k in top, k); }
    assert.equal((await s.call('PATCH', '/api/rescue-alerts/' + a1, { status: 'ACKNOWLEDGED', note: 'Team 2 dispatched' }, admin)).json.alert.status, 'ACKNOWLEDGED');
    assert.equal((await s.call('PATCH', '/api/rescue-alerts/' + a1, { status: 'RESOLVED' }, admin)).json.alert.status, 'RESOLVED');
    const bad = await s.call('PATCH', '/api/rescue-alerts/' + a1, { status: 'ACKNOWLEDGED' }, admin);
    assert.equal(bad.status, 409);
    assert.equal(bad.json.error.code, 'INVALID_TRANSITION');
    assert.equal((await s.call('PATCH', '/api/rescue-alerts/SOS-000000-ZZZZ', { status: 'RESOLVED' }, admin)).status, 404);
  } finally { await s.stop(); }
});

test('TC-A-03 (A) invalid live writes are rejected with the error envelope; a database failure applies nothing', async () => {
  const s = await start();
  try {
    const bad = [
      ['/api/cctv/CAM-02', { people_count: 3, crowd_density: 0.5, source: 'MANUAL' }, 400],
      ['/api/cctv/CAM-02', { crowd_density: 1.2, source: 'MANUAL' }, 400],
      ['/api/cctv/CAM-99', { crowd_density: 0.2, source: 'MANUAL' }, 404],
      ['/api/cctv/CAM-02', { crowd_density: 0.2, source: 'CAMERA' }, 400]
    ];
    for (const [url, body, status] of bad) {
      const r = await s.call('PUT', url, body, admin);
      assert.equal(r.status, status, JSON.stringify(body));
      assert.ok(r.json.error.code && r.json.error.message && r.json.error.request_id);
    }
    const unknown = await s.call('PUT', '/api/hazards', { building_id: 'CSE_BLOCK', hazards: [{ target_kind: 'EDGE', target_code: 'E99', hazard_type: 'SMOKE' }] }, admin);
    assert.ok([400, 404].includes(unknown.status));
    const many = Array.from({ length: 201 }, () => ({ target_kind: 'EDGE', target_code: 'E43', hazard_type: 'SMOKE' }));
    assert.equal((await s.call('PUT', '/api/hazards', { building_id: 'CSE_BLOCK', hazards: many }, admin)).status, 400);
  } finally { await s.stop(); }
  const base = await db.createStore({ DB_MODE: 'json' }, { dataset, knowledge: db.loadKnowledge() });
  const failing = Object.create(base);
  failing.setHazards = async () => { throw new db.AppError(503, 'DB_UNAVAILABLE', 'The database is unavailable.'); };
  const s2 = await start({ app: { store: failing } });
  try {
    const r = await s2.call('PUT', '/api/hazards', { building_id: 'CSE_BLOCK', hazards: [{ target_kind: 'EDGE', target_code: 'E43', hazard_type: 'SMOKE' }] }, admin);
    assert.equal(r.status, 503);
    assert.equal(r.json.error.code, 'DB_UNAVAILABLE');
    assert.deepEqual((await s2.call('GET', '/api/status')).json.blocked_edges, []);
  } finally { await s2.stop(); }
});

test('TC-S-01 (A) admin authentication, lockout of wrong keys, and the correct key always served', async () => {
  for (const key of ['', 'short-key-20-chars-x']) {
    const s = await start({ key });
    try { assert.equal((await s.call('GET', '/api/admin/verify', undefined, { 'X-Admin-Key': key || 'anything' })).json.error.code, 'ADMIN_DISABLED'); }
    finally { await s.stop(); }
  }
  const s = await start();
  try {
    assert.equal((await s.call('GET', '/api/admin/verify')).status, 401);
    for (let i = 0; i < 9; i++) { assert.equal((await s.call('GET', '/api/admin/verify', undefined, { 'X-Admin-Key': 'wrong-' + i })).status, 401); }
    const locked = await s.call('GET', '/api/admin/verify', undefined, { 'X-Admin-Key': 'wrong-again' });
    assert.equal(locked.status, 429);
    assert.ok(Number(locked.headers.get('retry-after')) > 0);
    assert.equal((await s.call('GET', '/api/admin/verify', undefined, { 'X-Admin-Key': 'wrong-later' })).status, 429);
    const ok = await s.call('GET', '/api/admin/verify', undefined, admin);
    assert.equal(ok.status, 200);
    assert.equal(ok.json.ok, true);
    assert.ok(!s.raw.join('').includes(KEY), 'the admin key never appears in logs');
  } finally { await s.stop(); }
});

test('TC-S-02 (A) invalid bodies on public endpoints', async () => {
  const s = await start();
  try {
    const codes = (n) => Array.from({ length: n }, (_, i) => payload.nodes[i % payload.nodes.length].code);
    const cases = [
      ['/api/route', { from: 'G_ENTRANCE', to: '2F_HOD_A239', to_any: ['2F_WC_GENTS'] }, 400],
      ['/api/route', { from: 'G_ENTRANCE', to_any: codes(21) }, 400],
      ['/api/route', { from: 'G_ENTRANCE', to: '2F_HOD_A239', simulation: { blocked_edges: ['E999'] } }, [400, 404]],
      ['/api/route', { from: 'G_ENTRANCE', to: '2F_HOD_A239', profile: 'fast' }, 400],
      ['/api/route', { from: 'NOPE_X', to: '2F_HOD_A239' }, 404],
      ['/api/route', { from: 'G_ENTRANCE' }, 400],
      ['/api/evacuate', { from: 'G_ENTRANCE', profile: 'wheel' }, 400],
      ['/api/rescue-alerts', { client_ref: uuid(), node_code: '2F_HOD_A239', source: 'MANUAL_SOS', people_count: 0 }, 400],
      ['/api/rescue-alerts', { client_ref: uuid(), node_code: '2F_HOD_A239', source: 'MANUAL_SOS', needs: ['WHEELCHAIR', 'INJURY', 'SMOKE_EXPOSURE', 'MEDICAL', 'OTHER', 'OTHER'] }, 400],
      ['/api/rescue-alerts', { client_ref: uuid(), node_code: '2F_HOD_A239', source: 'MANUAL_SOS', message: 'x'.repeat(281) }, 400],
      ['/api/rescue-alerts', { client_ref: 'not-a-uuid', node_code: '2F_HOD_A239', source: 'MANUAL_SOS' }, 400],
      ['/api/rescue-alerts', { client_ref: uuid(), node_code: '2F_HOD_A239', source: 'PHONE' }, 400]
    ];
    for (const [url, body, status] of cases) {
      const r = await s.call('POST', url, body);
      const want = Array.isArray(status) ? status : [status];
      assert.ok(want.includes(r.status), `${url} ${JSON.stringify(body).slice(0, 80)} → ${r.status}`);
      assert.ok(['VALIDATION_ERROR', 'NODE_NOT_FOUND'].includes(r.json.error.code), r.json.error.code);
    }
    const dup = await s.call('POST', '/api/rescue-alerts', { client_ref: uuid(), node_code: '2F_HOD_A239', source: 'MANUAL_SOS', needs: ['OTHER', 'OTHER'] });
    assert.deepEqual(dup.json.alert.needs, ['OTHER']);
  } finally { await s.stop(); }
});

test('TC-S-03 (A) rate limits: status never limited; route 601 → 429; SOS 20, or 200 during an incident; replays not counted', async () => {
  const s = await start();
  try {
    for (let i = 0; i < 200; i++) { assert.equal((await s.call('GET', '/api/status')).status, 200); }
    let last;
    for (let i = 0; i < 601; i++) { last = await s.call('POST', '/api/route', { from: 'G_ENTRANCE', to: '2F_HOD_A239' }); if (i < 600) { assert.equal(last.status, 200, `request ${i + 1}`); } }
    assert.equal(last.status, 429);
    assert.ok(Number(last.headers.get('retry-after')) > 0);
    const sos = (ref) => s.call('POST', '/api/rescue-alerts', { client_ref: ref || uuid(), node_code: '2F_HOD_A239', source: 'MANUAL_SOS' });
    const refs = [];
    for (let i = 0; i < 20; i++) { const ref = uuid(); refs.push(ref); assert.equal((await sos(ref)).status, 201); }
    assert.equal((await sos(refs[0])).status, 200, 'a replay is answered and not counted');
    const blocked = await sos();
    assert.equal(blocked.status, 429);
    assert.equal(blocked.json.error.message, 'Too many SOS requests from this network. Call 112 now.');
    await s.call('PUT', '/api/hazards', { building_id: 'CSE_BLOCK', hazards: [{ target_kind: 'EDGE', target_code: 'E43', hazard_type: 'SMOKE' }] }, admin);
    let accepted = 20;
    while (accepted < 200) { const r = await sos(); assert.equal(r.status, 201, `alert ${accepted + 1}`); accepted++; }
    assert.equal((await sos()).status, 429);
  } finally { await s.stop(); }
});

test('TC-NF-01 (A) 200 sequential POST /api/route: p95 ≤ 300 ms', async () => {
  const s = await start();
  try {
    const codes = payload.nodes.map((n) => n.code);
    const times = [];
    for (let i = 0; i < 200; i++) {
      const from = codes[i % codes.length]; const to = codes[(i * 7 + 3) % codes.length];
      const t0 = process.hrtime.bigint();
      await s.call('POST', '/api/route', { from, to: from === to ? '2F_HOD_A239' : to });
      times.push(Number(process.hrtime.bigint() - t0) / 1e6);
    }
    times.sort((a, b) => a - b);
    assert.ok(times[189] <= 300, `p95 ${times[189]} ms`);
  } finally { await s.stop(); }
});
