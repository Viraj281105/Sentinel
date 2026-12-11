; Sentinel's steps inside Tauri's NSIS installer (bundle.windows.nsis.installerHooks).
; See docs/RELEASING.md, "Upgrades".
;
; An upgrade installs over the previous version without showing its uninstaller. These hooks
; cover what that leaves: a previous install in a different folder, and the places that still
; name its program (the sign-in entry and the shortcuts). User data is never touched.

!define SIGNIN_RUN_KEY "Software\Microsoft\Windows\CurrentVersion\Run"
; Where installs made while the publisher was "Sentinel" (before 2026-12-11) remember their
; folder. The publisher is now the author's name, which moves the template's MANUPRODUCTKEY.
; Written out in full: this file is included before the template defines PRODUCTNAME.
!define LEGACY_PRODUCTKEY "Software\Sentinel\Sentinel"

; Folder and program name of a previous install that was moved away from, else empty.
Var PreviousInstallDir
Var PreviousBinary

; Before the new files are copied: remove a registered install that is in another folder.
!macro NSIS_HOOK_PREINSTALL
  StrCpy $PreviousInstallDir ""
  ReadRegStr $4 SHCTX "${MANUPRODUCTKEY}" ""
  ${If} $4 == ""
    ReadRegStr $4 SHCTX "${LEGACY_PRODUCTKEY}" ""
  ${EndIf}
  ReadRegStr $5 SHCTX "${UNINSTKEY}" "UninstallString"
  ReadRegStr $PreviousBinary SHCTX "${UNINSTKEY}" "MainBinaryName"
  ${If} $PreviousBinary == ""
    StrCpy $PreviousBinary "${MAINBINARYNAME}.exe"
  ${EndIf}

  ; Only the uninstaller that Windows currently lists for Sentinel is ever run: a remembered
  ; folder that was already uninstalled may by now hold somebody else's files.
  ${If} $4 != ""
  ${AndIf} $4 != $INSTDIR
  ${AndIf} $5 == "$\"$4\uninstall.exe$\""
  ${AndIf} ${FileExists} "$4\uninstall.exe"
    StrCpy $PreviousInstallDir $4

    ; Ask before closing a Sentinel that is running from there (silent installs close it).
    !insertmacro CheckIfAppIsRunning "$PreviousInstallDir\$PreviousBinary" "${PRODUCTNAME}"

    DetailPrint "Removing the previous installation in $PreviousInstallDir"
    ; /UPDATE keeps the app data, the shortcuts and the sign-in entry. _?= makes the call wait.
    ExecWait '"$PreviousInstallDir\uninstall.exe" /S /UPDATE _?=$PreviousInstallDir' $0

    ${If} ${FileExists} "$PreviousInstallDir\$PreviousBinary"
      MessageBox MB_ICONEXCLAMATION "Setup could not remove the previous program file:$\n$PreviousInstallDir\$PreviousBinary$\n$\nThe new version will still be installed. You can delete that file yourself." /SD IDOK
    ${Else}
      ; An uninstaller started with _?= cannot delete itself. RMDir without /r removes the
      ; folder only if it is empty: it can also hold the quarantine.
      Delete "$PreviousInstallDir\uninstall.exe"
      RMDir "$PreviousInstallDir"
    ${EndIf}
    SetOutPath $INSTDIR
  ${EndIf}
!macroend

; Point a shortcut that still starts the previous program at the new one.
!macro RetargetShortcut shortcut
  !insertmacro IsShortcutTarget "${shortcut}" "$PreviousInstallDir\$PreviousBinary"
  Pop $0
  ${If} $0 = 1
    CreateShortcut "${shortcut}" "$INSTDIR\${MAINBINARYNAME}.exe"
    !insertmacro SetLnkAppUserModelId "${shortcut}"
  ${EndIf}
!macroend

!macro NSIS_HOOK_POSTINSTALL
  ; "Start Sentinel when I sign in": if it is on, start the program just installed. Nothing is
  ; created when it is off. The command is the one src-tauri/src/startup.rs writes and reads.
  ReadRegStr $0 HKCU "${SIGNIN_RUN_KEY}" "${PRODUCTNAME}"
  ${If} $0 != ""
    WriteRegStr HKCU "${SIGNIN_RUN_KEY}" "${PRODUCTNAME}" '"$INSTDIR\${MAINBINARYNAME}.exe" --background'
  ${EndIf}

  ; The legacy key only remembered a folder and the installer language; the new key holds both
  ; now. It never held user data.
  DeleteRegKey SHCTX "${LEGACY_PRODUCTKEY}"
  DeleteRegKey /ifempty SHCTX "Software\Sentinel"

  ${If} $PreviousInstallDir != ""
    !insertmacro RetargetShortcut "$SMPROGRAMS\${PRODUCTNAME}.lnk"
    !insertmacro RetargetShortcut "$DESKTOP\${PRODUCTNAME}.lnk"
  ${EndIf}
!macroend
