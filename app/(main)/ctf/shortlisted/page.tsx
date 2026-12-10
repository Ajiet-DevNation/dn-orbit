import type { Metadata } from "next";
import { connection } from "next/server";
import { db } from "@/lib/db";
import { formatEventDateLong, formatEventTime } from "@/lib/event-format";
import { displayYearGroup, rankTeams } from "@/lib/qualifier";
import { currentQualifier } from "@/lib/qualifier-player";
import { loadResults, resultsOut } from "@/lib/qualifier-results";
import { Panel, QualifierShell, VaultLine } from "../qualifier/QualifierShell";
import { ShortlistBoard, type ShortlistRow } from "./ShortlistBoard";

export const metadata: Metadata = {
  title: "Launch list · CTF 2.0 qualifier",
  robots: { index: false },
};

const BACK = { href: "/ctf/qualifier", label: "QUALIFIER" };

// The window is a real instant, shown in IST (the club's clock).
const IST = new Intl.DateTimeFormat("en-IN", {
  timeZone: "Asia/Kolkata",
  day: "numeric",
  month: "short",
  hour: "numeric",
  minute: "2-digit",
});

/** The shortlisted teams on the final board, public once the results are
 *  out. Team names only: no members, no test teams. */
export default async function ShortlistedPage() {
  // Per request: the list appears the moment an admin sends the results.
  await connection();
  const q = await currentQualifier();
  if (!q)
    return (
      <QualifierShell title="NO LAUNCH LIST" back={BACK}>
        <Panel>
          <VaultLine>NO QUALIFIER ON RECORD. VAULT IS NAPPING.</VaultLine>
        </Panel>
      </QualifierShell>
    );

  const event = await db.event.findUnique({
    where: { id: q.eventId },
    select: { formSchema: true, eventDate: true, location: true },
  });
  const loaded = await loadResults(q.eventId, event?.formSchema);

  if (!resultsOut(q, loaded))
    return (
      <QualifierShell
        title="LAUNCH LIST SEALED"
        subtitle={`The teams picked for ${q.eventTitle} show here once the results are out.`}
        back={BACK}
      >
        <Panel>
          <VaultLine>THE LAUNCH LIST IS NOT OUT YET.</VaultLine>
          <p className="text-xs leading-relaxed text-muted-foreground">
            {new Date() < q.endsAt
              ? `The qualifier closes ${IST.format(q.endsAt)} IST. The shortlist is announced after that.`
              : "The qualifier is over. The organizers are picking the teams: check back soon."}
          </p>
        </Panel>
      </QualifierShell>
    );

  // The final board (no freeze once the results are out), real teams only.
  const rows: ShortlistRow[] = rankTeams(loaded.filter((t) => !t.isTest))
    .filter((t) => t.decision === "shortlisted")
    .map((t) => ({
      id: t.id,
      rank: t.rank,
      name: t.name,
      score: t.score,
      year: displayYearGroup(t.years),
      solved: t.solves.map((s) => s.lock),
    }));

  return (
    <ShortlistBoard
      rows={rows}
      locks={[...q.locks].sort((a, b) => a - b)}
      seats={q.seats}
      eventTitle={q.eventTitle}
      when={
        event
          ? `${formatEventDateLong(event.eventDate)} · ${formatEventTime(event.eventDate)}`
          : null
      }
      location={event?.location ?? null}
      back={BACK}
    />
  );
}
