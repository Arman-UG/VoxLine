mod audio;
mod cleanup;
mod hotkey;
mod indicator;
mod paste;
mod session;
mod transcribe;

use std::fs::{self, File, OpenOptions};
use std::io::{self, Write};
use std::path::PathBuf;
use std::sync::{Arc, Mutex};
use std::thread;
use std::time::Duration;

use cleanup::CleanupCoordinator;
use hotkey::ActiveRecorder;
use indicator::IndicatorKind;
use session::SessionState;
use tauri::{
    menu::{MenuBuilder, MenuItem, MenuItemBuilder, PredefinedMenuItem},
    tray::TrayIconBuilder,
    AppHandle, Manager,
};
use tracing_subscriber::{fmt, layer::SubscriberExt, util::SubscriberInitExt, EnvFilter};
use transcribe::{ModelDownloadState, Transcriber, WhisperLocalTranscriber};

struct TrayStatusItem(Mutex<Option<MenuItem<tauri::Wry>>>);

#[derive(Clone)]
struct SharedFileWriter {
    file: Arc<Mutex<File>>,
}

impl Write for SharedFileWriter {
    fn write(&mut self, buf: &[u8]) -> io::Result<usize> {
        let mut file = self
            .file
            .lock()
            .map_err(|_| io::Error::new(io::ErrorKind::Other, "log lock poisoned"))?;
        file.write(buf)
    }

    fn flush(&mut self) -> io::Result<()> {
        let mut file = self
            .file
            .lock()
            .map_err(|_| io::Error::new(io::ErrorKind::Other, "log lock poisoned"))?;
        file.flush()
    }
}

fn log_file_path() -> PathBuf {
    let base = std::env::var_os("APPDATA")
        .map(PathBuf::from)
        .unwrap_or_else(std::env::temp_dir);
    base.join("VoxLineDesktop")
        .join("logs")
        .join("voxline-desktop.log")
}

fn init_logging() {
    let filter = EnvFilter::try_from_default_env().unwrap_or_else(|_| EnvFilter::new("info"));
    let path = log_file_path();

    if let Some(parent) = path.parent() {
        let _ = fs::create_dir_all(parent);
    }

    let file_layer = OpenOptions::new()
        .create(true)
        .append(true)
        .open(&path)
        .ok()
        .map(|file| {
            let shared = Arc::new(Mutex::new(file));
            fmt::layer()
                .with_ansi(false)
                .with_writer(move || SharedFileWriter {
                    file: Arc::clone(&shared),
                })
        });

    let registry = tracing_subscriber::registry()
        .with(filter)
        .with(fmt::layer());

    match file_layer {
        Some(layer) => {
            let _ = registry.with(layer).try_init();
        }
        None => {
            let _ = registry.try_init();
        }
    }

    tracing::info!(log_path = %path.display(), "VoxLine Desktop logging initialized");
}

fn update_tray_status(app: &AppHandle, status_text: &str, tooltip_text: &str) {
    if let Some(item_state) = app.try_state::<TrayStatusItem>() {
        if let Ok(guard) = item_state.0.lock() {
            if let Some(item) = guard.as_ref() {
                let _ = item.set_text(status_text);
            }
        }
    }
    if let Some(tray) = app.tray_by_id("voxline-tray") {
        let _ = tray.set_tooltip(Some(tooltip_text));
    }
}

pub fn spawn_model_download(
    app: AppHandle,
    dl_state: Arc<ModelDownloadState>,
    model_path: PathBuf,
) {
    if !dl_state.try_start() {
        return;
    }

    update_tray_status(
        &app,
        "Status: Downloading speech model (0%)…",
        "VoxLine Desktop — Downloading speech model…",
    );
    indicator::show_state(&app, IndicatorKind::Processing, "Downloading model…");

    thread::spawn(move || {
        let app_progress = app.clone();
        let result = transcribe::download_default_model(&model_path, move |pct_opt, mb| {
            let (status, tooltip, pill) = match pct_opt {
                Some(pct) => (
                    format!("Status: Downloading speech model ({pct}%)…"),
                    format!("VoxLine Desktop — Downloading model ({pct}%)"),
                    format!("Downloading model {pct}%"),
                ),
                None => (
                    format!("Status: Downloading speech model ({mb} MB)…"),
                    format!("VoxLine Desktop — Downloading model ({mb} MB)"),
                    format!("Downloading {mb} MB…"),
                ),
            };
            update_tray_status(&app_progress, &status, &tooltip);
            indicator::show_state(&app_progress, IndicatorKind::Processing, pill);
        });

        dl_state.finish();

        match result {
            Ok(()) => {
                update_tray_status(
                    &app,
                    "Status: Ready (Hold Ctrl+Shift+Space)",
                    "VoxLine Desktop — Hold Ctrl+Shift+Space",
                );
                indicator::show_state(&app, IndicatorKind::Listening, "Ready — Ctrl+Shift+Space");
                thread::sleep(Duration::from_millis(3200));
                if app.state::<SessionState>().is_idle() {
                    indicator::hide(&app);
                }
            }
            Err(err) => {
                tracing::error!(error = %err, "Automatic Whisper model download failed");
                update_tray_status(
                    &app,
                    "Status: Model download failed (press hotkey to retry)",
                    "VoxLine Desktop — Model download failed",
                );
                indicator::show_state(&app, IndicatorKind::Error, "Model download failed");
                thread::sleep(Duration::from_millis(3500));
                if app.state::<SessionState>().is_idle() {
                    indicator::hide(&app);
                }
            }
        }
    });
}

fn flash_ready_pill(app: AppHandle) {
    thread::spawn(move || {
        let state = app.state::<SessionState>();
        if !state.is_idle() {
            return;
        }
        let next_id = state.current_next_id();
        indicator::show_state(&app, IndicatorKind::Listening, "Ready — Ctrl+Shift+Space");
        thread::sleep(Duration::from_millis(2400));
        if state.is_idle() && state.current_next_id() == next_id {
            indicator::hide(&app);
        }
    });
}

fn flash_indicator_for_test(app: AppHandle, kind: IndicatorKind, label: &'static str, ms: u64) {
    thread::spawn(move || {
        thread::sleep(Duration::from_millis(600));
        let state = app.state::<SessionState>();
        if !state.is_idle() {
            return;
        }
        let next_id_at_flash = state.current_next_id();
        indicator::show_state(&app, kind, label);
        thread::sleep(Duration::from_millis(ms));
        if state.is_idle() && state.current_next_id() == next_id_at_flash {
            indicator::hide(&app);
        }
    });
}

fn build_tray(
    app: &mut tauri::App,
    status_label: &str,
    tooltip: &str,
) -> tauri::Result<MenuItem<tauri::Wry>> {
    let status_item = MenuItemBuilder::with_id("status", status_label)
        .enabled(false)
        .build(app)?;
    let test_pill =
        MenuItemBuilder::with_id("test_pill", "Test Pill: Focus Check (2s)").build(app)?;
    let sep1 = PredefinedMenuItem::separator(app)?;
    let sep2 = PredefinedMenuItem::separator(app)?;
    let quit_item = MenuItemBuilder::with_id("quit", "Quit VoxLine Desktop").build(app)?;

    let menu = MenuBuilder::new(app)
        .items(&[&status_item, &sep1, &test_pill, &sep2, &quit_item])
        .build()?;

    let mut tray_builder = TrayIconBuilder::with_id("voxline-tray")
        .tooltip(tooltip)
        .menu(&menu)
        .show_menu_on_left_click(true)
        .on_menu_event(|app_handle, event| match event.id().as_ref() {
            "test_pill" => {
                flash_indicator_for_test(
                    app_handle.clone(),
                    IndicatorKind::Listening,
                    "Listening…",
                    2000,
                );
            }
            "quit" => {
                tracing::info!("Quitting VoxLine Desktop from tray menu");
                app_handle.exit(0);
            }
            _ => {}
        });

    if let Some(icon) = app.default_window_icon() {
        tray_builder = tray_builder.icon(icon.clone());
    }

    let _tray = tray_builder.build(app)?;
    Ok(status_item)
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    init_logging();

    let model_path = transcribe::default_model_path();
    let whisper = WhisperLocalTranscriber::new(model_path.clone());
    let model_present = whisper.is_model_present();

    let transcriber: Arc<dyn Transcriber> = Arc::new(whisper);
    let dl_state = Arc::new(ModelDownloadState::default());

    tauri::Builder::default()
        .manage(SessionState::default())
        .manage(ActiveRecorder::default())
        .manage(CleanupCoordinator::default())
        .manage(TrayStatusItem(Mutex::new(None)))
        .manage(transcriber)
        .manage(Arc::clone(&dl_state))
        .invoke_handler(tauri::generate_handler![cleanup::submit_cleanup_result])
        .setup(move |app| {
            indicator::configure_no_focus(app.handle());

            let hotkey_res = hotkey::register(app.handle());
            let (status_label, tooltip) = match &hotkey_res {
                Ok(()) if model_present => (
                    "Status: Ready (Hold Ctrl+Shift+Space)",
                    "VoxLine Desktop — Hold Ctrl+Shift+Space",
                ),
                Ok(()) => (
                    "Status: Downloading speech model…",
                    "VoxLine Desktop — Downloading speech model…",
                ),
                Err(_) => (
                    "Status: Hotkey conflict (Ctrl+Shift+Space)",
                    "VoxLine Desktop — Hotkey conflict",
                ),
            };

            let status_item = build_tray(app, status_label, tooltip)?;
            if let Ok(mut guard) = app.state::<TrayStatusItem>().0.lock() {
                *guard = Some(status_item);
            }

            if let Err(err) = hotkey_res {
                tracing::error!(error = %err, "Global hotkey registration failed");
                let app_handle = app.handle().clone();
                thread::spawn(move || {
                    indicator::show_state(&app_handle, IndicatorKind::Error, "Hotkey conflict");
                    thread::sleep(Duration::from_millis(3000));
                    indicator::hide(&app_handle);
                });
            } else if !model_present {
                spawn_model_download(
                    app.handle().clone(),
                    Arc::clone(&dl_state),
                    model_path.clone(),
                );
            } else {
                // Show a brief non-focus confirmation so users know VoxLine is running.
                flash_ready_pill(app.handle().clone());
            }

            tracing::info!(
                model_present,
                model_path = %model_path.display(),
                "VoxLine Desktop v1 started"
            );
            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("error while running VoxLine Desktop");
}
