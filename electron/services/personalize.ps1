param(
  [Parameter(Mandatory=$true)][ValidateSet('desktop','lockscreen')][string]$Target,
  [Parameter(Mandatory=$true)][string]$ImagePath
)
$ErrorActionPreference = 'Stop'
try {
  if (-not [System.IO.File]::Exists($ImagePath)) { throw 'The image does not exist.' }
  if ($Target -eq 'desktop') {
    Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
public static class SpaceWallpaper {
  [DllImport("user32.dll", CharSet=CharSet.Unicode, SetLastError=true)]
  public static extern bool SystemParametersInfo(uint action, uint parameter, string value, uint flags);
}
'@
    Set-ItemProperty -Path 'HKCU:\Control Panel\Desktop' -Name WallpaperStyle -Value '10'
    Set-ItemProperty -Path 'HKCU:\Control Panel\Desktop' -Name TileWallpaper -Value '0'
    if (-not [SpaceWallpaper]::SystemParametersInfo(20, 0, $ImagePath, 3)) { throw 'SystemParametersInfo failed.' }
    @{ ok = $true; message = 'Your actual Windows desktop wallpaper has been updated.' } | ConvertTo-Json -Compress
  } else {
    # Documented Windows Runtime personalization API. It is not supported by
    # every desktop process / Windows policy; the application offers Settings
    # instructions when IsSupported or TrySetLockScreenImageAsync fails.
    Add-Type -AssemblyName System.Runtime.WindowsRuntime
    $null = [Windows.System.UserProfile.UserProfilePersonalizationSettings, Windows.System.UserProfile, ContentType=WindowsRuntime]
    $null = [Windows.Storage.StorageFile, Windows.Storage, ContentType=WindowsRuntime]
    if (-not [Windows.System.UserProfile.UserProfilePersonalizationSettings]::IsSupported()) { throw 'Personalization API is unavailable.' }
    $asTask = ([System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object { $_.Name -eq 'AsTask' -and $_.IsGenericMethod -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation`1' })[0]
    function AwaitOperation($Operation, $ResultType) {
      $task = $asTask.MakeGenericMethod($ResultType).Invoke($null, @($Operation))
      $task.Wait()
      return $task.Result
    }
    $file = AwaitOperation ([Windows.Storage.StorageFile]::GetFileFromPathAsync($ImagePath)) ([Windows.Storage.StorageFile])
    $settings = [Windows.System.UserProfile.UserProfilePersonalizationSettings]::Current
    $success = AwaitOperation ($settings.TrySetLockScreenImageAsync($file)) ([bool])
    if (-not $success) { throw 'Windows declined the lock-screen image.' }
    @{ ok = $true; message = 'Windows accepted your static lock-screen image. Lock your computer to view it.' } | ConvertTo-Json -Compress
  }
} catch {
  $message = if ($Target -eq 'lockscreen') { 'Windows does not allow automatic lock-screen changes in this session. Open Windows Settings > Personalization > Lock screen > Picture > Browse photos, and select your image using Show image in folder.' } else { 'Windows could not apply the image. Open Windows Settings > Personalization > Background > Picture and select it manually.' }
  @{ ok = $false; message = $message } | ConvertTo-Json -Compress
}
