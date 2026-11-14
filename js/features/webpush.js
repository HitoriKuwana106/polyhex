/* PolyHex — Cloudflare Web Push.
   The browser subscribes through the service worker, and the Worker keeps the
   subscription plus a short schedule. That is what lets a reminder arrive with
   the tab closed, which the in-page Notification API cannot do.

   Nothing here runs until the user turns it on in Settings → Notifications. */
(function () {
  'use strict';
  const PH = (window.PH = window.PH || {});
  const CONFIG_KEY = 'polyhex.push.web.v1';
  const BASE = (window.PH_CONFIG && window.PH_CONFIG.push) || {};

  function saved() {
    try { return JSON.parse(localStorage.getItem(CONFIG_KEY) || '{}') || {}; }
    catch (e) { return {}; }
  }

  function config() {
    const local = saved();
    const endpoint = String(local.endpoint || BASE.endpoint || '').trim().replace(/\/+$/, '');
    const publicKey = String(local.publicKey || BASE.publicKey || '').trim();
    return { endpoint: endpoint, publicKey: publicKey, configured: !!(endpoint && publicKey) };
  }

  function saveConfig(patch) {
    const next = Object.assign({}, saved(), patch || {});
    try { localStorage.setItem(CONFIG_KEY, JSON.stringify(next)); } catch (e) { /* private mode */ }
    return config();
  }

  function supported() {
    return 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
  }

  function keyBytes(value) {
    const normalised = String(value || '').replace(/-/g, '+').replace(/_/g, '/');
    const padded = normalised + '='.repeat((4 - (normalised.length % 4)) % 4);
    const raw = atob(padded);
    const bytes = new Uint8Array(raw.length);
    for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
    return bytes;
  }

  async function registration() {
    if (!('serviceWorker' in navigator)) return null;
    try {
      const existing = await navigator.serviceWorker.getRegistration();
      if (existing) return existing;
      return await navigator.serviceWorker.register('sw.js');
    } catch (e) { return null; }
  }

  async function current() {
    const reg = await registration();
    if (!reg || !reg.pushManager) return null;
    try { return await reg.pushManager.getSubscription(); } catch (e) { return null; }
  }

  async function post(path, body) {
    const cfg = config();
    if (!cfg.configured) throw new Error('not-configured');
    const response = await fetch(cfg.endpoint + path, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    let data = null;
    try { data = await response.json(); } catch (e) { data = null; }
    if (!response.ok) {
      const error = new Error((data && data.error) || 'push-' + response.status);
      error.status = response.status;
      throw error;
    }
    return data || { ok: true };
  }

  function profileInfo() {
    const profile = PH.state.profile || {};
    return { id: profile.id || PH.store.sessionId(), name: profile.name || '' };
  }

  /* The Worker only sends: it has no idea what today looks like. So the app
     hands it the next few reminders it would have shown, one per morning. */
  function schedule() {
    if (!PH.push || !PH.push.build) return [];
    const now = new Date();
    let items = [];
    /* A build of the app can be missing a data helper; a reminder list is never
       worth breaking the subscription for. */
    try { items = PH.push.build(now) || []; } catch (e) { return []; }
    if (!items.length) return [];
    const out = [];
    for (let day = 0; day < 3; day++) {
      const at = new Date(now.getFullYear(), now.getMonth(), now.getDate() + day, 9, 0, 0);
      if (day === 0 && at.getTime() <= now.getTime() + 60000) at.setTime(now.getTime() + 45 * 60000);
      const item = items[day] || items[day % items.length];
      if (!item) break;
      out.push({
        at: at.toISOString(),
        title: item.title,
        body: item.body,
        tag: 'polyhex-' + item.key,
        url: '#' + (item.route === 'home' ? '/home' : '/' + item.route),
      });
    }
    return out;
  }

  async function enable() {
    const cfg = config();
    if (!cfg.configured) throw new Error('not-configured');
    if (!supported()) throw new Error('unsupported');
    const permission = await PH.push.requestPermission();
    if (permission !== 'granted') throw new Error('permission-denied');

    const reg = await registration();
    if (!reg || !reg.pushManager) throw new Error('no-service-worker');

    let subscription = await reg.pushManager.getSubscription();
    if (!subscription) {
      subscription = await reg.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: keyBytes(cfg.publicKey),
      });
    }
    await post('/subscribe', {
      subscription: subscription.toJSON(),
      profile: profileInfo(),
      schedule: schedule(),
    });
    return subscription;
  }

  async function disable() {
    const subscription = await current();
    if (subscription) {
      try { await post('/unsubscribe', { endpoint: subscription.endpoint }); } catch (e) { /* server may be gone */ }
      try { await subscription.unsubscribe(); } catch (e) { /* already gone */ }
    }
    return true;
  }

  /** Refresh the schedule (called on boot, after edits and after a re-subscribe). */
  async function sync() {
    const cfg = config();
    if (!cfg.configured) return false;
    const subscription = await current();
    if (!subscription) return false;
    try {
      await post('/subscribe', {
        subscription: subscription.toJSON(),
        profile: profileInfo(),
        schedule: schedule(),
      });
      return true;
    } catch (e) { return false; }
  }

  async function test() {
    const subscription = await current();
    if (!subscription) throw new Error('not-subscribed');
    return post('/test', { endpoint: subscription.endpoint });
  }

  async function status() {
    const cfg = config();
    const subscription = supported() ? await current() : null;
    return {
      supported: supported(),
      configured: cfg.configured,
      endpoint: cfg.endpoint,
      subscribed: !!subscription,
      permission: ('Notification' in window) ? Notification.permission : 'unsupported',
    };
  }

  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.addEventListener('message', function (event) {
      const data = event.data || {};
      if (data.type === 'polyhex-push-resubscribe') sync();
      if (data.type === 'polyhex-notification-click' && data.url) {
        try { location.hash = String(data.url).replace(/^#?\/?/, '#/'); } catch (e) { /* ignore */ }
      }
    });
  }

  PH.webpush = {
    config: config,
    saveConfig: saveConfig,
    supported: supported,
    schedule: schedule,
    enable: enable,
    disable: disable,
    sync: sync,
    test: test,
    status: status,
  };

  document.addEventListener('DOMContentLoaded', function () {
    if (!config().configured) return;
    setTimeout(function () { sync(); }, 15000);
  });
})();
