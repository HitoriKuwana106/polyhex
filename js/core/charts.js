/* PolyHex — hand-drawn SVG charts. Accent colour, fixed status colours, no glows. */
(function () {
  'use strict';
  const PH = (window.PH = window.PH || {});
  const U = PH.util;

  // Wide viewBox: the chart fills its card at a sensible height instead of
  // stretching a narrow drawing until the text is giant.
  const W = 640;

  function fmtTick(value) {
    if (value >= 1000) return Math.round(value / 100) / 10 + 'k';
    return String(Math.round(value));
  }

  function ring(options) {
    const opts = options || {};
    const size = opts.size || 128;
    const thickness = opts.thickness || 9;
    const value = U.clamp(Math.round(opts.value || 0), 0, 100);
    const radius = (size - thickness) / 2;
    const circ = 2 * Math.PI * radius;
    const dash = (value / 100) * circ;
    const color = opts.color || 'var(--accent)';
    const track = opts.track || 'var(--line)';
    const caption = opts.caption || '';
    return '<div class="ring-wrap" style="width:' + size + 'px;height:' + size + 'px">' +
      '<svg width="' + size + '" height="' + size + '" viewBox="0 0 ' + size + ' ' + size + '" role="img" aria-label="' + U.escapeHTML((opts.label || 'Score') + ': ' + value + '%') + '">' +
        '<circle cx="' + size / 2 + '" cy="' + size / 2 + '" r="' + radius + '" fill="none" stroke="' + track + '" stroke-width="' + thickness + '"/>' +
        '<circle cx="' + size / 2 + '" cy="' + size / 2 + '" r="' + radius + '" fill="none" stroke="' + color + '" stroke-width="' + thickness + '" stroke-linecap="round" ' +
          'stroke-dasharray="' + dash + ' ' + (circ - dash) + '" transform="rotate(-90 ' + size / 2 + ' ' + size / 2 + ')"/>' +
      '</svg>' +
      '<span class="ring-center"><b style="color:' + (opts.valueColor || 'var(--text)') + '">' + value + '%</b>' +
      (caption ? '<span>' + U.escapeHTML(caption) + '</span>' : '') + '</span>' +
    '</div>';
  }

  function gauge(options) {
    const opts = options || {};
    const value = U.clamp(Math.round(opts.value || 0), 0, 100);
    const size = opts.size || 84;
    const thickness = 6;
    const radius = (size - thickness) / 2;
    const circ = 2 * Math.PI * radius;
    const dash = (value / 100) * circ;
    return '<div class="gauge" role="img" aria-label="' + U.escapeHTML((opts.label || 'Score') + ': ' + value + '%') + '">' +
      '<svg width="' + size + '" height="' + size + '" viewBox="0 0 ' + size + ' ' + size + '">' +
        '<circle cx="' + size / 2 + '" cy="' + size / 2 + '" r="' + radius + '" fill="none" stroke="var(--line)" stroke-width="' + thickness + '"/>' +
        '<circle cx="' + size / 2 + '" cy="' + size / 2 + '" r="' + radius + '" fill="none" stroke="' + (opts.color || 'var(--accent)') + '" stroke-width="' + thickness + '" stroke-linecap="round" stroke-dasharray="' + dash + ' ' + (circ - dash) + '"/>' +
      '</svg><b>' + value + '%</b></div>';
  }

  function bar(options) {
    const opts = options || {};
    const data = (opts.data || []).map(function (d) { return { label: d.label, value: U.num(d.value) }; });
    const height = opts.height || 140;
    const pad = { l: 26, r: 6, t: 10, b: 22 };
    const innerW = W - pad.l - pad.r;
    const innerH = height - pad.t - pad.b;
    const max = Math.max(opts.max || 0, 1, Math.max.apply(null, data.map(function (d) { return d.value; }).concat([0])));
    const ticks = opts.ticks || [0, max / 2, max];
    const step = data.length ? innerW / data.length : innerW;
    const barW = Math.max(4, Math.min(opts.barWidth || 18, step * 0.55));
    const color = opts.color || 'var(--accent)';
    let svg = '<svg class="chart" viewBox="0 0 ' + W + ' ' + height + '" role="img" aria-label="' + U.escapeHTML(opts.label || 'Bar chart') + '">';
    ticks.forEach(function (tick) {
      const y = pad.t + innerH - (tick / max) * innerH;
      svg += '<line class="grid-line" x1="' + pad.l + '" x2="' + (W - pad.r) + '" y1="' + y.toFixed(1) + '" y2="' + y.toFixed(1) + '"/>';
      svg += '<text x="' + (pad.l - 6) + '" y="' + (y + 3).toFixed(1) + '" text-anchor="end">' + fmtTick(tick) + '</text>';
    });
    data.forEach(function (d, i) {
      const x = pad.l + step * i + (step - barW) / 2;
      const h = max ? Math.max(1, (d.value / max) * innerH) : 1;
      const y = pad.t + innerH - h;
      svg += '<rect x="' + x.toFixed(1) + '" y="' + y.toFixed(1) + '" width="' + barW.toFixed(1) + '" height="' + h.toFixed(1) + '" rx="' + Math.min(4, barW / 2) + '" fill="' + (d.color || color) + '" opacity="' + (d.value ? 0.9 : 0.25) + '">' +
        '<title>' + U.escapeHTML(d.label) + ': ' + d.value + '</title></rect>';
      if (opts.showLabels !== false) {
        const label = String(d.label || '');
        const short = label.length > 9 ? label.slice(0, 8) + '…' : label;
        svg += '<text x="' + (x + barW / 2).toFixed(1) + '" y="' + (height - 7) + '" text-anchor="middle">' + U.escapeHTML(short) + '</text>';
      }
    });
    if (!data.length) svg += '<text x="' + (W / 2) + '" y="' + (height / 2) + '" text-anchor="middle" class="axis-label">No data yet</text>';
    svg += '</svg>';
    return svg;
  }

  function line(options) {
    const opts = options || {};
    const data = (opts.data || []).map(function (d) { return { label: d.label, value: U.num(d.value) }; });
    const height = opts.height || 150;
    const pad = { l: 28, r: 8, t: 10, b: 22 };
    const innerW = W - pad.l - pad.r;
    const innerH = height - pad.t - pad.b;
    let max = Math.max(opts.max || 100, 1);
    const min = opts.min || 0;
    let steps = opts.steps || 4;
    const color = opts.color || 'var(--accent)';
    // A small whole-number range (for example 0 to 1 task) needs a whole-number
    // scale, otherwise several ticks round to the same label.
    if (opts.integer) {
      const raw = Math.max(1, (max - min) / steps);
      const step = raw <= 1 ? 1 : raw <= 2 ? 2 : raw <= 5 ? 5 : Math.ceil(raw / 10) * 10;
      max = min + Math.ceil((max - min) / step) * step;
      steps = Math.max(1, Math.round((max - min) / step));
    }
    const point = function (value, index) {
      const x = data.length === 1 ? pad.l + innerW / 2 : pad.l + (index / (data.length - 1)) * innerW;
      const y = pad.t + innerH - ((value - min) / (max - min || 1)) * innerH;
      return { x: x, y: y };
    };
    let svg = '<svg class="chart" viewBox="0 0 ' + W + ' ' + height + '" role="img" aria-label="' + U.escapeHTML(opts.label || 'Line chart') + '">';
    for (let i = 0; i <= steps; i++) {
      const value = min + ((max - min) / steps) * i;
      const y = pad.t + innerH - (i / steps) * innerH;
      svg += '<line class="grid-line" x1="' + pad.l + '" x2="' + (W - pad.r) + '" y1="' + y.toFixed(1) + '" y2="' + y.toFixed(1) + '"/>';
      svg += '<text x="' + (pad.l - 6) + '" y="' + (y + 3).toFixed(1) + '" text-anchor="end">' + fmtTick(value) + (opts.suffix || '') + '</text>';
    }
    if (data.length) {
      const pts = data.map(function (d, i) { return point(d.value, i); });
      const path = pts.map(function (p, i) { return (i ? 'L' : 'M') + p.x.toFixed(1) + ' ' + p.y.toFixed(1); }).join(' ');
      const area = path + ' L' + pts[pts.length - 1].x.toFixed(1) + ' ' + (pad.t + innerH) + ' L' + pts[0].x.toFixed(1) + ' ' + (pad.t + innerH) + ' Z';
      svg += '<path d="' + area + '" fill="' + color + '" opacity=".08"/>';
      svg += '<path d="' + path + '" fill="none" stroke="' + color + '" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/>';
      pts.forEach(function (p, i) {
        svg += '<circle cx="' + p.x.toFixed(1) + '" cy="' + p.y.toFixed(1) + '" r="3" fill="var(--bg)" stroke="' + color + '" stroke-width="2"><title>' +
          U.escapeHTML(data[i].label) + ': ' + data[i].value + (opts.suffix || '') + '</title></circle>';
      });
      data.forEach(function (d, i) {
        const x = data.length === 1 ? pad.l + innerW / 2 : pad.l + (i / (data.length - 1)) * innerW;
        if (data.length > 12 && i % Math.ceil(data.length / 8) !== 0) return;
        svg += '<text x="' + x.toFixed(1) + '" y="' + (height - 7) + '" text-anchor="middle">' + U.escapeHTML(String(d.label)) + '</text>';
      });
    } else {
      svg += '<text x="' + (W / 2) + '" y="' + (height / 2) + '" text-anchor="middle" class="axis-label">No data yet</text>';
    }
    svg += '</svg>';
    return svg;
  }

  function donut(options) {
    const opts = options || {};
    const data = (opts.data || []).filter(function (d) { return d.value > 0; });
    const size = opts.size || 130;
    const thickness = opts.thickness || 16;
    const radius = (size - thickness) / 2;
    const circ = 2 * Math.PI * radius;
    const total = data.reduce(function (sum, d) { return sum + d.value; }, 0);
    let offset = 0;
    let svg = '<div class="ring-wrap" style="width:' + size + 'px;height:' + size + 'px">' +
      '<svg width="' + size + '" height="' + size + '" viewBox="0 0 ' + size + ' ' + size + '" role="img" aria-label="' + U.escapeHTML(opts.label || 'Donut chart') + '">' +
      '<circle cx="' + size / 2 + '" cy="' + size / 2 + '" r="' + radius + '" fill="none" stroke="var(--line)" stroke-width="' + thickness + '"/>';
    if (total) {
      data.forEach(function (d, i) {
        const length = (d.value / total) * circ;
        svg += '<circle cx="' + size / 2 + '" cy="' + size / 2 + '" r="' + radius + '" fill="none" stroke="' + (d.color || 'var(--accent)') + '" stroke-width="' + thickness + '" ' +
          'stroke-dasharray="' + Math.max(0, length - 2) + ' ' + (circ - Math.max(0, length - 2)) + '" stroke-dashoffset="' + (-offset) + '" transform="rotate(-90 ' + size / 2 + ' ' + size / 2 + ')">' +
          '<title>' + U.escapeHTML(d.label) + ': ' + d.value + '</title></circle>';
        offset += length;
      });
    }
    svg += '</svg>';
    if (opts.center) svg += '<span class="ring-center"><b>' + U.escapeHTML(opts.center) + '</b>' + (opts.centerSub ? '<span>' + U.escapeHTML(opts.centerSub) + '</span>' : '') + '</span>';
    svg += '</div>';
    return svg;
  }

  function spider(options) {
    const opts = options || {};
    const axes = (opts.axes || []).slice(0, 8);
    const size = opts.size || 170;
    const cx = size / 2, cy = size / 2;
    const radius = size * 0.34;
    const max = Math.max(opts.max || 0, 1, Math.max.apply(null, axes.map(function (a) { return U.num(a.value); }).concat([0])));
    const count = Math.max(axes.length, 3);
    const angleFor = function (i) { return (Math.PI * 2 * i) / count - Math.PI / 2; };
    let svg = '<svg class="chart" viewBox="0 0 ' + size + ' ' + size + '" role="img" aria-label="' + U.escapeHTML(opts.label || 'Spider chart') + '">';
    for (let ringIndex = 1; ringIndex <= 3; ringIndex++) {
      const r = (radius / 3) * ringIndex;
      const pts = [];
      for (let i = 0; i < count; i++) pts.push((cx + r * Math.cos(angleFor(i))).toFixed(1) + ',' + (cy + r * Math.sin(angleFor(i))).toFixed(1));
      svg += '<polygon points="' + pts.join(' ') + '" fill="none" stroke="var(--line)" stroke-width="1"/>';
    }
    for (let i = 0; i < count; i++) {
      svg += '<line x1="' + cx + '" y1="' + cy + '" x2="' + (cx + radius * Math.cos(angleFor(i))).toFixed(1) + '" y2="' + (cy + radius * Math.sin(angleFor(i))).toFixed(1) + '" stroke="var(--line)" stroke-width="1"/>';
    }
    if (axes.length) {
      const pts = axes.map(function (a, i) {
        const value = U.clamp((U.num(a.value) / max), 0, 1);
        return (cx + radius * value * Math.cos(angleFor(i))).toFixed(1) + ',' + (cy + radius * value * Math.sin(angleFor(i))).toFixed(1);
      });
      svg += '<polygon points="' + pts.join(' ') + '" fill="var(--accent)" fill-opacity=".18" stroke="var(--accent)" stroke-width="1.8" stroke-linejoin="round"/>';
      axes.forEach(function (a, i) {
        const x = cx + (radius + 14) * Math.cos(angleFor(i));
        const y = cy + (radius + 14) * Math.sin(angleFor(i));
        const anchor = Math.abs(x - cx) < 6 ? 'middle' : (x > cx ? 'start' : 'end');
        svg += '<text x="' + x.toFixed(1) + '" y="' + (y + 3).toFixed(1) + '" text-anchor="' + anchor + '">' + U.escapeHTML(String(a.label).slice(0, 10)) + '</text>';
      });
    }
    svg += '</svg>';
    return svg;
  }

  function weekBars(options) {
    const opts = options || {};
    const data = opts.data || [];
    const max = Math.max(1, opts.max || 1);
    return '<div class="week-bars" role="img" aria-label="' + U.escapeHTML(opts.label || 'Tasks completed each day this week') + '">' +
      data.map(function (d) {
        /* Each bar is the day's completion against its own schedule, so a
           2-of-5 day sits at 40% instead of becoming a full-height line. */
        const ratio = typeof d.fraction === 'number' ? d.fraction : (d.value / max);
        const height = Math.round(Math.max(0, Math.min(1, ratio)) * 78);
        const detail = d.scheduled ? d.value + ' of ' + d.scheduled : String(d.value);
        return '<div class="week-bar ' + (d.today ? 'today' : '') + (d.value ? ' filled' : '') + '" title="' + U.escapeHTML(d.label) + ': ' + U.escapeHTML(detail) + ' tasks">' +
          '<i style="height:' + Math.max(d.value ? 6 : 4, height) + 'px;opacity:' + (d.future ? '.35' : '1') + '"></i>' +
          '<span class="day-label">' + U.escapeHTML(d.label) + '</span></div>';
      }).join('') + '</div>';
  }

  PH.charts = { ring, gauge, bar, line, donut, spider, weekBars };
})();
