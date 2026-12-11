import {
  ArrowLeft,
  ArrowRight,
  Brush,
  CircleHelp,
  FolderGit2,
  HardDrive,
  History,
  type LucideIcon,
  PartyPopper,
  Settings,
  ShieldCheck,
} from "lucide-react";
import { useEffect, useId, useLayoutEffect, useRef, useState, type CSSProperties } from "react";
import { createPortal } from "react-dom";
import { cx } from "../lib/cx";
import type { PageId } from "../lib/nav";
import { endTour } from "../lib/tour";
import { Button } from "./ui";
import { useModalFocus } from "./useModalFocus";

interface Step {
  icon: LucideIcon;
  title: string;
  body: string;
  /** `data-tour` value of what the step points at; none for a centred card. */
  target?: string;
  /** Page to show while this step is up. */
  page?: PageId;
}

const TOUR_STEPS: Step[] = [
  {
    icon: ShieldCheck,
    title: "Welcome to Sentinel",
    body: "Sentinel shows what is using your disk and helps you get space back safely. It never removes anything without your OK, and everything it moves can be restored for 14 days. This tour takes under a minute.",
  },
  {
    icon: HardDrive,
    title: "Start with your disk",
    body: "Overview is your dashboard. Storage analyzes a drive and shows what uses the space, by category, folder and file. Analysis only reads; it changes nothing.",
    target: "group-disk",
    page: "overview",
  },
  {
    icon: Brush,
    title: "Clean up, reversibly",
    body: "In Cleanup, tell Sentinel how much space you want back. It proposes the safest items first, shows why for each, and moves them to quarantine only after you confirm.",
    target: "nav-cleanup",
    page: "cleanup",
  },
  {
    icon: FolderGit2,
    title: "Built for developers",
    body: "Projects finds node_modules, target, .venv and other rebuildable folders, and which projects went idle. Containers, Dependencies and Software are read-only views of Docker, WSL, runtimes and installed programs.",
    target: "group-developer",
    page: "projects",
  },
  {
    icon: History,
    title: "Every action is on the record",
    body: "Activity is a tamper-evident log of each preview, move and restore. Plugins can teach Sentinel about more cache folders, under the same safety rules.",
    target: "group-records",
    page: "activity",
  },
  {
    icon: Settings,
    title: "Make it yours",
    body: "Settings has themes and accents, background mode with low-space alerts, and the list of locations Sentinel will never touch.",
    target: "nav-settings",
    page: "settings",
  },
  {
    icon: CircleHelp,
    title: "Look for the (i)",
    body: "Explanations are tucked behind the small (i) buttons beside titles and figures. Hover or focus one to read more. You can take this tour again from the sidebar.",
  },
  {
    icon: PartyPopper,
    title: "You're ready",
    body: "A good first step: open Storage and choose Analyze on your Windows drive.",
    page: "storage",
  },
];

const CARD_W = 360;

/**
 * A guided tour: a card that points at one part of the window at a time, with a soft ring
 * around it. It is a modal dialog (Escape or Skip ends it; arrow keys move between steps), and
 * it never does anything but change the page shown.
 */
export function Tour({ onNavigate }: { onNavigate: (page: PageId) => void }) {
  const [i, setI] = useState(0);
  const step = TOUR_STEPS[i] ?? (TOUR_STEPS[0] as Step);
  const last = i === TOUR_STEPS.length - 1;
  const titleId = useId();
  const card = useRef<HTMLDivElement>(null);
  // Tab stays inside the card, and focus returns where it was when the tour ends.
  useModalFocus(card);
  const [ring, setRing] = useState<DOMRect | null>(null);
  const [place, setPlace] = useState<CSSProperties>({});

  useEffect(() => {
    if (step.page) onNavigate(step.page);
  }, [step.page, onNavigate]);

  useLayoutEffect(() => {
    const measure = () => {
      const el = step.target ? document.querySelector(`[data-tour="${step.target}"]`) : null;
      const r = el?.getBoundingClientRect() ?? null;
      setRing(r);
      if (!r) {
        setPlace({ left: "50%", top: "50%", transform: "translate(-50%, -50%)" });
        return;
      }
      // Beside the target, to its right, kept inside the window.
      const left = Math.min(r.right + 16, window.innerWidth - CARD_W - 16);
      const top = Math.max(16, Math.min(r.top, window.innerHeight - 300));
      setPlace({ left, top });
    };
    measure();
    window.addEventListener("resize", measure);
    return () => window.removeEventListener("resize", measure);
  }, [step.target, i]);

  useEffect(() => {
    card.current?.focus();
  }, [i]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") endTour();
      else if (e.key === "ArrowRight" && !last) setI((n) => n + 1);
      else if (e.key === "ArrowLeft" && i > 0) setI((n) => n - 1);
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [i, last]);

  const Icon = step.icon;
  return createPortal(
    <div className="fixed inset-0 z-[70]">
      {/* Dims the window, with a hole where the step points. */}
      {ring ? (
        <div
          aria-hidden
          className="pointer-events-none fixed rounded-control ring-2 ring-accent transition-all duration-300 ease-soft"
          style={{
            left: ring.left - 6,
            top: ring.top - 6,
            width: ring.width + 12,
            height: ring.height + 12,
            boxShadow: "0 0 0 9999px var(--s-scrim), 0 0 28px -4px var(--s-accent-glow)",
          }}
        />
      ) : (
        <div aria-hidden className="fixed inset-0 animate-fade bg-scrim backdrop-blur-sm" />
      )}
      <div
        ref={card}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        style={{ position: "fixed", width: CARD_W, ...place }}
        className="animate-pop rounded-panel border border-line-strong bg-raised p-5 shadow-raised backdrop-blur-xl outline-none"
      >
        <div className="mb-3 flex items-center gap-3">
          <span className="flex size-9 shrink-0 items-center justify-center rounded-control bg-accent-soft text-accent shadow-glow">
            <Icon className="size-5" aria-hidden />
          </span>
          <h2 id={titleId} className="flex-1 text-base font-semibold tracking-[-0.01em]">
            {step.title}
          </h2>
        </div>
        <p className="text-sm leading-relaxed text-ink-2">{step.body}</p>
        <div className="mt-4 flex items-center gap-2">
          <span className="mr-auto flex gap-1" aria-label={`Step ${i + 1} of ${TOUR_STEPS.length}`} role="img">
            {TOUR_STEPS.map((s, n) => (
              <span
                key={s.title}
                className={cx("h-1.5 rounded-full transition-all", n === i ? "w-4 bg-accent" : "w-1.5 bg-track")}
              />
            ))}
          </span>
          {!last && (
            <Button variant="ghost" size="sm" onClick={endTour}>
              Skip
            </Button>
          )}
          {i > 0 && (
            <Button size="sm" icon={ArrowLeft} onClick={() => setI(i - 1)} aria-label="Previous step">
              Back
            </Button>
          )}
          {last ? (
            <Button variant="primary" size="sm" onClick={endTour}>
              Get started
            </Button>
          ) : (
            <Button variant="primary" size="sm" onClick={() => setI(i + 1)}>
              Next
              <ArrowRight className="size-4" aria-hidden />
            </Button>
          )}
        </div>
      </div>
    </div>,
    document.body,
  );
}
