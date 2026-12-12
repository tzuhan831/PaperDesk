#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use base64::{engine::general_purpose::STANDARD, Engine as _};
use serde_json::{json, Map, Value};
use std::{
    fs,
    path::{Path, PathBuf},
    sync::Mutex,
};
use tauri::{
    menu::{CheckMenuItem, IsMenuItem, Menu, MenuItem, PredefinedMenuItem},
    tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent},
    AppHandle, Emitter, Manager, State, WebviewUrl, WebviewWindow, WebviewWindowBuilder, WindowEvent,
    Wry,
};
use tauri_plugin_autostart::{MacosLauncher, ManagerExt};
use tauri_plugin_global_shortcut::{Code, GlobalShortcutExt, Modifiers, Shortcut, ShortcutState};
use tauri_plugin_opener::OpenerExt;

const DATA_FILE: &str = "paperdesk-data.json";
const AUTO_BACKUP_KEEP: usize = 14;
const MEDIA_EXTENSIONS: [&str; 6] = ["webp", "png", "jpg", "webm", "ogg", "m4a"];

struct Store {
    data: Value,
    locked: bool,
    fresh: bool,
    path: PathBuf,
    media_dir: PathBuf,
    attachment_dir: PathBuf,
}

struct AppState(Mutex<Store>);

impl Store {
    fn persist(&self) -> Result<(), String> {
        let tmp = self.path.with_extension("json.tmp");
        fs::write(&tmp, serde_json::to_vec(&self.data).map_err(err)?).map_err(err)?;
        fs::rename(&tmp, &self.path).map_err(err)
    }

    fn notes_mut(&mut self) -> &mut Vec<Value> {
        if !self.data["notes"].is_array() {
            self.data["notes"] = json!([]);
        }
        self.data["notes"].as_array_mut().expect("notes is an array")
    }
}

fn err(error: impl std::fmt::Display) -> String {
    error.to_string()
}

fn load_store(dir: &Path) -> Store {
    let path = dir.join(DATA_FILE);
    let existed = path.exists();
    let parsed = fs::read(&path)
        .ok()
        .and_then(|bytes| serde_json::from_slice::<Value>(&bytes).ok())
        .filter(Value::is_object);
    if existed && parsed.is_none() {
        // Keep an unreadable data file aside instead of silently overwriting it.
        let _ = fs::rename(&path, dir.join("paperdesk-data.corrupt.json"));
    }
    let fresh = parsed.is_none();
    let mut data = parsed.unwrap_or_else(|| json!({}));
    if !data["notes"].is_array() {
        data["notes"] = json!([]);
    }
    if !data["settings"].is_object() {
        data["settings"] = json!({});
    }
    let locked = data["settings"]["pinHash"].as_str().is_some_and(|hash| !hash.is_empty());
    Store {
        data,
        locked,
        fresh,
        path,
        media_dir: dir.join("media"),
        attachment_dir: dir.join("attachments"),
    }
}

fn check_id(id: &str) -> Result<(), String> {
    let valid = !id.is_empty()
        && id.len() <= 64
        && id.chars().all(|c| c.is_ascii_alphanumeric() || c == '-');
    if valid {
        Ok(())
    } else {
        Err("invalid id".into())
    }
}

fn valid_media_name(name: &str) -> bool {
    match name.rsplit_once('.') {
        Some((stem, ext)) => {
            !stem.is_empty()
                && stem.len() <= 64
                && stem.chars().all(|c| c.is_ascii_alphanumeric() || c == '-')
                && MEDIA_EXTENSIONS.contains(&ext)
        }
        None => false,
    }
}

fn show_main(app: &AppHandle) {
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.unminimize();
        let _ = window.show();
        let _ = window.set_focus();
    }
}

fn close_windows_for(app: &AppHandle, id: &str) {
    for label in [format!("note-{id}"), format!("reminder-{id}")] {
        if let Some(window) = app.get_webview_window(&label) {
            let _ = window.destroy();
        }
    }
}

fn view_script(view: Value) -> String {
    format!("window.__PAPERDESK_VIEW__ = {view};")
}

#[tauri::command]
fn get_state(state: State<AppState>) -> Value {
    let store = state.0.lock().unwrap();
    json!({
        "notes": store.data["notes"],
        "settings": store.data["settings"],
        "locked": store.locked,
        "fresh": store.fresh,
        "mediaDir": store.media_dir.display().to_string(),
    })
}

#[tauri::command]
fn upsert_note(
    app: AppHandle,
    window: WebviewWindow,
    state: State<AppState>,
    note: Value,
) -> Result<(), String> {
    let id = note["id"].as_str().ok_or("note id missing")?.to_string();
    check_id(&id)?;
    {
        let mut store = state.0.lock().unwrap();
        store.fresh = false;
        let notes = store.notes_mut();
        match notes.iter_mut().find(|existing| existing["id"] == id) {
            Some(existing) => *existing = note.clone(),
            None => notes.insert(0, note.clone()),
        }
        store.persist()?;
    }
    app.emit("note-updated", json!({ "note": note, "source": window.label() }))
        .map_err(err)
}

#[tauri::command]
fn delete_note(app: AppHandle, state: State<AppState>, id: String) -> Result<(), String> {
    check_id(&id)?;
    {
        let mut store = state.0.lock().unwrap();
        store.notes_mut().retain(|note| note["id"] != id);
        store.persist()?;
    }
    close_windows_for(&app, &id);
    app.emit("note-deleted", json!({ "id": id })).map_err(err)
}

#[tauri::command]
fn set_settings(
    app: AppHandle,
    window: WebviewWindow,
    state: State<AppState>,
    settings: Value,
) -> Result<(), String> {
    if !settings.is_object() {
        return Err("invalid settings".into());
    }
    {
        let mut store = state.0.lock().unwrap();
        store.data["settings"] = settings.clone();
        store.persist()?;
    }
    app.emit("settings-updated", json!({ "settings": settings, "source": window.label() }))
        .map_err(err)
}

fn apply_replacement(
    app: &AppHandle,
    state: &State<AppState>,
    notes: Value,
    settings: Value,
    locked: bool,
) -> Result<(), String> {
    if !notes.is_array() || !settings.is_object() {
        return Err("invalid state".into());
    }
    {
        let mut store = state.0.lock().unwrap();
        store.data = json!({ "notes": notes, "settings": settings });
        store.locked = locked;
        store.fresh = false;
        store.persist()?;
    }
    for (label, window) in app.webview_windows() {
        if label.starts_with("note-") || label.starts_with("reminder-") {
            let _ = window.destroy();
        }
    }
    app.emit("state-replaced", ()).map_err(err)?;
    app.emit("lock-changed", json!({ "locked": locked })).map_err(err)
}

#[tauri::command]
fn replace_state(
    app: AppHandle,
    state: State<AppState>,
    notes: Value,
    settings: Value,
    locked: bool,
) -> Result<(), String> {
    apply_replacement(&app, &state, notes, settings, locked)
}

#[tauri::command]
fn set_locked(app: AppHandle, state: State<AppState>, locked: bool) -> Result<(), String> {
    state.0.lock().unwrap().locked = locked;
    app.emit("lock-changed", json!({ "locked": locked })).map_err(err)
}

#[tauri::command]
fn save_media(state: State<AppState>, name: String, data: String) -> Result<String, String> {
    if !valid_media_name(&name) {
        return Err("invalid media name".into());
    }
    let bytes = STANDARD.decode(data.as_bytes()).map_err(err)?;
    let dir = state.0.lock().unwrap().media_dir.clone();
    fs::create_dir_all(&dir).map_err(err)?;
    fs::write(dir.join(&name), bytes).map_err(err)?;
    Ok(name)
}

#[tauri::command]
fn export_backup(app: AppHandle, state: State<AppState>, file_name: String) -> Result<String, String> {
    let valid_name = file_name.starts_with("paperdesk-backup-")
        && file_name.ends_with(".json")
        && file_name.chars().all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '.');
    if !valid_name {
        return Err("invalid backup file name".into());
    }
    let (data, media_dir, attachment_dir) = {
        let store = state.0.lock().unwrap();
        (store.data.clone(), store.media_dir.clone(), store.attachment_dir.clone())
    };
    let backup = json!({
        "version": 3,
        "notes": data["notes"],
        "settings": data["settings"],
        "media": read_files(&media_dir, valid_media_name),
        "attachments": read_files(&attachment_dir, valid_attachment_name),
    });
    let dir = app.path().document_dir().map_err(err)?.join("PaperDesk Backups");
    fs::create_dir_all(&dir).map_err(err)?;
    let path = dir.join(file_name);
    fs::write(&path, serde_json::to_vec_pretty(&backup).map_err(err)?).map_err(err)?;
    Ok(path.display().to_string())
}

fn read_files(dir: &Path, valid: fn(&str) -> bool) -> Map<String, Value> {
    let mut files = Map::new();
    if let Ok(entries) = fs::read_dir(dir) {
        for entry in entries.flatten() {
            let path = entry.path();
            let Some(name) = path.file_name().and_then(|n| n.to_str()) else { continue };
            if !valid(name) {
                continue;
            }
            if let Ok(bytes) = fs::read(&path) {
                files.insert(name.to_string(), Value::String(STANDARD.encode(bytes)));
            }
        }
    }
    files
}

fn write_files(dir: &Path, files: &Value, valid: fn(&str) -> bool) -> Result<(), String> {
    let Some(files) = files.as_object() else { return Ok(()) };
    fs::create_dir_all(dir).map_err(err)?;
    for (name, encoded) in files {
        let Some(encoded) = encoded.as_str() else { continue };
        if !valid(name) {
            continue;
        }
        let bytes = STANDARD.decode(encoded.as_bytes()).map_err(err)?;
        fs::write(dir.join(name), bytes).map_err(err)?;
    }
    Ok(())
}

#[tauri::command]
fn import_backup(app: AppHandle, state: State<AppState>, contents: String) -> Result<(), String> {
    let backup: Value = serde_json::from_str(&contents).map_err(err)?;
    if !backup["notes"].is_array() {
        return Err("invalid backup".into());
    }
    let (media_dir, attachment_dir) = {
        let store = state.0.lock().unwrap();
        (store.media_dir.clone(), store.attachment_dir.clone())
    };
    write_files(&media_dir, &backup["media"], valid_media_name)?;
    write_files(&attachment_dir, &backup["attachments"], valid_attachment_name)?;
    let settings = if backup["settings"].is_object() {
        backup["settings"].clone()
    } else {
        json!({})
    };
    apply_replacement(&app, &state, backup["notes"].clone(), settings, false)
}

#[tauri::command]
fn save_attachment(state: State<AppState>, ext: String, data: String) -> Result<String, String> {
    let ext = ext.to_ascii_lowercase();
    let name = format!("{}.{}", uuid_like(), if ext.is_empty() { "bin".into() } else { ext });
    if !valid_attachment_name(&name) {
        return Err("invalid file type".into());
    }
    let bytes = STANDARD.decode(data.as_bytes()).map_err(err)?;
    let dir = state.0.lock().unwrap().attachment_dir.clone();
    fs::create_dir_all(&dir).map_err(err)?;
    fs::write(dir.join(&name), bytes).map_err(err)?;
    Ok(name)
}

#[tauri::command]
fn open_attachment(app: AppHandle, state: State<AppState>, file: String) -> Result<(), String> {
    if !valid_attachment_name(&file) {
        return Err("invalid attachment".into());
    }
    let path = state.0.lock().unwrap().attachment_dir.join(&file);
    if !path.exists() {
        return Err("找不到這個檔案，可能已被刪除".into());
    }
    app.opener().open_path(path.display().to_string(), None::<&str>).map_err(err)
}

fn uuid_like() -> String {
    let nanos = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_nanos())
        .unwrap_or_default();
    let counter = NEXT_ATTACHMENT.fetch_add(1, std::sync::atomic::Ordering::Relaxed);
    format!("{nanos:x}-{counter:x}")
}

static NEXT_ATTACHMENT: std::sync::atomic::AtomicU64 = std::sync::atomic::AtomicU64::new(0);

fn valid_attachment_name(name: &str) -> bool {
    match name.rsplit_once('.') {
        Some((stem, ext)) => {
            !stem.is_empty()
                && stem.len() <= 64
                && stem.chars().all(|c| c.is_ascii_alphanumeric() || c == '-')
                && !ext.is_empty()
                && ext.len() <= 10
                && ext.chars().all(|c| c.is_ascii_alphanumeric())
        }
        None => false,
    }
}

#[tauri::command]
fn auto_backup(app: AppHandle, state: State<AppState>, date_key: String) -> Result<(), String> {
    let valid = date_key.len() == 10
        && date_key.chars().enumerate().all(|(i, c)| {
            if i == 4 || i == 7 {
                c == '-'
            } else {
                c.is_ascii_digit()
            }
        });
    if !valid {
        return Err("invalid date".into());
    }
    let dir = app.path().app_data_dir().map_err(err)?.join("auto-backups");
    fs::create_dir_all(&dir).map_err(err)?;
    let target = dir.join(format!("paperdesk-{date_key}.json"));
    if !target.exists() {
        let bytes = serde_json::to_vec(&state.0.lock().unwrap().data).map_err(err)?;
        fs::write(&target, bytes).map_err(err)?;
    }
    let mut files: Vec<PathBuf> = fs::read_dir(&dir)
        .map_err(err)?
        .flatten()
        .map(|entry| entry.path())
        .filter(|path| {
            path.file_name()
                .and_then(|n| n.to_str())
                .is_some_and(|n| n.starts_with("paperdesk-") && n.ends_with(".json"))
        })
        .collect();
    files.sort();
    let excess = files.len().saturating_sub(AUTO_BACKUP_KEEP);
    for path in files.into_iter().take(excess) {
        let _ = fs::remove_file(path);
    }
    Ok(())
}

// Window creation must happen in async commands; sync ones deadlock on Windows.
#[tauri::command]
async fn open_note_window(app: AppHandle, id: String) -> Result<(), String> {
    check_id(&id)?;
    let label = format!("note-{id}");
    if let Some(window) = app.get_webview_window(&label) {
        let _ = window.unminimize();
        let _ = window.show();
        let _ = window.set_focus();
        return Ok(());
    }
    WebviewWindowBuilder::new(&app, &label, WebviewUrl::App("index.html".into()))
        .initialization_script(&view_script(json!({ "mode": "note", "id": id })))
        .title("PaperDesk 便條")
        .inner_size(300.0, 340.0)
        .min_inner_size(28.0, 60.0)
        .decorations(false)
        .transparent(true)
        .shadow(false)
        .skip_taskbar(true)
        .disable_drag_drop_handler()
        .visible(false)
        .build()
        .map(|_| ())
        .map_err(err)
}

#[tauri::command]
fn close_note_window(app: AppHandle, id: String) -> Result<(), String> {
    check_id(&id)?;
    if let Some(window) = app.get_webview_window(&format!("note-{id}")) {
        window.destroy().map_err(err)?;
    }
    Ok(())
}

#[tauri::command]
async fn show_reminder(app: AppHandle, id: String, index: u32) -> Result<(), String> {
    check_id(&id)?;
    let label = format!("reminder-{id}");
    if app.get_webview_window(&label).is_some() {
        return Ok(());
    }
    WebviewWindowBuilder::new(&app, &label, WebviewUrl::App("index.html".into()))
        .initialization_script(&view_script(json!({ "mode": "reminder", "id": id, "index": index })))
        .title("PaperDesk 提醒")
        .inner_size(360.0, 168.0)
        .resizable(false)
        .decorations(false)
        .transparent(true)
        .shadow(false)
        .always_on_top(true)
        .skip_taskbar(true)
        .disable_drag_drop_handler()
        .focused(false)
        .visible(false)
        .build()
        .map(|_| ())
        .map_err(err)
}

#[tauri::command]
fn show_main_window(app: AppHandle) {
    show_main(&app);
}

#[tauri::command]
fn open_link(app: AppHandle, url: String) -> Result<(), String> {
    let lower = url.to_ascii_lowercase();
    if !(lower.starts_with("https://") || lower.starts_with("http://") || lower.starts_with("mailto:")) {
        return Err("unsupported link".into());
    }
    app.opener().open_url(url, None::<&str>).map_err(err)
}

fn setup_tray(app: &tauri::App) -> tauri::Result<()> {
    let open = MenuItem::with_id(app, "open", "開啟 PaperDesk", true, None::<&str>)?;
    let new_note = MenuItem::with_id(app, "new", "新增便條\tAlt+N", true, None::<&str>)?;
    let autostart_enabled = app.autolaunch().is_enabled().unwrap_or(false);
    let autostart = CheckMenuItem::with_id(app, "autostart", "開機自動啟動", true, autostart_enabled, None::<&str>)?;
    let quit = MenuItem::with_id(app, "quit", "結束 PaperDesk", true, None::<&str>)?;
    let separator_a = PredefinedMenuItem::separator(app)?;
    let separator_b = PredefinedMenuItem::separator(app)?;
    let items: [&dyn IsMenuItem<Wry>; 6] = [&open, &new_note, &separator_a, &autostart, &separator_b, &quit];
    let menu = Menu::with_items(app, &items)?;
    let autostart_item = autostart.clone();
    let mut tray = TrayIconBuilder::with_id("main")
        .tooltip("PaperDesk")
        .menu(&menu)
        .show_menu_on_left_click(false)
        .on_menu_event(move |app, event| match event.id().as_ref() {
            "open" => show_main(app),
            "new" => {
                let _ = app.emit_to("main", "global-new-note", ());
            }
            "autostart" => {
                let launcher = app.autolaunch();
                let _ = if launcher.is_enabled().unwrap_or(false) {
                    launcher.disable()
                } else {
                    launcher.enable()
                };
                let _ = autostart_item.set_checked(launcher.is_enabled().unwrap_or(false));
            }
            "quit" => app.exit(0),
            _ => {}
        })
        .on_tray_icon_event(|tray, event| {
            if let TrayIconEvent::Click {
                button: MouseButton::Left,
                button_state: MouseButtonState::Up,
                ..
            } = event
            {
                show_main(tray.app_handle());
            }
        });
    if let Some(icon) = app.default_window_icon() {
        tray = tray.icon(icon.clone());
    }
    tray.build(app)?;
    Ok(())
}

fn main() {
    tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| show_main(app)))
        .plugin(tauri_plugin_autostart::init(MacosLauncher::LaunchAgent, Some(vec!["--hidden"])))
        .plugin(tauri_plugin_opener::init())
        .plugin(
            tauri_plugin_global_shortcut::Builder::new()
                .with_handler(|app, shortcut, event| {
                    if event.state() == ShortcutState::Pressed && shortcut.matches(Modifiers::ALT, Code::KeyN) {
                        let _ = app.emit_to("main", "global-new-note", ());
                    }
                })
                .build(),
        )
        .setup(|app| {
            let dir = app.path().app_data_dir()?;
            fs::create_dir_all(&dir)?;
            app.manage(AppState(Mutex::new(load_store(&dir))));
            setup_tray(app)?;
            if let Err(error) = app
                .global_shortcut()
                .register(Shortcut::new(Some(Modifiers::ALT), Code::KeyN))
            {
                eprintln!("failed to register Alt+N: {error}");
            }
            if !std::env::args().any(|arg| arg == "--hidden") {
                show_main(app.handle());
            }
            Ok(())
        })
        .on_window_event(|window, event| {
            // Closing the manager only hides it so reminders and desktop notes keep working.
            if let WindowEvent::CloseRequested { api, .. } = event {
                if window.label() == "main" {
                    api.prevent_close();
                    let _ = window.hide();
                }
            }
        })
        .invoke_handler(tauri::generate_handler![
            get_state,
            upsert_note,
            delete_note,
            set_settings,
            replace_state,
            set_locked,
            save_media,
            export_backup,
            import_backup,
            auto_backup,
            open_note_window,
            close_note_window,
            show_reminder,
            show_main_window,
            open_link,
            save_attachment,
            open_attachment
        ])
        .run(tauri::generate_context!())
        .expect("error while running PaperDesk");
}
