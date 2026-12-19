/* PolyHex — shell, routing, header, search, notifications and the local session. */
(function () {
  'use strict';
  const PH = (window.PH = window.PH || {});
  const U = PH.util;

  let currentRoute = { name: 'home', id: null, anchor: null };
  /* Every full route render bumps this. A page that finishes slow async work
     (Poly Notes reads the vault) compares its token and never paints over the
     route the user has already moved to. */
  let routeEpoch = 0;
  let lastInteraction = Date.now();
  let activityTimer = null;
  let clockTimer = null;
  let reminderTimer = null;
  const firedReminders = new Set();

  const ROUTES = ['home', 'challenges', 'notes', 'calendar', 'analysis', 'cashflow', 'challenge', 'history'];

  function parseHash() {
    const raw = String(location.hash || '').replace(/^#\/?/, '');
    const [pathPart, anchor] = raw.split('#');
    const parts = (pathPart || 'home').split('/').filter(Boolean);
    let name = parts[0] || 'home';
    if (ROUTES.indexOf(name) === -1) name = 'home';
    return { name: name, id: parts[1] || null, anchor: anchor || null };
  }

  function go(route, anchor) {
    const hash = '#/' + route + (anchor ? '#' + anchor : '');
    if (location.hash === hash) renderRoute();
    else location.hash = hash;
  }

  /* ------------------------------- session UI ------------------------------- */
  const GENDER_GLYPHS = {
    male: '<svg viewBox="0 0 24 36" aria-hidden="true"><circle cx="12" cy="4" r="3.1"/><path d="M8.1 9.2h7.8l3.6 6.2-2.7 1.4-.9-1.7V21H8.1v-5.9l-.9 1.7-2.7-1.4 3.6-6.2Z"/><path d="M8.7 21.6h2.9v11H8.7zM12.5 21.6h2.9v11h-2.9z"/></svg>',
    female: '<svg viewBox="0 0 24 36" aria-hidden="true"><circle cx="12" cy="4" r="3"/><path d="M9.1 9h5.8l2.6 4.3-1.9 1-1.3-1.8 1 4.1-1.3 4h-3.9l-1.3-4 1-4.1-1.3 1.8-1.9-1L9.1 9Z"/><path d="M9.7 21.4h2.1v11H9.7zM12.2 21.4h2.1v11h-2.1z"/></svg>',
  };

  function genderOption(value, label, note) {
    return '<button type="button" class="gender-option" role="radio" data-gender="' + value + '" aria-checked="false">' +
      '<span class="gender-glyph">' + (GENDER_GLYPHS[value] || '') + '</span>' +
      '<span class="gender-name">' + label + '</span>' +
      '<span class="gender-note">' + note + '</span>' +
    '</button>';
  }

  function bindGenderPick(root, selected) {
    root.querySelectorAll('.gender-option').forEach(function (button) {
      button.setAttribute('aria-checked', String(button.dataset.gender === selected));
      button.onclick = function () {
        root.querySelectorAll('.gender-option').forEach(function (other) {
          other.setAttribute('aria-checked', String(other === button));
        });
      };
    });
  }

  function showWelcome() {
    const app = document.getElementById('app');
    const welcome = document.getElementById('welcome');
    app.hidden = true;
    welcome.hidden = false;
    const profiles = PH.store.profiles();
    welcome.innerHTML =
      '<div class="welcome-card">' +
        '<div class="welcome-brand"><span class="brand-mark" data-brand-mark></span><div><div class="brand-name">PolyHex</div><div class="brand-sub">Build better habits</div></div></div>' +
        '<h1>Build better habits.</h1>' +
        '<p>A calm workspace for challenges, journals, notes and the numbers behind your days. Monochrome until you choose a colour.</p>' +
        '<div class="field mt-4"><label for="welcome-name">What should we call you?</label>' +
          '<input class="input" id="welcome-name" maxlength="40" placeholder="Your name" autocomplete="off" autofocus></div>' +
        '<div class="field mt-3"><label>Gender</label>' +
          '<div class="gender-pick" role="radiogroup" aria-label="Gender">' +
            genderOption('male', 'Male', 'Broader frame') +
            genderOption('female', 'Female', 'Slimmer frame') +
          '</div>' +
          '<p class="hint">Changes the hologram body on Analysis. Everything else stays the same.</p>' +
        '</div>' +
        '<button class="btn primary block lg" data-create-workspace>Enter your workspace</button>' +
        (profiles.length
          ? '<div class="profile-list">' + profiles.map(function (profile) {
              const account = (function () { try { return JSON.parse(localStorage.getItem('polyhex.account.v1.' + profile.id) || 'null'); } catch (e) { return null; } })();
              const challenges = account ? (account.challenges || []).length : 0;
              return '<button class="profile-pick" data-profile="' + profile.id + '">' +
                '<span class="avatar">' + U.escapeHTML(U.initials(profile.name)) + '</span>' +
                '<span class="grow">' + U.escapeHTML(profile.name) + '<span class="tiny">' + challenges + ' challenges on record</span></span>' +
                PH.icon('chevron-right', 'ico-sm') +
              '</button>';
            }).join('') + '</div>'
          : '') +
        '<p class="welcome-foot">This build keeps each workspace in this browser. Notes, journals and archives are written as real files to the folder you choose. No account server is involved, and nothing is uploaded.</p>' +
      '</div>';
    PH.hydrateIcons(welcome);

    const nameInput = welcome.querySelector('#welcome-name');
    bindGenderPick(welcome, null);
    const create = function () {
      const name = nameInput.value.trim();
      if (!name) { nameInput.focus(); PH.ui.toast('Add a name for this workspace.', 'err'); return; }
      const chosen = welcome.querySelector('.gender-option[aria-checked="true"]');
      if (!chosen) { PH.ui.toast('Choose a body model.', 'err'); return; }
      PH.store.createProfile(name, null, chosen.dataset.gender);
      location.reload();
    };
    welcome.querySelector('[data-create-workspace]').onclick = create;
    nameInput.addEventListener('keydown', function (event) { if (event.key === 'Enter') create(); });
    welcome.querySelectorAll('[data-profile]').forEach(function (btn) {
      btn.onclick = function () { PH.store.signIn(btn.dataset.profile); location.reload(); };
    });
  }

  function renderProfileChip() {
    const profile = PH.state.profile || {};
    const avatar = document.getElementById('profile-avatar');
    const name = document.getElementById('profile-name');
    if (avatar) {
      const image = PH.media.src(profile.avatarImageId);
      avatar.innerHTML = image ? '<img src="' + image + '" alt="">' : U.escapeHTML(U.initials(profile.name));
    }
    if (name) name.textContent = profile.name || 'You';
  }

  function openProfileModal() {
    const profile = PH.state.profile || {};
    const image = PH.media.src(profile.avatarImageId);
    PH.ui.openModal({
      title: 'Profile',
      subtitle: 'This profile lives on this browser. Its data is yours to export.',
      body:
        '<div class="flex" style="gap:14px;margin-bottom:16px">' +
          '<span class="avatar" id="profile-modal-avatar" style="width:56px;height:56px;font-size:22px">' + (image ? '<img src="' + image + '" alt="">' : U.escapeHTML(U.initials(profile.name))) + '</span>' +
          '<div><strong>' + U.escapeHTML(profile.name) + '</strong><p class="tiny muted mt-1">' + (PH.store.historyChallenges().length) + ' finished challenges · ' + (PH.state.journals || []).length + ' journals</p></div>' +
        '</div>' +
        '<div class="field"><label for="profile-name-input">Name</label><input class="input" id="profile-name-input" value="' + U.escapeHTML(profile.name) + '" maxlength="40"></div>' +
        '<div class="field"><label>Gender</label><div class="gender-pick" data-profile-gender role="radiogroup" aria-label="Gender">' +
          genderOption('male', 'Male', 'Broader frame') +
          genderOption('female', 'Female', 'Slimmer frame') +
        '</div></div>' +
        '<div class="field"><label for="profile-avatar-file">Avatar</label><input type="file" id="profile-avatar-file" accept="image/*" class="input" style="padding:7px"></div>' +
        '<p class="hint">Log out returns to the welcome screen. Nothing is deleted.</p>',
      actions: [
        { label: 'Log out', kind: 'ghost', onClick: async function () {
          const confirmed = await PH.ui.confirm({ title: 'Log out of this workspace?', message: 'Your data stays on this device. You can continue as ' + profile.name + ' any time.', confirmLabel: 'Log out' });
          if (!confirmed) return false;
          PH.store.signOut();
          location.reload();
        } },
        { label: 'Save profile', kind: 'primary', onClick: async function (el) {
          const name = el.querySelector('#profile-name-input').value.trim();
          if (!name) { PH.ui.toast('Name cannot be empty.', 'err'); return false; }
          const chosen = el.querySelector('[data-profile-gender] .gender-option[aria-checked="true"]');
          const gender = chosen ? chosen.dataset.gender : (profile.gender || 'male');
          const file = el.querySelector('#profile-avatar-file').files[0];
          let avatarImageId = profile.avatarImageId;
          if (file) avatarImageId = (await PH.media.put(file)).id;
          PH.store.updateProfile({ name: name, gender: gender, avatarImageId: avatarImageId });
          renderProfileChip();
          PH.refresh();
          PH.ui.toast('Profile saved', 'ok');
        } },
      ],
      onMount: function (el) {
        bindGenderPick(el.querySelector('[data-profile-gender]'), profile.gender === 'female' ? 'female' : 'male');
        el.querySelector('#profile-avatar-file').addEventListener('change', async function (event) {
          const file = event.target.files[0];
          if (!file) return;
          const media = await PH.media.put(file);
          const target = el.querySelector('#profile-modal-avatar');
          if (target) target.innerHTML = '<img src="' + media.dataUrl + '" alt="">';
        });
      },
    });
  }

  /* --------------------------------- topbar -------------------------------- */
  function ongoingCount() {
    return PH.store.activeChallenges().length;
  }

  /* One running challenge shows its name; several show how many. */
  function challengeLabel() {
    const active = PH.store.activeChallenges();
    if (!active.length) return 'No active challenges';
    if (active.length === 1) return active[0].title;
    return active.length + ' ongoing challenges';
  }

  function challengePill() {
    const active = PH.store.activeChallenges();
    const label = challengeLabel();
    return '<button class="pill ' + (active.length ? '' : 'none') + '" data-top="pill" title="' + U.escapeHTML(label) + '">' +
      '<span class="dot ' + (active.length ? 'green' : '') + '"></span>' +
      '<span class="pill-label">' + U.escapeHTML(label) + '</span>' +
    '</button>';
  }

  function topbarHtml(route) {
    const showChallengeHeader = ['challenges', 'challenge', 'history'].indexOf(route.name) !== -1;
    const count = ongoingCount();
    const unread = PH.store.notifications().some(function (item) { return item.unread; });
    let left = '';
    /* On a phone the sidebar is a bottom bar, so the profile lives in the
       top-left corner of every page. It is display:none on desktop. */
    {
      const profile = PH.state.profile || {};
      const image = PH.media.src(profile.avatarImageId);
      left += '<button class="profile-chip topbar-profile" data-top="profile" aria-label="Open your profile">' +
        '<span class="avatar">' + (image ? '<img src="' + image + '" alt="">' : U.escapeHTML(U.initials(profile.name))) + '</span>' +
      '</button>';
    }
    if (showChallengeHeader) {
      /* On the history page this button becomes the way back to Challenges —
         there is no Home button on that page any more. */
      const onHistory = route.name === 'history';
      left += '<button class="btn outline sm" data-top="history">' + PH.icon(onHistory ? 'flag' : 'history', 'ico-sm') + '<span class="msg-mobile-hidden">' + (onHistory ? 'Challenges' : 'Challenge History') + '</span></button>';
      left += challengePill();
    }
    if (route.name === 'calendar') {
      /* No clock here: the phone status bar already has the time, and the
         pill needs the room to show which challenge is running. */
      left += challengePill();
    }
    return '<div class="topbar-left">' + left + '</div>' +
      '<div class="topbar-right">' +
        '<label class="search">' + PH.icon('search') + '<input id="global-search" readonly placeholder="Search…" aria-label="Search PolyHex" /></label>' +
        '<button class="icon-btn ' + (unread ? 'has-dot' : '') + '" data-top="bell" aria-label="Notifications">' + PH.icon('bell') + '</button>' +
        '<button class="icon-btn" data-top="gear" aria-label="Page settings">' + PH.icon('gear') + '</button>' +
      '</div>';
  }

  function bindTopbar(route) {
    const topbar = document.getElementById('topbar');
    const profileButton = topbar.querySelector('[data-top="profile"]');
    if (profileButton) profileButton.onclick = openProfileModal;
    topbar.querySelector('[data-top="history"]') &&
      (topbar.querySelector('[data-top="history"]').onclick = function () {
        go(route.name === 'history' ? 'challenges' : 'history');
      });
    const pill = topbar.querySelector('[data-top="pill"]');
    if (pill) pill.onclick = function () {
      if (ongoingCount()) go('challenges');
      else {
        if (!PH.storage.state().ready) PH.settings.openStorageSetup();
        else PH.pages.challenges.openEditor(null);
      }
    };
    const search = topbar.querySelector('#global-search');
    if (search) {
      search.onclick = openSearchModal;
      search.onfocus = openSearchModal;
    }
    const searchLabel = topbar.querySelector('.search');
    if (searchLabel) searchLabel.onclick = openSearchModal;
    const bell = topbar.querySelector('[data-top="bell"]');
    if (bell) bell.onclick = function () { openNotifications(bell); };
    const gear = topbar.querySelector('[data-top="gear"]');
    if (gear) gear.onclick = function () {
      /* History is part of the Challenges page, so its gear offers the same
         challenge settings instead of dumping the user into customisation. */
      if (route.name === 'home') PH.settings.pageSettingsHome(gear, 'home');
      else if (route.name === 'challenges' || route.name === 'history') PH.settings.pageSettingsHome(gear, 'challenges');
      else if (route.name === 'analysis') PH.pages.analysis.pageSettings(gear);
      else PH.settings.openSettings();
    };
  }

  function openNotifications(anchor) {
    const items = PH.store.notifications();
    PH.ui.popover({
      anchor: anchor,
      html: '<h4>Notifications</h4>' +
        items.map(function (item) {
          return '<button class="pop-row" data-notif="' + U.escapeHTML(item.key) + '" data-route="' + U.escapeHTML(item.route) + '" style="width:100%;text-align:left;align-items:flex-start">' +
            '<span class="dot ' + (item.kind === 'streak' ? 'orange' : item.unread ? 'accent' : '') + '" style="margin-top:5px"></span>' +
            '<span style="flex:1"><strong style="font-weight:500;display:block">' + U.escapeHTML(item.title) + '</strong>' +
            '<span class="tiny muted">' + U.escapeHTML(item.body) + '</span></span></button>';
        }).join('') +
        '<div class="pop-foot"><button class="link-btn" data-notif-read>Mark all read</button></div>',
      onMount: function (pop) {
        pop.querySelectorAll('[data-notif]').forEach(function (btn) {
          btn.onclick = function () {
            PH.ui.closePopover();
            location.hash = '#/' + btn.dataset.route;
            if (location.hash === '#/' + btn.dataset.route) renderRoute();
          };
        });
        pop.querySelector('[data-notif-read]').onclick = function () {
          PH.store.markAlertsRead();
          PH.ui.closePopover();
          renderTopbar(currentRoute);
        };
      },
    });
  }

  /* -------------------------------- search --------------------------------- */
  function openSearchModal() {
    const results = [];
    results.push({ group: 'Pages', items: [
      { title: 'Home', meta: 'Dashboard and challenges', route: 'home' },
      { title: 'Challenges', meta: 'Start, track, finish', route: 'challenges' },
      { title: 'Poly Notes', meta: 'The vault and graph', route: 'notes' },
      { title: 'Calendar', meta: 'Journals and analysis', route: 'calendar' },
      { title: 'Analysis', meta: 'Mind, Body, Soul', route: 'analysis' },
      { title: 'Poly Cash', meta: 'Expenses, assets and savings', route: 'cashflow' },
    ] });
    const challenges = PH.state.challenges.map(function (challenge) {
      return {
        title: challenge.title,
        meta: PH.store.TYPE_LABELS[challenge.type] + ' · ' + (challenge.status === 'active' ? 'active' : challenge.status),
        route: 'challenge/' + challenge.id,
        kind: 'challenge',
      };
    });
    if (challenges.length) results.push({ group: 'Challenges', items: challenges });
    const notes = ((PH.state.notes || {}).index || []).slice(0, 40).map(function (note) {
      return { title: note.title, meta: note.path.replace('Poly Notes/', ''), route: 'notes', notePath: note.path, kind: 'note' };
    });
    if (notes.length) results.push({ group: 'Notes', items: notes });
    const journals = (PH.state.journals || []).slice(0, 20).map(function (journal) {
      return { title: journal.title || 'Journal', meta: U.fmtDate(journal.date, 'month-day-year'), route: 'calendar', journalDate: journal.date };
    });
    if (journals.length) results.push({ group: 'Journals', items: journals });
    const links = [];
    (PH.state.quickLinks || []).forEach(function (link) { links.push({ title: link.name, meta: U.hostOf(link.url), url: link.url }); });
    (PH.state.shortcutCategories || []).forEach(function (category) {
      category.links.forEach(function (link) { links.push({ title: link.name, meta: category.name, url: link.url }); });
    });
    if (links.length) results.push({ group: 'Shortcuts', items: links });

    const modal = PH.ui.openModal({
      title: 'Search',
      subtitle: 'Pages, challenges, notes, journals and shortcuts.',
      body: '<div class="field"><label for="search-all">Search PolyHex</label><input class="input" id="search-all" placeholder="Type to filter…" autofocus></div><div id="search-all-results"></div>',
      actions: [{ label: 'Close', kind: 'ghost' }],
      size: 'wide',
    });
    const input = modal.el.querySelector('#search-all');
    const list = modal.el.querySelector('#search-all-results');

    function render() {
      const query = input.value.trim().toLowerCase();
      let html = '';
      let total = 0;
      results.forEach(function (group) {
        const items = group.items.filter(function (item) {
          return !query || item.title.toLowerCase().indexOf(query) !== -1 || String(item.meta || '').toLowerCase().indexOf(query) !== -1;
        }).slice(0, 6);
        if (!items.length) return;
        total += items.length;
        html += '<div class="eyebrow" style="margin:12px 0 6px">' + group.group + '</div><div class="journal-list">' +
          items.map(function (item, index) {
            return '<button class="journal-row" data-result="' + group.group + ':' + index + '"><span class="jtitle">' + U.escapeHTML(item.title) + '</span>' +
              '<span class="jdate">' + U.escapeHTML(item.meta || '') + '</span></button>';
          }).join('') + '</div>';
        group.items.forEach(function (item) { item._visible = items.indexOf(item) !== -1; });
      });
      if (!html) html = '<p class="tiny muted mt-3">Nothing matches that.</p>';
      list.innerHTML = html;
      list.querySelectorAll('[data-result]').forEach(function (btn) {
        btn.onclick = function () {
          const value = btn.dataset.result;
          const groupName = value.slice(0, value.lastIndexOf(':'));
          const index = Number(value.slice(value.lastIndexOf(':') + 1));
          const group = results.find(function (g) { return g.group === groupName; });
          const filtered = group.items.filter(function (item) {
            return !query || item.title.toLowerCase().indexOf(query) !== -1 || String(item.meta || '').toLowerCase().indexOf(query) !== -1;
          });
          activate(filtered[index]);
        };
      });
    }

    function activate(item) {
      if (!item) return;
      modal.close();
      if (item.url) { PH.ui.openExternal(item.url); return; }
      if (item.notePath) {
        PH.state.notes.view = 'note';
        PH.state.notes.openPath = item.notePath;
        PH.store.saveNow();
        go('notes');
        return;
      }
      if (item.journalDate) {
        PH.pages.calendar.showMonth(new Date(item.journalDate + 'T00:00').getFullYear(), new Date(item.journalDate + 'T00:00').getMonth());
        go('calendar');
        setTimeout(function () { PH.pages.calendar.openDayModal(item.journalDate); }, 250);
        return;
      }
      if (item.route && item.route.indexOf('journals') === 0) { go('journal'); return; }
      if (item.route && item.route.indexOf('challenge/') === 0) { location.hash = '#/' + item.route; if (currentRoute.name === 'challenge') renderRoute(); return; }
      if (item.route) go(item.route);
    }

    input.addEventListener('input', render);
    render();
  }

  /* ------------------------------- scrolling -------------------------------- */
  function viewScroll() {
    const view = document.getElementById('view');
    return view ? view.scrollTop : 0;
  }

  function scrollToId(container, id, offset) {
    const target = container.querySelector('#' + id);
    if (!target) return;
    const top = target.getBoundingClientRect().top - container.getBoundingClientRect().top + container.scrollTop - (offset || 0);
    container.scrollTo({ top: Math.max(0, top), behavior: 'smooth' });
  }

  PH.scrollToId = scrollToId;

  /* ------------------------------- render ---------------------------------- */
  function renderTopbar(route) {
    const topbar = document.getElementById('topbar');
    topbar.innerHTML = topbarHtml(route);
    bindTopbar(route);
  }

  function teardownRoute(name) {
    if (name === 'analysis' && PH.pages.analysis) PH.pages.analysis.teardown();
    /* One timer only: the quote card stops everything when Home unmounts. */
    if (name === 'home' && PH.quoteRotate) PH.quoteRotate.destroy();
  }

  function renderRoute() {
    if (!PH.state.profile) return;
    routeEpoch += 1;
    PH.routeEpoch = routeEpoch;
    if (!document.getElementById('app').hidden) {
      const next = parseHash();
      if (next.name !== currentRoute.name) teardownRoute(currentRoute.name);
      currentRoute = next;
    }
    const route = currentRoute;
    const view = document.getElementById('view');
    const topbar = document.getElementById('topbar');

    document.querySelectorAll('.nav-item[data-route]').forEach(function (item) {
      const target = item.dataset.route;
      let active = false;
      if (target === 'home') active = route.name === 'home';
      else if (target === 'challenges') active = route.name === 'challenges' || route.name === 'challenge' || route.name === 'history';
      else active = route.name === target;
      item.classList.toggle('active', active);
      item.setAttribute('aria-current', active ? 'page' : 'false');
    });
    const navCount = document.getElementById('nav-challenge-count');
    if (navCount) navCount.textContent = ongoingCount() || '';

    if (route.name === 'notes') {
      topbar.hidden = true;
      view.classList.add('flush');
    } else {
      topbar.hidden = false;
      view.classList.remove('flush');
      renderTopbar(route);
    }

    view.innerHTML = '';
    switch (route.name) {
      case 'notes':
        PH.pages.notes.render(view);
        break;
      case 'calendar':
        PH.pages.calendar.render(view);
        break;
      case 'analysis':
        PH.pages.analysis.render(view);
        break;
      case 'cashflow':
        PH.pages.cashflow.render(view);
        break;
      case 'history':
        if (route.id) PH.pages.history.renderPage(view, route.id);
        else PH.pages.history.render(view);
        break;
      case 'challenge':
        PH.pages.challenges.renderPage(view, route.id);
        break;
      case 'challenges':
        PH.pages.challenges.render(view);
        break;
      case 'home':
      default:
        PH.pages.home.render(view);
        break;
    }

    if (route.anchor) {
      setTimeout(function () { scrollToId(view, route.anchor, 12); }, 60);
    } else {
      view.scrollTop = 0;
    }
  }

  function refresh() {
    if (!PH.state.profile) return;
    const scrollTop = viewScroll();
    renderRoute();
    if (currentRoute.name !== 'notes') {
      const view = document.getElementById('view');
      if (view) view.scrollTop = scrollTop;
    }
  }

  /* ------------------------------- activity -------------------------------- */
  function startActivity() {
    clearInterval(activityTimer);
    activityTimer = setInterval(function () {
      if (document.visibilityState !== 'visible') return;
      if (Date.now() - lastInteraction > 120000) return;
      PH.store.addActiveSeconds(10);
    }, 10000);
    ['pointerdown', 'keydown', 'wheel', 'touchstart'].forEach(function (eventName) {
      window.addEventListener(eventName, function () { lastInteraction = Date.now(); }, { passive: true });
    });
    clearInterval(clockTimer);
    clockTimer = setInterval(function () {
      document.querySelectorAll('[data-live-clock]').forEach(function (node) { node.textContent = U.clockLabel(new Date()); });
    }, 15000);
    clearInterval(reminderTimer);
    reminderTimer = setInterval(checkReminderNotifications, 60000);
  }

  function checkReminderNotifications() {
    if (!PH.state.reminders) return;
    /* Native builds hand their reminders to the system alarm clock (see
       PH.push.syncNative), so this timer would only deliver them twice. */
    if (PH.native && PH.native.isNative()) return;
    if (!('Notification' in window) || Notification.permission !== 'granted') return;
    const now = new Date();
    PH.state.reminders.forEach(function (reminder) {
      if (!reminder.notify) return;
      const todayKey = U.dateKey(now);
      let due = null;
      const base = reminder.date;
      if (!base) return;
      const dueForDate = function (dateKey) {
        const [hours, minutes] = String(reminder.time || '09:00').split(':').map(Number);
        return new Date(dateKey + 'T' + U.pad(hours) + ':' + U.pad(minutes) + ':00');
      };
      if (base === todayKey) due = dueForDate(todayKey);
      else if (reminder.repeat === 'daily' && base <= todayKey) due = dueForDate(todayKey);
      else if (reminder.repeat === 'weekly' && U.parseKey(base).getDay() === now.getDay() && base <= todayKey) due = dueForDate(todayKey);
      if (!due) return;
      const diff = now - due;
      const key = reminder.id + ':' + todayKey + ':' + reminder.time;
      if (diff >= 0 && diff < 90000 && !firedReminders.has(key)) {
        firedReminders.add(key);
        try {
          new Notification(reminder.title, { body: 'PolyHex reminder', tag: key });
        } catch (e) { /* notifications can be blocked */ }
      }
    });
  }

  /* --------------------------------- boot ---------------------------------- */
  function bootMessage(title, detail) {
    const el = document.getElementById('boot');
    if (!el) return;
    const t = el.querySelector('.boot-title');
    const d = document.getElementById('boot-sub');
    if (t && title) t.textContent = title;
    if (d && detail) d.textContent = detail;
  }

  function hideBoot() {
    const el = document.getElementById('boot');
    if (!el) return;
    el.classList.add('boot-done');
    setTimeout(function () { if (el.parentNode) el.parentNode.removeChild(el); }, 320);
  }

  async function boot() {
    document.getElementById('app').hidden = true;
    document.getElementById('welcome').hidden = true;
    PH.hydrateIcons(document);
    PH.theme.apply(null, null);

    await PH.media.hydrate();
    bootMessage(null, 'Connecting private storage…');
    await PH.storage.init();
    if (!PH.storage.state().ready) {
      /* Never hold the app hostage: it opens read-only with a retry banner. */
      bootMessage('Private storage is blocked', 'Opening in read-only mode…');
      await new Promise(function (resolve) { setTimeout(resolve, 700); });
    }
    // Files in Media/ are the durable copy; pull any the browser lost.
    await PH.media.hydrate();

    const session = PH.store.sessionId();
    const profile = PH.store.profiles().find(function (p) { return p.id === session; });
    if (!session || !profile) {
      showWelcome();
      hideBoot();
      return;
    }

    PH.store.load();
    /* The Data/ files are the durable copy of the account layer. A browser that
       cleared its store, or a phone that cut a save short, finds its challenges,
       habits and journal index here before anything draws them. */
    if (PH.data && PH.data.restore) {
      try { await PH.data.restore(); } catch (e) { /* the account layer still works */ }
    }
    /* Journals are files first: teach the cached list about every entry that is
       already on disk before anything draws it, so a fresh browser session does
       not look like the journals were wiped. */
    if (PH.editor && PH.editor.syncJournalsFromDisk) {
      try { await PH.editor.syncJournalsFromDisk(); } catch (e) { /* list falls back to the cache */ }
    }
    const savedWallpaper = PH.state.theme && PH.state.theme.wallpaper;
    if (savedWallpaper && savedWallpaper.kind === 'image' && !savedWallpaper.value && savedWallpaper.mediaId) {
      savedWallpaper.value = PH.media.src(savedWallpaper.mediaId) || '';
    }
    PH.theme.apply(PH.state.theme.accent, PH.state.theme.wallpaper);
    document.getElementById('app').hidden = false;
    document.getElementById('welcome').hidden = true;
    PH.store.touchToday();
    renderProfileChip();
    PH.scoring.refreshStreakNotice();
    PH.pages.challenges.reconcile();
    /* A timer left running when the app closed is saved up to its last
       heartbeat, never for the time it was not running. */
    if (PH.hours) { PH.hours.sweepTimers(); PH.hours.startHeartbeat(); }
    if (PH.data && PH.data.start) {
      try { await PH.data.start(); } catch (e) { console.error('Data files could not be started', e); }
    }
    renderRoute();
    hideBoot();
    startActivity();
    /* The profile and its reminders are loaded now, so the week of alarms could
       be written: they still fire when the app is closed. */
    if (PH.push && PH.push.syncNative) PH.push.syncNative();

    window.addEventListener('hashchange', function () { renderRoute(); });

    document.querySelectorAll('.nav-item[data-route]').forEach(function (item) {
      if (item.dataset.act) return;
      item.addEventListener('click', function () {
        const target = item.dataset.route;
        if (target === 'home') go('home');
        else go(target);
      });
    });
    document.querySelectorAll('.nav-item[data-act]').forEach(function (item) {
      const action = item.dataset.act;
      if (action === 'settings') item.onclick = function () { PH.settings.openSettings(); };
      if (action === 'logout') item.onclick = function () {
        PH.ui.confirm({ title: 'Log out of this workspace?', message: 'Your data stays on this device.', confirmLabel: 'Log out' }).then(function (ok) {
          if (!ok) return;
          PH.store.signOut();
          location.reload();
        });
      };
    });
    document.querySelectorAll('[data-route]').forEach(function (node) {
      if (node.classList.contains('nav-item') && !node.dataset.act) return;
      if (node.dataset.route === 'home' && node.classList.contains('brand')) {
        node.onclick = function () { go('home'); };
      }
    });
    document.getElementById('profile-chip').onclick = openProfileModal;

    document.addEventListener('keydown', function (event) {
      const meta = event.ctrlKey || event.metaKey;
      if (meta && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        if (document.getElementById('app').hidden) return;
        openSearchModal();
      }
      if (meta && event.shiftKey && event.key.toLowerCase() === 'n') {
        event.preventDefault();
        if (document.getElementById('app').hidden) return;
        PH.pages.notes.openDraft();
      }
    });

    let nativeSyncTimer = null;
    PH.store.subscribe(function () {
      const navCount = document.getElementById('nav-challenge-count');
      if (navCount) navCount.textContent = ongoingCount() || '';
      /* A new or edited reminder changes what the system should wake up for. */
      if (PH.native && PH.native.isNative() && PH.push && PH.push.syncNative) {
        clearTimeout(nativeSyncTimer);
        nativeSyncTimer = setTimeout(PH.push.syncNative, 4000);
      }
    });

    // keep the pill and the bell honest while the app stays open
    setInterval(function () {
      if (document.getElementById('app').hidden) return;
      const topbar = document.getElementById('topbar');
      if (!topbar || topbar.hidden) return;
      const pill = topbar.querySelector('[data-top="pill"]');
      if (pill) {
        const count = ongoingCount();
        pill.classList.toggle('none', !count);
        pill.innerHTML = '<span class="dot ' + (count ? 'green' : '') + '"></span>' +
          (count ? count + ' Ongoing Challenge' + (count === 1 ? '' : 's') : 'No active challenges');
      }
      const bell = topbar.querySelector('[data-top="bell"]');
      if (bell) {
        const unread = PH.store.notifications().some(function (item) { return item.unread; });
        bell.classList.toggle('has-dot', unread);
      }
    }, 30000);
  }

  PH.go = go;
  PH.refresh = refresh;

  /* Installable app: the browser fires this once, and Settings offers it. */
  let deferredInstall = null;
  PH.install = {
    available: function () { return !!deferredInstall; },
    prompt: async function () {
      if (!deferredInstall) return 'unavailable';
      deferredInstall.prompt();
      const choice = await deferredInstall.userChoice;
      deferredInstall = null;
      return (choice && choice.outcome) || 'dismissed';
    },
  };
  window.addEventListener('beforeinstallprompt', function (event) {
    event.preventDefault();
    deferredInstall = event;
  });

  /* Installable PWA: the offline shell is optional, never a reason to fail boot. */
  function registerWorker() {
    if (!('serviceWorker' in navigator)) return;
    if (location.protocol !== 'http:' && location.protocol !== 'https:') return;
    /* The Capacitor WebView serves https://localhost but cannot run a service
       worker, so the native build skips the offline shell entirely. */
    if (PH.native && PH.native.isNative()) return;
    /* A page that already had a worker is being updated, not installed for the
       first time; only that case is worth a reload. */
    const updating = !!navigator.serviceWorker.controller;
    let reloaded = false;
    navigator.serviceWorker.addEventListener('controllerchange', function () {
      if (!updating || reloaded) return;
      reloaded = true;
      location.reload();
    });
    /* updateViaCache: 'none' stops the browser answering the sw.js check from
       its own HTTP cache, which is why a phone could sit on an old build for
       a day after a deployment. */
    navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' })
      .then(function (registration) {
        const check = function () {
          registration.update().catch(function () { /* offline */ });
        };
        check();
        document.addEventListener('visibilitychange', function () {
          if (document.visibilityState === 'visible') check();
        });
        setInterval(check, 15 * 60 * 1000);
      })
      .catch(function (error) {
        console.warn('[polyhex] offline shell unavailable', error);
      });
  }

  document.addEventListener('DOMContentLoaded', function () {
    boot();
    window.addEventListener('load', registerWorker);
  });
})();
