import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Button } from "@/components/ui/8bit-button";
import { Card } from "@/components/ui/8bit-card";
import { db } from "@/lib/db";
import { confirmRegistration } from "./actions";

export const metadata: Metadata = {
  title: "Confirm registration",
  robots: { index: false },
};

// Landing page of the confirmation email. It only shows a button: the
// registering happens in the form's POST (see actions.ts for why).
export default async function ConfirmRegistrationPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ token?: string }>;
}) {
  const { id } = await params;
  const { token } = await searchParams;
  const event = await db.event.findUnique({
    where: { id },
    select: { title: true, reviewStatus: true, isPublished: true },
  });
  if (event?.reviewStatus !== "approved" || !event.isPublished) notFound();

  return (
    <div className="mx-auto flex min-h-screen w-full max-w-2xl flex-col justify-center px-5 py-24 sm:px-6">
      <Card className="w-full items-start gap-4 border-brand/30 p-8">
        <span className="retro text-[9px] tracking-widest text-brand-light">
          CONFIRM REGISTRATION
        </span>
        <h1 className="retro text-lg leading-relaxed text-white">
          {event.title}
        </h1>
        {token ? (
          <form action={confirmRegistration} className="flex flex-col gap-4">
            <input type="hidden" name="eventId" value={id} />
            <input type="hidden" name="token" value={token} />
            <p className="text-xs leading-relaxed text-muted-foreground">
              Confirm to save your spot. You&apos;ll finish signing up on this
              device.
            </p>
            <Button
              type="submit"
              className="self-start !bg-brand hover:!bg-brand-light !text-black"
            >
              CONFIRM
            </Button>
          </form>
        ) : (
          <p className="text-xs leading-relaxed text-muted-foreground">
            This link is incomplete. Open it from your email again.
          </p>
        )}
      </Card>
    </div>
  );
}
