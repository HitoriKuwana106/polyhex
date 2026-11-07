/* PolyHex — uploads live in the account store as compressed data URLs and are
   mirrored into the user's folder under Media/ so the file survives the browser.
   Media/.nomedia keeps every one of them out of the device gallery. */
(function () {
  'use strict';
  const PH = (window.PH = window.PH || {});
  const DB_NAME = 'polyhex-media';
  const STORE = 'media';
  const MEDIA_DIR = 'Media';
  const NOMEDIA = MEDIA_DIR + '/.nomedia';
  let dbPromise = null;
  let nomediaChecked = false;
  const cache = new Map();

  function openDB() {
    if (dbPromise) return dbPromise;
    dbPromise = new Promise(function (resolve, reject) {
      const req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = function () {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE, { keyPath: 'id' });
      };
      req.onsuccess = function () { resolve(req.result); };
      req.onerror = function () { reject(req.error); };
    });
    return dbPromise;
  }

  function tx(mode) {
    return openDB().then(function (db) { return db.transaction(STORE, mode).objectStore(STORE); });
  }

  function writeRow(row) {
    return tx('readwrite').then(function (store) {
      return new Promise(function (resolve) {
        const req = store.put(row);
        req.onsuccess = resolve;
        req.onerror = resolve;
      });
    }).catch(function () { /* private mode */ });
  }

  function deleteRow(id) {
    return tx('readwrite').then(function (store) {
      return new Promise(function (resolve) {
        const req = store.delete(id);
        req.onsuccess = resolve;
        req.onerror = resolve;
      });
    }).catch(function () { /* private mode */ });
  }

  function storageReady() {
    return !!(PH.storage && PH.storage.state().ready);
  }

  function safeName(name) {
    return PH.util.safeFileName(String(name || 'image')).replace(/\s+/g, '-').slice(0, 60) || 'image';
  }

  function mediaPath(row) {
    return MEDIA_DIR + '/' + row.id + '-' + safeName(row.name);
  }

  /** Android gallery guard: one .nomedia per folder that holds captures. */
  async function ensureNomedia() {
    if (!storageReady() || nomediaChecked) return;
    try {
      if (!(await PH.storage.exists(NOMEDIA))) await PH.storage.writeFile(NOMEDIA, '');
      nomediaChecked = true;
    } catch (e) { nomediaChecked = false; }
  }

  /** Mirror the compressed image into the user's folder, next to their files. */
  async function persist(row) {
    if (!row || !storageReady()) return row;
    if (!/^data:image\//i.test(String(row.dataUrl || ''))) return row;
    try {
      const path = mediaPath(row);
      await PH.storage.writeBinary(path, PH.storage.dataURLToBlob(row.dataUrl));
      row.path = path;
      await writeRow(row);
      await ensureNomedia();
    } catch (e) { /* the browser copy still works */ }
    return row;
  }

  async function storageDataUrl(path) {
    try {
      const url = await PH.storage.fileURL(path);
      if (!url) return '';
      if (url.indexOf('data:') === 0) return url;
      const response = await fetch(url);
      const blob = await response.blob();
      const dataUrl = await new Promise(function (resolve, reject) {
        const reader = new FileReader();
        reader.onload = function () { resolve(String(reader.result)); };
        reader.onerror = reject;
        reader.readAsDataURL(blob);
      });
      URL.revokeObjectURL(url);
      return dataUrl;
    } catch (e) { return ''; }
  }

  /** Files in Media/ are the durable copy: re-add any the browser lost. */
  async function hydrateFromStorage() {
    if (!storageReady()) return;
    await ensureNomedia();
    let entries = [];
    try { entries = await PH.storage.readDir(MEDIA_DIR); } catch (e) { return; }
    for (const entry of entries) {
      if (entry.kind !== 'file' || /^\./.test(entry.name)) continue;
      if (!/\.(png|jpe?g|gif|webp|svg|avif|bmp)$/i.test(entry.name)) continue;
      const path = MEDIA_DIR + '/' + entry.name;
      const match = entry.name.match(/^(media_[a-z0-9]+)/i);
      const id = match ? match[1] : '';
      if (id && cache.has(id)) {
        const known = cache.get(id);
        if (!known.path) { known.path = path; await writeRow(known); }
        continue;
      }
      const dataUrl = await storageDataUrl(path);
      if (!dataUrl) continue;
      const row = {
        id: id || PH.util.uid('media'),
        name: entry.name.replace(/^media_[a-z0-9]+-/i, ''),
        type: (dataUrl.match(/^data:([^;]+)/) || [])[1] || 'image/png',
        dataUrl: dataUrl,
        bytes: dataUrl.length,
        createdAt: new Date().toISOString(),
        path: path,
      };
      cache.set(row.id, row);
      await writeRow(row);
    }
  }

  function hydrate() {
    return tx('readonly').then(function (store) {
      return new Promise(function (resolve) {
        const req = store.getAll();
        req.onsuccess = function () {
          (req.result || []).forEach(function (row) { cache.set(row.id, row); });
          resolve(cache);
        };
        req.onerror = function () { resolve(cache); };
      });
    }).catch(function () { return cache; }).then(function () {
      return hydrateFromStorage();
    }).then(function () { return cache; });
  }

  function readAsDataURL(file) {
    return new Promise(function (resolve, reject) {
      const reader = new FileReader();
      reader.onload = function () { resolve(String(reader.result)); };
      reader.onerror = reject;
      reader.readAsDataURL(file);
    });
  }

  function shrink(file, maxDim, quality) {
    if (!/^image\//.test(file.type) || /svg/.test(file.type)) return readAsDataURL(file);
    return new Promise(function (resolve) {
      const url = URL.createObjectURL(file);
      const img = new Image();
      img.onload = function () {
        const scale = Math.min(1, (maxDim || 1400) / Math.max(img.naturalWidth, img.naturalHeight));
        const w = Math.max(1, Math.round(img.naturalWidth * scale));
        const h = Math.max(1, Math.round(img.naturalHeight * scale));
        const canvas = document.createElement('canvas');
        canvas.width = w; canvas.height = h;
        const ctx = canvas.getContext('2d');
        ctx.drawImage(img, 0, 0, w, h);
        const type = /png/i.test(file.type) ? 'image/png' : 'image/jpeg';
        let data;
        try { data = canvas.toDataURL(type, quality || 0.84); } catch (e) { data = null; }
        URL.revokeObjectURL(url);
        if (!data) { readAsDataURL(file).then(resolve); return; }
        resolve(data);
      };
      img.onerror = function () { URL.revokeObjectURL(url); readAsDataURL(file).then(resolve); };
      img.src = url;
    });
  }

  async function put(file, opts) {
    const settings = opts || {};
    const dataUrl = settings.raw ? await readAsDataURL(file) : await shrink(file, settings.maxDim, settings.quality);
    const row = {
      id: PH.util.uid('media'),
      name: file.name || 'image',
      type: file.type || 'image/png',
      dataUrl: dataUrl,
      bytes: dataUrl.length,
      createdAt: new Date().toISOString(),
    };
    cache.set(row.id, row);
    await writeRow(row);
    await persist(row);
    return row;
  }

  async function putDataUrl(dataUrl, name) {
    const row = {
      id: PH.util.uid('media'),
      name: name || 'image',
      type: (dataUrl.match(/^data:([^;]+)/) || [])[1] || 'image/png',
      dataUrl: dataUrl,
      bytes: dataUrl.length,
      createdAt: new Date().toISOString(),
    };
    cache.set(row.id, row);
    await writeRow(row);
    await persist(row);
    return row;
  }

  function get(id) {
    if (!id) return null;
    return cache.get(id) || null;
  }

  function src(id) {
    const row = cache.get(id);
    return row ? row.dataUrl : '';
  }

  async function remove(id) {
    if (!id) return;
    const row = cache.get(id);
    cache.delete(id);
    await deleteRow(id);
    if (row && row.path) {
      try { await PH.storage.remove(row.path); } catch (e) { /* already gone */ }
    }
  }

  function all() { return Array.from(cache.values()); }

  function openLibrary() {
    const rows = all().sort(function (a, b) { return String(b.createdAt).localeCompare(String(a.createdAt)); });
    const modal = PH.ui.openModal({
      title: 'Images',
      subtitle: rows.length
        ? rows.length + (rows.length === 1 ? ' image' : ' images') + ' saved in your folder under Media/. Delete the ones you no longer need.'
        : 'Every image you add is stored in your folder under Media/, with a .nomedia guard so the gallery ignores it.',
      size: 'wide',
      body: rows.length
        ? '<div class="media-grid">' + rows.map(function (row) {
            return '<figure class="media-tile" data-media-row="' + row.id + '">' +
              '<img src="' + row.dataUrl + '" alt="' + PH.util.escapeHTML(row.name) + '" loading="lazy">' +
              '<figcaption><span title="' + PH.util.escapeHTML(row.path || row.name) + '">' + PH.util.escapeHTML(row.name) + '</span>' +
                '<button type="button" class="media-delete" data-media-delete="' + row.id + '" aria-label="Delete ' + PH.util.escapeHTML(row.name) + '">' +
                  PH.icon('trash', 'ico-sm') + 'Delete</button>' +
              '</figcaption>' +
            '</figure>';
          }).join('') + '</div>'
        : PH.ui.empty('image', 'No images yet', 'Images added to quotes, wallpapers, covers and journals are collected here.'),
      actions: [{ label: 'Close', kind: 'ghost' }],
      onMount: function (el) {
        el.querySelectorAll('[data-media-delete]').forEach(function (btn) {
          btn.onclick = async function () {
            const id = btn.dataset.mediaDelete;
            const ok = await PH.ui.confirm({
              title: 'Delete this image?',
              message: 'The file is removed from Media/. Anything that used it falls back to a plain placeholder.',
              confirmLabel: 'Delete',
              danger: true,
            });
            if (!ok) return;
            await remove(id);
            const tile = el.querySelector('[data-media-row="' + id + '"]');
            if (tile) tile.remove();
            if (!all().length) {
              modal.close();
              if (PH.refresh) PH.refresh();
              return;
            }
            if (PH.refresh) PH.refresh();
            PH.ui.toast('Image deleted', 'ok');
          };
        });
      },
    });
    return modal;
  }

  function cropPosition(position) {
    const x = Number(position && position.x), y = Number(position && position.y), zoom = Number(position && position.zoom);
    return {
      x: Number.isFinite(x) ? Math.max(0, Math.min(100, Math.round(x))) : 50,
      y: Number.isFinite(y) ? Math.max(0, Math.min(100, Math.round(y))) : 50,
      zoom: Number.isFinite(zoom) ? Math.max(1, Math.min(3, Math.round(zoom * 100) / 100)) : 1,
    };
  }

  function openCropper(options) {
    const opts = options || {};
    let position = cropPosition(opts.position);
    const ratio = Math.max(0.6, Math.min(4, Number(opts.aspectRatio) || 1.5));
    const modal = PH.ui.openModal({
      title: opts.title || 'Adjust image crop',
      subtitle: 'Drag the image inside the rectangle. The frame shows the visible crop.',
      size: 'wide',
      body: '<div class="image-cropper">' +
        '<div class="image-crop-window" data-crop-window style="aspect-ratio:' + ratio + '">' +
          '<img data-crop-image src="' + opts.src + '" alt="" style="object-position:' + position.x + '% ' + position.y + '%;transform:scale(' + position.zoom + ')">' +
          '<div class="image-crop-shade" aria-hidden="true"><i></i><i></i><i></i><i></i></div>' +
          '<div class="image-crop-frame" aria-hidden="true"><i></i><i></i><i></i><i></i></div>' +
        '</div>' +
        '<label class="image-crop-zoom"><span>Zoom</span><output data-crop-zoom-value>' + Math.round(position.zoom * 100) + '%</output>' +
          '<input type="range" data-crop-zoom min="100" max="300" step="1" value="' + Math.round(position.zoom * 100) + '" aria-label="Image crop zoom"></label>' +
        '<div class="image-crop-actions"><button type="button" class="btn sm ghost" data-crop-reset>Reset crop</button></div>' +
      '</div>',
      actions: [
        { label: 'Cancel', kind: 'ghost' },
        { label: 'Apply crop', kind: 'primary', onClick: function () { if (opts.onApply) opts.onApply(position); } },
      ],
      onMount: function (el) {
        const viewport = el.querySelector('[data-crop-window]');
        const image = el.querySelector('[data-crop-image]');
        const zoom = el.querySelector('[data-crop-zoom]');
        const zoomValue = el.querySelector('[data-crop-zoom-value]');
        function renderPosition() {
          image.style.objectPosition = position.x + '% ' + position.y + '%';
          const translateX = (50 - position.x) * (position.zoom - 1);
          const translateY = (50 - position.y) * (position.zoom - 1);
          image.style.transform = 'translate(' + translateX + '%, ' + translateY + '%) scale(' + position.zoom + ')';
          zoom.value = Math.round(position.zoom * 100);
          zoomValue.value = Math.round(position.zoom * 100) + '%';
        }
        zoom.oninput = function () { position.zoom = Number(zoom.value) / 100; renderPosition(); };
        el.querySelector('[data-crop-reset]').onclick = function () { position = { x: 50, y: 50, zoom: 1 }; renderPosition(); };
        let drag = null;
        viewport.addEventListener('pointerdown', function (event) {
          drag = { id: event.pointerId, x: event.clientX, y: event.clientY, position: Object.assign({}, position) };
          viewport.setPointerCapture(event.pointerId);
        });
        viewport.addEventListener('pointermove', function (event) {
          if (!drag || drag.id !== event.pointerId) return;
          const bounds = viewport.getBoundingClientRect();
          position.x = Math.max(0, Math.min(100, drag.position.x - (event.clientX - drag.x) / bounds.width * 100));
          position.y = Math.max(0, Math.min(100, drag.position.y - (event.clientY - drag.y) / bounds.height * 100));
          renderPosition();
        });
        ['pointerup', 'pointercancel', 'lostpointercapture'].forEach(function (name) {
          viewport.addEventListener(name, function () { drag = null; });
        });
      },
    });
    return modal;
  }

  PH.media = {
    hydrate: hydrate, put: put, putDataUrl: putDataUrl, get: get, src: src, remove: remove,
    all: all, openLibrary: openLibrary, openCropper: openCropper,
    ensureNomedia: ensureNomedia, persist: persist, MEDIA_DIR: MEDIA_DIR,
  };
})();
