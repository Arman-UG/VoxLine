use std::sync::{Arc, Mutex};
use std::time::Instant;

pub const MIN_HOLD_MS: u64 = 250;

#[derive(Debug, Clone)]
pub enum SessionPhase {
    Idle,
    Listening {
        session_id: u64,
        started_at: Instant,
    },
    Processing {
        session_id: u64,
        released_at: Instant,
        hold_ms: u64,
    },
}

#[derive(Debug)]
struct InnerState {
    next_session_id: u64,
    phase: SessionPhase,
}

#[derive(Debug, Clone)]
pub struct SessionSnapshot {
    pub session_id: u64,
    pub hold_ms: u64,
    pub released_at: Instant,
}

#[derive(Clone)]
pub struct SessionState {
    inner: Arc<Mutex<InnerState>>,
}

impl Default for SessionState {
    fn default() -> Self {
        Self {
            inner: Arc::new(Mutex::new(InnerState {
                next_session_id: 1,
                phase: SessionPhase::Idle,
            })),
        }
    }
}

impl SessionState {
    /// Transitions Idle -> Listening. Returns Some(session_id) if started, or None
    /// if a session is already active (guards against OS key-repeat events).
    pub fn try_begin_listening(&self) -> Option<u64> {
        let mut guard = self.inner.lock().ok()?;
        if !matches!(guard.phase, SessionPhase::Idle) {
            return None;
        }
        let session_id = guard.next_session_id;
        guard.next_session_id += 1;
        guard.phase = SessionPhase::Listening {
            session_id,
            started_at: Instant::now(),
        };
        Some(session_id)
    }

    pub fn is_listening(&self, expected_session_id: u64) -> bool {
        let Ok(guard) = self.inner.lock() else {
            return false;
        };
        matches!(
            guard.phase,
            SessionPhase::Listening { session_id, .. } if session_id == expected_session_id
        )
    }

    pub fn is_idle(&self) -> bool {
        let Ok(guard) = self.inner.lock() else {
            return false;
        };
        matches!(guard.phase, SessionPhase::Idle)
    }

    /// Current generation id for cancelling stale UI flash timers safely.
    pub fn current_next_id(&self) -> u64 {
        self.inner
            .lock()
            .map(|g| g.next_session_id)
            .unwrap_or(0)
    }

    /// Atomically ends Listening and either returns to Idle (if too short)
    /// or enters Processing. Returns (snapshot, too_short).
    pub fn release_listening(&self) -> Option<(SessionSnapshot, bool)> {
        let mut guard = self.inner.lock().ok()?;
        let (session_id, started_at) = match guard.phase {
            SessionPhase::Listening {
                session_id,
                started_at,
            } => (session_id, started_at),
            _ => return None,
        };

        let released_at = Instant::now();
        let hold_ms = released_at.duration_since(started_at).as_millis() as u64;
        let snapshot = SessionSnapshot {
            session_id,
            hold_ms,
            released_at,
        };

        if hold_ms < MIN_HOLD_MS {
            guard.phase = SessionPhase::Idle;
            Some((snapshot, true))
        } else {
            guard.phase = SessionPhase::Processing {
                session_id,
                released_at,
                hold_ms,
            };
            Some((snapshot, false))
        }
    }

    /// Cancels Listening back to Idle (used when microphone initialization fails).
    pub fn cancel_listening(&self, expected_session_id: u64) -> bool {
        let Ok(mut guard) = self.inner.lock() else {
            return false;
        };
        if matches!(
            guard.phase,
            SessionPhase::Listening { session_id, .. } if session_id == expected_session_id
        ) {
            guard.phase = SessionPhase::Idle;
            true
        } else {
            false
        }
    }

    /// Transitions Processing -> Idle only if session_id still matches.
    pub fn finish_processing(&self, expected_session_id: u64) -> bool {
        let Ok(mut guard) = self.inner.lock() else {
            return false;
        };
        if matches!(
            guard.phase,
            SessionPhase::Processing { session_id, .. } if session_id == expected_session_id
        ) {
            guard.phase = SessionPhase::Idle;
            true
        } else {
            false
        }
    }
}

pub fn log_latency(
    session_id: u64,
    hold_ms: u64,
    transcribe_ms: u64,
    cleanup_ms: u64,
    paste_ms: u64,
    total_release_to_paste_ms: u64,
    outcome: &'static str,
) {
    tracing::info!(
        session_id,
        hold_ms,
        transcribe_ms,
        cleanup_ms,
        paste_ms,
        total_release_to_paste_ms,
        outcome,
        "dictation_session"
    );
}
