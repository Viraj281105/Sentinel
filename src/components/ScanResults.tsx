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
  Spinner,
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
  if (s.accessDenied > 0)
    notes.push(
      `${countOf(s.accessDenied, "folder")} could not be read without administrator rights and ${s.accessDenied === 1 ? "is" : "are"} not counted.`,
    );
  if (s.errors > 0) notes.push(`${countOf(s.errors, "folder")} could not be read because of errors.`);
  const prev = last.previous;
  return (
    <div className="space-y-3">
      <p className="text-xs text-ink-3">Analyzed {formatDateTime(last.finishedAtMs)}</p>
      <p className="text-sm text-ink-2">
        <span className="mr-1.5 text-5xl leading-tight font-semibold tracking-[-0.03em] text-accent tabular-nums [text-shadow:0_0_32px_var(--s-accent-glow)]">
          {formatBytes(s.totalBytes)}
        </span>{" "}
        on disk in {countOf(s.files, "file")} and {countOf(s.dirs, "folder")}, analyzed in{" "}
        {(s.elapsedMs / 1000).toFixed(1)} s.
        {s.linksSkipped > 0 && (
          <span className="text-ink-3">
            {" "}
            {s.linksSkipped === 1
              ? "1 link (junction or symlink) was not followed."
              : `${count(s.linksSkipped)} links (junctions and symlinks) were not followed.`}
          </span>
        )}
      </p>
      {prev && (
        <p className="rounded-control border border-line bg-surface-2 px-3 py-2 text-sm text-ink-2">
          Since the previous analysis on {formatDateTime(prev.finishedAtMs)}:{" "}
          <span className="ml-1 text-lg font-semibold text-ink tabular-nums">
            {formatDelta(s.totalBytes - prev.totalBytes)}
          </span>
        </p>
      )}
      {notes.map((n) => (
        <Warning key={n}>{n}</Warning>
      ))}
    </div>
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
  return (
    <ul className="-mx-2">
      {rows.map((c) => {
        const pct = percent(c.bytes, total);
        const meta = CATEGORY[c.category];
        const unknown = c.category === "unknown";
        return (
          <li
            key={c.category}
            className="flex items-center gap-3 rounded-control px-2 py-2 text-sm transition-colors hover:bg-surface-2"
            title={meta.description}
          >
            <span className={cx("w-44 shrink-0 truncate lg:w-52", unknown ? "text-ink-3" : "font-medium")}>
              {meta.label}
            </span>
            <span className="min-w-0 flex-1" aria-hidden>
              <Meter percent={Math.max(pct, 0.5)} tone={unknown ? "neutral" : "accent"} className="!h-3" />
            </span>
            <span className="w-20 shrink-0 text-right font-semibold tabular-nums">{formatBytes(c.bytes)}</span>
            <span className="w-12 shrink-0 text-right text-xs text-ink-3 tabular-nums">{pct.toFixed(1)}%</span>
          </li>
        );
      })}
    </ul>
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
    <div className="stagger space-y-4">
      <Panel title={`Analysis of ${last.root}`} icon={HardDrive}>
        <ScanSummary last={last} />
      </Panel>
      <Panel
        title="Ready-made searches"
        icon={Search}
        description="One click each, answered from this analysis. They only list what is there; nothing is changed."
      >
        <ReadyMadeSearches key={last.scanId} scanId={last.scanId} />
      </Panel>
      <Panel title="Space by category" icon={ChartPie}>
        <CategoryBreakdown last={last} />
      </Panel>
      {/* Side by side where there is room; the order stays the same. */}
      <div className="grid grid-cols-1 items-start gap-4 xl:grid-cols-2">
        <Panel title="What changed most" icon={ArrowUpDown}>
          <AnomalyPanel scanId={last.scanId} />
        </Panel>
        <Panel title="How it has changed" icon={ChartLine}>
          <GrowthHistory scanId={last.scanId} />
        </Panel>
      </div>
      <Panel title="Largest folders" icon={FolderTree}>
        <FolderExplorer key={last.scanId} scanId={last.scanId} />
      </Panel>
      <Panel title="Folders not changed lately" icon={Clock}>
        <StaleFolders key={last.scanId} scanId={last.scanId} />
      </Panel>
      <Panel title="Largest files" icon={Files}>
        <LargestFiles scanId={last.scanId} />
      </Panel>
    </div>
  );
}
