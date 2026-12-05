// A team's qualifier answers, for admins helping a team or checking results.

import { type NextRequest, NextResponse } from "next/server";
import {
  answerFor,
  morseFor,
  platesFor,
  qualifierSecret,
  terminalFor,
} from "@/lib/qualifier";
import { adminTeam } from "@/lib/qualifier-admin";
import { LOCKS } from "@/lib/qualifier-locks";

export async function GET(req: NextRequest) {
  const teamId = req.nextUrl.searchParams.get("teamId") ?? "";
  const found = await adminTeam(teamId);
  if (!found.ok) return found.res;
  const key = qualifierSecret();
  const term = terminalFor(key, teamId);
  const plates = platesFor(key, teamId);
  return NextResponse.json(
    {
      answers: LOCKS.map((l) => ({
        lock: l.n,
        title: l.title,
        answer: answerFor(key, teamId, l.n),
      })),
      notes: [
        `Channel 9 says: ${morseFor(key, teamId).text}`,
        `Plates: movers in columns ${plates.movers.map((m) => `${"ABCDEFGH"[m.col]}${m.row + 1}`).join(", ")}`,
        `Terminal: shift ${term.shift}, phrase ${term.phrase}`,
      ],
    },
    { headers: { "Cache-Control": "no-store" } },
  );
}
