import { Archive, Target, Trash2 } from "lucide-react";
import { useState } from "react";
import type { PlanRunResponse } from "../bindings/PlanRunResponse";
import type { Risk } from "../bindings/Risk";
import type { RecoveryPlan } from "../bindings/RecoveryPlan";
import { formatBytes, percent } from "../lib/format";
import { describeError, ipc } from "../lib/ipc";
import { RISK, RISK_TONE } from "../lib/risk";
import { ConfirmMove, DELETE_WORD } from "./ConfirmMove";
import { gainText } from "../lib/gain";
import { RunResult } from "./PreviewResult";
import {
  Badge,
  Button,
  Callout,
  ErrorNote,
  Meter,
  Note,
  Panel,
  PathText,
  Rows,
  Select,
  Subheading,
  TextInput,
} from "./ui";

const UNITS = { MB: 1024 ** 2, GB: 1024 ** 3 } as const;
type Unit = keyof typeof UNITS;
/** Plans stop at medium risk: higher-risk things are never offered here. */
const CEILINGS: Risk[] = ["safe", "lowRisk", "mediumRisk"];

/**
 * "Free up about N": a proposal drawn from what the cleanup types below would offer, lowest
 * risk first, with the reason for every item. Nothing moves until the person confirms the
 * full list; the executor then re-checks each item.
 */
export function RecoveryPlanPanel({ onMoved }: { onMoved: () => void }) {
  const [amount, setAmount] = useState("10");
  const [unit, setUnit] = useState<Unit>("GB");
  const [ceiling, setCeiling] = useState<Risk>("safe");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<RecoveryPlan | null>(null);

  const target = Math.round(Number(amount) * UNITS[unit]);
  const valid = Number.isFinite(target) && target > 0;

  async function make() {
    setBusy(true);
    setError(null);
    try {
      setResult(await ipc.planRecovery(target, ceiling));
    } catch (e) {
      setResult(null);
      setError(describeError(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Panel
      title="Free up space"
      icon={Target}
      description="Say how much you want back and the highest risk you accept. Sentinel proposes items from the cleanup types below, safest first, and explains each one. Nothing moves until you confirm."
    >
      <form
        className="flex flex-wrap items-center gap-x-5 gap-y-3 text-sm"
        onSubmit={(e) => {
          e.preventDefault();
          if (valid && !busy) void make();
        }}
      >
        <label className="flex items-center gap-2 text-ink-2">
          Free about
          <TextInput
            aria-label="Amount"
            inputMode="decimal"
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
            className="w-24 text-right tabular-nums"
          />
          <Select aria-label="Unit" value={unit} onChange={(e) => setUnit(e.target.value as Unit)}>
            <option value="MB">MB</option>
            <option value="GB">GB</option>
          </Select>
        </label>
        <label className="flex items-center gap-2 text-ink-2">
          Highest risk
          <Select aria-label="Highest risk" value={ceiling} onChange={(e) => setCeiling(e.target.value as Risk)}>
            {CEILINGS.map((r) => (
              <option key={r} value={r}>
                {RISK[r]}
              </option>
            ))}
          </Select>
        </label>
        <Button type="submit" variant="primary" disabled={!valid || busy} busy={busy}>
          {busy ? "Looking…" : "Make a plan"}
        </Button>
      </form>
      {error && (
        <div className="mt-3">
          <ErrorNote message={error} />
        </div>
      )}
      {result && <PlanView key={result.generatedAtMs} r={result} onMoved={onMoved} />}
    </Panel>
  );
}

function PlanView({ r, onMoved }: { r: RecoveryPlan; onMoved: () => void }) {
  const p = r.plan;
  const [confirming, setConfirming] = useState<"quarantine" | "delete" | null>(null);
  const [running, setRunning] = useState(false);
  const [runError, setRunError] = useState<string | null>(null);
  // Deleting at once is offered only when every source in the plan is rebuildable output.
  const canDelete = p.entries.length > 0 && p.entries.every((e) => r.considered.find((c) => c.source === e.source)?.rebuildable);
  const [ran, setRan] = useState<PlanRunResponse | null>(null);

  async function move() {
    setRunning(true);
    setRunError(null);
    try {
      const items = p.entries.map((e) => ({ source: e.source, path: e.path }));
      setRan(
        confirming === "delete" ? await ipc.runRecoveryPlan(items, true, DELETE_WORD) : await ipc.runRecoveryPlan(items),
      );
      onMoved();
    } catch (e) {
      setRunError(describeError(e));
    } finally {
      setRunning(false);
      setConfirming(null);
    }
  }

  return (
    <div className="mt-4 animate-fade space-y-4 border-t border-line pt-4 text-sm">
      <p className="text-ink-2">
        {p.reachesTarget ? (
          <>
            This plan would free about{" "}
            <strong className="mx-0.5 text-3xl font-semibold tracking-[-0.02em] text-ink tabular-nums">
              {formatBytes(p.plannedBytes)}
            </strong>{" "}
            from {p.entries.length} {p.entries.length === 1 ? "item" : "items"}, reaching your{" "}
            {formatBytes(p.targetBytes)} goal.
          </>
        ) : (
          <>
            This plan would free{" "}
            <strong className="mx-0.5 text-3xl font-semibold tracking-[-0.02em] text-ink tabular-nums">
              {formatBytes(p.plannedBytes)}
            </strong>
            , which is <strong className="font-semibold text-warn">{formatBytes(p.shortfallBytes)} short</strong> of your{" "}
            {formatBytes(p.targetBytes)} goal.
          </>
        )}{" "}
        <span className="text-ink-3">
          ({formatBytes(p.availableBytes)} is available at or below {RISK[p.maxRisk].toLowerCase()}.)
        </span>
      </p>
      <Meter
        percent={percent(p.plannedBytes, p.targetBytes)}
        tone={p.reachesTarget ? "accent" : "warn"}
        label="Plan towards your goal"
        valueText={`${formatBytes(p.plannedBytes)} of ${formatBytes(p.targetBytes)}`}
      />
      {p.notes.map((n) => (
        <Callout key={n} tone="warn" role="note">
          {n}
        </Callout>
      ))}
      {p.entries.length > 0 && (
        <Rows ordered>
          {p.entries.map((e, i) => (
            <li key={e.path} className="space-y-0.5 py-2">
              <span className="flex items-center gap-3">
                <span className="w-5 shrink-0 text-xs text-ink-3 tabular-nums">{i + 1}.</span>
                <PathText path={e.path} className="w-0 flex-1" />
                <Badge tone={RISK_TONE[e.risk]}>{RISK[e.risk]}</Badge>
                <span className="w-24 shrink-0 text-right font-medium tabular-nums">{formatBytes(e.bytes)}</span>
              </span>
              <span className="block pl-8 text-xs text-ink-2 wrap-anywhere">
                {e.sourceName}. {e.why}
              </span>
              <span className="block pl-8 text-xs text-ink-3 wrap-anywhere">{e.onRemoval}</span>
            </li>
          ))}
        </Rows>
      )}
      {p.entries.length > 0 && !ran && (
        <div className="flex flex-wrap gap-2">
          <Button variant="warn" icon={Archive} onClick={() => setConfirming("quarantine")}>
            Move {p.entries.length} {p.entries.length === 1 ? "item" : "items"} to quarantine…
          </Button>
          {canDelete && (
            <Button variant="warn" icon={Trash2} onClick={() => setConfirming("delete")}>
              Delete now…
            </Button>
          )}
        </div>
      )}
      {runError && <ErrorNote message={runError} />}
      {ran && (
        <div className="space-y-2">
          {ran.parts.map((part) => (
            <div key={part.source} className="space-y-1">
              <p className="text-xs font-medium text-ink-3">{part.sourceName}</p>
              {part.run && <RunResult result={part.run} />}
              {part.deleted && (
                <p className="text-sm">
                  Deleted {part.deleted.deleted.length} {part.deleted.deleted.length === 1 ? "item" : "items"} ({formatBytes(part.deleted.bytesDeleted)}).
                  {part.deleted.skipped.length > 0 && ` ${part.deleted.skipped.length} left in place.`}
                </p>
              )}
              {part.error && <ErrorNote message={`Nothing was moved: ${part.error}`} />}
            </div>
          ))}
          <Note fine>
            {gainText(ran.freeGainedBytes)} This plan is now out of date. Make a new one to see what is left.
          </Note>
        </div>
      )}
      {confirming && (
        <ConfirmMove
          providerName="this plan"
          items={p.entries}
          busy={running}
          mode={confirming}
          onConfirm={() => void move()}
          onCancel={() => setConfirming(null)}
        />
      )}
      <div className="border-t border-line pt-4">
        <Subheading>What was looked at</Subheading>
        <ul className="space-y-1.5 text-xs text-ink-2 wrap-anywhere">
          {r.considered.map((c) => {
            const most = Math.max(...r.considered.map((x) => x.eligibleBytes), 1);
            return (
              <li key={c.source} className="grid grid-cols-[minmax(8rem,14rem)_1fr_5rem] items-center gap-3">
                <span className="truncate" title={c.note ?? undefined}>
                  {c.name} ({RISK[c.risk].toLowerCase()})
                </span>
                <Meter percent={percent(c.eligibleBytes, most)} tone={c.risk === "safe" ? "accent" : "neutral"} className="!h-1.5" />
                <span className="text-right tabular-nums">
                  {formatBytes(c.eligibleBytes)}
                  <span className="sr-only">
                    {" "}
                    in {c.eligibleItems} eligible {c.eligibleItems === 1 ? "item" : "items"}
                  </span>
                </span>
                {c.note && <span className="col-span-3 -mt-1 text-ink-3">{c.note}</span>}
              </li>
            );
          })}
        </ul>
        <Note fine className="mt-2">
          Only items that are old enough, not in use, not protected and fully verified are ever offered. Moving them
          needs your confirmation, and each item is checked again just before it moves.
        </Note>
      </div>
    </div>
  );
}
