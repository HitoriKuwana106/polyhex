/* PolyHex — one place for the numbers behind a Challenge Summary and the
   daily routine analysis. No DOM here: the cards in js/features/summary.js
   only render what these builders return. */
(function () {
  'use strict';
  const PH = (window.PH = window.PH || {});
  const U = PH.util;

  const CHALLENGE_BANDS = [
    { name: 'Needs work', min: 0 },
    { name: 'Fair', min: 50 },
    { name: 'Good', min: 75 },
    { name: 'Excellent', min: 90 },
  ];

  const BALANCE_LABELS = [
    { name: 'Balanced', min: 85 },
    { name: 'Leaning', min: 60 },
  ];

  const TIMEFRAMES = ['Today', 'Daily', 'Monthly', 'Yearly'];

  const EMPTY_HOBBY = 'No activity recorded in this challenge';

  function clampPct(value) {
    const n = Number(value);
    if (!Number.isFinite(n)) return 0;
    return Math.max(0, Math.min(100, n));
  }

  function mean(values) {
    if (!values.length) return 0;
    return values.reduce(function (sum, value) { return sum + value; }, 0) / values.length;
  }

  function round1(value) {
    const n = Number(value);
    if (!Number.isFinite(n)) return 0;
    return Math.round(n * 10) / 10;
  }

  function hoursLabel(hours) {
    const n = Number(hours);
    if (!Number.isFinite(n) || n <= 0) return '0 h';
    return round1(n) + ' h';
  }

  function bandFor(score) {
    const value = clampPct(score);
    let found = CHALLENGE_BANDS[0];
    CHALLENGE_BANDS.forEach(function (band) { if (value >= band.min) found = band; });
    return found;
  }

  function balanceLabel(score, topSection) {
    const value = clampPct(score);
    if (value >= 85) return 'Balanced';
    if (value >= 60) return 'Leaning toward ' + (topSection ? topSection.name : 'one section');
    return 'Unbalanced';
  }

  /* Shares that are shown together must add to exactly 100%. */
  function largestRemainder(values) {
    const total = values.reduce(function (sum, value) { return sum + Math.max(0, value); }, 0);
    if (!total) return values.map(function () { return 0; });
    const raw = values.map(function (value) { return (Math.max(0, value) / total) * 100; });
    const floors = raw.map(function (value) { return Math.floor(value); });
    let left = 100 - floors.reduce(function (sum, value) { return sum + value; }, 0);
    const order = raw.map(function (value, index) { return { index: index, rest: value - Math.floor(value) }; })
      .sort(function (a, b) { return b.rest - a.rest || a.index - b.index; });
    let i = 0;
    while (left > 0 && order.length) {
      floors[order[i % order.length].index] += 1;
      left -= 1;
      i += 1;
    }
    return floors;
  }

  function dayKeysBetween(start, end) {
    const keys = [];
    let cursor = start;
    let guard = 0;
    while (cursor <= end && guard < 4000) {
      keys.push(cursor);
      cursor = U.addDays(cursor, 1);
      guard += 1;
    }
    return keys;
  }

  function challengeDays(challenge) {
    if (!challenge) return [];
    const start = U.dateKey(new Date(challenge.start));
    const plannedEnd = U.dateKey(new Date(challenge.end));
    const ended = challenge.endedAt ? U.dateKey(new Date(challenge.endedAt)) : plannedEnd;
    const end = ended < plannedEnd ? ended : plannedEnd;
    if (end < start) return [];
    return dayKeysBetween(start, end);
  }

  function longestPerfectStreak(days) {
    let best = 0;
    let run = 0;
    days.forEach(function (day) {
      if (day.perfect) { run += 1; if (run > best) best = run; } else run = 0;
    });
    return best;
  }

  /* A day the challenge had no checks on is worth 0%, even when a journal or a
     streak earns points on the global score. Exempted days keep the existing
     half-credit rule instead of becoming a zero. */
  function challengeDayValue(challenge, key) {
    const stats = PH.scoring.challengeStats(challenge, key);
    const touched = (stats.done || 0) > 0 || (stats.exemptCount || 0) > 0;
    if (!touched) return 0;
    return clampPct(PH.scoring.dayStats(key).consistency);
  }

  /* ------------------------------ snapshots -------------------------------- */
  /* A finished challenge keeps the names, sections and habit hours it was
     scored with, so renaming or deleting a hobby later cannot rewrite it. */
  function buildSnapshot(challenge) {
    const hobbies = {};
    const habits = {};
    (PH.state.categories || []).forEach(function (category) {
      hobbies[category.id] = { id: category.id, name: category.name, section: category.section, color: category.color };
    });
    const plans = challenge.weekPlans || {};
    Object.keys(plans).forEach(function (week) {
      (plans[week] || []).forEach(function (habit) {
        habits[habit.id] = {
          id: habit.id,
          name: habit.name,
          categoryId: habit.categoryId || null,
          section: habit.section || challenge.section || 'mind',
          hours: Number(habit.hours) || 0,
        };
      });
    });
    return { createdAt: new Date().toISOString(), hobbies: hobbies, habits: habits };
  }

  function hobbyInfo(id, fallbackSection, snapshot) {
    if (snapshot && snapshot.hobbies && snapshot.hobbies[id]) return snapshot.hobbies[id];
    const live = PH.store.categoryById(id);
    if (live) return { id: live.id, name: live.name, section: live.section, color: live.color };
    return { id: id, name: 'Deleted hobby', section: fallbackSection || 'mind', color: PH.store.SECTION_HEX[fallbackSection] || '#8b5cf6' };
  }

  function habitInfo(habit, snapshot) {
    if (snapshot && snapshot.habits && snapshot.habits[habit.id]) return snapshot.habits[habit.id];
    return {
      id: habit.id,
      name: habit.name,
      categoryId: habit.categoryId || null,
      section: habit.section || 'mind',
      hours: Number(habit.hours) || 0,
    };
  }

  /* ------------------------------ challenge math --------------------------- */
  function planFor(challenge, week) {
    return PH.scoring.planForWeek(challenge, week);
  }

  function challengeHobbyTotals(challenge, snapshot) {
    const map = {};
    const add = function (id, section, hours, checks) {
      const key = id || ('section:' + section);
      if (!map[key]) {
        const info = hobbyInfo(id, section, snapshot);
        map[key] = { id: id || key, name: info.name, section: info.section || section || 'mind', color: info.color || PH.store.SECTION_HEX[info.section] || 'var(--accent)', hours: 0, checks: 0 };
      }
      map[key].hours += hours;
      map[key].checks += checks;
    };

    if (challenge.type === 'habit') {
      const checks = challenge.checks || {};
      Object.keys(checks).forEach(function (key) {
        if (!checks[key]) return;
        const parts = key.split(':');
        const week = Number(parts[0]);
        const habit = planFor(challenge, week).find(function (h) { return h.id === parts[1]; });
        if (!habit) return;
        const info = habitInfo(habit, snapshot);
        add(info.categoryId, info.section || challenge.section || 'mind', Number(info.hours) || 0, 1);
      });
      return map;
    }

    if (challenge.type === 'skill') {
      (challenge.skills || []).forEach(function (skill) {
        let seconds = 0;
        (skill.sessions || []).forEach(function (session) {
          seconds += Math.max(0, Number(session.seconds) || 0);
        });
        (skill.adjustments || []).forEach(function (adjustment) {
          seconds += Number(adjustment.seconds) || 0;
        });
        if (seconds <= 0) return;
        const category = skill.categoryId ? hobbyInfo(skill.categoryId, challenge.section, snapshot) : null;
        add(skill.categoryId || null, (category && category.section) || challenge.section || 'mind', Math.max(0, seconds) / 3600, 1);
      });
      return map;
    }

    /* Bucket lists and progress checklists carry no hours. They still rank
       hobbies by how many items they got through. */
    const items = challenge.type === 'bucket' ? (challenge.bucket || []) : (challenge.progress || []);
    items.forEach(function (item) {
      const category = item.categoryId ? hobbyInfo(item.categoryId, challenge.section, snapshot) : null;
      const done = challenge.type === 'bucket'
        ? !!item.doneAt
        : (Number(item.value) || 0) >= 100;
      add(item.categoryId || null, (category && category.section) || challenge.section || 'mind', 0, done ? 1 : 0);
    });
    return map;
  }

  function rankHobbies(rows) {
    return rows.slice().sort(function (a, b) {
      if (b.hours !== a.hours) return b.hours - a.hours;
      if (b.checks !== a.checks) return b.checks - a.checks;
      return a.name.localeCompare(b.name);
    });
  }

  function splitHobbies(ranked) {
    if (!ranked.length) return { most: [], less: [] };
    const top = Math.max(1, Math.ceil(ranked.length / 2));
    return { most: ranked.slice(0, top), less: ranked.slice(top) };
  }

  function sectionConsistency(challenge, section, daySet, snapshot) {
    let expected = 0;
    let completed = 0;

    if (challenge.type === 'habit') {
      const weeks = Math.max(1, Number(challenge.weeks) || 1);
      for (let week = 1; week <= weeks; week += 1) {
        const plan = planFor(challenge, week);
        plan.forEach(function (habit) {
          const info = habitInfo(habit, snapshot);
          if ((info.section || challenge.section || 'mind') !== section) return;
          const start = U.addDays(U.dateKey(new Date(challenge.start)), (week - 1) * 7);
          const dates = dayKeysBetween(start, U.addDays(start, 6)).filter(function (key) { return daySet[key]; });
          dates.forEach(function (date) {
            const key = week + ':' + habit.id + ':' + U.parseKey(date).getDay();
            if ((challenge.exempted || {})[key]) return;
            expected += 1;
            if ((challenge.checks || {})[key]) completed += 1;
          });
        });
      }
    } else if (challenge.type === 'skill') {
      (challenge.skills || []).forEach(function (skill) {
        const info = skill.categoryId ? hobbyInfo(skill.categoryId, challenge.section, snapshot) : null;
        if (((info && info.section) || challenge.section || 'mind') !== section) return;
        let seconds = 0;
        (skill.sessions || []).forEach(function (session) { seconds += Math.max(0, Number(session.seconds) || 0); });
        (skill.adjustments || []).forEach(function (adjustment) { seconds += Number(adjustment.seconds) || 0; });
        expected += 1;
        if (seconds > 0) completed += 1;
      });
    } else {
      const items = challenge.type === 'bucket' ? (challenge.bucket || []) : (challenge.progress || []);
      items.forEach(function (item) {
        const info = item.categoryId ? hobbyInfo(item.categoryId, challenge.section, snapshot) : null;
        if (((info && info.section) || challenge.section || 'mind') !== section) return;
        expected += 1;
        if (challenge.type === 'bucket') { if (item.doneAt) completed += 1; }
        else completed += Math.min(1, Math.max(0, Number(item.value) || 0) / 100);
      });
    }

    if (!expected) return { expected: 0, completed: 0, value: 0, hasData: false };
    return { expected: expected, completed: completed, value: clampPct((completed / expected) * 100), hasData: true };
  }

  function balanceFor(sections) {
    const values = sections.map(function (section) { return section.consistency / 100; });
    const total = values.reduce(function (sum, value) { return sum + value; }, 0);
    if (!total) return { score: 0, hasData: false };
    const shares = values.map(function (value) { return value / total; });
    let drift = 0;
    shares.forEach(function (share) { drift += Math.abs(share - 1 / 3); });
    return { score: clampPct(100 * (1 - drift / (4 / 3))), hasData: true };
  }

  function buildChallengeSummary(challenge) {
    if (!challenge) return null;
    const snapshot = challenge.historySnapshot || null;
    const keys = challengeDays(challenge);
    const daySet = {};
    keys.forEach(function (key) { daySet[key] = true; });

    const days = keys.map(function (key) {
      const value = challengeDayValue(challenge, key);
      return { key: key, value: value, perfect: value === 100 };
    });
    const total = clampPct(mean(days.map(function (day) { return day.value; })));
    const perfectDays = days.filter(function (day) { return day.perfect; }).length;

    /* A challenge with one task list has no weeks anywhere, so it has no best or
       worst week either. */
    const weeks = [];
    const weekly = PH.scoring.splitWeeks(challenge);
    for (let i = 0; weekly && i < days.length; i += 7) {
      const slice = days.slice(i, i + 7);
      weeks.push({
        no: weeks.length + 1,
        start: slice[0].key,
        end: slice[slice.length - 1].key,
        dayCount: slice.length,
        partial: slice.length < 7,
        score: clampPct(mean(slice.map(function (day) { return day.value; }))),
        perfectDays: slice.filter(function (day) { return day.perfect; }).length,
      });
    }

    const best = function (a, b) {
      if (b.score !== a.score) return b.score - a.score;
      if (b.perfectDays !== a.perfectDays) return b.perfectDays - a.perfectDays;
      return a.no - b.no;
    };
    const rankedWeeks = weeks.slice().sort(best);
    const bestWeek = weeks.length ? rankedWeeks[0] : null;
    const worstWeek = weeks.length >= 2 ? rankedWeeks[rankedWeeks.length - 1] : null;

    const hobbyMap = challengeHobbyTotals(challenge, snapshot);
    const hobbyRows = rankHobbies(Object.keys(hobbyMap).map(function (key) { return hobbyMap[key]; }));
    const totalHours = hobbyRows.reduce(function (sum, row) { return sum + row.hours; }, 0);
    const split = splitHobbies(hobbyRows);

    const sectionRows = PH.store.SECTIONS.map(function (section) {
      const stats = sectionConsistency(challenge, section, daySet, snapshot);
      const hours = hobbyRows.filter(function (row) { return row.section === section; })
        .reduce(function (sum, row) { return sum + row.hours; }, 0);
      const checks = hobbyRows.filter(function (row) { return row.section === section; })
        .reduce(function (sum, row) { return sum + row.checks; }, 0);
      return {
        id: section,
        name: PH.store.SECTION_LABELS[section],
        color: PH.store.SECTION_HEX[section],
        hours: hours,
        checks: checks,
        consistency: stats.value,
        expected: stats.expected,
        completed: stats.completed,
        hasData: stats.hasData,
      };
    });
    const balanced = balanceFor(sectionRows);
    const sectionRank = sectionRows.slice().sort(function (a, b) {
      if (b.hours !== a.hours) return b.hours - a.hours;
      if (b.checks !== a.checks) return b.checks - a.checks;
      return a.name.localeCompare(b.name);
    });
    const topSection = sectionRank[0];

    const shares = largestRemainder(hobbyRows.map(function (row) { return row.hours; }));
    const sectionShares = largestRemainder(sectionRows.map(function (row) { return row.hours; }));

    const endedEarly = challenge.status === 'failed' && challenge.reason && /strike/i.test(challenge.reason);

    return {
      id: challenge.id,
      title: challenge.title,
      empty: days.length === 0 || !days.some(function (day) { return day.value > 0; }),
      emptyMessage: days.length ? EMPTY_HOBBY : 'This challenge had no days to score',
      days: days,
      daySet: daySet,
      totalConsistency: total,
      band: bandFor(total),
      perfectDays: perfectDays,
      dayCount: days.length,
      longestPerfectStreak: longestPerfectStreak(days),
      weeks: weeks,
      bestWeek: bestWeek,
      worstWeek: worstWeek,
      hobbies: hobbyRows.map(function (row, index) { return Object.assign({}, row, { share: shares[index] || 0, hoursLabel: hoursLabel(row.hours) }); }),
      most: split.most,
      less: split.less,
      totalHours: totalHours,
      totalHoursLabel: hoursLabel(totalHours),
      sections: sectionRows.map(function (row, index) { return Object.assign({}, row, { share: sectionShares[index] || 0 }); }),
      balance: { score: balanced.score, hasData: balanced.hasData, label: balanced.hasData ? balanceLabel(balanced.score, topSection) : 'No data' },
      topSection: topSection,
      sectionRank: sectionRank,
      endedEarly: endedEarly,
    };
  }

  /* ------------------------------- routines -------------------------------- */
  function routineHours(routine) {
    const direct = Number(routine && routine.hours);
    if (Number.isFinite(direct) && direct > 0) return direct;
    const name = String((routine && routine.name) || '').toLowerCase();
    let found = 0;
    (PH.state.challenges || []).forEach(function (challenge) {
      Object.keys(challenge.weekPlans || {}).forEach(function (week) {
        (challenge.weekPlans[week] || []).forEach(function (habit) {
          if (found) return;
          if (String(habit.name || '').toLowerCase() === name) found = Number(habit.hours) || 0;
        });
      });
    });
    return found;
  }

  function routineScheduled(routine, key) {
    const days = Array.isArray(routine.days) && routine.days.length ? routine.days : [0, 1, 2, 3, 4, 5, 6];
    return days.indexOf(U.parseKey(key).getDay()) !== -1;
  }

  function routineDay(date, routineId) {
    const routines = (PH.state.routines || []).filter(function (routine) {
      if (routineId && routine.id !== routineId) return false;
      return routineScheduled(routine, date);
    });
    const doneIds = (PH.state.routineDone || {})[date] || [];
    const exemptIds = (PH.state.routineExempted || {})[date] || [];
    const done = routines.filter(function (routine) { return doneIds.indexOf(routine.id) !== -1; }).length;
    const exempt = routines.filter(function (routine) { return exemptIds.indexOf(routine.id) !== -1; }).length;
    const credit = done + exempt * 0.5;
    const fraction = routines.length ? Math.min(1, credit / routines.length) : 0;
    const journaled = !!((PH.state.journals || []).find(function (journal) { return journal.date === date; })) ||
      ((PH.state.notes && PH.state.notes.index) || []).some(function (note) {
        return note.updated && U.dateKey(new Date(note.updated)) === date;
      });
    const secured = fraction > 0 || !!(((PH.state.activity || {})[date] || {}).restored);
    const consistency = clampPct(Math.round((70 * fraction + (journaled ? 20 : 0) + (secured ? 10 : 0)) * 10) / 10);
    return {
      date: date,
      scheduled: routines.length,
      done: done,
      exempt: exempt,
      hours: routines.filter(function (routine) { return doneIds.indexOf(routine.id) !== -1; })
        .reduce(function (sum, routine) { return sum + routineHours(routine); }, 0),
      fraction: fraction,
      journaled: journaled,
      secured: secured,
      consistency: consistency,
      perfect: consistency === 100,
    };
  }

  function periodFor(timeframe, opts) {
    const today = U.todayKey();
    const settings = opts || {};
    if (timeframe === 'Today') return { start: today, end: today, label: 'Today' };
    if (timeframe === 'Daily') {
      const key = settings.date || U.addDays(today, -1);
      const clamped = key > today ? today : key;
      return { start: clamped, end: clamped, label: U.fmtDate(clamped, 'month-day-year') };
    }
    if (timeframe === 'Monthly') {
      const now = new Date();
      const year = Number.isFinite(settings.year) ? settings.year : now.getFullYear();
      const month = Number.isFinite(settings.month) ? settings.month : now.getMonth();
      const start = U.dateKey(new Date(year, month, 1));
      const last = U.dateKey(new Date(year, month + 1, 0));
      const end = last > today ? today : last;
      return { start: start, end: end, label: U.monthLabel(year, month), year: year, month: month };
    }
    const now = new Date();
    const year = Number.isFinite(settings.year) ? settings.year : now.getFullYear();
    const start = U.dateKey(new Date(year, 0, 1));
    const last = U.dateKey(new Date(year, 11, 31));
    const end = last > today ? today : last;
    return { start: start, end: end, label: String(year), year: year };
  }

  function buildRoutineAnalysis(opts) {
    const settings = opts || {};
    const timeframe = TIMEFRAMES.indexOf(settings.timeframe) !== -1 ? settings.timeframe : 'Today';
    const period = periodFor(timeframe, settings);
    const routineId = settings.routineId || null;
    const allDays = period.end >= period.start ? dayKeysBetween(period.start, period.end) : [];
    const days = allDays.map(function (key) { return routineDay(key, routineId); });

    const totalConsistency = clampPct(mean(days.map(function (day) { return day.consistency; })));
    const perfectCount = days.filter(function (day) { return day.perfect; }).length;
    const today = U.todayKey();
    const liveDay = routineDay(today, routineId);

    const hobbies = {};
    days.forEach(function (day) {
      const routines = (PH.state.routines || []).filter(function (routine) {
        if (routineId && routine.id !== routineId) return false;
        if (!routineScheduled(routine, day.date)) return false;
        return (((PH.state.routineDone || {})[day.date] || []).indexOf(routine.id) !== -1);
      });
      routines.forEach(function (routine) {
        const category = routine.categoryId ? PH.store.categoryById(routine.categoryId) : null;
        const section = (category && category.section) || routine.section || 'mind';
        const key = category ? category.id : ('name:' + routine.name.toLowerCase());
        if (!hobbies[key]) {
          hobbies[key] = {
            id: key,
            name: category ? category.name : routine.name,
            section: section,
            color: (category && category.color) || PH.store.SECTION_HEX[section] || 'var(--accent)',
            hours: 0,
            checks: 0,
          };
        }
        hobbies[key].hours += routineHours(routine);
        hobbies[key].checks += 1;
      });
    });
    const hobbyRows = rankHobbies(Object.keys(hobbies).map(function (key) { return hobbies[key]; }));
    const totalHours = hobbyRows.reduce(function (sum, row) { return sum + row.hours; }, 0);
    const split = splitHobbies(hobbyRows);
    const shares = largestRemainder(hobbyRows.map(function (row) { return row.hours; }));

    const sectionRows = PH.store.SECTIONS.map(function (section) {
      const scheduled = (PH.state.routines || []).filter(function (routine) {
        if (routineId && routine.id !== routineId) return false;
        return (routine.section || 'mind') === section;
      });
      let expected = 0;
      let completed = 0;
      scheduled.forEach(function (routine) {
        allDays.forEach(function (key) {
          if (!routineScheduled(routine, key)) return;
          const exemptIds = ((PH.state.routineExempted || {})[key] || []);
          if (exemptIds.indexOf(routine.id) !== -1) return;
          expected += 1;
          if (((PH.state.routineDone || {})[key] || []).indexOf(routine.id) !== -1) completed += 1;
        });
      });
      const hours = hobbyRows.filter(function (row) { return row.section === section; })
        .reduce(function (sum, row) { return sum + row.hours; }, 0);
      return {
        id: section,
        name: PH.store.SECTION_LABELS[section],
        color: PH.store.SECTION_HEX[section],
        hours: hours,
        consistency: expected ? clampPct((completed / expected) * 100) : 0,
        expected: expected,
        completed: completed,
        hasData: expected > 0,
      };
    });
    const balanced = balanceFor(sectionRows);
    const sectionRank = sectionRows.slice().sort(function (a, b) {
      if (b.hours !== a.hours) return b.hours - a.hours;
      return a.name.localeCompare(b.name);
    });

    return {
      timeframe: timeframe,
      period: period,
      routineId: routineId,
      routines: PH.state.routines || [],
      days: days,
      empty: !days.length || !days.some(function (day) { return day.consistency > 0; }),
      emptyMessage: 'No activity recorded for this period',
      totalConsistency: totalConsistency,
      band: bandFor(totalConsistency),
      perfectDays: perfectCount,
      todayPerfect: liveDay.perfect,
      dayCount: days.length,
      longestPerfectStreak: longestPerfectStreak(days),
      hobbies: hobbyRows.map(function (row, index) { return Object.assign({}, row, { share: shares[index] || 0, hoursLabel: hoursLabel(row.hours) }); }),
      most: split.most,
      less: split.less,
      totalHours: totalHours,
      totalHoursLabel: hoursLabel(totalHours),
      sections: sectionRows,
      balance: { score: balanced.score, hasData: balanced.hasData, label: balanced.hasData ? balanceLabel(balanced.score, sectionRank[0]) : 'No data' },
      topSection: sectionRank[0],
      sectionRank: sectionRank,
      canGoBack: period.start > '1970-01-01',
      canGoForward: period.end < today,
    };
  }

  PH.summary = {
    CHALLENGE_BANDS,
    BALANCE_LABELS,
    TIMEFRAMES,
    bandFor,
    balanceLabel,
    largestRemainder,
    hoursLabel,
    buildSnapshot,
    buildChallengeSummary,
    buildRoutineAnalysis,
    challengeDays,
    routineDay,
  };
})();
