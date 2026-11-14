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
})();
