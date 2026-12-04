// Check the installed Android app itself, through its WebView DevTools socket.
// Read-only: it inspects state and opens/closes the routine modal, never writes.
// Playwright's connectOverCDP cannot handshake with an Android WebView (no Browser
// domain), so this speaks the wire protocol to the page socket directly.
//   adb forward tcp:9222 localabstract:webview_devtools_remote_<pid>
//   node tools/verify-phone.mjs
const results = [];
const report = (name, detail) => {
  results.push({ name, detail });
  console.log(`${name}  ${typeof detail === 'string' ? detail : JSON.stringify(detail)}`);
};

/* The WebView's HTTP discovery endpoint wedges after a couple of requests (and
   Node's fetch cannot reach it at all), so the target id comes from one curl call:
   WEBVIEW_TARGET=<id> node tools/verify-phone.mjs */
const targetId = process.env.WEBVIEW_TARGET;
if (!targetId) throw new Error('set WEBVIEW_TARGET to the page target id from /json/list');
const target = { url: 'https://localhost/' };

const ws = new WebSocket(`ws://127.0.0.1:9222/devtools/page/${targetId}`);
await new Promise((resolve, reject) => {
  ws.onopen = resolve;
  ws.onerror = (e) => reject(new Error('socket did not open: ' + (e && e.message)));
});

let nextId = 1;
const pending = new Map();
const pageErrors = [];
ws.onmessage = (event) => {
  const msg = JSON.parse(event.data);
  if (msg.id && pending.has(msg.id)) {
    const { resolve, reject } = pending.get(msg.id);
    pending.delete(msg.id);
    if (msg.error) reject(new Error(msg.error.message));
    else resolve(msg.result);
    return;
  }
  if (msg.method === 'Runtime.exceptionThrown') {
    pageErrors.push((msg.params.exceptionDetails.exception?.description || msg.params.exceptionDetails.text || '').split('\n')[0]);
  }
};
const send = (method, params = {}) => new Promise((resolve, reject) => {
  const id = nextId++;
  pending.set(id, { resolve, reject });
  ws.send(JSON.stringify({ id, method, params }));
});
const evaluate = async (expression) => {
  const out = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
  if (out.exceptionDetails) {
    throw new Error('page threw: ' + (out.exceptionDetails.exception?.description || out.exceptionDetails.text || '').split('\n').slice(0, 2).join(' | '));
  }
  return out.result.value;
};

try {
  await send('Runtime.enable');
  report('page', { url: target.url, title: await evaluate('document.title') });

  for (let i = 0; i < 120; i++) {
    if (await evaluate('!!window.PH')) break;
    await new Promise((r) => setTimeout(r, 500));
  }

  report('build under test', await evaluate(`({
    journalFileFor: typeof PH.editor.journalFileFor,
    storageReady: !!(PH.storage.state && PH.storage.state().ready),
    journalCount: (PH.state.journals || []).length,
    missingCount: (PH.state.journals || []).filter((j) => j.missing).length,
    routines: (PH.state.routines || []).length,
  })`));

  report('journal entries on device', await evaluate(`(async () => {
    const list = (PH.state.journals || []).slice(-6);
    const out = [];
    for (const j of list) {
      let found = null;
      try { found = await PH.editor.journalFileFor(j.date); } catch (e) { found = 'error: ' + e.message; }
      out.push({ date: j.date, flaggedMissing: !!j.missing, file: j.file || '-', found });
    }
    return out;
  })()`));

  report('routine picker on device', await evaluate(`(async () => {
    let shape = null;
    try {
      PH.pages.challenges.openRoutineModal(null);
      await new Promise((r) => setTimeout(r, 800));
      shape = {
        oldSelect: !!document.querySelector('#rt-habit'),
        hobbyChips: document.querySelectorAll('#rt-picker .hobby-chip').length,
        habitRows: Array.from(document.querySelectorAll('#rt-picker .check-row')).map((r) => r.innerText.replace(/\\n/g, ' ').slice(0, 60)),
        repeatLabels: Array.from(document.querySelectorAll('#rt-days .check')).map((c) => c.innerText.trim()),
        hasPicker: !!document.querySelector('#rt-picker'),
      };
    } catch (e) {
      shape = 'error: ' + e.message;
    } finally {
      try { PH.ui.closeAllModals(); } catch (e) { /* nothing open */ }
    }
    return shape;
  })()`));

  if (pageErrors.length) report('page errors', pageErrors.slice(0, 5));
} catch (error) {
  report('FAILED', String((error && error.message) || error));
} finally {
  try { ws.close(); } catch (e) { /* already closed */ }
}
