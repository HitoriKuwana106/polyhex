/* PolyHex — Calendar: four views (Today, Daily, Monthly, Yearly), shared header,
   layers, search, day sheets, routine history, journals and the analysis blocks. */
(function () {
  'use strict';
  const PH = (window.PH = window.PH || {});
  const U = PH.util;
  PH.pages = PH.pages || {};

  const MONTH_COLORS = { Bad: 'var(--danger)', Average: 'var(--warning)', Good: 'var(--info)', Excellent: 'var(--success)', Perfect: 'var(--accent)' };
  const VIEWS = [['today', 'Today'], ['daily', 'Daily'], ['monthly', 'Monthly'], ['yearly', 'Yearly']];
  const LAYERS = [
    ['journals', 'Journals', 'journal'],
    ['streak', 'Streak days', 'flame'],
    ['tasks', 'Tasks', 'check'],
    ['routines', 'Routines', 'clock'],
    ['challenges', 'Challenges', 'flag'],
    ['weekly', 'Weekly challenge slots', 'target'],
    ['reminders', 'Reminders', 'bell'],
    ['google', 'Google Calendar events', 'calendar'],
  ];

  let pageEl = null;
  let agendaOpen = false;
  let agendaDays = 14;

  function guard(fn) {
    return function (event) {
      if (!PH.storage.state().ready) {
        if (PH.settings) PH.settings.openStorageSetup();
        PH.ui.toast('Set up storage first — nothing can be saved until then.', 'err');
        return;
      }
      return fn(event);
    };
  }
  function esc(v) { return U.escapeHTML(v == null ? '' : String(v)); }

  /* ------------------------------ view state ------------------------------- */
  function defaultLayers() {
    return { journals: true, streak: true, tasks: true, routines: true, challenges: true, weekly: true, reminders: true, google: false };
  }
  function cal() {
    const st = PH.state;
    if (!st.calendar || typeof st.calendar !== 'object') st.calendar = {};
    const c = st.calendar;
    if (VIEWS.every(function (v) { return v[0] !== c.view; })) c.view = 'today';
    if (!/^\d{4}-\d{2}-\d{2}$/.test(String(c.date || ''))) c.date = U.todayKey();
    c.layers = Object.assign(defaultLayers(), c.layers || {});
    return c;
  }
  function layerOn(name) { return !!cal().layers[name]; }
  function focused() {
    const c = cal();
    if (c.view === 'today') return U.todayKey();
    return c.date;
  }
  function setFocus(key) { cal().date = key; }
  function setView(view) {
    const c = cal();
    if (c.view === 'today' && /^\d{4}-\d{2}-\d{2}$/.test(c.date)) { /* keep focus */ }
    c.view = VIEWS.some(function (v) { return v[0] === view; }) ? view : 'today';
    if (c.view !== 'today' && !c.date) c.date = U.todayKey();
    PH.store.commit();
  }
  function viewYear() { return U.parseKey(focused()).getFullYear(); }
  function viewMonth() { return U.parseKey(focused()).getMonth(); }
  function showMonth(year, month) {
    /* The old public helper: keep the remembered view, only move the date. */
    setFocus(U.dateKey(new Date(year, month, 1)));
  }
  function shiftDate(key, days) { return U.addDays(key, days); }
  function shiftMonth(key, delta) {
    const d = U.parseKey(key);
    const target = new Date(d.getFullYear(), d.getMonth() + delta, 1);
    const day = Math.min(d.getDate(), new Date(target.getFullYear(), target.getMonth() + 1, 0).getDate());
    return U.dateKey(new Date(target.getFullYear(), target.getMonth(), day));
  }
  function shiftYear(key, delta) {
    const d = U.parseKey(key);
    const target = new Date(d.getFullYear() + delta, d.getMonth(), 1);
    const day = Math.min(d.getDate(), new Date(target.getFullYear(), target.getMonth() + 1, 0).getDate());
    return U.dateKey(new Date(target.getFullYear(), target.getMonth(), day));
  }
  function shiftRange(delta, unit) {
    const c = cal();
    if (c.view === 'today') return;
    const key = focused();
    if (c.view === 'yearly') c.date = shiftYear(key, delta);
    else if (c.view === 'monthly') c.date = shiftMonth(key, delta);
    else if (unit === 'week') c.date = shiftDate(key, delta * 7);
    else c.date = shiftDate(key, delta);
    PH.store.commit();
    paint();
  }
  function weekStartKey(key, startDow) {
    const dow = U.parseKey(key).getDay();
    const first = typeof startDow === 'number' ? startDow : 0;
    const diff = (dow - first + 7) % 7;
    return U.addDays(key, -diff);
  }
  function rangeTitle() {
    const c = cal();
    const key = focused();
    if (c.view === 'today') return 'Today';
    if (c.view === 'yearly') return String(U.parseKey(key).getFullYear());
    if (c.view === 'monthly') return U.monthLabel(U.parseKey(key).getFullYear(), U.parseKey(key).getMonth());
    const start = weekStartKey(key, 0);
    const end = U.addDays(start, 6);
    return U.fmtDate(start, 'month-day') + ' – ' + U.fmtDate(end, 'month-day');
  }

  /* ------------------------------- day facts ------------------------------- */
  function monthKeys(year, month) {
    const days = new Date(year, month + 1, 0).getDate();
    const keys = [];
    for (let d = 1; d <= days; d++) keys.push(U.dateKey(new Date(year, month, d)));
    return keys;
  }
  function dayFacts(key) {
    const challenges = PH.scoring.includedChallenges(key);
    let challengeDone = 0, challengeScheduled = 0, challengeActed = false;
    challenges.forEach(function (challenge) {
      const stats = PH.scoring.challengeStats(challenge, key);
      /* A skill challenge is measured in time, not task count, so it never
         paints a “0/1800 tasks” line on the calendar. */
      if (challenge.type !== 'skill') {
        challengeDone += stats.done || 0;
        challengeScheduled += stats.scheduled || 0;
      }
      if (stats.acted) challengeActed = true;
    });
    const routineList = (PH.state.routines || []).filter(function (r) {
      const days = Array.isArray(r.days) && r.days.length ? r.days : [0, 1, 2, 3, 4, 5, 6];
      return days.indexOf(U.parseKey(key).getDay()) !== -1;
    });
    const routineDoneIds = PH.state.routineDone[key] || [];
    return {
      challenges: challenges,
      challengeRunning: challenges.length > 0,
      challengeActed: challengeActed,
      challengeDone: challengeDone,
      challengeScheduled: challengeScheduled,
      routineScheduled: routineList.length,
      routineDone: routineList.filter(function (r) { return routineDoneIds.indexOf(r.id) !== -1; }).length,
    };
  }
  function daySummaryFacts(key) {
    const facts = dayFacts(key);
    const done = facts.challengeRunning ? facts.challengeDone : facts.routineDone;
    const scheduled = facts.challengeRunning ? facts.challengeScheduled : facts.routineScheduled;
    const seconds = PH.hours && PH.hours.totalSeconds ? PH.hours.totalSeconds({ from: key, to: key }) : 0;
    const secured = PH.scoring.secured(key);
    const streak = secured ? PH.scoring.streakEndingAt(key).count : 0;
    return {
      done: done, scheduled: scheduled,
      hours: Math.round((seconds / 3600) * 10) / 10,
      streak: streak, secured: secured,
      journaled: !!PH.store.journal(key),
    };
  }
  function consistencyLevel(score) {
    if (score >= 100) return 4;
    if (score >= 70) return 3;
    if (score >= 40) return 2;
    if (score > 0) return 1;
    return 0;
  }

  /* ------------------------------- agenda list ------------------------------ */
  function reminderEvents(key) {
    return layerOn('reminders') ? PH.store.remindersOn(key) : [];
  }
  function agendaItems(key) {
    const layers = cal().layers;
    const allDay = [];
    const timed = [];
    const journal = PH.store.journal(key);
    if (layers.journals && journal) {
      allDay.push({ kind: 'journal', title: journal.missing ? 'Journal file missing' : (journal.title ? 'Journal: ' + journal.title : 'Journal written'), sub: 'Journal', color: 'var(--journal)' });
    }
    if (layers.streak) {
      const secured = PH.scoring.secured(key);
      const streak = secured ? PH.scoring.streakEndingAt(key).count : 0;
      const prevSecured = PH.scoring.secured(U.addDays(key, -1));
      const broken = !secured && prevSecured && U.daysBetween(key, U.todayKey()) >= 0;
      if (streak) allDay.push({ kind: 'streak', title: 'Streak · ' + streak + ' day' + (streak === 1 ? '' : 's'), sub: 'Streak day', color: 'var(--streak)', icon: 'flame' });
      else if (broken) allDay.push({ kind: 'streak', title: 'Streak broken', sub: 'Streak', color: 'var(--danger)', icon: 'flame' });
    }
    if (layers.challenges) {
      PH.scoring.includedChallenges(key).forEach(function (ch) {
        const stats = PH.scoring.challengeStats(ch, key);
        const scheduled = ch.type === 'skill' ? 0 : (stats.scheduled || 0);
        const done = ch.type === 'skill' ? 0 : (stats.done || 0);
        const active = ch.status === 'active' || ch.status === 'overdue' || ch.status === 'paused';
        if (!active && !stats.acted) return;
        allDay.push({
          kind: 'challenge',
          title: ch.title + (scheduled ? ' · ' + done + '/' + scheduled + ' tasks' : ''),
          sub: 'Challenge' + (ch.status === 'paused' ? ' · paused' : ''),
          color: 'var(--accent)', icon: 'flag',
        });
      });
    }
    const dow = U.parseKey(key).getDay();
    if (layers.routines) {
      (PH.state.routines || []).forEach(function (r) {
        const days = Array.isArray(r.days) && r.days.length ? r.days : [0, 1, 2, 3, 4, 5, 6];
        if (days.indexOf(dow) === -1) return;
        if (r.createdAt && U.dateKey(new Date(r.createdAt)) > key) return;
        const done = ((PH.state.routineDone || {})[key] || []).indexOf(r.id) !== -1;
        const item = { kind: 'routine', title: r.name, sub: 'Routine' + (done ? ' · done' : (r.section ? ' · ' + (PH.store.SECTION_LABELS[r.section] || '') : '')), color: 'var(--' + (r.section || 'mind') + ')', done: done };
        if (r.time) { item.time = r.time; timed.push(item); } else allDay.push(item);
      });
    }
    reminderEvents(key).forEach(function (r) {
      timed.push({ kind: 'reminder', title: r.title || 'Reminder', time: r.time || '09:00', sub: 'Reminder', color: 'var(--accent)', icon: 'bell' });
    });
    timed.sort(function (a, b) { return String(a.time || '').localeCompare(String(b.time || '')); });
    return { allDay: allDay, timed: timed };
  }
  function fmtTime(hhmm) {
    const parts = String(hhmm || '').split(':').map(Number);
    if (parts.length < 2) return '';
    const d = new Date(2020, 0, 1, parts[0], parts[1]);
    return U.timeLabel(d.toISOString());
  }
  function agendaItemHtml(item) {
    return '<div class="cal-agenda-item' + (item.done ? ' done' : '') + '" style="--c:' + item.color + '">' +
      '<span class="cal-agenda-dot" aria-hidden="true"></span>' +
      '<span class="cal-agenda-main"><b>' + esc(item.title) + '</b><span class="tiny muted">' + esc(item.sub || '') + '</span></span>' +
      (item.time ? '<span class="cal-agenda-time mono">' + esc(fmtTime(item.time)) + '</span>' : '') +
    '</div>';
  }
  function dayListHtml(key) {
    const items = agendaItems(key);
    if (!items.allDay.length && !items.timed.length) {
      return '<div class="cal-empty">' + PH.icon('calendar') + '<strong>Nothing scheduled</strong><p>Tap + to add a journal or a reminder for this day.</p></div>';
    }
    return (items.allDay.length ? '<div class="cal-allday">' + items.allDay.map(agendaItemHtml).join('') + '</div>' : '') +
      (items.timed.length ? '<div class="cal-timed">' + items.timed.map(agendaItemHtml).join('') + '</div>' : '');
  }
  function summaryHtml(key) {
    const f = daySummaryFacts(key);
    const s = PH.scoring.dayStats(key);
    return '<div class="cal-summary">' +
      '<span class="cal-sum-chip">' + PH.icon('check', 'ico-sm') + '<b>' + (f.scheduled ? f.done + '/' + f.scheduled : '0') + '</b> tasks</span>' +
      '<span class="cal-sum-chip">' + PH.icon('clock', 'ico-sm') + '<b>' + f.hours + '</b> hrs</span>' +
      '<span class="cal-sum-chip">' + PH.icon('flame', 'ico-sm') + '<b>' + (f.streak || '—') + '</b> streak</span>' +
      '<span class="cal-sum-chip" data-journal-state="' + (f.journaled ? 'written' : 'missing') + '">' + PH.icon('journal', 'ico-sm') + '<b>' + (f.journaled ? 'Written' : 'Not yet') + '</b></span>' +
      '<span class="cal-sum-chip cal-sum-score">' + s.consistency + '%</span>' +
    '</div>';
  }

  /* -------------------------------- day sheet -------------------------------- */
  function openDaySheet(key) {
    const stats = PH.scoring.dayStats(key);
    const band = PH.scoring.bandFor(stats.consistency);
    const journal = PH.store.journal(key);
    const todayKey = U.todayKey();
    PH.ui.openModal({
      title: U.fmtDate(key, 'long'),
      subtitle: key === todayKey ? 'Today · agenda, streak and consistency' : 'Agenda, streak and consistency for this day',
      size: 'cal-sheet',
      body: '<div class="cal-sheet-top"><div class="grow">' + summaryHtml(key) + '</div>' +
        PH.charts.ring({ value: stats.consistency, size: 64, thickness: 6, color: band.color, caption: '', label: 'Consistency' }) + '</div>' +
        '<div class="cal-sheet-agenda">' + dayListHtml(key) + '</div>',
      actions: [
        { label: 'Close', kind: 'ghost' },
        { label: 'Routine history', kind: 'outline', onClick: function () { openRoutineHistory(key); } },
        { label: journal ? 'Open journal' : 'Write journal', kind: 'outline', onClick: function () { openJournal(key); } },
        { label: 'Open day', kind: 'primary', onClick: function () {
          setFocus(key);
          cal().view = 'daily';
          PH.store.commit();
          paint();
        } },
      ],
    });
  }

  /* --------------------------------- Today ---------------------------------- */
  function todayHtml() {
    const key = U.todayKey();
    return '<section class="card cal-viewcard cal-today">' +
      '<div class="cal-viewcard-head"><h2 class="cal-viewcard-title">Today</h2><span class="tiny muted mono">' + esc(U.fmtDate(key, 'month-day-year')) + '</span></div>' +
      summaryHtml(key) +
      '<div class="cal-day-list">' + dayListHtml(key) + '</div>' +
    '</section>';
  }

  /* --------------------------------- Daily ---------------------------------- */
  function weekStripHtml(key) {
    const start = weekStartKey(key, 0);
    const todayKey = U.todayKey();
    let html = '<div class="cal-weekstrip" data-cal-weekstrip>';
    for (let i = 0; i < 7; i++) {
      const k = U.addDays(start, i);
      const d = U.parseKey(k);
      const facts = dayFacts(k);
      const done = facts.challengeRunning ? facts.challengeDone : facts.routineDone;
      const scheduled = facts.challengeRunning ? facts.challengeScheduled : facts.routineScheduled;
      const pct = scheduled ? Math.min(100, Math.round((done / scheduled) * 100)) : 0;
      const journal = layerOn('journals') && PH.store.journal(k);
      const secured = layerOn('streak') && PH.scoring.secured(k);
      const cls = ['cal-ws-day'];
      if (k === todayKey) cls.push('today');
      if (k === key) cls.push('selected');
      if (d.getMonth() !== U.parseKey(key).getMonth()) cls.push('other-month');
      html += '<button type="button" class="' + cls.join(' ') + '" data-cal-day="' + k + '" aria-label="' + esc(U.fmtDate(k, 'long')) + '"' + (k === key ? ' aria-current="date"' : '') + '>' +
        '<span class="cal-ws-letter">' + U.WEEKDAYS_SHORT[d.getDay()] + '</span>' +
        '<span class="cal-ws-num">' + d.getDate() + '</span>' +
        '<span class="cal-ws-marks">' +
          (journal ? '<i class="cal-ws-dot journal" title="Journal"></i>' : '') +
          (secured ? '<span class="cal-ws-flame" title="Streak day">' + PH.icon('flame', 'ico-sm') + '</span>' : '') +
          (scheduled ? '<i class="cal-ws-ring" style="--p:' + pct + '%" title="' + done + '/' + scheduled + ' tasks"></i>' : '') +
        '</span>' +
      '</button>';
    }
    html += '</div>';
    return html;
  }
  function agendaGroupHtml(key) {
    const items = agendaItems(key);
    const rows = items.allDay.map(agendaItemHtml).join('') + items.timed.map(agendaItemHtml).join('');
    if (!rows) return '';
    return '<div class="cal-agenda-group"><button type="button" class="cal-agenda-date" data-cal-day="' + key + '">' + esc(U.fmtDate(key, 'weekday') + ', ' + U.fmtDate(key, 'month-day')) + '</button>' + rows + '</div>';
  }
  function dailyHtml() {
    const key = focused();
    const todayKey = U.todayKey();
    let html = '<section class="card cal-viewcard cal-daily">' +
      '<div class="cal-viewcard-head"><h2 class="cal-viewcard-title">' + (key === todayKey ? 'Today' : U.fmtDate(key, 'weekday')) + '</h2>' +
        '<button type="button" class="cash-chip-btn' + (agendaOpen ? ' on' : '') + '" data-cal-agenda-toggle aria-pressed="' + agendaOpen + '">' + PH.icon('list', 'ico-sm') + ' Agenda</button>' +
      '</div>' +
      weekStripHtml(key);
    if (!agendaOpen) {
      html += '<div class="cal-day-list">' + summaryHtml(key) + dayListHtml(key) + '</div>';
    } else {
      let groups = '';
      let count = 0;
      for (let i = 0; i < agendaDays; i++) {
        const k = U.addDays(key, i);
        const g = agendaGroupHtml(k);
        if (g) { groups += g; count += 1; }
      }
      html += '<div class="cal-agenda-list">' + (groups || '<div class="cal-empty">' + PH.icon('calendar') + '<strong>Nothing scheduled</strong><p>The next ' + agendaDays + ' days are open. Tap + to add something.</p></div>') + '</div>' +
        '<button type="button" class="btn outline block sm" data-cal-agenda-more>Load more days</button>';
    }
    html += '</section>';
    return html;
  }

  /* -------------------------------- Monthly --------------------------------- */
  function monthCellHtml(key, todayKey, selectedKey) {
    const dayNumber = U.parseKey(key).getDate();
    const layers = cal().layers;
    const journal = PH.store.journal(key);
    const facts = dayFacts(key);
    const securedToday = PH.scoring.secured(key);
    const streak = securedToday ? PH.scoring.streakEndingAt(key).count : 0;
    const done = facts.challengeRunning ? facts.challengeDone : facts.routineDone;
    const scheduled = facts.challengeRunning ? facts.challengeScheduled : facts.routineScheduled;
    const events = reminderEvents(key);
    const level = consistencyLevel(PH.scoring.dayStats(key).consistency);
    const marks = [];
    if (layers.journals && journal) marks.push('<i class="cal-mk dot journal" title="Journal"></i>');
    if (layers.streak && streak) marks.push('<span class="cal-mk flame" title="Streak ' + streak + '">' + PH.icon('flame', 'ico-sm') + '</span>');
    if (layers.tasks && scheduled) marks.push('<span class="cal-mk tasks" title="' + done + ' of ' + scheduled + ' tasks">' + done + '/' + scheduled + '</span>');
    if (events.length) marks.push('<i class="cal-mk dot rem" title="' + events.length + ' reminder' + (events.length === 1 ? '' : 's') + '"></i>');
    const shown = marks.slice(0, 3);
    const extra = marks.length - shown.length;
    if (extra > 0) shown.push('<span class="cal-mk more" title="' + extra + ' more">+' + extra + '</span>');
    const label = U.fmtDate(key, 'long') + (scheduled ? ', ' + done + ' of ' + scheduled + ' tasks' : '');
    return '<button type="button" class="cal-cell lv' + level + (key === todayKey ? ' today' : '') + (key === selectedKey && key !== todayKey ? ' selected' : '') + '" data-day="' + key + '" data-cal-day="' + key + '" aria-label="' + esc(label) + '">' +
      '<span class="cal-num">' + dayNumber + '</span>' +
      '<span class="cal-marks">' + shown.join('') + '</span>' +
    '</button>';
  }
  function challengeBarsForWeek(weekStart, challenges) {
    const weekEnd = U.addDays(weekStart, 6);
    const bars = [];
    challenges.forEach(function (ch) {
      if (!ch.start || !ch.end) return;
      /* Challenge dates carry a time of day; the bars live on plain day keys. */
      const chStart = U.dateKey(new Date(ch.start));
      const chEnd = U.dateKey(new Date(ch.end));
      const from = chStart > weekStart ? chStart : weekStart;
      const to = chEnd < weekEnd ? chEnd : weekEnd;
      if (from > to) return;
      const col = U.daysBetween(weekStart, from);
      const span = U.daysBetween(from, to) + 1;
      bars.push({ col: col, span: span, title: ch.title + ' · ' + U.fmtDate(chStart, 'month-day') + ' – ' + U.fmtDate(chEnd, 'month-day'), paused: ch.status === 'paused' });
    });
    return bars;
  }
  function activeChallenges() {
    return (PH.state.challenges || []).filter(function (c) { return c.status === 'active' || c.status === 'overdue' || c.status === 'paused'; });
  }
  function monthlyHtml() {
    const year = viewYear(), month = viewMonth();
    const todayKey = U.todayKey();
    const selectedKey = focused();
    const first = new Date(year, month, 1);
    const startOffset = first.getDay(); // Sunday first
    const days = new Date(year, month + 1, 0).getDate();
    const totalCells = Math.ceil((startOffset + days) / 7) * 7;
    const gridStart = U.dateKey(new Date(year, month, 1 - startOffset));
    /* Month summary: tasks done, perfect days, current streak. */
    const keys = monthKeys(year, month);
    let tasksDone = 0, perfect = 0;
    keys.forEach(function (k) {
      if (k > todayKey) return;
      tasksDone += PH.scoring.tasksDoneOn(k) || 0;
      if (PH.scoring.dayStats(k).consistency >= 100) perfect += 1;
    });
    const lastDay = keys[keys.length - 1];
    const streakCount = todayKey <= lastDay ? PH.scoring.streakEndingAt(todayKey).count : PH.scoring.streakEndingAt(lastDay).count;
    const challenges = layerOn('challenges') ? activeChallenges() : [];
    let grid = '<div class="cal-grid-head" aria-hidden="true">' + U.WEEKDAYS_SHORT.map(function (d) { return '<div>' + d + '</div>'; }).join('') + '</div><div class="cal-month-grid">';
    for (let row = 0; row * 7 < totalCells; row++) {
      const weekStart = U.addDays(gridStart, row * 7);
      const bars = challengeBarsForWeek(weekStart, challenges);
      grid += '<div class="cal-week">';
      for (let col = 0; col < 7; col++) {
        const idx = row * 7 + col;
        const key = U.addDays(gridStart, idx);
        const inMonth = U.parseKey(key).getMonth() === month && U.parseKey(key).getFullYear() === year;
        if (!inMonth) grid += '<div class="cal-cell blank" aria-hidden="true"></div>';
        else grid += monthCellHtml(key, todayKey, selectedKey);
      }
      if (bars.length) {
        grid += '<div class="cal-week-bars" aria-hidden="true">' + bars.map(function (b, i) {
          return '<i class="cal-cbar' + (b.paused ? ' paused' : '') + '" title="' + esc(b.title) + '" style="left:calc(' + (b.col * 100 / 7).toFixed(4) + '% + ' + (b.col * 5 / 7).toFixed(3) + 'px);width:calc(' + (b.span * 100 / 7).toFixed(4) + '% + ' + (5 * (b.span - 7) / 7).toFixed(3) + 'px);bottom:' + (i * 4) + 'px"></i>';
        }).join('') + '</div>';
      }
      grid += '</div>';
    }
    grid += '</div>';
    return '<section class="cal-month-view">' +
      '<div class="cal-month-summary">' +
        '<span class="cal-msum"><b>' + tasksDone + '</b><span>Tasks done</span></span>' +
        '<span class="cal-msum"><b>' + perfect + '</b><span>Perfect days</span></span>' +
        '<span class="cal-msum"><b>' + streakCount + '</b><span>Current streak</span></span>' +
      '</div>' +
      grid +
    '</section>';
  }

  /* -------------------------------- Yearly ---------------------------------- */
  function yearlyHtml() {
    const year = viewYear();
    const todayKey = U.todayKey();
    const now = new Date();
    const isCurrent = year === now.getFullYear();
    const summary = PH.scoring.yearSummary(year);
    let perfect = 0;
    const start = year + '-01-01';
    const end = year + '-12-31';
    const lastKey = todayKey < end ? todayKey : end;
    let cursor = start;
    let guardCount = 0;
    while (cursor <= lastKey && guardCount < 400) {
      guardCount += 1;
      if (PH.scoring.dayStats(cursor).consistency >= 100) perfect += 1;
      cursor = U.addDays(cursor, 1);
    }
    const hours = function (section) {
      if (!PH.hours || !PH.hours.totalSeconds) return 0;
      return Math.round((PH.hours.totalSeconds({ from: start, to: end, section: section }) / 3600) * 10) / 10;
    };
    const done = (PH.state.challenges || []).filter(function (c) { return statusYear(c, year) === 'completed'; }).length;
    const failed = (PH.state.challenges || []).filter(function (c) { return statusYear(c, year) === 'failed'; }).length;
    let grid = '<div class="cal-year-grid">';
    for (let m = 0; m < 12; m++) {
      const first = new Date(year, m, 1);
      const offset = first.getDay();
      const days = new Date(year, m + 1, 0).getDate();
      const monthKey = U.dateKey(new Date(year, m, 1)).slice(0, 7);
      const futureMonth = year > now.getFullYear() || (year === now.getFullYear() && m > now.getMonth());
      let cells = '';
      for (let i = 0; i < offset; i++) cells += '<span class="cal-yday blank" aria-hidden="true"></span>';
      for (let d = 1; d <= days; d++) {
        const key = U.dateKey(new Date(year, m, d));
        const future = key > todayKey;
        const level = future ? 0 : consistencyLevel(PH.scoring.dayStats(key).consistency);
        const journal = layerOn('journals') && PH.store.journal(key);
        cells += '<button type="button" class="cal-yday lv' + level + (key === todayKey ? ' today' : '') + (future ? ' future' : '') + '" data-cal-yday="' + key + '" aria-label="' + esc(U.fmtDate(key, 'long') + (PH.scoring.dayStats(key).consistency + '% consistent')) + '">' + (journal ? '<i class="cal-jdot"></i>' : '') + '</button>';
      }
      grid += '<div class="cal-mini' + (futureMonth ? ' future' : '') + '" data-cal-mini="' + monthKey + '">' +
        '<button type="button" class="cal-mini-head" data-cal-month="' + m + '">' + U.MONTHS_SHORT[m] + '</button>' +
        '<div class="cal-mini-grid">' + cells + '</div>' +
      '</div>';
    }
    grid += '</div>';
    return '<section class="cal-year-view">' +
      '<div class="cal-year-summary">' +
        '<span class="cal-msum"><b>' + perfect + '</b><span>Perfect days</span></span>' +
        '<span class="cal-msum"><b>' + (summary.longestStreak || 0) + '</b><span>Longest streak</span></span>' +
        '<span class="cal-msum"><b>' + (summary.journals || 0) + '</b><span>Journals</span></span>' +
        '<span class="cal-msum"><b>' + done + ' / ' + failed + '</b><span>Challenges done / failed</span></span>' +
      '</div>' +
      '<div class="cal-year-hours">' +
        '<span class="cal-hours-chip" style="--c:' + PH.store.SECTION_HEX.mind + '">' + PH.icon('mind', 'ico-sm') + 'Mind <b>' + hours('mind') + 'h</b></span>' +
        '<span class="cal-hours-chip" style="--c:' + PH.store.SECTION_HEX.body + '">' + PH.icon('body', 'ico-sm') + 'Body <b>' + hours('body') + 'h</b></span>' +
        '<span class="cal-hours-chip" style="--c:' + PH.store.SECTION_HEX.soul + '">' + PH.icon('soul', 'ico-sm') + 'Soul <b>' + hours('soul') + 'h</b></span>' +
      '</div>' +
      grid +
    '</section>';
  }
  function statusYear(challenge, year) {
    const stamp = challenge.endedAt || challenge.end || challenge.start;
    if (!stamp) return '';
    const k = String(stamp).slice(0, 4);
    if (Number(k) !== year) return '';
    return challenge.status || '';
  }

  /* --------------------------------- sheets --------------------------------- */
  function openLayersSheet() {
    const layers = cal().layers;
    PH.ui.openModal({
      title: 'Layers',
      subtitle: 'Choose what appears in every view. Saved on this device.',
      size: 'cal-sheet',
      body: '<div class="cal-layer-list">' + LAYERS.map(function (l) {
        return '<label class="cal-layer-row"><span class="cal-layer-ico">' + PH.icon(l[2], 'ico-sm') + '</span><span class="grow"><b>' + l[1] + '</b>' + (l[0] === 'google' ? '<span class="tiny muted">Google Calendar events appear after you connect it in Settings.</span>' : '') + '</span>' +
          '<input type="checkbox" data-cal-layer="' + l[0] + '"' + (layers[l[0]] ? ' checked' : '') + '></label>';
      }).join('') + '</div>',
      actions: [{ label: 'Done', kind: 'primary' }],
      onMount: function (el) {
        el.querySelectorAll('[data-cal-layer]').forEach(function (box) {
          box.onchange = function () {
            cal().layers[box.dataset.calLayer] = box.checked;
            PH.store.commit();
            paint();
          };
        });
      },
    });
  }
  function openCalMenu() {
    PH.ui.openModal({
      title: 'Calendar',
      subtitle: 'Jump to a view or find something.',
      size: 'cal-sheet',
      body: '<div class="cal-menu-list">' +
        '<button type="button" class="cal-menu-row" data-cal-jump-menu data-cal-view-jump="today">' + PH.icon('clock', 'ico-sm') + '<span class="grow"><b>Today</b><span class="tiny muted">Today’s agenda</span></span></button>' +
        '<button type="button" class="cal-menu-row" data-cal-layers-menu>' + PH.icon('modules', 'ico-sm') + '<span class="grow"><b>Layers</b><span class="tiny muted">Show or hide what appears</span></span></button>' +
        '<button type="button" class="cal-menu-row" data-cal-search-menu>' + PH.icon('search', 'ico-sm') + '<span class="grow"><b>Search</b><span class="tiny muted">Find an item and jump to its date</span></span></button>' +
        '<button type="button" class="cal-menu-row" data-routine-history-menu>' + PH.icon('history', 'ico-sm') + '<span class="grow"><b>Routine history</b><span class="tiny muted">Past routine tasks</span></span></button>' +
        '<button type="button" class="cal-menu-row" data-add-journal-menu>' + PH.icon('journal', 'ico-sm') + '<span class="grow"><b>Write a journal</b><span class="tiny muted">For today</span></span></button>' +
      '</div>',
      actions: [{ label: 'Close', kind: 'ghost' }],
      onMount: function (el) {
        el.querySelector('[data-cal-view-jump]').onclick = function () { PH.ui.closeAllModals(); setView('today'); paint(); };
        el.querySelector('[data-cal-layers-menu]').onclick = function () { PH.ui.closeAllModals(); openLayersSheet(); };
        el.querySelector('[data-cal-search-menu]').onclick = function () { PH.ui.closeAllModals(); openCalSearch(); };
        el.querySelector('[data-routine-history-menu]').onclick = function () { PH.ui.closeAllModals(); openRoutineHistory(); };
        el.querySelector('[data-add-journal-menu]').onclick = function () { PH.ui.closeAllModals(); openJournal(U.todayKey()); };
      },
    });
  }
  function openCalSearch() {
    PH.ui.openModal({
      title: 'Search calendar',
      subtitle: 'Find a journal or a reminder and jump to its date.',
      size: 'cal-sheet',
      persistent: true,
      body: '<div class="field"><label for="cal-search-input">Search</label><input class="input" id="cal-search-input" type="search" placeholder="Title, notes or hobby" autofocus></div>' +
        '<div class="cal-search-results" data-cal-search-results><p class="tiny muted">Type to search journals and reminders.</p></div>',
      actions: [{ label: 'Close', kind: 'ghost' }],
      onMount: function (el) {
        const input = el.querySelector('#cal-search-input');
        const results = el.querySelector('[data-cal-search-results]');
        const renderResults = function () {
          const q = input.value.trim().toLowerCase();
          if (!q) { results.innerHTML = '<p class="tiny muted">Type to search journals and reminders.</p>'; return; }
          const hits = [];
          (PH.state.journals || []).forEach(function (j) {
            if (String(j.title || '').toLowerCase().indexOf(q) !== -1 || String(j.mood || '').toLowerCase().indexOf(q) !== -1) hits.push({ kind: 'Journal', title: j.title || 'Journal', date: j.date });
          });
          (PH.state.reminders || []).forEach(function (r) {
            if (String(r.title || '').toLowerCase().indexOf(q) !== -1 || String(r.notes || '').toLowerCase().indexOf(q) !== -1) hits.push({ kind: 'Reminder', title: r.title || 'Reminder', date: r.date });
          });
          hits.sort(function (a, b) { return String(b.date).localeCompare(String(a.date)); });
          if (!hits.length) { results.innerHTML = '<p class="tiny muted">Nothing matches “' + esc(input.value.trim()) + '”.</p>'; return; }
          results.innerHTML = hits.slice(0, 30).map(function (h) {
            return '<button type="button" class="cal-search-row" data-cal-search-date="' + esc(h.date) + '"><span class="grow"><b>' + esc(h.title) + '</b><span class="tiny muted">' + h.kind + '</span></span><span class="tiny mono">' + esc(U.fmtDate(h.date, 'month-day-year')) + '</span></button>';
          }).join('');
          results.querySelectorAll('[data-cal-search-date]').forEach(function (btn) {
            btn.onclick = function () {
              const date = btn.dataset.calSearchDate;
              PH.ui.closeAllModals();
              if (!date) return;
              setFocus(date);
              if (cal().view === 'today') cal().view = 'daily';
              PH.store.commit();
              paint();
              openDaySheet(date);
            };
          });
        };
        input.addEventListener('input', renderResults);
        input.addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); renderResults(); } });
      },
    });
  }
  function openAddSheet(key) {
    const todayKey = U.todayKey();
    PH.ui.openModal({
      title: 'Add on ' + U.fmtDate(key, 'month-day'),
      subtitle: key === todayKey ? 'Today' : U.fmtDate(key, 'weekday'),
      size: 'cal-sheet',
      persistent: true,
      body: '<div class="cal-add-grid">' +
        '<button type="button" class="cal-add-card" data-cal-add-journal="' + key + '">' + PH.icon('journal', 'ico-sm') + '<b>Journal</b><span>Open the journal editor for this day</span></button>' +
        '<button type="button" class="cal-add-card" data-cal-add-reminder="' + key + '">' + PH.icon('bell', 'ico-sm') + '<b>Reminder</b><span>Time, note and notification</span></button>' +
      '</div>',
      actions: [{ label: 'Close', kind: 'ghost' }],
      onMount: function (el) {
        el.querySelector('[data-cal-add-journal]').onclick = function () { PH.ui.closeAllModals(); openJournal(key); };
        el.querySelector('[data-cal-add-reminder]').onclick = function () {
          PH.ui.closeAllModals();
          if (PH.pages.home && PH.pages.home.openReminderModal) PH.pages.home.openReminderModal(key, { routineHistory: true, routineHistoryDate: key });
        };
      },
    });
  }

  /* ---------------------------------- paint --------------------------------- */
  function headerHtml() {
    const c = cal();
    const todayNum = U.parseKey(U.todayKey()).getDate();
    return '<header class="cal-top">' +
      '<button type="button" class="icon-btn cal-top-btn" data-cal-menu aria-label="Calendar menu">' + PH.icon('menu') + '</button>' +
      '<div class="cal-top-title">' +
        (c.view !== 'today' ? '<button type="button" class="icon-btn cal-top-arrow" data-cal-prev aria-label="Previous range">' + PH.icon('chevron-left') + '</button>' : '') +
        '<h1 class="cal-range-title" data-cal-title>' + esc(rangeTitle()) + '</h1>' +
        (c.view !== 'today' ? '<button type="button" class="icon-btn cal-top-arrow" data-cal-next aria-label="Next range">' + PH.icon('chevron-right') + '</button>' : '') +
      '</div>' +
      '<button type="button" class="icon-btn cal-top-btn" data-cal-search aria-label="Search calendar">' + PH.icon('search') + '</button>' +
      '<button type="button" class="cal-today-jump" data-cal-jump aria-label="Go to today" title="Go to today"><span>' + todayNum + '</span></button>' +
    '</header>' +
    '<div class="cal-views" role="tablist" aria-label="Calendar views">' + VIEWS.map(function (v) {
      const on = c.view === v[0];
      return '<button type="button" role="tab" class="cal-view-tab' + (on ? ' on' : '') + '" data-cal-view="' + v[0] + '" aria-selected="' + on + '">' + v[1] + '</button>';
    }).join('') + '</div>' +
    '<div class="cal-tools">' +
      '<button type="button" class="cash-chip-btn" data-cal-layers>' + PH.icon('modules', 'ico-sm') + ' Layers</button>' +
      '<button type="button" class="cash-chip-btn" data-routine-history>' + PH.icon('history', 'ico-sm') + ' Routine history</button>' +
      '<button type="button" class="cash-chip-btn" data-add-journal>' + PH.icon('plus', 'ico-sm') + ' Journal</button>' +
    '</div>';
  }
  function viewBodyHtml() {
    const c = cal();
    if (c.view === 'daily') return dailyHtml();
    if (c.view === 'monthly') return monthlyHtml();
    if (c.view === 'yearly') return yearlyHtml();
    return todayHtml();
  }
  function paint() {
    if (!pageEl || !document.body.contains(pageEl)) return;
    const scroll = pageEl.scrollTop;
    const c = cal();
    const focusKey = focused();
    pageEl.innerHTML =
      PH.ui.storageBanner() +
      '<div class="cal-app" data-cal-app>' +
        headerHtml() +
        '<div class="cal-view-body" data-cal-viewbody data-cal-current="' + c.view + '">' + viewBodyHtml() + '</div>' +
        '<button type="button" class="cal-pill" data-cal-add><span class="cal-pill-plus" aria-hidden="true">+</span> Add on ' + esc(U.fmtDate(focusKey, 'month-day')) + '</button>' +
      '</div>' +
      '<div class="cal-lower">' + journalsBlock() + consistencyBlock() + '</div>' +
      '<div class="cal-analysis">' + monthlyBlock() + yearlyBlock() + '</div>';
    PH.hydrateIcons(pageEl);
    pageEl.scrollTop = scroll;
  }
  function repaint() { paint(); }

  /* ---------------------------- routine history ----------------------------- */
  function routineHobbyLabel(routine) {
    const category = PH.store.categoryById(routine.categoryId);
    if (category) return category.name;
    return PH.store.SECTION_LABELS[routine.section] || '';
  }
  function routineTaskRow(routine, done) {
    return { name: routine.name, done: done, hours: PH.scoring.routineHours(routine), hobby: routineHobbyLabel(routine) };
  }
  function routineDays(limit) {
    const days = [];
    for (let i = 1; i <= limit; i += 1) {
      const day = routineDay(U.addDays(U.todayKey(), -i));
      if (day.tasks.length) days.push(day);
    }
    return days;
  }
  function routineDay(key) {
    const routines = PH.state.routines || [];
    const doneMap = PH.state.routineDone || {};
    const byId = new Map(routines.map(function (routine) { return [routine.id, routine]; }));
    const dow = U.parseKey(key).getDay();
    const scheduled = routines.filter(function (routine) {
      const repeat = Array.isArray(routine.days) && routine.days.length ? routine.days : [0, 1, 2, 3, 4, 5, 6];
      if (repeat.indexOf(dow) === -1) return false;
      return !routine.createdAt || U.dateKey(new Date(routine.createdAt)) <= key;
    });
    const doneIds = doneMap[key] || [];
    const tasks = scheduled.map(function (routine) { return routineTaskRow(routine, doneIds.indexOf(routine.id) !== -1); });
    doneIds.forEach(function (id) {
      if (scheduled.some(function (routine) { return routine.id === id; })) return;
      tasks.push(routineTaskRow(byId.get(id) || { name: 'Removed routine' }, true));
    });
    return { key: key, tasks: tasks, done: tasks.filter(function (task) { return task.done; }).length };
  }
  function openRoutineHistory(dayKey) {
    const days = dayKey ? [routineDay(dayKey)] : routineDays(30);
    const only = dayKey ? days[0] : null;
    PH.ui.openModal({
      title: 'Routine history',
      subtitle: only
        ? (only.tasks.length ? 'This day only — ' + only.done + ' / ' + only.tasks.length + ' done.' : 'This day only.')
        : (days.length ? 'The last ' + days.length + ' days that had routine tasks.' : 'Past daily routine tasks, day by day.'),
      size: 'wide',
      body: (only ? only.tasks.length : days.length)
        ? '<div class="routine-history">' + (only ? [only] : days).map(function (day) {
            return '<div class="rh-day">' +
              '<div class="rh-head"><span>' + U.fmtDate(day.key, 'long') + '</span><b>' + day.done + ' / ' + day.tasks.length + ' done</b></div>' +
              '<div class="routine-list rh-list">' + day.tasks.map(function (task) {
                return '<div class="routine-item' + (task.done ? ' done' : '') + '">' +
                  '<span class="rcheck" aria-hidden="true">' + PH.icon('check', 'ico-sm') + '</span>' +
                  '<span class="rlabel">' + U.escapeHTML(task.name) + (task.hours ? '<span class="rhours">' + U.hours(task.hours * 3600) + '</span>' : '') + '</span>' +
                  (task.hobby ? '<span class="rsection">' + U.escapeHTML(task.hobby) + '</span>' : '') +
                '</div>';
              }).join('') + '</div>' +
            '</div>';
          }).join('') + '</div>'
        : '<p class="modal-note">' + (only ? 'No routine tasks on this day.' : 'No routine history yet. Tick a routine and its past days appear here.') + '</p>',
      actions: [{ label: 'Close', kind: 'primary' }],
    });
  }

  /* ------------------------------- lower blocks ----------------------------- */
  function openJournal(key) {
    if (!PH.storage.state().ready) { PH.settings.openStorageSetup(); return; }
    PH.ui.closeAllModals();
    PH.editor.openJournal(key, { onSaved: function () { PH.refresh(); } });
  }
  function journalsBlock() {
    const all = PH.store.journalsNewest();
    const shown = all.slice(0, 5);
    const total = all.length;
    return '<section class="card">' +
      '<div class="card-head"><span class="card-icon">' + PH.icon('journal') + '</span><span class="card-title">Journals</span>' +
        '<div class="card-actions"><button class="link-btn accent" data-add-journal>' + PH.icon('plus', 'ico-sm') + 'Add journal</button></div></div>' +
      (shown.length
        ? '<div class="journal-list mt-3">' + shown.map(function (entry, index) {
            return '<button class="journal-row" data-open-journal="' + entry.date + '">' +
              '<span class="num">' + (total - index) + '</span>' +
              '<span class="jtitle">“' + U.escapeHTML(entry.title || 'Journal') + '”</span>' +
              '<span class="jdate">' + U.fmtDate(entry.date, 'month-day-year') + '</span>' +
            '</button>';
          }).join('') + '</div>' +
          (all.length > 5 ? '<button class="link-btn accent mt-3" data-all-journals>Show all ' + all.length + ' journals</button>' : '')
        : PH.ui.empty('journal', 'No journals yet', 'The Daily Reflection card writes the same entry. One habit, two doors.')) +
    '</section>';
  }
  function consistencyBlock() {
    const today = U.todayKey();
    const score = PH.scoring.dayStats(today).consistency;
    const band = PH.scoring.bandFor(score);
    const month = PH.scoring.monthScore(viewYear(), viewMonth());
    const year = PH.scoring.yearScore(viewYear());
    const tile = function (label, value, color, note, size, thickness) {
      return '<div class="consistency-card">' +
        '<span class="cc-label">' + label + '</span>' +
        PH.charts.ring({ value: value, size: size, thickness: thickness, color: color, caption: '', label: label }) +
        '<span class="cc-sub">' + U.escapeHTML(note) + '</span>' +
      '</div>';
    };
    return '<section class="card">' +
      '<div class="card-head"><span class="card-icon">' + PH.icon('analysis') + '</span><span class="card-title">Current Consistency</span></div>' +
      '<div class="consistency-grid mt-3">' +
        tile('Today', score, band.color, PH.scoring.messageFor('daily', score), 96, 9) +
        tile('This month', month.score, PH.scoring.bandColor(month.score), U.MONTHS_SHORT[viewMonth()] + ' ' + viewYear(), 76, 7) +
        tile('This year', year.score, PH.scoring.bandColor(year.score), String(viewYear()), 76, 7) +
      '</div>' +
      '<div class="consistency-legend">' +
        PH.scoring.BANDS.map(function (b) {
          return '<span class="leg"><span class="swatch" style="background:' + b.color + '"></span>' +
            '<span class="name">' + b.name + '</span><span>' + b.min + '% – ' + b.max + '%</span></span>';
        }).join('') +
      '</div>' +
    '</section>';
  }
  function summaryList(rows) {
    return '<div class="analysis-list">' + rows.map(function (row) {
      return '<div class="kv"><span>' + row.label + '</span><b' + (row.style ? ' style="' + row.style + '"' : '') + '>' + row.value + '</b></div>';
    }).join('') + '</div>';
  }
  function monthlyBlock() {
    const y = viewYear(), m = viewMonth();
    const summary = PH.scoring.monthSummary(y, m);
    const score = PH.scoring.monthScore(y, m);
    const band = PH.scoring.bandFor(score.score);
    const keys = monthKeys(y, m);
    const data = keys.map(function (key) {
      return { label: String(U.parseKey(key).getDate()), value: PH.scoring.dayStats(key).consistency };
    });
    return '<section class="card">' +
      '<div class="card-head"><span class="card-icon">' + PH.icon('analysis') + '</span><span class="card-title">Monthly Analysis</span>' +
        '<div class="card-actions"><span class="badge">' + U.monthLabel(y, m) + '</span></div></div>' +
      '<div class="analysis-block mt-3">' +
        summaryList([
          { label: 'Total days active', value: summary.activeDays },
          { label: 'Total tasks completed', value: summary.tasks },
          { label: 'Total short-term challenges completed', value: summary.completedShort },
          { label: 'Total long-term challenges completed', value: summary.completedLong },
          { label: 'Total journals completed', value: summary.journals },
          { label: 'Longest streak this month', value: summary.longestStreak },
          { label: 'Current streak status', value: summary.streakActive ? 'Active' : 'Inactive', style: summary.streakActive ? 'color:var(--success)' : 'color:var(--danger)' },
        ]) +
        '<div>' +
          '<div class="month-chart-row">' +
            '<div><div class="ring-wrap">' + PH.charts.ring({ value: score.score, size: 128, thickness: 10, color: band.color, caption: PH.scoring.messageFor('month', score.score), label: 'Month score' }) + '</div></div>' +
            '<div class="month-bars">' + PH.charts.bar({ data: data, height: 128, max: 100, showLabels: false, label: 'Daily consistency this month' }) + '</div>' +
          '</div>' +
          '<p class="tiny muted mt-2">One bar per day of the month, 0 to 100%. Days with no activity count as 0; the month score is the sum of daily scores ÷ days elapsed.</p>' +
        '</div>' +
      '</div>' +
    '</section>';
  }
  function yearlyBlock() {
    const y = viewYear();
    const summary = PH.scoring.yearSummary(y);
    const score = PH.scoring.yearScore(y);
    const band = PH.scoring.bandFor(score.score);
    const now = new Date();
    const data = U.MONTHS_SHORT.map(function (label, index) {
      const future = y > now.getFullYear() || (y === now.getFullYear() && index > now.getMonth());
      return { label: label, value: future ? 0 : PH.scoring.monthScore(y, index).score };
    });
    return '<section class="card">' +
      '<div class="card-head"><span class="card-icon">' + PH.icon('calendar') + '</span><span class="card-title">Yearly Analysis</span>' +
        '<div class="card-actions"><span class="badge">' + y + '</span></div></div>' +
      '<div class="analysis-block mt-3">' +
        summaryList([
          { label: 'Total months active', value: summary.activeMonths },
          { label: 'Total tasks completed', value: summary.tasks },
          { label: 'Total short-term challenges completed', value: summary.completedShort },
          { label: 'Total long-term challenges completed', value: summary.completedLong },
          { label: 'Total journals completed', value: summary.journals },
          { label: 'Longest streak this year', value: summary.longestStreak },
          { label: 'Current streak status', value: summary.streakActive ? 'Active' : 'Inactive', style: summary.streakActive ? 'color:var(--success)' : 'color:var(--danger)' },
        ]) +
        '<div>' +
          '<div class="month-chart-row">' +
            '<div class="ring-wrap">' + PH.charts.ring({ value: score.score, size: 128, thickness: 10, color: band.color, caption: PH.scoring.messageFor('year', score.score), label: 'Year score' }) + '</div>' +
            '<div class="month-bars">' + PH.charts.bar({ data: data, height: 128, max: 100, label: 'Monthly consistency this year' }) + '</div>' +
          '</div>' +
          '<p class="tiny muted mt-2">One bar per month, January to December. Months that have not happened yet stay empty.</p>' +
        '</div>' +
      '</div>' +
    '</section>';
  }

  /* --------------------------------- events --------------------------------- */
  function onClick(e) {
    if (!pageEl || !pageEl.contains(e.target)) return;
    const hit = function (sel) { return e.target.closest(sel); };
    let t;
    if ((t = hit('[data-cal-menu]'))) { openCalMenu(); return; }
    if ((t = hit('[data-cal-layers]'))) { openLayersSheet(); return; }
    if ((t = hit('[data-cal-search]'))) { openCalSearch(); return; }
    if ((t = hit('[data-cal-jump]'))) {
      const c = cal();
      c.date = U.todayKey();
      PH.store.commit();
      paint();
      return;
    }
    if ((t = hit('[data-cal-view]'))) {
      setView(t.dataset.calView);
      paint();
      return;
    }
    if ((t = hit('[data-cal-prev]'))) { shiftRange(-1); return; }
    if ((t = hit('[data-cal-next]'))) { shiftRange(1); return; }
    if ((t = hit('[data-cal-agenda-toggle]'))) { agendaOpen = !agendaOpen; paint(); return; }
    if ((t = hit('[data-cal-agenda-more]'))) { agendaDays += 14; paint(); return; }
    if ((t = hit('[data-cal-add]'))) { openAddSheet(focused()); return; }
    if ((t = hit('[data-cal-month]'))) {
      const y = viewYear();
      const m = Number(t.dataset.calMonth);
      setFocus(U.dateKey(new Date(y, m, 1)));
      setView('monthly');
      paint();
      return;
    }
    if ((t = hit('[data-cal-yday]'))) {
      const key = t.dataset.calYday;
      if (t.classList.contains('future')) return;
      setFocus(key);
      cal().view = 'daily';
      PH.store.commit();
      paint();
      return;
    }
    /* Week strip day: select the day. Month cell: open the day sheet. */
    if ((t = hit('.cal-weekstrip [data-cal-day]'))) {
      setFocus(t.dataset.calDay);
      PH.store.commit();
      paint();
      return;
    }
    if ((t = hit('.cal-agenda-date[data-cal-day]'))) {
      setFocus(t.dataset.calDay);
      calendarView_setDaily();
      return;
    }
    if ((t = hit('.cal-cell[data-day]'))) {
      const key = t.dataset.day;
      setFocus(key);
      PH.store.commit();
      paint();
      openDaySheet(key);
      return;
    }
    if ((t = hit('[data-add-journal]'))) { openJournal(U.todayKey()); return; }
    if ((t = hit('[data-routine-history]'))) { openRoutineHistory(); return; }
    if ((t = hit('[data-open-journal]'))) { openJournal(t.dataset.openJournal); return; }
    if ((t = hit('[data-all-journals]'))) {
      const entries = PH.store.journalsNewest();
      PH.ui.openModal({
        title: 'All journals',
        subtitle: entries.length + ' entries, newest first.',
        size: 'wide',
        body: '<div class="journal-list">' + entries.map(function (entry, index) {
          return '<button class="journal-row" data-open-journal="' + entry.date + '">' +
            '<span class="num">' + (entries.length - index) + '</span>' +
            '<span class="jtitle">“' + U.escapeHTML(entry.title || 'Journal') + '”</span>' +
            '<span class="jdate">' + U.fmtDate(entry.date, 'month-day-year') + '</span></button>';
        }).join('') + '</div>',
        actions: [
          { label: 'Close', kind: 'ghost' },
          { label: 'Routine history', kind: 'outline', onClick: function () { openRoutineHistory(); } },
        ],
        onMount: function (modalEl) {
          modalEl.querySelectorAll('[data-open-journal]').forEach(function (btn) {
            btn.onclick = function () { openJournal(btn.dataset.openJournal); };
          });
        },
      });
      return;
    }
  }
  function calendarView_setDaily() {
    cal().view = 'daily';
    PH.store.commit();
    paint();
  }
  function bindSwipe(el) {
    let startX = 0, startY = 0, inStrip = false;
    el.addEventListener('touchstart', function (e) {
      if (!e.touches || !e.touches.length) return;
      const t = e.touches[0];
      startX = t.clientX; startY = t.clientY;
      inStrip = !!(e.target.closest && e.target.closest('.cal-weekstrip'));
    }, { passive: true });
    el.addEventListener('touchend', function (e) {
      if (!e.changedTouches || !e.changedTouches.length) return;
      const t = e.changedTouches[0];
      const dx = t.clientX - startX, dy = t.clientY - startY;
      if (Math.abs(dx) < 50 || Math.abs(dy) > 45) return;
      const c = cal();
      if (c.view === 'today') return;
      if (c.view === 'daily') shiftRange(dx < 0 ? 1 : -1, inStrip ? 'week' : 'day');
      else shiftRange(dx < 0 ? 1 : -1);
    }, { passive: true });
  }
  function bindPage(el) {
    if (el.dataset.calBound === '1') return;
    el.dataset.calBound = '1';
    el.addEventListener('click', onClick);
    bindSwipe(el);
  }

  /* --------------------------------- render --------------------------------- */
  function render(el) {
    pageEl = el;
    bindPage(el);
    el.innerHTML =
      PH.ui.storageBanner() +
      '<div class="cal-app" data-cal-app>' + headerHtml() + '<div class="cal-view-body" data-cal-viewbody></div></div>';
    PH.hydrateIcons(el);
    if (PH.storage.state().ready && PH.editor && PH.editor.syncJournalsFromDisk) {
      PH.editor.syncJournalsFromDisk().then(function (merged) {
        if (merged) PH.refresh();
      }).catch(function () { /* the grid still renders from the cache */ });
    }
    paint();
    PH.ui.bindSetup(el);
  }

  PH.pages.calendar = {
    render: render,
    showMonth: showMonth,
    openDayModal: openDaySheet,
    openRoutineHistory: openRoutineHistory,
    repaint: repaint,
  };
  PH.cal = {
    state: cal,
    focused: focused,
    layerOn: layerOn,
    dayFacts: dayFacts,
    repaint: repaint,
  };
})();
