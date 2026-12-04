/* PolyHex — the one editor used by journals and Poly Notes.
   WYSIWYG on screen, standard Markdown in the file. */
(function () {
  'use strict';
  const PH = (window.PH = window.PH || {});
  const U = PH.util;

  /* ------------------------------ markdown in ------------------------------- */
  function escapeHtml(value) { return U.escapeHTML(value); }

  function inlineMarkdown(text) {
    /* Images are lifted out before the text is escaped: escaping turned < and "
       into entities first, so the image pattern never matched and every picture
       came back as literal markdown. A vault path contains spaces, so the path
       is bracketed, and an optional "w=NN" title carries the dragged size. */
    const slots = [];
    const raw = String(text == null ? '' : text).replace(/!\[([^\]]*)\]\(\s*(?:<([^>]+)>|([^)\s]+))(?:\s+"([^"]*)")?\s*\)/g, function (m, alt, angled, plain, title) {
      const src = angled || plain || '';
      const size = title ? /(?:^|\s)w=(\d+)/.exec(title) : null;
      slots.push('<img alt="' + escapeHtml(alt) + '" src="' + escapeHtml(src) + '" data-src="' + escapeHtml(src) + '" draggable="true"' +
        (size ? ' data-width="' + size[1] + '" style="width:' + size[1] + 'px"' : '') + '>');
      return '\u0000' + (slots.length - 1) + '\u0000';
    });
    let html = escapeHtml(raw);
    html = html.replace(/\[\[([^\]]+)\]\]/g, function (m, target) {
      const label = target.split('|').pop();
      return '<span class="wikilink" data-note="' + escapeHtml(target.split('|')[0].replace(/#.*$/, '').trim()) + '">' + escapeHtml(label) + '</span>';
    });
    html = html.replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, function (m, label, href) {
      return '<a href="' + href + '" target="_blank" rel="noopener">' + label + '</a>';
    });
    html = html.replace(/`([^`]+)`/g, '<code>$1</code>');
    html = html.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
    html = html.replace(/__([^_]+)__/g, '<strong>$1</strong>');
    html = html.replace(/(^|[\s(])\*([^*\n]+)\*/g, '$1<em>$2</em>');
    html = html.replace(/(^|[\s(])_([^_\n]+)_/g, '$1<em>$2</em>');
    html = html.replace(/~~([^~]+)~~/g, '<s>$1</s>');
    html = html.replace(/&lt;u&gt;([\s\S]*?)&lt;\/u&gt;/g, '<u>$1</u>');
    html = html.replace(/\u0000(\d+)\u0000/g, function (m, index) { return slots[Number(index)] || ''; });
    return html;
  }

  function startsBlock(line) {
    return /^(#{1,6}\s|```|>|\s*[-*+]\s|\s*\d+\.\s|(-{3,}|\*{3,})\s*$)/.test(line);
  }

  function markdownToHtml(markdown) {
    const lines = String(markdown || '').replace(/\r\n/g, '\n').split('\n');
    let html = '';
    let i = 0;
    let listType = null;
    const closeList = function () { if (listType) { html += '</' + listType + '>'; listType = null; } };
    while (i < lines.length) {
      const line = lines[i];
      if (!line.trim()) { closeList(); i += 1; continue; }
      if (/^```/.test(line)) {
        closeList();
        const code = [];
        i += 1;
        while (i < lines.length && !/^```/.test(lines[i])) { code.push(lines[i]); i += 1; }
        html += '<pre><code>' + escapeHtml(code.join('\n')) + '</code></pre>';
        i += 1;
        continue;
      }
      const heading = line.match(/^(#{1,6})\s+(.*)$/);
      if (heading) {
        closeList();
        html += '<h' + heading[1].length + '>' + inlineMarkdown(heading[2]) + '</h' + heading[1].length + '>';
        i += 1;
        continue;
      }
      if (/^(-{3,}|\*{3,})\s*$/.test(line)) { closeList(); html += '<hr>'; i += 1; continue; }
      if (/^>\s?/.test(line)) {
        closeList();
        const quote = [];
        while (i < lines.length && /^>\s?/.test(lines[i])) { quote.push(lines[i].replace(/^>\s?/, '')); i += 1; }
        const callout = quote[0] && quote[0].match(/^\[!(\w+)\]\s*(.*)$/);
        if (callout) {
          html += '<blockquote><p><strong>' + escapeHtml(callout[1].toUpperCase()) + (callout[2] ? ' — ' + escapeHtml(callout[2]) : '') + '</strong></p>' +
            (quote.slice(1).length ? '<p>' + inlineMarkdown(quote.slice(1).join(' ')) + '</p>' : '') + '</blockquote>';
        } else {
          html += '<blockquote><p>' + inlineMarkdown(quote.join(' ')) + '</p></blockquote>';
        }
        continue;
      }
      const ul = line.match(/^\s*[-*+]\s+(.*)$/);
      const ol = line.match(/^\s*\d+\.\s+(.*)$/);
      if (ul || ol) {
        const type = ul ? 'ul' : 'ol';
        if (listType !== type) { closeList(); html += '<' + type + '>'; listType = type; }
        html += '<li>' + inlineMarkdown((ul || ol)[1]) + '</li>';
        i += 1;
        continue;
      }
      closeList();
      const paragraph = [line];
      i += 1;
      while (i < lines.length && lines[i].trim() && !startsBlock(lines[i])) { paragraph.push(lines[i]); i += 1; }
      html += '<p>' + paragraph.map(inlineMarkdown).join('<br>') + '</p>';
    }
    closeList();
    return html;
  }

  /* ----------------------------- markdown out ------------------------------- */
  /* One image, one markdown form: always bracket the path, and keep the width
     when the note has been resized. */
  function imageMarkdown(node) {
    const src = node.getAttribute('data-src') || node.getAttribute('src') || '';
    const style = node.getAttribute('style') || '';
    const width = node.getAttribute('data-width') || (/width:\s*(\d+(?:\.\d+)?)px/.exec(style) || [])[1];
    const title = width ? ' "w=' + Math.round(Number(width)) + '"' : '';
    return '![' + (node.getAttribute('alt') || '') + '](<' + src + '>' + title + ')';
  }

  function inlineOf(node) {
    let out = '';
    node.childNodes.forEach(function (child) {
      if (child.nodeType === 3) { out += child.nodeValue.replace(/\u00a0/g, ' '); return; }
      if (child.nodeType !== 1) return;
      const tag = child.tagName.toLowerCase();
      const content = inlineOf(child);
      if (tag === 'strong' || tag === 'b') out += '**' + content + '**';
      else if (tag === 'em' || tag === 'i') out += '*' + content + '*';
      else if (tag === 'u') out += '<u>' + content + '</u>';
      else if (tag === 's' || tag === 'del') out += '~~' + content + '~~';
      else if (tag === 'code') out += '`' + content + '`';
      else if (tag === 'a') out += '[' + content + '](' + (child.getAttribute('href') || '') + ')';
      else if (tag === 'img') out += imageMarkdown(child);
      else if (child.classList && child.classList.contains('wikilink')) out += '[[' + (child.getAttribute('data-note') || content) + ']]';
      else if (tag === 'br') out += '\n';
      else out += content;
    });
    return out;
  }

  function blockOf(node) {
    const tag = node.tagName.toLowerCase();
    if (/^h[1-6]$/.test(tag)) return '#'.repeat(Number(tag[1])) + ' ' + inlineOf(node);
    if (tag === 'p' || tag === 'div') return inlineOf(node);
    if (tag === 'blockquote') return inlineOf(node).split('\n').map(function (line) { return '> ' + line; }).join('\n');
    if (tag === 'pre') return '```\n' + (node.textContent || '').replace(/\n$/, '') + '\n```';
    if (tag === 'ul' || tag === 'ol') {
      const items = Array.from(node.children).filter(function (li) { return li.tagName === 'LI'; });
      return items.map(function (li, index) {
        return (tag === 'ol' ? (index + 1) + '. ' : '- ') + blockOf(li).replace(/\n/g, '\n  ');
      }).join('\n');
    }
    if (tag === 'li') return inlineOf(node);
    if (tag === 'hr') return '---';
    if (tag === 'img') return imageMarkdown(node);
    if (tag === 'br') return '';
    return inlineOf(node);
  }

  function htmlToMarkdown(root) {
    if (!root) return '';
    const blocks = [];
    root.childNodes.forEach(function (node) {
      if (node.nodeType === 3) {
        const text = node.nodeValue.trim();
        if (text) blocks.push(text);
        return;
      }
      if (node.nodeType !== 1) return;
      if (node.classList && node.classList.contains('code-block')) { blocks.push(blockOf(node)); return; }
      const value = blockOf(node).replace(/\u00a0/g, ' ').trim();
      if (value) blocks.push(value);
    });
    return blocks.join('\n\n').replace(/\n{3,}/g, '\n\n').trim();
  }

  /* ------------------------------- front matter ------------------------------ */
  function yamlValue(value) { return '"' + String(value == null ? '' : value).replace(/\\/g, '\\\\').replace(/"/g, '\\"') + '"'; }

  /* The editor returns an HTML string, while htmlToMarkdown walks a DOM node.
     Parsing the string first fixes the crash every journal and note save hit:
     "Cannot read properties of undefined (reading 'forEach')". */
  function htmlSourceToMarkdown(value) {
    if (value && typeof value === 'object' && value.nodeType) return htmlToMarkdown(value);
    const html = String(value == null ? '' : value);
    if (!html.trim()) return '';
    const template = document.createElement('template');
    template.innerHTML = html;
    return htmlToMarkdown(template.content);
  }

  function compose(meta, bodyHtmlOrMarkdown, alreadyMarkdown) {
    const body = alreadyMarkdown ? String(bodyHtmlOrMarkdown || '') : htmlSourceToMarkdown(bodyHtmlOrMarkdown);
    const lines = ['---'];
    if (meta.title != null) lines.push('title: ' + yamlValue(meta.title));
    if (meta.date) lines.push('date: ' + meta.date);
    if (meta.tags && meta.tags.length) lines.push('tags: [' + meta.tags.map(function (t) { return yamlValue(t); }).join(', ') + ']');
    if (meta.cover) lines.push('cover: ' + yamlValue(meta.cover));
    if (meta.alias) lines.push('aliases: [' + yamlValue(meta.alias) + ']');
    if (meta.moods && meta.moods.length) {
      lines.push('moods:');
      meta.moods.forEach(function (mood) {
        lines.push('  - label: ' + yamlValue(mood.label || ''));
        lines.push('    emoji: ' + yamlValue(mood.emoji || ''));
        lines.push('    time: ' + yamlValue(mood.time || ''));
      });
    }
    lines.push('updated: ' + (meta.updated || new Date().toISOString()));
    lines.push('---', '');
    return lines.join('\n') + (body || '') + '\n';
  }

  function parseFrontMatter(raw) {
    const text = String(raw || '').replace(/\r\n/g, '\n');
    const meta = { moods: [] };
    let body = text;
    const match = text.match(/^---\n([\s\S]*?)\n---\n?/);
    if (match) {
      body = text.slice(match[0].length);
      const lines = match[1].split('\n');
      let index = 0;
      while (index < lines.length) {
        const line = lines[index];
        const simple = line.match(/^([a-zA-Z_]+):\s*(.*)$/);
        if (simple) {
          const key = simple[1];
          let value = simple[2].trim();
          if (key === 'moods') {
            const moods = [];
            index += 1;
            while (index < lines.length && /^\s+/.test(lines[index])) {
              const label = lines[index].match(/^\s*-\s*label:\s*(.*)$/);
              if (label) moods.push({ label: unquote(label[1]), emoji: '', time: '' });
              else if (moods.length) {
                const prop = lines[index].match(/^\s+(emoji|time):\s*(.*)$/);
                if (prop) moods[moods.length - 1][prop[1]] = unquote(prop[2]);
              }
              index += 1;
            }
            meta.moods = moods;
            continue;
          }
          if (value.startsWith('[') && value.endsWith(']')) {
            value = value.slice(1, -1).split(',').map(function (v) { return unquote(v.trim()); }).filter(Boolean);
          } else {
            value = unquote(value);
          }
          meta[key] = value;
        }
        index += 1;
      }
    }
    return { meta: meta, body: body };
  }

  function unquote(value) {
    let v = String(value || '').trim();
    if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) {
      v = v.slice(1, -1).replace(/\\"/g, '"').replace(/\\\\/g, '\\');
    }
    return v;
  }

  /* --------------------------------- editor -------------------------------- */
  const TOOLBAR = [
    { cmd: 'bold', label: 'B', title: 'Bold (Ctrl+B)', style: 'font-weight:700' },
    { cmd: 'italic', label: 'I', title: 'Italic (Ctrl+I)', style: 'font-style:italic;font-family:var(--font-display)' },
    { cmd: 'underline', label: 'U', title: 'Underline (Ctrl+U)', style: 'text-decoration:underline' },
    { sep: true },
    { cmd: 'h2', label: 'H2', title: 'Heading 2' },
    { cmd: 'h3', label: 'H3', title: 'Heading 3' },
    { cmd: 'quote', label: '”', title: 'Quote', style: 'font-family:var(--font-display);font-size:15px' },
    { cmd: 'ul', icon: 'list', title: 'Bulleted list' },
    { cmd: 'ol', label: '1.', title: 'Numbered list' },
    { cmd: 'hr', icon: 'minus', title: 'Divider' },
    { cmd: 'clear', label: 'Tx', title: 'Clear formatting' },
  ];

  function toolbarHtml(options) {
    const opts = options || {};
    return '<div class="note-format-bar" role="toolbar" aria-label="Formatting">' +
      TOOLBAR.map(function (item) {
        if (item.sep) return '<span class="sep"></span>';
        return '<button type="button" data-cmd="' + item.cmd + '" title="' + item.title + '" aria-label="' + item.title + '"' +
          (item.style ? ' style="' + item.style + '"' : '') + '>' + (item.icon ? PH.icon(item.icon) : item.label) + '</button>';
      }).join('') +
      (opts.extra || '') +
    '</div>';
  }

  /**
   * create(container, { html, placeholder, onChange, compact })
   * container receives toolbar + editable body. Returns a controller.
   */
  function create(container, options) {
    const opts = options || {};
    container.innerHTML = toolbarHtml(opts) +
      '<div class="note-body journal-body" contenteditable="true" spellcheck="false" autocorrect="off" autocomplete="off" role="textbox" aria-multiline="true" data-placeholder="' +
      escapeHtml(opts.placeholder || 'Start writing…') + '"></div>';
    const body = container.querySelector('.journal-body');
    const toolbar = container.querySelector('.note-format-bar');
    if (opts.html) body.innerHTML = opts.html;
    try { document.execCommand('defaultParagraphSeparator', false, 'p'); } catch (e) { /* older browsers */ }

    function exec(cmd) {
      body.focus();
      if (cmd === 'h2' || cmd === 'h3') document.execCommand('formatBlock', false, cmd);
      else if (cmd === 'quote') document.execCommand('formatBlock', false, 'blockquote');
      else if (cmd === 'ul') document.execCommand('insertUnorderedList');
      else if (cmd === 'ol') document.execCommand('insertOrderedList');
      else if (cmd === 'hr') document.execCommand('insertHorizontalRule');
      else if (cmd === 'clear') { document.execCommand('removeFormat'); document.execCommand('formatBlock', false, 'p'); }
      else document.execCommand(cmd);
      if (opts.onChange) opts.onChange();
    }

    toolbar.querySelectorAll('[data-cmd]').forEach(function (btn) {
      btn.addEventListener('mousedown', function (e) { e.preventDefault(); });
      btn.addEventListener('click', function () { exec(btn.dataset.cmd); });
    });

    body.addEventListener('paste', function (e) {
      e.preventDefault();
      const text = (e.clipboardData || window.clipboardData).getData('text/plain');
      document.execCommand('insertText', false, text);
    });

    body.addEventListener('input', function () { if (opts.onChange) opts.onChange(); });

    /* Enter inside a quote used to keep extending the <blockquote> forever, so
       the rest of the note was swallowed by the quote. An empty quote line now
       closes it and starts a normal paragraph underneath. */
    body.addEventListener('keydown', function (event) {
      if (event.key !== 'Enter' || event.shiftKey || event.altKey || event.metaKey || event.ctrlKey) return;
      const sel = window.getSelection();
      if (!sel || !sel.rangeCount) return;
      const anchor = sel.anchorNode;
      const element = anchor && (anchor.nodeType === 1 ? anchor : anchor.parentElement);
      const quote = element && element.closest ? element.closest('blockquote') : null;
      if (!quote) return;
      const lineText = String((element && element.textContent) || '').replace(/\u200b/g, '').trim();
      if (lineText) return;
      event.preventDefault();
      const paragraph = document.createElement('p');
      paragraph.appendChild(document.createElement('br'));
      quote.parentNode.insertBefore(paragraph, quote.nextSibling);
      const range = document.createRange();
      range.setStart(paragraph, 0);
      range.collapse(true);
      sel.removeAllRanges();
      sel.addRange(range);
      if (opts.onChange) opts.onChange();
    });
    toolbar.addEventListener('mousedown', function (e) { if (e.target.closest('button')) e.preventDefault(); });

    return {
      root: container,
      body: body,
      toolbar: toolbar,
      getHtml: function () { return body.innerHTML; },
      getMarkdown: function () { return htmlToMarkdown(body); },
      setHtml: function (html) { body.innerHTML = html || ''; },
      focus: function () { body.focus(); },
      exec: exec,
      insertHtml: function (html, insertOptions) {
        body.focus();
        const sel = window.getSelection();
        if (sel && sel.rangeCount) {
          const range = sel.getRangeAt(0);
          range.deleteContents();
          const fragment = range.createContextualFragment(html);
          range.insertNode(fragment);
          range.collapse(false);
          /* Callers that need the caret somewhere specific (between a pair of
             brackets, say) get the marker span back instead of guessing an
             offset — the caret after collapse(false) lands in whichever text
             node the browser chooses, not reliably at the end of the insert. */
          if (insertOptions && insertOptions.caretMarker) {
            const marker = body.querySelector(insertOptions.caretMarker);
            if (marker) {
              const inside = document.createRange();
              inside.setStartBefore(marker);
              inside.collapse(true);
              marker.remove();
              sel.removeAllRanges();
              sel.addRange(inside);
            }
          }
        } else {
          body.insertAdjacentHTML('beforeend', html);
        }
        if (opts.onChange) opts.onChange();
      },
    };
  }

  /* -------------------------------- journals -------------------------------- */
  function moodChipHtml(mood) {
    return '<span class="badge accent" data-mood="' + escapeHtml(mood.label) + '">' +
      (mood.emoji ? '<span>' + escapeHtml(mood.emoji) + '</span>' : '') +
      escapeHtml(mood.label) + (mood.time ? '<span class="muted">' + escapeHtml(mood.time) + '</span>' : '') +
      '<button type="button" data-del-mood="' + escapeHtml(mood.label) + '" aria-label="Remove mood" style="margin-left:2px;color:inherit">' + PH.icon('close', 'ico-sm') + '</button></span>';
  }

  async function openJournal(date, options) {
    const opts = options || {};
    if (!PH.storage.state().ready) {
      if (PH.settings) PH.settings.openStorageSetup();
      return null;
    }
    const key = date || U.todayKey();
    const existing = PH.store.journal(key);
    let html = '';
    let title = existing ? existing.title : '';
    let moods = existing && existing.moods ? existing.moods.slice() : [];
    /* A journal is a file, and older builds wrote it into folders this one no
       longer reads first. Look at the standard path, then wherever the file
       actually is — an entry on the device is never shown as missing. */
    let journalPath = 'Journals/' + key + '.md';
    let loadedRaw = '';
    try {
      loadedRaw = await PH.storage.readFile(journalPath);
    } catch (e) {
      const hints = [existing && existing.file, journalPath].filter(Boolean);
      for (const hint of hints) {
        let found = '';
        try { found = await PH.storage.findFile(hint); } catch (e2) { found = ''; }
        if (!found) continue;
        try { loadedRaw = await PH.storage.readFile(found); journalPath = found; break; }
        catch (e3) { loadedRaw = ''; }
      }
    }
    if (!loadedRaw && existing && existing.missing && opts.onMissing !== false) {
      PH.ui.toast('This entry’s file is not in the folder this device has open. The title and moods are kept; saving writes a new file.', 'err');
    }
    if (loadedRaw) {
      const parsed = parseFrontMatter(loadedRaw);
      title = parsed.meta.title || title;
      if (parsed.meta.moods && parsed.meta.moods.length) moods = parsed.meta.moods;
      html = markdownToHtml(parsed.body);
    }

    const started = Date.now();
    const modal = PH.ui.openModal({
      title: 'Journal',
      size: 'wide',
      subtitle: U.fmtDate(key, 'long') + ' · the same entry the Calendar and Daily Reflection use',
      body:
        '<div class="field"><label for="journal-title">Title</label><input class="input" id="journal-title" maxlength="120" placeholder="Give today a name" autofocus /></div>' +
        '<div id="journal-editor"></div>' +
        '<div class="flex wrap mt-3" style="gap:6px">' +
          '<button type="button" class="btn sm outline" id="journal-add-image">' + PH.icon('image') + 'Handwritten page</button>' +
          '<button type="button" class="btn sm outline" id="journal-add-mood">' + PH.icon('mood') + 'Add mood</button>' +
          '<span class="tiny muted" id="journal-count" style="margin-left:auto"></span>' +
        '</div>' +
        '<div class="flex wrap mt-2" id="journal-moods" style="gap:6px"></div>' +
        '<div id="journal-images" class="flex wrap mt-2" style="gap:6px"></div>',
      dangerZone: existing ? '<button type="button" class="btn danger sm" id="journal-delete">Delete this journal</button>' : '',
      actions: [
        { label: 'Cancel', kind: 'ghost', onClick: function () { if (PH.settings) {} } },
        { label: 'Save entry', kind: 'primary', keepOpen: true, onClick: function (el) { return save(el, false); } },
      ],
      onMount: function (el) {
        el.querySelector('#journal-title').value = title;
        const editor = create(el.querySelector('#journal-editor'), {
          html: html,
          placeholder: 'How was your day? Short or long is fine.',
          onChange: function () { updateCount(el, editor); },
        });
        el._editor = editor;
        renderMoods(el);
        updateCount(el, editor);

        el.querySelector('#journal-add-image').onclick = async function () {
          const files = await PH.ui.pickFiles('image/*', true);
          for (const file of files) {
            const media = await PH.media.put(file);
            let path = '';
            try {
              const blob = PH.storage.dataURLToBlob(media.dataUrl);
              path = 'Journals/assets/' + U.safeFileName(key + '-' + media.name);
              await PH.storage.writeBinary(path, blob);
            } catch (e) { path = ''; }
            editor.insertHtml('<img alt="Handwritten page" src="' + media.dataUrl + '" data-src="' + (path || '') + '">');
          }
          renderImages(el);
        };
        el.querySelector('#journal-add-mood').onclick = async function () {
          const label = await PH.ui.promptModal({ title: 'Add a mood', label: 'Mood label', placeholder: 'Calm, restless, proud…', confirmLabel: 'Add mood' });
          if (!label) return;
          const emoji = (label.match(/^(\p{Emoji_Presentation}|\p{Extended_Pictographic})/u) || [])[1] || '•';
          moods.push({ label: label.replace(/^\p{Extended_Pictographic}\s*/u, ''), emoji: emoji, time: U.clockLabel(new Date()) });
          renderMoods(el);
        };
        el.addEventListener('click', function (e) {
          const del = e.target.closest('[data-del-mood]');
          if (del) {
            moods = moods.filter(function (m) { return m.label !== del.dataset.delMood; });
            renderMoods(el);
            return;
          }
          const mood = e.target.closest('[data-mood]');
          if (mood && !del) {
            const current = moods.find(function (m) { return m.label === mood.dataset.mood; });
            if (current) {
              PH.ui.promptModal({ title: 'Edit mood', label: 'Mood label', value: current.label, confirmLabel: 'Update' }).then(function (value) {
                if (value) { current.label = value; renderMoods(el); }
              });
            }
          }
        });
        renderImages(el);
        hydrateJournalImages(el);
        const deleteButton = el.querySelector('#journal-delete');
        if (deleteButton) deleteButton.onclick = async function () {
          const ok = await PH.ui.confirm({
            title: 'Delete this journal?',
            message: 'The entry and the handwritten pages saved with it are deleted from this device.',
            confirmLabel: 'Delete', danger: true,
          });
          if (!ok) return;
          await deleteJournal(key);
          if (opts.onSaved) opts.onSaved(key);
          PH.ui.toast('Journal deleted', 'ok');
          modal.close();
        };
      },
      onClose: function () {
        PH.store.addJournalSeconds((Date.now() - started) / 1000);
      },
    });

    if (!modal) return null;

    function renderMoods(el) {
      const wrap = el.querySelector('#journal-moods');
      wrap.innerHTML = moods.length ? moods.map(moodChipHtml).join('') : '<span class="tiny muted">No moods logged yet.</span>';
    }

    function renderImages(el) {
      const wrap = el.querySelector('#journal-images');
      const images = Array.from(el.querySelectorAll('.journal-body img'));
      wrap.innerHTML = images.length ? images.map(function (img) {
        return '<img src="' + (img.getAttribute('src') || '') + '" alt="Journal page" style="width:46px;height:46px;object-fit:cover;border-radius:6px;border:1px solid var(--line)">';
      }).join('') : '';
    }

    async function hydrateJournalImages(el) {
      const images = Array.from(el.querySelectorAll('.journal-body img[data-src]'));
      const folder = String(journalPath).split('/').slice(0, -1).join('/');
      for (const img of images) {
        const path = img.getAttribute('data-src');
        if (!path || /^(data:|https?:|blob:)/.test(path)) continue;
        let url = await PH.storage.fileURL(path);
        /* The page was saved next to the journal it belongs to. When the file
           was read from an older folder, its pictures are beside it there. */
        if (!url) {
          const beside = folder + '/assets/' + path.split('/').pop();
          if (beside !== path) url = await PH.storage.fileURL(beside);
        }
        if (url) img.src = url;
      }
      renderImages(el);
    }

    async function deleteJournal(dateKeyValue) {
      try { await PH.storage.remove('Journals/' + dateKeyValue + '.md'); } catch (e) { /* already gone */ }
      try {
        const assets = await PH.storage.listFiles('Journals/assets');
        for (const path of assets) {
          if (path.indexOf('Journals/assets/' + dateKeyValue + '-') !== 0) continue;
          await PH.storage.remove(path);
        }
      } catch (e) { /* no assets folder */ }
      PH.store.removeJournal(dateKeyValue);
    }

    function updateCount(el, editor) {
      const words = (editor.body.textContent || '').trim().split(/\s+/).filter(Boolean).length;
      const counter = el.querySelector('#journal-count');
      if (counter) counter.textContent = words + (words === 1 ? ' word' : ' words');
    }

    async function save(el, silent) {
      const editor = el._editor;
      const value = el.querySelector('#journal-title').value.trim();
      /* Write back to the file the entry was read from, so an entry that lives
         in an older folder is updated there instead of forking into a second
         copy that hides the handwritten pages. */
      const filename = journalPath || ('Journals/' + key + '.md');
      const markdown = compose({ title: value || 'Journal', date: key, moods: moods }, editor.getHtml());
      try {
        await PH.storage.writeFile(filename, markdown);
      } catch (e) {
        PH.ui.toast('Could not write the journal file: ' + e.message, 'err');
        return false;
      }
      journalPath = filename;
      PH.store.upsertJournal(key, {
        title: value || 'Journal',
        moods: moods,
        mood: (moods[0] && moods[0].label) || '',
        file: filename,
        missing: false,
      });
      PH.store.addInteraction(1);
      PH.ui.toast('Journal saved to ' + filename, 'ok');
      if (opts.onSaved) opts.onSaved(key);
      if (silent) return true;
      modal.close();
      return true;
    }

    return modal;
  }

  /* Journals live in Journals/<date>.md; the account only caches their title
     and moods so the Calendar can list them without reading every file. When
     that cache is empty — a fresh browser profile, a cleared session, or files
     that arrived from another device — every entry on disk looked deleted. Read
     the folder and fold what is there into the cache. Files are never written
     here: this only learns about entries that already exist. */
  const JOURNAL_FILE = /^(\d{4}-\d{2}-\d{2})\.(md|markdown)$/i;

  /* Every journal file in the workspace, keyed by its date. One listing instead
     of one folder read: an entry saved in a folder an older build used, or a
     file the account layer only remembers the name of, still counts as here. */
  async function journalFilesOnDisk() {
    let files = null;
    try { files = await PH.storage.listFiles(''); } catch (e) { return null; }
    if (!files) return null;
    const rank = function (path) {
      const lower = path.toLowerCase();
      if (lower.indexOf('journals/') === 0) return 0;
      if (lower.indexOf('/journals/') !== -1) return 1;
      return 2;
    };
    const map = new Map();
    files.forEach(function (path) {
      const match = JOURNAL_FILE.exec(path.split('/').pop());
      if (!match) return;
      const known = map.get(match[1]);
      if (!known || rank(path) < rank(known)) map.set(match[1], path);
    });
    return { map: map, files: files.length };
  }

  /* Where the entry's file is right now: its recorded path, or the same name
     anywhere in the workspace. Asked before an entry is called missing, so a
     stale flag never hides a journal that is on the device. */
  async function journalFileFor(date) {
    if (!PH.storage || !PH.storage.state().ready) return '';
    const entry = PH.store.journal(date);
    const hints = [];
    if (entry && entry.file) hints.push(entry.file);
    hints.push('Journals/' + date + '.md');
    for (const hint of hints) {
      try { if ((await PH.storage.stat(hint)) === 'file') return hint; } catch (e) { /* keep looking */ }
    }
    for (const hint of hints) {
      let found = '';
      try { found = await PH.storage.findFile(hint); } catch (e) { found = ''; }
      if (found) return found;
    }
    return '';
  }

  let journalsSyncing = null;
  async function syncJournalsFromDisk() {
    if (journalsSyncing) return journalsSyncing;
    journalsSyncing = (async function () {
      if (!PH.storage || !PH.storage.state().ready) return 0;
      const found = await journalFilesOnDisk();
      /* A listing that failed is not evidence of anything: nothing is marked. */
      if (!found) return 0;
      const map = found.map;
      let merged = 0;
      for (const [date, path] of map) {
        const known = PH.store.journal(date);
        let title = (known && known.title) || '';
        let moods = (known && known.moods) || [];
        let raw = '';
        try { raw = await PH.storage.readFile(path); } catch (e) { raw = ''; }
        if (raw) {
          const parsed = parseFrontMatter(raw);
          if (parsed.meta.title) title = parsed.meta.title;
          if (parsed.meta.moods && parsed.meta.moods.length) moods = parsed.meta.moods;
        }
        title = title || 'Journal';
        const unchanged = known && known.title === title
          && JSON.stringify(known.moods || []) === JSON.stringify(moods)
          && known.file === path && !known.missing;
        if (unchanged) continue;
        PH.store.upsertJournal(date, {
          title: title, moods: moods, mood: (moods[0] && moods[0].label) || '',
          file: path, missing: false,
        });
        merged += 1;
      }
      /* An entry whose file is nowhere in the workspace is marked, not deleted:
         the title and moods stay, and writing in it saves a fresh file. A folder
         that is not open lists nothing at all, and that is not proof of a lost
         entry, so an empty workspace marks nothing. */
      if (!found.files) return merged;
      for (const entry of (PH.state.journals || []).slice()) {
        if (map.has(entry.date) || entry.missing) continue;
        PH.store.upsertJournal(entry.date, {
          title: entry.title, moods: entry.moods || [], mood: entry.mood || '',
          file: '', missing: true,
        });
        merged += 1;
      }
      return merged;
    })();
    try { return await journalsSyncing; } finally { journalsSyncing = null; }
  }

  PH.editor = {
    markdownToHtml, htmlToMarkdown, parseFrontMatter, compose, create, toolbarHtml,
    openJournal, openJournalFor: openJournal, syncJournalsFromDisk, journalFileFor,
    composeMarkdown: function (meta, bodyHtml) { return compose(meta || {}, bodyHtml); },
  };
})();
