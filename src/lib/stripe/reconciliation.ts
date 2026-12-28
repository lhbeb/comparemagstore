import 'server-only';
import { createHash, randomUUID } from 'node:crypto';
import Stripe from 'stripe';
import { supabaseAdmin } from '@/lib/supabase/server';
import { getStripeConfig, getStripeConfigCandidates } from '@/lib/supabase/payment-settings';
import { STRIPE_WEBHOOK_API_VERSION } from './webhook-events.mjs';
import {
  confirmStripePayment, findStripeOrderForPayment, inspectSavedStripeOrder,
  STRIPE_ORDER_FLOWS, type StripeOrder,
} from './paymentConfirmation';

export interface HistoryPosition { cursor: string | null; sweep_before: number }

export function nextStripeCheckAt(order: StripeOrder, status: string, checkingNotification: boolean, now = Date.now()) {
  if (status === 'paid' && !checkingNotification) {
    // History scans must not keep postponing a paid order's pending email retry.
    return order.status === 'paid' ? undefined : new Date(now).toISOString();
  }
  const age = now - new Date(order.created_at || now).getTime();
  const delay = checkingNotification || status === 'paid' ? 60000 : age < 3600000 ? 60000 : age < 86400000 ? 300000 : 1800000;
  return new Date(now + delay).toISOString();
}

// Checkpoint after each inspected item so a timeout resumes rather than restarting a large page.
export async function scanStripeHistory(
  position: HistoryPosition,
  operations: {
    list: (position: HistoryPosition) => Promise<{ data: Stripe.PaymentIntent[]; has_more: boolean }>;
    inspect: (payment: Stripe.PaymentIntent) => Promise<void>;
    checkpoint: (position: HistoryPosition, completed: boolean) => Promise<void>;
    shouldContinue: () => boolean;
    now: () => number;
  },
) {
  const page = await operations.list(position);
  for (const payment of page.data) {
    if (!operations.shouldContinue()) return;
    if (payment.status === 'succeeded') await operations.inspect(payment);
    position = { ...position, cursor: payment.id };
    await operations.checkpoint(position, false);
  }
  if (!page.has_more) {
    await operations.checkpoint({ cursor: null, sweep_before: Math.floor(operations.now() / 1000) - 1 }, true);
  }
}

export async function runStripeReconciliation() {
  const config = await getStripeConfig();
  if (!config.secretKey) throw new Error('Stripe is not configured');
  const stripe = new Stripe(config.secretKey, {
    apiVersion: STRIPE_WEBHOOK_API_VERSION as any,
    timeout: 8000,
    maxNetworkRetries: 1,
  });
  const stripeClients = [stripe];
  for (const candidate of await getStripeConfigCandidates()) {
    if (candidate.secretKey !== config.secretKey) {
      stripeClients.push(new Stripe(candidate.secretKey, {
        apiVersion: STRIPE_WEBHOOK_API_VERSION as any,
        timeout: 8000,
        maxNetworkRetries: 1,
      }));
    }
  }
  const scope = createHash('sha256').update(config.publishableKey || config.secretKey).digest('hex');
  const token = randomUUID();
  const { data: claims, error: claimError } = await supabaseAdmin.rpc('claim_stripe_reconciliation_run', {
    p_scope: scope, p_token: token,
  });
  if (claimError) throw new Error('Stripe reconciliation migration is missing or the database is unavailable');
  const state = claims?.[0];
  if (!state) return { skipped: true, reason: 'Another reconciliation is running' };

  const started = Date.now();
  const deadline = started + 40000;
  const stats = { checked: 0, paid: 0, pending: 0, needsReview: 0, errors: 0, historyInspected: 0, notificationsPending: 0 };
  let fatalError: string | null = null;

  const recordCheck = async (order: StripeOrder, result: { status: string; reason?: string; notificationSent?: boolean }, checkingNotification = false) => {
    stats.checked++;
    if (result.status === 'paid') {
      stats.paid++;
      if (!result.notificationSent) stats.notificationsPending++;
    } else if (result.status === 'mismatch') stats.needsReview++;
    else stats.pending++;
    const nextCheck = nextStripeCheckAt(order, result.status, checkingNotification);
    const { error } = await supabaseAdmin.from('orders').update({
      stripe_last_checked_at: new Date().toISOString(),
      ...(nextCheck ? { stripe_next_check_at: nextCheck } : {}),
      stripe_reconciliation_error: result.reason || null,
    }).eq('id', order.id).in('checkout_flow', STRIPE_ORDER_FLOWS);
    if (error) throw new Error('Could not save the Stripe order check');
  };

  const checkOrders = async (paidNotifications: boolean) => {
      const phaseDeadline = Math.min(deadline, Date.now() + 10000);
      let query = supabaseAdmin.from('orders').select('*').in('checkout_flow', STRIPE_ORDER_FLOWS)
        .lte('stripe_next_check_at', new Date().toISOString());
      query = paidNotifications
        ? query.eq('status', 'paid').or('stripe_payment_notification_status.is.null,stripe_payment_notification_status.neq.sent')
        : query.or('status.is.null,status.neq.paid');
      const { data: orders, error } = await query.order('stripe_next_check_at').order('id').limit(20);
      if (error) throw new Error('Could not read Stripe orders awaiting reconciliation');
      for (const order of (orders || []) as StripeOrder[]) {
        if (Date.now() >= phaseDeadline) break;
        try {
          let inspection;
          let lastError: unknown;
          for (const stripeClient of stripeClients) {
            try {
              inspection = await inspectSavedStripeOrder(stripeClient, order, paidNotifications);
              break;
            } catch (error) {
              lastError = error;
            }
          }
          if (!inspection) throw lastError || new Error('Stripe lookup failed');
          await recordCheck(order, inspection, paidNotifications);
        } catch {
          stats.errors++;
          await recordCheck(order, { status: 'pending', reason: 'Stripe lookup or confirmation failed; scheduled for retry' }, paidNotifications);
        }
      }
  };

  try {
    await checkOrders(false);

    const historyDeadline = Math.min(deadline - 10000, Date.now() + 15000);
    if (Date.now() < historyDeadline) await scanStripeHistory({ cursor: state.cursor, sweep_before: Number(state.sweep_before) }, {
      list: (position) => stripe.paymentIntents.list({
        limit: 25, created: { lte: position.sweep_before },
        ...(position.cursor ? { starting_after: position.cursor } : {}),
      }),
      inspect: async (payment) => {
        stats.historyInspected++;
        const match = await findStripeOrderForPayment(stripe, payment);
        if (!match) return;
        const result = await confirmStripePayment(match.order, payment, match.session, undefined, { notify: false });
        await recordCheck(match.order, result);
      },
      checkpoint: async (position, completed) => {
        const { data, error } = await supabaseAdmin.from('stripe_reconciliation_state').update({
          ...position, ...(completed ? { last_sweep_completed_at: new Date().toISOString() } : {}),
        }).eq('scope', scope).eq('lease_token', token).select('scope').maybeSingle();
        if (error || !data) throw new Error('Could not checkpoint Stripe reconciliation');
      },
      shouldContinue: () => Date.now() < historyDeadline,
      now: Date.now,
    });
    // Payment persistence and history checkpoints happen before potentially slow SMTP work.
    if (Date.now() < deadline) await checkOrders(true);
  } catch (error) {
    fatalError = error instanceof Error ? error.message : 'Stripe reconciliation failed';
  } finally {
    const { error } = await supabaseAdmin.from('stripe_reconciliation_state').update({
      lease_token: null, lease_until: null, last_error: fatalError,
      ...(!fatalError ? { last_success_at: new Date().toISOString() } : {}),
      stats,
    }).eq('scope', scope).eq('lease_token', token);
    if (error && !fatalError) fatalError = 'Could not release the Stripe reconciliation lease';
  }
  if (fatalError) throw new Error(fatalError);
  return { skipped: false, ...stats };
}
