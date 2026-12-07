// "Send me a play link": emails a single-use link that lets a registrant play
// on another device. Same reply whether or not the address is registered, so
// nobody can check who signed up.

import { after, type NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { SITE_URL, sendMail } from "@/lib/mail";
import { windowState } from "@/lib/qualifier-locks";
import { qualifierLinkMail } from "@/lib/qualifier-mail";
import { currentQualifier } from "@/lib/qualifier-player";
import { rateLimit, rateLimitKey, tooManyRequests } from "@/lib/rate-limit";
import { mailAllowed, rateLimitDb } from "@/lib/rate-limit-db";
import { newConfirmToken } from "@/lib/register";
import { parseBody, qualifierLinkSchema } from "@/lib/validation";

const LINK_TTL_MS = 30 * 60_000;

const SENT = {
  message:
    "If that email is registered in a team, a play link is on its way. Check your inbox (and spam).",
};

export async function POST(req: NextRequest) {
  const limit = rateLimit(rateLimitKey(req, "qual-link"), 10, 60 * 60_000);
  if (!limit.ok) return tooManyRequests(limit);

  const q = await currentQualifier();
  const now = new Date();
  // Open while either window is: a test team rehearses after the real end.
  if (
    !q ||
    (windowState(q, now) === "closed" && !(q.testEndsAt && now < q.testEndsAt))
  )
    return NextResponse.json(
      { error: "The qualifier isn't running" },
      { status: 404 },
    );

  const parsed = await parseBody(req, qualifierLinkSchema);
  if (!parsed.ok)
    return NextResponse.json({ error: "Enter a valid email" }, { status: 400 });
  const email = parsed.data.email;

  // Per address, shared across instances: caps mail to any one inbox.
  const perEmail = await rateLimitDb(
    `qual-link:${email.toLowerCase()}`,
    3,
    60 * 60_000,
  );
  if (!perEmail.ok) return NextResponse.json(SENT, { status: 202 });

  // Everything that differs for a registered address runs after the reply:
  // the lookup, the link row and the mail. Waiting on any of them would make
  // registered addresses answer slower, and give them away. Always the
  // canonical site, never the request's Host header.
  after(async () => {
    const reg = await db.registration.findFirst({
      where: {
        eventId: q.eventId,
        email: { equals: email, mode: "insensitive" },
        teamId: { not: null },
      },
      select: { id: true, name: true, email: true },
    });
    if (!reg || !(await mailAllowed(reg.email)).ok) return;
    const { token, hash } = newConfirmToken();
    await db.qualifierLink.create({
      data: {
        registrationId: reg.id,
        tokenHash: hash,
        expiresAt: new Date(Date.now() + LINK_TTL_MS),
      },
    });
    await sendMail({
      to: reg.email,
      ...qualifierLinkMail({
        name: reg.name,
        eventTitle: q.eventTitle,
        url: `${SITE_URL}/ctf/qualifier/link?token=${token}`,
      }),
    });
  });
  return NextResponse.json(SENT, { status: 202 });
}
