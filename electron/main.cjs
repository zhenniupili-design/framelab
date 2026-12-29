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
    width: Number(process.env.SELFTEST_W) || 1500,
    height: Number(process.env.SELFTEST_H) || 940,
    minWidth: 960,
    minHeight: 620,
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
      const dbg = await w.webContents.executeJavaScript(`(() => { const s=document.querySelector('.canvas-shell'); const c=document.querySelector('.preview-canvas'); const st=document.querySelector('.stage'); const bi = document.querySelector('.logo-mark img'); const binfo = bi ? { complete: bi.complete, nw: bi.naturalWidth, src: (bi.currentSrc || bi.src || '').slice(-60), filter: getComputedStyle(bi).filter, opacity: getComputedStyle(bi).opacity, rect: [Math.round(bi.getBoundingClientRect().x), Math.round(bi.getBoundingClientRect().width), Math.round(bi.getBoundingClientRect().height)] } : null; return { brandImg: binfo, shell: s ? [s.clientWidth, s.clientHeight, s.scrollWidth, s.scrollHeight] : null, canvasAttr: c ? [c.width, c.height] : null, canvasStyle: c ? [c.style.width, c.style.height] : null, stage: st ? [st.clientWidth, st.clientHeight] : null, inner: [window.innerWidth, window.innerHeight], dpr: window.devicePixelRatio }; })()`).catch((e) => String(e));
      fs.writeFileSync(path.join(outDir, 'layout.json'), JSON.stringify(dbg, null, 2));
      const shot = await w.webContents.capturePage();
      fs.writeFileSync(path.join(outDir, 'ui.png'), shot.toPNG());
      // 预览缩放/拖动自检：在画布 35%,40% 处滚轮放大 6 格 → 拖动 → 截图 → 双击复位
      try {
        const zoomInfo = await w.webContents.executeJavaScript(`(async () => {
          const shell = document.querySelector('.canvas-shell');
          const cv = document.querySelector('.preview-canvas');
          if (!shell || !cv) return 'no shell';
          const r = shell.getBoundingClientRect();
          const cx = r.left + r.width * 0.35;
          const cy = r.top + r.height * 0.4;
          const before = cv.style.transform;
          for (let i = 0; i < 6; i++) {
            shell.dispatchEvent(new WheelEvent('wheel', { deltaY: -120, clientX: cx, clientY: cy, bubbles: true, cancelable: true }));
          }
          await new Promise((res) => setTimeout(res, 60));
          const afterZoom = cv.style.transform;
          shell.dispatchEvent(new MouseEvent('mousedown', { button: 0, clientX: cx, clientY: cy, bubbles: true, cancelable: true }));
          window.dispatchEvent(new MouseEvent('mousemove', { clientX: cx + 140, clientY: cy + 90, bubbles: true }));
          window.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
          await new Promise((res) => setTimeout(res, 60));
          const afterPan = cv.style.transform;
          window.__zoomState = { before, afterZoom, afterPan };
          return JSON.stringify(window.__zoomState);
        })()`).catch((e) => 'ERR ' + e);
        await new Promise((r) => setTimeout(r, 350));
        const shotZ = await w.webContents.capturePage();
        fs.writeFileSync(path.join(outDir, 'ui-zoom.png'), shotZ.toPNG());
        const resetInfo = await w.webContents.executeJavaScript(`(async () => {
          const shell = document.querySelector('.canvas-shell');
          shell.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
          await new Promise((res) => setTimeout(res, 80));
          return document.querySelector('.preview-canvas').style.transform;
        })()`).catch((e) => 'ERR ' + e);
        console.log('[SELFTEST] zoom:', zoomInfo);
        console.log('[SELFTEST] after dblclick reset:', resetInfo);
        // 收起左右两栏，验证大画布模式
        const wideInfo = await w.webContents.executeJavaScript(`(async () => {
          const btns = [...document.querySelectorAll('.panel-toggles button')];
          btns.forEach((b) => b.click());
          await new Promise((r) => setTimeout(r, 700));
          const shell = document.querySelector('.canvas-shell');
          const cv = document.querySelector('.preview-canvas');
          return JSON.stringify({ ws: document.querySelector('.workspace').className, shell: [shell.clientWidth, shell.clientHeight], tf: cv.style.transform });
        })()`).catch((e) => 'ERR ' + e);
        await new Promise((r) => setTimeout(r, 300));
        const shotW = await w.webContents.capturePage();
        fs.writeFileSync(path.join(outDir, 'ui-wide.png'), shotW.toPNG());
        console.log('[SELFTEST] wide:', wideInfo);
        // 自由 Logo 拖动自检
        try {
          const logoDrag = await w.webContents.executeJavaScript(`(async () => {
            const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
            const tabs = [...document.querySelectorAll('.tabs .tab')];
            tabs[3].click();
            await sleep(350);
            const btn = [...document.querySelectorAll('button')].find((b) => (b.textContent || '').includes('内置 SONY 标志'));
            if (!btn) return 'no builtin btn';
            btn.click();
            await sleep(650);
            // 机型行已内嵌 Logo，自动模式下附加块不显示 → 先显式选「Logo」
            const optBtn = [...document.querySelectorAll('.panel-scroll .seg-btn')].find((b) => (b.textContent || '').trim() === 'Logo');
            if (!optBtn) return 'no extra logo option';
            optBtn.click();
            await sleep(500);
            const sel = [...document.querySelectorAll('select.select')].find((s2) => [...s2.options].some((o) => o.value === 'free'));
            if (!sel) return 'no pos select';
            const setter = Object.getOwnPropertyDescriptor(window.HTMLSelectElement.prototype, 'value').set;
            setter.call(sel, 'free');
            sel.dispatchEvent(new Event('change', { bubbles: true }));
            await sleep(650);
            const read = () => JSON.parse(localStorage.getItem('framelab.settings.v1')).logo;
            const before = read();
            const cv = document.querySelector('.preview-canvas');
            const rc = cv.getBoundingClientRect();
            const cfg = JSON.parse(localStorage.getItem('framelab.settings.v1'));
            const sx = rc.left + before.x * rc.width;
            const sy = rc.top + before.y * rc.height;
            const fire = (type, x, y, target) => (target || window).dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true, button: 0, clientX: x, clientY: y }));
            fire('mousedown', sx, sy, document.querySelector('.canvas-shell'));
            await sleep(60);
            fire('mousemove', sx - 160, sy - 120);
            await sleep(90);
            fire('mouseup', sx - 160, sy - 120);
            await sleep(350);
            const after = read();
            const shotInfo = JSON.stringify({ before: [Math.round(before.x * 1000) / 1000, Math.round(before.y * 1000) / 1000], after: [after.x, after.y], pos: after.pos, rotate: after.rotate, hasLogo: !!after.dataUrl });
            return shotInfo;
          })()`).catch((e) => 'ERR ' + e);
          console.log('[SELFTEST] logo drag:', logoDrag);
          await new Promise((r) => setTimeout(r, 300));
          const shotL = await w.webContents.capturePage();
          fs.writeFileSync(path.join(outDir, 'ui-logo.png'), shotL.toPNG());
          // 截取「文字 → 附加块」面板与「等大拼接」版式面板，验证界面与实时预览
          try {
            await w.webContents.executeJavaScript(`(async () => {
              const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
              const btns = [...document.querySelectorAll('.panel-toggles button')];
              btns.forEach((b) => b.click());
              await sleep(500);
              const tabs = [...document.querySelectorAll('.tabs .tab')];
              tabs[3].click();
              await sleep(500);
              const sc = document.querySelector('.panel-scroll');
              sc.scrollTop = 520;
              await sleep(350);
            })()`).catch(() => {});
            await new Promise((r) => setTimeout(r, 300));
            fs.writeFileSync(path.join(outDir, 'ui-text.png'), (await w.webContents.capturePage()).toPNG());
            const textRes = await w.webContents.executeJavaScript(`(async () => {
              const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
              const sc = document.querySelector('.panel-scroll');
              const btn = [...sc.querySelectorAll('.seg-btn')].find((b) => (b.textContent || '').trim() === '文字');
              if (!btn) return 'no text option';
              btn.click();
              await sleep(450);
              const ta = sc.querySelector('textarea.txt.area');
              if (!ta) return 'no textarea';
              const setter = Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype, 'value').set;
              setter.call(ta, 'Shot with my α6000\\n杭州 · 西湖 2026.12');
              ta.dispatchEvent(new Event('input', { bubbles: true }));
              await sleep(650);
              const st = JSON.parse(localStorage.getItem('framelab.settings.v1'));
              return JSON.stringify({ kind: st.extra.kind, text: st.extra.text, font: st.extra.textFont });
            })()`).catch((e) => 'ERR ' + e);
            console.log('[SELFTEST] extra text:', textRes);
            await new Promise((r) => setTimeout(r, 350));
            fs.writeFileSync(path.join(outDir, 'ui-text-extra.png'), (await w.webContents.capturePage()).toPNG());
            const tab2 = await w.webContents.executeJavaScript(`(async () => {
              const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
              const tabs = [...document.querySelectorAll('.tabs .tab')];
              tabs[0].click();
              await sleep(400);
              const cards = [...document.querySelectorAll('.layout-card')];
              const m = cards.find((c) => (c.textContent || '').includes('等大拼接'));
              if (m) m.click();
              await sleep(750);
              const sc = document.querySelector('.panel-scroll');
              sc.scrollTop = 0;
              await sleep(250);
              return JSON.stringify({ cards: cards.map((c) => (c.querySelector('.layout-name') || {}).textContent), layout: JSON.parse(localStorage.getItem('framelab.settings.v1')).layout });
            })()`).catch((e) => 'ERR ' + e);
            console.log('[SELFTEST] moments tab:', tab2);
            await new Promise((r) => setTimeout(r, 350));
            fs.writeFileSync(path.join(outDir, 'ui-moments.png'), (await w.webContents.capturePage()).toPNG());
          } catch (e) {
            console.error('tab shots failed', e);
          }
        } catch (e) {
          console.error('logo drag test failed', e);
        }
      } catch (e) {
        console.error('[SELFTEST] zoom test failed', e);
      }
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
