// Stripe's minor-unit rules differ from ISO defaults for a few currencies.
const ZERO_DECIMAL = new Set(['BIF', 'CLP', 'DJF', 'GNF', 'JPY', 'KMF', 'KRW', 'MGA', 'PYG', 'RWF', 'VND', 'VUV', 'XAF', 'XOF', 'XPF']);
const THREE_DECIMAL = new Set(['BHD', 'JOD', 'KWD', 'OMR', 'TND']);

export function formatStripeMoney(amount: number, currency: string): string {
  const code = currency.toUpperCase();
  const decimals = ZERO_DECIMAL.has(code) ? 0 : THREE_DECIMAL.has(code) ? 3 : 2;
  return new Intl.NumberFormat('en-US', {
    style: 'currency', currency: code, minimumFractionDigits: decimals, maximumFractionDigits: decimals,
  }).format(amount / 10 ** decimals);
}

export function formatStripeDate(timestamp: number, includeTime = false): string {
  return new Intl.DateTimeFormat('en-GB', {
    dateStyle: 'medium', ...(includeTime ? { timeStyle: 'short' as const } : {}), timeZone: 'UTC',
  }).format(new Date(timestamp * 1000));
}
