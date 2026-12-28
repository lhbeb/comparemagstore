import { Metadata } from 'next';
import { notFound, permanentRedirect } from 'next/navigation';
import { getProductsBySeller, getSellerByUsername } from '@/lib/supabase/sellers';
import SellerPageClient from './SellerPageClient';

interface Props {
  params: Promise<{ username: string }>;
}

export const dynamic = 'force-dynamic';

/** The public seller profile is CompareMag's own store profile. Other seller records are not public. */
const PUBLIC_SELLER_USERNAME = 'comparemag';

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { username } = await params;
  const seller = username.toLowerCase() === PUBLIC_SELLER_USERNAME ? await getSellerByUsername(PUBLIC_SELLER_USERNAME) : null;

  if (!seller) {
    return {
      title: 'Seller Not Found | CompareMag',
      description: 'The requested seller profile could not be found.',
    };
  }

  return {
    title: `${seller.name} | Store Profile`,
    description: seller.bio || `Shop products from ${seller.name} on CompareMag.`,
    openGraph: {
      title: `${seller.name} - CompareMag`,
      description: seller.bio || `CompareMag store profile, listings, and customer reviews.`,
      images: seller.avatarUrl ? [{ url: seller.avatarUrl }] : [],
    },
  };
}

export default async function SellerPage({ params }: Props) {
  const { username } = await params;
  if (username.toLowerCase() !== PUBLIC_SELLER_USERNAME) {
    permanentRedirect(`/sellers/${PUBLIC_SELLER_USERNAME}`);
  }

  const seller = await getSellerByUsername(PUBLIC_SELLER_USERNAME);
  if (!seller) {
    notFound();
  }

  const products = await getProductsBySeller(seller.id);
  return <SellerPageClient seller={seller} initialProducts={products} />;
}
