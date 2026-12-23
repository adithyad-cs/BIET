'use strict';
// Routing and evacuation (docs/07 §6.1, §6.2, §6.5, §6.12): TC-R-01…10, TC-E-01…08/11/13, TC-C-02/03/06, TC-NF-01 (dataset 3.0.0).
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
  assert.equal(graph.nodes.length, 83);
  const perFloor = {};
  graph.nodes.forEach((n) => { perFloor[n.floor] = (perFloor[n.floor] || 0) + 1; });
  assert.deepEqual(perFloor, { G: 7, '1F': 6, '2F': 70 });
  assert.equal(graph.edges.length, 86);
  const arcs = Object.keys(graph.adj).reduce((s, k) => s + graph.adj[k].length, 0);
  assert.equal(arcs, 172);
  const anchors = {};
  graph.nodes.filter((n) => n.is_qr_anchor).forEach((n) => { anchors[n.floor] = (anchors[n.floor] || 0) + 1; });
  assert.deepEqual(anchors, { G: 1, '2F': 4 });
  assert.deepEqual(graph.nodes.filter((n) => n.is_qr_anchor).map((n) => n.code).sort(),
    ['2F_CORR_AD1_LIFT', '2F_CORR_AD1_PASS', '2F_CORR_AD5_E', '2F_CORR_E_STAIR', 'G_ENTRANCE']);
  assert.equal(graph.nodes.filter((n) => n.type === 'RAMP').length + graph.edges.filter((e) => e.type === 'RAMP').length, 0, 'no ramp on the real building');
  assert.deepEqual(graph.nodes.filter((n) => n.is_exit).map((n) => n.code).sort(),
    ['G_ENTRANCE', 'G_EXIT_STAIRS_A2D', 'G_EXIT_STAIRS_C', 'G_EXIT_STAIRS_E', 'G_EXIT_STAIRS_LIB', 'G_EXIT_STAIRS_N']);
  assert.deepEqual(graph.nodes.filter((n) => n.is_refuge).map((n) => n.code), ['2F_WAIT_POINT']);
  assert.equal(graph.feeds.length, 4);
  assert.equal(payload.building.hazard_presets.length, 11);
  const placeholder = Object.fromEntries(payload.floors.map((f) => [f.floor_code, f.plan.is_placeholder === true]));
  assert.deepEqual(placeholder, { G: true, '1F': true, '2F': false });
});

test('TC-R-02 accessible route G_ENTRANCE → 2F_CLASSROOM_A245', () => {
  const r = route('G_ENTRANCE', '2F_CLASSROOM_A245', 'accessible');
  assert.equal(r.status, 'OK');
  assert.deepEqual(r.route.nodes, ['G_ENTRANCE', 'G_LIFT', '1F_LIFT', '2F_LIFT', '2F_CORR_AD1_LIFT', '2F_CORR_AD2_A247', '2F_CORR_AD3_JN',
    '2F_CORR_AD2_A240', '2F_CORR_AD2_A246', '2F_CORR_AD4_JN', '2F_CORR_AD4_A241', '2F_CORR_AD5_E', '2F_CLASSROOM_A245']);
  assert.equal(r.route.distance_m, 111);
  assert.equal(r.route.eta_s, 139);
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
  const central = route('G_ENTRANCE', '2F_CLASSROOM_A245');
  assert.equal(central.route.cost, 91);
  for (const rho of [0, 0.2, 0.5, 0.8, 1]) {
    const c = R.pathCost(graph, central.route, { profile: 'standard', avoid_crowds: true }, state({ densities: { 'CAM-01': rho } }));
    assert.ok(Math.abs(c.cost - (91 + 29.4 * rho)) < 0.011, `ρ=${rho}: ${c.cost}`);
  }
  assert.equal(R.pathCost(graph, central.route, { profile: 'standard' }, state({ densities: { 'CAM-01': 0.8 } })).cost, 114.52);
});

test('TC-R-04 standard and accessible distances from the reference table', () => {
  const std = {
    G_LIFT: 5, '2F_LIFT': 57.6, '2F_HOD_A239': 63.9, '2F_STAFF_A240': 69.1, '2F_WC_GENTS': 73.2, '2F_CLASSROOM_A241': 81.1, '2F_CLASSROOM_A245': 91,
    '2F_CLASSROOM_A247_A248': 59.9, '2F_ARYABHATA_HALL': 81.3, '2F_DRAWING_HALL': 90.8, '2F_CENTRAL_LIBRARY': 103.1, '2F_IGNOU': 73.6
  };
  for (const [to, d] of Object.entries(std)) { assert.equal(route('G_ENTRANCE', to).route.distance_m, d, to); }
  const acc = { G_LIFT: 5, '2F_LIFT': 65, '2F_HOD_A239': 83.9, '2F_STAFF_A240': 89.1, '2F_WC_GENTS': 93.2, '2F_CLASSROOM_A241': 101.1, '2F_CLASSROOM_A245': 111, '2F_CLASSROOM_A247_A248': 79.9 };
  for (const [to, d] of Object.entries(acc)) { assert.equal(route('G_ENTRANCE', to, 'accessible').route.distance_m, d, `${to} accessible`); }
  for (const to of ['2F_ARYABHATA_HALL', '2F_DRAWING_HALL', '2F_CENTRAL_LIBRARY', '2F_IGNOU']) {
    const r = route('G_ENTRANCE', to, 'accessible');
    assert.deepEqual([r.status, r.reason], ['NO_ROUTE', 'DESTINATION_NOT_ACCESSIBLE'], to);
  }
});

test('TC-R-05 route to H.O.D A239 and its instruction sequence', () => {
  const r = route('G_ENTRANCE', '2F_HOD_A239');
  assert.deepEqual(r.route.nodes, ['G_ENTRANCE', 'G_EXIT_STAIRS_C', '1F_STAIRS_C', '2F_STAIRS_C', '2F_CORR_AD1_STAIR', '2F_CORR_AD1_C2', '2F_CORR_AD1_C1',
    '2F_CORR_AD1_LIFT', '2F_CORR_AD2_A247', '2F_CORR_AD3_JN', '2F_CORR_AD3', '2F_HOD_A239']);
  assert.equal(r.route.distance_m, 63.9);
  assert.deepEqual(r.route.instructions.map((i) => i.type), ['DEPART', 'STAIRS_UP', 'CONTINUE', 'TURN_RIGHT', 'TURN_RIGHT', 'ARRIVE']);
});

test('TC-R-06 NO_ROUTE reasons (router level)', () => {
  const a = route('G_ENTRANCE', '2F_CLASSROOM_A245', 'accessible', state({ presets: ['LIFT_OUT'] }));
  assert.equal(a.status, 'NO_ROUTE');
  assert.equal(a.reason, 'NO_ACCESSIBLE_PATH');
  assert.deepEqual(a.blocking_factors, [{ kind: 'HAZARD', preset_code: 'LIFT_OUT', edges: ['E78', 'E79'] }]);
  assert.equal(a.message_en, 'No step-free route is available right now (Lift out of service). Please ask staff at the department office or call campus security.');
  assert.equal(a.message_kn, 'ಈಗ ಮೆಟ್ಟಿಲು ಇಲ್ಲದ ದಾರಿ ಲಭ್ಯವಿಲ್ಲ (ಲಿಫ್ಟ್ ಸೇವೆಯಲ್ಲಿಲ್ಲ). ದಯವಿಟ್ಟು ವಿಭಾಗದ ಕಚೇರಿಯಲ್ಲಿ ಸಿಬ್ಬಂದಿಯನ್ನು ವಿಚಾರಿಸಿ ಅಥವಾ ಕ್ಯಾಂಪಸ್ ಭದ್ರತೆಗೆ ಕರೆ ಮಾಡಿ.');
  const b = route('2F_CLASSROOM_A245', 'G_ENTRANCE', 'standard', state({ presets: ['DRILL_ALL_2F_STAIRS', 'LIFT_OUT'] }));
  assert.equal(b.reason, 'NO_PATH');
  assert.ok(b.blocking_factors.length > 0);
  assert.equal(route('G_ENTRANCE', 'G_EXIT_STAIRS_A2D', 'standard', state({ nodes: ['G_EXIT_STAIRS_A2D'] })).reason, 'DESTINATION_BLOCKED');
  assert.equal(route('2F_CLASSROOM_A241', '2F_HOD_A239', 'standard', state({ nodes: ['2F_CLASSROOM_A241'] })).reason, 'ORIGIN_BLOCKED');
  assert.equal(route('G_ENTRANCE', '2F_ARYABHATA_HALL', 'accessible').reason, 'DESTINATION_NOT_ACCESSIBLE');
  for (const r of [a, b]) { assert.ok(r.message_en && r.message_kn, r.reason); }
});

test('TC-R-07 to_any nearest toilet with candidates', () => {
  const toilets = graph.nodes.filter((n) => n.type === 'AMENITY').map((n) => n.code);
  assert.equal(toilets.length, 6);
  const r = R.route(graph, { from: 'G_ENTRANCE', to_any: toilets, profile: 'standard' }, EMPTY);
  assert.equal(r.destination.code, '2F_WC_GENTS');
  assert.equal(r.route.distance_m, 73.2);
  assert.deepEqual(r.candidates.map((c) => [c.code, c.distance_m, c.reachable]), [
    ['2F_WC_GENTS', 73.2, true], ['2F_WC_LADIES', 76.5, true], ['2F_WC_N_GENTS', 77.2, true],
    ['2F_WC_N_LADIES', 80.5, true], ['2F_WC_E_GENTS', 89.9, true], ['2F_WC_E_LADIES', 96.3, true]
  ]);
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
    {}, { densities: { 'CAM-01': 0.8 } }, { densities: { 'CAM-01': 0.8, 'CAM-04': 0.8 } },
    { presets: ['SMOKE_STAIRS_C'] }, { presets: ['LIFT_OUT'] }, { presets: ['DRILL_ALL_2F_STAIRS'] }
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
  assert.equal(compared, 83 * 82 * 2 * 6);
});

test('TC-R-09 crowd reroute response equals the docs/04 §4.7 example', () => {
  const r = route('G_ENTRANCE', '2F_CLASSROOM_A245', 'standard', state({ densities: { 'CAM-01': 0.8 } }));
  assert.deepEqual(r.route.nodes, ['G_ENTRANCE', 'G_EXIT_STAIRS_A2D', '1F_STAIRS_A2D', '2F_STAIRS_A2D', '2F_CORR_AD5_W', '2F_CORR_AD5_E', '2F_CLASSROOM_A245']);
  assert.deepEqual(r.route.edges, ['E85', 'E75', 'E74', 'E35', 'E25', 'E60']);
  assert.equal(r.route.distance_m, 106.3);
  assert.equal(r.route.cost, 106.3);
  assert.equal(r.route.eta_s, 89);
  assert.deepEqual(r.route.floors, ['G', '2F']);
  assert.deepEqual(r.route.segments.map((s) => [s.floor, s.nodes, s.polyline, s.distance_m]), [
    ['G', ['G_ENTRANCE', 'G_EXIT_STAIRS_A2D'], [[452.1, 432.3], [108.8, 608.3]], 51.9],
    ['2F', ['2F_STAIRS_A2D', '2F_CORR_AD5_W', '2F_CORR_AD5_E', '2F_CLASSROOM_A245'], [[108.8, 608.3], [239.2, 608.3], [239.2, 662.3]], 18.4]
  ]);
  assert.deepEqual(r.route.floor_changes, [{ via: 'STAIRS', connector: 'Staircase A2d', connector_kn: 'ಮೆಟ್ಟಿಲು A2d', from_floor: 'G', to_floor: '2F', levels: 2, direction: 'UP', edges: ['E75', 'E74'], from_node: 'G_EXIT_STAIRS_A2D', to_node: '2F_STAIRS_A2D' }]);
  assert.deepEqual(r.warnings, ['CROWD_DETOUR']);
  assert.deepEqual(r.route.crowd.feeds_on_route, [{ feed_code: 'CAM-04', density: 0 }]);
  assert.deepEqual(r.route.crowd.avoided_feeds, [{ feed_code: 'CAM-01', density: 0.8 }]);
  const expected = [
    ['DEPART', 'G', 'G_ENTRANCE', 51.9, [452.1, 432.3], 'Start at Ground Entrance – Lift Lobby. Go outside and walk about 52 m to Staircase A2d.', 'ಪ್ರಾರಂಭ: ನೆಲ ಮಹಡಿ ಪ್ರವೇಶ – ಲಿಫ್ಟ್ ಲಾಬಿ. ಹೊರಗೆ ಹೋಗಿ, ಸುಮಾರು 52 ಮೀಟರ್ ನಡೆದು ಮೆಟ್ಟಿಲು A2d ತಲುಪಿ.'],
    ['STAIRS_UP', 'G', 'G_EXIT_STAIRS_A2D', 36, [108.8, 608.3], 'Take Staircase A2d up 2 floors to Second Floor.', 'ಮೆಟ್ಟಿಲು A2d ಮೂಲಕ 2 ಮಹಡಿ ಮೇಲಕ್ಕೆ ಹತ್ತಿ — ಎರಡನೇ ಮಹಡಿ.'],
    ['CONTINUE', '2F', '2F_STAIRS_A2D', 13, [108.8, 608.3], 'Leave the stairs and walk 13 m along the corridor toward Class Room A245.', 'ಮೆಟ್ಟಿಲಿನಿಂದ ಹೊರಬಂದು ಕಾರಿಡಾರ್‌ನಲ್ಲಿ ತರಗತಿ ಕೊಠಡಿ A245 ಕಡೆಗೆ 13 ಮೀಟರ್ ನಡೆಯಿರಿ.'],
    ['ARRIVE', '2F', '2F_CLASSROOM_A245', 5.4, [239.2, 662.3], 'Class Room A245 is on your right.', 'ತರಗತಿ ಕೊಠಡಿ A245 ನಿಮ್ಮ ಬಲಭಾಗದಲ್ಲಿದೆ.']
  ];
  assert.equal(r.route.instructions.length, 4);
  r.route.instructions.forEach((ins, i) => {
    const e = expected[i];
    assert.deepEqual([ins.index, ins.type, ins.floor, ins.node, ins.distance_m, ins.focus, ins.text_en, ins.text_kn], [i].concat(e), `instruction ${i}`);
  });
  assert.equal(edge('E85').type, 'OUTDOOR');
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
  const rnd = mulberry32(20261222);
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

test('TC-E-01 standard evacuation from 2F_CLASSROOM_A247_A248', () => {
  const r = evac('2F_CLASSROOM_A247_A248');
  assert.equal(r.status, 'SAFE_ROUTE');
  assert.equal(r.exit.code, 'G_EXIT_STAIRS_C');
  assert.deepEqual(r.route.nodes, ['2F_CLASSROOM_A247_A248', '2F_CORR_AD2_A247', '2F_CORR_AD1_LIFT', '2F_CORR_AD1_C1', '2F_CORR_AD1_C2', '2F_CORR_AD1_STAIR', '2F_STAIRS_C', '1F_STAIRS_C', 'G_EXIT_STAIRS_C']);
  assert.deepEqual(r.route.edges, ['E45', 'E06', 'E07', 'E08', 'E09', 'E33', 'E72', 'E73']);
  assert.equal(r.route.distance_m, 54.5);
  assert.equal(r.route.eta_s, 45);
  assert.equal(r.route.instructions[r.route.instructions.length - 1].type, 'EXIT_BUILDING');
  assert.deepEqual(r.advisories.map((a) => a.code), ['NO_LIFTS', 'WALK', 'CLOSE_DOORS', 'STAY_LOW', 'ASSEMBLY']);
});

test('TC-E-02 property: evacuation from every node, both profiles', () => {
  let longest = null;
  const accessibleOutcome = { SAFE: [], REFUGE: [], IN_PLACE: [] };
  for (const n of graph.nodes) {
    const s = evac(n.code, 'standard');
    assert.equal(s.status, 'SAFE_ROUTE', `standard from ${n.code}`);
    if (!longest || s.route.distance_m > longest.d) { longest = { code: n.code, exit: s.exit.code, d: s.route.distance_m }; }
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
    if (a.status === 'SAFE_ROUTE') { accessibleOutcome.SAFE.push(n.code); continue; }
    assert.equal(a.reason, 'NO_ACCESSIBLE_EXIT', n.code);
    accessibleOutcome[a.shelter.mode].push(n.code);
    if (a.shelter.mode === 'REFUGE') { assert.equal(a.shelter.code, '2F_WAIT_POINT'); }
  }
  assert.deepEqual(longest, { code: '2F_ARYABHATA_HALL', exit: 'G_EXIT_STAIRS_C', d: 75.9 });
  assert.deepEqual(accessibleOutcome.SAFE.sort(), ['G_ENTRANCE', 'G_LIFT']);
  assert.deepEqual(accessibleOutcome.IN_PLACE, ['1F_LIFT']);
  assert.equal(accessibleOutcome.REFUGE.length, 47);
  accessibleOutcome.REFUGE.forEach((c) => assert.equal(node(c).floor, '2F', c));
});

test('TC-E-03 smoke in the Central Staircase, then also in Staircase A2d', () => {
  const one = evac('2F_CLASSROOM_A247_A248', 'standard', state({ presets: ['SMOKE_STAIRS_C'] }));
  assert.equal(one.status, 'SAFE_ROUTE');
  assert.equal(one.exit.code, 'G_EXIT_STAIRS_A2D');
  assert.equal(one.route.distance_m, 82.1);
  assert.ok(one.route.nodes.includes('2F_CORR_AD4_JN') && one.route.nodes.includes('2F_CORR_AD5_W') && one.route.nodes.includes('2F_STAIRS_A2D'));
  const two = evac('2F_CLASSROOM_A247_A248', 'standard', state({ presets: ['SMOKE_STAIRS_C', 'SMOKE_STAIRS_A2D'] }));
  assert.equal(two.exit.code, 'G_EXIT_STAIRS_E');
  assert.equal(two.route.distance_m, 92.1);
  assert.ok(two.route.edges.includes('E16'), 'over the east steps');
  assert.ok(two.route.nodes.includes('2F_STAIRS_E'));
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
  const rnd = mulberry32(20261222);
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

test('TC-E-05 all 2F stairs blocked: the Designated Wait Point', () => {
  const r = evac('2F_CLASSROOM_A247_A248', 'standard', state({ presets: ['DRILL_ALL_2F_STAIRS'] }));
  assert.equal(r.status, 'NO_SAFE_ROUTE');
  assert.equal(r.reason, 'ALL_EXITS_BLOCKED');
  assert.equal(r.shelter.mode, 'REFUGE');
  assert.equal(r.shelter.code, '2F_WAIT_POINT');
  assert.equal(r.shelter.name, 'Designated Wait Point – Corr-Ad1 (pending Gate A4 sign-off)');
  assert.deepEqual(r.route.nodes, ['2F_CLASSROOM_A247_A248', '2F_CORR_AD2_A247', '2F_CORR_AD1_LIFT', '2F_CORR_AD1_C1', '2F_CORR_AD1_C2', '2F_CORR_AD1_STAIR', '2F_CORR_AD1_WAIT', '2F_WAIT_POINT']);
  assert.equal(r.route.distance_m, 18.6);
  assert.equal(r.sos_recommended, true);
});

test('TC-E-06 step-free user in Class Room A245: the Designated Wait Point', () => {
  const r = evac('2F_CLASSROOM_A245', 'accessible');
  assert.equal(r.status, 'NO_SAFE_ROUTE');
  assert.equal(r.reason, 'NO_ACCESSIBLE_EXIT');
  assert.deepEqual(r.shelter, { mode: 'REFUGE', code: '2F_WAIT_POINT', name: 'Designated Wait Point – Corr-Ad1 (pending Gate A4 sign-off)', name_kn: 'ನಿಗದಿತ ಕಾಯುವ ಸ್ಥಳ – Corr-Ad1 (ಗೇಟ್ A4 ಅನುಮೋದನೆ ಬಾಕಿ)', floor: '2F' });
  assert.deepEqual(r.route.nodes, ['2F_CLASSROOM_A245', '2F_CORR_AD5_E', '2F_CORR_AD4_A241', '2F_CORR_AD4_JN', '2F_CORR_AD2_A246', '2F_CORR_AD2_A240', '2F_CORR_AD3_JN',
    '2F_CORR_AD2_A247', '2F_CORR_AD1_LIFT', '2F_CORR_AD1_C1', '2F_CORR_AD1_C2', '2F_CORR_AD1_STAIR', '2F_CORR_AD1_WAIT', '2F_WAIT_POINT']);
  assert.equal(r.route.distance_m, 49.7);
  assert.deepEqual(r.sos_prefill, { source: 'NO_SAFE_ROUTE', node_code: '2F_WAIT_POINT', needs: ['WHEELCHAIR'] });
  assert.equal(r.route.instructions[r.route.instructions.length - 1].type, 'ENTER_REFUGE');
  assert.equal(r.protocol.mode, 'REFUGE');
  assert.equal(r.protocol.steps_en.length, 5);
});

test('TC-E-07 smoke in Staircase A2d and fire in Corr-Ad5: shelter in place', () => {
  const r = evac('2F_STORE_A242', 'standard', state({ presets: ['SMOKE_STAIRS_A2D', 'FIRE_CORR_AD5'] }));
  assert.equal(r.status, 'NO_SAFE_ROUTE');
  assert.equal(r.reason, 'ALL_EXITS_BLOCKED');
  assert.equal(r.shelter.mode, 'IN_PLACE');
  assert.equal(r.shelter.code, '2F_STORE_A242');
  assert.equal(r.route, null);
});

test('TC-E-08 every ground exit blocked: shelter in place at the lift, never climbs', () => {
  const exits = graph.nodes.filter((n) => n.is_exit).map((n) => n.code);
  const r = evac('G_LIFT', 'standard', state({ nodes: exits }));
  assert.equal(r.status, 'NO_SAFE_ROUTE');
  assert.equal(r.reason, 'ALL_EXITS_BLOCKED');
  assert.equal(r.shelter.mode, 'IN_PLACE');
  assert.equal(r.shelter.code, 'G_LIFT');
  assert.equal(r.route, null);
  assert.equal(r.protocol.mode, 'IN_PLACE');
});

test('TC-E-11 the placeholder first floor leaves by the assumed core link E80', () => {
  const r = evac('1F_LIFT', 'standard');
  assert.equal(r.status, 'SAFE_ROUTE');
  assert.equal(r.exit.code, 'G_EXIT_STAIRS_C');
  assert.deepEqual(r.route.nodes, ['1F_LIFT', '1F_STAIRS_C', 'G_EXIT_STAIRS_C']);
  assert.equal(r.route.edges[0], 'E80');
  assert.equal(r.route.distance_m, 27.5);
});

test('TC-E-13 accessible evacuation on the placeholder ground level and behind steps', () => {
  const a = evac('G_ENTRANCE', 'accessible');
  assert.equal(a.status, 'SAFE_ROUTE');
  assert.equal(a.exit.code, 'G_ENTRANCE');
  assert.equal(a.route.distance_m, 0);
  const b = evac('G_LIFT', 'accessible');
  assert.equal(b.exit.code, 'G_ENTRANCE');
  assert.equal(b.route.distance_m, 5);
  const c = evac('2F_ARYABHATA_HALL', 'accessible');
  assert.deepEqual([c.status, c.reason, c.shelter.mode], ['NO_SAFE_ROUTE', 'NO_ACCESSIBLE_EXIT', 'IN_PLACE']);
  const d = evac('2F_DRAWING_HALL', 'standard');
  assert.equal(d.exit.code, 'G_EXIT_STAIRS_E');
  assert.equal(d.route.distance_m, 47.8);
});

test('TC-C-02 crowd reroute: outside to Staircase A2d', () => {
  const base = route('G_ENTRANCE', '2F_CLASSROOM_A245');
  assert.equal(base.route.distance_m, 91);
  assert.equal(base.route.floor_changes[0].connector, 'Central Staircase');
  const st = state({ densities: { 'CAM-01': 0.8 } });
  const one = route('G_ENTRANCE', '2F_CLASSROOM_A245', 'standard', st);
  assert.equal(one.route.distance_m, 106.3);
  assert.equal(one.route.floor_changes[0].connector, 'Staircase A2d');
  assert.deepEqual(one.warnings, ['CROWD_DETOUR']);
  const d = R.shouldReroute(graph, { status: 'OK', nodes: base.route.nodes, edges: base.route.edges }, one, { profile: 'standard', avoid_crowds: true }, st);
  assert.deepEqual([d.reroute, d.reason, d.feed], [true, 'CROWD', 'CAM-01']);
  assert.equal(Math.round(one.route.distance_m - d.current.distance_m), 15);
  assert.equal(payload.cctv_feeds.find((f) => f.feed_code === 'CAM-01').name, '2F — 10\'0" Wide Corridor Corr-Ad2');
});

test('TC-C-03 reroute hysteresis table (docs/06 §7.3)', () => {
  const central = route('G_ENTRANCE', '2F_CLASSROOM_A245');
  const a2d = route('G_ENTRANCE', '2F_CLASSROOM_A245', 'standard', state({ densities: { 'CAM-01': 0.8 } }));
  const req = { profile: 'standard', avoid_crowds: true };
  // [CAM-01 %, decision on the Central Staircase, decision on Staircase A2d]
  const table = [
    [0, [false, null], [true, 'FASTER']], [40, [false, null], [true, 'FASTER']], [45, [false, null], [false, null]],
    [60, [false, null], [false, null]], [65, [true, 'CROWD'], [false, null]], [80, [true, 'CROWD'], [false, null]]
  ];
  for (const [pct, fromCentral, fromA2d] of table) {
    const st = state({ densities: { 'CAM-01': pct / 100 } });
    const next = route('G_ENTRANCE', '2F_CLASSROOM_A245', 'standard', st);
    const c = R.shouldReroute(graph, { status: 'OK', nodes: central.route.nodes, edges: central.route.edges }, next, req, st);
    const w = R.shouldReroute(graph, { status: 'OK', nodes: a2d.route.nodes, edges: a2d.route.edges }, next, req, st);
    assert.deepEqual([c.reroute, c.reason], fromCentral, `Central at ${pct}%`);
    assert.deepEqual([w.reroute, w.reason], fromA2d, `A2d at ${pct}%`);
  }
  const back = R.shouldReroute(graph, { status: 'OK', nodes: a2d.route.nodes, edges: a2d.route.edges }, central, req, EMPTY);
  assert.equal(Math.round(central.route.distance_m - back.current.distance_m), -15);
});

test('TC-C-06 no alternative: warn only', () => {
  const r = route('2F_DRAWING_HALL', '2F_CLASSROOM_A244', 'standard', state({ densities: { 'CAM-01': 0.8 } }));
  const plain = route('2F_DRAWING_HALL', '2F_CLASSROOM_A244');
  assert.deepEqual(r.route.nodes, plain.route.nodes);
  assert.equal(r.route.distance_m, 108.2);
  assert.equal(r.route.cost, 131.72);
  assert.ok(r.warnings.includes('CROWD_HEAVY_ON_ROUTE'));
  assert.ok(!r.warnings.includes('CROWD_DETOUR'));
});

test('TC-NF-01 (U) 10,000 seeded route requests: p95 ≤ 20 ms', () => {
  const rnd = mulberry32(20261212);
  const codes = graph.nodes.map((n) => n.code);
  const times = [];
  for (let i = 0; i < 10000; i++) {
    const from = codes[Math.floor(rnd() * codes.length)];
    let to = codes[Math.floor(rnd() * codes.length)];
    if (to === from) { to = codes[(codes.indexOf(from) + 1) % codes.length]; }
    const st = state({ densities: { 'CAM-01': Math.round(rnd() * 10) / 10 } });
    const t0 = process.hrtime.bigint();
    R.route(graph, { from, to, profile: rnd() < 0.5 ? 'standard' : 'accessible' }, st);
    times.push(Number(process.hrtime.bigint() - t0) / 1e6);
  }
  times.sort((a, b) => a - b);
  assert.ok(times[Math.floor(times.length * 0.95)] <= 20, `p95 ${times[Math.floor(times.length * 0.95)]} ms`);
});
