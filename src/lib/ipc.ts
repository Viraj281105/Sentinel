// Typed wrappers around Tauri commands. Types come from Rust via ts-rs
// (src/bindings); never hand-write a type that crosses the IPC boundary.
import { invoke } from "@tauri-apps/api/core";
import type { BinContents } from "../bindings/BinContents";
import type { AnomalyReport } from "../bindings/AnomalyReport";
import type { AppInfo } from "../bindings/AppInfo";
import type { AuditEntry } from "../bindings/AuditEntry";
import type { AuditIntegrity } from "../bindings/AuditIntegrity";
import type { CacheRoots } from "../bindings/CacheRoots";
import type { CleanupRunResponse } from "../bindings/CleanupRunResponse";
import type { DeleteRunResponse } from "../bindings/DeleteRunResponse";
import type { DirListing } from "../bindings/DirListing";
import type { DependencyGraph } from "../bindings/DependencyGraph";
import type { DockerOverview } from "../bindings/DockerOverview";
import type { Drive } from "../bindings/Drive";
import type { DriveHistory } from "../bindings/DriveHistory";
import type { DriveTrend } from "../bindings/DriveTrend";
import type { FolderHistory } from "../bindings/FolderHistory";
import type { GrowthHistory } from "../bindings/GrowthHistory";
import type { JvmAnalysis } from "../bindings/JvmAnalysis";
import type { LargeFileView } from "../bindings/LargeFileView";
import type { ManifestEntry } from "../bindings/ManifestEntry";
import type { PlanRunResponse } from "../bindings/PlanRunResponse";
import type { Preferences } from "../bindings/Preferences";
import type { Inspection } from "../bindings/Inspection";
import type { PluginSummary } from "../bindings/PluginSummary";
import type { GrowthCauses } from "../bindings/GrowthCauses";
import type { PurgeResponse } from "../bindings/PurgeResponse";
import type { PreviewResponse } from "../bindings/PreviewResponse";
import type { RepoWorktrees } from "../bindings/RepoWorktrees";
import type { ReclaimGuide } from "../bindings/ReclaimGuide";
import type { RemeasureResult } from "../bindings/RemeasureResult";
import type { DockerPoint } from "../bindings/DockerPoint";
import type { ProjectSearch } from "../bindings/ProjectSearch";
import type { ProtectedLocation } from "../bindings/ProtectedLocation";
import type { ProviderInfo } from "../bindings/ProviderInfo";
import type { QuarantineContents } from "../bindings/QuarantineContents";
import type { QueryResult } from "../bindings/QueryResult";
import type { RecoveryPlan } from "../bindings/RecoveryPlan";
import type { Risk } from "../bindings/Risk";
import type { RuntimeInventory } from "../bindings/RuntimeInventory";
import type { SoftwareInventory } from "../bindings/SoftwareInventory";
import type { WatchStatus } from "../bindings/WatchStatus";
import type { WslInventory } from "../bindings/WslInventory";
import type { ScanStatus } from "../bindings/ScanStatus";

// Fallible commands reject with a `CommandError` ({ kind, message }).
export const ipc = {
  appInfo: () => invoke<AppInfo>("app_info"),
  protectedLocations: () => invoke<ProtectedLocation[]>("protected_locations"),
  listDrives: () => invoke<Drive[]>("list_drives"),
  driveTrends: () => invoke<DriveTrend[]>("drive_trends"),
  driveHistory: () => invoke<DriveHistory[]>("drive_history"),
  startScan: (root: string) => invoke<number>("start_scan", { root }),
  anomalyReport: (scanId?: number, baselineId?: number) =>
    invoke<AnomalyReport>("anomaly_report", { scanId, baselineId }),
  growthHistory: (scanId?: number) =>
    invoke<GrowthHistory>("growth_history", { scanId }),
  folderHistory: (scanId: number, node: number) =>
    invoke<FolderHistory>("folder_history", { scanId, node }),
  updateScan: () => invoke<number>("update_scan"),
  watchStatus: () => invoke<WatchStatus>("watch_status"),
  querySavedAnalysis: (scanId: number, queryJson: string) =>
    invoke<QueryResult>("query_saved_analysis", { scanId, queryJson }),
  planRecovery: (targetBytes: number, maxRisk: Risk) =>
    invoke<RecoveryPlan>("plan_recovery", { targetBytes, maxRisk }),
  runRecoveryPlan: (
    approved: { source: string; path: string }[],
    del = false,
    confirmation: string | null = null,
  ) =>
    invoke<PlanRunResponse>("run_recovery_plan", {
      approved,
      delete: del,
      confirmation,
    }),
  preferences: () => invoke<Preferences>("preferences"),
  setPreferences: (preferences: Preferences) =>
    invoke<Preferences>("set_preferences", { preferences }),
  pluginsList: () => invoke<PluginSummary[]>("plugins_list"),
  pluginInspect: (file: string) =>
    invoke<Inspection>("plugin_inspect", { file }),
  pluginInstall: (sha256: string) =>
    invoke<PluginSummary>("plugin_install", { sha256 }),
  pluginSetEnabled: (id: string, enabled: boolean) =>
    invoke<null>("plugin_set_enabled", { id, enabled }),
  pluginRemove: (id: string) => invoke<null>("plugin_remove", { id }),
  cancelScan: (id: number) => invoke<boolean>("cancel_scan", { id }),
  scanStatus: () => invoke<ScanStatus>("scan_status"),
  scanListing: (scanId: number, node: number) =>
    invoke<DirListing>("scan_listing", { scanId, node }),
  scanLargestFiles: (scanId: number) =>
    invoke<LargeFileView[]>("scan_largest_files", { scanId }),
  cleanupProviders: () => invoke<ProviderInfo[]>("cleanup_providers"),
  cacheRoots: () => invoke<CacheRoots>("cache_roots"),
  cacheRootApprove: (path: string) =>
    invoke<CacheRoots>("cache_root_approve", { path }),
  cacheRootForget: (path: string) =>
    invoke<CacheRoots>("cache_root_forget", { path }),
  cleanupPreview: (provider: string) =>
    invoke<PreviewResponse>("cleanup_preview", { provider }),
  auditLog: (limit: number, before: number | null = null) =>
    invoke<AuditEntry[]>("audit_log", { limit, before }),
  auditVerify: () => invoke<AuditIntegrity>("audit_verify"),
  projectSearches: () => invoke<ProjectSearch[]>("project_searches"),
  staleGitWorktrees: () => invoke<RepoWorktrees[]>("stale_git_worktrees"),
  reclaimGuide: () => invoke<ReclaimGuide>("reclaim_guide"),
  recycleBinStatus: (drive: string) =>
    invoke<BinContents>("recycle_bin_status", { drive }),
  recycleBinEmpty: (drive: string, confirmation: string) =>
    invoke<BinContents>("recycle_bin_empty", { drive, confirmation }),
  reclaimRemeasure: (beforeBytes: number, stepsRan: string[]) =>
    invoke<RemeasureResult>("reclaim_remeasure", { beforeBytes, stepsRan }),
  dockerHistory: (days: number) =>
    invoke<DockerPoint[]>("docker_history", { days }),
  findProjects: (root: string) =>
    invoke<ProjectSearch>("find_projects", { root }),
  removeProjectSearch: (root: string) =>
    invoke<boolean>("remove_project_search", { root }),
  jvmCaches: () => invoke<JvmAnalysis>("jvm_caches"),
  dockerOverview: () => invoke<DockerOverview>("docker_overview"),
  wslDistros: () => invoke<WslInventory>("wsl_distros"),
  softwareInventory: () => invoke<SoftwareInventory>("software_inventory"),
  dependencyGraph: () => invoke<DependencyGraph>("dependency_graph"),
  runtimeInventory: () => invoke<RuntimeInventory>("runtime_inventory"),
  projectCleanupPreview: (projects: string[], provider: string | null = null) =>
    invoke<PreviewResponse>("project_cleanup_preview", { projects, provider }),
  projectCleanupRun: (
    projects: string[],
    approved: string[],
    provider: string | null = null,
  ) =>
    invoke<CleanupRunResponse>("project_cleanup_run", {
      projects,
      approved,
      provider,
    }),
  cleanupRun: (provider: string, approved: string[]) =>
    invoke<CleanupRunResponse>("cleanup_run", { provider, approved }),
  cleanupDeleteRun: (
    provider: string,
    approved: string[],
    confirmation: string,
  ) =>
    invoke<DeleteRunResponse>("cleanup_delete_run", {
      provider,
      approved,
      confirmation,
    }),
  projectDeleteRun: (
    projects: string[],
    approved: string[],
    confirmation: string,
    provider: string | null = null,
  ) =>
    invoke<DeleteRunResponse>("project_delete_run", {
      projects,
      approved,
      confirmation,
      provider,
    }),
  growthCauses: (scanId: number | null = null) =>
    invoke<GrowthCauses>("growth_causes", { scanId }),
  quarantineContents: () => invoke<QuarantineContents>("quarantine_contents"),
  quarantineRestore: (operationId: string, index: number) =>
    invoke<ManifestEntry>("quarantine_restore", { operationId, index }),
  quarantinePurge: (operationId: string, confirmation: string) =>
    invoke<PurgeResponse>("quarantine_purge", { operationId, confirmation }),
};

/** Turn whatever a rejected command produced into text a person can read. */
export function describeError(err: unknown): string {
  if (typeof err === "string") return err;
  if (err instanceof Error) return err.message;
  if (err && typeof err === "object" && "message" in err)
    return String(err.message);
  return "An unexpected error occurred.";
}
