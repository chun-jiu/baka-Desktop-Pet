﻿param([int]$PetPid = 0)

# 全屏检测：前台窗口如果铺满它所在的显示器，就输出 1（只在状态变化时输出）。
# 用来在全屏看视频/玩游戏时把桌宠藏起来，退出全屏再回来。
Add-Type @"
using System;
using System.Runtime.InteropServices;
public class FgWin {
  [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr h, out RECT r);
  [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
  [DllImport("user32.dll")] public static extern IntPtr MonitorFromWindow(IntPtr h, uint flags);
  [DllImport("user32.dll")] public static extern bool GetMonitorInfo(IntPtr m, ref MONITORINFO mi);
  [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr h);
  [DllImport("user32.dll")] public static extern bool IsIconic(IntPtr h);
  [DllImport("user32.dll")] public static extern int GetWindowLong(IntPtr h, int index);
  [StructLayout(LayoutKind.Sequential)] public struct RECT { public int Left, Top, Right, Bottom; }
  [StructLayout(LayoutKind.Sequential)] public struct MONITORINFO { public int cbSize; public RECT rcMonitor; public RECT rcWork; public uint dwFlags; }
}
"@

function Is-Fullscreen([IntPtr]$h) {
  if ($h -eq [IntPtr]::Zero) { return $false }
  if (-not [FgWin]::IsWindowVisible($h)) { return $false }
  if ([FgWin]::IsIconic($h)) { return $false }

  $procId = 0
  [FgWin]::GetWindowThreadProcessId($h, [ref]$procId) | Out-Null
  if ($PetPid -gt 0 -and $procId -eq $PetPid) { return $false }

  # 录屏/截图工具经常放一个铺满屏幕的透明覆盖窗口；它不该把桌宠藏起来。
  $captureNames = @(
    "obs64", "obs32", "obs", "bdcam", "bandicam", "jianyingpro", "capcut", "camtasia",
    "screentogif", "ocam", "fraps", "action", "evcapture", "screenrecorder",
    "xboxgamebar", "gamebar", "xboxgamebarwidgets", "snippingtool", "screenclippinghost",
    "snipaste", "qq", "wechat", "wemeet", "feishu", "dingtalk"
  )
  $procName = ""
  try { $procName = ([System.Diagnostics.Process]::GetProcessById([int]$procId)).ProcessName.ToLower() } catch { $procName = "" }
  if ($captureNames -contains $procName) { return $false }

  # 分层/点击穿透的覆盖窗口（很多录制边框就是这种）不是真的全屏内容。
  $ex = [FgWin]::GetWindowLong($h, -20)
  if (($ex -band 0x80000) -ne 0) { return $false }
  if (($ex -band 0x20) -ne 0) { return $false }
  if (($ex -band 0x80) -ne 0) { return $false }

  $r = New-Object FgWin+RECT
  if (-not [FgWin]::GetWindowRect($h, [ref]$r)) { return $false }

  $mon = [FgWin]::MonitorFromWindow($h, 2)
  $mi = New-Object FgWin+MONITORINFO
  $mi.cbSize = [System.Runtime.InteropServices.Marshal]::SizeOf($mi)
  if (-not [FgWin]::GetMonitorInfo($mon, [ref]$mi)) { return $false }

  $tol = 8
  $m = $mi.rcMonitor
  if ([Math]::Abs($r.Left - $m.Left) -gt $tol) { return $false }
  if ([Math]::Abs($r.Top - $m.Top) -gt $tol) { return $false }
  if ([Math]::Abs($r.Right - $m.Right) -gt $tol) { return $false }
  if ([Math]::Abs($r.Bottom - $m.Bottom) -gt $tol) { return $false }
  return $true
}

$last = -1
while ($true) {
  $state = 0
  try {
    if (Is-Fullscreen ([FgWin]::GetForegroundWindow())) { $state = 1 }
  } catch { $state = 0 }
  if ($state -ne $last) {
    [Console]::Out.WriteLine($state)
    [Console]::Out.Flush()
    $last = $state
  }
  Start-Sleep -Milliseconds 700
}
