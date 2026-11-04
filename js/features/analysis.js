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

  function sectionPercent(section) {
    if (section === 'all') return PH.scoring.dayStats(U.todayKey()).consistency;
    return Math.round(PH.scoring.sectionTasksFraction(U.todayKey(), section).fraction * 100);
  }

  /* ------------------------------- card: habits ----------------------------- */
  function habitsCard(section) {
    const hobbies = hobbiesFor(section);
    const data = hobbies.map(function (hobby) {
      return { label: hobby.name, value: PH.scoring.habitCompletions(hobby.name) };
    });
    const type = analysis().habitChart || 'bar';
    let chart = '';
    if (!data.length) {
      chart = PH.ui.empty('analysis', 'No habits to count', 'Habits come from routines and challenge weeks. Add one and this chart grows.', '');
    } else if (type === 'bar') {
      chart = PH.charts.bar({ data: data, height: 158, label: 'Habits completed' });
    } else if (type === 'spider') {
      chart = PH.charts.spider({ axes: data, size: 188, label: 'Habits completed' });
    } else if (type === 'pie') {
      chart = '<div class="flex" style="justify-content:center;gap:8px">' + PH.charts.donut({
        data: data.map(function (d, i) { return { label: d.label, value: d.value || 0.001, color: 'var(--accent)' }; }),
        size: 166, center: String(data.reduce(function (s, d) { return s + d.value; }, 0)), centerSub: 'done',
      }) + '</div>';
    } else {
      const total = data.reduce(function (sum, d) { return sum + d.value; }, 0);
      const target = Math.max(1, data.length * 7);
      chart = '<div class="flex" style="justify-content:center">' + PH.charts.ring({ value: Math.min(100, Math.round((total / target) * 100)), size: 168, color: 'var(--accent)', caption: 'of a full week', label: 'Habits completed' }) + '</div>';
    }
    return '<section class="an-card card" data-card="habits">' +
      '<div class="card-head"><span class="card-icon">' + PH.icon('analysis') + '</span><span class="card-title">Number of habits completed</span></div>' +
      '<div class="mt-2">' + chart + '</div></section>';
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
      for (let i = 4; i >= 0; i--) {
        const year = now.getFullYear() - i;
        let total = 0, days = 0;
        for (let m = 0; m < 12; m++) {
          if (year === now.getFullYear() && m > now.getMonth()) break;
          const daysInMonth = new Date(year, m + 1, 0).getDate();
          const elapsed = year === now.getFullYear() && m === now.getMonth() ? now.getDate() : daysInMonth;
          for (let d = 1; d <= elapsed; d++) {
            total += sectionDailyConsistency(U.dateKey(new Date(year, m, d)), section);
            days += 1;
          }
        }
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
      '<div class="card-head"><span class="card-icon">' + PH.icon('target') + '</span><span class="card-title">Daily consistency</span>' +
        '<div class="card-actions"><div class="seg" role="group" aria-label="Consistency range">' +
          ['daily', 'monthly', 'yearly'].map(function (range) {
            return '<button data-range="' + range + '" class="' + (consistencyRange === range ? 'on' : '') + '">' + range.charAt(0).toUpperCase() + range.slice(1) + '</button>';
          }).join('') +
        '</div></div></div>' +
      PH.charts.line({ data: points, height: 168, max: 100, suffix: '%', label: 'Daily consistency' }) +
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
                if (habits.length) score = Math.max(score, Math.round(PH.scoring.challengeStats(challenge, U.todayKey()).fraction * 100));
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
        '<div class="cat-stat"><span>Total time spent</span><b>' + U.hours(totalTime) + '</b></div>' +
      '</div>' +
      (categories.length
        ? '<div class="cat-blocks">' + categories.map(function (category) {
            const habits = PH.scoring.hobbyHabitTime(category.id);
            return '<div class="cat-block">' +
              '<div class="cat-block-head"><span class="swatch" style="background:' + (PH.store.SECTION_HEX[category.section] || category.color) + '"></span>' + U.escapeHTML(category.name) +
                '<b>' + U.hours(PH.scoring.categoryTime(category.id)) + '</b>' +
                '<button class="link-btn" data-edit-category="' + category.id + '" aria-label="Edit hobby">' + PH.icon('pencil', 'ico-sm') + '</button></div>' +
              (habits.length
                ? habits.map(function (habit) {
                    return '<div class="cat-hobby"><span>' + U.escapeHTML(habit.name) + '</span><b>' + U.hours(habit.seconds) + '</b></div>';
                  }).join('')
                : '<div class="cat-hobby"><span>No habits in this hobby yet</span><b>0 hrs</b></div>') +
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

  /* ---------------------------------- 3D ----------------------------------- */
  function zoneChartType(section) {
    const charts = analysis().zoneCharts || { mind: 'spider', body: 'bar', soul: 'ring' };
    return charts[section] || 'spider';
  }

  function categoryChartData(section) {
    return categoriesFor(section).map(function (category) {
      return { label: category.name, value: categoryScore(category.id), color: category.color };
    });
  }

  function chartForSection(section, type, size) {
    const data = categoryChartData(section);
    if (!data.length) return '<p class="tiny muted" style="padding:14px 0">No categories yet.</p>';
    if (type === 'bar') return PH.charts.bar({ data: data, height: 92, max: 100, barWidth: 15, label: section + ' categories' });
    if (type === 'pie') return '<div style="display:grid;place-items:center">' + PH.charts.donut({ data: data, size: 88, thickness: 13, center: String(Math.round(data.reduce(function (s, d) { return s + d.value; }, 0) / data.length)) + '%', centerSub: 'avg', label: 'Category share' }) + '</div>';
    if (type === 'ring') return '<div style="display:grid;place-items:center">' + PH.charts.ring({ value: Math.round(data.reduce(function (s, d) { return s + d.value; }, 0) / data.length), size: 82, thickness: 8, color: 'var(--accent)', caption: 'avg', label: 'Average category' }) + '</div>';
    return PH.charts.spider({ axes: data, size: 96, label: section + ' categories' });
  }

  function chartForHobby(category, type) {
    const habits = PH.scoring.hobbyHabitTime(category.id);
    const data = habits.map(function (habit) {
      return { label: habit.name, value: Math.round((habit.seconds / 3600) * 10) / 10 };
    });
    if (!data.length) return '<p class="tiny muted zp-empty">No habits yet.</p>';
    if (type === 'bar') return PH.charts.bar({ data: data, height: 74, label: category.name });
    if (type === 'pie') return '<div class="zp-chart">' + PH.charts.donut({ data: data, size: 74, thickness: 12, label: category.name }) + '</div>';
    if (type === 'ring') return '<div class="zp-chart">' + PH.charts.ring({ value: categoryScore(category.id), size: 74, thickness: 8, color: 'var(--accent)', caption: 'score', label: category.name }) + '</div>';
    return '<div class="zp-chart">' + PH.charts.spider({ axes: data, size: 82, label: category.name }) + '</div>';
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
                  chartForHobby(category, zoneChartType(section)) +
                  '<div class="zp-habits">' + (PH.scoring.hobbyHabitTime(category.id).map(function (habit) {
                    return '<span>' + U.escapeHTML(habit.name) + ' · ' + U.hours(habit.seconds) + '</span>';
                  }).join('') || '<span>No habits yet</span>') + '</div>' +
                '</div>';
              }).join('')
            : '<p class="tiny muted mt-3">No hobbies in this section yet. Add one in the 2D view and its chart appears here.</p>') +
        '</div>' +
        '<div class="zp-foot">' +
          '<button class="btn outline sm" data-back-body>Back to body</button>' +
          '<button class="btn ghost sm" data-zone-2d>Open in 2D</button>' +
        '</div>' +
      '</div>';
    sceneContainer.appendChild(panel);
    const collapse = function () { panel.classList.add('collapsed'); };
    const expand = function () { panel.classList.remove('collapsed'); };
    panel.querySelector('[data-collapse]').onclick = collapse;
    panel.querySelector('[data-expand]').onclick = expand;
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
  function render2d(el, headHtml) {
    const section = tab();
    const cols = [[descriptionCard(section), challengeCard(section), hobbyNamesCard(section)], [habitsCard(section), goalsCard(section)], [consistencyCard(section), categoriesCard(section)]];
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
  }

  function render2dOnly(el) {
    const section = tab();
    const grid = el.querySelector('.an-grid');
    if (!grid) return;
    const cols = [[descriptionCard(section), challengeCard(section), hobbyNamesCard(section)], [habitsCard(section), goalsCard(section)], [consistencyCard(section), categoriesCard(section)]];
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
        '<div class="pop-row"><span>Habits chart</span><div class="seg">' +
          ['ring', 'pie', 'bar', 'spider'].map(function (t) { return '<button data-habit-chart="' + t + '" class="' + ((analysis().habitChart || 'bar') === t ? 'on' : '') + '">' + t.charAt(0).toUpperCase() + '</button>'; }).join('') +
        '</div></div>' +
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
        pop.querySelectorAll('[data-habit-chart]').forEach(function (btn) {
          btn.onclick = function () { analysis().habitChart = btn.dataset.habitChart; PH.store.commit(); PH.ui.closePopover(); PH.refresh(); };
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
