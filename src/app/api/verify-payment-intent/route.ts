import { NextRequest, NextResponse } from 'next/server';

export const dynamic = 'force-dynamic';

export async function POST(request: NextRequest) {
  return NextResponse.json(
    { error: 'This legacy payment verification path is disabled. Restart checkout to receive a secure session.' },
    { status: 410, headers: { 'Cache-Control': 'no-store' } },
  );
}
