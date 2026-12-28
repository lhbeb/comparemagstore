import 'server-only';
import { supabaseAdmin } from '@/lib/supabase/server';

export async function claimStripeWebhookEvent(eventId: string, eventType: string, database = supabaseAdmin): Promise<boolean> {
  const { data, error } = await database.rpc('claim_stripe_webhook_event', {
    p_event_id: eventId,
    p_event_type: eventType,
  });
  if (error) throw new Error('Could not claim the Stripe webhook event');
  const claimed = Array.isArray(data) ? data[0] : data;
  if (claimed === true) return true;
  if (claimed !== false) throw new Error('Stripe webhook claim returned an invalid result');
  const { data: event, error: readError } = await database.from('stripe_webhook_events')
    .select('status').eq('event_id', eventId).maybeSingle();
  if (readError) throw new Error('Could not read the Stripe webhook event');
  if (event?.status === 'processed') return false;
  // A concurrent worker can still fail. Acknowledge only durable completion.
  throw new Error('Stripe webhook is still processing; retry delivery');
}

export async function finishStripeWebhookEvent(
  eventId: string, status: 'processed' | 'failed', error?: string, database = supabaseAdmin,
) {
  const { error: saveError } = await database.rpc('finish_stripe_webhook_event', {
    p_event_id: eventId,
    p_status: status,
    p_error: error?.slice(0, 500) || null,
  });
  if (saveError) throw new Error('Could not finish the Stripe webhook event');
}
