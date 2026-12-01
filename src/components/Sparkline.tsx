import { formatBytes } from "../lib/format";

export interface SparkPoint {
  /** Milliseconds. */
  x: number;
  /** Bytes, or `null` when the size is not known at that time. */
  y: number | null;
  /** Shown hollow: a lower bound, not part of the trend. */
  partial?: boolean;
}

const W = 300;
const H = 96;
const PAD = 10;

/**
 * A small line of sizes over time. The vertical scale runs from the smallest to the
 * largest value shown, not from zero, so a small change on a large total still shows;
 * the range is printed with it so the slope is never read as bigger than it is.
 */
export function Sparkline({ points, label }: { points: SparkPoint[]; label: string }) {
  const known = points.filter((p): p is SparkPoint & { y: number } => p.y !== null);
  if (known.length === 0) return null;
  const xs = points.map((p) => p.x);
  const [x0, x1] = [Math.min(...xs), Math.max(...xs)];
  const ys = known.map((p) => p.y);
  const [y0, y1] = [Math.min(...ys), Math.max(...ys)];
  const px = (x: number) => (x1 === x0 ? W / 2 : PAD + ((x - x0) / (x1 - x0)) * (W - 2 * PAD));
  const py = (y: number) => (y1 === y0 ? H / 2 : H - PAD - ((y - y0) / (y1 - y0)) * (H - 2 * PAD));
  const line = known
    .filter((p) => !p.partial)
    .map((p) => `${px(p.x).toFixed(1)},${py(p.y).toFixed(1)}`)
    .join(" ");
  return (
    <figure>
      {/* The line stretches to the width in a viewBox of its own; the dots are placed in
          percent outside it, so they stay round. The glow is on the outer element, which
          also works for a flat line (it has no height of its own to filter). */}
      <svg
        role="img"
        aria-label={label}
        className="block h-24 w-full overflow-visible text-accent"
        style={{ filter: "drop-shadow(0 0 5px var(--s-accent-glow))" }}
      >
        <svg
          viewBox={`0 0 ${W} ${H}`}
          preserveAspectRatio="none"
          width="100%"
          height="100%"
          className="overflow-visible"
        >
          <polyline
            points={line}
            fill="none"
            stroke="currentColor"
            strokeWidth="2.25"
            strokeLinejoin="round"
            strokeLinecap="round"
            vectorEffect="non-scaling-stroke"
          />
        </svg>
        {known.map((p) => (
          <circle
            key={`${p.x}`}
            cx={`${(px(p.x) / W) * 100}%`}
            cy={`${(py(p.y) / H) * 100}%`}
            r="4"
            fill={p.partial ? "none" : "currentColor"}
            stroke="currentColor"
            strokeWidth="1.5"
          />
        ))}
      </svg>
      <figcaption className="mt-2 text-xs text-ink-3 tabular-nums">
        {y0 === y1 ? formatBytes(y0) : `${formatBytes(y0)} to ${formatBytes(y1)}`}
        <br />
        scale does not start at zero
      </figcaption>
    </figure>
  );
}
