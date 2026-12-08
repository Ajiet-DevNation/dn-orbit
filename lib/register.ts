// Saving a registration: the capacity / duplicate checks and the insert. One
// copy, used by the register route (signed-in registrants) and by the email
// confirmation action (anonymous registrants, see
// app/(main)/events/[id]/register/verify/actions.ts).

import { createHash, randomBytes } from "node:crypto";
import { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { type FormFieldDef, rollNoBranch } from "@/lib/forms";
import type { TeamConfig } from "@/lib/teams";

export type RegistrationData = {
  eventId: string;
  userId: string | null;
  name: string;
  email: string;
  usn: string | null;
  responses: Prisma.InputJsonValue;
};

/** Why a registration was refused; also the `?verify=` code on the page. */
export type RefusalCode = "full" | "email" | "usn";

export type InsertOutcome =
  | { ok: true; id: string }
  | {
      ok: false;
      code: RefusalCode;
      error: string;
      fields?: Record<string, string>;
    };

const DUPLICATE_EMAIL = "This email is already registered for this event";
export const DUPLICATE_USN =
  "This USN or Roll No-Section is already registered for this event";

/**
 * Registrations by the same student: the same USN, or the same first-year
 * Roll No-Section in the same branch, since sections repeat across branches
 * (lib/forms.ts rollNoBranch).
 */
export function sameStudentWhere(
  usn: string,
  schema: FormFieldDef[],
  responses: Prisma.InputJsonValue,
): Prisma.RegistrationWhereInput {
  const branch = rollNoBranch(
    schema,
    usn,
    responses as Record<string, unknown>,
  );
  return {
    usn: { equals: usn, mode: "insensitive" },
    ...(branch
      ? { responses: { path: [branch.fieldId], equals: branch.value } }
      : {}),
  };
}

/**
 * Insert a registration if there is room and it isn't a duplicate.
 *
 * For a capped or team event this locks the event row (`FOR UPDATE`) so
 * concurrent registrations serialize, then re-checks under the lock — closing
 * the check-then-act race where two requests both pass a pre-check and
 * overshoot capacity (or both take one USN). Other events skip the
 * transaction: a plain insert, no pooled connection held open.
 *
 * A lock-queue timeout (Prisma P2028) is rethrown for the caller to answer.
 * `schema` is the event's form, which says how a first-year's ID is matched.
 */
export async function insertRegistration(
  data: RegistrationData,
  capacity: number | null,
  teamConfig: TeamConfig | null,
  schema: FormFieldDef[],
): Promise<InsertOutcome> {
  try {
    if (capacity == null && !teamConfig) {
      return { ok: true, id: (await db.registration.create({ data })).id };
    }
    return await db.$transaction(
      async (tx): Promise<InsertOutcome> => {
        const locked = await tx.$queryRaw<{ capacity: number | null }[]>`
          SELECT capacity FROM events WHERE id = ${data.eventId} FOR UPDATE
        `;
        const cap = locked[0]?.capacity ?? null;
        if (cap != null) {
          const count = await tx.registration.count({
            where: { eventId: data.eventId },
          });
          if (count >= cap)
            return { ok: false, code: "full", error: "Event is full" };
        }
        // Team events: one registration per person. Email is unique already;
        // this stops one student filling two team seats under two addresses.
        if (teamConfig && data.usn) {
          const dupe = await tx.registration.findFirst({
            where: {
              eventId: data.eventId,
              ...sameStudentWhere(data.usn, schema, data.responses),
            },
            select: { id: true },
          });
          if (dupe)
            return {
              ok: false,
              code: "usn",
              error: DUPLICATE_USN,
              fields: { usn: DUPLICATE_USN },
            };
        }
        const created = await tx.registration.create({ data });
        return { ok: true, id: created.id };
      },
      // A popular capped event queues registrants on the row lock; give the
      // queue room before Prisma's 2s/5s defaults turn it into 500s.
      { maxWait: 5_000, timeout: 10_000 },
    );
  } catch (e) {
    if (
      e instanceof Prisma.PrismaClientKnownRequestError &&
      e.code === "P2002"
    ) {
      return { ok: false, code: "email", error: DUPLICATE_EMAIL };
    }
    throw e;
  }
}

/** True for Prisma's "couldn't get a slot in the lock queue in time". */
export function isLockTimeout(e: unknown): boolean {
  return (
    e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2028"
  );
}

// ── Anonymous registrations: email confirmation ─────────────────────────────
// An anonymous sign-up is parked in pending_registrations and holds nothing (no
// seat, no email/USN) until the address owner opens the emailed link. That
// stops anyone filling an event, or blocking a student, with addresses they
// don't own.

/** How long a confirmation link works. Seats aren't held meanwhile. */
export const PENDING_TTL_MS = 24 * 60 * 60 * 1000;
/** A repeat sign-up for the same address within this window updates the
 *  parked answers but sends no second email. */
export const PENDING_RESEND_MS = 10 * 60 * 1000;

/** A fresh link token, and the hash that is stored (never the token). */
export function newConfirmToken(): { token: string; hash: string } {
  const token = randomBytes(32).toString("base64url");
  return { token, hash: hashConfirmToken(token) };
}

export function hashConfirmToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

/** Message for each `?verify=` code the confirm action redirects with. */
export const CONFIRM_NOTICES: Record<string, string> = {
  expired:
    "That confirmation link has expired or is invalid. Register again to get a new one.",
  used: "That confirmation link was already used.",
  closed: "Registration for this event has closed.",
  busy: "Registration is busy right now. Open the link from your email again in a moment.",
  full: "Sorry, the event filled up before you confirmed.",
  email: "This email is already registered for this event.",
  usn: `${DUPLICATE_USN}.`,
};
