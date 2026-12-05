import Link from "next/link";
import { PixelArrow } from "@/components/ui/PixelIcons";

/** Frame of every qualifier page: VAULT's header card, then the content. */
export function QualifierShell({
  title,
  subtitle,
  back,
  wide = false,
  children,
}: {
  title: string;
  subtitle?: React.ReactNode;
  /** Where the back link goes, with its label; none on the hub. */
  back?: { href: string; label: string };
  /** Room for two columns on a laptop: the hub and the lock pages. */
  wide?: boolean;
  children: React.ReactNode;
}) {
  return (
    <div
      className={`mx-auto flex min-h-screen w-full ${wide ? "max-w-6xl" : "max-w-3xl"} flex-col gap-6 px-5 py-24 sm:gap-8 sm:px-6 sm:py-28`}
    >
      {back && (
        <Link
          href={back.href}
          className="retro relative flex w-fit items-center gap-2 text-[9px] text-brand-light transition-colors duration-200 before:absolute before:-inset-x-2 before:-inset-y-[15px] before:content-[''] hover:text-white"
        >
          <PixelArrow dir="left" /> {back.label}
        </Link>
      )}
      <div className="flex flex-col gap-3 border-2 border-white/10 border-t-[6px] border-t-brand bg-[#0a0a0a] p-6 sm:p-8">
        <span className="retro text-[9px] tracking-widest text-brand-light">
          PRE-FLIGHT CLEARANCE · CTF 2.0 QUALIFIER
        </span>
        <h1 className="retro text-lg leading-relaxed text-white sm:text-xl">
          {title}
        </h1>
        {subtitle && (
          <div className="text-sm leading-relaxed text-muted-foreground">
            {subtitle}
          </div>
        )}
      </div>
      {children}
    </div>
  );
}

/** A bordered panel inside the shell. */
export function Panel({
  label,
  children,
  className = "",
}: {
  label?: string;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <section
      className={`flex flex-col gap-4 border-2 border-white/10 bg-[#0a0a0a] p-5 sm:p-6 ${className}`}
    >
      {label && (
        <span className="retro text-[9px] tracking-widest text-muted-foreground">
          {label}
        </span>
      )}
      {children}
    </section>
  );
}

/** VAULT's voice: all caps, terminal green-ish. */
export function VaultLine({ children }: { children: React.ReactNode }) {
  return (
    <p className="font-mono text-xs uppercase leading-relaxed tracking-wider text-[#4ade80]">
      {children}
    </p>
  );
}
