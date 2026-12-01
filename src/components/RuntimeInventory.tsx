import { Cpu } from "lucide-react";
import { useState } from "react";
import type { Runtime } from "../bindings/Runtime";
import type { RuntimeInventory as Inventory } from "../bindings/RuntimeInventory";
import { formatBytes, formatDate } from "../lib/format";
import { describeError, ipc } from "../lib/ipc";
import { RUNTIME_NAMES } from "../lib/runtimes";
import { Button, EmptyState, ErrorNote, Note, Panel, Rows, Warning } from "./ui";

const leaf = (path: string) => path.split("\\").filter(Boolean).pop() ?? path;

function Results({ inv, at }: { inv: Inventory; at: number }) {
  const groups = (Object.keys(RUNTIME_NAMES) as Runtime[])
    .map((r) => ({ runtime: r, items: inv.installed.filter((i) => i.runtime === r) }))
    .filter((g) => g.items.length > 0);
  return (
    <div className="mt-4 animate-fade space-y-5 border-t border-line pt-4">
      <Note fine>
        Versions are read from each install's own files or its folder name. Projects are matched only by the version they
        state (<code>engines.node</code>, <code>.python-version</code>, <code>rust-version</code>, ...); a requirement
        Sentinel cannot interpret, such as <code>lts/*</code>, is left out rather than guessed. Compared{" "}
        {inv.projectsRead} project{inv.projectsRead === 1 ? "" : "s"} from your searched folders.
      </Note>
      {groups.length === 0 && <EmptyState icon={Cpu}>No runtimes found in the usual install locations.</EmptyState>}
      {groups.map((g) => (
        <div key={g.runtime}>
          <h3 className="mb-1 text-sm font-semibold">{RUNTIME_NAMES[g.runtime]}</h3>
          <Rows className="text-sm">
            {g.items.map((i) => (
              <li key={i.path} className="py-1.5" title={i.path}>
                <span className="flex items-baseline gap-2">
                  <span className="w-40 shrink-0 truncate font-mono text-xs font-medium">{i.version}</span>
                  <span className="w-0 flex-1 truncate text-xs text-ink-3">
                    {i.label} · {i.installedBy}
                  </span>
                  <span className="w-20 shrink-0 text-right tabular-nums">
                    {i.bytes === null ? "—" : formatBytes(i.bytes)}
                  </span>
                </span>
                {i.usedBy.length > 0 && (
                  <span className="block pl-[10.5rem] text-xs break-words text-accent">
                    Meets {i.usedBy.map((u) => `${leaf(u.project)} (${u.requirement})`).join(", ")}
                  </span>
                )}
              </li>
            ))}
          </Rows>
        </div>
      ))}
      {inv.unmet.length > 0 && (
        <div>
          <h3 className="mb-1 text-sm font-semibold">Requirements no installed version meets</h3>
          <Rows className="text-sm">
            {inv.unmet.map((u) => (
              <li key={`${u.project}|${u.runtime}|${u.source}`} className="py-1.5 break-words text-warn">
                {leaf(u.project)} needs {RUNTIME_NAMES[u.runtime]} {u.requirement}{" "}
                <span className="text-xs text-ink-3">({u.source})</span>
              </li>
            ))}
          </Rows>
        </div>
      )}
      {inv.warnings.map((w) => (
        <Warning key={w}>{w}</Warning>
      ))}
      <Note fine>Inventory only: Sentinel does not uninstall anything. Taken {formatDate(at)}.</Note>
    </div>
  );
}

/** Read-only inventory of installed development runtimes. */
export function RuntimeInventory() {
  const [state, setState] = useState<
    { s: "idle" } | { s: "loading" } | { s: "done"; inv: Inventory; at: number } | { s: "error"; message: string }
  >({ s: "idle" });
  const run = async () => {
    setState({ s: "loading" });
    try {
      const inv = await ipc.runtimeInventory();
      setState({ s: "done", inv, at: Date.now() });
    } catch (err) {
      setState({ s: "error", message: describeError(err) });
    }
  };
  return (
    <Panel title="Installed runtimes" icon={Cpu}>
      <div className="flex items-start gap-4">
        <p className="min-w-0 flex-1 text-sm text-ink-2">
          Which versions of Node.js, Python, Java, .NET, Rust, Go and the Android SDK are installed, how much space each
          takes, and which of your projects they satisfy. Nothing is changed.
        </p>
        <Button icon={Cpu} busy={state.s === "loading"} onClick={() => void run()} disabled={state.s === "loading"}>
          {state.s === "done" ? "Refresh" : "List runtimes"}
        </Button>
      </div>
      {state.s === "error" && (
        <div className="mt-3">
          <ErrorNote message={state.message} />
        </div>
      )}
      {state.s === "done" && <Results inv={state.inv} at={state.at} />}
    </Panel>
  );
}
