/* PolyHex — the data files.
   Challenges, habits, the journal index and the profile live in the account
   layer, which is localStorage. A phone can clear that store, or cut a save
   short when the app is swiped away, and the work looked gone. These files are
   the durable copy: they are written into the same root folder as the notes, so
   they land in a picked folder, in private app storage, and in an exported zip.
   At boot a file is read back only when the account layer has nothing to show,
   so nothing is ever overwritten with an older copy.

   Data/analysis.json is the Analysis page in file form: every hobby, every
   habit, the logged hours, the completed count and the section (mind, body,
   soul) each one sits in. The challenges travel with it, because the hours in
   Analysis are counted from the challenges' weekly plans. */
(function () {
  'use strict';
  const PH = (window.PH = window.PH || {});
  const U = PH.util;

  const DIR = 'Data';
  const FORMAT = 'polyhex.data.v1';
  const KINDS = ['challenges', 'hobbies', 'journals', 'profile', 'analysis'];
  const SECTIONS = ['mind', 'body', 'soul'];
  const FILES = {
    challenges: DIR + '/challenges.json',
    hobbies: DIR + '/hobbies.json',
    journals: DIR + '/journals.json',
    profile: DIR + '/profile.json',
    analysis: DIR + '/analysis.json',
  };

  let timer = null;
  let started = false;

  function ready() { return !!(PH.storage && PH.storage.state().ready); }
  function hoursOf(seconds) { return Math.round((Math.max(0, seconds || 0) / 3600) * 10) / 10; }

  function snapshot(kind) {
    const s = PH.state;
    if (kind === 'challenges') {
      return {
        challenges: s.challenges || [],
        categories: s.categories || [],
      };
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
    if (kind === 'analysis') {
      return analysisSnapshot();
    }
    return {
      profile: s.profile || null,
      theme: s.theme || {},
      spaces: s.spaces || [],
      activeSpaceId: s.activeSpaceId || null,
      settings: s.settings || {},
    };
  }

  /* ------------------------------- analysis -------------------------------- */
  /* Everything the Analysis page shows, in one object: habits and hobbies with
     their section, the hours behind them, the completion count and the totals.
     `sections` answers “where was this placed — mind, body or soul”. */
  function analysisSnapshot() {
    const s = PH.state;
    const scoring = PH.scoring || {};
    const rows = new Map();

    function habitRow(name, section, categoryId, source) {
      const key = String(section || 'mind') + '|' + String(name || '').toLowerCase();
      let row = rows.get(key);
      if (!row) {
        row = {
          name: name, section: section || 'mind', categoryId: categoryId || '',
          category: '', seconds: 0, hours: 0, completions: 0, source: source || 'challenge',
        };
        rows.set(key, row);
      }
      if (categoryId && !row.categoryId) row.categoryId = categoryId;
      return row;
    }

    (s.challenges || []).forEach(function (challenge) {
      Object.keys(challenge.weekPlans || {}).forEach(function (week) {
        (challenge.weekPlans[week] || []).forEach(function (habit) {
          const category = PH.store.categoryById(habit.categoryId);
          const section = habit.section || (category && category.section) || challenge.section || 'mind';
          const row = habitRow(habit.name, section, habit.categoryId, 'challenge');
          if (scoring.habitTime) row.seconds += scoring.habitTime(challenge, Number(week), habit);
        });
      });
    });

    (s.routines || []).forEach(function (routine) {
      const category = PH.store.categoryById(routine.categoryId);
      const section = routine.section || (category && category.section) || 'mind';
      const row = habitRow(routine.name, section, routine.categoryId, 'routine');
      if (scoring.routineSeconds) row.seconds += scoring.routineSeconds(routine);
    });

    const habits = Array.from(rows.values()).map(function (row) {
      const category = PH.store.categoryById(row.categoryId);
      row.category = category ? category.name : '';
      row.seconds = Math.round(row.seconds);
      row.hours = hoursOf(row.seconds);
      row.completions = scoring.habitCompletions ? scoring.habitCompletions(row.name) : 0;
      return row;
    }).sort(function (a, b) { return b.seconds - a.seconds; });

    const hobbies = (s.categories || []).map(function (category) {
      const seconds = scoring.categoryTime ? Math.round(scoring.categoryTime(category.id)) : 0;
      return {
        id: category.id,
        name: category.name,
        section: category.section || 'mind',
        color: category.color || '',
        seconds: seconds,
        hours: hoursOf(seconds),
        habits: habits.filter(function (habit) { return habit.categoryId === category.id; }),
      };
    });

    const sections = {};
    SECTIONS.forEach(function (section) {
      const ownHabits = habits.filter(function (habit) { return habit.section === section; });
      const ownHobbies = hobbies.filter(function (hobby) { return hobby.section === section; });
      const seconds = ownHabits.reduce(function (sum, habit) { return sum + habit.seconds; }, 0);
      sections[section] = {
        habits: ownHabits,
        hobbies: ownHobbies,
        seconds: seconds,
        hours: hoursOf(seconds),
      };
    });

    const totalSeconds = habits.reduce(function (sum, habit) { return sum + habit.seconds; }, 0);
    return {
      generatedAt: new Date().toISOString(),
      sections: sections,
      habits: habits,
      hobbies: hobbies,
      totals: {
        seconds: totalSeconds,
        hours: hoursOf(totalSeconds),
        habits: habits.length,
        hobbies: hobbies.length,
        sections: { mind: sections.mind.hours, body: sections.body.hours, soul: sections.soul.hours },
      },
      /* The source rows travel too, so importing this file into the other
         shell rebuilds the same Analysis instead of only its numbers. */
      categories: s.categories || [],
      routines: s.routines || [],
      goals: s.goals || { mind: [], body: [], soul: [] },
      descriptions: s.descriptions || {},
      challenges: s.challenges || [],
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

  /* ------------------------------- merging --------------------------------- */
  /* Every merge below only adds what is missing. A file from another device must
     never delete work that is already here. */
  function mergeCategories(list) {
    const s = PH.state;
    if (!Array.isArray(s.categories)) s.categories = [];
    const byName = new Map();
    s.categories.forEach(function (category) {
      byName.set(String(category && category.name || '').toLowerCase().trim(), category);
    });
    let added = 0;
    (Array.isArray(list) ? list : []).forEach(function (category) {
      if (!category || !category.name) return;
      const key = String(category.name).toLowerCase().trim();
      if (!key) return;
      const existing = byName.get(key);
      if (existing) {
        /* A category that is already here keeps its identity; a missing section
           or colour is filled in from the incoming copy. */
        if (!existing.section && category.section) existing.section = category.section;
        if (!existing.color && category.color) existing.color = category.color;
        return;
      }
      const copy = Object.assign({}, category);
      if (!copy.id) copy.id = U.uid('category');
      if (!copy.section) copy.section = 'mind';
      s.categories.push(copy);
      byName.set(key, copy);
      added += 1;
    });
    return added;
  }

  function mergeRoutines(list) {
    const s = PH.state;
    if (!Array.isArray(s.routines)) s.routines = [];
    const seen = new Set(s.routines.map(function (routine) { return String(routine && routine.name || '').toLowerCase().trim(); }));
    let added = 0;
    (Array.isArray(list) ? list : []).forEach(function (routine) {
      const key = String(routine && routine.name || '').toLowerCase().trim();
      if (!routine || !key || seen.has(key)) return;
      seen.add(key);
      const copy = Object.assign({}, routine);
      if (!copy.id) copy.id = U.uid('routine');
      s.routines.push(copy);
      added += 1;
    });
    return added;
  }

  function mergeGoals(goals) {
    if (!goals || typeof goals !== 'object') return 0;
    const s = PH.state;
    if (!s.goals || typeof s.goals !== 'object') s.goals = { mind: [], body: [], soul: [] };
    let added = 0;
    SECTIONS.forEach(function (section) {
      if (!Array.isArray(s.goals[section])) s.goals[section] = [];
      const names = new Set(s.goals[section].map(function (goal) {
        return String(goal && (goal.text || goal.name || goal.title) || '').toLowerCase().trim();
      }));
      (Array.isArray(goals[section]) ? goals[section] : []).forEach(function (goal) {
        const key = String(goal && (goal.text || goal.name || goal.title) || '').toLowerCase().trim();
        if (!goal || !key || names.has(key)) return;
        names.add(key);
        const copy = Object.assign({}, goal);
        if (!copy.id) copy.id = U.uid('goal');
        s.goals[section].push(copy);
        added += 1;
      });
    });
    return added;
  }

  function mergeDescriptions(descriptions) {
    if (!descriptions || typeof descriptions !== 'object') return 0;
    const s = PH.state;
    if (!s.descriptions || typeof s.descriptions !== 'object') s.descriptions = { mind: '', body: '', soul: '' };
    let added = 0;
    SECTIONS.forEach(function (section) {
      const incoming = String(descriptions[section] || '').trim();
      if (!incoming) return;
      if (String(s.descriptions[section] || '').trim()) return;
      s.descriptions[section] = incoming;
      added += 1;
    });
    return added;
  }

  function challengeSignature(challenge) {
    if (!challenge) return '';
    const start = challenge.start ? U.dateKey(new Date(challenge.start)) : '';
    return String(challenge.title || '').toLowerCase().trim() + '|' + start;
  }

  function mergeChallenges(list) {
    const s = PH.state;
    if (!Array.isArray(s.challenges)) s.challenges = [];
    const ids = new Set(s.challenges.map(function (challenge) { return challenge && challenge.id; }));
    const signatures = new Set(s.challenges.map(challengeSignature).filter(Boolean));
    let added = 0;
    (Array.isArray(list) ? list : []).forEach(function (challenge) {
      if (!challenge || typeof challenge !== 'object') return;
      if (challenge.id && ids.has(challenge.id)) return;
      const signature = challengeSignature(challenge);
      /* The same challenge exported from another device can carry a different
         id; its title and start date are what identify it. */
      if (signature && signatures.has(signature)) return;
      const copy = Object.assign({}, challenge);
      if (!copy.id) copy.id = U.uid('challenge');
      ids.add(copy.id);
      if (signature) signatures.add(signature);
      s.challenges.push(copy);
      added += 1;
    });
    return added;
  }

  function mergeAnalysis(data) {
    const source = data && typeof data === 'object' ? data : {};
    let added = 0;
    added += mergeCategories(source.categories);
    added += mergeRoutines(source.routines);
    added += mergeGoals(source.goals);
    added += mergeDescriptions(source.descriptions);
    added += mergeChallenges(source.challenges);
    return added;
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
        const empty = !SECTIONS.some(function (key) {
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
    /* The analysis file is the fallback for a workspace whose Analysis is still
       empty: a file copied from the other shell fills it in, challenges and all,
       so the hours match the habits they came from. */
    const analysisEmpty = !(s.categories || []).length && !(s.routines || []).length
      && !SECTIONS.some(function (key) { return (s.goals && s.goals[key] || []).length; })
      && !SECTIONS.some(function (key) { return String((s.descriptions || {})[key] || '').trim(); });
    if (analysisEmpty) {
      const file = await readFileJSON(FILES.analysis);
      if (sameWorkspace(file) && file && file.data) adopted += mergeAnalysis(file.data);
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
    if (kind === 'challenges') {
      out.challenges = PH.state.challenges || [];
      /* Hobbies travel with the challenges: a habit's hours only appear in
         Analysis when its category exists there too. */
      out.categories = PH.state.categories || [];
    } else if (kind === 'hobbies') Object.assign(out, snapshot('hobbies'));
    else if (kind === 'journals') out.entries = PH.state.journals || [];
    else if (kind === 'analysis') Object.assign(out, analysisSnapshot());
    return out;
  }

  function importHobbies(payload) {
    const data = unwrap(payload);
    const added = mergeCategories(data.categories) + mergeRoutines(data.routines) + mergeGoals(data.goals);
    if (added) { PH.store.commit(); schedule(); }
    return added;
  }

  function importChallenges(payload) {
    const data = unwrap(payload);
    const list = Array.isArray(data.challenges) ? data.challenges : (Array.isArray(data) ? data : []);
    const added = mergeCategories(data.categories) + mergeChallenges(list);
    if (added) { PH.store.commit(); schedule(); }
    return added;
  }

  function importAnalysis(payload) {
    const added = mergeAnalysis(unwrap(payload));
    if (added) { PH.store.commit(); schedule(); }
    return added;
  }

  function importKind(kind, payload) {
    if (kind === 'hobbies') return importHobbies(payload);
    if (kind === 'challenges') return importChallenges(payload);
    if (kind === 'analysis') return importAnalysis(payload);
    return 0;
  }

  /* One file, saved where the user can reach it. A real folder gets the file
     beside the Data/ files; a browser without one gets a download instead. */
  async function saveFile(kind) {
    const name = 'polyhex-' + kind + '-' + U.todayKey() + '.json';
    const text = JSON.stringify(bundle(kind), null, 2);
    const st = PH.storage.state();
    if (st.ready && (st.kind === 'folder' || st.kind === 'saf')) {
      try {
        await PH.storage.writeFile(name, text);
        return { name: name, saved: true };
      } catch (error) { /* a download still works */ }
    }
    U.downloadBlob(new Blob([text], { type: 'application/json' }), name);
    return { name: name, saved: false };
  }

  async function importFile(kind, file) {
    const text = await U.readFileText(file);
    return importKind(kind, JSON.parse(text));
  }

  PH.data = {
    DIR: DIR,
    FILES: FILES,
    KINDS: KINDS,
    bundle: bundle,
    analysis: analysisSnapshot,
    importKind: importKind,
    importFile: importFile,
    saveFile: saveFile,
    restore: restore,
    start: start,
    save: schedule,
    flush: flush,
  };
})();
