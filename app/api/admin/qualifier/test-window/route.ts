// An admin sets the test teams' own window (a rehearsal), or clears it.

import { NextResponse } from "next/server";
import { logAudit } from "@/lib/audit";
import { db } from "@/lib/db";
import { adminQualifier } from "@/lib/qualifier-admin";
import { parseBody, qualifierTestWindowSchema } from "@/lib/validation";

export async function PUT(req: Request) {
  const parsed = await parseBody(req, qualifierTestWindowSchema);
  if (!parsed.ok)
    return NextResponse.json({ error: parsed.error }, { status: 400 });
  const { eventId } = parsed.data;
  const found = await adminQualifier(eventId);
  if (!found.ok) return found.res;

  const testStartsAt = parsed.data.startsAt
    ? new Date(parsed.data.startsAt)
    : null;
  const testEndsAt = parsed.data.endsAt ? new Date(parsed.data.endsAt) : null;
  await db.qualifier.update({
    where: { eventId },
    data: { testStartsAt, testEndsAt },
  });
  void logAudit({
    action: "qualifier.test-window",
    actorId: found.admin.id,
    actorName: found.admin.name,
    summary: testStartsAt
      ? `Qualifier test window for "${found.q.event.title}" set: ${testStartsAt.toISOString()} to ${testEndsAt?.toISOString()}`
      : `Qualifier test window for "${found.q.event.title}" cleared: test teams play any time before the end`,
  });
  return NextResponse.json({ ok: true });
}
