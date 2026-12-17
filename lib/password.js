// Staff (coordinator) password hashing with scrypt and a random salt per password.
// Stored format: scrypt$N$r$p$<salt base64>$<hash base64>
// Admins don't have stored passwords: they log in with ADMIN_PASSWORD from .env.

const crypto = require('crypto');
const { promisify } = require('util');

const scrypt = promisify(crypto.scrypt);
const PARAMS = { N: 16384, r: 8, p: 1 };
const KEYLEN = 32;
const MAXMEM = 64 * 1024 * 1024;

const MIN_LENGTH = 8;
const MAX_LENGTH = 200;

async function hashPassword(password) {
  const salt = crypto.randomBytes(16);
  const key = await scrypt(String(password), salt, KEYLEN, { ...PARAMS, maxmem: MAXMEM });
  return ['scrypt', PARAMS.N, PARAMS.r, PARAMS.p, salt.toString('base64'), key.toString('base64')].join('$');
}

async function verifyPassword(password, stored) {
  if (typeof stored !== 'string' || !stored.startsWith('scrypt$')) return false;
  const [, N, r, p, saltB64, hashB64] = stored.split('$');
  const expected = Buffer.from(hashB64, 'base64');
  const key = await scrypt(String(password ?? ''), Buffer.from(saltB64, 'base64'), expected.length, {
    N: Number(N),
    r: Number(r),
    p: Number(p),
    maxmem: MAXMEM,
  });
  return key.length === expected.length && crypto.timingSafeEqual(key, expected);
}

// A hash of a random value, so logins for unknown users take as long as real ones
// (doesn't reveal which usernames exist).
let dummyHashPromise = null;
function dummyHash() {
  if (!dummyHashPromise) dummyHashPromise = hashPassword(crypto.randomBytes(16).toString('hex'));
  return dummyHashPromise;
}

// Returns an error message, or null if the password is acceptable.
function checkPasswordRules(password) {
  const s = String(password ?? '');
  if (s.length < MIN_LENGTH) return `Password must be at least ${MIN_LENGTH} characters`;
  if (s.length > MAX_LENGTH) return `Password must be at most ${MAX_LENGTH} characters`;
  return null;
}

// Readable random password (no look-alike characters such as 0/O, 1/l/I)
function generatePassword(length = 12) {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789';
  let out = '';
  for (let i = 0; i < length; i++) out += chars[crypto.randomInt(chars.length)];
  return out;
}

module.exports = { hashPassword, verifyPassword, dummyHash, checkPasswordRules, generatePassword, MIN_LENGTH };
