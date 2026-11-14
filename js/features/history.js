/* PolyHex — Challenge history: finished challenges, newest first, read-only. */
(function () {
  'use strict';
  const PH = (window.PH = window.PH || {});
  const U = PH.util;
  PH.pages = PH.pages || {};

  function statusLabel(challenge) {
    if (challenge.status === 'completed') return 'Completed';
    if (challenge.status === 'failed') return 'Failed';
    return 'Archived';
  }

  PH.pages.history = {
    render: function (el) {
      const finished = PH.store.historyChallenges();

      el.innerHTML =
        PH.ui.storageBanner() +
        '<div class="page-head">' +
          '<div class="grow"><h1 class="page-title">Challenge <span class="accent-word">history</span></h1>' +
          '<p class="page-sub">Everything you finished, and everything that finished you. Kept until you delete it.</p></div>' +
        '</div>' +
        (finished.length
          ? '<div class="history-list">' + finished.map(function (challenge) {
              const cover = PH.media.src(challenge.coverId);
              const coverPosition = challenge.coverPosition || {};
              const coverX = Number.isFinite(Number(coverPosition.x)) ? Math.max(0, Math.min(100, Number(coverPosition.x))) : 50;
              const coverY = Number.isFinite(Number(coverPosition.y)) ? Math.max(0, Math.min(100, Number(coverPosition.y))) : 50;
              const coverZoom = Number.isFinite(Number(coverPosition.zoom)) ? Math.max(1, Math.min(3, Number(coverPosition.zoom))) : 1;
              const coverTranslateX = (50 - coverX) * (coverZoom - 1);
              const coverTranslateY = (50 - coverY) * (coverZoom - 1);
              const status = statusLabel(challenge);
              /* Same card as the live Challenges page: the cover fills the left
                 side and the copy sits beside it, never on top of it. */
              return '<article class="challenge-card history-card' + (challenge.term === 'short' ? ' short' : '') + '">' +
                '<button class="challenge-cover" data-view-history="' + challenge.id + '" aria-label="View ' + U.escapeHTML(challenge.title) + '">' +
                  (cover ? '<img src="' + cover + '" alt="" style="object-position:' + coverX + '% ' + coverY + '%;transform:translate(' + coverTranslateX + '%,' + coverTranslateY + '%) scale(' + coverZoom + ');transform-origin:center">' : '<span class="cover-fallback">' + PH.icon('history') + '</span>') +
                '</button>' +
                '<div class="challenge-info">' +
                  '<span class="challenge-term ' + (challenge.status === 'completed' ? 'accent' : '') + '">' + status + '</span>' +
                  '<h3 title="' + U.escapeHTML(challenge.title) + '">' + U.escapeHTML(challenge.title) + '</h3>' +
                  '<span class="challenge-type">' + PH.icon(challenge.type === 'habit' ? 'list' : challenge.type === 'bucket' ? 'target' : challenge.type === 'skill' ? 'timer' : 'analysis', 'ico-sm') + U.escapeHTML(PH.store.TYPE_LABELS[challenge.type] || '') + '</span>' +
                  '<span class="challenge-weeks">' + U.fmtDate(U.dateKey(new Date(challenge.start)), 'month-day-year') + ' → ' + U.fmtDate(U.dateKey(new Date(challenge.end)), 'month-day-year') + '</span>' +
                  /* The live card always fills this second meta slot (week · days
                     left); history fills it with why the challenge ended so the
                     copy keeps the same height and rhythm. */
                  '<span class="challenge-weeks">' + (challenge.reason
                    ? U.escapeHTML(challenge.reason)
                    : 'Ended ' + U.fmtDate(U.dateKey(new Date(challenge.endedAt || challenge.end)), 'month-day')) + '</span>' +
                  '<div class="challenge-actions"><button class="btn outline sm" data-view-history="' + challenge.id + '" aria-label="View ' + U.escapeHTML(challenge.title) + '"><span class="open-label">View Challenge</span>' + PH.icon('arrow-right', 'ico-sm') + '</button></div>' +
                '</div>' +
              '</article>';
            }).join('') + '</div>'
          : PH.ui.empty('history', 'No finished challenges yet', 'Press Challenge complete or Challenge failed and it lands here with its cover, rules and tracker intact.')) +
        '';

      PH.hydrateIcons(el);
      el.querySelectorAll('[data-view-history]').forEach(function (btn) {
        btn.onclick = function () { PH.go('history/' + btn.dataset.viewHistory); };
      });
    },

    renderPage: function (el, id) {
      PH.pages.challenges.renderPage(el, id, { readOnly: true, history: true });
    },
  };
})();
