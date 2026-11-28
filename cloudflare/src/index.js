/* PolyHex Cloudflare Worker — stores Web Push subscriptions and sends the
   reminders the app hands it. Deploy this next to the static site.

   KV layout: sub:<sha256(endpoint)> -> { subscription, profile, schedule, updatedAt }
   A cron run sends at most one due reminder per subscriber. */

import { sendWebPush } from './webpush.js';

const MAX_SCHEDULE = 32;
const MAX_AGE_MS = 14 * 24 * 60 * 60 * 1000;

function corsHeaders(request, env) {
  const allowed = String(env.ALLOWED_ORIGIN || '*')
    .split(',')
    .map(function (value) { return value.trim(); })
    .filter(Boolean);
  const origin = request.headers.get('Origin') || '';
  const permit = allowed.indexOf('*') !== -1 ? '*' : (allowed.indexOf(origin) !== -1 ? origin : allowed[0] || '*');
  return {
    'Access-Control-Allow-Origin': permit,
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
    'Access-Control-Max-Age': '86400',
    'Vary': 'Origin',
  };
}

function json(request, env, data, status) {
  return new Response(JSON.stringify(data), {
    status: status || 200,
    headers: Object.assign({
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
    }, corsHeaders(request, env)),
  });
}

async function subscriptionKey(endpoint) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(endpoint));
  const bytes = new Uint8Array(digest);
  let hex = '';
  for (let i = 0; i < bytes.length; i++) hex += bytes[i].toString(16).padStart(2, '0');
  return 'sub:' + hex;
}

function vapidConfig(env) {
  return {
    privateKey: env.VAPID_PRIVATE_KEY,
    publicKey: env.VAPID_PUBLIC_KEY,
    subject: env.VAPID_SUBJECT || 'mailto:hello@polyhex.app',
  };
}

function cleanSchedule(input) {
  if (!Array.isArray(input)) return [];
  const now = Date.now();
  return input
    .map(function (item) {
      const at = Date.parse(item && item.at);
      if (!at || at < now - 60000 || at > now + MAX_AGE_MS) return null;
      return {
        at: new Date(at).toISOString(),
        title: String((item.title || 'PolyHex')).slice(0, 120),
        body: String(item.body || '').slice(0, 240),
        tag: String(item.tag || 'polyhex').slice(0, 64),
        url: String(item.url || './').slice(0, 300),
        sent: false,
      };
    })
    .filter(Boolean)
    .sort(function (a, b) { return Date.parse(a.at) - Date.parse(b.at); })
    .slice(0, MAX_SCHEDULE);
}

function validSubscription(subscription) {
  return !!(
    subscription &&
    typeof subscription.endpoint === 'string' &&
    /^https:\/\//.test(subscription.endpoint) &&
    subscription.keys &&
    typeof subscription.keys.p256dh === 'string' &&
    typeof subscription.keys.auth === 'string'
  );
}

async function readJson(request) {
  try { return await request.json(); } catch (e) { return null; }
}

async function runSchedule(env, now) {
  const list = await env.PUSH_SUBS.list({ prefix: 'sub:' });
  const config = vapidConfig(env);
  let sent = 0;
  for (const key of list.keys) {
    const raw = await env.PUSH_SUBS.get(key.name);
    if (!raw) continue;
    let record = null;
    try { record = JSON.parse(raw); } catch (e) { record = null; }
    if (!record || !record.subscription) { await env.PUSH_SUBS.delete(key.name); continue; }

    const due = (record.schedule || []).find(function (item) {
      return !item.sent && Date.parse(item.at) <= now;
    });
    if (!due) continue;

    const result = await sendWebPush(record.subscription, {
      title: due.title,
      body: due.body,
      tag: due.tag,
      url: due.url,
      icon: './assets/icon-192-v3.png',
    }, config, now);

    if (result.gone) { await env.PUSH_SUBS.delete(key.name); continue; }
    if (!result.ok) continue;

    due.sent = true;
    record.schedule = (record.schedule || [])
      .filter(function (item) { return !item.sent; })
      .slice(0, MAX_SCHEDULE);
    record.updatedAt = now;
    await env.PUSH_SUBS.put(key.name, JSON.stringify(record));
    sent++;
  }
  return sent;
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: corsHeaders(request, env) });
    }

    if (url.pathname === '/health') {
      const list = await env.PUSH_SUBS.list({ prefix: 'sub:', limit: 1000 });
      return json(request, env, { ok: true, subscribers: list.keys.length });
    }

    if (url.pathname === '/key' && request.method === 'GET') {
      return json(request, env, { publicKey: env.VAPID_PUBLIC_KEY || '' });
    }

    if (url.pathname === '/subscribe' && request.method === 'POST') {
      if (!env.VAPID_PUBLIC_KEY || !env.VAPID_PRIVATE_KEY) {
        return json(request, env, { error: 'VAPID keys are not set on this Worker.' }, 503);
      }
      const body = await readJson(request);
      if (!body || !validSubscription(body.subscription)) {
        return json(request, env, { error: 'A valid https subscription is required.' }, 400);
      }
      const record = {
        subscription: {
          endpoint: body.subscription.endpoint,
          keys: { p256dh: body.subscription.keys.p256dh, auth: body.subscription.keys.auth },
        },
        profile: {
          id: String((body.profile && body.profile.id) || 'unknown').slice(0, 80),
          name: String((body.profile && body.profile.name) || '').slice(0, 80),
        },
        schedule: cleanSchedule(body.schedule),
        createdAt: Date.now(),
        updatedAt: Date.now(),
      };
      await env.PUSH_SUBS.put(await subscriptionKey(record.subscription.endpoint), JSON.stringify(record));
      return json(request, env, { ok: true, scheduled: record.schedule.length }, 201);
    }

    if (url.pathname === '/unsubscribe' && request.method === 'POST') {
      const body = await readJson(request);
      const endpoint = body && body.endpoint;
      if (!endpoint) return json(request, env, { error: 'endpoint is required.' }, 400);
      await env.PUSH_SUBS.delete(await subscriptionKey(endpoint));
      return json(request, env, { ok: true });
    }

    if (url.pathname === '/test' && request.method === 'POST') {
      const body = await readJson(request);
      const endpoint = body && body.endpoint;
      if (!endpoint) return json(request, env, { error: 'endpoint is required.' }, 400);
      const key = await subscriptionKey(endpoint);
      const raw = await env.PUSH_SUBS.get(key);
      if (!raw) return json(request, env, { error: 'That device is not subscribed.' }, 404);
      let record = null;
      try { record = JSON.parse(raw); } catch (e) { record = null; }
      if (!record) return json(request, env, { error: 'Subscription is unreadable.' }, 410);
      const result = await sendWebPush(record.subscription, {
        title: 'Cloudflare push is connected.',
        body: 'This is exactly how your reminders will arrive. No app open needed.',
        tag: 'polyhex-test',
        url: './#/home',
        icon: './assets/icon-192-v3.png',
      }, vapidConfig(env), Date.now());
      if (result.gone) {
        await env.PUSH_SUBS.delete(key);
        return json(request, env, { error: 'The subscription expired. Turn reminders off and on again.' }, 410);
      }
      return json(request, env, { ok: result.ok, status: result.status }, result.ok ? 200 : 502);
    }

    if (url.pathname === '/' || url.pathname === '') {
      return json(request, env, {
        ok: true,
        service: 'polyhex-push',
        routes: ['/health', '/key', '/subscribe', '/unsubscribe', '/test'],
      });
    }

    return json(request, env, { error: 'Not found' }, 404);
  },

  async scheduled(controller, env, ctx) {
    const now = Date.now();
    ctx.waitUntil(runSchedule(env, now));
  },
};

export { runSchedule, cleanSchedule, subscriptionKey };
