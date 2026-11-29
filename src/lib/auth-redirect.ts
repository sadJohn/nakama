const AUTH_PAGES = new Set(["/login", "/register"]);

export function resolveAuthRedirect({
  pathname,
  hasSession,
}: {
  pathname: string;
  hasSession: boolean;
}): string | null {
  const isProtected =
    pathname === "/notebooks" || pathname.startsWith("/notebooks/");

  if (!hasSession && isProtected) {
    return `/login?next=${encodeURIComponent(pathname)}`;
  }
  if (hasSession && AUTH_PAGES.has(pathname)) {
    return "/notebooks";
  }
  return null;
}
