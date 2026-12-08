import { describe, expect, test } from "bun:test";
import {
  answeredFirstYear,
  type EventAudience,
  type FormFieldDef,
  hasFirstYearUsn,
  isFieldVisible,
  isSafePattern,
  MAX_PATTERN_INPUT_LEN,
  MAX_PATTERN_LEN,
  rollNoBranch,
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

describe("first-year Roll No-Section", () => {
  const branch = field({
    id: "branch",
    type: "dropdown",
    label: "Branch",
    required: true,
    options: ["CSE", "ECE"],
  });
  const year = field({
    id: "year",
    type: "dropdown",
    label: "Year of study",
    required: true,
    options: ["1st", "2nd", "3rd", "4th"],
    firstYearUsn: { option: "1st", branchFieldId: "branch" },
  });
  const schema = [branch, year];
  const validate = (
    usn: string,
    yearAnswer: string,
    over: { audience?: EventAudience; isMember?: boolean } = {},
  ) =>
    validateSubmission({
      audience: "college",
      schema,
      ...over,
      input: {
        name: "A",
        email: "a@b.com",
        usn,
        responses: { branch: "CSE", year: yearAnswer },
      },
    });

  test("a first-year registers with a Roll No-Section, stored padded", () => {
    const r = validate(" 14-a ", "1st");
    expect(r.ok).toBe(true);
    expect(r.value?.usn).toBe("014-A");
  });

  test("a first-year can't give a USN", () => {
    const r = validate("4JK24CS014", "1st");
    expect(r.errors.usn ?? "").toContain("roll number and section");
  });

  test("other years can't give a Roll No-Section", () => {
    for (const y of ["2nd", "3rd", "4th"]) {
      const r = validate("014-A", y);
      expect(r.errors.usn ?? "").toContain("AJIET USN");
    }
    expect(validate("4JK24CS014", "2nd").ok).toBe(true);
  });

  test("blank ID names what is missing", () => {
    expect(validate("", "1st").errors.usn).toBe("Roll No-Section is required");
    expect(validate("", "2nd").errors.usn).toBe("USN / College ID is required");
  });

  test("an organizer USN pattern doesn't apply to a Roll No-Section", () => {
    const r = validateSubmission({
      audience: "college",
      schema,
      usnPattern: "^4JK\\d{2}CS\\d{3}$",
      input: {
        name: "A",
        email: "a@b.com",
        usn: "014-A",
        responses: { branch: "CSE", year: "1st" },
      },
    });
    expect(r.ok).toBe(true);
  });

  test("a form without the rule still wants a USN from everyone", () => {
    const plain = [branch, { ...year, firstYearUsn: undefined }];
    const r = validateSubmission({
      audience: "college",
      schema: plain,
      input: {
        name: "A",
        email: "a@b.com",
        usn: "014-A",
        responses: { branch: "CSE", year: "1st" },
      },
    });
    expect(r.errors.usn ?? "").toContain("AJIET USN");
  });

  test("a member's account USN is accepted whatever year they pick", () => {
    const r = validate("4JK24CS014", "1st", {
      audience: "members",
      isMember: true,
    });
    expect(r.ok).toBe(true);
  });

  test("hasFirstYearUsn and answeredFirstYear", () => {
    expect(hasFirstYearUsn(schema)).toBe(true);
    expect(hasFirstYearUsn([branch])).toBe(false);
    expect(answeredFirstYear(schema, { year: "1st" })).toBe(true);
    expect(answeredFirstYear(schema, { year: "2nd" })).toBe(false);
    expect(answeredFirstYear(schema, {})).toBe(false);
  });

  test("a hidden year question doesn't mark a first-year", () => {
    const hidden = [
      branch,
      { ...year, visibleWhen: { fieldId: "branch", equals: "ECE" } },
    ];
    expect(answeredFirstYear(hidden, { branch: "CSE", year: "1st" })).toBe(
      false,
    );
  });

  test("rollNoBranch scopes only a Roll No-Section, by its branch", () => {
    expect(rollNoBranch(schema, "014-A", { branch: "CSE" })).toEqual({
      fieldId: "branch",
      value: "CSE",
    });
    expect(rollNoBranch(schema, "4JK24CS014", { branch: "CSE" })).toBeNull();
    // no branch answer, or no rule: the ID matches on its own
    expect(rollNoBranch(schema, "014-A", {})).toBeNull();
    expect(rollNoBranch([branch], "014-A", { branch: "CSE" })).toBeNull();
  });
});
