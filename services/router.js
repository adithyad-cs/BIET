/*
 * Smart Indoor Wayfinding — isomorphic routing engine (docs/04 §6–§9).
 * One file, two runtimes: required by server.js in Node and served to browsers at /lib/router.js.
 * UMD export: module.exports in Node, window.WayfindingRouter in browsers. No I/O, no dependencies.
 */
(function (root, factory) {
  'use strict';
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.WayfindingRouter = factory();
  }
}(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var VERSION = '1.1.0';
  var EPS_IMPROVE = 1e-9;
  var EPS_TIE = 1e-6;
  var DEFAULT_ALPHA = 1.5;
  var TURN_MIN_DEG = 30;
  var UTURN_MIN_DEG = 150;
  var MERGE_BELOW_M = 2;
  var VERTICAL = { STAIRS: true, LIFT: true };
  var SPINE = { CORRIDOR: true, LOBBY: true };
  var ROOM_TYPES = { CLASSROOM: true, LAB: true, OFFICE: true, HALL: true, LIBRARY: true, AMENITY: true, REFUGE: true };

  // ---------------------------------------------------------------- errors

  function RouterError(code, field, message) {
    this.name = 'RouterError';
    this.code = code;
    this.field = field || null;
    this.message = message || code;
    if (Error.captureStackTrace) { Error.captureStackTrace(this, RouterError); }
  }
  RouterError.prototype = Object.create(Error.prototype);
  RouterError.prototype.constructor = RouterError;

  // ---------------------------------------------------------------- small helpers

  function cmpStr(a, b) { return a < b ? -1 : (a > b ? 1 : 0); }
  function round1(x) { return Math.round(x * 10) / 10; }
  function round2(x) { return Math.round(x * 100) / 100; }
  function round3(x) { return Math.round(x * 1000) / 1000; }
  function clamp01(x) { var v = Number(x); if (!isFinite(v)) { return 0; } return v < 0 ? 0 : (v > 1 ? 1 : v); }

  function crowdLevel(rho) {
    var r = Number(rho) || 0;
    if (r >= 0.70) { return 'HEAVY'; }
    if (r >= 0.40) { return 'MODERATE'; }
    return 'CLEAR';
  }

  // Short form of a name (§6.11): text before the first " - " / " – ", one trailing parenthetical removed.
  function shortName(name) {
    var s = String(name || '');
    var i = s.indexOf(' - ');
    if (i >= 0) { s = s.slice(0, i); }
    var j = s.indexOf(' – ');
    if (j >= 0) { s = s.slice(0, j); }
    s = s.replace(/\s*\([^()]*\)\s*$/, '');
    return s.trim();
  }

  // Connector label (§6.10 item 2): the origin node's name up to the first " (", " - " or " – ".
  function connectorLabel(name) {
    var s = String(name || '');
    var cut = s.length;
    [' (', ' - ', ' – '].forEach(function (sep) { var k = s.indexOf(sep); if (k >= 0 && k < cut) { cut = k; } });
    return s.slice(0, cut).trim();
  }

  function destName(node, lang) {
    var nm = lang === 'kn' ? (node.name_kn || node.name) : node.name;
    if (node.room_no && nm.indexOf(node.room_no) < 0) { return nm + ' (' + node.room_no + ')'; }
    return nm;
  }

  function fullName(node, lang) { return lang === 'kn' ? (node.name_kn || node.name) : node.name; }

  function lowerFirst(s) { return s ? s.charAt(0).toLowerCase() + s.slice(1) : s; }

  // ---------------------------------------------------------------- binary heap ordered by (cost, code)

  function MinHeap() { this.items = []; }
  MinHeap.prototype.less = function (a, b) {
    if (a[0] < b[0]) { return true; }
    if (a[0] > b[0]) { return false; }
    return a[1] < b[1];
  };
  MinHeap.prototype.push = function (cost, code) {
    var it = this.items; it.push([cost, code]);
    var i = it.length - 1;
    while (i > 0) {
      var p = (i - 1) >> 1;
      if (!this.less(it[i], it[p])) { break; }
      var t = it[i]; it[i] = it[p]; it[p] = t; i = p;
    }
  };
  MinHeap.prototype.pop = function () {
    var it = this.items;
    var top = it[0];
    var last = it.pop();
    if (it.length) {
      it[0] = last;
      var i = 0;
      for (;;) {
        var l = 2 * i + 1, r = l + 1, m = i;
        if (l < it.length && this.less(it[l], it[m])) { m = l; }
        if (r < it.length && this.less(it[r], it[m])) { m = r; }
        if (m === i) { break; }
        var t = it[i]; it[i] = it[m]; it[m] = t; i = m;
      }
    }
    return top;
  };
  Object.defineProperty(MinHeap.prototype, 'size', { get: function () { return this.items.length; } });

  // ---------------------------------------------------------------- graph

  function createGraph(payload) {
    if (!payload || !Array.isArray(payload.nodes) || !Array.isArray(payload.edges) || !Array.isArray(payload.floors)) {
      throw new RouterError('VALIDATION_ERROR', 'graph', 'Graph payload must contain floors, nodes and edges.');
    }
    var building = payload.building || {};
    var floors = payload.floors.slice().sort(function (a, b) { return a.level_index - b.level_index; });
    var floorByCode = {};
    floors.forEach(function (f) { floorByCode[f.floor_code] = f; });
    var byCode = {};
    var nodes = payload.nodes.map(function (n) {
      var f = floorByCode[n.floor];
      if (!f) { throw new RouterError('VALIDATION_ERROR', 'graph', 'Node ' + n.code + ' is on an unknown floor.'); }
      var c = {
        code: n.code, floor: n.floor, level: f.level_index, type: n.type, name: n.name, name_kn: n.name_kn,
        room_no: n.room_no === undefined ? null : n.room_no, x: Number(n.x), y: Number(n.y),
        is_exit: n.is_exit ? 1 : 0, is_accessible: n.is_accessible ? 1 : 0, is_refuge: n.is_refuge ? 1 : 0,
        is_qr_anchor: n.is_qr_anchor ? 1 : 0, is_transit: n.is_transit ? 1 : 0
      };
      byCode[c.code] = c;
      return c;
    });
    var feedByCode = {};
    var feeds = (payload.cctv_feeds || []).map(function (f) {
      var c = { feed_code: f.feed_code, floor: f.floor, name: f.name, name_kn: f.name_kn || null, capacity_persons: f.capacity_persons };
      feedByCode[c.feed_code] = c;
      return c;
    });
    var edgeByCode = {};
    var adj = {};
    nodes.forEach(function (n) { adj[n.code] = []; });
    var edges = payload.edges.map(function (e) {
      if (!byCode[e.from] || !byCode[e.to]) {
        throw new RouterError('VALIDATION_ERROR', 'graph', 'Edge ' + e.code + ' has an unknown endpoint.');
      }
      var c = {
        code: e.code, from: e.from, to: e.to, type: e.type, distance_m: Number(e.distance_m),
        rise_m: Number(e.rise_m || 0), is_accessible: e.is_accessible ? 1 : 0,
        waypoints: (e.waypoints || []).map(function (p) { return [Number(p[0]), Number(p[1])]; }),
        cctv: e.cctv || null
      };
      edgeByCode[c.code] = c;
      adj[c.from].push({ to: c.to, edge: c });
      adj[c.to].push({ to: c.from, edge: c });
      return c;
    });
    Object.keys(adj).forEach(function (k) {
      adj[k].sort(function (a, b) { return cmpStr(a.to, b.to) || cmpStr(a.edge.code, b.edge.code); });
    });
    var presetsSrc = building.hazard_presets || payload.hazard_presets || [];
    var presets = presetsSrc.map(function (p) {
      return {
        code: p.code, label_en: p.label_en || p.label || p.code, label_kn: p.label_kn || p.label_en || p.label || p.code,
        hazard_type: p.hazard_type, edges: (p.edges || []).slice(), nodes: (p.nodes || []).slice()
      };
    });
    var constants = payload.constants || {};
    return {
      building: building,
      building_id: building.building_id || null,
      assembly_point: building.assembly_point || null,
      m_per_unit: Number(building.m_per_unit || 0.06),
      floors: floors,
      floorByCode: floorByCode,
      nodes: nodes,
      byCode: byCode,
      edges: edges,
      edgeByCode: edgeByCode,
      adj: adj,
      feeds: feeds,
      feedByCode: feedByCode,
      presets: presets,
      alpha: typeof constants.alpha === 'number' ? constants.alpha : DEFAULT_ALPHA,
      walk_speed: typeof constants.walk_speed_mps === 'number' ? constants.walk_speed_mps : 1.2,
      accessible_speed: typeof constants.accessible_speed_mps === 'number' ? constants.accessible_speed_mps : 0.8,
      graph_version: payload.graph_version || null,
      reference_model: !!payload.reference_model
    };
  }

  // ---------------------------------------------------------------- state (§6.2)

  function uniqSorted(list) {
    var seen = {}; var out = [];
    (list || []).forEach(function (c) { if (typeof c === 'string' && !seen[c]) { seen[c] = true; out.push(c); } });
    return out.sort(cmpStr);
  }

  function mergeState(live, sim) {
    var l = live || {};
    var s = sim || {};
    var densities = {};
    var keys = {};
    Object.keys(l.densities || {}).forEach(function (k) { keys[k] = true; });
    Object.keys(s.densities || {}).forEach(function (k) { keys[k] = true; });
    Object.keys(keys).sort(cmpStr).forEach(function (k) {
      var a = l.densities && l.densities[k] !== undefined ? Number(l.densities[k]) : 0;
      var b = s.densities && s.densities[k] !== undefined ? Number(s.densities[k]) : 0;
      densities[k] = round3(clamp01(Math.max(isFinite(a) ? a : 0, isFinite(b) ? b : 0)));
    });
    return {
      state_version: typeof l.state_version === 'number' ? l.state_version : 0,
      blocked_edges: uniqSorted([].concat(l.blocked_edges || [], s.blocked_edges || [])),
      blocked_nodes: uniqSorted([].concat(l.blocked_nodes || [], s.blocked_nodes || [])),
      densities: densities,
      incident_active: !!(l.incident && l.incident.active),
      stale: !!l.stale
    };
  }

  function normState(state) {
    var st = state || {};
    var bE = {}; var bN = {};
    (st.blocked_edges || []).forEach(function (c) { bE[c] = true; });
    (st.blocked_nodes || []).forEach(function (c) { bN[c] = true; });
    return { bE: bE, bN: bN, densities: st.densities || {}, raw: st };
  }

  function effectiveState(graph, st) {
    var densities = {};
    graph.feeds.map(function (f) { return f.feed_code; }).sort(cmpStr).forEach(function (k) {
      densities[k] = round3(clamp01(st.densities[k] || 0));
    });
    Object.keys(st.densities).sort(cmpStr).forEach(function (k) {
      if (densities[k] === undefined) { densities[k] = round3(clamp01(st.densities[k])); }
    });
    return {
      state_version: typeof st.raw.state_version === 'number' ? st.raw.state_version : 0,
      blocked_edges: Object.keys(st.bE).sort(cmpStr),
      blocked_nodes: Object.keys(st.bN).sort(cmpStr),
      densities: densities
    };
  }

  // ---------------------------------------------------------------- feasibility, weights, search (§6.3–§6.7)

  function rhoOf(graph, st, edge, avoidCrowds) {
    if (!avoidCrowds || !edge.cctv) { return 0; }
    return clamp01(st.densities[edge.cctv] || 0);
  }

  function weightOf(graph, st, edge, avoidCrowds) {
    return edge.distance_m * (1 + graph.alpha * rhoOf(graph, st, edge, avoidCrowds));
  }

  function arcFeasible(graph, st, opt, u, v, edge) {
    if (st.bE[edge.code]) { return false; }
    var uExempt = opt.emergency && u.code === opt.origin;
    if (st.bN[u.code] && !uExempt) { return false; }
    if (st.bN[v.code] && !(opt.emergency && v.code === opt.origin)) { return false; }
    if (opt.profile === 'accessible') {
      if (!edge.is_accessible || !u.is_accessible || !v.is_accessible) { return false; }
    }
    if (opt.emergency) {
      if (edge.type === 'LIFT') { return false; }
      if (edge.type === 'STAIRS' && !(v.level < u.level)) { return false; }
    }
    return true;
  }

  function shortestTree(graph, st, opt) {
    var dist = {}; var len = {}; var prev = {}; var settled = {};
    var origin = opt.origin;
    dist[origin] = 0; len[origin] = 0;
    var heap = new MinHeap();
    heap.push(0, origin);
    while (heap.size) {
      var top = heap.pop();
      var c = top[0]; var uc = top[1];
      if (settled[uc]) { continue; }
      settled[uc] = true;
      var u = graph.byCode[uc];
      if (uc !== origin && !u.is_transit) { continue; }
      var arcs = graph.adj[uc];
      for (var i = 0; i < arcs.length; i++) {
        var arc = arcs[i];
        var v = graph.byCode[arc.to];
        if (!arcFeasible(graph, st, opt, u, v, arc.edge)) { continue; }
        var nc = c + weightOf(graph, st, arc.edge, opt.avoidCrowds);
        var cur = dist[arc.to] === undefined ? Infinity : dist[arc.to];
        if (nc < cur - EPS_IMPROVE) {
          dist[arc.to] = nc;
          len[arc.to] = len[uc] + arc.edge.distance_m;
          prev[arc.to] = { from: uc, edge: arc.edge.code };
          heap.push(nc, arc.to);
        }
      }
    }
    return { dist: dist, len: len, prev: prev };
  }

  function readPath(tree, target) {
    var nodes = [target]; var edges = [];
    var cur = target;
    while (tree.prev[cur]) {
      edges.unshift(tree.prev[cur].edge);
      cur = tree.prev[cur].from;
      nodes.unshift(cur);
    }
    return { nodes: nodes, edges: edges };
  }

  function candidateCmp(graph, tree) {
    return function (a, b) {
      var dc = tree.dist[a] - tree.dist[b];
      if (Math.abs(dc) > EPS_TIE) { return dc; }
      var dl = tree.len[a] - tree.len[b];
      if (Math.abs(dl) > EPS_TIE) { return dl; }
      var aa = graph.byCode[a].is_accessible; var ba = graph.byCode[b].is_accessible;
      if (aa !== ba) { return ba - aa; }
      return cmpStr(a, b);
    };
  }

  // ---------------------------------------------------------------- request validation

  function checkProfile(p) {
    if (p === undefined || p === null) { return 'standard'; }
    if (p !== 'standard' && p !== 'accessible') { throw new RouterError('VALIDATION_ERROR', 'profile', 'profile must be "standard" or "accessible".'); }
    return p;
  }

  function checkNode(graph, code, field) {
    if (typeof code !== 'string' || !code) { throw new RouterError('VALIDATION_ERROR', field, field + ' must be a node code.'); }
    if (!graph.byCode[code]) { throw new RouterError('NODE_NOT_FOUND', field, "Unknown node code '" + code + "'."); }
    return graph.byCode[code];
  }

  function checkBuilding(graph, req) {
    if (req.building_id !== undefined && req.building_id !== null && graph.building_id && req.building_id !== graph.building_id) {
      throw new RouterError('BUILDING_MISMATCH', 'building_id', 'building_id does not match the building of "from".');
    }
  }

  // ---------------------------------------------------------------- geometry and instructions (§6.10–§6.11)

  function headingDeg(dx, dy) { return Math.atan2(dy, dx) * 180 / Math.PI; }
  function normDelta(d) { while (d <= -180) { d += 360; } while (d > 180) { d -= 360; } return d; }

  function sideOf(dir, P, T) {
    var z = dir[0] * (T[1] - P[1]) - dir[1] * (T[0] - P[0]);
    if (z > 0) { return 'right'; }
    if (z < 0) { return 'left'; }
    return null;
  }

  function unit(dx, dy) { var l = Math.sqrt(dx * dx + dy * dy); return l > 0 ? [dx / l, dy / l] : [0, 0]; }

  // Split a path into horizontal runs and vertical connector groups.
  function splitItems(graph, path) {
    var items = [];
    var i = 0;
    var cur = null;
    while (i < path.edges.length) {
      var e = graph.edgeByCode[path.edges[i]];
      var a = path.nodes[i]; var b = path.nodes[i + 1];
      if (VERTICAL[e.type]) {
        var group = { kind: 'vertical', type: e.type, edges: [], startIndex: i, nodes: [a] };
        while (i < path.edges.length && graph.edgeByCode[path.edges[i]].type === e.type) {
          group.edges.push(path.edges[i]);
          group.nodes.push(path.nodes[i + 1]);
          i++;
        }
        items.push(group);
        cur = null;
        continue;
      }
      if (!cur) {
        cur = { kind: 'run', floor: graph.byCode[a].floor, steps: [], startIndex: i, nodes: [a] };
        items.push(cur);
      }
      cur.steps.push({ edge: e, from: a, to: b, pathIndex: i });
      cur.nodes.push(b);
      i++;
    }
    return items;
  }

  // Full polyline of a run with path metadata, then its simplified vertex list.
  function runGeometry(graph, run) {
    var pts = [];
    run.steps.forEach(function (st, k) {
      var A = graph.byCode[st.from]; var B = graph.byCode[st.to];
      var wps = st.edge.from === st.from ? st.edge.waypoints : st.edge.waypoints.slice().reverse();
      var coords = [[A.x, A.y]].concat(wps, [[B.x, B.y]]);
      if (!pts.length) { pts.push({ x: A.x, y: A.y, node: st.from, pathPos: st.pathIndex, step: k }); }
      for (var i = 1; i < coords.length; i++) {
        var last = pts[pts.length - 1];
        var isEnd = i === coords.length - 1;
        if (coords[i][0] === last.x && coords[i][1] === last.y) {
          if (isEnd) { last.node = st.to; last.pathPos = st.pathIndex + 1; }
          continue;
        }
        pts.push({
          x: coords[i][0], y: coords[i][1], node: isEnd ? st.to : null,
          pathPos: isEnd ? st.pathIndex + 1 : st.pathIndex + 0.5, step: k
        });
      }
    });
    var simp = pts.map(function (p, i) { return i; });
    var changed = true;
    while (changed && simp.length > 2) {
      changed = false;
      for (var j = 1; j < simp.length - 1; j++) {
        var p0 = pts[simp[j - 1]], p1 = pts[simp[j]], p2 = pts[simp[j + 1]];
        var cross = (p1.x - p0.x) * (p2.y - p1.y) - (p1.y - p0.y) * (p2.x - p1.x);
        if (Math.abs(cross) < 1e-6) { simp.splice(j, 1); changed = true; break; }
      }
    }
    var verts = simp.map(function (idx) { return pts[idx]; });
    var turns = {};
    for (var t = 1; t < verts.length - 1; t++) {
      var hin = headingDeg(verts[t].x - verts[t - 1].x, verts[t].y - verts[t - 1].y);
      var hout = headingDeg(verts[t + 1].x - verts[t].x, verts[t + 1].y - verts[t].y);
      var d = normDelta(hout - hin);
      turns[t] = d;
    }
    return { pts: pts, verts: verts, turns: turns };
  }

  function polyLength(graph, a, b) {
    var dx = b.x - a.x; var dy = b.y - a.y;
    return Math.sqrt(dx * dx + dy * dy) * graph.m_per_unit;
  }

  function targetX(graph, path, pathPos, lang) {
    var start = Math.floor(pathPos) + 1;
    for (var k = start; k < path.nodes.length; k++) {
      var n = graph.byCode[path.nodes[k]];
      if (SPINE[n.type]) { continue; }
      if ((n.type === 'STAIRS' || n.type === 'LIFT') && k < path.edges.length) {
        var e = graph.edgeByCode[path.edges[k]];
        if (VERTICAL[e.type]) { return connectorLabel(fullName(n, lang)); }
      }
      return shortName(fullName(n, lang));
    }
    return shortName(fullName(graph.byCode[path.nodes[path.nodes.length - 1]], lang));
  }

  function alongApplies(graph, run, pts, iStart, iEnd) {
    var steps = {};
    for (var i = iStart + 1; i <= iEnd; i++) { steps[pts[i].step] = true; }
    var ok = true;
    Object.keys(steps).forEach(function (k) { if (run.steps[k].edge.type !== 'CORRIDOR') { ok = false; } });
    if (!ok) { return false; }
    for (var j = iStart; j <= iEnd; j++) {
      if (pts[j].node) {
        var t = graph.byCode[pts[j].node].type;
        if (t !== 'CORRIDOR' && t !== 'LOBBY' && t !== 'STAIRS') { return false; }
      }
    }
    return true;
  }

  function landmarks(graph, path, pts, iStart, iEnd, destCode) {
    var A = pts[iStart]; var B = pts[iEnd];
    var dir = unit(B.x - A.x, B.y - A.y);
    var legLen = Math.sqrt((B.x - A.x) * (B.x - A.x) + (B.y - A.y) * (B.y - A.y));
    var onPath = {};
    path.nodes.forEach(function (c) { onPath[c] = true; });
    var found = [];
    for (var i = iStart + 1; i < iEnd; i++) {
      var p = pts[i];
      if (!p.node) { continue; }
      var spine = graph.byCode[p.node];
      if (!SPINE[spine.type]) { continue; }
      var t = (p.x - A.x) * dir[0] + (p.y - A.y) * dir[1];
      if (!(t > 0 && t < legLen)) { continue; }
      graph.adj[p.node].forEach(function (arc) {
        if (arc.edge.type !== 'DOORWAY') { return; }
        var room = graph.byCode[arc.to];
        if (!ROOM_TYPES[room.type] || room.code === destCode || onPath[room.code]) { return; }
        var side = sideOf(dir, [p.x, p.y], [room.x, room.y]);
        if (!side) { return; }
        found.push({ code: room.code, t: t, edge: arc.edge.code, side: side });
      });
    }
    found.sort(function (a, b) { return (a.t - b.t) || cmpStr(a.edge, b.edge); });
    return found.slice(0, 2);
  }

  var KN_SIDE = { left: 'ಎಡ', right: 'ಬಲ' };

  function passText(graph, marks, lang) {
    if (!marks.length) { return ''; }
    if (lang === 'kn') {
      return marks.map(function (m) {
        return ' ' + shortName(graph.byCode[m.code].name_kn) + ' ನಿಮ್ಮ ' + KN_SIDE[m.side] + 'ಭಾಗದಲ್ಲಿ ಇರುತ್ತದೆ.';
      }).join('');
    }
    var s = ', passing ' + shortName(graph.byCode[marks[0].code].name) + ' on your ' + marks[0].side;
    if (marks[1]) { s += ' and ' + shortName(graph.byCode[marks[1].code].name) + ' on your ' + marks[1].side; }
    return s;
  }

  function dText(d) { return String(Math.round(d)); }

  function phrase(kind, v) {
    // Returns { en, kn } for a phrase key of §6.11.
    var alongEn = v.along ? ' along the corridor' : '';
    var alongKn = v.along ? 'ಕಾರಿಡಾರ್‌ನಲ್ಲಿ ' : '';
    var dist = v.d !== undefined ? dText(v.d) : '';
    switch (kind) {
      case 'WALK':
        return { en: 'Walk ' + dist + ' m' + alongEn + ' toward ' + v.xEn + '.', kn: alongKn + v.xKn + ' ಕಡೆಗೆ ' + dist + ' ಮೀಟರ್ ನಡೆಯಿರಿ.' };
      case 'LEAVE_ROOM':
        return {
          en: 'Leave the room, turn ' + v.side + ' and walk ' + dist + ' m' + alongEn + ' toward ' + v.xEn + '.',
          kn: 'ಕೊಠಡಿಯಿಂದ ಹೊರಬಂದು ' + KN_SIDE[v.side] + 'ಕ್ಕೆ ತಿರುಗಿ, ' + alongKn + v.xKn + ' ಕಡೆಗೆ ' + dist + ' ಮೀಟರ್ ನಡೆಯಿರಿ.'
        };
      case 'STEPS':
        return {
          en: 'Go ' + v.dir + ' the ' + v.n + ' steps into ' + v.xEn + '.',
          kn: v.n + ' ಮೆಟ್ಟಿಲು ' + (v.dir === 'up' ? 'ಹತ್ತಿ' : 'ಇಳಿದು') + ' — ' + v.xKn + ' ಕಡೆಗೆ.'
        };
      case 'STEPS_LEVEL':
        return { en: 'Take the steps toward ' + v.xEn + '.', kn: 'ಮೆಟ್ಟಿಲುಗಳ ಮೂಲಕ ' + v.xKn + ' ಕಡೆಗೆ ಹೋಗಿ.' };
      case 'OUTDOOR':
        return { en: 'Go outside and walk about ' + dist + ' m to ' + v.xEn + '.', kn: 'ಹೊರಗೆ ಹೋಗಿ, ಸುಮಾರು ' + dist + ' ಮೀಟರ್ ನಡೆದು ' + v.xKn + ' ತಲುಪಿ.' };
      case 'RAMP':
        return {
          en: 'Take the ramp ' + v.dir + ' toward ' + v.xEn + '.',
          kn: 'ಇಳಿಜಾರಿನ ಮೂಲಕ ' + (v.dir === 'up' ? 'ಮೇಲಕ್ಕೆ' : 'ಕೆಳಕ್ಕೆ') + ' — ' + v.xKn + ' ಕಡೆಗೆ ಹೋಗಿ.'
        };
      case 'TURN':
        return {
          en: 'Turn ' + v.side + ' and walk ' + dist + ' m' + alongEn + ' toward ' + v.xEn + v.passEn + '.',
          kn: KN_SIDE[v.side] + 'ಕ್ಕೆ ತಿರುಗಿ, ' + alongKn + v.xKn + ' ಕಡೆಗೆ ' + dist + ' ಮೀಟರ್ ನಡೆಯಿರಿ.' + v.passKn
        };
      case 'U_TURN':
        return {
          en: 'Turn around and walk ' + dist + ' m' + alongEn + ' toward ' + v.xEn + v.passEn + '.',
          kn: 'ಹಿಂದಕ್ಕೆ ತಿರುಗಿ, ' + alongKn + v.xKn + ' ಕಡೆಗೆ ' + dist + ' ಮೀಟರ್ ನಡೆಯಿರಿ.' + v.passKn
        };
      case 'LEAVE_CONNECTOR':
        return {
          en: 'Leave the ' + (v.lift ? 'lift' : 'stairs') + ' and walk ' + dist + ' m' + alongEn + ' toward ' + v.xEn + '.',
          kn: (v.lift ? 'ಲಿಫ್ಟ್‌ನಿಂದ' : 'ಮೆಟ್ಟಿಲಿನಿಂದ') + ' ಹೊರಬಂದು ' + alongKn + v.xKn + ' ಕಡೆಗೆ ' + dist + ' ಮೀಟರ್ ನಡೆಯಿರಿ.'
        };
      default:
        return { en: '', kn: '' };
    }
  }

  // A leg that crosses a flight of steps says so (§6.11, STEPS_ON_WAY).
  function withSteps(ph) {
    return { en: ph.en.replace(/\.$/, '') + ', taking the steps on the way.', kn: ph.kn + ' ದಾರಿಯಲ್ಲಿ ಮೆಟ್ಟಿಲುಗಳಿವೆ.' };
  }

  function legsOfRun(geo) {
    // Leg boundaries are the simplified vertices with |Δ| ≥ 30°.
    var bounds = [0];
    for (var t = 1; t < geo.verts.length - 1; t++) {
      if (Math.abs(geo.turns[t]) >= TURN_MIN_DEG) { bounds.push(t); }
    }
    bounds.push(geo.verts.length - 1);
    var legs = [];
    for (var b = 0; b < bounds.length - 1; b++) {
      legs.push({ v0: bounds[b], v1: bounds[b + 1], turn: b === 0 ? null : geo.turns[bounds[b]] });
    }
    return legs;
  }

  function vertIndexInPts(geo, vIdx) { return geo.pts.indexOf(geo.verts[vIdx]); }

  function buildRouteBody(graph, path, info) {
    // info: { profile, avoidCrowds, st, final: 'ARRIVE'|'EXIT_BUILDING'|'ENTER_REFUGE', cost, distance }
    var nodes = path.nodes; var edgesP = path.edges;
    var startNode = graph.byCode[nodes[0]];
    var endNode = graph.byCode[nodes[nodes.length - 1]];
    var speed = info.profile === 'accessible' ? graph.accessible_speed : graph.walk_speed;
    var items = splitItems(graph, path);
    var segments = [];
    var floorChanges = [];
    var floorsSeen = [];
    var geos = [];

    items.forEach(function (it) {
      if (it.kind === 'run') {
        var geo = runGeometry(graph, it);
        geos.push(geo);
        it.geo = geo;
        var dsum = 0;
        it.steps.forEach(function (s) { dsum += s.edge.distance_m; });
        segments.push({
          floor: it.floor, nodes: it.nodes.slice(),
          polyline: geo.verts.map(function (p) { return [p.x, p.y]; }), distance_m: round1(dsum)
        });
        if (floorsSeen.indexOf(it.floor) < 0) { floorsSeen.push(it.floor); }
      } else {
        var o = graph.byCode[it.nodes[0]]; var t = graph.byCode[it.nodes[it.nodes.length - 1]];
        var dsumV = 0;
        it.edges.forEach(function (c) { dsumV += graph.edgeByCode[c].distance_m; });
        it.distance = dsumV;
        it.change = {
          via: it.type, connector: connectorLabel(o.name), connector_kn: connectorLabel(o.name_kn || o.name),
          from_floor: o.floor, to_floor: t.floor, levels: Math.abs(t.level - o.level),
          direction: t.level > o.level ? 'UP' : 'DOWN', edges: it.edges.slice(), from_node: o.code, to_node: t.code
        };
        floorChanges.push(it.change);
      }
    });
    if (!segments.length) {
      segments.push({ floor: startNode.floor, nodes: [startNode.code], polyline: [[startNode.x, startNode.y]], distance_m: 0 });
      floorsSeen.push(startNode.floor);
    }

    var instructions = buildInstructions(graph, path, items, info, startNode, endNode);

    var crowd = crowdSummary(graph, info.st, edgesP, info.cost, info.distance);
    return {
      nodes: nodes.slice(), edges: edgesP.slice(),
      distance_m: round1(info.distance), cost: round2(info.cost),
      eta_s: Math.round(round1(info.distance) / speed),
      floors: floorsSeen,
      segments: segments,
      floor_changes: floorChanges,
      crowd: crowd,
      instructions: instructions
    };
  }

  function crowdSummary(graph, st, edgeCodes, cost, distance) {
    var order = []; var seen = {};
    edgeCodes.forEach(function (c) {
      var e = graph.edgeByCode[c];
      if (e.cctv && !seen[e.cctv]) { seen[e.cctv] = true; order.push(e.cctv); }
    });
    var maxD = 0; var maxF = null;
    var feeds = order.map(function (f) {
      var d = round3(clamp01(st.densities[f] || 0));
      if (d > maxD) { maxD = d; maxF = f; }
      return { feed_code: f, density: d };
    });
    return {
      level: crowdLevel(maxD), max_density: maxD, max_feed: maxF,
      delay_factor: distance > 0 ? round2(cost / distance) : 1,
      feeds_on_route: feeds
    };
  }

  function buildInstructions(graph, path, items, info, startNode, endNode) {
    var out = [];
    var finalType = info.final || 'ARRIVE';
    var lastRunIdx = -1;
    items.forEach(function (it, k) { if (it.kind === 'run') { lastRunIdx = k; } });
    var endsWithRun = lastRunIdx === items.length - 1 && lastRunIdx >= 0;

    function push(ins) { out.push(ins); }

    // Final doorway turn (§6.11): the last turn vertex of the last run when the final edge is a DOORWAY.
    var arrive = { distance: 0, side: null };
    var lastRun = endsWithRun ? items[lastRunIdx] : null;
    var lastRunLegs = null;
    if (lastRun) {
      lastRunLegs = legsOfRun(lastRun.geo);
      var finalStep = lastRun.steps[lastRun.steps.length - 1];
      var lastLeg = lastRunLegs[lastRunLegs.length - 1];
      if (finalStep.edge.type === 'DOORWAY' && lastLeg.turn !== null && lastRunLegs.length >= 1) {
        var vt = lastRun.geo.verts[lastLeg.v0];
        var vprev = lastRun.geo.verts[lastLeg.v0 - 1];
        var ptsIdx = vertIndexInPts(lastRun.geo, lastLeg.v0);
        var onFinalEdge = true;
        for (var q = ptsIdx + 1; q < lastRun.geo.pts.length; q++) {
          if (lastRun.geo.pts[q].step !== lastRun.steps.length - 1) { onFinalEdge = false; }
        }
        if (lastRun.geo.pts[ptsIdx].step !== lastRun.steps.length - 1 && !(lastRun.geo.pts[ptsIdx].node === finalStep.from)) { onFinalEdge = false; }
        if (onFinalEdge) {
          var dirIn = unit(vt.x - vprev.x, vt.y - vprev.y);
          arrive.side = sideOf(dirIn, [vt.x, vt.y], [endNode.x, endNode.y]);
          arrive.distance = polyLength(graph, vt, lastRun.geo.verts[lastRun.geo.verts.length - 1]);
          lastRunLegs.pop();
        }
      }
    }

    var prevVertical = null;
    var first = true;
    items.forEach(function (it, k) {
      if (it.kind === 'vertical') {
        if (first) {
          push({ type: 'DEPART', floor: startNode.floor, node: startNode.code, distance_m: 0, focus: [startNode.x, startNode.y],
            text_en: 'Start at ' + startNode.name + '.', text_kn: 'ಪ್ರಾರಂಭ: ' + (startNode.name_kn || startNode.name) + '.' });
          first = false;
        }
        var ch = it.change; var o = graph.byCode[ch.from_node]; var tf = graph.floorByCode[ch.to_floor];
        var up = ch.direction === 'UP';
        var ins;
        if (it.type === 'LIFT') {
          var btn = tf.level_index === 0 ? 'G' : String(tf.level_index);
          ins = { type: up ? 'LIFT_UP' : 'LIFT_DOWN',
            text_en: 'Take the lift ' + (up ? 'up' : 'down') + ' to ' + tf.name + ' (press ' + btn + ').',
            text_kn: 'ಲಿಫ್ಟ್ ಬಳಸಿ — ' + (tf.name_kn || tf.name) + ' (ಬಟನ್ ' + btn + ').' };
        } else {
          ins = { type: up ? 'STAIRS_UP' : 'STAIRS_DOWN',
            text_en: 'Take ' + ch.connector + ' ' + (up ? 'up' : 'down') + ' ' + ch.levels + ' floor' + (ch.levels === 1 ? '' : 's') + ' to ' + tf.name + '.',
            text_kn: ch.connector_kn + ' ಮೂಲಕ ' + ch.levels + ' ಮಹಡಿ ' + (up ? 'ಮೇಲಕ್ಕೆ ಹತ್ತಿ' : 'ಕೆಳಕ್ಕೆ ಇಳಿಯಿರಿ') + ' — ' + (tf.name_kn || tf.name) + '.' };
        }
        ins.floor = o.floor; ins.node = o.code; ins.distance_m = it.distance; ins.focus = [o.x, o.y];
        push(ins);
        prevVertical = it;
        return;
      }
      var geo = it.geo;
      var legs = (k === lastRunIdx && lastRunLegs) ? lastRunLegs : legsOfRun(geo);
      var li = 0;
      while (li < legs.length) {
        var leg = legs[li];
        var i0 = vertIndexInPts(geo, leg.v0); var i1 = vertIndexInPts(geo, leg.v1);
        var p0 = geo.pts[i0];
        var dist = polyLength(graph, geo.verts[leg.v0], geo.verts[leg.v1]);
        var nodeAt = p0.node || path.nodes[Math.floor(p0.pathPos)];
        var xEn = targetX(graph, path, p0.pathPos, 'en');
        var xKn = targetX(graph, path, p0.pathPos, 'kn');
        var along = alongApplies(graph, it, geo.pts, i0, i1);
        var firstStep = it.steps[geo.pts[Math.min(i0 + 1, geo.pts.length - 1)].step];
        var legSteps = false;
        for (var q = i0 + 1; q <= i1; q++) { var sq = it.steps[geo.pts[q].step]; if (sq && sq.edge.type === 'STEPS') { legSteps = true; } }
        var base = { floor: it.floor, node: nodeAt, focus: [p0.x, p0.y] };
        if (first) {
          first = false;
          var ph;
          var leaveRoom = firstStep.edge.type === 'DOORWAY' && !startNode.is_transit && !startNode.is_exit && ROOM_TYPES[startNode.type];
          if (firstStep.edge.type === 'STEPS' || firstStep.edge.type === 'RAMP') {
            var rise = firstStep.edge.from === firstStep.from ? firstStep.edge.rise_m : -firstStep.edge.rise_m;
            var endN = graph.byCode[firstStep.to];
            var vv = { dir: rise >= 0 ? 'up' : 'down', n: Math.round(Math.abs(firstStep.edge.rise_m) / 0.15),
              xEn: shortName(endN.name), xKn: shortName(endN.name_kn || endN.name) };
            ph = phrase(firstStep.edge.type === 'STEPS' && !firstStep.edge.rise_m ? 'STEPS_LEVEL' : firstStep.edge.type, vv);
          } else if (firstStep.edge.type === 'OUTDOOR') {
            dist = firstStep.edge.distance_m;
            ph = phrase('OUTDOOR', { d: dist, xEn: xEn, xKn: xKn });
          } else if (leaveRoom && li + 1 < legs.length && Math.abs(legs[li + 1].turn) >= TURN_MIN_DEG) {
            var nl = legs[li + 1];
            var j0 = vertIndexInPts(geo, nl.v0); var j1 = vertIndexInPts(geo, nl.v1);
            var nd = polyLength(graph, geo.verts[nl.v0], geo.verts[nl.v1]);
            ph = phrase('LEAVE_ROOM', {
              side: nl.turn > 0 ? 'right' : 'left', d: nd, along: alongApplies(graph, it, geo.pts, j0, j1),
              xEn: targetX(graph, path, geo.pts[j0].pathPos, 'en'), xKn: targetX(graph, path, geo.pts[j0].pathPos, 'kn')
            });
            dist += nd;
            li++;
          } else {
            ph = phrase('WALK', { d: dist, along: along, xEn: xEn, xKn: xKn });
          }
          if (legSteps && firstStep.edge.type !== 'STEPS' && firstStep.edge.type !== 'OUTDOOR') { ph = withSteps(ph); }
          push(Object.assign(base, {
            type: 'DEPART', distance_m: dist,
            text_en: 'Start at ' + startNode.name + '. ' + ph.en,
            text_kn: 'ಪ್ರಾರಂಭ: ' + (startNode.name_kn || startNode.name) + '. ' + ph.kn,
            _short: dist < MERGE_BELOW_M, _prefixEn: 'Start at ' + startNode.name + '. ', _prefixKn: 'ಪ್ರಾರಂಭ: ' + (startNode.name_kn || startNode.name) + '. '
          }));
          li++;
          continue;
        }
        if (leg.turn === null) {
          // First leg after a floor change (facing unknown), or a straight continuation.
          var ph2;
          if (firstStep.edge.type === 'OUTDOOR') {
            dist = firstStep.edge.distance_m;
            ph2 = phrase('OUTDOOR', { d: dist, xEn: xEn, xKn: xKn });
          } else if (prevVertical && li === 0) {
            ph2 = phrase('LEAVE_CONNECTOR', { lift: prevVertical.type === 'LIFT', d: dist, along: along, xEn: xEn, xKn: xKn });
          } else if (firstStep.edge.type === 'STEPS' || firstStep.edge.type === 'RAMP') {
            var rise2 = firstStep.edge.from === firstStep.from ? firstStep.edge.rise_m : -firstStep.edge.rise_m;
            var endN2 = graph.byCode[firstStep.to];
            ph2 = phrase(firstStep.edge.type === 'STEPS' && !firstStep.edge.rise_m ? 'STEPS_LEVEL' : firstStep.edge.type, { dir: rise2 >= 0 ? 'up' : 'down', n: Math.round(Math.abs(firstStep.edge.rise_m) / 0.15),
              xEn: shortName(endN2.name), xKn: shortName(endN2.name_kn || endN2.name) });
          } else {
            ph2 = phrase('WALK', { d: dist, along: along, xEn: xEn, xKn: xKn });
          }
          if (legSteps && firstStep.edge.type !== 'STEPS' && firstStep.edge.type !== 'OUTDOOR') { ph2 = withSteps(ph2); }
          push(Object.assign(base, { type: 'CONTINUE', distance_m: dist, text_en: ph2.en, text_kn: ph2.kn, _short: dist < MERGE_BELOW_M }));
          li++;
          continue;
        }
        var abs = Math.abs(leg.turn);
        var marks = landmarks(graph, path, geo.pts, i0, i1, endNode.code);
        var v = { d: dist, along: along, xEn: xEn, xKn: xKn, passEn: passText(graph, marks, 'en'), passKn: passText(graph, marks, 'kn'),
          side: leg.turn > 0 ? 'right' : 'left' };
        var type; var ph3;
        if (firstStep.edge.type === 'OUTDOOR') {
          v.d = dist = firstStep.edge.distance_m;
          push(Object.assign(base, { type: 'CONTINUE', distance_m: dist, text_en: phrase('OUTDOOR', v).en, text_kn: phrase('OUTDOOR', v).kn, _short: dist < MERGE_BELOW_M }));
          li++;
          continue;
        }
        if (abs >= UTURN_MIN_DEG) { type = 'U_TURN'; ph3 = phrase('U_TURN', v); }
        else { type = leg.turn > 0 ? 'TURN_RIGHT' : 'TURN_LEFT'; ph3 = phrase('TURN', v); }
        if (legSteps) { ph3 = withSteps(ph3); }
        push(Object.assign(base, { type: type, distance_m: dist, text_en: ph3.en, text_kn: ph3.kn, _short: dist < MERGE_BELOW_M, _side: v.side }));
        li++;
      }
      prevVertical = null;
    });

    // Final instruction (§6.11, §7).
    var fin;
    var focus = [endNode.x, endNode.y];
    if (path.nodes.length === 1 && finalType === 'ARRIVE') {
      fin = { type: 'ARRIVE', text_en: 'You are at ' + destName(endNode, 'en') + '.', text_kn: 'ನೀವು ಈಗ ' + destName(endNode, 'kn') + ' ಬಳಿ ಇದ್ದೀರಿ.' };
    } else if (finalType === 'EXIT_BUILDING') {
      var ap = graph.assembly_point || '';
      fin = { type: 'EXIT_BUILDING',
        text_en: 'Leave the building through ' + endNode.name + '.' + (ap ? ' Then go to ' + ap + '.' : ''),
        text_kn: (endNode.name_kn || endNode.name) + ' ಮೂಲಕ ಹೊರಗೆ ಹೋಗಿ.' + (ap ? ' ಒಟ್ಟುಗೂಡುವ ಸ್ಥಳ: ' + ap + '.' : '') };
    } else if (finalType === 'ENTER_REFUGE') {
      fin = { type: 'ENTER_REFUGE',
        text_en: 'Go to ' + endNode.name + ' and wait there for the rescue team.',
        text_kn: (endNode.name_kn || endNode.name) + ' ಕಡೆಗೆ ಹೋಗಿ, ಅಲ್ಲೇ ರಕ್ಷಣಾ ತಂಡಕ್ಕಾಗಿ ಕಾಯಿರಿ.' };
    } else if (arrive.side) {
      fin = { type: 'ARRIVE', text_en: destName(endNode, 'en') + ' is on your ' + arrive.side + '.',
        text_kn: destName(endNode, 'kn') + ' ನಿಮ್ಮ ' + KN_SIDE[arrive.side] + 'ಭಾಗದಲ್ಲಿದೆ.' };
    } else {
      fin = { type: 'ARRIVE', text_en: destName(endNode, 'en') + ' is straight ahead.', text_kn: destName(endNode, 'kn') + ' ನೇರವಾಗಿ ಮುಂದಿದೆ.' };
    }
    fin.floor = endNode.floor; fin.node = endNode.code; fin.distance_m = arrive.distance; fin.focus = focus;
    out.push(fin);

    return mergeShort(out).map(function (ins, idx) {
      return {
        index: idx, type: ins.type, floor: ins.floor, node: ins.node, distance_m: round1(ins.distance_m),
        focus: [ins.focus[0], ins.focus[1]], text_en: ins.text_en, text_kn: ins.text_kn
      };
    });
  }

  var MERGE_INTO = { TURN_LEFT: true, TURN_RIGHT: true, U_TURN: true, CONTINUE: true };

  function mergeShort(list) {
    var out = [];
    for (var i = 0; i < list.length; i++) {
      var cur = list[i];
      var next = list[i + 1];
      if (next && MERGE_INTO[next.type]) {
        if (cur.type === 'CONTINUE' && next.type === 'CONTINUE') {
          out.push(mergedContinue(cur, next));
          i++;
          continue;
        }
        if (cur._short && i < list.length - 1) {
          var prefixEn = ''; var prefixKn = '';
          if (cur.type === 'TURN_LEFT' || cur.type === 'TURN_RIGHT') {
            prefixEn = 'Turn ' + cur._side + ', then immediately ';
            prefixKn = KN_SIDE[cur._side] + 'ಕ್ಕೆ ತಿರುಗಿ, ತಕ್ಷಣ ';
          } else if (cur.type === 'U_TURN') {
            prefixEn = 'Turn around, then immediately ';
            prefixKn = 'ಹಿಂದಕ್ಕೆ ತಿರುಗಿ, ತಕ್ಷಣ ';
          } else if (cur.type === 'DEPART') {
            prefixEn = cur._prefixEn; prefixKn = cur._prefixKn;
          } else {
            prefixEn = ''; prefixKn = '';
          }
          var textEn = cur.type === 'DEPART' ? prefixEn + next.text_en : (prefixEn ? prefixEn + lowerFirst(next.text_en) : next.text_en);
          var merged = {
            type: cur.type, floor: cur.floor, node: cur.node, focus: cur.focus,
            distance_m: cur.distance_m + next.distance_m, text_en: textEn, text_kn: prefixKn + next.text_kn,
            _short: false, _side: cur._side
          };
          list[i + 1] = merged;
          continue;
        }
      }
      out.push(cur);
    }
    return out;
  }

  function mergedContinue(a, b) {
    var sum = a.distance_m + b.distance_m;
    var re = /\b\d+ m\b/; var reKn = /\b\d+ ಮೀಟರ್/;
    return {
      type: 'CONTINUE', floor: a.floor, node: a.node, focus: a.focus, distance_m: sum,
      text_en: re.test(a.text_en) ? a.text_en.replace(re, dText(sum) + ' m') : a.text_en,
      text_kn: reKn.test(a.text_kn) ? a.text_kn.replace(reKn, dText(sum) + ' ಮೀಟರ್') : a.text_kn,
      _short: false
    };
  }

  // ---------------------------------------------------------------- crowd detour and blocking factors

  function avoidedFeeds(graph, st, chosenEdges, freeEdges) {
    var chosen = {};
    chosenEdges.forEach(function (c) { var e = graph.edgeByCode[c]; if (e.cctv) { chosen[e.cctv] = true; } });
    var out = {}; var list = [];
    freeEdges.forEach(function (c) {
      var e = graph.edgeByCode[c];
      if (!e.cctv || chosen[e.cctv] || out[e.cctv]) { return; }
      var d = round3(clamp01(st.densities[e.cctv] || 0));
      if (d > 0) { out[e.cctv] = true; list.push({ feed_code: e.cctv, density: d }); }
    });
    list.sort(function (a, b) { return (b.density - a.density) || cmpStr(a.feed_code, b.feed_code); });
    return list;
  }

  function hazardGroups(graph, st) {
    var covered = {};
    var groups = [];
    graph.presets.forEach(function (p) {
      var all = p.edges.length + p.nodes.length > 0;
      p.edges.forEach(function (c) { if (!st.bE[c]) { all = false; } });
      p.nodes.forEach(function (c) { if (!st.bN[c]) { all = false; } });
      if (!all) { return; }
      groups.push({ preset: p, edges: p.edges.slice(), nodes: p.nodes.slice() });
      p.edges.forEach(function (c) { covered['E:' + c] = true; });
      p.nodes.forEach(function (c) { covered['N:' + c] = true; });
    });
    var singles = [];
    Object.keys(st.bE).forEach(function (c) { if (!covered['E:' + c]) { singles.push({ preset: null, edges: [c], nodes: [], code: c }); } });
    Object.keys(st.bN).forEach(function (c) { if (!covered['N:' + c]) { singles.push({ preset: null, edges: [], nodes: [c], code: c }); } });
    singles.sort(function (a, b) { return cmpStr(a.code, b.code); });
    return groups.concat(singles);
  }

  function blockingFactors(graph, st, freePath) {
    if (!freePath) { return []; }
    var onEdges = {}; var onNodes = {};
    freePath.edges.forEach(function (c) { onEdges[c] = true; });
    freePath.nodes.forEach(function (c) { onNodes[c] = true; });
    return hazardGroups(graph, st).filter(function (g) {
      return g.edges.some(function (c) { return onEdges[c]; }) || g.nodes.some(function (c) { return onNodes[c]; });
    }).map(function (g) {
      var f = { kind: 'HAZARD', preset_code: g.preset ? g.preset.code : null, edges: g.edges.slice() };
      if (g.nodes.length) { f.nodes = g.nodes.slice(); }
      var label;
      if (g.preset) { label = { en: g.preset.label_en, kn: g.preset.label_kn }; }
      else {
        var n = g.nodes.length ? graph.byCode[g.nodes[0]] : graph.byCode[graph.edgeByCode[g.edges[0]].from];
        label = { en: shortName(n.name) + ' blocked', kn: shortName(n.name_kn || n.name) + ' ಮುಚ್ಚಲಾಗಿದೆ' };
      }
      Object.defineProperty(f, '_label', { value: label, enumerable: false });
      return f;
    });
  }

  var NO_ROUTE_TEXT = {
    NO_PATH: {
      en: 'No route is available right now{factors}. Please ask staff at the department office or call campus security.',
      kn: 'ಈಗ ದಾರಿ ಲಭ್ಯವಿಲ್ಲ{factors}. ದಯವಿಟ್ಟು ವಿಭಾಗದ ಕಚೇರಿಯಲ್ಲಿ ಸಿಬ್ಬಂದಿಯನ್ನು ವಿಚಾರಿಸಿ ಅಥವಾ ಕ್ಯಾಂಪಸ್ ಭದ್ರತೆಗೆ ಕರೆ ಮಾಡಿ.'
    },
    NO_ACCESSIBLE_PATH: {
      en: 'No step-free route is available right now{factors}. Please ask staff at the department office or call campus security.',
      kn: 'ಈಗ ಮೆಟ್ಟಿಲು ಇಲ್ಲದ ದಾರಿ ಲಭ್ಯವಿಲ್ಲ{factors}. ದಯವಿಟ್ಟು ವಿಭಾಗದ ಕಚೇರಿಯಲ್ಲಿ ಸಿಬ್ಬಂದಿಯನ್ನು ವಿಚಾರಿಸಿ ಅಥವಾ ಕ್ಯಾಂಪಸ್ ಭದ್ರತೆಗೆ ಕರೆ ಮಾಡಿ.'
    },
    DESTINATION_BLOCKED: { en: '{dest} is closed because of a hazard.', kn: 'ಅಪಾಯದ ಕಾರಣ {dest} ಈಗ ಮುಚ್ಚಲಾಗಿದೆ.' },
    DESTINATION_BLOCKED_ANY: { en: 'Every place you asked for is closed because of a hazard.', kn: 'ನೀವು ಕೇಳಿದ ಎಲ್ಲಾ ಸ್ಥಳಗಳು ಅಪಾಯದ ಕಾರಣ ಈಗ ಮುಚ್ಚಲಾಗಿವೆ.' },
    ORIGIN_BLOCKED: { en: 'Your location is marked as a hazard. Press EMERGENCY EXIT.', kn: 'ನಿಮ್ಮ ಸ್ಥಳದಲ್ಲಿ ಅಪಾಯ ಗುರುತಿಸಲಾಗಿದೆ. ತುರ್ತು ನಿರ್ಗಮನ ಬಟನ್ ಒತ್ತಿ.' },
    DESTINATION_NOT_ACCESSIBLE: { en: '{dest} cannot be reached step-free.', kn: '{dest} ಅನ್ನು ಮೆಟ್ಟಿಲು ಇಲ್ಲದೆ ತಲುಪಲು ಸಾಧ್ಯವಿಲ್ಲ.' },
    DESTINATION_NOT_ACCESSIBLE_ANY: { en: 'None of the places you asked for can be reached step-free.', kn: 'ನೀವು ಕೇಳಿದ ಯಾವ ಸ್ಥಳವನ್ನೂ ಮೆಟ್ಟಿಲು ಇಲ್ಲದೆ ತಲುಪಲು ಸಾಧ್ಯವಿಲ್ಲ.' }
  };

  function noRouteMessage(reason, factors, destNode, isAny) {
    var key = reason;
    if (isAny && (reason === 'DESTINATION_BLOCKED' || reason === 'DESTINATION_NOT_ACCESSIBLE')) { key = reason + '_ANY'; }
    var t = NO_ROUTE_TEXT[key];
    // Several blocked segments of one staircase share a label; each label is named once.
    var once = function (xs) { return xs.filter(function (x, i) { return xs.indexOf(x) === i; }); };
    var fEn = factors.length ? ' (' + once(factors.map(function (f) { return f._label.en; })).join(', ') + ')' : '';
    var fKn = factors.length ? ' (' + once(factors.map(function (f) { return f._label.kn; })).join(', ') + ')' : '';
    return {
      en: t.en.replace('{factors}', fEn).replace('{dest}', destNode ? destName(destNode, 'en') : ''),
      kn: t.kn.replace('{factors}', fKn).replace('{dest}', destNode ? destName(destNode, 'kn') : '')
    };
  }

  function stateWithoutHazards(st) {
    return { bE: {}, bN: {}, densities: st.densities, raw: st.raw };
  }
  function stateWithoutCrowd(st) {
    return { bE: st.bE, bN: st.bN, densities: {}, raw: st.raw };
  }

  // ---------------------------------------------------------------- route (§4.7)

  function route(graph, request, state) {
    var req = request || {};
    var from = checkNode(graph, req.from, 'from');
    checkBuilding(graph, req);
    var profile = checkProfile(req.profile);
    if (req.avoid_crowds !== undefined && typeof req.avoid_crowds !== 'boolean') {
      throw new RouterError('VALIDATION_ERROR', 'avoid_crowds', 'avoid_crowds must be a boolean.');
    }
    var avoidCrowds = req.avoid_crowds === undefined ? true : req.avoid_crowds;
    var hasTo = req.to !== undefined && req.to !== null;
    var hasAny = req.to_any !== undefined && req.to_any !== null;
    if (hasTo === hasAny) { throw new RouterError('VALIDATION_ERROR', hasTo ? 'to_any' : 'to', 'Give exactly one of "to" or "to_any".'); }
    var targets;
    if (hasTo) { targets = [checkNode(graph, req.to, 'to').code]; }
    else {
      if (!Array.isArray(req.to_any) || req.to_any.length < 1 || req.to_any.length > 20) {
        throw new RouterError('VALIDATION_ERROR', 'to_any', 'to_any must list 1 to 20 node codes.');
      }
      targets = [];
      req.to_any.forEach(function (c) { var n = checkNode(graph, c, 'to_any'); if (targets.indexOf(n.code) < 0) { targets.push(n.code); } });
    }
    var st = normState(state);
    var echo = { building_id: graph.building_id, from: from.code };
    if (hasTo) { echo.to = targets[0]; } else { echo.to_any = targets.slice(); }
    echo.profile = profile; echo.avoid_crowds = avoidCrowds;
    var base = { request: echo };

    if (hasTo && targets[0] === from.code) {
      var body0 = buildRouteBody(graph, { nodes: [from.code], edges: [] }, { profile: profile, st: st, final: 'ARRIVE', cost: 0, distance: 0 });
      return finishRoute(graph, st, base, from, [from.code], body0, null, []);
    }

    var tree = shortestTree(graph, st, { origin: from.code, profile: profile, emergency: false, avoidCrowds: avoidCrowds });
    var cmp = candidateCmp(graph, tree);
    var reachable = targets.filter(function (c) { return tree.dist[c] !== undefined && c !== from.code; });
    if (!hasTo && targets.indexOf(from.code) >= 0) { reachable.push(from.code); tree.dist[from.code] = 0; tree.len[from.code] = 0; }
    reachable.sort(cmp);
    var candidates = null;
    if (!hasTo) {
      candidates = reachable.map(function (c) { return { code: c, cost: round2(tree.dist[c]), distance_m: round1(tree.len[c]), reachable: true }; })
        .concat(targets.filter(function (c) { return reachable.indexOf(c) < 0; }).sort(cmpStr)
          .map(function (c) { return { code: c, cost: null, distance_m: null, reachable: false }; }));
    }
    if (!reachable.length) {
      return noRoute(graph, st, req, echo, from, targets, profile, avoidCrowds, hasTo, candidates);
    }
    var winner = reachable[0];
    var path = winner === from.code ? { nodes: [from.code], edges: [] } : readPath(tree, winner);
    var body = buildRouteBody(graph, path, { profile: profile, st: st, final: 'ARRIVE', cost: tree.dist[winner], distance: tree.len[winner] });

    var warnings = [];
    if (body.crowd.max_density >= 0.70) { warnings.push('CROWD_HEAVY_ON_ROUTE'); }
    else if (body.crowd.max_density >= 0.40) { warnings.push('CROWD_MODERATE_ON_ROUTE'); }
    var anyDensity = avoidCrowds && Object.keys(st.densities).some(function (k) { return (st.densities[k] || 0) > 0; });
    if (anyDensity && path.edges.length) {
      var free = shortestTree(graph, stateWithoutCrowd(st), { origin: from.code, profile: profile, emergency: false, avoidCrowds: avoidCrowds });
      var freeReach = targets.filter(function (c) { return free.dist[c] !== undefined; }).sort(candidateCmp(graph, free));
      if (freeReach.length) {
        var freePath = readPath(free, freeReach[0]);
        if (freePath.nodes.join('|') !== path.nodes.join('|') || freePath.edges.join('|') !== path.edges.join('|')) {
          warnings.push('CROWD_DETOUR');
          body.crowd.avoided_feeds = avoidedFeeds(graph, st, path.edges, freePath.edges);
        }
      }
    }
    if (!body.crowd.avoided_feeds) { body.crowd.avoided_feeds = []; }
    if (st.raw.incident_active) { warnings.push('LIVE_INCIDENT_ACTIVE'); }
    if (st.raw.stale) { warnings.push('STATE_STALE'); }
    return finishRoute(graph, st, base, graph.byCode[winner], targets, body, candidates, warnings);
  }

  function finishRoute(graph, st, base, dest, targets, body, candidates, warnings) {
    var crowd = body.crowd;
    var orderedCrowd = {
      level: crowd.level, max_density: crowd.max_density, max_feed: crowd.max_feed, delay_factor: crowd.delay_factor,
      feeds_on_route: crowd.feeds_on_route, avoided_feeds: crowd.avoided_feeds || []
    };
    body.crowd = orderedCrowd;
    return {
      status: 'OK',
      request: base.request,
      destination: { code: dest.code, name: dest.name, name_kn: dest.name_kn, floor: dest.floor, room_no: dest.room_no },
      route: body,
      candidates: candidates,
      warnings: warnings,
      effective_state: effectiveState(graph, st),
      router_version: VERSION
    };
  }

  function noRoute(graph, st, req, echo, from, targets, profile, avoidCrowds, hasTo, candidates) {
    var reason;
    var destNode = hasTo ? graph.byCode[targets[0]] : null;
    if (st.bN[from.code]) { reason = 'ORIGIN_BLOCKED'; }
    else if (targets.every(function (c) { return st.bN[c]; })) { reason = 'DESTINATION_BLOCKED'; }
    else if (profile === 'accessible' && targets.every(function (c) { return !graph.byCode[c].is_accessible; })) { reason = 'DESTINATION_NOT_ACCESSIBLE'; }
    else if (profile === 'accessible') {
      var stdTree = shortestTree(graph, st, { origin: from.code, profile: 'standard', emergency: false, avoidCrowds: avoidCrowds });
      reason = targets.some(function (c) { return stdTree.dist[c] !== undefined; }) ? 'NO_ACCESSIBLE_PATH' : 'NO_PATH';
    } else { reason = 'NO_PATH'; }

    var factors = [];
    if (Object.keys(st.bE).length || Object.keys(st.bN).length) {
      var free = shortestTree(graph, stateWithoutHazards(st), { origin: from.code, profile: profile, emergency: false, avoidCrowds: avoidCrowds });
      var freeReach = targets.filter(function (c) { return free.dist[c] !== undefined && c !== from.code; }).sort(candidateCmp(graph, free));
      if (freeReach.length) { factors = blockingFactors(graph, st, readPath(free, freeReach[0])); }
    }
    var msg = noRouteMessage(reason, factors, destNode, !hasTo);
    var out = { status: 'NO_ROUTE', reason: reason, message_en: msg.en, message_kn: msg.kn };
    if (factors.length) { out.blocking_factors = factors; }
    out.request = { from: echo.from };
    if (hasTo) { out.request.to = echo.to; } else { out.request.to_any = echo.to_any; }
    out.request.profile = profile; out.request.avoid_crowds = avoidCrowds;
    if (candidates) { out.candidates = candidates; }
    out.router_version = VERSION;
    return out;
  }

  // ---------------------------------------------------------------- evacuation (§7)

  var ADVISORIES = [
    { code: 'NO_LIFTS', text_en: 'Do not use the lifts.', text_kn: 'ಲಿಫ್ಟ್ ಬಳಸಬೇಡಿ.' },
    { code: 'WALK', text_en: 'Walk quickly — do not run.', text_kn: 'ಓಡಬೇಡಿ, ವೇಗವಾಗಿ ನಡೆಯಿರಿ.' },
    { code: 'CLOSE_DOORS', text_en: 'Close doors behind you.', text_kn: 'ಹಿಂದಿನ ಬಾಗಿಲುಗಳನ್ನು ಮುಚ್ಚಿ.' },
    { code: 'STAY_LOW', text_en: 'If there is smoke, stay low.', text_kn: 'ಹೊಗೆ ಇದ್ದರೆ ತಗ್ಗಿ ನಡೆಯಿರಿ.' },
    { code: 'ASSEMBLY', text_en: 'Go to the assembly point and do not re-enter the building.', text_kn: 'ಒಟ್ಟುಗೂಡುವ ಸ್ಥಳಕ್ಕೆ ಹೋಗಿ; ಮತ್ತೆ ಒಳಗೆ ಬರಬೇಡಿ.' }
  ];

  function protocolFor(mode, refuge) {
    if (mode === 'REFUGE') {
      var en = refuge.name; var kn = refuge.name_kn || refuge.name;
      return {
        mode: 'REFUGE',
        title_en: 'Go to the refuge area and wait for rescue',
        title_kn: 'ಆಶ್ರಯ ಪ್ರದೇಶಕ್ಕೆ ಹೋಗಿ ರಕ್ಷಣೆಗಾಗಿ ಕಾಯಿರಿ',
        steps_en: [
          'Go to ' + en + ' now. Do not use the lift.',
          'Wait inside the marked zone, clear of the walkway. If smoke reaches you, cover your nose and mouth with cloth and stay low.',
          'Tap SOS so the Campus Rescue Team knows you are there. Call 112 if you can.',
          'Stay where rescuers can see you and signal to them (wave a cloth, use the phone torch).',
          'Wait for the rescue team.'
        ],
        steps_kn: [
          kn + ' — ಈಗಲೇ ಅಲ್ಲಿಗೆ ಹೋಗಿ. ಲಿಫ್ಟ್ ಬಳಸಬೇಡಿ.',
          'ಗುರುತಿಸಿದ ಸ್ಥಳದೊಳಗೆ, ನಡೆದಾರಿಯಿಂದ ದೂರ ಕಾಯಿರಿ. ಹೊಗೆ ಬಂದರೆ ಬಟ್ಟೆಯಿಂದ ಮೂಗು ಮತ್ತು ಬಾಯಿ ಮುಚ್ಚಿ, ಕೆಳಗೆ ಬಾಗಿ ಇರಿ.',
          'ನೀವು ಅಲ್ಲಿದ್ದೀರಿ ಎಂದು ರಕ್ಷಣಾ ತಂಡಕ್ಕೆ ತಿಳಿಸಲು SOS ಒತ್ತಿ. ಸಾಧ್ಯವಾದರೆ 112 ಗೆ ಕರೆ ಮಾಡಿ.',
          'ರಕ್ಷಕರಿಗೆ ಕಾಣುವಂತೆ ಇದ್ದು ಸಂಕೇತ ನೀಡಿ (ಬಟ್ಟೆ ಅಲ್ಲಾಡಿಸಿ, ಫೋನ್ ಟಾರ್ಚ್ ಬಳಸಿ).',
          'ರಕ್ಷಣಾ ತಂಡ ಬರುವವರೆಗೆ ಕಾಯಿರಿ.'
        ]
      };
    }
    return {
      mode: 'IN_PLACE',
      title_en: 'Shelter in place',
      title_kn: 'ಇರುವ ಸ್ಥಳದಲ್ಲೇ ಸುರಕ್ಷಿತವಾಗಿರಿ',
      steps_en: [
        'Stay in this room and close the door. Do not open it if it feels hot.',
        'Block the gap under the door with cloth (wet, if possible).',
        'If there is smoke, stay low near the floor.',
        'Tap SOS to send your exact location. Call 112 (Fire: 101).',
        'Signal from a window (wave a cloth, use the phone torch). On the ground floor, leave through a window only if it is safe.'
      ],
      steps_kn: [
        'ಈ ಕೊಠಡಿಯಲ್ಲೇ ಇರಿ, ಬಾಗಿಲು ಮುಚ್ಚಿ. ಬಾಗಿಲು ಬಿಸಿಯಾಗಿದ್ದರೆ ತೆರೆಯಬೇಡಿ.',
        'ಬಾಗಿಲಿನ ಕೆಳಗಿನ ಸಂದನ್ನು ಬಟ್ಟೆಯಿಂದ ಮುಚ್ಚಿ (ಸಾಧ್ಯವಾದರೆ ಒದ್ದೆ ಬಟ್ಟೆ).',
        'ಹೊಗೆ ಇದ್ದರೆ ನೆಲದ ಹತ್ತಿರ ತಗ್ಗಿ ಇರಿ.',
        'ನಿಮ್ಮ ಸ್ಥಳವನ್ನು ಕಳುಹಿಸಲು SOS ಒತ್ತಿ. 112 (ಅಗ್ನಿಶಾಮಕ: 101) ಗೆ ಕರೆ ಮಾಡಿ.',
        'ಕಿಟಕಿಯಿಂದ ಸಂಕೇತ ನೀಡಿ (ಬಟ್ಟೆ ಅಲ್ಲಾಡಿಸಿ, ಫೋನ್ ಟಾರ್ಚ್ ಬಳಸಿ). ನೆಲ ಮಹಡಿಯಲ್ಲಿ ಸುರಕ್ಷಿತವಾಗಿದ್ದರೆ ಮಾತ್ರ ಕಿಟಕಿಯ ಮೂಲಕ ಹೊರಬನ್ನಿ.'
      ]
    };
  }

  function evacuate(graph, request, state) {
    var req = request || {};
    var from = checkNode(graph, req.from, 'from');
    checkBuilding(graph, req);
    var profile = checkProfile(req.profile);
    var st = normState(state);
    var echo = { building_id: graph.building_id, from: from.code, profile: profile };
    var accessible = profile === 'accessible';
    var isExitOk = function (n) { return n.is_exit && !st.bN[n.code] && (!accessible || n.is_accessible); };

    var tree = shortestTree(graph, st, { origin: from.code, profile: profile, emergency: true, avoidCrowds: true });
    var cmp = candidateCmp(graph, tree);
    var exits = graph.nodes.filter(function (n) { return isExitOk(n) && n.code !== from.code && tree.dist[n.code] !== undefined; })
      .map(function (n) { return n.code; }).sort(cmp);

    if (isExitOk(from) || exits.length) {
      var exitCode = isExitOk(from) ? from.code : exits[0];
      var path = exitCode === from.code ? { nodes: [from.code], edges: [] } : readPath(tree, exitCode);
      var body = buildRouteBody(graph, path, {
        profile: profile, st: st, final: 'EXIT_BUILDING',
        cost: exitCode === from.code ? 0 : tree.dist[exitCode], distance: exitCode === from.code ? 0 : tree.len[exitCode]
      });
      body.crowd.avoided_feeds = [];
      var ex = graph.byCode[exitCode];
      return {
        status: 'SAFE_ROUTE',
        request: echo,
        exit: { code: ex.code, name: ex.name, name_kn: ex.name_kn, is_accessible: ex.is_accessible },
        route: body,
        advisories: ADVISORIES.map(function (a) { return { code: a.code, text_en: a.text_en, text_kn: a.text_kn }; }),
        assembly_point: graph.assembly_point,
        sos_recommended: false,
        effective_state: effectiveState(graph, st),
        router_version: VERSION
      };
    }

    var reason = 'ALL_EXITS_BLOCKED';
    if (accessible) {
      var stdTree = shortestTree(graph, st, { origin: from.code, profile: 'standard', emergency: true, avoidCrowds: true });
      var anyExit = graph.nodes.some(function (n) {
        return n.is_exit && !st.bN[n.code] && (n.code === from.code || stdTree.dist[n.code] !== undefined);
      });
      if (anyExit) { reason = 'NO_ACCESSIBLE_EXIT'; }
    }
    var refuges = graph.nodes.filter(function (n) {
      return n.is_refuge && !st.bN[n.code] && (!accessible || n.is_accessible) && n.code !== from.code && tree.dist[n.code] !== undefined;
    }).map(function (n) { return n.code; }).sort(cmp);

    var shelter; var routeBody = null; var sosNode;
    if (from.is_refuge) {
      routeBody = buildRouteBody(graph, { nodes: [from.code], edges: [] }, { profile: profile, st: st, final: 'ENTER_REFUGE', cost: 0, distance: 0 });
      shelter = from;
    } else if (refuges.length) {
      var rp = readPath(tree, refuges[0]);
      routeBody = buildRouteBody(graph, rp, { profile: profile, st: st, final: 'ENTER_REFUGE', cost: tree.dist[refuges[0]], distance: tree.len[refuges[0]] });
      shelter = graph.byCode[refuges[0]];
    }
    var out = { status: 'NO_SAFE_ROUTE', reason: reason, request: echo };
    if (shelter) {
      routeBody.crowd.avoided_feeds = [];
      out.shelter = { mode: 'REFUGE', code: shelter.code, name: shelter.name, name_kn: shelter.name_kn, floor: shelter.floor };
      out.route = routeBody;
      out.protocol = protocolFor('REFUGE', shelter);
      sosNode = shelter.code;
    } else {
      out.shelter = { mode: 'IN_PLACE', code: from.code, name: from.name, name_kn: from.name_kn, floor: from.floor };
      out.route = null;
      out.protocol = protocolFor('IN_PLACE', from);
      sosNode = from.code;
    }
    out.sos_recommended = true;
    out.sos_prefill = { source: 'NO_SAFE_ROUTE', node_code: sosNode, needs: accessible ? ['WHEELCHAIR'] : [] };
    out.effective_state = effectiveState(graph, st);
    out.router_version = VERSION;
    return out;
  }

  // ---------------------------------------------------------------- nearest, pathCost, shouldReroute (§9)

  function nearest(graph, from, candidateCodes, profile, state) {
    var origin = checkNode(graph, from, 'from');
    var prof = checkProfile(profile);
    var st = normState(state);
    var codes = [];
    (candidateCodes || []).forEach(function (c) { if (graph.byCode[c] && codes.indexOf(c) < 0) { codes.push(c); } });
    var tree = shortestTree(graph, st, { origin: origin.code, profile: prof, emergency: false, avoidCrowds: true });
    var reach = codes.filter(function (c) { return tree.dist[c] !== undefined; }).sort(candidateCmp(graph, tree));
    return reach.map(function (c) { return { code: c, cost: round2(tree.dist[c]), distance_m: round1(tree.len[c]), reachable: true }; })
      .concat(codes.filter(function (c) { return reach.indexOf(c) < 0; }).sort(cmpStr)
        .map(function (c) { return { code: c, cost: null, distance_m: null, reachable: false }; }));
  }

  function pathCost(graph, path, request, state) {
    var req = request || {};
    var profile = checkProfile(req.profile);
    var avoidCrowds = req.avoid_crowds === undefined ? true : !!req.avoid_crowds;
    var emergency = req.mode === 'emergency';
    var st = normState(state);
    var nodes = (path && path.nodes) || []; var edges = (path && path.edges) || [];
    var fail = function (at) { return { valid: false, cost: null, distance_m: null, invalid_at: at }; };
    if (!nodes.length) { return fail(null); }
    if (edges.length !== nodes.length - 1) { return fail(nodes[0]); }
    var origin = nodes[0];
    var opt = { origin: origin, profile: profile, emergency: emergency };
    var cost = 0; var dist = 0;
    for (var i = 0; i < edges.length; i++) {
      var u = graph.byCode[nodes[i]]; var v = graph.byCode[nodes[i + 1]]; var e = graph.edgeByCode[edges[i]];
      if (!u) { return fail(nodes[i]); }
      if (!v) { return fail(nodes[i + 1]); }
      if (!e) { return fail(edges[i]); }
      if (!((e.from === u.code && e.to === v.code) || (e.to === u.code && e.from === v.code))) { return fail(e.code); }
      if (i > 0 && !u.is_transit) { return fail(u.code); }
      if (st.bN[u.code] && !(emergency && u.code === origin)) { return fail(u.code); }
      if (st.bE[e.code]) { return fail(e.code); }
      if (st.bN[v.code]) { return fail(v.code); }
      if (!arcFeasible(graph, st, opt, u, v, e)) {
        if (profile === 'accessible' && !u.is_accessible) { return fail(u.code); }
        if (profile === 'accessible' && !v.is_accessible) { return fail(v.code); }
        return fail(e.code);
      }
      cost += weightOf(graph, st, e, avoidCrowds);
      dist += e.distance_m;
    }
    if (st.bN[origin] && !emergency && edges.length) { return fail(origin); }
    return { valid: true, cost: round2(cost), distance_m: round1(dist), invalid_at: null };
  }

  function shouldReroute(graph, active, next, request, state) {
    var cur = pathCost(graph, active || {}, request, state);
    var activeStatus = active && active.status;
    var nextStatus = next && next.status;
    if (nextStatus !== activeStatus) {
      return { reroute: true, reason: 'STATUS', element: null, feed: null, current: cur };
    }
    var nextRoute = next && next.route;
    if (!nextRoute) { return { reroute: false, reason: null, element: null, feed: null, current: cur }; }
    if (!cur.valid) {
      return { reroute: true, reason: 'BLOCKED', element: cur.invalid_at, feed: null, current: cur };
    }
    var samePath = active.nodes && nextRoute.nodes && active.nodes.join('|') === nextRoute.nodes.join('|') &&
      (active.edges || []).join('|') === (nextRoute.edges || []).join('|');
    if (!samePath && nextRoute.cost <= cur.cost - Math.max(2.0, 0.03 * cur.cost)) {
      var st = normState(state);
      var best = null; var bestRho = 0;
      (active.edges || []).forEach(function (c) {
        var e = graph.edgeByCode[c];
        if (!e || !e.cctv) { return; }
        var r = clamp01(st.densities[e.cctv] || 0);
        if (r > bestRho || (r === bestRho && r > 0 && best !== null && e.cctv < best)) { bestRho = r; best = e.cctv; }
      });
      if (best && bestRho > 0) { return { reroute: true, reason: 'CROWD', element: null, feed: best, current: cur }; }
      return { reroute: true, reason: 'FASTER', element: null, feed: null, current: cur };
    }
    return { reroute: false, reason: null, element: null, feed: null, current: cur };
  }

  return {
    version: VERSION,
    createGraph: createGraph,
    mergeState: mergeState,
    route: route,
    evacuate: evacuate,
    nearest: nearest,
    pathCost: pathCost,
    shouldReroute: shouldReroute,
    crowdLevel: crowdLevel,
    RouterError: RouterError
  };
}));
