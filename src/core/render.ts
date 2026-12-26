import type { FrameSettings, PhotoMeta } from './types';
import { getDevice, getColorway, getDeviceImage, matchDevice } from './devices';
import type { DeviceSpec } from './devices';
import { drawDevice, getDeviceSilhouette, rr } from './devices/draw';
import { FONT_STACKS, PARAM_STACK } from './fonts';
import { rgba, rotateHue, cssColorLuminance } from './color';

export const DESIGN_W = 1600;
export const PREVIEW_W = 1320;

export interface RenderEnv {
  image: CanvasImageSource;
  iw: number;
  ih: number;
  meta: PhotoMeta;
  settings: FrameSettings;
  logo?: HTMLImageElement | null;
  deviceImage?: HTMLImageElement | null;
}

interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/* ----------------------------- 文案解析 ----------------------------- */

export interface CaptionTexts {
  model: string;
  lens: string;
  params: string;
  date: string;
  location: string;
  custom: string;
}

export function formatExposure(t?: number): string {
  if (!t || !isFinite(t) || t <= 0) return '';
  if (t >= 1) return `${Number(t.toFixed(1))}s`;
  const denom = Math.round(1 / t);
  return `1/${denom}s`;
}

export function formatFocal(f?: number): string {
  if (!f) return '';
  return `${Math.round(f)}mm`;
}

export function formatFnum(f?: number): string {
  if (!f) return '';
  const v = f >= 10 ? f.toFixed(0) : f.toFixed(1);
  return `f/${v.replace(/\.0$/, '')}`;
}

export function buildParamsText(meta: PhotoMeta): string {
  const parts: string[] = [];
  if (meta.focal) parts.push(formatFocal(meta.focal));
  if (meta.fnum) parts.push(formatFnum(meta.fnum));
  if (meta.exposure) parts.push(formatExposure(meta.exposure));
  if (meta.iso) parts.push(`ISO ${Math.round(meta.iso)}`);
  return parts.join('   ');
}

export function autoModelText(meta: PhotoMeta, fallback: string): string {
  if (meta.model) {
    const id = matchDevice(meta);
    if (id) return getDevice(id).name;
    const make = (meta.make || '').replace(/^(SONY|CANON|NIKON|FUJI|FUJIFILM|PANASONIC|OLYMPUS|LEICA|APPLE|XIAOMI|HUAWEI|SAMSUNG|DJI)\b/i, (m) => m.toUpperCase());
    return `${make} ${meta.model}`.trim();
  }
  return fallback;
}

export function resolveTexts(meta: PhotoMeta, settings: FrameSettings): CaptionTexts {
  const c = settings.caption;
  const dev = getDevice(settings.device.id);
  const autoModel = autoModelText(meta, dev.name);
  const autoDate = [meta.date, meta.time].filter(Boolean).join(' · ');
  return {
    model: (c.model || '').trim() || autoModel,
    lens: (c.lens || '').trim() || meta.lens || '',
    params: (c.params || '').trim() || buildParamsText(meta),
    date: (c.date || '').trim() || autoDate,
    location: (c.location || '').trim() || '',
    custom: (c.custom || '').trim() || '',
  };
}

/* ----------------------------- 文案排版 ----------------------------- */

export interface CapLine {
  text: string;
  size: number;
  weight: number;
  spacing: number;
  opacity: number;
  color: string;
  family: string;
  italic?: boolean;
  width: number;
}

export interface CapLayout {
  lines: CapLine[];
  h: number;
  barH: number;
  barW: number;
  barGap: number;
  contentW: number;
}

let measureCtx: CanvasRenderingContext2D | null = null;
function getMeasureCtx(): CanvasRenderingContext2D {
  if (!measureCtx) {
    const c = document.createElement('canvas');
    c.width = 8;
    c.height = 8;
    measureCtx = c.getContext('2d')!;
  }
  return measureCtx;
}

function measureLine(ctx: CanvasRenderingContext2D, line: Omit<CapLine, 'width'>, maxW: number): CapLine {
  let size = line.size;
  const applyFont = () => {
    ctx.font = `${line.italic ? 'italic ' : ''}${line.weight} ${size}px ${line.family}`;
    (ctx as any).letterSpacing = `${(line.spacing * size).toFixed(2)}px`;
  };
  applyFont();
  let w = ctx.measureText(line.text).width;
  if (w > maxW && w > 0) {
    size = size * (maxW / w);
    applyFont();
    w = ctx.measureText(line.text).width;
  }
  (ctx as any).letterSpacing = '0px';
  return { ...line, size, width: w };
}

export function buildCaption(mctx: CanvasRenderingContext2D, settings: FrameSettings, meta: PhotoMeta, maxW: number): CapLayout {
  const c = settings.caption;
  const t = resolveTexts(meta, settings);
  const fs = c.size;
  const B = 60 * fs;
  const stack = FONT_STACKS[c.font];
  const lines: CapLine[] = [];
  const push = (text: string, size: number, weight: number, spacing: number, opacity: number, family: string, italic = false) => {
    if (!text) return;
    lines.push(measureLine(mctx, { text, size, weight, spacing, opacity, color: c.color, family, italic }, maxW));
  };

  if (c.showModel) push(t.model, B, c.weight, c.spacing, 1, stack);
  if (c.showLens) push(t.lens, B * 0.52, 500, 0.05, 0.74, stack);
  if (c.showParams) push(t.params, B * 0.445, 500, 0.09, 0.9, PARAM_STACK);
  if (c.showDate) push(t.date, B * 0.4, 500, 0.1, 0.6, PARAM_STACK);
  if (c.showLocation) push(t.location, B * 0.42, 500, 0.04, 0.62, stack);
  if (c.showCustom) push(t.custom, B * 0.46, 500, c.spacing, 0.84, stack);

  const barH = 5 * fs;
  const barW = 66 * fs;
  const barGap = 30 * fs;
  const has = lines.length > 0;
  const h = lines.reduce((s, l) => s + l.size * c.lineHeight, 0) + (has ? barH + barGap : 0);
  const contentW = Math.max(0, ...lines.map((l) => l.width), has ? barW : 0);
  return { lines, h, barH, barW, barGap, contentW };
}

/* ----------------------------- 场景几何 ----------------------------- */

export interface Geo {
  kind: 'camera' | 'camera-side' | 'split' | 'card' | 'minimal';
  W: number;
  H: number;
  photoDesignW: number;
  device?: { x: number; y: number; w: number; h: number; spec: DeviceSpec };
  screen?: Rect;
  photo?: Rect;
  photoRadius?: number;
  card?: { rect: Rect; radius: number; paper: string };
  caption: CapLayout;
  capBox: Rect;
  capMaxW: number;
  capAlign: 'left' | 'center' | 'right';
  capContentW: number;
  paperLight?: boolean;
}

export function computeGeo(env: RenderEnv): Geo {
  const { settings, iw, ih, meta } = env;
  const mctx = getMeasureCtx();
  const a = iw / ih;
  const dev = getDevice(settings.device.id);
  const c = settings.caption;
  const kind: Geo['kind'] = settings.layout === 'camera' && a < 0.92 ? 'camera-side' : settings.layout;

  let geo: Geo;

  if (kind === 'camera') {
    const camW = 1436;
    const camH = camW / dev.aspect;
    const camX = (DESIGN_W - camW) / 2;
    const camY = 100;
    const capX = 92;
    const capMaxW = DESIGN_W - capX * 2;
    const cap = buildCaption(mctx, settings, meta, capMaxW);
    const showCap = c.show && cap.h > 0;
    const capY = camY + camH + 92;
    const H = showCap ? capY + cap.h + 104 : camY + camH + 108;
    const screen: Rect = {
      x: camX + dev.screen.x * camW,
      y: camY + dev.screen.y * camW,
      w: dev.screen.w * camW,
      h: dev.screen.h * camW,
    };
    const screenAspect = screen.w / screen.h;
    const photoDesignW = a > screenAspect ? screen.w : screen.h * a;
    geo = {
      kind,
      W: DESIGN_W,
      H,
      photoDesignW,
      device: { x: camX, y: camY, w: camW, h: camH, spec: dev },
      screen,
      caption: showCap ? cap : { ...cap, lines: [], h: 0 },
      capBox: { x: capX, y: capY, w: capMaxW, h: showCap ? cap.h : 0 },
      capMaxW,
      capAlign: c.align,
      capContentW: cap.contentW,
    };
  } else if (kind === 'camera-side') {
    const colGap = 78;
    const minColW = 548;
    const maxPhotoW = DESIGN_W - 88 * 2 - colGap - minColW;
    let photoH = 1180;
    let photoW = photoH * a;
    if (photoW > maxPhotoW) {
      photoW = maxPhotoW;
      photoH = photoW / a;
    }
    const photoX = 88;
    const photoY = 96;
    const colX = photoX + photoW + colGap;
    const colW = DESIGN_W - 88 - colX;
    const camW = Math.min(colW, 660);
    const camH = camW / dev.aspect;
    const camX = colX;
    const camY = 118;
    const capMaxW = camW;
    const cap = buildCaption(mctx, settings, meta, capMaxW);
    const showCap = c.show && cap.h > 0;
    const capY = camY + camH + 78;
    const H = Math.max(photoY + photoH, showCap ? capY + cap.h : camY + camH) + 100;
    geo = {
      kind,
      W: DESIGN_W,
      H,
      photoDesignW: photoW,
      device: { x: camX, y: camY, w: camW, h: camH, spec: dev },
      screen: {
        x: camX + dev.screen.x * camW,
        y: camY + dev.screen.y * camW,
        w: dev.screen.w * camW,
        h: dev.screen.h * camW,
      },
      photo: { x: photoX, y: photoY, w: photoW, h: photoH },
      photoRadius: 22,
      caption: showCap ? cap : { ...cap, lines: [], h: 0 },
      capBox: { x: camX, y: capY, w: capMaxW, h: showCap ? cap.h : 0 },
      capMaxW,
      capAlign: c.align,
      capContentW: cap.contentW,
    };
  } else if (kind === 'split') {
    const PAD = 78;
    const maxPhotoW = DESIGN_W - 2 * PAD;
    let photoW = maxPhotoW;
    let photoH = photoW / a;
    if (photoH > 1160) {
      photoH = 1160;
      photoW = photoH * a;
    }
    const photoX = (DESIGN_W - photoW) / 2;
    const photoY = 94;
    const camW = 780;
    const camH = camW / dev.aspect;
    const camX = 94;
    const camY = photoY + photoH + 72;
    const capX = camX + camW + 58;
    const capMaxW = DESIGN_W - capX - 88;
    const cap = buildCaption(mctx, settings, meta, capMaxW);
    const showCap = c.show && cap.h > 0;
    const H = Math.max(camY + camH, showCap ? camY + cap.h : 0) + 94;
    geo = {
      kind,
      W: DESIGN_W,
      H,
      photoDesignW: photoW,
      device: { x: camX, y: camY, w: camW, h: camH, spec: dev },
      screen: {
        x: camX + dev.screen.x * camW,
        y: camY + dev.screen.y * camW,
        w: dev.screen.w * camW,
        h: dev.screen.h * camW,
      },
      photo: { x: photoX, y: photoY, w: photoW, h: photoH },
      photoRadius: 18,
      caption: showCap ? cap : { ...cap, lines: [], h: 0 },
      capBox: { x: capX, y: camY + 10, w: capMaxW, h: showCap ? cap.h : 0 },
      capMaxW,
      capAlign: c.align,
      capContentW: cap.contentW,
    };
  } else if (kind === 'card') {
    const cardPad = 58;
    let photoW = DESIGN_W - 2 * 102 - cardPad * 2;
    let photoH = photoW / a;
    if (photoH > 1460) {
      photoH = 1460;
      photoW = photoH * a;
    }
    const cardW = photoW + cardPad * 2;
    const cardX = (DESIGN_W - cardW) / 2;
    const cardY = 88;
    const photoX = cardX + cardPad;
    const photoY = cardY + cardPad;
    const capMaxW = photoW;
    const cap = buildCaption(mctx, settings, meta, capMaxW);
    const showCap = c.show && cap.h > 0;
    const capY = photoY + photoH + (showCap ? 46 : 0);
    const cardH = cardPad + photoH + (showCap ? 46 + cap.h : 0) + cardPad * 0.9;
    const H = cardY + cardH + 88;
    const darkText = cssColorLuminance(c.color) < 0.36;
    geo = {
      kind,
      W: DESIGN_W,
      H,
      photoDesignW: photoW,
      photo: { x: photoX, y: photoY, w: photoW, h: photoH },
      photoRadius: 8,
      card: {
        rect: { x: cardX, y: cardY, w: cardW, h: cardH },
        radius: 22,
        paper: darkText ? '#f2f0e9' : '#14151a',
      },
      paperLight: darkText,
      caption: showCap ? cap : { ...cap, lines: [], h: 0 },
      capBox: { x: photoX, y: capY, w: capMaxW, h: showCap ? cap.h : 0 },
      capMaxW,
      capAlign: c.align,
      capContentW: cap.contentW,
    };
  } else {
    // minimal
    let photoW = 1230;
    let photoH = photoW / a;
    if (photoH > 1360) {
      photoH = 1360;
      photoW = photoH * a;
    }
    const photoX = (DESIGN_W - photoW) / 2;
    const photoY = 106;
    const capMaxW = Math.min(1160, DESIGN_W - 2 * 110);
    const cap = buildCaption(mctx, settings, meta, capMaxW);
    const showCap = c.show && cap.h > 0;
    const capY = photoY + photoH + 88;
    const H = capY + (showCap ? cap.h : 0) + (showCap ? 104 : 96);
    geo = {
      kind,
      W: DESIGN_W,
      H,
      photoDesignW: photoW,
      photo: { x: photoX, y: photoY, w: photoW, h: photoH },
      photoRadius: 22,
      caption: showCap ? cap : { ...cap, lines: [], h: 0 },
      capBox: { x: (DESIGN_W - capMaxW) / 2, y: capY, w: capMaxW, h: showCap ? cap.h : 0 },
      capMaxW,
      capAlign: c.align,
      capContentW: cap.contentW,
    };
  }

  // 若 Logo 放在文案区，把宽度计入内容宽（用于玻璃底板）
  if (env.logo && settings.logo.pos === 'caption' && geo.caption.lines.length) {
    const lw = logoSize(env.logo, geo.caption, settings).w;
    geo.capContentW = Math.min(geo.capMaxW, geo.capContentW + lw + 56);
  }
  return geo;
}

function logoSize(img: HTMLImageElement, cap: CapLayout, settings: FrameSettings) {
  const h = 60 * settings.caption.size * settings.logo.size;
  const w = (img.naturalWidth / Math.max(1, img.naturalHeight)) * h;
  return { w, h };
}

/* ----------------------------- 基础绘制 ----------------------------- */

function drawCover(g: CanvasRenderingContext2D, img: CanvasImageSource, iw: number, ih: number, w: number, h: number) {
  const ar = w / h;
  const iar = iw / ih;
  let sx = 0;
  let sy = 0;
  let sw = iw;
  let sh = ih;
  if (iar > ar) {
    sw = ih * ar;
    sx = (iw - sw) / 2;
  } else {
    sh = iw / ar;
    sy = (ih - sh) / 2;
  }
  g.drawImage(img, sx, sy, sw, sh, 0, 0, w, h);
}

function drawContainedPhoto(
  ctx: CanvasRenderingContext2D,
  img: CanvasImageSource,
  iw: number,
  ih: number,
  rect: Rect,
  radius: number,
  bgFill: string,
) {
  const a = iw / ih;
  const ra = rect.w / rect.h;
  let dw: number;
  let dh: number;
  if (a > ra) {
    dw = rect.w;
    dh = dw / a;
  } else {
    dh = rect.h;
    dw = dh * a;
  }
  const dx = rect.x + (rect.w - dw) / 2;
  const dy = rect.y + (rect.h - dh) / 2;
  ctx.save();
  rr(ctx, rect.x, rect.y, rect.w, rect.h, radius);
  ctx.clip();
  ctx.fillStyle = bgFill;
  ctx.fillRect(rect.x, rect.y, rect.w, rect.h);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(img, dx, dy, dw, dh);
  ctx.restore();
}

/* ----------------------------- 背景 ----------------------------- */

function paintBackdrop(ctx: CanvasRenderingContext2D, env: RenderEnv, s: number, sY: number) {
  const { settings, image, iw, ih } = env;
  const bg = settings.bg;
  const W = ctx.canvas.width;
  const H = ctx.canvas.height;
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  if (bg.mode === 'solid') {
    ctx.fillStyle = bg.solid;
    ctx.fillRect(0, 0, W, H);
    ctx.restore();
    ctx.setTransform(s, 0, 0, sY, 0, 0);
    return;
  }
  if (bg.mode === 'gradient') {
    const ang = (bg.angle * Math.PI) / 180;
    const cx = W / 2;
    const cy = H / 2;
    const r = Math.hypot(W, H) / 2;
    const g = ctx.createLinearGradient(cx - Math.cos(ang) * r, cy - Math.sin(ang) * r, cx + Math.cos(ang) * r, cy + Math.sin(ang) * r);
    g.addColorStop(0, bg.from);
    g.addColorStop(1, bg.to);
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, H);
    ctx.restore();
    ctx.setTransform(s, 0, 0, sY, 0, 0);
    return;
  }
  // blur / glass
  const sw = Math.max(64, Math.min(440, W));
  const sh = Math.max(1, Math.round((sw * H) / W));
  const c1 = document.createElement('canvas');
  c1.width = sw;
  c1.height = sh;
  const g1 = c1.getContext('2d')!;
  drawCover(g1, image, iw, ih, sw, sh);

  const c2 = document.createElement('canvas');
  c2.width = sw;
  c2.height = sh;
  const g2 = c2.getContext('2d')!;
  const rad = Math.max(0.4, (bg.blur / 100) * 26);
  g2.filter = `blur(${rad.toFixed(2)}px) brightness(${(1 + bg.brightness / 100).toFixed(3)}) saturate(${(1 + bg.saturation / 100).toFixed(3)})`;
  const ov = 0.12;
  g2.drawImage(c1, -sw * ov, -sh * ov, sw * (1 + ov * 2), sh * (1 + ov * 2));

  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(c2, 0, 0, W, H);
  if (bg.dim > 0) {
    ctx.fillStyle = `rgba(5,6,8,${((bg.dim / 100) * 0.82).toFixed(3)})`;
    ctx.fillRect(0, 0, W, H);
  }
  ctx.restore();
  ctx.setTransform(s, 0, 0, sY, 0, 0);
}

function paintAurora(ctx: CanvasRenderingContext2D, geo: Geo, settings: FrameSettings, strength: number) {
  const k = strength / 100;
  if (k <= 0.005) return;
  const accents = settings.accent;
  const blobs = [
    { x: 0.1, y: 0.12, r: 0.66, deg: 0, s: 1, l: 0.58, a: 0.55 },
    { x: 0.92, y: 0.2, r: 0.56, deg: 112, s: 0.9, l: 0.55, a: 0.4 },
    { x: 0.62, y: 0.96, r: 0.68, deg: -68, s: 0.85, l: 0.55, a: 0.36 },
    { x: 0.26, y: 0.72, r: 0.5, deg: 196, s: 0.8, l: 0.6, a: 0.26 },
  ];
  ctx.save();
  ctx.globalCompositeOperation = 'screen';
  for (const b of blobs) {
    const cx = b.x * geo.W;
    const cy = b.y * geo.H;
    const R = b.r * geo.W;
    const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, R);
    g.addColorStop(0, rotateHue(accents, b.deg, { s: b.s, l: b.l, a: b.a * k }));
    g.addColorStop(0.5, rotateHue(accents, b.deg, { s: b.s, l: b.l, a: b.a * k * 0.34 }));
    g.addColorStop(1, rotateHue(accents, b.deg, { s: b.s, l: b.l, a: 0 }));
    ctx.fillStyle = g;
    ctx.fillRect(cx - R, cy - R, R * 2, R * 2);
  }
  ctx.restore();
}

function paintGlassSheet(ctx: CanvasRenderingContext2D, geo: Geo, k: number) {
  if (k <= 0.01) return;
  const x = 46;
  const y = 46;
  const w = geo.W - 92;
  const h = geo.H - 92;
  const r = 62;
  ctx.save();
  rr(ctx, x, y, w, h, r);
  const fill = ctx.createLinearGradient(x, y, x + w, y + h);
  fill.addColorStop(0, `rgba(255,255,255,${(0.1 * k).toFixed(3)})`);
  fill.addColorStop(0.5, `rgba(255,255,255,${(0.025 * k).toFixed(3)})`);
  fill.addColorStop(1, `rgba(255,255,255,${(0.055 * k).toFixed(3)})`);
  ctx.fillStyle = fill;
  ctx.fill();

  const st = ctx.createLinearGradient(x, y, x + w, y + h);
  st.addColorStop(0, `rgba(255,255,255,${(0.6 * k).toFixed(3)})`);
  st.addColorStop(0.3, `rgba(255,255,255,${(0.1 * k).toFixed(3)})`);
  st.addColorStop(0.68, `rgba(255,255,255,${(0.05 * k).toFixed(3)})`);
  st.addColorStop(1, `rgba(255,255,255,${(0.34 * k).toFixed(3)})`);
  ctx.strokeStyle = st;
  ctx.lineWidth = 2.4;
  ctx.stroke();

  ctx.save();
  rr(ctx, x + 2, y + 2, w - 4, h - 4, r - 2);
  ctx.clip();
  const hl = ctx.createLinearGradient(0, y, 0, y + geo.H * 0.34);
  hl.addColorStop(0, `rgba(255,255,255,${(0.16 * k).toFixed(3)})`);
  hl.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = hl;
  ctx.fillRect(x, y, w, geo.H * 0.34);

  ctx.globalCompositeOperation = 'screen';
  ctx.translate(x + w * 0.66, y + h * 0.06);
  ctx.rotate(-0.52);
  const sw = ctx.createLinearGradient(-w * 0.42, 0, w * 0.42, 0);
  sw.addColorStop(0, 'rgba(255,255,255,0)');
  sw.addColorStop(0.5, `rgba(255,255,255,${(0.08 * k).toFixed(3)})`);
  sw.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = sw;
  ctx.fillRect(-w * 0.42, -h * 0.02, w * 0.84, h * 0.3);
  ctx.restore();

  ctx.save();
  rr(ctx, x, y, w, h, r);
  ctx.strokeStyle = `rgba(255,255,255,${(0.05 * k).toFixed(3)})`;
  ctx.lineWidth = 12;
  ctx.stroke();
  ctx.restore();
  ctx.restore();
}

function paintGlassPanel(ctx: CanvasRenderingContext2D, geo: Geo, k: number, dark: boolean) {
  if (k <= 0.01 || !geo.caption.lines.length) return;
  const padX = 46;
  const padY = 34;
  const cw = geo.capContentW;
  const maxW = geo.capMaxW;
  let x: number;
  if (geo.capAlign === 'left') x = geo.capBox.x - padX;
  else if (geo.capAlign === 'right') x = geo.capBox.x + maxW - cw - padX;
  else x = geo.capBox.x + maxW / 2 - cw / 2 - padX;
  const y = geo.capBox.y - padY;
  const w = cw + padX * 2;
  const h = geo.caption.h + padY * 2;
  const r = Math.min(34, h / 2);

  ctx.save();
  ctx.shadowColor = 'rgba(0,0,0,0.35)';
  ctx.shadowBlur = 40;
  ctx.shadowOffsetY = 16;
  rr(ctx, x, y, w, h, r);
  ctx.fillStyle = dark ? `rgba(255,255,255,${(0.1 * k).toFixed(3)})` : `rgba(12,14,18,${(0.42 * k).toFixed(3)})`;
  ctx.fill();
  ctx.restore();

  rr(ctx, x, y, w, h, r);
  const st = ctx.createLinearGradient(x, y, x + w, y + h);
  st.addColorStop(0, `rgba(255,255,255,${(0.62 * k).toFixed(3)})`);
  st.addColorStop(0.4, `rgba(255,255,255,${(0.1 * k).toFixed(3)})`);
  st.addColorStop(1, `rgba(255,255,255,${(0.28 * k).toFixed(3)})`);
  ctx.strokeStyle = st;
  ctx.lineWidth = 2;
  ctx.stroke();

  ctx.save();
  rr(ctx, x, y, w, h, r);
  ctx.clip();
  const hl = ctx.createLinearGradient(0, y, 0, y + h * 0.55);
  hl.addColorStop(0, `rgba(255,255,255,${(0.22 * k).toFixed(3)})`);
  hl.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = hl;
  ctx.fillRect(x, y, w, h * 0.55);
  ctx.restore();
}

/* ----------------------------- 文案绘制 ----------------------------- */

function drawCaption(ctx: CanvasRenderingContext2D, geo: Geo, env: RenderEnv) {
  const cap = geo.caption;
  if (!cap.lines.length) return;
  const { capBox, capAlign, capMaxW } = geo;
  const fs = env.settings.caption.size;
  let y = capBox.y;

  // 装饰条
  const barH = cap.barH;
  const barW = cap.barW;
  let bx = capBox.x;
  if (capAlign === 'center') bx = capBox.x + capMaxW / 2 - barW / 2;
  else if (capAlign === 'right') bx = capBox.x + capMaxW - barW;
  ctx.save();
  ctx.fillStyle = env.settings.accent;
  rr(ctx, bx, y, barW, barH, barH / 2);
  ctx.fill();
  ctx.restore();
  y += barH + cap.barGap;

  let tx = capBox.x;
  if (capAlign === 'center') tx = capBox.x + capMaxW / 2;
  else if (capAlign === 'right') tx = capBox.x + capMaxW;
  ctx.save();
  ctx.textAlign = capAlign === 'center' ? 'center' : capAlign === 'right' ? 'right' : 'left';
  ctx.textBaseline = 'top';
  for (const l of cap.lines) {
    ctx.save();
    ctx.globalAlpha = l.opacity;
    ctx.fillStyle = l.color;
    ctx.font = `${l.italic ? 'italic ' : ''}${l.weight} ${l.size.toFixed(2)}px ${l.family}`;
    (ctx as any).letterSpacing = `${(l.spacing * l.size).toFixed(2)}px`;
    ctx.fillText(l.text, tx, y + (l.size * env.settings.caption.lineHeight - l.size) * 0.42);
    ctx.restore();
    y += l.size * env.settings.caption.lineHeight;
  }
  (ctx as any).letterSpacing = '0px';
  ctx.restore();
  void fs;
}

/* ----------------------------- Logo ----------------------------- */

const tintCache = new Map<string, HTMLCanvasElement>();

function tintedLogo(img: HTMLImageElement, color: string): HTMLCanvasElement {
  const key = `${img.src.length}:${img.src.slice(-40)}|${color}|${img.naturalWidth}x${img.naturalHeight}`;
  const hit = tintCache.get(key);
  if (hit) return hit;
  const c = document.createElement('canvas');
  c.width = Math.max(1, img.naturalWidth);
  c.height = Math.max(1, img.naturalHeight);
  const g = c.getContext('2d')!;
  g.drawImage(img, 0, 0);
  g.globalCompositeOperation = 'source-in';
  g.fillStyle = color;
  g.fillRect(0, 0, c.width, c.height);
  if (tintCache.size > 24) tintCache.clear();
  tintCache.set(key, c);
  return c;
}

function drawLogo(ctx: CanvasRenderingContext2D, geo: Geo, env: RenderEnv) {
  const img = env.logo;
  const lg = env.settings.logo;
  if (!img || !lg.dataUrl) return;
  const drawOne = (x: number, y: number, w: number, h: number) => {
    ctx.save();
    ctx.globalAlpha = Math.max(0, Math.min(1, lg.opacity));
    if (lg.mono) {
      ctx.drawImage(tintedLogo(img, env.settings.caption.color), x, y, w, h);
    } else {
      ctx.drawImage(img, x, y, w, h);
    }
    ctx.restore();
  };
  if (lg.pos === 'caption' && geo.caption.lines.length) {
    const { w, h } = logoSize(img, geo.caption, env.settings);
    const y = geo.capBox.y + geo.caption.h / 2 - h / 2;
    let x: number;
    if (geo.capAlign === 'left') x = geo.capBox.x + geo.capMaxW - w;
    else if (geo.capAlign === 'right') x = geo.capBox.x;
    else x = geo.capBox.x + geo.capMaxW - w;
    drawOne(x, y, w, h);
    return;
  }
  if (lg.pos === 'caption') return;
  const h = 64 * lg.size;
  const w = (img.naturalWidth / Math.max(1, img.naturalHeight)) * h;
  const m = 58;
  let x = m;
  let y = m;
  if (lg.pos === 'tr') x = geo.W - m - w;
  else if (lg.pos === 'bl') y = geo.H - m - h;
  else if (lg.pos === 'br') {
    x = geo.W - m - w;
    y = geo.H - m - h;
  } else if (lg.pos === 'center') {
    x = geo.W / 2 - w / 2;
    y = geo.H / 2 - h / 2;
  }
  drawOne(x, y, w, h);
}

/* ----------------------------- 内容 ----------------------------- */

function drawScene(ctx: CanvasRenderingContext2D, geo: Geo, env: RenderEnv, s: number) {
  const { settings, image, iw, ih } = env;

  // 纸卡底色（先于照片绘制）
  if (geo.card) {
    const { rect, radius, paper } = geo.card;
    ctx.save();
    ctx.shadowColor = 'rgba(0,0,0,0.55)';
    ctx.shadowBlur = 80 * s;
    ctx.shadowOffsetY = 30 * s;
    rr(ctx, rect.x, rect.y, rect.w, rect.h, radius);
    ctx.fillStyle = paper;
    ctx.fill();
    ctx.restore();

    ctx.save();
    rr(ctx, rect.x, rect.y, rect.w, rect.h, radius);
    ctx.clip();
    // 纸面微纹理
    const g = ctx.createLinearGradient(rect.x, rect.y, rect.x + rect.w, rect.y + rect.h);
    g.addColorStop(0, geo.paperLight ? 'rgba(255,255,255,0.65)' : 'rgba(255,255,255,0.07)');
    g.addColorStop(1, geo.paperLight ? 'rgba(0,0,0,0.05)' : 'rgba(0,0,0,0.35)');
    ctx.fillStyle = g;
    ctx.fillRect(rect.x, rect.y, rect.w, rect.h);
    ctx.restore();
    rr(ctx, rect.x, rect.y, rect.w, rect.h, radius);
    ctx.strokeStyle = geo.paperLight ? 'rgba(0,0,0,0.10)' : 'rgba(255,255,255,0.10)';
    ctx.lineWidth = 1.6;
    ctx.stroke();
  }

  // 设备
  if (geo.device) {
    const dev = geo.device;
    const box = { x: dev.x, y: dev.y, w: dev.w, h: dev.h };
    const glow = settings.device.glow / 100;
    if (glow > 0.01 && geo.screen) {
      const cx = geo.screen.x + geo.screen.w / 2;
      const cy = geo.screen.y + geo.screen.h / 2;
      const R = Math.max(geo.screen.w, geo.screen.h) * 1.25;
      ctx.save();
      ctx.globalCompositeOperation = 'screen';
      const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, R);
      g.addColorStop(0, rgba(settings.accent, 0.24 * glow));
      g.addColorStop(0.45, rgba(settings.accent, 0.08 * glow));
      g.addColorStop(1, rgba(settings.accent, 0));
      ctx.fillStyle = g;
      ctx.fillRect(cx - R, cy - R, R * 2, R * 2);
      ctx.restore();
    }
    const sh = settings.device.shadow / 100;
    const devImg = env.deviceImage ?? getDeviceImage(dev.spec.id);
    if (sh > 0.01) {
      if (dev.spec.image && devImg) {
        // 实拍机身：用机身剪影做柔和投影
        try {
          const sil = getDeviceSilhouette(dev.spec, devImg);
          ctx.save();
          ctx.globalAlpha = Math.min(0.85, 0.28 + 0.55 * sh);
          ctx.filter = `blur(${Math.max(2, Math.round(26 * s * (0.6 + sh * 0.6)))}px)`;
          ctx.drawImage(sil, box.x + box.w * 0.006, box.y + box.h * 0.055, box.w, box.h);
          ctx.restore();
        } catch (_) {}
      } else {
        ctx.save();
        ctx.shadowColor = `rgba(0,0,0,${(0.62 * sh).toFixed(3)})`;
        ctx.shadowBlur = 100 * s * (0.35 + sh * 0.65);
        ctx.shadowOffsetY = 40 * s;
        rr(ctx, box.x + box.w * 0.015, box.y + box.h * 0.07, box.w * 0.97, box.h * 0.93, box.w * 0.082);
        ctx.fillStyle = 'rgba(8,9,11,0.94)';
        ctx.fill();
        ctx.restore();
      }
    }
    drawDevice(ctx, dev.spec, box, {
      colorway: getColorway(dev.spec, settings.device.colorway),
      reflection: settings.device.reflection,
      glow: settings.device.glow,
      image: devImg,
      paintScreen: (sc) => {
        drawContainedPhoto(ctx, image, iw, ih, sc, 0, '#050607');
      },
    });
  }

  if (geo.photo) {
    const p = geo.photo;
    const r = geo.photoRadius ?? 0;
    const sh = Math.max(0.28, settings.device.shadow / 100);
    ctx.save();
    ctx.shadowColor = `rgba(0,0,0,${(0.5 * sh).toFixed(3)})`;
    ctx.shadowBlur = 84 * s;
    ctx.shadowOffsetY = 32 * s;
    rr(ctx, p.x, p.y, p.w, p.h, r);
    ctx.fillStyle = 'rgba(0,0,0,0.85)';
    ctx.fill();
    ctx.restore();

    ctx.save();
    rr(ctx, p.x, p.y, p.w, p.h, r);
    ctx.clip();
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    // 照片与 rect 等比，直接铺满；若比例略有偏差按 cover 处理
    const ra = p.w / p.h;
    const ia = iw / ih;
    if (Math.abs(ra - ia) < 0.004) {
      ctx.drawImage(image, p.x, p.y, p.w, p.h);
    } else {
      let dw = p.w;
      let dh = p.h;
      if (ia > ra) dw = p.h * ia;
      else dh = p.w / ia;
      ctx.drawImage(image, p.x + (p.w - dw) / 2, p.y + (p.h - dh) / 2, dw, dh);
    }
    // 玻璃反光（借用设备反光强度的一半）
    const refl = (settings.device.reflection / 100) * 0.45;
    if (refl > 0.01 && geo.kind === 'minimal') {
      const g = ctx.createLinearGradient(p.x, p.y, p.x + p.w * 0.7, p.y + p.h);
      g.addColorStop(0, `rgba(255,255,255,${(0.16 * refl).toFixed(3)})`);
      g.addColorStop(0.4, 'rgba(255,255,255,0)');
      ctx.fillStyle = g;
      ctx.fillRect(p.x, p.y, p.w, p.h);
    }
    // 内阴影
    const inner = ctx.createLinearGradient(0, p.y, 0, p.y + p.h);
    inner.addColorStop(0, 'rgba(0,0,0,0.14)');
    inner.addColorStop(0.1, 'rgba(0,0,0,0)');
    ctx.fillStyle = inner;
    ctx.fillRect(p.x, p.y, p.w, p.h);
    ctx.restore();

    rr(ctx, p.x, p.y, p.w, p.h, r);
    ctx.strokeStyle = 'rgba(255,255,255,0.12)';
    ctx.lineWidth = 1.6;
    ctx.stroke();
  }
}

function paintLightLeak(ctx: CanvasRenderingContext2D, geo: Geo, settings: FrameSettings) {
  const k = settings.effects.film / 100;
  if (k <= 0.01) return;
  ctx.save();
  ctx.globalCompositeOperation = 'screen';
  const g = ctx.createRadialGradient(geo.W * 0.97, geo.H * 0.03, 0, geo.W * 0.97, geo.H * 0.03, geo.W * 0.78);
  g.addColorStop(0, `rgba(255,176,96,${(0.4 * k).toFixed(3)})`);
  g.addColorStop(0.35, `rgba(255,124,62,${(0.15 * k).toFixed(3)})`);
  g.addColorStop(1, 'rgba(255,90,40,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, geo.W, geo.H);
  const g2 = ctx.createRadialGradient(geo.W * 0.05, geo.H * 0.95, 0, geo.W * 0.05, geo.H * 0.95, geo.W * 0.62);
  g2.addColorStop(0, `rgba(96,142,255,${(0.2 * k).toFixed(3)})`);
  g2.addColorStop(1, 'rgba(96,142,255,0)');
  ctx.fillStyle = g2;
  ctx.fillRect(0, 0, geo.W, geo.H);
  ctx.restore();
}

let noiseTile: HTMLCanvasElement | null = null;
function getNoiseTile(): HTMLCanvasElement {
  if (noiseTile) return noiseTile;
  const n = 256;
  const c = document.createElement('canvas');
  c.width = c.height = n;
  const g = c.getContext('2d')!;
  const id = g.createImageData(n, n);
  let seed = 20261226;
  const rnd = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  for (let i = 0; i < n * n; i++) {
    const v = Math.floor(rnd() * 255);
    id.data[i * 4] = v;
    id.data[i * 4 + 1] = v;
    id.data[i * 4 + 2] = v;
    id.data[i * 4 + 3] = 255;
  }
  g.putImageData(id, 0, 0);
  noiseTile = c;
  return c;
}

function paintGrainVignette(ctx: CanvasRenderingContext2D, geo: Geo, settings: FrameSettings) {
  const W = ctx.canvas.width;
  const H = ctx.canvas.height;
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  const grain = settings.bg.grain / 100;
  if (grain > 0.01) {
    const tile = getNoiseTile();
    const pat = ctx.createPattern(tile, 'repeat');
    if (pat) {
      ctx.globalCompositeOperation = 'overlay';
      ctx.globalAlpha = grain * 0.34;
      ctx.fillStyle = pat;
      ctx.fillRect(0, 0, W, H);
    }
  }
  ctx.globalCompositeOperation = 'source-over';
  ctx.globalAlpha = 1;
  const vig = settings.bg.vignette / 100;
  if (vig > 0.01) {
    const cx = W / 2;
    const cy = H / 2;
    const R = Math.hypot(W, H) * 0.56;
    const g = ctx.createRadialGradient(cx, cy, R * 0.5, cx, cy, R);
    g.addColorStop(0, 'rgba(0,0,0,0)');
    g.addColorStop(0.65, `rgba(0,0,0,${(0.22 * vig).toFixed(3)})`);
    g.addColorStop(1, `rgba(0,0,0,${(0.72 * vig).toFixed(3)})`);
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, H);
  }
  ctx.restore();
}

/* ----------------------------- 总装 ----------------------------- */

export function glassStrength(settings: FrameSettings): number {
  if (settings.bg.mode === 'glass') return Math.max(0.42, settings.effects.glass / 100);
  return settings.effects.glass / 100;
}

export function exportScale(geo: Geo, env: RenderEnv): number {
  const ex = env.settings.export;
  if (ex.longSide && ex.longSide > 0) return ex.longSide / Math.max(geo.W, geo.H);
  const desired = Math.min(Math.max(env.iw, 1600), 3600);
  let s = desired / Math.max(1, geo.photoDesignW);
  const long = Math.max(geo.W, geo.H) * s;
  if (long > 8600) s *= 8600 / long;
  // 面积安全上限，避免超大画布爆内存
  const area = geo.W * geo.H * s * s;
  const MAX_AREA = 96_000_000;
  if (area > MAX_AREA) s *= Math.sqrt(MAX_AREA / area);
  return s;
}

export interface RenderResult {
  canvas: HTMLCanvasElement;
  geo: Geo;
  scale: number;
}

export function renderToCanvas(env: RenderEnv, opts: { preview?: boolean; scale?: number; canvas?: HTMLCanvasElement } = {}): RenderResult {
  const geo = computeGeo(env);
  let s: number;
  if (opts.scale) s = opts.scale;
  else if (opts.preview) s = PREVIEW_W / geo.W;
  else s = exportScale(geo, env);

  const cw = Math.max(2, Math.round(geo.W * s));
  const ch = Math.max(2, Math.round(geo.H * s));
  const sY = ch / geo.H;
  const canvas = opts.canvas ?? document.createElement('canvas');
  if (canvas.width !== cw) canvas.width = cw;
  if (canvas.height !== ch) canvas.height = ch;
  const ctx = canvas.getContext('2d')!;
  const settings = env.settings;

  // 1 背景
  paintBackdrop(ctx, env, s, sY);
  ctx.setTransform(s, 0, 0, sY, 0, 0);

  // 2 极光色晕
  const auroraK = settings.bg.mode === 'glass' ? Math.max(settings.bg.aurora, 46) : settings.bg.aurora;
  paintAurora(ctx, geo, settings, auroraK);

  // 3 液态玻璃大底板
  const gs = glassStrength(settings);
  if (settings.bg.mode === 'glass') paintGlassSheet(ctx, geo, gs);

  // 4 主体内容
  drawScene(ctx, geo, env, s);

  // 5 文案底板与文案
  const darkText = cssColorLuminance(settings.caption.color) < 0.36;
  paintGlassPanel(ctx, geo, gs, !darkText);
  drawCaption(ctx, geo, env);

  // 6 Logo
  drawLogo(ctx, geo, env);

  // 7 漏光
  paintLightLeak(ctx, geo, settings);

  // 8 颗粒 / 暗角
  paintGrainVignette(ctx, geo, settings);

  return { canvas, geo, scale: s };
}

/* ----------------------------- 导出 ----------------------------- */

export function renderAtLongSide(env: RenderEnv, longSide: number): RenderResult {
  const geo = computeGeo(env);
  const s = longSide / Math.max(geo.W, geo.H);
  return renderToCanvas(env, { scale: s });
}

export function renderToBlob(env: RenderEnv, format: 'jpeg' | 'png' | 'webp', quality: number): Promise<{ blob: Blob; width: number; height: number; geo: Geo }> {
  const { canvas, geo, scale } = renderToCanvas(env, {});
  const mime = format === 'png' ? 'image/png' : format === 'webp' ? 'image/webp' : 'image/jpeg';
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (!blob) {
          reject(new Error('导出失败：浏览器无法生成图片'));
          return;
        }
        resolve({ blob, width: canvas.width, height: canvas.height, geo });
      },
      mime,
      format === 'png' ? undefined : Math.max(0.5, Math.min(1, quality)),
    );
  });
}
