/* Build the web payload Capacitor ships inside the Android app.
   PolyHex has no bundler: the same files the browser loads are copied into
   www/. sw.js stays out on purpose — a WebView does not run service workers. */
import { cpSync, mkdirSync, rmSync, statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const out = join(root, 'www');

/* Only the runtime shell. Never copy node_modules, android/, tools/ or the
   user's own Backups and notes folders. */
const ENTRIES = ['index.html', 'manifest.webmanifest', 'sw.js', 'js', 'styles', 'assets', 'vendor'];

rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });

for (const entry of ENTRIES) {
  const from = join(root, entry);
  try {
    statSync(from);
  } catch (error) {
    console.error('[build-web] missing ' + entry);
    process.exitCode = 1;
    continue;
  }
  cpSync(from, join(out, entry), { recursive: true });
}

console.log('[build-web] wrote ' + out);
