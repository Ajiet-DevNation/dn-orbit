// AJIET USN recognition — edge-safe (no imports) so it can run anywhere.
//
// AJIET (A J Institute of Engineering & Technology) USNs under VTU follow the
// shape `4JK<YY><CC><NNN>`:
//   4JK  — the constant AJIET college code
//   YY   — two-digit year of admission (e.g. 22)
//   CC   — two-letter course code (CS, CI, IC, ME, EC, …)
//   NNN  — three-digit serial
// The shape alone is checked, not the course code against a branch.

export const AJIET_USN_REGEX = /^4JK\d{2}[A-Z]{2}\d{3}$/i;

/** Oldest admission year still expected (alumni included). */
const FIRST_YEAR = 15;

export const AJIET_USN_MESSAGE =
  "Enter your AJIET USN, like 4JK24CS014 (4JK, year, course, 3 digits)";

// how a USN is stored: no spaces, uppercase
export function normalizeUsn(usn: string): string {
  return usn.replace(/\s+/g, "").toUpperCase();
}

/** True for a well-formed AJIET USN admitted from 2015 up to this year.
 *  Case and spaces are ignored. */
export function isAjietUsn(
  usn: string | null | undefined,
  now: Date = new Date(),
): boolean {
  if (!usn) return false;
  const v = normalizeUsn(usn);
  if (!AJIET_USN_REGEX.test(v)) return false;
  const yy = Number(v.slice(3, 5));
  return yy >= FIRST_YEAR && yy <= now.getUTCFullYear() % 100;
}

// First-years get their USN only after joining, so until then they give their
// class roll number and section instead: `<roll>-<section>`, like 014-A. The
// roll is 1–3 digits (stored padded to 3), the section one letter. Sections
// repeat across branches, so this ID is unique only within one branch.
const FIRST_YEAR_ID_REGEX = /^(\d{1,3})-([A-Z])$/;

export const FIRST_YEAR_ID_MESSAGE =
  "First-years: enter your roll number and section, like 014-A";

/** A student ID as it is stored: a USN normalized as usual, and a first-year
 *  Roll No-Section also padded to 3 digits (14-a → 014-A), so one student
 *  can't get past a duplicate check by typing it two ways. */
export function normalizeStudentId(id: string): string {
  const v = normalizeUsn(id);
  const m = FIRST_YEAR_ID_REGEX.exec(v);
  return m ? `${m[1].padStart(3, "0")}-${m[2]}` : v;
}

/** True for a well-formed first-year Roll No-Section, roll 1 to 999.
 *  Case, spaces and missing leading zeros are ignored. */
export function isFirstYearId(id: string | null | undefined): boolean {
  if (!id) return false;
  const m = FIRST_YEAR_ID_REGEX.exec(normalizeStudentId(id));
  return !!m && Number(m[1]) > 0;
}

/** Why a student ID is refused, or null when it is valid. A first-year must
 *  give a Roll No-Section, everyone else an AJIET USN. */
export function studentIdError(
  id: string,
  firstYear: boolean,
  now: Date = new Date(),
): string | null {
  if (firstYear) return isFirstYearId(id) ? null : FIRST_YEAR_ID_MESSAGE;
  return isAjietUsn(id, now) ? null : AJIET_USN_MESSAGE;
}
