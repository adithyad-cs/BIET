/* Landing page: quick start, live preview card, hero video, 2.5D floor stack, floor inspector and footer status
   (docs/05 §7.1–§7.2). */
(function () {
  'use strict';

  var BW = window.BW;
  if (!BW) { return; }
  var R = window.WayfindingRouter || null;

  // Plan-oblique projection of the floor stack, scaled 0.62 for the 1029 × 886 Adm-2Flr frame (docs/05 §7.1.1).
  var SCALE = 0.62;
  var M = [0.9781 * SCALE, -0.1081 * SCALE, 0.2079 * SCALE, 0.5086 * SCALE];
  var TX = 240;
  var STACK = { vb: [-40, -20, 1060, 760], tyLowest: 440, pitch: 170, slab: 12 };
  var PREVIEW = { vb: [-40, -20, 1060, 560], tyLowest: 238, pitch: 96, slab: 10 };
  var START_CODE = 'G_ENTRANCE';
  var DESTS = [['2F_CLASSROOM_A245', 'dest.a245'], ['2F_HOD_A239', 'dest.hod'], ['2F_ARYABHATA_HALL', 'dest.aryabhata'], ['2F_DRAWING_HALL', 'dest.drawing']];
  var KEY_TYPES = ['LAB', 'CLASSROOM', 'OFFICE', 'HALL', 'LIBRARY', 'REFUGE'];
  var C = BW.COLORS;
  var Z = BW.ZONES;

  var S = {
    graph: null, rgraph: null, graphFailed: false, config: null, health: null, healthFailed: false,
    floors: [], floor: null, start: START_CODE, preview: null, routes: {}
  };

  function $(id) { return document.getElementById(id); }
  function byCode(a, b) { return a.code < b.code ? -1 : a.code > b.code ? 1 : 0; }
  function nodeOf(code) { return S.graph ? S.graph.nodes.filter(function (n) { return n.code === code; })[0] || null : null; }

  function floorIndex(code) {
    for (var i = 0; i < S.floors.length; i++) { if (S.floors[i].floor_code === code) { return i; } }
    return -1;
  }

  function bounds(outline) {
    var xs = outline.map(function (p) { return p[0]; });
    var ys = outline.map(function (p) { return p[1]; });
    return { minX: Math.min.apply(null, xs), maxX: Math.max.apply(null, xs), minY: Math.min.apply(null, ys), maxY: Math.max.apply(null, ys) };
  }

  function project(x, y, ty) { return [M[0] * x + M[2] * y + TX, M[1] * x + M[3] * y + ty]; }

  function points(list) {
    return list.map(function (p) { return (Math.round(p[0] * 100) / 100) + ',' + (Math.round(p[1] * 100) / 100); }).join(' ');
  }

  function hairline(attrs) { return Object.assign({ 'vector-effect': 'non-scaling-stroke' }, attrs); }

  function reduced() { return BW.reducedMotion(); }

  // ---------------------------------------------------------------- routes on the device (shared router, docs/02 §4.1)

  function routeFrom(start, to) {
    var key = start + '>' + to;
    if (S.routes[key] !== undefined) { return S.routes[key]; }
    var out = null;
    if (R && S.rgraph && start !== to) {
      try {
        var res = R.route(S.rgraph, { from: start, to: to, profile: 'standard' }, R.mergeState(null, null));
        out = res && res.route ? res.route : null;
      } catch (err) { out = null; }
    }
    S.routes[key] = out;
    return out;
  }

  function viaOf(route) {
    var fc = route && route.floor_changes && route.floor_changes[0];
    if (!fc) { return ''; }
    return BW.lang === 'kn' ? (fc.connector_kn || fc.connector) : fc.connector;
  }

  // ---------------------------------------------------------------- room search (docs/05 §7.1)

  var SEARCH_TYPES = ['LAB', 'CLASSROOM', 'OFFICE', 'HALL', 'LIBRARY', 'AMENITY', 'REFUGE'];
  var find = { items: [], active: -1, kinds: null };

  function fold(s) { return String(s || '').toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, ''); }

  // Rooms whose name (either language), number or aliases contain every typed word; at most 6.
  function searchRooms(q, kinds) {
    if (!S.graph) { return []; }
    var words = fold(q).trim().split(/\s+/).filter(Boolean);
    var out = S.graph.nodes.filter(function (n) {
      if (SEARCH_TYPES.indexOf(n.type) < 0) { return false; }
      if (kinds) { return kinds.indexOf(n.type) >= 0; }
      if (!words.length) { return false; }
      var hay = [n.name, n.name_kn, n.room_no].concat(n.aliases || []).map(fold).join(' | ');
      return words.every(function (w) { return hay.indexOf(w) >= 0; });
    });
    var q0 = fold(q).trim();
    var score = function (n) { return fold(n.room_no) === q0 ? 0 : fold(n.name).indexOf(q0) === 0 ? 1 : 2; };
    out.sort(function (a, b) { return score(a) - score(b) || (a.room_no || 'zz').localeCompare(b.room_no || 'zz', 'en', { numeric: true }); });
    return out.slice(0, 6);
  }

  function goTo(code) { window.location.href = '/navigator.html?to=' + encodeURIComponent(code); }

  function renderFind(list, typed) {
    var ul = $('find-list'); var empty = $('find-empty'); var input = $('find-input');
    if (!ul || !input) { return; }
    find.items = list; find.active = -1;
    BW.clear(ul);
    list.forEach(function (n, i) {
      var floor = S.floors[floorIndex(n.floor)];
      var li = BW.el('li', { role: 'option', id: 'find-opt-' + i, class: 'find__opt', 'aria-selected': 'false' }, [
        BW.el('span', { class: 'find__name', text: BW.nodeName(n, BW.lang) }),
        BW.el('span', { class: 'find__meta tabular', text: [n.room_no, floor ? BW.floorLabel(floor, BW.lang) : ''].filter(Boolean).join(' · ') }),
        BW.icon('arrow-right', 'icon--sm find__go')
      ]);
      li.addEventListener('click', function () { goTo(n.code); });
      ul.appendChild(li);
    });
    ul.hidden = !list.length;
    empty.hidden = !!list.length || !typed;
    input.setAttribute('aria-expanded', list.length ? 'true' : 'false');
    input.removeAttribute('aria-activedescendant');
  }

  function moveFind(delta) {
    if (!find.items.length) { return; }
    find.active = (find.active + delta + find.items.length) % find.items.length;
    var ul = $('find-list');
    Array.prototype.forEach.call(ul.children, function (li, i) { li.setAttribute('aria-selected', i === find.active ? 'true' : 'false'); });
    $('find-input').setAttribute('aria-activedescendant', 'find-opt-' + find.active);
    ul.children[find.active].scrollIntoView({ block: 'nearest' });
  }

  function closeFind() {
    var ul = $('find-list'); var empty = $('find-empty');
    if (ul) { ul.hidden = true; }
    if (empty) { empty.hidden = true; }
    var input = $('find-input');
    if (input) { input.setAttribute('aria-expanded', 'false'); input.removeAttribute('aria-activedescendant'); }
    setCategory(null);
  }

  function setCategory(kinds) {
    find.kinds = kinds;
    document.querySelectorAll('.cats [data-cat]').forEach(function (b) {
      b.setAttribute('aria-pressed', kinds && b.getAttribute('data-cat') === kinds.join(' ') ? 'true' : 'false');
    });
  }

  function bindFind() {
    var form = $('find'); var input = $('find-input');
    if (!form || !input) { return; }
    input.addEventListener('input', function () { setCategory(null); renderFind(searchRooms(input.value), input.value.trim()); });
    input.addEventListener('keydown', function (ev) {
      if (ev.key === 'ArrowDown') { ev.preventDefault(); moveFind(1); }
      else if (ev.key === 'ArrowUp') { ev.preventDefault(); moveFind(-1); }
      else if (ev.key === 'Escape') { closeFind(); }
    });
    form.addEventListener('submit', function (ev) {
      ev.preventDefault();
      var pick = find.items[find.active >= 0 ? find.active : 0];
      if (pick) { goTo(pick.code); } else { renderFind(searchRooms(input.value), input.value.trim()); }
    });
    form.addEventListener('focusout', function () {
      window.setTimeout(function () { if (!form.contains(document.activeElement)) { closeFind(); } }, 150);
    });
    document.querySelectorAll('.cats [data-cat]').forEach(function (b) {
      b.setAttribute('aria-pressed', 'false');
      b.addEventListener('click', function () {
        var kinds = b.getAttribute('data-cat').split(' ');
        input.value = '';
        setCategory(kinds);
        renderFind(searchRooms('', kinds), '');
        $('find-list').setAttribute('aria-label', b.textContent.trim());
      });
    });
    document.addEventListener('click', function (ev) {
      if (!form.contains(ev.target) && !ev.target.closest('.cats')) { closeFind(); }
    });
  }

  // ---------------------------------------------------------------- hero video (docs/05 §7.2)

  var hero = { video: null, btn: null, sources: [], attached: false, userPaused: false, inView: true, waiting: false };

  function videoSkipped() {
    var conn = navigator.connection || {};
    return reduced() || conn.saveData === true ||
      ['slow-2g', '2g', '3g'].indexOf(conn.effectiveType) >= 0 || hero.sources.length === 0;
  }

  function setupHeroVideo(cfg) {
    hero.video = document.querySelector('.hero-media');
    hero.btn = $('hero-pause');
    if (!hero.video || !hero.btn) { return; }
    hero.sources = (Array.isArray(cfg && cfg.hero_video_sources) ? cfg.hero_video_sources : []).filter(function (s) {
      return s && typeof s.src === 'string' && s.src;
    });
    if (videoSkipped()) { return; }
    hero.userPaused = BW.storeGet('bw.heroVideo', null) === 'paused';
    hero.btn.addEventListener('click', toggleHeroVideo);
    hero.video.addEventListener('playing', function () {
      hero.video.setAttribute('data-playing', 'true');
      updatePauseControl();
    });
    if ('IntersectionObserver' in window) {
      var io = new IntersectionObserver(function (entries) {
        var e = entries[entries.length - 1];
        hero.inView = e.isIntersecting && e.intersectionRatio >= 0.1;
        if (!hero.video) { return; }
        if (hero.inView) { playHeroVideo(); } else if (!hero.video.paused) { hero.video.pause(); }
      }, { threshold: [0, 0.1, 0.5] });
      io.observe(document.querySelector('.hero'));
    }
    document.addEventListener('visibilitychange', function () {
      if (document.visibilityState === 'visible' && hero.waiting) { hero.waiting = false; startHeroVideo(); }
    });
    if (hero.userPaused) { updatePauseControl(); return; }
    startHeroVideo();
  }

  function startHeroVideo() {
    if (document.visibilityState === 'hidden') { hero.waiting = true; return; }
    attachHeroSources();
    playHeroVideo();
  }

  function attachHeroSources() {
    if (hero.attached || !hero.video) { return; }
    hero.attached = true;
    hero.sources.forEach(function (s, i) {
      var source = BW.el('source', { src: s.src, type: s.type || null });
      if (i === hero.sources.length - 1) { source.addEventListener('error', failHeroVideo); }
      hero.video.appendChild(source);
    });
    hero.video.load();
  }

  function playHeroVideo() {
    if (!hero.video || !hero.attached || hero.userPaused || !hero.inView) { return; }
    var p = hero.video.play();
    if (p && typeof p.catch === 'function') { p.catch(function () { updatePauseControl(); }); }
  }

  function failHeroVideo() {
    if (hero.video) { hero.video.remove(); hero.video = null; }
    if (hero.btn) { hero.btn.hidden = true; }
  }

  function toggleHeroVideo() {
    hero.userPaused = !hero.userPaused;
    if (hero.userPaused) {
      BW.storeSet('bw.heroVideo', 'paused');
      if (hero.video) { hero.video.pause(); }
    } else {
      BW.storeDel('bw.heroVideo');
      attachHeroSources();
      playHeroVideo();
    }
    updatePauseControl();
  }

  function updatePauseControl() {
    if (!hero.btn) { return; }
    var playing = !!hero.video && hero.video.getAttribute('data-playing') === 'true';
    hero.btn.hidden = !hero.video || !(playing || hero.userPaused);
    hero.btn.setAttribute('aria-label', BW.tr(hero.userPaused ? 'hero.play' : 'hero.pause'));
    var use = hero.btn.querySelector('use');
    if (use) { use.setAttribute('href', hero.userPaused ? '#i-play' : '#i-pause'); }
  }

  // ---------------------------------------------------------------- 2.5D plates (docs/05 §7.1.1)

  function zoneFill(kind) { return (Z.kinds[kind] || [C.surface])[0]; }

  function hatchDef(id) {
    return BW.svg('pattern', { id: id, width: 6, height: 6, patternUnits: 'userSpaceOnUse', patternTransform: 'rotate(45)' },
      BW.svg('line', { x1: 0, y1: 0, x2: 0, y2: 6, stroke: C.guide, 'stroke-width': 1.2 }));
  }

  // One floor plate: slab side walls (south and west), the plan in zone tints on top, and a floor badge at its west end.
  // `k` converts screen pixels to viewBox units so the badge text stays 12 px at any container width.
  function buildPlate(floor, ty, geo, o) {
    var plan = floor.plan;
    var b = bounds(plan.outline);
    var plate = BW.svg('g', { class: 'plate', 'data-floor': floor.floor_code, 'data-state': o.state || 'below' });

    var nw = project(b.minX, b.minY, ty);
    var sw = project(b.minX, b.maxY, ty);
    var se = project(b.maxX, b.maxY, ty);
    var down = function (p) { return [p[0], p[1] + geo.slab]; };
    plate.appendChild(BW.svg('polygon', hairline({ class: 'plate__shadow', points: points([sw, se, down(se), down(sw)].map(function (p) { return [p[0] + 6, p[1] + 9]; })), fill: C.ink, 'fill-opacity': 0.05 })));
    plate.appendChild(BW.svg('polygon', hairline({ points: points([sw, se, down(se), down(sw)]), fill: Z.slab, stroke: C.wall, 'stroke-width': 1, 'stroke-linejoin': 'round' })));
    plate.appendChild(BW.svg('polygon', hairline({ points: points([nw, sw, down(sw), down(nw)]), fill: zoneFill('STAIR'), stroke: C.wall, 'stroke-width': 1, 'stroke-linejoin': 'round' })));

    var top = BW.svg('g', { class: 'plate__top', transform: 'matrix(' + M.join(' ') + ' ' + TX + ' ' + ty + ')' });
    var outline = points(plan.outline);
    if (plan.schema === 'bw-plan/2') { plateTop2(top, floor, b, o); }
    else {
    top.appendChild(BW.svg('polygon', { points: outline, fill: C.surface }));
    (plan.spaces || []).forEach(function (s) {
      var r = s.rect;
      top.appendChild(BW.svg('rect', { x: r[0], y: r[1], width: r[2], height: r[3], fill: zoneFill(s.kind) }));
      if (s.kind === 'SERVICE') {
        top.appendChild(BW.svg('rect', { x: r[0], y: r[1], width: r[2], height: r[3], fill: 'url(#' + o.hatch + ')' }));
      }
    });
    var corr = plan.corridor && plan.corridor.rect;
    if (corr) { top.appendChild(BW.svg('rect', { x: corr[0], y: corr[1], width: corr[2], height: corr[3], fill: Z.corridor })); }

    (plan.stairs || []).forEach(function (st) {
      var r = st.rect;
      for (var y = r[1] + 14; y <= r[1] + r[3] - 4; y += 10) {
        top.appendChild(BW.svg('line', hairline({ x1: r[0] + 3, y1: y, x2: r[0] + r[2] - 3, y2: y, stroke: C.detail, 'stroke-width': 0.75 })));
      }
    });
    top.appendChild(BW.svg('polygon', hairline({ points: outline, fill: 'none', stroke: C.wall, 'stroke-width': 1.25, 'stroke-linejoin': 'miter' })));
    (plan.spaces || []).forEach(function (s) {
      var r = s.rect;
      top.appendChild(BW.svg('rect', hairline({ x: r[0], y: r[1], width: r[2], height: r[3], fill: 'none', stroke: s.kind === 'REFUGE' ? C.refuge : C.wall, 'stroke-width': s.kind === 'REFUGE' ? 1.5 : 0.75 })));
    });
    (plan.lifts || []).forEach(function (lf) {
      var sh = lf.shaft;
      top.appendChild(BW.svg('rect', hairline({ x: sh[0], y: sh[1], width: sh[2], height: sh[3], fill: Z.liftShaft, stroke: C.ink, 'stroke-width': 1 })));
      top.appendChild(BW.svg('line', hairline({ x1: sh[0], y1: sh[1], x2: sh[0] + sh[2], y2: sh[1] + sh[3], stroke: C.ink, 'stroke-width': 0.75 })));
      top.appendChild(BW.svg('line', hairline({ x1: sh[0] + sh[2], y1: sh[1], x2: sh[0], y2: sh[1] + sh[3], stroke: C.ink, 'stroke-width': 0.75 })));
    });
    (plan.ramps || []).forEach(function (rp) {
      var r = rp.rect;
      top.appendChild(BW.svg('rect', hairline({ x: r[0], y: r[1], width: r[2], height: r[3], fill: C.surface, stroke: C.access, 'stroke-width': 1.5 })));
    });
    (plan.exits || []).forEach(function (e) {
      var half = e.w / 2;
      var line = e.orient === 'h'
        ? { x1: e.x - half, y1: e.y + (e.y >= b.maxY ? 3 : -3), x2: e.x + half, y2: e.y + (e.y >= b.maxY ? 3 : -3) }
        : { x1: e.x + (e.x >= b.maxX ? 3 : -3), y1: e.y - half, x2: e.x + (e.x >= b.maxX ? 3 : -3), y2: e.y + half };
      top.appendChild(BW.svg('line', hairline(Object.assign(line, { stroke: C.exit, 'stroke-width': 3, 'stroke-linecap': 'butt' }))));
    });
    }
    top.appendChild(BW.svg('polygon', hairline({ class: 'plate__edge', points: outline, fill: 'none', stroke: C.route, 'stroke-width': 2, 'stroke-linejoin': 'round' })));
    plate.appendChild(top);
    plate.__top = top;

    // Refuge shields stand upright in screen space.
    S.graph.nodes.filter(function (n) { return n.floor === floor.floor_code && n.is_refuge; }).forEach(function (n) {
      var p = project(n.x, n.y, ty);
      var size = 18 * o.k;
      plate.appendChild(BW.svg('g', { 'data-kind': 'refuge-marker' }, [BW.svg('title', null, BW.tr('map.refuge_title')), BW.svg('use', {
        href: '#i-refuge-shield', x: p[0] - size / 2, y: p[1] - size, width: size, height: size,
        color: C.refuge, fill: 'none', 'stroke-linecap': 'round', 'stroke-linejoin': 'round'
      })]));
    });

    // Floor badge beside the west end of the plate.
    var mid = [(nw[0] + sw[0]) / 2, (nw[1] + sw[1]) / 2 + geo.slab / 2];
    var text = badgeText(floor);
    var fs = 12 * o.k;
    var bh = 24 * o.k;
    var bw = (text.length * 8.2 + 20) * o.k;
    // The full badge only where it fits beside the plate; else the floor code alone (docs/05 §7.1.1).
    if (mid[0] - 14 * o.k - bw < geo.vb[0] + 4) { text = floor.short_label; bw = (text.length * 8.2 + 20) * o.k; }
    var bx = Math.max(geo.vb[0] + 4, mid[0] - 14 * o.k - bw);
    var badge = BW.svg('g', { class: 'plate__badge', 'data-floor': floor.floor_code });
    badge.appendChild(BW.svg('rect', { x: bx, y: mid[1] - bh / 2, width: bw, height: bh, rx: bh / 2, stroke: C.guide, 'stroke-width': 1, 'vector-effect': 'non-scaling-stroke' }));
    badge.appendChild(BW.svg('text', { x: bx + bw / 2, y: mid[1] + fs * 0.36, 'text-anchor': 'middle', 'font-size': fs, 'font-weight': 700, 'font-family': 'Public Sans, system-ui, sans-serif' }, text));
    plate.appendChild(badge);
    return plate;
  }

  // "2F · Adm-2Flr" from the CAD source, "1F · CAD pending" on a placeholder level.
  function badgeText(floor) {
    var plan = floor.plan;
    if (plan.is_placeholder) { return floor.short_label + ' · ' + BW.tr('map.cad_pending'); }
    if (plan.source) { return floor.short_label + ' · ' + String(plan.source).replace(/\.pdf$/i, ''); }
    return floor.short_label;
  }

  // Plate content for CAD plans (bw-plan/2, docs/05 §7.1.1).
  function plateTop2(top, floor, b, o) {
    var plan = floor.plan;
    var outline = points(plan.outline);
    if (plan.is_placeholder) {
      top.appendChild(BW.svg('polygon', hairline({ points: outline, fill: C.surface, 'fill-opacity': 0.55, stroke: C.detail, 'stroke-width': 1, 'stroke-dasharray': '6 5' })));
      (plan.cores || []).forEach(function (c) {
        var r = c.rect; var lift = c.id === 'LIFT';
        top.appendChild(BW.svg('rect', hairline({ x: r[0], y: r[1], width: r[2], height: r[3], fill: lift ? Z.liftShaft : zoneFill('STAIR'), stroke: C.ink, 'stroke-width': 1 })));
        if (lift) {
          top.appendChild(BW.svg('path', hairline({ d: 'M' + r[0] + ' ' + r[1] + 'L' + (r[0] + r[2]) + ' ' + (r[1] + r[3]) + 'M' + (r[0] + r[2]) + ' ' + r[1] + 'L' + r[0] + ' ' + (r[1] + r[3]), stroke: C.ink, 'stroke-width': 0.75 })));
        }
      });
      (plan.exits || []).forEach(function (e) {
        top.appendChild(BW.svg('line', hairline({ x1: e.x - 12, y1: e.y, x2: e.x + 12, y2: e.y, stroke: C.exit, 'stroke-width': 3, 'stroke-linecap': 'butt', 'data-exit': e.node })));
      });
      return;
    }
    top.appendChild(BW.svg('polygon', { points: outline, fill: Z.corridor }));
    (plan.spaces || []).forEach(function (s) {
      var pts = points(BW.spacePts(s));
      top.appendChild(BW.svg('polygon', { points: pts, fill: zoneFill(s.kind) }));
      if (s.kind === 'SERVICE') { top.appendChild(BW.svg('polygon', { points: pts, fill: 'url(#' + o.hatch + ')' })); }
      if (s.kind === 'REFUGE') { top.appendChild(BW.svg('polygon', hairline({ points: pts, fill: 'none', stroke: C.refuge, 'stroke-width': 1.5 }))); }
    });
    (plan.stairs || []).forEach(function (st) {
      var r = st.rect;
      top.appendChild(BW.svg('rect', { x: r[0], y: r[1], width: r[2], height: r[3], fill: zoneFill('STAIR') }));
      if (st.landing_d) { top.appendChild(BW.svg('path', { d: st.landing_d + 'Z', fill: zoneFill('STAIR') })); }
      var d = (st.treads || []).map(function (l) { return 'M' + l[0] + ' ' + l[1] + 'L' + l[2] + ' ' + l[3]; }).join('');
      if (d) { top.appendChild(BW.svg('path', hairline({ d: d, fill: 'none', stroke: C.detail, 'stroke-width': 0.5 }))); }
    });
    if (plan.walls_d) { top.appendChild(BW.svg('path', { d: plan.walls_d, fill: C.wall, 'fill-rule': 'evenodd' })); }
    (plan.lifts || []).forEach(function (lf) {
      var sh = lf.shaft;
      top.appendChild(BW.svg('rect', hairline({ x: sh[0], y: sh[1], width: sh[2], height: sh[3], fill: Z.liftShaft, stroke: C.ink, 'stroke-width': 1 })));
      top.appendChild(BW.svg('path', hairline({ d: 'M' + sh[0] + ' ' + sh[1] + 'L' + (sh[0] + sh[2]) + ' ' + (sh[1] + sh[3]) + 'M' + (sh[0] + sh[2]) + ' ' + sh[1] + 'L' + sh[0] + ' ' + (sh[1] + sh[3]), stroke: C.ink, 'stroke-width': 0.75 })));
    });
  }

  function stackSvg(geo, cls, hatch) {
    var svg = BW.svg('svg', { viewBox: geo.vb.join(' '), focusable: 'false', class: cls });
    var defs = BW.svg('defs');
    defs.appendChild(hatchDef(hatch));
    svg.appendChild(defs);
    return svg;
  }

  function unitsPerPx(host, geo) {
    var w = host && host.clientWidth;
    return w ? geo.vb[2] / w : 2;
  }

  // ---------------------------------------------------------------- explorer stack

  var fineHover = window.matchMedia ? window.matchMedia('(hover: hover) and (pointer: fine)') : null;

  function setHover(code) {
    var host = $('stack');
    if (!host) { return; }
    host.querySelectorAll('.plate').forEach(function (p) {
      if (code && p.getAttribute('data-floor') === code && p.getAttribute('data-state') !== 'selected') { p.setAttribute('data-hover', 'true'); }
      else { p.removeAttribute('data-hover'); }
    });
  }

  function stateOf(i) {
    var idx = floorIndex(S.floor);
    return i === idx ? 'selected' : i > idx ? 'above' : 'below';
  }

  function renderStack() {
    var host = $('stack');
    if (!host || !S.graph) { return; }
    BW.clear(host);
    var k = unitsPerPx(host, STACK);
    var svg = stackSvg(STACK, 'stack-svg', 'bw-hatch-45-stack');
    svg.setAttribute('aria-hidden', 'true');
    var plates = BW.svg('g', { class: 'plates' });
    var hits = BW.svg('g', { class: 'plate-hits' });
    S.floors.forEach(function (f, i) {
      var ty = STACK.tyLowest - i * STACK.pitch;
      var plate = buildPlate(f, ty, STACK, { k: k, hatch: 'bw-hatch-45-stack', state: stateOf(i) });
      plates.appendChild(plate);
      var b = bounds(f.plan.outline);
      var hit = BW.svg('polygon', {
        class: 'plate-hit', 'data-floor': f.floor_code, 'data-state': stateOf(i),
        points: points([project(b.minX, b.minY, ty), project(b.maxX, b.minY, ty), project(b.maxX, b.maxY, ty + STACK.slab), project(b.minX, b.maxY, ty + STACK.slab)])
      });
      var pick = function () { selectFloor(f.floor_code, false); };
      var enter = function () { if (fineHover && fineHover.matches) { setHover(f.floor_code); } };
      hit.addEventListener('click', pick);
      hit.addEventListener('pointerenter', enter);
      hit.addEventListener('pointerleave', function () { setHover(null); });
      var badge = plate.querySelector('.plate__badge');
      badge.addEventListener('click', pick);
      badge.addEventListener('pointerenter', enter);
      badge.addEventListener('pointerleave', function () { setHover(null); });
      hits.appendChild(hit);
    });
    svg.appendChild(plates);
    svg.appendChild(hits);
    host.appendChild(svg);
  }

  // ---------------------------------------------------------------- live preview card (docs/05 §7.1)

  function defaultPreview() {
    if (!S.preview && S.graph) { S.preview = DESTS.map(function (d) { return d[0]; }).filter(nodeOf)[0] || null; }
  }

  function renderPreviewChips() {
    var list = $('preview-chips');
    if (!list) { return; }
    defaultPreview();
    BW.clear(list);
    DESTS.forEach(function (d) {
      var n = nodeOf(d[0]);
      if (S.graph && !n) { return; }
      var label = BW.tr(d[1]) + (n && n.room_no ? ' · ' + n.room_no : '');
      var a = BW.el('a', {
        class: 'chip chip--float preview__chip', href: '/navigator.html?from=' + START_CODE + '&to=' + encodeURIComponent(d[0]),
        'data-code': d[0], 'aria-current': S.preview === d[0] ? 'true' : null
      }, [BW.icon(d[0] === S.preview ? 'flag-arrive' : 'arrow-right', 'icon--sm'), BW.el('span', { text: label })]);
      a.addEventListener('pointerenter', function () { if (fineHover && fineHover.matches) { setPreview(d[0]); } });
      a.addEventListener('focus', function () { setPreview(d[0]); });
      list.appendChild(BW.el('li', null, a));
    });
  }

  function setPreview(code) {
    if (S.preview === code) { return; }
    S.preview = code;
    renderPreview(true);
    var list = $('preview-chips');
    if (list) {
      list.querySelectorAll('.preview__chip').forEach(function (a) {
        var on = a.getAttribute('data-code') === code;
        if (on) { a.setAttribute('aria-current', 'true'); } else { a.removeAttribute('aria-current'); }
        var use = a.querySelector('use');
        if (use) { use.setAttribute('href', on ? '#i-flag-arrive' : '#i-arrow-right'); }
      });
    }
  }

  function renderPreview(animate) {
    var host = $('preview-stage');
    var line = $('preview-route');
    if (!host) { return; }
    BW.clear(host);
    if (!S.graph || !R || !S.rgraph) {
      if (S.graphFailed || (S.graph && !R)) {
        host.appendChild(BW.el('p', { class: 'preview__fallback muted', text: BW.tr('preview.unavailable') }));
        if (line) { line.textContent = ''; }
      }
      return;
    }
    defaultPreview();
    var route = S.preview ? routeFrom(START_CODE, S.preview) : null;
    var k = unitsPerPx(host, PREVIEW);
    var svg = stackSvg(PREVIEW, 'preview-svg', 'bw-hatch-45-preview');
    svg.setAttribute('role', 'img');
    var onRoute = {};
    (route ? route.segments : []).forEach(function (sg) { onRoute[sg.floor] = true; });
    var tyOf = {};
    S.floors.forEach(function (f, i) {
      var ty = PREVIEW.tyLowest - i * PREVIEW.pitch;
      tyOf[f.floor_code] = ty;
      var plate = buildPlate(f, ty, PREVIEW, { k: k, hatch: 'bw-hatch-45-preview', state: onRoute[f.floor_code] || !route ? 'route' : 'dim' });
      if (route) {
        (route.segments || []).forEach(function (sg) {
          if (sg.floor !== f.floor_code || !sg.polyline || sg.polyline.length < 2) { return; }
          var pts = points(sg.polyline);
          plate.__top.appendChild(BW.svg('polyline', hairline({ class: 'preview__casing', points: pts, fill: 'none', stroke: '#1E3A8A', 'stroke-width': 7, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' })));
          plate.__top.appendChild(BW.svg('polyline', hairline({ class: 'preview__core', points: pts, fill: 'none', stroke: C.route, 'stroke-width': 4, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' })));
        });
      }
      svg.appendChild(plate);
    });
    if (route) {
      // Risers between floors at each connector, then the start dot and the destination pin, upright in screen space.
      (route.floor_changes || []).forEach(function (fc) {
        var a = nodeOf(fc.from_node); var b = nodeOf(fc.to_node);
        if (!a || !b || tyOf[a.floor] === undefined || tyOf[b.floor] === undefined) { return; }
        var pa = project(a.x, a.y, tyOf[a.floor]); var pb = project(b.x, b.y, tyOf[b.floor]);
        svg.appendChild(BW.svg('line', hairline({ class: 'preview__riser', x1: pa[0], y1: pa[1], x2: pb[0], y2: pb[1], stroke: C.route, 'stroke-width': 2.5, 'stroke-dasharray': '5 5', 'stroke-linecap': 'round' })));
      });
      var sn = nodeOf(START_CODE); var dn = nodeOf(S.preview);
      if (sn) {
        var ps = project(sn.x, sn.y, tyOf[sn.floor]);
        svg.appendChild(BW.svg('circle', { cx: ps[0], cy: ps[1], r: 11 * k, fill: C.route, 'fill-opacity': 0.18 }));
        svg.appendChild(BW.svg('circle', { cx: ps[0], cy: ps[1], r: 5.5 * k, fill: C.route, stroke: '#FFFFFF', 'stroke-width': 2, 'vector-effect': 'non-scaling-stroke' }));
      }
      if (dn) {
        var pd = project(dn.x, dn.y, tyOf[dn.floor]);
        var pin = BW.svg('g', { transform: 'translate(' + pd[0].toFixed(2) + ' ' + pd[1].toFixed(2) + ') scale(' + k.toFixed(4) + ')' });
        pin.appendChild(BW.svg('ellipse', { cx: 0, cy: 0, rx: 6, ry: 2, fill: C.ink, 'fill-opacity': 0.2 }));
        pin.appendChild(BW.svg('path', { d: 'M0 -2 C-1.6 -6.5 -8 -11 -8 -18.5 A8 8 0 1 1 8 -18.5 C8 -11 1.6 -6.5 0 -2 Z', fill: C.ink, stroke: '#FFFFFF', 'stroke-width': 1.75, 'stroke-linejoin': 'round' }));
        pin.appendChild(BW.svg('circle', { cx: 0, cy: -18.5, r: 3, fill: '#FFFFFF' }));
        svg.appendChild(pin);
      }
      var d = Math.round(route.distance_m);
      var via = viaOf(route);
      var startName = sn ? BW.nodeName(sn, BW.lang) : START_CODE;
      var destName = dn ? BW.nodeName(dn, BW.lang) : S.preview;
      svg.setAttribute('aria-label', BW.tr(via ? 'preview.aria' : 'preview.aria_flat', { start: startName, dest: destName, d: d, via: via }));
      if (line) { line.textContent = BW.tr(via ? 'preview.route' : 'preview.route_flat', { d: d, min: BW.fmtMinutes(route.eta_s), via: via }); }
    } else {
      svg.setAttribute('aria-label', BW.tr('preview.title'));
      if (line) { line.textContent = ''; }
    }
    host.appendChild(svg);
    if (animate && route && !reduced()) {
      svg.querySelectorAll('.preview__casing, .preview__core').forEach(function (pl) {
        var L = 0;
        try { L = pl.getTotalLength(); } catch (err) { L = 0; }
        if (!L || !pl.animate) { return; }
        var D = Math.ceil(L * 1.2 / k) + 8;
        pl.style.strokeDasharray = D + ' ' + D;
        var anim = pl.animate([{ strokeDashoffset: D }, { strokeDashoffset: 0 }], { duration: 400, easing: 'cubic-bezier(.2,.8,.2,1)' });
        anim.onfinish = function () { pl.style.strokeDasharray = ''; };
      });
    }
  }

  // ---------------------------------------------------------------- floor tabs and inspector

  function renderTabs() {
    var list = $('floor-tabs');
    if (!list || !S.graph) { return; }
    BW.clear(list);
    S.floors.forEach(function (f) {
      var selected = f.floor_code === S.floor;
      list.appendChild(BW.el('button', {
        type: 'button', role: 'tab', class: 'tab', id: 'tab-' + f.floor_code, 'data-floor': f.floor_code,
        'aria-controls': 'floor-panel', 'aria-selected': selected ? 'true' : 'false', tabindex: selected ? '0' : '-1',
        text: BW.floorLabel(f, BW.lang)
      }));
    });
  }

  function bindTabs() {
    var list = $('floor-tabs');
    if (!list) { return; }
    list.addEventListener('click', function (ev) {
      var tab = ev.target.closest('[role="tab"]');
      if (tab) { selectFloor(tab.getAttribute('data-floor'), false); }
    });
    list.addEventListener('keydown', function (ev) {
      var keys = ['ArrowLeft', 'ArrowRight', 'Home', 'End'];
      if (keys.indexOf(ev.key) < 0 || !S.floors.length) { return; }
      ev.preventDefault();
      var n = S.floors.length;
      var i = floorIndex(S.floor);
      var j = ev.key === 'ArrowRight' ? (i + 1) % n : ev.key === 'ArrowLeft' ? (i - 1 + n) % n : ev.key === 'Home' ? 0 : n - 1;
      selectFloor(S.floors[j].floor_code, true);
    });
  }

  function selectFloor(code, focusTab) {
    if (floorIndex(code) < 0) { return; }
    S.floor = code;
    var host = $('stack');
    if (host) {
      host.querySelectorAll('.plate, .plate-hit').forEach(function (el) {
        el.setAttribute('data-state', stateOf(floorIndex(el.getAttribute('data-floor'))));
        el.removeAttribute('data-hover');
      });
    }
    var list = $('floor-tabs');
    if (list) {
      list.querySelectorAll('[role="tab"]').forEach(function (t) {
        var on = t.getAttribute('data-floor') === code;
        t.setAttribute('aria-selected', on ? 'true' : 'false');
        t.setAttribute('tabindex', on ? '0' : '-1');
        if (on && focusTab) { t.focus(); }
      });
    }
    renderPanel();
  }

  // Numbered rooms first, in number order; then the unnumbered ones by name.
  function roomSort(a, b) {
    var ra = a.room_no || ''; var rb = b.room_no || '';
    if (!ra !== !rb) { return ra ? -1 : 1; }
    var c = ra ? ra.localeCompare(rb, 'en', { numeric: true }) : BW.nodeName(a, BW.lang).localeCompare(BW.nodeName(b, BW.lang));
    return c || byCode(a, b);
  }

  function renderPanel() {
    var panel = $('floor-panel');
    if (!panel || !S.graph) { return; }
    var floor = S.floors[floorIndex(S.floor)];
    var lang = BW.lang;
    panel.setAttribute('aria-labelledby', 'tab-' + floor.floor_code);
    BW.clear(panel);
    panel.appendChild(BW.el('h3', { text: BW.floorLabel(floor, lang) }));
    if (floor.plan.is_placeholder) {
      panel.appendChild(BW.el('p', { class: 'panel-note caption', text: lang === 'kn' && floor.plan.caption_kn ? floor.plan.caption_kn : floor.plan.caption }));
    }

    var mini = BW.el('div', { class: 'mini-plan' });
    panel.appendChild(mini);

    var startCode = START_CODE;
    var rooms = S.graph.nodes.filter(function (n) { return n.floor === floor.floor_code && KEY_TYPES.indexOf(n.type) >= 0; }).sort(roomSort);
    var list = BW.el('ul', { class: 'keyrooms', 'aria-labelledby': 'keyrooms-title' });
    rooms.forEach(function (n) {
      var r = routeFrom(startCode, n.code);
      list.appendChild(BW.el('li', null, BW.el('a', { href: '/navigator.html?from=' + encodeURIComponent(startCode) + '&to=' + encodeURIComponent(n.code) }, [
        BW.el('span', { class: 'room-no', text: n.room_no || '' }),
        BW.el('span', { class: 'room-name', text: BW.nodeName(n, lang) }),
        n.is_refuge ? BW.icon('refuge-shield', 'icon--sm keyrooms__refuge') : null,
        r ? BW.el('span', { class: 'room-dist tabular', text: BW.tr('map.scale', { n: Math.round(r.distance_m) }) }) : null,
        BW.icon('chevron-right', 'icon--sm')
      ])));
    });
    panel.appendChild(BW.el('div', null, rooms.length ? [
      BW.el('p', { class: 'panel-title', id: 'keyrooms-title', text: BW.tr('land.rooms') }),
      BW.el('p', { class: 'panel-note caption', text: BW.tr('land.from_entrance') }),
      list
    ] : [
      BW.el('p', { class: 'panel-title', id: 'keyrooms-title', text: BW.tr('land.rooms') }),
      BW.el('p', { class: 'muted', text: BW.tr('land.no_rooms') })
    ]));
    panel.appendChild(BW.el('a', {
      class: 'btn btn--primary btn--block panel-open', href: '/navigator.html?floor=' + encodeURIComponent(floor.floor_code), text: BW.tr('explore.open')
    }));
    drawMiniPlan(mini, floor);
  }

  // Mini plan at detail "mini", with counter-scaled room numbers (≥ 11 px, docs/05 §8.5) and exit chips.
  var miniState = { host: null, floor: null, width: 0 };

  function drawMiniPlan(host, floor) {
    miniState.host = host;
    miniState.floor = floor.floor_code;
    miniState.width = 0;
    var svg = BW.buildFloorSVG(S.graph, floor.floor_code, { detail: 'mini', suffix: 'mini', lang: BW.lang });
    svg.setAttribute('aria-hidden', 'true');
    host.appendChild(svg);
    layoutMiniPlan();
  }

  function layoutMiniPlan() {
    var host = miniState.host;
    if (!host || !host.isConnected) { return; }
    var svg = host.querySelector('svg');
    var width = host.clientWidth;
    if (!svg || !width || width === miniState.width) { return; }
    miniState.width = width;
    var floor = S.floors[floorIndex(miniState.floor)];
    var b = bounds(floor.plan.outline);
    var planW = b.maxX - b.minX;
    var planH = b.maxY - b.minY;
    // Side margins hold the exit chips: chip 44 px + gap 6 units + 8 px padding on each side.
    var viewW = (planW + 12) / Math.max(0.2, 1 - 104 / width);
    var ppu = width / viewW;
    var scale = 1.1 / ppu;
    var side = (viewW - planW) / 2;
    var topM = 8 / ppu;
    var bottomM = 16 * scale + 8 + 8 / ppu;
    svg.setAttribute('viewBox', [b.minX - side, b.minY - topM, viewW, planH + topM + bottomM].map(function (v) { return Math.round(v * 100) / 100; }).join(' '));

    var layers = svg.__layers;
    BW.clear(layers.labels);
    BW.clear(layers.markers);
    BW.drawStaticLabels(svg, S.graph, floor.floor_code, { lang: BW.lang, size: 12 / ppu, halo: 3 / ppu });
    BW.drawSafetyMarkers(svg, S.graph, floor.floor_code, { scale: scale });
    var spaces = {};
    (floor.plan.spaces || []).forEach(function (s) { spaces[s.id] = s; });
    layers.labels.querySelectorAll('text').forEach(function (t) {
      var s = spaces[t.getAttribute('data-space')];
      var len = 0;
      try { len = t.getComputedTextLength(); } catch (err) { len = 0; }
      if (s && len + 8 / ppu > (s.label_rect || s.rect)[2]) { t.remove(); }
    });
  }

  // ---------------------------------------------------------------- footer (docs/05 §7.1.3)

  function renderCalls() {
    var list = $('footer-calls');
    if (!list) { return; }
    var item = list.querySelector('[data-security]');
    var phone = S.config && S.config.campus_security_phone ? String(S.config.campus_security_phone) : '';
    var tel = phone.replace(/[^0-9+]/g, '');
    if (!tel) { if (item) { item.remove(); } return; }
    if (!item) { item = BW.el('li', { 'data-security': 'true' }); list.appendChild(item); }
    BW.clear(item);
    item.appendChild(BW.el('a', { class: 'call-link', href: 'tel:' + tel }, [
      BW.icon('phone', 'icon--sm'),
      BW.el('span', { text: BW.tr('call.security') + ' ' + phone })
    ]));
  }

  function renderReference() {
    var p = $('footer-reference');
    if (p) { p.hidden = !(S.graph && S.graph.reference_model); }
  }

  // The release the server reports (docs/05 §7.1.3).
  function renderVersion() {
    var p = $('footer-version');
    if (p && S.config && S.config.app_version) { p.textContent = BW.tr('footer.version', { v: S.config.app_version }); }
  }

  function renderGraphError() {
    var panel = $('floor-panel');
    if (panel) {
      BW.clear(panel);
      panel.appendChild(BW.el('p', { class: 'muted', text: BW.tr('common.network_error') }));
      panel.appendChild(BW.el('button', { type: 'button', class: 'btn btn--secondary', text: BW.tr('common.retry'), onclick: loadGraph }));
    }
    renderPreview(false);
  }

  // ---------------------------------------------------------------- boot

  function renderGraphParts() {
    renderPreviewChips();
    if (!S.graph) { if (S.graphFailed) { renderGraphError(); } return; }
    renderStack();
    renderTabs();
    selectFloor(S.floor, false);
    renderPreview(false);
    renderReference();
  }

  function loadGraph() {
    S.graphFailed = false;
    BW.loadGraph(null).then(function (g) {
      S.graph = g;
      S.routes = {};
      S.rgraph = null;
      if (R) { try { S.rgraph = R.createGraph(g); } catch (err) { S.rgraph = null; } }
      S.floors = g.floors.slice().sort(function (a, b) { return a.level_index - b.level_index; });
      S.floor = floorIndex(g.building.default_floor) >= 0 ? g.building.default_floor : S.floors[0].floor_code;
      renderGraphParts();
    }, function () {
      S.graphFailed = true;
      renderGraphError();
    });
  }

  BW.ready(function () {
    bindFind();
    bindTabs();
    renderPreviewChips();
    loadGraph();
    BW.loadConfig().then(function (cfg) {
      S.config = cfg;
      renderCalls();
      renderVersion();
      setupHeroVideo(cfg);
    });
    document.addEventListener('bw:lang', function () {
      renderGraphParts();
      renderCalls();
      renderVersion();
      var input = $('find-input');
      if (input && find.items.length) { renderFind(find.kinds ? searchRooms('', find.kinds) : searchRooms(input.value), input.value.trim()); }
      updatePauseControl();
    });
    var resizeTimer = null;
    var lastWidth = window.innerWidth;
    window.addEventListener('resize', function () {
      if (resizeTimer) { clearTimeout(resizeTimer); }
      resizeTimer = setTimeout(function () {
        layoutMiniPlan();
        if (window.innerWidth !== lastWidth && S.graph) {
          lastWidth = window.innerWidth;
          renderStack();
          renderPreview(false);
        }
      }, 120);
    });
  });
}());
