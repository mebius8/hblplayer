import {
  Menu,
  Tray,
  app,
  BrowserWindow,
  dialog,
  ipcMain,
  nativeImage,
  session,
  shell
} from "electron";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { APP_NAME, START_URL } from "./app-config.js";
import { createHiddenWindow, startStatePolling, stopStatePolling, registerIpcBridge } from "./bridge.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const rendererDir = path.resolve(__dirname, "../renderer");
const preloadPath = path.join(__dirname, "preload.js");
const iconPath = path.resolve(__dirname, "../../build/icon.svg");

// --- Single Instance ---

const gotTheLock = app.requestSingleInstanceLock();

if (!gotTheLock) {
  app.quit();
}

app.on("second-instance", () => {
  showMainWindow();
});

let mainWindow: BrowserWindow | null = null;
let tray: Tray | null = null;
let isQuitting = false;

// --- Icon ---

function createIcon() {
  const image = nativeImage.createFromPath(iconPath);
  return image.isEmpty()
    ? nativeImage.createFromDataURL(
        "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 64 64'%3E%3Crect width='64' height='64' rx='12' fill='%23151515'/%3E%3Cpath d='M42 12v28c0 7-6 12-13 12-6 0-11-4-11-9s5-9 11-9c3 0 5 1 7 2V18l6-6z' fill='%2316a34a'/%3E%3C/svg%3E"
      )
    : image;
}

// --- Window ---

function showMainWindow() {
  if (!mainWindow || mainWindow.isDestroyed()) {
    mainWindow = createMainWindow();
  }

  mainWindow.show();
  mainWindow.focus();
}

function createMainWindow() {
  const window = new BrowserWindow({
    width: 1180,
    height: 780,
    minWidth: 960,
    minHeight: 620,
    title: APP_NAME,
    icon: iconPath,
    backgroundColor: "#0a0a0a",
    titleBarStyle: process.platform === "darwin" ? "hiddenInset" : "default",
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      preload: preloadPath,
      webSecurity: true
    }
  });

  window.on("close", (event) => {
    if (isQuitting || process.platform === "darwin") {
      return;
    }

    event.preventDefault();
    window.hide();
  });

  window.webContents.setWindowOpenHandler(({ url }) => {
    shell.openExternal(url).catch(() => undefined);
    return { action: "deny" };
  });

  window.webContents.on("will-navigate", (event, url) => {
    if (url.startsWith("file:")) return;
    event.preventDefault();
    shell.openExternal(url).catch(() => undefined);
  });

  window.webContents.on("console-message", (_event, _level, message) => {
    console.log("[ui]", message);
  });

  // Load local renderer UI
  window.loadFile(path.join(rendererDir, "index.html"));
  return window;
}

// --- Tray ---

function createTray() {
  tray = new Tray(createIcon());
  tray.setToolTip(APP_NAME);
  tray.setContextMenu(
    Menu.buildFromTemplate([
      {
        label: "显示/隐藏",
        click: () => {
          if (!mainWindow || mainWindow.isDestroyed()) {
            showMainWindow();
            return;
          }

          mainWindow.isVisible() ? mainWindow.hide() : showMainWindow();
        }
      },
      {
        label: "打开官网",
        click: () => shell.openExternal(START_URL).catch(() => undefined)
      },
      { type: "separator" },
      {
        label: "退出",
        click: () => {
          isQuitting = true;
          app.quit();
        }
      }
    ])
  );
  tray.on("click", () => {
    if (!mainWindow || mainWindow.isDestroyed() || !mainWindow.isVisible()) {
      showMainWindow();
    } else {
      mainWindow.hide();
    }
  });
}

// --- Menu ---

function createAppMenu() {
  const template: Electron.MenuItemConstructorOptions[] = [
    ...(process.platform === "darwin"
      ? [
          {
            label: APP_NAME,
            submenu: [
              { role: "about" as const },
              { type: "separator" as const },
              { role: "services" as const },
              { type: "separator" as const },
              { role: "hide" as const },
              { role: "hideOthers" as const },
              { role: "unhide" as const },
              { type: "separator" as const },
              { role: "quit" as const }
            ]
          }
        ]
      : []),
    {
      label: "播放器",
      submenu: [
        {
          label: "刷新",
          accelerator: "CmdOrCtrl+R",
          click: () => mainWindow?.webContents.reload()
        },
        {
          label: "打开官网",
          click: () => shell.openExternal(START_URL).catch(() => undefined)
        },
        { type: "separator" },
        {
          label: "退出",
          accelerator: process.platform === "darwin" ? "Cmd+Q" : "Alt+F4",
          click: () => {
            isQuitting = true;
            app.quit();
          }
        }
      ]
    },
    {
      label: "视图",
      submenu: [
        { role: "zoomIn" },
        { role: "zoomOut" },
        { role: "resetZoom" },
        { type: "separator" },
        { role: "togglefullscreen" },
        { role: "toggleDevTools" }
      ]
    },
    {
      label: "帮助",
      submenu: [
        {
          label: `关于 ${APP_NAME}`,
          click: () => {
            dialog.showMessageBox(mainWindow!, {
              type: "info",
              title: `关于 ${APP_NAME}`,
              message: APP_NAME,
              detail:
                "哈菠萝播放器 - 桌面音乐播放器。"
            });
          }
        }
      ]
    }
  ];

  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

// --- Downloads ---

function configureDownloads() {
  session.defaultSession.on("will-download", (_event, item) => {
    const filename = item.getFilename();
    const savePath = path.join(app.getPath("downloads"), filename);

    item.setSavePath(savePath);
    item.once("done", (_doneEvent, state) => {
      if (state === "completed") {
        shell.showItemInFolder(savePath);
      }
    });
  });
}

// --- App Lifecycle ---

app.on("web-contents-created", (_event, contents) => {
  contents.on("will-attach-webview", (event) => {
    event.preventDefault();
  });
});

app.whenReady().then(() => {
  app.setName(APP_NAME);
  configureDownloads();
  createAppMenu();

  mainWindow = createMainWindow();
  createTray();

  // Create hidden engine window and set up IPC bridge
  const hidden = createHiddenWindow();
  registerIpcBridge(mainWindow);
  startStatePolling(mainWindow);

  app.on("activate", () => {
    showMainWindow();
  });
});

app.on("before-quit", () => {
  isQuitting = true;
  stopStatePolling();
});

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") {
    app.quit();
  }
});
