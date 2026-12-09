@echo off
rem The `neely` command on Windows: runs cli.js (next to this file) on neely.exe in Node mode.
setlocal
set ELECTRON_RUN_AS_NODE=1
"%~dp0..\..\neely.exe" "%~dp0cli.js" %*
