import { AppWindow, SearchX, Store } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import type { InstalledSoftware } from "../bindings/InstalledSoftware";
import type { Scope } from "../bindings/Scope";
import type { SoftwareInventory } from "../bindings/SoftwareInventory";
import type { StoreApp } from "../bindings/StoreApp";
import {
  Badge,
  Checkbox,
  EmptyState,
  ErrorNote,
  Loading,
  Note,
  PageHeader,
  Panel,
  Rows,
  Select,
  TextInput,
  Warning,
} from "../components/ui";
import { countOf, formatBytes } from "../lib/format";
import { describeError, ipc } from "../lib/ipc";

type Sort = "name" | "size" | "date";

const SCOPE: Record<Scope, string> = {
  machine: "All users",
  machine32: "All users (32-bit)",
  user: "Current user",
};

const SORTS: Record<Sort, (a: InstalledSoftware, b: InstalledSoftware) => number> = {
  name: () => 0, // the backend order is alphabetical and the sort is stable
  size: (a, b) => (b.reportedBytes ?? -1) - (a.reportedBytes ?? -1),
  date: (a, b) => (b.installDate ?? "").localeCompare(a.installDate ?? ""),
};

/** A list row that lights up under the pointer, reaching a little past the panel's text edge. */
const ROW = "-mx-2 flex items-center gap-3 px-2 py-2 text-sm transition-colors duration-150 hover:bg-surface-2";

function Row({ s }: { s: InstalledSoftware }) {
  return (
    <li className={ROW} title={s.installLocation ?? undefined}>
      <div className="w-0 flex-1">
        <p className="truncate font-medium">{s.name}</p>
        <p className="truncate text-xs text-ink-3">
          {[s.publisher, s.version, SCOPE[s.scope], s.msi ? "Windows Installer" : null].filter(Boolean).join(" · ")}
        </p>
      </div>
      <span className="w-24 shrink-0 text-xs text-ink-3 tabular-nums">{s.installDate ?? ""}</span>
      <span
        className={
          s.reportedBytes === null
            ? "w-24 shrink-0 text-right text-ink-3"
            : "w-24 shrink-0 text-right font-medium tabular-nums"
        }
      >
        {s.reportedBytes === null ? "—" : formatBytes(s.reportedBytes)}
      </span>
    </li>
  );
}

function StoreSection({ apps, skipped }: { apps: StoreApp[]; skipped: number }) {
  const [all, setAll] = useState(false);
  const shown = apps.filter((a) => all || a.kind === "app");
  const hidden = apps.length - apps.filter((a) => a.kind === "app").length;
  return (
    <Panel title={`Microsoft Store apps (${apps.filter((a) => a.kind === "app").length})`} icon={Store}>
      <Note fine className="mb-3">
        Packages registered for your Windows account. Windows gives no publisher or size for these.{" "}
        {skipped === 1
          ? "1 language pack, older version or unreadable entry was left out."
          : `${skipped} language packs, older versions and unreadable entries were left out.`}
      </Note>
      <div className="mb-2">
        <Checkbox
          label={<>Include frameworks and Windows system packages ({hidden})</>}
          checked={all}
          onChange={setAll}
        />
      </div>
      <Rows>
        {shown.map((a) => (
          <li key={`${a.identity}|${a.architecture}`} className={ROW} title={a.rootFolder ?? undefined}>
            <div className="w-0 flex-1">
              <p className="truncate font-medium">{a.name}</p>
              <p className="truncate text-xs text-ink-3">
                {a.identity} · {a.version} · {a.architecture}
              </p>
            </div>
            {a.kind !== "app" && <Badge>{a.kind === "framework" ? "Framework" : "System"}</Badge>}
          </li>
        ))}
      </Rows>
    </Panel>
  );
}

export function Software() {
  const [state, setState] = useState<
    { s: "loading" } | { s: "done"; inv: SoftwareInventory } | { s: "error"; message: string }
  >({ s: "loading" });
  const [query, setQuery] = useState("");
  const [sort, setSort] = useState<Sort>("name");

  useEffect(() => {
    let live = true;
    ipc
      .softwareInventory()
      .then((inv) => live && setState({ s: "done", inv }))
      .catch((err) => live && setState({ s: "error", message: describeError(err) }));
    return () => {
      live = false;
    };
  }, []);

  const shown = useMemo(() => {
    if (state.s !== "done") return [];
    const q = query.trim().toLowerCase();
    return state.inv.software
      .filter((s) => !q || `${s.name} ${s.publisher ?? ""}`.toLowerCase().includes(q))
      .sort(SORTS[sort]);
  }, [state, query, sort]);

  return (
    <>
      <PageHeader
        title="Software"
        subtitle="Installed applications from the Windows uninstall registry and the Microsoft Store package list. Read-only: Sentinel does not uninstall anything."
      />
      {state.s === "loading" && <Loading />}
      {state.s === "error" && <ErrorNote message={state.message} />}
      {state.s === "done" && (
        <div className="space-y-4">
          <Panel title={countOf(state.inv.software.length, "program")} icon={AppWindow}>
            <Note fine className="mb-3">
              Sizes are what each installer reported, and many report none, so the{" "}
              {formatBytes(state.inv.reportedBytes)} total understates real use. Winget is not asked.{" "}
              {state.inv.skipped === 1
                ? "1 update, system component or nameless entry was left out."
                : `${state.inv.skipped} updates, system components and nameless entries were left out.`}
            </Note>
            <div className="mb-2 flex flex-wrap items-center gap-3">
              <TextInput
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Filter by name or publisher"
                aria-label="Filter software"
                className="w-72 max-w-full"
              />
              <label className="flex items-center gap-2 text-sm text-ink-2">
                Sort by
                <Select value={sort} onChange={(e) => setSort(e.target.value as Sort)}>
                  <option value="name">Name</option>
                  <option value="size">Reported size</option>
                  <option value="date">Install date</option>
                </Select>
              </label>
            </div>
            {shown.length === 0 ? (
              <EmptyState icon={SearchX}>No programs match.</EmptyState>
            ) : (
              <Rows>
                {shown.map((s) => (
                  <Row key={`${s.scope}|${s.key}`} s={s} />
                ))}
              </Rows>
            )}
            {state.inv.warnings.map((w) => (
              <Warning key={w} className="mt-2">
                {w}
              </Warning>
            ))}
          </Panel>
          <StoreSection apps={state.inv.storeApps} skipped={state.inv.storeSkipped} />
        </div>
      )}
    </>
  );
}
