import { open } from "@tauri-apps/plugin-dialog";
import {
  Boxes,
  ChevronDown,
  ChevronRight,
  FolderPlus,
  FolderSearch,
  GitBranch,
  RefreshCw,
  Trash2,
} from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import type { ArtifactKind } from "../bindings/ArtifactKind";
import type { Ecosystem } from "../bindings/Ecosystem";
import type { PackageManager } from "../bindings/PackageManager";
import type { Project } from "../bindings/Project";
import type { ProjectSearch } from "../bindings/ProjectSearch";
import { JvmCaches } from "../components/JvmCaches";
import { ProjectCleanup } from "../components/ProjectCleanup";
import { RuntimeInventory } from "../components/RuntimeInventory";
import {
  Badge,
  Button,
  EmptyState,
  ErrorNote,
  IconButton,
  Loading,
  Meter,
  PageHeader,
  Panel,
  PathText,
  rowButton,
  Rows,
  Select,
  Warning,
} from "../components/ui";
import { cx } from "../lib/cx";
import { countOf, formatAge, formatBytes, formatDateTime, percent } from "../lib/format";
import { describeError, ipc } from "../lib/ipc";
import { RUNTIME_NAMES } from "../lib/runtimes";

/** A project counts as inactive when nothing in it changed for this long. */
export const INACTIVE_DAYS = 90;
const INACTIVE_MS = INACTIVE_DAYS * 86_400_000;

const ECOSYSTEM: Record<Ecosystem, string> = {
  node: "Node.js",
  python: "Python",
  rust: "Rust",
  java: "Java",
  dotNet: ".NET",
  go: "Go",
  ruby: "Ruby",
  docker: "Docker",
};

const PM: Record<PackageManager, string> = {
  npm: "npm",
  pnpm: "pnpm",
  yarn: "Yarn",
  bun: "Bun",
  pip: "pip",
  poetry: "Poetry",
  pipenv: "Pipenv",
  uv: "uv",
  cargo: "Cargo",
  maven: "Maven",
  gradle: "Gradle",
  dotNet: "dotnet",
  goModules: "Go modules",
  bundler: "Bundler",
};

const ARTIFACT: Record<ArtifactKind, string> = {
  nodeModules: "node_modules",
  pythonVenv: "Virtual environment",
  pythonToolCache: "Python tool cache",
  cargoTarget: "Cargo build output",
  gradleBuild: "Gradle build output",
  gradleProjectCache: "Gradle project cache",
  dotNetBuild: ".NET build output",
  nextBuild: "Next.js build output",
};

const rebuildable = (p: Project) => p.artifacts.reduce((s, a) => s + (a.bytes ?? 0), 0);
const isInactive = (p: Project, now: number) => p.lastActivityMs !== null && now - p.lastActivityMs > INACTIVE_MS;
const leaf = (path: string) => path.split("\\").filter(Boolean).pop() ?? path;

type Sort = "rebuildable" | "activity" | "name";

/** `largest` is the biggest rebuildable size in the list; the bar is drawn relative to it. */
function ProjectRow({ p, now, largest }: { p: Project; now: number; largest: number }) {
  const [open, setOpen] = useState(false);
  const inactive = isInactive(p, now);
  const rb = rebuildable(p);
  const Chevron = open ? ChevronDown : ChevronRight;
  return (
    <li className="py-1.5">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        className={cx(rowButton, "flex items-start gap-3 px-2 py-1.5 text-sm")}
      >
        <Chevron className="mt-0.5 size-4 shrink-0 text-ink-3" aria-hidden />
        <span className="min-w-0 flex-1">
          <span className="flex flex-wrap items-center gap-1.5">
            <span className="min-w-0 font-medium break-words">{p.name}</span>
            {p.ecosystems.map((e) => (
              <Badge key={e}>{ECOSYSTEM[e]}</Badge>
            ))}
            {p.git && <GitBranch className="size-3.5 text-ink-3" aria-label="Git repository" />}
          </span>
          <PathText path={p.path} className="mt-0.5 block text-ink-3" />
        </span>
        <span className="flex w-32 shrink-0 flex-col items-end gap-1 text-right text-xs text-ink-2">
          {p.lastActivityMs === null ? "activity unknown" : `changed ${formatAge(p.lastActivityMs, now)}`}
          {inactive && <Badge tone="warn">· inactive</Badge>}
        </span>
        <span
          className="flex w-24 shrink-0 flex-col items-end gap-1.5 font-semibold tabular-nums"
          title="Space in folders the project's tools can rebuild"
        >
          {rb > 0 ? formatBytes(rb) : "—"}
          {rb > 0 && <Meter percent={percent(rb, largest)} className="!h-1" />}
        </span>
        <span className="w-18 shrink-0 text-right text-xs text-ink-3 tabular-nums" title="Whole project folder">
          {p.totalBytes === null ? "" : formatBytes(p.totalBytes)}
        </span>
      </button>
      {open && (
        <div className="mt-2 mb-1 ml-9 grid animate-fade gap-4 rounded-control bg-surface-2 p-3 text-sm md:grid-cols-2">
          <div className="min-w-0 break-words">
            <p className="text-xs text-ink-3">Package managers</p>
            <p>{p.packageManagers.length ? p.packageManagers.map((m) => PM[m]).join(", ") : "None identified"}</p>
            <p className="mt-2 text-xs text-ink-3">Runtime requirements</p>
            {p.runtimes.length ? (
              <ul>
                {p.runtimes.map((r) => (
                  <li key={`${r.source}-${r.version}`}>
                    {RUNTIME_NAMES[r.runtime]} {r.version} <span className="text-xs text-ink-3">({r.source})</span>
                  </li>
                ))}
              </ul>
            ) : (
              <p>None declared</p>
            )}
          </div>
          <div className="min-w-0 break-words">
            <p className="text-xs text-ink-3">Rebuildable folders</p>
            {p.artifacts.length ? (
              <ul className="space-y-1">
                {p.artifacts.map((a) => (
                  <li key={a.path} title={a.path}>
                    {ARTIFACT[a.kind]} <span className="font-mono text-xs">{leaf(a.path)}</span>:{" "}
                    <span className="font-medium tabular-nums">
                      {a.bytes === null ? "not measured" : formatBytes(a.bytes)}
                    </span>
                    <span className="block text-xs text-ink-3">{a.restoredBy}</span>
                  </li>
                ))}
              </ul>
            ) : (
              <p>None found</p>
            )}
            {p.warnings.map((w) => (
              <Warning key={w} className="mt-2">
                {w}
              </Warning>
            ))}
          </div>
        </div>
      )}
    </li>
  );
}

export function Projects() {
  const [searches, setSearches] = useState<ProjectSearch[] | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [sort, setSort] = useState<Sort>("rebuildable");
  const [now] = useState(() => Date.now());

  useEffect(() => {
    let cancelled = false;
    ipc.projectSearches().then(
      (s) => !cancelled && setSearches(s),
      (err: unknown) => !cancelled && setError(describeError(err)),
    );
    return () => {
      cancelled = true;
    };
  }, []);

  const run = async (root: string) => {
    setBusy(root);
    setError(null);
    try {
      const s = await ipc.findProjects(root);
      setSearches((prev) => [
        ...(prev ?? []).filter((x) => x.root.toLowerCase() !== s.root.toLowerCase()),
        s,
      ]);
    } catch (err) {
      setError(describeError(err));
    } finally {
      setBusy(null);
    }
  };

  const addFolder = async () => {
    const picked = await open({ directory: true, multiple: false, title: "Choose a folder to search for projects" });
    if (typeof picked === "string") await run(picked);
  };

  const remove = async (root: string) => {
    try {
      await ipc.removeProjectSearch(root);
      setSearches((prev) => (prev ?? []).filter((x) => x.root !== root));
    } catch (err) {
      setError(describeError(err));
    }
  };

  const projects = useMemo(() => {
    const seen = new Map<string, Project>();
    for (const s of searches ?? []) for (const p of s.detection.projects) seen.set(p.path.toLowerCase(), p);
    const list = [...seen.values()];
    const by: Record<Sort, (a: Project, b: Project) => number> = {
      rebuildable: (a, b) => rebuildable(b) - rebuildable(a),
      activity: (a, b) => (a.lastActivityMs ?? 0) - (b.lastActivityMs ?? 0),
      name: (a, b) => a.name.localeCompare(b.name),
    };
    return list.sort(by[sort]);
  }, [searches, sort]);

  const totalRebuildable = projects.reduce((s, p) => s + rebuildable(p), 0);
  const largestRebuildable = projects.reduce((max, p) => Math.max(max, rebuildable(p)), 0);
  const inactive = projects.filter((p) => isInactive(p, now));
  const inactiveRebuildable = inactive.reduce((s, p) => s + rebuildable(p), 0);

  return (
    <>
      <PageHeader
        title="Projects"
        subtitle="Development projects in folders you choose, and the space their rebuildable folders use."
      />
      <div className="space-y-4">
        <Panel title="Folders searched" icon={FolderSearch}>
          {searches === null && !error && <Loading />}
          {searches?.length === 0 && (
            <div className="mb-3">
              <EmptyState>
                Choose a folder where you keep code. Sentinel reads project files there; it never runs install scripts,
                builds or Git commands.
              </EmptyState>
            </div>
          )}
          <Rows className="mb-3 text-sm">
            {searches?.map((s) => (
              <li key={s.root} className="flex items-center gap-2 py-2">
                <span className="min-w-0 flex-1">
                  <PathText path={s.root} className="block" />
                  <span className="block text-xs text-ink-3">
                    {countOf(s.detection.projects.length, "project")} · searched {formatDateTime(s.searchedAtMs)}
                    {s.detection.truncated && " · stopped at a safety limit, some projects may be missing"}
                  </span>
                </span>
                <IconButton
                  label={`Search ${s.root} again`}
                  icon={RefreshCw}
                  busy={busy === s.root}
                  onClick={() => void run(s.root)}
                  disabled={busy !== null}
                />
                <IconButton
                  label={`Stop tracking ${s.root}`}
                  icon={Trash2}
                  onClick={() => void remove(s.root)}
                  disabled={busy !== null}
                />
              </li>
            ))}
          </Rows>
          <Button
            variant="primary"
            icon={FolderPlus}
            busy={busy !== null && !searches?.some((s) => s.root === busy)}
            onClick={() => void addFolder()}
            disabled={busy !== null}
          >
            Add folder…
          </Button>
          {error && (
            <div className="mt-3">
              <ErrorNote message={error} />
            </div>
          )}
        </Panel>

        {inactiveRebuildable > 0 && (
          <ProjectCleanup
            projects={inactive.filter((p) => rebuildable(p) > 0).map((p) => p.path)}
            bytes={inactiveRebuildable}
          />
        )}

        {projects.length > 0 && (
          <Panel title={countOf(projects.length, "project")} icon={Boxes}>
            <p className="mb-4 text-sm text-ink-2">
              <span className="mr-1.5 text-3xl font-semibold tracking-[-0.02em] text-ink tabular-nums">
                {formatBytes(totalRebuildable)}
              </span>{" "}
              in folders the projects' own tools can rebuild.{" "}
              {inactive.length > 0 && (
                <>
                  <span className="font-semibold text-ink tabular-nums">{formatBytes(inactiveRebuildable)}</span> of that
                  belongs to {inactive.length} {inactive.length === 1 ? "project" : "projects"} unchanged for more than{" "}
                  {INACTIVE_DAYS} days.
                </>
              )}
            </p>
            <label className="mb-2 flex items-center gap-2 text-sm text-ink-2">
              Sort by
              <Select value={sort} onChange={(e) => setSort(e.target.value as Sort)}>
                <option value="rebuildable">Rebuildable space</option>
                <option value="activity">Least recently changed</option>
                <option value="name">Name</option>
              </Select>
            </label>
            <Rows>
              {projects.map((p) => (
                <ProjectRow key={p.path} p={p} now={now} largest={largestRebuildable} />
              ))}
            </Rows>
          </Panel>
        )}
        <RuntimeInventory />
        <JvmCaches />
      </div>
    </>
  );
}
