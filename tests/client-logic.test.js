'use strict';
// Client logic loaded in Node (docs/07): TC-Q-03, TC-P-01 (U), TC-C-07, plaque registry, formatters and base-URL rules (dataset 3.0.0).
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
  assert.deepEqual(ok('2F_CORR_AD1_LIFT'), { ok: true, code: '2F_CORR_AD1_LIFT' });
  assert.deepEqual(ok('https://wayfinding.bietdvg.edu/navigator.html?qr=2F_CORR_AD1_LIFT'), { ok: true, code: '2F_CORR_AD1_LIFT' });
  assert.deepEqual(ok('https://biet-wayfinding.onrender.com/navigator.html?qr=G_ENTRANCE'), { ok: true, code: 'G_ENTRANCE' });
  assert.deepEqual(ok('  G_ENTRANCE  '), { ok: true, code: 'G_ENTRANCE' });
  assert.equal(ok('http://wayfinding.bietdvg.edu/navigator.html?qr=G_ENTRANCE').reason, 'NOT_WAYFINDING');
  assert.deepEqual(ok('http://localhost:3000/navigator.html?qr=G_ENTRANCE', 'http:'), { ok: true, code: 'G_ENTRANCE' });
  assert.equal(ok('https://example.com/login?qr=G_ENTRANCE').reason, 'NOT_WAYFINDING');
  assert.equal(ok('https://wayfinding.bietdvg.edu/navigator.html').reason, 'NOT_WAYFINDING');
  assert.deepEqual(ok('2F_HOD_A239'), { ok: false, reason: 'NOT_ANCHOR', code: '2F_HOD_A239' });
  assert.equal(ok('hello').reason, 'NOT_WAYFINDING');
  assert.equal(ok('javascript:alert(1)').reason, 'NOT_WAYFINDING');
  assert.equal(ok('').reason, 'NOT_WAYFINDING');
  assert.equal(BW.t('scan.reject', 'en'), 'Not a BIET wayfinding QR code');
});

test('TC-P-01 (U) plaque URL for every anchor', () => {
  assert.equal(anchors.length, 5);
  for (const origin of ['https://wayfinding.bietdvg.edu', 'https://biet-wayfinding.onrender.com/', 'http://localhost:3000']) {
    for (const code of anchors) {
      assert.equal(BW.plaqueUrl(origin, code), `${origin.replace(/\/+$/, '')}/navigator.html?qr=${encodeURIComponent(code)}`);
      assert.deepEqual(BW.parseQrPayload(BW.plaqueUrl(origin, code), payload, origin.startsWith('http:') ? 'http:' : 'https:'), { ok: true, code });
    }
  }
});

test('TC-PL-01 plaque registry: the 5 default anchors in installer order plus the optional Wait Point SOS plaque (docs/03 §5.7)', () => {
  const main = REG.filter((r) => !r.optional);
  assert.equal(main.length, 5);
  assert.deepEqual(main.map((r) => r.code), ['G_ENTRANCE', '2F_CORR_AD1_LIFT', '2F_CORR_AD5_E', '2F_CORR_AD1_PASS', '2F_CORR_E_STAIR']);
  assert.deepEqual(main.map((r) => r.code).slice().sort(), anchors.slice().sort());
  assert.deepEqual(main.map((r) => r.n), [1, 2, 3, 4, 5]);
  REG.forEach((r) => { assert.ok(r.position && r.position.length > 20, r.code); assert.equal(r.title, undefined, 'titles come from the graph'); });
  const optional = REG.filter((r) => r.optional);
  assert.deepEqual(optional.map((r) => r.code), ['2F_WAIT_POINT']);
  const refuges = payload.nodes.filter((n) => n.is_refuge).map((n) => n.code);
  assert.deepEqual(refuges, ['2F_WAIT_POINT']);
  assert.equal(payload.nodes.find((n) => n.code === '2F_WAIT_POINT').is_qr_anchor, 0, 'the Wait Point is a refuge, not a default anchor');
  assert.match(optional[0].position, /SOS-first plaque variant/);
  const space = payload.floors.find((f) => f.floor_code === '2F').plan.spaces.find((sp) => sp.node === '2F_WAIT_POINT');
  assert.equal(space.label, 'Designated Wait Point');
  const T = BW.PLAQUE_TEXT;
  assert.equal(BW.fill(T.refuge_header_en, { label: space.label.toUpperCase() }), 'DESIGNATED WAIT POINT · AREA OF RESCUE ASSISTANCE');
  assert.equal(BW.fill(T.refuge_line_en, { refuge: space.label }), 'Refuge: Designated Wait Point (for those who cannot use stairs)');
  assert.equal(T.refuge_steps_en.length, 4);
  assert.equal(T.refuge_steps_kn.length, 4);
  assert.equal(T.refuge_steps_en[2], 'Call 112 and say "Administrative Block, second floor, Wait Point by the Central Staircase".');
  assert.ok(T.refuge_steps_en.concat(T.refuge_steps_kn).every((x) => !/\{room\}/.test(x)), 'the Wait Point has no room number');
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
  assert.deepEqual(Object.keys(L).sort(), ['densityFromCount', 'ema', 'keepPerson', 'nextDelay', 'shouldPublish', 'smokeWaves']);
});

test('Formatters and labels (docs/05 §11, docs/04 §6.11 name forms)', () => {
  assert.equal(BW.fmtMeters(25.5), '26');
  assert.equal(BW.fmtMeters(102.9), '103');
  assert.equal(BW.fmtMinutes(21), '1');
  assert.equal(BW.fmtMinutes(139), '2');
  assert.equal(BW.fmtMinutes(0), '1');
  const g = payload.floors.find((f) => f.floor_code === 'G');
  assert.equal(BW.floorLabel(g, 'en'), 'Ground floor');
  assert.equal(BW.floorLabel(g, 'kn'), 'ನೆಲ ಮಹಡಿ');
  assert.equal(BW.shortName('Gents Toilet – North wing'), 'Gents Toilet');
  assert.equal(BW.shortName('Staircase A2d (south-west)'), 'Staircase A2d');
  assert.equal(BW.shortName('Designated Wait Point – Corr-Ad1 (pending Gate A4 sign-off)'), 'Designated Wait Point');
  const node = (c) => payload.nodes.find((n) => n.code === c);
  assert.equal(BW.destLabel(node('2F_HOD_A239'), 'en'), 'H.O.D A239');
  assert.equal(BW.destLabel(node('2F_ARYABHATA_HALL'), 'en'), 'Aryabhata Seminar Hall (Semr-Adm)');
  assert.equal(BW.destLabel(node('2F_CLASSROOM_A247_A248'), 'en'), 'Class Room A247 & A248');
  assert.equal(BW.escapeHTML('<a href="x">&\'</a>'), '&lt;a href=&quot;x&quot;&gt;&amp;&#39;&lt;/a&gt;');
  assert.equal(BW.t('route.meta', 'en', { d: 111, t: 2, via: 'Lift' }), '111 m · 2 min · via Lift');
  assert.equal(BW.t('missing.key', 'kn'), 'missing.key');
  assert.equal(BW.fill('{a}-{b}', { a: 1 }), '1-{b}');
  assert.equal(BW.t('emergency.at_exit', 'en', { assembly: 'Assembly Point A' }), 'At Safe Exit · Assembly Point A');
  assert.equal(BW.t('emergency.safe', 'en'), 'I am safe — exit emergency mode');
});
