import { connection, NextResponse } from 'next/server';
import { verifyAiSessionRequest } from '@/lib/ai/auth';

export async function GET(req: Request) {
  await connection();
  const session = verifyAiSessionRequest(req);
  return NextResponse.json(session, {
    status: 200,
    headers: { 'Cache-Control': 'no-store' },
  });
}
