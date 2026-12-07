/* PolyHex — Home: quote banner, daily cards, quick links, shortcuts, challenges. */
(function () {
  'use strict';
  const PH = (window.PH = window.PH || {});
  const U = PH.util;
  PH.pages = PH.pages || {};
  const pages = PH.pages;

  function normalizeQuoteCrop(crop, legacyPosition) {
    const legacy = { center: [50, 50], top: [50, 0], bottom: [50, 100], left: [0, 50], right: [100, 50] }[legacyPosition] || [50, 50];
    const x = Number(crop && crop.x), y = Number(crop && crop.y), zoom = Number(crop && crop.zoom);
    return {
      x: Number.isFinite(x) ? Math.max(0, Math.min(100, x)) : legacy[0],
      y: Number.isFinite(y) ? Math.max(0, Math.min(100, y)) : legacy[1],
      zoom: Number.isFinite(zoom) ? Math.max(1, Math.min(3, zoom)) : 1,
    };
  }

  function quoteCropStyle(crop) {
    const point = normalizeQuoteCrop(crop);
    const translateX = (50 - point.x) * (point.zoom - 1);
    const translateY = (50 - point.y) * (point.zoom - 1);
    return 'object-position:' + point.x + '% ' + point.y + '%;transform:translate(' + translateX + '%,' + translateY + '%) scale(' + point.zoom + ');transform-origin:center';
  }

  function filePreview(file) {
    return new Promise(function (resolve, reject) {
      const reader = new FileReader();
      reader.onload = function () { resolve(String(reader.result)); };
      reader.onerror = reject;
      reader.readAsDataURL(file);
    });
  }

  function guard(fn) {
    return function (event) {
      if (!PH.storage.state().ready) {
        if (PH.settings) PH.settings.openSettings();
        PH.ui.toast('Set up storage first — nothing can be saved until then.', 'err');
        return;
      }
      return fn(event);
    };
  }

  function quoteText(text, emphasis) {
    const safe = U.escapeHTML(text || '');
    const word = String(emphasis || '').trim();
    if (!word) return safe;
    const pattern = new RegExp('(' + U.escapeRegExp(U.escapeHTML(word)) + ')', 'i');
    return safe.replace(pattern, '<em>$1</em>');
  }

  function faviconFor(url) {
    const host = U.hostOf(url);
    return host ? 'https://www.google.com/s2/favicons?sz=64&domain=' + encodeURIComponent(host) : '';
  }

  /* -------------------------------- the banner ------------------------------ */
  /* A solid fill is its own backdrop, so the words have to follow it: near-black
     text on a dark colour left the quote looking like an empty card. */
  function solidNeedsLightText(hex) {
    const value = String(hex || '').trim().replace('#', '');
    const full = value.length === 3 ? value.split('').map(function (c) { return c + c; }).join('') : value;
    if (!/^[0-9a-f]{6}$/i.test(full)) return true;
    const lum = 0.2126 * (parseInt(full.slice(0, 2), 16) / 255) +
      0.7152 * (parseInt(full.slice(2, 4), 16) / 255) +
      0.0722 * (parseInt(full.slice(4, 6), 16) / 255);
    return lum < 0.55;
  }

  function heroHtml() {
    const quotes = PH.state.quotes;
    if (!quotes.items.length) {
      return '<section class="quote-hero quote-empty" aria-label="Quote banner">' +
        '<div class="quote-hex-frame"><div class="quote-hex"><span class="initials">' + PH.icon('quote') + '</span></div></div>' +
        '<div><h3>Add your first quote</h3><p>Ten lines from one voice, one of them emphasised. This banner is yours.</p>' +
        '<button class="btn primary sm mt-3" id="quote-empty-add">' + PH.icon('plus') + 'Add quotes</button></div>' +
        '<div class="quote-empty-hint"></div></section>';
    }
    const items = quotes.items;
    const total = items.length;
    const timings = Object.assign({ interval: 5000, slide: 600 }, (window.PH_CONFIG && window.PH_CONFIG.quote) || {});
    const page = function (item, at, clone) { return quotePageHtml(item, at, total, quotes, clone); };
    /* A clone of the last page sits before the first and a clone of the first
       after the last, so a wrap keeps sliding forward instead of rewinding. */
    const looping = total > 1;
    const chrome = looping
      ? '<div class="quote-nav">' +
          '<div class="quote-dots" role="tablist" aria-label="Quote pages">' + PH.quoteRotate.dotsHtml(total, 0) + '</div>' +
          '<div class="quote-arrows">' +
            '<button type="button" data-quote-move="-1" aria-label="Previous quote">' + PH.icon('chevron-left', 'ico-sm') + '</button>' +
            '<button type="button" data-quote-move="1" aria-label="Next quote">' + PH.icon('chevron-right', 'ico-sm') + '</button>' +
            '<button type="button" data-quote-pause aria-label="Pause quote rotation">' + PH.icon('pause', 'ico-sm') + '</button>' +
          '</div>' +
        '</div>'
      : '';
    return '<section class="quote-hero quote-style-' + (quotes.style || 'classic') + '" id="quote-hero" role="region"' +
        ' aria-roledescription="carousel" aria-label="Quotes and characters" aria-live="off" tabindex="0"' +
        ' data-count="' + total + '" style="--quote-interval:' + timings.interval + 'ms;--quote-slide:' + timings.slide + 'ms">' +
      '<div class="quote-viewport"><div class="quote-track">' +
        (looping ? page(items[total - 1], total - 1, true) : '') +
        items.map(function (item, i) { return page(item, i, false); }).join('') +
        (looping ? page(items[0], 0, true) : '') +
      '</div></div>' +
      '<button class="quote-edit" id="quote-edit" aria-label="Edit quotes and character">' + PH.icon('pencil') + '</button>' +
      chrome +
    '</section>';
  }

  /* Every quote can carry its own image and background. The banner-level pair
     stays as the fallback for quotes that never set one. */
  function quotePageHtml(item, index, total, quotes, clone) {
    const portraitId = item.imageId || quotes.imageId;
    const image = PH.media.src(portraitId);
    const portraitCrop = normalizeQuoteCrop(item.imageCrop || quotes.imageCrop, quotes.imagePosition);
    const background = (item.background && item.background.kind) ? item.background : quotes.background;
    const character = item.character || quotes.character || '';
    const initials = U.escapeHTML(U.initials(character || 'PolyHex'));
    let style = '';
    let backgroundLayer = '';
    let className = 'quote-page quote-style-' + (quotes.style || 'classic');
    if (background && background.kind === 'color') {
      style = ' style="background-color:' + background.value + '"';
      className += solidNeedsLightText(background.value) ? ' has-solid on-dark' : ' has-solid on-light';
    }
    if (background && background.kind === 'image') {
      const crop = normalizeQuoteCrop(background.crop);
      const translateX = (50 - crop.x) * (crop.zoom - 1);
      const translateY = (50 - crop.y) * (crop.zoom - 1);
      backgroundLayer = '<div class="quote-background-image" style="background-image:url(&quot;' + PH.media.src(background.value) + '&quot;);background-position:' + crop.x + '% ' + crop.y + '%;transform:translate(' + translateX + '%,' + translateY + '%) scale(' + crop.zoom + ')"></div>';
      className += ' has-bg';
    }
    /* Long quotes step down a size instead of being cut off. */
    const length = String(item.text || '').length;
    if (length > 200) className += ' q-longer';
    else if (length > 120) className += ' q-long';
    return '<div class="' + className + '" data-page="' + index + '"' +
        (clone
          ? ' data-clone="1" aria-hidden="true" inert'
          : ' role="group" aria-roledescription="slide" aria-label="' + (index + 1) + ' of ' + total + '"') +
        style + '>' +
      backgroundLayer +
      '<div class="quote-figure">' +
        '<div class="quote-hex-frame"><div class="quote-hex">' +
          '<span class="initials" aria-hidden="true">' + initials + '</span>' +
          (image ? '<img src="' + image + '" alt="' + U.escapeHTML(character || 'Character') + '" draggable="false" style="' + quoteCropStyle(portraitCrop) + '">' : '') +
        '</div></div>' +
      '</div>' +
      '<div class="quote-body">' +
        '<blockquote>' + quoteText(item.text, item.emphasis) + '</blockquote>' +
        '<div class="quote-byline">' + U.escapeHTML(item.author || 'Unknown') + '</div>' +
      '</div>' +
    '</div>';
  }

  function openQuoteEditor() {
    const quotes = PH.state.quotes;
    const rows = quotes.items.slice();
    /* Per-quote image, crop and background live beside the DOM so each slot is
       edited on its own instead of sharing one image for every quote. */
    const rowDrafts = {};
    quotes.items.forEach(function (item, index) {
      const bg = item.background && item.background.kind ? item.background : null;
      rowDrafts[index] = {
        item: item,
        imageId: item.imageId || null,
        imageCrop: normalizeQuoteCrop(item.imageCrop, quotes.imagePosition),
        portraitPreview: PH.media.src(item.imageId || ''),
        pendingImage: null,
        background: bg,
        backgroundCrop: normalizeQuoteCrop(bg && bg.crop),
        backgroundPreview: bg && bg.kind === 'image' ? PH.media.src(bg.value) : '',
        pendingBackground: null,
      };
    });
    const rowHtml = function (item, index) {
      if (!rowDrafts[index]) {
        rowDrafts[index] = {
          item: null, imageId: null, imageCrop: normalizeQuoteCrop(null, quotes.imagePosition),
          portraitPreview: '', pendingImage: null, background: null,
          backgroundCrop: normalizeQuoteCrop(null), backgroundPreview: '', pendingBackground: null,
        };
      }
      const itemBackground = item && item.background && item.background.kind ? item.background : null;
      const bgKind = itemBackground ? itemBackground.kind : 'inherit';
      /* Name what is already set. The editor used to show a bare file input, so
         a quote with a picture looked identical to one without. */
      const draft = rowDrafts[index];
      const imageName = draft.pendingImage
        ? draft.pendingImage.name
        : ((PH.media.get(draft.imageId) || {}).name || '');
      const bgName = draft.pendingBackground
        ? draft.pendingBackground.name
        : (itemBackground && itemBackground.kind === 'image' ? ((PH.media.get(itemBackground.value) || {}).name || '') : '');
      return '<div class="quote-edit-row" data-quote-row="' + index + '">' +
        '<div class="quote-row-head"><span class="eyebrow">Quote ' + (index + 1) + '</span>' +
          (item ? '<button type="button" class="link-btn" data-remove-quote="' + index + '">' + PH.icon('trash', 'ico-sm') + 'Remove</button>' : '') + '</div>' +
        '<label class="field"><textarea class="textarea q-text" placeholder="Quote text">' + U.escapeHTML(item ? item.text : '') + '</textarea></label>' +
        '<div class="quote-row-fields">' +
          '<label class="field"><input class="input q-author" placeholder="Author" value="' + U.escapeHTML(item ? item.author : '') + '"></label>' +
          '<label class="field"><input class="input q-emphasis" placeholder="Word to emphasise" value="' + U.escapeHTML(item ? item.emphasis || '' : '') + '"></label>' +
        '</div>' +
        '<details class="quote-row-assets"><summary>Image and background for this quote</summary>' +
          '<div class="quote-asset-grid">' +
            '<div class="field"><label>Quote image</label><input type="file" accept="image/*" class="input q-image" style="padding:7px">' +
              '<p class="hint q-image-name">' + (imageName ? 'Current: ' + U.escapeHTML(imageName) : 'No image set for this quote') + '</p></div>' +
            '<div class="field"><label>Framing</label><button type="button" class="btn sm outline image-crop-action" data-crop-row="' + index + '">' + PH.icon('crop', 'ico-sm') + 'Adjust image area</button></div>' +
          '</div>' +
          '<div class="quote-asset-grid">' +
            '<div class="field"><label>Background</label><div class="select-wrap"><select class="select q-bg-kind">' +
              '<option value="inherit"' + (bgKind === 'inherit' ? ' selected' : '') + '>Same as banner</option>' +
              '<option value="none"' + (bgKind === 'none' ? ' selected' : '') + '>Default surface</option>' +
              '<option value="color"' + (bgKind === 'color' ? ' selected' : '') + '>Solid colour</option>' +
              '<option value="image"' + (bgKind === 'image' ? ' selected' : '') + '>Image</option>' +
            '</select></div></div>' +
            '<div class="field"><label>Colour / image</label><div class="flex"><input type="color" class="q-bg-color" value="' + U.escapeHTML(itemBackground && itemBackground.kind === 'color' ? itemBackground.value : '#141221') + '">' +
              '<input type="file" accept="image/*" class="input q-bg-file" style="padding:7px"></div>' +
              '<p class="hint q-bg-name">' + (bgKind === 'image' ? (bgName ? 'Current background: ' + U.escapeHTML(bgName) : 'Choose a background image') : 'Background comes from the banner unless set here') + '</p></div>' +
          '</div>' +
          '<button type="button" class="btn sm outline" data-crop-row-bg="' + index + '">' + PH.icon('crop', 'ico-sm') + 'Adjust background area</button>' +
        '</details>' +
      '</div>';
    };
    const list = quotes.items.map(rowHtml).join('') + (quotes.items.length < 10 ? rowHtml(null, quotes.items.length) : '');
    PH.ui.openModal({
      title: 'Quotes',
      subtitle: 'Ten lines from one character. Mark one word to carry the accent colour.',
      size: 'wide',
      body:
        '<div class="field"><label for="q-style">Quote card style</label><div class="select-wrap"><select class="select" id="q-style">' +
          '<option value="classic"' + ((quotes.style || 'classic') === 'classic' ? ' selected' : '') + '>Current portrait and quote</option>' +
          '<option value="challenge"' + (quotes.style === 'challenge' ? ' selected' : '') + '>Challenge cover fade</option>' +
          '<option value="image"' + (quotes.style === 'image' ? ' selected' : '') + '>Full image</option>' +
        '</select></div><p class="hint">Each quote has its own image and background — open “Image and background for this quote” in a slot below to set them.</p></div>' +
        '<div class="flex-between" style="margin:16px 0 8px"><span class="eyebrow">Quote slots (' + quotes.items.length + '/10)</span></div>' +
        '<div id="quote-rows">' + list + '</div>',
      actions: [
        { label: 'Cancel', kind: 'ghost' },
        {
          label: 'Save quotes', kind: 'primary',
          onClick: function (el) { return saveQuotes(el); },
        },
      ],
      onMount: function (el) {
        const rowsEl = el.querySelector('#quote-rows');
        rowsEl.addEventListener('click', function (event) {
          const remove = event.target.closest('[data-remove-quote]');
          if (remove) {
            const index = Number(remove.dataset.removeQuote);
            const row = el.querySelector('[data-quote-row="' + index + '"]');
            if (row) row.remove();
            return;
          }
          const crop = event.target.closest('[data-crop-row]');
          if (crop) {
            const draft = rowDrafts[Number(crop.dataset.cropRow)];
            if (!draft) return;
            const preview = draft.portraitPreview || PH.media.src(draft.imageId);
            if (!preview) { PH.ui.toast('Choose an image for this quote first.', 'err'); return; }
            draft.portraitPreview = preview;
            PH.media.openCropper({
              src: preview, title: 'Adjust quote image', position: draft.imageCrop, aspectRatio: 0.9,
              onApply: function (position) { draft.imageCrop = position; },
            });
            return;
          }
          const cropBg = event.target.closest('[data-crop-row-bg]');
          if (cropBg) {
            const row = cropBg.closest('[data-quote-row]');
            const draft = rowDrafts[Number(cropBg.dataset.cropRowBg)];
            if (!row || !draft) return;
            if (row.querySelector('.q-bg-kind').value !== 'image') { PH.ui.toast('Choose Image as the background first.', 'err'); return; }
            if (!draft.backgroundPreview) { PH.ui.toast('Choose a background image first.', 'err'); return; }
            PH.media.openCropper({
              src: draft.backgroundPreview, title: 'Adjust quote background', position: draft.backgroundCrop,
              aspectRatio: window.innerWidth <= 760 ? 1.2 : 3.2,
              onApply: function (position) { draft.backgroundCrop = position; },
            });
          }
        });
        rowsEl.addEventListener('change', function (event) {
          const row = event.target.closest('[data-quote-row]');
          if (!row) return;
          const draft = rowDrafts[Number(row.dataset.quoteRow)];
          if (!draft) return;
          if (event.target.classList.contains('q-image')) {
            const file = event.target.files[0];
            if (!file) return;
            filePreview(file).then(function (preview) { draft.portraitPreview = preview; draft.pendingImage = file; });
            const label = row.querySelector('.q-image-name');
            if (label) label.textContent = 'Selected: ' + file.name;
          } else if (event.target.classList.contains('q-bg-file')) {
            const file = event.target.files[0];
            if (!file) return;
            filePreview(file).then(function (preview) { draft.backgroundPreview = preview; draft.pendingBackground = file; });
            const label = row.querySelector('.q-bg-name');
            if (label) label.textContent = 'Selected background: ' + file.name;
          } else if (event.target.classList.contains('q-bg-color')) {
            draft.background = { kind: 'color', value: event.target.value };
          }
        });
      },
    });

    async function saveQuotes(el) {
      const items = [];
      const rowNodes = Array.from(el.querySelectorAll('[data-quote-row]'));
      for (const row of rowNodes) {
        const text = row.querySelector('.q-text').value.trim();
        if (!text) continue;
        const draft = rowDrafts[Number(row.dataset.quoteRow)] || {};
        let rowImageId = draft.imageId || null;
        if (draft.pendingImage) rowImageId = (await PH.media.put(draft.pendingImage)).id;
        const rowKind = row.querySelector('.q-bg-kind') ? row.querySelector('.q-bg-kind').value : 'inherit';
        const author = row.querySelector('.q-author').value.trim() || 'Unknown';
        let rowBackground = null;
        if (rowKind === 'none') rowBackground = null;
        else if (rowKind === 'color') rowBackground = { kind: 'color', value: row.querySelector('.q-bg-color').value };
        else if (rowKind === 'image') {
          if (draft.pendingBackground) rowBackground = { kind: 'image', value: (await PH.media.put(draft.pendingBackground)).id, crop: draft.backgroundCrop };
          else if (draft.background && draft.background.kind === 'image') rowBackground = Object.assign({}, draft.background, { crop: draft.backgroundCrop });
          else { PH.ui.toast('Choose a background image for that quote, or switch it back to Same as banner.', 'err'); return false; }
        } else if (draft.background) {
          rowBackground = draft.background;
        }
        items.push({
          id: (draft.item && draft.item.id) || U.uid('quote'),
          text: text,
          author: author,
          character: author,
          emphasis: row.querySelector('.q-emphasis').value.trim(),
          imageId: rowImageId,
          imageCrop: draft.imageCrop,
          background: rowBackground,
        });
      }
      /* The banner-wide portrait/background pickers are gone; every slot above
         owns its image and background. Quotes saved before this keep their old
         banner fallback so nothing disappears. */
      PH.state.quotes = { character: (items[0] && items[0].author) || quotes.character || '', imageId: quotes.imageId || null, imageCrop: quotes.imageCrop, background: quotes.background || null, items: items, style: el.querySelector('#q-style').value, imagePosition: quotes.imagePosition || 'center' };
      PH.state.quoteIndex = Math.min(PH.state.quoteIndex || 0, Math.max(0, items.length - 1));
      PH.store.addInteraction(1);
      PH.store.commit();
      PH.ui.toast('Quote banner saved', 'ok');
      PH.refresh();
    }
  }

  /* ------------------------------- quote card ------------------------------- */
  const DAILY_QUOTES = [
    { text: 'We are what we repeatedly do. Excellence, then, is not an act, but a habit.', author: 'Will Durant' },
    { text: 'How we spend our days is, of course, how we spend our lives.', author: 'Annie Dillard' },
    { text: 'The secret of getting ahead is getting started.', author: 'Mark Twain' },
    { text: 'Nothing is so fatiguing as the eternal hanging on of an uncompleted task.', author: 'William James' },
    { text: 'The journey of a thousand miles begins with a single step.', author: 'Lao Tzu' },
    { text: 'It does not matter how slowly you go as long as you do not stop.', author: 'Confucius' },
    { text: 'Motivation is what gets you started. Habit is what keeps you going.', author: 'Jim Ryun' },
    { text: 'Small deeds done are better than great deeds planned.', author: 'Peter Marshall' },
    { text: 'Do not wait to strike till the iron is hot; but make it hot by striking.', author: 'William Butler Yeats' },
    { text: 'Amateurs sit and wait for inspiration, the rest of us just get up and go to work.', author: 'Stephen King' },
    { text: 'You miss 100% of the shots you don’t take.', author: 'Wayne Gretzky' },
    { text: 'Someday is not a day of the week.', author: 'Janet Dailey' },
    { text: 'The best time to plant a tree was twenty years ago. The second best time is now.', author: 'Chinese proverb' },
    { text: 'A year from now you may wish you had started today.', author: 'Karen Lamb' },
  ];

  /* One quote per day, the same on every device. Chosen from the built-in bank so
     it works offline; the ZenQuotes service needs a server-side call and a cache. */
  function loadDailyQuote() {
    const today = U.todayKey();
    const quote = PH.state.dailyQuote || {};
    if (quote.custom || (quote.date === today && quote.text)) return;
    const date = U.parseKey(today);
    const dayNumber = Math.floor(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) / 86400000);
    const pick = DAILY_QUOTES[((dayNumber % DAILY_QUOTES.length) + DAILY_QUOTES.length) % DAILY_QUOTES.length];
    PH.state.dailyQuote = { text: pick.text, author: pick.author, date: today, source: 'PolyHex daily', custom: false };
    PH.store.saveNow();
  }

  function dailyQuoteCard() {
    const quote = PH.state.dailyQuote || {};
    const today = U.todayKey();
    const current = quote.date === today ? quote : null;
    const favorite = (PH.state.quoteFavorites || []).some(function (f) { return f.text === (current && current.text); });
    const reminders = PH.store.remindersOn(today);
    return '<article class="card">' +
      '<div class="card-head"><span class="card-icon">' + PH.icon('quote') + '</span><span class="card-title">Today’s Quote</span>' +
        '<div class="card-actions"><button class="card-arrow" data-edit-daily aria-label="Write your own quote">' + PH.icon('pencil', 'ico-sm') + '</button></div></div>' +
      (current
        ? '<blockquote class="daily-quote">“' + U.escapeHTML(current.text) + '”</blockquote><div class="daily-author">— ' + U.escapeHTML(current.author) + '</div>'
        : '<p class="tiny muted mt-3">No quote for today yet.</p>' +
          '<button class="btn sm outline mt-2" data-edit-daily>Write your own</button>') +
      '<div class="quote-foot">' +
        (current ? '<button class="heart-btn ' + (favorite ? 'on' : '') + '" data-favorite aria-label="Save quote to favourites" aria-pressed="' + favorite + '">' + PH.icon('heart') + '</button>' : '<span></span>') +
        (current && current.source === 'ZenQuotes' ? '<a class="tiny muted" href="https://zenquotes.io" target="_blank" rel="noopener">Quotes by ZenQuotes API</a>' : '<span></span>') +
      '</div>' +
      '<div class="reminders-mini">' +
        '<div class="reminders-mini-head"><span>Reminders today</span><button class="link-btn accent" data-add-reminder>' + PH.icon('plus', 'ico-sm') + 'Add</button></div>' +
        (reminders.length
          ? reminders.map(function (r) {
              return '<div class="reminder-line"><time>' + U.escapeHTML(r.time || '—') + '</time><span class="grow">' + U.escapeHTML(r.title) + '</span>' +
                '<button data-del-reminder="' + r.id + '" aria-label="Delete reminder">' + PH.icon('close', 'ico-sm') + '</button></div>';
            }).join('')
          : '<p class="tiny muted">Nothing scheduled. Add one so the day does not slide.</p>') +
      '</div>' +
    '</article>';
  }

  function openDailyQuoteEditor() {
    const current = PH.state.dailyQuote || {};
    const today = U.todayKey();
    PH.ui.openModal({
      title: 'Today’s quote',
      subtitle: 'One quote for the whole day. It replaces the fetched quote until tomorrow.',
      body:
        '<div class="field"><label for="dq-text">Quote</label><textarea class="textarea" id="dq-text" placeholder="Write something worth re-reading.">' + U.escapeHTML(current.date === today ? current.text : '') + '</textarea></div>' +
        '<div class="field"><label for="dq-author">Author</label><input class="input" id="dq-author" value="' + U.escapeHTML(current.date === today ? current.author : '') + '" placeholder="Who said it"></div>',
      actions: [
        { label: 'Cancel', kind: 'ghost' },
        {
          label: 'Save quote', kind: 'primary',
          onClick: function (el) {
            const text = el.querySelector('#dq-text').value.trim();
            if (!text) { PH.ui.toast('Write the quote first.', 'err'); return false; }
            PH.state.dailyQuote = { text: text, author: el.querySelector('#dq-author').value.trim() || 'You', date: today, source: 'Your own', custom: true };
            PH.store.commit();
            PH.refresh();
            PH.ui.toast('Today’s quote updated', 'ok');
          },
        },
      ],
    });
  }

  function toggleFavorite() {
    const quote = PH.state.dailyQuote;
    if (!quote || !quote.text) return;
    const exists = PH.state.quoteFavorites.some(function (f) { return f.text === quote.text; });
    if (exists) PH.state.quoteFavorites = PH.state.quoteFavorites.filter(function (f) { return f.text !== quote.text; });
    else PH.state.quoteFavorites.push({ text: quote.text, author: quote.author, date: U.todayKey() });
    PH.store.commit();
    PH.refresh();
    PH.ui.toast(exists ? 'Removed from favourites' : 'Saved to favourites', 'ok');
  }

  /* -------------------------------- reminders -------------------------------- */
  function openReminderModal(date, options) {
    const targetDate = date || U.todayKey();
    const opts = options || {};
    /* Opened from the calendar, the reminder dialog offers the same routine
       history button as the day itself. */
    const actions = [{ label: 'Cancel', kind: 'ghost' }];
    if (opts.routineHistory && PH.pages.calendar) {
      actions.push({ label: 'Routine history', kind: 'outline', onClick: function () { PH.pages.calendar.openRoutineHistory(opts.routineHistoryDate); } });
    }
    actions.push({
          label: 'Add reminder', kind: 'primary',
          onClick: function (el) {
            const title = el.querySelector('#rem-title').value.trim();
            if (!title) { PH.ui.toast('Name the reminder first.', 'err'); return false; }
            const notify = el.querySelector('#rem-notify').checked;
            PH.store.addReminder({
              title: title,
              date: el.querySelector('#rem-date').value || targetDate,
              time: el.querySelector('#rem-time').value || '09:00',
              repeat: el.querySelector('#rem-repeat').value,
              notify: notify,
            });
            if (notify && 'Notification' in window && Notification.permission === 'default') {
              Notification.requestPermission().catch(function () {});
            }
            PH.store.addInteraction(1);
            PH.refresh();
            PH.ui.toast('Reminder added', 'ok');
          },
        });
    PH.ui.openModal({
      title: 'Add reminder',
      subtitle: 'Reminders and Calendar events are the same record.',
      body:
        '<div class="field"><label for="rem-title">Title</label><input class="input" id="rem-title" placeholder="Wind down, review the week…" maxlength="90" autofocus></div>' +
        '<div class="form-grid">' +
          '<div class="field"><label for="rem-date">Date</label><input class="input" type="date" id="rem-date" value="' + targetDate + '"></div>' +
          '<div class="field"><label for="rem-time">Time</label><input class="input" type="time" id="rem-time" value="18:00"></div>' +
        '</div>' +
        '<div class="form-grid">' +
          '<div class="field"><label for="rem-repeat">Repeat</label><div class="select-wrap"><select class="select" id="rem-repeat"><option value="none">Once</option><option value="daily">Every day</option><option value="weekly">Every week</option></select></div></div>' +
          '<div class="field"><label for="rem-notify">Notify</label><label class="check" style="margin-top:2px"><input type="checkbox" id="rem-notify" checked><span class="box">' + PH.icon('check') + '</span><span>Send a notification</span></label></div>' +
        '</div>',
      actions: actions,
    });
  }

  /* ------------------------------- weekly etc. ------------------------------- */
  function startOfWeek(dateKey) {
    const d = U.parseKey(dateKey);
    const offset = (d.getDay() + 6) % 7; // Monday start
    return U.addDays(dateKey, -offset);
  }

  function weekData() {
    const start = startOfWeek(U.todayKey());
    const today = U.todayKey();
    const days = [];
    for (let i = 0; i < 7; i++) {
      const key = U.addDays(start, i);
      /* The bar is how much of that day was actually done, not a raw count:
         six days of 2/5 were all maxing out at full height and hiding the gaps. */
      const done = PH.scoring.tasksDoneOn(key);
      const scheduled = PH.scoring.tasksScheduledOn(key);
      days.push({
        key: key,
        label: U.weekdayShort(key).slice(0, 3),
        value: done,
        scheduled: scheduled,
        fraction: scheduled ? Math.min(1, done / scheduled) : 0,
        today: key === today,
        future: U.daysBetween(today, key) > 0,
      });
    }
    return days;
  }

  function topHabit() {
    if (!PH.state.challenges.length && !PH.state.routines.length) return null;
    const start = startOfWeek(U.todayKey());
    const counts = new Map();
    for (let i = 0; i < 7; i++) {
      const key = U.addDays(start, i);
      (PH.state.routines || []).forEach(function (routine) {
        if ((PH.state.routineDone[key] || []).indexOf(routine.id) === -1) return;
        const row = counts.get(routine.name) || { name: routine.name, count: 0 };
        row.count += 1;
        counts.set(routine.name, row);
      });
      PH.state.challenges.forEach(function (challenge) {
        if (challenge.type !== 'habit') return;
        const weekNo = PH.scoring.weekForDate(challenge, key);
        const dow = U.parseKey(key).getDay();
        PH.scoring.planForWeek(challenge, weekNo).forEach(function (habit) {
          if (!(challenge.checks || {})[weekNo + ':' + habit.id + ':' + dow]) return;
          const row = counts.get(habit.name) || { name: habit.name, count: 0 };
          row.count += 1;
          counts.set(habit.name, row);
        });
      });
    }
    const rows = Array.from(counts.values()).sort(function (a, b) { return b.count - a.count; });
    if (!rows.length || !rows[0].count) return null;
    const total = Array.from(counts.values()).reduce(function (sum, r) { return sum + r.count; }, 0);
    return { name: rows[0].name, done: rows[0].count, week: 7, total: total };
  }

  function streakBanner() {
    const notice = PH.state.streak.notice;
    if (!notice || notice.dismissed) return '';
    const expired = notice.deadline && new Date(notice.deadline).getTime() < Date.now();
    return '<div class="storage-note" style="border-color:rgba(232,147,74,.35);background:rgba(232,147,74,.06)">' +
      PH.icon('flame') +
      '<span><strong>' + notice.prior + '-day streak broke on ' + U.fmtDate(notice.brokenOn, 'month-day') + '.</strong> ' +
      (notice.deadline
        ? (expired ? 'The 24-hour window closed. The streak is gone.' : 'Finish three tasks ' + U.countdown(notice.deadline) + '.')
        : 'Complete three random tasks within 24 hours to restore it.') +
      '</span>' +
      (notice.deadline && !expired
        ? '<button class="btn sm outline" data-act="restore-open">View tasks</button>'
        : !notice.deadline ? '<button class="btn sm outline" data-act="restore-start">Restore streak</button>' : '') +
      '<button class="btn sm ghost" data-act="streak-dismiss">Let it go</button>' +
    '</div>';
  }

  function openRestoreModal() {
    const notice = PH.state.streak.notice;
    if (!notice) return;
    const expired = notice.deadline && new Date(notice.deadline).getTime() < Date.now();
    const hobbies = PH.store.allHobbies();
    PH.ui.openModal({
      title: 'Restore your streak',
      subtitle: 'Three random tasks from your hobbies. All three inside 24 hours.' + (notice.deadline ? ' Deadline ' + U.countdown(notice.deadline) + '.' : ''),
      body: (!hobbies.length
        ? '<p class="modal-note">You have no hobbies yet. Add a routine or a challenge habit first, then come back.</p>'
        : notice.deadline && notice.tasks.length
          ? '<div style="display:grid;gap:6px">' + notice.tasks.map(function (task) {
              const done = notice.done.indexOf(task.id) !== -1;
              return '<button class="check" data-restore-task="' + task.id + '" style="width:100%;text-align:left;' + (expired ? 'pointer-events:none;opacity:.5' : '') + '">' +
                '<input type="checkbox" ' + (done ? 'checked' : '') + ' tabindex="-1"><span class="box">' + PH.icon('check') + '</span>' +
                '<span>' + U.escapeHTML(task.label) + '</span></button>';
            }).join('') + '</div><p class="modal-note mt-3">' + (expired ? 'The window has closed.' : notice.done.length + ' of ' + notice.tasks.length + ' done.') + '</p>'
          : '<p class="modal-note">Press start to draw three tasks from your hobbies. The 24-hour window begins then.</p>'),
      actions: [
        { label: 'Close', kind: 'ghost' },
        (!notice.deadline && hobbies.length
          ? { label: 'Start 24-hour window', kind: 'primary', onClick: function () { PH.scoring.startRestore(); PH.refresh(); setTimeout(openRestoreModal, 50); } }
          : {}),
      ],
      onMount: function (el) {
        el.querySelectorAll('[data-restore-task]').forEach(function (btn) {
          btn.onclick = function () {
            const result = PH.scoring.tickRestoreTask(btn.dataset.restoreTask);
            if (result.done) {
              PH.ui.closeAllModals();
              PH.ui.toast('Streak restored. Do not make a habit of this.', 'ok');
            }
            PH.refresh();
            if (!result.done) setTimeout(openRestoreModal, 60);
          };
        });
      },
    });
  }

  /* -------------------------------- shortcuts -------------------------------- */
  function iconMarkup(link) {
    const image = link.iconId ? PH.media.src(link.iconId) : (link.iconUrl || faviconFor(link.url));
    const letter = U.escapeHTML((link.name || link.url || '?').slice(0, 1).toUpperCase());
    if (!image) return letter;
    return '<img src="' + image + '" alt="" loading="lazy" onerror="this.style.display=\'none\';this.parentNode.textContent=\'' + letter + '\'">';
  }

  function quickLinksHtml() {
    const links = (PH.state.quickLinks || []).slice(0, 4);
    let html = links.map(function (link, index) {
      return '<div class="quick-tile" data-quick-open="' + index + '" role="button" tabindex="0" aria-label="Open ' + U.escapeHTML(link.name) + '">' +
        '<span class="qicon">' + iconMarkup(link) + '</span>' +
        '<strong>' + U.escapeHTML(link.name) + '</strong>' +
        '<span class="qurl">' + U.escapeHTML(U.hostOf(link.url) || link.url) + '</span>' +
        '<button class="qedit" data-quick-edit="' + index + '" aria-label="Edit ' + U.escapeHTML(link.name) + '">' + PH.icon('pencil', 'ico-sm') + '</button>' +
        '<span class="external">' + PH.icon('external', 'ico-sm') + '</span>' +
      '</div>';
    }).join('');
    for (let i = links.length; i < 4; i++) {
      html += '<button class="quick-tile add" data-quick-add aria-label="Add quick link"><span class="plus">' + PH.icon('plus') + '</span><strong class="small">Add link</strong></button>';
    }
    return html;
  }

  async function openQuickLinkModal(index) {
    const existing = index != null ? PH.state.quickLinks[index] : null;
    PH.ui.openModal({
      title: existing ? 'Edit quick link' : 'Add quick link',
      subtitle: 'Opens in a new tab. Four tiles, no more.',
      body:
        '<div class="field"><label for="ql-name">Name</label><input class="input" id="ql-name" value="' + U.escapeHTML(existing ? existing.name : '') + '" placeholder="Notion" autofocus></div>' +
        '<div class="field"><label for="ql-url">URL</label><input class="input" id="ql-url" value="' + U.escapeHTML(existing ? existing.url : '') + '" placeholder="notion.so"><span class="hint">https:// is added when missing.</span></div>' +
        '<div class="field"><label for="ql-icon">Icon</label><input type="file" id="ql-icon" accept="image/*" class="input" style="padding:7px"><span class="hint">Optional. Otherwise the site favicon is used.</span></div>',
      dangerZone: existing ? '<button type="button" class="btn danger sm" id="ql-delete">Delete link</button>' : '',
      actions: [
        { label: 'Cancel', kind: 'ghost' },
        {
          label: existing ? 'Save link' : 'Add link', kind: 'primary',
          onClick: async function (el) {
            const name = el.querySelector('#ql-name').value.trim();
            const url = U.normalizeUrl(el.querySelector('#ql-url').value);
            if (!name) { PH.ui.toast('Give the link a name.', 'err'); return false; }
            if (!url) { PH.ui.toast('That URL is not valid.', 'err'); return false; }
            const file = el.querySelector('#ql-icon').files[0];
            let iconId = existing ? existing.iconId : null;
            if (file) iconId = (await PH.media.put(file)).id;
            const record = { id: existing ? existing.id : U.uid('link'), name: name, url: url, iconId: iconId };
            if (existing) PH.state.quickLinks[index] = record;
            else PH.state.quickLinks.push(record);
            PH.store.commit();
            PH.refresh();
            PH.ui.toast('Quick link saved', 'ok');
          },
        },
      ],
      onMount: function (el) {
        const del = el.querySelector('#ql-delete');
        if (del) del.onclick = async function () {
          if (!(await PH.ui.confirm({ title: 'Delete this link?', message: 'The tile returns to an empty slot.', confirmLabel: 'Delete', danger: true }))) return;
          PH.state.quickLinks.splice(index, 1);
          PH.store.commit();
          PH.ui.closeAllModals();
          PH.refresh();
        };
      },
    });
  }

  function shortcutsHtml() {
    const categories = PH.state.shortcutCategories || [];
    if (!categories.length) {
      return PH.ui.empty('grid', 'No shortcut categories yet', 'Group the sites you actually open into rows of icons.', '<button class="btn sm primary mt-2" data-cat-add>Add category</button>');
    }
    return categories.map(function (category, catIndex) {
      return '<section class="shortcut-cat" data-cat="' + category.id + '">' +
        '<div class="shortcut-cat-head">' +
          '<h3>' + U.escapeHTML(category.name) + '</h3><span class="count">' + category.links.length + '</span>' +
          '<div class="actions">' +
            '<button class="link-btn" data-cat-add-link="' + catIndex + '" aria-label="Add website to ' + U.escapeHTML(category.name) + '">' + PH.icon('plus', 'ico-sm') + '</button>' +
            '<button class="link-btn" data-cat-edit="' + catIndex + '" aria-label="Rename or delete category">' + PH.icon('pencil', 'ico-sm') + '</button>' +
          '</div>' +
        '</div>' +
        (category.links.length
          ? '<div class="shortcut-row">' + category.links.map(function (link, linkIndex) {
              /* The tile opens the site; the pencil inside it edits the tile. */
              return '<button class="shortcut" data-shortcut-open="' + catIndex + ':' + linkIndex + '" title="Open ' + U.escapeHTML(link.url || '') + '">' +
                '<span class="sicon">' + iconMarkup(link) + '</span>' +
                '<span class="sname">' + U.escapeHTML(link.name) + '</span>' +
                '<span class="edit-tag" data-shortcut-edit="' + catIndex + ':' + linkIndex + '" role="button" title="Edit or delete ' + U.escapeHTML(link.name) + '" aria-label="Edit ' + U.escapeHTML(link.name) + '">' + PH.icon('pencil', 'ico-sm') + '</span>' +
              '</button>';
            }).join('') + '</div>'
          : '<p class="tiny muted">Empty row. Add the first site.</p>') +
      '</section>';
    }).join('');
  }

  async function openShortcutModal(catIndex, linkIndex) {
    const categories = PH.state.shortcutCategories;
    const category = categories[catIndex];
    const existing = linkIndex != null ? category.links[linkIndex] : null;
    PH.ui.openModal({
      title: existing ? 'Edit shortcut' : 'Add shortcut',
      subtitle: 'A website button with an icon, a URL and a category.',
      body:
        '<div class="field"><label for="sc-name">Name</label><input class="input" id="sc-name" value="' + U.escapeHTML(existing ? existing.name : '') + '" placeholder="Notion" autofocus></div>' +
        '<div class="field"><label for="sc-url">URL</label><input class="input" id="sc-url" value="' + U.escapeHTML(existing ? existing.url : '') + '" placeholder="notion.so"></div>' +
        '<div class="form-grid">' +
          '<div class="field"><label for="sc-cat">Category</label><div class="select-wrap"><select class="select" id="sc-cat">' +
            categories.map(function (c, i) { return '<option value="' + i + '"' + (i === catIndex ? ' selected' : '') + '>' + U.escapeHTML(c.name) + '</option>'; }).join('') +
          '</select></div></div>' +
          '<div class="field"><label for="sc-icon">Icon</label><input type="file" id="sc-icon" accept="image/*" class="input" style="padding:7px"></div>' +
        '</div>',
      dangerZone: existing ? '<button type="button" class="btn danger sm" id="sc-delete">Delete</button>' : '',
      actions: [
        { label: 'Cancel', kind: 'ghost' },
        {
          label: existing ? 'Save shortcut' : 'Add shortcut', kind: 'primary',
          onClick: async function (el) {
            const name = el.querySelector('#sc-name').value.trim();
            const url = U.normalizeUrl(el.querySelector('#sc-url').value);
            if (!name) { PH.ui.toast('Name the shortcut.', 'err'); return false; }
            if (!url) { PH.ui.toast('That URL is not valid.', 'err'); return false; }
            const targetCat = Number(el.querySelector('#sc-cat').value);
            const file = el.querySelector('#sc-icon').files[0];
            let iconId = existing ? existing.iconId : null;
            if (file) iconId = (await PH.media.put(file)).id;
            const record = { id: existing ? existing.id : U.uid('sc'), name: name, url: url, iconId: iconId };
            if (existing) {
              if (targetCat !== catIndex) {
                category.links.splice(linkIndex, 1);
                categories[targetCat].links.push(record);
              } else category.links[linkIndex] = record;
            } else categories[targetCat].links.push(record);
            PH.store.commit();
            PH.refresh();
            PH.ui.toast('Shortcut saved', 'ok');
          },
        },
      ],
      onMount: function (el) {
        const del = el.querySelector('#sc-delete');
        if (del) del.onclick = async function () {
          if (!(await PH.ui.confirm({ title: 'Delete shortcut?', message: 'It is removed from this category.', confirmLabel: 'Delete', danger: true }))) return;
          category.links.splice(linkIndex, 1);
          PH.store.commit();
          PH.ui.closeAllModals();
          PH.refresh();
        };
      },
    });
  }

  function openCategoryModal(catIndex) {
    const categories = PH.state.shortcutCategories;
    const existing = catIndex != null ? categories[catIndex] : null;
    PH.ui.openModal({
      title: existing ? 'Shortcut category' : 'New category',
      body: '<div class="field"><label for="cat-name">Name</label><input class="input" id="cat-name" value="' + U.escapeHTML(existing ? existing.name : '') + '" placeholder="Learning" autofocus></div>' +
        '<p class="modal-note">Poly Notes categories are a separate list and do not mix with these.</p>',
      dangerZone: existing ? '<button type="button" class="btn danger sm" id="cat-delete">Delete category</button>' : '',
      actions: [
        { label: 'Cancel', kind: 'ghost' },
        {
          label: existing ? 'Save' : 'Create category', kind: 'primary',
          onClick: function (el) {
            const name = el.querySelector('#cat-name').value.trim();
            if (!name) { PH.ui.toast('Name the category.', 'err'); return false; }
            if (existing) existing.name = name;
            else PH.state.shortcutCategories.push({ id: U.uid('cat'), name: name, links: [] });
            PH.store.commit();
            PH.refresh();
          },
        },
      ],
      onMount: function (el) {
        const del = el.querySelector('#cat-delete');
        if (del) del.onclick = async function () {
          if (!(await PH.ui.confirm({ title: 'Delete category and its shortcuts?', message: 'Every website in it is removed.', confirmLabel: 'Delete', danger: true }))) return;
          categories.splice(catIndex, 1);
          PH.store.commit();
          PH.ui.closeAllModals();
          PH.refresh();
        };
      },
    });
  }

  /* ---------------------------------- render -------------------------------- */
  function render(el) {
    pages.home.isRendered = true;
    const streak = PH.scoring.currentStreak();
    const milestone = PH.scoring.milestonesFor(streak);
    const focus = PH.scoring.focusDelta();
    const focusLabel = PH.scoring.focusLabel(focus.value);
    const week = weekData();
    const weekTotal = week.reduce(function (sum, d) { return sum + d.value; }, 0);
    const habit = topHabit();
    const today = U.todayKey();
    const journal = PH.store.journal(today);
    loadDailyQuote();
    const quote = PH.state.dailyQuote || {};

    el.innerHTML =
      PH.ui.storageBanner() +
      streakBanner() +
      heroHtml() +
      '<div class="section-label mt-5"><span>Today, in focus</span><span>' + U.fmtDate(today, 'long') + '</span></div>' +
      '<div class="card-row">' +
        '<article class="card card-reflection">' +
          '<div class="card-head"><span class="card-icon">' + PH.icon('pencil') + '</span><span class="card-title">Daily Reflection</span>' +
            '<div class="card-actions"><button class="card-arrow" data-open-calendar aria-label="Show this month in the calendar">' + PH.icon('arrow-right', 'ico-sm') + '</button></div></div>' +
          '<p class="prompt">How was your day?</p>' +
          '<p class="last-entry">' + (journal ? 'Written · ' + U.timeLabel(journal.updatedAt) : 'No entry for today.') + '</p>' +
          '<div class="actions"><button class="btn primary" data-write-entry>' + (journal ? 'Edit entry' : 'Write entry') + '</button>' +
          '<button class="btn ghost" data-open-calendar>Calendar</button></div>' +
        '</article>' +
        '<article class="card">' +
          '<div class="card-head"><span class="card-icon">' + PH.icon('flame') + '</span><span class="card-title">Current Streak</span>' +
            '<div class="card-actions"><button class="card-arrow" data-open-calendar aria-label="Open calendar">' + PH.icon('arrow-right', 'ico-sm') + '</button></div></div>' +
          '<div class="streak-figure"><b style="color:var(--streak)">' + streak + '</b><span>' + (streak === 1 ? 'day' : 'days') + '</span></div>' +
          '<p class="encourage">' + (streak === 0 ? 'One task today starts the chain.' : streak < 7 ? 'Keep going, stay disciplined.' : 'This is what consistency looks like.') + '</p>' +
          '<div class="progress"><i style="width:' + Math.round(milestone.progress * 100) + '%"></i></div>' +
          '<div class="milestone"><span>' + milestone.previous + ' days</span><span>next: ' + milestone.next + '</span></div>' +
        '</article>' +
        '<article class="card">' +
          '<div class="card-head"><span class="card-icon">' + PH.icon('timer') + '</span><span class="card-title">Focus Score</span>' +
            '<div class="card-actions"><span class="badge">' + focusLabel + '</span></div></div>' +
          '<div class="focus-row">' + PH.charts.gauge({ value: focus.value, label: 'Focus score' }) +
            '<div class="focus-meta"><strong>' + focusLabel + '</strong>' +
              '<span class="delta ' + (focus.delta < 0 ? 'down' : '') + '">' +
                (focus.reset ? 'Fresh day — the score starts again at 0'
                  : focus.delta === 0 ? 'No change from yesterday'
                  : (focus.delta > 0 ? '+' : '') + focus.delta + '% from yesterday') + '</span>' +
              '<small>time on site, timer, journal, interactions. Resets every day.</small>' +
            '</div>' +
          '</div>' +
        '</article>' +
      '</div>' +
      '<div class="home-row">' +
        dailyQuoteCard() +
        '<article class="card">' +
          '<div class="card-head"><span class="card-icon">' + PH.icon('analysis') + '</span><span class="card-title">Weekly Progress</span>' +
            '<div class="card-actions"><button class="card-arrow" data-open-calendar aria-label="Open calendar">' + PH.icon('arrow-right', 'ico-sm') + '</button></div></div>' +
          PH.charts.weekBars({ data: week }) +
          '<div class="week-summary"><b>' + weekTotal + '</b><span>tasks completed this week</span></div>' +
        '</article>' +
        '<article class="card top-habit">' +
          '<div class="card-head"><span class="card-icon">' + PH.icon('target') + '</span><span class="card-title">Top Habit</span>' +
            (habit && habit.done >= 7 ? '<div class="card-actions"><span class="check-badge">' + PH.icon('check', 'ico-sm') + '</span></div>' : '') + '</div>' +
          (habit
            ? '<div class="top-habit-name">' + U.escapeHTML(habit.name) + '</div>' +
              '<div class="top-habit-meta">' + habit.done + ' / 7 days completed</div>' +
              '<div class="progress"><i style="width:' + Math.round((habit.done / 7) * 100) + '%"></i></div>' +
              '<div class="foot"><span>' + habit.total + ' tasks completed this week</span><span>' + (habit.done >= 7 ? 'Week complete' : 'Keep it going') + '</span></div>'
            : PH.ui.empty('target', 'No top habit yet', 'Complete a habit to see your top habit.')) +
        '</article>' +
      '</div>' +
      '<div class="home-block">' +
        '<div class="section-label"><span>Quick links</span><span>Four tiles, one tap</span></div>' +
        '<div class="quick-grid">' + quickLinksHtml() + '</div>' +
      '</div>' +
      '<div class="home-block" id="shortcuts-section">' +
        '<div class="section-label"><span>App shortcuts</span><button class="link-btn" data-cat-add>' + PH.icon('plus', 'ico-sm') + 'New category</button></div>' +
        '<div class="shortcut-cats">' + shortcutsHtml() + '</div>' +
      '</div>';

    PH.hydrateIcons(el);

    /* quote banner: the card renders every page and rotates itself, so a page
       change never rebuilds the Dashboard (the current page is not persisted). */
    PH.state.quoteIndex = 0;
    PH.quoteRotate.mount(el);
    const editQuote = el.querySelector('#quote-edit');
    if (editQuote) editQuote.onclick = guard(openQuoteEditor);
    const emptyAdd = el.querySelector('#quote-empty-add');
    if (emptyAdd) emptyAdd.onclick = guard(openQuoteEditor);

    const writeEntry = el.querySelector('[data-write-entry]');
    if (writeEntry) writeEntry.onclick = function () {
      if (!PH.storage.state().ready) { PH.settings.openStorageSetup(); return; }
      PH.editor.openJournal(today, { onSaved: function () { render(el); } });
    };
    el.querySelectorAll('[data-open-calendar]').forEach(function (btn) {
      btn.onclick = function () {
        if (PH.pages.calendar && PH.pages.calendar.showMonth) PH.pages.calendar.showMonth(new Date().getFullYear(), new Date().getMonth());
        PH.go('calendar');
      };
    });

    const editDaily = el.querySelectorAll('[data-edit-daily]');
    editDaily.forEach(function (btn) { btn.onclick = guard(openDailyQuoteEditor); });
    const fav = el.querySelector('[data-favorite]');
    if (fav) fav.onclick = guard(toggleFavorite);
    el.querySelectorAll('[data-add-reminder]').forEach(function (btn) { btn.onclick = guard(function () { openReminderModal(today); }); });
    el.querySelectorAll('[data-del-reminder]').forEach(function (btn) {
      btn.onclick = guard(async function () {
        if (!(await PH.ui.confirm({ title: 'Delete reminder?', message: 'It also disappears from the Calendar.', confirmLabel: 'Delete', danger: true }))) return;
        PH.store.removeReminder(btn.dataset.delReminder);
        PH.refresh();
      });
    });

    el.querySelectorAll('[data-quick-open]').forEach(function (tile) {
      tile.onclick = function (event) {
        if (event.target.closest('[data-quick-edit]')) return;
        const link = PH.state.quickLinks[Number(tile.dataset.quickOpen)];
        if (link) PH.ui.openExternal(link.url);
      };
      tile.onkeydown = function (event) {
        if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); tile.click(); }
      };
    });
    el.querySelectorAll('[data-quick-edit]').forEach(function (btn) {
      btn.onclick = guard(function (event) {
        event.stopPropagation();
        openQuickLinkModal(Number(btn.dataset.quickEdit));
      });
    });
    el.querySelectorAll('[data-quick-add]').forEach(function (btn) { btn.onclick = guard(function () { openQuickLinkModal(null); }); });

    el.querySelectorAll('[data-cat-add]').forEach(function (btn) { btn.onclick = guard(function () { openCategoryModal(null); }); });
    el.querySelectorAll('[data-cat-edit]').forEach(function (btn) { btn.onclick = guard(function () { openCategoryModal(Number(btn.dataset.catEdit)); }); });
    el.querySelectorAll('[data-cat-add-link]').forEach(function (btn) { btn.onclick = guard(function () { openShortcutModal(Number(btn.dataset.catAddLink), null); }); });
    /* The tile opens the site, the pencil inside it opens the editor. Before,
       the whole tile opened the editor, which is why shortcuts never launched. */
    el.querySelectorAll('[data-shortcut-open]').forEach(function (btn) {
      btn.onclick = guard(function (event) {
        const edit = event.target.closest ? event.target.closest('[data-shortcut-edit]') : null;
        if (edit) {
          event.preventDefault();
          event.stopPropagation();
          const bits = edit.dataset.shortcutEdit.split(':').map(Number);
          openShortcutModal(bits[0], bits[1]);
          return;
        }
        const parts = btn.dataset.shortcutOpen.split(':').map(Number);
        const category = (PH.state.shortcutCategories || [])[parts[0]];
        const link = category && category.links ? category.links[parts[1]] : null;
        if (!link) return;
        if (PH.ui.openExternal) PH.ui.openExternal(link.url);
        else window.open(link.url, '_blank', 'noopener');
      });
      btn.onkeydown = function (event) {
        if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); btn.click(); }
      };
    });

    /* streak notice */
    const restoreStart = el.querySelector('[data-act="restore-start"]');
    if (restoreStart) restoreStart.onclick = function () { PH.scoring.startRestore(); openRestoreModal(); };
    const restoreOpen = el.querySelector('[data-act="restore-open"]');
    if (restoreOpen) restoreOpen.onclick = function () { openRestoreModal(); };
    const dismiss = el.querySelector('[data-act="streak-dismiss"]');
    if (dismiss) dismiss.onclick = async function () {
      if (!(await PH.ui.confirm({ title: 'Let the streak go?', message: 'It starts again from your next task. This cannot be undone.', confirmLabel: 'Let it go', danger: true }))) return;
      PH.scoring.dismissStreakNotice();
      PH.refresh();
    };
    PH.ui.bindSetup(el);
  }

  pages.home = {
    render: render,
    openReminderModal: openReminderModal,
    openQuoteEditor: openQuoteEditor,
    loadDailyQuote: loadDailyQuote,
    isRendered: false,
  };
})();
