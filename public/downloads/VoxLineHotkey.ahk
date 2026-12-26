#Requires AutoHotkey v2.0
#SingleInstance Force
#MenuMaskKey vkE8

; ============================================================================
; VoxLine Global Windows Hotkey Helper (AutoHotkey v2)
;
; Shortcuts (work from ANY Windows app — VS Code, WhatsApp, Gmail, Word, etc.):
;   Win + Alt           Hold to speak, release to stop & auto-paste
;   Win + Alt + Space   Continuous hands-free toggle (press once to talk,
;                       press again to stop & auto-paste). Also locks
;                       hands-free mode if you tap Space while holding Win+Alt.
;
; Setup:
;   1. Install free AutoHotkey v2 from https://www.autohotkey.com/
;   2. Double-click this file (keep VoxLine open in Chrome/Edge or Float bar).
;   3. Leave "Push to talk" OFF inside VoxLine Studio so this script manages
;      both hold (Win+Alt) and continuous (Win+Alt+Space) cleanly.
;
; Exit: Right-click the green "H" icon in the Windows tray -> Exit.
; ============================================================================

SetTitleMatchMode(2) ; Partial match anywhere in window title

global VoxLineUrl := "https://ais-pre-ujg47iladu6q7cy2mdrgyx-717244775933.asia-northeast1.run.app/?autostart=1"
global IsRecording := false
global IsLatched := false
global PrevHwnd := 0
global HoldGuard := false

FindVoxLineWindow() {
    ; Prefer the floating mini widget or installed app/tab whose title includes "VoxLine"
    hwnd := WinExist("VoxLine")
    return hwnd
}

StartVoxLine(latched) {
    global IsRecording, IsLatched, PrevHwnd, VoxLineUrl

    voxHwnd := FindVoxLineWindow()
    if !voxHwnd {
        res := MsgBox(
            "VoxLine window not found.`n`nOpen VoxLine in your browser now?",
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
    Send("!{Space}")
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

    voxHwnd := FindVoxLineWindow()
    if voxHwnd {
        WinActivate("ahk_id " voxHwnd)
        if WinWaitActive("ahk_id " voxHwnd, , 0.8) {
            Sleep(40)
            Send("!{Space}")
        }
    }

    IsRecording := false
    IsLatched := false
    ToolTip("VoxLine: Pasting...")

    ; Give VoxLine a moment to clean transcript & write to clipboard
    Sleep(260)

    if (PrevHwnd && WinExist("ahk_id " PrevHwnd)) {
        WinActivate("ahk_id " PrevHwnd)
        if WinWaitActive("ahk_id " PrevHwnd, , 0.8) {
            Sleep(60)
            Send("^v")
        }
    }

    SetTimer(() => ToolTip(), -700)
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
