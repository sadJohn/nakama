import { getSessionCookie } from "better-auth/cookies";
import { type NextRequest, NextResponse } from "next/server";
import { resolveAuthRedirect } from "@/lib/auth-redirect";

export function proxy(request: NextRequest) {
  const target = resolveAuthRedirect({
    pathname: request.nextUrl.pathname,
    hasSession: Boolean(getSessionCookie(request)),
  });
  if (!target) return NextResponse.next();
  return NextResponse.redirect(new URL(target, request.url));
}

export const config = {
  matcher: ["/notebooks/:path*", "/login", "/register"],
};
