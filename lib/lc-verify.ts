// Proof that a member owns the LeetCode handle they link. LeetCode has no
// OAuth, so the member pastes a short code into their LeetCode profile's
// "About me" and we read it back from the public profile.
//
// The code is derived from the user id (HMAC under the auth secret), not
// stored: no schema, nothing to expire. It is bound to the CLAIMANT, so seeing
// someone else's code is useless — you would still need to edit the target
// LeetCode account's profile.

import { createHmac } from "node:crypto";
import { fetchLeetCodeProfile } from "@/lib/lc-fetcher";

/** "orbit-" + 8 hex chars, stable per user. */
export function lcVerifyCode(userId: string): string {
  const secret = process.env.AUTH_SECRET ?? process.env.NEXTAUTH_SECRET;
  // Same rule as lib/auth.ts: no secret, no fallback.
  if (!secret) throw new Error("AUTH_SECRET is not set");
  const mac = createHmac("sha256", secret)
    .update(`lc-verify:${userId}`)
    .digest("hex");
  return `orbit-${mac.slice(0, 8)}`;
}

export function aboutMeHasCode(
  aboutMe: string | null | undefined,
  code: string,
): boolean {
  return !!aboutMe?.toLowerCase().includes(code.toLowerCase());
}

/** Null when `userId` has proved `handle` is theirs; else the error to show. */
export async function checkLcOwnership(
  handle: string,
  userId: string,
): Promise<string | null> {
  let aboutMe: string | null;
  try {
    ({ aboutMe } = await fetchLeetCodeProfile(handle));
  } catch {
    return "Incorrect LeetCode username. Profile not found.";
  }
  const code = lcVerifyCode(userId);
  return aboutMeHasCode(aboutMe, code)
    ? null
    : `To prove this LeetCode account is yours, add ${code} to its profile's About me, then save again. You can remove it afterwards.`;
}
