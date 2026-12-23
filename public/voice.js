/*
 * Voice assistant (docs/06): VoiceIntent (UMD, pure, tested in Node) + VoiceController (browser only).
 * The server loads this same file for GET /api/nodes ranking (docs/04 §4.5).
 */
(function (root, factory) {
  'use strict';
  var api = factory();
  if (typeof module === 'object' && module.exports) {
    module.exports = api;
  } else {
    root.VoiceIntent = api;
  }
}(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var VERSION = '1.0.0';

  // ---------------------------------------------------------------- §4.3 Kannada transliteration

  var CONS = {
    0x0C95: 'k', 0x0C96: 'k', 0x0C97: 'g', 0x0C98: 'g', 0x0C99: 'n', 0x0C9A: 'ch', 0x0C9B: 'ch', 0x0C9C: 'j', 0x0C9D: 'j', 0x0C9E: 'n',
    0x0C9F: 't', 0x0CA0: 't', 0x0CA1: 'd', 0x0CA2: 'd', 0x0CA3: 'n', 0x0CA4: 't', 0x0CA5: 't', 0x0CA6: 'd', 0x0CA7: 'd', 0x0CA8: 'n',
    0x0CAA: 'p', 0x0CAB: 'f', 0x0CAC: 'b', 0x0CAD: 'b', 0x0CAE: 'm', 0x0CAF: 'y', 0x0CB0: 'r', 0x0CB1: 'r', 0x0CB2: 'l', 0x0CB3: 'l',
    0x0CB5: 'v', 0x0CB6: 'sh', 0x0CB7: 'sh', 0x0CB8: 's', 0x0CB9: 'h', 0x0CDE: 'l'
  };
  var VOWELS = {
    0x0C85: 'a', 0x0C86: 'a', 0x0C87: 'i', 0x0C88: 'i', 0x0C89: 'u', 0x0C8A: 'u', 0x0C8B: 'ru', 0x0CE0: 'ru', 0x0C8C: 'lu',
    0x0C8E: 'e', 0x0C8F: 'e', 0x0C90: 'ai', 0x0C92: 'o', 0x0C93: 'o', 0x0C94: 'au'
  };
  var SIGNS = {
    0x0CBE: 'a', 0x0CBF: 'i', 0x0CC0: 'i', 0x0CC1: 'u', 0x0CC2: 'u', 0x0CC3: 'ru', 0x0CC4: 'ru', 0x0CC6: 'e', 0x0CC7: 'e',
    0x0CC8: 'ai', 0x0CCA: 'o', 0x0CCB: 'o', 0x0CCC: 'au'
  };
  var VIRAMA = 0x0CCD, ANUSVARA = 0x0C82, VISARGA = 0x0C83, NUKTA = 0x0CBC, YA = 0x0CAF, AA = 0x0CBE;
  var LABIALS = { 0x0CAA: true, 0x0CAB: true, 0x0CAC: true, 0x0CAD: true, 0x0CAE: true };

  function codePoints(s) {
    var out = [];
    for (var i = 0; i < s.length; i++) {
      var c = s.codePointAt(i);
      out.push(c);
      if (c > 0xFFFF) { i++; }
    }
    return out;
  }

  function transliterate(text) {
    var cps = codePoints(String(text).normalize('NFC')).filter(function (c) { return c !== 0x200C && c !== 0x200D && c !== NUKTA; });
    var out = '';
    for (var i = 0; i < cps.length; i++) {
      var c = cps[i];
      if (CONS[c] !== undefined) {
        if (cps[i + 1] === VIRAMA && cps[i + 2] === YA && cps[i + 3] === AA) { out += CONS[c] + 'a'; i += 3; continue; }
        out += CONS[c];
        var n = cps[i + 1];
        if (n === VIRAMA) { i++; }
        else if (SIGNS[n] !== undefined) { out += SIGNS[n]; i++; }
        else { out += 'a'; }
      } else if (VOWELS[c] !== undefined) {
        out += VOWELS[c];
      } else if (SIGNS[c] !== undefined) {
        out += SIGNS[c];
      } else if (c === ANUSVARA) {
        var nx = cps[i + 1];
        out += (nx === undefined || LABIALS[nx] || VOWELS[nx] !== undefined || !isKannadaLetter(nx)) ? 'm' : 'n';
      } else if (c === VISARGA) {
        out += 'h';
      } else if (c >= 0x0CE6 && c <= 0x0CEF) {
        out += String(c - 0x0CE6);
      } else if (c === 0x0CD5 || c === 0x0CD6 || c === VIRAMA) {
        continue;
      } else {
        out += String.fromCodePoint(c);
      }
    }
    return out;
  }

  function isKannadaLetter(c) { return CONS[c] !== undefined || VOWELS[c] !== undefined; }

  // ---------------------------------------------------------------- §4.4.1 phonetic key

  function phoneticKey(token) {
    return String(token)
      .replace(/^ye(?=[a-z])/, 'e')
      .replace(/ph/g, 'f')
      .replace(/wh/g, 'v')
      .replace(/sh/g, 's')
      .replace(/ck/g, 'k')
      .replace(/ch/g, '\u0000')
      .replace(/c(?=[eiy])/g, 's')
      .replace(/c/g, 'k')
      .replace(/\u0000/g, 'c')
      .replace(/q/g, 'k').replace(/x/g, 'ks').replace(/w/g, 'v').replace(/z/g, 'j')
      .replace(/([kgjtdb])h/g, '$1')
      .replace(/aa/g, 'a').replace(/ee/g, 'i').replace(/ii/g, 'i').replace(/oo/g, 'u').replace(/uu/g, 'u')
      .replace(/([a-z])\1+/g, '$1');
  }

  function normalize(text) {
    return String(text).normalize('NFC').toLowerCase().replace(/&/g, ' and ').replace(/['’]/g, '');
  }

  // ---------------------------------------------------------------- §4.6 numbers

  var NUMBER_WORDS = {};
  function addNumberWords(list, kind) {
    list.forEach(function (pair) {
      pair[0].split(' ').forEach(function (w) { NUMBER_WORDS[phoneticKey(transliterate(w))] = { v: pair[1], kind: kind }; });
    });
  }
  addNumberWords([['zero', 0], ['one', 1], ['two', 2], ['three', 3], ['four', 4], ['five', 5], ['six', 6], ['seven', 7], ['eight', 8], ['nine', 9],
    ['sonne ಸೊನ್ನೆ', 0], ['ondu ಒಂದು', 1], ['eradu ಎರಡು', 2], ['mooru ಮೂರು', 3], ['naalku ನಾಲ್ಕು', 4], ['aidu ಐದು', 5],
    ['aaru ಆರು', 6], ['elu ಏಳು', 7], ['entu ಎಂಟು', 8], ['ombattu ಒಂಬತ್ತು', 9]], 'unit');
  addNumberWords([['ten', 10], ['eleven', 11], ['twelve', 12], ['thirteen', 13], ['fourteen', 14], ['fifteen', 15], ['sixteen', 16], ['seventeen', 17],
    ['eighteen', 18], ['nineteen', 19], ['hattu ಹತ್ತು', 10], ['hannondu ಹನ್ನೊಂದು', 11], ['hanneradu ಹನ್ನೆರಡು', 12], ['hadimooru ಹದಿಮೂರು', 13],
    ['hadinaalku ಹದಿನಾಲ್ಕು', 14], ['hadinaidu ಹದಿನೈದು', 15], ['hadinaaru ಹದಿನಾರು', 16], ['hadinelu ಹದಿನೇಳು', 17], ['hadinentu ಹದಿನೆಂಟು', 18],
    ['hattombattu ಹತ್ತೊಂಬತ್ತು', 19]], 'teen');
  addNumberWords([['twenty', 20], ['thirty', 30], ['forty', 40], ['fifty', 50], ['sixty', 60], ['seventy', 70], ['eighty', 80], ['ninety', 90],
    ['ippattu ಇಪ್ಪತ್ತು', 20], ['moovattu ಮೂವತ್ತು', 30], ['nalavattu ನಲವತ್ತು', 40], ['aivattu ಐವತ್ತು', 50], ['aravattu ಅರವತ್ತು', 60],
    ['eppattu ಎಪ್ಪತ್ತು', 70], ['embattu ಎಂಬತ್ತು', 80], ['tombattu ತೊಂಬತ್ತು', 90]], 'tens');
  addNumberWords([['hundred', 100]], 'hundredword');
  addNumberWords([['nooru ನೂರು', 100], ['innooru ಇನ್ನೂರು', 200], ['munnooru ಮುನ್ನೂರು', 300], ['naannooru ನಾನೂರು', 400], ['ainooru ಐನೂರು', 500],
    ['aarunooru ಆರುನೂರು', 600], ['elunooru ಏಳುನೂರು', 700], ['entunooru ಎಂಟುನೂರು', 800], ['ombainooru ಒಂಬೈನೂರು', 900]], 'hundreds');

  var TENS_STEMS = [['ipat', 20], ['muvat', 30], ['nalavat', 40], ['aivat', 50], ['aravat', 60], ['epat', 70], ['embat', 80], ['tombat', 90]];
  var UNIT_TAILS = [['ondu', 1], ['eradu', 2], ['muru', 3], ['nalku', 4], ['aidu', 5], ['aru', 6], ['elu', 7], ['entu', 8], ['ombatu', 9]];
  var HUNDRED_STEMS = [['ombainur', 900], ['entunur', 800], ['elunur', 700], ['arunur', 600], ['ainur', 500], ['nanur', 400], ['munur', 300], ['inur', 200], ['nur', 100]];

  function tensCompound(tok) {
    for (var i = 0; i < TENS_STEMS.length; i++) {
      var st = TENS_STEMS[i];
      if (tok.indexOf(st[0]) !== 0) { continue; }
      var rest = tok.slice(st[0].length);
      var cands = [rest];
      if (rest.charAt(0) === 'a' || rest.charAt(0) === 'u') { cands.push(rest.slice(1)); }
      for (var c = 0; c < cands.length; c++) {
        for (var u = 0; u < UNIT_TAILS.length; u++) {
          if (cands[c] === UNIT_TAILS[u][0]) { return st[1] + UNIT_TAILS[u][1]; }
        }
      }
    }
    return null;
  }

  function hundredsCompound(tok) {
    for (var i = 0; i < HUNDRED_STEMS.length; i++) {
      var st = HUNDRED_STEMS[i];
      if (tok.indexOf(st[0]) !== 0) { continue; }
      var rest = tok.slice(st[0].length);
      if (rest === 'u' || rest === 'a') { return st[1]; }
      var tails = [rest];
      if (rest.charAt(0) === 'u' || rest.charAt(0) === 'a') { tails.push(rest.slice(1)); }
      for (var t = 0; t < tails.length; t++) {
        var w = NUMBER_WORDS[tails[t]];
        if (w && w.v < 100 && w.kind !== 'hundredword') { return st[1] + w.v; }
        var tc = tensCompound(tails[t]);
        if (tc !== null) { return st[1] + tc; }
      }
    }
    return null;
  }

  function numberInfo(tok) {
    if (/^\d+$/.test(tok)) { return { v: Number(tok), kind: tok.length === 1 ? 'unit' : 'digits', raw: tok }; }
    if (NUMBER_WORDS[tok]) { return NUMBER_WORDS[tok]; }
    var tc = tensCompound(tok);
    if (tc !== null) { return { v: tc, kind: 'digits', raw: String(tc) }; }
    var hc = hundredsCompound(tok);
    if (hc !== null) { return { v: hc, kind: hc % 100 === 0 ? 'hundreds' : 'digits', raw: String(hc) }; }
    return null;
  }

  function isTwoDigit(x) { return x.kind === 'digits' && x.v >= 10 && x.v <= 99; }

  function evalRun(run) {
    if (run.length === 1) { return run[0].kind === 'digits' ? run[0].raw : String(run[0].v); }
    if (run.every(function (x) { return x.kind === 'unit'; })) { return run.map(function (x) { return String(x.v); }).join(''); }
    if (run.length === 2 && run[1].kind === 'unit' && (run[0].kind === 'teen' || (isTwoDigit(run[0]) && run[0].v % 10 !== 0))) {
      return String(run[0].v) + String(run[1].v);
    }
    var hasHundreds = run.some(function (x) { return x.kind === 'hundreds' || x.kind === 'hundredword'; });
    var total = 0, pending = 0, i = 0;
    if (run[0].kind === 'unit' && !hasHundreds && run[1] && (run[1].kind === 'tens' || run[1].kind === 'teen' || isTwoDigit(run[1]))) {
      total = run[0].v * 100;
      i = 1;
    }
    for (; i < run.length; i++) {
      var x = run[i];
      if (x.kind === 'hundredword') { total += (pending || 1) * 100; pending = 0; }
      else if (x.kind === 'hundreds') {
        if (pending) { total += pending * 100; pending = 0; } else { total += x.v; }
      } else { pending += x.v; }
    }
    return String(total + pending);
  }

  function joinNumbers(tokens) {
    var out = [];
    var run = [];
    var flush = function () { if (run.length) { out.push(evalRun(run)); run = []; } };
    for (var i = 0; i < tokens.length; i++) {
      var t = tokens[i];
      var info = numberInfo(t);
      if (info) { run.push(info); continue; }
      if (run.length && (t === 'oh' || t === 'o') && tokens[i + 1] !== undefined && numberInfo(tokens[i + 1])) { run.push({ v: 0, kind: 'unit' }); continue; }
      if (run.length && t === 'and' && tokens[i + 1] !== undefined && numberInfo(tokens[i + 1])) { continue; }
      flush();
      out.push(t);
    }
    flush();
    var res = [];
    for (var j = 0; j < out.length; j++) {
      if ((out[j] === 'g' || out[j] === 'ji') && /^\d{2}$/.test(out[j + 1] || '')) { res.push('g' + out[j + 1]); j++; }
      else if ((out[j] === 'a' || out[j] === 'e' || out[j] === 'ey') && /^\d{3}$/.test(out[j + 1] || '')) { res.push('a' + out[j + 1]); j++; }
      else { res.push(out[j]); }
    }
    return res;
  }

  // ---------------------------------------------------------------- §4.2 tokenize

  function tokenize(text) {
    var s = transliterate(normalize(text));
    s = s.replace(/[^a-z0-9\s]/g, ' ');
    var toks = s.split(/\s+/).filter(Boolean).map(phoneticKey);
    return joinNumbers(toks);
  }

  function keyOf(text) { return tokenize(text).join(' '); }

  // ---------------------------------------------------------------- Dice and token match

  function dice(a, b) {
    if (a === b) { return 1; }
    if (a.length < 2 || b.length < 2) { return 0; }
    var counts = {};
    var i;
    for (i = 0; i < a.length - 1; i++) { var g = a.slice(i, i + 2); counts[g] = (counts[g] || 0) + 1; }
    var inter = 0;
    for (i = 0; i < b.length - 1; i++) { var h = b.slice(i, i + 2); if (counts[h] > 0) { inter++; counts[h]--; } }
    return (2 * inter) / ((a.length - 1) + (b.length - 1));
  }

  var SUFFIXES = ['nali', 'dali', 'rali', 'ali', 'ninda', 'dinda', 'inda', 'ige', 'ke', 'ge', 'anu', 'nu', 'li'];

  function tokEq(p, t) {
    if (p === t) { return 1; }
    if (p.length >= 3 && t.length > p.length && t.indexOf(p) === 0 && SUFFIXES.indexOf(t.slice(p.length)) >= 0) { return 1; }
    if (p.length >= 5 && t.length >= 5 && dice(p, t) >= 0.8) { return 0.9; }
    return 0;
  }

  // ---------------------------------------------------------------- §4.4.2 lexicon and vocabularies

  var LEXICON = {
    EMERGENCY_EXIT: [["emergency", 1.0],["emergency exit", 1.0],["evacuate", 1.0],["evacuation", 1.0],["turtu", 1.0],["tuurtu", 1.0],["ತುರ್ತು", 1.0],["ಎಮರ್ಜೆನ್ಸಿ", 1.0],["fire", 0.9],["smoke", 0.9],["get me out", 0.9],["benki", 0.9],["ಬೆಂಕಿ", 0.9],["hoge", 0.9],["ಹೊಗೆ", 0.9],["horage hogbeku", 0.9],["horage hogabeku", 0.9],["ಹೊರಗೆ ಹೋಗಬೇಕು", 0.9],["exit yavdu", 0.9],["exit yavudu", 0.9],["get out", 0.8],["escape", 0.8],["apaya", 0.8],["ಅಪಾಯ", 0.8]],
    SOS: [["sos", 1.0],["ಎಸ್‌ಒಎಸ್", 1.0],["send sos", 1.0],["kapadi", 1.0],["ಕಾಪಾಡಿ", 1.0],["rescue", 0.9],["i am stuck", 0.9],["trapped", 0.9],["call for help", 0.9],["sahaya madi", 0.9],["ಸಹಾಯ ಮಾಡಿ", 0.9],["sikkiddini", 0.9],["ಸಿಕ್ಕಿದ್ದೇನೆ", 0.9],["stuck", 0.8],["help me", 0.7]],
    STOP: [["stop talking", 1.0],["stop", 0.9],["be quiet", 0.9],["nillisu", 0.9],["ನಿಲ್ಲಿಸು", 0.9],["quiet", 0.8],["silence", 0.8],["saaku", 0.8],["ಸಾಕು", 0.8]],
    CANCEL_ROUTE: [["cancel route", 1.0],["clear route", 1.0],["end navigation", 1.0],["stop navigation", 1.0],["route beda", 0.9],["ರೂಟ್ ಬೇಡ", 0.9]],
    NAVIGATE: [["take me there", 0.9],["take me to", 0.8],["navigate", 0.8],["navigate to", 0.8],["show me the way", 0.8],["how do i get", 0.8],["how do i reach", 0.8],["i want to go", 0.8],["kardukondu hogi", 0.8],["karedukondu hogi", 0.8],["ಕರೆದುಕೊಂಡು ಹೋಗಿ", 0.8],["go there", 0.8],["alli hogona", 0.8],["take me", 0.7],["directions", 0.7],["how to go", 0.7],["how to reach", 0.7],["guide me", 0.7],["torsi", 0.7],["torisi", 0.7],["ತೋರಿಸಿ", 0.7],["hogbeku", 0.7],["hogabeku", 0.7],["ಹೋಗಬೇಕು", 0.7],["hege hogodu", 0.7],["hege hoguvudu", 0.7],["ಹೇಗೆ ಹೋಗುವುದು", 0.7],["go to", 0.6],["direction", 0.6],["route", 0.6],["way to", 0.6],["hogona", 0.6],["ಹೋಗೋಣ", 0.6],["dari", 0.6],["ದಾರಿ", 0.6],["marga", 0.6],["ಮಾರ್ಗ", 0.6],["ರೂಟ್", 0.6],["illige", 0.6],["ಇಲ್ಲಿಗೆ", 0.6]],
    WHERE_IS: [["where is", 0.8],["wheres", 0.8],["ellide", 0.8],["ಎಲ್ಲಿದೆ", 0.8],["elli ide", 0.8],["ಎಲ್ಲಿ ಇದೆ", 0.8],["ellidare", 0.8],["ಎಲ್ಲಿದ್ದಾರೆ", 0.8],["elli iddare", 0.8],["ಎಲ್ಲಿ ಇದ್ದಾರೆ", 0.8],["location of", 0.7],["elli", 0.7],["ಎಲ್ಲಿ", 0.7],["where", 0.6],["which floor", 0.6],["yava floor", 0.6],["yava mahadi", 0.6],["ಯಾವ ಮಹಡಿ", 0.6],["find", 0.5]],
    ACCESSIBLE_ON: [["wheelchair", 0.9],["ವೀಲ್‌ಚೇರ್", 0.9],["step free", 0.9],["stepfree", 0.9],["no stairs", 0.9],["without stairs", 0.9],["avoid stairs", 0.9],["accessible route", 0.9],["gaali kurchi", 0.9],["ಗಾಲಿ ಕುರ್ಚಿ", 0.9],["mettilu beda", 0.9],["ಮೆಟ್ಟಿಲು ಬೇಡ", 0.9],["mettilu illade", 0.9],["ಮೆಟ್ಟಿಲು ಇಲ್ಲದೆ", 0.9],["by lift", 0.9],["via lift", 0.9],["via the lift", 0.9],["using the lift", 0.9],["use the lift", 0.9],["take the lift", 0.9],["lift alli", 0.9],["lift mulaka", 0.9],["ಲಿಫ್ಟ್ ಮೂಲಕ", 0.9],["ಲಿಫ್ಟ್‌ನಲ್ಲಿ", 0.9],["accessible", 0.8],["lift only", 0.7]],
    ACCESSIBLE_OFF: [["stairs are fine", 0.9],["normal route", 0.9],["standard route", 0.9],["mettilu parvagilla", 0.9],["ಮೆಟ್ಟಿಲು ಪರವಾಗಿಲ್ಲ", 0.9],["by stairs", 0.9],["via stairs", 0.9],["take the stairs", 0.9],["use the stairs", 0.9],["mettilu mulaka", 0.9],["ಮೆಟ್ಟಿಲು ಮೂಲಕ", 0.9],["stairs ok", 0.8]],
    PLACEMENT_INFO: [["placement", 1.0],["placements", 1.0],["training and placement", 1.0],["placement officer", 1.0],["ಪ್ಲೇಸ್‌ಮೆಂಟ್", 1.0],["t and p", 0.9],["tnp", 0.9],["tpo", 0.9],["placed", 0.8],["package", 0.8],["lpa", 0.8],["ctc", 0.8],["recruiters", 0.8],["recruiter", 0.8],["recruited", 0.8],["campus drive", 0.8],["ಪ್ಯಾಕೇಜ್", 0.8],["salary", 0.7],["udyoga", 0.7],["ಉದ್ಯೋಗ", 0.7],["sambala", 0.7],["ಸಂಬಳ", 0.7],["companies", 0.6],["company", 0.6],["hiring", 0.6],["job", 0.6],["jobs", 0.6],["drives", 0.6],["offers", 0.6],["dean", 0.6],["ಡೀನ್", 0.6],["ಕಂಪನಿ", 0.6],["kelasa", 0.6],["ಕೆಲಸ", 0.6]],
    CAMPUS_INFO: [["what is biet", 0.9],["about biet", 0.9],["about the college", 0.8],["about this college", 0.8],["about college", 0.8],["college name", 0.8],["which college", 0.7]],
    FLOOR_INFO: [["floor details", 0.8],["what is on", 0.7],["whats on", 0.7],["what is there on", 0.7],["rooms on", 0.7],["enide", 0.7],["ಏನಿದೆ", 0.7]],
    LANGUAGE_KN: [["speak kannada", 1.0],["kannadadalli helu", 1.0],["ಕನ್ನಡದಲ್ಲಿ ಹೇಳಿ", 1.0],["ಕನ್ನಡದಲ್ಲಿ ಹೇಳು", 1.0],["kannada li helu", 1.0],["in kannada", 0.9],["kannada please", 0.9],["kannada", 0.6],["ಕನ್ನಡ", 0.6]],
    LANGUAGE_EN: [["speak english", 1.0],["english alli helu", 1.0],["ಇಂಗ್ಲಿಷ್‌ನಲ್ಲಿ ಹೇಳಿ", 1.0],["in english", 0.9],["english please", 0.9],["english", 0.6],["ಇಂಗ್ಲಿಷ್", 0.6]],
    REPEAT: [["repeat that", 1.0],["say that again", 1.0],["repeat", 0.9],["ರಿಪೀಟ್", 0.9],["say again", 0.9],["matte helu", 0.9],["ಮತ್ತೆ ಹೇಳಿ", 0.9],["ಮತ್ತೆ ಹೇಳು", 0.9],["mattomme", 0.8],["ಮತ್ತೊಮ್ಮೆ", 0.8],["once more", 0.8],["innondu sala", 0.8],["again", 0.5]],
    NEXT_STEP: [["next step", 1.0],["mundina hanta", 1.0],["ಮುಂದಿನ ಹಂತ", 1.0],["next", 0.8],["then what", 0.7],["mundhe", 0.7],["munde", 0.7],["ಮುಂದೆ", 0.7],["aaytu", 0.6],["aytu", 0.6]],
    PREV_STEP: [["previous step", 1.0],["hindina hanta", 1.0],["ಹಿಂದಿನ ಹಂತ", 1.0],["previous", 0.8],["go back", 0.7],["hinde", 0.6],["ಹಿಂದೆ", 0.6]],
    ROOM_FREE: [["is it free", 0.9],["free now", 0.9],["available now", 0.9],["in session", 0.8],["occupied", 0.8],["free", 0.7],["available", 0.7],["vacant", 0.7],["khali ideya", 0.9],["ಖಾಲಿ ಇದೆಯಾ", 0.9],["khali", 0.7],["ಖಾಲಿ", 0.7]],
    FIND_FREE_ROOM: [["empty classroom", 1.0],["free classroom", 1.0],["vacant classroom", 1.0],["available classroom", 1.0],["empty class", 0.9],["empty room", 0.9],["free room", 0.9],["khali taragati", 1.0],["ಖಾಲಿ ತರಗತಿ", 1.0],["khali classroom", 1.0],["empty lab", 1.0],["free lab", 1.0]],
    HELP: [["what can you do", 0.9],["how does this work", 0.9],["how to use", 0.8],["help", 0.6],["sahaya", 0.6],["ಸಹಾಯ", 0.6],["hello", 0.5],["namaskara", 0.5],["ನಮಸ್ಕಾರ", 0.5],["hi", 0.4]]
  };

  var PRIORITY = ['EMERGENCY_EXIT', 'SOS', 'STOP', 'CANCEL_ROUTE', 'NAVIGATE', 'WHERE_IS', 'ROOM_FREE', 'FIND_FREE_ROOM', 'ACCESSIBLE_ON', 'ACCESSIBLE_OFF', 'PLACEMENT_INFO',
    'CAMPUS_INFO', 'FLOOR_INFO', 'LANGUAGE_KN', 'LANGUAGE_EN', 'REPEAT', 'NEXT_STEP', 'PREV_STEP', 'HELP'];

  var CATEGORIES = {
    WASHROOM: { words: ['washroom', 'toilet', 'restroom', 'bathroom', 'wc', 'loo', 'shauchalaya', 'ಶೌಚಾಲಯ', 'ಟಾಯ್ಲೆಟ್', 'ವಾಶ್‌ರೂಮ್', 'ಬಾತ್‌ರೂಮ್'], test: function (n) { return n.type === 'AMENITY'; } },
    LIFT: { words: ['lift', 'elevator', 'ಲಿಫ್ಟ್'], test: function (n) { return n.type === 'LIFT'; } },
    STAIRS: { words: ['stairs', 'staircase', 'stair', 'mettilu', 'ಮೆಟ್ಟಿಲು', 'ಸ್ಟೇರ್ಸ್', 'ಸ್ಟೇರ್‌ಕೇಸ್'], test: function (n) { return n.type === 'STAIRS'; } },
    LAB: { words: ['lab', 'labs', 'laboratory', 'computer lab', 'cse lab', 'ಲ್ಯಾಬ್', 'prayogalaya', 'ಪ್ರಯೋಗಾಲಯ'], test: function (n) { return n.type === 'LAB'; } },
    CLASSROOM: { words: ['classroom', 'class room', 'class', 'taragati', 'ತರಗತಿ', 'ಕ್ಲಾಸ್‌ರೂಮ್'], test: function (n) { return n.type === 'CLASSROOM'; } },
    EXIT: { words: ['exit', 'way out', 'nirgamana', 'ನಿರ್ಗಮನ', 'ಎಕ್ಸಿಟ್'], test: function (n) { return !!n.is_exit; } },
    REFUGE: { words: ['refuge', 'refuge area', 'safe room', 'ashraya', 'ಆಶ್ರಯ'], test: function (n) { return !!n.is_refuge; } },
    OFFICE: { words: ['office', 'kacheri', 'ಕಚೇರಿ', 'ಆಫೀಸ್'], test: function (n) { return n.type === 'OFFICE'; } }
  };

  var FLOOR_ORDINALS = {
    0: ['ground', 'ground floor', 'g floor', 'nela', 'nela mahadi', 'ನೆಲ', 'ನೆಲ ಮಹಡಿ'],
    1: ['first', 'first floor', '1st', '1st floor', 'modala', 'modala mahadi', 'ಮೊದಲ', 'ಮೊದಲ ಮಹಡಿ', 'ondane mahadi', 'ಒಂದನೇ ಮಹಡಿ'],
    2: ['second', 'second floor', '2nd', '2nd floor', 'eradane', 'eradane mahadi', 'ಎರಡನೇ', 'ಎರಡನೇ ಮಹಡಿ'],
    3: ['third', 'third floor', '3rd', '3rd floor', 'muurane mahadi', 'ಮೂರನೇ', 'ಮೂರನೇ ಮಹಡಿ'],
    4: ['fourth', 'fourth floor', '4th', '4th floor', 'naalkane mahadi', 'ನಾಲ್ಕನೇ', 'ನಾಲ್ಕನೇ ಮಹಡಿ']
  };

  var FACETS = [
    ['CONTACT', ['dean', 'officer', 'contact', 'who is', 'head of placement', 'tpo']],
    ['HIGHEST', ['highest', 'ಹೈಯೆಸ್ಟ್', 'maximum', 'top package', 'highest package', 'highest salary', 'garishta', 'ಗರಿಷ್ಠ', 'atyadhika', 'ಅತ್ಯಧಿಕ']],
    ['AVERAGE', ['average', 'ಆವರೇಜ್', 'avg', 'average package', 'sarasari', 'ಸರಾಸರಿ']],
    ['CSE', ['cse', 'computer science', 'ಸಿಎಸ್‌ಇ']],
    ['RECRUITERS', ['recruiters', 'recruiter', 'companies', 'company', 'kampani', 'ಕಂಪನಿ', 'ಕಂಪನಿಗಳು', 'recruited']]
  ];

  var STOP_WORDS = ['the', 'a', 'an', 'to', 'of', 'is', 'are', 'am', 'me', 'my', 'i', 'in', 'on', 'at', 'for', 'please', 'pls', 'near', 'nearest',
    'this', 'that', 'there', 'here', 'it', 'ge', 'ke', 'alli', 'hattira', 'hattirada', 'ಹತ್ತಿರ', 'ಹತ್ತಿರದ', 'floor', 'mahadi', 'ಮಹಡಿ'];

  var COMPILED = null;
  function compiled() {
    if (COMPILED) { return COMPILED; }
    var phrases = [];
    PRIORITY.forEach(function (intent) {
      (LEXICON[intent] || []).forEach(function (p) {
        var toks = tokenize(p[0]);
        if (toks.length) { phrases.push({ intent: intent, toks: toks, w: p[1], raw: p[0] }); }
      });
    });
    phrases.sort(function (a, b) {
      return (b.toks.length - a.toks.length) || (b.w - a.w) || (PRIORITY.indexOf(a.intent) - PRIORITY.indexOf(b.intent)) ||
        (a.raw < b.raw ? -1 : a.raw > b.raw ? 1 : 0);
    });
    var cats = Object.keys(CATEGORIES).map(function (c) {
      return { cat: c, keys: CATEGORIES[c].words.map(keyOf), test: CATEGORIES[c].test };
    });
    var facets = FACETS.map(function (f) { return { facet: f[0], keys: f[1].map(keyOf) }; });
    var stop = {};
    STOP_WORDS.forEach(function (w) { stop[keyOf(w)] = true; });
    COMPILED = { phrases: phrases, cats: cats, facets: facets, stop: stop };
    return COMPILED;
  }

  // ---------------------------------------------------------------- §4.5 index and ranking

  // Words that are not part of a person's name for matching (docs/06 §9.1).
  var NAME_TITLES = ['dr', 'prof', 'mr', 'mrs', 'ms', 'smt', 'sri', 'shri'];

  // Search forms of a staff row: full name, name without its title, each name word of at least 4 letters, KN name, aliases.
  function staffForms(st) {
    var out = [];
    var add = function (t) { var k = keyOf(t || ''); if (k && out.indexOf(k) < 0) { out.push(k); } };
    var raw = String(st.full_name || '').replace(/\./g, ' ');
    add(raw);
    var words = raw.split(/\s+/).filter(function (w) { return w && NAME_TITLES.indexOf(w.toLowerCase()) < 0; });
    add(words.join(' '));
    words.forEach(function (w) { if (w.length >= 4) { add(w); } });
    add(st.full_name_kn);
    (st.aliases || []).forEach(add);
    return out;
  }

  function buildIndex(graph, kb, extras) {
    var ex = extras || {};
    var over = {};
    (ex.overrides || []).forEach(function (o) { over[o.node_code] = o; });
    var nodes = (graph && graph.nodes) || [];
    var floors = (graph && graph.floors) || [];
    var entries = [];
    var roomKeys = {};
    var digitKeys = {};
    var byCode = {};
    var level = {};
    floors.forEach(function (f) { level[f.floor_code] = f.level_index; });
    nodes.forEach(function (n) {
      byCode[n.code] = n;
      var seen = {};
      var o = over[n.code];
      var forms = [n.name, n.name_kn].concat(n.aliases || []);
      if (o) { forms = forms.concat([o.display_name, o.display_name_kn], o.aliases || []); }
      forms.forEach(function (form) {
        if (!form) { return; }
        var k = keyOf(form);
        if (!k || seen[k]) { return; }
        seen[k] = true;
        entries.push({ key: k, code: n.code, tokens: k.split(' ') });
      });
      if (n.room_no) {
        var rk = String(n.room_no).toLowerCase().replace(/[\s-]/g, '');
        roomKeys[rk] = n.code;
        // Each letter-and-digits number in the room number, and its digits alone (docs/06 §4.5.1).
        (String(n.room_no).toLowerCase().match(/[a-z]+\s*\d+/g) || []).forEach(function (m) {
          var part = m.replace(/\s/g, '');
          roomKeys[part] = n.code;
          if (part !== rk) { entries.push({ key: part, code: n.code, tokens: [part], room: true }); }
          var digits = part.replace(/^[a-z]+/, '');
          digitKeys[digits] = digitKeys.hasOwnProperty(digits) && digitKeys[digits] !== n.code ? null : n.code;
        });
        entries.push({ key: rk, code: n.code, tokens: [rk], room: true });
      }
    });
    (ex.staff || []).forEach(function (st) {
      if (!byCode[st.node_code]) { return; }
      staffForms(st).forEach(function (k) { entries.push({ key: k, code: st.node_code, tokens: k.split(' '), staff: st }); });
    });
    Object.keys(digitKeys).forEach(function (d) {
      if (digitKeys[d] && !roomKeys[d]) {
        roomKeys[d] = digitKeys[d];
        entries.push({ key: d, code: digitKeys[d], tokens: [d], room: true });
      }
    });
    var floorPhrases = [];
    floors.forEach(function (f) {
      var words = [f.name, f.name_kn];
      if (f.short_label && String(f.short_label).length >= 2) { words.push(f.short_label); }
      (FLOOR_ORDINALS[f.level_index] || []).forEach(function (w) { words.push(w); });
      words.forEach(function (w) {
        if (!w) { return; }
        var k = keyOf(w);
        if (k) { floorPhrases.push({ floor: f.floor_code, key: k }); }
      });
    });
    return {
      entries: entries, roomKeys: roomKeys, byCode: byCode, level: level, floors: floors, floorPhrases: floorPhrases,
      kb: kb || null, nodes: nodes
    };
  }

  function tokenPrefix(qt, kt) {
    if (kt.length < qt.length) { return false; }
    var j = 0;
    for (var i = 0; i < qt.length; i++) {
      while (j < kt.length && kt[j].indexOf(qt[i]) !== 0) { j++; }
      if (j === kt.length) { return false; }
      j++;
    }
    return true;
  }

  var LEVEL_NAMES = { 1: 'room', 0.95: 'exact', 0.9: 'category', 0.85: 'prefix', 0.75: 'token_prefix' };

  function rankPlaces(q, index) {
    var query = String(q || '').trim();
    if (!query || !index) { return []; }
    var best = {};
    var put = function (code, score, level, staff) {
      var b = best[code];
      if (!b || score > b.score + 1e-9) { best[code] = { score: score, level: level, staff: staff ? [staff] : [] }; }
      else if (staff && Math.abs(score - b.score) < 1e-9 && b.staff.indexOf(staff) < 0) { b.staff.push(staff); }
    };
    var qt = query.split(' ');
    if (qt.length === 1 && index.roomKeys[query]) { put(index.roomKeys[query], 1, 'room'); }
    var cats = compiled().cats;
    for (var c = 0; c < cats.length; c++) {
      if (cats[c].keys.indexOf(query) >= 0) {
        index.nodes.forEach(function (n) { if (cats[c].test(n)) { put(n.code, 0.9, 'category'); } });
      }
    }
    index.entries.forEach(function (e) {
      if (e.room) { return; }
      if (e.key === query) { put(e.code, 0.95, 'exact', e.staff); return; }
      if (e.key.indexOf(query) === 0) { put(e.code, 0.85, 'prefix', e.staff); return; }
      if (tokenPrefix(qt, e.tokens)) { put(e.code, 0.75, 'token_prefix', e.staff); return; }
      var d = dice(query, e.key);
      if (d >= 0.6) { put(e.code, Math.round((0.6 + (d - 0.6) * 0.35) * 10000) / 10000, 'fuzzy', e.staff); }
    });
    return Object.keys(best).map(function (code) {
      var o = { code: code, score: best[code].score, level: best[code].level };
      if (best[code].staff.length) { o.staff = best[code].staff; }
      return o;
    })
      .sort(function (a, b) {
        return (b.score - a.score) || ((index.level[index.byCode[a.code].floor] || 0) - (index.level[index.byCode[b.code].floor] || 0)) ||
          (a.code < b.code ? -1 : a.code > b.code ? 1 : 0);
      });
  }

  function searchPlaces(text, index, limit) {
    var q = keyOf(text);
    var max = limit || 8;
    return rankPlaces(q, index).filter(function (r) {
      var n = index.byCode[r.code];
      return !n.is_transit || r.level === 'room' || r.level === 'exact' || r.level === 'category' || r.level === 'prefix';
    }).slice(0, max);
  }

  // ---------------------------------------------------------------- §4.4.3 scoring and §4.5.3 place finder

  function scoreIntents(tokens) {
    var c = compiled();
    var scores = {}; var matched = {};
    var used = tokens.map(function () { return false; });
    c.phrases.forEach(function (p) {
      var L = p.toks.length;
      for (var i = 0; i + L <= tokens.length; i++) {
        var free = true;
        for (var k = 0; k < L; k++) { if (used[i + k]) { free = false; break; } }
        if (!free) { continue; }
        var q = 1;
        for (var m = 0; m < L; m++) {
          var e = tokEq(p.toks[m], tokens[i + m]);
          if (!e) { q = 0; break; }
          if (e < q) { q = e; }
        }
        if (!q) { continue; }
        scores[p.intent] = Math.min(1, (scores[p.intent] || 0) + p.w * q);
        for (var u = 0; u < L; u++) { used[i + u] = true; }
        (matched[p.intent] = matched[p.intent] || []).push(p.raw);
        break;
      }
    });
    return { scores: scores, used: used, matched: matched };
  }

  function isFloorPhrase(key, index) {
    return index.floorPhrases.some(function (f) { return f.key === key; });
  }

  function findMention(tokens, used, index) {
    var c = compiled();
    var N = tokens.length;
    var best = null;
    for (var n = Math.min(5, N); n >= 1; n--) {
      for (var i = 0; i + n <= N; i++) {
        var free = true;
        for (var k = 0; k < n; k++) { if (used[i + k]) { free = false; break; } }
        if (!free) { continue; }
        var span = tokens.slice(i, i + n);
        var spanKey = span.join(' ');
        if (isFloorPhrase(spanKey, index)) { continue; }
        var variants = [spanKey];
        var last = span[n - 1];
        SUFFIXES.forEach(function (sfx) {
          if (last.length - sfx.length >= 3 && last.slice(-sfx.length) === sfx) {
            variants.push(span.slice(0, -1).concat([last.slice(0, -sfx.length)]).join(' '));
          }
        });
        var edgeStop = !!(c.stop[span[0]] || c.stop[span[n - 1]]);
        var cand = null;
        variants.forEach(function (key) {
          var ranked = rankPlaces(key, index);
          if (!ranked.length) { return; }
          var top = ranked[0];
          var ok = false;
          if (top.level === 'room' || top.level === 'exact' || top.level === 'category') { ok = true; }
          else if (top.level === 'prefix') { ok = key.length >= 4 && !edgeStop; }
          else if (top.level === 'token_prefix') { ok = key.length >= 4 && !edgeStop && n >= 2; }
          else { ok = key.length >= 5 && !edgeStop && top.score >= 0.6525 - 1e-9; }
          if (!ok) { return; }
          var tied = ranked.filter(function (r) { return Math.abs(r.score - top.score) < 1e-9; });
          var codes = tied.map(function (r) { return r.code; });
          var staff = [];
          tied.forEach(function (r) { (r.staff || []).forEach(function (st) { if (staff.indexOf(st) < 0) { staff.push(st); } }); });
          var category = null;
          c.cats.forEach(function (ct) { if (category === null && ct.keys.indexOf(key) >= 0) { category = ct.cat; } });
          var cc = { score: top.score, codes: codes, level: top.level, start: i, length: n, category: category, staff: staff };
          if (!cand || cc.score > cand.score + 1e-9) { cand = cc; }
        });
        if (!cand) { continue; }
        if (!best || cand.score > best.score + 1e-9 ||
            (Math.abs(cand.score - best.score) < 1e-9 && (cand.length > best.length || (cand.length === best.length && cand.start < best.start)))) {
          best = cand;
        }
      }
      if (best && best.score >= 0.85) { break; }
    }
    return best;
  }

  function findFloor(tokens, index) {
    var s = ' ' + tokens.join(' ') + ' ';
    var best = null;
    index.floorPhrases.forEach(function (f) {
      if (s.indexOf(' ' + f.key + ' ') >= 0 && (!best || f.key.length > best.key.length)) { best = f; }
    });
    return best ? best.floor : null;
  }

  function findFacet(tokens) {
    var s = ' ' + tokens.join(' ') + ' ';
    var facets = compiled().facets;
    for (var i = 0; i < facets.length; i++) {
      for (var k = 0; k < facets[i].keys.length; k++) {
        if (s.indexOf(' ' + facets[i].keys[k] + ' ') >= 0) { return facets[i].facet; }
      }
    }
    return 'OVERVIEW';
  }

  var CONTEXT_TTL_MS = 120000;

  function parseOne(text, index, ctx) {
    var cx = ctx || {};
    var tokens = tokenize(text);
    var sc = scoreIntents(tokens);
    var scores = sc.scores;
    var mention = findMention(tokens, sc.used, index);
    var intent = 'UNKNOWN';
    var conf = 0;
    if ((scores.EMERGENCY_EXIT || 0) >= 0.6) {
      intent = 'EMERGENCY_EXIT';
      conf = scores.EMERGENCY_EXIT;
    } else {
      if (mention) {
        scores.NAVIGATE = Math.min(1, (scores.NAVIGATE || 0) + 0.5);
        scores.WHERE_IS = Math.min(1, (scores.WHERE_IS || 0) + 0.5);
      }
      PRIORITY.forEach(function (k) { var v = scores[k] || 0; if (v > conf + 1e-9) { conf = v; intent = k; } });
      if ((intent === 'NAVIGATE' || intent === 'WHERE_IS') && Math.abs((scores.NAVIGATE || 0) - (scores.WHERE_IS || 0)) < 1e-9) {
        intent = cx.start ? 'NAVIGATE' : 'WHERE_IS';
      }
    }
    var profile = (scores.ACCESSIBLE_ON || 0) >= 0.7 ? 'accessible' : ((scores.ACCESSIBLE_OFF || 0) >= 0.7 ? 'standard' : null);
    if ((intent === 'ACCESSIBLE_ON' || intent === 'ACCESSIBLE_OFF') && mention) { intent = 'NAVIGATE'; }
    var result = {
      intent: intent, confidence: Math.round(conf * 100) / 100, tokens: tokens, target: null, profile: profile,
      floor: null, facet: null, anaphora: false, matched: sc.matched
    };
    if (conf < 0.45) {
      result.intent = 'UNKNOWN';
      return result;
    }
    if ((intent === 'NAVIGATE' || intent === 'WHERE_IS' || intent === 'ROOM_FREE') && mention) {
      result.target = { codes: mention.codes, match: mention.level, category: mention.category, span: [mention.start, mention.length] };
      if (mention.staff && mention.staff.length) { result.target.staff = mention.staff; }
    }
    if (intent === 'FIND_FREE_ROOM') {
      var labWords = compiled().cats.filter(function (ct) { return ct.cat === 'LAB'; })[0].keys;
      result.room_type = tokens.some(function (t) { return labWords.indexOf(t) >= 0; }) ? 'LAB' : 'CLASSROOM';
    }
    if (intent === 'NAVIGATE' && !mention && cx.lastTarget && typeof cx.now === 'number' && (cx.now - cx.lastTarget.at) <= CONTEXT_TTL_MS) {
      result.target = { codes: cx.lastTarget.codes.slice(), match: 'context', category: null, span: null };
      result.anaphora = true;
    }
    if (intent === 'FLOOR_INFO' || (intent === 'WHERE_IS' && !mention)) { result.floor = findFloor(tokens, index); }
    if (intent === 'PLACEMENT_INFO') { result.facet = findFacet(tokens); }
    return result;
  }

  function isComplete(r) {
    if (r.intent === 'UNKNOWN') { return false; }
    if (r.intent === 'NAVIGATE' || r.intent === 'WHERE_IS') { return !!(r.target && r.target.codes.length) || !!r.floor; }
    if (r.intent === 'ROOM_FREE') { return !!(r.target && r.target.codes.length); }
    return true;
  }

  function parse(input, index, ctx) {
    if (!Array.isArray(input)) { return parseOne(input, index, ctx); }
    var list = input.filter(function (x) { return typeof x === 'string' && x.trim(); });
    if (!list.length) { return parseOne('', index, ctx); }
    var parsed = list.map(function (t) { return parseOne(t, index, ctx); });
    var pick = -1;
    for (var i = 0; i < parsed.length; i++) { if (isComplete(parsed[i])) { pick = i; break; } }
    if (pick < 0) { for (var j = 0; j < parsed.length; j++) { if (parsed[j].intent !== 'UNKNOWN') { pick = j; break; } } }
    if (pick < 0) { pick = 0; }
    var out = parsed[pick];
    out.alternative = pick;
    return out;
  }

  // ---------------------------------------------------------------- §4.8 answer templates and helpers

  var VOICE_TEXT = {
    en: {
      'voice.where.one': '{place} is on the {floor_lc}, near the {landmark}.',
      'voice.where.one_dist': '{place} is on the {floor_lc}, near the {landmark}, {d} m from you.',
      'voice.where.nearest': 'The nearest is {place}, on the {floor_lc}, {d} m from you.',
      'voice.where.need_start': "I found {n} places: {list}. Scan a QR plaque or choose where you are, and I'll find the nearest.",
      'voice.where.none_reachable': 'I found {n} places, but none can be reached from here right now.',
      'voice.where.no_target': 'Which place are you looking for? For example: "Where is the library?"',
      'voice.staff.where': '{name} sits in {place}, on the {floor_lc}.',
      'voice.staff.many': 'I found {n} people with that name: {list}.',
      'voice.free.which': 'Which room? For example: "Is A245 free?"',
      'voice.free.none': 'There is no timetable for this building yet.',
      'voice.free.not_room': '{place} is not a classroom, lab or hall, so it has no timetable.',
      'voice.free.busy': '{place} is in session until {end}: {title}.',
      'voice.free.yes': '{place} is free now. The next session starts at {next}.',
      'voice.free.yes_day': '{place} is free for the rest of the day.',
      'voice.free.found': '{place} is free now, {d} m from you.',
      'voice.free.found_list': 'Free now: {list}.',
      'voice.free.none_free': 'No room of that kind is free right now.',
      'voice.free.sample': ' (sample timetable)',
      'voice.floor.list': 'On the {floor_lc}: {rooms}.',
      'voice.nav.ok': '{Route} to {place}: {d} m, about {t} min. {step}',
      'voice.nav.no_start': "Where are you now? Scan the nearest QR plaque or choose your location, and I'll show the route to {dest}.",
      'voice.nav.no_target': 'Where would you like to go? For example: "Take me to the HoD office."',
      'voice.nav.same': 'You are already at {place}.',
      'voice.nav.no_route.NO_PATH': "I couldn't find a route to {place} right now.",
      'voice.nav.no_route.NO_ACCESSIBLE_PATH': 'There is no step-free route to {place} right now.',
      'voice.nav.no_route.DESTINATION_BLOCKED': '{place} is closed because of a hazard.',
      'voice.nav.no_route.ORIGIN_BLOCKED': 'Your location is marked as a hazard. Press EMERGENCY EXIT.',
      'voice.nav.no_route.DESTINATION_NOT_ACCESSIBLE': '{place} cannot be reached step-free.',
      'voice.emergency.locked': 'Emergency mode is on. Follow the green route. When you are safe, press "I am safe".',
      'voice.sos.open': 'Press Send SOS to alert the rescue team. It shares your location.',
      'voice.stopped': 'Stopped.',
      'voice.cancel.ok': 'Route cleared.',
      'voice.cancel.none': 'There is no route to clear.',
      'voice.access.on': 'Step-free routes on. I will avoid stairs and steps.',
      'voice.access.off': 'Standard routes on. Stairs may be used.',
      'voice.lang.kn': 'OK, I will answer in Kannada.',
      'voice.lang.en': 'OK, I will answer in English.',
      'voice.repeat.none': 'There is nothing to repeat yet.',
      'voice.step.say': 'Step {i} of {n}. {text}',
      'voice.step.first': 'This is the first step.',
      'voice.step.last': 'This is the last step.',
      'voice.step.none': 'No route is active. Ask me for a place first.',
      'voice.help': 'You can ask: "Where is classroom A241?", "Take me to the HoD office", "Wheelchair way beku", "Emergency exit yavdu?" or "What is the placement of this college?"',
      'voice.unknown': "Sorry, I didn't understand that. Try one of these, or type your question.",
      'voice.kb.missing': "I don't have verified information about that yet.",
      'voice.err.not-allowed': 'Microphone is blocked. Allow it in your browser settings, or type instead.',
      'voice.err.no-speech': "I didn't hear anything. Tap the mic and speak, or type.",
      'voice.err.audio-capture': 'No microphone was found. You can type instead.',
      'voice.err.network': 'Voice input needs an internet connection in this browser. You can type instead.',
      'voice.err.language-not-supported': "Kannada voice input isn't available in this browser. Listening in English.",
      'voice.notice.short': "Your browser's speech service may process audio online. Nothing is stored by this app.",
      'voice.notice.full': "Voice input uses your browser's speech service. In some browsers, such as Chrome, the audio is sent to the browser maker's servers to be turned into text. This app never records or stores audio. Only the recognised text is used, and it stays on this device unless you ask for a route or send an SOS. Prefer not to? Type instead.",
      'voice.notice.no_kn_voice': 'No Kannada voice on this device, so answers are spoken in English. The Kannada text is shown on screen.',
      'voice.route': 'Route',
      'voice.route.accessible': 'Step-free route',
      'voice.dest.many': 'the nearest one',
      'voice.list.more': ', and {k} more',
      'voice.list.and': ' and ',
      'voice.list.item': '{short} on the {floor_lc}',
      'voice.kb.source': 'Source: {label}',
      'voice.kb.source_pending': 'Source: {label} ({note})',
      'voice.kb.source_verified': 'Source: {label} · verified {date}'
    },
    kn: {
      'voice.where.one': '{place} — {floor}, {landmark} ಹತ್ತಿರ.',
      'voice.where.one_dist': '{place} — {floor}, {landmark} ಹತ್ತಿರ, ನಿಮ್ಮಿಂದ {d} ಮೀಟರ್.',
      'voice.where.nearest': 'ಹತ್ತಿರದದು {place} — {floor}, ನಿಮ್ಮಿಂದ {d} ಮೀಟರ್.',
      'voice.where.need_start': '{n} ಸ್ಥಳಗಳು ಸಿಕ್ಕಿವೆ: {list}. ಹತ್ತಿರದದನ್ನು ತಿಳಿಯಲು QR ಫಲಕವನ್ನು ಸ್ಕ್ಯಾನ್ ಮಾಡಿ ಅಥವಾ ನಿಮ್ಮ ಸ್ಥಳವನ್ನು ಆರಿಸಿ.',
      'voice.where.none_reachable': '{n} ಸ್ಥಳಗಳು ಸಿಕ್ಕಿವೆ, ಆದರೆ ಇಲ್ಲಿಂದ ಈಗ ಯಾವುದನ್ನೂ ತಲುಪಲು ಸಾಧ್ಯವಿಲ್ಲ.',
      'voice.where.no_target': 'ಯಾವ ಸ್ಥಳವನ್ನು ಹುಡುಕುತ್ತಿದ್ದೀರಿ? ಉದಾಹರಣೆ: "ಲೈಬ್ರರಿ ಎಲ್ಲಿದೆ?"',
      'voice.staff.where': '{name} ಅವರು {floor_lc}ಯ {place} ನಲ್ಲಿ ಕುಳಿತುಕೊಳ್ಳುತ್ತಾರೆ.',
      'voice.staff.many': 'ಆ ಹೆಸರಿನ {n} ಜನರು ಸಿಕ್ಕಿದ್ದಾರೆ: {list}.',
      'voice.free.which': 'ಯಾವ ಕೊಠಡಿ? ಉದಾಹರಣೆ: "A245 ಖಾಲಿ ಇದೆಯಾ?"',
      'voice.free.none': 'ಈ ಕಟ್ಟಡಕ್ಕೆ ಇನ್ನೂ ವೇಳಾಪಟ್ಟಿ ಇಲ್ಲ.',
      'voice.free.not_room': '{place} ತರಗತಿ, ಲ್ಯಾಬ್ ಅಥವಾ ಸಭಾಂಗಣವಲ್ಲ, ಆದ್ದರಿಂದ ಅದಕ್ಕೆ ವೇಳಾಪಟ್ಟಿ ಇಲ್ಲ.',
      'voice.free.busy': '{place} ನಲ್ಲಿ {end} ರವರೆಗೆ ತರಗತಿ ನಡೆಯುತ್ತಿದೆ: {title}.',
      'voice.free.yes': '{place} ಈಗ ಖಾಲಿ ಇದೆ. ಮುಂದಿನ ಅವಧಿ {next} ಕ್ಕೆ.',
      'voice.free.yes_day': '{place} ಇಂದು ಉಳಿದ ದಿನ ಖಾಲಿ ಇದೆ.',
      'voice.free.found': '{place} ಈಗ ಖಾಲಿ ಇದೆ, ನಿಮ್ಮಿಂದ {d} ಮೀಟರ್.',
      'voice.free.found_list': 'ಈಗ ಖಾಲಿ: {list}.',
      'voice.free.none_free': 'ಈ ರೀತಿಯ ಯಾವ ಕೊಠಡಿಯೂ ಈಗ ಖಾಲಿ ಇಲ್ಲ.',
      'voice.free.sample': ' (ಮಾದರಿ ವೇಳಾಪಟ್ಟಿ)',
      'voice.floor.list': '{floor}: {rooms}.',
      'voice.nav.ok': '{place} ಕಡೆಗೆ {route}: {d} ಮೀಟರ್, ಸುಮಾರು {t} ನಿಮಿಷ. {step}',
      'voice.nav.no_start': 'ನೀವು ಈಗ ಎಲ್ಲಿದ್ದೀರಿ? ಹತ್ತಿರದ QR ಫಲಕವನ್ನು ಸ್ಕ್ಯಾನ್ ಮಾಡಿ ಅಥವಾ ನಿಮ್ಮ ಸ್ಥಳವನ್ನು ಆರಿಸಿ. ನಂತರ {dest} ಕಡೆಗೆ ಮಾರ್ಗ ತೋರಿಸುತ್ತೇನೆ.',
      'voice.nav.no_target': 'ಎಲ್ಲಿಗೆ ಹೋಗಬೇಕು? ಉದಾಹರಣೆ: "ಎಚ್‌ಒಡಿ ಕಚೇರಿಗೆ ದಾರಿ ತೋರಿಸಿ."',
      'voice.nav.same': 'ನೀವು ಈಗಾಗಲೇ {place} ಬಳಿ ಇದ್ದೀರಿ.',
      'voice.nav.no_route.NO_PATH': '{place} ಕಡೆಗೆ ಈಗ ಮಾರ್ಗ ಸಿಗಲಿಲ್ಲ.',
      'voice.nav.no_route.NO_ACCESSIBLE_PATH': '{place} ಕಡೆಗೆ ಈಗ ಮೆಟ್ಟಿಲು-ರಹಿತ ಮಾರ್ಗ ಇಲ್ಲ.',
      'voice.nav.no_route.DESTINATION_BLOCKED': 'ಅಪಾಯದ ಕಾರಣ {place} ಈಗ ಮುಚ್ಚಲಾಗಿದೆ.',
      'voice.nav.no_route.ORIGIN_BLOCKED': 'ನಿಮ್ಮ ಸ್ಥಳದಲ್ಲಿ ಅಪಾಯ ಗುರುತಿಸಲಾಗಿದೆ. ತುರ್ತು ನಿರ್ಗಮನ ಬಟನ್ ಒತ್ತಿ.',
      'voice.nav.no_route.DESTINATION_NOT_ACCESSIBLE': '{place} ಅನ್ನು ಮೆಟ್ಟಿಲು ಇಲ್ಲದೆ ತಲುಪಲು ಸಾಧ್ಯವಿಲ್ಲ.',
      'voice.emergency.locked': 'ತುರ್ತು ಮೋಡ್ ಚಾಲನೆಯಲ್ಲಿದೆ. ಹಸಿರು ಮಾರ್ಗವನ್ನು ಅನುಸರಿಸಿ. ಸುರಕ್ಷಿತವಾದ ನಂತರ "ನಾನು ಸುರಕ್ಷಿತವಾಗಿದ್ದೇನೆ" ಒತ್ತಿ.',
      'voice.sos.open': 'ರಕ್ಷಣಾ ತಂಡಕ್ಕೆ ತಿಳಿಸಲು "SOS ಕಳುಹಿಸಿ" ಒತ್ತಿ. ಇದು ನಿಮ್ಮ ಸ್ಥಳವನ್ನು ಹಂಚಿಕೊಳ್ಳುತ್ತದೆ.',
      'voice.stopped': 'ನಿಲ್ಲಿಸಲಾಗಿದೆ.',
      'voice.cancel.ok': 'ಮಾರ್ಗವನ್ನು ತೆಗೆದುಹಾಕಲಾಗಿದೆ.',
      'voice.cancel.none': 'ತೆಗೆದುಹಾಕಲು ಯಾವುದೇ ಮಾರ್ಗವಿಲ್ಲ.',
      'voice.access.on': 'ಮೆಟ್ಟಿಲು-ರಹಿತ ಮಾರ್ಗ ಆನ್ ಆಗಿದೆ. ಮೆಟ್ಟಿಲುಗಳನ್ನು ತಪ್ಪಿಸುತ್ತೇನೆ.',
      'voice.access.off': 'ಸಾಮಾನ್ಯ ಮಾರ್ಗ ಆನ್ ಆಗಿದೆ. ಮೆಟ್ಟಿಲುಗಳನ್ನು ಬಳಸಬಹುದು.',
      'voice.lang.kn': 'ಸರಿ, ಇನ್ನು ಮುಂದೆ ಕನ್ನಡದಲ್ಲಿ ಉತ್ತರಿಸುತ್ತೇನೆ.',
      'voice.lang.en': 'ಸರಿ, ಇನ್ನು ಮುಂದೆ ಇಂಗ್ಲಿಷ್‌ನಲ್ಲಿ ಉತ್ತರಿಸುತ್ತೇನೆ.',
      'voice.repeat.none': 'ಪುನರಾವರ್ತಿಸಲು ಇನ್ನೂ ಏನೂ ಇಲ್ಲ.',
      'voice.step.say': 'ಹಂತ {i}/{n}. {text}',
      'voice.step.first': 'ಇದು ಮೊದಲ ಹಂತ.',
      'voice.step.last': 'ಇದು ಕೊನೆಯ ಹಂತ.',
      'voice.step.none': 'ಯಾವುದೇ ಮಾರ್ಗ ಚಾಲನೆಯಲ್ಲಿಲ್ಲ. ಮೊದಲು ಸ್ಥಳವನ್ನು ಕೇಳಿ.',
      'voice.help': 'ಹೀಗೆ ಕೇಳಬಹುದು: "ಕ್ಲಾಸ್‌ರೂಮ್ A241 ಎಲ್ಲಿದೆ?", "ಎಚ್‌ಒಡಿ ಕಚೇರಿಗೆ ದಾರಿ ತೋರಿಸಿ", "ವೀಲ್‌ಚೇರ್ ದಾರಿ ಬೇಕು", "ತುರ್ತು ನಿರ್ಗಮನ ಎಲ್ಲಿದೆ?" ಅಥವಾ "ಪ್ಲೇಸ್‌ಮೆಂಟ್ ಎಷ್ಟು ಆಗಿದೆ?"',
      'voice.unknown': 'ಕ್ಷಮಿಸಿ, ಅರ್ಥವಾಗಲಿಲ್ಲ. ಇವುಗಳಲ್ಲಿ ಒಂದನ್ನು ಪ್ರಯತ್ನಿಸಿ, ಅಥವಾ ಟೈಪ್ ಮಾಡಿ.',
      'voice.kb.missing': 'ಅದರ ಬಗ್ಗೆ ಪರಿಶೀಲಿತ ಮಾಹಿತಿ ಇನ್ನೂ ನನ್ನ ಬಳಿ ಇಲ್ಲ.',
      'voice.err.not-allowed': 'ಮೈಕ್ರೋಫೋನ್ ಅನುಮತಿ ಇಲ್ಲ. ಬ್ರೌಸರ್ ಸೆಟ್ಟಿಂಗ್‌ನಲ್ಲಿ ಅನುಮತಿಸಿ, ಅಥವಾ ಟೈಪ್ ಮಾಡಿ.',
      'voice.err.no-speech': 'ಏನೂ ಕೇಳಿಸಲಿಲ್ಲ. ಮೈಕ್ ಒತ್ತಿ ಮಾತನಾಡಿ, ಅಥವಾ ಟೈಪ್ ಮಾಡಿ.',
      'voice.err.audio-capture': 'ಮೈಕ್ರೋಫೋನ್ ಸಿಗಲಿಲ್ಲ. ಬದಲಿಗೆ ಟೈಪ್ ಮಾಡಬಹುದು.',
      'voice.err.network': 'ಈ ಬ್ರೌಸರ್‌ನಲ್ಲಿ ಧ್ವನಿ ಇನ್‌ಪುಟ್‌ಗೆ ಇಂಟರ್ನೆಟ್ ಬೇಕು. ಬದಲಿಗೆ ಟೈಪ್ ಮಾಡಬಹುದು.',
      'voice.err.language-not-supported': 'ಈ ಬ್ರೌಸರ್‌ನಲ್ಲಿ ಕನ್ನಡ ಧ್ವನಿ ಇನ್‌ಪುಟ್ ಇಲ್ಲ. ಇಂಗ್ಲಿಷ್‌ನಲ್ಲಿ ಕೇಳುತ್ತಿದ್ದೇನೆ.',
      'voice.notice.short': 'ನಿಮ್ಮ ಬ್ರೌಸರ್‌ನ ಸ್ಪೀಚ್ ಸೇವೆ ಧ್ವನಿಯನ್ನು ಆನ್‌ಲೈನ್‌ನಲ್ಲಿ ಸಂಸ್ಕರಿಸಬಹುದು. ಈ ಆ್ಯಪ್ ಏನನ್ನೂ ಸಂಗ್ರಹಿಸುವುದಿಲ್ಲ.',
      'voice.notice.full': 'ಧ್ವನಿ ಇನ್‌ಪುಟ್ ನಿಮ್ಮ ಬ್ರೌಸರ್‌ನ ಸ್ಪೀಚ್ ಸೇವೆಯನ್ನು ಬಳಸುತ್ತದೆ. Chrome ನಂತಹ ಕೆಲವು ಬ್ರೌಸರ್‌ಗಳಲ್ಲಿ ಧ್ವನಿಯನ್ನು ಪಠ್ಯವಾಗಿ ಬದಲಿಸಲು ಬ್ರೌಸರ್ ಕಂಪನಿಯ ಸರ್ವರ್‌ಗಳಿಗೆ ಕಳುಹಿಸಲಾಗುತ್ತದೆ. ಈ ಆ್ಯಪ್ ಧ್ವನಿಯನ್ನು ರೆಕಾರ್ಡ್ ಮಾಡುವುದಿಲ್ಲ ಅಥವಾ ಸಂಗ್ರಹಿಸುವುದಿಲ್ಲ. ಗುರುತಿಸಿದ ಪಠ್ಯವನ್ನು ಮಾತ್ರ ಬಳಸಲಾಗುತ್ತದೆ; ನೀವು ಮಾರ್ಗ ಕೇಳದಿದ್ದರೆ ಅಥವಾ SOS ಕಳುಹಿಸದಿದ್ದರೆ ಅದು ಈ ಸಾಧನದಲ್ಲೇ ಇರುತ್ತದೆ. ಬೇಡವೇ? ಟೈಪ್ ಮಾಡಿ.',
      'voice.notice.no_kn_voice': 'ಈ ಸಾಧನದಲ್ಲಿ ಕನ್ನಡ ಧ್ವನಿ ಇಲ್ಲ, ಆದ್ದರಿಂದ ಉತ್ತರಗಳನ್ನು ಇಂಗ್ಲಿಷ್‌ನಲ್ಲಿ ಹೇಳಲಾಗುತ್ತದೆ. ಕನ್ನಡ ಪಠ್ಯವನ್ನು ಪರದೆಯ ಮೇಲೆ ತೋರಿಸಲಾಗಿದೆ.',
      'voice.route': 'ಮಾರ್ಗ',
      'voice.route.accessible': 'ಮೆಟ್ಟಿಲು-ರಹಿತ ಮಾರ್ಗ',
      'voice.dest.many': 'ಹತ್ತಿರದ ಸ್ಥಳ',
      'voice.list.more': ', ಮತ್ತು ಇನ್ನೂ {k}',
      'voice.list.and': ' ಮತ್ತು ',
      'voice.list.item': '{short} ({floor})',
      'voice.kb.source': 'ಮೂಲ: {label}',
      'voice.kb.source_pending': 'ಮೂಲ: {label} ({note})',
      'voice.kb.source_verified': 'ಮೂಲ: {label} · ದೃಢೀಕರಿಸಿದ ದಿನಾಂಕ {date}'
    }
  };

  function format(key, lang, vars) {
    var table = VOICE_TEXT[lang === 'kn' ? 'kn' : 'en'];
    var t = table[key];
    if (t === undefined) { t = VOICE_TEXT.en[key]; }
    if (t === undefined) { return ''; }
    var v = vars || {};
    return t.replace(/\{([a-zA-Z_]+)\}/g, function (m, name) { return v[name] !== undefined && v[name] !== null ? String(v[name]) : m; });
  }

  function shortName(name) {
    var s = String(name || '');
    var i = s.indexOf(' - ');
    if (i >= 0) { s = s.slice(0, i); }
    var j = s.indexOf(' – ');
    if (j >= 0) { s = s.slice(0, j); }
    return s.replace(/\s*\([^()]*\)\s*$/, '').trim();
  }

  function placeName(node, lang) {
    var nm = lang === 'kn' ? (node.name_kn || node.name) : node.name;
    var s = String(nm).replace(/\s*\([^()]*\)\s*$/, '').trim();
    if (node.room_no && s.indexOf(node.room_no) < 0) { s += ' (' + node.room_no + ')'; }
    return s;
  }

  function nodeOf(graph, code) {
    var list = graph.nodes || [];
    for (var i = 0; i < list.length; i++) { if (list[i].code === code) { return list[i]; } }
    return null;
  }

  function floorOf(graph, code) {
    var list = graph.floors || [];
    for (var i = 0; i < list.length; i++) { if (list[i].floor_code === code) { return list[i]; } }
    return null;
  }

  var LANDMARK_TYPES = { STAIRS: true, LIFT: true, LOBBY: true, ENTRANCE: true };

  function landmarkOf(graph, code) {
    var t = nodeOf(graph, code);
    if (!t) { return null; }
    var best = null; var bestD = Infinity;
    (graph.nodes || []).forEach(function (n) {
      if (n.code === t.code || n.floor !== t.floor || !LANDMARK_TYPES[n.type]) { return; }
      var d = Math.sqrt((n.x - t.x) * (n.x - t.x) + (n.y - t.y) * (n.y - t.y));
      if (d < bestD - 1e-9 || (Math.abs(d - bestD) < 1e-9 && best && n.code < best.code)) { best = n; bestD = d; }
    });
    return best;
  }

  function joinList(items, lang, maxItems) {
    var shown = items.slice(0, maxItems);
    var extra = items.length - shown.length;
    var andWord = format('voice.list.and', lang);
    var s;
    if (shown.length <= 1) { s = shown.join(''); }
    else if (extra > 0) { s = shown.join(', ') + format('voice.list.more', lang, { k: extra }); }
    else { s = shown.slice(0, -1).join(', ') + andWord + shown[shown.length - 1]; }
    return s;
  }

  function floorRooms(graph, floorCode, lang) {
    var ROOMS = { CLASSROOM: true, LAB: true, OFFICE: true, HALL: true, LIBRARY: true, AMENITY: true, REFUGE: true };
    var nodes = (graph.nodes || []).filter(function (n) { return n.floor === floorCode && ROOMS[n.type]; })
      .sort(function (a, b) { return (a.x - b.x) || (a.y - b.y) || (a.code < b.code ? -1 : 1); });
    var items = nodes.map(function (n) {
      var s = shortName(lang === 'kn' ? (n.name_kn || n.name) : n.name);
      if (n.room_no && s.indexOf(n.room_no) < 0) { s += ' (' + n.room_no + ')'; }
      return s;
    });
    return joinList(items, lang, 12);
  }

  function placeList(graph, codes, lang) {
    var level = {};
    (graph.floors || []).forEach(function (f) { level[f.floor_code] = f.level_index; });
    var nodes = codes.map(function (c) { return nodeOf(graph, c); }).filter(Boolean)
      .sort(function (a, b) { return (level[a.floor] - level[b.floor]) || (a.x - b.x) || (a.code < b.code ? -1 : 1); });
    var items = nodes.map(function (n) {
      var f = floorOf(graph, n.floor);
      return format('voice.list.item', lang, {
        short: shortName(lang === 'kn' ? (n.name_kn || n.name) : n.name),
        floor_lc: f ? String(f.name).toLowerCase() : n.floor,
        floor: f ? (lang === 'kn' ? f.name_kn : f.name) : n.floor
      });
    });
    return joinList(items, lang, 4);
  }

  return {
    version: VERSION,
    normalize: normalize,
    transliterate: transliterate,
    phoneticKey: phoneticKey,
    tokenize: tokenize,
    buildIndex: buildIndex,
    parse: parse,
    rankPlaces: rankPlaces,
    searchPlaces: searchPlaces,
    LEXICON: LEXICON,
    CATEGORIES: CATEGORIES,
    VOICE_TEXT: VOICE_TEXT,
    format: format,
    placeName: placeName,
    shortName: shortName,
    landmarkOf: landmarkOf,
    floorRooms: floorRooms,
    placeList: placeList
  };
}));

/*
 * VoiceController (browser only, docs/06 §2–§4.8): speech in and out, the voice panel, and one action plus one
 * answer per parse. The navigator connects it with attach(host).
 */
(function () {
  'use strict';
  if (typeof window === 'undefined' || typeof document === 'undefined') { return; }
  var VI = window.VoiceIntent;
  var BW = window.BW;
  if (!VI || !BW) { return; }

  var EXAMPLES = ['Where is classroom A241?', 'Staff room ellide?', 'HoD room ge route torsi', 'Wheelchair way beku', 'Emergency exit yavdu?', 'What is the placement of this college?'];
  var EMERGENCY_OK = { EMERGENCY_EXIT: true, SOS: true, STOP: true, ACCESSIBLE_ON: true, ACCESSIBLE_OFF: true, LANGUAGE_KN: true, LANGUAGE_EN: true, REPEAT: true, NEXT_STEP: true, PREV_STEP: true, HELP: true, UNKNOWN: true };
  var FACET_ORDER = ['OVERVIEW', 'HIGHEST', 'AVERAGE', 'CSE', 'RECRUITERS', 'CONTACT'];

  var host = null;
  var ui = { panel: null, opener: null, status: 'idle', thinkTimer: 0 };
  var rec = { obj: null, listening: false, timer: 0, finals: null, retriedEn: false, forceLang: null };
  var memory = { lastTarget: null, lastAnswer: null, pendingSpoken: {} };
  var tts = { gen: 0, warnedKn: false, voicesPromise: null };

  function tr(key, vars) { return BW.tr(key, vars); }
  function vt(key, lng, vars) { return VI.format(key, lng, vars); }
  function S() { return host ? host.state() : null; }
  function SR() { return window.SpeechRecognition || window.webkitSpeechRecognition || null; }
  function payload() { return S().payload; }
  function nodeOf(code) { var p = payload(); for (var i = 0; i < p.nodes.length; i++) { if (p.nodes[i].code === code) { return p.nodes[i]; } } return null; }
  function floorOf(code) { var p = payload(); for (var i = 0; i < p.floors.length; i++) { if (p.floors[i].floor_code === code) { return p.floors[i]; } } return null; }
  function both(fn) { return { en: fn('en'), kn: fn('kn') }; }

  // ---------------------------------------------------------------- speech output (§3.3)

  function loadVoices() {
    if (!('speechSynthesis' in window)) { return Promise.resolve([]); }
    var now = window.speechSynthesis.getVoices();
    if (now && now.length) { return Promise.resolve(now); }
    if (!tts.voicesPromise) {
      tts.voicesPromise = new Promise(function (resolve) {
        var done = false;
        var finish = function () { if (done) { return; } done = true; resolve(window.speechSynthesis.getVoices() || []); };
        window.speechSynthesis.addEventListener('voiceschanged', finish, { once: true });
        window.setTimeout(finish, 2000);
      });
    }
    return tts.voicesPromise;
  }

  function norm(l) { return String(l || '').replace(/_/g, '-').toLowerCase(); }

  function pickVoice(voices, lng) {
    if (lng === 'kn') {
      var kn = voices.filter(function (v) { return norm(v.lang).indexOf('kn') === 0; });
      return kn.filter(function (v) { return v.localService; })[0] || kn[0] || null;
    }
    var order = ['en-in', 'en-gb', 'en-us'];
    for (var i = 0; i < order.length; i++) {
      var hit = voices.filter(function (v) { return norm(v.lang) === order[i]; })[0];
      if (hit) { return hit; }
    }
    return voices.filter(function (v) { return norm(v.lang).indexOf('en') === 0; })[0] || voices.filter(function (v) { return v.default; })[0] || null;
  }

  function chunks(text) {
    var parts = String(text || '').replace(/([.?!\u0964])\s+/g, '$1\n').split('\n');
    var out = [];
    parts.forEach(function (p) {
      var s = p.trim();
      while (s.length > 160) {
        var cut = s.lastIndexOf(', ', 160);
        if (cut < 60) { cut = s.lastIndexOf(' ', 160); }
        if (cut < 1) { cut = 160; }
        out.push(s.slice(0, cut + 1).trim());
        s = s.slice(cut + 1).trim();
      }
      if (s) { out.push(s); }
    });
    var merged = [];
    out.forEach(function (c) {
      var last = merged[merged.length - 1];
      if (last && last.length + c.length + 1 <= 160) { merged[merged.length - 1] = last + ' ' + c; } else { merged.push(c); }
    });
    return merged;
  }

  function cancelSpeech() {
    tts.gen++;
    if ('speechSynthesis' in window) { window.speechSynthesis.cancel(); }
  }

  function speak(textEn, textKn) {
    if (!('speechSynthesis' in window) || !(textEn || textKn)) { return; }
    cancelSpeech();
    var gen = tts.gen;
    loadVoices().then(function (voices) {
      if (gen !== tts.gen) { return; }
      var uiLang = BW.lang;
      var knVoice = pickVoice(voices, 'kn');
      var useKn = uiLang === 'kn' && !!knVoice && !!textKn;
      if (uiLang === 'kn' && !knVoice && !tts.warnedKn) {
        tts.warnedKn = true;
        showNote(vt('voice.notice.no_kn_voice', 'kn'));
      }
      var voice = useKn ? knVoice : pickVoice(voices, 'en');
      var started = false;
      chunks(useKn ? textKn : (textEn || textKn)).forEach(function (c) {
        var u = new window.SpeechSynthesisUtterance(c);
        if (voice) { u.voice = voice; u.lang = voice.lang; } else { u.lang = useKn ? 'kn-IN' : 'en-IN'; }
        u.rate = 0.95; u.pitch = 1; u.volume = 1;
        u.onstart = function () { started = true; if (ui.panel) { ui.panel.setAttribute('data-speaking', 'true'); } };
        u.onend = function () { if (ui.panel) { ui.panel.removeAttribute('data-speaking'); } };
        window.speechSynthesis.speak(u);
      });
      window.setTimeout(function () {
        if (started || gen !== tts.gen) { return; }
        offerTapToHear(textEn, textKn);
      }, 1500);
    });
  }

  function offerTapToHear(textEn, textKn) {
    var replay = function () { speak(textEn, textKn); };
    var card = ui.panel && !ui.panel.hidden ? ui.panel.querySelector('.answer') : null;
    if (card) {
      if (!card.querySelector('[data-tap-hear]')) {
        var b = BW.el('button', { type: 'button', class: 'btn btn--secondary', 'data-tap-hear': '' }, [BW.icon('speaker'), BW.el('span', { text: tr('voice.tap_to_hear') })]);
        b.addEventListener('click', replay);
        card.appendChild(b);
      }
      return;
    }
    BW.toast(BW.lang === 'kn' && textKn ? textKn : textEn, { severity: 'info', action: { label: tr('voice.tap_to_hear'), onClick: replay }, timeoutMs: 8000 });
  }

  // ---------------------------------------------------------------- panel (docs/05 §7.3.7)

  function sttLang() {
    var saved = BW.storeGet('bw.sttLang', null);
    if (saved === 'en-IN' || saved === 'kn-IN') { return saved; }
    return BW.lang === 'kn' ? 'kn-IN' : 'en-IN';
  }

  function buildPanel() {
    var panel = document.getElementById('voice-panel');
    if (!panel) { return null; }
    BW.clear(panel);
    panel.setAttribute('data-state', ui.status);
    var hasMic = !!SR();
    var head = BW.el('div', { class: 'voice-head' }, [
      BW.el('h2', { id: 'voice-title', text: tr('voice.title') }),
      BW.el('button', { type: 'button', class: 'btn btn--quiet btn--icon', 'data-voice': 'close', 'aria-label': tr('voice.close') }, BW.icon('close'))
    ]);
    panel.appendChild(head);
    if (hasMic) {
      var lang = sttLang();
      var seg = BW.el('fieldset', { class: 'seg' }, [BW.el('legend', { text: tr('voice.stt_lang') })]);
      [['en-IN', 'English'], ['kn-IN', 'ಕನ್ನಡ']].forEach(function (o) {
        seg.appendChild(BW.el('label', { class: 'seg__opt' }, [
          BW.el('input', { type: 'radio', name: 'stt-lang', value: o[0], checked: lang === o[0], 'data-stt': '' }),
          BW.el('span', { lang: o[0] === 'kn-IN' ? 'kn' : 'en', text: o[1] })
        ]));
      });
      panel.appendChild(BW.el('div', { class: 'voice-mic-wrap' }, [
        BW.el('button', { type: 'button', class: 'voice-mic', 'data-voice': 'mic', 'aria-label': tr(rec.listening ? 'voice.mic_stop' : 'voice.mic'), 'aria-pressed': rec.listening ? 'true' : 'false' }, BW.icon('mic')),
        BW.el('p', { class: 'voice-status', id: 'voice-status', 'aria-live': 'polite' }),
        BW.el('p', { class: 'voice-interim', id: 'voice-interim' }),
        seg
      ]));
      panel.appendChild(BW.el('p', { class: 'voice-notice', id: 'voice-notice', hidden: BW.storeGet('bw.sttNotice', null) !== '1' || !ui.noticeNow }, [
        document.createTextNode(vt('voice.notice.short', BW.lang) + ' '),
        BW.el('a', { href: '#voice-about', 'data-voice': 'about', text: tr('voice.about') })
      ]));
    }
    var form = BW.el('form', { class: 'voice-type', 'data-voice-form': '' }, [
      BW.el('label', { class: 'visually-hidden', for: 'voice-input', text: tr('voice.type_label') }),
      BW.el('input', { id: 'voice-input', class: 'input', type: 'text', autocomplete: 'off', placeholder: tr('voice.type'), enterkeyhint: 'send' }),
      BW.el('button', { type: 'submit', class: 'btn btn--primary', text: tr('voice.ask') })
    ]);
    panel.appendChild(form);
    panel.appendChild(BW.el('div', { class: 'answer-host', id: 'voice-answer', 'aria-live': 'polite' }));
    panel.appendChild(BW.el('div', { class: 'voice-examples' }, [
      BW.el('p', { class: 'section-title', text: tr('voice.examples') }),
      BW.el('div', { class: 'chips' }, EXAMPLES.map(function (e) { return BW.el('button', { type: 'button', class: 'chip', 'data-example': e, lang: 'en', text: e }); }))
    ]));
    var kb = S() && S().kb;
    panel.appendChild(BW.el('details', { class: 'voice-about', id: 'voice-about' }, [
      BW.el('summary', { text: tr('voice.about') }),
      BW.el('p', { text: vt('voice.notice.full', BW.lang) }),
      kb && kb.version ? BW.el('p', { class: 'caption', text: tr('voice.version', { v: kb.version }) }) : null
    ]));
    panel.onclick = onPanelClick;
    panel.onchange = function (ev) {
      if (ev.target.matches('[data-stt]')) { BW.storeSet('bw.sttLang', ev.target.value); }
    };
    form.onsubmit = function (ev) {
      ev.preventDefault();
      var input = document.getElementById('voice-input');
      var text = input.value.trim();
      if (text) { ask(text); }
    };
    panel.onkeydown = function (ev) { if (ev.key === 'Escape') { ev.preventDefault(); close(); } };
    ui.panel = panel;
    if (ui.lastCard) { renderCard(ui.lastCard); }
    setStatus(ui.status);
    return panel;
  }

  function onPanelClick(ev) {
    var t = ev.target.closest('[data-voice], [data-example], [data-run], [data-facet], [data-candidate]');
    if (!t) { return; }
    if (t.hasAttribute('data-example')) { ask(t.getAttribute('data-example')); return; }
    if (t.hasAttribute('data-facet')) { answerKnowledge({ intent: 'PLACEMENT_INFO', facet: t.getAttribute('data-facet') }); return; }
    if (t.hasAttribute('data-candidate')) {
      var code = t.getAttribute('data-candidate');
      memory.lastTarget = { codes: [code], at: Date.now() };
      runNavigate([code], null);
      return;
    }
    if (t.hasAttribute('data-run')) {
      var codes = t.getAttribute('data-run').split(' ');
      runNavigate(codes, null);
      return;
    }
    var a = t.getAttribute('data-voice');
    if (a === 'close') { close(); }
    else if (a === 'mic') { if (rec.listening) { stop(); } else { listen(); } }
    else if (a === 'about') { ev.preventDefault(); var d = document.getElementById('voice-about'); if (d) { d.open = true; d.querySelector('summary').focus(); } }
    else if (a === 'speak-again') { if (memory.lastAnswer) { speak(memory.lastAnswer.speechEn, memory.lastAnswer.speechKn); } }
    else if (a === 'focus-type') { focusType(); }
  }

  function setStatus(status) {
    ui.status = status;
    if (!ui.panel) { return; }
    ui.panel.setAttribute('data-state', status);
    var el = document.getElementById('voice-status');
    var mic = ui.panel.querySelector('.voice-mic');
    if (mic) {
      mic.setAttribute('aria-pressed', status === 'listening' ? 'true' : 'false');
      mic.setAttribute('aria-label', tr(status === 'listening' ? 'voice.mic_stop' : 'voice.mic'));
    }
    if (!el) { return; }
    window.clearTimeout(ui.thinkTimer);
    if (status === 'listening') { el.textContent = tr('voice.listening'); }
    else if (status === 'thinking') { el.textContent = ''; ui.thinkTimer = window.setTimeout(function () { if (ui.status === 'thinking') { el.textContent = tr('voice.understanding'); } }, 150); }
    else { el.textContent = ''; }
  }

  function showNote(text) {
    var host2 = document.getElementById('voice-answer');
    if (host2) { host2.insertBefore(BW.el('p', { class: 'voice-notice', text: text }), host2.firstChild); }
    else { BW.toast(text, { severity: 'info' }); }
  }

  function focusType() { var i = document.getElementById('voice-input'); if (i) { i.focus(); } }

  function open() {
    if (!host || !S().payload) { return; }
    ui.opener = document.activeElement;
    var panel = buildPanel();
    if (!panel) { return; }
    panel.hidden = false;
    host.setVoiceOpen(true);
    var mic = panel.querySelector('.voice-mic');
    if (mic) { mic.focus(); } else { focusType(); }
  }

  function close() {
    stop(true);
    if (ui.panel) { ui.panel.hidden = true; }
    if (host) { host.setVoiceOpen(false); }
    if (ui.opener && ui.opener.focus && document.contains(ui.opener)) { ui.opener.focus(); }
  }

  // ---------------------------------------------------------------- speech input (§3.1)

  function listen() {
    var Ctor = SR();
    if (!Ctor) { focusType(); return; }
    if (rec.listening) { stop(); return; }
    cancelSpeech();
    if (BW.storeGet('bw.sttNotice', null) !== '1') {
      BW.storeSet('bw.sttNotice', '1');
      ui.noticeNow = true;
      var n = document.getElementById('voice-notice');
      if (n) { n.hidden = false; }
    }
    if (host) { host.setAudio(true); }
    var r;
    try { r = new Ctor(); } catch (err) { focusType(); return; }
    var langCode = rec.forceLang || sttLang();
    r.lang = langCode;
    r.interimResults = true;
    r.maxAlternatives = 3;
    r.continuous = false;
    rec.obj = r;
    rec.finals = null;
    r.onresult = function (ev) {
      var interim = '';
      for (var i = ev.resultIndex; i < ev.results.length; i++) {
        var res = ev.results[i];
        if (res.isFinal) {
          rec.finals = Array.prototype.map.call(res, function (alt) { return alt.transcript; }).filter(Boolean);
        } else { interim += res[0].transcript; }
      }
      var el = document.getElementById('voice-interim');
      if (el) { el.textContent = rec.finals ? rec.finals[0] : interim; }
    };
    r.onerror = function (ev) {
      var code = ev.error;
      if (code === 'aborted') { return; }
      if (code === 'language-not-supported' && langCode === 'kn-IN' && !rec.retriedEn) {
        rec.retriedEn = true;
        showNote(vt('voice.err.language-not-supported', BW.lang));
        rec.forceLang = 'en-IN';
        rec.restart = true;
        return;
      }
      var key = code === 'service-not-allowed' ? 'not-allowed' : code;
      var text = vt('voice.err.' + key, BW.lang) || vt('voice.err.network', BW.lang);
      rec.error = { key: key, text: text };
    };
    r.onend = function () {
      window.clearTimeout(rec.timer);
      rec.listening = false;
      rec.obj = null;
      if (rec.restart) { rec.restart = false; listen(); return; }
      rec.forceLang = null;
      var err = rec.error; rec.error = null;
      if (rec.finals && rec.finals.length) { handle(rec.finals.length > 1 ? rec.finals : rec.finals[0]); return; }
      if (err) {
        setStatus(err.key === 'no-speech' ? 'idle' : 'error');
        renderCard({ text: err.text, actions: err.key === 'no-speech' ? [] : [{ label: tr('voice.type'), attrs: { 'data-voice': 'focus-type' } }] });
        if (err.key !== 'no-speech') { focusType(); }
        return;
      }
      setStatus('idle');
    };
    try { r.start(); } catch (err) { focusType(); return; }
    rec.listening = true;
    setStatus('listening');
    var interimEl = document.getElementById('voice-interim');
    if (interimEl) { interimEl.textContent = ''; }
    rec.timer = window.setTimeout(function () { stop(); }, 10000);
  }

  function stop(abort) {
    window.clearTimeout(rec.timer);
    if (rec.obj) {
      try { if (abort) { rec.obj.abort(); } else { rec.obj.stop(); } } catch (err) { rec.obj = null; }
    }
    if (abort) { rec.listening = false; setStatus('idle'); }
  }

  function ask(text) {
    var input = document.getElementById('voice-input');
    if (input) { input.value = ''; }
    var el = document.getElementById('voice-interim');
    if (el) { el.textContent = text; }
    handle(text);
  }

  // ---------------------------------------------------------------- intent → action → answer (§4.1)

  function ctx() {
    var s = S();
    return {
      start: s.start ? s.start.code : null, profile: s.profile, mode: s.emergency ? 'emergency' : 'normal', floor: s.floor,
      now: Date.now(), lastTarget: memory.lastTarget
    };
  }

  function handle(input) {
    if (!host || !S().index) { return; }
    setStatus('thinking');
    var p = VI.parse(input, S().index, ctx());
    var s = S();
    if (s.emergency && !EMERGENCY_OK[p.intent]) { answer(both(function (l) { return vt('voice.emergency.locked', l); })); return; }
    switch (p.intent) {
      case 'NAVIGATE': doNavigate(p); break;
      case 'WHERE_IS': doWhere(p); break;
      case 'ROOM_FREE': doRoomFree(p); break;
      case 'FIND_FREE_ROOM': doFindFree(p); break;
      case 'EMERGENCY_EXIT':
        close();
        host.enterEmergency(p.profile || null);
        break;
      case 'SOS': doSos(); break;
      case 'HELP':
        if (s.emergency) { doSos(); } else { answer(both(function (l) { return vt('voice.help', l); }), { examples: true }); }
        break;
      case 'STOP':
        cancelSpeech();
        stop(true);
        answer(both(function (l) { return vt('voice.stopped', l); }), { silent: true });
        break;
      case 'CANCEL_ROUTE': {
        var had = host.cancelRoute();
        answer(both(function (l) { return vt(had ? 'voice.cancel.ok' : 'voice.cancel.none', l); }));
        break;
      }
      case 'ACCESSIBLE_ON': host.setProfile('accessible'); answer(both(function (l) { return vt('voice.access.on', l); })); break;
      case 'ACCESSIBLE_OFF': host.setProfile('standard'); answer(both(function (l) { return vt('voice.access.off', l); })); break;
      case 'PLACEMENT_INFO': case 'CAMPUS_INFO': answerKnowledge(p); break;
      case 'FLOOR_INFO': doFloor(p.floor || s.floor); break;
      case 'LANGUAGE_KN': case 'LANGUAGE_EN': {
        var l2 = p.intent === 'LANGUAGE_KN' ? 'kn' : 'en';
        BW.storeSet('bw.sttLang', l2 === 'kn' ? 'kn-IN' : 'en-IN');
        host.setLang(l2);
        buildPanel();
        answer(both(function (l) { return vt(l2 === 'kn' ? 'voice.lang.kn' : 'voice.lang.en', l); }));
        break;
      }
      case 'REPEAT': {
        var cur = host.currentStep();
        if (cur) { answer(stepSay(cur)); }
        else if (memory.lastAnswer) { renderCard(memory.lastAnswer.card); speakIfOn(memory.lastAnswer.speechEn, memory.lastAnswer.speechKn); setStatus('answer'); }
        else { answer(both(function (l) { return vt('voice.repeat.none', l); })); }
        break;
      }
      case 'NEXT_STEP': case 'PREV_STEP': {
        var r = p.intent === 'NEXT_STEP' ? host.stepNext() : host.stepPrev();
        if (r.ok) { answer(stepSay(host.currentStep()), { noSpeak: true }); }
        else if (r.edge === 'last') { answer(both(function (l) { return vt('voice.step.last', l); })); }
        else if (r.edge === 'first') { answer(both(function (l) { return vt('voice.step.first', l); })); }
        else { answer(both(function (l) { return vt('voice.step.none', l); })); }
        break;
      }
      default:
        answer(both(function (l) { return vt('voice.unknown', l); }), { examples: true });
        focusType();
    }
  }

  function stepSay(cur) {
    return both(function (l) {
      return vt('voice.step.say', l, { i: cur.index + 1, n: cur.total, text: l === 'kn' ? (cur.ins.text_kn || cur.ins.text_en) : cur.ins.text_en });
    });
  }

  function placeIn(code, l) { var n = nodeOf(code); return n ? VI.placeName(n, l) : code; }
  function floorVars(code, l) {
    var f = floorOf(code);
    return { floor_lc: f ? String(f.name).toLowerCase() : code, floor: f ? (l === 'kn' ? f.name_kn : f.name) : code };
  }
  function landmarkIn(code, l) {
    var lm = VI.landmarkOf(payload(), code);
    return lm ? VI.shortName(l === 'kn' ? (lm.name_kn || lm.name) : lm.name) : '';
  }

  function nearestOf(codes, profile) {
    var s = S();
    if (!s.start || !window.WayfindingRouter) { return null; }
    try { return window.WayfindingRouter.nearest(s.graph, s.start.code, codes, profile || s.profile, host.effectiveState()); } catch (err) { return null; }
  }

  // ---------------------------------------------------------------- staff and room availability (docs/06 §9.1–9.2)

  function staffName(st, l) { return l === 'kn' && st.full_name_kn ? st.full_name_kn : st.full_name; }
  function timetable() { var pl = S().plat; return pl ? pl.timetable : null; }
  function sampleNote(entry, l) { return entry && entry.is_sample ? vt('voice.free.sample', l) : ''; }

  function doStaff(p) {
    var rows = p.target.staff.slice(0, 3);
    var codes = p.target.codes;
    memory.lastTarget = { codes: codes.slice(), at: Date.now() };
    host.whereIs([rows[0].node_code]);
    var take = [{ label: tr('voice.take_me'), attrs: { 'data-run': rows[0].node_code }, primary: true }];
    if (rows.length === 1) {
      answer(both(function (l) {
        return vt('voice.staff.where', l, Object.assign({ name: staffName(rows[0], l), place: placeIn(rows[0].node_code, l) }, floorVars(nodeOf(rows[0].node_code).floor, l)));
      }), { actions: take });
      return;
    }
    answer(both(function (l) {
      return vt('voice.staff.many', l, { n: p.target.staff.length, list: rows.map(function (st) { return staffName(st, l) + ' (' + placeIn(st.node_code, l) + ')'; }).join(', ') });
    }), { candidates: rows.map(function (st) { return st.node_code; }), actions: take });
  }

  function doRoomFree(p) {
    var t = p.target;
    if (!t || !t.codes || !t.codes.length) { answer(both(function (l) { return vt('voice.free.which', l); })); return; }
    var tt = timetable();
    if (!tt || !tt.has_timetable) { answer(both(function (l) { return vt('voice.free.none', l); })); return; }
    var code = t.codes[0];
    var room = tt.rooms.filter(function (r) { return r.node_code === code; })[0];
    host.whereIs([code]);
    if (!room) { answer(both(function (l) { return vt('voice.free.not_room', l, { place: placeIn(code, l) }); })); return; }
    var take = [{ label: tr('voice.take_me'), attrs: { 'data-run': code }, primary: true }];
    answer(both(function (l) {
      if (room.state === 'IN_SESSION') {
        var c = room.current;
        return vt('voice.free.busy', l, { place: placeIn(code, l), end: c.end, title: l === 'kn' && c.title_kn ? c.title_kn : c.title }) + sampleNote(c, l);
      }
      if (room.next) { return vt('voice.free.yes', l, { place: placeIn(code, l), next: room.next.start }) + sampleNote(room.next, l); }
      return vt('voice.free.yes_day', l, { place: placeIn(code, l) });
    }), { actions: take });
  }

  function doFindFree(p) {
    var tt = timetable();
    if (!tt || !tt.has_timetable) { answer(both(function (l) { return vt('voice.free.none', l); })); return; }
    var type = p.room_type || 'CLASSROOM';
    var free = tt.rooms.filter(function (r) { var n = nodeOf(r.node_code); return r.state === 'AVAILABLE' && n && n.type === type; }).map(function (r) { return r.node_code; });
    if (!free.length) { answer(both(function (l) { return vt('voice.free.none_free', l); })); return; }
    if (!S().start) {
      answer(both(function (l) { return vt('voice.free.found_list', l, { list: VI.placeList(payload(), free.slice(0, 3), l) }); }), { candidates: free.slice(0, 3), actions: [] });
      return;
    }
    var ranked = (nearestOf(free, S().profile) || []).filter(function (r) { return r.reachable; });
    if (!ranked.length) { answer(both(function (l) { return vt('voice.free.none_free', l); })); return; }
    var best = ranked[0];
    host.navigate([best.code], null);
    answer(both(function (l) { return vt('voice.free.found', l, { place: placeIn(best.code, l), d: Math.round(best.distance_m) }); }),
      { candidates: ranked.slice(1, 4).map(function (r) { return r.code; }), actions: [] });
  }

  function doWhere(p) {
    var t = p.target;
    if (t && t.staff && t.staff.length) { doStaff(p); return; }
    if (!t || !t.codes || !t.codes.length) {
      if (p.floor) { doFloor(p.floor); return; }
      answer(both(function (l) { return vt('voice.where.no_target', l); }));
      return;
    }
    var codes = t.codes;
    memory.lastTarget = { codes: codes.slice(), at: Date.now() };
    var profile = p.profile || S().profile;
    var take = [{ label: tr('voice.take_me'), attrs: { 'data-run': codes.join(' ') }, primary: true }];
    if (codes.length === 1) {
      var code = codes[0];
      host.whereIs([code]);
      var near = nearestOf([code], profile);
      var reach = near && near[0] && near[0].reachable ? near[0] : null;
      answer(both(function (l) {
        var vars = Object.assign({ place: placeIn(code, l), landmark: landmarkIn(code, l) }, floorVars(nodeOf(code).floor, l));
        if (reach) { vars.d = Math.round(reach.distance_m); return vt('voice.where.one_dist', l, vars); }
        return vt('voice.where.one', l, vars);
      }), { actions: take });
      return;
    }
    if (!S().start) {
      var listed = codes.slice().sort(levelSort).slice(0, 4);
      answer(both(function (l) { return vt('voice.where.need_start', l, { n: codes.length, list: VI.placeList(payload(), codes, l) }); }),
        { candidates: listed, actions: [] });
      return;
    }
    var ranked = nearestOf(codes, profile) || [];
    var reachable = ranked.filter(function (r) { return r.reachable; });
    if (!reachable.length) { answer(both(function (l) { return vt('voice.where.none_reachable', l, { n: codes.length }); })); return; }
    var best = reachable[0];
    host.whereIs([best.code]);
    answer(both(function (l) {
      return vt('voice.where.nearest', l, Object.assign({ place: placeIn(best.code, l), d: Math.round(best.distance_m) }, floorVars(nodeOf(best.code).floor, l)));
    }), { candidates: reachable.slice(1, 4).map(function (r) { return r.code; }), actions: [{ label: tr('voice.take_me'), attrs: { 'data-run': best.code }, primary: true }] });
  }

  function levelSort(a, b) {
    var na = nodeOf(a); var nb = nodeOf(b);
    var la = floorOf(na.floor).level_index; var lb = floorOf(nb.floor).level_index;
    return la - lb || na.x - nb.x || (a < b ? -1 : 1);
  }

  function doNavigate(p) {
    var t = p.target;
    if (!t || !t.codes || !t.codes.length) { answer(both(function (l) { return vt('voice.nav.no_target', l); })); return; }
    memory.lastTarget = { codes: t.codes.slice(), at: Date.now() };
    runNavigate(t.codes, p.profile);
  }

  function runNavigate(codes, profile) {
    var s = S();
    if (s.emergency) { answer(both(function (l) { return vt('voice.emergency.locked', l); })); return; }
    if (codes.length === 1 && s.start && s.start.code === codes[0]) {
      answer(both(function (l) { return vt('voice.nav.same', l, { place: placeIn(codes[0], l) }); }));
      return;
    }
    if (!s.start) {
      host.navigate(codes, profile);
      answer(both(function (l) { return vt('voice.nav.no_start', l, { dest: codes.length > 1 ? vt('voice.dest.many', l) : placeIn(codes[0], l) }); }));
      return;
    }
    setStatus('thinking');
    var others = codes.length > 1 ? (nearestOf(codes, profile) || []).filter(function (r) { return r.reachable; }).slice(1, 4).map(function (r) { return r.code; }) : [];
    host.navigate(codes, profile).then(function (res) {
      if (!res) { answer(both(function (l) { return vt('voice.nav.no_route.NO_PATH', l, { place: codes.length > 1 ? vt('voice.dest.many', l) : placeIn(codes[0], l) }); })); return; }
      if (res.status === 'NO_ROUTE') {
        var key = 'voice.nav.no_route.' + res.reason;
        answer(both(function (l) { return vt(key, l, { place: codes.length > 1 ? vt('voice.dest.many', l) : placeIn(codes[0], l) }) || vt('voice.nav.no_route.NO_PATH', l, { place: placeIn(codes[0], l) }); }));
        return;
      }
      var r = res.route;
      var dest = res.destination.code;
      memory.lastTarget = { codes: [dest], at: Date.now() };
      var accessible = S().profile === 'accessible';
      answer(both(function (l) {
        var routeWord = vt(accessible ? 'voice.route.accessible' : 'voice.route', l);
        return vt('voice.nav.ok', l, {
          Route: routeWord, route: routeWord, place: placeIn(dest, l), d: Math.round(r.distance_m), t: Math.max(1, Math.round(r.eta_s / 60)),
          step: l === 'kn' ? (r.instructions[0].text_kn || r.instructions[0].text_en) : r.instructions[0].text_en
        });
      }), { candidates: others });
    });
  }

  function doSos() {
    close();
    host.openSos('VOICE');
    var t = both(function (l) { return vt('voice.sos.open', l); });
    memory.lastAnswer = { card: { text: BW.lang === 'kn' ? t.kn : t.en }, speechEn: t.en, speechKn: t.kn };
    speakIfOn(t.en, t.kn);
  }

  function doFloor(floorCode) {
    var f = floorCode && floorOf(floorCode) ? floorCode : S().floor;
    host.showFloor(f);
    answer(both(function (l) { return vt('voice.floor.list', l, Object.assign({ rooms: VI.floorRooms(payload(), f, l) }, floorVars(f, l))); }));
  }

  // ---------------------------------------------------------------- knowledge answers (§5.4–§5.6)

  function kbEntry(p) {
    var kb = S().kb;
    if (!kb || kb.schema !== 'bw-kb/1' || !Array.isArray(kb.entries)) { return null; }
    if (p.intent === 'CAMPUS_INFO') { return kb.entries.filter(function (e) { return e.intent === 'CAMPUS_INFO'; })[0] || null; }
    var facet = p.facet || 'OVERVIEW';
    return kb.entries.filter(function (e) { return e.intent === 'PLACEMENT_INFO' && e.facet === facet; })[0] || null;
  }

  function answerKnowledge(p) {
    var e = kbEntry(p);
    if (!e) { answer(both(function (l) { return vt('voice.kb.missing', l); })); return; }
    var kb = S().kb;
    var src = kb.provenance[e.source] || {};
    var floorLists = function (l) {
      if (!e.append_floor_lists) { return ''; }
      return payload().floors.slice().sort(function (a, b) { return a.level_index - b.level_index; }).map(function (f) {
        return vt('voice.floor.list', l, Object.assign({ rooms: VI.floorRooms(payload(), f.floor_code, l) }, floorVars(f.floor_code, l)));
      }).join(' ');
    };
    var text = both(function (l) { return [l === 'kn' ? e.answer_kn : e.answer_en, floorLists(l)].filter(Boolean).join(' '); });
    var speech = both(function (l) {
      var base = l === 'kn' ? (e.speech_kn || e.answer_kn) : (e.speech_en || e.answer_en);
      return [base, floorLists(l)].filter(Boolean).join(' ');
    });
    if (src.status === 'PENDING_SIGNOFF' && !memory.pendingSpoken[e.source]) {
      memory.pendingSpoken[e.source] = true;
      speech.en += ' ' + (src.pending_speech_en || '');
      speech.kn += ' ' + (src.pending_speech_kn || '');
    }
    var source = both(function (l) {
      var label = l === 'kn' ? src.label_kn : src.label_en;
      if (src.status === 'VERIFIED') { return vt('voice.kb.source_verified', l, { label: label, date: src.verified_on }); }
      return vt('voice.kb.source_pending', l, { label: label, note: l === 'kn' ? src.pending_note_kn : src.pending_note_en });
    });
    var facts = (e.facts || []).map(function (f) { return [BW.lang === 'kn' ? f.label_kn : f.label_en, BW.lang === 'kn' ? f.value_kn : f.value_en]; });
    answer(text, {
      title: BW.lang === 'kn' ? e.title_kn : e.title_en, facts: facts, source: BW.lang === 'kn' ? source.kn : source.en,
      speech: speech, facets: e.intent === 'PLACEMENT_INFO' ? FACET_ORDER.filter(function (f) { return f !== e.facet; }) : null
    });
  }

  // ---------------------------------------------------------------- answer card

  function answer(text, opts) {
    var o = opts || {};
    var card = {
      title: o.title || null, text: BW.lang === 'kn' ? text.kn : text.en, facts: o.facts || null, source: o.source || null,
      actions: o.actions || [], candidates: o.candidates || [], facets: o.facets || null, examples: !!o.examples
    };
    if (!o.silent) { card.actions = card.actions.concat([{ label: tr('voice.speak_again'), attrs: { 'data-voice': 'speak-again' } }]); }
    var speech = o.speech || text;
    memory.lastAnswer = { card: card, speechEn: speech.en, speechKn: speech.kn };
    if (!ui.panel || ui.panel.hidden) {
      BW.toast(card.text, { severity: 'info' });
    } else {
      renderCard(card);
    }
    setStatus('answer');
    if (!o.silent && !o.noSpeak) { speakIfOn(speech.en, speech.kn); }
  }

  function speakIfOn(en, kn) { if (S() && S().audio) { speak(en, kn); } }

  function renderCard(card) {
    ui.lastCard = card;
    var hostEl = document.getElementById('voice-answer');
    if (!hostEl) { return; }
    BW.clear(hostEl);
    var box = BW.el('div', { class: 'answer' });
    if (card.title) { box.appendChild(BW.el('p', { class: 'answer__title', text: card.title })); }
    box.appendChild(BW.el('p', { class: 'answer__text', text: card.text }));
    if (card.facts && card.facts.length) {
      box.appendChild(BW.el('table', { class: 'facts' }, BW.el('tbody', null, card.facts.map(function (f) {
        return BW.el('tr', null, [BW.el('th', { scope: 'row', text: f[0] }), BW.el('td', { text: f[1] })]);
      }))));
    }
    if (card.source) { box.appendChild(BW.el('p', { class: 'answer__source', text: card.source })); }
    if (card.candidates && card.candidates.length) {
      box.appendChild(BW.el('div', { class: 'chips' }, card.candidates.map(function (c) {
        var n = nodeOf(c);
        return BW.el('button', { type: 'button', class: 'chip', 'data-candidate': c, text: n ? VI.placeName(n, BW.lang) : c });
      })));
    }
    if (card.facets) {
      box.appendChild(BW.el('div', { class: 'chips' }, card.facets.map(function (f) {
        return BW.el('button', { type: 'button', class: 'chip', 'data-facet': f, text: tr('voice.facet.' + f) });
      })));
    }
    if (card.actions && card.actions.length) {
      box.appendChild(BW.el('div', { class: 'card__actions' }, card.actions.map(function (a) {
        return BW.el('button', Object.assign({ type: 'button', class: 'btn ' + (a.primary ? 'btn--primary' : 'btn--secondary') }, a.attrs), a.label);
      })));
    }
    hostEl.appendChild(box);
  }

  document.addEventListener('bw:lang', function () {
    if (ui.panel && !ui.panel.hidden) { buildPanel(); }
  });

  window.VoiceController = {
    attach: function (h) { host = h; },
    open: open,
    close: close,
    listen: listen,
    stop: function () { stop(false); },
    ask: ask,
    speak: speak,
    cancelSpeech: cancelSpeech
  };
}());
