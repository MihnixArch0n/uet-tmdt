import { NextResponse } from 'next/server';
import { isServerWeMapEnabled } from '@/lib/wemap/server/proxyConfig';

export async function GET() {
  return NextResponse.json(
    { enabled: isServerWeMapEnabled() },
    { headers: { 'Cache-Control': 'no-store' } },
  );
}
