import { ChartPie, HardDrive, ScanSearch } from "lucide-react";
import { DriveCard } from "../components/DriveCard";
import { FreshnessBanner } from "../components/FreshnessBanner";
import { ScanProgressView, ScanResults } from "../components/ScanResults";
import { Button, EmptyState, ErrorNote, Loading, PageHeader, Panel } from "../components/ui";
import { ipc } from "../lib/ipc";
import { useCommand } from "../lib/useCommand";
import { useScan } from "../lib/useScan";

export function Storage() {
  const drives = useCommand(ipc.listDrives);
  const trends = useCommand(ipc.driveTrends);
  const { state: scan, start, update, cancel } = useScan();
  const busy = !scan.loaded || scan.running !== null;

  return (
    <>
      <PageHeader
        title="Storage"
        subtitle="Analyze a drive to see what is using its space."
        info="Drives are read directly from Windows and figures use Explorer's units. Analysis only reads folder listings; it never opens file contents or changes anything."
      />
      {drives.status === "loading" && <Loading />}
      {drives.status === "error" && <ErrorNote message={drives.message} />}
      {drives.status === "ok" &&
        (drives.data.length === 0 ? (
          <EmptyState icon={HardDrive}>Windows reported no drives.</EmptyState>
        ) : (
          <div className="grid grid-cols-1 gap-3 lg:grid-cols-2 xl:grid-cols-3" data-tour="drives">
            {drives.data.map((d) => (
              <DriveCard
                key={d.root}
                drive={d}
                trend={trends.status === "ok" ? trends.data.find((t) => t.root === d.root) : undefined}
                action={
                  d.status.state === "ready" && (
                    <Button
                      variant={d.isSystem ? "primary" : "secondary"}
                      size="sm"
                      icon={ScanSearch}
                      disabled={busy}
                      onClick={() => void start(d.root)}
                      aria-label={`Analyze ${d.root}`}
                    >
                      Analyze
                    </Button>
                  )
                }
              />
            ))}
          </div>
        ))}

      <div className="mt-5 space-y-4">
        {scan.error && <ErrorNote message={scan.error} />}
        {scan.running && <ScanProgressView run={scan.running} onCancel={(id) => void cancel(id)} />}
        {!scan.running && scan.last && (
          <FreshnessBanner
            scanId={scan.last.scanId}
            finishedAtMs={scan.last.finishedAtMs}
            busy={busy}
            onUpdate={() => void update(scan.last?.root ?? "")}
          />
        )}
        {!scan.running && scan.last && <ScanResults last={scan.last} />}
        {scan.loaded && !scan.running && !scan.last && (
          <Panel title="What is using the space" icon={ChartPie}>
            <EmptyState icon={ScanSearch}>
              Choose Analyze on a drive to see which folders and files use its space. Analysis only
              reads folder listings; it never opens file contents or changes anything.
            </EmptyState>
          </Panel>
        )}
      </div>
    </>
  );
}
