/*
 * Floor Map Studio (docs/05 §14.7, docs/04 §11.8–11.9): honest calibrate-and-trace. Import a PDF (pdf.js, vendored,
 * loaded on demand), an ASCII DXF, an SVG, PNG or JPEG as an underlay; calibrate with two points; trace nodes, edges,
 * rooms and the outline; check V01–V20 on the server; save drafts, publish, revert, delete and export.
 * The pure helpers (DXF parser, gradient, orthogonal routing, code suggestions) are exported for tests.
 */
(function (root, factory) {
  'use strict';
  var pure = factory();
  if (typeof module === 'object' && module.exports) { module.exports = pure; } else { root.StudioLogic = pure; }
}(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  var UNIT_M = { 1: 0.0254, 2: 0.3048, 4: 0.001, 5: 0.01, 6: 1 };

  // ASCII DXF: LINE, LWPOLYLINE, POLYLINE/VERTEX/SEQEND, TEXT, MTEXT in ENTITIES; $INSUNITS from HEADER.
  function parseDxf(text) {
    var lines = String(text || '').replace(/\r\n?/g, '\n').split('\n');
    var pairs = [];
    for (var i = 0; i + 1 < lines.length; i += 2) { pairs.push([parseInt(lines[i].trim(), 10), lines[i + 1].replace(/\s+$/, '')]); }
    var out = { units: null, unit_m: null, segments: [], texts: [], bounds: null };
    var section = null; var k = 0;
    var grow = function (x, y) {
      if (!Number.isFinite(x) || !Number.isFinite(y)) { return; }
      var b = out.bounds;
      if (!b) { out.bounds = { minX: x, minY: y, maxX: x, maxY: y }; return; }
      b.minX = Math.min(b.minX, x); b.minY = Math.min(b.minY, y); b.maxX = Math.max(b.maxX, x); b.maxY = Math.max(b.maxY, y);
    };
    var seg = function (a, b) { out.segments.push([a, b]); grow(a[0], a[1]); grow(b[0], b[1]); };
    var entity = function (start) {
      var type = pairs[start][1];
      var j = start + 1;
      var props = [];
      while (j < pairs.length && pairs[j][0] !== 0) { props.push(pairs[j]); j++; }
      return { type: type, props: props, next: j };
    };
    var num = function (props, code) { for (var a = 0; a < props.length; a++) { if (props[a][0] === code) { return parseFloat(props[a][1]); } } return NaN; };
    while (k < pairs.length) {
      var p = pairs[k];
      if (p[0] === 0 && p[1] === 'SECTION' && pairs[k + 1] && pairs[k + 1][0] === 2) { section = pairs[k + 1][1]; k += 2; continue; }
      if (p[0] === 0 && p[1] === 'ENDSEC') { section = null; k++; continue; }
      if (section === 'HEADER' && p[0] === 9 && p[1] === '$INSUNITS' && pairs[k + 1]) {
        out.units = parseInt(pairs[k + 1][1], 10);
        out.unit_m = UNIT_M[out.units] || null;
        k += 2; continue;
      }
      if (section === 'ENTITIES' && p[0] === 0) {
        var e = entity(k);
        if (e.type === 'LINE') {
          seg([num(e.props, 10), num(e.props, 20)], [num(e.props, 11), num(e.props, 21)]);
        } else if (e.type === 'LWPOLYLINE') {
          var pts = []; var closed = (num(e.props, 70) & 1) === 1; var cx = null;
          e.props.forEach(function (q) { if (q[0] === 10) { cx = parseFloat(q[1]); } else if (q[0] === 20 && cx !== null) { pts.push([cx, parseFloat(q[1])]); cx = null; } });
          for (var a = 1; a < pts.length; a++) { seg(pts[a - 1], pts[a]); }
          if (closed && pts.length > 2) { seg(pts[pts.length - 1], pts[0]); }
        } else if (e.type === 'POLYLINE') {
          var closedP = (num(e.props, 70) & 1) === 1; var verts = []; var j2 = e.next;
          while (j2 < pairs.length && !(pairs[j2][0] === 0 && pairs[j2][1] === 'SEQEND')) {
            if (pairs[j2][0] === 0 && pairs[j2][1] === 'VERTEX') { var v = entity(j2); verts.push([num(v.props, 10), num(v.props, 20)]); j2 = v.next; } else { j2++; }
          }
          for (var b = 1; b < verts.length; b++) { seg(verts[b - 1], verts[b]); }
          if (closedP && verts.length > 2) { seg(verts[verts.length - 1], verts[0]); }
          k = j2 + 1; continue;
        } else if (e.type === 'TEXT' || e.type === 'MTEXT') {
          var t = '';
          e.props.forEach(function (q) { if (q[0] === 1 || q[0] === 3) { t += q[1]; } });
          if (e.type === 'MTEXT') { t = t.replace(/\\P/g, ' ').replace(/\\[A-Za-z][^;]*;/g, '').replace(/[{}]/g, ''); }
          var x = num(e.props, 10); var y = num(e.props, 20);
          if (t && Number.isFinite(x) && Number.isFinite(y)) { out.texts.push({ x: x, y: y, h: num(e.props, 40) || 0, text: t.trim() }); grow(x, y); }
        }
        k = e.next;
        continue;
      }
      k++;
    }
    return out;
  }

  // Ramp gradient against the docs/03 V05 limit of 1:12.
  function gradeOf(riseM, runM) {
    var rise = Math.abs(Number(riseM) || 0); var run = Number(runM) || 0;
    if (!rise || !run) { return { ratio: 0, label: '–', ok: true }; }
    return { ratio: rise / run, label: '1:' + (Math.round((run / rise) * 10) / 10), ok: rise / run <= 1 / 12 + 1e-9 };
  }

  // Orthogonal routing (docs/03 V07): an L-shaped waypoint when two points are not axis-aligned.
  function orthoWaypoints(a, b) {
    if (Math.abs(a[0] - b[0]) < 1e-6 || Math.abs(a[1] - b[1]) < 1e-6) { return []; }
    return [[Math.round(b[0] * 10) / 10, Math.round(a[1] * 10) / 10]];
  }

  function polyLength(pts) { var d = 0; for (var i = 1; i < pts.length; i++) { d += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]); } return d; }

  var CODE_RE = /^[A-Z0-9]+(?:_[A-Z0-9]+){1,4}$/;
  var TYPE_TAG = { ENTRANCE: 'ENT', EXIT: 'EXIT', LOBBY: 'LOBBY', CORRIDOR: 'CORR', STAIRS: 'STAIR', LIFT: 'LIFT', RAMP: 'RAMP', AMENITY: 'WC', REFUGE: 'REFUGE', CLASSROOM: 'CR', LAB: 'LAB', OFFICE: 'OFF', HALL: 'HALL', LIBRARY: 'LIB' };
  function suggestCode(prefix, floor, type, taken) {
    var base = [prefix, floor, TYPE_TAG[type] || 'NODE'].filter(Boolean).join('_').toUpperCase().replace(/[^A-Z0-9_]/g, '');
    for (var n = 1; n < 10000; n++) { var c = base + n; if (!taken[c] && CODE_RE.test(c)) { return c; } }
    return null;
  }

  return { parseDxf: parseDxf, gradeOf: gradeOf, orthoWaypoints: orthoWaypoints, polyLength: polyLength, suggestCode: suggestCode, CODE_RE: CODE_RE };
}));

(function () {
  'use strict';
  if (typeof window === 'undefined' || typeof document === 'undefined' || !window.BW) { return; }
  var BW = window.BW;
  var L = window.StudioLogic;
  var PDFJS = '/vendor/pdfjs/pdf.min.mjs';
  var PDF_WORKER = '/vendor/pdfjs/pdf.worker.min.mjs';
  var MAX_PX = 2400;
  var CHUNK = 262144;
  var NODE_TYPES = ['ENTRANCE', 'EXIT', 'LOBBY', 'CORRIDOR', 'STAIRS', 'LIFT', 'RAMP', 'AMENITY', 'REFUGE', 'CLASSROOM', 'LAB', 'OFFICE', 'HALL', 'LIBRARY'];
  var TRANSIT = ['LOBBY', 'CORRIDOR', 'STAIRS', 'LIFT', 'RAMP'];
  var ROOM = ['CLASSROOM', 'LAB', 'OFFICE', 'HALL', 'LIBRARY', 'AMENITY', 'REFUGE'];
  var EDGE_TYPES = ['CORRIDOR', 'DOORWAY', 'STEPS', 'RAMP', 'STAIRS', 'LIFT', 'OUTDOOR'];
  var TOOLS = [['select', 'hand'], ['pan', 'fit'], ['node', 'node'], ['edge', 'edge'], ['room', 'rect'], ['outline', 'layers'], ['calibrate', 'ruler'], ['pin', 'extinguisher']];
  var ST = null;

  function tr(key, vars) { return BW.tr(key, vars); }
  function el(tag, attrs, children) { return BW.el(tag, attrs, children); }
  function svg(tag, attrs, children) { return BW.svg(tag, attrs, children); }
  function clone(x) { return JSON.parse(JSON.stringify(x)); }
  function btn(label, attrs, icon) { return el('button', Object.assign({ type: 'button', class: 'btn btn--secondary' }, attrs || {}), [icon ? BW.icon(icon) : null, el('span', { text: label })]); }
  function toast(text, sev) { BW.toast(text, { severity: sev || 'info' }); }
  function fail(err) { toast((err && (err.message || err.code)) || tr('common.network_error'), 'danger'); }
  function r1(v) { return Math.round(v * 10) / 10; }
  function floorOf(code) { return ST.w.floors.filter(function (f) { return f.floor_code === code; })[0] || null; }
  function nodeOf(code) { return ST.w.nodes.filter(function (n) { return n.code === code; })[0] || null; }
  function taken() { var t = {}; ST.w.nodes.forEach(function (n) { t[n.code] = true; }); ST.w.edges.forEach(function (e) { t[e.code] = true; }); (ST.others || []).forEach(function (c) { t[c] = true; }); return t; }
  function prefix() { return ST.origin === 'CUSTOM_BUILDING' ? ST.w.building_id.split('_')[0].slice(0, 4) : ''; }
  function edgeCode() {
    var t = taken(); var p = ST.origin === 'CUSTOM_BUILDING' ? prefix() + '_E' : 'ES';
    for (var n = 1; n < 100000; n++) { var c = p + String(n).padStart(2, '0'); if (!t[c]) { return c; } }
    return null;
  }
  function distOf(e) {
    if (e.type === 'STAIRS') { return 18; }
    if (e.type === 'LIFT') { return 30; }
    var a = nodeOf(e.from); var b = nodeOf(e.to);
    var pts = [[a.x, a.y]].concat(e.waypoints || []).concat([[b.x, b.y]]);
    return Math.round(L.polyLength(pts) * ST.w.m_per_unit * 100) / 100;
  }
  function refreshDistances() { ST.w.edges.forEach(function (e) { if (nodeOf(e.from) && nodeOf(e.to)) { e.distance_m = distOf(e); } }); }

  // ---------------------------------------------------------------- starting a working copy

  function plan1(outline) { return { schema: 'bw-plan/1', outline: outline, spaces: [], doors: [], stairs: [], lifts: [], ramps: [], steps: [], exits: [] }; }
  function rectOutline(vb) { return [[vb[0], vb[1]], [vb[0] + vb[2], vb[1]], [vb[0] + vb[2], vb[1] + vb[3]], [vb[0], vb[1] + vb[3]]]; }

  function newCustom(id, name, nameKn) {
    var vb = [0, 0, 1000, 700];
    return {
      building_id: id, name: name, name_kn: nameKn || name, short_name: name.slice(0, 40), campus: 'BIET Davanagere', default_floor: 'G',
      m_per_unit: 0.05, viewbox: vb, north_deg: 0, assembly_point: null,
      floors: [{ floor_code: 'G', level_index: 0, name: 'Ground Floor', name_kn: 'ನೆಲ ಮಹಡಿ', short_label: 'G', elevation_m: 0, plan: plan1(rectOutline(vb)) }],
      nodes: [], edges: [], cctv_feeds: [], hazard_presets: []
    };
  }

  // ---------------------------------------------------------------- mount

  function mount(host, ctx) {
    ST = ST && ST.building === ctx.building && ST.w ? Object.assign(ST, { host: host, ctx: ctx }) : {
      host: host, ctx: ctx, building: ctx.building, w: null, origin: null, record: null, floor: null, tool: 'select', sel: null, edgeFrom: null,
      cal: [], issues: [], issueCodes: {}, view: null, underlayUrl: {}, others: [], jsonMode: false, dirty: false
    };
    BW.clear(host);
    var head = el('div', { class: 'panel-card' }, [el('h2', { text: tr('studio.title') }), el('p', { class: 'muted small', text: tr('studio.lead') })]);
    host.appendChild(head);
    var bannerHost = el('div');
    host.appendChild(bannerHost);
    var startHost = el('div');
    host.appendChild(startHost);
    ST.editorHost = el('div');
    host.appendChild(ST.editorHost);
    BW.adminApi('/api/admin/studio').then(function (r) {
      ST.jsonMode = r.json_mode_ephemeral;
      ST.records = r.records;
      ST.underlays = r.underlays;
      if (r.json_mode_ephemeral) { bannerHost.appendChild(el('div', { class: 'notice notice--warn', role: 'status' }, [BW.icon('warning'), el('p', { text: tr('studio.json_banner') })])); }
      ST.others = [];
      (ctx.buildings || []).forEach(function (b) { if (b.building_id !== ctx.building) { ST.others.push(b.building_id); } });
      renderStart(startHost);
      if (ST.w) { renderEditor(); }
    }, fail);
  }

  function renderStart(host) {
    BW.clear(host);
    var recs = ST.records || [];
    var card = el('section', { class: 'panel-card', 'aria-labelledby': 'studio-start' }, [el('h3', { id: 'studio-start', text: tr('studio.start') })]);
    if (recs.length) {
      var t = el('table', { class: 'data-table' }, [el('thead', null, el('tr', null, [el('th', { scope: 'col', text: tr('studio.rec.building') }), el('th', { scope: 'col', text: tr('studio.rec.origin') }),
        el('th', { scope: 'col', text: tr('studio.rec.status') }), el('th', { scope: 'col', text: tr('admin.actions') })]))]);
      var body = el('tbody');
      recs.forEach(function (rec) {
        body.appendChild(el('tr', null, [
          el('td', { text: rec.building_id }),
          el('td', { text: rec.origin === 'OVERLAY_FLOOR' ? tr('studio.optA') : tr('studio.optB') }),
          el('td', null, [el('span', { class: 'tag' + (rec.status === 'PUBLISHED' ? ' tag--sample' : ''), text: rec.status + ' · r' + rec.revision }),
            rec.dataset_changed ? el('span', { class: 'tag tag--demo', text: tr('studio.dataset_changed') }) : null]),
          el('td', null, el('div', { class: 'row-actions' }, [btn(tr('studio.open'), { onclick: function () { openRecord(rec.building_id); } }, 'edit')]))
        ]));
      });
      t.appendChild(body);
      card.appendChild(el('div', { class: 'table-wrap' }, t));
    }
    var floors = (ST.ctx.payload.floors || []).slice().sort(function (a, b) { return a.level_index - b.level_index; });
    var floorSel = el('select', { id: 'studio-floor', class: 'input' }, floors.map(function (f) { return el('option', { value: f.floor_code, text: BW.floorLabel(f, BW.lang) + (f.plan && f.plan.is_placeholder ? ' · ' + tr('dash.f.pending') : '') }); }));
    var placeholder = floors.filter(function (f) { return f.plan && f.plan.is_placeholder; })[0];
    if (placeholder) { floorSel.value = placeholder.floor_code; }
    card.appendChild(el('div', { class: 'form-grid form-grid--2' }, [
      el('div', { class: 'panel-card' }, [
        el('h3', { text: tr('studio.optA') }), el('p', { class: 'muted small', text: tr('studio.optA_lead', { b: ST.ctx.building }) }),
        el('div', { class: 'field' }, [el('label', { for: 'studio-floor', text: tr('studio.floor') }), floorSel]),
        btn(tr('studio.optA_go'), { class: 'btn btn--primary', onclick: function () { startOverlay(floorSel.value); } }, 'layers')
      ]),
      el('div', { class: 'panel-card' }, [
        el('h3', { text: tr('studio.optB') }), el('p', { class: 'muted small', text: tr('studio.optB_lead') }),
        el('div', { class: 'field' }, [el('label', { for: 'studio-new-id', text: tr('studio.new_id') }), el('input', { id: 'studio-new-id', class: 'input mono', placeholder: 'NEW_BLOCK', maxlength: 32 })]),
        el('div', { class: 'field' }, [el('label', { for: 'studio-new-name', text: tr('studio.new_name') }), el('input', { id: 'studio-new-name', class: 'input', maxlength: 120 })]),
        btn(tr('studio.optB_go'), { class: 'btn btn--primary', onclick: function () {
          var id = document.getElementById('studio-new-id').value.trim().toUpperCase();
          var name = document.getElementById('studio-new-name').value.trim();
          if (!/^[A-Z][A-Z0-9_]{2,31}$/.test(id) || !name) { toast(tr('studio.new_invalid'), 'warning'); return; }
          if ((ST.ctx.buildings || []).some(function (b) { return b.building_id === id; })) { toast(tr('studio.new_taken'), 'warning'); return; }
          ST.origin = 'CUSTOM_BUILDING'; ST.record = null; ST.w = newCustom(id, name); ST.floor = 'G'; ST.dirty = true; ST.view = null;
          renderEditor();
        } }, 'building')
      ])
    ]));
    host.appendChild(card);
  }

  function openRecord(id) {
    BW.adminApi('/api/admin/studio?building_id=' + encodeURIComponent(id)).then(function (r) {
      ST.record = r.record; ST.origin = r.record.origin; ST.w = clone(r.draft); ST.floor = ST.w.default_floor; ST.dirty = false; ST.view = null; ST.issues = []; ST.issueCodes = {};
      if (!floorOf(ST.floor)) { ST.floor = ST.w.floors[0].floor_code; }
      renderEditor();
    }, fail);
  }

  function startOverlay(floorCode) {
    var existing = (ST.records || []).filter(function (r) { return r.building_id === ST.ctx.building; })[0];
    if (existing) { openRecord(existing.building_id); return; }
    BW.adminApi('/api/admin/studio/export?building_id=' + encodeURIComponent(ST.ctx.building)).then(function (file) {
      var w = file.buildings[0];
      var f = w.floors.filter(function (x) { return x.floor_code === floorCode; })[0];
      if (f.plan.schema !== 'bw-plan/1') {
        var outline = f.plan.outline && f.plan.outline.length >= 3 ? f.plan.outline : rectOutline(w.viewbox);
        f.plan = plan1(outline);
      }
      ST.origin = 'OVERLAY_FLOOR'; ST.record = null; ST.w = w; ST.floor = floorCode; ST.dirty = true; ST.view = null;
      renderEditor();
    }, fail);
  }

  // ---------------------------------------------------------------- editor

  function renderEditor() {
    var host = ST.editorHost;
    BW.clear(host);
    if (!ST.w) { return; }
    var bar = el('div', { class: 'studio__bar' }, [
      el('strong', { text: ST.w.building_id + ' · ' + (ST.origin === 'OVERLAY_FLOOR' ? tr('studio.optA') : tr('studio.optB')) + (ST.record ? ' · r' + ST.record.revision : '') }),
      el('span', { class: 'tag', text: tr('studio.scale', { m: ST.w.m_per_unit.toFixed(4) }) })
    ]);
    host.appendChild(bar);
    var floorRow = el('div', { class: 'mapbox__floors', role: 'group', 'aria-label': tr('floor.pills') }, ST.w.floors.slice().sort(function (a, b) { return a.level_index - b.level_index; }).map(function (f) {
      return btn(f.short_label, { class: 'btn ' + (f.floor_code === ST.floor ? 'btn--primary' : 'btn--secondary'), 'aria-pressed': f.floor_code === ST.floor ? 'true' : 'false', onclick: function () { ST.floor = f.floor_code; ST.sel = null; ST.edgeFrom = null; renderEditor(); } });
    }));
    if (ST.origin === 'CUSTOM_BUILDING') { floorRow.appendChild(btn(tr('studio.add_floor'), { onclick: addFloor }, 'plus')); }
    host.appendChild(floorRow);
    var tools = el('div', { class: 'studio__tools', role: 'toolbar', 'aria-label': tr('studio.tools') }, TOOLS.map(function (t) {
      return btn(tr('studio.tool.' + t[0]), { class: 'btn btn--quiet', 'aria-pressed': ST.tool === t[0] ? 'true' : 'false', onclick: function () { ST.tool = t[0]; ST.edgeFrom = null; ST.cal = []; renderEditor(); } }, t[1]);
    }));
    var importLabel = el('label', { class: 'btn btn--secondary file-label' }, [BW.icon('upload'), el('span', { text: tr('studio.import') }),
      el('input', { type: 'file', accept: '.pdf,.dxf,.svg,.png,.jpg,.jpeg,application/pdf,image/svg+xml,image/png,image/jpeg', 'aria-label': tr('studio.import'), onchange: function (ev) { var f = ev.target.files && ev.target.files[0]; if (f) { importFile(f); } ev.target.value = ''; } })]);
    tools.appendChild(importLabel);
    host.appendChild(tools);
    var progress = el('progress', { class: 'studio__progress', id: 'studio-progress', max: 100, value: 0, hidden: true });
    host.appendChild(progress);
    var canvas = el('div', { class: 'studio__canvas', 'data-tool': ST.tool });
    var side = el('aside', { class: 'studio__side panel-card', 'aria-label': tr('studio.inspector') });
    host.appendChild(el('div', { class: 'studio' }, [canvas, side]));
    ST.canvas = canvas;
    ST.side = side;
    drawCanvas();
    renderSide();
    host.appendChild(actions());
  }

  function addFloor() {
    var levels = ST.w.floors.map(function (f) { return f.level_index; });
    var next = Math.max.apply(null, levels) + 1;
    var code = next === 0 ? 'G' : next + 'F';
    ST.w.floors.push({ floor_code: code, level_index: next, name: 'Floor ' + code, name_kn: 'ಮಹಡಿ ' + code, short_label: code, elevation_m: r1(3.6 * next), plan: plan1(rectOutline(ST.w.viewbox)) });
    ST.floor = code; ST.dirty = true;
    renderEditor();
  }

  function viewBox() {
    if (!ST.view) { var vb = ST.w.viewbox; ST.view = { x: vb[0], y: vb[1], w: vb[2], h: vb[3] }; }
    return ST.view;
  }

  function toPlan(s, ev) {
    var pt = s.createSVGPoint(); pt.x = ev.clientX; pt.y = ev.clientY;
    var p = pt.matrixTransform(s.getScreenCTM().inverse());
    return [r1(p.x), r1(p.y)];
  }

  function drawCanvas() {
    var host = ST.canvas;
    BW.clear(host);
    host.setAttribute('data-tool', ST.tool);
    var v = viewBox();
    var unit = Math.max(ST.w.viewbox[2], ST.w.viewbox[3]) / 160;
    var s = svg('svg', { viewBox: [v.x, v.y, v.w, v.h].join(' '), role: 'img', 'aria-label': tr('studio.canvas', { f: ST.floor }), preserveAspectRatio: 'xMidYMid meet' });
    var f = floorOf(ST.floor);
    var plan = f.plan;
    if (plan.underlay && plan.underlay.id) {
      s.appendChild(svg('image', { href: '/api/underlays/' + encodeURIComponent(plan.underlay.id), x: plan.underlay.x, y: plan.underlay.y, width: plan.underlay.w, height: plan.underlay.h, opacity: 0.55, preserveAspectRatio: 'none' }));
    }
    s.appendChild(svg('polygon', { points: plan.outline.map(function (p) { return p.join(','); }).join(' '), fill: 'rgba(241, 245, 249, 0.35)', stroke: '#1E293B', 'stroke-width': unit * 0.35 }));
    (plan.spaces || []).forEach(function (sp) {
      s.appendChild(svg('rect', { x: sp.rect[0], y: sp.rect[1], width: sp.rect[2], height: sp.rect[3], fill: 'rgba(29, 78, 216, 0.08)', stroke: ST.issueCodes[sp.node] ? '#DC2626' : '#1D4ED8', 'stroke-width': unit * 0.25, 'data-space': sp.id }));
      s.appendChild(svg('text', { x: sp.rect[0] + unit * 0.6, y: sp.rect[1] + unit * 1.6, 'font-size': unit * 1.2, fill: '#0F172A' }, sp.label || sp.id));
    });
    ST.w.edges.forEach(function (e) {
      var a = nodeOf(e.from); var b = nodeOf(e.to);
      if (!a || !b) { return; }
      var here = a.floor === ST.floor || b.floor === ST.floor;
      if (!here) { return; }
      var vertical = e.type === 'STAIRS' || e.type === 'LIFT';
      var color = ST.issueCodes[e.code] ? '#DC2626' : e.type === 'RAMP' ? '#0F766E' : e.type === 'STEPS' ? '#92400E' : '#1D4ED8';
      if (vertical) {
        var on = a.floor === ST.floor ? a : b;
        s.appendChild(svg('circle', { cx: on.x, cy: on.y, r: unit * 1.4, fill: 'none', stroke: color, 'stroke-width': unit * 0.3, 'stroke-dasharray': unit + ' ' + unit * 0.6, 'data-edge': e.code }));
        return;
      }
      var pts = [[a.x, a.y]].concat(e.waypoints || []).concat([[b.x, b.y]]);
      s.appendChild(svg('polyline', { points: pts.map(function (p) { return p.join(','); }).join(' '), fill: 'none', stroke: color, 'stroke-width': unit * (ST.sel && ST.sel.edge === e.code ? 0.7 : 0.4), 'data-edge': e.code, 'stroke-linecap': 'round' }));
    });
    ST.w.nodes.filter(function (n) { return n.floor === ST.floor; }).forEach(function (n) {
      var selected = ST.sel && ST.sel.node === n.code;
      var color = ST.issueCodes[n.code] ? '#DC2626' : n.is_exit ? '#15803D' : n.is_refuge ? '#B45309' : ROOM.indexOf(n.type) >= 0 ? '#0F172A' : '#1D4ED8';
      s.appendChild(svg('circle', { cx: n.x, cy: n.y, r: unit * (selected ? 1.1 : 0.8), fill: selected ? '#FFFFFF' : color, stroke: color, 'stroke-width': unit * 0.3, 'data-node': n.code }, svg('title', null, n.code + ' · ' + n.type)));
      if (ST.w.nodes.length < 400) { s.appendChild(svg('text', { x: n.x + unit * 1.2, y: n.y - unit * 0.8, 'font-size': unit * 1.05, fill: '#0F172A' }, n.code)); }
    });
    ST.cal.forEach(function (p) { s.appendChild(svg('circle', { cx: p[0], cy: p[1], r: unit * 0.9, fill: '#D97706' })); });
    if (ST.cal.length === 2) { s.appendChild(svg('line', { x1: ST.cal[0][0], y1: ST.cal[0][1], x2: ST.cal[1][0], y2: ST.cal[1][1], stroke: '#D97706', 'stroke-width': unit * 0.3 })); }
    if (ST.drag && ST.drag.rect) { var rr = ST.drag.rect; s.appendChild(svg('rect', { x: rr[0], y: rr[1], width: rr[2], height: rr[3], fill: 'none', stroke: '#1D4ED8', 'stroke-dasharray': unit + ' ' + unit })); }
    if (ST.outlineDraft && ST.outlineDraft.length) { s.appendChild(svg('polyline', { points: ST.outlineDraft.map(function (p) { return p.join(','); }).join(' '), fill: 'none', stroke: '#D97706', 'stroke-width': unit * 0.35 })); }
    bindCanvas(s);
    host.appendChild(s);
  }

  function nearestNode(pt, floor) {
    var best = null; var lim = Math.max(ST.w.viewbox[2], ST.w.viewbox[3]) / 60;
    ST.w.nodes.forEach(function (n) { if (n.floor !== floor) { return; } var d = Math.hypot(n.x - pt[0], n.y - pt[1]); if (d < lim && (!best || d < best.d)) { best = { n: n, d: d }; } });
    return best ? best.n : null;
  }

  function bindCanvas(s) {
    var down = null;
    s.addEventListener('wheel', function (ev) {
      ev.preventDefault();
      var v = viewBox(); var p = toPlan(s, ev); var k = ev.deltaY > 0 ? 1.15 : 1 / 1.15;
      ST.view = { x: p[0] - (p[0] - v.x) * k, y: p[1] - (p[1] - v.y) * k, w: v.w * k, h: v.h * k };
      s.setAttribute('viewBox', [ST.view.x, ST.view.y, ST.view.w, ST.view.h].join(' '));
    }, { passive: false });
    s.addEventListener('pointerdown', function (ev) {
      var pt = toPlan(s, ev);
      down = { pt: pt, cx: ev.clientX, cy: ev.clientY, node: ev.target.getAttribute('data-node') };
      if (ST.tool === 'pan' || (ST.tool === 'select' && down.node)) { s.setPointerCapture(ev.pointerId); }
      if (ST.tool === 'room') { ST.drag = { start: pt, rect: [pt[0], pt[1], 0, 0] }; s.setPointerCapture(ev.pointerId); }
    });
    s.addEventListener('pointermove', function (ev) {
      if (!down) { return; }
      if (ST.tool === 'pan') {
        var v = viewBox(); var scale = v.w / s.clientWidth;
        ST.view = { x: v.x - (ev.clientX - down.cx) * scale, y: v.y - (ev.clientY - down.cy) * scale, w: v.w, h: v.h };
        down.cx = ev.clientX; down.cy = ev.clientY;
        s.setAttribute('viewBox', [ST.view.x, ST.view.y, ST.view.w, ST.view.h].join(' '));
      } else if (ST.tool === 'select' && down.node) {
        var n = nodeOf(down.node); var pt = toPlan(s, ev);
        n.x = pt[0]; n.y = pt[1]; down.moved = true;
        var c = s.querySelector('[data-node="' + down.node + '"]');
        if (c) { c.setAttribute('cx', n.x); c.setAttribute('cy', n.y); }
      } else if (ST.tool === 'room' && ST.drag) {
        var p2 = toPlan(s, ev); var a = ST.drag.start;
        ST.drag.rect = [Math.min(a[0], p2[0]), Math.min(a[1], p2[1]), Math.abs(p2[0] - a[0]), Math.abs(p2[1] - a[1])];
      }
    });
    s.addEventListener('pointerup', function (ev) {
      if (!down) { return; }
      var pt = toPlan(s, ev);
      var d = down; down = null;
      if (ST.tool === 'select') {
        if (d.node && d.moved) { refreshDistances(); ST.dirty = true; ST.sel = { node: d.node }; renderEditor(); return; }
        var hitEdge = ev.target.getAttribute('data-edge');
        ST.sel = d.node ? { node: d.node } : hitEdge ? { edge: hitEdge } : null;
        renderEditor();
      } else if (ST.tool === 'node') { addNode(pt); }
      else if (ST.tool === 'edge') { edgeClick(pt); }
      else if (ST.tool === 'room' && ST.drag) { var rect = ST.drag.rect; ST.drag = null; if (rect[2] > 2 && rect[3] > 2) { addRoom(rect); } else { drawCanvas(); } }
      else if (ST.tool === 'outline') {
        ST.outlineDraft = (ST.outlineDraft || []).concat([pt]);
        drawCanvas(); renderSide();
      } else if (ST.tool === 'calibrate') {
        ST.cal = ST.cal.length >= 2 ? [pt] : ST.cal.concat([pt]);
        drawCanvas(); renderSide();
      } else if (ST.tool === 'pin') { ST.pinAt = pt; renderSide(); }
    });
  }

  function addNode(pt) {
    var type = ST.nextType || 'CORRIDOR';
    var code = L.suggestCode(prefix(), ST.floor, type, taken());
    var n = { code: code, floor: ST.floor, type: type, name: tr('studio.node_default', { t: type, c: code }), name_kn: code, room_no: null, x: pt[0], y: pt[1],
      is_exit: type === 'EXIT' || type === 'ENTRANCE' ? 1 : 0, is_accessible: 1, is_refuge: type === 'REFUGE' ? 1 : 0, is_qr_anchor: 0, is_transit: TRANSIT.indexOf(type) >= 0 ? 1 : 0, aliases: [] };
    ST.w.nodes.push(n);
    ST.sel = { node: code }; ST.dirty = true;
    renderEditor();
  }

  function edgeClick(pt) {
    var n = nearestNode(pt, ST.floor);
    if (!n) { toast(tr('studio.edge_pick'), 'warning'); return; }
    if (!ST.edgeFrom) { ST.edgeFrom = n.code; ST.sel = { node: n.code }; renderEditor(); return; }
    if (ST.edgeFrom === n.code) { ST.edgeFrom = null; renderEditor(); return; }
    var a = nodeOf(ST.edgeFrom);
    var type = ST.nextEdgeType || 'CORRIDOR';
    var e = { code: edgeCode(), from: a.code, to: n.code, type: type, distance_m: 0, rise_m: 0, is_accessible: type === 'STAIRS' || type === 'STEPS' ? 0 : 1,
      waypoints: ST.ortho === false ? [] : L.orthoWaypoints([a.x, a.y], [n.x, n.y]), cctv: null };
    e.distance_m = distOf(e);
    ST.w.edges.push(e);
    ST.edgeFrom = null; ST.sel = { edge: e.code }; ST.dirty = true;
    renderEditor();
  }

  function addRoom(rect) {
    var f = floorOf(ST.floor);
    var sel = ST.sel && ST.sel.node ? nodeOf(ST.sel.node) : null;
    var n = sel && ROOM.indexOf(sel.type) >= 0 && !f.plan.spaces.some(function (sp) { return sp.node === sel.code; }) ? sel : null;
    if (!n) {
      var code = L.suggestCode(prefix(), ST.floor, 'CLASSROOM', taken());
      n = { code: code, floor: ST.floor, type: 'CLASSROOM', name: tr('studio.room_default', { c: code }), name_kn: code, room_no: null, x: r1(rect[0] + rect[2] / 2), y: r1(rect[1] + rect[3] / 2),
        is_exit: 0, is_accessible: 1, is_refuge: 0, is_qr_anchor: 0, is_transit: 0, aliases: [] };
      ST.w.nodes.push(n);
    }
    f.plan.spaces.push({ id: n.code.replace(/_/g, '').slice(-12), kind: n.type, node: n.code, room_no: n.room_no, label: n.name, label_kn: n.name_kn, rect: rect.map(r1) });
    ST.sel = { node: n.code }; ST.dirty = true;
    renderEditor();
  }

  // ---------------------------------------------------------------- inspector

  function inputRow(id, label, value, onChange, attrs) {
    var i = el('input', Object.assign({ id: id, class: 'input', value: value === null || value === undefined ? '' : String(value) }, attrs || {}));
    i.addEventListener('change', function () { onChange(i.value); ST.dirty = true; window.setTimeout(drawCanvas, 0); });
    return el('div', { class: 'field' }, [el('label', { for: id, text: label }), i]);
  }
  function selectRow(id, label, options, value, onChange) {
    var s = el('select', { id: id, class: 'input' }, options.map(function (o) { return el('option', { value: o, text: o }); }));
    s.value = value;
    s.addEventListener('change', function () { onChange(s.value); ST.dirty = true; window.setTimeout(renderEditor, 0); });
    return el('div', { class: 'field' }, [el('label', { for: id, text: label }), s]);
  }
  function check(id, label, on, onChange) {
    var c = el('input', { id: id, type: 'checkbox', checked: !!on });
    c.addEventListener('change', function () { onChange(c.checked ? 1 : 0); ST.dirty = true; window.setTimeout(drawCanvas, 0); });
    return el('label', { class: 'switch', for: id }, [el('span', { text: label }), c]);
  }

  function renderSide() {
    var side = ST.side;
    BW.clear(side);
    side.appendChild(el('h3', { text: tr('studio.inspector') }));
    if (ST.tool === 'node') { side.appendChild(selectRow('st-nexttype', tr('studio.next_type'), NODE_TYPES, ST.nextType || 'CORRIDOR', function (v) { ST.nextType = v; })); }
    if (ST.tool === 'edge') {
      side.appendChild(selectRow('st-nextedge', tr('studio.next_edge'), EDGE_TYPES.filter(function (t) { return t !== 'STAIRS' && t !== 'LIFT'; }), ST.nextEdgeType || 'CORRIDOR', function (v) { ST.nextEdgeType = v; }));
      side.appendChild(check('st-ortho', tr('studio.ortho'), ST.ortho !== false, function (v) { ST.ortho = !!v; }));
      side.appendChild(el('p', { class: 'muted small', text: ST.edgeFrom ? tr('studio.edge_to', { c: ST.edgeFrom }) : tr('studio.edge_from') }));
    }
    if (ST.tool === 'calibrate') { calibrationPanel(side); return; }
    if (ST.tool === 'outline') { outlinePanel(side); return; }
    if (ST.tool === 'pin') { pinPanel(side); return; }
    if (ST.sel && ST.sel.node && nodeOf(ST.sel.node)) { nodePanel(side, nodeOf(ST.sel.node)); }
    else if (ST.sel && ST.sel.edge) { var e = ST.w.edges.filter(function (x) { return x.code === ST.sel.edge; })[0]; if (e) { edgePanel(side, e); } }
    else { side.appendChild(el('p', { class: 'muted', text: tr('studio.hint') })); }
    issuesPanel(side);
  }

  function nodePanel(side, n) {
    var renameRefs = function (oldC, newC) {
      ST.w.edges.forEach(function (e) { if (e.from === oldC) { e.from = newC; } if (e.to === oldC) { e.to = newC; } });
      ST.w.floors.forEach(function (f) { (f.plan.spaces || []).forEach(function (sp) { if (sp.node === oldC) { sp.node = newC; } }); (f.plan.exits || []).forEach(function (x) { if (x.node === oldC) { x.node = newC; } }); });
    };
    side.appendChild(inputRow('sn-code', tr('studio.code'), n.code, function (v) {
      var c = v.trim().toUpperCase();
      if (!L.CODE_RE.test(c) || (c !== n.code && taken()[c])) { toast(tr('studio.code_bad'), 'warning'); return; }
      renameRefs(n.code, c); n.code = c; ST.sel = { node: c }; renderEditor();
    }, { class: 'input mono' }));
    side.appendChild(selectRow('sn-type', tr('studio.type'), NODE_TYPES, n.type, function (v) {
      n.type = v; n.is_transit = TRANSIT.indexOf(v) >= 0 ? 1 : 0;
      ST.w.floors.forEach(function (f) { (f.plan.spaces || []).forEach(function (sp) { if (sp.node === n.code) { sp.kind = v; } }); });
    }));
    side.appendChild(inputRow('sn-name', tr('studio.name_en'), n.name, function (v) { n.name = v.trim(); syncSpace(n); }));
    side.appendChild(inputRow('sn-name-kn', tr('studio.name_kn'), n.name_kn, function (v) { n.name_kn = v.trim(); syncSpace(n); }, { lang: 'kn' }));
    side.appendChild(inputRow('sn-room', tr('studio.room_no'), n.room_no, function (v) { n.room_no = v.trim() || null; syncSpace(n); }));
    side.appendChild(inputRow('sn-alias', tr('admin.aliases'), (n.aliases || []).join('; '), function (v) { n.aliases = v.split(';').map(function (x) { return x.trim(); }).filter(Boolean); }));
    side.appendChild(check('sn-exit', tr('studio.flag.exit'), n.is_exit, function (v) { n.is_exit = v; }));
    side.appendChild(check('sn-acc', tr('studio.flag.acc'), n.is_accessible, function (v) { n.is_accessible = v; }));
    side.appendChild(check('sn-ref', tr('studio.flag.refuge'), n.is_refuge, function (v) { n.is_refuge = v; }));
    side.appendChild(check('sn-qr', tr('studio.flag.qr'), n.is_qr_anchor, function (v) { n.is_qr_anchor = v; }));
    if (n.type === 'STAIRS' || n.type === 'LIFT') { verticalPanel(side, n); }
    side.appendChild(btn(tr('admin.delete'), { class: 'btn btn--danger', onclick: function () {
      ST.w.nodes = ST.w.nodes.filter(function (x) { return x.code !== n.code; });
      ST.w.edges = ST.w.edges.filter(function (e) { return e.from !== n.code && e.to !== n.code; });
      ST.w.floors.forEach(function (f) { f.plan.spaces = (f.plan.spaces || []).filter(function (sp) { return sp.node !== n.code; }); });
      ST.sel = null; ST.dirty = true; renderEditor();
    } }, 'trash'));
  }

  function syncSpace(n) {
    ST.w.floors.forEach(function (f) { (f.plan.spaces || []).forEach(function (sp) { if (sp.node === n.code) { sp.label = n.name; sp.label_kn = n.name_kn; sp.room_no = n.room_no; } }); });
  }

  function verticalPanel(side, n) {
    var f = floorOf(n.floor);
    var adjacent = ST.w.floors.filter(function (x) { return Math.abs(x.level_index - f.level_index) === 1; });
    var candidates = [];
    adjacent.forEach(function (af) { ST.w.nodes.forEach(function (m) { if (m.floor === af.floor_code && m.type === n.type) { candidates.push(m.code); } }); });
    var linked = ST.w.edges.filter(function (e) { return (e.type === 'STAIRS' || e.type === 'LIFT') && (e.from === n.code || e.to === n.code); });
    side.appendChild(el('p', { class: 'small', text: BW.trn('studio.vertical', linked.length) }));
    if (!candidates.length) { side.appendChild(el('p', { class: 'muted small', text: tr('studio.vertical_none') })); return; }
    var s = el('select', { id: 'sn-vlink', class: 'input' }, candidates.map(function (c) { return el('option', { value: c, text: c }); }));
    side.appendChild(el('div', { class: 'field' }, [el('label', { for: 'sn-vlink', text: tr('studio.vertical_to') }), s]));
    side.appendChild(btn(tr('studio.vertical_add'), { onclick: function () {
      var e = { code: edgeCode(), from: n.code, to: s.value, type: n.type === 'LIFT' ? 'LIFT' : 'STAIRS', distance_m: n.type === 'LIFT' ? 30 : 18, rise_m: 0, is_accessible: n.type === 'LIFT' ? 1 : 0, waypoints: [], cctv: null };
      ST.w.edges.push(e); ST.dirty = true; renderEditor();
    } }, n.type === 'LIFT' ? 'lift' : 'stairs-up'));
  }

  function edgePanel(side, e) {
    side.appendChild(el('p', { class: 'mono small', text: e.code + ' · ' + e.from + ' → ' + e.to }));
    if (e.type !== 'STAIRS' && e.type !== 'LIFT') {
      side.appendChild(selectRow('se-type', tr('studio.type'), EDGE_TYPES.filter(function (t) { return t !== 'STAIRS' && t !== 'LIFT'; }), e.type, function (v) {
        e.type = v; e.is_accessible = v === 'STEPS' ? 0 : 1; if (v !== 'STEPS' && v !== 'RAMP') { e.rise_m = 0; }
      }));
    }
    side.appendChild(el('p', { class: 'small', text: tr('studio.distance', { d: e.distance_m }) }));
    if (e.type === 'STEPS' || e.type === 'RAMP') {
      side.appendChild(inputRow('se-rise', tr('studio.rise'), e.rise_m, function (v) { var x = Number(v); e.rise_m = Number.isFinite(x) ? Math.round(x * 100) / 100 : 0; window.setTimeout(renderSide, 0); }, { type: 'number', step: '0.01' }));
      if (e.type === 'RAMP') {
        var g = L.gradeOf(e.rise_m, e.distance_m);
        side.appendChild(el('p', { class: 'grade', 'data-ok': g.ok ? 'true' : 'false' }, [BW.icon(g.ok ? 'check' : 'warning', 'icon--sm'), el('span', { text: g.ok ? tr('studio.grade_ok', { g: g.label }) : tr('studio.grade_bad', { g: g.label }) })]));
      }
    }
    side.appendChild(btn(tr('admin.delete'), { class: 'btn btn--danger', onclick: function () { ST.w.edges = ST.w.edges.filter(function (x) { return x.code !== e.code; }); ST.sel = null; ST.dirty = true; renderEditor(); } }, 'trash'));
    issuesPanel(side);
  }

  function calibrationPanel(side) {
    side.appendChild(el('p', { class: 'muted small', text: tr('studio.cal_lead') }));
    if (ST.cal.length < 2) { side.appendChild(el('p', { text: BW.trn('studio.cal_pick', 2 - ST.cal.length) })); return; }
    var units = Math.hypot(ST.cal[1][0] - ST.cal[0][0], ST.cal[1][1] - ST.cal[0][1]);
    var dist = el('input', { id: 'cal-d', class: 'input', type: 'number', min: '0.01', step: '0.01' });
    var unitSel = el('select', { id: 'cal-u', class: 'input' }, [el('option', { value: 'm', text: tr('studio.cal_m') }), el('option', { value: 'ft', text: tr('studio.cal_ft') })]);
    side.appendChild(el('div', { class: 'field' }, [el('label', { for: 'cal-d', text: tr('studio.cal_dist') }), dist]));
    side.appendChild(el('div', { class: 'field' }, [el('label', { for: 'cal-u', text: tr('studio.cal_unit') }), unitSel]));
    side.appendChild(btn(tr('studio.cal_apply'), { class: 'btn btn--primary', onclick: function () {
      var d = Number(dist.value);
      if (!(d > 0)) { toast(tr('studio.cal_need'), 'warning'); return; }
      var meters = unitSel.value === 'ft' ? d * 0.3048 : d;
      var mpu = meters / units;
      var f = floorOf(ST.floor);
      if (ST.origin === 'OVERLAY_FLOOR') {
        // The building's scale is fixed: resize the underlay so that its calibrated metres match the building's units.
        var u = f.plan.underlay;
        if (!u) { toast(tr('studio.cal_underlay'), 'warning'); return; }
        var k = mpu / ST.w.m_per_unit;
        u.x = r1(ST.cal[0][0] - (ST.cal[0][0] - u.x) * k); u.y = r1(ST.cal[0][1] - (ST.cal[0][1] - u.y) * k); u.w = r1(u.w * k); u.h = r1(u.h * k);
      } else {
        ST.w.m_per_unit = Math.round(mpu * 1e6) / 1e6;
      }
      refreshDistances();
      ST.cal = []; ST.dirty = true; ST.tool = 'select';
      toast(tr('studio.cal_done', { m: ST.w.m_per_unit.toFixed(4) }), 'success');
      renderEditor();
    } }, 'ruler'));
  }

  function outlinePanel(side) {
    side.appendChild(el('p', { class: 'muted small', text: tr('studio.outline_lead') }));
    side.appendChild(el('p', { text: BW.trn('studio.outline_pts', (ST.outlineDraft || []).length) }));
    side.appendChild(el('div', { class: 'form-actions' }, [
      btn(tr('studio.outline_apply'), { class: 'btn btn--primary', onclick: function () {
        if (!ST.outlineDraft || ST.outlineDraft.length < 3) { toast(tr('studio.outline_need'), 'warning'); return; }
        floorOf(ST.floor).plan.outline = ST.outlineDraft; ST.outlineDraft = null; ST.dirty = true; ST.tool = 'select'; renderEditor();
      } }, 'check'),
      btn(tr('common.cancel'), { onclick: function () { ST.outlineDraft = null; drawCanvas(); renderSide(); } })
    ]));
  }

  function pinPanel(side) {
    var exists = (ST.ctx.buildings || []).some(function (b) { return b.building_id === ST.w.building_id; });
    side.appendChild(el('p', { class: 'muted small', text: tr('studio.pin_lead') }));
    if (!exists) { side.appendChild(el('p', { class: 'notice', text: tr('studio.pin_publish_first') })); return; }
    if (!ST.pinAt) { side.appendChild(el('p', { text: tr('studio.pin_pick') })); return; }
    var type = el('select', { id: 'pin-type', class: 'input' }, ['EXTINGUISHER', 'HOSE_REEL', 'FIRST_AID'].map(function (t) { return el('option', { value: t, text: tr('asset.' + t) }); }));
    var label = el('input', { id: 'pin-label', class: 'input', maxlength: 120 });
    side.appendChild(el('div', { class: 'field' }, [el('label', { for: 'pin-type', text: tr('admin.sa.type') }), type]));
    side.appendChild(el('div', { class: 'field' }, [el('label', { for: 'pin-label', text: tr('admin.sa.label') }), label]));
    side.appendChild(btn(tr('admin.save'), { class: 'btn btn--primary', onclick: function () {
      BW.adminApi('/api/admin/safety-assets', { method: 'POST', body: { building_id: ST.w.building_id, floor_code: ST.floor, asset_type: type.value, x: ST.pinAt[0], y: ST.pinAt[1], label_en: label.value.trim() || tr('asset.' + type.value), survey_status: 'PENDING_SURVEY' } })
        .then(function () { toast(tr('admin.saved'), 'success'); ST.pinAt = null; renderSide(); }, fail);
    } }, 'save'));
  }

  function issuesPanel(side) {
    if (!ST.checked) { return; }
    side.appendChild(el('h3', { text: tr('studio.preflight') }));
    if (!ST.issues.length) { side.appendChild(el('p', { class: 'studio__ok' }, [BW.icon('check'), el('span', { text: tr('studio.preflight_ok') })])); return; }
    var ul = el('ul', { class: 'studio__issues' });
    ST.issues.forEach(function (i) {
      ul.appendChild(el('li', { 'data-level': i.level }, [el('strong', { text: i.rule + ' ' }), el('span', { text: i.message })]));
    });
    side.appendChild(ul);
  }

  // ---------------------------------------------------------------- import and underlays

  function setProgress(v) { var p = document.getElementById('studio-progress'); if (p) { p.hidden = v === null; p.value = v || 0; } }

  function sha256Hex(buf) {
    return window.crypto.subtle.digest('SHA-256', buf).then(function (d) { return Array.prototype.map.call(new Uint8Array(d), function (x) { return (x + 0x100).toString(16).slice(1); }).join(''); });
  }
  function b64(bytes) {
    var s = ''; var step = 0x8000;
    for (var i = 0; i < bytes.length; i += step) { s += String.fromCharCode.apply(null, bytes.subarray(i, i + step)); }
    return window.btoa(s);
  }

  function canvasBlob(canvas) {
    return new Promise(function (resolve) {
      canvas.toBlob(function (b) {
        if (b && b.type === 'image/webp') { resolve(b); return; }
        canvas.toBlob(function (p) { resolve(p); }, 'image/png');
      }, 'image/webp', 0.86);
    });
  }

  function fitCanvas(w, h) {
    var k = Math.min(1, MAX_PX / Math.max(w, h));
    var c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(w * k)); c.height = Math.max(1, Math.round(h * k));
    return { canvas: c, k: k };
  }

  function uploadUnderlay(blob, mime, width, height, name) {
    return blob.arrayBuffer().then(function (ab) {
      var bytes = new Uint8Array(ab);
      if (bytes.length > 6291456) { throw new Error(tr('studio.too_big')); }
      return sha256Hex(ab).then(function (hash) {
        var count = Math.ceil(bytes.length / CHUNK);
        setProgress(1);
        return BW.adminApi('/api/admin/underlays/init', { method: 'POST', body: { building_id: ST.w.building_id, floor_code: ST.floor, mime: mime, byte_size: bytes.length, sha256: hash, chunk_count: count, width_px: width, height_px: height, source_name: name } })
          .then(function (r) {
            var id = r.underlay.underlay_id;
            var i = 0;
            var next = function () {
              if (i >= count) { return BW.adminApi('/api/admin/underlays/' + id + '/finalize', { method: 'POST', timeoutMs: 30000 }); }
              var part = bytes.subarray(i * CHUNK, Math.min(bytes.length, (i + 1) * CHUNK));
              return BW.adminApi('/api/admin/underlays/' + id + '/chunks/' + i, { method: 'PUT', body: { data_b64: b64(part) }, timeoutMs: 30000 }).then(function () { i++; setProgress(Math.round((i / count) * 100)); return next(); });
            };
            return next();
          });
      });
    }).then(function (r) { setProgress(null); return r.underlay; }, function (err) { setProgress(null); throw err; });
  }

  function placeUnderlay(u) {
    var f = floorOf(ST.floor);
    var vb = ST.w.viewbox;
    if (ST.origin === 'CUSTOM_BUILDING' && !ST.w.nodes.length) {
      ST.w.viewbox = [0, 0, u.width_px, u.height_px];
      ST.w.floors.forEach(function (fl) { if (!fl.plan.spaces.length && fl.plan.outline.length === 4) { fl.plan.outline = rectOutline(ST.w.viewbox); } });
      f.plan.underlay = { id: u.underlay_id, x: 0, y: 0, w: u.width_px, h: u.height_px };
    } else {
      var k = Math.min(vb[2] / u.width_px, vb[3] / u.height_px);
      f.plan.underlay = { id: u.underlay_id, x: vb[0], y: vb[1], w: r1(u.width_px * k), h: r1(u.height_px * k) };
    }
    ST.view = null; ST.dirty = true;
    toast(tr('studio.imported'), 'success');
    renderEditor();
  }

  function importFile(file) {
    var name = file.name.toLowerCase();
    var go;
    if (/\.pdf$/.test(name) || file.type === 'application/pdf') { go = importPdf(file); }
    else if (/\.dxf$/.test(name)) { go = file.text().then(importDxf); }
    else if (/\.svg$/.test(name) || file.type === 'image/svg+xml') {
      go = file.text().then(function (text) {
        var m = /viewBox\s*=\s*"[\d.\s-]*?([\d.]+)\s+([\d.]+)"/.exec(text);
        var w = m ? Math.round(Number(m[1])) : 1000; var h = m ? Math.round(Number(m[2])) : 700;
        return uploadUnderlay(new Blob([text], { type: 'image/svg+xml' }), 'image/svg+xml', Math.min(4096, Math.max(1, w)), Math.min(4096, Math.max(1, h)), file.name);
      });
    } else if (/\.(png|jpe?g)$/.test(name)) {
      go = window.createImageBitmap(file).then(function (bmp) {
        var c = fitCanvas(bmp.width, bmp.height);
        c.canvas.getContext('2d').drawImage(bmp, 0, 0, c.canvas.width, c.canvas.height);
        return canvasBlob(c.canvas).then(function (b) { return uploadUnderlay(b, b.type, c.canvas.width, c.canvas.height, file.name); });
      });
    } else { toast(tr('studio.unsupported'), 'warning'); return; }
    go.then(placeUnderlay, fail);
  }

  function importPdf(file) {
    return import(PDFJS).then(function (pdfjs) {
      pdfjs.GlobalWorkerOptions.workerSrc = PDF_WORKER;
      return file.arrayBuffer().then(function (ab) {
        return pdfjs.getDocument({ data: new Uint8Array(ab), disableFontFace: true, useWasm: false, enableXfa: false, standardFontDataUrl: '/vendor/pdfjs/standard_fonts/' }).promise;
      }).then(function (doc) { return doc.getPage(1); }).then(function (page) {
        var base = page.getViewport({ scale: 1 });
        var scale = MAX_PX / Math.max(base.width, base.height);
        var vp = page.getViewport({ scale: scale });
        var c = document.createElement('canvas');
        c.width = Math.round(vp.width); c.height = Math.round(vp.height);
        var ctx = c.getContext('2d');
        ctx.fillStyle = '#FFFFFF'; ctx.fillRect(0, 0, c.width, c.height);
        return page.render({ canvasContext: ctx, viewport: vp }).promise.then(function () {
          return canvasBlob(c).then(function (b) { return uploadUnderlay(b, b.type, c.width, c.height, file.name); });
        });
      });
    });
  }

  function importDxf(text) {
    var d = L.parseDxf(text);
    if (!d.bounds || !d.segments.length) { return Promise.reject(new Error(tr('studio.dxf_empty'))); }
    var w = d.bounds.maxX - d.bounds.minX || 1; var h = d.bounds.maxY - d.bounds.minY || 1;
    var c = fitCanvas(w * 1000, h * 1000);
    var k = Math.min(c.canvas.width / w, c.canvas.height / h);
    c.canvas.width = Math.max(1, Math.round(w * k)); c.canvas.height = Math.max(1, Math.round(h * k));
    var ctx = c.canvas.getContext('2d');
    ctx.fillStyle = '#FFFFFF'; ctx.fillRect(0, 0, c.canvas.width, c.canvas.height);
    ctx.strokeStyle = '#0F172A'; ctx.lineWidth = 1.2;
    var X = function (x) { return (x - d.bounds.minX) * k; }; var Y = function (y) { return (d.bounds.maxY - y) * k; };
    ctx.beginPath();
    d.segments.forEach(function (sgm) { ctx.moveTo(X(sgm[0][0]), Y(sgm[0][1])); ctx.lineTo(X(sgm[1][0]), Y(sgm[1][1])); });
    ctx.stroke();
    ctx.fillStyle = '#1D4ED8';
    d.texts.forEach(function (t) { ctx.font = Math.max(10, Math.round((t.h || 0.25) * k)) + 'px sans-serif'; ctx.fillText(t.text, X(t.x), Y(t.y)); });
    if (d.unit_m && ST.origin === 'CUSTOM_BUILDING') { ST.w.m_per_unit = Math.round((d.unit_m / k) * 1e6) / 1e6; toast(tr('studio.dxf_units', { m: ST.w.m_per_unit.toFixed(4) }), 'info'); }
    return canvasBlob(c.canvas).then(function (b) { return uploadUnderlay(b, b.type, c.canvas.width, c.canvas.height, 'drawing.dxf'); });
  }

  // ---------------------------------------------------------------- validate, draft, publish, revert, delete, export

  function check2() {
    refreshDistances();
    return BW.adminApi('/api/admin/studio/validate', { method: 'POST', body: { building_id: ST.w.building_id, payload: ST.w }, timeoutMs: 30000 }).then(function (r) {
      ST.checked = true;
      ST.issues = r.errors.map(function (e) { return Object.assign({ level: 'error' }, e); }).concat(r.warnings.map(function (e) { return Object.assign({ level: 'warning' }, e); }));
      ST.issueCodes = {};
      r.errors.forEach(function (e) { e.codes.forEach(function (c) { ST.issueCodes[c] = true; }); });
      renderEditor();
      return r;
    }, fail);
  }

  function saveDraft() {
    refreshDistances();
    return BW.adminApi('/api/admin/studio/draft', { method: 'PUT', body: { building_id: ST.w.building_id, origin: ST.origin, revision: ST.record ? ST.record.revision : 0, payload: ST.w }, timeoutMs: 30000 }).then(function (r) {
      ST.record = r.record; ST.dirty = false;
      toast(tr('studio.saved', { r: r.record.revision }), 'success');
      renderEditor();
      return r;
    }, function (err) { fail(err); throw err; });
  }

  function actions() {
    var bar = el('div', { class: 'form-actions' }, [
      btn(tr('studio.check'), { onclick: check2 }, 'check'),
      btn(tr('studio.save'), { class: 'btn btn--primary', onclick: function () { saveDraft().catch(function () { return null; }); } }, 'save'),
      btn(tr('studio.publish'), { class: 'btn btn--exit', onclick: function () {
        var go = ST.dirty || !ST.record ? saveDraft() : Promise.resolve();
        go.then(function () { return check2(); }).then(function (r) {
          if (!r || !r.ok) { toast(tr('studio.publish_blocked'), 'warning'); return null; }
          return BW.confirmDialog({ title: tr('studio.publish_q'), text: tr('studio.publish_t', { b: ST.w.building_id }), escValue: null,
            buttons: [{ label: tr('common.cancel'), value: null, className: 'btn--secondary', autofocus: true }, { label: tr('studio.publish'), value: 'yes', className: 'btn--primary' }] })
            .then(function (v) {
              if (v !== 'yes') { return null; }
              return BW.adminApi('/api/admin/studio/publish', { method: 'POST', body: { building_id: ST.w.building_id, revision: ST.record.revision }, timeoutMs: 30000 }).then(function (res) {
                ST.record = res.record;
                toast(tr('studio.published', { v: res.graph_version }), 'success');
                BW.forgetGraph(ST.w.building_id);
                if (ST.ctx.onPublished) { ST.ctx.onPublished(); }
                renderEditor();
              });
            });
        }).catch(fail);
      } }, 'upload'),
      btn(tr('studio.export'), { onclick: function () {
        BW.adminApi('/api/admin/studio/export?building_id=' + encodeURIComponent(ST.w.building_id)).then(function (file) {
          var blob = new Blob([JSON.stringify(file, null, 2) + '\n'], { type: 'application/json' });
          var a = el('a', { href: URL.createObjectURL(blob), download: 'campus-graph.' + ST.w.building_id + '.json' });
          document.body.appendChild(a); a.click(); window.setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
        }, fail);
      } }, 'download'),
      ST.record ? btn(ST.origin === 'OVERLAY_FLOOR' ? tr('studio.revert') : tr('studio.delete'), { class: 'btn btn--danger', onclick: function () {
        BW.confirmDialog({ title: ST.origin === 'OVERLAY_FLOOR' ? tr('studio.revert_q') : tr('studio.delete_q'), text: ST.w.building_id, escValue: null,
          buttons: [{ label: tr('common.cancel'), value: null, className: 'btn--secondary', autofocus: true }, { label: tr('admin.confirm'), value: 'yes', className: 'btn--danger' }] })
          .then(function (v) {
            if (v !== 'yes') { return; }
            BW.adminApi('/api/admin/studio/' + encodeURIComponent(ST.w.building_id), { method: 'DELETE' }).then(function () {
              toast(tr('admin.deleted'), 'success');
              BW.forgetGraph(ST.w.building_id);
              ST.w = null; ST.record = null;
              if (ST.ctx.onPublished) { ST.ctx.onPublished(); }
              mount(ST.host, ST.ctx);
            }, fail);
          });
      } }, 'undo') : null
    ]);
    return bar;
  }

  window.MapStudio = { mount: mount };
}());
