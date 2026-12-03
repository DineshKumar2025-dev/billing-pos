Add-Type -AssemblyName System.Windows.Forms
Add-Type @"
using System;
using System.Runtime.InteropServices;
public class PickForeground {
  [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr hWnd, IntPtr processId);
  [DllImport("user32.dll")] public static extern uint GetCurrentThreadId();
  [DllImport("user32.dll")] public static extern bool AttachThreadInput(uint idAttach, uint idAttachTo, bool attach);
  [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr hWnd);
  [DllImport("user32.dll")] public static extern bool BringWindowToTop(IntPtr hWnd);
}
"@
[System.Windows.Forms.Application]::EnableVisualStyles()
$pictures = [Environment]::GetFolderPath('MyPictures')
function Write-Line([string]$value) {
  [Console]::Out.WriteLine($value)
  [Console]::Out.Flush()
}
Write-Line 'ready'
while ($true) {
  $cmd = [Console]::In.ReadLine()
  if ($null -eq $cmd) { break }
  if ($cmd.Trim() -ne 'pick') { continue }
  $owner = New-Object System.Windows.Forms.Form
  $owner.TopMost = $true
  $owner.ShowInTaskbar = $true
  $owner.FormBorderStyle = 'FixedToolWindow'
  $owner.StartPosition = 'CenterScreen'
  $owner.Size = New-Object System.Drawing.Size(1, 1)
  $owner.Show()
  $foreground = [PickForeground]::GetForegroundWindow()
  $foregroundThread = [PickForeground]::GetWindowThreadProcessId($foreground, [IntPtr]::Zero)
  $thisThread = [PickForeground]::GetCurrentThreadId()
  [PickForeground]::AttachThreadInput($thisThread, $foregroundThread, $true) | Out-Null
  [PickForeground]::SetForegroundWindow($owner.Handle) | Out-Null
  [PickForeground]::BringWindowToTop($owner.Handle) | Out-Null
  $dialog = New-Object System.Windows.Forms.OpenFileDialog
  $dialog.Filter = 'Images|*.png;*.jpg;*.jpeg;*.webp;*.gif'
  $dialog.Title = 'Choose item image'
  $dialog.CheckFileExists = $true
  $dialog.Multiselect = $false
  $dialog.RestoreDirectory = $true
  if ($pictures -and (Test-Path $pictures)) {
    $dialog.InitialDirectory = $pictures
  }
  $result = $dialog.ShowDialog($owner)
  [PickForeground]::AttachThreadInput($thisThread, $foregroundThread, $false) | Out-Null
  $owner.Close()
  if ($result -eq [System.Windows.Forms.DialogResult]::OK) {
    Write-Line $dialog.FileName
  } else {
    Write-Line ''
  }
  Write-Line 'END'
}
