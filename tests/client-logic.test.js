'use strict';
// Client logic loaded in Node (docs/07): TC-Q-03, TC-P-01 (U), TC-C-07, plaque registry, formatters and base-URL rules.
const test = require('node:test');
const assert = require('node:assert/strict');
const BW = require('../public/common.js');
const L = require('../public/cctv.js');
const REG = require('../public/qr-plaques.js');
const db = require('../db.js');

const dataset = db.loadDataset();
const payload = db.buildGraphPayload(db.datasetMeta(dataset), db.rowsFromDataset(dataset, 'CSE_BLOCK'));
const anchors = payload.nodes.filter((n) => n.is_qr_anchor).map((n) => n.code);

test('TC-Q-03 in-app scanner payload validation (docs/04 §8.3)', () => {
  const ok = (text, page) => BW.parseQrPayload(text, payload, page || 'https:');
  assert.deepEqual(ok('1F_CORR_1'), { ok: true, code: '1F_CORR_1' });
  assert.deepEqual(ok('https://wayfinding.bietdvg.edu/navigator.html?qr=1F_CORR_1'), { ok: true, code: '1F_CORR_1' });
  assert.deepEqual(ok('https://biet-wayfinding.onrender.com/navigator.html?qr=G_MAIN_ENT'), { ok: true, code: 'G_MAIN_ENT' });
  assert.deepEqual(ok('  G_MAIN_ENT  '), { ok: true, code: 'G_MAIN_ENT' });
  assert.equal(ok('http://wayfinding.bietdvg.edu/navigator.html?qr=G_MAIN_ENT').reason, 'NOT_WAYFINDING');
  assert.deepEqual(ok('http://localhost:3000/navigator.html?qr=G_MAIN_ENT', 'http:'), { ok: true, code: 'G_MAIN_ENT' });
  assert.equal(ok('https://example.com/login?qr=G_MAIN_ENT').reason, 'NOT_WAYFINDING');
  assert.equal(ok('https://wayfinding.bietdvg.edu/navigator.html').reason, 'NOT_WAYFINDING');
  assert.deepEqual(ok('G_HOD'), { ok: false, reason: 'NOT_ANCHOR', code: 'G_HOD' });
  assert.equal(ok('hello').reason, 'NOT_WAYFINDING');
  assert.equal(ok('javascript:alert(1)').reason, 'NOT_WAYFINDING');
  assert.equal(ok('').reason, 'NOT_WAYFINDING');
  assert.equal(BW.t('scan.reject', 'en'), 'Not a BIET wayfinding QR code');
});

test('TC-P-01 (U) plaque URL for every anchor', () => {
  assert.equal(anchors.length, 26);
  for (const origin of ['https://wayfinding.bietdvg.edu', 'https://biet-wayfinding.onrender.com/', 'http://localhost:3000']) {
    for (const code of anchors) {
      assert.equal(BW.plaqueUrl(origin, code), `${origin.replace(/\/+$/, '')}/navigator.html?qr=${encodeURIComponent(code)}`);
      assert.deepEqual(BW.parseQrPayload(BW.plaqueUrl(origin, code), payload, origin.startsWith('http:') ? 'http:' : 'https:'), { ok: true, code });
    }
  }
});

test('Plaque registry lists exactly the 26 anchors, in floor order, with refuge plaques for R-1 and R-2 (docs/03 §5.7)', () => {
  assert.equal(REG.length, 26);
  assert.deepEqual(REG.map((r) => r.code).slice().sort(), anchors.slice().sort());
  assert.deepEqual(REG.map((r) => r.n), Array.from({ length: 26 }, (_, i) => i + 1));
  const level = { G: 0, '1F': 1, '2F': 2 };
  const lv = REG.map((r) => level[payload.nodes.find((n) => n.code === r.code).floor]);
  assert.deepEqual(lv, lv.slice().sort((a, b) => a - b));
  REG.forEach((r) => assert.ok(r.title && r.position, r.code));
  const refuges = payload.nodes.filter((n) => n.is_refuge && n.is_qr_anchor).map((n) => n.code).sort();
  assert.deepEqual(refuges, ['1F_REFUGE', '2F_REFUGE']);
  assert.match(BW.PLAQUE_TEXT.refuge_header_en, /AREA OF RESCUE ASSISTANCE/);
  assert.equal(BW.PLAQUE_TEXT.refuge_steps_en.length, 4);
  assert.equal(BW.PLAQUE_TEXT.refuge_steps_kn.length, 4);
});

test('TC-P-02 base URL override rules (docs/05 §7.4.1)', () => {
  assert.deepEqual(BW.parseBaseUrl('https://wayfinding.bietdvg.edu'), { ok: true, origin: 'https://wayfinding.bietdvg.edu', host: 'wayfinding.bietdvg.edu', local: false });
  assert.equal(BW.parseBaseUrl('https://wayfinding.bietdvg.edu/').ok, true);
  assert.equal(BW.parseBaseUrl('https://wayfinding.bietdvg.edu/app').ok, false);
  assert.equal(BW.parseBaseUrl('https://wayfinding.bietdvg.edu?x=1').ok, false);
  assert.equal(BW.parseBaseUrl('ftp://wayfinding.bietdvg.edu').ok, false);
  assert.equal(BW.parseBaseUrl('http://wayfinding.bietdvg.edu').ok, false);
  assert.equal(BW.parseBaseUrl('not a url').ok, false);
  assert.deepEqual(BW.parseBaseUrl('http://localhost:3000'), { ok: true, origin: 'http://localhost:3000', host: 'localhost:3000', local: true });
  assert.equal(BW.parseBaseUrl('https://192.168.1.20').local, true);
  for (const h of ['localhost', '127.0.0.1', 'campus.local', '10.1.2.3', '172.16.0.1', '172.31.255.255', '192.168.0.10', '[::1]']) { assert.equal(BW.isLocalHost(h), true, h); }
  for (const h of ['172.15.0.1', '172.32.0.1', '8.8.8.8', 'wayfinding.bietdvg.edu']) { assert.equal(BW.isLocalHost(h), false, h); }
});

test('TC-C-07 CctvLogic boundary values (docs/06 §6.8)', () => {
  assert.equal(L.ema(null, 4), 4);
  assert.equal(L.ema(4, 0), 2.8);
  assert.equal(L.densityFromCount(4, 5), 0.8);
  assert.equal(L.densityFromCount(9, 5), 1);
  assert.equal(L.densityFromCount(1, 1), 0.5, 'saturation 1 is clamped to 2');
  assert.equal(L.densityFromCount(30, 40), 1, 'saturation 40 is clamped to 20');
  assert.equal(L.densityFromCount(3.6, 5), 0.72);
  const t = 1000000;
  assert.equal(L.shouldPublish(null, 0.4, null, t), true);
  assert.equal(L.shouldPublish(0.5, 0.54, t, t + 5000), false);
  assert.equal(L.shouldPublish(0.5, 0.55, t, t + 1999), false);
  assert.equal(L.shouldPublish(0.5, 0.55, t, t + 2000), true);
  assert.equal(L.shouldPublish(0.8, 0.85, t, t + 2000), true);
  assert.equal(L.shouldPublish(0.85, 0.8, t, t + 2000), true);
  assert.equal(L.nextDelay(300, 'webgl'), 200);
  assert.equal(L.nextDelay(450, 'webgl'), 500);
  assert.equal(L.nextDelay(100, 'cpu'), 1000);
  assert.equal(L.keepPerson({ class: 'person', score: 0.55 }), true);
  assert.equal(L.keepPerson({ class: 'person', score: 0.549 }), false);
  assert.equal(L.keepPerson({ class: 'chair', score: 0.99 }), false);
  assert.deepEqual(Object.keys(L).sort(), ['densityFromCount', 'ema', 'keepPerson', 'nextDelay', 'shouldPublish']);
});

test('Formatters and labels (docs/05 §11)', () => {
  assert.equal(BW.fmtMeters(25.5), '26');
  assert.equal(BW.fmtMeters(102.9), '103');
  assert.equal(BW.fmtMinutes(21), '1');
  assert.equal(BW.fmtMinutes(129), '2');
  assert.equal(BW.fmtMinutes(0), '1');
  const g = payload.floors.find((f) => f.floor_code === 'G');
  assert.equal(BW.floorLabel(g, 'en'), 'Ground floor');
  assert.equal(BW.floorLabel(g, 'kn'), 'ನೆಲ ಮಹಡಿ');
  assert.equal(BW.shortName('Computer Lab 1 - Programming Lab'), 'Computer Lab 1');
  assert.equal(BW.shortName('Refuge Area R-1 (Room 122)'), 'Refuge Area R-1');
  const hod = payload.nodes.find((n) => n.code === 'G_HOD');
  assert.equal(BW.destLabel(hod, 'en'), 'HoD Chamber & CSE Department Office (G02)');
  assert.equal(BW.escapeHTML('<a href="x">&\'</a>'), '&lt;a href=&quot;x&quot;&gt;&amp;&#39;&lt;/a&gt;');
  assert.equal(BW.t('route.meta', 'en', { d: 26, t: 1, via: 'Lift' }), '26 m · 1 min · via Lift');
  assert.equal(BW.t('missing.key', 'kn'), 'missing.key');
  assert.equal(BW.fill('{a}-{b}', { a: 1 }), '1-{b}');
});
