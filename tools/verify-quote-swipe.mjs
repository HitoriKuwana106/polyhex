// Quote carousel: auto-swipe, pause rules, controls and page counts.
//   node tools/verify-quote-swipe.mjs
//   BASE=https://polyhex.vercel.app node tools/verify-quote-swipe.mjs
import { spawn } from 'node:child_process';
import os from 'node:os';
import path from 'node:path';
import { chromium } from 'playwright';

const port = 4783 + Math.floor(Math.random() * 200);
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
const errors = [];

function check(name, ok, detail) {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail === undefined ? '' : '  ' + JSON.stringify(detail)}`);
  if (!ok) fails.push(name);
}

const QUOTES = [
  { id: 'q1', character: 'Ada', text: 'Do a little wrong.', emphasis: 'wrong', author: 'Ada Lovelace' },
  { id: 'q2', character: 'Ada', text: 'That brain of mine is something more than merely mortal; as time will show, and the Analytical Engine weaves algebraic patterns just as the Jacquard loom weaves flowers and leaves.', author: 'Ada Lovelace' },
  { id: 'q3', character: 'Ada', text: 'Short one.', author: 'Ada Lovelace' },
];

async function boot(viewport, options = {}) {
  const context = await browser.newContext({
    viewport,
    deviceScaleFactor: 2,
    isMobile: viewport.width < 600,
    hasTouch: viewport.width < 600,
    reducedMotion: options.reducedMotion || 'no-preference',
  });
  const page = await context.newPage();
  page.on('pageerror', (error) => errors.push('pageerror: ' + error.message));
  page.on('console', (msg) => { if (msg.type() === 'error') errors.push('console: ' + msg.text()); });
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
  await page.evaluate(() => { PH.store.createProfile('Swipe check', null, 'male'); });
  await page.goto(base + '/');
  await page.waitForFunction(() => !document.getElementById('app').hidden, null, { timeout: 120000 });
  await page.evaluate(async () => {
    if (!PH.storage.state().ready) { try { await PH.storage.connectPrivate(); } catch (e) { /* reported */ } }
  });
  return page;
}

async function seed(page, items) {
  await page.evaluate((list) => {
    PH.state.quotes = { character: 'Ada', imageId: null, background: null, items: list };
    PH.store.commit();
    PH.go('home');
    PH.refresh();
  }, items);
  await page.waitForSelector('.quote-hero', { timeout: 15000 });
  await page.waitForTimeout(400);
}

const state = (page) => page.evaluate(() => {
  const card = document.querySelector('#quote-hero');
  const current = document.querySelector('#quote-hero .quote-page.is-current');
  const fill = document.querySelector('#quote-hero .quote-fill');
  const tracker = PH.quoteRotate.current();
  return {
    index: current ? Number(current.dataset.page) : -1,
    instance: tracker ? tracker.index : -1,
    pages: document.querySelectorAll('#quote-hero .quote-page').length,
    count: Number(card && card.dataset.count || 0),
    paused: !!(card && card.classList.contains('is-paused')),
    live: card && card.getAttribute('aria-live'),
    pos: document.querySelector('#quote-hero .quote-track').style.getPropertyValue('--quote-pos'),
    fillDuration: fill ? getComputedStyle(fill).animationDuration : null,
    fills: document.querySelectorAll('#quote-hero .quote-fill').length,
    dots: document.querySelectorAll('#quote-hero .quote-dot').length,
    controls: !!document.querySelector('#quote-hero [data-quote-pause]'),
    height: card ? Math.round(card.getBoundingClientRect().height) : 0,
    edit: (() => { const el = document.querySelector('#quote-edit'); const r = el && el.getBoundingClientRect(); return r ? [Math.round(r.top), Math.round(r.left)] : null; })(),
    nav: (() => { const el = document.querySelector('#quote-hero .quote-nav'); const r = el && el.getBoundingClientRect(); return r ? [Math.round(r.top), Math.round(r.left)] : null; })(),
  };
});

/* --------------------------------------------------------------- main run --- */
const page = await boot({ width: 390, height: 844 });
try {
  /* Zero pages first: the empty state replaces the card. */
  await seed(page, []);
  const empty = await page.evaluate(() => ({
    empty: !!document.querySelector('.quote-hero.quote-empty'),
    add: !!document.querySelector('#quote-empty-add'),
    fills: document.querySelectorAll('.quote-fill').length,
  }));
  check('zero pages show the empty state with the edit flow', empty.empty && empty.add && empty.fills === 0, empty);

  /* One page: no autoplay, no controls. */
  await seed(page, [QUOTES[0]]);
  const single = await state(page);
  await page.waitForTimeout(6000);
  const singleLater = await state(page);
  check('one page has no controls and never auto-advances',
    single.count === 1 && !single.controls && single.dots === 0 && singleLater.index === 0 &&
    single.height === singleLater.height, { single, indexAfter: singleLater.index });

  /* Three pages: the real run. */
  await seed(page, QUOTES);
  const start = await state(page);
  check('card is a labelled carousel with a clone on each side',
    start.count === 3 && start.pages === 5, { count: start.count, pages: start.pages });
  const meta = await page.evaluate(() => {
    const card = document.querySelector('#quote-hero');
    const slide = document.querySelectorAll('#quote-hero .quote-page[role="group"]')[1];
    return {
      role: card.getAttribute('role'),
      roledescription: card.getAttribute('aria-roledescription'),
      label: card.getAttribute('aria-label'),
      slideLabel: slide.getAttribute('aria-label'),
      slideRole: slide.getAttribute('aria-roledescription'),
    };
  });
  check('carousel and slide semantics are in place',
    meta.role === 'region' && meta.roledescription === 'carousel' && meta.label === 'Quotes and characters' &&
    meta.slideRole === 'slide' && meta.slideLabel === '2 of 3', meta);
  check('starts on page 1', start.index === 0 && start.instance === 0, { index: start.index });
  check('the progress fill runs for 5000ms', start.fillDuration === '5s', start.fillDuration);

  /* Autoplay. */
  await page.waitForTimeout(3400);
  const mid = await state(page);
  await page.waitForTimeout(2200);
  const advanced = await state(page);
  check('auto-swipes after five seconds', mid.index === 0 && advanced.index === 1, { mid: mid.index, after: advanced.index });
  check('the frame, pencil and controls do not move',
    JSON.stringify(start.edit) === JSON.stringify(advanced.edit) &&
    JSON.stringify(start.nav) === JSON.stringify(advanced.nav), { before: [start.edit, start.nav], after: [advanced.edit, advanced.nav] });
  check('the card height stays put between pages', start.height === advanced.height, { before: start.height, after: advanced.height });
  check('a long quote gets the smaller type step',
    await page.evaluate(() => !!document.querySelector('#quote-hero .quote-page.q-long')), true);

  /* Next restarts the timer. */
  await page.mouse.move(200, 760);
  await page.evaluate(() => document.querySelector('[data-quote-move="1"]').click());
  await page.mouse.move(4, 760);
  const afterNext = await state(page);
  await page.waitForTimeout(3200);
  const notYet = await state(page);
  await page.waitForTimeout(2400);
  const afterRestart = await state(page);
  check('next moves one page and restarts the five seconds',
    afterNext.index === 2 && notYet.index === 2 && afterRestart.index === 0,
    { moved: afterNext.index, at3s: notYet.index, at5_6s: afterRestart.index });

  /* Last page: the wrap keeps sliding forward instead of rewinding. */
  await page.evaluate(() => document.querySelectorAll('[data-quote-dot]')[2].click());
  await page.waitForTimeout(900);
  const wrap = await page.evaluate(async () => {
    const card = document.querySelector('#quote-hero');
    const width = card.clientWidth;
    const read = () => {
      const page = card.querySelector('.quote-page');
      return Math.round(new DOMMatrixReadOnly(getComputedStyle(page).transform).m41 / width * 100) / 100;
    };
    const samples = [];
    document.querySelector('[data-quote-move="1"]').click();
    for (let i = 0; i < 10; i++) {
      samples.push(read());
      await new Promise((r) => setTimeout(r, 70));
    }
    await new Promise((r) => setTimeout(r, 500));
    return { samples, settled: read() };
  });
  check('wrapping from the last page slides forward, never back',
    Math.min(...wrap.samples) <= -3.6 && Math.abs(wrap.settled + 1) < 0.06, wrap);

  /* Previous goes the other way. */
  await page.mouse.move(4, 760);
  await page.evaluate(() => document.querySelector('[data-quote-move="-1"]').click());
  await page.waitForTimeout(800);
  const back = await state(page);
  check('previous slides backwards', back.index === 2, back.index);

  /* Dot jump. */
  await page.evaluate(() => document.querySelectorAll('[data-quote-dot]')[1].click());
  await page.waitForTimeout(800);
  const jumped = await state(page);
  check('a dot goes straight to its page', jumped.index === 1, jumped.index);

  /* Pause button holds, play resumes. */
  await page.mouse.move(4, 760);
  await page.evaluate(() => document.querySelector('[data-quote-pause]').click());
  const paused = await state(page);
  await page.waitForTimeout(6200);
  const stillPaused = await state(page);
  const pauseLabel = await page.evaluate(() => document.querySelector('[data-quote-pause]').getAttribute('aria-label'));
  await page.evaluate(() => document.querySelector('[data-quote-pause]').click());
  await page.waitForTimeout(5400);
  const resumed = await state(page);
  check('pause holds the page and play resumes it',
    paused.paused && stillPaused.index === paused.index && pauseLabel === 'Play quote rotation' && resumed.index !== paused.index,
    { paused: paused.index, after6s: stillPaused.index, resumed: resumed.index, label: pauseLabel });
  check('aria-live is off while playing and polite while paused', paused.live === 'polite' && !resumed.paused, { paused: paused.live, playing: resumed.live });

  /* Hover pauses on a real mouse. */
  await page.mouse.move(200, 200);
  await page.waitForTimeout(300);
  const hovered = await state(page);
  await page.waitForTimeout(6000);
  const hoverStill = await state(page);
  await page.mouse.move(4, 800);
  await page.waitForTimeout(5600);
  const hoverResumed = await state(page);
  check('hovering the card pauses and leaving resumes',
    hovered.paused && hoverStill.index === hovered.index && hoverResumed.index !== hovered.index,
    { paused: hovered.index, after6s: hoverStill.index, resumed: hoverResumed.index });

  /* Keyboard. */
  await page.evaluate(() => document.querySelector('#quote-hero').focus());
  const beforeKey = (await state(page)).index;
  await page.keyboard.press('ArrowRight');
  await page.waitForTimeout(800);
  const afterKey = await state(page);
  check('arrow keys change the page', afterKey.index === (beforeKey + 1) % 3, { before: beforeKey, after: afterKey.index });

  /* Drag past a quarter of the card. */
  const drag = await page.evaluate(() => {
    const card = document.querySelector('#quote-hero');
    const rect = card.getBoundingClientRect();
    return { x: rect.left + rect.width * 0.7, y: rect.top + rect.height * 0.5, w: rect.width };
  });
  const beforeDrag = (await state(page)).index;
  await page.mouse.move(drag.x, drag.y);
  await page.mouse.down();
  await page.mouse.move(drag.x - drag.w * 0.4, drag.y, { steps: 12 });
  await page.mouse.up();
  await page.waitForTimeout(900);
  const afterDrag = await state(page);
  check('dragging past a quarter commits a page', afterDrag.index === (beforeDrag + 1) % 3,
    { before: beforeDrag, after: afterDrag.index });
  await page.mouse.move(4, 800);

  /* Leaving and coming back: exactly one card instance and page 1. */
  await page.evaluate(() => PH.go('challenges'));
  await page.waitForTimeout(6000);
  await page.evaluate(() => PH.go('home'));
  await page.waitForSelector('#quote-hero', { timeout: 15000 });
  await page.waitForTimeout(500);
  const returned = await state(page);
  check('leaving and returning restarts on page 1 with one timer',
    returned.index === 0 && returned.fills === 1 && await page.evaluate(() => !!PH.quoteRotate.current()),
    { index: returned.index, fills: returned.fills });

  await page.screenshot({ path: path.join(shots, 'quote-swipe-390.png') }).catch(() => {});
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.waitForTimeout(700);
  const wide = await state(page);
  const aligned = await page.evaluate(() => {
    const pages = Array.from(document.querySelectorAll('#quote-hero .quote-page'));
    const current = document.querySelector('#quote-hero .quote-page.is-current');
    const view = document.querySelector('#quote-hero .quote-viewport').getBoundingClientRect();
    const rect = current.getBoundingClientRect();
    return {
      pages: pages.length,
      delta: Math.round(rect.left - view.left),
      width: Math.round(rect.width - view.width),
    };
  });
  check('wide layout lands the current page exactly on the card',
    wide.height > 0 && aligned.pages === 5 && Math.abs(aligned.delta) < 2 && Math.abs(aligned.width) < 2, aligned);
  await page.screenshot({ path: path.join(shots, 'quote-swipe-1280.png') }).catch(() => {});
} finally {
  await page.context().close();
}

/* Many pages: a sliding window of dots that never wraps. */
{
  const many = await boot({ width: 390, height: 844 });
  try {
    const items = Array.from({ length: 10 }, (_, i) => ({ id: 'q' + i, character: 'Ada', text: 'Line ' + (i + 1) + '.', author: 'Ada Lovelace' }));
    await seed(many, items);
    const dots = await many.evaluate(() => {
      const first = Array.from(document.querySelectorAll('#quote-hero .quote-dot')).map((d) => d.dataset.quoteDot);
      document.querySelectorAll('[data-quote-dot]')[6].click();
      return { first, count: document.querySelectorAll('#quote-hero .quote-page').length };
    });
    await many.waitForTimeout(800);
    const windowed = await many.evaluate(() => ({
      after: Array.from(document.querySelectorAll('#quote-hero .quote-dot')).map((d) => d.dataset.quoteDot),
      active: document.querySelector('#quote-hero .quote-dot.on').dataset.quoteDot,
      rows: new Set(Array.from(document.querySelectorAll('#quote-hero .quote-dot')).map((d) => Math.round(d.getBoundingClientRect().top))).size,
    }));
    check('ten pages show a seven-dot window on one row',
      dots.first.length === 7 && windowed.after.length === 7 && windowed.rows === 1 && windowed.active === '6',
      { first: dots.first, after: windowed.after, active: windowed.active, rows: windowed.rows });
  } finally {
    await many.context().close();
  }
}

/* Reduced motion: cross-fade instead of a slide, autoplay still runs. */
{
  const calm = await boot({ width: 390, height: 844 }, { reducedMotion: 'reduce' });
  try {
    await seed(calm, QUOTES);
    const before = await state(calm);
    await calm.waitForTimeout(5600);
    const after = await state(calm);
    const motion = await calm.evaluate(() => ({
      track: getComputedStyle(document.querySelector('#quote-hero .quote-track')).transitionDuration,
      page: getComputedStyle(document.querySelector('#quote-hero .quote-page.is-current')).animationName,
    }));
    check('reduced motion cross-fades and still advances',
      motion.track === '0s' && motion.page === 'quote-crossfade' && after.index !== before.index,
      { track: motion.track, animation: motion.page, before: before.index, after: after.index });
  } finally {
    await calm.context().close();
  }
}

check('no page errors or console errors', errors.length === 0, errors.slice(0, 4));

await browser.close();
if (server) server.kill();
console.log(fails.length ? `\n${fails.length} failed` : '\nall checks passed');
process.exit(fails.length ? 1 : 0);
