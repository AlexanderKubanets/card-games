import { createHash, randomBytes } from 'node:crypto';
import { parseCookie, stringifySetCookie } from 'cookie';

const cookieName = 'card_games_guest';
const tokenPattern = /^[A-Za-z0-9_-]{43}$/;

export function sessionToken(header: string | undefined): string | undefined {
  if (!header) return;
  const token = parseCookie(header)[cookieName];
  if (token && tokenPattern.test(token)) return token;
}

export function newSession(): string {
  return randomBytes(32).toString('base64url');
}

export function sessionHash(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

export function sessionCookie(token: string, secure: boolean): string {
  return stringifySetCookie({
    name: cookieName,
    value: token,
    path: '/',
    httpOnly: true,
    secure,
    sameSite: 'lax',
    maxAge: 365 * 24 * 60 * 60,
  });
}
