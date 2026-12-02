import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { getToken } from "next-auth/jwt";
import { usesSecureCookies } from "@/lib/cookies";
import { canAccessAdmin, isProfileComplete } from "@/lib/roles";

// Routes that require an authenticated (club-member) session. Everything else —
// including the landing page `/` — is public and browsable without signing in.
const protectedRoutes = ["/onboarding", "/admin"];
const isProtectedRoute = (path: string) =>
  protectedRoutes.some((route) => path.startsWith(route));

const isDev = process.env.NODE_ENV === "development";

// Strict script policy: only scripts carrying this request's nonce (Next.js
// stamps it on its own tags) and what they load ('strict-dynamic') may run, so
// an injected <script> or inline handler is refused even if a bug ever lets
// markup through. Every page renders per request already, so the nonce costs
// no static caching. Styles stay 'unsafe-inline': the 8-bit UI sets inline
// style attributes everywhere, and CSS can't run code. GitHub is the OAuth
// redirect target of the sign-in form.
function contentSecurityPolicy(nonce: string): string {
  return [
    "default-src 'self'",
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${isDev ? " 'unsafe-eval'" : ""}`,
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob: https:",
    "font-src 'self' data:",
    `connect-src 'self'${isDev ? " ws: wss:" : ""}`,
    "worker-src 'self' blob:",
    "frame-src 'none'",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self' https://github.com",
    "frame-ancestors 'none'",
    ...(isDev ? [] : ["upgrade-insecure-requests"]),
  ].join("; ");
}

// pass the request on with a fresh nonce; Next.js reads it from the request's
// CSP header while rendering
function nextWithCsp(req: NextRequest): NextResponse {
  const nonce = btoa(crypto.randomUUID());
  const csp = contentSecurityPolicy(nonce);
  const headers = new Headers(req.headers);
  headers.set("x-nonce", nonce);
  headers.set("Content-Security-Policy", csp);
  const res = NextResponse.next({ request: { headers } });
  res.headers.set("Content-Security-Policy", csp);
  return res;
}

/**
 * Next.js 16 Proxy (replaces the deprecated middleware convention).
 *
 * Uses `getToken()` from next-auth/jwt instead of the `auth()` wrapper.
 * Why: `auth()` pulls in the full Prisma adapter which requires Node.js
 * `crypto` — that module is unavailable in the Edge Runtime that proxy
 * runs in. `getToken()` only decodes the JWT cookie via `jose` (Edge-safe).
 *
 * The JWT contains `id`, `role`, `status`, `usn`, `branch` and
 * `lcUsername` — set by the jwt callback in lib/auth.ts. (Never the GitHub
 * token: that stays encrypted in the DB.)
 */
export async function proxy(req: NextRequest) {
  // `getToken()` must read the session cookie with the same name + encryption
  // salt Auth.js used to write it. On HTTPS (Vercel) that's the `__Secure-`
  // prefixed cookie; getToken defaults to the bare HTTP name, so we must tell it
  // explicitly or the session reads as null and every member is bounced to
  // /login. The secret is resolved the same way lib/auth.ts resolves it
  // (AUTH_SECRET ?? NEXTAUTH_SECRET) so the two sides can never diverge.
  const token = await getToken({
    req,
    secret: process.env.AUTH_SECRET ?? process.env.NEXTAUTH_SECRET,
    secureCookie: usesSecureCookies(
      req.nextUrl.protocol,
      req.headers.get("x-forwarded-proto"),
    ),
  });
  const isLoggedIn = !!token;
  const path = req.nextUrl.pathname;

  // Let API auth routes, next internal routes, and public assets pass through
  if (
    path.startsWith("/api/auth") ||
    path.startsWith("/_next") ||
    path.includes("favicon.ico")
  ) {
    return NextResponse.next();
  }

  // Only the member-only areas require a session. The landing page and all other
  // public routes render for anonymous visitors.
  if (!isLoggedIn && isProtectedRoute(path)) {
    return NextResponse.redirect(new URL("/login", req.nextUrl));
  }

  if (isLoggedIn && token) {
    // Read user data from the JWT (set by the jwt callback in lib/auth.ts)
    const usn = token.usn as string | null;
    const branch = token.branch as string | null;
    const lcUsername = token.lcUsername as string | null;
    const role = token.role as string | undefined;

    const isOnboarded = isProfileComplete({ role, usn, branch, lcUsername });

    // If on login page but logged in, redirect based on onboarding status
    if (path.startsWith("/login")) {
      return NextResponse.redirect(
        new URL(isOnboarded ? "/" : "/onboarding", req.nextUrl),
      );
    }

    // If not onboarded and trying to access protected route (except onboarding and public APIs)
    if (
      !isOnboarded &&
      !path.startsWith("/onboarding") &&
      !path.startsWith("/api")
    ) {
      return NextResponse.redirect(new URL("/onboarding", req.nextUrl));
    }

    // If onboarded and trying to access onboarding, redirect away
    if (isOnboarded && path.startsWith("/onboarding")) {
      return NextResponse.redirect(new URL("/", req.nextUrl));
    }

    // Admin Route Protection
    if (path.startsWith("/admin") && !canAccessAdmin(role)) {
      return NextResponse.redirect(new URL("/", req.nextUrl));
    }
  }

  return nextWithCsp(req);
}

export const config = {
  matcher: ["/((?!.*\\..*|_next).*)", "/", "/(api|trpc)(.*)"],
};
