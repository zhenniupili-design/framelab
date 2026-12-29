import type { FrameSettings, PhotoMeta, ModelMode } from './types';
import { getDevice, getColorway, getDeviceImage, matchDevice } from './devices';
import type { DeviceSpec } from './devices';
import { drawDevice, getDeviceSilhouette, rr } from './devices/draw';
import { FONT_STACKS, PARAM_STACK } from './fonts';
import { rgba, rotateHue, cssColorLuminance } from './color';

export const DESIGN_W = 1600;
export const PREVIEW_W = 1680;

export interface RenderEnv {
  image: CanvasImageSource;
  iw: number;
  ih: number;
  meta: PhotoMeta;
  settings: FrameSettings;
  logo?: HTMLImageElement | null;
  extraImage?: HTMLImageElement | null;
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
  /** 机型行内嵌 Logo（行首）：宽 / 高 / 与文字的间距 */
  inlineLogo?: { w: number; h: number; gap: number };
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

/** 去掉机型名开头的品牌词：`SONY α6000` → `α6000`（让 Logo 替代品牌词） */
export function stripBrandPrefix(text: string, make?: string): string {
  let t = (text || '').trim();
  const brands = ['SONY', 'ALPHA', make || ''].filter(Boolean) as string[];
  for (const b of brands) {
    const esc = b.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const re = new RegExp('^' + esc + '[\\s\\-·]*', 'i');
    if (re.test(t)) {
      t = t.replace(re, '').trim();
      break;
    }
  }
  return t;
}

export interface CaptionBuildOpts {
  /** Logo 宽高比（宽/高），没有 Logo 传 null */
  logoAspect?: number | null;
  logoScale?: number;
  modelMode?: ModelMode;
}

export function buildCaption(
  mctx: CanvasRenderingContext2D,
  settings: FrameSettings,
  meta: PhotoMeta,
  maxW: number,
  opts: CaptionBuildOpts = {},
): CapLayout {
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

  // 机型行：支持把 Logo 内嵌进行首（Logo + 型号 / 仅 Logo）
  const inlineMode = (opts.modelMode || 'text') !== 'text' && !!opts.logoAspect;
  if (c.showModel) {
    if (inlineMode) {
      const aspect = opts.logoAspect || 1;
      const scale = opts.logoScale ?? 1;
      const text = opts.modelMode === 'logoOnly' ? '' : stripBrandPrefix(t.model, meta.make);
      const compute = (size: number) => {
        const lh = size * 0.84 * scale;
        const lw = lh * aspect;
        const gap = text ? size * 0.3 : 0;
        mctx.font = `${c.weight} ${size}px ${stack}`;
        (mctx as any).letterSpacing = `${(c.spacing * size).toFixed(2)}px`;
        const tw = text ? mctx.measureText(text).width : 0;
        return { size, lh, lw, gap, tw, total: lw + gap + tw };
      };
      let m = compute(B);
      if (m.total > maxW && m.total > 0) m = compute(B * (maxW / m.total));
      (mctx as any).letterSpacing = '0px';
      lines.push({
        text,
        size: m.size,
        weight: c.weight,
        spacing: c.spacing,
        opacity: 1,
        color: c.color,
        family: stack,
        width: m.total,
        inlineLogo: { w: m.lw, h: m.lh, gap: m.gap },
      });
    } else {
      push(t.model, B, c.weight, c.spacing, 1, stack);
    }
  }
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
  kind: 'camera' | 'camera-side' | 'split' | 'card' | 'minimal' | 'moments';
  W: number;
  H: number;
  photoDesignW: number;
  portrait?: boolean;
  /** 机身页面包围盒；rot 存在时表示机身旋转了 ±90°（w/h 是旋转后的包围盒） */
  device?: { x: number; y: number; w: number; h: number; spec: DeviceSpec; rot?: 90 | -90 };
  screen?: Rect;
  photo?: Rect;
  photoRadius?: number;
  /** 原图满幅铺底（不投影、不描边） */
  photoFull?: boolean;
  card?: { rect: Rect; radius: number; paper: string };
  caption: CapLayout;
  capBox: Rect;
  capMaxW: number;
  capAlign: 'left' | 'center' | 'right';
  capContentW: number;
  paperLight?: boolean;
  /** 文案旁附加块（Logo / 图片 / 文字）的页面坐标（中心 + 尺寸） */
  sideExtra?: { cx: number; cy: number; w: number; h: number; kind: 'logo' | 'image' | 'text'; text?: ExtraTextBlock };
}

/** 旋转 ±90° 的竖置机身：返回页面包围盒与旋转后的屏幕包围盒 */
function rotatedDevice(dev: DeviceSpec, cx: number, cy: number, localW: number, rot: 90 | -90) {
  const localH = localW / dev.aspect;
  const bboxW = localH;
  const bboxH = localW;
  const box = { x: cx - bboxW / 2, y: cy - bboxH / 2, w: bboxW, h: bboxH };
  const lx = -localW / 2 + dev.screen.x * localW;
  const ly = -localH / 2 + dev.screen.y * localW;
  const lw = dev.screen.w * localW;
  const lh = dev.screen.h * localW;
  const sin = rot === 90 ? 1 : -1;
  // θ=+90°: (x,y)→(-y, x)；θ=-90°: (x,y)→(y, -x)
  const pts = [
    [lx, ly],
    [lx + lw, ly],
    [lx, ly + lh],
    [lx + lw, ly + lh],
  ].map(([x, y]) => [cx - y * sin, cy + x * sin]);
  const xs = pts.map((p) => p[0]);
  const ys = pts.map((p) => p[1]);
  const x0 = Math.min(...xs);
  const y0 = Math.min(...ys);
  return { box, screen: { x: x0, y: y0, w: Math.max(...xs) - x0, h: Math.max(...ys) - y0 } };
}

/* ----------------------------- 附加块 ----------------------------- */

export interface ExtraTextBlock {
  lines: string[];
  px: number;
  lineH: number;
  w: number;
  h: number;
  font: string;
  weight: number;
  spacing: number;
  align: 'left' | 'center' | 'right';
  color: string;
}

/** 解析附加块实际显示的内容：auto = 机型行已内嵌 Logo 时隐藏，否则有 Logo 就显示 Logo */
export function resolveExtraKind(settings: FrameSettings): 'none' | 'logo' | 'image' | 'text' {
  const e = settings.extra;
  const k = e?.kind ?? 'auto';
  if (k === 'none') return 'none';
  if (k === 'logo') return settings.logo.dataUrl ? 'logo' : 'none';
  if (k === 'image') return e.imageUrl ? 'image' : 'none';
  if (k === 'text') return (e.text || '').trim() ? 'text' : 'none';
  const inline = settings.caption.showModel && settings.caption.modelMode !== 'text' && !!settings.logo.dataUrl;
  if (inline) return 'none';
  return settings.logo.dataUrl ? 'logo' : 'none';
}

function measureExtraText(settings: FrameSettings, maxW: number): ExtraTextBlock {
  const e = settings.extra;
  const mctx = getMeasureCtx();
  const raw = (e.text || '').replace(/\r/g, '');
  const lines = raw.split('\n');
  const font = FONT_STACKS[e.textFont] || FONT_STACKS.sans;
  const lhK = e.textLineHeight || 1.35;
  let px = 34 * settings.caption.size * (e.textSize || 1);
  const spacing = e.textSpacing ?? 0.02;
  const weight = e.textWeight || 500;
  const measure = (size: number) => {
    mctx.font = `${weight} ${size}px ${font}`;
    (mctx as any).letterSpacing = `${(spacing * size).toFixed(2)}px`;
    let w = 0;
    for (const ln of lines) {
      const lw = ln ? mctx.measureText(ln).width : 0;
      if (lw > w) w = lw;
    }
    (mctx as any).letterSpacing = '0px';
    return w;
  };
  let w = measure(px);
  const limit = Math.max(40, maxW);
  if (w > limit && w > 0) {
    px = Math.max(6, px * (limit / w));
    w = measure(px);
  }
  const lineH = px * lhK;
  const h = Math.max(1, lines.length) * lineH;
  return {
    lines,
    px,
    lineH,
    w: Math.max(w, 1),
    h,
    font,
    weight,
    spacing,
    align: e.textAlign || 'left',
    color: e.textColor || settings.caption.color,
  };
}

/** 附加块的自然宽高比（供预览命中判断复用） */
export function extraAspectFor(settings: FrameSettings, logo?: HTMLImageElement | null, extra?: HTMLImageElement | null): number {
  const k = resolveExtraKind(settings);
  if (k === 'logo') return logo && logo.naturalWidth ? logo.naturalWidth / Math.max(1, logo.naturalHeight) : 1;
  if (k === 'image') return extra && extra.naturalWidth ? extra.naturalWidth / Math.max(1, extra.naturalHeight) : 1;
  if (k === 'text') {
    const tb = measureExtraText(settings, 1e6);
    return tb.w / Math.max(1, tb.h);
  }
  return 1;
}

/** 自由拖动模式下附加块在页面（设计坐标）里的位置与尺寸 —— 供预览命中判断复用 */
export function freeExtraBox(geoW: number, geoH: number, settings: FrameSettings, aspect: number) {
  const cx = settings.logo.x * geoW;
  const cy = settings.logo.y * geoH;
  if (resolveExtraKind(settings) === 'text') {
    const tb = measureExtraText(settings, 1e6);
    return { cx, cy, w: tb.w, h: tb.h };
  }
  const h = 64 * settings.logo.size;
  const w = h * aspect;
  return { cx, cy, w, h };
}

export function computeGeo(env: RenderEnv): Geo {
  const { settings, iw, ih, meta } = env;
  const mctx = getMeasureCtx();
  const a = iw / ih;
  const dev = getDevice(settings.device.id);
  const c = settings.caption;
  const L = settings.logo;
  const lg = env.logo && L.dataUrl ? env.logo : null;
  const logoAspect = lg ? lg.naturalWidth / Math.max(1, lg.naturalHeight) : null;
  const bopts: CaptionBuildOpts = { logoAspect, logoScale: L.size, modelMode: c.modelMode };
  const extraKind = resolveExtraKind(settings);
  const extraImgAspect =
    env.extraImage && env.extraImage.naturalWidth ? env.extraImage.naturalWidth / Math.max(1, env.extraImage.naturalHeight) : 1;
  const screenFit = settings.device.screenFit === 'contain' ? 'contain' : 'cover';
  /** 屏幕里照片「显示宽度」折算成设计坐标，用于确定导出倍率 */
  const screenPhotoW = (sw: number, sh: number) => {
    const sa = sw / Math.max(1, sh);
    const fitW = a > sa ? sh * a : sw;
    const coverW = a > sa ? sw : sh * a;
    return screenFit === 'cover' ? coverW : fitW;
  };

  // 画幅方向：自动 = 跟随原图横竖；拼接版式则完全由原图比例决定（不在此处判断）
  const portrait =
    settings.layout !== 'moments' &&
    (settings.orientation === 'portrait' || (settings.orientation === 'auto' && a < 1));

  type Res = { w: number; box: null | { w: number; h: number; text?: ExtraTextBlock } };

  /** 文案旁附加块的占位：返回要预留的宽度、附加块尺寸（含内边距） */
  const reserve = (maxW: number): Res => {
    if (extraKind === 'none' || L.pos !== 'caption' || !c.show) return { w: 0, box: null };
    const gap = 30 * c.size;
    if (extraKind === 'text') {
      const tb = measureExtraText(settings, Math.max(60, maxW * 0.42));
      return { w: tb.w + gap, box: { w: tb.w, h: tb.h, text: tb } };
    }
    const aspect = extraKind === 'logo' ? logoAspect || 1 : extraImgAspect;
    let h = 60 * c.size * L.size;
    let w = h * aspect;
    const capW = maxW * 0.36;
    if (w > capW) {
      w = capW;
      h = w / aspect;
    }
    return { w: w + gap, box: { w, h } };
  };

  const att = (maxW: number) => buildCaption(mctx, settings, meta, maxW, bopts);
  const emptyCap = (cap: CapLayout): CapLayout => ({ ...cap, lines: [], h: 0 });

  /** 统一收尾：计算文案旁附加块的位置与玻璃底板宽度 */
  const finish = (g: Geo, res: Res, colMaxW: number): Geo => {
    if (res.box && g.caption.lines.length) {
      const box = res.box;
      let cx: number;
      if (g.capAlign === 'right') cx = g.capBox.x + box.w / 2;
      else cx = g.capBox.x + colMaxW - box.w / 2;
      const cy = g.capBox.y + g.caption.h / 2;
      g.sideExtra = {
        cx,
        cy,
        w: box.w,
        h: box.h,
        kind: extraKind as 'logo' | 'image' | 'text',
        text: box.text,
      };
      g.capContentW = Math.min(colMaxW, g.capContentW + res.w);
    }
    return g;
  };

  const deviceScreen = (bx: number, by: number, w: number): Rect => ({
    x: bx + dev.screen.x * w,
    y: by + dev.screen.y * w,
    w: dev.screen.w * w,
    h: dev.screen.h * w,
  });

  /* ============================== 拼接：两块等大 ============================== */
  /* 原图一块 + 机身一块，两块同宽同高（比例=原图比例）。横图 → 上下叠；竖图 → 左右并排。
     成片横竖由这两块自然拼出；原图永远完整显示、不裁切。 */
  if (settings.layout === 'moments') {
    const horiz = a < 1;
    const bw = horiz ? Math.round(DESIGN_W * a) : DESIGN_W;
    const bh = horiz ? DESIGN_W : Math.round(DESIGN_W / a);
    const W = horiz ? bw * 2 : bw;
    const H = horiz ? bh : bh * 2;
    const first = settings.momentsPhotoFirst;
    const photoRect: Rect = horiz
      ? { x: first ? 0 : bw, y: 0, w: bw, h: bh }
      : { x: 0, y: first ? 0 : bh, w: bw, h: bh };
    const blk: Rect = horiz
      ? { x: first ? bw : 0, y: 0, w: bw, h: bh }
      : { x: 0, y: first ? bh : 0, w: bw, h: bh };

    if (horiz) {
      // 竖图 → 左右并排：机身块为竖向（机身旋转 90° 竖放，文案在下方）
      const padX = Math.round(bw * 0.06);
      const padY = Math.round(bh * 0.045);
      const gapY = Math.round(bh * 0.035);
      const res = reserve(bw - padX * 2);
      const cap = att(bw - padX * 2 - res.w);
      const showCap = c.show && cap.h > 0;
      const rot: 90 | -90 = settings.evfSide === 'left' ? -90 : 90;
      const availH = bh - padY * 2 - (showCap ? cap.h + gapY : 0);
      const localW = Math.max(120, Math.min(Math.round((bw - padX * 2) * dev.aspect), Math.round(availH)));
      const cx = blk.x + bw / 2;
      const topY = blk.y + padY + Math.max(0, Math.round((availH - localW) / 2));
      const rd = rotatedDevice(dev, cx, topY + localW / 2, localW, rot);
      const capY = blk.y + bh - padY - (showCap ? cap.h : 0);
      const geo: Geo = {
        kind: 'moments',
        portrait: true,
        W,
        H,
        photoDesignW: bw,
        device: { x: rd.box.x, y: rd.box.y, w: rd.box.w, h: rd.box.h, spec: dev, rot },
        screen: rd.screen,
        photo: photoRect,
        photoRadius: 0,
        photoFull: true,
        caption: showCap ? cap : emptyCap(cap),
        capBox: { x: blk.x + padX, y: capY, w: bw - padX * 2 - res.w, h: showCap ? cap.h : 0 },
        capMaxW: bw - padX * 2 - res.w,
        capAlign: c.align,
        capContentW: cap.contentW,
      };
      return finish(geo, res, bw - padX * 2);
    }

    // 横图 → 上下叠：机身块为横向（机身居中在左栏，文案在右栏垂直居中）
    const padX = Math.round(bw * 0.045);
    const padY = Math.round(bh * 0.075);
    const leftW = Math.round(bw * 0.54);
    const colX = blk.x + padX + leftW + Math.round(bw * 0.03);
    const colMax = Math.max(160, blk.x + bw - padX - colX);
    const res = reserve(colMax);
    const cap = att(colMax - res.w);
    const showCap = c.show && cap.h > 0;
    let devW: number;
    let devX: number;
    if (showCap) {
      devW = Math.max(260, Math.min(leftW, Math.round((bh - padY * 2) * dev.aspect * 0.96)));
      devX = blk.x + padX + Math.round((leftW - devW) / 2);
    } else {
      devW = Math.max(260, Math.min(Math.round(bw * 0.78), Math.round((bh - padY * 2) * dev.aspect * 0.96)));
      devX = blk.x + Math.round((bw - devW) / 2);
    }
    const devH = devW / dev.aspect;
    const devY = blk.y + Math.round((bh - devH) / 2);
    const capY = blk.y + Math.round((bh - cap.h) / 2);
    const screen = deviceScreen(devX, devY, devW);
    const geo: Geo = {
      kind: 'moments',
      portrait: false,
      W,
      H,
      photoDesignW: bw,
      device: { x: devX, y: devY, w: devW, h: devH, spec: dev },
      screen,
      photo: photoRect,
      photoRadius: 0,
      photoFull: true,
      caption: showCap ? cap : emptyCap(cap),
      capBox: { x: colX, y: capY, w: colMax - res.w, h: showCap ? cap.h : 0 },
      capMaxW: colMax - res.w,
      capAlign: c.align,
      capContentW: cap.contentW,
    };
    return finish(geo, res, colMax);
  }

  /* ============================== 横版 ============================== */
  if (!portrait) {
    const kind: Geo['kind'] = settings.layout === 'camera' && a < 0.92 ? 'camera-side' : settings.layout;

    if (kind === 'camera') {
      const camW = 1436;
      const camH = camW / dev.aspect;
      const camX = (DESIGN_W - camW) / 2;
      const camY = 100;
      const capX = 92;
      const colMax = DESIGN_W - capX * 2;
      const res = reserve(colMax);
      const cap = att(colMax - res.w);
      const showCap = c.show && cap.h > 0;
      const capY = camY + camH + 92;
      const H = showCap ? capY + cap.h + 104 : camY + camH + 108;
      const screen = deviceScreen(camX, camY, camW);
      const photoDesignW = screenPhotoW(screen.w, screen.h);
      const geo: Geo = {
        kind,
        W: DESIGN_W,
        H,
        photoDesignW,
        device: { x: camX, y: camY, w: camW, h: camH, spec: dev },
        screen,
        caption: showCap ? cap : emptyCap(cap),
        capBox: { x: capX, y: capY, w: colMax - res.w, h: showCap ? cap.h : 0 },
        capMaxW: colMax - res.w,
        capAlign: c.align,
        capContentW: cap.contentW,
      };
      return finish(geo, res, colMax);
    }

    if (kind === 'camera-side') {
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
      const res = reserve(camW);
      const cap = att(camW - res.w);
      const showCap = c.show && cap.h > 0;
      const capY = camY + camH + 78;
      const H = Math.max(photoY + photoH, showCap ? capY + cap.h : camY + camH) + 100;
      const geo: Geo = {
        kind,
        W: DESIGN_W,
        H,
        photoDesignW: photoW,
        device: { x: camX, y: camY, w: camW, h: camH, spec: dev },
        screen: deviceScreen(camX, camY, camW),
        photo: { x: photoX, y: photoY, w: photoW, h: photoH },
        photoRadius: 22,
        caption: showCap ? cap : emptyCap(cap),
        capBox: { x: camX, y: capY, w: camW - res.w, h: showCap ? cap.h : 0 },
        capMaxW: camW - res.w,
        capAlign: c.align,
        capContentW: cap.contentW,
      };
      return finish(geo, res, camW);
    }

    if (kind === 'split') {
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
      const colMax = DESIGN_W - capX - 88;
      const res = reserve(colMax);
      const cap = att(colMax - res.w);
      const showCap = c.show && cap.h > 0;
      const H = Math.max(camY + camH, showCap ? camY + cap.h : 0) + 94;
      const geo: Geo = {
        kind,
        W: DESIGN_W,
        H,
        photoDesignW: photoW,
        device: { x: camX, y: camY, w: camW, h: camH, spec: dev },
        screen: deviceScreen(camX, camY, camW),
        photo: { x: photoX, y: photoY, w: photoW, h: photoH },
        photoRadius: 18,
        caption: showCap ? cap : emptyCap(cap),
        capBox: { x: capX, y: camY + 10, w: colMax - res.w, h: showCap ? cap.h : 0 },
        capMaxW: colMax - res.w,
        capAlign: c.align,
        capContentW: cap.contentW,
      };
      return finish(geo, res, colMax);
    }

    if (kind === 'card') {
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
      const colMax = photoW;
      const res = reserve(colMax);
      const cap = att(colMax - res.w);
      const showCap = c.show && cap.h > 0;
      const capY = photoY + photoH + (showCap ? 46 : 0);
      const cardH = cardPad + photoH + (showCap ? 46 + cap.h : 0) + cardPad * 0.9;
      const H = cardY + cardH + 88;
      const darkText = cssColorLuminance(c.color) < 0.36;
      const geo: Geo = {
        kind,
        W: DESIGN_W,
        H,
        photoDesignW: photoW,
        photo: { x: photoX, y: photoY, w: photoW, h: photoH },
        photoRadius: 8,
        card: { rect: { x: cardX, y: cardY, w: cardW, h: cardH }, radius: 22, paper: darkText ? '#f2f0e9' : '#14151a' },
        paperLight: darkText,
        caption: showCap ? cap : emptyCap(cap),
        capBox: { x: photoX, y: capY, w: colMax - res.w, h: showCap ? cap.h : 0 },
        capMaxW: colMax - res.w,
        capAlign: c.align,
        capContentW: cap.contentW,
      };
      return finish(geo, res, colMax);
    }

    // minimal
    let photoW = 1230;
    let photoH = photoW / a;
    if (photoH > 1360) {
      photoH = 1360;
      photoW = photoH * a;
    }
    const photoX = (DESIGN_W - photoW) / 2;
    const photoY = 106;
    const colMax = Math.min(1160, DESIGN_W - 2 * 110);
    const res = reserve(colMax);
    const cap = att(colMax - res.w);
    const showCap = c.show && cap.h > 0;
    const capY = photoY + photoH + 88;
    const H = capY + (showCap ? cap.h : 0) + (showCap ? 104 : 96);
    const geo: Geo = {
      kind: 'minimal',
      W: DESIGN_W,
      H,
      photoDesignW: photoW,
      photo: { x: photoX, y: photoY, w: photoW, h: photoH },
      photoRadius: 22,
      caption: showCap ? cap : emptyCap(cap),
      capBox: { x: (DESIGN_W - colMax) / 2, y: capY, w: colMax - res.w, h: showCap ? cap.h : 0 },
      capMaxW: colMax - res.w,
      capAlign: c.align,
      capContentW: cap.contentW,
    };
    return finish(geo, res, colMax);
  }

  /* ============================== 竖版 ============================== */
  const PW = 1200;

  if (settings.layout === 'camera') {
    const rot: 90 | -90 = settings.evfSide === 'left' ? -90 : 90;
    const localW = 1040;
    const cx = PW / 2;
    const cy = 66 + localW / 2;
    const rd = rotatedDevice(dev, cx, cy, localW, rot);
    const capX = 92;
    const colMax = PW - capX * 2;
    const res = reserve(colMax);
    const cap = att(colMax - res.w);
    const showCap = c.show && cap.h > 0;
    const capY = Math.round(cy + localW / 2) + 76;
    const H = capY + (showCap ? cap.h : 0) + 96;
    const geo: Geo = {
      kind: 'camera',
      portrait: true,
      W: PW,
      H,
      photoDesignW: screenPhotoW(rd.screen.w, rd.screen.h),
      device: { x: rd.box.x, y: rd.box.y, w: rd.box.w, h: rd.box.h, spec: dev, rot },
      screen: rd.screen,
      caption: showCap ? cap : emptyCap(cap),
      capBox: { x: capX, y: capY, w: colMax - res.w, h: showCap ? cap.h : 0 },
      capMaxW: colMax - res.w,
      capAlign: c.align,
      capContentW: cap.contentW,
    };
    return finish(geo, res, colMax);
  }

  if (settings.layout === 'split') {
    const PADX = 72;
    let photoW = PW - PADX * 2;
    let photoH = photoW / a;
    if (photoH > 1200) {
      photoH = 1200;
      photoW = photoH * a;
    }
    const photoX = (PW - photoW) / 2;
    const photoY = 66;
    const devW = PW - PADX * 2;
    const devH = devW / dev.aspect;
    const devX = PADX;
    const devY = photoY + photoH + 58;
    const colMax = PW - PADX * 2;
    const res = reserve(colMax);
    const cap = att(colMax - res.w);
    const showCap = c.show && cap.h > 0;
    const capY = devY + devH + 54;
    const H = capY + (showCap ? cap.h : 0) + 84;
    const geo: Geo = {
      kind: 'split',
      portrait: true,
      W: PW,
      H,
      photoDesignW: photoW,
      device: { x: devX, y: devY, w: devW, h: devH, spec: dev },
      screen: deviceScreen(devX, devY, devW),
      photo: { x: photoX, y: photoY, w: photoW, h: photoH },
      photoRadius: 20,
      caption: showCap ? cap : emptyCap(cap),
      capBox: { x: PADX, y: capY, w: colMax - res.w, h: showCap ? cap.h : 0 },
      capMaxW: colMax - res.w,
      capAlign: c.align,
      capContentW: cap.contentW,
    };
    return finish(geo, res, colMax);
  }

  if (settings.layout === 'card') {
    const cardPad = 52;
    const marginX = 82;
    let photoW = PW - marginX * 2 - cardPad * 2;
    let photoH = photoW / a;
    if (photoH > 1380) {
      photoH = 1380;
      photoW = photoH * a;
    }
    const cardW = photoW + cardPad * 2;
    const cardX = (PW - cardW) / 2;
    const cardY = 78;
    const photoX = cardX + cardPad;
    const photoY = cardY + cardPad;
    const colMax = photoW;
    const res = reserve(colMax);
    const cap = att(colMax - res.w);
    const showCap = c.show && cap.h > 0;
    const capY = photoY + photoH + (showCap ? 44 : 0);
    const cardH = cardPad + photoH + (showCap ? 44 + cap.h : 0) + cardPad * 0.9;
    const H = cardY + cardH + 82;
    const darkText = cssColorLuminance(c.color) < 0.36;
    const geo: Geo = {
      kind: 'card',
      portrait: true,
      W: PW,
      H,
      photoDesignW: photoW,
      photo: { x: photoX, y: photoY, w: photoW, h: photoH },
      photoRadius: 8,
      card: { rect: { x: cardX, y: cardY, w: cardW, h: cardH }, radius: 22, paper: darkText ? '#f2f0e9' : '#14151a' },
      paperLight: darkText,
      caption: showCap ? cap : emptyCap(cap),
      capBox: { x: photoX, y: capY, w: colMax - res.w, h: showCap ? cap.h : 0 },
      capMaxW: colMax - res.w,
      capAlign: c.align,
      capContentW: cap.contentW,
    };
    return finish(geo, res, colMax);
  }

  // minimal（竖版）
  let photoW = 1020;
  let photoH = photoW / a;
  if (photoH > 1400) {
    photoH = 1400;
    photoW = photoH * a;
  }
  const photoX = (PW - photoW) / 2;
  const photoY = 82;
  const colMax = Math.min(1020, PW - 2 * 100);
  const res = reserve(colMax);
  const cap = att(colMax - res.w);
  const showCap = c.show && cap.h > 0;
  const capY = photoY + photoH + 78;
  const H = capY + (showCap ? cap.h : 0) + 96;
  const geo: Geo = {
    kind: 'minimal',
    portrait: true,
    W: PW,
    H,
    photoDesignW: photoW,
    photo: { x: photoX, y: photoY, w: photoW, h: photoH },
    photoRadius: 22,
    caption: showCap ? cap : emptyCap(cap),
    capBox: { x: (PW - colMax) / 2, y: capY, w: colMax - res.w, h: showCap ? cap.h : 0 },
    capMaxW: colMax - res.w,
    capAlign: c.align,
    capContentW: cap.contentW,
  };
  return finish(geo, res, colMax);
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
  const lhK = env.settings.caption.lineHeight;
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
    const lineH = l.size * lhK;
    if (l.inlineLogo) {
      const il = l.inlineLogo;
      // 行首 Logo + 型号文字：logo 与文字视觉中线对齐
      let rowX = tx;
      if (capAlign === 'center') rowX = tx - l.width / 2;
      else if (capAlign === 'right') rowX = tx - l.width;
      const cyRow = y + lineH / 2;
      drawLogoBitmap(ctx, env.logo, rowX, cyRow - il.h / 2, il.w, il.h, {
        mono: env.settings.logo.mono,
        color: l.color,
        opacity: env.settings.logo.opacity,
        rotate: 0,
      });
      if (l.text) {
        ctx.save();
        ctx.globalAlpha = l.opacity;
        ctx.fillStyle = l.color;
        ctx.font = `${l.italic ? 'italic ' : ''}${l.weight} ${l.size.toFixed(2)}px ${l.family}`;
        (ctx as any).letterSpacing = `${(l.spacing * l.size).toFixed(2)}px`;
        ctx.textAlign = 'left';
        ctx.fillText(l.text, rowX + il.w + il.gap, y + (lineH - l.size) * 0.42);
        ctx.restore();
      }
      y += lineH;
      continue;
    }
    ctx.save();
    ctx.globalAlpha = l.opacity;
    ctx.fillStyle = l.color;
    ctx.font = `${l.italic ? 'italic ' : ''}${l.weight} ${l.size.toFixed(2)}px ${l.family}`;
    (ctx as any).letterSpacing = `${(l.spacing * l.size).toFixed(2)}px`;
    ctx.fillText(l.text, tx, y + (lineH - l.size) * 0.42);
    ctx.restore();
    y += lineH;
  }
  (ctx as any).letterSpacing = '0px';
  ctx.restore();
}

/* ----------------------------- Logo ----------------------------- */

const tintCache = new Map<string, HTMLCanvasElement>();

function tintedLogo(img: HTMLImageElement, color: string): HTMLCanvasElement {
  const key = `${img.src.slice(-48)}|${color}|${img.naturalWidth}x${img.naturalHeight}`;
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

/** 在位图层面画一个 Logo（可单色、可旋转、可调透明度） */
function drawLogoBitmap(
  ctx: CanvasRenderingContext2D,
  img: HTMLImageElement | null | undefined,
  x: number,
  y: number,
  w: number,
  h: number,
  opts: { mono: boolean; color: string; opacity: number; rotate?: number },
) {
  if (!img || !img.complete || !img.naturalWidth || w <= 0 || h <= 0) return;
  ctx.save();
  ctx.globalAlpha = Math.max(0, Math.min(1, opts.opacity));
  if (opts.rotate) {
    const cx = x + w / 2;
    const cy = y + h / 2;
    ctx.translate(cx, cy);
    ctx.rotate((opts.rotate * Math.PI) / 180);
    ctx.translate(-cx, -cy);
  }
  if (opts.mono) ctx.drawImage(tintedLogo(img, opts.color), x, y, w, h);
  else ctx.drawImage(img, x, y, w, h);
  ctx.restore();
}

/** 画一张带圆角的图片附加块（可旋转、可调透明度） */
function drawImageExtra(
  ctx: CanvasRenderingContext2D,
  img: HTMLImageElement | null | undefined,
  x: number,
  y: number,
  w: number,
  h: number,
  opts: { opacity: number; rotate?: number; radius?: number },
) {
  if (!img || !img.complete || !img.naturalWidth || w <= 0 || h <= 0) return;
  ctx.save();
  ctx.globalAlpha = Math.max(0, Math.min(1, opts.opacity));
  if (opts.rotate) {
    const cx = x + w / 2;
    const cy = y + h / 2;
    ctx.translate(cx, cy);
    ctx.rotate((opts.rotate * Math.PI) / 180);
    ctx.translate(-cx, -cy);
  }
  const r = Math.max(0, Math.min(w, h) * ((opts.radius ?? 0) / 100));
  if (r > 0.5) {
    rr(ctx, x, y, w, h, r);
    ctx.clip();
  }
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(img, x, y, w, h);
  ctx.restore();
}

/** 画多行文字附加块（以 cx, cy 为中心） */
function drawExtraTextBlock(ctx: CanvasRenderingContext2D, tb: ExtraTextBlock, cx: number, cy: number, settings: FrameSettings) {
  const L = settings.logo;
  ctx.save();
  ctx.globalAlpha = Math.max(0, Math.min(1, L.opacity));
  ctx.translate(cx, cy);
  if (L.rotate) ctx.rotate((L.rotate * Math.PI) / 180);
  ctx.fillStyle = tb.color;
  ctx.font = `${tb.weight} ${tb.px.toFixed(2)}px ${tb.font}`;
  (ctx as any).letterSpacing = `${(tb.spacing * tb.px).toFixed(2)}px`;
  ctx.textBaseline = 'middle';
  ctx.textAlign = tb.align === 'center' ? 'center' : tb.align === 'right' ? 'right' : 'left';
  const x = tb.align === 'center' ? 0 : tb.align === 'right' ? tb.w / 2 : -tb.w / 2;
  const y0 = -tb.h / 2 + tb.lineH / 2;
  for (let i = 0; i < tb.lines.length; i++) {
    ctx.fillText(tb.lines[i], x, y0 + i * tb.lineH);
  }
  (ctx as any).letterSpacing = '0px';
  ctx.restore();
}

function drawExtra(ctx: CanvasRenderingContext2D, geo: Geo, env: RenderEnv) {
  const settings = env.settings;
  const kind = resolveExtraKind(settings);
  if (kind === 'none') return;
  const lg = settings.logo;
  const color = settings.caption.color;
  const e = settings.extra;

  const paint = (cx: number, cy: number, w: number, h: number, tb?: ExtraTextBlock) => {
    if (kind === 'logo') {
      drawLogoBitmap(ctx, env.logo, cx - w / 2, cy - h / 2, w, h, {
        mono: lg.mono,
        color,
        opacity: lg.opacity,
        rotate: lg.rotate,
      });
    } else if (kind === 'image') {
      drawImageExtra(ctx, env.extraImage, cx - w / 2, cy - h / 2, w, h, {
        opacity: lg.opacity,
        rotate: lg.rotate,
        radius: e.imageRadius,
      });
    } else {
      const block = tb ?? measureExtraText(settings, Math.max(80, geo.W * 0.92));
      drawExtraTextBlock(ctx, block, cx, cy, settings);
    }
  };

  // 1) 自由拖动位置
  if (lg.pos === 'free') {
    if (kind === 'text') {
      const tb = measureExtraText(settings, geo.W * 0.9);
      paint(lg.x * geo.W, lg.y * geo.H, tb.w, tb.h, tb);
    } else {
      const aspect = extraAspectFor(settings, env.logo, env.extraImage);
      const b = freeExtraBox(geo.W, geo.H, settings, aspect);
      paint(b.cx, b.cy, b.w, b.h);
    }
    return;
  }

  // 2) 文案旁（自动让位；没有文案位置就不画）
  if (lg.pos === 'caption') {
    const se = geo.sideExtra;
    if (!se) return;
    if (kind === 'text' && se.text) paint(se.cx, se.cy, se.w, se.h, se.text);
    else paint(se.cx, se.cy, se.w, se.h);
    return;
  }

  // 3) 四角 / 画面正中
  const m = 58;
  if (kind === 'text') {
    const tb = measureExtraText(settings, Math.max(80, geo.W - m * 2));
    let cx = m + tb.w / 2;
    let cy = m + tb.h / 2;
    if (lg.pos === 'tr') cx = geo.W - m - tb.w / 2;
    else if (lg.pos === 'bl') cy = geo.H - m - tb.h / 2;
    else if (lg.pos === 'br') {
      cx = geo.W - m - tb.w / 2;
      cy = geo.H - m - tb.h / 2;
    } else if (lg.pos === 'center') {
      cx = geo.W / 2;
      cy = geo.H / 2;
    }
    paint(cx, cy, tb.w, tb.h, tb);
    return;
  }
  const aspect = extraAspectFor(settings, env.logo, env.extraImage);
  const h = 64 * lg.size;
  const w = h * aspect;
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
  paint(x + w / 2, y + h / 2, w, h);
}

/* ----------------------------- 内容 ----------------------------- */

function drawScene(ctx: CanvasRenderingContext2D, geo: Geo, env: RenderEnv, s: number) {
  const { settings, image, iw, ih } = env;

  // 屏幕里的照片：默认铺满屏幕裁切（cover），可选完整显示（contain）
  const screenFit = settings.device.screenFit === 'contain' ? 'contain' : 'cover';
  const paintScreenPhoto = (rect: Rect, radius: number) => {
    if (screenFit === 'contain') {
      drawContainedPhoto(ctx, image, iw, ih, rect, radius, '#050607');
      return;
    }
    ctx.save();
    rr(ctx, rect.x, rect.y, rect.w, rect.h, radius);
    ctx.clip();
    ctx.translate(rect.x, rect.y);
    drawCover(ctx, image, iw, ih, rect.w, rect.h);
    ctx.restore();
  };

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

    if (dev.rot) {
      // 竖版：机身旋转 ±90°，用柔和的椭圆投影
      if (sh > 0.01) {
        ctx.save();
        const cxp = box.x + box.w / 2;
        const cyp = box.y + box.h + 26;
        ctx.translate(cxp, cyp);
        ctx.scale(1, 0.2);
        const g = ctx.createRadialGradient(0, 0, 8, 0, 0, box.w * 1.05);
        g.addColorStop(0, `rgba(0,0,0,${Math.min(0.8, 0.18 + 0.55 * sh).toFixed(3)})`);
        g.addColorStop(0.5, `rgba(0,0,0,${(0.28 * sh).toFixed(3)})`);
        g.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(0, 0, box.w * 1.05, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }
      const localW = box.h;
      const localH = box.w;
      ctx.save();
      ctx.translate(box.x + box.w / 2, box.y + box.h / 2);
      ctx.rotate((dev.rot * Math.PI) / 180);
      drawDevice(ctx, dev.spec, { x: -localW / 2, y: -localH / 2, w: localW, h: localH }, {
        colorway: getColorway(dev.spec, settings.device.colorway),
        reflection: settings.device.reflection,
        glow: settings.device.glow,
        image: devImg,
        paintScreen: (sc) => {
          // 机身旋转 ±90° 时把照片反向转回来，保证成片里屏幕上的照片是正立的
          const scx = sc.x + sc.w / 2;
          const scy = sc.y + sc.h / 2;
          ctx.save();
          ctx.translate(scx, scy);
          ctx.rotate((-(dev.rot as number) * Math.PI) / 180);
          const upright = { x: -sc.h / 2, y: -sc.w / 2, w: sc.h, h: sc.w };
          paintScreenPhoto(upright, 0);
          ctx.restore();
        },
      });
      ctx.restore();
    } else {
      if (sh > 0.01) {
        if (dev.spec.image && devImg) {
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
          paintScreenPhoto(sc, 0);
        },
      });
    }
  }

  // 独立照片（直接绘制）
  if (geo.photo) {
    const p = geo.photo;
    const r = geo.photoRadius ?? 0;
    if (!geo.photoFull) {
      const sh = Math.max(0.28, settings.device.shadow / 100);
      ctx.save();
      ctx.shadowColor = `rgba(0,0,0,${(0.5 * sh).toFixed(3)})`;
      ctx.shadowBlur = 84 * s;
      ctx.shadowOffsetY = 32 * s;
      rr(ctx, p.x, p.y, p.w, p.h, r);
      ctx.fillStyle = 'rgba(0,0,0,0.85)';
      ctx.fill();
      ctx.restore();
    }

    ctx.save();
    rr(ctx, p.x, p.y, p.w, p.h, r);
    ctx.clip();
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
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
    if (!geo.photoFull) {
      // 玻璃反光（仅极简版式）
      const refl = (settings.device.reflection / 100) * 0.45;
      if (refl > 0.01 && geo.kind === 'minimal') {
        const g = ctx.createLinearGradient(p.x, p.y, p.x + p.w * 0.7, p.y + p.h);
        g.addColorStop(0, `rgba(255,255,255,${(0.16 * refl).toFixed(3)})`);
        g.addColorStop(0.4, 'rgba(255,255,255,0)');
        ctx.fillStyle = g;
        ctx.fillRect(p.x, p.y, p.w, p.h);
      }
      const inner = ctx.createLinearGradient(0, p.y, 0, p.y + p.h);
      inner.addColorStop(0, 'rgba(0,0,0,0.14)');
      inner.addColorStop(0.1, 'rgba(0,0,0,0)');
      ctx.fillStyle = inner;
      ctx.fillRect(p.x, p.y, p.w, p.h);
    }
    ctx.restore();

    if (!geo.photoFull) {
      rr(ctx, p.x, p.y, p.w, p.h, r);
      ctx.strokeStyle = 'rgba(255,255,255,0.12)';
      ctx.lineWidth = 1.6;
      ctx.stroke();
    }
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
  if (long > 9600) s *= 9600 / long;
  // 面积安全上限，避免超大画布爆内存
  const area = geo.W * geo.H * s * s;
  const MAX_AREA = 110_000_000;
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

  // 6 附加块（Logo / 图片 / 文字）
  drawExtra(ctx, geo, env);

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
