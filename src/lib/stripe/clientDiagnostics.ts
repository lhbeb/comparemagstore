type CheckoutStage = 'configuration' | 'element_load' | 'shipping_refresh' | 'confirmation';

// Report the step that failed, without collecting addresses, card fields, or
// Checkout client secrets. A caught SDK error otherwise never reaches the
// global error logger and looks indistinguishable from an abandoned checkout.
export function stripeCheckoutDiagnostic(stage: CheckoutStage, error: unknown, sessionId?: string) {
  if (typeof window === 'undefined') return;
  const detail = error && typeof error === 'object' ? error as Record<string, unknown> : {};
  const message = String(detail.message || 'Secure checkout could not complete this step.')
    .replace(/\b(?:[pr]k|sk)_(?:live|test)_[A-Za-z0-9_]+\b/g, '[redacted key]')
    .replace(/\b(?:cs|pi|seti)_[A-Za-z0-9_]*_secret_[A-Za-z0-9_]+\b/g, '[redacted secret]')
    .replace(/\b[^\s@]+@[^\s@]+\.[^\s@]+\b/g, '[redacted email]')
    .replace(/\b(?:\d[ -]?){13,19}\b/g, '[redacted number]')
    .slice(0, 1000);
  const code = typeof detail.code === 'string' && /^[a-zA-Z0-9_]{1,100}$/.test(detail.code) ? detail.code : null;
  void fetch('/api/log-error', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    keepalive: true,
    body: JSON.stringify({
      type: 'stripe_checkout',
      context: `stripe_checkout:${stage}`,
      message,
      route: window.location.pathname,
      url: `${window.location.origin}${window.location.pathname}`,
      extra: {
        stage, code,
        sessionId: sessionId && /^cs_(?:live|test)_[A-Za-z0-9]+$/.test(sessionId) ? sessionId : null,
      },
    }),
  }).catch(() => { /* Diagnostics must never interrupt payment or retries. */ });
}
