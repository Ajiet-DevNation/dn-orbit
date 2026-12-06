// An admin gives a team a lock by hand (a puzzle bug, a lost connection),
// or takes one back.

import { Prisma } from "@prisma/client";
import { NextResponse } from "next/server";
import { logAudit } from "@/lib/audit";
import { db } from "@/lib/db";
import { adminTeam } from "@/lib/qualifier-admin";
import { lockByNo } from "@/lib/qualifier-locks";
import { parseBody, qualifierGrantSchema } from "@/lib/validation";

export async function POST(req: Request) {
  const parsed = await parseBody(req, qualifierGrantSchema);
  if (!parsed.ok)
    return NextResponse.json({ error: parsed.error }, { status: 400 });
  const found = await adminTeam(parsed.data.teamId);
  if (!found.ok) return found.res;
  const lock = lockByNo(parsed.data.lock);
  if (!lock)
    return NextResponse.json({ error: "No such lock" }, { status: 404 });

  try {
    await db.qualifierSolve.create({
      data: {
        teamId: found.team.id,
        lock: lock.n,
        points: lock.points,
        granted: true,
      },
    });
  } catch (e) {
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002")
      return NextResponse.json(
        { error: "That team already has this lock." },
        { status: 409 },
      );
    throw e;
  }
  void logAudit({
    action: "qualifier.grant",
    actorId: found.admin.id,
    actorName: found.admin.name,
    summary: `Granted lock ${lock.n} (${lock.title}) to team "${found.team.name}" for "${found.team.eventTitle}"`,
  });
  return NextResponse.json({ ok: true });
}

// Takes a lock back: a grant by mistake, a capture to reset (a test team),
// or one won unfairly. The team loses its points at once.
export async function DELETE(req: Request) {
  const parsed = await parseBody(req, qualifierGrantSchema);
  if (!parsed.ok)
    return NextResponse.json({ error: parsed.error }, { status: 400 });
  const found = await adminTeam(parsed.data.teamId);
  if (!found.ok) return found.res;
  const lock = lockByNo(parsed.data.lock);
  if (!lock)
    return NextResponse.json({ error: "No such lock" }, { status: 404 });

  const removed = await db.qualifierSolve.deleteMany({
    where: { teamId: found.team.id, lock: lock.n },
  });
  if (removed.count === 0)
    return NextResponse.json(
      { error: "That team doesn't have this lock." },
      { status: 404 },
    );
  void logAudit({
    action: "qualifier.ungrant",
    actorId: found.admin.id,
    actorName: found.admin.name,
    summary: `Took lock ${lock.n} (${lock.title}) back from team "${found.team.name}" for "${found.team.eventTitle}"`,
  });
  return NextResponse.json({ ok: true });
}
