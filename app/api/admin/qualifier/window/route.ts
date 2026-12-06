// An admin sets the qualifier's window, seats and live locks.

import { NextResponse } from "next/server";
import { logAudit } from "@/lib/audit";
import { db } from "@/lib/db";
import { adminQualifier } from "@/lib/qualifier-admin";
import { parseBody, qualifierWindowSchema } from "@/lib/validation";

export async function PUT(req: Request) {
  const parsed = await parseBody(req, qualifierWindowSchema);
  if (!parsed.ok)
    return NextResponse.json({ error: parsed.error }, { status: 400 });
  const { eventId, seats } = parsed.data;
  const found = await adminQualifier(eventId);
  if (!found.ok) return found.res;

  const startsAt = new Date(parsed.data.startsAt);
  const endsAt = new Date(parsed.data.endsAt);
  const locks = [...parsed.data.locks].sort((a, b) => a - b);
  await db.qualifier.update({
    where: { eventId },
    data: { startsAt, endsAt, seats, locks },
  });
  void logAudit({
    action: "qualifier.setup",
    actorId: found.admin.id,
    actorName: found.admin.name,
    summary: `Qualifier for "${found.q.event.title}" set: ${startsAt.toISOString()} to ${endsAt.toISOString()}, ${seats} seats, locks ${locks.join(",")}`,
  });
  return NextResponse.json({ ok: true });
}
