import { describe, expect, test } from "bun:test";
import {
  countWords,
  fieldErrors,
  isValidYear,
  looksLikePdf,
  recruitmentApplicationSchema,
  yearsFor,
} from "./recruitment";

const valid = {
  name: "Asha Rao",
  email: "Asha@Example.com",
  usn: " 4jk24cs069 ",
  branch: "CSE",
  year: "2",
  whatsapp: "+91 98765-43210",
  about: "I build things.",
  githubUsername: "asha-rao",
  lcUsername: "asha_rao",
  linkedinUrl: "",
  xHandle: "@asha",
};

describe("recruitmentApplicationSchema", () => {
  test("accepts and normalises a valid application", () => {
    const r = recruitmentApplicationSchema.safeParse(valid);
    expect(r.success).toBe(true);
    if (!r.success) return;
    expect(r.data.usn).toBe("4JK24CS069");
    expect(r.data.email).toBe("asha@example.com");
    expect(r.data.year).toBe(2);
    expect(r.data.whatsapp).toBe("+919876543210");
    expect(r.data.xHandle).toBe("asha");
    expect(r.data.linkedinUrl).toBeUndefined();
  });

  test("optional links may be left out entirely", () => {
    const { linkedinUrl: _l, xHandle: _x, ...rest } = valid;
    const r = recruitmentApplicationSchema.safeParse(rest);
    expect(r.success).toBe(true);
    if (!r.success) return;
    expect(r.data.linkedinUrl).toBeUndefined();
    expect(r.data.xHandle).toBeUndefined();
  });

  test("rejects a non-AJIET USN", () => {
    const r = recruitmentApplicationSchema.safeParse({
      ...valid,
      usn: "1DS21CS123",
    });
    expect(r.success).toBe(false);
    if (!r.success) expect(fieldErrors(r.error).usn).toBeDefined();
  });

  test("year 1 takes a Roll No-Section, stored padded", () => {
    const r = recruitmentApplicationSchema.safeParse({
      ...valid,
      year: "1",
      usn: " 14-a ",
    });
    expect(r.success).toBe(true);
    if (r.success) expect(r.data.usn).toBe("014-A");
  });

  test("year 1 refuses a USN", () => {
    const r = recruitmentApplicationSchema.safeParse({
      ...valid,
      year: "1",
      usn: "4JK24CS069",
    });
    expect(r.success).toBe(false);
    if (!r.success)
      expect(fieldErrors(r.error).usn).toContain("roll number and section");
  });

  test("year 1 rule covers the 2-year courses too", () => {
    const r = recruitmentApplicationSchema.safeParse({
      ...valid,
      branch: "MCA",
      year: "1",
      usn: "007-B",
    });
    expect(r.success).toBe(true);
  });

  test("years 2 to 4 refuse a Roll No-Section", () => {
    for (const year of ["2", "3", "4"]) {
      const r = recruitmentApplicationSchema.safeParse({
        ...valid,
        year,
        usn: "014-A",
      });
      expect(r.success).toBe(false);
      if (!r.success) expect(fieldErrors(r.error).usn).toContain("AJIET USN");
    }
  });

  test("the USN error shows alongside other field errors", () => {
    const r = recruitmentApplicationSchema.safeParse({
      ...valid,
      name: "",
      year: "1",
      usn: "4JK24CS069",
    });
    expect(r.success).toBe(false);
    if (!r.success) {
      const errors = fieldErrors(r.error);
      expect(errors.name).toBeDefined();
      expect(errors.usn).toBeDefined();
    }
  });

  test("no USN error until a year is picked", () => {
    const r = recruitmentApplicationSchema.safeParse({
      ...valid,
      year: "",
      usn: "014-A",
    });
    expect(r.success).toBe(false);
    if (!r.success) {
      const errors = fieldErrors(r.error);
      expect(errors.year).toBeDefined();
      expect(errors.usn).toBeUndefined();
    }
  });

  test("rejects an about over 150 words", () => {
    const r = recruitmentApplicationSchema.safeParse({
      ...valid,
      about: "word ".repeat(151),
    });
    expect(r.success).toBe(false);
  });

  test("rejects a GitHub URL in place of a username", () => {
    const r = recruitmentApplicationSchema.safeParse({
      ...valid,
      githubUsername: "https://github.com/asha-rao",
    });
    expect(r.success).toBe(false);
  });

  test("rejects a non-LinkedIn URL", () => {
    const r = recruitmentApplicationSchema.safeParse({
      ...valid,
      linkedinUrl: "https://evil.example/linkedin.com/",
    });
    expect(r.success).toBe(false);
  });

  test("requires LeetCode username", () => {
    const r = recruitmentApplicationSchema.safeParse({
      ...valid,
      lcUsername: "",
    });
    expect(r.success).toBe(false);
  });
});

test("countWords ignores surrounding and repeated whitespace", () => {
  expect(countWords("")).toBe(0);
  expect(countWords("  a  b\n c ")).toBe(3);
});

test("looksLikePdf checks the %PDF- header, not the file name", () => {
  const enc = new TextEncoder();
  expect(looksLikePdf(enc.encode("%PDF-1.7\n..."))).toBe(true);
  expect(looksLikePdf(enc.encode("\x89PNG...."))).toBe(false);
  expect(looksLikePdf(new Uint8Array())).toBe(false);
});

describe("branch years", () => {
  test("MCA and MBA run 2 years, every other branch 4", () => {
    expect(yearsFor("MCA")).toEqual([1, 2]);
    expect(yearsFor("MBA")).toEqual([1, 2]);
    expect(yearsFor("CSE")).toEqual([1, 2, 3, 4]);
    expect(yearsFor("ICB")).toEqual([1, 2, 3, 4]);
    expect(isValidYear("MBA", 3)).toBe(false);
    expect(isValidYear("CSE", 5)).toBe(false);
  });

  test("application rejects year 3 for MCA, accepts the new branches", () => {
    const bad = recruitmentApplicationSchema.safeParse({
      ...valid,
      branch: "MCA",
      year: "3",
    });
    expect(bad.success).toBe(false);
    if (!bad.success) expect(fieldErrors(bad.error).year).toContain("MCA");
    for (const branch of ["ICB", "MCA", "MBA"]) {
      const ok = recruitmentApplicationSchema.safeParse({
        ...valid,
        branch,
        year: "2",
      });
      expect(ok.success).toBe(true);
    }
  });
});
