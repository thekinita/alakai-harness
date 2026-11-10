!include "LogicLib.nsh"

Var alakaiFinalDirectory
Var alakaiNewDirectory
Var alakaiOldDirectory
Var alakaiOldMoved
Var alakaiNewMoved
Var alakaiDirectoryError
Var alakaiDirectorySource
Var alakaiDirectoryDestination
Var alakaiRestoreError
Var alakaiDirectoryLogDirectory
Var alakaiRecoveryStopped

; MoveFileEx preserves the destination and exposes the Windows error before rollback changes it.
; Open files inside a directory can make its rename return access denied (5).
!macro alakaiDirectoryOperation SOURCE DESTINATION RESULT PHASE
  Push $0
  Push $1
  Push $2
  StrCpy $0 0
  ${Do}
    ${If} "${DESTINATION}" == ""
      System::Call 'kernel32::RemoveDirectoryW(w "${SOURCE}") i.r1 ?e'
    ${Else}
      System::Call 'kernel32::MoveFileExW(w "${SOURCE}", w "${DESTINATION}", i 0) i.r1 ?e'
    ${EndIf}
    Pop ${RESULT}
    ${If} "${DESTINATION}" == ""
      ${If} ${RESULT} == 2
      ${OrIf} ${RESULT} == 3
        StrCpy $1 1
      ${EndIf}
    ${EndIf}
    ${If} $1 != 0
      StrCpy ${RESULT} 0
      ${ExitDo}
    ${EndIf}
    ClearErrors
    FileOpen $2 "$PLUGINSDIR\directory-operations.log" a
    ${IfNot} ${Errors}
      FileSeek $2 0 END
      FileWrite $2 "${PHASE}: Windows error: ${RESULT}$\r$\n"
      FileClose $2
    ${EndIf}
    ${If} ${RESULT} != 5
    ${AndIf} ${RESULT} != 32
    ${AndIf} ${RESULT} != 33
      ${ExitDo}
    ${EndIf}
    IntOp $0 $0 + 1
    ${If} $0 >= 10
      ${ExitDo}
    ${EndIf}
    IntOp $1 $0 * 250
    Sleep $1
  ${Loop}
  Pop $2
  Pop $1
  Pop $0
!macroend

!macro alakaiReportDirectoryFailure
  ${If} $alakaiRestoreError != 0
    StrCpy $alakaiRecoveryStopped "1"
  ${EndIf}
  !ifmacrodef customInstallerDirectoryFailed
    !insertmacro customInstallerDirectoryFailed
  !else
    DetailPrint "Directory operation failed ($alakaiDirectoryError): $alakaiDirectorySource -> $alakaiDirectoryDestination; restore error: $alakaiRestoreError"
  !endif
!macroend

!macro alakaiExtractPayload FILE
  !ifmacrodef customInstallerExtract
    !insertmacro customInstallerExtract "${FILE}"
  !else
    nsExec::ExecToStack '"$PLUGINSDIR\alakai-7za.exe" x -y -bd -bb0 "-o$INSTDIR" "${FILE}"'
    Pop $R0
    Pop $R1
  !endif
  ${If} $R0 != 0
    DetailPrint $R1
    Call alakaiRollbackDirectories
    !ifmacrodef customInstallerExtractFailed
      !insertmacro customInstallerExtractFailed "${FILE}"
    !else
      MessageBox MB_OK|MB_ICONEXCLAMATION "$(decompressionFailed)" /SD IDOK
    !endif
    SetErrorLevel 2
    Quit
  ${EndIf}
!macroend

!macro alakaiStageApplication
  !ifdef ALAKAI_INSTALLER_LOG_DIR
    ; electron-builder defines the cache name after including our function bodies, before this section expands.
    StrCpy $alakaiDirectoryLogDirectory "${ALAKAI_INSTALLER_LOG_DIR}"
  !endif
  StrCpy $alakaiFinalDirectory $INSTDIR
  System::Call 'ole32::CoCreateGuid(g .r0) i .r1'
  ${If} $1 != 0
    SetErrorLevel 2
    Quit
  ${EndIf}
  StrCpy $alakaiNewDirectory "$INSTDIR.new-$0"
  StrCpy $alakaiOldDirectory "$INSTDIR.old-$0"
  StrCpy $alakaiOldMoved ""
  StrCpy $alakaiNewMoved ""
  StrCpy $alakaiDirectoryError 0
  StrCpy $alakaiRestoreError 0
  StrCpy $alakaiRecoveryStopped ""
  ClearErrors
  CreateDirectory $alakaiNewDirectory
  ${If} ${Errors}
    SetErrorLevel 2
    Quit
  ${EndIf}
  File /oname=$PLUGINSDIR\alakai-7za.exe "${ALAKAI_SEVENZIP_PATH}"
  StrCpy $INSTDIR $alakaiNewDirectory
  SetOutPath $INSTDIR
  !insertmacro installApplicationFiles
  !ifdef ALAKAI_SEVENZIP_LICENSE_DIR
    File /oname=7zip-installer-LICENSE.txt "${ALAKAI_SEVENZIP_LICENSE_DIR}\LICENSE.txt"
    File /oname=7zip-installer-COPYING.txt "${ALAKAI_SEVENZIP_LICENSE_DIR}\COPYING"
  !endif
  !ifdef UNINSTALLER_ICON
    File /oname=uninstallerIcon.ico "${UNINSTALLER_ICON}"
  !endif
  StrCpy $INSTDIR $alakaiFinalDirectory
  SetOutPath $PLUGINSDIR
!macroend

Function .onGUIEnd
  Call alakaiCleanupDirectories
FunctionEnd

Function alakaiCleanupDirectories
  ${If} $alakaiRecoveryStopped == "1"
    Return
  ${EndIf}
  ${If} $alakaiFinalDirectory != ""
    Call alakaiRollbackDirectories
  ${EndIf}
FunctionEnd

; Only directories created or renamed by this installer are removed during rollback.
Function alakaiRollbackDirectories
  SetOutPath $PLUGINSDIR
  ${If} $alakaiNewMoved == "1"
    RMDir /r "\\?\$alakaiFinalDirectory"
    StrCpy $alakaiNewMoved ""
  ${EndIf}
  ${If} $alakaiOldMoved == "1"
    !insertmacro alakaiDirectoryOperation "$alakaiOldDirectory" "$alakaiFinalDirectory" $alakaiRestoreError "restore"
    ${If} $alakaiRestoreError != 0
      ; Leave the complete backup in place if another process prevents restoration.
      DetailPrint $alakaiOldDirectory
      RMDir /r "\\?\$alakaiNewDirectory"
      Return
    ${EndIf}
    StrCpy $alakaiOldMoved ""
  ${EndIf}
  ${If} $alakaiNewDirectory != ""
    RMDir /r "\\?\$alakaiNewDirectory"
  ${EndIf}
  StrCpy $INSTDIR $alakaiFinalDirectory
FunctionEnd

Function alakaiPromoteDirectories
  !ifmacrodef InstallerPublishStage
    !insertmacro InstallerPublishStage 2
  !endif
  ; SetOutPath opens a directory handle; release it before either rename.
  SetOutPath $PLUGINSDIR
  ClearErrors
  ${If} ${FileExists} "$alakaiFinalDirectory\*.*"
    StrCpy $alakaiDirectorySource $alakaiFinalDirectory
    StrCpy $alakaiDirectoryDestination $alakaiOldDirectory
    !insertmacro alakaiDirectoryOperation "$alakaiDirectorySource" "$alakaiDirectoryDestination" $alakaiDirectoryError "backup"
    ${If} $alakaiDirectoryError != 0
      Call alakaiRollbackDirectories
      !insertmacro alakaiReportDirectoryFailure
      SetErrors
      Return
    ${EndIf}
    StrCpy $alakaiOldMoved "1"
  ${Else}
    ; NSIS can create the destination before the install section starts.
    StrCpy $alakaiDirectorySource $alakaiFinalDirectory
    StrCpy $alakaiDirectoryDestination ""
    !insertmacro alakaiDirectoryOperation "$alakaiDirectorySource" "" $alakaiDirectoryError "remove-empty"
    ${If} $alakaiDirectoryError != 0
      Call alakaiRollbackDirectories
      !insertmacro alakaiReportDirectoryFailure
      SetErrors
      Return
    ${EndIf}
  ${EndIf}
  ClearErrors
  StrCpy $alakaiDirectorySource $alakaiNewDirectory
  StrCpy $alakaiDirectoryDestination $alakaiFinalDirectory
  !insertmacro alakaiDirectoryOperation "$alakaiDirectorySource" "$alakaiDirectoryDestination" $alakaiDirectoryError "promote"
  ${If} $alakaiDirectoryError != 0
    Call alakaiRollbackDirectories
    !insertmacro alakaiReportDirectoryFailure
    SetErrors
    Return
  ${EndIf}
  StrCpy $alakaiNewMoved "1"
  SetOutPath $alakaiFinalDirectory
  !ifmacrodef InstallerPublishStage
    !insertmacro InstallerPublishStage 3
  !endif
  ClearErrors
FunctionEnd

!macro alakaiFinishDirectories
  StrCpy $alakaiNewMoved ""
  ${If} $alakaiOldMoved == "1"
    RMDir /r "\\?\$alakaiOldDirectory"
    StrCpy $alakaiOldMoved ""
  ${EndIf}
!macroend
