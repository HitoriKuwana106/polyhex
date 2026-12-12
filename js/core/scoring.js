/* PolyHex — one consistency formula for the whole app, plus the Focus Score and streak.
   Consistency: Tasks 70 + Journal 20 + Streak 10. Focus is engagement, not consistency. */
(function () {
  'use strict';
  const PH = (window.PH = window.PH || {});
  const U = PH.util;

  const BANDS = [
    { name: 'Bad', min: 0, max: 40, color: 'var(--danger)' },
    { name: 'Average', min: 41, max: 60, color: 'var(--warning)' },
    { name: 'Good', min: 61, max: 75, color: 'var(--info)' },
    { name: 'Excellent', min: 76, max: 90, color: 'var(--success)' },
    { name: 'Perfect', min: 91, max: 100, color: 'var(--accent)' },
  ];

  const MESSAGES = {
    daily: {
      Bad: 'Not today either?',
      Average: 'Half a day is still a day.',
      Good: 'Showing up. Keep the pace.',
      Excellent: 'That is what a good day looks like.',
      Perfect: 'Everything done. Remember this feeling.',
    },
    month: {
      Bad: 'There is still a long road ahead.',
      Average: 'You are drifting. Pick a direction.',
      Good: 'Solid month. No drama, just work.',
      Excellent: 'The month bends to you.',
      Perfect: 'Untouchable month.',
    },
    year: {
      Bad: 'Wake up. You’re getting comfortable.',
      Average: 'A year of half-effort ends here.',
      Good: 'You built something this year.',
      Excellent: 'A year that changed the shape of you.',
      Perfect: 'This is the standard now.',
    },
    challenge: {
      Bad: 'Start again before the week ends.',
      Average: 'Momentum is cheap right now. Take it.',
      Good: 'On track. Do not get soft.',
      Excellent: 'Strong week. Keep it boring.',
      Perfect: 'Perfect execution.',
    },
  };

  function state() { return PH.state; }

  /* ------------------------------- challenge data --------------------------- */
  /* A challenge either separates its content into weeks or keeps one task list
     for the whole run. Old records have no flag: they stay split when more than
     one week carries tasks, which is how they behaved before the toggle. */
  function splitWeeks(challenge) {
    if (!challenge) return false;
    if (challenge.splitWeeks !== undefined) return !!challenge.splitWeeks;
    const plans = challenge.weekPlans || {};
    const used = Object.keys(plans).filter(function (week) { return (plans[week] || []).length > 0; });
    return used.length > 1;
  }

  function planForWeek(challenge, weekNo) {
    if (!challenge) return [];
    if (!splitWeeks(challenge)) return (challenge.weekPlans && challenge.weekPlans[1]) || [];
    return (challenge.weekPlans && challenge.weekPlans[weekNo]) || [];
  }

  /* A split challenge tracks one column per weekday in each week. A challenge
     with one task list tracks each real date instead, so a Monday in week 2 is
     not the same tick as the Monday in week 1. */
  function habitKey(challenge, week, habitId, date) {
    if (!splitWeeks(challenge)) return '1:' + habitId + ':' + date;
    return week + ':' + habitId + ':' + U.parseKey(date).getDay();
  }

  function habitTicked(challenge, week, habitId, date) {
    const checks = challenge.checks || {};
    if (checks[habitKey(challenge, week, habitId, date)]) return true;
    if (splitWeeks(challenge)) return false;
    /* Keys written before the toggle existed. */
    return !!checks[week + ':' + habitId + ':' + U.parseKey(date).getDay()];
  }

  function habitExempt(challenge, week, habitId, date) {
    const map = challenge.exempted || {};
    if (map[habitKey(challenge, week, habitId, date)]) return true;
    if (splitWeeks(challenge)) return false;
    return !!map[week + ':' + habitId + ':' + U.parseKey(date).getDay()];
  }

  function mondayOf(key) {
    const day = U.parseKey(key);
    return U.addDays(key, -((day.getDay() + 6) % 7));
  }

  function weekForDate(challenge, date) {
    const start = U.dateKey(new Date(challenge.start));
    const diff = U.daysBetween(start, date);
    if (diff < 0) return 1;
    return Math.max(1, Math.min(challenge.weeks || 4, Math.floor(diff / 7) + 1));
  }

  function challengeEndedDate(challenge) {
    return challenge.endedAt ? U.dateKey(new Date(challenge.endedAt)) : U.dateKey(new Date(challenge.end));
  }

  function activeOn(challenge, date) {
    const start = U.dateKey(new Date(challenge.start));
    const end = U.dateKey(new Date(challenge.end));
    return date >= start && date <= end;
  }

  function skillSecondsOn(challenge, date) {
    let seconds = 0;
    (challenge.skills || []).forEach(function (skill) {
      (skill.sessions || []).forEach(function (session) {
        const startDate = U.dateKey(new Date(session.start));
        const endDate = U.dateKey(new Date(session.end || session.start));
        if (startDate === date || endDate === date) {
          if (startDate === endDate) seconds += session.seconds || 0;
          else if (startDate === date) seconds += session.seconds || 0;
        }
      });
      (skill.adjustments || []).forEach(function (adj) {
        if (U.dateKey(new Date(adj.at)) === date) seconds += adj.seconds || 0;
      });
    });
    return Math.max(0, seconds);
  }

  function exemptMap(challenge) {
    if (!challenge.exempted || typeof challenge.exempted !== 'object') challenge.exempted = {};
    return challenge.exempted;
  }

  /** How many items are excused on this date. Exempted is never counted as done. */
  function exemptCountOn(challenge, date) {
    if (!challenge) return 0;
    const map = challenge.exempted || {};
    const week = weekForDate(challenge, date);
    const dow = U.parseKey(date).getDay();
    const plan = planForWeek(challenge, week);
    let count = 0;
    if (challenge.type === 'habit') {
      count = plan.filter(function (h) { return habitExempt(challenge, week, h.id, date); }).length;
    } else if (challenge.type === 'bucket') {
      count = (challenge.bucket || []).filter(function (item) { return !!map[item.id + ':' + date]; }).length;
    } else if (challenge.type === 'skill') {
      count = map['skill:' + date] ? 1 : 0;
    } else if (challenge.type === 'progress') {
      count = (challenge.progress || []).filter(function (item) { return !!map['p:' + item.id + ':' + date]; }).length;
    }
    return count;
  }

  function challengeStats(challenge, date) {
    const week = weekForDate(challenge, date);
    const dow = U.parseKey(date).getDay();
    const result = { scheduled: 0, done: 0, fraction: 0, acted: false, exempt: false, exemptCount: 0, week: week };
    if (!challenge) return result;
    result.exemptCount = exemptCountOn(challenge, date);
    result.exempt = result.exemptCount > 0;
    if (challenge.type === 'habit') {
      const plan = planForWeek(challenge, week);
      result.scheduled = plan.length;
      result.done = plan.filter(function (h) { return habitTicked(challenge, week, h.id, date); }).length;
      result.acted = result.done > 0 || result.exemptCount > 0;
    } else if (challenge.type === 'bucket') {
      const items = challenge.bucket || [];
      result.scheduled = items.length;
      result.done = items.filter(function (item) {
        return item.doneAt && U.dateKey(new Date(item.doneAt)) <= date;
      }).length;
      result.acted = items.some(function (item) { return item.doneAt && U.dateKey(new Date(item.doneAt)) === date; }) || U.dateKey(new Date(challenge.start)) === date || result.exemptCount > 0;
    } else if (challenge.type === 'skill') {
      const skills = challenge.skills || [];
      result.scheduled = Math.max(1, skills.length) * 1800;
      const seconds = skillSecondsOn(challenge, date);
      result.done = Math.round(seconds / 60);
      result.acted = seconds > 0 || result.exemptCount > 0;
      result.fraction = Math.min(1, seconds / (Math.max(1, skills.length) * 1800));
      return result;
    } else if (challenge.type === 'progress') {
      const items = challenge.progress || [];
      result.scheduled = items.length;
      if (challenge.term === 'short') {
        result.done = items.filter(function (item) { return (item.value || 0) >= 100; }).length;
      } else {
        result.done = items.reduce(function (sum, item) { return sum + (item.value || 0) / 100; }, 0);
      }
      result.acted = items.some(function (item) {
        return (item.history || []).some(function (h) { return U.dateKey(new Date(h.at)) === date; });
      }) || result.exemptCount > 0;
      result.fraction = items.length ? Math.min(1, result.done / items.length) : 0;
      return result;
    }
    result.fraction = result.scheduled ? result.done / result.scheduled : 0;
    return result;
  }

  function includedChallenges(date) {
    return state().challenges.filter(function (c) {
      if (c.status === 'failed' || c.status === 'archived') return false;
      const starts = U.dateKey(new Date(c.start));
      /* A challenge that was closed early no longer schedules anything after
         the day it ended, so its leftover days leave the calendar at once. */
      const ends = c.status === 'completed' && c.endedAt
        ? U.dateKey(new Date(c.endedAt))
        : U.dateKey(new Date(c.end));
      if (date < starts || date > ends) return false;
      return true;
    });
  }

  function tasksFractionForDate(date) {
    const included = includedChallenges(date);
    if (included.length) {
      let total = 0;
      let counted = 0;
      let exempt = 0;
      included.forEach(function (challenge) {
        const stats = challengeStats(challenge, date);
        const include = challenge.term === 'short' || stats.acted;
        if (!include) return;
        /* An exempted item is worth half a completed one. It goes into the
           fraction itself so every consumer — consistency, habits, focus,
           analysis and the graph — sees the same 0.5 credit. */
        total += stats.scheduled ? (stats.done + (stats.exemptCount || 0) * 0.5) / stats.scheduled : 0;
        exempt += stats.exemptCount || 0;
        counted += 1;
      });
      return { fraction: counted ? Math.min(1, total / counted) : 0, source: 'challenge', count: counted, exempt: exempt };
    }
    const routines = (state().routines || []).filter(function (r) {
      const days = Array.isArray(r.days) && r.days.length ? r.days : [0, 1, 2, 3, 4, 5, 6];
      return days.indexOf(U.parseKey(date).getDay()) !== -1;
    });
    if (!routines.length) return { fraction: 0, source: 'routine', count: 0, exempt: 0 };
    const doneIds = state().routineDone[date] || [];
    const exemptIds = (state().routineExempted || {})[date] || [];
    const done = routines.filter(function (r) { return doneIds.indexOf(r.id) !== -1; }).length;
    const exempt = routines.filter(function (r) { return exemptIds.indexOf(r.id) !== -1; }).length;
    const credit = done + exempt * 0.5;
    return { fraction: Math.min(1, credit / routines.length), source: 'routine', count: routines.length, exempt: exempt };
  }

  function tasksScheduledOn(date) {
    const included = includedChallenges(date);
    if (included.length) {
      let scheduled = 0;
      included.forEach(function (challenge) {
        const stats = challengeStats(challenge, date);
        if (challenge.term === 'short' || stats.acted) scheduled += stats.scheduled || 0;
      });
      return scheduled;
    }
    return (state().routines || []).filter(function (r) {
      const days = Array.isArray(r.days) && r.days.length ? r.days : [0, 1, 2, 3, 4, 5, 6];
      return days.indexOf(U.parseKey(date).getDay()) !== -1;
    }).length;
  }

  function tasksDoneOn(date) {
    const included = includedChallenges(date);
    if (included.length) {
      let done = 0;
      included.forEach(function (challenge) {
        const stats = challengeStats(challenge, date);
        if (challenge.term === 'short' || stats.acted) done += stats.done || 0;
      });
      return done;
    }
    return (state().routineDone[date] || []).length;
  }

  function sectionTasksFraction(date, section) {
    const included = includedChallenges(date);
    if (included.length) {
      let total = 0, counted = 0;
      included.forEach(function (challenge) {
        let scheduled = 0, done = 0;
        if (challenge.type === 'habit') {
          const week = weekForDate(challenge, date);
          const dow = U.parseKey(date).getDay();
          planForWeek(challenge, week).forEach(function (habit) {
            if ((habit.section || challenge.section || 'mind') !== section) return;
            scheduled += 1;
            if (habitTicked(challenge, week, habit.id, date)) done += 1;
          });
        } else if (challenge.type === 'bucket' || challenge.type === 'progress') {
          const items = challenge.type === 'bucket' ? (challenge.bucket || []) : (challenge.progress || []);
          items.forEach(function (item) {
            const cat = PH.store.categoryById(item.categoryId);
            if ((cat && cat.section) !== section && (challenge.section || 'mind') !== section) return;
            scheduled += 1;
            if (challenge.type === 'bucket') {
              if (item.doneAt && U.dateKey(new Date(item.doneAt)) <= date) done += 1;
            } else if ((item.value || 0) >= 100) done += 1;
          });
        } else if (challenge.type === 'skill') {
          if ((challenge.section || 'mind') !== section) return;
          const seconds = skillSecondsOn(challenge, date);
          scheduled += 1;
          done += Math.min(1, seconds / 1800);
        }
        const stats = challengeStats(challenge, date);
        const include = challenge.term === 'short' || stats.acted;
        if (!include) return;
        if (!scheduled) { total += 0; counted += 1; return; }
        total += Math.min(1, done / scheduled);
        counted += 1;
      });
      return { fraction: counted ? Math.min(1, total / counted) : 0, source: 'challenge' };
    }
    const routines = (state().routines || []).filter(function (r) {
      if (r.section !== section) return false;
      const days = Array.isArray(r.days) && r.days.length ? r.days : [0, 1, 2, 3, 4, 5, 6];
      return days.indexOf(U.parseKey(date).getDay()) !== -1;
    });
    if (!routines.length) return { fraction: 0, source: 'routine' };
    const doneIds = state().routineDone[date] || [];
    const done = routines.filter(function (r) { return doneIds.indexOf(r.id) !== -1; }).length;
    return { fraction: done / routines.length, source: 'routine' };
  }

  function notesChangedOn(date) {
    const notes = (state().notes && state().notes.index) || [];
    return notes.some(function (n) {
      if (!n.updated) return false;
      return U.dateKey(new Date(n.updated)) === date;
    });
  }

  function dayStats(date) {
    const dateValue = date || U.todayKey();
    const tasks = tasksFractionForDate(dateValue);
    const journaled = !!((state().journals || []).find(function (j) { return j.date === dateValue; })) || notesChangedOn(dateValue);
    /* A journal entry is activity for that day, so it secures the day and keeps
       the streak alive on its own. Removing it takes the day back. */
    const secured = tasks.fraction > 0 || journaled || !!((state().activity[dateValue] || {}).restored);
    /* Half credit already lives in tasks.fraction; adding a flat bonus here
       would count an exemption twice. */
    const consistency = Math.round(Math.min(100, 70 * tasks.fraction + (journaled ? 20 : 0) + (secured ? 10 : 0)) * 10) / 10;
    return {
      date: dateValue,
      fraction: tasks.fraction,
      tasks: Math.round(tasks.fraction * 100),
      source: tasks.source,
      journaled: journaled,
      secured: secured,
      exempt: tasks.exempt || 0,
      consistency: consistency,
    };
  }

  function cacheDay(date) {
    if (!state().activity) return;
    const stats = dayStats(date);
    const day = PH.store.dayActivity(date);
    day.tasks = stats.tasks;
    day.consistency = stats.consistency;
    day.journaled = stats.journaled;
    day.secured = stats.secured;
  }

  function secured(date) {
    return dayStats(date).secured;
  }

  function streakEndingAt(date) {
    let cursor = date;
    let count = 0;
    let guard = 0;
    while (guard < 3650) {
      guard += 1;
      if (!secured(cursor)) break;
      count += 1;
      cursor = U.addDays(cursor, -1);
    }
    return { count: count, start: U.addDays(cursor, 1) };
  }

  function currentStreak() {
    const today = U.todayKey();
    if (secured(today)) return streakEndingAt(today).count;
    const yesterday = U.addDays(today, -1);
    if (secured(yesterday)) return streakEndingAt(yesterday).count;
    return 0;
  }

  function milestonesFor(current) {
    const base = [7, 14, 30, 60, 100];
    let next = base.find(function (m) { return m > current; });
    if (!next) next = Math.ceil((current + 1) / 100) * 100;
    let previous = 0;
    base.forEach(function (m) { if (m <= current) previous = m; });
    if (previous === 100) previous = Math.floor(current / 100) * 100;
    return { next: next, previous: previous, progress: Math.min(1, Math.max(0, (current - previous) / Math.max(1, next - previous))) };
  }

  function streakDaysMap(monthKeys) {
    const map = {};
    monthKeys.forEach(function (key) {
      const count = streakEndingAt(key).count;
      if (count > 0) map[key] = count;
    });
    return map;
  }

  /* A break has a date, and the notice is remembered against that date. Once the
     user has answered it, no reload, other device or restored backup can bring
     it back for the same break. */
  function noticeSeen(brokenOn) {
    const st = state();
    st.streak = st.streak || {};
    st.streak.noticesSeen = st.streak.noticesSeen || [];
    return st.streak.noticesSeen.indexOf(brokenOn) !== -1;
  }

  function markNoticeSeen(brokenOn) {
    if (!brokenOn) return;
    state().streak.noticesSeen = state().streak.noticesSeen || [];
    if (state().streak.noticesSeen.indexOf(brokenOn) === -1) state().streak.noticesSeen.push(brokenOn);
  }

  function refreshStreakNotice() {
    const st = state();
    st.streak = st.streak || {};
    if (st.streak.notice && !st.streak.notice.dismissed) {
      if (noticeSeen(st.streak.notice.brokenOn)) { st.streak.notice = null; return null; }
      /* The day a notice calls broken can become active later (a journal, a
         tick or a restored day). The notice is then false, so it goes away. */
      if (secured(st.streak.notice.brokenOn)) {
        st.streak.notice = null;
        PH.store.saveNow();
        return null;
      }
      return st.streak.notice;
    }
    if (st.streak.notice && st.streak.notice.dismissed) return null;
    const today = U.todayKey();
    if (secured(today) || secured(U.addDays(today, -1))) return null;
    let cursor = U.addDays(today, -1);
    let found = null;
    for (let i = 0; i < 45; i++) {
      if (secured(cursor)) { found = cursor; break; }
      cursor = U.addDays(cursor, -1);
    }
    if (!found) return null;
    const prior = streakEndingAt(found).count;
    if (!prior) return null;
    const brokenOn = U.addDays(found, 1);
    if (noticeSeen(brokenOn)) return null;
    st.streak.notice = { brokenOn: brokenOn, prior: prior, deadline: null, tasks: [], done: [], dismissed: false };
    PH.store.saveNow();
    return st.streak.notice;
  }

  function pickRestoreTasks() {
    const hobbies = PH.store.allHobbies();
    const pool = hobbies.slice();
    const picked = [];
    while (picked.length < 3 && pool.length) {
      const index = Math.floor(Math.random() * pool.length);
      picked.push({ id: U.uid('task'), label: pool[index].name, section: pool[index].section });
      pool.splice(index, 1);
    }
    return picked;
  }

  function startRestore() {
    const notice = state().streak.notice;
    if (!notice) return null;
    notice.tasks = pickRestoreTasks();
    notice.deadline = new Date(Date.now() + 24 * 3600 * 1000).toISOString();
    notice.done = [];
    PH.store.commit();
    return notice;
  }

  function tickRestoreTask(id) {
    const notice = state().streak.notice;
    if (!notice || !notice.deadline) return { done: false };
    if (new Date(notice.deadline).getTime() < Date.now()) return { done: false, expired: true };
    const index = notice.done.indexOf(id);
    if (index === -1) notice.done.push(id); else notice.done.splice(index, 1);
    const complete = notice.tasks.length > 0 && notice.done.length >= notice.tasks.length;
    if (complete) {
      PH.store.dayActivity(notice.brokenOn).restored = true;
      notice.dismissed = true;
      markNoticeSeen(notice.brokenOn);
      PH.store.addInteraction(3);
    } else {
      PH.store.commit();
    }
    return { done: complete, notice: notice };
  }

  function dismissStreakNotice() {
    const notice = state().streak.notice;
    if (!notice) return;
    notice.dismissed = true;
    markNoticeSeen(notice.brokenOn);
    PH.store.commit();
  }

  /* ---------------------------------- focus --------------------------------- */
  function focusScore(date) {
    const key = date || U.todayKey();
    const day = (state().activity[key] || {});
    const site = Math.min(1, (day.siteSeconds || 0) / 7200);
    const timer = Math.min(1, (day.timerSeconds || 0) / 3600);
    const interactions = Math.min(1, (day.interactions || 0) / 15);
    const journal = Math.min(1, (day.journalSeconds || 0) / 900);
    // An excused item is never a zero: it carries half a point here as well, so
    // exempting a day lifts focus the same way it lifts consistency.
    const exempt = tasksFractionForDate(key).exempt || 0;
    return Math.round(Math.min(100, 30 * site + 30 * timer + 30 * interactions + 10 * journal + exempt * 0.5));
  }

  function focusLabel(score) {
    if (score <= 40) return 'Idle';
    if (score <= 60) return 'Warming up';
    if (score <= 75) return 'Steady';
    if (score <= 90) return 'Focused';
    return 'Locked in';
  }

  /* Focus is a per-day number. When the date flips it starts again from zero
     instead of presenting yesterday's total as a minus score. */
  function focusDelta() {
    const today = Math.max(0, focusScore());
    const yesterday = Math.max(0, focusScore(U.addDays(U.todayKey(), -1)));
    const freshDay = today === 0;
    return {
      value: today,
      previous: yesterday,
      delta: freshDay ? 0 : today - yesterday,
      reset: freshDay && yesterday > 0,
    };
  }

  /* ------------------------------- months/years ----------------------------- */
  function monthScore(year, month) {
    const now = new Date();
    const isCurrent = now.getFullYear() === year && now.getMonth() === month;
    const isFuture = year > now.getFullYear() || (year === now.getFullYear() && month > now.getMonth());
    if (isFuture) return { score: 0, elapsed: 0, total: 0 };
    const days = new Date(year, month + 1, 0).getDate();
    const elapsed = isCurrent ? now.getDate() : days;
    let sum = 0;
    for (let d = 1; d <= elapsed; d++) sum += dayStats(U.dateKey(new Date(year, month, d))).consistency;
    return { score: elapsed ? Math.round(sum / elapsed) : 0, elapsed: elapsed, total: days };
  }

  function yearScore(year) {
    const now = new Date();
    if (year > now.getFullYear()) return { score: 0, elapsed: 0, total: 12 };
    let sum = 0, elapsed = 0;
    for (let m = 0; m < 12; m++) {
      if (year === now.getFullYear() && m > now.getMonth()) break;
      const ms = monthScore(year, m);
      sum += ms.score * ms.elapsed;
      elapsed += ms.elapsed;
    }
    return { score: elapsed ? Math.round(sum / elapsed) : 0, elapsed: elapsed, total: 12 };
  }

  /* A decimal score between two bands (75.5) used to match nothing and fall
     through to “Bad”. The band is the highest one whose floor the score reached. */
  function bandFor(score) {
    const value = Number.isFinite(Number(score)) ? Math.max(0, Math.min(100, Number(score))) : 0;
    let found = BANDS[0];
    BANDS.forEach(function (band) { if (value >= band.min) found = band; });
    return found;
  }

  function bandColor(score) {
    return bandFor(score).color;
  }

  function messageFor(scope, score) {
    const band = bandFor(score).name;
    const set = MESSAGES[scope] || MESSAGES.daily;
    return set[band] || set.Bad;
  }

  function monthSummary(year, month) {
    const days = new Date(year, month + 1, 0).getDate();
    let active = 0, tasks = 0, journals = 0, longest = 0;
    for (let d = 1; d <= days; d++) {
      const key = U.dateKey(new Date(year, month, d));
      const stats = dayStats(key);
      if (stats.secured) active += 1;
      tasks += tasksDoneOn(key);
      if (stats.journaled) journals += 1;
      const streak = streakEndingAt(key).count;
      if (streak > longest) longest = streak;
    }
    const lastDay = U.dateKey(new Date(year, month, days));
    const completed = state().challenges.filter(function (c) {
      if (c.status !== 'completed') return false;
      const ended = U.dateKey(new Date(c.endedAt || c.end));
      return ended >= U.dateKey(new Date(year, month, 1)) && ended <= lastDay;
    });
    return {
      activeDays: active,
      tasks: PH.store.activeChallenges().length ? tasks : tasks,
      completedShort: completed.filter(function (c) { return c.term === 'short'; }).length,
      completedLong: completed.filter(function (c) { return c.term === 'long'; }).length,
      journals: journals,
      longestStreak: longest,
      streakActive: currentStreak() > 0,
    };
  }

  function yearSummary(year) {
    let activeMonths = 0, journals = 0, longest = 0, tasks = 0;
    const now = new Date();
    for (let m = 0; m < 12; m++) {
      if (year === now.getFullYear() && m > now.getMonth()) break;
      const ms = monthSummary(year, m);
      if (ms.activeDays > 0) activeMonths += 1;
      journals += ms.journals;
      tasks += ms.tasks;
      if (ms.longestStreak > longest) longest = ms.longestStreak;
    }
    const completed = state().challenges.filter(function (c) {
      if (c.status !== 'completed') return false;
      return new Date(c.endedAt || c.end).getFullYear() === year;
    });
    return {
      activeMonths: activeMonths,
      tasks: tasks,
      completedShort: completed.filter(function (c) { return c.term === 'short'; }).length,
      completedLong: completed.filter(function (c) { return c.term === 'long'; }).length,
      journals: journals,
      longestStreak: longest,
      streakActive: currentStreak() > 0,
    };
  }

  /* ----------------------------- analysis helpers --------------------------- */
  function habitCompletions(habitName) {
    let count = 0;
    state().challenges.forEach(function (challenge) {
      if (challenge.status === 'failed') return;
      Object.keys(challenge.checks || {}).forEach(function (key) {
        if (!challenge.checks[key]) return;
        const parts = key.split(':');
        const habit = planForWeek(challenge, parts[0]).find(function (h) { return h.id === parts[1]; });
        if (habit && habit.name.toLowerCase() === habitName.toLowerCase()) count += 1;
      });
    });
    /* A ticked routine is a completed habit too. */
    (state().routines || []).forEach(function (routine) {
      if (String(routine.name || '').toLowerCase() !== habitName.toLowerCase()) return;
      count += routineTickDates(routine).length;
    });
    return count;
  }

  /* A daily routine and a challenge habit are the same thing to the user, so
     both feed the same numbers. */
  function routineTickDates(routine) {
    const doneMap = state().routineDone || {};
    return Object.keys(doneMap).filter(function (date) {
      return (doneMap[date] || []).indexOf(routine.id) !== -1;
    });
  }

  /* The hours one tick of a habit is worth. A routine repeats a habit, so when
     the routine still carries the untouched one-hour default the habit's own
     hours win; otherwise the routine's saved hours stand. */
  function matchingHabitHours(name) {
    const wanted = String(name || '').toLowerCase();
    if (!wanted) return 0;
    let found = 0;
    state().challenges.forEach(function (challenge) {
      if (found) return;
      Object.keys(challenge.weekPlans || {}).forEach(function (week) {
        (challenge.weekPlans[week] || []).forEach(function (habit) {
          if (found) return;
          if (String(habit.name || '').toLowerCase() === wanted) found = Number(habit.hours) || 0;
        });
      });
    });
    return found;
  }

  function routineHours(routine) {
    const direct = Number(routine && routine.hours);
    const stored = Number.isFinite(direct) && direct > 0 ? direct : 0;
    const habit = matchingHabitHours(routine && routine.name);
    if (habit > 0 && (!stored || stored === 1)) return habit;
    return stored || habit || 1;
  }

  function routineSeconds(routine) {
    return routineTickDates(routine).length * routineHours(routine) * 3600;
  }

  function challengeIncludedHobbies() {
    const rows = [];
    const seen = new Set();
    (state().routines || []).forEach(function (r) {
      const key = r.name.toLowerCase();
      if (seen.has(key)) return;
      seen.add(key);
      rows.push({ name: r.name, section: r.section, finished: habitCompletions(r.name), count: 0 });
    });
    state().challenges.forEach(function (challenge) {
      Object.keys(challenge.weekPlans || {}).forEach(function (week) {
        (challenge.weekPlans[week] || []).forEach(function (habit) {
          const key = habit.name.toLowerCase();
          if (seen.has(key)) return;
          seen.add(key);
          rows.push({ name: habit.name, section: habit.section || challenge.section, finished: habitCompletions(habit.name), count: 0 });
        });
      });
    });
    return rows;
  }

  /* Hours come from what was actually ticked: each check is worth the habit's
     hours. Reading the week's own dates keeps an unsplit challenge (one key per
     real date) from counting the same tick in every week. */
  function habitTime(challenge, week, habit) {
    if (!challenge || !habit) return 0;
    const start = U.dateKey(new Date(challenge.start));
    const span = Math.max(1, U.daysBetween(start, U.dateKey(new Date(challenge.end))) + 1);
    const count = Math.min(7, Math.max(1, span - (Number(week) - 1) * 7));
    let done = 0;
    for (let i = 0; i < count; i++) {
      if (habitTicked(challenge, Number(week), habit.id, U.addDays(start, (Number(week) - 1) * 7 + i))) done += 1;
    }
    return done * (habit.hours || 1) * 3600;
  }

  /** Per-habit totals for one hobby, keyed by habit name. */
  function hobbyHabitTime(categoryId) {
    const map = {};
    state().challenges.forEach(function (challenge) {
      Object.keys(challenge.weekPlans || {}).forEach(function (week) {
        (challenge.weekPlans[week] || []).forEach(function (habit) {
          if (habit.categoryId !== categoryId) return;
          const key = habit.name.toLowerCase();
          map[key] = map[key] || { name: habit.name, seconds: 0, hours: habit.hours || 1 };
          map[key].seconds += habitTime(challenge, week, habit);
        });
      });
    });
    (state().routines || []).forEach(function (routine) {
      if (routine.categoryId !== categoryId) return;
      const key = String(routine.name || '').toLowerCase();
      map[key] = map[key] || { name: routine.name, seconds: 0, hours: routineHours(routine) };
      map[key].seconds += routineSeconds(routine);
    });
    return Object.keys(map).map(function (key) { return map[key]; }).sort(function (a, b) { return b.seconds - a.seconds; });
  }

  function categoryTime(categoryId) {
    let seconds = 0;
    state().challenges.forEach(function (challenge) {
      Object.keys(challenge.weekPlans || {}).forEach(function (week) {
        (challenge.weekPlans[week] || []).forEach(function (habit) {
          if (habit.categoryId !== categoryId) return;
          seconds += habitTime(challenge, week, habit);
        });
      });
      (challenge.skills || []).forEach(function (skill) {
        if (skill.categoryId !== categoryId) return;
        (skill.sessions || []).forEach(function (s) { seconds += s.seconds || 0; });
        (skill.adjustments || []).forEach(function (a) { seconds += a.seconds || 0; });
      });
    });
    (state().routines || []).forEach(function (routine) {
      if (routine.categoryId !== categoryId) return;
      seconds += routineSeconds(routine);
    });
    /* Bucket list and progress checklist hours belong to their hobby too, but
       they are not habits and never join a habit list. */
    if (PH.hours) seconds += PH.hours.categorySeconds(categoryId);
    return Math.max(0, seconds);
  }

  PH.scoring = {
    BANDS, MESSAGES,
    planForWeek, weekForDate, mondayOf, activeOn, includedChallenges, skillSecondsOn, challengeStats, exemptMap, exemptCountOn,
    splitWeeks, habitKey, habitTicked, habitExempt,
    tasksFractionForDate, sectionTasksFraction, tasksDoneOn, tasksScheduledOn, dayStats, cacheDay, secured,
    streakEndingAt, currentStreak, milestonesFor, streakDaysMap,
    refreshStreakNotice, startRestore, tickRestoreTask, dismissStreakNotice,
    focusScore, focusLabel, focusDelta,
    monthScore, yearScore, bandFor, bandColor, messageFor, monthSummary, yearSummary,
    habitCompletions, challengeIncludedHobbies, categoryTime, habitTime, hobbyHabitTime,
    routineHours, routineSeconds,
  };
})();
