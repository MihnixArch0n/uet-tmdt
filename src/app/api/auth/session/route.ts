import { connection, NextResponse } from 'next/server';
import { verifyAiSessionRequest } from '@/lib/ai/auth';

export function handleAiSessionGet(req: Request): Response {
  const session = verifyAiSessionRequest(req);
  return NextResponse.json(session, {
    status: 200,
    headers: { 'Cache-Control': 'no-store' },
  });
}

export async function GET(req: Request): Promise<Response> {
  await connection();
  return handleAiSessionGet(req);
}
