/* PolyHex — overlays and small UI primitives. */
(function () {
  'use strict';
  const PH = (window.PH = window.PH || {});
  const U = PH.util;

  const layer = function () { return document.getElementById('modal-layer'); };
  const scrim = function () { return document.getElementById('scrim'); };
  const stack = [];
  let toastTimer = null;
  let popoverEl = null;

  function syncScrim() {
    const drawer = document.getElementById('drawer');
    const drawerOpen = !!(drawer && drawer.classList.contains('show'));
    const modalOpen = stack.length > 0;
    /* The scrim belongs to the drawer. Dialogs dim the page with their own
       layer so a dialog opened over the drawer (Settings → banner image) is not
       buried under the drawer or the phone's bottom bar. */
    scrim().classList.toggle('show', drawerOpen);
    document.body.classList.toggle('no-scroll', drawerOpen || modalOpen);
    document.body.classList.toggle('modal-open', modalOpen);
  }

  function escHandler(e) {
    if (e.key !== 'Escape') return;
    if (popoverEl) { closePopover(); return; }
    /* A persistent dialog (the routine analysis) closes only through its own
       close button, never from the keyboard. */
    if (stack.length && !(stack[stack.length - 1].opts && stack[stack.length - 1].opts.persistent)) {
      requestClose(stack[stack.length - 1]);
    }
  }
  document.addEventListener('keydown', escHandler);

  /* A dialog never closes by accident: outside clicks do nothing, and Esc or
     Cancel asks before dropping typed changes. */
  function fieldSnapshot(wrapper) {
    return Array.from(wrapper.querySelectorAll('input, textarea, select')).map(function (field) {
      return { value: field.type === 'file' ? '' : field.value, checked: !!field.checked };
    });
  }

  // A prefilled edit dialog is not "dirty" until the user changes something.
  function isDirty(entry) {
    const fields = entry.wrapper.querySelectorAll('input, textarea, select');
    const initial = entry.initial || [];
    for (let i = 0; i < fields.length; i++) {
      const field = fields[i];
      if (field.type === 'file') { if (field.files && field.files.length) return true; continue; }
      const before = initial[i];
      if (before) {
        if (!!field.checked !== before.checked) return true;
        if (field.value !== before.value) return true;
      } else if (field.value || (field.type !== 'hidden' && field.checked !== field.defaultChecked)) {
        return true;
      }
    }
    return false;
  }

  function requestClose(entry) {
    if (!entry) return;
    /* A dialog of filters or of read-only facts never asks to discard: nothing
       in it is content the user can lose. */
    if (entry.opts && entry.opts.trackChanges === false) { closeModal(entry); return; }
    if (!isDirty(entry)) { closeModal(entry); return; }
    Promise.resolve(confirm({
      title: 'Discard changes?',
      message: 'What you typed in this dialog is not saved.',
      confirmLabel: 'Discard', danger: true,
    })).then(function (ok) { if (ok) closeModal(entry); });
  }

  function trapFocus(event) {
    if (event.key !== 'Tab' || !stack.length) return;
    const modal = stack[stack.length - 1].el;
    const focusable = modal.querySelectorAll('a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])');
    if (!focusable.length) return;
    const first = focusable[0];
    const last = focusable[focusable.length - 1];
    if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
    else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
  }
  document.addEventListener('keydown', trapFocus);

  /**
   * openModal({ title, subtitle, body, size, actions:[{label,kind,icon,onClick,keepOpen}], onMount, persistent })
   * Returns { el, close }.
   */
  function openModal(options) {
    const opts = options || {};
    const id = U.uid('modal');
    const wrapper = document.createElement('div');
    /* The id container (#modal-layer) also carries this class, so the dialog
       wrapper needs its own marker before it may paint a backdrop. */
    wrapper.className = 'modal-layer dialog-layer';
    wrapper.style.zIndex = String(90 + stack.length * 2);
    wrapper.dataset.modalId = id;
    const actionHtml = (opts.actions || []).map(function (action, index) {
      const cls = 'btn ' + (action.kind || 'outline') + (action.small ? ' sm' : '');
      return '<button type="button" class="' + cls + '" data-action="' + index + '">' +
        (action.icon ? PH.icon(action.icon) : '') + '<span>' + U.escapeHTML(action.label) + '</span></button>';
    }).join('');
    const dangerZone = opts.dangerZone ? '<div class="danger-zone">' + opts.dangerZone + '</div>' : '';
    wrapper.innerHTML =
      '<div class="modal ' + (opts.size || '') + '" role="dialog" aria-modal="true" aria-labelledby="' + id + '-title">' +
        '<div class="modal-head">' +
          '<div id="' + id + '-title"><h2>' + opts.title + '</h2>' + (opts.subtitle ? '<p>' + opts.subtitle + '</p>' : '') + '</div>' +
          '<button type="button" class="modal-close" aria-label="Close dialog">' + PH.icon('close') + '</button>' +
        '</div>' +
        '<div class="modal-body">' + (opts.body || '') + '</div>' +
        (opts.actions && opts.actions.length || dangerZone ? '<div class="modal-actions">' + dangerZone + actionHtml + '</div>' : '') +
      '</div>';
    layer().appendChild(wrapper);
    const modalEl = wrapper.querySelector('.modal');
    const entry = { el: modalEl, wrapper: wrapper, id: id, opts: opts };
    stack.push(entry);
    syncScrim();
    PH.hydrateIcons(wrapper);

    wrapper.querySelector('.modal-close').addEventListener('click', function () { requestClose(entry); });
    // Clicking outside a dialog does nothing, by design.
    wrapper.addEventListener('mousedown', function (e) { if (e.target === wrapper) e.preventDefault(); });
    wrapper.querySelectorAll('[data-action]').forEach(function (btn) {
      btn.addEventListener('click', async function () {
        const action = opts.actions[Number(btn.dataset.action)];
        if (!action) return;
        if (action.href) { window.open(action.href, '_blank', 'noopener'); return; }
        if (btn.dataset.busy) return;
        let result;
        try {
          if (action.onClick) result = action.onClick(modalEl, btn);
        } catch (error) {
          console.error(error);
          toast(error.message || 'Something went wrong.', 'err');
          return;
        }
        if (result && typeof result.then === 'function') {
          btn.dataset.busy = '1';
          try { result = await result; } catch (error) {
            console.error(error);
            toast(error.message || 'Something went wrong.', 'err');
            delete btn.dataset.busy;
            return;
          }
          delete btn.dataset.busy;
        }
        if (action.keepOpen !== true && result !== false) {
          if (!action.onClick && /^(cancel close)$/i.test(String(action.label || '').trim())) requestClose(entry);
          else closeModal(entry);
        }
      });
    });
    if (opts.onMount) opts.onMount(modalEl, entry);
    entry.initial = fieldSnapshot(wrapper);
    /* Some browsers fill a date or select field a moment after it is attached.
       The clean snapshot is taken again once, so an untouched dialog stays clean. */
    setTimeout(function () {
      if (stack.indexOf(entry) === -1) return;
      if (!isDirty(entry)) entry.initial = fieldSnapshot(wrapper);
    }, 80);
    const focusTarget = modalEl.querySelector('[autofocus]') || modalEl.querySelector('input:not([type="hidden"]), textarea, select, button.primary, button');
    if (focusTarget) setTimeout(function () { try { focusTarget.focus(); } catch (e) {} }, 40);
    return { el: modalEl, close: function () { closeModal(entry); } };
  }

  function closeModal(entry) {
    const target = entry || stack[stack.length - 1];
    if (!target) {
      // find last element still in the DOM
      const remaining = layer().lastElementChild;
      if (remaining) remaining.remove();
      syncScrim();
      return;
    }
    const at = stack.indexOf(target);
    if (at !== -1) stack.splice(at, 1);
    if (target.wrapper && target.wrapper.parentNode) target.wrapper.remove();
    if (target.opts && target.opts.onClose) target.opts.onClose();
    syncScrim();
  }

  function closeAllModals() {
    stack.slice().forEach(function (entry) { closeModal(entry); });
    layer().innerHTML = '';
    syncScrim();
  }

  function confirm(options) {
    const opts = options || {};
    return new Promise(function (resolve) {
      let settled = false;
      const instance = openModal({
        title: opts.title || 'Are you sure?',
        subtitle: opts.message || '',
        body: opts.detail ? '<p class="modal-note">' + opts.detail + '</p>' : '',
        size: 'small',
        onClose: function () { if (!settled) { settled = true; resolve(false); } },
        actions: [
          { label: opts.cancelLabel || 'Cancel', kind: 'ghost', onClick: function () { settled = true; resolve(false); } },
          {
            label: opts.confirmLabel || 'Confirm',
            kind: opts.danger ? 'danger' : 'primary',
            onClick: function () { settled = true; resolve(true); },
          },
        ],
      });
      instance.el.setAttribute('aria-describedby', '');
    });
  }

  function promptModal(options) {
    const opts = options || {};
    return new Promise(function (resolve) {
      let settled = false;
      const modal = openModal({
        title: opts.title || 'Name it',
        subtitle: opts.subtitle || '',
        onClose: function () { if (!settled) { settled = true; resolve(null); } },
        body: '<div class="field"><label for="prompt-input">' + U.escapeHTML(opts.label || 'Name') + '</label>' +
          '<input class="input" id="prompt-input" maxlength="' + (opts.maxlength || 80) + '" value="' + U.escapeHTML(opts.value || '') + '" placeholder="' + U.escapeHTML(opts.placeholder || '') + '" autofocus /></div>' +
          (opts.hint ? '<p class="hint">' + opts.hint + '</p>' : ''),
        actions: [
          { label: 'Cancel', kind: 'ghost', onClick: function () { settled = true; resolve(null); } },
          {
            label: opts.confirmLabel || 'Save', kind: 'primary',
            onClick: function (el) {
              const input = el.querySelector('#prompt-input');
              const value = input.value.trim();
              if (!value && opts.required !== false) { input.focus(); return false; }
              settled = true;
              resolve(value);
            },
          },
        ],
        onMount: function (el) {
          const input = el.querySelector('#prompt-input');
          input.addEventListener('keydown', function (e) {
            if (e.key === 'Enter') { e.preventDefault(); el.querySelector('[data-action="1"]').click(); }
          });
        },
      });
      modal.el.querySelector('#prompt-input').select();
    });
  }

  function toast(message, kind) {
    const el = document.getElementById('toast');
    el.textContent = message;
    el.className = 'toast show ' + (kind || '');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { el.classList.remove('show'); }, 3200);
  }

  function openDrawer(html) {
    const drawer = document.getElementById('drawer');
    drawer.innerHTML = html;
    drawer.classList.add('show');
    PH.hydrateIcons(drawer);
    syncScrim();
    return drawer;
  }

  function closeDrawer() {
    const drawer = document.getElementById('drawer');
    drawer.classList.remove('show');
    syncScrim();
  }

  document.addEventListener('click', function (e) {
    const scrimEl = scrim();
    if (e.target === scrimEl && document.getElementById('drawer').classList.contains('show')) closeDrawer();
  });

  function popover(options) {
    closePopover();
    const anchor = options.anchor;
    const el = document.createElement('div');
    el.className = 'popover';
    el.innerHTML = options.html;
    document.getElementById('popover-root').appendChild(el);
    PH.hydrateIcons(el);
    const rect = anchor.getBoundingClientRect();
    const width = 292;
    let left = Math.min(window.innerWidth - width - 12, Math.max(12, rect.right - width));
    let top = rect.bottom + 8;
    el.style.left = left + 'px';
    el.style.top = top + 'px';
    if (top + el.offsetHeight > window.innerHeight - 12) {
      el.style.top = Math.max(12, rect.top - el.offsetHeight - 8) + 'px';
    }
    popoverEl = el;
    if (options.onMount) options.onMount(el);
    setTimeout(function () {
      document.addEventListener('mousedown', outsidePopover);
    }, 0);
    return el;
  }

  function outsidePopover(e) {
    if (!popoverEl) return;
    if (popoverEl.contains(e.target)) return;
    if (e.target.closest && e.target.closest('.popover')) return;
    closePopover();
  }

  function closePopover() {
    if (popoverEl) { popoverEl.remove(); popoverEl = null; }
    document.removeEventListener('mousedown', outsidePopover);
  }

  function contextMenu(items, x, y) {
    closePopover();
    const el = document.createElement('div');
    el.className = 'ctx-menu';
    el.innerHTML = items.map(function (item, index) {
      return '<button type="button" data-ci="' + index + '" class="' + (item.danger ? 'danger' : '') + '">' + (item.icon ? PH.icon(item.icon) : '') + '<span>' + U.escapeHTML(item.label) + '</span></button>';
    }).join('');
    document.getElementById('popover-root').appendChild(el);
    el.style.left = Math.min(window.innerWidth - 190, Math.max(8, x)) + 'px';
    el.style.top = Math.min(window.innerHeight - el.offsetHeight - 8, Math.max(8, y)) + 'px';
    el.querySelectorAll('[data-ci]').forEach(function (btn) {
      btn.onclick = function () {
        const item = items[Number(btn.dataset.ci)];
        closePopover();
        if (item.onClick) item.onClick();
      };
    });
    popoverEl = el;
    setTimeout(function () { document.addEventListener('mousedown', outsidePopover); }, 0);
  }

  function pickFiles(accept, multiple) {
    return new Promise(function (resolve) {
      const input = document.createElement('input');
      input.type = 'file';
      if (accept) input.accept = accept;
      if (multiple) input.multiple = true;
      input.addEventListener('change', function () {
        resolve(Array.from(input.files || []));
      });
      input.click();
    });
  }

  function openExternal(url) {
    if (!url) return;
    window.open(url, '_blank', 'noopener,noreferrer');
  }

  function requireStorage(callback) {
    return function (event) {
      if (PH.storage.state().ready) return callback(event);
      PH.storage.retry().then(function (st) {
        if (st.ready) { callback(event); return; }
        toast('This browser is not letting PolyHex save. Allow site data and try again.', 'err');
      });
      return false;
    };
  }

  /* The folder notice is a reminder, not a roadblock: it is shown once and the
     user can put it away, so every page does not ask again for the same thing.
     It stays hidden for the rest of the session, or until the folder is back. */
  const NOTE_HIDDEN_KEY = 'polyhex.storageNoteHidden';
  function hiddenNoteKey() {
    return NOTE_HIDDEN_KEY + ':' + String(PH.storage.state().lostFolder || '').toLowerCase();
  }
  function storageNoteHidden() {
    try { return localStorage.getItem(hiddenNoteKey()) === '1'; } catch (e) { return false; }
  }
  function hideStorageNote() {
    try { localStorage.setItem(hiddenNoteKey(), '1'); } catch (e) { /* private mode */ }
    document.querySelectorAll('.storage-note [data-act="hide-storage-note"]').forEach(function (btn) {
      const note = btn.closest('.storage-note');
      if (note) note.remove();
    });
  }

  /* Storage opens itself on boot, so this is recovery only: a browser that
     blocks both private storage and the fallback store. No picker required. */
  function storageBanner() {
    const st = PH.storage.state();
    /* The folder is still remembered but the browser would not hand it back this
       session. Say so once: notes written now go to private storage and never
       reach the user's own folder until it is reconnected. */
    if (st.ready && st.fallback && !storageNoteHidden()) {
      return '<div class="storage-note">' + PH.icon('folder') +
        '<span><strong>Notes are not going to “' + U.escapeHTML(st.lostFolder || 'your folder') + '”.</strong> ' +
        'The browser has not allowed that folder since this app opened, so saves are going to private app storage instead.</span>' +
        '<button class="btn sm primary" data-act="reconnect-folder">Reconnect folder</button>' +
        '<button class="btn sm ghost" data-act="hide-storage-note">Hide</button></div>';
    }
    if (st.ready || st.status === 'none') return '';
    return '<div class="storage-note">' + PH.icon('lock') +
      '<span><strong>This browser is blocking private storage.</strong> PolyHex works but cannot save until the browser allows site data.</span>' +
      '<button class="btn sm primary" data-act="setup-storage">Try again</button></div>';
  }

  function empty(icon, title, text, actionHtml) {
    return '<div class="empty">' + PH.icon(icon) + '<strong>' + U.escapeHTML(title) + '</strong>' +
      (text ? '<p>' + text + '</p>' : '') + (actionHtml || '') + '</div>';
  }

  function lock(html) {
    return '<span class="lock-hint">' + PH.icon('lock') + html + '</span>';
  }

  /** Bind anything carrying [data-act="setup-storage"] inside a root. */
  function bindSetup(root) {
    (root || document).querySelectorAll('[data-act="setup-storage"]').forEach(function (btn) {
      btn.onclick = function () {
        PH.storage.retry().then(function (st) {
          if (st.ready) toast('Storage is ready', 'ok');
          else toast('Storage is still blocked. Allow site data for this site.', 'err');
          PH.refresh();
        });
      };
    });
    /* The banner can appear on any page, so the reconnect button is handled
       once here instead of in every page's binder. */
    (root || document).querySelectorAll('[data-act="hide-storage-note"]').forEach(function (btn) {
      btn.onclick = hideStorageNote;
    });
    (root || document).querySelectorAll('[data-act="reconnect-folder"]').forEach(function (btn) {
      btn.onclick = async function () {
        btn.disabled = true;
        try {
          const lost = PH.storage.state().lostFolder;
          await PH.storage.reconnect();
          try {
            localStorage.removeItem(NOTE_HIDDEN_KEY + ':' + String(lost || '').toLowerCase());
            localStorage.removeItem(NOTE_HIDDEN_KEY);
          } catch (e) { /* private mode */ }
          toast('Folder reconnected — new notes save there again', 'ok');
          if (PH.pages.notes && PH.pages.notes.loadTree) PH.pages.notes.loadTree();
          PH.refresh();
        } catch (error) {
          btn.disabled = false;
          toast(error.message || 'The folder could not be reconnected.', 'err');
        }
      };
    });
  }

  PH.ui = {
    openModal, closeModal, closeAllModals, confirm, promptModal, toast,
    openDrawer, closeDrawer, popover, closePopover, contextMenu,
    pickFiles, openExternal, requireStorage, storageBanner, empty, lock, bindSetup,
  };
})();
