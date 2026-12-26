const { app, BrowserWindow, ipcMain, dialog, shell, session } = require('electron');
const path = require('path');
const fs = require('fs');

const isDev = !!process.env.VITE_DEV_SERVER_URL;
let win = null;

function userDevicesDir() {
  const dir = path.join(app.getPath('userData'), 'devices');
  try {
    fs.mkdirSync(dir, { recursive: true });
  } catch (_) {}
  return dir;
}

function createWindow() {
  win = new BrowserWindow({
    width: 1500,
    height: 940,
    minWidth: 1120,
    minHeight: 720,
    backgroundColor: '#0b0d10',
    title: 'FrameLab · 画框工坊',
    autoHideMenuBar: true,
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
      webSecurity: true,
    },
  });

  win.once('ready-to-show', () => win.show());

  if (isDev) {
    win.loadURL(process.env.VITE_DEV_SERVER_URL);
  } else {
    win.loadFile(path.join(__dirname, '..', 'dist', 'index.html'));
  }

  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:/.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
}

app.whenReady().then(async () => {
  if (process.env.SELFTEST_FRESH) {
    try {
      await session.defaultSession.clearStorageData({ storages: ['localstorage'] });
    } catch (_) {}
  }
  createWindow();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});

/* ------------------------------ IPC ------------------------------ */

ipcMain.handle('app:info', () => ({
  version: app.getVersion(),
  name: app.getName(),
  userData: app.getPath('userData'),
  devicesDir: userDevicesDir(),
  pictures: app.getPath('pictures'),
  platform: process.platform,
  isElectron: true,
}));

ipcMain.handle('dialog:save-image', async (_e, { defaultName, data }) => {
  const safe = String(defaultName || 'framelab.jpg').replace(/[\\/:*?"<>|]/g, '_');
  const ext = path.extname(safe).slice(1).toLowerCase() || 'jpg';
  const filters =
    ext === 'png'
      ? [{ name: 'PNG 图片', extensions: ['png'] }]
      : ext === 'webp'
        ? [{ name: 'WebP 图片', extensions: ['webp'] }]
        : [{ name: 'JPEG 图片', extensions: ['jpg', 'jpeg'] }];
  const { canceled, filePath } = await dialog.showSaveDialog(win, {
    title: '导出图片',
    defaultPath: path.join(app.getPath('pictures'), safe),
    filters,
  });
  if (canceled || !filePath) return { ok: false, canceled: true };
  fs.writeFileSync(filePath, Buffer.from(data));
  return { ok: true, filePath };
});

ipcMain.handle('dialog:choose-dir', async () => {
  const { canceled, filePaths } = await dialog.showOpenDialog(win, {
    title: '选择批量导出文件夹',
    properties: ['openDirectory', 'createDirectory'],
    defaultPath: app.getPath('pictures'),
  });
  if (canceled || !filePaths.length) return { ok: false, canceled: true };
  return { ok: true, dir: filePaths[0] };
});

ipcMain.handle('fs:write-file', async (_e, { dir, name, data }) => {
  try {
    const safe = String(name).replace(/[\\/:*?"<>|]/g, '_');
    const target = path.join(dir, safe);
    fs.writeFileSync(target, Buffer.from(data));
    return { ok: true, path: target };
  } catch (err) {
    return { ok: false, error: String(err) };
  }
});

ipcMain.handle('devices:load-external', () => {
  const dir = userDevicesDir();
  const out = [];
  try {
    for (const f of fs.readdirSync(dir)) {
      if (!f.toLowerCase().endsWith('.json')) continue;
      try {
        const raw = fs.readFileSync(path.join(dir, f), 'utf8');
        const parsed = JSON.parse(raw);
        const list = Array.isArray(parsed) ? parsed : [parsed];
        for (const d of list) if (d && d.id) out.push(d);
      } catch (err) {
        console.warn('[FrameLab] 读取设备文件失败:', f, err.message);
      }
    }
  } catch (_) {}
  return out;
});

ipcMain.handle('shell:open-devices-dir', () => {
  shell.openPath(userDevicesDir());
  return true;
});

ipcMain.handle('shell:show-item', (_e, p) => {
  if (p) shell.showItemInFolder(p);
  return true;
});

ipcMain.handle('app:open-external', (_e, url) => {
  if (/^https?:/.test(url)) shell.openExternal(url);
  return true;
});

/* --------------------------- SELFTEST ---------------------------- */
/* 无头自检：SELFTEST_OUT=路径 electron . 输出界面截图与导出样张，用于研发验证 */
if (process.env.SELFTEST_OUT) {
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  app.whenReady().then(async () => {
    const outDir = process.env.SELFTEST_OUT;
    fs.mkdirSync(outDir, { recursive: true });
    // 等待窗口创建完成
    let w = null;
    for (let i = 0; i < 200 && !w; i++) {
      w = win;
      if (!w) await sleep(50);
    }
    if (!w) {
      console.error('[SELFTEST] no window');
      app.exit(1);
      return;
    }
    try {
      // 等待应用就绪（字体、示例照片、渲染钩子）
      for (let i = 0; i < 120; i++) {
        const ready = await w.webContents.executeJavaScript('!!(window.__selftestExport)').catch(() => false);
        if (ready) break;
        await sleep(200);
      }
      await sleep(2600);
      const dbg = await w.webContents.executeJavaScript(`(() => { const s=document.querySelector('.canvas-shell'); const c=document.querySelector('.preview-canvas'); const st=document.querySelector('.stage'); return { shell: s ? [s.clientWidth, s.clientHeight, s.scrollWidth, s.scrollHeight] : null, canvasAttr: c ? [c.width, c.height] : null, canvasStyle: c ? [c.style.width, c.style.height] : null, stage: st ? [st.clientWidth, st.clientHeight] : null, inner: [window.innerWidth, window.innerHeight], dpr: window.devicePixelRatio }; })()`).catch((e) => String(e));
      fs.writeFileSync(path.join(outDir, 'layout.json'), JSON.stringify(dbg, null, 2));
      const shot = await w.webContents.capturePage();
      fs.writeFileSync(path.join(outDir, 'ui.png'), shot.toPNG());
      const dataUrl = await w.webContents.executeJavaScript('window.__selftestExport ? window.__selftestExport() : null');
      if (dataUrl && dataUrl.startsWith('data:image/png;base64,')) {
        fs.writeFileSync(path.join(outDir, 'export.png'), Buffer.from(dataUrl.split(',')[1], 'base64'));
      }
      const shots = await w.webContents.executeJavaScript('window.__selftestShots ? window.__selftestShots() : null');
      if (shots && typeof shots === 'object') {
        for (const [name, url] of Object.entries(shots)) {
          if (typeof url === 'string' && url.startsWith('data:image/png;base64,')) {
            fs.writeFileSync(path.join(outDir, name + '.png'), Buffer.from(url.split(',')[1], 'base64'));
          }
        }
      }
      console.log('[SELFTEST] done');
    } catch (err) {
      console.error('[SELFTEST] failed', err);
    } finally {
      app.exit(0);
    }
  });
}
