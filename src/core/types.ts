/** 全局设置与数据结构定义 */

export type LayoutId = 'camera' | 'split' | 'card' | 'minimal';
export type BgMode = 'blur' | 'glass' | 'solid' | 'gradient';
export type FontKey = 'sans' | 'grotesk' | 'serif' | 'mono' | 'system';
export type Align = 'left' | 'center' | 'right';
export type LogoPos = 'caption' | 'tl' | 'tr' | 'bl' | 'br' | 'center';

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
  layout: LayoutId;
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
  logo: {
    dataUrl: string;
    size: number; // 0.5..2
    opacity: number; // 0..1
    pos: LogoPos;
    mono: boolean;
  };
  export: {
    format: 'jpeg' | 'png' | 'webp';
    quality: number; // 0.7..1
    longSide: number; // 0 = 自动（按原图智能匹配）
    namePattern: string;
  };
}

export const DEFAULT_SETTINGS: FrameSettings = {
  layout: 'camera',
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
  return {
    ...d,
    ...raw,
    bg: { ...d.bg, ...(raw.bg || {}) },
    device: { ...d.device, ...(raw.device || {}) },
    caption: { ...d.caption, ...(raw.caption || {}) },
    effects: { ...d.effects, ...(raw.effects || {}) },
    logo: { ...d.logo, ...(raw.logo || {}) },
    export: { ...d.export, ...(raw.export || {}) },
  };
}
