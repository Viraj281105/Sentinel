import { History } from "lucide-react";
import { useEffect, useState } from "react";
import type { FolderHistory as FolderHistoryData } from "../bindings/FolderHistory";
import type { GrowthHistory as GrowthHistoryData } from "../bindings/GrowthHistory";
import type { GrowthSummary } from "../bindings/GrowthSummary";
import { CATEGORY } from "../lib/categories";
import { cx } from "../lib/cx";
import { countOf, formatBytes, formatDate, formatDateTime, formatDelta } from "../lib/format";
import { describeError, ipc } from "../lib/ipc";
import { Sparkline } from "./Sparkline";
import { EmptyState, ErrorNote, Loading, Note, Rows } from "./ui";

function SummaryLine({ s, what }: { s: GrowthSummary; what: string }) {
  return (
    <p className="text-sm text-ink-2">
      {what} went from <span className="font-semibold text-ink tabular-nums">{formatBytes(s.fromBytes)}</span> on{" "}
      {formatDate(s.fromMs)} to <span className="font-semibold text-ink tabular-nums">{formatBytes(s.toBytes)}</span> on{" "}
      {formatDate(s.toMs)} ({formatDelta(s.changeBytes)}
      {s.bytesPerDay !== null && `, about ${formatDelta(Math.round(s.bytesPerDay))} a day`}), across {s.analyses} complete
      analyses.
    </p>
  );
}

/** How the analyzed drive or folder changed across the saved analyses of its root. */
export function GrowthHistory({ scanId }: { scanId: number }) {
  const [h, setH] = useState<GrowthHistoryData | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let off = false;
    ipc.growthHistory(scanId).then(
      (r) => !off && setH(r),
      (e: unknown) => !off && setError(describeError(e)),
    );
    return () => {
      off = true;
    };
  }, [scanId]);

  if (error) return <ErrorNote message={error} />;
  if (!h) return <Loading />;
  if (h.points.length < 2) {
    return (
      <EmptyState icon={History}>
        History appears after a second analysis of {h.root}. Sentinel keeps up to {h.keptAnalyses} analyses of each
        drive.
      </EmptyState>
    );
  }
  const first = h.points[0];
  const last = h.points[h.points.length - 1];
  return (
    <div className="animate-fade space-y-3">
      <Sparkline
        label={`Size of ${h.root} across ${countOf(h.points.length, "analysis", "analyses")}`}
        points={h.points.map((p) => ({ x: p.finishedAtMs, y: p.totalBytes, partial: p.partial }))}
      />
      {h.summary ? (
        <SummaryLine s={h.summary} what={h.root} />
      ) : (
        <Note>Only one complete analysis, so there is no trend yet.</Note>
      )}
      <Note fine>
        {h.points.length} analyses from {first && formatDateTime(first.finishedAtMs)} to{" "}
        {last && formatDateTime(last.finishedAtMs)}. Sentinel keeps up to {h.keptAnalyses} per drive: the newest three always, then one per day for two weeks and one per
        week after that, so older history is sparser and analyses made close together are merged. Hollow dots are cancelled
        or incomplete analyses, left out of the trend.
      </Note>
      {h.categoryChanges.length > 0 && (
        <div className="border-t border-line pt-3">
          <p className="mb-1.5 text-xs font-semibold tracking-[0.08em] text-ink-3 uppercase">
            What changed most, by category
          </p>
          <Rows className="text-sm">
            {h.categoryChanges.slice(0, 6).map((c) => (
              <li key={c.category} className="flex items-center gap-3 py-1.5">
                <span className="min-w-0 flex-1 truncate">{CATEGORY[c.category].label}</span>
                <span className="w-24 shrink-0 text-right text-ink-2 tabular-nums">{formatBytes(c.lastBytes)}</span>
                <span
                  className={cx(
                    "w-24 shrink-0 text-right font-medium tabular-nums",
                    c.changeBytes > 0 ? "text-warn" : "text-accent",
                  )}
                >
                  {formatDelta(c.changeBytes)}
                </span>
              </li>
            ))}
          </Rows>
        </div>
      )}
    </div>
  );
}

/** One folder's size across analyses, read by path. Loaded only when asked for. */
export function FolderHistory({ scanId, node }: { scanId: number; node: number }) {
  const [h, setH] = useState<FolderHistoryData | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let off = false;
    ipc.folderHistory(scanId, node).then(
      (r) => !off && setH(r),
      (e: unknown) => !off && setError(describeError(e)),
    );
    return () => {
      off = true;
    };
  }, [scanId, node]);

  if (error) return <ErrorNote message={error} />;
  if (!h) return <Loading />;
  return (
    <div className="animate-rise space-y-3 rounded-control border border-line bg-surface-2 p-4">
      <Sparkline
        label={`Size of ${h.path} across ${countOf(h.points.length, "analysis", "analyses")}`}
        points={h.points.map((p) => ({ x: p.finishedAtMs, y: p.bytes, partial: p.partial }))}
      />
      {h.summary ? (
        <SummaryLine s={h.summary} what="This folder" />
      ) : (
        <Note>Not enough complete analyses that stored this folder for a trend.</Note>
      )}
      <Rows className="text-xs">
        {h.points.map((p) => (
          <li key={p.scanId} className="flex gap-3 py-1">
            <span className="w-40 shrink-0 text-ink-3">{formatDateTime(p.finishedAtMs)}</span>
            <span className="min-w-0 flex-1 text-right text-ink-2 tabular-nums">
              {p.state === "known" && p.bytes !== null && formatBytes(p.bytes)}
              {p.state === "belowThreshold" && `under ${formatBytes(p.maxBytes ?? 0)} (too small to be stored)`}
              {p.state === "missing" && "not there"}
              {p.partial && " (incomplete analysis)"}
            </span>
          </li>
        ))}
      </Rows>
    </div>
  );
}
