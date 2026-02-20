const { app, BrowserWindow, ipcMain, shell, Menu } = require('electron');
const path = require('path');
const fs = require('fs');

function getChatsPath() {
  return path.join(app.getPath('userData'), 'chats.json');
}

function readChats() {
  try {
    const data = fs.readFileSync(getChatsPath(), 'utf8');
    return JSON.parse(data);
  } catch {
    return [];
  }
}

function writeChats(chats) {
  fs.writeFileSync(getChatsPath(), JSON.stringify(chats, null, 2), 'utf8');
}

ipcMain.handle('chats:load-all', () => readChats());

ipcMain.handle('chats:save', (event, chat) => {
  const chats = readChats();
  const idx = chats.findIndex(c => c.id === chat.id);
  if (idx >= 0) {
    chats[idx] = chat;
  } else {
    chats.unshift(chat);
  }
  writeChats(chats);
});

ipcMain.handle('chats:delete', (event, id) => {
  const chats = readChats().filter(c => c.id !== id);
  writeChats(chats);
});

function createWindow() {
  const win = new BrowserWindow({
    width: 1200,
    height: 800,
    minWidth: 720,
    minHeight: 500,
    backgroundColor: '#0d1117',
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
    },
  });

  win.loadFile(path.join(__dirname, 'src', 'index.html'));

  win.once('ready-to-show', () => win.show());

  // Open external links in the system browser, not Electron
  win.webContents.setWindowOpenHandler(({ url }) => {
    shell.openExternal(url);
    return { action: 'deny' };
  });

  if (process.argv.includes('--dev')) {
    win.webContents.openDevTools();
  }
}

app.whenReady().then(() => {
  Menu.setApplicationMenu(null);
  createWindow();
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});

app.on('activate', () => {
  if (BrowserWindow.getAllWindows().length === 0) createWindow();
});
