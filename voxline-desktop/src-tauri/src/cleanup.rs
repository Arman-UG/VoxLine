use std::collections::HashMap;
use std::sync::{mpsc, Arc, Mutex};
use std::time::{Duration, Instant};

use serde::Serialize;
use tauri::{AppHandle, Emitter};

use crate::indicator::INDICATOR_WINDOW_LABEL;

const CLEANUP_TIMEOUT: Duration = Duration::from_millis(1500);

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CleanupRequestPayload {
    pub request_id: u64,
    pub raw_text: String,
}

#[derive(Debug, Clone)]
pub struct CleanupOutcome {
    pub cleaned_text: String,
    pub cleanup_ms: u64,
    pub used_fallback: bool,
}

struct PendingCleanup {
    next_id: u64,
    waiters: HashMap<u64, mpsc::Sender<(String, u64)>>,
}

#[derive(Clone)]
pub struct CleanupCoordinator {
    inner: Arc<Mutex<PendingCleanup>>,
}

impl Default for CleanupCoordinator {
    fn default() -> Self {
        Self {
            inner: Arc::new(Mutex::new(PendingCleanup {
                next_id: 1,
                waiters: HashMap::new(),
            })),
        }
    }
}

impl CleanupCoordinator {
    /// Sends the full raw transcript once to the WebView so VoxLine's existing
    /// pure-TypeScript cleanup.ts rules run with zero rule drift.
    pub fn clean_once(&self, app: &AppHandle, raw_text: &str) -> CleanupOutcome {
        let trimmed = raw_text.trim();
        if trimmed.is_empty() {
            return CleanupOutcome {
                cleaned_text: String::new(),
                cleanup_ms: 0,
                used_fallback: false,
            };
        }

        let start = Instant::now();
        let (tx, rx) = mpsc::channel::<(String, u64)>();

        let request_id = {
            let Ok(mut guard) = self.inner.lock() else {
                return CleanupOutcome {
                    cleaned_text: trimmed.to_string(),
                    cleanup_ms: 0,
                    used_fallback: true,
                };
            };
            let id = guard.next_id;
            guard.next_id += 1;
            guard.waiters.insert(id, tx);
            id
        };

        let payload = CleanupRequestPayload {
            request_id,
            raw_text: trimmed.to_string(),
        };

        if let Err(err) = app.emit_to(INDICATOR_WINDOW_LABEL, "cleanup-request", payload) {
            tracing::warn!(error = %err, "Failed to emit cleanup-request; using raw transcript");
            self.remove_waiter(request_id);
            return CleanupOutcome {
                cleaned_text: trimmed.to_string(),
                cleanup_ms: start.elapsed().as_millis() as u64,
                used_fallback: true,
            };
        }

        match rx.recv_timeout(CLEANUP_TIMEOUT) {
            Ok((cleaned_text, js_cleanup_ms)) => {
                let total_ms = start.elapsed().as_millis() as u64;
                tracing::info!(
                    request_id,
                    js_cleanup_ms,
                    roundtrip_ms = total_ms,
                    "VoxLine cleanup.ts completed"
                );
                CleanupOutcome {
                    cleaned_text,
                    cleanup_ms: total_ms,
                    used_fallback: false,
                }
            }
            Err(_) => {
                self.remove_waiter(request_id);
                tracing::warn!(
                    request_id,
                    timeout_ms = CLEANUP_TIMEOUT.as_millis() as u64,
                    "cleanup-request timed out; falling back to raw transcript"
                );
                CleanupOutcome {
                    cleaned_text: trimmed.to_string(),
                    cleanup_ms: start.elapsed().as_millis() as u64,
                    used_fallback: true,
                }
            }
        }
    }

    pub fn resolve(&self, request_id: u64, cleaned_text: String, cleanup_ms: u64) {
        if let Some(tx) = self.remove_waiter(request_id) {
            let _ = tx.send((cleaned_text, cleanup_ms));
        }
    }

    fn remove_waiter(&self, request_id: u64) -> Option<mpsc::Sender<(String, u64)>> {
        self.inner.lock().ok()?.waiters.remove(&request_id)
    }
}

#[tauri::command]
pub fn submit_cleanup_result(
    state: tauri::State<'_, CleanupCoordinator>,
    request_id: u64,
    cleaned_text: String,
    cleanup_ms: u64,
) {
    state.resolve(request_id, cleaned_text, cleanup_ms);
}
