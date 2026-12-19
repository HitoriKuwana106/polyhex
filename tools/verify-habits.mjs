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
/* Today's routine is closed by default on every visit; the test opens it. */
const routineCollapsed = await page.evaluate(() => {
  const panel = document.querySelector('.routine-panel');
  return !!panel && !panel.open;
});
expect('Today’s routine starts collapsed', routineCollapsed, true);
async function openRoutinePanel() {
  const closed = await page.evaluate(() => {
    const panel = document.querySelector('.routine-panel');
    return !!panel && !panel.open;
  });
  if (closed) await page.click('.routine-panel summary');
  await page.waitForSelector('.routine-foot', { state: 'visible', timeout: 20000 });
}
await openRoutinePanel();
const sizes = await page.evaluate(() => {
  const foot = document.querySelector('.routine-foot');
  const add = foot.querySelector('[data-add-routine]');
  const show = foot.querySelector('[data-show-analysis]');
  const rh = foot.querySelector('[data-routine-history]');
  const rect = (el) => { const r = el.getBoundingClientRect(); return { h: Math.round(r.height), w: Math.round(r.width) }; };
  return { add: rect(add), show: rect(show), history: !!rh };
});
expect('Show analysis is the same height as Add routine', sizes.show.h, sizes.add.h);
expect('Routine history no longer sits on the daily routine', sizes.history, false);

/* -------------------------- add a routine with hours ----------------------- */
/* The hobby is picked first, the way a user adds a habit to a section. */
await page.evaluate(() => {
  PH.state.categories.push({ id: 'cat_exercise', name: 'Exercise', section: 'body', color: '#7ab8ff' });
  PH.store.commit();
  PH.refresh();
});
await openRoutinePanel();
await page.click('.routine-foot [data-add-routine]');
await page.waitForSelector('#rt-hours', { timeout: 20000 });
const hasHoursField = await page.evaluate(() => !!document.querySelector('#rt-hours'));
expect('add routine asks for hours per time', hasHoursField, true);
await page.click('#modal-layer [data-pick-hobby="cat_exercise"]');
await page.fill('#rt-name', 'Morning walk');
await page.fill('#rt-hours', '0.5');
await page.click('#modal-layer button:has-text("Add routine")');
await page.waitForTimeout(900);
await openRoutinePanel();
const saved = await page.evaluate(() => {
  const routine = PH.state.routines.find((r) => r.name === 'Morning walk');
  return routine ? { hours: routine.hours, days: routine.days.length, categoryId: routine.categoryId } : null;
});
expect('the routine saves its hours', saved && saved.hours, 0.5);
expect('a habit added on the daily routine saves to its hobby', saved && saved.categoryId, 'cat_exercise');

const routineRow = await page.evaluate(() => {
  const item = Array.from(document.querySelectorAll('.routine-item')).find((el) => /Morning walk/.test(el.textContent));
  return item ? { right: item.querySelector('.rsection').textContent.trim(), name: item.querySelector('.rlabel').textContent.trim() } : null;
});
expect('the routine row shows only the hobby on the right', routineRow && routineRow.right, 'Exercise');
expect('the routine row keeps its hours beside the name', /^Morning walk\s*0\.5 hrs$/.test(routineRow ? routineRow.name : ''), true);
expect('the routine right text carries no hours', /hr/i.test(routineRow ? routineRow.right : ''), false);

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
  PH.state.analysis.tab = 'body';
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
await page.evaluate(() => {
  PH.state.analysis.tab = 'mind';
  PH.store.commit();
  PH.refresh();
});
await page.waitForSelector('.cat-block:has-text("Piano")', { timeout: 30000 });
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

/* The routine created on the daily routine must appear under its hobby too. */
await page.evaluate(() => {
  PH.state.analysis.tab = 'body';
  PH.store.commit();
  PH.refresh();
});
await page.waitForSelector('[data-card="categories"]', { timeout: 60000 });
await page.waitForTimeout(600);
const bodyHobbies = await page.locator('[data-card="categories"]').innerText();
expect('the daily routine lands in the hobby section of Analysis', /Exercise[\s\S]*Morning walk/.test(bodyHobbies), true);

/* ---------------------- previous routine tasks on the calendar ------------- */
await page.evaluate(() => {
  const yesterday = PH.util.addDays(PH.util.todayKey(), -1);
  const routine = PH.state.routines.find((r) => r.name === 'Morning walk');
  routine.createdAt = new Date(Date.now() - 3 * 86400000).toISOString();
  PH.state.routineDone[yesterday] = [routine.id];
  PH.store.commit();
  PH.go('calendar');
});
await page.waitForSelector('.cal-views', { timeout: 30000 });
const yesterday = await page.evaluate(() => PH.util.addDays(PH.util.todayKey(), -1));
/* The calendar opens on Today; the day cells live in Monthly. */
await page.evaluate((key) => {
  const cal = PH.cal.state();
  cal.view = 'monthly';
  cal.date = key;
  PH.store.commit();
  PH.cal.repaint();
}, yesterday);
await page.waitForSelector(`[data-day="${yesterday}"]`, { timeout: 20000 });
await page.click(`[data-day="${yesterday}"]`);
await page.waitForTimeout(500);
const dayModal = await page.locator('#modal-layer').innerText();
expect('a calendar day offers routine history', /Routine history/.test(dayModal), true);
await page.click('#modal-layer button:has-text("Routine history")');
await page.waitForTimeout(700);
const history = await page.locator('#modal-layer').innerText();
const yesterdayLabel = await page.evaluate(() => PH.util.fmtDate(PH.util.addDays(PH.util.todayKey(), -1), 'long'));
expect('history lists yesterday', history.indexOf(yesterdayLabel) !== -1, true);
expect('history shows the previous tick', /1 \/ 1 done/.test(history), true);
expect('history names the task', /Morning walk/.test(history), true);
const historyStyle = await page.evaluate(() => {
  const modal = document.querySelector('#modal-layer .modal');
  return {
    pills: modal.querySelectorAll('.rh-task').length,
    rows: modal.querySelectorAll('.routine-item').length,
    checks: modal.querySelectorAll('.routine-item .rcheck').length,
    editable: modal.querySelectorAll('.routine-item button, .routine-item [contenteditable="true"]').length,
    hours: modal.querySelectorAll('.routine-item .rhours').length,
  };
});
expect('history uses the routine checklist, not pills', historyStyle.pills === 0 && historyStyle.rows > 0, true);
expect('history shows a check per task', historyStyle.checks, historyStyle.rows);
expect('history is read-only', historyStyle.editable, 0);
expect('history keeps hours beside every habit name', historyStyle.hours === historyStyle.rows && historyStyle.rows > 0, true);
const historyDays = await page.evaluate(() => document.querySelectorAll('#modal-layer .rh-day').length);
expect('history opened from a day lists only that day', historyDays, 1);
await page.screenshot({ path: path.join(artifacts, 'routine-history.png') });

/* Add event on a day opens the reminder dialog with the same history button. */
await page.click('#modal-layer button:has-text("Close")').catch(() => {});
await page.click(`[data-day="${yesterday}"]`);
await page.waitForTimeout(400);
/* From a month day: Open day → the floating Add pill → Reminder. */
await page.click('#modal-layer button:has-text("Open day")');
await page.waitForTimeout(400);
await page.click('[data-cal-add]');
await page.waitForTimeout(400);
await page.click('#modal-layer [data-cal-add-reminder]');
await page.waitForTimeout(400);
const reminder = await page.evaluate(() => ({
  form: !!document.querySelector('#rem-title'),
  history: /Routine history/.test(document.querySelector('#modal-layer').innerText),
}));
expect('a calendar day can add an event', reminder.form, true);
expect('the calendar reminder dialog offers routine history', reminder.history, true);
await page.click('#modal-layer .modal-close').catch(() => {});

/* The calendar header keeps its button; the phone must not scroll sideways. */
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

/* The header button has no day behind it, so it keeps the last days. */
await page.click('[data-routine-history]');
await page.waitForTimeout(600);
const headHistory = await page.evaluate(() => ({
  days: document.querySelectorAll('#modal-layer .rh-day').length,
  text: document.querySelector('#modal-layer').textContent,
}));
expect('the calendar header history still lists the last days', /The last \d+ days/.test(headHistory.text), true);
await page.click('#modal-layer button:has-text("Close")').catch(() => {});

/* ------------------- hours carry at 0.6 and follow the habit --------------- */
const hoursText = await page.evaluate(() => ({
  third: PH.util.hours(0.3 * 3600),
  six: PH.util.hours(0.6 * 3600),
  pointNine: PH.util.hours(0.9 * 3600),
  onePointFour: PH.util.hours(1.4 * 3600),
  onePointEight: PH.util.hours(1.8 * 3600),
  eleven: PH.util.hours(11 * 3600),
}));
expect('0.3 hrs stays 0.3 hrs', hoursText.third, '0.3 hrs');
expect('0.6 hrs carries to 1 hr', hoursText.six, '1 hr');
expect('0.9 hrs carries to 1 hr', hoursText.pointNine, '1 hr');
expect('1.4 hrs keeps its tenth', hoursText.onePointFour, '1.4 hrs');
expect('1.8 hrs carries to 2 hrs', hoursText.onePointEight, '2 hrs');
expect('whole hours stay whole', hoursText.eleven, '11 hrs');

/* A routine that repeats a habit is worth the habit's hours, not the 1-hour
   default the routine form starts with. */
const borrowed = await page.evaluate(() => {
  const today = PH.util.todayKey();
  PH.state.challenges = PH.state.challenges || [];
  const challenge = { id: 'ch_test_hours', title: 'Hours test', section: 'body', status: 'active',
    weekPlans: { 1: [{ id: 'h_test_hours', name: 'Jump rope', hours: 0.3, categoryId: 'cat_exercise', section: 'body' }] }, checks: {} };
  PH.state.challenges.push(challenge);
  PH.state.routines.push({ id: 'r_test_hours', name: 'Jump rope', section: 'body', categoryId: 'cat_exercise',
    days: [0, 1, 2, 3, 4, 5, 6], hours: 1, createdAt: new Date().toISOString() });
  PH.state.routineDone[today] = (PH.state.routineDone[today] || []).concat(['r_test_hours']);
  PH.store.commit();
  const routine = PH.state.routines.find((r) => r.id === 'r_test_hours');
  return {
    hours: PH.scoring.routineHours(routine),
    seconds: PH.scoring.routineSeconds(routine),
    habitHours: Number(challenge.weekPlans[1][0].hours),
  };
});
expect('a routine borrows the hours of the habit it repeats', borrowed.hours, 0.3);
expect('its ticks are worth the habit hours', borrowed.seconds, 1080);
expect('the habit itself is unchanged', borrowed.habitHours, 0.3);

expect('no page errors', errors.length, 0);
if (errors.length) console.log(errors.slice(0, 5));

await browser.close();
server.close();
const failed = checks.filter((c) => !c.ok);
console.log(failed.length ? `\n${failed.length} failed` : '\nall checks passed');
process.exit(failed.length ? 1 : 0);
