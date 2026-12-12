// A fake backend for looking at the interface in an ordinary browser (`npm run dev`, then
// open http://localhost:1420). Loaded only by the dev server when the page is not inside
// Tauri; the production build never includes it (see main.tsx). Every figure here is made up
// and exists only so that each page has something to draw.
import { mockIPC } from "@tauri-apps/api/mocks";
import { emit } from "@tauri-apps/api/event";
import type { AnomalyReport } from "../bindings/AnomalyReport";
import type { AuditEntry } from "../bindings/AuditEntry";
import type { DirListing } from "../bindings/DirListing";
import type { DockerOverview } from "../bindings/DockerOverview";
import type { Drive } from "../bindings/Drive";
import type { DriveHistory } from "../bindings/DriveHistory";
import type { GrowthHistory } from "../bindings/GrowthHistory";
import type { JvmAnalysis } from "../bindings/JvmAnalysis";
import type { Manifest } from "../bindings/Manifest";
import type { LargeFileView } from "../bindings/LargeFileView";
import type { Preferences } from "../bindings/Preferences";
import type { PreviewResponse } from "../bindings/PreviewResponse";
import type { ProjectSearch } from "../bindings/ProjectSearch";
import type { ProviderInfo } from "../bindings/ProviderInfo";
import type { QuarantineContents } from "../bindings/QuarantineContents";
import type { QueryResult } from "../bindings/QueryResult";
import type { RecoveryPlan } from "../bindings/RecoveryPlan";
import type { RuntimeInventory } from "../bindings/RuntimeInventory";
import type { SavedScan } from "../bindings/SavedScan";
import type { SoftwareInventory } from "../bindings/SoftwareInventory";
import type { WslInventory } from "../bindings/WslInventory";
import type { DependencyGraph } from "../bindings/DependencyGraph";

const GB = 1024 ** 3;
const MB = 1024 ** 2;
const DAY = 86_400_000;
const now = Date.now();

const drives: Drive[] = [
  {
    root: "C:\\",
    kind: "fixed",
    label: "Windows",
    fileSystem: "NTFS",
    isSystem: true,
    status: { state: "ready" },
    space: {
      totalBytes: 476 * GB,
      usedBytes: 431 * GB,
      freeBytes: 45 * GB,
      availableBytes: 45 * GB,
      lowSpace: false,
    },
  },
  {
    root: "D:\\",
    kind: "fixed",
    label: "Data",
    fileSystem: "NTFS",
    isSystem: false,
    status: { state: "ready" },
    space: {
      totalBytes: 931 * GB,
      usedBytes: 612 * GB,
      freeBytes: 319 * GB,
      availableBytes: 319 * GB,
      lowSpace: false,
    },
  },
  {
    root: "E:\\",
    kind: "removable",
    label: "Backup",
    fileSystem: "exFAT",
    isSystem: false,
    status: { state: "ready" },
    space: {
      totalBytes: 238 * GB,
      usedBytes: 221 * GB,
      freeBytes: 17 * GB,
      availableBytes: 17 * GB,
      lowSpace: true,
    },
  },
];

const history: DriveHistory[] = drives.map((d) => ({
  root: d.root,
  points: Array.from({ length: 24 }, (_, i) => {
    const free =
      (d.space?.freeBytes ?? 0) +
      (24 - i) * 0.6 * GB +
      Math.sin(i / 2) * 2 * GB;
    return {
      takenAtMs: now - (24 - i) * 1.2 * DAY,
      freeBytes: free,
      totalBytes: d.space?.totalBytes ?? 0,
    };
  }),
}));

const categories: SavedScan["categories"] = [
  { category: "windows", bytes: 38 * GB },
  { category: "applications", bytes: 96 * GB },
  { category: "developerDependencies", bytes: 64 * GB },
  { category: "packageCaches", bytes: 41 * GB },
  { category: "containers", bytes: 27 * GB },
  { category: "wsl", bytes: 23 * GB },
  { category: "buildArtifacts", bytes: 18 * GB },
  { category: "games", bytes: 52 * GB },
  { category: "browsers", bytes: 6 * GB },
  { category: "temporaryFiles", bytes: 9 * GB },
  { category: "userData", bytes: 31 * GB },
  { category: "unknown", bytes: 26 * GB },
];

const lastScan: SavedScan = {
  scanId: 7,
  root: "C:\\",
  finishedAtMs: now - 2 * 3600_000,
  stats: {
    dirs: 312_480,
    files: 1_408_221,
    totalBytes: 431 * GB,
    totalLogicalBytes: 440 * GB,
    accessDenied: 112,
    errors: 0,
    linksSkipped: 38,
    excluded: 0,
    cancelled: false,
    truncated: false,
    elapsedMs: 9_400,
  },
  minFolderBytes: 64 * MB,
  previous: { scanId: 6, finishedAtMs: now - 3 * DAY, totalBytes: 424 * GB },
  categories,
};

const cls = (
  category: SavedScan["categories"][number]["category"],
  reason: string,
) => ({ category, rule: "mock", reason });

function listing(node: number): DirListing {
  const children: DirListing["children"] = [
    {
      id: 10,
      name: "Users",
      totalBytes: 182 * GB,
      fileCount: 640_000,
      hasChildren: true,
      status: { state: "complete" },
      classification: null,
      previousBytes: 176 * GB,
    },
    {
      id: 11,
      name: "Program Files",
      totalBytes: 74 * GB,
      fileCount: 210_000,
      hasChildren: true,
      status: { state: "complete" },
      classification: cls("applications", "Installed programs"),
      previousBytes: 74 * GB,
    },
    {
      id: 12,
      name: "Windows",
      totalBytes: 38 * GB,
      fileCount: 290_000,
      hasChildren: true,
      status: { state: "accessDenied" },
      classification: cls("windows", "The Windows folder"),
      previousBytes: 37 * GB,
    },
    {
      id: 13,
      name: "Program Files (x86)",
      totalBytes: 22 * GB,
      fileCount: 80_000,
      hasChildren: true,
      status: { state: "complete" },
      classification: cls("applications", "Installed programs"),
      previousBytes: 22 * GB,
    },
    {
      id: 14,
      name: "ProgramData",
      totalBytes: 19 * GB,
      fileCount: 60_000,
      hasChildren: true,
      status: { state: "complete" },
      classification: null,
      previousBytes: 18 * GB,
    },
    {
      id: 15,
      name: "Games",
      totalBytes: 52 * GB,
      fileCount: 30_000,
      hasChildren: true,
      status: { state: "complete" },
      classification: cls("games", "Game library"),
      previousBytes: 52 * GB,
    },
  ];
  return {
    scanId: 7,
    node,
    crumbs: [{ id: 0, name: "C:\\" }],
    totalBytes: 431 * GB,
    filesBytes: 12 * GB,
    filesHere: 9,
    status: { state: "complete" },
    classification: null,
    children,
    hiddenChildren: 14,
    hiddenBytes: 2 * GB,
    comparedTo: lastScan.previous,
    previousTotalBytes: 424 * GB,
  };
}

const largest: LargeFileView[] = [
  {
    path: "C:\\Users\\dev\\AppData\\Local\\Docker\\wsl\\disk\\docker_data.vhdx",
    bytes: 19.8 * GB,
    logicalBytes: 19.8 * GB,
    classification: cls("containers", "Docker disk"),
  },
  {
    path: "C:\\pagefile.sys",
    bytes: 16 * GB,
    logicalBytes: 16 * GB,
    classification: cls("windows", "Page file"),
  },
  {
    path: "C:\\Users\\dev\\AppData\\Local\\Packages\\Ubuntu\\LocalState\\ext4.vhdx",
    bytes: 2.6 * GB,
    logicalBytes: 2.6 * GB,
    classification: cls("wsl", "WSL disk"),
  },
  {
    path: "C:\\Users\\dev\\Downloads\\ubuntu-24.04.iso",
    bytes: 5.7 * GB,
    logicalBytes: 5.7 * GB,
    classification: null,
  },
];

const providers: ProviderInfo[] = [
  {
    id: "temp",
    name: "Temporary files",
    category: "temporaryFiles",
    risk: "safe",
    description: "Files programs left in your temporary folder.",
    onRemoval: "Programs recreate what they need.",
    minAgeDays: 7,
    canClean: true,
    rebuildable: false,
    perItemApproval: false,
    note: null,
    plugin: null,
  },
  {
    id: "npm-cache",
    name: "npm cache",
    category: "packageCaches",
    risk: "safe",
    description: "Packages npm downloaded before.",
    onRemoval: "npm downloads them again when needed.",
    minAgeDays: 1,
    canClean: true,
    rebuildable: true,
    perItemApproval: false,
    note: null,
    plugin: null,
  },
  {
    id: "yarn-cache",
    name: "Yarn cache",
    category: "packageCaches",
    risk: "safe",
    description: "Packages Yarn downloaded before.",
    onRemoval: "Yarn downloads them again when needed.",
    minAgeDays: 1,
    canClean: true,
    rebuildable: true,
    perItemApproval: false,
    note: null,
    plugin: null,
  },
  {
    id: "pip-cache",
    name: "pip cache",
    category: "packageCaches",
    risk: "lowRisk",
    description: "Wheels pip downloaded or built.",
    onRemoval: "pip downloads or builds them again.",
    minAgeDays: 1,
    canClean: true,
    rebuildable: true,
    perItemApproval: false,
    note: null,
    plugin: null,
  },
  {
    id: "pnpm-store",
    name: "pnpm store",
    category: "packageCaches",
    risk: "mediumRisk",
    description: "pnpm's shared package store.",
    onRemoval: "Projects need a fresh install.",
    minAgeDays: 1,
    canClean: false,
    rebuildable: false,
    perItemApproval: false,
    note: "Use pnpm store prune instead.",
    plugin: null,
  },
];

function preview(provider: string): PreviewResponse {
  const info =
    providers.find((p) => p.id === provider) ?? (providers[0] as ProviderInfo);
  const items = Array.from({ length: 6 }, (_, i) => ({
    path: `C:\\Users\\dev\\AppData\\Local\\${info.name.replace(/ /g, "")}\\item-${i + 1}`,
    kind: "folder" as const,
    bytes: (6 - i) * 180 * MB,
    freeableBytes: (6 - i) * 180 * MB,
    files: 120 * (6 - i),
    newestModifiedMs: now - (i + 3) * DAY,
    decision:
      i === 5
        ? { state: "tooRecent" as const, newestModifiedMs: now - DAY / 2 }
        : { state: "eligible" as const },
  }));
  const eligible = items.filter((i) => i.decision.state === "eligible");
  return {
    operationId: `op-${provider}-${Math.random().toString(36).slice(2, 7)}`,
    auditSeq: 42,
    preview: {
      provider: info,
      dryRun: true,
      generatedAtMs: now,
      roots: [
        { state: "scanned", path: "C:\\Users\\dev\\AppData\\Local\\Temp" },
      ],
      items,
      eligibleBytes: eligible.reduce((s, i) => s + i.bytes, 0),
      eligibleFiles: eligible.reduce((s, i) => s + i.files, 0),
      eligibleItems: eligible.length,
      incomplete: false,
    },
  };
}

const plan = (
  target: number,
  maxRisk: RecoveryPlan["plan"]["maxRisk"],
): RecoveryPlan => ({
  generatedAtMs: now,
  considered: [
    {
      source: "npm-cache",
      name: "npm cache",
      risk: "safe",
      rebuildable: true,
      eligibleItems: 412,
      eligibleBytes: 5.6 * GB,
      note: null,
    },
    {
      source: "yarn-cache",
      name: "Yarn cache",
      risk: "safe",
      rebuildable: true,
      eligibleItems: 88,
      eligibleBytes: 0.6 * GB,
      note: null,
    },
    {
      source: "temp",
      name: "Temporary files",
      risk: "safe",
      rebuildable: true,
      eligibleItems: 1142,
      eligibleBytes: 6.9 * GB,
      note: null,
    },
    {
      source: "pip-cache",
      name: "pip cache",
      risk: "lowRisk",
      rebuildable: true,
      eligibleItems: 61,
      eligibleBytes: 0.4 * GB,
      note: null,
    },
    {
      source: "projects",
      name: "Inactive projects",
      risk: "lowRisk",
      rebuildable: true,
      eligibleItems: 3,
      eligibleBytes: 1.15 * GB,
      note: null,
    },
  ],
  plan: {
    targetBytes: target,
    maxRisk,
    entries: [
      {
        source: "temp",
        sourceName: "Temporary files",
        path: "C:\\Users\\dev\\AppData\\Local\\Temp\\build-1",
        kind: "folder",
        bytes: 4.1 * GB,
        risk: "safe",
        onRemoval: "Recreated when needed.",
        why: "Safe, largest first.",
        runningBytes: 4.1 * GB,
      },
      {
        source: "npm-cache",
        sourceName: "npm cache",
        path: "C:\\Users\\dev\\AppData\\Local\\npm-cache\\_cacache",
        kind: "folder",
        bytes: 3.2 * GB,
        risk: "safe",
        onRemoval: "npm downloads again.",
        why: "Safe, finishes the plan.",
        runningBytes: 7.3 * GB,
      },
    ],
    plannedBytes: 7.3 * GB,
    reachesTarget: target <= 7.3 * GB,
    shortfallBytes: Math.max(0, target - 7.3 * GB),
    availableBytes: 13.1 * GB,
    aboveCeilingBytes: 1.55 * GB,
    aboveCeilingItems: 64,
    notes: [],
  },
});

const quarantine: QuarantineContents = {
  purgePaused: false,
  root: "C:\\Users\\dev\\AppData\\Local\\Sentinel\\.sentinel-quarantine",
  problems: [],
  operations: [
    {
      version: 1,
      volume: "c:",
      seal: null,
      operationId: "op-temp-1",
      provider: "temp",
      user: "dev",
      createdAtMs: now - 2 * DAY,
      expiresAtMs: now + 12 * DAY,
      entries: [
        {
          index: 0,
          originalPath: "C:\\Users\\dev\\AppData\\Local\\Temp\\old-build",
          kind: "folder",
          bytes: 1.2 * GB,
          files: 3400,
          status: { state: "quarantined" },
        },
        {
          index: 1,
          originalPath: "C:\\Users\\dev\\AppData\\Local\\Temp\\installer.msi",
          kind: "file",
          bytes: 320 * MB,
          files: 1,
          status: { state: "restored" },
        },
      ],
    },
  ],
};

const firstOp = quarantine.operations[0] as Manifest;

const audit: AuditEntry[] = [
  ["preview", "temp", 6, 3.1 * GB, "noChanges"],
  ["quarantine", "temp", 2, 1.5 * GB, "succeeded"],
  ["restore", "temp", 1, 320 * MB, "succeeded"],
  ["preview", "npm-cache", 412, 5.6 * GB, "noChanges"],
  ["plugin", null, 0, 0, "succeeded"],
].map(([kind, provider, items, bytes, outcome], i) => ({
  seq: 40 - i,
  atMs: now - i * 7 * 3600_000,
  operationId: `op-${i}`,
  kind: kind as AuditEntry["kind"],
  provider: provider as string | null,
  user: "dev",
  items: items as number,
  bytes: bytes as number,
  policy: "default",
  approval:
    kind === "quarantine" || kind === "restore"
      ? "userApproved"
      : "notRequired",
  outcome: outcome as AuditEntry["outcome"],
  errors: [],
  details: {},
  hash: "ab12cd34",
}));

const project = (
  name: string,
  eco: "node" | "rust" | "python",
  days: number,
  artifactGb: number,
) => ({
  path: `D:\\Projects\\${name}`,
  name,
  ecosystems: [eco],
  packageManagers:
    eco === "node"
      ? ["npm" as const]
      : eco === "rust"
        ? ["cargo" as const]
        : ["pip" as const],
  markers: [
    eco === "node"
      ? "package.json"
      : eco === "rust"
        ? "Cargo.toml"
        : "pyproject.toml",
  ],
  runtimes: [],
  git: true,
  lastActivityMs: now - days * DAY,
  totalBytes: artifactGb * GB + 40 * MB,
  artifacts: [
    {
      kind:
        eco === "node"
          ? ("nodeModules" as const)
          : eco === "rust"
            ? ("cargoTarget" as const)
            : ("pythonVenv" as const),
      path: `D:\\Projects\\${name}\\${eco === "node" ? "node_modules" : eco === "rust" ? "target" : ".venv"}`,
      bytes: artifactGb * GB,
      restoredBy:
        eco === "node"
          ? "npm install"
          : eco === "rust"
            ? "cargo build"
            : "pip install",
    },
  ],
  warnings: [],
});

const projects: ProjectSearch[] = [
  {
    root: "D:\\Projects",
    searchedAtMs: now - DAY,
    detection: {
      root: "D:\\Projects",
      projects: [
        project("Sentinel", "rust", 0, 6.2),
        project("Portfolio", "node", 140, 0.6),
        project("StockMind", "python", 210, 1.1),
        project("DailyTracker", "node", 12, 0.4),
        project("LexGuard", "node", 95, 0.8),
      ],
      foldersVisited: 4200,
      truncated: false,
      cancelled: false,
      errors: [],
      elapsedMs: 820,
    },
  },
];

const docker: DockerOverview = {
  state: "running",
  cliPath: "C:\\Program Files\\Docker\\Docker\\resources\\bin\\docker.exe",
  serverVersion: "29.1.0",
  usage: [
    {
      kind: "Images",
      total: 3,
      active: 1,
      sizeBytes: 6.2 * GB,
      reclaimableBytes: 4.8 * GB,
    },
    {
      kind: "Containers",
      total: 2,
      active: 1,
      sizeBytes: 120 * MB,
      reclaimableBytes: 20 * MB,
    },
    {
      kind: "Local Volumes",
      total: 2,
      active: 1,
      sizeBytes: 51 * MB,
      reclaimableBytes: 51 * MB,
    },
    {
      kind: "Build Cache",
      total: 23,
      active: 0,
      sizeBytes: 5.6 * GB,
      reclaimableBytes: 0,
    },
  ],
  containers: [
    {
      id: "a1",
      name: "postgres-dev",
      image: "postgres:17",
      state: "running",
      status: "Up 3 hours",
    },
    {
      id: "b2",
      name: "redis-old",
      image: "redis:7",
      state: "exited",
      status: "Exited (0) 2 weeks ago",
    },
  ],
  images: [
    {
      id: "i1",
      repository: "postgres",
      tag: "17",
      sizeBytes: 1.4 * GB,
      created: "3 weeks ago",
      dangling: false,
      containers: 1,
    },
    {
      id: "i2",
      repository: "node",
      tag: "24",
      sizeBytes: 1.1 * GB,
      created: "2 months ago",
      dangling: false,
      containers: 0,
    },
    {
      id: "i3",
      repository: "<none>",
      tag: "<none>",
      sizeBytes: 3.7 * GB,
      created: "4 months ago",
      dangling: true,
      containers: 0,
    },
  ],
  volumes: [
    {
      name: "pgdata",
      driver: "local",
      sizeBytes: 48 * MB,
      links: 1,
      composeProject: "api",
    },
    {
      name: "scratch",
      driver: "local",
      sizeBytes: 3 * MB,
      links: 0,
      composeProject: null,
    },
  ],
  buildCache: [],
  warnings: [],
  prunePreview: {
    categories: [
      {
        id: "images",
        title: "Dangling images",
        command: "docker image prune",
        risk: "low",
        items: [
          { label: "<none>:<none>", detail: "4 months ago", bytes: 3.7 * GB },
        ],
        itemBytes: 3.7 * GB,
        dockerReclaimableBytes: 4.8 * GB,
        caution: "Only untagged images.",
      },
      {
        id: "volumes",
        title: "Unused volumes",
        command: "docker volume prune",
        risk: "high",
        items: [{ label: "scratch", detail: "no containers", bytes: 3 * MB }],
        itemBytes: 3 * MB,
        dockerReclaimableBytes: 51 * MB,
        caution: "Volumes hold data; check before removing.",
      },
    ],
  },
};

const wsl: WslInventory = {
  totalDiskBytes: 23.5 * GB,
  warnings: [],
  distros: [
    {
      name: "docker-desktop",
      version: 2,
      isDefault: false,
      dockerDesktop: true,
      basePath: "C:\\Users\\dev\\AppData\\Local\\Docker\\wsl",
      disks: [
        {
          path: "C:\\Users\\dev\\AppData\\Local\\Docker\\wsl\\disk\\docker_data.vhdx",
          bytes: 19.8 * GB,
          modifiedMs: now - DAY,
        },
      ],
      diskBytes: 20.9 * GB,
    },
    {
      name: "Ubuntu",
      version: 2,
      isDefault: true,
      dockerDesktop: false,
      basePath: "C:\\Users\\dev\\AppData\\Local\\Packages\\Ubuntu\\LocalState",
      disks: [
        {
          path: "C:\\Users\\dev\\AppData\\Local\\Packages\\Ubuntu\\LocalState\\ext4.vhdx",
          bytes: 2.6 * GB,
          modifiedMs: now - 4 * DAY,
        },
      ],
      diskBytes: 2.6 * GB,
    },
  ],
};

const software: SoftwareInventory = {
  software: [
    ["Visual Studio Code", "1.108.0", "Microsoft Corporation", 420 * MB],
    ["Docker Desktop", "4.52.0", "Docker Inc.", 3.1 * GB],
    ["Steam", "2.10.91.91", "Valve Corporation", null],
    ["Git", "2.52.0", "The Git Development Community", 320 * MB],
    ["Node.js", "24.19.0", "Node.js Foundation", 110 * MB],
    ["Python 3.11.9", "3.11.9", "Python Software Foundation", 180 * MB],
  ].map(([name, version, publisher, bytes], i) => ({
    name: name as string,
    version: version as string,
    publisher: publisher as string,
    scope: i % 2 ? "user" : "machine",
    installDate: "2026-10-0" + ((i % 9) + 1),
    reportedBytes: bytes as number | null,
    installLocation: null,
    msi: i % 3 === 0,
    key: `k${i}`,
  })),
  storeApps: [
    {
      name: "Windows Terminal",
      identity: "Microsoft.WindowsTerminal",
      version: "1.23",
      architecture: "x64",
      kind: "app",
      rootFolder: null,
    },
  ],
  storeSkipped: 62,
  skipped: 475,
  reportedBytes: 4.1 * GB,
  warnings: [],
};

const runtimes: RuntimeInventory = {
  projectsRead: 5,
  warnings: [],
  unmet: [],
  installed: [
    {
      runtime: "node",
      version: "24.19.0",
      label: "Node.js",
      installedBy: "nvm-windows",
      path: "C:\\nvm\\v24.19.0",
      bytes: 110 * MB,
      usedBy: [],
    },
    {
      runtime: "python",
      version: "3.11.9",
      label: "CPython",
      installedBy: "python.org installer",
      path: "C:\\Python311",
      bytes: 180 * MB,
      usedBy: [],
    },
    {
      runtime: "rust",
      version: "1.98.1",
      label: "stable-x86_64-pc-windows-msvc",
      installedBy: "rustup",
      path: "D:\\Installed\\Rust",
      bytes: 1.4 * GB,
      usedBy: [],
    },
    {
      runtime: "java",
      version: "21.0.9",
      label: "JDK (Eclipse Adoptium)",
      installedBy: "installer",
      path: "C:\\Program Files\\Eclipse Adoptium\\jdk-21",
      bytes: 320 * MB,
      usedBy: [],
    },
  ],
};

const graph: DependencyGraph = {
  nodes: [
    {
      id: "p:Sentinel",
      kind: "project",
      label: "Sentinel",
      detail: "D:\\Projects\\Sentinel",
      bytes: 6.3 * GB,
    },
    {
      id: "pm:cargo",
      kind: "packageManager",
      label: "cargo",
      detail: null,
      bytes: null,
    },
  ],
  edges: [{ from: "p:Sentinel", to: "pm:cargo", kind: "uses", note: null }],
  footprints: [],
  unreferencedRuntimes: ["Go 1.23"],
  projectsWithoutRequirements: ["p:Sentinel"],
};

const jvm: JvmAnalysis = {
  maven: null,
  gradle: null,
  projectsRead: 5,
  warnings: [],
};

const anomaly: AnomalyReport = {
  root: "C:\\",
  baseline: { scanId: 6, finishedAtMs: now - 3 * DAY, totalBytes: 424 * GB },
  current: {
    scanId: 7,
    finishedAtMs: lastScan.finishedAtMs,
    totalBytes: 431 * GB,
  },
  netChangeBytes: 7 * GB,
  grew: [
    {
      path: "C:\\Users\\dev\\AppData\\Local\\Docker",
      kind: "grew",
      changeBytes: 4.2 * GB,
      nowBytes: 21 * GB,
      beforeBytes: 16.8 * GB,
      baseline: "known",
      shareOfNetChange: 60,
      driver: "ownFiles",
      classification: cls("containers", "Docker data"),
    },
    {
      path: "C:\\Users\\dev\\AppData\\Local\\npm-cache",
      kind: "grew",
      changeBytes: 1.9 * GB,
      nowBytes: 5.6 * GB,
      beforeBytes: 3.7 * GB,
      baseline: "known",
      shareOfNetChange: 27,
      driver: "manyFolders",
      classification: cls("packageCaches", "npm cache"),
    },
  ],
  shrank: [],
  unattributedBytes: 0.9 * GB,
  largeFiles: [],
  reportingThresholdBytes: 64 * MB,
  caveats: [],
};

const growth: GrowthHistory = {
  root: "C:\\",
  keptAnalyses: 30,
  points: Array.from({ length: 7 }, (_, i) => ({
    scanId: i + 1,
    finishedAtMs: now - (7 - i) * 3 * DAY,
    totalBytes: (410 + i * 3.5) * GB,
    files: 1_400_000,
    partial: false,
  })),
  summary: {
    fromMs: now - 21 * DAY,
    toMs: now,
    fromBytes: 410 * GB,
    toBytes: 431 * GB,
    changeBytes: 21 * GB,
    bytesPerDay: GB,
    analyses: 7,
  },
  categoryChanges: [
    {
      category: "containers",
      firstBytes: 19 * GB,
      lastBytes: 27 * GB,
      changeBytes: 8 * GB,
    },
    {
      category: "packageCaches",
      firstBytes: 35 * GB,
      lastBytes: 41 * GB,
      changeBytes: 6 * GB,
    },
  ],
};

let prefs: Preferences = {
  lowSpaceAlerts: false,
  runInBackground: false,
  startWithWindows: false,
  idleDays: 90,
  alertFreePercent: 10,
  alertGrowthGbPerDay: null,
  scanSchedule: "off",
};

function query(): QueryResult {
  return {
    scanId: 7,
    root: "C:\\",
    finishedAtMs: lastScan.finishedAtMs,
    target: "folders",
    description: "Largest folders",
    matches: 3,
    items: [
      {
        path: "C:\\Users\\dev\\AppData\\Local\\Docker",
        bytes: 21 * GB,
        files: 300,
        lastChangedMs: now - DAY,
        classification: cls("containers", "Docker"),
      },
      {
        path: "C:\\Users\\dev\\.cargo",
        bytes: 4 * GB,
        files: 90_000,
        lastChangedMs: now - 2 * DAY,
        classification: cls("packageCaches", "Cargo"),
      },
    ],
    uniqueBytes: 25 * GB,
    moreThanShown: false,
    notApplied: [],
    notes: [],
  };
}

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

export function installMockBackend() {
  let running: number | null = null;
  mockIPC(
    async (cmd, args) => {
      await wait(150);
      const a = (args ?? {}) as Record<string, unknown>;
      switch (cmd) {
        case "app_info":
          return {
            version: "0.1.0",
            debugBuild: true,
            logDir: "C:\\Users\\dev\\AppData\\Local\\dev.sentinel.app\\logs",
            databasePath:
              "C:\\Users\\dev\\AppData\\Local\\dev.sentinel.app\\sentinel.db",
            databaseError: null,
          };
        case "protected_locations":
          return [
            "Documents",
            "Desktop",
            "Downloads",
            "Pictures",
            "Videos",
            "OneDrive",
          ].map((n) => ({
            path: `C:\\Users\\dev\\${n}`,
            reason: `Your ${n} folder`,
          }));
        case "list_drives":
          return drives;
        case "drive_trends":
          return drives.map((d) => ({
            root: d.root,
            sinceMs: now - 29 * DAY,
            freeChangeBytes: -14 * GB,
            samples: 24,
          }));
        case "growth_causes":
          return {
            state: "ready",
            root: "C:\\",
            sinceMs: Date.now() - 7 * DAY,
            netChangeBytes: 24 * 1024 * MB,
            unexplainedBytes: 0,
            causes: [
              {
                kind: {
                  type: "projectArtifact",
                  project: "app",
                  ecosystem: "rust",
                },
                label: "target in project app",
                path: "D:\\Projects\\app\\target",
                direction: "grew",
                bytes: 22 * 1024 * MB,
                shareOfGrowth: 0.9,
                regrowth: { bytesPerWeek: 6 * 1024 * MB, basis: 4 },
                rebuild: {
                  kind: "rebuild",
                  text: "The next cargo build compiles it again.",
                },
                cleanup: {
                  providerId: "cargo-incremental",
                  project: "D:\\Projects\\app",
                },
              },
            ],
          };
        case "drive_history":
          return history;
        case "scan_status":
          return { running: null, last: lastScan };
        case "start_scan":
        case "update_scan": {
          const id = 8;
          running = id;
          const root = (a.root as string) ?? "C:\\";
          let step = 0;
          const tick = setInterval(() => {
            step += 1;
            if (running !== id) return clearInterval(tick);
            if (step < 8) {
              void emit("scan-progress", {
                id,
                root,
                progress: {
                  dirs: step * 30_000,
                  files: step * 140_000,
                  bytes: step * 50 * GB,
                  problems: 0,
                },
              });
            } else {
              clearInterval(tick);
              running = null;
              void emit("scan-finished", {
                id,
                scan: { ...lastScan, scanId: id, finishedAtMs: Date.now() },
              });
            }
          }, 400);
          return id;
        }
        case "cancel_scan":
          running = null;
          return true;
        case "watch_status":
          return {
            root: "C:\\",
            watching: true,
            sinceMs: lastScan.finishedAtMs,
            changedDirs: 42,
            changedSubtrees: 3,
            lostEvents: false,
            broken: null,
            canUpdateIncrementally: true,
            afterRestart: null,
          };
        case "scan_listing":
          return listing(a.node as number);
        case "scan_largest_files":
          return largest;
        case "anomaly_report":
          return anomaly;
        case "growth_history":
          return growth;
        case "folder_history":
          return { path: "C:\\Users", points: [], summary: null };
        case "query_saved_analysis":
          return query();
        case "plan_recovery":
          return plan(
            a.targetBytes as number,
            a.maxRisk as RecoveryPlan["plan"]["maxRisk"],
          );
        case "run_recovery_plan":
          return { parts: [], freeGainedBytes: 0 };
        case "preferences":
          return prefs;
        case "set_preferences":
          prefs = a.preferences as Preferences;
          return prefs;
        case "plugins_list":
          return [];
        case "cache_roots":
          return { suggestions: [], approved: [] };
        case "cleanup_providers":
          return providers;
        case "cleanup_preview":
          return preview(a.provider as string);
        case "project_cleanup_preview":
          return preview("temp");
        case "cleanup_run":
        case "project_cleanup_run":
          return {
            operationId: "op-run",
            manifest: firstOp,
            freeGainedBytes: 0,
            otherOperations: [],
          };
        case "cleanup_delete_run":
        case "project_delete_run":
          return {
            operationId: "op-del",
            report: { deleted: [], skipped: [], bytesDeleted: 0 },
            freeGainedBytes: 0,
            otherOperations: [],
          };
        case "audit_log":
          return a.before ? [] : audit;
        case "audit_verify":
          return {
            records: 40,
            intact: true,
            firstBadSeq: null,
            problem: null,
          };
        case "project_searches":
          return projects;
        case "find_projects":
          return projects[0];
        case "remove_project_search":
          return true;
        case "jvm_caches":
          return jvm;
        case "docker_overview":
          return docker;
        case "wsl_distros":
          return wsl;
        case "software_inventory":
          return software;
        case "dependency_graph":
          return graph;
        case "runtime_inventory":
          return runtimes;
        case "quarantine_contents":
          return quarantine;
        case "quarantine_restore":
          return firstOp.entries[0];
        default:
          console.warn("mock backend: unhandled command", cmd, args);
          throw {
            kind: "internal",
            message: `The mock backend does not answer ${cmd}.`,
          };
      }
    },
    { shouldMockEvents: true },
  );
}
