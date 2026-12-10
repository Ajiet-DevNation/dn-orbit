# Locked department prefix on first-year roll numbers

Status: approved approach (department dropdown on events). Small change.

## Problem

A first-year ICB student registered for an event with roll number `CS-01-G`:
branch ICB, USN `CS-01-G`. The event form has no department question — it
asks year, then a free-text ID field whose placeholder/hint hardcode the
example `CS-14-A` — so non-CS students copy the `CS-` prefix, and the server
cannot catch it because it never receives their branch. On the branch-known
forms (onboarding, profile edit, recruitment) the server already rejects a
mismatched prefix, but the prefix is editable text and defaults to `CS-`
before a branch is picked, so students type `CS-` first and are corrected
only at submit.

A wrong prefix is not cosmetic: duplicate checks key on the full ID, so a
mis-prefixed `CS-01-G` from an ICB student collides with a real CSE student's
`CS-01-G` and blocks their registration.

## Approach

The department code stops being typed text. In year 1, the roll-number input
renders the code as a fixed prefix outside the editable box:

```
ROLL NUMBER
[IC-][01-G            ]   <- only 01-G is editable
```

Changing the branch/department swaps the prefix and keeps the typed
roll/section. This applies to all four USN surfaces:

- **Onboarding, profile edit, recruitment** — prefix derived from the
  existing branch dropdown.
- **Event registration** — new DEPARTMENT dropdown beside the year question
  for non-members (shown when year is 1); signed-in members use their
  account branch (page/route already read `year` from the account; read
  `branch` in the same queries). Like `year`, the department only picks the
  prefix — it is not stored on the registration row. Non-goal: events may
  still carry their own branch question, shown as a duplicate (the year
  question already behaves this way).

Stored values stay the full canonical `IC-01-G` in the existing `usn`
column; server schemas for profile/recruitment already reject a mismatched
prefix and remain the backstop. `lib/forms.ts` gains the same cross-check
(branch argument; required for non-member year-1 registrants, exempt for
members).

## Input behavior (`lib/usn.ts`)

- `withDepartmentPrefix(raw, branch)` — what the editable box does on every
  keystroke: strips any typed/pasted department code (`CS-01-G`, `cs01g`
  pasted into the suffix box become suffix `01-G`), keeps partial typing
  (`1` → `IC-1`, `01-` → `IC-01-`), pads on completion (`1G` → `IC-01-G`),
  and returns `""` for an empty suffix (the prefix is visual only). With no
  branch code it falls back to `normalizeStudentId`.
- Pasting a complete issued USN (`4JK…`) into the box passes through and
  flips the field back to the free USN input — preserving the year-1
  already-has-a-USN leniency. A first-year whose stored account ID is a USN
  (profile edit prefill) likewise keeps the free field; only roll-number
  values render locked.
- `rollNumberSuffix(id, branch)` — the editable-box contents for a stored
  value (strips the code prefix; typed suffixes from before a branch was
  picked pass through).
- `reconcileStudentId` learns partial suffixes: a branch change rewrites the
  prefix even mid-typing (`14A` typed before picking ICB becomes `IC-14-A`
  / stays `IC-14A` partial), while values that fit neither shape are still
  cleared.

## Component

One shared `RollNumberInput` (components/ui) renders the fixed prefix +
suffix input inside the standard field frame, so all four forms behave and
look identical. Year 2+ and USN-mode fields keep the existing `Input`.

## Non-goals

- Fixing rows already stored with a wrong prefix (e.g. the `CS-01-G`
  registration in the screenshot). Those need a manual DB correction or a
  follow-up one-off script; the locked input stops new ones. Profile edit
  heals a member's own account value on save (locked input rewrites the
  prefix to their branch).
- Changing the roll-number format or the department code map.
