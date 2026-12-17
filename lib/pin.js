// PIN hashing with scrypt (built into Node, no extra dependency).
//
// Stored format:  scrypt$N$r$p$<salt base64>$<hash base64>
//            or:  scryptp$...   when a server-side pepper (PIN_PEPPER env var) was mixed in.
//
// Why a pepper: a 4-digit PIN has only 10,000 possibilities, so anyone holding the database
// file could brute-force a salted hash in minutes. With PIN_PEPPER set, the hashes can't be
// checked without that secret, which lives in the environment, not the database.
// Keep PIN_PEPPER safe: if it's lost, every peppered PIN must be reset.

const crypto = require('crypto');
const { promisify } = require('util');

const scrypt = promisify(crypto.scrypt);

const PARAMS = { N: 16384, r: 8, p: 1 }; // ~50ms per hash, 16 MB memory
const KEYLEN = 32;
const MAXMEM = 64 * 1024 * 1024;
const PEPPER = process.env.PIN_PEPPER || '';

function isHashed(stored) {
  return typeof stored === 'string' && /^scryptp?\$/.test(stored);
}

function isPeppered(stored) {
  return typeof stored === 'string' && stored.startsWith('scryptp$');
}

function pinInput(pin, usePepper) {
  const s = String(pin);
  return usePepper ? crypto.createHmac('sha256', PEPPER).update(s).digest() : Buffer.from(s);
}

async function hashPin(pin) {
  const usePepper = !!PEPPER;
  const salt = crypto.randomBytes(16);
  const key = await scrypt(pinInput(pin, usePepper), salt, KEYLEN, { ...PARAMS, maxmem: MAXMEM });
  return [
    usePepper ? 'scryptp' : 'scrypt',
    PARAMS.N,
    PARAMS.r,
    PARAMS.p,
    salt.toString('base64'),
    key.toString('base64'),
  ].join('$');
}

// Returns { ok, needsRehash }. needsRehash is true when the PIN was correct but is stored
// in an old form (plain text, different scrypt settings, or pepper added since) so the
// caller can store a fresh hash.
async function verifyPin(pin, stored) {
  const candidate = String(pin ?? '');

  if (!isHashed(stored)) {
    // Legacy plain-text PIN (e.g. inserted directly by dummy-data/setup.sh)
    const a = crypto.createHash('sha256').update(String(stored ?? '')).digest();
    const b = crypto.createHash('sha256').update(candidate).digest();
    const ok = stored != null && crypto.timingSafeEqual(a, b);
    return { ok, needsRehash: ok };
  }

  const [scheme, N, r, p, saltB64, hashB64] = stored.split('$');
  const usePepper = scheme === 'scryptp';
  if (usePepper && !PEPPER) {
    throw new Error('PIN was hashed with PIN_PEPPER, but PIN_PEPPER is not set');
  }

  const expected = Buffer.from(hashB64, 'base64');
  const key = await scrypt(pinInput(candidate, usePepper), Buffer.from(saltB64, 'base64'), expected.length, {
    N: Number(N),
    r: Number(r),
    p: Number(p),
    maxmem: MAXMEM,
  });
  const ok = key.length === expected.length && crypto.timingSafeEqual(key, expected);

  const outdated =
    usePepper !== !!PEPPER ||
    Number(N) !== PARAMS.N ||
    Number(r) !== PARAMS.r ||
    Number(p) !== PARAMS.p;

  return { ok, needsRehash: ok && outdated };
}

// Hash many PINs a few at a time (scrypt runs on libuv's thread pool, so this is ~4x faster
// than one by one).
async function hashPins(pins, concurrency = 4) {
  const out = new Array(pins.length);
  let next = 0;
  async function worker() {
    while (next < pins.length) {
      const i = next++;
      out[i] = await hashPin(pins[i]);
    }
  }
  await Promise.all(Array.from({ length: Math.min(concurrency, pins.length) }, worker));
  return out;
}

module.exports = { hashPin, hashPins, verifyPin, isHashed, isPeppered, hasPepper: () => !!PEPPER };
