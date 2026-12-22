import { NextResponse, type NextRequest } from 'next/server';

/**
 * The content security policy: which scripts may run and whom the page may talk
 * to. If an attacker ever slipped a script into a page, the browser would refuse
 * it, because it lacks the random number that this visit's own scripts carry.
 */
export function proxy(request: NextRequest) {
  const nonce = Buffer.from(crypto.getRandomValues(new Uint8Array(16))).toString('base64');
  const isDevelopment = process.env.NODE_ENV === 'development';
  const policy = [
    "default-src 'self'",
    // Files from this site, and scripts in the page that carry the number.
    `script-src 'self' 'nonce-${nonce}'${isDevelopment ? " 'unsafe-eval'" : ''}`,
    // Charts and dialogs set styles while running. A style cannot run code.
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data:",
    `connect-src 'self'${isDevelopment ? ' ws:' : ''}`,
    "object-src 'none'",
    "base-uri 'none'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ].join('; ');

  // Next.js reads the number from here and puts it on the scripts it writes.
  const headers = new Headers(request.headers);
  headers.set('x-nonce', nonce);
  headers.set('Content-Security-Policy', policy);
  const response = NextResponse.next({ request: { headers } });
  response.headers.set('Content-Security-Policy', policy);
  return response;
}

export const config = {
  // Pages only: not the API, and not files that never change.
  matcher: ['/((?!api/|_next/static|_next/image|icon.svg|forgepay-sdk.tgz).*)'],
};
