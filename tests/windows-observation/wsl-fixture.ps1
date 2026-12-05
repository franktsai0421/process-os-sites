$ErrorActionPreference='Stop'
$dist='SyntheticReceiver'+[guid]::NewGuid().ToString('N')
$tar=Join-Path $env:RUNNER_TEMP 'receiver-tools/receiver-software.tar'
$install=Join-Path $env:SMOKE_ROOT 'isolated-linux'
foreach ($v in @(2,1)){
  & wsl.exe --import $dist $install $tar --version $v
  if($LASTEXITCODE -eq 0){break}
}
if($LASTEXITCODE){throw 'No available local WSL runtime'}
& wsl.exe -d $dist -u receiver --cd /home/receiver --exec /bin/sh -c 'id && stat -f /home/receiver && /usr/bin/node -e "console.log(process.platform,process.version,process.getuid())"'
if($LASTEXITCODE){throw 'POSIX receiver runtime unavailable'}
"SMOKE_DIST=$dist" | Out-File -FilePath $env:GITHUB_ENV -Append -Encoding utf8
