import {
  Activity,
  Brush,
  Container,
  FolderGit2,
  HardDrive,
  Layers,
  LayoutDashboard,
  type LucideIcon,
  Package,
  Puzzle,
  Settings,
} from "lucide-react";

export type PageId =
  | "overview"
  | "storage"
  | "cleanup"
  | "software"
  | "dependencies"
  | "projects"
  | "containers"
  | "activity"
  | "plugins"
  | "settings";

/** Sidebar groups, in order. Settings sits apart at the bottom. */
export type NavGroup = "disk" | "developer" | "records" | "settings";

export const GROUP_LABEL: Record<NavGroup, string> = {
  disk: "Disk",
  developer: "Developer",
  records: "Records",
  settings: "Settings",
};

export interface PageDef {
  id: PageId;
  group: NavGroup;
  label: string;
  icon: LucideIcon;
  /** Roadmap phase that delivers this page; `null` once it is implemented. */
  plannedPhase: number | null;
  summary: string;
}

export const PAGES: PageDef[] = [
  { id: "overview", group: "disk", label: "Overview", icon: LayoutDashboard, plannedPhase: null, summary: "Drive health, reclaimable space and warnings." },
  { id: "storage", group: "disk", label: "Storage", icon: HardDrive, plannedPhase: null, summary: "Drive usage, category breakdown and drill-down into large directories." },
  { id: "cleanup", group: "disk", label: "Cleanup", icon: Brush, plannedPhase: null, summary: "Policy-checked cleanup with dry-run, quarantine and restore." },
  { id: "projects", group: "developer", label: "Projects", icon: FolderGit2, plannedPhase: null, summary: "Detected development projects, their artifacts and environments." },
  { id: "containers", group: "developer", label: "Containers", icon: Container, plannedPhase: null, summary: "Docker images, containers, volumes and WSL distributions (read-only)." },
  { id: "dependencies", group: "developer", label: "Dependencies", icon: Layers, plannedPhase: null, summary: "Runtimes, the projects that use them, and their disk footprint." },
  { id: "software", group: "developer", label: "Software", icon: Package, plannedPhase: null, summary: "Installed applications from the Windows uninstall registry (winget and Store apps are not included yet)." },
  { id: "activity", group: "records", label: "Activity", icon: Activity, plannedPhase: null, summary: "Audit log of every cleanup operation." },
  { id: "plugins", group: "records", label: "Plugins", icon: Puzzle, plannedPhase: null, summary: "Data-only plugins that describe more cleanup folders. Optional." },
  { id: "settings", group: "settings", label: "Settings", icon: Settings, plannedPhase: null, summary: "Protected locations, logging and preferences." },
];
