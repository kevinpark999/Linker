import { createCipheriv, createDecipheriv, createHmac, randomBytes } from 'node:crypto';

const lifetime = 5 * 60 * 1000;
const key = (secret, scope) => createHmac('sha256', secret).update(scope).digest();

export function sealStudyPreparation(value, context, secret, scope) {
  const nonce = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key(secret, scope), nonce);
  cipher.setAAD(context);
  const body = Buffer.concat([cipher.update(JSON.stringify({...value, expires: Date.now() + lifetime})), cipher.final()]);
  return Buffer.concat([nonce, cipher.getAuthTag(), body]).toString('base64url');
}

export function readStudyPreparation(token, context, secret, scope) {
  if (!secret || typeof token !== 'string' || token.length > 50000 || !/^[\w-]+$/u.test(token)) return null;
  try {
    const bytes = Buffer.from(token, 'base64url');
    const decipher = createDecipheriv('aes-256-gcm', key(secret, scope), bytes.subarray(0, 12));
    decipher.setAAD(context);
    decipher.setAuthTag(bytes.subarray(12, 28));
    const value = JSON.parse(Buffer.concat([decipher.update(bytes.subarray(28)), decipher.final()]));
    return Number.isSafeInteger(value.expires) && value.expires > Date.now() ? value : null;
  } catch { return null; }
}
