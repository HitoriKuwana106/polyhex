// Challenge Summary, routine analysis, the history week picker and the two
// reported bugs (ring band at a decimal score, Poly Notes painting over another
// tab). Runs against the local build.
//   node tools/verify-summary.mjs
//   BASE=https://polyhex.vercel.app node tools/verify-summary.mjs
import { spawn } from 'node:child_process';
import os from 'node:os';
import path from 'node:path';
import { chromium } from 'playwright';

const port = 4583 + Math.floor(Math.random() * 200);
const server = process.env.BASE ? null : spawn(process.execPath, ['tools/serve.mjs', String(port)], { stdio: 'ignore' });
const base = process.env.BASE || `http://127.0.0.1:${port}`;
if (!process.env.BASE) {
  for (let i = 0; i < 100; i++) {
    await new Promise((r) => setTimeout(r, 100));
    try { const res = await fetch(base + '/'); if (res.ok) break; } catch (e) { /* not up yet */ }
  }
}
const browser = await chromium.launch().catch(() => chromium.launch({ channel: 'chrome' }));
const shots = path.join(os.tmpdir(), 'polyhex-shots');
const fails = [];
function check(name, ok, detail) {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail === undefined ? '' : '  ' + JSON.stringify(detail)}`);
  if (!ok) fails.push(name);
}

async function boot(viewport) {
  const context = await browser.newContext({ viewport, deviceScaleFactor: 2, isMobile: viewport.width < 600, hasTouch: viewport.width < 600 });
  const page = await context.newPage();
  page.on('pageerror', (error) => check('no page errors', false, String(error)));
  await page.goto(base + '/');
  await page.waitForFunction(() => !!document.getElementById('welcome'), null, { timeout: 120000 });
  await page.evaluate(async () => {
    try {
      const regs = await navigator.serviceWorker.getRegistrations();
      await Promise.all(regs.map((r) => r.unregister()));
      const keys = await caches.keys();
      await Promise.all(keys.map((k) => caches.delete(k)));
    } catch (e) { /* no worker */ }
  });
  await page.evaluate(() => { PH.store.createProfile('Summary check', null, 'male'); });
  await page.goto(base + '/');
  await page.waitForFunction(() => !document.getElementById('app').hidden, null, { timeout: 120000 });
  await page.evaluate(async () => {
    if (!PH.storage.state().ready) { try { await PH.storage.connectPrivate(); } catch (e) { /* reported */ } }
  });
  return page;
}

async function seed(page) {
  return page.evaluate(() => {
    const U = PH.util;
    const today = U.todayKey();
    const start = U.addDays(today, -13);
    const day = (offset) => new Date(U.parseKey(U.addDays(start, offset)).getTime() + 12 * 3600 * 1000).toISOString();
    const categories = [
      { id: 'cat-debate', name: 'Debate', section: 'mind', color: '#5b8def' },
      { id: 'cat-gym', name: 'Gym', section: 'body', color: '#e8934a' },
      { id: 'cat-piano', name: 'Piano', section: 'soul', color: '#4ec97f' },
    ];
    const habit = (id, name, categoryId, section, hours) => ({ id: id, name: name, categoryId: categoryId, section: section, hours: hours });
    const week1 = [habit('h1', 'Logical debate', 'cat-debate', 'mind', 1), habit('h2', 'Lift weights', 'cat-gym', 'body', 2), habit('h3', 'Play scales', 'cat-piano', 'soul', 0.5)];
    const week2 = [habit('h4', 'Read brief', 'cat-debate', 'mind', 1), habit('h5', 'Run', 'cat-gym', 'body', 2), habit('h6', 'Piano piece', 'cat-piano', 'soul', 0.5)];
    const checks = {};
    for (let d = 0; d < 7; d += 1) {
      checks['1:h1:' + U.parseKey(U.addDays(start, d)).getDay()] = day(d);
      if (d < 3) checks['1:h2:' + U.parseKey(U.addDays(start, d)).getDay()] = day(d);
      if (d === 0) checks['1:h3:' + U.parseKey(U.addDays(start, d)).getDay()] = day(d);
      checks['2:h4:' + U.parseKey(U.addDays(start, 7 + d)).getDay()] = day(7 + d);
    }
    PH.state.categories = categories;
    PH.state.challenges = [{
      id: 'ch-summary', title: 'Habit cracker', description: '', type: 'habit', term: 'long',
      weeks: 2, durationDays: 14, section: 'mind',
      start: day(0), end: day(13), endedAt: day(13), status: 'completed', reason: 'Completed by the user',
      coverId: null, rules: [], weekPlans: { 1: week1, 2: week2 }, checks: checks, exempted: {}, days: {},
    }];
    PH.state.journals = [{ date: start, title: 'Day one', moods: [], mood: '' }];
    PH.state.notes = PH.state.notes || { index: [] };
    PH.state.routines = [
      { id: 'rt-piano', name: 'Piano', section: 'soul', categoryId: 'cat-piano', days: [0, 1, 2, 3, 4, 5, 6] },
      { id: 'rt-gym', name: 'Gym', section: 'body', categoryId: 'cat-gym', days: [0, 1, 2, 3, 4, 5, 6] },
    ];
    PH.state.routineDone = {};
    PH.state.routineDone[today] = ['rt-piano'];
    PH.state.routineExempted = {};
    PH.store.commit();
    return { start: start, today: today };
  });
}

const page = await boot({ width: 390, height: 844 });
try {
  const seeded = await seed(page);

  // ------------------------------------------------------------- ring bug ---
  check('band for 75.5 is Good', await page.evaluate(() => PH.scoring.bandFor(75.5).name) === 'Good');
  check('band for 76 is Excellent', await page.evaluate(() => PH.scoring.bandFor(76).name) === 'Excellent');
  check('band for 100 is Perfect', await page.evaluate(() => PH.scoring.bandFor(100).name) === 'Perfect');
  check('band for 0 is Bad', await page.evaluate(() => PH.scoring.bandFor(0).name) === 'Bad');

  // ------------------------------------------------- challenge summary math ---
  const audit = await page.evaluate((seeded) => {
    const summary = PH.summary.buildChallengeSummary(PH.store.challengeById('ch-summary'));
    const days = PH.scoring.weekDates ? null : null;
    return {
      days: summary.days.length,
      total: summary.totalConsistency,
      band: summary.band.name,
      perfect: summary.perfectDays,
      weeks: summary.weeks.map((w) => ({ no: w.no, score: w.score, partial: w.partial })),
      best: summary.bestWeek && summary.bestWeek.no,
      worst: summary.worstWeek && summary.worstWeek.no,
      hours: summary.totalHoursLabel,
      hobbies: summary.hobbies.map((h) => h.name + ':' + h.hours),
      most: summary.most.map((h) => h.name),
      less: summary.less.map((h) => h.name),
      sections: summary.sections.map((s) => s.name + ':' + Math.round(s.consistency)),
      balance: [Math.round(summary.balance.score), summary.balance.label],
      top: summary.topSection && summary.topSection.name,
      world: seeded,
    };
  }, seeded);
  check('summary covers 14 challenge days', audit.days === 14, audit.days);
  check('total hours 20.5 h', audit.hours === '20.5 h', audit.hours);
  check('hobby hours ranked', audit.hobbies.join(' > ') === 'Debate:14 > Gym:6 > Piano:0.5', audit.hobbies);
  check('hobby split halves (top 2, less 1)', audit.most.join(',') === 'Debate,Gym' && audit.less.join(',') === 'Piano', { most: audit.most, less: audit.less });
  check('section consistency per section', audit.sections.join(',') === 'Mind:100,Body:21,Soul:7', audit.sections);
  check('most prioritized section is Mind', audit.top === 'Mind', audit.top);
  check('one perfect day from the journal day', audit.perfect === 1, audit.perfect);
  check('best week is week 1', audit.best === 1, audit.weeks);
  check('worst week is week 2', audit.worst === 2, audit.weeks);
  check('balance score is a whole 0-100', audit.balance[0] >= 0 && audit.balance[0] <= 100, audit.balance);
  check('no NaN in the summary', !JSON.stringify(audit).includes('null,"label"') && !Number.isNaN(audit.total), audit.total);

  const emptyCase = await page.evaluate(() => {
    const c = PH.store.challengeById('ch-summary');
    const blank = JSON.parse(JSON.stringify(c));
    blank.id = 'ch-empty';
    blank.checks = {};
    blank.weekPlans = { 1: [], 2: [] };
    const result = PH.summary.buildChallengeSummary(blank);
    return {
      empty: result.empty,
      finite: [result.totalConsistency, result.perfectDays, result.totalHours, result.balance.score, result.dayCount].every((n) => Number.isFinite(n)),
      text: JSON.stringify(result),
    };
  });
  check('a challenge with no checks stays empty, not NaN', emptyCase.empty && emptyCase.finite && !/NaN|Infinity/.test(emptyCase.text), { empty: emptyCase.empty, finite: emptyCase.finite });

  // --------------------------------------------------------- history detail ---
  await page.evaluate(() => { PH.go('history/ch-summary'); });
  await page.waitForSelector('#challenge-summary', { timeout: 20000 });
  const history = await page.evaluate(() => {
    const section = document.querySelector('#challenge-summary');
    const cards = Array.from(section.querySelectorAll('.summary-card')).map((c) => (c.querySelector('.card-title') || {}).innerText || '');
    const weekSelect = document.querySelector('[data-week-select]');
    return {
      cards,
      groups: Array.from(section.querySelectorAll('.summary-group > .eyebrow')).map((e) => e.innerText),
      weekOptions: weekSelect ? Array.from(weekSelect.options).map((o) => o.value) : [],
      headings: Array.from(document.querySelectorAll('.week-chart-card .eyebrow, .habit-tracker .card-title, .habit-tracker h2')).map((n) => n.innerText),
      selectValue: weekSelect && weekSelect.value,
      hasHelp: section.querySelectorAll('[data-summary-help]').length,
      overflow: document.documentElement.scrollWidth <= window.innerWidth + 1,
      bodyText: section.innerText,
    };
  });
  check('nine summary cards', history.cards.length === 9, history.cards);
  check('three summary groups', history.groups.join(',').toLowerCase() === 'headline,hobbies,time and balance', history.groups);
  check('history week picker lists every week', history.weekOptions.join(',') === '1,2', history.weekOptions);
  check('every card has a calculation popover', history.hasHelp === 9, history.hasHelp);
  check('no horizontal scroll at 390 px', history.overflow);
  check('no NaN or undefined in the cards', !/NaN|undefined|Infinity/.test(history.bodyText));

  // switching week rewrites the tracker, exactly like the live challenge
  const weekSwitch = await page.evaluate(async () => {
    const select = document.querySelector('[data-week-select]');
    select.value = '1';
    select.dispatchEvent(new Event('change'));
    await new Promise((r) => setTimeout(r, 600));
    const first = (document.querySelector('.week-chart-card .eyebrow') || {}).innerText;
    const second = document.querySelector('[data-week-select]');
    second.value = '2';
    second.dispatchEvent(new Event('change'));
    await new Promise((r) => setTimeout(r, 600));
    return {
      first,
      after: (document.querySelector('.week-chart-card .eyebrow') || {}).innerText,
      options: Array.from(document.querySelectorAll('[data-week-select] option')).length,
      summaryStillThere: !!document.querySelector('#challenge-summary'),
    };
  });
  check('history week switch moves the chart', weekSwitch.first.toUpperCase() === 'WEEK 1' && weekSwitch.after.toUpperCase() === 'WEEK 2', weekSwitch);
  check('summary survives a week switch', weekSwitch.summaryStillThere);

  await page.evaluate(() => { document.querySelector('#challenge-summary').scrollIntoView({ block: 'start' }); });
  await page.waitForTimeout(350);
  await page.screenshot({ path: path.join(shots, 'summary-history.png'), fullPage: false });

  // summary must not appear on the live challenge page
  await page.evaluate(() => {
    const c = PH.store.challengeById('ch-summary');
    c.status = 'active';
    c.endedAt = null;
    PH.store.commit();
    PH.go('challenge/ch-summary');
  });
  await page.waitForTimeout(600);
  check('no summary on an active challenge', await page.evaluate(() => !document.querySelector('#challenge-summary')));
  check('no summary on the Challenges page', await page.evaluate(async () => {
    PH.go('challenges');
    await new Promise((r) => setTimeout(r, 500));
    return !document.querySelector('#challenge-summary');
  }));

  // ------------------------------------------------ solid history snapshot ---
  const snapshot = await page.evaluate(async () => {
    const c = PH.store.challengeById('ch-summary');
    c.status = 'completed';
    c.endedAt = new Date().toISOString();
    c.historySnapshot = {
      createdAt: new Date().toISOString(),
      hobbies: { 'cat-debate': { id: 'cat-debate', name: 'Debate (old name)', section: 'mind', color: '#5b8def' } },
      habits: { h1: { id: 'h1', name: 'Logical debate', categoryId: 'cat-debate', section: 'mind', hours: 1 } },
    };
    PH.state.categories[0].name = 'Debate (renamed)';
    PH.store.commit();
    PH.go('history/ch-summary');
    await new Promise((r) => setTimeout(r, 700));
    const text = (document.querySelector('#challenge-summary') || {}).innerText || '';
    return { frozen: text.includes('Debate (old name)'), renamed: text.includes('Debate (renamed)') };
  });
  check('snapshot keeps the old hobby name', snapshot.frozen && !snapshot.renamed, snapshot);

  // ------------------------------------------------------- routine analysis ---
  const liveChallenge = await page.evaluate(() => PH.store.challengeById('ch-summary').status);
  check('challenge closed again for routine view', liveChallenge === 'completed', liveChallenge);
  await page.evaluate(async () => {
    PH.go('challenges');
    await new Promise((r) => setTimeout(r, 600));
  });
  const analysisButton = await page.evaluate(() => {
    const foot = document.querySelector('.routine-foot');
    const buttons = Array.from((foot || document).querySelectorAll('.btn')).map((b) => b.innerText.trim());
    const banner = Array.from(document.querySelectorAll('.banner-actions .btn')).map((b) => b.innerText.trim());
    return { buttons, banner, show: !!(foot && foot.querySelector('[data-show-analysis]')) };
  });
  check('Show analysis sits beside Add routine', analysisButton.show && analysisButton.buttons.indexOf('Show analysis') !== -1 && analysisButton.banner.indexOf('Show analysis') === -1, analysisButton);
  await page.evaluate(() => { document.querySelector('[data-show-analysis]').click(); });
  await page.waitForSelector('#routine-analysis .summary-card', { timeout: 15000 });
  const routine = await page.evaluate(() => {
    const body = document.querySelector('#routine-analysis');
    const titles = Array.from(body.querySelectorAll('.summary-card .card-title')).map((t) => t.innerText);
    const before = !!document.querySelector('.modal');
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    const after = !!document.querySelector('.modal');
    return {
      titles,
      before,
      after,
      frames: Array.from(body.querySelectorAll('[data-tf]')).map((b) => b.innerText),
      filter: !!body.querySelector('[data-routine-filter]'),
      text: body.innerText,
    };
  });
  check('routine analysis has seven cards (no best/worst week)', routine.titles.length === 7 && routine.titles.indexOf('Best week') === -1 && routine.titles.indexOf('Worst week') === -1, routine.titles);
  check('routine ring is titled Total routine consistency', routine.titles[0] === 'Total routine consistency', routine.titles[0]);
  check('routine timeframes Today, Daily, Monthly, Yearly', routine.frames.join(',') === 'Today,Daily,Monthly,Yearly', routine.frames);
  check('routine filter appears with two routines', routine.filter);
  check('Escape does not close the analysis', routine.before && routine.after);
  check('no NaN or undefined in routine cards', !/NaN|undefined|Infinity/.test(routine.text));

  // timeframe switching paints new numbers without stale cards
  const timeframes = await page.evaluate(async () => {
    const out = [];
    for (const frame of ['Daily', 'Monthly', 'Yearly']) {
      document.querySelector('[data-tf="' + frame + '"]').click();
      await new Promise((r) => setTimeout(r, 250));
      const readout = document.querySelector('#routine-analysis .summary-period-line');
      out.push({ frame, label: readout ? readout.innerText : '', cards: document.querySelectorAll('#routine-analysis .summary-card').length });
    }
    return out;
  });
  check('every routine timeframe paints cards', timeframes.every((t) => t.cards === 7 && t.label), timeframes);
  await page.evaluate(() => {
    const close = Array.from(document.querySelectorAll('.modal-actions .btn')).find((b) => /close/i.test(b.innerText));
    if (close) close.click();
  });
  await page.waitForTimeout(300);
  check('Close button closes the analysis', await page.evaluate(() => !document.querySelector('#routine-analysis')));

  // -------------------------------------------------------- notes race bug ---
  const notesRace = await page.evaluate(async () => {
    PH.go('challenges');
    await new Promise((r) => setTimeout(r, 400));
    const view = document.getElementById('view');
    PH.pages.notes.render(view);          // starts slow async work, as routing does
    PH.refresh();                          // user taps back to Challenges immediately
    await new Promise((r) => setTimeout(r, 1200));
    return {
      title: (document.querySelector('.page-title') || {}).innerText || '',
      notesPage: !!document.querySelector('#notes-page'),
    };
  });
  check('Poly Notes cannot paint over another tab', notesRace.title === 'Challenges' && !notesRace.notesPage, notesRace);

  // ------------------------------------------------------------ 1280 px ----
  const wide = await boot({ width: 1280, height: 900 });
  try {
    await seed(wide);
    await wide.evaluate(() => { PH.go('history/ch-summary'); });
    await wide.waitForSelector('#challenge-summary', { timeout: 20000 });
    const wideCheck = await wide.evaluate(() => {
      const cards = Array.from(document.querySelectorAll('#challenge-summary .summary-card'));
      const cols = new Set(cards.map((c) => Math.round(c.getBoundingClientRect().left)));
      const wide = document.documentElement.scrollWidth - window.innerWidth;
      const spill = Array.from(document.querySelectorAll('#challenge-summary *'))
        .filter((el) => el.getBoundingClientRect().right > window.innerWidth + 1)
        .slice(0, 4).map((el) => el.className || el.tagName);
      document.querySelector('#challenge-summary').scrollIntoView({ block: 'start' });
      return { cards: cards.length, columns: Array.from(cols).length, overflow: wide <= 1, wide: wide, spill: spill };
    });
    check('summary uses three columns at 1280 px', wideCheck.columns === 3, wideCheck);
    check('no horizontal scroll at 1280 px', wideCheck.overflow, wideCheck);
    await wide.screenshot({ path: path.join(shots, 'summary-wide.png'), fullPage: false });
  } finally {
    await wide.context().close();
  }

  // --------------------------------------------------------------- 320 px ---
  const small = await boot({ width: 320, height: 720 });
  try {
    await seed(small);
    await small.evaluate(() => { PH.go('history/ch-summary'); });
    await small.waitForSelector('#challenge-summary', { timeout: 20000 });
    const narrow = await small.evaluate(() => ({
      overflow: document.documentElement.scrollWidth - window.innerWidth,
      cards: document.querySelectorAll('#challenge-summary .summary-card').length,
    }));
    check('no horizontal scroll at 320 px', narrow.overflow <= 1 && narrow.cards === 9, narrow);
  } finally {
    await small.context().close();
  }

  console.log('screenshots: ' + shots);
} catch (error) {
  check('run', false, String((error && error.message) || error));
} finally {
  await browser.close();
  if (server) server.kill();
  if (fails.length) {
    console.log('\nFAILED: ' + fails.join('; '));
    process.exitCode = 1;
  } else {
    console.log('\nAll summary checks passed.');
  }
}
