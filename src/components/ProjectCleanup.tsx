import { Archive, Eye } from "lucide-react";
import { useState } from "react";
import type { PreviewResponse } from "../bindings/PreviewResponse";
import { formatBytes } from "../lib/format";
import { describeError, ipc } from "../lib/ipc";
import { PreviewResult } from "./PreviewResult";
import { Button, ErrorNote, Note, Panel } from "./ui";

interface Props {
  /** Paths of the projects that looked inactive in the saved search results. */
  projects: string[];
  /** Their rebuildable space according to the saved results. */
  bytes: number;
}

/** Preview and clean up the rebuildable folders of inactive projects. */
export function ProjectCleanup({ projects, bytes }: Props) {
  const [state, setState] = useState<
    { s: "idle" } | { s: "loading" } | { s: "done"; response: PreviewResponse } | { s: "error"; message: string }
  >({ s: "idle" });

  const run = async () => {
    setState({ s: "loading" });
    try {
      setState({ s: "done", response: await ipc.projectCleanupPreview(projects) });
    } catch (err) {
      setState({ s: "error", message: describeError(err) });
    }
  };

  return (
    <Panel title="Clean up inactive projects" icon={Archive}>
      <div className="flex items-start gap-4">
        <div className="min-w-0 flex-1 space-y-1.5">
          <p className="text-sm">
            {projects.length} {projects.length === 1 ? "project has" : "projects have"} not changed for 90 days and
            hold <span className="text-xl font-semibold tracking-[-0.02em] tabular-nums">{formatBytes(bytes)}</span> in
            rebuildable folders (node_modules, virtual environments, build output).
          </p>
          <Note>
            A preview checks each project again first. Folders Git tracks, projects changed recently and anything
            uncertain are left alone. Moved folders stay restorable for 14 days; the project needs a reinstall or rebuild
            before it runs again.
          </Note>
        </div>
        <Button
          variant="primary"
          icon={Eye}
          busy={state.s === "loading"}
          onClick={() => void run()}
          disabled={state.s === "loading"}
        >
          {state.s === "done" ? "Preview again" : "Preview cleanup"}
        </Button>
      </div>
      {state.s === "error" && (
        <div className="mt-4">
          <ErrorNote message={state.message} />
        </div>
      )}
      {state.s === "done" && (
        <PreviewResult
          key={state.response.operationId}
          response={state.response}
          providerName="Rebuildable folders in inactive projects"
          onRun={(paths) => ipc.projectCleanupRun(projects, paths)}
          onMoved={() => undefined}
        />
      )}
    </Panel>
  );
}
