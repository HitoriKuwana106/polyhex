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
          '<div class="head-actions"><button class="btn outline" data-back-home>' + PH.icon('chevron-left', 'ico-sm') + 'Home</button></div>' +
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
              return '<article class="history-card">' +
                '<div class="history-cover">' + (cover ? '<img src="' + cover + '" alt="" style="object-position:' + coverX + '% ' + coverY + '%;transform:translate(' + coverTranslateX + '%,' + coverTranslateY + '%) scale(' + coverZoom + ');transform-origin:center">' : '<div class="cover-fallback">' + PH.icon('history') + '</div>') + '</div>' +
                '<div class="history-main">' +
                  '<h3>' + U.escapeHTML(challenge.title) + '</h3>' +
                  '<div class="flex wrap" style="gap:6px">' +
                    '<span class="badge ' + (challenge.status === 'completed' ? 'success' : challenge.status === 'failed' ? 'danger' : '') + '">' + status + '</span>' +
                    '<span class="badge">' + PH.store.TYPE_LABELS[challenge.type] + '</span>' +
                    '<span class="tiny muted">' + U.fmtDate(U.dateKey(new Date(challenge.start)), 'month-day-year') + ' → ' + U.fmtDate(U.dateKey(new Date(challenge.end)), 'month-day-year') + '</span>' +
                  '</div>' +
                  (challenge.reason ? '<div class="tiny muted">' + U.escapeHTML(challenge.reason) + '</div>' : '') +
                '</div>' +
                '<div class="history-actions"><button class="btn outline" data-view-history="' + challenge.id + '">View Challenge ' + PH.icon('arrow-right', 'ico-sm') + '</button></div>' +
              '</article>';
            }).join('') + '</div>'
          : PH.ui.empty('history', 'No finished challenges yet', 'Press Challenge complete or Challenge failed and it lands here with its cover, rules and tracker intact.')) +
        '';

      PH.hydrateIcons(el);
      el.querySelector('[data-back-home]').onclick = function () { PH.go('home'); };
      el.querySelectorAll('[data-view-history]').forEach(function (btn) {
        btn.onclick = function () { PH.go('history/' + btn.dataset.viewHistory); };
      });
    },

    renderPage: function (el, id) {
      PH.pages.challenges.renderPage(el, id, { readOnly: true, history: true });
    },
  };
})();
