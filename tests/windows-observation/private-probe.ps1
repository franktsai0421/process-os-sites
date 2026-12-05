# Run only on a fresh, disposable local Windows VM. Never pass a user or Site path.
$ErrorActionPreference='Stop'
$root=Join-Path $env:RUNNER_TEMP ('process-synthetic-'+[guid]::NewGuid().ToString())
$null=New-Item -ItemType Directory -Path $root -ErrorAction Stop
if ((Get-Item -LiteralPath $root).Attributes -band [IO.FileAttributes]::ReparsePoint){ throw 'Fixture must use a regular local directory' }
$me=[Security.Principal.WindowsIdentity]::GetCurrent().User
$system=[Security.Principal.SecurityIdentifier]::new('S-1-5-18')
$acl=Get-Acl -LiteralPath $root
$acl.SetAccessRuleProtection($true,$false)
foreach($rule in @($acl.Access)) {$null=$acl.RemoveAccessRuleSpecific($rule)}
foreach($identity in @($me,$system)){
  $rule=[Security.AccessControl.FileSystemAccessRule]::new($identity,'FullControl','ContainerInherit,ObjectInherit','None','Allow')
  $acl.AddAccessRule($rule)
}
$acl.SetOwner($me)
Set-Acl -LiteralPath $root -AclObject $acl
function Confirm-Private([string]$Path){
  $a=Get-Acl -LiteralPath $Path
  $rules=@($a.GetAccessRules($true,$true,[Security.Principal.SecurityIdentifier]))
  if ($a.GetOwner([Security.Principal.SecurityIdentifier]).Value -ne $me.Value -or !$rules.Count) {throw 'Unexpected fixture owner or ACL'}
  foreach($r in $rules){if($r.AccessControlType -ne 'Allow' -or $r.IdentityReference.Value -notin @($me.Value,$system.Value)){throw 'Unexpected fixture trustee'}}
}
Confirm-Private $root
if (!(Get-Acl -LiteralPath $root).AreAccessRulesProtected){throw 'Root inherits grants'}
$paths=@('capture','output')
foreach($name in $paths){
  $p=Join-Path $root $name
  $null=New-Item -ItemType Directory -Path $p; Confirm-Private $p
}
"Root DACL protected; children restricted to test user and SYSTEM"
"SMOKE_ROOT=$root" | Out-File -FilePath $env:GITHUB_ENV -Append -Encoding utf8
