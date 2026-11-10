@echo off
setlocal DisableDelayedExpansion
set "signTool=%ALAKAI_DESKTOP_WINDOWS_SIGNTOOL%"
set "certificateFile=%ALAKAI_DESKTOP_WINDOWS_CER_FILE%"
set "tokenPin=%ALAKAI_DESKTOP_WINDOWS_TOKEN_PIN%"
set "keyContainer=%ALAKAI_DESKTOP_WINDOWS_KEY_CONTAINER%"
set "targetFile=%ALAKAI_DESKTOP_WINDOWS_SIGN_TARGET%"
set "appendSignature="
if "%ALAKAI_DESKTOP_WINDOWS_SIGN_APPEND%"=="1" set "appendSignature=/as"
set "ALAKAI_DESKTOP_WINDOWS_SIGNTOOL="
set "ALAKAI_DESKTOP_WINDOWS_CER_FILE="
set "ALAKAI_DESKTOP_WINDOWS_TOKEN_PIN="
set "ALAKAI_DESKTOP_WINDOWS_KEY_CONTAINER="
set "ALAKAI_DESKTOP_WINDOWS_SIGN_TARGET="
set "ALAKAI_DESKTOP_WINDOWS_SIGN_APPEND="
set "signTool=" & set "certificateFile=" & set "tokenPin=" & set "keyContainer=" & set "targetFile=" & set "appendSignature=" & "%signTool%" sign /v /fd sha256 /f "%certificateFile%" /kc "[{{%tokenPin%}}]=%keyContainer%" /csp "eToken Base Cryptographic Provider" %appendSignature% "%targetFile%"
exit /b %errorlevel%
