// Unit-tests storage.movePath against the in-memory ('local') backend.
// No browser needed: storage.js is loaded into a vm context with small shims.
import vm from 'node:vm';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const code = readFileSync(path.join(here, '..', 'js', 'core', 'storage.js'), 'utf8');

const store = new Map();
const localStorage = {
  getItem: (k) => (store.has(k) ? store.get(k) : null),
  setItem: (k, v) => store.set(k, String(v)),
  removeItem: (k) => store.delete(k),
};

class FakeFileReader {
  readAsDataURL(blob) {
    blob.arrayBuffer().then((buf) => {
      const b64 = Buffer.from(buf).toString('base64');
      this.result = 'data:' + (blob.type || 'application/octet-stream') + ';base64,' + b64;
      if (this.onload) this.onload();
    });
  }
}

const sandbox = {
  window: { PH: {} },
  localStorage,
  // kvGet must degrade to undefined so init() falls back to localStorage.
  indexedDB: { open() { throw new Error('no idb in tests'); } },
  navigator: {},
  FileReader: FakeFileReader,
  Blob,
  atob,
  btoa,
  console,
  URL: { createObjectURL: () => 'blob:stub' },
  TextEncoder,
  TextDecoder,
  setTimeout,
  clearTimeout,
};
sandbox.window.window = sandbox.window;
vm.createContext(sandbox);
vm.runInContext(code, sandbox);

const storage = sandbox.window.PH.storage;
let pass = 0;
const failures = [];

function ok(label, cond, extra) {
  if (cond) { pass++; return; }
  failures.push(label + (extra ? ' — ' + extra : ''));
}
function eq(label, actual, expected) {
  ok(label, JSON.stringify(actual) === JSON.stringify(expected), 'got ' + JSON.stringify(actual) + ', want ' + JSON.stringify(expected));
}

const state = await storage.init();
eq('backend is private local storage', state.kind, 'local');
eq('storage is ready', state.ready, true);

const VAULT = 'Poly Notes';
await storage.writeFile(VAULT + '/Ideas/one.md', '# one');
await storage.writeFile(VAULT + '/Ideas/sub/two.md', '# two');
await storage.writeBinary(VAULT + '/Ideas/pic.png', new Blob([Buffer.from([137, 80, 78, 71, 1, 2, 3])], { type: 'image/png' }));
// a sibling folder to move into
await storage.writeFile(VAULT + '/Archive/.keep', '');

// ---- stat ----
eq('stat sees the folder', await storage.stat(VAULT + '/Ideas'), 'directory');
eq('stat sees the file', await storage.stat(VAULT + '/Ideas/one.md'), 'file');
eq('stat sees nothing for a missing path', await storage.stat(VAULT + '/nope'), null);

// ---- move a single file ----
let r = await storage.movePath(VAULT + '/Ideas/one.md', VAULT + '/Archive');
eq('file move reports the new path', r.to, VAULT + '/Archive/one.md');
eq('file content survives', await storage.readFile(VAULT + '/Archive/one.md'), '# one');
ok('old file is gone', (await storage.stat(VAULT + '/Ideas/one.md')) === null);
eq('already-there move is a no-op', (await storage.movePath(VAULT + '/Archive/one.md', VAULT + '/Archive')).unchanged, true);

// ---- move a whole folder (recursive, incl. binary) ----
r = await storage.movePath(VAULT + '/Ideas', VAULT + '/Archive');
eq('folder move reports the new path', r.to, VAULT + '/Archive/Ideas');
eq('folder move counts both files', r.files, 2);
eq('nested file survives', await storage.readFile(VAULT + '/Archive/Ideas/sub/two.md'), '# two');
eq('old folder is gone', await storage.stat(VAULT + '/Ideas'), null);
eq('old nested file is gone', await storage.stat(VAULT + '/Ideas/sub/two.md'), null);
const png = await storage.readFile(VAULT + '/Archive/Ideas/pic.png');
ok('binary became a data url', String(png).startsWith('data:image/png'), String(png).slice(0, 24));
ok('binary bytes survive', Buffer.from(String(png).split(',')[1], 'base64').equals(Buffer.from([137, 80, 78, 71, 1, 2, 3])));

// ---- collision gets a new name, nothing is overwritten ----
await storage.writeFile(VAULT + '/Other/readme.md', 'other copy');
await storage.writeFile(VAULT + '/Other/target/readme.md', 'existing target');
r = await storage.movePath(VAULT + '/Other/readme.md', VAULT + '/Other/target');
eq('collision renames instead of overwriting', r.to, VAULT + '/Other/target/readme 2.md');
eq('existing target untouched', await storage.readFile(VAULT + '/Other/target/readme.md'), 'existing target');
eq('moved copy readable', await storage.readFile(VAULT + '/Other/target/readme 2.md'), 'other copy');

// ---- guards ----
async function rejects(label, fn, match) {
  try { await fn(); failures.push(label + ' — did not throw'); }
  catch (e) { ok(label, !match || e.message.includes(match), 'message: ' + e.message); }
}
await rejects('cannot move a folder into itself', () => storage.movePath(VAULT + '/Archive/Ideas', VAULT + '/Archive/Ideas'), 'itself');
await rejects('cannot move a folder into its own descendant', () => storage.movePath(VAULT + '/Archive', VAULT + '/Archive/Ideas/sub'), 'itself');
await rejects('refuses a file destination', () => storage.movePath(VAULT + '/Archive/one.md', VAULT + '/Archive/one.md/x'), 'not a folder');
await rejects('refuses a missing source', () => storage.movePath(VAULT + '/ghost', VAULT), 'no longer exists');
ok('guarded moves left everything in place', (await storage.stat(VAULT + '/Archive/Ideas')) === 'directory');

// ---- move back to the vault root ----
r = await storage.movePath(VAULT + '/Archive/Ideas', VAULT);
eq('moves back to the root', r.to, VAULT + '/Ideas');
eq('root move keeps the tree', await storage.readFile(VAULT + '/Ideas/sub/two.md'), '# two');

// ---- a folder colliding with an existing folder also gets a new name ----
await storage.writeFile(VAULT + '/Dup/Ideas/.keep', '');
r = await storage.movePath(VAULT + '/Ideas', VAULT + '/Dup');
eq('folder collision renames', r.to, VAULT + '/Dup/Ideas 2');
eq('renamed folder keeps its files', await storage.readFile(VAULT + '/Dup/Ideas 2/sub/two.md'), '# two');
eq('existing folder untouched', await storage.stat(VAULT + '/Dup/Ideas'), 'directory');

// ---- folder names with dots / no extension ----
await storage.writeFile(VAULT + '/Dots/v1.2 notes.md', 'dotted');
await storage.writeFile(VAULT + '/Dots2/.keep', '');
r = await storage.movePath(VAULT + '/Dots/v1.2 notes.md', VAULT + '/Dots2');
eq('dotted name keeps its extension apart', r.to, VAULT + '/Dots2/v1.2 notes.md');

console.log('\n' + pass + ' passed, ' + failures.length + ' failed');
if (failures.length) {
  failures.forEach((f) => console.log('  FAIL: ' + f));
  process.exit(1);
}
