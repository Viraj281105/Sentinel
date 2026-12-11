import {
  AlertTriangle,
  ArrowUpDown,
  ChartLine,
  ChartPie,
  ChevronRight,
  Clock,
  CornerDownRight,
  EyeOff,
  File,
  Files,
  Folder,
  FolderTree,
  HardDrive,
  History,
  Link2,
  ScanSearch,
  Search,
  ShieldAlert,
  ShieldCheck,
  TrendingDown,
  TrendingUp,
  X,
} from "lucide-react";
import { useEffect, useState } from "react";
import type { Classification } from "../bindings/Classification";
import type { DirChild } from "../bindings/DirChild";
import type { DirListing } from "../bindings/DirListing";
import type { LargeFileView } from "../bindings/LargeFileView";
import type { NodeStatus } from "../bindings/NodeStatus";
import type { SavedScan } from "../bindings/SavedScan";
import type { ScanProgressEvent } from "../bindings/ScanProgressEvent";
import { CATEGORY } from "../lib/categories";
import { OTHER_SERIES, SERIES } from "../lib/series";
import { SegmentedBar, type Part } from "./charts";
import { AnomalyPanel } from "./AnomalyPanel";
import { ReadyMadeSearches } from "./ReadyMadeSearches";
import { StaleFolders } from "./StaleFolders";
import { FolderHistory, GrowthHistory } from "./GrowthHistory";
import { cx } from "../lib/cx";
import { countOf, formatBytes, formatDateTime, formatDelta, percent } from "../lib/format";
import { describeError, ipc } from "../lib/ipc";
import {
  Badge,
  Button,
  EmptyState,
  ErrorNote,
  Loading,
  Meter,
  Note,
  Panel,
  PathText,
  Rows,
  rowButton,
  SectionTabs,
  Spinner,
  StatStrip,
  StatTile,
  Warning,
} from "./ui";

const count = (n: number) => n.toLocaleString();

export function ScanProgressView({ run, onCancel }: { run: ScanProgressEvent; onCancel: (id: number) => void }) {
  const p = run.progress;
  return (
    <Panel title={`Analyzing ${run.root}`} icon={ScanSearch} className="animate-rise">
      <div className="flex flex-wrap items-center gap-4">
        <span className="flex size-12 shrink-0 items-center justify-center rounded-full bg-accent-soft text-accent shadow-glow">
          <Spinner className="size-6" />
        </span>
        <p className="min-w-52 flex-1 text-xl font-semibold tracking-[-0.01em] tabular-nums" aria-live="polite">
          {formatBytes(p.bytes)} counted in {countOf(p.files, "file")} and {countOf(p.dirs, "folder")}
          {p.problems > 0 && <span className="text-sm font-normal text-ink-3"> · {count(p.problems)} unreadable</span>}
        </p>
        <Button icon={X} onClick={() => onCancel(run.id)}>
          Cancel
        </Button>
      </div>
    </Panel>
  );
}

function ScanSummary({ last }: { last: SavedScan }) {
  const s = last.stats;
  const notes: string[] = [];
  if (s.cancelled) notes.push("The analysis was cancelled, so totals are incomplete.");
  if (s.truncated) notes.push("A safety limit on depth or entry count was reached, so totals are incomplete.");
  if (s.errors > 0) notes.push(`${countOf(s.errors, "folder")} could not be read because of errors.`);
  const prev = last.previous;
  const change = prev ? s.totalBytes - prev.totalBytes : null;
  return (
    <>
      <StatStrip>
        <StatTile
          icon={HardDrive}
          label={`Analysis of ${last.root}`}
          value={formatBytes(s.totalBytes)}
          hint={`${countOf(s.files, "file")} · ${countOf(s.dirs, "folder")}`}
          info={
            <>
              On disk, counted from folder listings in {(s.elapsedMs / 1000).toFixed(1)} s.
              {s.linksSkipped > 0 &&
                (s.linksSkipped === 1
                  ? " 1 link (junction or symlink) was not followed."
                  : ` ${count(s.linksSkipped)} links (junctions and symlinks) were not followed.`)}
            </>
          }
        />
        <StatTile
          icon={change !== null && change < 0 ? TrendingDown : TrendingUp}
          tone={change !== null && change > 0 ? "warn" : "accent"}
          label="Since the previous analysis"
          value={change === null ? "First analysis" : formatDelta(change)}
          hint={prev ? formatDateTime(prev.finishedAtMs) : "Analyze again later to compare"}
        />
        <StatTile icon={Clock} tone="neutral" label="Analyzed" value={formatDateTime(last.finishedAtMs)} hint={`took ${(s.elapsedMs / 1000).toFixed(1)} s`} />
        <StatTile
          icon={s.accessDenied + s.errors > 0 ? ShieldAlert : ShieldCheck}
          tone={s.accessDenied + s.errors > 0 ? "warn" : "accent"}
          label="Unreadable folders"
          value={count(s.accessDenied + s.errors)}
          hint={
            s.accessDenied > 0
              ? "need administrator rights"
              : s.errors > 0
                ? "could not be read"
                : "everything was read"
          }
          info={
            s.accessDenied + s.errors > 0
              ? [
                  s.accessDenied > 0 &&
                    `${countOf(s.accessDenied, "folder")} could not be read without administrator rights.`,
                  s.errors > 0 && `${countOf(s.errors, "folder")} could not be read for another reason.`,
                  "Their contents are not counted.",
                ]
                  .filter(Boolean)
                  .join(" ")
              : undefined
          }
        />
      </StatStrip>
      {notes.length > 0 && (
        <div className="mb-4 space-y-1">
          {notes.map((n) => (
            <Warning key={n}>{n}</Warning>
          ))}
        </div>
      )}
    </>
  );
}

function statusLabel(status: NodeStatus): { text: string; icon: typeof Link2 } | null {
  switch (status.state) {
    case "complete":
      return null;
    case "accessDenied":
      return { text: "Access denied, not counted", icon: AlertTriangle };
    case "error":
      return { text: `Unreadable: ${status.message}`, icon: AlertTriangle };
    case "link":
      return { text: status.kind === "symlink" ? "Symbolic link, not followed" : "Junction, not followed", icon: Link2 };
    case "excluded":
      return { text: "Excluded", icon: EyeOff };
    case "notScanned":
      return {
        text:
          status.reason === "onlineOnly"
            ? "Online-only cloud folder, not downloaded"
            : status.reason === "cancelled"
              ? "Not scanned (cancelled)"
              : "Not scanned (safety limit)",
        icon: EyeOff,
      };
  }
}

/** Category tag with the deciding rule's reason on hover. */
function CategoryTag({ c }: { c: Classification }) {
  return <Badge title={c.reason}>{CATEGORY[c.category].label}</Badge>;
}

function CategoryBreakdown({ last }: { last: SavedScan }) {
  if (last.categories.length === 0) {
    return (
      <Note>
        This analysis was saved before Sentinel classified storage. Analyze the drive again to see
        the breakdown.
      </Note>
    );
  }
  const total = last.categories.reduce((s, c) => s + c.bytes, 0);
  // Largest first, but "Not classified" always last so it reads as a remainder.
  const rows = [...last.categories].sort((a, b) =>
    a.category === "unknown" ? 1 : b.category === "unknown" ? -1 : b.bytes - a.bytes,
  );
  // The five largest named categories get a colour; everything else is "Other" in grey.
  const named = rows.filter((c) => c.category !== "unknown").slice(0, SERIES.length);
  const fillOf = new Map(named.map((c, i) => [c.category, SERIES[i] ?? OTHER_SERIES]));
  const parts: Part[] = [
    ...named.map((c) => ({ label: CATEGORY[c.category].label, bytes: c.bytes, fill: fillOf.get(c.category) ?? OTHER_SERIES })),
    {
      label: "Other and not classified",
      bytes: rows.filter((c) => !fillOf.has(c.category)).reduce((s, c) => s + c.bytes, 0),
      fill: OTHER_SERIES,
    },
  ];
  return (
    <div className="space-y-4">
      <SegmentedBar parts={parts} label="Space by category" />
      <ul className="-mx-2 grid gap-x-6 lg:grid-cols-2">
        {rows.map((c) => {
          const pct = percent(c.bytes, total);
          const meta = CATEGORY[c.category];
          const unknown = c.category === "unknown";
          return (
            <li
              key={c.category}
              className="flex items-center gap-3 rounded-control px-2 py-1.5 text-sm transition-colors hover:bg-surface-2"
              title={meta.description}
            >
              <span className={cx("size-2.5 shrink-0 rounded-sm", fillOf.get(c.category) ?? OTHER_SERIES)} aria-hidden />
              <span className={cx("w-40 shrink-0 truncate", unknown ? "text-ink-3" : "font-medium")}>{meta.label}</span>
              <span className="min-w-0 flex-1" aria-hidden>
                <Meter percent={Math.max(pct, 0.5)} tone={unknown ? "neutral" : "accent"} className="!h-1.5" />
              </span>
              <span className="w-20 shrink-0 text-right font-semibold tabular-nums">{formatBytes(c.bytes)}</span>
              <span className="w-12 shrink-0 text-right text-xs text-ink-3 tabular-nums">{pct.toFixed(1)}%</span>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

function changeText(child: DirChild, compared: boolean): string {
  if (!compared || child.status.state !== "complete") return "";
  if (child.previousBytes === null) return "new or was under 1 MB";
  return formatDelta(child.totalBytes - child.previousBytes);
}

function Row({
  child,
  parentTotal,
  parentRule,
  compared,
  onOpen,
}: {
  child: DirChild;
  parentTotal: number;
  /** Rule that classified the folder being listed; children that merely inherit it get no tag. */
  parentRule: string | null;
  compared: boolean;
  onOpen: () => void;
}) {
  const label = statusLabel(child.status);
  const pct = percent(child.totalBytes, parentTotal);
  const openable = child.hasChildren && child.status.state === "complete";
  const content = (
    <>
      <Folder className={cx("size-4 shrink-0", openable ? "text-accent" : "text-ink-3")} aria-hidden />
      <span className="min-w-0 flex-1">
        <span className="flex min-w-0 items-center gap-2">
          <span className="truncate font-medium" title={child.name}>
            {child.name}
          </span>
          {child.classification && child.classification.rule !== parentRule && (
            <CategoryTag c={child.classification} />
          )}
        </span>
        {label ? (
          <span className="mt-0.5 flex items-center gap-1.5 text-xs text-ink-3">
            <label.icon className="size-3.5 shrink-0" aria-hidden />
            {label.text}
          </span>
        ) : (
          <span className="mt-1.5 block" aria-hidden>
            <Meter percent={Math.max(pct, child.totalBytes > 0 ? 0.5 : 0)} className="!h-1.5" />
          </span>
        )}
      </span>
      {/* Links, denied and skipped folders were not measured: show no size rather than "0 bytes". */}
      <span className="w-20 shrink-0 text-right font-semibold tabular-nums">
        {label ? "" : formatBytes(child.totalBytes)}
      </span>
      <span className="w-12 shrink-0 text-right text-xs text-ink-3 tabular-nums">
        {pct >= 0.1 ? `${pct.toFixed(1)}%` : ""}
      </span>
      {compared && (
        <span className="w-32 shrink-0 text-right text-xs text-ink-2 tabular-nums">{changeText(child, compared)}</span>
      )}
      <ChevronRight className={cx("size-4 shrink-0", openable ? "text-ink-3" : "invisible")} aria-hidden />
    </>
  );
  const cls = "flex items-center gap-3 px-2 py-2 text-sm";
  const tip = label
    ? `${child.name}: ${label.text}`
    : `${child.name}: ${formatBytes(child.totalBytes)} in ${countOf(child.fileCount, "file")}`;
  return (
    <li>
      {openable ? (
        <button type="button" onClick={onOpen} title={tip} className={cx(rowButton, cls)}>
          {content}
        </button>
      ) : (
        <div className={cls} title={tip}>
          {content}
        </div>
      )}
    </li>
  );
}

function FolderExplorer({ scanId }: { scanId: number }) {
  // A new object for every click, so a folder that failed to load can be asked for again.
  const [wanted, setWanted] = useState({ node: 0 });
  const [listing, setListing] = useState<DirListing | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [showHistory, setShowHistory] = useState(false);

  useEffect(() => {
    let cancelled = false;
    ipc.scanListing(scanId, wanted.node).then(
      (l) => {
        if (!cancelled) {
          setListing(l);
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
  }, [wanted, scanId]);

  if (!listing) return error ? <ErrorNote message={error} /> : <Loading />;
  const open = (node: number) => setWanted({ node });
  return (
    <div>
      {/* The folder still shown stays usable when another one could not be loaded. */}
      {error && (
        <div className="mb-2">
          <ErrorNote message={error} />
        </div>
      )}
      <nav
        aria-label="Folder path"
        className="mb-2 flex flex-wrap items-center gap-1 rounded-control border border-line bg-surface-2 px-3 py-2 text-sm"
      >
        {listing.crumbs.map((c, i) => {
          const last = i === listing.crumbs.length - 1;
          return (
            <span key={c.id} className="flex max-w-full min-w-0 items-center gap-1">
              {i > 0 && <ChevronRight className="size-3.5 shrink-0 text-ink-3" aria-hidden />}
              {last ? (
                <span className="truncate font-semibold" aria-current="location">
                  {c.name}
                </span>
              ) : (
                <Button variant="link" onClick={() => open(c.id)}>
                  <span className="truncate">{c.name}</span>
                </Button>
              )}
            </span>
          );
        })}
        <span className="ml-auto pl-3 text-ink-2 tabular-nums">
          {formatBytes(listing.totalBytes)}
          {listing.comparedTo && listing.previousTotalBytes !== null && (
            <> ({formatDelta(listing.totalBytes - listing.previousTotalBytes)} since {formatDateTime(listing.comparedTo.finishedAtMs)})</>
          )}
        </span>
      </nav>
      <div className="mb-2">
        <Button
          variant="ghost"
          size="sm"
          icon={History}
          aria-expanded={showHistory}
          onClick={() => setShowHistory((v) => !v)}
        >
          {showHistory ? "Hide history of this folder" : "Show history of this folder"}
        </Button>
        {showHistory && (
          <div className="mt-2">
            <FolderHistory key={`${scanId}:${listing.node}`} scanId={scanId} node={listing.node} />
          </div>
        )}
      </div>
      <Rows>
        {listing.children.map((c) => (
          <Row
            key={c.id}
            child={c}
            parentTotal={listing.totalBytes}
            parentRule={listing.classification?.rule ?? null}
            compared={listing.comparedTo !== null}
            onOpen={() => open(c.id)}
          />
        ))}
        {listing.filesHere > 0 && (
          <li className="flex items-center gap-3 px-2 py-2 text-sm text-ink-3">
            <CornerDownRight className="size-4 shrink-0" aria-hidden />
            <span className="min-w-0 flex-1">
              {count(listing.filesHere)} {listing.filesHere === 1 ? "file" : "files"} directly in this folder
            </span>
            <span className="w-20 shrink-0 text-right tabular-nums">{formatBytes(listing.filesBytes)}</span>
            <span className="w-12 shrink-0" />
            {listing.comparedTo && <span className="w-32 shrink-0" />}
            <span className="size-4 shrink-0" />
          </li>
        )}
        {listing.hiddenChildren > 0 && (
          <li className="px-2 py-2 text-sm text-ink-3">
            {countOf(listing.hiddenChildren, "smaller folder")} ({formatBytes(listing.hiddenBytes)}) not listed
            individually
          </li>
        )}
        {listing.children.length === 0 && listing.filesHere === 0 && (
          <li className="px-2 py-2 text-sm text-ink-3">This folder is empty.</li>
        )}
      </Rows>
    </div>
  );
}

function LargestFiles({ scanId }: { scanId: number }) {
  const [files, setFiles] = useState<LargeFileView[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let cancelled = false;
    ipc.scanLargestFiles(scanId).then(
      (f) => !cancelled && setFiles(f),
      (err: unknown) => !cancelled && setError(describeError(err)),
    );
    return () => {
      cancelled = true;
    };
  }, [scanId]);
  if (error) return <ErrorNote message={error} />;
  if (!files) return <Loading />;
  if (files.length === 0) return <EmptyState icon={File}>No files found.</EmptyState>;
  return (
    <Rows ordered className="text-sm">
      {files.slice(0, 25).map((f) => (
        <li key={f.path} className="flex items-center gap-3 px-2 py-2">
          <File className="size-4 shrink-0 text-ink-3" aria-hidden />
          <PathText path={f.path} className="min-w-0 flex-1" />
          {f.classification && <CategoryTag c={f.classification} />}
          <span className="w-20 shrink-0 text-right font-semibold tabular-nums">{formatBytes(f.bytes)}</span>
        </li>
      ))}
    </Rows>
  );
}

export function ScanResults({ last }: { last: SavedScan }) {
  return (
    <div>
      <ScanSummary last={last} />
      <SectionTabs
        id="storage-results"
        label="Analysis views"
        sections={[
          {
            id: "breakdown",
            label: "Breakdown",
            icon: ChartPie,
            render: () => (
              <Panel title="Space by category" icon={ChartPie} description="Every folder is put in a category by a fixed rule; hover a category for what it holds. Anything Sentinel cannot explain stays Not classified.">
                <CategoryBreakdown last={last} />
              </Panel>
            ),
          },
          {
            id: "folders",
            label: "Folders",
            icon: FolderTree,
            render: () => (
              <Panel title="Largest folders" icon={FolderTree}>
                <FolderExplorer key={last.scanId} scanId={last.scanId} />
              </Panel>
            ),
          },
          {
            id: "files",
            label: "Largest files",
            icon: Files,
            render: () => (
              <Panel title="Largest files" icon={Files}>
                <LargestFiles scanId={last.scanId} />
              </Panel>
            ),
          },
          {
            id: "changes",
            label: "Changes",
            icon: ArrowUpDown,
            render: () => (
              <div className="grid grid-cols-1 items-start gap-4 xl:grid-cols-2">
                <Panel title="What changed most" icon={ArrowUpDown}>
                  <AnomalyPanel scanId={last.scanId} />
                </Panel>
                <Panel title="How it has changed" icon={ChartLine}>
                  <GrowthHistory scanId={last.scanId} />
                </Panel>
              </div>
            ),
          },
          {
            id: "search",
            label: "Searches",
            icon: Search,
            render: () => (
              <div className="space-y-4">
                <Panel
                  title="Ready-made searches"
                  icon={Search}
                  description="One click each, answered from this analysis. They only list what is there; nothing is changed."
                >
                  <ReadyMadeSearches key={last.scanId} scanId={last.scanId} />
                </Panel>
                <Panel title="Folders not changed lately" icon={Clock}>
                  <StaleFolders key={last.scanId} scanId={last.scanId} />
                </Panel>
              </div>
            ),
          },
        ]}
      />
    </div>
  );
}
