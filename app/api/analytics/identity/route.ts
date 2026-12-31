import { NextResponse } from 'next/server';
import { analyticsDistinctId } from '@/lib/analytics/privacy';
import { getAuthenticatedUser } from '@/lib/my-insurance/auth';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const NO_STORE = { headers: { 'Cache-Control': 'no-store' } };

export async function GET() {
  try {
    const user = await getAuthenticatedUser();
    return NextResponse.json({ distinctId: analyticsDistinctId(user?.id) }, NO_STORE);
  } catch {
    return NextResponse.json({ distinctId: null }, NO_STORE);
  }
}
