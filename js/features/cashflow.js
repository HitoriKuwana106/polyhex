/* PolyHex — Cash Flow. Shown in the sidebar, opens a coming-soon page until it is specified. */
(function () {
  'use strict';
  const PH = (window.PH = window.PH || {});
  PH.pages = PH.pages || {};

  PH.pages.cashflow = {
    render: function (el) {
      el.innerHTML =
        PH.ui.storageBanner() +
        '<div class="page-head"><div class="grow"><h1 class="page-title">Cash <span class="accent-word">Flow</span></h1>' +
        '<p class="page-sub">Money is a habit too. This page is planned, not built.</p></div></div>' +
        '<section class="card soon">' +
          '<span class="mark">' + PH.icon('wallet', 'ico-lg') + '</span>' +
          '<h1>Coming soon</h1>' +
          '<p>Cash Flow will track what comes in, what goes out and what it costs you to keep the lights on. It is deliberately not specified yet, so nothing here pretends to work.</p>' +
          '<div class="flex wrap" style="justify-content:center;gap:8px">' +
            '<button class="btn outline" data-soon-home>Back to Home</button>' +
            '<button class="btn primary" data-soon-settings>Open Settings</button>' +
          '</div>' +
        '</section>';
      PH.hydrateIcons(el);
      el.querySelector('[data-soon-home]').onclick = function () { PH.go('home'); };
      el.querySelector('[data-soon-settings]').onclick = function () { PH.settings.openSettings(); };
    },
  };
})();
