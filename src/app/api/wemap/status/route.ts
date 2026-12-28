import { connection, NextResponse } from 'next/server';
import { isServerWeMapEnabled } from '@/lib/wemap/server/proxyConfig';

export function handleWeMapStatusGet() {
  return NextResponse.json(
    { enabled: isServerWeMapEnabled() },
    { headers: { 'Cache-Control': 'no-store' } },
  );
}

export async function GET() {
  await connection();
  return handleWeMapStatusGet();
}
