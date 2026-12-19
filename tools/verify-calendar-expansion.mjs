/* Verifies the expanded calendar (phase 1): view switcher, shared header,
   layers sheet, monthly markers/summary/challenge bars/day sheet, yearly
   heatmap and summary, weekly strip, agenda, add pill, menu and search.
   Run with: node tools/verify-calendar-expansion.mjs */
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

const { server, port } = await startServer(root, 0);
const base = `http://127.0.0.1:${port}`;
const browser = await chromium.launch({ headless: true });
const context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, deviceScaleFactor: 1 });
const page = await context.newPage();
const errors = [];
page.on('pageerror', (e) => errors.push(String(e.message).split('\n')[0]));
page.on('console', (msg) => {
  if (msg.type() !== 'error') return;
  if (/Failed to load resource/.test(msg.text())) return;
  errors.push('console: ' + msg.text().slice(0, 200));
});
await page.route('**/*', (r) => {
  const url = r.request().url();
  if (url.startsWith(base) || url.startsWith('data:') || url.startsWith('blob:')) return r.continue();
  return r.abort();
});

console.log('engine: ' + engine);
const checks = [];
function expect(name, actual, wanted) {
  const ok = JSON.stringify(actual) === JSON.stringify(wanted);
  checks.push({ name, actual, wanted, ok });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}: ${JSON.stringify(actual)}${ok ? '' : ' (wanted ' + JSON.stringify(wanted) + ')'}`);
}
async function shot(name) {
  try { await page.screenshot({ path: path.join(artifacts, name), timeout: 8000 }); }
  catch (e) { console.log('NOTE  screenshot skipped: ' + name); }
}
async function closeModals() { await page.evaluate(() => PH.ui.closeAllModals()); await page.waitForTimeout(200); }
async function view(name) { await page.click(`[data-cal-view="${name}"]`); await page.waitForTimeout(350); }
async function overflow() {
  return page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 2);
}

await page.goto(base + '/', { waitUntil: 'domcontentloaded', timeout: 120000 });
await page.waitForFunction(() => !document.getElementById('welcome').hidden, null, { timeout: 120000 });
await page.fill('#welcome-name', 'Ana');
await page.click('.gender-option[data-gender="female"]');
await page.click('[data-create-workspace]');
await page.waitForFunction(() => !document.getElementById('app').hidden, null, { timeout: 120000 });

/* ------------------------------- seed data -------------------------------- */
const seeded = await page.evaluate(async () => {
  const U = PH.util;
  const today = U.todayKey();
  const d = U.parseKey(today);
  const y = d.getFullYear(), m = d.getMonth();
  const first = U.dateKey(new Date(y, m, 1));
  const last = U.dateKey(new Date(y, m + 1, 0));
  const yesterday = U.addDays(today, -1);
  await PH.storage.writeFile('Journals/' + today + '.md', '---\ntitle: "Seed note"\n---\n\nBody.\n');
  PH.state.journals = [{ date: today, title: 'Seed note', file: 'Journals/' + today + '.md', moods: [], body: '' }];
  PH.state.reminders = [{ id: 'rem1', title: 'Call the dentist', date: today, time: '09:30', repeat: 'none' }];
  PH.state.routines = [{ id: 'r1', name: 'Morning walk', section: 'body', days: [0, 1, 2, 3, 4, 5, 6], hours: 1, createdAt: new Date(Date.now() - 5 * 86400000).toISOString() }];
  PH.state.routineDone = {};
  PH.state.routineDone[today] = ['r1'];
  PH.state.routineDone[yesterday] = ['r1'];
  PH.state.challenges = [{
    id: 'ch1', title: 'Read 3 books', type: 'bucket', term: 'short', status: 'active',
    section: 'mind', start: first + 'T00:00:00', end: last + 'T23:59:59',
    bucket: [{ id: 'b1', title: 'First book', doneAt: new Date().toISOString() }],
    createdAt: new Date().toISOString(),
  }];
  PH.store.commit();
  return { today, first, last, yesterday, year: y, month: m };
});
console.log('seeded: ' + JSON.stringify(seeded));

/* ------------------------------ open calendar ----------------------------- */
await page.evaluate(() => PH.go('calendar'));
await page.waitForSelector('.cal-app', { timeout: 20000 });
await page.waitForTimeout(700);

/* 1. defaults */
const first_ = await page.evaluate(() => ({
  current: document.querySelector('[data-cal-viewbody]').dataset.calCurrent,
  tabs: Array.from(document.querySelectorAll('[data-cal-view]')).map((b) => b.textContent.trim()),
  active: (document.querySelector('.cal-view-tab.on') || {}).textContent,
  title: (document.querySelector('[data-cal-title]') || {}).textContent,
  todayCard: !!document.querySelector('.cal-today'),
  todayTitle: !!document.querySelector('[data-cal-view="today"]'),
  menuBtn: !!document.querySelector('[data-cal-menu]'),
  searchBtn: !!document.querySelector('[data-cal-search]'),
  jump: (document.querySelector('[data-cal-jump]') || {}).textContent,
  jumpIsToday: (document.querySelector('[data-cal-jump]') || {}).textContent.trim() === String(new Date().getDate()),
  pill: (document.querySelector('[data-cal-add]') || {}).textContent.replace(/\s+/g, ' ').trim(),
  layersBtn: !!document.querySelector('[data-cal-layers]'),
  historyBtn: !!document.querySelector('[data-cal-tools] [data-routine-history], [data-routine-history]'),
  journalBtn: !!document.querySelector('[data-add-journal]'),
  lowerCards: document.querySelectorAll('.cal-lower > .card').length,
  analysisCards: document.querySelectorAll('.cal-analysis > .card').length,
  analysisTitles: Array.from(document.querySelectorAll('.cal-analysis .card-title')).map((e) => e.textContent),
  todayAgenda: (document.querySelector('.cal-today .cal-timed .cal-agenda-main b') || {}).textContent,
  todayReminderTime: (document.querySelector('.cal-today .cal-agenda-time') || {}).textContent,
  todayChips: Array.from(document.querySelectorAll('.cal-today .cal-sum-chip')).length,
}));
expect('calendar opens on Today', first_.current, 'today');
expect('four view tabs', first_.tabs, ['Today', 'Daily', 'Monthly', 'Yearly']);
expect('Today tab is active', first_.active, 'Today');
expect('header title says Today', first_.title, 'Today');
expect('Today card renders', first_.todayCard, true);
expect('menu, search, jump and pill are present', [first_.menuBtn, first_.searchBtn, !!first_.jump, first_.layersBtn, first_.journalBtn], [true, true, true, true, true]);
expect('jump button shows today’s number', first_.jumpIsToday, true);
expect('pill says Add on today’s date', first_.pill, '+ Add on ' + await page.evaluate(() => PH.util.fmtDate(PH.util.todayKey(), 'month-day')));
expect('Today card lists the reminder at its time', [first_.todayAgenda, first_.todayReminderTime], ['Call the dentist', '9:30 AM']);
expect('Today card shows summary chips', first_.todayChips >= 5, true);
expect('lower and analysis cards stay', [first_.lowerCards, first_.analysisCards, first_.analysisTitles], [2, 2, ['Monthly Analysis', 'Yearly Analysis']]);
expect('desktop Today does not overflow', await overflow(), false);
await shot('calendar-today-1440.png');

/* 2. add pill → Add sheet */
await page.click('[data-cal-add]');
await page.waitForSelector('.modal.cal-sheet', { timeout: 8000 });
const addSheet = await page.evaluate(() => ({
  title: document.querySelector('.modal.cal-sheet h2').textContent,
  journal: !!document.querySelector('[data-cal-add-journal]'),
  reminder: !!document.querySelector('[data-cal-add-reminder]'),
  bodyClass: document.querySelector('#modal-layer .dialog-layer') !== null,
}));
expect('pill opens the Add sheet', [addSheet.journal, addSheet.reminder], [true, true]);
expect('Add sheet title names the date', /^Add on /.test(addSheet.title), true);
await page.click('#modal-layer [data-cal-add-reminder]');
await page.waitForTimeout(500);
const remModal = await page.evaluate(() => ({
  form: !!document.querySelector('#rem-title'),
  history: /Routine history/.test(document.querySelector('#modal-layer').innerText),
  date: (document.querySelector('#rem-date') || {}).value,
}));
expect('Add sheet reminder opens the reminder dialog for today', remModal.form, true);
expect('reminder dialog offers routine history', remModal.history, true);
await closeModals();

/* 3. search */
await page.click('[data-cal-search]');
await page.waitForSelector('#cal-search-input', { timeout: 8000 });
await page.fill('#cal-search-input', 'dentist');
await page.waitForTimeout(350);
const search = await page.evaluate(() => Array.from(document.querySelectorAll('.cal-search-row')).map((r) => r.innerText.replace(/\s+/g, ' ').trim()));
expect('search finds the reminder', search.length === 1 && /Call the dentist/.test(search[0]), true);
await page.click('.cal-search-row');
await page.waitForTimeout(500);
const searchJump = await page.evaluate(() => ({
  current: document.querySelector('[data-cal-viewbody]').dataset.calCurrent,
  sheet: !!document.querySelector('.modal.cal-sheet'),
  title: (document.querySelector('.modal.cal-sheet h2') || {}).textContent,
}));
expect('search result jumps to the day', [searchJump.current, searchJump.sheet], ['daily', true]);
await closeModals();

/* 4. menu */
await page.click('[data-cal-menu]');
await page.waitForSelector('.cal-menu-list', { timeout: 8000 });
const menuRows = await page.evaluate(() => Array.from(document.querySelectorAll('.cal-menu-row b')).map((b) => b.textContent));
expect('menu lists its rows', menuRows, ['Today', 'Layers', 'Search', 'Routine history', 'Write a journal']);
await closeModals();

/* 5. monthly */
await view('monthly');
const monthly = await page.evaluate(() => {
  const U = PH.util;
  const today = U.todayKey();
  const d = U.parseKey(today);
  const daysInMonth = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate();
  const body = document.querySelector('[data-cal-viewbody]');
  const cells = body.querySelectorAll('.cal-cell[data-day]');
  const todayCell = body.querySelector('.cal-cell.today');
  const cellRect = (el) => { const r = el.getBoundingClientRect(); return { l: Math.round(r.left), r: Math.round(r.right) }; };
  const bars = Array.from(body.querySelectorAll('.cal-cbar')).map((b) => {
    const r = b.getBoundingClientRect(), w = b.closest('.cal-week').getBoundingClientRect();
    return { left: r.left >= w.left - 1, right: r.right <= w.right + 1, height: Math.round(r.height), insideWeek: r.top >= w.top - 1 && r.bottom <= w.bottom + 1, visible: r.width >= 10 };
  });
  return {
    current: body.dataset.calCurrent,
    title: document.querySelector('[data-cal-title]').textContent,
    wantedTitle: U.monthLabel(d.getFullYear(), d.getMonth()),
    cells: cells.length,
    wantedCells: daysInMonth,
    heads: Array.from(body.querySelectorAll('.cal-grid-head div')).length,
    todayExists: !!todayCell,
    todayNum: todayCell ? todayCell.querySelector('.cal-num').textContent : '',
    todayNumWanted: String(d.getDate()),
    todayJournal: !!(todayCell && todayCell.querySelector('.cal-mk.dot.journal')),
    todayTasks: (todayCell && todayCell.querySelector('.cal-mk.tasks') || {}).textContent || '',
    todayRem: !!(todayCell && todayCell.querySelector('.cal-mk.dot.rem')),
    todayMore: (todayCell && todayCell.querySelector('.cal-mk.more') || {}).textContent || '',
    todayLevel: todayCell ? todayCell.className : '',
    summary: Array.from(body.querySelectorAll('.cal-msum')).map((s) => s.textContent.replace(/\s+/g, ' ').trim()),
    bars: bars.length,
    barsOk: bars.length > 0 && bars.every((b) => b.left && b.right && b.insideWeek && b.height >= 2 && b.visible),
    prevNext: !!document.querySelector('[data-cal-prev]') && !!document.querySelector('[data-cal-next]'),
    gridClass: !!body.querySelector('.cal-week'),
    headBeforeGrid: body.querySelector('.cal-grid-head') !== null,
    lowerAfter: document.querySelector('.cal-app').nextElementSibling.className,
  };
});
expect('Monthly tab switches view', monthly.current, 'monthly');
expect('Monthly title is the month label', [monthly.title, monthly.wantedTitle], [monthly.wantedTitle, monthly.wantedTitle]);
expect('month grid has one cell per day', [monthly.cells, monthly.wantedCells], [monthly.wantedCells, monthly.wantedCells]);
expect('weekday heads are seven', monthly.heads, 7);
expect('today cell carries its number', [monthly.todayExists, monthly.todayNum, monthly.todayNumWanted], [true, monthly.todayNumWanted, monthly.todayNumWanted]);
/* Journal dot, streak flame and 1/1 fill three slots; the reminder dot folds into +1. */
expect('today cell shows journal, tasks and folded reminder markers', [monthly.todayJournal, monthly.todayTasks, monthly.todayRem || monthly.todayMore], [true, '1/1', '+1']);
expect('today cell has a consistency tint', /lv[1-4]/.test(monthly.todayLevel), true);
expect('month summary has three figures', monthly.summary.length, 3);
expect('month summary labels', monthly.summary.map((s) => s.replace(/^\d+\s*/, '')), ['Tasks done', 'Perfect days', 'Current streak']);
expect('challenge bars are drawn inside their week rows', [monthly.bars > 0, monthly.barsOk], [true, true]);
expect('arrows appear in Monthly', monthly.prevNext, true);
expect('lower blocks follow the calendar app', monthly.lowerAfter, 'cal-lower');
expect('desktop Monthly does not overflow', await overflow(), false);
await shot('calendar-monthly-1440.png');

/* 6. day sheet from a month cell + routine history + Open day */
await page.click(`.cal-cell[data-day="${seeded.today}"]`);
await page.waitForSelector('.modal.cal-sheet', { timeout: 8000 });
const sheet = await page.evaluate((today) => {
  return {
    title: document.querySelector('.modal.cal-sheet h2').textContent,
    wanted: PH.util.fmtDate(today, 'long'),
    agenda: document.querySelector('.cal-sheet-agenda').innerText.replace(/\s+/g, ' '),
    buttons: Array.from(document.querySelectorAll('.modal.cal-sheet .modal-actions .btn')).map((b) => b.textContent.trim()),
    chips: Array.from(document.querySelectorAll('.modal.cal-sheet .cal-sum-chip')).length,
    ring: !!document.querySelector('.modal.cal-sheet .ring-wrap svg, .modal.cal-sheet .ring'),
  };
}, seeded.today);
expect('day sheet names the full date', [sheet.title, sheet.wanted], [sheet.wanted, sheet.wanted]);
expect('day sheet lists the day’s items', ['Call the dentist', 'Read 3 books', 'Journal: Seed note'].every((t) => sheet.agenda.includes(t)), true);
expect('day sheet buttons', sheet.buttons, ['Close', 'Routine history', 'Open journal', 'Open day']);
expect('day sheet has summary chips and a consistency ring', [sheet.chips, sheet.ring], [5, true]);
await page.click('#modal-layer button:has-text("Routine history")');
await page.waitForTimeout(400);
const rh = await page.evaluate(() => ({
  days: document.querySelectorAll('#modal-layer .rh-day').length,
  text: (document.querySelector('#modal-layer .routine-history') || {}).innerText || '',
}));
expect('routine history from a day lists only that day', rh.days, 1);
expect('routine history names the routine', /Morning walk/.test(rh.text), true);
await closeModals();
await page.click(`.cal-cell[data-day="${seeded.today}"]`);
await page.waitForSelector('.modal.cal-sheet', { timeout: 8000 });
await page.click('#modal-layer button:has-text("Open day")');
await page.waitForTimeout(450);
const openedDay = await page.evaluate(() => ({
  current: document.querySelector('[data-cal-viewbody]').dataset.calCurrent,
  modal: !!document.querySelector('.modal.cal-sheet'),
  selected: (document.querySelector('.cal-ws-day.selected') || {}).dataset.calDay,
}));
expect('Open day switches to Daily with that day selected', [openedDay.current, openedDay.modal, openedDay.selected], ['daily', false, seeded.today]);

/* 7. daily view */
const daily = await page.evaluate(() => {
  const strip = document.querySelectorAll('.cal-weekstrip .cal-ws-day');
  const todayBtn = document.querySelector('.cal-ws-day.today');
  const list = document.querySelector('.cal-daily .cal-day-list');
  return {
    strip: strip.length,
    today: !!todayBtn,
    todayNum: todayBtn ? todayBtn.querySelector('.cal-ws-num').textContent : '',
    selected: document.querySelectorAll('.cal-ws-day.selected').length,
    marksOnToday: todayBtn ? todayBtn.querySelectorAll('.cal-ws-marks > *').length : 0,
    listText: list ? list.innerText.replace(/\s+/g, ' ') : '',
    title: document.querySelector('.cal-viewcard-title').textContent,
    arrows: !!document.querySelector('[data-cal-prev]') && !!document.querySelector('[data-cal-next]'),
  };
});
expect('Daily week strip has seven days', daily.strip, 7);
expect('today is marked and selected', [daily.today, daily.selected], [true, 1]);
expect('today shows strip marks', daily.marksOnToday >= 1, true);
expect('daily list shows the day items', ['Call the dentist', 'Read 3 books', 'Morning walk'].every((t) => daily.listText.includes(t)), true);
expect('Daily has range arrows', daily.arrows, true);
await shot('calendar-daily-1440.png');

/* agenda toggle */
await page.click('[data-cal-agenda-toggle]');
await page.waitForTimeout(350);
const agenda = await page.evaluate(() => ({
  list: !!document.querySelector('.cal-agenda-list'),
  more: !!document.querySelector('[data-cal-agenda-more]'),
  groups: document.querySelectorAll('.cal-agenda-group').length,
  pressed: document.querySelector('[data-cal-agenda-toggle]').getAttribute('aria-pressed'),
}));
expect('Agenda lists upcoming days with a load-more button', [agenda.list, agenda.more, agenda.groups >= 2, agenda.pressed], [true, true, true, 'true']);
await page.click('[data-cal-agenda-toggle]');
await page.waitForTimeout(300);

/* next / prev / jump */
const before = await page.evaluate(() => PH.cal.focused());
await page.click('[data-cal-next]');
await page.waitForTimeout(300);
const nextKey = await page.evaluate(() => PH.cal.focused());
await page.click('[data-cal-jump]');
await page.waitForTimeout(300);
const backKey = await page.evaluate(() => ({ focused: PH.cal.focused(), view: PH.state.calendar.view }));
expect('next moves one day forward', nextKey, await page.evaluate((k) => { return PH.util.addDays(k, 1); }, before));
expect('jump-to-today returns to today in the same view', [backKey.focused, backKey.view], [seeded.today, 'daily']);
await view('monthly');
const beforeMonth = await page.evaluate(() => ({ title: document.querySelector('[data-cal-title]').textContent, date: PH.cal.focused() }));
await page.click('[data-cal-next]');
await page.waitForTimeout(300);
const afterMonth = await page.evaluate(() => ({ title: document.querySelector('[data-cal-title]').textContent, date: PH.cal.focused() }));
expect('month arrow moves to next month', afterMonth.title !== beforeMonth.title && afterMonth.date > beforeMonth.date, true);
await page.click('[data-cal-prev]');
await page.waitForTimeout(300);
expect('month arrow returns', await page.evaluate(() => document.querySelector('[data-cal-title]').textContent), beforeMonth.title);

/* 8. layers sheet */
await page.click('[data-cal-layers]');
await page.waitForSelector('.cal-layer-list', { timeout: 8000 });
const layerRows = await page.evaluate(() => Array.from(document.querySelectorAll('.cal-layer-row')).map((r) => r.innerText.replace(/\s+/g, ' ').trim()));
expect('layers sheet lists all eight layers', layerRows.length, 8);
const layerNames = ['Journals', 'Streak days', 'Tasks', 'Routines', 'Challenges', 'Weekly challenge slots', 'Reminders', 'Google Calendar events'];
expect('layers names', layerRows.map((l, i) => l.startsWith(layerNames[i])), [true, true, true, true, true, true, true, true]);
await page.uncheck('[data-cal-layer="journals"]');
await page.waitForTimeout(350);
const hidden = await page.evaluate((today) => {
  return {
    dot: !!document.querySelector(`.cal-cell[data-day="${today}"] .cal-mk.dot.journal`),
    state: PH.state.calendar.layers.journals,
    stillOpen: !!document.querySelector('.modal.cal-sheet'),
  };
}, seeded.today);
expect('turning Journals off hides the journal dot', hidden.dot, false);
expect('layer choice is saved in state', hidden.state, false);
await page.uncheck('[data-cal-layer="challenges"]');
await page.waitForTimeout(300);
const noBars = await page.evaluate(() => document.querySelectorAll('.cal-cbar').length);
expect('turning Challenges off hides the challenge bars', noBars, 0);
await page.check('[data-cal-layer="journals"]');
await page.check('[data-cal-layer="challenges"]');
await page.waitForTimeout(300);
await closeModals();

/* persistence after reload */
await page.reload({ waitUntil: 'domcontentloaded', timeout: 120000 });
await page.waitForFunction(() => !document.getElementById('app').hidden, null, { timeout: 120000 });
await page.waitForSelector('.cal-app', { timeout: 20000 });
await page.waitForTimeout(600);
const persisted = await page.evaluate(() => ({
  view: document.querySelector('[data-cal-viewbody]') ? document.querySelector('[data-cal-viewbody]').dataset.calCurrent : null,
  stateView: PH.state.calendar.view,
  hash: location.hash,
}));
expect('reload keeps the last view and date', [persisted.view, persisted.stateView], ['monthly', 'monthly']);
expect('reload keeps the month shown', await page.evaluate(() => document.querySelector('[data-cal-title]').textContent), beforeMonth.title);

/* 9. yearly */
await view('yearly');
const yearly = await page.evaluate(({ year, today }) => {
  const body = document.querySelector('[data-cal-viewbody]');
  const minis = body.querySelectorAll('.cal-mini');
  const grid = body.querySelector('.cal-year-grid');
  const cols = getComputedStyle(grid).gridTemplateColumns.split(' ').length;
  const tinyCells = body.querySelectorAll('.cal-yday');
  const tinted = body.querySelectorAll('.cal-yday.lv1, .cal-yday.lv2, .cal-yday.lv3, .cal-yday.lv4');
  const todayCell = body.querySelector(`.cal-yday[data-cal-yday="${today}"]`);
  return {
    current: body.dataset.calCurrent,
    title: document.querySelector('[data-cal-title]').textContent,
    year: String(year),
    minis: minis.length,
    heads: Array.from(body.querySelectorAll('.cal-mini-head')).map((h) => h.textContent),
    cols,
    tinyCells: tinyCells.length,
    tinted: tinted.length,
    todayToday: todayCell ? todayCell.classList.contains('today') : false,
    summary: Array.from(body.querySelectorAll('.cal-year-summary .cal-msum')).map((s) => s.querySelector('span').textContent.trim()),
    hours: Array.from(body.querySelectorAll('.cal-hours-chip')).map((s) => s.textContent.replace(/\s+/g, ' ').trim()),
    arrows: !!document.querySelector('[data-cal-prev]') && !!document.querySelector('[data-cal-next]'),
  };
}, seeded);
expect('Yearly tab switches view', [yearly.current, yearly.title], ['yearly', yearly.year]);
expect('twelve mini months', [yearly.minis, yearly.heads], [12, ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']]);
expect('year heatmap has day squares, some tinted', [yearly.tinyCells > 300, yearly.tinted > 0], [true, true]);
expect('today is marked in the year heatmap', yearly.todayToday, true);
expect('year summary has four figures', yearly.summary.length, 4);
expect('year summary labels', yearly.summary, ['Perfect days', 'Longest streak', 'Journals', 'Challenges done / failed']);
expect('year hours cover the three sections', yearly.hours.map((h) => h.split(' ')[0]), ['Mind', 'Body', 'Soul']);
expect('Yearly has arrows', yearly.arrows, true);
expect('desktop Yearly does not overflow', await overflow(), false);
await shot('calendar-yearly-1440.png');

/* year arrows */
await page.click('[data-cal-next]');
await page.waitForTimeout(350);
const nextYear = await page.evaluate(() => document.querySelector('[data-cal-title]').textContent);
expect('year arrow moves to next year', nextYear, String(seeded.year + 1));
await page.click('[data-cal-prev]');
await page.waitForTimeout(350);
expect('year arrow returns', await page.evaluate(() => document.querySelector('[data-cal-title]').textContent), String(seeded.year));

/* month head → Monthly; day square → Daily */
const march = await page.evaluate(() => { const b = Array.from(document.querySelectorAll('.cal-mini-head')).find((x) => x.textContent === 'Mar'); b.click(); return null; });
await page.waitForTimeout(400);
const toMonth = await page.evaluate(() => ({ current: document.querySelector('[data-cal-viewbody]').dataset.calCurrent, title: document.querySelector('[data-cal-title]').textContent, minis: document.querySelectorAll('.cal-mini').length, cells: document.querySelectorAll('.cal-cell[data-day]').length }));
expect('tapping a mini month opens Monthly', [toMonth.current, /^March \d{4}$/.test(toMonth.title), toMonth.cells > 27, toMonth.minis], ['monthly', true, true, 0]);
await view('yearly');
await page.evaluate((key) => { document.querySelector(`[data-cal-yday="${key}"]`).click(); }, seeded.yesterday);
await page.waitForTimeout(400);
const toDay = await page.evaluate(() => ({ current: document.querySelector('[data-cal-viewbody]').dataset.calCurrent, focused: PH.cal.focused(), selected: (document.querySelector('.cal-ws-day.selected') || {}).dataset.calDay }));
expect('tapping a past day square opens Daily on that day', [toDay.current, toDay.focused, toDay.selected], ['daily', seeded.yesterday, seeded.yesterday]);

/* 10. phone layout */
await page.setViewportSize({ width: 390, height: 844 });
await page.waitForTimeout(400);
const phone = {};
for (const name of ['today', 'daily', 'monthly', 'yearly']) {
  await view(name);
  phone[name] = await overflow();
  if (name === 'monthly' || name === 'yearly' || name === 'today') await shot(`calendar-${name}-390.png`);
}
expect('no view overflows on a phone', phone, { today: false, daily: false, monthly: false, yearly: false });
await view('yearly');
const phoneYearCols = await page.evaluate(() => getComputedStyle(document.querySelector('.cal-year-grid')).gridTemplateColumns.split(' ').length);
expect('phone Yearly uses two columns', phoneYearCols, 2);
await view('monthly');
const phoneRows = await page.evaluate(() => {
  const rows = Array.from(document.querySelectorAll('.cal-week')).map((w) => new Set(Array.from(w.querySelectorAll('.cal-cell[data-day]')).map((c) => Math.round(c.getBoundingClientRect().top))).size);
  return rows.every((n) => n === 1);
});
expect('month cells stay on one line per week on a phone', phoneRows, true);
const phonePill = await page.evaluate(() => {
  const r = document.querySelector('[data-cal-add]').getBoundingClientRect();
  return { inView: r.left >= 0 && r.right <= window.innerWidth && r.bottom <= window.innerHeight, h: Math.round(r.height) };
});
expect('Add pill fits the phone screen', [phonePill.inView, phonePill.h >= 40], [true, true]);
await shot('calendar-monthly-390.png');

/* 11. errors */
expect('no page errors', errors, []);

const failed = checks.filter((c) => !c.ok);
console.log(`\n${checks.length - failed.length}/${checks.length} checks passed`);
await browser.close();
server.close();
console.log(failed.length ? 'CALENDAR EXPANSION FAILED' : 'CALENDAR EXPANSION PASSED');
process.exit(failed.length ? 1 : 0);
