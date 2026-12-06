"use client";

import { useEffect, useRef, type ReactNode } from "react";

import { cn } from "@/lib/cn";

type SheetProps = {
  open: boolean;
  /** Called when the sheet closes, whichever way: the button, Escape or a click outside. */
  onClose: () => void;
  /** Id of the heading inside the sheet that names it. */
  labelledBy: string;
  closeLabel: string;
  className?: string;
  children: ReactNode;
};

/**
 * A panel that slides in from the right on a wide screen and fills a narrow
 * one. It is a native modal `<dialog>`: the browser moves focus in, keeps it
 * there, closes on Escape and hands focus back to where it was. The content
 * stays mounted while the sheet is closed, so its state survives.
 */
export function Sheet({ open, onClose, labelledBy, closeLabel, className, children }: SheetProps) {
  const node = useRef<HTMLDialogElement>(null);
  const pressedOutside = useRef(false);

  useEffect(() => {
    const dialog = node.current;
    if (!dialog || !open) {
      return;
    }
    const trigger = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    if (!dialog.open) {
      dialog.showModal();
    }
    // The page behind must not scroll under the sheet. Put back on close and on unmount.
    const root = document.documentElement;
    const previousOverflow = root.style.overflow;
    root.style.overflow = "hidden";
    return () => {
      root.style.overflow = previousOverflow;
      if (dialog.open) {
        dialog.close();
      }
      // Browsers return focus by themselves; this covers one that drops it.
      if (trigger?.isConnected && (document.activeElement === null || document.activeElement === document.body)) {
        trigger.focus();
      }
    };
  }, [open]);

  return (
    <dialog
      ref={node}
      aria-labelledby={labelledBy}
      onClose={onClose}
      // A click counts as outside only when it also began there, so a slider dragged past the edge does not close the sheet.
      onPointerDown={(event) => {
        pressedOutside.current = event.target === event.currentTarget;
      }}
      onClick={(event) => {
        if (pressedOutside.current && event.target === event.currentTarget) {
          event.currentTarget.close();
        }
      }}
      className={cn(
        "text-text backdrop:bg-ink-deep/35 m-0 ml-auto h-dvh max-h-none w-full max-w-none overflow-y-auto overscroll-contain border-0 p-0 md:w-[28rem]",
        "open:animate-[sheet-in_260ms_var(--ease-out-soft)] open:backdrop:animate-[fade-in_200ms_ease-out]",
        className,
      )}
    >
      <div className="min-h-full">
        <div className="flex justify-end px-3 pt-3">
          <button
            type="button"
            aria-label={closeLabel}
            onClick={() => node.current?.close()}
            className="text-ink hover:bg-paper/70 grid size-10 place-items-center rounded-full transition-colors duration-200"
          >
            <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true">
              <path d="M3 3l10 10M13 3 3 13" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
            </svg>
          </button>
        </div>
        {children}
      </div>
    </dialog>
  );
}
