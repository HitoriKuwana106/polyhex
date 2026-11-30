/* PolyHex — reminders that read like a person wrote them.
   Web: the Notification API. Native: Capacitor LocalNotifications (js/core/native.js).
   Nothing is scheduled unless the user turns it on in Settings. */
(function () {
  'use strict';
  const PH = (window.PH = window.PH || {});
  const U = PH.util;

  const PREFS_KEY = 'polyhex.push.prefs.v1';
  const LAST_KEY = 'polyhex.push.last.v1';
  const DEFAULTS = {
    enabled: false, streak: true, consistency: true, tasks: true,
    quote: true, events: true, journal: true, challenge: true, quietStart: '22:00', quietEnd: '07:00',
  };
  let timer = null;

  function prefs() {
    try { return Object.assign({}, DEFAULTS, JSON.parse(localStorage.getItem(PREFS_KEY) || '{}')); }
    catch (e) { return Object.assign({}, DEFAULTS); }
  }

  function savePrefs(patch) {
    const next = Object.assign(prefs(), patch || {});
    try { localStorage.setItem(PREFS_KEY, JSON.stringify(next)); } catch (e) { /* private mode */ }
    if (nativePlugin()) setTimeout(syncNative, 0);
    return next;
  }

  function inQuietHours(now) {
    const current = prefs();
    const [sh, sm] = String(current.quietStart || '22:00').split(':').map(Number);
    const [eh, em] = String(current.quietEnd || '07:00').split(':').map(Number);
    const minutes = now.getHours() * 60 + now.getMinutes();
    const start = sh * 60 + sm, end = eh * 60 + em;
    return start <= end ? (minutes >= start && minutes < end) : (minutes >= start || minutes < end);
  }

  function dailyQuote() {
    const items = ((PH.state.quotes || {}).items) || [];
    if (!items.length) return null;
    const index = U.clamp(PH.state.quoteIndex || 0, 0, items.length - 1);
    return items[index];
  }

  /** Every reminder the user asked for, in priority order. */
  function build(now) {
    const date = now || new Date();
    const today = U.dateKey(date);
    const current = prefs();
    const out = [];

    const streak = PH.scoring ? PH.scoring.currentStreak() : 0;
    if (current.streak && streak > 0) {
      out.push({
        key: 'streak',
        title: streak + ' day streak is on the line.',
        body: 'One task today keeps it alive. Keep going!',
        route: 'home',
      });
    }

    if (current.consistency && PH.scoring) {
      const score = PH.scoring.dayStats(today).consistency;
      const band = PH.scoring.bandFor(score);
      out.push({
        key: 'consistency',
        title: 'Consistency is ' + score + '% today.',
        body: score >= 70 ? 'You are in the ' + band.name + ' band. Do not stop now.'
          : 'A journal entry or one task moves this up. Small steps count.',
        route: 'calendar',
      });
    }

    if (current.tasks) {
      const stats = PH.store.todayTasks();
      const left = Math.max(0, (stats.scheduled || 0) - (stats.tasks || 0));
      if (left > 0) {
        out.push({
          key: 'tasks',
          title: left + ' task' + (left === 1 ? '' : 's') + ' left today.',
          body: left === 1 ? 'Just one. You can close the day clean.' : 'Knock out the smallest one first.',
          route: 'home',
        });
      }
    }

    if (current.journal && !PH.store.journal(today)) {
      out.push({
        key: 'journal',
        title: 'No journal entry yet today.',
        body: 'Two lines are enough. Future you will want the detail.',
        route: 'calendar',
      });
    }

    if (current.quote) {
      const quote = dailyQuote();
      if (quote && quote.text) {
        out.push({
          key: 'quote',
          title: '“' + String(quote.text).slice(0, 90) + '”',
          body: quote.author ? '— ' + quote.author : 'Today’s line for you.',
          route: 'home',
        });
      }
    }

    if (current.events) {
      const events = PH.store.remindersOn(today);
      events.slice(0, 2).forEach(function (event) {
        out.push({
          key: 'event:' + event.id,
          title: 'Today: ' + (event.title || 'Event'),
          body: event.time ? 'At ' + event.time + '. Give yourself a buffer.' : 'It is on the calendar for today.',
          route: 'calendar',
        });
      });
    }

    if (current.challenge) {
      const active = PH.store.activeChallenges();
      active.forEach(function (challenge) {
        const days = U.daysBetween(today, U.dateKey(new Date(challenge.start)));
        if (days >= 3 && days <= 6) {
          out.push({
            key: 'challenge:' + challenge.id,
            title: challenge.title + ' starts in ' + days + ' days.',
            body: 'Set up the habits and rules now, so day one is easy.',
            route: 'challenge/' + challenge.id,
          });
        }
      });
      const overdue = active.filter(function (c) { return c.status === 'overdue'; })[0];
      if (overdue) {
        out.push({
          key: 'overdue:' + overdue.id,
          title: overdue.title + ' is past its deadline.',
          body: 'Close it as complete or failed so the next one can start.',
          route: 'challenge/' + overdue.id,
        });
      }
    }

    return out;
  }

  async function permission() {
    if (PH.native && PH.native.isNative()) {
      const local = PH.native.plugin('LocalNotifications');
      if (!local) return 'unsupported';
      try {
        const result = await local.checkPermissions();
        return result && result.display ? result.display : 'prompt';
      } catch (e) { return 'unsupported'; }
    }
    if (!('Notification' in window)) return 'unsupported';
    return Notification.permission;
  }

  async function requestPermission() {
    if (PH.native && PH.native.isNative()) {
      const local = PH.native.plugin('LocalNotifications');
      if (!local) return 'unsupported';
      try {
        const asked = await local.requestPermissions();
        return asked && asked.display ? asked.display : 'denied';
      } catch (e) { return 'denied'; }
    }
    if (!('Notification' in window)) return 'unsupported';
    try { return await Notification.requestPermission(); }
    catch (e) { return 'denied'; }
  }

  async function show(item) {
    if (PH.native && PH.native.isNative()) {
      return PH.native.localNotification({ title: item.title, body: item.body });
    }
    if (!('Notification' in window) || Notification.permission !== 'granted') return false;
    try {
      const route = item.route === 'home' ? './#/home' : './#/' + item.route;
      /* Android needs the app icon and a monochrome badge as absolute URLs;
         a relative one leaves the default blue bell in the status bar. */
      const iconUrl = new URL('assets/icon-192-v3.png', document.baseURI).href;
      const badgeUrl = new URL('assets/badge-96.png', document.baseURI).href;
      /* Mobile Chrome refuses `new Notification`; the service worker's
         registration is the only path that works there. */
      if ('serviceWorker' in navigator) {
        const registration = await navigator.serviceWorker.getRegistration();
        if (registration && registration.showNotification) {
          await registration.showNotification(item.title, {
            body: item.body, tag: 'polyhex-' + item.key, icon: iconUrl, badge: badgeUrl, data: { url: route },
          });
          return true;
        }
      }
      const notification = new Notification(item.title, { body: item.body, tag: 'polyhex-' + item.key, icon: iconUrl, badge: badgeUrl });
      notification.onclick = function () {
        window.focus();
        const hash = item.route === 'home' ? '#/home' : '#/' + item.route;
        location.hash = hash;
      };
      return true;
    } catch (e) { return false; }
  }

  function lastShown() {
    try { return JSON.parse(localStorage.getItem(LAST_KEY) || '{}') || {}; }
    catch (e) { return {}; }
  }

  /** Delivers at most one reminder per hour, and never the same one twice a day. */
  async function tick(force) {
    /* Native builds hand a week of reminders to the system alarm clock
       (syncNative), so a timer here would deliver the same one twice. */
    if (nativePlugin()) return null;
    const current = prefs();
    if (!current.enabled && !force) return null;
    const now = new Date();
    if (!force && inQuietHours(now)) return null;
    const today = U.dateKey(now);
    const seen = lastShown();
    const stamp = seen[today] || {};
    if (!force && stamp.hour === now.getHours()) return null;
    const items = build(now).filter(function (item) { return current[item.key.split(':')[0]] !== false; });
    const item = items.filter(function (one) { return !(stamp[one.key]); })[0];
    if (!item) return null;
    const delivered = await show(item);
    if (delivered) {
      stamp[item.key] = true;
      stamp.hour = now.getHours();
      seen[today] = stamp;
      try { localStorage.setItem(LAST_KEY, JSON.stringify(seen)); } catch (e) { /* ignore */ }
    }
    return item;
  }

  /* Write the next three days of reminders where the service worker can read
     them, and ask for permission to run a periodic background check. This is
     what lets a closed, installed app still speak up on Android/Chrome. */
  async function scheduleBackground() {
    if (!('serviceWorker' in navigator) || !('caches' in window)) return false;
    try {
      const registration = await navigator.serviceWorker.ready;
      const cache = await caches.open('polyhex-reminders');
      const allowed = prefs().enabled && (await permission()) === 'granted';
      if (!allowed) { await cache.delete('/schedule.json'); return false; }
      const current = prefs();
      const items = build(new Date()).filter(function (item) { return current[item.key.split(':')[0]] !== false; });
      if (!items.length) { await cache.delete('/schedule.json'); return false; }
      const schedule = [];
      for (let day = 0; day < 3; day++) {
        [11, 19].forEach(function (hour, slot) {
          const at = new Date();
          at.setDate(at.getDate() + day);
          at.setHours(hour, 0, 0, 0);
          if (at.getTime() <= Date.now()) return;
          const item = items[(day * 2 + slot) % items.length];
          schedule.push({
            at: at.toISOString(),
            title: item.title,
            body: item.body,
            tag: 'polyhex-bg-' + day + '-' + slot,
            url: item.route === 'home' ? './#/home' : './#/' + item.route,
          });
        });
      }
      await cache.put('/schedule.json', new Response(JSON.stringify(schedule), { headers: { 'content-type': 'application/json' } }));
      if (registration.periodicSync) {
        try { await registration.periodicSync.register('polyhex-reminders', { minInterval: 15 * 60 * 1000 }); }
        catch (e) { /* not installed, or the browser declined */ }
      }
      if (navigator.serviceWorker.controller) {
        navigator.serviceWorker.controller.postMessage({ type: 'polyhex-run-reminders' });
      }
      return true;
    } catch (e) { return false; }
  }

  /* ----------------------------- native schedule ---------------------------- */
  /* A local notification is an Android alarm: once it is scheduled the system
     delivers it even with the app closed, so every launch writes the next week
     of reminders ahead of time instead of only reacting while the app runs. */
  function nativePlugin() {
    return (PH.native && PH.native.isNative()) ? PH.native.plugin('LocalNotifications') : null;
  }

  function futureSchedule(days) {
    const current = prefs();
    const now = new Date();
    const list = [];
    let id = 7000;

    /* Calendar reminders first: they carry the time the user chose. */
    if (current.events) {
      (PH.state.reminders || []).forEach(function (reminder) {
        if (!reminder || reminder.notify === false || !reminder.date) return;
        for (let step = 0; step < days; step++) {
          const day = new Date(now.getFullYear(), now.getMonth(), now.getDate() + step);
          const key = U.dateKey(day);
          if (reminder.date > key) continue;
          const repeat = reminder.repeat || 'none';
          if (reminder.date !== key) {
            if (repeat === 'daily') { /* every day after it starts */ }
            else if (repeat === 'weekly') { if (U.parseKey(reminder.date).getDay() !== day.getDay()) continue; }
            else continue;
          }
          const [hours, minutes] = String(reminder.time || '09:00').split(':').map(Number);
          day.setHours(hours || 0, minutes || 0, 0, 0);
          if (day.getTime() <= Date.now() + 60000) continue;
          list.push({
            id: id++,
            at: day.getTime(),
            title: reminder.title || 'PolyHex reminder',
            body: reminder.body || 'From your PolyHex calendar.',
          });
        }
      });
    }

    /* Then the app's own nudges at the same hours the web build uses. */
    const items = current.enabled
      ? build(now).filter(function (item) { return current[item.key.split(':')[0]] !== false; })
      : [];
    if (items.length) {
      for (let day = 0; day < days; day++) {
        [11, 19].forEach(function (hour, slot) {
          const at = new Date();
          at.setDate(at.getDate() + day);
          at.setHours(hour, 0, 0, 0);
          if (at.getTime() <= Date.now() + 60000) return;
          const item = items[(day * 2 + slot) % items.length];
          list.push({ id: id++, at: at.getTime(), title: item.title, body: item.body });
        });
      }
    }
    return list.slice(0, 60);
  }

  /* Replace last sync's alarms, never the ones the app showed just now. */
  async function syncNative() {
    const local = nativePlugin();
    if (!local) return false;
    try {
      const permission = await local.checkPermissions();
      if (!permission || permission.display !== 'granted') return false;
      const pending = await local.getPending();
      const mine = ((pending && pending.notifications) || [])
        .filter(function (note) { return note.id >= 7000 && note.id < 8000; })
        .map(function (note) { return { id: note.id }; });
      if (mine.length) await local.cancel({ notifications: mine });
      const list = futureSchedule(7).map(function (item) {
        return {
          id: item.id,
          title: item.title,
          body: item.body,
          schedule: { at: new Date(item.at), allowWhileIdle: true },
          smallIcon: 'ic_stat_polyhex',
          iconColor: '#f2f0f6',
        };
      });
      if (list.length) await local.schedule({ notifications: list });
      return true;
    } catch (e) { return false; }
  }

  function start() {
    stop();
    timer = setInterval(function () { tick(false); }, 60 * 1000);
    scheduleBackground();
    syncNative();
  }

  function stop() {
    clearInterval(timer);
    timer = null;
  }

  PH.push = {
    DEFAULTS: DEFAULTS,
    prefs: prefs,
    savePrefs: savePrefs,
    build: build,
    permission: permission,
    requestPermission: requestPermission,
    show: show,
    tick: tick,
    scheduleBackground: scheduleBackground,
    syncNative: syncNative,
    start: start,
    stop: stop,
  };

  document.addEventListener('DOMContentLoaded', function () {
    if (nativePlugin()) {
      /* Refresh the week of alarms whenever the app is opened or resumed. */
      setTimeout(syncNative, 2500);
      document.addEventListener('visibilitychange', function () {
        if (document.visibilityState === 'visible') syncNative();
      });
      return;
    }
    if (prefs().enabled) setTimeout(function () { tick(false); start(); }, 4000);
  });
})();
