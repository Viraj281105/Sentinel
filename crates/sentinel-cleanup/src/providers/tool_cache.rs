//! Caches of developer tools, described as data.
//!
//! Each row names one folder and the exact child folders that may be offered. Nothing else
//! under the root is ever a candidate, so a tool's settings, installed binaries or user files
//! that sit beside its cache (`.cargo\bin`, `GOPATH\src`, `gradle.properties`) are never
//! listed. A row ships with `can_clean: false` until its fixture tests pass *and* a real
//! machine has been measured and the tool has made the cache again (`docs/ANALYSIS.md`);
//! until then Sentinel only shows its size and says how to clear it with the tool itself.
//! Sentinel never runs a package manager.

use std::path::{Path, PathBuf};

use sentinel_classify::Category;
use sentinel_safety::{Known, RiskLevel, known_folder};

use crate::{CleanupProvider, ProviderInfo};

/// Which children of the root may be offered.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ChildRule {
    /// Exactly these names (case-insensitive).
    Names(&'static [&'static str]),
    /// Names that start with one of these followed by `-` and something, e.g. `chromium-1105`.
    DashPrefixes(&'static [&'static str]),
    /// Files with one of these extensions (with the dot), e.g. `.dmp`.
    Extensions(&'static [&'static str]),
    /// Two hexadecimal digits, the shape of Go's build-cache folders.
    HexPair,
    /// Every child. Allowed only where the whole folder is the cache (`uv`).
    All,
}

impl ChildRule {
    fn accepts(self, name: &str) -> bool {
        let n = name.to_ascii_lowercase();
        match self {
            Self::Names(list) => list.iter().any(|l| n == *l),
            Self::DashPrefixes(list) => list.iter().any(|p| {
                n.strip_prefix(p)
                    .and_then(|rest| rest.strip_prefix('-'))
                    .is_some_and(|rest| !rest.is_empty())
            }),
            Self::Extensions(list) => list.iter().any(|e| n.len() > e.len() && n.ends_with(e)),
            Self::HexPair => n.len() == 2 && n.bytes().all(|b| b.is_ascii_hexdigit()),
            Self::All => !n.is_empty(),
        }
    }
}

/// Where the root is, relative to a known folder.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum RootSpec {
    LocalAppData(&'static [&'static str]),
    RoamingAppData(&'static [&'static str]),
    Profile(&'static [&'static str]),
}

impl RootSpec {
    fn resolve(self) -> Option<PathBuf> {
        let (known, parts) = match self {
            Self::LocalAppData(p) => (Known::LocalAppData, p),
            Self::RoamingAppData(p) => (Known::RoamingAppData, p),
            Self::Profile(p) => (Known::Profile, p),
        };
        let mut path = known_folder(known)?;
        path.extend(parts);
        Some(path)
    }
}

/// One tool cache.
#[derive(Debug, Clone, Copy)]
pub struct ToolSpec {
    pub id: &'static str,
    pub name: &'static str,
    pub category: Category,
    pub risk: RiskLevel,
    pub description: &'static str,
    pub on_removal: &'static str,
    pub min_age_days: u32,
    pub root: RootSpec,
    pub children: ChildRule,
    /// Set only after the row's measurement and regeneration check are recorded.
    pub can_clean: bool,
    /// The person ticks each item; the planner never picks them and nothing is preselected.
    pub per_item_approval: bool,
    /// What to do instead while `can_clean` is false.
    pub note: &'static str,
}

/// The rows. Order is the order shown.
pub const SPECS: &[ToolSpec] = &[
    ToolSpec {
        id: "cargo-registry",
        name: "Cargo downloaded crates",
        category: Category::PackageCaches,
        risk: RiskLevel::Safe,
        description: "Crate archives and unpacked sources Cargo has downloaded (registry cache and src).",
        on_removal: "Cargo downloads them again the next time a project needs them. The registry index and installed tools (.cargo\\bin) are not touched.",
        min_age_days: 1,
        root: RootSpec::Profile(&[".cargo", "registry"]),
        children: ChildRule::Names(&["cache", "src"]),
        can_clean: false,
        per_item_approval: false,
        note: "Shown for its size. To clear it yourself: delete the folders cache and src under .cargo\\registry, or use the cargo-cache tool.",
    },
    ToolSpec {
        id: "cargo-git",
        name: "Cargo Git dependencies",
        category: Category::PackageCaches,
        risk: RiskLevel::Safe,
        description: "Checkouts and bare copies of Git dependencies Cargo has fetched.",
        on_removal: "Cargo fetches them again when a project needs them.",
        min_age_days: 1,
        root: RootSpec::Profile(&[".cargo", "git"]),
        children: ChildRule::Names(&["checkouts", "db"]),
        can_clean: false,
        per_item_approval: false,
        note: "Shown for its size. To clear it yourself: delete checkouts and db under .cargo\\git.",
    },
    ToolSpec {
        id: "go-build",
        name: "Go build cache",
        category: Category::PackageCaches,
        risk: RiskLevel::Safe,
        description: "Compiled packages the Go tool keeps between builds.",
        on_removal: "The next go build compiles them again, so it is slower once.",
        min_age_days: 1,
        root: RootSpec::LocalAppData(&["go-build"]),
        children: ChildRule::HexPair,
        can_clean: false,
        per_item_approval: false,
        note: "Shown for its size. To clear it yourself run: go clean -cache",
    },
    ToolSpec {
        id: "go-mod",
        name: "Go module download cache",
        category: Category::PackageCaches,
        risk: RiskLevel::Safe,
        description: "Module archives Go has downloaded (pkg\\mod\\cache\\download). Your GOPATH sources are not touched.",
        on_removal: "Go downloads the modules again when a project needs them.",
        min_age_days: 1,
        root: RootSpec::Profile(&["go", "pkg", "mod", "cache"]),
        children: ChildRule::Names(&["download"]),
        can_clean: false,
        per_item_approval: false,
        note: "Shown for its size. To clear it yourself run: go clean -modcache",
    },
    ToolSpec {
        id: "gradle-caches",
        name: "Gradle caches",
        category: Category::PackageCaches,
        risk: RiskLevel::LowRisk,
        description: "Downloaded dependencies, transformed jars and build caches the Gradle tool keeps.",
        on_removal: "Gradle downloads and builds them again the next time a project needs them, so the first build is slower. Gradle settings and wrapper downloads are not in this folder.",
        min_age_days: 7,
        root: RootSpec::Profile(&[".gradle"]),
        children: ChildRule::Names(&["caches"]),
        can_clean: false,
        per_item_approval: false,
        note: "Shown for its size. Close Gradle first (gradle --stop), then delete the caches folder under .gradle.",
    },
    ToolSpec {
        id: "maven-repository",
        name: "Maven local repository",
        category: Category::PackageCaches,
        risk: RiskLevel::MediumRisk,
        description: "Dependencies Maven has downloaded, and anything you installed locally with mvn install.",
        on_removal: "Downloaded dependencies come back on the next build. Artifacts you installed locally with mvn install do NOT come back unless you build them again.",
        min_age_days: 14,
        root: RootSpec::Profile(&[".m2"]),
        children: ChildRule::Names(&["repository"]),
        can_clean: false,
        per_item_approval: false,
        note: "Shown for its size only. It may hold locally installed artifacts, so review it before removing anything by hand.",
    },
    ToolSpec {
        id: "conda-pkgs",
        name: "conda package cache",
        category: Category::PackageCaches,
        risk: RiskLevel::Safe,
        description: "Package archives conda keeps after installing them.",
        on_removal: "conda downloads a package again if an environment needs it. Environments are not in this folder.",
        min_age_days: 7,
        root: RootSpec::Profile(&[".conda"]),
        children: ChildRule::Names(&["pkgs"]),
        can_clean: false,
        per_item_approval: false,
        note: "Shown for its size. To clear it yourself run: conda clean --packages --tarballs",
    },
    ToolSpec {
        id: "android-system-images",
        name: "Android emulator system images",
        category: Category::PackageCaches,
        risk: RiskLevel::MediumRisk,
        description: "Emulator system images downloaded with the Android SDK Manager, one folder per Android version.",
        on_removal: "Emulators that use an image cannot start until it is downloaded again in the SDK Manager. Emulator devices (AVD folders) and their data are not in this folder and are never listed.",
        min_age_days: 30,
        root: RootSpec::LocalAppData(&["Android", "Sdk", "system-images"]),
        children: ChildRule::All,
        can_clean: true,
        per_item_approval: true,
        note: "Each image has to be ticked by you; none is ever chosen for you.",
    },
    ToolSpec {
        id: "huggingface-models",
        name: "Hugging Face model cache",
        category: Category::PackageCaches,
        risk: RiskLevel::MediumRisk,
        description: "Models and datasets downloaded by Hugging Face tools, one folder per model.",
        on_removal: "A model is downloaded again the next time code asks for it, which can be many gigabytes. Your access token is not in this folder and is never listed.",
        min_age_days: 30,
        root: RootSpec::Profile(&[".cache", "huggingface", "hub"]),
        children: ChildRule::DashPrefixes(&["models", "datasets", "spaces"]),
        can_clean: true,
        per_item_approval: true,
        note: "Each model has to be ticked by you; none is ever chosen for you.",
    },
    ToolSpec {
        id: "ollama-models",
        name: "Ollama models",
        category: Category::PackageCaches,
        risk: RiskLevel::MediumRisk,
        description: "Language models Ollama has downloaded.",
        on_removal: "Each model is downloaded again when you next run it.",
        min_age_days: 30,
        root: RootSpec::Profile(&[".ollama", "models"]),
        children: ChildRule::Names(&["blobs", "manifests"]),
        can_clean: false,
        per_item_approval: false,
        note: "Shown for its size. Models share files, so remove one by name with: ollama rm <model>",
    },
    ToolSpec {
        id: "uv-cache",
        name: "uv package cache",
        category: Category::PackageCaches,
        risk: RiskLevel::Safe,
        description: "Wheels and archives uv has downloaded or built.",
        on_removal: "uv downloads or builds them again when needed. Virtual environments are not affected.",
        min_age_days: 1,
        root: RootSpec::LocalAppData(&["uv", "cache"]),
        children: ChildRule::All,
        can_clean: false,
        per_item_approval: false,
        note: "Shown for its size. To clear it yourself run: uv cache clean",
    },
    ToolSpec {
        id: "nuget-http",
        name: "NuGet download cache",
        category: Category::PackageCaches,
        risk: RiskLevel::Safe,
        description: "HTTP responses and plugin data NuGet keeps (v3-cache, plugins-cache).",
        on_removal: "NuGet fetches them again. Restored packages (.nuget\\packages) are not touched.",
        min_age_days: 1,
        root: RootSpec::LocalAppData(&["NuGet"]),
        children: ChildRule::Names(&["v3-cache", "plugins-cache"]),
        can_clean: false,
        per_item_approval: false,
        note: "Shown for its size. To clear it yourself run: dotnet nuget locals http-cache --clear",
    },
    ToolSpec {
        id: "playwright-browsers",
        name: "Playwright browsers",
        category: Category::DeveloperTools,
        risk: RiskLevel::LowRisk,
        description: "Browser builds Playwright downloaded for tests, one folder per browser and revision.",
        on_removal: "npx playwright install downloads them again. Tests fail until you do.",
        min_age_days: 30,
        root: RootSpec::LocalAppData(&["ms-playwright"]),
        children: ChildRule::DashPrefixes(&[
            "chromium",
            "chromium_headless_shell",
            "firefox",
            "webkit",
            "ffmpeg",
        ]),
        can_clean: false,
        per_item_approval: false,
        note: "Shown for its size. To clear it yourself run: npx playwright uninstall --all",
    },
    ToolSpec {
        id: "crash-dumps",
        name: "Crash dumps",
        category: Category::Logs,
        risk: RiskLevel::Safe,
        description: "Memory dumps Windows saved when a program of yours crashed.",
        on_removal: "They are only useful for debugging a crash that already happened.",
        min_age_days: 7,
        root: RootSpec::LocalAppData(&["CrashDumps"]),
        children: ChildRule::Extensions(&[".dmp"]),
        can_clean: false,
        per_item_approval: false,
        note: "Shown for its size.",
    },
    ToolSpec {
        id: "vscode-logs",
        name: "VS Code logs",
        category: Category::Logs,
        risk: RiskLevel::Safe,
        description: "Logs VS Code writes for each session.",
        on_removal: "VS Code writes new logs. Settings and extensions are not touched.",
        min_age_days: 7,
        root: RootSpec::RoamingAppData(&["Code"]),
        children: ChildRule::Names(&["logs"]),
        can_clean: false,
        per_item_approval: false,
        note: "Shown for its size.",
    },
];

/// A row bound to a root on this machine (or a fixture).
pub struct ToolCache {
    spec: ToolSpec,
    root: Option<PathBuf>,
}

impl ToolCache {
    pub fn for_spec(spec: &ToolSpec) -> Self {
        Self {
            spec: *spec,
            root: spec.root.resolve(),
        }
    }

    /// A row rooted somewhere else. For tests and fixtures.
    pub fn with_root(spec: &ToolSpec, root: PathBuf) -> Self {
        Self {
            spec: *spec,
            root: Some(root),
        }
    }

    /// Every built-in row, for this machine.
    pub fn all_for_system() -> Vec<Self> {
        SPECS.iter().map(Self::for_spec).collect()
    }
}

impl CleanupProvider for ToolCache {
    fn info(&self) -> ProviderInfo {
        let s = &self.spec;
        ProviderInfo {
            id: s.id.to_owned(),
            name: s.name.to_owned(),
            category: s.category,
            risk: s.risk.into(),
            description: s.description.to_owned(),
            on_removal: s.on_removal.to_owned(),
            min_age_days: s.min_age_days,
            can_clean: s.can_clean,
            note: (!s.can_clean || s.per_item_approval).then(|| s.note.to_owned()),
            plugin: None,
            rebuildable: s.can_clean && !s.per_item_approval,
            per_item_approval: s.per_item_approval,
        }
    }

    fn roots(&self) -> Vec<PathBuf> {
        self.root.iter().cloned().collect()
    }

    fn is_candidate(&self, _root: &Path, name: &str) -> bool {
        self.spec.children.accepts(name)
    }
}
