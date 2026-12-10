import { describe, expect, test } from "bun:test";
import {
  type EventAudience,
  type FormFieldDef,
  isFieldVisible,
  isSafePattern,
  MAX_PATTERN_INPUT_LEN,
  MAX_PATTERN_LEN,
  usnRequiredFor,
  validateSubmission,
} from "./forms";

const field = (over: Partial<FormFieldDef>): FormFieldDef => ({
  id: "f1",
  type: "short_text",
  label: "Field",
  required: false,
  ...over,
});

const base = {
  audience: "public" as EventAudience,
  schema: [] as FormFieldDef[],
};

describe("validateSubmission", () => {
  test("requires name and email always", () => {
    const r = validateSubmission({ ...base, input: { name: "", email: "" } });
    expect(r.ok).toBe(false);
    expect(r.errors.name).toBeTruthy();
    expect(r.errors.email).toBeTruthy();
  });

  test("oversized free text is rejected", () => {
    const r = validateSubmission({
      audience: "public",
      schema: [{ id: "f1", label: "About", type: "text", required: false }],
      input: {
        name: "A",
        email: "a@b.co",
        responses: { f1: "x".repeat(2001) },
      },
    });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.errors.f1).toContain("too long");
  });

  test("oversized name is rejected", () => {
    const r = validateSubmission({
      audience: "public",
      schema: [],
      input: { name: "n".repeat(121), email: "a@b.co", responses: {} },
    });
    expect(r.ok).toBe(false);
  });

  test("rejects malformed email", () => {
    const r = validateSubmission({
      ...base,
      input: { name: "A", email: "nope" },
    });
    expect(r.ok).toBe(false);
    expect(r.errors.email).toBeTruthy();
  });

  test("accepts a minimal valid public submission", () => {
    const r = validateSubmission({
      ...base,
      input: { name: "A", email: "a@b.com" },
    });
    expect(r.ok).toBe(true);
    expect(Object.keys(r.errors)).toHaveLength(0);
  });

  test("members audience requires usn (default field)", () => {
    const r = validateSubmission({
      audience: "members",
      schema: [],
      input: { name: "A", email: "a@b.com" },
    });
    expect(r.ok).toBe(false);
    expect(r.errors.usn).toBeTruthy();
  });

  test("college audience requires usn", () => {
    const r = validateSubmission({
      audience: "college",
      schema: [],
      input: { name: "A", email: "a@b.com" },
    });
    expect(r.ok).toBe(false);
    expect(r.errors.usn).toBeTruthy();
  });

  test("AJIET audiences need a real AJIET USN, stored uppercase", () => {
    const validate = (usn: string) =>
      validateSubmission({
        audience: "college",
        schema: [],
        year: 2,
        input: { name: "A", email: "a@b.com", usn },
      });

    expect(validate("4JK24CS014").value?.usn).toBe("4JK24CS014");
    expect(validate(" 4jk 24CI123").value?.usn).toBe("4JK24CI123");
    expect(validate("7AB31XY206").errors.usn ?? "").toContain("AJIET USN");
    expect(validate("4JK24CS01A").ok).toBe(false);
    expect(validate("4JK99CS014").ok).toBe(false);
  });

  test("college usn pattern enforced when provided", () => {
    const r = validateSubmission({
      audience: "college",
      schema: [],
      year: 2,
      usnPattern: "^1MS\\d{2}[A-Z]{2}\\d{3}$",
      input: { name: "A", email: "a@b.com", usn: "BAD" },
    });
    expect(r.ok).toBe(false);
    expect(r.errors.usn).toBeTruthy();
  });

  test("required custom field missing fails", () => {
    const r = validateSubmission({
      ...base,
      schema: [field({ id: "x", type: "short_text", required: true })],
      input: { name: "A", email: "a@b.com", responses: {} },
    });
    expect(r.ok).toBe(false);
    expect(r.errors.x).toBeTruthy();
  });

  test("single_choice value must be one of options", () => {
    const r = validateSubmission({
      ...base,
      schema: [
        field({
          id: "x",
          type: "single_choice",
          required: true,
          options: ["A", "B"],
        }),
      ],
      input: { name: "N", email: "a@b.com", responses: { x: "C" } },
    });
    expect(r.ok).toBe(false);
    expect(r.errors.x).toBeTruthy();
  });

  test("multi_choice values must all be in options", () => {
    const r = validateSubmission({
      ...base,
      schema: [
        field({
          id: "x",
          type: "multi_choice",
          required: true,
          options: ["A", "B"],
        }),
      ],
      input: { name: "N", email: "a@b.com", responses: { x: ["A", "Z"] } },
    });
    expect(r.ok).toBe(false);
  });

  test("multi_choice dedupes repeated options", () => {
    const r = validateSubmission({
      ...base,
      schema: [field({ id: "x", type: "multi_choice", options: ["A", "B"] })],
      input: {
        name: "N",
        email: "a@b.com",
        responses: { x: Array(10_000).fill("A") },
      },
    });
    expect(r.ok).toBe(true);
    expect(r.value?.responses.x).toEqual(["A"]);
  });

  test("email field rejects an over-long value without running the regex", () => {
    const started = performance.now();
    const r = validateSubmission({
      ...base,
      schema: [field({ id: "x", type: "email" })],
      input: {
        name: "N",
        email: "a@b.com",
        responses: { x: `a@${".".repeat(100_000)}@` },
      },
    });
    expect(r.ok).toBe(false);
    expect(performance.now() - started).toBeLessThan(50);
  });

  test("text over the pattern input cap is rejected, not matched", () => {
    const r = validateSubmission({
      ...base,
      schema: [field({ id: "x", pattern: "^\\d+$" })],
      input: {
        name: "N",
        email: "a@b.com",
        responses: { x: "1".repeat(MAX_PATTERN_INPUT_LEN + 1) },
      },
    });
    expect(r.ok).toBe(false);
  });

  test("number field rejects non-numeric", () => {
    const r = validateSubmission({
      ...base,
      schema: [field({ id: "x", type: "number", required: true })],
      input: { name: "N", email: "a@b.com", responses: { x: "abc" } },
    });
    expect(r.ok).toBe(false);
  });

  test("coerces and returns clean values", () => {
    const r = validateSubmission({
      ...base,
      schema: [field({ id: "x", type: "number", required: true })],
      input: { name: "N", email: "a@b.com", responses: { x: "42" } },
    });
    expect(r.ok).toBe(true);
    expect(r.value.responses.x).toBe(42);
  });

  test("hidden required field is skipped when its condition is unmet", () => {
    const r = validateSubmission({
      ...base,
      schema: [
        field({
          id: "mode",
          type: "single_choice",
          required: true,
          options: ["Individual", "Team"],
        }),
        field({
          id: "team",
          type: "short_text",
          required: true,
          visibleWhen: { fieldId: "mode", equals: "Team" },
        }),
      ],
      // Chose "Individual", so the required "team" field shouldn't block.
      input: { name: "N", email: "a@b.com", responses: { mode: "Individual" } },
    });
    expect(r.ok).toBe(true);
    expect(r.value.responses.team).toBeUndefined();
  });

  test("shown required field is still enforced when its condition is met", () => {
    const r = validateSubmission({
      ...base,
      schema: [
        field({
          id: "mode",
          type: "single_choice",
          required: true,
          options: ["Individual", "Team"],
        }),
        field({
          id: "team",
          type: "short_text",
          required: true,
          visibleWhen: { fieldId: "mode", equals: "Team" },
        }),
      ],
      input: { name: "N", email: "a@b.com", responses: { mode: "Team" } },
    });
    expect(r.ok).toBe(false);
    expect(r.errors.team).toBeTruthy();
  });
});

describe("members + AJIET (members_college) audience", () => {
  test("non-member must provide a USN", () => {
    const r = validateSubmission({
      audience: "members_college",
      schema: [],
      isMember: false,
      input: { name: "A", email: "a@b.com" },
    });
    expect(r.ok).toBe(false);
    expect(r.errors.usn).toBeTruthy();
  });

  test("signed-in member is exempt from USN", () => {
    const r = validateSubmission({
      audience: "members_college",
      schema: [],
      isMember: true,
      input: { name: "A", email: "a@b.com" },
    });
    expect(r.ok).toBe(true);
  });

  test("usnRequiredFor matrix", () => {
    expect(usnRequiredFor("public", false)).toBe(false);
    expect(usnRequiredFor("college", false)).toBe(true);
    expect(usnRequiredFor("members", true)).toBe(true);
    expect(usnRequiredFor("members_college", false)).toBe(true);
    expect(usnRequiredFor("members_college", true)).toBe(false);
  });
});

describe("isFieldVisible", () => {
  const cond = field({ id: "x", visibleWhen: { fieldId: "c", equals: "Yes" } });

  test("no condition is always visible", () => {
    expect(isFieldVisible(field({ id: "x" }), {})).toBe(true);
  });
  test("single value match toggles visibility", () => {
    expect(isFieldVisible(cond, { c: "Yes" })).toBe(true);
    expect(isFieldVisible(cond, { c: "No" })).toBe(false);
    expect(isFieldVisible(cond, {})).toBe(false);
  });
  test("checkbox (array) controller matches on includes", () => {
    expect(isFieldVisible(cond, { c: ["No", "Yes"] })).toBe(true);
    expect(isFieldVisible(cond, { c: ["No"] })).toBe(false);
  });
});

describe("isSafePattern", () => {
  test("accepts ordinary validation patterns", () => {
    for (const p of [
      "^[0-9]{10}$",
      "^4JK\\d{2}[A-Z]{2}\\d{3}$",
      "^https?://",
      "^(jpg|png)$",
      "^[a-z]+(-[a-z]+)?$",
    ]) {
      expect(isSafePattern(p)).toBe(true);
    }
  });

  test("rejects catastrophic backtracking shapes", () => {
    for (const p of [
      "(a+)+$",
      "^(\\w+\\s?)*$",
      "(a*)*b",
      "(a|aa)+$",
      "(x+x+)+y",
      "^(a+){2,}$",
      "(a)\\1",
    ]) {
      expect(isSafePattern(p)).toBe(false);
    }
  });

  test("rejects adjacent open quantifiers and choice explosions", () => {
    for (const p of [
      "^\\d*\\d*\\d*\\d*x$",
      "^\\d+\\d{1,}\\d{0,99}x$",
      "^a?a?a?a?a?a?a?aaaaaaa$",
      "^(a|a)(a|a)(a|a)(a|a)(a|a)(a|a)(a|a)b$",
    ]) {
      expect(isSafePattern(p)).toBe(false);
    }
  });

  test("does not count group openers, lazy marks or [classes] as quantifiers", () => {
    for (const p of [
      "^(?:[A-Z]{2,3})\\d+?$",
      "^[*+?|{}]+\\d{3}$",
      "^(?<id>\\d{4})-\\d{4}$",
    ]) {
      expect(isSafePattern(p)).toBe(true);
    }
  });

  test("rejects invalid and over-long patterns", () => {
    expect(isSafePattern("(")).toBe(false);
    expect(isSafePattern("a".repeat(MAX_PATTERN_LEN + 1))).toBe(false);
  });
});

describe("first-year student IDs", () => {
  test("AJIET audiences need a year; year 1 takes a roll number", () => {
    const validate = (usn: string, year?: number) =>
      validateSubmission({
        audience: "college",
        schema: [],
        year,
        branch: "CSE",
        input: { name: "A", email: "a@b.com", usn },
      });

    expect(validate("CS-5-A", 1).value?.usn).toBe("CS-05-A");
    expect(validate("4JK24CS014").errors.year).toBeTruthy();
    expect(validate("CS-14-A", 2).errors.usn ?? "").toContain("AJIET USN");
  });

  test("an organizer's usn pattern does not reject a first-year roll number", () => {
    const r = validateSubmission({
      audience: "college",
      schema: [],
      year: 1,
      branch: "CSE",
      usnPattern: "^4JK\\d{2}[A-Z]{2}\\d{3}$",
      input: { name: "A", email: "a@b.com", usn: "CS-14-A" },
    });
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.value.usn).toBe("CS-14-A");
  });

  test("an approved member's roll number passes a members-only event", () => {
    const r = validateSubmission({
      audience: "members",
      isMember: true,
      year: 1,
      branch: "ISE",
      schema: [],
      input: { name: "A", email: "a@b.com", usn: "IS-45-A" },
    });
    expect(r.ok).toBe(true);
  });

  test("year 1 roll number must start with the department's code", () => {
    const r = validateSubmission({
      audience: "college",
      schema: [],
      year: 1,
      branch: "CSE",
      input: { name: "A", email: "a@b.com", usn: "IC-14-A" },
    });
    expect(r.ok).toBe(false);
    expect(r.errors.usn).toContain("start with CS-");
  });

  test("non-member year 1 needs a department; members are exempt", () => {
    const anon = validateSubmission({
      audience: "college",
      schema: [],
      year: 1,
      input: { name: "A", email: "a@b.com", usn: "IC-14-A" },
    });
    expect(anon.ok).toBe(false);
    expect(anon.errors.branch).toBeTruthy();

    const member = validateSubmission({
      audience: "members",
      isMember: true,
      schema: [],
      year: 1,
      branch: "ICB",
      input: { name: "A", email: "a@b.com", usn: "IC-14-A" },
    });
    expect(member.ok).toBe(true);
  });
});
