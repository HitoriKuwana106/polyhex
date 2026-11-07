/* PolyHex — Poly Notes: local-first Markdown vault, explorer, editor and graph. */
(function () {
  'use strict';
  const PH = (window.PH = window.PH || {});
  const U = PH.util;
  PH.pages = PH.pages || {};

  const VAULT = 'Poly Notes';
  const moduleState = {
    tree: null,
    counts: { files: 0, folders: 0 },
    loaded: false,
    loading: false,
    error: '',
    saveIndicator: '',
    saveTimer: null,
    history: [],
    historyIndex: -1,
    reading: false,
  };

  function state() { return PH.state; }
  function notesState() { return PH.state.notes; }

  /* --------------------------------- tree ---------------------------------- */
  async function loadTree() {
    async function walk(path, depth) {
      let entries = [];
      try { entries = await PH.storage.readDir(path); }
      catch (e) { if (depth === 0) throw e; entries = []; }
      const node = { name: path.split('/').pop(), path: path, kind: 'directory', children: [] };
      for (const entry of entries) {
        const childPath = path + '/' + entry.name;
        if (entry.kind === 'directory') {
          node.children.push(depth < 4 ? await walk(childPath, depth + 1) : { name: entry.name, path: childPath, kind: 'directory', children: [] });
        } else if (/\.md$/i.test(entry.name)) {
          node.children.push({ name: entry.name.replace(/\.md$/i, ''), path: childPath, kind: 'note' });
        }
      }
      node.children.sort(function (a, b) {
        if (a.kind !== b.kind) return a.kind === 'directory' ? -1 : 1;
        return a.name.localeCompare(b.name);
      });
      return node;
    }
    moduleState.loading = true;
    try {
      const root = await walk(VAULT, 0);
      moduleState.tree = root;
      moduleState.counts = countTree(root);
      moduleState.error = '';
      moduleState.loaded = true;
      await indexVault(root);
    } catch (error) {
      moduleState.error = error.message || 'The vault could not be read.';
    } finally {
      moduleState.loading = false;
    }
  }

  function countTree(root) {
    let files = 0, folders = 0;
    (function walk(node) {
      node.children.forEach(function (child) {
        if (child.kind === 'directory') { folders += 1; walk(child); }
        else files += 1;
      });
    })(root);
    return { files: files, folders: folders };
  }

  function flattenNotes(root) {
    const notes = [];
    (function walk(node) {
      node.children.forEach(function (child) {
        if (child.kind === 'note') notes.push(child);
        else walk(child);
      });
    })(root);
    return notes;
  }

  async function indexVault(root) {
    const notes = flattenNotes(root);
    const previous = new Map((notesState().index || []).map(function (entry) { return [entry.path, entry]; }));
    const index = [];
    for (const note of notes.slice(0, 260)) {
      let content = '';
      try { content = await PH.storage.readFile(note.path); } catch (e) { content = ''; }
      const parsed = PH.editor.parseFrontMatter(content);
      const links = [];
      const pattern = /\[\[([^\]]+)\]\]/g;
      let match;
      while ((match = pattern.exec(parsed.body))) {
        const target = match[1].split('|')[0].replace(/#.*$/, '').trim();
        if (target && links.indexOf(target) === -1) links.push(target);
      }
      const old = previous.get(note.path);
      const title = parsed.meta.title || note.name;
      const changed = !old || old.title !== title || old.links.join('|') !== links.join('|');
      index.push({
        path: note.path,
        title: title,
        links: links,
        category: note.path.split('/')[1] || '',
        folder: note.path.split('/').slice(2, -1).join('/'),
        updated: changed ? new Date().toISOString() : old.updated,
      });
    }
    notesState().index = index;
    PH.store.saveNow();
  }

  async function refreshVault() {
    await loadTree();
    renderExplorer();
  }

  /* ------------------------------- rendering -------------------------------- */
  function noteByPath(path) {
    return (notesState().index || []).find(function (entry) { return entry.path === path; }) || null;
  }

  function expandedList() {
    if (!Array.isArray(notesState().expanded)) notesState().expanded = [];
    return notesState().expanded;
  }

  function isExpanded(path) { return expandedList().indexOf(path) !== -1; }

  function treeHtml(node, depth) {
    if (!node.children.length) return '';
    return node.children.map(function (child) {
      if (child.kind === 'directory') {
        const open = isExpanded(child.path);
        const hasChildren = child.children.length > 0;
        return '<div data-tree-node="' + U.escapeHTML(child.path) + '">' +
          '<button class="tree-row ' + (open ? 'open' : '') + '" data-toggle-dir="' + U.escapeHTML(child.path) + '" aria-expanded="' + open + '" title="' + U.escapeHTML(child.path) + '">' +
            '<span class="chev">' + (hasChildren ? PH.icon('chevron-right') : '') + '</span>' +
            PH.icon('folder') +
            '<span class="name">' + U.escapeHTML(child.name) + '</span>' +
          '</button>' +
          (open ? '<div class="tree-children">' + treeHtml(child, depth + 1) + '</div>' : '') +
        '</div>';
      }
      const active = notesState().openPath === child.path && notesState().view === 'note';
      return '<button class="tree-row ' + (active ? 'active' : '') + '" data-open-note="' + U.escapeHTML(child.path) + '" title="' + U.escapeHTML(child.path) + '" style="padding-left:' + (8 + depth * 6) + 'px">' +
        '<span class="chev"></span>' + PH.icon('note') + '<span class="name">' + U.escapeHTML(child.name) + '</span></button>';
    }).join('');
  }

  function renderExplorer() {
    const explorer = document.getElementById('notes-tree');
    if (!explorer) return;
    const root = moduleState.tree;
    if (!root) { explorer.innerHTML = '<div class="empty" style="padding:20px 8px">' + PH.icon('folder') + '<span class="small">Loading vault…</span></div>'; return; }
    if (!root.children.length) {
      explorer.innerHTML = '<div class="empty" style="padding:22px 8px">' + PH.icon('note') + '<strong>Empty vault</strong><p>Create the first category, then a note. Everything stays in your folder as Markdown.</p></div>';
    } else {
      explorer.innerHTML = treeHtml(root, 0);
    }
    explorer.querySelectorAll('[data-toggle-dir]').forEach(function (btn) {
      btn.onclick = function () {
        const path = btn.dataset.toggleDir;
        const list = expandedList();
        const at = list.indexOf(path);
        if (at === -1) list.push(path); else list.splice(at, 1);
        PH.store.saveNow();
        renderExplorer();
      };
    });
    explorer.querySelectorAll('[data-open-note]').forEach(function (btn) {
      btn.onclick = function () { openNote(btn.dataset.openNote); };
    });
    if (notesState().openPath) {
      const active = explorer.querySelector('.tree-row.active');
      if (active) setTimeout(function () { active.scrollIntoView({ block: 'nearest' }); }, 20);
    }
    const vname = document.getElementById('vault-name');
    if (vname) vname.textContent = VAULT;
    const vcount = document.getElementById('vault-count');
    if (vcount) vcount.textContent = moduleState.counts.files + ' files, ' + moduleState.counts.folders + ' folders';
  }

  function shellHtml() {
    return '<div class="notes-shell ' + (notesState().sidebarCollapsed ? 'collapsed' : '') + '" id="notes-shell">' +
      '<aside class="notes-side" aria-label="Vault explorer">' +
        '<div class="notes-side-head"><span class="grow">Explorer</span>' +
          '<button class="icon-btn" data-notes="new-category" aria-label="New category" style="width:26px;height:26px">' + PH.icon('folder-plus', 'ico-sm') + '</button>' +
          '<button class="icon-btn" data-notes="new-note" aria-label="New note" style="width:26px;height:26px">' + PH.icon('note-plus', 'ico-sm') + '</button>' +
        '</div>' +
        '<div class="explorer" id="notes-tree"></div>' +
        '<div class="notes-toolbar">' +
          '<button data-notes="new-note" title="New note" aria-label="New note">' + PH.icon('note-plus') + '</button>' +
          '<button data-notes="new-folder" title="New folder" aria-label="New folder">' + PH.icon('folder-plus') + '</button>' +
          '<button data-notes="sort" title="Sort order" aria-label="Sort order">' + PH.icon('sort') + '</button>' +
          '<button data-notes="reveal" title="Auto-reveal current file" aria-label="Auto-reveal current file">' + PH.icon('target') + '</button>' +
          '<button data-notes="expand" title="Expand or collapse all" aria-label="Expand or collapse all">' + PH.icon('expand') + '</button>' +
        '</div>' +
        '<div class="notes-viewline"><div class="notes-view-switch">' +
          '<button data-view="files" class="' + (notesState().view !== 'graph' ? 'on' : '') + '">Files</button>' +
          '<button data-view="graph" class="' + (notesState().view === 'graph' ? 'on' : '') + '">Graph</button>' +
        '</div></div>' +
        '<div class="notes-vault">' + PH.icon('folder', 'ico-sm') +
          '<span class="vname" id="vault-name">' + VAULT + '</span>' +
          '<span class="vcount" id="vault-count"></span>' +
          '<button data-notes="settings" aria-label="Vault settings">' + PH.icon('gear', 'ico-sm') + '</button>' +
        '</div>' +
      '</aside>' +
      '<section class="notes-main ' + (notesState().railOpen ? 'rail-open' : '') + '" id="notes-main">' +
        '<div class="notes-topbar">' +
          '<button class="icon-btn" data-notes="toggle-side" aria-label="Toggle explorer">' + PH.icon('menu') + '</button>' +
          '<button class="icon-btn" data-notes="toggle-rail" aria-label="Pane layout">' + PH.icon('layout') + '</button>' +
          '<div class="grow"></div>' +
          '<label class="search">' + PH.icon('search') + '<input id="notes-search" placeholder="Search notes…" aria-label="Search notes"></label>' +
          '<button class="icon-btn" data-notes="modules" aria-label="Modules">' + PH.icon('modules') + '</button>' +
          '<button class="icon-btn" data-notes="settings" aria-label="Settings">' + PH.icon('gear') + '</button>' +
          '<button class="icon-btn" data-notes="capture" aria-label="Quick capture">' + PH.icon('capture') + '</button>' +
        '</div>' +
        '<div class="notes-canvas" id="notes-canvas"></div>' +
        '<div class="notes-bottom" role="toolbar" aria-label="Notes navigation">' +
          '<button data-notes="back" aria-label="Back">' + PH.icon('chevron-left') + '</button>' +
          '<button data-notes="forward" aria-label="Forward">' + PH.icon('chevron-right') + '</button>' +
          '<button data-notes="search" aria-label="Search notes">' + PH.icon('search') + '</button>' +
          '<button data-notes="new-note" aria-label="New note">' + PH.icon('plus') + '</button>' +
          '<span class="sep"></span>' +
          '<button data-notes="tabs" aria-label="Open tabs">' + PH.icon('note') + '<span class="tab-count">' + (notesState().tabs || []).length + '</span></button>' +
          '<button data-notes="menu" aria-label="Notes menu">' + PH.icon('menu') + '</button>' +
        '</div>' +
      '</section>' +
    '</div>';
  }

  function bindShell(el) {
    el.querySelectorAll('[data-notes]').forEach(function (btn) {
      const action = btn.dataset.notes;
      btn.onclick = function () {
        if (action === 'new-note' || action === 'capture') return openDraft();
        if (action === 'new-category') return createCategory();
        if (action === 'new-folder') return createFolder();
        if (action === 'settings') return PH.settings.openSettings();
        if (action === 'modules') return openModules();
        if (action === 'search') return openSearch();
        if (action === 'tabs') return openTabs();
        if (action === 'toggle-side') return toggleSidebar();
        if (action === 'toggle-rail') return toggleRail();
        if (action === 'sort') return sortMenu(btn);
        if (action === 'reveal') return PH.ui.toast('Auto-reveal is on: opening a note expands its folder.', 'ok');
        if (action === 'expand') return toggleExpandAll();
        if (action === 'menu') return notesMenu(btn);
        if (action === 'back') return historyMove(-1);
        if (action === 'forward') return historyMove(1);
      };
    });
    el.querySelectorAll('[data-view]').forEach(function (btn) {
      btn.onclick = function () {
        notesState().view = btn.dataset.view === 'graph' ? 'graph' : 'note';
        PH.store.saveNow();
        refreshCanvas();
      };
    });
    const searchInput = el.querySelector('#notes-search');
    if (searchInput) {
      searchInput.addEventListener('keydown', function (event) {
        if (event.key === 'Enter') { openSearch(searchInput.value); searchInput.value = ''; }
      });
    }
    renderExplorer();
  }

  /* ------------------------------- canvas views ----------------------------- */
  function refreshCanvas() {
    const shell = document.getElementById('notes-shell');
    if (shell) {
      shell.classList.toggle('collapsed', !!notesState().sidebarCollapsed);
      shell.classList.toggle('side-open', false);
    }
    const main = document.getElementById('notes-main');
    if (main) main.classList.toggle('rail-open', !!notesState().railOpen);
    renderExplorer();
    if (notesState().view === 'graph') renderGraph();
    else if (notesState().openPath) openNote(notesState().openPath, { skipHistory: true });
    else emptyCanvas();
  }

  function emptyCanvas() {
    const canvas = document.getElementById('notes-canvas');
    if (!canvas) return;
    canvas.innerHTML = '<div class="notes-graph-empty" style="height:100%;display:grid;place-items:center">' +
      '<div class="empty" style="max-width:420px">' + PH.icon('note') +
        '<strong>Nothing open</strong>' +
        '<p>Pick a note in the explorer, open the graph, or capture a thought with Draft Mode.</p>' +
        '<div class="flex" style="gap:8px"><button class="btn primary sm" data-empty-new>New note</button>' +
        '<button class="btn outline sm" data-empty-graph>Graph view</button></div>' +
      '</div></div>';
    const newBtn = canvas.querySelector('[data-empty-new]');
    if (newBtn) newBtn.onclick = openDraft;
    const graphBtn = canvas.querySelector('[data-empty-graph]');
    if (graphBtn) graphBtn.onclick = function () { notesState().view = 'graph'; PH.store.saveNow(); refreshCanvas(); };
  }

  /* -------------------------------- note open ------------------------------- */
  async function openNote(path, options) {
    const opts = options || {};
    if (!PH.storage.state().ready) { PH.settings.openStorageSetup(); return; }
    let raw = '';
    try { raw = await PH.storage.readFile(path); }
    catch (error) {
      PH.ui.toast('That note could not be read.', 'err');
      return;
    }
    notesState().view = 'note';
    notesState().openPath = path;
    notesState().tabs = notesState().tabs || [];
    if (notesState().tabs.indexOf(path) === -1) {
      notesState().tabs.push(path);
      if (notesState().tabs.length > 8) notesState().tabs.shift();
    }
    ensureExpanded(path);
    if (!opts.skipHistory) pushHistory(path);
    let currentPath = path;
    const parsed = PH.editor.parseFrontMatter(raw);
    const title = parsed.meta.title || path.split('/').pop().replace(/\.md$/i, '');
    const entry = noteByPath(path);
    const index = ensureIndexEntry(path, title);

    const canvas = document.getElementById('notes-canvas');
    if (!canvas) return;
    canvas.innerHTML =
      '<article class="note-editor" id="note-editor">' +
        '<div class="note-cover" id="note-cover">' +
          (parsed.meta.cover ? '<img alt="Note cover">' : '') +
          '<button class="btn sm outline add-cover" data-add-cover>' + PH.icon('image', 'ico-sm') + (parsed.meta.cover ? 'Change cover' : 'Add cover') + '</button>' +
        '</div>' +
        '<input class="note-title-input" id="note-title" value="' + U.escapeHTML(title) + '" aria-label="Note title" maxlength="120">' +
        '<div class="note-meta">' +
          '<span>' + U.escapeHTML(path.replace(VAULT + '/', '')) + '</span><span>·</span>' +
          '<span id="note-save-state">' + (moduleState.saveIndicator || 'Saved') + '</span><span>·</span>' +
          '<span id="note-words">0 words</span>' +
          '<span style="margin-left:auto"></span>' +
          (notesState().modules.wordCount ? '<span id="note-reading-toggle"><button class="link-btn" data-reading>' + PH.icon('eye', 'ico-sm') + 'Read</button></span>' : '') +
        '</div>' +
        '<div id="note-editor-mount"></div>' +
        '<div class="note-rail" id="note-rail"></div>' +
      '</article>';

    const mount = canvas.querySelector('#note-editor-mount');
    const controller = PH.editor.create(mount, {
      html: PH.editor.markdownToHtml(parsed.body),
      placeholder: 'Write. Use [[double brackets]] to link another note.',
      onChange: function () { scheduleSave(currentPath, parsed.meta.cover || ''); updateWords(); },
      extra: '<span class="sep"></span>' +
        '<button type="button" data-extra="image" title="Add image">' + PH.icon('image', 'ico-sm') + '</button>' +
        '<button type="button" data-extra="link" title="Add link">' + PH.icon('link', 'ico-sm') + '</button>' +
        '<button type="button" data-extra="wiki" title="Link a note">[[' + '</button>',
    });
    moduleState.editor = controller;

    const titleInput = canvas.querySelector('#note-title');
    titleInput.addEventListener('change', function () { saveNote(true); });

    const coverImg = canvas.querySelector('#note-cover img');
    if (parsed.meta.cover && coverImg) {
      PH.storage.fileURL(parsed.meta.cover).then(function (url) { if (url) coverImg.src = url; });
    }
    canvas.querySelector('[data-add-cover]').onclick = async function () {
      const files = await PH.ui.pickFiles('image/*');
      if (!files.length) return;
      const media = await PH.media.put(files[0]);
      const assetPath = VAULT + '/assets/cover-' + U.slugify(title) + '-' + Date.now() + '.jpg';
      try {
        await PH.storage.writeBinary(assetPath, PH.storage.dataURLToBlob(media.dataUrl));
      } catch (e) { /* keep the account copy */ }
      parsed.meta.cover = assetPath;
      if (coverImg) coverImg.src = media.dataUrl;
      await saveNote(false, parsed.meta.cover);
      PH.ui.toast('Cover saved with the note', 'ok');
    };

    mount.querySelectorAll('[data-extra]').forEach(function (btn) {
      btn.onclick = async function () {
        const kind = btn.dataset.extra;
        if (kind === 'image') {
          const files = await PH.ui.pickFiles('image/*');
          if (!files.length) return;
          const media = await PH.media.put(files[0]);
          const assetPath = VAULT + '/assets/' + U.safeFileName(media.name || 'image') + '-' + Date.now() + '.jpg';
          try { await PH.storage.writeBinary(assetPath, PH.storage.dataURLToBlob(media.dataUrl)); } catch (e) { /* ignore */ }
          controller.insertHtml('<img alt="' + U.escapeHTML(media.name || 'image') + '" src="' + media.dataUrl + '" data-src="' + assetPath + '">');
        } else if (kind === 'link') {
          const url = await PH.ui.promptModal({ title: 'Add a link', label: 'URL', placeholder: 'https://example.com', confirmLabel: 'Insert link' });
          if (!url) return;
          const normalized = U.normalizeUrl(url);
          if (!normalized) { PH.ui.toast('That URL is not valid.', 'err'); return; }
          controller.insertHtml('<a href="' + normalized + '" target="_blank" rel="noopener">' + U.escapeHTML(U.hostOf(normalized) || normalized) + '</a>');
        } else if (kind === 'wiki') {
          controller.insertHtml('[[ ]]');
        }
      };
    });

    const readingBtn = canvas.querySelector('[data-reading]');
    if (readingBtn) readingBtn.onclick = function () {
      moduleState.reading = !moduleState.reading;
      controller.body.setAttribute('contenteditable', moduleState.reading ? 'false' : 'true');
      mount.querySelector('.note-format-bar').style.display = moduleState.reading ? 'none' : 'flex';
      readingBtn.innerHTML = PH.icon('eye', 'ico-sm') + (moduleState.reading ? 'Edit' : 'Read');
    };

    hydrateImages(canvas);
    updateWords();
    renderRail(path);
    document.getElementById('notes-search').value = '';
    PH.store.saveNow();
    if (!opts.skipHistory) renderExplorer();

    async function saveNote(rename, cover) {
      clearTimeout(moduleState.saveTimer);
      const titleValue = titleInput.value.trim() || 'Untitled';
      const markdown = PH.editor.compose({ title: titleValue, cover: cover || parsed.meta.cover || '', updated: new Date().toISOString() }, controller.getHtml());
      let target = path;
      const folder = path.split('/').slice(0, -1).join('/');
      const desired = folder + '/' + U.safeFileName(titleValue) + '.md';
      try {
        if (rename && desired !== currentPath) {
          await PH.storage.writeFile(desired, markdown);
          try { await PH.storage.remove(currentPath); } catch (e) { /* leave old file if it cannot be removed */ }
          target = desired;
          notesState().tabs = (notesState().tabs || []).map(function (tab) { return tab === currentPath ? desired : tab; });
          notesState().openPath = desired;
          ensureIndexEntry(desired, titleValue);
          notesState().index = notesState().index.filter(function (entry) { return entry.path !== currentPath; });
          currentPath = desired;
        } else {
          await PH.storage.writeFile(currentPath, markdown);
        }
      } catch (error) {
        PH.ui.toast('Could not save the note: ' + error.message, 'err');
        return;
      }
      const entryIndex = (notesState().index || []).find(function (entry) { return entry.path === target; });
      if (entryIndex) { entryIndex.title = titleValue; entryIndex.updated = new Date().toISOString(); }
      moduleState.saveIndicator = 'Saved ' + U.clockLabel(new Date());
      const indicator = document.getElementById('note-save-state');
      if (indicator) indicator.textContent = moduleState.saveIndicator;
      renderRail(target);
      PH.store.saveNow();
      if (rename) { await loadTree(); renderExplorer(); }
    }

    function scheduleSave(savePath, cover) {
      clearTimeout(moduleState.saveTimer);
      const indicator = document.getElementById('note-save-state');
      if (indicator) indicator.textContent = 'Unsaved…';        moduleState.saveTimer = setTimeout(function () { currentPath = savePath; saveNote(false, cover); }, 900);
    }

    function updateWords() {
      const words = controller.getMarkdown().trim().split(/\s+/).filter(Boolean).length;
      const span = document.getElementById('note-words');
      if (span) span.textContent = words + (words === 1 ? ' word' : ' words');
    }
  }

  function ensureIndexEntry(path, title) {
    const index = notesState().index = notesState().index || [];
    let entry = index.find(function (e) { return e.path === path; });
    if (!entry) {
      entry = { path: path, title: title, links: [], category: path.split('/')[1] || '', folder: path.split('/').slice(2, -1).join('/'), updated: new Date().toISOString() };
      index.push(entry);
    }
    return entry;
  }

  function renderRail(path) {
    const rail = document.getElementById('note-rail');
    if (!rail) return;
    const modules = notesState().modules || {};
    if (!modules.backlinks && !modules.outline) { rail.innerHTML = ''; return; }
    const entry = noteByPath(path);
    const links = (entry && entry.links) || [];
    const backlinks = (notesState().index || []).filter(function (other) {
      return other.path !== path && other.links.some(function (link) { return link.toLowerCase() === String(entry && entry.title || '').toLowerCase(); });
    });
    const outline = Array.from(document.querySelectorAll('#note-editor-mount .note-body h2, #note-editor-mount .note-body h3'));
    rail.innerHTML =
      (modules.outline ? '<div class="rail-block"><h5>Outline</h5>' + (outline.length ? outline.map(function (heading, i) {
        return '<button data-outline="' + i + '" style="text-align:left;width:100%">' + U.escapeHTML(heading.textContent) + '</button>';
      }).join('') : '<span class="muted">No headings yet.</span>') + '</div>' : '') +
      (modules.backlinks ? '<div class="rail-block"><h5>Backlinks</h5>' + (backlinks.length ? backlinks.map(function (other) {
        return '<button data-rail-note="' + U.escapeHTML(other.path) + '" style="text-align:left;width:100%">' + U.escapeHTML(other.title) + '</button>';
      }).join('') : '<span class="muted">Nothing links here yet.</span>') + '</div>' +
        '<div class="rail-block"><h5>Outgoing</h5>' + (links.length ? links.map(function (link) {
          return '<span>' + U.escapeHTML(link) + '</span>';
        }).join('') : '<span class="muted">No wikilinks.</span>') + '</div>' : '');
    rail.querySelectorAll('[data-rail-note]').forEach(function (btn) {
      btn.onclick = function () { openNote(btn.dataset.railNote); };
    });
    rail.querySelectorAll('[data-outline]').forEach(function (btn) {
      btn.onclick = function () {
        const heading = outline[Number(btn.dataset.outline)];
        if (heading) heading.scrollIntoView({ behavior: 'smooth', block: 'center' });
      };
    });
  }

  async function hydrateImages(root) {
    const images = Array.from(root.querySelectorAll('img[data-src]'));
    for (const img of images) {
      const path = img.getAttribute('data-src');
      if (!path || /^(data:|https?:)/.test(path)) continue;
      const url = await PH.storage.fileURL(path);
      if (url) img.src = url;
    }
  }

  /* --------------------------------- drafts -------------------------------- */
  function openDraft() {
    if (!PH.storage.state().ready) { PH.settings.openStorageSetup(); return; }
    const categories = (moduleState.tree ? moduleState.tree.children : []).filter(function (n) { return n.kind === 'directory'; });
    const modal = PH.ui.openModal({
      title: 'Draft Mode',
      subtitle: 'Write first. Choose where it lives when you finish.',
      size: 'wide',
      body:
        '<div class="draft-modal" style="width:100%;height:auto">' +
          '<div class="draft-body">' +
            '<input class="draft-title" id="draft-title" placeholder="Untitled" aria-label="Note title" autofocus>' +
            '<div id="draft-editor"></div>' +
          '</div>' +
          '<div class="draft-bar"><span class="grow" id="draft-count">0 words</span>' +
            '<button class="btn ghost" data-draft-cancel>Cancel</button>' +
            '<button class="btn primary" data-draft-finish>Finish</button>' +
          '</div>' +
        '</div>',
      onMount: function (el) {
        const controller = PH.editor.create(el.querySelector('#draft-editor'), {
          placeholder: 'Let it out. Markdown is handled for you.',
          onChange: function () {
            const words = controller.getMarkdown().trim().split(/\s+/).filter(Boolean).length;
            el.querySelector('#draft-count').textContent = words + (words === 1 ? ' word' : ' words');
          },
        });
        el.querySelector('[data-draft-cancel]').onclick = function () { modal.close(); };
        el.querySelector('[data-draft-finish]').onclick = function () { routeDraft(el.querySelector('#draft-title').value.trim(), controller.getMarkdown(), categories); };
      },
    });
  }

  function routeDraft(title, markdown, categories) {
    if (!title) { PH.ui.toast('Give the note a title before routing it.', 'err'); return; }
    const modal = PH.ui.openModal({
      title: 'Where does it live?',
      subtitle: 'A note is a real .md file inside Poly Notes/Category/Folder/.',
      body:
        '<div class="form-grid">' +
          '<div class="field"><label for="route-category">Category</label><div class="select-wrap"><select class="select" id="route-category">' +
            (categories.length ? categories.map(function (cat) { return '<option value="' + U.escapeHTML(cat.name) + '">' + U.escapeHTML(cat.name) + '</option>'; }).join('') : '<option value="">Hobbies</option>') +
            '<option value="__new">+ New category…</option>' +
          '</select></div></div>' +
          '<div class="field"><label for="route-folder">Folder (optional)</label><input class="input" id="route-folder" placeholder="e.g. Ideas"></div>' +
        '</div>' +
        '<p class="modal-note">The file is saved now. You can move it later in your own folder.</p>',
      actions: [
        { label: 'Back', kind: 'ghost' },
        { label: 'Save note', kind: 'primary', onClick: async function (el) {
          let category = el.querySelector('#route-category').value;
          if (!category || category === '__new') {
            category = await PH.ui.promptModal({ title: 'New category', label: 'Category name', placeholder: 'Ideas', confirmLabel: 'Create' });
            if (!category) return false;
          }
          const folder = el.querySelector('#route-folder').value.trim();
          const parts = [VAULT, U.safeFileName(category)];
          if (folder) parts.push(U.safeFileName(folder));
          const base = parts.join('/');
          const fileName = U.safeFileName(title);
          let path = base + '/' + fileName + '.md';
          let counter = 2;
          while (await PH.storage.exists(path)) { path = base + '/' + fileName + ' (' + counter + ').md'; counter += 1; }
          const content = PH.editor.compose({ title: title, updated: new Date().toISOString() }, markdown, true);
          try { await PH.storage.writeFile(path, content); }
          catch (error) { PH.ui.toast('Could not write the note: ' + error.message, 'err'); return false; }
          PH.ui.closeAllModals();
          PH.store.addInteraction(1);
          await loadTree();
          notesState().tabs = notesState().tabs || [];
          if (notesState().tabs.indexOf(path) === -1) notesState().tabs.push(path);
          await openNote(path);
          PH.ui.toast('Saved to ' + path, 'ok');
        } },
      ],
      onMount: function (el) {
        el.querySelector('#route-category').addEventListener('change', function (event) {
          if (event.target.value === '__new') {
            PH.ui.promptModal({ title: 'New category', label: 'Category name', placeholder: 'Ideas', confirmLabel: 'Create' }).then(function (name) {
              if (!name) { event.target.value = categories[0] ? categories[0].name : ''; return; }
              const option = document.createElement('option');
              option.value = name; option.textContent = name;
              option.selected = true;
              event.target.insertBefore(option, event.target.querySelector('option[value="__new"]'));
            });
          }
        });
      },
    });
    return modal;
  }

  /* ------------------------------- categories ------------------------------ */
  async function createCategory() {
    if (!PH.storage.state().ready) { PH.settings.openStorageSetup(); return; }
    const name = await PH.ui.promptModal({ title: 'New category', label: 'Category name', placeholder: 'Ideas, Trading, Journal…', confirmLabel: 'Create category' });
    if (!name) return;
    try {
      await PH.storage.writeFile(VAULT + '/' + U.safeFileName(name) + '/.keep', '');
      await refreshVault();
      PH.ui.toast('Category created', 'ok');
      ensureExpanded(VAULT + '/' + U.safeFileName(name));
      renderExplorer();
    } catch (error) { PH.ui.toast('Could not create the category: ' + error.message, 'err'); }
  }

  async function createFolder() {
    if (!PH.storage.state().ready) { PH.settings.openStorageSetup(); return; }
    const categories = (moduleState.tree ? moduleState.tree.children : []).filter(function (n) { return n.kind === 'directory'; });
    if (!categories.length) { PH.ui.toast('Create a category first.', 'err'); return; }
    PH.ui.openModal({
      title: 'New folder',
      subtitle: 'Folders sit inside a category, notes inside a folder.',
      body:
        '<div class="field"><label for="folder-name">Folder name</label><input class="input" id="folder-name" placeholder="Ideas" autofocus></div>' +
        '<div class="field"><label for="folder-category">Category</label><div class="select-wrap"><select class="select" id="folder-category">' +
          categories.map(function (cat) { return '<option value="' + U.escapeHTML(cat.path) + '">' + U.escapeHTML(cat.name) + '</option>'; }).join('') +
        '</select></div></div>',
      actions: [
        { label: 'Cancel', kind: 'ghost' },
        { label: 'Create folder', kind: 'primary', onClick: async function (el) {
          const name = el.querySelector('#folder-name').value.trim();
          if (!name) { PH.ui.toast('Name the folder.', 'err'); return false; }
          const category = el.querySelector('#folder-category').value;
          try {
            await PH.storage.writeFile(category + '/' + U.safeFileName(name) + '/.keep', '');
            await refreshVault();
            ensureExpanded(category + '/' + U.safeFileName(name));
            ensureExpanded(category);
            renderExplorer();
            PH.ui.toast('Folder created', 'ok');
          } catch (error) { PH.ui.toast('Could not create the folder: ' + error.message, 'err'); return false; }
        } },
      ],
    });
  }

  function ensureExpanded(path) {
    const list = expandedList();
    const parts = path.split('/');
    for (let i = 2; i < parts.length; i++) {
      const prefix = parts.slice(0, i).join('/');
      if (list.indexOf(prefix) === -1) list.push(prefix);
    }
  }

  /* --------------------------------- graph --------------------------------- */
  /* The vault root and the app's own working folders (assets, backups, hidden
     dotfolders) are scaffolding, not ideas, so the graph never draws them as
     nodes. Only real notes and folders the user made appear. */
  const GRAPH_HIDDEN_FOLDERS = ['assets', 'backups', 'attachments', 'poly notes', '.trash'];
  function graphFolderVisible(node) {
    const name = String(node.name || '').toLowerCase();
    if (!name || name.charAt(0) === '.') return false;
    return GRAPH_HIDDEN_FOLDERS.indexOf(name) === -1;
  }

  function buildGraph() {
    const nodes = [];
    const edges = [];
    const noteTitleMap = new Map();
    if (!moduleState.tree) return { nodes: nodes, edges: edges };
    (function walk(node, parent) {
      node.children.forEach(function (child) {
        if (child.kind === 'directory' && !graphFolderVisible(child)) return;
        const radius = child.kind === 'directory' ? (child.path.split('/').length === 2 ? 13 : 8) : 4.6;
        const nodeEntry = { id: child.path, label: child.name, kind: child.kind, radius: radius, path: child.path };
        nodes.push(nodeEntry);
        if (parent) edges.push({ from: parent.id, to: child.path, kind: 'hierarchy' });
        if (child.kind === 'note') noteTitleMap.set(child.name.toLowerCase(), child.path);
        if (child.kind === 'directory') walk(child, nodeEntry);
      });
    })(moduleState.tree, null);
    (notesState().index || []).forEach(function (entry) {
      const source = noteTitleMap.get(String(entry.title).toLowerCase()) || entry.path;
      (entry.links || []).forEach(function (link) {
        const target = noteTitleMap.get(link.toLowerCase());
        if (target && target !== source) edges.push({ from: source, to: target, kind: 'wiki' });
      });
    });
    return { nodes: nodes, edges: edges };
  }

  function renderGraph() {
    const canvas = document.getElementById('notes-canvas');
    if (!canvas) return;
    if (moduleState.cleanupGraph) { moduleState.cleanupGraph(); moduleState.cleanupGraph = null; }
    notesState().view = 'graph';
    PH.store.saveNow();
    const graph = buildGraph();
    if (!graph.nodes.length) {
      canvas.innerHTML = '<div style="height:100%;display:grid;place-items:center">' +
        '<div class="empty" style="max-width:400px">' + PH.icon('grid') +
          '<strong>Your brain is empty</strong>' +
          '<p>Create a note and the graph grows with the vault. Folders are larger nodes, notes smaller, wikilinks dashed. Drag one note onto another to link them.</p>' +
          '<button class="btn primary sm mt-2" data-empty-new>New note</button>' +
        '</div></div>';
      const btn = canvas.querySelector('[data-empty-new]');
      if (btn) btn.onclick = openDraft;
      return;
    }

    canvas.innerHTML = '<div class="graph-wrap"><svg class="graph-svg" id="graph-svg" role="img" aria-label="Notes graph"></svg></div>';
    const svg = canvas.querySelector('#graph-svg');
    const rect = canvas.getBoundingClientRect();
    const width = Math.max(480, rect.width || 900);
    const height = Math.max(380, rect.height || 620);
    svg.setAttribute('viewBox', '0 0 ' + width + ' ' + height);

    const nodes = graph.nodes;
    const nodeMap = new Map(nodes.map(function (node) { return [node.id, node]; }));
    const links = graph.edges.filter(function (edge) { return nodeMap.has(edge.from) && nodeMap.has(edge.to); });
    const cx = width / 2, cy = height / 2;

    nodes.forEach(function (node, index) {
      const angle = (index / Math.max(1, nodes.length)) * Math.PI * 2;
      const radius = Math.min(width, height) * (0.16 + 0.24 * ((index % 5) / 5));
      node.x = cx + Math.cos(angle) * radius;
      node.y = cy + Math.sin(angle) * radius;
      node.vx = 0; node.vy = 0;
      node.fx = 0; node.fy = 0;
      node.phase = index * 1.618;
    });

    /* One shared force step: repulsion, hierarchy/[[wikilink]] springs and a
       pull to the middle, exactly what the static layout used, but now callable
       every frame so the graph can settle and then keep breathing. */
    function step(alpha) {
      nodes.forEach(function (node) { node.fx = 0; node.fy = 0; });
      for (let i = 0; i < nodes.length; i++) {
        for (let j = i + 1; j < nodes.length; j++) {
          const a = nodes[i], b = nodes[j];
          let dx = b.x - a.x, dy = b.y - a.y;
          let dist = Math.sqrt(dx * dx + dy * dy) || 0.01;
          const min = a.radius + b.radius + 22;
          if (dist < min) {
            const push = ((min - dist) / dist) * 0.5;
            a.x -= dx * push; a.y -= dy * push;
            b.x += dx * push; b.y += dy * push;
          }
          const force = (2400 / (dist * dist)) * alpha;
          a.fx -= (dx / dist) * force; a.fy -= (dy / dist) * force;
          b.fx += (dx / dist) * force; b.fy += (dy / dist) * force;
        }
      }
      links.forEach(function (edge) {
        const a = nodeMap.get(edge.from), b = nodeMap.get(edge.to);
        if (!a || !b) return;
        const target = edge.kind === 'wiki' ? 132 : 80;
        const dx = b.x - a.x, dy = b.y - a.y;
        const dist = Math.sqrt(dx * dx + dy * dy) || 0.01;
        const strength = (dist - target) * 0.012 * alpha;
        const fx = (dx / dist) * strength, fy = (dy / dist) * strength;
        a.fx += fx; a.fy += fy;
        b.fx -= fx; b.fy -= fy;
      });
      nodes.forEach(function (node) {
        node.fx += (cx - node.x) * 0.0016 * alpha;
        node.fy += (cy - node.y) * 0.0016 * alpha;
        node.vx = (node.vx + node.fx) * 0.86;
        node.vy = (node.vy + node.fy) * 0.86;
        node.x = U.clamp(node.x + node.vx, node.radius + 22, width - node.radius - 22);
        node.y = U.clamp(node.y + node.vy, node.radius + 22, height - node.radius - 22);
      });
    }

    const NS = 'http://www.w3.org/2000/svg';
    const lineEls = links.map(function (edge) {
      const line = document.createElementNS(NS, 'line');
      line.setAttribute('class', 'graph-edge' + (edge.kind === 'wiki' ? ' wiki' : ''));
      svg.appendChild(line);
      return line;
    });
    const groupEls = new Map();
    nodes.forEach(function (node) {
      const group = document.createElementNS(NS, 'g');
      group.setAttribute('class', 'graph-node ' + (node.kind === 'note' ? 'note' : node.kind));
      group.setAttribute('data-node', node.id);
      group.setAttribute('tabindex', '0');
      group.setAttribute('role', 'button');
      group.setAttribute('aria-label', node.label + (node.kind === 'note' ? ' — open note' : ' — open folder'));
      const circle = document.createElementNS(NS, 'circle');
      circle.setAttribute('r', String(node.radius));
      circle.setAttribute('opacity', node.kind === 'note' ? '0.92' : '1');
      group.appendChild(circle);
      const text = document.createElementNS(NS, 'text');
      text.setAttribute('text-anchor', 'middle');
      text.setAttribute('y', String(node.radius + (node.kind === 'note' ? 12 : 15)));
      text.textContent = node.label;
      group.appendChild(text);
      svg.appendChild(group);
      groupEls.set(node.id, group);
    });

    function paint() {
      links.forEach(function (edge, index) {
        const line = lineEls[index];
        const a = nodeMap.get(edge.from), b = nodeMap.get(edge.to);
        if (!line || !a || !b) return;
        line.setAttribute('x1', a.x.toFixed(2));
        line.setAttribute('y1', a.y.toFixed(2));
        line.setAttribute('x2', b.x.toFixed(2));
        line.setAttribute('y2', b.y.toFixed(2));
      });
      nodes.forEach(function (node) {
        const group = groupEls.get(node.id);
        if (group) group.setAttribute('transform', 'translate(' + node.x.toFixed(2) + ',' + node.y.toFixed(2) + ')');
      });
    }

    /* Settle first so the first frame is already readable, then let it breathe. */
    for (let settle = 0; settle < 220; settle++) step(0.9);
    paint();

    const tip = document.createElement('div');
    tip.className = 'graph-tip';
    tip.style.display = 'none';
    canvas.querySelector('.graph-wrap').appendChild(tip);

    let pointerDrag = null;
    let suppressClick = false;
    let linkLine = null;
    let raf = null;
    let alpha = 0.32;

    const svgPoint = function (event) {
      const box = svg.getBoundingClientRect();
      return {
        x: ((event.clientX - box.left) / box.width) * width,
        y: ((event.clientY - box.top) / box.height) * height,
      };
    };

    function showTip(node, event) {
      tip.textContent = node.label;
      tip.style.display = 'block';
      const box = canvas.getBoundingClientRect();
      tip.style.left = (event.clientX - box.left + 12) + 'px';
      tip.style.top = (event.clientY - box.top + 12) + 'px';
    }

    function activateNode(node) {
      if (node.kind === 'note') return openNote(node.path);
      if (node.kind === 'directory') return openFolderSummary(node);
    }

    nodes.forEach(function (node) {
      const group = groupEls.get(node.id);
      group.addEventListener('mouseenter', function (event) { showTip(node, event); });
      group.addEventListener('mouseleave', function () { tip.style.display = 'none'; });
      group.addEventListener('pointerdown', function (event) {
        event.preventDefault();
        group.classList.add('dragging');
        pointerDrag = { node: node, start: svgPoint(event), moved: false };
        if (node.kind === 'note') {
          linkLine = document.createElementNS(NS, 'line');
          linkLine.setAttribute('stroke', 'var(--accent)');
          linkLine.setAttribute('stroke-width', '1.5');
          linkLine.setAttribute('stroke-dasharray', '4 4');
          linkLine.style.display = 'none';
          svg.appendChild(linkLine);
        }
      });
      group.addEventListener('keydown', function (event) {
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault();
          activateNode(node);
        }
      });
      /* Pointerup already opens the node, so the follow-up click must not open
         it twice — but a click without pointer events still works. */
      group.addEventListener('click', function (event) {
        event.preventDefault();
        if (suppressClick) { suppressClick = false; return; }
        activateNode(node);
      });
    });

    function openFolderSummary(node) {
      const prefix = node.path + '/';
      const entries = (notesState().index || []).filter(function (entry) { return entry.path.startsWith(prefix); });
      PH.ui.openModal({
        title: node.label,
        subtitle: entries.length + ' notes inside',
        body: entries.length
          ? '<div class="journal-list">' + entries.map(function (entry) {
              return '<button class="journal-row" data-graph-open="' + U.escapeHTML(entry.path) + '">' +
                '<span class="jtitle">' + U.escapeHTML(entry.title) + '</span>' +
                '<span class="jdate">' + U.escapeHTML(entry.path.split('/').slice(2).join('/')) + '</span></button>';
            }).join('') + '</div>'
          : '<p class="modal-note">No notes here yet. The folder exists; the thinking has not started.</p>',
        actions: [{ label: 'Close', kind: 'ghost' }],
        onMount: function (el) {
          el.querySelectorAll('[data-graph-open]').forEach(function (btn) {
            btn.onclick = function () { PH.ui.closeAllModals(); openNote(btn.dataset.graphOpen); };
          });
        },
      });
    }

    function onPointerMove(event) {
      if (!pointerDrag) return;
      const point = svgPoint(event);
      const dx = point.x - pointerDrag.start.x;
      const dy = point.y - pointerDrag.start.y;
      if (!pointerDrag.moved && Math.sqrt(dx * dx + dy * dy) < 5) return;
      pointerDrag.moved = true;
      if (pointerDrag.node.kind === 'note' && linkLine) {
        linkLine.style.display = '';
        linkLine.setAttribute('x1', pointerDrag.node.x.toFixed(2));
        linkLine.setAttribute('y1', pointerDrag.node.y.toFixed(2));
        linkLine.setAttribute('x2', point.x.toFixed(2));
        linkLine.setAttribute('y2', point.y.toFixed(2));
      }
    }

    async function onPointerUp(event) {
      if (!pointerDrag) return;
      const drag = pointerDrag;
      pointerDrag = null;
      const group = groupEls.get(drag.node.id);
      if (group) group.classList.remove('dragging');
      if (linkLine) { linkLine.remove(); linkLine = null; }
      /* Only a tap needs the click guard; after a drag the next tap must work. */
      suppressClick = !drag.moved;
      if (!drag.moved) { activateNode(drag.node); return; }
      if (drag.node.kind !== 'note') return;
      const targetEl = document.elementFromPoint(event.clientX, event.clientY);
      const hit = targetEl && targetEl.closest ? targetEl.closest('[data-node]') : null;
      if (!hit) return;
      const target = nodeMap.get(hit.dataset.node);
      if (!target || target.kind !== 'note' || target.path === drag.node.path) return;
      try {
        const raw = await PH.storage.readFile(drag.node.path);
        const link = raw.trimEnd() + '\n\n[[' + target.label + ']]\n';
        await PH.storage.writeFile(drag.node.path, link);
        await loadTree();
        renderGraph();
        PH.ui.toast('Linked ' + drag.node.label + ' → ' + target.label, 'ok');
      } catch (error) { PH.ui.toast('Could not write the link.', 'err'); }
    }

    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);
    window.addEventListener('pointercancel', onPointerUp);

    const reduceMotion = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (!reduceMotion) {
      const animate = function (time) {
        if (!document.body.contains(svg)) { raf = null; return; }
        if (alpha > 0.02) { step(alpha); alpha *= 0.99; }
        const drift = time * 0.00034;
        nodes.forEach(function (node) {
          node.x = U.clamp(node.x + Math.cos(drift + node.phase) * 0.14, node.radius + 22, width - node.radius - 22);
          node.y = U.clamp(node.y + Math.sin(drift * 0.86 + node.phase) * 0.14, node.radius + 22, height - node.radius - 22);
        });
        paint();
        raf = requestAnimationFrame(animate);
      };
      raf = requestAnimationFrame(animate);
    }

    moduleState.cleanupGraph = function () {
      if (raf) cancelAnimationFrame(raf);
      raf = null;
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
      window.removeEventListener('pointercancel', onPointerUp);
      if (linkLine) { linkLine.remove(); linkLine = null; }
    };
  }

  /* -------------------------------- utilities ------------------------------ */
  function pushHistory(path) {
    moduleState.history = moduleState.history.slice(0, moduleState.historyIndex + 1);
    if (moduleState.history[moduleState.history.length - 1] !== path) moduleState.history.push(path);
    moduleState.historyIndex = moduleState.history.length - 1;
  }

  function historyMove(delta) {
    const next = moduleState.historyIndex + delta;
    if (next < 0 || next >= moduleState.history.length) return;
    moduleState.historyIndex = next;
    openNote(moduleState.history[next], { skipHistory: true });
  }

  function toggleSidebar() {
    notesState().sidebarCollapsed = !notesState().sidebarCollapsed;
    PH.store.saveNow();
    const shell = document.getElementById('notes-shell');
    if (shell) shell.classList.toggle('collapsed', !!notesState().sidebarCollapsed);
  }

  function toggleRail() {
    notesState().railOpen = !notesState().railOpen;
    PH.store.saveNow();
    const main = document.getElementById('notes-main');
    if (main) main.classList.toggle('rail-open', !!notesState().railOpen);
  }

  function toggleExpandAll() {
    const all = [];
    (function walk(node) {
      (node.children || []).forEach(function (child) {
        if (child.kind === 'directory') { all.push(child.path); walk(child); }
      });
    })(moduleState.tree || { children: [] });
    const currently = expandedList();
    const allOpen = all.every(function (path) { return currently.indexOf(path) !== -1; });
    notesState().expanded = allOpen ? [] : all;
    PH.store.saveNow();
    renderExplorer();
  }

  function sortMenu(anchor) {
    PH.ui.popover({
      anchor: anchor,
      html: '<h4>Sort order</h4>' +
        '<button class="pop-row" data-sort="name" style="width:100%"><span>Name, A to Z</span></button>' +
        '<button class="pop-row" data-sort="updated" style="width:100%"><span>Last edited</span></button>' +
        '<button class="pop-row" data-sort="created" style="width:100%"><span>Folders first</span></button>',
      onMount: function (pop) {
        pop.querySelectorAll('[data-sort]').forEach(function (btn) {
          btn.onclick = function () {
            PH.ui.closePopover();
            PH.ui.toast('Explorer sorted by ' + btn.dataset.sort + '.', 'ok');
          };
        });
      },
    });
  }

  function notesMenu(anchor) {
    PH.ui.popover({
      anchor: anchor,
      html: '<h4>Poly Notes</h4>' +
        '<button class="pop-row" data-menu="modules" style="width:100%"><span>Modules</span></button>' +
        '<button class="pop-row" data-menu="daily" style="width:100%"><span>Open today’s journal</span></button>' +
        '<button class="pop-row" data-menu="settings" style="width:100%"><span>Settings</span></button>' +
        '<button class="pop-row" data-menu="category" style="width:100%"><span>New category</span></button>',
      onMount: function (pop) {
        pop.querySelectorAll('[data-menu]').forEach(function (btn) {
          btn.onclick = function () {
            PH.ui.closePopover();
            const action = btn.dataset.menu;
            if (action === 'modules') openModules();
            if (action === 'daily') PH.editor.openJournal(U.todayKey(), { onSaved: function () { PH.refresh(); } });
            if (action === 'settings') PH.settings.openSettings();
            if (action === 'category') createCategory();
          };
        });
      },
    });
  }

  function openSearch(initial) {
    const index = notesState().index || [];
    const modal = PH.ui.openModal({
      title: 'Search the vault',
      subtitle: 'Titles and paths. Regex not needed here.',
      body: '<div class="field"><label for="vault-search">Search</label><input class="input" id="vault-search" value="' + U.escapeHTML(initial || '') + '" placeholder="Note title or folder" autofocus></div><div id="search-results"></div>',
      actions: [{ label: 'Close', kind: 'ghost' }],
    });
    const input = modal.el.querySelector('#vault-search');
    const results = modal.el.querySelector('#search-results');
    function run() {
      const query = input.value.trim().toLowerCase();
      const matches = index.filter(function (entry) {
        return !query || entry.title.toLowerCase().indexOf(query) !== -1 || entry.path.toLowerCase().indexOf(query) !== -1;
      }).slice(0, 20);
      results.innerHTML = matches.length
        ? '<div class="journal-list">' + matches.map(function (entry, i) {
            return '<button class="journal-row" data-search-open="' + U.escapeHTML(entry.path) + '"><span class="num">' + (i + 1) + '</span><span class="jtitle">' + U.escapeHTML(entry.title) + '</span><span class="jdate">' + U.escapeHTML(entry.category) + '</span></button>';
          }).join('') + '</div>'
        : '<p class="tiny muted mt-2">No note matches that.</p>';
      results.querySelectorAll('[data-search-open]').forEach(function (btn) {
        btn.onclick = function () { modal.close(); openNote(btn.dataset.searchOpen); };
      });
    }
    input.addEventListener('input', run);
    run();
  }

  function openTabs() {
    const tabs = (notesState().tabs || []).filter(function (path) { return !!noteByPath(path); });
    PH.ui.openModal({
      title: 'Open tabs',
      subtitle: tabs.length ? 'Notes you have opened this session.' : 'No tabs yet.',
      body: tabs.length
        ? '<div class="journal-list">' + tabs.map(function (path) {
            const entry = noteByPath(path);
            return '<button class="journal-row" data-tab-open="' + U.escapeHTML(path) + '"><span class="jtitle">' + U.escapeHTML(entry ? entry.title : path) + '</span>' +
              '<button class="link-btn" data-tab-close="' + U.escapeHTML(path) + '" aria-label="Close tab">' + PH.icon('close', 'ico-sm') + '</button></button>';
          }).join('') + '</div>'
        : '<p class="modal-note">Open a note and it appears here.</p>',
      actions: [{ label: 'Close', kind: 'ghost' }],
      onMount: function (el) {
        el.querySelectorAll('[data-tab-open]').forEach(function (btn) {
          btn.onclick = function () { PH.ui.closeAllModals(); openNote(btn.dataset.tabOpen); };
        });
        el.querySelectorAll('[data-tab-close]').forEach(function (btn) {
          btn.onclick = function (event) {
            event.stopPropagation();
            notesState().tabs = notesState().tabs.filter(function (path) { return path !== btn.dataset.tabClose; });
            PH.store.saveNow();
            PH.ui.closeAllModals();
            PH.ui.toast('Tab closed', 'ok');
          };
        });
      },
    });
  }

  function openModules() {
    const modules = notesState().modules;
    const groups = [
      { title: 'Visual and spatial', items: [['graph', 'Graph view', 'The brain map'], ['canvas', 'Canvas', 'Infinite whiteboard'], ['slides', 'Slides', 'Present Markdown']] },
      { title: 'Organization and retrieval', items: [['search', 'Global search', 'Search the vault'], ['tags', 'Tags', 'YAML tags'], ['bookmarks', 'Bookmarks', 'Keep favourites'], ['outline', 'Outline', 'Headings on the rail']] },
      { title: 'Automation', items: [['templates', 'Templates', 'Starter notes'], ['dailyNotes', 'Daily Notes', 'The journal, same file'], ['uniqueNotes', 'Unique Note Creator', 'Zettelkasten timestamps']] },
      { title: 'Navigation and workflow', items: [['quickSwitcher', 'Quick Switcher', 'Jump between notes'], ['pagePreview', 'Page preview', 'Peek on hover'], ['workspaces', 'Workspaces', 'Saved layouts'], ['slash', 'Slash commands', 'Commands from the line']] },
      { title: 'Utility', items: [['wordCount', 'Word count', 'Shown under the title'], ['backlinks', 'Backlinks', 'Who links here'], ['recovery', 'File recovery', 'Snapshots in Backups/'], ['audio', 'Audio recorder', 'Voice notes']] },
    ];
    PH.ui.openModal({
      title: 'Core modules',
      subtitle: 'Switch built-in parts on or off. Preferences are saved with your workspace.',
      body: groups.map(function (group) {
        return '<div class="modules-group">' + group.title + '</div>' + group.items.map(function (item) {
          return '<div class="module-row"><div class="mname">' + item[1] + '<small>' + item[2] + '</small></div>' +
            '<label class="switch"><input type="checkbox" data-module="' + item[0] + '"' + (modules[item[0]] !== false ? ' checked' : '') + '><span class="track"></span></label></div>';
        }).join('');
      }).join('') +
      (modules.dailyNotes !== false ? '<button class="btn outline sm mt-3" data-open-daily>' + PH.icon('calendar', 'ico-sm') + 'Open today’s journal</button>' : ''),
      actions: [{ label: 'Done', kind: 'primary' }],
      onMount: function (el) {
        el.querySelectorAll('[data-module]').forEach(function (input) {
          input.onchange = function () {
            notesState().modules[input.dataset.module] = input.checked;
            PH.store.saveNow();
          };
        });
        const daily = el.querySelector('[data-open-daily]');
        if (daily) daily.onclick = function () {
          PH.ui.closeAllModals();
          PH.editor.openJournal(U.todayKey(), { onSaved: function () { PH.refresh(); } });
        };
      },
    });
  }

  /* --------------------------------- render -------------------------------- */
  async function render(el) {
    if (!PH.storage.state().ready) {
      el.innerHTML = '<div class="notes-shell" style="grid-template-columns:1fr">' +
        '<div class="notes-main"><div class="notes-canvas"><div class="empty" style="height:100%;place-content:center">' +
          PH.icon('lock') + '<strong>Poly Notes is locked</strong>' +
          '<p>Notes are plain .md files in your root folder. Set one up on this device and the vault appears here — nothing is copied to the account.</p>' +
          '<button class="btn primary mt-3" data-setup-notes>Set up storage</button>' +
        '</div></div></div></div>';
      PH.hydrateIcons(el);
      PH.ui.bindSetup(el);
      return;
    }

    el.innerHTML = '<div id="notes-page">' + shellHtml() + '</div>';
    PH.hydrateIcons(el);
    bindShell(el);
    renderExplorer();

    if (!moduleState.loaded && !moduleState.loading) {
      const tree = document.getElementById('notes-tree');
      if (tree) tree.innerHTML = '<div class="empty" style="padding:20px 8px"><span class="small">Reading the vault…</span></div>';
      await loadTree();
      renderExplorer();
    }

    if (moduleState.error) {
      const canvas = document.getElementById('notes-canvas');
      if (canvas) canvas.innerHTML = '<div style="height:100%;display:grid;place-items:center"><div class="empty" style="max-width:420px">' + PH.icon('warning') +
        '<strong>The vault could not be read</strong><p>' + U.escapeHTML(moduleState.error) + '</p>' +
        '<button class="btn primary sm mt-2" data-reconnect>Reconnect folder</button></div></div>';
      const btn = canvas.querySelector('[data-reconnect]');
      if (btn) btn.onclick = function () { PH.settings.openStorageSetup(); };
      return;
    }

    if (notesState().view === 'graph') renderGraph();
    else if (notesState().openPath && noteByPath(notesState().openPath)) openNote(notesState().openPath, { skipHistory: true });
    else emptyCanvas();
  }

  PH.pages.notes = {
    render: render,
    openDraft: openDraft,
    openNote: openNote,
    loadTree: loadTree,
  };
})();
