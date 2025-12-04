# Windows 11 Context Menu Manager

A desktop application for managing Windows 11 context menu entries. Browse, enable, disable, backup, and restore context menu items without manually editing the registry.

## Features

- **Visual Interface**: Electron-based UI with live registry view
- **Safe Operations**: Uses the standard `LegacyDisable` flag - fully reversible
- **Flexible Filtering**: Filter by target (files, folders, background, drive), scope (user/machine), and search terms
- **Backup & Restore**: Save and restore context menu configurations
- **Dual Mode**: Both GUI application and PowerShell CLI available

## Installation

### Prerequisites
- Node.js 18 or later
- Windows 11

### Setup
```bash
npm install
```

## Usage

### GUI Application
```bash
npm start
```

**Administrator Rights**: Launch as Administrator to modify machine-wide (HKLM) registry entries. The app will display your permission status and still function in user mode for HKCU entries.

### PowerShell CLI

List all entries:
```powershell
.\ContextMenuManager.ps1
```

Interactive mode:
```powershell
.\ContextMenuManager.ps1 -Interactive
```

Disable specific entries:
```powershell
.\ContextMenuManager.ps1 -State Disable -Name "OneDrive"
```

Backup configuration:
```powershell
.\ContextMenuManager.ps1 -BackupPath .\ctx-backup.json
```

Restore from backup:
```powershell
.\ContextMenuManager.ps1 -RestorePath .\ctx-backup.json
```

#### PowerShell Parameters

- `-Target`: Filter by location (`Files`, `Folders`, `Background`, `Drive`, `All`)
- `-Scope`: Control scope (`CurrentUser`, `Machine`, `Both`)
- `-Filter`: Search by name or display text
- `-IncludeSystem`: Show system-level entries
- `-WhatIf`: Preview changes without applying them

## How It Works

The tool modifies the `LegacyDisable` registry value to control context menu visibility:
- **Disable**: Adds `LegacyDisable` value to the registry key
- **Enable**: Removes `LegacyDisable` value from the registry key

All changes are reversible and follow Windows standard practices.

## License

MIT
