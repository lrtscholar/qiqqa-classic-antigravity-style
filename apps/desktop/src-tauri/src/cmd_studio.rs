//! Studio bootstrap, suite snapshots, libraries and stylus telemetry commands.

use super::*;

/// Persists the unified studio-suite snapshot (Obsidian vault, Notion DBs, Anki decks, Writer,
/// Calc, PRISMA, appearance & keymaps) into the vault's SQLite + portable `studio-suites.json`.
#[tauri::command]
pub(crate) fn save_studio_suite_snapshot(
    state: State<'_, AppState>,
    entries: BTreeMap<String, String>,
    prune_missing: bool,
    back_up_overwritten: Option<bool>,
) -> Result<folio_app::SuiteSnapshotSaveReport, String> {
    let mut engine = state.engine.lock().map_err(|e| e.to_string())?;
    engine
        .save_studio_suite_snapshot_guarded(
            entries,
            prune_missing,
            back_up_overwritten.unwrap_or(false),
        )
        .map_err(|e| e.to_string())
}

/// Capture the local versions supplied by the restore writer, without changing SQLite.
#[tauri::command]
pub(crate) fn back_up_before_restore(
    state: State<'_, AppState>,
    entries: BTreeMap<String, String>,
) -> Result<(), String> {
    state
        .engine
        .lock()
        .map_err(|e| e.to_string())?
        .back_up_before_restore(entries)
        .map_err(|e| e.to_string())
}

/// Lists the vault's `suite-backups/` files.
#[tauri::command]
pub(crate) fn list_suite_backups(
    state: State<'_, AppState>,
) -> Result<Vec<folio_app::SuiteBackupInfo>, String> {
    let engine = state.engine.lock().map_err(|e| e.to_string())?;
    engine.list_suite_backups().map_err(|e| e.to_string())
}

/// Reads one suite backup by file name so the window can restore its suites.
#[tauri::command]
pub(crate) fn read_suite_backup(
    state: State<'_, AppState>,
    file_name: String,
) -> Result<folio_app::StudioSuitesBundle, String> {
    let engine = state.engine.lock().map_err(|e| e.to_string())?;
    engine
        .read_suite_backup(&file_name)
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub(crate) fn load_studio_suite_snapshot(
    state: State<'_, AppState>,
) -> Result<folio_app::StudioSuitesBundle, String> {
    let mut engine = state.engine.lock().map_err(|e| e.to_string())?;
    engine
        .load_studio_suite_snapshot()
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub(crate) fn get_studio_overview(state: State<'_, AppState>) -> Result<StudioOverview, String> {
    let engine = state.engine.lock().map_err(|e| e.to_string())?;
    engine.overview().map_err(|e| e.to_string())
}

#[tauri::command]
pub(crate) fn bootstrap_studio_state(
    state: State<'_, AppState>,
) -> Result<StudioBootstrapPayload, String> {
    let mut engine = state.engine.lock().map_err(|e| e.to_string())?;
    engine.bootstrap_state().map_err(|e| e.to_string())
}

#[tauri::command]
pub(crate) fn bootstrap_library_state(
    state: State<'_, AppState>,
    library_id: Option<String>,
) -> Result<StudioBootstrapPayload, String> {
    let mut engine = state.engine.lock().map_err(|e| e.to_string())?;
    engine
        .bootstrap_library_state(library_id.as_deref())
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub(crate) fn create_library(
    state: State<'_, AppState>,
    title: String,
    description: String,
) -> Result<Library, String> {
    let mut engine = state.engine.lock().map_err(|e| e.to_string())?;
    engine
        .create_library(title, description)
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub(crate) fn get_stylus_capabilities() -> StylusCapabilities {
    detect_stylus_capabilities()
}

#[tauri::command]
pub(crate) fn push_stylus_batch(
    state: State<'_, AppState>,
    samples: Vec<StylusSample>,
    palm_rejections: u64,
) -> StylusTelemetrySnapshot {
    state.stylus.push_batch(&samples, palm_rejections);
    state.stylus.snapshot()
}

#[tauri::command]
pub(crate) fn get_stylus_telemetry(state: State<'_, AppState>) -> StylusTelemetrySnapshot {
    state.stylus.snapshot()
}
