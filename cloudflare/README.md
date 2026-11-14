# PolyHex push Worker

Web Push for the PolyHex site, with Cloudflare doing the sending. The Worker
stores one subscription per device plus a short schedule, and a cron trigger
delivers whatever is due — no open tab required.

## What it does

| Route | Purpose |
| --- | --- |
| `GET /health` | Subscriber count |
| `GET /key` | VAPID public key |
| `POST /subscribe` | `{ subscription, profile, schedule[] }` — upsert |
| `POST /unsubscribe` | `{ endpoint }` |
| `POST /test` | Immediate test notification |

`schedule` holds `{ at, title, body, tag, url }` items the app produced, so the
Worker never needs your notes, journals or challenge data.

## Deploy

```bash
npx wrangler login
npx wrangler kv namespace create PUSH_SUBS        # paste the id into wrangler.toml

npx web-push generate-vapid-keys                  # keep the private key secret
npx wrangler secret put VAPID_PUBLIC_KEY  --config wrangler.toml
npx wrangler secret put VAPID_PRIVATE_KEY --config wrangler.toml

npx wrangler deploy --config wrangler.toml
```

Before deploying, set `ALLOWED_ORIGIN` in `wrangler.toml` to your real site
(comma separated for several origins). `VAPID_SUBJECT` should be a `mailto:`
address you control.

The deploy prints a URL such as
`https://polyhex-push.your-account.workers.dev`. Paste that URL and the **public**
key into PolyHex → Settings → Notifications → Cloudflare push, press **Save**,
then **Turn on Cloudflare push**.

## How sending works

`src/webpush.js` implements RFC 8291 (`aes128gcm`) and RFC 8292 (VAPID) on Web
Crypto alone, so it runs unchanged in a Worker, workerd and Node. It is verified
against `http_ece` (the decoder `web-push` uses) by `npm run test:push`.

The cron in `wrangler.toml` runs every 15 minutes. A run sends at most one due
reminder per subscription, then drops it from the stored schedule. A 404/410
from the push service deletes that subscription.

## Limits

- Reminders are scheduled when the app is open (boot, or after saving settings).
  A site that is never opened cannot invent new reminders server-side.
- The Worker trusts the schedule it is given; it is a reminder pipe, not an
  account server. There is no user login in this build.
