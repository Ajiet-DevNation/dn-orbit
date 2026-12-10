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
  rollNumberSuffix,
  studentIdHint,
  studentIdLabel,
  usesLockedRollPrefix,
  withDepartmentPrefix,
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
    expect(studentIdHint(1)).toContain("14-A"); // no branch known: no CS default
    expect(studentIdHint(1)).not.toContain("CS-14-A");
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

  test("withDepartmentPrefix locks the branch code onto the typed suffix", () => {
    expect(withDepartmentPrefix("01-G", "ICB")).toBe("IC-01-G");
    expect(withDepartmentPrefix("1g", "ICB")).toBe("IC-01-G"); // pads on completion
    expect(withDepartmentPrefix("1", "ICB")).toBe("IC-1"); // partial, unpadded
    expect(withDepartmentPrefix("01-", "ICB")).toBe("IC-01-");
    expect(withDepartmentPrefix("", "ICB")).toBe(""); // prefix is visual only
  });

  test("withDepartmentPrefix discards a typed or pasted foreign code", () => {
    expect(withDepartmentPrefix("CS-01-G", "ICB")).toBe("IC-01-G");
    expect(withDepartmentPrefix("cs01g", "ICB")).toBe("IC-01-G");
  });

  test("withDepartmentPrefix lets an issued USN through untouched", () => {
    expect(withDepartmentPrefix("4jk24cs014", "ICB")).toBe("4JK24CS014");
    expect(withDepartmentPrefix("01-G", null)).toBe("01-G"); // no branch: old behaviour
  });

  test("rollNumberSuffix returns the editable part of a stored value", () => {
    expect(rollNumberSuffix("IC-01-G", "ICB")).toBe("01-G");
    expect(rollNumberSuffix("CS-01-G", "ICB")).toBe("01-G"); // legacy wrong prefix
    expect(rollNumberSuffix("IC-1", "ICB")).toBe("1");
    expect(rollNumberSuffix("14A", "ICB")).toBe("14A"); // typed before branch picked
  });

  test("locked mode is year 1 + known branch + not an issued USN", () => {
    expect(usesLockedRollPrefix("", 1, "ICB")).toBe(true);
    expect(usesLockedRollPrefix("IC-01-G", 1, "ICB")).toBe(true);
    expect(usesLockedRollPrefix("4JK24CS014", 1, "ICB")).toBe(false);
    expect(usesLockedRollPrefix("IC-01-G", 2, "ICB")).toBe(false);
    expect(usesLockedRollPrefix("", 1, null)).toBe(false);
  });

  test("reconcile keeps a partial suffix across a branch change", () => {
    expect(reconcileStudentId("IC-1", 1, "ECE")).toBe("EC-1");
    expect(reconcileStudentId("14A", 1, "ICB")).toBe("IC-14-A");
  });

  test("typing an issued USN into the locked box passes through", () => {
    expect(withDepartmentPrefix("4J", "ICB")).toBe("4J");
    expect(withDepartmentPrefix("4JK24CS014", "ICB")).toBe("4JK24CS014");
    // boundary: a bare "4" is still a roll digit; "04J" (leading zero) is a roll
    expect(withDepartmentPrefix("4", "ICB")).toBe("IC-4");
    expect(withDepartmentPrefix("04J", "ICB")).toBe("IC-04-J");
  });

  test("locked mode stops at a USN prefix, and reconcile keeps it", () => {
    expect(usesLockedRollPrefix("4J", 1, "ICB")).toBe(false);
    expect(usesLockedRollPrefix("4JK24CS01", 1, "ICB")).toBe(false);
    expect(reconcileStudentId("4JK2", 1, "ICB")).toBe("4JK2");
    expect(reconcileStudentId("4JK2", 2, "ICB")).toBe("4JK2");
  });

  test("keystroke loop: typing a USN or a roll into the suffix box", () => {
    const type = (text: string, branch: string) => {
      let v = "";
      for (const ch of text)
        v = withDepartmentPrefix(rollNumberSuffix(v, branch) + ch, branch);
      return v;
    };
    expect(type("4JK24CS014", "ICB")).toBe("4JK24CS014");
    expect(type("14A", "ICB")).toBe("IC-14-A");
    expect(type("01G", "CSE")).toBe("CS-01-G");
  });
});
