// Evaluate one expression inside the installed app's WebView.
//   WEBVIEW_TARGET=<page id> node tools/device-eval.mjs "<js expression>"
const id = process.env.WEBVIEW_TARGET;
if (!id) throw new Error('set WEBVIEW_TARGET');
const expression = process.argv[2];
if (!expression) throw new Error('pass an expression');

const ws = new WebSocket(`ws://127.0.0.1:9222/devtools/page/${id}`);
await new Promise((resolve, reject) => {
  ws.onopen = resolve;
  ws.onerror = () => reject(new Error('socket failed'));
});
let nextId = 1;
const pending = new Map();
ws.onmessage = (event) => {
  const msg = JSON.parse(event.data);
  if (msg.id && pending.has(msg.id)) {
    const { resolve, reject } = pending.get(msg.id);
    pending.delete(msg.id);
    if (msg.error) reject(new Error(msg.error.message));
    else resolve(msg.result);
  }
};
const send = (method, params = {}) => new Promise((resolve, reject) => {
  const n = nextId++;
  pending.set(n, { resolve, reject });
  ws.send(JSON.stringify({ id: n, method, params }));
});
const out = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
if (out.exceptionDetails) {
  console.error('PAGE THREW: ' + (out.exceptionDetails.exception?.description || out.exceptionDetails.text || '').split('\n').slice(0, 3).join(' | '));
} else {
  console.log(JSON.stringify(out.result.value, null, 1));
}
ws.close();
