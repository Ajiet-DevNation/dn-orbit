# First-year roll numbers Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** When a student says they are in year 1, every form that collects a
USN asks for a roll number instead, in the shape `CS-14-A`.

**Architecture:** One identifier module (`lib/usn.ts`) learns a second shape
and exposes `isStudentId(id, year)`, normalisation, labels, hints and a
reconcile helper. The three zod schemas (`profile`, `recruitment`, `forms`)
swap their USN-only refine for a year-aware one that also cross-checks a roll
number's department against the selected branch. Event registration gains a
year question; the four client forms move the year picker above the ID field
and switch label/placeholder/hint from the same helpers. The roll number is
stored in the existing `usn` column — no migration.

**Tech Stack:** Next.js 16 App Router, React 19, TypeScript strict, zod 4,
bun test, Biome.

**Spec:** `docs/superpowers/specs/2026-12-08-first-year-roll-numbers-design.md`

## Global Constraints

- `lib/usn.ts` has **no imports** (edge-safe; it runs in `proxy.ts`). The
  branch → code map is a plain literal there, kept honest by a test.
- TypeScript strict: no `any`, no non-null assertions without a comment.
- Named exports only (except `page.tsx` / `layout.tsx`).
- Tailwind utility classes only; no inline styles.
- No Prisma schema change, no migration.
- Read the design doc before starting; it carries the approved decisions.
- Every task ends with `bun test lib` green for the files it touched and a
  commit. Format with `bun run lint:fix` before committing.

## Review Focus

- A first-year who already stored a USN edits their bio — must save, not be
  blocked by the new year-1 rule (Task 2).
- `CS5A`, `cs 5 a` and `CS-5-A` all store as `CS-05-A` (Task 1).
- A typed ID no longer fits when the year changes — it is dropped, never
  submitted stale (Task 1, `reconcileStudentId`).
- An organizer's `usnPattern` (CTF) must not reject a first-year roll number
  (Task 4).
- An approved member with a roll number registering for a members-only event
  (Task 4).

---

### Task 1: Identifier model in `lib/usn.ts`

**Files:**
- Modify: `lib/usn.ts`
- Test: `lib/usn.test.ts`

**Interfaces:**
- Consumes: nothing (must stay import-free).
- Produces:
  - `DEPARTMENT_CODES: Record<string, string>`
  - `departmentCodeFor(branch: string | null | undefined): string | null`
  - `ROLL_NUMBER_REGEX: RegExp` (`/^[A-Z]{2}-\d{2}-[A-Z]$/`)
  - `normalizeStudentId(id: string): string`
  - `isRollNumber(id: string | null | undefined): boolean`
  - `isStudentId(id: string | null | undefined, year: number | null | undefined): boolean`
  - `studentIdLabel(year: number | null | undefined): string`
  - `studentIdHint(year: number | null | undefined, branch?: string | null): string`
  - `reconcileStudentId(id: string, year: number | null, branch: string | null): string`

- [ ] **Step 1: Write the failing tests**

Add to `lib/usn.test.ts` (import `BRANCHES` from `./recruitment` at the top;
there is no cycle — `usn.ts` imports nothing):

```ts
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
    for (const b of BRANCHES) expect(departmentCodeFor(b)).toMatch(/^[A-Z]{2}$/);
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
});
```

- [ ] **Step 2: Run the tests and see them fail**

Run: `bun test lib/usn.test.ts`
Expected: FAIL — `normalizeStudentId` / `isRollNumber` / `isStudentId` /
`studentIdLabel` / `studentIdHint` / `reconcileStudentId` / `departmentCodeFor`
are not exported.

- [ ] **Step 3: Implement the model in `lib/usn.ts`**

Keep the header comment and `AJIET_USN_REGEX` / `normalizeUsn` / `isAjietUsn`
as they are. Append:

```ts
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

export function departmentCodeFor(branch: string | null | undefined): string | null {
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
  const code = year === 1 && isRollNumber(id) ? departmentCodeFor(branch) : null;
  return code ? `${code}${id.slice(2)}` : id;
}
```

- [ ] **Step 4: Run the tests and see them pass**

Run: `bun test lib/usn.test.ts`
Expected: PASS (every existing `isAjietUsn` / `normalizeUsn` test still passes).

- [ ] **Step 5: Commit**

```bash
git add lib/usn.ts lib/usn.test.ts
git commit -m "feat(usn): add first-year roll-number identifiers"
```

---

### Task 2: Onboarding + profile-edit schema

**Files:**
- Modify: `lib/profile.ts`
- Test: `lib/profile.test.ts`

**Interfaces:**
- Consumes: `normalizeStudentId`, `isStudentId`, `isRollNumber`,
  `departmentCodeFor`, `studentIdHint`, `studentIdLabel` from Task 1.
- Produces: `parseProfileForm` unchanged in shape
  (`ParsedProfile`), but a year-1 roll number now parses; `StudentProfile.usn`
  is normalised either way.

- [ ] **Step 1: Write the failing tests**

Append to `lib/profile.test.ts`:

```ts
test("year 1 stores the roll number, padded and uppercase", () => {
  const r = parseProfileForm("member", form({ ...student, year: "1", usn: "cs5a" }));
  expect(r.ok).toBe(true);
  if (!r.ok || r.faculty) return;
  expect(r.data.usn).toBe("CS-05-A");
});

test("year 1 rejects a roll number from another department", () => {
  const r = parseProfileForm("member", form({ ...student, year: "1", usn: "IC-43-C" }));
  expect(r.ok).toBe(false);
  if (!r.ok) expect(r.error).toContain("CS-");
});

test("year 1 still accepts an already-issued USN", () => {
  const r = parseProfileForm("member", form({ ...student, year: "1" }));
  expect(r.ok).toBe(true);
});

test("year 2 rejects a roll number", () => {
  const r = parseProfileForm("member", form({ ...student, year: "2", usn: "CS-14-A" }));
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
```

- [ ] **Step 2: Run and see them fail**

Run: `bun test lib/profile.test.ts`
Expected: the year-1 roll tests FAIL with the AJIET USN message; the
mismatch test FAILs for the same reason, not the department copy.

- [ ] **Step 3: Implement in `lib/profile.ts`**

Import `departmentCodeFor`, `isRollNumber`, `isStudentId`,
`normalizeStudentId`, `studentIdHint` from `@/lib/usn` (keep
`AJIET_USN_MESSAGE` for the non-string message). Change `usn`'s transform to
`normalizeStudentId`, drop its `.refine(...)`, and extend the object:

```ts
const studentSchema = z
  .object({ /* name, branch, bio, usn, year, lc_username as today */ })
  .refine((v) => isValidYear(v.branch, v.year), YEAR_FOR_BRANCH_ISSUE)
  .superRefine((v, ctx) => {
    if (!isStudentId(v.usn, v.year)) {
      ctx.addIssue({ code: "custom", path: ["usn"], message: studentIdHint(v.year, v.branch) });
      return;
    }
    const code = departmentCodeFor(v.branch);
    if (v.year === 1 && code && isRollNumber(v.usn) && !v.usn.startsWith(`${code}-`)) {
      ctx.addIssue({
        code: "custom",
        path: ["usn"],
        message: `Roll numbers in ${v.branch} start with ${code}-`,
      });
    }
  });
```

- [ ] **Step 4: Run the tests**

Run: `bun test lib/profile.test.ts`
Expected: PASS, including the pre-existing USN tests.

- [ ] **Step 5: Commit**

```bash
git add lib/profile.ts lib/profile.test.ts
git commit -m "feat(profile): accept first-year roll numbers"
```

---

### Task 3: Recruitment application schema

**Files:**
- Modify: `lib/recruitment.ts`
- Test: `lib/recruitment.test.ts`

**Interfaces:**
- Consumes: Task 1 exports.
- Produces: `recruitmentApplicationSchema` unchanged in output type
  (`RecruitmentApplication.usn: string`), now year-aware.

- [ ] **Step 1: Write the failing tests**

Append to `lib/recruitment.test.ts`:

```ts
describe("first-year application", () => {
  test("year 1 stores a padded roll number", () => {
    const r = recruitmentApplicationSchema.safeParse({
      ...valid,
      year: "1",
      branch: "ISE",
      usn: "is 43 c",
    });
    expect(r.success).toBe(true);
    if (r.success) expect(r.data.usn).toBe("IS-43-C");
  });

  test("year 1 rejects a roll number from another department", () => {
    const r = recruitmentApplicationSchema.safeParse({
      ...valid,
      year: "1",
      branch: "CSE",
      usn: "IC-43-C",
    });
    expect(r.success).toBe(false);
    if (!r.success) expect(fieldErrors(r.error).usn).toContain("CS-");
  });

  test("year 2 rejects a roll number", () => {
    const r = recruitmentApplicationSchema.safeParse({ ...valid, usn: "CS-14-A" });
    expect(r.success).toBe(false);
    if (!r.success) expect(fieldErrors(r.error).usn).toContain("AJIET USN");
  });
});
```

- [ ] **Step 2: Run and see them fail**

Run: `bun test lib/recruitment.test.ts`
Expected: the first two FAIL (roll number rejected as a USN); the third
already passes.

- [ ] **Step 3: Implement in `lib/recruitment.ts`**

Import the Task 1 helpers beside the existing `./usn` import; change the
`usn` transform to `normalizeStudentId` and drop its `.refine(...)`; append
the same `.superRefine` shown in Task 2 to the end of the object schema chain
(the chain already ends with `.refine(isValidYear…)`). Message copy is
identical: `studentIdHint(v.year, v.branch)` and
`Roll numbers in ${v.branch} start with ${code}-`.

- [ ] **Step 4: Run the tests**

Run: `bun test lib/recruitment.test.ts`
Expected: PASS, including the existing "year 3 for MCA" loop that submits a
USN with `year: "1"`.

- [ ] **Step 5: Commit**

```bash
git add lib/recruitment.ts lib/recruitment.test.ts
git commit -m "feat(recruitment): accept first-year roll numbers"
```

---

### Task 4: Event-registration validator and body schema

**Files:**
- Modify: `lib/forms.ts`
- Modify: `lib/validation.ts`
- Test: `lib/forms.test.ts`

**Interfaces:**
- Consumes: `normalizeStudentId`, `isStudentId`, `isRollNumber`,
  `studentIdHint` from Task 1.
- Produces:
  - `ValidateArgs` gains `year?: number` (the year of study, 1–4)
  - `validateSubmission` sets `errors.year` when an ID is required from a
    non-member and no year was sent; a year-1 roll number validates and
    skips `usnPattern`
  - `registrationBodySchema` gains `year?: number` (coerced, 1–4)

- [ ] **Step 1: Write the failing tests**

In `lib/forms.test.ts`, give the year to the existing USN tests that must
keep passing (`"college usn pattern enforced when provided"` and the
`validate()` helper in `"AJIET audiences need a real AJIET USN"` — add
`year: 2`). Then append:

```ts
test("AJIET audiences need a year; year 1 takes a roll number", () => {
  const validate = (usn: string, year?: number) =>
    validateSubmission({
      audience: "college",
      schema: [],
      year,
      input: { name: "A", email: "a@b.com", usn },
    });

  expect(validate("CS-5-A", 1).value?.usn).toBe("CS-05-A");
  expect(validate("4JK24CS014").errors.year).toBeTruthy();
  expect(validate("CS-14-A", 2).errors.usn ?? "").toContain("AJIET USN");
});

test("an organizer's usn pattern does not reject a first-year roll number", () => {
  const r = validateSubmission({
    audience: "college",
    schema: [],
    year: 1,
    usnPattern: "^4JK\\d{2}[A-Z]{2}\\d{3}$",
    input: { name: "A", email: "a@b.com", usn: "CS-14-A" },
  });
  expect(r.ok).toBe(true);
  if (r.ok) expect(r.value.usn).toBe("CS-14-A");
});

test("an approved member's roll number passes a members-only event", () => {
  const r = validateSubmission({
    audience: "members",
    isMember: true,
    year: 1,
    schema: [],
    input: { name: "A", email: "a@b.com", usn: "IS-45-A" },
  });
  expect(r.ok).toBe(true);
});
```

- [ ] **Step 2: Run and see them fail**

Run: `bun test lib/forms.test.ts`
Expected: FAIL — `year` is not a known `ValidateArgs` key, the year-1 roll
number is rejected, and no `errors.year` is produced.

- [ ] **Step 3: Implement in `lib/forms.ts`**

Add `year?: number` to `ValidateArgs`. Import from `./usn`:
`isRollNumber`, `isStudentId`, `normalizeStudentId`, `studentIdHint`. Replace
the USN block inside `validateSubmission` with:

```ts
if (usnRequiredFor(audience, !!args.isMember)) {
  usn = normalizeStudentId(input.usn ?? "");
  if (!args.isMember && args.year == null) errors.year = "Select your year";
  if (!usn) {
    errors.usn = "USN / College ID is required";
  } else if (usn.length > MAX_USN_LEN) {
    errors.usn = "USN is too long";
  } else if (!isStudentId(usn, args.year)) {
    errors.usn = studentIdHint(args.year);
  } else if (
    !isRollNumber(usn) && // a roll number has no USN pattern to satisfy
    args.usnPattern &&
    isSafePattern(args.usnPattern)
  ) {
    try {
      if (!new RegExp(args.usnPattern).test(usn)) errors.usn = "USN format is invalid";
    } catch {
      // An invalid admin-supplied pattern should not block submission.
    }
  }
}
```

In `lib/validation.ts`, add to `registrationBodySchema`:

```ts
year: z.coerce.number().int().min(1).max(4).optional(),
```

with a one-line comment: the year picks the ID format and is not stored.

- [ ] **Step 4: Run the tests**

Run: `bun test lib/forms.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add lib/forms.ts lib/validation.ts lib/forms.test.ts
git commit -m "feat(forms): year-aware student ID validation"
```

---

### Task 5: Event registration end to end

**Files:**
- Modify: `app/api/events/[id]/register/route.ts`
- Modify: `app/(main)/events/[id]/register/page.tsx`
- Modify: `app/(main)/events/[id]/register/RegistrationForm.tsx`

**Interfaces:**
- Consumes: `studentIdLabel`, `studentIdHint`, `normalizeStudentId`,
  `reconcileStudentId` (Task 1); `ValidateArgs.year` (Task 4);
  `registrationBodySchema.year` (Task 4).
- Produces: `RegistrationForm` prop `prefill` becomes
  `{ name: string; email: string; usn?: string; year?: number | null } | null`.

- [ ] **Step 1: Server — give members a year in the route**

In `route.ts`, replace the `isApproved` call (line ~66) with one lookup and
drop the now-unused import:

```ts
const member =
  needsMemberCheck && session
    ? await db.user.findUnique({
        where: { id: session.user.id },
        select: { status: true, year: true },
      })
    : null;
const approvedMember = member?.status === "approved";
```

Pass the year to the validator:

```ts
const result = validateSubmission({
  audience,
  isMember,
  schema,
  year: isMember ? (member?.year ?? undefined) : body.year,
  input,
});
```

- [ ] **Step 2: Page — prefills a member's year**

In `page.tsx`, after `isMember` is computed, add:

```ts
const memberYear =
  isMember && session
    ? ((await db.user.findUnique({
        where: { id: session.user.id },
        select: { year: true },
      }))?.year ?? null)
    : null;
```

and pass `year: memberYear` inside `prefill` (keep the existing `usn` line).

- [ ] **Step 3: Form — year question, dynamic label, year in the body**

In `RegistrationForm.tsx`:
- widen the `prefill` type as in Interfaces;
- `const [year, setYear] = useState<number | null>(prefill?.year ?? null);`
- add the 8-bit `Select` import;
- next to `usnLocked`, compute `const askYear = showUsn && !isMember;` and
  `const effectiveYear = isMember ? (prefill?.year ?? null) : year;`
- send the year: body `JSON.stringify({ name, email, usn, year: year ?? undefined, responses })`
  — `undefined` drops the key so `z.coerce.number()` never sees `null`;
- render, above the USN `FieldCard`, a `FieldCard` labelled `YEAR` with the
  `errors.year` error, containing:

```tsx
<Select
  value={year == null ? "" : String(year)}
  onValueChange={(v) => {
    const next = Number(v);
    setYear(next);
    setUsn((u) => reconcileStudentId(u, next, null));
    clearError("usn");
    clearError("year");
  }}
>
  <SelectTrigger id="reg-year" aria-invalid={!!errors.year}>
    <SelectValue placeholder="Select year" />
  </SelectTrigger>
  <SelectContent className="z-[200] dark">
    {YEARS.map((y) => (
      <SelectItem key={y} value={String(y)}>{`YEAR ${y}`}</SelectItem>
    ))}
  </SelectContent>
</Select>
```

  (`YEARS` from `@/lib/recruitment`; wrap the block in `{askYear && …}`.)
- label/hint/placeholder become dynamic:
  `label={studentIdLabel(effectiveYear)}`,
  `description={usnLocked ? "Linked to your account." : studentIdHint(effectiveYear)}`,
  `placeholder={effectiveYear === 1 ? "CS-14-A" : "e.g. 4JK24CS014"}`;
- `onChange` uses `normalizeStudentId`.

- [ ] **Step 4: Verify types, lint and the shared validator**

Run: `bunx tsc --noEmit && bun run lint && bun test lib/forms.test.ts`
Expected: no type errors, no Biome errors, tests PASS.

- [ ] **Step 5: Smoke-check in the browser**

Run `bun run dev`, open an AJIET-only event's registration page. Pick YEAR 1:
label reads `ROLL NUMBER`, hint mentions `CS-14-A`, `cs5a` becomes `CS-05-A`
on submit. Switch to YEAR 2: the ID clears and the label/hint return to USN.
Sign in as an approved member on a members-only event: no year question, the
field is locked and labelled from the account's year.

- [ ] **Step 6: Commit**

```bash
git add "app/api/events/[id]/register/route.ts" \
  "app/(main)/events/[id]/register/page.tsx" \
  "app/(main)/events/[id]/register/RegistrationForm.tsx"
git commit -m "feat(events): ask AJIET students their year and roll number"
```

---

### Task 6: Onboarding form

**Files:**
- Modify: `app/onboarding/page.tsx`

**Interfaces:**
- Consumes: Task 1 exports; the server side is already Task 2.
- Produces: nothing other tasks use.

- [ ] **Step 1: Swap the local regex for the shared validator**

Delete `const USN_REGEX = ...`. In `validate()`, replace
`if (!USN_REGEX.test(fields.usn)) e.usn = "FORMAT: 4AL22CS001";` with:

```ts
const y = fields.year ? Number(fields.year) : null;
const code = departmentCodeFor(fields.branch);
if (!isStudentId(fields.usn, y)) {
  e.usn = studentIdHint(y, fields.branch);
} else if (y === 1 && code && isRollNumber(fields.usn) && !fields.usn.startsWith(`${code}-`)) {
  e.usn = `ROLL NUMBERS IN ${fields.branch} START WITH ${code}-`;
}
```

- [ ] **Step 2: Move the year picker above the ID field**

Cut the `{!isFaculty && (… year radiogroup …)}` block and paste it between the
branch block and the ID block. Reorder so the DOM reads: FULL NAME → BRANCH →
YEAR → ID → LEETCODE → BIO → GITHUB.

- [ ] **Step 3: Make the ID field year-aware**

Replace the label/placeholder/onChange with:

```tsx
<Label htmlFor="usn">{studentIdLabel(y)}</Label>
<Input
  id="usn"
  placeholder={y === 1 ? `${departmentCodeFor(branch) ?? "CS"}-14-A` : "4JK24CS014"}
  value={usn}
  onChange={(e: React.ChangeEvent<HTMLInputElement>) =>
    setUsn(normalizeStudentId(e.target.value))
  }
  className="[&_input]:uppercase"
  aria-invalid={!!fieldErrors.usn}
/>
```

where `const y = year ? Number(year) : null;` is computed in the component.

- [ ] **Step 4: Keep the ID valid when the year or branch changes**

Replace `pickBranch` and add `pickYear`:

```ts
const pickBranch = (b: string) => {
  const nextYear = year && !isValidYear(b, Number(year)) ? "" : year;
  setBranch(b);
  setYear(nextYear);
  setUsn((u) => reconcileStudentId(u, nextYear ? Number(nextYear) : null, b));
};

const pickYear = (y: string) => {
  setYear(y);
  setUsn((u) => reconcileStudentId(u, Number(y), branch));
};
```

Use `pickYear` for the radio group's `onChange`.

- [ ] **Step 5: Verify**

Run: `bunx tsc --noEmit && bun run lint`
Expected: PASS. Manual: year 2 shows `USN` / `4JK24CS014`; year 1 shows
`ROLL NUMBER` / `CS-14-A` for CSE, and switching branch to ISE while a roll
number is typed rewrites it to `IS-…`.

- [ ] **Step 6: Commit**

```bash
git add app/onboarding/page.tsx
git commit -m "feat(onboarding): year-aware USN or roll number field"
```

---

### Task 7: Profile edit modal

**Files:**
- Modify: `components/home/ProfileModal.tsx`

**Interfaces:**
- Consumes: Task 1 exports; server side is Task 2.
- Produces: nothing other tasks use.

- [ ] **Step 1: Move the ID field below branch/year**

Cut the `pm-usn` block out of the `<>` that also holds LeetCode, and paste it
after the branch/year grid (keep LeetCode where it was). Keep the
`{!isFaculty && …}` guard.

- [ ] **Step 2: Year-aware label, hint, normalisation**

```tsx
<div className="grid gap-2">
  <Label htmlFor="pm-usn">{studentIdLabel(yearNum)}</Label>
  <Input
    id="pm-usn"
    value={usn}
    placeholder={yearNum === 1 ? `${departmentCodeFor(branch) ?? "CS"}-14-A` : "4JK24CS014"}
    onChange={(e) => setUsn(normalizeStudentId(e.target.value))}
  />
  <p className="text-[10px] leading-relaxed text-muted-foreground">
    {yearNum === 1 ? studentIdHint(1, branch) : "4JK, admission year, course, 3 digits"}
  </p>
</div>
```

with `const yearNum = year ? Number(year) : null;` in the component.

- [ ] **Step 3: Keep the ID valid when year/branch change**

```ts
const pickBranch = (b: string) => {
  const nextYear = year && !isValidYear(b, Number(year)) ? "" : year;
  setBranch(b);
  setYear(nextYear);
  setUsn((u) => reconcileStudentId(u, nextYear ? Number(nextYear) : null, b));
};

const pickYear = (y: string) => {
  setYear(y);
  setUsn((u) => reconcileStudentId(u, Number(y), branch));
};
```

and use `pickYear` in the year `Select` (`onValueChange`).

- [ ] **Step 4: Verify**

Run: `bunx tsc --noEmit && bun run lint`
Expected: PASS. Manual: open EDIT PROFILE as a year-2 member (USN label) and
as a year-1 member (ROLL NUMBER, prefilled `CS-…` if stored).

- [ ] **Step 5: Commit**

```bash
git add components/home/ProfileModal.tsx
git commit -m "feat(profile): year-aware USN or roll number in edit modal"
```

---

### Task 8: Recruitment application form

**Files:**
- Modify: `app/(main)/recruitments/RecruitmentForm.tsx`

**Interfaces:**
- Consumes: Task 1 exports; server side is Task 3.
- Produces: nothing other tasks use.

- [ ] **Step 1: Add the label/placeholder/hint helpers**

Import `departmentCodeFor`, `normalizeStudentId`, `reconcileStudentId`,
`studentIdHint`, `studentIdLabel`. In the component:

```ts
const usnYear = values.year ? Number(values.year) : null;
const labelFor = (k: Key) => (k === "usn" ? studentIdLabel(usnYear) : FIELDS[k].label);
```

- [ ] **Step 2: Render the conditional copy**

- In the review panel, use `labelFor(k)` instead of `FIELDS[k].label`.
- Give the local `Field` component a `hint?: string` prop rendered under the
  children in `text-xs text-muted-foreground`.
- Pass `hint={k === "usn" && usnYear === 1 ? studentIdHint(1, values.branch) : undefined}`
  and `label={labelFor(k)}`.
- In `control(k)`, for `k === "usn"` use
  `placeholder={usnYear === 1 ? `${departmentCodeFor(values.branch) ?? "CS"}-14-A` : f.placeholder}`
  and `onChange={(e) => set("usn")(normalizeStudentId(e.target.value))}`.

- [ ] **Step 3: Keep the ID valid when branch/year change**

In `set()`, after the existing branch → year clearing, add:

```ts
if (key === "branch" || key === "year")
  next.usn = reconcileStudentId(next.usn, next.year ? Number(next.year) : null, next.branch);
```

- [ ] **Step 4: Verify**

Run: `bunx tsc --noEmit && bun run lint && bun test lib`
Expected: PASS. Manual on `/recruitments`: choose CSE + YEAR 1 → label
`ROLL NUMBER`, hint `…CS-14-A`, `cs5a` stored as `CS-05-A`; choose YEAR 2 →
USN copy returns and a roll number already typed is cleared.

- [ ] **Step 5: Commit**

```bash
git add "app/(main)/recruitments/RecruitmentForm.tsx"
git commit -m "feat(recruitment): year-aware USN or roll number field"
```

---

### Task 9: Whole-branch verification

**Files:** none.

- [ ] **Step 1: Run the full gate**

```bash
bun test lib && bunx tsc --noEmit && bun run lint
```

Expected: all tests pass, no type errors, Biome clean.

- [ ] **Step 2: Check no surface was missed**

```bash
grep -rn "USN_REGEX\|normalizeUsn(" app components lib --include=*.tsx --include=*.ts
```

Expected: `normalizeUsn` only in `lib/usn.ts` (definition), its tests, and
`normalizeStudentId`'s implementation — every form calls
`normalizeStudentId`. No `USN_REGEX` outside `lib/usn.ts`.

- [ ] **Step 3: Commit anything left**

```bash
git status --short
git add -A && git commit -m "chore: first-year roll numbers verification"
```

(Only if the gate produced fixes.)
