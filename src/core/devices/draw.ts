import type { DeviceSpec, DevicePalette, RectW, DeviceDrawOptions } from './types';

type Ctx = CanvasRenderingContext2D;

export function rr(ctx: Ctx, x: number, y: number, w: number, h: number, r: number) {
  const rad = Math.max(0, Math.min(r, Math.min(w, h) / 2));
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, rad);
}

export function rectFromSpec(box: { x: number; y: number; w: number }, r: RectW): RectW {
  const u = box.w;
  return { x: box.x + r.x * u, y: box.y + r.y * u, w: r.w * u, h: r.h * u };
}

/** 设备屏幕在画布坐标中的位置（box 为机身左上角与宽度） */
export function screenRect(spec: DeviceSpec, box: { x: number; y: number; w: number }): RectW {
  return rectFromSpec(box, spec.screen);
}

function grad(ctx: Ctx, x0: number, y0: number, x1: number, y1: number, stops: [number, string][]) {
  const g = ctx.createLinearGradient(x0, y0, x1, y1);
  for (const [p, c] of stops) g.addColorStop(p, c);
  return g;
}

function rgba(hex: string, a: number): string {
  const h = hex.replace('#', '');
  const full = h.length === 3 ? h.split('').map((c) => c + c).join('') : h;
  const n = parseInt(full, 16);
  const r = (n >> 16) & 255;
  const g = (n >> 8) & 255;
  const b = n & 255;
  return `rgba(${r},${g},${b},${a})`;
}

function drawDials(ctx: Ctx, spec: DeviceSpec, box: { x: number; y: number; w: number }, pal: DevicePalette) {
  if (!spec.dials) return;
  const u = box.w;
  const X = (v: number) => box.x + v * u;
  const Y = (v: number) => box.y + v * u;
  for (const d of spec.dials) {
    const w = d.w * u;
    const h = d.h * u;
    const x = X(d.cx) - w / 2;
    const y = Y(d.top);
    ctx.save();
    ctx.shadowColor = 'rgba(0,0,0,0.45)';
    ctx.shadowBlur = u * 0.02;
    ctx.shadowOffsetY = u * 0.008;
    rr(ctx, x, y, w, h, w * 0.16);
    ctx.fillStyle = grad(ctx, 0, y, 0, y + h, [
      [0, pal.topHi],
      [0.42, pal.top],
      [1, pal.topLo],
    ]);
    ctx.fill();
    ctx.restore();

    // 滚花
    ctx.save();
    rr(ctx, x, y, w, h, w * 0.16);
    ctx.clip();
    const n = Math.max(10, Math.round(d.w * 160));
    for (let i = 0; i < n; i++) {
      const tx = x + (w * (i + 0.5)) / n;
      ctx.strokeStyle = i % 2 === 0 ? 'rgba(0,0,0,0.22)' : 'rgba(255,255,255,0.14)';
      ctx.lineWidth = Math.max(0.6, u * 0.0022);
      ctx.beginPath();
      ctx.moveTo(tx, y + h * 0.18);
      ctx.lineTo(tx, y + h * 0.96);
      ctx.stroke();
    }
    // 顶面高光
    ctx.fillStyle = grad(ctx, 0, y, 0, y + h * 0.34, [
      [0, 'rgba(255,255,255,0.42)'],
      [1, 'rgba(255,255,255,0)'],
    ]);
    ctx.fillRect(x, y, w, h * 0.34);
    // 顶部椭圆反光
    ctx.beginPath();
    ctx.ellipse(x + w / 2, y + h * 0.1, w * 0.44, h * 0.1, 0, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(255,255,255,0.25)';
    ctx.fill();
    ctx.restore();
  }
}

function drawWheel(ctx: Ctx, b: { cx: number; cy: number }, box: { x: number; y: number; w: number }, pal: DevicePalette) {
  const u = box.w;
  const cx = box.x + b.cx * u;
  const cy = box.y + b.cy * u;
  const r = 0.09 * u;

  ctx.save();
  ctx.shadowColor = 'rgba(0,0,0,0.5)';
  ctx.shadowBlur = u * 0.02;
  ctx.shadowOffsetY = u * 0.008;
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  const g = ctx.createRadialGradient(cx - r * 0.35, cy - r * 0.4, r * 0.1, cx, cy, r);
  g.addColorStop(0, '#34383f');
  g.addColorStop(0.55, '#1c1f24');
  g.addColorStop(1, '#0d0f12');
  ctx.fillStyle = g;
  ctx.fill();
  ctx.restore();

  // 滚花刻度
  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.clip();
  const n = 44;
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2;
    ctx.strokeStyle = i % 2 === 0 ? 'rgba(255,255,255,0.10)' : 'rgba(0,0,0,0.45)';
    ctx.lineWidth = Math.max(0.6, u * 0.003);
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(a) * r * 0.74, cy + Math.sin(a) * r * 0.74);
    ctx.lineTo(cx + Math.cos(a) * r * 1.0, cy + Math.sin(a) * r * 1.0);
    ctx.stroke();
  }
  ctx.restore();

  // 外圈高光
  ctx.beginPath();
  ctx.arc(cx, cy, r * 0.985, 0, Math.PI * 2);
  ctx.strokeStyle = 'rgba(255,255,255,0.14)';
  ctx.lineWidth = Math.max(0.7, u * 0.0028);
  ctx.stroke();

  // 内圈
  ctx.beginPath();
  ctx.arc(cx, cy, r * 0.52, 0, Math.PI * 2);
  ctx.fillStyle = '#0b0d10';
  ctx.fill();
  ctx.strokeStyle = 'rgba(255,255,255,0.10)';
  ctx.lineWidth = Math.max(0.6, u * 0.0022);
  ctx.stroke();

  // 中心键
  const cg = ctx.createLinearGradient(cx, cy - r * 0.32, cx, cy + r * 0.32);
  cg.addColorStop(0, '#2e3238');
  cg.addColorStop(1, '#171a1e');
  ctx.beginPath();
  ctx.arc(cx, cy, r * 0.3, 0, Math.PI * 2);
  ctx.fillStyle = cg;
  ctx.fill();
  ctx.strokeStyle = 'rgba(255,255,255,0.12)';
  ctx.stroke();
  // 中心键上的小蓝点 / 指示
  ctx.beginPath();
  ctx.arc(cx, cy, r * 0.055, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(210,220,235,0.5)';
  ctx.fill();

  // 四向指示点
  const dirs: [number, number, string][] = [
    [0, -1, '▲'],
    [0, 1, '▼'],
    [-1, 0, '◀'],
    [1, 0, '▶'],
  ];
  ctx.fillStyle = pal.text;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = `600 ${Math.max(1, u * 0.014)}px "Inter", sans-serif`;
  for (const [dx, dy, ch] of dirs) {
    ctx.fillText(ch, cx + dx * r * 0.66, cy + dy * r * 0.66 + u * 0.001);
  }
}

function drawButtons(ctx: Ctx, spec: DeviceSpec, box: { x: number; y: number; w: number }, pal: DevicePalette) {
  if (!spec.buttons) return;
  const u = box.w;
  const X = (v: number) => box.x + v * u;
  const Y = (v: number) => box.y + v * u;
  for (const b of spec.buttons) {
    if (b.kind === 'wheel') {
      drawWheel(ctx, { cx: b.cx ?? 0, cy: b.cy ?? 0 }, box, pal);
      continue;
    }
    const w = (b.w ?? 0) * u;
    const h = (b.h ?? 0) * u;
    const x = X(b.x ?? 0);
    const y = Y(b.y ?? 0);
    const radius = (b.r ?? 0.02) * u;
    ctx.save();
    ctx.shadowColor = 'rgba(0,0,0,0.5)';
    ctx.shadowBlur = u * 0.01;
    ctx.shadowOffsetY = u * 0.004;
    rr(ctx, x, y, w, h, Math.min(radius, h / 2));
    ctx.fillStyle = grad(ctx, 0, y, 0, y + h, [
      [0, '#2c3036'],
      [0.5, '#1b1e22'],
      [1, '#121417'],
    ]);
    ctx.fill();
    ctx.restore();
    rr(ctx, x, y, w, h, Math.min(radius, h / 2));
    ctx.strokeStyle = 'rgba(255,255,255,0.11)';
    ctx.lineWidth = Math.max(0.6, u * 0.0022);
    ctx.stroke();

    if (b.kind === 'play') {
      ctx.fillStyle = 'rgba(228,233,240,0.72)';
      const t = Math.min(w, h) * 0.3;
      ctx.beginPath();
      ctx.moveTo(x + w / 2 - t * 0.55, y + h / 2 - t * 0.75);
      ctx.lineTo(x + w / 2 + t * 0.75, y + h / 2);
      ctx.lineTo(x + w / 2 - t * 0.55, y + h / 2 + t * 0.75);
      ctx.closePath();
      ctx.fill();
    } else if (b.label) {
      ctx.fillStyle = 'rgba(226,231,238,0.62)';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      const size = Math.min(h * 0.5, u * 0.016);
      ctx.font = `600 ${size}px "Inter", "Microsoft YaHei", sans-serif`;
      (ctx as any).letterSpacing = `${(size * 0.06).toFixed(2)}px`;
      ctx.fillText(b.label, x + w / 2, y + h / 2 + u * 0.0012);
      (ctx as any).letterSpacing = '0px';
    }
  }
}

function drawMarks(ctx: Ctx, spec: DeviceSpec, box: { x: number; y: number; w: number }, pal: DevicePalette) {
  if (!spec.marks) return;
  const u = box.w;
  for (const m of spec.marks) {
    const size = m.size * u;
    ctx.save();
    ctx.globalAlpha = m.opacity ?? 1;
    ctx.fillStyle = m.color ?? pal.text;
    ctx.textAlign = m.align ?? 'left';
    ctx.textBaseline = 'alphabetic';
    const fam =
      m.font === 'mono'
        ? '"JetBrains Mono", monospace'
        : m.font === 'serif'
          ? '"Playfair Display", serif'
          : '"Inter", "Helvetica Neue", Arial, sans-serif';
    ctx.font = `${m.weight ?? 600} ${size}px ${fam}`;
    (ctx as any).letterSpacing = `${(size * (m.spacing ?? 0)).toFixed(2)}px`;
    ctx.fillText(m.text, box.x + m.x * u, box.y + m.y * u);
    ctx.restore();
  }
  (ctx as any).letterSpacing = '0px';
}

/** 屏幕区域：底色 → 照片 → 玻璃反光 → 内阴影 → 描边 */
function drawScreenFrame(
  ctx: Ctx,
  sc: { x: number; y: number; w: number; h: number },
  radius: number,
  u: number,
  reflection: number,
  pal: DevicePalette,
  paintScreen?: (screen: RectW) => void,
) {
  ctx.save();
  rr(ctx, sc.x, sc.y, sc.w, sc.h, radius);
  ctx.fillStyle = pal.screenBg;
  ctx.fill();
  ctx.clip();
  if (paintScreen) paintScreen(sc);

  if (reflection > 0.001) {
    const rg = ctx.createLinearGradient(sc.x, sc.y, sc.x + sc.w * 0.75, sc.y + sc.h * 0.9);
    rg.addColorStop(0, `rgba(255,255,255,${0.3 * reflection})`);
    rg.addColorStop(0.3, `rgba(255,255,255,${0.07 * reflection})`);
    rg.addColorStop(0.55, `rgba(255,255,255,0)`);
    rg.addColorStop(0.72, `rgba(255,255,255,${0.09 * reflection})`);
    rg.addColorStop(0.85, `rgba(255,255,255,0)`);
    ctx.fillStyle = rg;
    ctx.fillRect(sc.x, sc.y, sc.w, sc.h);
    ctx.save();
    ctx.translate(sc.x + sc.w * 0.5, sc.y + sc.h * 0.5);
    ctx.rotate(-0.42);
    const band = ctx.createLinearGradient(-sc.w * 0.75, 0, -sc.w * 0.25, 0);
    band.addColorStop(0, 'rgba(255,255,255,0)');
    band.addColorStop(0.5, `rgba(255,255,255,${0.13 * reflection})`);
    band.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = band;
    ctx.fillRect(-sc.w * 0.8, -sc.h, sc.w * 0.62, sc.h * 2);
    ctx.restore();
  }
  // 内阴影（屏幕微凸感）
  const inner = ctx.createLinearGradient(0, sc.y, 0, sc.y + sc.h);
  inner.addColorStop(0, 'rgba(0,0,0,0.28)');
  inner.addColorStop(0.08, 'rgba(0,0,0,0)');
  inner.addColorStop(0.92, 'rgba(0,0,0,0)');
  inner.addColorStop(1, 'rgba(0,0,0,0.22)');
  ctx.fillStyle = inner;
  ctx.fillRect(sc.x, sc.y, sc.w, sc.h);
  ctx.restore();

  rr(ctx, sc.x, sc.y, sc.w, sc.h, radius);
  ctx.strokeStyle = 'rgba(0,0,0,0.85)';
  ctx.lineWidth = Math.max(0.8, u * 0.003);
  ctx.stroke();
  rr(ctx, sc.x + u * 0.002, sc.y + u * 0.002, sc.w - u * 0.004, sc.h - u * 0.004, radius);
  ctx.strokeStyle = 'rgba(255,255,255,0.06)';
  ctx.lineWidth = Math.max(0.6, u * 0.0018);
  ctx.stroke();
}

/** 实拍机身图模式：直接绘制照片机身，再把成片嵌进屏幕区域 */
function drawDeviceFromImage(ctx: Ctx, spec: DeviceSpec, box: { x: number; y: number; w: number }, opts: DeviceDrawOptions, pal: DevicePalette) {
  const img = opts.image as HTMLImageElement;
  const u = box.w;
  const H = u / spec.aspect;
  ctx.save();
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(img, box.x, box.y, u, H);
  ctx.restore();

  const gf = spec.image!.glassFrac;
  if (gf) {
    rr(ctx, box.x + gf.x * u, box.y + gf.y * H, gf.w * u, gf.h * H, u * 0.013);
    ctx.fillStyle = '#050608';
    ctx.fill();
  }
  const f = spec.image!.screenFrac;
  const sc = {
    x: box.x + f.x * u,
    y: box.y + f.y * H,
    w: f.w * u,
    h: f.h * H,
  };
  drawScreenFrame(ctx, sc, u * 0.008, u, (opts.reflection ?? 0) / 100, pal, opts.paintScreen);
  // 玻璃整体再做一层很淡的冷色眩光，让屏幕与实拍机身融合
  ctx.save();
  rr(ctx, sc.x, sc.y, sc.w, sc.h, u * 0.008);
  ctx.clip();
  const g = ctx.createLinearGradient(sc.x, sc.y, sc.x + sc.w, sc.y + sc.h);
  g.addColorStop(0, 'rgba(160,200,255,0.05)');
  g.addColorStop(0.45, 'rgba(255,255,255,0)');
  g.addColorStop(1, 'rgba(255,255,255,0.03)');
  ctx.fillStyle = g;
  ctx.fillRect(sc.x, sc.y, sc.w, sc.h);
  ctx.restore();
}

/**
 * 按规范化描述绘制一台相机的背面（含屏幕区域）。
 * 照片由 paintScreen 回调画进屏幕矩形。
 */
export function drawDevice(ctx: Ctx, spec: DeviceSpec, box: { x: number; y: number; w: number; h?: number }, opts: DeviceDrawOptions = {}) {
  const u = box.w;
  const H = u / spec.aspect;
  const X = (v: number) => box.x + v * u;
  const Y = (v: number) => box.y + v * u;
  const pal: DevicePalette = spec.palettes[opts.colorway ?? spec.defaultColorway] ?? spec.palettes[spec.defaultColorway];
  const radius = (spec.radius ?? 0.078) * u;
  const topPlate = spec.topPlate ?? 0.11;
  const reflection = (opts.reflection ?? 0) / 100;

  // 实拍图模式
  if (spec.image && opts.image) {
    drawDeviceFromImage(ctx, spec, box, opts, pal);
    return;
  }

  // 1. 顶部拨轮（先画，机身会盖住下半）
  drawDials(ctx, spec, box, pal);

  // 2. 机身主体
  ctx.save();
  rr(ctx, box.x, box.y, u, H, radius);
  ctx.fillStyle = grad(ctx, 0, box.y, 0, box.y + H, [
    [0, pal.bodyHi],
    [0.45, pal.body],
    [1, pal.bodyLo],
  ]);
  ctx.fill();
  ctx.clip();

  // 2.1 金属顶板
  const tp = topPlate * u;
  ctx.fillStyle = grad(ctx, 0, box.y - u * 0.01, 0, box.y + tp, [
    [0, pal.topHi],
    [0.55, pal.top],
    [1, pal.topLo],
  ]);
  ctx.fillRect(box.x, box.y - u * 0.01, u, tp + u * 0.01);
  // 拉丝纹
  for (let i = 0; i < 9; i++) {
    const yy = box.y + (tp * (i + 0.5)) / 9;
    ctx.fillStyle = i % 2 === 0 ? 'rgba(255,255,255,0.09)' : 'rgba(0,0,0,0.045)';
    ctx.fillRect(box.x, yy, u, Math.max(0.5, u * 0.0022));
  }
  // 顶板高光斜带
  ctx.save();
  ctx.globalCompositeOperation = 'screen';
  ctx.fillStyle = grad(ctx, box.x, box.y, box.x + u * 0.75, box.y + tp, [
    [0, 'rgba(255,255,255,0.34)'],
    [0.35, 'rgba(255,255,255,0.03)'],
    [1, 'rgba(255,255,255,0)'],
  ]);
  ctx.fillRect(box.x, box.y, u, tp);
  ctx.restore();
  // 顶板下沿分界线
  ctx.fillStyle = 'rgba(0,0,0,0.55)';
  ctx.fillRect(box.x, box.y + tp - u * 0.004, u, u * 0.007);
  ctx.fillStyle = 'rgba(255,255,255,0.10)';
  ctx.fillRect(box.x, box.y + tp + u * 0.003, u, u * 0.0025);

  // 2.2 握柄（右侧隆起）
  if (spec.grip) {
    const gx = X(spec.grip.x);
    const gy = Y(spec.grip.y);
    const gw = spec.grip.w * u;
    const gh = spec.grip.h * u;
    rr(ctx, gx, gy, gw, gh, gw * 0.42);
    const gg = ctx.createLinearGradient(gx, 0, gx + gw, 0);
    gg.addColorStop(0, 'rgba(255,255,255,0.055)');
    gg.addColorStop(0.4, 'rgba(255,255,255,0.012)');
    gg.addColorStop(1, 'rgba(0,0,0,0.35)');
    ctx.fillStyle = gg;
    ctx.fill();
    rr(ctx, gx, gy, gw, gh, gw * 0.42);
    ctx.strokeStyle = 'rgba(0,0,0,0.45)';
    ctx.lineWidth = u * 0.004;
    ctx.stroke();
  }

  // 2.3 底部收边暗角
  ctx.fillStyle = grad(ctx, 0, box.y + H - u * 0.09, 0, box.y + H, [
    [0, 'rgba(0,0,0,0)'],
    [1, 'rgba(0,0,0,0.45)'],
  ]);
  ctx.fillRect(box.x, box.y + H - u * 0.09, u, u * 0.09);
  ctx.restore(); // 解除机身裁剪

  // 3. 机身描边 / 环境光
  rr(ctx, box.x, box.y, u, H, radius);
  ctx.save();
  const rim = ctx.createLinearGradient(box.x, box.y, box.x + u * 0.4, box.y + H);
  rim.addColorStop(0, 'rgba(255,255,255,0.30)');
  rim.addColorStop(0.35, 'rgba(255,255,255,0.06)');
  rim.addColorStop(1, 'rgba(0,0,0,0.55)');
  ctx.strokeStyle = rim;
  ctx.lineWidth = Math.max(1, u * 0.0035);
  ctx.stroke();
  ctx.restore();

  // 4. 电子取景器
  if (spec.evf) {
    const ex = X(spec.evf.x);
    const ey = Y(spec.evf.y);
    const ew = spec.evf.w * u;
    const eh = spec.evf.h * u;
    const er = u * 0.03;
    ctx.save();
    ctx.shadowColor = 'rgba(0,0,0,0.5)';
    ctx.shadowBlur = u * 0.035;
    ctx.shadowOffsetY = u * 0.012;
    rr(ctx, ex, ey, ew, eh, er);
    ctx.fillStyle = grad(ctx, 0, ey, 0, ey + eh, [
      [0, '#2b2e33'],
      [0.35, '#1a1c20'],
      [1, '#0b0c0e'],
    ]);
    ctx.fill();
    ctx.restore();
    rr(ctx, ex, ey, ew, eh, er);
    ctx.strokeStyle = 'rgba(255,255,255,0.14)';
    ctx.lineWidth = Math.max(1, u * 0.003);
    ctx.stroke();

    // 眼罩内圈
    const inset = u * 0.026;
    rr(ctx, ex + inset, ey + inset * 0.9, ew - inset * 2, eh - inset * 1.8, er * 0.72);
    ctx.fillStyle = '#07080a';
    ctx.fill();

    // 取景玻璃
    const vx = ex + inset * 1.75;
    const vy = ey + inset * 1.65;
    const vw = ew - inset * 3.5;
    const vh = eh - inset * 3.3;
    rr(ctx, vx, vy, vw, vh, u * 0.014);
    ctx.fillStyle = '#05070a';
    ctx.fill();
    ctx.save();
    rr(ctx, vx, vy, vw, vh, u * 0.014);
    ctx.clip();
    const vg = ctx.createRadialGradient(vx + vw * 0.32, vy + vh * 0.28, vw * 0.05, vx + vw * 0.5, vy + vh * 0.5, vw * 0.95);
    vg.addColorStop(0, 'rgba(84,120,160,0.36)');
    vg.addColorStop(0.5, 'rgba(28,44,64,0.22)');
    vg.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = vg;
    ctx.fillRect(vx, vy, vw, vh);
    ctx.restore();
    rr(ctx, vx, vy, vw, vh, u * 0.014);
    ctx.strokeStyle = 'rgba(255,255,255,0.16)';
    ctx.lineWidth = Math.max(0.8, u * 0.0025);
    ctx.stroke();
  }

  // 5. 屏幕外框
  if (spec.bezel) {
    const bz = rectFromSpec(box, spec.bezel);
    ctx.save();
    ctx.shadowColor = 'rgba(0,0,0,0.55)';
    ctx.shadowBlur = u * 0.02;
    ctx.shadowOffsetY = u * 0.006;
    rr(ctx, bz.x, bz.y, bz.w, bz.h, u * 0.03);
    ctx.fillStyle = grad(ctx, bz.x, bz.y, bz.x + bz.w, bz.y + bz.h, [
      [0, '#1c1f24'],
      [0.5, pal.bezel],
      [1, '#050607'],
    ]);
    ctx.fill();
    ctx.restore();
    rr(ctx, bz.x, bz.y, bz.w, bz.h, u * 0.03);
    ctx.strokeStyle = 'rgba(255,255,255,0.10)';
    ctx.lineWidth = Math.max(0.8, u * 0.0026);
    ctx.stroke();
  }

  // 6. 屏幕 + 照片
  const sc = rectFromSpec(box, spec.screen);
  drawScreenFrame(ctx, sc, u * 0.012, u, reflection, pal, opts.paintScreen);

  // 7. 按键
  drawButtons(ctx, spec, box, pal);

  // 8. 机身文字
  drawMarks(ctx, spec, box, pal);
}

/** 给某个颜色叠加透明度 */
export { rgba };

/** 实拍机身的黑色剪影（用于绘制柔和的落地投影） */
const silhouetteCache = new Map<string, HTMLCanvasElement>();
export function getDeviceSilhouette(spec: DeviceSpec, img: HTMLImageElement): HTMLCanvasElement {
  const hit = silhouetteCache.get(spec.id);
  if (hit) return hit;
  const w = spec.image?.width || img.naturalWidth || 1;
  const h = spec.image?.height || img.naturalHeight || 1;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const g = c.getContext('2d')!;
  g.drawImage(img, 0, 0, w, h);
  g.globalCompositeOperation = 'source-in';
  g.fillStyle = '#000000';
  g.fillRect(0, 0, w, h);
  silhouetteCache.set(spec.id, c);
  return c;
}
