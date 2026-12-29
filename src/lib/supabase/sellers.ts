import 'server-only';
import { supabaseAdmin } from './server';
import type { Seller } from '@/types/seller';
import type { Review } from '@/types/product';
import { filterPublicReviews, transformProduct } from './products';
import { toCompareMagProductImageUrl } from '@/lib/productImageUrls';
import { isCompareMagOutdoorProduct } from '@/config/categories';

function isOutdoorReview(review: Review): boolean {
  const productReference = String(review.productTitle || review.productSlug || '').toLowerCase();
  return Boolean(productReference) && /patio|outdoor|garden|deck|porch|sectional|sofa|loveseat|dining|bistro|lounge|chaise|adirondack|fire[\s-]?pit|fire[\s-]?table|umbrella|parasol|cantilever|canopy|gazebo|pergola|cushion|cover|planter|ottoman|wicker|rattan|teak|acacia|furniture/.test(productReference);
}

type ListingRef = { title: string; slug: string };

function normalizeTitle(value: unknown): string {
  return String(value || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
}

/** Store-level reviews are shown only when they refer to a product the store actually lists. */
function reviewsForListedProducts(reviews: Review[] | undefined, listings: ListingRef[]): Review[] {
  return (reviews || []).filter((review) => {
    const slug = String(review.productSlug || '');
    if (slug && listings.some((listing) => listing.slug === slug)) return true;
    const title = normalizeTitle(review.productTitle);
    if (title.length < 12) return false;
    return listings.some((listing) => {
      const listed = normalizeTitle(listing.title);
      return listed.startsWith(title) || title.startsWith(listed);
    });
  });
}

// Transform Supabase row to Seller type
export function transformSeller(row: any): Seller {
  const bioContactEmail = String(row.bio || '').match(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i)?.[0];
  const contactEmail = [row.contact_email, bioContactEmail]
    .map((value) => String(value || '').trim())
    .find((value) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value));

  return {
    id: row.id,
    name: row.name,
    username: row.username,
    bio: row.bio || '',
    contactEmail,
    avatarUrl: typeof row.avatar_url === 'string' ? toCompareMagProductImageUrl(row.avatar_url) : '',
    location: row.location || '',
    memberSince: row.member_since || '',
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    nativeReviews: filterPublicReviews(row.reviews).filter(isOutdoorReview),
  };
}

/**
 * Fetch all reviews from a seller's products and compute aggregate stats.
 * Returns reviews array, averageRating, and totalReviews.
 */
async function getSellerReviews(sellerId: string): Promise<{
  reviews: Review[];
  averageRating: number;
  totalReviews: number;
  listings: ListingRef[];
}> {
  try {
    const { data, error } = await supabaseAdmin
      .from('products')
      .select('title, brand, category, slug, reviews, rating, review_count, meta')
      .eq('seller_id', sellerId);

    if (error || !data) {
      return { reviews: [], averageRating: 0, totalReviews: 0, listings: [] };
    }

    // Collect all reviews from all products
    const allReviews: Review[] = [];
    const listings: ListingRef[] = [];
    for (const product of data) {
      // Only published outdoor furniture listings count toward the store's reviews.
      if (!isCompareMagOutdoorProduct(product) || product.meta?.published === false) continue;
      listings.push({ title: String(product.title || ''), slug: String(product.slug || '') });
      const productReviews = filterPublicReviews(product.reviews);
      allReviews.push(...productReviews);
    }

    // Sort by date (newest first)
    allReviews.sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());

    // Compute average rating
    const totalReviews = allReviews.length;
    const averageRating = totalReviews > 0
      ? Math.round((allReviews.reduce((sum, r) => sum + r.rating, 0) / totalReviews) * 10) / 10
      : 0;

    return { reviews: allReviews, averageRating, totalReviews, listings };
  } catch {
    return { reviews: [], averageRating: 0, totalReviews: 0, listings: [] };
  }
}

export async function getHomeReviewsFeed(limit: number = 6): Promise<{
  reviews: Review[];
  averageRating: number;
  totalReviews: number;
}> {
  try {
    const { data: productRows, error } = await supabaseAdmin
      .from('products')
      .select('slug,title,reviews,meta')
      .order('created_at', { ascending: false });

    if (error) throw error;

    const productReviews = (productRows || [])
      .map((row) => transformProduct(row))
      .filter((product) => product.published !== false && isCompareMagOutdoorProduct(product))
      .flatMap((product) =>
        (Array.isArray(product.reviews) ? product.reviews : []).map((review) => ({
          ...review,
          productTitle: review.productTitle || product.title,
          productSlug: review.productSlug || product.slug,
        })),
      );

    const allReviews = productReviews.filter(
      (review): review is Review & { productTitle: string; productSlug: string } =>
        Boolean(
          review &&
          review.id &&
          review.author &&
          review.content &&
          typeof review.rating === 'number',
        ),
    );

    const totalReviews = allReviews.length;
    const averageRating = totalReviews > 0
      ? Math.round((allReviews.reduce((sum, review) => sum + review.rating, 0) / totalReviews) * 10) / 10
      : 0;

    return {
      reviews: [...allReviews]
        .sort((a, b) => {
          const aTime = Date.parse(a.date || '');
          const bTime = Date.parse(b.date || '');
          if (Number.isFinite(aTime) && Number.isFinite(bTime) && bTime !== aTime) {
            return bTime - aTime;
          }
          return a.id.localeCompare(b.id);
        })
        .slice(0, limit),
      averageRating,
      totalReviews,
    };
  } catch (error) {
    console.error('Error loading home reviews feed:', error);
    return { reviews: [], averageRating: 0, totalReviews: 0 };
  }
}


/**
 * Get all sellers
 */
export async function getSellers(): Promise<Seller[]> {
  try {
    const { data, error } = await supabaseAdmin
      .from('sellers')
      .select('*')
      .order('created_at', { ascending: false });

    if (error) {
      console.error('Error fetching sellers:', error);
      return [];
    }

    return (data || []).map(transformSeller);
  } catch (error) {
    console.error('Error loading sellers:', error);
    return [];
  }
}

/**
 * Get a single seller by ID
 */
export async function getSellerById(id: string): Promise<Seller | null> {
  try {
    const { data, error } = await supabaseAdmin
      .from('sellers')
      .select('*')
      .eq('id', id)
      .single();

    if (error) {
      if (error.code !== 'PGRST116') {
        console.error(`Error fetching seller ${id}:`, error);
      }
      return null;
    }

    if (!data) return null;
    const seller = transformSeller(data);
    const reviewData = await getSellerReviews(seller.id);
    
    // Merge native and aggregated reviews
    const allReviews = [...reviewsForListedProducts(seller.nativeReviews, reviewData.listings), ...reviewData.reviews];
    allReviews.sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());
    
    const combinedTotalReviews = allReviews.length;
    const combinedAverageRating = combinedTotalReviews > 0
      ? Math.round((allReviews.reduce((sum, r) => sum + r.rating, 0) / combinedTotalReviews) * 10) / 10
      : 0;

    return { 
      ...seller, 
      reviews: allReviews, 
      averageRating: combinedAverageRating, 
      totalReviews: combinedTotalReviews 
    };
  } catch (error) {
    console.error(`Error loading seller ${id}:`, error);
    return null;
  }
}

/**
 * Get a single seller by username (for public profile pages)
 */
export async function getSellerByUsername(username: string): Promise<Seller | null> {
  try {
    const { data, error } = await supabaseAdmin
      .from('sellers')
      .select('*')
      .eq('username', username)
      .single();

    if (error) {
      if (error.code !== 'PGRST116') {
        console.error(`Error fetching seller by username ${username}:`, error);
      }
      return null;
    }

    if (!data) return null;
    const seller = transformSeller(data);
    const reviewData = await getSellerReviews(seller.id);

    // Merge native and aggregated reviews
    const allReviews = [...reviewsForListedProducts(seller.nativeReviews, reviewData.listings), ...reviewData.reviews];
    allReviews.sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());
    
    const combinedTotalReviews = allReviews.length;
    const combinedAverageRating = combinedTotalReviews > 0
      ? Math.round((allReviews.reduce((sum, r) => sum + r.rating, 0) / combinedTotalReviews) * 10) / 10
      : 0;

    return { 
      ...seller, 
      reviews: allReviews, 
      averageRating: combinedAverageRating, 
      totalReviews: combinedTotalReviews 
    };
  } catch (error) {
    console.error(`Error loading seller by username ${username}:`, error);
    return null;
  }
}

/** Load seller-stored reviews explicitly associated with one product. */
export async function getSellerReviewsForProduct(
  sellerId: string,
  productSlug: string,
  productTitle: string,
): Promise<Review[]> {
  const { data: sellerRow, error } = await supabaseAdmin
    .from('sellers')
    .select('reviews')
    .eq('id', sellerId)
    .single();

  if (error) throw new Error(`Failed to fetch seller reviews: ${error.message}`);
  if (!sellerRow) return [];

  const normalize = (value: string) => value.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
  const titleKey = normalize(productTitle);

  return filterPublicReviews(sellerRow.reviews).filter((review) =>
    review.productSlug === productSlug ||
    (Boolean(review.productTitle) && normalize(review.productTitle!) === titleKey),
  );
}


/**
 * Get published products for a seller
 */
export async function getProductsBySeller(sellerId: string) {
  try {
    const { data, error } = await supabaseAdmin
      .from('products')
      .select('*')
      .eq('seller_id', sellerId)
      .order('created_at', { ascending: false });

    if (error) {
      console.error('Error fetching products by seller:', error);
      return [];
    }

    // Only return published products, mapped to proper Product interfaces
    return (data || [])
      .map((row: any) => transformProduct(row))
      .filter((p: any) => p.published !== false && isCompareMagOutdoorProduct(p));
  } catch (error) {
    console.error('Error loading products by seller:', error);
    return [];
  }
}

/**
 * Create a new seller
 */
export async function createSeller(sellerData: {
  name: string;
  username: string;
  bio?: string;
  avatar_url?: string;
  location?: string;
  member_since?: string;
  nativeReviews?: Review[];
}): Promise<Seller | null> {
  try {
    const { data, error } = await supabaseAdmin
      .from('sellers')
      .insert({
        name: sellerData.name,
        username: sellerData.username.toLowerCase().trim(),
        bio: sellerData.bio || '',
        avatar_url: sellerData.avatar_url || '',
        location: sellerData.location || '',
        member_since: sellerData.member_since || '',
        reviews: sellerData.nativeReviews || [],
      })
      .select()
      .single();

    if (error) {
      console.error('Error creating seller:', error);
      return null;
    }

    return transformSeller(data);
  } catch (error) {
    console.error('Error creating seller:', error);
    return null;
  }
}

/**
 * Update a seller by ID
 */
export async function updateSeller(
  id: string,
  updates: {
    name?: string;
    username?: string;
    bio?: string;
    avatar_url?: string;
    location?: string;
    member_since?: string;
    nativeReviews?: Review[];
  }
): Promise<Seller | null> {
  try {
    const updateData: any = { updated_at: new Date().toISOString() };

    if (updates.name !== undefined) updateData.name = updates.name;
    if (updates.username !== undefined) updateData.username = updates.username.toLowerCase().trim();
    if (updates.bio !== undefined) updateData.bio = updates.bio;
    if (updates.avatar_url !== undefined) updateData.avatar_url = updates.avatar_url;
    if (updates.location !== undefined) updateData.location = updates.location;
    if (updates.member_since !== undefined) updateData.member_since = updates.member_since;
    if (updates.nativeReviews !== undefined) updateData.reviews = updates.nativeReviews;

    const { data, error } = await supabaseAdmin
      .from('sellers')
      .update(updateData)
      .eq('id', id)
      .select()
      .single();

    if (error) {
      console.error('Error updating seller:', error);
      return null;
    }

    return transformSeller(data);
  } catch (error) {
    console.error('Error updating seller:', error);
    return null;
  }
}

/**
 * Delete a seller by ID
 */
export async function deleteSeller(id: string): Promise<boolean> {
  try {
    const { error } = await supabaseAdmin
      .from('sellers')
      .delete()
      .eq('id', id);

    if (error) {
      console.error('Error deleting seller:', error);
      return false;
    }

    return true;
  } catch (error) {
    console.error('Error deleting seller:', error);
    return false;
  }
}
