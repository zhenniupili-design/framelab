import exifr from 'exifr';
import type { PhotoMeta } from './types';

export interface Photo {
  id: string;
  name: string;
  size: number;
  width: number;
  height: number;
  image: ImageBitmap;
  meta: PhotoMeta;
  isSample?: boolean;
}

let seq = 0;
export function nextId(prefix = 'p'): string {
  seq += 1;
  return `${prefix}${Date.now().toString(36)}${seq}`;
}

function pad2(n: number): string {
  return n < 10 ? `0${n}` : `${n}`;
}

export function formatDate(d: Date): { date: string; time: string } {
  return {
    date: `${d.getFullYear()}.${pad2(d.getMonth() + 1)}.${pad2(d.getDate())}`,
    time: `${pad2(d.getHours())}:${pad2(d.getMinutes())}`,
  };
}

function cleanLens(raw?: string): string | undefined {
  if (!raw) return undefined;
  const s = String(raw).replace(/\s+/g, ' ').trim();
  return s || undefined;
}

export async function readMeta(blob: Blob): Promise<PhotoMeta> {
  const meta: PhotoMeta = {};
  try {
    const raw: any = await exifr.parse(blob, {
      tiff: true,
      exif: true,
      gps: true,
      translateValues: true,
      reviveValues: true,
      pick: [
        'Make',
        'Model',
        'LensModel',
        'Lens',
        'LensInfo',
        'FocalLength',
        'FNumber',
        'ExposureTime',
        'ISO',
        'DateTimeOriginal',
        'CreateDate',
        'latitude',
        'longitude',
      ],
    });
    if (!raw) return meta;
    if (raw.Make) meta.make = String(raw.Make).trim();
    if (raw.Model) meta.model = String(raw.Model).trim();
    const lens = cleanLens(raw.LensModel || raw.Lens);
    if (lens) meta.lens = lens;
    if (typeof raw.FocalLength === 'number') meta.focal = raw.FocalLength;
    if (typeof raw.FNumber === 'number') meta.fnum = raw.FNumber;
    if (typeof raw.ExposureTime === 'number') meta.exposure = raw.ExposureTime;
    if (raw.ISO != null) meta.iso = Number(raw.ISO);
    const dt = raw.DateTimeOriginal || raw.CreateDate;
    if (dt instanceof Date && !isNaN(dt.getTime())) {
      const f = formatDate(dt);
      meta.date = f.date;
      meta.time = f.time;
    }
    if (typeof raw.latitude === 'number' && typeof raw.longitude === 'number') {
      meta.lat = raw.latitude;
      meta.lng = raw.longitude;
    }
  } catch (err) {
    console.warn('[FrameLab] EXIF 读取失败（不影响使用）', err);
  }
  return meta;
}

export async function loadPhoto(file: File): Promise<Photo> {
  const [bitmap, meta] = await Promise.all([
    createImageBitmap(file, { imageOrientation: 'from-image' } as any),
    readMeta(file),
  ]);
  return {
    id: nextId(),
    name: file.name || 'photo.jpg',
    size: file.size,
    width: bitmap.width,
    height: bitmap.height,
    image: bitmap,
    meta,
  };
}
