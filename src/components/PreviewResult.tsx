import { Archive, File, Folder, Link2, Lock, Trash2 } from "lucide-react";
import { useState } from "react";
import type { CleanupRunResponse } from "../bindings/CleanupRunResponse";
import type { Decision } from "../bindings/Decision";
import type { DeleteRunResponse } from "../bindings/DeleteRunResponse";
import type { ItemKind } from "../bindings/ItemKind";
import type { Preview } from "../bindings/Preview";
import type { PreviewItem } from "../bindings/PreviewItem";
import type { PreviewResponse } from "../bindings/PreviewResponse";
import { countOf, formatAge, formatBytes, formatDateTime } from "../lib/format";
import { describeError } from "../lib/ipc";
import { gainText } from "../lib/gain";
import { statusText } from "../lib/quarantine";
import { ConfirmMove, DELETE_WORD } from "./ConfirmMove";
import { Button, ErrorNote, PathText, Rows, Tabs, Warning } from "./ui";

const KIND_ICON: Record<ItemKind, typeof File> = {
  file: File,
  folder: Folder,
  link: Link2,
};
const count = (n: number) => n.toLocaleString();
const MAX_ROWS = 200;

function decisionText(d: Decision): string {
  switch (d.state) {
    case "eligible":
      return "Would be moved to quarantine";
    case "tooRecent":
      return `Kept: changed ${formatAge(d.newestModifiedMs)}`;
    case "protected":
      return `Protected: ${d.reason}`;
    case "skipped":
      return `Skipped: ${d.reason}`;
  }
}

type Filter = "eligible" | "kept" | "all";

export function DeleteResult({ result }: { result: DeleteRunResponse }) {
  const { deleted, skipped, bytesDeleted } = result.report;
  return (
    <div
      role="status"
      className="animate-pop rounded-control border border-line bg-surface-2 p-3 text-sm"
    >
      <p className="flex items-start gap-2 font-medium">
        <Trash2 className="mt-0.5 size-4 shrink-0 text-accent" aria-hidden />
        Deleted {count(deleted.length)}{" "}
        {deleted.length === 1 ? "item" : "items"} ({formatBytes(bytesDeleted)}).
        {skipped.length > 0 && ` ${count(skipped.length)} left in place.`}
      </p>
      <p className="mt-1 text-xs text-ink-2">
        {gainText(result.freeGainedBytes)}
      </p>
      {skipped.length > 0 && (
        <ul className="mt-2 space-y-0.5 text-xs text-ink-2 wrap-anywhere">
          {skipped.map((s) => (
            <li key={s.path}>
              <span className="font-mono">{s.path}</span>: {s.reason}
            </li>
          ))}
        </ul>
      )}
      <p className="mt-2 text-xs leading-relaxed text-ink-3">
        Recorded in Activity. Deleted items cannot be restored. Preview again to
        see the current state.
      </p>
    </div>
  );
}

export function RunResult({ result }: { result: CleanupRunResponse }) {
  // Items on other drives are moved by their own operation; they are counted together here.
  const entries = [result.manifest, ...result.otherOperations].flatMap(
    (m) => m.entries,
  );
  const moved = entries.filter((e) => e.status.state === "quarantined");
  const left = entries.filter((e) => e.status.state !== "quarantined");
  const bytes = moved.reduce((s, e) => s + e.bytes, 0);
  return (
    <div
      role="status"
      className="animate-pop rounded-control border border-line bg-surface-2 p-3 text-sm"
    >
      <p className="flex items-start gap-2 font-medium">
        <Archive className="mt-0.5 size-4 shrink-0 text-accent" aria-hidden />
        Moved {count(moved.length)} {moved.length === 1 ? "item" : "items"} (
        {formatBytes(bytes)}) to quarantine.
        {left.length > 0 && ` ${count(left.length)} left in place.`}
      </p>
      <p className="mt-1 text-xs text-ink-2">
        Moving does not free space until the items are deleted.{" "}
        {gainText(result.freeGainedBytes)}
      </p>
      {left.length > 0 && (
        <ul className="mt-2 space-y-0.5 text-xs text-ink-2 wrap-anywhere">
          {left.map((e) => (
            <li key={e.index}>
              <span className="font-mono">{e.originalPath}</span>:{" "}
              {statusText(e.status)}
            </li>
          ))}
        </ul>
      )}
      <p className="mt-2 text-xs leading-relaxed text-ink-3">
        Recorded in Activity. Restore from Cleanup → Quarantine. Preview again
        to see the current state.
      </p>
    </div>
  );
}

export function PreviewResult({
  response,
  providerName,
  onRun,
  onDelete,
  onMoved,
  perItem = false,
}: {
  response: PreviewResponse;
  providerName: string;
  /** Moves exactly the given paths (the preview's eligible items) into quarantine. */
  onRun: (paths: string[]) => Promise<CleanupRunResponse>;
  /** Present only for rebuildable cleanup types: deletes exactly the given paths at once. */
  onDelete?: (
    paths: string[],
    confirmation: string,
  ) => Promise<DeleteRunResponse>;
  onMoved: () => void;
  /** Every item must be ticked by the person; nothing starts ticked. */
  perItem?: boolean;
}) {
  const preview: Preview = response.preview;
  const [filter, setFilter] = useState<Filter>("eligible");
  const [confirming, setConfirming] = useState<"quarantine" | "delete" | null>(
    null,
  );
  const [running, setRunning] = useState(false);
  const [result, setResult] = useState<CleanupRunResponse | null>(null);
  const [deleteResult, setDeleteResult] = useState<DeleteRunResponse | null>(
    null,
  );
  const [runError, setRunError] = useState<string | null>(null);
  const [ticked, setTicked] = useState<Set<string>>(new Set());
  const allEligible = preview.items.filter(
    (i) => i.decision.state === "eligible",
  );
  const eligible = perItem
    ? allEligible.filter((i) => ticked.has(i.path))
    : allEligible;
  const kept = preview.items.filter((i) => i.decision.state !== "eligible");
  const keptBytes = kept.reduce((s, i) => s + i.bytes, 0);
  const shown: PreviewItem[] =
    filter === "eligible"
      ? allEligible
      : filter === "kept"
        ? kept
        : preview.items;
  const move = async () => {
    setRunning(true);
    setRunError(null);
    try {
      const paths = eligible.map((i) => i.path);
      if (confirming === "delete" && onDelete) {
        setDeleteResult(await onDelete(paths, DELETE_WORD));
      } else {
        setResult(await onRun(paths));
      }
      onMoved();
    } catch (err) {
      setRunError(describeError(err));
    } finally {
      setRunning(false);
      setConfirming(null);
    }
  };
  const done = result !== null || deleteResult !== null;
  const tabs: { id: Filter; label: string }[] = [
    { id: "eligible", label: `Would be removed (${count(eligible.length)})` },
    { id: "kept", label: `Kept (${count(kept.length)})` },
    { id: "all", label: `All (${count(preview.items.length)})` },
  ];

  return (
    <div className="mt-4 animate-fade space-y-3 border-t border-line pt-4">
      <p className="text-xs text-ink-3">
        Preview from {formatDateTime(preview.generatedAtMs)}. Nothing was
        changed.{" "}
        {response.auditSeq !== null
          ? `Recorded in Activity as entry ${response.auditSeq}.`
          : "This preview could not be recorded in Activity (see the log file)."}
      </p>
      {preview.roots.map((r) =>
        r.state === "scanned" ? null : (
          <p key={r.path} className="text-sm text-ink-2 wrap-anywhere">
            {r.state === "missing"
              ? `${r.path} does not exist on this computer.`
              : `${r.path} was not checked: ${r.reason}`}
          </p>
        ),
      )}
      <p className="text-sm text-ink-2">
        A cleanup could remove{" "}
        <span className="mx-0.5 text-3xl font-semibold tracking-[-0.02em] text-ink tabular-nums">
          {formatBytes(preview.eligibleBytes)}
        </span>{" "}
        ({countOf(preview.eligibleItems, "item")},{" "}
        {countOf(preview.eligibleFiles, "file")}).{" "}
        {onDelete
          ? "Delete frees the space at once; moving to quarantine keeps it restorable but frees nothing until the items are deleted."
          : "Moving to quarantine keeps them restorable but frees no space until they are deleted."}{" "}
        <span className="text-ink-3">
          {countOf(kept.length, "item")} ({formatBytes(keptBytes)}) would be
          kept.
        </span>
      </p>
      {perItem && !done && (
        <p className="text-sm text-ink-2">
          Tick each item you want to move. Nothing is ticked for you.
        </p>
      )}
      {eligible.length > 0 && !done && (
        <div className="flex flex-wrap gap-2">
          <Button
            variant="warn"
            icon={Archive}
            onClick={() => setConfirming("quarantine")}
          >
            Move {count(eligible.length)}{" "}
            {eligible.length === 1 ? "item" : "items"} to quarantine…
          </Button>
          {onDelete && (
            <Button
              variant="warn"
              icon={Trash2}
              onClick={() => setConfirming("delete")}
            >
              Delete now…
            </Button>
          )}
        </div>
      )}
      {runError && <ErrorNote message={runError} />}
      {result && <RunResult result={result} />}
      {deleteResult && <DeleteResult result={deleteResult} />}
      {confirming && (
        <ConfirmMove
          providerName={providerName}
          items={eligible}
          busy={running}
          mode={confirming}
          onConfirm={() => void move()}
          onCancel={() => setConfirming(null)}
        />
      )}
      {preview.incomplete && (
        <Warning role="alert">
          The preview stopped early, so these totals are incomplete.
        </Warning>
      )}
      <div>
        <Tabs
          label="Filter items"
          tabs={tabs}
          value={filter}
          onChange={setFilter}
        />
      </div>
      {shown.length === 0 ? (
        <p className="text-sm text-ink-3">Nothing here.</p>
      ) : (
        <Rows className="text-sm">
          {shown.slice(0, MAX_ROWS).map((i) => {
            const Icon = KIND_ICON[i.kind];
            const text = decisionText(i.decision);
            return (
              <li key={i.path} className="flex items-center gap-3 py-1.5">
                {perItem && i.decision.state === "eligible" && !done && (
                  <input
                    type="checkbox"
                    aria-label={`Move ${i.path}`}
                    checked={ticked.has(i.path)}
                    onChange={(e) =>
                      setTicked((t) => {
                        const n = new Set(t);
                        if (e.target.checked) n.add(i.path);
                        else n.delete(i.path);
                        return n;
                      })
                    }
                  />
                )}
                <Icon className="size-4 shrink-0 text-ink-3" aria-hidden />
                <PathText path={i.path} className="w-0 flex-1" />
                <span
                  className="flex w-48 shrink-0 items-center gap-1.5 text-xs text-ink-2 lg:w-80"
                  title={text}
                >
                  {i.decision.state === "protected" && (
                    <Lock
                      className="size-3.5 shrink-0 text-accent"
                      aria-hidden
                    />
                  )}
                  <span className="truncate">{text}</span>
                </span>
                <span className="w-20 shrink-0 text-right tabular-nums">
                  {i.kind === "link" ? "link only" : formatBytes(i.bytes)}
                </span>
              </li>
            );
          })}
          {shown.length > MAX_ROWS && (
            <li className="py-1.5 text-sm text-ink-3">
              {count(shown.length - MAX_ROWS)} more not shown
            </li>
          )}
        </Rows>
      )}
    </div>
  );
}
