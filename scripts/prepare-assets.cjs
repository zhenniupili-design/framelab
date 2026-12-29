/**
 * 素材预处理（在本机执行一次即可，输出已随项目提交）
 *  1) 石墨灰 SONY α6000 机身：从用户提供的效果截图中抠出机身 → 透明底 PNG
 *     src/assets/devices/a6000-graphite.png (1309×688)
 *  2) SONY 字标：去除右下角第三方水印 → 透明底 PNG
 *     src/assets/logos/sony-logo.png (699×133)
 *
 * 用法：node scripts/prepare-assets.cjs
 * 原图路径默认在作者本机；换机器时用环境变量指定：
 *   GRAPHITE_SRC=截图路径  LOGO_SRC=字标路径  ONLY_LOGO=1 可只处理字标
 */
const sharp = require('sharp');
const fs = require('fs');
const path = require('path');

const GRAPHITE_SRC =
  process.env.GRAPHITE_SRC || 'C:/Users/ASUS/Downloads/Screenshot_2026-12-26-20-01-07-408_com.miui.gallery-edit.jpg';
const LOGO_SRC = process.env.LOGO_SRC || 'C:/Users/ASUS/Downloads/360jietu20240904110018789-1.jpg';
const OUT_DEV = path.join(__dirname, '..', 'src', 'assets', 'devices');
const OUT_LOGO = path.join(__dirname, '..', 'src', 'assets', 'logos');

/**
 * 石墨灰机身抠图：
 * 背景是暖色（橄榄/棕黄）虚化，机身是中性灰 → 用「暖度」区分，从四边泛洪背景；
 * 机身内部被包围的暖色区域（原屏幕里的样张）自动视为前景保留；
 * 再 1px 腐蚀 + 边缘环带取内侧颜色 + alpha 羽化，得到干净透明边缘。
 */
async function prepareGraphite() {
  const { data, info } = await sharp(GRAPHITE_SRC).raw().toBuffer({ resolveWithObject: true });
  const W = info.width;
  const H = info.height;
  const C = info.channels;
  const warm = (x, y) => {
    const i = (y * W + x) * C;
    return (data[i] + data[i + 1]) / 2 - data[i + 2];
  };
  const lum = (x, y) => {
    const i = (y * W + x) * C;
    return data[i] * 0.3 + data[i + 1] * 0.59 + data[i + 2] * 0.11;
  };

  const T = 12.5;
  const bgLike = (x, y) => warm(x, y) > T && lum(x, y) > 8;
  const bg = new Uint8Array(W * H);
  const stack = new Int32Array(W * H);
  let sp = 0;
  const push = (x, y) => {
    if (x < 0 || y < 0 || x >= W || y >= H) return;
    const idx = y * W + x;
    if (bg[idx] || !bgLike(x, y)) return;
    bg[idx] = 1;
    stack[sp++] = idx;
  };
  for (let x = 0; x < W; x++) {
    push(x, 0);
    push(x, H - 1);
  }
  for (let y = 0; y < H; y++) {
    push(0, y);
    push(W - 1, y);
  }
  while (sp > 0) {
    const idx = stack[--sp];
    const x = idx % W;
    const y = (idx - x) / W;
    push(x - 1, y);
    push(x + 1, y);
    push(x, y - 1);
    push(x, y + 1);
  }

  // 相机 = 非背景；按连通域剔除孤立噪点，保留主机身与挂耳等小件
  const cam = new Uint8Array(W * H);
  for (let i = 0; i < W * H; i++) cam[i] = bg[i] ? 0 : 1;
  const comp = new Int32Array(W * H).fill(-1);
  const sizes = [];
  let cid = 0;
  for (let i = 0; i < W * H; i++) {
    if (!cam[i] || comp[i] >= 0) continue;
    let sz = 0;
    const q = [i];
    comp[i] = cid;
    for (let h = 0; h < q.length; h++) {
      const idx = q[h];
      const x = idx % W;
      const y = (idx - x) / W;
      sz++;
      const nb = [idx - 1, idx + 1, idx - W, idx + W];
      for (let k = 0; k < 4; k++) {
        const j = nb[k];
        if (j < 0 || j >= W * H) continue;
        if (k === 0 && x === 0) continue;
        if (k === 1 && x === W - 1) continue;
        if (cam[j] && comp[j] < 0) {
          comp[j] = cid;
          q.push(j);
        }
      }
    }
    sizes.push(sz);
    cid++;
  }
  const order = sizes.map((s, i) => [s, i]).sort((a, b) => b[0] - a[0]);
  const keep = new Set([order[0][1]]);
  for (const [s, i] of order.slice(1)) if (s >= 120) keep.add(i);
  for (let i = 0; i < W * H; i++) cam[i] = keep.has(comp[i]) ? 1 : 0;

  // 腐蚀 1px 去掉边缘杂色
  const er = new Uint8Array(W * H);
  for (let y = 1; y < H - 1; y++) {
    for (let x = 1; x < W - 1; x++) {
      const i = y * W + x;
      if (!cam[i]) continue;
      let ok = 1;
      for (let dy = -1; dy <= 1 && ok; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          if (!cam[i + dy * W + dx]) {
            ok = 0;
            break;
          }
        }
      }
      er[i] = ok;
    }
  }

  const rgb = Buffer.alloc(W * H * 3);
  const alpha = Buffer.alloc(W * H);
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const i = y * W + x;
      alpha[i] = er[i] ? 255 : 0;
      if (er[i]) {
        rgb[i * 3] = data[i * C];
        rgb[i * 3 + 1] = data[i * C + 1];
        rgb[i * 3 + 2] = data[i * C + 2];
      }
    }
  }
  // 边缘环带：用相邻不透明像素平均色填充，避免背景色光晕
  for (let y = 1; y < H - 1; y++) {
    for (let x = 1; x < W - 1; x++) {
      const i = y * W + x;
      if (er[i]) continue;
      let r = 0;
      let g = 0;
      let b = 0;
      let n = 0;
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          const j = i + dy * W + dx;
          if (er[j]) {
            r += rgb[j * 3];
            g += rgb[j * 3 + 1];
            b += rgb[j * 3 + 2];
            n++;
          }
        }
      }
      if (n) {
        rgb[i * 3] = Math.round(r / n);
        rgb[i * 3 + 1] = Math.round(g / n);
        rgb[i * 3 + 2] = Math.round(b / n);
        alpha[i] = Math.round((255 * n) / 9);
      }
    }
  }
  const aBlur = await sharp(alpha, { raw: { width: W, height: H, channels: 1 } }).blur(0.6).raw().toBuffer();
  for (let i = 0; i < W * H; i++) {
    if (er[i]) aBlur[i] = 255;
    else if (alpha[i] === 0) aBlur[i] = 0;
  }

  // 裁剪到机身外接矩形
  let x0 = W;
  let y0 = H;
  let x1 = 0;
  let y1 = 0;
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      if (er[y * W + x]) {
        x0 = Math.min(x0, x);
        x1 = Math.max(x1, x);
        y0 = Math.min(y0, y);
        y1 = Math.max(y1, y);
      }
    }
  }
  const pad = 3;
  x0 = Math.max(0, x0 - pad);
  y0 = Math.max(0, y0 - pad);
  x1 = Math.min(W - 1, x1 + pad);
  y1 = Math.min(H - 1, y1 + pad);
  const cw = x1 - x0 + 1;
  const ch = y1 - y0 + 1;
  const rgba = Buffer.alloc(cw * ch * 4);
  for (let y = 0; y < ch; y++) {
    for (let x = 0; x < cw; x++) {
      const si = (y + y0) * W + (x + x0);
      const di = (y * cw + x) * 4;
      rgba[di] = rgb[si * 3];
      rgba[di + 1] = rgb[si * 3 + 1];
      rgba[di + 2] = rgb[si * 3 + 2];
      rgba[di + 3] = aBlur[si];
    }
  }
  fs.mkdirSync(OUT_DEV, { recursive: true });
  const outPath = path.join(OUT_DEV, 'a6000-graphite.png');
  await sharp(rgba, { raw: { width: cw, height: ch, channels: 4 } }).png({ compressionLevel: 9 }).toFile(outPath);
  console.log('[graphite] wrote', outPath, cw + 'x' + ch, 'bbox', x0, y0, x1, y1, 'aspect', (cw / ch).toFixed(5));
  return outPath;
}

async function prepareLogo() {
  const { data, info } = await sharp(LOGO_SRC).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  const W = info.width;
  const H = info.height;
  const C = info.channels;
  const out = Buffer.from(data);
  const lumAt = (x, y) => {
    const i = (y * W + x) * C;
    return out[i] * 0.3 + out[i + 1] * 0.59 + out[i + 2] * 0.11;
  };

  // 1) 标志本体只在上半部分（y < 222）；以下是浅灰水印，整体涂白
  const CUT_Y = 222;
  for (let y = CUT_Y; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const i = (y * W + x) * C;
      out[i] = 255;
      out[i + 1] = 255;
      out[i + 2] = 255;
    }
  }

  // 2) 定位黑字范围
  let minx = W;
  let miny = H;
  let maxx = 0;
  let maxy = 0;
  for (let y = 0; y < CUT_Y; y++) {
    for (let x = 0; x < W; x++) {
      if (lumAt(x, y) < 225) {
        minx = Math.min(minx, x);
        miny = Math.min(miny, y);
        maxx = Math.max(maxx, x);
        maxy = Math.max(maxy, y);
      }
    }
  }
  const pad = 6;
  const left = Math.max(0, minx - pad);
  const top = Math.max(0, miny - pad);
  const right = Math.min(W - 1, maxx + pad);
  const bottom = Math.min(CUT_Y - 1, maxy + pad);
  const cw = right - left + 1;
  const ch = bottom - top + 1;
  const rgba = Buffer.alloc(cw * ch * 4);
  for (let y = 0; y < ch; y++) {
    for (let x = 0; x < cw; x++) {
      const si = ((y + top) * W + (x + left)) * C;
      const di = (y * cw + x) * 4;
      const r = out[si];
      const g = out[si + 1];
      const b = out[si + 2];
      const l = r * 0.3 + g * 0.59 + b * 0.11;
      let a = Math.round(255 - l);
      if (a < 10) a = 0;
      if (a > 246) a = 255;
      rgba[di] = 0;
      rgba[di + 1] = 0;
      rgba[di + 2] = 0;
      rgba[di + 3] = a;
    }
  }
  fs.mkdirSync(OUT_LOGO, { recursive: true });
  const outPath = path.join(OUT_LOGO, 'sony-logo.png');
  await sharp(rgba, { raw: { width: cw, height: ch, channels: 4 } }).png({ compressionLevel: 9 }).toFile(outPath);
  console.log('[logo] wrote', outPath, cw + 'x' + ch, 'bbox', left, top, right, bottom);
  // 白色版本：同样的透明度，用于深色界面直接显示（不依赖 CSS invert）
  const white = Buffer.from(rgba);
  for (let i = 0; i < white.length; i += 4) {
    white[i] = 255;
    white[i + 1] = 255;
    white[i + 2] = 255;
  }
  const whitePath = path.join(OUT_LOGO, 'sony-logo-white.png');
  await sharp(white, { raw: { width: cw, height: ch, channels: 4 } }).png({ compressionLevel: 9 }).toFile(whitePath);
  console.log('[logo] wrote', whitePath);
  return outPath;
}

(async () => {
  const a = process.env.ONLY_LOGO ? null : await prepareGraphite();
  const b = await prepareLogo();
  console.log('done', a, b);
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
