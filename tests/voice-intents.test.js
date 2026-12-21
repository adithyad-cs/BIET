'use strict';
// Voice intent engine (docs/07 §6.4): TC-V-01, TC-V-04…08, TC-V-12 and the key parity of the dictionaries.
const test = require('node:test');
const assert = require('node:assert/strict');
const V = require('../public/voice.js');
const BW = require('../public/common.js');
const R = require('../services/router.js');
const db = require('../db.js');

const dataset = db.loadDataset();
const payload = db.buildGraphPayload(db.datasetMeta(dataset), db.rowsFromDataset(dataset, 'CSE_BLOCK'));
const kb = db.loadKnowledge().data;
const index = V.buildIndex(payload, kb);
const graph = R.createGraph(payload);
const EMPTY = R.mergeState(null, null);
const nodeOf = (c) => payload.nodes.find((n) => n.code === c);
const floorOf = (c) => payload.floors.find((f) => f.floor_code === c);
const sorted = (a) => a.slice().sort();

// docs/06 §4.9.1: utterance, tokens, intent, target codes, match, modifiers, confidence
const CORPUS = [
  ['Where is classroom 123?', 'vere is klasrum 123', 'WHERE_IS', ['1F_CR_123'], 'exact', {}, 1],
  ['Take me to the HoD office', 'take me to te hod ofise', 'NAVIGATE', ['G_HOD'], 'exact', {}, 1],
  ['How do I get to the seminar hall', 'hov do i get to te seminar hal', 'NAVIGATE', ['G_SEMINAR'], 'exact', {}, 1],
  ['Navigate to room 223', 'navigate to rum 223', 'NAVIGATE', ['2F_CR_223'], 'exact', {}, 1],
  ['Where is the nearest washroom?', 'vere is te nearest vasrum', 'WHERE_IS', ['G_WC', '1F_WC', '2F_WC'], 'exact', {}, 1],
  ['Find the library', 'find te library', 'WHERE_IS', ['2F_LIBRARY'], 'exact', {}, 1],
  ['Show me the way to the AI lab', 'sov me te vay to te ai lab', 'NAVIGATE', ['2F_LAB_AI'], 'exact', {}, 1],
  ['I use a wheelchair, route to lab 2', 'i use a vilcair route to lab 2', 'NAVIGATE', ['1F_LAB_2'], 'exact', { profile: 'accessible' }, 1],
  ['Emergency! Where is the exit?', 'emergensy vere is te eksit', 'EMERGENCY_EXIT', null, null, {}, 1],
  ['There is smoke, get me out', 'tere is smoke get me out', 'EMERGENCY_EXIT', null, null, {}, 1],
  ['What is the placement of this college?', 'vat is te plasement of tis kolege', 'PLACEMENT_INFO', null, null, { facet: 'OVERVIEW' }, 1],
  ['What is the highest package?', 'vat is te higest pakage', 'PLACEMENT_INFO', null, null, { facet: 'HIGHEST' }, 0.8],
  ['Which companies recruited CSE students?', 'vic kompanies rekruited kse students', 'PLACEMENT_INFO', null, null, { facet: 'CSE' }, 1],
  ['What’s on the second floor?', 'vats on te sekond flur', 'FLOOR_INFO', null, null, { floor: '2F' }, 0.7],
  ['Repeat that', 'repeat tat', 'REPEAT', null, null, {}, 1],
  ['Next step', 'nekst step', 'NEXT_STEP', null, null, {}, 1],
  ['Stop talking', 'stop talking', 'STOP', null, null, {}, 1],
  ['Send SOS', 'send sos', 'SOS', null, null, {}, 1],
  ['Step-free route please', 'step fri route please', 'ACCESSIBLE_ON', null, null, { profile: 'accessible' }, 0.9],
  ['Speak in Kannada', 'speak in kanada', 'LANGUAGE_KN', null, null, {}, 0.9],
  ['CSE lab ellide?', 'kse lab elide', 'WHERE_IS', ['G_LAB_1', '1F_LAB_2', '2F_LAB_AI', '2F_LAB_PROJ'], 'exact', {}, 1],
  ['HoD room ge route torsi', 'hod rum ge route torsi', 'NAVIGATE', ['G_HOD'], 'exact', {}, 1],
  ['Wheelchair way beku', 'vilcair vay beku', 'ACCESSIBLE_ON', null, null, { profile: 'accessible' }, 0.9],
  ['Emergency exit yavdu?', 'emergensy eksit yavdu', 'EMERGENCY_EXIT', null, null, {}, 1],
  ['Classroom 123 ge hogbeku', 'klasrum 123 ge hogbeku', 'NAVIGATE', ['1F_CR_123'], 'exact', {}, 1],
  ['Library elli ide?', 'library eli ide', 'WHERE_IS', ['2F_LIBRARY'], 'exact', {}, 1],
  ['Toilet ellide?', 'toilet elide', 'WHERE_IS', ['G_WC', '1F_WC', '2F_WC'], 'exact', {}, 1],
  ['Lift hattira kardukondu hogi', 'lift hatira kardukondu hogi', 'NAVIGATE', ['G_LIFT', '1F_LIFT', '2F_LIFT'], 'exact', {}, 1],
  ['Placement details helu', 'plasement details helu', 'PLACEMENT_INFO', null, null, { facet: 'OVERVIEW' }, 1],
  ['Highest package eshtu?', 'higest pakage estu', 'PLACEMENT_INFO', null, null, { facet: 'HIGHEST' }, 0.8],
  ['Modala mahadi alli enide?', 'modala mahadi ali enide', 'FLOOR_INFO', null, null, { floor: '1F' }, 0.7],
  ['Mettilu beda, lift alli hogona', 'metilu beda lift ali hogona', 'ACCESSIBLE_ON', null, null, { profile: 'accessible' }, 1],
  ['Benki ide, horage hogbeku', 'benki ide horage hogbeku', 'EMERGENCY_EXIT', null, null, {}, 1],
  ['Matte helu', 'mate helu', 'REPEAT', null, null, {}, 0.9],
  ['Room number nooru ippattu mooru ellide', 'rum number 123 elide', 'WHERE_IS', ['1F_CR_123'], 'room', {}, 1],
  ['ಕ್ಲಾಸ್‌ರೂಮ್ ೧೨೩ ಎಲ್ಲಿದೆ?', 'klasrum 123 elide', 'WHERE_IS', ['1F_CR_123'], 'exact', {}, 1],
  ['ಎಚ್‌ಒಡಿ ಕಚೇರಿಗೆ ದಾರಿ ತೋರಿಸಿ', 'ecodi kacerige dari torisi', 'NAVIGATE', ['G_HOD'], 'exact', {}, 1],
  ['ಹತ್ತಿರದ ಶೌಚಾಲಯ ಎಲ್ಲಿದೆ?', 'hatirada saucalaya elide', 'WHERE_IS', ['G_WC', '1F_WC', '2F_WC'], 'exact', {}, 1],
  ['ತುರ್ತು ನಿರ್ಗಮನ ಎಲ್ಲಿದೆ?', 'turtu nirgamana elide', 'EMERGENCY_EXIT', null, null, {}, 1],
  ['ಪ್ಲೇಸ್‌ಮೆಂಟ್ ಎಷ್ಟು ಆಗಿದೆ?', 'plesment estu agide', 'PLACEMENT_INFO', null, null, { facet: 'OVERVIEW' }, 1]
];

test('TC-V-01 the 40-utterance corpus (40 of 40, tokens and confidence included)', () => {
  let pass = 0;
  const failures = [];
  CORPUS.forEach(([u, tokens, intent, codes, match, mods, conf], i) => {
    const r = V.parse(u, index, { start: 'G_MAIN_ENT', profile: 'standard', mode: 'normal', now: 1e9 });
    const ok = V.tokenize(u).join(' ') === tokens && r.intent === intent &&
      (!codes || (r.target && JSON.stringify(sorted(r.target.codes)) === JSON.stringify(sorted(codes)) && r.target.match === match)) &&
      (!mods.profile || r.profile === mods.profile) && (!mods.facet || r.facet === mods.facet) && (!mods.floor || r.floor === mods.floor) &&
      r.confidence === conf;
    if (ok) { pass++; } else { failures.push(`${i + 1} ${u} → ${JSON.stringify({ tokens: V.tokenize(u).join(' '), intent: r.intent, target: r.target, profile: r.profile, facet: r.facet, floor: r.floor, confidence: r.confidence })}`); }
  });
  assert.ok(pass >= 34, `acceptance gate: ${pass}/40`);
  assert.equal(pass, 40, failures.join('\n'));
});

test('TC-V-04 numbers (docs/06 §4.6)', () => {
  const cases = {
    '1 23': '123', '12 3': '123', 'twelve three': '123', 'one twenty three': '123', '೧೨೩': '123', 'nooru ippattu mooru': '123',
    'ಇನ್ನೂರ ಇಪ್ಪತ್ಮೂರು': '223', 'g zero two': 'g02', 'two two three': '223', 'ondu eradu mooru': '123', 'one oh one': '101',
    'twenty three': '23', 'hundred and twenty three': '123', 'two hundred two': '202', 'eradu nooru eradu': '202', 'ippattondu': '21',
    'ippatteradu': '22', 'ippatmooru': '23', 'ippattamooru': '23', 'ಇಪ್ಪತ್ಮೂರು': '23', 'nooru': '100', 'ನೂರ': '100', 'nurondu': '101',
    'ನೂರೊಂದು': '101', 'innooreradu': '202', 'ainooraidu': '505', 'G 21': 'g21', 'ji zero two': 'g02', '02': '02'
  };
  for (const [input, want] of Object.entries(cases)) { assert.equal(V.tokenize(input).join(' '), want, input); }
});

test('TC-V-05 normalisation, transliteration and phonetic keys (docs/06 §4.2–§4.4.1)', () => {
  assert.equal(V.normalize("Where's Room 123"), 'wheres room 123');
  assert.equal(V.normalize("what's"), 'whats');
  assert.equal(V.normalize('AI & ML').replace(/\s+/g, ' '), 'ai and ml');
  assert.equal(V.transliterate('ಲ್ಯಾಬ್ ೨'), 'lab 2');
  assert.deepEqual(V.tokenize('step-free'), ['step', 'fri']);
  assert.deepEqual(V.tokenize('wheelchair'), ['vilcair']);
  const translit = [
    ['ಲ್ಯಾಬ್', 'lab', 'lab'], ['ವೀಲ್‌ಚೇರ್', 'vilcher', 'vilcer'], ['ಕ್ಲಾಸ್‌ರೂಮ್', 'klasrum', 'klasrum'], ['ಎಚ್‌ಒಡಿ', 'echodi', 'ecodi'],
    ['ಶೌಚಾಲಯ', 'shauchalaya', 'saucalaya'], ['ಮೆಟ್ಟಿಲು', 'mettilu', 'metilu'], ['ತೋರಿಸಿ', 'torisi', 'torisi'], ['ಹೋಗಬೇಕು', 'hogabeku', 'hogabeku'],
    ['ಪ್ಲೇಸ್‌ಮೆಂಟ್', 'plesment', 'plesment'], ['ಕಚೇರಿಗೆ', 'kacherige', 'kacerige'], ['ಎಲ್ಲಿದ್ದಾರೆ', 'elliddare', 'elidare'], ['೧೨೩', '123', '123'],
    ['ಒಂಬತ್ತು', 'ombattu', '9']
  ];
  for (const [kn, lat, key] of translit) {
    assert.equal(V.transliterate(kn), lat, kn);
    assert.equal(V.tokenize(kn).join(' '), key, kn);
  }
  const loan = { 'ಲಿಫ್ಟ್': 'lift', 'ವಾಶ್‌ರೂಮ್': 'vasrum', 'ರೂಮ್': 'rum', 'ರಾಂಪ್': 'ramp', 'ಲೈಬ್ರರಿ': 'laibrari', 'ಸಿಎಸ್‌ಇ': 'siesi' };
  for (const [kn, key] of Object.entries(loan)) { assert.equal(V.tokenize(kn).join(' '), key, kn); }
  const keys = {
    wheelchair: 'vilcair', placement: 'plasement', canteen: 'kantin', emergency: 'emergensy', hod: 'hod', cse: 'kse', aaytu: 'aytu',
    yelli: 'eli', physics: 'fysiks', shauchalaya: 'saucalaya', chair: 'cair', office: 'ofise', classroom: 'klasrum', exit: 'eksit',
    way: 'vay', mundhe: 'munde', nooru: 'nuru', ellide: 'elide', mettilu: 'metilu'
  };
  for (const [word, key] of Object.entries(keys)) { assert.equal(V.phoneticKey(word), key, word); }
  assert.equal(V.phoneticKey('123'), '123');
});

test('TC-V-06 place ranking (docs/06 §4.5.2)', () => {
  const rank = (q) => V.rankPlaces(V.tokenize(q).join(' '), index);
  const lab = rank('lab').slice(0, 7).map((r) => [r.code, r.score]);
  assert.deepEqual(lab, [['G_LAB_1', 0.95], ['1F_LAB_2', 0.95], ['2F_LAB_AI', 0.95], ['2F_LAB_PROJ', 0.95], ['G_LOBBY', 0.85], ['1F_LOBBY', 0.85], ['2F_LOBBY', 0.85]]);
  assert.equal(rank('sem')[0].code, 'G_SEMINAR');
  assert.equal(rank('sem')[0].level, 'prefix');
  const comp = rank('comp lab');
  assert.deepEqual(sorted(comp.map((r) => r.code)), sorted(['G_LAB_1', '1F_LAB_2', '2F_LAB_AI', '2F_LAB_PROJ']));
  comp.forEach((r) => assert.equal(r.score, 0.75));
  const lib = rank('libary');
  assert.equal(lib[0].code, '2F_LIBRARY');
  assert.equal(lib[0].score, 0.6445);
  assert.deepEqual([rank('123')[0].code, rank('123')[0].score, rank('123')[0].level], ['1F_CR_123', 1, 'room']);
  assert.deepEqual(V.searchPlaces('dept off', index), []);
});

function d(from, codes, profile) { return R.nearest(graph, from, codes, profile || 'standard', EMPTY); }
function floorVars(code, l) { const f = floorOf(code); return { floor_lc: f.name.toLowerCase(), floor: l === 'kn' ? f.name_kn : f.name }; }
function landmark(code, l) { const n = V.landmarkOf(payload, code); return V.shortName(l === 'kn' ? n.name_kn : n.name); }

test('TC-V-07 worked answers render character for character (docs/06 §4.8)', () => {
  const ans = {};
  for (const l of ['en', 'kn']) {
    const c123 = d('G_MAIN_ENT', ['1F_CR_123'])[0];
    ans['c123' + l] = V.format('voice.where.one_dist', l, Object.assign({ place: V.placeName(nodeOf('1F_CR_123'), l), landmark: landmark('1F_CR_123', l), d: Math.round(c123.distance_m) }, floorVars('1F', l)));
    const wc = d('G_MAIN_ENT', ['G_WC', '1F_WC', '2F_WC'])[0];
    ans['wc' + l] = V.format('voice.where.nearest', l, Object.assign({ place: V.placeName(nodeOf(wc.code), l), d: Math.round(wc.distance_m) }, floorVars(nodeOf(wc.code).floor, l)));
    const lab = d('G_MAIN_ENT', ['G_LAB_1', '1F_LAB_2', '2F_LAB_AI', '2F_LAB_PROJ'])[0];
    ans['lab' + l] = V.format('voice.where.nearest', l, Object.assign({ place: V.placeName(nodeOf(lab.code), l), d: Math.round(lab.distance_m) }, floorVars(nodeOf(lab.code).floor, l)));
    const r = R.route(graph, { from: 'G_MAIN_ENT', to: 'G_HOD', profile: 'standard' }, EMPTY).route;
    const routeWord = V.format('voice.route', l);
    ans['hod' + l] = V.format('voice.nav.ok', l, { Route: routeWord, route: routeWord, place: V.placeName(nodeOf('G_HOD'), l), d: Math.round(r.distance_m), t: Math.max(1, Math.round(r.eta_s / 60)), step: l === 'kn' ? r.instructions[0].text_kn : r.instructions[0].text_en });
    ans['floor' + l] = V.format('voice.floor.list', l, Object.assign({ rooms: V.floorRooms(payload, '2F', l) }, floorVars('2F', l)));
    ans['lib' + l] = V.format('voice.where.one', l, Object.assign({ place: V.placeName(nodeOf('2F_LIBRARY'), l), landmark: landmark('2F_LIBRARY', l) }, floorVars('2F', l)));
  }
  assert.equal(ans.c123en, 'Classroom 123 is on the first floor, near the East Staircase, 57 m from you.');
  assert.equal(ans.c123kn, 'ತರಗತಿ ಕೊಠಡಿ 123 — ಮೊದಲ ಮಹಡಿ, ಪೂರ್ವ ಮೆಟ್ಟಿಲು ಹತ್ತಿರ, ನಿಮ್ಮಿಂದ 57 ಮೀಟರ್.');
  assert.equal(ans.wcen, 'The nearest is Accessible Washroom, on the ground floor, 15 m from you.');
  assert.equal(ans.wckn, 'ಹತ್ತಿರದದು ಸುಗಮ್ಯ ಶೌಚಾಲಯ — ನೆಲ ಮಹಡಿ, ನಿಮ್ಮಿಂದ 15 ಮೀಟರ್.');
  assert.equal(ans.laben, 'The nearest is Computer Lab 1 - Programming Lab (G21), on the ground floor, 26 m from you.');
  assert.equal(ans.labkn, 'ಹತ್ತಿರದದು ಕಂಪ್ಯೂಟರ್ ಲ್ಯಾಬ್ 1 – ಪ್ರೋಗ್ರಾಮಿಂಗ್ ಲ್ಯಾಬ್ (G21) — ನೆಲ ಮಹಡಿ, ನಿಮ್ಮಿಂದ 26 ಮೀಟರ್.');
  assert.equal(ans.hoden, 'Route to HoD Chamber & CSE Department Office (G02): 26 m, about 1 min. Start at Main Entrance. Go up the 3 steps into Ground Floor Central Lobby.');
  assert.equal(ans.hodkn, 'ವಿಭಾಗ ಮುಖ್ಯಸ್ಥರ ಕೊಠಡಿ ಮತ್ತು ಸಿಎಸ್‌ಇ ವಿಭಾಗ ಕಚೇರಿ (G02) ಕಡೆಗೆ ಮಾರ್ಗ: 26 ಮೀಟರ್, ಸುಮಾರು 1 ನಿಮಿಷ. ಪ್ರಾರಂಭ: ಮುಖ್ಯ ದ್ವಾರ. 3 ಮೆಟ್ಟಿಲು ಹತ್ತಿ — ನೆಲ ಮಹಡಿ ಕೇಂದ್ರ ಲಾಬಿ ಕಡೆಗೆ.');
  assert.equal(ans.flooren, 'On the second floor: AI & Machine Learning Lab (201), Department Library & Reading Room (221), Refuge Area R-2 (222), Washroom, Project & Research Lab (202) and Classroom 223.');
  assert.equal(ans.floorkn, 'ಎರಡನೇ ಮಹಡಿ: ಎಐ ಮತ್ತು ಮಷೀನ್ ಲರ್ನಿಂಗ್ ಲ್ಯಾಬ್ (201), ವಿಭಾಗ ಗ್ರಂಥಾಲಯ ಮತ್ತು ವಾಚನಾಲಯ (221), ಆಶ್ರಯ ಪ್ರದೇಶ R-2 (222), ಶೌಚಾಲಯ, ಪ್ರಾಜೆಕ್ಟ್ ಮತ್ತು ಸಂಶೋಧನಾ ಲ್ಯಾಬ್ (202) ಮತ್ತು ತರಗತಿ ಕೊಠಡಿ 223.');
  assert.equal(ans.liben, 'Department Library & Reading Room (221) is on the second floor, near the West Staircase.');
  assert.equal(ans.libkn, 'ವಿಭಾಗ ಗ್ರಂಥಾಲಯ ಮತ್ತು ವಾಚನಾಲಯ (221) — ಎರಡನೇ ಮಹಡಿ, ಪಶ್ಚಿಮ ಮೆಟ್ಟಿಲು ಹತ್ತಿರ.');
  // Demo D7: the Kannada library answer with a start at the main entrance.
  const libD = d('G_MAIN_ENT', ['2F_LIBRARY'])[0];
  assert.equal(V.format('voice.where.one_dist', 'kn', Object.assign({ place: V.placeName(nodeOf('2F_LIBRARY'), 'kn'), landmark: landmark('2F_LIBRARY', 'kn'), d: Math.round(libD.distance_m) }, floorVars('2F', 'kn'))),
    'ವಿಭಾಗ ಗ್ರಂಥಾಲಯ ಮತ್ತು ವಾಚನಾಲಯ (221) — ಎರಡನೇ ಮಹಡಿ, ಪಶ್ಚಿಮ ಮೆಟ್ಟಿಲು ಹತ್ತಿರ, ನಿಮ್ಮಿಂದ 75 ಮೀಟರ್.');
  assert.equal(V.parse('HoD room ge route torsi', index, { start: 'G_MAIN_ENT' }).target.codes[0], 'G_HOD');
  assert.equal(V.parse('ಲೈಬ್ರರಿ ಎಲ್ಲಿದೆ?', index, { start: 'G_MAIN_ENT' }).target.codes[0], '2F_LIBRARY');
});

test('TC-V-08 knowledge questions map to their entries; nothing is invented', () => {
  const cases = [
    ['What is the placement of this college?', 'OVERVIEW', 'placement.overview'], ['What is the highest package?', 'HIGHEST', 'placement.highest'],
    ['Which companies recruited CSE students?', 'CSE', 'placement.cse'], ['Who is the dean', 'CONTACT', 'placement.contact'],
    ['How many companies came?', 'RECRUITERS', 'placement.recruiters'], ['What is the average package', 'AVERAGE', 'placement.average']
  ];
  for (const [q, facet, id] of cases) {
    const r = V.parse(q, index, {});
    assert.equal(r.intent, 'PLACEMENT_INFO', q);
    assert.equal(r.facet, facet, q);
    const entry = kb.entries.find((e) => e.intent === 'PLACEMENT_INFO' && e.facet === r.facet);
    assert.equal(entry.id, id);
    assert.ok(entry.facts && entry.facts.length > 0, `${id} has a fact table`);
    assert.equal(V.format('voice.kb.source_pending', 'en', { label: kb.provenance[entry.source].label_en, note: kb.provenance[entry.source].pending_note_en }),
      'Source: BIET Training & Placement cell, 2026 batch (figures pending T&P sign-off)');
  }
  assert.equal(V.parse('What is the hostel fee?', index, {}).intent, 'UNKNOWN');
});

test('TC-V-12 supplementary set S (34 of 34)', () => {
  const now = 1e6;
  const S = [
    ['Where is the west exit?', {}, 'WHERE_IS', ['G_EXIT_W']], ['Where is the fire exit?', {}, 'EMERGENCY_EXIT'],
    ['wheelchair, there is a fire', {}, 'EMERGENCY_EXIT', null, { profile: 'accessible' }], ['Where is the first floor?', {}, 'WHERE_IS', null, { floor: '1F', noTarget: true }],
    ['take the lift to the library', {}, 'NAVIGATE', ['2F_LIBRARY'], { profile: 'accessible' }], ['Library ge lift alli hogona', {}, 'NAVIGATE', ['2F_LIBRARY'], { profile: 'accessible' }],
    ['G 21', { start: 'G_MAIN_ENT' }, 'NAVIGATE', ['G_LAB_1'], { match: 'room' }], ['one twenty three', { start: 'G_MAIN_ENT' }, 'NAVIGATE', ['1F_CR_123'], { match: 'room' }],
    ['lab', {}, 'WHERE_IS', ['G_LAB_1', '1F_LAB_2', '2F_LAB_AI', '2F_LAB_PROJ']], ['lab', { start: 'G_MAIN_ENT' }, 'NAVIGATE', ['G_LAB_1', '1F_LAB_2', '2F_LAB_AI', '2F_LAB_PROJ']],
    ['ಇನ್ನೂರ ಇಪ್ಪತ್ಮೂರು ಎಲ್ಲಿದೆ', {}, 'WHERE_IS', ['2F_CR_223']], ['east staircase ellide', {}, 'WHERE_IS', ['G_STAIR_E', '1F_STAIR_E', '2F_STAIR_E']],
    ['who is the dean', {}, 'PLACEMENT_INFO', null, { facet: 'CONTACT' }], ['What is the average package', {}, 'PLACEMENT_INFO', null, { facet: 'AVERAGE' }],
    ['HoD yelliddare', {}, 'WHERE_IS', ['G_HOD']], ['ಲೈಬ್ರರಿ ಎಲ್ಲಿದೆ', {}, 'WHERE_IS', ['2F_LIBRARY']], ['ಎಐ ಲ್ಯಾಬ್ ಎಲ್ಲಿದೆ', {}, 'WHERE_IS', ['2F_LAB_AI']],
    ['ಸಿಎಸ್‌ಇ ಆಫೀಸ್ ಎಲ್ಲಿದೆ', {}, 'WHERE_IS', ['G_HOD']], ['ಫ್ಯಾಕಲ್ಟಿ ರೂಮ್ ಎಲ್ಲಿದೆ', {}, 'WHERE_IS', ['G_FACULTY']],
    ['ಸಿಎಸ್‌ಇ ಲ್ಯಾಬ್ ಎಲ್ಲಿದೆ', {}, 'WHERE_IS', ['G_LAB_1', '1F_LAB_2', '2F_LAB_AI', '2F_LAB_PROJ']], ['ಎಚ್‌ಒಡಿ ರೂಮ್ ಗೆ ರೂಟ್ ತೋರಿಸಿ', {}, 'NAVIGATE', ['G_HOD']],
    ['ವೀಲ್‌ಚೇರ್ ದಾರಿ ಬೇಕು', {}, 'ACCESSIBLE_ON'], ['ಎಮರ್ಜೆನ್ಸಿ ಎಕ್ಸಿಟ್ ಯಾವುದು', {}, 'EMERGENCY_EXIT'], ['ಹೈಯೆಸ್ಟ್ ಪ್ಯಾಕೇಜ್ ಎಷ್ಟು', {}, 'PLACEMENT_INFO', null, { facet: 'HIGHEST' }],
    ['ಮುಂದಿನ ಹಂತ', {}, 'NEXT_STEP'], ['ರಿಪೀಟ್', {}, 'REPEAT'], ['blah blah', {}, 'UNKNOWN'],
    ['take me there', { start: 'G_MAIN_ENT', lastTarget: { codes: ['2F_LIBRARY'], at: now - 30000 }, now }, 'NAVIGATE', ['2F_LIBRARY'], { match: 'context', anaphora: true }],
    ['take me there', { start: 'G_MAIN_ENT', lastTarget: { codes: ['2F_LIBRARY'], at: now - 130000 }, now }, 'NAVIGATE', null, { noTarget: true }],
    [['where is the lap', 'where is the lab'], { start: 'G_MAIN_ENT' }, 'WHERE_IS', ['G_LAB_1', '1F_LAB_2', '2F_LAB_AI', '2F_LAB_PROJ'], { alt: 1 }],
    [['where is the first floor', 'where is the fire floor'], {}, 'WHERE_IS', null, { floor: '1F', alt: 0 }],
    ['ಸಹಾಯ', {}, 'HELP'], ['Kannada', {}, 'LANGUAGE_KN'], ['ಸಹಾಯ ಮಾಡಿ', {}, 'SOS']
  ];
  assert.equal(S.length, 34);
  const failures = [];
  S.forEach(([u, ctx, intent, codes, mods], i) => {
    const m = mods || {};
    const r = V.parse(u, index, Object.assign({ now }, ctx));
    let ok = r.intent === intent;
    if (ok && codes) { ok = !!r.target && JSON.stringify(sorted(r.target.codes)) === JSON.stringify(sorted(codes)); }
    if (ok && m.match) { ok = r.target.match === m.match; }
    if (ok && m.anaphora) { ok = r.anaphora === true; }
    if (ok && m.profile) { ok = r.profile === m.profile; }
    if (ok && m.facet) { ok = r.facet === m.facet; }
    if (ok && m.floor) { ok = r.floor === m.floor; }
    if (ok && m.noTarget) { ok = !r.target; }
    if (ok && m.alt !== undefined) { ok = r.alternative === m.alt; }
    if (!ok) { failures.push(`S${i + 1} ${JSON.stringify(u)} → ${JSON.stringify(r)}`); }
  });
  assert.deepEqual(failures, []);
});

test('TC-V-12 every UI and voice string exists in both languages and none is empty', () => {
  for (const table of [BW.I18N, V.VOICE_TEXT]) {
    const en = Object.keys(table.en).sort(); const kn = Object.keys(table.kn).sort();
    assert.deepEqual(kn, en);
    for (const l of ['en', 'kn']) { for (const k of Object.keys(table[l])) { assert.ok(String(table[l][k]).trim().length > 0, `${l}.${k} is empty`); } }
  }
});

test('TC-V-11 (U) parse and place resolution stay far under 50 ms per utterance', () => {
  const t0 = process.hrtime.bigint();
  for (let k = 0; k < 20; k++) { CORPUS.forEach((c) => V.parse(c[0], index, { start: 'G_MAIN_ENT' })); }
  const perUtterance = Number(process.hrtime.bigint() - t0) / 1e6 / (20 * CORPUS.length);
  assert.ok(perUtterance < 50, `${perUtterance} ms`);
});
