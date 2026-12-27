use std::path::PathBuf;
use std::sync::Mutex;
use std::time::Instant;

use whisper_rs::{FullParams, SamplingStrategy, WhisperContext, WhisperContextParameters};

pub const DEFAULT_MODEL_FILENAME: &str = "ggml-base.en.bin";

#[derive(Debug, Clone)]
pub struct TranscriptionOutput {
    pub text: String,
    pub duration_ms: u64,
    pub engine: &'static str,
}

#[derive(Debug, Clone)]
pub enum TranscribeError {
    ModelMissing(PathBuf),
    Engine(String),
}

impl std::fmt::Display for TranscribeError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            Self::ModelMissing(path) => {
                write!(f, "Whisper model missing at {}", path.display())
            }
            Self::Engine(msg) => write!(f, "Transcription error: {}", msg),
        }
    }
}

/// Single transcription boundary so local whisper.cpp can be swapped for a
/// cloud API implementation later without touching capture, cleanup, or paste.
pub trait Transcriber: Send + Sync {
    fn engine_name(&self) -> &'static str;
    fn transcribe(
        &self,
        samples_16k_mono: &[f32],
        language_hint: Option<&str>,
    ) -> Result<TranscriptionOutput, TranscribeError>;
}

pub fn default_model_path() -> PathBuf {
    let base = std::env::var_os("APPDATA")
        .map(PathBuf::from)
        .unwrap_or_else(std::env::temp_dir);
    base.join("VoxLineDesktop")
        .join("models")
        .join(DEFAULT_MODEL_FILENAME)
}

/// Local whisper.cpp engine that lazily loads the GGML model once and keeps it
/// warm in memory across dictations.
pub struct WhisperLocalTranscriber {
    model_path: PathBuf,
    context: Mutex<Option<WhisperContext>>,
}

impl WhisperLocalTranscriber {
    pub fn new(model_path: PathBuf) -> Self {
        Self {
            model_path,
            context: Mutex::new(None),
        }
    }

    pub fn model_path(&self) -> &PathBuf {
        &self.model_path
    }

    pub fn is_model_present(&self) -> bool {
        self.model_path.exists()
    }
}

impl Transcriber for WhisperLocalTranscriber {
    fn engine_name(&self) -> &'static str {
        "whisper_local"
    }

    fn transcribe(
        &self,
        samples_16k_mono: &[f32],
        language_hint: Option<&str>,
    ) -> Result<TranscriptionOutput, TranscribeError> {
        let start = Instant::now();

        if !self.model_path.exists() {
            return Err(TranscribeError::ModelMissing(self.model_path.clone()));
        }

        let mut ctx_guard = self
            .context
            .lock()
            .map_err(|_| TranscribeError::Engine("Whisper context lock poisoned".into()))?;

        if ctx_guard.is_none() {
            let model_str = self
                .model_path
                .to_str()
                .ok_or_else(|| TranscribeError::Engine("Invalid UTF-8 model path".into()))?;
            tracing::info!(model = %self.model_path.display(), "Loading Whisper GGML model");
            let loaded = WhisperContext::new_with_params(
                model_str,
                WhisperContextParameters::default(),
            )
            .map_err(|err| TranscribeError::Engine(format!("Model load failed: {}", err)))?;
            *ctx_guard = Some(loaded);
        }

        let ctx = ctx_guard
            .as_ref()
            .ok_or_else(|| TranscribeError::Engine("Whisper context unavailable".into()))?;

        let mut state = ctx
            .create_state()
            .map_err(|err| TranscribeError::Engine(format!("State init failed: {}", err)))?;

        let mut params = FullParams::new(SamplingStrategy::Greedy { best_of: 1 });
        params.set_language(Some(language_hint.unwrap_or("en")));
        params.set_translate(false);
        params.set_print_special(false);
        params.set_print_progress(false);
        params.set_print_realtime(false);
        params.set_print_timestamps(false);
        params.set_no_context(true);
        params.set_single_segment(false);

        let threads = std::thread::available_parallelism()
            .map(|n| n.get().clamp(2, 8) as i32)
            .unwrap_or(4);
        params.set_n_threads(threads);

        state
            .full(params, samples_16k_mono)
            .map_err(|err| TranscribeError::Engine(format!("Inference failed: {}", err)))?;

        let num_segments = state
            .full_n_segments()
            .map_err(|err| TranscribeError::Engine(format!("Segment count failed: {}", err)))?;

        let mut parts = Vec::new();
        for i in 0..num_segments {
            if let Ok(seg) = state.full_get_segment_text(i) {
                let trimmed = seg.trim();
                if !trimmed.is_empty() && !is_non_speech_marker(trimmed) {
                    parts.push(trimmed.to_string());
                }
            }
        }

        let text = parts.join(" ").trim().to_string();
        let duration_ms = start.elapsed().as_millis() as u64;

        Ok(TranscriptionOutput {
            text,
            duration_ms,
            engine: self.engine_name(),
        })
    }
}

fn is_non_speech_marker(segment: &str) -> bool {
    let lower = segment.to_ascii_lowercase();
    matches!(
        lower.as_str(),
        "[blank_audio]"
            | "[silence]"
            | "[music]"
            | "(music)"
            | "[applause]"
            | "(applause)"
            | "[laughter]"
            | "(laughter)"
            | "[inaudible]"
            | "(inaudible)"
    )
}
