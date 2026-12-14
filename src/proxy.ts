// src/middleware.ts
import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { getToken } from "next-auth/jwt";
import { rateLimitApi, rateLimitSensitive } from "@/lib/rate-limit";

export async function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;
  
  // 1. Get Authentication Token (supporting __sess, __Secure-__sess, and default)
  let token = await getToken({ 
    req: request,
    secret: process.env.NEXTAUTH_SECRET,
    cookieName: "__sess",
  });

  if (!token) {
    token = await getToken({ 
      req: request,
      secret: process.env.NEXTAUTH_SECRET,
      cookieName: "__Secure-__sess",
      secureCookie: true,
    });
  }

  if (!token) {
    token = await getToken({ 
      req: request,
      secret: process.env.NEXTAUTH_SECRET,
    });
  }

  const IDLE_TIMEOUT_SECONDS = 10 * 60; // Must match authOptions.ts
  const now = Math.floor(Date.now() / 1000);
  const isIdleExpired = Boolean(
    token?.lastActivity && now - Number(token.lastActivity) > IDLE_TIMEOUT_SECONDS
  );
  const isAuthenticated = Boolean(
    token && !isIdleExpired && (token.id || token.sub || token.email)
  );

  // 2a. Strict Rate Limiting for Auth routes (brute-force attack defense: 5 attempts/min)
  if (pathname.startsWith("/api/auth/callback") || pathname.startsWith("/api/auth/signin")) {
    const clientIp = request.headers.get("x-forwarded-for")?.split(",")[0] || request.headers.get("x-real-ip") || "anonymous";
    const authLimitResult = await rateLimitSensitive(clientIp);

    if (!authLimitResult.success) {
      return new NextResponse(
        JSON.stringify({ 
          success: false, 
          error: "Too many login attempts. Please wait a minute and try again.",
          code: "AUTH_RATE_LIMIT_EXCEEDED" 
        }),
        { 
          status: 429, 
          headers: { 
            "Content-Type": "application/json",
            "Retry-After": "60",
          } 
        }
      );
    }
  }

  // 2b. Rate Limiting for general API routes
  if (pathname.startsWith("/api") && !pathname.startsWith("/api/auth")) {
    const clientIp = request.headers.get("x-forwarded-for")?.split(",")[0] || request.headers.get("x-real-ip") || "anonymous";
    const identifier = token?.sub || clientIp;
    const result = await rateLimitApi(identifier);

    if (!result.success) {
      return new NextResponse(
        JSON.stringify({ 
          success: false, 
          error: "Too many requests. Please try again later.",
          code: "TOO_MANY_REQUESTS" 
        }),
        { 
          status: 429, 
          headers: { 
            "Content-Type": "application/json",
            "X-RateLimit-Limit": result.limit.toString(),
            "X-RateLimit-Remaining": result.remaining.toString(),
            "X-RateLimit-Reset": result.reset.toString(),
          } 
        }
      );
    }
  }

  // 3. Authentication & Authorization Redirects
  // If trying to access /auth and valid token exists, redirect directly to dashboard
  if (pathname.startsWith("/auth") && isAuthenticated) {
    return NextResponse.redirect(new URL("/dashboard", request.url));
  }

  // Check if request is for static assets
  const isStaticFile = /\.(?:svg|png|jpg|jpeg|webp|gif|ico|css|js)$/i.test(pathname);

  // If unauthenticated or token expired, and not accessing /auth, redirect to /auth
  // Excluding static files and api routes for general auth redirect
  if (!isAuthenticated && !pathname.startsWith("/auth") && !pathname.startsWith("/api") && !pathname.startsWith("/_next") && !isStaticFile) {
    const loginUrl = new URL(isIdleExpired ? "/auth?error=SessionExpired" : "/auth", request.url);
    const response = NextResponse.redirect(loginUrl);
    if (token) {
      response.cookies.delete("__sess");
      response.cookies.delete("__Secure-__sess");
      response.cookies.delete("next-auth.session-token");
    }
    return response;
  }

  return NextResponse.next();
}

export const config = {
  matcher: [
    /*
     * Match all request paths except for the ones starting with:
     * - _next/static (static files)
     * - _next/image (image optimization files)
     * - favicon.ico (favicon file)
     * - static image files (.svg, .png, etc.)
     */
    "/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|webp|gif)).*)",
  ],
};

