import type { QueryResult } from "../bindings/QueryResult";
import { CATEGORY } from "../lib/categories";
import { formatAge, formatBytes, formatDateTime, percent } from "../lib/format";
import { Badge, Callout, Meter, Note, PathText, Rows } from "./ui";

const lower = (p: string) => p.toLowerCase().replace(/[\\/]+$/, "");

/** Items that sit inside another listed item (a folder inside a listed folder). */
function nestedPaths(items: QueryResult["items"]): Set<string> {
  const paths = items.map((i) => lower(i.path));
  const nested = new Set<string>();
  for (const p of paths) {
    if (paths.some((o) => o !== p && p.startsWith(`${o}\\`))) nested.add(p);
  }
  return nested;
}

/**
 * The results of a structured query, with what could not be answered shown first. With
 * `outermostOnly`, an item inside another listed item is not listed again (its bytes are
 * already part of the outer one), so a list of folders is not mostly repeats of one tree.
 */
export function QueryResultView({ result, outermostOnly = false }: { result: QueryResult; outermostOnly?: boolean }) {
  const noun = result.target === "folders" ? "folder" : "file";
  const nested = outermostOnly ? nestedPaths(result.items) : new Set<string>();
  const items = result.items.filter((i) => !nested.has(lower(i.path)));
  const largest = Math.max(0, ...items.map((i) => i.bytes));
  return (
    <div className="animate-rise space-y-3 text-sm">
      {result.notApplied.map((n) => (
        <Callout key={n.field} tone="warn" role="note">
          Not applied: {n.reason}
        </Callout>
      ))}
      <p>
        <strong className="text-lg tabular-nums">{result.matches.toLocaleString()}</strong> {noun}
        {result.matches === 1 ? "" : "s"} matched, {formatBytes(result.uniqueBytes)} in total
        {result.moreThanShown && ` (showing the first ${result.items.length})`}. From the analysis of{" "}
        <span className="font-mono text-xs">{result.root}</span> finished {formatDateTime(result.finishedAtMs)}.
      </p>
      <Note fine>Searched for: {result.description}.</Note>
      {nested.size > 0 && (
        <Note fine>
          Showing the outermost folders only; {nested.size.toLocaleString()} {nested.size === 1 ? "folder" : "folders"}{" "}
          inside them {nested.size === 1 ? "is" : "are"} not listed again, and the total counts each byte once.
        </Note>
      )}
      {items.length > 0 && (
        <Rows className="max-h-[28rem] overflow-y-auto pr-1">
          {items.map((i) => (
            <li key={i.path} className="py-2">
              <div className="flex items-center gap-3">
                <PathText path={i.path} className="flex-1" />
                <span className="w-20 shrink-0 text-right tabular-nums">{formatBytes(i.bytes)}</span>
              </div>
              {/* Size beside the largest listed item. */}
              <Meter percent={percent(i.bytes, largest)} className="mt-1.5 !h-1" />
              {(i.classification || i.lastChangedMs !== null) && (
                <div className="mt-1.5 flex flex-wrap items-center gap-2">
                  {i.classification && (
                    <Badge title={i.classification.reason}>{CATEGORY[i.classification.category].label}</Badge>
                  )}
                  {i.lastChangedMs !== null && (
                    <span className="text-xs text-ink-3">changed {formatAge(i.lastChangedMs, result.finishedAtMs)}</span>
                  )}
                </div>
              )}
            </li>
          ))}
        </Rows>
      )}
      {result.notes.length > 0 && (
        <ul className="list-disc space-y-1 pl-5 text-xs text-ink-3">
          {result.notes.map((n) => (
            <li key={n}>{n}</li>
          ))}
        </ul>
      )}
    </div>
  );
}
