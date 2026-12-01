import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { aboutMeHasCode, checkLcOwnership, lcVerifyCode } from "./lc-verify";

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

describe("checkLcOwnership", () => {
  const realFetch = globalThis.fetch;
  const saved = process.env.AUTH_SECRET;
  beforeAll(() => {
    process.env.AUTH_SECRET = "test-secret";
  });
  afterAll(() => {
    globalThis.fetch = realFetch;
    process.env.AUTH_SECRET = saved;
  });

  // Stand-in for LeetCode's GraphQL: a profile with this About me, or none.
  const leetcode = (aboutMe: string | null, found = true) => {
    globalThis.fetch = (async () =>
      Response.json({
        data: {
          matchedUser: found
            ? {
                username: "someone",
                profile: { aboutMe, realName: null, userAvatar: null },
                submitStats: { acSubmissionNum: [] },
              }
            : null,
        },
      })) as unknown as typeof fetch;
  };

  test("passes when the profile shows this member's code", async () => {
    leetcode(`hello ${lcVerifyCode("user-1")}`);
    expect(await checkLcOwnership("someone", "user-1")).toBeNull();
  });

  test("refuses, naming the code, when it is missing", async () => {
    leetcode("just a bio");
    const err = await checkLcOwnership("someone", "user-1");
    expect(err).toContain(lcVerifyCode("user-1"));
  });

  test("refuses another member's code", async () => {
    leetcode(lcVerifyCode("user-2"));
    expect(await checkLcOwnership("someone", "user-1")).not.toBeNull();
  });

  test("reports an unknown handle as not found", async () => {
    leetcode(null, false);
    expect(await checkLcOwnership("nobody", "user-1")).toContain(
      "Profile not found",
    );
  });
});
