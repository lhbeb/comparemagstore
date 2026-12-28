import 'server-only';
import { cookies } from 'next/headers';
import * as jose from 'jose';
import { createHash } from 'node:crypto';
import { getAdminJwtSecret } from '@/lib/admin/sessionSecret';

interface SessionData {
  orderId: string;
  productSlug: string;
  createdAt: number;
}

const SESSION_COOKIE_NAME = 'comparemag_checkout_session';
const SESSION_MAX_AGE = 60 * 60; // 1 hour

/**
 * Derive the exact 256-bit key required by JWE A256GCM from the configured
 * server secret. Supabase service-role tokens are longer than 32 bytes.
 */
function getSessionSecret(): Uint8Array {
  return createHash('sha256').update(getAdminJwtSecret(), 'utf8').digest();
}

/**
 * Get the current session data from the HTTP-only cookie
 * Returns null if no session exists or if decryption fails
 */
export async function getSession(): Promise<SessionData | null> {
  try {
    const cookieStore = await cookies();
    const sessionCookie = cookieStore.get(SESSION_COOKIE_NAME)?.value;
    
    if (!sessionCookie) {
      return null;
    }

    // Decrypt the JWT
    const secret = getSessionSecret();
    const { payload } = await jose.jwtDecrypt(sessionCookie, secret);
    
    return payload as unknown as SessionData;
  } catch (error) {
    console.error('[Session] Failed to decrypt session:', error);
    return null;
  }
}

/**
 * Set session data in an encrypted HTTP-only cookie
 */
export async function setSession(data: SessionData): Promise<void> {
  try {
    const secret = getSessionSecret();
    const jwt = await new jose.EncryptJWT({ ...data })
      .setProtectedHeader({ alg: 'dir', enc: 'A256GCM' })
      .setIssuedAt()
      .setExpirationTime('1h')
      .encrypt(secret);

    const cookieStore = await cookies();
    cookieStore.set(SESSION_COOKIE_NAME, jwt, {
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      sameSite: 'lax',
      maxAge: SESSION_MAX_AGE,
      path: '/',
    });
  } catch (error) {
    console.error('[Session] Failed to encrypt and set session:', error);
    throw new Error('Failed to create session');
  }
}

/**
 * Clear the session cookie
 */
export async function clearSession(): Promise<void> {
  const cookieStore = await cookies();
  cookieStore.delete(SESSION_COOKIE_NAME);
}
