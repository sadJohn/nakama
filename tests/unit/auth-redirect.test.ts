import { describe, expect, it } from "vitest";
import { resolveAuthRedirect } from "@/lib/auth-redirect";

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
