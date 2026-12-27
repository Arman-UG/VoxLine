# VoxLine Desktop (v1)

Windows system-tray push-to-talk dictation app built with **Tauri v2, React, and TypeScript**.

> Current build milestone: **All v1 steps complete (Steps 1–6)** — ready to compile and test on Windows.

Hold **`Ctrl+Shift+Space`** in any text field, speak, and release:
1. Captures microphone audio locally (`cpal` → 16 kHz mono PCM).
2. Transcribes locally with `whisper.cpp` (`whisper-rs` behind a single `Transcriber` trait so a cloud API can replace it later).
3. Runs VoxLine's existing `src/app/core/cleanup.ts` rules **once** on the full transcript.
4. Copies cleaned text, waits for `Ctrl`/`Shift`/`Space` to be released, pastes with Win32 `SendInput(Ctrl+V)`, and restores the previous clipboard text after ~220 ms (if nothing newer was copied).
5. Logs full **release → paste** latency to `%APPDATA%\VoxLineDesktop\logs\voxline-desktop.log`.

## Windows Prerequisites (One-Time Setup)

1. **Rust (MSVC toolchain)**: install via `https://rustup.rs` (`stable-x86_64-pc-windows-msvc`).
2. **Visual Studio Build Tools 2022** with the **Desktop development with C++** workload.
3. **CMake** (3.14+) and **LLVM/`libclang`** (required by `whisper-rs` / `bindgen`):
   ```powershell
   winget install Kitware.CMake
   winget install LLVM.LLVM
   setx LIBCLANG_PATH "C:\Program Files\LLVM\bin"
   ```
   *(If `bindgen` hits a GNU/MSVC header mismatch during `whisper-rs-sys`, set `$env:WHISPER_DONT_GENERATE_BINDINGS = "1"` before building.)*
4. **Download the local Whisper model** (`ggml-base.en.bin`, ~142 MB) to `%APPDATA%\VoxLineDesktop\models\`:
   ```powershell
   $dir = "$env:APPDATA\VoxLineDesktop\models"
   New-Item -ItemType Directory -Force -Path $dir | Out-Null
   Invoke-WebRequest `
     -Uri "https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-base.en.bin" `
     -OutFile "$dir\ggml-base.en.bin"
   ```

## Run & Build on Windows

Open a new **x64 Native Tools Command Prompt** or PowerShell (after setting `LIBCLANG_PATH`):

```powershell
cd voxline-desktop
npm install
npm run tauri dev
```

For a release installer (`.exe` / NSIS):

```powershell
npm run tauri build
```

## Full Manual Test Checklist (Steps 1–6)

1. **Tray & focus safety**: App starts in the tray with no taskbar button. Click inside **Notepad**, trigger tray → **Test Pill: Focus Check (2s)**, keep typing — cursor stays in Notepad and clicks pass through the pill.
2. **Hotkey press & release**: Confirm tray says **`Status: Ready (Hold Ctrl+Shift+Space)`**. Hold `Ctrl+Shift+Space` for 2s → pill shows **`Listening…`**. Release `Space` → switches immediately to **`Processing…`**.
3. **Very short press (`< 250 ms`)**: Quick tap → shows **`Hold longer to speak`**, skips audio/Whisper, and hides cleanly.
4. **Silent / empty audio**: Hold for 2s without speaking → logs `outcome="empty_audio"` and shows **`No speech detected`**.
5. **No microphone**: Disable/unplug your mic and hold `Ctrl+Shift+Space` → shows **`No microphone found`** without crashing.
6. **Missing model / failed transcription**: Temporarily rename `ggml-base.en.bin` and dictate → shows **`Whisper model missing`** without crashing; rename it back and the next press loads it automatically.
7. **Full end-to-end cleanup + paste + clipboard restore**:
   - Copy `"ORIGINAL"` to your clipboard.
   - Click inside **Notepad**, **VS Code**, and **Chrome**.
   - Hold **`Ctrl+Shift+Space`**, say *"um the the build is green"*, release → **`The build is green.`** appears at the cursor (no `Ctrl+Shift+V` clash).
   - Press **`Ctrl+V`** right afterward → **`ORIGINAL`** is pasted back.
   - Repeat with *"does it mean the people are so crazy"* → **`Does it mean the people are so crazy?`**.
   - Repeat with *"do not delete the file"* → **`Do not delete the file.`**.
8. **Admin / UIPI paste fallback**: Open an **Administrator PowerShell** window, click inside it, hold `Ctrl+Shift+Space`, speak, release → pill shows **`Copied — press Ctrl+V`**, and pressing **`Ctrl+V`** manually pastes your cleaned text (previous clipboard is NOT restored over it).
9. **Latency log**: Open `%APPDATA%\VoxLineDesktop\logs\voxline-desktop.log` and inspect `dictation_session` entries: `hold_ms`, `transcribe_ms`, `cleanup_ms`, `paste_ms`, `total_release_to_paste_ms`, and `outcome`.
