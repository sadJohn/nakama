import { describe, expect, it } from "vitest";
import { resolveAuthRedirect, safeRedirectPath } from "@/lib/auth-redirect";

describe("resolveAuthRedirect", () => {
  it.each([
    ["/notebooks", false, "/login?next=%2Fnotebooks"],
    ["/notebooks/abc", false, "/login?next=%2Fnotebooks%2Fabc"],
    ["/login", true, "/notebooks"],
    ["/register", true, "/notebooks"],
    ["/notebooks", true, null],
    ["/login", false, null],
  ] as const)("%s (session=%s) -> %s", (pathname, hasSession, expected) => {
    expect(resolveAuthRedirect({ pathname, hasSession })).toBe(expected);
  });
});

describe("safeRedirectPath", () => {
  it.each([
    ["https://evil.com", "/notebooks"],
    ["//evil.com", "/notebooks"],
    ["/\\evil.com", "/notebooks"],
    [null, "/notebooks"],
    ["/notebooks/abc?tab=sources", "/notebooks/abc?tab=sources"],
  ] as const)("%s -> %s", (value, expected) => {
    expect(safeRedirectPath(value)).toBe(expected);
  });
});
