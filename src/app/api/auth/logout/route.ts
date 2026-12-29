import { NextResponse } from 'next/server';
import {
  buildClearSessionCookieHeader,
  verifyAuthOrigin,
} from '@/lib/ai/auth';

const NO_STORE_HEADERS = { 'Cache-Control': 'no-store' } as const;

export async function POST(req: Request) {
  const originCheck = verifyAuthOrigin(req);
  if (!originCheck.ok) {
    return NextResponse.json(
      {
        code: 'FORBIDDEN_ORIGIN',
        message: originCheck.reason ?? 'Cross-origin logout request blocked.',
      },
      { status: 403, headers: NO_STORE_HEADERS },
    );
  }

  return NextResponse.json(
    {
      ok: true,
      authenticated: false,
    },
    {
      status: 200,
      headers: {
        ...NO_STORE_HEADERS,
        'Set-Cookie': buildClearSessionCookieHeader(req),
      },
    },
  );
}
