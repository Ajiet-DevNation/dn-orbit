import { notFound, redirect } from "next/navigation";
import { PixelPageHeader } from "@/components/admin/PixelPageHeader";
import { auth } from "@/lib/auth";
import { db } from "@/lib/db";
import { parseFormSchema } from "@/lib/forms";
import { canAccessAdmin } from "@/lib/roles";
import {
  answerMix,
  formatTeamCode,
  parseTeamConfig,
  teamStatus,
} from "@/lib/teams";
import EventRosterClient from "./EventRosterClient";

export const metadata = { title: "EVENT ROSTER // ADMIN" };

// Every row carries the registrant's custom answers, so an uncapped roster on a
// popular event shipped megabytes into the RSC payload. Same cap as
// /my-events; the CSV export is the complete list.
const MAX_ROSTER_ROWS = 300;
// Team events list members inside each team, so a row left out would hide part
// of a team an admin is judging. Rows carry only the card's answers.
// shortcut: 3000 members (500 full teams), load each team's members when its
// popup opens if an event ever outgrows it.
const MAX_TEAM_ROSTER_ROWS = 3000;

const CARD_FIELD_LABEL = /\b(phone|mobile|branch|department|year)\b/i;
// The answer teams are balanced on when shortlisting (CTF 2.0: year of study).
const YEAR_FIELD_LABEL = /\byear\b/i;

export default async function AdminEventRosterPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const session = await auth();
  if (!canAccessAdmin(session?.user?.role)) redirect("/");

  const { id } = await params;
  const event = await db.event.findUnique({
    where: { id },
    include: {
      _count: { select: { registrations: true } },
      // Team events only.
      teams: {
        orderBy: { createdAt: "asc" },
        select: {
          id: true,
          name: true,
          code: true,
          matchValue: true,
          leaderId: true,
          leader: { select: { name: true } },
          decision: true,
          _count: { select: { members: true } },
        },
      },
    },
  });
  if (!event) notFound();

  const teamConfig = parseTeamConfig(event.teamConfig);
  const schema = parseFormSchema(event.formSchema);
  const yearField = teamConfig
    ? schema.find((f) => YEAR_FIELD_LABEL.test(f.label))
    : undefined;
  const [roster, withoutTeam, unsent] = await Promise.all([
    db.registration.findMany({
      where: { eventId: id },
      orderBy: { registeredAt: "asc" },
      take: teamConfig ? MAX_TEAM_ROSTER_ROWS : MAX_ROSTER_ROWS,
      include: { team: { select: { name: true } } },
    }),
    // Registered (step 1) but never created or joined a team (step 2).
    teamConfig
      ? db.registration.count({ where: { eventId: id, teamId: null } })
      : 0,
    // Members of decided teams the decision email hasn't reached.
    teamConfig
      ? db.registration.groupBy({
          by: ["teamId"],
          where: {
            eventId: id,
            decisionEmailedAt: null,
            team: { decision: { not: null } },
          },
          _count: { _all: true },
        })
      : [],
  ]);
  const unsentByTeam = new Map(unsent.map((u) => [u.teamId, u._count._all]));
  const yearsByTeam = new Map<string, unknown[]>();
  if (yearField)
    for (const r of roster) {
      if (!r.teamId) continue;
      const answer = (r.responses as Record<string, unknown> | null)?.[
        yearField.id
      ];
      yearsByTeam.set(r.teamId, [...(yearsByTeam.get(r.teamId) ?? []), answer]);
    }
  const teams = teamConfig
    ? {
        withoutTeam,
        minSize: teamConfig.minSize,
        maxSize: teamConfig.maxSize,
        maxTeams: teamConfig.maxTeams,
        matchLabel:
          schema.find((f) => f.id === teamConfig.matchFieldId)?.label ?? null,
        yearLabel: yearField?.label ?? null,
        rows: event.teams.map((t) => ({
          id: t.id,
          name: t.name,
          code: formatTeamCode(t.code),
          matchValue: t.matchValue ?? "—",
          leaderId: t.leaderId,
          leaderName: t.leader?.name ?? null,
          size: t._count.members,
          status: teamStatus(t._count.members, teamConfig),
          decision: t.decision,
          unsent: unsentByTeam.get(t.id) ?? 0,
          years: yearField
            ? answerMix(yearsByTeam.get(t.id) ?? [], yearField.options ?? [])
            : null,
        })),
      }
    : null;

  // The few answers a member card shows; everything else is in the CSV.
  // shortcut: picks fields by label (phone/branch), add a "show on roster
  // card" flag to the form builder if events need other fields on the card.
  const cardFields = schema
    .filter(
      (f) =>
        f.id === teamConfig?.matchFieldId || CARD_FIELD_LABEL.test(f.label),
    )
    .map((f) => ({ id: f.id, label: f.label }));

  const registrations = roster.map((r) => {
    const responses = (r.responses ?? {}) as Record<string, unknown>;
    return {
      id: r.id,
      name: r.name,
      email: r.email,
      usn: r.usn ?? "—",
      attended: r.attended,
      // Only the card's answers: the rest would ride along in the RSC payload
      // for nothing.
      responses: Object.fromEntries(
        cardFields.map((f) => [f.id, responses[f.id]]),
      ),
      teamId: r.teamId,
      team: r.team?.name ?? null,
    };
  });

  return (
    <div className="space-y-8 p-6 md:p-8">
      <PixelPageHeader
        title="EVENT ROSTER"
        subtitle={event.title.toUpperCase()}
      />
      <EventRosterClient
        eventId={event.id}
        registrations={registrations}
        totalRegistrations={event._count.registrations}
        cardFields={cardFields}
        teams={teams}
      />
    </div>
  );
}
