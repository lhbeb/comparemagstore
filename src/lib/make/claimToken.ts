import 'server-only';
import crypto from 'node:crypto';

export function createMakeClaimToken() {
  // Match the hosted-checkout plugin contract: 32 bytes encoded as 64
  // lowercase hex characters, which is also the format Make validates.
  return crypto.randomBytes(32).toString('hex');
}

export function hashMakeClaimToken(token: string) {
  return crypto.createHash('sha256').update(token).digest('hex');
}

export function verifyMakeClaimToken(token: string, claim?: { hash?: string; expiresAt?: string }) {
  if (typeof token !== 'string' || !claim?.hash || !claim.expiresAt) return false;
  const expires = new Date(claim.expiresAt).getTime();
  if (!Number.isFinite(expires) || expires < Date.now()) return false;
  const actualBuffer = Buffer.from(hashMakeClaimToken(token));
  const expectedBuffer = Buffer.from(claim.hash);
  return actualBuffer.length === expectedBuffer.length && crypto.timingSafeEqual(actualBuffer, expectedBuffer);
}
