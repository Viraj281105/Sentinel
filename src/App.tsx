import { useCallback, useEffect, useState } from "react";
import { NotImplemented } from "./components/NotImplemented";
import { Sidebar } from "./components/Sidebar";
import { Tour } from "./components/Tour";
import { maybeStartTour, startTour, useTourOpen } from "./lib/tour";
import { PAGES, type PageId } from "./lib/nav";
import { Activity } from "./pages/Activity";
import { Cleanup } from "./pages/Cleanup";
import { Containers } from "./pages/Containers";
import { Dependencies } from "./pages/Dependencies";
import { Overview } from "./pages/Overview";
import { Plugins } from "./pages/Plugins";
import { Projects } from "./pages/Projects";
import { Settings } from "./pages/Settings";
import { Software } from "./pages/Software";
import { Storage } from "./pages/Storage";

function Page({ id, onNavigate }: { id: PageId; onNavigate: (id: PageId) => void }) {
  switch (id) {
    case "overview":
      return <Overview onNavigate={onNavigate} />;
    case "storage":
      return <Storage />;
    case "cleanup":
      return <Cleanup />;
    case "activity":
      return <Activity />;
    case "projects":
      return <Projects />;
    case "containers":
      return <Containers />;
    case "dependencies":
      return <Dependencies />;
    case "software":
      return <Software />;
    case "plugins":
      return <Plugins />;
    case "settings":
      return <Settings />;
    default: {
      const def = PAGES.find((p) => p.id === id);
      return def ? <NotImplemented page={def} /> : null;
    }
  }
}

export default function App() {
  const [page, setPage] = useState<PageId>("overview");
  const touring = useTourOpen();
  const navigate = useCallback((id: PageId) => setPage(id), []);
  useEffect(() => maybeStartTour(), []);
  return (
    <div className="flex h-full">
      <Sidebar current={page} onSelect={setPage} onTour={startTour} />
      {touring && <Tour onNavigate={navigate} />}
      {/* Keyed by page: each page starts at the top and plays its entrance once. */}
      <main key={page} className="min-w-0 flex-1 overflow-y-auto px-8 py-7">
        <div className="page mx-auto max-w-6xl">
          <Page id={page} onNavigate={setPage} />
        </div>
      </main>
    </div>
  );
}
