import {
  AppWindow,
  Boxes,
  CircleHelp,
  Container,
  Eye,
  FileClock,
  FolderOpen,
  Gamepad2,
  Globe,
  Hammer,
  Package,
  Puzzle,
  ScrollText,
  ShieldCheck,
  SquareTerminal,
  Wrench,
  type LucideIcon,
} from "lucide-react";
import { useState } from "react";
import type { Category } from "../bindings/Category";
import type { PreviewResponse } from "../bindings/PreviewResponse";
import type { ProviderInfo } from "../bindings/ProviderInfo";
import { ByPlugin } from "../components/ByPlugin";
import { RecoveryPlanPanel } from "../components/RecoveryPlanPanel";
import { PreviewResult } from "../components/PreviewResult";
import { QuarantinePanel } from "../components/QuarantinePanel";
import { Button, Card, ErrorNote, Loading, PageHeader, Panel, Warning, type Tone } from "../components/ui";
import { CATEGORY } from "../lib/categories";
import { cx } from "../lib/cx";
import { formatDays } from "../lib/format";
import { describeError, ipc } from "../lib/ipc";
import { RISK, RISK_TONE } from "../lib/risk";
import { useCommand } from "../lib/useCommand";

const CATEGORY_ICON: Record<Category, LucideIcon> = {
  windows: AppWindow,
  applications: AppWindow,
  developerTools: Wrench,
  developerDependencies: Boxes,
  packageCaches: Package,
  buildArtifacts: Hammer,
  containers: Container,
  wsl: SquareTerminal,
  browsers: Globe,
  games: Gamepad2,
  logs: ScrollText,
  temporaryFiles: FileClock,
  userData: FolderOpen,
  unknown: CircleHelp,
};

const RISK_TEXT: Record<Tone, string> = {
  accent: "text-accent",
  neutral: "text-ink-2",
  warn: "text-warn",
  danger: "text-danger",
};

function ProviderCard({ info, onMoved }: { info: ProviderInfo; onMoved: () => void }) {
  const [state, setState] = useState<
    { s: "idle" } | { s: "loading" } | { s: "done"; response: PreviewResponse } | { s: "error"; message: string }
  >({ s: "idle" });
  const run = async () => {
    setState({ s: "loading" });
    try {
      setState({ s: "done", response: await ipc.cleanupPreview(info.id) });
    } catch (err) {
      setState({ s: "error", message: describeError(err) });
    }
  };
  return (
    <Panel
      title={info.plugin ? `Plugin: ${info.plugin.pluginName} by ${info.plugin.author}` : CATEGORY[info.category].label}
      icon={info.plugin ? Puzzle : CATEGORY_ICON[info.category]}
    >
      <div className="flex items-start gap-4">
        <div className="min-w-0 flex-1 space-y-1.5 text-sm wrap-anywhere">
          <h3 className="text-base font-semibold tracking-[-0.01em]">
            {info.plugin ? <ByPlugin inline>{info.name}</ByPlugin> : info.name}
          </h3>
          <p className={cx("flex items-center gap-1.5 text-xs font-medium", RISK_TEXT[RISK_TONE[info.risk]])}>
            <ShieldCheck className="size-3.5 shrink-0" aria-hidden />
            {RISK[info.risk]} · only items unchanged for {formatDays(info.minAgeDays)}
          </p>
          {info.plugin ? (
            <>
              <ByPlugin>{info.description}</ByPlugin>
              <ByPlugin>{info.onRemoval}</ByPlugin>
            </>
          ) : (
            <>
              <p className="text-ink-2">{info.description}</p>
              <p className="text-ink-3">{info.onRemoval}</p>
            </>
          )}
          {info.note && (
            <Warning>
              {info.canClean ? "" : "Analysis only. "}
              {info.note}
            </Warning>
          )}
        </div>
        <Button icon={Eye} onClick={() => void run()} disabled={state.s === "loading"}>
          {state.s === "done" ? "Preview again" : "Preview"}
        </Button>
      </div>
      {state.s === "loading" && (
        <div className="mt-4">
          <Loading />
        </div>
      )}
      {state.s === "error" && (
        <div className="mt-4">
          <ErrorNote message={state.message} />
        </div>
      )}
      {state.s === "done" && (
        <PreviewResult
          key={state.response.operationId}
          response={state.response}
          providerName={info.name}
          onRun={(paths) => ipc.cleanupRun(info.id, paths)}
          onMoved={onMoved}
        />
      )}
    </Panel>
  );
}

export function Cleanup() {
  const providers = useCommand(ipc.cleanupProviders);
  const [version, setVersion] = useState(0);
  return (
    <>
      <PageHeader title="Cleanup" subtitle="See exactly what a cleanup would remove, and why." />
      <Card className="mb-4 flex items-start gap-3 p-4 text-sm">
        <ShieldCheck className="mt-0.5 size-5 shrink-0 text-accent" aria-hidden />
        <div className="min-w-0 flex-1 space-y-1">
          <p className="text-ink-2">
            <span className="font-semibold text-ink">Nothing is removed without your confirmation.</span> A preview only
            reads folder listings and file dates. When you confirm, items move to a private quarantine folder on the
            same drive, where you can restore them for 14 days; after that they are deleted permanently.
          </p>
          <p className="text-xs leading-relaxed text-ink-3">
            Files in use are skipped. Which programs or projects an item belongs to is not shown yet.
          </p>
        </div>
      </Card>
      <div className="mb-4">
        <RecoveryPlanPanel onMoved={() => setVersion((v) => v + 1)} />
      </div>
      {providers.status === "loading" && <Loading />}
      {providers.status === "error" && <ErrorNote message={providers.message} />}
      {providers.status === "ok" && (
        <div className="stagger space-y-4">
          {providers.data.map((p) => (
            <ProviderCard key={p.id} info={p} onMoved={() => setVersion((v) => v + 1)} />
          ))}
        </div>
      )}
      <div className="mt-4">
        <QuarantinePanel version={version} />
      </div>
    </>
  );
}
