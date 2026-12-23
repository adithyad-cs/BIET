/*
 * Dashboard (docs/05 §14.2, docs/04 §11.1): every figure comes from GET /api/dashboard; nothing is written in the page.
 * The building selector lists the real buildings, demo buildings in their own group; a demo building shows the banner.
 */
(function () {
  'use strict';
  var BW = window.BW;
  if (!BW) { return; }
  var REFRESH_MS = 10000;
  var S = { building: null, data: null, timer: 0, buildings: [] };

  function $(id) { return document.getElementById(id); }
  function tr(key, vars) { return BW.tr(key, vars); }
  function kn() { return BW.lang === 'kn'; }
  function el(tag, attrs, children) { return BW.el(tag, attrs, children); }
  function typeName(t) { return tr('type.' + t); }
  function fmtTime(iso) {
    var d = new Date(iso);
    return Number.isNaN(d.getTime()) ? '' : d.toLocaleTimeString(kn() ? 'kn-IN' : 'en-IN', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
  }

  function renderSelect() {
    var sel = $('dash-building');
    BW.clear(sel);
    var real = S.buildings.filter(function (b) { return !b.is_demo; });
    var demo = S.buildings.filter(function (b) { return b.is_demo; });
    real.forEach(function (b) { sel.appendChild(el('option', { value: b.building_id, text: b.short_name })); });
    if (demo.length) {
      var g = el('optgroup', { label: tr('dash.demo_group') });
      demo.forEach(function (b) { g.appendChild(el('option', { value: b.building_id, text: b.short_name + ' · ' + tr('dash.synthetic') })); });
      sel.appendChild(g);
    }
    sel.value = S.building;
  }

  function kpi(icon, label, value, note) {
    return el('li', { class: 'kpi' }, [
      el('p', { class: 'kpi__label' }, [BW.icon(icon, 'icon--sm'), el('span', { text: label })]),
      el('p', { class: 'kpi__value', text: String(value) }),
      note ? el('p', { class: 'kpi__note', text: note }) : null
    ]);
  }

  function liveItem(label, value, alert) {
    return el('li', { class: 'live-item', 'data-alert': alert ? 'true' : null }, [
      el('p', { class: 'live-item__label', text: label }),
      el('p', { class: 'live-item__value', text: String(value) })
    ]);
  }

  function render() {
    var d = S.data;
    if (!d) { return; }
    var t = d.totals;
    var b = S.buildings.filter(function (x) { return x.building_id === d.building.building_id; })[0] || {};
    $('dash-status').hidden = true;
    $('dash-sub').textContent = tr('dash.sub', { name: d.building.name, version: d.dataset_version });
    var demo = $('dash-demo');
    demo.hidden = !d.building.is_demo;
    if (d.building.is_demo) { $('dash-demo-text').textContent = (kn() ? b.demo_banner_kn : b.demo_banner) || tr('dash.synthetic'); }

    var list = $('dash-kpi-list');
    BW.clear(list);
    var sa = t.safety_assets;
    [
      kpi('layers', tr('dash.k.floors'), tr('dash.k.floors_v', { m: t.floors_mapped, n: t.floors }), t.floors_pending ? BW.trn('dash.k.floors_n', t.floors_pending) : null),
      kpi('building', tr('dash.k.rooms'), t.rooms, BW.trn('dash.k.nodes', t.nodes) + ' · ' + BW.trn('dash.k.segments', t.segments)),
      kpi('exit-run', tr('dash.k.exits'), t.exits, tr('dash.k.exits_n', { a: t.accessible_exits })),
      kpi('stairs-up', tr('dash.k.stairs'), t.stairs, BW.trn('dash.k.lifts', t.lifts)),
      kpi('ramp', tr('dash.k.ramps'), t.ramps_validated, tr('dash.k.ramps_n')),
      kpi('refuge-shield', tr('dash.k.refuges'), t.refuges, null),
      kpi('qr', tr('dash.k.anchors'), t.qr_anchors, tr('dash.k.anchors_n')),
      kpi('person', tr('dash.k.staff'), tr('dash.k.staff_v', { a: t.staff_rooms_with_faculty, n: t.staff_rooms }), tr('dash.k.staff_n', { n: t.staff_assigned })),
      kpi('extinguisher', tr('dash.k.assets'), sa.EXTINGUISHER + sa.HOSE_REEL + sa.FIRST_AID,
        [BW.trn('dash.k.ext', sa.EXTINGUISHER), BW.trn('dash.k.hose', sa.HOSE_REEL), BW.trn('dash.k.aid', sa.FIRST_AID)]
          .concat(sa.pending_survey ? [tr('dash.k.survey', { n: sa.pending_survey })] : []).join(' · '))
    ].forEach(function (x) { list.appendChild(x); });
    $('dash-kpis').hidden = false;

    var live = d.live;
    var ll = $('dash-live-list');
    BW.clear(ll);
    ll.appendChild(liveItem(tr('dash.l.incident'), live.incident ? tr('dash.yes') : tr('dash.no'), live.incident));
    ll.appendChild(liveItem(tr('dash.l.hazards'), live.hazards_active, live.hazards_active > 0));
    ll.appendChild(liveItem(tr('dash.l.sos_open'), live.sos_open, live.sos_open > 0));
    ll.appendChild(liveItem(tr('dash.l.sos_ack'), live.sos_acknowledged, false));
    ll.appendChild(liveItem(tr('dash.l.classes'), live.timetable.has_timetable ? tr('dash.l.classes_v', { a: live.timetable.in_session, f: live.timetable.available }) : tr('dash.l.no_tt'), false));
    ll.appendChild(liveItem(tr('dash.l.source'), d.data_source === 'mysql' ? 'MySQL / TiDB' : tr('dash.l.json'), false));
    var cc = $('dash-cctv');
    BW.clear(cc);
    live.cctv.forEach(function (f) {
      cc.appendChild(el('span', { class: 'cctv-pill', 'data-level': f.level }, [
        el('span', { class: 'status-dot', 'aria-hidden': 'true' }),
        el('span', { text: f.feed_code + ' · ' + tr('crowd.' + f.level.toLowerCase()) })
      ]));
    });
    if (!live.cctv.length) { cc.appendChild(el('p', { class: 'muted small', text: tr('dash.l.no_cctv') })); }
    $('dash-updated').textContent = tr('dash.updated', { t: fmtTime(d.generated_at), v: d.graph_version });
    $('dash-live').hidden = false;

    var table = $('dash-floor-table');
    BW.clear(table);
    var types = Object.keys(t.room_types).sort();
    table.appendChild(el('thead', null, el('tr', null, [
      el('th', { scope: 'col', text: tr('dash.f.floor') }), el('th', { scope: 'col', text: tr('dash.f.state') }),
      el('th', { scope: 'col', class: 'num', text: tr('dash.f.rooms') }), el('th', { scope: 'col', class: 'num', text: tr('dash.f.exits') }),
      el('th', { scope: 'col', class: 'num', text: tr('dash.f.refuges') }), el('th', { scope: 'col', class: 'num', text: tr('dash.f.anchors') }),
      el('th', { scope: 'col', class: 'num', text: tr('dash.f.stairs') }), el('th', { scope: 'col', class: 'num', text: tr('dash.f.lifts') }),
      el('th', { scope: 'col', class: 'num', text: tr('dash.f.assets') }), el('th', { scope: 'col', text: tr('dash.f.types') })
    ])));
    var body = el('tbody');
    d.floors.slice().reverse().forEach(function (f) {
      body.appendChild(el('tr', null, [
        el('th', { scope: 'row', text: kn() && f.name_kn ? f.name_kn : f.name }),
        el('td', null, el('span', { class: 'tag' + (f.mapped ? '' : ' tag--demo'), text: f.mapped ? tr('dash.f.mapped') : tr('dash.f.pending') })),
        el('td', { class: 'num', text: String(f.rooms) }), el('td', { class: 'num', text: String(f.exits) }),
        el('td', { class: 'num', text: String(f.refuges) }), el('td', { class: 'num', text: String(f.qr_anchors) }),
        el('td', { class: 'num', text: String(f.stairs) }), el('td', { class: 'num', text: String(f.lifts) }),
        el('td', { class: 'num', text: String(f.safety_assets) }),
        el('td', { text: Object.keys(f.room_types).sort().map(function (k) { return typeName(k) + ' ' + f.room_types[k]; }).join(' · ') || '–' })
      ]));
    });
    table.appendChild(body);
    $('dash-floors').hidden = false;

    var tl = $('dash-room-types');
    BW.clear(tl);
    types.forEach(function (k) { tl.appendChild(el('li', null, [el('span', { text: typeName(k) }), el('strong', { text: String(t.room_types[k]) })])); });
    $('dash-rooms').hidden = !types.length;
    $('dash-foot').textContent = tr('dash.foot', { v: d.graph_version, d: d.dataset_version });
  }

  function load() {
    window.clearTimeout(S.timer);
    return BW.api('/api/dashboard?include_demo=1&building_id=' + encodeURIComponent(S.building), { cache: 'no-store', timeoutMs: 8000 }).then(function (d) {
      S.data = d;
      render();
    }, function () {
      $('dash-status').hidden = false;
      $('dash-status').removeAttribute('data-i18n');
      $('dash-status').textContent = tr('common.network_error');
    }).then(function () {
      S.timer = window.setTimeout(function () { if (!document.hidden) { load(); } else { schedule(); } }, REFRESH_MS);
    });
  }
  function schedule() { window.clearTimeout(S.timer); S.timer = window.setTimeout(function () { if (!document.hidden) { load(); } else { schedule(); } }, REFRESH_MS); }

  BW.ready(function () {
    var params = new URLSearchParams(location.search);
    $('dash-print').addEventListener('click', function () { window.print(); });
    $('dash-building').addEventListener('change', function (ev) {
      S.building = ev.target.value;
      params.set('building', S.building);
      history.replaceState(null, '', location.pathname + '?' + params.toString());
      load();
    });
    document.addEventListener('bw:lang', function () { renderSelect(); render(); });
    document.addEventListener('visibilitychange', function () { if (!document.hidden) { load(); } });
    BW.loadBuildings().then(function (r) {
      S.buildings = r.buildings;
      var want = params.get('building');
      S.building = S.buildings.some(function (b) { return b.building_id === want; }) ? want : r.default_building_id;
      renderSelect();
      load();
    }, function () {
      $('dash-status').removeAttribute('data-i18n');
      $('dash-status').textContent = tr('common.network_error');
    });
  });
}());
