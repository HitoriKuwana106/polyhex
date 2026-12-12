/* PolyHex — Challenges: the Home section, creation, the challenge page and its four trackers. */
(function () {
  'use strict';
  const PH = (window.PH = window.PH || {});
  const U = PH.util;
  PH.pages = PH.pages || {};
  const pages = PH.pages;

  function normalizeImagePosition(position) {
    const x = Number(position && position.x), y = Number(position && position.y), zoom = Number(position && position.zoom);
    return {
      x: Number.isFinite(x) ? Math.round(U.clamp(x, 0, 100)) : 50,
      y: Number.isFinite(y) ? Math.round(U.clamp(y, 0, 100)) : 50,
      zoom: Number.isFinite(zoom) ? Math.round(U.clamp(zoom, 1, 3) * 100) / 100 : 1,
    };
  }

  /* The crop frame has to match the cover the card actually shows. Measuring
     the card beats guessing: a phone got a square frame for a wide strip. */
  function coverAspectRatio() {
    const cover = document.querySelector('.challenge-cover');
    if (cover) {
      const box = cover.getBoundingClientRect();
      if (box.width > 0 && box.height > 0) return Math.round((box.width / box.height) * 100) / 100;
    }
    return 1.6;
  }

  function imagePositionEditorHtml(key, src) {
    if (!src) return '';
    return '<div class="image-crop-action"><button type="button" class="btn sm outline" data-adjust-image="' + key + '">' + PH.icon('crop', 'ico-sm') + 'Adjust image area</button></div>';
  }

  function bindImagePositionEditor(root, key, getImage, initialPosition, aspectRatio, onChange) {
    const button = root.querySelector('[data-adjust-image="' + key + '"]');
    if (!button) return;
    button.onclick = function () {
      const src = getImage();
      if (!src) { PH.ui.toast('Choose an image first.', 'err'); return; }
      PH.media.openCropper({
        src: src,
        title: 'Adjust image area',
        position: initialPosition(),
        aspectRatio: aspectRatio,
        onApply: onChange,
      });
    };
  }

  function imageStyle(position) {
    const point = normalizeImagePosition(position);
    const translateX = (50 - point.x) * (point.zoom - 1);
    const translateY = (50 - point.y) * (point.zoom - 1);
    return 'object-position:' + point.x + '% ' + point.y + '%;transform:translate(' + translateX + '%,' + translateY + '%) scale(' + point.zoom + ');transform-origin:center';
  }

  const TYPES = [
    { id: 'habit', label: 'Habit Tracker', hint: 'A weekly grid of habits' },
    { id: 'bucket', label: 'Bucket List', hint: 'Tick items off a list' },
    { id: 'skill', label: 'Skill Tracker', hint: 'Log time with a timer' },
    { id: 'progress', label: 'Progress Checklist', hint: 'Raise percentage bars' },
  ];

  const DOW_MON = [1, 2, 3, 4, 5, 6, 0];
  const DOW_LABELS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
  const MIN_DURATION_DAYS = 7;
  const MAX_DURATION_DAYS = 120;
  /* A long-term challenge may run up to six years; short-term keeps its cap. */
  const LONG_MAX_DURATION_DAYS = 2190;
  function maxDurationFor(term) { return term === 'long' ? LONG_MAX_DURATION_DAYS : MAX_DURATION_DAYS; }

  function durationDays(challenge) {
    const stored = Number(challenge.durationDays);
    if (Number.isInteger(stored) && stored >= MIN_DURATION_DAYS && stored <= LONG_MAX_DURATION_DAYS) return stored;
    return Math.max(1, Number(challenge.weeks) || 4) * 7;
  }

  /* A challenge is editable while it is scheduled. Once it has started the plan
     is locked; the tracker itself stays live. */
  function statusOf(challenge) {
    if (challenge.status) return challenge.status;
    return new Date(challenge.start).getTime() > Date.now() ? 'scheduled' : 'active';
  }
  function editable(challenge) {
    return !challenge || statusOf(challenge) === 'scheduled';
  }
  function startsInFuture(challenge) {
    return new Date(challenge.start).getTime() > Date.now();
  }

  /* The week picker appears only when the challenge is split into weeks. */
  function showsWeeks(challenge) {
    return PH.scoring.splitWeeks(challenge) && Number(challenge.weeks) > 1;
  }

  function weeksForDuration(days) { return Math.ceil(days / 7); }

  function endForDuration(start, days) {
    const end = new Date(start);
    end.setDate(end.getDate() + days - 1);
    end.setHours(23, 59, 0, 0);
    return end;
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

  function toLocalInput(value) {
    const d = value ? new Date(value) : new Date();
    return d.getFullYear() + '-' + U.pad(d.getMonth() + 1) + '-' + U.pad(d.getDate()) + 'T' + U.pad(d.getHours()) + ':' + U.pad(d.getMinutes());
  }

  /* Week 1 is the seven days from the start date — never snapped to Monday. */
  function weekStart(challenge, weekNo) {
    return U.addDays(U.dateKey(new Date(challenge.start)), (weekNo - 1) * 7);
  }

  function weekDates(challenge, weekNo) {
    const start = weekStart(challenge, weekNo);
    const count = Math.min(7, Math.max(1, durationDays(challenge) - (weekNo - 1) * 7));
    return Array.from({ length: count }, function (_, index) { return U.addDays(start, index); }); 
  }

  function currentWeek(challenge, date) {
    return PH.scoring.weekForDate(challenge, date || U.todayKey());
  }

  function daysLeft(challenge) {
    const end = U.dateKey(new Date(challenge.end));
    return U.daysBetween(U.todayKey(), end);
  }

  function caption(challenge) {
    if (challenge.status === 'overdue') return 'Deadline passed — close it as complete or failed';
    const left = daysLeft(challenge);
    const tail = left > 0 ? left + (left === 1 ? ' day left' : ' days left') : 'last day';
    if (!showsWeeks(challenge)) return tail;
    return 'Week ' + currentWeek(challenge) + ' of ' + challenge.weeks + ' · ' + tail;
  }

  function activeForSlots() {
    return PH.state.challenges.filter(function (c) { return c.status === 'active' || c.status === 'overdue' || c.status === 'paused'; });
  }

  function limitFor(term) {
    const list = activeForSlots();
    if (term === 'short' && list.filter(function (c) { return c.term === 'short'; }).length >= 1) {
      return { blocked: true, reason: 'Only one short-term challenge can be active.', conflicts: list.filter(function (c) { return c.term === 'short'; }) };
    }
    if (term === 'long' && list.filter(function (c) { return c.term === 'long'; }).length >= 2) {
      return { blocked: true, reason: 'Only two long-term challenges can be active.', conflicts: list.filter(function (c) { return c.term === 'long'; }) };
    }
    if (list.length >= 3) return { blocked: true, reason: 'Three challenges is the limit.', conflicts: list };
    return { blocked: false, conflicts: [] };
  }

  function hasAnyCheck(challenge) {
    const start = U.dateKey(new Date(challenge.start));
    const end = U.dateKey(new Date(challenge.end));
    let cursor = start;
    while (U.daysBetween(cursor, end) >= 0) {
      if (PH.scoring.challengeStats(challenge, cursor).done > 0) return true;
      cursor = U.addDays(cursor, 1);
    }
    return false;
  }

  function reconcile() {
    let changed = false;
    PH.state.challenges.forEach(function (challenge) {
      /* A scheduled challenge becomes active on its start day. */
      if (challenge.status === 'scheduled') {
        if (new Date(challenge.start).getTime() <= Date.now()) {
          challenge.status = 'active';
          changed = true;
        }
        return;
      }
      /* A paused challenge is never failed or made overdue while it is paused. */
      if (challenge.status !== 'active') return;
      if (new Date(challenge.end).getTime() > Date.now()) return;
      if (hasAnyCheck(challenge)) {
        challenge.status = 'overdue';
      } else {
        challenge.status = 'failed';
        challenge.endedAt = challenge.end;
        challenge.reason = 'Deadline passed with no checks';
        archive(challenge);
      }
      changed = true;
    });
    if (changed) PH.store.commit();
  }

  async function archive(challenge) {
    if (!PH.storage.state().ready) return;
    const folder = 'Challenge History/' + U.safeFileName(challenge.title) + ' ' + challenge.id.slice(-4);
    try {
      const payload = {
        title: challenge.title,
        description: challenge.description,
        start: challenge.start,
        end: challenge.end,
        endedAt: challenge.endedAt || null,
        type: challenge.type,
        term: challenge.term,
        weeks: challenge.weeks,
        durationDays: challenge.durationDays || null,
        status: challenge.status,
        reason: challenge.reason || '',
        rules: challenge.rules,
        weekPlans: challenge.weekPlans,
        checks: challenge.checks,
        bucket: challenge.bucket,
        skills: challenge.skills,
        progress: challenge.progress,
        days: challenge.days,
        historySnapshot: challenge.historySnapshot || null,
        archivedAt: new Date().toISOString(),
      };
      await PH.storage.writeFile(folder + '/challenge.json', JSON.stringify(payload, null, 2));
      const cover = PH.media.get(challenge.coverId);
      if (cover) {
        await PH.storage.writeBinary(folder + '/cover.' + (cover.type === 'image/png' ? 'png' : 'jpg'), PH.storage.dataURLToBlob(cover.dataUrl));
      }
      await PH.storage.writeFile(folder + '/summary.md', [
        '# ' + challenge.title,
        '',
        'Status: **' + challenge.status.toUpperCase() + '**' + (challenge.reason ? ' — ' + challenge.reason : ''),
        '',
        'Dates: ' + U.fmtDate(U.dateKey(new Date(challenge.start))) + ' → ' + U.fmtDate(U.dateKey(new Date(challenge.end))),
        'Type: ' + (PH.store.TYPE_LABELS[challenge.type] || challenge.type) + ' · ' + (challenge.term === 'short' ? 'Short-term' : 'Long-term'),
        '',
        challenge.description || '',
      ].join('\n'));
    } catch (error) {
      console.warn('Archive failed', error);
    }
  }

  function endChallenge(challenge, status, reason) {
    challenge.status = status;
    challenge.endedAt = new Date().toISOString();
    challenge.reason = reason || '';
    /* Freeze the names, sections and hours the challenge was scored with, so
       a later rename or delete cannot rewrite its summary. */
    if (PH.summary && !challenge.historySnapshot) challenge.historySnapshot = PH.summary.buildSnapshot(challenge);
    PH.scoring.cacheDay(U.todayKey());
    PH.store.commit();
    archive(challenge);
    PH.ui.toast(challenge.title + ' moved to Challenge history.', 'ok');
  }

  /* -------------------------- category creation ------------------------- */
  function openCategoryCreator(section, onCreated) {
    PH.ui.openModal({
      title: 'New category',
      subtitle: 'Categories group hobbies inside a section and keep their colour everywhere.',
      body:
        '<div class="field"><label for="new-cat-name">Name</label><input class="input" id="new-cat-name" placeholder="Reading, Gym, Piano…" autofocus maxlength="40"></div>' +
        '<div class="form-grid">' +
          '<div class="field"><label for="new-cat-section">Section</label><div class="select-wrap"><select class="select" id="new-cat-section">' +
            PH.store.SECTIONS.map(function (s) { return '<option value="' + s + '"' + (s === (section || 'mind') ? ' selected' : '') + '>' + PH.store.SECTION_LABELS[s] + '</option>'; }).join('') +
          '</select></div></div>' +
          '<div class="field"><label for="new-cat-color">Colour</label><input type="color" id="new-cat-color" value="' + PH.store.CATEGORY_PALETTE[Math.floor(Math.random() * PH.store.CATEGORY_PALETTE.length)] + '"></div>' +
        '</div>',
      actions: [
        { label: 'Cancel', kind: 'ghost' },
        {
          label: 'Create category', kind: 'primary',
          onClick: function (el) {
            const name = el.querySelector('#new-cat-name').value.trim();
            if (!name) { PH.ui.toast('Name the category.', 'err'); return false; }
            const category = {
              id: U.uid('category'),
              name: name,
              section: el.querySelector('#new-cat-section').value,
              color: el.querySelector('#new-cat-color').value,
            };
            PH.state.categories.push(category);
            PH.store.commit();
            if (onCreated) onCreated(category);
          },
        },
      ],
    });
  }

  /* ----------------------------- create/edit ---------------------------- */
  function formHtml(challenge) {
    const editing = !!challenge;
    const c = challenge || {
      title: '', description: '', type: 'habit', term: 'short', weeks: 2,
      start: new Date().toISOString(), rules: [], categoryId: '', coverId: null,
    };
    const selectedDays = durationDays(c);
    const customDuration = selectedDays > 28 || selectedDays % 7 !== 0;
    const startValue = toLocalInput(c.start);
    const endValue = toLocalInput(c.end || endForDuration(new Date(c.start), selectedDays));
    const cover = PH.media.src(c.coverId);
    const coverPosition = normalizeImagePosition(c.coverPosition);
    const categories = PH.state.categories;
    const split = c.splitWeeks === undefined ? (editing ? PH.scoring.splitWeeks(c) : true) : !!c.splitWeeks;
    const lockedEdit = editing && !editable(c);
    return '' +
      '<div id="ch-form">' +
      '<div class="form-grid">' +
        '<div class="field"><label for="ch-title">Title</label><input class="input" id="ch-title" maxlength="80" value="' + U.escapeHTML(c.title) + '" placeholder="Build a better morning routine" autofocus></div>' +
        '<div class="field"><label for="ch-cover">Cover image</label>' +
          '<label class="cover-drop" id="ch-cover-drop" style="min-height:38px">' + (cover ? '<img src="' + cover + '" alt="" style="' + imageStyle(coverPosition) + '">' : '') +
            '<input type="file" id="ch-cover" accept="image/*" class="sr-only"><span class="cd-copy">' + PH.icon('image', 'ico-sm') + (cover ? 'Replace cover' : 'Upload cover') + '</span></label>' +
          '<div id="ch-cover-position">' + imagePositionEditorHtml('edit-cover', cover) + '</div>' +
        '</div>' +
      '</div>' +
      '<div class="field"><label for="ch-desc">Description</label><textarea class="textarea" id="ch-desc" style="min-height:74px" maxlength="500" placeholder="The objective. One or two lines.">' + U.escapeHTML(c.description || '') + '</textarea></div>' +
      '<div class="form-grid">' +
                '<div class="field"><label>Type <span class="tiny muted">· editable before the start</span></label><div class="radio-row" style="grid-template-columns:1fr">' +
          TYPES.map(function (type) {
            return '<label class="radio-card"><input type="radio" name="ch-type" value="' + type.id + '"' + (c.type === type.id ? ' checked' : '') + '><span><strong>' + type.label + '</strong><br><span class="tiny muted">' + type.hint + '</span></span></label>';
          }).join('') +
        '</div></div>' +
        '<div>' +
          '<div class="field"><label>Term <span class="tiny muted">· editable before the start</span></label><div class="radio-row">' +
            '<label class="radio-card"><input type="radio" name="ch-term" value="short"' + (c.term === 'short' ? ' checked' : '') + '>Short-term</label>' +
            '<label class="radio-card"><input type="radio" name="ch-term" value="long"' + (c.term === 'long' ? ' checked' : '') + '>Long-term</label>' +
          '</div></div>' +
          '<div class="form-grid">' +
            '<div class="field"><label for="ch-duration">Duration</label><div class="select-wrap"><select class="select" id="ch-duration">' +
              (c.term === 'long'
                ? [[7, '1 week'], [28, '4 weeks'], [183, '6 months'], [365, '1 year'], [1095, '3 years'], [2190, '6 years']]
                : [[7, '1 week'], [14, '2 weeks'], [21, '3 weeks'], [28, '4 weeks']]
              ).map(function (pair) { const days = pair[0]; return '<option value="' + days + '"' + (!customDuration && selectedDays === days ? ' selected' : '') + '>' + pair[1] + '</option>'; }).join('') +
              '<option value="custom"' + (customDuration ? ' selected' : '') + '>Custom days</option>' +
            '</select></div><input class="input mt-2" type="number" id="ch-custom-days" min="7" max="' + maxDurationFor(c.term) + '" step="1" value="' + (customDuration ? selectedDays : 30) + '"' + (customDuration ? '' : ' hidden') + ' aria-label="Custom duration in days"><span class="hint">Choose 7 to ' + maxDurationFor(c.term) + ' days' + (c.term === 'long' ? ' — up to six years' : '') + '. Weeks are counted in groups of seven.</span></div>' +
          '</div>' +
        '</div>' +
      '</div>' +
      '<div class="field"' + (weeksForDuration(selectedDays) < 2 ? ' hidden' : '') + ' id="ch-split-field">' +
        '<label class="check-row"><input type="checkbox" id="ch-split"' + (split ? ' checked' : '') + '>' +
          '<span>Separate challenge to weeks</span></label>' +
        '<span class="hint">On: each week has its own tasks. Off: one task list runs for the whole challenge.</span>' +
      '</div>' +
      '<div class="form-grid">' +
        '<div class="field"><label for="ch-start">Starts</label><input class="input" type="datetime-local" id="ch-start" value="' + startValue + '"></div>' +
        '<div class="field"><label for="ch-end">Ends</label><input class="input" type="datetime-local" id="ch-end" value="' + endValue + '"><span class="hint">Calculated from the selected number of days.</span></div>' +
      '</div>' +
      '<div id="ch-limit"></div>' +
      '</div>' +
      '<div id="ch-extra"></div>';
  }

  /* ------------------------------- the wizard ------------------------------- */
  function openWizard() {
    let step = 1;
    const draft = { title: '', description: '', coverId: null, coverPosition: { x: 50, y: 50 }, type: '', term: '', durationDays: 14, customDuration: false, splitWeeks: true, start: new Date() };
    const modal = PH.ui.openModal({
      title: 'Start a challenge',
      subtitle: 'Three steps: basics, type, schedule. Nothing is saved until you press Start challenge.',
      size: 'wide',
      body: '<div id="wiz"></div>',
      actions: [{ label: 'Cancel', kind: 'ghost' }],
      onMount: function (el) { paint(el); },
    });

    function endValue() {
      return endForDuration(draft.start, draft.durationDays);
    }

    function limitNote(term) {
      const limit = limitFor(term);
      if (!limit.blocked) return '';
      return '<div class="limit-note">' + PH.icon('warning') + '<div><strong>' + U.escapeHTML(limit.reason) + '</strong><br>' +
        'Complete or archive it to start another. Finished challenges do not use a slot.</div></div>';
    }

    function paint(el) {
      const body = el.querySelector('#wiz');
      const steps = ['Basics', 'Type', 'Schedule'];
      let html = '<div class="wiz-steps">' + steps.map(function (label, i) {
        return '<span class="' + (step === i + 1 ? 'on' : (step > i + 1 ? 'done' : '')) + '">' + (i + 1) + ' ' + label + '</span>';
      }).join('') + '</div>';

      if (step === 1) {
        const cover = PH.media.src(draft.coverId);
        html += '<div class="field"><label for="wz-title">Title</label><input class="input" id="wz-title" maxlength="60" value="' + U.escapeHTML(draft.title) + '" placeholder="Build a better morning" autofocus></div>' +
          '<div class="field"><label for="wz-desc">Description <span class="tiny muted">· optional</span></label><textarea class="textarea" id="wz-desc" maxlength="200" style="min-height:70px">' + U.escapeHTML(draft.description) + '</textarea></div>' +
          '<div class="field"><label for="wz-cover">Cover image <span class="tiny muted">· optional</span></label>' +
            '<label class="cover-drop" id="wz-cover-drop">' + (cover ? '<img src="' + cover + '" alt="" style="' + imageStyle(draft.coverPosition) + '">' : '') +
              '<input type="file" id="wz-cover" accept="image/*" class="sr-only"><span class="cd-copy">' + PH.icon('image', 'ico-sm') + (cover ? 'Replace cover' : 'Upload cover') + '</span></label>' +
            imagePositionEditorHtml('wizard-cover', cover) +
            '<span class="hint">Skip it and PolyHex uses a neutral cover.</span></div>';
      } else if (step === 2) {
        html += '<div class="type-grid">' + TYPES.map(function (type) {
          return '<button type="button" class="type-card ' + (draft.type === type.id ? 'on' : '') + '" data-pick-type="' + type.id + '">' +
            PH.icon(TYPE_ICONS[type.id]) + '<strong>' + type.label + '</strong><span>' + type.hint + '</span></button>';
        }).join('') + '</div>';
      } else if (step === 3) {
        const shortBlocked = limitFor('short').blocked;
        const longBlocked = limitFor('long').blocked;
        html += '<div class="field"><label>Term</label><div class="radio-row">' +
            '<button type="button" class="type-card sm ' + (draft.term === 'short' ? 'on' : '') + '" data-pick-term="short"' + (shortBlocked ? ' disabled' : '') + '><strong>Short-term</strong><span>Your main focus. Scored every day. One at a time.</span></button>' +
            '<button type="button" class="type-card sm ' + (draft.term === 'long' ? 'on' : '') + '" data-pick-term="long"' + (longBlocked ? ' disabled' : '') + '><strong>Long-term</strong><span>Runs alongside. Scored when you act. Up to two.</span></button>' +
          '</div><span class="hint">Short-term ' + activeForSlots().filter(function (c) { return c.term === 'short'; }).length + '/1 · Long-term ' + activeForSlots().filter(function (c) { return c.term === 'long'; }).length + '/2</span></div>' +
          '<div class="field"><label>Duration</label><div class="hours-row">' +
            (draft.term === 'long'
              ? [[7, '1 week'], [28, '4 weeks'], [183, '6 months'], [365, '1 year'], [1095, '3 years'], [2190, '6 years']]
              : [[7, '1 week'], [14, '2 weeks'], [21, '3 weeks'], [28, '4 weeks']]
            ).map(function (pair) {
              const days = pair[0];
              return '<button type="button" class="chip-btn ' + (!draft.customDuration && draft.durationDays === days ? 'on' : '') + '" data-pick-duration="' + days + '">' + pair[1] + '</button>';
            }).join('') +
            '<button type="button" class="chip-btn ' + (draft.customDuration ? 'on' : '') + '" data-pick-custom-duration>Custom days</button>' +
          '</div>' +
          (draft.customDuration ? '<div class="field mt-2"><label for="wz-duration-days">Challenge days</label><input class="input" type="number" id="wz-duration-days" min="7" max="' + maxDurationFor(draft.term) + '" step="1" value="' + draft.durationDays + '"><span class="hint">Choose 7 to ' + maxDurationFor(draft.term) + ' days' + (draft.term === 'long' ? ' — up to six years.' : '.') + '</span></div>' : '') +
          '</div>' +
          (weeksForDuration(draft.durationDays) > 1
            ? '<div class="field"><label class="check-row"><input type="checkbox" id="wz-split"' + (draft.splitWeeks !== false ? ' checked' : '') + '><span>Separate challenge to weeks</span></label>' +
              '<span class="hint">On: each week has its own tasks, and a week selector appears. Off: one task list runs for the whole challenge.</span></div>'
            : '') +
          '<div class="form-grid"><div class="field"><label for="wz-start">Starts</label><input class="input" type="datetime-local" id="wz-start" value="' + toLocalInput(draft.start) + '"></div>' +
          '<div class="field"><label>Ends</label><div class="chip end-chip">' + U.fmtDate(U.dateKey(endValue()), 'long') + '</div><span class="hint">' + draft.durationDays + ' days across ' + weeksForDuration(draft.durationDays) + ' week' + (weeksForDuration(draft.durationDays) === 1 ? '' : 's') + '.</span></div></div>' +
          (draft.term ? limitNote(draft.term) : '');
      } else {
        html += '<div class="wiz-summary"><div class="kv"><span>Title</span><b>' + U.escapeHTML(draft.title) + '</b></div>' +
          '<div class="kv"><span>Type</span><b>' + (TYPES.find(function (t) { return t.id === draft.type; }) || {}).label + '</b></div>' +
          '<div class="kv"><span>Term</span><b>' + (draft.term === 'short' ? 'Short-term' : 'Long-term') + '</b></div>' +
          '<div class="kv"><span>Duration</span><b>' + draft.durationDays + ' days · ' + weeksForDuration(draft.durationDays) + ' weeks</b></div>' +
          '<div class="kv"><span>Starts</span><b>' + U.fmtDate(U.dateKey(draft.start), 'long') + '</b></div>' +
          '<div class="kv"><span>Ends</span><b>' + U.fmtDate(U.dateKey(endValue()), 'long') + '</b></div></div>' +
          '<p class="tiny muted mt-3">Habits are added inside the challenge, each with its hobby and hours.</p>';
      }

      html += '<div class="wiz-nav"><button type="button" class="btn ghost" data-wiz-back' + (step === 1 ? ' disabled' : '') + '>Back</button>' +
        (step < 4 ? '<button type="button" class="btn primary" data-wiz-next>Next</button>' : '<button type="button" class="btn primary" data-wiz-start>Start challenge</button>') + '</div>';
      body.innerHTML = html;

      bindImagePositionEditor(body, 'wizard-cover', function () { return PH.media.src(draft.coverId); }, function () { return draft.coverPosition; }, coverAspectRatio(), function (position) { draft.coverPosition = position; });
      const titleInput = body.querySelector('#wz-title');
      if (titleInput) titleInput.oninput = function () { draft.title = titleInput.value; };
      const descInput = body.querySelector('#wz-desc');
      if (descInput) descInput.oninput = function () { draft.description = descInput.value; };
      const coverInput = body.querySelector('#wz-cover');
      if (coverInput) coverInput.onchange = async function () {
        const file = coverInput.files[0];
        if (!file) return;
        const media = await PH.media.put(file);
        draft.coverId = media.id;
        draft.coverPosition = { x: 50, y: 50 };
        paint(el);
      };
      body.querySelectorAll('[data-pick-type]').forEach(function (btn) {
        btn.onclick = function () { draft.type = btn.dataset.pickType; paint(el); };
      });
      body.querySelectorAll('[data-pick-term]').forEach(function (btn) {
        btn.onclick = function () { draft.term = btn.dataset.pickTerm; paint(el); };
      });
      body.querySelectorAll('[data-pick-duration]').forEach(function (btn) {
        btn.onclick = function () { draft.durationDays = Number(btn.dataset.pickDuration); draft.customDuration = false; paint(el); };
      });
      const customDurationButton = body.querySelector('[data-pick-custom-duration]');
      if (customDurationButton) customDurationButton.onclick = function () { draft.customDuration = true; paint(el); };
      const durationInput = body.querySelector('#wz-duration-days');
      if (durationInput) durationInput.onchange = function () {
        draft.durationDays = Number(durationInput.value);
        if (Number.isInteger(draft.durationDays) && draft.durationDays >= MIN_DURATION_DAYS && draft.durationDays <= maxDurationFor(draft.term)) paint(el);
      };
      const splitInput = body.querySelector('#wz-split');
      if (splitInput) splitInput.onchange = function () { draft.splitWeeks = splitInput.checked; };
      const startInput = body.querySelector('#wz-start');
      if (startInput) startInput.onchange = function () {
        const value = new Date(startInput.value);
        if (!isNaN(value)) { draft.start = value; paint(el); }
      };
      body.querySelector('[data-wiz-back]').onclick = function () { if (step > 1) { step -= 1; paint(el); } };
      const next = body.querySelector('[data-wiz-next]');
      if (next) next.onclick = function () {
        if (step === 1 && !draft.title.trim()) { PH.ui.toast('Give the challenge a title.', 'err'); return; }
        if (step === 2 && !draft.type) { PH.ui.toast('Pick one of the four types.', 'err'); return; }
        if (step === 3) {
          if (!draft.term) { PH.ui.toast('Pick short-term or long-term.', 'err'); return; }
          if (!Number.isInteger(draft.durationDays) || draft.durationDays < MIN_DURATION_DAYS || draft.durationDays > maxDurationFor(draft.term)) { PH.ui.toast('Duration must be between 7 and ' + maxDurationFor(draft.term) + ' days.', 'err'); return; }
          if (limitFor(draft.term).blocked) { PH.ui.toast(limitFor(draft.term).reason, 'err'); return; }
        }
        step += 1;
        paint(el);
      };
      const startBtn = body.querySelector('[data-wiz-start]');
      if (startBtn) startBtn.onclick = guard(function () {
        if (!PH.storage.state().ready) { PH.settings.openSettings(); return; }
        if (limitFor(draft.term).blocked) { PH.ui.toast(limitFor(draft.term).reason, 'err'); return; }
        const record = {
          id: U.uid('challenge'),
          title: draft.title.trim(),
          description: draft.description.trim(),
          type: draft.type,
          term: draft.term,
          weeks: weeksForDuration(draft.durationDays),
          durationDays: draft.durationDays,
          splitWeeks: draft.splitWeeks !== false,
          start: draft.start.toISOString(),
          end: endValue().toISOString(),
          categoryId: null,
          section: null,
          coverId: draft.coverId,
          coverPosition: draft.coverPosition,
          status: draft.start.getTime() > Date.now() ? 'scheduled' : 'active',
          createdAt: new Date().toISOString(),
          rules: [],
          days: {},
          weekPlans: {},
          checks: {},
          exempted: {},
          bucket: [],
          skills: [],
          progress: [],
        };
        for (let w = 1; w <= record.weeks; w++) record.weekPlans[w] = [];
        PH.state.challenges.push(record);
        PH.store.addInteraction(2);
        PH.store.commit();
        modal.close();
        PH.ui.toast('Challenge started. Week 1 begins now.', 'ok');
        PH.go('challenge/' + record.id);
      });
    }
  }

  /* A locked challenge shows what it is and how to move it forward. Its plan is
     no longer editable, but pausing, archiving and deleting stay available —
     they are how a mistaken challenge is closed, not edits to its content. */
  function lockedBody(challenge) {
    return '<div class="limit-note">' + PH.icon('lock') +
        '<div><strong>This challenge has started, so its plan is locked.</strong><br>' +
        'You can still record progress in the tracker, pause it, archive it or delete it. ' +
        'Edit was available until ' + U.fmtDate(U.dateKey(new Date(challenge.start)), 'month-day-year') + '.</div></div>' +
      '<div class="kv"><span>Title</span><b>' + U.escapeHTML(challenge.title) + '</b></div>' +
      '<div class="kv"><span>Type</span><b>' + PH.store.TYPE_LABELS[challenge.type] + '</b></div>' +
      '<div class="kv"><span>Term</span><b>' + (challenge.term === 'short' ? 'Short-term' : 'Long-term') + '</b></div>' +
      '<div class="kv"><span>Dates</span><b>' + U.fmtDate(U.dateKey(new Date(challenge.start)), 'month-day-year') + ' → ' + U.fmtDate(U.dateKey(new Date(challenge.end)), 'month-day-year') + '</b></div>' +
      (showsWeeks(challenge) ? '<div class="kv"><span>Weeks</span><b>' + challenge.weeks + '</b></div>' : '') +
      '<div class="kv"><span>Status</span><b>' + statusOf(challenge).replace(/^./, function (m) { return m.toUpperCase(); }) + '</b></div>';
  }

  function openEditor(challenge) {
    if (!challenge) return openWizard();
    const editing = !!challenge;
    const locked = !editable(challenge);
    let coverPosition = normalizeImagePosition(challenge.coverPosition);
    const modal = PH.ui.openModal({
      title: locked ? 'Challenge locked' : 'Edit challenge',
      subtitle: locked
        ? 'It started already. Progress lives in the tracker.'
        : 'Change the plan, pause it, or close it out below.',
      size: 'wide',
      body: locked ? lockedBody(challenge) : formHtml(challenge),
      dangerZone: editing
        ? '<button type="button" class="btn sm outline" id="ch-pause">' + (challenge.status === 'paused' ? 'Resume' : 'Pause') + '</button>' +
          '<button type="button" class="btn sm outline" id="ch-archive">Archive</button>' +
          '<button type="button" class="btn sm danger" id="ch-delete">Delete</button>'
        : '',
      actions: locked
        ? [{ label: 'Close', kind: 'ghost' }]
        : [
          { label: 'Cancel', kind: 'ghost' },
          { label: editing ? 'Save changes' : 'Create challenge', kind: 'primary', keepOpen: true, onClick: function (el) { return submit(el); } },
        ],
      onMount: function (el) {
        if (locked) { bindLockedActions(el); return; }
        const start = el.querySelector('#ch-start');
        const end = el.querySelector('#ch-end');
        const duration = el.querySelector('#ch-duration');
        const customDays = el.querySelector('#ch-custom-days');
        const selectedDuration = function () { return duration.value === 'custom' ? Number(customDays.value) : Number(duration.value); };
        const splitField = el.querySelector('#ch-split-field');
        const recompute = function () {
          const value = new Date(start.value);
          const days = selectedDuration();
          customDays.hidden = duration.value !== 'custom';
          /* A one-week challenge has nothing to separate, so the toggle is hidden. */
          if (splitField) splitField.hidden = !(Number.isInteger(days) && weeksForDuration(days) > 1);
          if (isNaN(value) || !Number.isInteger(days) || days < MIN_DURATION_DAYS || days > maxDurationFor(c.term)) return;
          end.value = toLocalInput(endForDuration(value, days));
        };
        start.addEventListener('change', recompute);
        duration.addEventListener('change', recompute);
        customDays.addEventListener('change', recompute);
        const coverInput = el.querySelector('#ch-cover');
        const getCoverSrc = function () { return PH.media.src(el.dataset.coverId || challenge.coverId); };
        bindImagePositionEditor(el, 'edit-cover', getCoverSrc, function () { return coverPosition; }, coverAspectRatio(), function (position) { coverPosition = position; });
        coverInput.addEventListener('change', async function () {
          const file = coverInput.files[0];
          if (!file) return;
          const media = await PH.media.put(file);
          el.dataset.coverId = media.id;
          coverPosition = { x: 50, y: 50 };
          const drop = el.querySelector('#ch-cover-drop');
          drop.innerHTML = '<img src="' + media.dataUrl + '" alt="" style="' + imageStyle(coverPosition) + '"><span class="cd-copy">' + PH.icon('image', 'ico-sm') + 'Replace cover</span>';
          drop.appendChild(coverInput);
          coverInput.value = '';
          el.querySelector('#ch-cover-position').innerHTML = imagePositionEditorHtml('edit-cover', media.dataUrl, coverPosition);
          bindImagePositionEditor(el, 'edit-cover', getCoverSrc, function () { return coverPosition; }, coverAspectRatio(), function (position) { coverPosition = position; });
        });

        el.querySelectorAll('input[name="ch-term"]').forEach(function (input) { input.addEventListener('change', function () { refreshLimit(el); }); });

        if (editing) {
          el.querySelector('#ch-pause').onclick = function () {
            if (!PH.storage.state().ready) { PH.settings.openSettings(); return; }
            challenge.status = challenge.status === 'paused' ? 'active' : 'paused';
            PH.store.commit();
            modal.close();
            PH.refresh();
            PH.ui.toast(challenge.status === 'paused' ? 'Challenge paused — its slot is kept.' : 'Challenge resumed.', 'ok');
          };
          el.querySelector('#ch-archive').onclick = async function () {
            if (!PH.storage.state().ready) { PH.settings.openSettings(); return; }
            if (!(await PH.ui.confirm({ title: 'Archive this challenge?', message: 'It moves to Challenge history and frees its slot.', confirmLabel: 'Archive' }))) return;
            endChallenge(challenge, 'archived', 'Archived by the user');
            modal.close();
            PH.refresh();
          };
          el.querySelector('#ch-delete').onclick = async function () {
            if (!PH.storage.state().ready) { PH.settings.openSettings(); return; }
            if (!(await PH.ui.confirm({ title: 'Delete this challenge?', message: 'Its tracker data is removed. This cannot be undone.', confirmLabel: 'Delete', danger: true }))) return;
            PH.state.challenges = PH.state.challenges.filter(function (c) { return c.id !== challenge.id; });
            PH.store.commit();
            modal.close();
            if (location.hash.indexOf('challenge/') !== -1) PH.go('challenges'); else PH.refresh();
          };
        }
        refreshLimit(el);
      },
    });

    function bindLockedActions(el) {
      const pause = el.querySelector('#ch-pause');
      if (pause) pause.onclick = function () {
        if (!PH.storage.state().ready) { PH.settings.openSettings(); return; }
        challenge.status = challenge.status === 'paused' ? 'active' : 'paused';
        PH.store.commit();
        modal.close();
        PH.refresh();
        PH.ui.toast(challenge.status === 'paused' ? 'Challenge paused — its slot is kept.' : 'Challenge resumed.', 'ok');
      };
      const archiveBtn = el.querySelector('#ch-archive');
      if (archiveBtn) archiveBtn.onclick = async function () {
        if (!PH.storage.state().ready) { PH.settings.openSettings(); return; }
        if (!(await PH.ui.confirm({ title: 'Archive this challenge?', message: 'It moves to Challenge history and frees its slot.', confirmLabel: 'Archive' }))) return;
        endChallenge(challenge, 'archived', 'Archived by the user');
        modal.close();
        PH.refresh();
      };
      const del = el.querySelector('#ch-delete');
      if (del) del.onclick = async function () {
        if (!PH.storage.state().ready) { PH.settings.openSettings(); return; }
        if (!(await PH.ui.confirm({ title: 'Delete this challenge?', message: 'Its tracker data is removed. This cannot be undone.', confirmLabel: 'Delete', danger: true }))) return;
        PH.state.challenges = PH.state.challenges.filter(function (c) { return c.id !== challenge.id; });
        PH.store.commit();
        modal.close();
        if (location.hash.indexOf('challenge/') !== -1) PH.go('challenges'); else PH.refresh();
      };
    }

    function refreshLimit(el) {
      const term = (el.querySelector('input[name="ch-term"]:checked') || {}).value || 'short';
      const limit = limitFor(term);
      const editingSelf = editing && activeForSlots().some(function (c) { return c.id === challenge.id; });
      const wrapper = el.querySelector('#ch-limit');
      const saveBtn = el.querySelector('[data-action="1"]');
      let blocked = limit.blocked && !editingSelf && !editing;
      if (editing) blocked = false;
      if (!limit.blocked) {
        wrapper.innerHTML = '';
        saveBtn.disabled = false;
        return;
      }
      const conflicts = limit.blocked ? limit.conflicts.filter(function (c) { return !editing || c.id !== challenge.id; }) : [];
      wrapper.innerHTML = '<div class="limit-note">' + PH.icon('warning') +
        '<div><strong>' + U.escapeHTML(limit.reason) + '</strong><br>Finish, archive or replace one first. Completed, failed and archived challenges do not use a slot.' +
        '<div class="flex wrap mt-2">' + conflicts.map(function (c) {
          return '<span class="badge">' + U.escapeHTML(c.title) + '</span>';
        }).join('') + '</div>' +
        (conflicts.length ? '<div class="flex wrap mt-2" data-conflict-actions>' + conflicts.map(function (c) {
          return '<button type="button" class="btn sm outline" data-archive-conflict="' + c.id + '">Archive “' + U.escapeHTML(c.title.slice(0, 22)) + '”</button>';
        }).join('') + '</div>' : '') +
        '</div></div>';
      saveBtn.disabled = blocked && conflicts.length > 0;
      wrapper.querySelectorAll('[data-archive-conflict]').forEach(function (btn) {
        btn.onclick = async function () {
          const target = PH.store.challengeById(btn.dataset.archiveConflict);
          if (!target) return;
          if (!(await PH.ui.confirm({ title: 'Archive this challenge?', message: 'It moves to history and frees its slot.', confirmLabel: 'Archive' }))) return;
          endChallenge(target, 'archived', 'Archived to make room for a new challenge');
          refreshLimit(el);
        };
      });
    }

    /* Turning the split off keeps week 1's tasks as the single list; tasks that
       lived in the other weeks go away after the user agrees. Turning it on
       keeps week 1 and leaves the other weeks empty. */
    async function applySplit(challenge, isEditing, split) {
      if (!isEditing) return;
      const plans = challenge.weekPlans || {};
      if (split) { challenge.splitWeeks = true; return; }
      if (!PH.scoring.splitWeeks(challenge)) { challenge.splitWeeks = false; return; }
      const extraWeeks = Object.keys(plans).filter(function (week) {
        return Number(week) > 1 && (plans[week] || []).length > 0;
      });
      if (!extraWeeks.length) { challenge.splitWeeks = false; return; }
      const ok = await PH.ui.confirm({
        title: 'Use one task list?',
        message: 'Turning this off uses one task list for the whole challenge. Tasks added separately for the other weeks will be removed.',
        confirmLabel: 'Use one list', danger: true,
      });
      if (!ok) return;
      extraWeeks.forEach(function (week) {
        plans[week] = [];
        Object.keys(challenge.checks || {}).forEach(function (key) {
          if (key.indexOf(week + ':') === 0) delete challenge.checks[key];
        });
        Object.keys(challenge.exempted || {}).forEach(function (key) {
          if (key.indexOf(week + ':') === 0) delete challenge.exempted[key];
        });
      });
      challenge.splitWeeks = false;
    }

    async function submit(el) {
      if (!PH.storage.state().ready) { PH.settings.openSettings(); return false; }
      const title = el.querySelector('#ch-title').value.trim();
      const description = el.querySelector('#ch-desc').value.trim();
      const type = (el.querySelector('input[name="ch-type"]:checked') || {}).value;
      const term = (el.querySelector('input[name="ch-term"]:checked') || {}).value;
      const durationControl = el.querySelector('#ch-duration');
      const customDays = el.querySelector('#ch-custom-days');
      const requestedDays = durationControl.value === 'custom' ? Number(customDays.value) : Number(durationControl.value);
      const weeks = weeksForDuration(requestedDays);
      const startValue = el.querySelector('#ch-start').value;
      const endValue = el.querySelector('#ch-end').value;
      if (!title) { PH.ui.toast('Give the challenge a title.', 'err'); return false; }
      if (!startValue || !endValue) { PH.ui.toast('Set the start and end date.', 'err'); return false; }
      const start = new Date(startValue);
      const end = new Date(endValue);
      if (isNaN(start) || isNaN(end)) { PH.ui.toast('Those dates are not valid.', 'err'); return false; }
      if (!Number.isInteger(requestedDays) || requestedDays < MIN_DURATION_DAYS || requestedDays > maxDurationFor(term)) { PH.ui.toast('Duration must be between 7 and ' + maxDurationFor(term) + ' days.', 'err'); return false; }
      if (end <= start) { PH.ui.toast('The end must come after the start.', 'err'); return false; }
      const actualDays = U.daysBetween(U.dateKey(start), U.dateKey(end)) + 1;
      const untouchedLegacyDates = editing && !challenge.durationDays && Number(challenge.weeks) === weeks &&
        startValue === toLocalInput(challenge.start) && endValue === toLocalInput(challenge.end);
      if (!untouchedLegacyDates && actualDays !== requestedDays) { PH.ui.toast('The end date must match the selected duration.', 'err'); return false; }
      /* Changing the range can change the term, so the slots are checked again. */
      const limit = limitFor(term);
      const others = limit.conflicts.filter(function (other) { return !editing || other.id !== challenge.id; });
      if (limit.blocked && !editing) { refreshLimit(el); PH.ui.toast(limit.reason, 'err'); return false; }
      if (editing && others.length >= (term === 'short' ? 1 : 2)) {
        PH.ui.toast(limit.reason, 'err');
        return false;
      }

      /* The state is checked again at save: a challenge can start while its
         edit screen is open. */
      if (editing && !editable(challenge)) {
        modal.close();
        PH.refresh();
        PH.ui.toast('This challenge started while you were editing, so it is locked now.', 'err');
        return false;
      }
      const splitInput = el.querySelector('#ch-split');
      const split = splitInput ? splitInput.checked : true;
      await applySplit(challenge, editing, split);

      /* A new type starts with a clean tracker, so the old one's data cannot
         leak into it. */
      const typeChanged = editing && type && type !== challenge.type;
      if (typeChanged) {
        const ok = await PH.ui.confirm({
          title: 'Change the challenge type?',
          message: 'The current tracker data is removed: its habits, items, skills or progress. This cannot be undone.',
          confirmLabel: 'Change type', danger: true,
        });
        if (!ok) return false;
        challenge.weekPlans = {};
        for (let w = 1; w <= weeks; w++) challenge.weekPlans[w] = [];
        challenge.checks = {};
        challenge.exempted = {};
        challenge.bucket = [];
        challenge.skills = [];
        challenge.progress = [];
      }

      if (editing) {
        Object.assign(challenge, {
          title: title, description: description, weeks: weeks,
          type: type || challenge.type, term: term || challenge.term,
          start: start.toISOString(), end: end.toISOString(),
          splitWeeks: split,
          coverId: el.dataset.coverId !== undefined ? el.dataset.coverId : challenge.coverId,
          coverPosition: coverPosition,
        });
        challenge.status = startsInFuture(challenge) ? 'scheduled' : statusOf(challenge);
        if (!untouchedLegacyDates) challenge.durationDays = requestedDays;
        PH.store.commit();
        modal.close();
        PH.refresh();
        PH.ui.toast('Challenge updated', 'ok');
        return true;
      }

      const challengeRecord = {
        id: U.uid('challenge'),
        title: title,
        description: description,
        type: type,
        term: term,
        weeks: weeks,
        durationDays: requestedDays,
        splitWeeks: split,
        start: start.toISOString(),
        end: end.toISOString(),
        categoryId: null,
        section: null,
        coverId: el.dataset.coverId || null,
        status: start.getTime() > Date.now() ? 'scheduled' : 'active',
        createdAt: new Date().toISOString(),
        rules: [],
        days: {},
        weekPlans: {},
        checks: {},
        bucket: [],
        skills: [],
        progress: [],
      };
      for (let w = 1; w <= challengeRecord.weeks; w++) challengeRecord.weekPlans[w] = [];
      PH.state.challenges.push(challengeRecord);
      PH.store.addInteraction(2);
      PH.store.commit();
      modal.close();
      PH.go('challenge/' + challengeRecord.id);
      PH.ui.toast('Challenge started. Week 1 begins now.', 'ok');
      return true;
    }
    return modal;
  }

  /* -------------------------------- routines ------------------------------- */
  /* Every habit a challenge already holds, one row per name, so a routine can
     start from it instead of retyping the name, section and hobby. */
  function habitLibrary() {
    const map = new Map();
    (PH.state.challenges || []).forEach(function (challenge) {
      Object.keys(challenge.weekPlans || {}).forEach(function (week) {
        (challenge.weekPlans[week] || []).forEach(function (habit) {
          const key = String(habit.name || '').toLowerCase();
          if (!key || map.has(key)) return;
          map.set(key, {
            name: habit.name,
            section: habit.section || challenge.section || 'mind',
            categoryId: habit.categoryId || null,
            hours: habit.hours || 0,
          });
        });
      });
    });
    return Array.from(map.values()).sort(function (a, b) { return a.name.localeCompare(b.name); });
  }

  function openRoutineModal(routine) {
    const editing = !!routine;
    const categories = PH.state.categories;
    const habits = habitLibrary();
    /* The same shape as the challenge habit picker: a hobby first, then the
       habits that hobby already holds. A routine is one habit, so ticking a row
       fills the fields below instead of keeping a selection to add later. */
    let hobbyId = routine && routine.categoryId ? routine.categoryId : ((categories[0] || {}).id || null);
    let picked = editing ? routine.name : '';
    PH.ui.openModal({
      title: editing ? 'Edit daily routine' : 'Add a daily routine',
      subtitle: 'A hobby you do on chosen days, outside any challenge. Routines feed the streak, the calendar and the score.',
      body:
        '<div id="rt-picker"></div>' +
        '<div class="field"><label for="rt-name">Name</label><input class="input" id="rt-name" value="' + U.escapeHTML(editing ? routine.name : '') + '" placeholder="Evening walk" autofocus maxlength="60"></div>' +
        '<div class="form-grid">' +
          '<div class="field"><label for="rt-section">Section</label><div class="select-wrap"><select class="select" id="rt-section">' +
            PH.store.SECTIONS.map(function (s) { return '<option value="' + s + '"' + (editing && routine.section === s ? ' selected' : '') + '>' + PH.store.SECTION_LABELS[s] + '</option>'; }).join('') +
          '</select></div></div>' +
          '<div class="field"><label for="rt-category">Category</label><div class="select-wrap"><select class="select" id="rt-category">' +
            '<option value="">None yet</option>' +
            categories.map(function (cat) { return '<option value="' + cat.id + '"' + (editing && routine.categoryId === cat.id ? ' selected' : '') + '>' + U.escapeHTML(cat.name) + '</option>'; }).join('') +
          '</select></div></div>' +
        '</div>' +
        '<div class="field"><label for="rt-hours">Hours per time</label>' +
          '<input class="input" id="rt-hours" type="number" min="0.1" step="0.1" value="' + (editing ? (Number(routine.hours) || 1) : 1) + '">' +
          '<span class="hint">The time one tick is worth in Analysis.</span></div>' +
        '<div class="field"><label>Repeat</label>' +
          '<div class="flex wrap" style="gap:4px" id="rt-days">' +
            '<label class="check" style="padding:6px 8px"><input type="checkbox" data-all-days><span class="box">' + PH.icon('check') + '</span><span>Every day</span></label>' +
            DOW_LABELS.map(function (label, index) {
              const dow = DOW_MON[index];
              const checked = editing ? !!(routine.days && routine.days.indexOf(dow) !== -1) : true;
              return '<label class="check" style="padding:6px 8px"><input type="checkbox" data-day="' + dow + '"' + (checked ? ' checked' : '') + '><span class="box">' + PH.icon('check') + '</span><span>' + label + '</span></label>';
            }).join('') +
          '</div></div>' +
        (editing ? '' : '<div id="rt-existing"></div>'),
      dangerZone: editing ? '<button type="button" class="btn sm danger" id="rt-delete">Delete routine</button>' : '',
      actions: [
        { label: 'Cancel', kind: 'ghost' },
        { label: editing ? 'Save routine' : 'Add routine', kind: 'primary', onClick: function (el) { return submit(el); } },
      ],
      onMount: function (el) {
        paintPicker(el);
        const all = el.querySelector('[data-all-days]');
        const boxes = Array.from(el.querySelectorAll('[data-day]'));
        const syncAll = function () { all.checked = boxes.every(function (b) { return b.checked; }); };
        all.checked = !editing || boxes.every(function (b) { return b.checked; });
        all.addEventListener('change', function () { boxes.forEach(function (b) { b.checked = all.checked; }); });
        boxes.forEach(function (b) { b.addEventListener('change', syncAll); });
        if (editing) {
          el.querySelector('#rt-delete').onclick = async function () {
            if (!PH.storage.state().ready) { PH.settings.openSettings(); return; }
            if (!(await PH.ui.confirm({ title: 'Delete this routine?', message: 'Its ticks stay in the calendar history.', confirmLabel: 'Delete', danger: true }))) return;
            PH.state.routines = PH.state.routines.filter(function (r) { return r.id !== routine.id; });
            PH.store.commit();
            PH.ui.closeAllModals();
            PH.refresh();
          };
        } else {
          const existing = PH.state.routines;
          el.querySelector('#rt-existing').innerHTML = existing.length
            ? '<div class="field"><label>Your routines</label><div class="routine-list">' + existing.map(function (r) {
                return '<div class="routine-item"><span class="rlabel">' + U.escapeHTML(r.name) + '</span><span class="rsection">' + PH.store.SECTION_LABELS[r.section] + '</span>' +
                  '<button type="button" class="routine-edit" data-edit-routine="' + r.id + '" aria-label="Edit ' + U.escapeHTML(r.name) + '">' + PH.icon('pencil', 'ico-sm') + '</button>' +
                  '<button type="button" class="routine-edit" data-del-routine="' + r.id + '" aria-label="Delete ' + U.escapeHTML(r.name) + '">' + PH.icon('trash', 'ico-sm') + '</button></div>';
              }).join('') + '</div></div>'
            : '';
          el.querySelectorAll('[data-edit-routine]').forEach(function (btn) {
            btn.onclick = function () { const r = PH.state.routines.find(function (x) { return x.id === btn.dataset.editRoutine; }); PH.ui.closeAllModals(); openRoutineModal(r); };
          });
          el.querySelectorAll('[data-del-routine]').forEach(function (btn) {
            btn.onclick = async function () {
              if (!PH.storage.state().ready) { PH.settings.openSettings(); return; }
              if (!(await PH.ui.confirm({ title: 'Delete routine?', message: 'Past ticks stay in the calendar.', confirmLabel: 'Delete', danger: true }))) return;
              PH.state.routines = PH.state.routines.filter(function (r) { return r.id !== btn.dataset.delRoutine; });
              PH.store.commit();
              PH.ui.closeAllModals();
              PH.refresh();
            };
          });
        }
      },
    });

    /* Hobby chips, then the habits that hobby already holds — the challenge
       picker’s layout, with one habit chosen at a time. */
    function paintPicker(el) {
      const box = el.querySelector('#rt-picker');
      if (!box) return;
      const list = PH.state.categories || [];
      if (!hobbyId && list.length) hobbyId = list[0].id;
      const hobby = PH.store.categoryById(hobbyId);
      const inHobby = habits.filter(function (h) { return h.categoryId === hobbyId; });
      box.innerHTML =
        '<div class="field"><label>Hobby</label>' +
          (list.length
            ? '<div class="hobby-picker">' + list.map(function (cat) {
                return '<button type="button" class="hobby-chip ' + (cat.id === hobbyId ? 'on' : '') + '" data-pick-hobby="' + cat.id + '">' + hobbyDot(cat.section) + U.escapeHTML(cat.name) + '</button>';
              }).join('') + '</div>'
            : '<p class="tiny muted">No hobbies yet. Create the first one.</p>') +
          '<button type="button" class="link-btn mt-2" data-new-hobby>' + PH.icon('plus', 'ico-sm') + 'New hobby</button>' +
          '<div id="rt-new-hobby" hidden class="subform">' +
            '<div class="form-grid">' +
              '<div class="field"><label for="rt-hobby-name">Hobby name</label><input class="input" id="rt-hobby-name" placeholder="Piano" maxlength="32"></div>' +
              '<div class="field"><label for="rt-hobby-section">Section</label><div class="select-wrap"><select class="select" id="rt-hobby-section">' +
                PH.store.SECTIONS.map(function (s) { return '<option value="' + s + '">' + PH.store.SECTION_LABELS[s] + '</option>'; }).join('') +
              '</select></div></div>' +
            '</div>' +
            '<button type="button" class="btn sm outline mt-2" data-create-hobby>Create hobby</button>' +
          '</div>' +
        '</div>' +
        (hobby
          ? '<div class="field"><label>Existing habits in ' + U.escapeHTML(hobby.name) + '</label>' +
              (inHobby.length
                ? '<div class="habit-picker">' + inHobby.map(function (habit) {
                    const taken = (PH.state.routines || []).some(function (r) { return r.name.toLowerCase() === habit.name.toLowerCase() && (!editing || r.id !== routine.id); });
                    return '<label class="check-row' + (taken ? ' off' : '') + '"><input type="checkbox" data-pick-habit="' + U.escapeHTML(habit.name) + '"' + (taken ? ' disabled' : '') + (picked === habit.name ? ' checked' : '') + '>' +
                      '<span>' + U.escapeHTML(habit.name) + (habit.hours ? ' · ' + U.hours(habit.hours * 3600) : '') + '</span>' + (taken ? '<em>Already added</em>' : '') + '</label>';
                  }).join('') + '</div>' +
                  '<p class="hint mt-2">An existing habit keeps its name, section and hobby. The repeat days are yours to set.</p>'
                : '<p class="tiny muted">No habits in this hobby yet. Name a new one below.</p>') +
            '</div>'
          : '');
      if (!editing && hobby) {
        const categorySelect = el.querySelector('#rt-category');
        if (categorySelect && !categorySelect.value) categorySelect.value = hobby.id;
      }
      box.querySelectorAll('[data-pick-hobby]').forEach(function (btn) {
        btn.onclick = function () {
          hobbyId = btn.dataset.pickHobby;
          /* The routine is saved inside the hobby picked here, so the habit
             shows up in that hobby's Analysis block straight away. */
          const category = PH.store.categoryById(hobbyId);
          const categorySelect = el.querySelector('#rt-category');
          if (categorySelect && category) categorySelect.value = category.id;
          const sectionSelect = el.querySelector('#rt-section');
          if (sectionSelect && category) sectionSelect.value = category.section;
          paintPicker(el);
        };
      });
      box.querySelector('[data-new-hobby]').onclick = function () {
        const form = box.querySelector('#rt-new-hobby');
        form.hidden = !form.hidden;
        if (!form.hidden) box.querySelector('#rt-hobby-name').focus();
      };
      box.querySelector('[data-create-hobby]').onclick = function () {
        if (!PH.storage.state().ready) { PH.settings.openSettings(); return; }
        const name = box.querySelector('#rt-hobby-name').value.trim();
        if (!name) { PH.ui.toast('Name the hobby.', 'err'); return; }
        const section = box.querySelector('#rt-hobby-section').value;
        const record = { id: U.uid('category'), name: name, section: section, color: PH.store.SECTION_HEX[section], createdAt: new Date().toISOString() };
        PH.state.categories.push(record);
        hobbyId = record.id;
        PH.store.commit();
        paintPicker(el);
        PH.ui.toast('Hobby created — its habits show here.', 'ok');
      };
      box.querySelectorAll('[data-pick-habit]').forEach(function (input) {
        input.onchange = function () {
          const habit = inHobby.find(function (h) { return h.name === input.dataset.pickHabit; });
          if (!habit) return;
          picked = habit.name;
          el.querySelector('#rt-name').value = habit.name;
          el.querySelector('#rt-section').value = habit.section || 'mind';
          el.querySelector('#rt-category').value = habit.categoryId || '';
          const hoursField = el.querySelector('#rt-hours');
          if (hoursField) hoursField.value = habit.hours || 1;
          paintPicker(el);
        };
      });
    }

    function submit(el) {
      if (!PH.storage.state().ready) { PH.settings.openSettings(); return false; }
      const name = el.querySelector('#rt-name').value.trim();
      if (!name) { PH.ui.toast('Name the routine.', 'err'); return false; }
      const days = Array.from(el.querySelectorAll('[data-day]')).filter(function (b) { return b.checked; }).map(function (b) { return Number(b.dataset.day); });
      if (!days.length) { PH.ui.toast('Pick at least one day.', 'err'); return false; }
      const hours = Number(el.querySelector('#rt-hours').value);
      if (!(hours > 0)) { PH.ui.toast('Hours must be more than zero.', 'err'); return false; }
      const categoryValue = el.querySelector('#rt-category').value;
      const categoryId = categoryValue || (editing ? (routine.categoryId || null) : hobbyId) || null;
      const record = {
        id: editing ? routine.id : U.uid('routine'),
        name: name,
        section: el.querySelector('#rt-section').value,
        categoryId: categoryId,
        days: days,
        hours: hours,
        createdAt: editing ? routine.createdAt : new Date().toISOString(),
      };
      let merged = false;
      if (editing) {
        Object.assign(routine, record);
      } else {
        /* Choosing an existing habit should not duplicate the routine. */
        const same = PH.state.routines.find(function (r) { return r.name.toLowerCase() === record.name.toLowerCase(); });
        if (same) { Object.assign(same, { section: record.section, categoryId: record.categoryId, days: record.days, hours: record.hours }); merged = true; }
        else { PH.state.routines.push(record); PH.store.addInteraction(1); }
      }
      PH.store.commit();
      PH.refresh();
      PH.ui.toast(editing || merged ? 'Routine updated' : 'Routine added', 'ok');
    }
  }

  function routinePanel() {
    const today = U.todayKey();
    const dow = U.parseKey(today).getDay();
    const all = PH.state.routines || [];
    const routines = all.filter(function (r) { return (r.days || []).indexOf(dow) !== -1; });
    const done = (PH.state.routineDone[today] || []).filter(function (id) {
      return routines.some(function (r) { return r.id === id; });
    });
    /* A paused challenge has begun, so it keeps the routines locked. */
    const challengeRunning = PH.state.challenges.some(function (c) {
      if (['active', 'overdue', 'paused'].indexOf(Cstatus(c)) === -1) return false;
      return new Date(c.start).getTime() <= Date.now();
    });
    function Cstatus(challenge) { return challenge.status || 'active'; }
    /* Ticking is what a running challenge takes over. Adding, editing and
       removing a routine is always the user's call, so those stay live. */
    const row = function (r) {
      const isDone = done.indexOf(r.id) !== -1;
      const category = PH.store.categoryById(r.categoryId);
      return '<div class="routine-item ' + (isDone ? 'done' : '') + '">' +
        (challengeRunning
          ? '<span class="rcheck locked" aria-hidden="true">' + PH.icon('lock', 'ico-sm') + '</span>'
          : '<button class="rcheck" data-routine-tick="' + r.id + '" aria-label="' + (isDone ? 'Untick' : 'Tick') + ' ' + U.escapeHTML(r.name) + '" aria-pressed="' + isDone + '">' + PH.icon('check', 'ico-sm') + '</button>') +
        '<span class="rlabel">' + U.escapeHTML(r.name) + '<span class="rhours">' + U.hours(PH.scoring.routineHours(r) * 3600) + '</span></span>' +
        '<span class="rsection">' + U.escapeHTML(category ? category.name : (PH.store.SECTION_LABELS[r.section] || '')) + '</span>' +
        '<button type="button" class="routine-edit" data-edit-routine="' + r.id + '" aria-label="Edit ' + U.escapeHTML(r.name) + '">' + PH.icon('pencil', 'ico-sm') + '</button>' +
        '<button type="button" class="routine-edit" data-del-routine="' + r.id + '" aria-label="Delete ' + U.escapeHTML(r.name) + '">' + PH.icon('trash', 'ico-sm') + '</button>' +
      '</div>';
    };
    /* Closed on every visit: the panel never remembers being open, and the
       header keeps a small done count so the state is still readable. */
    return '<details class="routine-panel">' +
      '<summary>' + PH.icon('journal') + 'Today’s routine' +
        '<span class="routine-summary" style="margin-left:8px">' + (routines.length ? done.length + '/' + routines.length + ' done' : 'none today') + '</span>' +
        '<span class="chev">' + PH.icon('chevron-right', 'ico-sm') + '</span>' +
      '</summary>' +
      '<div class="routine-body">' +
        (challengeRunning
          ? '<div class="routine-disabled">' + PH.icon('lock', 'ico-sm') + 'Current challenge is ongoing — challenge tasks count instead.</div>'
          : '') +
        (routines.length
          ? '<div class="routine-list">' + routines.map(row).join('') + '</div>'
          : '<p class="tiny muted">No routine for today. Add one below, or a challenge to take over.</p>') +
        '<div class="routine-foot">' +
          '<button type="button" class="btn sm outline" data-add-routine>' + PH.icon('plus', 'ico-sm') + 'Add routine</button>' +
          '<button class="btn sm outline" data-show-analysis>Show analysis</button>' +
          (all.length > routines.length
            ? '<span class="tiny muted">' + all.length + ' routine' + (all.length === 1 ? '' : 's') + ' in total, on other days</span>'
            : '') +
        '</div>' +
      '</div>' +
    '</details>';
  }

  /* -------------------------------- section -------------------------------- */
  const TYPE_ICONS = { habit: 'list', bucket: 'target', skill: 'timer', progress: 'analysis' };

  function challengeCard(challenge) {
    const coverSrc = PH.media.src(challenge.coverId);
    const coverPosition = normalizeImagePosition(challenge.coverPosition);
    const week = currentWeek(challenge);
    const left = daysLeft(challenge);
    const title = U.escapeHTML(challenge.title);
    const short = challenge.term === 'short';
    return '<article class="challenge-card ' + (short ? 'short' : '') + '">' +
      '<button class="challenge-cover" data-open-challenge="' + challenge.id + '" aria-label="Open ' + title + '">' +
        (coverSrc ? '<img src="' + coverSrc + '" alt="" style="' + imageStyle(coverPosition) + '">' : '<span class="cover-fallback">' + PH.icon(TYPE_ICONS[challenge.type] || 'flag') + '</span>') +
      '</button>' +
      '<div class="challenge-info">' +
        '<span class="challenge-term ' + (short ? 'accent' : '') + '">' + (short ? 'Short-term' : 'Long-term') + '</span>' +
        '<h3 title="' + title + '">' + title + '</h3>' +
        '<span class="challenge-type">' + PH.icon(TYPE_ICONS[challenge.type] || 'flag', 'ico-sm') + PH.store.TYPE_LABELS[challenge.type] + '</span>' +
        (challenge.status === 'scheduled'
          ? '<span class="challenge-weeks">Starts ' + U.fmtDate(U.dateKey(new Date(challenge.start)), 'month-day') + '</span>'
          : '') +
        (challenge.status === 'paused' ? '<span class="badge warning">Paused</span>' : '') +
        (showsWeeks(challenge) && challenge.status !== 'scheduled'
          ? '<span class="challenge-weeks">Week ' + week + ' of ' + challenge.weeks + '</span>'
          : '') +
        (challenge.status === 'overdue'
          ? '<span class="challenge-overdue">Overdue</span>'
          : '<span class="challenge-weeks">' + (left > 0 ? left + (left === 1 ? ' day left' : ' days left') : 'Last day') + '</span>') +
        '<div class="challenge-actions">' +
          (editable(challenge)
            ? '<button class="btn icon" data-edit-challenge="' + challenge.id + '" aria-label="Edit ' + title + '">' + PH.icon('pencil') + '</button>'
            : '<button class="btn icon" data-edit-challenge="' + challenge.id + '" aria-label="Locked: ' + title + ' has started">' + PH.icon('lock') + '</button>') +
          (challenge.status === 'paused'
            ? '<button class="btn primary sm" data-resume-challenge="' + challenge.id + '">Resume</button>'
            : '') +
          '<button class="btn outline sm" data-open-challenge="' + challenge.id + '"><span class="open-label">Open Challenge</span>' + PH.icon('arrow-right', 'ico-sm') + '</button>' +
        '</div>' +
      '</div>' +
    '</article>';
  }

  /* Paused and scheduled challenges stay on the page: a pause must never make a
     challenge disappear, and a planned challenge must be visible before it runs. */
  function sortedChallenges() {
    const rank = { overdue: 0, active: 1, paused: 2, scheduled: 3 };
    return PH.state.challenges.filter(function (challenge) {
      return ['active', 'overdue', 'paused', 'scheduled'].indexOf(statusOf(challenge)) !== -1;
    }).sort(function (a, b) {
      if (a.term !== b.term) return a.term === 'short' ? -1 : 1;
      const ra = rank[statusOf(a)] === undefined ? 1 : rank[statusOf(a)];
      const rb = rank[statusOf(b)] === undefined ? 1 : rank[statusOf(b)];
      if (ra !== rb) return ra - rb;
      return new Date(a.start) - new Date(b.start);
    });
  }

  function openBannerImageEditor() {
    if (!PH.storage.state().ready) { PH.settings.openSettings(); PH.ui.toast('Set up storage first — nothing can be saved until then.', 'err'); return; }
    const coverSrc = PH.media.src(PH.state.challengeBannerCoverId);
    let coverPosition = normalizeImagePosition(PH.state.challengeBannerPosition);
    PH.ui.openModal({
      title: 'Edit banner image',
      subtitle: 'This image appears above the challenge cards. Each challenge keeps its own cover.',
      body: '<div class="field"><label for="banner-image">Banner image</label>' +
        '<label class="cover-drop" id="banner-image-drop" style="min-height:190px">' +
          (coverSrc ? '<img src="' + coverSrc + '" alt="" style="' + imageStyle(coverPosition) + '">' : '<div class="hex-art"></div>') +
          '<input type="file" id="banner-image" accept="image/*" class="sr-only"><span class="cd-copy">' + PH.icon('image', 'ico-sm') + (coverSrc ? 'Replace image' : 'Choose image') + '</span>' +
        '</label><div id="banner-image-position">' + imagePositionEditorHtml('banner-cover', coverSrc, coverPosition) + '</div></div>',
      actions: [
        { label: 'Cancel', kind: 'ghost' },
        { label: 'Save image', kind: 'primary', onClick: function (el) {
          if (!el.dataset.coverId) { PH.ui.toast('Choose an image first.', 'err'); return false; }
          PH.state.challengeBannerCoverId = el.dataset.coverId;
          PH.state.challengeBannerPosition = coverPosition;
          PH.store.commit();
          PH.refresh();
          PH.ui.toast('Banner image updated', 'ok');
        } },
        ...(coverSrc ? [{ label: 'Use default artwork', kind: 'ghost', onClick: function () {
          PH.state.challengeBannerCoverId = null;
          PH.state.challengeBannerPosition = { x: 50, y: 50 };
          PH.store.commit();
          PH.refresh();
          PH.ui.toast('Default banner artwork restored', 'ok');
        } }] : []),
      ],
      onMount: function (el) {
        el.dataset.coverId = PH.state.challengeBannerCoverId || '';
        const getBannerSrc = function () { return PH.media.src(el.dataset.coverId || PH.state.challengeBannerCoverId); };
        /* The banner is a wide strip in both layouts, so the phone gets the
           desktop crop ratio instead of a square frame that never matched what
           the page actually showed. */
        bindImagePositionEditor(el, 'banner-cover', getBannerSrc, function () { return coverPosition; }, 2.4, function (position) { coverPosition = position; });
        const input = el.querySelector('#banner-image');
        input.addEventListener('change', async function () {
          const file = input.files[0];
          if (!file) return;
          const media = await PH.media.put(file);
          el.dataset.coverId = media.id;
          coverPosition = { x: 50, y: 50 };
          const drop = el.querySelector('#banner-image-drop');
          drop.innerHTML = '<img src="' + media.dataUrl + '" alt="" style="' + imageStyle(coverPosition) + '"><span class="cd-copy">' + PH.icon('image', 'ico-sm') + 'Replace image</span>';
          drop.appendChild(input);
          input.value = '';
          el.querySelector('#banner-image-position').innerHTML = imagePositionEditorHtml('banner-cover', media.dataUrl);
          bindImagePositionEditor(el, 'banner-cover', getBannerSrc, function () { return coverPosition; }, 2.4, function (position) { coverPosition = position; });
        });
      },
    });
  }

  function renderSection(el) {
    const sorted = sortedChallenges();
    const bannerCover = PH.media.src(PH.state.challengeBannerCoverId);
    const bannerPosition = normalizeImagePosition(PH.state.challengeBannerPosition);
    el.innerHTML =
      '<div class="challenge-banner">' +
        '<div class="banner-art">' + (bannerCover ? '<img src="' + bannerCover + '" alt="" style="' + imageStyle(bannerPosition) + '">' : '<div class="hex-art"></div>') + '</div>' +
        '<div class="banner-copy">' +
          '<h2>Start your week with full <em>productivity!</em></h2>' +
          '<p>Small steps. Big changes. Take on a challenge and build the life you want.</p>' +
          '<div class="banner-actions">' +
            '<button class="btn primary" data-start-challenge>Start a Challenge</button>' +
            '<button class="btn outline" data-add-routine>Add a daily routine</button>' +
          '</div>' +
        '</div>' +
      '</div>' +
      routinePanel() +
      '<div class="challenge-list">' +
        (sorted.length
          ? sorted.map(challengeCard).join('')
          : PH.ui.empty('flag', 'No active challenge yet', 'A challenge runs from 7 to 120 days. Choose a type, set a duration, and let the tracker do the rest.',
              '<button class="btn primary sm mt-2" data-start-challenge>Start a Challenge</button>')) +
      '</div>';

    PH.hydrateIcons(el);
    el.querySelectorAll('[data-start-challenge]').forEach(function (btn) { btn.onclick = guard(function () { openEditor(null); }); });
    el.querySelectorAll('[data-add-routine]').forEach(function (btn) { btn.onclick = guard(function () { openRoutineModal(null); }); });
    el.querySelectorAll('[data-show-analysis]').forEach(function (btn) {
      btn.onclick = guard(function () { PH.pages.summary.openRoutineAnalysis(); });
    });
    el.querySelectorAll('[data-edit-challenge]').forEach(function (btn) {
      btn.onclick = guard(function () { openEditor(PH.store.challengeById(btn.dataset.editChallenge)); });
    });
    el.querySelectorAll('[data-open-challenge]').forEach(function (btn) {
      btn.onclick = function () { PH.go('challenge/' + btn.dataset.openChallenge); };
    });
    el.querySelectorAll('[data-resume-challenge]').forEach(function (btn) {
      btn.onclick = guard(function () {
        const challenge = PH.store.challengeById(btn.dataset.resumeChallenge);
        if (!challenge) return;
        challenge.status = 'active';
        PH.store.commit();
        PH.refresh();
        PH.ui.toast('Challenge resumed.', 'ok');
      });
    });
    el.querySelectorAll('[data-edit-routine]').forEach(function (btn) {
      btn.onclick = guard(function () {
        const routine = PH.state.routines.find(function (r) { return r.id === btn.dataset.editRoutine; });
        if (routine) openRoutineModal(routine);
      });
    });
    el.querySelectorAll('[data-del-routine]').forEach(function (btn) {
      btn.onclick = guard(async function () {
        const routine = PH.state.routines.find(function (r) { return r.id === btn.dataset.delRoutine; });
        if (!routine) return;
        if (!(await PH.ui.confirm({ title: 'Delete “' + routine.name + '”?', message: 'Its ticks stay in the calendar history. The habit leaves your routines and habits list.', confirmLabel: 'Delete routine', danger: true }))) return;
        PH.state.routines = PH.state.routines.filter(function (r) { return r.id !== routine.id; });
        PH.store.commit();
        PH.refresh();
        PH.ui.toast('Routine deleted', 'ok');
      });
    });
    el.querySelectorAll('[data-routine-tick]').forEach(function (btn) {
      btn.onclick = guard(function () {
        const today = U.todayKey();
        const list = PH.state.routineDone[today] || [];
        const id = btn.dataset.routineTick;
        const index = list.indexOf(id);
        if (index === -1) list.push(id); else list.splice(index, 1);
        PH.state.routineDone[today] = list;
        PH.scoring.cacheDay(today);
        PH.store.addInteraction(1);
        PH.store.commit();
        PH.refresh();
      });
    });
  }

  /* ------------------------------ challenge page ---------------------------- */
  function rulesCard(challenge, readOnly) {
    return '<section class="card">' +
      '<div class="card-head"><span class="card-icon">' + PH.icon('rules') + '</span><span class="card-title">Rules</span>' +
        (!readOnly ? '<div class="card-actions"><button class="link-btn" data-add-rule aria-label="Add rule">' + PH.icon('plus', 'ico-sm') + '</button></div>' : '') +
      '</div>' +
      ((challenge.rules || []).length
        ? '<div class="rules-list">' + (challenge.rules || []).map(function (rule) {
            const count = (rule.strikes || []).length;
            return '<div class="rule-row">' +
              '<div class="rtext">' + U.escapeHTML(rule.text) +
                (count ? '<span>Struck on ' + rule.strikes.map(function (s) { return U.fmtDate(s, 'month-day'); }).join(', ') + '</span>' : '') +
              '</div>' +
              '<div class="strike-set" role="group" aria-label="Strikes for ' + U.escapeHTML(rule.text) + '">' +
                [0, 1, 2].map(function (i) {
                  const on = i < count;
                  return '<button class="strike-box ' + (on ? 'on' : '') + ' ' + (readOnly ? 'locked' : '') + '" ' +
                    (readOnly ? 'disabled' : 'data-strike="' + rule.id + ':' + i + '"') +
                    ' aria-label="Strike ' + (i + 1) + (on ? ', used' : '') + '">' + PH.icon('check', 'ico-sm') + '</button>';
                }).join('') +
              '</div>' +
              (!readOnly ? '<button class="link-btn" data-del-rule="' + rule.id + '" aria-label="Delete rule">' + PH.icon('close', 'ico-sm') + '</button>' : '') +
            '</div>';
          }).join('') + '</div>'
        : '<p class="tiny muted mt-2">' + (readOnly ? 'No rules were set.' : 'Add the rules you want to keep. Three strikes on one rule ends the challenge.') + '</p>') +
    '</section>';
  }

  function weekOptionsHtml(challenge, selectedWeek) {
    return Array.from({ length: challenge.weeks }, function (_, i) { return i + 1; }).map(function (w) {
      const dates = weekDates(challenge, w);
      const range = U.fmtDate(dates[0], 'month-day') + ' – ' + U.fmtDate(dates[dates.length - 1], 'month-day');
      return '<option value="' + w + '"' + (w === selectedWeek ? ' selected' : '') + '>Week ' + w + ' · ' + range + (dates.length < 7 ? ' · ' + dates.length + ' days' : '') + '</option>';
    }).join('');
  }

  /* History is read-only, but every week it recorded must still be readable:
     the same picker the live challenge has, without the tick controls. */
  function historyWeekCard(challenge, weekNo) {
    return '<section class="card controls-card">' +
      '<div class="card-head"><span class="card-icon">' + PH.icon('calendar') + '</span><span class="card-title">Week</span>' +
        '<div class="card-actions"><span class="tiny muted">' + challenge.weeks + ' tracked</span></div></div>' +
      '<div class="select-wrap"><select class="select" data-week-select aria-label="Week">' +
        weekOptionsHtml(challenge, weekNo) +
      '</select></div>' +
    '</section>';
  }

  function controlsCard(challenge, readOnly, selectedWeek) {
    if (readOnly) return '';
    const today = U.todayKey();
    const dayState = (challenge.days || {})[today] === 'exempted' ? 'exempted' : 'normal';
    return '<section class="card controls-card">' +
      '<div class="seg" role="group" aria-label="Today status">' +
        '<button data-day-state="normal" class="' + (dayState === 'normal' ? 'on' : '') + '">Normal</button>' +
        '<button data-day-state="exempted" class="' + (dayState === 'exempted' ? 'on' : '') + '">Exempted</button>' +
      '</div>' +
      '<div class="flex-between"><span class="tiny muted">' + (dayState === 'exempted' ? 'Clicks excuse today’s items, ' : 'Clicks tick items done, ') + U.fmtDate(today, 'month-day') + '</span></div>' +
      (showsWeeks(challenge)
        ? '<div class="select-wrap"><select class="select" data-week-select aria-label="Week">' +
            weekOptionsHtml(challenge, selectedWeek) +
          '</select></div>'
        : '<div class="flex-between"><span class="tiny muted">One task list for the whole challenge · ' +
            U.fmtDate(U.dateKey(new Date(challenge.start)), 'month-day') + ' → ' + U.fmtDate(U.dateKey(new Date(challenge.end)), 'month-day') +
            ' · ' + Math.max(0, daysLeft(challenge)) + ' days left</span></div>') +
      '<div class="row">' +
        '<button class="btn danger sm" data-end-challenge="failed">Challenge failed</button>' +
        '<button class="btn success sm" data-end-challenge="completed">Challenge complete</button>' +
      '</div>' +
    '</section>';
  }

  function chartCard(challenge, weekNo, readOnly) {
    /* A challenge with one task list has no week-by-week view. */
    if (!showsWeeks(challenge)) return '';
    const dates = weekDates(challenge, weekNo);
    const data = dates.map(function (date) {
      const stats = PH.scoring.challengeStats(challenge, date);
      return { label: U.weekdayShort(date), value: stats.done, scheduled: stats.scheduled };
    });
    const view = challenge.chartView || 'line';
    const chart = view === 'bar'
      ? PH.charts.bar({ data: data, height: 150, label: 'Tasks completed this week' })
      : PH.charts.line({ data: data, height: 150, max: Math.max(1, Math.max.apply(null, data.map(function (d) { return d.scheduled || 0; }))) || 7, integer: true, suffix: '', label: 'Tasks completed this week' });
    return '<section class="card week-chart-card">' +
      '<div class="head"><span class="eyebrow">Week ' + weekNo + '</span><span class="tiny muted">tasks completed per day</span>' +
        '<div class="seg chart-switch" role="group" aria-label="Chart type">' +
          '<button data-chart="line" class="' + (view === 'line' ? 'on' : '') + '">Line</button>' +
          '<button data-chart="bar" class="' + (view === 'bar' ? 'on' : '') + '">Bar</button>' +
        '</div>' +
      '</div>' + chart + '</section>';
  }

  function habitTracker(challenge, weekNo, readOnly) {
    const plan = PH.scoring.planForWeek(challenge, weekNo);
    const week = PH.scoring.weekForDate(challenge, U.todayKey());
    const today = U.todayKey();
    const dates = weekDates(challenge, weekNo);
    const exempted = challenge.exempted || {};
    const dayKey = function (habitId, date) {
      return PH.scoring.habitKey(challenge, weekNo, habitId, date);
    };
    const head = dates.map(function (date) {
      return '<th class="' + (date === today ? 'today' : '') + '">' + U.weekdayShort(date) + ' ' + U.parseKey(date).getDate() +
        (date === today ? '<span class="today-chip">Today</span>' : '') + '</th>';
    }).join('');
    const rows = plan.map(function (habit) {
      let done = 0;
      let excused = 0;
      const cells = dates.map(function (date) {
        const key = dayKey(habit.id, date);
        const on = PH.scoring.habitTicked(challenge, weekNo, habit.id, date);
        const ex = PH.scoring.habitExempt(challenge, weekNo, habit.id, date);
        const future = date > today;
        if (on) done += 1;
        if (ex) excused += 1;
        const cls = 'habit-cell' + (on ? ' on' : '') + (ex ? ' ex' : '') + (date === today ? ' today' : '') + (future ? ' future' : '');
        const label = U.escapeHTML(habit.name) + ' on ' + U.fmtDate(date, 'month-day') + (on ? ', done' : ex ? ', exempted' : '');
        return '<td class="' + cls + '">' +
          '<button ' + (readOnly || future ? 'disabled' : 'data-check="' + key + '"') + ' aria-label="' + label + '" aria-pressed="' + on + '">' +
            (ex ? PH.icon('minus') : PH.icon('check')) + '</button></td>';
      }).join('');
      const category = PH.store.categoryById(habit.categoryId);
      const hoursText = habit.hours ? U.hours(habit.hours * 3600) : '';
      return '<tr>' +
        '<th scope="row"><span class="hrow-name">' + (category ? hobbyDot(category.section) : '') + U.escapeHTML(habit.name) + '</span>' +
          '<span class="cat">' + U.escapeHTML(category ? category.name : 'No hobby') + (hoursText ? ' · ' + hoursText : '') + '</span></th>' +
        cells +
        '<td class="habit-done">' + done + '/' + dates.length + (excused ? ' <span class="ex-count">' + excused + ' excused</span>' : '') + '</td>' +
        (!readOnly ? '<td style="width:28px"><button class="link-btn" data-habit-menu="' + habit.id + '" aria-label="More for ' + U.escapeHTML(habit.name) + '">' + PH.icon('more') + '</button></td>' : '') +
      '</tr>';
    }).join('');
    const foot = dates.map(function (date) {
      const count = plan.filter(function (habit) { return PH.scoring.habitTicked(challenge, weekNo, habit.id, date); }).length;
      return '<td class="' + (date === today ? 'today' : '') + '">' + count + '</td>';
    }).join('');
    const totalDone = plan.reduce(function (sum, habit) {
      return sum + dates.filter(function (date) { return PH.scoring.habitTicked(challenge, weekNo, habit.id, date); }).length;
    }, 0);
    const totalScheduled = plan.length * dates.length;
    return '<section class="card">' +
      '<div class="card-head"><span class="card-icon">' + PH.icon('list') + '</span><span class="card-title">Habit tracker' + (showsWeeks(challenge) ? ' · Week ' + weekNo : '') + '</span>' +
        (!readOnly ? '<div class="card-actions">' + (showsWeeks(challenge) ? '<button class="link-btn" data-copy-week>Copy from week</button>' : '') + '<button class="link-btn" data-add-habit>+ Habit</button></div>' : '') +
      '</div>' +
      (plan.length
        ? '<div style="overflow-x:auto"><table class="habit-table"><thead><tr><th class="task-col">Tasks</th>' +
            head + '<th>Done</th>' + (!readOnly ? '<th></th>' : '') + '</tr></thead><tbody>' + rows + '</tbody>' +
            '<tfoot><tr><td class="foot-label">Done</td>' + foot + '<td colspan="' + (readOnly ? 1 : 2) + '" class="habit-done">' + totalDone + '</td></tr></tfoot></table></div>' +
          '<div class="tracker-legend"><span>' + PH.icon('check', 'ico-sm') + 'Done</span><span>' + PH.icon('minus', 'ico-sm') + 'Exempted</span><span><i class="legend-empty"></i>Empty</span></div>' +
          '<div class="week-total"><span>' + (showsWeeks(challenge) ? 'Week total' : 'Task list total') + '</span><b>' + totalDone + ' / ' + totalScheduled + '</b><div class="progress"><i style="width:' + (totalScheduled ? Math.round((totalDone / totalScheduled) * 100) : 0) + '%"></i></div>' +
          '<span>' + (showsWeeks(challenge) ? (week === weekNo ? 'current week' : 'stored separately') : 'whole challenge') + '</span></div>'
        : PH.ui.empty('list', 'No habits in week ' + weekNo + ' yet', 'Add the habits for this week. Other weeks stay untouched.', !readOnly ? '<button class="btn sm primary mt-2" data-add-habit>Add habit</button>' : '')) +
    '</section>';
  }

  function bucketItemsFor(challenge, weekNo) {
    const items = challenge.bucket || [];
    if (!showsWeeks(challenge)) return items;
    return items.filter(function (item) { return !item.week || Number(item.week) === Number(weekNo); });
  }

  function itemHours(item) {
    return (item.hoursLog || []).reduce(function (sum, row) { return sum + (Number(row.hours) || 0); }, 0);
  }

  function bucketTracker(challenge, readOnly, weekNo) {
    const items = bucketItemsFor(challenge, weekNo);
    const done = items.filter(function (i) { return i.doneAt; }).length;
    const percent = items.length ? Math.round((done / items.length) * 100) : 0;
    return '<section class="card">' +
      '<div class="card-head"><span class="card-icon">' + PH.icon('target') + '</span><span class="card-title">Bucket list' + (showsWeeks(challenge) ? ' · Week ' + weekNo : '') + '</span>' +
        (!readOnly ? '<div class="card-actions">' + (showsWeeks(challenge) ? '<button class="link-btn" data-copy-week>Copy from week</button>' : '') + '<button class="link-btn" data-add-bucket>+ Item</button></div>' : '') +
      '</div>' +
      '<div class="bucket-summary mt-3"><span class="big">' + done + ' / ' + items.length + '</span><div class="progress"><i style="width:' + percent + '%"></i></div><span class="tiny muted">' + percent + '%</span></div>' +
      (items.length
        ? '<div class="bucket-list" data-drag-list>' + items.map(function (item, index) {
            const ex = !!(challenge.exempted || {})[item.id + ':' + U.todayKey()];
            const category = PH.store.categoryById(item.categoryId);
            const hours = itemHours(item);
            return '<div class="bucket-item ' + (item.doneAt ? 'done' : '') + (ex ? ' ex' : '') + '" data-bucket-row="' + item.id + '">' +
              (!readOnly ? '<button class="drag-handle" data-drag-handle aria-label="Hold and drag ' + U.escapeHTML(item.text) + '">' + PH.icon('more', 'ico-sm') + '</button>' : '') +
              '<button class="check" style="padding:0;border:0;background:none;width:auto" ' + (readOnly ? 'disabled' : 'data-bucket-toggle="' + item.id + '"') + ' aria-pressed="' + (!!item.doneAt || ex) + '" aria-label="' + (ex ? 'Exempted: ' : '') + U.escapeHTML(item.text) + '">' +
                '<input type="checkbox" ' + (item.doneAt ? 'checked' : '') + ' tabindex="-1"><span class="box">' + PH.icon(ex ? 'minus' : 'check') + '</span></button>' +
              '<span class="btext">' + U.escapeHTML(item.text) +
                (category ? '<span class="tiny muted"> · ' + U.escapeHTML(category.name) + '</span>' : '') +
                (hours ? '<span class="btime"> · ' + U.hours(hours * 3600) + '</span>' : '') +
              '</span>' +
              (ex ? '<span class="ex-flag">Exempted</span>' : '') +
              (item.doneAt ? '<span class="btime">' + U.fmtDate(U.dateKey(new Date(item.doneAt)), 'month-day') + '</span>' : '') +
              (!readOnly ? '<span class="reorder"><button data-bucket-move="' + index + ':-1" aria-label="Move up" style="transform:rotate(-90deg)">' + PH.icon('chevron-right', 'ico-sm') + '</button>' +
                '<button data-bucket-move="' + index + ':1" aria-label="Move down" style="transform:rotate(90deg)">' + PH.icon('chevron-right', 'ico-sm') + '</button></span>' +
                '<button class="link-btn" data-bucket-hours="' + item.id + '" aria-label="Add hours to ' + U.escapeHTML(item.text) + '">' + PH.icon('clock', 'ico-sm') + '</button>' +
                '<button class="link-btn" data-bucket-del="' + item.id + '" aria-label="Delete item">' + PH.icon('close', 'ico-sm') + '</button>' : '') +
            '</div>';
          }).join('') + '</div>'
        : PH.ui.empty('target', 'The list is empty', 'Add the first thing this challenge gets done.', !readOnly ? '<button class="btn sm primary mt-2" data-add-bucket>Add item</button>' : '')) +
      (!readOnly ? '<p class="hint mt-2">Hold the grip to reorder. Hours on an item go to its hobby, not to a habit.</p>' : '') +
    '</section>';
  }

  /* Skills belong to a week too when the challenge is split. */
  function skillsFor(challenge, weekNo) {
    const skills = challenge.skills || [];
    if (!showsWeeks(challenge)) return skills;
    return skills.filter(function (skill) { return !skill.week || Number(skill.week) === Number(weekNo); });
  }

  function skillTracker(challenge, readOnly, weekNo) {
    const skills = skillsFor(challenge, weekNo);
    return '<section class="card">' +
      '<div class="card-head"><span class="card-icon">' + PH.icon('timer') + '</span><span class="card-title">Skill tracker' + (showsWeeks(challenge) ? ' · Week ' + weekNo : '') + '</span>' +
        (!readOnly ? '<div class="card-actions"><button class="link-btn" data-add-skill>+ Skill</button></div>' : '') +
      '</div>' +
      (skills.length
        ? '<div class="skill-grid mt-3">' + skills.map(function (skill) {
            const seconds = (skill.sessions || []).reduce(function (sum, s) { return sum + (s.seconds || 0); }, 0) +
              (skill.adjustments || []).reduce(function (sum, a) { return sum + (a.seconds || 0); }, 0);
            const running = skill.runningStart && !readOnly;
            const category = PH.store.categoryById(skill.categoryId);
            const cap = Number(skill.maxHours) || 0;
            const capSeconds = cap * 3600;
            const capPercent = capSeconds ? Math.min(100, Math.round((seconds / capSeconds) * 100)) : 0;
            return '<div class="skill-card ' + (running ? 'running' : '') + '" data-skill-card="' + skill.id + '">' +
              '<div class="name"><i style="background:' + (skill.color || 'var(--accent)' ) + '"></i>' + U.escapeHTML(skill.name) +
                (!readOnly ? '<button class="link-btn" data-del-skill="' + skill.id + '" style="margin-left:auto" aria-label="Delete skill">' + PH.icon('close', 'ico-sm') + '</button>' : '') +
              '</div>' +
              '<div class="total" data-skill-total>' + U.duration(seconds) + (cap ? ' / ' + U.hours(capSeconds) : '') + '</div>' +
              '<div class="sub">' + (category ? U.escapeHTML(category.name) : 'No category') + ' · ' + (skill.sessions || []).length + ' sessions</div>' +
              (cap
                ? '<div class="progress mt-1"><i style="width:' + capPercent + '%"></i></div><span class="tiny muted">' + capPercent + '% of the ' + U.hours(capSeconds) + ' goal</span>' +
                  (seconds >= capSeconds ? ' <span class="badge">Goal reached</span>' : '')
                : '') +
              (running
                ? '<div class="flex mt-2"><span class="live-timer" data-live-timer data-start="' + skill.runningStart + '">00:00:00</span><span class="tiny muted">running</span></div>' +
                  '<div class="timer"><button class="btn sm outline" data-skill-stop="' + skill.id + '">Stop & save</button></div>'
                : (!readOnly ? '<div class="timer"><button class="btn sm primary" data-skill-start="' + skill.id + '">' + (seconds ? 'Resume timer' : 'Start timer') + '</button>' +
                  '<button class="btn sm outline" data-skill-manual="' + skill.id + '" aria-label="Adjust time manually">± Time</button>' +
                  '<button class="btn sm ghost" data-skill-goal="' + skill.id + '" aria-label="Set the hour goal for ' + U.escapeHTML(skill.name) + '">Goal</button></div>' : '')) +
              ((skill.sessions || []).length && !readOnly
                ? '<div class="sessions">' + skill.sessions.slice(-3).reverse().map(function (s) {
                    return '<span>' + U.fmtDate(U.dateKey(new Date(s.start)), 'month-day') + ' · ' + U.duration(s.seconds) + '</span>';
                  }).join('') + '</div>'
                : '') +
            '</div>';
          }).join('') + '</div>'
        : PH.ui.empty('timer', 'No skills yet', 'Track piano, programming, drawing — the timer survives a refresh.', !readOnly ? '<button class="btn sm primary mt-2" data-add-skill>Add skill</button>' : '')) +
    '</section>';
  }

  function progressItemsFor(challenge, weekNo) {
    const items = challenge.progress || [];
    if (!showsWeeks(challenge)) return items;
    return items.filter(function (item) { return !item.week || Number(item.week) === Number(weekNo); });
  }

  function progressTracker(challenge, readOnly, weekNo) {
    const items = progressItemsFor(challenge, weekNo);
    const overall = items.length ? Math.round(items.reduce(function (sum, i) { return sum + (i.value || 0); }, 0) / items.length) : 0;
    return '<section class="card">' +
      '<div class="card-head"><span class="card-icon">' + PH.icon('analysis') + '</span><span class="card-title">Progress checklist' + (showsWeeks(challenge) ? ' · Week ' + weekNo : '') + '</span>' +
        (!readOnly ? '<div class="card-actions">' + (showsWeeks(challenge) ? '<button class="link-btn" data-copy-week>Copy from week</button>' : '') + '<button class="link-btn" data-add-progress>+ Item</button></div>' : '') +
      '</div>' +
      (items.length
        ? '<div class="progress-total mt-3"><b>' + overall + '%</b><div class="progress"><i style="width:' + overall + '%"></i></div><span class="tiny muted">overall</span></div>' +
          '<div class="progress-items">' + items.map(function (item) {
            const category = PH.store.categoryById(item.categoryId);
            return '<div class="progress-item">' +
              '<div class="pi-head"><i style="width:7px;height:7px;border-radius:2px;background:' + (item.color || 'var(--accent)') + '"></i>' +
                U.escapeHTML(item.name) + (category ? ' <span class="tiny muted">· ' + U.escapeHTML(category.name) + '</span>' : '') +
                (Number(item.timeHours) > 0 ? ' <span class="tiny muted">· ' + U.hours(Number(item.timeHours) * 3600) + '</span>' : '') +
                '<span class="pct">' + Math.round(item.value || 0) + '%</span>' +
                (!readOnly ? '<button class="link-btn" data-del-progress="' + item.id + '" aria-label="Delete item">' + PH.icon('close', 'ico-sm') + '</button>' : '') +
              '</div>' +
              '<div class="progress pi-bar tall"><i style="width:' + Math.min(100, item.value || 0) + '%"></i></div>' +
              (!readOnly ? '<div class="pi-controls"><button class="btn icon sm" data-progress-step="' + item.id + ':-10" aria-label="Lower by 10">' + PH.icon('minus', 'ico-sm') + '</button>' +
                '<input class="input" type="number" min="0" max="100" value="' + Math.round(item.value || 0) + '" data-progress-value="' + item.id + '" aria-label="Percent for ' + U.escapeHTML(item.name) + '">' +
                '<button class="btn icon sm" data-progress-step="' + item.id + ':10" aria-label="Raise by 10">' + PH.icon('plus', 'ico-sm') + '</button></div>' : '') +
            '</div>';
          }).join('') + '</div>'
        : PH.ui.empty('analysis', 'Nothing to measure yet', 'Add the parts of this project and raise them as you go.', !readOnly ? '<button class="btn sm primary mt-2" data-add-progress>Add item</button>' : '')) +
    '</section>';
  }

  /* ------------------------------ habit library ----------------------------- */
  function hobbyDot(section) {
    return '<i class="hobby-dot" style="background:' + (PH.store.SECTION_HEX[section] || 'var(--muted)') + '"></i>';
  }

  function habitsOfHobby(categoryId) {
    const map = new Map();
    PH.state.challenges.forEach(function (c) {
      Object.keys(c.weekPlans || {}).forEach(function (week) {
        (c.weekPlans[week] || []).forEach(function (h) {
          if (h.categoryId !== categoryId) return;
          const key = h.name.toLowerCase();
          if (!map.has(key)) map.set(key, { name: h.name, hours: h.hours || 1 });
        });
      });
    });
    return Array.from(map.values());
  }

  function addHabitRecord(challenge, weekNo, data) {
    challenge.weekPlans = challenge.weekPlans || {};
    challenge.weekPlans[weekNo] = challenge.weekPlans[weekNo] || [];
    challenge.weekPlans[weekNo].push({
      id: U.uid('habit'), name: data.name, hours: data.hours,
      categoryId: data.categoryId, section: data.section,
    });
    PH.store.commit();
  }

  function openAddHabit(challenge, weekNo) {
    const plan = PH.scoring.planForWeek(challenge, weekNo);
    let hobbyId = (PH.state.categories[0] || {}).id || null;
    let keepOpen = true;
    const modal = PH.ui.openModal({
      title: 'Add a habit',
      subtitle: 'Pick a hobby, then pick an existing habit or create one. A habit cannot exist without its hours.',
      body: '<div id="ah-body"></div>',
      actions: [{ label: 'Done', kind: 'ghost' }],
      onMount: function (el) { paint(el); },
    });

    function paint(el) {
      const categories = PH.state.categories || [];
      const hobby = PH.store.categoryById(hobbyId);
      const existing = hobby ? habitsOfHobby(hobby.id) : [];
      const inWeek = plan.map(function (h) { return h.name.toLowerCase(); });
      el.querySelector('#ah-body').innerHTML =
        '<div class="field"><label>Hobby</label>' +
          (categories.length
            ? '<div class="hobby-picker">' + categories.map(function (cat) {
                return '<button type="button" class="hobby-chip ' + (cat.id === hobbyId ? 'on' : '') + '" data-pick-hobby="' + cat.id + '">' + hobbyDot(cat.section) + U.escapeHTML(cat.name) + '</button>';
              }).join('') + '</div>'
            : '<p class="tiny muted">No hobbies yet. Create the first one.</p>') +
          '<button type="button" class="link-btn mt-2" data-new-hobby>' + PH.icon('plus', 'ico-sm') + 'New hobby</button>' +
          '<div id="ah-new-hobby" hidden class="subform">' +
            '<div class="form-grid">' +
              '<div class="field"><label for="ah-hobby-name">Hobby name</label><input class="input" id="ah-hobby-name" placeholder="Piano" maxlength="32"></div>' +
              '<div class="field"><label for="ah-hobby-section">Section</label><div class="select-wrap"><select class="select" id="ah-hobby-section">' +
                PH.store.SECTIONS.map(function (s) { return '<option value="' + s + '">' + PH.store.SECTION_LABELS[s] + '</option>'; }).join('') +
              '</select></div></div>' +
            '</div>' +
            '<button type="button" class="btn sm outline mt-2" data-create-hobby>Create hobby</button>' +
          '</div>' +
        '</div>' +
        (hobby
          ? '<div class="field"><label>Existing habits in ' + U.escapeHTML(hobby.name) + '</label>' +
              (existing.length
                ? '<div class="habit-picker">' + existing.map(function (h, i) {
                    const added = inWeek.indexOf(h.name.toLowerCase()) !== -1;
                    return '<label class="check-row' + (added ? ' off' : '') + '"><input type="checkbox" data-existing="' + i + '"' + (added ? ' disabled' : '') + '>' +
                      '<span>' + U.escapeHTML(h.name) + ' · ' + U.hours(h.hours * 3600) + '</span>' + (added ? '<em>Already added</em>' : '') + '</label>';
                  }).join('') + '</div>' +
                  '<button type="button" class="btn sm outline mt-2" data-add-selected>Add selected</button>'
                : '<p class="tiny muted">No habits in this hobby yet. Create the first one below.</p>') +
            '</div>' +
            '<div class="field"><label for="ah-name">Create a new habit</label>' +
              '<input class="input" id="ah-name" placeholder="Play piano" maxlength="48">' +
              '<div class="hours-row"><span class="tiny muted">Hours per time</span>' +
                [0.25, 0.5, 1, 2].map(function (v) { return '<button type="button" class="chip-btn" data-hours="' + v + '">' + v + ' hr</button>'; }).join('') +
                '<input class="input hours-input" id="ah-hours" type="number" min="0.25" step="0.25" value="1" aria-label="Hours per time">' +
              '</div>' +
              '<button type="button" class="btn primary sm mt-2" data-create-habit>Create and add</button>' +
            '</div>'
          : '') +
        '<label class="check-row mt-3"><input type="checkbox" id="ah-keep"' + (keepOpen ? ' checked' : '') + '><span>Keep open to add more</span></label>';

      el.querySelectorAll('[data-pick-hobby]').forEach(function (btn) {
        btn.onclick = function () { hobbyId = btn.dataset.pickHobby; paint(el); };
      });
      el.querySelector('[data-new-hobby]').onclick = function () {
        const form = el.querySelector('#ah-new-hobby');
        form.hidden = !form.hidden;
        if (!form.hidden) el.querySelector('#ah-hobby-name').focus();
      };
      el.querySelector('[data-create-hobby]').onclick = function () {
        const name = el.querySelector('#ah-hobby-name').value.trim();
        if (!name) { PH.ui.toast('Name the hobby.', 'err'); return; }
        const section = el.querySelector('#ah-hobby-section').value;
        const hobby = { id: U.uid('category'), name: name, section: section, color: PH.store.SECTION_HEX[section], createdAt: new Date().toISOString() };
        PH.state.categories.push(hobby);
        hobbyId = hobby.id;
        PH.store.commit();
        paint(el);
        PH.ui.toast('Hobby created — add its habits now.', 'ok');
      };
      const keep = el.querySelector('#ah-keep');
      if (keep) keep.onchange = function () { keepOpen = keep.checked; };
      el.querySelectorAll('[data-hours]').forEach(function (btn) {
        btn.onclick = function () {
          el.querySelector('#ah-hours').value = btn.dataset.hours;
          el.querySelectorAll('[data-hours]').forEach(function (b) { b.classList.toggle('on', b === btn); });
        };
      });
      const selected = el.querySelector('[data-add-selected]');
      if (selected) selected.onclick = guard(function () {
        const checked = Array.from(el.querySelectorAll('[data-existing]:checked')).map(function (box) { return existing[Number(box.dataset.existing)]; });
        if (!checked.length) { PH.ui.toast('Tick the habits to add.', 'err'); return; }
        checked.forEach(function (h) {
          addHabitRecord(challenge, weekNo, { name: h.name, hours: h.hours, categoryId: hobby.id, section: hobby.section });
        });
        PH.refresh();
        paint(el);
        PH.ui.toast(checked.length + (checked.length === 1 ? ' habit added' : ' habits added'), 'ok');
        if (!keepOpen) modal.close();
      });
      const createHabit = el.querySelector('[data-create-habit]');
      if (createHabit) createHabit.onclick = guard(function () {
        const name = el.querySelector('#ah-name').value.trim();
        const hours = Number(el.querySelector('#ah-hours').value);
        if (!name) { PH.ui.toast('Name the habit.', 'err'); return; }
        if (!(hours > 0)) { PH.ui.toast('Set hours per time — a habit cannot be added without them.', 'err'); return; }
        addHabitRecord(challenge, weekNo, { name: name, hours: hours, categoryId: hobby.id, section: hobby.section });
        PH.refresh();
        paint(el);
        PH.ui.toast('Habit added', 'ok');
        if (!keepOpen) modal.close();
      });
    }
  }

  function openCopyWeek(challenge, targetWeek) {
    const sources = Array.from({ length: challenge.weeks }, function (_, index) { return index + 1; })
      .filter(function (week) { return week !== targetWeek && PH.scoring.planForWeek(challenge, week).length; });
    if (!sources.length) { PH.ui.toast('Add habits to another week before copying.', 'err'); return; }
    PH.ui.openModal({
      title: 'Copy habits to week ' + targetWeek,
      subtitle: 'Tasks are copied with fresh tracking. Checks and exemptions are not copied.',
      body: '<div class="field"><label for="copy-source-week">Copy habits from</label><div class="select-wrap"><select class="select" id="copy-source-week">' +
        sources.map(function (week) { return '<option value="' + week + '">Week ' + week + ' · ' + PH.scoring.planForWeek(challenge, week).length + ' habits</option>'; }).join('') +
        '</select></div></div>' +
        (PH.scoring.planForWeek(challenge, targetWeek).length ? '<p class="hint">Week ' + targetWeek + ' already has habits. Copying will replace them and clear their checks.</p>' : ''),
      actions: [
        { label: 'Cancel', kind: 'ghost' },
        { label: 'Copy habits', kind: 'primary', onClick: async function (el) {
          const sourceWeek = Number(el.querySelector('#copy-source-week').value);
          const sourcePlan = PH.scoring.planForWeek(challenge, sourceWeek);
          const targetPlan = PH.scoring.planForWeek(challenge, targetWeek);
          if (targetPlan.length && !(await PH.ui.confirm({
            title: 'Replace week ' + targetWeek + ' habits?',
            message: 'Its current habits and their checks will be removed. The source week stays unchanged.',
            confirmLabel: 'Replace habits', danger: true,
          }))) return false;
          challenge.weekPlans = challenge.weekPlans || {};
          challenge.weekPlans[targetWeek] = sourcePlan.map(function (habit) {
            return Object.assign({}, habit, { id: U.uid('habit') });
          });
          Object.keys(challenge.checks || {}).forEach(function (key) {
            if (key.indexOf(targetWeek + ':') === 0) delete challenge.checks[key];
          });
          Object.keys(challenge.exempted || {}).forEach(function (key) {
            if (key.indexOf(targetWeek + ':') === 0) delete challenge.exempted[key];
          });
          PH.store.commit();
          PH.refresh();
          PH.ui.toast('Habits copied to week ' + targetWeek, 'ok');
        } },
      ],
    });
  }

  function openHabitMenu(challenge, weekNo, habitId) {
    const habit = (challenge.weekPlans[weekNo] || []).find(function (h) { return h.id === habitId; });
    if (!habit) return;
    const category = PH.store.categoryById(habit.categoryId);
    const hobby = category ? category.name : 'No hobby';
    PH.ui.openModal({
      title: U.escapeHTML(habit.name),
      subtitle: hobby + ' · ' + U.hours((habit.hours || 1) * 3600) + ' per time',
      body: '<div class="menu-list">' +
        '<button class="pop-row" data-edit-habit>Edit habit</button>' +
        '<button class="pop-row" data-remove-week>Remove from this week</button>' +
        '<button class="pop-row danger" data-delete-habit>Delete habit</button>' +
      '</div>',
      actions: [{ label: 'Cancel', kind: 'ghost' }],
      onMount: function (el) {
        el.querySelector('[data-edit-habit]').onclick = function () { PH.ui.closeAllModals(); editHabit(challenge, weekNo, habit); };
        el.querySelector('[data-remove-week]').onclick = async function () {
          const count = Object.keys(challenge.checks || {}).filter(function (k) { return k.indexOf(weekNo + ':' + habit.id + ':') === 0; }).length;
          if (!(await PH.ui.confirm({ title: 'Remove from week ' + weekNo + '?', message: count + ' check' + (count === 1 ? '' : 's') + ' in this week are removed too. Other weeks stay.', confirmLabel: 'Remove', danger: true }))) return;
          challenge.weekPlans[weekNo] = (challenge.weekPlans[weekNo] || []).filter(function (h) { return h.id !== habit.id; });
          Object.keys(challenge.checks || {}).forEach(function (key) {
            if (key.indexOf(weekNo + ':' + habit.id + ':') === 0) delete challenge.checks[key];
          });
          PH.store.commit();
          PH.ui.closeAllModals();
          PH.refresh();
        };
        el.querySelector('[data-delete-habit]').onclick = async function () {
          const count = Object.keys(challenge.checks || {}).filter(function (k) { return k.split(':')[1] === habit.id; }).length;
          if (!(await PH.ui.confirm({ title: 'Delete ' + habit.name + '?', message: 'It is removed from every week of this challenge, with ' + count + ' check' + (count === 1 ? '' : 's') + ' and their hours. This cannot be undone.', confirmLabel: 'Delete habit', danger: true }))) return;
          Object.keys(challenge.weekPlans || {}).forEach(function (week) {
            challenge.weekPlans[week] = (challenge.weekPlans[week] || []).filter(function (h) { return h.id !== habit.id; });
          });
          Object.keys(challenge.checks || {}).forEach(function (key) {
            if (key.split(':')[1] === habit.id) delete challenge.checks[key];
          });
          PH.store.commit();
          PH.ui.closeAllModals();
          PH.refresh();
        };
      },
    });
  }

  function editHabit(challenge, weekNo, habit) {
    PH.ui.openModal({
      title: 'Edit habit',
      body:
        '<div class="field"><label for="eh-name">Name</label><input class="input" id="eh-name" value="' + U.escapeHTML(habit.name) + '" autofocus maxlength="48"></div>' +
        '<div class="field"><label for="eh-hours">Hours per time</label><input class="input" id="eh-hours" type="number" min="0.25" step="0.25" value="' + (habit.hours || 1) + '"></div>' +
        '<div class="field"><label for="eh-hobby">Hobby</label><div class="select-wrap"><select class="select" id="eh-hobby">' +
          PH.state.categories.map(function (cat) { return '<option value="' + cat.id + '"' + (cat.id === habit.categoryId ? ' selected' : '') + '>' + U.escapeHTML(cat.name) + '</option>'; }).join('') +
        '</select></div></div>',
      actions: [
        { label: 'Cancel', kind: 'ghost' },
        { label: 'Save habit', kind: 'primary', onClick: function (el) {
          const name = el.querySelector('#eh-name').value.trim();
          const hours = Number(el.querySelector('#eh-hours').value);
          const hobby = PH.store.categoryById(el.querySelector('#eh-hobby').value);
          if (!name) { PH.ui.toast('Name the habit.', 'err'); return false; }
          if (!(hours > 0)) { PH.ui.toast('Hours must be more than zero.', 'err'); return false; }
          habit.name = name;
          habit.hours = hours;
          if (hobby) { habit.categoryId = hobby.id; habit.section = hobby.section; }
          PH.store.commit();
          PH.refresh();
          PH.ui.toast('Habit updated', 'ok');
        } },
      ],
    });
  }

  /* Copy from week works for every challenge type, not only the habit tracker. */
  function weekItems(challenge) {
    if (challenge.type === 'bucket') return challenge.bucket || [];
    if (challenge.type === 'progress') return challenge.progress || [];
    if (challenge.type === 'skill') return challenge.skills || [];
    return [];
  }

  function openCopyWeekAny(challenge, targetWeek) {
    if (challenge.type === 'habit') { openCopyWeek(challenge, targetWeek); return; }
    const items = weekItems(challenge);
    const weeksOf = function () {
      const set = {};
      items.forEach(function (item) { if (item.week) set[item.week] = (set[item.week] || 0) + 1; });
      return set;
    };
    const sources = Object.keys(weeksOf()).map(Number).filter(function (week) { return week !== Number(targetWeek); });
    if (!sources.length) { PH.ui.toast('Add items to another week before copying.', 'err'); return; }
    PH.ui.openModal({
      title: 'Copy to week ' + targetWeek,
      subtitle: 'Items are copied with fresh progress. Their hours are not copied.',
      body: '<div class="field"><label for="copy-source-week">Copy from</label><div class="select-wrap"><select class="select" id="copy-source-week">' +
        sources.map(function (week) { return '<option value="' + week + '">Week ' + week + ' · ' + weeksOf()[week] + ' items</option>'; }).join('') +
        '</select></div></div>',
      actions: [
        { label: 'Cancel', kind: 'ghost' },
        { label: 'Copy items', kind: 'primary', onClick: async function (el) {
          const source = Number(el.querySelector('#copy-source-week').value);
          const existing = items.filter(function (item) { return Number(item.week) === Number(targetWeek); });
          if (existing.length && !(await PH.ui.confirm({
            title: 'Replace week ' + targetWeek + '?',
            message: 'Its items are removed and replaced by the copied ones.',
            confirmLabel: 'Replace items', danger: true,
          }))) return false;
          const kept = items.filter(function (item) { return Number(item.week) !== Number(targetWeek); });
          const copied = items.filter(function (item) { return Number(item.week) === source; }).map(function (item) {
            const copy = Object.assign({}, item, { id: U.uid(challenge.type), week: targetWeek });
            if (challenge.type === 'bucket') { copy.doneAt = null; copy.hoursLog = []; }
            if (challenge.type === 'progress') { copy.value = 0; copy.history = [{ at: new Date().toISOString(), value: 0 }]; }
            if (challenge.type === 'skill') { copy.sessions = []; copy.adjustments = []; copy.runningStart = null; }
            return copy;
          });
          const next = kept.concat(copied);
          if (challenge.type === 'bucket') challenge.bucket = next;
          else if (challenge.type === 'progress') challenge.progress = next;
          else challenge.skills = next;
          PH.store.commit();
          PH.refresh();
          PH.ui.toast('Copied ' + copied.length + ' item' + (copied.length === 1 ? '' : 's') + ' to week ' + targetWeek, 'ok');
        } },
      ],
    });
  }

  /* Press and hold a row's grip, move it, drop it. Other rows shift aside while
     the pointer moves, and the list scrolls near its edges. */
  function bindDragList(el, challenge) {
    if (challenge.type !== 'bucket') return;
    const list = el.querySelector('[data-drag-list]');
    if (!list) return;
    let active = null;
    list.querySelectorAll('[data-drag-handle]').forEach(function (handle) {
      handle.addEventListener('pointerdown', function (event) {
        const row = handle.closest('[data-bucket-row]');
        if (!row) return;
        event.preventDefault();
        const rows = Array.from(list.querySelectorAll('[data-bucket-row]'));
        active = { row: row, startIndex: rows.indexOf(row), ghost: null };
        const box = row.getBoundingClientRect();
        active.offsetY = event.clientY - box.top;
        active.ghost = row.cloneNode(true);
        active.ghost.className = row.className + ' drag-ghost';
        active.ghost.style.cssText = 'position:fixed;left:' + box.left + 'px;top:' + box.top + 'px;width:' + box.width + 'px;pointer-events:none;z-index:9999;opacity:.9;';
        document.body.appendChild(active.ghost);
        row.classList.add('dragging');
        try { handle.setPointerCapture(event.pointerId); } catch (e) { /* older WebView */ }
        const move = function (moveEvent) {
          if (!active) return;
          active.ghost.style.top = (moveEvent.clientY - active.offsetY) + 'px';
          const target = document.elementFromPoint(moveEvent.clientX, moveEvent.clientY);
          const over = target && target.closest ? target.closest('[data-bucket-row]') : null;
          if (over && over !== active.row && over.parentNode === list) {
            const overBox = over.getBoundingClientRect();
            const after = moveEvent.clientY > overBox.top + overBox.height / 2;
            list.insertBefore(active.row, after ? over.nextSibling : over);
          }
        };
        const up = function () {
          if (!active) return;
          document.removeEventListener('pointermove', move);
          document.removeEventListener('pointerup', up);
          document.removeEventListener('pointercancel', up);
          if (active.ghost && active.ghost.parentNode) active.ghost.parentNode.removeChild(active.ghost);
          active.row.classList.remove('dragging');
          const rows = Array.from(list.querySelectorAll('[data-bucket-row]'));
          const endIndex = rows.indexOf(active.row);
          const startIndex = active.startIndex;
          active = null;
          if (endIndex === startIndex) return;
          const visible = bucketItemsFor(challenge, Number(challenge.viewWeek) || 1);
          const id = rows[endIndex].dataset.bucketRow;
          const moved = (challenge.bucket || []).find(function (item) { return item.id === id; });
          if (!moved) return;
          const rest = (challenge.bucket || []).filter(function (item) { return item.id !== id; });
          const anchor = rows[endIndex + 1] ? rest.findIndex(function (item) { return item.id === rows[endIndex + 1].dataset.bucketRow; }) : -1;
          if (anchor === -1) rest.push(moved);
          else rest.splice(anchor, 0, moved);
          challenge.bucket = rest;
          PH.store.commit();
          PH.refresh();
        };
        document.addEventListener('pointermove', move);
        document.addEventListener('pointerup', up);
        document.addEventListener('pointercancel', up);
      });
    });
  }

  function notesFor(challenge) {
    const category = PH.store.categoryById(challenge.categoryId);
    return '<section class="card">' +
      '<div class="card-head"><span class="card-icon">' + PH.icon('info') + '</span><span class="card-title">Details</span></div>' +
      '<div class="kv"><span>Type</span><b>' + PH.store.TYPE_LABELS[challenge.type] + '</b></div>' +
      '<div class="kv"><span>Term</span><b>' + (challenge.term === 'short' ? 'Short-term' : 'Long-term') + '</b></div>' +
      '<div class="kv"><span>Duration</span><b>' + durationDays(challenge) + ' days · ' + challenge.weeks + (challenge.weeks === 1 ? ' week' : ' weeks') + '</b></div>' +
      '<div class="kv"><span>Habits</span><b>' + Object.keys(challenge.weekPlans || {}).reduce(function (sum, week) { return sum + (challenge.weekPlans[week] || []).length; }, 0) + ' added</b></div>' +
      '<div class="kv"><span>Status</span><b>' + challenge.status.replace(/^./, function (m) { return m.toUpperCase(); }) + '</b></div>' +
      '<div class="kv"><span>Progress</span><b>' + Math.round(progressFor(challenge) * 100) + '%</b></div>' +
    '</section>';
  }

  function progressFor(challenge) {
    const start = U.dateKey(new Date(challenge.start));
    const end = U.dateKey(new Date(challenge.end));
    // Habit progress runs across the whole challenge: one checked day out of a
    // two-week plan is 7%, not 100% just because today is the only elapsed day.
    const lastDay = challenge.type === 'habit' ? end : U.todayKey();
    let cursor = start, done = 0, scheduled = 0;
    while (U.daysBetween(cursor, end) >= 0 && U.daysBetween(cursor, lastDay) >= 0) {
      const stats = PH.scoring.challengeStats(challenge, cursor);
      done += stats.done || 0;
      scheduled += stats.scheduled || 0;
      cursor = U.addDays(cursor, 1);
    }
    if (challenge.type === 'progress' || challenge.type === 'bucket') {
      const items = challenge.type === 'bucket' ? (challenge.bucket || []) : (challenge.progress || []);
      if (challenge.type === 'bucket') return items.length ? items.filter(function (i) { return i.doneAt; }).length / items.length : 0;
      return items.length ? items.reduce(function (sum, i) { return sum + (i.value || 0) / 100; }, 0) / items.length : 0;
    }
    return scheduled ? Math.min(1, done / scheduled) : 0;
  }

  function renderPage(el, id, options) {
    const opts = options || {};
    const challenge = PH.store.challengeById(id);
    if (!challenge) {
      el.innerHTML = PH.ui.empty('flag', 'Challenge not found', 'It may have been deleted.', '<button class="btn sm primary mt-2" data-back-home>Back to Challenges</button>');
      el.querySelector('[data-back-home]').onclick = function () { PH.go('challenges'); };
      return;
    }
    const readOnly = opts.readOnly || challenge.status === 'completed' || challenge.status === 'failed' || challenge.status === 'archived';
    /* The selected week defaults to the challenge's current week while it runs;
       a challenge with one task list has no weeks at all. */
    const running = new Date(challenge.start).getTime() <= Date.now() && new Date(challenge.end).getTime() >= Date.now();
    const fallbackWeek = showsWeeks(challenge) ? (running ? PH.scoring.weekForDate(challenge, U.todayKey()) : 1) : 1;
    const weekNo = showsWeeks(challenge)
      ? Math.max(1, Math.min(Number(challenge.weeks) || 1, Number(challenge.viewWeek) || fallbackWeek))
      : 1;
    challenge.viewWeek = weekNo;

    const tracker = challenge.type === 'habit' ? habitTracker(challenge, weekNo, readOnly)
      : challenge.type === 'bucket' ? bucketTracker(challenge, readOnly, weekNo)
      : challenge.type === 'skill' ? skillTracker(challenge, readOnly, weekNo)
      : progressTracker(challenge, readOnly, weekNo);

    el.innerHTML =
      '<button class="crumb" data-go-back>' + PH.icon('chevron-left', 'ico-sm') + (opts.history ? 'Challenge history' : 'Go back') + '</button>' +
      '<div class="challenge-top">' +
        '<section class="card detail-title-card">' +
          '<h1>' + U.escapeHTML(challenge.title) + '</h1>' +
          '<div class="detail-meta">' +
            '<span class="chip">' + PH.icon('clock', 'ico-sm') + U.fmtDate(U.dateKey(new Date(challenge.start)), 'month-day-year') + ' → ' + U.fmtDate(U.dateKey(new Date(challenge.end)), 'month-day-year') + '</span>' +
            (showsWeeks(challenge) ? '<span class="badge accent">Week ' + weekNo + ' of ' + challenge.weeks + '</span>' : '') +
            (challenge.status === 'scheduled' ? '<span class="badge accent">Scheduled</span>' : '') +
            '<span class="badge ' + (challenge.term === 'short' ? 'accent' : '') + '">' + (challenge.term === 'short' ? 'Short-term' : 'Long-term') + '</span>' +
            (challenge.status === 'overdue' ? '<span class="badge danger">Overdue</span>' : '') +
            (challenge.status === 'paused' ? '<span class="badge warning">Paused</span>' : '') +
            (readOnly ? '<span class="badge ' + (challenge.status === 'completed' ? 'success' : 'danger') + '">' + U.escapeHTML(challenge.status) + (challenge.reason ? ' · ' + U.escapeHTML(challenge.reason) : '') + '</span>' : '') +
          '</div>' +
          '<p class="detail-desc">' + (challenge.description ? U.escapeHTML(challenge.description) : '<span class="muted">No description.</span>') + '</p>' +
          (readOnly ? '<div class="modal-actions" style="justify-content:flex-start;margin-top:14px"><button class="btn danger sm" data-history-delete="' + challenge.id + '">' + PH.icon('trash', 'ico-sm') + 'Delete challenge</button></div>' : '') +
        '</section>' +
        rulesCard(challenge, readOnly) +
      '</div>' +
      '<div class="challenge-lower">' +
        '<div style="display:grid;gap:12px">' +
          (readOnly ? historyWeekCard(challenge, weekNo) + notesFor(challenge) : controlsCard(challenge, readOnly, weekNo) + notesFor(challenge)) +
        '</div>' +
        '<div style="display:grid;gap:12px">' + chartCard(challenge, weekNo, readOnly) + tracker + '</div>' +
      '</div>' +
      /* The summary belongs to a finished challenge only: it never appears on
         the Challenges page or on a running challenge. */
      (readOnly && PH.pages.summary ? PH.pages.summary.challengeHtml(challenge) : '');

    PH.hydrateIcons(el);
    el.querySelector('[data-go-back]').onclick = function () { PH.go(opts.history ? 'history' : 'challenges'); };

    if (readOnly) {
      const del = el.querySelector('[data-history-delete]');
      if (del) del.onclick = async function () {
        if (!PH.storage.state().ready) { PH.settings.openSettings(); return; }
        if (!(await PH.ui.confirm({ title: 'Delete this challenge?', message: 'Its archive in Challenge History/ stays on disk. Delete it there too if you want it gone.', confirmLabel: 'Delete', danger: true }))) return;
        PH.state.challenges = PH.state.challenges.filter(function (c) { return c.id !== challenge.id; });
        PH.store.commit();
        PH.go('history');
      };
      el.querySelectorAll('[data-chart]').forEach(function (btn) {
        btn.onclick = function () { challenge.chartView = btn.dataset.chart; PH.store.commit(); renderPage(el, id, opts); };
      });
      const weekSelect = el.querySelector('[data-week-select]');
      if (weekSelect) weekSelect.onchange = function () { challenge.viewWeek = Number(weekSelect.value); renderPage(el, id, opts); };
      if (PH.pages.summary) PH.pages.summary.bindChallenge(el);
      return;
    }

    /* add / delete rules */
    el.querySelectorAll('[data-add-rule]').forEach(function (btn) {
      btn.onclick = guard(async function () {
        const text = await PH.ui.promptModal({ title: 'Add a rule', label: 'Rule', placeholder: 'No phone before noon', confirmLabel: 'Add rule' });
        if (!text) return;
        challenge.rules = challenge.rules || [];
        challenge.rules.push({ id: U.uid('rule'), text: text, strikes: [] });
        PH.store.commit();
        PH.refresh();
      });
    });
    el.querySelectorAll('[data-del-rule]').forEach(function (btn) {
      btn.onclick = guard(async function () {
        if (!(await PH.ui.confirm({ title: 'Delete this rule?', message: 'Its strikes are removed too.', confirmLabel: 'Delete', danger: true }))) return;
        challenge.rules = challenge.rules.filter(function (r) { return r.id !== btn.dataset.delRule; });
        PH.store.commit();
        PH.refresh();
      });
    });

    /* strikes */
    el.querySelectorAll('[data-strike]').forEach(function (btn) {
      btn.onclick = guard(async function () {
        const chunks = btn.dataset.strike.split(':');
        const rule = challenge.rules.find(function (r) { return r.id === chunks[0]; });
        if (!rule) return;
        const index = Number(chunks[1]);
        rule.strikes = rule.strikes || [];
        const count = rule.strikes.length;
        if (index < count) {
          if (index === 2) { PH.ui.toast('The third strike cannot be undone.', 'err'); return; }
          rule.strikes = rule.strikes.slice(0, index);
          PH.store.commit();
          PH.refresh();
          return;
        }
        if (index === count && count === 2) {
          const confirmed = await PH.ui.confirm({
            title: 'Third strike on this rule?',
            message: 'The challenge ends immediately as Failed. This cannot be undone.',
            confirmLabel: 'End as failed', danger: true,
          });
          if (!confirmed) return;
          rule.strikes.push(U.todayKey());
          endChallenge(challenge, 'failed', '3 strikes on ' + rule.text);
          PH.go('history');
          return;
        }
        if (index === count) {
          rule.strikes.push(U.todayKey());
          PH.store.commit();
          PH.refresh();
        }
      });
    });

    /* controls */
    el.querySelectorAll('[data-day-state]').forEach(function (btn) {
      btn.onclick = guard(function () {
        const today = U.todayKey();
        if (btn.dataset.dayState === 'exempted') challenge.days[today] = 'exempted';
        else delete challenge.days[today];
        PH.scoring.cacheDay(today);
        PH.store.commit();
        PH.refresh();
      });
    });
    const weekSelect = el.querySelector('[data-week-select]');
    if (weekSelect) weekSelect.onchange = function () { challenge.viewWeek = Number(weekSelect.value); PH.store.commit(); renderPage(el, id, opts); };
    el.querySelectorAll('[data-chart]').forEach(function (btn) {
      btn.onclick = function () { challenge.chartView = btn.dataset.chart; PH.store.commit(); renderPage(el, id, opts); };
    });
    el.querySelectorAll('[data-end-challenge]').forEach(function (btn) {
      btn.onclick = guard(async function () {
        const status = btn.dataset.endChallenge;
        const confirmed = await PH.ui.confirm({
          title: status === 'completed' ? 'Mark challenge complete?' : 'Mark challenge failed?',
          message: 'It moves to Challenge history and frees its slot. This cannot be undone.',
          confirmLabel: status === 'completed' ? 'Complete' : 'Fail', danger: status === 'failed',
        });
        if (!confirmed) return;
        endChallenge(challenge, status, status === 'completed' ? 'Completed by the user' : 'Failed by the user');
        PH.go('history');
      });
    });

    /* habit tracker */
    el.querySelectorAll('[data-add-habit]').forEach(function (btn) {
      btn.onclick = guard(function () { openAddHabit(challenge, weekNo); });
    });
    el.querySelectorAll('[data-copy-week]').forEach(function (btn) {
      btn.onclick = guard(function () { openCopyWeekAny(challenge, weekNo); });
    });
    el.querySelectorAll('[data-habit-menu]').forEach(function (btn) {
      btn.onclick = guard(function () { openHabitMenu(challenge, weekNo, btn.dataset.habitMenu); });
    });
    el.querySelectorAll('[data-check]').forEach(function (btn) {
      btn.onclick = guard(function () {
        const key = btn.dataset.check;
        const today = U.todayKey();
        const exemptMode = (challenge.days || {})[today] === 'exempted';
        challenge.checks = challenge.checks || {};
        challenge.exempted = challenge.exempted || {};
        if (exemptMode) {
          if (challenge.exempted[key]) delete challenge.exempted[key];
          else { challenge.exempted[key] = today; delete challenge.checks[key]; }
        } else if (challenge.checks[key]) {
          delete challenge.checks[key];
        } else {
          challenge.checks[key] = new Date().toISOString();
          delete challenge.exempted[key];
        }
        PH.scoring.cacheDay(U.todayKey());
        PH.store.addInteraction(1);
        PH.store.commit();
        PH.refresh();
      });
    });
    el.querySelectorAll('[data-del-habit]').forEach(function (btn) {
      btn.onclick = guard(async function () {
        if (!(await PH.ui.confirm({ title: 'Remove this habit from week ' + weekNo + '?', message: 'Its checks for this week are removed. Other weeks stay.', confirmLabel: 'Remove', danger: true }))) return;
        const habit = (challenge.weekPlans[weekNo] || []).find(function (h) { return h.id === btn.dataset.delHabit; });
        challenge.weekPlans[weekNo] = (challenge.weekPlans[weekNo] || []).filter(function (h) { return h.id !== btn.dataset.delHabit; });
        Object.keys(challenge.checks || {}).forEach(function (key) {
          if (key.startsWith(weekNo + ':' + btn.dataset.delHabit + ':')) delete challenge.checks[key];
        });
        PH.store.commit();
        PH.refresh();
        if (habit) PH.ui.toast('Habit removed from week ' + weekNo, 'ok');
      });
    });

    /* bucket */
    el.querySelectorAll('[data-add-bucket]').forEach(function (btn) {
      btn.onclick = guard(function () {
        const categories = PH.state.categories || [];
        PH.ui.openModal({
          title: 'Add to the bucket list',
          subtitle: 'Pick the hobby the item belongs to, so its hours land in the right place.',
          body:
            '<div class="field"><label for="bk-text">Item</label><input class="input" id="bk-text" placeholder="Run a 10k" autofocus maxlength="80"></div>' +
            '<div class="field"><label for="bk-hobby">Hobby</label><div class="select-wrap"><select class="select" id="bk-hobby">' +
              '<option value="">No hobby</option>' + categories.map(function (cat) { return '<option value="' + cat.id + '">' + U.escapeHTML(cat.name) + '</option>'; }).join('') +
            '</select></div></div>',
          actions: [
            { label: 'Cancel', kind: 'ghost' },
            { label: 'Add item', kind: 'primary', onClick: function (modalEl) {
              const text = modalEl.querySelector('#bk-text').value.trim();
              if (!text) { PH.ui.toast('Name the item.', 'err'); return false; }
              challenge.bucket.push({
                id: U.uid('bucket'), text: text, doneAt: null,
                categoryId: modalEl.querySelector('#bk-hobby').value || null,
                week: showsWeeks(challenge) ? weekNo : undefined,
                hoursLog: [],
              });
              PH.store.commit();
              PH.refresh();
            } },
          ],
        });
      });
    });
    el.querySelectorAll('[data-bucket-hours]').forEach(function (btn) {
      btn.onclick = guard(function () {
        const item = (challenge.bucket || []).find(function (i) { return i.id === btn.dataset.bucketHours; });
        if (!item) return;
        const categories = PH.state.categories || [];
        PH.ui.openModal({
          title: 'Hours · ' + item.text,
          subtitle: 'The hours go to the hobby. No habit is created.',
          body:
            '<div class="field"><label for="bh-hours">Hours</label><input class="input" id="bh-hours" type="number" min="0.1" step="0.1" value="1" autofocus></div>' +
            '<div class="field"><label for="bh-date">Date</label><input class="input" type="date" id="bh-date" value="' + U.todayKey() + '"></div>' +
            '<div class="field"><label for="bh-hobby">Hobby</label><div class="select-wrap"><select class="select" id="bh-hobby">' +
              categories.map(function (cat) { return '<option value="' + cat.id + '"' + (cat.id === item.categoryId ? ' selected' : '') + '>' + U.escapeHTML(cat.name) + '</option>'; }).join('') +
            '</select></div>' +
            (!categories.length ? '<span class="hint">Create a hobby first, so these hours have a place to land.</span>' : '') + '</div>',
          dangerZone: (item.hoursLog || []).length ? '<button type="button" class="btn sm danger" id="bh-clear">Clear all hours</button>' : '',
          actions: [
            { label: 'Cancel', kind: 'ghost' },
            { label: 'Save hours', kind: 'primary', onClick: function (modalEl) {
              const hours = Number(modalEl.querySelector('#bh-hours').value);
              if (!(hours > 0)) { PH.ui.toast('Hours must be more than zero.', 'err'); return false; }
              const categoryId = modalEl.querySelector('#bh-hobby').value;
              if (!categoryId) { PH.ui.toast('Choose the hobby for these hours.', 'err'); return false; }
              item.categoryId = categoryId;
              item.hoursLog = item.hoursLog || [];
              item.hoursLog.push({ id: U.uid('hours'), hours: hours, date: modalEl.querySelector('#bh-date').value || U.todayKey() });
              PH.store.commit();
              PH.refresh();
            } },
          ],
          onMount: function (modalEl) {
            const clear = modalEl.querySelector('#bh-clear');
            if (clear) clear.onclick = async function () {
              if (!(await PH.ui.confirm({ title: 'Clear the hours on this item?', message: 'Its entries leave the activity log.', confirmLabel: 'Clear', danger: true }))) return;
              item.hoursLog = [];
              PH.store.commit();
              PH.ui.closeAllModals();
              PH.refresh();
            };
          },
        });
      });
    });
    el.querySelectorAll('[data-bucket-toggle]').forEach(function (btn) {
      btn.onclick = guard(function () {
        const item = challenge.bucket.find(function (i) { return i.id === btn.dataset.bucketToggle; });
        if (!item) return;
        const today = U.todayKey();
        const exemptMode = (challenge.days || {})[today] === 'exempted';
        challenge.exempted = challenge.exempted || {};
        const key = item.id + ':' + today;
        if (exemptMode) {
          if (challenge.exempted[key]) delete challenge.exempted[key];
          else { challenge.exempted[key] = today; item.doneAt = null; }
        } else if (challenge.exempted[key]) {
          delete challenge.exempted[key];
        } else {
          item.doneAt = item.doneAt ? null : new Date().toISOString();
        }
        PH.scoring.cacheDay(U.todayKey());
        PH.store.addInteraction(1);
        PH.store.commit();
        PH.refresh();
      });
    });
    el.querySelectorAll('[data-bucket-del]').forEach(function (btn) {
      btn.onclick = guard(async function () {
        if (!(await PH.ui.confirm({ title: 'Delete this item?', confirmLabel: 'Delete', danger: true }))) return;
        challenge.bucket = challenge.bucket.filter(function (i) { return i.id !== btn.dataset.bucketDel; });
        PH.store.commit();
        PH.refresh();
      });
    });
    el.querySelectorAll('[data-bucket-move]').forEach(function (btn) {
      btn.onclick = guard(function () {
        const parts = btn.dataset.bucketMove.split(':').map(Number);
        const index = parts[0], direction = parts[1];
        const target = index + direction;
        if (target < 0 || target >= challenge.bucket.length) return;
        const moved = challenge.bucket.splice(index, 1)[0];
        challenge.bucket.splice(target, 0, moved);
        PH.store.commit();
        PH.refresh();
      });
    });

    /* skills */
    el.querySelectorAll('[data-add-skill]').forEach(function (btn) {
      btn.onclick = guard(function () {
        PH.ui.openModal({
          title: 'Add a skill',
          body:
            '<div class="field"><label for="skill-name">Skill</label><input class="input" id="skill-name" placeholder="Piano" autofocus maxlength="48"></div>' +
            '<div class="form-grid"><div class="field"><label for="skill-category">Hobby</label><div class="select-wrap"><select class="select" id="skill-category">' +
              '<option value="">None</option>' + PH.state.categories.map(function (cat) { return '<option value="' + cat.id + '">' + U.escapeHTML(cat.name) + '</option>'; }).join('') +
            '</select></div></div>' +
            '<div class="field"><label for="skill-color">Colour</label><input type="color" id="skill-color" value="' + (PH.state.categories[0] ? PH.state.categories[0].color : '#8b5cf6') + '"></div></div>' +
            '<div class="field"><label for="skill-max">Maximum hours <span class="tiny muted">· optional</span></label>' +
              '<input class="input" id="skill-max" type="number" min="0.5" step="0.5" placeholder="No limit">' +
              '<span class="hint">The timer stops by itself at this goal. Hours land in the chosen hobby.</span></div>',
          actions: [
            { label: 'Cancel', kind: 'ghost' },
            {
              label: 'Add skill', kind: 'primary',
              onClick: function (modalEl) {
                const name = modalEl.querySelector('#skill-name').value.trim();
                if (!name) { PH.ui.toast('Name the skill.', 'err'); return false; }
                const max = Number(modalEl.querySelector('#skill-max').value);
                challenge.skills.push({
                  id: U.uid('skill'), name: name,
                  categoryId: modalEl.querySelector('#skill-category').value || null,
                  color: modalEl.querySelector('#skill-color').value,
                  maxHours: max > 0 ? max : null,
                  week: showsWeeks(challenge) ? weekNo : undefined,
                  sessions: [], adjustments: [],
                });
                PH.store.commit();
                PH.refresh();
              },
            },
          ],
        });
      });
    });
    el.querySelectorAll('[data-skill-start]').forEach(function (btn) {
      btn.onclick = guard(function () {
        const skill = challenge.skills.find(function (s) { return s.id === btn.dataset.skillStart; });
        if (!skill) return;
        challenge.skills.forEach(function (s) { if (s.runningStart) stopSkill(challenge, s, true); });
        skill.runningStart = new Date().toISOString();
        PH.store.commit();
        PH.refresh();
        PH.ui.toast('Timer started', 'ok');
      });
    });
    el.querySelectorAll('[data-skill-stop]').forEach(function (btn) {
      btn.onclick = guard(function () {
        const skill = challenge.skills.find(function (s) { return s.id === btn.dataset.skillStop; });
        if (!skill) return;
        stopSkill(challenge, skill, true);
        PH.store.commit();
        PH.refresh();
        PH.ui.toast('Session saved', 'ok');
      });
    });
    el.querySelectorAll('[data-skill-goal]').forEach(function (btn) {
      btn.onclick = guard(function () {
        const skill = challenge.skills.find(function (s) { return s.id === btn.dataset.skillGoal; });
        if (!skill) return;
        PH.ui.openModal({
          title: 'Hour goal · ' + skill.name,
          subtitle: 'The timer stops by itself when this many hours are reached.',
          body: '<div class="field"><label for="skill-goal-hours">Maximum hours</label>' +
            '<input class="input" id="skill-goal-hours" type="number" min="0" step="0.5" value="' + (Number(skill.maxHours) || '') + '" placeholder="No limit" autofocus></div>',
          actions: [
            { label: 'Cancel', kind: 'ghost' },
            { label: 'Save goal', kind: 'primary', onClick: function (modalEl) {
              const value = Number(modalEl.querySelector('#skill-goal-hours').value);
              skill.maxHours = value > 0 ? value : null;
              PH.store.commit();
              PH.refresh();
            } },
          ],
        });
      });
    });
    el.querySelectorAll('[data-skill-manual]').forEach(function (btn) {
      btn.onclick = guard(function () {
        const skill = challenge.skills.find(function (s) { return s.id === btn.dataset.skillManual; });
        if (!skill) return;
        PH.ui.openModal({
          title: 'Adjust time · ' + skill.name,
          body: '<div class="field"><label for="manual-minutes">Minutes to add or subtract</label><input class="input" type="number" id="manual-minutes" min="1" step="1" value="15" autofocus></div>',
          actions: [
            { label: 'Cancel', kind: 'ghost' },
            { label: 'Subtract', kind: 'danger', onClick: function (el2) { return apply(-1, el2); } },
            { label: 'Add', kind: 'primary', onClick: function (el2) { return apply(1, el2); } },
          ],
        });
        async function apply(sign, el2) {
          const minutes = Math.abs(Number(el2.querySelector('#manual-minutes').value));
          if (!minutes) return false;
          if (sign < 0) {
            const confirmed = await PH.ui.confirm({ title: 'Subtract ' + minutes + ' minutes?', message: 'This is logged against the skill.', confirmLabel: 'Subtract', danger: true });
            if (!confirmed) return false;
          }
          skill.adjustments = skill.adjustments || [];
          skill.adjustments.push({ id: U.uid('adj'), seconds: sign * minutes * 60, at: new Date().toISOString() });
          PH.store.commit();
          PH.refresh();
        }
      });
    });
    el.querySelectorAll('[data-del-skill]').forEach(function (btn) {
      btn.onclick = guard(async function () {
        if (!(await PH.ui.confirm({ title: 'Delete this skill?', message: 'Its sessions are removed.', confirmLabel: 'Delete', danger: true }))) return;
        challenge.skills = challenge.skills.filter(function (s) { return s.id !== btn.dataset.delSkill; });
        PH.store.commit();
        PH.refresh();
      });
    });

    /* progress */
    el.querySelectorAll('[data-add-progress]').forEach(function (btn) {
      btn.onclick = guard(function () {
        PH.ui.openModal({
          title: 'Add a progress item',
          body:
            '<div class="field"><label for="progress-name">Item</label><input class="input" id="progress-name" placeholder="Homepage" autofocus maxlength="48"></div>' +
            '<div class="form-grid"><div class="field"><label for="progress-category">Hobby</label><div class="select-wrap"><select class="select" id="progress-category">' +
              '<option value="">None</option>' + PH.state.categories.map(function (cat) { return '<option value="' + cat.id + '">' + U.escapeHTML(cat.name) + '</option>'; }).join('') +
            '</select></div></div>' +
            '<div class="field"><label for="progress-color">Colour</label><input type="color" id="progress-color" value="' + (PH.state.categories[0] ? PH.state.categories[0].color : '#8b5cf6') + '"></div></div>' +
            '<div class="field"><label for="progress-time">Time for this task <span class="tiny muted">· hours</span></label>' +
              '<input class="input" id="progress-time" type="number" min="0.1" step="0.1" placeholder="No time">' +
              '<span class="hint">The time is logged to the hobby once, when the task reaches 100%. A hobby is required when a time is set.</span></div>',
          actions: [
            { label: 'Cancel', kind: 'ghost' },
            {
              label: 'Add item', kind: 'primary',
              onClick: function (el2) {
                const name = el2.querySelector('#progress-name').value.trim();
                if (!name) { PH.ui.toast('Name the item.', 'err'); return false; }
                const categoryId = el2.querySelector('#progress-category').value || null;
                const timeHours = Number(el2.querySelector('#progress-time').value) || 0;
                if (timeHours > 0 && !categoryId) { PH.ui.toast('Choose the hobby for this task’s time.', 'err'); return false; }
                challenge.progress.push({
                  id: U.uid('progress'), name: name,
                  categoryId: categoryId,
                  color: el2.querySelector('#progress-color').value,
                  timeHours: timeHours > 0 ? timeHours : null,
                  week: showsWeeks(challenge) ? weekNo : undefined,
                  value: 0, history: [{ at: new Date().toISOString(), value: 0 }],
                });
                PH.store.commit();
                PH.refresh();
              },
            },
          ],
        });
      });
    });
    function setProgress(item, value) {
      const next = U.clamp(Math.round(value), 0, 100);
      if (next === item.value) return;
      item.value = next;
      item.history = item.history || [];
      item.history.push({ at: new Date().toISOString(), value: next });
      PH.scoring.cacheDay(U.todayKey());
      PH.store.addInteraction(1);
      PH.store.commit();
      PH.refresh();
    }
    el.querySelectorAll('[data-progress-step]').forEach(function (btn) {
      btn.onclick = guard(function () {
        const parts = btn.dataset.progressStep.split(':');
        const item = challenge.progress.find(function (i) { return i.id === parts[0]; });
        if (item) setProgress(item, (item.value || 0) + Number(parts[1]));
      });
    });
    el.querySelectorAll('[data-progress-value]').forEach(function (input) {
      input.onchange = guard(function () {
        const item = challenge.progress.find(function (i) { return i.id === input.dataset.progressValue; });
        if (item) setProgress(item, Number(input.value));
      });
    });
    el.querySelectorAll('[data-del-progress]').forEach(function (btn) {
      btn.onclick = guard(async function () {
        if (!(await PH.ui.confirm({ title: 'Delete this progress item?', confirmLabel: 'Delete', danger: true }))) return;
        challenge.progress = challenge.progress.filter(function (i) { return i.id !== btn.dataset.delProgress; });
        PH.store.commit();
        PH.refresh();
      });
    });

    bindDragList(el, challenge);
    startLiveTimers(el, challenge);
  }

  function stopSkill(challenge, skill, addToFocus) {
    if (!skill.runningStart) return 0;
    const start = new Date(skill.runningStart);
    const seconds = Math.max(0, Math.round((Date.now() - start.getTime()) / 1000));
    skill.sessions = skill.sessions || [];
    if (seconds > 0) {
      skill.sessions.push({ id: U.uid('session'), start: skill.runningStart, end: new Date().toISOString(), seconds: seconds });
      if (addToFocus) PH.store.addTimerSeconds(seconds);
    }
    skill.runningStart = null;
    return seconds;
  }

  let liveTimerHandle = null;
  function startLiveTimers(el, challenge) {
    clearInterval(liveTimerHandle);
    const timers = Array.from(el.querySelectorAll('[data-live-timer]'));
    if (!timers.length) return;
    liveTimerHandle = setInterval(function () {
      timers.forEach(function (node) {
        const start = new Date(node.dataset.start);
        const seconds = Math.max(0, Math.round((Date.now() - start.getTime()) / 1000));
        node.textContent = U.timerLabel(seconds);
      });
    }, 1000);
  }

  /* ------------------------------ challenges page --------------------------- */
  /* A challenge file can come from the app or from another browser profile and
     it carries both running and finished challenges. Importing never replaces
     what is here: a challenge is skipped when its id, or its title and start
     date, already exists. */
  async function importChallengesFile() {
    const files = await PH.ui.pickFiles('.json,application/json');
    if (!files.length) return;
    try {
      const added = await PH.data.importFile('challenges', files[0]);
      reconcile();
      PH.store.commit();
      PH.refresh();
      PH.ui.toast(added
        ? 'Imported ' + added + (added === 1 ? ' challenge' : ' challenges') + ', with their hobbies. Nothing here was replaced.'
        : 'Those challenges are already here.', 'ok');
    } catch (error) { PH.ui.toast('Import failed: ' + ((error && error.message) || error), 'err'); }
  }

  function render(el) {
    el.innerHTML =
      PH.ui.storageBanner() +
      '<div class="page-head">' +
        '<div class="grow"><h1 class="page-title">Challenges</h1>' +
        '<p class="page-sub">Seven to 120 days of focused work. Track habits, items, skills and goals.</p></div>' +
      '</div>' +
      '<div id="challenges-section"></div>';
    renderSection(el.querySelector('#challenges-section'));
  }

  PH.pages.challenges = {
    render: render,
    renderSection: renderSection,
    renderPage: renderPage,
    openEditor: openEditor,
    openRoutineModal: openRoutineModal,
    reconcile: reconcile,
    limitFor: limitFor,
    activeForSlots: activeForSlots,
    openBannerImageEditor: openBannerImageEditor,
    endChallenge: endChallenge,
    weekDates: weekDates,
    caption: caption,
    TYPES: TYPES,
  };
})();
