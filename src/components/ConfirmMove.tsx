import { useEffect, useRef } from "react";
import type { PreviewItem } from "../bindings/PreviewItem";
import { formatBytes } from "../lib/format";
import { Button, Callout, Dialog, PathText, Rows } from "./ui";

interface Props {
  providerName: string;
  items: Pick<PreviewItem, "path" | "bytes" | "kind">[];
  busy: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}

/** Explicit confirmation listing exactly what will move. Nothing moves without it. */
export function ConfirmMove({ providerName, items, busy, onConfirm, onCancel }: Props) {
  const cancelRef = useRef<HTMLButtonElement>(null);
  const bytes = items.reduce((s, i) => s + i.bytes, 0);

  useEffect(() => {
    // Default focus on Cancel, so Enter does not confirm by accident.
    cancelRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !busy) onCancel();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [busy, onCancel]);

  return (
    <Dialog
      title={
        <>
          Move {items.length} {items.length === 1 ? "item" : "items"} ({formatBytes(bytes)}) to quarantine?
        </>
      }
    >
      <p className="mt-2 text-sm text-ink-2 wrap-anywhere">
        From <span className="font-semibold text-ink">{providerName}</span>. They will be moved to Sentinel's quarantine
        folder on the same drive. You can restore any of them for 14 days; after that they are deleted permanently.
      </p>
      <Callout tone="warn" className="mt-3">
        Each item is checked again just before it moves. Anything that changed since this preview, gained a protected
        file, or is in use by a program is left where it is.
      </Callout>
      <Rows
        focusable
        className="mt-3 min-h-0 flex-1 overflow-y-auto rounded-control border border-line bg-surface-2 text-sm"
      >
        {items.map((i) => (
          <li key={i.path} className="flex items-center gap-3 px-3 py-1.5">
            <PathText path={i.path} className="w-0 flex-1" />
            <span className="shrink-0 text-right tabular-nums">
              {i.kind === "link" ? "link only" : formatBytes(i.bytes)}
            </span>
          </li>
        ))}
      </Rows>
      <div className="mt-5 flex justify-end gap-2">
        <Button ref={cancelRef} onClick={onCancel} disabled={busy}>
          Cancel
        </Button>
        <Button variant="warn" onClick={onConfirm} disabled={busy} busy={busy}>
          Move to quarantine
        </Button>
      </div>
    </Dialog>
  );
}
