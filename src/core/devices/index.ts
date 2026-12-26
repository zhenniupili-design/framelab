import type { DeviceSpec, DevicePalette } from './types';
import { sonyA6000 } from './a6000';
import type { PhotoMeta } from '../types';

const registry = new Map<string, DeviceSpec>();
const listeners = new Set<() => void>();

export function normalizeKey(s: string): string {
  return s
    .toLowerCase()
    .replace(/α/g, 'a')
    .replace(/[^a-z0-9]/g, '');
}

/** 校验外部机型描述是否可用 */
export function validateDevice(d: any): string[] {
  const errs: string[] = [];
  if (!d || typeof d !== 'object') return ['不是有效的对象'];
  if (!d.id || typeof d.id !== 'string') errs.push('缺少 id');
  if (!d.palettes || typeof d.palettes !== 'object' || !Object.keys(d.palettes).length) errs.push('缺少 palettes');
  if (!d.screen || typeof d.screen.w !== 'number' || typeof d.screen.h !== 'number') errs.push('缺少 screen');
  if (typeof d.aspect !== 'number' || d.aspect <= 0.3 || d.aspect > 4) errs.push('aspect 不合法');
  if (d.screen) {
    if (d.screen.x < 0 || d.screen.y < 0 || d.screen.x + d.screen.w > 1.02 || d.screen.y + d.screen.h > 1 / (d.aspect || 1) + 0.02) {
      errs.push('screen 超出机身范围');
    }
  }
  return errs;
}

export function registerDevice(spec: DeviceSpec, opts: { override?: boolean } = {}): boolean {
  const errs = validateDevice(spec);
  if (errs.length) {
    console.warn('[FrameLab] 机型描述无效:', spec?.id, errs.join('；'));
    return false;
  }
  if (registry.has(spec.id) && !opts.override) return false;
  const clean: DeviceSpec = {
    ...spec,
    aliases: Array.isArray(spec.aliases) ? spec.aliases : [],
    defaultColorway: spec.defaultColorway || Object.keys(spec.palettes)[0],
  };
  registry.set(clean.id, clean);
  listeners.forEach((fn) => fn());
  return true;
}

export function listDevices(): DeviceSpec[] {
  return [...registry.values()];
}

export function getDevice(id: string): DeviceSpec {
  return registry.get(id) || registry.values().next().value || sonyA6000;
}

export function getColorway(spec: DeviceSpec, key?: string): string {
  return key && spec.palettes[key] ? key : spec.defaultColorway;
}

export function getPalette(spec: DeviceSpec, key?: string): DevicePalette {
  return spec.palettes[getColorway(spec, key)];
}

export function colorwaysOf(spec: DeviceSpec): { key: string; label: string }[] {
  const labels: Record<string, string> = { silver: '银色', black: '黑色', white: '白色', graphite: '石墨灰', red: '红', brown: '棕' };
  return Object.keys(spec.palettes).map((k) => ({ key: k, label: labels[k] || k }));
}

/** 按 EXIF 的 Make / Model 匹配机型 */
export function matchDevice(meta: Pick<PhotoMeta, 'make' | 'model'>): string | null {
  const raw = `${meta.make || ''} ${meta.model || ''}`;
  const m = normalizeKey(raw);
  if (!m) return null;
  let best: { id: string; score: number } | null = null;
  for (const d of registry.values()) {
    const cands = [d.id, d.model, d.name, ...(d.aliases || [])].map(normalizeKey).filter(Boolean);
    for (const c of cands) {
      if (!c) continue;
      if (m === c || m.includes(c) || c.includes(m)) {
        const score = c.length;
        if (!best || score > best.score) best = { id: d.id, score };
      }
    }
  }
  return best?.id || null;
}

/* --------------------------- 实拍机身图缓存 --------------------------- */

const imageCache = new Map<string, HTMLImageElement>();

/** 预加载所有内置机型的实拍图（若有），在首帧渲染前调用 */
export async function ensureDeviceImages(): Promise<void> {
  const tasks: Promise<void>[] = [];
  for (const d of registry.values()) {
    const src = d.image?.src;
    if (!src || imageCache.has(d.id)) continue;
    tasks.push(
      new Promise<void>((resolve) => {
        const img = new Image();
        img.onload = () => {
          imageCache.set(d.id, img);
          resolve();
        };
        img.onerror = () => {
          console.warn('[FrameLab] 机型图片加载失败', d.id);
          resolve();
        };
        img.src = src;
      }),
    );
  }
  await Promise.all(tasks);
}

export function getDeviceImage(id: string): HTMLImageElement | null {
  return imageCache.get(id) || null;
}

export function onDevicesChanged(fn: () => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

registerDevice(sonyA6000, { override: true });

/** 运行时从用户数据目录加载外部机型 JSON（热加载，不需要重新打包） */
export async function loadExternalDevices(): Promise<number> {
  const api = (window as any).api;
  if (!api?.loadExternalDevices) return 0;
  try {
    const list: DeviceSpec[] = await api.loadExternalDevices();
    let n = 0;
    for (const d of list || []) {
      if (registerDevice(d, { override: true })) n++;
    }
    return n;
  } catch (err) {
    console.warn('[FrameLab] 加载外部机型失败', err);
    return 0;
  }
}

export { sonyA6000 };
export type { DeviceSpec };
