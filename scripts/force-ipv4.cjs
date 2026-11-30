/* Node preload for installs on this machine.
   The system resolver stalls on some lookups, so registry hosts are answered
   from a pinned IPv4 list (TLS still validates registry.npmjs.org) and every
   other lookup is forced to IPv4.
   Example: NODE_OPTIONS="--require ./scripts/force-ipv4.cjs" npm install */
'use strict';
const dns = require('dns');

const HOSTS = {
  'registry.npmjs.org': [
    '104.16.8.34', '104.16.3.34', '104.16.7.34',
    '104.16.11.34', '104.16.1.34', '104.16.6.34',
  ],
};

const originalLookup = dns.lookup;

function pinned(hostname) {
  return Object.prototype.hasOwnProperty.call(HOSTS, String(hostname).toLowerCase())
    ? HOSTS[String(hostname).toLowerCase()]
    : null;
}

dns.lookup = function lookup(hostname, options, callback) {
  let opts = options;
  if (typeof opts === 'function') {
    callback = opts;
    opts = {};
  } else if (typeof opts === 'number') {
    opts = { family: opts };
  }
  opts = opts || {};
  const addresses = pinned(hostname);
  if (addresses && (opts.family === undefined || opts.family === 4 || opts.family === 0)) {
    if (opts.all) {
      process.nextTick(() => callback(null, addresses.map((address) => ({ address, family: 4 }))));
    } else {
      process.nextTick(() => callback(null, addresses[0], 4));
    }
    return {};
  }
  return originalLookup.call(dns, hostname, Object.assign({}, opts, { family: 4 }), callback);
};

if (dns.promises && typeof dns.promises.lookup === 'function') {
  const originalPromiseLookup = dns.promises.lookup.bind(dns.promises);
  dns.promises.lookup = function lookup(hostname, options) {
    const opts = options || {};
    const addresses = pinned(hostname);
    if (addresses && (opts.family === undefined || opts.family === 4 || opts.family === 0)) {
      if (opts.all) return Promise.resolve(addresses.map((address) => ({ address, family: 4 })));
      return Promise.resolve({ address: addresses[0], family: 4 });
    }
    return originalPromiseLookup(hostname, Object.assign({}, opts, { family: 4 }));
  };
}
