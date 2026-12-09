# Adds a folder to the current user's PATH, or removes it with -Remove. Run by the installer
# (build/installer.nsh) for the folder that holds neely.cmd. The value is read and written
# unexpanded, so entries such as %USERPROFILE%\bin stay as they are.
param(
  [Parameter(Mandatory = $true)][string]$Dir,
  [switch]$Remove
)
$ErrorActionPreference = 'Stop'
$want = $Dir.TrimEnd('\')
$key = [Microsoft.Win32.Registry]::CurrentUser.OpenSubKey('Environment', $true)
try {
  $has = $key.GetValueNames() -contains 'Path'
  $current = if ($has) { [string]$key.GetValue('Path', '', 'DoNotExpandEnvironmentNames') } else { '' }
  $kind = if ($has) { $key.GetValueKind('Path') } else { [Microsoft.Win32.RegistryValueKind]::ExpandString }
  $parts = @($current -split ';' | Where-Object { $_ -ne '' })
  $others = @($parts | Where-Object { $_.TrimEnd('\') -ne $want })
  $next = if ($Remove) { $others } else { $others + $want }
  if (($next -join ';') -eq ($parts -join ';')) { return }
  $key.SetValue('Path', ($next -join ';'), $kind)
} finally {
  $key.Close()
}
# Tell running programs (Explorer, new terminals) that the environment changed.
[Environment]::SetEnvironmentVariable('NEELY_PATH_REFRESH', '1', 'User')
[Environment]::SetEnvironmentVariable('NEELY_PATH_REFRESH', $null, 'User')
