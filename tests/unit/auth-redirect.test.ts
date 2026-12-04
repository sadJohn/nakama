import { describe, expect, it } from "vitest";
import {
  loginPathFor,
  resolveAuthRedirect,
  safeRedirectPath,
} from "@/shared/auth-redirect";

describe("resolveAuthRedirect", () => {
  it.each([
    ["/notebooks", false, "/login?next=%2Fnotebooks"],
    ["/notebooks/abc", false, "/login?next=%2Fnotebooks%2Fabc"],
    ["/login", true, null],
    ["/register", true, null],
    ["/notebooks", true, null],
    ["/login", false, null],
  ] as const)("%s (session=%s) -> %s", (pathname, hasSession, expected) => {
    expect(resolveAuthRedirect({ pathname, hasSession })).toBe(expected);
  });
});

describe("loginPathFor", () => {
  it.each([
    [null, "/login"],
    ["/notebooks/abc", "/login?next=%2Fnotebooks%2Fabc"],
    ["https://evil.com", "/login"],
    ["//evil.com", "/login"],
  ] as const)("%s -> %s", (pathname, expected) => {
    expect(loginPathFor(pathname)).toBe(expected);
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
