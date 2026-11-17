/* PolyHex — the 3D hologram (Three.js). A smooth, solid-looking body on a
   platform. The only place in the app where a glow is allowed. */
(function () {
  'use strict';
  const PH = (window.PH = window.PH || {});
  const U = PH.util;

  const SCRIPT_URL = document.currentScript ? document.currentScript.src : window.location.href;
  const APP_URL = new URL('../../', SCRIPT_URL);
  const THREE_URL = new URL('vendor/three.module.js', APP_URL).href;
  const FBX_LOADER_URL = new URL('vendor/three/examples/jsm/loaders/FBXLoader.js', APP_URL).href;
  const GEOMETRY_UTILS_URL = new URL('vendor/three/examples/jsm/utils/BufferGeometryUtils.js', APP_URL).href;
  /* The female figure ships as assets/models/Female_Base.fbx. The other names
     are kept so a renamed copy still resolves; without any of them the female
     form is generated procedurally, so the choice never shows the male mesh. */
  const BODY_MODEL_PATHS = {
    male: ['assets/models/male body.fbx'],
    female: ['assets/models/Female_Base.fbx', 'assets/models/female base.fbx', 'assets/models/female body.fbx', 'assets/models/female.fbx'],
  };
  const MISSING_MODEL = 'polyhex-missing-body-model';
  const PIXEL_RATIO_CAPS = { performance: 0.8, balanced: 1.25, high: 1.5 };
  let threePromise = null;
  const bodyGeometryPromises = {};
  function loadThree() {
    if (!threePromise) threePromise = import(THREE_URL);
    return threePromise;
  }

  function loadBodyGeometry(gender, three) {
    const key = gender === 'female' ? 'female' : 'male';
    if (!bodyGeometryPromises[key]) {
      bodyGeometryPromises[key] = loadFbxGeometry(key).catch(function (error) {
        if (key === 'female') {
          const geometry = proceduralBodyGeometry('female', three);
          if (geometry) return geometry;
        }
        delete bodyGeometryPromises[key];
        throw error;
      });
    }
    return bodyGeometryPromises[key];
  }

  /* No female FBX on disk: build the same surface-nets mesh from the female
     field. `three` comes from the viewer, since the module is only imported
     once the scene is being built. */
  function proceduralBodyGeometry(gender, three) {
    if (!three) return null;
    const built = bodyGeometry(gender === 'female' ? 0.017 : 0.019, gender === 'female' ? femaleField : bodyField);
    if (!built || !built.positions.length || !built.indices.length) return null;
    const geometry = new three.BufferGeometry();
    geometry.setAttribute('position', new three.BufferAttribute(built.positions, 3));
    geometry.setIndex(built.indices);
    geometry.computeVertexNormals();
    geometry.computeBoundingBox();
    geometry.computeBoundingSphere();
    return geometry;
  }

  async function loadFbxGeometry(gender) {
    const urls = (BODY_MODEL_PATHS[gender] || BODY_MODEL_PATHS.male).map(function (path) {
      return new URL(path, APP_URL).href;
    });
    const results = await Promise.all([
      import(FBX_LOADER_URL),
      import(GEOMETRY_UTILS_URL),
      (async function () {
        for (let index = 0; index < urls.length; index++) {
          const response = await fetch(urls[index]);
          if (response.ok) return { response: response, url: urls[index] };
        }
        return null;
      })(),
    ]).catch(function (error) {
      throw error;
    });
    const loaderModule = results[0];
    const geometryUtils = results[1];
    const found = results[2];
    if (!found) throw new Error(MISSING_MODEL);
    const BODY_MODEL_URL = found.url;
    const response = found.response;
    {
        const root = new loaderModule.FBXLoader().parse(await response.arrayBuffer(), new URL('.', BODY_MODEL_URL).href);
        root.updateMatrixWorld(true);
        const meshes = [];
        root.traverse(function (object) {
          if (object.isMesh && object.geometry && object.visible !== false) meshes.push(object);
        });
        if (!meshes.length) throw new Error('The FBX does not contain a mesh.');

        /* A character FBX often ships as many separate meshes — body, hair,
           boots, eyes. Merge every one so the hologram shows the whole figure
           rather than whichever mesh happened to come first. Positions are
           baked into world space and everything except position is dropped,
           which is exactly what mergeGeometries needs. */
        const parts = meshes.map(function (mesh) {
          let part = mesh.geometry.clone();
          ['normal', 'uv', 'uv1', 'uv2', 'uv3', 'color', 'skinIndex', 'skinWeight', 'tangent'].forEach(function (name) {
            if (part.getAttribute(name)) part.deleteAttribute(name);
          });
          if (part.index) part = part.toNonIndexed();
          part.applyMatrix4(mesh.matrixWorld);
          return part;
        }).filter(function (part) { return part.attributes.position.count > 0; });
        /* A character FBX is often exported as many separate meshes: the body,
           the head, hands, feet, hair. Keeping only the densest one left the
           female figure headless and without feet, because her body mesh is
           93% of the total height and every other piece reached past it. Keep
           every piece that is not a duplicate shell instead. A piece whose box
           sits inside a larger piece's box is the same surface drawn twice, and
           drawing those together is what made the skin look speckled. */
        parts.forEach(function (part) { part.computeBoundingBox(); });
        parts.sort(function (a, b) { return b.attributes.position.count - a.attributes.position.count; });
        const kept = [];
        parts.forEach(function (part) {
          const box = part.boundingBox;
          const span = Math.max(box.max.x - box.min.x, box.max.y - box.min.y, box.max.z - box.min.z);
          const tol = Math.max(0.0001, span * 0.01);
          const nested = kept.some(function (other) {
            const outer = other.boundingBox;
            return box.min.x >= outer.min.x - tol && box.max.x <= outer.max.x + tol &&
              box.min.y >= outer.min.y - tol && box.max.y <= outer.max.y + tol &&
              box.min.z >= outer.min.z - tol && box.max.z <= outer.max.z + tol;
          });
          if (nested) { part.dispose(); return; }
          kept.push(part);
        });
        if (!kept.length) throw new Error('The FBX does not contain a mesh.');
        const merged = kept.length > 1 ? geometryUtils.mergeGeometries(kept, false) : kept[0];
        const source = merged || kept[0];

        const geometry = geometryUtils.mergeVertices(source, 0.00001);
        geometry.deleteAttribute('normal');
        geometry.computeVertexNormals();
        geometry.computeBoundingBox();
        const bounds = geometry.boundingBox;
        const height = bounds.max.y - bounds.min.y;
        if (!height) throw new Error('The FBX model has no measurable height.');
        const scale = 1.72 / height;
        geometry.translate(
          -(bounds.min.x + bounds.max.x) / 2,
          -bounds.min.y,
          -(bounds.min.z + bounds.max.z) / 2
        );
        geometry.scale(scale, scale, scale);
        geometry.computeBoundingBox();
        geometry.computeBoundingSphere();

        kept.forEach(function (part) { if (part !== source) part.dispose(); });
        root.traverse(function (object) {
          if (object.geometry) object.geometry.dispose();
          const materials = Array.isArray(object.material) ? object.material : [object.material];
          materials.forEach(function (item) {
            if (!item) return;
            if (item.map) item.map.dispose();
            item.dispose();
          });
        });
        return geometry;
    }
  }

  function accentCss() {
    const styles = getComputedStyle(document.documentElement);
    const value = styles.getPropertyValue('--accent').trim();
    const source = value || styles.getPropertyValue('--accent-2').trim() || '#f4f2f8';
    const hex = /^#?([0-9a-f]{6})$/i.exec(source);
    if (!hex) return source;
    const n = parseInt(hex[1], 16);
    let r = (n >> 16) & 255, g = (n >> 8) & 255, b = n & 255;
    /* The stage is near-black, so a very dark accent would be invisible. Lift
       it toward white instead of replacing it: the body keeps the theme's hue
       rather than turning white in every theme. */
    const lum = (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
    if (lum < 0.45) {
      const mix = 0.45 + (0.45 - lum) * 0.9;
      const lift = function (channel) { return Math.round(channel + (255 - channel) * mix); };
      r = lift(r); g = lift(g); b = lift(b);
    }
    return '#' + [r, g, b].map(function (c) { return c.toString(16).padStart(2, '0'); }).join('');
  }

  /* ============================== body field ============================== */
  /* A signed distance field for a standing figure: one smooth union of soft
     volumes. Surface nets turns it into a single watertight mesh, so there is
     no skeleton, no rig and no seams. */

  function smin(a, b, k) {
    const h = Math.max(k - Math.abs(a - b), 0) / k;
    return Math.min(a, b) - h * h * k * 0.25;
  }

  function capsule(x, y, z, ax, ay, az, bx, by, bz, r) {
    const pax = x - ax, pay = y - ay, paz = z - az;
    const bax = bx - ax, bay = by - ay, baz = bz - az;
    const dot = pax * bax + pay * bay + paz * baz;
    const len2 = bax * bax + bay * bay + baz * baz || 1e-6;
    const t = Math.max(0, Math.min(1, dot / len2));
    const dx = pax - bax * t, dy = pay - bay * t, dz = paz - baz * t;
    return Math.sqrt(dx * dx + dy * dy + dz * dz) - r;
  }

  function ellipsoid(x, y, z, cx, cy, cz, rx, ry, rz) {
    // Cheap, monotone bound: exact enough for a smooth union and much faster.
    const px = (x - cx) / rx, py = (y - cy) / ry, pz = (z - cz) / rz;
    return (Math.sqrt(px * px + py * py + pz * pz) - 1) * (rx < ry ? (rx < rz ? rx : rz) : (ry < rz ? ry : rz));
  }

  function bodyField(x, y, z) {
    let d = 1e9;
    const k = 0.04;

    // head, jaw, neck and trapezius
    d = smin(d, ellipsoid(x, y, z, 0, 1.598, 0.004, 0.091, 0.119, 0.1), k * 1.4);
    d = smin(d, ellipsoid(x, y, z, 0, 1.538, 0.026, 0.07, 0.056, 0.08), k * 1.3);
    d = smin(d, capsule(x, y, z, 0, 1.452, 0.002, 0, 1.505, 0.006, 0.042), k);
    d = smin(d, capsule(x, y, z, 0, 1.432, -0.008, 0.132, 1.352, -0.006, 0.037), k * 1.2);
    d = smin(d, capsule(x, y, z, 0, 1.432, -0.008, -0.132, 1.352, -0.006, 0.037), k * 1.2);

    // ribcage, waist and hips
    d = smin(d, ellipsoid(x, y, z, 0, 1.235, 0, 0.166, 0.142, 0.098), k * 1.7);
    d = smin(d, ellipsoid(x, y, z, 0, 1.055, 0.004, 0.108, 0.09, 0.075), k * 1.6);
    d = smin(d, ellipsoid(x, y, z, 0, 0.905, 0, 0.129, 0.095, 0.083), k * 1.7);

    // chest, core and back muscles
    d = smin(d, ellipsoid(x, y, z, 0.071, 1.267, 0.078, 0.08, 0.06, 0.054), k * 0.45);
    d = smin(d, ellipsoid(x, y, z, -0.071, 1.267, 0.078, 0.08, 0.06, 0.054), k * 0.45);
    d = smin(d, ellipsoid(x, y, z, 0.098, 1.075, 0.032, 0.042, 0.068, 0.044), k);
    d = smin(d, ellipsoid(x, y, z, -0.098, 1.075, 0.032, 0.042, 0.068, 0.044), k);
    d = smin(d, ellipsoid(x, y, z, 0.126, 1.155, -0.042, 0.058, 0.098, 0.05), k);
    d = smin(d, ellipsoid(x, y, z, -0.126, 1.155, -0.042, 0.058, 0.098, 0.05), k);
    for (let row = 0; row < 3; row++) {
      const ay = 1.148 - row * 0.055;
      d = smin(d, ellipsoid(x, y, z, 0.032, ay, 0.086, 0.03, 0.025, 0.038), k * 0.28);
      d = smin(d, ellipsoid(x, y, z, -0.032, ay, 0.086, 0.03, 0.025, 0.038), k * 0.28);
    }
    d = smin(d, ellipsoid(x, y, z, 0.068, 0.858, -0.062, 0.074, 0.072, 0.058), k * 1.2);
    d = smin(d, ellipsoid(x, y, z, -0.068, 0.858, -0.062, 0.074, 0.072, 0.058), k * 1.2);

    for (let side = -1; side <= 1; side += 2) {
      // deltoid, upper arm, forearm, hand
      d = smin(d, ellipsoid(x, y, z, side * 0.185, 1.302, 0.004, 0.078, 0.074, 0.076), k);
      d = smin(d, capsule(x, y, z, side * 0.194, 1.286, 0, side * 0.248, 1.085, 0.008, 0.05), k);
      d = smin(d, ellipsoid(x, y, z, side * 0.22, 1.152, 0.031, 0.047, 0.064, 0.043), k * 0.8);
      d = smin(d, ellipsoid(x, y, z, side * 0.226, 1.145, -0.032, 0.04, 0.06, 0.038), k * 0.8);
      d = smin(d, capsule(x, y, z, side * 0.248, 1.085, 0.008, side * 0.258, 0.872, 0.018, 0.044), k);
      d = smin(d, ellipsoid(x, y, z, side * 0.248, 1.02, 0.03, 0.036, 0.06, 0.034), k * 0.8);
      d = smin(d, ellipsoid(x, y, z, side * 0.264, 0.815, 0.02, 0.034, 0.056, 0.026), k * 0.8);
      d = smin(d, ellipsoid(x, y, z, side * 0.245, 0.835, 0.04, 0.02, 0.034, 0.018), k * 0.7);

      // thigh, knee, calf and foot
      const hx = side * 0.082, hy = 0.886;
      const kx = side * 0.098, ky = 0.47;
      const ax = side * 0.104, ay = 0.078;
      d = smin(d, capsule(x, y, z, hx, hy, 0, kx, ky, 0.004, 0.076), k * 1.1);
      d = smin(d, ellipsoid(x, y, z, side * 0.092, 0.63, 0.038, 0.074, 0.142, 0.056), k * 0.9);
      d = smin(d, ellipsoid(x, y, z, side * 0.094, 0.62, -0.048, 0.064, 0.122, 0.046), k * 0.9);
      d = smin(d, ellipsoid(x, y, z, side * 0.10, 0.468, 0.022, 0.05, 0.045, 0.046), k * 0.8);
      d = smin(d, capsule(x, y, z, kx, ky, 0.004, ax, ay, 0.004, 0.053), k * 1.1);
      d = smin(d, ellipsoid(x, y, z, side * 0.106, 0.29, -0.038, 0.054, 0.086, 0.047), k * 0.9);
      d = smin(d, capsule(x, y, z, ax, 0.05, -0.022, ax, 0.05, 0.088, 0.042), k);
      d = smin(d, ellipsoid(x, y, z, ax, 0.05, 0.108, 0.036, 0.028, 0.03), k * 0.8);
    }

    // grooves: sternum, linea alba, abdominals, spine (kept wider than one cell so
    // they survive the polygon pass as dents instead of tearing the surface)
    d = Math.max(d, -ellipsoid(x, y, z, 0, 1.258, 0.116, 0.016, 0.086, 0.03));
    d = Math.max(d, -capsule(x, y, z, 0, 1.16, 0.116, 0, 1.0, 0.108, 0.015));
    d = Math.max(d, -capsule(x, y, z, -0.058, 1.12, 0.12, 0.058, 1.12, 0.12, 0.016));
    d = Math.max(d, -capsule(x, y, z, -0.058, 1.064, 0.12, 0.058, 1.064, 0.12, 0.016));
    d = Math.max(d, -capsule(x, y, z, 0, 1.03, -0.09, 0, 1.33, -0.078, 0.016));
    return d;
  }

  /* The female form: narrower shoulders, a defined waist, wider hips and a
     softer chest. Same height envelope as the male figure so the camera, the
     platform and the Mind/Body/Soul anchors line up exactly. */
  function femaleField(x, y, z) {
    let d = 1e9;
    const k = 0.038;

    // head, jaw and neck
    d = smin(d, ellipsoid(x, y, z, 0, 1.572, 0.004, 0.085, 0.112, 0.096), k * 1.4);
    d = smin(d, ellipsoid(x, y, z, 0, 1.514, 0.024, 0.062, 0.05, 0.073), k * 1.3);
    d = smin(d, capsule(x, y, z, 0, 1.432, 0.002, 0, 1.486, 0.006, 0.034), k);
    d = smin(d, capsule(x, y, z, 0, 1.424, -0.006, 0.106, 1.35, -0.006, 0.029), k * 1.2);
    d = smin(d, capsule(x, y, z, 0, 1.424, -0.006, -0.106, 1.35, -0.006, 0.029), k * 1.2);

    // ribcage, bust, waist and hips
    d = smin(d, ellipsoid(x, y, z, 0, 1.238, 0, 0.132, 0.134, 0.089), k * 1.7);
    d = smin(d, ellipsoid(x, y, z, 0.052, 1.252, 0.072, 0.07, 0.058, 0.05), k * 0.5);
    d = smin(d, ellipsoid(x, y, z, -0.052, 1.252, 0.072, 0.07, 0.058, 0.05), k * 0.5);
    d = smin(d, ellipsoid(x, y, z, 0, 1.066, 0.004, 0.093, 0.086, 0.069), k * 1.6);
    d = smin(d, ellipsoid(x, y, z, 0, 0.906, 0, 0.151, 0.096, 0.091), k * 1.7);
    d = smin(d, ellipsoid(x, y, z, 0.066, 0.862, -0.068, 0.078, 0.074, 0.062), k * 1.2);
    d = smin(d, ellipsoid(x, y, z, -0.066, 0.862, -0.068, 0.078, 0.074, 0.062), k * 1.2);

    for (let side = -1; side <= 1; side += 2) {
      // shoulder, upper arm, forearm, hand
      d = smin(d, ellipsoid(x, y, z, side * 0.152, 1.3, 0.004, 0.064, 0.064, 0.063), k);
      d = smin(d, capsule(x, y, z, side * 0.162, 1.286, 0, side * 0.2, 1.09, 0.008, 0.04), k);
      d = smin(d, ellipsoid(x, y, z, side * 0.194, 1.15, 0.028, 0.037, 0.06, 0.036), k * 0.8);
      d = smin(d, capsule(x, y, z, side * 0.2, 1.09, 0.008, side * 0.212, 0.878, 0.016, 0.034), k);
      d = smin(d, ellipsoid(x, y, z, side * 0.21, 1.02, 0.026, 0.027, 0.05, 0.028), k * 0.8);
      d = smin(d, ellipsoid(x, y, z, side * 0.216, 0.826, 0.02, 0.028, 0.046, 0.022), k * 0.8);

      // thigh, knee, calf and foot
      const hx = side * 0.076, hy = 0.882;
      const kx = side * 0.09, ky = 0.468;
      const ax = side * 0.094, ay = 0.072;
      d = smin(d, capsule(x, y, z, hx, hy, 0, kx, ky, 0.004, 0.079), k * 1.1);
      d = smin(d, ellipsoid(x, y, z, side * 0.08, 0.632, 0.034, 0.077, 0.14, 0.058), k * 0.9);
      d = smin(d, ellipsoid(x, y, z, side * 0.082, 0.622, -0.046, 0.063, 0.121, 0.047), k * 0.9);
      d = smin(d, ellipsoid(x, y, z, side * 0.091, 0.466, 0.02, 0.048, 0.043, 0.044), k * 0.8);
      d = smin(d, capsule(x, y, z, kx, ky, 0.004, ax, ay, 0.004, 0.05), k * 1.1);
      d = smin(d, ellipsoid(x, y, z, side * 0.096, 0.29, -0.036, 0.05, 0.084, 0.046), k * 0.9);
      d = smin(d, capsule(x, y, z, ax, 0.048, -0.02, ax, 0.048, 0.082, 0.039), k);
      d = smin(d, ellipsoid(x, y, z, ax, 0.048, 0.1, 0.033, 0.026, 0.029), k * 0.8);
    }

    // softer grooves: sternum and waist
    d = Math.max(d, -ellipsoid(x, y, z, 0, 1.255, 0.108, 0.012, 0.072, 0.028));
    d = Math.max(d, -capsule(x, y, z, -0.05, 1.075, 0.104, 0.05, 1.075, 0.104, 0.012));
    return d;
  }

  const geometryCache = {};
  function bodyGeometry(step, field) {
    const key = String(step) + ':' + (field === femaleField ? 'female' : 'male');
    if (!geometryCache[key]) geometryCache[key] = buildBodyGeometry(step, field || bodyField);
    return geometryCache[key];
  }

  /* Surface nets: one vertex per crossed voxel cell, quads across grid edges.
     Sampling happens in two passes: a coarse one finds the blocks the body can
     touch, then only those blocks are sampled finely. */
  function buildBodyGeometry(step, fieldFn) {
    const sampleField = typeof fieldFn === 'function' ? fieldFn : bodyField;
    const minX = -0.43, maxX = 0.43;
    const minY = -0.04, maxY = 1.75;
    const minZ = -0.24, maxZ = 0.24;
    const nx = Math.ceil((maxX - minX) / step) + 1;
    const ny = Math.ceil((maxY - minY) / step) + 1;
    const nz = Math.ceil((maxZ - minZ) / step) + 1;
    const field = new Float32Array(nx * ny * nz).fill(1e9);

    // coarse pass: 2x2x2 cells per block. A block whose sampled corners are all
    // farther than three cells cannot contain the surface.
    const bx = Math.ceil((nx - 1) / 2), by = Math.ceil((ny - 1) / 2), bz = Math.ceil((nz - 1) / 2);
    const coarse = new Float32Array((bx + 1) * (by + 1) * (bz + 1));
    for (let k = 0; k <= bz; k++) {
      const z = minZ + Math.min(nz - 1, k * 2) * step;
      for (let j = 0; j <= by; j++) {
        const y = minY + Math.min(ny - 1, j * 2) * step;
        const row = (k * (by + 1) + j) * (bx + 1);
        for (let i = 0; i <= bx; i++) {
          coarse[row + i] = sampleField(minX + Math.min(nx - 1, i * 2) * step, y, z);
        }
      }
    }

    const margin = step * 3;
    for (let bk = 0; bk < bz; bk++) {
      for (let bj = 0; bj < by; bj++) {
        for (let bi = 0; bi < bx; bi++) {
          let near = false;
          for (let c = 0; c < 8 && !near; c++) {
            const di = bi + (c & 1), dj = bj + ((c >> 1) & 1), dk = bk + ((c >> 2) & 1);
            if (Math.abs(coarse[(dk * (by + 1) + dj) * (bx + 1) + di]) < margin) near = true;
          }
          if (!near) continue;
          const i0 = bi * 2, j0 = bj * 2, k0 = bk * 2;
          const i1 = Math.min(nx - 1, i0 + 2), j1 = Math.min(ny - 1, j0 + 2), k1 = Math.min(nz - 1, k0 + 2);
          for (let k = k0; k <= k1; k++) {
            const z = minZ + k * step;
            for (let j = j0; j <= j1; j++) {
              const y = minY + j * step;
              const row = (k * ny + j) * nx;
              for (let i = i0; i <= i1; i++) {
                if (field[row + i] === 1e9) field[row + i] = sampleField(minX + i * step, y, z);
              }
            }
          }
        }
      }
    }

    const cellX = nx - 1, cellY = ny - 1, cellZ = nz - 1;
    const cellVerts = new Int32Array(cellX * cellY * cellZ).fill(-1);
    const positions = [];
    const cellIndex = function (i, j, k) { return (k * cellY + j) * cellX + i; };
    const sample = function (i, j, k) { return field[(k * ny + j) * nx + i]; };

    const cornerX = [0, 1, 1, 0, 0, 1, 1, 0];
    const cornerY = [0, 0, 1, 1, 0, 0, 1, 1];
    const cornerZ = [0, 0, 0, 0, 1, 1, 1, 1];
    const edgeA = [0, 1, 2, 3, 4, 5, 6, 7, 0, 1, 2, 3];
    const edgeB = [1, 2, 3, 0, 5, 6, 7, 4, 4, 5, 6, 7];
    const v = new Float64Array(8);

    for (let k = 0; k < cellZ; k++) {
      for (let j = 0; j < cellY; j++) {
        for (let i = 0; i < cellX; i++) {
          let inside = false, outside = false;
          for (let c = 0; c < 8; c++) {
            const value = sample(i + cornerX[c], j + cornerY[c], k + cornerZ[c]);
            v[c] = value;
            if (value < 0) inside = true; else outside = true;
          }
          if (!inside || !outside) continue;

          let sx = 0, sy = 0, sz = 0, count = 0;
          for (let e = 0; e < 12; e++) {
            const a = edgeA[e], b = edgeB[e];
            const va = v[a], vb = v[b];
            if ((va < 0) === (vb < 0)) continue;
            const t = va / (va - vb);
            sx += cornerX[a] + (cornerX[b] - cornerX[a]) * t;
            sy += cornerY[a] + (cornerY[b] - cornerY[a]) * t;
            sz += cornerZ[a] + (cornerZ[b] - cornerZ[a]) * t;
            count++;
          }
          if (!count) continue;

          cellVerts[cellIndex(i, j, k)] = positions.length / 3;
          positions.push(
            minX + (i + sx / count) * step,
            minY + (j + sy / count) * step,
            minZ + (k + sz / count) * step
          );
        }
      }
    }

    const indices = [];
    const vert = function (i, j, k) { return cellVerts[cellIndex(i, j, k)]; };
    const quad = function (a, b, c, d) {
      if (a < 0 || b < 0 || c < 0 || d < 0) return;
      indices.push(a, b, c, a, c, d);
    };

    for (let k = 1; k < nz - 1; k++) {
      for (let j = 1; j < ny - 1; j++) {
        for (let i = 0; i < nx - 1; i++) {
          const a = sample(i, j, k), b = sample(i + 1, j, k);
          if ((a < 0) === (b < 0)) continue;
          quad(
            vert(i, j - 1, k - 1), vert(i, j, k - 1),
            vert(i, j, k), vert(i, j - 1, k)
          );
        }
      }
    }
    for (let k = 1; k < nz - 1; k++) {
      for (let j = 0; j < ny - 1; j++) {
        for (let i = 1; i < nx - 1; i++) {
          const a = sample(i, j, k), b = sample(i, j + 1, k);
          if ((a < 0) === (b < 0)) continue;
          quad(
            vert(i - 1, j, k - 1), vert(i - 1, j, k),
            vert(i, j, k), vert(i, j, k - 1)
          );
        }
      }
    }
    for (let k = 0; k < nz - 1; k++) {
      for (let j = 1; j < ny - 1; j++) {
        for (let i = 1; i < nx - 1; i++) {
          const a = sample(i, j, k), b = sample(i, j, k + 1);
          if ((a < 0) === (b < 0)) continue;
          quad(
            vert(i - 1, j - 1, k), vert(i, j - 1, k),
            vert(i, j, k), vert(i - 1, j, k)
          );
        }
      }
    }

    return { positions: new Float32Array(positions), indices: indices };
  }

  const VERTEX_SHADER = [
    'varying vec3 vNormalView;',
    'varying vec3 vViewPos;',
    'varying float vLocalY;',
    'void main() {',
    '  vec4 mv = modelViewMatrix * vec4(position, 1.0);',
    '  vViewPos = mv.xyz;',
    '  vNormalView = normalize(normalMatrix * normal);',
    '  vLocalY = position.y;',
    '  gl_Position = projectionMatrix * mv;',
    '}',
  ].join('\n');

  const FRAGMENT_SHADER = [
    'uniform vec3 uColor;',
    'uniform float uTime;',
    'uniform float uOpacity;',
    'varying vec3 vNormalView;',
    'varying vec3 vViewPos;',
    'varying float vLocalY;',
    'void main() {',
    '  vec3 normal = normalize(vNormalView);',
    '  vec3 viewDir = normalize(-vViewPos);',
    '  float facing = clamp(dot(normal, viewDir), 0.0, 1.0);',
    '  float rim = pow(1.0 - facing, 2.4);',
    '  float core = pow(facing, 1.6);',
    // fine scanlines drifting upward through object space
    '  float scan = sin(vLocalY * 108.0 - uTime * 1.25) * 0.5 + 0.5;',
    '  float scanBand = smoothstep(0.62, 1.0, scan) * 0.05;',
    '  float feet = smoothstep(0.02, 0.5, vLocalY);',
    '  float head = smoothstep(1.9, 1.2, vLocalY);',
    '  float pulse = 0.94 + 0.06 * sin(uTime * 0.9);',
    '  vec3 color = uColor * (0.9 + rim * 0.25);',
    '  color += vec3(scanBand) * 0.35;',
    '  float alpha = (0.34 + core * 0.12 + rim * 0.14 + scanBand * 0.03) * feet * pulse;',
    '  alpha *= mix(0.6, 1.0, head);',
    '  gl_FragColor = vec4(color, alpha * uOpacity);',
    '}',
  ].join('\n');

  function glowTexture() {
    const size = 256;
    const canvas = document.createElement('canvas');
    canvas.width = size; canvas.height = size;
    const ctx = canvas.getContext('2d');
    const g = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
    g.addColorStop(0, 'rgba(255,255,255,.55)');
    g.addColorStop(0.35, 'rgba(255,255,255,.20)');
    g.addColorStop(0.7, 'rgba(255,255,255,.05)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, size, size);
    return canvas;
  }

  /* ================================ viewer ================================ */
  function create(container, options) {
    const opts = options || {};
    const bodyGender = opts.body === 'female' ? 'female' : 'male';
    const reducedMotion = !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);

    const canvas = document.createElement('canvas');
    canvas.className = 'scene-canvas';
    canvas.setAttribute('aria-label', 'Hologram of the body with Mind, Body and Soul hotspots');
    container.appendChild(canvas);

    const overlay = document.createElement('div');
    overlay.className = 'scene-overlay';
    container.appendChild(overlay);

    const loading = document.createElement('div');
    loading.className = 'scene-loading';
    loading.innerHTML = '<span class="hex-spin"></span><em>Rendering hologram…</em>';
    container.appendChild(loading);

    const cards = {};
    const labels = {};
    const dots = {};
    const anchors = { mind: { x: 0, y: 1.6, z: 0.14 }, body: { x: 0, y: 1.19, z: 0.16 }, soul: { x: 0, y: 0.47, z: 0.12 } };

    ['mind', 'body', 'soul'].forEach(function (section) {
      const color = (PH.store.SECTION_HEX && PH.store.SECTION_HEX[section]) || '#9aa0b5';

      const label = document.createElement('button');
      label.className = 'hotspot-label';
      label.dataset.zone = section;
      label.dataset.name = PH.store.SECTION_LABELS[section];
      label.title = PH.store.SECTION_LABELS[section];
      label.style.pointerEvents = 'auto';
      label.innerHTML = '<i style="border-color:' + color + '"><b style="background:' + color + '"></b></i>';
      label.setAttribute('aria-label', 'Show the ' + section + ' chart');
      overlay.appendChild(label);
      labels[section] = label;

      const card = document.createElement('button');
      card.className = 'hotspot-card';
      card.dataset.zone = section;
      card.id = 'zone-card-' + section;
      card.hidden = true;
      card.setAttribute('aria-hidden', 'true');
      label.setAttribute('aria-controls', card.id);
      label.setAttribute('aria-expanded', 'false');
      card.style.pointerEvents = 'auto';
      card.innerHTML = '<h4><span class="dot" style="background:' + color + '"></span>' +
        PH.store.SECTION_LABELS[section] + ' at a glance</h4><div data-card-chart></div>';
      overlay.appendChild(card);
      cards[section] = card;
      dots[section] = label.querySelector('i');

      const activate = function () { zoomTo(section); if (opts.onZone) opts.onZone(section); };
      label.addEventListener('click', function () {
        const opening = card.hidden;
        card.hidden = !opening;
        card.setAttribute('aria-hidden', String(!opening));
        label.setAttribute('aria-expanded', String(opening));
        label.setAttribute('aria-label', (opening ? 'Hide the ' : 'Show the ') + section + ' chart');
      });
      card.addEventListener('click', activate);
    });

    const cam = {
      yaw: -0.36, pitch: 0.09,
      targetYaw: -0.36, targetPitch: 0.09,
      radius: 3.0, targetRadius: 3.0,
      centerY: 0.88, targetCenterY: 0.88,
      pointers: new Map(), pinch: 0, dragging: false,
      lastX: 0, lastY: 0,
    };

    let width = 0, height = 0;
    let disposed = false;
    let raf = null;
    let T = null;
    let renderer = null;
    let camera = null;
    let scene = null;
    let bodyMesh = null;
    let bodyGroup = null;
    let platformGroup = null;
    let platformRings = [];
    let material = null;
    let glowMat = null;
    let clock = null;
    let accent = accentCss();
    let frames = 0, fpsMark = 0, quality = 1, accentMark = -1;
    let qualityMode = (PH.state.settings || {}).hologramQuality || 'balanced';
    let resizeObserver = null;

    function pixelRatio() {
      const cap = PIXEL_RATIO_CAPS[qualityMode] || PIXEL_RATIO_CAPS.balanced;
      return Math.min(window.devicePixelRatio || 1, cap) * quality;
    }

    function accentChanged() {
      if (!T) return;
      const next = accentCss();
      if (next === accent) return;
      accent = next;
      const color = new T.Color();
      try { color.setStyle(next); } catch (e) { color.setHex(0xffffff); }
      if (material) material.uniforms.uColor.value.copy(color);
      if (glowMat) glowMat.color.copy(color);
      platformRings.forEach(function (ring) {
        if (ring.material && ring.material.color) ring.material.color.copy(color);
      });
    }

    function onContextLost(event) {
      event.preventDefault();
      if (raf) { cancelAnimationFrame(raf); raf = null; }
      loading.style.display = 'flex';
      loading.querySelector('em').textContent = '3D paused. Reconnecting…';
    }

    function buildScene() {
      if (disposed) return;
      width = container.clientWidth || 800;
      height = container.clientHeight || 560;

      renderer = new T.WebGLRenderer({ canvas: canvas, alpha: false, antialias: true, powerPreference: 'high-performance' });
      renderer.setPixelRatio(pixelRatio());
      renderer.setSize(width, height, false);
      renderer.setClearColor(0x07060b, 1);
      canvas.addEventListener('webglcontextlost', onContextLost, false);
      canvas.addEventListener('webglcontextrestored', function () {
        if (!disposed) { loading.style.display = 'none'; tick(); }
      }, false);

      scene = new T.Scene();
      camera = new T.PerspectiveCamera(38, width / Math.max(1, height), 0.05, 30);
      clock = new T.Clock();

      const color = new T.Color();
      try { color.setStyle(accent); } catch (e) { color.setHex(0xffffff); }

      material = new T.ShaderMaterial({
        vertexShader: VERTEX_SHADER,
        fragmentShader: FRAGMENT_SHADER,
        uniforms: { uColor: { value: color.clone() }, uTime: { value: 0 }, uOpacity: { value: 1 } },
        transparent: true,
        depthWrite: false,
        depthTest: true,
        side: T.DoubleSide,
        blending: T.AdditiveBlending,
      });

      bodyGroup = new T.Group();
      scene.add(bodyGroup);

      // platform: a soft pool of light and three pulsing rings
      platformGroup = new T.Group();
      const glow = new T.Mesh(
        new T.PlaneGeometry(2.1, 2.1),
        new T.MeshBasicMaterial({
          map: new T.CanvasTexture(glowTexture()),
          transparent: true,
          depthWrite: false,
          blending: T.AdditiveBlending,
          opacity: 0.16,
        })
      );
      glow.rotation.x = -Math.PI / 2;
      glow.position.y = 0.002;
      glowMat = glow.material;
      glowMat.color.copy(color);
      platformGroup.add(glow);

      [0.44, 0.34, 0.2].forEach(function (radius, index) {
        const ring = new T.Mesh(
          new T.RingGeometry(radius, radius + 0.004, 128),
          new T.MeshBasicMaterial({ transparent: true, opacity: 0.24 - index * 0.07, depthWrite: false, blending: T.AdditiveBlending })
        );
        ring.material.color.copy(color);
        ring.rotation.x = -Math.PI / 2;
        ring.position.y = 0.003 + index * 0.0004;
        platformGroup.add(ring);
        platformRings.push(ring);
      });
      scene.add(platformGroup);

      // Keep the platform responsive while the source FBX is parsed.
      loading.style.display = 'flex';
      loadBodyGeometry(bodyGender, T).then(function (geometry) {
        if (disposed) return;
        bodyMesh = new T.Mesh(geometry.clone(), material);
        bodyGroup.add(bodyMesh);
        loading.style.display = 'none';
        resize();
        tick();
      }).catch(function (error) {
          console.error('[hologram]', error);
          loading.querySelector('em').textContent = 'The hologram could not be drawn.';
      });
    }

    function resize() {
      if (!renderer || !camera) return;
      width = container.clientWidth || width;
      height = container.clientHeight || height;
      if (!width || !height) return;
      renderer.setSize(width, height, false);
      renderer.setPixelRatio(pixelRatio());
      camera.aspect = width / height;
      camera.updateProjectionMatrix();
    }

    const tmpVec = { value: null };

    function tick() {
      if (disposed || raf) return;
      const render = function () {
        raf = null;
        if (disposed || !renderer) return;
        raf = requestAnimationFrame(render);
        if (document.hidden) return;

        const dt = Math.min(0.05, clock.getDelta());
        const time = clock.elapsedTime;
        const ease = 1 - Math.exp(-dt * 7);

        cam.yaw += (cam.targetYaw - cam.yaw) * ease;
        cam.pitch += (cam.targetPitch - cam.pitch) * ease;
        cam.radius += (cam.targetRadius - cam.radius) * ease;
        cam.centerY += (cam.targetCenterY - cam.centerY) * ease;

        const cosPitch = Math.cos(cam.pitch);
        camera.position.set(
          Math.sin(cam.yaw) * cosPitch * cam.radius,
          cam.centerY + Math.sin(cam.pitch) * cam.radius,
          Math.cos(cam.yaw) * cosPitch * cam.radius
        );
        camera.lookAt(0, cam.centerY, 0);

        if (!reducedMotion) {
          if (bodyGroup) bodyGroup.position.y = Math.sin(time * 0.55) * 0.007;
          platformRings.forEach(function (ring, index) {
            ring.material.opacity = 0.16 - index * 0.035 + Math.sin(time * 0.8 + index * 1.1) * 0.05;
            const scale = 1 + Math.sin(time * 0.55 + index * 0.7) * 0.012;
            ring.scale.set(scale, scale, 1);
          });
        }

        material.uniforms.uTime.value = reducedMotion ? 0 : time;
        if (time - accentMark > 0.5) { accentMark = time; accentChanged(); }
        if (frames === 0) fpsMark = performance.now();
        frames++;
        if (frames === 90) {
          const fps = 90000 / Math.max(1, performance.now() - fpsMark);
          frames = 0;
          if (fps < 38 && quality > 0.65) { quality = 0.65; resize(); }
        }

        renderer.render(scene, camera);
        placeHotspots();
      };
      raf = requestAnimationFrame(render);
    }

    function placeHotspots() {
      if (!camera) return;
      const projected = {};
      ['mind', 'body', 'soul'].forEach(function (section) {
        const anchor = anchors[section];
        if (!tmpVec.value) tmpVec.value = new T.Vector3();
        const vec = tmpVec.value.set(anchor.x, anchor.y + (bodyGroup ? bodyGroup.position.y : 0), anchor.z);
        vec.project(camera);
        const x = (vec.x * 0.5 + 0.5) * width;
        const y = (-vec.y * 0.5 + 0.5) * height;
        projected[section] = { x: x, y: y, visible: vec.z < 1 };
      });

      ['mind', 'body', 'soul'].forEach(function (section) {
        const p = projected[section];
        const label = labels[section];
        const card = cards[section];
        if (!p) return;
        const onRight = section !== 'body';
        const clampedX = Math.max(26, Math.min(width - 26, p.x));
        const clampedY = Math.max(26, Math.min(height - 26, p.y));
        label.style.left = (clampedX - 13) + 'px';
        label.style.top = (clampedY - 13) + 'px';
        card.style.left = onRight ? (clampedX + 26) + 'px' : (clampedX - 26) + 'px';
        card.style.top = (clampedY - 30) + 'px';
        card.style.transform = onRight ? 'none' : 'translateX(-100%)';
        label.style.opacity = p.visible ? '1' : '0';
        card.style.opacity = p.visible && !card.hidden ? '1' : '0';
      });
    }

    function zoomTo(section) {
      const anchor = anchors[section] || anchors.body;
      cam.targetCenterY = section === 'mind' ? anchor.y - 0.05 : section === 'soul' ? anchor.y + 0.06 : anchor.y + 0.02;
      cam.targetRadius = section === 'mind' ? 1.45 : section === 'soul' ? 1.65 : 1.6;
    }

    function reset() {
      cam.targetRadius = 3.0;
      cam.targetCenterY = 0.88;
    }

    function setQuality(mode) {
      if (!Object.prototype.hasOwnProperty.call(PIXEL_RATIO_CAPS, mode)) return;
      qualityMode = mode;
      quality = 1;
      resize();
    }

    /* control events are attached before Three.js loads, so input is never dead */
    canvas.addEventListener('pointerdown', function (event) {
      canvas.setPointerCapture(event.pointerId);
      cam.pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
      if (cam.pointers.size === 1) {
        cam.dragging = true;
        cam.lastX = event.clientX;
        cam.lastY = event.clientY;
        canvas.classList.add('dragging');
      } else if (cam.pointers.size === 2) {
        const points = Array.from(cam.pointers.values());
        cam.pinch = Math.hypot(points[0].x - points[1].x, points[0].y - points[1].y);
      }
    });

    canvas.addEventListener('pointermove', function (event) {
      if (!cam.pointers.has(event.pointerId)) return;
      cam.pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
      if (cam.pointers.size === 2) {
        const points = Array.from(cam.pointers.values());
        const distance = Math.hypot(points[0].x - points[1].x, points[0].y - points[1].y);
        if (cam.pinch) {
          cam.targetRadius = U.clamp(cam.targetRadius * (cam.pinch / distance), 0.95, 4.4);
          cam.radius = cam.targetRadius;
        }
        cam.pinch = distance;
        return;
      }
      if (!cam.dragging) return;
      const dx = event.clientX - cam.lastX;
      const dy = event.clientY - cam.lastY;
      cam.lastX = event.clientX;
      cam.lastY = event.clientY;
      cam.targetYaw -= dx * 0.0062;
      cam.targetPitch = U.clamp(cam.targetPitch + dy * 0.0038, -0.32, 0.55);
    });

    function endPointer(event) {
      cam.pointers.delete(event.pointerId);
      if (cam.pointers.size === 0) {
        cam.dragging = false;
        canvas.classList.remove('dragging');
        cam.pinch = 0;
      }
    }
    canvas.addEventListener('pointerup', endPointer);
    canvas.addEventListener('pointercancel', endPointer);
    canvas.addEventListener('pointerleave', function (event) { if (event.buttons === 0) endPointer(event); });

    canvas.addEventListener('wheel', function (event) {
      event.preventDefault();
      cam.targetRadius = U.clamp(cam.targetRadius * (event.deltaY > 0 ? 1.08 : 0.925), 0.95, 4.4);
    }, { passive: false });

    canvas.addEventListener('dblclick', reset);

    resizeObserver = new ResizeObserver(function () { resize(); });
    resizeObserver.observe(container);

    loadThree().then(function (mod) {
      if (disposed) return;
      T = mod;
      buildScene();
    }).catch(function (error) {
      console.error('[hologram] Three.js failed to load', error);
      loading.querySelector('em').textContent = '3D could not start on this device.';
    });

    function updateCards(htmlBySection) {
      Object.keys(htmlBySection || {}).forEach(function (section) {
        const card = cards[section];
        if (!card) return;
        const target = card.querySelector('[data-card-chart]');
        if (target) target.innerHTML = htmlBySection[section];
      });
    }

    function destroy() {
      disposed = true;
      if (raf) cancelAnimationFrame(raf);
      raf = null;
      if (resizeObserver) resizeObserver.disconnect();
      if (renderer) {
        renderer.dispose();
        if (scene) {
          scene.traverse(function (object) {
            if (object.geometry) object.geometry.dispose();
            if (object.material) {
              if (object.material.map) object.material.map.dispose();
              object.material.dispose();
            }
          });
        }
      }
      container.innerHTML = '';
      bodyMesh = null; bodyGroup = null; platformGroup = null; platformRings = [];
      material = null; renderer = null; scene = null; camera = null;
    }

    return {
      destroy: destroy,
      reset: reset,
      setQuality: setQuality,
      zoomTo: zoomTo,
      updateCards: updateCards,
      cards: cards,
      labels: labels,
      get ready() { return !!bodyMesh; },
    };
  }

  PH.hologram = { create: create, buildBodyGeometry: buildBodyGeometry };
})();
