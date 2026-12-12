import { useState } from "react";
import { Button } from "./ui";

export const PNPM_COMMAND = "pnpm store prune";

/**
 * pnpm's store is hard-linked into every project, so moving it frees little. pnpm's own command
 * removes only what no project uses. Sentinel never runs it: the person copies and runs it, then
 * asks for a fresh measurement.
 */
export function PnpmGuide({ onRemeasure }: { onRemeasure: () => void }) {
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [ran, setRan] = useState(false);

  async function copy() {
    try {
      await navigator.clipboard.writeText(PNPM_COMMAND);
      setCopied(true);
      setError(null);
    } catch {
      setError(
        "The command could not be copied. Select it and copy it by hand.",
      );
    }
  }

  return (
    <div className="mt-3 rounded-lg border border-line p-3 text-sm">
      <p className="text-ink-2">
        Run this in a terminal. It removes only packages no project uses any
        more:
      </p>
      <div className="mt-2 flex items-center gap-2">
        <code className="rounded bg-raised px-2 py-1 font-mono text-xs">
          {PNPM_COMMAND}
        </code>
        <Button size="sm" onClick={() => void copy()}>
          {copied ? "Copied" : "Copy"}
        </Button>
        <Button
          size="sm"
          onClick={() => {
            setRan(true);
            onRemeasure();
          }}
        >
          I ran it, measure again
        </Button>
      </div>
      {error && <p className="mt-1.5 text-xs text-danger">{error}</p>}
      {ran && (
        <p className="mt-1.5 text-xs text-ink-3">
          Measuring again; the size above is the new one.
        </p>
      )}
    </div>
  );
}
