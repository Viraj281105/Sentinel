import { Cpu, Layers, PackageX } from "lucide-react";
import { useState } from "react";
import type { DependencyGraph } from "../bindings/DependencyGraph";
import { Button, Card, EmptyState, ErrorNote, Note, PageHeader, Panel, Rows, Warning } from "../components/ui";
import { formatBytes } from "../lib/format";
import { describeError, ipc } from "../lib/ipc";

function Results({ g }: { g: DependencyGraph }) {
  const node = new Map(g.nodes.map((n) => [n.id, n]));
  const unreferenced = new Set(g.unreferencedRuntimes);
  const requiredBy = (runtimeId: string) =>
    g.edges.filter((e) => e.kind === "requires" && e.to === runtimeId).map((e) => ({ e, project: node.get(e.from) }));
  const missing = g.nodes.filter((n) => n.kind === "missingRuntime");
  const installs = g.footprints.filter((f) => node.has(f.runtime));
  const unstated = g.projectsWithoutRequirements.length;

  return (
    <div className="stagger space-y-4">
      <Note fine>
        A project is linked to an install only when a version it states (<code>engines.node</code>,{" "}
        <code>.python-version</code>, <code>rust-version</code>, ...) is met by that install. {unstated}{" "}
        of your projects {unstated === 1 ? "states" : "state"} no runtime version, so Sentinel does not guess which
        install {unstated === 1 ? "it uses" : "they use"}. Artifact sizes are
        rebuildable folders such as <code>node_modules</code>; a project met by several installs is counted under each.
      </Note>

      {installs.length === 0 ? (
        <EmptyState icon={Cpu}>No installed runtimes were found.</EmptyState>
      ) : (
        installs.map((f) => {
          const n = node.get(f.runtime);
          if (!n) return null;
          const users = requiredBy(f.runtime);
          return (
            <Panel key={f.runtime} title={n.label} icon={Cpu}>
              <p className="text-xs break-words text-ink-3" title={n.detail ?? undefined}>
                {n.detail} · install {n.bytes === null ? "size unknown" : formatBytes(n.bytes)}
              </p>
              {users.length > 0 ? (
                <>
                  <Rows className="mt-2 text-sm">
                    {users.map(({ e, project }) => (
                      <li key={e.from} className="flex items-baseline gap-3 py-1.5">
                        <span className="w-0 flex-1 truncate font-medium" title={project?.detail ?? undefined}>
                          {project?.label ?? e.from}
                        </span>
                        <span className="max-w-[60%] text-right text-xs break-words text-ink-2">{e.note}</span>
                      </li>
                    ))}
                  </Rows>
                  <p className="mt-2 border-t border-line pt-3 text-base font-semibold tracking-[-0.01em] tabular-nums">
                    {users.length} project{users.length === 1 ? "" : "s"} · {formatBytes(f.dependentArtifactBytes)} of
                    rebuildable artifacts
                  </p>
                </>
              ) : unreferenced.has(f.runtime) ? (
                <Warning className="mt-2">
                  No stated project requirement needs this version. Projects that state none may still use it.
                </Warning>
              ) : (
                <Note className="mt-2">Sentinel does not read project requirements for this kind of install.</Note>
              )}
            </Panel>
          );
        })
      )}

      {missing.length > 0 && (
        <Panel title="Requested but not installed" icon={PackageX}>
          <Rows className="text-sm">
            {missing.map((m) => (
              <li key={m.id} className="py-1.5 break-words">
                {m.label}
                <span className="text-xs text-ink-2">
                  {" "}
                  — needed by{" "}
                  {g.edges
                    .filter((e) => e.kind === "unmet" && e.to === m.id)
                    .map((e) => node.get(e.from)?.label ?? e.from)
                    .join(", ")}
                </span>
              </li>
            ))}
          </Rows>
        </Panel>
      )}
      <Note fine>Analysis only: nothing is changed.</Note>
    </div>
  );
}

export function Dependencies() {
  const [state, setState] = useState<
    { s: "idle" } | { s: "loading" } | { s: "done"; g: DependencyGraph } | { s: "error"; message: string }
  >({ s: "idle" });
  const run = async () => {
    setState({ s: "loading" });
    try {
      setState({ s: "done", g: await ipc.dependencyGraph() });
    } catch (err) {
      setState({ s: "error", message: describeError(err) });
    }
  };
  return (
    <>
      <PageHeader
        title="Dependencies"
        subtitle="Which of your projects need which installed runtimes, and the disk they account for."
      />
      <Card className="mb-4 flex items-center gap-4 p-5">
        <p className="min-w-0 flex-1 text-sm text-ink-2">
          Uses the folders you searched on the Projects page and the runtimes installed on this computer. Measuring
          install sizes can take a few seconds.
        </p>
        <Button
          variant="primary"
          icon={Layers}
          busy={state.s === "loading"}
          onClick={() => void run()}
          disabled={state.s === "loading"}
        >
          {state.s === "done" ? "Refresh" : "Build graph"}
        </Button>
      </Card>
      {state.s === "error" && <ErrorNote message={state.message} />}
      {state.s === "done" && <Results g={state.g} />}
    </>
  );
}
