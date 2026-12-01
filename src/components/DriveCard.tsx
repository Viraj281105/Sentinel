import { AlertTriangle, HardDrive, Usb, Network, Disc, MemoryStick, HelpCircle } from "lucide-react";
import type { ReactNode } from "react";
import type { DriveTrend } from "../bindings/DriveTrend";
import type { Drive } from "../bindings/Drive";
import type { DriveKind } from "../bindings/DriveKind";
import { cx } from "../lib/cx";
import { formatBytes, formatDate, formatDelta, percent } from "../lib/format";
import { Badge, Card, Meter, Note, Stat } from "./ui";

const KIND: Record<DriveKind, { label: string; icon: typeof HardDrive }> = {
  fixed: { label: "Local disk", icon: HardDrive },
  removable: { label: "Removable", icon: Usb },
  network: { label: "Network drive", icon: Network },
  optical: { label: "Optical drive", icon: Disc },
  ramDisk: { label: "RAM disk", icon: MemoryStick },
  unknown: { label: "Unknown", icon: HelpCircle },
};

function driveName(d: Drive): string {
  const letter = d.root.replace(/\\$/, "");
  return d.label ? `${d.label} (${letter})` : `${KIND[d.kind].label} (${letter})`;
}

function statusText(d: Drive): string | null {
  switch (d.status.state) {
    case "ready":
      return null;
    case "noMedia":
      return "No media inserted.";
    case "notQueried":
      return d.kind === "unknown"
        ? "Windows reports no usable volume here."
        : "Not queried: network and optical drives can take a long time to respond.";
    case "error":
      return `Could not read this drive: ${d.status.message}`;
  }
}

export function DriveCard({ drive, action, trend }: { drive: Drive; action?: ReactNode; trend?: DriveTrend }) {
  const { icon: Icon, label: kindLabel } = KIND[drive.kind];
  const name = driveName(drive);
  const space = drive.space;
  const note = statusText(drive);
  const used = space ? percent(space.usedBytes, space.totalBytes) : 0;
  return (
    <Card as="article" className="p-5">
      <header className="mb-4 flex items-start gap-3">
        <span
          className={cx(
            "flex size-10 shrink-0 items-center justify-center rounded-control",
            space?.lowSpace ? "bg-warn-soft text-warn" : "bg-accent-soft text-accent",
          )}
        >
          <Icon className="size-5" aria-hidden />
        </span>
        <div className="min-w-0 flex-1">
          <h3 className="truncate font-semibold">{name}</h3>
          <p className="text-xs text-ink-3">
            {[kindLabel, drive.fileSystem, drive.isSystem ? "Windows installed here" : null]
              .filter(Boolean)
              .join(" · ")}
          </p>
        </div>
        {space?.lowSpace && (
          <Badge tone="warn" icon={AlertTriangle}>
            Low space
          </Badge>
        )}
        {action}
      </header>
      {space ? (
        <>
          <Meter
            percent={used}
            tone={space.lowSpace ? "warn" : "accent"}
            label={`${name} used space`}
            valueText={`${Math.round(used)}% used`}
            className="!h-2.5"
          />
          <dl className="mt-3 grid grid-cols-3 gap-2">
            <Stat label="Free" value={formatBytes(space.freeBytes)} />
            <Stat label="Used" value={formatBytes(space.usedBytes)} detail={`(${Math.round(used)}%)`} />
            <Stat label="Capacity" value={formatBytes(space.totalBytes)} />
          </dl>
          {trend && (
            <Note fine className="mt-3">
              Free space {formatDelta(trend.freeChangeBytes)} since {formatDate(trend.sinceMs)}
            </Note>
          )}
          {space.availableBytes < space.freeBytes && (
            <Note fine className="mt-2">
              {formatBytes(space.availableBytes)} available to you (disk quota applies).
            </Note>
          )}
        </>
      ) : (
        <Note>{note}</Note>
      )}
    </Card>
  );
}
