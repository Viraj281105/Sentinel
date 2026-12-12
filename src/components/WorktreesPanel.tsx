import { GitBranch } from "lucide-react";
import { useState } from "react";
import type { RepoWorktrees } from "../bindings/RepoWorktrees";
import { formatDate } from "../lib/format";
import { describeError, ipc } from "../lib/ipc";
import { Button, EmptyState, ErrorNote, Loading, Note, Panel } from "./ui";

/**
 * Linked Git worktrees nobody has touched for a while whose work is safe in Git. Sentinel only
 * looks (it runs Git read-only) and shows the command; it never removes a worktree.
 */
export function WorktreesPanel() {
  const [found, setFound] = useState<RepoWorktrees[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState<string | null>(null);

  async function look() {
    setBusy(true);
    setError(null);
    try {
      setFound(await ipc.staleGitWorktrees());
    } catch (e) {
      setError(describeError(e));
    } finally {
      setBusy(false);
    }
  }

  async function copy(command: string) {
    try {
      await navigator.clipboard.writeText(command);
      setCopied(command);
    } catch {
      setError("The command could not be copied. Select it and copy it by hand.");
    }
  }

  return (
    <Panel
      title="Old Git worktrees"
      icon={GitBranch}
      actions={
        <Button onClick={() => void look()} disabled={busy}>
          {found ? "Look again" : "Look for old worktrees"}
        </Button>
      }
    >
      <Note fine>
        Looks at linked worktrees (made with git worktree add) in the projects you have searched. One is listed
        only if it has no uncommitted or untracked files, its work is merged or on a remote, and nothing has
        touched it for your idle period. Sentinel removes nothing here: run the command yourself.
      </Note>
      {busy && <Loading />}
      {error && <ErrorNote message={error} />}
      {found && found.length === 0 && !busy && (
        <EmptyState title="No old worktrees">None of your projects has a worktree that is safe to remove.</EmptyState>
      )}
      {found && found.length > 0 && (
        <ul className="mt-3 divide-y divide-line">
          {found.map((r) => (
            <li key={r.project} className="py-3">
              <p className="font-mono text-sm break-all">{r.project}</p>
              {r.problem && <ErrorNote message={`Git could not read this project: ${r.problem}`} />}
              {r.worktrees.map((w) => (
                <div key={w.path} className="mt-2 text-sm">
                  <p>
                    <span className="font-mono break-all">{w.path}</span>
                    <span className="text-ink-2"> · last touched {formatDate(w.lastActivityMs)} · {w.reason}</span>
                  </p>
                  <div className="mt-1 flex items-center gap-2">
                    <code className="min-w-0 flex-1 rounded-control bg-surface-2 px-2 py-1 font-mono text-xs break-all select-all">
                      {w.removalCommand}
                    </code>
                    <Button size="sm" onClick={() => void copy(w.removalCommand)}>
                      {copied === w.removalCommand ? "Copied" : "Copy"}
                    </Button>
                  </div>
                </div>
              ))}
            </li>
          ))}
        </ul>
      )}
    </Panel>
  );
}
