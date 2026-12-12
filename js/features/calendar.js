/* PolyHex — Calendar: month grid, journals, streak, reminders, monthly and yearly analysis. */
(function () {
  'use strict';
  const PH = (window.PH = window.PH || {});
  const U = PH.util;
  PH.pages = PH.pages || {};

  const view = { year: new Date().getFullYear(), month: new Date().getMonth() };
  const MONTH_COLORS = { Bad: 'var(--danger)', Average: 'var(--warning)', Good: 'var(--info)', Excellent: 'var(--success)', Perfect: 'var(--accent)' };

  function guard(fn) {
    return function (event) {
      if (!PH.storage.state().ready) {
        if (PH.settings) PH.settings.openSettings();
        PH.ui.toast('Set up storage first — nothing can be saved until then.', 'err');
        return;
      }
      return fn(event);
    };
  }

  function showMonth(year, month) {
    view.year = year;
    view.month = month;
  }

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

  function cellHtml(key, isToday) {
    const dayNumber = U.parseKey(key).getDate();
    const journal = PH.store.journal(key);
    const facts = dayFacts(key);
    const securedToday = PH.scoring.secured(key);
    const streak = securedToday ? PH.scoring.streakEndingAt(key).count : 0;
    const previousSecured = PH.scoring.secured(U.addDays(key, -1));
    const broken = !securedToday && previousSecured && U.daysBetween(key, U.todayKey()) >= 0;
    const done = facts.challengeRunning ? facts.challengeDone : facts.routineDone;
    const scheduled = facts.challengeRunning ? facts.challengeScheduled : facts.routineScheduled;
    const events = PH.store.remindersOn(key);
    const hasData = journal || streak || broken || scheduled || events.length;
    return '<button class="cal-cell ' + (isToday ? 'today' : '') + '" data-day="' + key + '" aria-label="' + U.fmtDate(key, 'long') + '">' +
      '<span class="cal-num">' + dayNumber + (isToday ? '<span class="today-tag">Today</span>' : '') + '</span>' +
      (journal
        ? '<span class="cal-line journal"><i class="dot ' + (journal.missing ? 'red' : 'green') + '"></i>' + (journal.missing ? 'Journal file missing' : 'Journal ›') + '</span>'
        : '') +
      (streak ? '<span class="cal-line streak"><i class="dot orange"></i>' + PH.icon('flame', 'ico-sm') + 'Streak ' + streak + '</span>' : '') +
      (broken ? '<span class="cal-line broken"><i class="dot red"></i>Streak broken</span>' : '') +
      (scheduled ? '<span class="cal-line tasks">' + done + '/' + scheduled + ' tasks</span><span class="progress"><i style="width:' + Math.round((done / scheduled) * 100) + '%"></i></span>' : '') +
      events.slice(0, 2).map(function (event) {
        return '<span class="cal-line event">' + U.escapeHTML(event.title) + '</span>';
      }).join('') +
      (events.length > 2 ? '<span class="cal-line event">+' + (events.length - 2) + ' more</span>' : '') +
      (!hasData ? '<span class="cal-spacer"></span>' : '') +
    '</button>';
  }

  function gridHtml() {
    const first = new Date(view.year, view.month, 1);
    const startOffset = first.getDay(); // Sunday first
    const days = new Date(view.year, view.month + 1, 0).getDate();
    const today = U.todayKey();
    let html = '<div class="cal-grid-head">' + U.WEEKDAYS_SHORT.map(function (d) { return '<div>' + d + '</div>'; }).join('') + '</div>';
    html += '<div class="cal-grid">';
    for (let i = 0; i < startOffset; i++) html += '<div class="cal-cell blank" aria-hidden="true"></div>';
    for (let d = 1; d <= days; d++) {
      const key = U.dateKey(new Date(view.year, view.month, d));
      html += cellHtml(key, key === today);
    }
    const trailing = (7 - ((startOffset + days) % 7)) % 7;
    for (let i = 0; i < trailing; i++) html += '<div class="cal-cell blank" aria-hidden="true"></div>';
    html += '</div>';
    return html;
  }

  /* -------------------------------- day modal ------------------------------- */
  function openDayModal(key) {
    const journal = PH.store.journal(key);
    const facts = dayFacts(key);
    const stats = PH.scoring.dayStats(key);
    const securedToday = PH.scoring.secured(key);
    const streak = securedToday ? PH.scoring.streakEndingAt(key).count : 0;
    const events = PH.store.remindersOn(key);
    const band = PH.scoring.bandFor(stats.consistency);
    /* The cache remembers what the last sync saw. The filesystem is asked again
       when the day opens, so a journal that is on the device is never called
       missing because of a flag from another session. */
    const journalState = function (missing) {
      return '<span style="color:' + (missing ? 'var(--danger)' : 'var(--journal)') + '">' + (missing ? 'Entry kept, file not in this folder' : 'Has journal') + '</span>';
    };

    PH.ui.openModal({
      title: U.fmtDate(key, 'long'),
      subtitle: 'Streak, tasks, consistency and events for this day.',
      body:
        '<div class="day-modal-grid">' +
          '<div>' +
            '<div class="kv"><span>Journal</span><b data-journal-state>' + (journal ? journalState(journal.missing) : 'None') + '</b></div>' +
            '<div class="kv"><span>Streak</span><b style="color:' + (streak ? 'var(--streak)' : 'var(--muted)') + '">' + (streak ? streak + ' days' : 'Not counted') + '</b></div>' +
            '<div class="kv"><span>Total challenge tasks completed</span><b>' + (facts.challengeRunning ? facts.challengeDone + ' / ' + facts.challengeScheduled : 'No total challenge task for today') + '</b></div>' +
            '<div class="kv"><span>Total daily routine completed</span><b>' + (facts.challengeRunning ? '<span class="muted">Current challenge is ongoing</span>' : facts.routineDone + ' / ' + facts.routineScheduled) + '</b></div>' +
          '</div>' +
          '<div class="day-consistency">' +
            PH.charts.ring({ value: stats.consistency, size: 116, color: band.color, caption: band.name, label: 'Consistency' }) +
            '<div><strong style="font-size:13px">Consistency</strong><p class="tiny muted mt-1">Tasks 70 · Journal or notes 20 · Streak 10. Resets every day.</p></div>' +
          '</div>' +
        '</div>' +
        '<hr class="divider">' +
        '<div class="flex-between"><span class="eyebrow">Events</span><button class="link-btn accent" data-add-event>' + PH.icon('plus', 'ico-sm') + 'Add event</button></div>' +
        '<div class="event-list">' +
          (events.length ? events.map(function (event) {
            return '<div class="event-row"><time>' + U.escapeHTML(event.time || '—') + '</time><span>' + U.escapeHTML(event.title) + '</span>' +
              '<button data-del-event="' + event.id + '" aria-label="Delete event">' + PH.icon('close', 'ico-sm') + '</button></div>';
          }).join('') : '<p class="tiny muted mt-2">No events on this day.</p>') +
        '</div>',
      actions: [
        { label: 'Close', kind: 'ghost' },
        { label: 'Routine history', kind: 'outline', onClick: function () { openRoutineHistory(key); } },
        { label: journal ? 'Open journal' : 'Write journal', kind: 'primary', onClick: function () { openJournal(key); } },
      ],
      onMount: function (el) {
        if (journal && PH.editor.journalFileFor) {
          PH.editor.journalFileFor(key).then(function (path) {
            const known = PH.store.journal(key);
            if (!known) return;
            const target = el.querySelector('[data-journal-state]');
            if (path) {
              if (known.missing) {
                PH.store.upsertJournal(key, { title: known.title, moods: known.moods || [], mood: known.mood || '', file: path, missing: false });
              }
              if (target) target.innerHTML = journalState(false);
            } else {
              if (!known.missing) {
                PH.store.upsertJournal(key, { title: known.title, moods: known.moods || [], mood: known.mood || '', file: '', missing: true });
              }
              if (target) target.innerHTML = journalState(true);
            }
          }).catch(function () { /* the cached state stands */ });
        }
        const add = el.querySelector('[data-add-event]');
        if (add) add.onclick = guard(function () { PH.ui.closeAllModals(); PH.pages.home.openReminderModal(key, { routineHistory: true, routineHistoryDate: key }); });
        el.querySelectorAll('[data-del-event]').forEach(function (btn) {
          btn.onclick = guard(function () {
            PH.store.removeReminder(btn.dataset.delEvent);
            PH.ui.closeAllModals();
            PH.refresh();
          });
        });
      },
    });
  }

  function openJournal(key) {
    if (!PH.storage.state().ready) { PH.settings.openStorageSetup(); return; }
    PH.ui.closeAllModals();
    PH.editor.openJournal(key, { onSaved: function () { PH.refresh(); } });
  }

  /* ------------------------------- lower blocks ----------------------------- */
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
    const month = PH.scoring.monthScore(view.year, view.month);
    const year = PH.scoring.yearScore(view.year);
    /* Today, month and year are three separate cards, not three rings crowded
       into one row. */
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
        tile('This month', month.score, PH.scoring.bandColor(month.score), U.MONTHS_SHORT[view.month] + ' ' + view.year, 76, 7) +
        tile('This year', year.score, PH.scoring.bandColor(year.score), String(view.year), 76, 7) +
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
    const summary = PH.scoring.monthSummary(view.year, view.month);
    const score = PH.scoring.monthScore(view.year, view.month);
    const band = PH.scoring.bandFor(score.score);
    const keys = monthKeys(view.year, view.month);
    const data = keys.map(function (key) {
      return { label: String(U.parseKey(key).getDate()), value: PH.scoring.dayStats(key).consistency };
    });
    return '<section class="card">' +
      '<div class="card-head"><span class="card-icon">' + PH.icon('analysis') + '</span><span class="card-title">Monthly Analysis</span>' +
        '<div class="card-actions"><span class="badge">' + U.monthLabel(view.year, view.month) + '</span></div></div>' +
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
    const summary = PH.scoring.yearSummary(view.year);
    const score = PH.scoring.yearScore(view.year);
    const band = PH.scoring.bandFor(score.score);
    const now = new Date();
    const data = U.MONTHS_SHORT.map(function (label, index) {
      const future = view.year > now.getFullYear() || (view.year === now.getFullYear() && index > now.getMonth());
      return { label: label, value: future ? 0 : PH.scoring.monthScore(view.year, index).score };
    });
    return '<section class="card">' +
      '<div class="card-head"><span class="card-icon">' + PH.icon('calendar') + '</span><span class="card-title">Yearly Analysis</span>' +
        '<div class="card-actions"><span class="badge">' + view.year + '</span></div></div>' +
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

  /* ---------------------------- routine history ----------------------------- */
  /* The previous days' routine tasks: what was scheduled, what was ticked. Ticks
     outlive the routine, so a deleted routine is still named here. */
  function routineHobbyLabel(routine) {
    const category = PH.store.categoryById(routine.categoryId);
    if (category) return category.name;
    return PH.store.SECTION_LABELS[routine.section] || '';
  }

  function routineTaskRow(routine, done) {
    return {
      name: routine.name,
      done: done,
      hours: PH.scoring.routineHours(routine),
      hobby: routineHobbyLabel(routine),
    };
  }

  function routineDays(limit) {
    const days = [];
    for (let i = 1; i <= limit; i += 1) {
      const day = routineDay(U.addDays(U.todayKey(), -i));
      if (day.tasks.length) days.push(day);
    }
    return days;
  }

  /* One day on its own: the calendar shows the routines of the day the user
     opened, not the whole history. */
  function routineDay(key) {
    const routines = PH.state.routines || [];
    const doneMap = PH.state.routineDone || {};
    const byId = new Map(routines.map(function (routine) { return [routine.id, routine]; }));
    const dow = U.parseKey(key).getDay();
    const scheduled = routines.filter(function (routine) {
      const repeat = Array.isArray(routine.days) && routine.days.length ? routine.days : [0, 1, 2, 3, 4, 5, 6];
      if (repeat.indexOf(dow) === -1) return false;
      /* A routine cannot have been scheduled before it was created. */
      return !routine.createdAt || U.dateKey(new Date(routine.createdAt)) <= key;
    });
    const doneIds = doneMap[key] || [];
    const tasks = scheduled.map(function (routine) {
      return routineTaskRow(routine, doneIds.indexOf(routine.id) !== -1);
    });
    doneIds.forEach(function (id) {
      if (scheduled.some(function (routine) { return routine.id === id; })) return;
      tasks.push(routineTaskRow(byId.get(id) || { name: 'Removed routine' }, true));
    });
    return {
      key: key,
      tasks: tasks,
      done: tasks.filter(function (task) { return task.done; }).length,
    };
  }

  /* Opened from a day, only that day is listed; opened from the calendar head
     or the journals card, the last days that had routine tasks are. */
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
              '<div class="rh-head"><span>' + U.fmtDate(day.key, 'long') + '</span>' +
                '<b>' + day.done + ' / ' + day.tasks.length + ' done</b></div>' +
              '<div class="routine-list rh-list">' + day.tasks.map(function (task) {
                return '<div class="routine-item' + (task.done ? ' done' : '') + '">' +
                  '<span class="rcheck" aria-hidden="true">' + PH.icon('check', 'ico-sm') + '</span>' +
                  '<span class="rlabel">' + U.escapeHTML(task.name) +
                    (task.hours ? '<span class="rhours">' + U.hours(task.hours * 3600) + '</span>' : '') +
                  '</span>' +
                  (task.hobby ? '<span class="rsection">' + U.escapeHTML(task.hobby) + '</span>' : '') +
                '</div>';
              }).join('') + '</div>' +
            '</div>';
          }).join('') + '</div>'
        : '<p class="modal-note">' + (only ? 'No routine tasks on this day.' : 'No routine history yet. Tick a routine and its past days appear here.') + '</p>',
      actions: [{ label: 'Close', kind: 'primary' }],
    });
  }

  function render(el) {
    /* The journals card and the day grid read the cached journal list, so an
       entry that only exists as a file would never show up. Fold the folder in
       first, then redraw once if that found anything new. */
    if (PH.storage.state().ready && PH.editor && PH.editor.syncJournalsFromDisk) {
      PH.editor.syncJournalsFromDisk().then(function (merged) {
        if (merged) PH.refresh();
      }).catch(function () { /* the card still renders from the cache */ });
    }
    el.innerHTML =
      PH.ui.storageBanner() +
      '<div class="page-head">' +
        '<div class="grow"><h1 class="page-title">Calendar</h1>' +
        '<p class="page-sub">Journals, streak days, tasks and reminders in one grid.</p></div>' +
        '<div class="head-actions">' +
          '<div class="month-nav">' +
            '<button class="icon-btn" data-month-move="-1" aria-label="Previous month">' + PH.icon('chevron-left') + '</button>' +
            '<span class="month-name">' + U.monthLabel(view.year, view.month) + '</span>' +
            '<button class="icon-btn" data-month-move="1" aria-label="Next month">' + PH.icon('chevron-right') + '</button>' +
          '</div>' +
          '<button class="btn outline sm" data-month-today>Today</button>' +
          '<button class="btn outline sm" data-routine-history>Routine history</button>' +
          '<button class="btn primary" data-add-journal>' + PH.icon('plus') + 'Journal</button>' +
        '</div>' +
      '</div>' +
      gridHtml() +
      '<div class="cal-lower">' + journalsBlock() + consistencyBlock() + '</div>' +
      /* Monthly and Yearly are their own cards, so they need the same rhythm
         rather than sitting border-to-border under the consistency card. */
      '<div class="cal-analysis">' + monthlyBlock() + yearlyBlock() + '</div>';

    PH.hydrateIcons(el);

    el.querySelectorAll('[data-day]').forEach(function (cell) {
      cell.onclick = function () { openDayModal(cell.dataset.day); };
    });
    el.querySelectorAll('[data-month-move]').forEach(function (btn) {
      btn.onclick = function () {
        const delta = Number(btn.dataset.monthMove);
        const next = new Date(view.year, view.month + delta, 1);
        view.year = next.getFullYear();
        view.month = next.getMonth();
        render(el);
      };
    });
    el.querySelector('[data-month-today]').onclick = function () {
      const now = new Date();
      view.year = now.getFullYear();
      view.month = now.getMonth();
      render(el);
    };
    el.querySelectorAll('[data-add-journal]').forEach(function (btn) {
      btn.onclick = function () { openJournal(U.todayKey()); };
    });
    el.querySelectorAll('[data-routine-history]').forEach(function (btn) {
      btn.onclick = function () { openRoutineHistory(); };
    });
    el.querySelectorAll('[data-open-journal]').forEach(function (btn) {
      btn.onclick = function () { openJournal(btn.dataset.openJournal); };
    });
    const all = el.querySelector('[data-all-journals]');
    if (all) all.onclick = function () {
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
    };
    PH.ui.bindSetup(el);
  }

  PH.pages.calendar = { render: render, showMonth: showMonth, openDayModal: openDayModal, openRoutineHistory: openRoutineHistory };
})();
