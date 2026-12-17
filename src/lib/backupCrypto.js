'use strict';

const crypto = require('crypto');

const SCRYPT_PARAMS = Object.freeze({ N: 16384, r: 8, p: 1, keylen: 32 });
const ENVELOPE_VERSION = 1;

function deriveKeyScrypt(password, saltBuf) {
  return new Promise((resolve, reject) => {
    crypto.scrypt(
      String(password),
      saltBuf,
      SCRYPT_PARAMS.keylen,
      { N: SCRYPT_PARAMS.N, r: SCRYPT_PARAMS.r, p: SCRYPT_PARAMS.p },
      (err, derived) => {
        if (err) return reject(err);
        resolve(derived);
      }
    );
  });
}

async function encryptWithPassword(plainObj, password) {
  if (!password || String(password).length < 4) {
    throw new Error('Password must be at least 4 characters');
  }
  const salt = crypto.randomBytes(16);
  const iv = crypto.randomBytes(12);
  const key = await deriveKeyScrypt(password, salt);
  try {
    const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
    const plaintext = Buffer.from(JSON.stringify(plainObj), 'utf8');
    const ct = Buffer.concat([cipher.update(plaintext), cipher.final()]);
    const tag = cipher.getAuthTag();
    return {
      v: ENVELOPE_VERSION,
      app: 'PersiaSSH',
      kdf: 'scrypt',
      kdfParams: { N: SCRYPT_PARAMS.N, r: SCRYPT_PARAMS.r, p: SCRYPT_PARAMS.p },
      cipher: 'aes-256-gcm',
      salt: salt.toString('base64'),
      iv: iv.toString('base64'),
      tag: tag.toString('base64'),
      ct: ct.toString('base64'),
    };
  } finally {
    key.fill(0);
  }
}

async function decryptWithPassword(envelope, password) {
  if (!envelope || typeof envelope !== 'object' || envelope.v !== ENVELOPE_VERSION || !envelope.salt || !envelope.iv || !envelope.tag || !envelope.ct) {
    throw new Error('INVALID_BACKUP_ENVELOPE');
  }
  const salt = Buffer.from(envelope.salt, 'base64');
  const iv = Buffer.from(envelope.iv, 'base64');
  const tag = Buffer.from(envelope.tag, 'base64');
  const ct = Buffer.from(envelope.ct, 'base64');
  const params = envelope.kdfParams || SCRYPT_PARAMS;
  const key = await new Promise((resolve, reject) => {
    crypto.scrypt(
      String(password || ''),
      salt,
      32,
      { N: params.N || 16384, r: params.r || 8, p: params.p || 1 },
      (err, derived) => (err ? reject(err) : resolve(derived))
    );
  });
  try {
    const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
    decipher.setAuthTag(tag);
    const plain = Buffer.concat([decipher.update(ct), decipher.final()]).toString('utf8');
    return JSON.parse(plain);
  } catch (err) {
    const e = new Error('INVALID_BACKUP_PASSWORD');
    e.code = 'INVALID_BACKUP_PASSWORD';
    throw e;
  } finally {
    key.fill(0);
  }
}

module.exports = {
  SCRYPT_PARAMS,
  ENVELOPE_VERSION,
  deriveKeyScrypt,
  encryptWithPassword,
  decryptWithPassword,
};
