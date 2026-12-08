const crypto = require('crypto');

const ALGORITHM = 'aes-256-gcm';
const IV_LENGTH = 12; // Standard GCM IV length

// Derive a 32-byte AES-256 key from a secret string
function deriveKey(secret) {
  return crypto.createHash('sha256').update(String(secret)).digest();
}

// ─── Key management ────────────────────────────────────────────────────────
// PRIMARY key encrypts all NEW data. It should be a dedicated ENCRYPTION_KEY,
// independent of JWT_SECRET. We keep JWT_SECRET + the old hardcoded default as
// *legacy decrypt-only* keys so data written before a dedicated key was set
// (e.g. existing encrypted journals) can still be read and transparently
// re-encrypted under the primary key on next save.
const PRIMARY_SECRET =
  process.env.ENCRYPTION_KEY ||
  process.env.JWT_SECRET ||
  'zen-wellness-secret-key-32bytes!';

const LEGACY_SECRETS = [
  process.env.JWT_SECRET,
  'zen-wellness-secret-key-32bytes!',
].filter(Boolean);

const PRIMARY_KEY = deriveKey(PRIMARY_SECRET);

// Ordered, de-duplicated list of keys to try when decrypting (primary first).
const DECRYPT_KEYS = (() => {
  const keys = [PRIMARY_KEY, ...LEGACY_SECRETS.map(deriveKey)];
  const seen = new Set();
  return keys.filter((k) => {
    const hex = k.toString('hex');
    if (seen.has(hex)) return false;
    seen.add(hex);
    return true;
  });
})();

const ENCRYPTED_FORMAT = /^[0-9a-f]{24}:[0-9a-f]{32}:[0-9a-f]+$/i;

/**
 * Encrypt plain text using AES-256-GCM with the primary key.
 * @param {string} text
 * @returns {string} iv:authTag:encryptedText (in hex)
 */
function encrypt(text) {
  if (!text || typeof text !== 'string') return text;

  // Already in encrypted format — leave as-is (idempotent).
  if (ENCRYPTED_FORMAT.test(text)) return text;

  const iv = crypto.randomBytes(IV_LENGTH);
  const cipher = crypto.createCipheriv(ALGORITHM, PRIMARY_KEY, iv);

  let encrypted = cipher.update(text, 'utf8', 'hex');
  encrypted += cipher.final('hex');

  const authTag = cipher.getAuthTag().toString('hex');
  return `${iv.toString('hex')}:${authTag}:${encrypted}`;
}

/**
 * Decrypt ciphertext using AES-256-GCM, trying the primary key then any
 * legacy keys. Returns the original string unchanged if it is not in the
 * encrypted format or cannot be decrypted with any known key.
 * @param {string} ciphertext
 * @returns {string} decrypted plain text (or original text if unencrypted)
 */
function decrypt(ciphertext) {
  if (!ciphertext || typeof ciphertext !== 'string') return ciphertext;

  const parts = ciphertext.split(':');
  if (parts.length !== 3) {
    // Not our format — legacy plaintext, return as-is.
    return ciphertext;
  }

  const [ivHex, authTagHex, encryptedHex] = parts;
  const iv = Buffer.from(ivHex, 'hex');
  const authTag = Buffer.from(authTagHex, 'hex');

  if (iv.length !== IV_LENGTH || authTag.length !== 16) {
    return ciphertext;
  }

  for (const key of DECRYPT_KEYS) {
    try {
      const decipher = crypto.createDecipheriv(ALGORITHM, key, iv);
      decipher.setAuthTag(authTag);
      let decrypted = decipher.update(encryptedHex, 'hex', 'utf8');
      decrypted += decipher.final('utf8');
      return decrypted;
    } catch (_) {
      // Wrong key (GCM auth failed) — try the next one.
    }
  }

  // No key worked — return original rather than throwing.
  return ciphertext;
}

module.exports = { encrypt, decrypt };
