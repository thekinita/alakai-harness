@echo off
setlocal DisableDelayedExpansion
set "ELECTRON_RUN_AS_NODE=1"
"%~dp0..\..\..\..\Alakaʻi Harness.exe" --expose-internals "%~dp0..\..\..\app.asar\alakai\node_modules\@deepseek-ai\alakai-desktop-host\lib\cli.js" %*
exit /b %errorlevel%
