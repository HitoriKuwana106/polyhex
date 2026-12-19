/* PolyHex — local account state.
   Structured data is stored per profile (the account layer).
   Notes, journals and archives live as files in the root folder (PH.storage). */
(function () {
  'use strict';
  const PH = (window.PH = window.PH || {});
  const U = PH.util;

  const PROFILES_KEY = 'polyhex.profiles.v1';
  const SESSION_KEY = 'polyhex.session.v1';
  const ACCOUNT_PREFIX = 'polyhex.account.v1.';
  const SECTIONS = ['mind', 'body', 'soul'];
  const SECTION_LABELS = { mind: 'Mind', body: 'Body', soul: 'Soul' };
  const SECTION_HEX = { mind: '#5b8def', body: '#e8934a', soul: '#4ec97f' };
  const TYPE_LABELS = { habit: 'Habit Tracker', bucket: 'Bucket List', skill: 'Skill Tracker', progress: 'Progress Checklist' };
  const CATEGORY_PALETTE = ['#8b5cf6', '#5b8def', '#3fbfa0', '#e0a53f', '#e2695f', '#d96aa6', '#7c8cf8', '#6fbf73'];

  const DEFAULT_MODULES = {
    graph: true, canvas: false, slides: false, bases: false, search: true, tags: true,
    bookmarks: true, outline: true, templates: false, dailyNotes: true, uniqueNotes: false,
    palette: true, quickSwitcher: true, pagePreview: true, workspaces: false, slash: true,
    audio: false, recovery: true, wordCount: true, webViewer: false, backlinks: true,
    slidingPanes: false, snippets: false,
  };

  function defaultState(profile) {
    return {
      v: 2,
      profile: { id: profile.id, name: profile.name, gender: profile.gender || 'male', createdAt: profile.createdAt },
      theme: { accent: null, wallpaper: null },
      quotes: { character: '', imageId: null, background: null, items: [] },
      quoteIndex: 0,
      dailyQuote: { text: '', author: '', date: '', source: '', custom: false },
      quoteFavorites: [],
      reminders: [],
      /* Calendar view state: last view, focused date and layer toggles. */
      calendar: { view: 'today', date: '', layers: { journals: true, streak: true, tasks: true, routines: true, challenges: true, weekly: true, reminders: true, google: false } },
      quickLinks: [],
      shortcutCategories: [],
      journals: [],
      routines: [],
      routineDone: {},
      routineExempted: {},
      categories: [],
      challenges: [],
      challengeBannerCoverId: null,
      goals: { mind: [], body: [], soul: [] },
      descriptions: { mind: '', body: '', soul: '' },
      analysis: { tab: 'soul', habitChart: 'bar' },
      /* noticesSeen keeps the date a break notice was answered, so it can never
         be shown again for that same break. */
      streak: { notice: null, noticesSeen: [] },
      activity: {},
      createdAt: new Date().toISOString(),
      alertsRead: [],
      notes: {
        index: [], tabs: [], openPath: null, view: 'graph',
        expanded: [], sidebarCollapsed: false, modules: Object.assign({}, DEFAULT_MODULES),
        autoReveal: false, sort: 'name',
      },
      /* Poly Notes holds spaces, and each space is its own vault folder on
         disk. The list starts empty and is seeded with the default space. */
      spaces: [],
      activeSpaceId: null,
      settings: { shortcutEdit: false },
    };
  }

  function readJSON(key, fallback) {
    try {
      const raw = localStorage.getItem(key);
      if (!raw) return fallback;
      return JSON.parse(raw);
    } catch (e) { return fallback; }
  }

  function writeJSON(key, value) {
    localStorage.setItem(key, JSON.stringify(value));
  }

  const store = {
    SECTIONS: SECTIONS,
    SECTION_LABELS: SECTION_LABELS,
    SECTION_HEX: SECTION_HEX,
    TYPE_LABELS: TYPE_LABELS,
    CATEGORY_PALETTE: CATEGORY_PALETTE,
    DEFAULT_MODULES: DEFAULT_MODULES,
    account: null,
    subscribers: [],
    saveTimer: null,
    storageDirty: false,
  };

  const state = {};
  PH.state = state;

  /* ------------------------------- profiles -------------------------------- */
  store.profiles = function () {
    const list = readJSON(PROFILES_KEY, []);
    return Array.isArray(list) ? list : [];
  };

  store.sessionId = function () { return localStorage.getItem(SESSION_KEY) || ''; };

  store.createProfile = function (name, avatarImageId, gender) {
    const profile = {
      id: U.uid('user'),
      name: String(name || '').trim() || 'You',
      gender: gender === 'female' ? 'female' : 'male',
      createdAt: new Date().toISOString(),
      avatarImageId: avatarImageId || null,
    };
    const list = store.profiles();
    list.push(profile);
    writeJSON(PROFILES_KEY, list);
    localStorage.setItem(SESSION_KEY, profile.id);
    const fresh = defaultState(profile);
    writeJSON(ACCOUNT_PREFIX + profile.id, fresh);
    loadInto(fresh);
    return profile;
  };

  store.signIn = function (id) {
    localStorage.setItem(SESSION_KEY, id);
    store.load();
  };

  store.signOut = function () {
    localStorage.removeItem(SESSION_KEY);
  };

  /* The saved workspace is the state object, so its id lives on the profile.
     Older code read store.account.id, which is undefined and sent every save
     to polyhex.account.v1.undefined. Always resolve the id through the profile. */
  function accountId() {
    const account = store.account || {};
    return account.id || (account.profile && account.profile.id) || (state.profile && state.profile.id) || '';
  }
  store.accountId = accountId;

  store.updateProfile = function (patch) {
    const id = accountId();
    if (!id) return;
    const account = readJSON(ACCOUNT_PREFIX + id, null);
    if (!account) return;
    Object.assign(account.profile, patch);
    writeJSON(ACCOUNT_PREFIX + id, account);
    state.profile = account.profile;
    const list = store.profiles().map(function (p) { return p.id === account.profile.id ? Object.assign({}, p, patch) : p; });
    writeJSON(PROFILES_KEY, list);
    store.commit();
  };

  /* The body model the hologram draws. Anything but 'female' is the male mesh. */
  store.gender = function () {
    return (state.profile && state.profile.gender) === 'female' ? 'female' : 'male';
  };

  /* -------------------------------- loading -------------------------------- */
  function mergeDefaults(base, saved) {
    if (!saved || typeof saved !== 'object') return base;
    const out = Array.isArray(base) ? [] : Object.assign({}, base);
    if (Array.isArray(base)) return Array.isArray(saved) ? saved : base;
    Object.keys(saved).forEach(function (key) { out[key] = saved[key]; });
    Object.keys(base).forEach(function (key) {
      if (saved[key] === undefined) out[key] = base[key];
      else if (base[key] && typeof base[key] === 'object' && !Array.isArray(base[key]) && typeof saved[key] === 'object' && !Array.isArray(saved[key])) {
        out[key] = mergeDefaults(base[key], saved[key]);
      }
    });
    return out;
  }

  function loadInto(account) {
    Object.keys(state).forEach(function (key) { delete state[key]; });
    Object.assign(state, account);
    store.account = account;
    if (account && !account.id && account.profile) account.id = account.profile.id;
    PH.theme.apply(state.theme.accent, state.theme.wallpaper);
  }

  store.load = function () {
    const id = store.sessionId();
    const profiles = store.profiles();
    const profile = profiles.find(function (p) { return p.id === id; });
    if (!profile) return null;
    let saved = readJSON(ACCOUNT_PREFIX + id, null);
    // Recover work written by the old build, which saved under "undefined".
    const orphan = readJSON(ACCOUNT_PREFIX + 'undefined', null);
    if (orphan) {
      const empty = !saved || (!(saved.challenges || []).length && !((saved.notes || {}).index || []).length);
      if (empty && ((orphan.challenges || []).length || ((orphan.notes || {}).index || []).length)) saved = orphan;
      localStorage.removeItem(ACCOUNT_PREFIX + 'undefined');
    }
    const merged = mergeDefaults(defaultState(profile), saved || {});
    merged.profile = Object.assign({}, profile, merged.profile || {});
    if (merged.profile.gender !== 'female') merged.profile.gender = 'male';
    merged.v = 2;
    if (!merged.notes) merged.notes = defaultState(profile).notes;
    if (!merged.notes.modules) merged.notes.modules = Object.assign({}, DEFAULT_MODULES);
    Object.keys(DEFAULT_MODULES).forEach(function (key) {
      if (merged.notes.modules[key] === undefined) merged.notes.modules[key] = DEFAULT_MODULES[key];
    });
    loadInto(merged);
    store.recountAll();
    saveNow();
    return merged;
  };

  store.resetAccount = function () {
    if (!store.account) return;
    const fresh = defaultState(store.account.profile);
    loadInto(fresh);
    saveNow();
    store.notify();
  };

  /* -------------------------------- saving --------------------------------- */
  store.commit = function () {
    clearTimeout(store.saveTimer);
    store.saveTimer = setTimeout(saveNow, 120);
    store.notify();
  };

  function saveNow() {
    const id = accountId();
    if (!id) return;
    try {
      writeJSON(ACCOUNT_PREFIX + id, state);
    } catch (e) {
      PH.ui && PH.ui.toast('Could not save to this browser’s account storage. Export your workspace and free some space.', 'err');
      console.error(e);
    }
  }
  store.saveNow = saveNow;

  store.subscribe = function (fn) { store.subscribers.push(fn); };
  store.notify = function () {
    store.subscribers.forEach(function (fn) { try { fn(); } catch (e) { console.error(e); } });
  };

  store.exportAccount = function () {
    return {
      note: 'PolyHex workspace export. Poly Notes, journals and archives live in the root folder; structured data is here.',
      exportedAt: new Date().toISOString(),
      account: state,
    };
  };

  store.importAccount = function (payload) {
    if (!payload || !payload.account) return false;
    const merged = mergeDefaults(defaultState(state.profile), payload.account);
    merged.profile = Object.assign({}, state.profile, payload.account.profile || {}, { id: state.profile.id, name: state.profile.name });
    loadInto(merged);
    saveNow();
    store.notify();
    return true;
  };

  /* -------------------------------- activity ------------------------------- */
  function dayActivity(date) {
    if (!state.activity[date]) state.activity[date] = {};
    const day = state.activity[date];
    day.siteSeconds = day.siteSeconds || 0;
    day.timerSeconds = day.timerSeconds || 0;
    day.interactions = day.interactions || 0;
    day.journalSeconds = day.journalSeconds || 0;
    return day;
  }

  store.dayActivity = dayActivity;
  store.touchToday = function () { dayActivity(U.todayKey()).opened = true; };

  store.addActiveSeconds = function (seconds) {
    if (!store.account || !seconds) return;
    dayActivity(U.todayKey()).siteSeconds += seconds;
    store.commit();
  };

  store.addInteraction = function (count) {
    if (!store.account) return;
    dayActivity(U.todayKey()).interactions += (count || 1);
    store.commit();
  };

  store.addTimerSeconds = function (seconds) {
    if (!store.account) return;
    dayActivity(U.todayKey()).timerSeconds += Math.max(0, seconds || 0);
    store.commit();
  };

  store.addJournalSeconds = function (seconds) {
    if (!store.account) return;
    dayActivity(U.todayKey()).journalSeconds += Math.max(0, seconds || 0);
  };

  /* --------------------------------- helpers ------------------------------- */
  store.activeChallenges = function () {
    return state.challenges.filter(function (c) { return c.status === 'active' || c.status === 'overdue'; });
  };

  store.challengeById = function (id) {
    return state.challenges.find(function (c) { return c.id === id; }) || null;
  };

  store.historyChallenges = function () {
    return state.challenges
      .filter(function (c) { return c.status === 'completed' || c.status === 'failed' || c.status === 'archived'; })
      .sort(function (a, b) { return new Date(b.endedAt || b.end) - new Date(a.endedAt || a.end); });
  };

  store.categoryById = function (id) {
    return state.categories.find(function (c) { return c.id === id; }) || null;
  };

  store.categoriesFor = function (section) {
    return state.categories.filter(function (c) { return c.section === section; });
  };

  store.sectionOfHobby = function (name) {
    if (!name) return 'mind';
    const routine = state.routines.find(function (r) { return r.name.toLowerCase() === String(name).toLowerCase(); });
    if (routine) return routine.section;
    for (const challenge of state.challenges) {
      const plans = challenge.weekPlans || {};
      for (const week of Object.keys(plans)) {
        const habit = (plans[week] || []).find(function (h) { return h.name.toLowerCase() === String(name).toLowerCase(); });
        if (habit) return habit.section || challenge.section || 'mind';
      }
    }
    return 'mind';
  };

  store.allHobbies = function () {
    const map = new Map();
    state.routines.forEach(function (r) {
      const key = r.name.toLowerCase();
      if (!map.has(key)) map.set(key, { name: r.name, section: r.section, categoryId: r.categoryId, source: 'routine' });
    });
    state.challenges.forEach(function (c) {
      Object.keys(c.weekPlans || {}).forEach(function (week) {
        (c.weekPlans[week] || []).forEach(function (h) {
          const key = h.name.toLowerCase();
          if (!map.has(key)) map.set(key, { name: h.name, section: h.section || c.section || 'mind', categoryId: h.categoryId, source: 'challenge' });
        });
      });
    });
    return Array.from(map.values());
  };

  store.todayTasks = function (date) {
    return PH.scoring ? PH.scoring.dayStats(date || U.todayKey()) : { tasks: 0, scheduled: 0 };
  };

  store.recountAll = function () {
    if (!PH.scoring) return;
    const keys = Object.keys(state.activity || {});
    ['-1', '0', '1'].forEach(function (offset) {
      const key = U.addDays(U.todayKey(), Number(offset));
      if (keys.indexOf(key) === -1) keys.push(key);
    });
    keys.forEach(function (key) { PH.scoring.cacheDay(key); });
  };

  store.notifications = function () {
    const items = [];
    const today = U.todayKey();
    const now = Date.now();
    (state.reminders || []).forEach(function (r) {
      if (!r.date) return;
      const due = new Date(r.date + 'T' + (r.time || '09:00')).getTime();
      if (due >= now - 3600000 && due <= now + 86400000 * 2) {
        items.push({
          key: 'reminder:' + r.id + ':' + r.date,
          kind: 'reminder',
          title: r.title || 'Reminder',
          body: U.relativeDay(r.date) + ' at ' + PH.util.timeLabel(new Date(r.date + 'T' + (r.time || '09:00'))),
          route: 'calendar',
          date: r.date,
        });
      }
    });
    if (state.streak.notice && !state.streak.notice.dismissed) {
      items.push({
        key: 'streak:' + state.streak.notice.brokenOn,
        kind: 'streak',
        title: 'Your streak broke',
        body: 'Restore it by finishing three tasks in 24 hours.',
        route: 'home',
      });
    }
    store.activeChallenges().forEach(function (c) {
      if (c.status === 'overdue') {
        items.push({ key: 'overdue:' + c.id, kind: 'challenge', title: c.title + ' is overdue', body: 'Close it as complete or failed.', route: 'challenge/' + c.id });
      } else if (new Date(c.end).getTime() - now < 86400000 * 2 && new Date(c.end).getTime() > now) {
        items.push({ key: 'deadline:' + c.id, kind: 'challenge', title: c.title + ' ends soon', body: U.countdown(c.end), route: 'challenge/' + c.id });
      }
    });
    if (!items.length) {
      items.push({ key: 'quiet:' + today, kind: 'info', title: 'All clear', body: 'No reminders or deadlines need you today.', route: 'home' });
    }
    return items.map(function (item) {
      item.unread = (state.alertsRead || []).indexOf(item.key) === -1;
      return item;
    });
  };

  store.markAlertsRead = function () {
    state.alertsRead = store.notifications().map(function (i) { return i.key; });
    store.commit();
  };

  /* ------------------------------- reminders ------------------------------- */
  store.addReminder = function (reminder) {
    state.reminders.push(Object.assign({ id: U.uid('rem') }, reminder));
    store.commit();
  };

  store.removeReminder = function (id) {
    state.reminders = state.reminders.filter(function (r) { return r.id !== id; });
    store.commit();
  };

  store.remindersOn = function (date) {
    const target = U.parseKey(date);
    return (state.reminders || []).filter(function (reminder) {
      if (!reminder.date) return false;
      if (U.daysBetween(reminder.date, date) < 0) return false;
      if (reminder.date === date) return true;
      if (reminder.repeat === 'daily') return true;
      if (reminder.repeat === 'weekly') return U.parseKey(reminder.date).getDay() === target.getDay();
      return false;
    }).sort(function (a, b) { return String(a.time).localeCompare(String(b.time)); });
  };

  /* --------------------------------- journals ------------------------------ */
  store.journal = function (date) {
    return state.journals.find(function (j) { return j.date === date; }) || null;
  };

  store.journalMarkdown = function (entry, body, moods) {
    return PH.editor.composeMarkdown({ title: entry.title, date: entry.date, moods: moods || [] }, body);
  };

  store.upsertJournal = function (date, data) {
    let entry = store.journal(date);
    if (!entry) {
      entry = { date: date, title: '', mood: '', updatedAt: new Date().toISOString(), moods: [] };
      state.journals.push(entry);
    }
    Object.assign(entry, data, { updatedAt: new Date().toISOString() });
    if (data.moods) {
      entry.moods = data.moods;
      entry.mood = (data.moods[0] && data.moods[0].label) || '';
    }
    store.commit();
    return entry;
  };

  store.journalsNewest = function () {
    return state.journals.slice().sort(function (a, b) { return a.date < b.date ? 1 : -1; });
  };

  store.removeJournal = function (date) {
    const before = state.journals.length;
    state.journals = state.journals.filter(function (entry) { return entry.date !== date; });
    if (state.journals.length !== before) store.commit();
    return state.journals.length !== before;
  };

  /* --------------------------------- themes -------------------------------- */
  store.setAccent = function (accent) {
    state.theme.accent = accent || null;
    const result = PH.theme.apply(state.theme.accent, state.theme.wallpaper);
    store.commit();
    return result;
  };

  store.setWallpaper = function (wallpaper) {
    state.theme.wallpaper = wallpaper || null;
    PH.theme.applyWallpaper(state.theme.wallpaper);
    store.commit();
  };

  /* ---------------------------------- boot --------------------------------- */
  store.bootstrap = async function () {
    await PH.media.hydrate();
    const loaded = store.load();
    if (!loaded) return false;
    PH.theme.apply(state.theme.accent, state.theme.wallpaper);
    store.touchToday();
    saveNow();
    return true;
  };

  PH.store = store;
  window.addEventListener('beforeunload', saveNow);
  document.addEventListener('visibilitychange', function () { if (document.visibilityState === 'hidden') saveNow(); });
})();
