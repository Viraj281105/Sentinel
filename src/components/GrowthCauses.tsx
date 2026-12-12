import { TrendingUp } from "lucide-react";
import type { Cause } from "../bindings/Cause";
import { formatBytes, formatDate } from "../lib/format";
import { ipc } from "../lib/ipc";
import type { PageId } from "../lib/nav";
import { useCommand } from "../lib/useCommand";
import { Button, Note, Panel } from "./ui";

/** The page that holds the cleanup for a cause. */
function destination(cause: Cause): PageId | null {
  const id = cause.cleanup?.providerId ?? null;
  if (!id) return null;
  return id === "project-artifacts" || id === "cargo-incremental" ? "projects" : "cleanup";
}

function whatItIs(c: Cause): string {
  switch (c.kind.type) {
    case "projectArtifact":
      return `${c.kind.ecosystem} build output of project ${c.kind.project}`;
    case "packageCache":
      return `${c.kind.tool} package cache`;
    case "runtime":
      return `${c.kind.name} runtime`;
    case "containerDisk":
      return `${c.kind.engine} disk`;
    case "other":
      return "a folder Sentinel does not recognise";
  }
}

function CauseRow({ cause, onNavigate }: { cause: Cause; onNavigate: (id: PageId) => void }) {
  const go = destination(cause);
  return (
    <li className="py-2.5">
      <p className="text-sm">
        <span className="font-mono break-all">{cause.path}</span> grew{" "}
        <span className="font-semibold tabular-nums">{formatBytes(cause.bytes)}</span>
        {cause.shareOfGrowth !== null && ` (${Math.round(cause.shareOfGrowth * 100)}% of the growth)`}. It is{" "}
        {whatItIs(cause)}.
      </p>
      <p className="mt-0.5 text-xs text-ink-2">
        {cause.regrowth
          ? `It comes back at about ${formatBytes(cause.regrowth.bytesPerWeek)} a week, from ${cause.regrowth.basis} analyses. `
          : "Not enough history yet to say how fast it comes back. "}
        {cause.rebuild.text}
      </p>
      {go && (
        <Button size="sm" className="mt-1.5" onClick={() => onNavigate(go)}>
          Open where this is cleaned
        </Button>
      )}
    </li>
  );
}

/** What grew since the previous analysis, as the first thing on the Overview. Read-only. */
export function GrowthCauses({ onNavigate }: { onNavigate: (id: PageId) => void }) {
  const state = useCommand(() => ipc.growthCauses(null));
  if (state.status === "loading") return null;
  if (state.status === "error") {
    // With no analysis at all the Storage panel already says what to do.
    return /no analysis/i.test(state.message) ? null : (
      <div className="mb-4">
        <Note>What grew could not be worked out: {state.message}</Note>
      </div>
    );
  }
  const data = state.data;
  if (data.state === "needsHistory") {
    return (
      <div className="mb-4">
        <Panel title="What grew" icon={TrendingUp}>
          <Note>
            Sentinel has analysed this drive once. After the next analysis it can show what grew and why.
          </Note>
        </Panel>
      </div>
    );
  }
  if (data.causes.length === 0) return null;
  return (
    <div className="mb-4">
      <Panel title={`What grew since ${formatDate(data.sinceMs)}`} icon={TrendingUp}>
        <ul className="divide-y divide-line">
          {data.causes.map((c) => (
            <CauseRow key={c.path} cause={c} onNavigate={onNavigate} />
          ))}
        </ul>
        {data.unexplainedBytes > 0 && (
          <p className="mt-2 text-xs text-ink-3">
            {formatBytes(data.unexplainedBytes)} more of the growth is spread over smaller folders and is not
            attributed to anything.
          </p>
        )}
      </Panel>
    </div>
  );
}
