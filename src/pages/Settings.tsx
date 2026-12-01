import { Lock, Stethoscope } from "lucide-react";
import { AppearancePanel } from "../components/AppearancePanel";
import { BackgroundPanel } from "../components/BackgroundPanel";
import { ErrorNote, Fact, Facts, Loading, PageHeader, Panel, PathText, Rows } from "../components/ui";
import { ipc } from "../lib/ipc";
import { useCommand } from "../lib/useCommand";

export function Settings() {
  const info = useCommand(ipc.appInfo);
  const locations = useCommand(ipc.protectedLocations);
  return (
    <>
      <PageHeader title="Settings" subtitle="Appearance, safety policy and diagnostics." />
      <div className="stagger space-y-4">
        <AppearancePanel />
        <BackgroundPanel />
        <Panel
          title="Protected locations"
          icon={Lock}
          description="Sentinel never modifies these locations or anything inside them. The list is derived from Windows known folders on this machine and cannot be edited."
        >
          {locations.status === "loading" && <Loading />}
          {locations.status === "error" && <ErrorNote message={locations.message} />}
          {locations.status === "ok" && (
            <Rows>
              {locations.data.map((loc) => (
                <li key={loc.path} className="flex items-center gap-3 py-2 text-sm">
                  <Lock className="size-3.5 shrink-0 text-accent" aria-hidden />
                  <PathText path={loc.path} className="flex-1" />
                  <span className="text-ink-2">{loc.reason}</span>
                </li>
              ))}
            </Rows>
          )}
        </Panel>
        <Panel title="Diagnostics" icon={Stethoscope}>
          {info.status === "loading" && <Loading />}
          {info.status === "error" && <ErrorNote message={info.message} />}
          {info.status === "ok" && (
            <Facts>
              <Fact term="Version">
                {info.data.version}
                {info.data.debugBuild && " (debug build)"}
              </Fact>
              <Fact term="Log folder" className="flex">
                <PathText path={info.data.logDir} />
              </Fact>
              {info.data.databasePath ? (
                <Fact term="Database" className="flex">
                  <PathText path={info.data.databasePath} />
                </Fact>
              ) : (
                <Fact term="Database" className="text-warn">
                  Not saved to disk: history is lost when Sentinel closes.
                  {info.data.databaseError && ` (${info.data.databaseError})`}
                </Fact>
              )}
            </Facts>
          )}
        </Panel>
      </div>
    </>
  );
}
