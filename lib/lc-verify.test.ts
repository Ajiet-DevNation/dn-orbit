import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { aboutMeHasCode, lcVerifyCode } from "./lc-verify";

describe("lcVerifyCode", () => {
  const saved = process.env.AUTH_SECRET;
  beforeAll(() => {
    process.env.AUTH_SECRET = "test-secret";
  });
  afterAll(() => {
    process.env.AUTH_SECRET = saved;
  });

  test("is stable per user and shaped orbit-xxxxxxxx", () => {
    const a = lcVerifyCode("user-1");
    expect(a).toBe(lcVerifyCode("user-1"));
    expect(a).toMatch(/^orbit-[0-9a-f]{8}$/);
  });

  test("differs between users", () => {
    expect(lcVerifyCode("user-1")).not.toBe(lcVerifyCode("user-2"));
  });

  test("changes with the secret", () => {
    const before = lcVerifyCode("user-1");
    process.env.AUTH_SECRET = "other-secret";
    expect(lcVerifyCode("user-1")).not.toBe(before);
    process.env.AUTH_SECRET = "test-secret";
  });
});

describe("aboutMeHasCode", () => {
  test("finds the code anywhere, ignoring case", () => {
    expect(aboutMeHasCode("hi!\nORBIT-ab12cd34 :)", "orbit-ab12cd34")).toBe(
      true,
    );
  });

  test("rejects a missing bio or a different code", () => {
    expect(aboutMeHasCode(null, "orbit-ab12cd34")).toBe(false);
    expect(aboutMeHasCode("", "orbit-ab12cd34")).toBe(false);
    expect(aboutMeHasCode("orbit-00000000", "orbit-ab12cd34")).toBe(false);
  });
});
