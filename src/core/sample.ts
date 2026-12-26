import type { Photo } from './exif';
import { nextId } from './exif';

/** 生成一张示例风景照（不依赖任何外部图片，纯程序绘制），用于首次打开时的演示 */
export async function createSamplePhoto(): Promise<Photo> {
  const W = 2400;
  const H = 1600;
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const g = c.getContext('2d')!;

  // 天空
  const sky = g.createLinearGradient(0, 0, 0, H * 0.62);
  sky.addColorStop(0, '#070d1c');
  sky.addColorStop(0.3, '#12203e');
  sky.addColorStop(0.55, '#33436a');
  sky.addColorStop(0.74, '#8a6a78');
  sky.addColorStop(0.88, '#e0935f');
  sky.addColorStop(1, '#f6c07a');
  g.fillStyle = sky;
  g.fillRect(0, 0, W, H * 0.62);

  // 星星
  let seed = 987654321;
  const rnd = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  g.fillStyle = 'rgba(255,255,255,0.85)';
  for (let i = 0; i < 320; i++) {
    const x = rnd() * W;
    const y = rnd() * H * 0.4;
    const r = rnd() * 1.6 + 0.3;
    g.globalAlpha = 0.25 + rnd() * 0.75 * (1 - y / (H * 0.45));
    g.beginPath();
    g.arc(x, y, r, 0, Math.PI * 2);
    g.fill();
  }
  g.globalAlpha = 1;

  // 落日余晖
  const sun = g.createRadialGradient(W * 0.68, H * 0.53, 0, W * 0.68, H * 0.53, W * 0.42);
  sun.addColorStop(0, 'rgba(255,220,170,0.95)');
  sun.addColorStop(0.12, 'rgba(255,175,110,0.6)');
  sun.addColorStop(0.4, 'rgba(240,130,90,0.22)');
  sun.addColorStop(1, 'rgba(240,120,90,0)');
  g.fillStyle = sun;
  g.fillRect(0, 0, W, H * 0.7);

  const horizon = H * 0.6;

  // 远山
  const layer = (pts: [number, number][], fill: string | CanvasGradient) => {
    g.beginPath();
    g.moveTo(0, horizon + 40);
    for (const [x, y] of pts) g.lineTo(x * W, y * H);
    g.lineTo(W, horizon + 40);
    g.closePath();
    g.fillStyle = fill;
    g.fill();
  };
  layer(
    [
      [0, 0.55],
      [0.07, 0.49],
      [0.14, 0.53],
      [0.22, 0.44],
      [0.3, 0.5],
      [0.4, 0.42],
      [0.5, 0.51],
      [0.58, 0.46],
      [0.68, 0.53],
      [0.78, 0.47],
      [0.87, 0.52],
      [0.95, 0.48],
      [1, 0.53],
    ],
    'rgba(92,104,138,0.85)',
  );
  layer(
    [
      [0, 0.58],
      [0.08, 0.54],
      [0.16, 0.585],
      [0.26, 0.52],
      [0.34, 0.57],
      [0.44, 0.5],
      [0.54, 0.58],
      [0.64, 0.54],
      [0.74, 0.6],
      [0.84, 0.55],
      [0.93, 0.6],
      [1, 0.56],
    ],
    'rgba(40,50,78,0.95)',
  );

  // 湖面
  const lake = g.createLinearGradient(0, horizon, 0, H);
  lake.addColorStop(0, '#3d4560');
  lake.addColorStop(0.18, '#2a3350');
  lake.addColorStop(0.55, '#141b2e');
  lake.addColorStop(1, '#070a13');
  g.fillStyle = lake;
  g.fillRect(0, horizon, W, H - horizon);

  // 倒影
  g.save();
  g.globalAlpha = 0.22;
  g.translate(0, horizon * 2 + 30);
  g.scale(1, -1);
  g.fillStyle = 'rgba(70,82,116,1)';
  g.beginPath();
  g.moveTo(0, horizon + 40);
  const refl: [number, number][] = [
    [0, 0.58],
    [0.08, 0.54],
    [0.16, 0.585],
    [0.26, 0.52],
    [0.34, 0.57],
    [0.44, 0.5],
    [0.54, 0.58],
    [0.64, 0.54],
    [0.74, 0.6],
    [0.84, 0.55],
    [0.93, 0.6],
    [1, 0.56],
  ];
  for (const [x, y] of refl) g.lineTo(x * W, y * H);
  g.lineTo(W, horizon + 40);
  g.closePath();
  g.fill();
  g.restore();

  // 水面波光
  for (let i = 0; i < 90; i++) {
    const y = horizon + Math.pow(rnd(), 1.4) * (H - horizon);
    const cx = W * 0.68 + (rnd() - 0.5) * W * 0.36 * (0.4 + (y - horizon) / (H - horizon));
    const w = 20 + rnd() * 130 * (0.4 + (y - horizon) / (H - horizon));
    g.fillStyle = `rgba(255,196,132,${(0.05 + rnd() * 0.16).toFixed(3)})`;
    g.fillRect(cx - w / 2, y, w, 1.6 + rnd() * 2.2);
  }

  // 近景礁石
  g.fillStyle = '#05070c';
  g.beginPath();
  g.moveTo(0, H);
  g.lineTo(0, H * 0.86);
  g.quadraticCurveTo(W * 0.07, H * 0.83, W * 0.13, H * 0.9);
  g.quadraticCurveTo(W * 0.2, H * 0.96, W * 0.3, H);
  g.closePath();
  g.fill();
  g.beginPath();
  g.moveTo(W, H);
  g.lineTo(W, H * 0.9);
  g.quadraticCurveTo(W * 0.93, H * 0.87, W * 0.86, H * 0.95);
  g.quadraticCurveTo(W * 0.82, H * 0.99, W * 0.78, H);
  g.closePath();
  g.fill();

  // 暗角
  const vg = g.createRadialGradient(W / 2, H / 2, H * 0.3, W / 2, H / 2, H * 0.95);
  vg.addColorStop(0, 'rgba(0,0,0,0)');
  vg.addColorStop(1, 'rgba(0,0,0,0.5)');
  g.fillStyle = vg;
  g.fillRect(0, 0, W, H);

  // 轻微噪点
  const img = g.getImageData(0, 0, W, H);
  const d = img.data;
  let s2 = 24681357;
  for (let i = 0; i < d.length; i += 4 * 3) {
    s2 = (s2 * 1664525 + 1013904223) >>> 0;
    const n = ((s2 >>> 24) - 128) * 0.05;
    d[i] = Math.max(0, Math.min(255, d[i] + n));
    d[i + 1] = Math.max(0, Math.min(255, d[i + 1] + n));
    d[i + 2] = Math.max(0, Math.min(255, d[i + 2] + n));
  }
  g.putImageData(img, 0, 0);

  const bitmap = await createImageBitmap(c);
  return {
    id: nextId('demo'),
    name: '示例照片 · 暮色山湖.jpg',
    size: 0,
    width: W,
    height: H,
    image: bitmap,
    isSample: true,
    meta: {
      make: 'SONY',
      model: 'ILCE-6000',
      lens: 'E 16-50mm F3.5-5.6 OSS',
      focal: 16,
      fnum: 3.5,
      exposure: 1 / 250,
      iso: 100,
      date: '2026.11.28',
      time: '17:42',
    },
  };
}
