import Link from "next/link";
import { connection } from "next/server";
import { Button } from "@/components/ui/8bit-button";
import { PixelStarfield } from "@/components/ui/PixelStarfield";

// styled 404, rendered per request so its scripts get the CSP nonce (proxy.ts)
export default async function NotFound() {
  await connection();
  return (
    <main className="retro dark relative isolate flex min-h-svh flex-col items-center justify-center gap-7 bg-black px-6 text-center">
      <PixelStarfield className="-z-10" />
      <div className="flex flex-col items-center gap-3">
        <p className="retro text-4xl text-brand-light sm:text-6xl">404</p>
        <h1 className="retro text-base text-white sm:text-xl">LOST IN ORBIT</h1>
        <p className="max-w-md text-[11px] leading-relaxed text-muted-foreground sm:text-sm">
          That page isn&apos;t here. It may have been moved, or the link may be
          out of date.
        </p>
      </div>

      <Button asChild className="text-[10px]">
        <Link href="/">BACK TO ORBIT</Link>
      </Button>
    </main>
  );
}
