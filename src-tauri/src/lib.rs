//! Sentinel desktop application.
//!
//! This crate is deliberately thin: it wires Tauri to the core crates, owns
//! application state and exposes typed IPC commands. Business logic lives in the
//! `sentinel-*` crates.

pub(crate) use sentinel_engine::{
    audit, cache_roots, db, lowspace, plugins, prefs, recovery, schedule,
};

mod anomaly;
mod background;
mod commands;
mod history;
mod insight;
mod logging;
mod palette;
mod query;
mod recycle;
mod scans;
mod single_instance;
mod startup;

use std::path::PathBuf;

use sentinel_safety::Policy;
use tauri::Manager;

/// Process-wide state shared with IPC commands.
pub(crate) struct AppState {
    pub log_dir: PathBuf,
    pub policy: Policy,
    pub db: db::Db,
    /// Windows account name, recorded in audit entries.
    pub user: String,
    pub scans: scans::ScanManager,
    /// Plugin files inspected this session, waiting for approval.
    pub pending_plugins: std::sync::Arc<plugins::Pending>,
    /// The user's quarantine; `None` if the profile folder cannot be located.
    pub quarantine: Option<sentinel_quarantine::set::QuarantineSet>,
    /// Background mode is on: closing the window hides it instead of quitting. Mirrors the saved
    /// preference so the close handler does not read the database.
    pub background: std::sync::atomic::AtomicBool,
}

/// The key that seals manifests in drive-root quarantines: made once, kept in the database.
fn quarantine_seal_key(db: &db::Db) -> Result<Vec<u8>, String> {
    const KEY: &str = "quarantine.sealKey";
    let store = db.lock();
    if let Some(hex) = store.setting(KEY).map_err(|e| e.to_string())? {
        let bytes: Option<Vec<u8>> = (0..hex.len() / 2)
            .map(|i| u8::from_str_radix(hex.get(i * 2..i * 2 + 2)?, 16).ok())
            .collect();
        if let Some(b) = bytes.filter(|b| b.len() == 32) {
            return Ok(b);
        }
    }
    let key = sentinel_quarantine::seal::new_key()?;
    let hex: String = key.iter().map(|b| format!("{b:02x}")).collect();
    store.set_setting(KEY, &hex).map_err(|e| e.to_string())?;
    Ok(key)
}

/// How often drives are checked for low space while Sentinel is running.
const LOW_SPACE_CHECK_EVERY: std::time::Duration = std::time::Duration::from_secs(15 * 60);

/// Check the drives now and then and show a notification when one becomes low, if the
/// person turned that on. Reads only drive capacity; the text names no folder or file.
fn start_low_space_alerts(app: tauri::AppHandle) {
    use tauri_winrt_notification::Toast;
    // An installed app is identified by its bundle identifier. A development build is not
    // registered with Windows, so it borrows PowerShell's identity to be allowed to toast.
    let app_id = if cfg!(debug_assertions) {
        Toast::POWERSHELL_APP_ID.to_owned()
    } else {
        app.config().identifier.clone()
    };
    let spawned = std::thread::Builder::new()
        .name("sentinel-low-space".into())
        .spawn(move || {
            let mut tracker = lowspace::LowSpaceTracker::default();
            loop {
                let state = app.state::<AppState>();
                let loaded = prefs::load(&state.db).ok();
                let enabled = loaded.is_some_and(|p| p.low_space_alerts);
                let rules = loaded.map_or_else(lowspace::Rules::default, |p| {
                    lowspace::Rules::clamped(p.alert_free_percent, p.alert_growth_gb_per_day)
                });
                if enabled {
                    match sentinel_scanner::drives::list_drives() {
                        Ok(drives) => lowspace::check(true, &drives, db::now_ms(), &rules, &mut tracker, &mut |title, body| {
                            if let Err(err) = Toast::new(&app_id).title(title).text1(body).show() {
                                tracing::warn!(error = %err, "could not show the low-space notification");
                            }
                        }),
                        Err(err) => tracing::warn!(error = %err, "low-space check could not list drives"),
                    }
                }
                std::thread::sleep(LOW_SPACE_CHECK_EVERY);
            }
        });
    if let Err(err) = spawned {
        tracing::warn!(error = %err, "could not start the low-space check");
    }
}

/// Update the saved analysis on the schedule the person chose (off by default).
fn start_scheduled_scans(app: tauri::AppHandle) {
    let spawned = std::thread::Builder::new()
        .name("sentinel-schedule".into())
        .spawn(move || {
            // Let the start-up settle before the first check.
            std::thread::sleep(std::time::Duration::from_secs(120));
            loop {
                let state = app.state::<AppState>();
                let running = state.scans.status().is_ok_and(|s| s.running.is_some());
                schedule::tick(&state.db, db::now_ms(), running, &mut || {
                    let options = sentinel_scanner::scan::ScanOptions {
                        low_priority: true,
                        ..Default::default()
                    };
                    let events = commands::scan::TauriEvents(app.clone());
                    match state.scans.update_with(options, events) {
                        Ok(id) => {
                            tracing::info!(id, "scheduled analysis started");
                            true
                        }
                        Err(err) => {
                            tracing::info!(error = %err.message, "scheduled analysis not started");
                            false
                        }
                    }
                });
                std::thread::sleep(schedule::CHECK_EVERY);
            }
        });
    if let Err(err) = spawned {
        tracing::warn!(error = %err, "could not start the analysis schedule");
    }
}

pub fn run() {
    // Only one Sentinel per signed-in user. A second start (a shortcut, or the sign-in entry
    // while it is already running hidden) asks the first to show its window and leaves.
    let instance_name = if cfg!(debug_assertions) {
        "dev.sentinel.app.debug"
    } else {
        "dev.sentinel.app"
    };
    let single = match single_instance::acquire(instance_name) {
        single_instance::Instance::First(guard) => guard,
        single_instance::Instance::AlreadyRunning => return,
    };
    let show_requests = single.request_waiter();

    let result = tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .on_window_event(|window, event| {
            // Background mode: the close button hides the window; Quit in the tray menu exits.
            if let tauri::WindowEvent::CloseRequested { api, .. } = event
                && window
                    .app_handle()
                    .state::<AppState>()
                    .background
                    .load(std::sync::atomic::Ordering::SeqCst)
            {
                api.prevent_close();
                let _ = window.hide();
            }
        })
        .setup(move |app| {
            let log_dir = app.path().app_log_dir()?;
            let guard = logging::init(&log_dir)?;
            app.manage(guard);
            let db = db::Db::open(&app.path().app_local_data_dir()?)?;
            let user = audit::current_user();
            let quarantine = match quarantine_seal_key(&db) {
                Ok(key) => Some(sentinel_quarantine::set::QuarantineSet::for_current_user(key)),
                Err(why) => {
                    tracing::error!(%why, "no quarantine key, so no quarantine is offered");
                    None
                }
            };
            if let Some(set) = &quarantine {
                commands::quarantine::purge_expired_in_background(
                    set.clone(),
                    db.clone(),
                    user.clone(),
                );
            }
            let snapshot_file = app.path().app_local_data_dir()?.join("scan-tree.bin");
            let run_in_background = prefs::load(&db).is_ok_and(|p| p.run_in_background);
            app.manage(AppState {
                log_dir,
                policy: Policy::for_system(),
                scans: scans::ScanManager::new(
                    db.clone(),
                    std::sync::Arc::new(sentinel_classify::Classifier::for_system()),
                )
                .with_snapshot_file(snapshot_file),
                db,
                user,
                quarantine,
                pending_plugins: std::sync::Arc::default(),
                background: std::sync::atomic::AtomicBool::new(run_in_background),
            });
            app.state::<AppState>().scans.resume_watch();
            start_low_space_alerts(app.handle().clone());
            start_scheduled_scans(app.handle().clone());

            // Background mode: the tray icon, and a hidden start when launched at sign-in.
            // If the tray cannot be created the window is shown and closing quits as usual, so
            // Sentinel is never running with nothing to open it from.
            let mut tray_ok = true;
            if run_in_background && let Err(err) = background::apply(app.handle(), true) {
                tracing::warn!(error = %err, "background mode is on but the tray icon could not be created");
                app.state::<AppState>()
                    .background
                    .store(false, std::sync::atomic::Ordering::SeqCst);
                tray_ok = false;
            }
            // Paint the window in the saved theme before anything shows it.
            if let Some(w) = app.get_webview_window("main") {
                let p = palette::startup_palette(
                    palette::saved(&app.state::<AppState>().db).as_deref(),
                    palette::windows_prefers_light(),
                );
                let (r, g, b) = p.background;
                let _ = w.set_background_color(Some(tauri::window::Color(r, g, b, 255)));
                let _ = w.set_theme(Some(if p.dark { tauri::Theme::Dark } else { tauri::Theme::Light }));
            }
            let args: Vec<String> = std::env::args().collect();
            if !(tray_ok && background::wants_hidden_start(&args, run_in_background)) {
                background::show_main_window(app.handle());
            }
            // Wake up when a second start asks for the window.
            let handle = app.handle().clone();
            let spawned = std::thread::Builder::new()
                .name("sentinel-show-requests".into())
                .spawn(move || {
                    while show_requests.wait() {
                        background::show_main_window(&handle);
                    }
                });
            if let Err(err) = spawned {
                tracing::warn!(error = %err, "a second start will not be able to raise this window");
            }
            tracing::info!(version = env!("CARGO_PKG_VERSION"), "Sentinel started");
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            commands::system::app_info,
            commands::safety::protected_locations,
            commands::storage::list_drives,
            commands::storage::drive_trends,
            commands::storage::drive_history,
            commands::scan::start_scan,
            commands::scan::cancel_scan,
            commands::scan::scan_status,
            commands::scan::update_scan,
            commands::scan::watch_status,
            commands::history::growth_history,
            commands::history::folder_history,
            commands::history::anomaly_report,
            commands::history::growth_causes,
            commands::projects::stale_git_worktrees,
            commands::prefs::set_theme_hint,
            commands::delete::recycle_bin_status,
            commands::delete::recycle_bin_empty,
            commands::containers::reclaim_guide,
            commands::containers::docker_history,
            commands::containers::reclaim_remeasure,
            commands::query::query_saved_analysis,
            commands::plugins::plugins_list,
            commands::plugins::plugin_inspect,
            commands::plugins::plugin_install,
            commands::plugins::plugin_set_enabled,
            commands::plugins::plugin_remove,
            commands::prefs::preferences,
            commands::prefs::set_preferences,
            commands::scan::scan_listing,
            commands::scan::scan_largest_files,
            commands::cleanup::cleanup_providers,
            commands::cleanup::cleanup_preview,
            commands::cleanup::cache_roots,
            commands::cleanup::cache_root_approve,
            commands::cleanup::cache_root_forget,
            commands::activity::audit_log,
            commands::activity::audit_verify,
            commands::projects::project_searches,
            commands::projects::find_projects,
            commands::projects::remove_project_search,
            commands::projects::jvm_caches,
            commands::projects::runtime_inventory,
            commands::projects::dependency_graph,
            commands::software::software_inventory,
            commands::containers::docker_overview,
            commands::containers::wsl_distros,
            commands::quarantine::cleanup_run,
            commands::delete::cleanup_delete_run,
            commands::delete::project_delete_run,
            commands::quarantine::project_cleanup_run,
            commands::cleanup::project_cleanup_preview,
            commands::recovery::plan_recovery,
            commands::recovery::run_recovery_plan,
            commands::quarantine::quarantine_contents,
            commands::quarantine::quarantine_restore,
            commands::quarantine::quarantine_purge,
        ])
        .run(tauri::generate_context!());

    if let Err(err) = result {
        tracing::error!(error = %err, "Sentinel failed to run");
        eprintln!("Sentinel failed to run: {err}");
        std::process::exit(1);
    }
}
