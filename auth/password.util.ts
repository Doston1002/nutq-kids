/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import crypto from 'crypto';

const SCRYPT_KEYLEN = 64;

export function hashPassword(plainPassword: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const salt = crypto.randomBytes(16).toString('hex');
    crypto.scrypt(plainPassword, salt, SCRYPT_KEYLEN, (err, derivedKey) => {
      if (err) {
        reject(err);
        return;
      }
      resolve(`scrypt$${salt}$${derivedKey.toString('hex')}`);
    });
  });
}

export function verifyPassword(plainPassword: string, storedHash: string): Promise<boolean> {
  return new Promise((resolve) => {
    if (!storedHash || typeof storedHash !== 'string' || !plainPassword || typeof plainPassword !== 'string') {
      resolve(false);
      return;
    }

    const parts = storedHash.split('$');
    if (parts.length !== 3 || parts[0] !== 'scrypt') {
      resolve(false);
      return;
    }

    const [, salt, hexKey] = parts;
    if (!salt || !hexKey) {
      resolve(false);
      return;
    }

    crypto.scrypt(plainPassword, salt, SCRYPT_KEYLEN, (err, derivedKey) => {
      if (err) {
        resolve(false);
        return;
      }
      try {
        const expectedBuf = Buffer.from(hexKey, 'hex');
        if (expectedBuf.length !== derivedKey.length) {
          resolve(false);
          return;
        }
        resolve(crypto.timingSafeEqual(expectedBuf, derivedKey));
      } catch {
        resolve(false);
      }
    });
  });
}
