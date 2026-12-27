#Requires AutoHotkey v2.0
#SingleInstance Force
#MenuMaskKey vkE8

; ============================================================================
; VoxLine Global Windows Hotkey Helper (AutoHotkey v2)
;
;   In-app (VoxLine focused only): Ctrl + Space (Cmd+Shift+Space on Mac)
;   Global (any Windows app, requires this helper):
;     Win + Alt           Hold to speak, release to stop & auto-paste
;     Win + Alt + Space   Continuous hands-free toggle (press once to talk,
;                         press again to stop & auto-paste). Also locks
;                         hands-free mode if you tap Space while holding Win+Alt.
;
; Setup:
;   1. Install free AutoHotkey v2 from https://www.autohotkey.com/
;   2. Double-click this file (look for the green "H" icon in your tray).
;   3. Keep VoxLine open in Chrome or Edge (or Float & Listen mini bar).
;   4. Leave "Hold-to-talk mode" OFF inside VoxLine Studio.
;
; Exit: Right-click the green "H" icon in the Windows tray -> Exit.
; ============================================================================

; Update this URL if you host VoxLine on your own domain (e.g. Netlify).
global VoxLineUrl := "https://ais-pre-ujg47iladu6q7cy2mdrgyx-717244775933.asia-northeast1.run.app/?autostart=1"
global IsRecording := false
global IsLatched := false
global PrevHwnd := 0
global HoldGuard := false

ToolTip("VoxLine Hotkey active! Hold Win+Alt or press Win+Alt+Space")
SetTimer(() => ToolTip(), -2500)

FindVoxLineWindow() {
    ; Match only Chrome/Edge/Brave windows running VoxLine (avoids GitHub/VS Code/Explorer folders)
    browsers := ["chrome.exe", "msedge.exe", "brave.exe"]

    ; 1. Prefer the floating Picture-in-Picture mini bar (exact title: "VoxLine")
    SetTitleMatchMode(3)
    for _, exe in browsers {
        hwnd := WinExist("VoxLine ahk_exe " exe)
        if hwnd
            return hwnd
    }

    ; 2. Match the main VoxLine Studio / installed web app (title starts with "VoxLine —")
    SetTitleMatchMode(1)
    for _, exe in browsers {
        hwnd := WinExist("VoxLine — ahk_exe " exe)
        if hwnd
            return hwnd
        hwnd := WinExist("VoxLine - ahk_exe " exe)
        if hwnd
            return hwnd
    }

    ; 3. Final fallback: any browser window whose title starts with "VoxLine"
    for _, exe in browsers {
        hwnd := WinExist("VoxLine ahk_exe " exe)
        if hwnd
            return hwnd
    }

    return 0
}

SendToggleKey() {
    ; Send conflict-free F15 after releasing logical Win/Alt so Start/system menus don't flash
    SendInput("{Blind}{vkE8}")
    SendInput("{LWin up}{RWin up}{LAlt up}{RAlt up}{F15}")
}

StartVoxLine(latched) {
    global IsRecording, IsLatched, PrevHwnd, VoxLineUrl

    voxHwnd := FindVoxLineWindow()
    if !voxHwnd {
        res := MsgBox(
            "VoxLine window not found in Chrome, Edge, or Brave.`n`nOpen VoxLine now?",
            "VoxLine Hotkey",
            "YesNo Icon?"
        )
        if (res = "Yes") {
            Run(VoxLineUrl)
        }
        return false
    }

    PrevHwnd := WinExist("A")
    WinActivate("ahk_id " voxHwnd)
    if !WinWaitActive("ahk_id " voxHwnd, , 1.0) {
        return false
    }

    Sleep(60)
    SendToggleKey()
    IsRecording := true
    IsLatched := latched

    if latched {
        ToolTip("VoxLine: Continuous listening (Win+Alt+Space to stop)")
    } else {
        ToolTip("VoxLine: Listening... (release to paste, or tap Space to lock)")
    }
    return true
}

StopAndPaste() {
    global IsRecording, IsLatched, PrevHwnd

    ; Snapshot clipboard sequence before stopping so we never paste stale clipboard contents.
    seqBefore := DllCall("GetClipboardSequenceNumber", "UInt")

    voxHwnd := FindVoxLineWindow()
    if voxHwnd {
        WinActivate("ahk_id " voxHwnd)
        if WinWaitActive("ahk_id " voxHwnd, , 0.8) {
            Sleep(40)
            SendToggleKey()
        }
    }

    IsRecording := false
    IsLatched := false
    ToolTip("VoxLine: Waiting for transcript...")

    ; Wait up to 1200ms (covers the browser's 450ms stop flush + cleanup + clipboard write).
    deadline := A_TickCount + 1200
    clipboardUpdated := false
    while (A_TickCount < deadline) {
        if (DllCall("GetClipboardSequenceNumber", "UInt") != seqBefore) {
            clipboardUpdated := true
            break
        }
        Sleep(25)
    }

    if (PrevHwnd && WinExist("ahk_id " PrevHwnd)) {
        WinActivate("ahk_id " PrevHwnd)
        if WinWaitActive("ahk_id " PrevHwnd, , 0.8) {
            if clipboardUpdated {
                Sleep(60)
                ToolTip("VoxLine: Pasting...")
                SendInput("^v")
            } else {
                ToolTip("VoxLine: No new text copied")
            }
        }
    } else if !clipboardUpdated {
        ToolTip("VoxLine: No new text copied")
    }

    SetTimer(() => ToolTip(), -900)
}

HandleHoldTrigger(releaseKey1, releaseKey2) {
    global IsRecording, IsLatched, HoldGuard
    if HoldGuard
        return
    if (IsRecording && IsLatched)
        return

    HoldGuard := true
    try {
        if !IsRecording {
            if !StartVoxLine(false) {
                return
            }
        }

        while (GetKeyState(releaseKey1, "P") && GetKeyState(releaseKey2, "P")) {
            Sleep(20)
        }

        if (IsRecording && !IsLatched) {
            StopAndPaste()
        }
    } finally {
        HoldGuard := false
    }
}

; Hold Win + Alt (works regardless of which key is pressed first)
#LAlt::HandleHoldTrigger("LWin", "LAlt")
#RAlt::HandleHoldTrigger("LWin", "RAlt")
!LWin::HandleHoldTrigger("LWin", "LAlt")
!RWin::HandleHoldTrigger("RWin", "LAlt")

; Continuous hands-free toggle: Win + Alt + Space
#!Space:: {
    global IsRecording, IsLatched
    if !IsRecording {
        StartVoxLine(true)
    } else if !IsLatched {
        ; Tapped Space while holding Win+Alt -> lock into continuous mode
        IsLatched := true
        ToolTip("VoxLine: Continuous locked (Win+Alt+Space to stop)")
    } else {
        StopAndPaste()
    }
}
