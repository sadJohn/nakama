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

export function safeRedirectPath(
  value: string | null | undefined,
  fallback = "/notebooks",
): string {
  if (!value || !value.startsWith("/") || value.startsWith("//")) {
    return fallback;
  }
  if (value.startsWith("/\\")) return fallback;

  try {
    const url = new URL(value, "http://localhost");
    if (url.origin !== "http://localhost") return fallback;
    return `${url.pathname}${url.search}${url.hash}`;
  } catch {
    return fallback;
  }
}
