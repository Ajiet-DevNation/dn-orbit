"use client";

import Image from "next/image";
import Link from "next/link";
import { useCallback, useEffect, useId, useRef, useState } from "react";
import { PlutonStage } from "@/components/home/PlutonStage";
import { PixelArrow } from "@/components/ui/PixelIcons";
import { Z_MODAL } from "@/components/ui/PixelModal";
import { useModalBehavior } from "@/hooks/useModalBehavior";
import { onBootSplashDone } from "@/lib/boot-splash";
import { cn } from "@/lib/utils";

// "We're hiring" popup with Pluton. The landing page renders this only while
// an admin has recruitment switched on (same flag as RecruitmentBanner).
// Shown once per browser session, after the boot splash has lifted.
//
// It has its own frame (double violet border, pixel corner brackets) rather
// than PixelModal's chrome, but the same dialog behaviour via useModalBehavior.

const SEEN_KEY = "dn-recruit-popup-seen";
const OPEN_DELAY_MS = 700; // a beat after the splash, so it doesn't feel ambushy

const FEATURES = [
  { icon: "/assets/pluton/icon-code.png", label: "REAL-WORLD PROJECTS" },
  { icon: "/assets/pluton/icon-learn.png", label: "LEARN & EXPERIMENT" },
  { icon: "/assets/pluton/icon-team.png", label: "GROW TOGETHER" },
];

// ─── Entrance timeline (ms) ──────────────────────────────────────────────────
// Backdrop dims → the frame snaps open from a glowing line (width, then
// height, in hard steps) with a glow flash → content cascades in → Pluton pops.
// Exit replays it backwards, faster. rAF-driven: globals.css flattens CSS
// motion under prefers-reduced-motion, so that path is handled explicitly.
const ENTER_MS = 1150;
const EXIT_MS = 320;
const LINE_SCALE = 0.012;

// Shared shape for the two CTAs: same size, same press, and the site's notched
// pixel frame — four 3px bars pushed out from each edge (box-shadows, so they
// sit outside the box) leave the corners open, like the nav tabs and buttons.
const CTA =
  "retro m-[3px] inline-flex items-center justify-center px-5 py-3.5 text-[10px] transition-[background-color,color,box-shadow,transform] duration-150 ease-out focus-visible:outline-2 focus-visible:outline-offset-[7px] focus-visible:outline-brand-light active:scale-[0.97]";
// Written out in full: Tailwind only generates classes it can read verbatim.
const CTA_PRIMARY =
  "bg-brand text-[#0a0a0a] shadow-[0_-3px_0_0_#8b5cf6,0_3px_0_0_#8b5cf6,-3px_0_0_0_#8b5cf6,3px_0_0_0_#8b5cf6] hover:bg-brand-light hover:shadow-[0_-3px_0_0_#a78bfa,0_3px_0_0_#a78bfa,-3px_0_0_0_#a78bfa,3px_0_0_0_#a78bfa]";
const CTA_SECONDARY =
  "text-brand-soft shadow-[0_-3px_0_0_rgba(139,92,246,0.55),0_3px_0_0_rgba(139,92,246,0.55),-3px_0_0_0_rgba(139,92,246,0.55),3px_0_0_0_rgba(139,92,246,0.55)] hover:bg-brand/10 hover:text-white hover:shadow-[0_-3px_0_0_#8b5cf6,0_3px_0_0_#8b5cf6,-3px_0_0_0_#8b5cf6,3px_0_0_0_#8b5cf6]";

const clamp01 = (v: number) => Math.min(1, Math.max(0, v));
const steps = (p: number, n: number) => Math.ceil(clamp01(p) * n) / n;
const easeOut = (p: number) => 1 - (1 - clamp01(p)) ** 3;

function prefersReducedMotion(): boolean {
  return (
    typeof window !== "undefined" &&
    !!window.matchMedia?.("(prefers-reduced-motion: reduce)").matches
  );
}

// Storage can throw (private mode, blocked site data). Failing open only means
// the popup may show again — never that the page breaks.
function wasSeen(): boolean {
  try {
    return sessionStorage.getItem(SEEN_KEY) === "1";
  } catch {
    return false;
  }
}

function markSeen(): void {
  try {
    sessionStorage.setItem(SEEN_KEY, "1");
  } catch {}
}

export function RecruitmentPopup() {
  const [open, setOpen] = useState(false);
  // `mounted` outlives `open` long enough to play the exit.
  const [mounted, setMounted] = useState(false);
  const backdropRef = useRef<HTMLDivElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const glowRef = useRef<HTMLDivElement>(null);
  const titleId = useId();

  useEffect(() => {
    if (wasSeen()) return;
    // A shared event link (/?event=<id>, /ctf) opens that event's detail; the
    // popup would land on top of what the visitor came for. Not marked seen, so
    // it still shows on their next visit to the page.
    if (new URLSearchParams(window.location.search).has("event")) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const stop = onBootSplashDone(() => {
      timer = setTimeout(() => {
        setMounted(true);
        setOpen(true);
      }, OPEN_DELAY_MS);
    });
    return () => {
      stop();
      if (timer) clearTimeout(timer);
    };
  }, []);

  const onOpenChange = useCallback((next: boolean) => {
    if (next) return;
    markSeen();
    setOpen(false);
  }, []);

  useModalBehavior(open, onOpenChange, { containerRef: panelRef });

  // Paint the scene at time `t` of the entrance timeline.
  const paint = useCallback((t: number) => {
    const backdrop = backdropRef.current;
    const panel = panelRef.current;
    const glow = glowRef.current;
    if (!backdrop || !panel) return;

    backdrop.style.opacity = String(clamp01(t / 220));

    const sx =
      LINE_SCALE + (1 - LINE_SCALE) * steps(easeOut((t - 60) / 240), 8);
    const sy =
      LINE_SCALE + (1 - LINE_SCALE) * steps(easeOut((t - 320) / 220), 6);
    panel.style.transform = `scale(${sx}, ${sy})`;
    panel.style.opacity = t > 40 ? "1" : "0";

    // Glow: flares while the frame opens, then settles.
    if (glow) {
      const flare = clamp01((t - 60) / 300);
      const settle = clamp01((t - 560) / 400);
      glow.style.opacity = String(flare * (1 - 0.55 * settle));
    }

    panel.querySelectorAll<HTMLElement>("[data-reveal]").forEach((el, i) => {
      const p = steps((t - 560 - i * 80) / 220, 4);
      el.style.opacity = String(p);
      el.style.transform = `translateY(${(1 - p) * 14}px)`;
    });

    const pop = panel.querySelector<HTMLElement>("[data-pop]");
    if (pop) {
      const p = clamp01((t - 700) / 420);
      // Overshoot to 1.06 at 70%, then settle at 1.
      const s =
        p < 0.7
          ? 0.5 + (1.06 - 0.5) * easeOut(p / 0.7)
          : 1.06 - 0.06 * ((p - 0.7) / 0.3);
      pop.style.opacity = String(steps(p * 2, 4));
      pop.style.transform = `scale(${s})`;
    }
  }, []);

  useEffect(() => {
    if (!mounted) return;

    if (prefersReducedMotion()) {
      paint(open ? ENTER_MS : 0);
      if (!open) setMounted(false);
      return;
    }

    const start = performance.now();
    let raf = 0;
    const tick = (now: number) => {
      const u = clamp01((now - start) / (open ? ENTER_MS : EXIT_MS));
      paint(open ? u * ENTER_MS : (1 - u) * ENTER_MS);
      if (u < 1) {
        raf = requestAnimationFrame(tick);
      } else if (!open) {
        setMounted(false);
      }
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [open, mounted, paint]);

  if (!mounted) return null;

  return (
    // Escape (useModalBehavior) and the close button are the keyboard paths out;
    // clicking the backdrop is an extra affordance.
    // biome-ignore lint/a11y/noStaticElementInteractions: backdrop dismissal with a keyboard path
    <div
      ref={backdropRef}
      className="fixed inset-0 flex items-center justify-center bg-[#06020f]/55 p-4 backdrop-blur-[2px]"
      style={{ zIndex: Z_MODAL.base, opacity: 0 }}
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onOpenChange(false);
      }}
    >
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        className="dark relative w-full max-w-5xl outline-none"
        style={{ opacity: 0, transform: `scale(${LINE_SCALE})` }}
      >
        {/* Violet aura behind the frame. */}
        <div
          ref={glowRef}
          aria-hidden
          className="pointer-events-none absolute -inset-4 bg-[#8b5cf6]/30 blur-2xl"
          style={{ opacity: 0 }}
        />

        <div className="relative border-[3px] border-[#8b5cf6] bg-[#0b0714] shadow-[0_0_22px_rgba(139,92,246,0.6),inset_0_0_26px_rgba(139,92,246,0.16)]">
          <FrameBrackets />

          <div className="flex items-center justify-between gap-4 border-b-[3px] border-[#8b5cf6] bg-[linear-gradient(90deg,rgba(139,92,246,0.14),rgba(139,92,246,0.04))] py-3 short:py-1.5 pr-4 pl-5 md:pl-6">
            <h2
              id={titleId}
              className="retro flex min-w-0 items-center gap-4 text-[10px] md:text-sm"
            >
              <span aria-hidden className="flex shrink-0 gap-1.5">
                <span className="size-2.5 bg-[#ef4444]" />
                <span className="size-2.5 bg-[#eab308]" />
                <span className="size-2.5 bg-brand" />
              </span>
              <span className="truncate">
                <span className="hidden text-white sm:inline">
                  DEVNATION{" // "}
                </span>
                <span className="text-brand-light">RECRUITMENT</span>
              </span>
            </h2>
            <button
              type="button"
              aria-label="Close"
              onClick={() => onOpenChange(false)}
              className="retro grid size-11 shrink-0 place-items-center border-2 border-brand/50 text-[11px] text-brand-soft transition-[border-color,color,transform] duration-150 ease-out hover:border-brand hover:text-white focus-visible:border-brand-light focus-visible:text-white focus-visible:outline-none active:scale-95"
            >
              <span aria-hidden>×</span>
            </button>
          </div>

          <div className="p-2 md:p-2.5">
            {/* Scroll area = the visible viewport minus the frame chrome (title
                bar, paddings ≈ 9rem), so the close button stays on screen even
                on a landscape phone; dvh tracks the iOS toolbar. */}
            <div className="relative max-h-[calc(100dvh_-_9rem)] overflow-y-auto border-2 border-[#8b5cf6]/30 bg-[radial-gradient(ellipse_at_78%_50%,rgba(139,92,246,0.2),transparent_60%)] px-5 py-6 md:px-9 md:py-8 short:py-3">
              {/* Sideways phones: text and buttons on the left, Pluton small on
                  the right, and no feature tiles, so it all fits unscrolled. */}
              <div className="grid grid-cols-1 items-center gap-6 md:grid-cols-[1.15fr_1fr] md:gap-8 short:grid-cols-[1fr_auto]">
                <div className="order-2 flex flex-col gap-6 md:order-1 short:order-1 short:gap-3">
                  <h3
                    data-reveal
                    className="retro leading-tight short:flex short:gap-3"
                  >
                    <span className="block text-2xl text-white sm:text-3xl md:text-4xl short:text-xl">
                      WE ARE
                    </span>
                    <span className="mt-2 block text-3xl text-brand-light [text-shadow:0_0_18px_rgba(139,92,246,0.5)] sm:text-4xl md:text-5xl short:mt-0 short:text-xl">
                      HIRING!
                    </span>
                  </h3>
                  <p
                    data-reveal
                    className="max-w-[46ch] font-mono text-sm leading-[1.75] text-white/80"
                  >
                    Curious minds wanted. Join us to build, learn, experiment,
                    and create things that matter.
                  </p>

                  <ul
                    data-reveal
                    className="grid grid-cols-3 gap-2.5 short:hidden"
                  >
                    {FEATURES.map((f) => (
                      <li
                        key={f.label}
                        className="flex flex-col items-center gap-2.5 border-2 border-white/[0.06] bg-white/[0.02] px-2 py-3.5 text-center"
                      >
                        <Image
                          src={f.icon}
                          alt=""
                          width={32}
                          height={32}
                          // Tiny sprite, served as-is (see PixelBubble).
                          unoptimized
                          className="pixelated size-8"
                        />
                        <span className="retro text-[8px] leading-relaxed text-white/85 sm:text-[9px]">
                          {f.label}
                        </span>
                      </li>
                    ))}
                  </ul>

                  {/* Pinned to the scroll area's bottom edge on phones, where the
                      buttons used to start below the fold. */}
                  <div
                    data-reveal
                    className="flex flex-col gap-3 max-md:not-short:sticky max-md:not-short:-bottom-6 max-md:not-short:-mx-5 max-md:not-short:-mb-6 max-md:not-short:border-t-2 max-md:not-short:border-[#8b5cf6]/30 max-md:not-short:bg-[#0b0714] max-md:not-short:px-5 max-md:not-short:py-4 sm:flex-row short:flex-row"
                  >
                    <Link
                      href="/recruitments"
                      transitionTypes={["recruit-in"]}
                      onClick={markSeen}
                      className={cn(CTA, CTA_PRIMARY)}
                    >
                      JOIN THE CREW <PixelArrow className="ml-2.5" />
                    </Link>
                    <button
                      type="button"
                      onClick={() => onOpenChange(false)}
                      className={cn(CTA, CTA_SECONDARY)}
                    >
                      EXPLORE DEVNATION
                    </button>
                  </div>
                </div>

                <div
                  data-pop
                  className="order-1 mx-auto w-full max-w-[220px] md:order-2 md:max-w-[380px] max-md:mt-4 max-md:[@media(max-height:740px)]:max-w-[130px] short:order-2 short:mt-0 short:w-[130px] short:max-sm:hidden"
                >
                  {/* Clip the rotated orbit layers' empty corners, which otherwise
                      poke out and give the panel a phantom scrollbar. */}
                  <PlutonStage className="overflow-clip [overflow-clip-margin:40px]" />
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

/**
 * Chunky stepped L-brackets on the outer frame's corners, plus a short tick
 * beside each — the targeting-HUD motif, in Pluton's violet. One shape,
 * mirrored per corner.
 */
function FrameBrackets() {
  const corners = [
    "-left-[9px] -top-[9px]",
    "-right-[9px] -top-[9px] -scale-x-100",
    "-bottom-[9px] -left-[9px] -scale-y-100",
    "-bottom-[9px] -right-[9px] -scale-100",
  ];
  return (
    <div aria-hidden>
      {corners.map((pos) => (
        <span
          key={pos}
          className={cn("pointer-events-none absolute z-10 size-10", pos)}
        >
          <span className="absolute left-0 top-0 h-[6px] w-full bg-[#a78bfa]" />
          <span className="absolute left-0 top-0 h-full w-[6px] bg-[#a78bfa]" />
          <span className="absolute left-[6px] top-[6px] size-[5px] bg-[#a78bfa]" />
          {/* Tick along the horizontal edge, just past the bracket. */}
          <span className="absolute left-12 top-0 h-[6px] w-3 bg-[#a78bfa]" />
        </span>
      ))}
    </div>
  );
}
