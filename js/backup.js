// Backup-Datei: AES-256-GCM, Schlüssel per PBKDF2 aus dem Passwort.
import { validateData } from './logic.js';
const ITER = 600000;
const b64 = (u8) => { let s = ''; for (const b of u8) s += String.fromCharCode(b); return btoa(s); };
const unb64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

async function key(pw, salt, iterations) {
  const base = await crypto.subtle.importKey('raw', new TextEncoder().encode(pw.normalize('NFC')), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations }, base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}

export async function encrypt(data, pw) {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await key(pw, salt, ITER), new TextEncoder().encode(JSON.stringify(data)));
  return JSON.stringify({ app: 'daily-win', format: 1, iterations: ITER, salt: b64(salt), iv: b64(iv), data: b64(new Uint8Array(ct)) });
}

export async function decrypt(text, pw) {
  let f, salt, iv, data;
  try {
    f = JSON.parse(text);
    if (f.app !== 'daily-win') throw 0;
    salt = unb64(f.salt); iv = unb64(f.iv); data = unb64(f.data);
  } catch { throw new Error('Das ist keine Backup-Datei dieser App.'); }
  if (f.format !== 1) throw new Error('Das Backup stammt aus einer neueren App-Version. Bitte aktualisiere zuerst die App.');
  if (!Number.isInteger(f.iterations) || f.iterations < 1 || f.iterations > 5e6) throw new Error('Die Backup-Datei ist beschädigt.');
  let plain;
  try { plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv }, await key(pw, salt, f.iterations), data); }
  catch { throw new Error('Passwort falsch oder Datei beschädigt.'); }
  return validateData(JSON.parse(new TextDecoder().decode(plain)));
}
