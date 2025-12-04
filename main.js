const { app, BrowserWindow, ipcMain, dialog } = require('electron');
const path = require('path');
const {
  listEntries,
  updateEntries,
  createBackup,
  restoreBackup
} = require('./contextMenuService');

let mainWindow;

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1200,
    height: 780,
    minWidth: 900,
    minHeight: 640,
    backgroundColor: '#0b1221',
    title: 'Windows 11 Context Menu Manager',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false
    }
  });

  mainWindow.loadFile(path.join(__dirname, 'renderer', 'index.html'));
}

app.whenReady().then(() => {
  createWindow();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createWindow();
    }
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});

ipcMain.handle('ctx:list', async (_event, filters) => {
  return listEntries(filters);
});

ipcMain.handle('ctx:update', async (_event, payload) => {
  return updateEntries(payload);
});

ipcMain.handle('ctx:backup', async (_event, payload) => {
  const file = await dialog.showSaveDialog({
    title: 'Save context menu backup',
    defaultPath: path.join(app.getPath('documents'), 'ctx-backup.json'),
    filters: [{ name: 'JSON', extensions: ['json'] }]
  });

  if (file.canceled || !file.filePath) {
    return { canceled: true };
  }

  return createBackup({
    ...payload,
    path: file.filePath
  });
});

ipcMain.handle('ctx:restore', async () => {
  const file = await dialog.showOpenDialog({
    title: 'Restore from backup',
    properties: ['openFile'],
    filters: [{ name: 'JSON', extensions: ['json'] }]
  });

  if (file.canceled || !file.filePaths || file.filePaths.length === 0) {
    return { canceled: true };
  }

  return restoreBackup({ path: file.filePaths[0] });
});
