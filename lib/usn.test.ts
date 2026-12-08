import { describe, expect, test } from "bun:test";
import { BRANCHES } from "./recruitment";
import {
  AJIET_USN_MESSAGE,
  AJIET_USN_REGEX,
  departmentCodeFor,
  isAjietUsn,
  isRollNumber,
  isStudentId,
  normalizeStudentId,
  normalizeUsn,
  reconcileStudentId,
  studentIdHint,
  studentIdLabel,
} from "./usn";

describe("isAjietUsn", () => {
  test("accepts a canonical AJIET USN", () => {
    expect(isAjietUsn("4JK22CS069")).toBe(true);
  });

  test("accepts other AJIET course codes and years", () => {
    expect(isAjietUsn("4JK21CI001")).toBe(true); // AIML
    expect(isAjietUsn("4JK23IC123")).toBe(true); // ICB
    expect(isAjietUsn("4JK20ME045")).toBe(true); // Mechanical
    expect(isAjietUsn("4JK24EC010")).toBe(true); // ECE
  });

  test("is case-insensitive and trims surrounding whitespace", () => {
    expect(isAjietUsn("4jk22cs069")).toBe(true);
    expect(isAjietUsn("  4JK22CS069  ")).toBe(true);
  });

  test("rejects non-AJIET colleges (different code)", () => {
    expect(isAjietUsn("4AL22CS001")).toBe(false); // Alva's
    expect(isAjietUsn("1RV22CS001")).toBe(false);
  });

  test("rejects malformed USNs", () => {
    expect(isAjietUsn("4JK22CS01")).toBe(false); // 2-digit serial
    expect(isAjietUsn("4JK2CS069")).toBe(false); // 1-digit year
    expect(isAjietUsn("4JK22C069")).toBe(false); // 1-letter course
    expect(isAjietUsn("4JK22CS0690")).toBe(false); // trailing digit
    expect(isAjietUsn("JK22CS069")).toBe(false); // missing leading digit
    expect(isAjietUsn("")).toBe(false);
  });

  test("admission year must be 2015 up to this year", () => {
    const now = new Date("2026-12-01T00:00:00Z");
    expect(isAjietUsn("4JK15CS001", now)).toBe(true);
    expect(isAjietUsn("4JK26CS001", now)).toBe(true);
    expect(isAjietUsn("4JK14CS001", now)).toBe(false);
    expect(isAjietUsn("4JK27CS001", now)).toBe(false);
    expect(isAjietUsn("4JK99CI123", now)).toBe(false);
  });

  test("spaces inside are ignored", () => {
    expect(isAjietUsn("4JK 24 CI 123")).toBe(true);
  });

  test("rejects nullish input", () => {
    expect(isAjietUsn(null)).toBe(false);
    expect(isAjietUsn(undefined)).toBe(false);
  });

  test("regex is exported for reuse", () => {
    expect(AJIET_USN_REGEX.test("4JK22CS069")).toBe(true);
  });
});

describe("normalizeUsn", () => {
  test("uppercases and drops every space", () => {
    expect(normalizeUsn("  4jk24CI123 ")).toBe("4JK24CI123");
    expect(normalizeUsn("4jk 24 ci\t123")).toBe("4JK24CI123");
  });
});

describe("roll numbers", () => {
  test("normalises a loosely typed roll number to CS-05-A", () => {
    expect(normalizeStudentId("cs 5 a")).toBe("CS-05-A");
    expect(normalizeStudentId("CS5A")).toBe("CS-05-A");
    expect(normalizeStudentId("cs-05-a")).toBe("CS-05-A");
    expect(normalizeStudentId("CS-14-A")).toBe("CS-14-A");
  });

  test("leaves a USN exactly as normalizeUsn does", () => {
    expect(normalizeStudentId(" 4jk24ci123")).toBe("4JK24CI123");
  });

  test("isRollNumber accepts the padded shape only", () => {
    expect(isRollNumber("CS-14-A")).toBe(true);
    expect(isRollNumber("CS-5-A")).toBe(true); // padded before the test
    expect(isRollNumber("CS-145-A")).toBe(false);
    expect(isRollNumber("CS-14-AA")).toBe(false);
    expect(isRollNumber("4JK24CS014")).toBe(false);
    expect(isRollNumber("")).toBe(false);
  });

  test("isStudentId: year 1 takes a roll number or an issued USN", () => {
    expect(isStudentId("CS-14-A", 1)).toBe(true);
    expect(isStudentId("4JK24CS014", 1)).toBe(true);
    expect(isStudentId("CS-14-A", 2)).toBe(false);
    expect(isStudentId("4JK24CS014", 2)).toBe(true);
    expect(isStudentId("CS-14-A", null)).toBe(false);
  });

  test("every branch has a two-letter code", () => {
    for (const b of BRANCHES)
      expect(departmentCodeFor(b)).toMatch(/^[A-Z]{2}$/);
    expect(departmentCodeFor("CSD")).toBe("CD");
    expect(departmentCodeFor("not-a-branch")).toBeNull();
    expect(departmentCodeFor(null)).toBeNull();
  });

  test("label and hint follow the year", () => {
    expect(studentIdLabel(1)).toBe("ROLL NUMBER");
    expect(studentIdLabel(2)).toBe("USN");
    expect(studentIdHint(1, "ISE")).toContain("IS-14-A");
    expect(studentIdHint(1)).toContain("CS-14-A"); // no branch known
    expect(studentIdHint(2)).toBe(AJIET_USN_MESSAGE);
  });

  test("reconcile rewrites the prefix, drops an ID that no longer fits", () => {
    expect(reconcileStudentId("CS-14-A", 1, "ICB")).toBe("IC-14-A");
    expect(reconcileStudentId("CS-14-A", 2, "CSE")).toBe("");
    expect(reconcileStudentId("CS-14-A", 1, "CSE")).toBe("CS-14-A");
    expect(reconcileStudentId("4JK24CS069", 1, "CSE")).toBe("4JK24CS069");
    expect(reconcileStudentId("4JK24CS069", 2, "CSE")).toBe("4JK24CS069");
    expect(reconcileStudentId("", 1, "CSE")).toBe("");
  });

  test("reconcile normalises loose input instead of slicing it", () => {
    expect(reconcileStudentId("cs5a", 1, "ISE")).toBe("IS-05-A");
    expect(reconcileStudentId("CS-5-A", 1, "ISE")).toBe("IS-05-A");
    expect(reconcileStudentId(" 4jk 24 cs069 ", 1, "CSE")).toBe("4JK24CS069");
  });
});
