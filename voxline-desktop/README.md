# VoxLine Desktop (v1)

Windows system-tray push-to-talk dictation app. Hold **`Ctrl+Shift+Space`** in any text field, speak, and release — VoxLine transcribes locally with `whisper.cpp`, cleans the text once using VoxLine's rules, pastes at the cursor, and restores your previous clipboard.

## Zero-Setup Install (Recommended)

You do **not** need Rust, Visual Studio, CMake, LLVM, or Node.js on your PC. GitHub Actions builds the Windows installer for you automatically:

1. Sync this repo to GitHub.
2. Open your GitHub repo → **Actions** → **Build VoxLine Desktop (Windows)** (it starts automatically on push, or click **Run workflow**).
3. When it turns green, download the **`VoxLine-Desktop-Windows-Installer`** artifact, unzip it, and double-click **`VoxLine Desktop_0.1.0_x64-setup.exe`**.
4. Launch **VoxLine Desktop**. On the very first run, it automatically downloads the offline speech model (`ggml-base.en.bin`, ~142 MB) in the background into `%APPDATA%\VoxLineDesktop\models\` — you'll see progress on the tray tooltip and pill.
5. Once it says **`Status: Ready (Hold Ctrl+Shift+Space)`**, click any text field, hold **`Ctrl+Shift+Space`**, speak, and release.

## Manual Test Checklist

1. **Tray & focus safety**: App lives in the tray with no taskbar button. Click inside **Notepad**, trigger tray → **Test Pill: Focus Check (2s)**, keep typing — cursor stays in Notepad and clicks pass through the pill.
2. **First-run auto-download**: Pill/tray shows download progress, then switches to **`Ready — hold hotkey`** and works offline afterward.
3. **Short press (`< 250 ms`)**: Quick tap → shows **`Hold longer to speak`**.
4. **Silent audio**: Hold 2s silently → shows **`No speech detected`**.
5. **Cleanup + paste + clipboard restore**: Copy `"ORIGINAL"` → click in Notepad, VS Code, Chrome → hold `Ctrl+Shift+Space`, say *"um the the build is green"*, release → **`The build is green.`** appears at cursor → press `Ctrl+V` → **`ORIGINAL`** pastes back.
6. **No microphone**: Unplug/disable mic and hold `Ctrl+Shift+Space` → **`No microphone found`** (no crash).
7. **Admin paste fallback**: Click inside **Administrator PowerShell**, dictate → pill shows **`Copied — press Ctrl+V`**, and manual `Ctrl+V` pastes your cleaned text.
8. **Latency log**: Check `%APPDATA%\VoxLineDesktop\logs\voxline-desktop.log` for `dictation_session` lines (`hold_ms`, `transcribe_ms`, `cleanup_ms`, `paste_ms`, `total_release_to_paste_ms`, `outcome`).

---

## Optional: Build Locally on Windows (Developers Only)

If you ever want to compile on your own PC instead of GitHub Actions:
- Install **Rust (MSVC)**, **Visual Studio Build Tools 2022 (Desktop C++)**, `winget install Kitware.CMake`, `winget install LLVM.LLVM`, and set `LIBCLANG_PATH=C:\Program Files\LLVM\bin`.
- Run `cd voxline-desktop && npm install && npm run tauri dev` (set `$env:WHISPER_DONT_GENERATE_BINDINGS = "1"` if `whisper-rs-sys` hits a bindgen mismatch).
