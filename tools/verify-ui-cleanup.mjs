// The Settings "PolyHex App" section reads like the other sections, the duplicate
// Import/Export buttons are gone from Analysis and Challenges, the crop frame
// matches the challenge card, and a solid-colour quote banner stays readable.
//   node tools/verify-ui-cleanup.mjs
//   BASE=https://polyhex.vercel.app node tools/verify-ui-cleanup.mjs
import { spawn } from 'node:child_process';
import os from 'node:os';
import path from 'node:path';
import { chromium } from 'playwright';

// BASE=https://… checks an already-deployed copy instead of spawning the local server.
const port = 4383 + Math.floor(Math.random() * 200);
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
const results = [];
function report(name, detail) {
  results.push({ name, detail });
  console.log(`${name}  ${typeof detail === 'string' ? detail : JSON.stringify(detail)}`);
}

const PIXEL = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAQAAAACCAIAAADwyuo0AAAAFUlEQVQIW2P8z8Dwn4GBgYGJAQoAHgQCAZ7YqmcAAAAASUVORK5CYII=';

async function boot(viewport) {
  const context = await browser.newContext({ viewport, deviceScaleFactor: 2, isMobile: viewport.width < 600, hasTouch: viewport.width < 600 });
  const page = await context.newPage();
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
  await page.evaluate(() => { PH.store.createProfile('Check', null, 'male'); });
  await page.goto(base + '/');
  await page.waitForFunction(() => !document.getElementById('app').hidden, null, { timeout: 120000 });
  await page.evaluate(async () => {
    if (!PH.storage.state().ready) { try { await PH.storage.connectPrivate(); } catch (e) { /* reported */ } }
  });
  return page;
}

const page = await boot({ width: 390, height: 844 });
try {
  // ------------------------------------------------------------------ settings ---
  await page.evaluate(() => { PH.settings.openSettings(); });
  await page.waitForSelector('#section-app', { timeout: 20000 });
  report('settings order', await page.evaluate(() => {
    const ids = Array.from(document.querySelectorAll('.drawer-section')).map((s) => s.id);
    return { ids, appBeforeStorage: ids.indexOf('section-app') < ids.indexOf('section-storage'), adjacent: ids.indexOf('section-storage') - ids.indexOf('section-app') === 1 };
  }));
  report('app section shape', await page.evaluate(() => {
    const sec = document.querySelector('#section-app');
    const longs = Array.from(sec.querySelectorAll('p')).filter((p) => p.innerText.length > 140).map((p) => p.innerText.length);
    const rows = Array.from(sec.querySelectorAll('.notify-row')).map((r) => ({
      title: (r.querySelector('.notify-copy b') || {}).innerText || '',
      buttons: Array.from(r.querySelectorAll('button, a.btn')).map((b) => b.innerText.trim()),
    }));
    return {
      cards: sec.querySelectorAll('.notify-card').length,
      longParagraphs: longs,
      strayClusters: sec.querySelectorAll('.flex.wrap').length,
      rows,
      sub: (sec.querySelector('p.sub') || {}).innerText || '',
    };
  }));
  await page.evaluate(() => { document.querySelector('#section-app').scrollIntoView({ block: 'start' }); });
  await page.waitForTimeout(400);
  await page.screenshot({ path: path.join(shots, 'settings-app.png'), fullPage: false });

  // ------------------------------------------------------- removed duplicates ---
  await page.evaluate(() => { PH.ui.closeDrawer(); PH.go('analysis'); });
  await page.waitForSelector('.analysis-head', { timeout: 20000 });
  report('analysis header', await page.evaluate(() => ({
    exportBtns: document.querySelectorAll('[data-analysis-export]').length,
    importBtns: document.querySelectorAll('[data-analysis-import]').length,
    headText: document.querySelector('.analysis-head').innerText.replace(/\n/g, ' | '),
  })));

  await page.evaluate(() => { PH.go('challenges'); });
  await page.waitForSelector('.page-title', { timeout: 20000 });
  report('challenges header', await page.evaluate(() => ({
    importBtns: document.querySelectorAll('[data-import-challenges]').length,
    headText: (document.querySelector('.page-head') || {}).innerText.replace(/\n/g, ' | ') || '',
  })));

  // --------------------------------------------------------------- crop frame ---
  const ratio = await page.evaluate(async (pixel) => {
    const media = await PH.media.putDataUrl(pixel, 'cover.png');
    PH.state.categories = [{ id: 'cat-mind', name: 'Debate', section: 'mind', color: '#4c8dff', createdAt: new Date().toISOString() }];
    PH.state.challenges = [{
      id: 'ch-check', title: 'Crop check', type: 'habit', term: 'long', weeks: 4, section: 'mind',
      start: new Date().toISOString(), end: new Date(Date.now() + 28 * 864e5).toISOString(), weeksCount: 4,
      status: 'active', checks: {}, weekPlans: {}, coverId: media.id, coverPosition: { x: 50, y: 50, zoom: 1 },
    }];
    PH.store.commit();
    PH.go('challenges');
    await new Promise((r) => setTimeout(r, 900));
    PH.pages.challenges.openEditor(PH.state.challenges[0]);
    await new Promise((r) => setTimeout(r, 500));
    const btn = document.querySelector('[data-adjust-image="edit-cover"]');
    if (!btn) return { error: 'no adjust button' };
    btn.click();
    await new Promise((r) => setTimeout(r, 500));
    const win = document.querySelector('.image-crop-window');
    const cover = document.querySelector('.challenge-cover');
    if (!win || !cover) return { error: 'missing frame or cover' };
    const a = win.getBoundingClientRect(), b = cover.getBoundingClientRect();
    return { frame: +(a.width / a.height).toFixed(3), cover: +(b.width / b.height).toFixed(3), coverBox: [Math.round(b.width), Math.round(b.height)] };
  }, PIXEL);
  report('crop frame vs card cover', ratio);

  // ------------------------------------------------------------ solid banner ---
  const banner = await page.evaluate(async () => {
    const measure = async (color) => {
      PH.state.quotes = {
        character: 'William Shakespeare', imageId: null, style: 'classic', quoteIndex: 0,
        items: [{
          id: 'q1', text: 'To do a great right, do a little wrong', author: 'William Shakespeare',
          emphasis: 'Do a little wrong', background: { kind: 'color', value: color },
        }],
      };
      PH.store.commit();
      PH.go('home');
      await new Promise((r) => setTimeout(r, 900));
      const hero = document.querySelector('#quote-hero');
      if (!hero) return { error: 'no hero' };
      /* Each page now carries its own background, so measure the page that is
         on screen rather than the fixed card frame. */
      const page = hero.querySelector('.quote-page.is-current') || hero.querySelector('.quote-page') || hero;
      const block = page.querySelector('blockquote');
      const byline = page.querySelector('.quote-byline');
      const rgb = (value) => (value.match(/\d+(\.\d+)?/g) || []).slice(0, 3).map(Number);
      const lum = (c) => {
        const chan = c.map((v) => { const s = v / 255; return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4); });
        return 0.2126 * chan[0] + 0.7152 * chan[1] + 0.0722 * chan[2];
      };
      const back = rgb(getComputedStyle(page).backgroundColor);
      const fore = rgb(getComputedStyle(block).color);
      const l1 = lum(back), l2 = lum(fore);
      const contrast = (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
      return {
        classes: page.className,
        bg: getComputedStyle(page).backgroundColor,
        text: getComputedStyle(block).color,
        byline: getComputedStyle(byline).color,
        contrast: +contrast.toFixed(2),
      };
    };
    const dark = await measure('#1b1230');
    const light = await measure('#f4efe7');
    return { dark, light };
  });
  report('solid quote banner', banner);
  await page.evaluate(() => {
    PH.ui.closeAllModals();
    PH.state.quotes.items[0].background = { kind: 'color', value: '#1b1230' };
    PH.store.commit();
    PH.go('home');
  });
  await page.waitForTimeout(900);
  await page.screenshot({ path: path.join(shots, 'solid-banner.png'), fullPage: false });

  console.log('screenshots: ' + shots);
} catch (error) {
  report('FAILED', String((error && error.message) || error));
} finally {
  await browser.close();
  if (server) server.kill();
}
