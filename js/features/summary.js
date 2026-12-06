/* PolyHex — Challenge Summary cards and the daily routine analysis view.
   Every number comes from PH.summary; this file only draws it. */
(function () {
  'use strict';
  const PH = (window.PH = window.PH || {});
  const U = PH.util;
  PH.pages = PH.pages || {};

  function esc(value) { return U.escapeHTML(String(value == null ? '' : value)); }

  function pct(value) {
    const n = Number(value);
    return Number.isFinite(n) ? Math.round(n) : 0;
  }

  function shareOf(value, total) {
    if (!total) return 0;
    return Math.round((value / total) * 100);
  }

  function card(title, icon, body, options) {
    const opts = options || {};
    return '<section class="card summary-card ' + (opts.className || '') + '"' +
      (opts.attribute ? ' ' + opts.attribute : '') + '>' +
      '<div class="card-head">' +
        '<span class="card-icon">' + PH.icon(icon) + '</span>' +
        '<span class="card-title">' + esc(title) + '</span>' +
        (opts.help
          ? '<div class="card-actions"><button type="button" class="summary-help" data-summary-help="' + esc(opts.help) + '" aria-label="How is this calculated?">?</button></div>'
          : '') +
      '</div>' +
      '<div class="summary-body">' + body + '</div>' +
      (opts.insight ? '<p class="summary-insight">' + esc(opts.insight) + '</p>' : '') +
    '</section>';
  }

  function emptyState(message) {
    return '<p class="summary-empty">' + esc(message) + '</p>';
  }

  function srOnlyList(label, rows) {
    return '<ul class="sr-only" aria-label="' + esc(label) + '">' + rows.map(function (row) {
      return '<li>' + esc(row) + '</li>';
    }).join('') + '</ul>';
  }

  function rankRows(rows, total) {
    return rows.map(function (row, index) {
      return '<div class="summary-rank">' +
        '<span class="sr-num">' + (index + 1) + '</span>' +
        '<span class="dot" style="background:' + row.color + '"></span>' +
        '<span class="sr-name" title="' + esc(row.name) + '">' + esc(row.name) + '</span>' +
        '<span class="sr-value">' + esc(row.hoursLabel || PH.summary.hoursLabel(row.hours)) +
          (row.hours > 0 ? ' · ' + shareOf(row.hours, total) + '%' : '') + '</span>' +
      '</div>';
    }).join('');
  }

  function barRows(rows, total, options) {
    const opts = options || {};
    return rows.map(function (row, index) {
      const share = shareOf(row.hours, total);
      return '<div class="summary-bar-row">' +
        '<div class="summary-bar-head">' +
          '<span class="sr-name" title="' + esc(row.name) + '">' + esc(row.name) + '</span>' +
          '<span class="summary-bar-value">' + (row.hours > 0 ? esc(row.hoursLabel || PH.summary.hoursLabel(row.hours)) + ' · ' + share + '%' : 'Not practiced') + '</span>' +
        '</div>' +
        '<span class="summary-track"><i style="width:' + Math.max(row.hours > 0 ? 3 : 0, share) + '%;background:' + row.color + '"></i></span>' +
        (opts.numbered ? '' : '') +
      '</div>';
    }).join('');
  }

  function pieLegend(rows, total) {
    return '<div class="summary-legend">' + rows.map(function (row) {
      return '<div class="summary-leg">' +
        '<span class="dot" style="background:' + row.color + '"></span>' +
        '<span class="summary-leg-name" title="' + esc(row.name) + '">' + esc(row.name) + '</span>' +
        '<span class="summary-leg-value">' + esc(row.hoursLabel || PH.summary.hoursLabel(row.hours)) + ' · ' + shareOf(row.hours, total) + '%</span>' +
      '</div>';
    }).join('') + '</div>';
  }

  function weekStrip(summary) {
    if (summary.weeks.length < 2) return '';
    const top = summary.bestWeek ? summary.bestWeek.no : null;
    const bottom = summary.worstWeek ? summary.worstWeek.no : null;
    return '<div class="summary-week-strip" role="img" aria-label="Every week score">' +
      summary.weeks.map(function (week) {
        const mark = week.no === top ? ' is-best' : week.no === bottom ? ' is-worst' : '';
        return '<div class="summary-week-bar' + mark + '" title="Week ' + week.no + ' · ' + pct(week.score) + '%">' +
          '<i style="height:' + Math.max(3, Math.round((week.score / 100) * 44)) + 'px"></i>' +
          '<span>W' + week.no + '</span></div>';
      }).join('') + '</div>';
  }

  function dayStrip(summary) {
    const bands = function (value) {
      if (value >= 90) return 'band-excellent';
      if (value >= 75) return 'band-good';
      if (value >= 50) return 'band-fair';
      return 'band-low';
    };
    return '<div class="summary-day-strip" role="group" aria-label="Each challenge day, darker as the day scores higher">' +
      summary.days.map(function (day) {
        return '<button type="button" class="summary-day ' + bands(day.value) + (day.perfect ? ' is-perfect' : '') + '" ' +
          'data-summary-day="' + esc(day.key) + '" data-day-value="' + pct(day.value) + '" ' +
          'title="' + esc(U.fmtDate(day.key, 'month-day')) + ' · ' + pct(day.value) + '%" ' +
          'aria-label="' + esc(U.fmtDate(day.key, 'long')) + ': ' + pct(day.value) + '%"></button>';
      }).join('') +
    '</div><p class="summary-day-readout tiny muted" data-summary-readout>Tap a day for its score.</p>';
  }

  function weekCard(summary, kind) {
    const week = kind === 'best' ? summary.bestWeek : summary.worstWeek;
    const help = 'Week scores are the mean daily consistency of seven-day blocks counted from the start date, not calendar weeks.';
    if (kind === 'worst' && summary.weeks.length < 2) {
      return card('Worst week', 'arrow-left', '<div class="summary-stat"><b class="summary-big summary-muted">—</b><span>Needs 2+ weeks</span></div>', { help: help });
    }
    if (!week) return card(kind === 'best' ? 'Best week' : 'Worst week', kind === 'best' ? 'arrow-right' : 'arrow-left', emptyState('No weeks scored'), { help: help });
    const body = '<div class="summary-stat"><b class="summary-big">' + pct(week.score) + '%</b>' +
      '<span>Week ' + week.no + ' · ' + esc(U.fmtDate(week.start, 'month-day')) + ' – ' + esc(U.fmtDate(week.end, 'month-day')) +
      (week.partial ? ' · ' + week.dayCount + ' days' : '') + '</span></div>' +
      weekStrip(summary);
    return card(kind === 'best' ? 'Best week' : 'Worst week', kind === 'best' ? 'arrow-right' : 'arrow-left', body, {
      help: help,
      insight: 'Week ' + week.no + ' averaged ' + pct(week.score) + '% over ' + week.dayCount + (week.dayCount === 1 ? ' day.' : ' days.'),
    });
  }

  function sectionBalanceCard(summary) {
    const data = summary.sections.map(function (section) {
      return { label: section.name, value: Math.round(section.consistency), color: section.color };
    });
    const missing = summary.sections.filter(function (section) { return !section.hasData; });
    const body = summary.balance.hasData
      ? '<div class="summary-pie">' +
          PH.charts.donut({ data: data, size: 132, thickness: 18, center: String(pct(summary.balance.score)), centerSub: 'balance', label: 'Mind, Body and Soul consistency' }) +
          '<div class="summary-pie-side">' +
            pieLegend(summary.sections.map(function (section) {
              return { name: section.name, color: section.color, hours: section.consistency, hoursLabel: pct(section.consistency) + '%' };
            }), 100) +
            '<p class="summary-balance-label">' + esc(summary.balance.label) + '</p>' +
          '</div>' +
        '</div>' +
        (missing.length ? '<p class="tiny muted">' + missing.map(function (section) {
          return esc(section.name) + ' has no habits in this challenge';
        }).join(' · ') + '. Still counted in the balance score.</p>' : '')
      : emptyState(summary.emptyMessage);
    return card('Balanced section consistency', 'layout', body, {
      help: 'Each section’s consistency is completed habit-days ÷ expected habit-days. Balance is 100 minus how far the three shares drift from an even third; exempted habits count as neither.',
      insight: summary.balance.hasData ? esc(summary.balance.label) + ' · ' + pct(summary.balance.score) + ' of 100.' : '',
    });
  }

  function sectionRankCard(summary) {
    const rows = summary.sectionRank;
    const body = rows.length
      ? '<div class="summary-rank-list">' + rows.map(function (section, index) {
          return '<div class="summary-rank">' +
            '<span class="sr-num">' + (index + 1) + '</span>' +
            '<span class="dot" style="background:' + section.color + '"></span>' +
            '<span class="sr-name">' + esc(section.name) + '</span>' +
            '<span class="sr-value">' + esc(PH.summary.hoursLabel(section.hours)) + ' · ' + shareOf(section.hours, summary.totalHours) + '%</span>' +
          '</div>';
        }).join('') + '</div>'
      : emptyState(summary.emptyMessage);
    return card('Most prioritized section', 'target', body, {
      help: 'Sections are ranked by the hours of checked habits in this challenge. Ties go to the section with more checks, then alphabetical order.',
      insight: summary.topSection && summary.totalHours ? esc(summary.topSection.name) + ' received the most time.' : '',
    });
  }

  function summaryCardsHtml(summary, options) {
    const opts = options || {};
    const routine = !!opts.routine;
    const empty = summary.empty;
    const roundEmpty = empty ? emptyState(summary.emptyMessage) : '';

    const consistencyCard = card(routine ? 'Total routine consistency' : 'Total challenge consistency', 'analysis',
      empty ? roundEmpty :
        '<div class="summary-ring">' +
          PH.charts.ring({ value: summary.totalConsistency, size: 128, thickness: 11, color: 'var(--accent)', caption: summary.band.name, label: routine ? 'Total routine consistency' : 'Total challenge consistency' }) +
          '<div class="summary-ring-side">' +
            '<strong>' + esc(summary.band.name) + '</strong>' +
            '<span class="tiny muted">' + pct(summary.totalConsistency) + '% average' + (routine ? ' for ' + esc(summary.period.label) : ' across ' + summary.dayCount + (summary.dayCount === 1 ? ' day' : ' days')) + '</span>' +
            (summary.endedEarly ? '<span class="badge danger">Ended early (3 strikes)</span>' : '') +
          '</div>' +
        '</div>',
      {
        help: 'The mean of each day’s consistency over the days the ' + (routine ? 'period covers.' : 'challenge was live.') + ' A day with no checks counts as 0%.',
        insight: empty ? '' : 'Average ' + pct(summary.totalConsistency) + '% · ' + summary.band.name + '.',
      });

    const radarRows = summary.most.slice(0, 8);
    const radarCard = card('Most prioritized hobbies', 'sparkle',
      !summary.most.length ? emptyState(routine ? 'No routine was ticked in this period' : empty ? summary.emptyMessage : 'No hobbies were ticked') :
        '<div class="summary-radar">' +
          (radarRows.length >= 3
            ? PH.charts.spider({ axes: radarRows.map(function (row) { return { label: row.name, value: Math.round(row.hours * 10) / 10 }; }), size: 190, max: Math.max(1, Math.round(radarRows[0].hours * 10) / 10), label: 'Hours by hobby, highest first' })
            : '<div class="summary-bars">' + barRows(radarRows, summary.totalHours) + '</div>') +
          '<div class="summary-rank-list">' + rankRows(summary.most, summary.totalHours) + '</div>' +
        '</div>' +
        srOnlyList('Most prioritized hobbies', summary.most.map(function (row) { return row.name + ': ' + PH.summary.hoursLabel(row.hours); })),
      {
        help: 'Hobbies are ranked by the hours of checked habits. Top half (rounded up) lands here; ties go to the hobby with more checks, then alphabetical order.',
        insight: summary.most.length ? esc(summary.most[0].name) + ' led with ' + esc(PH.summary.hoursLabel(summary.most[0].hours)) + '.' : '',
      });

    const lessCard = card('Less prioritized hobbies', 'list',
      !summary.less.length
        ? emptyState(summary.most.length ? 'Only one hobby in this ' + (routine ? 'period' : 'challenge') : (routine ? 'No routine was ticked in this period' : summary.emptyMessage))
        : '<div class="summary-bars">' + barRows(summary.less.slice().reverse(), summary.totalHours) + '</div>',
      {
        help: 'The other half of the ranking, lowest first. A hobby with 0 h is tagged “Not practiced” and never appears twice.',
        insight: summary.less.length ? esc(summary.less[summary.less.length - 1].name) + ' got the least time in this ' + (routine ? 'period.' : 'challenge.') : '',
      });

    const perfectCard = card('Number of perfect days', 'check-circle',
      empty && !routine ? roundEmpty :
        '<div class="summary-stat"><b class="summary-big">' +
          (routine && (summary.timeframe === 'Today' || summary.timeframe === 'Daily')
            ? (summary.todayPerfect ? 'Yes' : 'No')
            : summary.perfectDays + ' of ' + summary.dayCount + ' days') +
        '</b><span>' + (routine && (summary.timeframe === 'Today' || summary.timeframe === 'Daily') ? 'Perfect day' : 'Perfect days · 100% consistency') + '</span></div>' +
        dayStrip(summary) +
        '<p class="tiny muted">Longest run of perfect days: ' + summary.longestPerfectStreak + '.</p>',
      {
        help: 'A perfect day reaches exactly 100% daily consistency. Days after today are never counted; the current day counts as it stands.',
        insight: summary.longestPerfectStreak > 1 ? 'Longest perfect run: ' + summary.longestPerfectStreak + ' days.' : '',
      });

    const hoursCard = card('Total productivity hours', 'timer',
      !summary.totalHours ? emptyState(routine ? 'No routine hours recorded in this period' : 'No hours recorded in this challenge') :
        '<div class="summary-pie">' +
          PH.charts.donut({
            data: summary.hobbies.map(function (row) { return { label: row.name, value: Math.round(row.hours * 10) / 10, color: row.color }; }),
            size: 138,
            thickness: 18,
            center: String(Math.round(summary.totalHours * 10) / 10),
            centerSub: 'hours',
            label: 'Hours by hobby',
          }) +
          '<div class="summary-pie-side">' + pieLegend(summary.hobbies.slice(0, 6), summary.totalHours) + '</div>' +
        '</div>',
      {
        help: 'The sum of the hours of checked habits, per hobby. Unchecked and exempted habits add 0.',
        insight: summary.hobbies.length ? esc(summary.hobbies[0].name) + ' led with ' + esc(summary.hobbies[0].hoursLabel) + ', ' + shareOf(summary.hobbies[0].hours, summary.totalHours) + '% of all hours.' : '',
      });

    const groups = [
      { title: 'Headline', cards: routine ? [consistencyCard, perfectCard] : [consistencyCard, perfectCard, weekCard(summary, 'best'), weekCard(summary, 'worst')] },
      { title: 'Hobbies', cards: [radarCard, lessCard] },
      { title: 'Time and balance', cards: [hoursCard, sectionBalanceCard(summary), sectionRankCard(summary)] },
    ];

    return groups.map(function (group) {
      return '<div class="summary-group">' +
        '<div class="eyebrow">' + group.title + '</div>' +
        '<div class="summary-grid">' + group.cards.join('') + '</div>' +
      '</div>';
    }).join('');
  }

  function bind(root) {
    if (!root) return;
    root.querySelectorAll('[data-summary-help]').forEach(function (button) {
      button.onclick = function () {
        PH.ui.popover({
          anchor: button,
          html: '<h4>How is this calculated?</h4><p class="tiny muted">' + esc(button.dataset.summaryHelp) + '</p>',
        });
      };
    });
    root.querySelectorAll('[data-summary-day]').forEach(function (button) {
      button.onclick = function () {
        const readout = root.querySelector('[data-summary-readout]');
        if (!readout) return;
        const date = U.fmtDate(button.dataset.summaryDay, 'month-day-year');
        readout.textContent = date + ' · ' + button.dataset.dayValue + '% consistency';
        root.querySelectorAll('[data-summary-day]').forEach(function (other) { other.classList.toggle('is-active', other === button); });
      };
    });
    PH.hydrateIcons(root);
  }

  function summaryErrorHtml() {
    return '<section class="summary-section" id="challenge-summary">' +
      '<div class="summary-head"><h2>Challenge <span class="accent-word">Summary</span></h2></div>' +
      '<section class="card"><p class="summary-empty">The summary could not be calculated for this challenge. Its checks and history are untouched.</p></section>' +
    '</section>';
  }

  function challengeHtml(challenge) {
    let summary = null;
    try {
      summary = PH.summary.buildChallengeSummary(challenge);
    } catch (error) {
      console.error('Challenge summary failed', error);
      return summaryErrorHtml();
    }
    if (!summary) return '';
    return '<section class="summary-section" id="challenge-summary">' +
      '<div class="summary-head">' +
        '<h2>Challenge <span class="accent-word">Summary</span></h2>' +
        '<p class="tiny muted">' + esc(U.fmtDate(U.dateKey(new Date(challenge.start)), 'month-day-year')) +
          ' → ' + esc(U.fmtDate(summary.days.length ? summary.days[summary.days.length - 1].key : U.dateKey(new Date(challenge.end)), 'month-day-year')) +
          ' · ' + summary.dayCount + (summary.dayCount === 1 ? ' day' : ' days') + ' live</p>' +
      '</div>' +
      summaryCardsHtml(summary) +
    '</section>';
  }

  function bindChallenge(root) {
    const section = root.querySelector('#challenge-summary');
    if (!section) return;
    bind(section);
  }

  /* ---------------------------- routine analysis ---------------------------- */
  function routineAnalysisModal() {
    const today = new Date();
    const state = {
      timeframe: 'Today',
      date: U.addDays(U.todayKey(), -1),
      year: today.getFullYear(),
      month: today.getMonth(),
      routineId: null,
    };
    let modal = null;

    function isDaily() { return state.timeframe === 'Daily'; }
    function canStep(dir) {
      const todayKey = U.todayKey();
      if (state.timeframe === 'Monthly') {
        const now = new Date();
        if (dir > 0) return state.year < now.getFullYear() || state.month < now.getMonth();
        return true;
      }
      if (state.timeframe === 'Yearly') {
        return dir > 0 ? state.year < today.getFullYear() : true;
      }
      if (state.timeframe === 'Daily') {
        return dir > 0 ? state.date < todayKey : true;
      }
      return false;
    }

    function step(dir) {
      if (!canStep(dir)) return;
      if (state.timeframe === 'Monthly') {
        const next = new Date(state.year, state.month + dir, 1);
        state.year = next.getFullYear();
        state.month = next.getMonth();
      } else if (state.timeframe === 'Yearly') {
        state.year += dir;
      } else {
        state.date = U.addDays(state.date, dir);
      }
      paint();
    }

    function navHtml() {
      if (state.timeframe === 'Today') return '';
      let middle = '';
      if (state.timeframe === 'Daily') {
        middle = '<input class="input summary-date" type="date" data-tf-date value="' + esc(state.date) + '" max="' + esc(U.todayKey()) + '" aria-label="Choose a day">';
      } else if (state.timeframe === 'Monthly') {
        middle = '<span class="summary-period">' + esc(U.monthLabel(state.year, state.month)) + '</span>';
      } else {
        middle = '<span class="summary-period">' + state.year + '</span>';
      }
      return '<div class="summary-nav">' +
        '<button type="button" class="btn icon sm outline" data-tf-prev aria-label="Previous"' + (canStep(-1) ? '' : ' disabled') + '>' + PH.icon('chevron-left', 'ico-sm') + '</button>' +
        middle +
        '<button type="button" class="btn icon sm outline" data-tf-next aria-label="Next"' + (canStep(1) ? '' : ' disabled') + '>' + PH.icon('chevron-right', 'ico-sm') + '</button>' +
      '</div>';
    }

    function filterHtml() {
      const routines = PH.state.routines || [];
      if (routines.length < 2) return '';
      return '<div class="summary-filter"><label for="ra-filter">Routine</label><div class="select-wrap"><select class="select" id="ra-filter" data-routine-filter>' +
        '<option value="">All routines</option>' +
        routines.map(function (routine) {
          return '<option value="' + routine.id + '"' + (state.routineId === routine.id ? ' selected' : '') + '>' + esc(routine.name) + '</option>';
        }).join('') +
      '</select></div></div>';
    }

    function paint(entry) {
      /* openModal runs onMount before it returns, so the first paint must use
         the element it was handed, not the modal handle. */
      const host = (entry && entry.el) || (modal && modal.el);
      const body = host && host.querySelector('#routine-analysis');
      if (!body) return;
      let analysis = null;
      try {
        analysis = PH.summary.buildRoutineAnalysis(state);
      } catch (error) {
        console.error('Routine analysis failed', error);
        body.innerHTML = '<section class="card"><p class="summary-empty">The routine analysis could not be calculated. Your routines and ticks are untouched.</p></section>';
        return;
      }
      body.innerHTML =
        '<div class="summary-toolbar">' +
          '<div class="seg summary-seg" role="group" aria-label="Timeframe">' +
            PH.summary.TIMEFRAMES.map(function (frame) {
              return '<button type="button" data-tf="' + frame + '" class="' + (state.timeframe === frame ? 'on' : '') + '">' + frame + '</button>';
            }).join('') +
          '</div>' +
          navHtml() +
        '</div>' +
        filterHtml() +
        '<p class="summary-period-line tiny muted">' + esc(analysis.period.label) + ' · ' + analysis.dayCount + (analysis.dayCount === 1 ? ' day' : ' days') + ' analysed</p>' +
        summaryCardsHtml(analysis, { routine: true });

      body.querySelectorAll('[data-tf]').forEach(function (button) {
        button.onclick = function () { state.timeframe = button.dataset.tf; paint(entry); };
      });
      const prev = body.querySelector('[data-tf-prev]');
      if (prev) prev.onclick = function () { step(-1); };
      const next = body.querySelector('[data-tf-next]');
      if (next) next.onclick = function () { step(1); };
      const date = body.querySelector('[data-tf-date]');
      if (date) date.onchange = function () {
        if (!date.value) return;
        state.date = date.value > U.todayKey() ? U.todayKey() : date.value;
        paint(entry);
      };
      const filter = body.querySelector('[data-routine-filter]');
      if (filter) filter.onchange = function () { state.routineId = filter.value || null; paint(entry); };
      bind(body);
    }

    modal = PH.ui.openModal({
      title: 'Daily routine analysis',
      subtitle: 'Total routine consistency, the hobbies you gave the most time to, and how evenly Mind, Body and Soul were kept up.',
      size: 'wide',
      persistent: true,
      body: '<div id="routine-analysis" class="routine-analysis"></div>',
      actions: [{ label: 'Close', kind: 'primary' }],
      onMount: function (el, entry) { paint(entry); },
    });
    return modal;
  }

  PH.pages.summary = {
    challengeHtml: challengeHtml,
    bindChallenge: bindChallenge,
    openRoutineAnalysis: routineAnalysisModal,
    cardsHtml: summaryCardsHtml,
  };
})();
