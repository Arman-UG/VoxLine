use std::sync::{mpsc, Arc, Mutex};
use std::thread::{self, JoinHandle};

use cpal::traits::{DeviceTrait, HostTrait, StreamTrait};
use cpal::SampleFormat;

pub const TARGET_SAMPLE_RATE: u32 = 16_000;
const MIN_SAMPLES_16K: usize = 1_600; // 100 ms
const SILENCE_RMS_THRESHOLD: f32 = 0.004;

#[derive(Debug, Clone)]
pub enum AudioError {
    NoMicrophone,
    DeviceError(String),
}

impl std::fmt::Display for AudioError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            Self::NoMicrophone => write!(f, "No microphone found"),
            Self::DeviceError(msg) => write!(f, "Microphone error: {}", msg),
        }
    }
}

#[derive(Debug, Clone)]
pub struct RecordedAudio {
    pub samples_16k_mono: Vec<f32>,
    pub source_sample_rate: u32,
    pub channels: usize,
    pub rms: f32,
    pub peak: f32,
}

impl RecordedAudio {
    pub fn is_empty_or_silent(&self) -> bool {
        self.samples_16k_mono.len() < MIN_SAMPLES_16K || self.rms < SILENCE_RMS_THRESHOLD
    }
}

pub struct RecordingHandle {
    stop_tx: Option<mpsc::Sender<()>>,
    result_rx: mpsc::Receiver<Result<RecordedAudio, AudioError>>,
    join_handle: Option<JoinHandle<()>>,
}

impl RecordingHandle {
    pub fn stop(mut self) -> Result<RecordedAudio, AudioError> {
        if let Some(tx) = self.stop_tx.take() {
            let _ = tx.send(());
        }
        let result = self
            .result_rx
            .recv()
            .unwrap_or_else(|_| Err(AudioError::DeviceError("Recorder thread exited early".into())));
        if let Some(handle) = self.join_handle.take() {
            let _ = handle.join();
        }
        result
    }
}

/// Starts capturing from the default microphone on a dedicated thread (keeps
/// non-Send cpal::Stream isolated from async/UI threads).
pub fn start_recording() -> Result<RecordingHandle, AudioError> {
    let (ready_tx, ready_rx) = mpsc::channel::<Result<(), AudioError>>();
    let (stop_tx, stop_rx) = mpsc::channel::<()>();
    let (result_tx, result_rx) = mpsc::channel::<Result<RecordedAudio, AudioError>>();

    let join_handle = thread::spawn(move || {
        let host = cpal::default_host();
        let Some(device) = host.default_input_device() else {
            let _ = ready_tx.send(Err(AudioError::NoMicrophone));
            let _ = result_tx.send(Err(AudioError::NoMicrophone));
            return;
        };

        let supported = match device.default_input_config() {
            Ok(cfg) => cfg,
            Err(err) => {
                let e = AudioError::DeviceError(err.to_string());
                let _ = ready_tx.send(Err(e.clone()));
                let _ = result_tx.send(Err(e));
                return;
            }
        };

        let sample_format = supported.sample_format();
        let config: cpal::StreamConfig = supported.into();
        let source_sample_rate = config.sample_rate.0;
        let channels = config.channels as usize;

        let buffer: Arc<Mutex<Vec<f32>>> = Arc::new(Mutex::new(Vec::with_capacity(
            source_sample_rate as usize * 10,
        )));

        let err_fn = |err| {
            tracing::warn!(error = %err, "cpal input stream error");
        };

        let stream_result = match sample_format {
            SampleFormat::F32 => {
                let buf = Arc::clone(&buffer);
                device.build_input_stream(
                    &config,
                    move |data: &[f32], _| append_mono_f32(&buf, data, channels),
                    err_fn,
                    None,
                )
            }
            SampleFormat::I16 => {
                let buf = Arc::clone(&buffer);
                device.build_input_stream(
                    &config,
                    move |data: &[i16], _| {
                        let converted = data
                            .chunks_exact(channels.max(1))
                            .map(|frame| {
                                let sum: f32 = frame.iter().map(|&s| s as f32 / 32_768.0).sum();
                                sum / frame.len().max(1) as f32
                            });
                        if let Ok(mut guard) = buf.lock() {
                            guard.extend(converted);
                        }
                    },
                    err_fn,
                    None,
                )
            }
            SampleFormat::U16 => {
                let buf = Arc::clone(&buffer);
                device.build_input_stream(
                    &config,
                    move |data: &[u16], _| {
                        let converted = data
                            .chunks_exact(channels.max(1))
                            .map(|frame| {
                                let sum: f32 = frame
                                    .iter()
                                    .map(|&s| (s as f32 - 32_768.0) / 32_768.0)
                                    .sum();
                                sum / frame.len().max(1) as f32
                            });
                        if let Ok(mut guard) = buf.lock() {
                            guard.extend(converted);
                        }
                    },
                    err_fn,
                    None,
                )
            }
            other => {
                let e = AudioError::DeviceError(format!("Unsupported sample format: {:?}", other));
                let _ = ready_tx.send(Err(e.clone()));
                let _ = result_tx.send(Err(e));
                return;
            }
        };

        let stream = match stream_result {
            Ok(s) => s,
            Err(err) => {
                let e = AudioError::DeviceError(err.to_string());
                let _ = ready_tx.send(Err(e.clone()));
                let _ = result_tx.send(Err(e));
                return;
            }
        };

        if let Err(err) = stream.play() {
            let e = AudioError::DeviceError(err.to_string());
            let _ = ready_tx.send(Err(e.clone()));
            let _ = result_tx.send(Err(e));
            return;
        }

        tracing::info!(source_sample_rate, channels, ?sample_format, "Microphone recording started");
        let _ = ready_tx.send(Ok(()));

        // Block until stop signal is received (or dropped).
        let _ = stop_rx.recv();
        drop(stream);

        let mono_raw = buffer.lock().map(|g| g.clone()).unwrap_or_default();
        let samples_16k_mono = resample_linear(&mono_raw, source_sample_rate, TARGET_SAMPLE_RATE);
        let (rms, peak) = compute_levels(&samples_16k_mono);

        tracing::info!(
            source_samples = mono_raw.len(),
            samples_16k = samples_16k_mono.len(),
            rms = format_args!("{:.5}", rms),
            peak = format_args!("{:.4}", peak),
            "Microphone recording stopped"
        );

        let _ = result_tx.send(Ok(RecordedAudio {
            samples_16k_mono,
            source_sample_rate,
            channels,
            rms,
            peak,
        }));
    });

    match ready_rx.recv() {
        Ok(Ok(())) => Ok(RecordingHandle {
            stop_tx: Some(stop_tx),
            result_rx,
            join_handle: Some(join_handle),
        }),
        Ok(Err(err)) => {
            let _ = join_handle.join();
            Err(err)
        }
        Err(_) => {
            let _ = join_handle.join();
            Err(AudioError::DeviceError("Failed to start recorder thread".into()))
        }
    }
}

fn append_mono_f32(buffer: &Arc<Mutex<Vec<f32>>>, data: &[f32], channels: usize) {
    let ch = channels.max(1);
    if let Ok(mut guard) = buffer.lock() {
        for frame in data.chunks_exact(ch) {
            let sum: f32 = frame.iter().copied().sum();
            guard.push(sum / ch as f32);
        }
    }
}

fn resample_linear(input: &[f32], src_rate: u32, dst_rate: u32) -> Vec<f32> {
    if input.is_empty() || src_rate == 0 || src_rate == dst_rate {
        return input.to_vec();
    }

    let ratio = src_rate as f64 / dst_rate as f64;
    let out_len = ((input.len() as f64) / ratio).round().max(1.0) as usize;
    let mut output = Vec::with_capacity(out_len);

    for i in 0..out_len {
        let src_pos = i as f64 * ratio;
        let idx = src_pos.floor() as usize;
        if idx >= input.len() - 1 {
            output.push(input[input.len() - 1]);
            continue;
        }
        let frac = (src_pos - idx as f64) as f32;
        let a = input[idx];
        let b = input[idx + 1];
        output.push(a + (b - a) * frac);
    }

    output
}

fn compute_levels(samples: &[f32]) -> (f32, f32) {
    if samples.is_empty() {
        return (0.0, 0.0);
    }
    let mut sum_sq = 0.0_f64;
    let mut peak = 0.0_f32;
    for &s in samples {
        let abs = s.abs();
        if abs > peak {
            peak = abs;
        }
        sum_sq += (s as f64) * (s as f64);
    }
    let rms = (sum_sq / samples.len() as f64).sqrt() as f32;
    (rms, peak)
}
