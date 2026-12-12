import {
  AlertTriangle,
  Archive,
  Eye,
  Fingerprint,
  HardDriveDownload,
  History,
  Puzzle,
  RotateCcw,
  ShieldCheck,
  Trash2,
  type LucideIcon,
} from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import type { AuditEntry } from "../bindings/AuditEntry";
import type { AuditKind } from "../bindings/AuditKind";
import type { Outcome } from "../bindings/Outcome";
import {
  Button,
  Callout,
  EmptyState,
  ErrorNote,
  Loading,
  PageHeader,
  Panel,
  Warning,
} from "../components/ui";
import { formatBytes, formatDateTime } from "../lib/format";
import { describeError, ipc } from "../lib/ipc";
import { useCommand } from "../lib/useCommand";

const PAGE = 50;

const KIND: Record<AuditKind, string> = {
  preview: "Dry run",
  quarantine: "Moved to quarantine",
  restore: "Restored from quarantine",
  purge: "Expired quarantine removed",
  plugin: "Plugin changed",
  delete: "Deleted at once",
  guidedReclaim: "Disk space measured after your steps",
  emptyBin: "Recycle Bin emptied",
};

const KIND_ICON: Record<AuditKind, LucideIcon> = {
  preview: Eye,
  quarantine: Archive,
  restore: RotateCcw,
  purge: Trash2,
  plugin: Puzzle,
  delete: Trash2,
  guidedReclaim: HardDriveDownload,
  emptyBin: Trash2,
};

const OUTCOME: Record<Outcome, string> = {
  started: "Started",
  noChanges: "Nothing changed",
  succeeded: "Succeeded",
  partiallySucceeded: "Partly succeeded",
  failed: "Failed",
};

function summary(e: AuditEntry): string {
  const what = `${e.items.toLocaleString()} ${e.items === 1 ? "item" : "items"} (${formatBytes(e.bytes)})`;
  return e.kind === "preview" ? `${what} would be moved to quarantine` : what;
}

function Integrity() {
  const check = useCommand(ipc.auditVerify);
  if (check.status === "loading") return <Loading />;
  if (check.status === "error") return <ErrorNote message={check.message} />;
  const v = check.data;
  if (v.intact && v.records === 0) {
    return <Callout className="animate-fade text-ink-2">Nothing has been recorded yet.</Callout>;
  }
  if (v.intact) {
    return (
      <Callout tone="accent" icon={ShieldCheck} className="animate-fade font-medium text-accent">
        {v.records === 1
          ? "History verified: the one entry is intact."
          : `History verified: all ${v.records.toLocaleString()} entries are intact and in order.`}
      </Callout>
    );
  }
  return (
    <Callout tone="danger" role="alert" icon={AlertTriangle} className="animate-fade font-medium text-danger">
      History has been altered: entry {v.firstBadSeq} {v.problem}. Entries from that point on cannot be trusted.
    </Callout>
  );
}

export function Activity() {
  const providers = useCommand(ipc.cleanupProviders);
  const [entries, setEntries] = useState<AuditEntry[] | null>(null);
  const [more, setMore] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [loadingOlder, setLoadingOlder] = useState(false);

  useEffect(() => {
    let cancelled = false;
    ipc.auditLog(PAGE, null).then(
      (page) => {
        if (cancelled) return;
        setEntries(page);
        setMore(page.length === PAGE);
      },
      (err: unknown) => {
        if (!cancelled) setError(describeError(err));
      },
    );
    return () => {
      cancelled = true;
    };
  }, []);

  const loadOlder = useCallback(async (before: number) => {
    // The button is disabled meanwhile, so one page is never asked for twice.
    setLoadingOlder(true);
    setError(null);
    try {
      const page = await ipc.auditLog(PAGE, before);
      setEntries((prev) => [...(prev ?? []), ...page]);
      setMore(page.length === PAGE);
    } catch (err) {
      setError(describeError(err));
    } finally {
      setLoadingOlder(false);
    }
  }, []);

  const providerName = (id: string | null) =>
    id === null
      ? null
      : providers.status === "ok"
        ? (providers.data.find((p) => p.id === id)?.name ?? id)
        : id;

  return (
    <>
      <PageHeader
        title="Activity"
        subtitle="Every cleanup operation, recorded in a log that cannot be edited without detection."
      />
      <div className="space-y-4">
        <Panel title="Integrity" icon={Fingerprint}>
          <Integrity />
        </Panel>
        <Panel title="History" icon={History}>
          {error && <ErrorNote message={error} />}
          {!error && entries === null && <Loading />}
          {entries?.length === 0 && (
            <EmptyState icon={History}>
              Nothing recorded yet. Previews on the Cleanup page are recorded here.
            </EmptyState>
          )}
          {entries && entries.length > 0 && (
            // A timeline: a line joins each marker to the next.
            <ol>
              {entries.map((e) => {
                const Icon = KIND_ICON[e.kind];
                return (
                  <li
                    key={e.seq}
                    className="relative flex gap-3 pb-5 text-sm before:absolute before:top-8 before:bottom-1 before:left-3.5 before:w-px before:bg-line-strong last:pb-0 last:before:hidden"
                  >
                    <span className="flex size-7 shrink-0 items-center justify-center rounded-full border border-line-strong bg-surface-2">
                      <Icon className="size-3.5 text-ink-3" aria-hidden />
                    </span>
                    <div className="min-w-0 flex-1 space-y-0.5 pt-1 break-words">
                      <p>
                        <span className="font-semibold">{KIND[e.kind]}</span>
                        {e.provider && <> · {providerName(e.provider)}</>}
                        <span className="text-ink-3"> · {OUTCOME[e.outcome]}</span>
                      </p>
                      <p className="tabular-nums">{summary(e)}</p>
                      <p className="text-xs text-ink-2">{e.policy}</p>
                      {e.errors.map((err) => (
                        <Warning key={err}>{err}</Warning>
                      ))}
                      <p className="text-xs text-ink-3 tabular-nums">
                        {formatDateTime(e.atMs)} · {e.user} · entry {e.seq} ·{" "}
                        <span className="font-mono" title={`Operation ${e.operationId}, hash ${e.hash}`}>
                          {e.operationId.slice(0, 11)}
                        </span>
                      </p>
                    </div>
                  </li>
                );
              })}
            </ol>
          )}
          {more && entries && entries.length > 0 && (
            <Button
              className="mt-3"
              busy={loadingOlder}
              disabled={loadingOlder}
              onClick={() => void loadOlder(entries[entries.length - 1]?.seq ?? 0)}
            >
              Load older entries
            </Button>
          )}
        </Panel>
      </div>
    </>
  );
}
