param([Parameter(Mandatory=$true)][int]$BrowserPid,[ValidateSet('cancel','select')][string]$Mode)
$ErrorActionPreference='Stop'
Add-Type -AssemblyName UIAutomationClient,UIAutomationTypes
$A=[Windows.Automation.AutomationElement]
$tree=[Windows.Automation.TreeScope]
$cls=[Windows.Automation.PropertyCondition]::new($A::ClassNameProperty,'#32770')
$proc=[Windows.Automation.PropertyCondition]::new($A::ProcessIdProperty,$BrowserPid)
$byDialog=[Windows.Automation.AndCondition]::new($cls,$proc)
Add-Type @'
using System;
using System.Collections.Generic;
using System.Runtime.InteropServices;
using System.Text;
public static class SyntheticWindows {
    delegate bool Enumerate(IntPtr h, IntPtr l);
    [DllImport("user32.dll")] static extern bool EnumWindows(Enumerate f,IntPtr l);
    [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr h);
    [DllImport("user32.dll")] static extern IntPtr GetWindow(IntPtr h,uint how);
    [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr h,out uint pid);
    [DllImport("user32.dll",CharSet=CharSet.Unicode)] static extern int GetClassName(IntPtr h,StringBuilder s,int n);
    [DllImport("user32.dll",CharSet=CharSet.Unicode)] public static extern IntPtr SendMessage(IntPtr h,int msg,IntPtr w,string value);
    [DllImport("user32.dll")] public static extern bool PostMessage(IntPtr h,int msg,IntPtr w,IntPtr l);
    [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr h);
    [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
    [DllImport("user32.dll")] public static extern bool IsChild(IntPtr parent,IntPtr child);
    [DllImport("user32.dll")] public static extern IntPtr GetDlgItem(IntPtr dlg,int id);
    [DllImport("user32.dll")] public static extern bool IsWindowEnabled(IntPtr h);
    public static string Class(IntPtr h){var s=new StringBuilder(100);GetClassName(h,s,100);return s.ToString();}
    public static IntPtr[] Owned(int browser) {
        var outp=new List<IntPtr>();
        EnumWindows(delegate(IntPtr h,IntPtr l) {
            if(IsWindowVisible(h)){
                IntPtr w=h;
                for(int i=0;i<8 && w!=IntPtr.Zero;i++,w=GetWindow(w,4)){
                    uint pid;GetWindowThreadProcessId(w,out pid);
                    if(pid==browser){outp.Add(h);break;}
                }
            }
            return true;
        },IntPtr.Zero);
        return outp.ToArray();
    }
}
'@
$deadline=[DateTime]::UtcNow.AddSeconds(15)
$diagnostics=@()
do {
  $dlg=$null
  foreach($h in [SyntheticWindows]::Owned($BrowserPid)){
    $win=$A::FromHandle($h); $class=[SyntheticWindows]::Class($h)
    $diagnostics+=($class+':'+$win.Current.ControlType.ProgrammaticName)
    if($class -eq '#32770'){ $dlg=$win; break }
    $dlg=$win.FindFirst($tree::Descendants,$cls)
    if($dlg){break}
  }
  if(!$dlg){Start-Sleep -Milliseconds 250}
}until($dlg -or [DateTime]::UtcNow -gt $deadline)
if(!$dlg){
  throw ('No owned native dialog; session='+[Diagnostics.Process]::GetCurrentProcess().SessionId+'; interactive='+[Environment]::UserInteractive+'; ownedVisibleKinds='+(($diagnostics | Select-Object -Unique) -join ','))
}
function Find-Control($Parent,$Property,$Value){return $Parent.FindFirst($tree::Descendants,[Windows.Automation.PropertyCondition]::new($Property,$Value))}
function Press($Element){
  $h=[IntPtr]$Element.Current.NativeWindowHandle
  if($h -ne [IntPtr]::Zero -and [SyntheticWindows]::Class($h) -eq 'Button'){
    if(![SyntheticWindows]::PostMessage($h,0x00F5,[IntPtr]::Zero,[IntPtr]::Zero)){throw 'Native button did not accept click'}
    return
  }
  $pattern=$null
  if($Element.TryGetCurrentPattern([Windows.Automation.InvokePattern]::Pattern,[ref]$pattern)){$pattern.Invoke();return}
  if($Element.TryGetCurrentPattern([Windows.Automation.LegacyIAccessiblePattern]::Pattern,[ref]$pattern)){$pattern.DoDefaultAction();return}
  throw ('No accessible action for owned button '+$Element.Current.Name+' / '+$Element.Current.ClassName)
}
if($Mode -eq 'cancel'){
  $button=Find-Control $dlg $A::AutomationIdProperty '2'
  if(!$button -or $button.Current.Name -notmatch 'Cancel'){throw 'No native Cancel button'}
  Press $button; 'Native Windows dialog canceled'; return
}
$directory=Join-Path $env:SMOKE_ROOT 'capture'
if(!(Test-Path -LiteralPath $directory -PathType Container)){throw 'Private synthetic capture directory missing'}
# Navigate the owned shell dialog to the parent and select the actual
# directory row. Folder-picking dialogs need not expose a "File name" edit.
Add-Type -AssemblyName System.Windows.Forms
$handle=[IntPtr]$dlg.Current.NativeWindowHandle
$null=[SyntheticWindows]::SetForegroundWindow($handle)
Start-Sleep -Milliseconds 150
function Send-Owned([string]$Keys){
  if([SyntheticWindows]::GetForegroundWindow() -ne $handle){throw 'Synthetic chooser is not foreground'}
  [System.Windows.Forms.SendKeys]::SendWait($Keys)
}
Send-Owned '%d'
Start-Sleep -Milliseconds 250
$address=$A::FocusedElement
$editHandle=[IntPtr]$address.Current.NativeWindowHandle
if($editHandle -eq [IntPtr]::Zero -or ![SyntheticWindows]::IsChild($handle,$editHandle) -or [SyntheticWindows]::Class($editHandle) -ne 'Edit'){
  throw ('Owned address bar unavailable: '+$address.Current.ClassName+' / '+$address.Current.AutomationId)
}
$null=[SyntheticWindows]::SendMessage($editHandle,0x000C,[IntPtr]::Zero,$env:SMOKE_ROOT)
Send-Owned '{ENTER}'
$deadline=[DateTime]::UtcNow.AddSeconds(7);$item=$null
do{
  $named=$dlg.FindAll($tree::Descendants,[Windows.Automation.PropertyCondition]::new($A::NameProperty,'capture'))
  $item=$named | Where-Object {$_.Current.ControlType -in @([Windows.Automation.ControlType]::ListItem,[Windows.Automation.ControlType]::DataItem)} | Select-Object -First 1
  if(!$item){Start-Sleep -Milliseconds 200}
}until($item -or [DateTime]::UtcNow -gt $deadline)
if(!$item){throw 'Synthetic capture directory row absent after navigating to its parent'}
$selection=$null
if($item.TryGetCurrentPattern([Windows.Automation.SelectionItemPattern]::Pattern,[ref]$selection)){
  $selection.Select()
}else{
  $item.SetFocus()
  Send-Owned ' '
}
$idok=[SyntheticWindows]::GetDlgItem($handle,1)
if($idok -ne [IntPtr]::Zero -and [SyntheticWindows]::Class($idok) -eq 'Button' -and [SyntheticWindows]::IsWindowEnabled($idok)){
  $label=$A::FromHandle($idok).Current.Name
  if(![SyntheticWindows]::PostMessage($idok,0x00F5,[IntPtr]::Zero,[IntPtr]::Zero)){throw 'Native IDOK failed'}
  Write-Output ('Native selected folder confirmation: '+$label)
}else{
  $buttons=$dlg.FindAll($tree::Descendants,[Windows.Automation.PropertyCondition]::new($A::ControlTypeProperty,[Windows.Automation.ControlType]::Button))
  $button=$buttons | Where-Object {$_.Current.Name -match '^(Open|Select|Choose|Select Folder|Choose Folder)(\s.*)?$' -and $_.Current.IsEnabled} | Select-Object -Last 1
  if(!$button){throw ('Native confirmation missing; available controls: '+(($buttons | ForEach-Object {$_.Current.Name+'#'+$_.Current.AutomationId}) -join '|'))}
  Press $button
}
'Native Windows folder selected'
# A new browser profile can also show a browser-chrome permission prompt.
$deadline=[DateTime]::UtcNow.AddSeconds(5)
do{
  foreach($win in $A::RootElement.FindAll($tree::Children,$proc)){
    if($win.Current.ClassName -ne 'Chrome_WidgetWin_1'){continue}
    foreach($label in @('Allow','Edit files','Allow this time','Allow on every visit')){
      $button=Find-Control $win $A::NameProperty $label
      if($button -and $button.Current.ControlType -eq [Windows.Automation.ControlType]::Button -and $button.Current.IsEnabled -and !$button.Current.IsOffscreen){
        Press $button; 'Synthetic browser file consent accepted'; return
      }
    }
  }
  Start-Sleep -Milliseconds 200
}until([DateTime]::UtcNow -gt $deadline)
