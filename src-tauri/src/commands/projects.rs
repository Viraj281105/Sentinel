//! Project detection commands. Read-only with respect to the searched folders.

use std::path::PathBuf;
use std::sync::atomic::AtomicBool;

use sentinel_devenv::{
    DependencyGraph, DetectOptions, Detection, Ecosystem, JvmAnalysis, Locations, RuntimeInventory,
    analyze_jvm_caches, build_dependency_graph, detect, inventory_runtimes,
};
use sentinel_safety::{Known, known_folder};
use serde::Serialize;
use tauri::State;
use ts_rs::TS;

use super::error::{CommandError, ErrorKind};
use crate::AppState;
use crate::db::{Db, now_ms};

/// The latest search of one folder.
#[derive(Debug, Clone, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct ProjectSearch {
    pub root: String,
    #[ts(type = "number")]
    pub searched_at_ms: i64,
    pub detection: Detection,
}

pub(crate) fn saved_searches(db: &Db) -> Result<Vec<ProjectSearch>, CommandError> {
    let rows = db.lock().project_searches()?;
    Ok(rows
        .into_iter()
        .filter_map(|r| match serde_json::from_str::<Detection>(&r.result_json) {
            Ok(detection) => Some(ProjectSearch {
                root: r.root,
                searched_at_ms: r.searched_at_ms,
                detection,
            }),
            Err(err) => {
                tracing::warn!(root = %r.root, error = %err, "saved project search unreadable; ignored");
                None
            }
        })
        .collect())
}

#[tauri::command]
pub(crate) fn project_searches(
    state: State<'_, AppState>,
) -> Result<Vec<ProjectSearch>, CommandError> {
    saved_searches(&state.db)
}

fn search(db: &Db, root: &str, opts: DetectOptions) -> Result<ProjectSearch, CommandError> {
    let path = PathBuf::from(root);
    if !path.is_absolute() || !path.is_dir() {
        return Err(CommandError::new(
            ErrorKind::InvalidInput,
            format!("{root} is not a folder that can be searched."),
        ));
    }
    let detection = detect(&path, opts, &AtomicBool::new(false))
        .map_err(|e| CommandError::new(ErrorKind::InvalidInput, e.to_string()))?;
    let at = now_ms();
    let json = serde_json::to_string(&detection)
        .map_err(|e| CommandError::internal("saving the project search", e))?;
    db.lock().save_project_search(&detection.root, at, &json)?;
    Ok(ProjectSearch {
        root: detection.root.clone(),
        searched_at_ms: at,
        detection,
    })
}

/// Search a folder for projects and save the result, replacing any earlier search of it.
#[tauri::command]
pub(crate) async fn find_projects(
    state: State<'_, AppState>,
    root: String,
) -> Result<ProjectSearch, CommandError> {
    let db = state.db.clone();
    tauri::async_runtime::spawn_blocking(move || search(&db, &root, DetectOptions::default()))
        .await
        .map_err(|e| CommandError::internal("searching for projects", e))?
}

/// Analyze this user's Maven repository and Gradle home against the Java projects in
/// the saved searches. Read-only.
#[tauri::command]
pub(crate) async fn jvm_caches(state: State<'_, AppState>) -> Result<JvmAnalysis, CommandError> {
    let db = state.db.clone();
    tauri::async_runtime::spawn_blocking(move || {
        let projects: Vec<PathBuf> = saved_searches(&db)?
            .into_iter()
            .flat_map(|s| s.detection.projects)
            .filter(|p| p.ecosystems.contains(&Ecosystem::Java))
            .map(|p| PathBuf::from(p.path))
            .collect();
        let profile = known_folder(Known::Profile);
        let maven = profile.as_ref().map(|p| p.join(".m2").join("repository"));
        // Gradle honors GRADLE_USER_HOME; this analysis is read-only, so it does too.
        let gradle = std::env::var_os("GRADLE_USER_HOME")
            .map(PathBuf::from)
            .filter(|p| p.is_absolute())
            .or_else(|| profile.as_ref().map(|p| p.join(".gradle")));
        Ok(analyze_jvm_caches(
            maven.as_deref(),
            gradle.as_deref(),
            &projects,
        ))
    })
    .await
    .map_err(|e| CommandError::internal("analyzing Java build caches", e))?
}

/// Installed runtimes (Node.js, Python, Java, .NET, Rust, Go, Android SDK) and which
/// searched projects' stated requirements they meet. Reads install folders only; a
/// standalone Node.js install is asked its version with a fixed argument.
#[tauri::command]
pub(crate) async fn runtime_inventory(
    state: State<'_, AppState>,
) -> Result<RuntimeInventory, CommandError> {
    let db = state.db.clone();
    tauri::async_runtime::spawn_blocking(move || {
        let projects: Vec<_> = saved_searches(&db)?
            .into_iter()
            .flat_map(|s| s.detection.projects)
            .collect();
        Ok(inventory_runtimes(&Locations::from_env(), &projects))
    })
    .await
    .map_err(|e| CommandError::internal("taking the runtime inventory", e))?
}

/// Which searched projects need which installed runtimes, with the disk footprint of
/// each. Built from the saved searches and a fresh runtime inventory; reads nothing else.
#[tauri::command]
pub(crate) async fn dependency_graph(
    state: State<'_, AppState>,
) -> Result<DependencyGraph, CommandError> {
    let db = state.db.clone();
    tauri::async_runtime::spawn_blocking(move || {
        let mut projects: Vec<_> = saved_searches(&db)?
            .into_iter()
            .flat_map(|s| s.detection.projects)
            .collect();
        projects.sort_by_key(|p| p.path.to_lowercase());
        let inv = inventory_runtimes(&Locations::from_env(), &projects);
        Ok(build_dependency_graph(&projects, &inv))
    })
    .await
    .map_err(|e| CommandError::internal("building the dependency graph", e))?
}

/// Forget a searched folder (nothing on disk is touched).
#[tauri::command]
pub(crate) fn remove_project_search(
    state: State<'_, AppState>,
    root: String,
) -> Result<bool, CommandError> {
    Ok(state.db.lock().remove_project_search(&root)?)
}

#[cfg(test)]
mod tests {
    #![allow(clippy::unwrap_used)]

    use super::*;

    #[test]
    fn searches_save_and_reload() {
        let dir = tempfile::tempdir().unwrap();
        std::fs::create_dir(dir.path().join("web")).unwrap();
        std::fs::write(
            dir.path().join("web").join("package.json"),
            r#"{"name":"web"}"#,
        )
        .unwrap();
        let db = Db::in_memory();
        let opts = DetectOptions {
            measure: false,
            ..DetectOptions::default()
        };
        let s = search(&db, dir.path().to_str().unwrap(), opts).unwrap();
        assert_eq!(s.detection.projects.len(), 1);
        let saved = saved_searches(&db).unwrap();
        assert_eq!(saved.len(), 1);
        assert_eq!(saved[0].detection.projects[0].name, "web");
    }

    #[test]
    fn rejects_relative_and_missing_folders() {
        let db = Db::in_memory();
        for bad in ["relative", r"Z:\definitely\not\here"] {
            let err = search(&db, bad, DetectOptions::default()).unwrap_err();
            assert_eq!(err.kind, ErrorKind::InvalidInput);
        }
    }
}

/// The linked Git worktrees of one project that are safe to remove, and the command for each.
#[derive(Debug, Clone, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct RepoWorktrees {
    pub project: String,
    pub worktrees: Vec<sentinel_devenv::Worktree>,
    /// Set when Git could not read this project, so an empty list is not mistaken for "none".
    pub problem: Option<String>,
}

/// Look for stale Git worktrees in the projects already found. Runs Git read-only with fixed
/// arguments and removes nothing: each result carries the command for the person to run.
#[tauri::command]
pub(crate) fn stale_git_worktrees(
    state: State<'_, AppState>,
) -> Result<Vec<RepoWorktrees>, CommandError> {
    let idle = crate::prefs::idle_days(&state.db);
    let now = now_ms();
    let mut out = Vec::new();
    for s in saved_searches(&state.db)? {
        for p in s.detection.projects.iter().filter(|p| p.git) {
            match sentinel_devenv::stale_worktrees(std::path::Path::new(&p.path), idle, now) {
                Ok(w) if w.is_empty() => {}
                Ok(worktrees) => out.push(RepoWorktrees {
                    project: p.path.clone(),
                    worktrees,
                    problem: None,
                }),
                Err(e) => out.push(RepoWorktrees {
                    project: p.path.clone(),
                    worktrees: vec![],
                    problem: Some(e.to_string()),
                }),
            }
        }
    }
    Ok(out)
}
