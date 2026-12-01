import { ShieldCheck } from "lucide-react";
import { cx } from "../lib/cx";
import { PAGES, type PageDef, type PageId } from "../lib/nav";

interface Props {
  current: PageId;
  onSelect: (id: PageId) => void;
}

/** Settings sits apart, at the bottom; the rest are in the order of `PAGES`. */
const MAIN = PAGES.filter((p) => p.id !== "settings");
const FOOT = PAGES.filter((p) => p.id === "settings");
const ITEM_REM = 2.5;

function Items({ pages, current, onSelect }: Props & { pages: PageDef[] }) {
  const at = pages.findIndex((p) => p.id === current);
  return (
    <ul className="relative">
      {/* One highlight that slides to the chosen page. */}
      {at >= 0 && (
        <li
          className="pointer-events-none absolute inset-x-0 top-0 h-10 rounded-control bg-accent-soft transition-transform duration-300 ease-soft"
          style={{ transform: `translateY(${at * ITEM_REM}rem)` }}
          aria-hidden
        >
          <span className="absolute inset-y-2.5 left-0 w-0.5 rounded-full bg-accent shadow-glow" />
        </li>
      )}
      {pages.map(({ id, label, icon: Icon, plannedPhase }) => {
        const active = id === current;
        return (
          <li key={id} className="relative">
            <button
              type="button"
              onClick={() => onSelect(id)}
              aria-current={active ? "page" : undefined}
              className={cx(
                "flex h-10 w-full cursor-pointer items-center gap-3 rounded-control px-3 text-left text-sm transition-colors duration-150",
                active ? "font-medium text-ink" : "text-ink-2 hover:bg-surface-2 hover:text-ink",
              )}
            >
              <Icon className={cx("size-4 shrink-0 transition-colors", active && "text-accent")} aria-hidden />
              <span className="flex-1">{label}</span>
              {plannedPhase !== null && (
                <span className="text-[10px] tracking-wide text-ink-3 uppercase" aria-hidden>
                  soon
                </span>
              )}
            </button>
          </li>
        );
      })}
    </ul>
  );
}

export function Sidebar(props: Props) {
  return (
    <aside className="flex w-56 shrink-0 flex-col overflow-y-auto border-r border-line bg-rail px-3 py-4">
      <div className="flex items-center gap-2.5 px-2 pb-5">
        <span className="flex size-9 items-center justify-center rounded-control bg-accent-soft shadow-glow">
          <ShieldCheck className="size-5 text-accent" aria-hidden />
        </span>
        <span className="text-lg font-semibold tracking-[-0.02em]">Sentinel</span>
      </div>
      <nav aria-label="Main" className="flex flex-1 flex-col justify-between gap-4">
        <Items {...props} pages={MAIN} />
        <div className="border-t border-line pt-3">
          <Items {...props} pages={FOOT} />
        </div>
      </nav>
    </aside>
  );
}
