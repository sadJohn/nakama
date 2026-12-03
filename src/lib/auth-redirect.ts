export function loginPathFor(pathname: string | null | undefined): string {
  if (
    !pathname?.startsWith("/") ||
    pathname.startsWith("//") ||
    pathname.startsWith("/\\")
  ) {
    return "/login";
  }
  return `/login?next=${encodeURIComponent(pathname)}`;
}

export function resolveAuthRedirect({
  pathname,
  hasSession,
}: {
  pathname: string;
  hasSession: boolean;
}): string | null {
  const isProtected =
    pathname === "/notebooks" || pathname.startsWith("/notebooks/");

  // 有 session cookie 也不把 /login 跳走：cookie 可能已失效，
  // 乐观跳转会在 /login 与 /notebooks 之间形成无限重定向。
  if (!hasSession && isProtected) {
    return loginPathFor(pathname);
  }
  return null;
}

export function safeRedirectPath(
  value: string | null | undefined,
  fallback = "/notebooks",
): string {
  if (
    !value?.startsWith("/") ||
    value.startsWith("//") ||
    value.startsWith("/\\")
  ) {
    return fallback;
  }

  try {
    const url = new URL(value, "http://localhost");
    if (url.origin !== "http://localhost") return fallback;
    return `${url.pathname}${url.search}${url.hash}`;
  } catch {
    return fallback;
  }
}
