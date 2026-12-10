import { notFound, redirect } from "next/navigation";
import { PixelPageHeader } from "@/components/admin/PixelPageHeader";
import { auth } from "@/lib/auth";
import { db } from "@/lib/db";
import { parseFormSchema } from "@/lib/forms";
import {
  displayYearGroup,
  notSelectedTeams,
  proposeShortlist,
  rankTeams,
} from "@/lib/qualifier";
import { windowState } from "@/lib/qualifier-locks";
import { loadResults, resultsOut } from "@/lib/qualifier-results";
import { hasInvite, invitedLog, notSelectedLog } from "@/lib/qualifier-send";
import { canAccessAdmin } from "@/lib/roles";
import {
  answerMix,
  formatTeamCode,
  parseTeamConfig,
  teamStatus,
} from "@/lib/teams";
import EventRosterClient from "./EventRosterClient";
import { QualifierPanel, type QualifierRow } from "./QualifierPanel";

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
// Year of study, shown per team on the roster (CTF 2.0).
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
  const [roster, withoutTeam, unsent, qualifier] = await Promise.all([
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
    // The online qualifier, if this event has one.
    teamConfig ? db.qualifier.findUnique({ where: { eventId: id } }) : null,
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

  // The online qualifier's ranking and proposed shortlist (lib/qualifier.ts).
  let qualifierRows: QualifierRow[] = [];
  let invites = { total: 0, sent: 0 };
  // Members of teams the results left out, and how many have that email.
  let notPicked = { total: 0, sent: 0 };
  let announced = false;
  if (qualifier && teamConfig) {
    const [loaded, members, done, notPickedDone] = await Promise.all([
      loadResults(id, event.formSchema),
      db.registration.findMany({
        where: { eventId: id, team: { isTest: false } },
        select: { id: true, teamId: true },
      }),
      invitedLog(),
      notSelectedLog(),
    ]);
    // Test teams are ranked apart: they never take a real team's place.
    const real = rankTeams(loaded.filter((t) => !t.isTest));
    const tests = rankTeams(loaded.filter((t) => t.isTest));
    const proposal = proposeShortlist(
      real,
      qualifier.seats,
      teamConfig.minSize,
    );
    invites = {
      total: members.length,
      sent: members.filter((m) => hasInvite(done, m.id, m.teamId)).length,
    };
    // Same rule as the send (lib/qualifier-send.ts sendRealNotSelected).
    const left = new Set(notSelectedTeams(real, proposal).map((t) => t.id));
    const leftOut = members.filter((m) => m.teamId && left.has(m.teamId));
    notPicked = {
      total: leftOut.length,
      sent: leftOut.filter((m) => notPickedDone.has(`${m.id}:${m.teamId}`))
        .length,
    };
    announced = resultsOut(qualifier, loaded);
    qualifierRows = [...real, ...tests].map((t) => ({
      teamId: t.id,
      name: t.name,
      isTest: t.isTest,
      group: displayYearGroup(t.years),
      rank: t.rank,
      score: t.score,
      solved: t.solves.map((x) => x.lock),
      hints: t.hints.length,
      lastAt: t.lastAt?.toISOString() ?? null,
      size: t.size,
      proposal: t.isTest ? null : (proposal.get(t.id) ?? null),
      decision: t.decision,
    }));
  }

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
      {qualifier && (
        <QualifierPanel
          eventId={event.id}
          rows={qualifierRows}
          seats={qualifier.seats}
          window={{
            startsAt: qualifier.startsAt.toISOString(),
            endsAt: qualifier.endsAt.toISOString(),
            locks: qualifier.locks,
            testStartsAt: qualifier.testStartsAt?.toISOString() ?? null,
            testEndsAt: qualifier.testEndsAt?.toISOString() ?? null,
          }}
          invites={invites}
          notPicked={notPicked}
          announced={announced}
          state={windowState(qualifier)}
        />
      )}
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
