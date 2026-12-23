# 08 — Deployment, Operations and Scaling

**Status:** v3.0 (app 3.0.0, dataset 3.0.0) · **Date:** 2026-12-23
**Depends on:** `01`–`07` · **Implements:** SRS-07, SRS-16, SRS-17, FR-O-01, FR-O-02, FR-P-03, G5, RC-2, RC-4, RC-5, Gates A1, A6, A8, A9, UX-G6
**Code owners (Step 2):** `package.json`, `package-lock.json`, `.env.example`, `.gitignore`, `.github/workflows/ci.yml`, `render.yaml`, `scripts/smoke.js`, `public/manifest.json`, `public/sw.js`, `public/icons/*`

---

## 0. External facts and their sources

Hosting providers change limits, names and dashboards faster than a specification. Every fact in this document that comes from outside the repository is listed here with its source. Each one was either verified on 2026-12-12 from a source reachable from the authoring environment, or is marked **Confirm at deploy**. Those marked facts could not be checked from the authoring environment (render.com was not reachable), so the deployer checks them on the provider's site before relying on them. When a provider's current documentation disagrees with this table, the provider wins: record the difference under "Spec corrections" in the test report (`07` §11) and correct this table.

| # | Fact | Source | Status |
|---|---|---|---|
| X1 | Node.js 24 "Krypton" is an LTS line: maintenance since 2026-10-20, end of life 2028-04-30 (latest 24.24.0). Node 22 "Jod" ends 2027-04-30. Node 26 "Lithium" became LTS on 2026-10-28 | `nodejs/Release` `schedule.json`; `nodejs.org/dist/index.json` | Verified |
| X2 | Latest versions: express 5.3.0, mysql2 3.26.6, helmet 9.0.0 (declares Node ≥ 22.0.0), compression 1.8.2, dotenv 18.0.10 | npm registry | Verified |
| X3 | `dotenv.config()` prints a start-up message unless it is called with `quiet: true` | dotenv 18 README | Verified |
| X4 | helmet merges its own CSP defaults into custom directives unless `useDefaults: false`. Its default HSTS header is `max-age=31536000; includeSubDomains` | helmet 9 README | Verified |
| X5 | mysql2 checks the database certificate's host name only with `ssl.verifyIdentity: true`. Its idle-connection reaper runs only when `maxIdle < connectionLimit`. Without TLS it refuses the RSA key exchange of `caching_sha2_password` unless `allowPublicKeyRetrieval` is set | mysql2 3.26.6 source (`lib/base/connection.js`, `lib/base/pool.js`, `lib/auth_plugins/server_public_key.js`) | Verified |
| X6 | TiDB Cloud Starter public endpoint: TLS 1.2 or 1.3 required; certificates from Let's Encrypt, so system root stores work; port 4000; every user name carries the instance's prefix (`<prefix>.root`); default database `test` | TiDB Cloud docs (`pingcap/docs`: TLS connections, Select your plan) | Verified |
| X7 | Free quota for each of an organisation's first five Starter instances: 5 GiB row storage, 5 GiB columnar storage, 50 million Request Units (RUs) per month. At the quota, new connections are refused until the month resets or a spending limit is set. Billing applies only beyond the free quota | `pingcap/docs`: Select your plan; Limitations and quotas | Verified |
| X8 | Starter on AWS: idle public-endpoint connections are closed after 340 s, and TCP keep-alive cannot prevent it. Connections open longer than 30 minutes may be closed; TiDB recommends a maximum connection lifetime, starting at 5 minutes. At most 400 concurrent connections per free instance | `pingcap/docs`: Limitations and quotas | Verified |
| X9 | Starter backups: daily. Free instances keep a backup for 1 day; with a spending limit above 0, retention is 1–30 days (default 14). Snapshot restore only | `pingcap/docs`: Back up and restore | Verified |
| X10 | Render Blueprint keys `services`, `type: web`, `name`, `runtime: node`, `plan: free` / `starter`, `region`, `buildCommand`, `startCommand`, `healthCheckPath`, `autoDeploy`, and `envVars` entries with `key` + `value` or `generateValue: true` | `render-examples` repositories on GitHub (express-hello-world, sveltekit, n8n, umami, minio and others) | Verified by example |
| X11 | `envVars` entries with `sync: false` are asked for in the dashboard when the Blueprint is created, and later Blueprint syncs leave their values alone. `generateValue` creates a value once. The region `singapore` exists | Render Blueprint reference | **Confirm at deploy** |
| X12 | Render free web services: one instance, no persistent disk (ephemeral filesystem), spin down after 15 minutes without inbound traffic and take up to about a minute to start again (planning figure in `07` §8: about 50 s), and draw on a monthly allowance of free instance hours per workspace. Paid instance types do not spin down, and can run more than one instance. Runtime logs are kept for a limited period that depends on the plan | Render free-tier, scaling and logging documentation | **Confirm at deploy** |
| X13 | Render custom domains: a CNAME to the service's `onrender.com` host name; Render verifies it and issues the TLS certificate automatically. The `onrender.com` host name is derived from the service name and can differ when that name is taken | Render custom-domain documentation | **Confirm at deploy** |
| X14 | Current major versions: `actions/checkout` v7, `actions/setup-node` v7 | `package.json` of both repositories | Verified |
| X15 | `node --test tests/` fails on Node 22 (the directory is run as a file); `node --test "tests/*.test.js"` runs every test file | Run on Node 22.23.5 | Verified |
| X16 | The plaque URLs on `wayfinding.bietdvg.edu` encode as QR versions 6–7 at error-correction level H (versions 6–8 since dataset 2.0.0; worst case `G_EXIT_STAIRS_LIB`, 49 × 49 modules); on `biet-wayfinding.onrender.com` as versions 7–8 (49 × 49). At level Q every custom-domain URL fits version 5 (37 × 37) | `qrcode` 1.4.4 (the CDN build's version) run on all 26 anchor URLs | Verified |
| X17 | `autocannon` 9 command line: `-c` connections, `-R` overall requests per second, `-d` duration in seconds. Its latency table shows the 2.5 %, 50 %, 97.5 % and 99 % percentiles | `autocannon` 9.0.0 README (npm registry) | Verified |
| X18 | `ffmpeg` 6.1 accepts the encoding commands of §8.2 as written: H.264 and VP9 output, 1280 × 720, 30 fps, 12.0 s seamless loop, no audio, metadata removed, MP4 index at the front | Run on ffmpeg 6.1.1 with a generated test clip | Verified |

---

## 1. Environments, toolchain and build

### 1.1 Environments

| Environment | URL | Runs on | Database | Deploys from | Purpose |
|---|---|---|---|---|---|
| Local | `http://localhost:3000` | Developer machine | JSON mode with no set-up, or a local MySQL 8.4 container (§1.7) | Working copy | Development, unit and API tests |
| CI | — | GitHub Actions, `ubuntu-latest` | JSON mode; MySQL 8.4 service container in the `mysql` job | Every push to `main` and every pull request | The RC-2 gate (§1.5) |
| Staging | `https://biet-wayfinding-staging.onrender.com` | Render web service, free plan | TiDB Cloud Starter instance `bw-staging` | `main`, automatically | Manual tests (`07` §3), TC-D-01, TC-D-02, rehearsal of every release |
| Production | `https://biet-wayfinding.onrender.com`, then `https://wayfinding.bietdvg.edu` (§4) | Render web service (§3.2 for the plan) | TiDB Cloud Starter instance `bw-prod` | `main`, by manual deploy after sign-off | Public use and printed plaques |

- The `onrender.com` host names follow the service names in `render.yaml` (§2.1). If Render shows a different host name (X13), use the one the dashboard shows wherever this document names an `onrender.com` host.
- Staging and production use **separate TiDB instances**, not two databases in one instance. TC-D-01 changes the staging database password, which must never affect production, and each instance has its own free quota (X7).

### 1.2 Toolchain

- **Node.js 24 LTS** on Render (`NODE_VERSION=24`, §2.1). It is supported until 2028-04-30 (X1), beyond Phase 1. CI also runs Node 22, the oldest version the dependencies allow (helmet 9 requires Node ≥ 22, X2), so a developer on Node 22 gets the same results. Moving to Node 26 means changing `NODE_VERSION` and the CI matrix once CI passes on it.
- **npm** as bundled with Node. No global tools. `package-lock.json` is committed, and every automated install runs `npm ci`.
- Optional, for specific tasks only: Docker with `mysql:8.4` (§1.7, TC-D-02 locally); the `mysql` command-line client (§3.1, §3.9); `ffmpeg` (§8); a phone with a QR camera (§6).

### 1.3 `package.json`

```json
{
  "name": "biet-smart-wayfinding",
  "version": "3.0.0",
  "private": true,
  "description": "Smart Indoor Wayfinding and Safe Emergency Route Planning - BIET Davangere, Department of CSE",
  "license": "UNLICENSED",
  "main": "server.js",
  "engines": { "node": ">=22" },
  "scripts": {
    "start": "node server.js",
    "test": "node --test \"tests/*.test.js\"",
    "verify:graph": "node scripts/verify-graph.js",
    "verify:data": "node scripts/build-seed.js --check",
    "build:seed": "node scripts/build-seed.js --write",
    "smoke": "node scripts/smoke.js"
  },
  "dependencies": {
    "compression": "^1.8.2",
    "dotenv": "^18.0.10",
    "express": "^5.3.0",
    "helmet": "^9.0.0",
    "mysql2": "^3.26.6"
  }
}
```

- **No `devDependencies`.** Tests use `node:test` and `node:assert` (`02` AP-7). The verifiers and the smoke checker use Node built-ins and the app's own modules.
- `"license": "UNLICENSED"` marks the code as not licensed for reuse until BIET chooses a licence. Changing it is a one-line edit.
- **The `test` glob is quoted** so that Node, not the shell, expands it, which works the same in `sh` and Windows `cmd`. Passing the directory itself (`node --test tests/`) fails (X15).
- Caret ranges plus the committed lockfile keep installs reproducible. An upgrade is a reviewed lockfile change (`npm update`, then CI).
- `version` is the `APP_VERSION` (§5.3) that `/api/health` reports as `app_version`.

### 1.4 Dependency notes for Step 2

| Package | Rule |
|---|---|
| express 5 | Use Express 5 route-path syntax: wildcards are named (`/*splat`). Rejected promises from `async` handlers reach the error handler without wrappers |
| helmet 9 | `helmet({ contentSecurityPolicy: { useDefaults: false, directives: … } })` with exactly the directives of `02` §10.2. With the defaults merged in, helmet would add directives of its own and the header would no longer equal the spec (TC-S-04, X4). The default HSTS header stays |
| dotenv 18 | First line of `server.js`: `require('dotenv').config({ quiet: true })`. Without `quiet`, dotenv prints a line that is not JSON and breaks the one-object-per-line log rule (TC-D-04, X3). Values already in the environment (Render's) are never overridden |
| mysql2 3 | Pool and TLS settings, and the reasons for them, are in `02` §5.3 (X5, X8) |
| compression | Default options |
| pdf.js (vendored, not an npm dependency) | `pdfjs-dist@6.5.438` files copied into `public/vendor/pdfjs/` with its Apache-2.0 `LICENSE` and a `VERSION` file holding the version, the tarball URL and the SHA-384 of `pdf.min.mjs` and `pdf.worker.min.mjs`. To update: `npm pack pdfjs-dist@<version>` in an empty directory, copy `build/pdf.min.mjs`, `build/pdf.worker.min.mjs`, `standard_fonts/` and `LICENSE`, recompute the hashes with `openssl dgst -sha384 -binary <file> \| openssl base64 -A`, update `VERSION` and `02` §4.1. Never below 4.2.67 (CVE-2024-4367). `package.json` keeps zero devDependencies |

### 1.5 Continuous integration (`.github/workflows/ci.yml`)

The workflow runs on every push to `main` and on every pull request. Branch protection on `main` requires it to pass before a merge. A green run on the release commit is the RC-2 evidence (`07` §10).

```yaml
name: ci
on:
  push:
    branches: [main]
  pull_request:
permissions:
  contents: read
jobs:
  test:
    runs-on: ubuntu-latest
    strategy:
      matrix:
        node: [22, 24]
    steps:
      - uses: actions/checkout@v7
      - uses: actions/setup-node@v7
        with:
          node-version: ${{ matrix.node }}
          cache: npm
      - run: npm ci
      - run: npm test
      - run: npm run verify:data
      - run: npm run verify:graph
  mysql:
    runs-on: ubuntu-latest
    services:
      mysql:
        image: mysql:8.4
        env:
          MYSQL_ROOT_PASSWORD: ci-throwaway-password
          MYSQL_DATABASE: biet_wayfinding
        ports:
          - 3306:3306
        options: >-
          --health-cmd "mysqladmin ping -h 127.0.0.1 -uroot -pci-throwaway-password"
          --health-interval 5s --health-timeout 5s --health-retries 30
    env:
      MYSQL_HOST: 127.0.0.1
      MYSQL_PORT: "3306"
      MYSQL_USER: root
      MYSQL_PASSWORD: ci-throwaway-password
      MYSQL_DATABASE: biet_wayfinding
      MYSQL_SSL: "false"
      LOG_LEVEL: warn
    steps:
      - uses: actions/checkout@v7
      - uses: actions/setup-node@v7
        with:
          node-version: 24
          cache: npm
      - run: npm ci
      - name: Start one server per data mode
        run: |
          DB_MODE=mysql PORT=3000 node server.js > mysql.log 2>&1 &
          DB_MODE=json PORT=3001 node server.js > json.log 2>&1 &
      - run: npm run smoke -- http://127.0.0.1:3000 --expect-db mysql --dataset data/campus-graph.json --wait 90
      - run: npm run smoke -- http://127.0.0.1:3001 --expect-db json --dataset data/campus-graph.json --wait 30
      - name: Same graph in both modes (TC-D-02)
        run: |
          curl -fsS "http://127.0.0.1:3000/api/graph?building_id=CSE_BLOCK" -o graph-mysql.json
          curl -fsS "http://127.0.0.1:3001/api/graph?building_id=CSE_BLOCK" -o graph-json.json
          cmp graph-mysql.json graph-json.json
      - name: Server logs
        if: always()
        run: cat mysql.log json.log
```

- The MySQL password exists only inside the throwaway CI container. The repository holds no real secret.
- The `mysql` job runs without TLS on the loopback address, which `02` §5.3 allows only for loopback hosts. That is what lets MySQL 8.4's default authentication plugin work there (X5).
- **Test isolation.** `npm test` never opens a database connection and never writes files. `createApp({ dataset })` uses an in-memory JSON store with runtime-state persistence switched off. `db.js` reads configuration only from the object passed to it, so tests that exercise mode selection (TC-D-01) pass their own `{ DB_MODE, MYSQL_HOST, … }` and never see the real environment. This matters because the Render build (§2.1) runs `npm test` with the service's environment variables present.

### 1.6 Repository hygiene

`.gitignore`:

```text
node_modules/
.env
.env.*
!.env.example
data/runtime-state.json
data/runtime-state.json.tmp
*.log
.DS_Store
```

- Never commit `.env`, admin keys, database passwords, exported alerts (§3.9) or survey photos that show people.
- `seed.sql` and `package-lock.json` are generated files that are committed. CI checks the first (`verify:data`), and `npm ci` fails if the second disagrees with `package.json`.
- JSON mode writes `data/runtime-state.json` through `data/runtime-state.json.tmp` and an atomic rename (`02` §5.3). Both are ignored.

### 1.7 Local quick start

```bash
npm install
npm start
```

This serves `http://localhost:3000` in JSON mode with admin features disabled. The start-up banner (one JSON line) shows `"db_mode":"json"` and `"reason":"unconfigured"`. To try live scope, copy `.env.example` to `.env` and set `ADMIN_API_KEY` (§2.3).

With a local MySQL 8.4 (TC-D-02):

```bash
docker run --name bw-mysql -e MYSQL_ROOT_PASSWORD=local-throwaway-password \
  -e MYSQL_DATABASE=biet_wayfinding -p 127.0.0.1:3306:3306 -d mysql:8.4
```

Then set `MYSQL_HOST=127.0.0.1`, `MYSQL_PORT=3306`, `MYSQL_USER=root`, `MYSQL_PASSWORD=local-throwaway-password` and `MYSQL_SSL=false` in `.env`. Wait until `docker logs bw-mysql` reports that the server is ready for connections, then run `npm start`. The banner shows `"db_mode":"mysql"`, and the first boot creates the tables and seeds the dataset. If the container is not ready yet, `DB_MODE=auto` starts in JSON mode; restart once it is.

---

## 2. Configuration

### 2.1 Render Blueprint (`render.yaml`)

```yaml
# render.yaml - Render Blueprint (docs/08 §2.1). Secrets are entered in the dashboard, never here.
services:
  - type: web
    name: biet-wayfinding-staging
    runtime: node
    plan: free
    region: singapore
    branch: main
    autoDeploy: true
    buildCommand: npm ci && npm test && npm run verify:data && npm run verify:graph
    startCommand: npm start
    healthCheckPath: /api/health
    envVars:
      - key: NODE_VERSION
        value: "24"
      - key: NODE_ENV
        value: production
      - key: DB_MODE
        value: auto
      - key: MYSQL_HOST
        sync: false
      - key: MYSQL_PORT
        value: "4000"
      - key: MYSQL_USER
        sync: false
      - key: MYSQL_PASSWORD
        sync: false
      - key: MYSQL_DATABASE
        value: biet_wayfinding
      - key: MYSQL_SSL
        value: "true"
      - key: DB_AUTO_MIGRATE
        value: "true"
      - key: DB_AUTO_SEED
        value: "true"
      - key: ADMIN_API_KEY
        generateValue: true
      - key: TRUST_PROXY
        value: "1"
      - key: LOG_LEVEL
        value: info
  - type: web
    name: biet-wayfinding
    runtime: node
    plan: free
    region: singapore
    branch: main
    autoDeploy: false
    buildCommand: npm ci && npm test && npm run verify:data && npm run verify:graph
    startCommand: npm start
    healthCheckPath: /api/health
    envVars:
      - key: NODE_VERSION
        value: "24"
      - key: NODE_ENV
        value: production
      - key: DB_MODE
        value: auto
      - key: MYSQL_HOST
        sync: false
      - key: MYSQL_PORT
        value: "4000"
      - key: MYSQL_USER
        sync: false
      - key: MYSQL_PASSWORD
        sync: false
      - key: MYSQL_DATABASE
        value: biet_wayfinding
      - key: MYSQL_SSL
        value: "true"
      - key: DB_AUTO_MIGRATE
        value: "true"
      - key: DB_AUTO_SEED
        value: "true"
      - key: ADMIN_API_KEY
        generateValue: true
      - key: CAMPUS_SECURITY_PHONE
        sync: false
      - key: CANONICAL_HOST
        sync: false
      - key: PUBLIC_BASE_URL
        sync: false
      - key: HERO_VIDEO_URL
        sync: false
      - key: TRUST_PROXY
        value: "1"
      - key: LOG_LEVEL
        value: info
```

- **The build is a gate.** A failing test or verifier fails the build, and Render keeps the previous deploy live. Staging deploys every push to `main`; production deploys only when someone triggers it (§3.5).
- `plan: free` meets G5 (zero cost). Whether production stays on it once plaques are on the walls is decided in §3.2.
- `region: singapore` is the Render region nearest to Davangere; place the TiDB instances near it (§3.1). Confirm that the region exists (X11).
- `CAMPUS_SECURITY_PHONE`, `CANONICAL_HOST`, `PUBLIC_BASE_URL` and `HERO_VIDEO_URL` are `sync: false` so that values set later, when their gates close, are never overwritten by a Blueprint sync (X11). If the dashboard requires a value for every `sync: false` key when the Blueprint is first created, leave those four out of the file and add them in the dashboard when needed.

### 2.2 Environment variables

"Unset" means the variable is absent or empty. Secrets are marked **(secret)**: they live only in the Render dashboard and a password manager, and never appear in logs, Git, screenshots or chat.

| Variable | When unset | Staging | Production | Rule and effect |
|---|---|---|---|---|
| `PORT` | `3000` | Set by Render | Set by Render | Integer 1–65535 |
| `NODE_ENV` | `development` | `production` | `production` | `production` removes stack traces from error responses (`02` §5.1) |
| `NODE_VERSION` | — | `24` | `24` | Read by Render's build, not by the app |
| `DB_MODE` | `auto` | `auto` | `auto` | `auto`, `mysql` (strict: exit 1 when the database is unreachable at boot) or `json` (`02` §5.3). Use `mysql` as soon as more than one instance runs (§9.3) |
| `MYSQL_HOST` | JSON mode, reason `unconfigured` | `bw-staging` host | `bw-prod` host | Host name from the TiDB "Connect" dialog (§3.1) |
| `MYSQL_PORT` | `3306` | `4000` | `4000` | Integer 1–65535 |
| `MYSQL_USER` | — | `<prefix>.bw_app` | `<prefix>.bw_app` | The instance's application user (§3.1), never `root` |
| `MYSQL_PASSWORD` **(secret)** | — | Staging app password | Production app password | §3.1 |
| `MYSQL_DATABASE` | `biet_wayfinding` | `biet_wayfinding` | `biet_wayfinding` | Must exist; §3.1 creates it |
| `MYSQL_SSL` | `false` | `true` | `true` | `true`: TLS with chain and host-name verification. `false` is accepted only for a loopback host (`02` §5.3). TiDB Cloud requires `true` (X6) |
| `MYSQL_SSL_CA` | Node's root store | — | — | PEM text of a private CA. Not needed for TiDB Cloud (X6) |
| `DB_CONNECT_TIMEOUT_MS` | `5000` | `5000` | `5000` | Integer 1000–30000 |
| `DB_AUTO_MIGRATE` | `true` | `true` | `true` | `true` or `false`. Creates missing tables from `schema.sql` |
| `DB_AUTO_SEED` | `true` | `true` | `true` | `true` or `false`. Seeds a building that has no rows, and reseeds one whose stored `graph_version` differs from the dataset's (`03` §4). With `false`, a mismatch is logged at `warn` and the database topology is served unchanged |
| `ADMIN_API_KEY` **(secret)** | Admin disabled (`503 ADMIN_DISABLED`) | Generated (§2.3) | Generated (§2.3) | At least 24 characters, or admin stays disabled with a `warn` log (`04` §2.2) |
| `CAMPUS_SECURITY_PHONE` | `null` in `/api/config`; button hidden | — | Set when Gate A6 closes | A leading `+` or digit, then digits, spaces or hyphens; 3–20 characters. The `tel:` link removes spaces and hyphens. Never invented (`01` A6) |
| `HERO_VIDEO_URL` | Local files only | — | Optional (§8.3) | An `https:` URL whose path ends in `.mp4` or `.webm` (`04` §4.2) |
| `CANONICAL_HOST` | No redirects | — | `wayfinding.bietdvg.edu` after Gate A9 (§4) | Host name only: lower case, no scheme, port or path. HTML requests on other hosts get `301` to it; API calls are never redirected (`02` §9) |
| `PUBLIC_BASE_URL` | — | — | Production URL | An `https:` origin. Used only in logs and the start-up banner |
| `TRUST_PROXY` | `1` | `1` | `1`, then verified (§3.6) | A non-negative integer (proxy hops), `true`, `false`, or a comma-separated list of addresses or subnets, passed to Express's `trust proxy` (`02` §5.1) |
| `LOG_LEVEL` | `info` | `info` | `info` | `debug`, `info`, `warn` or `error` |

**Validation at boot.** Invalid values for variables that change how the server runs (`PORT`, `DB_MODE`, `MYSQL_PORT`, `MYSQL_SSL`, `DB_CONNECT_TIMEOUT_MS`, `DB_AUTO_MIGRATE`, `DB_AUTO_SEED`, `TRUST_PROXY`, `LOG_LEVEL`) stop the process with exit code 1 and one JSON `error` line naming the variable; guessing would hide a misconfiguration. An invalid optional value (`ADMIN_API_KEY` too short, `CAMPUS_SECURITY_PHONE`, `HERO_VIDEO_URL`, `CANONICAL_HOST`, `PUBLIC_BASE_URL`) is ignored with a `warn` line naming the variable. A secret's value never appears in a log line, not even in part.

**Start-up banner** (one `info` line): `app_version`, `router_version`, Node version, `NODE_ENV`, `db_mode` and `reason`, `admin_enabled`, `canonical_host`, `public_base_url`, `trust_proxy`, and the `graph_version` of each building.

### 2.3 Admin key: creation, hand-over and rotation

1. **Create.** Render creates a random key for each service at Blueprint creation (`generateValue: true`, X10). To create one yourself, run `node -e "console.log(require('crypto').randomBytes(32).toString('base64url'))"`, which prints 43 URL-safe characters. Staging and production always have different keys.
2. **Hand over** to the people who operate live scope: the campus safety officer and the project lead. Use a password manager or hand it over in person. Never send it in chat groups, e-mail bodies, commit messages or screenshots, and never print it.
3. **Use.** It is entered in the drawer's live-scope field, verified with `GET /api/admin/verify`, and kept only in that tab's `sessionStorage` (`06` §7.5).
4. **Rotate** when someone who knew the key leaves the role, after any suspected disclosure, and at the start of each semester:
   - Create a new key (step 1) and replace `ADMIN_API_KEY` in the Render dashboard, then save and deploy.
   - Once the new deploy is live, the old key gets `401 ADMIN_KEY_INVALID`. An operator with an open live-scope tab closes it (which clears the stored key), opens the drawer again and verifies with the new key.
   - Hand the new key over (step 2). Check it with `npm run smoke -- <url> --admin-key-env BW_ADMIN_KEY` (§3.6).
   - Record the date and reason in the operations log, never the key.
5. Phase 1 has one key and no overlap window (`02` ADR-06). A rotation makes live scope unavailable for the length of one deploy, so never rotate during a drill or an event.
6. To switch live scope off entirely, clear `ADMIN_API_KEY`. Admin endpoints then answer `503 ADMIN_DISABLED`.

### 2.4 `.env.example`

```dotenv
# .env.example - copy to .env for local development (docs/08 §2.4). Never commit .env.
# With nothing set, `npm start` serves http://localhost:3000 in JSON mode with admin disabled.

PORT=3000
NODE_ENV=development
LOG_LEVEL=info

# Data mode: auto | mysql | json (docs/02 §5.3). Leave MYSQL_HOST empty for JSON mode.
DB_MODE=auto
MYSQL_HOST=
MYSQL_PORT=3306
MYSQL_USER=
MYSQL_PASSWORD=
MYSQL_DATABASE=biet_wayfinding
# true for TiDB Cloud (port 4000). false only for a MySQL server on this machine (127.0.0.1).
MYSQL_SSL=false
MYSQL_SSL_CA=
DB_CONNECT_TIMEOUT_MS=5000
DB_AUTO_MIGRATE=true
DB_AUTO_SEED=true

# Live scope (hazards, live crowd values, rescue queue). At least 24 characters; empty disables it.
# Create one with: node -e "console.log(require('crypto').randomBytes(32).toString('base64url'))"
ADMIN_API_KEY=

# Gate A6: set only once campus administration confirms the number. Empty hides the button.
CAMPUS_SECURITY_PHONE=

# Optional https .mp4 or .webm background video for the landing page (docs/08 §8).
HERO_VIDEO_URL=

# Production only (docs/08 §4).
CANONICAL_HOST=
PUBLIC_BASE_URL=

# Proxy hops in front of the app: 0 locally, 1 on Render (verified per docs/08 §3.6).
TRUST_PROXY=0
```

---

## 3. Deployment on Render with TiDB Cloud Starter

### 3.1 Create the TiDB Cloud Starter instances

1. In the TiDB Cloud console, create two Starter instances, `bw-staging` and `bw-prod`. Choose AWS and the region nearest to Render's Singapore region: AWS Singapore (`ap-southeast-1`) if the console offers it. Keep the spending limit at 0 for staging; for production, see §3.9.
2. For each instance, open **Connect** and note the host, the port (4000) and the user-name prefix. Generate the root password and store it in the password manager. Root is used only for the statements below, never by the app.
3. Connect as root with any MySQL client over TLS (X6), for example:

   ```bash
   mysql -u '<prefix>.root' -h <host> -P 4000 -D test --ssl-mode=VERIFY_IDENTITY \
     --ssl-ca=/etc/ssl/certs/ca-certificates.crt -p
   ```

   `--ssl-ca` is the operating system's CA bundle; the path shown is the Debian and Ubuntu one.
4. Create the database and the application user:

   ```sql
   CREATE DATABASE IF NOT EXISTS biet_wayfinding;
   CREATE USER '<prefix>.bw_app' IDENTIFIED BY '<app password>';
   GRANT ALL PRIVILEGES ON biet_wayfinding.* TO '<prefix>.bw_app';
   ```

   `<prefix>` is the instance's user-name prefix. Create `<app password>` with `node -e "console.log(require('crypto').randomBytes(24).toString('base64url'))"`. That gives 32 URL-safe characters, which need no quoting in SQL, shells or the dashboard. The application user's rights end at the `biet_wayfinding` database: it can create its own tables (`DB_AUTO_MIGRATE`) and nothing else.
5. Create no tables by hand. The first boot creates the schema and seeds the dataset (§3.3).

### 3.2 Create the Render services

1. Push the repository, including `render.yaml`, to GitHub, and protect `main` with the CI check (§1.5).
2. In the Render dashboard, create a **Blueprint** from the repository. Render lists the two services of `render.yaml`.
3. Enter the `sync: false` values. `biet-wayfinding-staging` gets `MYSQL_HOST`, `MYSQL_USER` and `MYSQL_PASSWORD` from `bw-staging`; `biet-wayfinding` gets them from `bw-prod`. Leave production's optional values empty for now (§2.1).
4. Apply. Staging builds and deploys. Production may deploy once when it is created; after that, only a manual deploy updates it (`autoDeploy: false`). Production is not announced or used until §3.3 is complete.
5. **Instance type: decide before plaques go on the walls.** The free plan meets G5 (zero cost), with one limitation. An instance that receives no traffic for 15 minutes spins down, and the next visitor waits up to about a minute while it starts (X12). A returning visitor is covered: the service worker serves the navigator, and the device computes routes and evacuations (`02` §6, TC-O-02). A first-time visitor who scans a plaque has nothing cached and waits that long for the first page. The HoD therefore chooses one of two options and the project lead records the choice in the operations log (§3.7):
   - stay on the free plan and accept the wait after quiet periods; or
   - move production to a paid instance type that does not spin down (set its `plan` in `render.yaml`, for example `starter`; X10, X12). Its price is checked on Render's pricing page when the decision is made.

   Staging stays on the free plan in both cases.

### 3.3 First deployment

| Step | Action | Expected |
|---|---|---|
| 1 | Watch the staging build log | `npm ci`, `npm test`, `verify:data` and `verify:graph` pass, and the service starts |
| 2 | Read the start-up log | The banner shows `"db_mode":"mysql"`. On the first boot, log lines also report the schema being created and `CSE_BLOCK` being seeded |
| 3 | `curl -s https://biet-wayfinding-staging.onrender.com/api/health` | `db_mode: "mysql"`, `db.connected: true`, `db.durable: true`, `admin_enabled: true` |
| 4 | Run the smoke checks with the admin key (§3.6) | Every check passes. Note the `client_ip` printed by S14 |
| 5 | Check the proxy setting | S14's `client_ip` equals the public IP of the network the operator is on, as shown by the network's router or any what-is-my-IP page opened on the same network. If it shows a different address, set `TRUST_PROXY` to `2`, deploy and check again, then `3`. S14's forged-address check must also pass. Record the working value in the operations log |
| 6 | Run the manual tests on staging (`07` §3), including TC-D-01 and TC-D-02 | As specified in `07` |
| 7 | Production: **manual deploy** of the same commit, then steps 2–5 against the production URL | The same results. Record `app_version`, `graph_version` and the commit in the test report (`07` §11) |

### 3.4 TiDB connection behaviour and quota

- **TLS.** The app connects with TLS 1.2 or later and verifies both the certificate chain, against Node's root store, and the host name (`verifyIdentity`). TiDB's Let's Encrypt certificates need no CA file (X6, `02` §5.3).
- **Idle and long-lived connections.** TiDB closes idle public-endpoint connections after 340 s and may close connections older than 30 minutes (X8). The pool closes idle connections after 60 s and retires connections first used more than 300 s earlier. It retries a failed read once on a new connection (`02` §5.3). A write is never silently repeated once it may have reached the database.
- **Connections.** At most 5 per app instance, far below the 400 a free instance allows (X8).
- **Quota.** Database load does not grow with the number of visitors, because the server answers visitors from memory:

| Database operation | Maximum rate per app instance | Rule |
|---|---|---|
| Live-state read (serves `/api/status` and route requests) | One set of queries per 2 s per building, and only while requests arrive | `02` §5.3 (2 s cache) |
| Graph snapshot refresh | One per 300 s | `02` §5.3 |
| Health ping | One per 15 s, however often `/api/health` is called | `04` §4.1 |
| Live crowd writes | One per 2 s per feed while a live webcam counter runs, plus manual changes | `04` §5.4, `06` §6.6 |
| Hazard changes, alert status changes | Operator actions only | `04` §5 |
| New rescue alerts | At most 20 per 10 min per IP, or 200 during an incident | `04` §2.3 |

- **Data volume.** The dataset is about 93 KB of compact JSON, 18.5 KB gzipped (dataset 2.0.0, most of it the 2F CAD geometry). A rescue alert row stays under 2 KB even with a 280-character Kannada message. Ten thousand alerts therefore take less than 20 MB, about 0.4 % of the 5 GiB row-storage quota (X7).
- **Watching usage.** Read the RU and storage graphs in the TiDB console after the first pilot week, then monthly and before events, and record them in the operations log. If usage approaches the monthly quota, set a monthly spending limit on `bw-prod` (billing applies only beyond the free quota, X7) and find out which operation drives the usage.
- **At the quota** new connections are refused (X7). The app keeps serving: live state from the last good read (`stale: true`), routing from memory, hazard writes refused with `503 DB_UNAVAILABLE`, and rescue alerts held in the outbox (`02` §5.3). See the runbook (§3.8).

### 3.5 Releases, data changes and rollback

**Release procedure**

1. **Spec first.** A change of behaviour or data updates the affected documents `01`–`08` in the same pull request.
2. Bump `version` in `package.json` and the matching `APP_VERSION` in `public/sw.js`; `npm test` fails if they differ (§5.3, TC-D-03). Use semantic versioning: patch for fixes, minor for features and data changes, major for incompatible API changes.
3. Merge with CI green. Staging deploys automatically.
4. On staging, run the smoke checks (§3.6) and the manual tests the change affects. For a release candidate, run the full `07` suite (`07` §5).
5. Production: manual deploy of the same commit, smoke checks, and a test-report entry.
6. Avoid deploying at class changeover, or during drills and events. A deploy restarts the instance; meanwhile open navigators continue with their cached graph and the device router (`02` §6).

**Data changes** (`data/campus-graph.json`, `data/knowledge-base.json`)

1. Update the documents, then the data. For topology changes run `npm run build:seed`, `npm run verify:graph` and `npm test`.
2. Release as above. On boot, `db.js` reseeds every building whose stored `graph_version` differs from the dataset's, so no manual SQL is needed (`03` §4). Rescue alerts and hazard events are untouched, and feeds keep their live values.
3. Open navigators pick the change up on their next poll. `/api/status` reports the new `graph_version`, and the client fetches `/api/graph` again (`04` §10). The knowledge base is served from the running release's file (`04` §4.11). Browsers may keep the previous copy for up to an hour (`Cache-Control: public, max-age=3600`).
4. If the change alters what a plaque shows (title, floor, emergency strip, refuge line or mini plan), reprint that plaque (§6.5). Never rename a node code that is printed on a plaque: the plaque's URL contains it (`02` §8–9).

With `DB_AUTO_SEED=false`, apply the `seed.sql` of the deployed commit right after the deploy, with the `mysql` client of §3.1 (`-D biet_wayfinding < seed.sql`). The running app picks up the new topology at its next snapshot refresh, within 300 s (`02` §5.3). Never apply a `seed.sql` from a different commit than the one deployed: with `DB_AUTO_SEED=true`, the next boot would reseed back to the deployed dataset anyway.

**Rollback**

- Redeploy the last good commit from the Render dashboard. The older code brings its own dataset, and on boot `db.js` reseeds to that dataset's `graph_version`, so the topology follows the code back by itself.
- Schema changes after v1 must be additive: new tables, or new columns that are nullable or have defaults. The previous release then still runs against the newer schema. A change that is not additive needs its own migration and rollback plan in `03` before it is merged.
- **Rolling back 3.0.0 → 2.0.1.** Nothing to run. 3.0.0 only added the nine tables of `03` §3 (2.0.1 never reads them, and its `ensureSchema` checks only its own seven), so 2.0.1 boots on the same database, reseeds `CSE_BLOCK` back to its 33-anchor `graph_version` and leaves every staff, timetable, announcement, safety-asset, KB, Studio and underlay row in place for a later roll-forward. The `DEMO_ACCESS_BLOCK` rows stay in `buildings`/`nodes`; 2.0.1 lists buildings by id, so `CSE_BLOCK` remains its default; to hide the demo block under 2.0.1, run `UPDATE buildings SET is_active = 0 WHERE building_id = 'DEMO_ACCESS_BLOCK';` (3.0.0's seed sets it back to 1 on the next roll-forward). A Studio custom building's `buildings` row is likewise ignored by 2.0.1 (it has no nodes).

### 3.6 Smoke checks (`scripts/smoke.js`)

`npm run smoke -- <base-url> [options]` checks a running deployment from outside. It uses Node built-ins (`fetch`, `crypto`) plus the app's own `services/router.js` and the `graphVersionOf(dataset, buildingId)` export of `db.js` (`02` §11), so it is run from a checkout of the deployed commit.

| Option | Effect |
|---|---|
| `--expect-db mysql\|json` | S1 also requires this `db_mode` |
| `--dataset <path>` | S3 also compares counts and `graph_version` with this dataset file |
| `--wait <seconds>` | Poll `/api/health` until it answers `200` or the time runs out (cold starts, CI). Default 0 |
| `--admin-key-env <NAME>` | Read the admin key from environment variable `NAME` and run S14. The key never appears on the command line or in the output |
| `--canonical-host <host>` | Run S15 against the base URL's host |
| `--skip-v3` | Skip S16–S18 (for checking a 2.0.1 deployment during a rollback) |

| ID | Request | Passes when |
|---|---|---|
| S1 | `GET /api/health` | `200`; `status: "ok"`; `app_version` and `router_version` present; `db_mode` as expected; in MySQL mode `db.connected` and `db.durable` are `true`; `outbox_pending` is 0 |
| S2 | `GET /api/config` | `200`; emergency numbers 112, 101 and 108; `campus_security_phone` is `null` or matches §2.2; every `hero_video_sources` entry is same-origin or `https:` |
| S3 | `GET /api/graph?building_id=<default>` twice, the second time with `If-None-Match` | `200` with `ETag: "<graph_version>"`, then `304`. With `--dataset`, the node, edge and feed counts and the `graph_version` equal the dataset's |
| S4 | `POST /api/route`, standard profile, from the QR anchor of type `ENTRANCE` whose code sorts first, to the room node (type `CLASSROOM`, `LAB`, `OFFICE`, `HALL` or `LIBRARY`) whose code sorts last on the highest floor. For dataset 2.0.0 and 3.0.0: `G_ENTRANCE` → `2F_STORE_A242` (unchanged) | `status: "OK"`. `status`, `route.nodes` and `route.distance_m` equal what `services/router.js` computes from the served graph and the live state of a `GET /api/status` made just before (`createGraph`, `mergeState(live, {})`, `route`; `04` §9). If `state_version` changed in between, the check runs once more |
| S5 | `POST /api/evacuate`, standard profile, from S4's destination | `status` and path equal the local computation, as in S4 |
| S6 | `GET /api/status?building_id=<default>` | `200`; `Cache-Control: no-store`; integer `state_version`; `graph_version` equals S3's |
| S7 | `GET /api/knowledge` | `200`; `schema: "bw-kb/1"` |
| S8 | `GET /`, following a `301` of S15 to the final response | `200`. `Content-Security-Policy` has exactly the directives and sources of `02` §10.2, compared directive by directive and ignoring whitespace; `Strict-Transport-Security` is present on `https:`; no `X-Powered-By`; `Cache-Control: no-cache` |
| S9 | `GET /manifest.json` | `200`; `start_url`, `scope`, `display` and the icon list as in §5.1 |
| S10 | `GET /sw.js` | `200`; `Cache-Control: no-cache`; declares an `APP_VERSION` equal to S1's `app_version` |
| S11 | `GET /lib/router.js` | `200`; JavaScript; byte-identical to `services/router.js` in the checkout |
| S12 | `GET /navigator.html?qr=<code>`, with the QR anchor whose code sorts first | `200`, HTML |
| S13 | 30 rapid `GET /api/status` requests | All `200`: live-state reads are never rate-limited (`04` §2.3) |
| S14 | `GET /api/admin/verify` with the key; the same with the header `X-Forwarded-For: 198.51.100.7`; once with a wrong key | The first gives `200` and its `client_ip` is printed for §3.3 step 5. The second's `client_ip` is not `198.51.100.7`; if it is, `TRUST_PROXY` is set too high and anyone could forge their address. The wrong key gets `401` |
| S15 | `GET /` and `GET /api/health` on the base host | `/` answers `301` to `https://<canonical-host>/`; `/api/health` answers `200` with no redirect (`02` §9) |
| S16 | `GET /api/graph?building_id=<default>` (S3's body) | The default building is `CSE_BLOCK` with **exactly 5** `is_qr_anchor` nodes, and no RAMP node or segment |
| S17 | `GET /api/buildings`, then `GET /api/graph?building_id=DEMO_ACCESS_BLOCK`, then `POST /api/route` accessible from `DA_G_MAIN_ENT` to `DA_G_LOBBY` | `DEMO_ACCESS_BLOCK` is listed with `is_demo: true` and is not first; the route is `OK`, uses ≥ 1 RAMP segment and no STEPS or STAIRS, every RAMP segment has \|rise_m\| ÷ distance ≤ 1/12, and the path equals the local computation |
| S18 | `GET /dashboard.html` and `GET /admin.html` | Each `200`, HTML, `Cache-Control: no-cache`, and a `Content-Security-Policy` equal to `CSP_DIRECTIVES` directive by directive (as S8) |

The output is one line per check, such as `PASS S3 graph 3f9a1c0b7d2e` or `FAIL S8 headers: Content-Security-Policy differs`, then a summary line. The exit code is 0 when every check that ran passed, 1 when any failed and 2 for a usage error. Each request times out after 15 s. Apart from log lines and the one failed key that S14 adds to the failed-authentication count (`04` §2.2), the checks change nothing on the server.

### 3.7 Monitoring

| What | Where | When |
|---|---|---|
| Deploy status, build logs, runtime logs (one JSON object per line) | Render dashboard | Every deploy; daily during the pilot |
| System status ("Online", "Degraded — JSON mode", "Degraded — database unreachable", "Offline"), data mode and versions | Landing page footer (`05` §7.1.3) | A daily glance by the operator |
| Smoke checks without the admin key | `npm run smoke -- <production URL> --expect-db mysql` | Weekly, and before every drill or event |
| Smoke checks with the admin key | `--admin-key-env` | Monthly, and after every key rotation |
| RU and storage usage | TiDB console | After the first pilot week, then monthly and before events |

These conditions need action:

- `/api/health` does not answer `200`, or stays unreachable for longer than a cold start.
- `db_mode: "json"` in production, which should always be `mysql`.
- `db.connected: false` while `db_mode` is `mysql`.
- `outbox_pending` above 0 for more than a minute.
- Any `error` log line, and `warn` lines about a `graph_version` mismatch, rate limiting or invalid configuration.

An external uptime monitor that calls `/api/health` is optional. On the free plan its requests count as traffic: they keep the instance from spinning down and use up the monthly free instance hours (X12). On a paid instance type it only reports.

The **operations log** is a dated record kept by the project lead, outside the repository: deploys with `app_version`, `graph_version` and commit, smoke results, the `TRUST_PROXY` value found in §3.3, quota readings, key rotations (date and reason, never the key), incidents and decisions such as §3.2 step 5.

**Success metrics** (`01` §10). Phase 1 collects no client analytics and no identifiers. Each metric is measured as follows:

| Metric | How it is measured |
|---|---|
| QR plaque scans per week | Count the `qr_open` lines (`02` §13) in the production logs once a week and record the total, and the count per code if useful, in the operations log. Count weekly because Render keeps logs only for a limited time (X12). Each smoke run adds one line (S12) |
| Route success | Moderated field sessions run like TC-UX-01, once a month during the pilot |
| Accessible-route violations | Rule V10 in every CI run (`03` §7), plus user reports, which are logged as defects (`07` §8) |
| Evacuation-drill time | The safety officer's drill report |
| Voice intent accuracy | A moderated field session with 100 requests from volunteers. The tester notes each request and how the app understood it. The app stores no transcripts (`06` §3.4) |

### 3.8 Runbook

| Symptom | Likely cause | Action |
|---|---|---|
| Footer shows "Degraded — JSON mode"; `/api/health` has `db_mode: "json"` with reason `unreachable` | TiDB was unreachable at boot: wrong credentials, quota reached, or an outage | Check the TiDB console (status, quota) and the Render variables. Fix the cause, then restart the service; the app goes back to MySQL mode only at a restart. Hazards and SOS alerts created in JSON mode exist only on that instance and are lost at the restart (`02` §5.3). Before restarting, note the open alerts in the rescue queue and the active hazards. After the restart, set the hazards again and follow up the noted alerts |
| `db.connected: false` while `db_mode` is `mysql`; clients show "Live updates delayed" | The database became unreachable after boot | Clients keep routing and evacuating on the last good state (`stale: true`). Publishing hazards fails with `503 DB_UNAVAILABLE`, so announce hazards by phone and public address until it recovers. New SOS alerts wait in the outbox and still appear in the rescue queue (`04` §5.5) |
| `outbox_pending` stays above 0 | Alert inserts keep failing | As above. Do not restart while alerts are pending: shutdown waits only 5 s to flush them (`02` §13). If a restart cannot be avoided, read the pending alerts from their `warn` log lines (reference, node, floor) |
| The first request takes about a minute | A free instance had spun down (X12) | Expected on the free plan. If it is not acceptable, revisit the instance-type decision (§3.2 step 5) |
| Many users get `429` | `TRUST_PROXY` is wrong, so everyone appears to share one address (S14), or a real flood | Run S14 and read the logs; correct `TRUST_PROXY` |
| Admin endpoints answer `503 ADMIN_DISABLED` | `ADMIN_API_KEY` unset or shorter than 24 characters | §2.3 |
| A plaque opens the wrong site, or the navigator reports an unknown location code | Printed from the wrong origin, printed for a code that no longer exists, or a sticker pasted over the plaque | Remove any sticker (§6.5); reprint from the production origin (§6.2) |
| Boot log reports a `graph_version` mismatch with `DB_AUTO_SEED=false` | The database holds a different topology | Set `DB_AUTO_SEED=true` and restart, or apply `seed.sql` (§3.5) |

### 3.9 Backups and data retention

- **Topology, knowledge base and configuration** live in Git. A deploy can always rebuild the database copy (`03` §4).
- **Platform data (v3)** — staff seating, room overrides, timetable, announcements, safety assets, KB edits, Studio graphs and underlays — exists only in the database. Export the tables with the same command as below (`SELECT * FROM staff_assignments`, … one file per table) after each bulk change; the admin console's CSV exports (staff, timetable) and the Studio's `campus-graph.json` export are the human-readable copies.
- **Rescue alerts and hazard events** exist only in the database. A free instance keeps its daily backup for one day (X9), which is too short to review a drill or an incident. Therefore:
  1. After every drill or incident, export both tables and file the export with the safety office's records:

     ```bash
     mysql -u '<prefix>.bw_app' -h <host> -P 4000 -D biet_wayfinding --ssl-mode=VERIFY_IDENTITY \
       --ssl-ca=/etc/ssl/certs/ca-certificates.crt -p --batch \
       -e "SELECT * FROM rescue_alerts ORDER BY created_at" > rescue_alerts_2026-12-12.tsv
     ```

     Do the same for `hazard_events`. An export can contain people's messages and locations: store it like any other personal record, and never commit it.
  2. For production, consider a monthly spending limit above 0 on `bw-prod`. It raises backup retention to 1–30 days (default 14) and keeps the instance accepting connections beyond the free quota. Billing applies only to usage beyond the free quota (X7, X9).
- **Retention.** Phase 1 deletes nothing automatically. The campus administration decides how long resolved alerts and cleared hazard events are kept. Once that is decided, an operator applies it periodically:

  ```sql
  DELETE FROM rescue_alerts
   WHERE status IN ('RESOLVED', 'CANCELLED') AND updated_at < NOW() - INTERVAL <retention_days> DAY;
  DELETE FROM hazard_events
   WHERE cleared_at IS NOT NULL AND cleared_at < NOW() - INTERVAL <retention_days> DAY;
  ```

- **JSON mode** keeps its state in `data/runtime-state.json` on the instance's ephemeral disk. It has no backup and is not a production mode.

---

## 4. Custom domain and URL migration (Gate A9)

The migration path `localhost → biet-wayfinding.onrender.com → wayfinding.bietdvg.edu` changes only DNS and environment variables (`02` §9).

### 4.1 Steps

| Step | Who | Action | Evidence |
|---|---|---|---|
| 1 | BIET IT administrator | Confirms that `wayfinding.bietdvg.edu` may be used (Gate A9) | Written confirmation |
| 2 | Project lead | In the Render dashboard, add `wayfinding.bietdvg.edu` as a custom domain of the production service and note the target host name Render shows | Screenshot |
| 3 | IT administrator | In the `bietdvg.edu` DNS zone, add `wayfinding  CNAME  <production onrender.com host>.` If the zone publishes CAA records, they must allow the certificate authority Render uses (X13) | The DNS record |
| 4 | Project lead | Wait until Render shows the domain as verified and its certificate as issued. Then `curl -sI https://wayfinding.bietdvg.edu/api/health` answers `200`, and `openssl s_client -connect wayfinding.bietdvg.edu:443 -servername wayfinding.bietdvg.edu </dev/null \| openssl x509 -noout -subject -issuer -dates` shows a current certificate for that name | Command output |
| 5 | Project lead | Set `CANONICAL_HOST=wayfinding.bietdvg.edu` and `PUBLIC_BASE_URL=https://wayfinding.bietdvg.edu` on production, then deploy | — |
| 6 | Project lead | Run `npm run smoke -- https://wayfinding.bietdvg.edu --expect-db mysql --dataset data/campus-graph.json`, then `npm run smoke -- https://<production onrender.com host> --canonical-host wayfinding.bietdvg.edu` | Smoke output |
| 7 | Project lead | Record Gate A9 as closed in `07` §9 with the evidence above | Gates register |
| 8 | Project lead | Only now print the full plaque set (§6) | — |

### 4.2 What changes and what does not

| Item | Effect |
|---|---|
| API calls from pages and installed apps | Origin-relative and never redirected (`02` §9). Apps installed from the `onrender.com` host keep working |
| HTML pages on the `onrender.com` host | `301` to the same path on `wayfinding.bietdvg.edu` |
| Service-worker caches and `localStorage` (language, queued SOS) | Kept per origin. The new domain starts with an empty cache. An SOS queued on the old origin is still sent to the old origin's API, which is the same server |
| Plaques | Encode the canonical host. Its shorter URLs also give larger QR modules: 45 rather than 49 modules across for the longest code (X16, §6.2) |
| HSTS | helmet's default `max-age=31536000; includeSubDomains` (X4) covers `wayfinding.bietdvg.edu` and names under it, never `bietdvg.edu` itself |
| Staging | Keeps its `onrender.com` host and never sets `CANONICAL_HOST` |

### 4.3 If Gate A9 is refused

Production stays on its `onrender.com` host, and the plaques encode that host. The Render service must then never be renamed, deleted or recreated, because every printed plaque depends on its host name. Record this in the operations hand-over. Going live this way needs the HoD's written waiver (RC-6).

---

## 5. Progressive web app

### 5.1 `public/manifest.json`

```json
{
  "id": "/navigator.html",
  "name": "BIET CSE Smart Indoor Wayfinding",
  "short_name": "Wayfinding",
  "description": "Indoor navigation and safe emergency routes for the CSE floor of the BIET Davangere Administrative Block.",
  "lang": "en",
  "dir": "ltr",
  "start_url": "/navigator.html?source=pwa",
  "scope": "/",
  "display": "standalone",
  "background_color": "#F8FAFC",
  "theme_color": "#F8FAFC",
  "categories": ["education", "navigation", "utilities"],
  "icons": [
    { "src": "/icons/icon-192.png", "sizes": "192x192", "type": "image/png", "purpose": "any" },
    { "src": "/icons/icon-512.png", "sizes": "512x512", "type": "image/png", "purpose": "any" },
    { "src": "/icons/icon-maskable-512.png", "sizes": "512x512", "type": "image/png", "purpose": "maskable" },
    { "src": "/icons/icon.svg", "sizes": "any", "type": "image/svg+xml", "purpose": "any" }
  ]
}
```

- `id` fixes the installed app's identity, so a later change to `start_url` never creates a second installed app.
- `start_url` and `scope` follow `02` §9. `?source=pwa` distinguishes home-screen launches from other visits. The navigator ignores parameters it does not know (`04` §8.2), and without `qr` it never shows a QR-verified start.
- `theme_color` and `background_color` are the page background of `05` (no dark variant, `05` §2). In emergency mode the page switches its own `theme-color` meta tag to `#DC2626` (`05` §12); the manifest value stays.
- No `orientation` lock: the navigator works in portrait and landscape (`05` §8.6).
- Served as a static file with the headers of `02` §11. TC-O-04 and smoke check S9 verify it.

### 5.2 Page head and registration

Every page (`index.html`, `navigator.html`, `qr-plaques.html`) has in its `<head>`:

```html
<link rel="manifest" href="/manifest.json">
<meta name="theme-color" content="#F8FAFC">
<link rel="icon" href="/icons/icon.svg" type="image/svg+xml">
<link rel="apple-touch-icon" href="/icons/icon-maskable-512.png">
```

The Apple touch icon points to the maskable PNG because that image is square, opaque and full-bleed, and iOS applies its own rounded mask.

`common.js` registers the service worker after the `load` event:

```js
if ('serviceWorker' in navigator && window.isSecureContext) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js', { scope: '/', updateViaCache: 'none' })
      .catch((err) => console.warn('Service worker registration failed', err));
  });
}
```

`isSecureContext` is true on `https:` and on `http://localhost`, so the worker also runs during local development. While editing files locally, tick "Bypass for network" (Chrome DevTools → Application → Service workers) so that changes show without a version bump.

### 5.3 Versioning and updates

- **One version number.** `APP_VERSION` is the `version` of `package.json`. `public/sw.js` declares it on one line, `const APP_VERSION = '3.0.0';`. A unit test fails when the two differ (TC-D-03), and smoke check S10 compares the deployed worker with `/api/health`.
- **Shell list.** `sw.js` holds the app-shell list of `02` §4.4, with the manifest added, as one array: `/`, the five HTML pages, `/manifest.json`, every first-party CSS and JS file, `/lib/router.js`, the two fonts, the four icons and the hero poster. A unit test checks that every entry exists in `public/` (or is `/` or `/lib/router.js`), because one missing file would make installation fail.
- **Install.** Open the cache `bw-shell-v<APP_VERSION>` and add every shell entry as `new Request(url, { cache: 'reload' })`. `reload` bypasses the browser's HTTP cache: static files carry `max-age=86400`, and a copy from the previous version must never enter the new version's cache. Adding is all-or-nothing; if any request fails, the new worker is discarded and the old one keeps working. When every entry is stored, call `self.skipWaiting()`.
- **Activate.** Delete every cache whose name starts with `bw-shell-v` and is not the current one. Keep `bw-data` (graph, status and knowledge; each is revalidated by its own strategy). Then call `self.clients.claim()`.
- **Open pages are never reloaded by an update.** A page keeps the code it loaded, so nothing changes under a person who is following a route or evacuating. The next navigation or reload loads the new version as a whole: HTML from the network and every other file from the new cache. Because the new worker takes control at once, a reload never combines new HTML with scripts from the old cache.
- **Every release that changes a file under `public/` or `services/router.js` bumps the version** (§3.5). Static files are served cache-first, so without a bump browsers would keep the old copies. A changed router also shows up as a version mismatch between the server and the device (`02` §6), which the update removes.

### 5.4 Icons

`public/icons/icon.svg`, used for `purpose: "any"` and as the page icon: a cobalt rounded square with a white route glyph that starts at a "you are here" ring and ends at a destination dot. White on `#1D4ED8` has a contrast ratio of 6.70:1.

```svg
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512">
  <rect width="512" height="512" rx="112" fill="#1D4ED8"/>
  <g fill="none" stroke="#FFFFFF" stroke-linecap="round" stroke-linejoin="round">
    <path d="M168 355V235H360V139" stroke-width="36"/>
    <circle cx="168" cy="355" r="44" fill="#1D4ED8" stroke-width="28"/>
  </g>
  <circle cx="360" cy="139" r="40" fill="#FFFFFF"/>
</svg>
```

The maskable variant is full-bleed, with no corner radius, and the glyph scaled to 80 % about the centre. It is used only to render `icon-maskable-512.png` and is not stored as a file:

```svg
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512">
  <rect width="512" height="512" fill="#1D4ED8"/>
  <g transform="translate(256 256) scale(0.8) translate(-256 -256)">
    <g fill="none" stroke="#FFFFFF" stroke-linecap="round" stroke-linejoin="round">
      <path d="M168 355V235H360V139" stroke-width="36"/>
      <circle cx="168" cy="355" r="44" fill="#1D4ED8" stroke-width="28"/>
    </g>
    <circle cx="360" cy="139" r="40" fill="#FFFFFF"/>
  </g>
</svg>
```

- The glyph's farthest point lies 157 px from the centre, inside the maskable safe zone (a central circle of 80 % of the icon's width, radius 204.8 px), so no launcher mask cuts it.
- `icon-192.png` and `icon-512.png` are `icon.svg` rendered at 192 × 192 and 512 × 512 px. `icon-maskable-512.png` is the maskable variant at 512 × 512 px, fully opaque. Render them with any SVG renderer at exactly these sizes (for example a headless Chromium screenshot) and commit them. They change only when the SVG changes.
- These drawings were rendered and checked at 512 px and 32 px when this document was written.

---

## 6. QR plaques: printing, installation and audits

### 6.1 Before the full print run

Print the full set of plaques (5 for dataset 3.0.0, plus the optional Wait Point SOS plaque once Gate A4 is signed) only when all of the following hold. Test prints on staging are always allowed (TC-P-01, TC-P-02).

1. Production runs on its final origin: Gate A9 is closed (§4), or the HoD has waived it and production stays on its `onrender.com` host for good (§4.3).
2. Gates A1 (geometry, §7), A2 (room numbers and names), A4 (refuges), A5 (assembly point) and A7 (Kannada strings) are closed or waived in writing (RC-6). A plaque prints titles, room numbers, Kannada text, the refuge line and a mini plan, so each of these gates changes what is printed.
3. Gate A6 is optional. While `CAMPUS_SECURITY_PHONE` is unset, the emergency strip shows only 112, 101 and 108. Plaques printed earlier do not show a number configured later; reprinting them is optional.
4. The smoke checks pass on the production origin (§3.6), and `/api/health` there shows the `graph_version` that is to be printed.

### 6.2 Printing procedure

1. On a desktop computer, open `https://wayfinding.bietdvg.edu/qr-plaques.html` in current Chrome or Edge. The QR codes encode the origin the page is opened on (FR-P-03), so never print from `localhost`, staging or an old host. Leave the Base URL field at its default.
2. Select all floors and switch on "Include installer index". Keep the building filter on `CSE_BLOCK` (never print the synthetic demo block for installation). The count (built from `/api/graph`) reads "5 plaques selected" for dataset 3.0.0, "6 plaques selected" with "Include Refuge / Wait Point SOS plaque" on.
3. Press **Print plaques**. In the print dialog, under "More settings":

   | Setting | Value |
   |---|---|
   | Destination | Save as PDF |
   | Paper size | A4 |
   | Margins | None |
   | Scale | Default (100 %). Never "Fit to page" or a custom scale |
   | Background graphics | On (`05` §7.4.2) |
   | Headers and footers | Off |

4. Save the file as `plaques-<app_version>-<graph_version>-<YYYY-MM-DD>.pdf` and keep it with the operations records.
5. Check the PDF at 100 % zoom: the installer index, then 26 plaque pages with one plaque per page. On every page the QR symbol, without its quiet zone, is 80 mm wide (90 mm on the two refuge plaques) within ± 0.5 mm. Scan each QR on the screen with a phone: it must open the production URL of the code printed below it.
6. Print one plaque on the target printer from a PDF viewer at actual size (100 %, no "fit" or "shrink" option). Measure the QR with a ruler: 80 mm ± 1 mm. Then print the rest the same way.

Printers cannot print to the paper's edge, so the header band may show a thin white edge. That is expected: all content sits inside the 12 mm safe margin (`05` §7.4.2).

**QR geometry** (X16). The longest anchor URLs (for example `G_EXIT_STAIRS_LIB`) give the largest symbol, and its modules are the smallest:

| Plaque host | QR version at level H | Modules across (worst case) | Module size at 80 mm | Module size at 90 mm (refuge) |
|---|---|---|---|---|
| `wayfinding.bietdvg.edu` | 6–8 | 49 | 1.63 mm | 1.84 mm |
| `biet-wayfinding.onrender.com` | 7–8 | 49 | 1.63 mm | 1.84 mm |

### 6.3 Materials and mounting

- Card of at least 250 gsm with a matte finish, or paper in a matte laminating pouch. Never use gloss: reflections from corridor lights stop cameras from reading the code.
- Mount each plaque at the position given in `03` §5.7, with its centre 1.30 m above the finished floor, or 1.20 m beside the lift call buttons for seated users (`03` §5.7, `05` §7.4.4). Never mount plaques on doors: an open door hides them, and the plaque must stand where its node is.
- Fix plaques flat with screws or strong mounting tape, so that they are not easily removed or swapped, and not behind glass.
- Check the light at each position at the time of day the corridor is darkest. A lamp directly behind the viewer's head can cause glare; move the plaque along the wall if it does, and record the move in the walk log.
- The mini plan is drawn plan-north-up (`05` §7.4.2). The walk (§6.4) records whether it reads correctly from where the plaque hangs.

### 6.4 Installation walk (RC-5, TC-P-03, UX-G6)

Two people walk the building with the printed installer index, one Android phone and one iPhone. Each phone uses its built-in camera app.

Log header: date; names of the walkers; production origin; `app_version`; `graph_version`; PDF file name; phones used (model, OS version).

For every plaque:

| # | Code | At the `03` §5.7 position (Y/N) | Centre height (cm) | Light and glare OK (Y/N) | Android: opens the navigator with "QR verified" at this node and floor (Y/N) | iPhone: same (Y/N) | Mini plan reads correctly from here (Y/N) | Emergency strip agrees with posted exit signs (Y/N) | Notes |
|---|---|---|---|---|---|---|---|---|---|

Distance test (TC-P-03, UX-G6) on the mounted `G_EXIT_STAIRS_LIB` plaque, which has the smallest modules:

| Phone class (`07` §3) | 0.5 m | 1.0 m | 1.5 m |
|---|---|---|---|
| Android low-end | opens (Y/N), seconds to open | | |
| Android mid-range | | | |
| iPhone | | | |

**Pass rule (RC-5).** Every plaque opens the correct verified start on both phones. The distance test is recorded in full; a failure at 1.5 m is noted but does not fail RC-5 on its own.

**If a scan fails:**

1. Wipe the camera lens, check for glare and try again, also with the phone's other scanning app (for example Google Lens on Android).
2. If the code still fails at 0.5 m, measure the printed QR. A size outside 80 mm ± 1 mm is a printing fault: reprint at actual size.
3. If codes fail repeatedly at 1.0 m on one phone class, change the error-correction level from H to Q, spec first: `05` §7.4.2 and `04` §8.4, then the code. At level Q every custom-domain plaque URL fits QR version 5, 37 modules across (X16), so modules grow from 1.78 mm to 2.16 mm (+21 %). Then run TC-P-01…TC-P-03 again and reprint all plaques.

The completed log is the RC-5 and UX-G6 evidence (`07` §9–10).

### 6.5 Reprints and audits

- **Reprint a plaque** when what it prints changes: its title or Kannada title, room number, floor, emergency strip (target exit, connector, rounded distance), refuge line or mini plan; and when it is damaged or missing. The emergency strip and the mini plan are computed from the dataset at print time, so a topology release can change plaques that were not edited directly. To find them, save a PDF of all plaques before and after the release and compare the pages. Reprint the pages that differ.
- **Never rename a code that is printed on a plaque** (`02` §8). When a location is removed, take its plaque down; a scan of that code shows "That location code isn't recognised" (`04` §8.2).
- **Audit every semester**, together with the key rotation (§2.3): walk all plaques and check that each is present, legible and firmly fixed. Scan each one and confirm that it opens the production origin. A sticker with a different QR code pasted over a plaque would send people to another site: the in-app scanner rejects such codes (`04` §8.3), but a phone's camera app does not. Remove any such sticker and reprint.

---

## 7. Site survey and calibration (Gate A1)

Dataset 2.0.0 takes 2F from `Adm-2Flr.pdf` and keeps G and 1F as placeholders (`03` §5). The survey confirms the 2F drawing on site and adds the measured G and 1F layouts. Distances, routes and plaques then describe the real building.

### 7.1 What to measure

Use a laser distance meter and a measuring tape. Measure from one fixed reference point on each floor, the north-west corner of the lift shaft (it stacks on every floor), along the sheet's horizontal (plan x) and vertical (plan y). Plan units are 0.1 m (`m_per_unit` 0.1, `03` §1.1): `x = 420.6 + east_m / 0.1`, `y = 386.1 + south_m / 0.1`, where east and south mean sheet-right and sheet-down.

| Item | Method | Tolerance |
|---|---|---|
| Outer walls of each floor | Laser meter along each facade | ± 0.10 m |
| Corridor walls and centreline; every junction | Laser meter from the reference corner | ± 0.15 m |
| Door openings (centre) of every mapped room, exit and core | Along the corridor from the reference corner | ± 0.15 m |
| Stair and lift cores: position and size; landings | Laser meter | ± 0.15 m |
| Stairs: flights per storey, risers per flight, riser height | Count; tape | Exact count; ± 5 mm |
| Storey height | Riser height × risers, or laser meter in the stair well | ± 0.05 m |
| Ramps and entrance steps: run and rise | Laser meter and spirit level | ± 0.02 m rise. A ramp must stay ≤ 1:12 (V05) |
| Room numbers and functions | Door signs, confirmed by the HoD (Gate A2) | Exact |
| Exits: doors that open from inside without a key, opening direction, signage | Walk with the safety officer | — |
| Designated Wait Point (Corr-Ad1, by the Central Staircase): clear space beside the walkway, smoke separation, a sightline for rescuers | The safety officer's inspection (Gate A4) | — |
| Lift: floors served, door width, in service or not | Observation | — |
| CCTV zones: which corridor stretches each camera covers | Observation with the camera plan | — |
| Plaque positions | Mark each wall position; photograph the wall without people | ± 0.25 m |
| Orientation | The bearing of true north relative to the plan's up direction, from a map's satellite view of the block or a compass app set to true north | ± 5° |

Keep the drawing's sheet orientation (plan up = sheet up), as dataset 2.0.0 does. Record the orientation as `north_deg`: the clockwise angle from the plan's up direction to true north, which is how the north arrow uses it (`05` §8.4).

### 7.2 Survey sheet

One sheet per floor, filled in on site and kept as the Gate A1 evidence (`07` §9):

```text
Survey sheet - Administrative Block - Floor: ____   Date: ________   Surveyors: ______________________
Reference point: north-west corner of the lift shaft (x = 420.6 u, y = 386.1 u)   Instrument: ______________

Item / code         East of ref (m)   South of ref (m)   Notes (door width, risers, rise ...)
------------------  ----------------  -----------------  -----------------------------------
Outline NE corner
Outline SE corner
Corridor N wall
Corridor S wall
<node code>
...
North bearing: ____ deg clockwise from plan-up    Storey height: ____ m
Photos taken (numbers): ____________   Checked by (safety officer, for exits and refuges): ________
```

### 7.3 Calibration order (spec first)

1. Transfer the measurements to the specification, all in `03`: §1.1 (outline, corridor, room depths, storey height, `north_deg`), §5.3 (node coordinates), §5.5 (edge distances, recomputed from the polylines by the rules of §1.3), §5.7 (plaque positions) and §6 (plan geometry).
2. Keep the stair and lift constants (18.0 m and 30.0 m per storey, `03` §1.3) unless the team times them on site. If it does, it uses the median of at least ten timed trips; the new constants then change `03` §1.3, the dataset's `constants` and rule V06 together.
3. Recompute the expected values from the calibrated dataset with a calculation that is independent of the product code, as the v1.0 values were (`04` §7.7 lists prototype outputs). Update the worked examples of `04` (§6.9 and §7.7) and the expected results in `07`, for example TC-A-01's 84.9 m and TC-O-02's 54 m. The specification fixes the expected values before the product code is run against them (`07` §8).
4. Update `data/campus-graph.json`: the measured geometry, `"reference_model": false`, `"dataset_version": "2.0.0"` and new `notes`. Run `npm run build:seed`, `npm run verify:graph` and `npm test`.
5. Release (§3.5). The database is reseeded automatically. The footer line about pending verification disappears, because `reference_model` is now `false` (`05` §7.1.3).
6. Reprint every plaque (§6): every mini plan and most emergency strips change.
7. Close Gate A1 in `07` §9 with the survey sheets and the calibrated dataset.

### 7.4 Zone capacity

`capacity_persons` of each CCTV zone (40 / 15 / 30 / 30 in v1.0, `03` §5.9) sets when a zone counts as crowded. Calibrate it in one of two ways and record which was used:

- **Observation.** On at least three normal teaching days, watch each zone at class changeover. Count the people in the zone at the moment walking visibly slows, when people can no longer pass each other freely. Use the median of those counts.
- **Area.** Multiply the zone's walkable floor area by a density that the safety officer chooses. This document prescribes no density value.

A capacity change is a data change (§3.5). It also changes `graph_version`, because feeds are part of it (`02` §11).

---

## 8. Hero background video (Gate A8)

### 8.1 Choosing footage

The landing page works without a video: it shows the poster (`05` §7.2). A video is added only when Gate A8 can be closed for it.

Accepted sources:

- **Own footage** filmed on campus by the project team, with the college administration's written permission to show it on the site.
- **Public-domain footage** whose source page states CC0 or public domain, for example on Wikimedia Commons. Read the licence on the file's own page.

Not accepted: licences that require a credit (CC BY, CC BY-SA), because the footer shows no credit line (`05` §7.1.3); non-commercial (NC) or no-derivatives (ND) licences; and footage of other institutions. Any other "free" licence is accepted only after the project lead has read it and recorded why it allows use without credit, editing and hosting the file on this site.

The content follows the brief in `05` §7.2: slow, steady architectural motion, no identifiable faces in close-up, no text or logos, no sound.

**Licence record** (the Gate A8 evidence, `07` §9): file names; source URL, or "own footage" with the filming date and who filmed; author; licence name and URL, or the permission reference; date obtained; SHA-256 of each committed file; reviewer and date.

### 8.2 Encoding

The commands below produce a 12-second seamless loop at 1280 × 720 and 30 fps, with no audio track and no metadata. Phone videos store the filming location in their metadata, and `-map_metadata -1` removes it. Set `-ss` to where the chosen 13 seconds of footage start. The loop is made by cross-fading the last second into the first, so the final frame leads straight back into the opening frame (X18). For 25 fps footage, use `fps=25`.

```bash
F='[0:v]scale=1280:720:force_original_aspect_ratio=increase,crop=1280:720,fps=30,format=yuv420p,split[a][b];[a]trim=1:13,setpts=PTS-STARTPTS[main];[b]trim=0:1,setpts=PTS-STARTPTS[head];[main][head]xfade=transition=fade:duration=1:offset=11,format=yuv420p[v]'

ffmpeg -ss 00:00:03 -t 13 -i source.mov -filter_complex "$F" -map "[v]" -an -map_metadata -1 \
  -c:v libx264 -preset slow -crf 28 -profile:v high -movflags +faststart public/media/hero.mp4

ffmpeg -ss 00:00:03 -t 13 -i source.mov -filter_complex "$F" -map "[v]" -an -map_metadata -1 \
  -c:v libvpx-vp9 -crf 36 -b:v 0 -row-mt 1 -deadline good -cpu-used 2 public/media/hero.webm

ffprobe -v error -show_entries format=duration,size:stream=codec_name,width,height,avg_frame_rate \
  -of compact public/media/hero.mp4
```

- **Size budgets** (`05` §7.2): `hero.mp4` ≤ 3.5 MB, `hero.webm` ≤ 2.5 MB. If a file is larger, raise its `-crf` by 2 and encode again. Never go above 1280 × 720 or 15 s.
- `ffprobe` must report 1280 × 720, 30 fps (or 25), a duration of 12.0 s, and only a video stream.
- Watch the result looping in a browser before committing it, and check the scrim and text contrast over its brightest frames (`05` §7.2).

### 8.3 Hosting

- **In the repository (default).** Commit `public/media/hero.webm` and `public/media/hero.mp4`. `/api/config` lists the files that exist, WebM first (`04` §4.2). They are served with the static headers of `02` §11. The service worker does not pre-cache them (`02` §4.4). Each committed version adds its size to the Git history, so replace the video rarely.
- **External (`HERO_VIDEO_URL`).** An `https:` URL ending in `.mp4` or `.webm` on a host the college controls. It is listed after any local files, and the CSP allows it (`media-src https:`, `02` §10.2).
- After any change, run TC-UX-02: the video plays muted and looping, the pause control works, and the poster shows when the video is skipped.

---

## 9. Scaling

### 9.1 Adding a building

A building is data only (`02` §8, FR-D-01, G6):

1. Survey the building by the method of §7 and choose a building tag, for example `ME` for `MECH_BLOCK`.
2. Spec first: add the building's manifests (floors, nodes, edges, QR anchors, feeds, presets) to `03` and its expected values to `07`.
3. Add the building to `buildings[]` in `data/campus-graph.json`. Every node, edge and feed code carries the tag (`ME_G_ENTRANCE`, `ME_E07`, `ME-CAM-01`; `03` §1.2).
4. Run `npm run build:seed`, `npm run verify:graph` and `npm test`.
5. Release (§3.5). On boot, the new building is seeded. Existing buildings keep their `graph_version` and are not touched.

What Phase 1 already supports for a second building, proven by TC-D-05: `/api/buildings` lists it; `/api/graph?building_id=` serves it; routing and evacuation work inside it; its plaque URLs resolve the building from the code (`04` §8.1); voice vocabulary is built from its node names at runtime; its feeds and hazard presets come with its graph.

What needs Phase 2 work before a second building is offered to the public, each change spec first:

- a building switcher in the navigator and search across buildings (Phase 1 opens one building per page, chosen by the QR code or `?building=`, `04` §8.1);
- floor choices on the plaque page taken from the building's graph instead of the fixed G, 1F and 2F (`05` §7.4.1);
- the landing page's floor stack and status footer for more than one building (`05` §7.1);
- the building's QR plaques printed by the procedure of §6.

### 9.2 Outdoor campus routing (Phase 2)

Outdoor routing between blocks is a Phase 2 non-goal of `01` §2.2. The intended design, to be specified in `02`, `03`, `04`, `05` and `07` before any code:

- A pseudo-building `CAMPUS` with one floor `SITE` holds the outdoor nodes: gates, path junctions, and the outside of each building entrance.
- `OUTDOOR` edges connect campus nodes to each other and to building `ENTRANCE` and `EXIT` nodes. Rule V02 already lets an `OUTDOOR` edge join two buildings (`03` §7). New rules from V21 onwards cover outdoor edges, for example that they may end only at campus nodes or at a building's entrances and exits.
- A campus scope for the graph and route endpoints, for example `GET /api/graph?scope=campus`. In that scope `409 BUILDING_MISMATCH` (`04` §2.4) no longer applies between buildings.
- Evacuation never uses `OUTDOOR` edges to enter another building. It ends at the building's exits and then names the assembly point, as today (`04` §4.8, §6.11).
- A site-map view in the navigator, and plaques at the campus gates.

### 9.3 Capacity and more than one instance

**Load model.** Each open navigator polls `/api/status` every 10 s, or every 2 s in emergency mode, and stops while its tab is hidden (`04` §10). N open navigators therefore send N / 10 requests per second normally and N / 2 in an emergency. Example: during a drill with 300 people following the app, `/api/status` receives about 150 requests per second. It is answered from memory with a 2 s cache (`02` §5.3), so the database sees no more traffic than at any other time (§3.4).

**Load test.** Before public launch, and after any change to polling or caching, run on staging from one computer (X17):

```bash
npx autocannon@9 -c 50 -R 150 -d 60 "https://biet-wayfinding-staging.onrender.com/api/status?building_id=CSE_BLOCK"
```

It passes when every response is `2xx` and the 97.5 % latency is at most 300 ms. All requests come from one address, which is allowed because status reads are never rate-limited (`04` §2.3). If the test fails on the production instance type, choose a larger instance type and test again. Route requests cannot be load-tested from one address beyond the per-IP limit of 600 per minute; that limit is the intended protection.

**Rate limits behind shared addresses.** The limits of `04` §2.3 count per client address, which is only correct while `TRUST_PROXY` matches the proxies in front of the app (§3.3 step 5). Recheck it with S14 after any change of plan, region or custom domain.

**More than one instance.** If the instance type allows more than one instance (X12) and one is not enough:

- Set `DB_MODE=mysql` (strict). An instance that fell back to JSON mode would keep hazards and alerts that the others never see, and a missed hazard is an S1 defect (`07` §8). In strict mode such an instance exits at boot instead, and Render keeps the healthy ones serving.
- Rate-limit counters, the 2 s live-state cache and the alert outbox are per instance (`04` §2.3, `02` §5.3). The effective per-IP limits therefore multiply by the number of instances, which is acceptable. A hazard published on one instance reaches clients of another within 2 s plus one poll interval: at most 12 s normally and 4 s in emergency mode.
- SOS replays stay idempotent across instances through the unique `client_ref` key (`03` §3, `04` §4.12).
- Each instance opens at most 5 database connections (§3.4); the free TiDB limit of 400 (X8) is far away.
- No sticky sessions are needed: every request carries all it needs.

### 9.4 When to replace polling with server-sent events

Polling is a deliberate choice (`02` ADR-03). Move to server-sent events (SSE) only when one of these holds:

- At peak, polling keeps the largest affordable instance above about 50 % CPU.
- Hazards must reach clients in under 2 s.
- More than about 1,000 navigators are open at the same time.

Outline, to be specified in `02`, `04` and `07` before any code: `GET /api/status/stream?building_id=` with `Content-Type: text/event-stream` sends the status body of `04` §4.9 at each `state_version` change and a comment line every 25 s, so that proxies keep the connection open. Clients fall back to polling whenever the stream fails. The service worker never intercepts the stream. With more than one instance, each instance learns about changes by reading `state_version` from the database every 1–2 s. Whether Render keeps long-lived responses open, and for how long, is confirmed at deploy time.

### 9.5 Running costs

This document states no prices; providers change them. What each part depends on:

| Part | Free allowance | What adds cost |
|---|---|---|
| Render web services | Free plan for staging and, if chosen, production (X12) | A paid instance type (§3.2), more instances (§9.3) |
| TiDB Cloud Starter | Free quota for each of the first five instances (X7) | Usage beyond the quota, possible only with a spending limit above 0 (§3.9) |
| Domain | Uses the college's existing `bietdvg.edu` zone (§4) | Nothing for this project |
| GitHub Actions | The included minutes of the repository's GitHub plan (confirm for that plan) | Minutes beyond the allowance |
| Plaques | — | Card or lamination for 27 A4 pages per full set, and reprints (§6.5) |

Check current prices on the providers' pricing pages whenever a paid option is chosen, and record the decision in the operations log.

---

## 10. Requirements coverage

| Requirement | Covered by |
|---|---|
| SRS-07 `render.yaml`, `.env.example`, `manifest.json` | §2.1, §2.4, §5.1 |
| SRS-16 Printable A4 QR plaques | §6 (with `05` §7.4) |
| SRS-17 Free deployment (Render + TiDB) | §1–§3, §9.5 |
| G5 Zero cost, survives database outages | §2.1, §3.2 step 5, §3.4, §3.8 |
| FR-O-01 Manifest | §5.1, §5.2, §5.4 |
| FR-O-02 Service worker | §5.3 (strategies in `02` §4.4) |
| FR-P-03 Plaques from the production origin | §4.1 step 8, §6.1, §6.2 |
| RC-2 Tests and verifiers pass | §1.5, §2.1 (build gate) |
| RC-4 Render + TiDB, MySQL mode, fallback verified | §3.1–§3.3 (TC-D-01, TC-D-02) |
| RC-5 Plaques printed and scanned on Android and iOS | §6.2–§6.4 |
| Gate A1 Floor geometry | §7 |
| Gate A6 Campus security phone | §2.2 (`CAMPUS_SECURITY_PHONE`), §6.1 |
| Gate A8 Hero video licence | §8 |
| Gate A9 Domain and CNAME | §4 |
| UX-G6 Printed plaque scan test | §6.4 |
| `01` §10 Success metrics | §3.7 |
