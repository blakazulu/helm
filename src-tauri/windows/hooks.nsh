; Nova's additions to Tauri's NSIS installer (bundle.windows.nsis.installerHooks).
;
; Desktop shortcut: Tauri's finish page already has a "Create desktop shortcut"
; checkbox (the MUI "show readme" box, wired to CreateOrUpdateDesktopShortcut,
; which makes $DESKTOP\Nova.lnk for the current user; the uninstaller deletes
; it). It is ticked by default; Nova leaves it unticked so a desktop shortcut is
; only made when the user asks for one. This file is included before the pages
; are defined, so the define reaches MUI_PAGE_FINISH. (Silent and passive
; installs skip the finish page; Tauri still makes the shortcut there unless /NS.)
!define MUI_FINISHPAGE_SHOWREADME_NOTCHECKED
;
; An update installs over the old version without asking and without the old
; uninstaller (windows/installer.nsi, a copy of Tauri's template with that one
; change, so keep it in step when Tauri is updated). A release that needs the old
; version gone first (files that must not stay, a changed layout) removes the
; comment marks below for that release only: the reinstall page then comes back,
; with "Uninstall before installing" as the default.
;!define NOVA_UPGRADE_NEEDS_UNINSTALL
;
; The installer only installs (the user, 2026-12-24): agents, Claude Code's and Codex's hooks, Nova AI and the settings are
; the first run's setup in Nova. Hooks an uninstall took out come back at the next Nova's start.
;
; Before Nova's files go (never during an update), Nova takes them out
; again (nova.exe --remove-hooks, after a backup), so Claude Code never runs a
; program that is gone.
!macro NSIS_HOOK_PREUNINSTALL
  ${If} $UpdateMode <> 1
    ExecWait '"$INSTDIR\nova.exe" --remove-hooks'
  ${EndIf}
!macroend
;
; Tauri's "Delete the application data" checkbox on uninstall removes the
; WebView2 profile (%LOCALAPPDATA%\com.helm.app: layout, fonts, settings kept
; by the page). Nova keeps its log and its own settings file in
; %LOCALAPPDATA%\Helm (the data folder: the app installs to %LOCALAPPDATA%\Nova), so when that box is ticked, and
; only then (never during an update), remove those two as well, plus Nova's backups of
; Claude Code's settings, the hook state files, Nova AI's kept voice samples and the wake word's model files
; (%LOCALAPPDATA%\Helm\wake, which the user put there; an update, and an uninstall
; with the box unticked, keep them). Nothing else is touched; unticked, everything stays.
!macro NSIS_HOOK_POSTUNINSTALL
  ; downloaded installers of the update check (also when the data box is not ticked; never during an update)
  ${If} $UpdateMode <> 1
    SetShellVarContext current
    RMDir /r "$LOCALAPPDATA\Helm\updates"
  ${EndIf}
  ${If} $DeleteAppDataCheckboxState = 1
  ${AndIf} $UpdateMode <> 1
    SetShellVarContext current
    RMDir /r "$LOCALAPPDATA\Helm\logs"
    Delete "$LOCALAPPDATA\Helm\settings.json"
    Delete "$LOCALAPPDATA\Helm\settings.json.tmp"
    Delete "$LOCALAPPDATA\Helm\window.json"
    Delete "$LOCALAPPDATA\Helm\window.json.tmp"
    ; copies of Claude Code's settings and the hook state files
    RMDir /r "$LOCALAPPDATA\Helm\backups"
    RMDir /r "$LOCALAPPDATA\Helm\agents"
    ; the "Hey Nova" model files
    RMDir /r "$LOCALAPPDATA\Helm\wake"
    ; Nova AI's kept voice samples (Settings > Nova AI's Play and Hear it)
    RMDir /r "$LOCALAPPDATA\Helm\nova\samples"
    RMDir "$LOCALAPPDATA\Helm\nova"
    ; Only if it is now empty (the uninstaller has already removed Nova's files).
    RMDir "$LOCALAPPDATA\Helm"
  ${EndIf}
!macroend
