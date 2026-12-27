use std::fs::{self, File};
use std::io::{Read, Write};
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Mutex;
use std::time::Instant;

use whisper_rs::{FullParams, SamplingStrategy, WhisperContext, WhisperContextParameters};

pub const DEFAULT_MODEL_FILENAME: &str = "ggml-base.en.bin";
pub const DEFAULT_MODEL_URL: &str =
    "https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-base.en.bin";
const MIN_MODEL_BYTES: u64 = 50 * 1024 * 1024; // sanity check against HTML error pages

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

#[derive(Default)]
pub struct ModelDownloadState {
    in_progress: AtomicBool,
}

impl ModelDownloadState {
    pub fn try_start(&self) -> bool {
        self.in_progress
            .compare_exchange(false, true, Ordering::SeqCst, Ordering::SeqCst)
            .is_ok()
    }

    pub fn finish(&self) {
        self.in_progress.store(false, Ordering::SeqCst);
    }

    pub fn is_downloading(&self) -> bool {
        self.in_progress.load(Ordering::SeqCst)
    }
}

/// Streams ggml-base.en.bin atomically to `%APPDATA%\VoxLineDesktop\models\`
/// on first run so users never need PowerShell or manual downloads.
pub fn download_default_model<F>(dest: &PathBuf, mut on_progress: F) -> Result<(), String>
where
    F: FnMut(Option<u8>, u64),
{
    if let Some(parent) = dest.parent() {
        fs::create_dir_all(parent)
            .map_err(|err| format!("Failed to create models folder: {}", err))?;
    }

    let part_path = dest.with_extension("bin.part");
    let _ = fs::remove_file(&part_path);

    tracing::info!(url = DEFAULT_MODEL_URL, dest = %dest.display(), "Starting automatic Whisper model download");

    let agent = ureq::AgentBuilder::new()
        .timeout_connect(std::time::Duration::from_secs(20))
        .timeout_read(std::time::Duration::from_secs(60))
        .build();

    let response = agent
        .get(DEFAULT_MODEL_URL)
        .call()
        .map_err(|err| format!("Model download request failed: {}", err))?;

    let total_bytes = response
        .header("Content-Length")
        .and_then(|v| v.parse::<u64>().ok())
        .unwrap_or(0);

    let mut reader = response.into_reader();
    let mut file = File::create(&part_path)
        .map_err(|err| format!("Failed to create temporary model file: {}", err))?;

    let mut buf = [0u8; 64 * 1024];
    let mut downloaded: u64 = 0;
    let mut last_pct: u8 = 0;
    let mut last_mb_bucket: u64 = 0;

    loop {
        match reader.read(&mut buf) {
            Ok(0) => break,
            Ok(n) => {
                if let Err(err) = file.write_all(&buf[..n]) {
                    let _ = fs::remove_file(&part_path);
                    return Err(format!("Failed writing model data: {}", err));
                }
                downloaded += n as u64;
                let mb = downloaded / (1024 * 1024);
                if total_bytes > 0 {
                    let pct = ((downloaded * 100) / total_bytes).min(100) as u8;
                    if pct >= last_pct.saturating_add(5) || pct == 100 {
                        last_pct = pct;
                        on_progress(Some(pct), mb);
                    }
                } else if mb >= last_mb_bucket + 5 {
                    last_mb_bucket = mb;
                    on_progress(None, mb);
                }
            }
            Err(err) => {
                let _ = fs::remove_file(&part_path);
                return Err(format!("Network interrupted during model download: {}", err));
            }
        }
    }

    if let Err(err) = file.flush() {
        let _ = fs::remove_file(&part_path);
        return Err(format!("Failed flushing model file: {}", err));
    }
    drop(file);

    if downloaded < MIN_MODEL_BYTES {
        let _ = fs::remove_file(&part_path);
        return Err(format!(
            "Downloaded model file was unexpectedly small ({} bytes)",
            downloaded
        ));
    }

    fs::rename(&part_path, dest).map_err(|err| {
        let _ = fs::remove_file(&part_path);
        format!("Failed finalizing model file: {}", err)
    })?;

    tracing::info!(bytes = downloaded, dest = %dest.display(), "Automatic Whisper model download completed");
    Ok(())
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
