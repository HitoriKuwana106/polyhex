/* PolyHex — small shared utilities. Classic script, attaches to window.PH. */
(function () {
  'use strict';
  const PH = (window.PH = window.PH || {});

  const DAY_MS = 86400000;
  const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  const MONTHS_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  const WEEKDAYS_SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

  let idCounter = 0;
  function uid(prefix) {
    idCounter += 1;
    return (prefix || 'id') + '_' + Date.now().toString(36) + idCounter.toString(36) + Math.random().toString(36).slice(2, 5);
  }

  function pad(n, len) { return String(n).padStart(len || 2, '0'); }

  function dateKey(d) {
    const date = d instanceof Date ? d : new Date(d);
    return date.getFullYear() + '-' + pad(date.getMonth() + 1) + '-' + pad(date.getDate());
  }

  function parseKey(key) {
    if (key instanceof Date) return new Date(key.getFullYear(), key.getMonth(), key.getDate());
    const parts = String(key).split('-').map(Number);
    return new Date(parts[0], (parts[1] || 1) - 1, parts[2] || 1);
  }

  function todayKey() { return dateKey(new Date()); }

  function addDays(key, n) {
    const d = parseKey(key);
    d.setDate(d.getDate() + n);
    return dateKey(d);
  }

  function daysBetween(a, b) {
    return Math.round((parseKey(b) - parseKey(a)) / DAY_MS);
  }

  function isPast(key) { return daysBetween(key, todayKey()) > 0; }
  function isFuture(key) { return daysBetween(todayKey(), key) > 0; }

  function fmtDate(key, style) {
    const d = parseKey(key);
    if (style === 'long') return WEEKDAYS[d.getDay()] + ', ' + MONTHS[d.getMonth()] + ' ' + d.getDate() + ', ' + d.getFullYear();
    if (style === 'month-day') return MONTHS_SHORT[d.getMonth()] + ' ' + d.getDate();
    if (style === 'month-day-year') return MONTHS_SHORT[d.getMonth()] + ' ' + d.getDate() + ', ' + d.getFullYear();
    if (style === 'weekday') return WEEKDAYS[d.getDay()];
    return MAIN_DATE(d);
  }
  function MAIN_DATE(d) { return MONTHS_SHORT[d.getMonth()] + ' ' + d.getDate() + ', ' + d.getFullYear(); }

  function weekdayShort(dateKeyValue) { return WEEKDAYS_SHORT[parseKey(dateKeyValue).getDay()]; }

  function monthLabel(year, month) { return MONTHS[month] + ' ' + year; }

  function timeLabel(iso) {
    const d = new Date(iso);
    if (isNaN(d)) return '';
    let h = d.getHours();
    const m = pad(d.getMinutes());
    const suffix = h >= 12 ? 'PM' : 'AM';
    h = h % 12 || 12;
    return h + ':' + m + ' ' + suffix;
  }

  function clockLabel(date) {
    const d = date || new Date();
    let h = d.getHours();
    const m = pad(d.getMinutes());
    const suffix = h >= 12 ? 'PM' : 'AM';
    h = h % 12 || 12;
    return h + ':' + m + ' ' + suffix;
  }

  function relativeDay(key) {
    const diff = daysBetween(todayKey(), key);
    if (diff === 0) return 'Today';
    if (diff === 1) return 'Tomorrow';
    if (diff === -1) return 'Yesterday';
    return fmtDate(key, 'month-day');
  }

  function countdown(iso) {
    const ms = new Date(iso).getTime() - Date.now();
    if (isNaN(ms)) return '';
    const mins = Math.round(Math.abs(ms) / 60000);
    if (mins < 60) return (ms > 0 ? 'in ' : '') + mins + ' min' + (ms < 0 ? ' ago' : '');
    const hours = Math.round(mins / 60);
    if (hours < 24) return (ms > 0 ? 'in ' : '') + hours + ' hr' + (ms < 0 ? ' ago' : '');
    const days = Math.round(hours / 24);
    return (ms > 0 ? 'in ' : '') + days + ' day' + (days === 1 ? '' : 's') + (ms < 0 ? ' ago' : '');
  }

  function escapeHTML(str) {
    return String(str == null ? '' : str).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  function clamp(n, min, max) { return Math.min(max, Math.max(min, n)); }

  function num(value, fallback) {
    const n = Number(value);
    return isFinite(n) ? n : (fallback || 0);
  }

  function plural(count, singular, pluralWord) {
    return count + ' ' + (count === 1 ? singular : (pluralWord || singular + 's'));
  }

  function pct(part, whole) {
    if (!whole) return 0;
    return Math.round((part / whole) * 100);
  }

  function normalizeUrl(raw) {
    let value = String(raw || '').trim();
    if (!value) return '';
    if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(value)) value = 'https://' + value;
    try {
      const url = new URL(value);
      if (!/^https?:$/.test(url.protocol)) return '';
      return url.toString();
    } catch (e) { return ''; }
  }

  function hostOf(raw) {
    try { return new URL(normalizeUrl(raw)).hostname.replace(/^www\./, ''); } catch (e) { return ''; }
  }

  function slugify(str) {
    return String(str || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '').slice(0, 60) || 'untitled';
  }

  function safeFileName(str) {
    return String(str || '').replace(/[\\/:*?"<>|#^[\]]/g, '-').replace(/\s+/g, ' ').trim().slice(0, 90) || 'Untitled';
  }

  function initials(name) {
    const parts = String(name || '').trim().split(/\s+/).filter(Boolean);
    if (!parts.length) return 'P';
    return (parts[0][0] + (parts[1] ? parts[1][0] : '')).toUpperCase();
  }

  function duration(seconds) {
    const s = Math.max(0, Math.round(seconds || 0));
    const h = Math.floor(s / 3600);
    const m = Math.round((s % 3600) / 60);
    if (h && m) return h + 'h ' + m + 'm';
    if (h) return h + 'h';
    if (m) return m + 'm';
    return s + 's';
  }

  /* Hours count in tenths that carry at 0.6, the way a clock rolls over:
     0.5 hrs, then 1 hr once it reaches 0.6; 1.6 hrs reads as 2 hrs. */
  function hoursValue(seconds) {
    const h = Math.max(0, (seconds || 0) / 3600);
    if (!h) return 0;
    const whole = Math.floor(h + 1e-9);
    const frac = h - whole;
    if (frac < 1e-9) return whole;
    const tenths = Math.floor(frac * 10 + 1e-9) / 10;
    /* The carry the comment above asks for: 0.1–0.5 read as they are, 0.6–0.9
       roll the hour over, so 0.6 hrs reads as 1 hr and 1.8 hrs as 2 hrs. */
    if (tenths >= 0.6) return whole + 1;
    return whole + (tenths < 0.1 ? 0.1 : tenths);
  }

  function hours(seconds) {
    const value = hoursValue(seconds);
    if (!value) return '0 hrs';
    return (value === 1 ? '1 hr' : value + ' hrs');
  }

  function timerLabel(seconds) {
    const s = Math.max(0, Math.floor(seconds || 0));
    return pad(Math.floor(s / 3600)) + ':' + pad(Math.floor((s % 3600) / 60)) + ':' + pad(s % 60);
  }

  function escapeRegExp(str) { return String(str).replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); }

  function downloadBlob(blob, filename) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = filename;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 4000);
  }

  function readFileText(file) {
    return new Promise(function (resolve, reject) {
      const reader = new FileReader();
      reader.onload = function () { resolve(String(reader.result || '')); };
      reader.onerror = reject;
      reader.readAsText(file);
    });
  }

  function readFileDataURL(file) {
    return new Promise(function (resolve, reject) {
      const reader = new FileReader();
      reader.onload = function () { resolve(String(reader.result || '')); };
      reader.onerror = reject;
      reader.readAsDataURL(file);
    });
  }

  PH.util = {
    DAY_MS, MONTHS, MONTHS_SHORT, WEEKDAYS, WEEKDAYS_SHORT,
    uid, pad, dateKey, parseKey, todayKey, addDays, daysBetween, isPast, isFuture,
    fmtDate, weekdayShort, monthLabel, timeLabel, clockLabel, relativeDay, countdown,
    escapeHTML, clamp, num, plural, pct, normalizeUrl, hostOf, slugify, safeFileName,
    initials, duration, hours, timerLabel, escapeRegExp, downloadBlob, readFileText, readFileDataURL,
  };
})();
