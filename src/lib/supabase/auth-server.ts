import { getAdminJwtSecret } from '@/lib/admin/sessionSecret';
import 'server-only';
import { cookies, headers } from 'next/headers';
import { jwtVerify } from 'jose';
import { isStripeOperator } from '@/lib/admin/access';
import { supabaseAdmin } from './server';

const getSecretKey = () => new TextEncoder().encode(getAdminJwtSecret());

interface AdminJwtPayload {
  id: string;
  email: string;
  role: string;
  isActive: boolean;
}

/**
 * Get the current admin session from cookies/headers
 * Returns null if not authenticated
 */
export async function getAdminSession(): Promise<{ email: string; userId: string } | null> {
  try {
    const cookieStore = await cookies();
    const token = cookieStore.get('admin_token')?.value || (await headers()).get('authorization')?.replace(/^Bearer /i, '');

    if (!token) {
      return null;
    }

    const { payload } = await jwtVerify(token, getSecretKey());
    const decoded = payload as Partial<AdminJwtPayload>;

    if (!decoded.id || !decoded.email || decoded.isActive !== true) {
      return null;
    }

    if (isStripeOperator(decoded.email)) {
      const { data, error } = await supabaseAdmin.from('admin_roles').select('id')
        .eq('id', decoded.id).eq('email', decoded.email.toLowerCase()).eq('is_active', true)
        .eq('role', 'REGULAR_ADMIN').maybeSingle();
      if (error || !data) return null;
    }

    return {
      email: decoded.email,
      userId: decoded.id,
    };
  } catch (error) {
    console.error('Error getting admin session:', error);
    return null;
  }
}

/**
 * Verify admin authentication
 * Throws error if not authenticated (for use in server components)
 */
export async function requireAdmin(): Promise<{ email: string; userId: string }> {
  const session = await getAdminSession();
  
  if (!session) {
    throw new Error('Unauthorized');
  }
  
  return session;
}
