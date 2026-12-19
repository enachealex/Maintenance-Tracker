# maintenance-push (Cloudflare Worker)

Sends Web Push reminders to subscribed devices for [Maintenance Tracker](../).

## Design

The Worker stores a push subscription and a list of wake times and intervals.
Each wake has a Unix timestamp in milliseconds (`from`) and an interval in
days (`days`). The app keeps the vehicle names, identifiers, mileage, photos
and service details on the device. The push contains only a message type.
The browser's service worker checks its saved snapshot when the push arrives.

- `POST /subscribe` — store a push subscription (idempotent, keyed by endpoint hash).
  When `ALLOWED_ORIGINS` is set in `wrangler.toml`, only requests from those
  origins are accepted (403 otherwise) — set it to your deployed app's origin.
- `POST /unsubscribe` — remove a subscription (same origin rule)
- `GET  /vapidPublicKey` — the public VAPID key
- `POST /test` — send a push to all subscriptions now (requires `X-Admin-Token`)
- Cron (`0 15 * * *`) checks each subscription daily at 15:00 UTC. The first
  eligible tick on or after each start time anchors the interval. Older clients
  without a wake list keep Monday delivery. An empty list schedules no pushes.

## Local checks

Run `npm ci` and `npm test` here with Node 22.18 or newer. Use
`npx wrangler deploy --dry-run` to check packaging without deploying.
The delivery tests use an in-memory store and simulated provider responses.
Deploy the Worker separately from the web app for the new schedule to take effect.

## Deploy

```bash
npm install
npx wrangler kv namespace create SUBSCRIPTIONS   # put the id in wrangler.toml
npx wrangler deploy
# secrets (never commit these):
npx wrangler secret put VAPID_PRIVATE_KEY        # paste the VAPID private key
npx wrangler secret put ADMIN_TOKEN              # any random string; gates /test
```

Generate a VAPID key pair with `npx web-push generate-vapid-keys --json`. The
public key also goes in the app at `../src/pushConfig.ts`; the private key is a
Worker secret only.

Deployed at: `https://maintenance-push.enachealex1.workers.dev`
