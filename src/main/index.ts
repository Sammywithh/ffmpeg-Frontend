import path from 'node:path';
import { app, BrowserWindow, Menu, nativeTheme, protocol } from 'electron';
import { createEngineStatusGetter, registerIpcHandlers } from './ipc';
import { JobRunner } from './job-runner';
import { MediaRegistry, createMediaResponse } from './media-protocol';
import { SettingsStore } from './settings-store';

protocol.registerSchemesAsPrivileged([
  {
    scheme: 'media',
    privileges: {
      standard: true,
      secure: true,
      supportFetchAPI: true,
      stream: true
    }
  }
]);

let mainWindow: BrowserWindow | null = null;
let jobRunner: JobRunner | null = null;

function getWindowBackground(): string {
  return nativeTheme.shouldUseDarkColors ? '#141416' : '#f3f3f1';
}

function createApplicationMenu(): void {
  const isMac = process.platform === 'darwin';
  const template: Electron.MenuItemConstructorOptions[] = [
    ...(isMac
      ? [
          {
            label: app.name,
            submenu: [
              { role: 'about' as const },
              { type: 'separator' as const },
              { role: 'hide' as const },
              { role: 'hideOthers' as const },
              { role: 'unhide' as const },
              { type: 'separator' as const },
              { role: 'quit' as const }
            ]
          }
        ]
      : []),
    {
      label: 'File',
      submenu: [isMac ? { role: 'close' as const } : { role: 'quit' as const }]
    },
    {
      label: 'Edit',
      submenu: [
        { role: 'undo' as const },
        { role: 'redo' as const },
        { type: 'separator' as const },
        { role: 'cut' as const },
        { role: 'copy' as const },
        { role: 'paste' as const },
        { role: 'selectAll' as const }
      ]
    },
    {
      label: 'View',
      submenu: [
        { role: 'reload' as const },
        { role: 'forceReload' as const },
        { role: 'toggleDevTools' as const },
        { type: 'separator' as const },
        { role: 'resetZoom' as const },
        { role: 'zoomIn' as const },
        { role: 'zoomOut' as const },
        { type: 'separator' as const },
        { role: 'togglefullscreen' as const }
      ]
    }
  ];

  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

function createMainWindow(): BrowserWindow {
  const win = new BrowserWindow({
    width: 1320,
    height: 840,
    minWidth: 1020,
    minHeight: 680,
    show: false,
    title: 'FFmpeg Workbench',
    backgroundColor: getWindowBackground(),
    webPreferences: {
      preload: path.join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true,
      spellcheck: false
    }
  });

  win.once('ready-to-show', () => {
    win.show();
  });

  // Block untrusted external window creation and navigation away from the app bundle.
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', (event, targetUrl) => {
    const devServerUrl = process.env['ELECTRON_RENDERER_URL'];
    if (devServerUrl && targetUrl.startsWith(devServerUrl)) {
      return;
    }
    if (targetUrl.startsWith('file://')) {
      return;
    }
    event.preventDefault();
  });

  const rendererUrl = process.env['ELECTRON_RENDERER_URL'];
  if (rendererUrl) {
    void win.loadURL(rendererUrl);
  } else {
    void win.loadFile(path.join(__dirname, '../renderer/index.html'));
  }

  win.on('closed', () => {
    if (mainWindow === win) {
      mainWindow = null;
    }
  });

  return win;
}

app.whenReady().then(async () => {
  const mediaRegistry = new MediaRegistry();
  protocol.handle('media', (request) => createMediaResponse(request, mediaRegistry));

  const settingsStore = new SettingsStore(path.join(app.getPath('userData'), 'config.json'));
  await settingsStore.load();

  const getCachedEngineStatus = await createEngineStatusGetter(settingsStore);

  jobRunner = new JobRunner(
    async () => {
      const status = await getCachedEngineStatus(false);
      return status.ffmpegPath;
    },
    (outputPath) => {
      mediaRegistry.registerOutputPath(outputPath);
    }
  );

  jobRunner.on('progress', (event) => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('job:progress', event);
    }
  });
  jobRunner.on('status', (event) => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('job:status', event);
    }
  });
  jobRunner.on('log', (event) => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('job:log', event);
    }
  });

  registerIpcHandlers({
    settingsStore,
    mediaRegistry,
    jobRunner,
    getCachedEngineStatus,
    getMainWindow: () => mainWindow
  });

  createApplicationMenu();
  mainWindow = createMainWindow();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      mainWindow = createMainWindow();
    }
  });
});

app.on('before-quit', () => {
  if (jobRunner?.isRunning()) {
    void jobRunner.cancelAll();
  }
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});
