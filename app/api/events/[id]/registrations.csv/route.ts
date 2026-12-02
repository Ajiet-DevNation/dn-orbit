import { type NextRequest, NextResponse } from "next/server";
import { canManageEventRoster } from "@/lib/access";
import { auth } from "@/lib/auth";
import { db } from "@/lib/db";
import { parseFormSchema } from "@/lib/forms";
import {
  formatTeamCode,
  parseTeamConfig,
  TEAM_DECISION_LABEL,
  teamStatus,
} from "@/lib/teams";

type Params = { params: Promise<{ id: string }> };

function csvCell(v: unknown): string {
  let s = Array.isArray(v) ? v.join("; ") : v == null ? "" : String(v);
  // CSV formula-injection guard: a cell that a spreadsheet would treat as a
  // formula (leading = + - @ or tab/CR) is neutralised with a leading apostrophe
  // so registrant-supplied text can't execute when an admin opens the export.
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export async function GET(_req: NextRequest, { params }: Params) {
  const { id } = await params;
  const session = await auth();

  // Admins export any event's roster; an organizer exports only their own.
  const access = await canManageEventRoster(id, session?.user);
  if (!access.ok) {
    return NextResponse.json(
      { error: access.status === 404 ? "Not found" : "Forbidden" },
      { status: access.status },
    );
  }

  const event = await db.event.findUnique({
    where: { id },
    include: {
      registrations: {
        orderBy: { registeredAt: "asc" },
        include: {
          team: {
            select: {
              name: true,
              code: true,
              decision: true,
              _count: { select: { members: true } },
            },
          },
        },
      },
    },
  });
  if (!event) return NextResponse.json({ error: "Not found" }, { status: 404 });

  const fields = parseFormSchema(event.formSchema);
  const teamConfig = parseTeamConfig(event.teamConfig);
  const header = [
    "Registered At",
    "Name",
    "Email",
    "USN",
    "Attended",
    ...(teamConfig
      ? ["Team", "Team Code", "Team Members", "Team Status", "Team Decision"]
      : []),
    ...fields.map((f) => f.label),
  ];
  const rows = event.registrations.map((r) => {
    const responses = (r.responses ?? {}) as Record<string, unknown>;
    const team = r.team;
    return [
      r.registeredAt.toISOString(),
      r.name,
      r.email,
      r.usn ?? "",
      r.attended ? "yes" : "no",
      ...(teamConfig
        ? team
          ? [
              team.name,
              formatTeamCode(team.code),
              team._count.members,
              teamStatus(team._count.members, teamConfig),
              team.decision
                ? TEAM_DECISION_LABEL[team.decision].toLowerCase()
                : "undecided",
            ]
          : ["", "", "", "no team", ""]
        : []),
      ...fields.map((f) => responses[f.id]),
    ]
      .map(csvCell)
      .join(",");
  });
  const csv = [header.map(csvCell).join(","), ...rows].join("\n");

  return new NextResponse(csv, {
    status: 200,
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="registrations-${id}.csv"`,
    },
  });
}
