import { getAdminJwtSecret } from '@/lib/admin/sessionSecret';
import { NextRequest, NextResponse } from 'next/server';
import { jwtVerify } from 'jose';
import { adminHome, canAccessAdminPath, isRevokedAdmin, isStripeCheckerAdmin, isStripeOperator } from './access';

interface AdminClaims { id: string; email: string; role: string; isActive: boolean }

export async function checkStripeOperatorRequest(request: NextRequest, claims: AdminClaims) {
  const isStripeCheckerRequest = request.nextUrl.pathname === '/admin/stripe-checker' || request.nextUrl.pathname === '/api/admin/stripe-checker';
  if (isStripeCheckerRequest && !isStripeCheckerAdmin(claims.email)) {
    return request.nextUrl.pathname.startsWith('/api/')
      ? NextResponse.json({ error: 'Access denied' }, { status: 403 })
      : NextResponse.redirect(new URL(adminHome(claims.email), request.url));
  }
  if (!isStripeOperator(claims.email)) return null;
  const api = request.nextUrl.pathname.startsWith('/api/');
  if (!canAccessAdminPath(claims.email, request.nextUrl.pathname, request.method)) {
    return api
      ? NextResponse.json({ error: 'Access denied' }, { status: 403 })
      : NextResponse.redirect(new URL(adminHome(claims.email), request.url));
  }

  // Recheck this delegated account on every request, including existing signed sessions.
  const base = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  let active = false;
  if (base && key) {
    const url = new URL('/rest/v1/admin_roles', base);
    url.search = new URLSearchParams({
      select: 'id', id: `eq.${claims.id}`, email: `eq.${claims.email.toLowerCase()}`,
      role: 'eq.REGULAR_ADMIN', is_active: 'eq.true',
    }).toString();
    try {
      const response = await fetch(url, {
        headers: { apikey: key, Authorization: `Bearer ${key}` },
        cache: 'no-store', signal: AbortSignal.timeout(10000),
      });
      const data = response.ok ? await response.json() : null;
      active = Array.isArray(data) && data.length === 1;
    } catch { active = false; }
  }
  if (!active) {
    if (api) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    const response = NextResponse.redirect(new URL('/admin/login', request.url));
    for (const name of ['admin_token', 'admin_role', 'admin_email']) response.cookies.delete(name);
    return response;
  }
  if (!api && request.nextUrl.pathname === '/admin') {
    return NextResponse.redirect(new URL(adminHome(claims.email), request.url));
  }
  return null;
}

export async function authorizeAdminApi(request: NextRequest): Promise<NextResponse> {
  const pathname = request.nextUrl.pathname;
  if ((pathname === '/api/admin/login' && request.method === 'POST') ||
      (pathname === '/api/admin/logout' && request.method === 'POST') ||
      (pathname === '/api/admin/auth' && ['POST', 'DELETE'].includes(request.method))) {
    return NextResponse.next();
  }
  const token = request.cookies.get('admin_token')?.value || request.headers.get('authorization')?.replace(/^Bearer /i, '');
  const denied = () => NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  if (!token) return denied();
  try {
    const secret = new TextEncoder().encode(getAdminJwtSecret());
    const { payload } = await jwtVerify(token, secret, { algorithms: ['HS256'] });
    if (typeof payload.id !== 'string' || typeof payload.email !== 'string' || payload.isActive !== true ||
        !['REGULAR_ADMIN', 'SUPER_ADMIN', 'ADMIN'].includes(String(payload.role))) return denied();
    if (isRevokedAdmin(payload.email as string)) return denied();
    const restricted = await checkStripeOperatorRequest(request, payload as unknown as AdminClaims);
    const response = restricted || NextResponse.next();
    response.headers.set('Cache-Control', 'private, no-store');
    return response;
  } catch { return denied(); }
}
