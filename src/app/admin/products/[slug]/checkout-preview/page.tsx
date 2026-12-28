import { notFound } from 'next/navigation';
import { getAdminSession } from '@/lib/supabase/auth-server';
import { isStripeOperator } from '@/lib/admin/access';
import { getProductBySlug } from '@/lib/data';
import SquareCheckoutPreview from './SquareCheckoutPreview';

export default async function CheckoutPreview({ params }: { params: Promise<{ slug: string }> }) {
  const session = await getAdminSession();
  if (!session || isStripeOperator(session.email)) notFound();
  const { slug } = await params;
  const product = await getProductBySlug(slug, true);
  if (product?.checkoutFlow !== 'square-checkout') notFound();

  return <SquareCheckoutPreview product={product} />;
}
