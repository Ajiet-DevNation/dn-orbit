# First-year roll numbers in place of USN — design

Date: 2026-12-08

## Intent

First-year students do not have a VTU USN yet (it is issued after the first
semester), so on every form that asks for one they either guess or lie. When a
member says they are in year 1, the app should ask for their college **roll
number** instead, in the shape their department actually uses:

```
CS-14-A      CSE, roll 14, section A
IC-43-C      ICB, roll 43, section C
CV-23-B      CIVIL, roll 23, section B
IS-45-A      ISE, roll 45, section A
```

Everyone else keeps entering a USN (`4JK24CS014`).

## Where a student ID is entered today

| Surface | File | Has year? |
|---|---|---|
| Onboarding | `app/onboarding/page.tsx` | yes, radio row (below the ID) |
| Profile edit | `components/home/ProfileModal.tsx` | yes, select (below the ID) |
| Recruitment application | `app/(main)/recruitments/RecruitmentForm.tsx` | yes, select (same panel) |
| Event registration | `app/(main)/events/[id]/register/RegistrationForm.tsx` | **no** |

One validator, `isAjietUsn()` in `lib/usn.ts`, is used by all four server
paths (`lib/profile.ts`, `lib/recruitment.ts`, `lib/forms.ts`). Uniqueness is a
manual check (`usnTaken`, `lib/access.ts`); profile completeness is
`isProfileComplete` (`lib/roles.ts`).

## Goals

- Year 1 → the ID field becomes **ROLL NUMBER**, validated as
  `<department code>-<two digit roll>-<section>`.
- Year 2–4 (and any MCA/MBA year) → unchanged USN behaviour.
- Works on all four surfaces, including event registration for AJIET students
  who have no account.
- Nothing already stored is invalidated; nobody is forced to re-enter an ID.

## Non-goals

- No new DB column. The roll number is stored in the existing `usn` column
  (see *Approaches*).
- Organizer-defined "year of study" questions on an event form are untouched
  and stay separate from the new built-in year selector.
- No backfill of existing 1st years holding a `4JK…` ID.

## Approaches

**A. Store the roll number in `users.usn` (chosen).** `usn` is already the one
"student identity" string, read by the leaderboard, admin tables, exports,
uniqueness checks and `isProfileComplete`. Both shapes are a short ID; only the
validator has to learn the second shape. One column, no read-path churn.

**B. Add `users.rollNumber`, make `usn` non-required for year 1 (rejected).**
Cleaner data model, but every reader of `usn` (admin tables, `my-events`,
registrations, exports, uniqueness, profile-complete) would need
`usn ?? rollNumber`, and `registrations` has no place to hold it. Two sources
of truth for one identity, for no product gain.

**C. Accept either shape in one free-text field, no year logic (rejected).**
Simplest, but the field cannot tell a freshman to use their roll number, which
is the whole point of the request.

## Decisions

### Identifier model (`lib/usn.ts`, stays import-free)

- `DEPARTMENT_CODES` maps each branch in `BRANCHES` to its two-letter code:

  | Branch | Code | Branch | Code |
  |---|---|---|---|
  | CSE | CS | ECE | EC |
  | ISE | IS | MECH | ME |
  | AIML | CI | CIVIL | CV |
  | AIDS | AD | CSD | CD |
  | ICB | IC | MCA | MC |
  | | | MBA | MB |

  A unit test asserts the map and `BRANCHES` cover each other, so adding a
  branch later cannot silently produce `undefined-14-A`.

- `ROLL_NUMBER_REGEX = /^[A-Z]{2}-\d{2}-[A-Z]$/`, section A–Z.
- `normalizeStudentId()` uppercases, strips spaces, and regroups a loosely
  typed roll number: `cs 5 a`, `CS5A`, `CS-5-A` → `CS-05-A`. Rolls are padded
  to two digits. A USN passes through unchanged (same output as today's
  `normalizeUsn`).
- `isStudentId(id, year)`: in year 1 either a roll number **or** a USN is
  accepted — a first-year may already have been issued one, and a member who
  already stored a USN must still be able to save their profile. Every other
  year accepts a USN only. The form still asks first years for the roll
  number; the leniency is a server-side safety net, not a UI option.
- The department cross-check therefore runs only when the value is a roll
  number.
- MCA/MBA year 1 also gets a roll number, so the rule keys on year only.

### Server validation

- `lib/profile.ts` (onboarding + profile edit): object-level refine replaces
  the USN-only refine, message chosen by year; a year-1 roll number's
  department code must equal the code of the selected branch.
- `lib/recruitment.ts`: same refine, and the schema already has `branch` and
  `year`, so the same department cross-check applies.
- `lib/forms.ts` `validateSubmission`: new optional `year` argument; when the
  audience requires an ID and the registrant is not a member, a missing year is
  an error (`Select your year`). Year 1 validates the roll shape, otherwise the
  USN shape. An organizer's `usnPattern` (CTF) applies to USNs only — it is a
  format hint, not an access rule: an anonymous registrant can claim year 1 and
  submit a roll number instead. The roll shape is likewise structural (`CS-14-A`
  proves a format, not that the roll exists), so neither replaces an approval
  step.
- `lib/validation.ts` `registrationBodySchema`: `year` added, bounded 1–4.

### Event registration plumbing

- `RegistrationForm` shows **YEAR** above the ID field for AJIET students. A
  signed-in member's year is prefilled from their account and the field stays
  locked (it is their account identity), so the label still reads correctly.
- The register route already replaces a member's USN with `session.user.usn`;
  it now also reads the member's `year` from the DB so a first-year member's
  roll number validates.
- The year picker is **not persisted** on the registration row: it selects the
  ID format only. Organizers who want the year can keep asking for it as a form
  question.

### Per-surface UI

- Onboarding, profile edit: year picker moves **above** the ID field so the
  label flips before typing. Year 1 → label `ROLL NUMBER`, hint
  `Format: CS-14-A` (prefix from the selected branch); switching between
  year 1 and year 2+ clears an ID that no longer fits the shape, and changing
  branch rewrites the prefix of a stored roll number.
- Recruitment form: branch and year already precede the ID; only the label,
  placeholder and hint become conditional.
- Onboarding's duplicate `USN_REGEX` is deleted in favour of the shared
  validator, so the client and server cannot drift.

## Known limitation

Two students in the same department and section, one year apart, can share a
roll number (`CS-14-A`). Because only first years hold roll numbers the window
is small, but a member who keeps last year's roll number can block the next
batch's identical one. Rejected with the existing "already linked to another
member" message; they are expected to move to their USN in year 2.

## Testing

`bun test lib` — extend `lib/usn.test.ts` (normalise/pad, shape, department map
completeness), `lib/profile.test.ts` (year-1 roll accepted, wrong department
rejected, USN still accepted in year 2), `lib/recruitment.test.ts`, and
`lib/forms.test.ts` (year missing, year-1 roll, year-2 roll rejected).

## Open item

The `CD` (CSD), `MC` (MCA) and `MB` (MBA) codes are inferred — no existing row
or test in this repo carries them. They are the one thing to correct if the
college uses something else.
