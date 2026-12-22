'use strict';
// Voice intent engine (docs/07 §6.4): TC-V-01, TC-V-04…08, TC-V-12 and the key parity of the dictionaries (dataset 2.0.0).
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
const START = 'G_ENTRANCE';

// docs/06 §4.9.1: utterance, tokens, intent, target codes, match, modifiers, confidence
const CORPUS = [
  ["Where is classroom A241?", "vere is klasrum a241", "WHERE_IS", ["2F_CLASSROOM_A241"], "exact", {}, 1],
  ["Take me to the HoD office", "take me to te hod ofise", "NAVIGATE", ["2F_HOD_A239"], "exact", {}, 1],
  ["How do I get to the seminar hall", "hov do i get to te seminar hal", "NAVIGATE", ["2F_ARYABHATA_HALL"], "exact", {}, 1],
  ["Navigate to room 245", "navigate to rum 245", "NAVIGATE", ["2F_CLASSROOM_A245"], "exact", {}, 1],
  ["Where is the nearest washroom?", "vere is te nearest vasrum", "WHERE_IS", ["2F_WC_E_GENTS", "2F_WC_E_LADIES", "2F_WC_GENTS", "2F_WC_LADIES", "2F_WC_N_GENTS", "2F_WC_N_LADIES"], "exact", {}, 1],
  ["Find the library", "find te library", "WHERE_IS", ["2F_CENTRAL_LIBRARY"], "exact", {}, 1],
  ["Show me the way to the Aryabhata hall", "sov me te vay to te aryabata hal", "NAVIGATE", ["2F_ARYABHATA_HALL"], "exact", {}, 1],
  ["I use a wheelchair, route to room 247", "i use a vilcair route to rum 247", "NAVIGATE", ["2F_CLASSROOM_A247_A248"], "exact", {"profile": "accessible"}, 1],
  ["Emergency! Where is the exit?", "emergensy vere is te eksit", "EMERGENCY_EXIT", null, null, {}, 1],
  ["There is smoke, get me out", "tere is smoke get me out", "EMERGENCY_EXIT", null, null, {}, 1],
  ["What is the placement of this college?", "vat is te plasement of tis kolege", "PLACEMENT_INFO", null, null, {"facet": "OVERVIEW"}, 1],
  ["What is the highest package?", "vat is te higest pakage", "PLACEMENT_INFO", null, null, {"facet": "HIGHEST"}, 0.8],
  ["Which companies recruited CSE students?", "vic kompanies rekruited kse students", "PLACEMENT_INFO", null, null, {"facet": "CSE"}, 1],
  ["What’s on the second floor?", "vats on te sekond flur", "FLOOR_INFO", null, null, {"floor": "2F"}, 0.7],
  ["Repeat that", "repeat tat", "REPEAT", null, null, {}, 1],
  ["Next step", "nekst step", "NEXT_STEP", null, null, {}, 1],
  ["Stop talking", "stop talking", "STOP", null, null, {}, 1],
  ["Send SOS", "send sos", "SOS", null, null, {}, 1],
  ["Step-free route please", "step fri route please", "ACCESSIBLE_ON", null, null, {"profile": "accessible"}, 0.9],
  ["Speak in Kannada", "speak in kanada", "LANGUAGE_KN", null, null, {}, 0.9],
  ["A238 ellide?", "a238 elide", "WHERE_IS", ["2F_STAFF_A238"], "room", {}, 1],
  ["HoD room ge route torsi", "hod rum ge route torsi", "NAVIGATE", ["2F_HOD_A239"], "exact", {}, 1],
  ["Wheelchair way beku", "vilcair vay beku", "ACCESSIBLE_ON", null, null, {"profile": "accessible"}, 0.9],
  ["Emergency exit yavdu?", "emergensy eksit yavdu", "EMERGENCY_EXIT", null, null, {}, 1],
  ["Store A 242 ge hogbeku", "store a242 ge hogbeku", "NAVIGATE", ["2F_STORE_A242"], "exact", {}, 1],
  ["IGNOU elli ide?", "ignou eli ide", "WHERE_IS", ["2F_IGNOU"], "exact", {}, 1],
  ["Ladies toilet ellide?", "ladies toilet elide", "WHERE_IS", ["2F_WC_E_LADIES", "2F_WC_LADIES", "2F_WC_N_LADIES"], "exact", {}, 1],
  ["Lift hattira kardukondu hogi", "lift hatira kardukondu hogi", "NAVIGATE", ["1F_LIFT", "2F_LIFT", "G_LIFT"], "exact", {}, 1],
  ["Placement details helu", "plasement details helu", "PLACEMENT_INFO", null, null, {"facet": "OVERVIEW"}, 1],
  ["Highest package eshtu?", "higest pakage estu", "PLACEMENT_INFO", null, null, {"facet": "HIGHEST"}, 0.8],
  ["Eradane mahadi alli enide?", "eradane mahadi ali enide", "FLOOR_INFO", null, null, {"floor": "2F"}, 0.7],
  ["Mettilu beda, lift alli hogona", "metilu beda lift ali hogona", "ACCESSIBLE_ON", null, null, {"profile": "accessible"}, 1],
  ["Benki ide, horage hogbeku", "benki ide horage hogbeku", "EMERGENCY_EXIT", null, null, {}, 1],
  ["Matte helu", "mate helu", "REPEAT", null, null, {}, 0.9],
  ["Room number innooru nalavattaidu ellide", "rum number 245 elide", "WHERE_IS", ["2F_CLASSROOM_A245"], "room", {}, 1],
  ["ಕ್ಲಾಸ್‌ರೂಮ್ ೨೪೧ ಎಲ್ಲಿದೆ?", "klasrum 241 elide", "WHERE_IS", ["2F_CLASSROOM_A241"], "room", {}, 1],
  ["ಎಚ್‌ಒಡಿ ಕಚೇರಿಗೆ ದಾರಿ ತೋರಿಸಿ", "ecodi kacerige dari torisi", "NAVIGATE", ["2F_HOD_A239"], "exact", {}, 1],
  ["ಹತ್ತಿರದ ಶೌಚಾಲಯ ಎಲ್ಲಿದೆ?", "hatirada saucalaya elide", "WHERE_IS", ["2F_WC_E_GENTS", "2F_WC_E_LADIES", "2F_WC_GENTS", "2F_WC_LADIES", "2F_WC_N_GENTS", "2F_WC_N_LADIES"], "exact", {}, 1],
  ["ತುರ್ತು ನಿರ್ಗಮನ ಎಲ್ಲಿದೆ?", "turtu nirgamana elide", "EMERGENCY_EXIT", null, null, {}, 1],
  ["ಪ್ಲೇಸ್‌ಮೆಂಟ್ ಎಷ್ಟು ಆಗಿದೆ?", "plesment estu agide", "PLACEMENT_INFO", null, null, {"facet": "OVERVIEW"}, 1]
];

test('TC-V-01 the 40-utterance corpus (40 of 40, tokens and confidence included)', () => {
  assert.equal(CORPUS.length, 40);
  let pass = 0;
  const failures = [];
  CORPUS.forEach(([u, tokens, intent, codes, match, mods, conf], i) => {
    const r = V.parse(u, index, { start: START, profile: 'standard', mode: 'normal', now: 1e9 });
    const ok = V.tokenize(u).join(' ') === tokens && r.intent === intent &&
      (!codes || (r.target && JSON.stringify(sorted(r.target.codes)) === JSON.stringify(sorted(codes)) && r.target.match === match)) &&
      (codes || !r.target) &&
      (!mods.profile || r.profile === mods.profile) && (!mods.facet || r.facet === mods.facet) && (!mods.floor || r.floor === mods.floor) &&
      r.confidence === conf;
    if (ok) { pass++; } else { failures.push(`${i + 1} ${u} → ${JSON.stringify({ tokens: V.tokenize(u).join(' '), intent: r.intent, target: r.target, profile: r.profile, facet: r.facet, floor: r.floor, confidence: r.confidence })}`); }
  });
  assert.ok(pass >= 34, `acceptance gate: ${pass}/40`);
  assert.equal(pass, 40, failures.join('\n'));
});

test('TC-V-04 numbers and room keys (docs/06 §4.6, §4.5.1)', () => {
  const cases = {
    '1 23': '123', '12 3': '123', 'twelve three': '123', 'one twenty three': '123', '೧೨೩': '123', 'nooru ippattu mooru': '123',
    'ಇನ್ನೂರ ಇಪ್ಪತ್ಮೂರು': '223', 'g zero two': 'g02', 'A 241': 'a241', 'two forty seven': '247', 'ಎ ಎರಡು ನಾಲ್ಕು ಒಂದು': 'a241',
    'two two three': '223', 'ondu eradu mooru': '123', 'one oh one': '101', 'twenty three': '23', 'hundred and twenty three': '123',
    'two hundred two': '202', 'eradu nooru eradu': '202', 'ippattondu': '21', 'ippatteradu': '22', 'ippatmooru': '23', 'ippattamooru': '23',
    'ಇಪ್ಪತ್ಮೂರು': '23', 'nooru': '100', 'ನೂರ': '100', 'nurondu': '101', 'ನೂರೊಂದು': '101', 'innooreradu': '202', 'ainooraidu': '505',
    'G 21': 'g21', 'ji zero two': 'g02', '02': '02', 'innooru nalavattaidu': '245', 'ಇನ್ನೂರ ನಲವತ್ತೆಂಟು': '248'
  };
  for (const [input, want] of Object.entries(cases)) { assert.equal(V.tokenize(input).join(' '), want, input); }
  for (const key of ['247', '248', 'a247', 'a248']) {
    const top = V.rankPlaces(key, index)[0];
    assert.deepEqual([top.code, top.score, top.level], ['2F_CLASSROOM_A247_A248', 1, 'room'], key);
  }
  for (const [key, code] of [['241', '2F_CLASSROOM_A241'], ['a241', '2F_CLASSROOM_A241'], ['239', '2F_HOD_A239'], ['242', '2F_STORE_A242']]) {
    const top = V.rankPlaces(key, index)[0];
    assert.deepEqual([top.code, top.level], [code, 'room'], key);
  }
});

test('TC-V-05 normalisation, transliteration and phonetic keys (docs/06 §4.2–§4.4.1)', () => {
  assert.equal(V.normalize("Where's Room 123"), 'wheres room 123');
  assert.equal(V.normalize("what's"), 'whats');
  assert.equal(V.normalize('A247 & A248').replace(/\s+/g, ' '), 'a247 and a248');
  assert.equal(V.transliterate('ಕೊಠಡಿ ೨೪೫'), 'kotadi 245');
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
  assert.deepEqual(rank('hod').slice(0, 4).map((r) => [r.code, r.score]),
    [['2F_HOD_A239', 0.95], ['2F_HOD_E_EAST', 0.85], ['2F_HOD_E_WEST', 0.85], ['2F_CLASSROOM_S_HOD', 0.75]]);
  const toilet = rank('toilet');
  assert.deepEqual(sorted(toilet.slice(0, 6).map((r) => r.code)), sorted(payload.nodes.filter((n) => n.type === 'AMENITY').map((n) => n.code)));
  toilet.slice(0, 6).forEach((r) => assert.equal(r.score, 0.95));
  assert.deepEqual([toilet[6].code, toilet[6].score], ['2F_CORR_E_WC', 0.75]);
  assert.deepEqual([rank('dra')[0].code, rank('dra')[0].level], ['2F_DRAWING_HALL', 'prefix']);
  assert.deepEqual([rank('cent lib')[0].code, rank('cent lib')[0].score, rank('cent lib')[0].level], ['2F_CENTRAL_LIBRARY', 0.75, 'token_prefix']);
  assert.deepEqual([rank('libary')[0].code, rank('libary')[0].score, rank('libary')[0].level], ['2F_CENTRAL_LIBRARY', 0.6445, 'fuzzy']);
  assert.deepEqual([rank('245')[0].code, rank('245')[0].score, rank('245')[0].level], ['2F_CLASSROOM_A245', 1, 'room']);
  assert.deepEqual([rank('247')[0].code, rank('247')[0].score, rank('247')[0].level], ['2F_CLASSROOM_A247_A248', 1, 'room']);
  assert.deepEqual(V.searchPlaces('dept off', index), []);
});

function d(from, codes, profile) { return R.nearest(graph, from, codes, profile || 'standard', EMPTY); }
function floorVars(code, l) { const f = floorOf(code); return { floor_lc: f.name.toLowerCase(), floor: l === 'kn' ? f.name_kn : f.name }; }
function landmark(code, l) { const n = V.landmarkOf(payload, code); return V.shortName(l === 'kn' ? n.name_kn : n.name); }

test('TC-V-07 worked answers render character for character (docs/06 §4.8)', () => {
  const ans = {};
  const toilets = payload.nodes.filter((n) => n.type === 'AMENITY').map((n) => n.code);
  const staff = ['2F_STAFF_A238', '2F_STAFF_A240', '2F_STAFF_A246', '2F_STAFF_EAST'];
  for (const l of ['en', 'kn']) {
    const a241 = d(START, ['2F_CLASSROOM_A241'])[0];
    ans['a241' + l] = V.format('voice.where.one_dist', l, Object.assign({ place: V.placeName(nodeOf('2F_CLASSROOM_A241'), l), landmark: landmark('2F_CLASSROOM_A241', l), d: Math.round(a241.distance_m) }, floorVars('2F', l)));
    const wc = d(START, toilets)[0];
    ans['wc' + l] = V.format('voice.where.nearest', l, Object.assign({ place: V.placeName(nodeOf(wc.code), l), d: Math.round(wc.distance_m) }, floorVars(nodeOf(wc.code).floor, l)));
    const st = d(START, staff)[0];
    ans['staff' + l] = V.format('voice.where.nearest', l, Object.assign({ place: V.placeName(nodeOf(st.code), l), d: Math.round(st.distance_m) }, floorVars(nodeOf(st.code).floor, l)));
    const r = R.route(graph, { from: START, to: '2F_HOD_A239', profile: 'standard' }, EMPTY).route;
    const routeWord = V.format('voice.route', l);
    ans['hod' + l] = V.format('voice.nav.ok', l, { Route: routeWord, route: routeWord, place: V.placeName(nodeOf('2F_HOD_A239'), l), d: Math.round(r.distance_m), t: Math.max(1, Math.round(r.eta_s / 60)), step: l === 'kn' ? r.instructions[0].text_kn : r.instructions[0].text_en });
    ans['floor' + l] = V.format('voice.floor.list', l, Object.assign({ rooms: V.floorRooms(payload, '2F', l) }, floorVars('2F', l)));
    ans['lib' + l] = V.format('voice.where.one', l, Object.assign({ place: V.placeName(nodeOf('2F_CENTRAL_LIBRARY'), l), landmark: landmark('2F_CENTRAL_LIBRARY', l) }, floorVars('2F', l)));
  }
  assert.equal(ans.a241en, "Class Room A241 is on the second floor, near the Staircase A2d, 81 m from you.");
  assert.equal(ans.a241kn, "ತರಗತಿ ಕೊಠಡಿ A241 — ಎರಡನೇ ಮಹಡಿ, ಮೆಟ್ಟಿಲು A2d ಹತ್ತಿರ, ನಿಮ್ಮಿಂದ 81 ಮೀಟರ್.");
  assert.equal(ans.wcen, "The nearest is Gents Toilet – Corr-Ad2, on the second floor, 73 m from you.");
  assert.equal(ans.wckn, "ಹತ್ತಿರದದು ಪುರುಷರ ಶೌಚಾಲಯ – Corr-Ad2 — ಎರಡನೇ ಮಹಡಿ, ನಿಮ್ಮಿಂದ 73 ಮೀಟರ್.");
  assert.equal(ans.staffen, "The nearest is Staff A238, on the second floor, 64 m from you.");
  assert.equal(ans.staffkn, "ಹತ್ತಿರದದು ಸಿಬ್ಬಂದಿ ಕೊಠಡಿ A238 — ಎರಡನೇ ಮಹಡಿ, ನಿಮ್ಮಿಂದ 64 ಮೀಟರ್.");
  assert.equal(ans.hoden, "Route to H.O.D A239: 64 m, about 1 min. Start at Ground Entrance – Lift Lobby. Turn left and walk 4 m toward Central Staircase.");
  assert.equal(ans.hodkn, "ವಿಭಾಗ ಮುಖ್ಯಸ್ಥರ ಕೊಠಡಿ A239 ಕಡೆಗೆ ಮಾರ್ಗ: 64 ಮೀಟರ್, ಸುಮಾರು 1 ನಿಮಿಷ. ಪ್ರಾರಂಭ: ನೆಲ ಮಹಡಿ ಪ್ರವೇಶ – ಲಿಫ್ಟ್ ಲಾಬಿ. ಎಡಕ್ಕೆ ತಿರುಗಿ, ಕೇಂದ್ರ ಮೆಟ್ಟಿಲು ಕಡೆಗೆ 4 ಮೀಟರ್ ನಡೆಯಿರಿ.");
  assert.equal(ans.flooren, "On the second floor: Central Library Books Section, Store A242, Class Room A243, Class Room A244, Class Room A241, Ladies Toilet, Gents Toilet, Class Room A245, Staff A246, Staff A240, H.O.D A239, IGNOU, and 19 more.");
  assert.equal(ans.floorkn, "ಎರಡನೇ ಮಹಡಿ: ಕೇಂದ್ರ ಗ್ರಂಥಾಲಯ, ಉಗ್ರಾಣ A242, ತರಗತಿ ಕೊಠಡಿ A243, ತರಗತಿ ಕೊಠಡಿ A244, ತರಗತಿ ಕೊಠಡಿ A241, ಮಹಿಳೆಯರ ಶೌಚಾಲಯ, ಪುರುಷರ ಶೌಚಾಲಯ, ತರಗತಿ ಕೊಠಡಿ A245, ಸಿಬ್ಬಂದಿ ಕೊಠಡಿ A246, ಸಿಬ್ಬಂದಿ ಕೊಠಡಿ A240, ವಿಭಾಗ ಮುಖ್ಯಸ್ಥರ ಕೊಠಡಿ A239, ಇಗ್ನೋ, ಮತ್ತು ಇನ್ನೂ 19.");
  assert.equal(ans.liben, "Central Library Books Section is on the second floor, near the Library Staircase.");
  assert.equal(ans.libkn, "ಕೇಂದ್ರ ಗ್ರಂಥಾಲಯ – ಪುಸ್ತಕ ವಿಭಾಗ — ಎರಡನೇ ಮಹಡಿ, ಗ್ರಂಥಾಲಯ ಮೆಟ್ಟಿಲು ಹತ್ತಿರ.");
  // Demo D7: the Kannada library answer with a start at the Ground Entrance.
  const libD = d(START, ['2F_CENTRAL_LIBRARY'])[0];
  assert.equal(V.format('voice.where.one_dist', 'kn', Object.assign({ place: V.placeName(nodeOf('2F_CENTRAL_LIBRARY'), 'kn'), landmark: landmark('2F_CENTRAL_LIBRARY', 'kn'), d: Math.round(libD.distance_m) }, floorVars('2F', 'kn'))),
    "ಕೇಂದ್ರ ಗ್ರಂಥಾಲಯ – ಪುಸ್ತಕ ವಿಭಾಗ — ಎರಡನೇ ಮಹಡಿ, ಗ್ರಂಥಾಲಯ ಮೆಟ್ಟಿಲು ಹತ್ತಿರ, ನಿಮ್ಮಿಂದ 103 ಮೀಟರ್.");
  assert.equal(V.parse('HoD room ge route torsi', index, { start: START }).target.codes[0], '2F_HOD_A239');
  assert.equal(V.parse('ಲೈಬ್ರರಿ ಎಲ್ಲಿದೆ?', index, { start: START }).target.codes[0], '2F_CENTRAL_LIBRARY');
  assert.equal(Math.round(R.route(graph, { from: START, to: '2F_HOD_A239', profile: 'standard' }, EMPTY).route.distance_m), 64);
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
  // docs/06 §4.9.2: id, utterance (or recogniser alternatives), context, expected parse
  const S = [
    ["S1", "Where is the east exit?", {}, {"intent": "WHERE_IS", "codes": ["G_EXIT_STAIRS_E"], "match": "exact", "profile": null, "facet": null, "floor": null, "conf": 1, "anaphora": false}],
    ["S2", "Where is the fire exit?", {}, {"intent": "EMERGENCY_EXIT", "codes": null, "match": null, "profile": null, "facet": null, "floor": null, "conf": 0.9, "anaphora": false}],
    ["S3", "wheelchair, there is a fire", {}, {"intent": "EMERGENCY_EXIT", "codes": null, "match": null, "profile": "accessible", "facet": null, "floor": null, "conf": 0.9, "anaphora": false}],
    ["S4", "Where is the first floor?", {}, {"intent": "WHERE_IS", "codes": null, "match": null, "profile": null, "facet": null, "floor": "1F", "conf": 0.8, "anaphora": false}],
    ["S5", "take the lift to the seminar hall", {}, {"intent": "NAVIGATE", "codes": ["2F_ARYABHATA_HALL"], "match": "exact", "profile": "accessible", "facet": null, "floor": null, "conf": 0.9, "anaphora": false}],
    ["S6", "Library ge lift alli hogona", {}, {"intent": "NAVIGATE", "codes": ["2F_CENTRAL_LIBRARY"], "match": "exact", "profile": "accessible", "facet": null, "floor": null, "conf": 1, "anaphora": false}],
    ["S7", "A 241", {"start": "G_ENTRANCE"}, {"intent": "NAVIGATE", "codes": ["2F_CLASSROOM_A241"], "match": "room", "profile": null, "facet": null, "floor": null, "conf": 0.5, "anaphora": false}],
    ["S8", "two forty seven", {"start": "G_ENTRANCE"}, {"intent": "NAVIGATE", "codes": ["2F_CLASSROOM_A247_A248"], "match": "room", "profile": null, "facet": null, "floor": null, "conf": 0.5, "anaphora": false}],
    ["S9", "staff room", {}, {"intent": "WHERE_IS", "codes": ["2F_STAFF_A238", "2F_STAFF_A240", "2F_STAFF_A246", "2F_STAFF_EAST"], "match": "exact", "profile": null, "facet": null, "floor": null, "conf": 0.5, "anaphora": false}],
    ["S10", "staff room", {"start": "G_ENTRANCE"}, {"intent": "NAVIGATE", "codes": ["2F_STAFF_A238", "2F_STAFF_A240", "2F_STAFF_A246", "2F_STAFF_EAST"], "match": "exact", "profile": null, "facet": null, "floor": null, "conf": 0.5, "anaphora": false}],
    ["S11", "ಇನ್ನೂರ ನಲವತ್ತೆಂಟು ಎಲ್ಲಿದೆ", {}, {"intent": "WHERE_IS", "codes": ["2F_CLASSROOM_A247_A248"], "match": "room", "profile": null, "facet": null, "floor": null, "conf": 1, "anaphora": false}],
    ["S12", "central staircase ellide", {}, {"intent": "WHERE_IS", "codes": ["2F_STAIRS_C"], "match": "exact", "profile": null, "facet": null, "floor": null, "conf": 1, "anaphora": false}],
    ["S13", "who is the dean", {}, {"intent": "PLACEMENT_INFO", "codes": null, "match": null, "profile": null, "facet": "CONTACT", "floor": null, "conf": 0.6, "anaphora": false}],
    ["S14", "What is the average package", {}, {"intent": "PLACEMENT_INFO", "codes": null, "match": null, "profile": null, "facet": "AVERAGE", "floor": null, "conf": 0.8, "anaphora": false}],
    ["S15", "HoD yelliddare", {}, {"intent": "WHERE_IS", "codes": ["2F_HOD_A239"], "match": "exact", "profile": null, "facet": null, "floor": null, "conf": 1, "anaphora": false}],
    ["S16", "ಲೈಬ್ರರಿ ಎಲ್ಲಿದೆ", {}, {"intent": "WHERE_IS", "codes": ["2F_CENTRAL_LIBRARY"], "match": "exact", "profile": null, "facet": null, "floor": null, "conf": 1, "anaphora": false}],
    ["S17", "ಆರ್ಯಭಟ ಹಾಲ್ ಎಲ್ಲಿದೆ", {}, {"intent": "WHERE_IS", "codes": ["2F_ARYABHATA_HALL"], "match": "exact", "profile": null, "facet": null, "floor": null, "conf": 1, "anaphora": false}],
    ["S18", "ಸಿಎಸ್‌ಇ ಆಫೀಸ್ ಎಲ್ಲಿದೆ", {}, {"intent": "WHERE_IS", "codes": ["2F_HOD_A239"], "match": "exact", "profile": null, "facet": null, "floor": null, "conf": 1, "anaphora": false}],
    ["S19", "ಸ್ಟಾಫ್ ರೂಮ್ ಎಲ್ಲಿದೆ", {}, {"intent": "WHERE_IS", "codes": ["2F_STAFF_A238", "2F_STAFF_A240", "2F_STAFF_A246", "2F_STAFF_EAST"], "match": "exact", "profile": null, "facet": null, "floor": null, "conf": 1, "anaphora": false}],
    ["S20", "ಡ್ರಾಯಿಂಗ್ ಹಾಲ್ ಎಲ್ಲಿದೆ", {}, {"intent": "WHERE_IS", "codes": ["2F_DRAWING_HALL"], "match": "exact", "profile": null, "facet": null, "floor": null, "conf": 1, "anaphora": false}],
    ["S21", "ಎಚ್‌ಒಡಿ ರೂಮ್ ಗೆ ರೂಟ್ ತೋರಿಸಿ", {}, {"intent": "NAVIGATE", "codes": ["2F_HOD_A239"], "match": "exact", "profile": null, "facet": null, "floor": null, "conf": 1, "anaphora": false}],
    ["S22", "ವೀಲ್‌ಚೇರ್ ದಾರಿ ಬೇಕು", {}, {"intent": "ACCESSIBLE_ON", "codes": null, "match": null, "profile": "accessible", "facet": null, "floor": null, "conf": 0.9, "anaphora": false}],
    ["S23", "ಎಮರ್ಜೆನ್ಸಿ ಎಕ್ಸಿಟ್ ಯಾವುದು", {}, {"intent": "EMERGENCY_EXIT", "codes": null, "match": null, "profile": null, "facet": null, "floor": null, "conf": 1, "anaphora": false}],
    ["S24", "ಹೈಯೆಸ್ಟ್ ಪ್ಯಾಕೇಜ್ ಎಷ್ಟು", {}, {"intent": "PLACEMENT_INFO", "codes": null, "match": null, "profile": null, "facet": "HIGHEST", "floor": null, "conf": 0.8, "anaphora": false}],
    ["S25", "ಮುಂದಿನ ಹಂತ", {}, {"intent": "NEXT_STEP", "codes": null, "match": null, "profile": null, "facet": null, "floor": null, "conf": 1, "anaphora": false}],
    ["S26", "ರಿಪೀಟ್", {}, {"intent": "REPEAT", "codes": null, "match": null, "profile": null, "facet": null, "floor": null, "conf": 0.9, "anaphora": false}],
    ["S27", "blah blah", {}, {"intent": "UNKNOWN", "codes": null, "match": null, "profile": null, "facet": null, "floor": null, "conf": 0, "anaphora": false}],
    ["S28", "take me there", { start: 'G_ENTRANCE', lastTarget: { codes: ['2F_CENTRAL_LIBRARY'], at: now - 30000 } }, {"intent": "NAVIGATE", "codes": ["2F_CENTRAL_LIBRARY"], "match": "context", "profile": null, "facet": null, "floor": null, "conf": 0.9, "anaphora": true}],
    ["S29", "take me there", { start: 'G_ENTRANCE', lastTarget: { codes: ['2F_CENTRAL_LIBRARY'], at: now - 130000 } }, {"intent": "NAVIGATE", "codes": null, "match": null, "profile": null, "facet": null, "floor": null, "conf": 0.9, "anaphora": false}],
    ["S30", ["where is the lap top", "where is the library"], {"start": "G_ENTRANCE"}, {"intent": "WHERE_IS", "codes": ["2F_CENTRAL_LIBRARY"], "match": "exact", "profile": null, "facet": null, "floor": null, "conf": 1, "anaphora": false, "alt": 1}],
    ["S31", ["where is the first floor", "where is the fire floor"], {}, {"intent": "WHERE_IS", "codes": null, "match": null, "profile": null, "facet": null, "floor": "1F", "conf": 0.8, "anaphora": false, "alt": 0}],
    ["S32", "ಸಹಾಯ", {}, {"intent": "HELP", "codes": null, "match": null, "profile": null, "facet": null, "floor": null, "conf": 0.6, "anaphora": false}],
    ["S33", "Kannada", {}, {"intent": "LANGUAGE_KN", "codes": null, "match": null, "profile": null, "facet": null, "floor": null, "conf": 0.6, "anaphora": false}],
    ["S34", "ಸಹಾಯ ಮಾಡಿ", {}, {"intent": "SOS", "codes": null, "match": null, "profile": null, "facet": null, "floor": null, "conf": 0.9, "anaphora": false}]
  ];
  assert.equal(S.length, 34);
  const failures = [];
  S.forEach(([id, u, ctx, e]) => {
    const r = V.parse(u, index, Object.assign({ now, profile: 'standard', mode: 'normal' }, ctx));
    const got = {
      intent: r.intent, codes: r.target ? sorted(r.target.codes) : null, match: r.target ? r.target.match : null, profile: r.profile,
      facet: r.facet || null, floor: r.floor || null, conf: r.confidence, anaphora: r.anaphora
    };
    if (e.alt !== undefined) { got.alt = r.alternative; }
    const want = Object.assign({}, e, { codes: e.codes ? sorted(e.codes) : null });
    if (JSON.stringify(got) !== JSON.stringify(want)) { failures.push(`${id} ${JSON.stringify(u)} → ${JSON.stringify(got)}`); }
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
  for (let k = 0; k < 20; k++) { CORPUS.forEach((c) => V.parse(c[0], index, { start: START })); }
  const perUtterance = Number(process.hrtime.bigint() - t0) / 1e6 / (20 * CORPUS.length);
  assert.ok(perUtterance < 50, `${perUtterance} ms`);
});
