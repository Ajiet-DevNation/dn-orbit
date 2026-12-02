import { db } from "@/lib/db";
import {
  decryptToken,
  encryptToken,
  isEncryptedToken,
} from "@/lib/token-crypto";

// GitHub App user tokens live 8 hours; renew this many seconds before expiry.
const RENEW_EARLY_S = 120;

export function needsRenewal(
  expiresAt: number | null,
  hasRefreshToken: boolean,
  nowS: number,
): boolean {
  return (
    expiresAt !== null && hasRefreshToken && expiresAt - RENEW_EARLY_S <= nowS
  );
}

// false for an old OAuth-app token holding `repo` (read AND write on private
// repos); that member must sign in again to get a read-only GitHub App token
export function readOnlyAccess(scope: string | null): boolean {
  return !scope?.split(/[\s,]+/).includes("repo");
}

const nowS = () => Math.floor(Date.now() / 1000);

// Swap the refresh token for a new pair. GitHub refresh tokens are single-use,
// so renewals of one account are serialised and re-checked under a lock: a
// second caller just picks up the token the first one stored.
async function renewToken(accountId: string): Promise<string | null> {
  return db.$transaction(
    async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`gh-renew:${accountId}`}))`;
      const row = await tx.account.findUnique({
        where: { id: accountId },
        select: { access_token: true, refresh_token: true, expires_at: true },
      });
      if (!row?.access_token) return null;
      if (!needsRenewal(row.expires_at, !!row.refresh_token, nowS()))
        return decryptToken(row.access_token);

      const refreshToken = decryptToken(row.refresh_token);
      if (!refreshToken) return null;
      const res = await fetch("https://github.com/login/oauth/access_token", {
        method: "POST",
        headers: {
          Accept: "application/json",
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          client_id: process.env.GITHUB_CLIENT_ID,
          client_secret: process.env.GITHUB_CLIENT_SECRET,
          grant_type: "refresh_token",
          refresh_token: refreshToken,
        }),
      });
      // GitHub reports a bad refresh token as 200 + { error }, so check the body.
      const body = (await res.json().catch(() => null)) as {
        access_token?: string;
        refresh_token?: string;
        expires_in?: number;
        error?: string;
      } | null;
      if (!body?.access_token) {
        console.error(
          "[github-token] renewal failed:",
          body?.error ?? res.status,
        );
        return null;
      }
      await tx.account.update({
        where: { id: accountId },
        data: {
          access_token: encryptToken(body.access_token),
          refresh_token: body.refresh_token
            ? encryptToken(body.refresh_token)
            : row.refresh_token,
          expires_at: body.expires_in ? nowS() + body.expires_in : null,
        },
      });
      return body.access_token;
    },
    { maxWait: 5_000, timeout: 15_000 },
  );
}

/**
 * A member's GitHub OAuth token, decrypted, or null. The one place that reads
 * Account.access_token for use. A legacy plaintext token is re-encrypted the
 * first time it is read, so existing rows migrate without a script.
 */
export async function githubAccessToken(
  userId: string,
): Promise<string | null> {
  const account = await db.account.findFirst({
    where: { userId, provider: "github", access_token: { not: null } },
    select: {
      id: true,
      access_token: true,
      refresh_token: true,
      expires_at: true,
    },
  });
  const stored = account?.access_token;
  if (!account || !stored) return null;
  if (needsRenewal(account.expires_at, !!account.refresh_token, nowS()))
    return renewToken(account.id);
  const token = decryptToken(stored);
  if (token && !isEncryptedToken(stored)) {
    const encrypted = encryptToken(token);
    if (encrypted && encrypted !== stored) {
      await db.account
        .update({
          where: { id: account.id },
          data: { access_token: encrypted },
        })
        .catch((e) => console.error("[github-token] re-encrypt failed:", e));
    }
  }
  return token;
}
