import { Archive, RotateCcw, Trash2 } from "lucide-react";
import { useEffect, useState } from "react";
import type { QuarantineContents } from "../bindings/QuarantineContents";
import type { Manifest } from "../bindings/Manifest";
import { formatBytes, formatDate, formatDateTime } from "../lib/format";
import { gainText } from "../lib/gain";
import { describeError, ipc } from "../lib/ipc";
import { ConfirmMove, DELETE_WORD } from "./ConfirmMove";
import { Button, EmptyState, ErrorNote, Loading, Panel, PathText, Rows, Warning } from "./ui";

/** What is in quarantine, with Restore. `version` changes trigger a reload. */
export function QuarantinePanel({ version }: { version: number }) {
  const [contents, setContents] = useState<QuarantineContents | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [reload, setReload] = useState(0);
  const [deleting, setDeleting] = useState<Manifest | null>(null);
  const [purgeNote, setPurgeNote] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    ipc.quarantineContents().then(
      (c) => {
        if (!cancelled) {
          setContents(c);
          setError(null);
        }
      },
      (err: unknown) => {
        if (!cancelled) setError(describeError(err));
      },
    );
    return () => {
      cancelled = true;
    };
  }, [version, reload]);

  const restore = async (operationId: string, index: number) => {
    const key = `${operationId}/${index}`;
    setBusy(key);
    try {
      await ipc.quarantineRestore(operationId, index);
      setReload((r) => r + 1);
    } catch (err) {
      setError(describeError(err));
    } finally {
      setBusy(null);
    }
  };

  const purge = async (op: Manifest) => {
    setBusy(op.operationId);
    try {
      const r = await ipc.quarantinePurge(op.operationId, DELETE_WORD);
      setPurgeNote(`Deleted ${r.entriesPurged} ${r.entriesPurged === 1 ? "item" : "items"} (${formatBytes(r.bytesPurged)}). ${gainText(r.freeGainedBytes)}`);
      setDeleting(null);
      setReload((n) => n + 1);
    } catch (err) {
      setError(describeError(err));
      setDeleting(null);
    } finally {
      setBusy(null);
    }
  };

  const ops = (contents?.operations ?? []).filter((o) => o.entries.some((e) => e.status.state === "quarantined"));

  return (
    <Panel title="Quarantine" icon={Archive}>
      {!contents && !error && <Loading />}
      {error && <ErrorNote message={error} />}
      {contents && ops.length === 0 && <EmptyState>Nothing is in quarantine.</EmptyState>}
      {contents?.purgePaused && (
        <Warning className="mt-2">
          This computer's clock reads earlier than it did before, so Sentinel is not deleting expired items until it
          catches up. Nothing is lost; you can still restore items or delete them yourself.
        </Warning>
      )}
      {purgeNote && (
        <p role="status" className="mt-2 text-sm">
          {purgeNote}
        </p>
      )}
      {contents?.problems.map((p) => (
        <Warning key={p} className="mt-2 wrap-anywhere">
          {p}
        </Warning>
      ))}
      <div className="space-y-4">
        {ops.map((op) => (
          <div key={op.operationId}>
            <p className="flex flex-wrap items-center gap-x-2 text-sm font-medium">
              <Archive className="size-4 shrink-0 text-ink-3" aria-hidden />
              Moved {formatDateTime(op.createdAtMs)}
              <span className="font-normal text-ink-2">
                · kept until {formatDate(op.expiresAtMs)}, then deleted permanently
              </span>
              <Button
                size="sm"
                icon={Trash2}
                disabled={busy !== null}
                onClick={() => setDeleting(op)}
                aria-label={`Delete now: items moved ${formatDateTime(op.createdAtMs)}`}
                className="ml-auto"
              >
                Delete now
              </Button>
            </p>
            <Rows className="mt-1 text-sm">
              {op.entries
                .filter((e) => e.status.state === "quarantined" || e.status.state === "restored")
                .map((e) => {
                  const key = `${op.operationId}/${e.index}`;
                  return (
                    <li key={key} className="flex items-center gap-3 py-1.5 pl-6">
                      <PathText path={e.originalPath} className="w-0 flex-1" />
                      <span className="w-20 shrink-0 text-right tabular-nums">{formatBytes(e.bytes)}</span>
                      {e.status.state === "quarantined" ? (
                        <Button
                          size="sm"
                          icon={RotateCcw}
                          busy={busy === key}
                          onClick={() => void restore(op.operationId, e.index)}
                          disabled={busy !== null}
                          aria-label={`Restore ${e.originalPath}`}
                          className="w-24"
                        >
                          Restore
                        </Button>
                      ) : (
                        <span className="w-24 shrink-0 text-center text-xs text-ink-3">Restored</span>
                      )}
                    </li>
                  );
                })}
            </Rows>
          </div>
        ))}
      </div>
      {contents && (
        <p className="mt-3 text-xs leading-relaxed break-all text-ink-3" title={contents.root}>
          Stored in {contents.root}
        </p>
      )}
      {deleting && (
        <ConfirmMove
          providerName="Quarantine"
          mode="delete"
          busy={busy !== null}
          items={deleting.entries
            .filter((e) => e.status.state === "quarantined")
            .map((e) => ({ path: e.originalPath, bytes: e.bytes, kind: e.kind }))}
          onConfirm={() => void purge(deleting)}
          onCancel={() => setDeleting(null)}
        />
      )}
    </Panel>
  );
}
