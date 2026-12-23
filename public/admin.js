/*
 * Admin console (docs/05 §14.3, docs/04 §11): X-Admin-Key sign-in (sessionStorage only), building scope and the tabs
 * Overview (with announcements), Staff seating, Room details, Timetable, Safety assets, Knowledge base, Live command and
 * Map Studio (public/studio.js). Every value is rendered as text; nothing is inserted as markup.
 */
(function () {
  'use strict';
  var BW = window.BW;
  if (!BW) { return; }
  var STAFF_TYPES = ['OFFICE', 'CLASSROOM', 'LAB', 'HALL', 'LIBRARY'];
  var TT_TYPES = ['CLASSROOM', 'LAB', 'HALL'];
  var ROOM_TYPES = ['CLASSROOM', 'LAB', 'OFFICE', 'HALL', 'LIBRARY', 'AMENITY', 'REFUGE'];
  var DAYS = [1, 2, 3, 4, 5, 6, 7];
  var STAFF_HEADER = ['full_name', 'full_name_kn', 'designation', 'department', 'room', 'seat_label', 'aliases'];
  var TT_HEADER = ['room', 'day', 'start', 'end', 'title', 'title_kn', 'course_code', 'faculty', 'batch'];
  var A = { buildings: [], building: null, payload: null, tab: 'overview', timers: [], liveFloor: null, assetFloor: null, staffEdit: null, ttEdit: null, annEdit: null, kbEdit: null, roomSel: null, csv: {} };

  function $(id) { return document.getElementById(id); }
  function tr(key, vars) { return BW.tr(key, vars); }
  function kn() { return BW.lang === 'kn'; }
  function el(tag, attrs, children) { return BW.el(tag, attrs, children); }
  function btn(label, attrs, icon) {
    return el('button', Object.assign({ type: 'button', class: 'btn btn--secondary' }, attrs || {}), [icon ? BW.icon(icon) : null, el('span', { text: label })]);
  }
  function field(id, label, input, wide) {
    return el('div', { class: 'field' + (wide ? ' field--wide' : '') }, [el('label', { for: id, text: label }), input]);
  }
  function input(id, value, attrs) { return el('input', Object.assign({ id: id, class: 'input', type: 'text', value: value === null || value === undefined ? '' : String(value) }, attrs || {})); }
  function textarea(id, value, rows) { var t = el('textarea', { id: id, class: 'input textarea', rows: rows || 3 }); t.value = value || ''; return t; }
  function select(id, options, value) {
    var s = el('select', { id: id, class: 'input' });
    options.forEach(function (o) { s.appendChild(el('option', { value: o[0], text: o[1] })); });
    if (value !== undefined && value !== null) { s.value = value; }
    return s;
  }
  function val(id) { var x = $(id); return x ? x.value.trim() : ''; }
  function nullable(v) { return v === '' ? null : v; }
  function nodeOf(code) { return A.payload ? A.payload.nodes.filter(function (n) { return n.code === code; })[0] || null : null; }
  function nodeLabel(n) { return n ? (BW.nodeName(n, BW.lang) + (n.room_no ? ' · ' + n.room_no : '')) : ''; }
  function roomOptions(types) {
    return A.payload.nodes.filter(function (n) { return types.indexOf(n.type) >= 0; })
      .sort(function (a, b) { return nodeLabel(a) < nodeLabel(b) ? -1 : 1; })
      .map(function (n) { return [n.code, nodeLabel(n) + ' (' + n.floor + ')']; });
  }
  function floorsSorted() { return A.payload.floors.slice().sort(function (a, b) { return a.level_index - b.level_index; }); }
  function errText(err) {
    if (!err) { return tr('common.network_error'); }
    var detail = err.body && err.body.error && Array.isArray(err.body.error.details) && err.body.error.details[0];
    return (err.message || err.code) + (detail && detail.rule ? ' (' + detail.field + ': ' + detail.rule + ')' : '');
  }
  function fail(err) {
    if (err && err.status === 401) { signOut(tr('admin.signin.expired')); return; }
    BW.toast(errText(err), { severity: 'danger' });
  }
  function ok(text) { BW.toast(text, { severity: 'success' }); }
  function confirm(title, text, danger) {
    return BW.confirmDialog({
      title: title, text: text, escValue: null,
      buttons: [{ label: tr('common.cancel'), value: null, className: 'btn--secondary', autofocus: true }, { label: tr('admin.confirm'), value: 'yes', className: danger ? 'btn--danger' : 'btn--primary' }]
    }).then(function (v) { return v === 'yes'; });
  }
  function download(name, text, type) {
    var blob = new Blob([text], { type: type || 'text/csv;charset=utf-8' });
    var a = el('a', { href: URL.createObjectURL(blob), download: name });
    document.body.appendChild(a);
    a.click();
    window.setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
  }
  function hhmm(min) { return String(Math.floor(min / 60)).padStart(2, '0') + ':' + String(min % 60).padStart(2, '0'); }
  function dayName(d) { return tr('day.' + d); }
  function q(path) { return path + (path.indexOf('?') >= 0 ? '&' : '?') + 'building_id=' + encodeURIComponent(A.building); }
  function panel(name) { return $('panel-' + name); }
  function clearTimers() { A.timers.forEach(function (t) { window.clearInterval(t); }); A.timers = []; }

  // ---------------------------------------------------------------- sign-in

  function showConsole(on) {
    $('signin').hidden = on;
    $('console').hidden = !on;
  }

  function signOut(message) {
    BW.setAdminSession(null, null);
    clearTimers();
    showConsole(false);
    if (message) { var e = $('signin-error'); e.textContent = message; e.hidden = false; }
    $('signin-key').focus();
  }

  function verify(key, actor) {
    BW.setAdminSession(key, actor);
    return BW.adminApi('/api/admin/verify', { timeoutMs: 8000 }).then(function () { return true; }, function (err) {
      BW.setAdminSession(null, null);
      var e = $('signin-error');
      e.hidden = false;
      if (err.status === 503) { e.textContent = tr('admin.signin.disabled'); }
      else if (err.status === 401) { e.textContent = tr('admin.signin.wrong'); }
      else if (err.status === 429) { e.textContent = tr('admin.signin.limited', { s: err.retryAfter || 900 }); }
      else { e.textContent = errText(err); }
      return false;
    });
  }

  // ---------------------------------------------------------------- building scope and tabs

  function renderBuildingSelect() {
    var sel = $('admin-building');
    BW.clear(sel);
    var real = A.buildings.filter(function (b) { return !b.is_demo; });
    var demo = A.buildings.filter(function (b) { return b.is_demo; });
    real.forEach(function (b) { sel.appendChild(el('option', { value: b.building_id, text: b.short_name + (b.source === 'STUDIO' ? ' · Studio' : '') })); });
    if (demo.length) {
      var g = el('optgroup', { label: tr('dash.demo_group') });
      demo.forEach(function (b) { g.appendChild(el('option', { value: b.building_id, text: b.short_name + ' · ' + tr('dash.synthetic') })); });
      sel.appendChild(g);
    }
    sel.value = A.building;
  }

  function loadBuilding(id) {
    A.building = id;
    var b = A.buildings.filter(function (x) { return x.building_id === id; })[0] || {};
    $('admin-demo').hidden = !b.is_demo;
    if (b.is_demo) { $('admin-demo-text').textContent = (kn() ? b.demo_banner_kn : b.demo_banner) || tr('dash.synthetic'); }
    BW.forgetGraph(id);
    return BW.loadGraph(id).then(function (p) {
      A.payload = p;
      A.liveFloor = null;
      A.assetFloor = null;
      A.roomSel = null;
      openTab(A.tab, false);
    }, fail);
  }

  function openTab(name, focus) {
    clearTimers();
    A.tab = name;
    document.querySelectorAll('[role="tab"]').forEach(function (t) {
      var on = t.getAttribute('data-tab') === name;
      t.setAttribute('aria-selected', on ? 'true' : 'false');
      t.tabIndex = on ? 0 : -1;
      if (on && focus) { t.focus(); }
    });
    document.querySelectorAll('[role="tabpanel"]').forEach(function (p) { p.hidden = p.id !== 'panel-' + name; });
    var params = new URLSearchParams(location.search);
    params.set('tab', name);
    params.set('building', A.building);
    history.replaceState(null, '', location.pathname + '?' + params.toString());
    if (!A.payload) { return; }
    ({ overview: tabOverview, staff: tabStaff, rooms: tabRooms, timetable: tabTimetable, assets: tabAssets, kb: tabKb, live: tabLive, studio: tabStudio })[name]();
  }

  function bindTabs() {
    var list = document.querySelector('[role="tablist"]');
    list.addEventListener('click', function (ev) { var t = ev.target.closest('[role="tab"]'); if (t) { openTab(t.getAttribute('data-tab'), false); } });
    list.addEventListener('keydown', function (ev) {
      var tabs = Array.prototype.slice.call(list.querySelectorAll('[role="tab"]'));
      var i = tabs.indexOf(document.activeElement);
      if (i < 0) { return; }
      var j = ev.key === 'ArrowRight' ? (i + 1) % tabs.length : ev.key === 'ArrowLeft' ? (i - 1 + tabs.length) % tabs.length : ev.key === 'Home' ? 0 : ev.key === 'End' ? tabs.length - 1 : -1;
      if (j < 0) { return; }
      ev.preventDefault();
      openTab(tabs[j].getAttribute('data-tab'), true);
    });
  }

  // ---------------------------------------------------------------- 1 overview and announcements

  function tabOverview() {
    var p = panel('overview');
    BW.clear(p);
    var stats = el('section', { class: 'panel-card', 'aria-labelledby': 'ov-title' }, [el('h2', { id: 'ov-title', text: tr('admin.ov.title') }), el('p', { class: 'muted', text: tr('dash.loading') })]);
    var ann = el('section', { class: 'panel-card', 'aria-labelledby': 'ann-title' });
    p.appendChild(stats);
    p.appendChild(el('div', { class: 'split' }, [ann, annForm()]));
    BW.api(q('/api/dashboard'), { cache: 'no-store' }).then(function (d) {
      BW.clear(stats);
      stats.appendChild(el('h2', { id: 'ov-title', text: tr('admin.ov.title') }));
      var t = d.totals;
      stats.appendChild(el('ul', { class: 'kpi-mini' }, [
        [tr('dash.k.floors'), tr('dash.k.floors_v', { m: t.floors_mapped, n: t.floors })], [tr('dash.k.rooms'), t.rooms],
        [tr('dash.k.anchors'), t.qr_anchors], [tr('dash.k.staff'), tr('dash.k.staff_v', { a: t.staff_rooms_with_faculty, n: t.staff_rooms })],
        [tr('dash.l.hazards'), d.live.hazards_active], [tr('dash.l.sos_open'), d.live.sos_open], [tr('dash.l.classes'), d.live.timetable.has_timetable ? tr('dash.l.classes_v', { a: d.live.timetable.in_session, f: d.live.timetable.available }) : tr('dash.l.no_tt')],
        [tr('dash.l.source'), d.data_source === 'mysql' ? 'MySQL / TiDB' : tr('dash.l.json')]
      ].map(function (k) { return el('li', null, [el('span', { text: k[0] }), el('strong', { text: String(k[1]) })]); })));
    }, fail);
    renderAnnouncements(ann);
  }

  function renderAnnouncements(host) {
    BW.clear(host);
    host.appendChild(el('h2', { id: 'ann-title', text: tr('admin.ann.title') }));
    host.appendChild(el('p', { class: 'muted small', text: tr('admin.ann.lead') }));
    BW.adminApi(q('/api/admin/announcements')).then(function (r) {
      if (!r.announcements.length) { host.appendChild(el('p', { class: 'list-empty', text: tr('admin.ann.none') })); return; }
      var now = new Date().toISOString();
      var table = el('table', { class: 'data-table' }, [el('thead', null, el('tr', null, [
        el('th', { scope: 'col', text: tr('admin.ann.severity') }), el('th', { scope: 'col', text: tr('admin.ann.text') }), el('th', { scope: 'col', text: tr('admin.ann.window') }), el('th', { scope: 'col', text: tr('admin.actions') })
      ]))]);
      var body = el('tbody');
      r.announcements.forEach(function (a) {
        var state = a.ends_at && a.ends_at <= now ? tr('admin.ann.expired') : a.starts_at && a.starts_at > now ? tr('admin.ann.scheduled') : tr('admin.ann.active');
        body.appendChild(el('tr', null, [
          el('td', null, el('span', { class: 'sev', 'data-sev': a.severity, text: a.severity })),
          el('td', null, [el('strong', { text: a.title_en }), a.title_kn ? el('div', { lang: 'kn', text: a.title_kn }) : null]),
          el('td', { text: state + (a.ends_at ? ' · ' + tr('admin.ann.until', { t: new Date(a.ends_at).toLocaleString() }) : '') }),
          el('td', null, el('div', { class: 'row-actions' }, [
            btn(tr('admin.edit'), { 'aria-label': tr('admin.edit') + ' ' + a.title_en, onclick: function () { A.annEdit = a; tabOverview(); } }, 'edit'),
            btn(tr('admin.delete'), { 'aria-label': tr('admin.delete') + ' ' + a.title_en, onclick: function () {
              confirm(tr('admin.ann.delete_q'), a.title_en, true).then(function (yes) {
                if (yes) { BW.adminApi('/api/admin/announcements/' + encodeURIComponent(a.announcement_id), { method: 'DELETE' }).then(function () { ok(tr('admin.deleted')); tabOverview(); }, fail); }
              });
            } }, 'trash')
          ]))
        ]));
      });
      table.appendChild(body);
      host.appendChild(el('div', { class: 'table-wrap' }, table));
    }, fail);
  }

  function annForm() {
    var a = A.annEdit || {};
    var local = function (iso) { if (!iso) { return ''; } var d = new Date(iso); d.setMinutes(d.getMinutes() - d.getTimezoneOffset()); return d.toISOString().slice(0, 16); };
    var form = el('form', { class: 'panel-card', novalidate: true, 'aria-labelledby': 'annf-title' }, [
      el('h2', { id: 'annf-title', text: a.announcement_id ? tr('admin.ann.edit') : tr('admin.ann.new') }),
      el('div', { class: 'form-grid form-grid--2' }, [
        field('an-sev', tr('admin.ann.severity'), select('an-sev', [['INFO', 'INFO'], ['NOTICE', 'NOTICE']], a.severity || 'INFO')),
        field('an-start', tr('admin.ann.start'), input('an-start', local(a.starts_at), { type: 'datetime-local' })),
        field('an-title', tr('admin.ann.title_en'), input('an-title', a.title_en, { maxlength: 120, required: true }), true),
        field('an-title-kn', tr('admin.ann.title_kn'), input('an-title-kn', a.title_kn, { maxlength: 200, lang: 'kn' }), true),
        field('an-body', tr('admin.ann.body_en'), textarea('an-body', a.body_en, 3), true),
        field('an-body-kn', tr('admin.ann.body_kn'), textarea('an-body-kn', a.body_kn, 3), true),
        field('an-end', tr('admin.ann.end'), input('an-end', local(a.ends_at), { type: 'datetime-local' }))
      ]),
      el('div', { class: 'form-actions' }, [
        el('button', { type: 'submit', class: 'btn btn--primary' }, [BW.icon('save'), el('span', { text: tr('admin.save') })]),
        a.announcement_id ? btn(tr('common.cancel'), { onclick: function () { A.annEdit = null; tabOverview(); } }) : null
      ])
    ]);
    form.addEventListener('submit', function (ev) {
      ev.preventDefault();
      var iso = function (v) { return v ? new Date(v).toISOString() : null; };
      var body = { severity: val('an-sev'), title_en: val('an-title'), title_kn: nullable(val('an-title-kn')), body_en: nullable(val('an-body')), body_kn: nullable(val('an-body-kn')),
        starts_at: iso(val('an-start')), ends_at: iso(val('an-end')) };
      var req = a.announcement_id
        ? BW.adminApi('/api/admin/announcements/' + encodeURIComponent(a.announcement_id), { method: 'PUT', body: body })
        : BW.adminApi('/api/admin/announcements', { method: 'POST', body: Object.assign({ building_id: A.building }, body) });
      req.then(function () { ok(tr('admin.saved')); A.annEdit = null; tabOverview(); }, fail);
    });
    return form;
  }

  // ---------------------------------------------------------------- CSV import shared by staff and timetable (docs/04 §11.4)

  function csvBox(kind, header, templateRow, exportRows) {
    var box = el('section', { class: 'panel-card', 'aria-labelledby': kind + '-csv-title' }, [
      el('h2', { id: kind + '-csv-title', text: tr('admin.csv.title') }),
      el('p', { class: 'muted small', text: tr('admin.csv.lead', { cols: header.join(', ') }) }),
      el('div', { class: 'form-actions' }, [
        btn(tr('admin.csv.template'), { onclick: function () { download(kind + '-template.csv', BW.toCsv([header, templateRow])); } }, 'download'),
        btn(tr('admin.csv.export'), { onclick: function () { exportRows().then(function (rows) { download(kind + '-' + A.building + '.csv', BW.toCsv([header].concat(rows))); }, fail); } }, 'download'),
        el('label', { class: 'btn btn--secondary file-label' }, [BW.icon('upload'), el('span', { text: tr('admin.csv.import') }),
          el('input', { type: 'file', accept: '.csv,text/csv', 'aria-label': tr('admin.csv.import'), onchange: function (ev) {
            var f = ev.target.files && ev.target.files[0];
            if (!f) { return; }
            f.text().then(function (text) { A.csv[kind] = text; preview(kind, box); });
            ev.target.value = '';
          } })])
      ]),
      el('div', { id: kind + '-csv-preview' })
    ]);
    return box;
  }

  function preview(kind, box) {
    var host = box.querySelector('#' + kind + '-csv-preview');
    BW.clear(host);
    BW.adminApi('/api/admin/' + kind + '/import', { method: 'POST', body: { building_id: A.building, csv: A.csv[kind], mode: 'preview' }, timeoutMs: 20000 }).then(function (r) {
      host.appendChild(el('p', { text: tr('admin.csv.summary', { rows: BW.trn('admin.csv.valid', r.valid), i: r.invalid }) }));
      var table = el('table', { class: 'data-table csv-preview' }, [el('thead', null, el('tr', null, [el('th', { scope: 'col', text: tr('admin.csv.line') }), el('th', { scope: 'col', text: tr('admin.csv.row') })]))]);
      var body = el('tbody');
      r.rows.slice(0, 200).forEach(function (row) {
        var summary = row.ok
          ? (kind === 'staff' ? row.staff.full_name + ' → ' + nodeLabel(nodeOf(row.staff.node_code)) : dayName(row.entry.day_of_week) + ' ' + row.entry.start + '–' + row.entry.end + ' · ' + row.entry.title + ' → ' + nodeLabel(nodeOf(row.entry.node_code)))
          : row.errors.map(function (e) { return e.field + ': ' + e.rule; }).join('; ');
        body.appendChild(el('tr', null, [el('td', { text: String(row.line) }), el('td', { 'data-ok': row.ok ? 'true' : 'false', text: summary })]));
      });
      table.appendChild(body);
      host.appendChild(el('div', { class: 'table-wrap' }, table));
      if (r.valid && !r.invalid) {
        host.appendChild(el('div', { class: 'form-actions' }, [
          btn(BW.trn('admin.csv.commit', r.valid), { class: 'btn btn--primary', onclick: function () { commit(kind, false); } }, 'upload'),
          btn(BW.trn('admin.csv.replace', r.valid), { onclick: function () { confirm(tr('admin.csv.replace_q'), tr('admin.csv.replace_t'), true).then(function (y) { if (y) { commit(kind, true); } }); } }, 'undo')
        ]));
      } else if (r.invalid) {
        host.appendChild(el('p', { class: 'field__error', text: tr('admin.csv.fix') }));
      }
    }, fail);
  }

  function commit(kind, replace) {
    BW.adminApi('/api/admin/' + kind + '/import', { method: 'POST', body: { building_id: A.building, csv: A.csv[kind], mode: 'commit', replace: replace }, timeoutMs: 30000 }).then(function (r) {
      ok(tr('admin.csv.done', { rows: BW.trn('admin.csv.rows', r.imported), r: r.replaced }));
      A.csv[kind] = null;
      openTab(A.tab, false);
    }, fail);
  }

  // ---------------------------------------------------------------- 2 staff seating

  function tabStaff() {
    var p = panel('staff');
    BW.clear(p);
    var list = el('section', { class: 'panel-card', 'aria-labelledby': 'st-title' }, [el('h2', { id: 'st-title', text: tr('admin.st.title') })]);
    p.appendChild(el('div', { class: 'split' }, [list, staffForm()]));
    p.appendChild(csvBox('staff', STAFF_HEADER, ['Dr. Example Name', '', 'Assistant Professor', 'CSE', (roomOptions(STAFF_TYPES)[0] || [''])[0], 'Cubicle 1', 'nickname;initials'], function () {
      return BW.api(q('/api/staff'), { cache: 'no-store' }).then(function (r) {
        return r.staff.map(function (s) { return [s.full_name, s.full_name_kn, s.designation, s.department, s.node_code, s.seat_label, (s.aliases || []).join(';')]; });
      });
    }));
    BW.api(q('/api/staff'), { cache: 'no-store' }).then(function (r) {
      if (!r.staff.length) { list.appendChild(el('p', { class: 'list-empty', text: tr('admin.st.none') })); return; }
      var table = el('table', { class: 'data-table' }, [el('thead', null, el('tr', null, [
        el('th', { scope: 'col', text: tr('admin.st.name') }), el('th', { scope: 'col', text: tr('admin.st.designation') }), el('th', { scope: 'col', text: tr('admin.st.room') }), el('th', { scope: 'col', text: tr('admin.actions') })
      ]))]);
      var body = el('tbody');
      r.staff.forEach(function (s) {
        body.appendChild(el('tr', null, [
          el('td', null, [el('strong', { text: s.full_name }), s.full_name_kn ? el('div', { lang: 'kn', text: s.full_name_kn }) : null]),
          el('td', { text: [s.designation, s.department].filter(Boolean).join(' · ') || '–' }),
          el('td', { text: (kn() ? s.room_name_kn : s.room_name) + (s.seat_label ? ' · ' + s.seat_label : '') }),
          el('td', null, el('div', { class: 'row-actions' }, [
            btn(tr('admin.edit'), { 'aria-label': tr('admin.edit') + ' ' + s.full_name, onclick: function () { A.staffEdit = s; tabStaff(); } }, 'edit'),
            btn(tr('admin.delete'), { 'aria-label': tr('admin.delete') + ' ' + s.full_name, onclick: function () {
              confirm(tr('admin.st.delete_q'), s.full_name, true).then(function (yes) {
                if (yes) { BW.adminApi('/api/admin/staff/' + encodeURIComponent(s.staff_id), { method: 'DELETE' }).then(function () { ok(tr('admin.deleted')); tabStaff(); }, fail); }
              });
            } }, 'trash')
          ]))
        ]));
      });
      table.appendChild(body);
      list.appendChild(el('div', { class: 'table-wrap' }, table));
    }, fail);
  }

  function staffForm() {
    var s = A.staffEdit || {};
    var form = el('form', { class: 'panel-card', novalidate: true, 'aria-labelledby': 'stf-title' }, [
      el('h2', { id: 'stf-title', text: s.staff_id ? tr('admin.st.edit') : tr('admin.st.new') }),
      el('div', { class: 'form-grid' }, [
        field('st-name', tr('admin.st.name'), input('st-name', s.full_name, { maxlength: 120, required: true, autocomplete: 'off' })),
        field('st-name-kn', tr('admin.st.name_kn'), input('st-name-kn', s.full_name_kn, { maxlength: 160, lang: 'kn' })),
        field('st-desig', tr('admin.st.designation'), input('st-desig', s.designation, { maxlength: 120 })),
        field('st-dept', tr('admin.st.department'), input('st-dept', s.department, { maxlength: 80 })),
        field('st-room', tr('admin.st.room'), select('st-room', roomOptions(STAFF_TYPES), s.node_code)),
        field('st-seat', tr('admin.st.seat'), input('st-seat', s.seat_label, { maxlength: 60 })),
        field('st-alias', tr('admin.aliases'), input('st-alias', (s.aliases || []).join('; ')))
      ]),
      el('div', { class: 'form-actions' }, [
        el('button', { type: 'submit', class: 'btn btn--primary' }, [BW.icon('save'), el('span', { text: tr('admin.save') })]),
        s.staff_id ? btn(tr('common.cancel'), { onclick: function () { A.staffEdit = null; tabStaff(); } }) : null
      ])
    ]);
    form.addEventListener('submit', function (ev) {
      ev.preventDefault();
      var body = { node_code: val('st-room'), full_name: val('st-name'), full_name_kn: nullable(val('st-name-kn')), designation: nullable(val('st-desig')),
        department: nullable(val('st-dept')), seat_label: nullable(val('st-seat')), aliases: val('st-alias').split(';').map(function (x) { return x.trim(); }).filter(Boolean) };
      var req = s.staff_id ? BW.adminApi('/api/admin/staff/' + encodeURIComponent(s.staff_id), { method: 'PUT', body: body })
        : BW.adminApi('/api/admin/staff', { method: 'POST', body: Object.assign({ building_id: A.building }, body) });
      req.then(function () { ok(tr('admin.saved')); A.staffEdit = null; tabStaff(); }, fail);
    });
    return form;
  }

  // ---------------------------------------------------------------- 3 room details and aliases

  function tabRooms() {
    var p = panel('rooms');
    BW.clear(p);
    var listCard = el('section', { class: 'panel-card', 'aria-labelledby': 'rm-title' }, [el('h2', { id: 'rm-title', text: tr('admin.rm.title') }), el('p', { class: 'muted small', text: tr('admin.rm.lead') })]);
    var editCard = el('section', { class: 'panel-card', 'aria-labelledby': 'rme-title' });
    p.appendChild(el('div', { class: 'split' }, [listCard, editCard]));
    var filter = input('rm-filter', '', { type: 'search', class: 'input filter-input', placeholder: tr('admin.filter'), 'aria-label': tr('admin.filter') });
    listCard.appendChild(filter);
    var ul = el('ul', { class: 'type-list' });
    listCard.appendChild(ul);
    BW.api(q('/api/room-overrides'), { cache: 'no-store' }).then(function (r) {
      var over = {};
      r.overrides.forEach(function (o) { over[o.node_code] = o; });
      var rooms = A.payload.nodes.filter(function (n) { return ROOM_TYPES.indexOf(n.type) >= 0; }).sort(function (a, b) { return nodeLabel(a) < nodeLabel(b) ? -1 : 1; });
      var draw = function () {
        BW.clear(ul);
        var f = filter.value.trim().toLowerCase();
        rooms.filter(function (n) { return !f || nodeLabel(n).toLowerCase().indexOf(f) >= 0 || (over[n.code] && String(over[n.code].display_name || '').toLowerCase().indexOf(f) >= 0); })
          .forEach(function (n) {
            ul.appendChild(el('li', null, btn((over[n.code] && over[n.code].display_name) || nodeLabel(n), { class: 'btn btn--quiet', 'aria-pressed': A.roomSel === n.code ? 'true' : 'false', onclick: function () { A.roomSel = n.code; tabRooms(); } }, over[n.code] ? 'edit' : null)));
          });
      };
      filter.addEventListener('input', draw);
      draw();
      roomEditor(editCard, A.roomSel ? nodeOf(A.roomSel) : null, A.roomSel ? over[A.roomSel] : null);
    }, fail);
  }

  function roomEditor(host, n, o) {
    BW.clear(host);
    host.appendChild(el('h2', { id: 'rme-title', text: n ? nodeLabel(n) : tr('admin.rm.pick') }));
    if (!n) { return; }
    var d = o || {};
    host.appendChild(el('p', { class: 'muted small', text: tr('admin.rm.dataset', { name: n.name, kn: n.name_kn }) }));
    var form = el('form', { novalidate: true, class: 'form-grid' }, [
      field('rm-name', tr('admin.rm.display'), input('rm-name', d.display_name, { maxlength: 120 })),
      field('rm-name-kn', tr('admin.rm.display_kn'), input('rm-name-kn', d.display_name_kn, { maxlength: 200, lang: 'kn' })),
      field('rm-alias', tr('admin.aliases'), input('rm-alias', (d.aliases || []).join('; '))),
      field('rm-desc', tr('admin.rm.desc'), textarea('rm-desc', d.description, 3)),
      field('rm-desc-kn', tr('admin.rm.desc_kn'), textarea('rm-desc-kn', d.description_kn, 3)),
      el('div', { class: 'form-actions' }, [
        el('button', { type: 'submit', class: 'btn btn--primary' }, [BW.icon('save'), el('span', { text: tr('admin.save') })]),
        o ? btn(tr('admin.rm.reset'), { onclick: function () {
          BW.adminApi(q('/api/admin/room-overrides/' + encodeURIComponent(n.code)), { method: 'DELETE' }).then(function () { ok(tr('admin.deleted')); tabRooms(); }, fail);
        } }, 'undo') : null
      ])
    ]);
    form.addEventListener('submit', function (ev) {
      ev.preventDefault();
      var body = { display_name: nullable(val('rm-name')), display_name_kn: nullable(val('rm-name-kn')), description: nullable(val('rm-desc')), description_kn: nullable(val('rm-desc-kn')),
        aliases: val('rm-alias').split(';').map(function (x) { return x.trim(); }).filter(Boolean) };
      BW.adminApi(q('/api/admin/room-overrides/' + encodeURIComponent(n.code)), { method: 'PUT', body: body }).then(function () { ok(tr('admin.saved')); tabRooms(); }, fail);
    });
    host.appendChild(form);
  }

  // ---------------------------------------------------------------- 4 timetable

  function tabTimetable() {
    var p = panel('timetable');
    BW.clear(p);
    var week = el('section', { class: 'panel-card', 'aria-labelledby': 'tt-title' }, [el('h2', { id: 'tt-title', text: tr('admin.tt.title') })]);
    p.appendChild(el('div', { class: 'split' }, [week, ttForm()]));
    var cache = null;
    p.appendChild(csvBox('timetable', TT_HEADER, [(roomOptions(TT_TYPES)[0] || [''])[0], 'Mon', '09:00', '10:00', 'Data Structures', '', 'BCS304', '', '3rd sem A'], function () {
      return (cache ? Promise.resolve(cache) : BW.api(q('/api/timetable'), { cache: 'no-store' })).then(function (r) {
        return r.entries.filter(function (e) { return !e.is_sample; }).map(function (e) { return [e.node_code, String(e.day_of_week), e.start, e.end, e.title, e.title_kn, e.course_code, e.faculty, e.batch]; });
      });
    }));
    BW.api(q('/api/timetable'), { cache: 'no-store' }).then(function (r) {
      cache = r;
      if (!r.entries.length) { week.appendChild(el('p', { class: 'list-empty', text: tr('admin.tt.none') })); return; }
      if (r.entries.some(function (e) { return e.is_sample; })) { week.appendChild(el('p', { class: 'notice' }, [BW.icon('info'), el('span', { text: tr('admin.tt.sample_note') })])); }
      var grid = el('div', { class: 'week' });
      DAYS.forEach(function (d) {
        var col = el('div', { class: 'week__day' }, [el('h3', { text: dayName(d) })]);
        r.entries.filter(function (e) { return e.day_of_week === d; }).forEach(function (e) {
          col.appendChild(el('div', { class: 'week__slot' }, [
            el('strong', { text: e.start + '–' + e.end }),
            el('span', { text: (kn() && e.title_kn ? e.title_kn : e.title) + ' · ' + nodeLabel(nodeOf(e.node_code)) }),
            e.is_sample ? el('span', { class: 'tag tag--sample', text: tr('tt.sample') }) : null,
            el('div', { class: 'row-actions' }, [
              btn(tr('admin.edit'), { 'aria-label': tr('admin.edit') + ' ' + e.title + ' ' + e.start, onclick: function () { A.ttEdit = e; tabTimetable(); } }, 'edit'),
              btn(tr('admin.delete'), { 'aria-label': tr('admin.delete') + ' ' + e.title + ' ' + e.start, onclick: function () {
                confirm(tr('admin.tt.delete_q'), e.title + ' · ' + dayName(d) + ' ' + e.start, true).then(function (yes) {
                  if (yes) { BW.adminApi('/api/admin/timetable/' + encodeURIComponent(e.entry_id), { method: 'DELETE' }).then(function () { ok(tr('admin.deleted')); tabTimetable(); }, fail); }
                });
              } }, 'trash')
            ])
          ]));
        });
        grid.appendChild(col);
      });
      week.appendChild(grid);
    }, fail);
  }

  function ttForm() {
    var e = A.ttEdit || {};
    var form = el('form', { class: 'panel-card', novalidate: true, 'aria-labelledby': 'ttf-title' }, [
      el('h2', { id: 'ttf-title', text: e.entry_id ? tr('admin.tt.edit') : tr('admin.tt.new') }),
      el('div', { class: 'form-grid form-grid--2' }, [
        field('tt-room', tr('admin.st.room'), select('tt-room', roomOptions(TT_TYPES), e.node_code), true),
        field('tt-day', tr('admin.tt.day'), select('tt-day', DAYS.map(function (d) { return [String(d), dayName(d)]; }), e.day_of_week ? String(e.day_of_week) : '1')),
        field('tt-start', tr('admin.tt.start'), input('tt-start', e.start || '09:00', { type: 'time', step: 300 })),
        field('tt-end', tr('admin.tt.end'), input('tt-end', e.end || '10:00', { type: 'time', step: 300 })),
        field('tt-course', tr('admin.tt.course'), input('tt-course', e.course_code, { maxlength: 24 })),
        field('tt-title', tr('admin.tt.title_en'), input('tt-title', e.title, { maxlength: 120, required: true }), true),
        field('tt-title-kn', tr('admin.tt.title_kn'), input('tt-title-kn', e.title_kn, { maxlength: 160, lang: 'kn' }), true),
        field('tt-fac', tr('admin.tt.faculty'), input('tt-fac', e.faculty, { maxlength: 120 })),
        field('tt-batch', tr('admin.tt.batch'), input('tt-batch', e.batch, { maxlength: 60 }))
      ]),
      el('div', { class: 'form-actions' }, [
        el('button', { type: 'submit', class: 'btn btn--primary' }, [BW.icon('save'), el('span', { text: tr('admin.save') })]),
        e.entry_id ? btn(tr('common.cancel'), { onclick: function () { A.ttEdit = null; tabTimetable(); } }) : null
      ])
    ]);
    form.addEventListener('submit', function (ev) {
      ev.preventDefault();
      var body = { node_code: val('tt-room'), day_of_week: Number(val('tt-day')), start: val('tt-start'), end: val('tt-end'), title: val('tt-title'), title_kn: nullable(val('tt-title-kn')),
        course_code: nullable(val('tt-course')), faculty: nullable(val('tt-fac')), batch: nullable(val('tt-batch')) };
      var req = e.entry_id ? BW.adminApi('/api/admin/timetable/' + encodeURIComponent(e.entry_id), { method: 'PUT', body: body })
        : BW.adminApi('/api/admin/timetable', { method: 'POST', body: Object.assign({ building_id: A.building }, body) });
      req.then(function () { ok(tr('admin.saved')); A.ttEdit = null; tabTimetable(); }, fail);
    });
    return form;
  }

  // ---------------------------------------------------------------- floor maps for assets and live command

  function floorPicker(current, onPick) {
    return el('div', { class: 'mapbox__floors', role: 'group', 'aria-label': tr('floor.pills') }, floorsSorted().map(function (f) {
      return btn(f.short_label, { class: 'btn ' + (f.floor_code === current ? 'btn--primary' : 'btn--secondary'), 'aria-pressed': f.floor_code === current ? 'true' : 'false', onclick: function () { onPick(f.floor_code); } });
    }));
  }
  function defaultFloor() { var f = A.payload.floors.filter(function (x) { return x.floor_code === A.payload.building.default_floor; })[0]; return f ? f.floor_code : floorsSorted()[0].floor_code; }
  function mapSvg(floor, suffix) { return BW.buildFloorSVG(A.payload, floor, { detail: 'mini', suffix: suffix, lang: BW.lang }); }
  function toPlan(svg, ev) {
    var pt = svg.createSVGPoint();
    pt.x = ev.clientX; pt.y = ev.clientY;
    var p = pt.matrixTransform(svg.getScreenCTM().inverse());
    return [Math.round(p.x * 100) / 100, Math.round(p.y * 100) / 100];
  }
  var ASSET_ICON = { EXTINGUISHER: 'extinguisher', HOSE_REEL: 'hose', FIRST_AID: 'first-aid' };
  function unitScale() { var vb = A.payload.building.viewbox; return Math.max(vb[2], vb[3]) / 100; }
  function assetPin(a, selected) {
    var r = 1.6 * unitScale();
    var g = BW.svg('g', { class: 'pin', transform: 'translate(' + a.x + ' ' + a.y + ')', tabindex: 0, role: 'button', 'data-asset': a.asset_id, 'aria-label': tr('asset.' + a.asset_type) + ': ' + (kn() && a.label_kn ? a.label_kn : a.label_en) });
    g.appendChild(BW.svg('circle', { class: 'pin__ring', r: r, fill: '#FFFFFF', stroke: a.asset_type === 'FIRST_AID' ? '#15803D' : '#DC2626', 'stroke-width': selected ? r * 0.35 : r * 0.2 }));
    g.appendChild(BW.svg('use', { href: '#i-' + ASSET_ICON[a.asset_type], x: -r * 0.65, y: -r * 0.65, width: r * 1.3, height: r * 1.3, fill: 'none', stroke: '#0F172A', 'stroke-width': 1.8, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' }));
    g.appendChild(BW.svg('title', null, tr('asset.' + a.asset_type) + ' — ' + (kn() && a.label_kn ? a.label_kn : a.label_en)));
    return g;
  }

  // ---------------------------------------------------------------- 5 safety assets

  function tabAssets() {
    var p = panel('assets');
    BW.clear(p);
    A.assetFloor = A.assetFloor || defaultFloor();
    var mapCard = el('section', { class: 'panel-card', 'aria-labelledby': 'sa-title' }, [el('h2', { id: 'sa-title', text: tr('admin.sa.title') }), el('p', { class: 'muted small', text: tr('admin.sa.lead') })]);
    var side = el('section', { class: 'panel-card', 'aria-labelledby': 'saf-title' });
    p.appendChild(el('div', { class: 'split' }, [mapCard, side]));
    BW.api(q('/api/safety-assets'), { cache: 'no-store' }).then(function (r) {
      var sel = A.saSel ? r.assets.filter(function (a) { return a.asset_id === A.saSel; })[0] : null;
      mapCard.appendChild(floorPicker(A.assetFloor, function (f) { A.assetFloor = f; A.saSel = null; tabAssets(); }));
      var box = el('div', { class: 'mapbox' });
      var svg = mapSvg(A.assetFloor, 'sa');
      var layer = svg.__layers.markers;
      var pending = null;
      r.assets.filter(function (a) { return a.floor_code === A.assetFloor; }).forEach(function (a) { layer.appendChild(assetPin(a, sel && sel.asset_id === a.asset_id)); });
      box.appendChild(svg);
      mapCard.appendChild(box);
      var save = function (a, patch) { BW.adminApi('/api/admin/safety-assets/' + encodeURIComponent(a.asset_id), { method: 'PUT', body: patch }).then(function () { ok(tr('admin.saved')); A.saSel = a.asset_id; tabAssets(); }, fail); };
      svg.addEventListener('pointerdown', function (ev) {
        var g = ev.target.closest('[data-asset]');
        if (g) { pending = { id: g.getAttribute('data-asset'), g: g, moved: false }; g.setAttribute('data-dragging', 'true'); svg.setPointerCapture(ev.pointerId); return; }
        var pt = toPlan(svg, ev);
        A.saNew = { x: pt[0], y: pt[1] };
        A.saSel = null;
        assetForm(side, null, r.assets);
      });
      svg.addEventListener('pointermove', function (ev) {
        if (!pending) { return; }
        var pt = toPlan(svg, ev);
        pending.moved = true;
        pending.pt = pt;
        pending.g.setAttribute('transform', 'translate(' + pt[0] + ' ' + pt[1] + ')');
      });
      svg.addEventListener('pointerup', function () {
        if (!pending) { return; }
        var a = r.assets.filter(function (x) { return x.asset_id === pending.id; })[0];
        if (pending.moved && pending.pt) { save(a, { x: pending.pt[0], y: pending.pt[1] }); } else { A.saSel = a.asset_id; tabAssets(); }
        pending = null;
      });
      svg.addEventListener('keydown', function (ev) {
        var g = ev.target.closest && ev.target.closest('[data-asset]');
        if (!g) { return; }
        var a = r.assets.filter(function (x) { return x.asset_id === g.getAttribute('data-asset'); })[0];
        var step = ev.shiftKey ? 25 : 5;
        var d = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }[ev.key];
        if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); A.saSel = a.asset_id; tabAssets(); return; }
        if (!d) { return; }
        ev.preventDefault();
        save(a, { x: Math.round((a.x + d[0]) * 100) / 100, y: Math.round((a.y + d[1]) * 100) / 100 });
      });
      var list = el('ul', { class: 'type-list' });
      r.assets.filter(function (a) { return a.floor_code === A.assetFloor; }).forEach(function (a) {
        list.appendChild(el('li', null, btn(tr('asset.' + a.asset_type) + ' — ' + (kn() && a.label_kn ? a.label_kn : a.label_en), { class: 'btn btn--quiet', onclick: function () { A.saSel = a.asset_id; tabAssets(); } }, ASSET_ICON[a.asset_type])));
      });
      mapCard.appendChild(list);
      assetForm(side, sel, r.assets);
    }, fail);
  }

  function assetForm(host, a, all) {
    BW.clear(host);
    var d = a || A.saNew || {};
    host.appendChild(el('h2', { id: 'saf-title', text: a ? tr('admin.sa.edit') : tr('admin.sa.new') }));
    if (!a && !A.saNew) { host.appendChild(el('p', { class: 'muted', text: tr('admin.sa.place') })); return; }
    var form = el('form', { novalidate: true, class: 'form-grid' }, [
      field('sa-type', tr('admin.sa.type'), select('sa-type', [['EXTINGUISHER', tr('asset.EXTINGUISHER')], ['HOSE_REEL', tr('asset.HOSE_REEL')], ['FIRST_AID', tr('asset.FIRST_AID')]], d.asset_type || 'EXTINGUISHER')),
      field('sa-label', tr('admin.sa.label'), input('sa-label', d.label_en, { maxlength: 120 })),
      field('sa-label-kn', tr('admin.sa.label_kn'), input('sa-label-kn', d.label_kn, { maxlength: 200, lang: 'kn' })),
      field('sa-status', tr('admin.sa.status'), select('sa-status', [['PENDING_SURVEY', tr('asset.pending')], ['VERIFIED', tr('asset.verified')]], d.survey_status || 'PENDING_SURVEY')),
      field('sa-note', tr('admin.sa.note'), input('sa-note', d.note, { maxlength: 200 })),
      el('p', { class: 'muted small', text: tr('admin.sa.at', { x: Math.round(d.x), y: Math.round(d.y), f: A.assetFloor }) }),
      el('div', { class: 'form-actions' }, [
        el('button', { type: 'submit', class: 'btn btn--primary' }, [BW.icon('save'), el('span', { text: tr('admin.save') })]),
        a ? btn(tr('admin.delete'), { onclick: function () {
          confirm(tr('admin.sa.delete_q'), a.label_en, true).then(function (yes) {
            if (yes) { BW.adminApi('/api/admin/safety-assets/' + encodeURIComponent(a.asset_id), { method: 'DELETE' }).then(function () { ok(tr('admin.deleted')); A.saSel = null; tabAssets(); }, fail); }
          });
        } }, 'trash') : null
      ])
    ]);
    form.addEventListener('submit', function (ev) {
      ev.preventDefault();
      var body = { asset_type: val('sa-type'), label_en: val('sa-label'), label_kn: nullable(val('sa-label-kn')), survey_status: val('sa-status'), note: nullable(val('sa-note')) };
      var req = a ? BW.adminApi('/api/admin/safety-assets/' + encodeURIComponent(a.asset_id), { method: 'PUT', body: body })
        : BW.adminApi('/api/admin/safety-assets', { method: 'POST', body: Object.assign({ building_id: A.building, floor_code: A.assetFloor, x: d.x, y: d.y }, body) });
      req.then(function (res) { ok(tr('admin.saved')); A.saNew = null; A.saSel = (res.asset || {}).asset_id || null; tabAssets(); }, fail);
    });
    host.appendChild(form);
  }

  // ---------------------------------------------------------------- 6 knowledge base

  function tabKb() {
    var p = panel('kb');
    BW.clear(p);
    var list = el('section', { class: 'panel-card', 'aria-labelledby': 'kb-title' }, [el('h2', { id: 'kb-title', text: tr('admin.kb.title') }), el('p', { class: 'muted small', text: tr('admin.kb.lead') })]);
    var editor = el('section', { class: 'panel-card', 'aria-labelledby': 'kbe-title' });
    p.appendChild(el('div', { class: 'split' }, [list, editor]));
    BW.api('/api/knowledge', { cache: 'no-store' }).then(function (kb) {
      var ul = el('ul', { class: 'sos-list' });
      kb.entries.forEach(function (e) {
        var src = kb.provenance[e.source] || {};
        ul.appendChild(el('li', { class: 'panel-card' }, [
          el('div', { class: 'row row--between' }, [el('strong', { text: kn() ? e.title_kn : e.title_en }), btn(tr('admin.edit'), { 'aria-label': tr('admin.edit') + ' ' + e.title_en, onclick: function () { A.kbEdit = e.id; tabKb(); } }, 'edit')]),
          el('div', { class: 'kb-source' }, [
            el('span', { class: 'tag', text: e.source + ' · ' + (src.status === 'VERIFIED' ? tr('admin.kb.verified') : tr('admin.kb.pending')) }),
            e.edited ? el('span', { class: 'tag tag--sample', text: tr('admin.kb.edited', { by: e.edited.by }) }) : null
          ])
        ]));
      });
      list.appendChild(ul);
      kbEditor(editor, kb.entries.filter(function (e) { return e.id === A.kbEdit; })[0]);
    }, fail);
  }

  function kbEditor(host, e) {
    BW.clear(host);
    host.appendChild(el('h2', { id: 'kbe-title', text: e ? e.title_en : tr('admin.kb.pick') }));
    if (!e) { return; }
    host.appendChild(el('p', { class: 'muted small', text: tr('admin.kb.locked', { s: e.source }) }));
    var form = el('form', { novalidate: true, class: 'form-grid' }, [
      field('kb-t', tr('admin.kb.t_en'), input('kb-t', e.title_en, { maxlength: 120 })),
      field('kb-t-kn', tr('admin.kb.t_kn'), input('kb-t-kn', e.title_kn, { maxlength: 120, lang: 'kn' })),
      field('kb-a', tr('admin.kb.a_en'), textarea('kb-a', e.answer_en, 4)),
      field('kb-a-kn', tr('admin.kb.a_kn'), textarea('kb-a-kn', e.answer_kn, 4)),
      el('div', { class: 'form-actions' }, [
        el('button', { type: 'submit', class: 'btn btn--primary' }, [BW.icon('save'), el('span', { text: tr('admin.save') })]),
        e.edited ? btn(tr('admin.kb.revert'), { onclick: function () {
          BW.adminApi('/api/admin/knowledge/' + encodeURIComponent(e.id), { method: 'DELETE' }).then(function () { ok(tr('admin.kb.reverted')); tabKb(); }, fail);
        } }, 'undo') : null
      ])
    ]);
    form.addEventListener('submit', function (ev) {
      ev.preventDefault();
      BW.adminApi('/api/admin/knowledge/' + encodeURIComponent(e.id), { method: 'PUT', body: { title_en: val('kb-t'), title_kn: val('kb-t-kn'), answer_en: val('kb-a'), answer_kn: val('kb-a-kn') } })
        .then(function () { ok(tr('admin.saved')); tabKb(); }, fail);
    });
    host.appendChild(form);
  }

  // ---------------------------------------------------------------- 7 live command: hazards, CCTV, visual SOS map

  function tabLive() {
    var p = panel('live');
    BW.clear(p);
    A.liveFloor = A.liveFloor || defaultFloor();
    var mapCard = el('section', { class: 'panel-card', 'aria-labelledby': 'lv-title' }, [el('h2', { id: 'lv-title', text: tr('admin.lv.title') })]);
    var side = el('div', { class: 'stack-4' });
    p.appendChild(el('div', { class: 'split' }, [mapCard, side]));
    mapCard.appendChild(floorPicker(A.liveFloor, function (f) { A.liveFloor = f; tabLive(); }));
    var box = el('div', { class: 'mapbox' });
    var svg = mapSvg(A.liveFloor, 'lv');
    box.appendChild(svg);
    mapCard.appendChild(box);
    var sosCard = el('section', { class: 'panel-card', 'aria-labelledby': 'sos-title' }, [el('h2', { id: 'sos-title', text: tr('admin.lv.sos') })]);
    var sosList = el('ul', { class: 'sos-list', 'aria-live': 'polite' });
    sosCard.appendChild(sosList);
    var hazCard = el('section', { class: 'panel-card', 'aria-labelledby': 'hz-title' }, [el('h2', { id: 'hz-title', text: tr('admin.lv.hazards') })]);
    var feedCard = el('section', { class: 'panel-card', 'aria-labelledby': 'fd-title' }, [el('h2', { id: 'fd-title', text: tr('admin.lv.cctv') })]);
    side.appendChild(sosCard);
    side.appendChild(hazCard);
    side.appendChild(feedCard);
    var presets = A.payload.building.hazard_presets || [];
    var hazRow = el('div', { class: 'hazard-presets' });
    presets.forEach(function (pr) {
      hazRow.appendChild(btn(kn() ? pr.label_kn : pr.label_en, { onclick: function () {
        var targets = pr.edges.concat(pr.nodes).join(', ');
        confirm(tr('admin.lv.hz_q', { name: pr.label_en }), tr('admin.lv.hz_t', { targets: targets, b: A.building }), true).then(function (yes) {
          if (!yes) { return; }
          var hazards = pr.edges.map(function (c) { return { target_kind: 'EDGE', target_code: c, hazard_type: pr.hazard_type, preset_code: pr.code }; })
            .concat(pr.nodes.map(function (c) { return { target_kind: 'NODE', target_code: c, hazard_type: pr.hazard_type, preset_code: pr.code }; }));
          BW.adminApi('/api/hazards', { method: 'PUT', body: { building_id: A.building, hazards: hazards } }).then(function () { ok(tr('admin.lv.hz_set')); refresh(); }, fail);
        });
      } }, pr.hazard_type === 'FIRE' ? 'fire' : pr.hazard_type === 'SMOKE' ? 'smoke' : 'blocked'));
    });
    hazRow.appendChild(btn(tr('admin.lv.clear'), { class: 'btn btn--danger', onclick: function () {
      confirm(tr('admin.lv.clear_q'), tr('admin.lv.clear_t', { b: A.building }), true).then(function (yes) {
        if (yes) { BW.adminApi(q('/api/hazards'), { method: 'DELETE' }).then(function () { ok(tr('admin.lv.cleared')); refresh(); }, fail); }
      });
    } }, 'close'));
    hazCard.appendChild(hazRow);
    var hazState = el('p', { class: 'muted small', 'aria-live': 'polite' });
    hazCard.appendChild(hazState);
    A.payload.cctv_feeds.forEach(function (f) {
      var id = 'fd-' + f.feed_code;
      var range = el('input', { id: id, type: 'range', min: 0, max: 100, step: 5, value: 0, class: 'input', 'aria-valuetext': '0%' });
      range.addEventListener('change', function () {
        BW.adminApi('/api/cctv/' + encodeURIComponent(f.feed_code), { method: 'PUT', body: { crowd_density: Number(range.value) / 100, source: 'MANUAL' } }).then(function () { ok(tr('admin.saved')); refresh(); }, fail);
      });
      feedCard.appendChild(el('div', { class: 'feed-row' }, [el('label', { for: id, text: f.feed_code + ' · ' + (kn() && f.name_kn ? f.name_kn : f.name) }), range]));
    });
    if (!A.payload.cctv_feeds.length) { feedCard.appendChild(el('p', { class: 'list-empty', text: tr('dash.l.no_cctv') })); }

    function drawSos(alerts) {
      var layer = svg.__layers.markers;
      BW.clear(layer);
      var r = 1.8 * unitScale();
      alerts.filter(function (a) { return a.floor_code === A.liveFloor; }).forEach(function (a) {
        var open = a.status === 'OPEN';
        var g = BW.svg('g', { transform: 'translate(' + a.x + ' ' + a.y + ')', 'data-sos': a.reference });
        if (open) { g.appendChild(BW.svg('circle', { class: 'sos-pin__pulse', r: r, fill: '#DC2626', 'fill-opacity': 0.35 })); }
        g.appendChild(BW.svg('circle', { r: r * 0.7, fill: open ? '#DC2626' : '#D97706', stroke: '#FFFFFF', 'stroke-width': r * 0.2 }));
        g.appendChild(BW.svg('title', null, a.reference));
        layer.appendChild(g);
      });
      BW.clear(sosList);
      if (!alerts.length) { sosList.appendChild(el('li', { class: 'list-empty', text: tr('admin.lv.no_sos') })); return; }
      alerts.forEach(function (a) {
        var n = nodeOf(a.node_code);
        var mins = Math.max(0, Math.floor((Date.now() - Date.parse(a.created_at)) / 60000));
        var change = function (status) {
          confirm(tr('admin.lv.sos_q', { s: tr('sos.status.' + status) }), a.reference + ' · ' + nodeLabel(n), status !== 'ACKNOWLEDGED').then(function (yes) {
            if (yes) { BW.adminApi('/api/rescue-alerts/' + encodeURIComponent(a.reference), { method: 'PATCH', body: { status: status } }).then(function () { ok(tr('admin.saved')); refresh(); }, fail); }
          });
        };
        sosList.appendChild(el('li', { class: 'sos-item', 'data-status': a.status }, [
          el('div', { class: 'sos-item__head' }, [el('span', { class: 'sos-item__ref', text: a.reference }), el('span', { class: 'tabular', text: tr('admin.lv.age', { m: mins }) })]),
          el('p', { text: nodeLabel(n) + ' · ' + a.floor_code + ' · ' + BW.trn('admin.lv.people', a.people_count) + (a.needs.length ? ' · ' + a.needs.join(', ') : '') }),
          a.message ? el('p', { class: 'small', text: a.message }) : null,
          el('div', { class: 'row-actions' }, [
            a.status === 'OPEN' ? btn(tr('admin.lv.ack'), { class: 'btn btn--primary', onclick: function () { change('ACKNOWLEDGED'); } }, 'check') : null,
            btn(tr('admin.lv.resolve'), { onclick: function () { change('RESOLVED'); } }, 'check'),
            btn(tr('admin.lv.cancel'), { onclick: function () { change('CANCELLED'); } }, 'close')
          ])
        ]));
      });
    }
    function refresh() {
      BW.adminApi(q('/api/rescue-alerts') + '&status=OPEN,ACKNOWLEDGED&limit=50').then(function (r) { drawSos(r.alerts || []); }, fail);
      BW.api(q('/api/status'), { cache: 'no-store' }).then(function (st) {
        hazState.textContent = st.hazards && st.hazards.length ? BW.trn('admin.lv.active', st.hazards.length) : tr('admin.lv.none');
        (st.feeds || []).forEach(function (f) { var r = $('fd-' + f.feed_code); if (r && document.activeElement !== r) { r.value = Math.round((f.crowd_density || 0) * 100); r.setAttribute('aria-valuetext', r.value + '%'); } });
      }, function () { return null; });
    }
    refresh();
    A.timers.push(window.setInterval(refresh, 5000));
  }

  // ---------------------------------------------------------------- 8 Map Studio (public/studio.js)

  function tabStudio() {
    var p = panel('studio');
    BW.clear(p);
    if (!window.MapStudio) { p.appendChild(el('p', { class: 'field__error', text: tr('common.network_error') })); return; }
    window.MapStudio.mount(p, {
      building: A.building, payload: A.payload, buildings: A.buildings,
      onPublished: function () { BW.loadBuildings(true).then(function (r) { A.buildings = r.buildings; renderBuildingSelect(); }); }
    });
  }

  // ---------------------------------------------------------------- boot

  function start() {
    var params = new URLSearchParams(location.search);
    var want = params.get('tab');
    if (want && document.getElementById('tab-' + want)) { A.tab = want; }
    return BW.loadBuildings(true).then(function (r) {
      A.buildings = r.buildings;
      var b = params.get('building');
      A.building = A.buildings.some(function (x) { return x.building_id === b; }) ? b : r.default_building_id;
      renderBuildingSelect();
      showConsole(true);
      return loadBuilding(A.building);
    }, fail);
  }

  BW.ready(function () {
    bindTabs();
    $('signin-form').addEventListener('submit', function (ev) {
      ev.preventDefault();
      $('signin-error').hidden = true;
      var key = $('signin-key').value.trim();
      if (!key) { var e = $('signin-error'); e.textContent = tr('admin.signin.need'); e.hidden = false; return; }
      $('signin-submit').disabled = true;
      verify(key, $('signin-actor').value.trim()).then(function (good) {
        $('signin-submit').disabled = false;
        if (good) { $('signin-key').value = ''; start(); }
      });
    });
    $('signout').addEventListener('click', function () { signOut(null); });
    $('admin-building').addEventListener('change', function (ev) { loadBuilding(ev.target.value); });
    document.addEventListener('bw:lang', function () { renderBuildingSelect(); if (!$('console').hidden && A.payload) { openTab(A.tab, false); } });
    if (BW.adminKey()) {
      BW.adminApi('/api/admin/verify', { timeoutMs: 8000 }).then(start, function () { BW.setAdminSession(null, null); showConsole(false); });
    } else {
      showConsole(false);
    }
  });
}());
