/* Web Push (RFC 8291 aes128gcm + RFC 8292 VAPID) on Web Crypto only.
   No Node built-ins and no npm runtime dependencies, so this runs unchanged in
   a Cloudflare Worker, in workerd, and in Node 20+ for the tests. */

const encoder = new TextEncoder();

export function b64uEncode(input) {
  const bytes = input instanceof Uint8Array ? input : new Uint8Array(input);
  let binary = '';
  for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

export function b64uDecode(value) {
  const normalised = String(value || '').replace(/-/g, '+').replace(/_/g, '/');
  const padded = normalised + '='.repeat((4 - (normalised.length % 4)) % 4);
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

function concat() {
  const parts = Array.prototype.slice.call(arguments);
  const total = parts.reduce(function (sum, part) { return sum + part.length; }, 0);
  const out = new Uint8Array(total);
  let offset = 0;
  parts.forEach(function (part) { out.set(part, offset); offset += part.length; });
  return out;
}

async function hkdf(ikm, salt, info, length) {
  const key = await crypto.subtle.importKey('raw', ikm, 'HKDF', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits(
    { name: 'HKDF', hash: 'SHA-256', salt: salt, info: info },
    key,
    length * 8
  );
  return new Uint8Array(bits);
}

/* VAPID private keys are the raw 32-byte P-256 scalar and the public key is the
   uncompressed 65-byte point, exactly what `web-push generate-vapid-keys` prints. */
async function vapidSigningKey(privateKeyB64u, publicKeyB64u) {
  const publicKey = b64uDecode(publicKeyB64u);
  if (publicKey.length !== 65 || publicKey[0] !== 4) {
    throw new Error('VAPID public key must be an uncompressed P-256 point.');
  }
  const jwk = {
    kty: 'EC',
    crv: 'P-256',
    d: String(privateKeyB64u),
    x: b64uEncode(publicKey.slice(1, 33)),
    y: b64uEncode(publicKey.slice(33, 65)),
  };
  return crypto.subtle.importKey('jwk', jwk, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign']);
}

export async function vapidAuthorization(endpoint, privateKeyB64u, publicKeyB64u, subject, nowMs) {
  const now = Math.floor((nowMs || Date.now()) / 1000);
  const header = b64uEncode(encoder.encode(JSON.stringify({ typ: 'JWT', alg: 'ES256' })));
  const claims = b64uEncode(encoder.encode(JSON.stringify({
    aud: new URL(endpoint).origin,
    exp: now + 12 * 60 * 60,
    sub: subject || 'mailto:hello@polyhex.app',
  })));
  const key = await vapidSigningKey(privateKeyB64u, publicKeyB64u);
  const signature = await crypto.subtle.sign(
    { name: 'ECDSA', hash: 'SHA-256' },
    key,
    encoder.encode(header + '.' + claims)
  );
  return 'vapid t=' + header + '.' + claims + '.' + b64uEncode(signature) + ', k=' + publicKeyB64u;
}

/** aes128gcm single record, as required by every push service. */
export async function encryptPayload(payload, p256dhB64u, authB64u) {
  const uaPublic = b64uDecode(p256dhB64u);
  const authSecret = b64uDecode(authB64u);
  if (uaPublic.length !== 65) throw new Error('Subscription p256dh must be 65 bytes.');
  if (authSecret.length !== 16) throw new Error('Subscription auth secret must be 16 bytes.');

  const ephemeral = await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']);
  const asPublic = new Uint8Array(await crypto.subtle.exportKey('raw', ephemeral.publicKey));
  const uaKey = await crypto.subtle.importKey('raw', uaPublic, { name: 'ECDH', namedCurve: 'P-256' }, false, []);
  const sharedSecret = new Uint8Array(await crypto.subtle.deriveBits(
    { name: 'ECDH', public: uaKey },
    ephemeral.privateKey,
    256
  ));

  const salt = crypto.getRandomValues(new Uint8Array(16));
  const keyInfo = concat(encoder.encode('WebPush: info\0'), uaPublic, asPublic);
  const prk = await hkdf(sharedSecret, authSecret, keyInfo, 32);
  const contentKey = await hkdf(prk, salt, encoder.encode('Content-Encoding: aes128gcm\0'), 16);
  const nonce = await hkdf(prk, salt, encoder.encode('Content-Encoding: nonce\0'), 12);

  const plaintext = concat(encoder.encode(payload), new Uint8Array([2]));
  const aesKey = await crypto.subtle.importKey('raw', contentKey, 'AES-GCM', false, ['encrypt']);
  const ciphertext = new Uint8Array(await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv: nonce, tagLength: 128 },
    aesKey,
    plaintext
  ));

  const header = new Uint8Array(16 + 4 + 1 + 65);
  header.set(salt, 0);
  new DataView(header.buffer).setUint32(16, 4096);
  header[20] = 65;
  header.set(asPublic, 21);
  return concat(header, ciphertext);
}

/**
 * Sends one notification. Returns the push service status; `gone` means the
 * subscription is dead and should be deleted (404/410).
 */
export async function sendWebPush(subscription, payload, config, nowMs) {
  if (!subscription || !subscription.endpoint || !subscription.keys) {
    return { ok: false, status: 0, gone: true, error: 'invalid-subscription' };
  }
  const body = await encryptPayload(JSON.stringify(payload), subscription.keys.p256dh, subscription.keys.auth);
  const authorization = await vapidAuthorization(
    subscription.endpoint,
    config.privateKey,
    config.publicKey,
    config.subject,
    nowMs
  );
  const response = await fetch(subscription.endpoint, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/octet-stream',
      'Content-Encoding': 'aes128gcm',
      'TTL': '86400',
      'Urgency': 'normal',
      'Authorization': authorization,
    },
    body: body,
  });
  return {
    ok: response.ok,
    status: response.status,
    gone: response.status === 404 || response.status === 410,
  };
}
