import { Clock, DatabaseZap, File, FolderTree, Hammer, Package, type LucideIcon } from "lucide-react";
import { useState } from "react";
import { cx } from "../lib/cx";
import searches from "../lib/readySearches.json";
import { useSavedQuery } from "../lib/useSavedQuery";
import { QueryResultView } from "./QueryResultView";
import { ErrorNote, Loading } from "./ui";

const ICONS: Record<string, LucideIcon> = {
  folders: FolderTree,
  files: File,
  untouched: Clock,
  dependencies: Package,
  caches: DatabaseZap,
  build: Hammer,
};

/**
 * Common questions about a saved analysis, one click each. The questions are fixed (see
 * lib/readySearches.json; a Rust test checks each against the query schema) and read-only.
 */
export function ReadyMadeSearches({ scanId }: { scanId: number }) {
  const { busy, error, result, run } = useSavedQuery(scanId);
  const [chosen, setChosen] = useState<(typeof searches)[number] | null>(null);

  return (
    <div className="space-y-4">
      <div role="group" aria-label="Ready-made searches" className="grid grid-cols-2 gap-2 lg:grid-cols-3">
        {searches.map((s) => {
          const Icon = ICONS[s.id] ?? FolderTree;
          const pressed = chosen?.id === s.id;
          return (
            <button
              key={s.id}
              type="button"
              aria-pressed={pressed}
              disabled={busy}
              onClick={() => {
                setChosen(s);
                void run(s.query);
              }}
              className={cx(
                "flex cursor-pointer items-start gap-3 rounded-control border p-3 text-left transition-[background-color,border-color,transform] duration-150",
                "enabled:hover:-translate-y-0.5 disabled:cursor-progress",
                pressed ? "border-accent bg-accent-soft" : "border-line-strong bg-surface-2 enabled:hover:border-control",
              )}
            >
              <Icon className="mt-0.5 size-4 shrink-0 text-accent" aria-hidden />
              <span className="min-w-0">
                <span className="block text-sm font-medium">{s.label}</span>
                <span className="block text-xs text-ink-3">{s.detail}</span>
              </span>
            </button>
          );
        })}
      </div>
      {busy && <Loading label="Searching the saved analysis…" />}
      {error && <ErrorNote message={error} />}
      {!busy && result && chosen && <QueryResultView result={result} outermostOnly={chosen.outermostOnly} />}
    </div>
  );
}
