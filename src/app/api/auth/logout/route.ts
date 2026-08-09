import { NextResponse } from 'next/server';
import { SESSION_COOKIE_NAME } from '@/server/auth/session';

export async function POST(request: Request) {
  const response = NextResponse.redirect(new URL('/login', request.url), 303);
  response.cookies.set(SESSION_COOKIE_NAME, '', { path: '/', maxAge: 0 });
  return response;
}
