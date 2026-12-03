Add-Type -AssemblyName System.Windows.Forms
Add-Type @"
using System;
using System.Runtime.InteropServices;
public class PickOnceWindow {
  [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr hWnd, IntPtr processId);
  [DllImport("user32.dll")] public static extern uint GetCurrentThreadId();
  [DllImport("user32.dll")] public static extern bool AttachThreadInput(uint idAttach, uint idAttachTo, bool attach);
  [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr hWnd);
}
"@
[System.Windows.Forms.Application]::EnableVisualStyles()
$pictures = [Environment]::GetFolderPath('MyPictures')
$owner = New-Object System.Windows.Forms.Form
$owner.TopMost = $true
$owner.ShowInTaskbar = $false
$owner.StartPosition = 'CenterScreen'
$owner.Size = New-Object System.Drawing.Size(1, 1)
$owner.Show()
$owner.Activate()
$foreground = [PickOnceWindow]::GetForegroundWindow()
$foregroundThread = [PickOnceWindow]::GetWindowThreadProcessId($foreground, [IntPtr]::Zero)
$thisThread = [PickOnceWindow]::GetCurrentThreadId()
[PickOnceWindow]::AttachThreadInput($thisThread, $foregroundThread, $true) | Out-Null
[PickOnceWindow]::SetForegroundWindow($owner.Handle) | Out-Null
$dialog = New-Object System.Windows.Forms.OpenFileDialog
$dialog.Filter = 'Images|*.png;*.jpg;*.jpeg;*.webp;*.gif'
$dialog.Title = 'Choose item image'
$dialog.CheckFileExists = $true
$dialog.Multiselect = $false
if ($pictures -and (Test-Path $pictures)) {
  $dialog.InitialDirectory = $pictures
}
$result = $dialog.ShowDialog($owner)
[PickOnceWindow]::AttachThreadInput($thisThread, $foregroundThread, $false) | Out-Null
$owner.Close()
if ($result -eq [System.Windows.Forms.DialogResult]::OK) {
  [Console]::Out.WriteLine($dialog.FileName)
}
