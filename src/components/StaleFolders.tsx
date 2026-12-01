import { useState } from "react";
import { formatBytes } from "../lib/format";
import { useSavedQuery } from "../lib/useSavedQuery";
import { QueryResultView } from "./QueryResultView";
import { Button, ErrorNote, Note, Select } from "./ui";

const AGES = [30, 90, 180, 365];
const SIZES = [10 * 1024 ** 2, 100 * 1024 ** 2, 1024 ** 3];

/**
 * Folders nothing has changed in for a while, from the saved analysis. The form builds a
 * structured query that the app validates; it is read-only.
 */
export function StaleFolders({ scanId }: { scanId: number }) {
  const [days, setDays] = useState(90);
  const [minBytes, setMinBytes] = useState(SIZES[1]);
  const { busy, error, result, run } = useSavedQuery(scanId);
  const show = () => run({ target: "folders", olderThanDays: days, minBytes, sort: "sizeDesc", limit: 50 });

  return (
    <div className="space-y-3">
      <Note>
        Folders where nothing inside has changed for a while, as of this analysis. This only lists them; a folder that has
        not changed is not necessarily unneeded.
      </Note>
      <form
        className="flex flex-wrap items-center gap-3 text-sm"
        onSubmit={(e) => {
          e.preventDefault();
          if (!busy) void show();
        }}
      >
        <label className="flex items-center gap-2">
          Not changed for
          <Select value={days} onChange={(e) => setDays(Number(e.target.value))}>
            {AGES.map((d) => (
              <option key={d} value={d}>
                {d} days
              </option>
            ))}
          </Select>
        </label>
        <label className="flex items-center gap-2">
          and at least
          <Select value={minBytes} onChange={(e) => setMinBytes(Number(e.target.value))}>
            {SIZES.map((b) => (
              <option key={b} value={b}>
                {formatBytes(b)}
              </option>
            ))}
          </Select>
        </label>
        <Button type="submit" busy={busy} disabled={busy}>
          Show folders
        </Button>
      </form>
      {error && <ErrorNote message={error} />}
      {result && <QueryResultView result={result} outermostOnly />}
    </div>
  );
}
