export function baseName(name: string): string {
  return name.replace(/\.[a-z0-9]{2,5}$/i, '').trim() || 'photo';
}

export function extOf(format: 'jpeg' | 'png' | 'webp'): string {
  return format === 'jpeg' ? 'jpg' : format;
}

export function buildFileName(pattern: string, photoName: string, format: 'jpeg' | 'png' | 'webp'): string {
  const d = new Date();
  const p2 = (n: number) => (n < 10 ? `0${n}` : `${n}`);
  const date = `${d.getFullYear()}${p2(d.getMonth() + 1)}${p2(d.getDate())}`;
  let out = (pattern || '{name}').replace(/\{name\}/g, baseName(photoName)).replace(/\{date\}/g, date);
  out = out.replace(/[\\/:*?"<>|]/g, '_').replace(/\.[a-z0-9]{2,5}$/i, '');
  return `${out || baseName(photoName)}.${extOf(format)}`;
}

function getApi(): any {
  return (typeof window !== 'undefined' && (window as any).api) || null;
}

export interface SaveResult {
  ok: boolean;
  path?: string;
  canceled?: boolean;
  error?: string;
}

export async function saveBlob(name: string, blob: Blob): Promise<SaveResult> {
  const api = getApi();
  if (api?.saveImage) {
    try {
      const buf = new Uint8Array(await blob.arrayBuffer());
      return await api.saveImage(name, buf);
    } catch (err) {
      return { ok: false, error: String(err) };
    }
  }
  // 浏览器降级：直接下载
  try {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = name;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 4000);
    return { ok: true, path: name };
  } catch (err) {
    return { ok: false, error: String(err) };
  }
}

export async function saveIntoFolder(dir: string, name: string, blob: Blob): Promise<SaveResult> {
  const api = getApi();
  if (!api?.writeFile) return saveBlob(name, blob);
  try {
    const buf = new Uint8Array(await blob.arrayBuffer());
    const r = await api.writeFile(dir, name, buf);
    return r;
  } catch (err) {
    return { ok: false, error: String(err) };
  }
}

export async function chooseFolder(): Promise<{ ok: boolean; dir?: string; canceled?: boolean }> {
  const api = getApi();
  if (!api?.chooseDir) return { ok: false };
  return api.chooseDir();
}
