// Admin-only access for the qualifier's admin routes: the team, if the caller
// is an admin of its event. Organizers aren't enough: these show answers and
// hand out points.

import { NextResponse } from "next/server";
import { canManageEventRoster } from "./access";
import { auth } from "./auth";
import { db } from "./db";

export async function adminTeam(teamId: string): Promise<
  | {
      ok: true;
      team: { id: string; name: string; eventId: string; eventTitle: string };
      admin: { id: string; name: string | null };
    }
  | { ok: false; res: Response }
> {
  const session = await auth();
  // Strangers learn nothing, not even whether the team exists.
  if (!session)
    return {
      ok: false,
      res: NextResponse.json({ error: "Unauthenticated" }, { status: 401 }),
    };
  const team = await db.eventTeam.findUnique({
    where: { id: teamId },
    select: {
      id: true,
      name: true,
      eventId: true,
      event: { select: { title: true } },
    },
  });
  if (!team)
    return {
      ok: false,
      res: NextResponse.json({ error: "Team not found" }, { status: 404 }),
    };
  const access = await canManageEventRoster(team.eventId, session?.user);
  if (!access.ok || !access.isAdmin || !session)
    return {
      ok: false,
      res: NextResponse.json(
        { error: access.ok ? "Forbidden" : "Unauthenticated" },
        { status: access.ok ? 403 : access.status },
      ),
    };
  return {
    ok: true,
    team: {
      id: team.id,
      name: team.name,
      eventId: team.eventId,
      eventTitle: team.event.title,
    },
    admin: { id: session.user.id, name: session.user.name ?? null },
  };
}
