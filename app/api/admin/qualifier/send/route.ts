// The qualifier's emails from the admin panel. Real invites go in batches:
// the panel calls again until none remain. Test sends reach test teams only.

import { NextResponse } from "next/server";
import { adminQualifier } from "@/lib/qualifier-admin";
import {
  sendRealInvites,
  sendTestInvites,
  sendTestResults,
} from "@/lib/qualifier-send";
import { tooManyRequests } from "@/lib/rate-limit";
import { rateLimitDb } from "@/lib/rate-limit-db";
import { parseBody, qualifierSendSchema } from "@/lib/validation";

export const maxDuration = 60;

// Test sends repeat freely, so cap them: each one is a few real emails.
const TEST_SENDS = 6;
const TEST_WINDOW_MS = 10 * 60_000;

export async function POST(req: Request) {
  const parsed = await parseBody(req, qualifierSendSchema);
  if (!parsed.ok)
    return NextResponse.json({ error: parsed.error }, { status: 400 });
  const { eventId, kind, mode } = parsed.data;
  const found = await adminQualifier(eventId);
  if (!found.ok) return found.res;
  const { q, admin } = found;

  if (mode === "test") {
    const limit = await rateLimitDb(
      `qual-test-send:${eventId}`,
      TEST_SENDS,
      TEST_WINDOW_MS,
    );
    if (!limit.ok) return tooManyRequests(limit);
    return NextResponse.json(
      kind === "invite" ? await sendTestInvites(q) : await sendTestResults(q),
    );
  }
  if (q.endsAt <= new Date())
    return NextResponse.json(
      { error: "The qualifier is over: no more invites." },
      { status: 409 },
    );
  return NextResponse.json(await sendRealInvites(q, admin));
}
