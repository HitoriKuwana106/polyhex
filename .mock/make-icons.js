// One-off icon generator: draws the PolyHex mark into PNGs with no dependencies.
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

const CRC = (() => {
  const table = new Int32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c;
  }
  return table;
})();

function crc32(buf) {
  let c = -1;
  for (let i = 0; i < buf.length; i++) c = CRC[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ -1) >>> 0;
}

function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body), 0);
  return Buffer.concat([len, body, crc]);
}

function writePNG(file, width, height, rgba) {
  const raw = Buffer.alloc((width * 4 + 1) * height);
  for (let y = 0; y < height; y++) {
    raw[y * (width * 4 + 1)] = 0;
    rgba.copy(raw, y * (width * 4 + 1) + 1, y * width * 4, (y + 1) * width * 4);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; ihdr[9] = 6; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;
  const png = Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', zlib.deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
  fs.writeFileSync(file, png);
  return png.length;
}

// point in convex polygon
function inside(px, py, points) {
  let hit = false;
  for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
    const xi = points[i][0], yi = points[i][1];
    const xj = points[j][0], yj = points[j][1];
    if ((yi > py) !== (yj > py) && px < ((xj - xi) * (py - yi)) / (yj - yi) + xi) hit = !hit;
  }
  return hit;
}

function hexagon(cx, cy, r) {
  const pts = [];
  for (let i = 0; i < 6; i++) {
    const a = -Math.PI / 2 + (i * Math.PI) / 3;
    pts.push([cx + Math.cos(a) * r, cy + Math.sin(a) * r]);
  }
  return pts;
}

function outerStroke(px, py, cx, cy, r, w) {
  const inner = inside(px, py, hexagon(cx, cy, r - w));
  const outer = inside(px, py, hexagon(cx, cy, r));
  return outer && !inner;
}

function render(size, scale) {
  const SS = 3;
  const rgba = Buffer.alloc(size * size * 4);
  const cx = size / 2;
  const cy = size / 2;
  const r = (size * 0.34) * scale;
  const w = Math.max(2, size * 0.032);
  const bg = { r: 11, g: 10, b: 17 };
  const fg = { r: 242, g: 240, b: 246 };
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      let strokeHits = 0, fillHits = 0;
      for (let sy = 0; sy < SS; sy++) {
        for (let sx = 0; sx < SS; sx++) {
          const px = x + (sx + 0.5) / SS;
          const py = y + (sy + 0.5) / SS;
          if (outerStroke(px, py, cx, cy, r, w)) strokeHits++;
          if (inside(px, py, hexagon(cx, cy, r * 0.56))) fillHits++;
        }
      }
      const total = SS * SS;
      const ink = Math.max(strokeHits, fillHits) / total;
      const i = (y * size + x) * 4;
      rgba[i] = Math.round(bg.r + (fg.r - bg.r) * ink);
      rgba[i + 1] = Math.round(bg.g + (fg.g - bg.g) * ink);
      rgba[i + 2] = Math.round(bg.b + (fg.b - bg.b) * ink);
      rgba[i + 3] = 255;
    }
  }
  return rgba;
}

const out = path.resolve(__dirname, '..', 'assets');
fs.mkdirSync(out, { recursive: true });
[[192, 1], [512, 1], [512, 0.78]].forEach(([size, scale], index) => {
  const name = size === 192 ? 'icon-192.png' : scale === 1 ? 'icon-512.png' : 'icon-maskable-512.png';
  const file = path.join(out, name);
  const bytes = writePNG(file, size, size, render(size, scale));
  console.log(name, size, bytes);
});
