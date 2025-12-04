<#
.SYNOPSIS
    Manage Windows 11 context menu entries without digging through the registry.
.DESCRIPTION
    Lists context menu verbs and shell extensions, lets you enable/disable them, and can back up or restore their enabled state.
    Changes use the standard "LegacyDisable" flag so you can undo them at any time.
.EXAMPLE
    .\ContextMenuManager.ps1 -List
    Lists all known context menu entries.
.EXAMPLE
    .\ContextMenuManager.ps1 -State Disable -Name "OneDrive"
    Disables menu items whose name or display name contains "OneDrive".
.EXAMPLE
    .\ContextMenuManager.ps1 -BackupPath .\ctx-backup.json
    Saves the current enable/disable state to a JSON backup.
.EXAMPLE
    .\ContextMenuManager.ps1 -RestorePath .\ctx-backup.json
    Restores enable/disable state from a prior backup.
#>
[CmdletBinding(DefaultParameterSetName = 'List', SupportsShouldProcess = $true)]
param(
    [Parameter(ParameterSetName = 'List')]
    [switch]$List,

    [Parameter(ParameterSetName = 'Interactive')]
    [switch]$Interactive,

    [Parameter(ParameterSetName = 'Toggle', Mandatory = $true)]
    [ValidateSet('Enable', 'Disable')]
    [string]$State,

    [Parameter(ParameterSetName = 'Toggle', Mandatory = $true)]
    [string]$Name,

    [Parameter(ParameterSetName = 'Backup', Mandatory = $true)]
    [string]$BackupPath,

    [Parameter(ParameterSetName = 'Restore', Mandatory = $true)]
    [string]$RestorePath,

    [ValidateSet('Files', 'Folders', 'Background', 'Drive', 'All')]
    [string[]]$Target = @('Files', 'Folders', 'Background', 'Drive', 'All'),

    [ValidateSet('CurrentUser', 'Machine', 'Both')]
    [string]$Scope = 'Both',

    [string]$Filter,

    [switch]$IncludeSystem
)

if (-not ($List -or $Interactive -or $PSCmdlet.ParameterSetName -eq 'Toggle' -or $BackupPath -or $RestorePath)) {
    $List = $true
}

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
        @{ Scope = 'CurrentUser'; Target = 'Files';      Kind = 'Shell';   Path = 'HKCU:\Software\Classes\*\shell';                                   System = $false }
        @{ Scope = 'CurrentUser'; Target = 'Files';      Kind = 'ShellEx'; Path = 'HKCU:\Software\Classes\*\shellex\ContextMenuHandlers';            System = $false }
        @{ Scope = 'CurrentUser'; Target = 'All';        Kind = 'ShellEx'; Path = 'HKCU:\Software\Classes\AllFileSystemObjects\ShellEx\ContextMenuHandlers'; System = $false }
        @{ Scope = 'CurrentUser'; Target = 'Folders';    Kind = 'Shell';   Path = 'HKCU:\Software\Classes\Directory\shell';                          System = $false }
        @{ Scope = 'CurrentUser'; Target = 'Folders';    Kind = 'ShellEx'; Path = 'HKCU:\Software\Classes\Directory\shellex\ContextMenuHandlers';    System = $false }
        @{ Scope = 'CurrentUser'; Target = 'Background'; Kind = 'Shell';   Path = 'HKCU:\Software\Classes\Directory\Background\shell';              System = $false }
        @{ Scope = 'CurrentUser'; Target = 'Background'; Kind = 'ShellEx'; Path = 'HKCU:\Software\Classes\Directory\Background\shellex\ContextMenuHandlers'; System = $false }
        @{ Scope = 'CurrentUser'; Target = 'Drive';      Kind = 'Shell';   Path = 'HKCU:\Software\Classes\Drive\shell';                             System = $false }
        @{ Scope = 'CurrentUser'; Target = 'Drive';      Kind = 'ShellEx'; Path = 'HKCU:\Software\Classes\Drive\shellex\ContextMenuHandlers';       System = $false }

        @{ Scope = 'Machine';     Target = 'Files';      Kind = 'Shell';   Path = 'HKLM:\Software\Classes\*\shell';                                  System = $true }
        @{ Scope = 'Machine';     Target = 'Files';      Kind = 'ShellEx'; Path = 'HKLM:\Software\Classes\*\shellex\ContextMenuHandlers';            System = $true }
        @{ Scope = 'Machine';     Target = 'All';        Kind = 'ShellEx'; Path = 'HKLM:\Software\Classes\AllFileSystemObjects\ShellEx\ContextMenuHandlers'; System = $true }
        @{ Scope = 'Machine';     Target = 'Folders';    Kind = 'Shell';   Path = 'HKLM:\Software\Classes\Directory\shell';                          System = $true }
        @{ Scope = 'Machine';     Target = 'Folders';    Kind = 'ShellEx'; Path = 'HKLM:\Software\Classes\Directory\shellex\ContextMenuHandlers';    System = $true }
        @{ Scope = 'Machine';     Target = 'Background'; Kind = 'Shell';   Path = 'HKLM:\Software\Classes\Directory\Background\shell';              System = $true }
        @{ Scope = 'Machine';     Target = 'Background'; Kind = 'ShellEx'; Path = 'HKLM:\Software\Classes\Directory\Background\shellex\ContextMenuHandlers'; System = $true }
        @{ Scope = 'Machine';     Target = 'Drive';      Kind = 'Shell';   Path = 'HKLM:\Software\Classes\Drive\shell';                             System = $true }
        @{ Scope = 'Machine';     Target = 'Drive';      Kind = 'ShellEx'; Path = 'HKLM:\Software\Classes\Drive\shellex\ContextMenuHandlers';       System = $true }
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
        if (-not (Test-Path -Path $root.Path)) {
            continue
        }

        foreach ($key in Get-ChildItem -Path $root.Path -ErrorAction SilentlyContinue) {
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

function Set-ContextMenuEntryState {
    [CmdletBinding(SupportsShouldProcess = $true)]
    param(
        [Parameter(Mandatory = $true)][ValidateSet('Enable', 'Disable')][string]$State,
        [Parameter(Mandatory = $true)][array]$Entries
    )

    $disabling = $State -eq 'Disable'
    foreach ($entry in $Entries) {
        $action = if ($disabling) { 'Disable' } else { 'Enable' }
        if ($PSCmdlet.ShouldProcess($entry.RegistryDisplay, "$action context menu '$($entry.DisplayName)'")) {
            if ($disabling) {
                New-ItemProperty -Path $entry.RegistryPath -Name 'LegacyDisable' -PropertyType String -Value '' -Force -ErrorAction Stop | Out-Null
            }
            else {
                Remove-ItemProperty -Path $entry.RegistryPath -Name 'LegacyDisable' -ErrorAction SilentlyContinue
            }
        }
    }
}

function Export-ContextMenuBackup {
    [CmdletBinding()]
    param(
        [Parameter(Mandatory = $true)][string]$Path,
        [Parameter(Mandatory = $true)][array]$Entries
    )

    $data = $Entries | Select-Object Name, DisplayName, Target, Scope, Kind, RegistryPath, RegistryDisplay, Disabled, System
    $json = $data | ConvertTo-Json -Depth 4
    Set-Content -Path $Path -Value $json -Encoding UTF8
}

function Restore-ContextMenuBackup {
    [CmdletBinding(SupportsShouldProcess = $true)]
    param(
        [Parameter(Mandatory = $true)][string]$Path
    )

    if (-not (Test-Path -Path $Path)) {
        throw "Backup file not found: $Path"
    }

    $content = Get-Content -Path $Path -Raw | ConvertFrom-Json
    foreach ($entry in $content) {
        $desiredState = if ($entry.Disabled) { 'Disable' } else { 'Enable' }
        if ($PSCmdlet.ShouldProcess($entry.RegistryDisplay, "Restore state: $desiredState")) {
            if ($entry.Disabled) {
                New-ItemProperty -Path $entry.RegistryPath -Name 'LegacyDisable' -PropertyType String -Value '' -Force -ErrorAction SilentlyContinue | Out-Null
            }
            else {
                Remove-ItemProperty -Path $entry.RegistryPath -Name 'LegacyDisable' -ErrorAction SilentlyContinue
            }
        }
    }
}

function Invoke-ContextMenuInteractive {
    param(
        [array]$Entries
    )

    $ordered = $Entries | Sort-Object Target, Scope, Kind, DisplayName
    $index = 1
    Write-Host "Context menu entries (D = disabled):"
    foreach ($entry in $ordered) {
        $state = if ($entry.Disabled) { 'D' } else { ' ' }
        Write-Host ("{0,3}. [{1}] {2} | {3} | {4} | {5}" -f $index, $state, $entry.DisplayName, $entry.Kind, $entry.Target, $entry.Scope)
        $index++
    }

    $input = Read-Host "Enter comma-separated numbers to toggle, or press Enter to cancel"
    if ([string]::IsNullOrWhiteSpace($input)) {
        return
    }

    $numbers = $input -split ',' | ForEach-Object { $_.Trim() } | Where-Object { $_ -match '^\d+$' } | ForEach-Object { [int]$_ }
    $selected = for ($i = 0; $i -lt $ordered.Count; $i++) {
        if ($numbers -contains ($i + 1)) { $ordered[$i] }
    }

    if (-not $selected) {
        Write-Warning "No valid selections."
        return
    }

    $mode = Read-Host "Type E to enable or D to disable the selected items"
    if ($mode -notin @('E', 'e', 'D', 'd')) {
        Write-Warning "Cancelled."
        return
    }

    $state = if ($mode -in @('D', 'd')) { 'Disable' } else { 'Enable' }
    Set-ContextMenuEntryState -State $state -Entries $selected
}

# Main flow
$entries = Get-ContextMenuEntries -Target $Target -Scope $Scope -Filter $Filter -IncludeSystem:$IncludeSystem

if ($List) {
    $entries | Select-Object DisplayName, Kind, Target, Scope, Disabled, RegistryDisplay | Format-Table -AutoSize
}
elseif ($Interactive) {
    Invoke-ContextMenuInteractive -Entries $entries
}
elseif ($PSCmdlet.ParameterSetName -eq 'Toggle') {
    $matching = $entries | Where-Object { $_.Name -like "*$Name*" -or $_.DisplayName -like "*$Name*" }
    if (-not $matching) {
        Write-Warning "No entries matched '$Name'. Try adjusting -Target or -Scope."
    }
    else {
        if ($State -eq 'Disable' -and $matching | Where-Object { $_.System } | Where-Object { $Scope -eq 'Machine' -or $Scope -eq 'Both' }) {
            if (-not (Test-IsAdmin)) {
                Write-Warning "Machine-wide entries usually require Administrator rights."
            }
        }
        Set-ContextMenuEntryState -State $State -Entries $matching
    }
}
elseif ($BackupPath) {
    Export-ContextMenuBackup -Path $BackupPath -Entries $entries
    Write-Host "Backup saved to $BackupPath"
}
elseif ($RestorePath) {
    Restore-ContextMenuBackup -Path $RestorePath
}
