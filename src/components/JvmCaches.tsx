import { Coffee } from "lucide-react";
import { useState } from "react";
import type { ArtifactCache } from "../bindings/ArtifactCache";
import type { JvmAnalysis } from "../bindings/JvmAnalysis";
import { countOf, formatBytes, formatDate } from "../lib/format";
import { describeError, ipc } from "../lib/ipc";
import { Button, ErrorNote, Note, Panel, Rows, Warning } from "./ui";

const leaf = (path: string) => path.split("\\").filter(Boolean).pop() ?? path;
const SHOWN = 15;
const TOTAL = "text-2xl font-semibold tracking-[-0.02em] text-ink tabular-nums";

function Repository({ title, cache }: { title: string; cache: ArtifactCache }) {
  return (
    <div className="space-y-2">
      <h3 className="text-sm font-semibold">{title}</h3>
      <p className="text-sm text-ink-2">
        <span className={TOTAL}>{formatBytes(cache.totalBytes)}</span> in{" "}
        {countOf(cache.artifactVersions, "artifact version")}.{" "}
        {cache.multiVersionArtifacts > 0 && (
          <>
            {countOf(cache.multiVersionArtifacts, "artifact")} {cache.multiVersionArtifacts === 1 ? "has" : "have"}{" "}
            more than one version cached;{" "}
            <span className="font-medium text-ink tabular-nums">{formatBytes(cache.olderVersionsBytes)}</span> is in
            versions other than the most recently downloaded.{" "}
          </>
        )}
        {cache.failedDownloads > 0 &&
          `${countOf(cache.failedDownloads, "failed download")} left ${cache.failedDownloads === 1 ? "a marker" : "markers"} behind. `}
        {cache.truncated && "The analysis stopped at a safety limit, so figures are incomplete."}
      </p>
      <p className="font-mono text-xs break-all text-ink-3" title={cache.root}>
        {cache.root}
      </p>
      <div className="grid gap-4 md:grid-cols-2">
        <div className="min-w-0">
          <p className="mb-1 text-xs font-medium text-ink-3">Largest groups</p>
          <Rows className="text-sm">
            {cache.groups.slice(0, 8).map((g) => (
              <li key={g.group} className="flex items-baseline gap-2 py-1">
                <span className="w-0 flex-1 truncate font-mono text-xs" title={g.group}>
                  {g.group}
                </span>
                <span className="text-xs whitespace-nowrap text-ink-3 tabular-nums">{countOf(g.versions, "version")}</span>
                <span className="w-20 shrink-0 text-right tabular-nums">{formatBytes(g.bytes)}</span>
              </li>
            ))}
          </Rows>
        </div>
        <div className="min-w-0">
          <p className="mb-1 text-xs font-medium text-ink-3">Largest artifacts</p>
          <Rows className="text-sm">
            {cache.artifacts.slice(0, SHOWN).map((a) => {
              const declared = a.versions.flatMap((v) => v.declaredBy.map((p) => `${v.version} by ${leaf(p)}`));
              return (
                <li key={`${a.group}:${a.artifact}`} className="py-1">
                  <span className="flex items-baseline gap-2">
                    <span className="w-0 flex-1 truncate font-mono text-xs" title={`${a.group}:${a.artifact}`}>
                      {a.artifact}
                    </span>
                    <span className="max-w-[50%] truncate text-xs text-ink-3 tabular-nums">
                      {a.versions.length > 1 ? `${a.versions.length} versions` : a.versions[0]?.version}
                    </span>
                    <span className="w-20 shrink-0 text-right tabular-nums">{formatBytes(a.bytes)}</span>
                  </span>
                  {declared.length > 0 && (
                    <span className="block text-xs break-words text-accent">Declared: {declared.join(", ")}</span>
                  )}
                </li>
              );
            })}
          </Rows>
        </div>
      </div>
    </div>
  );
}

function Results({ a, at }: { a: JvmAnalysis; at: number }) {
  return (
    <div className="mt-4 animate-fade space-y-5 border-t border-line pt-4">
      <Note fine>
        Maven and Gradle do not record when a cached file was last used, so dates are download dates. Most cached files
        are dependencies of dependencies, which only a build can resolve; "declared" lists only exact versions your
        projects name directly, so an artifact without it may still be in use. Read {a.projectsRead} Java project
        {a.projectsRead === 1 ? "" : "s"} from your searched folders.
      </Note>
      {a.maven ? <Repository title="Maven local repository" cache={a.maven} /> : <Note>No Maven local repository.</Note>}
      {a.gradle ? (
        <div className="space-y-2">
          <h3 className="text-sm font-semibold">Gradle</h3>
          <p className="text-sm break-words text-ink-2">
            <span className={TOTAL}>{formatBytes(a.gradle.totalBytes)}</span> in {a.gradle.root}
          </p>
          {a.gradle.versions.length > 0 && (
            <Rows className="text-sm">
              {a.gradle.versions.map((v) => (
                <li key={v.path} className="flex items-baseline gap-2 py-1.5" title={v.path}>
                  <span className="w-32 shrink-0 font-medium break-words">Gradle {v.version}</span>
                  <span className="min-w-0 flex-1 text-xs break-words text-ink-3">
                    {v.what} ·{" "}
                    {v.usedBy.length > 0
                      ? `used by ${v.usedBy.map(leaf).join(", ")}`
                      : "no searched project's wrapper uses this version"}
                  </span>
                  <span className="w-20 shrink-0 text-right tabular-nums">{formatBytes(v.bytes)}</span>
                </li>
              ))}
            </Rows>
          )}
          {a.gradle.modules && <Repository title="Gradle dependency cache" cache={a.gradle.modules} />}
        </div>
      ) : (
        <Note>No Gradle home.</Note>
      )}
      {a.warnings.map((w) => (
        <Warning key={w}>{w}</Warning>
      ))}
      <Note fine>Analysis only: Sentinel does not clean these caches. Analyzed {formatDate(at)}.</Note>
    </div>
  );
}

/** Read-only analysis of Maven and Gradle caches. */
export function JvmCaches() {
  const [state, setState] = useState<
    { s: "idle" } | { s: "loading" } | { s: "done"; a: JvmAnalysis; at: number } | { s: "error"; message: string }
  >({ s: "idle" });
  const run = async () => {
    setState({ s: "loading" });
    try {
      const a = await ipc.jvmCaches();
      setState({ s: "done", a, at: Date.now() });
    } catch (err) {
      setState({ s: "error", message: describeError(err) });
    }
  };
  return (
    <Panel title="Java build caches" icon={Coffee}>
      <div className="flex items-start gap-4">
        <p className="min-w-0 flex-1 text-sm text-ink-2">
          What Maven and Gradle keep in your user folder, which versions are cached, and which Gradle versions your
          projects still use. Nothing is changed.
        </p>
        <Button icon={Coffee} busy={state.s === "loading"} onClick={() => void run()} disabled={state.s === "loading"}>
          {state.s === "done" ? "Analyze again" : "Analyze"}
        </Button>
      </div>
      {state.s === "error" && (
        <div className="mt-3">
          <ErrorNote message={state.message} />
        </div>
      )}
      {state.s === "done" && <Results a={state.a} at={state.at} />}
    </Panel>
  );
}
