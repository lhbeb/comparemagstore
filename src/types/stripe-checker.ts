export const STRIPE_TRANSACTION_FILTERS = [
  ['charge', 'Card charges'], ['payment', 'Other payments'], ['refund', 'Refunds'],
  ['refund_failure', 'Failed refunds'], ['payment_refund', 'Other payment refunds'],
  ['payment_failure_refund', 'Failed payment refunds'], ['payment_reversal', 'Payment reversals'], ['payout', 'Payouts'],
  ['payout_failure', 'Failed payouts'], ['payout_cancel', 'Canceled payouts'],
  ['stripe_fee', 'Stripe fees'], ['stripe_fx_fee', 'Currency conversion fees'],
  ['adjustment', 'Adjustments'], ['transfer', 'Transfers'], ['topup', 'Top-ups'],
] as const;

export interface StripeCheckerFilters {
  from: string;
  to: string;
  type: string;
  currency: string;
}

export interface StripeCheckerTransaction {
  id: string;
  created: number;
  availableOn: number;
  type: string;
  reportingCategory: string;
  description: string | null;
  currency: string;
  amount: number;
  fee: number;
  net: number;
  status: string;
  source: string | null;
  exchangeRate: number | null;
}

export interface StripeCheckerPayout {
  id: string;
  created: number;
  arrivalDate: number | null;
  status: string;
  currency: string;
  amount: number;
  method: string | null;
  type: string | null;
  description: string | null;
  failureCode: string | null;
  failureMessage: string | null;
}

export interface StripeCheckerPaymentAttempt {
  id: string;
  created: number;
  status: string;
  currency: string;
  amount: number;
  amountReceived: number;
  description: string | null;
  lastPaymentError: string | null;
  lastPaymentErrorCode: string | null;
  declineCode: string | null;
  paymentMethodType: string | null;
}

export interface StripeCheckerCheckoutSession {
  id: string;
  created: number;
  status: string;
  paymentStatus: string;
  currency: string | null;
  amountTotal: number | null;
  orderId: string | null;
  hasShipping: boolean;
  paymentIntentId: string | null;
}

export interface StripeCheckerSnapshot {
  fetchedAt: string;
  accountScope: string;
  mode: 'live' | 'test';
  configuredMode: string;
  account: {
    id: string;
    name: string;
    country: string;
    chargesEnabled: boolean;
    payoutsEnabled: boolean;
  } | null;
  balances: Array<{ currency: string; available: number; pending: number; reserved: number }>;
  transactions: { data: StripeCheckerTransaction[]; hasMore: boolean; nextCursor: string | null };
  payouts: { data: StripeCheckerPayout[]; hasMore: boolean; nextCursor: string | null };
  paymentAttempts: { data: StripeCheckerPaymentAttempt[]; hasMore: boolean; nextCursor: string | null };
  checkoutSessions: { data: StripeCheckerCheckoutSession[]; hasMore: boolean; nextCursor: string | null };
  warnings: string[];
}
