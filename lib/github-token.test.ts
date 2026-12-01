import { describe, expect, test } from "bun:test";
import { needsRenewal, readOnlyAccess } from "./github-token";

describe("needsRenewal", () => {
  const now = 1_000_000;
  test("renews a token that expires within two minutes", () => {
    expect(needsRenewal(now + 60, true, now)).toBe(true);
    expect(needsRenewal(now - 5, true, now)).toBe(true);
  });
  test("leaves a fresh token alone", () => {
    expect(needsRenewal(now + 3600, true, now)).toBe(false);
  });
  test("never-expiring or unrenewable tokens are left alone", () => {
    expect(needsRenewal(null, true, now)).toBe(false);
    expect(needsRenewal(now - 5, false, now)).toBe(false);
  });
});

describe("readOnlyAccess", () => {
  test("an old OAuth token with the write-capable repo scope is not", () => {
    expect(readOnlyAccess("read:user,user:email,repo")).toBe(false);
    expect(readOnlyAccess("repo read:user")).toBe(false);
  });
  test("GitHub App tokens (no scopes) and narrow scopes are", () => {
    expect(readOnlyAccess(null)).toBe(true);
    expect(readOnlyAccess("")).toBe(true);
    expect(readOnlyAccess("read:user,user:email")).toBe(true);
  });
});
