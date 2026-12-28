import 'server-only';
import { savedHostedDelivery } from '@/lib/stripe/hostedCheckout';
import { hostedPaymentReference } from '@/lib/stripe/hostedReference';
import { makeBrowserReturnUrl } from './browserReturn';

export function usesCompareMagMakeCheckout(origin: string, config: { mode: string; publishableKey: string; secretKey: string; isActive: boolean }) {
  return ['https://comparemag.com', 'https://www.comparemag.com'].includes(origin)
    && config.isActive
    && ((config.mode === 'test' && config.publishableKey.startsWith('pk_test_') && /^(sk|rk)_test_/.test(config.secretKey))
      || (config.mode === 'live' && config.publishableKey.startsWith('pk_live_') && /^(sk|rk)_live_/.test(config.secretKey)));
}

export function hostedCheckoutForm(order: {
  id: string;
  product_price: number | string;
  full_order_data: unknown;
  created_at?: string | null;
}, product: { category: string; currency?: string }) {
  const delivery = savedHostedDelivery(order.full_order_data);
  const cents = Math.round(Number(order.product_price) * 100);
  const currency = (product.currency || 'USD').toLowerCase();
  if (!delivery || !Number.isSafeInteger(cents) || cents < 1 || currency !== 'usd') {
    throw new Error('The saved delivery or order amount is invalid.');
  }
  const reference = hostedPaymentReference(order.id);
  const customerName = delivery.shipping.name.trim();
  const parsedOrderDate = order.created_at ? new Date(order.created_at) : new Date();
  const orderDate = Number.isNaN(parsedOrderDate.getTime()) ? new Date() : parsedOrderDate;
  const dateLabel = `${String(orderDate.getUTCDate()).padStart(2, '0')}/${orderDate.toLocaleString('en-US', { month: 'short', timeZone: 'UTC' })}`;
  const serviceLabel = `${customerName} - Invoice`;
  const address = delivery.shipping.address;
  const form = new URLSearchParams({
    mode: 'payment',
    'branding_settings[display_name]': 'INVOICE',
    success_url: makeBrowserReturnUrl('success'),
    cancel_url: makeBrowserReturnUrl('cancel'),
    client_reference_id: reference,
    customer_email: delivery.email,
    'line_items[0][price_data][currency]': currency,
    'line_items[0][price_data][unit_amount]': String(cents),
    'line_items[0][price_data][product_data][name]': serviceLabel,
    'line_items[0][price_data][product_data][description]': `Invoice ${reference} · ${dateLabel}`,
    'line_items[0][quantity]': '1',
    'metadata[payment_reference]': reference,
    'metadata[order_id]': order.id,
    'metadata[invoice_ref]': reference,
    'metadata[customer_name]': customerName,
    'metadata[order_date]': dateLabel,
    'payment_intent_data[description]': serviceLabel,
    'payment_intent_data[metadata][payment_reference]': reference,
    'payment_intent_data[metadata][order_id]': order.id,
    'payment_intent_data[metadata][invoice_ref]': reference,
    'payment_intent_data[metadata][customer_name]': customerName,
    'payment_intent_data[metadata][order_date]': dateLabel,
    'payment_intent_data[shipping][name]': delivery.shipping.name,
    'payment_intent_data[shipping][address][line1]': address.line1,
    'payment_intent_data[shipping][address][city]': address.city,
    'payment_intent_data[shipping][address][country]': address.country,
    'payment_intent_data[shipping][address][postal_code]': address.postal_code,
  });
  if (address.line2) form.set('payment_intent_data[shipping][address][line2]', address.line2);
  if (address.state) form.set('payment_intent_data[shipping][address][state]', address.state);
  return { form: form.toString(), cents, currency };
}
