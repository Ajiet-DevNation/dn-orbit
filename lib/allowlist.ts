// Sign-in allowlist rules (no DB). The pure parts are unit-tested.
//
// A GitHub username can be renamed and then registered by someone else, and
// GitHub returns unverified addresses from /user/emails. So an invite is only
// matched by username or email until its first sign-in; after that it belongs
// to that GitHub account's numeric id, which never changes.

export interface GithubEmail {
  email: string;
  primary?: boolean;
  verified?: boolean;
}

// verified addresses only, lowercased, primary first
export function verifiedEmails(list: unknown): string[] {
  if (!Array.isArray(list)) return [];
  const ok = (list as GithubEmail[]).filter(
    (e) => e && typeof e.email === "string" && e.verified === true,
  );
  ok.sort((a, b) => Number(!!b.primary) - Number(!!a.primary));
  return [...new Set(ok.map((e) => e.email.trim().toLowerCase()))];
}

export interface AllowlistRow {
  id: string;
  githubId: string | null;
}

// the invite this GitHub account may use: its own bound row, else an unclaimed
// one; a row bound to another account never counts
export function pickAllowlistRow<T extends AllowlistRow>(
  rows: T[],
  githubId: string,
): T | null {
  return (
    rows.find((r) => r.githubId === githubId) ??
    rows.find((r) => r.githubId === null) ??
    null
  );
}

// numeric id behind a GitHub login, or null when no such user account exists
export async function githubAccountId(login: string): Promise<string | null> {
  const headers: Record<string, string> = {
    Accept: "application/vnd.github+json",
    "User-Agent": "dn-orbit",
    "X-GitHub-Api-Version": "2022-11-28",
  };
  if (process.env.GITHUB_TOKEN) {
    headers.Authorization = `Bearer ${process.env.GITHUB_TOKEN}`;
  }
  const res = await fetch(
    `https://api.github.com/users/${encodeURIComponent(login)}`,
    { headers, cache: "no-store" },
  );
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`GitHub /users lookup failed: ${res.status}`);
  const body = (await res.json()) as { id?: unknown; type?: unknown };
  return body.type === "User" && typeof body.id === "number"
    ? String(body.id)
    : null;
}
