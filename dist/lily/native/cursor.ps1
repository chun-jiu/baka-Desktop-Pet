param([string]$Action = "get", [int]$X = 0, [int]$Y = 0)
Add-Type @"
using System;
using System.Runtime.InteropServices;
public class Cur {
  [DllImport("user32.dll")] public static extern bool GetCursorPos(out POINT p);
  [DllImport("user32.dll")] public static extern bool SetCursorPos(int x, int y);
  public struct POINT { public int X; public int Y; }
}
"@
if ($Action -eq "get") {
  $p = New-Object Cur+POINT
  [Cur]::GetCursorPos([ref]$p) | Out-Null
  Write-Output ("$($p.X),$($p.Y)")
} else {
  [Cur]::SetCursorPos($X, $Y) | Out-Null
  Write-Output "ok"
}
