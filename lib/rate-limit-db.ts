import { createHash } from "node:crypto";
import { db } from "@/lib/db";
import type { RateLimitResult } from "@/lib/rate-limit";

// Same fixed window as lib/rate-limit.ts, but the counter lives in Postgres,
// so a request landing on a fresh serverless instance can't start from zero.
// One atomic upsert per call. Use it for anonymous writes that cost something
// (a stored CV, a sent email), not as a hot-path limiter.

// expired rows are swept on roughly this share of calls
const SWEEP_CHANCE = 0.02;

export async function rateLimitDb(
  key: string,
  limit: number,
  windowMs: number,
): Promise<RateLimitResult> {
  const hashed = createHash("sha256").update(key).digest("hex");
  // App clock for every comparison, never the DB's now(): the column has no
  // time zone, so mixing the two would shift windows by the server's offset.
  const now = new Date();
  const resetAt = new Date(now.getTime() + windowMs);
  const [row] = await db.$queryRaw<{ count: number; reset_at: Date }[]>`
    INSERT INTO rate_limits (key, count, reset_at)
    VALUES (${hashed}, 1, ${resetAt})
    ON CONFLICT (key) DO UPDATE SET
      count = CASE WHEN rate_limits.reset_at <= ${now} THEN 1
                   ELSE rate_limits.count + 1 END,
      reset_at = CASE WHEN rate_limits.reset_at <= ${now} THEN EXCLUDED.reset_at
                      ELSE rate_limits.reset_at END
    RETURNING count, reset_at
  `;
  if (Math.random() < SWEEP_CHANCE) {
    void db.$executeRaw`DELETE FROM rate_limits WHERE reset_at < ${now}`.catch(
      () => {},
    );
  }
  const until = row.reset_at.getTime();
  return {
    ok: row.count <= limit,
    remaining: Math.max(0, limit - row.count),
    resetAt: until,
    retryAfterSeconds: Math.max(1, Math.ceil((until - Date.now()) / 1000)),
  };
}

// Gmail allows about 500 recipients a day; keep headroom for recruitment mail.
const MAILS_PER_DAY = 300;
const MAILS_PER_INBOX_PER_DAY = 5;
const DAY_MS = 24 * 60 * 60_000;

// may an anonymously triggered email go to this address? Public forms take
// any address, so cap per inbox and per day: the club's Gmail must not become
// a way to flood someone or burn its quota. Inbox first, so one flooded
// address can't eat the shared cap.
export async function mailAllowed(to: string): Promise<RateLimitResult> {
  const inbox = await rateLimitDb(
    `mail:to:${to.trim().toLowerCase()}`,
    MAILS_PER_INBOX_PER_DAY,
    DAY_MS,
  );
  return inbox.ok ? rateLimitDb("mail:all", MAILS_PER_DAY, DAY_MS) : inbox;
}
