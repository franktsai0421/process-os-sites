param([Parameter(Mandatory=$true)][int]$BrowserPid,[ValidateSet('cancel','select')][string]$Mode)
$ErrorActionPreference='Stop'
Add-Type -AssemblyName UIAutomationClient,UIAutomationTypes
$A=[Windows.Automation.AutomationElement]
$tree=[Windows.Automation.TreeScope]
$cls=[Windows.Automation.PropertyCondition]::new($A::ClassNameProperty,'#32770')
$proc=[Windows.Automation.PropertyCondition]::new($A::ProcessIdProperty,$BrowserPid)
$byDialog=[Windows.Automation.AndCondition]::new($cls,$proc)
$deadline=[DateTime]::UtcNow.AddSeconds(20)
do {
  $dlg=$A::RootElement.FindFirst($tree::Children,$byDialog)
  if(!$dlg){Start-Sleep -Milliseconds 150}
}until($dlg -or [DateTime]::UtcNow -gt $deadline)
if(!$dlg){throw 'No native Windows folder dialog belonging to the synthetic browser'}
function Find-Control($Parent,$Property,$Value){return $Parent.FindFirst($tree::Descendants,[Windows.Automation.PropertyCondition]::new($Property,$Value))}
function Press($Element){$Element.GetCurrentPattern([Windows.Automation.InvokePattern]::Pattern).Invoke()}
if($Mode -eq 'cancel'){
  $button=Find-Control $dlg $A::AutomationIdProperty '2'
  if(!$button -or $button.Current.Name -notmatch 'Cancel'){throw 'No native Cancel button'}
  Press $button; 'Native Windows dialog canceled'; return
}
$directory=Join-Path $env:SMOKE_ROOT 'capture'
if(!(Test-Path -LiteralPath $directory -PathType Container)){throw 'Private synthetic capture directory missing'}
$edits=$dlg.FindAll($tree::Descendants,[Windows.Automation.PropertyCondition]::new($A::ControlTypeProperty,[Windows.Automation.ControlType]::Edit))
$edit=@($edits | Where-Object {$_.Current.Name -match '^(Folder|File name)(:|$)' -or $_.Current.AutomationId -eq '1148'}) | Select-Object -First 1
if(!$edit){throw ('Folder field missing; synthetic edit labels: '+[string]::Join('|',@($edits | ForEach-Object {$_.Current.Name+'#'+$_.Current.AutomationId})))}
$edit.GetCurrentPattern([Windows.Automation.ValuePattern]::Pattern).SetValue($directory)
$button=Find-Control $dlg $A::AutomationIdProperty '1'
if(!$button -or $button.Current.Name -notmatch 'Open|Select Folder|Choose Folder'){throw 'Native folder confirmation missing'}
Press $button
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
