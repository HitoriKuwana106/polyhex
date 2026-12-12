/* PolyHex — Analysis: the 2D cards and the 3D hologram view. */
(function () {
  'use strict';
  const PH = (window.PH = window.PH || {});
  const U = PH.util;
  PH.pages = PH.pages || {};

  let hologram = null;
  let consistencyRange = 'daily';

  function analysis() { return PH.state.analysis || (PH.state.analysis = {}); }
  function tab() { return analysis().tab || 'soul'; }
  function sectionLabel(section) {
    return section === 'all' ? 'overall' : PH.store.SECTION_LABELS[section].toLowerCase() + ' section';
  }
  function sectionTitle(section) {
    return section === 'all' ? 'All' : PH.store.SECTION_LABELS[section];
  }

  function categoriesFor(section) {
    return (PH.state.categories || []).filter(function (category) {
      return section === 'all' || category.section === section;
    });
  }

  function hobbiesFor(section) {
    return PH.store.allHobbies().filter(function (hobby) {
      return section === 'all' || hobby.section === section;
    });
  }

  function categoryScore(categoryId) {
    const hobbies = PH.store.allHobbies().filter(function (hobby) { return hobby.categoryId === categoryId; });
    if (!hobbies.length) return 0;
    const completions = hobbies.reduce(function (sum, hobby) { return sum + PH.scoring.habitCompletions(hobby.name); }, 0);
    return Math.min(100, Math.round((completions / (hobbies.length * 7)) * 100));
  }

  function categoryHobbies(categoryId) {
    return PH.store.allHobbies().filter(function (hobby) { return hobby.categoryId === categoryId; });
  }

  /* Everything that counts as a habit inside one hobby: challenge habits carry
     the hours, routines are the same habit with no challenge behind it. */
  function hobbyHabitList(categoryId) {
    const rows = PH.scoring.hobbyHabitTime(categoryId).map(function (row) {
      return { name: row.name, seconds: row.seconds, hours: row.hours, source: 'challenge' };
    });
    const seen = new Set(rows.map(function (row) { return row.name.toLowerCase(); }));
    (PH.state.routines || []).forEach(function (routine) {
      if (routine.categoryId !== categoryId) return;
      const key = String(routine.name).toLowerCase();
      if (seen.has(key)) return;
      seen.add(key);
      rows.push({ name: routine.name, seconds: PH.scoring.routineSeconds(routine), hours: null, source: 'routine' });
    });
    return rows;
  }

  function sectionPercent(section) {
    if (section === 'all') return PH.scoring.dayStats(U.todayKey()).consistency;
    return Math.round(PH.scoring.sectionTasksFraction(U.todayKey(), section).fraction * 100);
  }

  /* ------------------------------- card: habits ----------------------------- */
  /* Habit names and the hours behind them. The old charts were unreadable on a
     phone (their SVG labels scaled into giant overlapping text), so the card is
     now the plain list the section is actually read for. */
  function habitSeconds(name) {
    let seconds = 0;
    (PH.state.challenges || []).forEach(function (challenge) {
      Object.keys(challenge.weekPlans || {}).forEach(function (week) {
        (challenge.weekPlans[week] || []).forEach(function (habit) {
          if (habit.name.toLowerCase() !== String(name).toLowerCase()) return;
          seconds += PH.scoring.habitTime(challenge, week, habit);
        });
      });
    });
    return seconds;
  }

  /* Visit every habit stored in every challenge week, so analysis numbers and
     edits always agree with the trackers. */
  function eachPlanHabit(fn) {
    (PH.state.challenges || []).forEach(function (challenge) {
      Object.keys(challenge.weekPlans || {}).forEach(function (week) {
        (challenge.weekPlans[week] || []).forEach(function (habit) { fn(challenge, Number(week), habit); });
      });
    });
  }

  function habitRows(section) {
    const map = new Map();
    eachPlanHabit(function (challenge, week, habit) {
      const category = PH.store.categoryById(habit.categoryId);
      const rowSection = habit.section || (category && category.section) || challenge.section || 'mind';
      if (rowSection !== section) return;
      const key = String(habit.name).toLowerCase();
      const row = map.get(key) || { name: habit.name, seconds: 0, weeks: 0, category: category ? category.name : '' };
      row.seconds += PH.scoring.habitTime(challenge, week, habit);
      row.weeks += 1;
      map.set(key, row);
    });
    /* A daily routine is the same habit without a challenge behind it, so it
       belongs in this list too — that is where a habit is added, edited and
       removed. Routines carry no hours, so their hours column stays empty. */
    (PH.state.routines || []).forEach(function (routine) {
      const category = PH.store.categoryById(routine.categoryId);
      const rowSection = routine.section || (category && category.section) || 'mind';
      if (rowSection !== section) return;
      const key = String(routine.name).toLowerCase();
      if (map.has(key)) { map.get(key).seconds += PH.scoring.routineSeconds(routine); return; }
      map.set(key, { name: routine.name, seconds: PH.scoring.routineSeconds(routine), weeks: 0, category: category ? category.name : '' });
    });
    return Array.from(map.values()).sort(function (a, b) { return b.seconds - a.seconds; });
  }

  function habitsCard(section) {
    const rows = habitRows(section);
    return '<section class="an-card card" data-card="habits">' +
      '<div class="card-head"><span class="card-icon">' + PH.icon('analysis') + '</span><span class="card-title">Habits</span>' +
        (rows.length ? '<div class="card-actions"><span class="badge">' + rows.length + '</span></div>' : '') + '</div>' +
      (rows.length
        ? '<table class="hobby-table mt-2"><thead><tr><th>Habit</th><th>Hours</th><th></th></tr></thead><tbody>' +
            rows.map(function (row) {
              const name = U.escapeHTML(row.name);
              return '<tr><td><span class="hrow-title">' + name + '</span>' +
                  (row.category ? '<span class="cat">' + U.escapeHTML(row.category) + '</span>' : '') + '</td>' +
                '<td>' + U.hours(row.seconds) + '</td>' +
                '<td class="h-row-actions"><button class="link-btn" data-rename-habit="' + name + '" aria-label="Edit ' + name + '">Edit</button>' +
                  '<button class="link-btn danger" data-remove-habit="' + name + '" aria-label="Delete ' + name + '">Delete</button></td></tr>';
            }).join('') + '</tbody></table>'
        : PH.ui.empty('analysis', 'No habits to count', 'Habits come from routines and challenge weeks. Add one and its hours appear here.', '')) +
    '</section>';
  }

  async function renameHabit(name) {
    const next = await PH.ui.promptModal({ title: 'Edit habit', label: 'Habit name', value: name, confirmLabel: 'Save habit' });
    if (!next || next === name) return;
    eachPlanHabit(function (challenge, week, habit) {
      if (String(habit.name).toLowerCase() === name.toLowerCase()) habit.name = next;
    });
    PH.store.commit();
    PH.refresh();
    PH.ui.toast('“' + name + '” is now “' + next + '” everywhere', 'ok');
  }

  async function removeHabit(name) {
    if (!(await PH.ui.confirm({
      title: 'Delete “' + name + '”?',
      message: 'It is removed from every week and challenge, with its checks and hours. The analysis recalculates straight away. This cannot be undone.',
      confirmLabel: 'Delete habit', danger: true,
    }))) return;
    const ids = new Set();
    eachPlanHabit(function (challenge, week, habit) {
      if (String(habit.name).toLowerCase() === name.toLowerCase()) ids.add(habit.id);
    });
    (PH.state.challenges || []).forEach(function (challenge) {
      Object.keys(challenge.weekPlans || {}).forEach(function (week) {
        challenge.weekPlans[week] = (challenge.weekPlans[week] || []).filter(function (habit) {
          return String(habit.name).toLowerCase() !== name.toLowerCase();
        });
      });
      [challenge.checks || {}, challenge.exempted || {}].forEach(function (map) {
        Object.keys(map).forEach(function (key) {
          if (ids.has(key.split(':')[1])) delete map[key];
        });
      });
    });
    /* The same name can also exist as a daily routine; delete it everywhere. */
    PH.state.routines = (PH.state.routines || []).filter(function (routine) {
      return String(routine.name).toLowerCase() !== name.toLowerCase();
    });
    PH.store.commit();
    PH.refresh();
    PH.ui.toast('Habit deleted', 'ok');
  }

  /* Edit a habit from the 2D Analysis hobby block. Challenge habits carry an
     hours-per-time value, so the modal offers it; routines only have a name. */
  function editHabit(name) {
    const lower = String(name).toLowerCase();
    const planHabits = [];
    eachPlanHabit(function (challenge, week, habit) {
      if (String(habit.name).toLowerCase() === lower) planHabits.push(habit);
    });
    const routines = (PH.state.routines || []).filter(function (routine) {
      return String(routine.name).toLowerCase() === lower;
    });
    const hasHours = planHabits.length > 0 || routines.length > 0;
    const hours = hasHours ? Number((planHabits[0] && planHabits[0].hours) || (routines[0] && PH.scoring.routineHours(routines[0])) || 1) : null;
    PH.ui.openModal({
      title: 'Edit habit',
      body:
        '<div class="field"><label for="eh-name">Habit</label>' +
          '<input class="input" id="eh-name" value="' + U.escapeHTML(name) + '" autofocus maxlength="60"></div>' +
        (hasHours
          ? '<div class="field mt-3"><label for="eh-hours">Hours per time</label>' +
            '<input class="input" id="eh-hours" type="number" min="0.1" step="0.1" value="' + hours + '"></div>'
          : ''),
      actions: [
        { label: 'Cancel', kind: 'ghost' },
        { label: 'Save habit', kind: 'primary', onClick: function (el) {
          const next = el.querySelector('#eh-name').value.trim();
          if (!next) { PH.ui.toast('Name the habit.', 'err'); return false; }
          let nextHours = hours;
          if (hasHours) {
            nextHours = Number(el.querySelector('#eh-hours').value);
            if (!(nextHours > 0)) { PH.ui.toast('Hours must be more than zero.', 'err'); return false; }
          }
          planHabits.forEach(function (habit) { habit.name = next; if (hasHours) habit.hours = nextHours; });
          routines.forEach(function (routine) { routine.name = next; if (hasHours) routine.hours = nextHours; });
          PH.store.commit();
          PH.refresh();
          PH.ui.toast('Habit updated', 'ok');
        } },
      ],
    });
  }

  /* Add a habit to a hobby. Habits only carry hours inside a challenge week, so
     an active challenge in this section is the first choice; with none running
     the habit becomes a daily routine, which is where routines already live. */
  function addHabitToHobby(categoryId) {
    const category = PH.store.categoryById(categoryId);
    if (!category) return;
    const target = PH.store.activeChallenges().filter(function (challenge) {
      return (challenge.section || '') === category.section;
    })[0] || null;
    const week = target ? PH.scoring.weekForDate(target, U.todayKey()) : null;
    PH.ui.openModal({
      title: 'Add a habit to ' + category.name,
      subtitle: target
        ? 'Goes into “' + target.title + '”, week ' + week + '.'
        : 'No challenge is running in this section, so it is saved as a daily routine — it still counts in Analysis.',
      body:
        '<div class="field"><label for="ah-name">Habit</label>' +
          '<input class="input" id="ah-name" placeholder="Read 10 pages" autofocus maxlength="60"></div>' +
        '<div class="field mt-3"><label for="ah-hours">Hours per time</label>' +
          '<input class="input" id="ah-hours" type="number" min="0.1" step="0.1" value="1"></div>',
      actions: [
        { label: 'Cancel', kind: 'ghost' },
        { label: 'Add habit', kind: 'primary', onClick: function (el) {
          const habit = el.querySelector('#ah-name').value.trim();
          if (!habit) { PH.ui.toast('Name the habit.', 'err'); return false; }
          const hours = Number(el.querySelector('#ah-hours').value);
          if (!(hours > 0)) { PH.ui.toast('Hours must be more than zero.', 'err'); return false; }
          if (target) {
            target.weekPlans = target.weekPlans || {};
            target.weekPlans[week] = target.weekPlans[week] || [];
            target.weekPlans[week].push({
              id: U.uid('habit'), name: habit, hours: hours,
              categoryId: category.id, section: category.section,
            });
          } else {
            PH.state.routines = PH.state.routines || [];
            PH.state.routines.push({
              id: U.uid('routine'), name: habit, section: category.section,
              categoryId: category.id, days: [0, 1, 2, 3, 4, 5, 6],
              hours: hours, createdAt: new Date().toISOString(),
            });
          }
          PH.store.commit();
          PH.refresh();
          PH.ui.toast(target ? 'Habit added to ' + target.title : 'Habit saved as a daily routine', 'ok');
        } },
      ],
    });
  }

  /* ---------------------------- card: consistency --------------------------- */
  function sectionDailyConsistency(date, section) {
    if (section === 'all') return PH.scoring.dayStats(date).consistency;
    return Math.round(PH.scoring.sectionTasksFraction(date, section).fraction * 100);
  }

  function consistencyPoints(section) {
    const points = [];
    const now = new Date();
    if (consistencyRange === 'yearly') {
      /* Only years that actually carry a score. A vault created today used to
         draw 2022–2025 as four flat zeros; the current year is always kept so
         the row grows by itself when the calendar turns over. */
      const currentYear = now.getFullYear();
      for (let i = 4; i >= 0; i--) {
        const year = currentYear - i;
        let total = 0, days = 0;
        for (let m = 0; m < 12; m++) {
          if (year === currentYear && m > now.getMonth()) break;
          const daysInMonth = new Date(year, m + 1, 0).getDate();
          const elapsed = year === currentYear && m === now.getMonth() ? now.getDate() : daysInMonth;
          for (let d = 1; d <= elapsed; d++) {
            total += sectionDailyConsistency(U.dateKey(new Date(year, m, d)), section);
            days += 1;
          }
        }
        if (!total && year !== currentYear) continue;
        points.push({ label: String(year), value: days ? Math.round(total / days) : 0 });
      }
    } else if (consistencyRange === 'monthly') {
      for (let i = 7; i >= 0; i--) {
        const date = new Date(now.getFullYear(), now.getMonth() - i, 1);
        const daysInMonth = new Date(date.getFullYear(), date.getMonth() + 1, 0).getDate();
        const elapsed = i === 0 ? now.getDate() : daysInMonth;
        let total = 0;
        for (let d = 1; d <= elapsed; d++) total += sectionDailyConsistency(U.dateKey(new Date(date.getFullYear(), date.getMonth(), d)), section);
        points.push({ label: U.MONTHS_SHORT[date.getMonth()], value: elapsed ? Math.round(total / elapsed) : 0 });
      }
    } else {
      for (let i = 13; i >= 0; i--) {
        const key = U.addDays(U.todayKey(), -i);
        points.push({ label: U.weekdayShort(key).slice(0, 2), value: sectionDailyConsistency(key, section) });
      }
    }
    return points;
  }

  function consistencyCard(section) {
    const points = consistencyPoints(section);
    return '<section class="an-card card" data-card="consistency">' +
      '<div class="card-head"><span class="card-icon">' + PH.icon('target') + '</span><span class="card-title">Consistency</span>' +
        '<div class="card-actions"><div class="seg" role="group" aria-label="Consistency range">' +
          ['daily', 'monthly', 'yearly'].map(function (range) {
            return '<button data-range="' + range + '" class="' + (consistencyRange === range ? 'on' : '') + '">' + range.charAt(0).toUpperCase() + range.slice(1) + '</button>';
          }).join('') +
        '</div></div></div>' +
      PH.charts.line({ data: points, height: 168, max: 100, suffix: '%', label: 'Consistency' }) +
      '<p class="tiny muted mt-2">Same score everywhere: tasks 70 · journal or notes 20 · streak 10.</p>' +
    '</section>';
  }

  /* --------------------------- descriptions and goals ----------------------- */
  function descriptionCard(section) {
    if (section === 'all') {
      const score = PH.scoring.dayStats(U.todayKey()).consistency;
      const band = PH.scoring.bandFor(score);
      return '<section class="an-card card" data-card="description">' +
        '<div class="card-head"><span class="card-icon">' + PH.icon('target') + '</span><span class="card-title">Current consistency</span></div>' +
        '<div class="flex mt-3" style="gap:16px">' + PH.charts.ring({ value: score, size: 118, thickness: 10, color: band.color, caption: band.name, label: 'Current consistency' }) +
          '<div><div class="big-number">' + score + '%</div><p class="tiny muted mt-1">' + PH.scoring.messageFor('daily', score) + '</p></div>' +
        '</div></section>';
    }
    const text = (PH.state.descriptions || {})[section] || '';
    return '<section class="an-card card" data-card="description">' +
      '<div class="card-head"><span class="card-icon">' + PH.icon('note') + '</span><span class="card-title">Description</span>' +
        '<div class="card-actions"><button class="card-arrow" data-edit-description="' + section + '" aria-label="Edit description">' + PH.icon('pencil', 'ico-sm') + '</button></div></div>' +
      '<p class="an-desc mt-2 ' + (text ? '' : 'empty-desc') + '">' + (text ? U.escapeHTML(text) : 'Describe what this section means to you.') + '</p>' +
    '</section>';
  }

  function goalsFor(section) {
    if (section === 'all') {
      return ['mind', 'body', 'soul'].reduce(function (all, key) {
        return all.concat((PH.state.goals[key] || []).map(function (goal) { return Object.assign({ section: key }, goal); }));
      }, []);
    }
    return (PH.state.goals[section] || []).map(function (goal) { return Object.assign({ section: section }, goal); });
  }

  function goalsCard(section) {
    const goals = goalsFor(section);
    const open = goals.filter(function (goal) { return !goal.doneAt; });
    const done = goals.filter(function (goal) { return goal.doneAt; });
    return '<section class="an-card card" data-card="goals">' +
      '<div class="card-head"><span class="card-icon">' + PH.icon('flag') + '</span><span class="card-title">Goals and Projects</span>' +
        '<div class="card-actions">' +
          (section !== 'all' ? '<button class="card-arrow" data-add-goal="' + section + '" aria-label="Add goal">' + PH.icon('plus', 'ico-sm') + '</button>' : '') +
          '<button class="card-arrow" data-goal-history="' + section + '" aria-label="Finished goals">' + PH.icon('history', 'ico-sm') + '</button>' +
        '</div></div>' +
      (open.length
        ? '<div class="goal-list mt-2">' + open.map(function (goal) {
            return '<div class="goal-row"><button class="check" style="border:0;background:none;padding:0;width:auto" data-toggle-goal="' + goal.section + ':' + goal.id + '">' +
              '<input type="checkbox" tabindex="-1"><span class="box">' + PH.icon('check') + '</span></button>' +
              '<span class="gtext">' + U.escapeHTML(goal.text) + '</span>' +
              '<button class="gdel" data-delete-goal="' + goal.section + ':' + goal.id + '" aria-label="Delete goal">' + PH.icon('close', 'ico-sm') + '</button></div>';
          }).join('') + '</div>'
        : '<p class="tiny muted mt-3">No open goals. Add one and stop drifting.</p>') +
      (done.length ? '<button class="link-btn accent mt-3" data-goal-history="' + section + '">Finished · ' + done.length + '</button>' : '') +
    '</section>';
  }

  function challengeCard(section) {
    const active = PH.store.activeChallenges();
    const hobbies = hobbiesFor(section);
    return '<section class="an-card card" data-card="challenge">' +
      '<div class="card-head"><span class="card-icon">' + PH.icon('target') + '</span><span class="card-title">Current challenge</span>' +
        '<div class="card-actions"><button class="card-arrow" data-open-challenges aria-label="Open challenges">' + PH.icon('chevron-right', 'ico-sm') + '</button></div></div>' +
      '<div class="challenge-count mt-2"><span class="dot ' + (active.length ? 'green' : '') + '"></span><span><b>' + active.length + '</b> ongoing ' + (active.length === 1 ? 'challenge' : 'challenges') + '</span>' +
      (active.length === 1 ? '<span class="tiny muted">' + U.escapeHTML(active[0].title) + '</span>' : '') + '</div>' +
      (hobbies.length
        ? '<table class="hobby-table mt-3"><thead><tr><th>Habits included</th><th>Consistency</th></tr></thead><tbody>' +
            hobbies.slice(0, 6).map(function (hobby) {
              let score = 0;
              active.forEach(function (challenge) {
                const habits = Object.keys(challenge.weekPlans || {}).reduce(function (all, week) {
                  return all.concat((challenge.weekPlans[week] || []).filter(function (h) { return h.name.toLowerCase() === hobby.name.toLowerCase(); }));
                }, []);
                if (habits.length) {
                  /* An excused habit is worth half a point, not a zero. */
                  const stats = PH.scoring.challengeStats(challenge, U.todayKey());
                  const scheduled = stats.scheduled || 0;
                  const raw = scheduled ? ((stats.done || 0) + (stats.exemptCount || 0) * 0.5) / scheduled * 100 : 0;
                  score = Math.max(score, Math.round(raw * 10) / 10);
                }
              });
              return '<tr><td>' + U.escapeHTML(hobby.name) + '</td><td>' + score + '%</td></tr>';
            }).join('') + '</tbody></table>'
        : '<p class="tiny muted mt-2">No hobbies in this section yet.</p>') +
    '</section>';
  }

  function hobbyNamesCard(section) {
    const hobbies = hobbiesFor(section);
    const totalFinished = hobbies.reduce(function (sum, hobby) { return sum + PH.scoring.habitCompletions(hobby.name); }, 0);
    return '<section class="an-card card" data-card="hobbies">' +
      '<div class="card-head"><span class="card-icon">' + PH.icon('list') + '</span><span class="card-title">Habits</span>' +
        '<div class="card-actions"><span class="badge">' + totalFinished + ' times</span></div></div>' +
      (hobbies.length
        ? '<table class="hobby-table mt-2"><thead><tr><th>#</th><th>Habit</th><th>Completed</th></tr></thead><tbody>' +
            hobbies.slice(0, 10).map(function (hobby, index) {
              return '<tr><td>' + (index + 1) + '</td><td>' + U.escapeHTML(hobby.name) + '</td><td>' + PH.scoring.habitCompletions(hobby.name) + '</td></tr>';
            }).join('') + '</tbody></table>'
        : '<p class="tiny muted mt-3">Habits appear here once you create them in a routine or a challenge.</p>') +
    '</section>';
  }

  function categoriesCard(section) {
    const categories = categoriesFor(section);
    const totalTime = categories.reduce(function (sum, category) { return sum + PH.scoring.categoryTime(category.id); }, 0);
    return '<section class="an-card card" data-card="categories">' +
      '<div class="card-head"><span class="card-icon">' + PH.icon('folder') + '</span><span class="card-title">' + sectionTitle(section) + ' hobbies</span>' +
        '<div class="card-actions">' +
          '<button class="card-arrow" data-add-category="' + (section === 'all' ? 'mind' : section) + '" aria-label="Add hobby">' + PH.icon('plus', 'ico-sm') + '</button>' +
        '</div></div>' +
      '<div class="cat-stats">' +
        '<div class="cat-stat"><span>Total hobbies</span><b>' + categories.length + '</b></div>' +
        '<button type="button" class="cat-stat pressable" data-hours-log="' + section + '" aria-label="Open the activity log for ' + sectionLabel(section) + '">' +
          '<span>Total time spent</span><b>' + U.hours(totalTime) + '<span class="hl-chev">' + PH.icon('chevron-right', 'ico-sm') + '</span></b></button>' +
      '</div>' +
      (categories.length
        ? '<div class="cat-blocks">' + categories.map(function (category) {
            const habits = hobbyHabitList(category.id);
            return '<div class="cat-block">' +
              '<div class="cat-block-head"><span class="swatch" style="background:' + (PH.store.SECTION_HEX[category.section] || category.color) + '"></span>' + U.escapeHTML(category.name) +
                '<b>' + U.hours(PH.scoring.categoryTime(category.id)) + '</b>' +
                '<button class="link-btn" data-edit-category="' + category.id + '" aria-label="Edit hobby">' + PH.icon('pencil', 'ico-sm') + '</button></div>' +
              (habits.length
                ? habits.map(function (habit) {
                    const label = U.escapeHTML(habit.name);
                    return '<div class="cat-hobby"><span>' + label + '</span>' +
                      '<b>' + U.hours(habit.seconds) + '</b>' +
                      '<button class="link-btn" data-edit-habit="' + label + '" aria-label="Edit ' + label + '">Edit</button>' +
                      '<button class="link-btn danger" data-delete-habit="' + label + '" aria-label="Delete ' + label + '">Delete</button></div>';
                  }).join('')
                : '<div class="cat-hobby"><span>No habits in this hobby yet</span><b>0 hrs</b></div>') +
              '<button class="link-btn accent cat-habit-add" data-add-habit="' + category.id + '">' + PH.icon('plus', 'ico-sm') + '<span>Add habit</span></button>' +
            '</div>';
          }).join('') + '</div>'
        : '<p class="tiny muted mt-2">Create a hobby to group habits inside this section.</p>') +
    '</section>';
  }

  /* --------------------------------- editing -------------------------------- */
  function editDescription(section) {
    const current = (PH.state.descriptions || {})[section] || '';
    PH.ui.openModal({
      title: 'Description · ' + sectionTitle(section),
      body: '<div class="field"><label for="desc-text">What does this section mean to you?</label>' +
        '<textarea class="textarea" id="desc-text" placeholder="Body is where the day is won." autofocus>' + U.escapeHTML(current) + '</textarea></div>',
      actions: [
        { label: 'Cancel', kind: 'ghost' },
        { label: 'Save description', kind: 'primary', onClick: function (el) {
          PH.state.descriptions[section] = el.querySelector('#desc-text').value.trim();
          PH.store.commit();
          PH.refresh();
        } },
      ],
    });
  }

  function addGoal(section) {
    PH.ui.promptModal({ title: 'New goal or project', label: 'Goal', placeholder: 'Finish the portfolio', confirmLabel: 'Add goal' }).then(function (text) {
      if (!text) return;
      PH.state.goals[section] = PH.state.goals[section] || [];
      PH.state.goals[section].push({ id: U.uid('goal'), text: text, doneAt: null, createdAt: new Date().toISOString() });
      PH.store.addInteraction(1);
      PH.store.commit();
      PH.refresh();
    });
  }

  function goalHistory(section) {
    const goals = goalsFor(section).filter(function (goal) { return goal.doneAt; });
    PH.ui.openModal({
      title: 'Finished goals and projects',
      subtitle: goals.length + ' completed.',
      body: goals.length
        ? '<div class="goal-list">' + goals.map(function (goal) {
            return '<div class="goal-row done"><span class="gtext">' + U.escapeHTML(goal.text) + '</span><span class="tiny muted">' + U.fmtDate(U.dateKey(new Date(goal.doneAt)), 'month-day-year') + '</span></div>';
          }).join('') + '</div>'
        : '<p class="modal-note">Nothing finished yet. That is the point of the list.</p>',
      actions: [{ label: 'Close', kind: 'ghost' }],
    });
  }

  function editCategory(categoryId) {
    const category = PH.store.categoryById(categoryId);
    if (!category) return;
    PH.ui.openModal({
      title: 'Edit category',
      body:
        '<div class="field"><label for="cat-edit-name">Name</label><input class="input" id="cat-edit-name" value="' + U.escapeHTML(category.name) + '" autofocus></div>' +
        '<div class="form-grid"><div class="field"><label for="cat-edit-section">Section</label><div class="select-wrap"><select class="select" id="cat-edit-section">' +
          PH.store.SECTIONS.map(function (s) { return '<option value="' + s + '"' + (category.section === s ? ' selected' : '') + '>' + PH.store.SECTION_LABELS[s] + '</option>'; }).join('') +
        '</select></div></div>' +
        '<div class="field"><label for="cat-edit-color">Colour</label><input type="color" id="cat-edit-color" value="' + category.color + '"></div></div>',
      dangerZone: '<button type="button" class="btn sm danger" id="cat-edit-delete">Delete category</button>',
      actions: [
        { label: 'Cancel', kind: 'ghost' },
        { label: 'Save category', kind: 'primary', onClick: function (el) {
          const name = el.querySelector('#cat-edit-name').value.trim();
          if (!name) { PH.ui.toast('Name the category.', 'err'); return false; }
          category.name = name;
          category.section = el.querySelector('#cat-edit-section').value;
          category.color = el.querySelector('#cat-edit-color').value;
          PH.store.commit();
          PH.refresh();
        } },
      ],
      onMount: function (el) {
        el.querySelector('#cat-edit-delete').onclick = async function () {
          if (!(await PH.ui.confirm({ title: 'Delete this category?', message: 'Habits keep their history; they lose the category.', confirmLabel: 'Delete', danger: true }))) return;
          PH.state.categories = PH.state.categories.filter(function (c) { return c.id !== categoryId; });
          PH.store.commit();
          PH.ui.closeAllModals();
          PH.refresh();
        };
      },
    });
  }

  /* ------------------------- carrying Analysis across ---------------------- */
  /* The bundle is the Analysis page in a file: every hobby, the section it sits
     in, its habits, the hours each one logged and the challenge weeks behind
     them. Saving it also writes Data/analysis.json, so the local folder keeps a
     current copy, and importing it rebuilds the same cards on the other shell. */
  async function exportAnalysis() {
    if (!PH.data) return;
    try {
      await PH.data.flush();
      const saved = await PH.data.saveFile('analysis');
      PH.ui.toast(saved.saved
        ? 'Saved “' + saved.name + '” in your PolyHex folder, next to Data/analysis.json.'
        : 'Downloaded “' + saved.name + '”. Import it on the other device.', 'ok');
    } catch (error) { PH.ui.toast('Export failed: ' + ((error && error.message) || error), 'err'); }
  }

  async function importAnalysisFile() {
    if (!PH.data) return;
    const files = await PH.ui.pickFiles('.json,application/json');
    if (!files.length) return;
    try {
      const added = await PH.data.importFile('analysis', files[0]);
      /* The file carries the challenges its hours came from; reconcile them
         before the cards read the trackers. */
      if (PH.pages.challenges && PH.pages.challenges.reconcile) PH.pages.challenges.reconcile();
      PH.ui.toast(added
        ? 'Imported ' + added + (added === 1 ? ' item' : ' items') + ' into Analysis. Nothing already here was replaced.'
        : 'Everything in that file is already here.', 'ok');
      PH.refresh();
    } catch (error) { PH.ui.toast('Import failed: ' + ((error && error.message) || error), 'err'); }
  }

  /* ---------------------------------- 3D ----------------------------------- */
  function zoneChartType(section) {
    const charts = analysis().zoneCharts || { mind: 'spider', body: 'bar', soul: 'ring' };
    return charts[section] || 'spider';
  }

  /* The charts answer “how much time does each hobby get”, not “how often was
     it ticked”. Scoring by completions drew 3 hours at the gym and 30 minutes
     of boxing at the same size; the value is the hours themselves now. */
  function categoryChartData(section) {
    return categoriesFor(section).map(function (category) {
      const hours = Math.round(((PH.scoring.categoryTime(category.id) || 0) / 3600) * 10) / 10;
      return { label: category.name, value: hours, color: category.color };
    });
  }

  function chartForSection(section, type, size) {
    const data = categoryChartData(section);
    if (!data.length) return '<p class="tiny muted" style="padding:14px 0">No categories yet.</p>';
    const maxHours = Math.max(0, Math.max.apply(null, data.map(function (d) { return d.value; }).concat([0])));
    const totalHours = data.reduce(function (sum, d) { return sum + d.value; }, 0);
    if (type === 'bar') return PH.charts.bar({ data: data, height: 92, max: Math.max(1, maxHours), barWidth: 15, suffix: 'h', label: section + ' hours' });
    if (type === 'pie') return '<div style="display:grid;place-items:center">' + PH.charts.donut({ data: data, size: 88, thickness: 13, center: Math.round(totalHours) + 'h', centerSub: 'total', label: 'Hours by hobby' }) + '</div>';
    if (type === 'ring') return '<div style="display:grid;place-items:center">' + PH.charts.donut({ data: data, size: 82, thickness: 12, center: Math.round(totalHours) + 'h', centerSub: 'total', label: 'Hours by hobby' }) + '</div>';
    return PH.charts.spider({ axes: data, size: 96, max: Math.max(1, maxHours), label: section + ' hours' });
  }

  function openZone(section, sceneContainer) {
    const existing = sceneContainer.querySelector('.zone-panel');
    if (existing) existing.remove();
    const categories = categoriesFor(section);
    const score = sectionPercent(section);
    const panel = document.createElement('aside');
    panel.className = 'zone-panel';
    panel.setAttribute('role', 'region');
    panel.setAttribute('aria-label', PH.store.SECTION_LABELS[section] + ' section analysis');
    panel.innerHTML =
      '<button class="zp-tab" data-expand aria-label="Expand the ' + PH.store.SECTION_LABELS[section] + ' panel">' +
        '<span class="dot" style="background:' + PH.store.SECTION_HEX[section] + '"></span>' + PH.store.SECTION_LABELS[section] +
      '</button>' +
      '<div class="zp-body">' +
        '<div class="zm-head"><span class="dot" style="background:' + PH.store.SECTION_HEX[section] + '"></span>' +
          '<h3>' + PH.store.SECTION_LABELS[section] + '</h3>' +
          '<span class="tiny muted">' + categories.length + (categories.length === 1 ? ' hobby' : ' hobbies') + '</span>' +
          '<button class="zp-collapse" data-collapse aria-label="Collapse panel">' + PH.icon('chevron-right', 'ico-sm') + '</button>' +
        '</div>' +
        '<p class="tiny muted zp-score">' + score + '% today · ' + score + ' of 100</p>' +
        '<div class="zp-scroll">' +
          (categories.length
            ? categories.map(function (category) {
                return '<div class="zp-hobby">' +
                  '<div class="zp-hobby-head"><span class="dot" style="background:' + PH.store.SECTION_HEX[category.section] + '"></span>' +
                    '<span class="name">' + U.escapeHTML(category.name) + '</span>' +
                    '<b>' + U.hours(PH.scoring.categoryTime(category.id)) + '</b></div>' +
                  '<div class="zp-habits">' + (PH.scoring.hobbyHabitTime(category.id).map(function (habit) {
                    return '<span>' + U.escapeHTML(habit.name) + ' · ' + U.hours(habit.seconds) + '</span>';
                  }).join('') || '<span>No habits yet</span>') + '</div>' +
                '</div>';
              }).join('')
            : '<p class="tiny muted mt-3">No hobbies in this section yet. Add one in the 2D view and its hours appear here.</p>') +
        '</div>' +
        '<div class="zp-foot">' +
          '<button class="btn outline sm" data-zone-log>Activity log</button>' +
          '<button class="btn ghost sm" data-zone-2d>Open in 2D</button>' +
          '<button class="btn ghost sm" data-back-body>Back to body</button>' +
        '</div>' +
      '</div>';
    sceneContainer.appendChild(panel);
    const collapse = function () { panel.classList.add('collapsed'); };
    const expand = function () { panel.classList.remove('collapsed'); };
    panel.querySelector('[data-collapse]').onclick = collapse;
    panel.querySelector('[data-expand]').onclick = expand;
    panel.querySelector('[data-zone-log]').onclick = function () {
      if (PH.hours) PH.hours.openLog(section);
    };
    panel.querySelector('[data-back-body]').onclick = function () {
      collapse();
      if (hologram && hologram.reset) hologram.reset();
    };
    panel.querySelector('[data-zone-2d]').onclick = function () {
      analysis().view = '2d';
      analysis().tab = section;
      PH.store.commit();
      PH.refresh();
    };
    const onKey = function (event) {
      if (event.key !== 'Escape') return;
      if (!document.body.contains(panel)) { document.removeEventListener('keydown', onKey); return; }
      if (panel.classList.contains('collapsed')) { panel.remove(); document.removeEventListener('keydown', onKey); }
      else collapse();
    };
    document.addEventListener('keydown', onKey);
  }

  function render3d(el, headHtml) {
    el.innerHTML = headHtml + '<div class="scene-shell" id="scene-shell">' +
      '<div class="scene-glow"></div>' +
      '<div class="scene-hint">Drag to rotate · scroll or pinch to zoom</div>' +
      '<!-- canvas injected -->' +
      '<button class="exit3d" data-exit-3d>Exit 3D ' + PH.icon('chevron-right') + '</button>' +
    '</div>';
    const scene = el.querySelector('#scene-shell');
    const canvasHost = document.createElement('div');
    canvasHost.style.cssText = 'position:absolute;inset:0';
    scene.insertBefore(canvasHost, scene.querySelector('.scene-hint'));
    hologram = PH.hologram.create(canvasHost, {
      body: PH.store.gender ? PH.store.gender() : 'male',
      onZone: function (section) { openZone(section, scene); },
    });
    const cards = {};
    ['mind', 'body', 'soul'].forEach(function (section) {
      cards[section] = '<div style="display:grid;place-items:center">' + chartForSection(section, zoneChartType(section), 120) + '</div>';
    });
    hologram.updateCards(cards);
    scene.querySelector('[data-exit-3d]').onclick = function () {
      analysis().view = '2d';
      analysis().tab = 'all';
      PH.store.commit();
      PH.refresh();
    };
    const sceneHeight = window.innerWidth < 760 ? 'calc(100vh - 200px)' : 'calc(100vh - 190px)';
    scene.style.height = sceneHeight;
    scene.style.minHeight = '480px';
  }

  /* -------------------------------- 2D render ------------------------------ */
  /* One broken card must never blank the page. Each card is built on its own and
     a failure becomes a small note in its place. */
  function safeCard(name, build) {
    try {
      return build() || '';
    } catch (error) {
      console.error('[polyhex] card failed: ' + name, error);
      return '<section class="an-card card" data-card="' + name + '">' +
        '<div class="card-head"><span class="card-icon">' + PH.icon('warning') + '</span><span class="card-title">' + name + '</span></div>' +
        '<p class="tiny muted mt-2">This card could not be drawn. The rest of Analysis still works.</p></section>';
    }
  }

  function cardColumns(section) {
    return [
      [safeCard('description', function () { return descriptionCard(section); }),
        safeCard('challenge', function () { return challengeCard(section); }),
        safeCard('habits', function () { return hobbyNamesCard(section); })],
      [safeCard('habit hours', function () { return habitsCard(section); }),
        safeCard('goals', function () { return goalsCard(section); })],
      [safeCard('consistency', function () { return consistencyCard(section); }),
        safeCard('hobbies', function () { return categoriesCard(section); })],
    ];
  }

  function render2d(el, headHtml) {
    const section = tab();
    const cols = cardColumns(section);
    el.innerHTML = headHtml +
      '<div class="an-grid">' + cols.map(function (col) {
        return '<div class="an-col">' + col.join('') + '</div>';
      }).join('') + '</div>';
  }

  function bindCommon(el) {
    el.querySelectorAll('[data-tab]').forEach(function (btn) {
      btn.onclick = function () { analysis().tab = btn.dataset.tab; PH.store.commit(); PH.refresh(); };
    });
    const enter = el.querySelector('[data-enter-3d]');
    if (enter) enter.onclick = function () { analysis().view = '3d'; PH.store.commit(); PH.refresh(); };
    const exportBtn = el.querySelector('[data-analysis-export]');
    if (exportBtn) exportBtn.onclick = exportAnalysis;
    const importBtn = el.querySelector('[data-analysis-import]');
    if (importBtn) importBtn.onclick = importAnalysisFile;
    el.querySelectorAll('[data-open-challenges]').forEach(function (btn) {
      btn.onclick = function () { PH.go('challenges'); };
    });
    el.querySelectorAll('[data-edit-description]').forEach(function (btn) {
      btn.onclick = function () { editDescription(btn.dataset.editDescription); };
    });
    el.querySelectorAll('[data-add-goal]').forEach(function (btn) {
      btn.onclick = function () { addGoal(btn.dataset.addGoal); };
    });
    el.querySelectorAll('[data-goal-history]').forEach(function (btn) {
      btn.onclick = function () { goalHistory(btn.dataset.goalHistory); };
    });
    el.querySelectorAll('[data-toggle-goal]').forEach(function (btn) {
      btn.onclick = function () {
        const parts = btn.dataset.toggleGoal.split(':');
        const goal = ((PH.state.goals[parts[0]]) || []).find(function (g) { return g.id === parts[1]; });
        if (!goal) return;
        goal.doneAt = goal.doneAt ? null : new Date().toISOString();
        PH.store.addInteraction(1);
        PH.store.commit();
        PH.refresh();
      };
    });
    el.querySelectorAll('[data-delete-goal]').forEach(function (btn) {
      btn.onclick = async function () {
        const parts = btn.dataset.deleteGoal.split(':');
        if (!(await PH.ui.confirm({ title: 'Delete goal?', confirmLabel: 'Delete', danger: true }))) return;
        PH.state.goals[parts[0]] = (PH.state.goals[parts[0]] || []).filter(function (g) { return g.id !== parts[1]; });
        PH.store.commit();
        PH.refresh();
      };
    });
    el.querySelectorAll('[data-range]').forEach(function (btn) {
      btn.onclick = function () { consistencyRange = btn.dataset.range; render2dOnly(el); };
    });
    el.querySelectorAll('[data-add-category]').forEach(function (btn) {
      btn.onclick = function () { openCategory(btn.dataset.addCategory); };
    });
    el.querySelectorAll('[data-edit-category]').forEach(function (btn) {
      btn.onclick = function () { editCategory(btn.dataset.editCategory); };
    });
    el.querySelectorAll('[data-rename-habit]').forEach(function (btn) {
      btn.onclick = function () { renameHabit(btn.dataset.renameHabit); };
    });
    el.querySelectorAll('[data-remove-habit]').forEach(function (btn) {
      btn.onclick = function () { removeHabit(btn.dataset.removeHabit); };
    });
    el.querySelectorAll('[data-edit-habit]').forEach(function (btn) {
      btn.onclick = function () { editHabit(btn.dataset.editHabit); };
    });
    el.querySelectorAll('[data-delete-habit]').forEach(function (btn) {
      btn.onclick = function () { removeHabit(btn.dataset.deleteHabit); };
    });
    el.querySelectorAll('[data-add-habit]').forEach(function (btn) {
      btn.onclick = function () { addHabitToHobby(btn.dataset.addHabit); };
    });
    el.querySelectorAll('[data-hours-log]').forEach(function (btn) {
      btn.onclick = function () { if (PH.hours) PH.hours.openLog(btn.dataset.hoursLog); };
    });
  }

  function render2dOnly(el) {
    const section = tab();
    const grid = el.querySelector('.an-grid');
    if (!grid) return;
    const cols = cardColumns(section);
    grid.innerHTML = cols.map(function (col) { return '<div class="an-col">' + col.join('') + '</div>'; }).join('');
    bindCommon(el);
  }

  function openCategory(section) {
    PH.ui.openModal({
      title: 'New category',
      body:
        '<div class="field"><label for="an-cat-name">Name</label><input class="input" id="an-cat-name" placeholder="Reading, Gym, Piano…" autofocus></div>' +
        '<div class="form-grid"><div class="field"><label for="an-cat-section">Section</label><div class="select-wrap"><select class="select" id="an-cat-section">' +
          PH.store.SECTIONS.map(function (s) { return '<option value="' + s + '"' + (s === section ? ' selected' : '') + '>' + PH.store.SECTION_LABELS[s] + '</option>'; }).join('') +
        '</select></div></div><div class="field"><label for="an-cat-color">Colour</label><input type="color" id="an-cat-color" value="' + PH.store.CATEGORY_PALETTE[0] + '"></div></div>',
      actions: [
        { label: 'Cancel', kind: 'ghost' },
        { label: 'Create category', kind: 'primary', onClick: function (el) {
          const name = el.querySelector('#an-cat-name').value.trim();
          if (!name) { PH.ui.toast('Name the category.', 'err'); return false; }
          PH.state.categories.push({ id: U.uid('category'), name: name, section: el.querySelector('#an-cat-section').value, color: el.querySelector('#an-cat-color').value });
          PH.store.commit();
          PH.refresh();
        } },
      ],
    });
  }

  function pageSettings(anchor) {
    const charts = analysis().zoneCharts || { mind: 'spider', body: 'bar', soul: 'ring' };
    PH.ui.popover({
      anchor: anchor,
      html: '<h4>Analysis settings</h4>' +
        '<div class="pop-row"><span>View</span><div class="seg"><button data-set-view="2d" class="' + (analysis().view !== '3d' ? 'on' : '') + '">2D</button><button data-set-view="3d" class="' + (analysis().view === '3d' ? 'on' : '') + '">3D</button></div></div>' +
        PH.store.SECTIONS.map(function (section) {
          return '<div class="pop-row"><span>' + PH.store.SECTION_LABELS[section] + ' 3D chart</span><div class="select-wrap"><select class="select" data-zone-chart="' + section + '" style="height:28px;min-height:28px;padding:2px 26px 2px 7px;font-size:11px">' +
            ['ring', 'pie', 'bar', 'spider'].map(function (t) { return '<option value="' + t + '"' + ((charts[section] || 'spider') === t ? ' selected' : '') + '>' + t + '</option>'; }).join('') +
          '</select></div></div>';
        }).join('') +
        '<div class="pop-foot"><button class="link-btn accent" data-all-settings>All settings</button></div>',
      onMount: function (pop) {
        pop.querySelectorAll('[data-set-view]').forEach(function (btn) {
          btn.onclick = function () { analysis().view = btn.dataset.setView; PH.store.commit(); PH.ui.closePopover(); PH.refresh(); };
        });
        pop.querySelectorAll('[data-zone-chart]').forEach(function (select) {
          select.onchange = function () {
            const chartsNow = analysis().zoneCharts || { mind: 'spider', body: 'bar', soul: 'ring' };
            chartsNow[select.dataset.zoneChart] = select.value;
            analysis().zoneCharts = chartsNow;
            PH.store.commit();
            PH.refresh();
          };
        });
        pop.querySelector('[data-all-settings]').onclick = function () { PH.ui.closePopover(); PH.settings.openSettings(); };
      },
    });
  }

  function render(el) {
    if (hologram) { hologram.destroy(); hologram = null; }
    const is3d = analysis().view === '3d';
    const section = tab();
    const headHtml = '<div class="analysis-head">' +
      '<h1>Analysis <span>' + sectionLabel(section) + '</span></h1>' +
      '<div class="head-actions">' +
        (!is3d ? '<button class="btn outline" data-enter-3d>' + PH.icon('hex', 'ico-sm') + 'Enter 3D</button>' : '') +
      '</div>' +
    '</div>' +
    (!is3d ? '<div class="seg an-tabs" role="tablist" aria-label="Section">' +
      [['mind', 'Mind'], ['body', 'Body'], ['soul', 'Soul'], ['all', 'All']].map(function (pair) {
        return '<button role="tab" aria-selected="' + (section === pair[0]) + '" data-tab="' + pair[0] + '" class="' + (section === pair[0] ? 'on' : '') + '">' + pair[1] + '</button>';
      }).join('') + '</div>' : '');

    if (is3d) render3d(el, headHtml);
    else render2d(el, headHtml);
    PH.hydrateIcons(el);
    bindCommon(el);
  }

  PH.pages.analysis = {
    render: render,
    pageSettings: pageSettings,
    teardown: function () { if (hologram) { hologram.destroy(); hologram = null; } },
  };
})();
