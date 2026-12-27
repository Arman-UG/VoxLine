use serde::Serialize;
use tauri::{AppHandle, Emitter, Manager, PhysicalPosition, WebviewWindow};

pub const INDICATOR_WINDOW_LABEL: &str = "indicator";

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum IndicatorKind {
    Idle,
    Listening,
    Processing,
    Error,
    FallbackCopy,
}

#[derive(Debug, Clone, Serialize)]
pub struct IndicatorPayload {
    pub kind: IndicatorKind,
    pub label: String,
}

pub fn get_window(app: &AppHandle) -> Option<WebviewWindow> {
    app.get_webview_window(INDICATOR_WINDOW_LABEL)
}

/// Apply Win32 extended styles so the indicator pill stays on top, hides from
/// Alt+Tab / taskbar, ignores mouse clicks, and can never activate or steal focus.
pub fn configure_no_focus(app: &AppHandle) {
    let Some(window) = get_window(app) else {
        tracing::warn!("Indicator window '{}' not found during setup", INDICATOR_WINDOW_LABEL);
        return;
    };

    position_bottom_center(app, &window);

    #[cfg(target_os = "windows")]
    {
        if let Ok(raw_hwnd) = window.hwnd() {
            let hwnd_val = raw_hwnd.0 as isize;
            unsafe {
                win32::apply_no_activate_styles(hwnd_val);
            }
        } else {
            tracing::warn!("Failed to read HWND for indicator window");
        }
    }
}

pub fn show_state(app: &AppHandle, kind: IndicatorKind, label: impl Into<String>) {
    let payload = IndicatorPayload {
        kind,
        label: label.into(),
    };

    if let Err(err) = app.emit_to(INDICATOR_WINDOW_LABEL, "indicator-state", payload.clone()) {
        tracing::warn!("Failed to emit indicator-state event: {}", err);
    }

    let Some(window) = get_window(app) else {
        return;
    };

    position_bottom_center(app, &window);

    #[cfg(target_os = "windows")]
    {
        if let Ok(raw_hwnd) = window.hwnd() {
            unsafe {
                win32::show_no_activate(raw_hwnd.0 as isize);
            }
            tracing::info!(kind = ?payload.kind, label = %payload.label, "Indicator shown (SW_SHOWNOACTIVATE)");
            return;
        }
    }

    #[cfg(not(target_os = "windows"))]
    {
        let _ = window.show();
        tracing::info!(kind = ?payload.kind, label = %payload.label, "Indicator shown");
    }
}

pub fn hide(app: &AppHandle) {
    let payload = IndicatorPayload {
        kind: IndicatorKind::Idle,
        label: String::new(),
    };
    let _ = app.emit_to(INDICATOR_WINDOW_LABEL, "indicator-state", payload);

    let Some(window) = get_window(app) else {
        return;
    };

    #[cfg(target_os = "windows")]
    {
        if let Ok(raw_hwnd) = window.hwnd() {
            unsafe {
                win32::hide_window(raw_hwnd.0 as isize);
            }
            tracing::info!("Indicator hidden");
            return;
        }
    }

    #[cfg(not(target_os = "windows"))]
    {
        let _ = window.hide();
        tracing::info!("Indicator hidden");
    }
}

fn position_bottom_center(app: &AppHandle, window: &WebviewWindow) {
    let Ok(Some(monitor)) = app.primary_monitor() else {
        return;
    };
    let Ok(win_size) = window.outer_size() else {
        return;
    };

    let mon_pos = monitor.position();
    let mon_size = monitor.size();
    let scale = monitor.scale_factor();
    let bottom_margin = (56.0 * scale).round() as i32;

    let x = mon_pos.x + (mon_size.width as i32 - win_size.width as i32) / 2;
    let y = mon_pos.y + mon_size.height as i32 - win_size.height as i32 - bottom_margin;

    if let Err(err) = window.set_position(PhysicalPosition::new(x, y)) {
        tracing::warn!("Failed to position indicator window: {}", err);
    }
}

#[cfg(target_os = "windows")]
mod win32 {
    use core::ffi::c_void;
    use windows::Win32::Foundation::HWND;
    use windows::Win32::UI::WindowsAndMessaging::{
        GetWindowLongPtrW, SetWindowLongPtrW, SetWindowPos, ShowWindow, GWL_EXSTYLE,
        HWND_TOPMOST, SWP_FRAMECHANGED, SWP_NOACTIVATE, SWP_NOMOVE, SWP_NOSIZE, SW_HIDE,
        SW_SHOWNOACTIVATE, WS_EX_NOACTIVATE, WS_EX_TOOLWINDOW, WS_EX_TOPMOST, WS_EX_TRANSPARENT,
    };

    pub unsafe fn apply_no_activate_styles(raw_hwnd: isize) {
        let hwnd = HWND(raw_hwnd as *mut c_void);
        let current = GetWindowLongPtrW(hwnd, GWL_EXSTYLE);
        let flags = WS_EX_NOACTIVATE.0 as isize
            | WS_EX_TOOLWINDOW.0 as isize
            | WS_EX_TOPMOST.0 as isize
            | WS_EX_TRANSPARENT.0 as isize;
        SetWindowLongPtrW(hwnd, GWL_EXSTYLE, current | flags);
        let _ = SetWindowPos(
            hwnd,
            HWND_TOPMOST,
            0,
            0,
            0,
            0,
            SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE | SWP_FRAMECHANGED,
        );
    }

    pub unsafe fn show_no_activate(raw_hwnd: isize) {
        let hwnd = HWND(raw_hwnd as *mut c_void);
        apply_no_activate_styles(raw_hwnd);
        let _ = ShowWindow(hwnd, SW_SHOWNOACTIVATE);
    }

    pub unsafe fn hide_window(raw_hwnd: isize) {
        let hwnd = HWND(raw_hwnd as *mut c_void);
        let _ = ShowWindow(hwnd, SW_HIDE);
    }
}
