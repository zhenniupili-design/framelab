/** 全局设置与数据结构定义 */

export type LayoutId = 'camera' | 'split' | 'card' | 'minimal' | 'moments';
export type BgMode = 'blur' | 'glass' | 'solid' | 'gradient';
export type FontKey = 'sans' | 'grotesk' | 'serif' | 'mono' | 'system';
export type Align = 'left' | 'center' | 'right';
export type LogoPos = 'caption' | 'tl' | 'tr' | 'bl' | 'br' | 'center' | 'free';
/** auto = 跟随原图横竖；landscape / portrait = 强制 */
export type Orientation = 'auto' | 'landscape' | 'portrait';
export type ModelMode = 'text' | 'logo' | 'logoOnly';
/** 附加块内容：auto 智能（机型行内嵌 Logo 时隐藏，否则显示 Logo） */
export type ExtraKind = 'auto' | 'none' | 'logo' | 'image' | 'text';

export interface PhotoMeta {
  make?: string;
  model?: string;
  lens?: string;
  focal?: number;
  fnum?: number;
  exposure?: number;
  iso?: number;
  date?: string; // 2026.12.26
  time?: string; // 18:32
  lat?: number;
  lng?: number;
}

export interface FrameSettings {
  /** 设置结构版本，用于旧数据迁移 */
  schemaV?: number;
  layout: LayoutId;
  /** 成片方向：自动（跟原图）/ 横版 / 竖版（竖版机身旋转 90°） */
  orientation: Orientation;
  /** 竖版 / 拼接为侧边块时机身取景器在右 / 在左 */
  evfSide: 'right' | 'left';
  /** 拼接版式：原图是否在前（横图=在上 / 竖图=在左） */
  momentsPhotoFirst: boolean;
  accent: string;
  bg: {
    mode: BgMode;
    blur: number; // 0..100
    brightness: number; // -50..50
    saturation: number; // -50..80
    dim: number; // 0..80
    vignette: number; // 0..100
    grain: number; // 0..100
    aurora: number; // 0..100
    solid: string;
    from: string;
    to: string;
    angle: number;
  };
  device: {
    id: string;
    colorway: string;
    reflection: number; // 0..100
    glow: number; // 0..100
    shadow: number; // 0..100
    /** 机身屏幕里的照片：cover 铺满裁切 / contain 完整显示 */
    screenFit: 'cover' | 'contain';
  };
  caption: {
    show: boolean;
    align: Align;
    font: FontKey;
    size: number; // 0.7..1.6
    weight: number; // 400..800
    spacing: number; // em, -0.02..0.2
    lineHeight: number; // 1.1..1.9
    color: string;
    showModel: boolean;
    showLens: boolean;
    showParams: boolean;
    showDate: boolean;
    showLocation: boolean;
    showCustom: boolean;
    /** 机型行样式：纯文字 / Logo+型号 / 仅 Logo */
    modelMode: ModelMode;
    /** 留空表示自动读取 EXIF */
    model: string;
    lens: string;
    params: string;
    date: string;
    location: string;
    custom: string;
  };
  effects: {
    glass: number; // 0..100 液态玻璃面板强度
    film: number; // 0..100 漏光/胶片感
  };
  /** 主 Logo 资源与附加块的共用参数（尺寸 / 角度 / 不透明度 / 位置） */
  logo: {
    dataUrl: string;
    size: number; // 0.3..3.5
    opacity: number; // 0..1
    pos: LogoPos;
    mono: boolean;
    /** 自由拖动位置（画布归一化坐标，中心点 0..1） */
    x: number;
    y: number;
    /** 角度微调（度） */
    rotate: number; // -30..30
  };
  /** 附加块：文案旁（或四角 / 自由位置）属于机身之外的 Logo / 图片 / 文字 */
  extra: {
    kind: ExtraKind;
    /** 图片类附加块的资源 */
    imageUrl: string;
    /** 图片圆角（0..50，占短边百分比） */
    imageRadius: number;
    /** 文字类附加块（支持多行） */
    text: string;
    textFont: FontKey;
    textSize: number; // 0.4..2.4
    textWeight: number; // 400..800
    textSpacing: number; // em, -0.02..0.2
    textLineHeight: number; // 1.1..1.9
    textColor: string;
    textAlign: Align;
  };
  export: {
    format: 'jpeg' | 'png' | 'webp';
    quality: number; // 0.7..1
    longSide: number; // 0 = 自动（按原图智能匹配）
    namePattern: string;
  };
}

export const SCHEMA_VERSION = 3;

export const DEFAULT_SETTINGS: FrameSettings = {
  schemaV: SCHEMA_VERSION,
  layout: 'camera',
  orientation: 'auto',
  evfSide: 'right',
  momentsPhotoFirst: false,
  accent: '#c8a56a',
  bg: {
    mode: 'blur',
    blur: 62,
    brightness: -8,
    saturation: 14,
    dim: 30,
    vignette: 34,
    grain: 14,
    aurora: 0,
    solid: '#101216',
    from: '#1a2230',
    to: '#07090c',
    angle: 145,
  },
  device: {
    id: 'sony-a6000',
    colorway: 'silver',
    reflection: 38,
    glow: 18,
    shadow: 55,
    screenFit: 'cover',
  },
  caption: {
    show: true,
    align: 'left',
    font: 'sans',
    size: 1,
    weight: 600,
    spacing: 0.02,
    lineHeight: 1.32,
    color: '#f4f5f7',
    showModel: true,
    showLens: true,
    showParams: true,
    showDate: true,
    showLocation: false,
    showCustom: false,
    modelMode: 'logo',
    model: '',
    lens: '',
    params: '',
    date: '',
    location: '',
    custom: '',
  },
  effects: {
    glass: 0,
    film: 0,
  },
  logo: {
    dataUrl: '',
    size: 1,
    opacity: 0.92,
    pos: 'caption',
    mono: true,
    x: 0.86,
    y: 0.88,
    rotate: 0,
  },
  extra: {
    kind: 'auto',
    imageUrl: '',
    imageRadius: 8,
    text: '',
    textFont: 'sans',
    textSize: 1,
    textWeight: 500,
    textSpacing: 0.02,
    textLineHeight: 1.35,
    textColor: '#f4f5f7',
    textAlign: 'left',
  },
  export: {
    format: 'jpeg',
    quality: 0.95,
    longSide: 0,
    namePattern: '{name}_framelab',
  },
};

export const ACCENT_PRESETS: { name: string; color: string }[] = [
  { name: '香槟金', color: '#c8a56a' },
  { name: '银白', color: '#dfe3e8' },
  { name: '徕卡红', color: '#c8402f' },
  { name: '冰川蓝', color: '#7fb3d5' },
  { name: '森野绿', color: '#7c9a72' },
  { name: '紫霞', color: '#a48bd0' },
  { name: '琥珀', color: '#e08a3c' },
  { name: '墨黑', color: '#2a2e35' },
];

/** 合并用户保存的旧设置与默认值，保证升级不丢字段 */
export function mergeSettings(raw: Partial<FrameSettings> | null | undefined): FrameSettings {
  const d = DEFAULT_SETTINGS;
  if (!raw) return structuredClone(d);
  const legacy = !raw.schemaV;
  const merged: FrameSettings = {
    ...d,
    ...raw,
    schemaV: SCHEMA_VERSION,
    bg: { ...d.bg, ...(raw.bg || {}) },
    device: { ...d.device, ...(raw.device || {}) },
    caption: { ...d.caption, ...(raw.caption || {}) },
    effects: { ...d.effects, ...(raw.effects || {}) },
    logo: { ...d.logo, ...(raw.logo || {}) },
    extra: { ...d.extra, ...(raw.extra || {}) },
    export: { ...d.export, ...(raw.export || {}) },
  };
  // 旧版本保存的方向是固定横/竖：升级后默认改为「自动（跟随原图）」
  if (legacy) merged.orientation = 'auto';
  return merged;
}
