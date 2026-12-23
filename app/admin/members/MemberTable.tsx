"use client";

import { useRouter } from "next/navigation";
import { useMemo, useState, useTransition } from "react";
import {
  type PixelColumn,
  PixelDataTable,
} from "@/components/admin/PixelDataTable";
import { Command, CommandInput } from "@/components/ui/8bit-command";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/8bit-select";
import { toast } from "@/components/ui/8bit-toast";
import { toTitleCase } from "@/lib/names";
import {
  canAccessAdmin,
  canManageRoles,
  ROLE_LABELS,
  ROLES,
  type Role,
} from "@/lib/roles";
import { errorMessage } from "@/lib/utils";

interface Member {
  id: string;
  name: string | null;
  email: string | null;
  usn: string | null;
  role: string;
  branch: string | null;
  year: number | null;
}

interface MemberTableProps {
  initialMembers: Member[];
  currentUserId: string;
  currentUserRole: string;
}

// Flatten a member into one lowercase haystack so a single query can match
// across name, email, USN, role (raw + label), branch and year.
function memberHaystack(m: Member): string {
  return [
    m.name,
    m.email,
    m.usn,
    m.role,
    ROLE_LABELS[m.role as Role] ?? m.role,
    m.branch,
    m.year != null ? `${m.year}y` : null,
    m.branch && m.year != null ? `${m.branch} ${m.year}y` : null,
  ]
    .filter(Boolean)
    .join(" ")
    .toLowerCase();
}

export function MemberTable({
  initialMembers,
  currentUserId,
  currentUserRole,
}: MemberTableProps) {
  const [isPending, startTransition] = useTransition();
  const [query, setQuery] = useState("");
  const router = useRouter();

  // Only the President may change role tiers (server enforces this too).
  const canEdit = canManageRoles(currentUserRole);

  // Filter client-side: the full directory is already in memory, so each
  // keystroke narrows it instantly without a round-trip. Whitespace-tolerant —
  // every space-separated term must match somewhere in the row.
  const filtered = useMemo(() => {
    const terms = query.toLowerCase().split(/\s+/).filter(Boolean);
    if (terms.length === 0) return initialMembers;
    return initialMembers.filter((m) => {
      const hay = memberHaystack(m);
      return terms.every((t) => hay.includes(t));
    });
  }, [initialMembers, query]);

  const handleRoleChange = async (userId: string, newRole: Role) => {
    if (userId === currentUserId && newRole !== "president") {
      toast.error("You cannot demote yourself from President");
      return;
    }

    startTransition(async () => {
      try {
        const res = await fetch(`/api/admin/members/${userId}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ role: newRole }),
        });
        if (!res.ok) throw new Error(await errorMessage(res));

        router.refresh();
        toast.success(`Role updated to ${ROLE_LABELS[newRole]}`);
      } catch (err) {
        toast.error(
          `Role update failed: ${err instanceof Error ? err.message : "unknown"}`,
        );
      }
    });
  };

  const columns: PixelColumn<Member>[] = [
    {
      key: "name",
      header: "NAME",
      render: (m) => (
        <div className="flex min-w-[10rem] flex-col wrap-anywhere">
          <span className="text-white font-black">
            {m.name ? toTitleCase(m.name) : "—"}
          </span>
          <span className="text-[9px] text-zinc-400 tracking-tighter">
            {m.email}
          </span>
        </div>
      ),
    },
    {
      key: "usn",
      header: "USN",
      render: (m) => <span className="text-white/70">{m.usn || "—"}</span>,
    },
    {
      key: "role",
      header: "ROLE",
      render: (m) => (
        <span
          className={`retro inline-block border-2 px-2 py-1 text-[8px] ${
            canAccessAdmin(m.role)
              ? "border-brand bg-brand text-black"
              : "border-white/10 text-zinc-400"
          }`}
        >
          {(ROLE_LABELS[m.role as Role] ?? m.role).toUpperCase()}
        </span>
      ),
    },
    {
      key: "branch",
      header: "BRANCH/YEAR",
      render: (m) => (
        <span className="text-white/70">
          {m.branch ? `${m.branch} (${m.year}Y)` : "—"}
        </span>
      ),
    },
    {
      key: "actions",
      header: "ACTIONS",
      align: "right",
      render: (m) => (
        <div className="flex justify-end">
          {canEdit ? (
            <Select
              value={m.role}
              disabled={isPending}
              onValueChange={(v) => handleRoleChange(m.id, v as Role)}
            >
              <SelectTrigger
                aria-label={`Set role for ${m.name ?? m.id}`}
                className="w-[190px] data-[size=default]:min-h-9"
              >
                <SelectValue />
              </SelectTrigger>
              <SelectContent className="z-[200] dark">
                {ROLES.map((r) => (
                  <SelectItem key={r} value={r}>
                    {ROLE_LABELS[r]}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          ) : (
            <span className="retro text-[10px] text-zinc-400">LOCKED</span>
          )}
        </div>
      ),
    },
  ];

  return (
    <div className="space-y-3">
      <div className="space-y-1.5">
        <div className="max-w-sm px-1.5">
          <Command shouldFilter={false} className="w-full border-white/10">
            <CommandInput
              value={query}
              onValueChange={setQuery}
              placeholder="SEARCH NAME, USN, ROLE…"
              aria-label="Search members"
              className="text-[10px] uppercase tracking-wider"
            />
          </Command>
        </div>
        <span className="retro px-1.5 text-[8px] tracking-widest text-zinc-400">
          {filtered.length === initialMembers.length
            ? `${initialMembers.length} MEMBERS`
            : `${filtered.length} / ${initialMembers.length} MATCH`}
        </span>
      </div>
      <PixelDataTable
        data={filtered}
        columns={columns}
        empty={query ? "NO MATCHING MEMBERS" : "NO MEMBERS"}
      />
    </div>
  );
}
