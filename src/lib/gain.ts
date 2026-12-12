import { formatBytes } from "./format";

/** What the drive really gained, as measured before and after; never the size of what moved. */
export function gainText(gained: number | null): string {
  if (gained === null) return "Free space could not be measured.";
  if (gained < 0) return `Free space changed by -${formatBytes(-gained)} (other programs wrote to the drive).`;
  return `Free space gained: ${formatBytes(gained)}.`;
}
