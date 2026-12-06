# Deploy

The API runs on Fly.io from `api/Dockerfile`, configured by `fly.toml` at the
root. The site runs on Vercel from `web/`.

## Order

Deploy the API first. The site prerenders its data pages against it. If the API
does not answer during the build, those pages show the outage note until a later
refresh succeeds (they are refreshed at most every five minutes), and the demo
reports are rendered on first visit instead of ahead of time.

## API, on Fly.io

From the repository root:

```bash
~/.fly/bin/flyctl deploy --build-arg GIT_SHA=$(git rev-parse --short HEAD)
```

For a new Fly app, run this once before the first deploy:

```bash
~/.fly/bin/flyctl launch --no-deploy --copy-config
```

- `fly launch` creates two machines. Scale back to one with
  `~/.fly/bin/flyctl scale count 1`.
- Set `CORS_ALLOW_ORIGINS` in `fly.toml` to the site's address. The browser
  reaches the API through the site's own `/api` path, so this only matters for
  direct calls.
- The machine stops when idle and starts on the next request, which takes about
  twenty to thirty seconds. The site waits for it (`web/src/lib/api/wake.ts`).
- The machine has 1 GB of memory (`fly.toml`).

The live demo runs with `CLIENT_ID_SALT` set as a Fly secret, and its client ids
come from that salt. Unsetting or changing the salt changes every client id and
breaks existing report links, so leave it as it is. A new deployment of the demo
can run without it, in which case the ids come from the built-in demo salt. Staff
sign-in stays off on the public demo because `STAFF_PASSWORD` is unset.

A centre deployment that serves real records sets both, as Fly secrets:

```bash
~/.fly/bin/flyctl secrets set CLIENT_ID_SALT=$(openssl rand -hex 32)
~/.fly/bin/flyctl secrets set STAFF_PASSWORD=$(openssl rand -base64 24)
```

- The API refuses to start with real records and no `CLIENT_ID_SALT`, and with
  a `STAFF_PASSWORD` shorter than 20 characters. Use a random value.
- Wrong staff passwords are capped at 20 a minute from all clients together.
  Past that, sign-in answers 429 to everyone until the minute ends.

## Site, on Vercel

- Root directory `web`, framework preset Next.js.
- Production branch: main.
- Variables `API_URL` (the Fly address) and `NEXT_PUBLIC_SITE_URL` (the site's
  own public address).

Both are read during the build, so a change needs a redeploy. A wrong
`NEXT_PUBLIC_SITE_URL` puts the wrong host in `robots.txt`, the sitemap and the
canonical and language links.

The site's content security policy and other response headers are set in
`web/next.config.ts` (`headers()`); the API sets its own in
`api/security_headers.py`.

## Environment variables

### Site

| Variable | Purpose |
|---|---|
| `API_URL` | Required, at build and run time. Address of the API, used by server rendering and by the `/api` rewrite. Defaults to `http://127.0.0.1:8000` |
| `NEXT_PUBLIC_SITE_URL` | Required. Public address of the site. Defaults to `http://localhost:3000` |
| `NEXT_PHASE` | Set by Next. Tells a build apart from a running server |
| `NEXT_DIST_DIR` | Build output directory. Used by the outage test only; keep unset |
| `CI` | Tests only. Changes how Playwright retries, reports and reuses servers |
| `PLAYWRIGHT_CHROMIUM_PATH` | Tests only. A Chromium to use in place of Playwright's own |

### API

| Variable | Purpose |
|---|---|
| `STAFF_PASSWORD` | Secret. Leave unset on the public demo, which turns the staff routes off. For a centre deployment, a random value of at least 20 characters, set as a Fly secret: it is all that stands between the public and real scans, and startup refuses a shorter one |
| `CLIENT_ID_SALT` | Secret. Salt for the client pseudonyms. Required with real records: startup refuses otherwise. The live demo has it set, and its client ids come from it; unsetting or changing it breaks existing report links. A new demo deployment can leave it unset |
| `CORS_ALLOW_ORIGINS` | Origins allowed to call the API directly, comma-separated. Set in `fly.toml` |
| `RATE_LIMIT_PER_MINUTE` | Requests per client address and minute; 0 switches the limit off. Set in `fly.toml` |
| `PDF_RATE_LIMIT_PER_MINUTE` | The same limit for PDF export. Set in `fly.toml` |
| `TRUST_FLY_CLIENT_IP` | Key the limits on the `Fly-Client-IP` header. Set in `fly.toml`; leave off anywhere but Fly, where a client could write the header itself |
| `GIT_SHA` | Build argument. The commit shown in `/meta` and the footer |
| `FLY_APP_NAME` | Set by Fly. Turns `TRUST_FLY_CLIENT_IP` on when that is unset |
| `MPLBACKEND` | Plotting backend for the PDF. Defaults to `Agg` |
| `ZDRAVOLETIE_POPULATION_CSV` | Path to a private population. Must not be set on Fly |

Optional. Leave unset:

| Variable | Purpose |
|---|---|
| `CORS_ALLOW_ORIGIN_REGEX` | Allowed origins as a pattern |
| `INFERENCE_QUEUE_SIZE` | Requests allowed to wait for the model |
| `INFERENCE_WAIT_SECONDS` | Longest wait before the API answers 503 |
| `STAFF_SESSION_HOURS` | Lifetime of a staff session |
| `STAFF_LOGIN_PER_MINUTE` | Staff sign-in attempts per client address and minute |
| `STAFF_LOGIN_FAILURES_PER_MINUTE` | Wrong staff passwords per minute from all clients together before sign-in closes for the rest of the minute. Defaults to 20 |
| `STAFF_COOKIE_SECURE` | Turn off only for plain-http development on an address other than localhost |
| `ANOVATOR_ENDPOINT` | Where scans are read from. Set by the end-to-end tests only, which use a local stand-in |
