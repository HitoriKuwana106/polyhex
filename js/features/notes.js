/* PolyHex — Poly Notes: local-first Markdown vault, explorer, editor and graph. */
(function () {
  'use strict';
  const PH = (window.PH = window.PH || {});
  const U = PH.util;
  PH.pages = PH.pages || {};

  const VAULT = 'Poly Notes';
  const LEGACY_SPACES_ROOT = 'Spaces';
  /* Every space is one folder directly inside Poly Notes, so that folder holds
     the spaces the user made and nothing else. */
  function spaceFolder(name) { return VAULT + '/' + (U.safeFileName(name) || 'Space'); }

  /* Poly Notes owns spaces, and every space is its own vault folder. The first
     space keeps the original 'Poly Notes' folder so notes already on disk are
     never moved; new spaces get their own folder under 'Spaces/'. */
  function spacesList() {
    if (!Array.isArray(PH.state.spaces)) PH.state.spaces = [];
    if (!PH.state.spaces.length) {
      PH.state.spaces.push({ id: 'space_default', name: 'Main', folder: spaceFolder('Main') });
    }
    PH.state.spaces.forEach(function (space) {
      if (!space.folder) space.folder = spaceFolder(space.name);
      /* With the nested layout the Poly Notes root is only a container. A space
         still pointing at it would list every other space's folder as if it
         were its own content. */
      if (PH.state.spaceLayout === 'nested' && space.folder === VAULT) space.folder = spaceFolder(space.name);
    });
    if (!PH.state.activeSpaceId || !PH.state.spaces.some(function (space) { return space.id === PH.state.activeSpaceId; })) {
      PH.state.activeSpaceId = PH.state.spaces[0].id;
    }
    return PH.state.spaces;
  }

  function activeSpace() {
    const list = spacesList();
    return list.find(function (space) { return space.id === PH.state.activeSpaceId; }) || list[0];
  }

  /* Every note path is built from this root, so switching space switches the
     whole vault: tree, index, graph and every write. */
  function vaultRoot() { return activeSpace().folder; }

  /* ---------------------------- spaces on disk ----------------------------- */
  const TEXT_FILE = /\.(md|markdown|txt|json|csv|tsv|html?|css|js|mjs|cjs|svg|xml|ya?ml|nomedia|webmanifest)$/i;

  /* Copies only what the destination is missing, so an interrupted move can be
     finished later without overwriting anything. */
  async function copyMissing(from, to) {
    async function walk(src, dst) {
      let entries = [];
      try { entries = await PH.storage.readDir(src); } catch (error) { return; }
      for (const entry of entries) {
        if (!entry.name || entry.name.charAt(0) === '.') continue;
        const childSrc = src + '/' + entry.name;
        const childDst = dst + '/' + entry.name;
        if (entry.kind === 'directory') { await walk(childSrc, childDst); continue; }
        try {
          if (await PH.storage.exists(childDst)) continue;
          if (TEXT_FILE.test(entry.name)) await PH.storage.writeFile(childDst, await PH.storage.readFile(childSrc));
          else await PH.storage.writeBinary(childDst, await PH.storage.readBlob(childSrc));
        } catch (error) { console.error('Poly Notes: could not copy', childSrc, error); }
      }
    }
    await walk(from, to);
  }

  /* Moving a root entry into a space. A folder the space already has is merged
     into instead of renamed to “Name 2”: the folder delete used to be a no-op
     on Android, so every launch copied the leftovers again and the space filled
     with numbered twins. */
  async function moveIntoSpace(from, destDir) {
    const name = from.split('/').pop() || '';
    const dest = destDir + '/' + name;
    if (!(await PH.storage.stat(dest))) return PH.storage.movePath(from, destDir);
    if ((await PH.storage.stat(from)) === 'directory') {
      await copyMissing(from, dest);
      try { await PH.storage.remove(from); }
      catch (error) { console.error('Poly Notes: could not remove', from, error); }
      return { to: dest, merged: true };
    }
    /* A file of that name keeps the file-manager rule: the newer copy gets a
       new name, and nothing already there is overwritten. */
    return PH.storage.movePath(from, destDir);
  }

  /* “Finance 2” beside “Finance” is a copy an older build made because it could
     not delete the source. It goes only when every file inside it already
     exists in the original, so a folder the user added something to stays. */
  async function dropDuplicateFolders(space) {
    let entries = [];
    try { entries = await PH.storage.readDir(space.folder); } catch (error) { return 0; }
    let removed = 0;
    for (const entry of entries) {
      if (entry.kind !== 'directory') continue;
      const match = entry.name.match(/^(.*) (\d+)$/);
      if (!match) continue;
      const base = space.folder + '/' + match[1];
      const dup = space.folder + '/' + entry.name;
      if ((await PH.storage.stat(base)) !== 'directory') continue;
      let files = [];
      try { files = await PH.storage.listFiles(dup); } catch (error) { continue; }
      let covered = true;
      for (const file of files) {
        if (file.endsWith('/.nomedia')) continue;
        const rel = file.slice(dup.length + 1);
        if (!(await PH.storage.exists(base + '/' + rel))) { covered = false; break; }
      }
      if (!covered) continue;
      try { await PH.storage.remove(dup); removed += 1; }
      catch (error) { console.error('Poly Notes: could not remove duplicate', dup, error); }
    }
    return removed;
  }

  /* Older builds put the first space at the Poly Notes root and every later
     space in a sibling "Spaces" folder, so Poly Notes was a mixture of notes,
     an assets folder and spaces. This moves each space to its own folder
     inside Poly Notes once, copying before deleting and never overwriting an
     existing folder. */
  async function migrateSpacesToNested() {
    if (!PH.storage.state().ready) return;
    const list = spacesList();

    let legacy = [];
    try { legacy = await PH.storage.readDir(LEGACY_SPACES_ROOT); }
    catch (error) { legacy = []; }
    for (const entry of legacy) {
      if (entry.kind !== 'directory') continue;
      const from = LEGACY_SPACES_ROOT + '/' + entry.name;
      const space = list.find(function (s) { return s.folder === from; });
      const dest = VAULT + '/' + (space ? U.safeFileName(space.name) : entry.name);
      try {
        if (await PH.storage.exists(dest)) {
          if (space) space.folder = dest;
          continue;
        }
        const moved = await moveIntoSpace(from, VAULT);
        if (space) space.folder = moved.to;
      } catch (error) { console.error('Poly Notes: could not move space folder', from, error); }
    }
    if (legacy.length) {
      try { await PH.storage.remove(LEGACY_SPACES_ROOT); }
      catch (error) { /* still holds something; leave it alone */ }
    }

    /* The original space lived at the Poly Notes root itself. Everything still
       sitting there belongs to it, so it moves down one level. */
    const first = list[0];
    if (first && first.folder === VAULT) {
      const nested = spaceFolder(first.name);
      try { await PH.storage.mkdir(nested); }
      catch (error) { /* already there */ }
      const keep = new Set(list.map(function (s) { return s.folder; }));
      let entries = [];
      try { entries = await PH.storage.readDir(VAULT); } catch (error) { entries = []; }
      for (const entry of entries) {
        const child = VAULT + '/' + entry.name;
        if (child === nested || keep.has(child)) continue;
        /* Journals and Media are app folders, not notes. Filing them inside a
           space is what made journal files look deleted after the update. */
        if (/^(journals|media|backups|challenge history|data)$/i.test(entry.name)) continue;
        try { await moveIntoSpace(child, nested); }
        catch (error) { console.error('Poly Notes: could not move vault entry', child, error); }
      }
      first.folder = nested;
    }

    /* A build in between filed a whole vault inside the first space, so the
       folder read “Poly Notes / Poly Notes”. Everything inside belongs to the
       space around it, so it moves up one level and the inner folder goes. */
    for (const space of list) {
      if (!space.folder || space.folder === VAULT) continue;
      const inner = space.folder + '/' + VAULT;
      let innerEntries = [];
      try { innerEntries = await PH.storage.readDir(inner); } catch (error) { continue; }
      for (const entry of innerEntries) {
        if (!entry || !entry.name || entry.name.charAt(0) === '.') continue;
        if (/^(journals|media|backups|challenge history|data)$/i.test(entry.name)) continue;
        try { await moveIntoSpace(inner + '/' + entry.name, space.folder); }
        catch (error) { console.error('Poly Notes: could not flatten', entry.name, error); }
      }
      try { await PH.storage.remove(inner); } catch (error) { /* still holds something */ }
    }

    /* A space folder has to exist before it can be read, and an empty folder
       needs a file inside it to exist on the private fallback store. */
    for (const space of list) {
      try {
        await PH.storage.mkdir(space.folder);
        await PH.storage.writeFile(space.folder + '/.keep', '');
      } catch (error) { /* a space with no folder still opens empty */ }
    }

    PH.state.spaceLayout = 'nested';
    PH.store.saveNow();
  }

  /* Notes from before the spaces layout can still sit at the Poly Notes root:
     the one-time move above copies them one by one, and a device that ran short
     of quota part-way left them behind while the app went on to read an empty
     space — which is what made a filled vault look wiped. Nothing here deletes
     ahead of a readable copy; it only finishes the move. App folders (Journals,
     Media, Backups) are left alone, because readers resolve files by name. */
  async function recoverVaultEntries() {
    if (!PH.storage.state().ready) return 0;
    const spaces = spacesList();
    const first = spaces[0];
    /* A space that opens the vault root is already reading those notes; moving
       them now would hide them from the tree that is about to be built. */
    if (!first || first.folder === VAULT) return 0;
    const dest = first.folder;
    let entries = [];
    try { entries = await PH.storage.readDir(VAULT); } catch (e) { return 0; }
    const known = new Set(spaces.map(function (space) { return space.folder; }));
    /* A space folder that no space points at any more is a vault the switcher
       cannot reach. It is adopted instead of moved, so its notes are one tap
       away and nothing on disk changes. */
    let adopted = 0;
    try {
      const legacy = await PH.storage.readDir(LEGACY_SPACES_ROOT);
      for (const entry of legacy) {
        if (entry.kind !== 'directory') continue;
        const folder = LEGACY_SPACES_ROOT + '/' + entry.name;
        if (known.has(folder)) continue;
        spaces.push({ id: U.uid('space'), name: entry.name, folder: folder });
        known.add(folder);
        adopted += 1;
      }
    } catch (e) { /* no legacy folder */ }
    if (adopted) PH.store.saveNow();
    let moved = 0;
    for (const entry of entries) {
      if (!entry.name || entry.name.charAt(0) === '.') continue;
      const child = VAULT + '/' + entry.name;
      if (known.has(child)) continue;
      /* A build in between filed a whole vault inside the space. Its contents
         belong to the space, so they move up one level and the inner folder
         goes, rather than the space gaining a folder called “Poly Notes”. */
      if (entry.kind === 'directory' && entry.name.toLowerCase() === VAULT.toLowerCase()) {
        let inner = [];
        try { inner = await PH.storage.readDir(child); } catch (error) { inner = []; }
        for (const item of inner) {
          if (!item.name || item.name.charAt(0) === '.') continue;
          if (/^(journals|media|backups|challenge history|data)$/i.test(item.name)) continue;
          try { await moveIntoSpace(child + '/' + item.name, dest); moved += 1; }
          catch (error) { console.error('Poly Notes: could not flatten', item.name, error); }
        }
        try { await PH.storage.remove(child); } catch (error) { /* still holds something */ }
        continue;
      }
      /* Journals, Media and Backups are app folders, not notes. They are left
         where they are: every reader resolves a file by name, so their content
         opens from the old folder without a risky move. */
      if (/^(journals|media|backups|challenge history|assets)$/i.test(entry.name)) continue;
      if (entry.kind !== 'directory' && !/\.(md|markdown|txt|jpe?g|png|webp|gif|pdf)$/i.test(entry.name)) continue;
      try {
        await PH.storage.mkdir(dest);
        const result = await moveIntoSpace(child, dest);
        if (result && !result.unchanged) moved += 1;
      } catch (error) { console.error('Poly Notes: could not recover', child, error); }
    }
    if (moved) {
      PH.store.saveNow();
      PH.ui.toast('Moved ' + moved + ' leftover ' + (moved === 1 ? 'item' : 'items') + ' from an older folder into “' + (first ? first.name : 'Main') + '”.', 'ok');
    }
    if (adopted) {
      PH.ui.toast(adopted + ' older ' + (adopted === 1 ? 'space was' : 'spaces were') + ' added back to the space switcher.', 'ok');
    }
    return moved + adopted;
  }

  /* An entry that belongs to the user rather than to the app scaffolding. */
  function noteLikeEntry(entry) {
    if (!entry || !entry.name || entry.name.charAt(0) === '.') return false;
          if (/^(journals|media|backups|challenge history|assets|spaces|data)$/i.test(entry.name)) return false;
    if (entry.kind === 'directory') return true;
    return /\.(md|markdown|txt|jpe?g|png|webp|gif|pdf)$/i.test(entry.name);
  }

  /* Open the Poly Notes root itself as the active space. Nothing moves and no
     note is hidden: whether it was a folder that went missing or a move that
     stopped part-way, the notes stay where they are and remain readable. */
  async function openVaultRootAsSpace() {
    try {
      await PH.storage.mkdir(VAULT);
      await PH.storage.readDir(VAULT);
    } catch (error) {
      moduleState.layoutError = (error && error.message) || 'The vault folder could not be opened.';
      return;
    }
    PH.state.spaceLayout = 'legacy';
    const space = activeSpace();
    if (space) space.folder = VAULT;
    moduleState.layoutError = '';
  }

  async function ensureActiveFolder() {
    if (!PH.storage.state().ready) return;
    const root = vaultRoot();
    try {
      await PH.storage.mkdir(root);
      await PH.storage.readDir(root);
    } catch (error) {
      console.error('Poly Notes: space folder is not readable', root, error);
      await openVaultRootAsSpace();
      return;
    }
    if (root === VAULT) return;
    let entries = [];
    try { entries = await PH.storage.readDir(root); } catch (e) { return; }
    if (entries.some(function (entry) { return entry.name && entry.name.charAt(0) !== '.'; })) return;
    /* This space folder is empty, yet notes are still sitting at the Poly Notes
       root: the one-time move stopped part-way. Show them where they are. */
    let leftovers = [];
    try { leftovers = (await PH.storage.readDir(VAULT)).filter(noteLikeEntry); } catch (e) { return; }
    /* A space folder sitting inside Poly Notes is the layout, not a leftover.
       Counting it as one made the space open the vault root instead, so the
       explorer showed “Main” as a folder inside itself. */
    const owned = new Set(spacesList().map(function (space) { return space.folder; }));
    leftovers = leftovers.filter(function (entry) { return !owned.has(VAULT + '/' + entry.name); });
    if (leftovers.length) await openVaultRootAsSpace();
  }

  async function ensureSpacesLayout() {
    if (!PH.storage.state().ready) return;
    if (!moduleState.layoutReady) {
      moduleState.layoutReady = true;
      if (PH.state.spaceLayout !== 'nested') {
        try { await migrateSpacesToNested(); }
        catch (error) {
          /* A one-time reshuffle must never replace the vault with an error
             screen: the page opens with the folders that are there and the
             move is retried on the next launch. */
          console.error('Poly Notes: spaces setup failed', error);
          moduleState.layoutError = (error && error.message) || 'The spaces folder could not be prepared.';
        }
      }
    }
    await ensureActiveFolder();
  }
  const moduleState = {
    tree: null,
    counts: { files: 0, folders: 0 },
    loaded: false,
    loading: false,
    layoutReady: false,
    layoutError: '',
    recovered: false,
    error: '',
    saveIndicator: '',
    saveTimer: null,
    history: [],
    historyIndex: -1,
    reading: false,
    pendingSave: null,
  };

  /* A drag on the tree must not also register as a click on the row it
     started from, so dropping swallows taps for a moment afterwards. */
  let treeClickGuard = 0;

  function state() { return PH.state; }
  function notesState() { return PH.state.notes; }

  /* Typing waits 900ms before it writes, so a phone that is swiped away or
     backgrounded mid-sentence lost that sentence. Leaving the page now writes
     the pending note first. */
  function flushPendingSave() {
    const pending = moduleState.pendingSave;
    if (!pending) return;
    moduleState.pendingSave = null;
    try { pending(); } catch (error) { console.error('Note flush failed', error); }
  }
  document.addEventListener('visibilitychange', function () {
    if (document.visibilityState === 'hidden') flushPendingSave();
  });
  window.addEventListener('pagehide', flushPendingSave);

  /* --------------------------------- tree ---------------------------------- */
  async function loadTree() {
    /* Another space's folder is never this space's content. With the nested
       layout it cannot be inside this space at all, but a stored space that
       still pointed at the vault root used to show the other spaces as
       folders here, which read as a folder that does not exist. */
    const self = vaultRoot();
    const foreign = new Set(spacesList().map(function (space) { return space.folder; })
      .filter(function (folder) { return folder && folder !== self; }));
    async function walk(path, depth) {
      let entries = [];
      try { entries = await PH.storage.readDir(path); }
      catch (e) {
        entries = [];
        if (depth === 0) {
          /* The folder can go missing between the check and the read. Create it
             and read once more before calling the vault unreadable. */
          try { await PH.storage.mkdir(path); entries = await PH.storage.readDir(path); }
          catch (again) { throw again; }
        }
      }
      const node = { name: path.split('/').pop(), path: path, kind: 'directory', children: [] };
      for (const entry of entries) {
        /* App scaffolding is not content: hidden files (.nomedia, .keep) and the
           per-space image folder must never show up as user folders. */
        if (!entry.name || entry.name.charAt(0) === '.' || entry.name.toLowerCase() === 'assets') continue;
        const childPath = path + '/' + entry.name;
        if (foreign.has(childPath)) continue;
        if (entry.kind === 'directory') {
          node.children.push(depth < 4 ? await walk(childPath, depth + 1) : { name: entry.name, path: childPath, kind: 'directory', children: [] });
        } else if (/\.md$/i.test(entry.name)) {
          node.children.push({ name: entry.name.replace(/\.md$/i, ''), path: childPath, kind: 'note' });
        }
      }
      const mode = notesState().sort || 'name';
      const editedAt = function (node) {
        if (node.kind !== 'note') return 0;
        const entry = (notesState().index || []).find(function (item) { return item.path === node.path; });
        return entry && entry.updated ? new Date(entry.updated).getTime() : 0;
      };
      node.children.sort(function (a, b) {
        if (mode === 'updated') {
          const diff = editedAt(b) - editedAt(a);
          if (diff) return diff;
        } else if (a.kind !== b.kind) {
          return a.kind === 'directory' ? -1 : 1;
        }
        return a.name.localeCompare(b.name);
      });
      return node;
    }
    moduleState.loading = true;
    try {
      const root = await walk(vaultRoot(), 0);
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
          '<button class="tree-row ' + (open ? 'open' : '') + '" data-toggle-dir="' + U.escapeHTML(child.path) + '"' +
            ' data-node-path="' + U.escapeHTML(child.path) + '" data-node-kind="directory" draggable="true"' +
            ' aria-expanded="' + open + '" title="' + U.escapeHTML(child.path) + '">' +
            '<span class="chev">' + (hasChildren ? PH.icon('chevron-right') : '') + '</span>' +
            PH.icon('folder') +
            '<span class="name">' + U.escapeHTML(child.name) + '</span>' +
            '<span class="tree-del" role="button" tabindex="0" data-del-node="' + U.escapeHTML(child.path) + '" data-del-kind="directory" title="Delete folder" aria-label="Delete folder">' + PH.icon('trash', 'ico-sm') + '</span>' +
          '</button>' +
          (open ? '<div class="tree-children">' + treeHtml(child, depth + 1) + '</div>' : '') +
        '</div>';
      }
      const active = notesState().openPath === child.path && notesState().view === 'note';
      return '<button class="tree-row ' + (active ? 'active' : '') + '" data-open-note="' + U.escapeHTML(child.path) + '"' +
        ' data-node-path="' + U.escapeHTML(child.path) + '" data-node-kind="note" draggable="true"' +
        ' title="' + U.escapeHTML(child.path) + '" style="padding-left:' + (8 + depth * 6) + 'px">' +
        '<span class="chev"></span>' + PH.icon('note') + '<span class="name">' + U.escapeHTML(child.name) + '</span>' +
        '<span class="tree-del" role="button" tabindex="0" data-del-node="' + U.escapeHTML(child.path) + '" data-del-kind="note" title="Delete note" aria-label="Delete note">' + PH.icon('trash', 'ico-sm') + '</span></button>';
    }).join('');
  }

  function draftRowHtml() {
    const title = (moduleState.draft && moduleState.draft.title) || 'Untitled draft';
    return '<div class="tree-row draft" id="draft-row" title="Draft — not saved to the vault yet">' +
      PH.icon('note') +
      '<span class="name" id="draft-row-label">' + U.escapeHTML(title) + '</span>' +
      '<span class="draft-tag">draft</span></div>';
  }

  /* Opening a note only changes which row is lit. Rebuilding the tree to show
     that made every tap cost more the bigger the vault grew, so the highlight
     is patched in place; a rebuild happens only when the note's row is not on
     screen at all (its folder is collapsed). */
  function markActiveRow(path) {
    const explorer = document.getElementById('notes-tree');
    if (!explorer) return;
    const graph = notesState().view === 'graph';
    let found = null;
    explorer.querySelectorAll('[data-open-note]').forEach(function (row) {
      const active = !graph && row.dataset.openNote === path;
      row.classList.toggle('active', active);
      if (active) found = row;
    });
    if (graph) return;
    if (!found) { renderExplorer(); return; }
    if (notesState().autoReveal) found.scrollIntoView({ block: 'nearest' });
  }

  function renderExplorer() {
    const explorer = document.getElementById('notes-tree');
    if (!explorer) return;
    /* Auto-reveal keeps the open note visible by expanding its ancestors. */
    if (notesState().autoReveal && notesState().openPath) {
      const parts = String(notesState().openPath).split('/');
      const list = expandedList();
      let changed = false;
      for (let i = 2; i < parts.length; i++) {
        const dir = parts.slice(0, i).join('/');
        if (list.indexOf(dir) === -1) { list.push(dir); changed = true; }
      }
      if (changed) PH.store.saveNow();
    }
    const root = moduleState.tree;
    const draftHtml = moduleState.draft ? draftRowHtml() : '';
    /* A permanent, quiet row at the foot of the tree: drop anything on it to
       move it back to the top of the vault. */
    const rootDropHtml = '<div class="tree-root-drop" id="tree-root-drop">' +
      PH.icon('folder', 'ico-sm') + '<span>Move to space root</span></div>';
    if (!root) { explorer.innerHTML = draftHtml + '<div class="empty" style="padding:20px 8px">' + PH.icon('folder') + '<span class="small">Loading this space…</span></div>'; return; }
    if (!root.children.length) {
      explorer.innerHTML = draftHtml +
        '<div class="empty" style="padding:22px 8px">' + PH.icon('folder') +
          '<strong>Empty space</strong>' +
          '<p>Only what you add inside “' + U.escapeHTML(activeSpace().name) + '” appears here. Each space keeps its own notes and graph.</p>' +
          '<div class="flex" style="gap:6px;justify-content:center;margin-top:10px">' +
            '<button class="btn primary sm" data-space-note>New note</button>' +
            '<button class="btn outline sm" data-space-create>Create space</button>' +
          '</div>' +
        '</div>' + rootDropHtml;
      const noteBtn = explorer.querySelector('[data-space-note]');
      if (noteBtn) noteBtn.onclick = newNote;
      const spaceBtn = explorer.querySelector('[data-space-create]');
      if (spaceBtn) spaceBtn.onclick = createSpace;
    } else {
      explorer.innerHTML = draftHtml + treeHtml(root, 0) + rootDropHtml;
    }
    explorer.querySelectorAll('[data-toggle-dir]').forEach(function (btn) {
      btn.onclick = function (event) {
        if (Date.now() < treeClickGuard) { event.preventDefault(); return; }
        const path = btn.dataset.toggleDir;
        const list = expandedList();
        const at = list.indexOf(path);
        if (at === -1) list.push(path); else list.splice(at, 1);
        PH.store.saveNow();
        renderExplorer();
      };
    });
    explorer.querySelectorAll('[data-open-note]').forEach(function (btn) {
      btn.onclick = function (event) {
        if (Date.now() < treeClickGuard) { event.preventDefault(); return; }
        openNote(btn.dataset.openNote);
      };
    });
    explorer.querySelectorAll('[data-del-node]').forEach(function (el) {
      el.onclick = function (event) {
        event.preventDefault();
        event.stopPropagation();
        deleteNode(el.dataset.delNode, el.dataset.delKind);
      };
      el.onkeydown = function (event) {
        if (event.key !== 'Enter' && event.key !== ' ') return;
        event.preventDefault();
        event.stopPropagation();
        deleteNode(el.dataset.delNode, el.dataset.delKind);
      };
    });
    bindTreeDnD(explorer);
    bindTreeTouch(explorer);
    if (notesState().openPath) {
      const active = explorer.querySelector('.tree-row.active');
      if (active) setTimeout(function () { active.scrollIntoView({ block: 'nearest' }); }, 20);
    }
    const vname = document.getElementById('vault-name');
    if (vname) vname.textContent = activeSpace().name;
    const vcount = document.getElementById('vault-count');
    if (vcount) vcount.textContent = moduleState.counts.files + ' files, ' + moduleState.counts.folders + ' folders';
  }

  /* ------------------------------ tree drag-drop ---------------------------- */
  /* Moving a note or a folder is a storage operation, so the state that points
     at paths has to be rewritten to match: the open note, the tabs, the
     expanded folders, the note index and the back/forward history. */
  function remapPath(value, from, to) {
    if (!value) return value;
    if (value === from) return to;
    if (value.indexOf(from + '/') === 0) return to + value.slice(from.length);
    return value;
  }

  function applyPathMove(from, to) {
    const ns = notesState();
    ns.openPath = remapPath(ns.openPath, from, to);
    ns.tabs = (ns.tabs || []).map(function (tab) { return remapPath(tab, from, to); });
    ns.expanded = expandedList().map(function (path) { return remapPath(path, from, to); })
      .filter(function (path, index, list) { return list.indexOf(path) === index; });
    (ns.index || []).forEach(function (entry) {
      entry.path = remapPath(entry.path, from, to);
      const bits = entry.path.split('/');
      entry.category = bits[1] || '';
      entry.folder = bits.slice(2, -1).join('/');
    });
    moduleState.history = (moduleState.history || []).map(function (path) { return remapPath(path, from, to); });
    PH.store.saveNow();
  }

  /* Dropping onto a folder moves into it; dropping onto a note moves beside it,
     which is what people expect from a file manager. */
  function treeDropTarget(row) {
    if (!row) return null;
    if (row.dataset.nodeKind === 'directory') return row.dataset.nodePath;
    return row.dataset.nodePath.split('/').slice(0, -1).join('/');
  }

  function canDropInto(fromPath, toDir) {
    if (!fromPath) return false;
    const dest = toDir || vaultRoot();
    if (fromPath === dest) return false;
    if (fromPath.split('/').slice(0, -1).join('/') === dest) return false;   // already there
    if (dest === fromPath || dest.indexOf(fromPath + '/') === 0) return false; // into itself
    return true;
  }

  function dropLabel(dest) {
    if (!dest || dest === vaultRoot()) return 'the space root';
    return '“' + dest.split('/').pop() + '”';
  }

  async function moveTreeNode(from, toDir) {
    if (!from) return;
    const dest = toDir || vaultRoot();
    if (!canDropInto(from, dest)) return;
    const beforeOpen = notesState().openPath;
    try {
      const result = await PH.storage.movePath(from, dest);
      if (result.unchanged) return;
      applyPathMove(result.from, result.to);
      expandFolder(dest);
      await loadTree();
      renderExplorer();
      if (notesState().view === 'graph') renderGraph();
      else if (notesState().openPath && notesState().openPath !== beforeOpen) {
        openNote(notesState().openPath, { skipHistory: true });
      }
      PH.ui.toast('Moved “' + result.from.split('/').pop() + '” to ' + dropLabel(dest) + '.', 'ok');
    } catch (error) {
      PH.ui.toast(error.message || 'Could not move that.', 'err');
    }
  }

  /* Mouse path: native HTML5 drag and drop. The row carries the path on
     dragstart, folder rows and the root bar are the drop targets. */
  function bindTreeDnD(explorer) {
    let dragging = null;

    function clearMarks() {
      explorer.querySelectorAll('.drag-source, .drop-into, .drop-blocked').forEach(function (el) {
        el.classList.remove('drag-source', 'drop-into', 'drop-blocked');
      });
      explorer.classList.remove('dragging');
    }

    function startDrag(row) {
      clearMarks();
      dragging = row.dataset.nodePath;
      explorer.classList.add('dragging');
      row.classList.add('drag-source');
      explorer.querySelectorAll('[data-node-path]').forEach(function (other) {
        if (!canDropInto(dragging, treeDropTarget(other))) other.classList.add('drop-blocked');
      });
    }

    function endDrag() {
      dragging = null;
      treeClickGuard = Date.now() + 200;
      clearMarks();
    }

    function markTarget(row) {
      if (row.classList.contains('drop-into')) return;
      explorer.querySelectorAll('.drop-into').forEach(function (el) { el.classList.remove('drop-into'); });
      row.classList.add('drop-into');
    }

    explorer.querySelectorAll('[data-node-path]').forEach(function (row) {
      row.addEventListener('dragstart', function (event) {
        startDrag(row);
        event.dataTransfer.effectAllowed = 'move';
        try { event.dataTransfer.setData('text/plain', dragging); } catch (e) { /* some browsers refuse */ }
      });
      row.addEventListener('dragend', endDrag);
      row.addEventListener('dragover', function (event) {
        if (!dragging || !canDropInto(dragging, treeDropTarget(row))) return;
        event.preventDefault();
        event.stopPropagation();
        event.dataTransfer.dropEffect = 'move';
        markTarget(row);
      });
      row.addEventListener('dragleave', function () { row.classList.remove('drop-into'); });
      row.addEventListener('drop', function (event) {
        event.preventDefault();
        event.stopPropagation();
        const from = dragging;
        const dest = treeDropTarget(row);
        endDrag();
        if (from && canDropInto(from, dest)) moveTreeNode(from, dest);
      });
    });

    const zone = explorer.querySelector('#tree-root-drop');
    if (zone) {
      zone.addEventListener('dragover', function (event) {
        if (!dragging || !canDropInto(dragging, vaultRoot())) return;
        event.preventDefault();
        event.stopPropagation();
        event.dataTransfer.dropEffect = 'move';
        markTarget(zone);
      });
      zone.addEventListener('dragleave', function () { zone.classList.remove('drop-into'); });
      zone.addEventListener('drop', function (event) {
        event.preventDefault();
        event.stopPropagation();
        const from = dragging;
        endDrag();
        if (from && canDropInto(from, vaultRoot())) moveTreeNode(from, vaultRoot());
      });
    }

    /* Empty space under the tree means the vault root too. */
    explorer.addEventListener('dragover', function (event) {
      if (event.target !== explorer || !dragging || !canDropInto(dragging, vaultRoot())) return;
      event.preventDefault();
      event.dataTransfer.dropEffect = 'move';
      explorer.classList.add('drop-root');
    });
    explorer.addEventListener('dragleave', function (event) {
      if (event.target === explorer) explorer.classList.remove('drop-root');
    });
    explorer.addEventListener('drop', function (event) {
      if (event.target !== explorer) return;
      event.preventDefault();
      explorer.classList.remove('drop-root');
      const from = dragging;
      endDrag();
      if (from && canDropInto(from, vaultRoot())) moveTreeNode(from, vaultRoot());
    });
  }

  /* Touch path: dragstart never fires from a finger, so a long press lifts the
     row into a floating ghost that follows the finger and highlights whatever
     folder it is over. */
  function bindTreeTouch(explorer) {
    const HOLD_MS = 380;
    const MOVE_TOLERANCE = 10;
    let hold = null;
    let drag = null;
    let ghost = null;
    let target = null;   // { el, dest }

    function moveGhost(x, y) {
      if (!ghost) return;
      ghost.style.left = x + 'px';
      ghost.style.top = y + 'px';
    }

    function clearTarget() {
      explorer.querySelectorAll('.drop-into').forEach(function (el) { el.classList.remove('drop-into'); });
      target = null;
    }

    function reset() {
      if (hold) { clearTimeout(hold.timer); hold = null; }
      drag = null;
      if (ghost) { ghost.remove(); ghost = null; }
      explorer.classList.remove('touch-dragging', 'dragging', 'drop-root');
      clearTarget();
    }

    explorer.addEventListener('pointerdown', function (event) {
      if (event.pointerType === 'mouse') return;
      const row = event.target.closest ? event.target.closest('[data-node-path]') : null;
      if (!row) return;
      if (hold) { clearTimeout(hold.timer); hold = null; }
      hold = { row: row, x: event.clientX, y: event.clientY, pointerId: event.pointerId, timer: null };
      hold.timer = setTimeout(function () {
        const lifted = hold;
        hold = null;
        if (!lifted || !document.body.contains(lifted.row)) return;
        drag = { path: lifted.row.dataset.nodePath };
        explorer.classList.add('touch-dragging', 'dragging');
        lifted.row.classList.add('drag-source');
        ghost = document.createElement('div');
        ghost.className = 'tree-drag-ghost';
        const nameEl = lifted.row.querySelector('.name');
        ghost.textContent = nameEl ? nameEl.textContent : lifted.row.dataset.nodePath;
        document.body.appendChild(ghost);
        moveGhost(lifted.x, lifted.y);
        try { lifted.row.setPointerCapture(lifted.pointerId); } catch (e) { /* older browsers */ }
        if (navigator.vibrate) { try { navigator.vibrate(10); } catch (e) { /* optional */ } }
      }, HOLD_MS);
    });

    explorer.addEventListener('pointermove', function (event) {
      if (hold) {
        /* The finger moved before the hold completed: that is a scroll. */
        if (Math.abs(event.clientX - hold.x) > MOVE_TOLERANCE || Math.abs(event.clientY - hold.y) > MOVE_TOLERANCE) {
          clearTimeout(hold.timer);
          hold = null;
        }
        return;
      }      if (!drag) return;
      event.preventDefault();
      moveGhost(event.clientX, event.clientY);
      const el = document.elementFromPoint(event.clientX, event.clientY);
      const row = el && el.closest ? el.closest('[data-node-path]') : null;
      const zone = el && el.closest ? el.closest('#tree-root-drop') : null;
      let dest = null;
      if (row) dest = treeDropTarget(row);
      else if (zone || (el && el.id === 'notes-tree')) dest = vaultRoot();
      if (dest === null || !canDropInto(drag.path, dest)) { clearTarget(); return; }
      if (target && target.dest === dest) return;
      clearTarget();
      const mark = row || zone;
      if (mark) mark.classList.add('drop-into');
      target = { el: mark, dest: dest };
    }, { passive: false });

    explorer.addEventListener('pointerup', function () {
      const from = drag ? drag.path : null;
      const dest = target ? target.dest : null;
      reset();
      if (from && dest != null && canDropInto(from, dest)) {
        treeClickGuard = Date.now() + 400;
        moveTreeNode(from, dest);
      } else if (from) {
        treeClickGuard = Date.now() + 400;
      }
    });

    explorer.addEventListener('pointercancel', function () {
      const from = drag ? drag.path : null;
      reset();
      if (from) treeClickGuard = Date.now() + 400;
    });

    /* Once a row has been lifted, the gesture belongs to the drag and not to
       the scroller. Pointer events cannot veto scrolling — only a non-passive
       touchmove can — so without this the browser scrolls, cancels the pointer
       and the drop never happens. */
    explorer.addEventListener('touchmove', function (event) {
      if (drag) event.preventDefault();
    }, { passive: false });
  }

  function shellHtml() {
    return '<div class="notes-shell ' + (notesState().sidebarCollapsed ? 'collapsed' : '') + '" id="notes-shell">' +
      '<aside class="notes-side" aria-label="Vault explorer">' +
        '<div class="notes-side-head"><span class="grow">Explorer</span>' +
          '<button class="icon-btn side-close" data-notes="close-side" aria-label="Close explorer" title="Close explorer">' + PH.icon('close', 'ico-sm') + '</button>' +
          '<button class="icon-btn" data-notes="new-folder" aria-label="New folder" title="New folder" style="width:26px;height:26px">' + PH.icon('folder-plus', 'ico-sm') + '</button>' +
          '<button class="icon-btn" data-notes="new-note" aria-label="New note" title="New note" style="width:26px;height:26px">' + PH.icon('note-plus', 'ico-sm') + '</button>' +
        '</div>' +
        '<div class="explorer" id="notes-tree"></div>' +
        /* Only the view tools live under the tree. Adding a note or a folder
           belongs above it, and the Files/Graph switch belongs in the top
           tabs — repeating them here is what made the rail feel crowded. */
        '<div class="notes-toolbar">' +
          '<button data-notes="sort" title="Sort order" aria-label="Sort order">' + PH.icon('sort') + '</button>' +
          '<button data-notes="reveal" title="Auto-reveal current file" aria-label="Auto-reveal current file">' + PH.icon('target') + '</button>' +
          '<button data-notes="expand" title="Expand or collapse all" aria-label="Expand or collapse all">' + PH.icon('expand') + '</button>' +
        '</div>' +
        '<div class="notes-vault">' +
          '<button class="notes-space-btn" data-notes="space" aria-label="Change space" title="Change space">' +
            PH.icon('folder', 'ico-sm') +
            '<span class="vname" id="vault-name">' + U.escapeHTML(activeSpace().name) + '</span>' +
            '<span class="vcount" id="vault-count"></span>' +
            PH.icon('chevron-down', 'ico-sm') +
          '</button>' +
          '<button data-notes="settings" aria-label="Vault settings">' + PH.icon('gear', 'ico-sm') + '</button>' +
        '</div>' +
      '</aside>' +
      '<section class="notes-main ' + (notesState().railOpen ? 'rail-open' : '') + '" id="notes-main">' +
        '<div class="notes-topbar">' +
          '<button class="icon-btn" data-notes="toggle-side" aria-label="Toggle explorer">' + PH.icon('menu') + '</button>' +
          '<button class="icon-btn" data-notes="toggle-rail" aria-label="Pane layout">' + PH.icon('layout') + '</button>' +
          '<div class="notes-view-switch notes-topbar-view">' +
            '<button data-view="files" class="' + (notesState().view !== 'graph' ? 'on' : '') + '">Files</button>' +
            (notesState().modules.graph !== false
              ? '<button data-view="graph" class="' + (notesState().view === 'graph' ? 'on' : '') + '">Graph</button>'
              : '') +
          '</div>' +
          '<div class="grow"></div>' +
          (notesState().modules.search !== false
            ? '<label class="search">' + PH.icon('search') + '<input id="notes-search" placeholder="Search notes…" aria-label="Search notes"></label>'
            : '') +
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
          '<button data-notes="tabs" aria-label="Open tabs"><span class="tab-count">' + (notesState().tabs || []).length + '</span></button>' +
          '<button data-notes="menu" aria-label="Notes menu">' + PH.icon('menu') + '</button>' +
        '</div>' +
      '</section>' +
    '</div>';
  }

  function bindShell(el) {
    el.querySelectorAll('[data-notes]').forEach(function (btn) {
      const action = btn.dataset.notes;
      btn.onclick = function () {
        if (action === 'undo') { if (moduleState.noteHistory) moduleState.noteHistory.undo(); return; }
        if (action === 'redo') { if (moduleState.noteHistory) moduleState.noteHistory.redo(); return; }
        if (action === 'new-note') return newNote();
        if (action === 'capture') return openDraft();
        if (action === 'new-category') return createFolder();
        if (action === 'new-folder') return createFolder();
        if (action === 'space') return openSpaces();
        if (action === 'settings') return PH.settings.openSettings();
        if (action === 'modules') return openModules();
        if (action === 'search') return openSearch();
        if (action === 'tabs') return openTabs();
        if (action === 'toggle-side') return toggleSidebar();
        if (action === 'close-side') {
          const shell = document.getElementById('notes-shell');
          if (shell) shell.classList.remove('side-open');
          return;
        }
        if (action === 'toggle-rail') return toggleRail();
        if (action === 'sort') return sortMenu(btn);
        if (action === 'reveal') {
          notesState().autoReveal = !notesState().autoReveal;
          PH.store.saveNow();
          renderExplorer();
          PH.ui.toast(notesState().autoReveal
            ? 'Auto-reveal is on: the open note is expanded and scrolled into view.'
            : 'Auto-reveal is off.', 'ok');
          return;
        }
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
        /* On a phone the Files/Graph switch also lives in the explorer drawer.
           Leaving the drawer open drew the graph behind it and hid the toolbar,
           which read as "the graph vanished". Switching view closes it. */
        if (window.innerWidth <= 760) {
          const shell = document.getElementById('notes-shell');
          if (shell) shell.classList.remove('side-open');
        }
        syncViewSwitch();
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
  /* Files/Graph lives in two places (sidebar and top bar). Both copies have to
     follow the state, otherwise the button you just pressed stays unlit. */
  function syncViewSwitch() {
    const graph = notesState().view === 'graph';
    document.querySelectorAll('[data-view]').forEach(function (btn) {
      btn.classList.toggle('on', (btn.dataset.view === 'graph') === graph);
    });
  }

  function refreshCanvas() {
    const shell = document.getElementById('notes-shell');
    /* A module that has been switched off cannot stay on screen. */
    if (notesState().view === 'graph' && notesState().modules.graph === false) notesState().view = 'note';
    if (shell) {
      shell.classList.toggle('collapsed', !!notesState().sidebarCollapsed);
    }
    syncViewSwitch();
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
    /* A brand-new space has no notes yet. It used to say “Create space” here,
       which sent the user straight back into creating another one instead of
       into the space they had just made. */
    const blank = !moduleState.tree || !(moduleState.tree.children || []).length;
    canvas.innerHTML = '<div class="notes-graph-empty" style="height:100%;display:grid;place-items:center">' +
      '<div class="empty" style="max-width:440px">' + PH.icon(blank ? 'folder' : 'note') +
        '<strong>' + (blank ? 'This space is empty' : 'Nothing open') + '</strong>' +
        '<p>' + (blank
          ? 'You are in “' + U.escapeHTML(activeSpace().name) + '”. Add a note or a folder — everything you add stays inside this space.'
          : 'Pick a note in the explorer, open the graph, or capture a thought with Draft Mode.') + '</p>' +
        '<div class="flex" style="gap:8px;flex-wrap:wrap;justify-content:center">' +
          '<button class="btn primary sm" data-empty-note>New note</button>' +
          '<button class="btn outline sm" data-empty-category>New folder</button>' +
          (blank ? '' : '<button class="btn outline sm" data-empty-graph>Graph view</button>') +
        '</div>' +
      '</div></div>';
    const noteBtn = canvas.querySelector('[data-empty-note]');
    if (noteBtn) noteBtn.onclick = newNote;
    const categoryBtn = canvas.querySelector('[data-empty-category]');
    if (categoryBtn) categoryBtn.onclick = function () { createFolder(); };
    const graphBtn = canvas.querySelector('[data-empty-graph]');
    if (graphBtn) graphBtn.onclick = function () { notesState().view = 'graph'; PH.store.saveNow(); refreshCanvas(); };
  }

  /* -------------------------------- note open ------------------------------- */
  async function openNote(path, options) {
    const opts = options || {};
    if (!PH.storage.state().ready) { PH.settings.openStorageSetup(); return; }
    /* On a phone the explorer is an overlay. If it stays open after picking a
       note, the note and its toolbar are trapped behind it — close it so the
       page underneath is usable. */
    if (window.innerWidth <= 760) {
      const shell = document.getElementById('notes-shell');
      if (shell) shell.classList.remove('side-open');
    }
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
          '<span>' + U.escapeHTML(path.replace(vaultRoot() + '/', '')) + '</span><span>·</span>' +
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
      onChange: function () { scheduleSave(currentPath, parsed.meta.cover || ''); updateWords(); queueSnapshot(); },
      /* Undo and redo live with the formatting controls, not in the bar under
         the note, so they sit next to the text they change. */
      extra: '<span class="sep"></span>' +
        '<button type="button" id="note-undo" title="Undo (Ctrl+Z)" aria-label="Undo" disabled>' + PH.icon('undo', 'ico-sm') + '</button>' +
        '<button type="button" id="note-redo" title="Redo (Ctrl+Shift+Z)" aria-label="Redo" disabled>' + PH.icon('redo', 'ico-sm') + '</button>' +
        '<span class="sep"></span>' +
        '<button type="button" data-extra="image" title="Add image">' + PH.icon('image', 'ico-sm') + '</button>' +
        '<button type="button" data-extra="link" title="Add link">' + PH.icon('link', 'ico-sm') + '</button>' +
        '<button type="button" data-extra="wiki" title="Link a note">[[' + '</button>',
    });
    moduleState.editor = controller;

    /* Undo and redo for the note body. The browser's own stack dies when the
       note is reopened and does not know about our saves, so the open note keeps
       its last 60 versions here. */
    const history = { stack: [controller.getHtml()], index: 0, timer: null };
    function syncHistoryButtons() {
      const undoBtn = document.getElementById('note-undo');
      const redoBtn = document.getElementById('note-redo');
      if (undoBtn) undoBtn.disabled = history.index <= 0;
      if (redoBtn) redoBtn.disabled = history.index >= history.stack.length - 1;
    }
    function snapshotHistory() {
      /* Restoring fires an input event so the note is saved as it now looks;
         that must not be recorded as a new version, or redo is lost. */
      if (Date.now() < (history.lockedUntil || 0)) return;
      const html = controller.getHtml();
      if (html === history.stack[history.index]) return;
      history.stack = history.stack.slice(0, history.index + 1);
      history.stack.push(html);
      if (history.stack.length > 60) history.stack.shift();
      history.index = history.stack.length - 1;
      syncHistoryButtons();
    }
    function queueSnapshot() {
      clearTimeout(history.timer);
      history.timer = setTimeout(snapshotHistory, 500);
    }
    function restoreSnapshot(index) {
      if (index < 0 || index >= history.stack.length) return;
      if (!document.body.contains(controller.body)) return;
      history.index = index;
      history.lockedUntil = Date.now() + 1200;
      controller.body.innerHTML = history.stack[index];
      hydrateImages(canvas);
      syncHistoryButtons();
      controller.body.dispatchEvent(new Event('input', { bubbles: true }));
      controller.body.focus();
    }
    moduleState.noteHistory = {
      undo: function () { restoreSnapshot(history.index - 1); },
      redo: function () { restoreSnapshot(history.index + 1); },
    };
    const toolbarUndo = canvas.querySelector('#note-undo');
    const toolbarRedo = canvas.querySelector('#note-redo');
    if (toolbarUndo) toolbarUndo.onclick = function () { moduleState.noteHistory.undo(); };
    if (toolbarRedo) toolbarRedo.onclick = function () { moduleState.noteHistory.redo(); };
    syncHistoryButtons();
    mount.addEventListener('keydown', function (event) {
      if (!(event.ctrlKey || event.metaKey) || String(event.key).toLowerCase() !== 'z') return;
      event.preventDefault();
      restoreSnapshot(history.index + (event.shiftKey ? 1 : -1));
    });

    /* A [[wikilink]] is rendered as a span with the target note in data-note.
       Clicking it opens that note; clicking one that has no note yet creates
       it next to the current note, so a link is never a dead end. */
    mount.addEventListener('click', function (event) {
      const link = event.target.closest ? event.target.closest('.wikilink') : null;
      if (!link) return;
      event.preventDefault();
      event.stopPropagation();
      openWikiTarget(link.dataset.note || link.textContent, currentPath);
    });

    const titleInput = canvas.querySelector('#note-title');
    titleInput.addEventListener('change', function () { saveNote(true); });

    const coverImg = canvas.querySelector('#note-cover img');
    if (parsed.meta.cover && coverImg) {
      const coverPath = parsed.meta.cover;
      PH.storage.fileURL(coverPath).then(function (url) {
        if (url) { coverImg.src = url; return; }
        /* Covers saved by older builds point at Poly Notes/assets; the folder
           moved into the space, so look for the same file there. */
        const fileName = String(coverPath).split('/').pop();
        if (!fileName) return;
        PH.storage.fileURL(vaultRoot() + '/assets/' + fileName).then(function (url2) { if (url2) coverImg.src = url2; });
      });
    }
    canvas.querySelector('[data-add-cover]').onclick = async function () {
      const files = await PH.ui.pickFiles('image/*');
      if (!files.length) return;
      const media = await PH.media.put(files[0]);
      const assetPath = vaultRoot() + '/assets/cover-' + U.slugify(title) + '-' + Date.now() + '.jpg';
      try {
        await PH.storage.writeBinary(assetPath, PH.storage.dataURLToBlob(media.dataUrl));
        await PH.storage.writeFile(vaultRoot() + '/assets/.nomedia', '');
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
          const assetPath = vaultRoot() + '/assets/' + U.safeFileName(media.name || 'image') + '-' + Date.now() + '.jpg';
          try {
            await PH.storage.writeBinary(assetPath, PH.storage.dataURLToBlob(media.dataUrl));
            await PH.storage.writeFile(vaultRoot() + '/assets/.nomedia', '');
          } catch (e) { /* ignore */ }
          controller.insertHtml('<img alt="' + U.escapeHTML(media.name || 'image') + '" src="' + media.dataUrl + '" data-src="' + assetPath + '" draggable="true">');
        } else if (kind === 'link') {
          const url = await PH.ui.promptModal({ title: 'Add a link', label: 'URL', placeholder: 'https://example.com', confirmLabel: 'Insert link' });
          if (!url) return;
          const normalized = U.normalizeUrl(url);
          if (!normalized) { PH.ui.toast('That URL is not valid.', 'err'); return; }
          controller.insertHtml('<a href="' + normalized + '" target="_blank" rel="noopener">' + U.escapeHTML(U.hostOf(normalized) || normalized) + '</a>');
        } else if (kind === 'wiki') {
          controller.insertHtml('[[<span data-caret-marker></span>]]', { caretMarker: '[data-caret-marker]' });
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

    enableImageEditing(mount);
    hydrateImages(canvas);
    updateWords();
    renderRail(path);
    const searchBox = document.getElementById('notes-search');
    if (searchBox) searchBox.value = '';
    /* Opening a note used to rebuild the whole explorer and write the whole
       account to disk on the same tick, so a tap on a phone sat there looking
       like it was loading. The highlight is now patched in place and the write
       is debounced, which is all a note switch actually needs. */
    PH.store.commit();
    if (!opts.skipHistory) markActiveRow(path);

    async function saveNote(rename, cover) {
      clearTimeout(moduleState.saveTimer);
      moduleState.pendingSave = null;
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
      /* Any [[wikilink]] pointing at a note that does not exist yet gets that
         note created next to this one, so a link is never dead. */
      const createdLinks = await ensureLinkedNotes(markdown, target);
      if (createdLinks.length) {
        PH.ui.toast('Created ' + createdLinks.length + ' linked note' + (createdLinks.length === 1 ? '' : 's') + ': ' + createdLinks.join(', '), 'ok');
      }
      moduleState.saveIndicator = 'Saved ' + U.clockLabel(new Date());
      const indicator = document.getElementById('note-save-state');
      if (indicator) indicator.textContent = moduleState.saveIndicator;
      renderRail(target);
      PH.store.saveNow();
      if (rename || createdLinks.length) { await loadTree(); renderExplorer(); }
    }

    /* Create the notes a freshly saved note links to. Targets are matched by
       name, the same way the graph resolves wiki edges. */
    async function ensureLinkedNotes(markdown, fromPath) {
      const matches = String(markdown).match(/\[\[([^\]]+)\]\]/g) || [];
      if (!matches.length) return [];
      const folder = String(fromPath).split('/').slice(0, -1).join('/');
      const known = new Set((notesState().index || []).map(function (entry) { return String(entry.title).toLowerCase(); }));
      (function walk(node) {
        (node.children || []).forEach(function (child) {
          if (child.kind === 'note') known.add(String(child.name).toLowerCase());
          else walk(child);
        });
      })(moduleState.tree || { children: [] });
      const created = [];
      for (const raw of matches) {
        const target = raw.slice(2, -2).split('|')[0].replace(/#.*$/, '').trim();
        if (!target) continue;
        const key = target.toLowerCase();
        if (known.has(key)) continue;
        const linkedPath = folder + '/' + U.safeFileName(target) + '.md';
        try {
          await PH.storage.writeFile(linkedPath, '---\ntitle: "' + target.replace(/"/g, '\\"') + '"\n---\n\n');
          known.add(key);
          created.push(target);
        } catch (error) { /* one bad link must not fail the save */ }
      }
      return created;
    }

        function scheduleSave(savePath, cover) {
      clearTimeout(moduleState.saveTimer);
      const indicator = document.getElementById('note-save-state');
      if (indicator) indicator.textContent = 'Unsaved…';
      const run = function () {
        currentPath = savePath;
        moduleState.pendingSave = null;
        saveNote(false, cover);
      };
      moduleState.pendingSave = run;
      moduleState.saveTimer = setTimeout(run, 900);
    }

    /* Counting words used to serialize the whole note back to Markdown, on
       every open and every keystroke. Visible text costs a fraction of that. */
    function updateWords() {
      const text = (controller.body.textContent || '').replace(/\u00a0/g, ' ').trim();
      const words = text ? text.split(/\s+/).length : 0;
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

  /* Resolve a [[wikilink]] target to a real note. The title the link shows is
     matched first, then the file name, then the tree — the index is capped, so
     a note beyond the cap would otherwise look like a dead link. */
  function findNoteByTitle(title) {
    const key = String(title || '').trim().toLowerCase();
    if (!key) return null;
    const entries = notesState().index || [];
    const byTitle = entries.find(function (entry) { return String(entry.title).toLowerCase() === key; });
    if (byTitle) return byTitle.path;
    const byName = entries.find(function (entry) {
      return entry.path.split('/').pop().replace(/\.md$/i, '').toLowerCase() === key;
    });
    if (byName) return byName.path;
    let found = null;
    (function walk(node) {
      (node.children || []).forEach(function (child) {
        if (found) return;
        if (child.kind === 'note') {
          if (String(child.name).toLowerCase() === key) found = child.path;
        } else walk(child);
      });
    })(moduleState.tree || { children: [] });
    return found;
  }

  /* Follow a wikilink: an existing note opens, a missing one is created beside
     the note that linked to it. A link is never a dead end. */
  async function openWikiTarget(title, fromPath) {
    const name = String(title || '').trim();
    if (!name) return;
    const existing = findNoteByTitle(name);
    if (existing) return openNote(existing);
    if (!PH.storage.state().ready) { PH.settings.openStorageSetup(); return; }
    const source = fromPath || notesState().openPath || '';
    const folder = source ? source.split('/').slice(0, -1).join('/') : vaultRoot();
    const safe = U.safeFileName(name) || 'Untitled';
    let target = folder + '/' + safe + '.md';
    let counter = 2;
    while (await PH.storage.exists(target) && counter < 200) {
      target = folder + '/' + safe + ' ' + counter + '.md';
      counter += 1;
    }
    try {
      await PH.storage.writeFile(target, '---\ntitle: "' + name.replace(/"/g, '\\"') + '"\n---\n\n');
    } catch (error) {
      PH.ui.toast('Could not create that note: ' + error.message, 'err');
      return;
    }
    ensureIndexEntry(target, name);
    expandFolder(folder);
    await loadTree();
    renderExplorer();
    PH.ui.toast('Created “' + name + '”', 'ok');
    openNote(target);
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

  /* Pictures in a note are steerable: tap one to select it, drag its corner to
     resize it, drag the picture itself to move it. The width travels in the
     markdown as "w=NN" so it survives closing and reopening the note. */
  function enableImageEditing(mount) {
    const body = mount.querySelector('.journal-body');
    if (!body) return;
    const handle = document.createElement('span');
    handle.className = 'img-handle';
    handle.setAttribute('aria-hidden', 'true');
    mount.appendChild(handle);
    let selected = null;
    let resizing = null;
    let dragging = null;

    const place = function () {
      if (!selected || !selected.isConnected) { handle.style.display = 'none'; return; }
      const box = selected.getBoundingClientRect();
      const host = mount.getBoundingClientRect();
      if (!box.width) { handle.style.display = 'none'; return; }
      handle.style.display = 'block';
      handle.style.left = (box.right - host.left - 9) + 'px';
      handle.style.top = (box.bottom - host.top - 9) + 'px';
    };
    const select = function (img) {
      if (selected && selected !== img) selected.classList.remove('selected');
      selected = img && img.tagName === 'IMG' ? img : null;
      if (selected) selected.classList.add('selected');
      place();
    };
    const changed = function () { body.dispatchEvent(new Event('input', { bubbles: true })); };

    body.addEventListener('click', function (event) {
      select(event.target.closest ? event.target.closest('img') : null);
    });

    handle.addEventListener('pointerdown', function (event) {
      if (!selected) return;
      event.preventDefault();
      event.stopPropagation();
      resizing = { x: event.clientX, width: selected.getBoundingClientRect().width };
      try { handle.setPointerCapture(event.pointerId); } catch (e) { /* not capturable */ }
    });
    handle.addEventListener('pointermove', function (event) {
      if (!resizing || !selected) return;
      const max = Math.max(120, body.clientWidth);
      const width = Math.round(Math.min(max, Math.max(72, resizing.width + (event.clientX - resizing.x))));
      selected.style.width = width + 'px';
      selected.setAttribute('data-width', String(width));
      place();
    });
    const finishResize = function () {
      if (!resizing) return;
      resizing = null;
      changed();
    };
    handle.addEventListener('pointerup', finishResize);
    handle.addEventListener('pointercancel', finishResize);

    body.addEventListener('dragstart', function (event) {
      const img = event.target.closest ? event.target.closest('img') : null;
      if (!img) return;
      dragging = img;
      select(img);
      try {
        event.dataTransfer.setData('text/plain', '');
        event.dataTransfer.effectAllowed = 'move';
      } catch (e) { /* older browsers */ }
    });
    body.addEventListener('dragover', function (event) {
      if (!dragging) return;
      event.preventDefault();
      if (event.dataTransfer) event.dataTransfer.dropEffect = 'move';
    });
    body.addEventListener('drop', function (event) {
      if (!dragging) return;
      event.preventDefault();
      const range = document.caretRangeFromPoint ? document.caretRangeFromPoint(event.clientX, event.clientY) : null;
      if (range && body.contains(range.startContainer)) range.insertNode(dragging);
      else body.appendChild(dragging);
      dragging = null;
      place();
      changed();
    });

    body.addEventListener('input', function () { setTimeout(place, 0); });
    body.addEventListener('scroll', place, true);
    window.addEventListener('resize', place);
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
    /* The draft is not a file yet, so it is advertised in the explorer as a
       draft instead of pretending to be a note. */
    moduleState.draft = { title: '', words: 0 };
    renderExplorer();
    const modal = PH.ui.openModal({
      title: 'Draft Mode',
      subtitle: 'Write first. Choose where it lives when you finish.',
      size: 'wide',
      onClose: function () { moduleState.draft = null; renderExplorer(); },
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
        el.querySelector('#draft-title').addEventListener('input', function (event) {
          if (!moduleState.draft) return;
          moduleState.draft.title = event.target.value.trim();
          const label = document.getElementById('draft-row-label');
          if (label) label.textContent = moduleState.draft.title || 'Untitled draft';
        });
        el.querySelector('[data-draft-finish]').onclick = function () { routeDraft(el.querySelector('#draft-title').value.trim(), controller.getMarkdown(), categories); };
      },
    });
  }

  /* “New note” writes a real file right away. The space already answers the
     only question the routing modal asked, so it is saved in the space root
     and opened for typing. */
  async function newNote() {
    if (!PH.storage.state().ready) { PH.settings.openStorageSetup(); return; }
    const base = vaultRoot();
    const title = 'Untitled note';
    let path = base + '/' + U.safeFileName(title) + '.md';
    let counter = 2;
    try {
      while (await PH.storage.exists(path)) {
        path = base + '/' + U.safeFileName(title) + ' (' + counter + ').md';
        counter += 1;
      }
      const now = new Date().toISOString();
      await PH.storage.writeFile(path, PH.editor.compose({ title: title, created: now, updated: now }, '', true));
    } catch (error) {
      PH.ui.toast('Could not create the note: ' + error.message, 'err');
      return;
    }
    PH.store.addInteraction(1);
    await loadTree();
    ensureExpanded(path);
    renderExplorer();
    await openNote(path);
    const titleInput = document.querySelector('#note-title');
    if (titleInput) { titleInput.focus(); titleInput.select(); }
  }

  function routeDraft(title, markdown, categories) {
    if (!title) { PH.ui.toast('Give the note a title before routing it.', 'err'); return; }
    /* Every folder in this space, indented, plus the root as the default. */
    const folders = [];
    (function walk(node, depth) {
      (node.children || []).forEach(function (child) {
        if (child.kind !== 'directory') return;
        folders.push({ path: child.path, label: new Array(depth + 1).join('— ') + child.name });
        walk(child, depth + 1);
      });
    })(moduleState.tree || { children: [] }, 0);
    const modal = PH.ui.openModal({
      title: 'Where does it live?',
      subtitle: 'A note is a real .md file inside this space. Pick a folder or keep it at the top.',
      body:
        '<div class="form-grid">' +
          '<div class="field"><label for="route-folder">Folder</label><div class="select-wrap"><select class="select" id="route-folder">' +
            '<option value="">Space root (no folder)</option>' +
            folders.map(function (folder) { return '<option value="' + U.escapeHTML(folder.path) + '">' + U.escapeHTML(folder.label) + '</option>'; }).join('') +
          '</select></div></div>' +
        '</div>' +
        '<p class="modal-note">The file is saved now. You can move it later by dragging it in the explorer.</p>',
      actions: [
        { label: 'Back', kind: 'ghost' },
        { label: 'Save note', kind: 'primary', onClick: async function (el) {
          const base = el.querySelector('#route-folder').value || vaultRoot();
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
    });
    return modal;
  }

  /* ------------------------------- categories ------------------------------ */
  /* A new space gets a vault folder of its own; nothing is shared with the
     space you were just in. */
  async function createSpace() {
    if (!PH.storage.state().ready) { PH.settings.openStorageSetup(); return; }
    await ensureSpacesLayout();
    const name = await PH.ui.promptModal({ title: 'New space', label: 'Space name', placeholder: 'Research, Work, Journal…', confirmLabel: 'Create space' });
    if (!name) return;
    const clean = name.trim();
    if (!clean) return;
    const folder = spaceFolder(clean);
    const existing = spacesList().find(function (space) {
      return space.folder === folder || space.name.toLowerCase() === clean.toLowerCase();
    });
    if (existing) { await switchSpace(existing.id); return; }
    try {
      /* The folder is created before the space is registered, so a failed write
         can never leave a space in the list that points at nothing. */
      await PH.storage.mkdir(folder);
      await PH.storage.writeFile(folder + '/.keep', '');
      const space = { id: U.uid('space'), name: clean, folder: folder };
      spacesList().push(space);
      await switchSpace(space.id);
      PH.ui.toast('Space “' + clean + '” is ready. Everything you add stays inside it.', 'ok');
    } catch (error) { PH.ui.toast('Could not create the space: ' + error.message, 'err'); }
  }

  /* Switching space swaps the entire vault: tree, index, graph and writes. */
  async function switchSpace(id) {
    const list = spacesList();
    if (!list.some(function (space) { return space.id === id; })) return;
    PH.state.activeSpaceId = id;
    notesState().openPath = null;
    notesState().expanded = [];
    notesState().index = [];
    moduleState.tree = null;
    moduleState.loaded = false;
    moduleState.error = '';
    PH.store.saveNow();
    await loadTree();
    syncViewSwitch();
    renderExplorer();
    if (notesState().view === 'graph') renderGraph();
    else emptyCanvas();
    const vname = document.getElementById('vault-name');
    if (vname) vname.textContent = activeSpace().name;
    /* On a phone the drawer covered the space that had just been opened, so
       creating or picking a space looked like nothing happened. */
    if (window.innerWidth <= 760) {
      const shell = document.getElementById('notes-shell');
      if (shell) shell.classList.remove('side-open');
    }
  }

  function openSpaces() {
    const list = spacesList();
    PH.ui.openModal({
      title: 'Spaces',
      subtitle: 'Each space is its own folder inside Poly Notes. Switching changes the notes, folders and graph.',
      body: '<div class="space-list">' + list.map(function (space) {
        const current = space.id === PH.state.activeSpaceId;
        return '<div class="space-row-wrap">' +
          '<button class="space-row' + (current ? ' on' : '') + '" data-pick-space="' + space.id + '">' +
            PH.icon('folder', 'ico-sm') +
            '<span class="grow">' + U.escapeHTML(space.name) + '</span>' +
            (current ? '<span class="badge">Current</span>' : '') +
          '</button>' +
          (list.length > 1
            ? '<button class="icon-btn space-del" data-del-space="' + space.id + '" title="Delete space" aria-label="Delete space ' + U.escapeHTML(space.name) + '">' + PH.icon('trash', 'ico-sm') + '</button>'
            : '') +
        '</div>';
      }).join('') + '</div>' +
        '<button class="btn outline sm mt-3" data-new-space>' + PH.icon('plus', 'ico-sm') + 'New space</button>',
      actions: [{ label: 'Close', kind: 'ghost' }],
      onMount: function (el) {
        el.querySelectorAll('[data-pick-space]').forEach(function (btn) {
          btn.onclick = async function () {
            PH.ui.closeAllModals();
            await switchSpace(btn.dataset.pickSpace);
          };
        });
        el.querySelectorAll('[data-del-space]').forEach(function (btn) {
          btn.onclick = function () { deleteSpace(btn.dataset.delSpace); };
        });
        el.querySelector('[data-new-space]').onclick = function () {
          PH.ui.closeAllModals();
          createSpace();
        };
      },
    });
  }

  /* State that pointed into a deleted space has to go with it, or the next
     render tries to open a note that is no longer there. */
  function cleanSpaceState(folder) {
    const inside = function (path) { return !!path && (path === folder || path.indexOf(folder + '/') === 0); };
    const ns = notesState();
    ns.tabs = (ns.tabs || []).filter(function (path) { return !inside(path); });
    ns.expanded = expandedList().filter(function (path) { return !inside(path); });
    ns.index = (ns.index || []).filter(function (entry) { return !inside(entry.path); });
    if (inside(ns.openPath)) ns.openPath = null;
    moduleState.history = (moduleState.history || []).filter(function (path) { return !inside(path); });
  }

  /* Deleting a space deletes its folder and everything in it. The last space
     stays, because the vault needs somewhere to open. */
  async function deleteSpace(id) {
    const list = spacesList();
    const space = list.find(function (item) { return item.id === id; });
    if (!space) return;
    if (list.length <= 1) { PH.ui.toast('Keep at least one space. Delete is for the extras.', 'err'); return; }
    let notes = 0;
    if (space.id === PH.state.activeSpaceId && moduleState.tree) {
      try { notes = countTree(moduleState.tree).files; } catch (error) { notes = 0; }
    }
    PH.ui.openModal({
      title: 'Delete “' + space.name + '”?',
      subtitle: 'This deletes the folder ' + space.folder + ' from Poly Notes.',
      body: '<p class="modal-note">' +
        (notes ? notes + ' note' + (notes === 1 ? '' : 's') + ' and everything else in this space ' : 'Everything in this space ') +
        'is deleted with it. This cannot be undone.</p>',
      actions: [
        { label: 'Cancel', kind: 'ghost' },
        { label: 'Delete space', kind: 'danger', onClick: async function () {
          try { await PH.storage.remove(space.folder); }
          catch (error) { PH.ui.toast('Could not delete the folder: ' + error.message, 'err'); return false; }
          PH.state.spaces = spacesList().filter(function (item) { return item.id !== id; });
          cleanSpaceState(space.folder);
          PH.ui.closeAllModals();
          if (PH.state.activeSpaceId === id) {
            PH.state.activeSpaceId = '';
            await switchSpace(PH.state.spaces[0].id);
          } else {
            PH.store.saveNow();
            renderExplorer();
          }
          PH.ui.toast('Space “' + space.name + '” deleted.', 'ok');
        } },
      ],
    });
  }

  /* A folder is just a folder: it sits in the space (or in a folder you pick)
     and a note can live in the space root. Nothing has to be a "category"
     before a note can exist, which is what the old flow forced. */
  async function createFolder(parentPath) {
    if (!PH.storage.state().ready) { PH.settings.openStorageSetup(); return; }
    const base = parentPath || vaultRoot();
    const name = await PH.ui.promptModal({ title: 'New folder', label: 'Folder name', placeholder: 'Ideas, Trading, Journal…', confirmLabel: 'Create folder' });
    if (!name) return;
    const path = base + '/' + U.safeFileName(name);
    try {
      await PH.storage.writeFile(path + '/.keep', '');
      await refreshVault();
      ensureExpanded(path);
      renderExplorer();
      PH.ui.toast('Folder created', 'ok');
    } catch (error) { PH.ui.toast('Could not create the folder: ' + error.message, 'err'); }
  }
  /* Older markup and menu entries still call this name. */

  /* Deleting a note or a folder removes it from the space for good, and every
     piece of state that pointed at it goes with it. */
  function deleteNode(path, kind) {
    if (!PH.storage.state().ready) { PH.settings.openStorageSetup(); return; }
    const name = String(path || '').split('/').pop().replace(/\.md$/i, '');
    PH.ui.openModal({
      title: 'Delete “' + name + '”?',
      subtitle: kind === 'directory' ? 'The folder and everything inside it are removed from this space.' : 'The note is removed from this space.',
      body: '<p class="modal-note">This cannot be undone.</p>',
      actions: [
        { label: 'Cancel', kind: 'ghost' },
        { label: 'Delete', kind: 'danger', onClick: async function () {
          try { await PH.storage.remove(path); }
          catch (error) { PH.ui.toast('Could not delete it: ' + error.message, 'err'); return false; }
          cleanSpaceState(path);
          PH.ui.closeAllModals();
          await loadTree();
          renderExplorer();
          if (notesState().view === 'graph') renderGraph();
          else if (notesState().openPath) openNote(notesState().openPath, { skipHistory: true });
          else emptyCanvas();
          PH.ui.toast('Deleted “' + name + '”', 'ok');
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

  /* Expand a folder *and* everything above it, so a note moved into a collapsed
     folder is visible instead of silently disappearing. */
  function expandFolder(path) {
    if (!path) return;
    const list = expandedList();
    const parts = String(path).split('/');
    for (let i = 2; i <= parts.length; i++) {
      const prefix = parts.slice(0, i).join('/');
      if (prefix && list.indexOf(prefix) === -1) list.push(prefix);
    }
  }

  /* --------------------------------- graph --------------------------------- */
  /* The vault root and the app's own working folders (assets, backups, hidden
     dotfolders) are scaffolding, not ideas, so the graph never draws them as
     nodes. Only real notes and folders the user made appear. */
  const GRAPH_HIDDEN_FOLDERS = ['assets', 'asset', 'polyhex', 'poly notes', 'polyhex folder', 'backups', 'attachments', 'media', '.trash'];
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

  /* The graph is the one screen that must never leave an empty page: a throw
     here used to abort the whole notes render, which is why the page could end
     up with no bar and nothing under it. */
  function renderGraph() {
    try { renderGraphInner(); }
    catch (error) {
      console.error('Poly Notes graph failed:', error);
      if (moduleState.cleanupGraph) { try { moduleState.cleanupGraph(); } catch (e) { /* already gone */ } moduleState.cleanupGraph = null; }
      const canvas = document.getElementById('notes-canvas');
      if (!canvas) return;
      canvas.innerHTML = '<div style="height:100%;display:grid;place-items:center">' +
        '<div class="empty" style="max-width:420px">' + PH.icon('warning') +
          '<strong>The graph could not be drawn</strong>' +
          '<p>' + U.escapeHTML((error && error.message) || 'Unknown error') + '</p>' +
          '<button class="btn primary sm mt-2" data-graph-retry>Try again</button></div></div>';
      const retry = canvas.querySelector('[data-graph-retry]');
      if (retry) retry.onclick = function () { renderGraph(); };
    }
  }

  function renderGraphInner() {
    const canvas = document.getElementById('notes-canvas');
    if (!canvas) return;
    if (moduleState.cleanupGraph) { moduleState.cleanupGraph(); moduleState.cleanupGraph = null; }
    moduleState.graphError = '';
    notesState().view = 'graph';
    PH.store.saveNow();
    /* The graph used to say “your brain is empty” while the vault was still
       being read. Wait for the tree, then draw it. */
    if (!moduleState.tree) {
      canvas.innerHTML = '<div style="height:100%;display:grid;place-items:center"><div class="empty" style="max-width:400px">' +
        PH.icon('grid') + '<strong>Reading the vault…</strong>' +
        '<p>The graph fills in as soon as your notes are read.</p></div></div>';
      const retry = function () { if (notesState().view === 'graph') renderGraph(); };
      /* A failed read leaves the tree null forever; retrying it in a loop put
         the canvas on “Reading the vault…” permanently. Show the error instead. */
      if (moduleState.error) {
        canvas.innerHTML = '<div style="height:100%;display:grid;place-items:center"><div class="empty" style="max-width:400px">' +
          PH.icon('grid') + '<strong>The vault could not be read</strong>' +
          '<p>' + U.escapeHTML(moduleState.error) + '</p></div></div>';
        return;
      }
      if (moduleState.loading) setTimeout(retry, 350);
      else loadTree().then(retry).catch(retry);
      return;
    }
    const graph = buildGraph();
    if (!graph.nodes.length) {
      canvas.innerHTML = '<div style="height:100%;display:grid;place-items:center">' +
        '<div class="empty" style="max-width:420px">' + PH.icon('grid') +
          '<strong>This space is empty</strong>' +
          '<p>Notes and folders in “' + U.escapeHTML(activeSpace().name) + '” fill this graph. Create a note or a folder and it appears here.</p>' +
          '<div class="flex" style="gap:8px;justify-content:center;margin-top:10px">' +
            '<button class="btn primary sm" data-empty-note>New note</button>' +
            '<button class="btn outline sm" data-empty-category>New folder</button>' +
          '</div>' +
        '</div></div>';
      const noteBtn = canvas.querySelector('[data-empty-note]');
      if (noteBtn) noteBtn.onclick = newNote;
      const categoryBtn = canvas.querySelector('[data-empty-category]');
      if (categoryBtn) categoryBtn.onclick = function () { createFolder(); };
      return;
    }

    canvas.innerHTML = '<div class="graph-wrap"><svg class="graph-svg" id="graph-svg" role="img" aria-label="Notes graph"></svg></div>';
    const svg = canvas.querySelector('#graph-svg');
    const rect = canvas.getBoundingClientRect();
    /* These stay mutable: the canvas is resized by orientation changes, the
       phone keyboard and the bottom bar, and a frozen viewBox left the graph
       squeezed into a corner of the new box. */
    let width = Math.max(320, Math.round(rect.width) || 900);
    let height = Math.max(320, Math.round(rect.height) || 620);
    let viewBox = { x: 0, y: 0, w: width, h: height };
    svg.setAttribute('viewBox', '0 0 ' + width + ' ' + height);

    const nodes = graph.nodes;
    const nodeMap = new Map(nodes.map(function (node) { return [node.id, node]; }));
    const links = graph.edges.filter(function (edge) { return nodeMap.has(edge.from) && nodeMap.has(edge.to); });
    const cx = width / 2, cy = height / 2;

    nodes.forEach(function (node, index) {
      const angle = (index / Math.max(1, nodes.length)) * Math.PI * 2;
      const radius = Math.min(width, height) * (0.26 + 0.32 * ((index % 5) / 5));
      node.x = cx + Math.cos(angle) * radius;
      node.y = cy + Math.sin(angle) * radius;
      node.vx = 0; node.vy = 0;
      node.fx = 0; node.fy = 0;
      node.pinned = false;
      node.phase = index * 1.618;
    });
    /* With only a handful of notes, hidden note labels made the graph look
       empty. Show them while the graph is small enough to stay readable. */
    svg.classList.toggle('labels-on', nodes.length <= 14);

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
          const min = a.radius + b.radius + 34;
          if (dist < min) {
            const push = ((min - dist) / dist) * 0.5;
            a.x -= dx * push; a.y -= dy * push;
            b.x += dx * push; b.y += dy * push;
          }
          const force = (7000 / (dist * dist)) * alpha;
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
        const strength = (dist - target) * 0.032 * alpha;
        const fx = (dx / dist) * strength, fy = (dy / dist) * strength;
        a.fx += fx; a.fy += fy;
        b.fx -= fx; b.fy -= fy;
      });
      nodes.forEach(function (node) {
        if (node.pinned) { node.vx = 0; node.vy = 0; return; }
        node.fx += (cx - node.x) * 0.0024 * alpha;
        node.fy += (cy - node.y) * 0.0024 * alpha;
        node.vx = (node.vx + node.fx) * 0.86;
        node.vy = (node.vy + node.fy) * 0.86;
        /* No box: the canvas is a window on the map, not a cage around it. A
           node pushed past the edge is simply outside the current viewBox, and
           framing again brings it back. */
        node.x += node.vx;
        node.y += node.vy;
      });
    }

    const NS = 'http://www.w3.org/2000/svg';
    function addWikiEdge(from, to) {
      if (links.some(function (edge) { return edge.from === from && edge.to === to; })) return;
      links.push({ from: from, to: to, kind: 'wiki' });
      const line = document.createElementNS(NS, 'line');
      line.setAttribute('class', 'graph-edge wiki');
      svg.appendChild(line);
      lineEls.push(line);
      paint();
    }
    const lineEls = links.map(function (edge) {
      const line = document.createElementNS(NS, 'line');
      line.setAttribute('class', 'graph-edge' + (edge.kind === 'wiki' ? ' wiki' : ''));
      svg.appendChild(line);
      return line;
    });
    const groupEls = new Map();
    const circleEls = new Map();
    nodes.forEach(function (node) {
      const group = document.createElementNS(NS, 'g');
      group.setAttribute('class', 'graph-node ' + (node.kind === 'note' ? 'note' : node.kind));
      group.setAttribute('data-node', node.id);
      group.setAttribute('tabindex', '0');
      group.setAttribute('role', 'button');
      group.setAttribute('aria-label', node.label + (node.kind === 'note' ? ' — open note' : ' — open folder'));
      /* A transparent circle gives the node a finger-sized grab area: the
         visible dot is small, so dragging it felt like a lucky shot. */
      const hit = document.createElementNS(NS, 'circle');
      hit.setAttribute('class', 'hit');
      hit.setAttribute('r', String(node.radius + 14));
      group.appendChild(hit);
      const circle = document.createElementNS(NS, 'circle');
      circle.setAttribute('r', String(node.radius));
      circle.setAttribute('opacity', node.kind === 'note' ? '0.92' : '1');
      group.appendChild(circle);
      circleEls.set(node.id, circle);
      const text = document.createElementNS(NS, 'text');
      text.setAttribute('text-anchor', 'middle');
      text.setAttribute('y', String(node.radius + (node.kind === 'note' ? 12 : 15)));
      text.textContent = node.label;
      group.appendChild(text);
      svg.appendChild(group);
      groupEls.set(node.id, group);
    });

    /* Frame the settled layout. The viewBox used to stay the size of the whole
       canvas, so a small vault was drawn as a couple of specks in the middle of
       an empty page — indistinguishable from a broken graph. */
    function fitViewBox() {
      let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
      nodes.forEach(function (node) {
        minX = Math.min(minX, node.x - node.radius);
        maxX = Math.max(maxX, node.x + node.radius);
        minY = Math.min(minY, node.y - node.radius);
        maxY = Math.max(maxY, node.y + node.radius);
      });
      if (!isFinite(minX)) { minX = 0; minY = 0; maxX = width; maxY = height; }
      const padX = 62, padY = 52;
      minX -= padX; maxX += padX; minY -= padY; maxY += padY;
      let w = Math.max(240, maxX - minX);
      let h = Math.max(240, maxY - minY);
      const aspect = width / Math.max(1, height);
      if (w / h > aspect) h = w / aspect; else w = h * aspect;
      /* Cap the zoom so a two-node graph does not blow the labels up to poster
         size. Roughly 2.2x at most. */
      w = Math.max(w, width / 2.2);
      h = Math.max(h, height / 2.2);
      const midX = (minX + maxX) / 2;
      const midY = (minY + maxY) / 2;
      viewBox = { x: midX - w / 2, y: midY - h / 2, w: w, h: h };
      applyViewBox();
    }

    function applyViewBox() {
      svg.setAttribute('viewBox', viewBox.x.toFixed(1) + ' ' + viewBox.y.toFixed(1) + ' ' + viewBox.w.toFixed(1) + ' ' + viewBox.h.toFixed(1));
    }

    /* The breathing is a drawing offset, not a position change. It used to be
       added to node.x/node.y on every frame, which walked every node away from
       the layout for as long as the graph stayed open. */
    let visualTime = 0;
    let motionScale = 1;
    function wobble(node) {
      if (!visualTime) return { x: 0, y: 0 };
      return {
        x: Math.cos(visualTime * 0.00034 + node.phase) * 1.3 * motionScale,
        y: Math.sin(visualTime * 0.00029 + node.phase) * 1.3 * motionScale,
      };
    }

    function paint() {
      links.forEach(function (edge, index) {
        const line = lineEls[index];
        const a = nodeMap.get(edge.from), b = nodeMap.get(edge.to);
        if (!line || !a || !b) return;
        const oa = wobble(a), ob = wobble(b);
        line.setAttribute('x1', (a.x + oa.x).toFixed(2));
        line.setAttribute('y1', (a.y + oa.y).toFixed(2));
        line.setAttribute('x2', (b.x + ob.x).toFixed(2));
        line.setAttribute('y2', (b.y + ob.y).toFixed(2));
      });
      nodes.forEach(function (node) {
        const group = groupEls.get(node.id);
        const offset = wobble(node);
        if (group) group.setAttribute('transform', 'translate(' + (node.x + offset.x).toFixed(2) + ',' + (node.y + offset.y).toFixed(2) + ')');
      });
    }

    /* Settle first so the first frame is already readable, then frame it. */
    /* 320 settle frames is fine for a dozen notes but quadratic: a 250-note
       vault spent seconds of blocked main thread before the first paint. The
       frame budget keeps the first draw responsive at any size. */
    const pairs = Math.max(1, (nodes.length * (nodes.length - 1)) / 2);
    const settleFrames = Math.max(30, Math.min(320, Math.round(2600000 / pairs)));
    for (let settle = 0; settle < settleFrames; settle++) step(0.9);
    fitViewBox();
    paint();

    const tip = document.createElement('div');
    tip.className = 'graph-tip';
    tip.style.display = 'none';
    canvas.querySelector('.graph-wrap').appendChild(tip);

    /* A graph without any visible controls felt dead, especially on a phone
       where a pinch is the only other way to zoom. This bar also reports what
       is on screen, so an empty graph is explained instead of just blank. */
    const bar = document.createElement('div');
    bar.className = 'graph-bar';
    /* Zooming is a gesture now, not a button: wheel on a computer, pinch on a
       phone, double-click or double-tap to frame everything again. */
    bar.innerHTML =
      '<span class="graph-count">' + nodes.length + ' nodes · ' + links.length + ' link' + (links.length === 1 ? '' : 's') + '</span>';
    canvas.querySelector('.graph-wrap').appendChild(bar);

    let pointerDrag = null;
    let dragPin = null;
    let suppressClick = false;
    let linkLine = null;
    let raf = null;
    let alpha = 0.6;

    const svgPoint = function (event) {
      const box = svg.getBoundingClientRect();
      return {
        x: viewBox.x + ((event.clientX - box.left) / box.width) * viewBox.w,
        y: viewBox.y + ((event.clientY - box.top) / box.height) * viewBox.h,
      };
    };

    /* The graph is a map: wheel zooms toward the pointer, dragging the
       background moves it, double-click refits everything. */
    svg.addEventListener('wheel', function (event) {
      event.preventDefault();
      const box = svg.getBoundingClientRect();
      const px = viewBox.x + ((event.clientX - box.left) / box.width) * viewBox.w;
      const py = viewBox.y + ((event.clientY - box.top) / box.height) * viewBox.h;
      const ratio = U.clamp(viewBox.w * (event.deltaY > 0 ? 1.12 : 1 / 1.12), 140, width * 2.2) / viewBox.w;
      viewBox = {
        x: px - (px - viewBox.x) * ratio,
        y: py - (py - viewBox.y) * ratio,
        w: viewBox.w * ratio,
        h: viewBox.h * ratio,
      };
      applyViewBox();
    }, { passive: false });

    let panning = null;
    svg.addEventListener('pointerdown', function (event) {
      if (event.target.closest && event.target.closest('[data-node]')) return;
      panning = { x: event.clientX, y: event.clientY, view: Object.assign({}, viewBox) };
      svg.classList.add('panning');
      /* Capture keeps the pan going when the pointer leaves the svg, but it has
         to be handed back — a capture that outlives its gesture stole every
         later pointer event and left the graph unable to drag or pan again. */
      if (svg.setPointerCapture) { try { svg.setPointerCapture(event.pointerId); } catch (e) { /* not capturable */ } }
    });
    svg.addEventListener('pointermove', function (event) {
      if (!panning) return;
      const box = svg.getBoundingClientRect();
      viewBox.x = panning.view.x - ((event.clientX - panning.x) / box.width) * panning.view.w;
      viewBox.y = panning.view.y - ((event.clientY - panning.y) / box.height) * panning.view.h;
      applyViewBox();
    });
    const endPan = function (event) {
      if (event && event.pointerId != null && svg.hasPointerCapture && svg.hasPointerCapture(event.pointerId)) {
        try { svg.releasePointerCapture(event.pointerId); } catch (e) { /* already gone */ }
      }
      if (!panning) return;
      panning = null;
      svg.classList.remove('panning');
    };
    svg.addEventListener('pointerup', endPan);
    svg.addEventListener('pointercancel', endPan);
    svg.addEventListener('lostpointercapture', endPan);
    svg.addEventListener('dblclick', function (event) {
      if (event.target.closest && event.target.closest('[data-node]')) return;
      fitViewBox();
    });

    /* Two fingers zoom around their midpoint, the way a map does. The − and +
       buttons are gone: a touch screen and a wheel are the controls now, and a
       quick double-tap frames everything again. */
    const touches = new Map();
    let pinch = null;
    let lastTapEnd = 0;
    svg.addEventListener('pointerdown', function (event) {
      if (event.pointerType !== 'touch') return;
      touches.set(event.pointerId, { x: event.clientX, y: event.clientY });
      if (touches.size !== 2) return;
      panning = null;
      svg.classList.remove('panning');
      const pts = Array.from(touches.values());
      pinch = {
        dist: Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y),
        view: Object.assign({}, viewBox),
        mid: { x: (pts[0].x + pts[1].x) / 2, y: (pts[0].y + pts[1].y) / 2 },
      };
    }, true);
    svg.addEventListener('pointermove', function (event) {
      if (event.pointerType !== 'touch' || touches.size !== 2) return;
      touches.set(event.pointerId, { x: event.clientX, y: event.clientY });
      if (!pinch || !pinch.dist) return;
      const pts = Array.from(touches.values());
      const dist = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
      if (!dist) return;
      const box = svg.getBoundingClientRect();
      const px = pinch.view.x + ((pinch.mid.x - box.left) / box.width) * pinch.view.w;
      const py = pinch.view.y + ((pinch.mid.y - box.top) / box.height) * pinch.view.h;
      const ratio = U.clamp(pinch.view.w * (pinch.dist / dist), 140, width * 2.2) / pinch.view.w;
      viewBox = {
        x: px - (px - pinch.view.x) * ratio,
        y: py - (py - pinch.view.y) * ratio,
        w: pinch.view.w * ratio,
        h: pinch.view.h * ratio,
      };
      applyViewBox();
      if (event.cancelable) event.preventDefault();
    }, { passive: false });
    const endTouch = function (event) {
      if (event.pointerType !== 'touch') return;
      const single = touches.size === 1;
      touches.delete(event.pointerId);
      if (touches.size < 2) pinch = null;
      if (!single || pointerDrag) return;
      if (event.target.closest && event.target.closest('[data-node]')) return;
      const now = Date.now();
      if (now - lastTapEnd < 320) fitViewBox();
      lastTapEnd = now;
    };
    svg.addEventListener('pointerup', endTouch);
    svg.addEventListener('pointercancel', endTouch);

    function showTip(node, event) {
      tip.textContent = node.label;
      tip.style.display = 'block';
      const box = canvas.getBoundingClientRect();
      tip.style.left = (event.clientX - box.left + 12) + 'px';
      tip.style.top = (event.clientY - box.top + 12) + 'px';
    }

    function activateNode(node) {
      if (node.kind === 'note') {
        /* Opening a note leaves the graph, so the Files/Graph switch has to
           follow it — it used to stay lit on Graph. */
        notesState().view = 'note';
        syncViewSwitch();
        return openNote(node.path);
      }
      if (node.kind === 'directory') return openFolderSummary(node);
    }

    nodes.forEach(function (node) {
      const group = groupEls.get(node.id);
      group.addEventListener('mouseenter', function (event) { showTip(node, event); });
      group.addEventListener('mouseleave', function () { tip.style.display = 'none'; });
      group.addEventListener('pointerdown', function (event) {
        event.preventDefault();
        if (svg.setPointerCapture) { try { svg.setPointerCapture(event.pointerId); } catch (e) { /* not capturable */ } }
        group.classList.add('dragging');
        const startPoint = svgPoint(event);
        pointerDrag = {
          node: node,
          start: startPoint,
          moved: false,
          offsetX: node.x - startPoint.x,
          offsetY: node.y - startPoint.y,
        };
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
      /* The node follows the pointer while the graph keeps breathing; the
         animation loop reads dragPin so the drift does not fight the drag. */
      const grabbed = pointerDrag.node;
      dragPin = {
        node: grabbed,
        x: point.x + pointerDrag.offsetX,
        y: point.y + pointerDrag.offsetY,
      };
      /* Move it on this event instead of waiting for the next animation frame,
         so the node sits under the pointer instead of lagging behind it. */
      grabbed.x = dragPin.x;
      grabbed.y = dragPin.y;
      grabbed.vx = 0;
      grabbed.vy = 0;
      paint();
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
      const drop = dragPin ? { x: dragPin.x, y: dragPin.y } : null;
      pointerDrag = null;
      dragPin = null;
      const group = groupEls.get(drag.node.id);
      if (group) group.classList.remove('dragging');
      if (linkLine) { linkLine.remove(); linkLine = null; }
      /* Only a tap needs the click guard; after a drag the next tap must work. */
      suppressClick = !drag.moved;
      if (!drag.moved) { activateNode(drag.node); return; }
      /* Where a node is dropped is where it stays: it is pinned instead of
         floating off again on the next frame. */
      if (drop) {
        drag.node.x = drop.x;
        drag.node.y = drop.y;
        drag.node.vx = 0;
        drag.node.vy = 0;
        drag.node.pinned = true;
        /* Let the rest of the graph settle around the new position instead of
           staying frozen in the layout it had before the drag. */
        alpha = Math.max(alpha, 0.45);
      }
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
        /* Only the new edge is drawn. Re-rendering the whole graph after every
           link reset every node, which is why drags felt like they did nothing. */
        addWikiEdge(drag.node.id, target.id);
        PH.ui.toast('Linked ' + drag.node.label + ' → ' + target.label, 'ok');
      } catch (error) { PH.ui.toast('Could not write the link.', 'err'); }
    }

    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);
    window.addEventListener('pointercancel', onPointerUp);

    /* Releasing the pointer outside the window, or hiding the tab, never sends a
       pointerup. Without this the drag stayed armed forever and its node stayed
       pinned wherever the pointer was last seen. */
    const cancelPointerDrag = function () {
      if (pointerDrag) {
        const group = groupEls.get(pointerDrag.node.id);
        if (group) group.classList.remove('dragging');
      }
      pointerDrag = null;
      dragPin = null;
      if (linkLine) { linkLine.remove(); linkLine = null; }
    };
    const onVisibilityChange = function () { if (document.hidden) cancelPointerDrag(); };
    const onPointerLeave = function (event) {
      /* buttons === 0 means the gesture was already released, not dragged out. */
      if (event.pointerType === 'mouse' && event.buttons === 0) cancelPointerDrag();
    };
    window.addEventListener('blur', cancelPointerDrag);
    document.addEventListener('visibilitychange', onVisibilityChange);
    svg.addEventListener('pointerleave', onPointerLeave);

    /* Always animate. "Reduce motion" used to switch the loop off entirely,
       which left a frozen picture on any device whose OS has animations turned
       off — it now only calms the movement instead of killing it. */
    const reduceMotion = !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
    motionScale = reduceMotion ? 0.4 : 1;
    const animate = function (time) {
      if (!document.body.contains(svg)) { raf = null; return; }
      /* One bad frame used to throw straight out of this callback, so the next
         frame was never requested and every node stopped dead at once. The loop
         now reports the fault and keeps going. */
      try {
        /* While a node is held, the graph holds still with it. Letting the
           force step run under the pointer is what made neighbours creep
           towards the dragged node and then snap back. */
        visualTime = time;
        /* The force step is quadratic in the node count, so it runs only until
           the layout settles. The old permanent floor kept it running every
           frame for as long as the graph stayed open, which pegged the main
           thread on a big vault and made switching back to Files feel like a
           load. Once alpha has decayed the graph holds still instead. */
        const settled = alpha <= 0.015;
        if (!pointerDrag && !settled) {
          step(alpha);
          alpha *= 0.985;
        }
        if (dragPin) {
          dragPin.node.x = dragPin.x;
          dragPin.node.y = dragPin.y;
          dragPin.node.vx = 0;
          dragPin.node.vy = 0;
        }
        /* Breathing is a per-frame DOM write for every node, so keep it on
           small graphs and skip it once a large one has settled; a drag and a
           drop still repaint the graph themselves. */
        if (nodes.length <= 30) {
          nodes.forEach(function (node) {
            const circle = circleEls.get(node.id);
            if (circle) {
              const breath = 1 + Math.sin(time * 0.0016 + node.phase) * 0.07 * motionScale;
              circle.setAttribute('r', (node.radius * breath).toFixed(2));
            }
          });
          paint();
        } else if (!settled || dragPin) {
          paint();
        }
      } catch (error) {
        if (!moduleState.graphError) {
          moduleState.graphError = error && error.message;
          console.error('Poly Notes graph frame failed:', error);
        }
      }
      raf = requestAnimationFrame(animate);
    };
    raf = requestAnimationFrame(animate);

    /* Re-frame whenever the canvas changes size. Swiping the drawer, rotating
       the phone or opening the keyboard all change it, and before this the
       graph kept drawing into the old box. */
    let resizeObserver = null;
    const fitToCanvas = function () {
      const box = canvas.getBoundingClientRect();
      if (!box.width || !box.height) return;
      const nextW = Math.round(box.width), nextH = Math.round(box.height);
      if (Math.abs(nextW - width) < 2 && Math.abs(nextH - height) < 2) return;
      width = nextW; height = nextH;
      nodes.forEach(function (node) {
        node.x = U.clamp(node.x, node.radius + 22, width - node.radius - 22);
        node.y = U.clamp(node.y, node.radius + 22, height - node.radius - 22);
      });
      fitViewBox();
      paint();
    };
    if (typeof ResizeObserver === 'function') {
      resizeObserver = new ResizeObserver(function () { fitToCanvas(); });
      resizeObserver.observe(canvas);
    }
    window.addEventListener('resize', fitToCanvas);
    window.addEventListener('orientationchange', fitToCanvas);

    moduleState.cleanupGraph = function () {
      if (raf) cancelAnimationFrame(raf);
      raf = null;
      if (resizeObserver) { resizeObserver.disconnect(); resizeObserver = null; }
      window.removeEventListener('resize', fitToCanvas);
      window.removeEventListener('orientationchange', fitToCanvas);
      cancelPointerDrag();
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
      window.removeEventListener('pointercancel', onPointerUp);
      window.removeEventListener('blur', cancelPointerDrag);
      document.removeEventListener('visibilitychange', onVisibilityChange);
      svg.removeEventListener('pointerleave', onPointerLeave);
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
    const shell = document.getElementById('notes-shell');
    /* On a phone the explorer is an off-canvas drawer, so this button only
       opens and closes the drawer. Collapsing the rail is a desktop idea. */
    if (window.innerWidth <= 760) {
      if (shell) shell.classList.toggle('side-open');
      return;
    }
    notesState().sidebarCollapsed = !notesState().sidebarCollapsed;
    PH.store.saveNow();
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
          btn.onclick = async function () {
            PH.ui.closePopover();
            notesState().sort = btn.dataset.sort || 'name';
            PH.store.saveNow();
            await loadTree();
            renderExplorer();
            PH.ui.toast('Explorer sorted by ' + (btn.dataset.sort === 'updated' ? 'last edited' : 'name') + '.', 'ok');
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
        '<button class="pop-row" data-menu="folder" style="width:100%"><span>New folder</span></button>' +
        '<button class="pop-row" data-menu="space" style="width:100%"><span>New space</span></button>',
      onMount: function (pop) {
        pop.querySelectorAll('[data-menu]').forEach(function (btn) {
          btn.onclick = function () {
            PH.ui.closePopover();
            const action = btn.dataset.menu;
            if (action === 'modules') openModules();
            if (action === 'daily') PH.editor.openJournal(U.todayKey(), { onSaved: function () { PH.refresh(); } });
            if (action === 'settings') PH.settings.openSettings();
            if (action === 'folder') createFolder();
            if (action === 'space') createSpace();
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
      subtitle: tabs.length ? tabs.length + (tabs.length === 1 ? ' note open this session.' : ' notes open this session.') : 'No tabs yet.',
      body: tabs.length
        ? '<div class="tab-strip">' + tabs.map(function (path, index) {
            const entry = noteByPath(path);
            const active = notesState().openPath === path;
            /* No icons: a numbered square and the title, the way Chrome and
               Obsidian show a tab. The close button is a sibling, not nested
               inside the open button. */
            return '<div class="tab-item' + (active ? ' on' : '') + '">' +
              '<button class="tab-open" data-tab-open="' + U.escapeHTML(path) + '">' +
                '<span class="tab-index">' + (index + 1) + '</span>' +
                '<span class="tab-title">' + U.escapeHTML(entry ? entry.title : path) + '</span>' +
              '</button>' +
              '<button class="tab-close" data-tab-close="' + U.escapeHTML(path) + '" aria-label="Close tab">' + PH.icon('close', 'ico-sm') + '</button>' +
            '</div>';
          }).join('') + '</div>'
        : '<p class="modal-note">Open a note and it appears here.</p>',
      actions: tabs.length
        ? [
            { label: 'Close all', kind: 'ghost', onClick: function () {
              notesState().tabs = [];
              PH.store.saveNow();
              PH.ui.toast('All tabs closed', 'ok');
            } },
            { label: 'Done', kind: 'primary' },
          ]
        : [{ label: 'Close', kind: 'ghost' }],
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
            openTabs();
          };
        });
      },
    });
  }

  function openModules() {
    const modules = notesState().modules;
    /* The last flag says whether the module is actually built. Every switch
       used to be live even when nothing was behind it, which is why so many of
       them "did not work". */
    const groups = [
      { title: 'Visual and spatial', items: [['graph', 'Graph view', 'The brain map', true], ['canvas', 'Canvas', 'Infinite whiteboard', false], ['slides', 'Slides', 'Present Markdown', false]] },
      { title: 'Organization and retrieval', items: [['search', 'Global search', 'Search the vault', true], ['tags', 'Tags', 'YAML tags', false], ['bookmarks', 'Bookmarks', 'Keep favourites', false], ['outline', 'Outline', 'Headings on the rail', true]] },
      { title: 'Automation', items: [['templates', 'Templates', 'Starter notes', false], ['dailyNotes', 'Daily Notes', 'The journal, same file', true], ['uniqueNotes', 'Unique Note Creator', 'Zettelkasten timestamps', false]] },
      { title: 'Navigation and workflow', items: [['quickSwitcher', 'Quick Switcher', 'Jump between notes', false], ['pagePreview', 'Page preview', 'Peek on hover', false], ['workspaces', 'Workspaces', 'Saved layouts', false], ['slash', 'Slash commands', 'Commands from the line', false]] },
      { title: 'Utility', items: [['wordCount', 'Word count', 'Shown under the title', true], ['backlinks', 'Backlinks', 'Who links here', true], ['recovery', 'File recovery', 'Snapshots in Backups/', false], ['audio', 'Audio recorder', 'Voice notes', false]] },
    ];
    PH.ui.openModal({
      title: 'Core modules',
      subtitle: 'Switch built-in parts on or off. Anything marked Soon is not built yet, so it stays off.',
      body: groups.map(function (group) {
        return '<div class="modules-group">' + group.title + '</div>' + group.items.map(function (item) {
          const available = item[3] !== false;
          const on = available && modules[item[0]] !== false;
          return '<div class="module-row' + (available ? '' : ' module-soon') + '">' +
            '<div class="mname">' + item[1] + (available ? '' : ' <span class="badge">Soon</span>') + '<small>' + item[2] + '</small></div>' +
            '<label class="switch"><input type="checkbox" data-module="' + item[0] + '"' + (on ? ' checked' : '') + (available ? '' : ' disabled') + '><span class="track"></span></label></div>';
        }).join('');
      }).join('') +
      (modules.dailyNotes !== false ? '<button class="btn outline sm mt-3" data-open-daily>' + PH.icon('calendar', 'ico-sm') + 'Open today’s journal</button>' : ''),
      actions: [{ label: 'Done', kind: 'primary' }],
      onMount: function (el) {
        el.querySelectorAll('[data-module]').forEach(function (input) {
          input.onchange = function () {
            notesState().modules[input.dataset.module] = input.checked;
            PH.store.saveNow();
            /* Turning the graph or search off has to change the page now, not
               after a reload. */
            if (input.dataset.module === 'graph' || input.dataset.module === 'search') {
              PH.ui.closeAllModals();
              PH.refresh();
            }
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

  /* A one-time folder move that half-finished is reported in the page and can
     be dismissed. It never replaces the vault with an error screen. */
  function showLayoutNotice(el) {
    const page = el.querySelector('#notes-page');
    if (!page) return;
    const notice = document.createElement('div');
    notice.className = 'storage-note';
    notice.innerHTML = PH.icon('folder') +
      '<span><strong>The spaces folder could not be set up.</strong> ' + U.escapeHTML(moduleState.layoutError) +
      ' Your notes are still on the device.</span>' +
      '<button class="btn sm primary" data-spaces-retry>Try again</button>' +
      '<button class="btn sm ghost" data-spaces-dismiss>Hide</button>';
    page.insertBefore(notice, page.firstChild);
    PH.hydrateIcons(notice);
    const retry = notice.querySelector('[data-spaces-retry]');
    if (retry) retry.onclick = function () { moduleState.layoutError = ''; moduleState.layoutReady = false; PH.refresh(); };
    const hide = notice.querySelector('[data-spaces-dismiss]');
    if (hide) hide.onclick = function () { moduleState.layoutError = ''; notice.remove(); };
  }

  /* --------------------------------- render -------------------------------- */
  async function render(el) {
    /* Reading the vault can wait on disk. If the user has already tapped away
       from Poly Notes, this run must not paint notes into another tab. */
    const epoch = PH.routeEpoch || 0;
    const stale = function () { return epoch !== (PH.routeEpoch || 0); };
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

    if (notesState().view === 'graph' && notesState().modules.graph === false) notesState().view = 'note';
    /* One-time disk layout: every space gets its own folder inside Poly Notes.
       A large vault takes a moment to move, so say what is happening instead
       of leaving the page blank while it runs. */
    if (PH.state.spaceLayout !== 'nested' && !moduleState.layoutReady && PH.storage.state().ready) {
      el.innerHTML = '<div class="notes-shell" style="grid-template-columns:1fr"><div class="notes-main"><div class="notes-canvas">' +
        '<div class="empty" style="height:100%;place-content:center">' + PH.icon('folder') +
          '<strong>Preparing your spaces…</strong>' +
          '<p>Each space is being filed into its own folder inside Poly Notes. Nothing is deleted.</p>' +
        '</div></div></div></div>';
      PH.hydrateIcons(el);
    }
    await ensureSpacesLayout();
    if (stale()) return;
    if (!moduleState.recovered) {
      moduleState.recovered = true;
      try { await recoverVaultEntries(); } catch (e) { console.error('Poly Notes: recovery failed', e); }
      for (const space of spacesList()) {
        try { await dropDuplicateFolders(space); } catch (e) { /* a copy simply stays */ }
      }
      if (stale()) return;
    }
    el.innerHTML = '<div id="notes-page">' + shellHtml() + '</div>';    PH.hydrateIcons(el);
    bindShell(el);
    if (moduleState.layoutError) showLayoutNotice(el);
    renderExplorer();

    if (!moduleState.loaded && !moduleState.loading) {
      const tree = document.getElementById('notes-tree');
      if (tree) tree.innerHTML = '<div class="empty" style="padding:20px 8px"><span class="small">Reading the vault…</span></div>';
      await loadTree();
      if (stale()) return;
      renderExplorer();
    }
    if (stale()) return;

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
    newNote: newNote,
    openDraft: openDraft,
    openNote: openNote,
    loadTree: loadTree,
  };
})();
