// A team's qualifier answers, for admins helping a team or checking results.

import { type NextRequest, NextResponse } from "next/server";
import {
  answerFor,
  boardingFor,
  morseFor,
  orreryFor,
  qualifierSecret,
  secretCheck,
  teamPassword,
  terminalFor,
} from "@/lib/qualifier";
import { adminTeam } from "@/lib/qualifier-admin";
import { LOCKS } from "@/lib/qualifier-locks";
import { MOON_NAMES } from "@/lib/qualifier-orrery";

export async function GET(req: NextRequest) {
  const teamId = req.nextUrl.searchParams.get("teamId") ?? "";
  const found = await adminTeam(teamId);
  if (!found.ok) return found.res;
  const key = qualifierSecret();
  const term = terminalFor(key, teamId);
  const pass = boardingFor(key, teamId);
  const orrery = orreryFor(key, teamId);
  return NextResponse.json(
    {
      answers: LOCKS.map((l) => ({
        lock: l.n,
        title: l.title,
        answer: answerFor(key, teamId, l.n),
      })),
      notes: [
        `Team password: ${teamPassword(key, teamId)} (secret check ${secretCheck(key)})`,
        `Boarding pass: invisible ink shows DN{${pass.scrambled}}; barcode key ${pass.key}; Vigenère-decrypt gives ${pass.plain}`,
        "Docking: the colour code changes every run; a win gives the flag above.",
        `Channel 9 says: ${morseFor(key, teamId).text} (sent with dots and dashes swapped)`,
        `Orrery: ${orrery.moons.map((m, i) => `${MOON_NAMES[i].toLowerCase()} on the line at tick ${m.c}, every ${m.p} (jumps ${m.k})`).join("; ")}`,
        `Terminal: shift codes ${term.changes.map((c) => `${c.shift} (day ${c.day})`).join(", ")}; lock.enc written day ${term.writtenDay}, so shift ${term.shift}, phrase ${term.phrase}`,
      ],
    },
    { headers: { "Cache-Control": "no-store" } },
  );
}
