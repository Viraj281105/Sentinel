import { open } from "@tauri-apps/plugin-dialog";
import { FileSearch, Puzzle } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import type { Inspection } from "../bindings/Inspection";
import type { PluginSummary } from "../bindings/PluginSummary";
import { PluginApproval } from "../components/PluginApproval";
import { Button, EmptyState, ErrorNote, Loading, Note, PageHeader, Panel, Rows } from "../components/ui";
import { formatDateTime, formatDays } from "../lib/format";
import { describeError, ipc } from "../lib/ipc";
import { RISK } from "../lib/risk";

function PluginCard({
  plugin,
  onChange,
  onError,
}: {
  plugin: PluginSummary;
  onChange: () => void;
  onError: (m: string) => void;
}) {
  const [confirmRemove, setConfirmRemove] = useState(false);
  const run = async (what: () => Promise<unknown>) => {
    try {
      await what();
      onChange();
    } catch (e) {
      onError(describeError(e));
    }
  };
  return (
    <Panel title={plugin.problem ? "Not in use" : plugin.enabled ? "On" : "Off"} icon={Puzzle}>
      <div className="space-y-3 text-sm">
        <div className="flex items-start gap-3">
          <div className="min-w-0 flex-1 wrap-anywhere">
            <h3 className="text-base font-semibold tracking-[-0.01em]">{plugin.name}</h3>
            <p className="mt-0.5 text-xs leading-relaxed text-ink-3">
              by {plugin.author || "unknown"} · version {plugin.version} · approved{" "}
              {plugin.approvedAtMs ? formatDateTime(plugin.approvedAtMs) : "—"} · fingerprint{" "}
              <span className="font-mono">{plugin.sha256.slice(0, 12)}…</span>
            </p>
          </div>
          {!plugin.problem && (
            <Button onClick={() => void run(() => ipc.pluginSetEnabled(plugin.id, !plugin.enabled))}>
              {plugin.enabled ? "Switch off" : "Switch on"}
            </Button>
          )}
          {confirmRemove ? (
            <>
              <Button variant="danger" onClick={() => void run(() => ipc.pluginRemove(plugin.id))}>
                Remove
              </Button>
              <Button onClick={() => setConfirmRemove(false)}>Keep</Button>
            </>
          ) : (
            <Button variant="ghost" onClick={() => setConfirmRemove(true)}>
              Remove…
            </Button>
          )}
        </div>
        {confirmRemove && (
          <Note className="animate-fade">
            Removing a plugin only forgets it. Anything already moved to quarantine stays there and can still be
            restored.
          </Note>
        )}
        {plugin.problem && <ErrorNote message={plugin.problem} />}
        <Rows className="text-ink-2 wrap-anywhere">
          {plugin.providers.map((p) => (
            <li key={p.id} className="py-2">
              <span className="font-medium text-ink">{p.name}</span>:{" "}
              <span className="font-mono text-xs">{p.root ?? "—"}</span> · {RISK[p.risk]} · items unchanged for{" "}
              {formatDays(p.minAgeDays)}
            </li>
          ))}
        </Rows>
      </div>
    </Panel>
  );
}

export function Plugins() {
  const [plugins, setPlugins] = useState<PluginSummary[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [inspection, setInspection] = useState<Inspection | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(() => {
    ipc.pluginsList().then(setPlugins, (e: unknown) => setError(describeError(e)));
  }, []);
  useEffect(load, [load]);

  const choose = async () => {
    setError(null);
    const picked = await open({
      multiple: false,
      title: "Choose a plugin file",
      filters: [{ name: "Sentinel plugin (JSON)", extensions: ["json"] }],
    });
    if (typeof picked !== "string") return;
    setBusy(true);
    try {
      setInspection(await ipc.pluginInspect(picked));
    } catch (e) {
      setInspection(null);
      setError(describeError(e));
    } finally {
      setBusy(false);
    }
  };

  const approve = async () => {
    if (!inspection) return;
    setBusy(true);
    setError(null);
    try {
      await ipc.pluginInstall(inspection.plugin.sha256);
      setInspection(null);
      load();
    } catch (e) {
      setError(describeError(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <PageHeader
        title="Plugins"
        subtitle="Teach Sentinel about another tool's cache folders. A plugin is a data file, never code."
      />
      <div className="space-y-4">
        {error && <ErrorNote message={error} />}
        {inspection ? (
          <Panel title="Review before approving" icon={FileSearch} className="animate-rise">
            <PluginApproval
              inspection={inspection}
              busy={busy}
              onApprove={() => void approve()}
              onCancel={() => setInspection(null)}
            />
          </Panel>
        ) : (
          <Panel
            title="Add a plugin"
            icon={Puzzle}
            description="Choosing a file only reads it and shows what it would do; nothing is installed until you approve it on the next screen. A plugin cannot lower any protection, risk or age limit, and anything it offers still needs your confirmation before it is moved."
          >
            <Button variant="primary" icon={Puzzle} busy={busy} disabled={busy} onClick={() => void choose()}>
              Choose a plugin file…
            </Button>
          </Panel>
        )}
        {plugins === null && !error && <Loading />}
        {plugins?.length === 0 && !inspection && (
          <EmptyState icon={Puzzle}>No plugins are installed. Sentinel works fully without any.</EmptyState>
        )}
        {plugins?.map((p) => (
          <PluginCard key={p.id} plugin={p} onChange={load} onError={setError} />
        ))}
      </div>
    </>
  );
}
