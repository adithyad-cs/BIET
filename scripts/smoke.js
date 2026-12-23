#!/usr/bin/env node
'use strict';
/*
 * Post-deploy smoke checks S1–S18 (docs/08 §3.6).
 *   npm run smoke -- <base-url> [--expect-db mysql|json] [--dataset <path>] [--wait <s>]
 *                               [--admin-key-env <NAME>] [--canonical-host <host>] [--skip-v3]
 * Exit code: 0 all checks that ran passed, 1 a check failed, 2 usage error.
 */
const fs = require('fs');
const path = require('path');
const Router = require('../services/router.js');
const { graphVersionOf, loadDataset } = require('../db.js');
const { CSP_DIRECTIVES } = require('../server.js');

const ROOT = path.join(__dirname, '..');
const TIMEOUT_MS = 15000;

function usage(msg) {
  if (msg) { process.stderr.write(msg + '\n'); }
  process.stderr.write('Usage: npm run smoke -- <base-url> [--expect-db mysql|json] [--dataset <path>] [--wait <seconds>] [--admin-key-env <NAME>] [--canonical-host <host>] [--skip-v3]\n');
  return 2;
}

function parseArgs(argv) {
  const args = { base: null, expectDb: null, dataset: null, wait: 0, adminKeyEnv: null, canonicalHost: null, skipV3: false };
  const rest = argv.slice(2);
  for (let i = 0; i < rest.length; i++) {
    const a = rest[i];
    const val = () => { const v = rest[++i]; if (v === undefined) { throw new Error(`${a} needs a value`); } return v; };
    if (a === '--expect-db') { args.expectDb = val(); if (!['mysql', 'json'].includes(args.expectDb)) { throw new Error('--expect-db must be mysql or json'); } }
    else if (a === '--dataset') { args.dataset = path.resolve(val()); }
    else if (a === '--wait') { args.wait = Number(val()); if (!Number.isFinite(args.wait) || args.wait < 0) { throw new Error('--wait must be a number of seconds'); } }
    else if (a === '--admin-key-env') { args.adminKeyEnv = val(); }
    else if (a === '--canonical-host') { args.canonicalHost = val(); }
    else if (a === '--skip-v3') { args.skipV3 = true; }
    else if (!args.base && !a.startsWith('--')) { args.base = a.replace(/\/+$/, ''); }
    else { throw new Error(`Unknown argument ${a}`); }
  }
  if (!args.base) { throw new Error('A base URL is required.'); }
  const u = new URL(args.base);
  if (u.protocol !== 'http:' && u.protocol !== 'https:') { throw new Error('The base URL must be http or https.'); }
  return args;
}

async function get(url, opts) {
  return fetch(url, Object.assign({ signal: AbortSignal.timeout(TIMEOUT_MS) }, opts || {}));
}

async function getJson(url, opts) {
  const res = await get(url, opts);
  const text = await res.text();
  let body = null;
  try { body = JSON.parse(text); } catch (err) { body = null; }
  return { res, body, text };
}

function cspHeaderMap(value) {
  const map = new Map();
  String(value || '').split(';').map((s) => s.trim().replace(/\s+/g, ' ')).filter(Boolean).forEach((d) => {
    const [name, ...sources] = d.split(' ');
    map.set(name.toLowerCase(), sources.join(' '));
  });
  return map;
}

function expectedCsp() {
  const map = new Map();
  Object.entries(CSP_DIRECTIVES).forEach(([k, v]) => { map.set(k.replace(/[A-Z]/g, (c) => '-' + c.toLowerCase()), v.join(' ')); });
  return map;
}

async function main() {
  let args;
  try { args = parseArgs(process.argv); } catch (err) { return usage(err.message); }
  const base = args.base;
  const results = [];
  const pass = (id, msg) => { results.push(true); process.stdout.write(`PASS ${id} ${msg}\n`); };
  const fail = (id, msg) => { results.push(false); process.stdout.write(`FAIL ${id} ${msg}\n`); };
  const check = async (id, fn) => {
    try { const r = await fn(); if (r === true || r === undefined) { return; } } catch (err) { fail(id, err.message || String(err)); }
  };

  if (args.wait > 0) {
    const until = Date.now() + args.wait * 1000;
    let ok = false;
    while (Date.now() < until && !ok) {
      try { const r = await get(`${base}/api/health`, { signal: AbortSignal.timeout(5000) }); ok = r.status === 200; } catch (err) { ok = false; }
      if (!ok) { await new Promise((r) => setTimeout(r, 1000)); }
    }
  }

  let health = null; let graph = null; let defaultBuilding = null; let dest = null;

  await check('S1', async () => {
    const { res, body } = await getJson(`${base}/api/health`);
    health = body;
    const problems = [];
    if (res.status !== 200) { problems.push(`status ${res.status}`); }
    if (!body || body.status !== 'ok') { problems.push('status is not "ok"'); }
    if (body && (!body.app_version || !body.router_version)) { problems.push('versions missing'); }
    if (body && args.expectDb && body.db_mode !== args.expectDb) { problems.push(`db_mode ${body.db_mode}, expected ${args.expectDb}`); }
    if (body && body.db_mode === 'mysql' && (!body.db.connected || !body.db.durable)) { problems.push('database not connected'); }
    if (body && body.outbox_pending !== 0) { problems.push(`outbox_pending ${body.outbox_pending}`); }
    if (problems.length) { fail('S1', 'health: ' + problems.join('; ')); } else { pass('S1', `health ${body.db_mode} app ${body.app_version} router ${body.router_version}`); }
  });

  await check('S2', async () => {
    const { res, body } = await getJson(`${base}/api/config`);
    const nums = body && Array.isArray(body.emergency_numbers) ? body.emergency_numbers.map((n) => n.number).join(',') : '';
    const phoneOk = body && (body.campus_security_phone === null || /^[+0-9][0-9 -]{2,19}$/.test(body.campus_security_phone));
    const origin = new URL(base).origin;
    const heroOk = body && Array.isArray(body.hero_video_sources) && body.hero_video_sources.every((s) => s.src.startsWith('/') || s.src.startsWith(origin) || s.src.startsWith('https:'));
    defaultBuilding = body && body.default_building_id;
    if (res.status === 200 && nums === '112,101,108' && phoneOk && heroOk) { pass('S2', 'config'); } else { fail('S2', `config: status ${res.status}, numbers ${nums}, phone ${phoneOk}, hero ${heroOk}`); }
  });

  await check('S3', async () => {
    const url = `${base}/api/graph?building_id=${encodeURIComponent(defaultBuilding || '')}`;
    const { res, body } = await getJson(url);
    graph = body;
    const etag = res.headers.get('etag');
    const second = await get(url, { headers: { 'If-None-Match': etag || '' } });
    await second.arrayBuffer();
    const problems = [];
    if (res.status !== 200) { problems.push(`status ${res.status}`); }
    if (!body || etag !== `"${body.graph_version}"`) { problems.push('ETag does not equal graph_version'); }
    if (second.status !== 304) { problems.push(`conditional request answered ${second.status}`); }
    if (args.dataset && body) {
      const ds = loadDataset(args.dataset);
      const b = ds.buildings.find((x) => x.building_id === body.building.building_id);
      if (!b) { problems.push('building missing from dataset'); }
      else {
        if (b.nodes.length !== body.nodes.length || b.edges.length !== body.edges.length || (b.cctv_feeds || []).length !== body.cctv_feeds.length) { problems.push('counts differ from the dataset'); }
        const v = graphVersionOf(ds, b.building_id);
        if (v !== body.graph_version) { problems.push(`graph_version ${body.graph_version}, dataset ${v}`); }
      }
    }
    if (problems.length) { fail('S3', 'graph: ' + problems.join('; ')); } else { pass('S3', `graph ${body.graph_version}`); }
  });

  if (graph) {
    const g = Router.createGraph(graph);
    const level = Object.fromEntries(graph.floors.map((f) => [f.floor_code, f.level_index]));
    const rooms = new Set(['CLASSROOM', 'LAB', 'OFFICE', 'HALL', 'LIBRARY']);
    const from = graph.nodes.filter((n) => n.is_qr_anchor && n.type === 'ENTRANCE').map((n) => n.code).sort()[0];
    const top = Math.max(...graph.floors.map((f) => f.level_index));
    dest = graph.nodes.filter((n) => rooms.has(n.type) && level[n.floor] === top).map((n) => n.code).sort().pop();

    const compare = async (id, label, endpoint, body, local) => {
      for (let attempt = 0; attempt < 2; attempt++) {
        const s1 = await getJson(`${base}/api/status?building_id=${encodeURIComponent(graph.building.building_id)}`);
        const { res, body: server } = await getJson(`${base}${endpoint}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
        const s2 = await getJson(`${base}/api/status?building_id=${encodeURIComponent(graph.building.building_id)}`);
        if (s1.body.state_version !== s2.body.state_version && attempt === 0) { continue; }
        const mine = local(Router.mergeState(s1.body, {}));
        const same = res.status === 200 && server && server.status === mine.status &&
          JSON.stringify(server.route ? server.route.nodes : null) === JSON.stringify(mine.route ? mine.route.nodes : null) &&
          (server.route ? server.route.distance_m : null) === (mine.route ? mine.route.distance_m : null);
        if (same) { pass(id, `${label} ${mine.status} ${mine.route ? mine.route.distance_m + ' m' : ''}`.trim()); }
        else { fail(id, `${label}: server ${server && server.status} ${server && server.route && server.route.nodes.join('>')} differs from device ${mine.status} ${mine.route && mine.route.nodes.join('>')}`); }
        return;
      }
    };
    await check('S4', () => compare('S4', `route ${from} → ${dest}`, '/api/route', { from, to: dest, profile: 'standard' },
      (st) => Router.route(g, { from, to: dest, profile: 'standard' }, st)));
    await check('S5', () => compare('S5', `evacuate ${dest}`, '/api/evacuate', { from: dest, profile: 'standard' },
      (st) => Router.evacuate(g, { from: dest, profile: 'standard' }, st)));
  } else {
    fail('S4', 'route: no graph');
    fail('S5', 'evacuate: no graph');
  }

  await check('S6', async () => {
    const { res, body } = await getJson(`${base}/api/status?building_id=${encodeURIComponent(defaultBuilding || '')}`);
    const ok = res.status === 200 && /no-store/.test(res.headers.get('cache-control') || '') && body && Number.isInteger(body.state_version) &&
      graph && body.graph_version === graph.graph_version;
    if (ok) { pass('S6', `status state_version ${body.state_version}`); } else { fail('S6', `status: ${res.status} ${res.headers.get('cache-control')}`); }
  });

  await check('S7', async () => {
    const { res, body } = await getJson(`${base}/api/knowledge`);
    if (res.status === 200 && body && body.schema === 'bw-kb/1') { pass('S7', `knowledge ${body.version}`); } else { fail('S7', `knowledge: ${res.status}`); }
  });

  await check('S8', async () => {
    const res = await get(`${base}/`);
    await res.text();
    const problems = [];
    if (res.status !== 200) { problems.push(`status ${res.status}`); }
    const got = cspHeaderMap(res.headers.get('content-security-policy'));
    const want = expectedCsp();
    if (got.size !== want.size || Array.from(want.entries()).some(([k, v]) => got.get(k) !== v)) { problems.push('Content-Security-Policy differs'); }
    if (new URL(res.url).protocol === 'https:' && !res.headers.get('strict-transport-security')) { problems.push('no Strict-Transport-Security'); }
    if (res.headers.get('x-powered-by')) { problems.push('X-Powered-By present'); }
    if (!/no-cache/.test(res.headers.get('cache-control') || '')) { problems.push('Cache-Control is not no-cache'); }
    if (problems.length) { fail('S8', 'headers: ' + problems.join('; ')); } else { pass('S8', 'headers'); }
  });

  await check('S9', async () => {
    const { res, body } = await getJson(`${base}/manifest.json`);
    const want = JSON.parse(fs.readFileSync(path.join(ROOT, 'public', 'manifest.json'), 'utf8'));
    const ok = res.status === 200 && body && body.start_url === want.start_url && body.scope === want.scope && body.display === want.display &&
      JSON.stringify(body.icons) === JSON.stringify(want.icons);
    if (ok) { pass('S9', 'manifest'); } else { fail('S9', `manifest: ${res.status}`); }
  });

  await check('S10', async () => {
    const res = await get(`${base}/sw.js`);
    const text = await res.text();
    const m = text.match(/const APP_VERSION = '([^']+)';/);
    const ok = res.status === 200 && /no-cache/.test(res.headers.get('cache-control') || '') && m && health && m[1] === health.app_version;
    if (ok) { pass('S10', `service worker ${m[1]}`); } else { fail('S10', `service worker: ${res.status} ${m ? m[1] : 'no APP_VERSION'}`); }
  });

  await check('S11', async () => {
    const res = await get(`${base}/lib/router.js`);
    const buf = Buffer.from(await res.arrayBuffer());
    const local = fs.readFileSync(path.join(ROOT, 'services', 'router.js'));
    const ok = res.status === 200 && /javascript/.test(res.headers.get('content-type') || '') && buf.equals(local);
    if (ok) { pass('S11', 'router file identical'); } else { fail('S11', `router file: ${res.status}, identical ${buf.equals(local)}`); }
  });

  await check('S12', async () => {
    const code = graph ? graph.nodes.filter((n) => n.is_qr_anchor).map((n) => n.code).sort()[0] : 'G_ENTRANCE';
    const res = await get(`${base}/navigator.html?qr=${encodeURIComponent(code)}`);
    await res.text();
    if (res.status === 200 && /text\/html/.test(res.headers.get('content-type') || '')) { pass('S12', `deep link ${code}`); } else { fail('S12', `deep link: ${res.status}`); }
  });

  await check('S13', async () => {
    const statuses = await Promise.all(Array.from({ length: 30 }, () => get(`${base}/api/status`).then(async (r) => { await r.arrayBuffer(); return r.status; })));
    const bad = statuses.filter((s) => s !== 200);
    if (!bad.length) { pass('S13', '30 status reads'); } else { fail('S13', `status reads: ${bad.length} not 200 (${bad[0]})`); }
  });

  if (args.adminKeyEnv) {
    await check('S14', async () => {
      const key = process.env[args.adminKeyEnv];
      if (!key) { fail('S14', `admin: environment variable ${args.adminKeyEnv} is empty`); return; }
      const a = await getJson(`${base}/api/admin/verify`, { headers: { 'X-Admin-Key': key } });
      const b = await getJson(`${base}/api/admin/verify`, { headers: { 'X-Admin-Key': key, 'X-Forwarded-For': '198.51.100.7' } });
      const c = await get(`${base}/api/admin/verify`, { headers: { 'X-Admin-Key': key + 'x' } });
      await c.text();
      const problems = [];
      if (a.res.status !== 200) { problems.push(`verify ${a.res.status}`); }
      if (b.body && b.body.client_ip === '198.51.100.7') { problems.push('a forged X-Forwarded-For was accepted: TRUST_PROXY is too high'); }
      if (c.status !== 401) { problems.push(`wrong key answered ${c.status}`); }
      if (problems.length) { fail('S14', 'admin: ' + problems.join('; ')); } else { pass('S14', `admin client_ip ${a.body.client_ip}`); }
    });
  }

  if (args.canonicalHost) {
    await check('S15', async () => {
      const r1 = await get(`${base}/`, { redirect: 'manual' });
      const r2 = await get(`${base}/api/health`, { redirect: 'manual' });
      await r1.text(); await r2.text();
      const loc = r1.headers.get('location');
      const ok = r1.status === 301 && loc === `https://${args.canonicalHost}/` && r2.status === 200;
      if (ok) { pass('S15', `canonical host ${args.canonicalHost}`); } else { fail('S15', `canonical host: / ${r1.status} ${loc}, /api/health ${r2.status}`); }
    });
  }

  // ---------------------------------------------------------------- v3.0.0 checks (docs/08 §3.6)
  if (!args.skipV3) {
    await check('S16', async () => {
      const problems = [];
      if (!graph) { problems.push('no graph'); }
      else {
        if (graph.building.building_id !== 'CSE_BLOCK') { problems.push(`default building ${graph.building.building_id}`); }
        const anchors = graph.nodes.filter((n) => n.is_qr_anchor).length;
        if (anchors !== 5) { problems.push(`${anchors} QR anchors, expected 5`); }
        if (graph.nodes.some((n) => n.type === 'RAMP') || graph.edges.some((e) => e.type === 'RAMP')) { problems.push('a ramp on the real building'); }
      }
      if (problems.length) { fail('S16', 'anchors: ' + problems.join('; ')); } else { pass('S16', 'CSE_BLOCK has 5 QR anchors and no ramp'); }
    });

    await check('S17', async () => {
      const problems = [];
      const list = await getJson(`${base}/api/buildings`);
      const bs = (list.body && list.body.buildings) || [];
      const demo = bs.find((b) => b.building_id === 'DEMO_ACCESS_BLOCK');
      if (!demo) { problems.push('DEMO_ACCESS_BLOCK not listed'); }
      else {
        if (demo.is_demo !== true) { problems.push('is_demo is not true'); }
        if (bs[0] && bs[0].building_id === 'DEMO_ACCESS_BLOCK') { problems.push('the demo building is listed first'); }
        const dg = await getJson(`${base}/api/graph?building_id=DEMO_ACCESS_BLOCK`);
        const body = { from: 'DA_G_MAIN_ENT', to: 'DA_G_LOBBY', profile: 'accessible' };
        const r = await getJson(`${base}/api/route`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
        if (!dg.body || r.res.status !== 200 || !r.body || r.body.status !== 'OK') { problems.push(`route ${r.res.status} ${r.body && r.body.status}`); }
        else {
          const byCode = Object.fromEntries(dg.body.edges.map((e) => [e.code, e]));
          const types = r.body.route.edges.map((c) => byCode[c] && byCode[c].type);
          if (!types.includes('RAMP')) { problems.push('no ramp on the step-free route'); }
          if (types.includes('STEPS') || types.includes('STAIRS')) { problems.push('steps on the step-free route'); }
          r.body.route.edges.forEach((c) => { const e = byCode[c]; if (e && e.type === 'RAMP' && Math.abs(e.rise_m) / e.distance_m > 1 / 12 + 1e-9) { problems.push(`${c} steeper than 1:12`); } });
          const st = await getJson(`${base}/api/status?building_id=DEMO_ACCESS_BLOCK`);
          const mine = Router.route(Router.createGraph(dg.body), body, Router.mergeState(st.body, {}));
          if (JSON.stringify(mine.route && mine.route.nodes) !== JSON.stringify(r.body.route.nodes)) { problems.push('server path differs from the device'); }
        }
      }
      if (problems.length) { fail('S17', 'demo: ' + problems.join('; ')); } else { pass('S17', 'DEMO_ACCESS_BLOCK step-free route over 1:12 ramps'); }
    });

    await check('S18', async () => {
      const problems = [];
      for (const page of ['/dashboard.html', '/admin.html']) {
        const res = await get(`${base}${page}`);
        await res.text();
        if (res.status !== 200 || !/text\/html/.test(res.headers.get('content-type') || '')) { problems.push(`${page} ${res.status}`); continue; }
        if (!/no-cache/.test(res.headers.get('cache-control') || '')) { problems.push(`${page} Cache-Control`); }
        const got = cspHeaderMap(res.headers.get('content-security-policy'));
        const want = expectedCsp();
        if (got.size !== want.size || Array.from(want.entries()).some(([k, v]) => got.get(k) !== v)) { problems.push(`${page} Content-Security-Policy differs`); }
      }
      if (problems.length) { fail('S18', 'pages: ' + problems.join('; ')); } else { pass('S18', 'dashboard and admin pages with the strict CSP'); }
    });
  }

  const failed = results.filter((x) => !x).length;
  process.stdout.write(`${failed ? 'FAIL' : 'PASS'} ${results.length - failed}/${results.length} checks against ${base}\n`);
  return failed ? 1 : 0;
}

if (require.main === module) {
  main().then((code) => { process.exitCode = code; }, (err) => { process.stderr.write(String(err && err.stack || err) + '\n'); process.exitCode = 1; });
}

module.exports = { parseArgs, cspHeaderMap, expectedCsp };
