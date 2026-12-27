use std::sync::{Arc, Mutex};
use std::thread;
use std::time::{Duration, Instant};

use tauri::{AppHandle, Manager};
use tauri_plugin_global_shortcut::{Code, GlobalShortcutExt, Modifiers, Shortcut, ShortcutState};

use crate::audio::{self, AudioError, RecordingHandle};
use crate::cleanup::CleanupCoordinator;
use crate::indicator::{self, IndicatorKind};
use crate::paste::{self, PasteOutcome};
use crate::session::{log_latency, SessionState};
use crate::transcribe::{self, ModelDownloadState, TranscribeError, Transcriber};

const POLL_INTERVAL: Duration = Duration::from_millis(15);
const SHORT_PRESS_FLASH: Duration = Duration::from_millis(1100);
const ERROR_FLASH: Duration = Duration::from_millis(2200);
const FALLBACK_COPY_FLASH: Duration = Duration::from_millis(2600);

#[derive(Default)]
pub struct ActiveRecorder {
    inner: Mutex<Option<(u64, RecordingHandle)>>,
}

impl ActiveRecorder {
    pub fn store(&self, session_id: u64, handle: RecordingHandle) {
        if let Ok(mut guard) = self.inner.lock() {
            *guard = Some((session_id, handle));
        }
    }

    pub fn take_for_session(&self, expected_session_id: u64) -> Option<RecordingHandle> {
        let mut guard = self.inner.lock().ok()?;
        if let Some((sid, _)) = guard.as_ref() {
            if *sid == expected_session_id {
                return guard.take().map(|(_, h)| h);
            }
        }
        None
    }
}

pub fn push_to_talk_shortcut() -> Shortcut {
    Shortcut::new(Some(Modifiers::CONTROL | Modifiers::SHIFT), Code::Space)
}

/// Registers global Ctrl+Shift+Space. Returns Ok(()) on success or an error string
/// if another application already owns the shortcut.
pub fn register(app: &AppHandle) -> Result<(), String> {
    let target = push_to_talk_shortcut();

    let plugin = tauri_plugin_global_shortcut::Builder::new()
        .with_handler(move |app_handle, shortcut, event| {
            if shortcut != &target {
                return;
            }
            match event.state() {
                ShortcutState::Pressed => on_hotkey_pressed(app_handle),
                ShortcutState::Released => on_hotkey_released(app_handle),
            }
        })
        .build();

    app.plugin(plugin)
        .map_err(|err| format!("Failed to initialize global shortcut plugin: {}", err))?;

    app.global_shortcut().register(target).map_err(|err| {
        format!(
            "Could not register Ctrl+Shift+Space (another app may already be using it): {}",
            err
        )
    })?;

    tracing::info!("Registered global push-to-talk hotkey: Ctrl+Shift+Space");
    Ok(())
}

fn on_hotkey_pressed(app: &AppHandle) {
    let state = app.state::<SessionState>().inner().clone();
    let dl_state = app.state::<Arc<ModelDownloadState>>().inner().clone();
    let model_path = transcribe::default_model_path();

    if !model_path.exists() {
        if dl_state.is_downloading() {
            flash_and_hide(
                app,
                &state,
                IndicatorKind::Processing,
                "Downloading model…",
                Duration::from_millis(1600),
            );
            return;
        }
        // Automatically retry download if an earlier run was offline.
        crate::spawn_model_download(app.clone(), dl_state, model_path);
        flash_and_hide(
            app,
            &state,
            IndicatorKind::Processing,
            "Downloading model…",
            Duration::from_millis(1800),
        );
        return;
    }

    let Some(session_id) = state.try_begin_listening() else {
        return;
    };

    tracing::info!(session_id, "Hotkey pressed (Ctrl+Shift+Space)");
    indicator::show_state(app, IndicatorKind::Listening, "Listening…");

    // Start microphone capture on a worker thread so the hotkey callback returns immediately.
    let app_for_audio = app.clone();
    let state_for_audio = state.clone();
    thread::spawn(move || match audio::start_recording() {
        Ok(handle) => {
            if state_for_audio.is_listening(session_id) {
                app_for_audio
                    .state::<ActiveRecorder>()
                    .store(session_id, handle);
            } else {
                // User already released before mic stream opened; stop cleanly.
                let _ = handle.stop();
            }
        }
        Err(err) => {
            if state_for_audio.cancel_listening(session_id) {
                let outcome = match err {
                    AudioError::NoMicrophone => "no_mic",
                    AudioError::DeviceError(_) => "mic_error",
                };
                tracing::error!(session_id, error = %err, "Failed to open microphone");
                log_latency(session_id, 0, 0, 0, 0, 0, outcome);
                let label = match err {
                    AudioError::NoMicrophone => "No microphone found",
                    AudioError::DeviceError(_) => "Microphone unavailable",
                };
                flash_and_hide(&app_for_audio, &state_for_audio, IndicatorKind::Error, label, ERROR_FLASH);
            }
        }
    });

    // On Windows, RegisterHotKey only fires WM_HOTKEY on press, never on release.
    // Poll GetAsyncKeyState at 15ms ONLY while actively listening so we catch the
    // exact moment the user releases Space, Ctrl, or Shift.
    #[cfg(target_os = "windows")]
    {
        let app_handle = app.clone();
        thread::spawn(move || {
            loop {
                if !state.is_listening(session_id) {
                    return;
                }
                if !win32::is_chord_held() {
                    on_hotkey_released(&app_handle);
                    return;
                }
                thread::sleep(POLL_INTERVAL);
            }
        });
    }
}

fn on_hotkey_released(app: &AppHandle) {
    let state = app.state::<SessionState>().inner().clone();
    let Some((snapshot, too_short)) = state.release_listening() else {
        return;
    };

    let recorder_handle = app
        .state::<ActiveRecorder>()
        .take_for_session(snapshot.session_id);

    if too_short {
        if let Some(handle) = recorder_handle {
            thread::spawn(move || {
                let _ = handle.stop();
            });
        }
        let elapsed_ms = snapshot.released_at.elapsed().as_millis() as u64;
        log_latency(
            snapshot.session_id,
            snapshot.hold_ms,
            0,
            0,
            0,
            elapsed_ms,
            "too_short",
        );
        flash_and_hide(
            app,
            &state,
            IndicatorKind::Error,
            "Hold longer to speak",
            SHORT_PRESS_FLASH,
        );
        return;
    }

    tracing::info!(
        session_id = snapshot.session_id,
        hold_ms = snapshot.hold_ms,
        "Hotkey released"
    );
    indicator::show_state(app, IndicatorKind::Processing, "Processing…");

    let app_handle = app.clone();
    thread::spawn(move || {
        // 1. Stop recording and grab 16 kHz mono samples.
        let Some(handle) = recorder_handle else {
            let total_ms = snapshot.released_at.elapsed().as_millis() as u64;
            log_latency(
                snapshot.session_id,
                snapshot.hold_ms,
                0,
                0,
                0,
                total_ms,
                "empty_audio",
            );
            state.finish_processing(snapshot.session_id);
            flash_and_hide(
                &app_handle,
                &state,
                IndicatorKind::Error,
                "No speech detected",
                ERROR_FLASH,
            );
            return;
        };

        let recorded = match handle.stop() {
            Ok(audio_data) => audio_data,
            Err(err) => {
                tracing::error!(session_id = snapshot.session_id, error = %err, "Recording stop failed");
                let total_ms = snapshot.released_at.elapsed().as_millis() as u64;
                log_latency(
                    snapshot.session_id,
                    snapshot.hold_ms,
                    0,
                    0,
                    0,
                    total_ms,
                    "mic_error",
                );
                state.finish_processing(snapshot.session_id);
                flash_and_hide(
                    &app_handle,
                    &state,
                    IndicatorKind::Error,
                    "Microphone error",
                    ERROR_FLASH,
                );
                return;
            }
        };

        if recorded.is_empty_or_silent() {
            tracing::info!(
                session_id = snapshot.session_id,
                samples_16k = recorded.samples_16k_mono.len(),
                rms = format_args!("{:.5}", recorded.rms),
                "Skipping transcription: empty or silent audio"
            );
            let total_ms = snapshot.released_at.elapsed().as_millis() as u64;
            log_latency(
                snapshot.session_id,
                snapshot.hold_ms,
                0,
                0,
                0,
                total_ms,
                "empty_audio",
            );
            state.finish_processing(snapshot.session_id);
            flash_and_hide(
                &app_handle,
                &state,
                IndicatorKind::Error,
                "No speech detected",
                ERROR_FLASH,
            );
            return;
        }

        // 2. Transcribe locally via the swappable Transcriber trait.
        let transcriber: Arc<dyn Transcriber> = app_handle
            .state::<Arc<dyn Transcriber>>()
            .inner()
            .clone();

        let trans_res = match transcriber.transcribe(&recorded.samples_16k_mono, Some("en")) {
            Ok(out) => out,
            Err(err) => {
                let (label, outcome) = match &err {
                    TranscribeError::ModelMissing(_) => ("Whisper model missing", "model_missing"),
                    TranscribeError::Engine(_) => ("Transcription failed", "transcribe_error"),
                };
                tracing::error!(
                    session_id = snapshot.session_id,
                    engine = transcriber.engine_name(),
                    error = %err,
                    "Transcription failed"
                );
                let total_ms = snapshot.released_at.elapsed().as_millis() as u64;
                log_latency(
                    snapshot.session_id,
                    snapshot.hold_ms,
                    0,
                    0,
                    0,
                    total_ms,
                    outcome,
                );
                state.finish_processing(snapshot.session_id);
                flash_and_hide(&app_handle, &state, IndicatorKind::Error, label, ERROR_FLASH);
                return;
            }
        };

        if trans_res.text.trim().is_empty() {
            let total_ms = snapshot.released_at.elapsed().as_millis() as u64;
            log_latency(
                snapshot.session_id,
                snapshot.hold_ms,
                trans_res.duration_ms,
                0,
                0,
                total_ms,
                "empty_transcript",
            );
            state.finish_processing(snapshot.session_id);
            flash_and_hide(
                &app_handle,
                &state,
                IndicatorKind::Error,
                "No speech heard",
                ERROR_FLASH,
            );
            return;
        }

        // 3. Run VoxLine cleanup.ts once on the full transcript.
        let cleanup_coord = app_handle.state::<CleanupCoordinator>().inner().clone();
        let clean_res = cleanup_coord.clean_once(&app_handle, &trans_res.text);
        if clean_res.cleaned_text.trim().is_empty() {
            let total_ms = snapshot.released_at.elapsed().as_millis() as u64;
            log_latency(
                snapshot.session_id,
                snapshot.hold_ms,
                trans_res.duration_ms,
                clean_res.cleanup_ms,
                0,
                total_ms,
                "empty_cleaned",
            );
            state.finish_processing(snapshot.session_id);
            flash_and_hide(
                &app_handle,
                &state,
                IndicatorKind::Error,
                "No speech heard",
                ERROR_FLASH,
            );
            return;
        }

        tracing::info!(
            session_id = snapshot.session_id,
            engine = trans_res.engine,
            raw_chars = trans_res.text.len(),
            clean_chars = clean_res.cleaned_text.len(),
            cleanup_fallback = clean_res.used_fallback,
            "Transcript cleaned; pasting at cursor"
        );

        // 4. Paste via clipboard + SendInput(Ctrl+V), then safely restore clipboard.
        match paste::paste_and_restore(&clean_res.cleaned_text) {
            PasteOutcome::Pasted {
                paste_ms,
                restored_previous,
            } => {
                let total_ms = snapshot.released_at.elapsed().as_millis() as u64;
                tracing::info!(
                    session_id = snapshot.session_id,
                    restored_previous,
                    total_release_to_paste_ms = total_ms,
                    "Paste succeeded"
                );
                log_latency(
                    snapshot.session_id,
                    snapshot.hold_ms,
                    trans_res.duration_ms,
                    clean_res.cleanup_ms,
                    paste_ms,
                    total_ms,
                    "pasted",
                );
                if state.finish_processing(snapshot.session_id) {
                    indicator::hide(&app_handle);
                }
            }
            PasteOutcome::FallbackCopied { paste_ms, reason } => {
                let total_ms = snapshot.released_at.elapsed().as_millis() as u64;
                tracing::warn!(
                    session_id = snapshot.session_id,
                    reason = %reason,
                    "Paste failed; kept cleaned text on clipboard"
                );
                log_latency(
                    snapshot.session_id,
                    snapshot.hold_ms,
                    trans_res.duration_ms,
                    clean_res.cleanup_ms,
                    paste_ms,
                    total_ms,
                    "paste_fallback_copied",
                );
                state.finish_processing(snapshot.session_id);
                flash_and_hide(
                    &app_handle,
                    &state,
                    IndicatorKind::FallbackCopy,
                    "Copied — press Ctrl+V",
                    FALLBACK_COPY_FLASH,
                );
            }
            PasteOutcome::ClipboardWriteFailed(reason) => {
                let total_ms = snapshot.released_at.elapsed().as_millis() as u64;
                tracing::error!(
                    session_id = snapshot.session_id,
                    reason = %reason,
                    "Clipboard write failed"
                );
                log_latency(
                    snapshot.session_id,
                    snapshot.hold_ms,
                    trans_res.duration_ms,
                    clean_res.cleanup_ms,
                    0,
                    total_ms,
                    "clipboard_error",
                );
                state.finish_processing(snapshot.session_id);
                flash_and_hide(
                    &app_handle,
                    &state,
                    IndicatorKind::Error,
                    "Clipboard error",
                    ERROR_FLASH,
                );
            }
        }
    });
}

fn flash_and_hide(
    app: &AppHandle,
    state: &SessionState,
    kind: IndicatorKind,
    label: &'static str,
    duration: Duration,
) {
    indicator::show_state(app, kind, label);
    let app_handle = app.clone();
    let state_clone = state.clone();
    let next_id_at_flash = state.current_next_id();
    thread::spawn(move || {
        thread::sleep(duration);
        if state_clone.is_idle() && state_clone.current_next_id() == next_id_at_flash {
            indicator::hide(&app_handle);
        }
    });
}

/// Waits until Ctrl, Shift, and Space are all physically released so simulated
/// Ctrl+V doesn't collide with held modifiers (e.g. Ctrl+Shift+V).
pub fn wait_until_modifiers_released(timeout: Duration) -> bool {
    #[cfg(target_os = "windows")]
    {
        let start = Instant::now();
        while start.elapsed() < timeout {
            if !win32::any_chord_key_down() {
                return true;
            }
            thread::sleep(Duration::from_millis(10));
        }
        false
    }

    #[cfg(not(target_os = "windows"))]
    {
        let _ = timeout;
        true
    }
}

#[cfg(target_os = "windows")]
mod win32 {
    use windows::Win32::UI::Input::KeyboardAndMouse::{
        GetAsyncKeyState, VK_CONTROL, VK_SHIFT, VK_SPACE,
    };

    fn is_down(vk: i32) -> bool {
        // High bit (sign bit on SHORT / i16) is set when the physical key is down.
        unsafe { GetAsyncKeyState(vk) < 0 }
    }

    pub fn is_chord_held() -> bool {
        is_down(VK_CONTROL.0 as i32) && is_down(VK_SHIFT.0 as i32) && is_down(VK_SPACE.0 as i32)
    }

    pub fn any_chord_key_down() -> bool {
        is_down(VK_CONTROL.0 as i32) || is_down(VK_SHIFT.0 as i32) || is_down(VK_SPACE.0 as i32)
    }
}
