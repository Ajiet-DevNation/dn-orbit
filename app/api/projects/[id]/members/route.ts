import { Prisma } from "@prisma/client";
import { type NextRequest, NextResponse } from "next/server";
import { isApproved } from "@/lib/access";
import { logAudit } from "@/lib/audit";
import { auth } from "@/lib/auth";
import { db } from "@/lib/db";
import { invalidatePublic, PUBLIC_TAG } from "@/lib/public-tags";
import { canAccessAdmin } from "@/lib/roles";
import { parseBody, projectMemberSchema } from "@/lib/validation";

type Params = { params: Promise<{ id: string }> };

// Helper to verify authorization
async function isAuthorized(projectId: string, userId: string, role: string) {
  if (canAccessAdmin(role)) return true;
  const project = await db.project.findUnique({
    where: { id: projectId },
    select: { leadId: true },
  });
  return project?.leadId === userId;
}

export async function POST(req: NextRequest, { params }: Params) {
  try {
    const session = await auth();
    if (!session)
      return NextResponse.json({ error: "Unauthenticated" }, { status: 401 });
    if (!(await isApproved(session.user.id)))
      return NextResponse.json({ error: "Pending approval" }, { status: 403 });

    const { id: projectId } = await params;

    if (!(await isAuthorized(projectId, session.user.id, session.user.role))) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }

    const parsed = await parseBody(req, projectMemberSchema);
    if (!parsed.ok) {
      return NextResponse.json({ error: parsed.error }, { status: 400 });
    }
    const { userId, role } = parsed.data;

    // Who is listed on an APPROVED project is public, so a lead adding someone
    // sends it back to moderation, same as editing its content
    // (../route.ts). Otherwise a lead could name any member as a contributor
    // with no one reviewing it. Admin edits keep the decision.
    const project = await db.project.findUnique({
      where: { id: projectId },
      select: { reviewStatus: true, title: true },
    });
    const sendBackToReview =
      !canAccessAdmin(session.user.role) &&
      project?.reviewStatus === "approved";

    const [member] = await db.$transaction([
      db.projectMember.create({ data: { projectId, userId, role } }),
      ...(sendBackToReview
        ? [
            db.project.update({
              where: { id: projectId },
              data: {
                reviewStatus: "pending",
                reviewedBy: { disconnect: true },
                reviewedAt: null,
              },
            }),
          ]
        : []),
    ]);

    if (sendBackToReview) {
      invalidatePublic(PUBLIC_TAG.projects);
      void logAudit({
        action: "project.resubmit",
        actorId: session.user.id,
        actorName: session.user.name,
        summary: `Added a member to project "${project?.title}" — back in review`,
      });
    }

    return NextResponse.json(member, { status: 201 });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError) {
      if (error.code === "P2002") {
        return NextResponse.json(
          { error: "User is already a member" },
          { status: 409 },
        );
      }
      // Foreign key miss: the user (or project) id doesn't exist.
      if (error.code === "P2003") {
        return NextResponse.json(
          { error: "No such user or project" },
          { status: 400 },
        );
      }
    }
    console.error("Add Member Error:", error);
    return NextResponse.json(
      { error: "Internal Server Error" },
      { status: 500 },
    );
  }
}

export async function DELETE(req: NextRequest, { params }: Params) {
  try {
    const session = await auth();
    if (!session)
      return NextResponse.json({ error: "Unauthenticated" }, { status: 401 });

    const { id: projectId } = await params;

    if (!(await isAuthorized(projectId, session.user.id, session.user.role))) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }

    const { searchParams } = new URL(req.url);
    const userId = searchParams.get("userId");

    if (!userId)
      return NextResponse.json(
        { error: "userId query param is required" },
        { status: 400 },
      );

    // Prevent removing the lead from the project
    const project = await db.project.findUnique({ where: { id: projectId } });
    if (project?.leadId === userId) {
      return NextResponse.json(
        { error: "Cannot remove the project lead" },
        { status: 400 },
      );
    }

    await db.projectMember.delete({
      where: {
        projectId_userId: {
          projectId,
          userId,
        },
      },
    });

    return NextResponse.json({ success: true });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError) {
      if (error.code === "P2025") {
        return NextResponse.json(
          { error: "Record not found" },
          { status: 404 },
        );
      }
    }
    console.error("Remove Member Error:", error);
    return NextResponse.json(
      { error: "Internal Server Error" },
      { status: 500 },
    );
  }
}
