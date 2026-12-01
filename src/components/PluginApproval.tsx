import { Quote, ShieldCheck } from "lucide-react";
import type { Inspection } from "../bindings/Inspection";
import { formatBytes, formatDays } from "../lib/format";
import { RISK, RISK_TONE } from "../lib/risk";
import { Badge, Button, Callout, Fact, Facts, PathText, Rows } from "./ui";


/** Text the plugin wrote, set apart so it is never mistaken for Sentinel's own words. */
function ByPlugin({ children }: { children: string }) {
  return (
    <blockquote className="rounded-r-control border-l-4 border-dotted border-neutral bg-surface-2 px-3 py-1.5 text-ink-2 italic wrap-anywhere">
      <Quote className="mr-2 inline size-3 text-ink-3" aria-hidden />
      {children}
      <span className="ml-2 text-xs text-ink-3 not-italic">(written by the plugin)</span>
    </blockquote>
  );
}

/**
 * Everything a person needs to decide: who wrote it, exactly which folders on this computer it
 * points at, what it would offer right now, and a fingerprint of the file being approved.
 */
export function PluginApproval({
  inspection,
  busy,
  onApprove,
  onCancel,
}: {
  inspection: Inspection;
  busy: boolean;
  onApprove: () => void;
  onCancel: () => void;
}) {
  const p = inspection.plugin;
  return (
    <div className="space-y-4 text-sm">
      <Callout tone="accent" icon={ShieldCheck}>
        This plugin can only ask Sentinel to offer the folders below for cleanup. It cannot run code, use the network,
        or remove anything without your confirmation each time. Protected locations stay protected.
      </Callout>

      <Facts>
        <Fact term="Name" className="font-semibold wrap-anywhere">
          {p.name}
        </Fact>
        <Fact term="Author" className="wrap-anywhere">
          {p.author}
        </Fact>
        <Fact term="Version" className="wrap-anywhere">
          {p.version}
        </Fact>
        <Fact term="Identifier" className="font-mono text-xs break-all">
          {p.id}
        </Fact>
        <Fact term="Fingerprint (SHA-256)" className="font-mono text-xs break-all">
          {p.sha256}
        </Fact>
      </Facts>
      <ByPlugin>{p.description}</ByPlugin>

      {inspection.alreadyInstalled && (
        <Callout role="note">This exact plugin is already installed. There is nothing to approve.</Callout>
      )}
      {inspection.replaces && !inspection.alreadyInstalled && (
        <Callout tone="warn" role="note">
          This is a different file from the version {inspection.replaces.version} you have installed (fingerprint{" "}
          <span className="font-mono text-xs">{inspection.replaces.sha256.slice(0, 12)}…</span>). Approving replaces
          it. Compare the folders and risks below with what you approved before.
        </Callout>
      )}

      {p.providers.map((prov, i) => {
        const run = inspection.dryRuns[i];
        return (
          <section
            key={prov.id}
            aria-label={prov.name}
            className="space-y-3 rounded-control border border-line-strong p-4"
          >
            <h3 className="font-semibold wrap-anywhere">{prov.name}</h3>
            <ByPlugin>{prov.description}</ByPlugin>
            <Facts>
              <Fact term="Looks in" className="font-mono text-xs break-all">
                {prov.root ?? "(unavailable on this computer)"}
              </Fact>
              <Fact term="Offers items named" className="font-mono text-xs break-all">
                {prov.patterns.join(", ")}
              </Fact>
              <Fact term="Risk (limited by Sentinel)">
                <Badge tone={RISK_TONE[prov.risk]}>{RISK[prov.risk]}</Badge>
              </Fact>
              <Fact term="Only items unchanged for">{formatDays(prov.minAgeDays)}</Fact>
              <Fact term="If removed, it says">
                <ByPlugin>{prov.onRemoval}</ByPlugin>
              </Fact>
            </Facts>
            {run && (
              <div className="space-y-1 border-t border-line pt-3">
                <p className="wrap-anywhere">
                  <span className="font-semibold">Right now</span> ({run.root}):{" "}
                  {run.eligibleItems.toLocaleString()} {run.eligibleItems === 1 ? "item" : "items"},{" "}
                  {formatBytes(run.eligibleBytes)} would be offered. Nothing is moved by approving.
                </p>
                {run.items.length > 0 && (
                  <Rows className="text-xs">
                    {run.items.map((it) => (
                      <li key={it.path} className="flex gap-3 py-1">
                        <PathText path={it.path} className="w-0 flex-1" />
                        <span className="w-36 shrink-0 truncate text-ink-2 lg:w-64" title={it.verdict}>
                          {it.verdict}
                        </span>
                        <span className="w-20 shrink-0 text-right tabular-nums">{formatBytes(it.bytes)}</span>
                      </li>
                    ))}
                    {run.moreItems > 0 && (
                      <li className="py-1 text-ink-3">{run.moreItems.toLocaleString()} more not shown</li>
                    )}
                  </Rows>
                )}
              </div>
            )}
          </section>
        );
      })}

      <div className="flex justify-end gap-2">
        <Button onClick={onCancel} disabled={busy}>
          Cancel
        </Button>
        <Button variant="primary" onClick={onApprove} disabled={busy || inspection.alreadyInstalled} busy={busy}>
          {inspection.replaces ? "Approve and replace" : "Approve this plugin"}
        </Button>
      </div>
    </div>
  );
}
