$ErrorActionPreference='Stop'
$program='7'*40
$dir=Join-Path $env:SMOKE_ROOT 'capture'
$all=@(Get-ChildItem -LiteralPath $dir -Filter '*.capture' -File)
if($all.Count -ne 1){throw 'One physically landed synthetic file required'}
$cap=$all[0].FullName
$hash=(Get-FileHash -LiteralPath $cap -Algorithm SHA256).Hash.ToLowerInvariant()
if($hash -cne '8c55d5940fbd1aad06af56c9f8753407337c34a939fe71373498de55b36a8f62'){throw 'Wrong synthetic bytes'}
$me=[Security.Principal.WindowsIdentity]::GetCurrent().User
function TestOwner([string]$File){
  $acl=Get-Acl -LiteralPath $File
  if($acl.GetOwner([Security.Principal.SecurityIdentifier]).Value -ne $me.Value){
    Write-Output 'Synthetic fixture owner normalization required by elevated CI account'
    $acl.SetOwner($me);Set-Acl -LiteralPath $File -AclObject $acl
  }
}
TestOwner $cap
$cmd=Resolve-Path 'scripts/offline-windows/Receive-PrivateCapture.ps1'
$args0=@{Capture=$cap;ExpectedSHA256=$hash;Distribution=$env:SMOKE_DIST;DistributionDirectory=(Join-Path $env:SMOKE_ROOT 'isolated-linux');LinuxUser='receiver';PrivateDirectory='/home/receiver';Job='verified';Project='appgprj_synthetic_windows';Origin='https://windows.synthetic.invalid';Program=$program;Destination='private-offline-synthetic'}
$r=& $cmd @args0
if($r.fileSHA256 -cne '67b424835b197d1e9b7d1dc828adc5f31d054a33c4e77fda614f67076c031642' -or $r.fileBytes -ne 2530){throw 'Different V2 from physical input'}
$r | ConvertTo-Json -Compress
function Reject([hashtable]$patch,[string]$expected){
  $a=$args0.Clone();foreach($k in $patch.Keys){$a[$k]=$patch[$k]}
  try {$null=& $cmd @a} catch {
    if($_.Exception.ToString() -notmatch $expected){throw}
    Write-Output ('Rejected '+$expected);return
  }
  throw ('Unexpected acceptance: '+$expected)
}
Reject @{} 'EEXIST'
Reject @{ExpectedSHA256=('0'*64);Job='wrong-hash'} 'HANDOFF_CAPTURE_HASH'
Reject @{Capture=($cap+':other');Job='stream'} 'HANDOFF_LOCAL_PATH'
$junction=Join-Path $env:SMOKE_ROOT 'junction'
$null=New-Item -ItemType Junction -Path $junction -Target $dir
Reject @{Capture=(Join-Path $junction $all[0].Name);Job='junction'} 'HANDOFF_REPARSE_OR_TYPE|HANDOFF_OPEN_REFUSED'
$hard=Join-Path $dir 'alias.capture'
$null=New-Item -ItemType HardLink -Path $hard -Target $cap
Reject @{Job='hardlink'} 'HANDOFF_MULTIPLE_LINKS'
Remove-Item -LiteralPath $hard
$aprivate=Get-Acl -LiteralPath $dir
$shared=Get-Acl -LiteralPath $dir
$shared.AddAccessRule([Security.AccessControl.FileSystemAccessRule]::new([Security.Principal.SecurityIdentifier]::new('S-1-1-0'),'Read','Allow'))
try {
  Set-Acl -LiteralPath $dir -AclObject $shared
  Reject @{Job='shared-source'} 'HANDOFF_DACL'
}finally{Set-Acl -LiteralPath $dir -AclObject $aprivate}
$pin=[PrivateNtfs]::Open($cap,$false,$true)
try{
  $blocked=$false;try{$writer=[IO.File]::OpenWrite($cap);$writer.Dispose()}catch [IO.IOException]{$blocked=$true}
  if(!$blocked){throw 'Concurrent write succeeded'}
  $blocked=$false;try{[IO.File]::Move($cap,$cap+'.swapped')}catch [IO.IOException]{$blocked=$true}
  if(!$blocked){throw 'Concurrent source swap succeeded'}
  Write-Output 'Pinned Windows source refused replacement and writing'
}finally{$pin.Dispose()}
& wsl.exe -d $env:SMOKE_DIST -u receiver --cd / --exec /bin/sh -c 'mkdir -m 0755 /home/receiver/shared && ln -s /home/receiver /home/receiver/alias'
if($LASTEXITCODE){throw 'Negative fixture setup failed'}
Reject @{PrivateDirectory='/home/receiver/shared';Job='shared-dest'} 'HANDOFF_PRIVATE_DIRECTORY'
Reject @{PrivateDirectory='/home/receiver/alias';Job='linked-dest'} 'ENOTDIR|ELOOP'
$bad=Join-Path $dir 'bad.capture'
$raw=[IO.File]::ReadAllBytes($cap);[IO.File]::WriteAllBytes($bad,$raw[0..($raw.Length-5)])
TestOwner $bad
Reject @{Capture=$bad;ExpectedSHA256=(Get-FileHash $bad).Hash.ToLowerInvariant();Job='truncated'} 'OBS_INCOMPLETE'
& wsl.exe -d $env:SMOKE_DIST -u receiver --cd / --exec /bin/sh -c 'test ! -e /home/receiver/truncated/input.capture && test ! -e /home/receiver/truncated/verified'
if($LASTEXITCODE){throw 'Failure cleanup failed'}
# Hand only the exact synthetic V2 back to a brand-new private file on this VM.
# stdout is consumed as a binary stream; no capture or archive enters CI logs/artifacts.
function RestoreSynthetic($r,[string]$jobName){
$start=[Diagnostics.ProcessStartInfo]::new()
$start.FileName=Join-Path ([Environment]::SystemDirectory) 'wsl.exe'
$start.UseShellExecute=$false;$start.RedirectStandardOutput=$true
foreach($arg in @('-d',$env:SMOKE_DIST,'-u','receiver','--cd','/','--exec','/bin/cat',('/home/receiver/'+$jobName+'/verified/'+$r.id+'/observed.backup'))){$start.ArgumentList.Add($arg)}
$output=Join-Path $env:SMOKE_ROOT ($jobName+'-roundtrip.backup')
$file=[IO.File]::Open($output,'CreateNew','Write','None')
try{
  $proc=[Diagnostics.Process]::Start($start)
  try{$proc.StandardOutput.BaseStream.CopyTo($file);$proc.WaitForExit();if($proc.ExitCode){throw 'Readback failed'}}finally{$proc.Dispose()}
}finally{$file.Dispose()}
if((Get-FileHash -LiteralPath $output).Hash.ToLowerInvariant() -cne $r.fileSHA256){throw 'Readback hash mismatch'}
node tests/windows-observation/restore-smoke.mjs "$output"
if($LASTEXITCODE){throw 'Isolated Windows workerd restore failed'}

}
RestoreSynthetic $r 'verified'
if($env:SMOKE_CHANNEL_SIZE -eq 'large'){
  node tests/windows-observation/large-handoff.mjs
  if($LASTEXITCODE){throw 'Synthetic large capture generation failed'}
  $large=Join-Path $env:SMOKE_ROOT 'large.capture';TestOwner $large
  $params=$args0.Clone()
  $params.Capture=$large;$params.Job='large';$params.ExpectedSHA256=(Get-FileHash -LiteralPath $large).Hash.ToLowerInvariant()
  if($params.ExpectedSHA256 -cne '34dd90b2cabb52a07a53c7c1433b752ea80fa3b42064091993a89b66abb6531c'){throw 'Synthetic large fixture hash changed'}
  $before=[Diagnostics.Stopwatch]::StartNew()
  $big=& $cmd @params
  if($big.fileBytes -ne 141561450 -or $big.fileSHA256 -cne 'fd218cd1ac92d8714b051da8b854378ee7847e3654afb757a6ff2e48962a9903'){throw 'Large V2 mismatch'}
  $big | ConvertTo-Json -Compress
  Write-Output ('Large local handoff and V2 verification ms: '+$before.ElapsedMilliseconds)
  RestoreSynthetic $big 'large'
}
