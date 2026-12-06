// Every team of a qualifier with its captures and hints, ready for
// lib/qualifier.ts rankTeams. Used by the live board and the admin roster.

import { db } from "./db";
import { parseFormSchema } from "./forms";
import { asOf, rankTeams, type TeamResult } from "./qualifier";
import { freezesAt } from "./qualifier-locks";
import type { TeamDecision } from "./teams";

/** The form field teams are balanced on: "Year of study". */
const YEAR_FIELD_LABEL = /\byear\b/i;

export function yearFieldId(formSchema: unknown): string | null {
  return (
    parseFormSchema(formSchema).find((f) => YEAR_FIELD_LABEL.test(f.label))
      ?.id ?? null
  );
}

export interface LoadedTeam extends TeamResult {
  /** A club test team: off the public board and out of the shortlist. */
  isTest: boolean;
  decision: TeamDecision | null;
}

/** Every team with its captures and hints. `years` loads each member's form
 *  answers, which only the shortlist needs; the board skips it. */
export async function loadResults(
  eventId: string,
  opts: { years?: boolean } = {},
): Promise<LoadedTeam[]> {
  const yearId = opts.years
    ? yearFieldId(
        (
          await db.event.findUnique({
            where: { id: eventId },
            select: { formSchema: true },
          })
        )?.formSchema,
      )
    : null;
  const teams = await db.eventTeam.findMany({
    where: { eventId },
    orderBy: { createdAt: "asc" },
    select: {
      id: true,
      name: true,
      isTest: true,
      decision: true,
      _count: { select: { members: true } },
      members: yearId ? { select: { responses: true } } : false,
      qualifierSolves: { select: { lock: true, points: true, solvedAt: true } },
      qualifierHints: { select: { lock: true, cost: true, takenAt: true } },
    },
  });
  return teams.map((t) => ({
    id: t.id,
    name: t.name,
    isTest: t.isTest,
    decision: t.decision,
    size: t._count.members,
    years: yearId
      ? (t.members ?? []).map(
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
  /** Shortlisted, shown once the results are out. */
  picked: boolean;
}

export interface Board {
  /** True in the last minutes: rows show the board as it stood then. */
  frozen: boolean;
  /** The window is over and the shortlist is out: the final board. */
  announced: boolean;
  rows: BoardRow[];
  /** The viewer's team, always live. */
  mine: { score: number; solved: number[]; hints: number[] } | null;
}

/** The results are out once a real team is shortlisted after the window. */
export const resultsOut = (
  q: { endsAt: Date },
  teams: LoadedTeam[],
  now = new Date(),
) =>
  now >= q.endsAt &&
  teams.some((t) => !t.isTest && t.decision === "shortlisted");

/** The public board (frozen near the end until the results are out) plus the
 *  viewer's live standing. Test teams only see themselves on it. */
export async function boardFor(
  q: { eventId: string; endsAt: Date },
  teamId: string | null,
  now = new Date(),
): Promise<Board> {
  const teams = (await loadResults(q.eventId)).filter(
    (t) => !t.isTest || t.id === teamId,
  );
  const announced = resultsOut(q, teams, now);
  const freeze = freezesAt(q);
  const frozenAt = !announced && now >= freeze ? freeze : null;
  const rows = rankTeams(teams.map((t) => asOf(t, frozenAt))).map((t) => ({
    rank: t.rank,
    name: t.name,
    score: t.score,
    locks: t.solves.length,
    you: t.id === teamId,
    picked: announced && !t.isTest && t.decision === "shortlisted",
  }));
  const own = teams.find((t) => t.id === teamId);
  const mine = own
    ? {
        score: rankTeams([own])[0].score,
        solved: own.solves.map((s) => s.lock),
        hints: own.hints.map((h) => h.lock),
      }
    : null;
  return { frozen: frozenAt != null, announced, rows, mine };
}
