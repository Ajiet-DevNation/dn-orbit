"use client";

import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import {
  type PixelColumn,
  PixelDataTable,
} from "@/components/admin/PixelDataTable";
import { Command, CommandInput } from "@/components/ui/8bit-command";
import { toast } from "@/components/ui/8bit-toast";
import { useConfirm } from "@/components/ui/PixelConfirm";
import { PixelArrow } from "@/components/ui/PixelIcons";
import { PixelModal } from "@/components/ui/PixelModal";
import type { TeamStatus } from "@/lib/teams";
import { errorMessage } from "@/lib/utils";

interface RosterEntry {
  id: string;
  name: string;
  email: string;
  usn: string;
  attended: boolean;
  /** Answers to the card fields only (see cardFields). */
  responses: Record<string, unknown>;
  /** Team on a team event; null otherwise or if they never joined one. */
  teamId: string | null;
  team: string | null;
}

interface TeamRow {
  id: string;
  name: string;
  code: string;
  matchValue: string;
  /** Registration id of the creator; null once they were removed. */
  leaderId: string | null;
  leaderName: string | null;
  size: number;
  status: TeamStatus;
}

interface TeamsInfo {
  minSize: number;
  maxSize: number;
  maxTeams: number | null;
  /** Label of the field all members share (e.g. "Branch"), or null. */
  matchLabel: string | null;
  /** Registrants who never created or joined a team. */
  withoutTeam: number;
  rows: TeamRow[];
}

interface FormFieldMeta {
  id: string;
  label: string;
}

const TEAM_STATUS_LABEL: Record<TeamStatus, string> = {
  incomplete: "INCOMPLETE",
  complete: "COMPLETE",
  full: "FULL",
};

/** Opens the popup of registrants who never created or joined a team. */
const NO_TEAM = "no-team";

const badge = "retro inline-block border-2 px-2 py-1 text-[8px]";

function TeamStatusBadge({
  status,
  minSize,
}: {
  status: TeamStatus;
  minSize: number;
}) {
  return (
    <span
      className={`${badge} ${status === "incomplete" ? "border-[#eab308]/60 text-[#facc15]" : "border-brand text-brand-light"}`}
      title={
        status === "incomplete"
          ? `Needs at least ${minSize} members`
          : undefined
      }
    >
      {TEAM_STATUS_LABEL[status]}
    </span>
  );
}

// Mirrors formatAnswer() on the organizer-facing roster so the same
// registration renders identically in both places.
function fmtValue(v: unknown) {
  if (Array.isArray(v)) return v.length ? v.map(String).join(", ") : "—";
  if (v == null || v === "") return "—";
  return String(v);
}

function MemberCard({
  r,
  fields,
  leader,
  busy,
  onToggle,
  onRemove,
}: {
  r: RosterEntry;
  fields: FormFieldMeta[];
  leader: boolean;
  busy: boolean;
  onToggle: () => void;
  onRemove: () => void;
}) {
  const rows: [string, string][] = [
    ["USN", r.usn],
    ...fields.map((f): [string, string] => [
      f.label,
      fmtValue(r.responses[f.id]),
    ]),
  ];
  return (
    <li
      // font-mono: the popup panel is .retro (pixel font), the page isn't;
      // cards read the same in both.
      className={`flex flex-col gap-4 border-2 bg-white/[0.02] p-4 font-mono tracking-normal ${r.attended ? "border-brand/60" : "border-white/10"}`}
    >
      <div className="flex items-start justify-between gap-3">
        <span className="flex min-w-0 flex-col items-start gap-2">
          <span className="break-words text-sm text-white">{r.name}</span>
          {leader && (
            <span className={`${badge} border-[#eab308]/60 text-[#facc15]`}>
              LEADER
            </span>
          )}
        </span>
        <span
          className={`${badge} shrink-0 ${r.attended ? "border-brand text-brand-light" : "border-white/15 text-zinc-500"}`}
        >
          {r.attended ? "PRESENT" : "ABSENT"}
        </span>
      </div>
      <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-2 text-xs">
        {rows.map(([label, value]) => (
          <div key={label} className="contents">
            <dt className="retro pt-0.5 text-[8px] tracking-widest text-zinc-500">
              {label.toUpperCase()}
            </dt>
            <dd className="break-words text-white/80">{value}</dd>
          </div>
        ))}
      </dl>
      <div className="mt-auto flex gap-2">
        <button
          type="button"
          disabled={busy}
          onClick={onToggle}
          aria-label={`${r.name} present`}
          aria-pressed={r.attended}
          className="retro flex-1 border-2 border-white/15 px-3 py-2 text-[8px] text-white/70 transition-colors hover:border-brand hover:text-brand-light disabled:opacity-50"
        >
          {r.attended ? "MARK ABSENT" : "MARK PRESENT"}
        </button>
        <button
          type="button"
          disabled={busy}
          onClick={onRemove}
          aria-label={`Remove ${r.name}`}
          className="retro border-2 border-red-500/40 px-3 py-2 text-[8px] text-red-400 transition-colors hover:bg-red-500/10 disabled:opacity-50"
        >
          REMOVE
        </button>
      </div>
    </li>
  );
}

export default function EventRosterClient({
  eventId,
  registrations: initial,
  totalRegistrations,
  cardFields,
  teams,
}: {
  eventId: string;
  registrations: RosterEntry[];
  totalRegistrations: number;
  /** Form fields shown on each member card (e.g. branch, phone). */
  cardFields: FormFieldMeta[];
  /** Team rules and teams for a team event; null for individual sign-up. */
  teams: TeamsInfo | null;
}) {
  // Optimistic: flip the card at once and only roll back on failure. Each click
  // used to router.refresh() the whole roster, re-sending every row on every
  // tap at the door.
  const [registrations, setRegistrations] = useState(initial);
  const [pending, setPending] = useState<ReadonlySet<string>>(new Set());
  // The id (a team's, or NO_TEAM) outlives `open` so the popup keeps its
  // content while it animates closed.
  const [popup, setPopup] = useState<{ id: string; open: boolean } | null>(
    null,
  );
  const openPopup = (id: string) => setPopup({ id, open: true });
  const [query, setQuery] = useState("");
  const router = useRouter();
  const { confirm, dialog } = useConfirm();

  const setAttended = (id: string, attended: boolean) =>
    setRegistrations((rows) =>
      rows.map((r) => (r.id === id ? { ...r, attended } : r)),
    );
  const setRowPending = (id: string, on: boolean) =>
    setPending((prev) => {
      const next = new Set(prev);
      if (on) next.add(id);
      else next.delete(id);
      return next;
    });

  const toggle = async (registrationId: string, current: boolean) => {
    setAttended(registrationId, !current);
    setRowPending(registrationId, true);
    try {
      const res = await fetch(`/api/events/${eventId}/attendance`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ registrationId, attended: !current }),
      });
      if (!res.ok) throw new Error(await errorMessage(res));
    } catch (err) {
      setAttended(registrationId, current);
      toast.error(
        `Attendance update failed: ${err instanceof Error ? err.message : "unknown"}`,
      );
    } finally {
      setRowPending(registrationId, false);
    }
  };

  // drop the card here, then refresh so team sizes and totals catch up
  const remove = async (r: RosterEntry) => {
    const ok = await confirm({
      title: "REMOVE REGISTRANT",
      message: `Remove ${r.name}? This deletes their registration for the event. ${r.team ? `They leave team "${r.team}", and the team is deleted if nobody is left in it. ` : ""}This can't be undone.`,
      confirmLabel: "REMOVE",
    });
    if (!ok) return;
    setRowPending(r.id, true);
    try {
      const res = await fetch(`/api/events/${eventId}/registrations/${r.id}`, {
        method: "DELETE",
      });
      if (!res.ok) throw new Error(await errorMessage(res));
      const data = (await res.json()) as { teamRemoved?: boolean };
      setRegistrations((rows) => rows.filter((x) => x.id !== r.id));
      toast.success(
        data.teamRemoved
          ? `${r.name} removed. Team "${r.team}" was empty, so it was deleted too.`
          : `${r.name} removed`,
      );
      router.refresh();
    } catch (err) {
      toast.error(
        `Remove failed: ${err instanceof Error ? err.message : "unknown"}`,
      );
    } finally {
      setRowPending(r.id, false);
    }
  };

  const cards = (
    rows: RosterEntry[],
    empty: string,
    leaderId?: string | null,
  ) =>
    rows.length === 0 ? (
      <div className="retro border-2 border-white/10 px-5 py-10 text-center text-[9px] text-zinc-600">
        {empty}
      </div>
    ) : (
      <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
        {rows.map((r) => (
          <MemberCard
            key={r.id}
            r={r}
            fields={cardFields}
            leader={leaderId != null && r.id === leaderId}
            busy={pending.has(r.id)}
            onToggle={() => toggle(r.id, r.attended)}
            onRemove={() => remove(r)}
          />
        ))}
      </ul>
    );

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return registrations;
    return registrations.filter((r) =>
      [r.name, r.usn, r.email].some((v) => v.toLowerCase().includes(q)),
    );
  }, [registrations, query]);

  const teamColumns: PixelColumn<TeamRow>[] = teams
    ? [
        {
          key: "name",
          header: "TEAM",
          // The row is clickable too; this button is the keyboard path.
          render: (t) => (
            <button
              type="button"
              aria-haspopup="dialog"
              onClick={() => openPopup(t.id)}
              className="text-left text-white underline decoration-white/20 underline-offset-4 hover:decoration-brand-light"
            >
              {t.name}
            </button>
          ),
        },
        {
          key: "code",
          header: "INVITE CODE",
          render: (t) => (
            <span className="font-mono tracking-widest text-white/70">
              {t.code}
            </span>
          ),
        },
        ...(teams.matchLabel
          ? [
              {
                key: "match",
                header: teams.matchLabel.toUpperCase(),
                render: (t: TeamRow) => (
                  <span className="text-white/70">{t.matchValue}</span>
                ),
              },
            ]
          : []),
        {
          key: "size",
          header: "MEMBERS",
          render: (t) => (
            <span className="text-white/70">
              {t.size} / {teams.maxSize}
            </span>
          ),
        },
        {
          key: "status",
          header: "STATUS",
          align: "right",
          render: (t) => (
            <TeamStatusBadge status={t.status} minSize={teams.minSize} />
          ),
        },
      ]
    : [];
  const incomplete = teams?.rows.filter((t) => t.status === "incomplete");

  const noTeam = popup?.id === NO_TEAM;
  const openRow =
    popup && !noTeam ? teams?.rows.find((t) => t.id === popup.id) : undefined;
  // A popup whose team was just deleted (its last member removed) closes.
  const popupOpen = !!popup?.open && (noTeam || openRow != null);
  const leaderId = openRow?.leaderId ?? null;
  const members = popup
    ? registrations
        .filter((r) => (noTeam ? r.teamId == null : r.teamId === popup.id))
        // Leader first; the rest keep their registration order.
        .sort((a, b) => Number(b.id === leaderId) - Number(a.id === leaderId))
    : [];
  const present = members.filter((r) => r.attended).length;

  return (
    <div className="space-y-4">
      {teams && (
        <div className="space-y-4 pb-4">
          <span className="retro block text-[9px] tracking-widest text-zinc-500">
            TEAMS: {teams.rows.length}
            {teams.maxTeams != null && ` / ${teams.maxTeams}`} · SIZE{" "}
            {teams.minSize}–{teams.maxSize}
            {incomplete && incomplete.length > 0 && (
              <span className="text-[#facc15]">
                {" "}
                · {incomplete.length} BELOW {teams.minSize} MEMBERS
              </span>
            )}
            {teams.withoutTeam > 0 && (
              <span className="text-[#facc15]">
                {" "}
                · {teams.withoutTeam} REGISTERED WITHOUT A TEAM
              </span>
            )}
          </span>
          <PixelDataTable
            data={teams.rows}
            columns={teamColumns}
            empty="NO TEAMS YET"
            onRowClick={(t) => openPopup(t.id)}
          />
          {teams.withoutTeam > 0 && (
            <button
              type="button"
              aria-haspopup="dialog"
              onClick={() => openPopup(NO_TEAM)}
              className="retro flex w-full items-center justify-between border-2 border-dashed border-[#eab308]/60 px-4 py-3 text-left text-[9px] tracking-widest text-[#facc15] transition-colors hover:bg-[#eab308]/[0.06]"
            >
              <span>NOT IN A TEAM</span>
              <span>{teams.withoutTeam} REGISTERED · VIEW</span>
            </button>
          )}
        </div>
      )}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <span className="retro text-[9px] tracking-widest text-zinc-500">
          TOTAL REGISTERED: {totalRegistrations}
          {totalRegistrations > registrations.length &&
            ` · SHOWING FIRST ${registrations.length} · FULL LIST IN CSV`}
        </span>
        <a
          href={`/api/events/${eventId}/registrations.csv`}
          className="retro inline-flex items-center gap-2 border-2 border-brand/40 px-3 py-2 text-[8px] text-brand-light transition-colors hover:bg-brand/10"
        >
          <PixelArrow dir="down" /> EXPORT CSV
        </a>
      </div>

      {/* Team events show members inside each team's popup instead. */}
      {!teams && (
        <div className="space-y-3">
          <div className="space-y-1.5">
            <div className="max-w-md px-1.5">
              <Command shouldFilter={false} className="w-full border-white/10">
                <CommandInput
                  value={query}
                  onValueChange={setQuery}
                  placeholder="SEARCH · NAME, USN, EMAIL…"
                  aria-label="Search registrants"
                  className="text-[10px] uppercase tracking-wider"
                />
              </Command>
            </div>
            {query.trim() && (
              <span className="retro px-1.5 text-[8px] tracking-widest text-zinc-600">
                {filtered.length} / {registrations.length} MATCH
              </span>
            )}
          </div>
          {cards(
            filtered,
            query.trim() ? "NO MATCHING REGISTRANTS" : "NO REGISTRATIONS YET",
          )}
        </div>
      )}

      {teams && (
        <PixelModal
          open={popupOpen}
          onOpenChange={(next) => {
            if (!next) setPopup((p) => p && { ...p, open: false });
          }}
          title={noTeam ? "NOT IN A TEAM" : openRow?.name}
          description={
            openRow
              ? [
                  openRow.leaderName
                    ? `LEADER ${openRow.leaderName}`
                    : "NO LEADER",
                  `CODE ${openRow.code}`,
                  `${openRow.size} / ${teams.maxSize} MEMBERS`,
                  teams.matchLabel && openRow.matchValue !== "—"
                    ? `${teams.matchLabel.toUpperCase()} ${openRow.matchValue}`
                    : null,
                ]
                  .filter(Boolean)
                  .join(" · ")
              : noTeam
                ? "Registered, but never created or joined a team."
                : undefined
          }
        >
          <div className="space-y-4">
            <div className="flex flex-wrap items-center gap-2">
              {openRow && (
                <TeamStatusBadge
                  status={openRow.status}
                  minSize={teams.minSize}
                />
              )}
              <span className={`${badge} border-white/15 text-white/70`}>
                {present} / {members.length} PRESENT
              </span>
            </div>
            {cards(members, "NOBODY HERE", leaderId)}
          </div>
        </PixelModal>
      )}
      {dialog}
    </div>
  );
}
