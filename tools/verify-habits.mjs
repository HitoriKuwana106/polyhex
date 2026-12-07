// Daily routine and Analysis are one habit model, plus the manual swipe
// direction, the routine button sizes and the history button on the calendar.
//   node tools/verify-habits.mjs
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { startServer } from './serve.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '..');
const artifacts = path.join(root, 'artifacts');
fs.mkdirSync(artifacts, { recursive: true });

let engine = 'playwright';
let playwright;
try { playwright = await import('playwright'); } catch { engine = 'playwright-core'; playwright = await import('playwright-core'); }
const { chromium } = playwright;
console.log('engine: ' + engine);

const { server, port } = await startServer(root, 0);
const base = `http://127.0.0.1:${port}`;
const browser = await chromium.launch({ headless: true });
const context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, deviceScaleFactor: 1 });
const page = await context.newPage();
const errors = [];
page.on('pageerror', (e) => errors.push(String(e.message).split('\n')[0]));
await page.route('**/*', (r) => {
  const url = r.request().url();
  if (url.startsWith(base) || url.startsWith('data:') || url.startsWith('blob:')) return r.continue();
  return r.abort();
});

const checks = [];
function expect(name, actual, wanted) {
  const ok = JSON.stringify(actual) === JSON.stringify(wanted);
  checks.push({ name, actual, wanted, ok });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}: ${JSON.stringify(actual)}${ok ? '' : ' (wanted ' + JSON.stringify(wanted) + ')'}`);
}

await page.goto(base + '/', { waitUntil: 'domcontentloaded', timeout: 120000 });
await page.waitForFunction(() => !document.getElementById('welcome').hidden, null, { timeout: 120000 });
await page.fill('#welcome-name', 'Ana');
await page.click('.gender-option[data-gender="female"]');
await page.click('[data-create-workspace]');
await page.waitForFunction(() => !document.getElementById('app').hidden, null, { timeout: 120000 });

/* ------------------------------- swipe direction --------------------------- */
await page.evaluate(() => {
  PH.state.quotes = {
    character: 'Ada', imageId: null, background: null,
    items: [
      { id: 'q1', text: 'First line.', author: 'Ada' },
      { id: 'q2', text: 'Second line.', author: 'Ada' },
      { id: 'q3', text: 'Third line.', author: 'Ada' },
    ],
  };
  PH.store.commit();
  PH.go('home');
  PH.refresh();
});
await page.waitForSelector('#quote-hero', { timeout: 30000 });
await page.waitForTimeout(500);
await page.click('[data-quote-pause]');
await page.mouse.move(4, 1000);

const index = () => page.evaluate(() => PH.quoteRotate.current().index);
async function dragOnCard(fromRatio, toRatio) {
  const box = await page.locator('#quote-hero').boundingBox();
  const y = box.y + box.height * 0.45;
  await page.mouse.move(box.x + box.width * fromRatio, y);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * toRatio, y, { steps: 14 });
  await page.mouse.up();
  await page.waitForTimeout(900);
  await page.mouse.move(4, 1000);
  await page.waitForTimeout(200);
}

expect('starts on page 1', await index(), 0);
await dragOnCard(0.75, 0.25);
expect('swiping left goes to the next page', await index(), 1);
await dragOnCard(0.25, 0.75);
expect('swiping right goes back to the previous page', await index(), 0);

/* The page must travel with the finger, not against it during the gesture. */
const follow = await page.evaluate(async () => {
  const card = document.querySelector('#quote-hero');
  const rect = card.getBoundingClientRect();
  const y = rect.top + rect.height * 0.45;
  const pos = () => Number(document.querySelector('#quote-hero .quote-track').style.getPropertyValue('--quote-pos'));
  const before = pos();
  card.dispatchEvent(new PointerEvent('pointerdown', { pointerId: 9, clientX: rect.left + rect.width * 0.7, clientY: y, bubbles: true, button: 0 }));
  card.dispatchEvent(new PointerEvent('pointermove', { pointerId: 9, clientX: rect.left + rect.width * 0.5, clientY: y, bubbles: true }));
  const during = pos();
  card.dispatchEvent(new PointerEvent('pointerup', { pointerId: 9, clientX: rect.left + rect.width * 0.5, clientY: y, bubbles: true }));
  await new Promise((r) => setTimeout(r, 900));
  return { before, during };
});
expect('dragging left moves the row forward', follow.during > follow.before, true);

/* ------------------------------ button sizes ------------------------------- */
await page.evaluate(() => PH.go('challenges'));
await page.waitForSelector('.routine-foot', { timeout: 30000 });
const sizes = await page.evaluate(() => {
  const foot = document.querySelector('.routine-foot');
  const add = foot.querySelector('[data-add-routine]');
  const show = foot.querySelector('[data-show-analysis]');
  const rh = foot.querySelector('[data-routine-history]');
  const rect = (el) => { const r = el.getBoundingClientRect(); return { h: Math.round(r.height), w: Math.round(r.width) }; };
  return { add: rect(add), show: rect(show), history: !!rh };
});
expect('Show analysis is the same height as Add routine', sizes.show.h, sizes.add.h);
expect('Routine history button sits in the footer', sizes.history, true);

/* -------------------------- add a routine with hours ----------------------- */
await page.click('.routine-foot [data-add-routine]');
await page.waitForSelector('#rt-hours', { timeout: 20000 });
const hasHoursField = await page.evaluate(() => !!document.querySelector('#rt-hours'));
expect('add routine asks for hours per time', hasHoursField, true);
await page.fill('#rt-name', 'Morning walk');
await page.fill('#rt-hours', '0.5');
await page.click('#modal-layer button:has-text("Add routine")');
await page.waitForTimeout(900);
const saved = await page.evaluate(() => {
  const routine = PH.state.routines.find((r) => r.name === 'Morning walk');
  return routine ? { hours: routine.hours, days: routine.days.length } : null;
});
expect('the routine saves its hours', saved && saved.hours, 0.5);

const routineId = await page.evaluate(() => PH.state.routines.find((r) => r.name === 'Morning walk').id);
await page.click(`[data-routine-tick="${routineId}"]`);
await page.waitForTimeout(800);
const ticked = await page.evaluate((id) => ({
  ticked: (PH.state.routineDone[PH.util.todayKey()] || []).indexOf(id) !== -1,
  completions: PH.scoring.habitCompletions('Morning walk'),
  seconds: PH.scoring.routineSeconds(PH.state.routines.find((r) => r.id === id)),
}), routineId);
expect('ticking the routine records the task', ticked.ticked, true);
expect('a routine tick is a completed habit', ticked.completions, 1);
expect('a routine tick carries its hours', ticked.seconds, 1800);

/* --------------------------- Analysis reads the same ----------------------- */
await page.evaluate(() => {
  PH.state.categories.push({ id: 'cat_piano', name: 'Piano', section: 'mind', color: '#4ec97f' });
  PH.state.analysis = PH.state.analysis || {};
  PH.state.analysis.tab = 'mind';
  PH.state.analysis.view = '2d';
  PH.store.commit();
});
await page.click('.nav-item[data-route="analysis"]');
await page.waitForSelector('[data-card="categories"]', { timeout: 60000 });
await page.waitForTimeout(600);
const habitCard = await page.locator('[data-card="habits"]').innerText();
expect('Analysis lists the routine as a habit', /Morning walk/.test(habitCard), true);
expect('Analysis shows its ticked hours', /Morning walk[\s\S]{0,60}?0\.5 hrs/.test(habitCard), true);
expect('Analysis no longer separates routines', /routine/i.test(habitCard), false);

/* Add a habit from Analysis: it becomes a routine (the one habit list) with hours. */
await page.click('.cat-block:has-text("Piano") [data-add-habit]');
await page.waitForSelector('#ah-name', { timeout: 20000 });
await page.fill('#ah-name', 'Scales');
await page.fill('#ah-hours', '0.4');
await page.click('#modal-layer button:has-text("Add habit")');
await page.waitForTimeout(900);
const added = await page.evaluate(() => {
  const routine = PH.state.routines.find((r) => r.name === 'Scales');
  return routine ? { hours: routine.hours, categoryId: routine.categoryId } : null;
});
expect('a habit added in Analysis saves to the same habit list', added && added.hours, 0.4);
expect('the added habit keeps its hobby', added && added.categoryId, 'cat_piano');
const afterAdd = await page.locator('[data-card="categories"]').innerText();
expect('the added habit appears in its hobby', /Scales/.test(afterAdd), true);
expect('the hobby shows its hours', /Scales[\s\S]{0,40}?0 hrs/.test(afterAdd), true);

/* ---------------------- previous routine tasks on the calendar ------------- */
await page.evaluate(() => {
  const yesterday = PH.util.addDays(PH.util.todayKey(), -1);
  const routine = PH.state.routines.find((r) => r.name === 'Morning walk');
  routine.createdAt = new Date(Date.now() - 3 * 86400000).toISOString();
  PH.state.routineDone[yesterday] = [routine.id];
  PH.store.commit();
  PH.go('calendar');
});
await page.waitForSelector('[data-routine-history]', { timeout: 30000 });
await page.click('[data-routine-history]');
await page.waitForTimeout(700);
const history = await page.locator('#modal-layer').innerText();
const yesterdayLabel = await page.evaluate(() => PH.util.fmtDate(PH.util.addDays(PH.util.todayKey(), -1), 'long'));
expect('calendar has a routine history button', /Routine history/.test(history), true);
expect('history lists yesterday', history.indexOf(yesterdayLabel) !== -1, true);
expect('history shows the previous tick', /1 \/ 1 done/.test(history), true);
expect('history names the task', /Morning walk/.test(history), true);
await page.screenshot({ path: path.join(artifacts, 'routine-history.png') });

/* The calendar header gained one more button; the phone must not scroll sideways. */
await page.click('#modal-layer button:has-text("Close")').catch(() => {});
await page.setViewportSize({ width: 390, height: 844 });
await page.reload({ waitUntil: 'domcontentloaded', timeout: 120000 });
await page.waitForFunction(() => !document.getElementById('app').hidden, null, { timeout: 120000 });
await page.click('.nav-item[data-route="calendar"]');
await page.waitForSelector('[data-routine-history]', { timeout: 30000 });
const phone = await page.evaluate(() => {
  const btn = document.querySelector('[data-routine-history]');
  const rect = btn.getBoundingClientRect();
  return {
    visible: rect.width > 0 && rect.height > 0 && rect.right <= window.innerWidth + 1,
    overflow: document.documentElement.scrollWidth > window.innerWidth + 2,
  };
});
expect('the history button is visible on a phone', phone.visible, true);
expect('the calendar header does not overflow on a phone', phone.overflow, false);

expect('no page errors', errors.length, 0);
if (errors.length) console.log(errors.slice(0, 5));

await browser.close();
server.close();
const failed = checks.filter((c) => !c.ok);
console.log(failed.length ? `\n${failed.length} failed` : '\nall checks passed');
process.exit(failed.length ? 1 : 0);
