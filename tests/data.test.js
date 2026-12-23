'use strict';
// Data verification, build hygiene and design gates (docs/07 §6.6, §6.10, §6.11; docs/05 §2, §3.4, §13):
// V01–V20 with a failing fixture per rule, verify:data, TC-D-03, TC-D-05 (U), TC-D-06, UX-G1 design lint, UX-G2 contrast,
// TC-Q-06 host scan, TC-S-04 inline-code scan, the service-worker shell and the PWA manifest.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { verifyDataset } = require('../scripts/verify-graph.js');
const db = require('../db.js');
const R = require('../services/router.js');

const ROOT = path.join(__dirname, '..');
const PUBLIC = path.join(ROOT, 'public');
const clone = (x) => JSON.parse(JSON.stringify(x));
const canonical = db.loadDataset();

function walk(dir, exts, out) {
  const list = out || [];
  for (const name of fs.readdirSync(dir)) {
    if (name === 'node_modules' || name === '.git') { continue; }
    const p = path.join(dir, name);
    const st = fs.statSync(p);
    if (st.isDirectory()) { walk(p, exts, list); } else if (!exts || exts.includes(path.extname(name))) { list.push(p); }
  }
  return list;
}
const rel = (p) => path.relative(ROOT, p);

// ---------------------------------------------------------------- the TEST_ANNEX fixture (docs/07 §4)

function testAnnex() {
  const plan = (spaces, exits) => ({
    schema: 'bw-plan/1', outline: [[40, 100], [560, 100], [560, 300], [40, 300]], corridor: { rect: [40, 180, 520, 40] },
    spaces, doors: [], stairs: [], lifts: [], ramps: [], steps: [], exits
  });
  const n = (code, floor, type, name, nameKn, x, y, flags) => Object.assign({
    code, floor, type, name, name_kn: nameKn, room_no: null, x, y, is_exit: 0, is_accessible: 1, is_refuge: 0, is_qr_anchor: 0,
    is_transit: ['LOBBY', 'CORRIDOR', 'STAIRS', 'LIFT', 'RAMP'].includes(type) ? 1 : 0, aliases: []
  }, flags || {});
  const e = (code, from, to, type, d, waypoints, extra) => Object.assign({
    code, from, to, type, distance_m: d, rise_m: 0, is_accessible: type === 'STAIRS' || type === 'STEPS' ? 0 : 1, waypoints: waypoints || [], cctv: null
  }, extra || {});
  return {
    building_id: 'TEST_ANNEX', name: 'Test Annex', name_kn: 'ಪರೀಕ್ಷಾ ಕಟ್ಟಡ', short_name: 'Annex', campus: 'BIET Davanagere', default_floor: 'G',
    m_per_unit: 0.06, viewbox: [0, 0, 600, 400], north_deg: 0, assembly_point: 'Annex assembly point (test fixture)',
    floors: [
      { floor_code: 'G', level_index: 0, name: 'Ground Floor', name_kn: 'ನೆಲ ಮಹಡಿ', short_label: 'G', elevation_m: 0,
        plan: plan([{ id: 'TA01', kind: 'CLASSROOM', node: 'TA_G_CR', room_no: 'TA01', label: 'Annex Classroom TA01', label_kn: 'ತರಗತಿ TA01', rect: [150, 100, 150, 80] }],
          [{ node: 'TA_G_ENT', x: 300, y: 300, orient: 'h', w: 30 }, { node: 'TA_G_EXIT', x: 560, y: 200, orient: 'v', w: 24 }]) },
      { floor_code: '1F', level_index: 1, name: 'First Floor', name_kn: 'ಮೊದಲ ಮಹಡಿ', short_label: '1F', elevation_m: 3.6,
        plan: plan([
          { id: 'TA11', kind: 'CLASSROOM', node: 'TA_1F_CR', room_no: 'TA11', label: 'Annex Classroom TA11', label_kn: 'ತರಗತಿ TA11', rect: [150, 100, 150, 80] },
          { id: 'TA12', kind: 'REFUGE', node: 'TA_1F_REFUGE', room_no: 'TA12', label: 'Annex Refuge', label_kn: 'ಆಶ್ರಯ', rect: [250, 220, 100, 80] }
        ], []) }
    ],
    nodes: [
      n('TA_G_ENT', 'G', 'ENTRANCE', 'Annex Entrance', 'ಪರೀಕ್ಷಾ ಪ್ರವೇಶ', 300, 290, { is_exit: 1, is_qr_anchor: 1 }),
      n('TA_G_EXIT', 'G', 'EXIT', 'Annex East Exit', 'ಪರೀಕ್ಷಾ ನಿರ್ಗಮನ', 550, 200, { is_exit: 1, is_qr_anchor: 1 }),
      n('TA_G_LOBBY', 'G', 'LOBBY', 'Annex Ground Lobby', 'ಪರೀಕ್ಷಾ ಲಾಬಿ', 300, 200, { is_qr_anchor: 1 }),
      n('TA_G_STAIR', 'G', 'STAIRS', 'Annex Stair', 'ಪರೀಕ್ಷಾ ಮೆಟ್ಟಿಲು', 100, 200),
      n('TA_G_LIFT', 'G', 'LIFT', 'Annex Lift - Ground', 'ಪರೀಕ್ಷಾ ಲಿಫ್ಟ್', 420, 150),
      n('TA_G_CR', 'G', 'CLASSROOM', 'Annex Classroom TA01', 'ತರಗತಿ TA01', 200, 130, { room_no: 'TA01' }),
      n('TA_1F_LOBBY', '1F', 'LOBBY', 'Annex First Lobby', 'ಪರೀಕ್ಷಾ ಮೊದಲ ಲಾಬಿ', 300, 200, { is_qr_anchor: 1 }),
      n('TA_1F_STAIR', '1F', 'STAIRS', 'Annex Stair - 1F', 'ಪರೀಕ್ಷಾ ಮೆಟ್ಟಿಲು 1F', 100, 200),
      n('TA_1F_LIFT', '1F', 'LIFT', 'Annex Lift - 1F', 'ಪರೀಕ್ಷಾ ಲಿಫ್ಟ್ 1F', 420, 150),
      n('TA_1F_REFUGE', '1F', 'REFUGE', 'Annex Refuge (Room TA12)', 'ಆಶ್ರಯ (TA12)', 300, 260, { room_no: 'TA12', is_refuge: 1, is_qr_anchor: 1 }),
      n('TA_1F_CR', '1F', 'CLASSROOM', 'Annex Classroom TA11', 'ತರಗತಿ TA11', 200, 130, { room_no: 'TA11' })
    ],
    edges: [
      e('TA_E01', 'TA_G_ENT', 'TA_G_LOBBY', 'CORRIDOR', 5.4),
      e('TA_E02', 'TA_G_LOBBY', 'TA_G_STAIR', 'CORRIDOR', 12.0, [], { cctv: 'TA-CAM-01' }),
      e('TA_E03', 'TA_G_LOBBY', 'TA_G_EXIT', 'CORRIDOR', 15.0),
      e('TA_E04', 'TA_G_LOBBY', 'TA_G_LIFT', 'CORRIDOR', 10.2, [[420, 200]]),
      e('TA_E05', 'TA_G_LOBBY', 'TA_G_CR', 'DOORWAY', 10.2, [[200, 200]]),
      e('TA_E06', 'TA_1F_LOBBY', 'TA_1F_STAIR', 'CORRIDOR', 12.0),
      e('TA_E07', 'TA_1F_LOBBY', 'TA_1F_LIFT', 'CORRIDOR', 10.2, [[420, 200]]),
      e('TA_E08', 'TA_1F_LOBBY', 'TA_1F_REFUGE', 'DOORWAY', 3.6),
      e('TA_E09', 'TA_1F_LOBBY', 'TA_1F_CR', 'DOORWAY', 10.2, [[200, 200]]),
      e('TA_E10', 'TA_G_STAIR', 'TA_1F_STAIR', 'STAIRS', 18.0),
      e('TA_E11', 'TA_G_LIFT', 'TA_1F_LIFT', 'LIFT', 30.0)
    ],
    cctv_feeds: [{ feed_code: 'TA-CAM-01', floor: 'G', name: 'Annex Ground Corridor', name_kn: 'ಪರೀಕ್ಷಾ ಕಾರಿಡಾರ್', x: 200, y: 200, capacity_persons: 20 }],
    hazard_presets: []
  };
}

// ---------------------------------------------------------------- V01–V20

test('TC-D-03 V01–V20 pass on the canonical dataset', () => {
  const r = verifyDataset(canonical);
  assert.deepEqual(r.errors, []);
  assert.deepEqual(r.warnings, []);
});

function mutate(fn) { const d = clone(canonical); fn(d.buildings[0], d); return verifyDataset(d); }
const nodeIn = (b, c) => b.nodes.find((n) => n.code === c);
const edgeIn = (b, c) => b.edges.find((e) => e.code === c);
const has = (list, rule) => list.some((m) => m.startsWith(rule + ' '));

test('TC-D-03 every rule V01–V20 catches its failing fixture', () => {
  const floorIn = (b, c) => b.floors.find((f) => f.floor_code === c);
  const fixtures = {
    V01: (b) => { b.nodes.push(Object.assign(clone(nodeIn(b, '2F_WC_GENTS')), { code: 'bad code' })); },
    V02: (b) => { b.edges.push(Object.assign(clone(edgeIn(b, 'E04')), { code: 'EX_02', to: 'NOPE_NODE' })); },
    V03: (b) => { b.edges.push(Object.assign(clone(edgeIn(b, 'E04')), { code: 'EX_03' })); },
    V04: (b) => { edgeIn(b, 'E04').to = '1F_LIFT'; },
    V05: (b) => { edgeIn(b, 'E68').is_accessible = 1; },
    V06: (b) => { edgeIn(b, 'E04').distance_m += 1; },
    V08: (b) => { nodeIn(b, '2F_HOD_A239').x = 5; },
    V09: (b) => { const drop = b.edges.filter((e) => e.from === '2F_HOD_A239' || e.to === '2F_HOD_A239').map((e) => e.code); b.edges = b.edges.filter((e) => !drop.includes(e.code)); },
    V10: (b) => { b.edges = b.edges.filter((e) => e.code !== 'E78' && e.code !== 'E79'); },
    V11: (b) => { b.edges = b.edges.filter((e) => !['E69', 'E71', 'E73', 'E75', 'E77'].includes(e.code)); },
    V12: (b) => { nodeIn(b, '2F_WAIT_POINT').is_refuge = 0; },
    V13: (b) => { b.nodes.filter((n) => /^G_EXIT_STAIRS_/.test(n.code)).forEach((n) => { n.is_exit = 0; }); },
    V14: (b) => { nodeIn(b, '2F_CLASSROOM_A241').is_qr_anchor = 1; },
    V15: (b) => { nodeIn(b, '2F_CORR_AD2_W').is_transit = 0; },
    V16: (b) => { edgeIn(b, 'E04').cctv = 'CAM-99'; },
    V17: (b) => { floorIn(b, '2F').plan.spaces.find((s) => s.node === '2F_CLASSROOM_A241').node = '2F_CLASSROOM_A245'; },
    V18: (b) => { nodeIn(b, '2F_CLASSROOM_A243').room_no = 'A241'; },
    V19: (b) => { nodeIn(b, '2F_HOD_A239').name_kn = ' '; }
  };
  for (const [rule, fn] of Object.entries(fixtures)) {
    const r = mutate(fn);
    assert.ok(has(r.errors, rule), `${rule} not reported: ${JSON.stringify(r.errors.slice(0, 3))}`);
  }
  // V12 exempts a placeholder level (docs/03 §7): the same refuge-less floor passes once marked as a placeholder.
  const v12p = mutate((b) => { nodeIn(b, '2F_WAIT_POINT').is_refuge = 0; floorIn(b, '2F').plan.is_placeholder = true; });
  assert.ok(!has(v12p.errors, 'V12'), `V12 must exempt a placeholder floor: ${JSON.stringify(v12p.errors.filter((m) => m.startsWith('V12')))}`);
  // V12 mapped-floor anchor rule (docs/03 §7, TC-PL-02): a mapped floor without a QR anchor fails; a placeholder one passes.
  const v12a = mutate((b) => { b.nodes.filter((n) => n.floor === '2F').forEach((n) => { n.is_qr_anchor = 0; }); });
  assert.ok(v12a.errors.some((m) => /^V12 CSE_BLOCK: floor 2F has no QR anchor/.test(m)), JSON.stringify(v12a.errors.slice(0, 3)));
  const v12b = mutate((b) => { nodeIn(b, 'G_ENTRANCE').is_qr_anchor = 0; });
  assert.ok(!has(v12b.errors, 'V12'), 'the placeholder ground floor needs no anchor');
  const v12c = mutate((b) => { nodeIn(b, 'G_ENTRANCE').is_qr_anchor = 0; b.floors.find((f) => f.floor_code === 'G').plan.is_placeholder = false; });
  assert.ok(v12c.errors.some((m) => /^V12 CSE_BLOCK: floor G has no QR anchor/.test(m)), 'a mapped ground floor without an anchor fails');
  const demoNoRefuge = clone(canonical);
  demoNoRefuge.buildings.find((x) => x.building_id === 'DEMO_ACCESS_BLOCK').nodes.find((n) => n.code === 'DA_2F_REFUGE').is_refuge = 0;
  assert.ok(verifyDataset(demoNoRefuge).errors.some((m) => /^V12 DEMO_ACCESS_BLOCK: floor 2F has no refuge/.test(m)), 'a mapped upper floor without a refuge fails');
  const canonicalPlaceholders = canonical.buildings[0].floors.filter((f) => f.plan.is_placeholder === true).map((f) => f.floor_code);
  assert.deepEqual(canonicalPlaceholders, ['G', '1F']);
  const v07 = mutate((b) => {
    const e = edgeIn(b, 'E04'); const a = nodeIn(b, e.from); const c = nodeIn(b, e.to);
    e.waypoints = [[Math.round(((a.x + c.x) / 2 + 3) * 10) / 10, Math.round(((a.y + c.y) / 2 + 3) * 10) / 10]];
  });
  assert.ok(has(v07.warnings, 'V07'), 'V07 warning');
  const v20 = mutate((b) => { b.nodes.slice(0, 9).forEach((n) => n.aliases.push('zz shared alias')); });
  assert.ok(has(v20.warnings, 'V20'), 'V20 warning');
  assert.deepEqual(v20.errors, []);
});

test('verify:data — the regenerated seed.sql equals the committed file', () => {
  const { generate, SEED_PATH } = require('../scripts/build-seed.js');
  const committed = fs.readFileSync(SEED_PATH, 'utf8').replace(/\r\n/g, '\n');
  assert.equal(generate(canonical).replace(/\r\n/g, '\n'), committed);
});

// ---------------------------------------------------------------- TC-D-05 (unit part)

test('TC-D-05 (U) a second building plugs in with no code changes', () => {
  const d = clone(canonical);
  d.buildings.push(testAnnex());
  const v = verifyDataset(d);
  assert.deepEqual(v.errors, []);
  const payload = db.buildGraphPayload(db.datasetMeta(d), db.rowsFromDataset(d, 'TEST_ANNEX'));
  assert.equal(payload.nodes.length, 11);
  assert.equal(payload.edges.length, 11);
  const g = R.createGraph(payload);
  const st = R.mergeState(null, null);
  const r = R.route(g, { from: 'TA_G_ENT', to: 'TA_1F_CR', profile: 'standard' }, st);
  assert.equal(r.status, 'OK');
  assert.ok(r.route.nodes.includes('TA_G_STAIR'));
  assert.equal(R.route(g, { from: 'TA_G_ENT', to: 'TA_1F_CR', profile: 'accessible' }, st).route.nodes.includes('TA_G_LIFT'), true);
  const std = R.evacuate(g, { from: 'TA_1F_CR', profile: 'standard' }, st);
  assert.equal(std.status, 'SAFE_ROUTE');
  assert.ok(std.route.edges.includes('TA_E10'));
  const acc = R.evacuate(g, { from: 'TA_1F_CR', profile: 'accessible' }, st);
  assert.equal(acc.status, 'NO_SAFE_ROUTE');
  assert.equal(acc.reason, 'NO_ACCESSIBLE_EXIT');
  assert.equal(acc.shelter.code, 'TA_1F_REFUGE');
  assert.ok(!acc.route.edges.includes('TA_E11'));
});

// ---------------------------------------------------------------- TC-D-06 knowledge base

test('TC-D-06 knowledge base schema, provenance and number parity', () => {
  const kb = JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'knowledge-base.json'), 'utf8'));
  assert.equal(kb.schema, 'bw-kb/1');
  assert.ok(kb.version && kb.building_id === 'CSE_BLOCK');
  assert.ok(Object.keys(kb.provenance).length >= 1);
  const ids = kb.entries.map((e) => e.id);
  assert.equal(new Set(ids).size, ids.length);
  const facets = {};
  for (const e of kb.entries) {
    assert.ok(kb.provenance[e.source], `${e.id} source`);
    assert.ok(e.answer_en.length <= 320 && e.answer_kn.length <= 320, `${e.id} length`);
    assert.ok(['PLACEMENT_INFO', 'CAMPUS_INFO'].includes(e.intent));
    if (e.intent === 'PLACEMENT_INFO') { facets[e.facet] = (facets[e.facet] || 0) + 1; }
    for (const num of e.answer_en.match(/\d+(?:\.\d+)?/g) || []) { assert.ok(e.answer_kn.includes(num), `${e.id}: ${num} missing in answer_kn`); }
    assert.ok(!e.facts || e.facts.length <= 8);
    (e.facts || []).forEach((f) => assert.ok(f.label_en && f.label_kn && f.value_en && f.value_kn, `${e.id} fact`));
  }
  assert.deepEqual(facets, { OVERVIEW: 1, HIGHEST: 1, AVERAGE: 1, CSE: 1, RECRUITERS: 1, CONTACT: 1 });
  for (const [id, s] of Object.entries(kb.provenance)) {
    assert.ok(s.label_en && s.label_kn, id);
    if (s.status === 'PENDING_SIGNOFF') { assert.ok(s.pending_note_en && s.pending_note_kn && s.pending_speech_en && s.pending_speech_kn, `${id} pending fields`); }
    else { assert.equal(s.status, 'VERIFIED'); assert.ok(s.verified_by && s.verified_on, `${id} verified fields`); }
  }
});

// ---------------------------------------------------------------- TC-D-03 hygiene, versions, shell list, manifest

test('TC-D-03 no placeholder comments or text in any source file', () => {
  const words = ['TO' + 'DO', 'FIX' + 'ME', 'implement ' + 'later', 'lorem ' + 'ipsum', 'T' + 'BD'];
  const re = new RegExp('\\b(' + words.join('|') + ')\\b', 'i');
  const files = walk(ROOT, ['.js', '.css', '.html', '.json', '.sql', '.yml', '.yaml', '.svg', '.md'])
    .filter((f) => !rel(f).startsWith('docs' + path.sep) && !rel(f).startsWith('node_modules') && path.basename(f) !== 'package-lock.json');
  const hits = [];
  for (const f of files) {
    fs.readFileSync(f, 'utf8').split('\n').forEach((line, i) => { if (re.test(line)) { hits.push(`${rel(f)}:${i + 1}`); } });
  }
  assert.deepEqual(hits, []);
});

test('TC-D-03 public/sw.js declares the package.json version; every shell entry exists', () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
  const sw = fs.readFileSync(path.join(PUBLIC, 'sw.js'), 'utf8');
  const m = sw.match(/^const APP_VERSION = '([^']+)';$/m);
  assert.ok(m, 'APP_VERSION line');
  assert.equal(m[1], pkg.version);
  const list = sw.match(/const SHELL = \[([\s\S]*?)\];/);
  const entries = list[1].match(/'([^']+)'/g).map((s) => s.slice(1, -1));
  assert.ok(entries.length >= 20);
  for (const e of entries) {
    if (e === '/' || e === '/lib/router.js') { continue; }
    assert.ok(fs.existsSync(path.join(PUBLIC, e)), `${e} is listed in the shell but missing`);
  }
  for (const f of ['index.html', 'navigator.html', 'qr-plaques.html', 'manifest.json', 'tokens.css', 'common.js', 'navigator.js']) {
    assert.ok(entries.includes('/' + f), `${f} missing from the shell list`);
  }
});

function pngSize(file) {
  const b = fs.readFileSync(file);
  assert.equal(b.toString('ascii', 1, 4), 'PNG');
  return [b.readUInt32BE(16), b.readUInt32BE(20), b[25]];
}

test('TC-O-04 (U) manifest fields and icon files (docs/08 §5.1, §5.4)', () => {
  const m = JSON.parse(fs.readFileSync(path.join(PUBLIC, 'manifest.json'), 'utf8'));
  assert.equal(m.name, 'BIET CSE Smart Indoor Wayfinding');
  assert.equal(m.short_name, 'Wayfinding');
  assert.equal(m.start_url, '/navigator.html?source=pwa');
  assert.equal(m.scope, '/');
  assert.equal(m.display, 'standalone');
  assert.equal(m.id, '/navigator.html');
  const bySize = Object.fromEntries(m.icons.map((i) => [i.src, i]));
  assert.deepEqual(pngSize(path.join(PUBLIC, 'icons/icon-192.png')).slice(0, 2), [192, 192]);
  assert.deepEqual(pngSize(path.join(PUBLIC, 'icons/icon-512.png')).slice(0, 2), [512, 512]);
  const mask = pngSize(path.join(PUBLIC, 'icons/icon-maskable-512.png'));
  assert.deepEqual(mask.slice(0, 2), [512, 512]);
  assert.equal(mask[2], 2, 'the maskable icon is opaque RGB');
  assert.equal(bySize['/icons/icon-maskable-512.png'].purpose, 'maskable');
  for (const i of m.icons) { assert.ok(fs.existsSync(path.join(PUBLIC, i.src)), i.src); }
  // theme-color follows each page's top edge (docs/05 §12): the landing page's navy bar, the navigator and plaques page in daylight.
  const themes = { 'index.html': '#0F172A', 'navigator.html': '#F8FAFC', 'qr-plaques.html': '#F8FAFC' };
  for (const [page, color] of Object.entries(themes)) {
    const html = fs.readFileSync(path.join(PUBLIC, page), 'utf8');
    assert.ok(html.includes('<link rel="manifest" href="/manifest.json">'), page);
    assert.ok(html.includes(`<meta name="theme-color" content="${color}">`), page);
  }
});

// ---------------------------------------------------------------- TC-S-04 and TC-Q-06 scans

test('TC-S-04 (U) no inline script, style element, style attribute or inline handler in the HTML', () => {
  for (const f of walk(PUBLIC, ['.html'])) {
    const html = fs.readFileSync(f, 'utf8');
    for (const tag of html.match(/<script\b[^>]*>/gi) || []) { assert.match(tag, /\bsrc=/, `${rel(f)}: inline script`); }
    assert.ok(!/<style[\s>]/i.test(html), `${rel(f)}: <style>`);
    assert.ok(!/\sstyle\s*=/i.test(html), `${rel(f)}: style attribute`);
    assert.ok(!/\son[a-z]+\s*=/i.test(html), `${rel(f)}: inline event handler`);
  }
  for (const f of walk(PUBLIC, ['.js'])) {
    const src = fs.readFileSync(f, 'utf8');
    assert.ok(!/setAttribute\(\s*['"]style['"]/.test(src), `${rel(f)}: setAttribute('style')`);
    assert.ok(!/style="/.test(src), `${rel(f)}: style=" in markup strings`);
    assert.ok(!/\beval\(|new Function\(/.test(src), `${rel(f)}: eval`);
  }
});

test('TC-Q-06 (U) no host names other than the pinned CDNs, the model storage and the WhatsApp share target', () => {
  // wa.me is the external share target of docs/04 §8.5 (a link to another app), never a host of this site.
  const allowed = new Set(['cdn.jsdelivr.net', 'unpkg.com', 'storage.googleapis.com', 'www.w3.org', 'wa.me']);
  const files = walk(PUBLIC, ['.js', '.html', '.css']).concat([path.join(ROOT, 'services', 'router.js'), path.join(ROOT, 'server.js')]);
  const found = [];
  for (const f of files) {
    for (const m of fs.readFileSync(f, 'utf8').matchAll(/\bhttps?:\/\/([a-z0-9.-]+\.[a-z]{2,})/gi)) {
      if (!allowed.has(m[1].toLowerCase())) { found.push(`${rel(f)}: ${m[1]}`); }
    }
  }
  assert.deepEqual(found, []);
});

// ---------------------------------------------------------------- UX-G1 design lint (docs/05 §2)

// Colour stops of a CSS gradient as 0–1 RGB triples: hex (#RGB, #RRGGBB, #RRGGBBAA), rgb() and rgba().
function gradientStops(g) {
  const out = [];
  for (const hex of g.match(/#[0-9a-f]{3,8}\b/gi) || []) {
    const h = hex.slice(1);
    const full = h.length <= 4 ? h.slice(0, 3).split('').map((c) => c + c).join('') : h.slice(0, 6);
    out.push([0, 2, 4].map((i) => parseInt(full.slice(i, i + 2), 16) / 255));
  }
  for (const m of g.matchAll(/rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)/gi)) { out.push([m[1], m[2], m[3]].map((v) => Number(v) / 255)); }
  return out;
}

function hueChroma(rgb) {
  const [r, g, b] = rgb;
  const max = Math.max(r, g, b); const min = Math.min(r, g, b); const c = max - min;
  let hue = 0;
  if (c) {
    if (max === r) { hue = 60 * (((g - b) / c) % 6); } else if (max === g) { hue = 60 * ((b - r) / c + 2); } else { hue = 60 * ((r - g) / c + 4); }
  }
  return [(hue + 360) % 360, c];
}

// docs/05 §2: a gradient is banned when a stop has hue 180–320°, chroma ≥ 0.12 and value ≥ 0.45 (bright and saturated),
// or uses a listed neon colour. Deep architectural navies such as #172554 (value 0.33) pass.
function gradientProblems(line) {
  const out = [];
  for (const g of line.match(/(?:linear|radial)-gradient\([^;]*\)/gi) || []) {
    if (/#(7c3aed|8b5cf6|a855f7|06b6d4|22d3ee)\b/i.test(g)) { out.push('banned gradient colour'); }
    for (const stop of gradientStops(g)) {
      const [hue, chroma] = hueChroma(stop);
      const value = Math.max(...stop);
      if (hue >= 180 && hue <= 320 && chroma >= 0.12 && value >= 0.45) { out.push(`gradient hue ${Math.round(hue)} chroma ${chroma.toFixed(2)}`); }
    }
  }
  return out;
}

test('UX-G1 gradient rule: neon and bright cool sweeps fail; daylight washes, white sheens and deep navies pass', () => {
  assert.ok(gradientProblems('background: linear-gradient(90deg, #7C3AED, #06B6D4);').length > 0);
  assert.ok(gradientProblems('background: linear-gradient(180deg, #2563EB 0%, #1D4ED8 100%);').length > 0);
  assert.ok(gradientProblems('background: linear-gradient(145deg, #0F172A 0%, #1E40AF 100%);').length > 0);
  assert.deepEqual(gradientProblems('background: linear-gradient(145deg, #0F172A 0%, #1E293B 60%, #172554 100%);'), []);
  assert.deepEqual(gradientProblems('background: linear-gradient(145deg, rgba(15, 23, 42, 0.92) 0%, rgba(30, 41, 59, 0.92) 60%, rgba(23, 37, 84, 0.92) 100%);'), []);
  assert.deepEqual(gradientProblems('background-image: linear-gradient(90deg, rgba(255, 255, 255, 0.05) 1px, transparent 1px);'), []);
  assert.ok(gradientProblems('background: radial-gradient(circle, rgba(139, 92, 246, 0.6), transparent);').length > 0);
  assert.ok(gradientProblems('background: linear-gradient(rgb(14, 165, 233), #FFF);').length > 0);
  assert.deepEqual(gradientProblems('background: linear-gradient(180deg, rgba(248, 250, 252, 0.87) 0%, rgba(239, 246, 255, 0.87) 55%, rgba(248, 250, 252, 0.87) 100%);'), []);
  assert.deepEqual(gradientProblems('background-image: linear-gradient(180deg, rgba(255, 255, 255, 0.12), rgba(255, 255, 255, 0));'), []);
  assert.deepEqual(gradientProblems('background: linear-gradient(180deg, #FFFFFF 0%, #F8FAFC 100%);'), []);
  assert.deepEqual(gradientProblems('background-image: linear-gradient(90deg, rgba(15, 23, 42, 0.05) 1px, transparent 1px);'), []);
});

test('UX-G1 design lint over public/**/*.css|html|js', () => {
  const problems = [];
  const files = walk(PUBLIC, ['.css', '.html', '.js']);
  const allow = /design-lint: allow/;
  for (const f of files) {
    const text = fs.readFileSync(f, 'utf8');
    const lines = text.split('\n');
    lines.forEach((line, i) => {
      if (allow.test(line)) { return; }
      const at = `${rel(f)}:${i + 1}`;
      if (/prefers-color-scheme:\s*dark/i.test(line) || /\[data-theme="dark"\]/i.test(line)) { problems.push(`${at} dark mode`); }
      if (/backdrop-filter/i.test(line)) { problems.push(`${at} backdrop-filter`); }
      const kf = line.match(/@keyframes\s+([\w-]+)/i);
      if (kf && /particle|blob|float|mesh|aurora/i.test(kf[1])) { problems.push(`${at} keyframes ${kf[1]}`); }
      for (const g of gradientProblems(line)) { problems.push(`${at} ${g}`); }
      for (const ch of line) {
        const cp = ch.codePointAt(0);
        if ((cp >= 0x1F300 && cp <= 0x1FAFF) || (cp >= 0x2600 && cp <= 0x27BF)) { problems.push(`${at} symbol glyph U+${cp.toString(16).toUpperCase()}`); }
      }
      if (path.extname(f) === '.css') {
        const br = line.match(/border-radius:\s*([^;]+);/i);
        if (br) {
          for (const v of br[1].split(/\s+/)) {
            const px = v.match(/^(\d+(?:\.\d+)?)px$/);
            if (px && Number(px[1]) > 16 && v !== '999px') { problems.push(`${at} border-radius ${v}`); }
          }
        }
        const bs = line.match(/box-shadow:\s*([^;]+);/i);
        if (bs && !/^(none|var\(--(e-[1-4]|shadow-card)\))$/.test(bs[1].trim())) {
          for (const part of bs[1].split(/,(?![^(]*\))/)) {
            const lens = part.replace(/rgba?\([^)]*\)/g, '').match(/-?\d*\.?\d+(px)?/g) || [];
            if (lens.length >= 4 && parseFloat(lens[3]) > 0) { problems.push(`${at} box-shadow spread`); }
            if (!/rgba\(\s*(15\s*,\s*23\s*,\s*42|2\s*,\s*6\s*,\s*23)\s*,/.test(part)) { problems.push(`${at} box-shadow colour`); }
          }
        }
      }
      if (path.extname(f) === '.html' && /style="/i.test(line)) { problems.push(`${at} style attribute`); }
    });
    if (path.extname(f) === '.css') {
      const imp = (text.match(/!important/g) || []).length;
      if (imp > 5) { problems.push(`${rel(f)} has ${imp} !important`); }
      const outside = text.replace(/@media\s*\(prefers-reduced-motion:\s*reduce\)\s*\{(?:[^{}]*\{[^{}]*\})*[^{}]*\}/g, '');
      if (/!important/.test(outside)) { problems.push(`${rel(f)} uses !important outside the reduced-motion block`); }
    }
  }
  for (const f of walk(PUBLIC, ['.png', '.jpg', '.jpeg', '.gif', '.webp'])) {
    const dir = rel(f).split(path.sep)[1];
    if (dir !== 'icons' && dir !== 'media') { problems.push(`${rel(f)} bitmap outside icons/ and media/`); }
  }
  for (const f of walk(PUBLIC, ['.html'])) {
    for (const m of fs.readFileSync(f, 'utf8').matchAll(/<img\b[^>]*src="([^"]+)"/gi)) {
      if (/^https?:/i.test(m[1])) { problems.push(`${rel(f)} remote image ${m[1]}`); }
    }
  }
  assert.deepEqual(problems, []);
});

// ---------------------------------------------------------------- UX-G2 contrast (docs/05 §3.4)

function tokens() {
  const css = fs.readFileSync(path.join(PUBLIC, 'tokens.css'), 'utf8');
  const out = {};
  for (const m of css.matchAll(/--(c-[a-z0-9-]+):\s*(#[0-9A-Fa-f]{6})\s*;/g)) { out[m[1]] = m[2]; }
  return out;
}
function lum(hex) {
  const c = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4)));
  return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
}
function ratio(a, b) { const x = lum(a); const y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); }

test('TC-AX-02 / UX-G2 contrast ratios computed from tokens.css match docs/05 §3.4 and meet their minimums', () => {
  const t = tokens();
  const bg = { white: '#FFFFFF', canvas: t['c-canvas'], corridor: t['c-corridor'], slate: t['c-slate-canvas'] };
  assert.equal(t['c-canvas'], '#F8FAFC');
  assert.equal(t['c-corridor'], '#F1F5F9');
  assert.equal(t['c-slate-canvas'], '#DCE4EE');
  const table = {
    'c-ink': [17.85, 17.06, 16.30, 13.92], 'c-muted': [7.58, 7.24, 6.92, 5.91], 'c-route': [6.70, 6.41, 6.12, 5.23],
    'c-access': [5.47, 5.23, 5.00, 4.27], 'c-amber': [3.19, 3.04, 2.91, 2.48], 'c-amber-ink': [7.09, 6.78, 6.47, 5.53],
    'c-crimson': [4.83, 4.62, 4.41, 3.77], 'c-refuge': [5.02, 4.80, 4.58, 3.92], 'c-exit': [5.02, 4.79, 4.58, 3.91],
    'c-wall': [14.63, 13.98, 13.35, 11.41], 'c-control-border': [4.76, 4.55, 4.34, 3.71], 'c-crimson-ink': [6.47, null, null, null]
  };
  for (const [tok, vals] of Object.entries(table)) {
    ['white', 'canvas', 'corridor', 'slate'].forEach((b, i) => {
      if (vals[i] === null) { return; }
      const r = ratio(t[tok], bg[b]);
      assert.ok(Math.abs(r - vals[i]) <= 0.011, `${tok} on ${b}: computed ${r.toFixed(2)}, documented ${vals[i]}`);
    });
  }
  // Text colours used on white and canvas meet 4.5:1; the hero text (ink, muted, cobalt links) meets 4.5:1 over the scrim.
  for (const tok of ['c-ink', 'c-muted', 'c-route', 'c-access', 'c-amber-ink', 'c-crimson', 'c-crimson-ink', 'c-refuge', 'c-exit']) {
    assert.ok(ratio(t[tok], '#FFFFFF') >= 4.5, `${tok} text on white`);
  }
  for (const tok of ['c-ink', 'c-muted', 'c-route']) { assert.ok(ratio(t[tok], bg.slate) >= 4.5, `${tok} on the slate canvas`); }
  // White text on fills (buttons, chips, ribbons, plaque bands); amber never carries white text.
  for (const tok of ['c-route', 'c-access', 'c-crimson', 'c-crimson-ink', 'c-exit', 'c-refuge', 'c-ink']) { assert.ok(ratio('#FFFFFF', t[tok]) >= 4.5, `white on ${tok}`); }
  assert.ok(Math.abs(ratio('#FFFFFF', t['c-amber']) - 3.19) <= 0.011);
  // Status chips: text on its own tint.
  const chips = [['c-route', 'c-route-50', 6.16], ['c-access', 'c-access-50', 5.25], ['c-amber-ink', 'c-amber-50', 6.84], ['c-crimson-ink', 'c-crimson-50', 5.91], ['c-refuge', 'c-refuge-50', 4.73], ['c-exit', 'c-exit-50', 4.79]];
  for (const [fg, tint, want] of chips) {
    const r = ratio(t[fg], t[tint]);
    assert.ok(Math.abs(r - want) <= 0.011 && r >= 4.5, `${fg} on ${tint}: ${r.toFixed(2)}`);
  }
  // Non-text: control borders and the amber-ink edge of moderate crowd bands reach 3:1.
  for (const b of ['white', 'canvas', 'corridor']) { assert.ok(ratio(t['c-control-border'], bg[b]) >= 3, `control border on ${b}`); }
  assert.ok(ratio(t['c-amber-ink'], bg.corridor) >= 3);
  // The focus ring (cobalt) reaches 3:1 against the page backgrounds it is drawn on.
  for (const b of ['white', 'canvas', 'corridor']) { assert.ok(ratio(t['c-route'], bg[b]) >= 3); }
});

test('UX-G2 plan zone tints, route casings, the two-tone theme and the button sheen keep their contrast (docs/05 §3.4–§3.6, §7.0)', () => {
  const css = fs.readFileSync(path.join(PUBLIC, 'tokens.css'), 'utf8');
  const z = {};
  for (const m of css.matchAll(/--(zone-[a-z-]+):\s*(#[0-9A-Fa-f]{6})\s*;/g)) { z[m[1]] = m[2]; }
  const t = tokens();
  const rooms = ['zone-corridor', 'zone-lab', 'zone-learn', 'zone-office', 'zone-exit', 'zone-refuge', 'zone-service', 'zone-stair', 'zone-lift', 'zone-amenity', 'zone-selected'];
  for (const f of rooms.concat(['zone-canvas'])) {
    assert.ok(z[f], `${f} is defined in tokens.css`);
    assert.ok(ratio(t['c-ink'], z[f]) >= 12.0, `ink on ${f}`);
    assert.ok(ratio(t['c-muted'], z[f]) >= 5.1, `muted on ${f}`);
    assert.ok(ratio(t['c-route'], z[f]) >= 4.5, `cobalt on ${f}`);
    assert.ok(ratio(t['c-wall'], z[f]) >= 9.8, `wall on ${f}`);
    for (const casing of ['#1E3A8A', '#134E4A', '#14532D', '#7C2D12']) { assert.ok(ratio(casing, z[f]) >= 6.1, `casing ${casing} on ${f}`); }
    for (const core of ['c-route', 'c-access', 'c-exit', 'c-refuge']) { assert.ok(ratio(t[core], z[f]) >= 3.3, `route core ${core} on ${f}`); }
  }
  // Room fills (the canvas aside) keep labels and walls well clear of the minimums (docs/05 §3.5).
  for (const f of rooms) {
    assert.ok(ratio(t['c-ink'], z[f]) >= 12.5, `ink on ${f}`);
    assert.ok(ratio(t['c-muted'], z[f]) >= 5.3, `muted on ${f}`);
    assert.ok(ratio(t['c-wall'], z[f]) >= 10.2, `wall on ${f}`);
    for (const casing of ['#1E3A8A', '#134E4A', '#14532D', '#7C2D12']) { assert.ok(ratio(casing, z[f]) >= 6.3, `casing ${casing} on ${f}`); }
  }
  // The renderer draws with the same values the tokens declare.
  const common = fs.readFileSync(path.join(PUBLIC, 'common.js'), 'utf8').toUpperCase();
  for (const hex of Object.values(z)) { assert.ok(common.includes(hex.toUpperCase()), `common.js uses ${hex}`); }
  // The navigator draws the same casings.
  const nav = fs.readFileSync(path.join(PUBLIC, 'navigator.js'), 'utf8').toUpperCase();
  for (const casing of ['#1E3A8A', '#134E4A', '#14532D', '#7C2D12']) { assert.ok(nav.includes(casing), `navigator.js casing ${casing}`); }
  // Two-tone theme (docs/05 §3.4 rule 4, §3.6): text on navy, measured against every hero stop and the scrim's worst case
  // (each stop at 0.92 over a white video frame).
  const over = (hex, a) => '#' + [1, 3, 5].map((i) => Math.round(parseInt(hex.slice(i, i + 2), 16) * a + 255 * (1 - a)).toString(16).padStart(2, '0')).join('').toUpperCase();
  const navy = [t['c-navy-900'], t['c-navy-800'], t['c-navy-blue']];
  assert.deepEqual(navy, ['#0F172A', '#1E293B', '#172554']);
  const scrim = navy.map((c) => over(c, 0.92));
  assert.equal(scrim[1], '#303A4B');
  for (const b of navy.concat(scrim)) {
    assert.ok(ratio(t['c-on-dark'], b) >= 10.9, `on-dark text on ${b}`);
    assert.ok(ratio(t['c-on-dark-muted'], b) >= 7.7, `on-dark muted text on ${b}`);
    assert.ok(ratio(t['c-on-dark-link'], b) >= 6.3, `on-dark links on ${b}`);
    for (const dot of ['#4ADE80', '#FBBF24', '#F87171']) { assert.ok(ratio(dot, b) >= 4.1, `luminous ${dot} on ${b}`); }
  }
  assert.ok(Math.abs(ratio(t['c-on-dark'], scrim[1]) - 10.95) <= 0.011);
  assert.ok(Math.abs(ratio(t['c-on-dark-muted'], scrim[1]) - 7.72) <= 0.011);
  assert.ok(Math.abs(ratio(t['c-on-dark-link'], scrim[1]) - 6.35) <= 0.011);
  assert.ok(ratio('#94A3B8', scrim[1]) < 4.5, '#94A3B8 stays off hero text');
  assert.ok(ratio(t['c-on-dark-border'], t['c-navy-900']) >= 3 && ratio(t['c-on-dark-border'], t['c-navy-800']) >= 3, 'control edges on navy');
  assert.ok(ratio(t['c-on-dark-link'], t['c-navy-900']) >= 3, 'focus ring on navy');
  // Slate surfaces carry ink, muted and cobalt text directly; coloured status text goes on white cards.
  for (const s of [t['c-slate-canvas'], t['c-panel']]) {
    for (const tok of ['c-ink', 'c-muted', 'c-route']) { assert.ok(ratio(t[tok], s) >= 4.5, `${tok} on ${s}`); }
    assert.ok(ratio(t['c-control-border'], s) >= 3, `control border on ${s}`);
    for (const tok of ['c-access', 'c-exit', 'c-refuge', 'c-crimson']) { assert.ok(ratio(t[tok], s) < 4.5, `${tok} text needs a white card on ${s}`); }
  }
  // Primary button sheen: white text on the lightest band (12 % white over cobalt) stays above 5.2:1.
  const sheen = '#' + [29, 78, 216].map((v) => Math.round(v + (255 - v) * 0.12).toString(16).padStart(2, '0')).join('');
  assert.ok(ratio('#FFFFFF', sheen) >= 5.2, `white on ${sheen}`);
});
