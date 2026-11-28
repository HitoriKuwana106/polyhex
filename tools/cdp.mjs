// Minimal Chromium driver over the DevTools protocol, so the diagnostics can run
// even when the Playwright package is not installed. Uses the browser bundle that
// Playwright already downloaded.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

function chromiumPath() {
  /* The bundled Playwright download can disappear between runs, so an installed
     Chrome or Edge is used first and the Playwright copies are the fallback. */
  const installed = [
    path.join(process.env.LOCALAPPDATA || '', 'Google/Chrome/Application/chrome.exe'),
    path.join(process.env.PROGRAMFILES || '', 'Google/Chrome/Application/chrome.exe'),
    path.join(process.env['PROGRAMFILES(X86)'] || '', 'Microsoft/Edge/Application/msedge.exe'),
    path.join(process.env.PROGRAMFILES || '', 'Microsoft/Edge/Application/msedge.exe'),
  ].filter((p) => p && fs.existsSync(p));
  if (installed.length) return installed[0];
  const base = path.join(process.env.LOCALAPPDATA || '', 'ms-playwright');
  const dirs = fs.readdirSync(base).filter((d) => /^chromium-\d+$/.test(d));
  for (const dir of dirs) {
    const exe = path.join(base, dir, 'chrome-win', 'chrome.exe');
    if (fs.existsSync(exe)) return exe;
  }
  throw new Error('No Chrome, Edge or Playwright chromium found. Install Chrome to run this check.');
}

export async function launch({ port = 9333, width = 390, height = 844, scale = 3, cpu = 4 } = {}) {
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'polyhex-cdp-'));
  const child = spawn(chromiumPath(), [
    '--headless=new',
    '--remote-debugging-port=' + port,
    '--user-data-dir=' + profile,
    '--no-first-run',
    '--no-default-browser-check',
    '--disable-gpu',
    '--disable-extensions',
    '--mute-audio',
    'about:blank',
  ], { stdio: 'ignore' });

  let version = null;
  for (let i = 0; i < 100; i++) {
    await new Promise((r) => setTimeout(r, 150));
    try {
      const res = await fetch(`http://127.0.0.1:${port}/json/version`);
      if (res.ok) { version = await res.json(); break; }
    } catch (e) { /* not up yet */ }
  }
  if (!version) throw new Error('Chromium did not start on port ' + port);

  const tab = await (await fetch(`http://127.0.0.1:${port}/json/new?about:blank`, { method: 'PUT' })).json();
  const ws = new WebSocket(tab.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => { ws.onopen = resolve; ws.onerror = reject; });

  let nextId = 1;
  const pending = new Map();
  const logs = [];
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
      logs.push('pageerror: ' + (msg.params.exceptionDetails.exception?.description || msg.params.exceptionDetails.text || '').split('\n')[0]);
    }
    if (msg.method === 'Runtime.consoleAPICalled' && msg.params.type === 'error') {
      logs.push('console.error: ' + msg.params.args.map((a) => a.value || a.description || '').join(' ').slice(0, 160));
    }
  };

  const send = (method, params = {}) => new Promise((resolve, reject) => {
    const id = nextId++;
    pending.set(id, { resolve, reject });
    ws.send(JSON.stringify({ id, method, params }));
  });

  await send('Runtime.enable');
  await send('Page.enable');
  await send('Emulation.setDeviceMetricsOverride', {
    width, height, deviceScaleFactor: scale, mobile: true,
    screenWidth: width, screenHeight: height,
  });
  await send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
  if (cpu > 1) await send('Emulation.setCPUThrottlingRate', { rate: cpu });

  const evaluate = async (fn, arg) => {
    const expression = typeof fn === 'string' ? fn : `(${fn})(${arg === undefined ? 'undefined' : JSON.stringify(arg)})`;
    const result = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true, allowUnsafeEvalBlockedByCSP: false });
    if (result.exceptionDetails) {
      throw new Error('page threw: ' + (result.exceptionDetails.exception?.description || result.exceptionDetails.text || '').split('\n').slice(0, 3).join(' | '));
    }
    return result.result.value;
  };

  const goto = async (url) => {
    await send('Page.navigate', { url });
    for (let i = 0; i < 600; i++) {
      await new Promise((r) => setTimeout(r, 100));
      try {
        const ready = await evaluate('document.readyState');
        if (ready === 'complete') return;
      } catch (e) { /* still navigating */ }
    }
    throw new Error('Navigation to ' + url + ' never finished');
  };

  const waitFor = async (expression, timeout = 60000) => {
    const started = Date.now();
    while (Date.now() - started < timeout) {
      try { if (await evaluate(expression)) return true; } catch (e) { /* not ready */ }
      await new Promise((r) => setTimeout(r, 120));
    }
    throw new Error('Timed out waiting for: ' + expression);
  };

  const close = async () => {
    try { ws.close(); } catch (e) { /* already closed */ }
    try { child.kill(); } catch (e) { /* already gone */ }
    try { fs.rmSync(profile, { recursive: true, force: true }); } catch (e) { /* temp dir */ }
  };

  return { send, evaluate, goto, waitFor, close, logs };
}
