import { FolderSearch } from "lucide-react";
import { useEffect, useState } from "react";
import type { CacheRoots } from "../bindings/CacheRoots";
import type { CacheRootView } from "../bindings/CacheRootView";
import { describeError, ipc } from "../lib/ipc";
import { Button, ErrorNote, Note, Panel } from "./ui";

/**
 * Package caches that an environment variable has moved. A variable can be set by any program,
 * so each folder is only a suggestion until approved here; approved folders are checked again
 * every time they are used. Renders nothing when there is nothing to show.
 */
export function CacheRootsPanel({ onChanged }: { onChanged?: () => void }) {
  const [roots, setRoots] = useState<CacheRoots | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let cancelled = false;
    ipc.cacheRoots().then(
      (r) => !cancelled && setRoots(r),
      (e: unknown) => !cancelled && setError(describeError(e)),
    );
    return () => {
      cancelled = true;
    };
  }, []);

  async function act(run: () => Promise<CacheRoots>) {
    setBusy(true);
    setError(null);
    try {
      setRoots(await run());
      onChanged?.();
    } catch (e) {
      setError(describeError(e));
    } finally {
      setBusy(false);
    }
  }

  if (!roots && !error) return null;
  if (roots && roots.suggestions.length === 0 && roots.approved.length === 0 && !error) return null;

  const row = (r: CacheRootView, action: React.ReactNode) => (
    <li key={r.path} className="flex items-start justify-between gap-3 py-2">
      <div className="min-w-0">
        <div className="truncate font-mono text-sm" title={r.path}>
          {r.path}
        </div>
        <div className="text-xs text-ink-2">
          {r.kind} cache · {r.source}
        </div>
        {r.problem && <div className="text-xs text-warn">Cannot be used: {r.problem}</div>}
      </div>
      {action}
    </li>
  );

  return (
    <Panel title="Caches in other folders" icon={FolderSearch}>
      <Note>
        A setting on this computer places these package caches outside their usual folder. Sentinel never trusts a
        setting by itself: nothing here is cleaned until you approve that exact folder, and it is checked again every
        time.
      </Note>
      {error && <ErrorNote message={error} />}
      {roots && roots.suggestions.length > 0 && (
        <ul className="divide-y divide-line">
          {roots.suggestions.map((r) =>
            row(
              r,
              <Button disabled={busy || r.problem !== null} onClick={() => act(() => ipc.cacheRootApprove(r.path))}>
                Approve
              </Button>,
            ),
          )}
        </ul>
      )}
      {roots && roots.approved.length > 0 && (
        <>
          <div className="mt-3 text-sm font-medium">Approved</div>
          <ul className="divide-y divide-line">
            {roots.approved.map((r) =>
              row(
                r,
                <Button disabled={busy} onClick={() => act(() => ipc.cacheRootForget(r.path))}>
                  Forget
                </Button>,
              ),
            )}
          </ul>
        </>
      )}
    </Panel>
  );
}
