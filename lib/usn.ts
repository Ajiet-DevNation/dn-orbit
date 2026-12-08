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

// ── First-year roll numbers ──────────────────────────────────────────────────
//
// A first year has no USN yet, so the forms ask for their college roll number
// instead: department code, two-digit roll, section (`CS-14-A`). Both shapes
// share the `usn` column, so they share one normaliser and one predicate.

// Two-letter department codes freshmen write in their roll number. Keys are
// the BRANCHES values (lib/recruitment.ts); a test keeps the two in sync, so
// adding a branch without a code cannot silently become `undefined-14-A`.
export const DEPARTMENT_CODES: Record<string, string> = {
  CSE: "CS",
  ISE: "IS",
  AIML: "CI",
  AIDS: "AD",
  ICB: "IC",
  ECE: "EC",
  MECH: "ME",
  CIVIL: "CV",
  CSD: "CD",
  MCA: "MC",
  MBA: "MB",
};

export function departmentCodeFor(
  branch: string | null | undefined,
): string | null {
  return branch ? (DEPARTMENT_CODES[branch] ?? null) : null;
}

export const ROLL_NUMBER_REGEX = /^[A-Z]{2}-\d{2}-[A-Z]$/;

// Loose input, one canonical output: "cs5a", "CS 5 a" and "CS-5-A" all
// become "CS-05-A". A USN never matches (it starts with a digit), so it
// passes through unchanged.
const ROLL_LOOSE = /^([A-Z]{2})-?(\d{1,2})-?([A-Z])$/;

export function normalizeStudentId(id: string): string {
  const v = id.replace(/\s+/g, "").toUpperCase();
  const m = ROLL_LOOSE.exec(v);
  return m ? `${m[1]}-${m[2].padStart(2, "0")}-${m[3]}` : v;
}

export function isRollNumber(id: string | null | undefined): boolean {
  if (!id) return false;
  return ROLL_NUMBER_REGEX.test(normalizeStudentId(id));
}

/** Year 1 asks for a roll number, but an already-issued USN is still valid
 *  (see the design doc: an existing first year must keep saving). */
export function isStudentId(
  id: string | null | undefined,
  year: number | null | undefined,
): boolean {
  if (!id) return false;
  return year === 1 ? isRollNumber(id) || isAjietUsn(id) : isAjietUsn(id);
}

export function studentIdLabel(year: number | null | undefined): string {
  return year === 1 ? "ROLL NUMBER" : "USN";
}

export function studentIdHint(
  year: number | null | undefined,
  branch: string | null | undefined = null,
): string {
  if (year !== 1) return AJIET_USN_MESSAGE;
  const code = departmentCodeFor(branch);
  return code
    ? `Enter your roll number, like ${code}-14-A (department, roll, section)`
    : "Enter your roll number, like CS-14-A (department initials, roll, section)";
}

/** What the ID field keeps when the year or branch changes: a roll number's
 *  prefix follows the new branch, and an ID that no longer fits the new year
 *  is cleared so a stale shape is never submitted. */
export function reconcileStudentId(
  id: string,
  year: number | null,
  branch: string | null,
): string {
  if (!id || !isStudentId(id, year)) return "";
  // isStudentId accepts loose input, so never slice the raw string: normalise
  // first, then rewrite only the prefix.
  const v = normalizeStudentId(id);
  const code = year === 1 && isRollNumber(v) ? departmentCodeFor(branch) : null;
  return code ? `${code}${v.slice(2)}` : v;
}
