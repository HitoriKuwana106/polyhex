/* Dependency-free static server for the PolyHex shell.
   Usage: node tools/serve.mjs [port]
   Serves the project root on 127.0.0.1 so the app gets a secure origin
   (storage, service worker) exactly like a deployed build.

   The Playwright suites import startServer() so they get the same server on a
   free port; running the file directly still prints its URL and stays up. */
import { createServer } from 'node:http';
import { createReadStream } from 'node:fs';
import { stat } from 'node:fs/promises';
import { extname, join, normalize, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.fbx': 'application/octet-stream',
  '.glb': 'model/gltf-binary',
  '.wasm': 'application/wasm',
  '.txt': 'text/plain; charset=utf-8',
};

export function startServer(rootDir, requestedPort) {
  const root = resolve(rootDir || process.cwd());
  /* 0 asks the OS for a free port, so it must survive the default. */
  const port = requestedPort === undefined || requestedPort === null || requestedPort === ''
    ? 4173
    : Number(requestedPort);
  const server = createServer(async (request, response) => {
    try {
      const url = new URL(request.url || '/', 'http://127.0.0.1');
      let pathname = decodeURIComponent(url.pathname);
      if (pathname.endsWith('/')) pathname += 'index.html';
      const target = normalize(join(root, pathname));
      if (!target.startsWith(root + sep) && target !== root) {
        response.writeHead(403).end('Forbidden');
        return;
      }
      let file = target;
      try {
        const info = await stat(file);
        if (info.isDirectory()) file = join(file, 'index.html');
      } catch (error) {
        response.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' }).end('Not found');
        return;
      }
      const type = TYPES[extname(file).toLowerCase()] || 'application/octet-stream';
      response.writeHead(200, {
        'content-type': type,
        /* The service worker must never be cached by the browser itself. */
        'cache-control': file.endsWith('sw.js') ? 'no-cache' : 'no-store',
      });
      createReadStream(file).pipe(response);
    } catch (error) {
      response.writeHead(500, { 'content-type': 'text/plain; charset=utf-8' }).end('Server error');
    }
  });
  return new Promise((done) => {
    server.listen(port, '127.0.0.1', () => done({ server, port: server.address().port }));
  });
}

const invokedDirectly = process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (invokedDirectly) {
  startServer(process.cwd(), process.argv[2]).then(function (started) {
    console.log(`PolyHex on http://127.0.0.1:${started.port}/ (root ${resolve(process.cwd())})`);
  });
}
