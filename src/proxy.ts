import { getSessionCookie } from "better-auth/cookies";
import { type NextRequest, NextResponse } from "next/server";
import { resolveAuthRedirect } from "@/shared/auth-redirect";

export function proxy(request: NextRequest) {
  const target = resolveAuthRedirect({
    pathname: request.nextUrl.pathname,
    hasSession: Boolean(getSessionCookie(request)),
  });
  if (!target) {
    const requestHeaders = new Headers(request.headers);
    requestHeaders.set("x-pathname", request.nextUrl.pathname);
    return NextResponse.next({ request: { headers: requestHeaders } });
  }
  return NextResponse.redirect(new URL(target, request.url));
}

export const config = {
  matcher: ["/notebooks/:path*", "/login", "/register"],
};
