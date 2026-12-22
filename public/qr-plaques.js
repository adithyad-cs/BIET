/*
 * QR plaques (docs/05 §7.4, docs/03 §5.7, docs/04 §8.4): one A4 plaque per QR anchor, the SOS-first refuge variant,
 * floor filters, base-URL validation and the installer index. The router computes each emergency strip at print time.
 */
(function (root, factory) {
  'use strict';
  var registry = factory();
  if (typeof module === 'object' && module.exports) { module.exports = registry; } else { root.PlaqueRegistry = registry; }
}(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  // Mounting notes for the QR anchors, docs/03 §5.7 (read from Adm-2Flr.pdf; every position is confirmed on site).
  // The plaque list, titles, floors and counts come from GET /api/graph (nodes with is_qr_anchor); this keeps only
  // what the dataset does not hold. tests/client-logic.test.js checks that both list the same anchors.
  return [
    ['2F_CORR_AD2_W', 'West end wall of Corr-Ad2 (the windowed end wall), facing east down the corridor, beside the Ladies Toilet door'],
    ['2F_CORR_AD4_JN', 'South wall of the corridor at the mouth of Corr-Ad4, between Corr-Ad4 and the Staff A246 door'],
    ['2F_CORR_AD3_JN', 'North wall of the corridor at the mouth of Corr-Ad3, facing the Class Room A247 & A248 doors'],
    ['2F_CORR_AD1_LIFT', 'Corr-Ad1 front wall of Staff A238, west of the lift door, facing the lobby'],
    ['2F_CORR_AD1_STAIR', 'Corr-Ad1, on the stair-core wall east of the Central Staircase opening'],
    ['2F_CORR_AD1_PASS', 'Corr-Ad1 courtyard wall, west of the foot of the passage steps'],
    ['2F_CORR_HOD_E', 'Corridor north wall, west of the passage into the east H.O.D suite'],
    ['2F_CORR_AD4_A241', 'Corr-Ad4 east wall (Staff A246 side), opposite the Class Room A241 D4 door'],
    ['2F_CORR_AD5_E', 'Corr-Ad5 east end wall between its two W2 windows, facing west'],
    ['2F_PASSAGE_SW_N', 'North wall of the passage lobby, facing south between the Store A242 and Class Room A243 doors'],
    ['2F_PASSAGE_N_N', 'West wall of Passage Corr-EXT., beside the Aryabhata Seminar Hall door'],
    ['2F_CORR_E_WC', 'East wall of the east-wing Staff room, facing the G.TOILET door'],
    ['2F_CORR_E_END', 'East corridor end, on the wall beside the Drawing Hall D4 door'],
    ['2F_CORR_EXT2_STAIR', 'Corr-EXT.2, on the toilet screen wall facing the North Staircase opening'],
    ['2F_LIFT', 'Beside the 2F lift call button (centre 1.20 m)'],
    ['2F_STAIRS_C', 'Central Staircase 2F landing, wall beside the top riser'],
    ['2F_STAIRS_A2D', 'Staircase A2d 2F landing, wall beside the top riser of the UP flight'],
    ['2F_STAIRS_E', 'East Staircase 2F landing, wall beside the top riser'],
    ['2F_STAIRS_N', 'North Staircase 2F landing, wall beside the top riser'],
    ['2F_STAIRS_LIB', 'Library Staircase 2F landing inside the Central Library Books Section, wall beside the top riser'],
    ['2F_WAIT_POINT', 'Corr-Ad1 courtyard wall inside the marked Wait Point zone. SOS-first plaque variant'],
    ['1F_STAIRS_LIB', 'Library Staircase 1F landing, wall beside the riser (1F CAD pending)'],
    ['1F_STAIRS_N', 'North Staircase 1F landing, wall beside the riser (1F CAD pending)'],
    ['1F_STAIRS_C', 'Central Staircase 1F landing, wall beside the riser (1F CAD pending)'],
    ['1F_STAIRS_A2D', 'Staircase A2d 1F landing, wall beside the riser (1F CAD pending)'],
    ['1F_STAIRS_E', 'East Staircase 1F landing, wall beside the riser (1F CAD pending)'],
    ['1F_LIFT', 'Beside the 1F lift call button, centre 1.20 m (1F CAD pending)'],
    ['G_EXIT_STAIRS_LIB', 'Inside the ground discharge door of the Library Staircase (ground CAD pending)'],
    ['G_EXIT_STAIRS_N', 'Inside the ground discharge door of the North Staircase (ground CAD pending)'],
    ['G_EXIT_STAIRS_C', 'Inside the ground discharge of the Central Staircase, beside the lift lobby (ground CAD pending)'],
    ['G_EXIT_STAIRS_A2D', 'Inside the ground discharge door of Staircase A2d (ground CAD pending)'],
    ['G_EXIT_STAIRS_E', 'Inside the ground discharge door of the East Staircase (ground CAD pending)'],
    ['G_ENTRANCE', 'Ground lift lobby, wall facing the lift doors (ground CAD pending)']
  ].map(function (r, i) { return { n: i + 1, code: r[0], position: r[1] }; });
}));

(function () {
  'use strict';
  if (typeof window === 'undefined' || typeof document === 'undefined') { return; }
  var BW = window.BW;
  var R = window.WayfindingRouter;
  var REG = window.PlaqueRegistry;
  if (!BW || !R || !REG) { return; }

  var T = BW.PLAQUE_TEXT;
  // Mini plan: a 182 × 51 mm window at 1:385, 2.6 mm per metre (docs/05 §7.4.2).
  var PLAN_W_MM = 182;
  var PLAN_H_MM = 51;
  var MM_PER_M = 2.6;
  var S = { payload: null, graph: null, config: null, base: null, floors: {}, frames: [], qrTimer: 0, libReady: false };

  function $(id) { return document.getElementById(id); }
  function tr(key, vars) { return BW.tr(key, vars); }
  function fill(s, vars) { return BW.fill(s, vars); }
  function nodeOf(code) { var p = S.payload; for (var i = 0; i < p.nodes.length; i++) { if (p.nodes[i].code === code) { return p.nodes[i]; } } return null; }
  function floorOf(code) { return S.payload.floors.filter(function (f) { return f.floor_code === code; })[0] || null; }
  function el(tag, attrs, kids) { return BW.el(tag, attrs, kids); }

  // ---------------------------------------------------------------- emergency strip (router, standard profile, no hazards)

  function emergencyLines(code) {
    var res;
    try { res = R.evacuate(S.graph, { from: code, profile: 'standard' }, R.mergeState({}, {})); } catch (err) { res = null; }
    var lines = [];
    if (res && res.status === 'SAFE_ROUTE') {
      var exit = nodeOf(res.exit.code);
      var r = res.route;
      if (r.nodes.length === 1) {
        lines.push({ en: fill(T.exit_here_en, { exit: exit.name }), kn: fill(T.exit_here_kn, { exit: exit.name_kn }), icon: 'exit-run' });
      } else {
        var fc = r.floor_changes && r.floor_changes[0];
        var d = Math.round(r.distance_m);
        lines.push(fc
          ? { en: fill(T.nearest_en, { exit: exit.name, via: fc.connector, d: d }), kn: fill(T.nearest_kn, { exit: exit.name_kn, via: fc.connector_kn || fc.connector, d: d }), icon: 'exit-run' }
          : { en: fill(T.nearest_direct_en, { exit: exit.name, d: d }), kn: fill(T.nearest_direct_kn, { exit: exit.name_kn, d: d }), icon: 'exit-run' });
      }
    }
    var n = nodeOf(code);
    var refuge = S.payload.nodes.filter(function (x) { return x.floor === n.floor && x.is_refuge; })[0];
    if (refuge) { lines.push({ en: fill(T.refuge_line_en, { refuge: refugeLabel(refuge, 'en') }), kn: fill(T.refuge_line_kn, { refuge: refugeLabel(refuge, 'kn') }), icon: 'refuge-shield' }); }
    lines.push(callsLine());
    return lines;
  }

  // "Designated Wait Point": the refuge's own plan label, else its name up to the first dash.
  function refugeLabel(n, lang) {
    var plan = floorOf(n.floor).plan;
    var sp = (plan.spaces || []).filter(function (x) { return x.node === n.code; })[0];
    if (sp && (lang === 'kn' ? sp.label_kn : sp.label)) { return lang === 'kn' ? sp.label_kn : sp.label; }
    return String(lang === 'kn' ? n.name_kn : n.name).split(/\s[–—-]\s/)[0];
  }

  function callsLine() {
    var sec = S.config && S.config.campus_security_phone;
    var extra = sec ? fill(T.security_en, { phone: sec }) : '';
    return { en: T.calls_en + extra, kn: T.calls_kn + extra, icon: 'phone' };
  }

  // ---------------------------------------------------------------- plaque builders

  function band(n, variant) {
    var f = floorOf(n.floor);
    var org = variant === 'refuge'
      ? el('div', { class: 'plaque__org' }, [
        el('p', { class: 'plaque__org-name', text: fill(T.refuge_header_en, { label: refugeLabel(n, 'en').toUpperCase() }) }),
        el('p', { class: 'plaque__org-sub', text: T.header_en })
      ])
      : el('div', { class: 'plaque__org' }, [
        el('p', { class: 'plaque__org-name', text: T.header_en }),
        el('p', { class: 'plaque__org-sub', text: T.header_sub_en })
      ]);
    return el('header', { class: 'plaque__band' }, [org, el('span', { class: 'plaque__badge', 'aria-label': f.name, text: f.short_label })]);
  }

  function qrHolder(code, sizeMm) {
    return el('div', { class: 'plaque__qr', 'data-qr': code, 'data-size': sizeMm });
  }

  function strip(code) {
    return el('div', { class: 'plaque__emergency' }, [el('p', { class: 'plaque__emergency-title', text: T.emergency_en })].concat(emergencyLines(code).map(function (l) {
      return el('div', { class: 'plaque__line' }, [BW.icon(l.icon), el('div', null, [el('p', { text: l.en }), el('p', { class: 'plaque__line-kn', lang: 'kn', text: l.kn })])]);
    })));
  }

  function footer(code) {
    var p = el('p', { class: 'plaque__foot', 'data-foot': code });
    fillFooter(p, code);
    return p;
  }

  // The install note sits in its own span so it never breaks across lines (docs/05 §7.4).
  function fillFooter(p, code) {
    var n = nodeOf(code);
    var h = n.type === 'LIFT' ? '1.20' : '1.30';
    var install = fill(T.install_en, { h: h });
    var lead = footText(code, h).slice(0, -install.length);
    BW.clear(p);
    p.appendChild(document.createTextNode(lead));
    p.appendChild(el('span', { class: 'plaque__install', text: install }));
  }

  function footText(code, h) {
    return code + ' · ' + (S.base ? S.base.host : location.host) + ' · ' + fill(T.install_en, { h: h });
  }

  // "YOU ARE HERE" goes beside the dot where it touches no door swing, fixture or room number: right, above, left,
  // then below; it stays above the dot when every side is taken.
  function yahLabelSpot(n, r, fs) {
    var plan = S.payload.floors.filter(function (f) { return f.floor_code === n.floor; })[0].plan;
    var text = T.yah_en;
    var tw = text.length * (fs * 0.62 + 1.5);
    var gap = 6;
    var obstacles = BW.planFixtures(plan).boxes.map(function (b) { return [b.x, b.y, b.w, b.h]; });
    (plan.spaces || []).forEach(function (s) {
      var r = s.label_rect || s.rect;
      if (!s.room_no || r[2] < 40) { return; }
      var w = s.room_no.length * fs * 0.62;
      var c = s.label_at || [r[0] + r[2] / 2, r[1] + r[3] / 2];
      obstacles.push([c[0] - w / 2, c[1] - fs / 2, w, fs]);
    });
    var xs = plan.outline.map(function (p) { return p[0]; }); var ys = plan.outline.map(function (p) { return p[1]; });
    var inside = function (b) { return b[0] >= Math.min.apply(null, xs) && b[1] >= Math.min.apply(null, ys) && b[0] + b[2] <= Math.max.apply(null, xs) && b[1] + b[3] <= Math.max.apply(null, ys); };
    var hit = function (a, b) { return a[0] < b[0] + b[2] && b[0] < a[0] + a[2] && a[1] < b[1] + b[3] && b[1] < a[1] + a[3]; };
    var cands = [
      { x: n.x + r + gap, y: n.y + fs * 0.35, anchor: 'start', box: [n.x + r + gap, n.y - fs / 2, tw, fs] },
      { x: n.x, y: n.y - r - gap, anchor: 'middle', box: [n.x - tw / 2, n.y - r - gap - fs, tw, fs] },
      { x: n.x - r - gap, y: n.y + fs * 0.35, anchor: 'end', box: [n.x - r - gap - tw, n.y - fs / 2, tw, fs] },
      { x: n.x, y: n.y + r + gap + fs * 0.8, anchor: 'middle', box: [n.x - tw / 2, n.y + r + gap, tw, fs] }
    ];
    for (var i = 0; i < cands.length; i++) {
      var c = cands[i];
      if (inside(c.box) && !obstacles.some(function (o) { return hit(o, c.box); })) { return c; }
    }
    return cands[1];
  }

  // The window of the floor around the anchor, kept inside the outline (docs/05 §7.4.2).
  function planWindow(n, mmPerUnit) {
    var outline = floorOf(n.floor).plan.outline;
    var xs = outline.map(function (p) { return p[0]; }); var ys = outline.map(function (p) { return p[1]; });
    var w = PLAN_W_MM / mmPerUnit; var h = PLAN_H_MM / mmPerUnit; var m = 12;
    var x0 = Math.min.apply(null, xs) - m; var x1 = Math.max.apply(null, xs) + m;
    var y0 = Math.min.apply(null, ys) - m; var y1 = Math.max.apply(null, ys) + m;
    var x = x1 - x0 <= w ? (x0 + x1 - w) / 2 : Math.max(x0, Math.min(x1 - w, n.x - w / 2));
    var y = y1 - y0 <= h ? (y0 + y1 - h) / 2 : Math.max(y0, Math.min(y1 - h, n.y - h / 2));
    return [x, y, w, h].map(function (v) { return Math.round(v * 100) / 100; }).join(' ');
  }

  function miniPlan(n) {
    var mpu = S.payload.building.m_per_unit || 0.06;
    var mmPerUnit = MM_PER_M * mpu;
    var svg = BW.buildFloorSVG(S.payload, n.floor, { detail: 'print', suffix: 'p' + n.code, lang: 'en' });
    svg.setAttribute('viewBox', planWindow(n, mmPerUnit));
    svg.setAttribute('aria-hidden', 'true');
    var unitsPerPt = 0.3528 / mmPerUnit;
    BW.drawStaticLabels(svg, S.payload, n.floor, { size: 7 * unitsPerPt, halo: 3, lang: 'en' });
    // Exit chips keep the same paper size at any plan scale (about 8 mm wide).
    BW.drawSafetyMarkers(svg, S.payload, n.floor, { scale: 0.2072 / mmPerUnit, skip: n.code });
    var r = (5 / 2) / mmPerUnit;
    var g = BW.svg('g', { 'data-kind': 'you-are-here' });
    g.appendChild(BW.svg('circle', { cx: n.x, cy: n.y, r: r + 2.5, fill: '#FFFFFF' }));
    g.appendChild(BW.svg('circle', { cx: n.x, cy: n.y, r: r, fill: '#1D4ED8', stroke: '#FFFFFF', 'stroke-width': 3 }));
    var spot = yahLabelSpot(n, r, 7 * unitsPerPt);
    g.appendChild(BW.svg('text', {
      x: spot.x, y: spot.y, 'text-anchor': spot.anchor, 'font-size': 7 * unitsPerPt, 'font-weight': 700, fill: '#0F172A', 'letter-spacing': 1.5,
      'font-family': 'Public Sans, system-ui, sans-serif', 'paint-order': 'stroke', stroke: '#FFFFFF', 'stroke-width': 4, 'stroke-linejoin': 'round'
    }, T.yah_en));
    svg.__layers.markers.appendChild(g);
    var north = BW.svg('svg', { viewBox: '0 0 24 24', 'aria-hidden': 'true' }, [
      BW.svg('path', { d: 'M12 3 L18 20 L12 16 L6 20 Z', fill: '#0F172A' })
    ]);
    var bar = el('span', { class: 'plaque__scale-bar' });
    bar.style.width = (5 * MM_PER_M).toFixed(2) + 'mm';
    return el('div', { class: 'plaque__plan' }, [
      svg,
      el('div', { class: 'plaque__legend' }, [
        el('span', { class: 'plaque__legend-yah' }, [el('span'), el('span', { text: T.yah_en })]),
        el('span', { class: 'plaque__legend-tools' }, [
          el('span', { class: 'plaque__north' }, [north, el('span', { text: 'N' })]),
          el('span', { class: 'plaque__scale' }, [el('span', { text: '0' }), bar, el('span', { text: '5 m' })])
        ])
      ])
    ]);
  }

  function standardPlaque(n) {
    var long = String(n.name).length > 27;
    return el('section', { class: 'plaque', 'data-code': n.code, 'data-floor': n.floor, 'aria-label': n.code }, [
      band(n, 'standard'),
      el('div', { class: 'plaque__body' }, [
        el('p', { class: 'plaque__yah', text: T.yah_en }),
        el('h2', { class: 'plaque__title', 'data-long': long ? 'true' : null, text: n.name }),
        el('p', { class: 'plaque__title-kn', lang: 'kn', text: n.name_kn }),
        qrHolder(n.code, 80),
        el('p', { class: 'plaque__url', 'data-url': n.code }),
        el('div', { class: 'plaque__scan' }, [
          el('p', { class: 'plaque__scan-en', text: T.scan_en }),
          el('p', { class: 'plaque__scan-kn', lang: 'kn', text: T.scan_kn })
        ]),
        miniPlan(n),
        strip(n.code)
      ]),
      footer(n.code)
    ]);
  }

  function refugePlaque(n) {
    var steps = T.refuge_steps_en.map(function (s, i) {
      var en = s;
      var cut = en.indexOf('Send SOS');
      var enNode = cut >= 0
        ? el('span', null, [document.createTextNode(en.slice(0, cut)), el('strong', { text: 'Send SOS' }), document.createTextNode(en.slice(cut + 8))])
        : el('span', { text: en });
      return el('li', null, [enNode, el('span', { class: 'kn', lang: 'kn', text: T.refuge_steps_kn[i] })]);
    });
    var title = el('h2', { class: 'plaque__refuge-title' });
    var parts = T.refuge_title_en.split('stay here');
    title.appendChild(document.createTextNode(parts[0]));
    title.appendChild(el('strong', { text: 'stay here' }));
    title.appendChild(document.createTextNode(parts[1] || ''));
    return el('section', { class: 'plaque', 'data-variant': 'refuge', 'data-code': n.code, 'data-floor': n.floor, 'aria-label': n.code }, [
      band(n, 'refuge'),
      el('div', { class: 'plaque__body' }, [
        title,
        el('p', { class: 'plaque__refuge-title-kn', lang: 'kn', text: T.refuge_title_kn }),
        el('p', { class: 'plaque__refuge-sub', text: T.refuge_sub_en }),
        el('p', { class: 'plaque__refuge-sub-kn', lang: 'kn', text: T.refuge_sub_kn }),
        qrHolder(n.code, 90),
        el('p', { class: 'plaque__url', 'data-url': n.code }),
        el('div', { class: 'plaque__protocol' }, el('ol', null, steps)),
        el('div', { class: 'plaque__emergency' }, [el('p', { class: 'plaque__emergency-title', text: T.emergency_en }), (function () {
          var l = callsLine();
          return el('div', { class: 'plaque__line' }, [BW.icon('phone'), el('div', null, [el('p', { text: l.en }), el('p', { class: 'plaque__line-kn', lang: 'kn', text: l.kn })])]);
        }())])
      ]),
      footer(n.code)
    ]);
  }

  // Every QR anchor in the graph, in the installer order of docs/03 §5.7; an anchor without a note goes last.
  function anchors() {
    var order = {};
    REG.forEach(function (r) { order[r.code] = r; });
    var list = S.payload.nodes.filter(function (x) { return x.is_qr_anchor; });
    list.sort(function (a, b) {
      var ra = order[a.code] ? order[a.code].n : 1e6; var rb = order[b.code] ? order[b.code].n : 1e6;
      return ra - rb || (a.code < b.code ? -1 : a.code > b.code ? 1 : 0);
    });
    return list.map(function (x, i) { return { n: i + 1, code: x.code, title: x.name, position: order[x.code] ? order[x.code].position : T.position_unknown_en }; });
  }

  function indexPage() {
    var rows = anchors();
    var cols = T.index_cols_en;
    var date = new Date();
    var dateText = date.getFullYear() + '-' + String(date.getMonth() + 1).padStart(2, '0') + '-' + String(date.getDate()).padStart(2, '0');
    var bname = S.payload.building.short_name || S.payload.building.name;
    return el('section', { class: 'pq-index', 'aria-label': fill(T.index_title_en, { building: bname }) }, [
      el('h2', { text: fill(T.index_title_en, { building: bname }) }),
      el('p', { class: 'pq-index__meta', id: 'pq-index-meta', text: fill(T.index_printed_en, { date: dateText, base: S.base ? S.base.origin : location.origin }) }),
      el('table', null, [
        el('thead', null, el('tr', null, cols.map(function (c) { return el('th', { scope: 'col', text: c }); }))),
        el('tbody', null, rows.map(function (r) {
          var n = nodeOf(r.code);
          return el('tr', { 'data-floor': n.floor }, [
            el('td', null, el('span', { class: 'pq-index__box', 'aria-hidden': 'true' })),
            el('td', { text: String(r.n) }),
            el('td', null, el('code', { text: r.code })),
            el('td', { text: r.title }),
            el('td', { text: floorOf(n.floor).short_label }),
            el('td', { text: r.position }),
            el('td', { text: n.type === 'LIFT' ? '1.20 m' : '1.30 m' }),
            el('td', null, el('span', { class: 'pq-index__blank' }))
          ]);
        }))
      ])
    ]);
  }

  function frame(content, label, floor) {
    return el('figure', { class: 'pq-frame', 'data-floor': floor || '' }, [
      el('div', { class: 'pq-frame__page' }, content),
      el('figcaption', { class: 'pq-frame__label', text: label })
    ]);
  }

  function renderAll() {
    var grid = $('pq-grid');
    BW.clear(grid);
    S.frames = [];
    var idx = frame(indexPage(), tr('plaques.index'), 'index');
    idx.setAttribute('data-index', 'true');
    grid.appendChild(idx);
    anchors().forEach(function (r) {
      var n = nodeOf(r.code);
      var plaque = n.is_refuge ? refugePlaque(n) : standardPlaque(n);
      var f = frame(plaque, r.code, n.floor);
      grid.appendChild(f);
      S.frames.push(f);
    });
    applyFilters();
    updateUrls();
    scheduleQr();
  }

  // ---------------------------------------------------------------- QR codes (qrcode@1.4.4, docs/02 §4.1)

  function scheduleQr() {
    window.clearTimeout(S.qrTimer);
    S.qrTimer = window.setTimeout(renderQr, 250);
  }

  function renderQr() {
    if (!S.libReady || !window.QRCode) { return; }
    var holders = document.querySelectorAll('[data-qr]');
    Array.prototype.forEach.call(holders, function (h) {
      var code = h.getAttribute('data-qr');
      var size = Number(h.getAttribute('data-size'));
      var payload = BW.plaqueUrl(S.base.origin, code);
      var modules;
      try { modules = window.QRCode.create(payload, { errorCorrectionLevel: 'H' }).modules.size; } catch (err) { modules = 45; }
      var total = size * (modules + 8) / modules;
      window.QRCode.toString(payload, { type: 'svg', errorCorrectionLevel: 'H', margin: 4, color: { dark: '#0F172AFF', light: '#FFFFFFFF' } }).then(function (markup) {
        var frag = document.createRange().createContextualFragment(markup);
        var svg = frag.querySelector('svg');
        if (!svg) { return; }
        svg.setAttribute('width', total.toFixed(2) + 'mm');
        svg.setAttribute('height', total.toFixed(2) + 'mm');
        svg.setAttribute('role', 'img');
        svg.setAttribute('aria-label', 'QR ' + code);
        svg.setAttribute('data-payload', payload);
        BW.clear(h);
        h.appendChild(svg);
      }, function () { return null; });
    });
  }

  function updateUrls() {
    document.querySelectorAll('[data-url]').forEach(function (p) {
      p.textContent = BW.plaqueUrl(S.base.origin, p.getAttribute('data-url')).replace(/^https?:\/\//, '');
    });
    document.querySelectorAll('[data-foot]').forEach(function (p) {
      fillFooter(p, p.getAttribute('data-foot'));
    });
    var meta = $('pq-index-meta');
    if (meta) { meta.textContent = meta.textContent.replace(/Base URL .*$/, 'Base URL ' + S.base.origin); }
  }

  // ---------------------------------------------------------------- toolbar

  function renderFloorBoxes() {
    var host = $('pq-floor-boxes');
    BW.clear(host);
    S.payload.floors.slice().sort(function (a, b) { return a.level_index - b.level_index; }).forEach(function (f) {
      host.appendChild(el('label', { class: 'pq-check' }, [
        el('input', { type: 'checkbox', value: f.floor_code, checked: S.floors[f.floor_code] !== false, 'data-floor-box': '' }),
        el('span', { text: BW.floorLabel(f, BW.lang) })
      ]));
    });
  }

  function applyFilters() {
    var count = 0;
    S.frames.forEach(function (f) {
      var on = S.floors[f.getAttribute('data-floor')] !== false;
      f.hidden = !on;
      if (on) { count += 1; }
    });
    var idx = document.querySelector('[data-index]');
    var indexOn = $('pq-index').checked && count > 0;
    if (idx) {
      idx.hidden = !indexOn;
      idx.querySelectorAll('tbody tr').forEach(function (tr2) { tr2.hidden = S.floors[tr2.getAttribute('data-floor')] === false; });
    }
    $('pq-count').textContent = tr('plaques.count', { n: count });
    $('pq-print').disabled = count === 0 || !S.base || !S.libReady;
  }

  function setBase(text) {
    var r = BW.parseBaseUrl(text);
    var err = $('pq-base-error');
    if (!r.ok) {
      err.textContent = tr('plaques.base_error');
      err.hidden = false;
      $('pq-base').setAttribute('aria-invalid', 'true');
      return false;
    }
    err.hidden = true;
    $('pq-base').removeAttribute('aria-invalid');
    var changed = !S.base || S.base.origin !== r.origin;
    S.base = r;
    var warn = $('pq-local');
    warn.hidden = !r.local;
    if (r.local) { $('pq-local-text').textContent = tr('plaques.local_warning', { host: r.host }); }
    if (changed && S.payload) { updateUrls(); scheduleQr(); }
    applyFilters();
    return true;
  }

  function print() {
    if (!S.base) { return; }
    if (S.base.local) {
      BW.confirmDialog({
        title: tr('plaques.confirm_title', { host: S.base.host }), text: tr('plaques.confirm_text', { host: S.base.host }), escValue: null,
        returnFocus: $('pq-print'),
        buttons: [{ label: tr('common.cancel'), value: null, className: 'btn--secondary', autofocus: true }, { label: tr('plaques.confirm_yes'), value: 'yes', className: 'btn--danger' }]
      }).then(function (v) { if (v === 'yes') { window.print(); } });
      return;
    }
    window.print();
  }

  function bind() {
    $('pq-floor-boxes').addEventListener('change', function (ev) {
      if (!ev.target.matches('[data-floor-box]')) { return; }
      S.floors[ev.target.value] = ev.target.checked;
      applyFilters();
    });
    $('pq-all').addEventListener('click', function () { Object.keys(S.floors).forEach(function (k) { S.floors[k] = true; }); renderFloorBoxes(); applyFilters(); });
    $('pq-none').addEventListener('click', function () { Object.keys(S.floors).forEach(function (k) { S.floors[k] = false; }); renderFloorBoxes(); applyFilters(); });
    $('pq-index').addEventListener('change', applyFilters);
    var base = $('pq-base');
    var t = 0;
    base.addEventListener('input', function () { window.clearTimeout(t); t = window.setTimeout(function () { setBase(base.value); }, 300); });
    base.addEventListener('change', function () { setBase(base.value); });
    $('pq-print').addEventListener('click', print);
    document.addEventListener('bw:lang', function () {
      if (!S.payload) { return; }
      renderFloorBoxes();
      applyFilters();
      setBase(base.value);
      var idx = document.querySelector('[data-index] .pq-frame__label');
      if (idx) { idx.textContent = tr('plaques.index'); }
    });
  }

  BW.ready(function () {
    bind();
    $('pq-base').value = location.origin;
    setBase(location.origin);
    BW.loadConfig().then(function (cfg) { S.config = cfg; if (S.payload) { renderAll(); } });
    BW.loadGraph(null).then(function (payload) {
      S.payload = payload;
      S.graph = R.createGraph(payload);
      payload.floors.forEach(function (f) { if (S.floors[f.floor_code] === undefined) { S.floors[f.floor_code] = true; } });
      renderFloorBoxes();
      renderAll();
      $('pq-status').hidden = true;
      return BW.loadScript(BW.LIBS.qrcode.url, BW.LIBS.qrcode.integrity).then(function () {
        S.libReady = true;
        applyFilters();
        renderQr();
      }, function () {
        $('pq-status').hidden = false;
        $('pq-status').removeAttribute('data-i18n');
        $('pq-status').textContent = tr('plaques.lib_error');
        $('pq-status').className = 'pq-status field__error';
      });
    }, function () {
      $('pq-status').removeAttribute('data-i18n');
      $('pq-status').textContent = tr('common.network_error');
      $('pq-status').className = 'pq-status field__error';
    });
  });
}());
