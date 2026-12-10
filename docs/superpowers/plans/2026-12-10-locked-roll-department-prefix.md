# Locked Department Prefix Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The department code in a first-year roll number is derived from the student's branch/department, rendered outside the editable input, and cannot be typed over — on onboarding, profile edit, recruitment, and event registration.

**Architecture:** `lib/usn.ts` gains pure helpers that treat the roll number as a locked prefix + editable suffix while the stored value remains the full canonical `IC-01-G`. A shared `RollNumberInput` component renders prefix + suffix in the standard field frame. Event registration gains a department dropdown (non-members) / account branch (members) feeding the same helpers and a new `branch` argument on the forms validator.

**Tech Stack:** Next.js 16 App Router, React 19, TypeScript strict, zod 4, Tailwind v4, Bun tests (`bun test lib`).

**Spec:** `docs/superpowers/specs/2026-12-10-locked-roll-department-prefix-design.md`

## Global Constraints

- No DB/migration changes: roll numbers stay in the existing `usn` column.
- `lib/usn.ts` stays import-free (edge-safe, runs in `proxy.ts`).
- Named exports for components; Tailwind utilities only; no `any`.
- Verify with `bun test lib`, `bunx tsc --noEmit`, `bun run lint` (Biome) after every task; commit per task.
- Existing wrong-prefix rows in the DB are out of scope (spec non-goals).

## Review Focus

- Pasting/typing a full wrong-code roll (`CS-01-G`) into the suffix box for branch ICB → stored `IC-01-G`, prefix replaced not rejected.
- Pasting an issued USN (`4JK24CS014`) into a year-1 locked box → passes through unchanged and the field flips to free USN mode; still valid.
- Switching branch mid-typing with a partial suffix (`IC-1`) → prefix swaps, suffix retained (`EC-1`), not cleared.
- Year-1 event registration by a non-member with no department chosen → `branch` error ("Select your department"); no `CS` placeholder default remains anywhere (grep).
- A member whose account roll has a legacy wrong prefix → profile edit heals it to the branch code on save; event validator rejects the mismatch until then.
- Switching year 1 → 2 still clears a roll number (existing `reconcileStudentId` tests stay green).

---

### Task 1: Locked-prefix helpers in `lib/usn.ts`

**Files:**
- Modify: `lib/usn.ts`
- Test: `lib/usn.test.ts`

**Interfaces:**
- Consumes: existing `departmentCodeFor`, `normalizeStudentId`, `isAjietUsn`, `isRollNumber`, `isStudentId`.
- Produces:
  - `withDepartmentPrefix(raw: string, branch: string | null | undefined): string`
  - `rollNumberSuffix(id: string, branch?: string | null): string`
  - `usesLockedRollPrefix(id: string, year: number | null | undefined, branch: string | null | undefined): boolean`
  - Enhanced `reconcileStudentId(id, year, branch)` (same signature).
  - `studentIdHint(1)` with no branch no longer defaults to a `CS-14-A` example.

- [ ] **Step 1: Write failing tests** in the `roll numbers` describe:

```ts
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
```

Also update the hint test: `studentIdHint(1)` no longer contains `CS-14-A`; expect it to contain `14-A` (new copy: "Enter your roll number and section, like 14-A, after selecting your department").

- [ ] **Step 2: Run to verify failure**

Run: `bun test lib/usn.test.ts`
Expected: FAIL (new exports undefined / hint mismatch).

- [ ] **Step 3: Implement**

In `lib/usn.ts` after `normalizeStudentId`:

- `withDepartmentPrefix(raw, branch)`: `code = departmentCodeFor(branch)`; if no code return `normalizeStudentId(raw)`. Strip spaces/uppercase. `""` → `""`. `isAjietUsn(v)` → `v`. Strip one leading typed code when followed by a digit: `v.replace(/^[A-Z]{2}-?(?=\d)/, "")`. If the remainder matches `/^(\d{1,2})-([A-Z])$/` or `/^(\d{1,2})([A-Z])$/` → `` `${code}-${digits.padStart(2,"0")}-${letter}` ``. Otherwise return `` `${code}-${remainder}` `` (partial/garbage preserved for the validator to judge).
- `rollNumberSuffix(id, branch = null)`: `const v = normalizeStudentId(id)`; if `v` starts with `` `${departmentCodeFor(branch)}-` `` (when code known) or `isRollNumber(v)`, return `v.slice(3)`; else return `v`.
- `usesLockedRollPrefix(id, year, branch)`: `year === 1 && !!departmentCodeFor(branch) && !isAjietUsn(id)`.
- `reconcileStudentId`: keep the USN path (issued USN returns normalized unchanged for any year; non-USN with year ≠ 1 → `""`). For year 1 with a code: compute suffix via the same leading-code strip on the normalized value; if suffix matches `/^\d{1,2}-?[A-Z]?$/` return `withDepartmentPrefix(id, branch)`, else `""`. Year 1 with no code: return normalized id if `isStudentId(id, 1)` else `""` (current behavior).
- `studentIdHint` no-branch year-1 copy: `"Enter your roll number and section, like 14-A, after selecting your department"`.

- [ ] **Step 4: Run tests** — `bun test lib/usn.test.ts` PASS; then `bun test lib` PASS (hint copy change may touch other tests' expectations — update only expectations that pinned the old CS copy).

- [ ] **Step 5: Commit** — `feat(usn): locked department prefix helpers for roll numbers`

### Task 2: Event validator learns the branch (`lib/forms.ts`, `lib/validation.ts`)

**Files:**
- Modify: `lib/forms.ts` (`ValidateArgs`, `validateSubmission` ID block ~line 306)
- Modify: `lib/validation.ts` (`registrationBodySchema` line 286; extend the `./recruitment` import at line 4 with `BRANCHES`)
- Test: `lib/forms.test.ts` (`first-year student IDs` describe), `lib/validation.test.ts` if it covers `registrationBodySchema`

**Interfaces:**
- Consumes: `departmentCodeFor`, `isRollNumber` from `lib/usn.ts`.
- Produces: `ValidateArgs.branch?: string` — department/branch whose code a year-1 roll number must start with; `registrationBodySchema.branch` (enum of `BRANCHES`, optional, not stored).

- [ ] **Step 1: Write failing tests**

Update the three existing year-1 cases to pass `branch` (`"CSE"` for the `CS-…` cases, `"ISE"` for the member `IS-45-A` case), then add:

```ts
test("year 1 roll number must start with the department's code", () => {
  const r = validateSubmission({
    audience: "college", schema: [], year: 1, branch: "CSE",
    input: { name: "A", email: "a@b.com", usn: "IC-14-A" },
  });
  expect(r.ok).toBe(false);
  expect(r.errors.usn).toContain("start with CS-");
});

test("non-member year 1 needs a department; members are exempt", () => {
  const anon = validateSubmission({
    audience: "college", schema: [], year: 1,
    input: { name: "A", email: "a@b.com", usn: "IC-14-A" },
  });
  expect(anon.ok).toBe(false);
  expect(anon.errors.branch).toBeTruthy();

  const member = validateSubmission({
    audience: "members", isMember: true, schema: [], year: 1, branch: "ICB",
    input: { name: "A", email: "a@b.com", usn: "IC-14-A" },
  });
  expect(member.ok).toBe(true);
});
```

- [ ] **Step 2: Run to verify failure** — `bun test lib/forms.test.ts` FAIL.

- [ ] **Step 3: Implement**

`lib/forms.ts`: import `departmentCodeFor`; add `branch?: string` to `ValidateArgs` with a doc comment ("Picks/locks the roll-number prefix; not stored"). In the ID block, before the `!usn` chain:

```ts
if (!args.isMember && args.year === 1 && !args.branch)
  errors.branch = "Select your department";
```

Extend the else-if chain after the `isStudentId` check:

```ts
} else if (
  args.year === 1 &&
  args.branch &&
  isRollNumber(usn) &&
  departmentCodeFor(args.branch) &&
  !usn.startsWith(`${departmentCodeFor(args.branch)}-`)
) {
  errors.usn = `Roll numbers in ${args.branch} start with ${departmentCodeFor(args.branch)}-`;
}
```

(place before the `usnPattern` branch; error keys must stay `branch`/`usn` so the form can render them).

`lib/validation.ts`: add to `registrationBodySchema`:
`branch: z.enum(BRANCHES).optional(),` with comment "Picks/locks the roll-number prefix; not stored on the row." (mirror the `year` comment).

- [ ] **Step 4: Run tests** — `bun test lib` PASS.

- [ ] **Step 5: Commit** — `feat(forms): require department for first-year event roll numbers`

### Task 3: `RollNumberInput` component

**Files:**
- Create: `components/ui/roll-number-input.tsx`

**Interfaces:**
- Consumes: `FIELD_FRAME`, `FIELD_FRAME_SIDES`, `FIELD_TEXT` from `components/ui/8bit-input`, `cn` from `lib/utils`.
- Produces: `RollNumberInput` — props `{ id: string; code: string; value: string; onChange: (suffix: string) => void; placeholder?: string; invalid?: boolean; disabled?: boolean; describedBy?: string; autoCapitalize?: string }`. `value`/`onChange` carry only the editable suffix; the stored full value stays in the parent's state.

- [ ] **Step 1: Implement** the component: outer div with `FIELD_FRAME` + `"!p-0"`; an `aria-hidden` span showing `` `${code}-` `` styled with `FIELD_TEXT` + `flex items-center pl-3.5 pr-1 select-none text-muted-foreground`; a plain `<input>` with the same inner classes as `Input8Bit`'s (`h-11 min-w-0 flex-1 rounded-none border-none bg-transparent px-1 shadow-none ring-0 focus-visible:ring-0` + `FIELD_TEXT`), `aria-invalid`, `aria-describedby={describedBy}`, and `aria-label={Roll number and section. Department prefix ${code} is fixed.}`; closing `FIELD_FRAME_SIDES` overlay div. Named export, no `"use client"` needed unless the file gains hooks (it must not).

- [ ] **Step 2: Verify** — `bunx tsc --noEmit && bun run lint` clean (no component test harness in this repo; behavior is pinned by Task 1 tests + Task 6 review).

- [ ] **Step 3: Commit** — `feat(ui): RollNumberInput with a fixed department prefix`

### Task 4: Wire the three branch-known forms

**Files:**
- Modify: `app/onboarding/page.tsx` (ID field ~line 319)
- Modify: `components/home/ProfileModal.tsx` (ID field ~line 291; `usn` state initializer line 80)
- Modify: `app/(main)/recruitments/RecruitmentForm.tsx` (`control()` usn branch ~line 409)

**Interfaces:**
- Consumes: `RollNumberInput`, `withDepartmentPrefix`, `rollNumberSuffix`, `usesLockedRollPrefix` (Task 1/3); existing `reconcileStudentId` in `pickBranch`/`pickYear` (now partial-aware).
- Produces: no new interfaces.

- [ ] **Step 1: Onboarding.** ID field: when `usesLockedRollPrefix(usn, yearNum, branch)`, render
`RollNumberInput` with `code={departmentCodeFor(branch) ?? ""}` (the locked-mode guard guarantees a code), `value={rollNumberSuffix(usn, branch)}`, `placeholder="01-G"`, `invalid={!!fieldErrors.usn}`, `onChange={(s) => setUsn(withDepartmentPrefix(s, branch))}`. Else render the existing `Input`, with year-1 placeholder `"14-A"` (drop the `?? "CS"` default) and USN placeholder otherwise. `pickBranch`/`pickYear` unchanged (reconcile now keeps partials).

- [ ] **Step 2: ProfileModal.** Same locked/free split for `pm-usn`. Heal a legacy wrong-prefix account value at init: `useState(() => isRollNumber(profile.usn) ? reconcileStudentId(profile.usn, profile.year, profile.branch) : profile.usn)`. Hint line: roll hint only when `yearNum === 1 && !isAjietUsn(usn)`, else the existing USN helper text.

- [ ] **Step 3: RecruitmentForm.** In `control()`, before the generic `Input` return, add the locked branch for `k === "usn"` using `values.usn`/`values.branch`/`usnYear` and `invalid`/`describedBy`; `onChange={(s) => set("usn")(withDepartmentPrefix(s, values.branch))}`. Generic-path placeholder for year 1 without a locked box: `"14-A"` (no CS default); issued-USN values keep `f.placeholder`. The existing `set()` reconcile on branch/year already handles prefix swaps.

- [ ] **Step 4: Verify** — `bunx tsc --noEmit && bun run lint && bun test lib` clean. Manual check (dev server): on `/recruitments`, pick branch ICB + year 1, type `01g` → box shows `IC-` locked + `01-G`; switch branch to ECE → prefix flips, suffix kept.

- [ ] **Step 5: Commit** — `feat(forms): lock roll-number prefix to the chosen branch`

### Task 5: Event registration end-to-end

**Files:**
- Modify: `app/(main)/events/[id]/register/page.tsx` (member lookup ~line 95, prefill ~line 230)
- Modify: `app/api/events/[id]/register/route.ts` (member lookup select line 71; `validateSubmission` call ~line 134)
- Modify: `app/(main)/events/[id]/register/RegistrationForm.tsx` (prefill type ~line 88, state ~line 110, year select ~line 469, ID field ~line 502, `submitDetails` ~line 269)

**Interfaces:**
- Consumes: `ValidateArgs.branch` + `registrationBodySchema.branch` (Task 2), `RollNumberInput` (Task 3), helpers (Task 1), `BRANCHES` from `lib/recruitment` (extend the existing `YEARS` import).
- Produces: `prefill.branch?: string | null` on `RegistrationForm` props.

- [ ] **Step 1: Page.** Member lookup selects `{ year: true, branch: true }`; pass `branch` into prefill beside `year`.

- [ ] **Step 2: Route.** Member lookup selects `{ status: true, year: true, branch: true }`; pass `branch: isMember ? (member?.branch ?? undefined) : body.branch` to `validateSubmission`. Comment: a member's branch comes from their account, never the body.

- [ ] **Step 3: RegistrationForm.**
  - Prefill type gains `branch?: string | null`. State: `const [branch, setBranch] = useState(prefill?.branch ?? "");` `const effectiveBranch = isMember ? (prefill?.branch ?? null) : (branch || null);`
  - Department dropdown: render when `askYear && year === 1` (non-members only), between the year and ID cards; `FieldCard` label `DEPARTMENT`, required, `error={errors.branch}`, options `BRANCHES`; `onValueChange`: `setBranch(v); setUsn((u) => reconcileStudentId(u, 1, v)); clearError("usn"); clearError("branch");`
  - Year `onValueChange`: pass `branch || null` to `reconcileStudentId` (currently `null`).
  - ID field: when `!usnLocked && usesLockedRollPrefix(usn, effectiveYear, effectiveBranch)`, render `RollNumberInput` (`id="reg-usn"`, placeholder `"01-G"`, `invalid={!!errors.usn}`, suffix onChange → `setUsn(withDepartmentPrefix(s, effectiveBranch))` + `clearError("usn")`). Else existing `Input` with placeholder: issued-USN value or year ≠ 1 → `"e.g. 4JK24CS014"`; year 1 without department yet → `"14-A"`.
  - `description`: `studentIdHint(effectiveYear, effectiveBranch)` (pass branch so the example follows the department).
  - `submitDetails`: `validateSubmission` gets `branch: effectiveBranch ?? undefined`; POST body gets `branch: isMember ? undefined : (branch || undefined)`.

- [ ] **Step 4: Verify** — `bunx tsc --noEmit && bun run lint && bun test lib` clean; grep proof: `grep -rn '"CS"' app components --include=*.tsx` shows no CS placeholder/default left in ID fields. Manual check (dev server, anonymous): year 1 → department required error if skipped; pick ICB → locked `IC-`, type `01g` → stored value `IC-01-G`.

- [ ] **Step 5: Commit** — `feat(events): department dropdown locks first-year roll prefix`

### Task 6: Whole-branch gate and review

- [ ] **Step 1:** `bun test lib && bunx tsc --noEmit && bun run lint` — all clean.
- [ ] **Step 2:** Fresh-context review of the branch diff against the spec (mismatch paths, member exemption, partial-typing behavior, any leftover CS default).
- [ ] **Step 3:** Push branch, open PR describing the Abhinand case, the four surfaces, and the out-of-scope existing-row data fix.
