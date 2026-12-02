import { cookies } from "next/headers";
import { AboutSection } from "@/components/home/AboutSection";
import {
  type Announcement,
  AnnouncementCarousel,
} from "@/components/home/AnnouncementCarousel";
import {
  type EventCardData,
  EventsSection,
} from "@/components/home/EventsSection";
import { HeroOrbit } from "@/components/home/HeroOrbit";
import {
  type LeaderboardEntry,
  LeaderboardSection,
} from "@/components/home/LeaderboardSection";
import { MembersSection } from "@/components/home/MembersSection";
import { ProjectsSection } from "@/components/home/ProjectsSection";
import { RecruitmentBanner } from "@/components/home/RecruitmentBanner";
import { RecruitmentPopup } from "@/components/home/RecruitmentPopup";
import { StatsSection } from "@/components/home/StatsSection";
import { StatsSyncPing } from "@/components/home/StatsSyncPing";
import { TECH_BY_NAME } from "@/components/home/techStack";
import { Footer } from "@/components/layout/Footer";
import { auth } from "@/lib/auth";
import { db } from "@/lib/db";
import {
  formatEventDateLong,
  formatEventDateShort,
  formatEventDateTime,
  formatEventTime,
} from "@/lib/event-format";
import { orderForDisplay, registrationClosesAt } from "@/lib/event-order";
import { eventTypeLabel, parseFormSchema } from "@/lib/forms";
import { readOnlyAccess } from "@/lib/github-token";
import { LEADERBOARD_VISIBLE_USER_FILTER } from "@/lib/leaderboard";
import { toTitleCase } from "@/lib/names";
import type { ProjectData } from "@/lib/projects";
import {
  publicEvents,
  publicLeaderboard,
  publicProjects,
  publicRecruitmentOpen,
  publicSyncedAt,
} from "@/lib/public-data";
import { parseRegCookie, regCookieName } from "@/lib/registration-cookie";
import { canAccessAdmin } from "@/lib/roles";
import { languagesFromRecord } from "@/lib/stats-utils";
import {
  openSizes,
  parseTeamConfig,
  teamEventFull,
  teamSizeLabel,
} from "@/lib/teams";

export const metadata = {
  // Absolute title so the home page reads cleanly (no "%s — ORBIT" template).
  title: {
    absolute: "ORBIT · DevNation · Leaderboard, Events, Projects & Members",
  },
};

// Server Component: fetch all page data here, map into client-ready shapes.
export default async function V2Page() {
  const session = await auth();
  const userId = session?.user?.id;
  const hasLcUsername = !!session?.user?.lcUsername;
  const isAdmin = canAccessAdmin(session?.user?.role);

  // Every query below is independent, so they run together — this is the
  // most-requested route, and awaiting them one by one stacked five DB round
  // trips (each a cold-start risk on Neon) onto every page view.
  //
  // Published events feed two surfaces: the top announcement strip (first 6) and
  // the full Events grid below the terminal, which paginates (6/page) and is
  // searchable client-side. Fetched once, mapped twice. Capped at 100 — a
  // generous bound (mirroring the leaderboard cap) that keeps the payload small
  // while comfortably covering realistic event volumes. The window keeps the
  // NEWEST 100 (it used to keep the earliest, so past 100 events every new one
  // would have been cut); display order is then upcoming-first (see
  // lib/event-order.ts).
  //
  // Latest cached stats + leaderboard standing for the signed-in user.
  // leaderboardScore.userId is @unique → findUnique.
  //
  // Public leaderboard: the *visible* users by computed total score. Display
  // rank is positional (1..N) so the board reads cleanly even if a hidden user
  // sits between visible ones in the global ranking. Membership is governed by
  // LEADERBOARD_VISIBLE_USER_FILTER (onboarded-or-approved). Up to 100 ranked
  // members — the board paginates these client-side in pages of 10.
  //
  // Only admin-approved projects reach the carousel — member submissions and
  // GitHub-org imports (synced from /admin/projects, pending until approved)
  // share this table, so nothing awaiting review shows up publicly. Bounded like
  // the events and leaderboard queries.
  const [
    eventRows,
    [githubStats, lcStats, leaderboardScore, ghAccount],
    topScores,
    dbProjects,
    syncedAt,
    recruiting,
  ] = await Promise.all([
    // Public data comes from the cross-request cache (lib/public-data.ts);
    // only the signed-in member's own rows are read live.
    publicEvents(),
    userId
      ? Promise.all([
          db.githubStats.findFirst({
            where: { userId },
            orderBy: { fetchedAt: "desc" },
          }),
          db.lcStats.findFirst({
            where: { userId },
            orderBy: { fetchedAt: "desc" },
          }),
          db.leaderboardScore.findUnique({ where: { userId } }),
          db.account.findFirst({
            where: { userId, provider: "github", access_token: { not: null } },
            select: { scope: true },
          }),
        ])
      : [null, null, null, null],
    publicLeaderboard(),
    publicProjects(),
    // Only the leaderboard's freshness readout needs this.
    publicSyncedAt(),
    publicRecruitmentOpen(),
  ]);
  const events = orderForDisplay(eventRows);

  // Events this visitor already registered for — by this browser's cookie
  // (anonymous AJIET registrants) or their account — so the detail panel says
  // so instead of offering REGISTER again. One query, only when there's
  // something to look up.
  const cookieStore = await cookies();
  const myRegIds = events.flatMap((e) => {
    const v = parseRegCookie(cookieStore.get(regCookieName(e.id))?.value);
    return v ? [v] : [];
  });
  // eventId → whether that registration is in a team yet.
  const myRegistrations = new Map(
    myRegIds.length > 0 || userId
      ? (
          await db.registration.findMany({
            where: {
              eventId: { in: events.map((e) => e.id) },
              OR: [
                ...(myRegIds.length > 0 ? [{ id: { in: myRegIds } }] : []),
                ...(userId ? [{ userId }] : []),
              ],
            },
            select: { eventId: true, teamId: true },
          })
        ).map((r) => [r.eventId, r.teamId != null] as const)
      : [],
  );

  // A GitHub account row with a token means we can pull the member's stats. The
  // token itself never leaves the server — only this boolean reaches the client.
  const hasGithubToken = !!ghAccount;

  // Set once the read-only GitHub App is configured: GitHub's page where a
  // member picks which private repos it may read. Old OAuth tokens still carry
  // the write-capable `repo` scope; those members sign in again once.
  const appSlug = process.env.GITHUB_APP_SLUG;
  const privateReposUrl = appSlug
    ? `https://github.com/apps/${encodeURIComponent(appSlug)}/installations/new`
    : null;
  const needsReadOnlySignIn =
    !!privateReposUrl && !!ghAccount && !readOnlyAccess(ghAccount.scope);

  const announcements: Announcement[] = events.slice(0, 6).map((e) => ({
    id: e.id,
    tag: eventTypeLabel(e.eventType ?? "EVENT").toUpperCase(),
    title: e.title,
    body: e.description,
    meta: [formatEventDateShort(e.eventDate), e.location]
      .filter(Boolean)
      .join(" · "),
  }));

  const eventCards: EventCardData[] = events.map((e) => {
    const teamConfig = parseTeamConfig(e.teamConfig);
    const teamSizes = openSizes(
      e.teams.map((t) => ({ decision: t.decision, size: t._count.members })),
    );
    const full =
      (e.capacity != null && e._count.registrations >= e.capacity) ||
      (teamConfig != null && teamEventFull(teamConfig, teamSizes));
    return {
      id: e.id,
      // Stored types use underscores ("CAPTURE_THE_FLAG"); cards show words.
      type: eventTypeLabel(e.eventType ?? "EVENT").toUpperCase(),
      title: e.title,
      description: e.description,
      dateLabel: formatEventDateLong(e.eventDate),
      timeLabel: formatEventTime(e.eventDate),
      location: e.location,
      bannerUrl: e.bannerUrl,
      audience: e.audience as EventCardData["audience"],
      registeredCount: e._count.registrations,
      capacity: e.capacity,
      teams: teamConfig
        ? {
            count: teamSizes.length,
            max: teamConfig.maxTeams,
            sizeLabel: teamSizeLabel(teamConfig),
            matchLabel:
              parseFormSchema(e.formSchema).find(
                (f) => f.id === teamConfig.matchFieldId,
              )?.label ?? null,
          }
        : null,
      // Only surface an explicitly-set deadline. Falling back to the event date
      // (as the closed-check does) would show every event a "register by" line
      // the organizer never wrote.
      deadlineLabel: e.registrationDeadline
        ? formatEventDateTime(e.registrationDeadline)
        : null,
      isFull: full,
      registrationClosed: full || new Date() > registrationClosesAt(e),
      // Team events: registered without a team yet means step 2 is pending.
      registration: !myRegistrations.has(e.id)
        ? null
        : teamConfig && !myRegistrations.get(e.id)
          ? "needs_team"
          : "registered",
    };
  });

  const leaderboard: LeaderboardEntry[] = topScores.map((s, i) => ({
    rank: i + 1,
    name: toTitleCase(s.user.name),
    username: s.user.githubUsername,
    image: s.user.image,
    score: Math.round(s.totalScore),
    githubScore: Math.round(s.githubScore),
    lcScore: Math.round(s.lcScore),
    eventScore: Math.round(s.eventScore),
  }));

  // The player's "GLOBAL STANDING" must agree with the public board, so we
  // derive it from the *same* population the board ranks over (the shared
  // LEADERBOARD_VISIBLE_USER_FILTER) instead of trusting leaderboardScore.rank —
  // that stored rank is computed across *every* user (hidden/rejected included),
  // so a hidden member who outscores you would inflate it by one. Counting
  // members who strictly outscore the player (+1) is also immune to stale
  // recomputes and manual DB deletions.
  const playerRank =
    userId && leaderboardScore
      ? (await db.leaderboardScore.count({
          where: {
            user: LEADERBOARD_VISIBLE_USER_FILTER,
            totalScore: { gt: leaderboardScore.totalScore },
          },
        })) + 1
      : null;

  const PROJECT_STATUS_LABEL: Record<string, string> = {
    planning: "WIP",
    active: "ACTIVE",
    completed: "SHIPPED",
    stalled: "STALLED",
  };
  const projects: ProjectData[] = dbProjects.map((p) => ({
    id: p.id,
    title: p.title.toUpperCase(),
    // Admin-pasted cover; null renders the placeholder cartridge.
    imageUrl: p.imageUrl,
    description: p.description ?? "",
    techStack: Array.isArray(p.techStack) ? (p.techStack as string[]) : [],
    githubUrl: p.githubRepoUrl,
    demoUrl: p.demoUrl,
    status: PROJECT_STATUS_LABEL[p.status] ?? "ACTIVE",
    progressPct: p.progressPct,
  }));

  // Rendered here, on the server, so the client bundle carries only these SVGs
  // and not the whole icon catalogue (see ProjectsSection's TechIcons).
  const techIcons: Record<string, React.ReactNode> = {};
  for (const name of new Set(projects.flatMap((p) => p.techStack))) {
    const Icon = TECH_BY_NAME[name]?.Icon;
    if (Icon)
      techIcons[name] = <Icon className="size-3.5 shrink-0 text-brand-light" />;
  }

  return (
    // relative: the RECRUITING strip is positioned against the page, i.e.
    // against the bottom of the 100px header — not the layout wrapper, whose
    // top also holds the pending-member banner when one is shown.
    <div className="relative min-h-screen">
      {/* Kicks off a background stats refresh when the cache is stale — the
          SWR replacement for the old GitHub Actions cron (see lib/sync.ts). */}
      <StatsSyncPing />
      {recruiting && (
        <>
          <RecruitmentBanner />
          <RecruitmentPopup />
        </>
      )}
      <HeroOrbit />
      <AnnouncementCarousel announcements={announcements} />
      {/* PLAYER STATS is personal — only rendered for signed-in members.
          Faculty aren't ranked and have no LeetCode, so they skip it. */}
      {userId && session?.user?.role !== "faculty" && (
        <StatsSection
          userId={userId}
          isAdmin={isAdmin}
          hasGithubToken={hasGithubToken}
          needsReadOnlySignIn={needsReadOnlySignIn}
          privateReposUrl={privateReposUrl}
          hasLcUsername={hasLcUsername}
          github={
            githubStats
              ? {
                  reposCount: githubStats.reposCount,
                  totalCommits: githubStats.totalCommits,
                  totalPrs: githubStats.totalPrs,
                  totalStars: githubStats.totalStars,
                  openSourcePrs: githubStats.openSourcePrs,
                  topLanguages: languagesFromRecord(
                    githubStats.topLanguages as Record<string, number>,
                  ),
                  fetchedAt: githubStats.fetchedAt.toISOString(),
                }
              : null
          }
          leetcode={
            lcStats
              ? {
                  totalSolved: lcStats.totalSolved,
                  easySolved: lcStats.easySolved,
                  mediumSolved: lcStats.mediumSolved,
                  hardSolved: lcStats.hardSolved,
                  lcRanking: lcStats.lcRanking,
                  streak: lcStats.streak,
                  fetchedAt: lcStats.fetchedAt.toISOString(),
                }
              : null
          }
          rank={
            leaderboardScore
              ? {
                  rank: playerRank,
                  totalScore: leaderboardScore.totalScore,
                }
              : null
          }
        />
      )}
      <AboutSection />
      <EventsSection events={eventCards} />
      <LeaderboardSection
        entries={leaderboard}
        syncedAt={syncedAt?.toISOString() ?? null}
      />
      <ProjectsSection projects={projects} techIcons={techIcons} />
      <MembersSection />
      <Footer />
    </div>
  );
}
