!include "nsDialogs.nsh"
!include "LogicLib.nsh"

!ifndef BUILD_UNINSTALLER
Var SpaceStartup
Var SpaceDesktop
Var SpaceStartupCheck
Var SpaceDesktopCheck
Var SpaceOptionsSeen

!macro SpaceOptionsPage
  Page custom SpaceOptionsCreate SpaceOptionsLeave

  Function SpaceOptionsCreate
    !insertmacro MUI_HEADER_TEXT "MY SPACE preferences" "Choose your shortcuts and startup behavior."
    nsDialogs::Create 1018
    Pop $0
    ${If} $0 == error
      Abort
    ${EndIf}
    ${NSD_CreateCheckbox} 0 15u 100% 14u "Create a desktop shortcut"
    Pop $SpaceDesktopCheck
    ${NSD_Check} $SpaceDesktopCheck
    ${NSD_CreateCheckbox} 0 43u 100% 14u "Launch MY SPACE when I sign in to Windows"
    Pop $SpaceStartupCheck
    ReadRegStr $1 HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "com.myspace.desktop"
    ${If} $1 != ""
      ${NSD_Check} $SpaceStartupCheck
    ${EndIf}
    ${NSD_CreateLabel} 0 78u 100% 42u "Your tasks, notes, settings and imported wallpapers are kept during updates and normal uninstall. Startup can also be changed in the app's Settings."
    Pop $0
    nsDialogs::Show
  FunctionEnd

  Function SpaceOptionsLeave
    ${NSD_GetState} $SpaceStartupCheck $SpaceStartup
    ${NSD_GetState} $SpaceDesktopCheck $SpaceDesktop
    StrCpy $SpaceOptionsSeen "1"
  FunctionEnd
!macroend

!macro customPageAfterChangeDir
  !insertmacro SpaceOptionsPage
!macroend

!macro customInstall
  ${If} $SpaceOptionsSeen == "1"
    ${If} $SpaceDesktop != ${BST_CHECKED}
      Delete "$DESKTOP\My Space.lnk"
    ${EndIf}
    FileOpen $0 "$INSTDIR\resources\installer-options.json" w
    ${If} $SpaceStartup == ${BST_CHECKED}
      FileWrite $0 '{"startup":true}'
      WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "com.myspace.desktop" '"$INSTDIR\My Space.exe" --startup'
    ${Else}
      FileWrite $0 '{"startup":false}'
      DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "com.myspace.desktop"
    ${EndIf}
    FileClose $0
  ${EndIf}
!macroend
!endif

!macro customUnInstall
  DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "com.myspace.desktop"
!macroend
