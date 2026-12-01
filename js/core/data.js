/* PolyHex — the data files.
   Challenges, habits, the journal index and the profile live in the account
   layer, which is localStorage. A phone can clear that store, or cut a save
   short when the app is swiped away, and the work looked gone. These files are
   the durable copy: they are written into the same root folder as the notes, so
   they land in a picked folder, in private app storage, and in an exported zip.
   At boot a file is read back only when the account layer has nothing to show,
   so nothing is ever overwritten with an older copy. */
(function () {
  'use strict';
  const PH = (window.PH = window.PH || {});
  const U = PH.util;

  const DIR = 'Data';
  const FORMAT = 'polyhex.data.v1';
  const KINDS = ['challenges', 'hobbies', 'journals', 'profile'];
  const FILES = {
    challenges: DIR + '/challenges.json',
    hobbies: DIR + '/hobbies.json',
    journals: DIR + '/journals.json',
    profile: DIR + '/profile.json',
  };

  let timer = null;
  let started = false;

  function ready() { return !!(PH.storage && PH.storage.state().ready); }

  function snapshot(kind) {
    const s = PH.state;
    if (kind === 'challenges') {
      return { challenges: s.challenges || [], categories: s.categories || [] };
    }
    if (kind === 'hobbies') {
      return {
        routines: s.routines || [],
        categories: s.categories || [],
        goals: s.goals || { mind: [], body: [], soul: [] },
        descriptions: s.descriptions || {},
        hobbies: (PH.store && PH.store.allHobbies) ? PH.store.allHobbies() : [],
      };
    }
    if (kind === 'journals') {
      return { entries: s.journals || [] };
    }
    return {
      profile: s.profile || null,
      theme: s.theme || {},
      spaces: s.spaces || [],
      activeSpaceId: s.activeSpaceId || null,
      settings: s.settings || {},
    };
  }

  function wrap(kind) {
    return {
      format: FORMAT,
      kind: kind,
      workspace: (PH.state.profile && PH.state.profile.name) || '',
      updatedAt: new Date().toISOString(),
      data: snapshot(kind),
    };
  }

  async function write(kind) {
    if (!ready()) return false;
    try {
      await PH.storage.writeFile(FILES[kind], JSON.stringify(wrap(kind), null, 2));
      return true;
    } catch (error) {
      /* A full device must not turn a save into an error dialog: the account
         layer still holds the data and the next save tries again. */
      console.warn('PolyHex data file not written: ' + FILES[kind], error);
      return false;
    }
  }

  async function flush() {
    timer = null;
    if (!ready()) return 0;
    let count = 0;
    for (const kind of KINDS) {
      if (await write(kind)) count += 1;
    }
    return count;
  }

  /* Called on every account change; typing in a challenge must not write four
     files a keystroke. */
  function schedule() {
    clearTimeout(timer);
    timer = setTimeout(flush, 1200);
  }

  async function readFileJSON(path) {
    try {
      return JSON.parse(await PH.storage.readFile(path));
    } catch (error) { return null; }
  }

  /* A file written by another workspace in the same folder must not land in
     this one just because this account happens to be empty. The workspace name
     is what a user retypes after a cleared store, so it is the one key that
     survives; a file with no name at all is still trusted. */
  function sameWorkspace(file) {
    const saved = String((file && file.workspace) || '').trim().toLowerCase();
    const mine = String((PH.state.profile && PH.state.profile.name) || '').trim().toLowerCase();
    return !saved || !mine || saved === mine;
  }

  /* Only a gap is filled: an empty account adopts the file, a populated one is
     left alone. That is what makes a cleared browser store or a reinstalled app
     find its challenges again without letting an old file undo newer work. */
  async function restore() {
    if (!ready()) return 0;
    const s = PH.state;
    let adopted = 0;
    if (!(s.challenges || []).length) {
      const file = await readFileJSON(FILES.challenges);
      const items = sameWorkspace(file) && file && file.data && file.data.challenges;
      if (Array.isArray(items) && items.length) {
        s.challenges = items;
        if (Array.isArray(file.data.categories) && !(s.categories || []).length) s.categories = file.data.categories;
        adopted += items.length;
      }
    }
    if (!(s.routines || []).length) {
      const file = await readFileJSON(FILES.hobbies);
      const data = (sameWorkspace(file) && file && file.data) || {};
      if (Array.isArray(data.routines) && data.routines.length) {
        s.routines = data.routines;
        adopted += data.routines.length;
      }
      if (Array.isArray(data.categories) && data.categories.length && !(s.categories || []).length) {
        s.categories = data.categories;
      }
      if (data.goals && typeof data.goals === 'object') {
        const empty = !['mind', 'body', 'soul'].some(function (key) {
          return (s.goals && s.goals[key] || []).length;
        });
        if (empty) s.goals = data.goals;
      }
    }
    if (!(s.journals || []).length) {
      const file = await readFileJSON(FILES.journals);
      const entries = sameWorkspace(file) && file && file.data && file.data.entries;
      if (Array.isArray(entries) && entries.length) {
        s.journals = entries;
        adopted += entries.length;
      }
    }
    if (adopted) {
      PH.store.saveNow();
      if (PH.ui && PH.ui.toast) {
        PH.ui.toast('Restored ' + adopted + (adopted === 1 ? ' saved item' : ' saved items') + ' from your data files.', 'ok');
      }
    }
    return adopted;
  }

  async function start() {
    if (started) return;
    started = true;
    if (!ready()) return;
    try { await PH.storage.mkdir(DIR); } catch (error) { /* the write creates it */ }
    await flush();
    /* store.subscribe runs on every commit, which is the moment the account
       layer changes. */
    if (PH.store && PH.store.subscribe) PH.store.subscribe(schedule);
    document.addEventListener('visibilitychange', function () {
      if (document.visibilityState === 'hidden') { clearTimeout(timer); flush(); }
    });
    window.addEventListener('pagehide', function () { clearTimeout(timer); flush(); });
  }

  /* ----------------------- carrying data to the other device ----------------- */
  function unwrap(payload) {
    if (!payload || typeof payload !== 'object') return {};
    return payload.data && typeof payload.data === 'object' ? payload.data : payload;
  }

  function bundle(kind) {
    const out = { format: 'polyhex.' + kind + '.v1', exportedAt: new Date().toISOString(), workspace: (PH.state.profile && PH.state.profile.name) || '' };
    if (kind === 'challenges') out.challenges = PH.state.challenges || [];
    else if (kind === 'hobbies') Object.assign(out, snapshot('hobbies'));
    else if (kind === 'journals') out.entries = PH.state.journals || [];
    return out;
  }

  /* Merging never deletes: a habit or challenge already on this device keeps
     its place, and only names it does not have are added. */
  function importHobbies(payload) {
    const data = unwrap(payload);
    const s = PH.state;
    if (!Array.isArray(s.routines)) s.routines = [];
    if (!Array.isArray(s.categories)) s.categories = [];
    if (!s.goals || typeof s.goals !== 'object') s.goals = { mind: [], body: [], soul: [] };
    let added = 0;
    const seen = new Set(s.routines.map(function (r) { return String(r.name || '').toLowerCase().trim(); }));
    (data.routines || []).forEach(function (routine) {
      const key = String(routine && routine.name || '').toLowerCase().trim();
      if (!key || seen.has(key)) return;
      seen.add(key);
      s.routines.push(routine);
      added += 1;
    });
    const seenCat = new Set(s.categories.map(function (c) { return String(c.name || '').toLowerCase().trim(); }));
    (data.categories || []).forEach(function (category) {
      const key = String(category && category.name || '').toLowerCase().trim();
      if (!key || seenCat.has(key)) return;
      seenCat.add(key);
      s.categories.push(category);
      added += 1;
    });
    if (data.goals && typeof data.goals === 'object') {
      ['mind', 'body', 'soul'].forEach(function (section) {
        if (!Array.isArray(s.goals[section])) s.goals[section] = [];
        const names = new Set(s.goals[section].map(function (goal) { return String(goal.name || goal.title || '').toLowerCase(); }));
        (data.goals[section] || []).forEach(function (goal) {
          const key = String(goal && (goal.name || goal.title) || '').toLowerCase();
          if (key && names.has(key)) return;
          names.add(key);
          s.goals[section].push(goal);
          added += 1;
        });
      });
    }
    if (added) { PH.store.commit(); schedule(); }
    return added;
  }

  function importChallenges(payload) {
    const data = unwrap(payload);
    const list = Array.isArray(data.challenges) ? data.challenges : (Array.isArray(data) ? data : []);
    if (!Array.isArray(PH.state.challenges)) PH.state.challenges = [];
    const ids = new Set(PH.state.challenges.map(function (challenge) { return challenge.id; }));
    let added = 0;
    list.forEach(function (challenge) {
      if (!challenge || typeof challenge !== 'object') return;
      if (challenge.id && ids.has(challenge.id)) return;
      const copy = Object.assign({}, challenge);
      if (!copy.id) copy.id = U.uid('challenge');
      ids.add(copy.id);
      PH.state.challenges.push(copy);
      added += 1;
    });
    if (added) { PH.store.commit(); schedule(); }
    return added;
  }

  function importKind(kind, payload) {
    if (kind === 'hobbies') return importHobbies(payload);
    if (kind === 'challenges') return importChallenges(payload);
    return 0;
  }

  PH.data = {
    DIR: DIR,
    FILES: FILES,
    KINDS: KINDS,
    bundle: bundle,
    importKind: importKind,
    restore: restore,
    start: start,
    save: schedule,
    flush: flush,
  };
})();
