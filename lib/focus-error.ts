/** Frames to wait for the errors to render; a save that failed on the server
 *  can commit a frame or two after the handler returns. */
const MAX_FRAMES = 10;

/**
 * Brings the first invalid field into view and focuses its control, so "fix
 * the highlighted fields" never points at something off screen. Fields opt in
 * with `data-invalid` on the wrapper that holds the label, control and error;
 * choice groups have no single control to mark, so aria-invalid isn't enough.
 */
export function focusFirstError(frames = MAX_FRAMES): void {
  requestAnimationFrame(() => {
    const field = document.querySelector<HTMLElement>('[data-invalid="true"]');
    if (!field) {
      if (frames > 0) focusFirstError(frames - 1);
      return;
    }
    // Honours the wrapper's scroll-margin, which clears the sticky header.
    field.scrollIntoView({ block: "start" });
    const control =
      field.querySelector<HTMLElement>('[aria-invalid="true"]') ??
      field.querySelector<HTMLElement>(
        "input:not(:disabled), textarea:not(:disabled), button:not(:disabled)",
      );
    control?.focus({ preventScroll: true });
  });
}
