/* PolyHex — Poly Cash. Expenses, assets and savings.
   Data lives in the "poly cash" folder of the workspace as JSON files: the data
   of record is JSON, reports are generated copies. Money is stored as whole
   minor units (centavos / cents) and never as floating point. */
(function () {
  'use strict';
  const PH = (window.PH = window.PH || {});
  const U = PH.util;
  PH.pages = PH.pages || {};

  const CUR = { PHP: { sym: '₱', name: 'PHP' }, USD: { sym: '$', name: 'USD' } };
  const OTHER = { PHP: 'USD', USD: 'PHP' };
  const DEFAULT_LABELS = ['Food', 'Transport', 'Bills', 'Shopping', 'Health', 'Fun', 'Other'];
  const ASSET_TYPES = ['Stock', 'CFD', 'Crypto', 'Other'];
  const DIR = 'poly cash/';
  const F = {
    tx: DIR + 'data/transactions.json',
    assets: DIR + 'data/assets.json',
    goals: DIR + 'data/goals.json',
    settings: DIR + 'data/settings.json',
    backups: DIR + 'backups',
    reports: DIR + 'reports',
  };
  const SECTIONS = [['mind', 'Mind'], ['body', 'Body'], ['soul', 'Soul']];
  const SERIES = [
    { key: 'savings', label: 'Savings', color: 'var(--info)', shape: 'circle' },
    { key: 'expenses', label: 'Expenses', color: 'var(--danger)', shape: 'square' },
    { key: 'assets', label: 'Assets', color: 'var(--success)', shape: 'triangle' },
  ];
  const TYPE_NAME = { expense: 'Expense', savings: 'Savings', asset: 'Asset', income: 'Income' };

  /* ------------------------------- module state ------------------------------ */
  let d = null;             // { tx, recurring, noSpend, assets, goals, settings }
  let loaded = false;
  let loading = null;
  let pageEl = null;
  let saveTimer = null;
  let saveState = 'saved';  // 'saved' | 'saving' | 'error'
  let lastBackupDay = null;
  let undoEl = null;
  let undoTimer = null;
  let rateTried = false;
  let firstRunShown = false;
  const ui = {
    weekOffset: 0,
    chartIndex: null,
    hist: { types: [], search: '', range: 'all', from: '', to: '', sort: 'date_desc', limit: 30 },
  };

  function esc(v) { return U.escapeHTML(v == null ? '' : String(v)); }
  function ready() { return PH.storage.state().ready; }

  /* --------------------------------- money ---------------------------------- */
  function fmtMoney(minor, cur) {
    const sym = (CUR[cur] || CUR.PHP).sym;
    const n = Math.round(Number(minor) || 0);
    const neg = n < 0;
    const abs = Math.abs(n);
    const whole = String(Math.floor(abs / 100)).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
    const cents = String(abs % 100).padStart(2, '0');
    return (neg ? '-' : '') + sym + whole + '.' + cents;
  }
  /* Reads a typed amount. Returns { minor } or { error }. */
  function parseAmount(raw, allowZero) {
    const s = String(raw == null ? '' : raw).replace(/[,\s]/g, '');
    if (!s) return { error: 'Enter an amount.' };
    if (!/^\d+(\.\d{0,2})?$/.test(s)) return { error: 'Use numbers only, with up to two decimals.' };
    const parts = s.split('.');
    const minor = Number(parts[0]) * 100 + Number(((parts[1] || '') + '00').slice(0, 2));
    if (!Number.isFinite(minor)) return { error: 'Enter a valid amount.' };
    if (minor < 0 || (!allowZero && minor <= 0)) return { error: allowZero ? 'Amount cannot be negative.' : 'Enter an amount bigger than zero.' };
    return { minor: minor };
  }
  function minorToInput(minor) {
    const n = Math.max(0, Math.round(Number(minor) || 0));
    return (Math.floor(n / 100) + '.' + String(n % 100).padStart(2, '0'));
  }
  function rateNow() {
    const r = d && d.settings && d.settings.rate;
    const v = Number(r && r.phpPerUsd);
    return v > 0 ? v : 56.5;
  }
  function convert(minor, from, to, rate) {
    if (from === to) return Math.round(minor);
    const r = Number(rate) > 0 ? Number(rate) : rateNow();
    return from === 'USD' ? Math.round(minor * r) : Math.round(minor / r);
  }
  function uiCurrency() { return d.settings.uiCurrency === 'USD' ? 'USD' : 'PHP'; }
  /* One entry's amount in the display currency, at the rate saved on it. */
  function uiValue(minor, cur, rate) { return convert(minor, cur, uiCurrency(), rate); }
  function otherFor(minorUi) { return convert(minorUi, uiCurrency(), OTHER[uiCurrency()], rateNow()); }

  /* ------------------------------ defaults/load ------------------------------ */
  function defaultSettings() {
    return {
      v: 1,
      uiCurrency: 'PHP',
      rate: { mode: 'auto', phpPerUsd: 56.5, fetchedAt: null },
      budget: { enabled: false, period: 'daily', amount: 0 },
      weekStart: 1,
      labels: DEFAULT_LABELS.slice(),
      habit: { enabled: false, section: 'mind', hours: 0.25 },
      income: false,
      hideAmounts: false,
      reminder: { enabled: false, time: '20:00' },
      reportFormat: 'md',
      firstRun: false,
      ui: { aspect: 'expenses', chartTf: 'monthly', chartMode: 'activity', hiddenSeries: {} },
    };
  }
  async function readJson(path) {
    try {
      const raw = await PH.storage.readFile(path);
      const obj = JSON.parse(raw);
      return obj && typeof obj === 'object' ? obj : null;
    } catch (e) { return null; }
  }
  function normalizeSettings(saved) {
    const base = defaultSettings();
    const s = Object.assign(base, saved || {});
    s.rate = Object.assign({}, base.rate, s.rate || {});
    s.budget = Object.assign({}, base.budget, s.budget || {});
    s.habit = Object.assign({}, base.habit, s.habit || {});
    s.reminder = Object.assign({}, base.reminder, s.reminder || {});
    s.ui = Object.assign({}, base.ui, s.ui || {});
    s.ui.hiddenSeries = Object.assign({}, base.ui.hiddenSeries, s.ui.hiddenSeries || {});
    if (Array.isArray(s.labels) === false || !s.labels.length) s.labels = DEFAULT_LABELS.slice();
    return s;
  }
  async function load() {
    const results = await Promise.all([readJson(F.tx), readJson(F.assets), readJson(F.goals), readJson(F.settings)]);
    const txF = results[0] || {}, asF = results[1] || {}, goF = results[2] || {}, seF = results[3] || {};
    const s = normalizeSettings(seF.settings);
    d = {
      tx: Array.isArray(txF.transactions) ? txF.transactions : [],
      recurring: Array.isArray(txF.recurring) ? txF.recurring : [],
      noSpend: Array.isArray(txF.noSpend) ? txF.noSpend : [],
      assets: Array.isArray(asF.assets) ? asF.assets : [],
      goals: Array.isArray(goF.goals) ? goF.goals : [],
      settings: s,
    };
    loaded = true;
    lastBackupDay = null;
  }
  function ensureLoaded() {
    if (loaded) return Promise.resolve(d);
    if (loading) return loading;
    loading = load().then(function () { loading = null; return d; }, function () { loading = null; return d; });
    return loading;
  }

  /* ---------------------------------- save ---------------------------------- */
  function setSaveState(state) {
    saveState = state;
    const nodes = document.querySelectorAll('[data-cash-save]');
    nodes.forEach(function (node) {
      if (state === 'saved') node.innerHTML = 'Saved';
      else if (state === 'saving') node.innerHTML = 'Saving…';
      else node.innerHTML = 'Not saved · <button type="button" class="link-btn" data-cash-retry>Retry</button>';
    });
  }
  function touch() {
    if (!d) return;
    setSaveState('saving');
    clearTimeout(saveTimer);
    saveTimer = setTimeout(function () { flush(); }, 500);
  }
  async function writeAtomic(path, text) {
    try {
      await PH.storage.writeFile(path + '.tmp', text);
      await PH.storage.movePath(path + '.tmp', path);
    } catch (e) {
      try { await PH.storage.remove(path + '.tmp'); } catch (e2) { /* ignore */ }
      await PH.storage.writeFile(path, text);
    }
  }
  async function flush() {
    if (!d) return;
    clearTimeout(saveTimer);
    saveTimer = null;
    if (!ready()) { setSaveState('error'); return; }
    setSaveState('saving');
    try {
      await writeAtomic(F.tx, JSON.stringify({ v: 1, transactions: d.tx, recurring: d.recurring, noSpend: d.noSpend }, null, 2));
      await writeAtomic(F.assets, JSON.stringify({ v: 1, assets: d.assets }, null, 2));
      await writeAtomic(F.goals, JSON.stringify({ v: 1, goals: d.goals }, null, 2));
      await writeAtomic(F.settings, JSON.stringify({ v: 1, settings: d.settings }, null, 2));
      setSaveState('saved');
      backupIfNeeded();
    } catch (e) {
      console.error(e);
      setSaveState('error');
    }
  }
  PH.cashFlush = flush;
  async function backupIfNeeded(force) {
    if (!d || !ready()) return;
    const today = U.todayKey();
    if (!force && lastBackupDay === today) return;
    try {
      let names = [];
      try {
        const list = await PH.storage.readDir(F.backups);
        names = list.filter(function (e) { return e.kind !== 'directory'; }).map(function (e) { return e.name; });
      } catch (e) { names = []; }
      const file = today + '.json';
      if (names.indexOf(file) === -1 || force) {
        const snap = JSON.stringify({ v: 1, date: today, transactions: d.tx, recurring: d.recurring, noSpend: d.noSpend, assets: d.assets, goals: d.goals, settings: d.settings }, null, 2);
        await PH.storage.writeFile(F.backups + '/' + file, snap);
        const all = names.filter(function (n) { return /^\d{4}-\d{2}-\d{2}\.json$/.test(n); });
        if (all.indexOf(file) === -1) all.push(file);
        all.sort();
        const extra = all.slice(0, Math.max(0, all.length - 7));
        for (const n of extra) { try { await PH.storage.remove(F.backups + '/' + n); } catch (e) { /* ignore */ } }
      }
      lastBackupDay = today;
    } catch (e) { /* a backup is best effort; the data files are already saved */ }
  }

  /* ------------------------------ exchange rate ----------------------------- */
  function maybeRefreshRate() {
    if (!d || rateTried || d.settings.rate.mode !== 'auto') return;
    rateTried = true;
    refreshRate(false);
  }
  async function refreshRate(force) {
    if (!d) return false;
    const r = d.settings.rate;
    if (!force && r.mode !== 'auto') return false;
    const fresh = r.fetchedAt && (Date.now() - new Date(r.fetchedAt).getTime() < 86400000);
    if (fresh && !force) return false;
    try {
      const res = await fetch('https://open.er-api.com/v6/latest/USD', { cache: 'no-store' });
      if (!res.ok) return false;
      const json = await res.json();
      const php = Number(json && json.rates && json.rates.PHP);
      if (!(php > 0)) return false;
      r.phpPerUsd = Math.round(php * 100) / 100;
      r.fetchedAt = new Date().toISOString();
      touch();
      repaint();
      return true;
    } catch (e) { return false; } /* offline: the last saved rate stays */
  }

  /* --------------------------------- habit link ------------------------------ */
  function ensureCashRoutine() {
    if (!d || !PH.state || !PH.state.routines) return;
    const h = d.settings.habit;
    const routines = PH.state.routines;
    if (!h.enabled) {
      PH.state.routines = routines.filter(function (r) { return !r.cashHabit; });
      return;
    }
    let routine = routines.find(function (r) { return r.cashHabit; });
    const hours = Number(h.hours) > 0 ? Number(h.hours) : 0.25;
    if (!routine) {
      routine = { id: 'cashhabit', name: 'Poly Cash', section: h.section || 'mind', categoryId: null, days: [0, 1, 2, 3, 4, 5, 6], hours: hours, cashHabit: true, createdAt: new Date().toISOString() };
      routines.push(routine);
    } else {
      routine.section = h.section || 'mind';
      routine.hours = hours;
      routine.days = [0, 1, 2, 3, 4, 5, 6];
    }
  }
  function markHabitToday() {
    if (!d || !d.settings.habit.enabled || !PH.state) return;
    ensureCashRoutine();
    const routine = (PH.state.routines || []).find(function (r) { return r.cashHabit; });
    if (!routine) return;
    const today = U.todayKey();
    PH.state.routineDone = PH.state.routineDone || {};
    const list = PH.state.routineDone[today] || [];
    if (list.indexOf(routine.id) === -1) {
      list.push(routine.id);
      PH.state.routineDone[today] = list;
      if (PH.scoring) PH.scoring.cacheDay(today);
      PH.store.commit();
    }
  }
  function habitDoneToday() {
    if (!d || !d.settings.habit.enabled || !PH.state) return false;
    const routine = (PH.state.routines || []).find(function (r) { return r.cashHabit; });
    if (!routine) return false;
    return ((PH.state.routineDone || {})[U.todayKey()] || []).indexOf(routine.id) !== -1;
  }

  /* -------------------------------- recurring ------------------------------- */
  function advanceDue(key, schedule) {
    const dt = U.parseKey(key);
    if (schedule === 'weekly') return U.addDays(key, 7);
    if (schedule === 'monthly') { dt.setMonth(dt.getMonth() + 1); return U.dateKey(dt); }
    if (schedule === 'yearly') { dt.setFullYear(dt.getFullYear() + 1); return U.dateKey(dt); }
    return U.addDays(key, 36500);
  }
  function processRecurring() {
    if (!d) return;
    let changed = false;
    const today = U.todayKey();
    (d.recurring || []).forEach(function (r) {
      if (!r.active) return;
      let guard = 0;
      while (r.nextDue && r.nextDue <= today && guard < 400) {
        guard += 1;
        d.tx.push({
          id: U.uid('tx'), type: 'expense', amount: r.amount, currency: r.currency, rate: rateNow(),
          name: r.name, label: r.label || 'Other', at: r.nextDue + 'T09:00',
          createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(), recurringId: r.id,
        });
        r.nextDue = advanceDue(r.nextDue, r.schedule);
        changed = true;
      }
    });
    if (changed) { markHabitToday(); touch(); }
  }

  /* ------------------------------- small helpers ---------------------------- */
  function txKey(t) { return String(t.at || '').slice(0, 10); }
  function nowLocalInput() {
    const n = new Date();
    return U.dateKey(n) + 'T' + U.pad(n.getHours()) + ':' + U.pad(n.getMinutes());
  }
  function weekRange() {
    const sw = Number(d.settings.weekStart) === 0 ? 0 : 1;
    const today = U.todayKey();
    const diff = (U.parseKey(today).getDay() - sw + 7) % 7;
    const start = U.addDays(today, -diff);
    return [start, U.addDays(start, 6)];
  }
  function assetById(id) { return (d.assets || []).find(function (a) { return a.id === id; }) || null; }
  function assetByTx(t) { return t && t.assetId ? assetById(t.assetId) : null; }
  function placementSum(assetId) {
    let total = 0;
    d.tx.forEach(function (t) { if (t.type === 'asset' && t.assetId === assetId) total += t.amount; });
    return total;
  }
  function assetCurrent(asset) {
    const ups = asset.valueUpdates || [];
    if (ups.length) return ups[ups.length - 1].value;
    return placementSum(asset.id);
  }
  function assetName(t) {
    const a = assetByTx(t);
    return a ? a.name : (t.name || 'Asset');
  }
  function txName(t) {
    if (t.type === 'asset') return assetName(t);
    if (t.name && String(t.name).trim()) return String(t.name).trim();
    if (t.type === 'expense') return 'Expense';
    if (t.type === 'income') return 'Income';
    if (t.type === 'savings') return t.savingsKind === 'withdraw' ? 'Savings withdrawal' : 'Savings deposit';
    return 'Entry';
  }
  function amountText(t) {
    if (t.type === 'expense') return '−' + fmtMoney(t.amount, t.currency);
    if (t.type === 'savings') return (t.savingsKind === 'withdraw' ? '−' : '+') + fmtMoney(t.amount, t.currency);
    if (t.type === 'income') return '+' + fmtMoney(t.amount, t.currency);
    return fmtMoney(t.amount, t.currency);
  }
  function sumUi(list) {
    return list.reduce(function (sum, t) { return sum + uiValue(t.amount, t.currency, t.rate); }, 0);
  }
  function savingsBalance(excludeId) {
    let bal = 0;
    d.tx.forEach(function (t) {
      if (t.type !== 'savings' || t.id === excludeId) return;
      const v = uiValue(t.amount, t.currency, t.rate);
      bal += t.savingsKind === 'withdraw' ? -v : v;
    });
    return bal;
  }
  function goalProgress(goal) {
    let saved = 0;
    d.tx.forEach(function (t) {
      if (t.type !== 'savings' || t.goalId !== goal.id) return;
      const v = convert(t.amount, t.currency, goal.currency, t.rate);
      saved += t.savingsKind === 'withdraw' ? -v : v;
    });
    return Math.max(0, saved);
  }

  /* ------------------------------- derived data ------------------------------ */
  function expensesOn(from, to) {
    return d.tx.filter(function (t) { return t.type === 'expense' && (!from || txKey(t) >= from) && (!to || txKey(t) <= to); });
  }
  function cards() {
    const today = U.todayKey();
    const week = weekRange();
    const todayExp = expensesOn(today, today);
    const totalToday = sumUi(todayExp);
    const weekExp = expensesOn(week[0], week[1]);
    let high = null, low = null;
    weekExp.forEach(function (t) { const v = uiValue(t.amount, t.currency, t.rate); if (!high || v > high.v) high = { t: t, v: v }; });
    todayExp.forEach(function (t) { const v = uiValue(t.amount, t.currency, t.rate); if (!low || v < low.v) low = { t: t, v: v }; });
    const placements = d.tx.filter(function (t) { return t.type === 'asset'; }).sort(function (a, b) { return String(b.at).localeCompare(String(a.at)); });
    const latest = placements[0] || null;
    const totalPlaced = sumUi(placements);
    const open = (d.assets || []).filter(function (a) { return !a.closedAt; });
    let currentTotal = 0, depositedOpen = 0;
    open.forEach(function (a) {
      currentTotal += uiValue(assetCurrent(a), a.currency, a.rate);
      depositedOpen += uiValue(placementSum(a.id), a.currency, a.rate);
    });
    const gain = currentTotal - depositedOpen;
    const gainPct = depositedOpen > 0 ? Math.round((gain / depositedOpen) * 1000) / 10 : null;
    return {
      totalToday: totalToday, todayCount: todayExp.length,
      avgToday: todayExp.length ? Math.round(totalToday / todayExp.length) : null,
      highest: high, lowest: low,
      latest: latest, totalPlaced: totalPlaced,
      currentTotal: currentTotal, gain: gain, gainPct: gainPct,
      balance: savingsBalance(),
    };
  }
  function averages() {
    const now = new Date();
    const monthKey = U.todayKey().slice(0, 7);
    const byMonth = {};
    let monthTotal = 0;
    d.tx.forEach(function (t) {
      if (t.type !== 'expense') return;
      const k = txKey(t).slice(0, 7);
      const v = uiValue(t.amount, t.currency, t.rate);
      byMonth[k] = (byMonth[k] || 0) + v;
      if (k === monthKey) monthTotal += v;
    });
    const daysElapsed = now.getDate();
    const avgDaily = Math.round(monthTotal / daysElapsed);
    const keys = [];
    for (let i = 11; i >= 0; i--) {
      const dt = new Date(now.getFullYear(), now.getMonth() - i, 1);
      keys.push(dt.getFullYear() + '-' + U.pad(dt.getMonth() + 1));
    }
    const withData = keys.filter(function (k) { return byMonth[k] > 0; });
    const daysInMonth = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate();
    const monthly = withData.length
      ? { value: Math.round(withData.reduce(function (a, k) { return a + byMonth[k]; }, 0) / withData.length), est: false }
      : { value: Math.round(avgDaily * daysInMonth), est: true };
    const enough = withData.length > 0 && withData[0] <= keys[0] || withData.length >= 12;
    const last12 = keys.reduce(function (a, k) { return a + (byMonth[k] || 0); }, 0);
    const yearly = enough ? { value: last12, est: false } : { value: Math.round(monthly.value * 12), est: true };
    return { daily: avgDaily, monthly: monthly, yearly: yearly };
  }
  function labelBreakdown() {
    const monthKey = U.todayKey().slice(0, 7);
    const by = {};
    d.tx.forEach(function (t) {
      if (t.type !== 'expense' || txKey(t).slice(0, 7) !== monthKey) return;
      const l = t.label || 'Other';
      by[l] = (by[l] || 0) + uiValue(t.amount, t.currency, t.rate);
    });
    return Object.keys(by).map(function (k) { return { label: k, value: by[k] }; }).sort(function (a, b) { return b.value - a.value; });
  }
  function insights() {
    const out = [];
    const uiCur = uiCurrency();
    const week = weekRange();
    const lastStart = U.addDays(week[0], -7);
    const lastEnd = U.addDays(week[0], -1);
    const thisWeek = sumUi(expensesOn(week[0], week[1]));
    const lastWeek = sumUi(expensesOn(lastStart, lastEnd));
    if (lastWeek > 0) {
      const pct = Math.round((Math.abs(thisWeek - lastWeek) / lastWeek) * 100);
      if (pct >= 1) out.push('You spent ' + pct + '% ' + (thisWeek < lastWeek ? 'less' : 'more') + ' than last week.');
      else out.push('Your spending is steady against last week.');
    } else if (thisWeek > 0) {
      out.push('You spent ' + fmtMoney(thisWeek, uiCur) + ' this week.');
    }
    const top = labelBreakdown()[0];
    if (top) out.push(top.label + ' is your top label this month (' + fmtMoney(top.value, uiCur) + ').');
    const monthKey = U.todayKey().slice(0, 7);
    let saved = 0;
    d.tx.forEach(function (t) {
      if (t.type !== 'savings' || txKey(t).slice(0, 7) !== monthKey) return;
      const v = uiValue(t.amount, t.currency, t.rate);
      saved += t.savingsKind === 'withdraw' ? -v : v;
    });
    if (saved > 0) out.push('You set aside ' + fmtMoney(saved, uiCur) + ' this month.');
    else if (saved < 0) out.push('You withdrew ' + fmtMoney(-saved, uiCur) + ' more than you saved this month.');
    return out.slice(0, 3);
  }

  /* --------------------------------- chart ---------------------------------- */
  function buckets(tf) {
    const now = new Date();
    if (tf === 'daily') {
      const sw = Number(d.settings.weekStart) === 0 ? 0 : 1;
      const today = U.todayKey();
      const diff = (U.parseKey(today).getDay() - sw + 7) % 7;
      const start = U.addDays(today, -diff + ui.weekOffset * 7);
      const keys = [], labels = [];
      for (let i = 0; i < 7; i++) {
        const k = U.addDays(start, i);
        keys.push(k);
        labels.push(U.WEEKDAYS_SHORT[U.parseKey(k).getDay()]);
      }
      return { keys: keys, labels: labels, title: U.fmtDate(start, 'month-day') + ' – ' + U.fmtDate(U.addDays(start, 6), 'month-day') };
    }
    if (tf === 'yearly') {
      let min = now.getFullYear(), max = now.getFullYear();
      d.tx.forEach(function (t) {
        const y = Number(String(t.at || '').slice(0, 4));
        if (y && y < min) min = y;
        if (y && y > max) max = y;
      });
      if (d.tx.length === 0) min = max;
      const keys = [], labels = [];
      for (let y = min; y <= max; y++) { keys.push(String(y)); labels.push(String(y)); }
      return { keys: keys, labels: labels, title: min === max ? String(min) : min + ' – ' + max };
    }
    const keys = [], labels = [];
    for (let i = 11; i >= 0; i--) {
      const dt = new Date(now.getFullYear(), now.getMonth() - i, 1);
      keys.push(dt.getFullYear() + '-' + U.pad(dt.getMonth() + 1));
      labels.push(U.MONTHS_SHORT[dt.getMonth()]);
    }
    return { keys: keys, labels: labels, title: 'Last 12 months' };
  }
  function bucketKey(t, tf) {
    const k = txKey(t);
    if (tf === 'monthly') return k.slice(0, 7);
    if (tf === 'yearly') return k.slice(0, 4);
    return k;
  }
  function bucketEnd(key, tf) {
    if (tf === 'monthly') {
      const parts = key.split('-').map(Number);
      return U.dateKey(new Date(parts[0], parts[1], 0));
    }
    if (tf === 'yearly') return key + '-12-31';
    return key;
  }
  function chartModel(tf, mode) {
    const b = buckets(tf);
    const n = b.keys.length;
    const values = { savings: new Array(n).fill(0), expenses: new Array(n).fill(0), assets: new Array(n).fill(0) };
    const index = {};
    b.keys.forEach(function (k, i) { index[k] = i; });
    if (mode === 'balance') {
      b.keys.forEach(function (k, i) {
        const end = bucketEnd(k, tf);
        let bal = 0;
        d.tx.forEach(function (t) {
          if (t.type !== 'savings' || txKey(t) > end) return;
          const v = uiValue(t.amount, t.currency, t.rate);
          bal += t.savingsKind === 'withdraw' ? -v : v;
        });
        values.savings[i] = bal;
        let assetValue = 0;
        (d.assets || []).forEach(function (a) {
          const ups = (a.valueUpdates || []).filter(function (u) { return String(u.at || '').slice(0, 10) <= end; });
          let v;
          if (ups.length) v = ups[ups.length - 1].value;
          else {
            v = 0;
            d.tx.forEach(function (t) { if (t.type === 'asset' && t.assetId === a.id && txKey(t) <= end) v += t.amount; });
          }
          assetValue += convert(v, a.currency, uiCurrency(), a.rate);
        });
        values.assets[i] = assetValue;
        values.expenses[i] = 0;
        d.tx.forEach(function (t) {
          if (t.type !== 'expense' || txKey(t) > end) return;
          const kk = bucketKey(t, tf);
          if (kk === k) values.expenses[i] += uiValue(t.amount, t.currency, t.rate);
        });
      });
      return { keys: b.keys, labels: b.labels, title: b.title, values: values };
    }
    d.tx.forEach(function (t) {
      const i = index[bucketKey(t, tf)];
      if (i == null) return;
      const v = uiValue(t.amount, t.currency, t.rate);
      if (t.type === 'expense') values.expenses[i] += v;
      else if (t.type === 'asset') values.assets[i] += v;
      else if (t.type === 'savings') values.savings[i] += (t.savingsKind === 'withdraw' ? -v : v);
    });
    return { keys: b.keys, labels: b.labels, title: b.title, values: values };
  }
  function niceScale(lo, hi) {
    if (lo === hi) hi = lo + 100;
    const raw = (hi - lo) / 4;
    const mag = Math.pow(10, Math.floor(Math.log10(Math.max(raw, 1))));
    const norm = raw / mag;
    const step = (norm <= 1 ? 1 : norm <= 2 ? 2 : norm <= 5 ? 5 : 10) * mag;
    const low = Math.floor(lo / step) * step;
    const high = Math.ceil(hi / step) * step;
    const ticks = [];
    for (let v = low; v <= high + step / 2; v += step) ticks.push(Math.round(v));
    return { low: low, high: high, ticks: ticks };
  }
  function compactMoney(minor) {
    const v = minor / 100;
    const a = Math.abs(v);
    let txt;
    if (a >= 1000000) txt = (v / 1000000).toFixed(1).replace(/\.0$/, '') + 'M';
    else if (a >= 1000) txt = (v / 1000).toFixed(1).replace(/\.0$/, '') + 'k';
    else txt = String(Math.round(v * 100) / 100);
    return (v < 0 ? '-' : '') + CUR[uiCurrency()].sym + txt;
  }
  function marker(shape, x, y, color) {
    if (shape === 'square') return '<rect x="' + (x - 3.2).toFixed(1) + '" y="' + (y - 3.2).toFixed(1) + '" width="6.4" height="6.4" fill="' + color + '"/>';
    if (shape === 'triangle') return '<path d="M' + x.toFixed(1) + ' ' + (y - 4.2).toFixed(1) + 'L' + (x + 4).toFixed(1) + ' ' + (y + 3).toFixed(1) + 'L' + (x - 4).toFixed(1) + ' ' + (y + 3).toFixed(1) + 'Z" fill="' + color + '"/>';
    return '<circle cx="' + x.toFixed(1) + '" cy="' + y.toFixed(1) + '" r="3.4" fill="' + color + '"/>';
  }
  function chartSvg(model) {
    const W = 640, H = 210, pad = { l: 52, r: 14, t: 14, b: 26 };
    const n = model.keys.length;
    const hidden = d.settings.ui.hiddenSeries || {};
    const visible = SERIES.filter(function (s) { return !hidden[s.key]; });
    let lo = 0, hi = 0;
    visible.forEach(function (s) {
      model.values[s.key].forEach(function (v) { if (v > hi) hi = v; if (v < lo) lo = v; });
    });
    const scale = niceScale(lo, hi);
    const innerW = W - pad.l - pad.r;
    const innerH = H - pad.t - pad.b;
    const px = function (i) { return n === 1 ? pad.l + innerW / 2 : pad.l + (i / (n - 1)) * innerW; };
    const py = function (v) { return pad.t + innerH - ((v - scale.low) / (scale.high - scale.low || 1)) * innerH; };
    let svg = '<svg class="chart cash-chart" viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="Chart: savings, expenses and assets">';
    scale.ticks.forEach(function (v) {
      const y = py(v);
      svg += '<line class="grid-line" x1="' + pad.l + '" x2="' + (W - pad.r) + '" y1="' + y.toFixed(1) + '" y2="' + y.toFixed(1) + '"/>';
      svg += '<text x="' + (pad.l - 6) + '" y="' + (y + 3).toFixed(1) + '" text-anchor="end">' + esc(compactMoney(v)) + '</text>';
    });
    const labelEvery = n > 16 ? Math.ceil(n / 10) : (n > 12 ? 2 : 1);
    model.labels.forEach(function (label, i) {
      if (i % labelEvery !== 0 && i !== n - 1) return;
      svg += '<text x="' + px(i).toFixed(1) + '" y="' + (H - 8) + '" text-anchor="middle">' + esc(label) + '</text>';
    });
    visible.forEach(function (s) {
      const vals = model.values[s.key];
      const path = vals.map(function (v, i) { return (i ? 'L' : 'M') + px(i).toFixed(1) + ' ' + py(v).toFixed(1); }).join(' ');
      svg += '<path d="' + path + '" fill="none" stroke="' + s.color + '" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/>';
      vals.forEach(function (v, i) {
        svg += marker(s.shape, px(i), py(v), s.color);
      });
    });
    const slot = n > 1 ? innerW / (n - 1) : innerW;
    for (let i = 0; i < n; i++) {
      let x0 = n > 1 ? px(i) - slot / 2 : pad.l;
      let x1 = n > 1 ? px(i) + slot / 2 : W - pad.r;
      x0 = Math.max(pad.l - 6, x0); x1 = Math.min(W - pad.r + 4, x1);
      let title = model.keys[i] + ' · ' + model.title;
      visible.forEach(function (s) { title += ' · ' + s.label + ' ' + fmtMoney(model.values[s.key][i], uiCurrency()); });
      svg += '<rect class="cash-hit" data-cash-idx="' + i + '" x="' + x0.toFixed(1) + '" y="' + pad.t + '" width="' + Math.max(2, x1 - x0).toFixed(1) + '" height="' + innerH + '" fill="transparent"><title>' + esc(title) + '</title></rect>';
    }
    svg += '</svg>';
    return svg;
  }
  function chartReadout(model) {
    const hidden = d.settings.ui.hiddenSeries || {};
    const visible = SERIES.filter(function (s) { return !hidden[s.key]; });
    const i = ui.chartIndex;
    if (i == null || i < 0 || i >= model.keys.length) return '<p class="cash-readout hint">Tap a column for exact values.</p>';
    return '<p class="cash-readout"><b>' + esc(model.keys[i]) + '</b>' + visible.map(function (s) {
      return '<span><i class="cash-dot" style="background:' + s.color + '"></i>' + s.label + ' ' + fmtMoney(model.values[s.key][i], uiCurrency()) + '</span>';
    }).join('') + '</p>';
  }
  function chartCardHtml() {
    const s = d.settings;
    const tf = s.ui.chartTf || 'monthly';
    const mode = s.ui.chartMode === 'balance' ? 'balance' : 'activity';
    const model = chartModel(tf, mode);
    const hidden = s.ui.hiddenSeries || {};
    const noData = d.tx.length === 0;
    return '<section class="card cash-chart-card" data-cash-chartcard>' +
      '<div class="cash-chart-head">' +
        '<div><div class="card-title">Chart</div><p class="tiny muted cash-chart-title">' + esc(model.title) + '</p></div>' +
        '<div class="cash-seg" role="group" aria-label="Chart timeframe">' +
          [['daily', 'Daily'], ['monthly', 'Monthly'], ['yearly', 'Yearly']].map(function (o) {
            return '<button type="button" class="cash-seg-btn' + (tf === o[0] ? ' on' : '') + '" data-cash-tf="' + o[0] + '" aria-pressed="' + (tf === o[0]) + '">' + o[1] + '</button>';
          }).join('') +
        '</div>' +
      '</div>' +
      '<div class="cash-chart-tools">' +
        (tf === 'daily'
          ? '<div class="cash-week-nav"><button type="button" class="icon-btn" data-cash-week="-1" aria-label="Previous week">' + PH.icon('chevron-left', 'ico-sm') + '</button>' +
            '<span class="tiny mono">' + (ui.weekOffset === 0 ? 'This week' : esc(model.title)) + '</span>' +
            '<button type="button" class="icon-btn" data-cash-week="1" aria-label="Next week">' + PH.icon('chevron-right', 'ico-sm') + '</button></div>'
          : '<span></span>') +
        '<div class="cash-seg" role="group" aria-label="Chart mode">' +
          '<button type="button" class="cash-seg-btn' + (mode === 'activity' ? ' on' : '') + '" data-cash-mode="activity" aria-pressed="' + (mode === 'activity') + '">Activity</button>' +
          '<button type="button" class="cash-seg-btn' + (mode === 'balance' ? ' on' : '') + '" data-cash-mode="balance" aria-pressed="' + (mode === 'balance') + '">Balance</button>' +
        '</div>' +
      '</div>' +
      (noData
        ? '<div class="cash-empty">' + PH.icon('wallet') + '<strong>Nothing to chart yet</strong><p>Add an expense, savings deposit or asset and it shows up here.</p></div>'
        : chartSvg(model)) +
      '<div class="cash-legend" role="group" aria-label="Chart series">' + SERIES.map(function (s2) {
        const off = !!hidden[s2.key];
        const shape = s2.shape === 'circle' ? '●' : s2.shape === 'square' ? '■' : '▲';
        return '<button type="button" class="cash-legend-btn' + (off ? ' off' : '') + '" data-cash-series="' + s2.key + '" aria-pressed="' + !off + '" style="--c:' + s2.color + '"><i aria-hidden="true">' + shape + '</i>' + s2.label + '</button>';
      }).join('') + '</div>' +
      (noData ? '' : chartReadout(model)) +
    '</section>';
  }

  /* ------------------------------- entry form ------------------------------- */
  function entryFormHtml(opts) {
    const o = opts || {};
    const s = d.settings;
    const type = o.type || 'expense';
    const pre = o.prefill || {};
    const currency = pre.currency || s.uiCurrency;
    const label = pre.label || '';
    const savingsKind = pre.savingsKind || 'deposit';
    const kinds = [['expense', 'Expense'], ['savings', 'Savings'], ['asset', 'Asset']].concat(s.income ? [['income', 'Income']] : []);
    const buttons = o.buttons || 'panel';
    const when = pre.at || nowLocalInput();
    const name = pre.name || '';
    const assetName = pre.assetName || '';
    const assetType = pre.assetType || 'Stock';
    const goalId = pre.goalId || '';
    const also = !!pre.alsoExpense;
    const editMode = o.mode === 'edit';
    const disabled = editMode ? ' disabled' : '';
    return '<form class="cash-form" data-cash-form autocomplete="off" novalidate>' +
      '<div class="cash-seg cash-type-seg" role="radiogroup" aria-label="Entry type">' + kinds.map(function (k) {
        return '<button type="button" class="cash-seg-btn' + (k[0] === type ? ' on' : '') + '" data-f-type="' + k[0] + '" role="radio" aria-checked="' + (k[0] === type) + '"' + (editMode ? ' disabled' : '') + '>' + k[1] + '</button>';
      }).join('') + '</div>' +
      '<div class="cash-amt-row">' +
        '<div class="cash-cur-toggle" role="group" aria-label="Currency">' +
          ['PHP', 'USD'].map(function (c) {
            return '<button type="button" class="cash-seg-btn' + (c === currency ? ' on' : '') + '" data-f-cur="' + c + '" aria-pressed="' + (c === currency) + '"' + (editMode ? ' disabled' : '') + '>' + CUR[c].sym + ' ' + c + '</button>';
          }).join('') +
        '</div>' +
        '<div class="cash-amt-field"><span data-f-sym>' + CUR[currency].sym + '</span>' +
          '<input class="input" data-f="amount" inputmode="decimal" placeholder="0.00" autocomplete="off" aria-label="Amount" value="' + esc(pre.amount || '') + '" autofocus></div>' +
      '</div>' +
      '<div class="cash-group" data-group="expense"' + (type === 'expense' ? '' : ' hidden') + '>' +
        '<div class="field"><label>Name <span class="tiny muted">(optional)</span></label><input class="input" data-f="name" maxlength="60" placeholder="Grocery, rent…" value="' + esc(name) + '"></div>' +
        '<div class="field"><label>Label</label><div class="cash-label-chips">' + s.labels.map(function (l) {
          return '<button type="button" class="cash-chip-btn' + (l === label ? ' on' : '') + '" data-f-label="' + esc(l) + '" aria-pressed="' + (l === label) + '">' + esc(l) + '</button>';
        }).join('') + '</div></div>' +
      '</div>' +
      '<div class="cash-group" data-group="income"' + (type === 'income' ? '' : ' hidden') + '>' +
        '<div class="field"><label>Source <span class="tiny muted">(optional)</span></label><input class="input" data-f="name" maxlength="60" placeholder="Salary, gift…" value="' + esc(name) + '"></div>' +
      '</div>' +
      '<div class="cash-group" data-group="savings"' + (type === 'savings' ? '' : ' hidden') + '>' +
        '<div class="cash-seg cash-kind-seg" role="radiogroup" aria-label="Savings action">' +
          '<button type="button" class="cash-seg-btn' + (savingsKind === 'deposit' ? ' on' : '') + '" data-f-kind="deposit" role="radio" aria-checked="' + (savingsKind === 'deposit') + '">Deposit</button>' +
          '<button type="button" class="cash-seg-btn' + (savingsKind === 'withdraw' ? ' on' : '') + '" data-f-kind="withdraw" role="radio" aria-checked="' + (savingsKind === 'withdraw') + '">Withdraw</button>' +
        '</div>' +
        '<div class="field"><label>Goal <span class="tiny muted">(optional)</span></label><select class="input" data-f="goal"><option value="">No goal</option>' +
          (d.goals || []).map(function (g) { return '<option value="' + esc(g.id) + '"' + (g.id === goalId ? ' selected' : '') + '>' + esc(g.name) + '</option>'; }).join('') +
        '</select></div>' +
        '<label class="cash-check" data-f-also-wrap' + (savingsKind === 'withdraw' ? '' : ' hidden') + '><input type="checkbox" data-f="also"' + (also ? ' checked' : '') + '><span>Also log as expense</span></label>' +
        '<div class="field"><label>Name <span class="tiny muted">(optional)</span></label><input class="input" data-f="name" maxlength="60" placeholder="Laptop fund…" value="' + esc(name) + '"></div>' +
      '</div>' +
      '<div class="cash-group" data-group="asset"' + (type === 'asset' ? '' : ' hidden') + '>' +
        '<div class="field"><label>Asset name</label><input class="input" data-f="assetName" maxlength="40" placeholder="AAPL, BTC…" value="' + esc(assetName) + '"' + disabled + '></div>' +
        '<div class="field"><label>Asset type</label><select class="input" data-f="assetType"' + disabled + '>' + ASSET_TYPES.map(function (t) { return '<option' + (t === assetType ? ' selected' : '') + '>' + t + '</option>'; }).join('') + '</select></div>' +
        '<p class="hint" data-f-asset-hint hidden></p>' +
      '</div>' +
      '<div class="field"><label>When</label><input class="input" type="datetime-local" data-f="when" value="' + esc(when) + '"></div>' +
      '<p class="cash-form-err" data-f-err hidden></p>' +
      (buttons === 'panel'
        ? '<button type="button" class="btn primary block" data-f-submit="panel">Add entry</button>'
        : buttons === 'edit'
          ? '<div class="cash-form-actions"><button type="button" class="btn outline" data-f-cancel>Cancel</button><button type="button" class="btn primary" data-f-submit="edit">Save changes</button></div>'
          : '<div class="cash-form-actions"><button type="button" class="btn primary" data-f-submit="close">Add and close</button><button type="button" class="btn outline" data-f-submit="another">Add another</button></div>') +
    '</form>';
  }
  function bindQuickAdd(root, opts) {
    const o = opts || {};
    const form = root.matches && root.matches('[data-cash-form]') ? root : root.querySelector('[data-cash-form]');
    if (!form) return;
    let type = o.type || 'expense';
    let currency = (o.prefill && o.prefill.currency) || d.settings.uiCurrency;
    let label = (o.prefill && o.prefill.label) || '';
    let savingsKind = (o.prefill && o.prefill.savingsKind) || 'deposit';
    let busy = false;
    const errEl = form.querySelector('[data-f-err]');
    const amountInput = form.querySelector('[data-f="amount"]');
    const setName = function () { form.querySelector('[data-f-sym]').textContent = CUR[currency].sym; };
    const setError = function (msg) {
      if (!errEl) return;
      if (!msg) { errEl.hidden = true; errEl.textContent = ''; return; }
      errEl.hidden = false; errEl.textContent = msg;
    };
    const groups = form.querySelectorAll('[data-group]');
    const showGroup = function () {
      groups.forEach(function (g) { g.hidden = g.dataset.group !== type; });
    };
    const setCurrency = function (cur) {
      currency = cur;
      form.querySelectorAll('[data-f-cur]').forEach(function (b) { b.classList.toggle('on', b.dataset.fCur === cur); b.setAttribute('aria-pressed', String(b.dataset.fCur === cur)); });
      setName();
    };
    const assetHint = function () {
      const hint = form.querySelector('[data-f-asset-hint]');
      const nameInput = form.querySelector('[data-f="assetName"]');
      if (!hint || !nameInput || type !== 'asset') return;
      const name = nameInput.value.trim().toLowerCase();
      const existing = name && (d.assets || []).find(function (a) { return !a.closedAt && a.name.toLowerCase() === name; });
      if (existing) {
        hint.hidden = false;
        hint.textContent = existing.name + ' exists (' + existing.type + '). This amount adds to it.';
        setCurrency(existing.currency);
        const sel = form.querySelector('[data-f="assetType"]');
        if (sel) sel.value = existing.type;
      } else hint.hidden = true;
    };
    form.addEventListener('click', function (e) {
      const typeBtn = e.target.closest('[data-f-type]');
      if (typeBtn && !typeBtn.disabled) {
        type = typeBtn.dataset.fType;
        form.querySelectorAll('[data-f-type]').forEach(function (b) { const on = b.dataset.fType === type; b.classList.toggle('on', on); b.setAttribute('aria-checked', String(on)); });
        showGroup(); setError(''); assetHint();
        return;
      }
      const curBtn = e.target.closest('[data-f-cur]');
      if (curBtn && !curBtn.disabled) { setCurrency(curBtn.dataset.fCur); return; }
      const labelBtn = e.target.closest('[data-f-label]');
      if (labelBtn) {
        label = label === labelBtn.dataset.fLabel ? '' : labelBtn.dataset.fLabel;
        form.querySelectorAll('[data-f-label]').forEach(function (b) { const on = b.dataset.fLabel === label; b.classList.toggle('on', on); b.setAttribute('aria-pressed', String(on)); });
        return;
      }
      const kindBtn = e.target.closest('[data-f-kind]');
      if (kindBtn) {
        savingsKind = kindBtn.dataset.fKind;
        form.querySelectorAll('[data-f-kind]').forEach(function (b) { const on = b.dataset.fKind === savingsKind; b.classList.toggle('on', on); b.setAttribute('aria-checked', String(on)); });
        const wrap = form.querySelector('[data-f-also-wrap]');
        if (wrap) wrap.hidden = savingsKind !== 'withdraw';
        return;
      }
      if (e.target.closest('[data-f-cancel]')) {
        if (o.entry) PH.ui.closeModal(o.entry);
        return;
      }
      const submitBtn = e.target.closest('[data-f-submit]');
      if (submitBtn) {
        if (busy) return;
        busy = true;
        submit(submitBtn.dataset.fSubmit).then(function () { busy = false; }, function () { busy = false; });
      }
    });
    form.addEventListener('input', function (e) {
      if (e.target.matches('[data-f="assetName"]')) assetHint();
      if (e.target.matches('[data-f="amount"]')) setError('');
    });
    /* Enter in a field must never reload the page with a form submit. */
    form.addEventListener('submit', function (e) { e.preventDefault(); });
    function readValues() {
      setError('');
      const amountRes = parseAmount(amountInput.value, false);
      if (amountRes.error) { setError(amountRes.error); amountInput.focus(); return null; }
      const whenVal = (form.querySelector('[data-f="when"]').value || '').slice(0, 16);
      const at = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(whenVal) ? whenVal : nowLocalInput();
      const nameInput = form.querySelector('.cash-group:not([hidden]) [data-f="name"]');
      const nameVal = nameInput ? nameInput.value.trim() : '';
      const rate = rateNow();
      if (type === 'expense') return { type: 'expense', amount: amountRes.minor, currency: currency, rate: rate, name: nameVal, label: label, at: at };
      if (type === 'income') return { type: 'income', amount: amountRes.minor, currency: currency, rate: rate, name: nameVal, at: at };
      if (type === 'savings') {
        const balance = savingsBalance(o.editId);
        if (savingsKind === 'withdraw') {
          const need = uiValue(amountRes.minor, currency, rate);
          if (o.editId) {
            const orig = d.tx.find(function (t) { return t.id === o.editId; });
            const wasWithdraw = orig && orig.type === 'savings' && orig.savingsKind === 'withdraw';
            const available = balance + (wasWithdraw ? uiValue(orig.amount, orig.currency, orig.rate) : 0);
            if (need > available) { setError('You only have ' + fmtMoney(available, uiCurrency()) + ' available.'); amountInput.focus(); return null; }
          } else if (need > balance) { setError('You only have ' + fmtMoney(balance, uiCurrency()) + ' available.'); amountInput.focus(); return null; }
        }
        const goalSel = form.querySelector('[data-f="goal"]');
        const alsoBox = form.querySelector('[data-f="also"]');
        return {
          type: 'savings', amount: amountRes.minor, currency: currency, rate: rate, name: nameVal, at: at,
          savingsKind: savingsKind, goalId: goalSel ? goalSel.value || null : null,
          alsoExpense: savingsKind === 'withdraw' && !!(alsoBox && alsoBox.checked),
        };
      }
      /* asset */
      let asset = o.editId ? assetById((d.tx.find(function (t) { return t.id === o.editId; }) || {}).assetId) : null;
      let assetNameVal = asset ? asset.name : form.querySelector('[data-f="assetName"]').value.trim();
      if (!assetNameVal) { setError('Name the asset (for example AAPL or BTC).'); return null; }
      if (!asset) {
        asset = (d.assets || []).find(function (a) { return !a.closedAt && a.name.toLowerCase() === assetNameVal.toLowerCase(); });
      }
      if (asset) currency = asset.currency;
      const typeSel = form.querySelector('[data-f="assetType"]');
      return {
        type: 'asset', amount: amountRes.minor, currency: currency, rate: rate, at: at,
        assetName: asset ? asset.name : assetNameVal, assetType: asset ? asset.type : (typeSel ? typeSel.value : 'Other'),
      };
    }
    async function submit(how) {
      const payload = readValues();
      if (!payload) return;
      if (o.mode !== 'edit' && !o.editId) {
        const whenMs = new Date(payload.at).getTime();
        if (Number.isFinite(whenMs) && whenMs > Date.now() + 60000) {
          const ok = await PH.ui.confirm({ title: 'Save a future entry?', message: 'This date is in the future. Recurring entries can be scheduled ahead; single entries are usually logged when they happen.', confirmLabel: 'Save anyway' });
          if (!ok) return;
        }
      }
      saveEntry(payload, o.editId || null);
      PH.store.addInteraction(1);
      if (o.mode === 'edit' || o.editId) {
        if (o.entry) PH.ui.closeModal(o.entry);
        if (o.onSaved) o.onSaved();
        return;
      }
      if (how === 'panel') PH.ui.toast('Entry added', 'ok');
      if (how === 'close') {
        if (o.entry) PH.ui.closeModal(o.entry);
        PH.ui.toast('Entry added', 'ok');
      }
      if (how === 'another') {
        const amt = form.querySelector('[data-f="amount"]');
        if (amt) { amt.value = ''; amt.focus(); }
        form.querySelectorAll('[data-f="name"]').forEach(function (i) { i.value = ''; });
        const aName = form.querySelector('[data-f="assetName"]');
        if (aName) { aName.value = ''; assetHint(); }
        setError('');
      }
      if (how === 'close' || how === 'another') {
        const amt2 = form.querySelector('[data-f="amount"]');
        if (how === 'another' && amt2) amt2.focus();
      }
      /* panel keeps its values cleared for the next entry */
      if (how === 'panel') {
        const amt3 = form.querySelector('[data-f="amount"]');
        if (amt3) amt3.value = '';
        form.querySelectorAll('[data-f="name"]').forEach(function (i) { i.value = ''; });
      }
      if (o.onSaved) o.onSaved();
    }
    showGroup();
    setName();
    assetHint();
  }

  /* -------------------------------- mutations -------------------------------- */
  function addLinkedExpense(tx) {
    const linked = {
      id: U.uid('tx'), type: 'expense', amount: tx.amount, currency: tx.currency, rate: tx.rate,
      name: tx.name || 'Savings withdrawal', label: 'Other', at: tx.at,
      createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(), linkId: tx.id,
    };
    d.tx.push(linked);
    return linked;
  }
  function saveEntry(payload, editId) {
    const now = new Date().toISOString();
    if (editId) {
      const tx = d.tx.find(function (t) { return t.id === editId; });
      if (!tx) return null;
      if (tx.type === 'savings') {
        Object.assign(tx, {
          amount: payload.amount, currency: payload.currency, rate: payload.rate, name: payload.name, at: payload.at,
          savingsKind: payload.savingsKind, goalId: payload.goalId, alsoExpense: payload.alsoExpense, updatedAt: now,
        });
        let linked = tx.linkedExpenseId ? d.tx.find(function (t) { return t.id === tx.linkedExpenseId; }) : null;
        if (payload.alsoExpense) {
          if (!linked) { linked = addLinkedExpense(tx); tx.linkedExpenseId = linked.id; }
          else { linked.amount = tx.amount; linked.currency = tx.currency; linked.rate = tx.rate; linked.at = tx.at; linked.name = tx.name || 'Savings withdrawal'; linked.updatedAt = now; }
        } else if (linked) {
          d.tx = d.tx.filter(function (t) { return t.id !== linked.id; });
          tx.linkedExpenseId = null;
        }
      } else if (tx.type === 'asset') {
        Object.assign(tx, { amount: payload.amount, currency: payload.currency, rate: payload.rate, at: payload.at, updatedAt: now });
        const asset = assetById(tx.assetId);
        if (asset) asset.rate = payload.rate;
      } else {
        Object.assign(tx, payload, { updatedAt: now });
      }
      touch();
      repaint();
      return tx;
    }
    const tx = Object.assign({ id: U.uid('tx'), createdAt: now, updatedAt: now }, payload);
    if (tx.type === 'asset') {
      let asset = (d.assets || []).find(function (a) { return !a.closedAt && a.name.toLowerCase() === String(payload.assetName || '').trim().toLowerCase(); });
      if (!asset) {
        asset = { id: U.uid('asset'), name: String(payload.assetName).trim(), type: payload.assetType || 'Other', currency: tx.currency, rate: tx.rate, valueUpdates: [], createdAt: now };
        d.assets.push(asset);
      }
      asset.currency = tx.currency;
      asset.rate = tx.rate;
      tx.assetId = asset.id;
      tx.name = asset.name;
      delete tx.assetName;
      delete tx.assetType;
    }
    d.tx.push(tx);
    if (tx.type === 'savings' && tx.savingsKind === 'withdraw' && tx.alsoExpense) {
      const linked = addLinkedExpense(tx);
      tx.linkedExpenseId = linked.id;
    }
    markHabitToday();
    touch();
    repaint();
    return tx;
  }
  function snapshot() {
    return JSON.stringify({ tx: d.tx, assets: d.assets, goals: d.goals, recurring: d.recurring, noSpend: d.noSpend });
  }
  function restoreSnap(snap) {
    const o = JSON.parse(snap);
    d.tx = o.tx; d.assets = o.assets; d.goals = o.goals; d.recurring = o.recurring; d.noSpend = o.noSpend;
    touch();
    repaint();
  }
  function hideUndo() {
    clearTimeout(undoTimer);
    if (undoEl) { undoEl.remove(); undoEl = null; }
  }
  function showUndo(message, snap) {
    hideUndo();
    undoEl = document.createElement('div');
    undoEl.className = 'cash-undo';
    undoEl.innerHTML = '<span>' + esc(message) + '</span><button type="button" class="btn sm primary" data-cash-undo>Undo</button>';
    document.body.appendChild(undoEl);
    undoEl.querySelector('[data-cash-undo]').onclick = function () {
      restoreSnap(snap);
      hideUndo();
      PH.ui.toast('Restored', 'ok');
    };
    undoTimer = setTimeout(hideUndo, 8000);
  }
  async function removeEntry(id) {
    const tx = d.tx.find(function (t) { return t.id === id; });
    if (!tx) return;
    let detail = '';
    if (tx.type === 'asset') {
      const asset = assetById(tx.assetId);
      const others = d.tx.filter(function (t) { return t.type === 'asset' && t.assetId === tx.assetId && t.id !== id; });
      if (!others.length) detail = 'This is the last placement of ' + (asset ? asset.name : 'this asset') + ', so the asset and its value history are removed too.';
      else detail = 'The asset stays with its other deposits.';
    } else if (tx.type === 'savings' && tx.linkedExpenseId) {
      detail = 'The linked expense is removed with it.';
    }
    const ok = await PH.ui.confirm({ title: 'Delete this entry?', message: txName(tx) + ' · ' + amountText(tx), detail: detail, confirmLabel: 'Delete', danger: true });
    if (!ok) return;
    const snap = snapshot();
    const name = txName(tx);
    if (tx.type === 'savings' && tx.linkedExpenseId) d.tx = d.tx.filter(function (t) { return t.id !== tx.linkedExpenseId; });
    d.tx = d.tx.filter(function (t) { return t.id !== id; });
    if (tx.type === 'asset') {
      const others = d.tx.filter(function (t) { return t.type === 'asset' && t.assetId === tx.assetId; });
      if (!others.length) d.assets = d.assets.filter(function (a) { return a.id !== tx.assetId; });
    }
    touch();
    repaint();
    showUndo('Deleted ' + name, snap);
  }
  function prefillFromTx(tx) {
    const asset = assetByTx(tx);
    return {
      type: tx.type, amount: minorToInput(tx.amount), currency: tx.currency,
      name: tx.type === 'asset' ? tx.name : (tx.name || ''), label: tx.label || '',
      savingsKind: tx.savingsKind || 'deposit', goalId: tx.goalId || '', alsoExpense: !!tx.alsoExpense,
      assetName: asset ? asset.name : '', assetType: asset ? asset.type : 'Stock',
      at: nowLocalInput(),
    };
  }

  /* ---------------------------------- modals --------------------------------- */
  function openAddSheet(type, prefill, title) {
    const opts = { type: type || 'expense', prefill: prefill || {}, mode: 'add', buttons: 'sheet', entry: null };
    const modal = PH.ui.openModal({
      title: title || 'Quick Add',
      subtitle: title ? '' : 'Amount first. Log it in two taps.',
      size: 'cash-sheet',
      persistent: true,
      body: entryFormHtml(opts),
      onMount: function (el, entry) {
        opts.entry = entry;
        bindQuickAdd(el, opts);
        setTimeout(function () {
          const amount = el.querySelector('[data-f="amount"]');
          if (amount) { try { amount.focus(); } catch (e) { /* ignore */ } }
        }, 60);
      },
    });
    return modal;
  }
  function openEditModal(tx) {
    const asset = assetByTx(tx);
    const opts = { type: tx.type, prefill: prefillFromTx(tx), mode: 'edit', buttons: 'edit', editId: tx.id, entry: null };
    opts.prefill.at = String(tx.at || '').slice(0, 16);
    PH.ui.openModal({
      title: 'Edit ' + (TYPE_NAME[tx.type] || 'entry').toLowerCase(),
      subtitle: txName(tx),
      size: 'cash-sheet',
      persistent: true,
      body: entryFormHtml(opts),
      onMount: function (el, entry) {
        opts.entry = entry;
        bindQuickAdd(el, opts);
        void asset;
      },
    });
  }
  function openTxMenu(id) {
    const tx = d.tx.find(function (t) { return t.id === id; });
    if (!tx) return;
    const asset = assetByTx(tx);
    const items = [
      { act: 'edit', label: 'Edit', icon: 'pencil' },
      { act: 'dup', label: 'Duplicate', icon: 'note' },
    ];
    if (tx.type === 'asset' && asset) {
      if (!asset.closedAt) {
        items.push({ act: 'value', label: 'Update value', icon: 'refresh' });
        items.push({ act: 'close', label: 'Close position', icon: 'stop' });
      }
    }
    items.push({ act: 'delete', label: 'Delete', icon: 'trash', danger: true });
    const modal = PH.ui.openModal({
      title: txName(tx),
      subtitle: amountText(tx) + ' · ' + U.fmtDate(txKey(tx), 'month-day-year') + ' ' + U.timeLabel(tx.at),
      size: 'small',
      body: '<div class="cash-menu">' + items.map(function (it) {
        return '<button type="button" class="cash-menu-btn' + (it.danger ? ' danger' : '') + '" data-cash-menu-act="' + it.act + '">' + PH.icon(it.icon, 'ico-sm') + '<span>' + it.label + '</span></button>';
      }).join('') + '</div>',
      onMount: function (el, entry) {
        el.querySelectorAll('[data-cash-menu-act]').forEach(function (btn) {
          btn.onclick = function () {
            PH.ui.closeModal(entry);
            const act = btn.dataset.cashMenuAct;
            if (act === 'edit') openEditModal(tx);
            else if (act === 'dup') { openAddSheet(tx.type, prefillFromTx(tx), 'Duplicate entry'); }
            else if (act === 'delete') removeEntry(tx.id);
            else if (act === 'value') openUpdateValue(tx.assetId);
            else if (act === 'close') openClosePosition(tx.assetId);
          };
        });
      },
    });
    return modal;
  }
  function openUpdateValue(assetId) {
    const asset = assetById(assetId);
    if (!asset) return;
    const cur = assetCurrent(asset);
    PH.ui.openModal({
      title: 'Update value',
      subtitle: asset.name + ' · Deposited ' + fmtMoney(placementSum(asset.id), asset.currency),
      size: 'small',
      body: '<div class="field"><label for="cash-uv">Current value (' + asset.currency + ')</label>' +
        '<div class="cash-amt-field"><span>' + CUR[asset.currency].sym + '</span><input class="input" id="cash-uv" inputmode="decimal" value="' + minorToInput(cur) + '" autofocus></div></div>' +
        '<p class="cash-form-err" id="cash-uv-err" hidden></p>' +
        '<p class="hint">Set 0 for a total loss. Values are entered by hand; there is no live price.</p>',
      actions: [
        { label: 'Cancel', kind: 'ghost' },
        {
          label: 'Save value', kind: 'primary',
          onClick: function (el) {
            const res = parseAmount(el.querySelector('#cash-uv').value, true);
            const err = el.querySelector('#cash-uv-err');
            if (res.error) { err.hidden = false; err.textContent = res.error; return false; }
            asset.valueUpdates = asset.valueUpdates || [];
            asset.valueUpdates.push({ id: U.uid('vu'), value: res.minor, at: new Date().toISOString() });
            touch();
            repaint();
            PH.ui.toast('Value updated', 'ok');
          },
        },
      ],
    });
  }
  function openClosePosition(assetId) {
    const asset = assetById(assetId);
    if (!asset) return;
    const cur = assetCurrent(asset);
    const deposited = placementSum(asset.id);
    PH.ui.openModal({
      title: 'Close position',
      subtitle: asset.name + ' · ' + asset.type,
      size: 'small',
      body: '<p class="modal-note">Deposited ' + fmtMoney(deposited, asset.currency) + ' · Current value <b>' + fmtMoney(cur, asset.currency) + '</b>. Closing ends this asset; its history stays in the list.</p>' +
        '<label class="cash-check mt-3"><input type="checkbox" id="cash-close-to-savings"><span>Send the proceeds to Savings</span></label>' +
        '<p class="hint">The current value is added as a Savings deposit today.</p>',
      actions: [
        { label: 'Cancel', kind: 'ghost' },
        {
          label: 'Close position', kind: 'primary',
          onClick: function (el) {
            const toSavings = el.querySelector('#cash-close-to-savings').checked;
            const now = new Date().toISOString();
            asset.closedAt = now;
            asset.closedValue = cur;
            if (toSavings && cur > 0) {
              d.tx.push({
                id: U.uid('tx'), type: 'savings', amount: cur, currency: asset.currency, rate: rateNow(),
                name: asset.name + ' proceeds', at: nowLocalInput(), savingsKind: 'deposit', goalId: null, alsoExpense: false,
                createdAt: now, updatedAt: now,
              });
            }
            touch();
            repaint();
            PH.ui.toast(toSavings && cur > 0 ? 'Position closed and proceeds sent to Savings' : 'Position closed', 'ok');
          },
        },
      ],
    });
  }
  function openGoalModal(goal) {
    const editing = !!goal;
    const g = goal || { name: '', target: 0, currency: uiCurrency(), deadline: '' };
    const actions = [{ label: 'Cancel', kind: 'ghost' }];
    if (editing) actions.push({ label: 'Delete', kind: 'ghost', onClick: function () { deleteGoal(goal); } });
    actions.push({
      label: editing ? 'Save goal' : 'Add goal', kind: 'primary',
      onClick: function (el) {
        const name = el.querySelector('#cash-goal-name').value.trim();
        const targetRes = parseAmount(el.querySelector('#cash-goal-target').value, false);
        const err = el.querySelector('#cash-goal-err');
        if (!name) { err.hidden = false; err.textContent = 'Name the goal.'; return false; }
        if (targetRes.error) { err.hidden = false; err.textContent = targetRes.error; return false; }
        const deadline = el.querySelector('#cash-goal-deadline').value || '';
        if (editing) {
          goal.name = name; goal.target = targetRes.minor; goal.currency = uiCurrency(); goal.deadline = deadline;
        } else {
          d.goals.push({ id: U.uid('goal'), name: name, target: targetRes.minor, currency: uiCurrency(), deadline: deadline, createdAt: new Date().toISOString() });
        }
        touch();
        repaint();
        PH.ui.toast(editing ? 'Goal saved' : 'Goal added', 'ok');
      },
    });
    return PH.ui.openModal({
      title: editing ? 'Edit goal' : 'New savings goal',
      subtitle: 'Deposits linked to this goal fill the ring.',
      size: 'small',
      body: '<div class="field"><label for="cash-goal-name">Goal name</label><input class="input" id="cash-goal-name" maxlength="50" placeholder="Laptop, emergency fund…" value="' + esc(g.name) + '" autofocus></div>' +
        '<div class="field"><label for="cash-goal-target">Target amount (' + uiCurrency() + ')</label><div class="cash-amt-field"><span>' + CUR[uiCurrency()].sym + '</span><input class="input" id="cash-goal-target" inputmode="decimal" placeholder="0.00" value="' + (g.target ? minorToInput(convert(g.target, g.currency, uiCurrency(), rateNow())) : '') + '"></div></div>' +
        '<div class="field"><label for="cash-goal-deadline">Deadline <span class="tiny muted">(optional)</span></label><input class="input" type="date" id="cash-goal-deadline" value="' + esc(g.deadline || '') + '"></div>' +
        '<p class="cash-form-err" id="cash-goal-err" hidden></p>',
      actions: actions,
    });
  }
  async function deleteGoal(goal) {
    const ok = await PH.ui.confirm({ title: 'Delete this goal?', message: goal.name, detail: 'Savings deposits linked to it stay; they just stop pointing to a goal.', confirmLabel: 'Delete', danger: true });
    if (!ok) return;
    d.goals = d.goals.filter(function (g) { return g.id !== goal.id; });
    d.tx.forEach(function (t) { if (t.goalId === goal.id) t.goalId = null; });
    touch();
    repaint();
    PH.ui.toast('Goal deleted', 'ok');
  }
  function openRecurringModal(rec) {
    const editing = !!rec;
    const r = rec || { name: '', amount: 0, currency: uiCurrency(), label: 'Bills', schedule: 'monthly', nextDue: U.todayKey(), active: true };
    return PH.ui.openModal({
      title: editing ? 'Edit recurring entry' : 'New recurring entry',
      subtitle: 'Bills and subscriptions. The entry is logged on its due date.',
      size: 'small',
      body: '<div class="field"><label for="cash-rec-name">Name</label><input class="input" id="cash-rec-name" maxlength="60" placeholder="Internet bill" value="' + esc(r.name) + '" autofocus></div>' +
        '<div class="field"><label for="cash-rec-amount">Amount</label><div class="cash-amt-field"><span>' + CUR[r.currency].sym + '</span><input class="input" id="cash-rec-amount" inputmode="decimal" placeholder="0.00" value="' + (r.amount ? minorToInput(r.amount) : '') + '"></div></div>' +
        '<div class="field"><label for="cash-rec-label">Label</label><select class="input" id="cash-rec-label">' + d.settings.labels.map(function (l) { return '<option' + (l === r.label ? ' selected' : '') + '>' + esc(l) + '</option>'; }).join('') + '</select></div>' +
        '<div class="field"><label for="cash-rec-schedule">Repeats</label><select class="input" id="cash-rec-schedule">' + [['weekly', 'Weekly'], ['monthly', 'Monthly'], ['yearly', 'Yearly']].map(function (o) { return '<option value="' + o[0] + '"' + (o[0] === r.schedule ? ' selected' : '') + '>' + o[1] + '</option>'; }).join('') + '</select></div>' +
        '<div class="field"><label for="cash-rec-next">Next due date</label><input class="input" type="date" id="cash-rec-next" value="' + esc(r.nextDue || U.todayKey()) + '"></div>' +
        '<p class="cash-form-err" id="cash-rec-err" hidden></p>',
      actions: [
        { label: 'Cancel', kind: 'ghost' },
        {
          label: editing ? 'Save' : 'Add recurring', kind: 'primary',
          onClick: function (el) {
            const name = el.querySelector('#cash-rec-name').value.trim();
            const res = parseAmount(el.querySelector('#cash-rec-amount').value, false);
            const err = el.querySelector('#cash-rec-err');
            if (!name) { err.hidden = false; err.textContent = 'Name the entry.'; return false; }
            if (res.error) { err.hidden = false; err.textContent = res.error; return false; }
            const data = {
              name: name, amount: res.minor, currency: r.currency, label: el.querySelector('#cash-rec-label').value,
              schedule: el.querySelector('#cash-rec-schedule').value, nextDue: el.querySelector('#cash-rec-next').value || U.todayKey(),
            };
            if (editing) Object.assign(rec, data);
            else d.recurring.push(Object.assign({ id: U.uid('rec'), active: true, createdAt: new Date().toISOString() }, data));
            processRecurring();
            touch();
            repaint();
            PH.ui.toast(editing ? 'Recurring entry saved' : 'Recurring entry added', 'ok');
          },
        },
      ],
    });
  }

  /* ----------------------------- settings modal ------------------------------ */
  function openSettings() {
    const s = d.settings;
    const temp = { labels: s.labels.slice() };
    const habitLabel = function () {
      return '<div class="cash-label-list" data-cash-labels>' + temp.labels.map(function (l) {
        return '<span class="cash-label-item">' + esc(l) + (temp.labels.length > 1 ? '<button type="button" data-cash-label-rm="' + esc(l) + '" aria-label="Remove ' + esc(l) + '">×</button>' : '') + '</span>';
      }).join('') + '</div>';
    };
    const body =
      '<div class="cash-settings">' +
        '<section class="cash-set-sec"><h3>Currency &amp; exchange rate</h3>' +
          '<div class="field"><label>Show everything in</label><div class="cash-seg" data-set-cur role="radiogroup" aria-label="UI currency">' +
            ['PHP', 'USD'].map(function (c) { return '<button type="button" class="cash-seg-btn' + (s.uiCurrency === c ? ' on' : '') + '" data-cur="' + c + '" role="radio" aria-checked="' + (s.uiCurrency === c) + '">' + CUR[c].sym + ' ' + c + '</button>'; }).join('') +
          '</div><p class="hint">Display only. Stored entries never change.</p></div>' +
          '<div class="field"><label>Exchange rate</label><div class="cash-seg" data-set-rate-mode role="radiogroup" aria-label="Rate mode">' +
            [['auto', 'Auto (daily)'], ['manual', 'Manual']].map(function (o) { return '<button type="button" class="cash-seg-btn' + (s.rate.mode === o[0] ? ' on' : '') + '" data-mode="' + o[0] + '" role="radio" aria-checked="' + (s.rate.mode === o[0]) + '">' + o[1] + '</button>'; }).join('') +
          '</div>' +
          '<div class="cash-rate-row"><span class="tiny mono">1 USD = ' + CUR.PHP.sym + '<b data-set-rate-val>' + (Number(s.rate.phpPerUsd) || 56.5).toFixed(2) + '</b></span>' +
            '<input class="input cash-rate-input" data-set-rate inputmode="decimal" value="' + (Number(s.rate.phpPerUsd) || 56.5).toFixed(2) + '" aria-label="PHP per USD" hidden>' +
            '<button type="button" class="btn sm outline" data-set-refresh>Refresh now</button></div>' +
            (s.rate.fetchedAt ? '<p class="hint">Updated ' + esc(U.fmtDate(U.dateKey(new Date(s.rate.fetchedAt)), 'month-day-year')) + ' ' + esc(U.timeLabel(s.rate.fetchedAt)) + '. Offline uses the last saved rate.</p>' : '<p class="hint">Fetches once a day from a free rate API and caches it. Offline uses the last saved rate.</p>') +
          '</div>' +
        '<section class="cash-set-sec"><h3>Budget</h3>' +
          '<label class="cash-check"><input type="checkbox" data-set-budget' + (s.budget.enabled ? ' checked' : '') + '><span>Set a spending limit</span></label>' +
          '<div class="cash-inline-fields">' +
            '<select class="input" data-set-budget-period aria-label="Budget period"><option value="daily"' + (s.budget.period === 'daily' ? ' selected' : '') + '>Daily</option><option value="monthly"' + (s.budget.period === 'monthly' ? ' selected' : '') + '>Monthly</option></select>' +
            '<div class="cash-amt-field"><span>' + CUR[s.uiCurrency].sym + '</span><input class="input" data-set-budget-amount inputmode="decimal" placeholder="0.00" value="' + (s.budget.amount ? minorToInput(convert(s.budget.amount, s.budget.currency || s.uiCurrency, s.uiCurrency, rateNow())) : '') + '"></div>' +
          '</div><p class="hint">A gentle warning at 80%, a clear over-budget state at 100%. It never blocks an entry. The limit is saved in ' + s.uiCurrency + '.</p></section>' +
        '<section class="cash-set-sec"><h3>Week starts on</h3>' +
          '<select class="input" data-set-weekstart><option value="1"' + (Number(s.weekStart) !== 0 ? ' selected' : '') + '>Monday</option><option value="0"' + (Number(s.weekStart) === 0 ? ' selected' : '') + '>Sunday</option></select></section>' +
        '<section class="cash-set-sec"><h3>Labels</h3><p class="hint">Each expense can carry one label. Defaults: Food, Transport, Bills, Shopping, Health, Fun, Other.</p>' +
          '<div data-cash-labels-wrap>' + habitLabel() + '</div>' +
          '<div class="cash-inline-fields"><input class="input" data-set-newlabel maxlength="24" placeholder="New label" aria-label="New label"><button type="button" class="btn sm outline" data-set-addlabel>Add</button></div></section>' +
        '<section class="cash-set-sec"><h3>Habit link</h3>' +
          '<label class="cash-check"><input type="checkbox" data-set-habit' + (s.habit.enabled ? ' checked' : '') + '><span>Logging an entry completes a daily Poly Cash habit</span></label>' +
          '<div class="cash-inline-fields">' +
            '<select class="input" data-set-habit-section aria-label="Habit section">' + SECTIONS.map(function (o) { return '<option value="' + o[0] + '"' + ((s.habit.section || 'mind') === o[0] ? ' selected' : '') + '>' + o[1] + '</option>'; }).join('') + '</select>' +
            '<div class="cash-amt-field"><input class="input" data-set-habit-hours inputmode="decimal" aria-label="Habit hours" value="' + esc(String(Number(s.habit.hours) > 0 ? Number(s.habit.hours) : 0.25)) + '"><span>hrs</span></div>' +
          '</div><p class="hint">Adds one daily routine called “Poly Cash” to the chosen section. It counts as a normal task in the consistency score and Analysis, like any routine.</p></section>' +
        '<section class="cash-set-sec"><h3>Optional income</h3>' +
          '<label class="cash-check"><input type="checkbox" data-set-income' + (s.income ? ' checked' : '') + '><span>Show Income entries and net cash flow</span></label>' +
          '<p class="hint">Off by default. When off, nothing about income appears anywhere.</p></section>' +
        '<section class="cash-set-sec"><h3>Monthly report format</h3>' +
          '<select class="input" data-set-reportformat>' + REPORT_FORMATS.map(function (f) { return '<option value="' + f[0] + '"' + (f[0] === s.reportFormat ? ' selected' : '') + '>' + f[1] + '</option>'; }).join('') + '</select>' +
          '<p class="hint">Used by the Export button. A copy is saved in <span class="mono">poly cash/reports/</span>.</p></section>' +
        '<section class="cash-set-sec"><h3>Daily reminder</h3>' +
          '<label class="cash-check"><input type="checkbox" data-set-reminder' + (s.reminder.enabled ? ' checked' : '') + '><span>Remind me to log today’s spending</span></label>' +
          '<div class="cash-inline-fields"><input class="input" type="time" data-set-remindertime value="' + esc(s.reminder.time || '20:00') + '" aria-label="Reminder time"></div>' +
          '<p class="hint">Sends one notification a day at that time, while PolyHex is open, where the browser allows notifications.</p></section>' +
        '<section class="cash-set-sec"><h3>Recurring entries</h3>' +
          '<div data-cash-recurring>' + recurringListHtml() + '</div></section>' +
        '<section class="cash-set-sec"><h3>Backups</h3>' +
          '<p class="hint">The last 7 daily snapshots live in <span class="mono">poly cash/backups</span>.</p>' +
          '<div data-cash-backups class="cash-backup-list"><p class="tiny muted">Loading backups…</p></div></section>' +
      '</div>' +
      '<p class="cash-form-err" data-set-err hidden></p>';
    PH.ui.openModal({
      title: 'Poly Cash settings',
      subtitle: 'Saved in poly cash/data/settings.json',
      size: 'full',
      persistent: true,
      body: body,
      actions: [
        { label: 'Cancel', kind: 'ghost' },
        {
          label: 'Save settings', kind: 'primary',
          onClick: function (el) {
            const err = el.querySelector('[data-set-err]');
            const showErr = function (m) { err.hidden = false; err.textContent = m; };
            const cur = el.querySelector('[data-set-cur] .on').dataset.cur;
            const mode = el.querySelector('[data-set-rate-mode] .on').dataset.mode;
            const rateInput = el.querySelector('[data-set-rate]');
            const rateVal = Number(String(rateInput.value).replace(/,/g, ''));
            const rateNum = el.querySelector('[data-set-rate-val]') ? Number(el.querySelector('[data-set-rate-val]').textContent) : NaN;
            if (!(rateVal > 0) && mode === 'manual') { showErr('Enter a PHP per USD rate bigger than zero.'); return false; }
            const budgetAmount = parseAmount(el.querySelector('[data-set-budget-amount]').value || '0', true);
            if (budgetAmount.error && el.querySelector('[data-set-budget-amount]').value.trim()) { showErr(budgetAmount.error); return false; }
            const habitHours = Number(el.querySelector('[data-set-habit-hours]').value);
            if (!(habitHours > 0)) { showErr('Habit hours must be more than zero.'); return false; }
            s.uiCurrency = cur === 'USD' ? 'USD' : 'PHP';
            s.rate.mode = mode;
            if (mode === 'manual') { s.rate.phpPerUsd = rateVal > 0 ? rateVal : (rateNum > 0 ? rateNum : s.rate.phpPerUsd); }
            else if (rateVal > 0 && rateVal !== (Number(s.rate.phpPerUsd) || 0) && el.querySelector('[data-set-rate]').dataset.touched === '1') { s.rate.phpPerUsd = rateVal; s.rate.fetchedAt = new Date().toISOString(); }
            s.budget.enabled = el.querySelector('[data-set-budget]').checked;
            s.budget.period = el.querySelector('[data-set-budget-period]').value === 'monthly' ? 'monthly' : 'daily';
            s.budget.amount = budgetAmount.minor || 0;
            s.budget.currency = s.uiCurrency;
            s.weekStart = Number(el.querySelector('[data-set-weekstart]').value) === 0 ? 0 : 1;
            s.labels = temp.labels.slice();
            s.habit.enabled = el.querySelector('[data-set-habit]').checked;
            s.habit.section = el.querySelector('[data-set-habit-section]').value || 'mind';
            s.habit.hours = habitHours;
            s.income = el.querySelector('[data-set-income]').checked;
            s.reportFormat = reportFormatInfo(el.querySelector('[data-set-reportformat]').value)[0];
            s.reminder.enabled = el.querySelector('[data-set-reminder]').checked;
            s.reminder.time = el.querySelector('[data-set-remindertime]').value || '20:00';
            if (s.reminder.enabled && typeof Notification !== 'undefined' && Notification.permission === 'default' && Notification.requestPermission) {
              try { Notification.requestPermission(); } catch (e) { /* ignore */ }
            }
            ensureCashRoutine();
            if (s.habit.enabled) markHabitToday();
            if (PH.store) { PH.store.commit(); PH.store.recountAll && PH.store.recountAll(); }
            touch();
            repaint();
            PH.ui.toast('Poly Cash settings saved', 'ok');
          },
        },
      ],
      onMount: function (el) {
        const syncRateUi = function () {
          const mode = el.querySelector('[data-set-rate-mode] .on').dataset.mode;
          const input = el.querySelector('[data-set-rate]');
          input.hidden = mode !== 'manual';
          el.querySelector('[data-set-refresh]').hidden = mode !== 'auto';
        };
        el.querySelectorAll('[data-set-cur] .cash-seg-btn').forEach(function (b) {
          b.onclick = function () {
            el.querySelectorAll('[data-set-cur] .cash-seg-btn').forEach(function (o) { const on = o === b; o.classList.toggle('on', on); o.setAttribute('aria-checked', String(on)); });
          };
        });
        el.querySelectorAll('[data-set-rate-mode] .cash-seg-btn').forEach(function (b) {
          b.onclick = function () {
            el.querySelectorAll('[data-set-rate-mode] .cash-seg-btn').forEach(function (o) { const on = o === b; o.classList.toggle('on', on); o.setAttribute('aria-checked', String(on)); });
            syncRateUi();
          };
        });
        const rateInput = el.querySelector('[data-set-rate]');
        rateInput.addEventListener('input', function () { rateInput.dataset.touched = '1'; });
        syncRateUi();
        el.querySelector('[data-set-refresh]').onclick = async function () {
          const btn = this;
          btn.disabled = true;
          const prev = s.rate.mode;
          s.rate.mode = 'auto';
          const ok = await refreshRate(true);
          s.rate.mode = prev;
          btn.disabled = false;
          if (ok) {
            el.querySelector('[data-set-rate]').value = rateNow().toFixed(2);
            el.querySelector('[data-set-rate-val]').textContent = rateNow().toFixed(2);
            PH.ui.toast('Rate updated', 'ok');
          } else PH.ui.toast('Could not fetch a rate. The saved rate stays.', 'err');
        };
        const labelsWrap = el.querySelector('[data-cash-labels-wrap]');
        const paintLabels = function () {
          labelsWrap.innerHTML = habitLabel();
          labelsWrap.querySelectorAll('[data-cash-label-rm]').forEach(function (b) {
            b.onclick = function () {
              temp.labels = temp.labels.filter(function (l) { return l !== b.dataset.cashLabelRm; });
              paintLabels();
            };
          });
        };
        paintLabels();
        el.querySelector('[data-set-addlabel]').onclick = function () {
          const input = el.querySelector('[data-set-newlabel]');
          const v = input.value.trim();
          if (!v) return;
          if (temp.labels.some(function (l) { return l.toLowerCase() === v.toLowerCase(); })) { PH.ui.toast('That label already exists.', 'err'); return; }
          temp.labels.push(v);
          input.value = '';
          paintLabels();
        };
        const recWrap = el.querySelector('[data-cash-recurring]');
        const bindRec = function () {
          recWrap.querySelectorAll('[data-cash-rec-toggle]').forEach(function (b) {
            b.onclick = function () {
              const rec = d.recurring.find(function (r) { return r.id === b.dataset.cashRecToggle; });
              if (!rec) return;
              rec.active = !rec.active;
              touch(); recWrap.innerHTML = recurringListHtml(); bindRec();
            };
          });
          recWrap.querySelectorAll('[data-cash-rec-edit]').forEach(function (b) {
            b.onclick = function () {
              const rec = d.recurring.find(function (r) { return r.id === b.dataset.cashRecEdit; });
              if (!rec) return;
              openRecurringModal(rec);
            };
          });
          recWrap.querySelectorAll('[data-cash-rec-del]').forEach(function (b) {
            b.onclick = async function () {
              const ok = await PH.ui.confirm({ title: 'Delete this recurring entry?', message: 'Already logged entries stay in history.', confirmLabel: 'Delete', danger: true });
              if (!ok) return;
              d.recurring = d.recurring.filter(function (r) { return r.id !== b.dataset.cashRecDel; });
              touch(); recWrap.innerHTML = recurringListHtml(); bindRec();
            };
          });
        };
        bindRec();
        el.querySelector('[data-set-addrec]') && (el.querySelector('[data-set-addrec]').onclick = function () { openRecurringModal(null); });
        /* backups */
        const bWrap = el.querySelector('[data-cash-backups]');
        const loadBackups = async function () {
          try {
            const list = await PH.storage.readDir(F.backups);
            const names = list.filter(function (e) { return /^\d{4}-\d{2}-\d{2}\.json$/.test(e.name); }).map(function (e) { return e.name; }).sort().reverse();
            if (!names.length) { bWrap.innerHTML = '<p class="tiny muted">No backups yet.</p>'; return; }
            bWrap.innerHTML = names.map(function (n) {
              return '<div class="cash-backup-row"><span class="mono">' + esc(n.replace('.json', '')) + '</span><button type="button" class="btn sm outline" data-cash-backup="' + esc(n) + '">Restore</button></div>';
            }).join('');
            bWrap.querySelectorAll('[data-cash-backup]').forEach(function (b) {
              b.onclick = async function () {
                const ok = await PH.ui.confirm({ title: 'Restore this backup?', message: 'The backup from ' + b.dataset.cashBackup.replace('.json', '') + ' replaces the current Poly Cash data.', confirmLabel: 'Restore' });
                if (!ok) return;
                try {
                  const raw = await PH.storage.readFile(F.backups + '/' + b.dataset.cashBackup);
                  const snap = JSON.parse(raw);
                  if (!snap || !Array.isArray(snap.transactions)) throw new Error('bad backup');
                  d.tx = snap.transactions; d.recurring = snap.recurring || []; d.noSpend = snap.noSpend || [];
                  d.assets = snap.assets || []; d.goals = snap.goals || [];
                  Object.assign(s, snap.settings || {});
                  ensureCashRoutine();
                  touch(); flush();
                  repaint();
                  PH.ui.closeAllModals();
                  PH.ui.toast('Backup restored', 'ok');
                } catch (e) { PH.ui.toast('That backup could not be read.', 'err'); }
              };
            });
          } catch (e) { bWrap.innerHTML = '<p class="tiny muted">No backups yet.</p>'; }
        };
        loadBackups();
      },
    });
  }
  function recurringListHtml() {
    const list = d.recurring || [];
    if (!list.length) return '<p class="tiny muted">No recurring entries. Bills and subscriptions logged here repeat on their due date.</p>';
    return list.map(function (r) {
      return '<div class="cash-rec-row"><div class="grow"><b>' + esc(r.name) + '</b><span class="tiny muted"> ' + fmtMoney(r.amount, r.currency) + ' · ' + esc(r.schedule) + ' · next ' + esc(r.nextDue || '—') + (r.active ? '' : ' · paused') + '</span></div>' +
        '<button type="button" class="btn sm outline" data-cash-rec-toggle="' + r.id + '">' + (r.active ? 'Pause' : 'Resume') + '</button>' +
        '<button type="button" class="btn sm ghost" data-cash-rec-edit="' + r.id + '">Edit</button>' +
        '<button type="button" class="btn sm ghost" data-cash-rec-del="' + r.id + '" aria-label="Delete recurring entry">' + PH.icon('trash', 'ico-sm') + '</button></div>';
    }).join('') + '<button type="button" class="btn sm outline" data-set-addrec style="margin-top:8px">Add recurring entry</button>';
  }

  /* --------------------------------- export ---------------------------------- */
  /* ------------------------------ report model ------------------------------- */
  function reportModel(monthKey) {
    const parts = monthKey.split('-').map(Number);
    const year = parts[0], month = parts[1];
    const inMonth = d.tx.filter(function (t) { return txKey(t).slice(0, 7) === monthKey; });
    const uiCur = uiCurrency();
    const exp = inMonth.filter(function (t) { return t.type === 'expense'; });
    const totalExp = sumUi(exp);
    let savedIn = 0, savedOut = 0;
    inMonth.forEach(function (t) { if (t.type !== 'savings') return; const v = uiValue(t.amount, t.currency, t.rate); if (t.savingsKind === 'withdraw') savedOut += v; else savedIn += v; });
    const placed = inMonth.filter(function (t) { return t.type === 'asset'; });
    const totalPlaced = sumUi(placed);
    const income = sumUi(inMonth.filter(function (t) { return t.type === 'income'; }));
    const byLabel = {};
    exp.forEach(function (t) { const l = t.label || 'Other'; byLabel[l] = (byLabel[l] || 0) + uiValue(t.amount, t.currency, t.rate); });
    const byDay = {};
    exp.forEach(function (t) { const k = txKey(t); byDay[k] = (byDay[k] || 0) + uiValue(t.amount, t.currency, t.rate); });
    const sorted = inMonth.slice().sort(function (a, b) { return String(a.at).localeCompare(String(b.at)); });
    const model = {
      monthKey: monthKey, uiCur: uiCur,
      title: 'Poly Cash — ' + U.MONTHS[month - 1] + ' ' + year,
      generated: new Date().toISOString().slice(0, 16).replace('T', ' ') + ' UTC',
      rate: rateNow(),
      summary: [
        ['Total spent', fmtMoney(totalExp, uiCur) + ' across ' + exp.length + ' expense' + (exp.length === 1 ? '' : 's')],
        ['Savings in', fmtMoney(savedIn, uiCur)],
        ['Savings out', fmtMoney(savedOut, uiCur)],
        ['Net savings', fmtMoney(savedIn - savedOut, uiCur)],
        ['Assets placed', fmtMoney(totalPlaced, uiCur)],
      ],
      byLabel: Object.keys(byLabel).sort(function (a, b) { return byLabel[b] - byLabel[a]; }).map(function (l) { return { name: l, amount: byLabel[l], text: fmtMoney(byLabel[l], uiCur) }; }),
      byDay: Object.keys(byDay).sort().map(function (k) { return { name: k, amount: byDay[k], text: fmtMoney(byDay[k], uiCur) }; }),
      transactions: sorted.map(function (t) {
        return { at: String(t.at).replace('T', ' ').slice(0, 16), type: TYPE_NAME[t.type] || t.type, name: txName(t), label: t.label || '', amount: amountText(t) };
      }),
    };
    if (d.settings.income) {
      model.summary.push(['Income', fmtMoney(income, uiCur)]);
      model.summary.push(['Net cash flow', fmtMoney(income - totalExp + savedOut - savedIn, uiCur)]);
    }
    return model;
  }
  function reportMarkdown(m) {
    let out = '# ' + m.title + '\n\nGenerated: ' + m.generated + '\n\nCurrency: ' + m.uiCur + ' (1 USD = ' + CUR.PHP.sym + m.rate.toFixed(2) + ')\n\n## Summary\n\n';
    m.summary.forEach(function (s) { out += '- ' + s[0] + ': ' + s[1] + '\n'; });
    out += '\n## Spending by label\n\n';
    if (m.byLabel.length) { out += '| Label | Amount |\n| --- | --- |\n'; m.byLabel.forEach(function (r) { out += '| ' + r.name + ' | ' + r.text + ' |\n'; }); }
    else out += 'No expenses this month.\n';
    out += '\n## Daily spending\n\n';
    if (m.byDay.length) { out += '| Day | Amount |\n| --- | --- |\n'; m.byDay.forEach(function (r) { out += '| ' + r.name + ' | ' + r.text + ' |\n'; }); }
    else out += 'No expenses this month.\n';
    out += '\n## Transactions\n\n';
    if (m.transactions.length) m.transactions.forEach(function (t) { out += '- ' + t.at + ' · ' + t.type + ' · ' + t.name + (t.label ? ' · ' + t.label : '') + ' · ' + t.amount + '\n'; });
    else out += 'No entries this month.\n';
    return out;
  }

  /* --------------------------- zip for Office files -------------------------- */
  let crcTable = null;
  function crc32(bytes) {
    if (!crcTable) {
      crcTable = new Uint32Array(256);
      for (let n = 0; n < 256; n++) {
        let c = n;
        for (let k = 0; k < 8; k++) c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
        crcTable[n] = c >>> 0;
      }
    }
    let crc = 0xffffffff;
    for (let i = 0; i < bytes.length; i++) crc = (crc >>> 8) ^ crcTable[(crc ^ bytes[i]) & 255];
    return (crc ^ 0xffffffff) >>> 0;
  }
  /* Stored (uncompressed) zip: enough for small .xlsx and .docx files. */
  function zipBlob(files) {
    const enc = new TextEncoder();
    const u16 = function (n) { return [n & 255, (n >> 8) & 255]; };
    const u32 = function (n) { return [n & 255, (n >> 8) & 255, (n >> 16) & 255, (n >>> 24) & 255]; };
    const chunks = [];
    const central = [];
    let offset = 0;
    files.forEach(function (f) {
      const nameBytes = enc.encode(f.name);
      const data = enc.encode(f.text);
      const crc = crc32(data);
      const local = [].concat(u32(0x04034b50), u16(20), u16(0), u16(0), u16(0), u16(0), u32(crc), u32(data.length), u32(data.length), u16(nameBytes.length), u16(0));
      chunks.push(new Uint8Array(local), nameBytes, data);
      central.push({ nameBytes: nameBytes, data: data, crc: crc, offset: offset });
      offset += local.length + nameBytes.length + data.length;
    });
    const cen = [];
    let cenSize = 0;
    central.forEach(function (c) {
      const rec = [].concat(u32(0x02014b50), u16(20), u16(20), u16(0), u16(0), u16(0), u16(0), u32(c.crc), u32(c.data.length), u32(c.data.length), u16(c.nameBytes.length), u16(0), u16(0), u16(0), u16(0), u32(0), u32(c.offset));
      cen.push(new Uint8Array(rec), c.nameBytes);
      cenSize += rec.length + c.nameBytes.length;
    });
    const end = new Uint8Array([].concat(u32(0x06054b50), u16(0), u16(0), u16(central.length), u16(central.length), u32(cenSize), u32(offset), u16(0)));
    return new Blob(chunks.concat(cen, [end]), { type: 'application/zip' });
  }
  function xe(v) { return String(v == null ? '' : v).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); }

  /* ---------------------------------- Excel ---------------------------------- */
  function xlsxBlob(m) {
    const rows = [];
    const txt = function () { return Array.prototype.slice.call(arguments).map(function (v) { return v == null ? { t: 's', v: '' } : (typeof v === 'number' ? { t: 'n', v: v } : { t: 's', v: String(v) }); }); };
    rows.push([{ t: 's', v: m.title, big: true }]);
    rows.push([{ t: 's', v: 'Generated' }, { t: 's', v: m.generated }]);
    rows.push([{ t: 's', v: 'Currency' }, { t: 's', v: m.uiCur }]);
    rows.push([{ t: 's', v: 'PHP per USD' }, { t: 'n', v: m.rate }]);
    rows.push([]);
    rows.push([{ t: 's', v: 'Summary', head: true }]);
    m.summary.forEach(function (s) { rows.push([{ t: 's', v: s[0] }, { t: 's', v: s[1] }]); });
    rows.push([]);
    rows.push([{ t: 's', v: 'Spending by label', head: true }]);
    rows.push([{ t: 's', v: 'Label' }, { t: 's', v: 'Amount (' + m.uiCur + ')' }]);
    if (m.byLabel.length) m.byLabel.forEach(function (r) { rows.push([{ t: 's', v: r.name }, { t: 'n', v: r.amount / 100 }]); });
    else rows.push([{ t: 's', v: 'No expenses this month.' }]);
    rows.push([]);
    rows.push([{ t: 's', v: 'Daily spending', head: true }]);
    rows.push([{ t: 's', v: 'Day' }, { t: 's', v: 'Amount (' + m.uiCur + ')' }]);
    if (m.byDay.length) m.byDay.forEach(function (r) { rows.push([{ t: 's', v: r.name }, { t: 'n', v: r.amount / 100 }]); });
    else rows.push([{ t: 's', v: 'No expenses this month.' }]);
    rows.push([]);
    rows.push([{ t: 's', v: 'Transactions', head: true }]);
    rows.push([{ t: 's', v: 'Date' }, { t: 's', v: 'Type' }, { t: 's', v: 'Name' }, { t: 's', v: 'Label' }, { t: 's', v: 'Amount' }]);
    if (m.transactions.length) m.transactions.forEach(function (t) { rows.push(txt(t.at, t.type, t.name, t.label, t.amount)); });
    else rows.push([{ t: 's', v: 'No entries this month.' }]);
    let sheet = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>';
    rows.forEach(function (cells, r) {
      sheet += '<row r="' + (r + 1) + '">';
      cells.forEach(function (c, i) {
        const ref = String.fromCharCode(65 + (i % 26)) + (r + 1);
        if (c.t === 'n') sheet += '<c r="' + ref + '"><v>' + c.v + '</v></c>';
        else sheet += '<c r="' + ref + '" t="inlineStr"' + (c.big || c.head ? ' s="1"' : '') + '><is><t xml:space="preserve">' + xe(c.v) + '</t></is></c>';
      });
      sheet += '</row>';
    });
    sheet += '</sheetData></worksheet>';
    const files = [
      { name: '[Content_Types].xml', text: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>' },
      { name: '_rels/.rels', text: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>' },
      { name: 'xl/workbook.xml', text: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="Report" sheetId="1" r:id="rId1"/></sheets></workbook>' },
      { name: 'xl/_rels/workbook.xml.rels', text: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>' },
      { name: 'xl/styles.xml', text: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="12"/><name val="Calibri"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="2"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/></cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>' },
      { name: 'xl/worksheets/sheet1.xml', text: sheet },
    ];
    return zipBlob(files);
  }

  /* ---------------------------------- Word ----------------------------------- */
  function docxBlob(m) {
    const para = function (text, style) {
      const run = '<w:r><w:rPr>' + (style === 'title' ? '<w:b/><w:sz w:val="32"/>' : style === 'head' ? '<w:b/><w:sz w:val="24"/>' : '<w:sz w:val="20"/>') + '</w:rPr><w:t xml:space="preserve">' + xe(text) + '</w:t></w:r>';
      return '<w:p>' + (style === 'head' ? '<w:pPr><w:spacing w:before="240" w:after="80"/></w:pPr>' : '') + run + '</w:p>';
    };
    let body = para(m.title, 'title');
    body += para('Generated: ' + m.generated);
    body += para('Currency: ' + m.uiCur + ' (1 USD = ' + CUR.PHP.sym + m.rate.toFixed(2) + ')');
    body += para('Summary', 'head');
    m.summary.forEach(function (s) { body += para(s[0] + ': ' + s[1]); });
    body += para('Spending by label', 'head');
    if (m.byLabel.length) m.byLabel.forEach(function (r) { body += para(r.name + ' — ' + r.text); });
    else body += para('No expenses this month.');
    body += para('Daily spending', 'head');
    if (m.byDay.length) m.byDay.forEach(function (r) { body += para(r.name + ' — ' + r.text); });
    else body += para('No expenses this month.');
    body += para('Transactions', 'head');
    if (m.transactions.length) m.transactions.forEach(function (t) { body += para(t.at + '  ·  ' + t.type + '  ·  ' + t.name + (t.label ? '  ·  ' + t.label : '') + '  ·  ' + t.amount); });
    else body += para('No entries this month.');
    const doc = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>' + body + '<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440"/></w:sectPr></w:body></w:document>';
    const files = [
      { name: '[Content_Types].xml', text: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>' },
      { name: '_rels/.rels', text: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>' },
      { name: 'word/document.xml', text: doc },
    ];
    return zipBlob(files);
  }

  /* ----------------------------------- PDF ----------------------------------- */
  function pdfAscii(text) {
    return String(text == null ? '' : text)
      .replace(/₱/g, 'PHP ').replace(/≈/g, '~').replace(/[—–]/g, '-').replace(/·/g, '-').replace(/[−]/g, '-')
      .replace(/[“”]/g, '"').replace(/[‘’]/g, "'").replace(/[^\x20-\x7e]/g, '');
  }
  function pdfEscape(text) { return pdfAscii(text).replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)'); }
  function pdfBlob(m) {
    const lines = [];
    lines.push({ text: m.title, size: 16 });
    lines.push({ text: 'Generated: ' + m.generated, size: 9 });
    lines.push({ text: 'Currency: ' + m.uiCur + ' (1 USD = ' + CUR.PHP.sym + m.rate.toFixed(2) + ')', size: 9 });
    lines.push({ text: '', size: 10 });
    const head = function (text) { lines.push({ text: text, size: 12, gap: 8 }); };
    const row = function (text) {
      const clean = pdfAscii(text);
      if (clean.length <= 96) { lines.push({ text: clean, size: 9 }); return; }
      let rest = clean;
      while (rest.length > 96) { lines.push({ text: rest.slice(0, 96), size: 9 }); rest = '    ' + rest.slice(96); }
      lines.push({ text: rest, size: 9 });
    };
    head('Summary');
    m.summary.forEach(function (s) { row(s[0] + ': ' + s[1]); });
    head('Spending by label');
    if (m.byLabel.length) m.byLabel.forEach(function (r) { row(r.name + ' - ' + r.text); });
    else row('No expenses this month.');
    head('Daily spending');
    if (m.byDay.length) m.byDay.forEach(function (r) { row(r.name + ' - ' + r.text); });
    else row('No expenses this month.');
    head('Transactions');
    if (m.transactions.length) m.transactions.forEach(function (t) { row(t.at + '  ' + t.type + '  ' + t.name + (t.label ? '  ' + t.label : '') + '  ' + t.amount); });
    else row('No entries this month.');
    /* Paginate: 50 lines per page. */
    const pages = [];
    let cur = [], used = 0;
    lines.forEach(function (l) {
      const step = (l.size || 10) + 4 + (l.gap || 0);
      if (used + step > 720 && cur.length) { pages.push(cur); cur = []; used = 0; }
      cur.push(l); used += step;
    });
    if (cur.length) pages.push(cur);
    if (!pages.length) pages.push([]);
    const objects = [];
    /* 1 catalog, 2 pages, 3 font, then per page: page obj + content obj */
    objects.push('<< /Type /Catalog /Pages 2 0 R >>');
    const kids = pages.map(function (_, i) { return (4 + i * 2) + ' 0 R'; }).join(' ');
    objects.push('<< /Type /Pages /Kids [' + kids + '] /Count ' + pages.length + ' >>');
    objects.push('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>');
    pages.forEach(function (pl) {
      let stream = 'BT\n';
      let y = 792, lastSize = 10;
      stream += '/F1 10 Tf\n';
      pl.forEach(function (l) {
        const size = l.size || 10;
        if (size !== lastSize) { stream += '/F1 ' + size + ' Tf\n'; lastSize = size; }
        y -= (l.gap || 0);
        stream += '1 0 0 1 50 ' + y.toFixed(1) + ' Tm (' + pdfEscape(l.text) + ') Tj\n';
        y -= size + 4;
      });
      stream += 'ET\n';
      objects.push('<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 3 0 R >> >> /Contents ' + (5 + (pages.indexOf(pl)) * 2) + ' 0 R >>');
      objects.push('<< /Length ' + stream.length + ' >>\nstream\n' + stream + 'endstream');
    });
    let pdf = '%PDF-1.4\n';
    const offsets = [];
    objects.forEach(function (body, i) {
      offsets.push(pdf.length);
      pdf += (i + 1) + ' 0 obj\n' + body + '\nendobj\n';
    });
    const xref = pdf.length;
    pdf += 'xref\n0 ' + (objects.length + 1) + '\n0000000000 65535 f \n';
    offsets.forEach(function (o) { pdf += String(o).padStart(10, '0') + ' 00000 n \n'; });
    pdf += 'trailer\n<< /Size ' + (objects.length + 1) + ' /Root 1 0 R >>\nstartxref\n' + xref + '\n%%EOF\n';
    const bytes = new Uint8Array(pdf.length);
    for (let i = 0; i < pdf.length; i++) bytes[i] = pdf.charCodeAt(i) & 255;
    return new Blob([bytes], { type: 'application/pdf' });
  }

  const REPORT_FORMATS = [
    ['md', 'Markdown (.md)', 'md', 'text/markdown'],
    ['xlsx', 'Excel (.xlsx)', 'xlsx', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'],
    ['docx', 'Word (.docx)', 'docx', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'],
    ['pdf', 'PDF (.pdf)', 'pdf', 'application/pdf'],
  ];
  function reportFormatInfo(key) {
    return REPORT_FORMATS.find(function (f) { return f[0] === key; }) || REPORT_FORMATS[0];
  }
  function reportFile(m, formatKey) {
    const fmt = reportFormatInfo(formatKey || d.settings.reportFormat);
    if (fmt[0] === 'xlsx') return { blob: xlsxBlob(m), ext: fmt[2], mime: fmt[3] };
    if (fmt[0] === 'docx') return { blob: docxBlob(m), ext: fmt[2], mime: fmt[3] };
    if (fmt[0] === 'pdf') return { blob: pdfBlob(m), ext: fmt[2], mime: fmt[3] };
    return { blob: new Blob([reportMarkdown(m)], { type: fmt[3] + ';charset=utf-8' }), ext: fmt[2], mime: fmt[3] };
  }
  function csvText(from, to) {
    const uiCur = uiCurrency();
    const rows = d.tx.filter(function (t) { return (!from || txKey(t) >= from) && (!to || txKey(t) <= to); })
      .sort(function (a, b) { return String(a.at).localeCompare(String(b.at)); });
    const q = function (v) { const s = String(v == null ? '' : v); return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
    const lines = ['date,time,type,name,label,currency,amount,' + uiCur + '_value,savings_action,goal,asset_type'];
    rows.forEach(function (t) {
      const asset = assetByTx(t);
      const goal = (d.goals || []).find(function (g) { return g.id === t.goalId; });
      const date = txKey(t);
      const time = String(t.at).slice(11, 16);
      lines.push([date, time, TYPE_NAME[t.type], txName(t), t.label || '', t.currency, minorToInput(t.amount), minorToInput(uiValue(t.amount, t.currency, t.rate)), t.savingsKind || '', goal ? goal.name : '', asset ? asset.type : ''].map(q).join(','));
    });
    return lines.join('\n') + '\n';
  }
  function downloadText(name, text, mime) {
    U.downloadBlob(new Blob([text], { type: (mime || 'text/plain') + ';charset=utf-8' }), name);
  }
  function openExport() {
    const monthKey = U.todayKey().slice(0, 7);
    PH.ui.openModal({
      title: 'Export',
      subtitle: 'Reports are copies for reading. The JSON files stay the source of truth.',
      persistent: true,
      body: '<section class="cash-set-sec"><h3>Monthly report</h3>' +
        '<div class="cash-inline-fields"><input class="input" type="month" id="cash-rep-month" value="' + monthKey + '" aria-label="Report month">' +
        '<select class="input" id="cash-rep-format" aria-label="Report format">' + REPORT_FORMATS.map(function (f) { return '<option value="' + f[0] + '"' + (f[0] === d.settings.reportFormat ? ' selected' : '') + '>' + f[1] + '</option>'; }).join('') + '</select>' +
        '<button type="button" class="btn primary" id="cash-rep-dl">Download</button></div>' +
        '<p class="hint">Also saved to <span class="mono">poly cash/reports/</span>. The format is remembered in Settings.</p></section>' +
        '<section class="cash-set-sec"><h3>CSV for a date range</h3>' +
        '<div class="cash-inline-fields"><input class="input" type="date" id="cash-csv-from" value="' + monthKey + '-01" aria-label="From"><input class="input" type="date" id="cash-csv-to" value="' + U.todayKey() + '" aria-label="To"><button type="button" class="btn outline" id="cash-csv-dl">Download CSV</button></div></section>',
      actions: [{ label: 'Close', kind: 'ghost' }],
      onMount: function (el) {
        const fmtSel = el.querySelector('#cash-rep-format');
        fmtSel.onchange = function () { d.settings.reportFormat = reportFormatInfo(fmtSel.value)[0]; touch(); };
        el.querySelector('#cash-rep-dl').onclick = async function () {
          const m = el.querySelector('#cash-rep-month').value || monthKey;
          if (!/^\d{4}-\d{2}$/.test(m)) { PH.ui.toast('Pick a month first.', 'err'); return; }
          d.settings.reportFormat = reportFormatInfo(fmtSel.value)[0];
          touch();
          const model = reportModel(m);
          const file = reportFile(model);
          U.downloadBlob(file.blob, 'poly-cash-' + m + '.' + file.ext);
          try { await PH.storage.writeBinary(F.reports + '/' + m + '.' + file.ext, file.blob); } catch (e) { /* download still works */ }
          PH.ui.toast('Report downloaded', 'ok');
        };
        el.querySelector('#cash-csv-dl').onclick = function () {
          const from = el.querySelector('#cash-csv-from').value;
          const to = el.querySelector('#cash-csv-to').value;
          downloadText('poly-cash-' + (from || 'all') + '-to-' + (to || 'today') + '.csv', csvText(from, to), 'text/csv');
          PH.ui.toast('CSV downloaded', 'ok');
        };
      },
    });
  }

  /* --------------------------------- first run ------------------------------- */
  function openFirstRun() {
    firstRunShown = true;
    let cur = d.settings.uiCurrency === 'USD' ? 'USD' : 'PHP';
    const modal = PH.ui.openModal({
      title: 'Welcome to Poly Cash',
      subtitle: 'Two things to start. You can change both later in Settings.',
      size: 'small',
      persistent: true,
      body: '<div class="field"><label>Show everything in</label><div class="cash-seg" data-first-cur role="radiogroup" aria-label="Currency">' +
          ['PHP', 'USD'].map(function (c) { return '<button type="button" class="cash-seg-btn' + (c === cur ? ' on' : '') + '" data-cur="' + c + '" role="radio" aria-checked="' + (c === cur) + '">' + CUR[c].sym + ' ' + c + '</button>'; }).join('') + '</div></div>' +
        '<div class="field"><label for="cash-first-savings">Starting Savings <span class="tiny muted">(optional)</span></label><div class="cash-amt-field"><span data-first-sym>' + CUR[cur].sym + '</span><input class="input" id="cash-first-savings" inputmode="decimal" placeholder="0.00"></div>' +
          '<p class="hint" id="cash-first-note"></p></div><p class="cash-form-err" id="cash-first-err" hidden></p>',
      actions: [
        {
          label: 'Start', kind: 'primary',
          onClick: function (el) {
            const err = el.querySelector('#cash-first-err');
            const raw = el.querySelector('#cash-first-savings').value.trim();
            const res = raw ? parseAmount(raw, false) : { minor: 0 };
            if (res.error) { err.hidden = false; err.textContent = res.error; return false; }
            d.settings.uiCurrency = cur;
            d.settings.firstRun = true;
            if (res.minor > 0) {
              const now = new Date().toISOString();
              d.tx.push({ id: U.uid('tx'), type: 'savings', amount: res.minor, currency: cur, rate: rateNow(), name: 'Starting balance', at: nowLocalInput(), savingsKind: 'deposit', goalId: null, alsoExpense: false, createdAt: now, updatedAt: now });
              markHabitToday();
            }
            touch();
            repaint();
            removeEmptyStates();
          },
        },
      ],
      onMount: function (el) {
        el.querySelectorAll('[data-first-cur] .cash-seg-btn').forEach(function (b) {
          b.onclick = function () {
            cur = b.dataset.cur;
            el.querySelectorAll('[data-first-cur] .cash-seg-btn').forEach(function (o) { const on = o === b; o.classList.toggle('on', on); o.setAttribute('aria-checked', String(on)); });
            el.querySelector('[data-first-sym]').textContent = CUR[cur].sym;
            note();
          };
        });
        const note = function () {
          el.querySelector('#cash-first-note').textContent = 'Saved as a normal Savings deposit dated today, in ' + cur + '.';
        };
        note();
      },
    });
    return modal;
  }
  function removeEmptyStates() { repaint(); }
  function openSetup() {
    if (PH.settings && PH.settings.openStorageSetup) PH.settings.openStorageSetup();
    else PH.storage.retry().then(function () { PH.refresh(); });
  }

  /* ----------------------------------- paint --------------------------------- */
  function headerHtml() {
    const s = d ? d.settings : null;
    return '<div class="page-head cash-head"><div class="grow"><h1 class="page-title">Poly <span class="accent-word">Cash</span></h1>' +
      '<p class="page-sub">Expenses, assets and savings in one place.</p></div>' +
      '<div class="cash-head-actions">' +
        (s
          ? '<button type="button" class="cash-cur-chip" data-cash-currency aria-label="Switch display currency" title="Switch display currency">' + CUR[s.uiCurrency].sym + ' ' + s.uiCurrency + ' ' + PH.icon('chevron-down', 'ico-sm') + '</button>' +
            '<button type="button" class="icon-btn cash-eye' + (s.hideAmounts ? ' on' : '') + '" data-cash-eye aria-label="' + (s.hideAmounts ? 'Show amounts' : 'Hide amounts') + '" aria-pressed="' + !!s.hideAmounts + '">' + PH.icon('eye') + '</button>' +
            '<button type="button" class="btn outline sm" data-cash-export>' + PH.icon('download', 'ico-sm') + '<span>Export</span></button>' +
            '<button type="button" class="btn outline sm" data-cash-settings>' + PH.icon('settings', 'ico-sm') + '<span>Settings</span></button>' +
            '<span class="cash-save tiny" data-cash-save>' + (saveState === 'error' ? 'Not saved · <button type="button" class="link-btn" data-cash-retry>Retry</button>' : saveState === 'saving' ? 'Saving…' : 'Saved') + '</span>'
          : '') +
      '</div></div>';
  }
  function setupHtml() {
    return '<section class="card cash-setup"><span class="mark">' + PH.icon('wallet', 'ico-lg') + '</span>' +
      '<h2>Choose a folder to start</h2>' +
      '<p>Poly Cash stores its files in <span class="mono">poly cash</span> inside your workspace folder. Nothing can be added until storage is ready on this device.</p>' +
      '<button type="button" class="btn primary" data-cash-setup>Set up storage</button></section>';
  }
  function heroHtml() {
    const c = cards();
    const s = d.settings;
    const uiCur = uiCurrency();
    const avg = averages();
    const hasToday = c.totalToday > 0;
    let compare = 'No spending logged today.';
    if (hasToday) {
      if (avg.daily > 0) {
        const diff = c.totalToday - avg.daily;
        if (Math.abs(diff) < Math.max(1, Math.round(avg.daily * 0.005))) compare = 'about your daily average of ' + fmtMoney(avg.daily, uiCur);
        else compare = (diff > 0 ? 'up ' : 'down ') + fmtMoney(Math.abs(diff), uiCur) + ' vs your daily average';
      } else compare = 'First spending this month.';
    }
    let budget = '';
    if (s.budget.enabled && s.budget.amount > 0) {
      const amount = convert(s.budget.amount, s.budget.currency || uiCur, uiCur, rateNow());
      const now = new Date();
      let spent = 0, label = '';
      if (s.budget.period === 'monthly') {
        const from = U.todayKey().slice(0, 7) + '-01';
        spent = sumUi(expensesOn(from, U.todayKey()));
        label = 'Monthly budget';
      } else {
        spent = c.totalToday;
        label = 'Daily budget';
      }
      const pct = amount > 0 ? Math.round((spent / amount) * 100) : 0;
      const shown = Math.min(100, pct);
      const stateCls = pct >= 100 ? ' over' : pct >= 80 ? ' warn' : '';
      budget = '<div class="cash-budget' + stateCls + '">' +
        '<div class="cash-budget-head"><span>' + label + ' ' + fmtMoney(amount, uiCur) + '</span><b>' + pct + '%' + (pct >= 100 ? ' · over budget' : pct >= 80 ? ' · near limit' : '') + '</b></div>' +
        '<div class="cash-bar" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="' + shown + '" aria-label="' + label + '"><i style="width:' + shown + '%"></i></div>' +
      '</div>';
    }
    const todayNoSpend = (d.noSpend || []).indexOf(U.todayKey()) !== -1;
    const noSpendBtn = hasToday
      ? '<span class="cash-nospend-note tiny muted">' + PH.icon('check', 'ico-sm') + ' Spending logged today</span>'
      : todayNoSpend
        ? '<span class="cash-nospend-note tiny"><b>' + PH.icon('check', 'ico-sm') + ' No spend today</b></span>'
        : '<button type="button" class="btn ghost sm" data-cash-nospend>No spend today</button>';
    return '<section class="card cash-hero" data-cash-hero>' +
      '<div class="cash-hero-label">Spent today</div>' +
      '<div class="cash-hero-amount"><b class="money" data-cash-hero-total>' + (hasToday ? fmtMoney(c.totalToday, uiCur) : '—') + '</b>' +
        (hasToday ? '<span class="money cash-other">≈ ' + fmtMoney(otherFor(c.totalToday), OTHER[uiCur]) + '</span>' : '') + '</div>' +
      '<p class="cash-hero-sub">' + esc(compare) + '</p>' +
      budget +
      '<div class="cash-hero-foot">' + noSpendBtn + '</div>' +
    '</section>';
  }
  function walletsHtml() {
    const c = cards();
    const uiCur = uiCurrency();
    const gainTxt = (c.gain > 0 ? '+' : c.gain < 0 ? '-' : '') + fmtMoney(Math.abs(c.gain), uiCur) + (c.gainPct != null ? ' (' + (c.gain > 0 ? '+' : '') + c.gainPct + '%)' : '');
    return '<div class="cash-wallets">' +
      '<button type="button" class="cash-wallet" data-cash-goto="savings"><span class="cash-wallet-label">Savings</span><b class="money">' + fmtMoney(c.balance, uiCur) + '</b></button>' +
      '<button type="button" class="cash-wallet" data-cash-goto="assets"><span class="cash-wallet-label">Assets</span><b class="money">' + fmtMoney(c.currentTotal, uiCur) + '</b>' +
        '<span class="cash-wallet-gain ' + (c.gain > 0 ? 'up' : c.gain < 0 ? 'down' : '') + ' money">' + (c.currentTotal || c.gain ? gainTxt : '') + '</span></button>' +
    '</div>';
  }
  function tabsHtml() {
    const aspect = d.settings.ui.aspect || 'expenses';
    const tabs = [['expenses', 'Expenses'], ['assets', 'Assets'], ['savings', 'Savings']].concat(d.settings.income ? [['income', 'Income']] : []);
    return '<div class="cash-tabs" role="tablist" aria-label="Aspect">' + tabs.map(function (t) {
      const on = t[0] === aspect;
      return '<button type="button" role="tab" class="cash-tab' + (on ? ' on' : '') + '" data-cash-tab="' + t[0] + '" aria-selected="' + on + '">' + t[1] + '</button>';
    }).join('') + '</div>';
  }
  function statCard(id, label, period, valueHtml, subHtml) {
    return '<button type="button" class="cash-stat" data-cash-card="' + id + '">' +
      '<span class="cash-stat-label">' + label + (period ? '<em>' + period + '</em>' : '') + '</span>' +
      '<b class="cash-stat-value ' + (valueHtml.money ? 'money' : '') + '">' + valueHtml.text + '</b>' +
      '<span class="cash-stat-sub money">' + subHtml + '</span>' +
    '</button>';
  }
  function cardsHtml() {
    const c = cards();
    const s = d.settings;
    const aspect = s.ui.aspect || 'expenses';
    const uiCur = uiCurrency();
    const othCur = OTHER[uiCur];
    const subOther = function (minor) { return '≈ ' + fmtMoney(otherFor(minor), othCur); };
    if (aspect === 'assets') {
      const latest = c.latest;
      let latestName = '—', latestSub = 'No assets yet';
      if (latest) {
        const a = assetByTx(latest);
        latestName = a ? a.name : txName(latest);
        latestSub = (a ? a.type : 'Asset') + ' · ' + fmtMoney(latest.amount, latest.currency) + ' · ' + U.fmtDate(txKey(latest), 'month-day');
      }
      return '<div class="cash-cards cash-cards-3">' +
        statCard('latest_asset', 'Latest Asset Placed', 'All time', { text: esc(latestName) }, esc(latestSub).replace('&#x27;', "'")) +
        statCard('total_placed', 'Total Asset Placed', 'All time', { text: c.latest ? fmtMoney(c.totalPlaced, uiCur) : '—', money: true }, c.latest ? subOther(c.totalPlaced) : 'No placements yet') +
        statCard('current_value', 'Assets Current Value', 'Now', { text: c.latest ? fmtMoney(c.currentTotal, uiCur) : '—', money: true },
          c.latest ? ('<i class="cash-gain ' + (c.gain > 0 ? 'up' : c.gain < 0 ? 'down' : '') + '">' + (c.gain > 0 ? '+' : c.gain < 0 ? '-' : '') + fmtMoney(Math.abs(c.gain), uiCur) + (c.gainPct != null ? ' (' + (c.gain > 0 ? '+' : '') + c.gainPct + '%)' : '') + '</i>') : 'No open assets') +
      '</div>' + assetsListHtml();
    }
    if (aspect === 'savings') {
      return '<div class="cash-cards cash-cards-1">' +
        statCard('total_savings', 'Current Savings', 'Now', { text: fmtMoney(c.balance, uiCur), money: true }, 'Deposits minus withdrawals · ' + subOther(c.balance)) +
      '</div>' + goalsHtml();
    }
    if (aspect === 'income') {
      const monthKey = U.todayKey().slice(0, 7);
      const incomeMonth = sumUi(d.tx.filter(function (t) { return t.type === 'income' && txKey(t).slice(0, 7) === monthKey; }));
      const spentMonth = sumUi(d.tx.filter(function (t) { return t.type === 'expense' && txKey(t).slice(0, 7) === monthKey; }));
      return '<div class="cash-cards cash-cards-2">' +
        statCard('income_month', 'Income', 'This month', { text: incomeMonth ? fmtMoney(incomeMonth, uiCur) : '—', money: true }, incomeMonth ? subOther(incomeMonth) : 'No income logged') +
        statCard('net_month', 'Net cash flow', 'This month', { text: (incomeMonth || spentMonth) ? fmtMoney(incomeMonth - spentMonth, uiCur) : '—', money: true }, 'Income minus expenses') +
      '</div>';
    }
    /* expenses */
    const avg = c.avgToday;
    const high = c.highest, low = c.lowest;
    return '<div class="cash-cards">' +
      statCard('total_today', 'Total Expenses', 'Today', { text: c.todayCount ? fmtMoney(c.totalToday, uiCur) : '—', money: true }, c.todayCount ? subOther(c.totalToday) : 'No expenses today') +
      statCard('avg_today', 'Average Expenses', 'Today', { text: avg != null ? fmtMoney(avg, uiCur) : '—', money: true }, avg != null ? 'Per expense today' : 'No expenses today') +
      statCard('highest_week', 'Highest Expense', 'This week', { text: high ? fmtMoney(high.v, uiCur) : '—', money: true }, high ? esc(txName(high.t)) : 'No expenses this week') +
      statCard('lowest_today', 'Lowest Expense', 'Today', { text: low ? fmtMoney(low.v, uiCur) : '—', money: true }, low ? esc(txName(low.t)) : 'No expenses today') +
    '</div>' + labelsHtml();
  }
  function labelsHtml() {
    const rows = labelBreakdown();
    if (!rows.length) return '';
    const max = rows[0].value || 1;
    const uiCur = uiCurrency();
    return '<section class="card cash-labels-card"><div class="card-head"><span class="card-icon">' + PH.icon('tag') + '</span><span class="card-title">Spending by label</span><span class="tiny muted">This month</span></div>' +
      '<div class="cash-label-rows">' + rows.map(function (r) {
        return '<div class="cash-label-row"><span class="cash-label-name">' + esc(r.label) + '</span><span class="cash-bar"><i style="width:' + Math.round((r.value / max) * 100) + '%"></i></span><b class="mono money">' + fmtMoney(r.value, uiCur) + '</b></div>';
      }).join('') + '</div></section>';
  }
  function assetsListHtml() {
    const list = (d.assets || []).slice().sort(function (a, b) { return String(b.createdAt).localeCompare(String(a.createdAt)); });
    if (!list.length) return '';
    const uiCur = uiCurrency();
    return '<section class="card cash-assets-card"><div class="card-head"><span class="card-icon">' + PH.icon('analysis') + '</span><span class="card-title">Assets</span></div>' +
      '<div class="cash-asset-list">' + list.map(function (a) {
        const cur = assetCurrent(a);
        const dep = placementSum(a.id);
        const gain = cur - dep;
        const pct = dep > 0 ? Math.round((gain / dep) * 1000) / 10 : null;
        const lastTx = d.tx.filter(function (t) { return t.type === 'asset' && t.assetId === a.id; }).sort(function (x, y) { return String(y.at).localeCompare(String(x.at)); })[0];
        return '<button type="button" class="cash-asset-row" data-cash-asset="' + (lastTx ? lastTx.id : '') + '">' +
          '<span class="cash-asset-main"><b>' + esc(a.name) + '</b><span class="tiny muted">' + esc(a.type) + (a.closedAt ? ' · Closed' : '') + ' · Deposited ' + fmtMoney(dep, a.currency) + '</span></span>' +
          '<span class="cash-asset-vals"><b class="mono money">' + fmtMoney(cur, a.currency) + '</b><span class="cash-gain ' + (gain > 0 ? 'up' : gain < 0 ? 'down' : '') + ' money">' + (gain > 0 ? '+' : gain < 0 ? '-' : '') + fmtMoney(Math.abs(gain), a.currency) + (pct != null ? ' (' + (gain > 0 ? '+' : '') + pct + '%)' : '') + '</span></span>' +
        '</button>';
      }).join('') + '</div>' + '<p class="hint">Tap an asset to update its value or close the position.</p></section>';
  }
  function goalsHtml() {
    const delta = function (goal, saved) {
      if (!goal.deadline) return '';
      const today = U.todayKey();
      if (goal.deadline < today) return 'Deadline passed';
      const months = Math.max(1, Math.ceil(U.daysBetween(today, goal.deadline) / 30));
      const left = Math.max(0, goal.target - saved);
      if (left <= 0) return 'Goal reached';
      return fmtMoney(Math.ceil(left / months), goal.currency) + ' / month needed';
    };
    const uiCur = uiCurrency();
    const list = d.goals || [];
    let html = '<section class="card cash-goals-card"><div class="card-head"><span class="card-icon">' + PH.icon('target') + '</span><span class="card-title">Savings goals</span>' +
      '<div class="card-actions"><button type="button" class="btn sm outline" data-cash-goal-add>' + PH.icon('plus', 'ico-sm') + '<span>New goal</span></button></div></div>';
    if (!list.length) {
      html += '<p class="hint">No goals yet. Set a target and link deposits to it; the ring fills as you save.</p>';
    } else {
      html += '<div class="cash-goal-list">' + list.map(function (g) {
        const saved = goalProgress(g);
        const pct = g.target > 0 ? Math.min(100, Math.round((saved / g.target) * 100)) : 0;
        const savedUi = convert(saved, g.currency, uiCur, rateNow());
        const targetUi = convert(g.target, g.currency, uiCur, rateNow());
        return '<div class="cash-goal">' +
          '<div class="cash-goal-ring">' + PH.charts.ring({ value: pct, size: 62, thickness: 6, color: 'var(--success)', caption: '' }) + '</div>' +
          '<div class="grow"><b>' + esc(g.name) + '</b>' +
            '<div class="tiny muted money">' + fmtMoney(savedUi, uiCur) + ' of ' + fmtMoney(targetUi, uiCur) + (g.deadline ? ' · by ' + esc(U.fmtDate(g.deadline, 'month-day-year')) : '') + '</div>' +
            '<div class="tiny muted">' + esc(delta(g, saved)) + '</div></div>' +
          '<button type="button" class="icon-btn" data-cash-goal-edit="' + g.id + '" aria-label="Edit ' + esc(g.name) + '">' + PH.icon('pencil', 'ico-sm') + '</button>' +
        '</div>';
      }).join('') + '</div>';
    }
    return html + '</section>';
  }
  function avgsHtml() {
    const a = averages();
    const uiCur = uiCurrency();
    const chip = function (main, per, est) {
      return '<div class="cash-avg"><b class="money">' + fmtMoney(main, uiCur) + '</b><span>' + per + '</span>' + (est ? '<em title="Estimated: not enough history yet">est.</em>' : '') + '</div>';
    };
    return '<div class="cash-avgs" aria-label="Average spending">' +
      chip(a.daily, '/ day', false) +
      chip(a.monthly.value, '/ month', a.monthly.est) +
      chip(a.yearly.value, '/ year', a.yearly.est) +
    '</div>';
  }
  function insightsHtml() {
    const list = insights();
    if (!list.length) return '';
    return '<section class="card cash-insights"><div class="card-head"><span class="card-icon">' + PH.icon('sparkle') + '</span><span class="card-title">Insights</span></div>' +
      '<ul class="cash-insight-list">' + list.map(function (line) { return '<li>' + esc(line) + '</li>'; }).join('') + '</ul></section>';
  }
  function historyBodyHtml() {
    const rows = filteredHistory();
    const h = ui.hist;
    if (!rows.length) {
      const any = d.tx.length > 0;
      return '<div class="cash-empty">' + PH.icon('wallet') + '<strong>No transactions yet</strong><p>' + (any ? 'Nothing matches these filters.' : 'Add your first expense, savings deposit or asset.') + '</p>' +
        '<button type="button" class="btn primary" data-cash-add>Add entry</button></div>';
    }
    const shown = rows.slice(0, h.limit);
    const uiCur = uiCurrency();
    let html = '', lastDay = '';
    shown.forEach(function (t) {
      const day = txKey(t);
      if (day !== lastDay) {
        lastDay = day;
        html += '<div class="cash-day-head">' + esc(U.relativeDay(day)) + '</div>';
      }
      html += rowHtml(t, uiCur);
    });
    if (rows.length > shown.length) html += '<button type="button" class="btn outline block cash-more" data-cash-more>Show ' + Math.min(30, rows.length - shown.length) + ' more</button>';
    return html;
  }
  function rowHtml(t, uiCur) {
    const asset = assetByTx(t);
    const uiVal = uiValue(t.amount, t.currency, t.rate);
    let sub = '';
    if (t.currency !== uiCur) sub = '≈ ' + fmtMoney(uiVal, uiCur);
    if (t.type === 'asset' && asset) {
      const cur = assetCurrent(asset);
      const dep = placementSum(asset.id);
      const gain = cur - dep;
      const pct = dep > 0 ? Math.round((gain / dep) * 1000) / 10 : null;
      sub = '<i class="cash-gain ' + (gain > 0 ? 'up' : gain < 0 ? 'down' : '') + '">Value ' + fmtMoney(cur, asset.currency) + ' · ' + (gain > 0 ? '+' : gain < 0 ? '-' : '') + fmtMoney(Math.abs(gain), asset.currency) + (pct != null ? ' (' + (gain > 0 ? '+' : '') + pct + '%)' : '') + '</i>' + (asset.closedAt ? ' · Closed' : '');
    }
    const goal = t.goalId ? (d.goals || []).find(function (g) { return g.id === t.goalId; }) : null;
    const repeat = t.recurringId ? '<span class="cash-repeat" title="Recurring entry">' + PH.icon('refresh', 'ico-sm') + '</span>' : '';
    return '<div class="cash-row" data-cash-row="' + t.id + '">' +
      '<div class="cash-row-main"><span class="cash-row-name">' + esc(txName(t)) + repeat + '</span>' +
        '<span class="cash-row-meta"><span class="cash-tag ' + t.type + '">' + (t.savingsKind === 'withdraw' ? 'Savings −' : t.savingsKind === 'deposit' ? 'Savings +' : TYPE_NAME[t.type]) + '</span>' +
        (t.label ? '<span class="cash-row-label">' + esc(t.label) + '</span>' : '') +
        (goal ? '<span class="cash-row-label">' + esc(goal.name) + '</span>' : '') +
        '<span class="cash-row-when">' + esc(U.timeLabel(t.at)) + '</span></span></div>' +
      '<div class="cash-row-amt"><b class="mono money ' + (t.type === 'income' || (t.type === 'savings' && t.savingsKind !== 'withdraw') ? 'cash-pos' : t.type === 'expense' || (t.type === 'savings' && t.savingsKind === 'withdraw') ? 'cash-neg' : '') + '">' + amountText(t) + '</b>' +
        (sub ? '<span class="cash-row-sub money">' + sub + '</span>' : '') + '</div>' +
      '<div class="cash-row-date">' + esc(U.fmtDate(txKey(t), 'month-day-year')) + ' · ' + esc(U.timeLabel(t.at)) + '</div>' +
      '<button type="button" class="icon-btn cash-row-menu" data-cash-menu="' + t.id + '" aria-label="Actions for ' + esc(txName(t)) + '">' + PH.icon('more', 'ico-sm') + '</button>' +
    '</div>';
  }
  function filteredHistory() {
    const h = ui.hist;
    let rows = d.tx.slice();
    if (h.types.length) rows = rows.filter(function (t) { return h.types.indexOf(t.type) !== -1; });
    const today = U.todayKey();
    let from = '', to = '';
    if (h.range === 'today') { from = today; to = today; }
    else if (h.range === 'week') { const w = weekRange(); from = w[0]; to = w[1]; }
    else if (h.range === 'month') { from = today.slice(0, 7) + '-01'; to = today.slice(0, 7) + '-31'; }
    else if (h.range === 'custom') { from = h.from || ''; to = h.to || ''; }
    if (from) rows = rows.filter(function (t) { return txKey(t) >= from; });
    if (to) rows = rows.filter(function (t) { return txKey(t) <= to; });
    const q = h.search.trim().toLowerCase();
    if (q) rows = rows.filter(function (t) {
      return txName(t).toLowerCase().indexOf(q) !== -1 || String(t.label || '').toLowerCase().indexOf(q) !== -1;
    });
    const amt = function (t) { return uiValue(t.amount, t.currency, t.rate); };
    if (h.sort === 'date_asc') rows.sort(function (a, b) { return String(a.at).localeCompare(String(b.at)); });
    else if (h.sort === 'amount_desc') rows.sort(function (a, b) { return amt(b) - amt(a); });
    else if (h.sort === 'amount_asc') rows.sort(function (a, b) { return amt(a) - amt(b); });
    else rows.sort(function (a, b) { return String(b.at).localeCompare(String(a.at)); });
    return rows;
  }
  function historyHtml() {
    const h = ui.hist;
    const types = [['expense', 'Expense'], ['asset', 'Asset'], ['savings', 'Savings']].concat(d.settings.income ? [['income', 'Income']] : []);
    return '<section class="card cash-history" id="cash-history">' +
      '<div class="card-head"><span class="card-icon">' + PH.icon('list') + '</span><span class="card-title">History</span>' +
        '<div class="cash-hist-filters">' +
          '<button type="button" class="cash-chip-btn' + (!h.types.length ? ' on' : '') + '" data-cash-filter="all" aria-pressed="' + (!h.types.length) + '">All</button>' +
          types.map(function (t) {
            const on = h.types.indexOf(t[0]) !== -1;
            return '<button type="button" class="cash-chip-btn' + (on ? ' on' : '') + '" data-cash-filter="' + t[0] + '" aria-pressed="' + on + '">' + t[1] + '</button>';
          }).join('') +
        '</div>' +
      '</div>' +
      '<div class="cash-hist-tools">' +
        '<label class="search cash-search">' + PH.icon('search') + '<input type="search" data-cash-search placeholder="Search name or label" aria-label="Search history" value="' + esc(h.search) + '"></label>' +
        '<select class="input cash-select" data-cash-range aria-label="Date range">' +
          [['all', 'All time'], ['today', 'Today'], ['week', 'This week'], ['month', 'This month'], ['custom', 'Custom']].map(function (o) { return '<option value="' + o[0] + '"' + (h.range === o[0] ? ' selected' : '') + '>' + o[1] + '</option>'; }).join('') +
        '</select>' +
        '<select class="input cash-select" data-cash-sort aria-label="Sort">' +
          [['date_desc', 'Newest first'], ['date_asc', 'Oldest first'], ['amount_desc', 'Amount: high to low'], ['amount_asc', 'Amount: low to high']].map(function (o) { return '<option value="' + o[0] + '"' + (h.sort === o[0] ? ' selected' : '') + '>' + o[1] + '</option>'; }).join('') +
        '</select>' +
      '</div>' +
      (h.range === 'custom' ? '<div class="cash-inline-fields cash-custom-range"><input class="input" type="date" data-cash-from value="' + esc(h.from) + '" aria-label="From date"><input class="input" type="date" data-cash-to value="' + esc(h.to) + '" aria-label="To date"></div>' : '') +
      '<div class="cash-hist-head" aria-hidden="true"><span>Name</span><span>Amount</span><span>Date &amp; time</span><span></span></div>' +
      '<div class="cash-hist-body" data-cash-hist-body>' + historyBodyHtml() + '</div>' +
    '</section>';
  }
  function quickPanelHtml() {
    return '<aside class="cash-quick-panel" aria-label="Quick Add"><div class="cash-panel-title">' + PH.icon('plus', 'ico-sm') + ' Quick Add</div>' + entryFormHtml({ type: ui.formType || 'expense', buttons: 'panel' }) + '</aside>';
  }
  function paint(el) {
    if (!el) return;
    if (!ready()) {
      el.innerHTML = '<div class="cash-page">' + headerHtml() + PH.ui.storageBanner() + setupHtml() + '</div>';
      PH.hydrateIcons(el);
      return;
    }
    if (!d) { el.innerHTML = '<div class="cash-page">' + headerHtml() + '<section class="card cash-loading"><span class="boot-ring"></span><p>Opening Poly Cash…</p></section></div>'; PH.hydrateIcons(el); return; }
    const s = d.settings;
    el.innerHTML = '<div class="cash-page' + (s.hideAmounts ? ' cash-masked' : '') + '" data-cash-page>' +
      headerHtml() + PH.ui.storageBanner() +
      '<div class="cash-layout">' +
        '<div class="cash-main">' +
          heroHtml() + walletsHtml() + tabsHtml() + cardsHtml() + avgsHtml() + chartCardHtml() + insightsHtml() + historyHtml() +
        '</div>' +
        quickPanelHtml() +
      '</div>' +
      '<button type="button" class="btn primary cash-fab" data-cash-add>' + PH.icon('plus', 'ico-sm') + '<span>Quick Add</span></button>' +
    '</div>';
    PH.hydrateIcons(el);
    const panel = el.querySelector('.cash-quick-panel .cash-form');
    if (panel) bindQuickAdd(panel, { mode: 'add', buttons: 'panel' });
  }

  /* --------------------------------- events --------------------------------- */
  function refreshHistoryBody() {
    if (!pageEl) return;
    const body = pageEl.querySelector('[data-cash-hist-body]');
    if (body) body.innerHTML = historyBodyHtml();
    const hist = pageEl.querySelector('.cash-history');
    if (!hist) return;
    const h = ui.hist;
    hist.querySelectorAll('[data-cash-filter]').forEach(function (b) {
      const on = b.dataset.cashFilter === 'all' ? !h.types.length : h.types.indexOf(b.dataset.cashFilter) !== -1;
      b.classList.toggle('on', on);
      b.setAttribute('aria-pressed', String(on));
    });
  }
  function repaint() {
    if (pageEl && document.body.contains(pageEl)) paint(pageEl);
  }
  function setAspect(aspect) {
    d.settings.ui.aspect = aspect;
    touch();
    repaint();
  }
  function filterFromCard(card) {
    const h = ui.hist;
    h.search = ''; h.from = ''; h.to = ''; h.limit = 30; h.range = 'all'; h.sort = 'date_desc'; h.types = [];
    if (card === 'total_today' || card === 'avg_today' || card === 'lowest_today') { h.types = ['expense']; h.range = 'today'; }
    else if (card === 'highest_week') { h.types = ['expense']; h.range = 'week'; h.sort = 'amount_desc'; }
    else if (card === 'latest_asset') { h.types = ['asset']; const latest = cards().latest; if (latest) h.search = assetName(latest); }
    else if (card === 'total_placed' || card === 'current_value') { h.types = ['asset']; }
    else if (card === 'total_savings') { h.types = ['savings']; }
    else if (card === 'income_month' || card === 'net_month') { h.types = ['income']; h.range = 'month'; }
    repaint();
    const hist = pageEl && pageEl.querySelector('#cash-history');
    if (hist) hist.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }
  function onPageClick(e) {
    if (!pageEl || !pageEl.contains(e.target)) return;
    const closest = function (sel) { return e.target.closest(sel); };
    let t;
    if ((t = closest('[data-cash-setup]'))) { openSetup(); return; }
    if ((t = closest('[data-cash-retry]'))) { flush(); return; }
    if ((t = closest('[data-cash-add]'))) { openAddSheet(ui.formType || 'expense'); return; }
    if ((t = closest('[data-cash-currency]'))) {
      const next = uiCurrency() === 'PHP' ? 'USD' : 'PHP';
      d.settings.uiCurrency = next;
      touch(); repaint();
      PH.ui.toast('Showing amounts in ' + next, 'ok');
      return;
    }
    if ((t = closest('[data-cash-eye]'))) {
      d.settings.hideAmounts = !d.settings.hideAmounts;
      touch(); repaint();
      return;
    }
    if ((t = closest('[data-cash-export]'))) { openExport(); return; }
    if ((t = closest('[data-cash-settings]'))) { openSettings(); return; }
    if ((t = closest('[data-cash-tab]'))) { setAspect(t.dataset.cashTab); return; }
    if ((t = closest('[data-cash-goto]'))) { setAspect(t.dataset.cashGoto); return; }
    if ((t = closest('[data-cash-card]'))) { filterFromCard(t.dataset.cashCard); return; }
    if ((t = closest('[data-cash-nospend]'))) {
      const today = U.todayKey();
      if (!d.noSpend) d.noSpend = [];
      if (d.noSpend.indexOf(today) === -1) d.noSpend.push(today);
      markHabitToday();
      touch(); repaint();
      PH.ui.toast('Marked as a no-spend day', 'ok');
      return;
    }
    if ((t = closest('[data-cash-asset]'))) { if (t.dataset.cashAsset) openTxMenu(t.dataset.cashAsset); return; }
    if ((t = closest('[data-cash-menu]'))) { openTxMenu(t.dataset.cashMenu); return; }
    if ((t = closest('[data-cash-goal-add]'))) { openGoalModal(null); return; }
    if ((t = closest('[data-cash-goal-edit]'))) {
      const g = (d.goals || []).find(function (x) { return x.id === t.dataset.cashGoalEdit; });
      if (g) openGoalModal(g);
      return;
    }
    if ((t = closest('[data-cash-tf]'))) { d.settings.ui.chartTf = t.dataset.cashTf; ui.chartIndex = null; touch(); repaint(); return; }
    if ((t = closest('[data-cash-mode]'))) { d.settings.ui.chartMode = t.dataset.cashMode === 'balance' ? 'balance' : 'activity'; ui.chartIndex = null; touch(); repaint(); return; }
    if ((t = closest('[data-cash-week]'))) {
      ui.weekOffset += Number(t.dataset.cashWeek) || 0;
      if (ui.weekOffset > 52) ui.weekOffset = 52;
      if (ui.weekOffset < -104) ui.weekOffset = -104;
      ui.chartIndex = null;
      repaint();
      return;
    }
    if ((t = closest('[data-cash-series]'))) {
      const hs = d.settings.ui.hiddenSeries = d.settings.ui.hiddenSeries || {};
      hs[t.dataset.cashSeries] = !hs[t.dataset.cashSeries];
      touch(); repaint();
      return;
    }
    if ((t = closest('[data-cash-idx]'))) {
      const idx = Number(t.dataset.cashIdx);
      ui.chartIndex = ui.chartIndex === idx ? null : idx;
      const cardsEl = pageEl.querySelector('[data-cash-chartcard]');
      if (cardsEl) {
        const tmp = document.createElement('div');
        tmp.innerHTML = chartCardHtml();
        cardsEl.replaceWith(tmp.firstChild);
      }
      return;
    }
    if ((t = closest('[data-cash-filter]'))) {
      const f = t.dataset.cashFilter;
      const h = ui.hist;
      h.limit = 30;
      if (f === 'all') h.types = [];
      else if (h.types.indexOf(f) === -1) h.types.push(f);
      else h.types = h.types.filter(function (x) { return x !== f; });
      repaint();
      return;
    }
    if ((t = closest('[data-cash-more]'))) { ui.hist.limit += 30; refreshHistoryBody(); return; }
    if (e.target.closest('[data-cash-hist-body]')) return;
  }
  function onPageInput(e) {
    if (!pageEl || !pageEl.contains(e.target)) return;
    const el = e.target;
    if (el.matches('[data-cash-search]')) {
      ui.hist.search = el.value;
      ui.hist.limit = 30;
      refreshHistoryBody();
    } else if (el.matches('[data-cash-from]')) {
      ui.hist.from = el.value; ui.hist.limit = 30; refreshHistoryBody();
    } else if (el.matches('[data-cash-to]')) {
      ui.hist.to = el.value; ui.hist.limit = 30; refreshHistoryBody();
    }
  }
  function onPageChange(e) {
    if (!pageEl || !pageEl.contains(e.target)) return;
    const el = e.target;
    if (el.matches('[data-cash-range]')) {
      ui.hist.range = el.value; ui.hist.limit = 30;
      if (el.value === 'custom' && !ui.hist.from) { ui.hist.from = U.todayKey().slice(0, 7) + '-01'; ui.hist.to = U.todayKey(); }
      repaint();
    } else if (el.matches('[data-cash-sort]')) {
      ui.hist.sort = el.value; ui.hist.limit = 30; refreshHistoryBody();
    }
  }
  function bindPage(el) {
    if (el.dataset.cashBound === '1') return;
    el.dataset.cashBound = '1';
    el.addEventListener('click', onPageClick);
    el.addEventListener('input', onPageInput);
    el.addEventListener('change', onPageChange);
    el.addEventListener('submit', function (e) { if (e.target.closest('[data-cash-form]')) e.preventDefault(); });
  }

  /* ------------------------- reminder and outside changes --------------------- */
  let reminderTimer = null;
  function startReminderTimer() {
    if (reminderTimer) return;
    reminderTimer = setInterval(checkCashReminder, 30000);
    checkCashReminder();
  }
  function checkCashReminder() {
    if (!d || !d.settings.reminder || !d.settings.reminder.enabled) return;
    const now = new Date();
    const hm = U.pad(now.getHours()) + ':' + U.pad(now.getMinutes());
    if (hm < (d.settings.reminder.time || '20:00')) return;
    const mark = 'polyhex.cashreminder.' + U.todayKey();
    try { if (localStorage.getItem(mark) === '1') return; localStorage.setItem(mark, '1'); } catch (e) { return; }
    try {
      if (typeof Notification !== 'undefined' && Notification.permission === 'granted') {
        new Notification('Poly Cash', { body: 'Log today’s spending.' });
      }
    } catch (e) { /* notifications are optional */ }
  }
  function stable(v) {
    if (v === null || typeof v !== 'object') return JSON.stringify(v === undefined ? null : v);
    if (Array.isArray(v)) return '[' + v.map(stable).join(',') + ']';
    return '{' + Object.keys(v).sort().filter(function (k) { return v[k] !== undefined; }).map(function (k) { return JSON.stringify(k) + ':' + stable(v[k]); }).join(',') + '}';
  }
  function stripUi(settings) { const o = Object.assign({}, settings); delete o.ui; return o; }
  function sigOfCurrent() {
    return stable({ tx: d.tx, assets: d.assets, goals: d.goals, recurring: d.recurring, noSpend: d.noSpend, settings: stripUi(d.settings) });
  }
  async function readExternalSig() {
    const read = async function (p) { try { return JSON.parse(await PH.storage.readFile(p)); } catch (e) { return null; } };
    const res = await Promise.all([read(F.tx), read(F.assets), read(F.goals), read(F.settings)]);
    if (!res[0] && !res[1] && !res[2] && !res[3]) return null;
    const txF = res[0] || {}, asF = res[1] || {}, goF = res[2] || {}, seF = res[3] || {};
    return stable({
      tx: Array.isArray(txF.transactions) ? txF.transactions : [],
      assets: Array.isArray(asF.assets) ? asF.assets : [],
      goals: Array.isArray(goF.goals) ? goF.goals : [],
      recurring: Array.isArray(txF.recurring) ? txF.recurring : [],
      noSpend: Array.isArray(txF.noSpend) ? txF.noSpend : [],
      settings: stripUi(normalizeSettings(seF.settings)),
    });
  }
  let extPromptOpen = false;
  let extRejected = '';
  async function checkExternal() {
    if (!d || !loaded || !ready() || extPromptOpen || saveTimer) return;
    if (document.querySelector('#modal-layer .dialog-layer')) return;
    let sig = null;
    try { sig = await readExternalSig(); } catch (e) { sig = null; }
    if (!sig) return;
    if (sig === sigOfCurrent() || sig === extRejected) return;
    extPromptOpen = true;
    const ok = await PH.ui.confirm({
      title: 'Poly Cash changed in another window',
      message: 'The files in your folder were changed by another tab or device.',
      detail: 'Load the newer files? “Keep mine” leaves this window as it is; your next save will replace the folder copy.',
      confirmLabel: 'Load newer', cancelLabel: 'Keep mine',
    });
    extPromptOpen = false;
    if (!ok) { extRejected = sig; return; }
    extRejected = '';
    await load();
    repaint();
    PH.ui.toast('Loaded the newer Poly Cash files', 'ok');
  }

  /* --------------------------------- render --------------------------------- */
  async function render(el) {
    pageEl = el;
    bindPage(el);
    if (!ready()) { paint(el); return; }
    if (!loaded) {
      el.innerHTML = '<div class="cash-page">' + headerHtml() + '<section class="card cash-loading"><span class="boot-ring"></span><p>Opening Poly Cash…</p></section></div>';
      await ensureLoaded();
      if (!el.isConnected) return;
    }
    processRecurring();
    paint(el);
    maybeRefreshRate();
    startReminderTimer();
    if (d && !d.settings.firstRun && !firstRunShown) openFirstRun();
  }
  PH.storage.onChange(function () {
    const st = PH.storage.state();
    if (st.ready && !loaded) {
      ensureLoaded().then(function () { repaint(); });
    }
  });

  window.addEventListener('focus', function () { setTimeout(checkExternal, 900); });
  document.addEventListener('visibilitychange', function () {
    if (document.visibilityState === 'visible') setTimeout(checkExternal, 900);
  });

  PH.cash = {
    data: function () { return d; },
    reportModel: reportModel,
    reportFile: reportFile,
    flush: flush,
    markHabitToday: markHabitToday,
  };
  PH.pages.cashflow = {
    render: render,
    teardown: function () { hideUndo(); pageEl = null; },
  };
})();
