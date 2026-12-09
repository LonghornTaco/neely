; Puts the `neely` command (resources\cli\neely.cmd) on the user's PATH, and takes it off again
; when the app is uninstalled. An update runs the old uninstaller first: the entry stays then.

!macro neelyPath ARGS
  nsExec::Exec '"$SYSDIR\WindowsPowerShell\v1.0\powershell.exe" -NoProfile -NonInteractive -ExecutionPolicy Bypass -File "$INSTDIR\resources\cli\path.ps1" -Dir "$INSTDIR\resources\cli" ${ARGS}'
  Pop $0
!macroend

!macro customInstall
  !insertmacro neelyPath ""
!macroend

!macro customUnInstall
  ${ifNot} ${isUpdated}
    !insertmacro neelyPath "-Remove"
  ${endIf}
!macroend
