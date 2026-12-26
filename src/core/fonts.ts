import type { FontKey } from './types';

import inter400 from '../assets/fonts/Inter-normal-400.woff2';
import inter500 from '../assets/fonts/Inter-normal-500.woff2';
import inter600 from '../assets/fonts/Inter-normal-600.woff2';
import inter700 from '../assets/fonts/Inter-normal-700.woff2';
import space500 from '../assets/fonts/SpaceGrotesk-normal-500.woff2';
import space700 from '../assets/fonts/SpaceGrotesk-normal-700.woff2';
import playfair600 from '../assets/fonts/PlayfairDisplay-normal-600.woff2';
import playfairItalic600 from '../assets/fonts/PlayfairDisplay-italic-600.woff2';
import mono400 from '../assets/fonts/JetBrainsMono-normal-400.woff2';
import mono500 from '../assets/fonts/JetBrainsMono-normal-500.woff2';

const CJK_FALLBACK =
  '"Microsoft YaHei UI", "Microsoft YaHei", "PingFang SC", "Hiragino Sans GB", "Noto Sans SC", "Source Han Sans SC", sans-serif';
const CJK_SERIF = '"Songti SC", "STSong", "SimSun", "Noto Serif SC", serif';

/** 画布与界面共用的字体栈 */
export const FONT_STACKS: Record<FontKey, string> = {
  sans: `"Inter", "Inter var", ${CJK_FALLBACK}`,
  grotesk: `"Space Grotesk", "Inter", ${CJK_FALLBACK}`,
  serif: `"Playfair Display", ${CJK_SERIF}`,
  mono: `"JetBrains Mono", "Inter", ${CJK_FALLBACK}`,
  system: `${CJK_FALLBACK}`,
};

/** 参数行专用：等宽感更强，数字对齐好看 */
export const PARAM_STACK = `"JetBrains Mono", "Inter", ${CJK_FALLBACK}`;

export const FONT_OPTIONS: { key: FontKey; label: string; sample: string }[] = [
  { key: 'sans', label: '现代无衬线', sample: 'Inter' },
  { key: 'grotesk', label: '几何科技感', sample: 'Space Grotesk' },
  { key: 'serif', label: '杂志衬线', sample: 'Playfair' },
  { key: 'mono', label: '等宽打字机', sample: 'JetBrains Mono' },
  { key: 'system', label: '系统黑体', sample: '微软雅黑 / 苹方' },
];

let loaded = false;
export async function ensureFonts(): Promise<void> {
  if (loaded) return;
  loaded = true;
  const faces: [string, string, string, string][] = [
    ['Inter', inter400, '400', 'normal'],
    ['Inter', inter500, '500', 'normal'],
    ['Inter', inter600, '600', 'normal'],
    ['Inter', inter700, '700', 'normal'],
    ['Space Grotesk', space500, '500', 'normal'],
    ['Space Grotesk', space700, '700', 'normal'],
    ['Playfair Display', playfair600, '600', 'normal'],
    ['Playfair Display', playfairItalic600, '600', 'italic'],
    ['JetBrains Mono', mono400, '400', 'normal'],
    ['JetBrains Mono', mono500, '500', 'normal'],
  ];
  for (const [family, url, weight, style] of faces) {
    try {
      const face = new FontFace(family, `url(${url})`, { weight, style });
      await face.load();
      document.fonts.add(face);
    } catch (err) {
      console.warn('[FrameLab] 字体加载失败', family, weight, err);
    }
  }
  try {
    await (document as any).fonts.ready;
  } catch (_) {}
}

export function fontString(sizePx: number, weight: number, key: FontKey, italic = false): string {
  const w = key === 'serif' ? Math.min(Math.max(weight, 400), 700) : weight;
  return `${italic ? 'italic ' : ''}${w} ${sizePx}px ${FONT_STACKS[key]}`;
}
