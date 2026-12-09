; Hooks into electron-builder's NSIS installer (nsis.include in electron-builder.yml).
;
; - Puts the `neely` command (resources\cli\neely.cmd) on the user's PATH, and takes it off again
;   when the app is uninstalled. An update runs the old uninstaller first: the entry stays then.
; - Makes sure the Start menu and desktop shortcuts exist after every install. On an update
;   electron-builder only keeps the shortcuts that are already there and never creates them, so
;   a shortcut that went missing once would stay missing through every later update.
; - Writes one line per install and uninstall to %LOCALAPPDATA%\neely-updater\install.log. That
;   folder is electron-updater's download cache, which only ever clears its "pending" subfolder,
;   and it is outside $INSTDIR, which the next update deletes.

!macro neelyPath ARGS
  nsExec::Exec '"$SYSDIR\WindowsPowerShell\v1.0\powershell.exe" -NoProfile -NonInteractive -ExecutionPolicy Bypass -File "$INSTDIR\resources\cli\path.ps1" -Dir "$INSTDIR\resources\cli" ${ARGS}'
  Pop $0
!macroend

; Appends "<yyyy-mm-dd hh:mm:ss> TEXT" to the install log. Leaves $0-$7 as they were.
!macro neelyLog TEXT
  Push $0
  Push $1
  Push $2
  Push $3
  Push $4
  Push $5
  Push $6
  Push $7
  ${GetTime} "" "L" $0 $1 $2 $3 $4 $5 $6
  CreateDirectory "$LOCALAPPDATA\neely-updater"
  ClearErrors
  FileOpen $7 "$LOCALAPPDATA\neely-updater\install.log" a
  ${ifNot} ${Errors}
    FileSeek $7 0 END
    FileWrite $7 "$2-$1-$0 $4:$5:$6 ${TEXT}$\r$\n"
    FileClose $7
  ${endIf}
  ClearErrors
  Pop $7
  Pop $6
  Pop $5
  Pop $4
  Pop $3
  Pop $2
  Pop $1
  Pop $0
!macroend

; The install's log line, built up while the shortcuts are checked. A variable of its own: the
; installer's flag tests (${isNoDesktopShortcut}) overwrite registers such as $R9. Declared only
; in the installer build, as the uninstaller does not use it and makensis fails on warnings.
!ifndef BUILD_UNINSTALLER
  Var neelyLogLine
!endif

; Creates the shortcut LINK to the app when it is missing, and appends " NAME=present",
; " NAME=created" or " NAME=failed" to the log line.
!macro neelyEnsureShortcut LINK NAME
  ${if} ${FileExists} "${LINK}"
    StrCpy $neelyLogLine "$neelyLogLine ${NAME}=present"
  ${else}
    CreateShortCut "${LINK}" "$appExe" "" "$appExe" 0 "" "" "${APP_DESCRIPTION}"
    ClearErrors
    WinShell::SetLnkAUMI "${LINK}" "${APP_ID}"
    ${if} ${FileExists} "${LINK}"
      StrCpy $neelyLogLine "$neelyLogLine ${NAME}=created"
    ${else}
      StrCpy $neelyLogLine "$neelyLogLine ${NAME}=failed"
    ${endIf}
  ${endIf}
!macroend

!macro customInstall
  !insertmacro neelyPath ""

  ${if} ${isUpdated}
    StrCpy $neelyLogLine "install ${VERSION} (update):"
  ${else}
    StrCpy $neelyLogLine "install ${VERSION}:"
  ${endIf}
  !ifndef DO_NOT_CREATE_START_MENU_SHORTCUT
    !insertmacro neelyEnsureShortcut "$newStartMenuLink" "start-menu"
  !endif
  !ifndef DO_NOT_CREATE_DESKTOP_SHORTCUT
    ${ifNot} ${isNoDesktopShortcut}
      !insertmacro neelyEnsureShortcut "$newDesktopLink" "desktop"
    ${endIf}
  !endif
  System::Call 'Shell32::SHChangeNotify(i 0x8000000, i 0, i 0, i 0)'
  !insertmacro neelyLog "$neelyLogLine"
!macroend

!macro customUnInstall
  ${if} ${isUpdated}
    !insertmacro neelyLog "uninstall ${VERSION} (update)"
  ${else}
    !insertmacro neelyPath "-Remove"
    !insertmacro neelyLog "uninstall ${VERSION}"
  ${endIf}
!macroend
