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
    menu::{MenuBuilder, MenuItemBuilder, PredefinedMenuItem},
    tray::TrayIconBuilder,
    AppHandle, Manager,
};
use tracing_subscriber::{fmt, layer::SubscriberExt, util::SubscriberInitExt, EnvFilter};
use transcribe::{Transcriber, WhisperLocalTranscriber};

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

fn build_tray(app: &mut tauri::App, status_label: &str, tooltip: &str) -> tauri::Result<()> {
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
    Ok(())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    init_logging();

    let model_path = transcribe::default_model_path();
    let whisper = WhisperLocalTranscriber::new(model_path.clone());
    let model_present = whisper.is_model_present();
    if !model_present {
        tracing::warn!(
            expected_path = %model_path.display(),
            "Whisper GGML model not found; download ggml-base.en.bin before dictating"
        );
    }

    let transcriber: Arc<dyn Transcriber> = Arc::new(whisper);

    tauri::Builder::default()
        .manage(SessionState::default())
        .manage(ActiveRecorder::default())
        .manage(CleanupCoordinator::default())
        .manage(transcriber)
        .invoke_handler(tauri::generate_handler![cleanup::submit_cleanup_result])
        .setup(move |app| {
            indicator::configure_no_focus(app.handle());

            let (status_label, tooltip) = match hotkey::register(app.handle()) {
                Ok(()) if model_present => (
                    "Status: Ready (Hold Ctrl+Shift+Space)",
                    "VoxLine Desktop — Hold Ctrl+Shift+Space",
                ),
                Ok(()) => (
                    "Status: Missing Whisper model (see README)",
                    "VoxLine Desktop — Missing ggml-base.en.bin",
                ),
                Err(err) => {
                    tracing::error!(error = %err, "Global hotkey registration failed");
                    let app_handle = app.handle().clone();
                    thread::spawn(move || {
                        indicator::show_state(&app_handle, IndicatorKind::Error, "Hotkey conflict");
                        thread::sleep(Duration::from_millis(3000));
                        indicator::hide(&app_handle);
                    });
                    (
                        "Status: Hotkey conflict (Ctrl+Shift+Space)",
                        "VoxLine Desktop — Hotkey conflict",
                    )
                }
            };

            build_tray(app, status_label, tooltip)?;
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
