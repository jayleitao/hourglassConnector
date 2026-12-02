# Hourglass Connect

A remote MCP connector that lets Claude use **your own Hourglass account**
([app.hourglass-app.com](https://app.hourglass-app.com)): read schedules and territories, and update
addresses in the territories checked out to you. Hosted at **https://hourglass.jasonleitao.com**, built
like Social Connect (one Cloudflare Worker, D1, OAuth for Claude).

Hourglass has no public API. This uses the same private JSON API its web app uses
(`/api/v0.2/...`) with your own session, so Hourglass itself decides what you can see and change.
That API can change without notice; when a tool breaks, `src/hourglass.ts` and `src/tools.ts` are where to fix it.

## How you sign in once

1. Open https://hourglass.jasonleitao.com and sign in with Google (that only tells this site who you are).
2. Click **Sign in to Hourglass**. A Chrome window opens on your Mac (the Social Connect runner, reached
   through the Cloudflare Tunnel at runner.jasonleitao.com) and the page shows it to you. Sign in the way
   you always do: Apple, Google, passkey or password. It closes by itself when Hourglass shows you're in.
3. The site keeps a copy of the Hourglass session cookies, encrypted (AES-GCM, `TOKEN_KEY`).
   Cookies Hourglass refreshes are saved back, and a daily cron touches the session so it keeps sliding.
   If Hourglass ends the session anyway, the connector first asks the runner's saved browser for a fresh one
   (Apple and Google usually sign you back in silently); only if that fails does it ask you to sign in again.
   The Mac only matters for signing in: day to day, Claude's calls go from the Worker straight to Hourglass,
   so the tools work while the Mac is asleep.
4. In Claude: **Settings → Connectors → Add custom connector** → `https://hourglass.jasonleitao.com/mcp`.

## Tools

| Tool | What it does |
| --- | --- |
| `hourglass_whoami` | You, your congregation, your permissions and your checked-out territories |
| `hourglass_my_assignments` | Your own assignments (midweek parts, weekend roles, AV/attendant, cleaning) between two dates |
| `hourglass_get_schedule` | A congregation schedule: `midweek`, `weekend`, `av_attendant`, `cleaning`, `field_service`, `events`, `custom` |
| `hourglass_list_territories` | Territories with who has them and since when; filter `mine`, `assigned`, `available`, `all` |
| `hourglass_get_territory` | One territory: assignment history and every address with status, last worked and notes |
| `hourglass_update_address` | Status (not home, return visit, not interested, worked), notes, last worked date, do-not-call. **Only** in territories checked out to you, and only with `confirm: true` after a preview |

Person ids in schedule data come back with a `*_name` beside them. Birth dates, phone numbers and other
personal details Hourglass sends about other publishers are never passed to Claude.

## Limits

- Congregations that turn on Hourglass's end-to-end encryption store names and addresses encrypted
  with a passphrase; this connector doesn't decrypt them (yours doesn't use it).
- Writes are limited to address updates in your own territories, even if your Hourglass role allows more.
- Using a private API with your own session isn't something Hourglass documents or supports.

## Deploy

Needs the `jasonleitao.com` zone in the same Cloudflare account, and the Social Connect runner on your Mac
with the `/v1/site` endpoint (jayleitao/emailAndSocialConnector PR #18, then `scripts/mac-runner/install.sh`).
No Fly or other server: the Worker is on Cloudflare, the browser is on the Mac.

```bash
npm install
npx wrangler d1 create hourglass                 # paste database_id into wrangler.jsonc
npx wrangler kv namespace create OAUTH_KV        # paste id into wrangler.jsonc
npm run migrate:remote
openssl rand -base64 32 | npx wrangler secret put SESSION_SECRET
openssl rand -base64 32 | npx wrangler secret put TOKEN_KEY
npx wrangler secret put GOOGLE_CLIENT_ID         # can reuse Social Connect's client: add
npx wrangler secret put GOOGLE_CLIENT_SECRET     #   https://hourglass.jasonleitao.com/login/callback as a redirect URI
npx wrangler secret put ALLOWED_EMAILS           # your own address
scripts/connect-runner.sh                        # RUNNER_URL/RUNNER_SECRET from the Mac runner, then deploys
```

Local: `cp .dev.vars.example .dev.vars`, fill it in, `npm run migrate:local`, `npm run dev`.

## Develop

```bash
npm test         # tools against a fake Hourglass
npm run typecheck
```
