// Tiny static file server for the PolyHex repo, shared by the Playwright scripts.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';

const types = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.json': 'application/json',
  '.webmanifest': 'application/manifest+json', '.md': 'text/markdown; charset=utf-8',
  '.woff': 'font/woff', '.woff2': 'font/woff2', '.ttf': 'font/ttf', '.wasm': 'application/wasm',
};

// Serves `root` on an ephemeral loopback port. Returns { server, port }.
export function startServer(root, onRequest) {
  return new Promise((resolve) => {
    const server = http.createServer((req, res) => {
      const urlPath = decodeURIComponent((req.url || '/').split('?')[0]);
      if (onRequest) onRequest(urlPath);
      const file = path.join(root, urlPath === '/' ? 'index.html' : urlPath);
      if (!file.startsWith(root)) { res.writeHead(403); res.end('forbidden'); return; }
      fs.stat(file, (err, stat) => {
        if (err || stat.isDirectory()) { res.writeHead(404); res.end('not found'); return; }
        res.writeHead(200, {
          'Content-Type': types[path.extname(file).toLowerCase()] || 'application/octet-stream',
          'Cache-Control': 'no-store',
        });
        fs.createReadStream(file).pipe(res);
      });
    });
    server.listen(0, '127.0.0.1', () => resolve({ server, port: server.address().port }));
  });
}

// The app reveals #welcome or #app once storage is ready; first boot can take ~40s.
export function waitForAppReady(page, timeout = 90000) {
  return page.waitForFunction(
    () => !document.getElementById('welcome').hidden || !document.getElementById('app').hidden,
    null,
    { timeout }
  );
}
