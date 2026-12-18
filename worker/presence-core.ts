/**
 * Office presence, the pure part: MAC addresses, keyed hashes, daily salts, codes. No D1, no Hono.
 * The routes are in worker/presence.ts, the data kept and how to switch it off in docs/presence.md.
 *
 * Hash scheme (the contract with the Orange Pi, docs/presence.md):
 *   key        = hex(HMAC-SHA256(PRESENCE_SECRET, "room310-presence:mac-key:v1"))   (GET /api/presence/targets `key`)
 *   mac_hmac   = hex(HMAC-SHA256(key as UTF-8 text, "aa:bb:cc:dd:ee:ff"))           (what the worker stores)
 *   salt       = first 32 hex of HMAC-SHA256(PRESENCE_SECRET, "room310-presence:salt:" + Rome date)
 *   wire hash  = hex(SHA-256(salt + ":" + mac_hmac))                                (targets `hashes`, report `seen`)
 * The worker never holds a MAC: it keeps mac_hmac only. The Pi gets `key`, hashes every MAC it sees the same way
 * and reports only the wire hashes that match an enrolled laptop.
 */
import { sha256Hex } from './db';

const encoder = new TextEncoder();

function toHex(bytes: ArrayBuffer): string {
  return Array.from(new Uint8Array(bytes), (byte) => byte.toString(16).padStart(2, '0')).join('');
}

/** HMAC-SHA256 as lower-case hex; key and message are UTF-8 text. */
export async function hmacHex(key: string, message: string): Promise<string> {
  const imported = await crypto.subtle.importKey('raw', encoder.encode(key), { name: 'HMAC', hash: 'SHA-256' }, false, [
    'sign'
  ]);
  return toHex(await crypto.subtle.sign('HMAC', imported, encoder.encode(message)));
}

/** A worker secret shorter than this counts as missing (a typo, not a secret). */
export const MIN_SECRET_LENGTH = 16;

export function usableSecret(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const secret = raw.trim();
  return secret.length >= MIN_SECRET_LENGTH ? secret : null;
}

/** The key the Pi hashes MAC addresses with (hex text; used as the UTF-8 HMAC key). */
export function macKey(secret: string): Promise<string> {
  return hmacHex(secret, 'room310-presence:mac-key:v1');
}

export async function dailySalt(secret: string, romeDate: string): Promise<string> {
  return (await hmacHex(secret, `room310-presence:salt:${romeDate}`)).slice(0, 32);
}

/** What the worker stores for a laptop. `mac` must be normalised. */
export function macHmac(key: string, mac: string): Promise<string> {
  return hmacHex(key, mac);
}

/** What travels between the Pi and the worker for a stored mac_hmac on one day. */
export function wireHash(salt: string, storedHmac: string): Promise<string> {
  return sha256Hex(`${salt}:${storedHmac}`);
}

/** The bearer token of a Pi pairing: derived, so it is never stored; only its SHA-256 is. */
export async function deriveToken(secret: string, pairId: string): Promise<string> {
  return `rp_${await hmacHex(secret, `room310-presence:pi-token:${pairId}`)}`;
}

export interface MacResult {
  mac: string;
  /** Set when the address looks like a private (random) one: it may change, so it can stop matching. */
  localAdmin: boolean;
}

/**
 * "AA-BB-CC-DD-EE-FF", "aa:bb:cc:dd:ee:ff", "aabb.ccdd.eeff" and "aabbccddeeff" all give "aa:bb:cc:dd:ee:ff".
 * Null for anything else, and for addresses no laptop has: all zeros, broadcast, group (multicast) addresses.
 */
export function normaliseMac(raw: unknown): MacResult | null {
  if (typeof raw !== 'string') return null;
  const compact = raw.trim().toLowerCase().replace(/[:.\-\s]/g, '');
  if (!/^[0-9a-f]{12}$/.test(compact)) return null;
  const first = parseInt(compact.slice(0, 2), 16);
  if (first & 1) return null; // group address: never a laptop (this also rules out ff:ff:ff:ff:ff:ff)
  if (/^0{12}$/.test(compact)) return null;
  const mac = compact.match(/.{2}/g)!.join(':');
  return { mac, localAdmin: (first & 2) !== 0 };
}

/** "..:ee:ff": enough for a person to tell their laptops apart, not enough to find it. */
export function macTail(mac: string): string {
  return `..:${mac.slice(-5)}`;
}

/** No 0/O/1/I: the code is read from a phone screen and typed on a laptop. */
export const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

export function generateCode(length = 6, random: (n: number) => Uint8Array = (n) => crypto.getRandomValues(new Uint8Array(n))): string {
  let code = '';
  // Rejection sampling: 256 is not a multiple of the alphabet size, so skip the biased top of the byte range.
  const limit = 256 - (256 % CODE_ALPHABET.length);
  while (code.length < length) {
    for (const byte of random(length * 2)) {
      if (byte >= limit) continue;
      code += CODE_ALPHABET[byte % CODE_ALPHABET.length];
      if (code.length === length) break;
    }
  }
  return code;
}

/** "ab c-d2e3f" equals "ABCD2E". Letters that the alphabet leaves out stay (they never match). */
export function normaliseCode(raw: unknown): string {
  return typeof raw === 'string' ? raw.trim().toUpperCase().replace(/[\s-]/g, '') : '';
}

/** A short free-text name, one line, no control characters; '' when nothing is left. */
export function cleanText(raw: unknown, max: number): string {
  if (typeof raw !== 'string') return '';
  // eslint-disable-next-line no-control-regex
  return raw.replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
}

/** The address part of "192.0.2.5/24", or null when it is not a plain IPv4 address. */
export function ipv4Of(cidr: string): string | null {
  const ip = cidr.split('/')[0];
  const parts = ip.split('.');
  if (parts.length !== 4) return null;
  return parts.every((part) => /^\d{1,3}$/.test(part) && Number(part) <= 255) ? parts.map(Number).join('.') : null;
}
