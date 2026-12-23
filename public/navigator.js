/*
 * Navigator (docs/05 §6–§8, docs/04 §7–§10, docs/02 §4): state store, SVG map, search, start handling,
 * route and step UI, emergency mode, SOS, banners, polling and the on-device routing fallback.
 */
(function () {
  'use strict';

  var BW = window.BW;
  var R = window.WayfindingRouter;
  var VI = window.VoiceIntent;
  if (!BW || !R || !VI) { return; }

  // ================================================================ constants

  var QR_AGE_MS = 10 * 60 * 1000;
  var LONG_PRESS_MS = 500;
  var DRAG_PX = 6;
  var DOUBLE_TAP_MS = 300;
  var ZOOM_MAX = 10;
  var POLL_MS = 10000;
  var POLL_EMERGENCY_MS = 2000;
  var POLL_BACKOFF = [10000, 20000, 40000, 60000];
  var POLL_EMERGENCY_RETRY_MS = 5000;
  var RECOMPUTE_DEBOUNCE_MS = 300;
  var SOS_RETRY_MS = 15000;
  var SOS_QUEUE_KEY = 'bw.sosQueue';
  var PEEK_PX = 136;
  var MODE_COLOR = { standard: '#1D4ED8', accessible: '#0F766E', evac: '#15803D', refuge: '#B45309' };
  // Deep shades for the 10 px route casing (docs/05 §8.7).
  var CASING = { '#1D4ED8': '#1E3A8A', '#0F766E': '#134E4A', '#15803D': '#14532D', '#B45309': '#7C2D12' };
  var STEP_ICON = {
    DEPART: 'locate', CONTINUE: 'straight', TURN_LEFT: 'turn-left', TURN_RIGHT: 'turn-right', U_TURN: 'u-turn',
    STAIRS_UP: 'stairs-up', STAIRS_DOWN: 'stairs-down', LIFT_UP: 'lift', LIFT_DOWN: 'lift',
    ARRIVE: 'flag-arrive', EXIT_BUILDING: 'exit-run', ENTER_REFUGE: 'refuge-shield'
  };
  var TYPE_ICON = {
    ENTRANCE: 'exit-run', EXIT: 'exit-run', LOBBY: 'locate', CORRIDOR: 'straight', STAIRS: 'stairs-up', LIFT: 'lift',
    RAMP: 'ramp', AMENITY: 'wc', REFUGE: 'refuge-shield', LAB: 'layers', CLASSROOM: 'layers', OFFICE: 'layers',
    HALL: 'layers', LIBRARY: 'layers'
  };
  var ROOM_TYPES = { LAB: true, CLASSROOM: true, OFFICE: true, HALL: true, LIBRARY: true, AMENITY: true, REFUGE: true };
  var C = BW.COLORS;
  var SVG_NS = 'http://www.w3.org/2000/svg';

  // ================================================================ store (docs/02 §4.2)

  function createStore(initial) {
    var state = initial;
    var subs = [];
    return {
      get: function () { return state; },
      dispatch: function (patch) {
        var prev = state;
        var p = typeof patch === 'function' ? patch(state) : patch;
        if (!p) { return; }
        state = Object.assign({}, state, p);
        subs.slice().forEach(function (fn) { fn(state, prev); });
      },
      subscribe: function (fn) { subs.push(fn); return function () { subs = subs.filter(function (f) { return f !== fn; }); }; }
    };
  }

  function emptyLive() {
    return { state_version: 0, densities: {}, blocked_edges: [], blocked_nodes: [], hazards: [], feeds: [], incident: null, stale: false, fetchedAt: null, db_mode: null };
  }
  function emptySim() { return { densities: {}, blocked_edges: [], blocked_nodes: [], types: {} }; }

  var store = createStore({
    building_id: null, payload: null, graph: null, graphVersion: null, index: null, kb: null, config: null,
    floor: null,
    start: null,
    destination: null,
    pending: null,
    selected: null,
    profile: 'standard',
    avoidCrowds: true,
    emergency: false,
    route: null,
    routeKind: null,
    routeSource: null,
    routeStale: false,
    routing: false,
    routeError: null,
    live: emptyLive(),
    sim: emptySim(),
    scope: 'simulation',
    adminKeyPresent: false,
    audio: false,
    buildings: [],
    defaultBuilding: null,
    plat: { staff: [], overrides: {}, timetable: null, announcements: [], assets: [] },
    ui: {
      sheet: 'peek', drawerOpen: false, voiceOpen: false, stepIndex: 0, stepMode: false, stepsOpen: false,
      picking: false, editHazards: false, demo: false, sosOpen: false, sosSource: null, emergencyPicker: false,
      arrived: false, webcamChip: null, lang: BW.lang, safety: false, assetCard: null, compareAlt: false, bldMenu: false, noticeOpen: null
    },
    net: { online: navigator.onLine !== false, failures: 0, apiHealthy: true, dbMode: null }
  });

  function S() { return store.get(); }
  function ui(patch) { store.dispatch(function (s) { return { ui: Object.assign({}, s.ui, patch) }; }); }

  // ================================================================ small helpers

  function $(id) { return document.getElementById(id); }
  function tr(key, vars) { return BW.tr(key, vars); }
  function lang() { return BW.lang; }
  function nodeOf(code) { var g = S().graph; return g && code ? g.byCode[code] || null : null; }
  function payloadNode(code) {
    var p = S().payload;
    if (!p || !code) { return null; }
    for (var i = 0; i < p.nodes.length; i++) { if (p.nodes[i].code === code) { return p.nodes[i]; } }
    return null;
  }
  function floorOf(code) {
    var p = S().payload;
    if (!p) { return null; }
    for (var i = 0; i < p.floors.length; i++) { if (p.floors[i].floor_code === code) { return p.floors[i]; } }
    return null;
  }
  function floorsSorted() {
    var p = S().payload;
    return p ? p.floors.slice().sort(function (a, b) { return a.level_index - b.level_index; }) : [];
  }
  function floorName(code) { return BW.floorLabel(floorOf(code), lang()); }
  function floorShort(code) { var f = floorOf(code); return f ? f.short_label : code; }
  function overrideName(code) {
    var o = S().plat.overrides[code];
    if (!o) { return null; }
    return (lang() === 'kn' && o.display_name_kn) || o.display_name || null;
  }
  function nodeName(code) { var on = overrideName(code); if (on) { return on; } var n = payloadNode(code); return n ? BW.nodeName(n, lang()) : code; }
  function placeName(code) { var on = overrideName(code); if (on) { return on; } var n = payloadNode(code); return n ? VI.placeName(n, lang()) : code; }
  function shortName(code) { var n = payloadNode(code); return n ? VI.shortName(BW.nodeName(n, lang())) : code; }
  function edgeOf(code) { var g = S().graph; return g ? g.edgeByCode[code] || null : null; }
  function effectiveState() { var s = S(); return R.mergeState(s.live, s.sim); }
  function isMobile() { return window.innerWidth < 900; }
  // Plan frame (buildings.viewbox): the portrait rotation turns about it (docs/05 §8.6).
  function frameH() { var p = S().payload; return p && p.building.viewbox ? Number(p.building.viewbox[3]) : 520; }
  // Portrait rotation only when it fits the plan at least 10 % larger than upright (docs/05 §8.6).
  function isPortrait() {
    if (!isMobile() || !(window.matchMedia && window.matchMedia('(orientation: portrait)').matches)) { return false; }
    var p = S().payload;
    if (!p || !map.el || !map.el.clientWidth) { return false; }
    var f = p.floors.filter(function (x) { return x.floor_code === p.building.default_floor; })[0] || p.floors[0];
    var xs = f.plan.outline.map(function (q) { return q[0]; }); var ys = f.plan.outline.map(function (q) { return q[1]; });
    var bw = Math.max.apply(null, xs) - Math.min.apply(null, xs) + 88; var bh = Math.max.apply(null, ys) - Math.min.apply(null, ys) + 88;
    var ins = mapInsets();
    var aw = Math.max(60, map.el.clientWidth - ins.l - ins.r); var ah = Math.max(60, map.el.clientHeight - ins.t - ins.b);
    var upright = Math.min(aw / bw, ah / bh); var rotated = Math.min(aw / bh, ah / bw);
    return rotated >= upright * 1.1;
  }
  function reducedMotion() { return BW.reducedMotion(); }
  function round(n) { return Math.round(Number(n) || 0); }
  function clamp(v, lo, hi) { return Math.max(lo, Math.min(hi, v)); }
  function uniq(list) { var seen = {}; return list.filter(function (x) { if (seen[x]) { return false; } seen[x] = true; return true; }); }
  function sameList(a, b) { return (a || []).join('|') === (b || []).join('|'); }
  function svgEl(tag, attrs, children) { return BW.svg(tag, attrs, children); }

  function announce(text, assertive) {
    var el = $(assertive ? 'live-assertive' : 'live-polite');
    if (!el || !text) { return; }
    el.textContent = '';
    window.setTimeout(function () { el.textContent = text; }, 40);
  }

  function minutesSince(ts) { return Math.floor((Date.now() - ts) / 60000); }
  function startAged(start) { return !!(start && start.verified && start.verifiedAt && Date.now() - start.verifiedAt > QR_AGE_MS); }

  function feedName(code) {
    var p = S().payload;
    var f = p ? p.cctv_feeds.filter(function (x) { return x.feed_code === code; })[0] : null;
    if (!f) { return code; }
    var nm = lang() === 'kn' && f.name_kn ? f.name_kn : f.name;
    return String(nm).replace(/\s*\([^()]*\)\s*$/, '').trim();
  }

  // Name of a blockable element: a node's short form, or "connector, floor to floor" for stairs and lifts.
  function elementName(code) {
    var n = payloadNode(code);
    if (n) { return shortName(code); }
    var e = edgeOf(code);
    if (!e) { return code; }
    var a = nodeOf(e.from); var b = nodeOf(e.to);
    if (e.type === 'STAIRS' || e.type === 'LIFT') {
      return tr('element.flight', { name: connectorName(e.from), a: floorName(a.floor), b: floorName(b.floor) });
    }
    return tr('element.edge', { a: shortName(e.from), b: shortName(e.to) });
  }

  function connectorName(code) {
    var n = payloadNode(code);
    if (!n) { return code; }
    if (n.type === 'LIFT') { return tr('chip.lift'); }
    return VI.shortName(BW.nodeName(n, lang())).replace(/\s+-\s+.*$/, '');
  }

  // Short label of a stair or lift for map chips ("Central Staircase", "Lift").
  function connectorShort(code) {
    var n = payloadNode(code);
    if (!n) { return code; }
    if (n.type === 'LIFT') { return tr('chip.lift'); }
    var f = floorOf(n.floor);
    var st = f && f.plan && (f.plan.stairs || []).filter(function (x) { return x.node === code; })[0];
    // A CAD stair label is a printed caption ("staircase A2d · 18.98 m²"), not a short name (docs/05 §8.7).
    if (st && st.label && f.plan.schema !== 'bw-plan/2' && lang() !== 'kn') { return st.label; }
    return connectorName(code);
  }

  function routeColor(s) {
    if (s.routeKind === 'evac') {
      return s.route && s.route.status === 'NO_SAFE_ROUTE' ? MODE_COLOR.refuge : MODE_COLOR.evac;
    }
    if (s.routeKind === 'preview') { return MODE_COLOR.evac; }
    return s.profile === 'accessible' ? MODE_COLOR.accessible : MODE_COLOR.standard;
  }

  function activeRoute(s) { return s.route && s.route.route ? s.route.route : null; }
  function instructions(s) { var r = activeRoute(s); return r && r.instructions ? r.instructions : []; }

  function destinationCode(s) {
    if (!s.route) { return s.destination && s.destination.code ? s.destination.code : null; }
    if (s.routeKind === 'evac' || s.routeKind === 'preview') {
      if (s.route.status === 'SAFE_ROUTE') { return s.route.exit ? s.route.exit.code : null; }
      if (s.route.status === 'NO_SAFE_ROUTE') { return s.route.shelter ? s.route.shelter.code : null; }
      return null;
    }
    return s.route.destination ? s.route.destination.code : null;
  }

  function viaText(route) {
    var fc = route && route.floor_changes && route.floor_changes[0];
    if (!fc) { return ''; }
    if (fc.via === 'LIFT') { return tr('chip.lift'); }
    return lang() === 'kn' && fc.connector_kn ? fc.connector_kn : fc.connector;
  }

  function stepText(ins) { return ins ? (lang() === 'kn' ? ins.text_kn || ins.text_en : ins.text_en) : ''; }

  function telHref(num) { return 'tel:' + String(num).replace(/[^0-9+]/g, ''); }

  function setThemeColor(color) {
    var meta = document.querySelector('meta[name="theme-color"]');
    if (meta) { meta.setAttribute('content', color); }
  }

  // ================================================================ map renderer (docs/05 §8, docs/02 §4.3)

  var EN_FONT = 'Public Sans, system-ui, sans-serif';
  var KN_FONT = 'Noto Sans Kannada, Public Sans, system-ui, sans-serif';

  var map = {
    el: null, svg: null, floor: null, cache: {}, view: null, fitView: null, ppu: 1, portrait: false,
    pointers: {}, gesture: null, lastTap: 0, lastTapPt: null, longTimer: 0, scaleRaf: 0,
    widths: {}, routeKey: null, chev: { raf: 0, phase: 0, last: 0, polys: [] }, chipBoxes: [], fixtures: {}, tapTimer: 0, scaleZoom: false
  };

  function toView(x, y) { return map.portrait ? [frameH() - y, x] : [x, y]; }
  function viewToPlan(vx, vy) { return map.portrait ? [vy, frameH() - vx] : [vx, vy]; }

  function outlineBounds(floorCode) {
    var f = floorOf(floorCode);
    var pts = f.plan.outline.map(function (p) { return toView(p[0], p[1]); });
    var xs = pts.map(function (p) { return p[0]; });
    var ys = pts.map(function (p) { return p[1]; });
    var x0 = Math.min.apply(null, xs); var y0 = Math.min.apply(null, ys);
    return { x: x0, y: y0, w: Math.max.apply(null, xs) - x0, h: Math.max.apply(null, ys) - y0 };
  }

  function fitBounds(floorCode) {
    var b = outlineBounds(floorCode);
    var m = 44;
    return { x: b.x - m, y: b.y - m, w: b.w + 2 * m, h: b.h + 2 * m };
  }

  // Unobstructed canvas for fitting (docs/05 §7.3.5): the floor switcher and controls on the right, the compass and
  // scale bar at the bottom, and on mobile the search bar, banners and the peek sheet.
  function mapInsets() {
    var rb = $('map-ribbons');
    var rh = rb && rb.childNodes.length ? rb.offsetHeight + 8 : 0;
    // The building pill and badges column at the top-left (docs/05 §14.5) keeps the plan clear of it when fitting.
    var ml = document.querySelector('.map-left');
    var mh = ml && ml.offsetHeight ? ml.offsetHeight + 12 : 0;
    if (!isMobile()) { return { t: Math.max(12 + rh + 12, 16 + mh), r: 96, b: 88, l: 24 }; }
    var sb = $('searchbar').getBoundingClientRect();
    var mapTop = map.el.getBoundingClientRect().top;
    var bn = $('banners');
    var bh = bn && bn.childNodes.length ? bn.offsetHeight + 8 : 0;
    var strips = $('nav-strips');
    var sh = strips && strips.offsetHeight ? strips.offsetHeight + 8 : 0;
    return { t: Math.max(64, sb.bottom - mapTop + 12) + bh + sh + Math.max(rh, mh), r: 72, b: PEEK_PX + 76, l: 12 };
  }

  function visibleInsets() {
    var ins = mapInsets();
    if (isMobile()) {
      // The compass, scale bar and mic sit just above the peek sheet whatever the sheet height.
      ins.b = Math.max(sheetHeightPx() + 12, PEEK_PX + 76);
    }
    else {
      var card = $('step-card');
      if (card && !card.hidden) { ins.b = Math.max(ins.b, card.offsetHeight + 32); }
    }
    return ins;
  }

  function computeFit() {
    var W = map.el.clientWidth; var H = map.el.clientHeight;
    if (!W || !H || !map.floor) { return null; }
    var b = fitBounds(map.floor);
    // Desktop: the whole floor fits clear of the step card too (docs/05 §7.2); phones fit above the peek sheet.
    var ins = isMobile() ? mapInsets() : visibleInsets();
    var aw = Math.max(60, W - ins.l - ins.r); var ah = Math.max(60, H - ins.t - ins.b);
    var s = Math.min(aw / b.w, ah / b.h);
    return { x: b.x - ins.l / s - (aw / s - b.w) / 2, y: b.y - ins.t / s - (ah / s - b.h) / 2, w: W / s, h: H / s };
  }

  function clampView(v) {
    var fit = map.fitView;
    var z = clamp(fit.w / v.w, 1, ZOOM_MAX);
    var w = fit.w / z; var h = fit.h / z;
    var cx = v.x + v.w / 2; var cy = v.y + v.h / 2;
    var out = { x: cx - w / 2, y: cy - h / 2, w: w, h: h };
    var b = outlineBounds(map.floor);
    var kx = 0.25 * Math.min(b.w, w); var ky = 0.25 * Math.min(b.h, h);
    out.x = clamp(out.x, b.x + kx - w, b.x + b.w - kx);
    out.y = clamp(out.y, b.y + ky - h, b.y + b.h - ky);
    return out;
  }

  function applyView(v) {
    if (!map.svg || !map.fitView) { return; }
    map.view = clampView(v);
    var vb = map.view;
    map.svg.setAttribute('viewBox', [vb.x, vb.y, vb.w, vb.h].map(function (n) { return Math.round(n * 100) / 100; }).join(' '));
    var ppu = map.el.clientWidth / vb.w;
    var changed = Math.abs(ppu - map.ppu) / map.ppu > 0.004;
    map.ppu = ppu;
    updateScaleBar();
    // Labels and chips follow pans too, so they stay inside the visible part of each room (docs/05 §8.5).
    if (changed) { map.scaleZoom = true; }
    scheduleScale();
  }

  function fitMap() {
    map.fitView = computeFit();
    if (map.fitView) { map.scaleZoom = true; applyView(Object.assign({}, map.fitView)); scheduleScale(); }
  }

  // The fit depends on the desktop step card: when it appears or goes, refit, keeping the zoom the visitor chose.
  function refitKeepZoom() {
    if (!map.svg || !map.view || !map.fitView) { return; }
    var z = map.fitView.w / map.view.w;
    var cx = map.view.x + map.view.w / 2; var cy = map.view.y + map.view.h / 2;
    map.fitView = computeFit();
    if (!map.fitView) { return; }
    map.scaleZoom = true;
    if (z <= 1.0001) { applyView(Object.assign({}, map.fitView)); }
    else { var w = map.fitView.w / z; var h = map.fitView.h / z; applyView({ x: cx - w / 2, y: cy - h / 2, w: w, h: h }); }
    scheduleScale();
  }

  function zoomAt(px, py, factor) {
    if (!map.view) { return; }
    var W = map.el.clientWidth;
    var ux = map.view.x + px / map.ppu; var uy = map.view.y + py / map.ppu;
    var z = clamp((map.fitView.w / map.view.w) * factor, 1, ZOOM_MAX);
    var w = map.fitView.w / z; var h = map.fitView.h / z;
    var ppu2 = W / w;
    applyView({ x: ux - px / ppu2, y: uy - py / ppu2, w: w, h: h });
  }

  function zoomCenter(factor) { zoomAt(map.el.clientWidth / 2, map.el.clientHeight / 2, factor); }

  function panBy(dx, dy) {
    if (!map.view) { return; }
    applyView({ x: map.view.x - dx / map.ppu, y: map.view.y - dy / map.ppu, w: map.view.w, h: map.view.h });
  }

  // Bring plan points into the unobstructed part of the map, zooming only as far as needed.
  function focusPoints(points, opts) {
    var o = opts || {};
    if (!map.view || !points.length) { return; }
    var vp = points.map(function (p) { return toView(p[0], p[1]); });
    var xs = vp.map(function (p) { return p[0]; }); var ys = vp.map(function (p) { return p[1]; });
    var pad = o.pad === undefined ? 60 : o.pad;
    var bx = Math.min.apply(null, xs) - pad; var by = Math.min.apply(null, ys) - pad;
    var bw = Math.max.apply(null, xs) - bx + pad; var bh = Math.max.apply(null, ys) - by + pad;
    var W = map.el.clientWidth; var H = map.el.clientHeight;
    var ins = visibleInsets();
    var aw = Math.max(60, W - ins.l - ins.r); var ah = Math.max(60, H - ins.t - ins.b);
    var zCur = map.fitView.w / map.view.w;
    var zFit = Math.min(aw / bw, ah / bh) / (W / map.fitView.w);
    var z = o.zoom ? clamp(o.zoom, 1, ZOOM_MAX) : clamp(Math.min(Math.max(zCur, o.minZoom || 1), zFit), 1, ZOOM_MAX);
    var w = map.fitView.w / z; var h = map.fitView.h / z;
    var ppu = W / w;
    if (!o.zoom && z < 1.25) {
      // Near whole-floor zoom, the whole floor is shown when the points fit inside its visible part, so rooms at the
      // edges are not pushed under the overlays by a view centred on the points (docs/05 §7.3.5).
      var f = map.fitView; var fppu = W / f.w;
      var vx = f.x + ins.l / fppu; var vy = f.y + ins.t / fppu; var vw = aw / fppu; var vh = ah / fppu;
      var px0 = bx + pad; var py0 = by + pad; var px1 = bx + bw - pad; var py1 = by + bh - pad;
      if (px0 >= vx && py0 >= vy && px1 <= vx + vw && py1 <= vy + vh) { applyView(Object.assign({}, f)); return; }
    }
    var cx = bx + bw / 2; var cy = by + bh / 2;
    var x = cx - (ins.l + aw / 2) / ppu; var y = cy - (ins.t + ah / 2) / ppu;
    applyView({ x: x, y: y, w: w, h: h });
  }

  function floorSvg(code) {
    if (map.cache[code]) { return map.cache[code]; }
    var svg = BW.buildFloorSVG(S().payload, code, { detail: 'full', suffix: 'm' + code, interactive: true, lang: lang(), portraitSlab: true });
    svg.setAttribute('role', 'img');
    svg.setAttribute('aria-labelledby', 'map-summary');
    svg.setAttribute('preserveAspectRatio', 'xMinYMin meet');
    map.cache[code] = svg;
    applyPortrait(svg);
    return svg;
  }

  function applyPortrait(svg) {
    var root = svg.querySelector('.plan-root');
    if (map.portrait) { root.setAttribute('transform', 'translate(' + frameH() + ' 0) rotate(90)'); }
    else { root.removeAttribute('transform'); }
    // The slab extrusion always falls to the screen's south-east (docs/05 §8.1 layer 0).
    var want = map.portrait ? 'portrait' : 'landscape';
    svg.querySelectorAll('[data-slab]').forEach(function (g) {
      if (g.getAttribute('data-slab') === want) { g.removeAttribute('display'); } else { g.setAttribute('display', 'none'); }
    });
  }

  function showFloor(code, opts) {
    var o = opts || {};
    if (!S().payload || !floorOf(code)) { return; }
    if (map.floor === code && map.svg) { if (o.fit) { fitMap(); } return; }
    var keepZoom = map.view && map.fitView ? map.fitView.w / map.view.w : 1;
    var old = map.svg;
    var svg = floorSvg(code);
    map.floor = code;
    map.svg = svg;
    var animate = !!old && !reducedMotion();
    if (animate) { svg.setAttribute('data-leaving', 'true'); }
    map.el.appendChild(svg);
    if (old) {
      if (animate) {
        old.setAttribute('data-leaving', 'true');
        window.setTimeout(function () { if (map.svg !== old) { old.remove(); } }, 220);
        void svg.getBoundingClientRect();
        window.requestAnimationFrame(function () { svg.removeAttribute('data-leaving'); });
      } else { old.remove(); }
    }
    map.fitView = computeFit();
    if (map.fitView) {
      if (o.fit || !map.view) { applyView(Object.assign({}, map.fitView)); }
      else {
        var w = map.fitView.w / keepZoom;
        var cx = map.view.x + map.view.w / 2; var cy = map.view.y + map.view.h / 2;
        applyView({ x: cx - w / 2, y: cy - (map.fitView.h / keepZoom) / 2, w: w, h: map.fitView.h / keepZoom });
      }
    }
    map.routeKey = null;
    renderDynamic();
    scheduleScale();
  }

  function updatePortrait() {
    var p = isPortrait();
    if (p === map.portrait) { return false; }
    map.portrait = p;
    Object.keys(map.cache).forEach(function (k) { applyPortrait(map.cache[k]); });
    var rose = $('north');
    var north = (S().payload && S().payload.building.north_deg) || 0;
    if (rose) { rose.style.setProperty('--north-deg', (north + (p ? 90 : 0)) + 'deg'); }
    return true;
  }

  function updateScaleBar() {
    var p = S().payload;
    var bar = $('scalebar-bar'); var label = $('scalebar-label');
    if (!p || !bar || !label) { return; }
    var mpu = p.building.m_per_unit || 0.06;
    var meters = (5 / mpu) * map.ppu < 48 ? 10 : 5;
    bar.style.width = Math.round((meters / mpu) * map.ppu) + 'px';
    label.textContent = tr('map.scale', { n: meters });
    // The drawing has no north arrow: "N" is sheet-up until the site orientation is confirmed (docs/05 §8.4, Gate A1).
    var rose = $('north');
    var note = tr('map.north_note');
    if (rose && rose.title !== note) { rose.title = note; }
  }

  function scheduleScale() {
    if (map.scaleRaf) { return; }
    map.scaleRaf = window.requestAnimationFrame(function () {
      map.scaleRaf = 0;
      if (!map.svg) { return; }
      var zoomed = map.scaleZoom;
      map.scaleZoom = false;
      renderMarkers();
      renderLabels();
      renderHit();
      if (zoomed) { renderChevrons(true); }
    });
  }

  // ---------------------------------------------------------------- geometry helpers

  function edgePoints(e) {
    var a = nodeOf(e.from); var b = nodeOf(e.to);
    return [[a.x, a.y]].concat((e.waypoints || []).map(function (p) { return [p[0], p[1]]; })).concat([[b.x, b.y]]);
  }

  function polyLength(pts) {
    var L = 0;
    for (var i = 1; i < pts.length; i++) { L += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]); }
    return L;
  }

  function pointAlong(pts, d) {
    var acc = 0;
    for (var i = 1; i < pts.length; i++) {
      var a = pts[i - 1]; var b = pts[i];
      var seg = Math.hypot(b[0] - a[0], b[1] - a[1]);
      if (seg > 0 && acc + seg >= d) {
        var t = (d - acc) / seg;
        return { x: a[0] + (b[0] - a[0]) * t, y: a[1] + (b[1] - a[1]) * t, angle: Math.atan2(b[1] - a[1], b[0] - a[0]) };
      }
      acc += seg;
    }
    var p = pts[pts.length - 1]; var q = pts[pts.length - 2] || p;
    return { x: p[0], y: p[1], angle: Math.atan2(p[1] - q[1], p[0] - q[0]) };
  }

  // Split a polyline at the point closest to p: [before, after].
  function splitAt(pts, p) {
    var best = { d: Infinity, i: 1, q: pts[0] };
    for (var i = 1; i < pts.length; i++) {
      var a = pts[i - 1]; var b = pts[i];
      var dx = b[0] - a[0]; var dy = b[1] - a[1];
      var len2 = dx * dx + dy * dy;
      var t = len2 ? clamp(((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / len2, 0, 1) : 0;
      var q = [a[0] + dx * t, a[1] + dy * t];
      var d = Math.hypot(p[0] - q[0], p[1] - q[1]);
      if (d < best.d) { best = { d: d, i: i, q: q }; }
    }
    return [pts.slice(0, best.i).concat([best.q]), [best.q].concat(pts.slice(best.i))];
  }

  function offsetPolygon(pts, half) {
    var left = []; var right = [];
    var n = pts.length;
    for (var i = 0; i < n; i++) {
      var nPrev = i > 0 ? normal(pts[i - 1], pts[i]) : null;
      var nNext = i < n - 1 ? normal(pts[i], pts[i + 1]) : null;
      var n1 = nPrev || nNext; var n2 = nNext || nPrev;
      var nx = n1[0] + n2[0]; var ny = n1[1] + n2[1];
      var nl = Math.hypot(nx, ny) || 1;
      nx /= nl; ny /= nl;
      var k = half / Math.max(0.35, nx * n1[0] + ny * n1[1]);
      left.push([pts[i][0] + nx * k, pts[i][1] + ny * k]);
      right.push([pts[i][0] - nx * k, pts[i][1] - ny * k]);
    }
    return left.concat(right.reverse());
  }

  function normal(a, b) {
    var dx = b[0] - a[0]; var dy = b[1] - a[1];
    var l = Math.hypot(dx, dy) || 1;
    return [-dy / l, dx / l];
  }

  function ptsAttr(pts) { return pts.map(function (p) { return (Math.round(p[0] * 10) / 10) + ',' + (Math.round(p[1] * 10) / 10); }).join(' '); }

  function measure(text, px, weight, kn) {
    var key = (kn ? 'k' : 'e') + (weight || 600) + '|' + text;
    var r = map.widths[key];
    if (r === undefined) {
      r = 0;
      if (map.svg && map.svg.isConnected) {
        var t = svgEl('text', { x: -9999, y: -9999, 'font-size': 100, 'font-weight': weight || 600, 'font-family': kn ? KN_FONT : EN_FONT }, text);
        map.svg.appendChild(t);
        try { r = t.getComputedTextLength() / 100; } catch (err) { r = 0; }
        t.remove();
      }
      if (!r) { r = String(text).length * (kn ? 0.62 : 0.56); } else { map.widths[key] = r; }
    }
    return r * px;
  }

  // ---------------------------------------------------------------- dynamic layers

  function renderDynamic() {
    if (!map.svg || !S().payload) { return; }
    renderCrowd();
    renderHazards();
    renderRoute();
    renderMarkers();
    renderLabels();
    renderAssetPins();
    renderHit();
    renderMapSummary();
  }

  function covered(feed) {
    var p = S().payload;
    return p.edges.filter(function (e) { return e.cctv === feed; });
  }

  function stairRectFor(code, floorCode) {
    var f = floorOf(floorCode);
    var st = f && (f.plan.stairs || []).filter(function (x) { return x.node === code; })[0];
    return st ? st.rect : null;
  }

  function liftShaftFor(floorCode) {
    var f = floorOf(floorCode);
    var lf = f && (f.plan.lifts || [])[0];
    return lf ? lf.shaft : null;
  }

  function renderCrowd() {
    var layer = map.svg.__layers.crowd;
    BW.clear(layer);
    var s = S();
    var eff = effectiveState();
    var sfx = map.svg.__suffix;
    Object.keys(eff.densities).forEach(function (feed) {
      var rho = eff.densities[feed];
      var level = R.crowdLevel(rho);
      if (level === 'CLEAR') { return; }
      var heavy = level === 'HEAVY';
      covered(feed).forEach(function (e) {
        var a = nodeOf(e.from); var b = nodeOf(e.to);
        if (e.type === 'STAIRS') {
          [a, b].forEach(function (n) {
            if (n.floor !== map.floor) { return; }
            var r = stairRectFor(n.code, map.floor);
            if (!r) { return; }
            layer.appendChild(svgEl('rect', { x: r[0], y: r[1], width: r[2], height: r[3], fill: heavy ? C.crimson : C.amber, 'fill-opacity': heavy ? 0.22 : 0.30 }));
            if (heavy) { layer.appendChild(svgEl('rect', { x: r[0], y: r[1], width: r[2], height: r[3], fill: 'url(#bw-hatch-crowd' + sfx + ')' })); }
            layer.appendChild(svgEl('rect', { x: r[0], y: r[1], width: r[2], height: r[3], fill: 'none', stroke: heavy ? C.crimson : C.amberInk, 'stroke-width': 1.5, 'stroke-dasharray': heavy ? null : '5 3', 'vector-effect': 'non-scaling-stroke' }));
          });
          return;
        }
        if (a.floor !== map.floor || b.floor !== map.floor) { return; }
        var poly = offsetPolygon(edgePoints(e), 13);
        layer.appendChild(svgEl('polygon', { points: ptsAttr(poly), fill: heavy ? C.crimson : C.amber, 'fill-opacity': heavy ? 0.22 : 0.30 }));
        if (heavy) { layer.appendChild(svgEl('polygon', { points: ptsAttr(poly), fill: 'url(#bw-hatch-crowd' + sfx + ')' })); }
        layer.appendChild(svgEl('polygon', { points: ptsAttr(poly), fill: 'none', stroke: heavy ? C.crimson : C.amberInk, 'stroke-width': 1.5, 'stroke-dasharray': heavy ? null : '5 3', 'vector-effect': 'non-scaling-stroke' }));
      });
    });
    var sel = s.emergency ? [] : [s.selected, destinationCode(s)].filter(Boolean);
    uniq(sel).forEach(function (code) {
      var sp = spaceFor(code, map.floor);
      if (!sp) { return; }
      var r = sp.rect;
      layer.appendChild(svgEl('rect', { x: r[0], y: r[1], width: r[2], height: r[3], fill: BW.ZONES.selected, 'data-selected': code }));
      layer.appendChild(svgEl('rect', { x: r[0] + 2.5, y: r[1] + 2.5, width: r[2] - 5, height: r[3] - 5, fill: 'none', stroke: C.route, 'stroke-width': 2, 'vector-effect': 'non-scaling-stroke' }));
    });
  }

  function spaceFor(code, floorCode) {
    var f = floorOf(floorCode);
    if (!f) { return null; }
    return (f.plan.spaces || []).filter(function (sp) { return sp.node === code; })[0] || null;
  }

  function hazardTypeOf(code) {
    var s = S();
    var h = (s.live.hazards || []).filter(function (x) { return x.target_code === code; })[0];
    if (h) { return h.hazard_type; }
    if (s.sim.types && s.sim.types[code]) { return s.sim.types[code]; }
    var e = edgeOf(code);
    return e && e.type === 'LIFT' ? 'OUT_OF_SERVICE' : 'BLOCKED';
  }

  function hazardSpots() {
    var eff = effectiveState();
    var spots = {};
    var add = function (key, spot) { if (!spots[key]) { spots[key] = spot; } else { spots[key].codes.push(spot.codes[0]); } };
    eff.blocked_edges.forEach(function (code) {
      var e = edgeOf(code);
      if (!e) { return; }
      var a = nodeOf(e.from); var b = nodeOf(e.to);
      var type = hazardTypeOf(code);
      if (e.type === 'STAIRS') {
        [a, b].forEach(function (n) {
          var r = stairRectFor(n.code, n.floor);
          if (r) { add('stair:' + n.code, { floor: n.floor, kind: 'stair', rect: r, x: r[0] + r[2] / 2, y: r[1] + r[3] / 2, type: type, codes: [code] }); }
        });
      } else if (e.type === 'LIFT') {
        [a, b].forEach(function (n) {
          var sh = liftShaftFor(n.floor);
          if (sh) { add('lift:' + n.floor, { floor: n.floor, kind: 'lift', rect: sh, x: sh[0] + sh[2] / 2, y: sh[1] + sh[3] / 2, type: 'OUT_OF_SERVICE', codes: [code] }); }
        });
      } else if (a.floor === b.floor) {
        var pts = edgePoints(e);
        var mid = pointAlong(pts, polyLength(pts) / 2);
        add('edge:' + code, { floor: a.floor, kind: 'edge', pts: pts, x: mid.x, y: mid.y, type: type, codes: [code] });
      }
    });
    eff.blocked_nodes.forEach(function (code) {
      var n = nodeOf(code);
      if (!n) { return; }
      add('node:' + code, { floor: n.floor, kind: n.is_exit ? 'exit' : 'node', x: n.x, y: n.y, type: hazardTypeOf(code), codes: [code] });
    });
    return Object.keys(spots).map(function (k) { return spots[k]; });
  }

  function renderHazards() {
    var layer = map.svg.__layers.hazards;
    BW.clear(layer);
    hazardSpots().forEach(function (h) {
      if (h.floor !== map.floor) { return; }
      if (h.kind === 'edge') {
        layer.appendChild(svgEl('polyline', { points: ptsAttr(h.pts), fill: 'none', stroke: C.crimson, 'stroke-width': 6, 'stroke-dasharray': '10 6', 'stroke-linecap': 'butt', 'vector-effect': 'non-scaling-stroke' }));
      } else if (h.kind === 'stair') {
        var r = h.rect;
        layer.appendChild(svgEl('rect', { x: r[0], y: r[1], width: r[2], height: r[3], fill: C.crimson50, 'fill-opacity': 0.85, stroke: C.crimson, 'stroke-width': 2, 'stroke-dasharray': '6 4', 'vector-effect': 'non-scaling-stroke' }));
      } else if (h.kind === 'exit') {
        var f = floorOf(map.floor);
        (f.plan.exits || []).filter(function (x) { return x.node === h.codes[0]; }).forEach(function (x) {
          var half = (x.w || 24) / 2;
          var b = outlinePlanBounds(f);
          var line = !x.orient ? { x1: x.x - half, y1: x.y, x2: x.x + half, y2: x.y } : x.orient === 'h'
            ? { x1: x.x - half, y1: x.y + (x.y >= b.maxY ? 3 : -3), x2: x.x + half, y2: x.y + (x.y >= b.maxY ? 3 : -3) }
            : { x1: x.x + (x.x >= b.maxX ? 3 : -3), y1: x.y - half, x2: x.x + (x.x >= b.maxX ? 3 : -3), y2: x.y + half };
          layer.appendChild(svgEl('line', Object.assign(line, { stroke: C.crimson, 'stroke-width': 4, 'vector-effect': 'non-scaling-stroke' })));
        });
      }
    });
    var s = S();
    uniq([s.selected, destinationCode(s)].filter(Boolean)).forEach(function (code) {
      var sp = spaceFor(code, map.floor);
      if (!sp) { return; }
      var r = sp.rect;
      layer.appendChild(svgEl('rect', { x: r[0] + 2, y: r[1] + 2, width: r[2] - 4, height: r[3] - 4, fill: 'none', stroke: C.route, 'stroke-width': 2, 'vector-effect': 'non-scaling-stroke' }));
    });
  }

  function outlinePlanBounds(f) {
    var xs = f.plan.outline.map(function (p) { return p[0]; }); var ys = f.plan.outline.map(function (p) { return p[1]; });
    return { minX: Math.min.apply(null, xs), maxX: Math.max.apply(null, xs), minY: Math.min.apply(null, ys), maxY: Math.max.apply(null, ys) };
  }

  // ---------------------------------------------------------------- route (docs/05 §8.7)

  function routeIdentity(s) {
    var r = activeRoute(s);
    return r ? (s.routeKind + ':' + r.nodes.join('>')) : null;
  }

  function stepSegmentIndex(route, ins) {
    if (!ins) { return 0; }
    for (var i = 0; i < route.segments.length; i++) {
      var sg = route.segments[i];
      if (sg.floor === ins.floor && sg.nodes.indexOf(ins.node) >= 0) { return i; }
    }
    for (var j = 0; j < route.segments.length; j++) { if (route.segments[j].floor === ins.floor) { return j; } }
    return 0;
  }

  // Per-floor polylines of the route split into the completed part and the remaining part (step mode).
  function routeParts(s, floorCode) {
    var route = activeRoute(s);
    var out = { done: [], rest: [] };
    if (!route || !route.segments) { return out; }
    var ins = s.ui.stepMode ? instructions(s)[s.ui.stepIndex] : null;
    var k = ins ? stepSegmentIndex(route, ins) : 0;
    route.segments.forEach(function (sg, i) {
      if (sg.floor !== floorCode || !sg.polyline || sg.polyline.length < 2) { return; }
      if (!ins || s.ui.stepIndex === 0 || i > k) { out.rest.push(sg.polyline); return; }
      if (i < k) { out.done.push(sg.polyline); return; }
      var parts = splitAt(sg.polyline, ins.focus || sg.polyline[0]);
      if (polyLength(parts[0]) > 0.5) { out.done.push(parts[0]); }
      out.rest.push(parts[1]);
    });
    return out;
  }

  function renderRoute() {
    var layer = map.svg.__layers.route;
    var s = S();
    var key = routeIdentity(s);
    var isNew = key !== map.routeKey;
    var prev = layer.querySelector('g[data-route]');
    if (prev && isNew && key && !reducedMotion() && prev.getAttribute('data-route') !== key) {
      prev.setAttribute('data-route', 'old');
      prev.setAttribute('data-out', 'true');
      window.setTimeout(function () { prev.remove(); }, 170);
      Array.prototype.forEach.call(layer.children, function (c) { if (c !== prev) { c.remove(); } });
    } else {
      BW.clear(layer);
    }
    map.chev.polys = [];
    map.routeKey = key;
    var route = activeRoute(s);
    if (!route) { return; }
    // The other profile's path of the compare card, dashed under the active route (docs/05 §14.6).
    if (s.ui.compareAlt && s.routeKind === 'route') {
      var cmp = compareRoutes(s);
      var alt = cmp ? (s.profile === 'accessible' ? cmp.std : cmp.acc) : null;
      if (alt) {
        var altG = svgEl('g', { 'data-alt-route': 'true' });
        alt.edges.forEach(function (c) {
          var e = edgeOf(c);
          if (!e) { return; }
          var a = nodeOf(e.from); var b = nodeOf(e.to);
          if (!a || !b || a.floor !== map.floor || b.floor !== map.floor) { return; }
          altG.appendChild(svgEl('polyline', { points: ptsAttr(edgePoints(e)), fill: 'none', stroke: '#93C5FD', 'stroke-width': 4, 'stroke-dasharray': '8 6', 'stroke-linecap': 'round', 'vector-effect': 'non-scaling-stroke' }));
        });
        layer.appendChild(altG);
      }
    }
    var color = routeColor(s);
    var parts = routeParts(s, map.floor);
    var g = svgEl('g', { class: 'route-fade', 'data-route': key });
    var eff = effectiveState();
    (route.edges || []).forEach(function (code) {
      var e = edgeOf(code);
      if (!e || !e.cctv) { return; }
      var lvl = R.crowdLevel(eff.densities[e.cctv] || 0);
      if (lvl === 'CLEAR') { return; }
      var a = nodeOf(e.from); var b = nodeOf(e.to);
      if (a.floor !== map.floor || b.floor !== map.floor) { return; }
      g.appendChild(svgEl('polyline', { class: 'route-crowd', points: ptsAttr(edgePoints(e)), stroke: lvl === 'HEAVY' ? C.crimson : C.amberInk, 'stroke-width': 15, 'stroke-dasharray': '4 3', 'vector-effect': 'non-scaling-stroke' }));
    });
    // Ribbon: a 10 px casing in the mode's deep shade under a 5.5 px core in the mode colour (docs/05 §8.7).
    var casing = CASING[color] || C.ink;
    parts.done.forEach(function (pts) {
      var dg = svgEl('g', { opacity: 0.35 });
      dg.appendChild(svgEl('polyline', { class: 'route-casing', points: ptsAttr(pts), stroke: casing, 'stroke-width': 10, 'vector-effect': 'non-scaling-stroke' }));
      dg.appendChild(svgEl('polyline', { class: 'route-done', points: ptsAttr(pts), stroke: color, 'stroke-width': 5.5, 'vector-effect': 'non-scaling-stroke' }));
      g.appendChild(dg);
    });
    var drawn = [];
    parts.rest.forEach(function (pts) {
      var cs = svgEl('polyline', { class: 'route-casing', points: ptsAttr(pts), stroke: casing, 'stroke-width': 10, 'vector-effect': 'non-scaling-stroke' });
      g.appendChild(cs);
      drawn.push(cs);
    });
    parts.rest.forEach(function (pts) {
      var line = svgEl('polyline', { class: 'route-line', points: ptsAttr(pts), stroke: color, 'stroke-width': 5.5, 'vector-effect': 'non-scaling-stroke' });
      g.appendChild(line);
      drawn.push(line);
      map.chev.polys.push(pts);
    });
    g.appendChild(svgEl('g', { class: 'route-chevrons' }));
    layer.appendChild(g);
    if (isNew && !reducedMotion()) {
      drawn.forEach(function (line) {
        var L = 0;
        try { L = line.getTotalLength(); } catch (err) { L = 0; }
        if (!L || !line.animate) { return; }
        var D = L * Math.max(1, map.ppu) + 4;
        line.style.strokeDasharray = D + ' ' + D;
        var anim = line.animate([{ strokeDashoffset: D }, { strokeDashoffset: 0 }], { duration: 400, easing: 'cubic-bezier(.2,.8,.2,1)' });
        anim.onfinish = function () { line.style.strokeDasharray = ''; };
      });
    }
    renderChevrons(true);
  }

  function renderChevrons(rebuild) {
    if (!map.svg) { return; }
    var holder = map.svg.querySelector('[data-layer="route"] g[data-route]:not([data-route="old"]) .route-chevrons');
    if (!holder) { stopChevrons(); return; }
    var step = 48 / map.ppu;
    var phase = (map.chev.phase % 48) / map.ppu;
    var k = 1 / map.ppu;
    var nodes = [];
    map.chev.polys.forEach(function (pts) {
      var L = polyLength(pts);
      for (var d = step * 0.5 + phase; d < L - step * 0.25; d += step) { nodes.push(pointAlong(pts, d)); }
    });
    if (rebuild || holder.childNodes.length !== nodes.length) {
      BW.clear(holder);
      nodes.forEach(function () {
        holder.appendChild(svgEl('path', { d: 'M-2 -2.5 L1.25 0 L-2 2.5', fill: 'none', stroke: '#FFFFFF', 'stroke-width': 1.75, 'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'vector-effect': 'non-scaling-stroke' }));
      });
    }
    nodes.forEach(function (p, i) {
      holder.childNodes[i].setAttribute('transform', 'translate(' + p.x.toFixed(2) + ' ' + p.y.toFixed(2) + ') rotate(' + (p.angle * 180 / Math.PI).toFixed(1) + ') scale(' + k.toFixed(4) + ')');
    });
    if (nodes.length && !reducedMotion() && !document.hidden) { startChevrons(); } else { stopChevrons(); }
  }

  function startChevrons() {
    if (map.chev.raf) { return; }
    var tick = function (t) {
      map.chev.raf = 0;
      if (document.hidden || reducedMotion() || !map.chev.polys.length) { return; }
      if (!map.chev.last) { map.chev.last = t; }
      var dt = t - map.chev.last;
      if (dt >= 33) {
        map.chev.last = t;
        map.chev.phase = (map.chev.phase + dt * (48 / 1600)) % 48;
        renderChevrons(false);
        return;
      }
      map.chev.raf = window.requestAnimationFrame(tick);
    };
    map.chev.raf = window.requestAnimationFrame(tick);
  }

  function stopChevrons() {
    if (map.chev.raf) { window.cancelAnimationFrame(map.chev.raf); map.chev.raf = 0; }
    map.chev.last = 0;
  }

  // ---------------------------------------------------------------- markers (docs/05 §8.9)

  function markerGroup(x, y, attrs) {
    var rot = map.portrait ? ' rotate(-90)' : '';
    return svgEl('g', Object.assign({ transform: 'translate(' + x + ' ' + y + ')' + rot + ' scale(' + (1 / map.ppu).toFixed(5) + ')' }, attrs || {}));
  }

  function chipWidth(text, o) {
    return Math.ceil(measure(text, o.size || 12, 700, lang() === 'kn') + 16 + (o.icon ? 20 : 0));
  }

  // A chip in screen pixels: rect + optional icon + text. `shift` slides the body sideways while the tail stays on the
  // anchor; `tailUp` puts the chip below its anchor. Returns { g, w, h, x0, y0, tailUp }.
  function chipShape(text, o) {
    var size = o.size || 12;
    var kn = lang() === 'kn';
    var pad = 8;
    var iconW = o.icon ? 16 : 0;
    var w = chipWidth(text, o);
    var h = o.h || 24;
    var g = svgEl('g', { class: 'map-chip' + (o.button ? ' map-chip--button' : '') });
    var x0 = (o.anchor === 'start' ? 0 : -w / 2) + (o.shift || 0);
    var y0 = o.y === undefined ? -h / 2 : o.y;
    var fill = o.fill || '#FFFFFF';
    var stroke = o.outline || o.stroke || 'none';
    var sw = o.outline ? 1.5 : (o.stroke ? 1 : 0);
    g.appendChild(svgEl('rect', { x: x0, y: y0, width: w, height: h, rx: h / 2, fill: fill, stroke: stroke, 'stroke-width': sw }));
    if (o.tail && o.tailUp) {
      g.appendChild(svgEl('path', { d: 'M-5 ' + (y0 + 0.5) + ' L0 ' + (y0 - 6) + ' L5 ' + (y0 + 0.5), fill: fill, stroke: stroke, 'stroke-width': sw }));
      g.appendChild(svgEl('rect', { x: -5.5, y: y0, width: 11, height: 2, fill: fill }));
    } else if (o.tail) {
      g.appendChild(svgEl('path', { d: 'M-5 ' + (y0 + h - 0.5) + ' L0 ' + (y0 + h + 6) + ' L5 ' + (y0 + h - 0.5), fill: fill, stroke: stroke, 'stroke-width': sw }));
      g.appendChild(svgEl('rect', { x: -5.5, y: y0 + h - 2, width: 11, height: 2, fill: fill }));
    }
    var tx = x0 + pad;
    if (o.icon) {
      var cy = y0 + h / 2;
      var ink = o.color || '#FFFFFF';
      if (o.icon === 'cross') {
        g.appendChild(svgEl('path', { d: 'M' + (tx + 3) + ' ' + (cy - 5) + ' l10 10 M' + (tx + 13) + ' ' + (cy - 5) + ' l-10 10', stroke: ink, 'stroke-width': 2, 'stroke-linecap': 'round', fill: 'none' }));
      } else if (o.icon === 'up' || o.icon === 'down') {
        var s = o.icon === 'up' ? -1 : 1;
        var d = 'M' + (tx + 3) + ' ' + (cy - 5 * s) + ' L' + (tx + 13) + ' ' + (cy + 5 * s) +
          ' M' + (tx + 6) + ' ' + (cy + 5 * s) + ' L' + (tx + 13) + ' ' + (cy + 5 * s) + ' L' + (tx + 13) + ' ' + (cy - 2 * s);
        g.appendChild(svgEl('path', { d: d, stroke: ink, 'stroke-width': 2, 'stroke-linecap': 'round', 'stroke-linejoin': 'round', fill: 'none' }));
      } else {
        g.appendChild(svgEl('use', { href: '#i-' + o.icon, x: tx, y: cy - 8, width: 16, height: 16, color: ink, fill: 'none', stroke: ink, 'stroke-width': 2, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' }));
      }
      tx += iconW + 4;
    }
    g.appendChild(svgEl('text', {
      x: tx, y: y0 + h / 2 + size * 0.36, 'font-size': size, 'font-weight': 700, fill: o.color || C.ink,
      'font-family': kn ? KN_FONT : EN_FONT, lang: kn ? 'kn' : null
    }, text));
    return { g: g, w: w, h: h, x0: x0, y0: y0, tailUp: !!(o.tail && o.tailUp), tail: !!o.tail };
  }

  function crossMarker(g, r) {
    g.appendChild(svgEl('circle', { r: r, fill: C.crimson, stroke: '#FFFFFF', 'stroke-width': 1.5 }));
    var d = r * 0.42;
    g.appendChild(svgEl('path', { d: 'M' + (-d) + ' ' + (-d) + ' L' + d + ' ' + d + ' M' + d + ' ' + (-d) + ' L' + (-d) + ' ' + d, stroke: '#FFFFFF', 'stroke-width': 2, 'stroke-linecap': 'round' }));
  }

  // Keep a chip of width w (px) inside the unobstructed viewport (docs/05 §8.9): slide it sideways, and say whether a
  // chip `above` px over its anchor must flip below it, or a chip reaching `below` px under it must flip above.
  function chipPlacement(x, y, w, above, below) {
    if (!map.view) { return { shift: 0, flip: false, flipUp: false }; }
    var v = toView(x, y);
    var sx = (v[0] - map.view.x) * map.ppu; var sy = (v[1] - map.view.y) * map.ppu;
    var ins = visibleInsets();
    var W = map.el.clientWidth; var H = map.el.clientHeight;
    var L = ins.l + 6; var Rt = W - ins.r - 6;
    var shift = 0;
    if (sx - w / 2 < L) { shift = L - (sx - w / 2); } else if (sx + w / 2 > Rt) { shift = Rt - (sx + w / 2); }
    var lim = Math.max(0, w / 2 - 12);
    return {
      shift: clamp(shift, -lim, lim),
      flip: !!above && sy - above < ins.t + 6,
      flipUp: !!below && sy + below > H - ins.b - 6
    };
  }

  function renderMarkers() {
    if (!map.svg || !S().payload) { return; }
    var layer = map.svg.__layers.markers;
    BW.clear(layer);
    map.chipBoxes = [];
    var s = S();
    var f = floorOf(map.floor);
    var ob = outlinePlanBounds(f);
    var blockedNodes = effectiveState().blocked_nodes;
    // Space the You Are Here marker will take, so no hazard or EXIT chip lands on it (docs/05 §8.9).
    var yahNode = s.start ? nodeOf(s.start.code) : null;
    var reserved = [];
    if (yahNode && yahNode.floor === map.floor) {
      var yah = yahChip(s.start, yahNode);
      reserved.push(dotBox(yahNode.x, yahNode.y, 16), chipBox(yahNode.x, yahNode.y, yah.c));
    }

    // hazards (lowest)
    hazardSpots().forEach(function (h) {
      if (h.floor !== map.floor || h.kind === 'exit') { return; }
      var g = markerGroup(h.x, h.y, { 'data-kind': 'hazard-marker', 'data-code': h.codes.join(' ') });
      g.appendChild(svgEl('title', null, tr('hazard.title', { type: tr('hazard.' + h.type), name: elementName(h.codes[0]) })));
      crossMarker(g, 10);
      var label = h.kind === 'lift' ? tr('map.lift_out') : tr('hazard.' + h.type).toUpperCase();
      var c = chipShape(label, { fill: C.crimson, color: '#FFFFFF', size: 11, h: 20, y: 13 });
      var hb = chipBox(h.x, h.y, c);
      var hv = visibleViewRect();
      var out = function (bx) { return bx.x < hv.x || bx.y < hv.y || bx.x + bx.w > hv.x + hv.w || bx.y + bx.h > hv.y + hv.h; };
      // A marker that an overlay would cover is left out; its red dashed segment stays drawn (docs/05 §14.1).
      if (out(dotBox(h.x, h.y, 11))) { return; }
      var hidden = out(hb);
      if (!hidden && !reserved.concat(map.chipBoxes).some(function (o) { return overlaps(o, hb); })) {
        g.appendChild(c.g);
        map.chipBoxes.push(hb);
      }
      layer.appendChild(g);
      map.chipBoxes.push(dotBox(h.x, h.y, 11));
    });

    // exits and refuges
    var exitBoxes = [];
    (f.plan.exits || []).forEach(function (x) {
      if (s.start && s.start.code === x.node) { return; }
      var blocked = blockedNodes.indexOf(x.node) >= 0;
      var off = 26 / map.ppu;
      var px = x.x; var py = x.y;
      if (!x.orient) { py -= off; } else if (x.orient === 'h') { py += x.y >= ob.maxY ? off : -off; } else { px += x.x >= ob.maxX ? off : -off; }
      var g = markerGroup(px, py, { 'data-kind': 'exit-chip', 'data-code': x.node });
      var c = blocked
        ? chipShape(tr('map.exit_blocked'), { fill: C.crimson, color: '#FFFFFF', icon: 'cross' })
        : chipShape(tr('map.exit'), { fill: C.exit, color: '#FFFFFF', icon: 'exit-run' });
      var eb = chipBox(px, py, c);
      var vr = visibleViewRect();
      var underOverlay = eb.y < vr.y || eb.y + eb.h > vr.y + vr.h || eb.x < vr.x || eb.x + eb.w > vr.x + vr.w;
      if (s.emergency && isMobile()) {
        // Below the search bar and banner, above the sheet, or not at all (docs/05 §7.3.8).
        if (!onScreen(eb) || underOverlay) { return; }
      } else if ((!onScreen(eb) || underOverlay) && !(s.emergency && destinationCode(s) === x.node)) {
        // A chip the map edge would cut is left out (the exit bar and threshold still show), except the evacuation target.
        return;
      }
      if (reserved.concat(exitBoxes).some(function (o) { return overlaps(o, eb); })) { return; }
      exitBoxes.push(eb);
      g.appendChild(c.g);
      layer.appendChild(g);
      map.chipBoxes.push(eb);
    });
    // Wait Point: full chip only while it is in play, else "WAIT" from 1.6× fit, else the shield alone (docs/05 §8.9).
    var refZoom = map.fitView ? map.fitView.w / map.view.w : 1;
    var inPlay = {};
    [s.start && s.start.code, destinationCode(s), s.selected, s.route && s.route.shelter && s.route.shelter.code].forEach(function (c) { if (c) { inPlay[c] = true; } });
    s.payload.nodes.filter(function (n) { return n.floor === map.floor && n.is_refuge; }).forEach(function (n) {
      var g = markerGroup(n.x, n.y, { 'data-kind': 'refuge-marker', 'data-code': n.code, color: C.refuge, 'data-compact': inPlay[n.code] ? null : (refZoom >= 1.6 ? 'short' : 'icon') });
      g.appendChild(svgEl('title', null, tr('map.refuge_title')));
      g.appendChild(svgEl('circle', { r: 12, fill: '#FFFFFF', stroke: C.refuge, 'stroke-width': 1.5 }));
      g.appendChild(svgEl('use', { href: '#i-refuge-shield', x: -9, y: -9, width: 18, height: 18, fill: 'none', 'stroke-linecap': 'round', 'stroke-linejoin': 'round' }));
      if (inPlay[n.code] || refZoom >= 1.6) {
        var c = chipShape(tr(inPlay[n.code] ? 'map.refuge' : 'map.refuge_short'), { fill: C.refuge, color: '#FFFFFF', y: 15 });
        g.appendChild(c.g);
        map.chipBoxes.push(chipBox(n.x, n.y, c));
      }
      layer.appendChild(g);
      map.chipBoxes.push(dotBox(n.x, n.y, 13));
    });

    // camera chips while the drawer is open
    if (s.ui.drawerOpen) {
      var eff = effectiveState();
      s.payload.cctv_feeds.filter(function (fd) { return fd.floor === map.floor; }).forEach(function (fd) {
        var rho = eff.densities[fd.feed_code] || 0;
        var lvl = R.crowdLevel(rho);
        var g = markerGroup(fd.x, fd.y, { 'data-kind': 'camera', 'data-code': fd.feed_code });
        g.appendChild(svgEl('circle', { r: 12, fill: '#FFFFFF', stroke: C.ink, 'stroke-width': 1 }));
        g.appendChild(svgEl('use', { href: '#i-cctv', x: -9, y: -9, width: 18, height: 18, color: C.ink, fill: 'none', stroke: C.ink, 'stroke-width': 1.75, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' }));
        var txt = fd.feed_code + ' · ' + Math.round(rho * 100) + '%' + (lvl === 'CLEAR' ? '' : ' · ' + BW.sentenceCase(tr('level.' + lvl)));
        var fill = lvl === 'HEAVY' ? C.crimson50 : lvl === 'MODERATE' ? '#FFFBEB' : '#FFFFFF';
        var color = lvl === 'HEAVY' ? C.crimsonInk : lvl === 'MODERATE' ? C.amberInk : C.muted;
        var c = chipShape(txt, { fill: fill, color: color, stroke: color, anchor: 'start', y: -12 });
        c.g.setAttribute('transform', 'translate(16 0)');
        g.appendChild(c.g);
        layer.appendChild(g);
        map.chipBoxes.push(pxBox(fd.x, fd.y, -13, -13, 29 + c.w, 26));
      });
    }

    // destination: an elevated pin over a ground shadow
    var dest = s.emergency ? null : destinationCode(s) || s.selected;
    var dn = nodeOf(dest);
    if (dn && dn.floor === map.floor && !(s.start && s.start.code === dest)) {
      var dg = markerGroup(dn.x, dn.y, { 'data-kind': 'destination', 'data-code': dest });
      dg.appendChild(svgEl('ellipse', { cx: 0, cy: 0, rx: 7, ry: 2.5, fill: C.ink, 'fill-opacity': 0.18 }));
      dg.appendChild(svgEl('path', { d: 'M0 -3 C-2 -8 -10 -13.5 -10 -23 A10 10 0 1 1 10 -23 C10 -13.5 2 -8 0 -3 Z', fill: C.ink, stroke: '#FFFFFF', 'stroke-width': 2, 'stroke-linejoin': 'round' }));
      dg.appendChild(svgEl('circle', { cx: 0, cy: -23, r: 3.5, fill: '#FFFFFF' }));
      var dText = placeName(dest);
      var dp = chipPlacement(dn.x, dn.y, chipWidth(dText, {}), 72, 0);
      var dc = chipShape(dText, { fill: '#FFFFFF', color: C.ink, stroke: C.ink, tail: true, tailUp: dp.flip, y: dp.flip ? 12 : -65, shift: dp.shift });
      dg.appendChild(dc.g);
      layer.appendChild(dg);
      map.chipBoxes.push(chipBox(dn.x, dn.y, dc));
      map.chipBoxes.push(pxBox(dn.x, dn.y, -12, -36, 24, 40));
    }

    // You Are Here (top)
    var st = s.start;
    var sn = st ? nodeOf(st.code) : null;
    if (sn && sn.floor === map.floor) {
      var aged = startAged(st);
      var yg = markerGroup(sn.x, sn.y, { 'data-kind': 'you-are-here', 'data-code': sn.code });
      if (st.verified && !aged && !reducedMotion()) { yg.appendChild(svgEl('circle', { class: 'yah-pulse', r: 28, fill: C.route })); }
      yg.appendChild(svgEl('circle', { r: 12, fill: 'none', stroke: C.route, 'stroke-width': 1, 'stroke-dasharray': aged ? '3 2' : null }));
      yg.appendChild(svgEl('circle', { r: 7, fill: C.route, stroke: '#FFFFFF', 'stroke-width': 3 }));
      var yc = yahChip(st, sn).c;
      yg.appendChild(yc.g);
      layer.appendChild(yg);
      map.chipBoxes.push(chipBox(sn.x, sn.y, yc));
      map.chipBoxes.push(dotBox(sn.x, sn.y, 14));
    }
    // Floor-change chips take the first clear spot: under the connector, above it, then slid to either side.
    map.floorChips = {};
    floorChipSpecs().forEach(function (c) {
      var base = floorChipOpts(c, '#FFFFFF');
      var w = chipWidth(c.text, { icon: c.icon });
      var other = base.y > 0 ? -16 - 24 : 16;
      var far = base.y > 0 ? base.y + 30 : base.y - 30;
      var farOther = other > 0 ? other + 30 : other - 30;
      var side = w / 2 - 12;
      var tries = [[base.y, base.shift], [other, base.shift], [base.y, base.shift + side], [base.y, base.shift - side], [other, base.shift + side], [other, base.shift - side],
        [far, base.shift], [farOther, base.shift], [far, base.shift + side], [far, base.shift - side], [farOther, base.shift + side], [farOther, base.shift - side]];
      var pick = null; var box = null; var best = null;
      var area = function (b) {
        return map.chipBoxes.reduce(function (a, o) {
          var ix = Math.min(o.x + o.w, b.x + b.w) - Math.max(o.x, b.x); var iy = Math.min(o.y + o.h, b.y + b.h) - Math.max(o.y, b.y);
          return a + (ix > 0 && iy > 0 ? ix * iy : 0);
        }, 0);
      };
      for (var i = 0; i < tries.length && !pick; i++) {
        var b = chipBox(c.node.x, c.node.y, chipShape(c.text, Object.assign({}, base, { y: tries[i][0], shift: tries[i][1] })));
        if (!onScreen(b)) { continue; }
        var a = area(b);
        if (!a) { pick = tries[i]; box = b; } else if (!best || a < best.a) { best = { a: a, t: tries[i], b: b }; }
      }
      // Every spot is taken: the one that covers the least (docs/05 §8.7).
      if (!pick && best) { pick = best.t; box = best.b; }
      if (!pick) { pick = tries[0]; box = chipBox(c.node.x, c.node.y, chipShape(c.text, base)); }
      map.floorChips[c.node.code + '>' + c.floor] = { y: pick[0], shift: pick[1] };
      map.chipBoxes.push(box);
    });
  }

  // Whether a view-space box lies wholly inside the map element.
  function onScreen(b) {
    var x = (b.x - map.view.x) * map.ppu; var y = (b.y - map.view.y) * map.ppu;
    return x >= 0 && y >= 0 && x + b.w * map.ppu <= map.el.clientWidth && y + b.h * map.ppu <= map.el.clientHeight;
  }

  // Screen-space box of a chip, in view units around (x, y), for label culling.
  // The You Are Here chip (label, side and shift), shared by the marker and the space reserved for it.
  function yahChip(st, sn) {
    var aged = startAged(st);
    var label = st.verified ? (aged ? tr('start.aged', { n: minutesSince(st.verifiedAt) }) : tr('start.qr')) : tr('start.chip');
    var w = chipWidth(label, {});
    var make = function (lift) {
      var yp = chipPlacement(sn.x, sn.y, w, 52 + lift, 0);
      var yo = { tail: true, tailUp: yp.flip, y: yp.flip ? 20 + lift : -46 - lift, shift: yp.shift };
      return st.verified
        ? chipShape(label, Object.assign({ fill: C.route, color: '#FFFFFF' }, yo))
        : chipShape(label, Object.assign({ fill: '#FFFFFF', color: C.ink, stroke: C.ink }, yo));
    };
    var c = make(0);
    // A hazard marker right under the chip gets 6 px of breathing room (docs/05 §8.9).
    var box = chipBox(sn.x, sn.y, c);
    if (hazardSpots().some(function (h) { return h.floor === map.floor && h.kind !== 'exit' && overlaps(dotBox(h.x, h.y, 15), box); })) { c = make(6); }
    return { c: c };
  }

  function chipBox(x, y, c) {
    var top = c.tailUp ? c.y0 - 8 : c.y0;
    var h = c.h + (c.tail ? 8 : 0);
    return pxBox(x, y, c.x0, top, c.w, h);
  }

  // A box given in screen pixels around the plan point (x, y), in view units.
  function pxBox(x, y, bx, by, bw, bh) {
    var k = 1 / map.ppu;
    var v = toView(x, y);
    return { x: v[0] + bx * k, y: v[1] + by * k, w: bw * k, h: bh * k };
  }

  function dotBox(x, y, r) { return pxBox(x, y, -r, -r, 2 * r, 2 * r); }

  // ---------------------------------------------------------------- labels (docs/05 §8.5)

  var ABBREV = [[/\bDepartment\b/g, 'Dept.'], [/\bLaboratory\b/g, 'Lab'], [/\bMachine Learning\b/g, 'ML']];

  // Line layouts for a name, in order of preference: one line; two lines, breaking after "&", "and" or a comma first,
  // then the most balanced break; the same with English abbreviations; then three balanced lines.
  function nameLayouts(name, kn) {
    var out = [];
    var seen = {};
    var add = function (lines) { var k = lines.join('\n'); if (!seen[k]) { seen[k] = true; out.push(lines); } };
    var twoLine = function (text) {
      var words = String(text).split(' ');
      var splits = [];
      for (var i = 1; i < words.length; i++) {
        var a = words.slice(0, i).join(' '); var b = words.slice(i).join(' ');
        var pref = /(&|,)$|^and$/i.test(words[i - 1]) ? 0 : /^(&|and)$/i.test(words[i]) ? 2 : 1;
        splits.push({ lines: [a, b], pref: pref, bal: Math.abs(a.length - b.length) });
      }
      splits.sort(function (x, y) { return x.pref - y.pref || x.bal - y.bal; });
      splits.forEach(function (sp) { add(sp.lines); });
    };
    // Three and four lines for tall, narrow rooms: no line starts with "&" or "and" if it can be helped, then fewer
    // lines, then the most balanced.
    var manyLines = function (text) {
      var words = String(text).split(' ');
      var splits = [];
      var walk = function (from, cuts, k) {
        if (cuts.length === k - 1) {
          var bounds = [0].concat(cuts, [words.length]);
          var l = []; var bad = 0;
          for (var b = 0; b < k; b++) {
            l.push(words.slice(bounds[b], bounds[b + 1]).join(' '));
            if (b > 0 && /^(&|and)$/i.test(words[bounds[b]])) { bad = 1; }
          }
          splits.push({ lines: l, bad: bad, k: k, max: Math.max.apply(null, l.map(function (x) { return x.length; })) });
          return;
        }
        for (var c = from; c < words.length; c++) { walk(c + 1, cuts.concat([c]), k); }
      };
      [3, 4].forEach(function (k) { if (words.length >= k) { walk(1, [], k); } });
      splits.sort(function (x, y) { return x.bad - y.bad || x.k - y.k || x.max - y.max; });
      splits.forEach(function (sp) { add(sp.lines); });
    };
    add([name]);
    twoLine(name);
    var abbr = name;
    if (!kn) { ABBREV.forEach(function (a) { abbr = abbr.replace(a[0], a[1]); }); }
    if (abbr !== name) { add([abbr]); twoLine(abbr); }
    manyLines(abbr);
    return out;
  }

  function visibleViewRect() {
    var ins = visibleInsets();
    var k = 1 / map.ppu;
    return { x: map.view.x + ins.l * k, y: map.view.y + ins.t * k, w: map.view.w - (ins.l + ins.r) * k, h: map.view.h - (ins.t + ins.b) * k };
  }

  function rectView(r) {
    var a = toView(r[0], r[1]); var b = toView(r[0] + r[2], r[1] + r[3]);
    return { x: Math.min(a[0], b[0]), y: Math.min(a[1], b[1]), w: Math.abs(b[0] - a[0]), h: Math.abs(b[1] - a[1]) };
  }

  function intersect(a, b) {
    var x = Math.max(a.x, b.x); var y = Math.max(a.y, b.y);
    var w = Math.min(a.x + a.w, b.x + b.w) - x; var h = Math.min(a.y + a.h, b.y + b.h) - y;
    return w > 0 && h > 0 ? { x: x, y: y, w: w, h: h } : null;
  }

  function overlaps(a, b) { return a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h; }

  function lineSpec(text, kind) {
    if (kind === 'number') { return { text: text, size: 12, weight: 700, color: C.ink, tabular: true }; }
    if (kind === 'service') { return { text: text, size: 11, weight: 600, color: C.muted, spacing: 0.66 }; }
    if (kind === 'connector') { return { text: text, size: 11, weight: 700, color: C.ink }; }
    if (kind === 'area') { return { text: text, size: 11, weight: 500, color: C.muted, tabular: true }; }
    if (kind === 'minor') { return { text: text, size: 11, weight: 600, color: C.muted }; }
    return { text: text, size: 13, weight: 600, color: C.ink };
  }

  function linesSize(lines, kn) {
    var w = 0; var h = 0;
    lines.forEach(function (l) {
      w = Math.max(w, measure(l.text, l.size, l.weight, kn && !l.tabular) + (l.spacing ? l.spacing * l.text.length : 0));
      h += l.size * labelLH();
    });
    return { w: w, h: h - (lines.length ? lines[lines.length - 1].size * (labelLH() - 1.1) : 0) };
  }

  // CAD labels sit tighter (docs/05 §8.5).
  function labelLH() {
    var f = map.floor && S().payload ? floorOf(map.floor) : null;
    return f && f.plan && f.plan.schema === 'bw-plan/2' ? 1.18 : 1.3;
  }

  // Concise orientation label for a narrow fit view (docs/05 §8.5): "A241", "A247–48", "Lib", "Aryabhata".
  function orientationLabel(sp, kn) {
    var num = sp.room_no;
    if (num && /\d/.test(num)) {
      var two = /^([A-Za-z]*\d+)\s*&\s*[A-Za-z]*(\d+)$/.exec(num);
      return two ? two[1] + '–' + two[2].slice(-2) : num;
    }
    var name = kn ? sp.label_kn : sp.label;
    if (sp.kind === 'LIBRARY') { return kn ? (String(name || '').split(/\s+/).filter(function (w) { return /ಗ್ರಂಥಾಲಯ/.test(w); })[0] || String(name || '').split(/\s+/)[0]) : 'Lib'; }
    if (sp.kind === 'HALL' && name) { return String(name).split(/\s+/)[0]; }
    return null;
  }

  function fixtureFor(floorCode) {
    if (!map.fixtures) { map.fixtures = {}; }
    if (!map.fixtures[floorCode]) { map.fixtures[floorCode] = BW.planFixtures(floorOf(floorCode).plan); }
    return map.fixtures[floorCode];
  }

  function drawLabel(layer, cx, cy, lines, kn, attrs, rotate) {
    var u = function (px) { return px / map.ppu; };
    var p = viewToPlan(cx, cy);
    var rot = (map.portrait ? -90 : 0) + (rotate || 0);
    var g = svgEl('g', Object.assign({ transform: 'translate(' + p[0].toFixed(2) + ' ' + p[1].toFixed(2) + ')' + (rot ? ' rotate(' + rot + ')' : '') }, attrs || {}));
    var text = svgEl('text', { 'text-anchor': 'middle', 'paint-order': 'stroke', stroke: '#FFFFFF', 'stroke-width': u(3), 'stroke-linejoin': 'round', class: 'plan-label' });
    var lh = labelLH();
    var totalH = lines.reduce(function (a, l) { return a + l.size * lh; }, 0);
    var y = -totalH / 2;
    lines.forEach(function (l) {
      y += l.size * lh;
      text.appendChild(svgEl('tspan', {
        x: 0, y: u(y - l.size * 0.32).toFixed(3), 'font-size': u(l.size).toFixed(3), 'font-weight': l.weight, fill: l.color,
        'font-family': kn && !l.tabular ? KN_FONT : EN_FONT, 'letter-spacing': l.spacing ? u(l.spacing).toFixed(3) : null,
        lang: kn && !l.tabular ? 'kn' : null
      }, l.text));
    });
    g.appendChild(text);
    layer.appendChild(g);
  }

  // Room, stair, fixture and service labels, placed inside the visible part of each space and clear of every chip,
  // fixture symbol and earlier label (docs/05 §8.5).
  function renderLabels() {
    if (!map.svg || !S().payload || !map.view) { return; }
    var layer = map.svg.__layers.labels;
    BW.clear(layer);
    var s = S();
    var f = floorOf(map.floor);
    var kn = lang() === 'kn';
    var ppu = map.ppu;
    var zoom = map.fitView ? map.fitView.w / map.view.w : 1;
    var vis = visibleViewRect();
    var narrowFit = map.el.clientWidth < 600 && zoom < 1.6;
    var fx = fixtureFor(map.floor);
    var taken = map.chipBoxes.slice();
    fx.boxes.forEach(function (b) { var rv = rectView([b.x, b.y, b.w, b.h]); rv.kind = b.kind; taken.push(rv); });
    var route = activeRoute(s);
    var onRoute = {};
    (route ? route.nodes : []).forEach(function (c) { onRoute[c] = true; });
    // The route ribbon is an obstacle too: labels never sit on it.
    var half = 7 / ppu;
    (route ? route.segments || [] : []).forEach(function (sg) {
      if (sg.floor !== map.floor || !sg.polyline) { return; }
      for (var i = 1; i < sg.polyline.length; i++) {
        var a = toView(sg.polyline[i - 1][0], sg.polyline[i - 1][1]); var b = toView(sg.polyline[i][0], sg.polyline[i][1]);
        taken.push({ x: Math.min(a[0], b[0]) - half, y: Math.min(a[1], b[1]) - half, w: Math.abs(b[0] - a[0]) + 2 * half, h: Math.abs(b[1] - a[1]) + 2 * half });
      }
    });
    var hidden = {};
    [destinationCode(s), s.selected].forEach(function (c) { if (c) { hidden[c] = true; } });
    var stairShort = {};
    (f.plan.stairs || []).forEach(function (st) { stairShort[st.node] = st.label; });

    var place = function (spaceBox, layouts, attrs, anchor) {
      var area = intersect(spaceBox, vis);
      if (!area) { return false; }
      var av = anchor ? toView(anchor[0], anchor[1]) : null;
      var gap = 3 / ppu;
      for (var i = 0; i < layouts.length; i++) {
        var sz = linesSize(layouts[i], kn);
        var bw = (sz.w + 8) / ppu; var bh = sz.h / ppu;
        if (bw > area.w || bh + gap > area.h) { continue; }
        var cands = [[area.x + area.w / 2, area.y + area.h / 2], [area.x + area.w / 2, area.y + gap + bh / 2], [area.x + area.w / 2, area.y + area.h - gap - bh / 2]];
        if (av) {
          // The CAD label position first, slid inside the visible part of the room (docs/05 §8.5).
          cands.unshift([clamp(av[0], area.x + bw / 2, area.x + area.w - bw / 2), clamp(av[1], area.y + gap + bh / 2, area.y + area.h - gap - bh / 2)]);
        }
        if (area.w > area.h) { cands.push([area.x + gap + bw / 2, area.y + area.h / 2], [area.x + area.w - gap - bw / 2, area.y + area.h / 2]); }
        for (var j = 0; j < cands.length; j++) {
          var box = { x: cands[j][0] - bw / 2, y: cands[j][1] - bh / 2, w: bw, h: bh };
          if (taken.some(function (t) { return overlaps(t, box); })) { continue; }
          taken.push(box);
          drawLabel(layer, cands[j][0], cands[j][1], layouts[i], kn, attrs);
          return true;
        }
      }
      return false;
    };

    var spaces = (f.plan.spaces || []).slice();
    var rank = function (sp) {
      if (sp.kind === 'SERVICE') { return 4; }
      if (sp.kind === 'STAIR' || sp.kind === 'LIFT') { return 2; }
      return sp.node && onRoute[sp.node] ? 0 : 1;
    };
    spaces.sort(function (a, b) { return rank(a) - rank(b); });
    var fixturesDone = false;
    var drawFixtures = function () {
      fixturesDone = true;
      if (s.emergency) { return; }
      var inside = function (a, b) { return a.x >= b.x && a.y >= b.y && a.x + a.w <= b.x + b.w && a.y + a.h <= b.y + b.h; };
      fx.labels.forEach(function (lb) {
        var line = { text: lb.text, size: 11, weight: 700, color: lb.color, spacing: 0.44 };
        var sz = linesSize([line], false);
        var along = lb.along && !map.portrait;
        var bw = (along ? sz.h : sz.w) / ppu; var bh = (along ? sz.w : sz.h) / ppu;
        var a = toView(lb.ax, lb.ay);
        var gap = 3 / ppu;
        // Beside the symbol on its preferred side, else the opposite one; always inside the fixture's own room.
        [lb.side, [-lb.side[0], -lb.side[1]]].some(function (sd) {
          var probe = [lb.ax + sd[0] * 2, lb.ay + sd[1] * 2];
          var room = (f.plan.spaces || []).filter(function (sp) { var r = sp.rect; return probe[0] > r[0] && probe[0] < r[0] + r[2] && probe[1] > r[1] && probe[1] < r[1] + r[3]; })[0];
          var side = map.portrait ? [-sd[1], sd[0]] : sd;
          var cx = a[0] + side[0] * (gap + bw / 2); var cy = a[1] + side[1] * (gap + bh / 2);
          var box = { x: cx - bw / 2, y: cy - bh / 2, w: bw, h: bh };
          if (room) {
            // Slide along the symbol's edge to stay inside the room.
            var rr = rectView(room.rect);
            if (side[0] !== 0) { box.y = clamp(box.y, rr.y, rr.y + rr.h - box.h); } else { box.x = clamp(box.x, rr.x, rr.x + rr.w - box.w); }
            cx = box.x + bw / 2; cy = box.y + bh / 2;
            if (!inside(box, rr)) { return false; }
          }
          if (!inside(box, vis)) { return false; }
          // "UP" belongs on its own flight, next to the arrow's tail.
          if (taken.some(function (t) { return overlaps(t, box) && !(lb.kind === 'up' && t.kind === 'stair'); })) { return false; }
          taken.push(box);
          drawLabel(layer, cx, cy, [line], false, { 'data-fixture': lb.kind }, along ? -90 : 0);
          return true;
        });
      });
    };
    spaces.forEach(function (sp) {
      var kind = sp.kind;
      if (rank(sp) >= 3 && !fixturesDone) { drawFixtures(); }
      if (s.emergency && kind !== 'STAIR' && kind !== 'REFUGE' && kind !== 'FOYER') { return; }
      if (sp.node && hidden[sp.node]) { return; }
      var name = kn ? sp.label_kn : sp.label;
      var layouts = [];
      if (kind === 'SERVICE') {
        if (zoom < 1.6 || !name) { return; }
        var svc = kn ? name : name.toUpperCase();
        nameLayouts(svc, kn).slice(0, 3).forEach(function (ls) { layouts.push(ls.map(function (t) { return lineSpec(t, 'service'); })); });
      } else if (kind === 'STAIR' || kind === 'LIFT') {
        if (!name) { return; }
        var names = [name];
        if (stairShort[sp.node] && stairShort[sp.node] !== name && !kn) { names.push(stairShort[sp.node]); }
        names.forEach(function (nm) { nameLayouts(nm, kn).slice(0, 2).forEach(function (ls) { layouts.push(ls.map(function (t) { return lineSpec(t, 'connector'); })); }); });
      } else {
        var num = sp.room_no;
        // A code without digits ("Semr-Adm") follows the name as a subtitle (docs/05 §8.5).
        var code = num && !/\d/.test(num);
        var head = num && !code ? [lineSpec(num, 'number')] : [];
        var tail = code ? [lineSpec(num, 'number')] : [];
        var named = []; var plain = []; var small = [];
        // The number has its own line, so a name that contains it drops it ("Class Room A241" → "Class Room").
        var bare = num && name && name.indexOf(num) >= 0 ? name.replace(num, ' ').replace(/\s{2,}/g, ' ').trim() : name;
        if (bare && bare !== num) {
          nameLayouts(bare, kn).forEach(function (ls) {
            var nl = ls.map(function (t) { return lineSpec(t, 'name'); });
            named.push(head.concat(nl, tail));
            if (code) { plain.push(nl); }
            small.push(head.concat(nl.map(function (l) { return Object.assign({}, l, { size: 11 }); })));
          });
        }
        // The printed area joins only when everything fits, so the fit view keeps number and name (docs/05 §8.5).
        if (sp.area_m2) { named.forEach(function (ls) { layouts.push(ls.concat([lineSpec(sp.area_m2 + ' m²', 'area')])); }); }
        layouts = layouts.concat(named, plain, small);
        if (head.length) { layouts.push(head); layouts.push([Object.assign(lineSpec(num, 'number'), { size: 11 })]); }
      }
      if (layouts.length) {
        var box = rectView(sp.label_rect || sp.rect);
        var ok = place(box, layouts, { 'data-space': sp.id }, sp.label_at || null);
        var short = !ok && narrowFit ? orientationLabel(sp, kn) : null;
        if (short) {
          var sl = 6 / ppu;
          var o11 = function (t) { return Object.assign(lineSpec(t, 'number'), { size: 11 }); };
          var olay = [[o11(short)]];
          var dash = short.indexOf('–');
          if (dash > 0) { olay.push([o11(short.slice(0, dash)), o11(short.slice(dash))]); }
          place({ x: box.x - sl, y: box.y - sl, w: box.w + 2 * sl, h: box.h + 2 * sl }, olay, { 'data-space': sp.id, 'data-orientation': '' }, sp.label_at || null);
        }
      }
    });
    if (!fixturesDone) { drawFixtures(); }
    // The CAD sheet title at its drawing position (docs/05 §8.3.1), muted, wherever it stays clear.
    if (!s.emergency && f.plan.title && f.plan.title.text && f.plan.title.at) {
      var ta = f.plan.title.at;
      var tl = [{ text: f.plan.title.text, size: 12, weight: 600, color: C.muted }];
      var tsz = linesSize(tl, false);
      var tw = (tsz.w + 8) / ppu; var th = (tsz.h + 6) / ppu;
      var tv = toView(ta[0], ta[1]);
      place({ x: tv[0] - tw / 2, y: tv[1] - th / 2, w: tw, h: th }, [tl], { 'data-plan-title': '' });
    }
    // Minor labels from 1.6× fit: corridor ids with their printed areas, staircase names (docs/05 §8.5).
    if (zoom >= 1.6 && !s.emergency && f.plan.schema === 'bw-plan/2') {
      (f.plan.stairs || []).forEach(function (st) {
        var nm = st.label || (st.node ? shortName(st.node) : '');
        if (!nm) { return; }
        var ls = nameLayouts(nm, kn && !st.label).slice(0, 3).map(function (l) { return l.map(function (t) { return lineSpec(t, 'connector'); }); });
        place(rectView(st.rect), ls, { 'data-stair-label': st.id });
      });
      (f.plan.circulation || []).forEach(function (c) {
        if (!c.label) { return; }
        var lines = [[lineSpec(c.label + (c.area_m2 ? ' · ' + c.area_m2 + ' m²' : ''), 'minor')], [lineSpec(c.label, 'minor')]];
        place(rectView(c.rect), lines, { 'data-circulation': c.id }, c.label_at || null);
      });
    }
  }

  // ---------------------------------------------------------------- hit layer (docs/05 §8.1 layer 11, §7.3.4)

  function renderHit() {
    if (!map.svg) { return; }
    var layer = map.svg.__layers.hit;
    Array.prototype.slice.call(layer.querySelectorAll('[data-extra]')).forEach(function (n) { n.remove(); });
    var s = S();
    var editing = s.ui.editHazards;
    layer.querySelectorAll('.hit-space').forEach(function (r) { r.style.pointerEvents = editing ? 'none' : ''; });
    var f = floorOf(map.floor);
    if (s.ui.picking) {
      s.payload.nodes.filter(function (n) { return n.floor === map.floor; }).forEach(function (n) {
        layer.appendChild(svgEl('circle', { 'data-extra': 'node', class: 'hit-rect', 'data-kind': 'node', 'data-code': n.code, cx: n.x, cy: n.y, r: 18 / map.ppu, stroke: 'none' }));
        layer.appendChild(svgEl('circle', {
          'data-extra': 'node', class: 'hit-node', 'data-kind': 'node', 'data-code': n.code, cx: n.x, cy: n.y, r: 5 / map.ppu,
          'stroke-width': 1.5, 'vector-effect': 'non-scaling-stroke', tabindex: 0, role: 'button', 'aria-label': nodeName(n.code)
        }));
      });
    }
    if (editing) {
      s.payload.edges.forEach(function (e) {
        var a = nodeOf(e.from); var b = nodeOf(e.to);
        if (e.type === 'STAIRS' || e.type === 'LIFT' || a.floor !== map.floor || b.floor !== map.floor) { return; }
        layer.appendChild(svgEl('polyline', {
          'data-extra': 'edge', class: 'hit-edge', 'data-kind': 'edge', 'data-code': e.code, points: ptsAttr(edgePoints(e)),
          'stroke-width': 22, tabindex: 0, role: 'button', 'aria-label': elementName(e.code)
        }));
      });
      (f.plan.stairs || []).forEach(function (st) {
        var r = st.rect;
        layer.appendChild(svgEl('rect', {
          'data-extra': 'stair', class: 'hit-rect', 'data-kind': 'stair', 'data-code': st.node, x: r[0], y: r[1], width: r[2], height: r[3],
          'vector-effect': 'non-scaling-stroke', tabindex: 0, role: 'button', 'aria-label': connectorName(st.node)
        }));
      });
      (f.plan.lifts || []).forEach(function (lf) {
        var r = lf.shaft;
        layer.appendChild(svgEl('rect', {
          'data-extra': 'lift', class: 'hit-rect', 'data-kind': 'lift', 'data-code': lf.node, x: r[0] - 4, y: r[1] - 4, width: r[2] + 8, height: r[3] + 8,
          'vector-effect': 'non-scaling-stroke', tabindex: 0, role: 'button', 'aria-label': tr('element.lift')
        }));
      });
      s.payload.nodes.filter(function (n) { return n.floor === map.floor && (n.type === 'EXIT' || n.type === 'ENTRANCE'); }).forEach(function (n) {
        layer.appendChild(svgEl('circle', {
          'data-extra': 'exit', class: 'hit-rect', 'data-kind': 'exit-node', 'data-code': n.code, cx: n.x, cy: n.y, r: 18,
          'vector-effect': 'non-scaling-stroke', tabindex: 0, role: 'button', 'aria-label': nodeName(n.code)
        }));
      });
    }
    renderFloorChangeChips(layer);
  }

  function floorChipSpecs() {
    var s = S();
    var route = activeRoute(s);
    var out = [];
    if (!route || !route.floor_changes || !map.floor) { return out; }
    var onFloor = {};
    (route.segments || []).forEach(function (sg) { onFloor[sg.floor] = true; });
    route.floor_changes.forEach(function (fc) {
      var from = nodeOf(fc.from_node);
      if (from && from.floor === map.floor) {
        var vars = { floor: floorShort(fc.to_floor), via: connectorShort(fc.from_node) };
        var up = fc.direction === 'UP';
        out.push({
          node: from, floor: fc.to_floor, icon: up ? 'up' : 'down',
          text: tr(up ? 'map.up_via' : 'map.down', vars), aria: tr(up ? 'map.up_aria' : 'map.down_aria', vars)
        });
      }
    });
    if (!onFloor[map.floor]) {
      var through = (route.nodes || []).map(nodeOf).filter(function (n) { return n && n.floor === map.floor; })[0];
      var target = route.floors && route.floors[route.floors.length - 1];
      if (through && target) {
        var t = tr('floor.continues', { floor: floorName(target) });
        out.push({ node: through, floor: target, text: t, aria: t });
      }
    }
    return out;
  }

  // Floor-change chips sit under their connector, slide inside the viewport and flip above it near the bottom edge.
  function floorChipOpts(c, color) {
    var w = chipWidth(c.text, { icon: c.icon });
    var pl = chipPlacement(c.node.x, c.node.y, w, 0, 16 + 24);
    return { fill: color, color: '#FFFFFF', y: pl.flipUp ? -16 - 24 : 16, button: true, outline: '#FFFFFF', icon: c.icon, shift: pl.shift };
  }

  function renderFloorChangeChips(layer) {
    var color = routeColor(S());
    floorChipSpecs().forEach(function (c) { layer.appendChild(floorChip(c, color)); });
  }

  function floorChip(c, color) {
    var g = markerGroup(c.node.x, c.node.y, {
      'data-extra': 'floorchip', 'data-kind': 'floor-change', 'data-floor': c.floor, tabindex: 0, role: 'button', 'aria-label': c.aria
    });
    var o = floorChipOpts(c, color);
    var placed = map.floorChips && map.floorChips[c.node.code + '>' + c.floor];
    if (placed) { o.y = placed.y; o.shift = placed.shift; }
    g.appendChild(chipShape(c.text, o).g);
    return g;
  }

  function renderMapSummary() {
    var s = S();
    var parts = [tr('map.summary', { floor: floorName(map.floor) })];
    if (s.start) { parts.push(tr('map.summary_start', { start: nodeName(s.start.code) })); }
    var r = activeRoute(s);
    var dest = destinationCode(s);
    if (r && dest) { parts.push(tr('map.summary_route', { dest: placeName(dest), d: round(r.distance_m) })); }
    $('map-summary').textContent = parts.join(' ');
    map.el.setAttribute('aria-label', tr('map.region', { floor: floorName(map.floor) }));
  }

  // ================================================================ panel sections (memoised so inputs keep focus)

  var sections = {};
  var sectionPrev = null;

  // Sections keep their DOM position unless the order changes, so a focused control inside is never moved.
  function section(host, name, key, build) {
    var sec = sections[name];
    if (!sec) {
      sec = { el: BW.el('div', { class: 'psec', 'data-section': name }), key: null };
      sections[name] = sec;
    }
    var expected = sectionPrev ? sectionPrev.nextSibling : host.firstChild;
    if (sec.el !== expected) { host.insertBefore(sec.el, expected); }
    sectionPrev = sec.el;
    if (key === null) { sec.el.hidden = true; sec.key = null; return; }
    sec.el.hidden = false;
    if (sec.key === key) { return; }
    var active = document.activeElement;
    var focusKey = active && sec.el.contains(active) ? active.getAttribute('data-focus') : null;
    sec.key = key;
    BW.clear(sec.el);
    build(sec.el);
    if (focusKey) {
      var again = sec.el.querySelector('[data-focus="' + focusKey + '"]');
      if (again) { again.focus(); }
    }
  }

  function btn(label, attrs, iconName) {
    var a = Object.assign({ type: 'button', class: 'btn btn--secondary' }, attrs || {});
    var iconOnly = / btn--icon\b/.test(' ' + a.class);
    return BW.el('button', a, [iconName ? BW.icon(iconName) : null, BW.el('span', { class: iconOnly ? 'visually-hidden' : null, text: label })]);
  }

  function statusChip(text, mod, iconName) {
    return BW.el('span', { class: 'status-chip status-chip--' + mod }, [iconName ? BW.icon(iconName) : null, BW.el('span', { text: text })]);
  }

  function renderPanel(s) {
    var host = $('panel-body');
    if (!host || !s.payload) { return; }
    sectionPrev = null;
    var L = lang();
    var ins = instructions(s);
    var route = activeRoute(s);
    var emergency = s.emergency;

    // peek block: the part of the sheet that is visible at 136 px
    var peekKind = emergency ? 'emergency'
      : s.ui.stepMode && route ? 'step'
      : route ? 'route'
      : s.routing ? 'computing'
      : s.route && s.route.status === 'NO_ROUTE' ? 'noroute'
      : 'idle';
    section(host, 'peek', [L, peekKind, peekKind === 'step' ? s.ui.stepIndex : '', routeIdentity(s), route ? round(route.distance_m) + '/' + route.eta_s : '', destinationCode(s), !!s.start, s.routing, s.route && s.route.status, s.ui.arrived, s.plat.assets.length, s.ui.safety].join('|'), function (el) {
      el.className = 'psec peek';
      el.setAttribute('data-kind', peekKind);
      if (peekKind === 'idle') {
        el.appendChild(BW.el('h2', { class: 'peek-title', text: tr('search.placeholder') }));
        el.appendChild(quickChips());
      } else if (peekKind === 'computing') {
        el.appendChild(BW.el('p', { class: 'peek-title', 'aria-busy': 'true', text: tr('route.computing') }));
      } else if (peekKind === 'noroute') {
        el.appendChild(BW.el('div', { class: 'row row--between' }, [
          BW.el('p', { class: 'peek-title', text: tr('route.none_title') }),
          btn(tr('route.clear'), { class: 'btn btn--quiet', 'data-action': 'route-clear' }, 'close')
        ]));
      } else if (peekKind === 'route') {
        var dest = destinationCode(s);
        el.appendChild(BW.el('div', { class: 'row row--between' }, [
          BW.el('div', { class: 'start-row__text' }, [
            BW.el('p', { class: 'start-row__title', text: tr('route.to', { name: placeName(dest) }) }),
            BW.el('p', { class: 'card__meta', text: tr('route.meta_short', { d: round(route.distance_m), t: BW.fmtMinutes(route.eta_s) }) })
          ]),
          s.routeKind === 'preview' ? null : btn(tr('route.start'), { class: 'btn btn--primary', 'data-action': 'route-start', 'data-focus': 'peek-start' })
        ]));
      } else if (peekKind === 'step') {
        var cur = ins[s.ui.stepIndex];
        el.appendChild(BW.el('div', { class: 'step-head' }, [
          BW.el('p', { class: 'step-card__meta', text: tr('step.of', { n: s.ui.stepIndex + 1, total: ins.length, d: BW.fmtMeters(cur.distance_m) + ' m' }) }),
          BW.el('div', { class: 'row' }, [
            BW.icon(STEP_ICON[cur.type] || 'straight'),
            BW.el('p', { class: 'step-head__text', text: stepText(cur) })
          ]),
          BW.el('div', { class: 'row' }, [
            btn(tr('step.prev'), { class: 'btn btn--secondary btn--icon', 'data-action': 'step-prev', 'aria-label': tr('step.prev'), 'data-focus': 'peek-prev', disabled: s.ui.stepIndex === 0 }, 'chevron-left'),
            btn(tr('step.next'), { class: 'btn btn--primary', 'data-action': 'step-next', 'data-focus': 'peek-next', disabled: s.ui.stepIndex >= ins.length - 1 }, 'chevron-right'),
            btn(tr('step.speak'), { class: 'btn btn--quiet', 'data-action': 'step-speak', 'data-focus': 'peek-speak' }, 'speaker'),
            isJunction(cur.node) && s.ui.stepIndex > 0 ? btn(tr('step.here'), { class: 'btn btn--secondary', 'data-action': 'im-here', 'data-code': cur.node, 'data-focus': 'peek-here' }, 'here') : null
          ])
        ]));
      } else {
        emergencyPeek(el, s);
      }
    });

    if (emergency) {
      section(host, 'refuge', null);
      section(host, 'place', null);
      section(host, 'pending', null);
      section(host, 'route', null);
      section(host, 'emergency', [L, s.routing, s.route ? JSON.stringify([s.route.status, s.route.reason, activeRoute(s) && activeRoute(s).nodes, s.route.shelter && s.route.shelter.code]) : '', s.ui.stepIndex, s.ui.arrived, !!s.start, s.ui.emergencyPicker].join('|'), function (el) { emergencyBody(el, s); });
      section(host, 'sos', sosKey(s), function (el) { sosBlock(el, s); });
      section(host, 'calls', [L, s.config && s.config.campus_security_phone].join('|'), function (el) { el.appendChild(callButtons(s)); });
      section(host, 'controls', [L, s.profile].join('|'), function (el) { el.className = 'psec controls'; el.appendChild(profileControl(s, true)); });
      section(host, 'start', startKey(s), function (el) { startRow(el, s); });
      section(host, 'steps', null);
    } else {
      section(host, 'emergency', null);
      section(host, 'calls', null);
      var refugeArrival = s.start && s.start.verified && nodeOf(s.start.code) && nodeOf(s.start.code).type === 'REFUGE';
      section(host, 'refuge', refugeArrival ? [L, s.start.code].join('|') : null, function (el) { refugeCard(el, s); });
      section(host, 'sos', s.ui.sosOpen || refugeArrival ? sosKey(s) : null, function (el) { sosBlock(el, s); });
      section(host, 'start', startKey(s), function (el) { startRow(el, s); });
      section(host, 'place', s.selected && !route ? [L, s.selected, !!s.start].join('|') : null, function (el) { placeCard(el, s); });
      section(host, 'pending', s.pending && !s.start ? [L, JSON.stringify(s.pending)].join('|') : null, function (el) {
        el.appendChild(BW.el('div', { class: 'notice' }, [BW.icon('info'), BW.el('p', { text: tr('route.need_start', { dest: pendingLabel(s.pending) }) })]));
      });
      section(host, 'controls', [L, s.profile, s.avoidCrowds].join('|'), function (el) {
        el.className = 'psec controls hide-peek';
        el.appendChild(profileControl(s, false));
        el.appendChild(avoidSwitch(s));
      });
      section(host, 'route', routeKey(s), function (el) { routeCard(el, s); });
      section(host, 'steps', route && ins.length ? [L, routeIdentity(s), s.ui.stepIndex, s.ui.stepMode].join('|') : null, function (el) { stepList(el, s, false); });
    }
    // Live-data and map-version details are for operators; visitors see offline and stale states as banners (docs/05 §6.3).
    section(host, 'tools', L, function (el) { sheetTools(el); });
  }

  function pendingLabel(p) {
    if (!p) { return ''; }
    if (p.codes && p.codes.length > 1) { return VI.format('voice.dest.many', lang()); }
    return placeName(p.code || (p.codes && p.codes[0]));
  }

  function quickChips() {
    var row = BW.el('div', { class: 'chips chips--scroll', role: 'group', 'aria-label': tr('chip.group') });
    row.appendChild(btn(tr('chip.washroom'), { class: 'chip', 'data-action': 'quick-washroom' }, 'wc'));
    row.appendChild(btn(tr('chip.lift'), { class: 'chip', 'data-action': 'quick-lift' }, 'lift'));
    if (S().plat.assets.length) {
      row.appendChild(btn(tr('chip.safety'), { class: 'chip', 'data-action': 'safety-toggle', 'aria-pressed': S().ui.safety ? 'true' : 'false' }, 'extinguisher'));
    }
    // Full label on desktop; a concise one on phones, with the full name kept as the accessible name (docs/05 §7.3).
    var dual = function (long, short, attrs, iconName) {
      return BW.el('button', Object.assign({ type: 'button', 'aria-label': long }, attrs), [BW.icon(iconName),
        BW.el('span', { class: 'chip__long', text: long }), BW.el('span', { class: 'chip__short', 'aria-hidden': 'true', text: short })]);
    };
    row.appendChild(dual(tr('chip.office'), tr('chip.office_short'), { class: 'chip', 'data-action': 'quick-office' }, 'layers'));
    row.appendChild(dual(tr('chip.exit'), tr('chip.exit_short'), { class: 'chip chip--danger', 'data-action': 'quick-exit' }, 'exit-run'));
    return row;
  }

  function startKey(s) {
    var st = s.start;
    return [lang(), st ? st.code : '', st ? st.verified : '', st ? (startAged(st) ? minutesSince(st.verifiedAt) : 'fresh') : '', s.ui.startOptions, s.emergency].join('|');
  }

  function startRow(el, s) {
    var st = s.start;
    if (!st) {
      el.appendChild(BW.el('h2', { class: 'peek-title', text: tr('start.none') }));
      el.appendChild(startActions());
      return;
    }
    var aged = startAged(st);
    var kind = st.verified ? 'qr' : 'manual';
    var text = BW.el('div', { class: 'start-row__text' });
    if (st.verified) {
      text.appendChild(BW.el('p', { class: 'start-row__title', text: tr('start.qr') }));
      text.appendChild(BW.el('p', { class: 'start-row__name', text: nodeName(st.code) }));
      text.appendChild(aged
        ? BW.el('p', { class: 'start-row__meta', text: tr('start.aged', { n: minutesSince(st.verifiedAt) }) + ' · ' + tr('start.aged_hint') })
        : BW.el('p', null, statusChip(tr('start.badge'), 'route', 'check')));
    } else {
      text.appendChild(BW.el('p', { class: 'start-row__title', text: tr('start.label', { name: nodeName(st.code) }) }));
      text.appendChild(BW.el('p', null, statusChip(tr('start.manual'), 'muted')));
    }
    // Change start with Share under it, beside the start text (docs/05 §14.6: a tight desktop panel).
    var side = BW.el('div', { class: 'start-row__actions' }, [
      btn(tr('start.change'), { class: 'btn btn--quiet', 'data-action': 'start-change', 'aria-expanded': s.ui.startOptions ? 'true' : 'false', 'data-focus': 'start-change' }),
      s.emergency ? null : btn(tr('share.short'), { class: 'btn btn--quiet', 'data-action': 'share', 'data-kind': 'here', 'data-code': st.code, 'aria-label': tr('share.here'), title: tr('share.here') }, 'share')
    ]);
    el.appendChild(BW.el('div', { class: 'start-row', 'data-kind': kind }, [
      BW.el('span', { class: 'start-row__icon' }, BW.icon('locate')),
      text,
      side
    ]));
    if (s.ui.startOptions) { el.appendChild(startActions()); }
  }

  function startActions() {
    return BW.el('div', { class: 'start-actions' }, [
      btn(tr('start.scan'), { 'data-action': 'scan', 'data-focus': 'sa-scan' }, 'qr'),
      btn(tr('start.map'), { 'data-action': 'start-map', 'data-focus': 'sa-map' }, 'locate'),
      btn(tr('start.pick'), { 'data-action': 'start-list', 'data-focus': 'sa-list' }, 'layers')
    ]);
  }

  function refugeCard(el, s) {
    var n = payloadNode(s.start.code);
    el.appendChild(BW.el('div', { class: 'card shelter' }, [
      BW.el('h2', { class: 'shelter__title' }, [BW.icon('refuge-shield'), BW.el('span', { text: tr('refuge.title', { name: VI.shortName(BW.nodeName(n, lang())) }) })]),
      BW.el('p', { text: tr('refuge.text') })
    ]));
  }

  function placeCard(el, s) {
    var n = payloadNode(s.selected);
    if (!n) { return; }
    var meta = [n.room_no ? tr('place.room', { room: n.room_no }) : null, floorName(n.floor)].filter(Boolean).join(' · ');
    var o = s.plat.overrides[n.code];
    var staff = s.plat.staff.filter(function (x) { return x.node_code === n.code; });
    var room = s.plat.timetable && s.plat.timetable.has_timetable ? s.plat.timetable.rooms.filter(function (r) { return r.node_code === n.code; })[0] : null;
    var desc = o ? ((lang() === 'kn' && o.description_kn) || o.description) : null;
    el.appendChild(BW.el('div', { class: 'card card--flat' }, [
      BW.el('div', { class: 'row row--between' }, [
        BW.el('h2', { class: 'card__title', text: nodeName(n.code) }),
        btn(tr('common.close'), { class: 'btn btn--quiet btn--icon', 'data-action': 'place-close', 'aria-label': tr('common.close') }, 'close')
      ]),
      overrideName(n.code) ? BW.el('p', { class: 'place-card__meta', text: tr('place.dataset_name', { name: BW.nodeName(n, lang()) }) }) : null,
      BW.el('p', { class: 'place-card__meta', text: meta }),
      desc ? BW.el('p', { class: 'small', text: desc }) : null,
      room ? timetablePill(room) : null,
      staff.length ? BW.el('div', { class: 'place-staff' }, [
        BW.el('h3', { class: 'section-title', text: tr('place.staff') }),
        BW.el('ul', { class: 'place-staff__list' }, staff.map(function (x) {
          return BW.el('li', null, [BW.el('strong', { text: lang() === 'kn' && x.full_name_kn ? x.full_name_kn : x.full_name }),
            BW.el('span', { class: 'muted', text: [x.designation, x.seat_label].filter(Boolean).join(' · ') })]);
        }))
      ]) : null,
      BW.el('div', { class: 'card__actions' }, [
        btn(tr('place.route_here'), { class: 'btn btn--primary', 'data-action': 'route-here', 'data-code': n.code, 'data-focus': 'place-route' }, 'arrow-right'),
        btn(tr('place.start_here'), { 'data-action': 'start-here', 'data-code': n.code, 'data-focus': 'place-start' }, 'locate'),
        btn(tr('share.meet'), { 'data-action': 'share', 'data-kind': 'meet', 'data-code': n.code }, 'share')
      ])
    ]));
  }

  // "In Session" / "Available Now" (docs/05 §14.9); sample sessions carry a tag.
  function timetablePill(room) {
    var cur = room.current; var next = room.next;
    var sample = (cur && cur.is_sample) || (!cur && next && next.is_sample);
    var title = cur ? (lang() === 'kn' && cur.title_kn ? cur.title_kn : cur.title) : null;
    var text = cur ? tr('tt.in_session', { end: cur.end, title: title }) : next ? tr('tt.available_next', { next: next.start }) : tr('tt.available_day');
    return BW.el('p', { class: 'place-tt' }, [
      BW.el('span', { class: 'pill-state', 'data-state': room.state, text: room.state === 'IN_SESSION' ? tr('tt.pill_session') : tr('tt.pill_free') }),
      BW.el('span', { class: 'small', text: text }),
      sample ? BW.el('span', { class: 'tag tag--sample', text: tr('tt.sample') }) : null
    ]);
  }

  function profileControl(s, compact) {
    var fs = BW.el('fieldset', { class: 'seg', 'data-profile': '' });
    fs.appendChild(BW.el('legend', { text: tr('profile.label') }));
    ['standard', 'accessible'].forEach(function (p) {
      var input = BW.el('input', { type: 'radio', name: compact ? 'profile-e' : 'profile', value: p, checked: s.profile === p, 'data-focus': 'profile-' + p });
      fs.appendChild(BW.el('label', { class: 'seg__opt' }, [input, BW.el('span', null, [p === 'accessible' ? BW.icon('wheelchair', 'icon--sm') : null, document.createTextNode(tr('profile.' + p))])]));
    });
    return fs;
  }

  function avoidSwitch(s) {
    return BW.el('label', { class: 'switch' }, [
      BW.el('span', { text: tr('crowd.avoid') }),
      BW.el('input', { type: 'checkbox', role: 'switch', 'data-avoid': '', checked: s.avoidCrowds, 'data-focus': 'avoid' })
    ]);
  }

  function audioSwitch(s, id) {
    return BW.el('label', { class: 'switch' }, [
      BW.el('span', { text: tr('route.audio') }),
      BW.el('input', { type: 'checkbox', role: 'switch', 'data-audio': '', checked: s.audio, 'data-focus': id, hidden: !ttsAvailable() })
    ]);
  }

  function ttsAvailable() { return 'speechSynthesis' in window; }

  function routeKey(s) {
    if (s.routing && !s.route) { return lang() + '|computing'; }
    if (s.routeError) { return lang() + '|error|' + s.routeError; }
    if (!s.route) { return null; }
    var r = activeRoute(s);
    return [lang(), s.routeKind, s.route.status, s.route.reason, r ? r.nodes.join('>') : '', r ? round(r.distance_m) + '/' + r.eta_s : '', (s.route.warnings || []).join(','), s.routeSource, s.profile, s.audio, s.ui.stepMode, stepCardShown(s)].join('|');
  }

  function routeCard(el, s) {
    if (s.routing && !s.route) {
      el.appendChild(BW.el('div', { class: 'card card--flat', 'aria-busy': 'true' }, BW.el('p', { class: 'muted', text: tr('route.computing') })));
      return;
    }
    if (s.routeError) {
      el.appendChild(BW.el('div', { class: 'card card--alert card--flat' }, [
        BW.el('p', { class: 'card__title', text: tr('route.none_title') }),
        BW.el('p', { text: tr('common.network_error') })
      ]));
      return;
    }
    var res = s.route;
    if (res.status === 'NO_ROUTE') {
      el.appendChild(BW.el('div', { class: 'card card--alert card--flat', role: 'status' }, [
        BW.el('p', { class: 'card__title', text: tr('route.none_title') }),
        BW.el('p', { text: lang() === 'kn' ? res.message_kn : res.message_en }),
        BW.el('div', { class: 'card__actions' }, [btn(tr('route.clear'), { class: 'btn btn--quiet', 'data-action': 'route-clear' }, 'close')])
      ]));
      return;
    }
    var r = activeRoute(s);
    if (!r) { return; }
    var dest = destinationCode(s);
    var via = viaText(r);
    var meta = via ? tr('route.meta', { d: round(r.distance_m), t: BW.fmtMinutes(r.eta_s), via: via }) : tr('route.meta_short', { d: round(r.distance_m), t: BW.fmtMinutes(r.eta_s) });
    var chips = BW.el('div', { class: 'chips' });
    var warnings = res.warnings || [];
    if (s.routeKind === 'route' && s.profile === 'accessible') { chips.appendChild(statusChip(tr('route.stepfree'), 'access', 'wheelchair')); }
    if (warnings.indexOf('CROWD_DETOUR') >= 0 && r.crowd && r.crowd.avoided_feeds && r.crowd.avoided_feeds.length) {
      chips.appendChild(statusChip(tr('route.avoiding', { zone: feedName(r.crowd.avoided_feeds[0].feed_code) }), 'amber'));
    }
    if (warnings.indexOf('CROWD_HEAVY_ON_ROUTE') >= 0 || warnings.indexOf('CROWD_MODERATE_ON_ROUTE') >= 0) {
      chips.appendChild(statusChip(tr('route.crowded'), 'amber', 'warning'));
    }
    if (s.routeSource === 'local') { chips.appendChild(statusChip(tr('route.local'), 'muted')); }
    var actions = BW.el('div', { class: 'card__actions' });
    if (s.routeKind === 'route') {
      actions.appendChild(btn(s.ui.stepMode ? tr('step.next') : tr('route.start'), { class: 'btn btn--primary', 'data-action': s.ui.stepMode ? 'step-next' : 'route-start', 'data-focus': 'route-start' }, s.ui.stepMode ? 'chevron-right' : 'arrow-right'));
      actions.appendChild(btn(tr('route.steps'), { 'data-action': 'route-steps', 'data-focus': 'route-steps' }, 'layers'));
    }
    // While the desktop step card shows, it carries the Audio switch; Clear route then fits the button row as an icon.
    var compact = stepCardShown(s);
    if (!compact) { actions.appendChild(audioSwitch(s, 'route-audio')); }
    actions.appendChild(compact
      ? btn(tr('route.clear'), { class: 'btn btn--quiet btn--icon', 'data-action': 'route-clear', 'data-focus': 'route-clear', title: tr('route.clear') }, 'close')
      : btn(tr('route.clear'), { class: 'btn btn--quiet', 'data-action': 'route-clear', 'data-focus': 'route-clear' }, 'close'));
    el.appendChild(BW.el('div', { class: 'card card--flat' }, [
      BW.el('h2', { class: 'card__title', text: tr('route.to', { name: placeName(dest) }) }),
      BW.el('p', { class: 'card__meta', text: meta }),
      chips.childNodes.length ? chips : null,
      actions
    ]));
    if (s.routeKind === 'route') { var cmp = compareCard(s); if (cmp) { el.appendChild(cmp); } }
  }

  // "Compare Standard vs. Step-Free" (docs/05 §14.6): both profiles computed on the device from the same start.
  function profileStats(route) {
    var g = S().graph; var risers = 0; var flights = 0; var grades = []; var lift = false;
    route.edges.forEach(function (c) {
      var e = g.edgeByCode[c];
      if (!e) { return; }
      if (e.type === 'STEPS') { risers += Math.round(Math.abs(e.rise_m || 0) / 0.15); }
      if (e.type === 'STAIRS') { flights++; }
      if (e.type === 'LIFT') { lift = true; }
      if (e.type === 'RAMP' && e.rise_m) { grades.push('1:' + (Math.round((e.distance_m / Math.abs(e.rise_m)) * 10) / 10)); }
    });
    return { d: round(route.distance_m), eta: route.eta_s, risers: risers, flights: flights, grades: grades, lift: lift };
  }
  function compareRoutes(s) {
    var dest = destinationCode(s);
    if (!s.start || !dest || !s.graph) { return null; }
    var st = effectiveState();
    var run = function (profile) { try { return R.route(s.graph, { from: s.start.code, to: dest, profile: profile, avoid_crowds: s.avoidCrowds }, st); } catch (err) { return null; } };
    var a = run('standard'); var b = run('accessible');
    if (!a || !b) { return null; }
    var ar = a.status === 'OK' ? a.route : null; var br = b.status === 'OK' ? b.route : null;
    if (!ar && !br) { return null; }
    if (ar && br && ar.edges.join('|') === br.edges.join('|')) { return null; }
    return { std: ar, acc: br };
  }
  function compareCard(s) {
    var c = compareRoutes(s);
    if (!c) { return null; }
    // One compact table: a column per profile, a row per figure (docs/05 §14.6).
    var cols = [[c.std, 'standard'], [c.acc, 'accessible']].map(function (p) { return { x: p[0] ? profileStats(p[0]) : null, kind: p[1] }; });
    var cell = function (col, fn) { return BW.el('td', { 'data-kind': col.kind, text: col.x ? fn(col.x) : '–' }); };
    var steps = function (x) { return x.risers || x.flights ? [x.risers ? BW.trn('cmp.risers', x.risers) : null, x.flights ? BW.trn('cmp.flights_short', x.flights) : null].filter(Boolean).join(' · ') : tr('cmp.nil'); };
    var row = function (label, fn) { return BW.el('tr', null, [BW.el('th', { scope: 'row', text: label })].concat(cols.map(function (col) { return cell(col, fn); }))); };
    var table = BW.el('table', { class: 'compare__table' }, [
      BW.el('thead', null, BW.el('tr', null, [BW.el('td')].concat([[tr('cmp.standard'), 'standard'], [tr('cmp.stepfree'), 'accessible']].map(function (h) { return BW.el('th', { scope: 'col', 'data-kind': h[1], text: h[0] }); })))),
      BW.el('tbody', null, [
        BW.el('tr', { class: 'compare__dist' }, [BW.el('th', { scope: 'row', text: tr('cmp.row_dist') })].concat(cols.map(function (col) {
          return BW.el('td', { 'data-kind': col.kind, text: col.x ? tr('cmp.dist', { d: col.x.d, t: BW.fmtMinutes(col.x.eta) }) : tr('cmp.none') });
        }))),
        row(tr('cmp.row_steps'), steps),
        row(tr('cmp.row_ramps'), function (x) { return x.grades.length ? x.grades.join(', ') : tr('cmp.nil'); }),
        row(tr('cmp.row_lift'), function (x) { return x.lift ? tr('cmp.yes') : tr('cmp.no'); })
      ])
    ]);
    var sum = null;
    if (c.std && c.acc) {
      var a = profileStats(c.std); var b = profileStats(c.acc);
      sum = tr('cmp.summary', { steps: BW.trn('cmp.risers', a.risers), flights: BW.trn('cmp.flights', a.flights), d: Math.max(0, b.d - a.d) });
    }
    return BW.el('section', { class: 'card card--flat compare', 'aria-labelledby': 'cmp-title' }, [
      BW.el('h2', { class: 'card__title', id: 'cmp-title' }, [BW.icon('compare'), BW.el('span', { text: tr('cmp.title') })]),
      table,
      sum ? BW.el('p', { class: 'small', text: sum }) : null,
      BW.el('label', { class: 'switch' }, [BW.el('span', { text: tr('cmp.show') }),
        BW.el('input', { type: 'checkbox', role: 'switch', 'data-compare-alt': '', checked: s.ui.compareAlt })])
    ]);
  }

  function stepList(el, s, big) {
    var ins = instructions(s);
    el.appendChild(BW.el('h2', { class: 'section-title', id: 'steps-title', text: tr('step.list') }));
    var ol = BW.el('ol', { class: 'steps', 'aria-labelledby': 'steps-title' });
    ol.style.setProperty('--route-color', routeColor(s));
    ins.forEach(function (it, i) {
      var cur = (s.ui.stepMode || s.emergency) && i === s.ui.stepIndex;
      var li = BW.el('li', {
        class: 'step', tabindex: 0, 'data-action': 'step-goto', 'data-index': i, 'data-focus': 'step-' + i,
        'aria-current': cur ? 'step' : null, 'data-done': (s.ui.stepMode || s.emergency) && i < s.ui.stepIndex ? 'true' : null
      }, [
        BW.icon(STEP_ICON[it.type] || 'straight', 'step__icon'),
        BW.el('span', { class: 'step__text', text: stepText(it) }),
        it.distance_m > 0 ? BW.el('span', { class: 'step__dist', text: BW.fmtMeters(it.distance_m) + ' m' }) : null
      ]);
      ol.appendChild(li);
    });
    el.appendChild(ol);
    if (big) { el.setAttribute('data-big', 'true'); }
  }



  function sheetTools(el) {
    el.className = 'psec sheet-tools';
    var fs = BW.el('fieldset', { class: 'seg seg--lang', 'data-lang-switch': '' }, [
      BW.el('legend', { text: tr('lang.label') }),
      BW.el('label', { class: 'seg__opt' }, [BW.el('input', { type: 'radio', name: 'lang-m', value: 'en', 'data-lang-option': '', checked: lang() === 'en' }), BW.el('span', { lang: 'en', text: 'EN' })]),
      BW.el('label', { class: 'seg__opt' }, [BW.el('input', { type: 'radio', name: 'lang-m', value: 'kn', 'data-lang-option': '', checked: lang() === 'kn' }), BW.el('span', { lang: 'kn', text: 'ಕನ್ನಡ' })])
    ]);
    el.appendChild(fs);
    BW.bindLangSwitch(el);
    el.appendChild(BW.el('div', { class: 'row' }, [
      btn(tr('start.scan'), { 'data-action': 'scan' }, 'qr'),
      btn(tr('drawer.open'), { 'data-action': 'drawer', 'aria-controls': 'drawer' }, 'cctv')
    ]));
  }

  // ---------------------------------------------------------------- emergency body (docs/05 §7.3.8–§7.3.9)

  function emergencyPeek(el, s) {
    var res = s.route;
    if (!s.start) { el.appendChild(BW.el('h2', { class: 'peek-title', text: tr('start.none') })); return; }
    if (!res || (s.routing && !res)) { el.appendChild(BW.el('p', { class: 'emergency-target', text: tr('emergency.computing') })); return; }
    if (res.status === 'NO_SAFE_ROUTE') {
      el.appendChild(BW.el('p', { class: 'emergency-target', text: res.shelter.mode === 'REFUGE' ? tr('shelter.refuge', { refuge: shelterName(res) }) : tr('shelter.in_place') }));
      return;
    }
    var r = activeRoute(s);
    if (s.ui.arrived || atExit(res)) {
      // One short status title in the sheet header; the full instruction lives once in the card (docs/05 §7.3.8).
      el.appendChild(BW.el('h2', { class: 'peek-title emergency-title', text: tr('emergency.at_exit', { assembly: assemblyShort(s) }) }));
      return;
    }
    var ins = instructions(s);
    el.appendChild(BW.el('p', { class: 'emergency-target', text: tr('emergency.to', { exit: placeName(res.exit.code), d: round(r.distance_m), t: BW.fmtMinutes(r.eta_s) }) }));
    el.appendChild(btn(tr('step.next'), { class: 'btn btn--exit next-btn', 'data-action': 'step-next', 'data-focus': 'e-next', disabled: !ins.length }, 'chevron-right'));
  }

  // "Assembly Point A — …" → "Assembly Point A" for the at-exit title.
  function assemblyShort(s) {
    var ap = (s.payload && s.payload.building.assembly_point) || '';
    return ap.split(/\s+[—–-]\s+/)[0] || ap;
  }

  function emergencyBody(el, s) {
    var res = s.route;
    if (!s.start) {
      el.appendChild(BW.el('p', { class: 'emergency-target', text: tr('emergency.where') }));
      el.appendChild(btn(tr('start.scan'), { class: 'btn btn--secondary btn--lg btn--block', 'data-action': 'scan' }, 'qr'));
      el.appendChild(emergencyPicker(s));
      return;
    }
    if (!res) { el.appendChild(BW.el('p', { class: 'muted', text: tr('emergency.computing') })); return; }
    if (res.status === 'NO_SAFE_ROUTE') { el.appendChild(shelterCard(s, res)); }
    else if (s.ui.arrived || atExit(res)) {
      el.appendChild(BW.el('div', { class: 'card card--flat' }, [
        BW.el('p', { class: 'emergency-target', text: tr('emergency.arrived', { assembly: s.payload.building.assembly_point || '' }) }),
        btn(tr('emergency.safe'), { class: 'btn btn--exit btn--lg btn--block', 'data-action': 'safe', 'data-focus': 'safe-1' }, 'check')
      ]));
      return;
    } else {
      var advisories = (res.advisories || []).map(function (a) { return lang() === 'kn' ? a.text_kn : a.text_en; });
      if (advisories.length) { el.appendChild(BW.el('ul', { class: 'advisories' }, advisories.slice(0, 2).map(function (t) { return BW.el('li', null, [BW.icon('info', 'icon--sm'), BW.el('span', { text: t })]); }))); }
      var holder = BW.el('div');
      stepList(holder, s, true);
      el.appendChild(holder);
    }
    el.appendChild(btn(tr('emergency.safe'), { class: 'btn btn--secondary btn--block', 'data-action': 'safe', 'data-focus': 'safe-2' }, 'check'));
  }

  function emergencyPicker(s) {
    var wrap = BW.el('div', { class: 'picker', 'data-large': 'true' });
    floorsSorted().forEach(function (f) {
      var anchors = s.payload.nodes.filter(function (n) { return n.floor === f.floor_code && n.is_qr_anchor; }).sort(function (a, b) { return a.x - b.x; });
      wrap.appendChild(BW.el('h3', { class: 'section-title', text: BW.floorLabel(f, lang()) }));
      var ul = BW.el('ul', { class: 'picker__list' });
      anchors.forEach(function (n) {
        ul.appendChild(BW.el('li', null, BW.el('button', { type: 'button', class: 'picker__item', 'data-action': 'pick-start', 'data-code': n.code }, [BW.icon(TYPE_ICON[n.type] || 'locate'), BW.el('span', { text: BW.nodeName(n, lang()) })])));
      });
      wrap.appendChild(ul);
    });
    return wrap;
  }

  function shelterName(res) {
    return lang() === 'kn' && res.shelter.name_kn ? res.shelter.name_kn : (res.shelter.name || nodeName(res.shelter.code));
  }

  // A start that is itself an exit evacuates with a single node and distance 0 (docs/04 §7.3).
  function atExit(res) {
    var r = res && res.route;
    return !!(res && res.status === 'SAFE_ROUTE' && r && r.nodes.length === 1);
  }

  function shelterCard(s, res) {
    var mode = res.shelter.mode;
    var card = BW.el('div', { class: 'card card--flat shelter', 'data-mode': mode });
    var title = mode === 'REFUGE' ? tr('shelter.refuge', { refuge: shelterName(res) }) : tr('shelter.in_place');
    card.appendChild(BW.el('h2', { class: 'shelter__title' }, [BW.icon(mode === 'REFUGE' ? 'refuge-shield' : 'warning'), BW.el('span', { text: title })]));
    var rr = activeRoute(s);
    if (mode === 'REFUGE' && rr && rr.distance_m > 0) { card.appendChild(BW.el('p', { class: 'emergency-target__meta', text: tr('route.meta_short', { d: round(rr.distance_m), t: BW.fmtMinutes(rr.eta_s) }) })); }
    card.appendChild(BW.el('p', { class: 'shelter__reason', text: tr('shelter.reason.' + res.reason) }));
    var steps = res.protocol ? (lang() === 'kn' ? res.protocol.steps_kn : res.protocol.steps_en) : [];
    if (mode === 'REFUGE') {
      card.appendChild(BW.el('ol', { class: 'protocol' }, steps.map(function (t) { return BW.el('li', { text: t }); })));
      var r = activeRoute(s);
      if (r && r.instructions && r.instructions.length > 1) {
        var holder = BW.el('div');
        stepList(holder, s, true);
        card.appendChild(holder);
      }
    } else {
      card.appendChild(BW.el('ul', { class: 'checklist' }, steps.map(function (t) { return BW.el('li', { text: t }); })));
    }
    return card;
  }

  function callButtons(s) {
    var grid = BW.el('div', { class: 'calls' });
    [['112', 'call.112'], ['101', 'call.101'], ['108', 'call.108']].forEach(function (c) {
      grid.appendChild(BW.el('a', { class: 'btn btn--secondary', href: telHref(c[0]) }, [BW.icon('phone', 'icon--sm'), BW.el('span', { text: tr(c[1]) })]));
    });
    var sec = s.config && s.config.campus_security_phone;
    if (sec && String(sec).replace(/[^0-9+]/g, '')) {
      grid.appendChild(BW.el('a', { class: 'btn btn--secondary btn--wide', href: telHref(sec) }, [BW.icon('phone', 'icon--sm'), BW.el('span', { text: tr('call.security') + ' ' + sec })]));
    }
    return grid;
  }

  // ---------------------------------------------------------------- SOS block (docs/05 §7.3.10)

  var sos = { status: 'idle', reference: null, serverMsg: null, people: 1, needs: null, message: '', retryAfter: null, lastClientRef: null };

  function sosKey(s) {
    return [lang(), sos.status, sos.reference, sos.serverMsg && sos.serverMsg.en, s.profile, s.emergency, s.route && s.route.status].join('|');
  }

  function sosSource(s) {
    if (s.ui.sosSource) { return s.ui.sosSource; }
    if (s.emergency && s.route && s.route.status === 'NO_SAFE_ROUTE') { return 'NO_SAFE_ROUTE'; }
    if (s.start && nodeOf(s.start.code) && nodeOf(s.start.code).type === 'REFUGE') { return 'REFUGE'; }
    return 'MANUAL_SOS';
  }

  function sosNeeds(s) { return sos.needs ? sos.needs.slice() : (s.profile === 'accessible' ? ['WHEELCHAIR'] : []); }

  function sosBlock(el, s) {
    el.className = 'psec sos';
    var sending = sos.status === 'sending';
    var showDetails = sos.status !== 'idle' || (s.emergency && s.route && s.route.status === 'NO_SAFE_ROUTE');
    if (sos.status !== 'idle' && sos.status !== 'sending') { el.appendChild(sosResult(s)); }
    var mainLabel = sending ? tr('sos.sending') : sos.reference ? tr('sos.update') : tr('sos.send');
    el.appendChild(BW.el('button', {
      type: 'button', class: 'btn btn--danger sos-btn', 'data-action': sos.reference ? 'sos-update' : 'sos-send',
      'data-focus': 'sos-main', 'aria-disabled': sending ? 'true' : null
    }, [BW.icon('sos'), BW.el('span', { text: mainLabel })]));
    if (!showDetails) { return; }
    var needs = sosNeeds(s);
    var details = BW.el('div', { class: 'sos-details' }, [
      BW.el('p', { class: 'section-title', text: tr('sos.details') }),
      BW.el('div', { class: 'chips', role: 'group', 'aria-label': tr('sos.needs') }, ['WHEELCHAIR', 'INJURY', 'SMOKE_EXPOSURE', 'MEDICAL', 'OTHER'].map(function (nd) {
        return BW.el('button', { type: 'button', class: 'chip', 'aria-pressed': needs.indexOf(nd) >= 0 ? 'true' : 'false', 'data-action': 'sos-need', 'data-need': nd, 'data-focus': 'need-' + nd, text: tr('need.' + nd) });
      })),
      BW.el('div', { class: 'row row--between' }, [
        BW.el('span', { class: 'field__label', id: 'sos-people-label', text: tr('sos.people') }),
        BW.el('div', { class: 'stepper', role: 'group', 'aria-labelledby': 'sos-people-label' }, [
          BW.el('button', { type: 'button', class: 'btn btn--secondary btn--icon', 'data-action': 'sos-people', 'data-delta': -1, 'aria-label': tr('sos.people_less'), 'data-focus': 'people-less' }, BW.icon('minus')),
          BW.el('output', { class: 'stepper__value', id: 'sos-people', 'aria-live': 'polite', text: String(sos.people) }),
          BW.el('button', { type: 'button', class: 'btn btn--secondary btn--icon', 'data-action': 'sos-people', 'data-delta': 1, 'aria-label': tr('sos.people_more'), 'data-focus': 'people-more' }, BW.icon('plus'))
        ])
      ]),
      BW.el('div', { class: 'field' }, [
        BW.el('label', { for: 'sos-message', text: tr('sos.message') }),
        BW.el('textarea', { id: 'sos-message', class: 'textarea', maxlength: 280, rows: 3, 'data-sos-message': '', 'data-focus': 'sos-message', 'aria-describedby': 'sos-counter' }),
        BW.el('p', { class: 'counter', id: 'sos-counter', text: tr('sos.message_hint', { n: sos.message.length }) })
      ])
    ]);
    details.querySelector('textarea').value = sos.message;
    el.appendChild(details);
  }

  function sosResult(s) {
    var box = BW.el('div', { class: 'sos-result', 'data-state': sos.status, role: sos.status === 'sent' ? 'status' : 'alert' });
    if (sos.status === 'sent') {
      box.appendChild(BW.el('p', { class: 'sos-result__head' }, [BW.icon('check'), BW.el('span', { text: tr('sos.sent') })]));
      box.appendChild(BW.el('p', { class: 'sos-ref', text: sos.reference }));
      if (sos.serverMsg) { box.appendChild(BW.el('p', { text: lang() === 'kn' ? sos.serverMsg.kn : sos.serverMsg.en })); }
    } else if (sos.status === 'queued') {
      box.appendChild(BW.el('p', { class: 'sos-result__head' }, [BW.icon('clock'), BW.el('span', { text: tr('sos.queued') })]));
      box.appendChild(BW.el('p', { class: 'muted', text: tr('sos.pending_ref') }));
    } else if (sos.status === 'rate') {
      box.appendChild(BW.el('p', { class: 'sos-result__head' }, [BW.icon('warning'), BW.el('span', { text: tr('sos.rate_limited') })]));
      box.appendChild(callButtons(s));
    } else {
      box.appendChild(BW.el('p', { class: 'sos-result__head' }, [BW.icon('warning'), BW.el('span', { text: tr('sos.error') })]));
      box.appendChild(callButtons(s));
    }
    return box;
  }

  // ---------------------------------------------------------------- step card (desktop) and floor pills

  function stepCardShown(s) {
    return instructions(s).length > 0 && !isMobile() && s.routeKind !== 'preview' &&
      !(s.route && s.route.status !== 'OK' && s.route.status !== 'SAFE_ROUTE' && !(s.route.status === 'NO_SAFE_ROUTE' && activeRoute(s)));
  }

  function renderStepCard(s) {
    var card = $('step-card');
    if (!card) { return; }
    var ins = instructions(s);
    var wasHidden = card.hidden;
    if (!stepCardShown(s)) {
      card.hidden = true;
      if (!wasHidden && !isMobile()) { window.requestAnimationFrame(refitKeepZoom); }
      return;
    }
    if (wasHidden) { window.requestAnimationFrame(refitKeepZoom); }
    var i = clamp(s.ui.stepIndex, 0, ins.length - 1);
    var key = [lang(), routeIdentity(s), i, s.audio].join('|');
    card.hidden = false;
    if (card.getAttribute('data-key') === key) { return; }
    var active = document.activeElement;
    var focusKey = active && card.contains(active) ? active.getAttribute('data-focus') : null;
    card.setAttribute('data-key', key);
    card.setAttribute('aria-label', tr('step.card'));
    card.setAttribute('role', 'region');
    BW.clear(card);
    var cur = ins[i];
    card.appendChild(BW.el('p', { class: 'step-card__meta', text: tr('step.of', { n: i + 1, total: ins.length, d: BW.fmtMeters(cur.distance_m) + ' m' }) }));
    card.appendChild(BW.el('p', { class: 'step-card__text', 'aria-live': 'polite', text: stepText(cur) }));
    if (ins[i + 1]) { card.appendChild(BW.el('p', { class: 'step-card__next', text: tr('step.then', { text: stepText(ins[i + 1]) }) })); }
    card.appendChild(BW.el('div', { class: 'step-card__controls' }, [
      btn(tr('step.prev'), { class: 'btn btn--secondary btn--icon', 'data-action': 'step-prev', 'aria-label': tr('step.prev'), disabled: i === 0, 'data-focus': 'sc-prev' }, 'chevron-left'),
      btn(tr('step.next'), { class: 'btn btn--primary btn--icon', 'data-action': 'step-next', 'aria-label': tr('step.next'), disabled: i >= ins.length - 1 && !s.emergency, 'data-focus': 'sc-next' }, 'chevron-right'),
      btn(tr('step.speak'), { class: 'btn btn--secondary', 'data-action': 'step-speak', 'data-focus': 'sc-speak' }, 'speaker'),
      audioSwitch(s, 'sc-audio')
    ]));
    if (focusKey) { var again = card.querySelector('[data-focus="' + focusKey + '"]'); if (again) { again.focus(); } }
  }

  function renderFloorPills(s) {
    var nav = $('floor-pills');
    if (!nav || !s.payload) { return; }
    var route = activeRoute(s);
    var routeFloors = {};
    if (route) { (route.nodes || []).forEach(function (c) { var n = nodeOf(c); if (n) { routeFloors[n.floor] = true; } }); }
    var startFloor = s.start && nodeOf(s.start.code) ? nodeOf(s.start.code).floor : null;
    var hazardFloors = {};
    hazardSpots().forEach(function (h) { hazardFloors[h.floor] = true; });
    var key = [lang(), map.floor, Object.keys(routeFloors).sort().join(','), startFloor, Object.keys(hazardFloors).sort().join(',')].join('|');
    if (nav.getAttribute('data-key') === key) { return; }
    nav.setAttribute('data-key', key);
    var focused = document.activeElement && nav.contains(document.activeElement) ? document.activeElement.getAttribute('data-floor') : null;
    BW.clear(nav);
    floorsSorted().slice().reverse().forEach(function (f) {
      var code = f.floor_code;
      var extra = [];
      if (routeFloors[code]) { extra.push(tr('floor.pill_route')); }
      if (startFloor === code) { extra.push(tr('floor.pill_start')); }
      if (hazardFloors[code]) { extra.push(tr('floor.pill_hazard')); }
      var b = BW.el('button', {
        type: 'button', class: 'floor-pill', 'data-action': 'floor', 'data-floor': code, 'aria-current': code === map.floor ? 'true' : 'false',
        'data-start': startFloor === code ? 'true' : null, 'aria-label': [BW.floorLabel(f, lang())].concat(extra).join(', ')
      }, [
        BW.el('span', { text: f.short_label, 'aria-hidden': 'true' }),
        routeFloors[code] ? BW.el('span', { class: 'floor-pill__route', 'aria-hidden': 'true' }) : null,
        hazardFloors[code] ? BW.el('span', { class: 'floor-pill__hazard', 'aria-hidden': 'true' }) : null
      ]);
      nav.appendChild(b);
    });
    if (focused) { var again = nav.querySelector('[data-floor="' + focused + '"]'); if (again) { again.focus(); } }
  }

  // ---------------------------------------------------------------- banners, ribbons, badges (docs/05 §7.3.11)

  function bannerEl(kind, iconName, text, action) {
    var b = BW.el('div', { class: 'banner banner--' + kind, role: kind === 'emergency' || kind === 'incident' ? 'alert' : 'status' }, [
      BW.icon(iconName), BW.el('p', { class: 'banner__text', text: text })
    ]);
    if (action) { b.appendChild(btn(action.label, Object.assign({ class: 'btn ' + (action.cls || 'btn--secondary') + ' banner__action' }, action.attrs), action.icon)); }
    return b;
  }

  function renderBanners(s) {
    var host = $('banners');
    if (!host) { return; }
    var list = [];
    if (s.emergency) { list.push(['emergency', 'exit-run', tr('emergency.banner'), null]); }
    if (s.ui.picking) { list.push(['pick', 'locate', tr('start.tap_banner'), { label: tr('common.cancel'), attrs: { 'data-action': 'pick-cancel' } }]); }
    if (s.ui.editHazards) { list.push(['edit', 'warning', tr('hazard.edit_banner'), null]); }
    if (s.live.incident && s.live.incident.active && !s.emergency) {
      var summary = lang() === 'kn' ? s.live.incident.summary_kn : s.live.incident.summary_en;
      list.push(['incident', 'fire', tr('incident.banner', { summary: summary }), { label: tr('incident.evacuate'), cls: 'btn--exit', icon: 'exit-run', attrs: { 'data-action': 'evacuate' } }]);
    }
    if (!s.net.online || s.net.failures >= 2) { list.push(['offline', 'warning', tr('offline.banner'), null]); }
    else if (s.live.stale) { list.push(['stale', 'clock', tr('stale.banner'), null]); }
    if (startAged(s.start)) { list.push(['info', 'qr', tr('qrage.banner', { n: minutesSince(s.start.verifiedAt) }), { label: tr('start.scan'), attrs: { 'data-action': 'scan' } }]); }
    var shown = list.slice(0, 2);
    var key = lang() + '|' + shown.map(function (b) { return b[0] + ':' + b[2]; }).join('||');
    if (host.getAttribute('data-key') === key) { return; }
    host.setAttribute('data-key', key);
    BW.clear(host);
    shown.forEach(function (b) { host.appendChild(bannerEl(b[0], b[1], b[2], b[3])); });
    if (isMobile() && s.ui.sheet === 'full') { applySheet(s); }
  }

  function renderOverlays(s) {
    var ribbons = $('map-ribbons');
    var badges = $('map-badges');
    var simActive = Object.keys(s.sim.densities).length > 0 || s.sim.blocked_edges.length > 0 || s.sim.blocked_nodes.length > 0;
    // The floor's caption chip, visitor-facing copy; "CAD Pending" on a placeholder level (docs/05 §8.3.1).
    var cf = s.payload ? floorOf(s.floor || map.floor) : null;
    var cap = '';
    if (cf && cf.plan && !s.emergency) {
      var capKey = cf.plan.is_placeholder ? ((cf.plan.exits || []).length ? 'map.caption.exits' : 'map.caption.pass') : 'map.caption.cad';
      // The Administrative Block captions name that building; any other building (demo, Studio) shows its own name.
      if (s.defaultBuilding && s.payload.building.building_id !== s.defaultBuilding) { capKey = 'map.caption.building'; }
      cap = tr(capKey, { floor: lang() === 'kn' && cf.name_kn ? cf.name_kn : cf.name, building: s.payload.building.short_name });
    }
    var rk = [lang(), s.scope, simActive, s.ui.drawerOpen, cap].join('|');
    if (ribbons.getAttribute('data-key') !== rk) {
      ribbons.setAttribute('data-key', rk);
      BW.clear(ribbons);
      if (s.scope === 'live') { ribbons.appendChild(BW.el('div', { class: 'ribbon ribbon--live', text: tr('live.ribbon') })); }
      else if (simActive || s.ui.drawerOpen) { ribbons.appendChild(BW.el('div', { class: 'ribbon ribbon--sim', text: tr('sim.ribbon') })); }
      if (cap) {
        // A trailing parenthetical ("(CAD Pending)") never breaks inside.
        var cm = /^(.*?)\s*(\([^()]*\))$/.exec(cap);
        ribbons.appendChild(BW.el('div', { class: 'ribbon ribbon--caption', 'data-placeholder': cf.plan.is_placeholder ? 'true' : null }, cm
          ? [document.createTextNode(cm[1] + ' '), BW.el('span', { class: 'ribbon__keep', text: cm[2] })]
          : [document.createTextNode(cap)]));
      }
    }
    renderPlatformOverlays(s);
    var chip = s.ui.webcamChip;
    var bk = [lang(), s.ui.demo, chip ? chip.feed + chip.p : ''].join('|');
    if (badges.getAttribute('data-key') !== bk) {
      badges.setAttribute('data-key', bk);
      BW.clear(badges);
      if (s.ui.demo) { badges.appendChild(BW.el('span', { class: 'demo-badge', text: tr('demo.badge') })); }
      if (chip) {
        badges.appendChild(BW.el('div', { class: 'webcam-chip', role: 'status' }, [
          BW.icon('camera', 'icon--sm'),
          BW.el('span', { text: tr('webcam.chip', { feed: chip.feed, p: chip.p }) }),
          btn(tr('webcam.stop'), { class: 'btn btn--secondary', 'data-action': 'webcam-stop' })
        ]));
      }
    }
  }

  // ---------------------------------------------------------------- bottom sheet (docs/05 §6.2)

  var SNAPS = ['peek', 'half', 'full'];

  function sheetPx(name) {
    var h = window.innerHeight;
    if (name === 'half') { return Math.round(h * 0.5); }
    if (name === 'full') {
      // Below the emergency banner while one shows (docs/05 §6.2).
      var bn = $('banners');
      var top = bn && bn.childNodes.length ? Math.max(72, Math.round(bn.getBoundingClientRect().bottom + 8)) : 72;
      // ... and below the building pill, demo banner and notices (docs/05 §14.3, §14.5).
      var st = $('nav-strips');
      if (st && st.offsetHeight) { top = Math.max(top, Math.round(st.getBoundingClientRect().bottom + 8)); }
      return Math.max(PEEK_PX, h - top);
    }
    return PEEK_PX;
  }

  function sheetHeightPx() { return isMobile() ? sheetPx(S().ui.sheet) : 0; }

  function applySheet(s) {
    var panel = $('panel');
    if (!panel) { return; }
    panel.setAttribute('data-sheet', s.ui.sheet);
    if (isMobile()) {
      document.documentElement.style.setProperty('--sheet-h', sheetPx(s.ui.sheet) + 'px');
      var handle = $('sheet-handle');
      handle.setAttribute('aria-expanded', s.ui.sheet === 'peek' ? 'false' : 'true');
    } else {
      document.documentElement.style.removeProperty('--sheet-h');
    }
  }

  function bindSheet() {
    var handle = $('sheet-handle');
    var panel = $('panel');
    var drag = null;
    handle.addEventListener('click', function () {
      if (drag && drag.moved) { return; }
      var i = SNAPS.indexOf(S().ui.sheet);
      ui({ sheet: SNAPS[(i + 1) % SNAPS.length] });
    });
    handle.addEventListener('pointerdown', function (ev) {
      if (!isMobile()) { return; }
      drag = { y0: ev.clientY, h0: sheetPx(S().ui.sheet), t: performance.now(), y: ev.clientY, v: 0, moved: false, id: ev.pointerId };
      handle.setPointerCapture(ev.pointerId);
    });
    handle.addEventListener('pointermove', function (ev) {
      if (!drag || ev.pointerId !== drag.id) { return; }
      var now = performance.now();
      var dy = ev.clientY - drag.y0;
      if (Math.abs(dy) > DRAG_PX) { drag.moved = true; panel.setAttribute('data-dragging', 'true'); }
      if (!drag.moved) { return; }
      var dt = Math.max(1, now - drag.t);
      drag.v = (ev.clientY - drag.y) / dt;
      drag.t = now; drag.y = ev.clientY;
      var h = clamp(drag.h0 - dy, PEEK_PX * 0.8, sheetPx('full'));
      document.documentElement.style.setProperty('--sheet-h', h + 'px');
    });
    var end = function (ev) {
      if (!drag || ev.pointerId !== drag.id) { return; }
      panel.removeAttribute('data-dragging');
      if (drag.moved) {
        var h = drag.h0 - (ev.clientY - drag.y0);
        var target;
        if (Math.abs(drag.v) > 0.5) {
          var i = SNAPS.indexOf(S().ui.sheet);
          target = drag.v < 0 ? SNAPS[Math.min(2, i + 1)] : SNAPS[Math.max(0, i - 1)];
        } else {
          target = SNAPS.reduce(function (best, n) { return Math.abs(sheetPx(n) - h) < Math.abs(sheetPx(best) - h) ? n : best; }, 'peek');
        }
        ui({ sheet: target });
        applySheet(S());
        window.setTimeout(function () { drag = null; }, 0);
      } else { drag = null; }
    };
    handle.addEventListener('pointerup', end);
    handle.addEventListener('pointercancel', end);
  }

  // ================================================================ routing (docs/02 §6, docs/04 §7.8, docs/06 §7.3)

  var reqSeq = 0;
  var recomputeTimer = 0;

  function simPayload(s) {
    return { densities: Object.assign({}, s.sim.densities), blocked_edges: s.sim.blocked_edges.slice(), blocked_nodes: s.sim.blocked_nodes.slice() };
  }

  function fetchComputed(kind, body) {
    var s = S();
    var timeout = (s.config && s.config.route_timeout_ms) || 4000;
    return BW.api(kind === 'route' ? '/api/route' : '/api/evacuate', { method: 'POST', body: body, timeoutMs: timeout }).then(function (res) {
      if (res && res.router_version && res.router_version !== R.version) {
        console.warn('Router version differs: server ' + res.router_version + ', device ' + R.version);
      }
      return { res: res, source: 'server' };
    }, function (err) {
      if (err.status === 0 || err.status === 429 || err.status >= 500) { return { res: computeLocal(kind, body), source: 'local' }; }
      throw err;
    });
  }

  function computeLocal(kind, body) {
    var s = S();
    var req = { from: body.from, profile: body.profile };
    if (kind === 'route') {
      req.avoid_crowds = body.avoid_crowds;
      if (body.to_any) { req.to_any = body.to_any; } else { req.to = body.to; }
    }
    var res = kind === 'route' ? R.route(s.graph, req, effectiveState()) : R.evacuate(s.graph, req, effectiveState());
    res.computed_by = 'client';
    return res;
  }

  // In step mode a recomputation starts at the current step's node (docs/06 §7.3).
  function recomputeOrigin(s, reason) {
    var r = activeRoute(s);
    if (reason === 'state' && r && (s.ui.stepMode || s.emergency)) {
      var ins = instructions(s)[s.ui.stepIndex];
      if (ins && r.nodes.indexOf(ins.node) >= 0) { return ins.node; }
    }
    return s.start ? s.start.code : null;
  }

  function remainingPath(s, from) {
    var r = activeRoute(s);
    if (!r) { return { status: s.route ? s.route.status : null, nodes: [], edges: [] }; }
    var i = Math.max(0, r.nodes.indexOf(from));
    return { status: s.route.status, nodes: r.nodes.slice(i), edges: (r.edges || []).slice(i) };
  }

  function scheduleRecompute(reason) {
    window.clearTimeout(recomputeTimer);
    recomputeTimer = window.setTimeout(function () {
      var s = S();
      if (s.emergency) { requestEvacuation(reason); }
      else if (s.routeKind === 'preview') { requestPreview(reason); }
      else if (s.destination && s.start) { requestRoute(reason); }
    }, RECOMPUTE_DEBOUNCE_MS);
  }

  function routeBody(s, from) {
    var body = { building_id: s.building_id, from: from, profile: s.profile, avoid_crowds: s.avoidCrowds, simulation: simPayload(s) };
    var d = s.destination;
    if (d.codes && d.codes.length > 1) { body.to_any = d.codes.slice(); } else { body.to = d.code || d.codes[0]; }
    return body;
  }

  function requestRoute(reason) {
    var s = S();
    if (!s.destination) { return Promise.resolve(null); }
    if (!s.start) { store.dispatch({ pending: s.destination }); return Promise.resolve(null); }
    var from = recomputeOrigin(s, reason);
    var body = routeBody(s, from);
    var seq = ++reqSeq;
    if (reason !== 'state') { store.dispatch({ routing: true, routeError: null, route: null, routeKind: 'route', routeSource: null }); }
    return fetchComputed('route', body).then(function (r) {
      if (seq !== reqSeq) { return null; }
      adoptOrKeep('route', r.res, r.source, reason, from);
      return r.res;
    }, function (err) {
      if (seq !== reqSeq) { return null; }
      store.dispatch({ routing: false, routeError: err.code || 'ERROR' });
      return null;
    });
  }

  function requestPreview(reason) {
    var s = S();
    if (!s.start) { return Promise.resolve(null); }
    var body = { building_id: s.building_id, from: s.start.code, profile: s.profile, simulation: simPayload(s) };
    var seq = ++reqSeq;
    if (reason !== 'state') { store.dispatch({ routing: true, routeError: null, route: null, routeKind: 'preview' }); }
    return fetchComputed('evac', body).then(function (r) {
      if (seq !== reqSeq) { return null; }
      adoptOrKeep('preview', r.res, r.source, reason, s.start.code);
      return r.res;
    }, function (err) {
      if (seq !== reqSeq) { return null; }
      store.dispatch({ routing: false, routeError: err.code || 'ERROR' });
      return null;
    });
  }

  // Emergency: the local result renders at once; the server's replaces it if it arrives within 4 s and differs.
  function requestEvacuation(reason) {
    var s = S();
    if (!s.start) { store.dispatch({ routing: false, route: null }); ui({ emergencyPicker: true, sheet: 'half' }); return Promise.resolve(null); }
    var from = recomputeOrigin(s, reason);
    var body = { building_id: s.building_id, from: from, profile: s.profile, simulation: simPayload(s) };
    var seq = ++reqSeq;
    var local = computeLocal('evac', body);
    adoptOrKeep('evac', local, 'local', reason, from);
    var started = Date.now();
    return fetchComputed('evac', body).then(function (r) {
      if (seq !== reqSeq || r.source !== 'server' || Date.now() - started > 4000) { return null; }
      if (sameResult(S().route, r.res)) { store.dispatch({ routeSource: 'server' }); return r.res; }
      adoptOrKeep('evac', r.res, 'server', reason === 'state' ? 'state' : 'replace', from);
      return r.res;
    }, function () { return null; });
  }

  function sameResult(a, b) {
    if (!a || !b || a.status !== b.status) { return false; }
    var ra = a.route; var rb = b.route;
    if (!ra || !rb) { return !ra && !rb && JSON.stringify(a.shelter) === JSON.stringify(b.shelter); }
    return sameList(ra.nodes, rb.nodes) && sameList(ra.edges, rb.edges);
  }

  function adoptOrKeep(kind, res, source, reason, from) {
    var s = S();
    // A reroute notice must never sit under "No route right now" (docs/05 §4): a route-less answer retires it.
    if (res && (res.status === 'NO_ROUTE' || res.status === 'NO_SAFE_ROUTE')) { BW.dismissToast('reroute'); }
    var base = { routing: false, routeError: null };
    if (reason !== 'state' || !s.route || s.routeKind !== kind) {
      var patch = Object.assign(base, { route: res, routeKind: kind, routeSource: source, pending: null });
      if (reason !== 'replace' && reason !== 'state') { patch.ui = Object.assign({}, s.ui, { stepIndex: 0, arrived: false }); }
      store.dispatch(patch);
      if (reason === 'new' || reason === 'replace') { afterNewRoute(kind, res, reason); }
      return;
    }
    if (!s.route.route) {
      // Nothing drawn to keep (no route, or a shelter-only answer): take the fresh answer and its latest reasons.
      store.dispatch(Object.assign(base, { route: res, routeKind: kind, routeSource: source }));
      return;
    }
    var active = remainingPath(s, from);
    var request = { profile: s.profile, avoid_crowds: kind === 'route' ? s.avoidCrowds : true, mode: kind === 'route' ? undefined : 'emergency' };
    var decision = R.shouldReroute(s.graph, active, res, request, effectiveState());
    if (decision.reroute) {
      var p2 = Object.assign(base, { route: res, routeKind: kind, routeSource: source });
      p2.ui = Object.assign({}, s.ui, { stepIndex: 0, arrived: false });
      store.dispatch(p2);
      if (decision.reason !== 'STATUS') { notifyReroute(kind, decision, res, active, from); }
      else { announceStatus(kind, res); }
      return;
    }
    // keep the shown path; refresh its crowd summary and warnings
    var kept = refreshKept(s, active, res);
    store.dispatch(Object.assign(base, { route: kept, routeSource: source }));
  }

  function refreshKept(s, active, fresh) {
    var eff = effectiveState();
    var maxRho = 0; var maxFeed = null;
    (active.edges || []).forEach(function (c) {
      var e = edgeOf(c);
      if (e && e.cctv && (eff.densities[e.cctv] || 0) > maxRho) { maxRho = eff.densities[e.cctv]; maxFeed = e.cctv; }
    });
    var warnings = [];
    if (maxRho >= 0.70) { warnings.push('CROWD_HEAVY_ON_ROUTE'); } else if (maxRho >= 0.40) { warnings.push('CROWD_MODERATE_ON_ROUTE'); }
    if ((s.route.warnings || []).indexOf('CROWD_DETOUR') >= 0) { warnings.push('CROWD_DETOUR'); }
    (fresh.warnings || []).forEach(function (w) { if ((w === 'LIVE_INCIDENT_ACTIVE' || w === 'STATE_STALE') && warnings.indexOf(w) < 0) { warnings.push(w); } });
    var route = Object.assign({}, s.route.route, {
      crowd: Object.assign({}, s.route.route.crowd || {}, { max_density: maxRho, max_feed: maxFeed, level: R.crowdLevel(maxRho) })
    });
    return Object.assign({}, s.route, { route: route, warnings: s.route.warnings ? warnings : s.route.warnings });
  }

  function viaIn(route, lng) {
    var fc = route && route.floor_changes && route.floor_changes[0];
    if (!fc) { return null; }
    if (fc.via === 'LIFT') { return BW.t('chip.lift', lng); }
    return lng === 'kn' && fc.connector_kn ? fc.connector_kn : fc.connector;
  }

  function nameIn(code, lng) {
    var n = payloadNode(code);
    return n ? VI.shortName(lng === 'kn' ? (n.name_kn || n.name) : n.name) : code;
  }

  function feedIn(code, lng) {
    var p = S().payload;
    var f = p.cctv_feeds.filter(function (x) { return x.feed_code === code; })[0];
    if (!f) { return code; }
    return String(lng === 'kn' && f.name_kn ? f.name_kn : f.name).replace(/\s*\([^()]*\)\s*$/, '').trim();
  }

  function notifyReroute(kind, decision, res, active, from) {
    var r = res.route;
    var oldD = decision.current && decision.current.distance_m !== null ? decision.current.distance_m : null;
    if (oldD === null && active && active.edges && active.edges.length) {
      // A blocked path has no cost, but its remaining length still gives the toast its ±m (docs/06 §7.3).
      oldD = Math.round(active.edges.reduce(function (sum, c) { var e = edgeOf(c); return sum + (e ? e.distance_m : 0); }, 0) * 10) / 10;
    }
    var newD = r ? r.distance_m : 0;
    var dd = oldD === null ? null : Math.round(newD - oldD);
    var element = decision.element;
    if (element && edgeOf(element)) {
      var e = edgeOf(element);
      element = active.nodes.indexOf(e.from) >= 0 && (active.nodes.indexOf(e.to) < 0 || active.nodes.indexOf(e.from) <= active.nodes.indexOf(e.to)) ? e.from : e.to;
    }
    var fresh = r ? r.nodes.filter(function (c) { return active.nodes.indexOf(c) < 0; })[0] : null;
    var make = function (lng) {
      var reasonText = decision.reason === 'BLOCKED' ? BW.t('reason.blocked', lng, { element: nameIn(element, lng) })
        : decision.reason === 'CROWD' ? BW.t('reason.crowd', lng, { zone: feedIn(decision.feed, lng) })
        : BW.t('reason.faster', lng);
      var via = viaIn(r, lng) || (fresh ? nameIn(fresh, lng) : '');
      var d = dd === null ? '' : (dd > 0 ? '+' + dd : dd < 0 ? '−' + Math.abs(dd) : '0');
      if (kind === 'evac') { return BW.t('route.changed', lng, { reason: reasonText }); }
      return BW.t('route.rerouted', lng, { reason: reasonText, via: via, d: d });
    };
    var text = make(lang());
    BW.toast(text, { severity: 'warning', urgent: true, id: 'reroute' });
    announce(text, S().emergency);
    if (S().audio) { speak(make('en'), make('kn')); }
  }

  function announceStatus(kind, res) {
    if (kind === 'evac') { speakCurrentStep(true); }
  }

  function afterNewRoute(kind, res, reason) {
    var s = S();
    var r = res && res.route;
    if (r && r.segments && r.segments.length) {
      var first = r.segments[0];
      if (first.floor !== s.floor) { store.dispatch({ floor: first.floor }); }
      window.requestAnimationFrame(function () {
        var pts = [];
        r.segments.filter(function (sg) { return sg.floor === first.floor; }).forEach(function (sg) { pts = pts.concat(sg.polyline); });
        focusPoints(pts, { pad: 90 });
      });
    }
    if (kind === 'evac') {
      speakCurrentStep(true);
      if (res.status === 'NO_SAFE_ROUTE') { announce(res.shelter.mode === 'REFUGE' ? tr('shelter.refuge', { refuge: shelterName(res) }) : tr('shelter.in_place'), true); }
      return;
    }
    if (kind === 'route' && res && res.status === 'OK' && r) {
      var dest = destinationCode(S());
      var via = viaText(r);
      announce(tr('route.announce', { name: placeName(dest), d: round(r.distance_m), t: BW.fmtMinutes(r.eta_s), via: via || floorName(r.floors[0]), n: r.instructions.length, first: stepText(r.instructions[0]) }));
    } else if (res && res.status === 'NO_ROUTE') {
      announce(lang() === 'kn' ? res.message_kn : res.message_en);
    }
  }

  // ================================================================ speech (via VoiceController, docs/06 §3.3)

  function speak(en, kn) {
    if (window.VoiceController && window.VoiceController.speak) { window.VoiceController.speak(en, kn); }
  }

  function speakCurrentStep(force) {
    var s = S();
    if (!s.audio && !force) { return; }
    if (!s.audio) { return; }
    var ins = instructions(s)[s.ui.stepIndex];
    if (s.emergency && s.route && s.route.status === 'NO_SAFE_ROUTE') {
      var p = s.route.protocol;
      var title = s.route.shelter.mode === 'REFUGE' ? BW.t('shelter.refuge', 'en', { refuge: s.route.shelter.name }) : BW.t('shelter.in_place', 'en');
      var titleKn = s.route.shelter.mode === 'REFUGE' ? BW.t('shelter.refuge', 'kn', { refuge: s.route.shelter.name_kn || s.route.shelter.name }) : BW.t('shelter.in_place', 'kn');
      speak([title].concat(p ? p.steps_en : []).join(' '), [titleKn].concat(p ? p.steps_kn : []).join(' '));
      return;
    }
    if (ins) { speak(ins.text_en, ins.text_kn || ins.text_en); }
  }

  // ================================================================ actions

  function setDestination(dest, opts) {
    var o = opts || {};
    var s = S();
    if (s.emergency) { return Promise.resolve(null); }
    var d = dest.codes && dest.codes.length === 1 ? { code: dest.codes[0] } : dest;
    store.dispatch({ destination: d, selected: null, pending: s.start ? null : d });
    ui({ stepMode: false, stepIndex: 0, startOptions: false });
    if (!s.start) {
      ui({ sheet: 'half', startOptions: true });
      if (!o.quiet) { announce(tr('route.need_start', { dest: pendingLabel(d) })); }
      return Promise.resolve(null);
    }
    return requestRoute('new');
  }

  function setStart(code, opts) {
    var o = opts || {};
    var n = nodeOf(code);
    if (!n) { BW.toast(tr('start.unknown'), { severity: 'warning' }); return; }
    var s = S();
    var start = { code: code, verified: !!o.verified, source: o.source || 'manual', verifiedAt: o.verified ? Date.now() : null };
    var patch = { start: start, floor: n.floor, selected: null };
    if (s.pending && !s.destination) { patch.destination = s.pending; }
    store.dispatch(patch);
    ui({ picking: false, startOptions: false, emergencyPicker: false });
    window.requestAnimationFrame(function () { focusPoints([[n.x, n.y]], { minZoom: 1.6, pad: 40 }); });
    if (o.verified && n.type === 'REFUGE' && !S().emergency) { ui({ sheet: 'half' }); }
    if (o.verified) { announce(tr('scan.ok') + ' ' + nodeName(code)); }
    var after = S();
    if (after.emergency) {
      var r = activeRoute(after);
      if (o.verified && r && after.route.status === 'SAFE_ROUTE') {
        var idx = instructions(after).map(function (it) { return it.node; }).indexOf(code);
        if (idx >= 0 && idx >= after.ui.stepIndex) { ui({ stepIndex: idx }); speakCurrentStep(); return; }
      }
      requestEvacuation('new');
    } else if (after.routeKind === 'preview') { requestPreview('new'); }
    else if (after.destination) { requestRoute('new'); }
  }

  function clearRoute() {
    reqSeq++;
    store.dispatch({ route: null, routeKind: null, destination: null, pending: null, routing: false, routeError: null, routeSource: null });
    ui({ stepMode: false, stepIndex: 0, stepsOpen: false });
    var input = $('search');
    if (input) { input.value = ''; }
  }

  function setProfile(p) {
    if (p !== 'standard' && p !== 'accessible') { return; }
    if (S().profile === p) { return; }
    store.dispatch({ profile: p });
    var s = S();
    if (s.emergency) { requestEvacuation('new'); }
    else if (s.routeKind === 'preview') { requestPreview('new'); }
    else if (s.destination && s.start) { requestRoute('new'); }
  }

  function goStep(i, opts) {
    var s = S();
    var ins = instructions(s);
    if (!ins.length) { return false; }
    var idx = clamp(i, 0, ins.length - 1);
    var prevFloor = s.floor;
    var cur = ins[idx];
    var patch = { stepIndex: idx, stepMode: true };
    store.dispatch({ ui: Object.assign({}, s.ui, patch), floor: cur.floor });
    if (cur.floor !== prevFloor) { BW.toast(tr('floor.now', { floor: floorName(cur.floor) }), { severity: 'info', timeoutMs: 3000 }); }
    window.requestAnimationFrame(function () {
      var pts = [cur.focus];
      var nx = ins[idx + 1];
      if (nx && nx.floor === cur.floor) { pts.push(nx.focus); }
      focusPoints(pts.filter(Boolean), { minZoom: 1.3, pad: 60 });
    });
    var text = tr('step.of', { n: idx + 1, total: ins.length, d: BW.fmtMeters(cur.distance_m) + ' m' }) + '. ' + stepText(cur);
    announce(text, S().emergency);
    if (!(opts && opts.silent)) { speakCurrentStep(); }
    return true;
  }

  function stepNext() {
    var s = S();
    var ins = instructions(s);
    if (!ins.length) { return { ok: false, edge: 'none' }; }
    if (s.ui.stepIndex >= ins.length - 1) {
      if (s.emergency && s.route.status === 'SAFE_ROUTE') {
        ui({ arrived: true });
        var msg = tr('emergency.arrived', { assembly: s.payload.building.assembly_point || '' });
        announce(msg, true);
        if (s.audio) { speak(BW.t('emergency.arrived', 'en', { assembly: s.payload.building.assembly_point || '' }), BW.t('emergency.arrived', 'kn', { assembly: s.payload.building.assembly_point || '' })); }
      }
      return { ok: false, edge: 'last' };
    }
    goStep(s.ui.stepMode || s.emergency ? s.ui.stepIndex + 1 : 0);
    return { ok: true };
  }

  function stepPrev() {
    var s = S();
    if (!instructions(s).length) { return { ok: false, edge: 'none' }; }
    if (s.ui.stepIndex <= 0) { return { ok: false, edge: 'first' }; }
    goStep(s.ui.stepIndex - 1);
    return { ok: true };
  }

  function enterEmergency(profile) {
    var s = S();
    if (s.emergency) { speakCurrentStep(); return; }
    BW.dismissToast();
    store.dispatch({ emergency: true, profile: profile || s.profile, route: null, routeKind: 'evac', destination: null, pending: null, selected: null });
    ui({ stepIndex: 0, stepMode: true, arrived: false, sheet: 'half', picking: false, editHazards: false, sosOpen: false, sosSource: null, emergencyPicker: !S().start });
    setThemeColor('#DC2626');
    announce(tr('emergency.banner'), true);
    requestEvacuation('new');
    schedulePoll(POLL_EMERGENCY_MS);
  }

  function leaveEmergency() {
    BW.confirmDialog({
      title: tr('emergency.leave_title'), text: tr('emergency.leave_text'), escValue: 'stay', returnFocus: document.activeElement,
      buttons: [
        { label: tr('emergency.stay'), value: 'stay', className: 'btn--secondary', autofocus: true },
        { label: tr('emergency.leave_yes'), value: 'leave', className: 'btn--exit' }
      ]
    }).then(function (v) {
      if (v !== 'leave') { return; }
      reqSeq++;
      store.dispatch({ emergency: false, route: null, routeKind: null, routing: false });
      ui({ stepMode: false, stepIndex: 0, arrived: false, sheet: 'peek', emergencyPicker: false });
      setThemeColor('#F8FAFC');
      if (window.VoiceController && window.VoiceController.cancelSpeech) { window.VoiceController.cancelSpeech(); }
      schedulePoll(POLL_MS);
    });
  }

  function quick(kind) {
    var s = S();
    if (kind === 'exit') {
      if (!s.start) { ui({ sheet: 'half', startOptions: true }); store.dispatch({ pending: null }); announce(tr('start.none')); return; }
      store.dispatch({ destination: null, selected: null });
      ui({ stepMode: false, stepIndex: 0 });
      requestPreview('new');
      return;
    }
    var codes = kind === 'washroom' ? s.payload.nodes.filter(function (n) { return n.type === 'AMENITY'; }).map(function (n) { return n.code; })
      : kind === 'lift' ? s.payload.nodes.filter(function (n) { return n.type === 'LIFT'; }).map(function (n) { return n.code; })
      : ['2F_HOD_A239'];
    setDestination(codes.length === 1 ? { code: codes[0] } : { codes: codes });
  }

  // ================================================================ SOS (docs/04 §4.12, docs/05 §7.3.10)

  function loadQueue() { try { return JSON.parse(BW.storeGet(SOS_QUEUE_KEY, '[]')) || []; } catch (err) { return []; } }
  function saveQueue(q) { BW.storeSet(SOS_QUEUE_KEY, JSON.stringify(q)); }
  function queuePut(item) { var q = loadQueue().filter(function (x) { return x.payload.client_ref !== item.payload.client_ref; }); q.push(item); saveQueue(q); }
  function queueDrop(ref) { saveQueue(loadQueue().filter(function (x) { return x.payload.client_ref !== ref; })); }

  function sosNode(s) {
    if (s.emergency && s.route && s.route.status === 'NO_SAFE_ROUTE' && s.route.shelter && s.route.shelter.mode === 'REFUGE' && s.route.route) { return s.route.shelter.code; }
    return s.start ? s.start.code : null;
  }

  function refreshSos() { var sec = sections.sos; if (sec) { sec.key = null; } renderPanel(S()); }

  function sendSos(isUpdate) {
    if (sos.status === 'sending') { return; }
    var s = S();
    var node = sosNode(s);
    if (!node) { openPicker({ large: s.emergency, then: function () { sendSos(isUpdate); } }); return; }
    var msg = sos.message.trim();
    if (msg.length > 280) { BW.toast(tr('sos.message_error'), { severity: 'warning' }); return; }
    if (isUpdate && sos.reference) { msg = BW.t('sos.update_prefix', 'en', { reference: sos.reference }) + msg; }
    var payload = {
      client_ref: BW.uuid(), node_code: node, source: sosSource(s), people_count: sos.people,
      needs: sosNeeds(s), message: msg.slice(0, 280), client_ts: new Date().toISOString()
    };
    sos.lastClientRef = payload.client_ref;
    sos.status = 'sending';
    queuePut({ payload: payload, retryAt: 0 });
    refreshSos();
    postSos(payload, true);
  }

  function postSos(payload, interactive) {
    return BW.api('/api/rescue-alerts', { method: 'POST', body: payload, timeoutMs: 8000 }).then(function (res) {
      queueDrop(payload.client_ref);
      if (payload.client_ref === sos.lastClientRef) {
        sos.status = 'sent';
        sos.reference = res.alert.reference;
        sos.serverMsg = { en: res.message_en, kn: res.message_kn };
        sos.message = '';
        refreshSos();
        announce(tr('sos.sent') + '. ' + tr('sos.reference') + ' ' + res.alert.reference, true);
      }
      return res;
    }, function (err) {
      var mine = payload.client_ref === sos.lastClientRef;
      if (err.status === 429) {
        queuePut({ payload: payload, retryAt: Date.now() + (err.retryAfter || 60) * 1000 });
        if (mine) { sos.status = 'rate'; }
      } else if (err.status === 0) {
        queuePut({ payload: payload, retryAt: 0 });
        if (mine) { sos.status = 'queued'; }
      } else if (err.status >= 500) {
        queuePut({ payload: payload, retryAt: 0 });
        if (mine) { sos.status = 'error'; }
      } else {
        queueDrop(payload.client_ref);
        if (mine) { sos.status = 'error'; }
      }
      if (mine && interactive) { refreshSos(); announce(sos.status === 'rate' ? tr('sos.rate_limited') : sos.status === 'queued' ? tr('sos.queued') : tr('sos.error'), true); }
      else if (mine) { refreshSos(); }
      return null;
    });
  }

  function flushQueue() {
    if (navigator.onLine === false) { return; }
    var now = Date.now();
    loadQueue().forEach(function (item) {
      if (item.retryAt && item.retryAt > now) { return; }
      if (item.payload.client_ref === sos.lastClientRef && sos.status === 'sending') { return; }
      postSos(item.payload, false);
    });
  }

  // ================================================================ polling (docs/04 §10)

  var poll = { timer: 0, failures: 0, lastServerTime: null };

  function schedulePoll(ms) {
    window.clearTimeout(poll.timer);
    poll.timer = window.setTimeout(pollStatus, ms);
  }

  function pollFailed() {
    poll.failures += 1;
    var cur = S();
    store.dispatch({ net: Object.assign({}, cur.net, { failures: poll.failures, apiHealthy: false }) });
    schedulePoll(cur.emergency ? POLL_EMERGENCY_RETRY_MS : POLL_BACKOFF[Math.min(poll.failures - 1, POLL_BACKOFF.length - 1)]);
  }

  function applyStatus(st) {
    var cur = S();
    var changed = st.state_version !== cur.live.state_version || !!st.stale !== !!cur.live.stale;
    var live = {
      state_version: st.state_version, densities: st.densities || {}, blocked_edges: st.blocked_edges || [], blocked_nodes: st.blocked_nodes || [],
      hazards: st.hazards || [], feeds: st.feeds || [], incident: st.incident || null, stale: !!st.stale, db_mode: st.db_mode || null, fetchedAt: Date.now()
    };
    store.dispatch({ live: live });
    return { changed: changed, graphChanged: !!(st.graph_version && cur.graphVersion && st.graph_version !== cur.graphVersion) };
  }

  function pollStatus() {
    window.clearTimeout(poll.timer);
    if (document.hidden) { return; }
    var s = S();
    if (!s.building_id) { schedulePoll(POLL_MS); return; }
    BW.api('/api/status?building_id=' + encodeURIComponent(s.building_id), { timeoutMs: 6000, cache: 'no-store' }).then(function (st) {
      // A live server always moves server_time on; the same value again is the service worker's stored copy
      // (docs/02 §4.4). Its hazards are still the last known ones, but the poll counts as failed (docs/04 §10).
      var replay = !!st.server_time && st.server_time === poll.lastServerTime;
      poll.lastServerTime = st.server_time || null;
      var r = applyStatus(st);
      if (replay) { if (r.changed) { scheduleRecompute('state'); } pollFailed(); return; }
      poll.failures = 0;
      store.dispatch({ net: Object.assign({}, S().net, { online: true, failures: 0, apiHealthy: true, dbMode: st.db_mode || null }) });
      if (r.graphChanged) { reloadGraph(); }
      else if (r.changed) { scheduleRecompute('state'); }
      schedulePoll(S().emergency ? POLL_EMERGENCY_MS : POLL_MS);
    }, pollFailed);
  }

  function reloadGraph() {
    BW.forgetGraph(S().building_id);
    BW.loadGraph(S().building_id).then(function (payload) {
      map.cache = {};
      map.fixtures = {};
      if (map.svg) { map.svg.remove(); map.svg = null; }
      map.floor = null;
      installGraph(payload);
      showFloor(S().floor || payload.building.default_floor, { fit: true });
      scheduleRecompute('state');
    }, function () { return null; });
  }

  // ================================================================ dialogs: QR scanner and location picker (docs/05 §7.3.6, §7.3.2)

  var scanner = { dlg: null, lib: null, running: false, done: false };

  function openScanner() {
    if (scanner.dlg) { return; }
    var dlg = BW.el('dialog', { class: 'dialog dialog--scanner', 'aria-labelledby': 'scan-title' });
    var stage = BW.el('div', { class: 'scanner__stage' }, [
      BW.el('div', { class: 'scanner__video', id: 'qr-reader' }),
      BW.el('div', { class: 'scanner__frame', 'aria-hidden': 'true' }, BW.el('div', { class: 'scanner__window' }, [
        BW.el('span', { class: 'scanner__corner scanner__corner--tl' }), BW.el('span', { class: 'scanner__corner scanner__corner--tr' }),
        BW.el('span', { class: 'scanner__corner scanner__corner--bl' }), BW.el('span', { class: 'scanner__corner scanner__corner--br' })
      ])),
      BW.el('p', { class: 'scanner__hint', id: 'scan-hint', text: tr('scan.loading') }),
      BW.el('p', { class: 'scanner__error', id: 'scan-error', role: 'alert', hidden: true })
    ]);
    var foot = BW.el('div', { class: 'scanner__foot' }, [
      BW.el('label', { class: 'switch', id: 'scan-torch-row', hidden: true }, [BW.el('span', { text: tr('scan.torch') }), BW.el('input', { type: 'checkbox', role: 'switch', id: 'scan-torch' })]),
      BW.el('div', { class: 'row' }, [
        btn(tr('scan.manual'), { 'data-scan': 'manual' }, 'search'),
        btn(tr('scan.cancel'), { class: 'btn btn--quiet', 'data-scan': 'cancel' })
      ])
    ]);
    dlg.appendChild(BW.el('div', { class: 'scanner' }, [
      BW.el('div', { class: 'scanner__head' }, [
        BW.el('h2', { id: 'scan-title', text: tr('scan.title') }),
        BW.el('button', { type: 'button', class: 'btn btn--quiet btn--icon', 'data-scan': 'cancel', 'aria-label': tr('common.close') }, BW.icon('close'))
      ]),
      stage,
      foot
    ]));
    dlg.addEventListener('click', function (ev) {
      var t = ev.target.closest('[data-scan]');
      if (!t) { return; }
      var a = t.getAttribute('data-scan');
      if (a === 'cancel') { closeScanner(); }
      else if (a === 'manual') { showManual(dlg, false); }
      else if (a === 'use') { useManualCode(dlg); }
      else if (a === 'list') { closeScanner(); openPicker({}); }
    });
    dlg.addEventListener('cancel', function (ev) { ev.preventDefault(); closeScanner(); });
    document.body.appendChild(dlg);
    scanner.dlg = dlg;
    scanner.done = false;
    scanner.returnFocus = document.activeElement;
    dlg.showModal();
    ui({ scannerOpen: true });
    BW.loadScript(BW.LIBS.html5qrcode.url, BW.LIBS.html5qrcode.integrity).then(startCamera, function () {
      showManual(dlg, true, tr('scan.lib_error'));
    });
  }

  function startCamera() {
    if (!scanner.dlg || !window.Html5Qrcode) { return; }
    try {
      scanner.lib = new window.Html5Qrcode('qr-reader', { verbose: false });
    } catch (err) { showManual(scanner.dlg, true, tr('scan.denied')); return; }
    scanner.lib.start({ facingMode: 'environment' }, { fps: 10, qrbox: { width: 240, height: 240 }, disableFlip: false }, onScan, function () { return null; }).then(function () {
      scanner.running = true;
      $('scan-hint').textContent = tr('scan.hint');
      try {
        var caps = scanner.lib.getRunningTrackCameraCapabilities();
        var torch = caps && caps.torchFeature && caps.torchFeature();
        if (torch && torch.isSupported()) {
          $('scan-torch-row').hidden = false;
          $('scan-torch').addEventListener('change', function (ev) { torch.apply(ev.target.checked).catch(function () { return null; }); });
        }
      } catch (err) { return; }
    }, function () {
      showManual(scanner.dlg, true, tr('scan.denied'));
    });
  }

  function onScan(text) {
    if (scanner.done) { return; }
    var r = BW.parseQrPayload(text, S().payload, location.protocol);
    var errEl = $('scan-error');
    if (!r.ok) {
      errEl.textContent = tr('scan.reject');
      errEl.hidden = false;
      return;
    }
    scanner.done = true;
    errEl.hidden = true;
    if (navigator.vibrate) { try { navigator.vibrate(30); } catch (err) { /* vibration is optional */ } }
    var stage = scanner.dlg.querySelector('.scanner__stage');
    stage.appendChild(BW.el('div', { class: 'scanner__ok', 'aria-hidden': 'true' }, BW.el('span', null, BW.icon('check'))));
    window.setTimeout(function () {
      closeScanner();
      setStart(r.code, { verified: true, source: 'qr' });
      if (r.to && nodeOf(r.to)) { setDestination({ code: r.to }); }
    }, reducedMotion() ? 0 : 300);
  }

  function showManual(dlg, cameraOff, message) {
    var stage = dlg.querySelector('.scanner__stage');
    if (cameraOff) { stopCamera(); }
    var panel = dlg.querySelector('.scanner__panel');
    if (!panel) {
      panel = BW.el('div', { class: 'scanner__panel' });
      stage.replaceWith(panel);
    }
    BW.clear(panel);
    if (message) { panel.appendChild(BW.el('p', { class: 'notice', text: message })); }
    var anchors = S().payload.nodes.filter(function (n) { return n.is_qr_anchor; });
    var list = BW.el('datalist', { id: 'scan-codes' }, anchors.map(function (n) { return BW.el('option', { value: n.code, label: BW.nodeName(n, lang()) }); }));
    panel.appendChild(BW.el('div', { class: 'field' }, [
      BW.el('label', { for: 'scan-code', text: tr('scan.code_label') }),
      BW.el('input', { id: 'scan-code', class: 'input mono', type: 'text', list: 'scan-codes', autocomplete: 'off', autocapitalize: 'characters', spellcheck: 'false' }),
      BW.el('p', { class: 'field__error', id: 'scan-code-error', hidden: true })
    ]));
    panel.appendChild(list);
    panel.appendChild(BW.el('div', { class: 'row row--wrap' }, [
      btn(tr('scan.use_code'), { class: 'btn btn--primary', 'data-scan': 'use' }, 'check'),
      btn(tr('start.pick'), { 'data-scan': 'list' }, 'layers')
    ]));
    var input = panel.querySelector('#scan-code');
    input.addEventListener('keydown', function (ev) { if (ev.key === 'Enter') { ev.preventDefault(); useManualCode(dlg); } });
    input.focus();
  }

  function useManualCode(dlg) {
    var input = dlg.querySelector('#scan-code');
    var err = dlg.querySelector('#scan-code-error');
    var value = String(input.value || '').trim().toUpperCase();
    var r = BW.parseQrPayload(value, S().payload, location.protocol);
    if (!r.ok) { err.textContent = tr('scan.reject'); err.hidden = false; input.focus(); return; }
    closeScanner();
    setStart(r.code, { verified: false, source: 'manual' });
  }

  function stopCamera() {
    if (scanner.lib && scanner.running) {
      var lib = scanner.lib;
      scanner.running = false;
      lib.stop().then(function () { try { lib.clear(); } catch (err) { return; } }, function () { return null; });
    }
    scanner.lib = null;
  }

  function closeScanner() {
    stopCamera();
    if (scanner.dlg) {
      var dlg = scanner.dlg;
      scanner.dlg = null;
      if (dlg.open) { dlg.close(); }
      dlg.remove();
    }
    ui({ scannerOpen: false });
    if (scanner.returnFocus && scanner.returnFocus.focus && document.contains(scanner.returnFocus)) { scanner.returnFocus.focus(); }
  }

  function openPicker(opts) {
    var o = opts || {};
    var s = S();
    var dlg = BW.el('dialog', { class: 'dialog dialog--picker', 'aria-labelledby': 'picker-title' });
    var startFloor = s.start && nodeOf(s.start.code) ? nodeOf(s.start.code).floor : s.floor;
    var body = BW.el('div', { class: 'dialog__body picker', 'data-large': o.large ? 'true' : 'false' });
    body.appendChild(BW.el('h2', { id: 'picker-title', text: o.large ? tr('emergency.where') : tr('picker.title') }));
    var seg = BW.el('fieldset', { class: 'seg' }, [BW.el('legend', { text: tr('picker.floor') })]);
    floorsSorted().forEach(function (f) {
      seg.appendChild(BW.el('label', { class: 'seg__opt' }, [
        BW.el('input', { type: 'radio', name: 'picker-floor', value: f.floor_code, checked: f.floor_code === startFloor }),
        BW.el('span', { text: f.short_label })
      ]));
    });
    body.appendChild(seg);
    var list = BW.el('ul', { class: 'picker__list', 'aria-label': tr('picker.anchors') });
    body.appendChild(list);
    var fill = function (floorCode) {
      BW.clear(list);
      s.payload.nodes.filter(function (n) { return n.floor === floorCode && n.is_qr_anchor; }).sort(function (a, b) { return a.x - b.x || (a.code < b.code ? -1 : 1); }).forEach(function (n) {
        list.appendChild(BW.el('li', null, BW.el('button', { type: 'button', class: 'picker__item', 'data-pick': n.code }, [
          BW.icon(TYPE_ICON[n.type] || 'locate'), BW.el('span', { text: BW.nodeName(n, lang()) })
        ])));
      });
    };
    fill(startFloor);
    seg.addEventListener('change', function (ev) { fill(ev.target.value); });
    dlg.appendChild(body);
    dlg.appendChild(BW.el('div', { class: 'dialog__actions' }, [btn(tr('common.cancel'), { 'data-pick-cancel': '' })]));
    var ret = document.activeElement;
    dlg.addEventListener('click', function (ev) {
      var item = ev.target.closest('[data-pick]');
      if (item) {
        dlg.close();
        setStart(item.getAttribute('data-pick'), { verified: false, source: 'manual' });
        if (o.then) { o.then(); }
        return;
      }
      if (ev.target.closest('[data-pick-cancel]')) { dlg.close(); }
    });
    dlg.addEventListener('close', function () { dlg.remove(); if (ret && ret.focus && document.contains(ret)) { ret.focus(); } });
    document.body.appendChild(dlg);
    dlg.showModal();
    var first = list.querySelector('button');
    if (first) { first.focus(); }
  }

  // ================================================================ search combobox (docs/05 §7.3.1)

  var search = { results: [], active: -1 };

  function searchRender() {
    var input = $('search'); var listEl = $('search-results'); var empty = $('search-empty');
    var q = input.value.trim();
    $('search-clear').hidden = !input.value;
    var s = S();
    if (!q || !s.index) { closeSearch(); return; }
    var res = VI.searchPlaces(q, s.index, 8);
    var dist = {};
    if (s.start && res.length) {
      try { R.nearest(s.graph, s.start.code, res.map(function (r) { return r.code; }), s.profile, effectiveState()).forEach(function (n) { dist[n.code] = n.distance_m; }); } catch (err) { dist = {}; }
    }
    search.results = res;
    search.active = res.length ? 0 : -1;
    BW.clear(listEl);
    if (!res.length) {
      listEl.hidden = true;
      empty.hidden = false;
      BW.clear(empty);
      empty.appendChild(BW.el('p', { text: tr('search.empty', { q: q }) }));
      empty.appendChild(quickChips());
      input.setAttribute('aria-expanded', 'false');
      input.removeAttribute('aria-activedescendant');
      return;
    }
    empty.hidden = true;
    res.forEach(function (r, i) {
      var n = payloadNode(r.code);
      var meta = [n.room_no ? tr('search.option_room', { room: n.room_no }) : null, floorName(n.floor), dist[r.code] !== undefined && dist[r.code] !== null ? tr('search.away', { d: round(dist[r.code]) }) : null].filter(Boolean).join(' · ');
      listEl.appendChild(BW.el('li', { class: 'option', role: 'option', id: 'opt-' + i, 'data-code': r.code, 'aria-selected': i === search.active ? 'true' : 'false' }, [
        BW.icon(r.staff && r.staff.length ? 'person' : TYPE_ICON[n.type] || 'locate', 'option__icon'),
        BW.el('span', { class: 'option__text' }, [BW.el('span', { class: 'option__name', text: r.staff && r.staff.length
          ? tr('search.staff', { name: lang() === 'kn' && r.staff[0].full_name_kn ? r.staff[0].full_name_kn : r.staff[0].full_name, room: nodeName(n.code) })
          : nodeName(n.code) }), BW.el('span', { class: 'option__meta', text: meta })])
      ]));
    });
    listEl.hidden = false;
    input.setAttribute('aria-expanded', 'true');
    input.setAttribute('aria-activedescendant', 'opt-0');
  }

  function searchMove(delta) {
    if (!search.results.length) { return; }
    search.active = (search.active + delta + search.results.length) % search.results.length;
    var listEl = $('search-results');
    Array.prototype.forEach.call(listEl.children, function (li, i) { li.setAttribute('aria-selected', i === search.active ? 'true' : 'false'); });
    $('search').setAttribute('aria-activedescendant', 'opt-' + search.active);
    var cur = $('opt-' + search.active);
    if (cur) { cur.scrollIntoView({ block: 'nearest' }); }
  }

  function closeSearch() {
    var input = $('search');
    $('search-results').hidden = true;
    $('search-empty').hidden = true;
    input.setAttribute('aria-expanded', 'false');
    input.removeAttribute('aria-activedescendant');
  }

  function chooseResult(code) {
    var input = $('search');
    input.value = nodeName(code);
    $('search-clear').hidden = false;
    closeSearch();
    setDestination({ code: code });
  }

  function bindSearch() {
    var input = $('search');
    input.addEventListener('input', searchRender);
    input.addEventListener('focus', function () { if (input.value.trim()) { searchRender(); } });
    input.addEventListener('keydown', function (ev) {
      var open = !$('search-results').hidden;
      if (ev.key === 'ArrowDown') { ev.preventDefault(); if (!open) { searchRender(); } else { searchMove(1); } }
      else if (ev.key === 'ArrowUp') { ev.preventDefault(); if (open) { searchMove(-1); } }
      else if (ev.key === 'Enter') {
        if (open && search.active >= 0) { ev.preventDefault(); chooseResult(search.results[search.active].code); }
      } else if (ev.key === 'Escape') {
        if (open || !$('search-empty').hidden) { ev.preventDefault(); closeSearch(); }
        else if (input.value) { ev.preventDefault(); input.value = ''; $('search-clear').hidden = true; }
      } else if (ev.key === 'Tab') { closeSearch(); }
    });
    $('search-results').addEventListener('pointerdown', function (ev) { ev.preventDefault(); });
    $('search-results').addEventListener('click', function (ev) {
      var li = ev.target.closest('[data-code]');
      if (li) { chooseResult(li.getAttribute('data-code')); }
    });
    $('search-clear').addEventListener('click', function () { input.value = ''; closeSearch(); $('search-clear').hidden = true; input.focus(); });
    document.addEventListener('pointerdown', function (ev) {
      if (!$('searchbar').contains(ev.target)) { closeSearch(); }
    });
  }

  // ================================================================ map gestures and keyboard (docs/05 §7.3.5, §6.4)

  function localPoint(ev) {
    var r = map.el.getBoundingClientRect();
    return { x: ev.clientX - r.left, y: ev.clientY - r.top };
  }

  function bindMap() {
    var el = map.el;
    el.addEventListener('pointerdown', function (ev) {
      if (ev.button !== undefined && ev.button !== 0 && ev.pointerType === 'mouse') { return; }
      var p = localPoint(ev);
      map.pointers[ev.pointerId] = { x: p.x, y: p.y, x0: p.x, y0: p.y, target: ev.target, t: performance.now() };
      try { el.setPointerCapture(ev.pointerId); } catch (err) { /* capture is best effort */ }
      var ids = Object.keys(map.pointers);
      if (ids.length === 1) {
        map.gesture = { type: 'tap', moved: false };
        window.clearTimeout(map.longTimer);
        var hit = ev.target.closest && ev.target.closest('[data-kind="space"]');
        if (hit && !S().ui.editHazards && !S().ui.picking) {
          map.longTimer = window.setTimeout(function () {
            if (map.gesture && map.gesture.type === 'tap' && !map.gesture.moved) {
              map.gesture.type = 'long';
              selectPlace(hit.getAttribute('data-code'), true);
            }
          }, LONG_PRESS_MS);
        }
      } else if (ids.length === 2) {
        window.clearTimeout(map.longTimer);
        var a = map.pointers[ids[0]]; var b = map.pointers[ids[1]];
        map.gesture = { type: 'pinch', d0: Math.hypot(a.x - b.x, a.y - b.y) || 1, mx0: (a.x + b.x) / 2, my0: (a.y + b.y) / 2, view0: Object.assign({}, map.view), moved: true };
      }
    });
    el.addEventListener('pointermove', function (ev) {
      var ptr = map.pointers[ev.pointerId];
      if (!ptr || !map.gesture) { return; }
      var p = localPoint(ev);
      var dx = p.x - ptr.x; var dy = p.y - ptr.y;
      ptr.x = p.x; ptr.y = p.y;
      if (map.gesture.type === 'pinch') {
        var ids = Object.keys(map.pointers);
        if (ids.length < 2) { return; }
        var a = map.pointers[ids[0]]; var b = map.pointers[ids[1]];
        var d = Math.hypot(a.x - b.x, a.y - b.y) || 1;
        var mx = (a.x + b.x) / 2; var my = (a.y + b.y) / 2;
        var v0 = map.gesture.view0;
        var W = el.clientWidth;
        var ppu0 = W / v0.w;
        var ux = v0.x + map.gesture.mx0 / ppu0; var uy = v0.y + map.gesture.my0 / ppu0;
        var z = clamp((map.fitView.w / v0.w) * (d / map.gesture.d0), 1, ZOOM_MAX);
        var w = map.fitView.w / z; var ppu = W / w;
        applyView({ x: ux - mx / ppu, y: uy - my / ppu, w: w, h: map.fitView.h / z });
        return;
      }
      if (!map.gesture.moved && Math.hypot(p.x - ptr.x0, p.y - ptr.y0) > DRAG_PX) {
        map.gesture.moved = true;
        map.gesture.type = 'pan';
        window.clearTimeout(map.longTimer);
        el.setAttribute('data-dragging', 'true');
      }
      if (map.gesture.type === 'pan') { panBy(dx, dy); }
    });
    var finish = function (ev) {
      var ptr = map.pointers[ev.pointerId];
      if (!ptr) { return; }
      delete map.pointers[ev.pointerId];
      window.clearTimeout(map.longTimer);
      var g = map.gesture;
      if (Object.keys(map.pointers).length === 0) {
        el.removeAttribute('data-dragging');
        map.gesture = null;
        if (g && g.type === 'tap' && ev.type === 'pointerup') { handleTap(ptr, ev); }
      } else if (g && g.type === 'pinch') {
        var rest = map.pointers[Object.keys(map.pointers)[0]];
        rest.x0 = rest.x; rest.y0 = rest.y;
        map.gesture = { type: 'pan', moved: true };
      }
    };
    el.addEventListener('pointerup', finish);
    el.addEventListener('pointercancel', finish);
    el.addEventListener('wheel', function (ev) {
      ev.preventDefault();
      var p = localPoint(ev);
      var delta = ev.deltaMode === 1 ? ev.deltaY * 16 : ev.deltaY;
      zoomAt(p.x, p.y, Math.exp(-delta * 0.0015));
    }, { passive: false });
    el.addEventListener('keydown', function (ev) {
      var t = ev.target;
      if (t !== el) {
        if ((ev.key === 'Enter' || ev.key === ' ') && t.getAttribute && t.getAttribute('data-kind')) { ev.preventDefault(); handleTarget(t, null); }
        return;
      }
      var stepX = el.clientWidth * 0.1; var stepY = el.clientHeight * 0.1;
      var handled = true;
      if (ev.key === 'ArrowLeft') { panBy(stepX, 0); }
      else if (ev.key === 'ArrowRight') { panBy(-stepX, 0); }
      else if (ev.key === 'ArrowUp') { panBy(0, stepY); }
      else if (ev.key === 'ArrowDown') { panBy(0, -stepY); }
      else if (ev.key === '+' || ev.key === '=') { zoomCenter(1.25); }
      else if (ev.key === '-' || ev.key === '_') { zoomCenter(0.8); }
      else if (ev.key === '0') { fitMap(); }
      else { handled = false; }
      if (handled) { ev.preventDefault(); }
    });
  }

  function handleTap(ptr, ev) {
    var now = performance.now();
    var p = { x: ptr.x, y: ptr.y };
    if (map.lastTap && now - map.lastTap < DOUBLE_TAP_MS && map.lastTapPt && Math.hypot(p.x - map.lastTapPt.x, p.y - map.lastTapPt.y) < 30) {
      map.lastTap = 0;
      window.clearTimeout(map.tapTimer);
      map.tapTimer = 0;
      zoomAt(p.x, p.y, 2);
      return;
    }
    map.lastTap = now;
    map.lastTapPt = p;
    var target = ptr.target && ptr.target.closest ? ptr.target.closest('[data-kind]') : null;
    if (!target) { return; }
    var s = S();
    // A room tap waits for a possible double-tap zoom before it routes (docs/05 §6.4).
    if (target.getAttribute('data-kind') === 'space' && !s.ui.picking && !s.ui.editHazards) {
      window.clearTimeout(map.tapTimer);
      map.tapTimer = window.setTimeout(function () { map.tapTimer = 0; handleTarget(target, ev); }, DOUBLE_TAP_MS);
      return;
    }
    handleTarget(target, ev);
  }

  function handleTarget(target, ev) {
    var kind = target.getAttribute('data-kind');
    var code = target.getAttribute('data-code');
    var s = S();
    if (kind === 'floor-change') { store.dispatch({ floor: target.getAttribute('data-floor') }); return; }
    if (kind === 'asset') { ui({ assetCard: target.getAttribute('data-asset') }); return; }
    if (s.ui.picking && (kind === 'space' || kind === 'node')) { setStart(code, { verified: false, source: 'tap' }); return; }
    if (s.ui.editHazards) {
      if (kind === 'edge' || kind === 'stair' || kind === 'lift' || kind === 'exit-node') { editTarget(kind, code); }
      return;
    }
    if (kind === 'space') { tapRoom(code); }
  }

  // A tapped room becomes the destination and routes at once when a start is set; otherwise, and for the start room or
  // while stepping through a route, it opens the place card (docs/05 §6.4).
  function tapRoom(code) {
    var s = S();
    if (!code || s.emergency) { return; }
    if (!s.start || s.start.code === code || s.ui.stepMode) { selectPlace(code, false); return; }
    if (destinationCode(s) === code && s.route) { return; }
    setDestination({ code: code });
  }

  function selectPlace(code, offerStart) {
    if (!code || S().emergency) { return; }
    store.dispatch({ selected: code });
    if (S().ui.sheet === 'peek') { ui({ sheet: 'half' }); }
    window.requestAnimationFrame(function () {
      var b = document.querySelector('[data-focus="' + (offerStart ? 'place-start' : 'place-route') + '"]');
      if (b && offerStart) { b.focus(); }
    });
  }

  // Hazard edit mode: map targets go to the CCTV & Hazards drawer (cctv.js).
  function editTarget(kind, code) {
    var D = window.CctvDrawer;
    if (!D || !D.toggleTarget) { return; }
    var s = S();
    if (kind === 'edge') { D.toggleTarget([code], elementName(code)); return; }
    if (kind === 'exit-node') { D.toggleTarget([code], elementName(code)); return; }
    if (kind === 'lift') {
      var lifts = s.payload.edges.filter(function (e) { return e.type === 'LIFT' && (nodeOf(e.from).floor === map.floor || nodeOf(e.to).floor === map.floor); }).map(function (e) { return e.code; });
      D.toggleTarget(lifts, tr('element.lift'));
      return;
    }
    var flights = s.payload.edges.filter(function (e) { return e.type === 'STAIRS' && (e.from === code || e.to === code); });
    if (flights.length === 1) { D.toggleTarget([flights[0].code], elementName(flights[0].code)); return; }
    BW.confirmDialog({
      title: tr('hazard.flight_choose'), escValue: null, returnFocus: document.activeElement,
      buttons: flights.map(function (e) {
        var a = nodeOf(e.from); var b = nodeOf(e.to);
        return { label: floorShort(a.floor) + ' ↔ ' + floorShort(b.floor), value: e.code };
      }).concat([{ label: tr('common.cancel'), value: null, className: 'btn--quiet' }])
    }).then(function (v) { if (v) { D.toggleTarget([v], elementName(v)); } });
  }

  // ================================================================ host API for voice.js and cctv.js

  var host = {
    store: store,
    state: S,
    tr: tr,
    lang: lang,
    effectiveState: effectiveState,
    nodeName: nodeName,
    placeName: placeName,
    elementName: elementName,
    feedName: feedName,
    floorName: floorName,
    navigate: function (codes, profile) {
      if (profile) { store.dispatch({ profile: profile }); }
      return setDestination(codes.length > 1 ? { codes: codes } : { code: codes[0] }, { quiet: true });
    },
    whereIs: function (codes) {
      var code = codes[0];
      var n = nodeOf(code);
      if (!n) { return; }
      store.dispatch({ selected: code, floor: n.floor });
      window.requestAnimationFrame(function () { focusPoints([[n.x, n.y]], { minZoom: 1.6 }); });
    },
    showFloor: function (f) { if (floorOf(f)) { store.dispatch({ floor: f }); } },
    enterEmergency: enterEmergency,
    openSos: function (source) {
      ui({ sosOpen: true, sosSource: source || null, sheet: S().ui.sheet === 'peek' ? 'half' : S().ui.sheet });
      window.requestAnimationFrame(function () { var b = document.querySelector('[data-focus="sos-main"]'); if (b) { b.focus(); } });
    },
    cancelRoute: function () { var had = !!S().route || !!S().destination; clearRoute(); return had; },
    setProfile: function (p) { setProfile(p); },
    setLang: function (l) { BW.setLang(l); },
    stepNext: stepNext,
    stepPrev: stepPrev,
    currentStep: function () {
      var s = S(); var ins = instructions(s);
      if (!ins.length || !(s.ui.stepMode || s.emergency)) { return null; }
      return { index: s.ui.stepIndex, total: ins.length, ins: ins[s.ui.stepIndex] };
    },
    setAudio: function (on) { store.dispatch({ audio: !!on }); },
    setVoiceOpen: function (open) { ui({ voiceOpen: !!open }); },
    // CCTV & hazards
    setSim: function (patch) {
      store.dispatch(function (s) { return { sim: Object.assign({}, s.sim, patch) }; });
      scheduleRecompute('state');
    },
    setScope: function (scope, keyPresent) { store.dispatch({ scope: scope, adminKeyPresent: !!keyPresent }); },
    setDrawerOpen: function (open) { ui({ drawerOpen: !!open, editHazards: open ? S().ui.editHazards : false }); },
    setEditHazards: function (on) { ui({ editHazards: !!on }); },
    setWebcamChip: function (chip) { ui({ webcamChip: chip }); },
    refreshStatus: function () { pollStatus(); },
    focusMap: function () { map.el.focus(); }
  };

  // ================================================================ render loop and event wiring

  function render(s, prev) {
    document.body.setAttribute('data-mode', s.emergency ? 'emergency' : 'normal');
    if (!s.payload) { return; }
    if (s.floor && s.floor !== map.floor) { showFloor(s.floor); }
    var mapDirty = !prev || s.route !== prev.route || s.start !== prev.start || s.selected !== prev.selected || s.live !== prev.live || s.sim !== prev.sim ||
      s.emergency !== prev.emergency || s.ui.stepIndex !== prev.ui.stepIndex || s.ui.stepMode !== prev.ui.stepMode || s.ui.picking !== prev.ui.picking ||
      s.ui.editHazards !== prev.ui.editHazards || s.ui.drawerOpen !== prev.ui.drawerOpen || s.profile !== prev.profile || s.routeKind !== prev.routeKind || s.ui.lang !== prev.ui.lang;
    if (mapDirty) { renderDynamic(); }
    renderPanel(s);
    renderStepCard(s);
    renderFloorPills(s);
    renderBanners(s);
    renderOverlays(s);
    if (!prev || s.ui.sheet !== prev.ui.sheet) { applySheet(s); }
    if (prev && s.ui.sheet !== prev.ui.sheet && isMobile()) { window.requestAnimationFrame(keepStartVisible); }
    $('nbar-floor').textContent = map.floor ? floorName(map.floor) : '';
    syncOverlayOffsets();
    document.querySelectorAll('[data-action="drawer"]').forEach(function (b) { b.setAttribute('aria-expanded', s.ui.drawerOpen ? 'true' : 'false'); });
    $('canvas').setAttribute('data-edit', s.ui.editHazards ? 'true' : 'false');
    $('canvas').setAttribute('data-drawer', s.ui.drawerOpen ? 'true' : 'false');
    document.body.setAttribute('data-drawer', s.ui.drawerOpen ? 'true' : 'false');
  }

  // When the sheet rises over You Are Here, pan just enough to bring it back above the sheet.
  function keepStartVisible() {
    var s = S();
    var n = s.start ? nodeOf(s.start.code) : null;
    if (!n || n.floor !== map.floor || !map.view) { return; }
    var v = toView(n.x, n.y);
    var sy = (v[1] - map.view.y) * map.ppu; var sx = (v[0] - map.view.x) * map.ppu;
    var ins = visibleInsets();
    if (sy > map.el.clientHeight - ins.b - 24 || sy < ins.t + 64 || sx < ins.l || sx > map.el.clientWidth - ins.r) {
      focusPoints([[n.x, n.y]], { pad: 60 });
    }
  }

  function syncOverlayOffsets() {
    var root = document.documentElement.style;
    var eb = $('btn-emergency');
    var w = eb && eb.offsetWidth ? eb.offsetWidth : 0;
    if (w) { root.setProperty('--emergency-w', w + 'px'); }
    var banners = $('banners');
    var h = isMobile() && banners && banners.childNodes.length ? banners.offsetHeight + 8 : 0;
    // The demo banner and the notice strip sit under the banners and push the map overlays down (docs/05 §14.3, §14.5).
    var strips = $('nav-strips');
    var sh = isMobile() && strips && strips.offsetHeight ? strips.offsetHeight + 8 : 0;
    root.setProperty('--strips-offset', h + 'px');
    root.setProperty('--banner-h', (h + sh) + 'px');
  }

  function onAction(ev) {
    var t = ev.target.closest('[data-action]');
    if (!t || t.getAttribute('aria-disabled') === 'true' || t.disabled) { return; }
    var a = t.getAttribute('data-action');
    var s = S();
    switch (a) {
      case 'emergency': enterEmergency(); break;
      case 'evacuate': enterEmergency(); break;
      case 'scan': openScanner(); break;
      case 'drawer': if (window.CctvDrawer) { window.CctvDrawer.toggle(); } break;
      case 'voice': if (window.VoiceController) { window.VoiceController.open(); } break;
      case 'zoom-in': zoomCenter(1.4); break;
      case 'zoom-out': zoomCenter(1 / 1.4); break;
      case 'fit': fitMap(); break;
      case 'recentre':
        if (s.start && nodeOf(s.start.code)) {
          var n = nodeOf(s.start.code);
          store.dispatch({ floor: n.floor });
          window.requestAnimationFrame(function () { focusPoints([[n.x, n.y]], { zoom: 2 }); });
        } else { fitMap(); }
        break;
      case 'floor': store.dispatch({ floor: t.getAttribute('data-floor') }); break;
      case 'start-change': ui({ startOptions: !s.ui.startOptions }); break;
      case 'start-map': ui({ picking: true, startOptions: false, sheet: 'peek' }); announce(tr('start.tap_banner')); map.el.focus(); break;
      case 'start-list': openPicker({}); break;
      case 'pick-cancel': ui({ picking: false }); break;
      case 'pick-start': setStart(t.getAttribute('data-code'), { verified: false, source: 'manual' }); break;
      case 'quick-washroom': quick('washroom'); break;
      case 'quick-lift': quick('lift'); break;
      case 'quick-office': quick('office'); break;
      case 'quick-exit': quick('exit'); break;
      case 'route-here': setDestination({ code: t.getAttribute('data-code') }); break;
      case 'start-here': setStart(t.getAttribute('data-code'), { verified: false, source: 'tap' }); break;
      case 'place-close': store.dispatch({ selected: null }); break;
      case 'route-start': goStep(0); ui({ sheet: 'peek' }); break;
      case 'route-steps':
        ui({ stepsOpen: true, sheet: 'full' });
        window.requestAnimationFrame(function () { var l = document.querySelector('.steps'); if (l) { l.scrollIntoView({ block: 'start' }); } });
        break;
      case 'route-clear': clearRoute(); break;
      case 'step-next': stepNext(); break;
      case 'step-prev': stepPrev(); break;
      case 'step-speak': speakCurrentStep(true); if (!s.audio) { var ins = instructions(s)[s.ui.stepIndex]; if (ins) { speak(ins.text_en, ins.text_kn); } } break;
      case 'step-goto': goStep(Number(t.getAttribute('data-index'))); break;
      case 'safe': leaveEmergency(); break;
      case 'sos-send': sendSos(false); break;
      case 'sos-update': sendSos(true); break;
      case 'sos-people':
        sos.people = clamp(sos.people + Number(t.getAttribute('data-delta')), 1, 500);
        var out = $('sos-people'); if (out) { out.textContent = String(sos.people); }
        break;
      case 'sos-need':
        var nd = t.getAttribute('data-need');
        var cur = sosNeeds(S());
        sos.needs = cur.indexOf(nd) >= 0 ? cur.filter(function (x) { return x !== nd; }) : cur.concat([nd]);
        t.setAttribute('aria-pressed', sos.needs.indexOf(nd) >= 0 ? 'true' : 'false');
        break;
      case 'webcam-stop': if (window.CctvDrawer) { window.CctvDrawer.stopWebcam(); } break;
      case 'safety-toggle': ui({ safety: !s.ui.safety, assetCard: null }); renderDynamic(); break;
      case 'asset-close': ui({ assetCard: null }); break;
      case 'share': openShare(t.getAttribute('data-kind'), t.getAttribute('data-code')); break;
      case 'im-here': reanchor(t.getAttribute('data-code')); break;
      case 'bld-menu': ui({ bldMenu: !s.ui.bldMenu }); break;
      case 'bld-pick': ui({ bldMenu: false }); switchBuilding(t.getAttribute('data-building')); break;
      case 'notice-more': ui({ noticeOpen: s.ui.noticeOpen === t.getAttribute('data-id') ? null : t.getAttribute('data-id') }); break;
      default: break;
    }
  }

  function onChange(ev) {
    var t = ev.target;
    if (t.matches('[data-profile] input[type="radio"]')) { setProfile(t.value); }
    else if (t.matches('[data-avoid]')) { store.dispatch({ avoidCrowds: t.checked }); scheduleRecompute('new'); }
    else if (t.matches('[data-compare-alt]')) { ui({ compareAlt: t.checked }); renderDynamic(); }
    else if (t.matches('[data-audio]')) {
      store.dispatch({ audio: t.checked });
      if (!t.checked && window.VoiceController) { window.VoiceController.cancelSpeech(); }
    }
  }

  function onInput(ev) {
    var t = ev.target;
    if (t.matches('[data-sos-message]')) {
      sos.message = t.value;
      var c = $('sos-counter');
      if (c) { c.textContent = tr('sos.message_hint', { n: t.value.length }); }
    }
  }

  function onPanelKey(ev) {
    var t = ev.target;
    if ((ev.key === 'Enter' || ev.key === ' ') && t.classList && t.classList.contains('step')) { ev.preventDefault(); goStep(Number(t.getAttribute('data-index'))); }
  }

  var resizeTimer = 0;
  function onResize() {
    window.clearTimeout(resizeTimer);
    resizeTimer = window.setTimeout(function () {
      updatePortrait();
      applySheet(S());
      renderOverlays(S());
      if (map.svg) {
        var z = map.view && map.fitView ? map.fitView.w / map.view.w : 1;
        map.fitView = computeFit();
        if (map.fitView) { applyView({ x: map.fitView.x, y: map.fitView.y, w: map.fitView.w / z, h: map.fitView.h / z }); }
        renderDynamic();
      }
      renderStepCard(S());
    }, 150);
  }

  // ================================================================ v3 platform features (docs/05 §14)

  function indexExtras() {
    var pl = S().plat;
    return { staff: pl.staff, overrides: Object.keys(pl.overrides).map(function (k) { return pl.overrides[k]; }) };
  }

  var platTimer = 0;
  function loadPlatform() {
    var bid = S().building_id;
    if (!bid) { return Promise.resolve(); }
    var q = '?building_id=' + encodeURIComponent(bid);
    var get = function (path, key) {
      return BW.api(path + q, { timeoutMs: 6000, cache: 'no-store' }).then(function (r) { return r; }, function () {
        try { return JSON.parse(BW.storeGet('bw.plat.' + key + '.' + bid, 'null')); } catch (err) { return null; }
      }).then(function (r) { if (r) { BW.storeSet('bw.plat.' + key + '.' + bid, JSON.stringify(r)); } return r; });
    };
    return Promise.all([get('/api/staff', 'staff'), get('/api/room-overrides', 'ovr'), get('/api/timetable', 'tt'), get('/api/announcements', 'ann'), get('/api/safety-assets', 'sa')]).then(function (r) {
      if (S().building_id !== bid) { return; }
      var ovr = {};
      ((r[1] && r[1].overrides) || []).forEach(function (o) { ovr[o.node_code] = o; });
      var before = JSON.stringify([S().plat.staff, S().plat.overrides]);
      store.dispatch({ plat: { staff: (r[0] && r[0].staff) || [], overrides: ovr, timetable: r[2] || null, announcements: (r[3] && r[3].announcements) || [], assets: (r[4] && r[4].assets) || [] } });
      if (before !== JSON.stringify([S().plat.staff, S().plat.overrides]) && S().payload) { store.dispatch({ index: VI.buildIndex(S().payload, S().kb, indexExtras()) }); }
      renderDynamic();
    });
  }
  function schedulePlatform() {
    window.clearInterval(platTimer);
    platTimer = window.setInterval(function () { if (!document.hidden) { loadPlatform(); } }, 60000);
  }

  function isJunction(code) {
    var n = nodeOf(code);
    if (!n) { return false; }
    if (n.is_qr_anchor) { return true; }
    if (n.type !== 'CORRIDOR' && n.type !== 'LOBBY') { return false; }
    var g = S().graph;
    return (g.adj[code] || []).length >= 3;
  }

  // "I'm Here" on a junction step: re-anchor the route at that node, keep the destination (docs/05 §14.4).
  function reanchor(code) {
    if (!nodeOf(code)) { return; }
    setStart(code, { verified: false, source: 'manual' });
    announce(tr('step.here_done', { name: nodeName(code) }));
  }

  // Share sheet (docs/04 §8.5): WhatsApp, SMS, copy and the system share sheet; links from location.origin.
  function openShare(kind, code) {
    var s = S();
    var n = nodeOf(code);
    if (!n) { return; }
    var msg = kind === 'meet' ? tr('share.meet_text', { name: nodeName(code) }) : tr('share.here_text', { name: nodeName(code) });
    var links = BW.shareLinks(location.origin, kind, code, n.floor, s.building_id, msg);
    var dlg = BW.el('dialog', { class: 'dialog share-dialog', 'aria-labelledby': 'share-title' });
    var done = function () { dlg.close(); dlg.remove(); };
    var item = function (label, icon, attrs) { return BW.el('li', null, BW.el(attrs.href ? 'a' : 'button', Object.assign({ class: 'btn btn--secondary btn--block share-dialog__item' }, attrs.href ? {} : { type: 'button' }, attrs), [BW.icon(icon), BW.el('span', { text: label })])); };
    var list = BW.el('ul', { class: 'share-dialog__list' }, [
      item(tr('share.whatsapp'), 'chat', { href: links.whatsapp, target: '_blank', rel: 'noopener noreferrer', onclick: done }),
      item(tr('share.sms'), 'message', { href: links.sms, onclick: done }),
      item(tr('share.copy'), 'copy', { onclick: function () {
        var copied = navigator.clipboard && navigator.clipboard.writeText ? navigator.clipboard.writeText(links.url) : Promise.reject(new Error('NO_CLIPBOARD'));
        copied.then(function () { BW.toast(tr('share.copied'), { severity: 'success' }); }, function () { BW.toast(links.url, { severity: 'info', timeoutMs: 12000 }); });
        done();
      } }),
      navigator.share ? item(tr('share.more'), 'share', { onclick: function () { navigator.share({ title: document.title, text: msg, url: links.url }).catch(function () { return null; }); done(); } }) : null
    ]);
    dlg.appendChild(BW.el('div', { class: 'dialog__body' }, [
      BW.el('h2', { id: 'share-title', text: kind === 'meet' ? tr('share.meet') : tr('share.here') }),
      BW.el('p', { class: 'small muted', text: nodeName(code) + ' · ' + floorName(n.floor) }),
      list,
      BW.el('div', { class: 'dialog__actions' }, btn(tr('common.close'), { class: 'btn btn--quiet', onclick: done }))
    ]));
    dlg.addEventListener('cancel', function (ev) { ev.preventDefault(); done(); });
    document.body.appendChild(dlg);
    dlg.showModal();
  }

  // Building switcher (docs/05 §14.5): every list comes from the payload; ?building= is kept in the URL.
  function switchBuilding(id) {
    var s = S();
    if (!id || id === s.building_id) { return; }
    BW.loadGraph(id).then(function (payload) {
      clearRoute();
      if (window.CctvDrawer && window.CctvDrawer.resetSmoke) { window.CctvDrawer.resetSmoke(); }
      store.dispatch({ start: null, destination: null, pending: null, selected: null, floor: payload.building.default_floor, live: emptyLive(), sim: emptySim(),
        plat: { staff: [], overrides: {}, timetable: null, announcements: [], assets: [] } });
      ui({ assetCard: null, compareAlt: false, safety: false });
      installGraph(payload);
      map.floor = null;
      showFloor(payload.building.default_floor, { fit: true });
      var params = new URLSearchParams(location.search);
      ['from', 'to', 'qr', 'floor', 'share'].forEach(function (k) { params.delete(k); });
      params.set('building', id);
      history.replaceState(null, '', location.pathname + '?' + params.toString() + location.hash);
      render(S(), null);
      loadPlatform();
      pollStatus();
    }, function () { BW.toast(tr('common.network_error'), { severity: 'danger' }); });
  }

  var ASSET_ICON = { EXTINGUISHER: 'extinguisher', HOSE_REEL: 'hose', FIRST_AID: 'first-aid' };
  // Safety gear pins (docs/05 §14.8): always on in emergency mode, else behind the Safety Gear chip. Drawn after the labels;
  // a pin that would cover a label, a chip or another pin waits for a closer zoom.
  function renderAssetPins() {
    if (!map.svg) { return; }
    var layer = map.svg.__layers.markers;
    var hitLayer = map.svg.__layers.hit;
    Array.prototype.slice.call(map.svg.querySelectorAll('[data-kind="asset-pin"], [data-kind="asset"]')).forEach(function (x) { x.remove(); });
    var s = S();
    if (!(s.ui.safety || s.emergency) || !s.plat.assets.length) { return; }
    var ovl = function (a, b) { return a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom; };
    var taken = [];
    map.svg.querySelectorAll('[data-layer="labels"] text, .map-chip rect, [data-kind="refuge-marker"] circle, [data-kind="you-are-here"] circle').forEach(function (e) {
      var r = e.getBoundingClientRect();
      if (r.width) { taken.push(r); }
    });
    s.plat.assets.forEach(function (a) {
      if (a.floor_code !== map.floor) { return; }
      var g = markerGroup(a.x, a.y, { 'data-kind': 'asset-pin', 'data-asset': a.asset_id });
      g.appendChild(svgEl('circle', { r: 13, fill: '#FFFFFF', stroke: a.asset_type === 'FIRST_AID' ? C.exit : C.crimson, 'stroke-width': 2.5 }));
      g.appendChild(svgEl('use', { href: '#i-' + ASSET_ICON[a.asset_type], x: -8, y: -8, width: 16, height: 16, fill: 'none', stroke: C.ink, 'stroke-width': 1.8, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' }));
      // A label names the place only; the type leads wherever the card title is not shown (docs/03 §11.3).
      g.appendChild(svgEl('title', null, tr('asset.' + a.asset_type) + ' — ' + (lang() === 'kn' && a.label_kn ? a.label_kn : a.label_en)));
      layer.appendChild(g);
      var pr = g.getBoundingClientRect();
      var box = { left: pr.left - 2, right: pr.right + 2, top: pr.top - 2, bottom: pr.bottom + 2 };
      if (s.ui.assetCard !== a.asset_id && taken.some(function (t) { return ovl(t, box); })) { g.remove(); return; }
      taken.push(box);
      if (hitLayer) {
        var h = markerGroup(a.x, a.y, { 'data-kind': 'asset', 'data-asset': a.asset_id, class: 'hit-asset', role: 'button', tabindex: 0, 'aria-label': tr('asset.' + a.asset_type) + ': ' + (lang() === 'kn' && a.label_kn ? a.label_kn : a.label_en) });
        h.appendChild(svgEl('circle', { r: 22, fill: 'transparent' }));
        hitLayer.appendChild(h);
      }
    });
  }

  function renderPlatformOverlays(s) {
    var b = s.payload ? s.payload.building : null;
    // building switcher pill
    // Phones: the pill joins the strips under the search bar (no floating overlay to collide with); desktop: top-left of the map.
    var host = isMobile() ? $('bld-switch-m') : $('bld-switch');
    var other = isMobile() ? $('bld-switch') : $('bld-switch-m');
    if (other && !other.hidden) { BW.clear(other); other.hidden = true; other.removeAttribute('data-key'); }
    var many = s.buildings && s.buildings.length > 1;
    var bk = [lang(), many, b && b.building_id, s.ui.bldMenu, s.emergency].join('|');
    if (host && host.getAttribute('data-key') !== bk) {
      host.setAttribute('data-key', bk);
      BW.clear(host);
      host.hidden = !many || s.emergency;
      if (many && b) {
        var cur = s.buildings.filter(function (x) { return x.building_id === b.building_id; })[0] || {};
        host.appendChild(BW.el('button', { type: 'button', class: 'bld-pill', 'data-action': 'bld-menu', 'aria-expanded': s.ui.bldMenu ? 'true' : 'false', 'aria-controls': 'bld-list', 'aria-label': tr('bld.switch', { name: cur.short_name || b.short_name }) }, [
          BW.icon('building', 'icon--sm'), BW.el('span', { class: 'bld-pill__name', text: cur.is_demo ? tr('bld.demo_name') : tr('bld.real_name', { name: cur.short_name || b.short_name }) }), BW.icon('chevron-down', 'icon--sm')
        ]));
        if (s.ui.bldMenu) {
          host.appendChild(BW.el('ul', { class: 'bld-list', id: 'bld-list' }, s.buildings.map(function (x) {
            return BW.el('li', null, BW.el('button', { type: 'button', class: 'bld-list__item', 'data-action': 'bld-pick', 'data-building': x.building_id, 'aria-current': x.building_id === b.building_id ? 'true' : null }, [
              BW.el('span', { text: x.is_demo ? tr('bld.demo_name') : tr('bld.real_name', { name: x.short_name }) }),
              x.is_demo ? BW.el('span', { class: 'tag tag--demo', text: tr('dash.synthetic') }) : null
            ]));
          })));
        }
      }
    }
    // synthetic-demo banner
    var demo = $('demo-banner');
    var dk = [lang(), b && b.is_demo, s.emergency].join('|');
    if (demo && demo.getAttribute('data-key') !== dk) {
      demo.setAttribute('data-key', dk);
      BW.clear(demo);
      demo.hidden = !(b && b.is_demo);
      if (b && b.is_demo) { demo.appendChild(BW.icon('building')); demo.appendChild(BW.el('p', { text: (lang() === 'kn' && b.demo_banner_kn) || b.demo_banner })); }
    }
    // announcements strip, below the emergency and incident banners; hidden in emergency mode
    var notes = $('notices');
    var anns = s.emergency ? [] : s.plat.announcements;
    var nk = [lang(), s.ui.noticeOpen, JSON.stringify(anns.map(function (a) { return a.announcement_id + a.updated_at; }))].join('|');
    if (notes && notes.getAttribute('data-key') !== nk) {
      notes.setAttribute('data-key', nk);
      BW.clear(notes);
      notes.hidden = !anns.length;
      anns.slice(0, 2).forEach(function (a) {
        var title = (lang() === 'kn' && a.title_kn) || a.title_en;
        var body = (lang() === 'kn' && a.body_kn) || a.body_en;
        var open = s.ui.noticeOpen === a.announcement_id;
        notes.appendChild(BW.el('div', { class: 'notice-strip', 'data-sev': a.severity, role: 'status' }, [
          BW.icon(a.severity === 'NOTICE' ? 'megaphone' : 'info', 'icon--sm'),
          BW.el('p', { class: 'notice-strip__text' }, [BW.el('strong', { text: title }), open && body ? BW.el('span', { class: 'notice-strip__body', text: ' ' + body }) : null]),
          body ? btn(open ? tr('notice.less') : tr('notice.more'), { class: 'btn btn--quiet notice-strip__more', 'data-action': 'notice-more', 'data-id': a.announcement_id, 'aria-expanded': open ? 'true' : 'false' }) : null
        ]));
      });
    }
    // safety asset tooltip card
    var card = $('asset-card');
    var a = s.ui.assetCard ? s.plat.assets.filter(function (x) { return x.asset_id === s.ui.assetCard; })[0] : null;
    var ak = [lang(), a ? a.asset_id + a.updated_at : ''].join('|');
    if (card && card.getAttribute('data-key') !== ak) {
      card.setAttribute('data-key', ak);
      BW.clear(card);
      card.hidden = !a;
      if (a) {
        card.appendChild(BW.el('div', { class: 'row row--between' }, [
          BW.el('p', { class: 'asset-card__type' }, [BW.icon(ASSET_ICON[a.asset_type]), BW.el('strong', { text: tr('asset.' + a.asset_type) })]),
          btn(tr('common.close'), { class: 'btn btn--quiet btn--icon', 'data-action': 'asset-close', 'aria-label': tr('common.close') }, 'close')
        ]));
        card.appendChild(BW.el('p', { text: (lang() === 'kn' && a.label_kn) || a.label_en }));
        card.appendChild(BW.el('p', { class: 'small muted', text: floorName(a.floor_code) }));
        if (a.survey_status === 'PENDING_SURVEY') { card.appendChild(BW.el('p', { class: 'asset-card__pending' }, [BW.icon('warning', 'icon--sm'), BW.el('span', { text: tr('asset.pending_note') })])); }
      }
    }
  }

  // ================================================================ boot (docs/04 §8.2)

  function installGraph(payload) {
    var graph = R.createGraph(payload);
    var s = S();
    store.dispatch({
      payload: payload, graph: graph, graphVersion: payload.graph_version, building_id: payload.building.building_id,
      index: VI.buildIndex(payload, s.kb, indexExtras()), floor: s.floor || payload.building.default_floor
    });
  }

  function applyParams(params) {
    var s = S();
    var qr = params.get('qr');
    var from = params.get('from');
    var started = false;
    if (qr) {
      var r = BW.parseQrPayload(qr, s.payload, location.protocol);
      if (r.ok) {
        setStart(r.code, { verified: true, source: 'qr' });
        started = true;
        params.delete('qr');
        params.set('from', r.code);
        history.replaceState(null, '', location.pathname + '?' + params.toString() + location.hash);
      } else {
        BW.toast(tr('start.unknown'), { severity: 'warning' });
        openPicker({});
      }
    } else if (from) {
      if (nodeOf(from)) { setStart(from, { verified: false, source: 'manual' }); started = true; }
      else { BW.toast(tr('start.unknown'), { severity: 'warning' }); openPicker({}); }
    }
    var floor = params.get('floor');
    if (!started && floor && floorOf(floor)) { store.dispatch({ floor: floor }); }
    var profile = params.get('profile');
    if (profile === 'standard' || profile === 'accessible') { store.dispatch({ profile: profile }); }
    var to = params.get('to');
    if (to && nodeOf(to)) { setDestination({ code: to }, { quiet: true }); }
    if (params.get('emergency') === '1') { enterEmergency(); }
    if (params.get('voice') === '1' && window.VoiceController) { window.VoiceController.open(); }
    if (params.get('demo') === '1') { ui({ demo: true }); }
  }

  function boot() {
    map.el = $('map');
    map.portrait = isPortrait();
    var params = new URLSearchParams(location.search);
    var l = params.get('lang');
    if (l === 'en' || l === 'kn') { BW.setLang(l); }
    store.subscribe(render);
    bindMap();
    bindSheet();
    bindSearch();
    document.addEventListener('click', onAction);
    document.addEventListener('change', onChange);
    document.addEventListener('input', onInput);
    $('panel-body').addEventListener('keydown', onPanelKey);
    window.addEventListener('resize', onResize);
    window.addEventListener('orientationchange', onResize);
    document.addEventListener('bw:lang', function () {
      map.widths = {};
      ui({ lang: lang() });
      renderDynamic();
      if (!$('search-results').hidden) { searchRender(); }
    });
    document.addEventListener('visibilitychange', function () {
      if (!document.hidden) { pollStatus(); if (map.chev.polys.length) { renderChevrons(false); } }
      else { stopChevrons(); }
    });
    window.addEventListener('online', function () { store.dispatch({ net: Object.assign({}, S().net, { online: true }) }); flushQueue(); pollStatus(); });
    window.addEventListener('offline', function () { store.dispatch({ net: Object.assign({}, S().net, { online: false }) }); });
    window.setInterval(flushQueue, SOS_RETRY_MS);
    window.setInterval(function () { if (S().start && S().start.verified) { renderBanners(S()); renderPanel(S()); if (startAged(S().start)) { renderMarkers(); } } }, 30000);
    if (document.fonts && document.fonts.ready) { document.fonts.ready.then(function () { map.widths = {}; scheduleScale(); }); }
    updatePortrait();
    if (window.VoiceController && window.VoiceController.attach) { window.VoiceController.attach(host); }
    if (window.CctvDrawer && window.CctvDrawer.attach) { window.CctvDrawer.attach(host); }

    BW.loadConfig().then(function (cfg) { store.dispatch({ config: cfg }); });
    BW.api('/api/knowledge', { timeoutMs: 8000 }).then(function (kb) {
      BW.storeSet('bw.kb', JSON.stringify(kb));
      return kb;
    }, function () {
      try { return JSON.parse(BW.storeGet('bw.kb', 'null')); } catch (err) { return null; }
    }).then(function (kb) {
      var s = S();
      store.dispatch({ kb: kb, index: s.payload ? VI.buildIndex(s.payload, kb, indexExtras()) : null });
    });
    BW.loadBuildings().then(function (r) { store.dispatch({ buildings: r.buildings, defaultBuilding: r.default_building_id }); }, function () { return null; });
    BW.loadGraph(params.get('building') || null).then(function (payload) {
      installGraph(payload);
      updatePortrait();
      renderOverlays(S());
      showFloor(S().floor, { fit: true });
      render(S(), null);
      applyParams(params);
      pollStatus();
      flushQueue();
      loadPlatform();
      schedulePlatform();
    }, function () {
      var host2 = $('panel-body');
      BW.clear(host2);
      host2.appendChild(BW.el('div', { class: 'notice notice--danger', role: 'alert' }, [BW.icon('warning'), BW.el('p', { text: tr('common.network_error') })]));
      host2.appendChild(btn(tr('common.retry'), { class: 'btn btn--primary', onclick: function () { location.reload(); } }, 'locate'));
      host2.appendChild(callButtons(S()));
    });
  }

  BW.ready(boot);
}());
