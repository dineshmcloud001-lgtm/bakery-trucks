import { NextResponse, type NextRequest } from 'next/server';
import { createServerClient } from '@supabase/ssr';
import { supabaseUrl, supabasePublishableKey } from './lib/env';
import { isSalesmanEmail } from './lib/auth-core';

/**
 * Runs before every page (SPEC-v2 0.4):
 *  1. refreshes the Supabase session cookie, so a salesman stays logged in all day;
 *  2. quick redirects: not logged in → login; salesman → /s; admin → /admin.
 * This is NOT the security check. Pages, Server Actions and the SQL functions all
 * check the user and role again.
 */
export async function proxy(request: NextRequest) {
  let response = NextResponse.next({ request });

  const supabase = createServerClient(supabaseUrl(), supabasePublishableKey(), {
    cookies: {
      getAll: () => request.cookies.getAll(),
      setAll(cookiesToSet, headers) {
        for (const { name, value } of cookiesToSet) request.cookies.set(name, value);
        response = NextResponse.next({ request });
        for (const { name, value, options } of cookiesToSet) response.cookies.set(name, value, options);
        for (const [key, value] of Object.entries(headers)) response.headers.set(key, value);
      },
    },
  });

  // Verifies the JWT (and refreshes it if needed). Don't put code between client creation and this call.
  const { data } = await supabase.auth.getClaims();
  const claims = data?.claims;
  const loggedIn = !!claims?.sub;
  // Quick guess from the login email; the real role check reads `profiles` on the server.
  const home = isSalesmanEmail(claims?.email as string | undefined) ? '/s' : '/admin';

  const path = request.nextUrl.pathname;
  const go = (to: string) => {
    const r = NextResponse.redirect(new URL(to, request.url));
    for (const c of response.cookies.getAll()) r.cookies.set(c); // keep refreshed session cookies
    return r;
  };

  if (path === '/') return go(loggedIn ? home : '/login');
  // /login is always reachable: a session can be valid while the account is not
  // (e.g. salesman switched off), and redirecting it away would loop.
  if (path.startsWith('/admin')) {
    if (!loggedIn) return go('/login/admin');
    if (home === '/s') return go('/s');
  }
  if (path === '/s' || path.startsWith('/s/')) {
    if (!loggedIn) return go('/login');
    if (home === '/admin') return go('/admin');
  }
  return response;
}

export const config = {
  // Everything except static files, images and the PWA manifest/icons.
  matcher: ['/((?!_next/static|_next/image|favicon.ico|manifest.webmanifest|icons/|.*\\.(?:png|svg|jpg|ico)$).*)'],
};
