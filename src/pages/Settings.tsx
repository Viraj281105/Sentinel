import { CircleHelp, Hourglass, Info, Lock, MonitorCog, Palette, Scale, Stethoscope } from "lucide-react";
import { AppearancePanel } from "../components/AppearancePanel";
import { BackgroundPanel } from "../components/BackgroundPanel";
import { CleanupSettingsPanel } from "../components/CleanupSettingsPanel";
import {
  Button,
  ErrorNote,
  Fact,
  Facts,
  Loading,
  PageHeader,
  Panel,
  PathText,
  Rows,
  SectionTabs,
} from "../components/ui";
import { startTour } from "../lib/tour";
import { ipc } from "../lib/ipc";
import { useCommand } from "../lib/useCommand";

export function Settings() {
  const info = useCommand(ipc.appInfo);
  const locations = useCommand(ipc.protectedLocations);
  const protectedPanel = (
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
  );
  const about = (
    <div className="space-y-4">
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
      <Panel title="Help" icon={CircleHelp}>
        <Button icon={CircleHelp} onClick={startTour}>
          Take the tour again
        </Button>
      </Panel>
      <Panel title="License" icon={Scale}>
        <p className="text-sm text-ink-2">
          Sentinel is free and open source under the Apache License 2.0. Copyright 2026 Viraj Jadhao. "Sentinel" and its
          logo identify this project; forks must use a different name.
        </p>
      </Panel>
    </div>
  );

  return (
    <>
      <PageHeader title="Settings" subtitle="Appearance, background mode, safety and diagnostics." />
      <SectionTabs
        id="settings"
        label="Settings sections"
        sections={[
          { id: "appearance", label: "Appearance", icon: Palette, render: () => <AppearancePanel /> },
          { id: "background", label: "Background", icon: MonitorCog, render: () => <BackgroundPanel /> },
          { id: "cleanup", label: "Cleanup", icon: Hourglass, render: () => <CleanupSettingsPanel /> },
          { id: "safety", label: "Safety", icon: Lock, render: () => protectedPanel },
          { id: "about", label: "About", icon: Info, render: () => about },
        ]}
      />
    </>
  );
}
