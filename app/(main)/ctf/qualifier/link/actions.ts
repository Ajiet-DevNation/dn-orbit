"use server";

import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { usesSecureCookies } from "@/lib/cookies";
import { db } from "@/lib/db";
import { hashConfirmToken } from "@/lib/register";
import { regCookieName, regCookieOptions } from "@/lib/registration-cookie";

/**
 * The button on the play link's page. A POST, not the link's GET, because mail
 * scanners pre-open links and would use the single-use token up.
 */
export async function openPlayLink(formData: FormData) {
  const token = String(formData.get("token") ?? "");
  const now = new Date();
  const link = token
    ? await db.qualifierLink.findUnique({
        where: { tokenHash: hashConfirmToken(token) },
        select: {
          id: true,
          expiresAt: true,
          usedAt: true,
          registration: { select: { id: true, eventId: true } },
        },
      })
    : null;
  if (!link || link.usedAt || link.expiresAt < now)
    redirect("/ctf/qualifier?link=expired");
  // Single use, even with two clicks racing.
  const { count } = await db.qualifierLink.updateMany({
    where: { id: link.id, usedAt: null },
    data: { usedAt: now },
  });
  if (count === 0) redirect("/ctf/qualifier?link=expired");

  const h = await headers();
  (await cookies()).set(
    regCookieName(link.registration.eventId),
    link.registration.id,
    regCookieOptions(usesSecureCookies(null, h.get("x-forwarded-proto"))),
  );
  redirect("/ctf/qualifier");
}
