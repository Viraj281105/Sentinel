import { useState } from "react";
import type { QueryResult } from "../bindings/QueryResult";
import { describeError, ipc } from "./ipc";

/**
 * One read-only search of a saved analysis at a time. A new search replaces the last
 * answer, and a failed one leaves none, so an old answer is never read as the new one.
 */
export function useSavedQuery(scanId: number) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<QueryResult | null>(null);

  async function run(query: object) {
    setBusy(true);
    setError(null);
    try {
      setResult(await ipc.querySavedAnalysis(scanId, JSON.stringify(query)));
    } catch (e) {
      setResult(null);
      setError(describeError(e));
    } finally {
      setBusy(false);
    }
  }

  return { busy, error, result, run };
}
