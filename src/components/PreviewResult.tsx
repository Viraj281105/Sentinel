import { Archive, File, Folder, Link2, Lock } from "lucide-react";
import { useState } from "react";
import type { CleanupRunResponse } from "../bindings/CleanupRunResponse";
import type { Decision } from "../bindings/Decision";
import type { ItemKind } from "../bindings/ItemKind";
import type { Preview } from "../bindings/Preview";
import type { PreviewItem } from "../bindings/PreviewItem";
import type { PreviewResponse } from "../bindings/PreviewResponse";
import { formatAge, formatBytes, formatDateTime } from "../lib/format";
import { describeError } from "../lib/ipc";
import { statusText } from "../lib/quarantine";
import { ConfirmMove } from "./ConfirmMove";
import { Button, ErrorNote, PathText, Rows, Tabs, Warning } from "./ui";

const KIND_ICON: Record<ItemKind, typeof File> = { file: File, folder: Folder, link: Link2 };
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

export function RunResult({ result }: { result: CleanupRunResponse }) {
  const entries = result.manifest.entries;
  const moved = entries.filter((e) => e.status.state === "quarantined");
  const left = entries.filter((e) => e.status.state !== "quarantined");
  const bytes = moved.reduce((s, e) => s + e.bytes, 0);
  return (
    <div role="status" className="animate-pop rounded-control border border-line bg-surface-2 p-3 text-sm">
      <p className="flex items-start gap-2 font-medium">
        <Archive className="mt-0.5 size-4 shrink-0 text-accent" aria-hidden />
        Moved {count(moved.length)} {moved.length === 1 ? "item" : "items"} ({formatBytes(bytes)}) to quarantine.
        {left.length > 0 && ` ${count(left.length)} left in place.`}
      </p>
      {left.length > 0 && (
        <ul className="mt-2 space-y-0.5 text-xs text-ink-2 wrap-anywhere">
          {left.map((e) => (
            <li key={e.index}>
              <span className="font-mono">{e.originalPath}</span>: {statusText(e.status)}
            </li>
          ))}
        </ul>
      )}
      <p className="mt-2 text-xs leading-relaxed text-ink-3">
        Recorded in Activity. Restore from Cleanup → Quarantine. Preview again to see the current state.
      </p>
    </div>
  );
}

export function PreviewResult({
  response,
  providerName,
  onRun,
  onMoved,
}: {
  response: PreviewResponse;
  providerName: string;
  /** Moves exactly the given paths (the preview's eligible items) into quarantine. */
  onRun: (paths: string[]) => Promise<CleanupRunResponse>;
  onMoved: () => void;
}) {
  const preview: Preview = response.preview;
  const [filter, setFilter] = useState<Filter>("eligible");
  const [confirming, setConfirming] = useState(false);
  const [running, setRunning] = useState(false);
  const [result, setResult] = useState<CleanupRunResponse | null>(null);
  const [runError, setRunError] = useState<string | null>(null);
  const eligible = preview.items.filter((i) => i.decision.state === "eligible");
  const kept = preview.items.filter((i) => i.decision.state !== "eligible");
  const keptBytes = kept.reduce((s, i) => s + i.bytes, 0);
  const shown: PreviewItem[] = filter === "eligible" ? eligible : filter === "kept" ? kept : preview.items;
  const move = async () => {
    setRunning(true);
    setRunError(null);
    try {
      const res = await onRun(eligible.map((i) => i.path));
      setResult(res);
      onMoved();
    } catch (err) {
      setRunError(describeError(err));
    } finally {
      setRunning(false);
      setConfirming(false);
    }
  };
  const tabs: { id: Filter; label: string }[] = [
    { id: "eligible", label: `Would be removed (${count(eligible.length)})` },
    { id: "kept", label: `Kept (${count(kept.length)})` },
    { id: "all", label: `All (${count(preview.items.length)})` },
  ];

  return (
    <div className="mt-4 animate-fade space-y-3 border-t border-line pt-4">
      <p className="text-xs text-ink-3">
        Preview from {formatDateTime(preview.generatedAtMs)}. Nothing was changed.{" "}
        {response.auditSeq !== null
          ? `Recorded in Activity as entry ${response.auditSeq}.`
          : "This preview could not be recorded in Activity (see the log file)."}
      </p>
      {preview.roots.map((r) =>
        r.state === "scanned" ? null : (
          <p key={r.path} className="text-sm text-ink-2 wrap-anywhere">
            {r.state === "missing" ? `${r.path} does not exist on this computer.` : `${r.path} was not checked: ${r.reason}`}
          </p>
        ),
      )}
      <p className="text-sm text-ink-2">
        A cleanup would free{" "}
        <span className="mx-0.5 text-3xl font-semibold tracking-[-0.02em] text-ink tabular-nums">
          {formatBytes(preview.eligibleBytes)}
        </span>{" "}
        by moving {count(preview.eligibleItems)} {preview.eligibleItems === 1 ? "item" : "items"} (
        {count(preview.eligibleFiles)} files) to quarantine.{" "}
        <span className="text-ink-3">
          {count(kept.length)} items ({formatBytes(keptBytes)}) would be kept.
        </span>
      </p>
      {eligible.length > 0 && !result && (
        <div>
          <Button variant="warn" icon={Archive} onClick={() => setConfirming(true)}>
            Move {count(eligible.length)} {eligible.length === 1 ? "item" : "items"} to quarantine…
          </Button>
        </div>
      )}
      {runError && <ErrorNote message={runError} />}
      {result && <RunResult result={result} />}
      {confirming && (
        <ConfirmMove
          providerName={providerName}
          items={eligible}
          busy={running}
          onConfirm={() => void move()}
          onCancel={() => setConfirming(false)}
        />
      )}
      {preview.incomplete && (
        <Warning role="alert">The preview stopped early, so these totals are incomplete.</Warning>
      )}
      <div>
        <Tabs label="Filter items" tabs={tabs} value={filter} onChange={setFilter} />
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
                <Icon className="size-4 shrink-0 text-ink-3" aria-hidden />
                <PathText path={i.path} className="w-0 flex-1" />
                <span className="flex w-48 shrink-0 items-center gap-1.5 text-xs text-ink-2 lg:w-80" title={text}>
                  {i.decision.state === "protected" && <Lock className="size-3.5 shrink-0 text-accent" aria-hidden />}
                  <span className="truncate">{text}</span>
                </span>
                <span className="w-20 shrink-0 text-right tabular-nums">
                  {i.kind === "link" ? "link only" : formatBytes(i.bytes)}
                </span>
              </li>
            );
          })}
          {shown.length > MAX_ROWS && (
            <li className="py-1.5 text-sm text-ink-3">{count(shown.length - MAX_ROWS)} more not shown</li>
          )}
        </Rows>
      )}
    </div>
  );
}
