'use client';

import Link from 'next/link';
import CheckoutShippingStep from '@/app/checkout/CheckoutShippingStep';
import { useCheckoutForm } from '@/app/checkout/useCheckoutForm';
import type { Product } from '@/types/product';

export default function SquareCheckoutPreview({ product }: { product: Product }) {
  const form = useCheckoutForm(product);
  const exitPreview = () => window.location.assign('/admin/products');
  const unavailableInPreview = async (): Promise<never> => {
    throw new Error('Payment is disabled in checkout preview.');
  };

  return (
    <>
      <div className="flex items-center justify-between gap-4 bg-slate-100 px-6 py-3 text-sm">
        <span>Square checkout preview · Payment is disabled</span>
        <Link href="/admin/products" className="underline">Back to products</Link>
      </div>
      <CheckoutShippingStep
        preview
        cartItem={{ product, quantity: 1, addedAt: '' }}
        sellerName={null}
        form={form}
        isSendingEmail={false}
        isRedirecting={false}
        checkoutError=""
        onSubmit={event => event.preventDefault()}
        onPaypalBeforePayment={unavailableInPreview}
        onPaypalApiBeforePayment={unavailableInPreview}
        onClearCart={exitPreview}
        onDismissCheckoutError={() => {}}
      />
    </>
  );
}
