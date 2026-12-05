$ErrorActionPreference='Stop'
$dist='SyntheticReceiver'+[guid]::NewGuid().ToString('N')
$tar=Join-Path $env:RUNNER_TEMP 'receiver-tools/receiver-software.tar'
$install=Join-Path $env:SMOKE_ROOT 'isolated-linux'
$null=New-Item -ItemType Directory -Path $install
Write-Output 'Importing disposable software-only WSL2 image'
& wsl.exe --import $dist $install $tar --version 2
if($LASTEXITCODE){throw 'Local WSL2 unavailable'}
Write-Output 'Checking disposable Linux user and filesystem'
& wsl.exe -d $dist -u receiver --cd /home/receiver --exec /bin/sh -c 'id && stat -f /home/receiver && /usr/bin/node -e "console.log(process.platform,process.version,process.getuid())"'
if($LASTEXITCODE){throw 'POSIX receiver runtime unavailable'}
# Release the hypervisor's backing-file handle before initializing the ACL
# of this newly imported test disk. Never stop another distribution.
Write-Output 'Stopping only the newly imported test distro before setting its private ACL'
& wsl.exe --terminate $dist
if($LASTEXITCODE){throw 'Test distribution setup failed'}
# Only for these freshly created, empty CI facilities. The product rejects
# unsuitable ACLs and never repairs the operator's files or distribution.
$me=[Security.Principal.WindowsIdentity]::GetCurrent().User
foreach($p in @($install,(Join-Path $install 'ext4.vhdx'))){
  $acl=Get-Acl -LiteralPath $p
  $acl.SetAccessRuleProtection($true,$false)
  foreach($rule in @($acl.Access)){$acl.RemoveAccessRuleSpecific($rule)}
  $inherit=if((Get-Item -LiteralPath $p).PSIsContainer){'ContainerInherit,ObjectInherit'}else{'None'}
  foreach($sid in @($me,[Security.Principal.SecurityIdentifier]::new('S-1-5-18'))){
    $acl.AddAccessRule([Security.AccessControl.FileSystemAccessRule]::new($sid,'FullControl',$inherit,'None','Allow'))
  }
  $acl.SetOwner($me);Set-Acl -LiteralPath $p -AclObject $acl
}
"SMOKE_DIST=$dist" | Out-File -FilePath $env:GITHUB_ENV -Append -Encoding utf8
