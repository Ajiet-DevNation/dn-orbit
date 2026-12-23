import { redirect } from "next/navigation";
import { PixelPageHeader } from "@/components/admin/PixelPageHeader";
import { PixelStatTile } from "@/components/admin/PixelStatTile";
import { PixelArrow } from "@/components/ui/PixelIcons";
import { auth } from "@/lib/auth";
import { db } from "@/lib/db";
import { canAccessAdmin, canManageRoles } from "@/lib/roles";
import { AllowlistManager } from "./AllowlistManager";
import { MemberTable } from "./MemberTable";

export const metadata = {
  title: "MEMBERS // ADMIN",
};

export default async function AdminMembersPage() {
  const session = await auth();
  if (!canAccessAdmin(session?.user?.role)) {
    redirect("/");
  }

  const [roleCounts, users, allowlist] = await Promise.all([
    // Tiles count in the DB; the list below is capped at 500.
    db.user.groupBy({ by: ["role"], _count: true }),
    db.user.findMany({
      // Bounded: one page view must never become an unbounded transfer.
      take: 500,
      select: {
        id: true,
        name: true,
        email: true,
        usn: true,
        role: true,
        branch: true,
        year: true,
      },
      orderBy: {
        createdAt: "desc",
      },
    }),
    db.allowlist.findMany({
      // Bounded: one page view must never become an unbounded transfer.
      take: 500,
      orderBy: { createdAt: "desc" },
    }),
  ]);

  // Who actually holds each bound invite, so an admin can spot one claimed by
  // the wrong GitHub account (a renamed or freed username) and remove it.
  const boundIds = allowlist.flatMap((a) => (a.githubId ? [a.githubId] : []));
  const holders = new Map(
    (boundIds.length > 0
      ? await db.user.findMany({
          where: { githubId: { in: boundIds } },
          select: { githubId: true, githubUsername: true, name: true },
        })
      : []
    ).map((u) => [u.githubId, u]),
  );

  const countWhere = (
    match: (role: (typeof roleCounts)[number]["role"]) => boolean,
  ) => roleCounts.reduce((n, c) => (match(c.role) ? n + c._count : n), 0);
  const adminCount = countWhere((r) => canAccessAdmin(r));
  const memberCount = countWhere((r) => r === "member");
  const ajietCount = countWhere((r) => r === "ajiet_student");
  const facultyCount = countWhere((r) => r === "faculty");

  return (
    <div className="space-y-8 p-6 md:p-8">
      <PixelPageHeader
        title="MEMBER DIRECTORY"
        subtitle="ORBIT_USER_REGISTRY_v4.5"
        actions={
          // The allowlist sits below every member: thousands of px on a phone.
          <a
            href="#allowlist"
            className="retro inline-flex min-h-11 items-center gap-2 border-2 border-brand/40 px-3 text-[9px] text-brand-light transition-colors hover:bg-brand/10"
          >
            GO TO ALLOWLIST <PixelArrow dir="down" />
          </a>
        }
      />

      <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
        <PixelStatTile
          label="ADMINS"
          value={adminCount.toString().padStart(2, "0")}
        />
        <PixelStatTile
          label="MEMBERS"
          value={memberCount.toString().padStart(2, "0")}
        />
        <PixelStatTile
          label="AJIET STUDENTS"
          value={ajietCount.toString().padStart(2, "0")}
        />
        <PixelStatTile
          label="FACULTY"
          value={facultyCount.toString().padStart(2, "0")}
        />
      </div>

      <div className="space-y-4">
        <div className="retro text-[9px] tracking-widest text-zinc-400 border-b-2 border-white/10 pb-2">
          MEMBER_NODES
        </div>
        <MemberTable
          initialMembers={users}
          currentUserId={session?.user?.id || ""}
          currentUserRole={session?.user?.role || "member"}
        />
      </div>

      <AllowlistManager
        canGrantFaculty={canManageRoles(session?.user?.role)}
        initialEntries={allowlist.map((a) => ({
          id: a.id,
          githubUsername: a.githubUsername,
          email: a.email,
          note: a.note,
          grantRole: a.grantRole,
          createdAt: a.createdAt.toISOString(),
          githubId: a.githubId,
          holder: (a.githubId && holders.get(a.githubId)) || null,
        }))}
      />
    </div>
  );
}
