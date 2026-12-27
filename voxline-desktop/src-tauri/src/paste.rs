use std::thread;
use std::time::{Duration, Instant};

use arboard::Clipboard;

use crate::hotkey;

const MODIFIER_WAIT_TIMEOUT: Duration = Duration::from_millis(350);
const CLIPBOARD_RESTORE_DELAY: Duration = Duration::from_millis(220);

#[derive(Debug, Clone)]
pub enum PasteOutcome {
    Pasted {
        paste_ms: u64,
        restored_previous: bool,
    },
    /// Cleaned text is safely placed on the clipboard, but simulated Ctrl+V
    /// could not be delivered (e.g. elevated/admin target app or SendInput failure).
    FallbackCopied {
        paste_ms: u64,
        reason: String,
    },
    /// Even writing to the clipboard failed.
    ClipboardWriteFailed(String),
}

/// Copies cleaned text, waits until Ctrl/Shift/Space are physically released,
/// simulates Ctrl+V via Win32 SendInput, and restores the previous clipboard
/// text after a short settle delay ONLY if nothing newer was copied meanwhile.
pub fn paste_and_restore(cleaned_text: &str) -> PasteOutcome {
    let start = Instant::now();

    let mut clipboard = match Clipboard::new() {
        Ok(cb) => cb,
        Err(err) => return PasteOutcome::ClipboardWriteFailed(err.to_string()),
    };

    // Snapshot previous text clipboard ONLY. If the clipboard held an image or
    // non-text format, we intentionally avoid overwriting it on restore failure.
    let previous_text = clipboard.get_text().ok();

    if let Err(err) = clipboard.set_text(cleaned_text.to_string()) {
        return PasteOutcome::ClipboardWriteFailed(err.to_string());
    }

    let seq_after_write = clipboard_sequence_number();

    // Wait until Ctrl, Shift, and Space are all up so SendInput(Ctrl+V) doesn't
    // collide with held modifiers (which would send Ctrl+Shift+V).
    let mods_clear = hotkey::wait_until_modifiers_released(MODIFIER_WAIT_TIMEOUT);
    if !mods_clear {
        return PasteOutcome::FallbackCopied {
            paste_ms: start.elapsed().as_millis() as u64,
            reason: "Modifier keys stayed held — kept text on clipboard".into(),
        };
    }

    // Small settle delay so target app sees the new clipboard owner.
    thread::sleep(Duration::from_millis(25));

    if let Err(reason) = send_ctrl_v() {
        // IMPORTANT: Keep cleaned text on clipboard; do NOT restore previous text.
        return PasteOutcome::FallbackCopied {
            paste_ms: start.elapsed().as_millis() as u64,
            reason,
        };
    }

    let paste_ms = start.elapsed().as_millis() as u64;

    let restored_previous = previous_text.is_some();
    if let Some(prev) = previous_text {
        thread::spawn(move || {
            thread::sleep(CLIPBOARD_RESTORE_DELAY);
            // Restore only if the user hasn't copied something else in the meantime.
            if let Some(expected) = seq_after_write {
                if clipboard_sequence_number() != Some(expected) {
                    tracing::info!("Skipping clipboard restore: clipboard changed after paste");
                    return;
                }
            }
            if let Ok(mut cb) = Clipboard::new() {
                if let Err(err) = cb.set_text(prev) {
                    tracing::warn!(error = %err, "Failed to restore previous clipboard text");
                }
            }
        });
    }

    PasteOutcome::Pasted {
        paste_ms,
        restored_previous,
    }
}

#[cfg(target_os = "windows")]
fn clipboard_sequence_number() -> Option<u32> {
    use windows::Win32::System::DataExchange::GetClipboardSequenceNumber;
    Some(unsafe { GetClipboardSequenceNumber() })
}

#[cfg(not(target_os = "windows"))]
fn clipboard_sequence_number() -> Option<u32> {
    None
}

#[cfg(target_os = "windows")]
fn send_ctrl_v() -> Result<(), String> {
    use std::mem::size_of;
    use windows::Win32::UI::Input::KeyboardAndMouse::{
        SendInput, INPUT, INPUT_0, INPUT_KEYBOARD, KEYBDINPUT, KEYEVENTF_KEYUP, VIRTUAL_KEY,
        VK_CONTROL, VK_V,
    };
    use windows::Win32::UI::WindowsAndMessaging::GetForegroundWindow;

    let fg = unsafe { GetForegroundWindow() };
    if fg.0.is_null() {
        return Err("No active target window".into());
    }

    let make_key = |vk: VIRTUAL_KEY, up: bool| INPUT {
        r#type: INPUT_KEYBOARD,
        Anonymous: INPUT_0 {
            ki: KEYBDINPUT {
                wVk: vk,
                wScan: 0,
                dwFlags: if up {
                    KEYEVENTF_KEYUP
                } else {
                    Default::default()
                },
                time: 0,
                dwExtraInfo: 0,
            },
        },
    };

    let inputs = [
        make_key(VK_CONTROL, false),
        make_key(VK_V, false),
        make_key(VK_V, true),
        make_key(VK_CONTROL, true),
    ];

    let sent = unsafe { SendInput(&inputs, size_of::<INPUT>() as i32) };
    if sent as usize != inputs.len() {
        return Err(format!(
            "SendInput injected {}/{} events (target app may be elevated/admin)",
            sent,
            inputs.len()
        ));
    }

    Ok(())
}

#[cfg(not(target_os = "windows"))]
fn send_ctrl_v() -> Result<(), String> {
    Err("Simulated Ctrl+V is only supported on Windows".into())
}
