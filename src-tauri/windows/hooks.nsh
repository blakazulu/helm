; Helm's additions to Tauri's NSIS installer (bundle.windows.nsis.installerHooks).
;
; Tauri's "Delete the application data" checkbox on uninstall removes the
; WebView2 profile (%LOCALAPPDATA%\com.helm.app: layout, fonts, settings kept
; by the page). Helm keeps its log and its own settings file in
; %LOCALAPPDATA%\Helm (the install folder), so when that box is ticked, and
; only then (never during an update), remove those two as well. Nothing else is
; touched; unticked, everything stays.
!macro NSIS_HOOK_POSTUNINSTALL
  ${If} $DeleteAppDataCheckboxState = 1
  ${AndIf} $UpdateMode <> 1
    SetShellVarContext current
    RMDir /r "$LOCALAPPDATA\Helm\logs"
    Delete "$LOCALAPPDATA\Helm\settings.json"
    Delete "$LOCALAPPDATA\Helm\settings.json.tmp"
    ; Only if it is now empty (the uninstaller has already removed Helm's files).
    RMDir "$LOCALAPPDATA\Helm"
  ${EndIf}
!macroend
