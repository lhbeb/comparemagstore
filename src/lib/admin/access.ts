export const STRIPE_CHECKER_ADMIN_EMAIL = 'mehdi@comparemag.com';
const REVOKED_ADMIN_EMAILS = new Set(['amine@comparemag.com']);
export const STRIPE_OPERATOR_PERMISSIONS = [
  'orders.view', 'orders.export', 'orders.retry_email',
  'products.view', 'settings.payment', 'settings.banner',
];

// No delegated Stripe operator account is currently enabled.
// Keep this predicate so existing route guards fail closed without granting
// the removed account access through a stale token or database row.
export function isStripeOperator(_email?: string | null): boolean {
  return false;
}

export function isRevokedAdmin(email?: string | null): boolean {
  return REVOKED_ADMIN_EMAILS.has(email?.trim().toLowerCase() || '');
}

export function isStripeCheckerAdmin(email?: string | null): boolean {
  return email?.trim().toLowerCase() === STRIPE_CHECKER_ADMIN_EMAIL;
}

export function canAccessAdminPath(email: string, pathname: string, method = 'GET'): boolean {
  if (pathname === '/admin/stripe-checker' || pathname === '/api/admin/stripe-checker') {
    return isStripeCheckerAdmin(email);
  }
  if (!isStripeOperator(email)) return true;
  if (method === 'GET' && [
    '/admin', '/admin/orders', '/admin/products', '/admin/payment-settings', '/admin/promo-banner',
    '/api/admin/orders', '/api/admin/orders/count', '/api/admin/orders/export',
    '/api/admin/products', '/api/admin/orders/retry-emails',
  ].includes(pathname)) return true;
  if (['GET', 'POST'].includes(method) && [
    '/api/admin/payment-settings', '/api/admin/site-settings/clearance-banner',
  ].includes(pathname)) return true;
  if (method === 'POST' && [
    '/api/admin/refresh', '/api/admin/logout', '/api/admin/orders/retry-emails',
  ].includes(pathname)) return true;
  return method === 'POST' && /^\/api\/admin\/orders\/[0-9a-f-]+\/retry-email$/i.test(pathname);
}

export function adminHome(email: string): string {
  return isStripeOperator(email) ? '/admin/orders' : '/admin/products';
}
