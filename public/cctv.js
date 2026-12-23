/*
 * CCTV & Hazards (docs/06 §6–§7, docs/05 §7.3.4, §7.3.12).
 * CctvLogic: UMD, pure helpers tested in Node (tests/client-logic.test.js).
 * CctvDrawer: browser-only drawer with the webcam people counter, camera zones, hazards, live control and rescue queue.
 */
(function (root, factory) {
  'use strict';
  var api = factory();
  if (typeof module === 'object' && module.exports) { module.exports = api; } else { root.CctvLogic = api; }
}(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var EPS = 1e-9;

  function round2(x) { return Math.round(x * 100) / 100; }

  // Exponential moving average of the people count (§6.4).
  function ema(prev, n, alpha) {
    var a = alpha === undefined ? 0.3 : alpha;
    return prev === null || prev === undefined ? n : a * n + (1 - a) * prev;
  }

  function clampSaturation(saturation) {
    var v = Number(saturation);
    if (!isFinite(v)) { v = 5; }
    return Math.min(20, Math.max(2, v));
  }

  function densityFromCount(s, saturation) {
    return round2(Math.min(1, Math.max(0, Number(s) || 0) / clampSaturation(saturation)));
  }

  // A value leaves the device only when it moved by ≥ 0.05 and 2 s have passed (§6.6).
  function shouldPublish(lastRho, rho, lastAt, now) {
    if (lastAt === null || lastAt === undefined) { return true; }
    return Math.abs(rho - lastRho) >= 0.05 - EPS && now - lastAt >= 2000;
  }

  function nextDelay(avgMs, backend) {
    if (backend === 'cpu') { return 1000; }
    return avgMs > 400 ? 500 : 200;
  }

  function keepPerson(det) { return !!det && det.class === 'person' && det.score >= 0.55; }

  // Smoke-spread waves (docs/06 §9.3): wave 1 is the seed segment; wave k holds every segment not listed yet that
  // shares an end node with a segment of wave k - 1, sorted by code.
  function smokeWaves(payload, seedEdge, waves) {
    var edges = (payload && payload.edges) || [];
    var byNode = {};
    edges.forEach(function (e) { [e.from, e.to].forEach(function (n) { (byNode[n] = byNode[n] || []).push(e); }); });
    var seed = edges.filter(function (e) { return e.code === seedEdge; })[0];
    if (!seed) { return []; }
    var seen = {};
    seen[seed.code] = true;
    var out = [[seed.code]];
    var front = [seed];
    for (var k = 1; k < (waves || 4); k++) {
      var next = [];
      front.forEach(function (e) {
        [e.from, e.to].forEach(function (n) {
          (byNode[n] || []).forEach(function (x) { if (!seen[x.code]) { seen[x.code] = true; next.push(x); } });
        });
      });
      if (!next.length) { break; }
      next.sort(function (a, b) { return a.code < b.code ? -1 : a.code > b.code ? 1 : 0; });
      out.push(next.map(function (x) { return x.code; }));
      front = next;
    }
    return out;
  }

  return { ema: ema, densityFromCount: densityFromCount, shouldPublish: shouldPublish, nextDelay: nextDelay, keepPerson: keepPerson, smokeWaves: smokeWaves };
}));

(function () {
  'use strict';
  if (typeof window === 'undefined' || typeof document === 'undefined') { return; }
  var BW = window.BW;
  var L = window.CctvLogic;
  var R = window.WayfindingRouter;
  if (!BW || !L || !R) { return; }

  var KEY_STORE = 'bw.adminKey';
  var host = null;
  var D = {
    el: null, built: false, opener: null, verified: false, editing: false, hazardType: 'BLOCKED', filter: '',
    staged: null, alerts: [], alertsTimer: 0, sliderTimers: {}, liveTimers: {}, liveLastAt: {}, adminMsg: null
  };
  var cam = {
    running: false, starting: false, model: null, stream: null, feed: 'CAM-01', s: null, n: 0, rho: 0, lastPubRho: null, lastPubAt: null,
    timer: 0, times: [], delay: 200, backend: 'webgl', snapshot: null, hiddenAt: null, hiddenTimer: 0, liveRejected: false,
    lastAria: 0, status: '', error: null, scope: 'simulation'
  };

  function tr(key, vars) { return BW.tr(key, vars); }
  function S() { return host.state(); }
  function $(id) { return document.getElementById(id); }
  function payload() { return S().payload; }
  function edgeOf(code) { var p = payload(); for (var i = 0; i < p.edges.length; i++) { if (p.edges[i].code === code) { return p.edges[i]; } } return null; }
  function nodeOf(code) { var p = payload(); for (var i = 0; i < p.nodes.length; i++) { if (p.nodes[i].code === code) { return p.nodes[i]; } } return null; }
  function feedOf(code) { return payload().cctv_feeds.filter(function (f) { return f.feed_code === code; })[0] || null; }
  function adminKey() { return sessionGet(KEY_STORE); }
  function sessionGet(k) { try { return window.sessionStorage.getItem(k); } catch (err) { return null; } }
  function sessionSet(k, v) { try { if (v === null) { window.sessionStorage.removeItem(k); } else { window.sessionStorage.setItem(k, v); } } catch (err) { return; } }
  function scope() { return S().scope; }
  function btn(label, attrs, icon) {
    return BW.el('button', Object.assign({ type: 'button', class: 'btn btn--secondary' }, attrs || {}), [icon ? BW.icon(icon) : null, BW.el('span', { text: label })]);
  }
  function adminApi(path, opts) {
    var o = Object.assign({}, opts || {});
    o.headers = Object.assign({ 'X-Admin-Key': adminKey() || '' }, o.headers || {});
    return BW.api(path, o);
  }
  function pct(rho) { return Math.round((Number(rho) || 0) * 100); }
  function feedLabel(f) { return BW.lang === 'kn' && f.name_kn ? f.name_kn : f.name; }

  // ---------------------------------------------------------------- hazard sets per scope

  function liveSet() {
    var live = S().live;
    var types = {}; var presets = {};
    (live.hazards || []).forEach(function (h) { types[h.target_code] = h.hazard_type; presets[h.target_code] = h.preset_code || null; });
    return { edges: (live.blocked_edges || []).slice(), nodes: (live.blocked_nodes || []).slice(), types: types, presets: presets };
  }

  function currentSet() {
    if (scope() === 'live') {
      if (!D.staged) { D.staged = liveSet(); }
      return D.staged;
    }
    var sim = S().sim;
    return { edges: sim.blocked_edges.slice(), nodes: sim.blocked_nodes.slice(), types: Object.assign({}, sim.types || {}), presets: {} };
  }

  function isNodeCode(code) { return !!nodeOf(code); }
  function isBlocked(set, code) { return (isNodeCode(code) ? set.nodes : set.edges).indexOf(code) >= 0; }

  function writeSet(set) {
    if (scope() === 'live') { D.staged = set; renderHazards(); return; }
    host.setSim({ blocked_edges: set.edges.slice().sort(), blocked_nodes: set.nodes.slice().sort(), types: set.types });
  }

  function cloneSet(set) {
    return { edges: set.edges.slice(), nodes: set.nodes.slice(), types: Object.assign({}, set.types), presets: Object.assign({}, set.presets || {}) };
  }

  function applyToggle(codes, type, presetCode) {
    var set = cloneSet(currentSet());
    var all = codes.every(function (c) { return isBlocked(set, c); });
    codes.forEach(function (c) {
      var list = isNodeCode(c) ? set.nodes : set.edges;
      var i = list.indexOf(c);
      if (all) {
        if (i >= 0) { list.splice(i, 1); }
        delete set.types[c];
        if (set.presets) { delete set.presets[c]; }
      } else if (i < 0) {
        list.push(c);
        var e = edgeOf(c);
        set.types[c] = e && e.type === 'LIFT' ? 'OUT_OF_SERVICE' : type;
        if (set.presets) { set.presets[c] = presetCode || null; }
      }
    });
    return { set: set, blocked: !all };
  }

  function toggleTarget(codes, name, type, presetCode) {
    var before = cloneSet(currentSet());
    var r = applyToggle(codes, type || D.hazardType, presetCode);
    writeSet(r.set);
    BW.toast(tr(r.blocked ? 'hazard.blocked_toast' : 'hazard.unblocked_toast', { name: name }), {
      severity: r.blocked ? 'warning' : 'info', timeoutMs: 5000,
      action: { label: tr('common.undo'), onClick: function () { writeSet(before); } }
    });
  }

  function unpublishedCount() {
    if (scope() !== 'live' || !D.staged) { return 0; }
    var live = liveSet();
    var n = 0;
    var diff = function (a, b) { return a.filter(function (c) { return b.indexOf(c) < 0; }).length; };
    n += diff(D.staged.edges, live.edges) + diff(live.edges, D.staged.edges) + diff(D.staged.nodes, live.nodes) + diff(live.nodes, D.staged.nodes);
    D.staged.edges.concat(D.staged.nodes).forEach(function (c) {
      if ((live.edges.indexOf(c) >= 0 || live.nodes.indexOf(c) >= 0) && live.types[c] && D.staged.types[c] && live.types[c] !== D.staged.types[c]) { n++; }
    });
    return n;
  }

  function publishStaged() {
    var set = D.staged;
    if (!set) { return Promise.resolve(false); }
    var hazards = set.edges.map(function (c) { return { target_kind: 'EDGE', target_code: c, hazard_type: set.types[c] || 'BLOCKED', preset_code: (set.presets || {})[c] || null, note: '' }; })
      .concat(set.nodes.map(function (c) { return { target_kind: 'NODE', target_code: c, hazard_type: set.types[c] || 'BLOCKED', preset_code: (set.presets || {})[c] || null, note: '' }; }));
    return adminApi('/api/hazards', { method: 'PUT', body: { building_id: S().building_id, hazards: hazards }, timeoutMs: 10000 }).then(function (status) {
      D.staged = null;
      BW.toast(tr('hazard.published', { v: status.state_version }), { severity: 'success' });
      host.refreshStatus();
      renderHazards();
      return true;
    }, function (err) {
      if (err.status === 503) { BW.toast(tr('hazard.not_saved'), { severity: 'danger' }); }
      else if (err.status === 401) { BW.toast(tr('admin.invalid'), { severity: 'danger' }); }
      else { BW.toast(tr('admin.network'), { severity: 'danger' }); }
      return false;
    });
  }

  function confirmPublish() {
    var n = unpublishedCount();
    return BW.confirmDialog({
      title: tr('hazard.publish_title'), text: tr('hazard.publish_text', { n: n }), escValue: null, returnFocus: document.activeElement,
      buttons: [{ label: tr('common.cancel'), value: null, className: 'btn--secondary', autofocus: true }, { label: tr('hazard.publish'), value: 'yes', className: 'btn--danger' }]
    }).then(function (v) { return v === 'yes' ? publishStaged() : false; });
  }

  // Leaving edit mode never discards staged live changes silently (§7.3.4).
  function leaveEdit() {
    if (scope() === 'live' && unpublishedCount() > 0) {
      return BW.confirmDialog({
        title: tr('hazard.leave_title'), text: tr('hazard.leave_text'), escValue: 'keep', returnFocus: document.activeElement,
        buttons: [
          { label: tr('hazard.keep'), value: 'keep', className: 'btn--secondary', autofocus: true },
          { label: tr('hazard.discard'), value: 'discard', className: 'btn--secondary' },
          { label: tr('hazard.publish'), value: 'publish', className: 'btn--danger' }
        ]
      }).then(function (v) {
        if (v === 'keep') { return false; }
        if (v === 'discard') { D.staged = null; setEditing(false); return true; }
        return confirmPublish().then(function (ok) { if (ok) { setEditing(false); } return ok; });
      });
    }
    setEditing(false);
    return Promise.resolve(true);
  }

  function setEditing(on) {
    D.editing = !!on;
    host.setEditHazards(D.editing);
    if (D.el) { D.el.setAttribute('data-edit', D.editing ? 'true' : 'false'); }
    var sw = $('hz-edit');
    if (sw) { sw.checked = D.editing; }
    renderStrip();
  }

  // ---------------------------------------------------------------- drawer shell

  function build() {
    var el = $('drawer');
    if (!el) { return null; }
    D.el = el;
    BW.clear(el);
    el.setAttribute('role', 'dialog');
    el.setAttribute('aria-modal', 'false');
    el.appendChild(BW.el('div', { class: 'drawer__head' }, [
      BW.el('h2', { id: 'drawer-title', text: tr('drawer.title') }),
      BW.el('button', { type: 'button', class: 'btn btn--quiet btn--icon', 'data-dr': 'close', 'aria-label': tr('drawer.close') }, BW.icon('close'))
    ]));
    el.appendChild(BW.el('div', { id: 'dr-ribbon' }));
    var body = BW.el('div', { class: 'drawer__body', id: 'dr-body' });
    body.appendChild(BW.el('div', { class: 'edit-strip', id: 'dr-strip', hidden: true }));
    body.appendChild(details('dr-webcam', tr('drawer.webcam'), BW.el('div', { class: 'drawer__section', id: 'dr-webcam-body' })));
    body.appendChild(details('dr-zones', tr('drawer.zones'), BW.el('div', { class: 'drawer__section', id: 'dr-zones-body' })));
    body.appendChild(details('dr-hazards', tr('drawer.hazards'), BW.el('div', { class: 'drawer__section', id: 'dr-hazards-body' })));
    body.appendChild(details('dr-live', tr('drawer.live'), BW.el('div', { class: 'drawer__section', id: 'dr-live-body' })));
    el.appendChild(body);
    el.appendChild(BW.el('div', { class: 'drawer__foot' }, btn(tr('drawer.reset'), { 'data-dr': 'reset', class: 'btn btn--secondary btn--block' })));
    el.addEventListener('click', onClick);
    el.addEventListener('input', onInput);
    el.addEventListener('change', onChange);
    el.addEventListener('keydown', function (ev) {
      if (ev.key === 'Escape') { ev.preventDefault(); if (D.editing) { leaveEdit(); } else { close(); } }
    });
    D.built = true;
    renderAll();
    return el;
  }

  function details(id, title, content) {
    return BW.el('details', { id: id, open: true }, [BW.el('summary', { text: title }), content]);
  }

  function renderAll() {
    if (!D.built) { return; }
    renderRibbon();
    renderWebcam();
    renderZones(true);
    renderHazards();
    renderSmoke();
    renderLive();
    renderStrip();
  }

  // ---------------------------------------------------------------- smoke-spread simulation (docs/06 §9.3), simulation scope only

  var SMOKE_WAVES = 4;
  var SMOKE_MS = 5000;
  var smoke = { waves: [], k: 0, timer: 0, paused: false, running: false, added: [], seed: null };

  function smokeSeeds() {
    var out = [];
    var s = S();
    var route = s.route && s.route.route;
    if (route && route.edges && route.edges.length) { out.push([route.edges[0], tr('smoke.seed_route')]); }
    payload().cctv_feeds.forEach(function (f) {
      var e = payload().edges.filter(function (x) { return x.cctv === f.feed_code; })[0];
      if (e) { out.push([e.code, f.feed_code + ' · ' + feedLabel(f)]); }
    });
    return out;
  }

  function smokeStop(reset) {
    window.clearTimeout(smoke.timer);
    smoke.timer = 0;
    smoke.running = false;
    smoke.paused = false;
    if (reset && smoke.added.length) {
      var set = currentSet();
      var drop = smoke.added;
      set.edges = set.edges.filter(function (c) { return drop.indexOf(c) < 0; });
      drop.forEach(function (c) { delete set.types[c]; });
      writeSet(set);
      smoke.added = [];
    }
    if (reset) { smoke.k = 0; smoke.waves = []; }
    renderSmoke();
  }

  function smokeWave() {
    if (!smoke.running || smoke.paused || scope() !== 'simulation') { return; }
    if (smoke.k >= smoke.waves.length) { smoke.running = false; renderSmoke(); return; }
    var codes = smoke.waves[smoke.k];
    var set = currentSet();
    codes.forEach(function (c) { if (set.edges.indexOf(c) < 0) { set.edges.push(c); smoke.added.push(c); } set.types[c] = 'SMOKE'; });
    writeSet(set);
    smoke.k++;
    var n = smoke.waves.length;
    // One wave notice at a time: the next wave replaces it instead of queueing behind it.
    BW.dismissToast('smoke-wave');
    BW.toast(tr('smoke.wave_toast', { k: smoke.k, n: n }), { severity: 'warning', id: 'smoke-wave', timeoutMs: SMOKE_MS - 500 });
    if (S().audio && window.VoiceController && window.VoiceController.speak) {
      window.VoiceController.speak(BW.t('smoke.speak', 'en', { k: smoke.k, n: n }), BW.t('smoke.speak', 'kn', { k: smoke.k, n: n }));
    }
    renderSmoke();
    if (smoke.k < n) { smoke.timer = window.setTimeout(smokeWave, SMOKE_MS); } else { smoke.running = false; renderSmoke(); }
  }

  function renderSmoke() {
    var box = $('dr-hazards-body');
    if (!box) { return; }
    var old = $('dr-smoke');
    if (old) { old.remove(); }
    if (scope() !== 'simulation') { return; }
    var seeds = smokeSeeds();
    var wrap = BW.el('div', { class: 'smoke', id: 'dr-smoke' }, [BW.el('p', { class: 'section-title', text: tr('smoke.title') }), BW.el('p', { class: 'muted small', text: tr('smoke.lead') })]);
    if (!seeds.length) { wrap.appendChild(BW.el('p', { class: 'muted small', text: tr('smoke.no_seed') })); box.appendChild(wrap); return; }
    var sel = BW.el('select', { class: 'select', id: 'smoke-seed', 'data-smoke': 'seed', 'aria-label': tr('smoke.seed') }, seeds.map(function (x) { return BW.el('option', { value: x[0], text: x[1] }); }));
    if (smoke.seed && seeds.some(function (x) { return x[0] === smoke.seed; })) { sel.value = smoke.seed; }
    sel.disabled = smoke.running;
    wrap.appendChild(BW.el('label', { class: 'field__label', for: 'smoke-seed', text: tr('smoke.seed') }));
    wrap.appendChild(sel);
    var status = smoke.waves.length ? tr('smoke.wave', { k: smoke.k, n: smoke.waves.length }) + (smoke.paused ? ' · ' + tr('smoke.paused') : '') : tr('smoke.idle');
    wrap.appendChild(BW.el('p', { class: 'smoke__status', role: 'status', text: status }));
    wrap.appendChild(BW.el('div', { class: 'chips' }, [
      !smoke.running ? btn(tr('smoke.start'), { 'data-dr': 'smoke-start', class: 'btn btn--danger' }, 'smoke') : null,
      smoke.running ? btn(smoke.paused ? tr('smoke.resume') : tr('smoke.pause'), { 'data-dr': 'smoke-pause', class: 'btn btn--secondary' }, smoke.paused ? 'play' : 'pause') : null,
      smoke.running ? btn(tr('smoke.stop'), { 'data-dr': 'smoke-stop', class: 'btn btn--secondary' }, 'close') : null,
      smoke.added.length ? btn(tr('smoke.reset'), { 'data-dr': 'smoke-reset', class: 'btn btn--quiet' }, 'undo') : null
    ]));
    box.appendChild(wrap);
  }

  function smokeAction(a) {
    if (a === 'smoke-start') {
      var sel = $('smoke-seed');
      smoke.seed = sel ? sel.value : null;
      smoke.waves = L.smokeWaves(payload(), smoke.seed, SMOKE_WAVES);
      smoke.k = 0; smoke.running = true; smoke.paused = false;
      smokeWave();
    } else if (a === 'smoke-pause') {
      smoke.paused = !smoke.paused;
      window.clearTimeout(smoke.timer);
      if (!smoke.paused) { smoke.timer = window.setTimeout(smokeWave, SMOKE_MS); }
      renderSmoke();
    } else if (a === 'smoke-stop') { smokeStop(false); }
    else if (a === 'smoke-reset') { smokeStop(true); }
  }

  function renderRibbon() {
    var r = $('dr-ribbon');
    if (!r) { return; }
    BW.clear(r);
    r.appendChild(scope() === 'live'
      ? BW.el('div', { class: 'ribbon ribbon--live', text: tr('live.ribbon') })
      : BW.el('div', { class: 'ribbon ribbon--sim', text: tr('sim.ribbon') }));
  }

  // ---------------------------------------------------------------- webcam AI people counter (§6)

  function renderWebcam() {
    var box = $('dr-webcam-body');
    if (!box) { return; }
    BW.clear(box);
    var feeds = payload().cctv_feeds;
    var sat = Number(BW.storeGet('bw.camSat.' + cam.feed, '5')) || 5;
    box.appendChild(BW.el('div', { class: 'row row--wrap' }, [
      cam.running || cam.starting
        ? btn(tr('webcam.stop'), { 'data-dr': 'cam-stop', class: 'btn btn--danger' }, 'close')
        : btn(tr('webcam.start'), { 'data-dr': 'cam-start' }, 'camera')
    ]));
    if (cam.running || cam.starting) {
      var prev = BW.el('div', { class: 'webcam-preview', id: 'cam-preview' });
      box.appendChild(prev);
      if (cam.video) { prev.appendChild(cam.video); prev.appendChild(cam.canvas); }
      if (cam.mirror) { prev.setAttribute('data-mirror', 'true'); }
    }
    box.appendChild(BW.el('p', { class: 'webcam-readout', id: 'cam-readout', text: cam.status || '' }));
    box.appendChild(BW.el('p', { class: 'visually-hidden', id: 'cam-aria', 'aria-live': 'polite' }));
    if (cam.error) {
      box.appendChild(BW.el('div', { class: 'notice notice--danger', role: 'alert' }, [BW.icon('warning'), BW.el('p', { text: cam.error })]));
      if (cam.retry) { box.appendChild(btn(tr('webcam.retry'), { 'data-dr': 'cam-start' })); }
    }
    var select = BW.el('select', { class: 'select', id: 'cam-feed', 'data-cam': 'feed' }, feeds.map(function (f) {
      return BW.el('option', { value: f.feed_code, selected: f.feed_code === cam.feed, text: f.feed_code + ' · ' + feedLabel(f) });
    }));
    box.appendChild(BW.el('div', { class: 'field' }, [BW.el('label', { for: 'cam-feed', text: tr('webcam.zone') }), select]));
    box.appendChild(BW.el('div', { class: 'field' }, [
      BW.el('label', { for: 'cam-sat', text: tr('webcam.saturation') }),
      BW.el('div', { class: 'row' }, [
        BW.el('input', { type: 'range', class: 'range', id: 'cam-sat', min: 2, max: 20, step: 1, value: sat, 'data-cam': 'sat', 'aria-valuetext': String(sat) }),
        BW.el('output', { class: 'zone__value', id: 'cam-sat-out', for: 'cam-sat', text: String(sat) })
      ])
    ]));
    box.appendChild(BW.el('p', { class: 'privacy-note' }, [BW.icon('info', 'icon--sm'), BW.el('span', { text: tr('webcam.privacy') })]));
  }

  function setCamStatus(text) {
    cam.status = text;
    var el = $('cam-readout');
    if (el) { el.textContent = text; }
  }

  function camError(key, retry) {
    cam.error = tr(key);
    cam.retry = !!retry;
    renderWebcam();
  }

  function startWebcam() {
    if (cam.running || cam.starting) { return; }
    cam.error = null;
    if (!(navigator.mediaDevices && navigator.mediaDevices.getUserMedia)) { camError('webcam.err.insecure', false); return; }
    cam.starting = true;
    cam.scope = scope();
    renderWebcam();
    setCamStatus(tr('webcam.loading'));
    var libs = BW.LIBS;
    BW.loadScript(libs.tfjs.url, libs.tfjs.integrity).then(function () {
      return BW.loadScript(libs.cocossd.url, libs.cocossd.integrity);
    }).then(function () {
      if (cam.model) { return cam.model; }
      return window.cocoSsd.load({ base: 'lite_mobilenet_v2' }).then(function (m) { cam.model = m; return m; }, function () { throw new Error('MODEL'); });
    }, function () { throw new Error('LIB'); }).then(function () {
      return window.tf.ready().then(function () {
        cam.backend = window.tf.getBackend() === 'cpu' ? 'cpu' : 'webgl';
      });
    }).then(function () {
      setCamStatus(tr(cam.backend === 'cpu' ? 'webcam.backend_cpu' : 'webcam.backend_webgl') + ' · ' + tr('webcam.starting'));
      return navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' }, width: { ideal: 640 }, height: { ideal: 480 } }, audio: false });
    }).then(function (stream) {
      if (!cam.starting) { stream.getTracks().forEach(function (t) { t.stop(); }); return; }
      cam.stream = stream;
      var video = BW.el('video', { muted: true, playsinline: true, autoplay: true });
      video.muted = true;
      video.srcObject = stream;
      cam.video = video;
      cam.canvas = BW.el('canvas', { 'aria-hidden': 'true' });
      var track = stream.getVideoTracks()[0];
      var settings = track && track.getSettings ? track.getSettings() : {};
      cam.mirror = !settings.facingMode || settings.facingMode === 'user';
      track.addEventListener('ended', function () { stopWebcam('webcam.err.ended'); });
      cam.starting = false;
      cam.running = true;
      cam.s = null;
      cam.times = [];
      cam.liveRejected = false;
      snapshotFeed(cam.feed);
      renderWebcam();
      renderZones(true);
      setCamStatus(tr(cam.backend === 'cpu' ? 'webcam.backend_cpu' : 'webcam.backend_webgl'));
      video.play().then(function () { loop(); }, function () { loop(); });
      updateChip();
    }).catch(function (err) {
      cam.starting = false;
      var name = err && err.name;
      if (err && err.message === 'LIB') { camError('webcam.err.lib', true); }
      else if (err && err.message === 'MODEL') { camError('webcam.err.model', true); }
      else if (name === 'NotAllowedError' || name === 'SecurityError') { camError('webcam.err.NotAllowedError', true); }
      else if (name === 'NotFoundError' || name === 'OverconstrainedError') { camError('webcam.err.NotFoundError', false); }
      else if (name === 'NotReadableError') { camError('webcam.err.NotReadableError', true); }
      else { cam.error = tr('webcam.err.other'); cam.retry = true; renderWebcam(); }
    });
  }

  function loop() {
    window.clearTimeout(cam.timer);
    if (!cam.running) { return; }
    if (document.hidden) { return; }
    var video = cam.video;
    if (!video || video.readyState < 2) { cam.timer = window.setTimeout(loop, 200); return; }
    var t0 = performance.now();
    cam.model.detect(video, 20, 0.3).then(function (dets) {
      if (!cam.running) { return; }
      var ms = performance.now() - t0;
      cam.times.push(ms);
      if (cam.times.length >= 10) {
        var avg = cam.times.reduce(function (a, b) { return a + b; }, 0) / cam.times.length;
        cam.delay = L.nextDelay(avg, cam.backend);
        cam.times = [];
      } else if (cam.backend === 'cpu') { cam.delay = 1000; }
      var people = dets.filter(L.keepPerson);
      cam.n = people.length;
      cam.s = L.ema(cam.s, cam.n);
      var sat = Number(BW.storeGet('bw.camSat.' + cam.feed, '5')) || 5;
      cam.rho = L.densityFromCount(cam.s, sat);
      drawBoxes(people);
      var level = R.crowdLevel(cam.rho);
      var text = tr('webcam.readout', { n: cam.n, s: cam.s.toFixed(1), p: pct(cam.rho), level: tr('level.' + level) });
      setCamStatus(text);
      var now = Date.now();
      if (now - cam.lastAria >= 5000) { cam.lastAria = now; var a = $('cam-aria'); if (a) { a.textContent = text; } }
      publish(cam.rho);
      updateChip();
      cam.timer = window.setTimeout(loop, cam.delay);
    }, function () {
      cam.timer = window.setTimeout(loop, 1000);
    });
  }

  function drawBoxes(people) {
    var c = cam.canvas; var v = cam.video;
    if (!c || !v) { return; }
    var w = v.videoWidth || 640; var h = v.videoHeight || 480;
    if (c.width !== w) { c.width = w; }
    if (c.height !== h) { c.height = h; }
    var ctx = c.getContext('2d');
    ctx.clearRect(0, 0, w, h);
    ctx.lineWidth = 2;
    ctx.strokeStyle = '#1D4ED8';
    ctx.font = '600 14px "Public Sans", system-ui, sans-serif';
    people.forEach(function (d) {
      var b = d.bbox;
      ctx.strokeRect(b[0], b[1], b[2], b[3]);
      var label = 'person ' + Math.round(d.score * 100) + '%';
      var tw = ctx.measureText(label).width + 12;
      ctx.fillStyle = '#1D4ED8';
      ctx.fillRect(b[0], Math.max(0, b[1] - 22), tw, 22);
      ctx.fillStyle = '#FFFFFF';
      if (cam.mirror) {
        ctx.save();
        ctx.translate(b[0] + tw / 2, 0);
        ctx.scale(-1, 1);
        ctx.fillText(label, -tw / 2 + 6, Math.max(0, b[1] - 22) + 16);
        ctx.restore();
      } else {
        ctx.fillText(label, b[0] + 6, Math.max(0, b[1] - 22) + 16);
      }
    });
  }

  function snapshotFeed(feed) {
    if (scope() === 'live') {
      var f = (S().live.feeds || []).filter(function (x) { return x.feed_code === feed; })[0];
      cam.snapshot = { feed: feed, scope: 'live', density: f ? f.crowd_density : (S().live.densities[feed] || 0), source: f ? f.source : 'SIMULATED' };
    } else {
      var sim = S().sim.densities;
      cam.snapshot = { feed: feed, scope: 'simulation', had: Object.prototype.hasOwnProperty.call(sim, feed), density: sim[feed] };
    }
    cam.lastPubRho = null;
    cam.lastPubAt = null;
  }

  function restoreSnapshot(keepalive) {
    var snap = cam.snapshot;
    cam.snapshot = null;
    if (!snap) { return; }
    if (snap.scope === 'simulation') {
      var dens = Object.assign({}, S().sim.densities);
      if (snap.had) { dens[snap.feed] = snap.density; } else { delete dens[snap.feed]; }
      host.setSim({ densities: dens });
      return;
    }
    var f = (S().live.feeds || []).filter(function (x) { return x.feed_code === snap.feed; })[0];
    if (f && f.source !== 'WEBCAM_AI') { return; }
    var body = { crowd_density: snap.density, source: snap.source === 'WEBCAM_AI' ? 'MANUAL' : snap.source };
    if (keepalive) {
      try {
        fetch('/api/cctv/' + encodeURIComponent(snap.feed), {
          method: 'PUT', keepalive: true, credentials: 'same-origin',
          headers: { 'Content-Type': 'application/json', 'X-Admin-Key': adminKey() || '' }, body: JSON.stringify(body)
        }).catch(function () { return null; });
      } catch (err) { return; }
      return;
    }
    adminApi('/api/cctv/' + encodeURIComponent(snap.feed), { method: 'PUT', body: body }).then(function () { host.refreshStatus(); }, function () { return null; });
  }

  function publish(rho) {
    var now = Date.now();
    if (!L.shouldPublish(cam.lastPubRho, rho, cam.lastPubAt, now)) { return; }
    if (cam.scope === 'simulation') {
      cam.lastPubRho = rho; cam.lastPubAt = now;
      var dens = Object.assign({}, S().sim.densities);
      dens[cam.feed] = rho;
      host.setSim({ densities: dens });
      return;
    }
    if (cam.liveRejected) { return; }
    cam.lastPubRho = rho; cam.lastPubAt = now;
    adminApi('/api/cctv/' + encodeURIComponent(cam.feed), { method: 'PUT', body: { crowd_density: rho, source: 'WEBCAM_AI' } }).then(function () {
      host.refreshStatus();
    }, function (err) {
      if (err.status === 401 || err.status === 503) {
        cam.liveRejected = true;
        cam.error = tr('webcam.err.live', { code: err.code || err.status });
        cam.retry = false;
        renderWebcam();
      } else {
        cam.lastPubAt = null;
      }
    });
  }

  function stopWebcam(reasonKey, keepalive) {
    window.clearTimeout(cam.timer);
    window.clearTimeout(cam.hiddenTimer);
    var was = cam.running || cam.starting;
    cam.starting = false;
    cam.running = false;
    if (cam.stream) { cam.stream.getTracks().forEach(function (t) { t.stop(); }); }
    if (cam.video) { cam.video.srcObject = null; }
    cam.stream = null;
    cam.video = null;
    cam.canvas = null;
    cam.status = '';
    if (was) { restoreSnapshot(keepalive); }
    if (reasonKey) { cam.error = tr(reasonKey); cam.retry = true; }
    if (host) { host.setWebcamChip(null); }
    if (D.built) { renderWebcam(); renderZones(true); }
  }

  function updateChip() {
    if (!host) { return; }
    var open = D.el && !D.el.hidden;
    host.setWebcamChip(cam.running && !open ? { feed: cam.feed, p: pct(cam.rho) } : null);
  }

  // ---------------------------------------------------------------- camera zones (§7.1)

  function zoneValue(feed) {
    var s = S();
    if (scope() === 'live') { return s.live.densities[feed] || 0; }
    return s.sim.densities[feed] !== undefined ? s.sim.densities[feed] : 0;
  }

  function sourceOf(feed) {
    var s = S();
    if (cam.running && cam.feed === feed) { return 'WEBCAM_AI'; }
    if (scope() === 'simulation') { return 'SIMULATED'; }
    var f = (s.live.feeds || []).filter(function (x) { return x.feed_code === feed; })[0];
    return f ? f.source : 'SIMULATED';
  }

  function renderZones(rebuild) {
    var box = $('dr-zones-body');
    if (!box) { return; }
    var feeds = payload().cctv_feeds;
    if (rebuild || !box.childNodes.length) {
      BW.clear(box);
      feeds.forEach(function (f) {
        var id = 'zone-' + f.feed_code;
        box.appendChild(BW.el('div', { class: 'zone', 'data-feed': f.feed_code }, [
          BW.el('div', { class: 'zone__head' }, [
            BW.el('label', { class: 'zone__name', for: id, text: f.feed_code + ' · ' + feedLabel(f) }),
            BW.el('span', { class: 'zone__value', 'data-zone': 'value' })
          ]),
          BW.el('input', { type: 'range', class: 'range', id: id, min: 0, max: 100, step: 5, 'data-zone': 'range', 'data-feed': f.feed_code }),
          BW.el('div', { class: 'zone__meta' }, [
            BW.el('span', { class: 'status-chip', 'data-zone': 'level' }),
            BW.el('span', { class: 'status-chip status-chip--muted', 'data-zone': 'source' }),
            BW.el('span', { 'data-zone': 'people' }),
            BW.el('span', { 'data-zone': 'note' })
          ])
        ]));
      });
    }
    feeds.forEach(function (f) { updateZone(box.querySelector('[data-feed="' + f.feed_code + '"].zone'), f); });
  }

  function updateZone(row, f) {
    if (!row) { return; }
    var input = row.querySelector('[data-zone="range"]');
    var dragging = document.activeElement === input && input.getAttribute('data-dirty') === 'true';
    var v = zoneValue(f.feed_code);
    if (!dragging) { input.value = String(pct(v)); }
    var shown = dragging ? Number(input.value) / 100 : v;
    var level = R.crowdLevel(shown);
    input.disabled = cam.running && cam.feed === f.feed_code;
    input.setAttribute('aria-valuetext', tr('zone.valuetext', { p: pct(shown), level: tr('level.word.' + level) }));
    row.querySelector('[data-zone="value"]').textContent = tr('zone.value', { p: pct(shown) });
    var chip = row.querySelector('[data-zone="level"]');
    chip.className = 'status-chip status-chip--' + (level === 'HEAVY' ? 'crimson' : level === 'MODERATE' ? 'amber' : 'muted');
    chip.textContent = tr('level.' + level);
    var src = sourceOf(f.feed_code);
    var live = (S().live.feeds || []).filter(function (x) { return x.feed_code === f.feed_code; })[0];
    var srcText = tr('source.' + src);
    if (scope() === 'live' && live && live.updated_at) {
      var mins = Math.max(0, Math.floor((Date.now() - Date.parse(live.updated_at)) / 60000));
      srcText += ' · ' + tr('source.updated', { age: mins ? tr('admin.age', { n: mins }) : tr('admin.just_now') });
    }
    row.querySelector('[data-zone="source"]').textContent = srcText;
    row.querySelector('[data-zone="people"]').textContent = tr('zone.people', { n: Math.round(shown * f.capacity_persons) });
    var liveV = S().live.densities[f.feed_code] || 0;
    var note = row.querySelector('[data-zone="note"]');
    note.textContent = scope() === 'simulation' && liveV > shown ? tr('zone.live_applies', { p: pct(liveV) }) : '';
  }

  function onZoneInput(input) {
    var feed = input.getAttribute('data-feed');
    input.setAttribute('data-dirty', 'true');
    var f = feedOf(feed);
    updateZone(input.closest('.zone'), f);
    if (scope() !== 'simulation') { return; }
    window.clearTimeout(D.sliderTimers[feed]);
    D.sliderTimers[feed] = window.setTimeout(function () {
      var dens = Object.assign({}, S().sim.densities);
      dens[feed] = Number(input.value) / 100;
      host.setSim({ densities: dens });
      input.removeAttribute('data-dirty');
    }, 150);
  }

  function onZoneChange(input) {
    var feed = input.getAttribute('data-feed');
    if (scope() !== 'live') { return; }
    var value = Number(input.value) / 100;
    var old = { density: S().live.densities[feed] || 0, source: sourceOf(feed) };
    var send = function () {
      D.liveLastAt[feed] = Date.now();
      adminApi('/api/cctv/' + encodeURIComponent(feed), { method: 'PUT', body: { crowd_density: value, source: 'MANUAL' } }).then(function () {
        input.removeAttribute('data-dirty');
        host.refreshStatus();
        BW.toast(tr('admin.slider_set', { feed: feed, p: pct(value) }), {
          severity: 'success', timeoutMs: 5000,
          action: { label: tr('admin.undo'), onClick: function () {
            adminApi('/api/cctv/' + encodeURIComponent(feed), { method: 'PUT', body: { crowd_density: old.density, source: old.source === 'WEBCAM_AI' ? 'MANUAL' : old.source } }).then(function () { host.refreshStatus(); }, function () { return null; });
          } }
        });
      }, function (err) {
        input.removeAttribute('data-dirty');
        BW.toast(err.status === 401 ? tr('admin.invalid') : err.status === 503 ? tr('hazard.not_saved') : tr('admin.network'), { severity: 'danger' });
        renderZones(false);
      });
    };
    window.clearTimeout(D.liveTimers[feed]);
    var wait = 2000 - (Date.now() - (D.liveLastAt[feed] || 0));
    if (wait <= 0) { send(); } else { D.liveTimers[feed] = window.setTimeout(send, wait); }
  }

  // ---------------------------------------------------------------- hazards (§7.4, docs/05 §7.3.4)

  function presetPressed(set, p) {
    var codes = p.edges.concat(p.nodes);
    return codes.length > 0 && codes.every(function (c) { return isBlocked(set, c); });
  }

  function elementLabel(code) { return host.elementName(code); }

  function blockables() {
    var p = payload();
    var groups = {};
    var floorOrder = p.floors.slice().sort(function (a, b) { return a.level_index - b.level_index; });
    floorOrder.forEach(function (f) { groups[f.floor_code] = []; });
    p.edges.forEach(function (e) {
      var a = nodeOf(e.from); var b = nodeOf(e.to);
      var floor = floorOrder.filter(function (f) { return f.floor_code === a.floor || f.floor_code === b.floor; })[0].floor_code;
      groups[floor].push({ code: e.code, label: e.type === 'LIFT' ? elementLabel(e.code) + ' (' + tr('chip.lift') + ')' : elementLabel(e.code) });
    });
    p.nodes.filter(function (n) { return n.type === 'EXIT' || n.type === 'ENTRANCE'; }).forEach(function (n) {
      groups[n.floor].push({ code: n.code, label: elementLabel(n.code) });
    });
    return floorOrder.map(function (f) {
      return { floor: f, items: groups[f.floor_code].sort(function (x, y) { return x.label.localeCompare(y.label); }) };
    });
  }

  function renderHazards() {
    var box = $('dr-hazards-body');
    if (!box) { return; }
    var active = document.activeElement;
    var focusKey = active && box.contains(active) ? (active.getAttribute('data-focus') || null) : null;
    var filterHadFocus = active && active.id === 'hz-filter';
    var caret = filterHadFocus ? active.selectionStart : null;
    BW.clear(box);
    var set = currentSet();
    var presets = payload().building.hazard_presets || [];
    box.appendChild(BW.el('p', { class: 'section-title', text: tr('hazard.presets') }));
    box.appendChild(BW.el('div', { class: 'chips' }, presets.map(function (p) {
      return BW.el('button', {
        type: 'button', class: 'chip preset', 'aria-pressed': presetPressed(set, p) ? 'true' : 'false', 'data-preset': p.code, 'data-focus': 'preset-' + p.code,
        text: BW.lang === 'kn' ? p.label_kn : p.label_en
      });
    })));
    box.appendChild(BW.el('label', { class: 'switch' }, [
      BW.el('span', { text: tr('hazard.edit') }),
      BW.el('input', { type: 'checkbox', role: 'switch', id: 'hz-edit', 'data-hz': 'edit', checked: D.editing, 'data-focus': 'hz-edit' })
    ]));
    box.appendChild(typeSeg('hz-type'));
    if (scope() === 'live') { box.appendChild(stageBar()); }
    var activeList = set.edges.concat(set.nodes);
    var liveOnly = scope() === 'simulation' ? S().live.blocked_edges.concat(S().live.blocked_nodes).filter(function (c) { return activeList.indexOf(c) < 0; }) : [];
    box.appendChild(BW.el('p', { class: 'section-title', text: tr('hazard.active') }));
    if (!activeList.length && !liveOnly.length) { box.appendChild(BW.el('p', { class: 'muted', text: tr('hazard.none') })); }
    else {
      box.appendChild(BW.el('ul', { class: 'hazard-list' }, activeList.map(function (c) {
        var type = set.types[c] || 'BLOCKED';
        return BW.el('li', null, [
          BW.el('span', { text: tr('hazard.' + type) + ' · ' + elementLabel(c) }),
          BW.el('button', { type: 'button', class: 'btn btn--quiet btn--icon', 'data-unblock': c, 'data-focus': 'unblock-' + c, 'aria-label': tr('hazard.remove', { name: elementLabel(c) }) }, BW.icon('close'))
        ]);
      }).concat(liveOnly.map(function (c) {
        return BW.el('li', null, [BW.el('span', { text: tr('hazard.' + (liveTypeOf(c) || 'BLOCKED')) + ' · ' + elementLabel(c) }), BW.el('span', { class: 'status-chip status-chip--crimson', text: tr('admin.scope_live') })]);
      }))));
      box.appendChild(btn(tr('hazard.clear_all'), { 'data-hz': 'clear', 'data-focus': 'hz-clear' }, 'close'));
    }
    box.appendChild(BW.el('div', { class: 'field' }, [
      BW.el('label', { for: 'hz-filter', text: tr('hazard.filter') }),
      BW.el('input', { id: 'hz-filter', class: 'input', type: 'search', value: D.filter, autocomplete: 'off' })
    ]));
    var list = BW.el('div', { class: 'blockable', role: 'group', 'aria-label': tr('hazard.list') });
    var q = D.filter.trim().toLowerCase();
    blockables().forEach(function (g) {
      var items = g.items.filter(function (it) { return !q || it.label.toLowerCase().indexOf(q) >= 0 || it.code.toLowerCase().indexOf(q) >= 0; });
      if (!items.length) { return; }
      list.appendChild(BW.el('fieldset', null, [BW.el('legend', { text: BW.floorLabel(g.floor, BW.lang) })].concat(items.map(function (it) {
        return BW.el('label', { class: 'check' }, [
          BW.el('input', { type: 'checkbox', 'data-block': it.code, checked: isBlocked(set, it.code), 'data-focus': 'blk-' + it.code }),
          BW.el('span', { text: it.label })
        ]);
      }))));
    });
    box.appendChild(list);
    if (filterHadFocus) { var f = $('hz-filter'); f.focus(); if (caret !== null) { f.setSelectionRange(caret, caret); } }
    else if (focusKey) { var again = box.querySelector('[data-focus="' + focusKey + '"]'); if (again) { again.focus(); } }
    renderStrip();
  }

  function liveTypeOf(code) {
    var h = (S().live.hazards || []).filter(function (x) { return x.target_code === code; })[0];
    return h ? h.hazard_type : null;
  }

  function typeSeg(name) {
    var fs = BW.el('fieldset', { class: 'seg' }, [BW.el('legend', { text: tr('hazard.type') })]);
    ['SMOKE', 'FIRE', 'BLOCKED'].forEach(function (t) {
      fs.appendChild(BW.el('label', { class: 'seg__opt' }, [
        BW.el('input', { type: 'radio', name: name, value: t, checked: D.hazardType === t, 'data-hz-type': '', 'data-focus': name + '-' + t }),
        BW.el('span', { text: tr('hazard.' + t) })
      ]));
    });
    return fs;
  }

  function stageBar() {
    var n = unpublishedCount();
    if (!n) { return BW.el('span', { hidden: true }); }
    return BW.el('div', { class: 'stage-bar', role: 'status' }, [
      BW.el('span', { text: tr('hazard.unpublished', { n: n }) }),
      btn(tr('hazard.discard'), { 'data-hz': 'discard' }),
      btn(tr('hazard.publish'), { 'data-hz': 'publish', class: 'btn btn--danger' })
    ]);
  }

  function renderStrip() {
    var strip = $('dr-strip');
    if (!strip) { return; }
    strip.hidden = !D.editing;
    BW.clear(strip);
    if (!D.editing) { return; }
    strip.className = 'edit-strip drawer__strip';
    strip.appendChild(typeSeg('hz-type-strip'));
    strip.appendChild(btn(tr('common.close'), { 'data-hz': 'done', class: 'btn btn--primary' }, 'check'));
    if (scope() === 'live') { strip.appendChild(stageBar()); }
  }

  function clearAll() {
    if (scope() === 'simulation') {
      var before = cloneSet(currentSet());
      writeSet({ edges: [], nodes: [], types: {}, presets: {} });
      BW.toast(tr('hazard.unblocked_toast', { name: tr('hazard.clear_all') }), { severity: 'info', timeoutMs: 5000, action: { label: tr('common.undo'), onClick: function () { writeSet(before); } } });
      return;
    }
    BW.confirmDialog({
      title: tr('hazard.clear_title'), text: tr('hazard.clear_text'), escValue: null, returnFocus: document.activeElement,
      buttons: [{ label: tr('common.cancel'), value: null, className: 'btn--secondary', autofocus: true }, { label: tr('hazard.clear_all'), value: 'yes', className: 'btn--danger' }]
    }).then(function (v) {
      if (v !== 'yes') { return; }
      adminApi('/api/hazards?building_id=' + encodeURIComponent(S().building_id), { method: 'DELETE' }).then(function (status) {
        D.staged = null;
        BW.toast(tr('hazard.published', { v: status.state_version }), { severity: 'success' });
        host.refreshStatus();
        renderHazards();
      }, function (err) {
        BW.toast(err.status === 503 ? tr('hazard.not_saved') : err.status === 401 ? tr('admin.invalid') : tr('admin.network'), { severity: 'danger' });
      });
    });
  }

  // ---------------------------------------------------------------- live control and rescue queue (§7.5, docs/05 §7.3.12)

  function renderLive() {
    var box = $('dr-live-body');
    if (!box) { return; }
    BW.clear(box);
    box.appendChild(BW.el('div', { class: 'field' }, [
      BW.el('label', { for: 'admin-key', text: tr('admin.key') }),
      BW.el('div', { class: 'key-field' }, [
        BW.el('input', { id: 'admin-key', class: 'input mono', type: 'password', autocomplete: 'off', spellcheck: 'false', value: adminKey() || '' }),
        BW.el('button', { type: 'button', class: 'btn btn--quiet', 'data-dr': 'key-toggle', 'aria-pressed': 'false', text: tr('admin.show') }),
        btn(tr('admin.verify'), { 'data-dr': 'verify', class: 'btn btn--primary' })
      ])
    ]));
    if (D.adminMsg) { box.appendChild(BW.el('p', { class: D.verified ? 'field__hint' : 'field__error', role: 'status', text: D.adminMsg })); }
    var seg = BW.el('fieldset', { class: 'seg' }, [BW.el('legend', { text: tr('admin.scope') })]);
    [['simulation', 'admin.scope_sim'], ['live', 'admin.scope_live']].forEach(function (o) {
      seg.appendChild(BW.el('label', { class: 'seg__opt' }, [
        BW.el('input', { type: 'radio', name: 'scope', value: o[0], checked: scope() === o[0], disabled: o[0] === 'live' && !D.verified, 'data-scope': '' }),
        BW.el('span', { text: tr(o[1]) })
      ]));
    });
    box.appendChild(seg);
    if (!D.verified) { return; }
    box.appendChild(BW.el('div', { class: 'row row--between' }, [
      BW.el('p', { class: 'section-title', text: tr('admin.queue') }),
      btn(tr('admin.refresh'), { 'data-dr': 'alerts-refresh', class: 'btn btn--quiet' }, 'clock')
    ]));
    var list = BW.el('div', { class: 'stack-2', id: 'alert-list' });
    if (!D.alerts.length) { list.appendChild(BW.el('p', { class: 'muted', text: tr('admin.queue_empty') })); }
    D.alerts.forEach(function (a) {
      var mins = Math.max(0, Math.floor((Date.now() - Date.parse(a.created_at)) / 60000));
      var follow = /^Update to (SOS-\d{6}-[0-9A-Z]{4}): /.exec(a.message || '');
      list.appendChild(BW.el('div', { class: 'alert-card', 'data-ref': a.reference }, [
        BW.el('div', { class: 'row row--between' }, [
          BW.el('span', { class: 'alert-card__ref', text: a.reference }),
          BW.el('span', { class: 'status-chip status-chip--' + (a.status === 'OPEN' ? 'crimson' : 'amber'), text: a.status })
        ]),
        follow ? BW.el('p', { class: 'caption', text: tr('admin.followup', { reference: follow[1] }) }) : null,
        BW.el('p', { text: (a.node_name || a.node_code) + ' · ' + (a.floor_code || '') }),
        BW.el('p', { class: 'alert-card__meta', text: [tr('admin.people', { n: a.people_count }), mins ? tr('admin.age', { n: mins }) : tr('admin.just_now'), a.source].join(' · ') }),
        a.needs && a.needs.length ? BW.el('div', { class: 'chips' }, a.needs.map(function (n) { return BW.el('span', { class: 'status-chip status-chip--muted', text: tr('need.' + n) }); })) : null,
        a.message ? BW.el('p', { text: a.message }) : null,
        BW.el('div', { class: 'card__actions' }, [
          a.status === 'OPEN' ? btn(tr('admin.ack'), { 'data-alert': 'ACKNOWLEDGED', 'data-ref': a.reference, class: 'btn btn--primary' }) : null,
          btn(tr('admin.resolve'), { 'data-alert': 'RESOLVED', 'data-ref': a.reference }),
          btn(tr('admin.cancel_alert'), { 'data-alert': 'CANCELLED', 'data-ref': a.reference, class: 'btn btn--quiet' })
        ])
      ]));
    });
    box.appendChild(list);
  }

  function verify() {
    var input = $('admin-key');
    var key = input ? input.value.trim() : '';
    sessionSet(KEY_STORE, key || null);
    BW.api('/api/admin/verify', { headers: { 'X-Admin-Key': key }, timeoutMs: 8000 }).then(function () {
      D.verified = true;
      D.adminMsg = tr('admin.verified');
      host.setScope(scope(), true);
      loadAlerts();
      renderLive();
    }, function (err) {
      D.verified = false;
      D.adminMsg = err.status === 401 ? tr('admin.invalid') : err.status === 503 ? tr('admin.disabled') : err.status === 429 ? tr('admin.rate_limited') : tr('admin.network');
      if (scope() === 'live') { setScope('simulation'); }
      host.setScope(scope(), false);
      renderLive();
    });
  }

  function setScope(next) {
    if (next === scope()) { return; }
    if (cam.running || cam.starting) { stopWebcam(null); }
    var go = function () {
      smokeStop(false);
      D.staged = null;
      host.setScope(next, D.verified);
      if (next === 'live') { loadAlerts(); }
      renderAll();
    };
    if (scope() === 'live' && unpublishedCount() > 0) {
      leaveEdit().then(function (ok) { if (ok) { go(); } else { renderLive(); } });
      return;
    }
    go();
  }

  function loadAlerts() {
    window.clearTimeout(D.alertsTimer);
    if (!D.verified) { return; }
    adminApi('/api/rescue-alerts?building_id=' + encodeURIComponent(S().building_id) + '&status=OPEN,ACKNOWLEDGED&limit=50', { timeoutMs: 8000 }).then(function (r) {
      D.alerts = r.alerts || [];
      renderLive();
    }, function (err) {
      if (err.status === 401) { D.verified = false; D.adminMsg = tr('admin.invalid'); renderLive(); }
    }).then(function () {
      if (D.el && !D.el.hidden && D.verified) { D.alertsTimer = window.setTimeout(loadAlerts, 15000); }
    });
  }

  function patchAlert(ref, status) {
    var run = function () {
      adminApi('/api/rescue-alerts/' + encodeURIComponent(ref), { method: 'PATCH', body: { status: status } }).then(function () { loadAlerts(); }, function (err) {
        BW.toast(err.message || tr('admin.network'), { severity: 'danger' });
        loadAlerts();
      });
    };
    if (status === 'ACKNOWLEDGED') { run(); return; }
    BW.confirmDialog({
      title: tr(status === 'RESOLVED' ? 'admin.confirm_resolve' : 'admin.confirm_cancel'), escValue: null, returnFocus: document.activeElement,
      buttons: [{ label: tr('common.no'), value: null, className: 'btn--secondary', autofocus: true }, { label: tr('common.yes'), value: 'yes', className: status === 'CANCELLED' ? 'btn--danger' : 'btn--primary' }]
    }).then(function (v) { if (v === 'yes') { run(); } });
  }

  // ---------------------------------------------------------------- events

  function onClick(ev) {
    var t = ev.target.closest('[data-dr], [data-preset], [data-unblock], [data-hz], [data-alert]');
    if (!t) { return; }
    if (/^smoke-/.test(t.getAttribute('data-dr') || '')) { smokeAction(t.getAttribute('data-dr')); return; }
    if (t.hasAttribute('data-preset')) {
      var p = (payload().building.hazard_presets || []).filter(function (x) { return x.code === t.getAttribute('data-preset'); })[0];
      if (p) { toggleTarget(p.edges.concat(p.nodes), BW.lang === 'kn' ? p.label_kn : p.label_en, p.hazard_type, p.code); }
      return;
    }
    if (t.hasAttribute('data-unblock')) { var c = t.getAttribute('data-unblock'); toggleTarget([c], elementLabel(c)); return; }
    if (t.hasAttribute('data-alert')) { patchAlert(t.getAttribute('data-ref'), t.getAttribute('data-alert')); return; }
    var hz = t.getAttribute('data-hz');
    if (hz === 'clear') { clearAll(); return; }
    if (hz === 'publish') { confirmPublish(); return; }
    if (hz === 'discard') { D.staged = null; renderHazards(); return; }
    if (hz === 'done') { leaveEdit(); return; }
    var a = t.getAttribute('data-dr');
    if (a === 'close') { close(); }
    else if (a === 'reset') {
      if (cam.running && cam.scope === 'simulation') { stopWebcam(null); }
      host.setSim({ densities: {}, blocked_edges: [], blocked_nodes: [], types: {} });
      renderAll();
    } else if (a === 'cam-start') { startWebcam(); }
    else if (a === 'cam-stop') { stopWebcam(null); }
    else if (a === 'verify') { verify(); }
    else if (a === 'alerts-refresh') { loadAlerts(); }
    else if (a === 'key-toggle') {
      var input = $('admin-key');
      var show = input.type === 'password';
      input.type = show ? 'text' : 'password';
      t.setAttribute('aria-pressed', show ? 'true' : 'false');
      t.textContent = tr(show ? 'admin.hide' : 'admin.show');
    }
  }

  function onInput(ev) {
    var t = ev.target;
    if (t.matches('[data-zone="range"]')) { onZoneInput(t); }
    else if (t.id === 'hz-filter') { D.filter = t.value; renderHazards(); }
    else if (t.matches('[data-cam="sat"]')) {
      BW.storeSet('bw.camSat.' + cam.feed, String(t.value));
      t.setAttribute('aria-valuetext', String(t.value));
      var out = $('cam-sat-out'); if (out) { out.textContent = String(t.value); }
    }
  }

  function onChange(ev) {
    var t = ev.target;
    if (t.matches('[data-zone="range"]')) { onZoneChange(t); }
    else if (t.matches('[data-hz="edit"]')) { if (t.checked) { setEditing(true); } else { leaveEdit(); } }
    else if (t.matches('[data-hz-type]')) { D.hazardType = t.value; renderHazards(); }
    else if (t.matches('[data-block]')) { var c = t.getAttribute('data-block'); toggleTarget([c], elementLabel(c)); }
    else if (t.matches('[data-scope]')) { setScope(t.value); }
    else if (t.matches('[data-cam="feed"]')) {
      var next = t.value;
      if (cam.running) { restoreSnapshot(false); cam.feed = next; snapshotFeed(next); cam.s = null; }
      else { cam.feed = next; }
      renderWebcam();
      renderZones(false);
    }
  }

  // ---------------------------------------------------------------- open / close

  function open() {
    if (!host || !S().payload) { return; }
    if (!D.built) { build(); }
    D.opener = document.activeElement;
    D.el.hidden = false;
    host.setDrawerOpen(true);
    renderAll();
    updateChip();
    if (D.verified) { loadAlerts(); }
    var first = D.el.querySelector('summary');
    if (first) { first.focus(); }
  }

  function close() {
    if (!D.el || D.el.hidden) { return; }
    var finish = function () {
      smokeStop(false);
      D.el.hidden = true;
      host.setDrawerOpen(false);
      window.clearTimeout(D.alertsTimer);
      updateChip();
      if (D.opener && D.opener.focus && document.contains(D.opener)) { D.opener.focus(); }
    };
    if (D.editing) { leaveEdit().then(function (ok) { if (ok) { finish(); } }); return; }
    finish();
  }

  function onState(s, prev) {
    if (!D.built || !prev) { return; }
    if (s.live !== prev.live || s.sim !== prev.sim) {
      renderZones(false);
      if (!D.el.hidden) { renderHazards(); }
    }
    if (s.scope !== prev.scope) { renderRibbon(); }
  }

  document.addEventListener('visibilitychange', function () {
    if (!cam.running) { return; }
    if (document.hidden) {
      if (cam.video) { cam.video.pause(); }
      cam.hiddenTimer = window.setTimeout(function () { if (document.hidden) { stopWebcam(null); } }, 30000);
    } else {
      window.clearTimeout(cam.hiddenTimer);
      if (cam.video) { cam.video.play().catch(function () { return null; }); }
      loop();
    }
  });

  window.addEventListener('pagehide', function () {
    if (cam.running || cam.starting) { stopWebcam(null, true); }
    if (cam.model && cam.model.dispose) { try { cam.model.dispose(); } catch (err) { return; } cam.model = null; }
  });

  document.addEventListener('bw:lang', function () { if (D.built) { build(); if (!D.el.hidden) { D.el.hidden = false; } } });

  window.CctvDrawer = {
    // A building switch clears the simulated set, so the smoke run is forgotten too.
    resetSmoke: function () { smokeStop(false); smoke.added = []; smoke.waves = []; smoke.k = 0; smoke.seed = null; },
    attach: function (h) {
      host = h;
      host.store.subscribe(onState);
      var key = sessionGet(KEY_STORE);
      if (key) {
        BW.api('/api/admin/verify', { headers: { 'X-Admin-Key': key }, timeoutMs: 8000 }).then(function () {
          D.verified = true;
          host.setScope(S().scope, true);
          if (D.built) { renderLive(); }
        }, function () { return null; });
      }
    },
    open: open,
    close: close,
    toggle: function () { if (D.el && !D.el.hidden) { close(); } else { open(); } },
    toggleTarget: function (codes, name) { toggleTarget(codes, name); },
    stopWebcam: function () { stopWebcam(null); }
  };
}());
