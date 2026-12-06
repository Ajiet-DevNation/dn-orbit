// A team's qualifier answers, for admins helping a team or checking results.

import { type NextRequest, NextResponse } from "next/server";
import {
  answerFor,
  morseFor,
  platesFor,
  qualifierSecret,
  secretCheck,
  teamPassword,
  terminalFor,
} from "@/lib/qualifier";
import { adminTeam } from "@/lib/qualifier-admin";
import { LOCKS } from "@/lib/qualifier-locks";

/** "C4": column letter, row number, as the plate grid reads. */
const cell = (c: { col: number; row: number }) =>
  `${"ABCDEFGH"[c.col]}${c.row + 1}`;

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
        `Team password: ${teamPassword(key, teamId)} (secret check ${secretCheck(key)})`,
        "Docking: the colour code changes every run; a win gives the flag above.",
        `Channel 9 says: ${morseFor(key, teamId).text} (sent with dots and dashes swapped)`,
        `Plates: movers in cells ${plates.movers.map(cell).join(", ")}; flickering decoys in ${plates.flickers.map(cell).join(", ")}`,
        `Terminal: shift codes ${term.changes.map((c) => `${c.shift} (day ${c.day})`).join(", ")}; lock.enc written day ${term.writtenDay}, so shift ${term.shift}, phrase ${term.phrase}`,
      ],
    },
    { headers: { "Cache-Control": "no-store" } },
  );
}
