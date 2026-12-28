import { NextRequest } from 'next/server';
import { handleStripeChecker } from '@/lib/stripe/adminChecker';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest) {
  return handleStripeChecker(request);
}
