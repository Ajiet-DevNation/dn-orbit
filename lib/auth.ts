//updated

import { PrismaAdapter } from "@auth/prisma-adapter";
import type { Prisma } from "@prisma/client";
import type { DefaultSession, Session } from "next-auth";
import NextAuth from "next-auth";
import type { Adapter, AdapterUser } from "next-auth/adapters";
import GitHub from "next-auth/providers/github";
import { cache } from "react";
import { pickAllowlistRow, verifiedEmails } from "@/lib/allowlist";
import { db } from "@/lib/db";
import type { Role } from "@/lib/roles";
import type { ApprovalStatus } from "@/lib/status";
import { encryptToken } from "@/lib/token-crypto";

declare module "next-auth" {
  interface Session {
    user: {
      id: string;
      role: Role;
      status: ApprovalStatus;
      usn: string | null;
      branch: string | null;
      lcUsername: string | null;
      githubUsername: string;
    } & DefaultSession["user"];
  }
  interface User {
    role: Role;
    status: ApprovalStatus;
    usn: string | null;
    branch: string | null;
    lcUsername: string | null;
    githubId: string;
    githubUsername: string;
  }
}

const baseAdapter = PrismaAdapter(db) as Adapter;

// ── Membership gate ──────────────────────────────────────────────────────────
// The public can browse the site freely; sign-in is reserved for club members.
// A user may sign in only if their GitHub login/verified email is on the admin-managed
// Allowlist. An allowlist row may carry `grantRole`, applied on FIRST sign-in
// only — this is how the first admin of a fresh deploy gets in before any
// admin UI exists (`prisma db seed` writes president-grant rows; see
// prisma/seed.ts). After that first sign-in, the User.role column is the sole
// source of truth, managed from the admin panel.

// How long a JWT may keep a cached role/status before the next session access
// re-reads it from the DB. Zero: every server-side session read re-checks, so
// a demoted or rejected admin loses access on their very next request. Cost
// is one primary-key lookup per request (auth() is memoised per render).
const ROLE_SYNC_MS = 0;

// The invite this GitHub account may use, or null when it isn't invited. An
// invite already bound to another account id never matches (lib/allowlist.ts),
// so a freed username or an unverified email can't borrow someone's invite.
// Allowlist stores lowercased values; `emails` are verified and lowercased.
async function allowlistEntry(
  githubId: string,
  githubUsername: string | null | undefined,
  emails: string[],
) {
  const or: Prisma.AllowlistWhereInput[] = [{ githubId }];
  const u = githubUsername?.toLowerCase();
  if (u) or.push({ githubUsername: u });
  if (emails.length > 0) or.push({ email: { in: emails } });
  const rows = await db.allowlist.findMany({ where: { OR: or }, take: 20 });
  return pickAllowlistRow(rows, githubId);
}

// Second gate (on top of the allowlist): a user an admin has rejected can no
// longer sign in. Matched by account id and verified email, never by a
// username someone else may own now.
async function isRejected(
  githubId: string,
  emails: string[],
): Promise<boolean> {
  const or: Prisma.UserWhereInput[] = [{ githubId }];
  for (const email of emails)
    or.push({ email: { equals: email, mode: "insensitive" } });
  const row = await db.user.findFirst({
    where: { OR: or, status: "rejected" },
    select: { id: true },
  });
  return row !== null;
}

// GitHub profile with only VERIFIED emails. Auth.js's default falls back to
// whatever /user/emails lists first, verified or not.
async function githubProfile(accessToken: string | undefined) {
  const headers = {
    Authorization: `Bearer ${accessToken}`,
    Accept: "application/vnd.github+json",
    "User-Agent": "dn-orbit",
  };
  const res = await fetch("https://api.github.com/user", { headers });
  if (!res.ok) throw new Error(`GitHub /user failed: ${res.status}`);
  const profile = await res.json();
  const emailsRes = await fetch("https://api.github.com/user/emails", {
    headers,
  });
  const emails = emailsRes.ok ? verifiedEmails(await emailsRes.json()) : [];
  return { ...profile, email: emails[0] ?? null, verified_emails: emails };
}

const customAdapter: Adapter = {
  ...baseAdapter,
  // GitHub tokens are stored encrypted (lib/token-crypto.ts); read them back
  // through lib/github-token.ts, never straight off the Account row.
  linkAccount: (account) =>
    baseAdapter.linkAccount?.({
      ...account,
      access_token: encryptToken(account.access_token) ?? undefined,
      refresh_token: encryptToken(account.refresh_token) ?? undefined,
    }),
  createUser: async (user) => {
    const u = user as unknown as AdapterUser & {
      githubId: string;
      githubUsername: string;
    };
    // A grantRole on the person's allowlist row seeds their initial tier
    // (bootstrap admins). Everyone else starts as a pending AJIET student —
    // the President promotes them into membership/admin tiers from the panel.
    // signIn has already bound the invite to this account id.
    const grant = (
      await db.allowlist.findUnique({
        where: { githubId: u.githubId },
        select: { grantRole: true },
      })
    )?.grantRole;
    // Merge GitHub-specific columns with Auth.js user fields the adapter expects
    const created = await db.user.create({
      data: {
        githubId: u.githubId,
        githubUsername: u.githubUsername,
        email: u.email?.trim() || `${u.githubId}@users.noreply.github.com`,
        name: u.name ?? u.githubUsername ?? "Unknown",
        image: u.image,
        emailVerified: u.emailVerified,
        role: grant ?? "ajiet_student",
        status: grant ? "approved" : "pending",
        // Enrol in the stats drip queue immediately, with no fetch timestamps —
        // which sorts them first, so a new member's stats land on the very next
        // drain rather than waiting out a TTL.
        statsSyncState: { create: {} },
      },
    });
    return created as unknown as AdapterUser;
  },
};

// No fallback secret: a hard-coded one is public in this repo, so a deploy that
// lost its env var would accept forged JWTs (any role). Unset, Auth.js refuses
// to sign or read sessions instead — sign-in fails closed.
const nextAuth = NextAuth({
  secret: process.env.AUTH_SECRET ?? process.env.NEXTAUTH_SECRET,
  adapter: customAdapter,
  session: {
    strategy: "jwt",
  },
  // Route NextAuth's sign-in and error screens to our 8-bit login page instead
  // of the unstyled built-in pages. A denied sign-in (signIn callback → false)
  // lands on /login?error=AccessDenied, which the page renders as a pixel alert.
  pages: {
    signIn: "/login",
    error: "/login",
  },
  providers: [
    GitHub({
      // Asserting these non-null claimed a guarantee the environment does not
      // make. They are genuinely optional at the type level; when unset,
      // NextAuth fails the OAuth handshake either way, and Admin → Settings now
      // reports exactly which variable is missing instead of leaving an
      // operator to infer it from a provider error.
      clientId: process.env.GITHUB_CLIENT_ID ?? "",
      clientSecret: process.env.GITHUB_CLIENT_SECRET ?? "",
      authorization: {
        params: {
          // GITHUB_CLIENT_ID/SECRET belong to a GitHub App with read-only
          // permissions (Contents, Pull requests, Email addresses). A GitHub
          // App ignores this scope list; its tokens can never write, and reach
          // private repos only where the member installed the app (the
          // "choose private repos" link). The scopes below only matter while
          // an old OAuth App is still configured: profile and email, never
          // `repo`, which would grant write access.
          scope: "read:user user:email",
        },
      },
      userinfo: {
        request: ({ tokens }: { tokens: { access_token?: string } }) =>
          githubProfile(tokens.access_token),
      },
      profile(profile) {
        return {
          id: profile.id.toString(),
          name: profile.name ?? profile.login,
          email: profile.email,
          image: profile.avatar_url,
          githubId: profile.id.toString(),
          githubUsername: profile.login,
          role: "ajiet_student",
          status: "pending",
          usn: null,
          branch: null,
          lcUsername: null,
        };
      },
      // No allowDangerousEmailAccountLinking: with one provider it only ever
      // let a second GitHub account carrying a member's email take over that
      // member's account.
    }),
  ],
  callbacks: {
    // Gate sign-in to allowlisted club members. Returning false aborts before
    // any user record is created and redirects the visitor to
    // /login?error=AccessDenied (mapped to ACCESS_DENIED on the login page).
    async signIn({ profile }) {
      if (profile?.id == null) return false;
      const githubId = String(profile.id);
      const login = profile.login as string | undefined;
      const emails = (profile.verified_emails as string[] | undefined) ?? [];
      const entry = await allowlistEntry(githubId, login, emails);
      if (!entry) return false;
      if (await isRejected(githubId, emails)) return false;
      if (entry.githubId === null) {
        // First sign-in claims the invite for this account id, for good.
        try {
          const { count } = await db.allowlist.updateMany({
            where: { id: entry.id, githubId: null },
            data: { githubId },
          });
          if (count === 0) return false;
        } catch {
          return false;
        }
      }
      return true;
    },
    async jwt({ token, user, account, trigger }) {
      if (user) {
        token.id = user.id;
        token.role = user.role;
        token.status = user.status;
        token.usn = user.usn;
        token.branch = user.branch;
        token.lcUsername = user.lcUsername;
        token.githubUsername = (
          user as { githubUsername?: string }
        ).githubUsername;
        token.roleSyncedAt = Date.now();
      } else if (token.id) {
        // Live RBAC + profile: re-read role/status and the onboarding fields
        // from the DB so admin changes and profile edits take effect without
        // the user re-authenticating. Throttled to at most one query per
        // ROLE_SYNC_MS per active session; an explicit client update() bypasses
        // the throttle for an instant self-refresh.
        //
        // The client's update() payload is deliberately ignored. It used to be
        // copied into the token, so any signed-in browser could call
        // update({ usn, branch, lcUsername }) and walk past the onboarding gate
        // in proxy.ts without ever saving a profile. The DB is the only source.
        const lastSynced = (token.roleSyncedAt as number | undefined) ?? 0;
        const force = trigger === "update";
        if (force || Date.now() - lastSynced >= ROLE_SYNC_MS) {
          const fresh = await db.user.findUnique({
            where: { id: token.id as string },
            select: {
              role: true,
              status: true,
              usn: true,
              branch: true,
              lcUsername: true,
              githubUsername: true,
              name: true,
            },
          });
          // Deleted or rejected since sign-in: end the session now rather
          // than letting the cookie ride out its 30 days. (Returning null
          // makes Auth.js treat the request as signed out.)
          if (!fresh || fresh.status === "rejected") return null;
          token.role = fresh.role;
          token.status = fresh.status;
          token.usn = fresh.usn;
          token.branch = fresh.branch;
          token.lcUsername = fresh.lcUsername;
          token.githubUsername = fresh.githubUsername;
          token.name = fresh.name;
          token.roleSyncedAt = Date.now();
        }
      }
      if (account) {
        // The token itself never goes into the JWT — nothing reads it there,
        // and the cookie is not where a repo-scoped credential should live.
        // Persist the freshest GitHub token, its renewal pair and scope back
        // to the DB. The background leaderboard cron (lib/statsSync.ts) reads
        // the token from the Account row, not this JWT — so after a member
        // signs in again (e.g. moving from an old write-capable OAuth token to
        // a read-only GitHub App one) the cron must not keep the stale token.
        // updateMany is a safe no-op on first sign-in (the adapter writes the
        // same token to the row moments later) and only ever touches this
        // user's GitHub account row.
        if (account.provider === "github" && token.id) {
          await db.account.updateMany({
            where: { userId: token.id as string, provider: "github" },
            data: {
              access_token: encryptToken(account.access_token) ?? null,
              refresh_token: encryptToken(account.refresh_token) ?? null,
              expires_at: account.expires_at ?? null,
              scope: account.scope ?? null,
            },
          });
        }
      }
      return token;
    },
    async session({ session, token }) {
      session.user.id = token.id as string;
      session.user.role = token.role as Role;
      session.user.status = token.status as ApprovalStatus;
      session.user.usn = token.usn as string | null;
      session.user.branch = token.branch as string | null;
      session.user.lcUsername = token.lcUsername as string | null;
      session.user.githubUsername =
        (token.githubUsername as string | undefined) ?? "";
      // NOTE: the GitHub access token deliberately stays OUT of the session.
      // `/api/auth/session` is readable by client JS, so exposing it there would
      // leak the token to the browser. It lives only in the DB Account row,
      // encrypted, read via lib/github-token.ts. Never add it to `session.user`.
      return session;
    },
  },
});

export const { handlers, signIn } = nextAuth;

/**
 * The current session, or null. Two things on top of Auth.js's own auth():
 *
 * - Fails closed: only a session that carries a user id counts. A
 *   misconfigured Auth.js can hand back an object without one, and every
 *   caller here treats "truthy session" as signed in.
 * - Memoised per request with React cache(): layouts, pages and the root
 *   layout each call auth(), and every call past the 30s sync window re-read
 *   the user from the DB.
 */
export const auth = cache(async (): Promise<Session | null> => {
  const session = await nextAuth.auth();
  return session?.user?.id ? session : null;
});
