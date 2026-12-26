import type { DeviceSpec } from './types';
import a6000Graphite from '../../assets/devices/a6000-graphite.png';

/**
 * SONY α6000（ILCE-6000）背面 · 石墨灰
 * ------------------------------------------------------------
 * 采用抠图处理后的实拍级机身图（透明底 PNG，1309×688）：
 *   - image.screenFrac 为照片嵌入区在图片中的归一化矩形（约 1.757:1，位于屏幕内）
 *   - image.glassFrac  为屏幕玻璃整体区域（略大一圈，先遮黑再嵌照片）
 *   - screen 为同一矩形换算到「机身宽度单位」的结果（引擎排版几何使用）
 * 坐标以机身宽度为 1，y 向下，机身高 = 1 / aspect
 */
export const sonyA6000: DeviceSpec = {
  id: 'sony-a6000',
  brand: 'Sony',
  model: 'α6000',
  name: 'SONY α6000',
  aliases: ['ILCE-6000', 'ILCE6000', 'A6000', 'A 6000', 'ALPHA 6000', 'α6000', 'SONY A6000', 'ILCE-6000L'],
  aspect: 1.90262,
  radius: 0.05,
  topPlate: 0.1,
  schemaVersion: 2,
  defaultColorway: 'graphite',
  palettes: {
    graphite: {
      body: '#7f8284',
      bodyHi: '#b5b8b9',
      bodyLo: '#2c2e30',
      top: '#8c9092',
      topHi: '#d9dcdd',
      topLo: '#4a4d50',
      rubber: '#141516',
      text: 'rgba(224,229,236,0.72)',
      bezel: '#0b0c0e',
      screenBg: '#050607',
    },
  },
  screen: { x: 0.09626, y: 0.18869, w: 0.50879, h: 0.28953 },
  image: {
    src: a6000Graphite,
    width: 1309,
    height: 688,
    screenFrac: { x: 0.09626, y: 0.35901, w: 0.50879, h: 0.55087 },
    glassFrac: { x: 0.09473, y: 0.3561, w: 0.51184, h: 0.55669 },
  },
};
