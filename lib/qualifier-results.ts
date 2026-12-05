// Every team of a qualifier with its captures and hints, ready for
// lib/qualifier.ts rankTeams. Used by the live board and the admin roster.

import { db } from "./db";
import { parseFormSchema } from "./forms";
import { asOf, rankTeams, type TeamResult } from "./qualifier";
import { freezesAt } from "./qualifier-locks";

/** The form field teams are balanced on: "Year of study". */
const YEAR_FIELD_LABEL = /\byear\b/i;

export function yearFieldId(formSchema: unknown): string | null {
  return (
    parseFormSchema(formSchema).find((f) => YEAR_FIELD_LABEL.test(f.label))
      ?.id ?? null
  );
}

export async function loadResults(eventId: string): Promise<TeamResult[]> {
  const event = await db.event.findUnique({
    where: { id: eventId },
    select: { formSchema: true },
  });
  const yearId = yearFieldId(event?.formSchema);
  const teams = await db.eventTeam.findMany({
    where: { eventId },
    orderBy: { createdAt: "asc" },
    select: {
      id: true,
      name: true,
      members: { select: { responses: true } },
      qualifierSolves: { select: { lock: true, points: true, solvedAt: true } },
      qualifierHints: { select: { lock: true, cost: true, takenAt: true } },
    },
  });
  return teams.map((t) => ({
    id: t.id,
    name: t.name,
    size: t.members.length,
    years: yearId
      ? t.members.map(
          (m) => (m.responses as Record<string, unknown> | null)?.[yearId],
        )
      : [],
    solves: t.qualifierSolves,
    hints: t.qualifierHints,
  }));
}

export interface BoardRow {
  rank: number;
  name: string;
  score: number;
  locks: number;
  /** The viewer's own team. */
  you: boolean;
}

export interface Board {
  /** True in the last minutes: rows show the board as it stood then. */
  frozen: boolean;
  rows: BoardRow[];
  /** The viewer's team, always live. */
  mine: { score: number; solved: number[]; hints: number[] } | null;
}

/** The public board (frozen near the end) plus the viewer's live standing. */
export async function boardFor(
  q: { eventId: string; endsAt: Date },
  teamId: string | null,
  now = new Date(),
): Promise<Board> {
  const freeze = freezesAt(q);
  const frozenAt = now >= freeze ? freeze : null;
  const teams = await loadResults(q.eventId);
  const rows = rankTeams(teams.map((t) => asOf(t, frozenAt))).map((t) => ({
    rank: t.rank,
    name: t.name,
    score: t.score,
    locks: t.solves.length,
    you: t.id === teamId,
  }));
  const own = teams.find((t) => t.id === teamId);
  const mine = own
    ? {
        score: rankTeams([own])[0].score,
        solved: own.solves.map((s) => s.lock),
        hints: own.hints.map((h) => h.lock),
      }
    : null;
  return { frozen: frozenAt != null, rows, mine };
}
