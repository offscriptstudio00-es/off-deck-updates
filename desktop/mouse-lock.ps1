param([int]$ParentPid = 0, [string]$StopFile = '')
$ErrorActionPreference = 'Stop'
Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
public static class OffDeckCursorClip {
  [StructLayout(LayoutKind.Sequential)] public struct RECT { public int Left; public int Top; public int Right; public int Bottom; }
  [DllImport("user32.dll", SetLastError=true)] public static extern bool ClipCursor(ref RECT rect);
  [DllImport("user32.dll", SetLastError=true)] public static extern bool ClipCursor(IntPtr rect);
}
'@
try {
  Add-Type -AssemblyName System.Windows.Forms
  while ($true) {
    if ($StopFile -and (Test-Path -LiteralPath $StopFile)) { break }
    if ($ParentPid -gt 0 -and -not (Get-Process -Id $ParentPid -ErrorAction SilentlyContinue)) { break }
    $bounds = [System.Windows.Forms.Screen]::PrimaryScreen.Bounds
    $rect = New-Object OffDeckCursorClip+RECT
    $rect.Left = $bounds.Left; $rect.Top = $bounds.Top
    $rect.Right = $bounds.Right; $rect.Bottom = $bounds.Bottom
    [void][OffDeckCursorClip]::ClipCursor([ref]$rect)
    Start-Sleep -Milliseconds 250
  }
}
finally {
  [void][OffDeckCursorClip]::ClipCursor([IntPtr]::Zero)
  if ($StopFile -and (Test-Path -LiteralPath $StopFile)) { Remove-Item -LiteralPath $StopFile -Force -ErrorAction SilentlyContinue }
}
