import { timingSafeEqual } from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
import { runStripeReconciliation } from '@/lib/stripe/reconciliation';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';
export const maxDuration = 60;

export async function GET(request: NextRequest) {
  const secret = process.env.CRON_SECRET;
  if (!secret) return NextResponse.json({ error: 'Reconciliation is not configured' }, { status: 503 });
  const actual = Buffer.from(request.headers.get('authorization') || '');
  const expected = Buffer.from(`Bearer ${secret}`);
  if (actual.length !== expected.length || !timingSafeEqual(actual, expected)) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  try {
    return NextResponse.json(await runStripeReconciliation(), { headers: { 'Cache-Control': 'no-store' } });
  } catch (error) {
    console.error('[Stripe Reconciliation]', error instanceof Error ? error.message : 'Job failed');
    return NextResponse.json({ error: 'Stripe reconciliation did not complete; it will resume on the next run' }, { status: 500 });
  }
}

export const POST = GET;
