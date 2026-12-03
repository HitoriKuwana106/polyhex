/* PolyHex — the one root folder every feature writes to.
   File System Access API when available, origin private storage as fallback,
   and a last-resort private store so the lock rule still holds everywhere. */
(function () {
  'use strict';
  const PH = (window.PH = window.PH || {});

  const ROOT_DIRS = ['Poly Notes', 'Journals', 'Challenge History', 'Data', 'Media', 'Backups'];
  /* Every folder that holds captures gets a .nomedia guard so Android's gallery
     and media scanner ignore the user's images. */
  /* Poly Notes holds one folder per space, so a vault-level assets folder is
     created inside the space that needs one instead of in the vault root. */
  const ASSET_DIRS = ['Media', 'Journals/assets'];
  const LEGACY_VAULT_ASSETS = 'Poly Notes/assets';
  const KIND_KEY = 'polyhex.storageKind.v1';
  const KV_DB = 'polyhex-kv';
  const KV_STORE = 'kv';
  const VFS_KEY = 'polyhex.vfs.v1';
  const MODE_KEY = 'polyhex.storageMode.v1';

  const state = {
    kind: null,        // 'folder' | 'opfs' | 'local'
    name: '',
    status: 'none',    // 'none' | 'ready' | 'permission' | 'error'
    error: '',
    handle: null,
    /* True when the chosen folder is remembered but the browser would not
       re-grant it this session, so writes go to private storage for now. The
       user has to reconnect the folder to get their notes back on disk. */
    fallback: false,
    lostFolder: '',
    mode: 'private',    // 'private' | 'folder' | 'both'
    mirrorReady: false, // private app storage opened as the folder's copy
  };

  let listeners = [];
  let opfsRoot = null;
  let pendingHandle = null;

  function emit() {
    listeners.forEach(function (fn) { try { fn(publicState()); } catch (e) { console.error(e); } });
  }

  function publicState() {
    return {
      kind: state.kind, name: state.name, status: state.status,
      error: state.error, ready: state.status === 'ready',
      fallback: state.fallback, lostFolder: state.lostFolder,
      mode: mode(), mirror: mirrorOn(),
    };
  }

  /* ------------------------------- IndexedDB kv ------------------------------ */
  function openKV() {
    return new Promise(function (resolve, reject) {
      const req = indexedDB.open(KV_DB, 1);
      req.onupgradeneeded = function () { req.result.createObjectStore(KV_STORE); };
      req.onsuccess = function () { resolve(req.result); };
      req.onerror = function () { reject(req.error); };
    });
  }
  async function kvGet(key) {
    try {
      const db = await openKV();
      return await new Promise(function (resolve) {
        const req = db.transaction(KV_STORE, 'readonly').objectStore(KV_STORE).get(key);
        req.onsuccess = function () { resolve(req.result); };
        req.onerror = function () { resolve(undefined); };
      });
    } catch (e) { return undefined; }
  }
  async function kvSet(key, value) {
    try {
      const db = await openKV();
      await new Promise(function (resolve) {
        const req = db.transaction(KV_STORE, 'readwrite').objectStore(KV_STORE).put(value, key);
        req.onsuccess = resolve; req.onerror = resolve;
      });
    } catch (e) { /* private mode */ }
  }
  async function kvDel(key) {
    try {
      const db = await openKV();
      await new Promise(function (resolve) {
        const req = db.transaction(KV_STORE, 'readwrite').objectStore(KV_STORE).delete(key);
        req.onsuccess = resolve; req.onerror = resolve;
      });
    } catch (e) { /* ignore */ }
  }

  /* -------------------------------- path bits ------------------------------- */
  function parts(path) { return String(path || '').split('/').filter(Boolean); }
  function norm(path) { return parts(path).join('/'); }
  function parentOf(path) { const p = parts(path); p.pop(); return p.join('/'); }
  function nameOf(path) { const p = parts(path); return p[p.length - 1] || ''; }

  /* -------------------------------- local VFS -------------------------------- */
  function readVFS() {
    try { return JSON.parse(localStorage.getItem(VFS_KEY) || '{}') || {}; }
    catch (e) { return {}; }
  }
  function writeVFS(vfs) {
    try { localStorage.setItem(VFS_KEY, JSON.stringify(vfs)); }
    catch (e) { throw new Error('Private app storage is full. Export your workspace, then remove some files.'); }
  }

  const local = {
    readDir: async function (path) {
      const prefix = norm(path) ? norm(path) + '/' : '';
      const vfs = readVFS();
      const seen = new Map();
      Object.keys(vfs).forEach(function (key) {
        if (!key.startsWith(prefix)) return;
        const rest = key.slice(prefix.length);
        const [head] = rest.split('/');
        if (!head) return;
        seen.set(head, { name: head, kind: rest.includes('/') ? 'directory' : 'file' });
      });
      return Array.from(seen.values()).sort(function (a, b) {
        if (a.kind !== b.kind) return a.kind === 'directory' ? -1 : 1;
        return a.name.localeCompare(b.name);
      });
    },
    readFile: async function (path) {
      const vfs = readVFS();
      const value = vfs[norm(path)];
      if (value == null) throw new Error('File not found: ' + path);
      return value;
    },
    writeFile: async function (path, text) {
      const vfs = readVFS();
      vfs[norm(path)] = text;
      writeVFS(vfs);
    },
    writeBinary: async function (path, blob) {
      const dataUrl = await blobToDataURL(blob);
      const vfs = readVFS();
      vfs[norm(path)] = dataUrl;
      writeVFS(vfs);
    },
    remove: async function (path) {
      const vfs = readVFS();
      const target = norm(path);
      Object.keys(vfs).forEach(function (key) {
        if (key === target || key.startsWith(target + '/')) delete vfs[key];
      });
      writeVFS(vfs);
    },
    /* The flat key/value store cannot hold an empty folder, so a key means
       "file" and a prefix means "folder"; nothing at all means "missing". */
    stat: async function (path) {
      const target = norm(path);
      if (!target) return 'directory';
      const vfs = readVFS();
      if (vfs[target] != null) return 'file';
      const prefix = target + '/';
      return Object.keys(vfs).some(function (key) { return key.startsWith(prefix); }) ? 'directory' : null;
    },
    mkdir: async function () { /* folders exist only as key prefixes here */ },
    readBlob: async function (path) {
      const vfs = readVFS();
      const value = vfs[norm(path)];
      if (value == null) throw new Error('File not found: ' + path);
      if (String(value).startsWith('data:')) return dataURLToBlob(value);
      return new Blob([String(value)], { type: 'text/plain' });
    },
  };

  /* ------------------------------ handle-backed ------------------------------ */
  async function rootHandle() {
    if (state.kind === 'folder') return state.handle;
    if (state.kind === 'opfs') {
      if (!opfsRoot) opfsRoot = await navigator.storage.getDirectory();
      return opfsRoot;
    }
    return null;
  }

  async function dirAt(root, path, create) {
    let dir = root;
    for (const part of parts(path)) dir = await dir.getDirectoryHandle(part, { create: !!create });
    return dir;
  }

  async function fileAt(root, path, create) {
    const list = parts(path);
    const name = list.pop();
    const dir = await dirAt(root, list.join('/'), create);
    return dir.getFileHandle(name, { create: !!create });
  }

  /* A name means either a file or a folder here, and the two need different
     removal calls: recursive removal on a file is a TypeError for the browser.
     Returns null when nothing of that name is there. */
  async function kindAt(dir, name) {
    try { await dir.getFileHandle(name, { create: false }); return 'file'; } catch (e) { /* maybe a folder */ }
    try { await dir.getDirectoryHandle(name, { create: false }); return 'directory'; } catch (e) { /* missing */ }
    return null;
  }

  /* Deleting something that is already gone is the result the caller asked
     for, not a failure: a space whose folder was created in a storage that is
     no longer open must still be removable from the list. */
  async function removeEntryGently(dir, name, kind) {
    const attempts = kind === 'directory' ? [{ recursive: true }, {}] : [{}, { recursive: true }];
    let last = null;
    for (const options of attempts) {
      try { await dir.removeEntry(name, options); return; }
      catch (error) {
        if (error && error.name === 'NotFoundError') return;
        last = error;
        if (!error || error.name !== 'TypeMismatchError') throw error;
      }
    }
    throw last;
  }

  const fsa = {
    readDir: async function (path) {
      const root = await rootHandle();
      const dir = await dirAt(root, path, false);
      const out = [];
      for await (const entry of dir.values()) out.push({ name: entry.name, kind: entry.kind });
      return out.sort(function (a, b) {
        if (a.kind !== b.kind) return a.kind === 'directory' ? -1 : 1;
        return a.name.localeCompare(b.name);
      });
    },
    readFile: async function (path) {
      const root = await rootHandle();
      const handle = await fileAt(root, path, false);
      const file = await handle.getFile();
      return await file.text();
    },
    writeFile: async function (path, text) {
      const root = await rootHandle();
      const handle = await fileAt(root, path, true);
      const writable = await handle.createWritable();
      await writable.write(text);
      await writable.close();
    },
    writeBinary: async function (path, blob) {
      const root = await rootHandle();
      const handle = await fileAt(root, path, true);
      const writable = await handle.createWritable();
      await writable.write(blob);
      await writable.close();
    },
    remove: async function (path) {
      const root = await rootHandle();
      const list = parts(path);
      const name = list.pop();
      if (!name) throw new Error('The workspace root itself is never deleted.');
      let dir;
      try { dir = await dirAt(root, list.join('/'), false); }
      catch (error) {
        if (error && error.name === 'NotFoundError') return;
        throw error;
      }
      const kind = await kindAt(dir, name);
      if (!kind) return;
      await removeEntryGently(dir, name, kind);
    },
    stat: async function (path) {
      const root = await rootHandle();
      const list = parts(path);
      const name = list.pop();
      if (!name) return 'directory';
      let dir;
      try { dir = await dirAt(root, list.join('/'), false); } catch (e) { return null; }
      return kindAt(dir, name);
    },
    mkdir: async function (path) {
      const root = await rootHandle();
      await dirAt(root, path, true);
    },
    readBlob: async function (path) {
      const root = await rootHandle();
      const handle = await fileAt(root, path, false);
      return await handle.getFile();
    },
  };

  /* -------------------------------- Android SAF ------------------------------ */
  /* A WebView has no File System Access API, so the app asks Android's own
     picker through the SafStorage plugin. The grant is persistable, which means
     the folder is the workspace from then on - no reconnect prompt, ever. */
  function safPlugin() {
    return (PH.native && PH.native.isNative()) ? PH.native.plugin('SafStorage') : null;
  }
  function safAvailable() { return !!safPlugin(); }
  async function safCall(method, options) {
    const plugin = safPlugin();
    if (!plugin) throw new Error('This build cannot open a folder on the device.');
    return plugin[method](options || {});
  }

  function blobToBase64(blob) {
    return new Promise(function (resolve, reject) {
      const reader = new FileReader();
      reader.onload = function () {
        const value = String(reader.result || '');
        resolve(value.slice(value.indexOf(',') + 1));
      };
      reader.onerror = reject;
      reader.readAsDataURL(blob);
    });
  }

  function base64ToBlob(base64, type) {
    const binary = atob(String(base64 || ''));
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    return new Blob([bytes], { type: type || 'application/octet-stream' });
  }

  const safFs = {
    readDir: async function (path) {
      const result = await safCall('readDir', { path: norm(path) });
      return (result.entries || []).sort(function (a, b) {
        if (a.kind !== b.kind) return a.kind === 'directory' ? -1 : 1;
        return a.name.localeCompare(b.name);
      });
    },
    readFile: async function (path) {
      const result = await safCall('readFile', { path: norm(path) });
      return result.data;
    },
    writeFile: async function (path, text) {
      await safCall('writeFile', { path: norm(path), data: String(text == null ? '' : text) });
    },
    writeBinary: async function (path, blob) {
      await safCall('writeBinary', { path: norm(path), data: await blobToBase64(blob) });
    },
    remove: async function (path) {
      await safCall('remove', { path: norm(path) });
    },
    stat: async function (path) {
      if (!norm(path)) return 'directory';
      const result = await safCall('stat', { path: norm(path) });
      return result.kind || null;
    },
    mkdir: async function (path) {
      await safCall('mkdir', { path: norm(path) });
    },
    readBlob: async function (path) {
      const result = await safCall('readBlob', { path: norm(path) });
      return base64ToBlob(result.data, result.type);
    },
  };

  /* --------------- a private copy behind the folder (mode "both") ---------- */
  /* One folder is the workspace, but a folder can go away: the phone forgets
     the grant, the browser drops permission, a card is pulled. In "both" every
     write also lands in private app storage, so the workspace survives and the
     two locations can be combined at any time. */
  function mode() {
    const folder = state.kind === 'folder' || state.kind === 'saf';
    if (!folder) return 'private';
    return state.mode === 'both' ? 'both' : 'folder';
  }

  function mirrorOn() {
    return state.mode === 'both' && state.mirrorReady && state.status === 'ready'
      && (state.kind === 'folder' || state.kind === 'saf');
  }

  async function mirrorRoot() {
    if (!(navigator.storage && navigator.storage.getDirectory)) return null;
    if (!opfsRoot) opfsRoot = await navigator.storage.getDirectory();
    return opfsRoot;
  }

  async function openMirror() {
    try { state.mirrorReady = !!(await mirrorRoot()); }
    catch (e) { state.mirrorReady = false; }
    return state.mirrorReady;
  }

  async function ensureMirrorDirs() {
    const root = await mirrorRoot();
    if (!root) throw new Error('Private app storage is unavailable.');
    for (const dir of ROOT_DIRS.concat(ASSET_DIRS)) await dirAt(root, dir, true);
    for (const dir of ASSET_DIRS) {
      try {
        const handle = await fileAt(root, dir + '/.nomedia', true);
        const writable = await handle.createWritable();
        await writable.write('');
        await writable.close();
      } catch (e) { /* the copy is still usable */ }
    }
  }

  async function mirrorWrite(path, text) {
    const root = await mirrorRoot();
    const handle = await fileAt(root, path, true);
    const writable = await handle.createWritable();
    await writable.write(text);
    await writable.close();
  }

  async function mirrorWriteBinary(path, blob) {
    const root = await mirrorRoot();
    const handle = await fileAt(root, path, true);
    const writable = await handle.createWritable();
    await writable.write(blob);
    await writable.close();
  }

  async function mirrorReadFile(path) {
    const root = await mirrorRoot();
    const handle = await fileAt(root, path, false);
    return (await handle.getFile()).text();
  }

  async function mirrorReadBlob(path) {
    const root = await mirrorRoot();
    const handle = await fileAt(root, path, false);
    return handle.getFile();
  }

  async function mirrorReadDir(path) {
    const root = await mirrorRoot();
    const dir = await dirAt(root, path, false);
    const out = [];
    for await (const entry of dir.values()) out.push({ name: entry.name, kind: entry.kind });
    return out;
  }

  async function mirrorStat(path) {
    const root = await mirrorRoot();
    const list = parts(path);
    const name = list.pop();
    if (!name) return 'directory';
    let dir;
    try { dir = await dirAt(root, list.join('/'), false); } catch (e) { return null; }
    return (await kindAt(dir, name)) || null;
  }

  async function mirrorRemove(path) {
    const root = await mirrorRoot();
    const list = parts(path);
    const name = list.pop();
    if (!name) return;
    let dir;
    try { dir = await dirAt(root, list.join('/'), false); } catch (e) { return; }
    const kind = await kindAt(dir, name);
    if (!kind) return;
    await removeEntryGently(dir, name, kind);
  }

  async function mirrorMkdir(path) {
    const root = await mirrorRoot();
    await dirAt(root, path, true);
  }

  /* A copy that fails must never break the write that already succeeded. */
  async function mirrorDo(work) {
    if (!mirrorOn()) return;
    try { await work(); }
    catch (error) { console.warn('Private copy skipped: ' + ((error && error.message) || error)); }
  }

  function backend() {
    if (state.kind === 'local') return local;
    if (state.kind === 'saf') return safFs;
    return fsa;
  }

  async function ensureDirs() {
    if (mirrorOn()) { try { await ensureMirrorDirs(); } catch (e) { /* best effort copy */ } }
    if (state.kind === 'local') return;
    if (state.kind === 'saf') {
      for (const dir of ROOT_DIRS) await safFs.mkdir(dir);
      for (const dir of ASSET_DIRS) {
        await safFs.mkdir(dir);
        try { await safFs.writeFile(dir + '/.nomedia', ''); } catch (e) { /* the folder is still usable */ }
      }
      return;
    }
    const root = await rootHandle();
    for (const dir of ROOT_DIRS) await root.getDirectoryHandle(dir, { create: true });
    /* Existing vaults may still hold the legacy folder; keep its guard. */
    if (ASSET_DIRS.indexOf(LEGACY_VAULT_ASSETS) === -1 && await stat(LEGACY_VAULT_ASSETS)) ASSET_DIRS.push(LEGACY_VAULT_ASSETS);
    for (const dir of ASSET_DIRS) {
      await dirAt(root, dir, true);
      try {
        const handle = await fileAt(root, dir + '/.nomedia', true);
        const writable = await handle.createWritable();
        await writable.write('');
        await writable.close();
      } catch (e) { /* the folder is still usable */ }
    }
  }

  /* ---------------------------------- public -------------------------------- */
  async function init() {
    /* On Android the folder the user picked is the workspace, always. The
       system keeps the grant, so boot never needs a picker or a reconnect. */
    if (safAvailable() && (await storedMode()) !== 'private') {
      try {
        const stored = await safCall('state');
        if (stored && stored.connected) {
          state.kind = 'saf';
          state.name = stored.name || 'Device folder';
          state.mode = (await storedMode()) === 'both' ? 'both' : 'folder';
          if (state.mode === 'both') await openMirror();
          await ensureDirs();
          state.status = 'ready';
          protectStorage();
          emit();
          return publicState();
        }
      } catch (e) { /* fall back to private storage below */ }
    }
    let kind = await kvGet('storageKind');
    if (!kind) {
      try { kind = localStorage.getItem(KIND_KEY) || null; } catch (e) { kind = null; }
    }
    if (kind === 'folder') {
      const handle = await kvGet('rootHandle');
      if (!handle) {
        /* The folder choice survived but its handle did not (site data
           cleared). Private storage takes over instead of a picker. */
        await connectPrivate();
        protectStorage();
        return publicState();
      }
      if (handle) {
        state.kind = 'folder';
        state.handle = handle;
        state.name = handle.name;
        state.mode = (await storedMode()) === 'both' ? 'both' : 'folder';
        if (state.mode === 'both') await openMirror();
        try {
          let perm = await handle.queryPermission({ mode: 'readwrite' });
          if (perm !== 'granted' && handle.requestPermission) {
            // Chrome can grant a remembered folder again without a picker.
            try { perm = await handle.requestPermission({ mode: 'readwrite' }); } catch (e) { /* needs a tap */ }
          }
          if (perm === 'granted') {
            state.status = 'ready';
            await ensureDirs();
          } else {
            /* The browser will not re-grant a folder without a tap. Keep the
               handle for Settings, but open private storage now so the user
               never lands on a “reconnect” wall just to use the app. */
            pendingHandle = handle;
            await connectPrivate(true);
          }
        } catch (e) {
          pendingHandle = handle;
          await connectPrivate(true);
        }
      }
    } else if (kind === 'opfs') {
      state.kind = 'opfs';
      state.name = 'Private app storage';
      try {
        if (!(navigator.storage && navigator.storage.getDirectory)) throw new Error('no opfs');
        await ensureDirs();
        state.status = 'ready';
      } catch (e) {
        /* A desktop browser without OPFS, or with it blocked, must still open:
           the browser-local store is private to this site and needs no picker. */
        state.kind = 'local';
        state.name = 'Private browser storage';
        if (!localStorage.getItem(VFS_KEY)) writeVFS({});
        state.status = 'ready';
        state.error = '';
        try { localStorage.setItem(KIND_KEY, 'local'); } catch (e2) { /* private mode */ }
      }
    } else if (kind === 'local') {
      state.kind = 'local';
      state.name = 'Private browser storage';
      state.status = 'ready';
    } else {
      // Nothing chosen yet: private storage needs no picker, so the workspace is
      // ready on first run and still ready the next time the app opens.
      await connectPrivate();
      protectStorage();
      return publicState();
    }
    protectStorage();
    emit();
    return publicState();
  }

  async function connectFolder() {
    if (safAvailable()) {
      const picked = await safCall('pick');
      forgetFileIndex();
      state.kind = 'saf';
      state.handle = null;
      state.name = (picked && picked.name) || 'Device folder';
      state.error = '';
      state.fallback = false;
      state.lostFolder = '';
      await ensureDirs();
      state.status = 'ready';
      await kvSet('storageKind', 'saf');
      await kvDel('rootHandle');
      try { localStorage.setItem(KIND_KEY, 'saf'); } catch (e) { /* private mode */ }
      emit();
      return publicState();
    }
    if (!window.showDirectoryPicker) throw new Error('This browser cannot open a folder. Use private app storage instead.');
    const handle = await window.showDirectoryPicker({ id: 'polyhex-root', mode: 'readwrite', startIn: 'documents' });
    /* Paths from the folder that was open before must not resolve here. */
    forgetFileIndex();
    state.kind = 'folder';
    state.handle = handle;
    state.name = handle.name;
    state.error = '';
    state.fallback = false;
    state.lostFolder = '';
    await ensureDirs();
    state.status = 'ready';
    await kvSet('storageKind', 'folder');
    await kvSet('rootHandle', handle);
    try { localStorage.setItem(KIND_KEY, 'folder'); } catch (e) { /* private mode */ }
    emit();
    return publicState();
  }

  /* keepChoice is used when a folder is still remembered but its permission
     lapsed. Those writes belong to a temporary fallback, so the stored choice
     must survive: forgetting it here is what silently moved a user's notes out
     of their own folder for good. */
  async function connectPrivate(keepChoice) {
    forgetFileIndex();
    state.mode = 'private';
    state.mirrorReady = false;
    state.fallback = !!keepChoice;
    state.lostFolder = keepChoice ? (state.name || 'your folder') : '';
    if (navigator.storage && navigator.storage.getDirectory) {
      try {
        opfsRoot = await navigator.storage.getDirectory();
        state.kind = 'opfs';
        state.name = 'Private app storage';
        await ensureDirs();
        state.status = 'ready';
        if (!keepChoice) {
          await kvSet('storageKind', 'opfs');
          try { localStorage.setItem(KIND_KEY, 'opfs'); } catch (e) { /* private mode */ }
        }
        emit();
        return publicState();
      } catch (e) { /* fall through to local */ }
    }
    state.kind = 'local';
    state.name = 'Private browser storage';
    if (!localStorage.getItem(VFS_KEY)) writeVFS({});
    state.status = 'ready';
    if (!keepChoice) {
      await kvSet('storageKind', 'local');
      try { localStorage.setItem(KIND_KEY, 'local'); } catch (e) { /* private mode */ }
    }
    emit();
    return publicState();
  }

  async function reconnect() {
    if (state.kind === 'saf') {
      const stored = await safCall('state');
      if (stored && stored.connected) {
        await ensureDirs();
        state.status = 'ready';
        emit();
        return publicState();
      }
      return connectFolder();
    }
    const handle = pendingHandle || state.handle;
    if (!handle) {
      /* The remembered handle is gone (site data cleared) but the folder is not
         a dead end: ask for it again, or open private storage when this browser
         has no folder picker at all. */
      if (window.showDirectoryPicker) return connectFolder();
      return connectPrivate();
    }
    const perm = await handle.requestPermission({ mode: 'readwrite' });
    if (perm !== 'granted') {
      state.status = 'permission';
      emit();
      throw new Error('Folder access was not granted.');
    }
    forgetFileIndex();
    state.kind = 'folder';
    state.handle = handle;
    state.name = handle.name;
    pendingHandle = null;
    state.fallback = false;
    state.lostFolder = '';
    await ensureDirs();
    state.status = 'ready';
    state.error = '';
    await kvSet('storageKind', 'folder');
    await kvSet('rootHandle', handle);
    try { localStorage.setItem(KIND_KEY, 'folder'); } catch (e) { /* private mode */ }
    emit();
    return publicState();
  }

  async function disconnect() {
    if (state.kind === 'saf' && safPlugin()) {
      try { await safCall('forget'); } catch (e) { /* the grant may already be gone */ }
    }
    state.kind = null; state.name = ''; state.status = 'none';
    state.handle = null; pendingHandle = null; opfsRoot = null;
    await kvDel('storageKind');
    await kvDel('rootHandle');
    try { localStorage.removeItem(KIND_KEY); } catch (e) { /* private mode */ }
    state.mode = 'private';
    state.mirrorReady = false;
    emit();
  }

  /* ------------------------- private or a real folder ----------------------- */
  async function storedMode() {
    let saved = await kvGet('storageMode');
    if (!saved) { try { saved = localStorage.getItem(MODE_KEY) || ''; } catch (e) { saved = ''; } }
    return saved === 'both' || saved === 'folder' || saved === 'private' ? saved : '';
  }

  async function saveMode(next) {
    state.mode = next;
    if (next !== 'both') state.mirrorReady = false;
    await kvSet('storageMode', next);
    try { localStorage.setItem(MODE_KEY, next); } catch (e) { /* private mode */ }
  }

  /* The one switch Settings offers: private app storage, a folder the user
     picks, or both with a private copy behind the folder. */
  async function setMode(next) {
    if (next === 'private') {
      if (state.kind === 'saf' && safPlugin()) {
        try { await safCall('forget'); } catch (e) { /* the grant may already be gone */ }
      }
      await connectPrivate();
      await saveMode('private');
      emit();
      return publicState();
    }
    if (state.kind !== 'folder' && state.kind !== 'saf') await connectFolder();
    if (next === 'both') {
      if (!(await openMirror())) {
        await saveMode('folder');
        emit();
        throw new Error('This browser has no private app storage to keep a copy in.');
      }
      await saveMode('both');
      try { await ensureMirrorDirs(); } catch (e) { /* the folder copy still works */ }
    } else {
      await saveMode('folder');
    }
    emit();
    return publicState();
  }

  function supported() {
    return {
      folder: typeof window.showDirectoryPicker === 'function' || safAvailable(),
      opfs: !!(navigator.storage && navigator.storage.getDirectory),
      persist: !!(navigator.storage && navigator.storage.persist),
    };
  }

  /* Browsers may evict site data when the device runs low on space. Asking for
     persistent storage marks this origin as worth keeping, so a phone that
     opens PolyHex tomorrow still finds the workspace instead of a setup card. */
  async function persistence() {
    const out = { supported: !!(navigator.storage && navigator.storage.persist), persisted: false, usage: 0, quota: 0 };
    if (!out.supported) return out;
    try { out.persisted = await navigator.storage.persisted(); } catch (e) { /* measuring only */ }
    try {
      const estimate = await navigator.storage.estimate();
      out.usage = estimate.usage || 0;
      out.quota = estimate.quota || 0;
    } catch (e) { /* measuring only */ }
    return out;
  }

  /* Recover without a picker: private storage first, then the browser store. */
  async function retry() {
    if (state.status === 'ready') return publicState();
    try {
      await connectPrivate();
    } catch (e) { /* report below */ }
    return publicState();
  }

  async function requestPersistence() {
    if (!(navigator.storage && navigator.storage.persist)) return false;
    try {
      if (await navigator.storage.persisted()) return true;
      return await navigator.storage.persist();
    } catch (e) { return false; }
  }

  /* Chrome grants this silently for installed / regularly used sites. It is a
     best-effort call, so a refusal just leaves the Settings button visible. */
  function protectStorage() {
    if (!(navigator.storage && navigator.storage.persist)) return;
    navigator.storage.persisted().then(function (already) {
      if (!already) return navigator.storage.persist();
      return already;
    }).catch(function () { /* the Settings section reports it */ });
  }

  async function readDir(path) {
    const entries = await backend().readDir(path || '');
    if (!mirrorOn()) return entries;
    /* In "both" the private copy can hold files the folder does not: list the
       union so nothing ever looks deleted. The folder's own copy wins a clash. */
    let extra = [];
    try { extra = await mirrorReadDir(path); } catch (e) { return entries; }
    const seen = new Set(entries.map(function (entry) { return entry.name; }));
    extra.forEach(function (entry) {
      if (seen.has(entry.name)) return;
      seen.add(entry.name);
      entries.push(entry);
    });
    entries.sort(function (a, b) {
      if (a.kind !== b.kind) return a.kind === 'directory' ? -1 : 1;
      return a.name.localeCompare(b.name);
    });
    return entries;
  }
  async function readFile(path) {
    try { return await backend().readFile(path); }
    catch (error) {
      if (mirrorOn()) {
        try { return await mirrorReadFile(path); } catch (e) { /* report the first error */ }
      }
      throw error;
    }
  }
  async function writeFile(path, text) {
    forgetFileIndex();
    const out = await backend().writeFile(path, text);
    await mirrorDo(function () { return mirrorWrite(path, text); });
    return out;
  }
  async function writeBinary(path, blob) {
    forgetFileIndex();
    const out = await backend().writeBinary(path, blob);
    await mirrorDo(function () { return mirrorWriteBinary(path, blob); });
    return out;
  }
  async function remove(path) {
    forgetFileIndex();
    await mirrorDo(function () { return mirrorRemove(path); });
    return backend().remove(path);
  }
  async function exists(path) {
    try { await readFile(path); return true; } catch (e) { return false; }
  }

  async function stat(path) {
    const kind = await backend().stat(path);
    if (kind || !mirrorOn()) return kind;
    try { return await mirrorStat(path); } catch (e) { return kind; }
  }
  async function mkdir(path) {
    forgetFileIndex();
    await mirrorDo(function () { return mirrorMkdir(path); });
    return backend().mkdir(path);
  }
  async function readBlob(path) { return backend().readBlob(path); }

  /* Extensions we round-trip as text. Everything else is copied as bytes so
     images, PDFs and other media survive a move unchanged. */
  const TEXT_EXT = /\.(md|markdown|txt|json|csv|tsv|html?|css|js|mjs|cjs|svg|xml|ya?ml|nomedia|webmanifest)$/i;

  function extOf(name) {
    const match = String(name).match(/\.[^.]+$/);
    return match ? match[0] : '';
  }

  async function copyFile(from, to) {
    const ext = extOf(nameOf(from));
    if (!ext || TEXT_EXT.test(ext)) await writeFile(to, await readFile(from));
    else await writeBinary(to, await readBlob(from));
  }

  /* Never overwrite a file that is already there: "Note.md" becomes
     "Note 2.md", the same way a desktop file manager behaves. */
  async function uniquePath(path) {
    if (!(await stat(path))) return path;
    const parent = parentOf(path);
    const name = nameOf(path);
    const ext = extOf(name);
    const base = ext && name !== ext ? name.slice(0, -ext.length) : name;
    const suffix = ext && name !== ext ? ext : '';
    for (let i = 2; i < 500; i++) {
      const candidate = (parent ? parent + '/' : '') + base + ' ' + i + suffix;
      if (!(await stat(candidate))) return candidate;
    }
    throw new Error('Too many files are already called “' + name + '”.');
  }

  /* Move a file or a whole folder into another folder. `toDir` is the
     destination *folder*, so dropping onto a folder moves into it; pass the
     vault root (or '') to move something back to the top.
     A folder can never be moved into itself or one of its own descendants —
     that would detach the subtree and lose the files on disk. */
  async function movePath(from, toDir) {
    if (state.status !== 'ready') throw new Error('Set up storage first.');
    forgetFileIndex();
    const src = norm(from);
    const dest = norm(toDir);
    if (!src) throw new Error('Nothing to move.');
    const kind = await stat(src);
    if (!kind) throw new Error('That file or folder no longer exists.');
    if (kind === 'directory' && (dest === src || dest.indexOf(src + '/') === 0)) {
      throw new Error('A folder cannot be moved into itself.');
    }
    if (dest && (await stat(dest)) !== 'directory') throw new Error('The destination is not a folder.');
    if (parentOf(src) === dest) return { from: src, to: src, kind: kind, files: 0, unchanged: true };

    const target = await uniquePath(dest ? dest + '/' + nameOf(src) : nameOf(src));

    if (kind === 'file') {
      await copyFile(src, target);
      await backend().remove(src);
      return { from: src, to: target, kind: 'file', files: 1 };
    }

    const dirs = [];
    const files = [];
    async function walk(path, rel) {
      const entries = await readDir(path);
      for (const entry of entries) {
        const child = path + '/' + entry.name;
        const childRel = rel ? rel + '/' + entry.name : entry.name;
        if (entry.kind === 'directory') { dirs.push(childRel); await walk(child, childRel); }
        else files.push({ from: child, rel: childRel });
      }
    }
    await walk(src, '');
    /* Copy first, delete last: an interrupted move leaves the original
       intact rather than half a vault. */
    await mkdir(target);
    for (const rel of dirs) await mkdir(target + '/' + rel);
    for (const file of files) await copyFile(file.from, target + '/' + file.rel);
    await backend().remove(src);
    return { from: src, to: target, kind: 'directory', files: files.length };
  }

  async function listFiles(prefix) {
    const out = [];
    async function walk(path) {
      let entries = [];
      try { entries = await readDir(path); } catch (e) { return; }
      for (const entry of entries) {
        const child = path ? path + '/' + entry.name : entry.name;
        if (entry.kind === 'directory') await walk(child);
        else out.push(child);
      }
    }
    await walk(prefix || '');
    return out;
  }

  /* One location, one listing: used by combine so the two sides can be compared
     without the union readDir applies in "both". */
  async function listFrom(readDirFn, prefix) {
    const out = [];
    async function walk(path) {
      let entries = [];
      try { entries = await readDirFn(path); } catch (e) { return; }
      for (const entry of entries) {
        const child = path ? path + '/' + entry.name : entry.name;
        if (entry.kind === 'directory') await walk(child);
        else out.push(child);
      }
    }
    await walk(prefix || '');
    return out;
  }

  /* Both locations merged into one: a file that exists in only one of them is
     copied to the other. Nothing is overwritten and nothing is deleted, so a
     second run is harmless. */
  /* Guard files (.nomedia, .keep) are scaffolding, not work: each side keeps
     its own. Android's folder provider renames a dotfile when it writes one,
     so copying them between the two used to invent “.nomedia (1).txt”,
     “(2)”, … on every single run and never settle. */
  function guardFile(path) {
    return nameOf(path).charAt(0) === '.';
  }

  async function combine() {
    if (!mirrorOn()) throw new Error('Choose “Both — folder + private copy” first.');
    const primary = await listFrom(function (path) { return backend().readDir(path); });
    const mirrored = await listFrom(mirrorReadDir);
    const inPrimary = new Set(primary);
    const inMirror = new Set(mirrored);
    let copied = 0;
    let skipped = 0;
    for (const path of mirrored) {
      if (inPrimary.has(path) || guardFile(path)) continue;
      const ext = extOf(nameOf(path));
      if (!ext || TEXT_EXT.test(ext)) await writeFile(path, await mirrorReadFile(path));
      else await writeBinary(path, await mirrorReadBlob(path));
      /* A folder that silently stores a different name must not be reported as
         copied: the next run would copy it again, forever. */
      if (!(await backend().stat(path))) { skipped++; continue; }
      copied++;
    }
    for (const path of primary) {
      if (inMirror.has(path) || guardFile(path)) continue;
      const ext = extOf(nameOf(path));
      if (!ext || TEXT_EXT.test(ext)) await mirrorWrite(path, await readFile(path));
      else await mirrorWriteBinary(path, await readBlob(path));
      if (!(await mirrorStat(path))) { skipped++; continue; }
      copied++;
    }
    return { copied: copied, skipped: skipped, folderFiles: primary.length, privateFiles: mirrored.length };
  }

  /* Carry whatever lives only in private app storage into the folder that is
     open now (or the browser-local store). Nothing in the destination is
     overwritten, so running it twice is harmless. */
  async function transferPrivate() {
    if (!(await openMirror())) throw new Error('There is no private app storage on this device yet.');
    await ensureMirrorDirs();
    if (state.kind !== 'folder' && state.kind !== 'saf' && state.kind !== 'local') {
      throw new Error('Open a folder first: private app storage is already where this workspace is saved.');
    }
    if (state.status !== 'ready') throw new Error('Set up storage first.');
    const files = await listFrom(mirrorReadDir);
    let copied = 0;
    let skipped = 0;
    for (const path of files) {
      if (guardFile(path)) continue;
      if (await backend().stat(path)) { skipped += 1; continue; }
      const ext = extOf(nameOf(path));
      try {
        if (!ext || TEXT_EXT.test(ext)) await backend().writeFile(path, await mirrorReadFile(path));
        else await backend().writeBinary(path, await mirrorReadBlob(path));
      } catch (error) { skipped += 1; continue; }
      if (!(await backend().stat(path))) { skipped += 1; continue; }
      copied += 1;
    }
    forgetFileIndex();
    return { copied: copied, skipped: skipped, files: files.length, to: state.name || 'your folder' };
  }

  /* --------------------------- finding files by name ------------------------- */
  /* An update must never be able to make stored work look deleted. A journal, a
     note or a picture that was written under an older folder is still on the
     device, so a path that does not resolve is looked up by file name once per
     session and the real path is used from then on. */
  let fileIndex = null;
  function forgetFileIndex() { fileIndex = null; }

  async function fileIndexMap() {
    if (fileIndex) return fileIndex;
    let files = [];
    try { files = await listFiles(''); } catch (e) { files = []; }
    const map = new Map();
    files.forEach(function (file) {
      const key = nameOf(file).toLowerCase();
      if (!map.has(key)) map.set(key, []);
      map.get(key).push(file);
    });
    fileIndex = map;
    return map;
  }

  /* Same folder first, then the same trailing folders, then any file with that
     name. Returns '' when the name is not on the device at all. */
  async function findFile(path) {
    const wanted = nameOf(path).toLowerCase();
    if (!wanted) return '';
    const map = await fileIndexMap();
    const hits = map.get(wanted) || [];
    if (!hits.length) return '';
    const dir = parentOf(norm(path));
    const sameDir = hits.find(function (candidate) { return parentOf(candidate) === dir; });
    if (sameDir) return sameDir;
    const tail = '/' + norm(path).toLowerCase();
    const sameTail = hits.find(function (candidate) {
      const lower = candidate.toLowerCase();
      return lower.endsWith(tail) || ('/' + lower).endsWith(tail);
    });
    return sameTail || hits[0];
  }

  /* Read a file at its recorded path, or at the place it really lives. */
  async function readFileDeep(path) {
    try { return await readFile(path); }
    catch (error) {
      const found = await findFile(path);
      if (!found) throw error;
      return readFile(found);
    }
  }

  async function fileURLAt(path) {
    if (!path) return '';
    try {
      if (state.kind === 'local') {
        const value = readVFS()[norm(path)];
        if (!value) return '';
        if (value.startsWith('data:')) return value;
        return 'data:text/plain;charset=utf-8,' + encodeURIComponent(value);
      }
      if (state.kind === 'saf') {
        const blob = await safFs.readBlob(path);
        return URL.createObjectURL(blob);
      }
      const root = await rootHandle();
      const handle = await fileAt(root, path, false);
      const file = await handle.getFile();
      return URL.createObjectURL(file);
    } catch (e) { return ''; }
  }

  /* A picture recorded as Journals/assets/page.jpg is not lost because an older
     build kept the folder somewhere else: the same name is looked up and the
     real file is shown instead of a broken image. */
  async function fileURL(path) {
    if (!path) return '';
    const direct = await fileURLAt(path);
    if (direct) return direct;
    let found = '';
    try { found = await findFile(path); } catch (e) { found = ''; }
    if (!found || norm(found) === norm(path)) return '';
    return fileURLAt(found);
  }

  async function stats() {
    if (state.status !== 'ready') return { files: 0, bytes: 0 };
    if (state.kind === 'local') {
      const vfs = readVFS();
      const keys = Object.keys(vfs);
      return { files: keys.length, bytes: keys.reduce(function (sum, k) { return sum + (vfs[k] || '').length; }, 0) };
    }
    if (state.kind === 'saf') {
      try {
        const found = await safCall('stats');
        return { files: found.files || 0, bytes: found.bytes || 0 };
      } catch (e) { return { files: 0, bytes: 0 }; }
    }
    if (navigator.storage && navigator.storage.estimate) {
      try {
        const estimate = await navigator.storage.estimate();
        if (state.kind === 'opfs') return { files: (await listFiles('')).length, bytes: estimate.usage || 0 };
      } catch (e) { /* ignore */ }
    }
    const files = await listFiles('');
    let bytes = 0;
    for (const file of files.slice(0, 400)) {
      try {
        const root = await rootHandle();
        const handle = await fileAt(root, file, false);
        const f = await handle.getFile();
        bytes += f.size;
      } catch (e) { /* ignore */ }
    }
    return { files: files.length, bytes: bytes };
  }

  function blobToDataURL(blob) {
    return new Promise(function (resolve, reject) {
      const reader = new FileReader();
      reader.onload = function () { resolve(String(reader.result)); };
      reader.onerror = reject;
      reader.readAsDataURL(blob);
    });
  }

  function dataURLToBlob(dataUrl) {
    const split = String(dataUrl).split(',');
    const meta = split[0];
    const mime = (meta.match(/data:([^;]+)/) || [])[1] || 'application/octet-stream';
    const binary = atob(split[1] || '');
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    return new Blob([bytes], { type: mime });
  }

  /* ----------------------------------- ZIP ---------------------------------- */
  const CRC_TABLE = (function () {
    const table = new Uint32Array(256);
    for (let n = 0; n < 256; n++) {
      let c = n;
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      table[n] = c >>> 0;
    }
    return table;
  })();

  function crc32(bytes) {
    let crc = 0xffffffff;
    for (let i = 0; i < bytes.length; i++) crc = CRC_TABLE[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8);
    return (crc ^ 0xffffffff) >>> 0;
  }

  function dosDateTime(date) {
    const d = date || new Date();
    const time = ((d.getHours() & 0x1f) << 11) | ((d.getMinutes() & 0x3f) << 5) | (Math.floor(d.getSeconds() / 2) & 0x1f);
    const day = (((d.getFullYear() - 1980) & 0x7f) << 9) | (((d.getMonth() + 1) & 0x0f) << 5) | (d.getDate() & 0x1f);
    return { time: time, date: day };
  }

  function makeZip(entries) {
    const enc = new TextEncoder();
    const chunks = [];
    const central = [];
    let offset = 0;
    const stamp = dosDateTime(new Date());
    entries.forEach(function (entry) {
      const nameBytes = enc.encode(entry.path);
      const data = entry.data instanceof Uint8Array ? entry.data : enc.encode(String(entry.data == null ? '' : entry.data));
      const crc = crc32(data);
      const local = new Uint8Array(30 + nameBytes.length);
      const view = new DataView(local.buffer);
      view.setUint32(0, 0x04034b50, true);
      view.setUint16(4, 20, true);
      view.setUint16(6, 0x0800, true);
      view.setUint16(8, 0, true);
      view.setUint16(10, stamp.time, true);
      view.setUint16(12, stamp.date, true);
      view.setUint32(14, crc, true);
      view.setUint32(18, data.length, true);
      view.setUint32(22, data.length, true);
      view.setUint16(26, nameBytes.length, true);
      view.setUint16(28, 0, true);
      local.set(nameBytes, 30);
      chunks.push(local, data);

      const cd = new Uint8Array(46 + nameBytes.length);
      const cdv = new DataView(cd.buffer);
      cdv.setUint32(0, 0x02014b50, true);
      cdv.setUint16(4, 20, true);
      cdv.setUint16(6, 20, true);
      cdv.setUint16(8, 0x0800, true);
      cdv.setUint16(10, 0, true);
      cdv.setUint16(12, stamp.time, true);
      cdv.setUint16(14, stamp.date, true);
      cdv.setUint32(16, crc, true);
      cdv.setUint32(20, data.length, true);
      cdv.setUint32(24, data.length, true);
      cdv.setUint16(28, nameBytes.length, true);
      cdv.setUint16(30, 0, true);
      cdv.setUint16(32, 0, true);
      cdv.setUint16(34, 0, true);
      cdv.setUint16(36, 0, true);
      cdv.setUint32(38, 0, true);
      cdv.setUint32(42, offset, true);
      cd.set(nameBytes, 46);
      central.push(cd);
      offset += local.length + data.length;
    });
    const centralStart = offset;
    let centralSize = 0;
    central.forEach(function (cd) { chunks.push(cd); centralSize += cd.length; offset += cd.length; });
    const eocd = new Uint8Array(22);
    const ev = new DataView(eocd.buffer);
    ev.setUint32(0, 0x06054b50, true);
    ev.setUint16(8, entries.length, true);
    ev.setUint16(10, entries.length, true);
    ev.setUint32(12, centralSize, true);
    ev.setUint32(16, centralStart, true);
    chunks.push(eocd);
    return new Blob(chunks, { type: 'application/zip' });
  }

  async function unzip(arrayBuffer) {
    const bytes = new Uint8Array(arrayBuffer);
    const view = new DataView(arrayBuffer);
    let eocd = -1;
    for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 66000); i--) {
      if (view.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
    }
    if (eocd < 0) throw new Error('That file is not a valid zip archive.');
    const count = view.getUint16(eocd + 10, true);
    const cdOffset = view.getUint32(eocd + 16, true);
    const dec = new TextDecoder();
    const out = [];
    let pointer = cdOffset;
    for (let i = 0; i < count; i++) {
      if (view.getUint32(pointer, true) !== 0x02014b50) break;
      const method = view.getUint16(pointer + 10, true);
      const compSize = view.getUint32(pointer + 20, true);
      const nameLen = view.getUint16(pointer + 28, true);
      const extraLen = view.getUint16(pointer + 30, true);
      const commentLen = view.getUint16(pointer + 32, true);
      const localOffset = view.getUint32(pointer + 42, true);
      const name = dec.decode(bytes.subarray(pointer + 46, pointer + 46 + nameLen));
      const localNameLen = view.getUint16(localOffset + 26, true);
      const localExtraLen = view.getUint16(localOffset + 28, true);
      const dataStart = localOffset + 30 + localNameLen + localExtraLen;
      const raw = bytes.slice(dataStart, dataStart + compSize);
      let data;
      if (method === 0) data = raw;
      else if (method === 8 && typeof DecompressionStream === 'function') {
        const stream = new Blob([raw]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
        data = new Uint8Array(await new Response(stream).arrayBuffer());
      } else throw new Error('Unsupported compression in zip: ' + method);
      out.push({ path: name, bytes: data });
      pointer += 46 + nameLen + extraLen + commentLen;
    }
    return out;
  }

  /* `options.private` reads the private copy instead of the folder that is open
     now, so a workspace kept only as a folder can still be carried to the app as
     one zip. */
  async function exportZip(accountJSON, options) {
    const fromPrivate = !!(options && options.private);
    if (fromPrivate) {
      if (!(await openMirror())) throw new Error('There is no private copy on this device yet. Choose “Both”, or use private app storage, to create one.');
      await ensureMirrorDirs();
    } else if (state.status !== 'ready') throw new Error('Set up storage first.');
    const files = fromPrivate ? await listFrom(mirrorReadDir) : await listFiles('');
    const enc = new TextEncoder();
    const entries = [];
    for (const path of files) {
      try {
        if (fromPrivate) {
          const blob = await mirrorReadBlob(path);
          entries.push({ path: path, data: new Uint8Array(await blob.arrayBuffer()) });
        } else if (state.kind === 'local') {
          const value = await readFile(path);
          if (String(value).startsWith('data:')) {
            const blob = dataURLToBlob(value);
            entries.push({ path: path, data: new Uint8Array(await blob.arrayBuffer()) });
          } else {
            entries.push({ path: path, data: enc.encode(value) });
          }
        } else if (state.kind === 'saf') {
          const blob = await safFs.readBlob(path);
          entries.push({ path: path, data: new Uint8Array(await blob.arrayBuffer()) });
        } else {
          const root = await rootHandle();
          const handle = await fileAt(root, path, false);
          const file = await handle.getFile();
          entries.push({ path: path, data: new Uint8Array(await file.arrayBuffer()) });
        }
      } catch (e) { /* skip unreadable file */ }
    }
    if (accountJSON) entries.push({ path: '_polyhex/workspace.json', data: enc.encode(JSON.stringify(accountJSON, null, 2)) });
    const blob = makeZip(entries);
    PH.util.downloadBlob(blob, 'polyhex-export-' + PH.util.todayKey() + '.zip');
    return entries.length;
  }

  /* `options.private` writes into private app storage (the copy behind a
     folder), which is how a zip downloaded from the website lands in the app
     without touching the folder the app is reading. */
  async function importZip(file, options) {
    const intoPrivate = !!(options && options.private);
    if (intoPrivate) {
      if (!(await openMirror())) throw new Error('Private app storage is unavailable on this device.');
      await ensureMirrorDirs();
    } else if (state.status !== 'ready') throw new Error('Set up storage first.');
    const entries = await unzip(await file.arrayBuffer());
    let account = null;
    for (const entry of entries) {
      if (entry.path === '_polyhex/workspace.json') {
        try { account = JSON.parse(new TextDecoder().decode(entry.bytes)); } catch (e) { account = null; }
        continue;
      }
      if (entry.path.endsWith('/')) continue;
      const isBinary = /\.(png|jpe?g|gif|webp|pdf|zip)$/i.test(entry.path);
      if (intoPrivate) {
        if (isBinary) await mirrorWriteBinary(entry.path, new Blob([entry.bytes]));
        else await mirrorWrite(entry.path, new TextDecoder().decode(entry.bytes));
      } else if (isBinary) await writeBinary(entry.path, new Blob([entry.bytes]));
      else await writeFile(entry.path, new TextDecoder().decode(entry.bytes));
    }
    return { count: entries.length, account: account };
  }

  PH.storage = {
    ROOT_DIRS: ROOT_DIRS,
    state: publicState,
    onChange: function (fn) { listeners.push(fn); },
    init: init,
    supported: supported,
    persistence: persistence,
    requestPersistence: requestPersistence,
    retry: retry,
    protectStorage: protectStorage,
    safAvailable: safAvailable,
    connectFolder: connectFolder,
    connectPrivate: connectPrivate,
    reconnect: reconnect,
    disconnect: disconnect,
    ensureDirs: ensureDirs,
    readDir: readDir,
    readFile: readFile,
    writeFile: writeFile,
    writeBinary: writeBinary,
    remove: remove,
    exists: exists,
    stat: stat,
    mkdir: mkdir,
    readBlob: readBlob,
    movePath: movePath,
    listFiles: listFiles,
    findFile: findFile,
    readFileDeep: readFileDeep,
    stats: stats,
    fileURL: fileURL,
    dataURLToBlob: dataURLToBlob,
    blobToDataURL: blobToDataURL,
    exportZip: exportZip,
    importZip: importZip,
    mode: mode,
    setMode: setMode,
    combine: combine,
    transferPrivate: transferPrivate,
  };
})();
