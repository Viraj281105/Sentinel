import { History } from "lucide-react";
import type { DockerPoint } from "../bindings/DockerPoint";
import { formatBytes } from "../lib/format";
import { ipc } from "../lib/ipc";
import { useCommand } from "../lib/useCommand";
import { TrendChart } from "./charts";
import { EmptyState, ErrorNote, Loading, Note, Panel } from "./ui";

/** What Docker has used inside its disk: the parts that were reported, added up. */
function usedInside(p: DockerPoint): number | null {
  const parts = [p.imagesBytes, p.containersBytes, p.volumesBytes, p.buildCacheBytes];
  if (parts.some((b) => b === null)) return null;
  return parts.reduce<number>((sum, b) => sum + (b ?? 0), 0);
}

/** How Docker's disk use changed, and the gap between the disk file and what is inside it. */
export function DockerHistory() {
  const history = useCommand(() => ipc.dockerHistory(90));
  return (
    <Panel title="Docker over time" icon={History}>
      {history.status === "loading" && <Loading />}
      {history.status === "error" && <ErrorNote message={history.message} />}
      {history.status === "ok" && <Body points={history.data} />}
    </Panel>
  );
}

function Body({ points }: { points: DockerPoint[] }) {
  const last = points[points.length - 1];
  if (!last) {
    return (
      <EmptyState title="No history yet">
        Sentinel saves a point at most once an hour while Docker is running and you open this page. Come back after a
        few visits.
      </EmptyState>
    );
  }
  const used = usedInside(last);
  const gap = used !== null && last.diskBytes > 0 ? Math.max(0, last.diskBytes - used) : null;
  const disk = points.filter((p) => p.diskBytes > 0).map((p) => ({ x: p.atMs, y: p.diskBytes }));
  const inside = points.flatMap((p) => {
    const u = usedInside(p);
    return u === null ? [] : [{ x: p.atMs, y: u }];
  });
  return (
    <div className="space-y-4">
      {gap !== null && (
        <p className="text-sm">
          Docker's disk file is {formatBytes(last.diskBytes)} and about {formatBytes(used ?? 0)} of it is in use. The
          other <span className="font-semibold">{formatBytes(gap)}</span> is space a prune cannot give back to your
          drive without compacting the file.
        </p>
      )}
      {gap === null && <Note>The size inside Docker was not reported at the latest point, so there is no gap to show.</Note>}
      {disk.length >= 2 ? <TrendChart points={disk} label="Docker disk file size" /> : <Note fine>The disk file chart needs two points.</Note>}
      {inside.length >= 2 && <TrendChart points={inside} label="Used inside Docker" />}
      {last.topImages.length > 0 && (
        <div>
          <h3 className="text-sm font-semibold">Largest images at the latest point</h3>
          <ul className="mt-1 text-sm text-ink-2">
            {last.topImages.map((i) => (
              <li key={i.name}>
                <span className="font-mono">{i.name}</span> · {formatBytes(i.bytes)}
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
