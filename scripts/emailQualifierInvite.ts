// scripts/emailQualifierInvite.ts — email every CTF 2.0 team member the
// qualifier invite (lib/qualifier-mail.ts).
//
// Safe to re-run: each registration is emailed once (a successful send leaves
// a "qualifier.invite" audit row), so a second run only reaches people added
// since, or those the first run couldn't reach. Respects the daily mail caps.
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
import { formatEventDateLong, formatEventTime } from "../lib/event-format";
import { SITE_URL, sendMail } from "../lib/mail";
import { qualifierSecret, secretCheck, teamPassword } from "../lib/qualifier";
import { qualifierInviteMail } from "../lib/qualifier-mail";
import { mailAllowed } from "../lib/rate-limit-db";

const DRY_RUN = process.argv.includes("--dry-run");
// Invites before team passwords carried none: they don't count as sent.
const ACTION = "qualifier.invite.pass";
// Gentle on Gmail: one email at a time, with a pause.
const PAUSE_MS = 1_000;

const IST = new Intl.DateTimeFormat("en-IN", {
  timeZone: "Asia/Kolkata",
  day: "numeric",
  month: "short",
  hour: "numeric",
  minute: "2-digit",
});

async function main() {
  const q = await db.qualifier.findFirst({
    orderBy: { startsAt: "desc" },
    include: {
      event: { select: { title: true, eventDate: true, location: true } },
    },
  });
  if (!q) throw new Error("No qualifier set up: run scripts/setupQualifier.ts");
  if (q.endsAt < new Date()) throw new Error("The qualifier is already over");

  const members = await db.registration.findMany({
    where: { eventId: q.eventId, teamId: { not: null } },
    orderBy: { registeredAt: "asc" },
    select: {
      id: true,
      name: true,
      email: true,
      team: { select: { id: true, name: true } },
    },
  });
  // Passwords come from this secret: it must be the one Vercel runs with.
  const key = qualifierSecret();
  console.log(
    `Mode: ${DRY_RUN ? "DRY RUN" : "SEND"} · ${members.length} team members`,
  );
  console.log(
    `Secret check: ${secretCheck(key)} (must match "secret check" in the admin answers panel)`,
  );

  const eventLabel = [
    formatEventDateLong(q.event.eventDate),
    formatEventTime(q.event.eventDate),
    q.event.location,
  ]
    .filter(Boolean)
    .join(" · ");
  const windowLabel = `${IST.format(q.startsAt)} to ${IST.format(q.endsAt)} IST`;
  console.log(`Window in the mail: ${windowLabel}`);
  let sent = 0;
  let skipped = 0;
  let failed = 0;
  for (const m of members) {
    const mail = qualifierInviteMail({
      name: m.name,
      teamName: m.team?.name ?? "",
      eventTitle: q.event.title,
      windowLabel,
      eventLabel,
      seats: q.seats,
      url: `${SITE_URL}/ctf/qualifier`,
      password: m.team ? teamPassword(key, m.team.id) : "",
    });
    // Once per registration: a successful send leaves an audit row.
    const already = await db.auditLog.count({
      where: { action: ACTION, summary: { contains: m.id } },
    });
    if (already) {
      if (DRY_RUN) console.log(`  already invited ${m.name} (${m.team?.name})`);
      skipped++;
      continue;
    }
    if (DRY_RUN) {
      console.log(`  would email ${m.name} (${m.team?.name})`);
      continue;
    }
    if (!(await mailAllowed(m.email)).ok) {
      console.log(`  mail cap reached for ${m.name}, skipped`);
      failed++;
      continue;
    }
    if (await sendMail({ to: m.email, ...mail })) {
      sent++;
      await db.auditLog.create({
        data: {
          action: ACTION,
          summary: `Qualifier invite sent to registration ${m.id}`,
          actorName: "scripts/emailQualifierInvite.ts",
        },
      });
    } else {
      failed++;
      console.log(`  couldn't email ${m.name}`);
    }
    await new Promise((r) => setTimeout(r, PAUSE_MS));
  }
  console.log(
    `Done: ${sent} sent, ${skipped} already invited, ${failed} not sent.`,
  );
}

main()
  .catch((err) => {
    console.error(err instanceof Error ? err.message : err);
    process.exitCode = 1;
  })
  .finally(() => db.$disconnect());
