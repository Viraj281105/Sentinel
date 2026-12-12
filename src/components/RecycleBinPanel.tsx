import { Trash2 } from "lucide-react";
import { useState } from "react";
import type { BinContents } from "../bindings/BinContents";
import { formatBytes } from "../lib/format";
import { describeError, ipc } from "../lib/ipc";
import { useCommand } from "../lib/useCommand";
import { Button, ErrorNote, Note, Panel } from "./ui";

/** What a person types to empty a bin. The backend refuses anything else. */
export const EMPTY_WORD = "EMPTY";

const letter = (root: string) => `${root.slice(0, 1).toUpperCase()}:`;

/** The Recycle Bin of each local drive. It is never part of a plan; emptying needs a typed word. */
export function RecycleBinPanel() {
  const drives = useCommand(ipc.listDrives);
  const [drive, setDrive] = useState<string | null>(null);
  const [contents, setContents] = useState<BinContents | null>(null);
  const [typed, setTyped] = useState("");
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<BinContents | null>(null);
  const [error, setError] = useState<string | null>(null);

  const fixed =
    drives.status === "ok" ? drives.data.filter((d) => d.kind === "fixed") : [];

  async function look(name: string) {
    setDrive(name);
    setContents(null);
    setDone(null);
    setError(null);
    setTyped("");
    try {
      setContents(await ipc.recycleBinStatus(name));
    } catch (e) {
      setError(describeError(e));
    }
  }

  async function empty() {
    if (!drive) return;
    setBusy(true);
    setError(null);
    try {
      setDone(await ipc.recycleBinEmpty(drive, typed));
      setContents(null);
      setTyped("");
    } catch (e) {
      setError(describeError(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Panel title="Recycle Bin" icon={Trash2}>
      <p className="text-sm text-ink-2">
        Files you deleted are kept here until it is emptied. Emptying cannot be
        undone, and Sentinel never does it on its own or as part of a plan.
      </p>
      <div className="mt-2 flex flex-wrap gap-2">
        {fixed.map((d) => (
          <Button
            key={d.root}
            size="sm"
            onClick={() => void look(letter(d.root))}
          >
            Check {letter(d.root)}
          </Button>
        ))}
      </div>
      {error && (
        <div className="mt-3">
          <ErrorNote message={error} />
        </div>
      )}
      {contents && drive && (
        <div className="mt-3 space-y-2 text-sm">
          <p>
            The bin of {drive} holds {contents.items}{" "}
            {contents.items === 1 ? "item" : "items"} (
            {formatBytes(contents.bytes)}).
          </p>
          {contents.items > 0 && (
            <>
              <label className="block text-ink-2">
                Type{" "}
                <span className="font-mono font-semibold text-ink">
                  {EMPTY_WORD}
                </span>{" "}
                to empty it
                <input
                  type="text"
                  value={typed}
                  onChange={(e) => setTyped(e.target.value)}
                  disabled={busy}
                  autoComplete="off"
                  spellCheck={false}
                  className="mt-1 block w-full max-w-xs rounded-control border border-line bg-surface-2 px-3 py-1.5 font-mono text-sm text-ink"
                />
              </label>
              <Button
                variant="warn"
                disabled={busy || typed !== EMPTY_WORD}
                onClick={() => void empty()}
              >
                Empty the bin of {drive}
              </Button>
            </>
          )}
        </div>
      )}
      {done && drive && (
        <div className="mt-3">
          <Note>
            Emptied the bin of {drive}: {done.items}{" "}
            {done.items === 1 ? "item" : "items"} ({formatBytes(done.bytes)}).
            It is recorded in Activity.
          </Note>
        </div>
      )}
    </Panel>
  );
}
