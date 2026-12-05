import type { Metadata } from "next";
import { Button } from "@/components/ui/8bit-button";
import { Card } from "@/components/ui/8bit-card";
import { openPlayLink } from "./actions";

export const metadata: Metadata = {
  title: "Play link · CTF qualifier",
  robots: { index: false },
};

// Landing page of the emailed play link. It only shows a button: the link is
// used in the form's POST (see actions.ts for why).
export default async function PlayLinkPage({
  searchParams,
}: {
  searchParams: Promise<{ token?: string }>;
}) {
  const { token } = await searchParams;
  return (
    <div className="mx-auto flex min-h-screen w-full max-w-2xl flex-col justify-center px-5 py-24 sm:px-6">
      <Card className="w-full items-start gap-4 border-brand/30 p-8">
        <span className="retro text-[9px] tracking-widest text-brand-light">
          PRE-FLIGHT CLEARANCE
        </span>
        <h1 className="retro text-lg leading-relaxed text-white">
          PLAY ON THIS DEVICE
        </h1>
        {token ? (
          <form action={openPlayLink} className="flex flex-col gap-4">
            <input type="hidden" name="token" value={token} />
            <p className="text-xs leading-relaxed text-muted-foreground">
              Continue to play the qualifier on this device as your team.
            </p>
            <Button
              type="submit"
              className="self-start !bg-brand hover:!bg-brand-light !text-black"
            >
              CONTINUE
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
