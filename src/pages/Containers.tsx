import { Box, Container, Database, Eye, HardDriveDownload, History, Layers, SquareTerminal } from "lucide-react";
import { useState } from "react";
import { DockerHistory } from "../components/DockerHistory";
import { ReclaimGuide } from "../components/ReclaimGuide";
import type { DockerOverview } from "../bindings/DockerOverview";
import type { PruneCategory } from "../bindings/PruneCategory";
import type { PruneRisk } from "../bindings/PruneRisk";
import type { WslInventory } from "../bindings/WslInventory";
import {
  Badge,
  Button,
  Callout,
  EmptyState,
  ErrorNote,
  Note,
  PageHeader,
  Panel,
  Rows,
  SectionTabs,
  StatStrip,
  StatTile,
  Warning,
  type Tone,
} from "../components/ui";
import { countOf, formatBytes, formatDate } from "../lib/format";
import { describeError, ipc } from "../lib/ipc";

/** Docker prints decimal units (1 GB = 1000 MB), so its figures are shown the same way. */
function decimal(bytes: number): string {
  const units = ["B", "kB", "MB", "GB", "TB"];
  let v = bytes;
  let u = 0;
  while (v >= 1000 && u < units.length - 1) {
    v /= 1000;
    u += 1;
  }
  return `${u === 0 ? v : v.toFixed(v < 10 ? 2 : v < 100 ? 1 : 0)} ${units[u]}`;
}
const approx = (b: number | null) => (b === null ? "—" : `≈ ${decimal(b)}`);

const RISK: Record<PruneRisk, { label: string; tone: Tone }> = {
  low: { label: "Low risk", tone: "accent" },
  medium: { label: "Medium risk", tone: "warn" },
  high: { label: "High risk: can hold data that exists nowhere else", tone: "danger" },
};
const SHOWN = 12;

/** A list row that lights up under the pointer, reaching a little past the panel's text edge. */
const ROW = "-mx-2 flex items-center gap-3 px-2 py-2 transition-colors duration-150 hover:bg-surface-2";
/** The size column at the end of a row. */
const SIZE_COLUMN = "w-24 shrink-0 text-right font-medium tabular-nums";

function PruneCard({ c }: { c: PruneCategory }) {
  const risk = RISK[c.risk];
  return (
    <li className="py-4 last:pb-0">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <h3 className="text-sm font-semibold">{c.title}</h3>
        <Badge tone={risk.tone}>{risk.label}</Badge>
        <span className="ml-auto text-xs text-ink-3 tabular-nums">
          {c.items.length} item{c.items.length === 1 ? "" : "s"}
          {c.itemBytes !== null && ` · listed sizes add up to ${approx(c.itemBytes)}`}
        </span>
      </div>
      <p className="mt-1.5 text-sm tabular-nums">
        {c.dockerReclaimableBytes === null
          ? "Docker gives no reclaimable estimate for this."
          : `Docker's own estimate of what this frees: ${approx(c.dockerReclaimableBytes)}.`}
      </p>
      <Note fine className="mt-1">
        {c.caution}
      </Note>
      {c.items.length > 0 && (
        <details className="mt-2">
          <summary className="cursor-pointer rounded-control text-xs text-ink-2 transition-colors hover:text-ink">
            Show what is affected
          </summary>
          <div className="mt-1.5 animate-fade rounded-control bg-surface-2 px-3 py-1.5">
            <ul className="text-sm">
              {c.items.slice(0, SHOWN).map((i) => (
                <li key={`${i.label}|${i.detail}`} className="flex items-center gap-3 py-0.5">
                  <span className="w-0 flex-1 truncate font-mono text-xs" title={i.label}>
                    {i.label}
                  </span>
                  <span className="w-0 flex-1 truncate text-xs text-ink-3" title={i.detail}>
                    {i.detail}
                  </span>
                  <span className="w-24 shrink-0 text-right tabular-nums">
                    {i.bytes === null ? "" : approx(i.bytes)}
                  </span>
                </li>
              ))}
            </ul>
            {c.items.length > SHOWN && <p className="py-0.5 text-xs text-ink-3">and {c.items.length - SHOWN} more</p>}
          </div>
        </details>
      )}
      <p className="mt-2 text-xs text-ink-3">
        Docker's command:{" "}
        <code className="rounded-[0.35rem] border border-line bg-surface-2 px-1.5 py-0.5 text-ink-2">{c.command}</code>
      </p>
    </li>
  );
}

function PrunePreview({ d }: { d: DockerOverview }) {
  if (!d.prunePreview) return null;
  return (
    <Panel title="What Docker's cleanup commands would remove (preview)" icon={Eye}>
      <Callout tone="warn" className="mb-1">
        This is only a preview built from what Docker reported. Sentinel does not run these commands and has no way to
        undo them: pruned images, cache and volumes are deleted outright, not quarantined. The categories overlap, so
        they are not added into one total. If you decide to clean up, run Docker's command yourself in a terminal.
      </Callout>
      <Rows>
        {d.prunePreview.categories.map((c) => (
          <PruneCard key={c.id} c={c} />
        ))}
      </Rows>
    </Panel>
  );
}

function DockerPanels({ d }: { d: DockerOverview }) {
  if (d.state === "notInstalled") {
    return (
      <Panel title="Docker" icon={Container}>
        <EmptyState>Docker is not installed (no docker.exe found).</EmptyState>
      </Panel>
    );
  }
  if (d.state === "notRunning") {
    return (
      <Panel title="Docker" icon={Container}>
        <EmptyState>
          Docker is installed but its engine is not running, so nothing can be listed. Sentinel does not start Docker for
          you; start Docker Desktop and refresh.
        </EmptyState>
        {d.warnings.map((w) => (
          <Warning key={w} className="mt-2 break-words">
            {w}
          </Warning>
        ))}
      </Panel>
    );
  }
  return <DockerUsage d={d} />;
}

function DockerUsage({ d }: { d: DockerOverview }) {
  return (
    <>
      <Panel
        title={`Docker ${d.serverVersion ?? ""}`.trim()}
        icon={Container}
        description="Sizes are the rounded figures Docker prints, so they are approximate. Sentinel only reads: nothing is pruned, stopped or removed, and volumes can hold databases and other data you cannot recreate."
      >
        <Rows>
          {d.usage.map((u) => (
            <li key={u.kind} className="flex items-center gap-3 py-2 text-sm">
              <span className="w-32 shrink-0 font-medium">{u.kind}</span>
              <span className="w-28 shrink-0 text-xs text-ink-3 tabular-nums">
                {u.total ?? "?"} total · {u.active ?? "?"} active
              </span>
              <span className="w-24 shrink-0 text-right text-base font-semibold tracking-[-0.01em] tabular-nums">
                {approx(u.sizeBytes)}
              </span>
              <span className="min-w-0 flex-1 text-right text-xs text-ink-2 tabular-nums">
                {u.reclaimableBytes !== null && u.reclaimableBytes > 0
                  ? `Docker counts ${approx(u.reclaimableBytes)} as reclaimable`
                  : ""}
              </span>
            </li>
          ))}
        </Rows>
        {d.warnings.map((w) => (
          <Warning key={w} className="mt-2 break-words">
            {w}
          </Warning>
        ))}
      </Panel>
    </>
  );
}

function DockerLists({ d }: { d: DockerOverview }) {
  return (
    <div className="space-y-4">
      <Panel title={`Images (${d.images.length})`} icon={Layers}>
        {d.images.length === 0 ? (
          <Note>No images.</Note>
        ) : (
          <Rows className="text-sm">
            {d.images.map((i) => (
              <li key={`${i.id}|${i.repository}|${i.tag}`} className={ROW}>
                <span className="w-0 flex-1 truncate font-mono text-xs" title={i.id}>
                  {i.dangling ? "<untagged>" : `${i.repository}:${i.tag}`}
                </span>
                <span className="text-right text-xs text-ink-3">
                  {i.created} · {i.containers === 0 ? "no containers" : `${i.containers} container${i.containers === 1 ? "" : "s"}`}
                </span>
                <span className={SIZE_COLUMN}>{approx(i.sizeBytes)}</span>
              </li>
            ))}
          </Rows>
        )}
      </Panel>

      <Panel title={`Containers (${d.containers.length})`} icon={Box}>
        {d.containers.length === 0 ? (
          <Note>No containers.</Note>
        ) : (
          <Rows className="text-sm">
            {d.containers.map((c) => (
              <li key={c.id} className={ROW}>
                <span className="w-0 flex-1 truncate font-medium">{c.name}</span>
                <span className="w-0 flex-1 truncate font-mono text-xs text-ink-2">{c.image}</span>
                {/* A fixed width, so the image names line up from row to row. */}
                <span className="w-44 shrink-0 text-right text-xs text-ink-3">{c.status}</span>
              </li>
            ))}
          </Rows>
        )}
      </Panel>

      <Panel title={`Volumes (${d.volumes.length})`} icon={Database}>
        {d.volumes.length === 0 ? (
          <Note>No volumes.</Note>
        ) : (
          <Rows className="text-sm">
            {d.volumes.map((v) => (
              <li key={v.name} className={ROW}>
                <span className="w-0 flex-1 truncate font-mono text-xs" title={v.name}>
                  {v.name}
                </span>
                <span className="text-right text-xs text-ink-3">
                  {v.composeProject ? `Compose: ${v.composeProject} · ` : ""}
                  {v.links === null ? "" : v.links === 0 ? "no container uses it" : `${v.links} in use`}
                </span>
                <span className={SIZE_COLUMN}>{approx(v.sizeBytes)}</span>
              </li>
            ))}
          </Rows>
        )}
      </Panel>
    </div>
  );
}

function WslPanel({ w }: { w: WslInventory }) {
  return (
    <Panel
      title={`WSL distributions (${w.distros.length})`}
      icon={SquareTerminal}
      description="Read from the registry; Sentinel does not run wsl.exe, so running state is not shown. Each distribution's disk is its whole filesystem and only grows until it is compacted, so Sentinel never offers to delete or shrink one."
    >
      <Note fine className="mb-2">
        Total on disk: {formatBytes(w.totalDiskBytes)}.
      </Note>
      {w.distros.length === 0 ? (
        <Note>No WSL distributions are registered for this user.</Note>
      ) : (
        <Rows className="text-sm">
          {w.distros.map((d) => (
            <li key={d.name} className="py-2">
              <span className="flex items-center gap-3">
                <span className="w-0 flex-1 truncate font-medium">
                  {d.name}
                  {d.isDefault ? " (default)" : ""}
                </span>
                <span className="text-xs text-ink-3">
                  {d.dockerDesktop ? "Docker Desktop · " : ""}WSL {d.version ?? "?"}
                </span>
                <span className={SIZE_COLUMN}>{d.disks.length ? formatBytes(d.diskBytes) : "—"}</span>
              </span>
              {d.disks.map((k) => (
                <span key={k.path} className="mt-0.5 block truncate text-xs text-ink-3" title={k.path}>
                  {k.path} · {formatBytes(k.bytes)}
                  {k.modifiedMs !== null && ` · changed ${formatDate(k.modifiedMs)}`}
                </span>
              ))}
            </li>
          ))}
        </Rows>
      )}
      {w.warnings.map((x) => (
        <Warning key={x} className="mt-2 break-words">
          {x}
        </Warning>
      ))}
    </Panel>
  );
}

export function Containers() {
  const [state, setState] = useState<
    | { s: "idle" }
    | { s: "loading" }
    | { s: "done"; docker: DockerOverview; wsl: WslInventory }
    | { s: "error"; message: string }
  >({ s: "idle" });
  const run = async () => {
    setState({ s: "loading" });
    try {
      const [docker, wsl] = await Promise.all([ipc.dockerOverview(), ipc.wslDistros()]);
      setState({ s: "done", docker, wsl });
    } catch (err) {
      setState({ s: "error", message: describeError(err) });
    }
  };
  const running = state.s === "done" && state.docker.state === "running" ? state.docker : null;
  const sum = (f: (u: DockerOverview["usage"][number]) => number | null) =>
    running?.usage.reduce((t, u) => t + (f(u) ?? 0), 0) ?? 0;
  return (
    <>
      <PageHeader
        title="Containers"
        subtitle="Docker and WSL disk use. Read-only."
        info="Sentinel asks Docker's command-line client a fixed set of read-only questions and reads WSL from the registry. It never starts Docker or changes anything."
        actions={
          <Button
            variant="primary"
            icon={Container}
            busy={state.s === "loading"}
            disabled={state.s === "loading"}
            onClick={() => void run()}
          >
            {state.s === "done" ? "Refresh" : "Inspect"}
          </Button>
        }
      />
      {state.s === "idle" && (
        <EmptyState icon={Container} title="Nothing inspected yet">
          Choose Inspect to read Docker's images, containers and volumes and the size of each WSL disk.
        </EmptyState>
      )}
      {state.s === "error" && <ErrorNote message={state.message} />}
      {state.s === "done" && (
        <>
          <StatStrip>
            <StatTile
              icon={Container}
              label="Docker uses"
              value={running ? approx(sum((u) => u.sizeBytes)) : state.docker.state === "notRunning" ? "Not running" : "Not installed"}
              hint={running ? `${countOf(running.images.length, "image")} · ${countOf(running.volumes.length, "volume")}` : "nothing to list"}
              tone={running ? "accent" : "neutral"}
            />
            <StatTile
              icon={Eye}
              label="Docker calls reclaimable"
              value={running ? approx(sum((u) => u.reclaimableBytes)) : "—"}
              hint="its own estimate; categories overlap"
              tone="warn"
            />
            <StatTile icon={Box} label="Containers" value={running ? running.containers.length : "—"} hint={running ? `${running.containers.filter((c) => c.state === "running").length} running` : undefined} tone="neutral" />
            <StatTile icon={SquareTerminal} label="WSL disks" value={formatBytes(state.wsl.totalDiskBytes)} hint={countOf(state.wsl.distros.length, "distribution")} />
          </StatStrip>
          <SectionTabs
            id="containers"
            label="Container views"
            sections={[
              { id: "docker", label: "Docker", icon: Container, render: () => <DockerPanels d={state.docker} /> },
              ...(running
                ? [
                    { id: "lists", label: "Images & volumes", icon: Layers, render: () => <DockerLists d={running} /> },
                    ...(running.prunePreview
                      ? [{ id: "prune", label: "Cleanup preview", icon: Eye, render: () => <PrunePreview d={running} /> }]
                      : []),
                  ]
                : []),
              { id: "history", label: "History", icon: History, render: () => <DockerHistory /> },
              { id: "reclaim", label: "Get the space back", icon: HardDriveDownload, render: () => <ReclaimGuide /> },
              { id: "wsl", label: "WSL", icon: SquareTerminal, badge: state.wsl.distros.length, render: () => <WslPanel w={state.wsl} /> },
            ]}
          />
        </>
      )}
    </>
  );
}
