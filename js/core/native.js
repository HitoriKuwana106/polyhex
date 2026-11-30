/* PolyHex — Capacitor bridge.
   Everything here is optional: in a plain browser `Capacitor` is absent and the
   web fallbacks in push.js keep working. */
(function () {
  'use strict';
  const PH = (window.PH = window.PH || {});

  function cap() { return window.Capacitor || null; }
  function isNative() {
    const c = cap();
    return !!(c && typeof c.isNativePlatform === 'function' && c.isNativePlatform());
  }
  function platform() {
    const c = cap();
    if (c && typeof c.getPlatform === 'function') return c.getPlatform();
    return 'web';
  }
  function plugin(name) {
    const c = cap();
    if (!c || !c.Plugins || !c.Plugins[name]) return null;
    return c.Plugins[name];
  }

  async function localNotification(options) {
    const local = plugin('LocalNotifications');
    if (!local) return false;
    try {
      const permission = await local.checkPermissions();
      let granted = permission && permission.display === 'granted';
      if (!granted) {
        const asked = await local.requestPermissions();
        granted = asked && asked.display === 'granted';
      }
      if (!granted) return false;
      await local.schedule({
        notifications: [{
          id: options.id || Math.floor(Math.random() * 2147483647),
          title: options.title,
          body: options.body,
          schedule: options.at ? { at: new Date(options.at) } : undefined,
          smallIcon: 'ic_stat_icon_config_sample',
        }],
      });
      return true;
    } catch (e) { return false; }
  }

  async function getToken() {
    const push = plugin('PushNotifications');
    if (!push) return null;
    try {
      const permission = await push.requestPermissions();
      if (permission && permission.receive !== 'granted') return null;
      return await new Promise(function (resolve) {
        push.addListener('registration', function (token) { resolve(token && token.value); });
        push.addListener('registrationError', function () { resolve(null); });
        push.register();
      });
    } catch (e) { return null; }
  }

  /* Device folder on Android: pick once, keep the grant for good. */
  function saf() { return plugin('SafStorage'); }
  function safAvailable() { return isNative() && !!saf(); }
  async function safCall(method, options) {
    const handler = saf();
    if (!handler) throw new Error('This build cannot open a folder on the device.');
    return handler[method](options || {});
  }

  PH.native = {
    isNative: isNative,
    platform: platform,
    plugin: plugin,
    localNotification: localNotification,
    getToken: getToken,
    safAvailable: safAvailable,
    safCall: safCall,
  };
})();
