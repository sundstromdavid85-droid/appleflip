// Krypterar registreringen så att bara gruppens dator kan läsa den (relä-kanalen är öppen för alla).
// ECDH P-256 med engångsnyckel -> HKDF-SHA256 -> AES-256-GCM.
const enc = new TextEncoder();
const toB64 = buf => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const fromB64 = s => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0));
const EC = { name: 'ECDH', namedCurve: 'P-256' };

export async function seal(msg, publicKeyB64) {
  const pc = await crypto.subtle.importKey('spki', fromB64(publicKeyB64), EC, false, []);
  const eph = await crypto.subtle.generateKey(EC, true, ['deriveBits']);
  const secret = await crypto.subtle.deriveBits({ name: 'ECDH', public: pc }, eph.privateKey, 256);
  const hk = await crypto.subtle.importKey('raw', secret, 'HKDF', false, ['deriveKey']);
  const key = await crypto.subtle.deriveKey({ name: 'HKDF', hash: 'SHA-256', salt: new Uint8Array(0), info: enc.encode('appleflip-relay') }, hk, { name: 'AES-GCM', length: 256 }, false, ['encrypt']);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, enc.encode(JSON.stringify(msg)));
  return { v: 1, k: toB64(await crypto.subtle.exportKey('spki', eph.publicKey)), iv: toB64(iv), ct: toB64(ct) };
}
