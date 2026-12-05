"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/8bit-button";
import { toast } from "@/components/ui/8bit-toast";
import {
  DOCK_TOLERANCE_DEG,
  DOCKS_TO_WIN,
  type DockingPlan,
  type DockingState,
  dockingPlan,
  MAX_PRESSES,
  MAX_RUN_MS,
  MIN_GAP_MS,
  portAngle,
  press,
  START_STATE,
} from "@/lib/qualifier-docking";
import { submitAnswer } from "../FlagForm";

type Run = {
  token: string;
  plan: DockingPlan;
  t0: number;
  presses: number[];
  state: DockingState;
};

const SIZE = 320;

function draw(
  ctx: CanvasRenderingContext2D,
  angle: number | null,
  flash: "hit" | "miss" | null,
) {
  const c = SIZE / 2;
  const r = SIZE * 0.36;
  ctx.clearRect(0, 0, SIZE, SIZE);
  // The station ring.
  ctx.lineWidth = 10;
  ctx.strokeStyle = "#27272a";
  ctx.beginPath();
  ctx.arc(c, c, r, 0, Math.PI * 2);
  ctx.stroke();
  if (angle != null) {
    // The port: a lit gap as wide as the docking tolerance.
    const a = ((angle - 90) * Math.PI) / 180;
    const w = (DOCK_TOLERANCE_DEG * Math.PI) / 180;
    ctx.strokeStyle = "#4ade80";
    ctx.beginPath();
    ctx.arc(c, c, r, a - w, a + w);
    ctx.stroke();
  }
  // The shuttle, fixed at the top, pointing at the ring.
  ctx.fillStyle =
    flash === "hit" ? "#4ade80" : flash === "miss" ? "#f87171" : "#a78bfa";
  ctx.beginPath();
  ctx.moveTo(c, c - r - 8);
  ctx.lineTo(c - 12, c - r - 34);
  ctx.lineTo(c + 12, c - r - 34);
  ctx.closePath();
  ctx.fill();
}

/** Lock 2: dock 5 times in a row. The server replays the presses and only
 *  then gives the flag, which is submitted straight away. */
export function DockingGame() {
  const router = useRouter();
  const canvas = useRef<HTMLCanvasElement>(null);
  const run = useRef<Run | null>(null);
  const flash = useRef<{ kind: "hit" | "miss"; until: number } | null>(null);
  const [status, setStatus] = useState<
    "idle" | "starting" | "running" | "checking" | "won"
  >("idle");
  const [streak, setStreak] = useState(0);
  const [message, setMessage] = useState<string | null>(null);

  // Idle: draw the ring once.
  useEffect(() => {
    const ctx = canvas.current?.getContext("2d");
    if (ctx && status === "idle") draw(ctx, null, null);
  }, [status]);

  useEffect(() => {
    if (status !== "running") return;
    let raf = 0;
    const frame = () => {
      const r = run.current;
      const ctx = canvas.current?.getContext("2d");
      if (r && ctx) {
        const t = performance.now() - r.t0;
        const f =
          flash.current && flash.current.until > performance.now()
            ? flash.current.kind
            : null;
        draw(ctx, portAngle(r.plan, r.state, t), f);
        if (t > MAX_RUN_MS) {
          setStatus("idle");
          setMessage("VAULT: OUT OF FUEL. START A NEW RUN.");
          return;
        }
      }
      raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(raf);
  }, [status]);

  const finish = useCallback(
    async (r: Run) => {
      setStatus("checking");
      try {
        const res = await fetch("/api/ctf/qualifier/docking", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            action: "finish",
            token: r.token,
            presses: r.presses,
          }),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok || !data.flag) {
          setStatus("idle");
          setMessage(data.error ?? "VAULT: DOCKING FAILED. TRY AGAIN.");
          return;
        }
        setStatus("won");
        setMessage(`DOCKED! FLAG: ${data.flag}`);
        const err = await submitAnswer(2, data.flag);
        if (err) toast.error(err);
        else {
          toast.success("Lock disengaged!");
          router.refresh();
        }
      } catch {
        setStatus("idle");
        setMessage("Network error · try again");
      }
    },
    [router],
  );

  const fire = useCallback(() => {
    const r = run.current;
    if (!r || status !== "running") return;
    const t = Math.round(performance.now() - r.t0);
    const last = r.presses[r.presses.length - 1];
    if (last != null && t - last < MIN_GAP_MS) return;
    r.presses.push(t);
    const out = press(r.plan, r.state, t);
    r.state = out.state;
    flash.current = {
      kind: out.hit ? "hit" : "miss",
      until: performance.now() + 250,
    };
    setStreak(out.state.streak);
    setMessage(
      out.hit
        ? `CLAMPS LOCKED · ${out.state.streak} / ${DOCKS_TO_WIN}`
        : "MISSED · STREAK RESET",
    );
    if (out.state.streak >= DOCKS_TO_WIN) void finish(r);
    else if (r.presses.length >= MAX_PRESSES) {
      setStatus("idle");
      setMessage("VAULT: TOO MANY TRIES. START A NEW RUN.");
    }
  }, [status, finish]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.code !== "Space" || status !== "running") return;
      e.preventDefault();
      if (!e.repeat) fire();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [fire, status]);

  const start = async () => {
    setStatus("starting");
    setMessage(null);
    setStreak(0);
    try {
      const res = await fetch("/api/ctf/qualifier/docking", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "start" }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setStatus("idle");
        setMessage(data.error ?? "Couldn't start. Try again.");
        return;
      }
      run.current = {
        token: data.token,
        plan: dockingPlan(data.seed),
        t0: performance.now(),
        presses: [],
        state: START_STATE,
      };
      setStatus("running");
    } catch {
      setStatus("idle");
      setMessage("Network error · try again");
    }
  };

  return (
    <div className="flex flex-col items-center gap-4">
      <canvas
        ref={canvas}
        width={SIZE}
        height={SIZE}
        onPointerDown={(e) => {
          e.preventDefault();
          fire();
        }}
        aria-label="Docking ring. Press space, click or tap to fire the clamps."
        className="max-w-full touch-none select-none border-2 border-white/10 bg-black"
      />
      <div className="flex gap-2" aria-hidden>
        {Array.from({ length: DOCKS_TO_WIN }, (_, i) => (
          <span
            // biome-ignore lint/suspicious/noArrayIndexKey: fixed five slots
            key={i}
            className={`size-3 border-2 ${i < streak ? "border-[#4ade80] bg-[#4ade80]" : "border-white/20"}`}
          />
        ))}
      </div>
      <p
        role="status"
        className="retro min-h-4 text-center text-[10px] text-white"
      >
        {message ??
          (status === "running"
            ? "SPACE, CLICK OR TAP WHEN THE GREEN PORT IS UNDER THE SHUTTLE"
            : "")}
      </p>
      {(status === "idle" || status === "starting") && (
        <Button
          type="button"
          onClick={start}
          disabled={status === "starting"}
          className="text-[10px] !bg-brand hover:!bg-brand-light !text-black"
        >
          {status === "starting" ? "SPINNING UP…" : "START A RUN"}
        </Button>
      )}
    </div>
  );
}
