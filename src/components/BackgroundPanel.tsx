import { BellRing } from "lucide-react";
import { useEffect, useState } from "react";
import type { Preferences } from "../bindings/Preferences";
import type { ScanSchedule } from "../bindings/ScanSchedule";
import { describeError, ipc } from "../lib/ipc";
import { ErrorNote, Loading, Note, Panel, Switch } from "./ui";

const FREE_CHOICES = [5, 10, 15, 20, 25];
const GROWTH_CHOICES = [5, 10, 20, 50, 100];
const SELECT = "mt-1 block rounded-control border border-line bg-surface-2 px-3 py-1.5 text-sm text-ink";

/** The offered choices, plus a saved value outside them so it is never hidden. */
function withCurrent(choices: number[], current: number): number[] {
  return current === 0 || choices.includes(current) ? choices : [...choices, current].sort((a, b) => a - b);
}

/** Opt-in alerts and background mode. Everything is off until switched on; each change is applied at once. */
export function BackgroundPanel() {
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

  async function change(next: Preferences) {
    setBusy(true);
    setError(null);
    try {
      setPrefs(await ipc.setPreferences(next));
    } catch (e) {
      // Nothing was changed: show what is really in effect.
      setError(describeError(e));
      try {
        setPrefs(await ipc.preferences());
      } catch {
        // keep what is shown
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <Panel title="Notifications and background" icon={BellRing}>
      {!prefs && !error && <Loading />}
      {prefs && (
        <div className="space-y-4">
          <Switch
            label="Tell me when a drive is low on space"
            detail={`Sentinel checks your fixed drives every 15 minutes while it is running and shows one Windows notification when a drive has less than ${prefs.alertFreePercent}% free. It names only the drive and its free space, and warns again only after the drive has recovered.`}
            checked={prefs.lowSpaceAlerts}
            disabled={busy}
            onChange={(v) => void change({ ...prefs, lowSpaceAlerts: v })}
          />
          {prefs.lowSpaceAlerts && (
            <div className="space-y-3 pl-1">
              <label className="block text-sm text-ink-2">
                <span className="font-medium text-ink">Warn when free space falls below</span>
                <select
                  className={SELECT}
                  value={prefs.alertFreePercent}
                  disabled={busy}
                  onChange={(e) => void change({ ...prefs, alertFreePercent: Number(e.target.value) })}
                >
                  {withCurrent(FREE_CHOICES, prefs.alertFreePercent).map((p) => (
                    <option key={p} value={p}>
                      {p}% of the drive
                    </option>
                  ))}
                </select>
              </label>
              <label className="block text-sm text-ink-2">
                <span className="font-medium text-ink">Also warn when a drive is filling quickly</span>
                <select
                  className={SELECT}
                  value={prefs.alertGrowthGbPerDay ?? 0}
                  disabled={busy}
                  onChange={(e) => {
                    const v = Number(e.target.value);
                    void change({ ...prefs, alertGrowthGbPerDay: v === 0 ? null : v });
                  }}
                >
                  <option value={0}>Off</option>
                  {withCurrent(GROWTH_CHOICES, prefs.alertGrowthGbPerDay ?? 0).map((g) => (
                    <option key={g} value={g}>
                      Using {g} GB a day or more, and full within 3 days
                    </option>
                  ))}
                </select>
              </label>
              <Note fine>
                The fast-filling warning looks at the last 24 hours of free space, needs at least six hours of
                readings, and warns once until the drive settles. It names only the drive and its free space.
              </Note>
            </div>
          )}
          <label className="block text-sm text-ink-2">
            <span className="font-medium text-ink">Refresh the analysis of my drive on its own</span>
            <select
              className={SELECT}
              value={prefs.scanSchedule}
              disabled={busy}
              onChange={(e) => void change({ ...prefs, scanSchedule: e.target.value as ScanSchedule })}
            >
              <option value="off">Never</option>
              <option value="daily">Every day</option>
              <option value="weekly">Every week</option>
            </select>
            <span className="mt-1 block text-xs text-ink-3">
              Only while Sentinel is running, only after you have analysed a drive once, and at low priority so it
              does not slow your work. It never starts while an analysis is running, and waits a day after you
              cancel one. It only reads folder sizes; nothing is changed. This is what lets "What grew" on Overview
              work without you remembering to analyse.
            </span>
          </label>
          <Switch
            label="Keep Sentinel running in the notification area"
            detail="Closing the window hides it instead of quitting, so alerts keep working. Open it again from the tray icon or by starting Sentinel; choose Quit Sentinel from the icon's menu to exit."
            checked={prefs.runInBackground}
            disabled={busy}
            onChange={(v) => void change({ ...prefs, runInBackground: v })}
          />
          <Switch
            label="Start Sentinel when I sign in"
            detail={
              prefs.runInBackground
                ? "Adds one entry for your account to Windows' startup list. Sentinel then starts hidden in the notification area. Turn this off here, or in Windows Settings under Apps, Startup."
                : "Needs the option above, so Sentinel always has a tray icon to open it from."
            }
            checked={prefs.startWithWindows}
            disabled={busy || !prefs.runInBackground}
            onChange={(v) => void change({ ...prefs, startWithWindows: v })}
          />
          <Note fine>All of these are off by default.</Note>
        </div>
      )}
      {error && <ErrorNote message={error} />}
    </Panel>
  );
}
