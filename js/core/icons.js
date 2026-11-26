/* PolyHex — custom icon set. One 24×24 grid, 1.6 stroke, rounded joins, hexagon brand motif. */
(function () {
  'use strict';
  const PH = (window.PH = window.PH || {});

  const paths = {
    home: '<path d="M12 3 20 7.5v9L12 21 4 16.5v-9z"/><path d="M9.5 21v-5.5h5V21"/>',
    flag: '<path d="M6 21V3.8"/><path d="M6 4h11.5l-2.4 3.8 2.4 3.8H6"/>',
    note: '<path d="M6.5 3.5H13l5 5v12H6.5z"/><path d="M13 3.5v5h5"/><path d="M9.5 12.5h5.5M9.5 16h3.5"/>',
    calendar: '<rect x="3.5" y="5" width="17" height="15.5" rx="2.5"/><path d="M3.5 10h17M8 3.5V7M16 3.5V7"/><path d="M7.5 13.5h2M11 13.5h2M14.5 13.5h2M7.5 17h2M11 17h2"/>',
    analysis: '<path d="M12 3 20 7.5v9L12 21 4 16.5v-9z"/><path d="M8.5 16V12M12 16V8.5M15.5 16v-2.8"/>',
    wallet: '<rect x="3.5" y="6.5" width="17" height="12.5" rx="2.5"/><path d="M3.5 10.5h17"/><circle cx="16.5" cy="15" r="1.1"/>',
    settings: '<path d="M12 3.2 19.6 7.6v8.8L12 20.8 4.4 16.4V7.6z"/><circle cx="12" cy="12" r="3.1"/>',
    gear: '<circle cx="12" cy="12" r="3"/><path d="M12 2.8v2.6M12 18.6v2.6M2.8 12h2.6M18.6 12h2.6M5.5 5.5l1.8 1.8M16.7 16.7l1.8 1.8M18.5 5.5l-1.8 1.8M7.3 16.7l-1.8 1.8"/>',
    logout: '<path d="M13.5 3.8H6.2v16.4h7.3"/><path d="M10 12h10"/><path d="M16.6 8.4 20.2 12l-3.6 3.6"/>',
    search: '<circle cx="10.8" cy="10.8" r="6.3"/><path d="M15.4 15.4 20 20"/>',
    bell: '<path d="M6.5 16.5V11a5.5 5.5 0 0 1 11 0v5.5z"/><path d="M4.8 16.5h14.4M9.8 19.4a2.3 2.3 0 0 0 4.4 0"/>',
    pencil: '<path d="M4 20l.8-4.3L16 4.5l3.5 3.5L8.2 19.2z"/><path d="M14.2 6.4l3.4 3.4"/>',
    plus: '<path d="M12 5v14M5 12h14"/>',
    minus: '<path d="M5 12h14"/>',
    check: '<path d="M5 12.6 9.4 17 19 7"/>',
    close: '<path d="M6.2 6.2 17.8 17.8M17.8 6.2 6.2 17.8"/>',
    'arrow-right': '<path d="M4 12h15"/><path d="M13 6l6 6-6 6"/>',
    'arrow-left': '<path d="M20 12H5"/><path d="M11 6l-6 6 6 6"/>',
    undo: '<path d="M9 7 4.5 11.5 9 16"/><path d="M4.5 11.5H14a5 5 0 0 1 0 10h-2"/>',
    redo: '<path d="M15 7l4.5 4.5L15 16"/><path d="M19.5 11.5H10a5 5 0 0 0 0 10h2"/>',
    'arrow-up-right': '<path d="M7 17 17.4 6.6"/><path d="M8.4 6.6h9v9"/>',
    'chevron-down': '<path d="M6.5 9.3 12 14.8l5.5-5.5"/>',
    'chevron-right': '<path d="M9.3 6.5 14.8 12l-5.5 5.5"/>',
    'chevron-left': '<path d="M14.7 6.5 9.2 12l5.5 5.5"/>',
    history: '<path d="M4.2 12a7.8 7.8 0 1 0 2.4-5.6"/><path d="M4 4.6V9h4.4"/><path d="M12 8.2v4.3l2.9 1.7"/>',
    clock: '<circle cx="12" cy="12" r="8.3"/><path d="M12 7.4V12l3.2 1.9"/>',
    flame: '<path d="M12 21c3.7 0 6.2-2.4 6.2-5.6 0-4.4-4.6-5.9-3.7-10.9-2.9 1.7-5.6 4.2-5.6 7.5 0 1.3.4 2.1 1 2.8-1.3-.4-2.1-1.6-2.1-3-1.3 1.5-2.1 3.3-2.1 4.7C5.7 19.2 8.3 21 12 21z"/>',
    target: '<circle cx="12" cy="12" r="8.2"/><circle cx="12" cy="12" r="4.4"/><circle cx="12" cy="12" r="1"/>',
    folder: '<path d="M3.5 7.4h6.1l1.9 2.1h9v10.1h-17z"/>',
    'folder-plus': '<path d="M3.5 7.4h6.1l1.9 2.1h9v10.1h-17z"/><path d="M12 12.5v5M9.5 15h5"/>',
    'note-plus': '<path d="M6.5 3.5H13l5 5v12H6.5z"/><path d="M13 3.5v5h5"/><path d="M9.5 15.5h5M12 13v5"/>',
    sort: '<path d="M4 7h10M4 12h7M4 17h4"/><path d="M17 7v11M14 15l3 3 3-3"/>',
    expand: '<path d="M9.5 4H4v5.5M14.5 4H20v5.5M14.5 20H20v-5.5M9.5 20H4v-5.5"/>',
    layout: '<rect x="3.5" y="4.5" width="17" height="15" rx="2.2"/><path d="M9.8 4.5v15"/>',
    mind: '<circle cx="12" cy="9.6" r="6.1"/><path d="M9.3 14.3c0 2.9 1 4.8 2.7 6.2"/><path d="M15 9h-3.2L10.2 11.4h3.3L11.8 14"/>',
    body: '<circle cx="12" cy="4.5" r="2.2"/><path d="M12 7.3v7.3M7.6 9.2 12 7.9l4.4 1.3M12 14.6 9 21M12 14.6 15 21"/>',
    soul: '<path d="M12 20.2s-7.2-4.5-7.2-9.6A3.9 3.9 0 0 1 12 7.9a3.9 3.9 0 0 1 7.2 2.7c0 5.1-7.2 9.6-7.2 9.6z"/>',
    rules: '<rect x="3.8" y="5" width="3.4" height="3.4" rx=".8"/><rect x="3.8" y="10.3" width="3.4" height="3.4" rx=".8"/><rect x="3.8" y="15.6" width="3.4" height="3.4" rx=".8"/><path d="M10.4 6.7H20M10.4 12H20M10.4 17.3h6.6"/>',
    heart: '<path d="M12 20.2s-7.2-4.5-7.2-9.6A3.9 3.9 0 0 1 12 7.9a3.9 3.9 0 0 1 7.2 2.7c0 5.1-7.2 9.6-7.2 9.6z"/>',
    journal: '<path d="M5.2 4.5h9.3A3 3 0 0 1 17.5 7.5v12H7.4a2.2 2.2 0 0 1-2.2-2.2z"/><path d="M5.2 17.3h12.3"/><path d="M8.8 8.4h5.2"/>',
    mood: '<circle cx="12" cy="12" r="8.2"/><path d="M8.6 14.1c.8 1.2 2 1.9 3.4 1.9s2.6-.7 3.4-1.9"/><path d="M9.4 9.6h.01M14.6 9.6h.01"/>',
    timer: '<circle cx="12" cy="13.4" r="7.1"/><path d="M12 9.8v4l2.4 1.5M9.4 2.5h5.2M12 2.5v3.4"/>',
    grid: '<rect x="3.6" y="3.6" width="7" height="7" rx="1.6"/><rect x="13.4" y="3.6" width="7" height="7" rx="1.6"/><rect x="3.6" y="13.4" width="7" height="7" rx="1.6"/><rect x="13.4" y="13.4" width="7" height="7" rx="1.6"/>',
    menu: '<path d="M4 7h16M4 12h16M4 17h16"/>',
    modules: '<rect x="3.6" y="3.6" width="7" height="7" rx="1.6"/><rect x="13.4" y="3.6" width="7" height="7" rx="1.6"/><rect x="3.6" y="13.4" width="7" height="7" rx="1.6"/><path d="M16.9 13.4v7M13.4 16.9h7"/>',
    capture: '<path d="M4.2 19.8l.7-3.7L14.6 6.4l3 3L7.9 19.1z"/><path d="M13 8l3 3"/><path d="M17.8 2.7l.6 1.7 1.7.6-1.7.6-.6 1.7-.6-1.7-1.7-.6 1.7-.6z"/>',
    trash: '<path d="M4.6 7h14.8M9.2 7V4.4h5.6V7M6.4 7l.9 12.5h9.4L17.6 7"/><path d="M10.2 10.6v5.8M13.8 10.6v5.8"/>',
    upload: '<path d="M12 16.4V4.6"/><path d="M7.6 9 12 4.6 16.4 9"/><path d="M4.5 15.4v4.1h15v-4.1"/>',
    image: '<rect x="3.5" y="4.5" width="17" height="15" rx="2.2"/><circle cx="9" cy="9.6" r="1.5"/><path d="M4.2 16.8 9.4 12l3.4 3.2 2.7-2.4 4.3 4"/>',
    link: '<path d="M10.4 13.6a4 4 0 0 0 5.7 0l2.3-2.3a4 4 0 0 0-5.7-5.7l-1.2 1.2"/><path d="M13.6 10.4a4 4 0 0 0-5.7 0l-2.3 2.3a4 4 0 0 0 5.7 5.7l1.2-1.2"/>',
    eye: '<path d="M2.8 12S6.6 5.9 12 5.9 21.2 12 21.2 12 17.4 18.1 12 18.1 2.8 12 2.8 12z"/><circle cx="12" cy="12" r="2.8"/>',
    list: '<path d="M8.5 6.5H20M8.5 12H20M8.5 17.5H20"/><path d="M4.4 6.5h.01M4.4 12h.01M4.4 17.5h.01"/>',
    lock: '<rect x="5" y="10.2" width="14" height="10.3" rx="2.2"/><path d="M8.2 10.2V7.6a3.8 3.8 0 0 1 7.6 0v2.6"/>',
    more: '<circle cx="5.5" cy="12" r="1"/><circle cx="12" cy="12" r="1"/><circle cx="18.5" cy="12" r="1"/>',
    download: '<path d="M12 4.6v11.8"/><path d="M7.6 12l4.4 4.4 4.4-4.4"/><path d="M4.5 19.4h15"/>',
    external: '<path d="M13.4 4.5H20v6.6"/><path d="M20 4.5 11 13.5"/><path d="M18 14.4v4.1a1.5 1.5 0 0 1-1.5 1.5H5.5A1.5 1.5 0 0 1 4 18.5V7.5A1.5 1.5 0 0 1 5.5 6h4.1"/>',
    refresh: '<path d="M20 12a8 8 0 1 1-2.4-5.7"/><path d="M20 4.6V10h-5.4"/>',
    play: '<path d="M8 5.4 18.4 12 8 18.6z"/>',
    pause: '<path d="M9 5.5v13M15 5.5v13"/>',
    stop: '<rect x="6" y="6" width="12" height="12" rx="1.6"/>',
    quote: '<path d="M9.6 6.5c-2.9.7-4.6 2.9-4.6 5.7V18h5.6v-5.9H7.7c0-1.9.9-3.1 2.6-3.6z"/><path d="M19.5 6.5c-2.9.7-4.6 2.9-4.6 5.7V18h5.6v-5.9h-2.9c0-1.9.9-3.1 2.6-3.6z"/>',
    sparkle: '<path d="M12 3.4l1.7 4.9 4.9 1.7-4.9 1.7L12 16.6l-1.7-4.9-4.9-1.7 4.9-1.7z"/><path d="M18.4 15.4l.8 2.2 2.2.8-2.2.8-.8 2.2-.8-2.2-2.2-.8 2.2-.8z"/>',
    book: '<path d="M4.5 5.2h5.4a2.1 2.1 0 0 1 2.1 2.1v12a2.1 2.1 0 0 0-2.1-2.1H4.5z"/><path d="M19.5 5.2h-5.4a2.1 2.1 0 0 0-2.1 2.1v12a2.1 2.1 0 0 1 2.1-2.1h5.4z"/>',
    tag: '<path d="M4 4.6h7.4L20 13.2l-6.8 6.8L4.6 12z"/><circle cx="8.5" cy="9" r="1.2"/>',
    users: '<circle cx="9" cy="8.5" r="3.2"/><path d="M3.5 19.4c.5-3.1 2.7-4.9 5.5-4.9s5 1.8 5.5 4.9"/><path d="M15.4 5.8a3 3 0 0 1 0 5.7M16.4 14.8c2.2.4 3.7 2.1 4.1 4.6"/>',
    warning: '<path d="M12 4.2 21 19.6H3z"/><path d="M12 9.6v4.1M12 16.7h.01"/>',
    info: '<circle cx="12" cy="12" r="8.3"/><path d="M12 11v5.2M12 8h.01"/>',
    dice: '<rect x="4" y="4" width="16" height="16" rx="3"/><circle cx="9" cy="9" r="1"/><circle cx="15" cy="15" r="1"/><circle cx="15" cy="9" r="1"/><circle cx="9" cy="15" r="1"/>',
    bookmark: '<path d="M6.4 4.5h11.2v15.4L12 15.7l-5.6 4.2z"/>',
    filter: '<path d="M3.8 5.5h16.4l-6.4 7.4v6.1l-3.6 1.5v-7.6z"/>',
    'check-circle': '<circle cx="12" cy="12" r="8.3"/><path d="M8.4 12.3 11 14.9l4.6-5.1"/>',
    'x-circle': '<circle cx="12" cy="12" r="8.3"/><path d="M9.4 9.4l5.2 5.2M14.6 9.4l-5.2 5.2"/>',
    circle: '<circle cx="12" cy="12" r="7.4"/>',
    dot: '<circle cx="12" cy="12" r="2.4"/>',
    command: '<path d="M9 4.5a2.2 2.2 0 1 1-2.2 2.2H9zM15 4.5a2.2 2.2 0 1 0 2.2 2.2H15zM9 19.5a2.2 2.2 0 1 0-2.2-2.2H9zM15 19.5a2.2 2.2 0 1 1 2.2-2.2H15z"/><path d="M9 6.7v10.6M15 6.7v10.6M6.8 9h10.4M6.8 15h10.4"/>',
    hex: '<path d="M12 3 20 7.5v9L12 21 4 16.5v-9z"/>',
  };

  function icon(name, cls, size) {
    const body = paths[name] || paths.circle;
    const classes = 'ico' + (cls ? ' ' + cls : '');
    const dim = size ? ' style="width:' + size + 'px;height:' + size + 'px"' : '';
    return '<svg class="' + classes + '" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"' + dim + '>' + body + '</svg>';
  }

  function fillIcon(name, cls) {
    const body = paths[name] || paths.heart;
    return '<svg class="ico' + (cls ? ' ' + cls : '') + '" viewBox="0 0 24 24" fill="currentColor" stroke="currentColor" stroke-width="1.2" stroke-linejoin="round" aria-hidden="true">' + body + '</svg>';
  }

  function brandMark() {
    return '<svg viewBox="0 0 40 40" fill="none" aria-hidden="true">' +
      '<path d="M20 2.6 35.5 11.3v17.4L20 37.4 4.5 28.7V11.3z" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"/>' +
      '<path d="M20 11.4 27.6 15.7v8.6L20 28.6l-7.6-4.3v-8.6z" fill="currentColor"/>' +
      '</svg>';
  }

  /** Replace every [data-icon] / [data-brand-mark] placeholder inside a root element. */
  function hydrate(root) {
    const scope = root || document;
    scope.querySelectorAll('[data-icon]').forEach(function (el) {
      el.innerHTML = icon(el.getAttribute('data-icon'), el.getAttribute('data-icon-class') || '');
    });
    scope.querySelectorAll('[data-brand-mark]').forEach(function (el) { el.innerHTML = brandMark(); });
  }

  PH.icons = paths;
  PH.icon = icon;
  PH.fillIcon = fillIcon;
  PH.brandMark = brandMark;
  PH.hydrateIcons = hydrate;
})();
