/* 生成应用图标：渲染 scripts/icon.html → build/icon.png(512) → build/icon.ico
   用法：env -u ELECTRON_RUN_AS_NODE npx electron scripts/make-icon.cjs */
const { app, BrowserWindow } = require('electron');
const path = require('path');
const fs = require('fs');

app.whenReady().then(async () => {
  const win = new BrowserWindow({
    width: 512,
    height: 512,
    show: false,
    frame: false,
    transparent: true,
    webPreferences: { offscreen: true },
  });
  await win.loadFile(path.join(__dirname, 'icon.html'));
  await new Promise((r) => setTimeout(r, 400));
  const img = await win.webContents.capturePage({ x: 0, y: 0, width: 512, height: 512 });
  const png = img.toPNG();
  const outDir = path.join(__dirname, '..', 'build');
  fs.mkdirSync(outDir, { recursive: true });
  const pngPath = path.join(outDir, 'icon.png');
  fs.writeFileSync(pngPath, png);
  try {
    const mod = require('png-to-ico');
    const pngToIco = mod.default || mod;
    const ico = await pngToIco(pngPath);
    fs.writeFileSync(path.join(outDir, 'icon.ico'), ico);
    console.log('[icon] wrote icon.png + icon.ico');
  } catch (err) {
    console.error('[icon] ico 生成失败', err);
  }
  app.exit(0);
});
