/* PolyHex — the home quote carousel.
   This module owns every timer the quote card runs. The 5 s auto-swipe is
   driven by the progress fill's animation-end, so the fill and the page change
   can never drift apart, and pausing the fill freezes the remaining time. The
   interval and slide length come from PH_CONFIG.quote, which the card also
   hands to CSS, so one config drives both. */
(function () {
  'use strict';
  const PH = (window.PH = window.PH || {});
  const CONFIG = Object.assign({ interval: 5000, slide: 600 }, (window.PH_CONFIG && window.PH_CONFIG.quote) || {});

  const COMMIT_RATIO = 0.25; /* drag distance, in card widths, that commits a page */
  const FLICK = 0.45;        /* px per ms — a quick flick commits sooner */
  const LOCK_PX = 10;        /* before the gesture picks an axis */
  const IMAGE_WAIT = 2000;   /* longest wait for a slow page's images */
  const DOT_WINDOW = 7;      /* more pages than this gets a sliding window of dots */

  let live = null;

  function prefersReduced() {
    return !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  }

  function dotsHtml(count, index) {
    const windowed = count > DOT_WINDOW;
    const start = windowed ? Math.max(0, Math.min(index - 3, count - DOT_WINDOW)) : 0;
    const end = windowed ? start + DOT_WINDOW : count;
    let html = '';
    for (let i = start; i < end; i += 1) {
      const active = i === index;
      html += '<button type="button" class="quote-dot' + (active ? ' on' : '') + '"' +
        (active ? ' aria-current="true"' : '') +
        ' role="tab" aria-selected="' + active + '"' +
        ' aria-label="Go to quote ' + (i + 1) + ' of ' + count + '" data-quote-dot="' + i + '"></button>';
    }
    return html;
  }

  function destroy() {
    if (!live) return;
    live.destroy();
    live = null;
  }

  function mount(host) {
    destroy();
    const card = host && host.querySelector ? host.querySelector('#quote-hero') : null;
    const track = card && card.querySelector('.quote-track');
    if (!card || !track) return null;
    const count = Number(card.dataset.count || 0);
    const pages = Array.prototype.slice.call(track.querySelectorAll('.quote-page'));
    if (pages.length !== (count > 1 ? count + 2 : count)) return null;
    const slots = pages.length;
    if (count < 2) {
      /* One page: nothing to rotate and no controls, but it is still the page
         on screen, so it must not stay inert or hidden. */
      const only = pages[0];
      if (only) {
        only.classList.add('is-current');
        only.setAttribute('aria-hidden', 'false');
        only.inert = false;
      }
      return null;
    }
    const dotsWrap = card.querySelector('.quote-dots');
    const pauseBtn = card.querySelector('[data-quote-pause]');
    const fill = document.createElement('i');
    fill.className = 'quote-fill';
    fill.setAttribute('aria-hidden', 'true');

    /* Pause reasons stay separate: the card plays only when all are clear, so
       ending one reason can never resume while another still applies. */
    const reasons = {
      hover: false, press: false, focus: false, button: false,
      modal: false, hidden: !!document.hidden, offscreen: false,
    };

    const controller = new AbortController();
    const on = function (target, type, fn, opts) {
      if (!target) return;
      target.addEventListener(type, fn, Object.assign({ signal: controller.signal }, opts || {}));
    };

    let index = 0;
    let slideTimer = 0;
    let waitTimer = 0;
    let waiting = null;
    let drag = null;
    let livePolite = false;
    let destroyed = false;

    function isPaused() {
      return Object.keys(reasons).some(function (key) { return reasons[key]; });
    }

    function restartFill() {
      if (!fill.parentNode) return;
      fill.style.animation = 'none';
      void fill.offsetWidth;
      fill.style.animation = '';
      fill.style.animationPlayState = isPaused() ? 'paused' : 'running';
    }

    function sync() {
      const paused = isPaused();
      card.classList.toggle('is-paused', paused);
      card.setAttribute('aria-live', paused || livePolite ? 'polite' : 'off');
      if (!fill.parentNode) return;
      if (!paused) {
        const finished = fill.getAnimations && fill.getAnimations().some(function (anim) {
          return anim.playState === 'finished';
        });
        if (finished) { restartFill(); return; }
      }
      fill.style.animationPlayState = paused ? 'paused' : 'running';
    }

    /* Every page carries the same offset, in its own widths: the row never
       needs a pixel measurement, so a resize or rotation stays aligned. */
    function setPos(value) {
      track.style.setProperty('--quote-pos', String(value));
    }

    function snapTo(value) {
      card.classList.add('is-snapping');
      setPos(value);
      void track.offsetWidth;
      card.classList.remove('is-snapping');
    }

    function pageAt(i) { return pages[i + 1]; }

    function imagesReady(page) {
      return Array.prototype.slice.call(page.querySelectorAll('img')).every(function (img) {
        return img.complete;
      });
    }

    function markCurrent(slot) {
      pages.forEach(function (page, i) {
        const shown = i === slot;
        page.classList.toggle('is-current', shown);
        page.setAttribute('aria-hidden', shown ? 'false' : 'true');
        page.inert = !shown;
      });
    }

    function updateChrome() {
      if (dotsWrap) {
        if (count > DOT_WINDOW) {
          dotsWrap.innerHTML = dotsHtml(count, index);
          bindDots();
        } else {
          Array.prototype.forEach.call(dotsWrap.children, function (dot, i) {
            const active = i === index;
            dot.classList.toggle('on', active);
            dot.setAttribute('aria-selected', String(active));
            if (active) dot.setAttribute('aria-current', 'true');
            else dot.removeAttribute('aria-current');
          });
        }
        const activeDot = dotsWrap.querySelector('.quote-dot.on');
        if (activeDot) activeDot.appendChild(fill);
      }
      restartFill();
    }

    function slideTo(next, dir) {
      if (destroyed) return;
      const from = index;
      index = next;
      const wrapNext = dir > 0 && from === count - 1 && next === 0;
      const wrapPrev = dir < 0 && from === 0 && next === count - 1;
      const slot = wrapNext ? count + 1 : wrapPrev ? 0 : next + 1;

      /* The timer starts as the change begins; the slide runs inside it. */
      card.classList.add('is-sliding');
      setPos(slot);
      markCurrent(slot);
      updateChrome();
      PH.state.quoteIndex = next;

      clearTimeout(slideTimer);
      slideTimer = setTimeout(function () {
        if (destroyed) return;
        card.classList.remove('is-sliding');
        if (wrapNext || wrapPrev) {
          /* The clone is on screen: jump (unseen) to the real page and carry on. */
          const rest = wrapNext ? 1 : count;
          snapTo(rest);
          markCurrent(rest);
        }
      }, prefersReduced() ? 40 : CONFIG.slide + 20);
    }

    function queue(dir) {
      if (destroyed || waiting) return;
      const next = (index + dir + count) % count;
      const page = pageAt(next);
      if (imagesReady(page)) { slideTo(next, dir); return; }
      /* A page whose images are not ready waits, but never longer than 2 s. */
      const startedAt = Date.now();
      waiting = { next: next, dir: dir };
      const poll = function () {
        if (destroyed || !waiting) return;
        if (imagesReady(page) || Date.now() - startedAt >= IMAGE_WAIT) {
          const todo = waiting;
          waiting = null;
          slideTo(todo.next, todo.dir);
          return;
        }
        waitTimer = setTimeout(poll, 100);
      };
      waitTimer = setTimeout(poll, 100);
    }

    function manual(dir) {
      waiting = null;
      clearTimeout(waitTimer);
      livePolite = true;
      queue(dir);
    }

    function goTo(target) {
      if (target === index) { updateChrome(); return; }
      waiting = null;
      clearTimeout(waitTimer);
      livePolite = true;
      slideTo(target, target > index ? 1 : -1);
    }

    function togglePause() {
      reasons.button = !reasons.button;
      pauseBtn.innerHTML = PH.icon(reasons.button ? 'play' : 'pause', 'ico-sm');
      pauseBtn.setAttribute('aria-label', reasons.button ? 'Play quote rotation' : 'Pause quote rotation');
      sync();
    }

    function bindDots() {
      if (!dotsWrap) return;
      Array.prototype.forEach.call(dotsWrap.querySelectorAll('[data-quote-dot]'), function (dot) {
        on(dot, 'click', function () {
          if (drag && drag.moved) return;
          goTo(Number(dot.dataset.quoteDot));
        });
      });
    }

    /* ------------------------------- autoplay ------------------------------- */
    on(fill, 'animationend', function (event) {
      if (event.animationName && event.animationName !== 'quote-fill') return;
      if (destroyed || drag || isPaused()) return;
      livePolite = false;
      queue(1);
    });

    /* ------------------------------- controls ------------------------------- */
    on(card.querySelector('[data-quote-move="-1"]'), 'click', function () { manual(-1); });
    on(card.querySelector('[data-quote-move="1"]'), 'click', function () { manual(1); });
    on(pauseBtn, 'click', togglePause);
    bindDots();

    on(card, 'keydown', function (event) {
      if (event.key === 'ArrowRight') { event.preventDefault(); manual(1); return; }
      if (event.key === 'ArrowLeft') { event.preventDefault(); manual(-1); return; }
      if ((event.key === 'Enter' || event.key === ' ' || event.key === 'Spacebar') &&
          !(event.target.closest && event.target.closest('button'))) {
        event.preventDefault();
        togglePause();
      }
    });

    /* ------------------------------- pause rules ---------------------------- */
    on(card, 'pointerenter', function (event) {
      if (event.pointerType !== 'mouse') return;
      reasons.hover = true;
      sync();
    });
    on(card, 'pointerleave', function (event) {
      if (event.pointerType !== 'mouse') return;
      reasons.hover = false;
      sync();
    });
    on(card, 'focusin', function (event) {
      let visible = true;
      try { visible = event.target.matches(':focus-visible'); } catch (error) { visible = false; }
      if (!visible || reasons.focus) return;
      reasons.focus = true;
      sync();
    });
    on(card, 'focusout', function () {
      if (!reasons.focus) return;
      reasons.focus = false;
      sync();
    });
    on(document, 'visibilitychange', function () {
      reasons.hidden = document.hidden;
      sync();
    });

    let modalObserver = null;
    const modalLayer = document.getElementById('modal-layer');
    if (modalLayer && window.MutationObserver) {
      reasons.modal = !!modalLayer.querySelector('.modal');
      modalObserver = new MutationObserver(function () {
        const open = !!modalLayer.querySelector('.modal');
        if (open === reasons.modal) return;
        reasons.modal = open;
        sync();
      });
      modalObserver.observe(modalLayer, { childList: true, subtree: true });
    }

    let observer = null;
    if (window.IntersectionObserver) {
      observer = new IntersectionObserver(function (entries) {
        const entry = entries[entries.length - 1];
        if (!entry) return;
        const ratio = entry.intersectionRatio;
        /* Hysteresis: pause under 30 %, resume only from 50 % up. */
        const away = ratio < 0.3 ? true : ratio >= 0.5 ? false : reasons.offscreen;
        if (away === reasons.offscreen) return;
        reasons.offscreen = away;
        sync();
      }, { threshold: [0, 0.3, 0.5, 0.75, 1] });
      observer.observe(card);
    }

    /* -------------------------------- images -------------------------------- */
    Array.prototype.forEach.call(card.querySelectorAll('.quote-hex img'), function (img) {
      img.draggable = false;
      const hex = img.parentNode;
      if (!img.complete) hex.classList.add('is-loading');
      on(img, 'load', function () { hex.classList.remove('is-loading'); });
      on(img, 'error', function () {
        hex.classList.remove('is-loading');
        img.remove();
      });
    });

    /* -------------------------------- gesture ------------------------------- */
    on(card, 'pointerdown', function (event) {
      if (event.button > 0 || (event.target.closest && event.target.closest('button'))) return;
      drag = { id: event.pointerId, x: event.clientX, y: event.clientY, start: index, axis: null, moved: false, at: performance.now() };
      reasons.press = true;
      card.classList.add('is-dragging');
      try { card.setPointerCapture(event.pointerId); } catch (error) { /* not critical */ }
      sync();
    });

    on(card, 'pointermove', function (event) {
      if (!drag || event.pointerId !== drag.id) return;
      const dx = event.clientX - drag.x;
      const dy = event.clientY - drag.y;
      if (!drag.axis) {
        if (Math.abs(dx) < LOCK_PX && Math.abs(dy) < LOCK_PX) return;
        drag.axis = Math.abs(dx) > Math.abs(dy) ? 'x' : 'y';
      }
      if (drag.axis !== 'x') return;
      if (event.cancelable) event.preventDefault();
      drag.moved = true;
      const width = card.clientWidth || 1;
      let offset = dx / width;
      offset = Math.max(-1, Math.min(1, offset));
      /* No rewind: the first page has nothing to its right, the last nothing left. */
      if ((drag.start === 0 && offset > 0) || (drag.start === count - 1 && offset < 0)) {
        offset = Math.max(-0.02, Math.min(0.02, offset * 0.15));
      }
      drag.offset = offset;
      setPos(drag.start + 1 + offset);
    }, { passive: false });

    function endDrag(event) {
      if (!drag || (event && event.pointerId !== undefined && event.pointerId !== drag.id)) return;
      const gesture = drag;
      drag = null;
      reasons.press = false;
      card.classList.remove('is-dragging');
      try { card.releasePointerCapture(gesture.id); } catch (error) { /* already gone */ }
      const width = card.clientWidth || 1;
      const offset = gesture.offset || 0;
      const elapsed = Math.max(1, performance.now() - gesture.at);
      const flick = Math.abs(offset * width) / elapsed > FLICK && Math.abs(offset) > 0.08;
      const commit = Math.abs(offset) > COMMIT_RATIO || flick;
      livePolite = true;
      if (commit && offset < 0) queue(1);
      else if (commit && offset > 0) queue(-1);
      else slideTo(gesture.start, 0);
      sync();
    }
    on(card, 'pointerup', endDrag);
    on(card, 'pointercancel', endDrag);

    /* -------------------------------- start --------------------------------- */
    snapTo(1);
    markCurrent(1);
    updateChrome();
    PH.state.quoteIndex = 0;
    sync();

    const instance = {
      destroy: function () {
        if (destroyed) return;
        destroyed = true;
        clearTimeout(slideTimer);
        clearTimeout(waitTimer);
        if (modalObserver) modalObserver.disconnect();
        if (observer) observer.disconnect();
        controller.abort();
        fill.remove();
        if (live === instance) live = null;
      },
      next: function () { manual(1); },
      prev: function () { manual(-1); },
      goTo: goTo,
      reasons: reasons,
      config: CONFIG,
      get index() { return index; },
    };
    live = instance;
    return instance;
  }

  PH.quoteRotate = {
    mount: mount,
    destroy: destroy,
    dotsHtml: dotsHtml,
    config: CONFIG,
    current: function () { return live; },
  };
})();
