import { HardDriveDownload } from "lucide-react";
import { useState } from "react";
import type { ReclaimGuide as Guide } from "../bindings/ReclaimGuide";
import type { RemeasureResult } from "../bindings/RemeasureResult";
import { formatBytes } from "../lib/format";
import { describeError, ipc } from "../lib/ipc";
import { useCommand } from "../lib/useCommand";
import { Badge, Button, EmptyState, ErrorNote, Loading, Note, Panel, Warning } from "./ui";

/**
 * Steps for getting disk space back from Docker and WSL. Pruning frees space inside a virtual
 * disk but the file on the drive stays the same size until it is compacted. Sentinel shows each
 * command and runs none of them; "I ran it" measures the real result.
 */
export function ReclaimGuide() {
  const guide = useCommand(ipc.reclaimGuide);
  return (
    <Panel title="Get the space back" icon={HardDriveDownload}>
      {guide.status === "loading" && <Loading />}
      {guide.status === "error" && <ErrorNote message={guide.message} />}
      {guide.status === "ok" && <Body guide={guide.data} />}
    </Panel>
  );
}

function Body({ guide }: { guide: Guide }) {
  const [copied, setCopied] = useState<string | null>(null);
  const [ran, setRan] = useState<Set<string>>(new Set());
  const [result, setResult] = useState<RemeasureResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const before = guide.disks.reduce((sum, d) => sum + d.bytes, 0);

  if (guide.reason) {
    return <EmptyState title="Nothing to shrink">{guide.reason}</EmptyState>;
  }

  async function copy(command: string) {
    try {
      await navigator.clipboard.writeText(command);
      setCopied(command);
    } catch {
      setError("The command could not be copied. Select it and copy it by hand.");
    }
  }

  async function measure() {
    setBusy(true);
    setError(null);
    try {
      setResult(await ipc.reclaimRemeasure(before, [...ran]));
    } catch (e) {
      setError(describeError(e));
    } finally {
      setBusy(false);
    }
  }

  function toggle(title: string) {
    setRan((prev) => {
      const next = new Set(prev);
      if (next.has(title)) next.delete(title);
      else next.add(title);
      return next;
    });
  }

  return (
    <div className="space-y-4">
      <Note>
        Removing things inside Docker or a distribution frees space inside its virtual disk. The disk file on your
        drive keeps its size until it is compacted, which is why a prune can seem to free nothing. Sentinel only
        shows the steps; you run them yourself, in order.
      </Note>
      {guide.warnings.map((w) => (
        <Warning key={w}>{w}</Warning>
      ))}
      {guide.expectedGainBytes !== null && (
        <p className="text-sm">
          If every step works, the disk files could shrink by about{" "}
          <span className="font-semibold">{formatBytes(guide.expectedGainBytes)}</span>. This is an estimate from
          Docker's own figures.
        </p>
      )}
      <ol className="space-y-3">
        {guide.steps.map((s, i) => (
          <li key={s.title + s.command} className="rounded-control border border-line p-3">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-sm font-semibold">
                {i + 1}. {s.title}
              </span>
              {s.needsAdmin && <Badge tone="warn">Needs administrator</Badge>}
              {s.stopsRunningDistros && <Badge tone="warn">Stops running distributions</Badge>}
            </div>
            <p className="mt-1 text-sm text-ink-2">{s.why}</p>
            {s.command && (
              <div className="mt-2 flex items-center gap-2">
                <code className="min-w-0 flex-1 rounded-control bg-surface-2 px-2 py-1 font-mono text-xs break-all select-all">
                  {s.command}
                </code>
                <Button size="sm" onClick={() => void copy(s.command)}>
                  {copied === s.command ? "Copied" : "Copy"}
                </Button>
              </div>
            )}
            <p className="mt-2 text-xs text-ink-3">What could go wrong: {s.risk}</p>
            {s.command && (
              <label className="mt-2 flex items-center gap-2 text-sm">
                <input type="checkbox" checked={ran.has(s.title)} onChange={() => toggle(s.title)} />I ran this step
              </label>
            )}
          </li>
        ))}
      </ol>
      <div className="flex flex-wrap items-center gap-3">
        <Button variant="primary" onClick={() => void measure()} disabled={busy}>
          I ran it: measure now
        </Button>
        <span className="text-sm text-ink-2">Disk files before: {formatBytes(before)}</span>
      </div>
      {error && <ErrorNote message={error} />}
      {result && (
        <p role="status" className="text-sm">
          {result.gainedBytes === 0
            ? `The disk files are the same size as before (${formatBytes(result.afterBytes)}), so nothing has been returned to your drive yet.`
            : `The disk files went from ${formatBytes(result.beforeBytes)} to ${formatBytes(result.afterBytes)}: ${formatBytes(result.gainedBytes)} returned to your drive.`}
        </p>
      )}
    </div>
  );
}
