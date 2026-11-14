// Dumps the mesh composition of each FBX so we can see what the loader keeps or drops.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { startServer } from './serve.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '..');

let engine = 'playwright';
let playwright;
try { playwright = await import('playwright'); } catch { engine = 'playwright-core'; playwright = await import('playwright-core'); }
const { chromium } = playwright;

const { server, port } = await startServer(root);
const base = `http://127.0.0.1:${port}`;
const browser = await chromium.launch({ headless: true });
const context = await browser.newContext();
const page = await context.newPage();
page.on('pageerror', (e) => console.log('pageerror:', String(e.message).split('\n')[0]));

await page.goto(base + '/tools/blank.html', { waitUntil: 'domcontentloaded', timeout: 120000 });

const files = process.argv[2] ? [process.argv[2]] : ['assets/models/Female_Base.fbx', 'assets/models/male body.fbx'];

for (const file of files) {
  console.log(`\n=== ${file} ===`);
  const report = await page.evaluate(async (url) => {
    const mod = await import('/vendor/three/examples/jsm/loaders/FBXLoader.js');
    const abs = '/' + url;
    const res = await fetch(abs);
    if (!res.ok) throw new Error('fetch ' + abs + ' -> ' + res.status);
    const buf = await res.arrayBuffer();
    const t0 = performance.now();
    const root = new mod.FBXLoader().parse(buf, abs.slice(0, abs.lastIndexOf('/') + 1));
    const parseMs = Math.round(performance.now() - t0);
    root.updateMatrixWorld(true);

    const meshes = [];
    root.traverse((o) => {
      if (!o.isMesh || !o.geometry) return;
      const g = o.geometry.clone();
      g.applyMatrix4(o.matrixWorld);
      g.computeBoundingBox();
      const bb = g.boundingBox;
      const mats = Array.isArray(o.material) ? o.material : [o.material];
      meshes.push({
        name: o.name || '(unnamed)',
        verts: o.geometry.attributes.position.count,
        visible: o.visible !== false,
        height: +(bb.max.y - bb.min.y).toFixed(4),
        yMin: +bb.min.y.toFixed(4),
        yMax: +bb.max.y.toFixed(4),
        dx: +(bb.max.x - bb.min.x).toFixed(4),
        dy: +(bb.max.y - bb.min.y).toFixed(4),
        dz: +(bb.max.z - bb.min.z).toFixed(4),
        mats: mats.filter(Boolean).map((m) => ({
          name: m.name || '', transparent: !!m.transparent, opacity: m.opacity, map: !!m.map,
        })),
      });
      g.dispose();
    });

    let overallMin = Infinity, overallMax = -Infinity;
    meshes.forEach((m) => { overallMin = Math.min(overallMin, m.yMin); overallMax = Math.max(overallMax, m.yMax); });
    return { parseMs, count: meshes.length, overallHeight: +(overallMax - overallMin).toFixed(4), meshes };
  }, file);

  console.log(`parse=${report.parseMs}ms meshes=${report.count} overallHeight=${report.overallHeight}`);
  report.meshes
    .slice()
    .sort((a, b) => b.verts - a.verts)
    .forEach((m) => {
      const mats = m.mats.map((x) => `${x.name || 'mat'}${x.transparent ? '(transparent)' : ''}`).join(',');
      const dims = [m.dx, m.dy, m.dz].sort((a, b) => a - b);
      const flatness = dims[2] ? +(dims[0] / dims[2]) : 0;
      console.log(`  ${String(m.verts).padStart(7)} verts  y=[${m.yMin}, ${m.yMax}]  dx=${String(m.dx).padStart(9)} dy=${String(m.dy).padStart(9)} dz=${String(m.dz).padStart(9)}  flat=${flatness.toFixed(3)}  ${m.visible ? '' : 'HIDDEN '}name="${m.name}"  ${mats}`);
    });
  const largest = report.meshes.slice().sort((a, b) => b.verts - a.verts)[0];
  if (largest) {
    const ratio = largest.height / (report.overallHeight || 1);
    console.log(`  -> largest covers ${(ratio * 100).toFixed(1)}% of overall height; merge threshold is 60%`);
  }
}

await browser.close();
server.close();
