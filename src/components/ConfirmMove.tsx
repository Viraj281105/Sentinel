import { useEffect, useRef, useState } from "react";
import type { PreviewItem } from "../bindings/PreviewItem";
import { formatBytes } from "../lib/format";
import { Button, Callout, Dialog, PathText, Rows } from "./ui";

/** What a person types to delete at once. The backend refuses anything else. */
export const DELETE_WORD = "DELETE";

interface Props {
  providerName: string;
  items: Pick<PreviewItem, "path" | "bytes" | "kind">[];
  busy: boolean;
  /** "quarantine" moves items and keeps them restorable; "delete" removes them at once. */
  mode?: "quarantine" | "delete";
  onConfirm: () => void;
  onCancel: () => void;
}

/** Explicit confirmation listing exactly what will move or go. Nothing happens without it. */
export function ConfirmMove({ providerName, items, busy, mode = "quarantine", onConfirm, onCancel }: Props) {
  const cancelRef = useRef<HTMLButtonElement>(null);
  const [typed, setTyped] = useState("");
  const bytes = items.reduce((s, i) => s + i.bytes, 0);
  const deleting = mode === "delete";
  const ready = !deleting || typed === DELETE_WORD;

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
        deleting ? (
          <>
            Delete {items.length} {items.length === 1 ? "item" : "items"} ({formatBytes(bytes)}) now?
          </>
        ) : (
          <>
            Move {items.length} {items.length === 1 ? "item" : "items"} ({formatBytes(bytes)}) to quarantine?
          </>
        )
      }
    >
      {deleting ? (
        <p className="mt-2 text-sm text-ink-2 wrap-anywhere">
          From <span className="font-semibold text-ink">{providerName}</span>. These can be made again by the tool that
          created them. They are removed at once and <span className="font-semibold text-ink">cannot be restored</span>.
        </p>
      ) : (
        <p className="mt-2 text-sm text-ink-2 wrap-anywhere">
          From <span className="font-semibold text-ink">{providerName}</span>. They will be moved to Sentinel's
          quarantine folder on the same drive. You can restore any of them for 14 days; after that they are deleted
          permanently. Moving does not free space until they are deleted.
        </p>
      )}
      <Callout tone="warn" className="mt-3">
        Each item is checked again just before it {deleting ? "is deleted" : "moves"}. Anything that changed since this
        preview, gained a protected file, or is in use by a program is left where it is.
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
      {deleting && (
        <label className="mt-3 block text-sm text-ink-2">
          Type <span className="font-mono font-semibold text-ink">{DELETE_WORD}</span> to confirm
          <input
            type="text"
            value={typed}
            onChange={(e) => setTyped(e.target.value)}
            disabled={busy}
            autoComplete="off"
            spellCheck={false}
            className="mt-1 block w-full rounded-control border border-line bg-surface-2 px-3 py-1.5 font-mono text-sm text-ink"
          />
        </label>
      )}
      <div className="mt-5 flex justify-end gap-2">
        <Button ref={cancelRef} onClick={onCancel} disabled={busy}>
          Cancel
        </Button>
        <Button variant="warn" onClick={onConfirm} disabled={busy || !ready} busy={busy}>
          {deleting ? "Delete now" : "Move to quarantine"}
        </Button>
      </div>
    </Dialog>
  );
}
