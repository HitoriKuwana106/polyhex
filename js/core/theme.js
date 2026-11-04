/* PolyHex — one accent drives every colour. Default is monochrome. */
(function () {
  'use strict';
  const PH = (window.PH = window.PH || {});

  const MONO = '#f2f0f6';
  const PRESETS = [
    { hex: null, label: 'Monochrome' },
    { hex: '#8b5cf6', label: 'Violet' },
    { hex: '#5b8def', label: 'Blue' },
    { hex: '#3fbfa0', label: 'Teal' },
    { hex: '#e0a53f', label: 'Amber' },
    { hex: '#e2695f', label: 'Coral' },
    { hex: '#d96aa6', label: 'Rose' },
    { hex: '#7c8cf8', label: 'Indigo' },
  ];

  function hexToRgb(hex) {
    let h = String(hex || '').replace('#', '').trim();
    if (h.length === 3) h = h.split('').map(function (c) { return c + c; }).join('');
    if (!/^[0-9a-f]{6}$/i.test(h)) return null;
    return { r: parseInt(h.slice(0, 2), 16), g: parseInt(h.slice(2, 4), 16), b: parseInt(h.slice(4, 6), 16) };
  }

  function rgbToHex(c) {
    return '#' + [c.r, c.g, c.b].map(function (v) {
      return Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0');
    }).join('');
  }

  function luminance(hex) {
    const c = hexToRgb(hex);
    if (!c) return 0;
    const chan = [c.r, c.g, c.b].map(function (v) {
      const s = v / 255;
      return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
    });
    return 0.2126 * chan[0] + 0.7152 * chan[1] + 0.0722 * chan[2];
  }

  function contrast(a, b) {
    const l1 = luminance(a), l2 = luminance(b);
    return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
  }

  function mix(hex, target, amount) {
    const a = hexToRgb(hex), b = hexToRgb(target);
    if (!a || !b) return hex;
    return rgbToHex({
      r: a.r + (b.r - a.r) * amount,
      g: a.g + (b.g - a.g) * amount,
      b: a.b + (b.b - a.b) * amount,
    });
  }

  function normalize(hex) {
    const c = hexToRgb(hex);
    return c ? rgbToHex(c) : null;
  }

  /** Choose readable text on the accent, adjusting the accent only if it cannot reach 4.5:1. */
  function resolveInk(hex) {
    const dark = '#0b0a10';
    const light = '#ffffff';
    let accent = normalize(hex) || MONO;
    let ink = contrast(accent, dark) >= contrast(accent, light) ? dark : light;
    let adjusted = false;
    let guard = 0;
    while (contrast(accent, ink) < 4.5 && guard < 24) {
      accent = ink === dark ? mix(accent, '#ffffff', 0.07) : mix(accent, '#000000', 0.07);
      adjusted = true;
      guard += 1;
    }
    ink = contrast(accent, dark) >= contrast(accent, light) ? dark : light;
    if (contrast(accent, ink) < 4.5) {
      accent = ink === dark ? '#ffffff' : '#08070c';
      adjusted = true;
    }
    return { accent: accent, ink: ink, adjusted: adjusted };
  }

  function apply(accentHex, wallpaper) {
    const root = document.documentElement;
    const isMono = !accentHex;
    const resolved = resolveInk(accentHex || MONO);
    const accent = resolved.accent;
    const rgb = hexToRgb(accent);
    root.style.setProperty('--accent', accent);
    root.style.setProperty('--accent-rgb', rgb ? rgb.r + ', ' + rgb.g + ', ' + rgb.b : '242, 240, 246');
    root.style.setProperty('--accent-ink', resolved.ink);
    root.style.setProperty('--accent-soft', 'rgba(' + (rgb ? rgb.r + ',' + rgb.g + ',' + rgb.b : '242,240,246') + ', .07)');
    root.style.setProperty('--accent-tint', 'rgba(' + (rgb ? rgb.r + ',' + rgb.g + ',' + rgb.b : '242,240,246') + ', .14)');
    root.style.setProperty('--accent-line', 'rgba(' + (rgb ? rgb.r + ',' + rgb.g + ',' + rgb.b : '242,240,246') + ', .38)');
    root.style.setProperty('--accent-hover', mix(accent, '#ffffff', isMono ? 0.04 : 0.14));
    root.setAttribute('data-accent', isMono ? 'mono' : 'color');
    applyWallpaper(wallpaper);
    return { accent: accent, ink: resolved.ink, adjusted: resolved.adjusted, mono: isMono };
  }

  function applyWallpaper(wallpaper) {
    const body = document.body;
    body.classList.remove('has-wallpaper');
    body.style.backgroundImage = '';
    body.style.backgroundColor = '';
    if (!wallpaper) return;
    if (wallpaper.kind === 'color' && wallpaper.value) {
      body.style.backgroundColor = wallpaper.value;
      body.classList.add('has-wallpaper');
      return;
    }
    body.classList.add('has-wallpaper');
    if (wallpaper.kind === 'image' && wallpaper.value) {
      body.style.backgroundImage = 'url("' + wallpaper.value + '")';
      body.style.backgroundSize = 'cover';
      body.style.backgroundPosition = 'center';
      body.style.backgroundAttachment = 'fixed';
    } else if (wallpaper.kind === 'preset' && wallpaper.value) {
      body.style.backgroundImage = wallpaper.value;
      body.style.backgroundSize = 'cover';
      body.style.backgroundPosition = 'center';
      body.style.backgroundAttachment = 'fixed';
    }
  }

  PH.theme = {
    MONO: MONO,
    PRESETS: PRESETS,
    hexToRgb: hexToRgb,
    rgbToHex: rgbToHex,
    luminance: luminance,
    contrast: contrast,
    mix: mix,
    normalize: normalize,
    resolveInk: resolveInk,
    apply: apply,
    applyWallpaper: applyWallpaper,
  };
})();
