import 'server-only';
import { NextRequest } from 'next/server';
import { jwtVerify } from 'jose';
import { getAdminJwtSecret } from '@/lib/admin/sessionSecret';

const SUPER_ADMIN_EMAILS = new Set(['elmahboubimehdi@gmail.com', 'matrix01mehdi@gmail.com']);

export async function getStripeKeyHistoryAdmin(request: NextRequest) {
  const { shouldBypassAuth } = await import('@/lib/supabase/auth');
  if (shouldBypassAuth()) return { email: 'dev@localhost' };
  const token = request.cookies.get('admin_token')?.value || request.headers.get('authorization')?.replace(/^Bearer /i, '');
  if (!token) return null;
  try {
    const { payload } = await jwtVerify(token, new TextEncoder().encode(getAdminJwtSecret()));
    const email = String(payload.email || '').trim().toLowerCase();
    const role = String(payload.role || '').trim().toUpperCase().replace(/-/g, '_');
    if (payload.isActive !== true || (role !== 'SUPER_ADMIN' && !SUPER_ADMIN_EMAILS.has(email))) return null;
    return { email };
  } catch {
    return null;
  }
}
