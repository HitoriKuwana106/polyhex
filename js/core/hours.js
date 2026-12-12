/* PolyHex — the hobby hours activity log.
   One place turns every source of logged time into the same entry shape, so the
   Analysis totals, the hobby blocks and the log view can never disagree:
   routine ticks, challenge habits, skill sessions, bucket list hours and
   progress tasks. The log is derived from the trackers, so removing a tick,
   a session or an item removes its entry at the same moment. */
(function () {
  'use strict';
  const PH = (window.PH = window.PH || {});
  const U = PH.util;

  const SOURCE_LABELS = {
    habit: 'Habit',
    routine: 'Routine',
    skill: 'Skill tracker',
    bucket: 'Bucket list',
    progress: 'Progress checklist',
  };

  function state() { return PH.state || {}; }

  function sectionOf(categoryId, fallback) {
    const category = categoryId ? PH.store.categoryById(categoryId) : null;
    if (category) return category.section;
    return fallback || 'mind';
  }

  function nameOf(categoryId, fallback) {
    const category = categoryId ? PH.store.categoryById(categoryId) : null;
    return category ? category.name : (fallback || 'No hobby');
  }

  function push(list, entry) {
    if (!entry || !(entry.hours > 0) || !entry.date) return;
    const key = [entry.date, entry.sourceType, entry.hobby, entry.sourceName, entry.challenge || ''].join('|').toLowerCase();
    const found = list.find(function (row) { return row.key === key; });
    if (found) { found.hours += entry.hours; return; }
    list.push(Object.assign({ key: key }, entry));
  }

  /* --------------------------------- entries -------------------------------- */
  function entries() {
    const list = [];
    const challenges = state().challenges || [];

    /* Challenge habits: one entry per tick, dated the day it was ticked. */
    challenges.forEach(function (challenge) {
      const split = PH.scoring.splitWeeks(challenge);
      Object.keys(challenge.checks || {}).forEach(function (key) {
        const parts = key.split(':');
        if (parts.length < 3) return;
        const week = Number(parts[0]);
        const habit = PH.scoring.planForWeek(challenge, split ? week : 1).find(function (h) { return h.id === parts[1]; });
        if (!habit) return;
        const stamp = challenge.checks[key];
        const date = stamp ? U.dateKey(new Date(stamp)) : '';
        if (!date) return;
        push(list, {
          date: date,
          section: sectionOf(habit.categoryId, habit.section || challenge.section),
          hobby: nameOf(habit.categoryId, habit.section || challenge.section),
          categoryId: habit.categoryId || null,
          hours: Number(habit.hours) || 1,
          sourceType: 'habit',
          sourceName: habit.name,
          challenge: challenge.title,
        });
      });
    });

    /* Routine ticks. */
    const doneMap = state().routineDone || {};
    (state().routines || []).forEach(function (routine) {
      Object.keys(doneMap).forEach(function (date) {
        if ((doneMap[date] || []).indexOf(routine.id) === -1) return;
        push(list, {
          date: date,
          section: sectionOf(routine.categoryId, routine.section),
          hobby: nameOf(routine.categoryId, routine.section),
          categoryId: routine.categoryId || null,
          hours: PH.scoring.routineHours(routine),
          sourceType: 'routine',
          sourceName: routine.name,
          challenge: '',
        });
      });
    });

    /* Skill sessions and manual adjustments. */
    challenges.forEach(function (challenge) {
      (challenge.skills || []).forEach(function (skill) {
        (skill.sessions || []).forEach(function (session) {
          const seconds = Number(session.seconds) || 0;
          if (!seconds) return;
          push(list, {
            date: U.dateKey(new Date(session.end || session.start)),
            section: sectionOf(skill.categoryId, challenge.section),
            hobby: nameOf(skill.categoryId, challenge.section),
            categoryId: skill.categoryId || null,
            hours: seconds / 3600,
            sourceType: 'skill',
            sourceName: skill.name,
            challenge: challenge.title,
          });
        });
        (skill.adjustments || []).forEach(function (adjustment) {
          const seconds = Number(adjustment.seconds) || 0;
          if (!seconds) return;
          push(list, {
            date: U.dateKey(new Date(adjustment.at)),
            section: sectionOf(skill.categoryId, challenge.section),
            hobby: nameOf(skill.categoryId, challenge.section),
            categoryId: skill.categoryId || null,
            hours: seconds / 3600,
            sourceType: 'skill',
            sourceName: skill.name,
            challenge: challenge.title,
          });
        });
      });
    });

    /* Bucket list hours. They never become a habit. */
    challenges.forEach(function (challenge) {
      (challenge.bucket || []).forEach(function (item) {
        (item.hoursLog || []).forEach(function (row) {
          push(list, {
            date: row.date,
            section: sectionOf(item.categoryId, challenge.section),
            hobby: nameOf(item.categoryId, challenge.section),
            categoryId: item.categoryId || null,
            hours: Number(row.hours) || 0,
            sourceType: 'bucket',
            sourceName: item.text,
            challenge: challenge.title,
          });
        });
      });
    });

    /* A progress task that reached 100% logs its time once. */
    challenges.forEach(function (challenge) {
      (challenge.progress || []).forEach(function (item) {
        const hours = Number(item.timeHours) || 0;
        if (!hours || (item.value || 0) < 100 || !item.categoryId) return;
        const history = item.history || [];
        const reached = history.filter(function (row) { return (row.value || 0) >= 100; })[0] || history[history.length - 1];
        push(list, {
          date: U.dateKey(new Date(reached && reached.at ? reached.at : Date.now())),
          section: sectionOf(item.categoryId, challenge.section),
          hobby: nameOf(item.categoryId, challenge.section),
          categoryId: item.categoryId,
          hours: hours,
          sourceType: 'progress',
          sourceName: item.name,
          challenge: challenge.title,
        });
      });
    });

    return list.sort(function (a, b) { return a.date < b.date ? 1 : a.date > b.date ? -1 : 0; });
  }

  function filterEntries(options) {
    const opts = options || {};
    return entries().filter(function (entry) {
      if (opts.section && opts.section !== 'all' && entry.section !== opts.section) return false;
      if (opts.categoryId && entry.categoryId !== opts.categoryId) return false;
      if (opts.sourceType && entry.sourceType !== opts.sourceType) return false;
      if (opts.from && entry.date < opts.from) return false;
      if (opts.to && entry.date > opts.to) return false;
      return true;
    });
  }

  /* The log opens on every entry there is, so its total matches the hobby
     total on the same card. A fixed 30-day window used to hide older time. */
  function firstDate() {
    const list = entries();
    let earliest = '';
    list.forEach(function (entry) { if (!earliest || entry.date < earliest) earliest = entry.date; });
    return earliest || U.addDays(U.todayKey(), -30);
  }

  function totalSeconds(options) {
    return filterEntries(options).reduce(function (sum, entry) { return sum + entry.hours * 3600; }, 0);
  }

  function sectionSeconds(section) {
    return totalSeconds({ section: section });
  }

  /* Only the sources that are not already counted as habits (bucket, progress). */
  function categorySeconds(categoryId) {
    return filterEntries({ categoryId: categoryId }).filter(function (entry) {
      return entry.sourceType === 'bucket' || entry.sourceType === 'progress';
    }).reduce(function (sum, entry) { return sum + entry.hours * 3600; }, 0);
  }

  /* ------------------------------- the log view ----------------------------- */
  function openLog(startSection) {
    const filters = { section: startSection || 'all', sourceType: '', from: firstDate(), to: U.todayKey() };
    const modal = PH.ui.openModal({
      title: 'Activity log',
      subtitle: 'Every hour logged from routines, habits, skills, bucket list items and progress tasks.',
      size: 'wide',
      body:
        '<div id="hours-log-filters"></div>' +
        '<div class="hours-log" id="hours-log"></div>',
      /* The date pickers here are filters, not typed content: closing the log
         must never ask to discard changes. */
      trackChanges: false,
      actions: [{ label: 'Close', kind: 'ghost' }],
      onMount: function (el) { paint(el); },
    });

    function paint(el) {
      el.querySelector('#hours-log-filters').innerHTML =
        '<div class="form-grid">' +
          '<div class="field"><label for="hl-from">From</label><input class="input" type="date" id="hl-from" value="' + filters.from + '"></div>' +
          '<div class="field"><label for="hl-to">To</label><input class="input" type="date" id="hl-to" value="' + filters.to + '"></div>' +
        '</div>' +
        '<div class="form-grid mt-2">' +
          '<div class="field"><label for="hl-section">Section</label><div class="select-wrap"><select class="select" id="hl-section">' +
            [['all', 'All sections']].concat(PH.store.SECTIONS.map(function (s) { return [s, PH.store.SECTION_LABELS[s]]; })).map(function (pair) {
              return '<option value="' + pair[0] + '"' + (filters.section === pair[0] ? ' selected' : '') + '>' + pair[1] + '</option>';
            }).join('') +
          '</select></div></div>' +
          '<div class="field"><label for="hl-source">Source</label><div class="select-wrap"><select class="select" id="hl-source">' +
            [['', 'All sources']].concat(Object.keys(SOURCE_LABELS).map(function (key) { return [key, SOURCE_LABELS[key]]; })).map(function (pair) {
              return '<option value="' + pair[0] + '"' + (filters.sourceType === pair[0] ? ' selected' : '') + '>' + pair[1] + '</option>';
            }).join('') +
          '</select></div></div>' +
        '</div>';
      el.querySelector('#hl-from').onchange = function (event) { filters.from = event.target.value; paintList(el); };
      el.querySelector('#hl-to').onchange = function (event) { filters.to = event.target.value; paintList(el); };
      el.querySelector('#hl-section').onchange = function (event) { filters.section = event.target.value; paintList(el); };
      el.querySelector('#hl-source').onchange = function (event) { filters.sourceType = event.target.value; paintList(el); };
      paintList(el);
    }

    function paintList(el) {
      const rows = filterEntries(filters);
      const total = rows.reduce(function (sum, entry) { return sum + entry.hours * 3600; }, 0);
      const box = el.querySelector('#hours-log');
      box.innerHTML =
        '<div class="hours-log-total"><span>Total time spent</span><b>' + U.hours(total) + '</b>' +
          '<span class="tiny muted">' + rows.length + (rows.length === 1 ? ' entry' : ' entries') + '</span></div>' +
        (rows.length
          ? '<div class="hours-log-list">' + rows.map(function (entry) {
              return '<div class="hours-log-row">' +
                '<span class="hl-date">' + U.fmtDate(entry.date, 'month-day') + '</span>' +
                '<span class="hl-name">' + U.escapeHTML(entry.sourceName) +
                  '<span class="hl-meta">' + (SOURCE_LABELS[entry.sourceType] || entry.sourceType) + ' · ' + U.escapeHTML(entry.hobby) +
                  (entry.challenge ? ' · ' + U.escapeHTML(entry.challenge) : '') + '</span></span>' +
                '<b>' + U.hours(entry.hours * 3600) + '</b>' +
              '</div>';
            }).join('') + '</div>'
          : '<p class="tiny muted mt-3">No hours in this range yet. Tick a routine or start a skill timer.</p>');
    }
  }

  /* ------------------------------ skill timers ------------------------------ */
  const HEARTBEAT_MS = 5000;
  const STALE_MS = 30000;

  function stopAt(skill, stamp) {
    const start = new Date(skill.runningStart).getTime();
    const endMs = stamp ? new Date(stamp).getTime() : Date.now();
    if (!Number.isFinite(start) || !Number.isFinite(endMs)) { skill.runningStart = null; return 0; }
    let seconds = Math.max(0, Math.round((endMs - start) / 1000));
    if (skill.maxHours > 0) {
      const cap = Math.round(Number(skill.maxHours) * 3600);
      const already = (skill.sessions || []).reduce(function (sum, s) { return sum + (s.seconds || 0); }, 0) +
        (skill.adjustments || []).reduce(function (sum, a) { return sum + (a.seconds || 0); }, 0);
      seconds = Math.min(seconds, Math.max(0, cap - already));
    }
    skill.sessions = skill.sessions || [];
    if (seconds > 0) {
      skill.sessions.push({
        id: U.uid('session'),
        start: new Date(start).toISOString(),
        end: new Date(endMs).toISOString(),
        seconds: seconds,
      });
      if (PH.store.addTimerSeconds) PH.store.addTimerSeconds(seconds);
    }
    skill.runningStart = null;
    skill.heartbeatAt = null;
    skill.autoStoppedAt = stamp ? new Date(endMs).toISOString() : null;
    return seconds;
  }

  /* Called on boot and when the page comes back: a timer whose heartbeat stopped
     is saved up to the last heartbeat, never for the time the app was closed. */
  function sweepTimers() {
    let changed = false;
    const now = Date.now();
    (state().challenges || []).forEach(function (challenge) {
      (challenge.skills || []).forEach(function (skill) {
        if (!skill.runningStart) return;
        const beat = skill.heartbeatAt ? new Date(skill.heartbeatAt).getTime() : new Date(skill.runningStart).getTime();
        if (now - beat <= STALE_MS) return;
        stopAt(skill, skill.heartbeatAt || skill.runningStart);
        changed = true;
      });
    });
    if (changed && PH.store.commit) PH.store.commit();
    return changed;
  }

  function heartbeat() {
    let changed = false;
    const now = new Date().toISOString();
    (state().challenges || []).forEach(function (challenge) {
      (challenge.skills || []).forEach(function (skill) {
        if (!skill.runningStart) return;
        const cap = Number(skill.maxHours) || 0;
        const elapsed = Math.max(0, Math.round((Date.now() - new Date(skill.runningStart).getTime()) / 1000));
        if (cap > 0 && elapsed >= cap * 3600) {
          stopAt(skill, null);
          changed = true;
          return;
        }
        skill.heartbeatAt = now;
        changed = true;
      });
    });
    if (changed && PH.store.commit) PH.store.commit();
  }

  function startHeartbeat() {
    if (startHeartbeat.timer) return;
    startHeartbeat.timer = setInterval(function () {
      if (document.visibilityState !== 'visible') return;
      heartbeat();
    }, HEARTBEAT_MS);
    document.addEventListener('visibilitychange', function () {
      if (document.visibilityState === 'visible') sweepTimers();
    });
    window.addEventListener('pagehide', function () {
      (state().challenges || []).forEach(function (challenge) {
        (challenge.skills || []).forEach(function (skill) { if (skill.runningStart) stopAt(skill, null); });
      });
      if (PH.store.saveNow) PH.store.saveNow();
    });
  }

  PH.hours = {
    SOURCE_LABELS,
    entries, filterEntries, totalSeconds, sectionSeconds, categorySeconds, firstDate,
    openLog, sweepTimers, heartbeat, startHeartbeat, stopTimer: stopAt,
  };
})();
