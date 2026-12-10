param([ValidateSet('get-wallpaper','restore-wallpaper','toggle-dashboard')][string]$Action, [string]$Wallpaper = '', [string]$Style = '', [string]$Tile = '')
$ErrorActionPreference = 'Stop'
if ($Action -eq 'toggle-dashboard') {
  Add-Type -AssemblyName System.Windows.Forms
  [System.Windows.Forms.SendKeys]::SendWait('^+ ')
  exit
}
Add-Type -TypeDefinition @'
using System;
using System.Text;
using System.Runtime.InteropServices;
public static class WallpaperTest {
  [DllImport("user32.dll", EntryPoint="SystemParametersInfoW", CharSet=CharSet.Unicode, SetLastError=true)]
  public static extern bool Get(uint action, uint length, StringBuilder value, uint flags);
  [DllImport("user32.dll", EntryPoint="SystemParametersInfoW", CharSet=CharSet.Unicode, SetLastError=true)]
  public static extern bool Set(uint action, uint length, string value, uint flags);
}
'@
if ($Action -eq 'get-wallpaper') {
  $value = New-Object System.Text.StringBuilder 32768
  if (-not [WallpaperTest]::Get(115, 32768, $value, 0)) { throw 'Could not read wallpaper through Windows API.' }
  $desktop = Get-ItemProperty -Path 'HKCU:\Control Panel\Desktop'
  @{ path = $value.ToString(); style = "$($desktop.WallpaperStyle)"; tile = "$($desktop.TileWallpaper)" } | ConvertTo-Json -Compress
} else {
  if ($Style) { Set-ItemProperty -Path 'HKCU:\Control Panel\Desktop' -Name WallpaperStyle -Value $Style }
  if ($Tile) { Set-ItemProperty -Path 'HKCU:\Control Panel\Desktop' -Name TileWallpaper -Value $Tile }
  if (-not [WallpaperTest]::Set(20, 0, $Wallpaper, 3)) { throw 'Could not restore wallpaper through Windows API.' }
}
