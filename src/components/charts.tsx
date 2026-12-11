// The two large charts. Both draw only what they are given: no smoothing, no invented
// points, and nothing at all when there is not enough to show.
import { useState, type KeyboardEvent, type PointerEvent, type ReactNode } from "react";
import { cx } from "../lib/cx";
import { formatBytes, formatDate, formatDateTime } from "../lib/format";

const R = 52;

/** A share of a whole as a ring, with the figure in the middle (`children`). */
export function Ring({
  percent,
  tone = "accent",
  label,
  valueText,
  children,
}: {
  percent: number;
  tone?: "accent" | "warn";
  label: string;
  valueText: string;
  children: ReactNode;
}) {
  const share = Math.min(Math.max(percent, 0), 100);
  return (
    <div
      role="meter"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(share)}
      aria-valuetext={valueText}
      className="relative size-48 shrink-0"
    >
      {/* The view box leaves room around the ring, or its glow is cut off in a square. */}
      <svg
        viewBox="-8 -8 144 144"
        className="size-full -rotate-90"
        style={{ filter: `drop-shadow(0 0 6px ${tone === "warn" ? "var(--s-warn-soft)" : "var(--s-accent-glow)"})` }}
        aria-hidden
      >
        <circle cx="64" cy="64" r={R} fill="none" strokeWidth="11" className="stroke-track" />
        {share > 0 && (
          <circle
            data-arc
            cx="64"
            cy="64"
            r={R}
            fill="none"
            strokeWidth="11"
            strokeLinecap="round"
            pathLength={100}
            strokeDasharray={`${share} 100`}
            className={cx(
              "animate-draw transition-[stroke-dasharray] duration-700",
              tone === "warn" ? "stroke-warn" : "stroke-accent",
            )}
          />
        )}
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center text-center">{children}</div>
    </div>
  );
}

export interface TrendPoint {
  /** Milliseconds. */
  x: number;
  /** Bytes. */
  y: number;
}

const W = 600;
const H = 160;
const PAD = 6;

/**
 * Sizes over time, spaced by when they were read. The scale runs from the smallest to the
 * largest reading, not from zero, so the line has no filled area under it and both ends of
 * the scale are printed. Hovering, or the arrow keys, read out one point at a time.
 */
export function TrendChart({ points, label }: { points: TrendPoint[]; label: string }) {
  const [active, setActive] = useState<number | null>(null);
  const first = points[0];
  const last = points[points.length - 1];
  if (points.length < 2 || !first || !last) return null;

  const ys = points.map((p) => p.y);
  const [y0, y1] = [Math.min(...ys), Math.max(...ys)];
  const [x0, x1] = [first.x, last.x];
  const px = (x: number) => (x1 === x0 ? W / 2 : PAD + ((x - x0) / (x1 - x0)) * (W - 2 * PAD));
  const py = (y: number) => (y1 === y0 ? H / 2 : H - PAD - ((y - y0) / (y1 - y0)) * (H - 2 * PAD));
  const line = points.map((p) => `${px(p.x).toFixed(1)},${py(p.y).toFixed(1)}`).join(" ");
  const shown = active === null ? null : (points[active] ?? null);
  // Position in percent, so the dot and read-out need no measuring and never distort.
  const left = (p: TrendPoint) => `${(px(p.x) / W) * 100}%`;
  const top = (p: TrendPoint) => `${(py(p.y) / H) * 100}%`;

  function onPointerMove(e: PointerEvent<HTMLDivElement>) {
    const box = e.currentTarget.getBoundingClientRect();
    if (box.width === 0) return;
    const at = ((e.clientX - box.left) / box.width) * W;
    let nearest = 0;
    points.forEach((p, i) => {
      const best = points[nearest];
      if (best && Math.abs(px(p.x) - at) < Math.abs(px(best.x) - at)) nearest = i;
    });
    setActive(nearest);
  }
  function onKeyDown(e: KeyboardEvent) {
    const end = points.length - 1;
    const from = active ?? end;
    const next =
      e.key === "ArrowLeft"
        ? Math.max(from - 1, 0)
        : e.key === "ArrowRight"
          ? Math.min(from + 1, end)
          : e.key === "Home"
            ? 0
            : e.key === "End"
              ? end
              : null;
    if (next === null) return;
    e.preventDefault();
    setActive(next);
  }

  return (
    <figure>
      <div className="flex gap-3">
        <div className="flex w-20 shrink-0 flex-col justify-between py-0.5 text-right text-xs text-ink-3 tabular-nums">
          {y0 === y1 ? (
            <span data-testid="scale-top" className="my-auto">
              {formatBytes(y1)}
            </span>
          ) : (
            <>
              <span data-testid="scale-top">{formatBytes(y1)}</span>
              <span data-testid="scale-bottom">{formatBytes(y0)}</span>
            </>
          )}
        </div>
        <div
          className="relative h-40 min-w-0 flex-1 rounded-control"
          tabIndex={0}
          role="img"
          aria-label={`${label}, ${points.length} readings from ${formatDate(x0)} to ${formatDate(x1)}. Use the arrow keys to read them.`}
          onPointerMove={onPointerMove}
          // With the keyboard on the chart, the read-out stays where the arrows left it.
          onPointerLeave={(e) => document.activeElement !== e.currentTarget && setActive(null)}
          onFocus={() => setActive(points.length - 1)}
          onBlur={() => setActive(null)}
          onKeyDown={onKeyDown}
        >
          {/* The glow is on the <svg>: a flat line has no height, and a filter on it would paint nothing. */}
          <svg
            viewBox={`0 0 ${W} ${H}`}
            preserveAspectRatio="none"
            className="size-full overflow-visible"
            style={{ filter: "drop-shadow(0 0 5px var(--s-accent-glow))" }}
            aria-hidden
          >
            {[PAD, H / 2, H - PAD].map((y) => (
              <line key={y} x1="0" x2={W} y1={y} y2={y} className="stroke-line" vectorEffect="non-scaling-stroke" />
            ))}
            <polyline
              points={line}
              fill="none"
              strokeWidth="2.25"
              strokeLinejoin="round"
              strokeLinecap="round"
              vectorEffect="non-scaling-stroke"
              className="animate-fade stroke-accent [animation-duration:800ms]"
            />
          </svg>
          <span
            className="absolute size-2 -translate-x-1/2 -translate-y-1/2 rounded-full bg-accent ring-4 ring-accent-soft"
            style={{ left: left(last), top: top(last) }}
            aria-hidden
          />
          {shown && (
            <>
              <span className="absolute inset-y-0 w-px bg-line-strong" style={{ left: left(shown) }} aria-hidden />
              <span
                className="absolute size-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-accent bg-canvas"
                style={{ left: left(shown), top: top(shown) }}
                aria-hidden
              />
            </>
          )}
        </div>
      </div>
      <div className="mt-1 ml-[5.75rem] flex justify-between text-xs text-ink-3">
        <span>{formatDate(x0)}</span>
        <span>{formatDate(x1)}</span>
      </div>
      <p role="status" className="mt-2 min-h-5 text-sm tabular-nums">
        {shown && (
          <>
            <strong>{formatBytes(shown.y)}</strong> <span className="text-ink-2">on {formatDateTime(shown.x)}</span>
          </>
        )}
      </p>
      <figcaption className="text-xs text-ink-3">
        The scale does not start at zero. Readings are taken only while Sentinel is running; the line joins them.
      </figcaption>
      <details className="mt-2 text-sm">
        <summary className="cursor-pointer text-xs text-ink-2 hover:text-ink">Show the readings</summary>
        <div className="mt-2 max-h-48 overflow-y-auto rounded-control border border-line">
          <table className="w-full text-xs tabular-nums">
            <thead className="sticky top-0 bg-raised text-ink-3">
              <tr>
                <th className="px-3 py-1.5 text-left font-medium">When</th>
                <th className="px-3 py-1.5 text-right font-medium">Size</th>
              </tr>
            </thead>
            <tbody>
              {[...points].reverse().map((p) => (
                <tr key={p.x} className="border-t border-line">
                  <td className="px-3 py-1">{formatDateTime(p.x)}</td>
                  <td className="px-3 py-1 text-right">{formatBytes(p.y)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </figure>
  );
}

export interface Part {
  label: string;
  bytes: number;
  /** A class from `SERIES`, or `OTHER_SERIES` (lib/series.ts). */
  fill: string;
}

/**
 * One whole split into parts, as a single bar with a 2px gap between blocks. Each block names
 * itself on hover; the list printed beside it carries the figures, so the bar prints none.
 */
export function SegmentedBar({ parts, label, className }: { parts: Part[]; label: string; className?: string }) {
  const total = parts.reduce((s, p) => s + p.bytes, 0);
  if (total <= 0) return null;
  return (
    <div
      role="img"
      aria-label={`${label}: ${parts.map((p) => `${p.label} ${formatBytes(p.bytes)}`).join(", ")}`}
      className={cx("flex h-3.5 w-full gap-[2px] overflow-hidden rounded-full", className)}
    >
      {parts
        .filter((p) => p.bytes > 0)
        .map((p) => (
          <span
            key={p.label}
            title={`${p.label}: ${formatBytes(p.bytes)} (${((p.bytes / total) * 100).toFixed(1)}%)`}
            className={cx("h-full min-w-1 origin-left animate-grow transition-opacity hover:opacity-80", p.fill)}
            style={{ flexGrow: p.bytes, flexBasis: 0 }}
          />
        ))}
    </div>
  );
}
