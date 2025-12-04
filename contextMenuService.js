const { spawn } = require('child_process');

const DEFAULT_FILTERS = {
  target: ['Files', 'Folders', 'Background', 'Drive', 'All'],
  scope: 'Both',
  filter: '',
  includeSystem: false
};

const POWERSHELL_HELPERS = `
function Test-IsAdmin {
    $identity = [Security.Principal.WindowsIdentity]::GetCurrent()
    $principal = New-Object Security.Principal.WindowsPrincipal($identity)
    return $principal.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
}

function Get-ContextMenuRoots {
    param(
        [ValidateSet('CurrentUser', 'Machine', 'Both')]
        [string]$Scope,
        [string[]]$Target
    )

    $includeAll = $Target -contains 'All'
    $targetFilter = if ($includeAll) { @('Files', 'Folders', 'Background', 'Drive', 'All') } else { $Target }
    $scopeFilter = if ($Scope -eq 'Both') { @('CurrentUser', 'Machine') } else { @($Scope) }

    $roots = @(
        @{ Scope = 'CurrentUser'; Target = 'Files';      Kind = 'Shell';   Path = 'HKCU:\\Software\\Classes\\*\\shell';                                   System = $false }
        @{ Scope = 'CurrentUser'; Target = 'Files';      Kind = 'ShellEx'; Path = 'HKCU:\\Software\\Classes\\*\\shellex\\ContextMenuHandlers';            System = $false }
        @{ Scope = 'CurrentUser'; Target = 'All';        Kind = 'ShellEx'; Path = 'HKCU:\\Software\\Classes\\AllFileSystemObjects\\ShellEx\\ContextMenuHandlers'; System = $false }
        @{ Scope = 'CurrentUser'; Target = 'Folders';    Kind = 'Shell';   Path = 'HKCU:\\Software\\Classes\\Directory\\shell';                          System = $false }
        @{ Scope = 'CurrentUser'; Target = 'Folders';    Kind = 'ShellEx'; Path = 'HKCU:\\Software\\Classes\\Directory\\shellex\\ContextMenuHandlers';    System = $false }
        @{ Scope = 'CurrentUser'; Target = 'Background'; Kind = 'Shell';   Path = 'HKCU:\\Software\\Classes\\Directory\\Background\\shell';              System = $false }
        @{ Scope = 'CurrentUser'; Target = 'Background'; Kind = 'ShellEx'; Path = 'HKCU:\\Software\\Classes\\Directory\\Background\\shellex\\ContextMenuHandlers'; System = $false }
        @{ Scope = 'CurrentUser'; Target = 'Drive';      Kind = 'Shell';   Path = 'HKCU:\\Software\\Classes\\Drive\\shell';                             System = $false }
        @{ Scope = 'CurrentUser'; Target = 'Drive';      Kind = 'ShellEx'; Path = 'HKCU:\\Software\\Classes\\Drive\\shellex\\ContextMenuHandlers';       System = $false }

        @{ Scope = 'Machine';     Target = 'Files';      Kind = 'Shell';   Path = 'HKLM:\\Software\\Classes\\*\\shell';                                  System = $true }
        @{ Scope = 'Machine';     Target = 'Files';      Kind = 'ShellEx'; Path = 'HKLM:\\Software\\Classes\\*\\shellex\\ContextMenuHandlers';            System = $true }
        @{ Scope = 'Machine';     Target = 'All';        Kind = 'ShellEx'; Path = 'HKLM:\\Software\\Classes\\AllFileSystemObjects\\ShellEx\\ContextMenuHandlers'; System = $true }
        @{ Scope = 'Machine';     Target = 'Folders';    Kind = 'Shell';   Path = 'HKLM:\\Software\\Classes\\Directory\\shell';                          System = $true }
        @{ Scope = 'Machine';     Target = 'Folders';    Kind = 'ShellEx'; Path = 'HKLM:\\Software\\Classes\\Directory\\shellex\\ContextMenuHandlers';    System = $true }
        @{ Scope = 'Machine';     Target = 'Background'; Kind = 'Shell';   Path = 'HKLM:\\Software\\Classes\\Directory\\Background\\shell';              System = $true }
        @{ Scope = 'Machine';     Target = 'Background'; Kind = 'ShellEx'; Path = 'HKLM:\\Software\\Classes\\Directory\\Background\\shellex\\ContextMenuHandlers'; System = $true }
        @{ Scope = 'Machine';     Target = 'Drive';      Kind = 'Shell';   Path = 'HKLM:\\Software\\Classes\\Drive\\shell';                             System = $true }
        @{ Scope = 'Machine';     Target = 'Drive';      Kind = 'ShellEx'; Path = 'HKLM:\\Software\\Classes\\Drive\\shellex\\ContextMenuHandlers';       System = $true }
    )

    $roots | Where-Object { $scopeFilter -contains $_.Scope -and ($targetFilter -contains $_.Target) }
}

function Get-ContextMenuEntries {
    [CmdletBinding()]
    param(
        [string[]]$Target,
        [string]$Scope,
        [string]$Filter,
        [switch]$IncludeSystem
    )

    $roots = Get-ContextMenuRoots -Scope $Scope -Target $Target
    $entries = foreach ($root in $roots) {
        if (-not (Test-Path -LiteralPath $root.Path)) {
            continue
        }

        foreach ($key in Get-ChildItem -LiteralPath $root.Path -ErrorAction SilentlyContinue) {
            $properties = $key.Property
            $values = @{}
            foreach ($prop in $properties) {
                $values[$prop] = $key.GetValue($prop)
            }

            $displayName = $values['MUIVerb']
            if (-not $displayName) { $displayName = $values[''] }
            if (-not $displayName) { $displayName = $key.PSChildName }

            $disabled = $properties -contains 'LegacyDisable'
            [pscustomobject]@{
                Name            = $key.PSChildName
                DisplayName     = $displayName
                Target          = $root.Target
                Scope           = $root.Scope
                Kind            = if ($root.Kind -eq 'ShellEx') { 'Handler' } else { 'Verb' }
                RegistryPath    = $key.PSPath
                RegistryDisplay = $key.Name
                Disabled        = $disabled
                System          = $root.System
            }
        }
    }

    if (-not $IncludeSystem) {
        $entries = $entries | Where-Object { -not $_.System }
    }

    if ($Filter) {
        $entries = $entries | Where-Object { $_.Name -like "*$Filter*" -or $_.DisplayName -like "*$Filter*" }
    }

    $entries | Sort-Object Target, Kind, Scope, DisplayName
}
`;

function encodeScript(script) {
  return Buffer.from(script, 'utf16le').toString('base64');
}

function runPowerShell(script, timeoutMs = 45000) {
  return new Promise((resolve, reject) => {
    const encoded = encodeScript(script);
    const child = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', encoded], {
      windowsHide: true
    });

    let stdout = '';
    let stderr = '';
    let settled = false;
    let timedOut = false;

    const timer = setTimeout(() => {
      timedOut = true;
      child.kill();
    }, timeoutMs);

    child.stdout.on('data', (data) => {
      stdout += data.toString();
    });

    child.stderr.on('data', (data) => {
      stderr += data.toString();
    });

    child.on('error', (err) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      reject(err);
    });

    child.on('close', (code) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);

      if (timedOut) {
        return reject(new Error(`PowerShell timed out after ${timeoutMs}ms`));
      }

      if (code !== 0) {
        return reject(new Error(stderr.trim() || `PowerShell exited with code ${code}`));
      }

      // PowerShell sometimes writes warnings to stderr even on success.
      if (stderr.trim()) {
        console.warn('[powershell warning]', stderr.trim());
      }

      resolve(stdout.trim());
    });
  });
}

function normalizeFilters(filters = {}) {
  const target = Array.isArray(filters.target) && filters.target.length
    ? Array.from(new Set(filters.target))
    : DEFAULT_FILTERS.target;

  return {
    target,
    scope: filters.scope || DEFAULT_FILTERS.scope,
    filter: filters.filter || '',
    includeSystem: Boolean(filters.includeSystem)
  };
}

async function listEntries(filters = {}) {
  const normalized = normalizeFilters(filters);
  const payloadJson = JSON.stringify(normalized);

  const script = `
$ErrorActionPreference = 'Stop'
${POWERSHELL_HELPERS}
$payload = ConvertFrom-Json @'
${payloadJson}
'@
$entries = Get-ContextMenuEntries -Target $payload.target -Scope $payload.scope -Filter $payload.filter -IncludeSystem:$($payload.includeSystem)
[pscustomobject]@{
    IsAdmin = (Test-IsAdmin)
    Entries = $entries
} | ConvertTo-Json -Depth 6
`;

  const raw = await runPowerShell(script);
  const parsed = JSON.parse(raw || '{}');

  return {
    entries: parsed.Entries || [],
    isAdmin: Boolean(parsed.IsAdmin)
  };
}

async function updateEntries(payload = {}) {
  const paths = Array.isArray(payload.paths) ? Array.from(new Set(payload.paths.filter(Boolean))) : [];
  const enable = Boolean(payload.enable);
  const payloadJson = JSON.stringify({ Paths: paths, Enable: enable });

  const script = `
$ErrorActionPreference = 'Stop'
${POWERSHELL_HELPERS}
$payload = ConvertFrom-Json @'
${payloadJson}
'@
$paths = @($payload.Paths)
$enable = [bool]$payload.Enable
$admin = Test-IsAdmin

$results = foreach ($p in $paths) {
    if (-not (Test-Path -LiteralPath $p)) {
        [pscustomobject]@{ Path = $p; Status = 'missing'; Message = 'Registry path not found.'; Disabled = $null }
        continue
    }

    try {
        if ($enable) {
            Remove-ItemProperty -Path $p -Name 'LegacyDisable' -ErrorAction SilentlyContinue
        }
        else {
            New-ItemProperty -Path $p -Name 'LegacyDisable' -PropertyType String -Value '' -Force -ErrorAction Stop | Out-Null
        }

        [pscustomobject]@{
            Path     = $p
            Status   = 'ok'
            Message  = if ($enable) { 'Enabled' } else { 'Disabled' }
            Disabled = -not $enable
        }
    }
    catch {
        [pscustomobject]@{ Path = $p; Status = 'error'; Message = $_.Exception.Message; Disabled = $null }
    }
}

[pscustomobject]@{
    IsAdmin = $admin
    Results = $results
} | ConvertTo-Json -Depth 5
`;

  const raw = await runPowerShell(script);
  const parsed = JSON.parse(raw || '{}');

  return {
    isAdmin: Boolean(parsed.IsAdmin),
    results: parsed.Results || []
  };
}

async function createBackup(options = {}) {
  if (!options.path) {
    throw new Error('A path is required for backup.');
  }

  const normalized = normalizeFilters(options);
  const payloadJson = JSON.stringify({
    Path: options.path,
    Target: normalized.target,
    Scope: normalized.scope,
    Filter: normalized.filter,
    IncludeSystem: normalized.includeSystem
  });

  const script = `
$ErrorActionPreference = 'Stop'
${POWERSHELL_HELPERS}
$payload = ConvertFrom-Json @'
${payloadJson}
'@
$entries = Get-ContextMenuEntries -Target $payload.Target -Scope $payload.Scope -Filter $payload.Filter -IncludeSystem:$($payload.IncludeSystem)
$json = $entries | ConvertTo-Json -Depth 6
Set-Content -Path $payload.Path -Value $json -Encoding UTF8
[pscustomobject]@{
    IsAdmin = (Test-IsAdmin)
    Path    = $payload.Path
    Count   = $entries.Count
} | ConvertTo-Json -Depth 4
`;

  const raw = await runPowerShell(script);
  const parsed = JSON.parse(raw || '{}');

  return {
    path: parsed.Path || options.path,
    count: parsed.Count || 0,
    isAdmin: Boolean(parsed.IsAdmin)
  };
}

async function restoreBackup(options = {}) {
  if (!options.path) {
    throw new Error('A path is required to restore.');
  }

  const payloadJson = JSON.stringify({ Path: options.path });

  const script = `
$ErrorActionPreference = 'Stop'
${POWERSHELL_HELPERS}
$payload = ConvertFrom-Json @'
${payloadJson}
'@

if (-not (Test-Path -Path $payload.Path)) {
    throw "Backup file not found: $($payload.Path)"
}

$content = Get-Content -Path $payload.Path -Raw | ConvertFrom-Json
$admin = Test-IsAdmin

$results = foreach ($entry in $content) {
    if (-not $entry.RegistryPath) {
        continue
    }

    if (-not (Test-Path -LiteralPath $entry.RegistryPath)) {
        [pscustomobject]@{
            Path        = $entry.RegistryPath
            DisplayName = $entry.DisplayName
            Status      = 'missing'
            Disabled    = $entry.Disabled
            Message     = 'Registry path missing.'
        }
        continue
    }

    try {
        if ($entry.Disabled) {
            New-ItemProperty -Path $entry.RegistryPath -Name 'LegacyDisable' -PropertyType String -Value '' -Force -ErrorAction Stop | Out-Null
        }
        else {
            Remove-ItemProperty -Path $entry.RegistryPath -Name 'LegacyDisable' -ErrorAction SilentlyContinue
        }

        [pscustomobject]@{
            Path        = $entry.RegistryPath
            DisplayName = $entry.DisplayName
            Status      = 'ok'
            Disabled    = $entry.Disabled
        }
    }
    catch {
        [pscustomobject]@{
            Path        = $entry.RegistryPath
            DisplayName = $entry.DisplayName
            Status      = 'error'
            Disabled    = $entry.Disabled
            Message     = $_.Exception.Message
        }
    }
}

[pscustomobject]@{
    Restored = $results
    Count    = $content.Count
    IsAdmin  = $admin
} | ConvertTo-Json -Depth 5
`;

  const raw = await runPowerShell(script);
  const parsed = JSON.parse(raw || '{}');

  return {
    restored: parsed.Restored || [],
    count: parsed.Count || 0,
    isAdmin: Boolean(parsed.IsAdmin)
  };
}

module.exports = {
  listEntries,
  updateEntries,
  createBackup,
  restoreBackup
};
