# PowerShell 7, 64-bit Windows. Input stays on this computer.
[CmdletBinding()]param(
  [Parameter(Mandatory)][string]$Capture,
  [Parameter(Mandatory)][ValidatePattern('^[a-f0-9]{64}$')][string]$ExpectedSHA256,
  [Parameter(Mandatory)][ValidatePattern('^[A-Za-z0-9._-]{1,64}$')][string]$Distribution,
  [Parameter(Mandatory)][string]$DistributionDirectory,
  [Parameter(Mandatory)][ValidatePattern('^[a-z][a-z0-9_-]{0,30}$')][string]$LinuxUser,
  [Parameter(Mandatory)][string]$PrivateDirectory,
  [Parameter(Mandatory)][ValidatePattern('^[a-z0-9][a-z0-9-]{0,47}$')][string]$Job,
  [Parameter(Mandatory)][string]$Project,[Parameter(Mandatory)][string]$Origin,
  [Parameter(Mandatory)][string]$Program,[Parameter(Mandatory)][string]$Destination)
$ErrorActionPreference='Stop'
if(!$IsWindows -or $PSVersionTable.PSVersion.Major -lt 7 -or ![Environment]::Is64BitProcess){throw 'Windows x64 PowerShell 7 required'}
if(-not ('PrivateNtfs' -as [type])){Add-Type -Path (Join-Path $PSScriptRoot 'PrivateNtfs.cs')}
$entry=@(Get-ChildItem 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Lxss' | Get-ItemProperty | Where-Object {$_.DistributionName -ceq $Distribution})
if($entry.Count -ne 1 -or $entry[0].Version -ne 2){throw 'HANDOFF_WSL2_REGISTRATION'}
$base=[string]$entry[0].BasePath
if($base.StartsWith('\\?\')){$base=$base.Substring(4)}
if(![string]::Equals($base,$DistributionDirectory,[StringComparison]::OrdinalIgnoreCase)){throw 'HANDOFF_WSL2_LOCATION'}
$vhd=[string]$entry[0].VhdFileName
if(!$vhd){$vhd='ext4.vhdx'}
if($vhd -cne 'ext4.vhdx'){throw 'HANDOFF_WSL2_DISK'}
$leases=[Collections.Generic.List[System.IDisposable]]::new()
$child=$null
try{
  try{$leases.Add([PrivateNtfs]::Open($DistributionDirectory,$true,$false))}catch{throw ('HANDOFF_DIST_DIRECTORY / '+$_.Exception.Message)}
  try{$leases.Add([PrivateNtfs]::Open((Join-Path $DistributionDirectory $vhd),$false,$false))}catch{throw ('HANDOFF_DIST_VHD / '+$_.Exception.Message)}
  try{$source=[PrivateNtfs]::Open($Capture,$false,$true);$leases.Add($source)}catch{throw ('HANDOFF_SOURCE / '+$_.Exception.Message)}
  $digest=[Convert]::ToHexString([Security.Cryptography.SHA256]::HashData($source.Input)).ToLowerInvariant()
  if($digest -cne $ExpectedSHA256){throw 'HANDOFF_CAPTURE_HASH'}
  $source.Input.Position=0
  $start=[Diagnostics.ProcessStartInfo]::new()
  $start.FileName=Join-Path ([Environment]::SystemDirectory) 'wsl.exe'
  $null=$start.Environment.Remove('WSLENV');$null=$start.Environment.Remove('NODE_OPTIONS')
  $start.UseShellExecute=$false;$start.RedirectStandardInput=$true
  $start.RedirectStandardOutput=$true;$start.RedirectStandardError=$true
  foreach($arg in @('--distribution',$Distribution,'--user',$LinuxUser,'--cd','/','--exec','/usr/bin/node','/usr/lib/process-offline/handoff.mjs',$PrivateDirectory,$Job,$digest,$Project,$Origin,$Program,$Destination)){$start.ArgumentList.Add($arg)}
  $child=[Diagnostics.Process]::Start($start)
  $output=$child.StandardOutput.ReadToEndAsync();$errors=$child.StandardError.ReadToEndAsync()
  $pipeError=$false
  try{$source.Input.CopyTo($child.StandardInput.BaseStream,65536)}catch [IO.IOException]{$pipeError=$true}finally{$child.StandardInput.Close()}
  $child.WaitForExit()
  if($child.ExitCode){
    $typed=$errors.GetAwaiter().GetResult().Trim()
    if($typed -match '^[A-Z_0-9]{1,90}$'){throw $typed}
    throw 'HANDOFF_LINUX_RECEIVER'
  }
  if($pipeError){throw 'HANDOFF_PIPE'}
  $receipt=$output.GetAwaiter().GetResult() | ConvertFrom-Json
  if($receipt.captureSHA256 -cne $digest -or $receipt.captureBytes -ne $source.Input.Length -or $receipt.cutCertified -ne $false -or $receipt.filesystem -cne 'ext4'){throw 'HANDOFF_RESULT'}
  $receipt
}finally{
  if($null -ne $child){if(!$child.HasExited){$child.Kill($true)};$child.Dispose()}
  for($i=$leases.Count-1;$i -ge 0;$i--){$leases[$i].Dispose()}
}
