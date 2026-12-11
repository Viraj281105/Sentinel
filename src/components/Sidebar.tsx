import { CircleHelp, ShieldCheck } from "lucide-react";
import { cx } from "../lib/cx";
import { GROUP_LABEL, PAGES, type NavGroup, type PageDef, type PageId } from "../lib/nav";

interface Props {
  current: PageId;
  onSelect: (id: PageId) => void;
  /** Starts the guided tour again. */
  onTour?: () => void;
}

const GROUPS: NavGroup[] = ["disk", "developer", "records"];
const ITEM_REM = 2.25;

function Items({ pages, current, onSelect }: Props & { pages: PageDef[] }) {
  const at = pages.findIndex((p) => p.id === current);
  return (
    <ul className="relative">
      {/* One highlight that slides to the chosen page within its group. */}
      {at >= 0 && (
        <li
          className="pointer-events-none absolute inset-x-0 top-0 h-9 rounded-control bg-accent-soft transition-transform duration-300 ease-soft"
          style={{ transform: `translateY(${at * ITEM_REM}rem)` }}
          aria-hidden
        >
          <span className="absolute inset-y-2 left-0 w-0.5 rounded-full bg-accent shadow-glow" />
        </li>
      )}
      {pages.map(({ id, label, icon: Icon, plannedPhase }) => {
        const active = id === current;
        return (
          <li key={id} className="relative">
            <button
              type="button"
              data-tour={`nav-${id}`}
              onClick={() => onSelect(id)}
              aria-current={active ? "page" : undefined}
              className={cx(
                "flex h-9 w-full cursor-pointer items-center gap-3 rounded-control px-3 text-left text-sm transition-colors duration-150",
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
      <div className="flex items-center gap-2.5 px-2 pb-4">
        <span className="flex size-9 items-center justify-center rounded-control bg-accent-soft shadow-glow">
          <ShieldCheck className="size-5 text-accent" aria-hidden />
        </span>
        <span className="text-lg font-semibold tracking-[-0.02em]">Sentinel</span>
      </div>
      <nav aria-label="Main" className="flex flex-1 flex-col justify-between gap-4">
        <div className="space-y-3">
          {GROUPS.map((g) => (
            <div key={g} data-tour={`group-${g}`}>
              <p className="px-3 pb-1 text-[10px] font-semibold tracking-[0.12em] text-ink-3 uppercase" aria-hidden>
                {GROUP_LABEL[g]}
              </p>
              <Items {...props} pages={PAGES.filter((p) => p.group === g)} />
            </div>
          ))}
        </div>
        <div className="space-y-1 border-t border-line pt-3">
          {props.onTour && (
            <button
              type="button"
              onClick={props.onTour}
              className="flex h-9 w-full cursor-pointer items-center gap-3 rounded-control px-3 text-left text-sm text-ink-2 transition-colors hover:bg-surface-2 hover:text-ink"
            >
              <CircleHelp className="size-4 shrink-0" aria-hidden />
              Take the tour
            </button>
          )}
          <Items {...props} pages={PAGES.filter((p) => p.group === "settings")} />
        </div>
      </nav>
    </aside>
  );
}
