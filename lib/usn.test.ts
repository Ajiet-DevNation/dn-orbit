import { describe, expect, test } from "bun:test";
import {
  AJIET_USN_MESSAGE,
  AJIET_USN_REGEX,
  FIRST_YEAR_ID_MESSAGE,
  isAjietUsn,
  isFirstYearId,
  normalizeStudentId,
  normalizeUsn,
  studentIdError,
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

describe("normalizeStudentId", () => {
  test("pads a first-year roll number to 3 digits", () => {
    expect(normalizeStudentId("14-A")).toBe("014-A");
    expect(normalizeStudentId("1-b")).toBe("001-B");
    expect(normalizeStudentId(" 014 - a ")).toBe("014-A");
    expect(normalizeStudentId("120-C")).toBe("120-C");
  });

  test("leaves a USN as normalizeUsn does", () => {
    expect(normalizeStudentId(" 4jk 24 cs014")).toBe("4JK24CS014");
  });

  test("leaves anything else unpadded", () => {
    expect(normalizeStudentId("1234-A")).toBe("1234-A");
    expect(normalizeStudentId("14A")).toBe("14A");
  });
});

describe("isFirstYearId", () => {
  test("accepts roll 1 to 999 with a one-letter section", () => {
    expect(isFirstYearId("014-A")).toBe(true);
    expect(isFirstYearId("14-a")).toBe(true);
    expect(isFirstYearId("1-Z")).toBe(true);
    expect(isFirstYearId("999-B")).toBe(true);
    expect(isFirstYearId(" 07 - c ")).toBe(true);
  });

  test("rejects roll 0", () => {
    expect(isFirstYearId("000-A")).toBe(false);
    expect(isFirstYearId("0-A")).toBe(false);
  });

  test("rejects malformed IDs", () => {
    expect(isFirstYearId("1000-A")).toBe(false); // 4-digit roll
    expect(isFirstYearId("014-AB")).toBe(false); // 2-letter section
    expect(isFirstYearId("014-1")).toBe(false); // digit section
    expect(isFirstYearId("014A")).toBe(false); // no hyphen
    expect(isFirstYearId("A-014")).toBe(false); // swapped
    expect(isFirstYearId("014/A")).toBe(false);
    expect(isFirstYearId("-A")).toBe(false);
    expect(isFirstYearId("4JK24CS014")).toBe(false);
    expect(isFirstYearId("")).toBe(false);
    expect(isFirstYearId(null)).toBe(false);
    expect(isFirstYearId(undefined)).toBe(false);
  });
});

describe("studentIdError", () => {
  const now = new Date("2026-12-01T00:00:00Z");

  test("first-years need a Roll No-Section, not a USN", () => {
    expect(studentIdError("014-A", true, now)).toBeNull();
    expect(studentIdError("4JK26CS014", true, now)).toBe(FIRST_YEAR_ID_MESSAGE);
  });

  test("other years need an AJIET USN, not a Roll No-Section", () => {
    expect(studentIdError("4JK24CS014", false, now)).toBeNull();
    expect(studentIdError("014-A", false, now)).toBe(AJIET_USN_MESSAGE);
  });
});
