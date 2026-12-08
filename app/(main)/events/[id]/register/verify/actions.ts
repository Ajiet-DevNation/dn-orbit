"use server";

import type { Prisma } from "@prisma/client";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { logAudit } from "@/lib/audit";
import { usesSecureCookies } from "@/lib/cookies";
import { db } from "@/lib/db";
import { registrationClosed } from "@/lib/event-order";
import { parseFormSchema } from "@/lib/forms";
import { invalidatePublic, PUBLIC_TAG } from "@/lib/public-tags";
import {
  hashConfirmToken,
  insertRegistration,
  isLockTimeout,
  PENDING_TTL_MS,
} from "@/lib/register";
import { regCookieName, regCookieOptions } from "@/lib/registration-cookie";
import { parseTeamConfig } from "@/lib/teams";

/**
 * The confirm button on the emailed link's page. A POST (not the link's GET
 * itself) because mail scanners pre-open links: a GET that registered would
 * be used up by the scanner, with the cookie landing there, not with the
 * student.
 */
export async function confirmRegistration(formData: FormData) {
  const eventId = String(formData.get("eventId") ?? "");
  const token = String(formData.get("token") ?? "");
  const code = await confirm(eventId, token);
  redirect(
    `/events/${encodeURIComponent(eventId)}/register${code ? `?verify=${code}` : ""}`,
  );
}

/** Null on success; else a CONFIRM_NOTICES key (lib/register.ts). */
async function confirm(eventId: string, token: string): Promise<string | null> {
  const pending = token
    ? await db.pendingRegistration.findUnique({
        where: { tokenHash: hashConfirmToken(token) },
      })
    : null;
  if (
    !pending ||
    pending.eventId !== eventId ||
    Date.now() - pending.createdAt.getTime() > PENDING_TTL_MS
  )
    return "expired";

  const event = await db.event.findUnique({ where: { id: eventId } });
  if (
    event?.reviewStatus !== "approved" ||
    !event.isPublished ||
    registrationClosed(event)
  )
    return "closed";

  // Claim the link before inserting, so a double submit can't register twice.
  const { count } = await db.pendingRegistration.deleteMany({
    where: { id: pending.id },
  });
  if (count === 0) return "used";

  const responses = pending.responses as Prisma.InputJsonValue;
  let outcome: Awaited<ReturnType<typeof insertRegistration>>;
  try {
    outcome = await insertRegistration(
      {
        eventId,
        userId: null,
        name: pending.name,
        email: pending.email,
        usn: pending.usn,
        responses,
      },
      event.capacity,
      parseTeamConfig(event.teamConfig),
      parseFormSchema(event.formSchema),
    );
  } catch (e) {
    if (isLockTimeout(e)) {
      // Nothing was saved: put the link back so it works on a retry.
      await db.pendingRegistration.create({ data: { ...pending, responses } });
      return "busy";
    }
    throw e;
  }
  if (!outcome.ok) return outcome.code;

  // Cards show seat counts / FULL.
  invalidatePublic(PUBLIC_TAG.events);
  void logAudit({
    action: "registration.create",
    actorId: null,
    actorName: pending.name,
    summary: `${pending.name} registered for "${event.title}"`,
  });

  // The same cookie the register route sets for signed-in registrants: it is
  // how this browser gets back to its registration and the team step.
  const h = await headers();
  (await cookies()).set(
    regCookieName(eventId),
    outcome.id,
    regCookieOptions(usesSecureCookies(null, h.get("x-forwarded-proto"))),
  );
  return null;
}
