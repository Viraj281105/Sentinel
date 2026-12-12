import { Hourglass } from "lucide-react";
import { useEffect, useState } from "react";
import type { Preferences } from "../bindings/Preferences";
import { describeError, ipc } from "../lib/ipc";
import { ErrorNote, Loading, Note, Panel } from "./ui";

/** Idle periods offered; a saved value outside this list is still shown. */
const IDLE_CHOICES = [7, 14, 30, 60, 90, 180, 365];

/** The idle period before a project's build output may be cleaned. Applied to every preview. */
export function CleanupSettingsPanel() {
  const [prefs, setPrefs] = useState<Preferences | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let cancelled = false;
    ipc.preferences().then(
      (p) => !cancelled && setPrefs(p),
      (e: unknown) => !cancelled && setError(describeError(e)),
    );
    return () => {
      cancelled = true;
    };
  }, []);

  async function change(idleDays: number) {
    if (!prefs) return;
    setBusy(true);
    setError(null);
    try {
      setPrefs(await ipc.setPreferences({ ...prefs, idleDays }));
    } catch (e) {
      setError(describeError(e));
    } finally {
      setBusy(false);
    }
  }

  const choices = prefs && !IDLE_CHOICES.includes(prefs.idleDays) ? [...IDLE_CHOICES, prefs.idleDays].sort((a, b) => a - b) : IDLE_CHOICES;

  return (
    <Panel title="Cleanup" icon={Hourglass}>
      {!prefs && !error && <Loading />}
      {prefs && (
        <div className="space-y-3">
          <label className="block text-sm text-ink-2">
            <span className="font-medium text-ink">Build output is cleanable after a project has been idle for</span>
            <select
              className="mt-1 block rounded-control border border-line bg-surface-2 px-3 py-1.5 text-sm text-ink"
              value={prefs.idleDays}
              disabled={busy}
              onChange={(e) => void change(Number(e.target.value))}
            >
              {choices.map((d) => (
                <option key={d} value={d}>
                  {d} days
                </option>
              ))}
            </select>
          </label>
          <Note fine>
            Applies to node_modules, virtual environments and build folders in projects you have searched. Projects
            changed more recently are never offered. Git-tracked folders are always left alone. The default is 90 days.
          </Note>
        </div>
      )}
      {error && <ErrorNote message={error} />}
    </Panel>
  );
}
