// scripts/setupQualifier.ts — set up (or move) the CTF 2.0 online qualifier,
// "Pre-Flight Clearance" (/ctf/qualifier, lib/qualifier.ts).
//
// Writes the one `qualifiers` row for the CTF 2.0 event: when it opens and
// closes, how many teams get a seat, and which locks are live. Re-running
// updates the same row; captures and hints are never touched.
//
// Usage:
//   bun run scripts/setupQualifier.ts --dry-run
//   bun run scripts/setupQualifier.ts
//   bun run scripts/setupQualifier.ts --ends=2026-12-10T21:00:00+05:30
//   bun run scripts/setupQualifier.ts --locks=1,3,5     # a lock isn't ready
//
// QUALIFIER_SECRET must be set where the site runs (Vercel) before the window
// opens, and must never change while it is open: every answer comes from it.

import "dotenv/config";
import { db } from "../lib/db";
import { parseTeamConfig } from "../lib/teams";

const EVENT_ID = "2d5787a0-fc46-4dba-95c1-02d611b665d8";

const arg = (name: string) =>
  process.argv.find((a) => a.startsWith(`--${name}=`))?.split("=")[1];
const DRY_RUN = process.argv.includes("--dry-run");

const startsAt = new Date(arg("starts") ?? "2026-12-09T00:00:00+05:30");
const endsAt = new Date(arg("ends") ?? "2026-12-10T23:59:59+05:30");
const seats = Number(arg("seats") ?? 12);
const locks = (arg("locks") ?? "1,2,3,4,5").split(",").map(Number);

function targetHost(): string {
  try {
    return new URL(process.env.DATABASE_URL ?? "").host || "(unset)";
  } catch {
    return "(unparseable DATABASE_URL)";
  }
}

async function main() {
  if (Number.isNaN(startsAt.getTime()) || Number.isNaN(endsAt.getTime()))
    throw new Error(
      "--starts / --ends must be ISO times, e.g. 2026-12-09T00:00:00+05:30",
    );
  if (endsAt <= startsAt) throw new Error("--ends must be after --starts");
  if (!Number.isInteger(seats) || seats < 1 || seats > 100)
    throw new Error("--seats must be 1 to 100");
  if (
    locks.length === 0 ||
    locks.some((n) => !Number.isInteger(n) || n < 1 || n > 5) ||
    new Set(locks).size !== locks.length
  )
    throw new Error(
      "--locks must be distinct lock numbers 1 to 5, e.g. 1,2,3,4,5",
    );

  const event = await db.event.findUnique({
    where: { id: EVENT_ID },
    select: { title: true, teamConfig: true },
  });
  if (!event) throw new Error(`Event ${EVENT_ID} not found`);
  if (!parseTeamConfig(event.teamConfig))
    throw new Error(`"${event.title}" is not a team event`);

  const row = { startsAt, endsAt, seats, locks: [...locks].sort() };
  console.log(`Target database: ${targetHost()}`);
  console.log(`Mode: ${DRY_RUN ? "DRY RUN" : "WRITE"}`);
  console.log(
    JSON.stringify(
      {
        event: event.title,
        ...row,
        startsIST: startsAt.toLocaleString("en-IN", {
          timeZone: "Asia/Kolkata",
        }),
        endsIST: endsAt.toLocaleString("en-IN", { timeZone: "Asia/Kolkata" }),
      },
      null,
      2,
    ),
  );
  if (DRY_RUN) return;

  await db.qualifier.upsert({
    where: { eventId: EVENT_ID },
    create: { eventId: EVENT_ID, ...row },
    update: row,
  });
  await db.auditLog.create({
    data: {
      action: "qualifier.setup",
      summary: `Qualifier for "${event.title}" set: ${startsAt.toISOString()} to ${endsAt.toISOString()}, ${seats} seats, locks ${row.locks.join(",")} (scripts/setupQualifier.ts)`,
      actorName: "scripts/setupQualifier.ts",
    },
  });
  console.log("Done. Live at /ctf/qualifier.");
}

main()
  .catch((err) => {
    console.error(err instanceof Error ? err.message : err);
    process.exitCode = 1;
  })
  .finally(() => db.$disconnect());
