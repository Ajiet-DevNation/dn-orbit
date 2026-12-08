import { expect, test } from "bun:test";
import { parseProfileForm } from "./profile";

const form = (fields: Record<string, string>) => {
  const fd = new FormData();
  for (const [k, v] of Object.entries(fields)) fd.set(k, v);
  return fd;
};

const student = {
  name: "Asha Rao",
  usn: "4JK24CS069",
  branch: "CSE",
  year: "2",
  lc_username: "asha_rao",
  bio: "  hi  ",
};

test("student form parses and trims", () => {
  const r = parseProfileForm("member", form(student));
  expect(r.ok).toBe(true);
  if (!r.ok || r.faculty) return;
  expect(r.data.year).toBe(2);
  expect(r.data.bio).toBe("hi");
});

test("branch must come from the list, not free text", () => {
  const r = parseProfileForm("member", form({ ...student, branch: "Hacker" }));
  expect(r.ok).toBe(false);
  if (!r.ok) expect(r.error).toBe("Select your branch");
});

test("year 5 is refused; MBA year 3 is refused", () => {
  expect(parseProfileForm("member", form({ ...student, year: "5" })).ok).toBe(
    false,
  );
  const r = parseProfileForm(
    "member",
    form({ ...student, branch: "MBA", year: "3" }),
  );
  expect(r.ok).toBe(false);
  if (!r.ok) expect(r.error).toContain("MCA and MBA");
});

test("empty bio clears it (null), not 'leave unchanged'", () => {
  const r = parseProfileForm("member", form({ ...student, bio: "" }));
  expect(r.ok).toBe(true);
  if (r.ok) expect(r.data.bio).toBeNull();
});

test("faculty need only name + department; USN / year / LeetCode ignored", () => {
  const r = parseProfileForm(
    "faculty",
    form({ name: "Dr. Rao", branch: "MBA", bio: "" }),
  );
  expect(r.ok).toBe(true);
  if (!r.ok) return;
  expect(r.faculty).toBe(true);
  expect(r.data).toEqual({ name: "Dr. Rao", branch: "MBA", bio: null });
});

test("faculty still need a valid department", () => {
  const r = parseProfileForm("faculty", form({ name: "Dr. Rao", branch: "" }));
  expect(r.ok).toBe(false);
});

test("a student can't skip USN by claiming the faculty shape", () => {
  const r = parseProfileForm(
    "ajiet_student",
    form({ name: "Asha Rao", branch: "CSE" }),
  );
  expect(r.ok).toBe(false);
});

test("USN is stored uppercase without spaces; non-AJIET USN refused", () => {
  const ok = parseProfileForm(
    "member",
    form({ ...student, usn: " 4jk24ci123" }),
  );
  expect(ok.ok && !ok.faculty && ok.data.usn).toBe("4JK24CI123");
  const bad = parseProfileForm(
    "member",
    form({ ...student, usn: "1RV22CS001" }),
  );
  expect(bad.ok).toBe(false);
  if (!bad.ok) expect(bad.error).toContain("AJIET USN");
});

test("year 1 stores the roll number, padded and uppercase", () => {
  const r = parseProfileForm(
    "member",
    form({ ...student, year: "1", usn: "cs5a" }),
  );
  expect(r.ok).toBe(true);
  if (!r.ok || r.faculty) return;
  expect(r.data.usn).toBe("CS-05-A");
});

test("year 1 rejects a roll number from another department", () => {
  const r = parseProfileForm(
    "member",
    form({ ...student, year: "1", usn: "IC-43-C" }),
  );
  expect(r.ok).toBe(false);
  if (!r.ok) expect(r.error).toContain("CS-");
});

test("year 1 still accepts an already-issued USN", () => {
  const r = parseProfileForm("member", form({ ...student, year: "1" }));
  expect(r.ok).toBe(true);
});

test("year 2 rejects a roll number", () => {
  const r = parseProfileForm(
    "member",
    form({ ...student, year: "2", usn: "CS-14-A" }),
  );
  expect(r.ok).toBe(false);
  if (!r.ok) expect(r.error).toContain("AJIET USN");
});

test("MCA year 1 gets a roll number too", () => {
  const r = parseProfileForm(
    "member",
    form({ ...student, branch: "MCA", year: "1", usn: "MC-7-B" }),
  );
  expect(r.ok).toBe(true);
  if (!r.ok || r.faculty) return;
  expect(r.data.usn).toBe("MC-07-B");
});
