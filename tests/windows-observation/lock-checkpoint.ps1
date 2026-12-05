$ErrorActionPreference='Stop'
$base=Join-Path $env:SMOKE_ROOT 'capture'
$jobs=@(Get-ChildItem -LiteralPath $base -Directory -Force -Filter '.process-observation-*')
if($jobs.Count -ne 1 -or $jobs[0].Attributes -band [IO.FileAttributes]::ReparsePoint){throw 'Expected one synthetic job directory'}
$file=Join-Path $jobs[0].FullName 'checkpoint'
if((Get-Content -Raw -LiteralPath $file | ConvertFrom-Json).id -ne '20261205000000000000000000000001'){throw 'Unexpected job'}
$handle=[IO.File]::Open($file,'Open','Read','Read')
try{
  $blocked=$false
  try { $other=[IO.File]::Open($file,'Open','Write','ReadWrite');$other.Dispose() } catch [IO.IOException] {$blocked=$true}
  if(!$blocked){throw 'Windows sharing lock did not stop a write'}
  [Console]::Out.WriteLine('SYNTHETIC_CHECKPOINT_READ_ONLY');[Console]::Out.Flush()
  $null=[Console]::In.ReadLine()
}finally{$handle.Dispose()}
