"use client";

import { useCallback, useRef, useState } from "react";
import { Button } from "@/components/ui/8bit-button";
import { PixelModal } from "@/components/ui/PixelModal";

// A themed, promise-based replacement for the browser's native confirm(). The
// unstyled OS dialog breaks the 8-bit panel, so destructive admin actions use
// this instead.
//
// Built on PixelModal like every other dialog on the site. It used to hand-roll
// its own overlay, its own Escape handler and its own scroll lock (a duplicate
// of useModalBehavior), and its two actions were raw <button>s with border-2 —
// an approximation of the pixel button that had neither the corner chrome nor
// the active:translate-y-1 press.

export interface ConfirmOptions {
  title?: string;
  message: string;
  confirmLabel?: string;
  cancelLabel?: string;
  /** Style the confirm action as destructive (red). Defaults to true. */
  danger?: boolean;
  /** A word the user must type before confirming, for sends that can't be
   *  undone. */
  typeToConfirm?: string;
}

function PixelConfirmDialog({
  title = "ARE YOU SURE?",
  message,
  confirmLabel = "CONFIRM",
  cancelLabel = "CANCEL",
  danger = true,
  typeToConfirm,
  onConfirm,
  onCancel,
}: ConfirmOptions & { onConfirm: () => void; onCancel: () => void }) {
  const [typed, setTyped] = useState("");
  const blocked =
    !!typeToConfirm && typed.trim().toUpperCase() !== typeToConfirm;
  return (
    <PixelModal
      open
      onOpenChange={(next) => {
        if (!next) onCancel();
      }}
      title={title}
      layer="confirm"
      size="sm"
      tone={danger ? "danger" : "accent"}
      hideClose
      footer={
        <>
          {/* Cancel first in DOM order so the focus trap lands on it — a stray
              Enter must never be the destructive action. */}
          <Button
            variant="outline"
            className="flex-1 text-[10px]"
            onClick={onCancel}
          >
            {cancelLabel}
          </Button>
          <Button
            className={
              danger
                ? "flex-1 text-[10px] !bg-red-600 !text-white hover:!bg-red-500"
                : "flex-1 text-[10px]"
            }
            onClick={onConfirm}
            disabled={blocked}
          >
            {confirmLabel}
          </Button>
        </>
      }
    >
      <p className="wrap-anywhere font-mono text-sm leading-relaxed text-zinc-300">
        {message}
      </p>
      {typeToConfirm && (
        <label className="mt-4 flex flex-col gap-2 font-mono text-xs text-zinc-400">
          Type {typeToConfirm} to confirm
          <input
            value={typed}
            onChange={(e) => setTyped(e.target.value)}
            autoComplete="off"
            spellCheck={false}
            className="border-2 border-white/20 bg-black px-3 py-2 text-base uppercase text-white outline-none focus:border-brand sm:text-sm"
          />
        </label>
      )}
    </PixelModal>
  );
}

/**
 * Imperative confirm for client components. Returns a `confirm(opts)` that
 * resolves to a boolean, plus the `dialog` node to render in the component tree:
 *
 *   const { confirm, dialog } = useConfirm();
 *   const ok = await confirm({ message: "Delete this?" });
 *   return <>{table}{dialog}</>;
 */
export function useConfirm() {
  const [options, setOptions] = useState<ConfirmOptions | null>(null);
  const resolver = useRef<((value: boolean) => void) | null>(null);

  const confirm = useCallback((opts: ConfirmOptions) => {
    setOptions(opts);
    return new Promise<boolean>((resolve) => {
      resolver.current = resolve;
    });
  }, []);

  const settle = useCallback((result: boolean) => {
    resolver.current?.(result);
    resolver.current = null;
    setOptions(null);
  }, []);

  const dialog = options ? (
    <PixelConfirmDialog
      {...options}
      onConfirm={() => settle(true)}
      onCancel={() => settle(false)}
    />
  ) : null;

  return { confirm, dialog };
}
