import { ArrowUpDown } from "lucide-react";
import { useEffect, useState } from "react";
import type { AnomalyReport } from "../bindings/AnomalyReport";
import type { ChangeKind } from "../bindings/ChangeKind";
import type { Contributor } from "../bindings/Contributor";
import type { Driver } from "../bindings/Driver";
import { CATEGORY } from "../lib/categories";
import { cx } from "../lib/cx";
import { CHANGE_THRESHOLD_BYTES, formatBytes, formatDate, formatDelta } from "../lib/format";
import { describeError, ipc } from "../lib/ipc";
import { EmptyState, ErrorNote, Loading, Note, PathText, Rows, Subheading, Warning } from "./ui";

const KIND: Record<ChangeKind, string> = {
  added: "New folder",
  grew: "Grew",
  shrank: "Shrank",
  removed: "Removed",
};

const DRIVER: Record<Driver, string> = {
  ownFiles: "mostly files directly in this folder",
  smallFolders: "mostly many small folders added together",
  manyFolders: "spread over several subfolders, none large enough to single out",
  wholeFolder: "the whole folder",
};

function Row({ c }: { c: Contributor }) {
  const lowerBound = c.baseline === "belowThreshold" && c.changeBytes > 0;
  return (
    <li className="py-2 text-sm">
      <span className="flex items-baseline gap-3">
        <PathText path={c.path} className="min-w-0 flex-1" />
        <span
          className={cx("shrink-0 text-right font-semibold tabular-nums", c.changeBytes > 0 ? "text-warn" : "text-accent")}
        >
          {lowerBound && "at least "}
          {formatDelta(c.changeBytes)}
        </span>
      </span>
      <span className="mt-0.5 block text-xs text-ink-3">
        {KIND[c.kind]}
        {c.beforeBytes !== null && c.kind !== "added" && ` from ${formatBytes(c.beforeBytes)}`}
        {c.kind !== "removed" && ` to ${formatBytes(c.nowBytes)}`}
        {" · "}
        {DRIVER[c.driver]}
        {c.shareOfNetChange !== null && ` · ${Math.round(c.shareOfNetChange)}% of the net change`}
        {c.classification && ` · ${CATEGORY[c.classification.category].label}`}
      </span>
    </li>
  );
}

/**
 * What grew or shrank most since an earlier analysis and which folders account for it.
 * Describes changes in size only; it does not say why, or that anything should be removed.
 */
export function AnomalyPanel({ scanId }: { scanId: number }) {
  const [report, setReport] = useState<AnomalyReport | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let off = false;
    ipc.anomalyReport(scanId).then(
      (r) => !off && setReport(r),
      (e: unknown) => {
        if (off) return;
        // "Nothing earlier to compare with" is an ordinary state, not a failure.
        const kind = e && typeof e === "object" && "kind" in e ? e.kind : null;
        if (kind === "notFound") setNote(describeError(e));
        else setError(describeError(e));
      },
    );
    return () => {
      off = true;
    };
  }, [scanId]);

  if (error) return <ErrorNote message={error} />;
  if (note) return <EmptyState icon={ArrowUpDown}>{note}</EmptyState>;
  if (!report) return <Loading />;

  const nothing = report.grew.length === 0 && report.shrank.length === 0 && report.largeFiles.length === 0;
  return (
    <div className="animate-fade space-y-4">
      <p className="text-sm text-ink-2">
        {Math.abs(report.netChangeBytes) < CHANGE_THRESHOLD_BYTES ? (
          <>
            Since {formatDate(report.baseline.finishedAtMs)} the drive's size has not changed noticeably (
            {formatBytes(report.baseline.totalBytes)} to {formatBytes(report.current.totalBytes)}).
          </>
        ) : (
          <>
            Since {formatDate(report.baseline.finishedAtMs)} the drive changed by{" "}
            <span className="text-2xl font-semibold tracking-[-0.02em] text-ink tabular-nums">
              {formatDelta(report.netChangeBytes)}
            </span>{" "}
            ({formatBytes(report.baseline.totalBytes)} to {formatBytes(report.current.totalBytes)}).
          </>
        )}
      </p>
      {nothing && (
        <Note>
          No single folder changed by {formatBytes(report.reportingThresholdBytes)} or more, so the change is many small
          ones.
        </Note>
      )}
      {report.grew.length > 0 && (
        <div>
          <Subheading>Where it grew</Subheading>
          <Rows>
            {report.grew.map((c) => (
              <Row key={c.path} c={c} />
            ))}
          </Rows>
        </div>
      )}
      {report.shrank.length > 0 && (
        <div>
          <Subheading>Where it shrank</Subheading>
          <Rows>
            {report.shrank.map((c) => (
              <Row key={c.path} c={c} />
            ))}
          </Rows>
        </div>
      )}
      {report.largeFiles.length > 0 && (
        <div>
          <Subheading>New or bigger large files</Subheading>
          <Rows className="text-sm">
            {report.largeFiles.map((f) => (
              <li key={f.path} className="flex items-center gap-3 py-2">
                <PathText path={f.path} className="min-w-0 flex-1" />
                <span className="shrink-0 text-xs text-ink-3">
                  {f.beforeBytes === null ? "new" : `was ${formatBytes(f.beforeBytes)}`}
                </span>
                <span className="w-24 shrink-0 text-right font-medium tabular-nums">{formatBytes(f.bytes)}</span>
              </li>
            ))}
          </Rows>
        </div>
      )}
      <Note fine className="border-t border-line pt-3">
        Not accounted for by the folders above: <span className="tabular-nums">{formatDelta(report.unattributedBytes)}</span>
        {" "}(many smaller changes, and anything under {formatBytes(report.reportingThresholdBytes)}). These are changes in
        space used between two moments; they do not say why a folder changed or that it should be cleaned.
      </Note>
      {report.caveats.map((w) => (
        <Warning key={w}>{w}</Warning>
      ))}
    </div>
  );
}
