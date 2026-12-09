// scripts/emailQualifierInvite.ts — email every CTF 2.0 team member the
// qualifier invite. Backup for the admin panel's SEND REAL INVITES button:
// both share lib/qualifier-send.ts, so nobody is invited twice between them.
//
// Test teams are skipped.
//
// Each mail carries the team's password, made from QUALIFIER_SECRET. The
// local secret must equal the one on Vercel: compare the printed secret check
// with the admin answers panel before sending.
//
// Usage:
//   bun run scripts/emailQualifierInvite.ts --dry-run   # who would get it
//   bun run scripts/emailQualifierInvite.ts

import "dotenv/config";
import { db } from "../lib/db";
import { qualifierSecret, secretCheck } from "../lib/qualifier";
import {
  hasInvite,
  INVITE_BATCH,
  invitedLog,
  sendRealInvites,
  teamMembers,
} from "../lib/qualifier-send";

const DRY_RUN = process.argv.includes("--dry-run");
// Gentle on Gmail: a pause between batches.
const PAUSE_MS = INVITE_BATCH * 1_000;

async function main() {
  const q = await db.qualifier.findFirst({
    orderBy: { startsAt: "desc" },
    include: {
      event: { select: { title: true, eventDate: true, location: true } },
    },
  });
  if (!q) throw new Error("No qualifier set up: run scripts/setupQualifier.ts");
  if (q.endsAt < new Date()) throw new Error("The qualifier is already over");

  const [members, done] = await Promise.all([
    teamMembers(q.eventId, false),
    invitedLog(),
  ]);
  const invited = (id: string, teamId: string | null) =>
    hasInvite(done, id, teamId);
  console.log(
    `Mode: ${DRY_RUN ? "DRY RUN" : "SEND"} · ${members.length} real team members, ${members.filter((m) => invited(m.id, m.team?.id ?? null)).length} already invited`,
  );
  console.log(
    `Secret check: ${secretCheck(qualifierSecret())} (must match "secret check" in the admin answers panel)`,
  );
  if (DRY_RUN) {
    for (const m of members)
      console.log(
        `  ${invited(m.id, m.team?.id ?? null) ? "already invited" : "would email"} ${m.name} (${m.team?.name})`,
      );
    return;
  }

  let sent = 0;
  for (;;) {
    const r = await sendRealInvites(q, {
      id: null,
      name: "scripts/emailQualifierInvite.ts",
    });
    sent += r.sent;
    console.log(
      `  batch: ${r.sent} sent, ${r.failed} not sent, ${r.remaining} left`,
    );
    if (r.remaining === 0 || r.sent === 0) {
      console.log(`Done: ${sent} sent, ${r.remaining} not sent.`);
      return;
    }
    await new Promise((res) => setTimeout(res, PAUSE_MS));
  }
}

main()
  .catch((err) => {
    console.error(err instanceof Error ? err.message : err);
    process.exitCode = 1;
  })
  .finally(() => db.$disconnect());
