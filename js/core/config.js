/* PolyHex build configuration.
   Everything here is public and safe to commit. The VAPID private key never
   belongs in this folder — it is a Cloudflare secret on the push Worker. */
(function () {
  'use strict';
  const existing = window.PH_CONFIG || {};
  window.PH_CONFIG = Object.assign({}, existing);
  window.PH_CONFIG.push = Object.assign(
    { endpoint: '', publicKey: '' },
    existing.push || {}
  );
  /* Quote carousel timings, in milliseconds. The card hands these to CSS too,
     so the progress fill and the slide always share one source. */
  window.PH_CONFIG.quote = Object.assign(
    { interval: 5000, slide: 600 },
    existing.quote || {}
  );
})();
