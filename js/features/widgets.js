/* PolyHex — widgets: small, themed cards that mirror the home page and the
   active challenge. They render inside Settings (the widget panel) today; the
   same markup is what a native widget renders once Capacitor is built. */
(function () {
  'use strict';
  const PH = (window.PH = window.PH || {});
  const U = PH.util;

  function activeChallenge() {
    return PH.store.activeChallenges()[0] || null;
  }

  function todayStats(challenge) {
    if (!challenge || !PH.scoring) return { done: 0, scheduled: 0 };
    const stats = PH.scoring.challengeStats(challenge, U.todayKey());
    return { done: stats.done || 0, scheduled: stats.scheduled || 0 };
  }

  function consistencyWidget() {
    const score = PH.scoring ? PH.scoring.dayStats(U.todayKey()).consistency : 0;
    const band = PH.scoring ? PH.scoring.bandFor(score) : { name: '', color: 'var(--accent)' };
    return '<article class="widget widget-consistency">' +
      '<header class="widget-head"><span class="widget-title">Consistency</span><span class="widget-badge" style="color:' + band.color + '">' + U.escapeHTML(band.name) + '</span></header>' +
      '<div class="widget-body">' + PH.charts.ring({ value: score, size: 92, thickness: 8, color: band.color, caption: 'today', label: 'Consistency' }) +
        '<div class="widget-copy"><strong>' + score + '%</strong><span>Tasks 70 · Journal 20 · Streak 10</span></div>' +
      '</div></article>';
  }

  function goalsWidget() {
    const active = PH.store.activeChallenges();
    if (!active.length) {
      return '<article class="widget"><header class="widget-head"><span class="widget-title">Goals and projects</span></header>' +
        '<div class="widget-body widget-empty">No active challenge. Start one to fill this widget.</div></article>';
    }
    return '<article class="widget"><header class="widget-head"><span class="widget-title">Goals and projects</span>' +
      '<span class="widget-badge">' + active.length + ' active</span></header>' +
      '<div class="widget-list">' + active.map(function (challenge) {
        const stats = todayStats(challenge);
        const pct = stats.scheduled ? Math.round((stats.done / stats.scheduled) * 100) : 0;
        return '<div class="widget-row"><span class="widget-name">' + U.escapeHTML(challenge.title) + '</span>' +
          '<span class="widget-meta">' + stats.done + '/' + stats.scheduled + ' today</span>' +
          '<span class="progress"><i style="width:' + pct + '%"></i></span></div>';
      }).join('') + '</div></article>';
  }

  function trackerWidget() {
    const challenge = activeChallenge();
    if (!challenge) {
      return '<article class="widget"><header class="widget-head"><span class="widget-title">Challenge tracker</span></header>' +
        '<div class="widget-body widget-empty">Nothing to track right now.</div></article>';
    }
    const stats = todayStats(challenge);
    return '<article class="widget"><header class="widget-head"><span class="widget-title">Challenge tracker</span>' +
      '<span class="widget-badge">' + U.escapeHTML(challenge.title) + '</span></header>' +
      '<div class="widget-body widget-tracker">' +
        '<div class="widget-copy"><strong>' + stats.done + ' of ' + stats.scheduled + '</strong><span>tasks done today</span></div>' +
        '<div class="widget-actions">' +
          '<button class="btn sm outline" data-widget-open="' + challenge.id + '">Open</button>' +
          '<button class="btn sm outline" data-widget-complete="' + challenge.id + '">Complete</button>' +
          '<button class="btn sm danger" data-widget-fail="' + challenge.id + '">Fail</button>' +
        '</div></div></article>';
  }

  function rulesWidget() {
    const challenge = activeChallenge();
    const rules = challenge ? (challenge.rules || []) : [];
    if (!challenge || !rules.length) {
      return '<article class="widget"><header class="widget-head"><span class="widget-title">Current rules</span></header>' +
        '<div class="widget-body widget-empty">No rules on the active challenge.</div></article>';
    }
    return '<article class="widget"><header class="widget-head"><span class="widget-title">Current rules</span>' +
      '<span class="widget-badge">3 strikes ends it</span></header>' +
      '<div class="widget-list">' + rules.map(function (rule) {
        const count = (rule.strikes || []).length;
        return '<div class="widget-row"><span class="widget-name">' + U.escapeHTML(rule.text) + '</span>' +
          '<span class="strike-set">' + [0, 1, 2].map(function (i) {
            return '<button class="strike-box ' + (i < count ? 'on' : '') + '" data-widget-strike="' + challenge.id + ':' + rule.id + ':' + i + '" aria-label="Strike ' + (i + 1) + '">' + PH.icon('check', 'ico-sm') + '</button>';
          }).join('') + '</span></div>';
      }).join('') + '</div></article>';
  }

  function quoteWidget() {
    const items = ((PH.state.quotes || {}).items) || [];
    const index = items.length ? U.clamp(PH.state.quoteIndex || 0, 0, items.length - 1) : -1;
    const quote = index >= 0 ? items[index] : null;
    return '<article class="widget widget-quote"><header class="widget-head"><span class="widget-title">Today’s quote</span></header>' +
      (quote
        ? '<blockquote>' + U.escapeHTML(quote.text) + '</blockquote><span class="widget-meta">' + U.escapeHTML(quote.author || 'Unknown') + '</span>'
        : '<div class="widget-body widget-empty">Add a quote on the home page and it appears here.</div>') +
      '</article>';
  }

  function html() {
    return '<div class="widget-grid">' +
      consistencyWidget() + goalsWidget() + trackerWidget() + rulesWidget() + quoteWidget() +
    '</div>';
  }

  function bind(root) {
    if (!root) return;
    root.querySelectorAll('[data-widget-open]').forEach(function (btn) {
      btn.onclick = function () { PH.ui.closeAllModals && PH.ui.closeAllModals(); PH.go('challenge/' + btn.dataset.widgetOpen); };
    });
    root.querySelectorAll('[data-widget-complete]').forEach(function (btn) {
      btn.onclick = async function () {
        const challenge = PH.store.challengeById(btn.dataset.widgetComplete);
        if (!challenge) return;
        if (!(await PH.ui.confirm({ title: 'Complete this challenge?', message: 'It moves to Challenge history with its tracker intact.', confirmLabel: 'Complete' }))) return;
        PH.pages.challenges.endChallenge(challenge, 'completed', 'Completed from the widget');
        render(root);
      };
    });
    root.querySelectorAll('[data-widget-fail]').forEach(function (btn) {
      btn.onclick = async function () {
        const challenge = PH.store.challengeById(btn.dataset.widgetFail);
        if (!challenge) return;
        if (!(await PH.ui.confirm({ title: 'Fail this challenge?', message: 'It ends now and moves to Challenge history.', confirmLabel: 'Fail it', danger: true }))) return;
        PH.pages.challenges.endChallenge(challenge, 'failed', 'Failed from the widget');
        render(root);
      };
    });
    root.querySelectorAll('[data-widget-strike]').forEach(function (btn) {
      btn.onclick = function () {
        const parts = btn.dataset.widgetStrike.split(':');
        const challenge = PH.store.challengeById(parts[0]);
        if (!challenge) return;
        const rule = (challenge.rules || []).find(function (item) { return item.id === parts[1]; });
        if (!rule) return;
        rule.strikes = rule.strikes || [];
        const today = U.todayKey();
        if (rule.strikes.indexOf(today) === -1) rule.strikes.push(today);
        PH.store.commit();
        if (rule.strikes.length >= 3) {
          PH.pages.challenges.endChallenge(challenge, 'failed', 'Three strikes on “' + rule.text + '”');
          PH.ui.toast('Three strikes. The challenge is over.', 'err');
        } else {
          PH.ui.toast('Strike ' + rule.strikes.length + ' of 3 recorded.', 'ok');
        }
        render(root);
      };
    });
  }

  function render(root) {
    if (!root) return;
    root.innerHTML = html();
    PH.hydrateIcons(root);
    bind(root);
  }

  PH.widgets = { html: html, render: render, bind: bind };
})();
