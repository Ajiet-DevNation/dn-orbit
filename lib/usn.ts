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
