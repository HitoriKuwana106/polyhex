/* PolyHex — the Settings drawer, Customize theme and Storage Configuration. */
(function () {
  'use strict';
  const PH = (window.PH = window.PH || {});
  const U = PH.util;

  const WALLPAPERS = [
    { id: 'none', label: 'None', value: null },
    { id: 'night', label: 'Night', value: 'linear-gradient(150deg, #09080f 0%, #14111f 55%, #221a30 100%)' },
    { id: 'slate', label: 'Slate', value: 'linear-gradient(150deg, #090a0d 0%, #12161c 60%, #1d242c 100%)' },
    { id: 'ember', label: 'Ember', value: 'linear-gradient(150deg, #0d0908 0%, #1b1210 55%, #2b1a15 100%)' },
  ];

  let draft = null;
  let stats = null;
  let storageSubscribed = false;

  function theme() { return PH.state.theme || (PH.state.theme = {}); }

  function formatBytes(bytes) {
    if (!bytes) return '0 KB';
    if (bytes < 1024 * 1024) return Math.max(1, Math.round(bytes / 1024)) + ' KB';
    return (Math.round((bytes / (1024 * 1024)) * 10) / 10) + ' MB';
  }

  /* ------------------------------- storage UI ------------------------------- */
  async function loadStats() {
    try { stats = await PH.storage.stats(); }
    catch (e) { stats = { files: 0, bytes: 0 }; }
    const node = document.getElementById('storage-stats');
    if (node) node.textContent = stats.files + (stats.files === 1 ? ' file' : ' files') + ' · ' + formatBytes(stats.bytes);
  }

  /* What the app is allowed to use on this device, in one place. The browser
     owns these switches; the rows report their real state and offer the one
     tap each one needs. */
  function permissionsSectionHtml() {
    return '<section class="drawer-section" id="section-permissions">' +
      '<h3>Permissions</h3>' +
      '<p class="sub">Storage stays on this device. Nothing is requested until you allow it.</p>' +
      '<div class="perm-list">' +
        '<div class="perm-row"><span class="perm-ico">' + PH.icon('bell') + '</span>' +
          '<div class="perm-copy"><b>Notifications</b><span id="perm-notify">Checking…</span></div>' +
          '<button class="btn sm outline" data-perm-notify>Allow</button></div>' +
        '<div class="perm-row"><span class="perm-ico">' + PH.icon('lock') + '</span>' +
          '<div class="perm-copy"><b>Storage protection</b><span id="perm-storage">Checking…</span></div>' +
          '<button class="btn sm outline" data-perm-persist>Protect</button></div>' +
        '<div class="perm-row"><span class="perm-ico">' + PH.icon('folder') + '</span>' +
          '<div class="perm-copy"><b>Files & media</b><span id="perm-files">Checking…</span></div>' +
          '<button class="btn sm outline" data-perm-files>Choose folder</button></div>' +
        '<div class="perm-row"><span class="perm-ico">' + PH.icon('image') + '</span>' +
          '<div class="perm-copy"><b>Photos & media</b><span id="perm-media">Checking…</span></div>' +
          '<button class="btn sm outline" data-perm-media>Allow</button></div>' +
      '</div>' +
      '<p class="hint mt-2">Notifications and photos get a system entry in Android app permissions. The folder is granted once, when you pick it, and Android keeps that grant — the app reopens it by itself.</p>' +
    '</section>';
  }

  function bindPermissions(root) {
    const notify = root.querySelector('#perm-notify');
    const storage = root.querySelector('#perm-storage');
    const files = root.querySelector('#perm-files');
    const media = root.querySelector('#perm-media');
    const persistBtn = root.querySelector('[data-perm-persist]');
    const filesBtn = root.querySelector('[data-perm-files]');
    const mediaBtn = root.querySelector('[data-perm-media]');

    const refresh = async function () {
      if (notify && PH.push) notify.textContent = pushStatusText(await PH.push.permission());
      if (storage) {
        const p = await PH.storage.persistence();
        storage.textContent = !p.supported
          ? 'This browser cannot lock site data. Keep an export of the workspace.'
          : p.persisted
            ? 'Persistent — the browser will not clear PolyHex data to free space.'
            : 'Best effort — the browser may clear it when the device is low. Press Protect once and it stays.';
        if (persistBtn) persistBtn.hidden = !p.supported || p.persisted;
      }
      if (files) {
        const s = PH.storage.state();
        files.textContent = (s.kind === 'folder' || s.kind === 'saf')
          ? 'Allowed — PolyHex reads and writes the folder you picked.'
          : s.kind
            ? 'On demand — the browser gives PolyHex its private folder and asks per image you pick.'
            : 'No storage yet. Set it up once and it stays on this device.';
        if (filesBtn) filesBtn.hidden = !PH.storage.supported().folder;
      }
      if (media) {
        if (PH.native && PH.native.isNative() && PH.native.safAvailable()) {
          try {
            const check = await PH.native.safCall('checkFileAccess');
            media.textContent = check.granted
              ? 'Allowed — PolyHex can read the photos you attach.'
              : 'Not asked yet. Android asks once; the folder picker itself needs no extra switch.';
            if (mediaBtn) mediaBtn.hidden = !!check.granted;
          } catch (e) {
            media.textContent = 'Handled by Android when you attach a photo.';
            if (mediaBtn) mediaBtn.hidden = true;
          }
        } else {
          media.textContent = 'Handled by the browser: each file you pick is handed over for that upload only.';
          if (mediaBtn) mediaBtn.hidden = true;
        }
      }
    };
    refresh();

    const allowNotify = root.querySelector('[data-perm-notify]');
    if (allowNotify && PH.push) allowNotify.onclick = async function () {
      const result = await PH.push.requestPermission();
      if (result === 'granted' && PH.push.scheduleBackground) PH.push.scheduleBackground();
      if (result === 'granted' && PH.push.syncNative) PH.push.syncNative();
      await refresh();
      PH.ui.toast(result === 'granted' ? 'Notifications allowed' : 'Permission not granted', result === 'granted' ? 'ok' : 'err');
    };
    if (persistBtn) persistBtn.onclick = async function () {
      const granted = await PH.storage.requestPersistence();
      await refresh();
      PH.ui.toast(granted ? 'Storage protected — it will not be cleared' : 'The browser did not grant persistence yet', granted ? 'ok' : 'err');
    };
    if (filesBtn) filesBtn.onclick = function () { chooseFolder(); };
    if (mediaBtn) mediaBtn.onclick = async function () {
      try {
        const result = await PH.native.safCall('requestFileAccess');
        await refresh();
        PH.ui.toast(result && result.granted ? 'Photo access allowed' : 'Permission not granted', result && result.granted ? 'ok' : 'err');
      } catch (error) { PH.ui.toast(error.message || 'Android did not answer.', 'err'); }
    };
  }

  function storageSectionHtml() {
    const st = PH.storage.state();
    const support = PH.storage.supported();
    if (st.status === 'ready') {
      return '<div class="storage-status">' +
        '<div class="row"><span class="dot green"></span><span class="fname">' + U.escapeHTML(st.name || 'Root folder') + '</span><span class="badge success">Connected</span></div>' +
        '<div class="details"><span id="storage-stats">Reading…</span><span>' + (st.kind === 'folder' || st.kind === 'saf' ? 'Device folder' : st.kind === 'opfs' ? 'Private app storage' : 'Private browser storage') + '</span></div>' +
        '<div class="btns">' +
          (st.kind === 'folder' || st.kind === 'saf' ? '<button class="btn sm outline" data-storage-change>Change folder</button>' : '<button class="btn sm outline" data-storage-change>Choose a folder</button>') +
          '<button class="btn sm ghost" data-storage-disconnect>Disconnect</button>' +
          '<button class="btn sm ghost" data-storage-details>Folder details</button>' +
        '</div>' +
        '<div class="folder-tree">' +
          '<div>&lt;Root&gt;/</div>' +
          PH.storage.ROOT_DIRS.map(function (dir) { return '<div>&nbsp;&nbsp;' + dir + '/ <span>' + (dir === 'Poly Notes' ? 'one folder per space' : dir === 'Journals' ? 'entries + images' : dir === 'Challenge History' ? 'finished challenges' : dir === 'Data' ? 'challenges, habits, journals' : dir === 'Media' ? 'uploads' : 'snapshots') + '</span></div>'; }).join('') +
        '</div>' +
      '</div>' +
      '<div class="flex wrap mt-3" style="gap:6px">' +
        '<button class="btn sm outline" data-storage-export>' + PH.icon('download', 'ico-sm') + 'Export zip</button>' +
        '<button class="btn sm outline" data-storage-import>' + PH.icon('upload', 'ico-sm') + 'Import zip</button>' +
        '<button class="btn sm outline" data-private-export>' + PH.icon('download', 'ico-sm') + 'Download private copy</button>' +
        '<button class="btn sm outline" data-private-import>' + PH.icon('upload', 'ico-sm') + 'Restore private copy</button>' +
        '<button class="btn sm outline" data-private-transfer>' + PH.icon('folder', 'ico-sm') + 'Copy private storage into folder</button>' +
        '<button class="btn sm outline" data-media-library>' + PH.icon('image', 'ico-sm') + 'Manage images</button>' +
      '</div>' +
      '<p class="hint mt-2">Notes and journals never leave this folder. Challenges, habits and the journal index are also written to Data/ as files, so a cleared browser store or a fresh install finds them again. “Download private copy” carries the copy behind your folder to another device.</p>' +
      (st.fallback
        ? '<p class="hint mt-2" style="color:var(--warning)">“' + U.escapeHTML(st.lostFolder || 'Your folder') + '” is not connected right now, so notes are being written to private app storage. ' +
          '<button class="link-btn accent" data-storage-reconnect>Reconnect the folder</button></p>'
        : '');
    }
    if (st.status === 'permission') {
      return '<div class="storage-status" style="border-color:rgba(227,178,75,.35)">' +
        '<div class="row"><span class="dot" style="background:var(--warning)"></span><span class="fname">' + U.escapeHTML(st.name || 'Root folder') + '</span><span class="badge warning">Permission lost</span></div>' +
        '<p class="hint mt-2">The browser dropped access to the folder. Reconnect it; nothing was deleted.</p>' +
        '<div class="btns"><button class="btn sm primary" data-storage-reconnect>Reconnect folder</button>' +
        '<button class="btn sm ghost" data-storage-change>Choose another</button></div>' +
      '</div>';
    }
    return '<div class="storage-status">' +
      '<div class="row"><span class="dot"></span><span class="fname">No storage configured</span><span class="badge warning">Locked</span></div>' +
      '<p class="hint mt-2">One root folder holds Poly Notes, Journals, Challenge History, Media and Backups. The app creates the subfolders for you.</p>' +
      '<div class="btns"><button class="btn sm primary" data-setup-storage>Set up storage</button></div>' +
    '</div>' +
    '<p class="hint mt-2">' +
      (support.folder ? 'Desktop Chrome and Edge can use a real folder.' : 'This browser cannot open a folder, so private app storage is used.') +
      ' ' + (support.opfs ? 'Private app storage is available here.' : 'Private browser storage will be used as the fallback.') +
    '</p>' +
    '<div class="flex wrap mt-2" style="gap:6px"><button class="btn sm outline" data-storage-import>' + PH.icon('upload', 'ico-sm') + 'Import zip</button></div>';
  }

  function bindStorage(root) {
    root.querySelectorAll('[data-setup-storage]').forEach(function (btn) { btn.onclick = openStorageSetup; });
    root.querySelectorAll('[data-storage-change]').forEach(function (btn) {
      btn.onclick = function () { chooseFolder(PH.storage.mode() === 'both' ? 'both' : 'folder'); };
    });
    root.querySelectorAll('[data-storage-reconnect]').forEach(function (btn) {
      btn.onclick = async function () {
        try {
          await PH.storage.reconnect();
          PH.ui.toast('Folder reconnected', 'ok');
          PH.pages.notes && PH.pages.notes.loadTree && PH.pages.notes.loadTree();
          PH.refresh();
          renderDrawer();
        } catch (error) { PH.ui.toast(error.message, 'err'); }
      };
    });
    root.querySelectorAll('[data-storage-disconnect]').forEach(function (btn) {
      btn.onclick = async function () {
        if (!(await PH.ui.confirm({ title: 'Disconnect this folder?', message: 'Files stay where they are. This device locks again until storage is set up.', confirmLabel: 'Disconnect' }))) return;
        await PH.storage.disconnect();
        renderDrawer();
        PH.refresh();
      };
    });
    root.querySelectorAll('[data-storage-details]').forEach(function (btn) {
      btn.onclick = function () {
        PH.ui.openModal({
          title: 'Folder details',
          subtitle: 'Browsers cannot reveal a folder’s full path or open it in your file manager. Use your OS to open it, or Export below.',
          body: '<div class="folder-tree" style="border-top:0;padding-top:0">' +
            '<div>' + U.escapeHTML(PH.storage.state().name) + '/</div>' +
            PH.storage.ROOT_DIRS.map(function (dir) { return '<div>&nbsp;&nbsp;' + dir + '/</div>'; }).join('') + '</div>' +
            '<div class="kv mt-3"><span>Files</span><b>' + (stats ? stats.files : 0) + '</b></div>' +
            '<div class="kv"><span>Size</span><b>' + (stats ? formatBytes(stats.bytes) : '0 KB') + '</b></div>',
          actions: [{ label: 'Close', kind: 'ghost' }],
        });
      };
    });
    root.querySelectorAll('[data-storage-export]').forEach(function (btn) {
      btn.onclick = async function () {
        btn.disabled = true;
        try {
          const count = await PH.storage.exportZip(PH.store.exportAccount());
          PH.ui.toast('Exported ' + count + ' files as a zip.', 'ok');
        } catch (error) { PH.ui.toast(error.message, 'err'); }
        btn.disabled = false;
      };
    });
    root.querySelectorAll('[data-private-export]').forEach(function (btn) {
      btn.onclick = async function () {
        btn.disabled = true;
        try {
          const count = await PH.storage.exportZip(PH.store.exportAccount(), { private: true });
          PH.ui.toast('Downloaded the private copy (' + count + ' files). Restore it in the app with “Restore private copy”.', 'ok');
        } catch (error) { PH.ui.toast(error.message, 'err'); }
        btn.disabled = false;
      };
    });
    root.querySelectorAll('[data-private-import]').forEach(function (btn) {
      btn.onclick = async function () {
        const files = await PH.ui.pickFiles('.zip,application/zip');
        if (!files.length) return;
        try {
          const result = await PH.storage.importZip(files[0], { private: true });
          if (result.account) PH.store.importAccount(result.account);
          PH.ui.toast('Restored ' + result.count + ' files into private app storage.', 'ok');
          if (PH.pages.notes && PH.pages.notes.loadTree) PH.pages.notes.loadTree();
          PH.refresh();
          renderDrawer();
        } catch (error) { PH.ui.toast('Restore failed: ' + error.message, 'err'); }
      };
    });
    root.querySelectorAll('[data-private-transfer]').forEach(function (btn) {
      btn.onclick = async function () {
        btn.disabled = true;
        try {
          const st = PH.storage.state();
          /* A folder has to exist before private storage can land in it. */
          if (st.kind !== 'folder' && st.kind !== 'saf') {
            await chooseFolder('both');
            const after = PH.storage.state();
            if (after.kind !== 'folder' && after.kind !== 'saf') {
              btn.disabled = false;
              return;
            }
          }
          const result = await PH.storage.transferPrivate();
          PH.ui.toast(result.copied
            ? 'Copied ' + result.copied + (result.copied === 1 ? ' file' : ' files') + ' from private storage into “' + result.to + '”.'
              + (result.skipped ? ' ' + result.skipped + ' were already there or could not be written.' : '')
            : 'Everything in private storage is already in “' + result.to + '”.', 'ok');
          if (PH.pages.notes && PH.pages.notes.loadTree) PH.pages.notes.loadTree();
          PH.refresh();
        } catch (error) { PH.ui.toast((error && error.message) || 'The private copy could not be moved.', 'err'); }
        btn.disabled = false;
        renderDrawer();
      };
    });
    root.querySelectorAll('[data-storage-import]').forEach(function (btn) {
      btn.onclick = async function () {
        if (!PH.storage.state().ready) { openStorageSetup(); return; }
        const files = await PH.ui.pickFiles('.zip,application/zip');
        if (!files.length) return;
        try {
          const result = await PH.storage.importZip(files[0]);
          if (result.account) PH.store.importAccount(result.account);
          PH.ui.toast('Imported ' + result.count + ' files.', 'ok');
          if (PH.pages.notes && PH.pages.notes.loadTree) PH.pages.notes.loadTree();
          PH.refresh();
          renderDrawer();
        } catch (error) { PH.ui.toast('Import failed: ' + error.message, 'err'); }
      };
    });
    root.querySelectorAll('[data-media-library]').forEach(function (btn) {
      btn.onclick = function () { PH.media.openLibrary(); };
    });
    loadStats();
  }

  async function chooseFolder(targetMode) {
    try {
      await PH.storage.connectFolder();
      await PH.storage.setMode(targetMode === 'both' ? 'both' : 'folder');
      PH.ui.toast(targetMode === 'both' ? 'Folder connected. A private copy stays behind.' : 'Folder connected. Subfolders created.', 'ok');
      PH.ui.closeAllModals();
      renderDrawer();
      PH.refresh();
    } catch (error) {
      if (error.name === 'AbortError') return;
      PH.ui.toast(error.message || 'The folder could not be opened.', 'err');
    }
  }

  async function usePrivate() {
    try {
      await PH.storage.connectPrivate();
      PH.ui.toast('Private app storage connected.', 'ok');
      PH.ui.closeAllModals();
      renderDrawer();
      PH.refresh();
    } catch (error) { PH.ui.toast(error.message, 'err'); }
  }

  function openStorageSetup() {
    const support = PH.storage.supported();
    PH.ui.openModal({
      title: 'Set up storage',
      subtitle: 'One folder is the whole setup. PolyHex creates the rest.',
      body:
        '<p class="modal-note">Until storage is set on this device, nothing can be started, added or changed — not challenges, journals, notes or uploads. You can still look around and change the theme.</p>' +
        '<div class="folder-tree mt-3">' +
          '<div>&lt;Root&gt;/</div>' +
          PH.storage.ROOT_DIRS.map(function (dir) { return '<div>&nbsp;&nbsp;' + dir + '/</div>'; }).join('') +
        '</div>' +
        '<div class="mt-4" style="display:grid;gap:8px">' +
          '<button class="btn primary" data-connect-private>' + PH.icon('lock') + 'Use private app storage</button>' +
          (support.folder
            ? '<button class="btn outline" data-connect-folder>' + PH.icon('folder') + 'Choose a folder on this device instead</button>'
            : '<p class="hint">This browser cannot open a local folder (Safari on iOS and Firefox lack the File System Access API), so private app storage is the only choice — and it is already enough.</p>') +
        '</div>' +
        '<p class="hint mt-3">' + (PH.native && PH.native.isNative()
          ? 'Android keeps the folder you pick, so it is reopened on every launch without asking again. Private app storage uses the same subfolders and adds Export and Import as zip.'
          : 'Private app storage needs no picker and no permission, so it works on every desktop browser. A folder is optional: pick one when you want the files in Finder or Explorer, and “Copy private storage into folder” moves a private workspace there later.') + '</p>' +
        '<p class="hint mt-2">The lock is per device. Your data comes with your workspace; a new device just needs its own storage.</p>',
      actions: [{ label: 'Cancel', kind: 'ghost' }],
      onMount: function (el) {
        const folderBtn = el.querySelector('[data-connect-folder]');
        if (folderBtn) folderBtn.onclick = function () { chooseFolder('folder'); };
        el.querySelector('[data-connect-private]').onclick = usePrivate;
      },
    });
  }

  /* ---------------------------- install / the app ---------------------------- */
  /* One workspace, two shells. The site installs as a standalone app, and the
     Android build sits next to the site so a phone can move from browser to app
     without hunting for the file. Both read the same export format. */
  function syncButtonsHtml() {
    return '<label class="form-label" style="margin-top:16px">Sync with the other device</label>' +
      '<div class="flex wrap" style="gap:6px">' +
        '<button class="btn sm outline" data-workspace-export>' + PH.icon('download', 'ico-sm') + 'Export workspace</button>' +
        '<button class="btn sm outline" data-workspace-import>' + PH.icon('upload', 'ico-sm') + 'Import workspace</button>' +
      '</div>' +
      '<label class="form-label" style="margin-top:14px">Hobbies &amp; habits</label>' +
      '<div class="flex wrap" style="gap:6px">' +
        '<button class="btn sm outline" data-data-export="hobbies">' + PH.icon('download', 'ico-sm') + 'Export hobbies &amp; habits</button>' +
        '<button class="btn sm outline" data-data-import="hobbies">' + PH.icon('upload', 'ico-sm') + 'Import hobbies &amp; habits</button>' +
      '</div>' +
      '<label class="form-label" style="margin-top:14px">Challenges</label>' +
      '<div class="flex wrap" style="gap:6px">' +
        '<button class="btn sm outline" data-data-export="challenges">' + PH.icon('download', 'ico-sm') + 'Export challenges</button>' +
        '<button class="btn sm outline" data-data-import="challenges">' + PH.icon('upload', 'ico-sm') + 'Import challenges</button>' +
      '</div>' +
      '<label class="form-label" style="margin-top:14px">Analysis · hobbies, habits and hours</label>' +
      '<div class="flex wrap" style="gap:6px">' +
        '<button class="btn sm outline" data-data-export="analysis">' + PH.icon('download', 'ico-sm') + 'Export analysis</button>' +
        '<button class="btn sm outline" data-data-import="analysis">' + PH.icon('upload', 'ico-sm') + 'Import analysis</button>' +
      '</div>' +
      '<p class="hint mt-2">There is no server between the site and the app, so the move is a file you carry across. Export writes one small file (challenges with their hobbies, habits and routines with their goals, or the whole Analysis with its hours and sections). In the app it is saved into your PolyHex folder, so either shell can import it; an import only adds what is missing and never replaces what is already here. Export/Import zip additionally carries notes, journals, images and the Data/ files.</p>';
  }

  function appSectionHtml() {
    if (PH.native && PH.native.isNative()) {
      return '<section class="drawer-section" id="section-app">' +
        '<h3>PolyHex App</h3>' +
        '<p class="sub">You are in the Android build.</p>' +
        '<p class="hint">It keeps the folder you picked on the device and schedules reminders with the system alarm clock, so they still arrive when the app is closed.</p>' +
        syncButtonsHtml() +
      '</section>';
    }
    return '<section class="drawer-section" id="section-app">' +
      '<h3>PolyHex App</h3>' +
      '<p class="sub">Install this site as an app, or move to the Android build.</p>' +
      '<div class="flex wrap" style="gap:6px">' +
        '<button class="btn sm primary" data-install-app>' + PH.icon('download', 'ico-sm') + 'Install PolyHex</button>' +
        '<a class="btn sm outline" href="downloads/polyhex-debug.apk" download>Android APK</a>' +
      '</div>' +
      '<p class="hint mt-2" id="install-hint">Installed, PolyHex opens full screen and can be opened from the home screen.</p>' +
      syncButtonsHtml() +
    '</section>';
  }

  async function exportWorkspace() {
    const name = 'polyhex-workspace-' + U.todayKey() + '.json';
    const text = JSON.stringify(PH.store.exportAccount(), null, 2);
    const st = PH.storage.state();
    /* In the app the chosen folder is the one place the user can reach from a
       file manager, so the workspace file lands there instead of Downloads. */
    if (PH.native && PH.native.isNative() && (st.kind === 'saf' || st.kind === 'folder')) {
      try {
        await PH.storage.writeFile(name, text);
        PH.ui.toast('Saved “' + name + '” in your PolyHex folder. Move that file to the other device, then Import workspace there.', 'ok');
        loadStats();
        return;
      } catch (error) { /* fall back to a download */ }
    }
    U.downloadBlob(new Blob([text], { type: 'application/json' }), name);
    PH.ui.toast('Workspace exported. Move the file to the other device, then Import workspace there.', 'ok');
  }

  async function importWorkspace() {
    const files = await PH.ui.pickFiles('.json,application/json');
    if (!files.length) return;
    try {
      const parsed = JSON.parse(await U.readFileText(files[0]));
      const payload = parsed && parsed.account ? parsed : { account: parsed };
      if (!payload.account || typeof payload.account !== 'object') throw new Error('That file is not a PolyHex workspace.');
      const ok = await PH.ui.confirm({
        title: 'Import this workspace?',
        message: 'Challenges, habits, routines, quotes and settings from the file replace the ones on this device. Notes and journals stay where they are.',
        confirmLabel: 'Import',
      });
      if (!ok) return;
      PH.store.importAccount(payload);
      PH.ui.toast('Workspace imported.', 'ok');
      renderDrawer();
      PH.refresh();
    } catch (error) { PH.ui.toast('Import failed: ' + error.message, 'err'); }
  }

  /* A data file is small and readable, and it is the same shape whether it is
     written into the folder or downloaded: the other shell imports it as is. */
  async function exportData(kind) {
    if (!PH.data) return;
    const name = 'polyhex-' + kind + '-' + U.todayKey() + '.json';
    const text = JSON.stringify(PH.data.bundle(kind), null, 2);
    const st = PH.storage.state();
    if (st.ready && (st.kind === 'saf' || st.kind === 'folder')) {
      try {
        await PH.storage.writeFile(name, text);
        PH.ui.toast('Saved “' + name + '” in your PolyHex folder. Import it on the other device.', 'ok');
        loadStats();
        return;
      } catch (error) { /* a download still works */ }
    }
    U.downloadBlob(new Blob([text], { type: 'application/json' }), name);
    PH.ui.toast('Downloaded “' + name + '”. Import it on the other device.', 'ok');
  }

  async function importData(kind) {
    if (!PH.data) return;
    const files = await PH.ui.pickFiles('.json,application/json');
    if (!files.length) return;
    try {
      const added = await PH.data.importFile(kind, files[0]);
      /* A challenge or an analysis file carries challenges; they have to be
         reconciled before the page reads them. */
      if (PH.pages.challenges && PH.pages.challenges.reconcile) PH.pages.challenges.reconcile();
      PH.ui.toast(added
        ? 'Added ' + added + (added === 1 ? ' item' : ' items') + '. Nothing already here was replaced.'
        : 'Everything in that file is already here.', 'ok');
      PH.refresh();
      renderDrawer();
    } catch (error) { PH.ui.toast('Import failed: ' + error.message, 'err'); }
  }

  function bindApp(root) {
    root.querySelectorAll('[data-workspace-export]').forEach(function (btn) { btn.onclick = exportWorkspace; });
    root.querySelectorAll('[data-workspace-import]').forEach(function (btn) { btn.onclick = importWorkspace; });
    root.querySelectorAll('[data-data-export]').forEach(function (btn) {
      btn.onclick = function () { exportData(btn.dataset.dataExport); };
    });
    root.querySelectorAll('[data-data-import]').forEach(function (btn) {
      btn.onclick = function () { importData(btn.dataset.dataImport); };
    });
    const button = root.querySelector('[data-install-app]');
    if (!button) return;
    const hint = root.querySelector('#install-hint');
    if (!PH.install || !PH.install.available()) {
      button.hidden = true;
      if (hint) hint.textContent = 'Use your browser menu → “Install app” to put PolyHex on the home screen.';
      return;
    }
    button.onclick = async function () {
      const outcome = await PH.install.prompt();
      if (hint) hint.textContent = outcome === 'accepted'
        ? 'Installing… PolyHex will show up with your other apps.'
        : 'Install cancelled. Your browser menu can still add it.';
    };
  }

  /* -------------------------------- customize ------------------------------ */
  function swatchHtml(hex, label, mono) {
    const active = draft.accent === hex || (mono && !draft.accent);
    return '<button class="swatch-btn ' + (mono ? 'mono' : '') + ' ' + (active ? 'on' : '') + '" style="' + (mono ? '' : '--sw:' + hex) + '" data-swatch="' + (hex || '') + '" title="' + label + '" aria-label="' + label + '" aria-pressed="' + active + '"></button>';
  }

  function previewHtml() {
    const accent = draft.accent || PH.theme.MONO;
    const ink = PH.theme.resolveInk(accent).ink;
    return '<div class="preview-box" id="theme-preview">' +
      '<div class="preview-row"><button class="fake-btn" style="background:' + accent + ';color:' + ink + '">Live button</button>' +
        '<div class="fake-select"><span>A dropdown</span><span>⌄</span></div></div>' +
      '<div class="preview-row"><label class="switch"><input type="checkbox" checked tabindex="-1"><span class="track" style="--switch-track:' + accent + '33;--switch-knob:' + accent + '"></span><span style="color:var(--muted)">A toggle</span></label>' +
        '<input type="range" min="0" max="100" value="65" tabindex="-1" style="--accent:' + accent + '"></div>' +
      '<div class="preview-card-mini"><b style="font-size:11px">Preview card</b>' +
        '<p class="tiny muted" style="margin:3px 0 0">Numbers and charts follow the accent.</p>' +
        PH.charts.line({ data: [{ label: '', value: 22 }, { label: '', value: 38 }, { label: '', value: 30 }, { label: '', value: 52 }, { label: '', value: 46 }, { label: '', value: 64 }], height: 62, max: 70, color: accent, label: 'Preview chart' }) +
      '</div></div>';
  }

  /* ------------------------ where the files are saved ---------------------- */
  /* Two places exist on this device: the browser's private app storage and a
     real folder the user picks. This is the one control that chooses between
     them, or runs both at once with a private copy behind the folder. */
  function storageModeHtml() {
    const support = PH.storage.supported();
    const active = PH.storage.mode();
    const st = PH.storage.state();
    const row = function (id, title, note, disabled) {
      const on = active === id;
      return '<button class="mode-row' + (on ? ' on' : '') + '" data-storage-mode="' + id + '" aria-pressed="' + on + '"' + (disabled ? ' disabled' : '') + '>' +
        '<span class="mode-dot"></span>' +
        '<span class="mode-copy"><b>' + title + '</b><span>' + note + '</span></span>' +
        (on ? '<span class="badge success">On</span>' : '') +
        '</button>';
    };
    return '<div class="mode-list">' +
        row('private', 'Private app storage', 'Inside ' + (PH.native && PH.native.isNative() ? 'the app' : 'the browser') + '. No folder to pick, nothing in your file manager.', false) +
        row('folder', 'Local file storage', support.folder ? 'A real folder you choose. Every file is one you can open anywhere.' : 'This browser cannot open a folder.', !support.folder) +
        row('both', 'Both — folder + private copy', support.folder ? 'Each change goes to the folder and to a private copy, so nothing is lost if the folder is unavailable.' : 'Needs a folder picker.', !support.folder) +
      '</div>' +
      '<div class="flex wrap mt-2" style="gap:6px">' +
        '<button class="btn sm outline" data-storage-combine' + (active === 'both' && st.ready ? '' : ' disabled') + '>Combine both locations</button>' +
      '</div>' +
      '<p class="hint mt-2">' + (active === 'both'
        ? (st.fallback
          ? 'The folder is not reachable right now, so PolyHex is reading the private copy. Reconnect, then combine to catch up.'
          : 'Saving to your folder and to private app storage. Combine copies anything that exists in only one of them.')
        : active === 'folder'
          ? 'Saving to your folder only. “Both” adds a private copy behind it.'
          : 'Saving to private app storage only. Switching to a folder never deletes anything.') +
      '</p>';
  }

  function bindStorageMode(root) {
    root.querySelectorAll('[data-storage-mode]').forEach(function (btn) {
      btn.onclick = async function () {
        const target = btn.dataset.storageMode;
        const st = PH.storage.state();
        const folderOpen = st.kind === 'folder' || st.kind === 'saf';
        btn.disabled = true;
        try {
          if (target === 'private') {
            await PH.storage.setMode('private');
            PH.ui.toast('Files now go to private app storage.', 'ok');
          } else if (folderOpen) {
            await PH.storage.setMode(target);
            PH.ui.toast(target === 'both' ? 'Saving to the folder and a private copy.' : 'Saving to your folder.', 'ok');
          } else {
            await chooseFolder(target);
            return;
          }
          renderDrawer();
          PH.refresh();
        } catch (error) {
          if (error && error.name === 'AbortError') { btn.disabled = false; return; }
          PH.ui.toast((error && error.message) || 'Storage could not be changed.', 'err');
          renderDrawer();
        }
      };
    });
    const combine = root.querySelector('[data-storage-combine]');
    if (combine && !combine.disabled) combine.onclick = async function () {
      combine.disabled = true;
      try {
        const result = await PH.storage.combine();
        PH.ui.toast(result.copied
          ? 'Combined ' + result.copied + (result.copied === 1 ? ' file' : ' files')
            + (result.skipped ? ' · ' + result.skipped + ' could not be saved in this location.' : '') + '.'
          : 'Both locations already match.', 'ok');
        if (PH.pages.notes && PH.pages.notes.loadTree) PH.pages.notes.loadTree();
        PH.refresh();
      } catch (error) { PH.ui.toast(error.message, 'err'); }
      renderDrawer();
    };
  }

  function customizeHtml() {
    return '<section class="drawer-section" id="section-customize">' +
      '<h3>Customize Theme</h3><p class="sub">Make this space yours.</p>' +
      '<label class="form-label" for="accent-hex">Accent Color</label>' +
      '<label class="hex-field"><span class="well" id="accent-well" style="background:' + (draft.accent || PH.theme.MONO) + '"></span>' +
        '<input id="accent-hex" maxlength="7" value="' + (draft.accent || '').toUpperCase() + '" placeholder="MONOCHROME" aria-label="Accent hex" />' +
        '<span class="pick">' + PH.icon('pencil', 'ico-sm') + '<input type="color" id="accent-picker" value="' + (draft.accent || PH.theme.MONO) + '" aria-label="Pick an accent colour"></span>' +
      '</label>' +
      '<label class="form-label" style="margin-top:14px">Preset Colors</label>' +
      '<div class="swatches" id="accent-swatches">' +
        PH.theme.PRESETS.map(function (preset) { return swatchHtml(preset.hex, preset.label, !preset.hex); }).join('') +
      '</div>' +
      '<label class="form-label" style="margin-top:16px" for="hue">Hue</label>' +
      '<input type="range" class="hue-slider" id="hue" min="0" max="360" value="' + hueOf(draft.accent || '#8b5cf6') + '" aria-label="Hue">' +
      '<label class="form-label" style="margin-top:14px">Live Preview</label>' +
      previewHtml() +
      '<label class="form-label" style="margin-top:16px">Wallpaper</label>' +
      '<div class="wall-grid" id="wall-grid">' +
        WALLPAPERS.map(function (wallpaper) {
          const active = !theme().wallpaper && wallpaper.id === 'none' || (theme().wallpaper && theme().wallpaper.kind === 'preset' && theme().wallpaper.value === wallpaper.value);
          return '<button class="wall-swatch ' + (wallpaper.id === 'none' ? 'none' : '') + ' ' + (active ? 'on' : '') + '" data-wall="' + wallpaper.id + '" style="' + (wallpaper.value ? 'background:' + wallpaper.value : '') + '" aria-label="' + wallpaper.label + ' wallpaper">' + (wallpaper.id === 'none' ? 'None' : '') + '</button>';
        }).join('') +
      '</div>' +
      '<div class="flex wrap mt-2" style="gap:6px">' +
        '<button class="btn sm outline" data-wall-upload>' + PH.icon('image', 'ico-sm') + 'Upload image</button>' +
        (theme().wallpaper ? '<button class="btn sm ghost" data-wall-remove>Remove wallpaper</button>' : '') +
      '</div>' +
      '<div class="drawer-actions" style="display:grid;gap:8px;margin-top:18px">' +
        '<button class="btn primary block" data-apply-theme>Apply changes</button>' +
        '<button class="btn ghost block" data-reset-theme>' + PH.icon('refresh', 'ico-sm') + 'Reset to Default</button>' +
      '</div>' +
    '</section>';
  }

  function hueOf(hex) {
    const rgb = PH.theme.hexToRgb(hex);
    if (!rgb) return 0;
    const r = rgb.r / 255, g = rgb.g / 255, b = rgb.b / 255;
    const max = Math.max(r, g, b), min = Math.min(r, g, b);
    const delta = max - min;
    if (!delta) return 0;
    let hue = 0;
    if (max === r) hue = ((g - b) / delta) % 6;
    else if (max === g) hue = (b - r) / delta + 2;
    else hue = (r - g) / delta + 4;
    return Math.round(hue * 60 + (hue < 0 ? 360 : 0));
  }

  function updatePreview(root) {
    const preview = root.querySelector('#theme-preview');
    if (!preview) return;
    const accent = draft.accent || PH.theme.MONO;
    const ink = PH.theme.resolveInk(accent).ink;
    const button = preview.querySelector('.fake-btn');
    if (button) { button.style.background = accent; button.style.color = ink; }
    const well = root.querySelector('#accent-well');
    if (well) well.style.background = accent;
    /* The toggle and the slider beside it follow the draft, not the saved theme. */
    const track = preview.querySelector('.switch .track');
    if (track) { track.style.setProperty('--switch-track', accent + '33'); track.style.setProperty('--switch-knob', accent); }
    const range = preview.querySelector('input[type="range"]');
    if (range) range.style.setProperty('--accent', accent);
    preview.querySelector('.preview-card-mini .chart').outerHTML = PH.charts.line({
      data: [{ label: '', value: 22 }, { label: '', value: 38 }, { label: '', value: 30 }, { label: '', value: 52 }, { label: '', value: 46 }, { label: '', value: 64 }],
      height: 62, max: 70, color: accent, label: 'Preview chart',
    });
  }

  function bindCustomize(root) {
    const hexInput = root.querySelector('#accent-hex');
    const picker = root.querySelector('#accent-picker');
    const hue = root.querySelector('#hue');
    const swatches = root.querySelector('#accent-swatches');

    function setDraft(hex, source) {
      draft.accent = hex ? PH.theme.normalize(hex) : null;
      if (hexInput) hexInput.value = draft.accent ? draft.accent.toUpperCase() : '';
      if (picker) picker.value = draft.accent || PH.theme.MONO;
      if (hue && source !== 'hue') hue.value = hueOf(draft.accent || '#8b5cf6');
      if (swatches) swatches.innerHTML = PH.theme.PRESETS.map(function (preset) { return swatchHtml(preset.hex, preset.label, !preset.hex); }).join('');
      bindSwatches();
      updatePreview(root);
      const well = root.querySelector('#accent-well');
      if (well) well.style.background = draft.accent || PH.theme.MONO;
    }

    function bindSwatches() {
      root.querySelectorAll('[data-swatch]').forEach(function (btn) {
        btn.onclick = function () { setDraft(btn.dataset.swatch || null, 'swatch'); };
      });
    }
    bindSwatches();

    if (hexInput) hexInput.addEventListener('input', function () {
      const value = hexInput.value.trim();
      if (/^#?[0-9a-f]{6}$/i.test(value)) {
        setDraft(value.startsWith('#') ? value : '#' + value, 'hex');
      } else if (!value) {
        draft.accent = null;
        updatePreview(root);
      }
    });

    if (picker) picker.addEventListener('input', function () { setDraft(picker.value, 'picker'); });
    if (hue) hue.addEventListener('input', function () {
      const hslHex = hslToHex(Number(hue.value), 62, 62);
      setDraft(hslHex, 'hue');
    });

    root.querySelectorAll('[data-wall]').forEach(function (btn) {
      btn.onclick = function () {
        const wallpaper = WALLPAPERS.find(function (w) { return w.id === btn.dataset.wall; });
        if (!wallpaper) return;
        theme().wallpaper = wallpaper.value ? { kind: 'preset', value: wallpaper.value } : null;
        PH.theme.applyWallpaper(theme().wallpaper);
        PH.store.commit();
        renderDrawer();
      };
    });
    const upload = root.querySelector('[data-wall-upload]');
    if (upload) upload.onclick = async function () {
      const files = await PH.ui.pickFiles('image/*');
      if (!files.length) return;
      const media = await PH.media.put(files[0], { maxDim: 1800, quality: 0.8 });
      /* Keep the media id so the wallpaper can be rebuilt from Media/ if the
         browser copy is ever cleared. */
      theme().wallpaper = { kind: 'image', value: media.dataUrl, mediaId: media.id };
      PH.theme.applyWallpaper(theme().wallpaper);
      PH.store.commit();
      renderDrawer();
      PH.ui.toast('Wallpaper set', 'ok');
    };
    const remove = root.querySelector('[data-wall-remove]');
    if (remove) remove.onclick = function () {
      theme().wallpaper = null;
      PH.theme.applyWallpaper(null);
      PH.store.commit();
      renderDrawer();
    };

    root.querySelector('[data-apply-theme]').onclick = function () {
      const result = PH.store.setAccent(draft.accent);
      PH.ui.toast(result.adjusted ? 'Accent adjusted for readable contrast, then applied.' : 'Accent applied', 'ok');
      draft.accent = PH.state.theme.accent;
      renderDrawer();
    };
    root.querySelector('[data-reset-theme]').onclick = function () {
      draft.accent = null;
      theme().wallpaper = null;
      PH.theme.applyWallpaper(null);
      PH.store.setAccent(null);
      PH.ui.toast('Back to monochrome', 'ok');
      renderDrawer();
    };
  }

  function hslToHex(h, s, l) {
    s /= 100; l /= 100;
    const c = (1 - Math.abs(2 * l - 1)) * s;
    const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
    const m = l - c / 2;
    let r = 0, g = 0, b = 0;
    if (h < 60) { r = c; g = x; }
    else if (h < 120) { r = x; g = c; }
    else if (h < 180) { g = c; b = x; }
    else if (h < 240) { g = x; b = c; }
    else if (h < 300) { r = x; b = c; }
    else { r = c; b = x; }
    return PH.theme.rgbToHex({ r: (r + m) * 255, g: (g + m) * 255, b: (b + m) * 255 });
  }

  /* ------------------------------- appearance ------------------------------ */
  const FONTS_KEY = 'polyhex.fonts.v1';
  const FONT_FAMILY_KEY = 'polyhex.font.family.v1';

  function savedFonts() {
    try { return JSON.parse(localStorage.getItem(FONTS_KEY) || '[]') || []; }
    catch (e) { return []; }
  }

  function storeFonts(list) {
    try { localStorage.setItem(FONTS_KEY, JSON.stringify(list)); return true; }
    catch (e) { return false; }
  }

  async function registerFont(name, dataUrl) {
    try {
      const face = new FontFace(name, 'url(' + dataUrl + ')');
      await face.load();
      document.fonts.add(face);
      return true;
    } catch (e) { return false; }
  }

  async function useFont(family) {
    if (!PH.state.theme) PH.state.theme = {};
    PH.state.theme.font = family || null;
    try {
      if (family) localStorage.setItem(FONT_FAMILY_KEY, family);
      else localStorage.removeItem(FONT_FAMILY_KEY);
    } catch (e) { /* private mode */ }
    if (family) {
      const saved = savedFonts().find(function (font) { return font.name === family; });
      if (saved) await registerFont(saved.name, saved.dataUrl);
    }
    PH.theme.applyFont(family);
    if (PH.store.commit) PH.store.commit(); else PH.store.saveNow();
  }

  /* A font picked earlier survives a reload: register it again before paint. */
  (function restoreFont() {
    let family = '';
    try { family = localStorage.getItem(FONT_FAMILY_KEY) || ''; } catch (e) { family = ''; }
    if (!family) return;
    const saved = savedFonts().find(function (font) { return font.name === family; });
    (saved ? registerFont(family, saved.dataUrl) : Promise.resolve(false)).then(function () {
      PH.theme.applyFont(family);
    });
  })();

  function appearanceHtml() {
    const mode = PH.theme.preferredMode();
    const font = theme().font || '';
    const fonts = savedFonts();
    const labels = { dark: 'Dark', light: 'Light', system: 'System' };
    return '<section class="drawer-section" id="section-appearance">' +
      '<h3>Appearance</h3><p class="sub">Dark, light, or follow the system. Fonts stay on this device.</p>' +
      '<div class="seg" id="mode-seg" role="group" aria-label="Interface mode">' +
        ['dark', 'light', 'system'].map(function (value) {
          return '<button data-mode="' + value + '" class="' + (mode === value ? 'on' : '') + '" aria-pressed="' + (mode === value) + '">' + labels[value] + '</button>';
        }).join('') +
      '</div>' +
      /* Fonts read as a table, the same language as the notification cards. */
      '<div class="notify-card">' +
        '<div class="notify-head">' +
          '<div class="notify-copy"><b>Interface font</b><span>Used across the app. Notes keep their own reading font.</span></div>' +
        '</div>' +
        '<div class="flex mt-2" style="gap:6px">' +
          '<input class="input" id="font-family" value="' + U.escapeHTML(font) + '" placeholder="Inter, Georgia, any family" aria-label="Interface font family">' +
          '<button class="btn sm primary" data-font-apply>Apply</button>' +
        '</div>' +
        '<div class="notify-list">' +
          '<div class="notify-row">' +
            '<div class="notify-copy"><b>Add your own font</b><span>.woff2, .woff, .ttf or .otf · up to 2 MB, kept on this device.</span></div>' +
            '<label class="btn outline sm font-pick">Choose file<input class="sr-only" id="font-file" type="file" accept=".woff2,.woff,.ttf,.otf"></label>' +
            '<span class="font-file-name" id="font-file-name">No file chosen</span>' +
          '</div>' +
          (fonts.length
            ? fonts.map(function (item) {
                const inUse = (theme().font || '') === item.name;
                return '<div class="notify-row font-row">' +
                  '<div class="notify-copy"><b style="font-family:\'' + U.escapeHTML(item.name) + '\'">' + U.escapeHTML(item.name) + '</b>' +
                    '<span>' + (inUse ? 'In use' : 'Saved on this device') + '</span></div>' +
                  '<button class="link-btn' + (inUse ? ' accent' : '') + '" data-font-use="' + U.escapeHTML(item.name) + '">' + (inUse ? 'Applied' : 'Use') + '</button>' +
                  '<button class="link-btn danger" data-font-remove="' + U.escapeHTML(item.name) + '">Remove</button>' +
                '</div>';
              }).join('')
            : '<div class="notify-row"><div class="notify-copy"><b>No custom fonts yet</b><span>Load a font file above and it appears here.</span></div></div>') +
        '</div>' +
        '<div class="notify-actions"><button class="link-btn" data-font-reset>Reset to the default font</button></div>' +
      '</div>' +
    '</section>';
  }

  function bindAppearance(root) {
    root.querySelectorAll('[data-mode]').forEach(function (btn) {
      btn.onclick = function () {
        const mode = btn.dataset.mode;
        PH.theme.applyMode(mode);
        PH.theme.apply(theme().accent, theme().wallpaper);
        if (!PH.state.theme) PH.state.theme = {};
        PH.state.theme.mode = mode;
        if (PH.store.commit) PH.store.commit(); else PH.store.saveNow();
        renderDrawer();
        PH.ui.toast(mode === 'system' ? 'Following the system appearance' : mode.charAt(0).toUpperCase() + mode.slice(1) + ' mode on', 'ok');
      };
    });

    const applyBtn = root.querySelector('[data-font-apply]');
    if (applyBtn) applyBtn.onclick = async function () {
      const input = root.querySelector('#font-family');
      const family = input.value.trim();
      await useFont(family || null);
      PH.ui.toast(family ? 'Font set to ' + family : 'Default font restored', 'ok');
      renderDrawer();
    };

    const fileInput = root.querySelector('#font-file');
    if (fileInput) fileInput.onchange = function () {
      const file = fileInput.files[0];
      if (!file) return;
      const fileLabel = root.querySelector('#font-file-name');
      if (fileLabel) fileLabel.textContent = file.name;
      if (file.size > 2 * 1024 * 1024) { PH.ui.toast('Keep font files under 2 MB for device storage.', 'err'); return; }
      const reader = new FileReader();
      reader.onload = async function () {
        const name = String(file.name || 'Custom').replace(/\.[^.]+$/, '');
        const list = savedFonts().filter(function (font) { return font.name !== name; });
        list.push({ name: name, dataUrl: reader.result });
        if (!storeFonts(list)) { PH.ui.toast('This device is out of space for fonts.', 'err'); return; }
        await useFont(name);
        PH.ui.toast('“' + name + '” added and applied', 'ok');
        renderDrawer();
      };
      reader.readAsDataURL(file);
    };

    root.querySelectorAll('[data-font-use]').forEach(function (btn) {
      btn.onclick = async function () {
        await useFont(btn.dataset.fontUse);
        PH.ui.toast(btn.dataset.fontUse + ' applied', 'ok');
        renderDrawer();
      };
    });
    root.querySelectorAll('[data-font-remove]').forEach(function (btn) {
      btn.onclick = async function () {
        const name = btn.dataset.fontRemove;
        storeFonts(savedFonts().filter(function (font) { return font.name !== name; }));
        if ((theme().font || '') === name) await useFont(null);
        PH.ui.toast(name + ' removed', 'ok');
        renderDrawer();
      };
    });
    const reset = root.querySelector('[data-font-reset]');
    if (reset) reset.onclick = async function () {
      await useFont(null);
      renderDrawer();
    };
  }

  /* ------------------------------- reminders ------------------------------- */
  function pushSectionHtml() {
    if (!PH.push) return '';
    const data = PH.push.prefs();
    const rows = [
      ['streak', 'Streak', 'One task keeps it alive today.'],
      ['consistency', 'Consistency', 'Your score so far, in plain words.'],
      ['tasks', 'Tasks left', 'What is still open before the day closes.'],
      ['quote', 'Daily quote', 'One line to carry with you.'],
      ['events', 'Today’s events', 'Calendar entries, with a little buffer.'],
      ['journal', 'Journal', 'Two lines if nothing is written yet.'],
      ['challenge', 'Challenge ahead', 'A nudge 3–6 days before it starts.'],
    ];
    return '<section class="drawer-section" id="section-notifications">' +
      '<h3>Notifications</h3><p class="sub">Reminders written like a person: a streak, a score, a quote, a nudge to journal.</p>' +
      '<div class="notify-card">' +
        '<div class="notify-head"><div class="notify-copy"><b>Reminders on this device</b>' +
          '<span>While PolyHex is open. An installed copy also checks in the background when the system allows it.</span></div>' +
          '<label class="switch"><input type="checkbox" data-push-enabled' + (data.enabled ? ' checked' : '') + '><span class="track"></span></label></div>' +
        '<div class="notify-list">' +
          rows.map(function (row) {
            return '<div class="notify-row"><span class="notify-dot"></span>' +
              '<div class="notify-copy"><b>' + row[1] + '</b><span>' + row[2] + '</span></div>' +
              '<label class="switch"><input type="checkbox" data-push-key="' + row[0] + '"' + (data[row[0]] !== false ? ' checked' : '') + '><span class="track"></span></label></div>';
          }).join('') +
        '</div>' +
      '</div>' +
      '<div class="notify-card">' +
        '<div class="notify-head"><div class="notify-copy"><b>Permission</b><span id="push-status">Checking permission…</span></div></div>' +
        '<div class="notify-actions">' +
          '<button class="btn sm outline" data-push-permission>Allow on this device</button>' +
          '<button class="btn sm primary" data-push-test>Send a test</button>' +
        '</div>' +
      '</div>' +
      webPushHtml() +
    '</section>';
  }

  function webPushHtml() {
    if (!PH.webpush) return '';
    const cfg = PH.webpush.config();
    return '<details id="push-server" class="notify-card notify-advanced">' +
      '<summary><b>Background push</b><span class="tiny muted">Optional · the reliable way to reach a closed app</span></summary>' +
      '<div class="notify-body">' +
      '<p class="hint">Paste the address of your Web Push Worker. It publishes its own VAPID key, so the key field can stay empty.</p>' +
      '<div class="field"><label for="push-endpoint">Worker URL</label><input class="input" id="push-endpoint" placeholder="https://delicate-hill-63c1.you.workers.dev" value="' + U.escapeHTML(cfg.endpoint) + '"></div>' +
      '<div class="field"><label for="push-key">VAPID public key (optional)</label><input class="input" id="push-key" placeholder="Fetched from the Worker" value="' + U.escapeHTML(cfg.publicKey) + '"></div>' +
      '<div class="flex wrap" style="gap:6px">' +
        '<button class="btn sm outline" data-webpush-save>Save</button>' +
        '<button class="btn sm primary" data-webpush-enable>Enable notifications</button>' +
        '<button class="btn sm ghost" data-webpush-off>Disable notifications</button>' +
        '<button class="btn sm ghost" data-webpush-test>Server test</button>' +
      '</div>' +
      '<p class="hint mt-2" id="webpush-status">Checking…</p>' +
      '</div></details>';
  }

  function pushStatusText(permission) {
    if (permission === 'granted') return 'Allowed on this device. Reminders can reach you; to keep the permission, keep PolyHex installed and allow notifications in the app’s system settings.';
    if (permission === 'denied') return 'Blocked by the browser or OS. Re-allow notifications for this site in site or device settings.';
    if (permission === 'unsupported') return 'This browser has no notification support. The native build does.';
    return 'Not allowed yet. Press “Allow on this device”, then enable reminders.';
  }

  function bindReminders(root) {
    if (!PH.push) return;
    const status = root.querySelector('#push-status');
    const refresh = async function () {
      if (!status) return;
      status.textContent = pushStatusText(await PH.push.permission());
    };
    refresh();

    const enabled = root.querySelector('[data-push-enabled]');
    if (enabled) enabled.onchange = async function () {
      PH.push.savePrefs({ enabled: enabled.checked });
      if (enabled.checked) {
        const permission = await PH.push.permission();
        if (permission !== 'granted') await PH.push.requestPermission();
        PH.push.start();
        if (PH.push.scheduleBackground) PH.push.scheduleBackground();
        PH.ui.toast('Reminders on. They will read like a person wrote them.', 'ok');
      } else {
        PH.push.stop();
        PH.ui.toast('Reminders off', 'ok');
      }
      refresh();
    };

    root.querySelectorAll('[data-push-key]').forEach(function (input) {
      input.onchange = function () {
        const patch = {};
        patch[input.dataset.pushKey] = input.checked;
        PH.push.savePrefs(patch);
      };
    });

    const allow = root.querySelector('[data-push-permission]');
    if (allow) allow.onclick = async function () {
      const permission = await PH.push.requestPermission();
      if (permission === 'granted' && PH.push.scheduleBackground) PH.push.scheduleBackground();
      refresh();
      PH.ui.toast(permission === 'granted' ? 'Notifications allowed' : 'Permission not granted', permission === 'granted' ? 'ok' : 'err');
    };

    const test = root.querySelector('[data-push-test]');
    if (test) test.onclick = async function () {
      const items = PH.push.build(new Date());
      if (!items.length) { PH.ui.toast('Nothing to remind you about right now.', 'ok'); return; }
      const delivered = await PH.push.show(items[0]);
      if (!delivered) { refresh(); PH.ui.toast('Allow notifications first.', 'err'); return; }
      PH.ui.toast('Test reminder sent', 'ok');
    };
  }

  /* --------------------------------- widgets ------------------------------- */
  function widgetsSectionHtml() {
    return '<section class="drawer-section" id="section-widgets">' +
      '<h3>Widgets</h3><p class="sub">Home-screen widgets are not ready yet.</p>' +
      '<div class="feature-soon">' +
        '<span class="badge">Feature still in construct</span>' +
        '<p>Consistency, goals, tracker and quote widgets will arrive in a later update. Your data is untouched; nothing here is lost.</p>' +
      '</div>' +
    '</section>';
  }

  function bindWidgets(root) {
    const panel = root.querySelector('#widgets-panel');
    if (!panel || !PH.widgets) return;
    PH.widgets.render(panel);
  }

  function bindWebPush(root) {
    const section = root.querySelector('#section-notifications');
    if (!section || !PH.webpush) return;
    const status = root.querySelector('#webpush-status');
    const refresh = async function () {
      if (!status) return;
      const info = await PH.webpush.status();
      if (!info.supported) status.textContent = 'This browser cannot receive push notifications. In-app reminders still work.';
      else if (!info.configured) status.textContent = 'Not configured. Paste your Worker URL, then enable notifications.';
      else if (info.permission === 'denied') status.textContent = 'Permission denied. Allow notifications for this site in the browser, then try again.';
      else if (info.subscribed) status.textContent = 'Subscribed. This device is registered with your Worker.';
      else status.textContent = 'Ready. Enable notifications to subscribe this device.';
    };
    refresh();

    const save = root.querySelector('[data-webpush-save]');
    if (save) save.onclick = async function () {
      const endpoint = root.querySelector('#push-endpoint').value.trim().replace(/\/+$/, '');
      const publicKey = root.querySelector('#push-key').value.trim();
      PH.webpush.saveConfig({ endpoint: endpoint, publicKey: publicKey });
      /* A saved key is only a fallback; the Worker's own key is used when empty. */
      let fetched = '';
      if (endpoint && !publicKey) {
        try { fetched = await PH.webpush.keyFromWorker(); }
        catch (error) { fetched = ''; }
      }
      if (fetched) root.querySelector('#push-key').value = fetched;
      refresh();
      if (!endpoint) PH.ui.toast('Paste the Worker URL first.', 'err');
      else if (fetched) PH.ui.toast('Worker saved and its VAPID key fetched', 'ok');
      else PH.ui.toast('Worker URL saved', 'ok');
    };

    const enableButton = root.querySelector('[data-webpush-enable]');
    if (enableButton) enableButton.onclick = async function () {
      enableButton.disabled = true;
      try {
        await PH.webpush.enable();
        PH.ui.toast('Notifications enabled. This device is subscribed.', 'ok');
      } catch (error) {
        const message = String((error && error.message) || '');
        if (message === 'not-configured') PH.ui.toast('Save the Worker URL first.', 'err');
        else if (message === 'permission-denied') PH.ui.toast('Notifications are blocked for this site.', 'err');
        else if (message === 'unsupported') PH.ui.toast('This browser cannot use push notifications.', 'err');
        else if (message.indexOf('key-') === 0) PH.ui.toast('The Worker did not return a VAPID key (' + message + ').', 'err');
        else PH.ui.toast('Push could not start: ' + message, 'err');
      }
      enableButton.disabled = false;
      refresh();
    };

    const off = root.querySelector('[data-webpush-off]');
    if (off) off.onclick = async function () {
      try { await PH.webpush.disable(); PH.ui.toast('Notifications disabled for this device.', 'ok'); }
      catch (error) { PH.ui.toast('Could not unsubscribe: ' + ((error && error.message) || 'unknown'), 'err'); }
      refresh();
    };

    const testServer = root.querySelector('[data-webpush-test]');
    if (testServer) testServer.onclick = async function () {
      try { await PH.webpush.test(); PH.ui.toast('Test push sent from the Worker', 'ok'); }
      catch (error) { PH.ui.toast('Server test failed: ' + ((error && error.message) || 'unknown'), 'err'); }
    };
  }

  /* --------------------------------- drawer -------------------------------- */
  function renderDrawer() {
    const drawer = document.getElementById('drawer');
    if (!drawer.classList.contains('show')) return;
    if (!draft) draft = { accent: theme().accent };
    drawer.innerHTML =
      '<div class="drawer-head"><h2>Settings</h2><button class="modal-close" data-close-drawer aria-label="Close settings">' + PH.icon('close') + '</button></div>' +
      '<div class="drawer-body">' +
        customizeHtml() +
        appearanceHtml() +
        pushSectionHtml() +
        appSectionHtml() +
        permissionsSectionHtml() +
        widgetsSectionHtml() +
        '<section class="drawer-section" id="section-storage">' +
          '<h3>Storage Configuration</h3>' +
          '<p class="sub">One root folder. The app makes the subfolders.</p>' +
          storageSectionHtml() +
          '<label class="form-label" style="margin-top:18px">Where Your Files Live</label>' +
          storageModeHtml() +
        '</section>' +
        '<p class="tiny muted">PolyHex keeps structured data in this workspace and files in your folder. Notes are never copied to the account.</p>' +
      '</div>';
    PH.hydrateIcons(drawer);
    drawer.querySelector('[data-close-drawer]').onclick = closeSettings;
    bindCustomize(drawer);
    bindStorage(drawer);
    bindStorageMode(drawer);
    bindAppearance(drawer);
    bindReminders(drawer);
    bindWidgets(drawer);
    bindWebPush(drawer);
    bindPermissions(drawer);
    bindApp(drawer);
  }

  function openSettings(options) {
    draft = { accent: theme().accent };
    const drawer = document.getElementById('drawer');
    if (!drawer.classList.contains('show')) {
      drawer.innerHTML = '';
      PH.ui.openDrawer('<div class="drawer-head"><h2>Settings</h2><button class="modal-close" data-close-drawer aria-label="Close settings">' + PH.icon('close') + '</button></div><div class="drawer-body"></div>');
      renderDrawer();
    } else {
      renderDrawer();
    }
    const target = options && options.section;
    if (target) {
      const node = drawer.querySelector('#section-' + target);
      if (node) node.scrollIntoView({ block: 'start' });
    }
    if (!storageSubscribed) {
      storageSubscribed = true;
      PH.storage.onChange(function () { renderDrawer(); });
    }
  }

  function closeSettings() { PH.ui.closeDrawer(); }

  function pageSettingsHome(anchor, page) {
    const challengePage = page === 'challenges';
    PH.ui.popover({
      anchor: anchor,
      html: challengePage
        ? '<h4>Challenge settings</h4>' +
          '<button class="pop-row" data-edit-banner-image style="width:100%">' + PH.icon('image', 'ico-sm') + '<span>Edit banner image</span></button>' +
          '<div class="pop-foot"><button class="link-btn accent" data-all-settings>All settings</button></div>'
        : '<h4>Home settings</h4>' +
        '<button class="pop-row" data-home="quotes" style="width:100%"><span>Quotes and character</span></button>' +
        '<button class="pop-row" data-home="wallpaper" style="width:100%"><span>Wallpaper</span></button>' +
        '<button class="pop-row" data-home="shortcuts" style="width:100%"><span>Shortcuts and quick links</span></button>' +
        '<div class="pop-foot"><button class="link-btn accent" data-all-settings>All settings</button></div>',
      onMount: function (pop) {
        const editBannerImage = pop.querySelector('[data-edit-banner-image]');
        if (editBannerImage) editBannerImage.onclick = function () {
          PH.ui.closePopover();
          PH.pages.challenges.openBannerImageEditor();
        };
        pop.querySelectorAll('[data-home]').forEach(function (btn) {
          btn.onclick = function () {
            PH.ui.closePopover();
            const which = btn.dataset.home;
            if (which === 'quotes') PH.pages.home.openQuoteEditor();
            if (which === 'wallpaper') openSettings({ section: 'customize' });
            if (which === 'shortcuts') {
              PH.go('home');
              setTimeout(function () {
                const view = document.getElementById('view');
                if (view && PH.scrollToId) PH.scrollToId(view, 'shortcuts-section', 12);
              }, 80);
            }
          };
        });
        pop.querySelector('[data-all-settings]').onclick = function () { PH.ui.closePopover(); openSettings(); };
      },
    });
  }

  PH.settings = {
    openSettings: openSettings,
    closeSettings: closeSettings,
    openStorageSetup: openStorageSetup,
    pageSettingsHome: pageSettingsHome,
    renderDrawer: renderDrawer,
  };
})();
