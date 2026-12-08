import { randomUUID } from "node:crypto";
import type { Prisma } from "@prisma/client";
import { type NextRequest, NextResponse } from "next/server";
import { logAudit } from "@/lib/audit";
import { db } from "@/lib/db";
import { rateLimit, rateLimitKey, tooManyRequests } from "@/lib/rate-limit";
import { rateLimitDb } from "@/lib/rate-limit-db";
import {
  CV_MAX_BYTES,
  fieldErrors,
  looksLikePdf,
  recruitmentApplicationSchema,
} from "@/lib/recruitment";
import { isRecruitmentOpen } from "@/lib/recruitment-config";
import { CV_BUCKET, getSupabaseAdmin } from "@/lib/supabase";
import { isFirstYearId } from "@/lib/usn";

// Public: applicants have no account. Throttled like event registration, and
// refused outright while an admin has recruitment switched off.
//
// Multipart: `data` is the application as JSON, `cv` an optional PDF. The CV
// rides in the same request (no separate public upload endpoint), so a file is
// only ever stored for an application that passed every check below.
// Shared across every server instance (lib/rate-limit-db.ts), so the form
// can't be looped to fill storage. A campus drive on one Wi-Fi IP may need a
// higher per-IP number.
const APPLY_PER_IP_PER_DAY = 3;
const APPLY_PER_DAY = 100;
const DAY_MS = 24 * 60 * 60_000;

export async function POST(req: NextRequest) {
  // Anonymous form (applicants needn't have an account), keyed by IP. The
  // ceiling allows a recruitment drive on campus Wi-Fi, where everyone shares
  // one egress IP, while still stopping a loop uploading CVs.
  const limit = rateLimit(rateLimitKey(req, "recruitment-apply"), 20, 60_000);
  if (!limit.ok) return tooManyRequests(limit);

  if (!(await isRecruitmentOpen())) {
    return NextResponse.json(
      { error: "Recruitment is closed" },
      { status: 403 },
    );
  }

  const form = await req.formData().catch(() => null);
  let body: unknown = null;
  try {
    body = JSON.parse(String(form?.get("data") ?? ""));
  } catch {}
  if (!form || !body)
    return NextResponse.json({ error: "Invalid body" }, { status: 400 });

  const parsed = recruitmentApplicationSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Validation failed", fields: fieldErrors(parsed.error) },
      { status: 422 },
    );
  }
  const data = parsed.data;

  // Optional CV. An empty file input still posts a zero-byte File; treat it as
  // absent. The declared type is client-controlled, so the bytes are checked.
  const cvField = form.get("cv");
  const cvFile = cvField instanceof File && cvField.size > 0 ? cvField : null;
  let cvBytes: Buffer | null = null;
  if (cvFile) {
    if (cvFile.size > CV_MAX_BYTES) {
      return NextResponse.json(
        {
          error: "Validation failed",
          fields: { cv: "CV must be 2 MB or less" },
        },
        { status: 422 },
      );
    }
    cvBytes = Buffer.from(await cvFile.arrayBuffer());
    if (!looksLikePdf(cvBytes)) {
      return NextResponse.json(
        { error: "Validation failed", fields: { cv: "CV must be a PDF" } },
        { status: 422 },
      );
    }
  }

  // Counted only once an application passed every check, so typos don't
  // burn the day's allowance, and before the duplicate check so it can't be
  // probed in bulk. Per IP first, so one blocked IP can't eat the
  // global cap.
  const perIp = await rateLimitDb(
    rateLimitKey(req, "recruitment-apply-day"),
    APPLY_PER_IP_PER_DAY,
    DAY_MS,
  );
  if (!perIp.ok) return tooManyRequests(perIp);
  const overall = await rateLimitDb(
    "recruitment-apply-day:all",
    APPLY_PER_DAY,
    DAY_MS,
  );
  if (!overall.ok) {
    return NextResponse.json(
      { error: "We've had too many applications today. Try again tomorrow." },
      {
        status: 429,
        headers: { "Retry-After": String(overall.retryAfterSeconds) },
      },
    );
  }

  // One open application per person. A rejected applicant may apply again in a
  // later drive, so only pending rows block. A duplicate gets the same answer
  // as a fresh application: a stranger typing someone's USN or email must not
  // learn whether that person applied.
  // A first-year's Roll No-Section repeats across branches (014-A in CSE and
  // 014-A in ECE are two students), so it only matches in the same branch.
  const pendingDuplicate: Prisma.RecruitmentApplicationWhereInput = {
    status: "pending",
    OR: [
      isFirstYearId(data.usn)
        ? { usn: data.usn, branch: data.branch }
        : { usn: data.usn },
      { email: data.email },
    ],
  };
  const existing = await db.recruitmentApplication.findFirst({
    where: pendingDuplicate,
    select: { id: true },
  });
  if (existing) return received();

  // Random name → no path traversal, no collisions, nothing personal in it.
  const cvPath = cvBytes ? `${randomUUID()}.pdf` : null;
  if (cvBytes && cvPath) {
    const { error } = await getSupabaseAdmin()
      .storage.from(CV_BUCKET)
      .upload(cvPath, cvBytes, {
        contentType: "application/pdf",
        upsert: false,
      });
    if (error) {
      console.error("CV upload error:", error);
      return NextResponse.json(
        { error: "Could not upload your CV, try again" },
        { status: 502 },
      );
    }
  }

  // The check above is only a fast path. Two submissions racing (two tabs, a
  // script) would both pass it, so re-check under a per-USN advisory lock in
  // the same transaction as the insert — the second one now waits, sees the
  // first row and gets the 409.
  let created: { id: string } | null;
  try {
    created = await db.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`recruit:${data.usn.toLowerCase()}`}))`;
      const dup = await tx.recruitmentApplication.findFirst({
        where: pendingDuplicate,
        select: { id: true },
      });
      if (dup) return null;
      return tx.recruitmentApplication.create({
        data: { ...data, cvPath },
        select: { id: true },
      });
    });
  } catch (e) {
    // Don't leave an orphaned CV behind when the row never got written.
    if (cvPath)
      await getSupabaseAdmin().storage.from(CV_BUCKET).remove([cvPath]);
    throw e;
  }
  if (!created) {
    if (cvPath)
      await getSupabaseAdmin().storage.from(CV_BUCKET).remove([cvPath]);
    return received();
  }

  void logAudit({
    action: "recruitment.apply",
    actorName: data.name,
    summary: `${data.name} applied to join`,
  });

  return received();
}

// same reply for a new application and a duplicate (see the check above)
function received() {
  return NextResponse.json({ received: true }, { status: 201 });
}
