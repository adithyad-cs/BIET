'use strict';
// Routing and evacuation (docs/07 §6.1, §6.2, §6.5, §6.12): TC-R-01…10, TC-E-01…08/11/13, TC-C-02/03/06, TC-NF-01.
const test = require('node:test');
const assert = require('node:assert/strict');
const R = require('../services/router.js');
const db = require('../db.js');

const dataset = db.loadDataset();
const payload = db.buildGraphPayload(db.datasetMeta(dataset), db.rowsFromDataset(dataset, 'CSE_BLOCK'));
const graph = R.createGraph(payload);
const presets = Object.fromEntries(payload.building.hazard_presets.map((p) => [p.code, p]));

function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function state(opts) {
  const o = opts || {};
  const edges = []; const nodes = [];
  (o.presets || []).forEach((c) => { edges.push(...presets[c].edges); nodes.push(...presets[c].nodes); });
  return R.mergeState({ state_version: 0, densities: o.densities || {}, blocked_edges: edges.concat(o.edges || []), blocked_nodes: nodes.concat(o.nodes || []) }, null);
}
const EMPTY = state();
const route = (from, to, profile, st, extra) => R.route(graph, Object.assign({ from, to, profile: profile || 'standard' }, extra || {}), st || EMPTY);
const evac = (from, profile, st) => R.evacuate(graph, { from, profile: profile || 'standard' }, st || EMPTY);
const node = (c) => graph.byCode[c];
const edge = (c) => graph.edgeByCode[c];
const level = (c) => graph.floorByCode[node(c).floor].level_index;

test('TC-R-01 dataset counts after createGraph', () => {
  assert.equal(graph.nodes.length, 42);
  const perFloor = {};
  graph.nodes.forEach((n) => { perFloor[n.floor] = (perFloor[n.floor] || 0) + 1; });
  assert.deepEqual(perFloor, { G: 16, '1F': 13, '2F': 13 });
  assert.equal(graph.edges.length, 48);
  const arcs = Object.keys(graph.adj).reduce((s, k) => s + graph.adj[k].length, 0);
  assert.equal(arcs, 96);
  assert.equal(graph.nodes.filter((n) => n.is_qr_anchor).length, 26);
  assert.deepEqual(graph.nodes.filter((n) => n.is_exit).map((n) => n.code).sort(), ['G_EXIT_E', 'G_EXIT_W', 'G_MAIN_ENT']);
  assert.deepEqual(graph.nodes.filter((n) => n.is_refuge).map((n) => n.code).sort(), ['1F_REFUGE', '2F_REFUGE']);
  assert.equal(graph.feeds.length, 4);
});

test('TC-R-02 accessible route G_MAIN_ENT → 2F_LAB_AI', () => {
  const r = route('G_MAIN_ENT', '2F_LAB_AI', 'accessible');
  assert.equal(r.status, 'OK');
  assert.deepEqual(r.route.nodes, ['G_MAIN_ENT', 'G_RAMP', 'G_LOBBY', 'G_LIFT', '1F_LIFT', '2F_LIFT', '2F_LOBBY', '2F_CORR_1', '2F_LAB_AI']);
  assert.equal(r.route.distance_m, 102.9);
  assert.equal(r.route.eta_s, 129);
  r.route.edges.forEach((c) => assert.ok(edge(c).type !== 'STAIRS' && edge(c).type !== 'STEPS', c));
});

test('TC-R-03 effective weight d × (1 + 1.5ρ) and avoid_crowds: false', () => {
  for (const e of payload.edges.filter((x) => x.cctv)) {
    for (const rho of [0, 0.4, 0.7, 1.0]) {
      const st = state({ densities: { [e.cctv]: rho } });
      const path = { nodes: [e.from, e.to], edges: [e.code] };
      const on = R.pathCost(graph, path, { profile: 'standard', avoid_crowds: true }, st);
      const off = R.pathCost(graph, path, { profile: 'standard', avoid_crowds: false }, st);
      assert.ok(on.valid && off.valid, e.code);
      assert.ok(Math.abs(on.cost - Math.round(e.distance_m * (1 + 1.5 * rho) * 100) / 100) < 1e-9, `${e.code} ρ=${rho}`);
      assert.ok(Math.abs(off.cost - e.distance_m) < 1e-9, `${e.code} avoid_crowds false`);
    }
  }
  const stairA = route('G_MAIN_ENT', '2F_LAB_AI');
  assert.equal(stairA.route.cost, 75.3);
  for (const rho of [0, 0.2, 0.5, 0.8, 1]) {
    const c = R.pathCost(graph, stairA.route, { profile: 'standard', avoid_crowds: true }, state({ densities: { 'CAM-02': rho } }));
    assert.ok(Math.abs(c.cost - (75.3 + 54 * rho)) < 0.011, `ρ=${rho}: ${c.cost}`);
  }
  assert.equal(R.pathCost(graph, stairA.route, { profile: 'standard' }, state({ densities: { 'CAM-02': 0.8 } })).cost, 118.5);
});

test('TC-R-04 standard and accessible distances from the reference table', () => {
  const std = { G_LIFT: 12.6, G_WC: 15.3, G_HOD: 25.5, G_SEMINAR: 25.5, G_LAB_1: 25.5, G_FACULTY: 25.5, '1F_CR_123': 57.3, '1F_LAB_2': 57.3, '2F_LIBRARY': 75.3, '2F_LAB_AI': 75.3, '2F_CR_223': 75.3 };
  for (const [to, d] of Object.entries(std)) { assert.equal(route('G_MAIN_ENT', to).route.distance_m, d, to); }
  assert.equal(route('G_MAIN_ENT', '1F_LAB_2', 'accessible').route.distance_m, 72.9);
  assert.equal(route('G_MAIN_ENT', '2F_LIBRARY', 'accessible').route.distance_m, 102.9);
  assert.equal(route('1F_CORR_1', '1F_WC').route.distance_m, 21.6);
});

test('TC-R-05 route to the HoD office and its first instruction', () => {
  const r = route('G_MAIN_ENT', 'G_HOD');
  assert.deepEqual(r.route.nodes, ['G_MAIN_ENT', 'G_LOBBY', 'G_CORR_2', 'G_HOD']);
  assert.equal(r.route.distance_m, 25.5);
  assert.equal(r.route.instructions[0].text_en, 'Start at Main Entrance. Go up the 3 steps into Ground Floor Central Lobby.');
  assert.equal(r.route.instructions[0].text_kn, 'ಪ್ರಾರಂಭ: ಮುಖ್ಯ ದ್ವಾರ. 3 ಮೆಟ್ಟಿಲು ಹತ್ತಿ — ನೆಲ ಮಹಡಿ ಕೇಂದ್ರ ಲಾಬಿ ಕಡೆಗೆ.');
});

test('TC-R-06 NO_ROUTE reasons (router level)', () => {
  const a = route('G_MAIN_ENT', '2F_LAB_AI', 'accessible', state({ presets: ['LIFT_OUT'] }));
  assert.equal(a.status, 'NO_ROUTE');
  assert.equal(a.reason, 'NO_ACCESSIBLE_PATH');
  assert.deepEqual(a.blocking_factors, [{ kind: 'HAZARD', preset_code: 'LIFT_OUT', edges: ['E47', 'E48'] }]);
  assert.equal(a.message_en, 'No step-free route is available right now (Lift out of service). Please ask staff at the department office or call campus security.');
  const b = route('2F_LAB_AI', 'G_MAIN_ENT', 'standard', state({ presets: ['ALL_2F_FLIGHTS', 'LIFT_OUT'] }));
  assert.equal(b.reason, 'NO_PATH');
  assert.ok(b.blocking_factors.length > 0);
  assert.equal(route('G_MAIN_ENT', 'G_EXIT_W', 'standard', state({ nodes: ['G_EXIT_W'] })).reason, 'DESTINATION_BLOCKED');
  assert.equal(route('G_LAB_1', 'G_HOD', 'standard', state({ nodes: ['G_LAB_1'] })).reason, 'ORIGIN_BLOCKED');
  assert.equal(route('G_MAIN_ENT', 'G_EXIT_E', 'accessible').reason, 'DESTINATION_NOT_ACCESSIBLE');
});

test('TC-R-07 to_any nearest washroom with candidates', () => {
  const r = R.route(graph, { from: 'G_MAIN_ENT', to_any: ['G_WC', '1F_WC', '2F_WC'], profile: 'standard' }, EMPTY);
  assert.equal(r.destination.code, 'G_WC');
  assert.equal(r.route.distance_m, 15.3);
  assert.deepEqual(r.candidates.map((c) => [c.code, c.distance_m, c.reachable]), [['G_WC', 15.3, true], ['1F_WC', 47.1, true], ['2F_WC', 65.1, true]]);
});

test('TC-R-08 (U) the browser module computes byte-identical routes for every pair, profile and reference state', async () => {
  const fs = require('node:fs');
  const vm = require('node:vm');
  const src = fs.readFileSync(require.resolve('../services/router.js'), 'utf8');
  const sandbox = { window: {}, self: undefined };
  sandbox.self = sandbox.window;
  vm.createContext(sandbox);
  vm.runInContext(src, sandbox);
  const B = sandbox.window.WayfindingRouter;
  assert.ok(B && B.version === R.version, 'UMD export on window');
  const bGraph = B.createGraph(JSON.parse(JSON.stringify(payload)));
  const states = [
    {}, { densities: { 'CAM-02': 0.8 } }, { densities: { 'CAM-02': 0.8, 'CAM-03': 0.8 } },
    { presets: ['SMOKE_STAIR_W'] }, { presets: ['LIFT_OUT'] }, { presets: ['ALL_2F_FLIGHTS'] }
  ];
  const codes = graph.nodes.map((n) => n.code);
  let compared = 0;
  for (const st of states) {
    const sN = state(st);
    const sB = B.mergeState(JSON.parse(JSON.stringify({ state_version: 0, densities: st.densities || {}, blocked_edges: sN.blocked_edges, blocked_nodes: sN.blocked_nodes })), null);
    for (const profile of ['standard', 'accessible']) {
      for (const from of codes) {
        for (const to of codes) {
          if (from === to) { continue; }
          const a = R.route(graph, { from, to, profile }, sN);
          const b = B.route(bGraph, { from, to, profile }, sB);
          const pick = (x) => JSON.stringify(x.route ? [x.status, x.route.nodes, x.route.edges, x.route.distance_m, x.route.cost] : [x.status, x.reason]);
          assert.equal(pick(b), pick(a), `${from}→${to} ${profile} ${JSON.stringify(st)}`);
          compared++;
        }
      }
    }
  }
  assert.equal(compared, 42 * 41 * 2 * 6);
});

test('TC-R-09 crowd reroute response equals the docs/04 §4.7 example', () => {
  const r = route('G_MAIN_ENT', '2F_LAB_AI', 'standard', state({ densities: { 'CAM-02': 0.8 } }));
  assert.deepEqual(r.route.nodes, ['G_MAIN_ENT', 'G_LOBBY', 'G_CORR_1', 'G_STAIR_W', '1F_STAIR_W', '2F_STAIR_W', '2F_CORR_1', '2F_LAB_AI']);
  assert.deepEqual(r.route.edges, ['E14', 'E03', 'E02', 'E41', 'E42', 'E29', 'E37']);
  assert.equal(r.route.distance_m, 84.9);
  assert.equal(r.route.cost, 84.9);
  assert.equal(r.route.eta_s, 71);
  assert.deepEqual(r.route.floors, ['G', '2F']);
  assert.deepEqual(r.route.segments.map((s) => [s.floor, s.nodes, s.polyline, s.distance_m]), [
    ['G', ['G_MAIN_ENT', 'G_LOBBY', 'G_CORR_1', 'G_STAIR_W'], [[500, 385], [500, 260], [75, 260]], 33.0],
    ['2F', ['2F_STAIR_W', '2F_CORR_1', '2F_LAB_AI'], [[75, 260], [270, 260], [270, 190]], 15.9]
  ]);
  assert.deepEqual(r.route.floor_changes, [{ via: 'STAIRS', connector: 'West Staircase', connector_kn: 'ಪಶ್ಚಿಮ ಮೆಟ್ಟಿಲು', from_floor: 'G', to_floor: '2F', levels: 2, direction: 'UP', edges: ['E41', 'E42'], from_node: 'G_STAIR_W', to_node: '2F_STAIR_W' }]);
  assert.deepEqual(r.warnings, ['CROWD_DETOUR']);
  assert.deepEqual(r.route.crowd.avoided_feeds, [{ feed_code: 'CAM-02', density: 0.8 }]);
  const expected = [
    ['DEPART', 'G', 'G_MAIN_ENT', 7.5, [500, 385], 'Start at Main Entrance. Go up the 3 steps into Ground Floor Central Lobby.', 'ಪ್ರಾರಂಭ: ಮುಖ್ಯ ದ್ವಾರ. 3 ಮೆಟ್ಟಿಲು ಹತ್ತಿ — ನೆಲ ಮಹಡಿ ಕೇಂದ್ರ ಲಾಬಿ ಕಡೆಗೆ.'],
    ['TURN_LEFT', 'G', 'G_LOBBY', 25.5, [500, 260], 'Turn left and walk 26 m along the corridor toward West Staircase, passing CSE Seminar Hall on your right and Computer Lab 1 on your left.', 'ಎಡಕ್ಕೆ ತಿರುಗಿ, ಕಾರಿಡಾರ್‌ನಲ್ಲಿ ಪಶ್ಚಿಮ ಮೆಟ್ಟಿಲು ಕಡೆಗೆ 26 ಮೀಟರ್ ನಡೆಯಿರಿ. ಸಿಎಸ್‌ಇ ಸೆಮಿನಾರ್ ಹಾಲ್ ನಿಮ್ಮ ಬಲಭಾಗದಲ್ಲಿ ಇರುತ್ತದೆ. ಕಂಪ್ಯೂಟರ್ ಲ್ಯಾಬ್ 1 ನಿಮ್ಮ ಎಡಭಾಗದಲ್ಲಿ ಇರುತ್ತದೆ.'],
    ['STAIRS_UP', 'G', 'G_STAIR_W', 36.0, [75, 260], 'Take West Staircase up 2 floors to Second Floor.', 'ಪಶ್ಚಿಮ ಮೆಟ್ಟಿಲು ಮೂಲಕ 2 ಮಹಡಿ ಮೇಲಕ್ಕೆ ಹತ್ತಿ — ಎರಡನೇ ಮಹಡಿ.'],
    ['CONTINUE', '2F', '2F_STAIR_W', 11.7, [75, 260], 'Leave the stairs and walk 12 m along the corridor toward AI & Machine Learning Lab.', 'ಮೆಟ್ಟಿಲಿನಿಂದ ಹೊರಬಂದು ಕಾರಿಡಾರ್‌ನಲ್ಲಿ ಎಐ ಮತ್ತು ಮಷೀನ್ ಲರ್ನಿಂಗ್ ಲ್ಯಾಬ್ ಕಡೆಗೆ 12 ಮೀಟರ್ ನಡೆಯಿರಿ.'],
    ['ARRIVE', '2F', '2F_LAB_AI', 4.2, [270, 190], 'AI & Machine Learning Lab (201) is on your left.', 'ಎಐ ಮತ್ತು ಮಷೀನ್ ಲರ್ನಿಂಗ್ ಲ್ಯಾಬ್ (201) ನಿಮ್ಮ ಎಡಭಾಗದಲ್ಲಿದೆ.']
  ];
  assert.equal(r.route.instructions.length, 5);
  r.route.instructions.forEach((ins, i) => {
    const e = expected[i];
    assert.deepEqual([ins.index, ins.type, ins.floor, ins.node, ins.distance_m, ins.focus, ins.text_en, ins.text_kn], [i].concat(e), `instruction ${i}`);
  });
});

function checkAccessibleRoute(r) {
  r.route.edges.forEach((c) => assert.ok(edge(c).type !== 'STAIRS' && edge(c).type !== 'STEPS', c));
  r.route.nodes.forEach((c) => assert.ok(node(c).is_accessible, c));
  r.route.nodes.slice(1, -1).forEach((c) => assert.ok(node(c).is_transit, `interior ${c}`));
}

test('TC-R-10 property: accessible routes never use stairs or steps; interior nodes are transit', () => {
  const acc = graph.nodes.filter((n) => n.is_accessible).map((n) => n.code);
  for (const a of acc) {
    for (const b of acc) {
      if (a === b) { continue; }
      const r = route(a, b, 'accessible');
      assert.equal(r.status, 'OK', `${a}→${b}`);
      checkAccessibleRoute(r);
    }
  }
  const rnd = mulberry32(20261212);
  const edgeCodes = graph.edges.map((e) => e.code);
  for (let i = 0; i < 500; i++) {
    const blocked = [];
    const k = 1 + Math.floor(rnd() * 4);
    for (let j = 0; j < k; j++) { blocked.push(edgeCodes[Math.floor(rnd() * edgeCodes.length)]); }
    const densities = {};
    graph.feeds.forEach((f) => { densities[f.feed_code] = Math.round(rnd() * 20) / 20; });
    const st = state({ edges: blocked, densities });
    const a = acc[Math.floor(rnd() * acc.length)]; const b = acc[Math.floor(rnd() * acc.length)];
    if (a === b) { continue; }
    const r = route(a, b, 'accessible', st);
    if (r.status === 'OK') {
      checkAccessibleRoute(r);
      r.route.edges.forEach((c) => assert.ok(!blocked.includes(c), `blocked ${c} used`));
    }
  }
});

test('TC-E-01 standard evacuation from 2F_LAB_AI', () => {
  const r = evac('2F_LAB_AI');
  assert.equal(r.status, 'SAFE_ROUTE');
  assert.equal(r.exit.code, 'G_EXIT_W');
  assert.deepEqual(r.route.nodes, ['2F_LAB_AI', '2F_CORR_1', '2F_STAIR_W', '1F_STAIR_W', 'G_STAIR_W', 'G_EXIT_W']);
  assert.equal(r.route.distance_m, 54.0);
  assert.equal(r.route.instructions[r.route.instructions.length - 1].type, 'EXIT_BUILDING');
  assert.deepEqual(r.advisories.map((a) => a.code), ['NO_LIFTS', 'WALK', 'CLOSE_DOORS', 'STAY_LOW', 'ASSEMBLY']);
});

test('TC-E-02 property: evacuation from every node, both profiles', () => {
  for (const n of graph.nodes) {
    const s = evac(n.code, 'standard');
    assert.equal(s.status, 'SAFE_ROUTE', `standard from ${n.code}`);
    for (const r of [s, evac(n.code, 'accessible')]) {
      if (!r.route) { continue; }
      r.route.edges.forEach((c, i) => {
        const e = edge(c);
        assert.notEqual(e.type, 'LIFT', `${n.code}: lift used`);
        if (e.type === 'STAIRS') { assert.ok(level(r.route.nodes[i + 1]) < level(r.route.nodes[i]), `${n.code}: stairs climb`); }
      });
    }
    if (!n.is_accessible) { continue; }
    const a = evac(n.code, 'accessible');
    if (n.floor === 'G') { assert.equal(a.status, 'SAFE_ROUTE', `accessible from ${n.code}`); }
    else {
      assert.equal(a.status, 'NO_SAFE_ROUTE', `accessible from ${n.code}`);
      assert.equal(a.reason, 'NO_ACCESSIBLE_EXIT');
      assert.equal(a.shelter.mode, 'REFUGE');
      assert.equal(node(a.shelter.code).floor, n.floor);
    }
  }
});

test('TC-E-03 smoke in the West Staircase, then CAM-02 at 100 %', () => {
  const one = evac('2F_LAB_AI', 'standard', state({ presets: ['SMOKE_STAIR_W'] }));
  assert.equal(one.exit.code, 'G_MAIN_ENT');
  assert.equal(one.route.distance_m, 75.3);
  assert.ok(one.route.nodes.includes('G_STAIR_A'));
  const two = evac('2F_LAB_AI', 'standard', state({ presets: ['SMOKE_STAIR_W'], densities: { 'CAM-02': 1.0 } }));
  assert.equal(two.exit.code, 'G_EXIT_E');
  assert.equal(two.route.distance_m, 81.6);
  assert.ok(two.route.nodes.includes('G_STAIR_E'));
});

// Independent check of the decision table (docs/04 §7.2–§7.5) for the standard profile.
function exitReachable(origin, st) {
  const bE = new Set(st.blocked_edges); const bN = new Set(st.blocked_nodes);
  const seen = new Set([origin]); const queue = [origin];
  while (queue.length) {
    const u = queue.shift();
    if (u !== origin && !node(u).is_transit) { continue; }
    for (const arc of graph.adj[u]) {
      const e = arc.edge;
      const v = arc.to;
      if (bE.has(e.code) || bN.has(v) || e.type === 'LIFT') { continue; }
      if (e.type === 'STAIRS' && !(level(v) < level(u))) { continue; }
      if (node(v).is_exit) { return true; }
      if (!seen.has(v)) { seen.add(v); queue.push(v); }
    }
  }
  return false;
}

test('TC-E-04 property: blocked elements are never used; status agrees with the decision table', () => {
  const rnd = mulberry32(20261212);
  const edgeCodes = graph.edges.map((e) => e.code);
  const nodeCodes = graph.nodes.map((n) => n.code);
  for (let i = 0; i < 500; i++) {
    const be = []; const bn = [];
    const k = 1 + Math.floor(rnd() * 6);
    for (let j = 0; j < k; j++) { be.push(edgeCodes[Math.floor(rnd() * edgeCodes.length)]); }
    const m = Math.floor(rnd() * 3);
    for (let j = 0; j < m; j++) { bn.push(nodeCodes[Math.floor(rnd() * nodeCodes.length)]); }
    const st = state({ edges: be, nodes: bn });
    const origin = nodeCodes[Math.floor(rnd() * nodeCodes.length)];
    for (const profile of ['standard', 'accessible']) {
      const r = evac(origin, profile, st);
      if (r.route) {
        r.route.edges.forEach((c) => assert.ok(!be.includes(c), `edge ${c} blocked`));
        r.route.nodes.slice(1).forEach((c) => assert.ok(!bn.includes(c), `node ${c} blocked`));
      }
      if (r.status === 'SAFE_ROUTE') { assert.ok(node(r.exit.code).is_exit && !bn.includes(r.exit.code)); }
      else {
        assert.equal(r.status, 'NO_SAFE_ROUTE');
        if (r.shelter.mode === 'IN_PLACE') { assert.equal(r.route, null); assert.equal(r.shelter.code, origin); }
        else { assert.ok(node(r.shelter.code).is_refuge); assert.ok(level(r.shelter.code) <= level(origin)); }
        if (profile === 'standard') {
          assert.equal(r.reason, 'ALL_EXITS_BLOCKED');
          assert.equal(exitReachable(origin, st), false, `standard from ${origin} should reach an exit`);
        }
      }
      if (profile === 'standard' && r.status === 'SAFE_ROUTE') { assert.ok(exitReachable(origin, st) || node(origin).is_exit); }
    }
  }
});

test('TC-E-05 all 2F flights blocked: refuge R-2', () => {
  const r = evac('2F_LAB_AI', 'standard', state({ presets: ['ALL_2F_FLIGHTS'] }));
  assert.equal(r.status, 'NO_SAFE_ROUTE');
  assert.equal(r.reason, 'ALL_EXITS_BLOCKED');
  assert.equal(r.shelter.mode, 'REFUGE');
  assert.equal(r.shelter.code, '2F_REFUGE');
  assert.deepEqual(r.route.nodes, ['2F_LAB_AI', '2F_CORR_1', '2F_LOBBY', '2F_REFUGE']);
  assert.equal(r.route.distance_m, 22.2);
  assert.equal(r.sos_recommended, true);
});

test('TC-E-06 step-free user in Classroom 123: refuge R-1', () => {
  const r = evac('1F_CR_123', 'accessible');
  assert.equal(r.status, 'NO_SAFE_ROUTE');
  assert.equal(r.reason, 'NO_ACCESSIBLE_EXIT');
  assert.deepEqual(r.shelter, { mode: 'REFUGE', code: '1F_REFUGE', name: 'Refuge Area R-1 (Room 122)', name_kn: 'ಆಶ್ರಯ ಪ್ರದೇಶ R-1 (ಕೊಠಡಿ 122)', floor: '1F' });
  assert.deepEqual(r.route.nodes, ['1F_CR_123', '1F_CORR_2', '1F_LOBBY', '1F_REFUGE']);
  assert.equal(r.route.distance_m, 22.2);
  assert.equal(r.route.eta_s, 28);
  assert.deepEqual(r.sos_prefill, { source: 'NO_SAFE_ROUTE', node_code: '1F_REFUGE', needs: ['WHEELCHAIR'] });
  assert.equal(r.route.instructions[r.route.instructions.length - 1].type, 'ENTER_REFUGE');
  assert.equal(r.protocol.steps_en.length, 5);
});

test('TC-E-07 smoke and fire on 2F west: shelter in place', () => {
  const r = evac('2F_LAB_AI', 'standard', state({ presets: ['SMOKE_STAIR_W', 'FIRE_2F_WEST'] }));
  assert.equal(r.status, 'NO_SAFE_ROUTE');
  assert.equal(r.reason, 'ALL_EXITS_BLOCKED');
  assert.equal(r.shelter.mode, 'IN_PLACE');
  assert.equal(r.shelter.code, '2F_LAB_AI');
  assert.equal(r.route, null);
});

test('TC-E-08 every exit blocked on G: shelter in place, never climbs', () => {
  const r = evac('G_LAB_1', 'standard', state({ nodes: ['G_MAIN_ENT', 'G_EXIT_W', 'G_EXIT_E'] }));
  assert.equal(r.status, 'NO_SAFE_ROUTE');
  assert.equal(r.reason, 'ALL_EXITS_BLOCKED');
  assert.equal(r.shelter.mode, 'IN_PLACE');
  assert.equal(r.shelter.code, 'G_LAB_1');
  assert.equal(r.protocol.mode, 'IN_PLACE');
});

test('TC-E-11 tie at 45.6 m: the accessible exit wins', () => {
  const r = evac('1F_LOBBY', 'standard', state({ densities: { 'CAM-02': 1.0 } }));
  assert.equal(r.exit.code, 'G_EXIT_W');
  assert.deepEqual(r.route.nodes, ['1F_LOBBY', '1F_CORR_1', '1F_STAIR_W', 'G_STAIR_W', 'G_EXIT_W']);
  assert.equal(r.route.distance_m, 45.6);
});

test('TC-E-13 accessible evacuation on the ground floor', () => {
  const a = evac('G_LAB_1', 'accessible');
  assert.equal(a.exit.code, 'G_EXIT_W');
  assert.equal(a.route.distance_m, 18.0);
  const b = evac('G_FACULTY', 'standard');
  assert.equal(b.exit.code, 'G_EXIT_E');
  assert.equal(b.route.distance_m, 18.0);
  const c = evac('G_FACULTY', 'accessible');
  assert.equal(c.exit.code, 'G_MAIN_ENT');
  assert.ok(c.route.nodes.includes('G_RAMP'));
  assert.equal(c.route.distance_m, 32.7);
});

test('TC-C-02 crowd reroutes: West Staircase, then the lift', () => {
  const base = route('G_MAIN_ENT', '2F_LAB_AI');
  assert.equal(base.route.distance_m, 75.3);
  const st1 = state({ densities: { 'CAM-02': 0.8 } });
  const one = route('G_MAIN_ENT', '2F_LAB_AI', 'standard', st1);
  assert.equal(one.route.distance_m, 84.9);
  assert.equal(one.route.floor_changes[0].connector, 'West Staircase');
  const d1 = R.shouldReroute(graph, { status: 'OK', nodes: base.route.nodes, edges: base.route.edges }, one, { profile: 'standard', avoid_crowds: true }, st1);
  assert.deepEqual([d1.reroute, d1.reason, d1.feed], [true, 'CROWD', 'CAM-02']);
  assert.equal(Math.round(one.route.distance_m - d1.current.distance_m), 10);
  const st2 = state({ densities: { 'CAM-02': 0.8, 'CAM-03': 0.8 } });
  const two = route('G_MAIN_ENT', '2F_LAB_AI', 'standard', st2);
  assert.equal(two.route.distance_m, 95.7);
  assert.equal(two.route.floor_changes[0].via, 'LIFT');
  const d2 = R.shouldReroute(graph, { status: 'OK', nodes: one.route.nodes, edges: one.route.edges }, two, { profile: 'standard', avoid_crowds: true }, st2);
  assert.deepEqual([d2.reroute, d2.reason, d2.feed], [true, 'CROWD', 'CAM-03']);
  assert.equal(Math.round(two.route.distance_m - d2.current.distance_m), 11);
  assert.equal(payload.cctv_feeds.find((f) => f.feed_code === 'CAM-03').name, 'G — West Corridor');
});

test('TC-C-03 reroute hysteresis table (docs/06 §7.3)', () => {
  const stairA = route('G_MAIN_ENT', '2F_LAB_AI');
  const west = route('G_MAIN_ENT', '2F_LAB_AI', 'standard', state({ densities: { 'CAM-02': 0.8 } }));
  const req = { profile: 'standard', avoid_crowds: true };
  const table = [
    [0, false, [true, 'FASTER']], [10, false, [true, 'FASTER']], [15, false, [false, null]], [20, false, [false, null]],
    [25, [true, 'CROWD'], [false, null]], [80, [true, 'CROWD'], [false, null]]
  ];
  for (const [pctv, fromA, fromWest] of table) {
    const st = state({ densities: { 'CAM-02': pctv / 100 } });
    const next = route('G_MAIN_ENT', '2F_LAB_AI', 'standard', st);
    const a = R.shouldReroute(graph, { status: 'OK', nodes: stairA.route.nodes, edges: stairA.route.edges }, next, req, st);
    const w = R.shouldReroute(graph, { status: 'OK', nodes: west.route.nodes, edges: west.route.edges }, next, req, st);
    assert.deepEqual([a.reroute, a.reason], fromA === false ? [false, null] : fromA, `Stair A at ${pctv}%`);
    assert.deepEqual([w.reroute, w.reason], fromWest, `West at ${pctv}%`);
  }
  const back = R.shouldReroute(graph, { status: 'OK', nodes: west.route.nodes, edges: west.route.edges }, stairA, req, EMPTY);
  assert.equal(Math.round(stairA.route.distance_m - back.current.distance_m), -10);
});

test('TC-C-06 no alternative: warn only', () => {
  const r = route('1F_CR_101', '1F_CR_123', 'standard', state({ densities: { 'CAM-04': 0.8 } }));
  assert.equal(r.route.distance_m, 36.0);
  assert.equal(r.route.cost, 69.12);
  assert.ok(r.warnings.includes('CROWD_HEAVY_ON_ROUTE'));
  assert.ok(!r.warnings.includes('CROWD_DETOUR'));
  assert.equal(route('1F_CR_101', '1F_CR_123', 'standard', state({ densities: { 'CAM-04': 1.0 } })).route.cost, 77.4);
});

test('TC-NF-01 (U) 10,000 seeded route requests: p95 ≤ 20 ms', () => {
  const rnd = mulberry32(20261212);
  const codes = graph.nodes.map((n) => n.code);
  const times = [];
  for (let i = 0; i < 10000; i++) {
    const from = codes[Math.floor(rnd() * codes.length)];
    let to = codes[Math.floor(rnd() * codes.length)];
    if (to === from) { to = codes[(codes.indexOf(from) + 1) % codes.length]; }
    const st = state({ densities: { 'CAM-02': Math.round(rnd() * 10) / 10 } });
    const t0 = process.hrtime.bigint();
    R.route(graph, { from, to, profile: rnd() < 0.5 ? 'standard' : 'accessible' }, st);
    times.push(Number(process.hrtime.bigint() - t0) / 1e6);
  }
  times.sort((a, b) => a - b);
  assert.ok(times[Math.floor(times.length * 0.95)] <= 20, `p95 ${times[Math.floor(times.length * 0.95)]} ms`);
});
