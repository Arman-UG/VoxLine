# VoxLine Windows `.exe` Launcher

This folder builds a lightweight, zero-dependency Windows launcher (`VoxLine.exe`) with the VoxLine icon.

## Why this launcher uses Chrome/Edge app mode instead of Electron

Electron does not ship Google's speech-recognition API keys, so `webkitSpeechRecognition` fails with a `network` error inside stock Electron builds. Opening VoxLine in a dedicated Chrome or Microsoft Edge `--app=` window gives users:

- A clean standalone desktop window with no browser tabs or address bar
- Working zero-cost live microphone dictation across all 12 languages
- Tiny file size (~20 KB) and instant launch

*(For 100% offline speech with OS-level auto-typing into background apps, pair VoxLine's cleanup engine with a local `whisper.cpp` / Tauri desktop runner.)*

## Option 1: Build automatically on GitHub (no Windows PC needed)

1. Push this repository to GitHub.
2. Open your repo on GitHub → **Actions** → **Build Windows EXE** → **Run workflow** (or push a version tag like `v1.0.0`).
3. When it finishes (~15 seconds), download **`VoxLine.exe`** and **`VoxLine.exe.sha256`** from the **Releases** page.
4. Put that GitHub Release link (for example `https://github.com/<you>/<repo>/releases/latest/download/VoxLine.exe`) on your website.

## Option 2: Build locally on Windows

Open PowerShell in the repo root and run:

```powershell
powershell -ExecutionPolicy Bypass -File .\desktop\build-exe.ps1
```

This uses the built-in .NET Framework compiler (`csc.exe`) included with Windows — no Visual Studio or Node required. Outputs appear in `desktop\dist-desktop\`.

## Custom URL

Before building, update `DefaultAppUrl` in `desktop/VoxLineLauncher.cs` if you move VoxLine to a custom domain. At runtime, users can also override it with a CLI argument or `VOXLINE_URL`.

## Windows SmartScreen Notice

Unsigned `.exe` binaries trigger Windows SmartScreen (*"Windows protected your PC"*) on first launch. Users can click **More info → Run anyway**, verify the SHA-256 checksum from `VoxLine.exe.sha256`, or install the web app straight from Chrome/Edge using **Install on Laptop** with zero security warnings.

## Global Hotkeys (`Win+Alt` & `Win+Alt+Space`)

Download **`public/downloads/VoxLineHotkey.ahk`** (also served from `/downloads/VoxLineHotkey.ahk` on the website) and run it with free **AutoHotkey v2**:

- **`Win + Alt`**: Hold to speak from any Windows app, release to stop and auto-paste.
- **`Win + Alt + Space`**: Continuous hands-free toggle (press once to talk, press again to stop and auto-paste). Tapping `Space` while holding `Win+Alt` also locks continuous mode.

Leave **Push to talk** turned off inside VoxLine Studio when using the helper so both hold and continuous modes work cleanly.
