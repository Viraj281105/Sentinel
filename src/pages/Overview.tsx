import { Archive, HardDrive, Layers, ShieldCheck, Sparkles, TrendingDown, TrendingUp } from "lucide-react";
import { useState } from "react";
import type { Drive } from "../bindings/Drive";
import type { DriveHistory } from "../bindings/DriveHistory";
import type { RecoveryPlan } from "../bindings/RecoveryPlan";
import { Ring, TrendChart } from "../components/charts";
import { GrowthCauses } from "../components/GrowthCauses";
import {
  Badge,
  Button,
  Card,
  EmptyState,
  ErrorNote,
  Loading,
  Meter,
  Note,
  PageHeader,
  Panel,
  Select,
  StatStrip,
  StatTile,
  Warning,
} from "../components/ui";
import { formatBytes, formatDate, formatDelta, percent } from "../lib/format";
import { describeError, ipc } from "../lib/ipc";
import type { PageId } from "../lib/nav";
import { useCommand, type CommandState } from "../lib/useCommand";

const letter = (root: string) => root.replace(/\\$/, "");

function SystemDrive({ drives, onNavigate }: { drives: Drive[]; onNavigate: Navigate }) {
  const system = drives.find((d) => d.isSystem);
  const others = drives.filter((d) => !d.isSystem && d.space);
  const space = system?.space;
  const used = space ? percent(space.usedBytes, space.totalBytes) : 0;
  return (
    <div className="space-y-4">
      {system && space ? (
        <div className="flex flex-wrap items-center gap-6">
          <Ring
            percent={used}
            tone={space.lowSpace ? "warn" : "accent"}
            label={`${letter(system.root)} used space`}
            valueText={`${Math.round(used)}% used`}
          >
            <span className="text-3xl font-semibold tracking-[-0.03em] tabular-nums">{Math.round(used)}%</span>
            <span className="text-xs text-ink-3">used</span>
          </Ring>
          <div className="min-w-48 flex-1 space-y-3">
            <p className="text-sm text-ink-2">
              <span className="mr-1.5 text-2xl font-semibold tracking-[-0.02em] text-ink tabular-nums">
                {formatBytes(space.freeBytes)}
              </span>
              free on the Windows drive ({letter(system.root)}) of {formatBytes(space.totalBytes)}.
            </p>
            {others.length > 0 && (
              <ul className="space-y-2.5">
                {others.map((d) => {
                  const s = d.space;
                  if (!s) return null;
                  const u = percent(s.usedBytes, s.totalBytes);
                  return (
                    <li key={d.root} className="text-sm">
                      <span className="mb-1 flex flex-wrap items-center gap-x-2 gap-y-1">
                        <span className="mr-auto min-w-0 truncate font-medium">
                          {letter(d.root)} {d.label}
                        </span>
                        {s.lowSpace && <Badge tone="warn">Low space</Badge>}
                        <span className="text-xs text-ink-2 tabular-nums">
                          {formatBytes(s.freeBytes)} free · {Math.round(u)}% used
                        </span>
                      </span>
                      <Meter percent={u} tone={s.lowSpace ? "warn" : "accent"} className="!h-1.5" />
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        </div>
      ) : (
        <EmptyState icon={HardDrive}>The Windows drive could not be measured.</EmptyState>
      )}
      {drives
        .filter((d) => d.space?.lowSpace)
        .map((d) => (
          <Warning key={d.root}>
            {letter(d.root)} is low on space ({formatBytes(d.space?.freeBytes ?? 0)} free).
          </Warning>
        ))}
      <Button icon={HardDrive} onClick={() => onNavigate("storage")}>
        Analyze a drive
      </Button>
    </div>
  );
}

type Navigate = (page: PageId) => void;

/**
 * What the cleanup types would offer right now, at safe risk only. Measured on request:
 * it reads folders on disk, so it does not run by itself.
 */
function Reclaimable({ onNavigate }: { onNavigate: Navigate }) {
  const [state, setState] = useState<
    { s: "idle" } | { s: "busy" } | { s: "done"; r: RecoveryPlan } | { s: "error"; message: string }
  >({ s: "idle" });
  const quarantine = useCommand(ipc.quarantineContents);

  async function measure() {
    setState({ s: "busy" });
    try {
      // A target no plan can reach, so `availableBytes` is everything eligible. Planning is read-only.
      setState({ s: "done", r: await ipc.planRecovery(Number.MAX_SAFE_INTEGER, "safe") });
    } catch (e) {
      setState({ s: "error", message: describeError(e) });
    }
  }

  const held =
    quarantine.status === "ok"
      ? quarantine.data.operations
          .flatMap((o) => o.entries)
          .filter((e) => e.status.state === "quarantined")
          .reduce((s, e) => s + e.bytes, 0)
      : 0;
  const safe = state.s === "done" ? state.r.considered.filter((c) => c.risk === "safe") : [];

  return (
    <div className="flex h-full flex-col gap-4">
      <div>
        {state.s === "done" ? (
          <div className="animate-pop">
            <p className="text-5xl font-semibold tracking-[-0.03em] text-accent tabular-nums [text-shadow:0_0_32px_var(--s-accent-glow)]">
              {formatBytes(state.r.plan.availableBytes)}
            </p>
            <Note className="mt-1">could be moved to quarantine now, counting safe items only.</Note>
          </div>
        ) : (
          <>
            <p className="text-2xl font-semibold tracking-[-0.02em] text-ink-2">Not measured yet</p>
            <Note className="mt-1">Add up what is safe to remove. This only reads; nothing is moved.</Note>
          </>
        )}
      </div>
      {state.s === "busy" && <Loading label="Looking through the cleanup folders…" />}
      {state.s === "error" && <ErrorNote message={state.message} />}
      {state.s === "done" && (
        <div className="space-y-2">
          <ul className="stagger space-y-2">
            {safe
              .filter((c) => c.eligibleBytes > 0)
              .sort((a, b) => b.eligibleBytes - a.eligibleBytes)
              .slice(0, 5)
              .map((c) => (
                <li key={c.source} className="text-sm">
                  <span className="mb-1 flex gap-3">
                    <span className="min-w-0 flex-1 truncate">{c.name}</span>
                    <span className="tabular-nums">{formatBytes(c.eligibleBytes)}</span>
                  </span>
                  <Meter
                    percent={percent(c.eligibleBytes, state.r.plan.availableBytes)}
                    className="!h-1.5"
                  />
                </li>
              ))}
          </ul>
          {safe.map(
            (c) =>
              c.note && (
                <Note key={c.source} fine>
                  {c.name}: {c.note}
                </Note>
              ),
          )}
        </div>
      )}
      {quarantine.status === "ok" && held > 0 && (
        <p className="flex items-start gap-2 text-sm text-ink-2">
          <Archive className="mt-0.5 size-4 shrink-0 text-ink-3" aria-hidden />
          <span>
            {formatBytes(held)} is held in quarantine. It still takes up disk space until it is deleted, 14 days after it
            was moved.
          </span>
        </p>
      )}
      {quarantine.status === "error" && <ErrorNote message={quarantine.message} />}
      <div className="mt-auto flex flex-wrap gap-2">
        {state.s !== "done" && (
          <Button variant="primary" icon={Sparkles} busy={state.s === "busy"} disabled={state.s === "busy"} onClick={() => void measure()}>
            Check what could be freed
          </Button>
        )}
        <Button variant={state.s === "done" ? "primary" : "secondary"} onClick={() => onNavigate("cleanup")}>
          Open Cleanup
        </Button>
      </div>
    </div>
  );
}

/** Free space over the last 30 days, one drive at a time. */
function FreeSpaceTrend({ drives, history }: { drives: Drive[]; history: CommandState<DriveHistory[]> }) {
  // The current reading is the last point, so the line ends where the figures above stand.
  const [now] = useState(() => Date.now());
  const measured = drives.filter((d) => d.space);
  const [chosen, setChosen] = useState<string | null>(null);
  const drive = measured.find((d) => d.root === chosen) ?? measured.find((d) => d.isSystem) ?? measured[0];

  return (
    <Panel
      title="Free space, last 30 days"
      icon={TrendingUp}
      actions={
        measured.length > 1 &&
        drive && (
          <Select aria-label="Drive shown in the trend" value={drive.root} onChange={(e) => setChosen(e.target.value)}>
            {measured.map((d) => (
              <option key={d.root} value={d.root}>
                {letter(d.root)}
              </option>
            ))}
          </Select>
        )
      }
    >
      {history.status === "loading" && <Loading />}
      {history.status === "error" && <ErrorNote message={history.message} />}
      {history.status === "ok" &&
        (() => {
          const saved = history.data.find((h) => h.root.toLowerCase() === drive?.root.toLowerCase())?.points ?? [];
          // Readings saved before the page opened, then what the drive reports now. A reading
          // taken meanwhile is the same measurement as the latter.
          const earlier = saved.filter((r) => r.takenAtMs < now);
          if (!drive?.space || earlier.length === 0) {
            return (
              <EmptyState icon={TrendingUp}>
                A trend appears once Sentinel has recorded this drive. It records capacity at most once an hour while it
                is open.
              </EmptyState>
            );
          }
          const points = [
            ...earlier.map((r) => ({ x: r.takenAtMs, y: r.freeBytes })),
            { x: now, y: drive.space.freeBytes },
          ];
          return <TrendChart key={drive.root} points={points} label={`Free space on ${letter(drive.root)}`} />;
        })()}
    </Panel>
  );
}

export function Overview({ onNavigate }: { onNavigate: Navigate }) {
  const drives = useCommand(ipc.listDrives);
  const trends = useCommand(ipc.driveTrends);
  const history = useCommand(ipc.driveHistory);
  const locations = useCommand(ipc.protectedLocations);
  const system = drives.status === "ok" ? drives.data.find((d) => d.isSystem) : undefined;
  const trend = trends.status === "ok" ? trends.data.find((t) => t.root === system?.root) : undefined;
  const measured = drives.status === "ok" ? drives.data.filter((d) => d.space) : [];
  const totalFree = measured.reduce((sum, d) => sum + (d.space?.freeBytes ?? 0), 0);
  const low = measured.filter((d) => d.space?.lowSpace).length;

  return (
    <>
      <PageHeader title="Overview" subtitle="What Sentinel knows about this machine so far." />
      <StatStrip>
        <StatTile
          icon={HardDrive}
          tone={system?.space?.lowSpace ? "warn" : "accent"}
          label={system ? `Free on ${letter(system.root)}` : "Windows drive"}
          value={system?.space ? formatBytes(system.space.freeBytes) : "—"}
          hint={system?.space ? `of ${formatBytes(system.space.totalBytes)}` : undefined}
        />
        <StatTile
          icon={trend && trend.freeChangeBytes < 0 ? TrendingDown : TrendingUp}
          tone={trend && trend.freeChangeBytes < 0 ? "warn" : "accent"}
          label="Free space change"
          value={trend ? formatDelta(trend.freeChangeBytes) : "—"}
          hint={trend ? `since ${formatDate(trend.sinceMs)}` : "recorded hourly while open"}
        />
        <StatTile
          icon={Layers}
          tone={low > 0 ? "warn" : "neutral"}
          label="Free on all drives"
          value={formatBytes(totalFree)}
          hint={`${measured.length} measured${low > 0 ? ` · ${low} low on space` : ""}`}
        />
        <StatTile
          icon={ShieldCheck}
          label="Protected locations"
          value={locations.status === "ok" ? locations.data.length : locations.status === "error" ? "—" : "…"}
          hint="never touched"
          info="In addition to built-in rules for Git data, SSH keys, environment files and credential stores. See Settings, Safety."
        />
      </StatStrip>
      {locations.status === "error" && <ErrorNote message={locations.message} />}
      <GrowthCauses onNavigate={onNavigate} />
      <div className="stagger grid gap-4 lg:grid-cols-[1.35fr_1fr]">
        <Panel title="Storage" icon={HardDrive}>
          {drives.status === "loading" && <Loading />}
          {drives.status === "error" && <ErrorNote message={drives.message} />}
          {drives.status === "ok" && <SystemDrive drives={drives.data} onNavigate={onNavigate} />}
        </Panel>
        <Card as="section" className="relative flex flex-col overflow-hidden p-5">
          <span
            className="pointer-events-none absolute -top-24 -right-16 size-64 rounded-full opacity-60"
            style={{ background: "radial-gradient(closest-side, var(--s-glow-a), transparent)" }}
            aria-hidden
          />
          <h2 className="mb-3 flex items-center gap-3 text-sm font-semibold">
            <Sparkles className="size-4 text-accent" aria-hidden />
            Reclaimable space
          </h2>
          <div className="relative flex-1">
            <Reclaimable onNavigate={onNavigate} />
          </div>
        </Card>
      </div>
      <div className="mt-4">
        {drives.status === "ok" && <FreeSpaceTrend drives={drives.data} history={history} />}
      </div>
    </>
  );
}
