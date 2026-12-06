// An admin marks a team as a club test team, or back. A team with scores
// can't go back: its test captures would count in the real ranking.

import { NextResponse } from "next/server";
import { logAudit } from "@/lib/audit";
import { db } from "@/lib/db";
import { adminTeam } from "@/lib/qualifier-admin";
import { parseBody, qualifierTestTeamSchema } from "@/lib/validation";

export async function POST(req: Request) {
  const parsed = await parseBody(req, qualifierTestTeamSchema);
  if (!parsed.ok)
    return NextResponse.json({ error: parsed.error }, { status: 400 });
  const found = await adminTeam(parsed.data.teamId);
  if (!found.ok) return found.res;
  const { isTest } = parsed.data;
  const id = found.team.id;

  // One statement, so a capture can't slip in between a check and the update.
  const { count } = await db.eventTeam.updateMany({
    where: isTest
      ? { id }
      : { id, qualifierSolves: { none: {} }, qualifierHints: { none: {} } },
    data: { isTest },
  });
  if (count === 0)
    return NextResponse.json(
      {
        error:
          "This test team has scores. They would count as real, so it stays a test team. Remove its members to delete it.",
      },
      { status: 409 },
    );
  void logAudit({
    action: "qualifier.test-team",
    actorId: found.admin.id,
    actorName: found.admin.name,
    summary: `Team "${found.team.name}" for "${found.team.eventTitle}" ${isTest ? "marked as a test team" : "is a real team again"}`,
  });
  return NextResponse.json({ ok: true });
}
