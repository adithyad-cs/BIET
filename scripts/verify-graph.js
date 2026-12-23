#!/usr/bin/env node
'use strict';
/*
 * Graph integrity rules V01–V20 (docs/03 §7). Errors fail CI; warnings are printed.
 * Usage: node scripts/verify-graph.js [dataset.json]
 */
const path = require('path');
const Router = require('../services/router.js');
const { loadDataset, buildGraphPayload, rowsFromDataset, datasetMeta } = require('../db.js');
const VoiceIntent = require('../public/voice.js');

const NODE_CODE = /^[A-Z0-9]+(?:_[A-Z0-9]+){1,4}$/;
const SAME_FLOOR = new Set(['CORRIDOR', 'DOORWAY', 'STEPS', 'RAMP']);
const VERTICAL = new Set(['STAIRS', 'LIFT']);
const QR_TYPES = new Set(['ENTRANCE', 'EXIT', 'LOBBY', 'CORRIDOR', 'STAIRS', 'LIFT', 'REFUGE']);
const TRANSIT_TYPES = new Set(['LOBBY', 'CORRIDOR', 'STAIRS', 'LIFT', 'RAMP']);
const ROOM_TYPES = new Set(['CLASSROOM', 'LAB', 'OFFICE', 'HALL', 'LIBRARY', 'AMENITY', 'REFUGE']);

function pointInPolygon(pt, poly) {
  const [x, y] = pt;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [x1, y1] = poly[j]; const [x2, y2] = poly[i];
    const cross = (x - x1) * (y2 - y1) - (y - y1) * (x2 - x1);
    if (Math.abs(cross) < 1e-9 && x >= Math.min(x1, x2) - 1e-9 && x <= Math.max(x1, x2) + 1e-9 &&
        y >= Math.min(y1, y2) - 1e-9 && y <= Math.max(y1, y2) + 1e-9) { return true; }
  }
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i]; const [xj, yj] = poly[j];
    if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) { inside = !inside; }
  }
  return inside;
}

function verifyDataset(dataset) {
  const errors = [];
  const warnings = [];
  const err = (rule, msg) => errors.push(`${rule} ${msg}`);
  const warn = (rule, msg) => warnings.push(`${rule} ${msg}`);
  const stair = dataset.constants && dataset.constants.stair_equiv_m !== undefined ? dataset.constants.stair_equiv_m : 18.0;
  const lift = dataset.constants && dataset.constants.lift_equiv_m !== undefined ? dataset.constants.lift_equiv_m : 30.0;
  const globalCodes = new Map();

  for (const b of dataset.buildings) {
    const bid = b.building_id;
    const floors = new Map(b.floors.map((f) => [f.floor_code, f]));
    const nodes = new Map();
    const m = Number(b.m_per_unit);

    // V01 node codes
    for (const n of b.nodes) {
      if (!NODE_CODE.test(n.code) || n.code.length > 40) { err('V01', `${bid}: node code '${n.code}' does not match the pattern or is longer than 40 characters.`); }
      if (globalCodes.has(n.code)) { err('V01', `node code '${n.code}' is not unique (also in ${globalCodes.get(n.code)}).`); }
      globalCodes.set(n.code, bid);
      nodes.set(n.code, n);
      if (!floors.has(n.floor)) { err('V01', `${bid}: node ${n.code} is on unknown floor '${n.floor}'.`); }
    }
    const level = (code) => floors.get(nodes.get(code).floor).level_index;

    // V02 / V03 edges
    const pairs = new Set();
    const edgeCodes = new Set();
    for (const e of b.edges) {
      if (edgeCodes.has(e.code)) { err('V03', `${bid}: duplicate edge code ${e.code}.`); }
      edgeCodes.add(e.code);
      if (!nodes.has(e.from) || !nodes.has(e.to)) {
        if (e.type !== 'OUTDOOR' || !globalCodes.has(e.from) || !globalCodes.has(e.to)) { err('V02', `${bid}: edge ${e.code} has an endpoint outside the building or missing.`); }
        continue;
      }
      if (e.from === e.to) { err('V03', `${bid}: edge ${e.code} is a self-loop.`); }
      const key = [e.from, e.to].sort().join('|');
      if (pairs.has(key)) { err('V03', `${bid}: edge ${e.code} duplicates another segment between ${e.from} and ${e.to}.`); }
      pairs.add(key);
    }

    for (const e of b.edges) {
      if (!nodes.has(e.from) || !nodes.has(e.to)) { continue; }
      const a = nodes.get(e.from); const c = nodes.get(e.to);
      // V04
      if (SAME_FLOOR.has(e.type) && a.floor !== c.floor) { err('V04', `${bid}: ${e.type} edge ${e.code} joins different floors.`); }
      if (VERTICAL.has(e.type) && Math.abs(level(e.from) - level(e.to)) !== 1) { err('V04', `${bid}: ${e.type} edge ${e.code} must join floors one level apart.`); }
      // V05
      const inaccessible = e.type === 'STAIRS' || e.type === 'STEPS';
      if ((e.is_accessible ? 0 : 1) !== (inaccessible ? 1 : 0)) { err('V05', `${bid}: edge ${e.code} is_accessible must be ${inaccessible ? 0 : 1} for type ${e.type}.`); }
      const rise = Number(e.rise_m || 0);
      if (rise !== 0 && e.type !== 'STEPS' && e.type !== 'RAMP') { err('V05', `${bid}: edge ${e.code} has rise_m but is ${e.type}.`); }
      // V06 / V07 / V08 geometry
      if (SAME_FLOOR.has(e.type)) {
        const pts = [[a.x, a.y], ...(e.waypoints || []), [c.x, c.y]];
        let len = 0;
        for (let i = 1; i < pts.length; i++) {
          const dx = pts[i][0] - pts[i - 1][0]; const dy = pts[i][1] - pts[i - 1][1];
          len += Math.sqrt(dx * dx + dy * dy);
          if (dx !== 0 && dy !== 0) { warn('V07', `${bid}: edge ${e.code} segment ${i} is not axis-aligned.`); }
        }
        const meters = len * m;
        if (Math.abs(meters - Number(e.distance_m)) > 0.15 + 1e-9) {
          err('V06', `${bid}: edge ${e.code} distance_m ${e.distance_m} differs from the polyline length ${meters.toFixed(2)} m.`);
        }
        if (e.type === 'RAMP' && meters > 0 && Math.abs(rise) / meters > 1 / 12 + 1e-9) { err('V05', `${bid}: ramp ${e.code} is steeper than 1:12.`); }
        const outline = floors.get(a.floor).plan && floors.get(a.floor).plan.outline;
        if (outline) {
          for (const p of e.waypoints || []) {
            if (!pointInPolygon(p, outline)) { err('V08', `${bid}: waypoint [${p}] of ${e.code} lies outside the floor outline.`); }
          }
        }
      } else if (e.type === 'STAIRS' && Number(e.distance_m) !== stair) {
        err('V06', `${bid}: STAIRS edge ${e.code} must be ${stair} m.`);
      } else if (e.type === 'LIFT' && Number(e.distance_m) !== lift) {
        err('V06', `${bid}: LIFT edge ${e.code} must be ${lift} m.`);
      }
    }
    for (const n of b.nodes) {
      const f = floors.get(n.floor);
      if (f && f.plan && f.plan.outline && !pointInPolygon([n.x, n.y], f.plan.outline)) { err('V08', `${bid}: node ${n.code} lies outside the floor outline.`); }
    }

    // V12 / V13 / V14 / V15 / V18 / V19
    for (const f of b.floors) {
      const onFloor = b.nodes.filter((n) => n.floor === f.floor_code);
      // A placeholder level (plan_json.is_placeholder, docs/03 §6.1) holds only stair and lift cores pending its CAD, so it
      // needs neither a QR anchor nor a refuge; every mapped floor needs a QR anchor, and every mapped upper floor a refuge.
      const placeholder = !!(f.plan && f.plan.is_placeholder === true);
      if (!placeholder && !onFloor.some((n) => n.is_qr_anchor)) { err('V12', `${bid}: floor ${f.floor_code} has no QR anchor.`); }
      if (f.level_index > 0 && !placeholder && !onFloor.some((n) => n.is_refuge)) { err('V12', `${bid}: floor ${f.floor_code} has no refuge.`); }
    }
    const exits = b.nodes.filter((n) => n.is_exit);
    if (exits.length < 2 || !exits.some((n) => n.is_accessible)) { err('V13', `${bid}: needs at least 2 exits, at least 1 of them accessible.`); }
    const rooms = new Map();
    for (const n of b.nodes) {
      if (n.is_qr_anchor && !QR_TYPES.has(n.type)) { err('V14', `${bid}: node ${n.code} of type ${n.type} cannot be a QR anchor.`); }
      const want = TRANSIT_TYPES.has(n.type) ? 1 : 0;
      const ov = n.transit_override;
      if (ov) {
        if (!(ov.value === 0 || ov.value === 1) || !ov.reason) { err('V15', `${bid}: node ${n.code} has an invalid transit_override.`); }
        else if ((n.is_transit ? 1 : 0) !== ov.value) { err('V15', `${bid}: node ${n.code} is_transit disagrees with its transit_override.`); }
      } else if ((n.is_transit ? 1 : 0) !== want) { err('V15', `${bid}: node ${n.code} is_transit must be ${want} for type ${n.type}.`); }
      if (n.room_no) {
        if (rooms.has(n.room_no)) { err('V18', `${bid}: room_no ${n.room_no} is used by ${rooms.get(n.room_no)} and ${n.code}.`); }
        rooms.set(n.room_no, n.code);
      }
      if (!n.name_kn || !String(n.name_kn).trim()) { err('V19', `${bid}: node ${n.code} has no name_kn.`); }
    }

    // V16 feeds
    const feeds = new Set((b.cctv_feeds || []).map((f) => f.feed_code));
    for (const e of b.edges) {
      if (e.cctv && !feeds.has(e.cctv)) { err('V16', `${bid}: edge ${e.code} refers to unknown feed ${e.cctv}.`); }
    }

    // V17 spaces
    const spaceCount = new Map();
    for (const f of b.floors) {
      for (const s of (f.plan && f.plan.spaces) || []) {
        if (!s.node) { continue; }
        const n = nodes.get(s.node);
        if (!n || n.floor !== f.floor_code) { err('V17', `${bid}: space ${s.id} on ${f.floor_code} refers to node ${s.node} that is not on that floor.`); continue; }
        spaceCount.set(s.node, (spaceCount.get(s.node) || 0) + 1);
      }
    }
    for (const n of b.nodes) {
      if (ROOM_TYPES.has(n.type) && spaceCount.get(n.code) !== 1) { err('V17', `${bid}: room-type node ${n.code} must have exactly one space (has ${spaceCount.get(n.code) || 0}).`); }
    }

    // V09 / V10 / V11 routing checks
    if (errors.length) { continue; }
    const graph = Router.createGraph(buildGraphPayload(datasetMeta(dataset), rowsFromDataset(dataset, bid)));
    const empty = Router.mergeState(null, null);
    const codes = b.nodes.map((n) => n.code);
    const acc = b.nodes.filter((n) => n.is_accessible).map((n) => n.code);
    const unreachable = (profile, list) => {
      const missing = [];
      for (const s of list) {
        for (const t of list) {
          if (s === t) { continue; }
          const r = Router.route(graph, { from: s, to: t, profile }, empty);
          if (r.status !== 'OK') { missing.push(`${s}→${t}`); }
        }
      }
      return missing;
    };
    const stdMissing = unreachable('standard', codes);
    if (stdMissing.length) { err('V09', `${bid}: standard profile cannot reach ${stdMissing.length} pairs, e.g. ${stdMissing.slice(0, 3).join(', ')}.`); }
    const accMissing = unreachable('accessible', acc);
    if (accMissing.length) { err('V10', `${bid}: accessible profile cannot reach ${accMissing.length} pairs, e.g. ${accMissing.slice(0, 3).join(', ')}.`); }
    for (const c of codes) {
      const r = Router.evacuate(graph, { from: c, profile: 'standard' }, empty);
      if (r.status !== 'SAFE_ROUTE') { err('V11', `${bid}: standard evacuation from ${c} is ${r.status}.`); }
    }

    // V20 aliases (warning)
    const index = VoiceIntent.buildIndex({ nodes: b.nodes, floors: b.floors }, null);
    const byKey = new Map();
    index.entries.forEach((en) => {
      if (en.room) { return; }
      if (!byKey.has(en.key)) { byKey.set(en.key, new Set()); }
      byKey.get(en.key).add(en.code);
    });
    for (const n of b.nodes) {
      for (const a of n.aliases || []) {
        const key = VoiceIntent.tokenize(String(a).normalize('NFKC').toLowerCase()).join(' ');
        const set = byKey.get(key);
        if (set && set.size > 8) { warn('V20', `${bid}: alias '${a}' resolves to ${set.size} nodes.`); }
      }
    }
  }
  return { errors, warnings };
}

function main(argv) {
  const file = argv[2] ? path.resolve(argv[2]) : undefined;
  const dataset = loadDataset(file);
  const { errors, warnings } = verifyDataset(dataset);
  warnings.forEach((w) => process.stdout.write(`WARN  ${w}\n`));
  errors.forEach((e) => process.stdout.write(`ERROR ${e}\n`));
  const nodes = dataset.buildings.reduce((s, b) => s + b.nodes.length, 0);
  const edges = dataset.buildings.reduce((s, b) => s + b.edges.length, 0);
  process.stdout.write(`${errors.length ? 'FAIL' : 'PASS'} V01–V20: ${dataset.buildings.length} building(s), ${nodes} nodes, ${edges} segments, ${errors.length} error(s), ${warnings.length} warning(s).\n`);
  return errors.length ? 1 : 0;
}

if (require.main === module) {
  process.exitCode = main(process.argv);
}

module.exports = { verifyDataset, pointInPolygon };
