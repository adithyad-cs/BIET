require('dotenv').config({ quiet: true });
/*
 * Smart Indoor Wayfinding and Safe Emergency Route Planning — HTTP server (docs/02 §5, docs/04).
 * createApp({ dataset }) builds an in-memory JSON-mode app for tests; `node server.js` reads the environment and listens.
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const express = require('express');
const helmet = require('helmet');
const compression = require('compression');
const Router = require('./services/router.js');
const VoiceIntent = require('./public/voice.js');
const { AppError, JsonStore, createStore, loadDataset, loadKnowledge } = require('./db.js');
const { createPlatformRouter, ADMIN_UPLOAD_PATH } = require('./services/platform-api.js');
const pkg = require('./package.json');

const PUBLIC_DIR = path.join(__dirname, 'public');
const ROUTER_FILE = path.join(__dirname, 'services', 'router.js');
const APP_VERSION = pkg.version;

const CSP_DIRECTIVES = {
  defaultSrc: ["'self'"],
  scriptSrc: ["'self'", 'https://cdn.jsdelivr.net', 'https://unpkg.com'],
  styleSrc: ["'self'"],
  imgSrc: ["'self'", 'data:', 'blob:'],
  fontSrc: ["'self'"],
  mediaSrc: ["'self'", 'https:', 'blob:'],
  connectSrc: ["'self'", 'https://storage.googleapis.com', 'https://cdn.jsdelivr.net', 'https://unpkg.com'],
  workerSrc: ["'self'", 'blob:'],
  frameAncestors: ["'none'"],
  baseUri: ["'self'"],
  formAction: ["'self'"],
  objectSrc: ["'none'"]
};

const NODE_TYPES = ['ENTRANCE', 'EXIT', 'LOBBY', 'CORRIDOR', 'STAIRS', 'LIFT', 'RAMP', 'AMENITY', 'REFUGE', 'CLASSROOM', 'LAB', 'OFFICE', 'HALL', 'LIBRARY'];
const HAZARD_TYPES = ['FIRE', 'SMOKE', 'BLOCKED', 'OUT_OF_SERVICE', 'OTHER'];
const FEED_SOURCES = ['SIMULATED', 'WEBCAM_AI', 'MANUAL', 'CCTV_ANALYTICS'];
const ALERT_SOURCES = ['MANUAL_SOS', 'NO_SAFE_ROUTE', 'REFUGE', 'VOICE'];
const ALERT_NEEDS = ['WHEELCHAIR', 'INJURY', 'SMOKE_EXPOSURE', 'MEDICAL', 'OTHER'];
const ALERT_STATUSES = ['OPEN', 'ACKNOWLEDGED', 'RESOLVED', 'CANCELLED'];
const UUID_V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const HTML_PAGES = new Set(['/', '/index.html', '/navigator.html', '/qr-plaques.html', '/dashboard.html', '/admin.html']);
const EMERGENCY_NUMBERS = [
  { label_en: 'Emergency (ERSS)', label_kn: 'ತುರ್ತು ಸಹಾಯ (ERSS)', number: '112' },
  { label_en: 'Fire', label_kn: 'ಅಗ್ನಿಶಾಮಕ', number: '101' },
  { label_en: 'Ambulance', label_kn: 'ಆಂಬ್ಯುಲೆನ್ಸ್', number: '108' }
];
const HAZARD_WORDS = { FIRE: ['Fire', 'ಬೆಂಕಿ'], SMOKE: ['Smoke', 'ಹೊಗೆ'] };

// ------------------------------------------------------------------ configuration (docs/08 §2.2)

function parseConfig(env) {
  const errors = [];
  const warnings = [];
  const get = (k) => (env[k] === undefined || env[k] === null ? '' : String(env[k]).trim());
  const intIn = (k, def, lo, hi) => {
    const s = get(k);
    if (!s) { return def; }
    const n = Number(s);
    if (!Number.isInteger(n) || n < lo || n > hi) { errors.push(k); return def; }
    return n;
  };
  const oneOf = (k, def, list) => {
    const s = get(k);
    if (!s) { return def; }
    if (!list.includes(s)) { errors.push(k); return def; }
    return s;
  };
  const v = {};
  v.PORT = intIn('PORT', 3000, 1, 65535);
  v.NODE_ENV = get('NODE_ENV') || 'development';
  v.DB_MODE = oneOf('DB_MODE', 'auto', ['auto', 'mysql', 'json']);
  v.MYSQL_HOST = get('MYSQL_HOST');
  v.MYSQL_PORT = intIn('MYSQL_PORT', 3306, 1, 65535);
  v.MYSQL_USER = get('MYSQL_USER');
  v.MYSQL_PASSWORD = env.MYSQL_PASSWORD === undefined ? '' : String(env.MYSQL_PASSWORD);
  v.MYSQL_DATABASE = get('MYSQL_DATABASE') || 'biet_wayfinding';
  v.MYSQL_SSL = oneOf('MYSQL_SSL', 'false', ['true', 'false']);
  v.MYSQL_SSL_CA = get('MYSQL_SSL_CA');
  v.DB_CONNECT_TIMEOUT_MS = intIn('DB_CONNECT_TIMEOUT_MS', 5000, 1000, 30000);
  v.DB_AUTO_MIGRATE = oneOf('DB_AUTO_MIGRATE', 'true', ['true', 'false']);
  v.DB_AUTO_SEED = oneOf('DB_AUTO_SEED', 'true', ['true', 'false']);
  v.LOG_LEVEL = oneOf('LOG_LEVEL', 'info', ['debug', 'info', 'warn', 'error']);

  const tp = get('TRUST_PROXY');
  if (!tp) { v.TRUST_PROXY = 1; }
  else if (/^\d+$/.test(tp)) { v.TRUST_PROXY = Number(tp); }
  else if (tp === 'true') { v.TRUST_PROXY = true; }
  else if (tp === 'false') { v.TRUST_PROXY = false; }
  else {
    const parts = tp.split(',').map((s) => s.trim()).filter(Boolean);
    const okPart = (s) => /^(loopback|linklocal|uniquelocal)$/.test(s) || /^[0-9a-fA-F:.]+(\/\d{1,3})?$/.test(s);
    if (parts.length && parts.every(okPart)) { v.TRUST_PROXY = parts; } else { errors.push('TRUST_PROXY'); v.TRUST_PROXY = 1; }
  }

  const key = env.ADMIN_API_KEY === undefined ? '' : String(env.ADMIN_API_KEY);
  if (key && key.length < 24) { warnings.push('ADMIN_API_KEY'); v.ADMIN_API_KEY = ''; } else { v.ADMIN_API_KEY = key; }

  const phone = get('CAMPUS_SECURITY_PHONE');
  if (phone && !(phone.length >= 3 && phone.length <= 20 && /^[+0-9][0-9 -]*$/.test(phone))) { warnings.push('CAMPUS_SECURITY_PHONE'); v.CAMPUS_SECURITY_PHONE = null; }
  else { v.CAMPUS_SECURITY_PHONE = phone || null; }

  const hero = get('HERO_VIDEO_URL');
  v.HERO_VIDEO_URL = null;
  if (hero) {
    let ok = false;
    try { const u = new URL(hero); ok = u.protocol === 'https:' && /\.(mp4|webm)$/i.test(u.pathname); } catch (err) { ok = false; }
    if (ok) { v.HERO_VIDEO_URL = hero; } else { warnings.push('HERO_VIDEO_URL'); }
  }

  const ch = get('CANONICAL_HOST');
  v.CANONICAL_HOST = null;
  if (ch) { if (/^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$/.test(ch)) { v.CANONICAL_HOST = ch; } else { warnings.push('CANONICAL_HOST'); } }

  const pb = get('PUBLIC_BASE_URL');
  v.PUBLIC_BASE_URL = null;
  if (pb) {
    let ok = false;
    try { const u = new URL(pb); ok = u.protocol === 'https:' && (u.pathname === '/' || u.pathname === '') && !u.search && !u.hash; } catch (err) { ok = false; }
    if (ok) { v.PUBLIC_BASE_URL = pb.replace(/\/$/, ''); } else { warnings.push('PUBLIC_BASE_URL'); }
  }
  return { values: v, errors, warnings };
}

// ------------------------------------------------------------------ logging

function createLogger(level, stream) {
  const order = { debug: 10, info: 20, warn: 30, error: 40 };
  const min = order[level] || 20;
  const out = stream || process.stdout;
  const write = (lvl, obj) => {
    if (order[lvl] < min) { return; }
    const body = typeof obj === 'string' ? { msg: obj } : obj;
    out.write(JSON.stringify(Object.assign({ t: new Date().toISOString(), level: lvl }, body)) + '\n');
  };
  return { debug: (o) => write('debug', o), info: (o) => write('info', o), warn: (o) => write('warn', o), error: (o) => write('error', o) };
}

// ------------------------------------------------------------------ rate limiting (docs/04 §2.3)

class FixedWindow {
  constructor(windowMs, clock) {
    this.windowMs = windowMs;
    this.clock = clock;
    this.map = new Map();
  }
  entry(key) {
    const now = this.clock();
    let e = this.map.get(key);
    if (!e || now - e.start >= this.windowMs) { e = { start: now, count: 0 }; this.map.set(key, e); }
    return e;
  }
  count(key) { return this.entry(key).count; }
  hit(key) { const e = this.entry(key); e.count += 1; return e.count; }
  retryAfter(key) {
    const e = this.entry(key);
    return Math.max(1, Math.ceil((e.start + this.windowMs - this.clock()) / 1000));
  }
  sweep() {
    const now = this.clock();
    for (const [k, e] of this.map) { if (now - e.start >= this.windowMs) { this.map.delete(k); } }
  }
}

// ------------------------------------------------------------------ helpers

const round3 = (x) => Math.round(Number(x) * 1000) / 1000;

function validationError(entries) {
  const list = Array.isArray(entries) ? entries : [entries];
  const first = list[0] || {};
  return new AppError(400, 'VALIDATION_ERROR', first.message || `Invalid field '${first.field}'.`,
    list.map((e) => ({ field: e.field, rule: e.rule })));
}

function stripControl(s) {
  return String(s).replace(/[\u0000-\u001F\u007F-\u009F]/g, '');
}

function isPlainObject(v) { return v !== null && typeof v === 'object' && !Array.isArray(v); }

function asyncH(fn) {
  return (req, res, next) => { Promise.resolve(fn(req, res, next)).catch(next); };
}

function sha256(s) { return crypto.createHash('sha256').update(String(s), 'utf8').digest(); }

// ------------------------------------------------------------------ app

async function createApp(options) {
  const o = options || {};
  const cfg = Object.assign({
    NODE_ENV: 'test', ADMIN_API_KEY: '', CAMPUS_SECURITY_PHONE: null, HERO_VIDEO_URL: null, CANONICAL_HOST: null,
    PUBLIC_BASE_URL: null, TRUST_PROXY: false, LOG_LEVEL: 'warn'
  }, o.config || {});
  const clock = o.clock || Date.now;
  const logger = o.logger || createLogger(cfg.LOG_LEVEL, o.logStream);
  let store = o.store;
  if (!store) {
    store = new JsonStore({ dataset: o.dataset || loadDataset(), knowledge: o.knowledge || loadKnowledge(), persist: false, reason: o.reason || 'forced', clock, logger });
    await store.init();
  }
  const startedAt = clock();
  const adminEnabled = typeof cfg.ADMIN_API_KEY === 'string' && cfg.ADMIN_API_KEY.length >= 24;
  const adminDigest = adminEnabled ? sha256(cfg.ADMIN_API_KEY) : null;
  const state = { shuttingDown: false };
  const limits = {
    computed: new FixedWindow(60 * 1000, clock),
    sos: new FixedWindow(10 * 60 * 1000, clock),
    adminFail: new FixedWindow(15 * 60 * 1000, clock)
  };
  const sweeper = setInterval(() => { Object.values(limits).forEach((l) => l.sweep()); }, 60 * 1000);
  if (sweeper.unref) { sweeper.unref(); }

  const heroSources = [];
  if (fs.existsSync(path.join(PUBLIC_DIR, 'media', 'hero.webm'))) { heroSources.push({ src: '/media/hero.webm', type: 'video/webm' }); }
  if (fs.existsSync(path.join(PUBLIC_DIR, 'media', 'hero.mp4'))) { heroSources.push({ src: '/media/hero.mp4', type: 'video/mp4' }); }
  if (cfg.HERO_VIDEO_URL) { heroSources.push({ src: cfg.HERO_VIDEO_URL, type: /\.webm$/i.test(new URL(cfg.HERO_VIDEO_URL).pathname) ? 'video/webm' : 'video/mp4' }); }

  // Per-building cache keyed by graph_version: router graph, serialized body. The search index also depends on the
  // platform data (staff names, room overrides, KB edits, docs/06 §9.1), so it is rebuilt when that revision changes.
  const cache = new Map();
  function indexOf(entry) {
    const rev = store.platform.revision;
    if (entry.indexRev !== rev) {
      const kb = store.getKnowledge();
      const extras = {
        staff: store.platform.list('staff', entry.id).filter((x) => entry.nodeByCode.has(x.node_code)),
        overrides: store.platform.list('overrides', entry.id).filter((x) => entry.nodeByCode.has(x.node_code))
      };
      entry.indexValue = VoiceIntent.buildIndex(entry.payload, kb && kb.data, extras);
      entry.indexRev = rev;
    }
    return entry.indexValue;
  }
  function buildingEntry(bid) {
    const payload = store.getGraph(bid);
    const cur = cache.get(bid);
    if (cur && cur.version === payload.graph_version && cur.payload === payload) { return cur; }
    const entry = {
      id: bid, version: payload.graph_version, payload, graph: Router.createGraph(payload),
      indexRev: -1, indexValue: null, body: JSON.stringify(payload)
    };
    entry.nodeByCode = new Map(payload.nodes.map((n) => [n.code, n]));
    entry.edgeByCode = new Map(payload.edges.map((e) => [e.code, e]));
    entry.feedByCode = new Map(payload.cctv_feeds.map((f) => [f.feed_code, f]));
    entry.presetByCode = new Map(payload.building.hazard_presets.map((p) => [p.code, p]));
    cache.set(bid, entry);
    return entry;
  }
  function buildings() { return store.listBuildings().map((p) => buildingEntry(p.building.building_id)); }
  // The first non-demo dataset building (CSE_BLOCK), whatever the store's sort order (docs/04 §4.3).
  function defaultBuildingId() {
    const id = store.defaultBuildingId();
    if (!id) { throw new AppError(404, 'BUILDING_NOT_FOUND', 'No building is loaded.'); }
    return id;
  }
  function entryFor(bid) {
    const id = bid === undefined || bid === null || bid === '' ? defaultBuildingId() : String(bid);
    try { return buildingEntry(id); } catch (err) {
      if (err instanceof AppError) { throw err; }
      throw new AppError(404, 'BUILDING_NOT_FOUND', `Unknown building '${id}'.`);
    }
  }
  function findNode(code) {
    for (const e of buildings()) { const n = e.nodeByCode.get(code); if (n) { return { entry: e, node: n }; } }
    return null;
  }

  function incidentOf(entry, hazards) {
    const active = hazards.filter((h) => h.hazard_type === 'FIRE' || h.hazard_type === 'SMOKE');
    if (!active.length) { return { active: false, types: [], summary_en: null, summary_kn: null }; }
    const types = [];
    active.forEach((h) => { if (!types.includes(h.hazard_type)) { types.push(h.hazard_type); } });
    const parts = []; const seen = new Set();
    active.forEach((h) => {
      if (h.preset_code && entry.presetByCode.has(h.preset_code)) {
        if (seen.has('P:' + h.preset_code)) { return; }
        seen.add('P:' + h.preset_code);
        const p = entry.presetByCode.get(h.preset_code);
        parts.push([p.label_en, p.label_kn]);
        return;
      }
      const node = h.target_kind === 'NODE' ? entry.nodeByCode.get(h.target_code)
        : (entry.edgeByCode.get(h.target_code) ? entry.nodeByCode.get(entry.edgeByCode.get(h.target_code).from) : null);
      const nm = node ? [VoiceIntent.shortName(node.name), VoiceIntent.shortName(node.name_kn)] : [h.target_code, h.target_code];
      const w = HAZARD_WORDS[h.hazard_type];
      const key = 'E:' + h.hazard_type + nm[0];
      if (seen.has(key)) { return; }
      seen.add(key);
      parts.push([`${w[0]} — ${nm[0]}`, `${w[1]} — ${nm[1]}`]);
    });
    return { active: true, types, summary_en: parts.map((p) => p[0]).join(', '), summary_kn: parts.map((p) => p[1]).join(', ') };
  }

  function feedView(entry, f, live) {
    const level = Router.crowdLevel(live ? live.crowd_density : 0);
    return {
      feed_code: f.feed_code, name: f.name, name_kn: f.name_kn, floor: f.floor, x: f.x, y: f.y, capacity_persons: f.capacity_persons,
      people_count: live ? live.people_count : 0, crowd_density: live ? round3(live.crowd_density) : 0, level,
      source: live ? live.source : 'SIMULATED',
      covers_edges: entry.payload.edges.filter((e) => e.cctv === f.feed_code).map((e) => e.code),
      updated_at: live ? live.updated_at : null
    };
  }

  async function statusOf(entry) {
    const live = await store.getLiveState(entry.id);
    const densities = {};
    const feeds = [];
    const byFeed = new Map(live.feeds.map((f) => [f.feed_code, f]));
    entry.payload.cctv_feeds.forEach((f) => {
      const lf = byFeed.get(f.feed_code);
      const rho = lf ? round3(lf.crowd_density) : 0;
      densities[f.feed_code] = rho;
      feeds.push({
        feed_code: f.feed_code, people_count: lf ? lf.people_count : 0, crowd_density: rho, level: Router.crowdLevel(rho),
        source: lf ? lf.source : 'SIMULATED', updated_at: lf ? lf.updated_at : null
      });
    });
    const hazards = live.hazards.map((h) => ({
      hazard_id: h.hazard_id, target_kind: h.target_kind, target_code: h.target_code, hazard_type: h.hazard_type,
      preset_code: h.preset_code || null, note: h.note || null, created_at: h.created_at
    }));
    const be = new Set(); const bn = new Set();
    live.hazards.forEach((h) => {
      if (h.target_kind === 'EDGE' && entry.edgeByCode.has(h.target_code)) { be.add(h.target_code); }
      if (h.target_kind === 'NODE' && entry.nodeByCode.has(h.target_code)) { bn.add(h.target_code); }
    });
    return {
      building_id: entry.id,
      state_version: live.state_version,
      graph_version: entry.version,
      densities,
      feeds,
      hazards,
      blocked_edges: Array.from(be).sort(),
      blocked_nodes: Array.from(bn).sort(),
      incident: incidentOf(entry, live.hazards),
      stale: !!live.stale,
      db_mode: store.getMode(),
      server_time: new Date(clock()).toISOString()
    };
  }

  // ---------------------------------------------------------------- request validation

  function requireJson(req) {
    if (!isPlainObject(req.body)) { throw validationError({ field: 'body', rule: 'must be a JSON object' }); }
    return req.body;
  }

  function checkSimulation(sim, entry) {
    if (sim === undefined || sim === null) { return null; }
    if (!isPlainObject(sim)) { throw validationError({ field: 'simulation', rule: 'must be an object' }); }
    const out = { densities: {}, blocked_edges: [], blocked_nodes: [] };
    if (sim.densities !== undefined) {
      if (!isPlainObject(sim.densities)) { throw validationError({ field: 'simulation.densities', rule: 'must be an object' }); }
      for (const [k, val] of Object.entries(sim.densities)) {
        if (!entry.feedByCode.has(k)) { throw validationError({ field: `simulation.densities.${k}`, rule: 'unknown feed code' }); }
        if (typeof val !== 'number' || !Number.isFinite(val) || val < 0 || val > 1) { throw validationError({ field: `simulation.densities.${k}`, rule: 'must be a number from 0 to 1' }); }
        out.densities[k] = val;
      }
    }
    for (const [field, map, key] of [['blocked_edges', entry.edgeByCode, 'blocked_edges'], ['blocked_nodes', entry.nodeByCode, 'blocked_nodes']]) {
      const list = sim[field];
      if (list === undefined) { continue; }
      if (!Array.isArray(list) || list.length > 64) { throw validationError({ field: `simulation.${field}`, rule: 'must be an array of at most 64 codes' }); }
      list.forEach((c, i) => {
        if (typeof c !== 'string' || !map.has(c)) { throw validationError({ field: `simulation.${field}[${i}]`, rule: 'unknown code' }); }
      });
      out[key] = list.slice();
    }
    return out;
  }

  function resolveRouteBuilding(body) {
    if (body.building_id !== undefined && typeof body.building_id !== 'string') { throw validationError({ field: 'building_id', rule: 'must be a string' }); }
    if (typeof body.from !== 'string' || !body.from) { throw validationError({ field: 'from', rule: 'required node code' }); }
    const found = findNode(body.from);
    if (!found) { throw new AppError(404, 'NODE_NOT_FOUND', `Unknown node code '${body.from}'.`, { field: 'from' }); }
    if (body.building_id && body.building_id !== found.entry.id) {
      if (!store.listBuildings().some((p) => p.building.building_id === body.building_id)) {
        throw new AppError(404, 'BUILDING_NOT_FOUND', `Unknown building '${body.building_id}'.`);
      }
      throw new AppError(409, 'BUILDING_MISMATCH', 'building_id does not match the building of "from".', { field: 'building_id' });
    }
    return found.entry;
  }

  function checkTargets(body, entry) {
    const hasTo = body.to !== undefined && body.to !== null;
    const hasAny = body.to_any !== undefined && body.to_any !== null;
    if (hasTo && hasAny) { throw validationError({ field: 'to_any', rule: 'give either to or to_any, not both' }); }
    if (!hasTo && !hasAny) { throw validationError({ field: 'to', rule: 'to or to_any is required' }); }
    const list = hasTo ? [body.to] : body.to_any;
    if (hasAny && (!Array.isArray(list) || list.length < 1 || list.length > 20)) { throw validationError({ field: 'to_any', rule: 'must list 1 to 20 node codes' }); }
    list.forEach((c, i) => {
      const field = hasTo ? 'to' : `to_any[${i}]`;
      if (typeof c !== 'string' || !c) { throw validationError({ field, rule: 'must be a node code' }); }
      if (entry.nodeByCode.has(c)) { return; }
      if (findNode(c)) { throw new AppError(409, 'BUILDING_MISMATCH', `Node '${c}' belongs to another building.`, { field }); }
      throw new AppError(404, 'NODE_NOT_FOUND', `Unknown node code '${c}'.`, { field });
    });
  }

  function checkProfileFields(body) {
    if (body.profile !== undefined && body.profile !== 'standard' && body.profile !== 'accessible') { throw validationError({ field: 'profile', rule: 'standard or accessible' }); }
    if (body.avoid_crowds !== undefined && typeof body.avoid_crowds !== 'boolean') { throw validationError({ field: 'avoid_crowds', rule: 'must be a boolean' }); }
  }

  // ---------------------------------------------------------------- middleware

  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', cfg.TRUST_PROXY);
  app.set('etag', false);
  app.locals.store = store;
  app.locals.logger = logger;
  app.locals.state = state;

  app.use((req, res, next) => {
    const id = crypto.randomUUID();
    req.id = id;
    res.setHeader('X-Request-Id', id);
    const t0 = process.hrtime.bigint();
    res.on('finish', () => {
      const ms = Math.round(Number(process.hrtime.bigint() - t0) / 1e5) / 10;
      logger.info({ id, method: req.method, path: String(req.originalUrl || req.url).split('?')[0], status: res.statusCode, ms });
    });
    next();
  });

  app.use(helmet({ contentSecurityPolicy: { useDefaults: false, directives: CSP_DIRECTIVES } }));
  app.use(compression());

  app.use((req, res, next) => {
    if (cfg.CANONICAL_HOST && (req.method === 'GET' || req.method === 'HEAD') && HTML_PAGES.has(req.path) && req.hostname !== cfg.CANONICAL_HOST) {
      return res.redirect(301, `https://${cfg.CANONICAL_HOST}${req.originalUrl}`);
    }
    return next();
  });

  app.use('/api', (req, res, next) => {
    res.setHeader('API-Version', '1');
    if (state.shuttingDown) { return next(new AppError(503, 'SHUTTING_DOWN', 'The server is shutting down.')); }
    const hasBody = Number(req.headers['content-length'] || 0) > 0 || req.headers['transfer-encoding'] !== undefined;
    if (['POST', 'PUT', 'PATCH'].includes(req.method) && hasBody && !req.is('application/json')) {
      return next(new AppError(415, 'UNSUPPORTED_MEDIA_TYPE', 'Request bodies must be application/json.'));
    }
    return next();
  });
  // The admin upload groups skip the 16 KB parser: their routes authenticate first, then parse up to 512 KB (docs/04 §11.0).
  const json16 = express.json({ limit: '16kb', strict: false });
  app.use('/api', (req, res, next) => (ADMIN_UPLOAD_PATH.test(req.originalUrl.split('?')[0]) ? next() : json16(req, res, next)));

  const computedLimit = (req, res, next) => {
    const key = req.ip || 'unknown';
    if (limits.computed.count(key) >= 600) {
      res.setHeader('Retry-After', String(limits.computed.retryAfter(key)));
      return next(new AppError(429, 'RATE_LIMITED', 'Too many route or search requests. Try again shortly.'));
    }
    limits.computed.hit(key);
    return next();
  };

  const requireAdmin = (req, res, next) => {
    if (!adminEnabled) { return next(new AppError(503, 'ADMIN_DISABLED', 'Live control is not configured on this server.')); }
    const given = req.get('X-Admin-Key');
    if (given && crypto.timingSafeEqual(sha256(given), adminDigest)) {
      const actor = stripControl(req.get('X-Admin-Actor') || '').trim().slice(0, 60);
      req.actor = actor || 'admin';
      return next();
    }
    const key = req.ip || 'unknown';
    if (limits.adminFail.count(key) >= 10) {
      res.setHeader('Retry-After', String(limits.adminFail.retryAfter(key)));
      return next(new AppError(429, 'RATE_LIMITED', 'Too many failed admin key attempts from this network.'));
    }
    limits.adminFail.hit(key);
    return next(new AppError(401, 'ADMIN_KEY_INVALID', 'The admin key is missing or wrong.'));
  };

  // ---------------------------------------------------------------- public API (docs/04 §4)

  app.get('/api/health', asyncH(async (req, res) => {
    const h = await store.health();
    res.setHeader('Cache-Control', 'no-store');
    res.json({
      status: 'ok', app_version: APP_VERSION, router_version: Router.version, db_mode: h.mode,
      db: { connected: h.connected, latency_ms: h.latency_ms, durable: h.durable, reason: h.reason },
      outbox_pending: h.outbox_pending, admin_enabled: adminEnabled,
      uptime_s: Math.floor((clock() - startedAt) / 1000), server_time: new Date(clock()).toISOString()
    });
  }));

  app.get('/api/config', (req, res) => {
    res.setHeader('Cache-Control', 'public, max-age=300');
    res.json({
      app_version: APP_VERSION, default_building_id: defaultBuildingId(), poll_interval_s: 10, poll_interval_emergency_s: 2,
      route_timeout_ms: 4000, emergency_numbers: EMERGENCY_NUMBERS, campus_security_phone: cfg.CAMPUS_SECURITY_PHONE || null,
      hero_video_sources: heroSources
    });
  });

  app.get('/api/buildings', (req, res) => {
    res.setHeader('Cache-Control', 'no-cache');
    res.json({
      default_building_id: defaultBuildingId(),
      buildings: buildings().map((e) => {
        const b = e.payload.building;
        const out = { building_id: b.building_id, name: b.name, short_name: b.short_name, campus: b.campus, default_floor: b.default_floor,
          floors: e.payload.floors.map((f) => f.floor_code), is_demo: !!b.is_demo, source: b.source };
        if (b.is_demo) { out.demo_banner = b.demo_banner; out.demo_banner_kn = b.demo_banner_kn; }
        return out;
      })
    });
  });

  app.get('/api/graph', (req, res) => {
    const entry = entryFor(req.query.building_id);
    const etag = `"${entry.version}"`;
    res.setHeader('ETag', etag);
    res.setHeader('Cache-Control', 'no-cache');
    const inm = req.get('If-None-Match');
    if (inm && inm.split(',').map((s) => s.trim().replace(/^W\//, '')).includes(etag)) { return res.status(304).end(); }
    res.type('application/json');
    return res.send(entry.body);
  });

  app.get('/api/nodes', computedLimit, (req, res) => {
    const q = req.query;
    if (q.q !== undefined && (typeof q.q !== 'string' || q.q.length > 60)) { throw validationError({ field: 'q', rule: '1 to 60 characters' }); }
    let limit = 10;
    if (q.limit !== undefined) {
      limit = Number(q.limit);
      if (!Number.isInteger(limit) || limit < 1 || limit > 50) { throw validationError({ field: 'limit', rule: 'integer 1 to 50' }); }
    }
    const entry = entryFor(q.building_id);
    let types = null;
    if (q.type !== undefined) {
      types = String(q.type).split(',').map((s) => s.trim()).filter(Boolean);
      if (!types.length || types.some((t) => !NODE_TYPES.includes(t))) { throw validationError({ field: 'type', rule: 'comma list of node types' }); }
    }
    if (q.floor !== undefined && !entry.payload.floors.some((f) => f.floor_code === q.floor)) { throw validationError({ field: 'floor', rule: 'unknown floor code' }); }
    const keep = (n) => (!q.floor || n.floor === q.floor) && (!types || types.includes(n.type)) && (q.qr_only !== '1' || n.is_qr_anchor);
    const text = typeof q.q === 'string' ? q.q.trim() : '';
    let results;
    if (text) {
      results = VoiceIntent.searchPlaces(text, indexOf(entry), 1000)
        .map((r) => ({ node: entry.nodeByCode.get(r.code), score: r.score }))
        .filter((r) => keep(r.node));
    } else {
      results = entry.payload.nodes.filter(keep).map((n) => ({ node: n, score: null }));
    }
    res.setHeader('Cache-Control', 'no-cache');
    res.json({
      query: text || null,
      results: results.slice(0, limit).map((r) => ({
        code: r.node.code, name: r.node.name, name_kn: r.node.name_kn, room_no: r.node.room_no, floor: r.node.floor, type: r.node.type, score: r.score
      }))
    });
  });

  app.get('/api/nodes/:code', computedLimit, (req, res) => {
    const found = findNode(req.params.code);
    if (!found) { throw new AppError(404, 'NODE_NOT_FOUND', `Unknown node code '${req.params.code}'.`, { field: 'code' }); }
    const n = found.node;
    if (req.query.anchor === '1' && !n.is_qr_anchor) {
      throw new AppError(404, 'NODE_NOT_FOUND', `'${n.code}' is not a QR anchor.`, { field: 'code', reason: 'NOT_QR_ANCHOR' });
    }
    res.setHeader('Cache-Control', 'no-cache');
    res.json({ node: {
      code: n.code, building_id: found.entry.id, floor: n.floor, type: n.type, name: n.name, name_kn: n.name_kn, x: n.x, y: n.y,
      is_qr_anchor: n.is_qr_anchor, is_exit: n.is_exit, is_refuge: n.is_refuge, is_accessible: n.is_accessible
    } });
  });

  app.post('/api/route', computedLimit, asyncH(async (req, res) => {
    const body = requireJson(req);
    const entry = resolveRouteBuilding(body);
    checkTargets(body, entry);
    checkProfileFields(body);
    const sim = checkSimulation(body.simulation, entry);
    const live = await statusOf(entry);
    const request = { building_id: entry.id, from: body.from, profile: body.profile, avoid_crowds: body.avoid_crowds };
    if (body.to !== undefined && body.to !== null) { request.to = body.to; } else { request.to_any = body.to_any; }
    const result = Router.route(entry.graph, request, Router.mergeState(live, sim));
    result.computed_by = 'server';
    res.setHeader('Cache-Control', 'no-store');
    res.json(result);
  }));

  app.post('/api/evacuate', computedLimit, asyncH(async (req, res) => {
    const body = requireJson(req);
    const entry = resolveRouteBuilding(body);
    checkProfileFields(body);
    const sim = checkSimulation(body.simulation, entry);
    const live = await statusOf(entry);
    const result = Router.evacuate(entry.graph, { building_id: entry.id, from: body.from, profile: body.profile }, Router.mergeState(live, sim));
    result.computed_by = 'server';
    res.setHeader('Cache-Control', 'no-store');
    res.json(result);
  }));

  app.get('/api/status', asyncH(async (req, res) => {
    const entry = entryFor(req.query.building_id);
    const body = await statusOf(entry);
    res.setHeader('Cache-Control', 'no-store');
    res.json(body);
  }));

  app.get('/api/cctv', asyncH(async (req, res) => {
    const entry = entryFor(req.query.building_id);
    const live = await store.getLiveState(entry.id);
    const byFeed = new Map(live.feeds.map((f) => [f.feed_code, f]));
    res.setHeader('Cache-Control', 'no-store');
    res.json({ feeds: entry.payload.cctv_feeds.map((f) => feedView(entry, f, byFeed.get(f.feed_code))) });
  }));

  app.get('/api/knowledge', (req, res) => {
    const kb = store.getKnowledge();
    res.setHeader('Cache-Control', 'public, max-age=300');
    res.type('application/json');
    res.send(kb.text);
  });

  app.post('/api/rescue-alerts', asyncH(async (req, res) => {
    const body = requireJson(req);
    if (typeof body.client_ref !== 'string' || !UUID_V4.test(body.client_ref)) { throw validationError({ field: 'client_ref', rule: 'UUID v4' }); }
    if (typeof body.node_code !== 'string' || !body.node_code) { throw validationError({ field: 'node_code', rule: 'required node code' }); }
    if (!ALERT_SOURCES.includes(body.source)) { throw validationError({ field: 'source', rule: ALERT_SOURCES.join(' | ') }); }
    let people = 1;
    if (body.people_count !== undefined) {
      people = body.people_count;
      if (!Number.isInteger(people) || people < 1 || people > 500) { throw validationError({ field: 'people_count', rule: 'integer 1 to 500' }); }
    }
    let needs = [];
    if (body.needs !== undefined) {
      if (!Array.isArray(body.needs) || body.needs.some((n) => !ALERT_NEEDS.includes(n))) { throw validationError({ field: 'needs', rule: ALERT_NEEDS.join(' | ') }); }
      if (body.needs.length > 5) { throw validationError({ field: 'needs', rule: 'at most 5 entries' }); }
      needs = Array.from(new Set(body.needs));
    }
    let message = null;
    if (body.message !== undefined && body.message !== null) {
      if (typeof body.message !== 'string') { throw validationError({ field: 'message', rule: 'string' }); }
      message = stripControl(body.message).trim();
      if (message.length > 280) { throw validationError({ field: 'message', rule: 'at most 280 characters' }); }
      if (!message) { message = null; }
    }
    if (body.client_ts !== undefined && (typeof body.client_ts !== 'string' || Number.isNaN(Date.parse(body.client_ts)))) {
      throw validationError({ field: 'client_ts', rule: 'ISO time' });
    }
    const found = findNode(body.node_code);
    if (!found) { throw new AppError(404, 'NODE_NOT_FOUND', `Unknown node code '${body.node_code}'.`, { field: 'node_code' }); }

    const replay = await store.findAlertByClientRef(body.client_ref);
    if (replay) { return res.status(200).json(sosResponse(replay, replay.persisted)); }

    const ipKey = req.ip || 'unknown';
    const live = await store.getLiveState(found.entry.id);
    const incident = live.hazards.some((h) => h.hazard_type === 'FIRE' || h.hazard_type === 'SMOKE');
    const cap = incident ? 200 : 20;
    if (limits.sos.count(ipKey) >= cap) {
      res.setHeader('Retry-After', String(limits.sos.retryAfter(ipKey)));
      throw new AppError(429, 'RATE_LIMITED', 'Too many SOS requests from this network. Call 112 now.');
    }
    const n = found.node;
    const created = await store.createRescueAlert({
      client_ref: body.client_ref, building_id: found.entry.id, node_code: n.code, floor_code: n.floor, x: n.x, y: n.y,
      source: body.source, people_count: people, needs, message
    });
    if (created.created) { limits.sos.hit(ipKey); }
    logger.warn({ msg: 'rescue_alert', reference: created.alert.reference, node: n.code, floor: n.floor, persisted: created.persisted,
      client_ts: body.client_ts || null });
    res.setHeader('Cache-Control', 'no-store');
    return res.status(created.created ? 201 : 200).json(sosResponse(created.alert, created.persisted));
  }));

  function sosResponse(a, persisted) {
    return {
      alert: {
        reference: a.reference, status: a.status, node_code: a.node_code, floor_code: a.floor_code, x: a.x, y: a.y,
        people_count: a.people_count, needs: a.needs, created_at: a.created_at
      },
      persisted,
      message_en: `Rescue team alerted. Reference ${a.reference}. Stay where you are, keep the door closed, and call 112 if you can.`,
      message_kn: `ರಕ್ಷಣಾ ತಂಡಕ್ಕೆ ತಿಳಿಸಲಾಗಿದೆ. ಉಲ್ಲೇಖ ${a.reference}. ನೀವು ಇರುವಲ್ಲೇ ಇರಿ, ಬಾಗಿಲು ಮುಚ್ಚಿಡಿ, ಸಾಧ್ಯವಾದರೆ 112 ಗೆ ಕರೆ ಮಾಡಿ.`
    };
  }

  // ---------------------------------------------------------------- admin API (docs/04 §5)

  const admin = express.Router();
  admin.use(['/admin', '/hazards', '/cctv', '/rescue-alerts'], requireAdmin, (req, res, next) => { res.setHeader('Cache-Control', 'no-store'); next(); });

  admin.get('/admin/verify', (req, res) => {
    res.json({ ok: true, actor_header_supported: true, client_ip: req.ip });
  });

  admin.put('/hazards', asyncH(async (req, res) => {
    const body = requireJson(req);
    const entry = entryFor(body.building_id);
    if (!Array.isArray(body.hazards) || body.hazards.length > 200) { throw validationError({ field: 'hazards', rule: 'array of at most 200 entries' }); }
    const seen = new Set();
    const entries = [];
    body.hazards.forEach((h, i) => {
      const f = (k) => `hazards[${i}].${k}`;
      if (!isPlainObject(h)) { throw validationError({ field: `hazards[${i}]`, rule: 'must be an object' }); }
      if (h.target_kind !== 'EDGE' && h.target_kind !== 'NODE') { throw validationError({ field: f('target_kind'), rule: 'EDGE or NODE' }); }
      if (typeof h.target_code !== 'string' || !h.target_code) { throw validationError({ field: f('target_code'), rule: 'required code' }); }
      if (!HAZARD_TYPES.includes(h.hazard_type)) { throw validationError({ field: f('hazard_type'), rule: HAZARD_TYPES.join(' | ') }); }
      if (h.target_kind === 'NODE' && !entry.nodeByCode.has(h.target_code)) {
        throw new AppError(404, 'NODE_NOT_FOUND', `Unknown node code '${h.target_code}'.`, { field: f('target_code') });
      }
      if (h.target_kind === 'EDGE' && !entry.edgeByCode.has(h.target_code)) {
        throw validationError({ field: f('target_code'), rule: `unknown edge code ${h.target_code}`, message: `Unknown edge code '${h.target_code}'.` });
      }
      if (h.preset_code !== undefined && h.preset_code !== null && (typeof h.preset_code !== 'string' || !entry.presetByCode.has(h.preset_code))) {
        throw validationError({ field: f('preset_code'), rule: 'unknown preset code' });
      }
      if (h.note !== undefined && h.note !== null && (typeof h.note !== 'string' || stripControl(h.note).trim().length > 200)) {
        throw validationError({ field: f('note'), rule: 'at most 200 characters' });
      }
      const key = h.target_kind + ':' + h.target_code;
      if (seen.has(key)) { return; }
      seen.add(key);
      entries.push({ target_kind: h.target_kind, target_code: h.target_code, hazard_type: h.hazard_type, preset_code: h.preset_code || null,
        note: h.note ? stripControl(h.note).trim() : null });
    });
    await store.setHazards(entry.id, entries, req.actor);
    logger.info({ msg: 'hazards_set', building_id: entry.id, count: entries.length, actor: req.actor });
    res.json(await statusOf(entry));
  }));

  admin.delete('/hazards', asyncH(async (req, res) => {
    const entry = entryFor(req.query.building_id);
    await store.clearHazards(entry.id, req.actor);
    logger.info({ msg: 'hazards_cleared', building_id: entry.id, actor: req.actor });
    res.json(await statusOf(entry));
  }));

  admin.put('/cctv/:feedCode', asyncH(async (req, res) => {
    const body = requireJson(req);
    let entry = null; let feed = null;
    for (const e of buildings()) { if (e.feedByCode.has(req.params.feedCode)) { entry = e; feed = e.feedByCode.get(req.params.feedCode); break; } }
    if (!feed) { throw new AppError(404, 'FEED_NOT_FOUND', `Unknown feed '${req.params.feedCode}'.`, { field: 'feedCode' }); }
    const hasCount = body.people_count !== undefined && body.people_count !== null;
    const hasDensity = body.crowd_density !== undefined && body.crowd_density !== null;
    if (hasCount === hasDensity) { throw validationError({ field: 'people_count', rule: 'give exactly one of people_count or crowd_density' }); }
    const source = body.source === undefined ? 'MANUAL' : body.source;
    if (!FEED_SOURCES.includes(source)) { throw validationError({ field: 'source', rule: FEED_SOURCES.join(' | ') }); }
    let people; let rho;
    if (hasCount) {
      if (!Number.isInteger(body.people_count) || body.people_count < 0 || body.people_count > 5000) { throw validationError({ field: 'people_count', rule: 'integer 0 to 5000' }); }
      people = body.people_count;
      rho = round3(Math.min(1, people / feed.capacity_persons));
    } else {
      if (typeof body.crowd_density !== 'number' || !Number.isFinite(body.crowd_density) || body.crowd_density < 0 || body.crowd_density > 1) {
        throw validationError({ field: 'crowd_density', rule: 'number 0 to 1' });
      }
      rho = round3(body.crowd_density);
      people = Math.round(rho * feed.capacity_persons);
    }
    const r = await store.setFeedDensity(entry.id, feed.feed_code, { people_count: people, crowd_density: rho, source });
    logger.info({ msg: 'feed_set', feed: feed.feed_code, density: rho, source, actor: req.actor });
    res.json({ feed: feedView(entry, feed, r.feed), state_version: r.state_version });
  }));

  admin.get('/rescue-alerts', asyncH(async (req, res) => {
    const entry = entryFor(req.query.building_id);
    let statuses = ['OPEN', 'ACKNOWLEDGED'];
    if (req.query.status !== undefined) {
      statuses = String(req.query.status).split(',').map((s) => s.trim()).filter(Boolean);
      if (!statuses.length || statuses.some((s) => !ALERT_STATUSES.includes(s))) { throw validationError({ field: 'status', rule: ALERT_STATUSES.join(',') }); }
    }
    let limit = 50;
    if (req.query.limit !== undefined) {
      limit = Number(req.query.limit);
      if (!Number.isInteger(limit) || limit < 1 || limit > 200) { throw validationError({ field: 'limit', rule: 'integer 1 to 200' }); }
    }
    const list = await store.listRescueAlerts({ buildingId: entry.id, status: statuses, limit });
    res.json({ alerts: list.map((a) => {
      const n = entry.nodeByCode.get(a.node_code);
      return {
        reference: a.reference, status: a.status, source: a.source, node_code: a.node_code, node_name: n ? n.name : a.node_code,
        node_name_kn: n ? n.name_kn : a.node_code, floor_code: a.floor_code, x: a.x, y: a.y, people_count: a.people_count, needs: a.needs,
        message: a.message, status_note: a.status_note, created_at: a.created_at, acknowledged_at: a.acknowledged_at,
        resolved_at: a.resolved_at, persisted: a.persisted
      };
    }) });
  }));

  admin.patch('/rescue-alerts/:reference', asyncH(async (req, res) => {
    const body = requireJson(req);
    if (!['ACKNOWLEDGED', 'RESOLVED', 'CANCELLED'].includes(body.status)) { throw validationError({ field: 'status', rule: 'ACKNOWLEDGED | RESOLVED | CANCELLED' }); }
    let note = null;
    if (body.note !== undefined && body.note !== null) {
      if (typeof body.note !== 'string' || stripControl(body.note).trim().length > 200) { throw validationError({ field: 'note', rule: 'at most 200 characters' }); }
      note = stripControl(body.note).trim() || null;
    }
    const alert = await store.updateRescueAlert(req.params.reference, { status: body.status, note, actor: req.actor });
    logger.info({ msg: 'rescue_alert_updated', reference: alert.reference, status: alert.status, actor: req.actor });
    res.json({ alert });
  }));

  // ---------------------------------------------------------------- platform API (docs/04 §11), before the admin router

  app.use('/api', createPlatformRouter({
    store, entryFor, buildings, requireAdmin, validationError, stripControl, isPlainObject, asyncH, AppError, logger, clock, defaultBuildingId
  }));

  app.use('/api', admin);

  app.use('/api', (req, res, next) => next(new AppError(404, 'NOT_FOUND', `Unknown API path '${req.path}'.`)));

  // ---------------------------------------------------------------- static files and pages

  app.get('/lib/router.js', (req, res) => {
    res.setHeader('Cache-Control', 'public, max-age=300');
    res.type('application/javascript');
    res.sendFile(ROUTER_FILE, { headers: { 'Cache-Control': 'public, max-age=300' } });
  });

  app.get('/navigator.html', (req, res, next) => {
    const code = typeof req.query.qr === 'string' ? req.query.qr : null;
    if (code) {
      const found = findNode(code);
      if (found && (found.node.is_qr_anchor || found.node.is_refuge)) { logger.info({ evt: 'qr_open', code: found.node.code }); }
    }
    next();
  });

  app.use(express.static(PUBLIC_DIR, {
    index: 'index.html',
    etag: true,
    setHeaders: (res, file) => {
      if (file.endsWith('.html') || path.basename(file) === 'sw.js') { res.setHeader('Cache-Control', 'no-cache'); }
      else { res.setHeader('Cache-Control', 'public, max-age=86400'); }
      if (path.basename(file) === 'manifest.json') { res.setHeader('Content-Type', 'application/manifest+json; charset=utf-8'); }
    }
  }));

  app.use((req, res) => {
    res.status(404).type('html').setHeader('Cache-Control', 'no-cache');
    res.send('<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">' +
      '<meta http-equiv="refresh" content="4; url=/"><title>Page not found · BIET CSE Wayfinding</title>' +
      '<link rel="stylesheet" href="/tokens.css"></head><body class="notfound"><main class="notfound__card">' +
      '<p class="overline">404</p><h1>This page does not exist.</h1><p>Taking you to the start page. ' +
      '<a href="/">Go now</a>.</p></main></body></html>');
  });

  // ---------------------------------------------------------------- errors

  app.use((err, req, res, next) => {
    if (res.headersSent) { return next(err); }
    let status = 500; let code = 'INTERNAL_ERROR'; let message = 'Something went wrong on the server.'; let details = null;
    if (err instanceof AppError) {
      status = err.status; code = err.code; message = err.message; details = err.details;
    } else if (err instanceof Router.RouterError) {
      code = err.code; message = err.message; details = err.field ? { field: err.field } : null;
      status = err.code === 'NODE_NOT_FOUND' ? 404 : err.code === 'BUILDING_MISMATCH' ? 409 : 400;
      if (err.code === 'VALIDATION_ERROR') { details = [{ field: err.field, rule: err.message }]; }
    } else if (err && err.type === 'entity.parse.failed') {
      status = 400; code = 'INVALID_JSON'; message = 'The request body is not valid JSON.';
    } else if (err && err.type === 'entity.too.large') {
      status = 413; code = 'PAYLOAD_TOO_LARGE'; message = `The request body is larger than ${Math.round((err.limit || 16384) / 1024)} KB.`;
    } else {
      logger.error({ msg: 'unhandled_error', id: req.id, path: req.path, error: err && err.message, stack: cfg.NODE_ENV === 'production' ? undefined : err && err.stack });
    }
    const errorBody = { code, message, request_id: req.id };
    if (details) { errorBody.details = details; }
    res.setHeader('Cache-Control', 'no-store');
    return res.status(status).json({ error: errorBody });
  });

  app.locals.close = async () => {
    clearInterval(sweeper);
    await store.close();
  };
  return app;
}

// ------------------------------------------------------------------ process entry point

async function main() {
  const parsed = parseConfig(process.env);
  const logger = createLogger(parsed.values.LOG_LEVEL);
  if (parsed.errors.length) {
    parsed.errors.forEach((k) => logger.error({ msg: 'invalid_configuration', variable: k }));
    process.exit(1);
  }
  parsed.warnings.forEach((k) => logger.warn({ msg: 'ignored_configuration', variable: k }));
  const cfg = parsed.values;
  let store;
  try {
    store = await createStore(cfg, { logger, persist: true });
  } catch (err) {
    logger.error({ msg: 'database_required', error: err.code || err.message });
    process.exit(1);
  }
  const app = await createApp({ config: cfg, store, logger });
  const health = await store.health();
  logger.info({
    msg: 'startup', app_version: APP_VERSION, router_version: Router.version, node: process.version, node_env: cfg.NODE_ENV,
    db_mode: health.mode, reason: health.reason, admin_enabled: !!(cfg.ADMIN_API_KEY && cfg.ADMIN_API_KEY.length >= 24),
    canonical_host: cfg.CANONICAL_HOST, public_base_url: cfg.PUBLIC_BASE_URL, trust_proxy: cfg.TRUST_PROXY,
    graph_versions: Object.fromEntries(store.listBuildings().map((p) => [p.building.building_id, p.graph_version]))
  });
  const server = app.listen(cfg.PORT, () => { logger.info({ msg: 'listening', port: cfg.PORT }); });
  const shutdown = (signal) => {
    if (app.locals.state.shuttingDown) { return; }
    app.locals.state.shuttingDown = true;
    logger.info({ msg: 'shutdown', signal });
    const force = setTimeout(() => process.exit(0), 6000);
    if (force.unref) { force.unref(); }
    server.close();
    app.locals.close().then(() => process.exit(0), (err) => {
      logger.error({ msg: 'shutdown_error', error: err.message });
      process.exit(0);
    });
  };
  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));
}

if (require.main === module) {
  main();
}

module.exports = { createApp, parseConfig, createLogger, CSP_DIRECTIVES };
