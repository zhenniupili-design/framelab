import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { CSSProperties, DragEvent } from 'react';
import {
  Aperture,
  Camera,
  Check,
  Download,
  FolderOpen,
  ImagePlus,
  LayoutTemplate,
  Palette,
  Plus,
  Sparkles,
  Trash2,
  Type as TypeIcon,
  Upload,
  X,
  PanelLeft,
  PanelRight,
} from 'lucide-react';

import { ACCENT_PRESETS, mergeSettings } from './core/types';
import type { FrameSettings, LayoutId, LogoPos, PhotoMeta, FontKey, ExtraKind } from './core/types';
import { DEFAULT_SETTINGS } from './core/types';
import { ensureFonts, FONT_OPTIONS } from './core/fonts';
import { loadPhoto, nextId, readMeta } from './core/exif';
import type { Photo } from './core/exif';
import { createSamplePhoto } from './core/sample';
import {
  colorwaysOf,
  getColorway,
  ensureDeviceImages,
  getDevice,
  listDevices,
  loadExternalDevices,
  onDevicesChanged,
} from './core/devices';
import {
  buildFileName,
  chooseFolder,
  saveBlob,
  saveIntoFolder,
} from './core/export';
import {
  renderAtLongSide,
  renderToBlob,
  renderToCanvas,
  exportScale,
  resolveTexts,
  freeExtraBox,
  extraAspectFor,
  resolveExtraKind,
} from './core/render';
import type { RenderEnv } from './core/render';
import { ColorInline, ColorSwatches, FieldInput, Row, Section, Segmented, Slider, Switch } from './ui/controls';
import sonyLogoUrl from './assets/logos/sony-logo.png';
import sonyLogoWhiteUrl from './assets/logos/sony-logo-white.png';

const LS_SETTINGS = 'framelab.settings.v1';
const LS_LAST_TAB = 'framelab.tab.v1';

type Tab = 'layout' | 'style' | 'device' | 'text' | 'export';

const LAYOUTS: { id: LayoutId; name: string; desc: string }[] = [
  { id: 'camera', name: '相机画框', desc: '照片嵌进机身屏幕' },
  { id: 'split', name: '上下分屏', desc: '照片在上 · 机身与参数在下' },
  { id: 'card', name: '拍立得卡片', desc: '留白卡片 · 手写感排版' },
  { id: 'minimal', name: '极简留白', desc: '满幅虚化 · 干净文字' },
  { id: 'moments', name: '等大拼接', desc: '原图一块 · 机身一块 · 一样大' },
];

const TABS: { id: Tab; name: string; icon: React.ReactNode }[] = [
  { id: 'layout', name: '版式', icon: <LayoutTemplate size={15} /> },
  { id: 'style', name: '风格', icon: <Palette size={15} /> },
  { id: 'device', name: '设备', icon: <Camera size={15} /> },
  { id: 'text', name: '文字', icon: <TypeIcon size={15} /> },
  { id: 'export', name: '导出', icon: <Download size={15} /> },
];

const LOGO_POS: { value: LogoPos; label: string }[] = [
  { value: 'caption', label: '文案旁（自动让位，不压字）' },
  { value: 'free', label: '自由拖动（在预览里直接拖）' },
  { value: 'tl', label: '左上角' },
  { value: 'tr', label: '右上角' },
  { value: 'bl', label: '左下角' },
  { value: 'br', label: '右下角' },
  { value: 'center', label: '画面正中（可当水印）' },
];

function loadSettings(): FrameSettings {
  try {
    const raw = localStorage.getItem(LS_SETTINGS);
    if (raw) return mergeSettings(JSON.parse(raw));
  } catch (_) {}
  return structuredClone(DEFAULT_SETTINGS);
}

function loadTab(): Tab {
  try {
    const t = localStorage.getItem(LS_LAST_TAB);
    if (t && ['layout', 'style', 'device', 'text', 'export'].includes(t)) return t as Tab;
  } catch (_) {}
  return 'layout';
}

function showToast(setter: (updater: (cur: string) => string) => void, msg: string) {
  setter(() => msg);
  window.setTimeout(() => setter((cur) => (cur === msg ? '' : cur)), 4200);
}

export default function App() {
  const [settings, setSettings] = useState<FrameSettings>(loadSettings);
  const [tab, setTab] = useState<Tab>(loadTab);
  const [photos, setPhotos] = useState<Photo[]>([]);
  const [activeId, setActiveId] = useState<string>('');
  const [logo, setLogo] = useState<HTMLImageElement | null>(null);
  const [extraImg, setExtraImg] = useState<HTMLImageElement | null>(null);
  const [exportInfo, setExportInfo] = useState<{ w: number; h: number } | null>(null);
  const [toast, setToast] = useState('');
  const [busy, setBusy] = useState<{ label: string; cur: number; total: number } | null>(null);
  const [dragging, setDragging] = useState(false);
  const [ready, setReady] = useState(false);
  const [devRev, setDevRev] = useState(0);
  const [fit, setFit] = useState({ w: 0, h: 0 });
  const [geoSize, setGeoSize] = useState({ W: 0, H: 0 });
  const [view, setView] = useState({ zoom: 1, x: 0, y: 0 });
  const [panels, setPanels] = useState<{ side: boolean; insp: boolean }>(() => {
    try {
      const raw = localStorage.getItem('framelab.panels.v1');
      if (raw) return JSON.parse(raw);
    } catch (_) {}
    return { side: true, insp: true };
  });

  const canvasRef = useRef<HTMLCanvasElement>(null);
  const shellRef = useRef<HTMLDivElement>(null);
  const viewRef = useRef({ zoom: 1, x: 0, y: 0 });
  const fitRef = useRef({ w: 0, h: 0 });
  const geoRef = useRef({ W: 0, H: 0 });
  const fileRef = useRef<HTMLInputElement>(null);
  const logoFileRef = useRef<HTMLInputElement>(null);
  const extraFileRef = useRef<HTMLInputElement>(null);
  const rafRef = useRef(0);
  const initRef = useRef(false);

  const activePhoto = useMemo(() => photos.find((p) => p.id === activeId) || photos[0], [photos, activeId]);
  const devices = useMemo(() => listDevices(), [devRev]);
  const dev = useMemo(() => getDevice(settings.device.id), [settings.device.id, devRev]);
  const api = (window as any).api;
  const isElectron = !!api?.isElectron;

  /* ------------------------------ refs ------------------------------ */
  const settingsRef = useRef(settings);
  settingsRef.current = settings;
  const activeRef = useRef<Photo | undefined>(activePhoto);
  activeRef.current = activePhoto;
  const logoRef = useRef<HTMLImageElement | null>(logo);
  logoRef.current = logo;
  const extraRef = useRef<HTMLImageElement | null>(extraImg);
  extraRef.current = extraImg;

  /* ------------------------------ 启动 ------------------------------ */
  useEffect(() => {
    let cancelled = false;
    (async () => {
      await ensureFonts();
      const n = await loadExternalDevices();
      await ensureDeviceImages();
      if (cancelled) return;
      if (n > 0) setDevRev((v) => v + 1);
      setReady(true);
    })();
    const off = onDevicesChanged(() => setDevRev((v) => v + 1));
    return () => {
      cancelled = true;
      off();
    };
  }, []);

  /* 首次启动自动载入示例照片，方便直接上手 */
  useEffect(() => {
    if (!ready || initRef.current) return;
    initRef.current = true;
    (async () => {
      try {
        const sample = await createSamplePhoto();
        setPhotos((prev) => (prev.length ? prev : [sample]));
        setActiveId((cur) => cur || sample.id);
      } catch (err) {
        console.warn('示例照片生成失败', err);
      }
    })();
  }, [ready]);

  /* --------------------------- 持久化设置 --------------------------- */
  useEffect(() => {
    try {
      localStorage.setItem(LS_SETTINGS, JSON.stringify(settings));
    } catch (_) {}
  }, [settings]);
  useEffect(() => {
    try {
      localStorage.setItem(LS_LAST_TAB, tab);
    } catch (_) {}
  }, [tab]);

  /* --------------------------- Logo 载入 --------------------------- */
  useEffect(() => {
    if (!settings.logo.dataUrl) {
      setLogo(null);
      return;
    }
    const img = new Image();
    img.onload = () => setLogo(img);
    img.onerror = () => setLogo(null);
    img.src = settings.logo.dataUrl;
  }, [settings.logo.dataUrl]);

  /* --------------------------- 附加图片载入 --------------------------- */
  useEffect(() => {
    if (!settings.extra.imageUrl) {
      setExtraImg(null);
      return;
    }
    const img = new Image();
    img.onload = () => setExtraImg(img);
    img.onerror = () => setExtraImg(null);
    img.src = settings.extra.imageUrl;
  }, [settings.extra.imageUrl]);

  /* ------------------------------ 更新器 ------------------------------ */
  const upd = useCallback(
    <K extends 'bg' | 'device' | 'caption' | 'effects' | 'logo' | 'extra' | 'export'>(key: K, v: Partial<FrameSettings[K]>) => {
      setSettings((p) => ({ ...p, [key]: { ...(p[key] as object), ...v } }));
    },
    [],
  );
  const setLayout = useCallback((layout: LayoutId) => setSettings((p) => ({ ...p, layout })), []);
  const setAccent = useCallback((accent: string) => setSettings((p) => ({ ...p, accent })), []);

  /* ------------------------------ 渲染 ------------------------------ */
  const buildEnv = useCallback(
    (photo: Photo, s: FrameSettings, lg: HTMLImageElement | null, ex?: HTMLImageElement | null): RenderEnv => {
      return { image: photo.image, iw: photo.width, ih: photo.height, meta: photo.meta, settings: s, logo: lg, extraImage: ex ?? null };
    },
    [],
  );

  const clampView = useCallback((v: { zoom: number; x: number; y: number }, fw: number, fh: number) => {
    const shell = shellRef.current;
    if (!shell || !fw || !fh) return v;
    const vw = shell.clientWidth;
    const vh = shell.clientHeight;
    const zoom = Math.min(6, Math.max(1, v.zoom));
    const sw = fw * zoom;
    const sh = fh * zoom;
    let x = v.x;
    let y = v.y;
    // 图片比视口小 → 居中；比视口大 → 不许拖出边界（任意区域都能拖回来）
    if (sw <= vw) x = (vw - sw) / 2;
    else x = Math.min(0, Math.max(vw - sw, x));
    if (sh <= vh) y = (vh - sh) / 2;
    else y = Math.min(0, Math.max(vh - sh, y));
    return { zoom, x, y };
  }, []);

  const applyView = useCallback(
    (v: { zoom: number; x: number; y: number }) => {
      const c = clampView(v, fitRef.current.w, fitRef.current.h);
      viewRef.current = c;
      setView(c);
    },
    [clampView],
  );

  const computeFit = useCallback(() => {
    const shell = shellRef.current;
    const cv = canvasRef.current;
    if (!shell || !cv || !cv.width) return;
    const vw = shell.clientWidth;
    const vh = shell.clientHeight;
    if (vw < 20 || vh < 20) return;
    const PAD = 10;
    const k = Math.min((vw - PAD * 2) / cv.width, (vh - PAD * 2) / cv.height);
    const w = Math.max(40, Math.floor(cv.width * k));
    const h = Math.max(40, Math.floor(cv.height * k));
    fitRef.current = { w, h };
    setFit((prev) => (prev.w === w && prev.h === h ? prev : { w, h }));
    // 适应尺寸变化后让当前缩放/位置继续合法（100% 时自然回到居中）
    const c = clampView(viewRef.current, w, h);
    viewRef.current = c;
    setView(c);
  }, [clampView]);

  const renderPreview = useCallback(() => {
    const photo = activePhoto;
    const cv = canvasRef.current;
    if (!photo || !cv) return;
    const env = buildEnv(photo, settings, logo, extraImg);
    try {
      const res = renderToCanvas(env, { preview: true, canvas: cv });
      const s = exportScale(res.geo, env);
      setExportInfo({ w: Math.round(res.geo.W * s), h: Math.round(res.geo.H * s) });
      const gsz = { W: res.geo.W, H: res.geo.H };
      geoRef.current = gsz;
      setGeoSize((prev) => (prev.W === gsz.W && prev.H === gsz.H ? prev : gsz));
      computeFit();
    } catch (err) {
      console.error('预览渲染失败', err);
    }
  }, [activePhoto, settings, logo, extraImg, buildEnv, computeFit]);

  /* 适配窗口尺寸：窗口/侧栏变化时重新计算「适应窗口」大小 */
  useEffect(() => {
    const shell = shellRef.current;
    if (!shell) return;
    computeFit();
    const ro = new ResizeObserver(() => computeFit());
    ro.observe(shell);
    return () => ro.disconnect();
  }, [computeFit, ready]);

  /* 预览交互：滚轮以鼠标位置为中心缩放 · 放大后拖动平移 · 自由 Logo 拖动 · 双击复位 */
  useEffect(() => {
    const shell = shellRef.current;
    if (!shell) return;

    const toDesign = (clientX: number, clientY: number) => {
      const rect = shell.getBoundingClientRect();
      const fw = fitRef.current.w;
      const fh = fitRef.current.h;
      const g = geoRef.current;
      const cur = viewRef.current;
      if (!fw || !fh || !g.W) return null;
      const ux = ((clientX - rect.left - cur.x) / cur.zoom / fw) * g.W;
      const uy = ((clientY - rect.top - cur.y) / cur.zoom / fh) * g.H;
      return { ux, uy };
    };

    const hitFreeExtra = (clientX: number, clientY: number) => {
      const st = settingsRef.current;
      const g = geoRef.current;
      if (st.logo.pos !== 'free' || !g.W) return false;
      if (resolveExtraKind(st) === 'none') return false;
      const d = toDesign(clientX, clientY);
      if (!d) return false;
      const aspect = extraAspectFor(st, logoRef.current, extraRef.current);
      const b = freeExtraBox(g.W, g.H, st, aspect);
      const pad = Math.max(18, b.h * 0.25);
      return Math.abs(d.ux - b.cx) <= b.w / 2 + pad && Math.abs(d.uy - b.cy) <= b.h / 2 + pad;
    };

    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const fw = fitRef.current.w;
      const fh = fitRef.current.h;
      if (!fw || !fh) return;
      const rect = shell.getBoundingClientRect();
      const cx = e.clientX - rect.left;
      const cy = e.clientY - rect.top;
      const cur = viewRef.current;
      let dy = e.deltaY;
      if (e.deltaMode === 1) dy *= 32;
      else if (e.deltaMode === 2) dy *= 400;
      // 鼠标滚轮一格(约100) ≈ 放大 14% / 缩小 12%；触控板捏合(ctrlKey)更细
      const sensitivity = e.ctrlKey ? 0.0095 : 0.00135;
      let factor = Math.exp(-dy * sensitivity);
      factor = Math.min(1.35, Math.max(0.74, factor));
      const nz = Math.min(6, Math.max(1, cur.zoom * factor));
      // 指针下的那个点缩放前后保持不动
      const ux = (cx - cur.x) / cur.zoom;
      const uy = (cy - cur.y) / cur.zoom;
      applyView({ zoom: nz, x: cx - ux * nz, y: cy - uy * nz });
    };

    const onHover = (e: MouseEvent) => {
      shell.classList.toggle('is-logo-hover', hitFreeExtra(e.clientX, e.clientY));
    };

    const onDown = (e: MouseEvent) => {
      if (e.button !== 0) return;
      // 1) 自由拖动模式下，按住附加块（Logo / 图片 / 文字）直接拖动摆位置
      if (hitFreeExtra(e.clientX, e.clientY)) {
        e.preventDefault();
        shell.classList.add('is-panning');
        const moveLogo = (ev: MouseEvent) => {
          const d = toDesign(ev.clientX, ev.clientY);
          const g = geoRef.current;
          if (!d || !g.W) return;
          const x = Math.min(0.98, Math.max(0.02, d.ux / g.W));
          const y = Math.min(0.98, Math.max(0.02, d.uy / g.H));
          setSettings((p) => ({
            ...p,
            logo: { ...p.logo, x: Math.round(x * 1000) / 1000, y: Math.round(y * 1000) / 1000 },
          }));
        };
        const upLogo = () => {
          shell.classList.remove('is-panning');
          window.removeEventListener('mousemove', moveLogo);
          window.removeEventListener('mouseup', upLogo);
        };
        window.addEventListener('mousemove', moveLogo);
        window.addEventListener('mouseup', upLogo);
        return;
      }
      // 2) 放大后按住拖动 = 平移画面
      const cur = viewRef.current;
      if (cur.zoom <= 1.001) return;
      e.preventDefault();
      const offX = e.clientX - cur.x;
      const offY = e.clientY - cur.y;
      shell.classList.add('is-panning');
      const onMove = (ev: MouseEvent) => {
        applyView({ zoom: viewRef.current.zoom, x: ev.clientX - offX, y: ev.clientY - offY });
      };
      const onUp = () => {
        shell.classList.remove('is-panning');
        window.removeEventListener('mousemove', onMove);
        window.removeEventListener('mouseup', onUp);
      };
      window.addEventListener('mousemove', onMove);
      window.addEventListener('mouseup', onUp);
    };

    const onDbl = (e: MouseEvent) => {
      // 双击自由附加块：回到右下角默认位置；否则复位画面缩放
      if (hitFreeExtra(e.clientX, e.clientY)) {
        setSettings((p) => ({ ...p, logo: { ...p.logo, x: 0.86, y: 0.88 } }));
        return;
      }
      applyView({ zoom: 1, x: 0, y: 0 });
    };

    shell.addEventListener('wheel', onWheel, { passive: false });
    shell.addEventListener('mousedown', onDown);
    shell.addEventListener('mousemove', onHover);
    shell.addEventListener('dblclick', onDbl);
    return () => {
      shell.removeEventListener('wheel', onWheel);
      shell.removeEventListener('mousedown', onDown);
      shell.removeEventListener('mousemove', onHover);
      shell.removeEventListener('dblclick', onDbl);
      shell.classList.remove('is-logo-hover');
    };
  }, [ready, applyView]);

  /* 换照片 / 换版式时复位到「适应窗口」 */
  useEffect(() => {
    applyView({ zoom: 1, x: 0, y: 0 });
  }, [activeId, settings.layout, settings.orientation, settings.momentsPhotoFirst, applyView]);

  /* 记住侧栏与设置栏的显隐 */
  useEffect(() => {
    try {
      localStorage.setItem('framelab.panels.v1', JSON.stringify(panels));
    } catch (_) {}
  }, [panels]);

  useEffect(() => {
    if (!ready) return;
    cancelAnimationFrame(rafRef.current);
    rafRef.current = requestAnimationFrame(renderPreview);
    return () => cancelAnimationFrame(rafRef.current);
  }, [renderPreview, ready]);

  /* ------------------------------ 照片管理 ------------------------------ */
  const addFiles = useCallback(
    async (files: FileList | File[]) => {
      const list = Array.from(files).filter(
        (f) => /^image\//i.test(f.type) || /\.(jpe?g|png|webp|avif|bmp)$/i.test(f.name),
      );
      if (!list.length) {
        if (files.length) showToast(setToast, '没有可识别的图片文件（支持 JPG / PNG / WebP / AVIF）');
        return;
      }
      setBusy({ label: '正在读取照片…', cur: 0, total: list.length });
      const added: Photo[] = [];
      for (let i = 0; i < list.length; i++) {
        setBusy({ label: `正在读取 ${list[i].name}`, cur: i, total: list.length });
        try {
          added.push(await loadPhoto(list[i]));
        } catch (err) {
          console.warn('读取失败', list[i].name, err);
        }
        await new Promise((r) => setTimeout(r, 0));
      }
      setBusy(null);
      if (added.length) {
        setPhotos((prev) => [...prev, ...added]);
        setActiveId(added[0].id);
        showToast(setToast, `已加入 ${added.length} 张照片`);
      } else {
        showToast(setToast, '这些照片读取失败，可能格式不受支持');
      }
    },
    [],
  );

  const removePhoto = useCallback(
    (id: string) => {
      setPhotos((prev) => {
        const next = prev.filter((p) => p.id !== id);
        setActiveId((cur) => (cur === id ? next[0]?.id || '' : cur));
        return next;
      });
    },
    [],
  );

  const loadSample = useCallback(async () => {
    try {
      const sample = await createSamplePhoto();
      sample.id = nextId('demo');
      setPhotos((prev) => [...prev, sample]);
      setActiveId(sample.id);
    } catch (err) {
      showToast(setToast, '示例照片生成失败');
    }
  }, []);

  const onDrop = useCallback(
    (e: DragEvent) => {
      e.preventDefault();
      setDragging(false);
      if (e.dataTransfer?.files?.length) addFiles(e.dataTransfer.files);
    },
    [addFiles],
  );

  /* ------------------------------ 导出 ------------------------------ */
  const doExportOne = useCallback(
    async (photo: Photo, dir: string | null): Promise<{ ok: boolean; msg: string }> => {
      await ensureFonts();
      const s = settingsRef.current;
      const env = buildEnv(photo, s, logoRef.current, extraRef.current);
      const { blob, width, height } = await renderToBlob(env, s.export.format, s.export.quality);
      const name = buildFileName(s.export.namePattern, photo.name, s.export.format);
      const r = dir ? await saveIntoFolder(dir, name, blob) : await saveBlob(name, blob);
      if (!r.ok) return { ok: false, msg: r.error || '保存失败' };
      return { ok: true, msg: `${name} · ${width}×${height} · ${(blob.size / 1024 / 1024).toFixed(2)} MB${r.path ? ' → ' + r.path : ''}` };
    },
    [buildEnv],
  );

  const exportCurrent = useCallback(async () => {
    if (!activePhoto || busy) return;
    setBusy({ label: '正在渲染原图…', cur: 0, total: 1 });
    try {
      const s = settingsRef.current;
      const env = buildEnv(activePhoto, s, logoRef.current, extraRef.current);
      const { blob, width, height } = await renderToBlob(env, s.export.format, s.export.quality);
      const name = buildFileName(s.export.namePattern, activePhoto.name, s.export.format);
      const r = await saveBlob(name, blob);
      if (r.ok) showToast(setToast, `已导出 ${width}×${height} · ${(blob.size / 1024 / 1024).toFixed(2)} MB${r.path ? ' → ' + r.path : ''}`);
      else if (!r.canceled) showToast(setToast, '导出失败：' + (r.error || '未知错误'));
    } catch (err) {
      console.error(err);
      showToast(setToast, '导出失败：' + String(err));
    } finally {
      setBusy(null);
    }
  }, [activePhoto, busy, buildEnv]);

  const exportAll = useCallback(async () => {
    if (!photos.length || busy) return;
    let dir: string | null = null;
    if (isElectron) {
      const picked = await chooseFolder();
      if (!picked.ok || !picked.dir) return;
      dir = picked.dir;
    }
    setBusy({ label: '批量导出中…', cur: 0, total: photos.length });
    let ok = 0;
    let fail = 0;
    const used = new Set<string>();
    for (let i = 0; i < photos.length; i++) {
      const p = photos[i];
      setBusy({ label: `导出 ${p.name}`, cur: i, total: photos.length });
      try {
        let r = await doExportOne(p, dir);
        if (!r.ok && dir) r = await doExportOne(p, null);
        if (r.ok) ok++;
        else fail++;
      } catch (err) {
        console.warn('导出失败', p.name, err);
        fail++;
      }
      await new Promise((r) => setTimeout(r, 30));
    }
    setBusy(null);
    showToast(setToast, `批量导出完成：成功 ${ok} 张${fail ? `，失败 ${fail} 张` : ''}${dir ? ' → ' + dir : ''}`);
    void used;
  }, [photos, busy, isElectron, doExportOne]);

  /* ------------------------------ Logo 上传 ------------------------------ */
  const onLogoFile = useCallback(async (file: File) => {
    try {
      const url = URL.createObjectURL(file);
      const img = await new Promise<HTMLImageElement>((resolve, reject) => {
        const im = new Image();
        im.onload = () => resolve(im);
        im.onerror = reject;
        im.src = url;
      });
      const max = 512;
      const scale = Math.min(1, max / Math.max(img.naturalWidth || max, img.naturalHeight || max));
      const w = Math.max(1, Math.round((img.naturalWidth || max) * scale));
      const h = Math.max(1, Math.round((img.naturalHeight || max) * scale));
      const c = document.createElement('canvas');
      c.width = w;
      c.height = h;
      c.getContext('2d')!.drawImage(img, 0, 0, w, h);
      const dataUrl = c.toDataURL('image/png');
      URL.revokeObjectURL(url);
      setSettings((p) => ({ ...p, logo: { ...p.logo, dataUrl } }));
      showToast(setToast, 'Logo 已添加');
    } catch (err) {
      showToast(setToast, 'Logo 读取失败，请换一张 PNG 图片');
    }
  }, []);

  /* 使用内置 SONY 标志（已去水印的透明 PNG） */
  const applyBuiltinLogo = useCallback(async () => {
    try {
      const res = await fetch(sonyLogoUrl);
      const blob = await res.blob();
      const dataUrl = await new Promise<string>((resolve, reject) => {
        const fr = new FileReader();
        fr.onload = () => resolve(String(fr.result));
        fr.onerror = () => reject(new Error('read fail'));
        fr.readAsDataURL(blob);
      });
      setSettings((p) => ({ ...p, logo: { ...p.logo, dataUrl, mono: true } }));
      showToast(setToast, '已使用内置 SONY 标志');
    } catch (err) {
      showToast(setToast, '内置标志加载失败');
    }
  }, []);

  /* 附加块：上传图片（签名 / 徽章 / 贴纸 / 另一张照片） */
  const onExtraImageFile = useCallback(async (file: File) => {
    try {
      const url = URL.createObjectURL(file);
      const img = await new Promise<HTMLImageElement>((resolve, reject) => {
        const im = new Image();
        im.onload = () => resolve(im);
        im.onerror = reject;
        im.src = url;
      });
      const max = 1024;
      const scale = Math.min(1, max / Math.max(img.naturalWidth || max, img.naturalHeight || max));
      const w = Math.max(1, Math.round((img.naturalWidth || max) * scale));
      const h = Math.max(1, Math.round((img.naturalHeight || max) * scale));
      const c = document.createElement('canvas');
      c.width = w;
      c.height = h;
      c.getContext('2d')!.drawImage(img, 0, 0, w, h);
      const dataUrl = c.toDataURL('image/png');
      URL.revokeObjectURL(url);
      setSettings((p) => ({ ...p, extra: { ...p.extra, imageUrl: dataUrl, kind: 'image' } }));
      showToast(setToast, '附加图片已添加');
    } catch (err) {
      showToast(setToast, '图片读取失败，请换一张 PNG / JPG');
    }
  }, []);

  /* ------------------------------ 自检钩子（研发用） ------------------------------ */
  useEffect(() => {
    const w = window as any;
    w.__selftestExport = async () => {
      const photo = activeRef.current;
      if (!photo) return null;
      await ensureFonts();
      const env: RenderEnv = {
        image: photo.image,
        iw: photo.width,
        ih: photo.height,
        meta: photo.meta,
        settings: settingsRef.current,
        logo: logoRef.current,
        extraImage: extraRef.current,
      };
      const res = renderAtLongSide(env, 2600);
      return res.canvas.toDataURL('image/png');
    };
    w.__selftestShots = async () => {
      const photo = activeRef.current;
      if (!photo) return null;
      await ensureFonts();
      // 自检截图用干净的基线设置（不受界面拖动测试留下的状态影响）
      const rawCur = settingsRef.current;
      const cur: FrameSettings = {
        ...rawCur,
        logo: { ...rawCur.logo, dataUrl: '', pos: 'caption', x: 0.86, y: 0.88, rotate: 0, size: 1, opacity: 0.92, mono: true },
        extra: { ...rawCur.extra, kind: 'auto', imageUrl: '', text: '' },
      };
      const mk = (over: Partial<FrameSettings>): FrameSettings => ({
        ...cur,
        ...over,
        bg: { ...cur.bg, ...(over.bg || {}) },
        device: { ...cur.device, ...(over.device || {}) },
        caption: { ...cur.caption, ...(over.caption || {}) },
        effects: { ...cur.effects, ...(over.effects || {}) },
        logo: { ...cur.logo, ...(over.logo || {}) },
        extra: { ...cur.extra, ...(over.extra || {}) },
        export: { ...cur.export, ...(over.export || {}) },
      });
      const variants: [string, FrameSettings][] = [
        ['v1-camera', mk({ layout: 'camera', bg: { mode: 'blur' } as any })],
        ['v2-split', mk({ layout: 'split', bg: { mode: 'blur' } as any })],
        ['v3-card', mk({ layout: 'card', bg: { mode: 'blur' } as any })],
        ['v4-minimal', mk({ layout: 'minimal', bg: { mode: 'blur' } as any })],
        ['v5-glass', mk({ layout: 'camera', bg: { mode: 'glass' } as any, effects: { glass: 80, film: 16 } as any })],
        ['v6-card-minimal', mk({ layout: 'card', bg: { mode: 'gradient' } as any, caption: { align: 'center' } as any })],
        ['v8-a7m4', mk({ layout: 'camera', device: { id: 'sony-a7m4', colorway: 'black' } as any, bg: { mode: 'blur' } as any })],
      ];
      const out: Record<string, string> = {};
      for (const [name, s] of variants) {
        const env: RenderEnv = { image: photo.image, iw: photo.width, ih: photo.height, meta: photo.meta, settings: s, logo: logoRef.current };
        const res = renderAtLongSide(env, 1100);
        out[name] = res.canvas.toDataURL('image/png');
      }
      // 竖图：验证自动切换侧边排布
      try {
        const pc = document.createElement('canvas');
        pc.width = 1600;
        pc.height = 2400;
        const pg = pc.getContext('2d')!;
        const sw = photo.height * (1600 / 2400);
        pg.drawImage(photo.image as CanvasImageSource, (photo.width - sw) / 2, 0, sw, photo.height, 0, 0, 1600, 2400);
        const penv: RenderEnv = {
          image: pc,
          iw: 1600,
          ih: 2400,
          meta: photo.meta,
          settings: mk({ layout: 'camera', bg: { mode: 'blur' } as any }),
          logo: logoRef.current,
        };
        out['v7-portrait'] = renderAtLongSide(penv, 1100).canvas.toDataURL('image/png');
      } catch (err) {
        console.warn('竖图测试失败', err);
      }
      // 新功能验证：内嵌 Logo / 文案旁 Logo / 自由 Logo / 竖版 / 上下拼接
      try {
        const loadImg = (src: string) =>
          new Promise<HTMLImageElement>((resolve, reject) => {
            const im = new Image();
            im.onload = () => resolve(im);
            im.onerror = reject;
            im.src = src;
          });
        const logoImg = await loadImg(sonyLogoWhiteUrl);
        const mkL = (over: Partial<FrameSettings>, logoOver: Record<string, unknown> = {}): FrameSettings => {
          const base = mk(over);
          return {
            ...base,
            logo: { ...base.logo, dataUrl: 'builtin', mono: true, ...logoOver } as FrameSettings['logo'],
          };
        };
        const newShots: [string, FrameSettings][] = [
          ['v9-moments', mkL({ layout: 'moments' })],
          ['v9b-moments-first', mkL({ layout: 'moments', momentsPhotoFirst: true })],
          ['v11-portrait-camera', mkL({ layout: 'camera', orientation: 'portrait' })],
          ['v12-portrait-card', mkL({ layout: 'card', orientation: 'portrait' })],
          ['v13-split-logo-side', mkL({ layout: 'split', orientation: 'landscape', caption: { ...cur.caption, modelMode: 'text' } as any }, { pos: 'caption' })],
          ['v14-portrait-camera-left', mkL({ layout: 'camera', orientation: 'portrait', evfSide: 'left' })],
          ['v15-logo-free', mkL({ layout: 'camera', orientation: 'landscape', extra: { kind: 'logo' } as any }, { pos: 'free', x: 0.22, y: 0.12, rotate: -12 })],
          ['v16-minimal-logo-inline', mkL({ layout: 'minimal', orientation: 'landscape' })],
          ['v17-extra-text', mkL({
            layout: 'camera',
            orientation: 'landscape',
            caption: { ...cur.caption, modelMode: 'text' } as any,
            extra: { kind: 'text', text: 'Shot with my α6000\n杭州 · 西湖 2026.12' } as any,
          }, { pos: 'caption' })],
          ['v18-extra-image', mkL({
            layout: 'camera',
            orientation: 'landscape',
            caption: { ...cur.caption, modelMode: 'text' } as any,
            extra: { kind: 'image', imageUrl: 'builtin', imageRadius: 24 } as any,
          }, { pos: 'caption', size: 0.7 })],
          ['v17b-extra-text-free', mkL({
            layout: 'minimal',
            orientation: 'landscape',
            extra: { kind: 'text', text: 'Shot by\nNING', textFont: 'serif', textSize: 1.3, textAlign: 'center' } as any,
          }, { pos: 'free', x: 0.16, y: 0.16 })],
        ];
        for (const [name, sv] of newShots) {
          const env2: RenderEnv = { image: photo.image, iw: photo.width, ih: photo.height, meta: photo.meta, settings: sv, logo: logoImg, extraImage: logoImg };
          const res2 = renderAtLongSide(env2, 1100);
          out[name] = res2.canvas.toDataURL('image/png');
        }
        // 竖拍照片：拼接（左右两块等大）+ 自动竖版 + 屏幕铺满/完整对比
        try {
          const vc = document.createElement('canvas');
          vc.width = 1600;
          vc.height = 2400;
          const vg = vc.getContext('2d')!;
          const sw2 = photo.height * (1600 / 2400);
          vg.drawImage(photo.image as CanvasImageSource, (photo.width - sw2) / 2, 0, sw2, photo.height, 0, 0, 1600, 2400);
          const vEnv = (sv: FrameSettings): RenderEnv => ({ image: vc, iw: 1600, ih: 2400, meta: photo.meta, settings: sv, logo: logoImg, extraImage: logoImg });
          const vShots: [string, FrameSettings][] = [
            ['v19-moments-portrait-photo', mkL({ layout: 'moments' })],
            ['v20-moments-portrait-first', mkL({ layout: 'moments', momentsPhotoFirst: true })],
            ['v21-auto-portrait', mkL({ layout: 'camera', orientation: 'auto' })],
            ['v22-moments-portrait-nocap', mkL({ layout: 'moments', caption: { ...cur.caption, show: false } as any })],
          ];
          for (const [name, sv] of vShots) {
            out[name] = renderAtLongSide(vEnv(sv), 1100).canvas.toDataURL('image/png');
          }
        } catch (err) {
          console.warn('竖图拼接自检失败', err);
        }
        try {
          const c1 = mk({ layout: 'camera', orientation: 'landscape', device: { screenFit: 'cover' } as any });
          const c2 = mk({ layout: 'camera', orientation: 'landscape', device: { screenFit: 'contain' } as any });
          out['v23-screen-cover'] = renderAtLongSide({ image: photo.image, iw: photo.width, ih: photo.height, meta: photo.meta, settings: c1, logo: logoImg }, 1100).canvas.toDataURL('image/png');
          out['v24-screen-contain'] = renderAtLongSide({ image: photo.image, iw: photo.width, ih: photo.height, meta: photo.meta, settings: c2, logo: logoImg }, 1100).canvas.toDataURL('image/png');
        } catch (err) {
          console.warn('屏幕填充自检失败', err);
        }
      } catch (err) {
        console.warn('新功能自检截图失败', err);
      }
      return out;
    };
  }, []);

  /* ------------------------------ 文本提示 ------------------------------ */
  const texts = useMemo(() => {
    const meta: PhotoMeta = activePhoto?.meta || {};
    return resolveTexts(meta, settings);
  }, [activePhoto, settings]);

  const extraResolved = resolveExtraKind(settings);

  const metaBadges = useMemo(() => {
    const m = activePhoto?.meta;
    if (!m) return [] as string[];
    const b: string[] = [];
    if (m.make || m.model) b.push(`${m.make || ''} ${m.model || ''}`.trim());
    if (m.lens) b.push(m.lens);
    return b;
  }, [activePhoto]);

  /* ------------------------------ 渲染界面 ------------------------------ */
  return (
    <div className="app" style={{ '--accent': settings.accent } as CSSProperties}>
      <header className="topbar">
        <div className="brand">
          <div className="brand-mark logo-mark">
            <img src={sonyLogoWhiteUrl} alt="SONY" draggable={false} />
          </div>
          <div className="brand-text">
            <strong>FrameLab</strong>
            <span>画框工坊</span>
          </div>
        </div>
        <div className="topbar-mid">
          <span className="pill">本地处理</span>
          <span className="pill">原图画质</span>
          <span className="pill">无水印</span>
          <span className="pill">不限张数</span>
        </div>
        <div className="topbar-right">
          <div className="panel-toggles">
            <button
              type="button"
              className={`btn ghost icon-toggle ${panels.side ? 'is-on' : ''}`}
              title={panels.side ? '隐藏照片栏（给预览腾地方）' : '显示照片栏'}
              onClick={() => setPanels((p) => ({ ...p, side: !p.side }))}
            >
              <PanelLeft size={16} />
            </button>
            <button
              type="button"
              className={`btn ghost icon-toggle ${panels.insp ? 'is-on' : ''}`}
              title={panels.insp ? '隐藏设置栏（给预览腾地方）' : '显示设置栏'}
              onClick={() => setPanels((p) => ({ ...p, insp: !p.insp }))}
            >
              <PanelRight size={16} />
            </button>
          </div>
          <button type="button" className="btn ghost" onClick={loadSample}>
            <Sparkles size={15} /> 示例照片
          </button>
          <button type="button" className="btn primary" onClick={exportCurrent} disabled={!activePhoto || !!busy}>
            <Download size={16} /> 导出原图
          </button>
        </div>
      </header>

      <div className={`workspace ${panels.side ? '' : 'hide-sidebar'} ${panels.insp ? '' : 'hide-inspector'}`}>
        {/* ------------------------------ 左：照片列表 ------------------------------ */}
        <aside className="sidebar">
          <div className="side-head">
            <div className="side-title">
              <h2>照片</h2>
              <span className="side-count">{photos.length}</span>
            </div>
            <button type="button" className="icon-btn" title="添加照片" onClick={() => fileRef.current?.click()}>
              <Plus size={16} />
            </button>
          </div>
          <div className="photo-list">
            {photos.map((p) => (
              <div
                key={p.id}
                className={`photo-item ${p.id === activePhoto?.id ? 'is-active' : ''}`}
                onClick={() => setActiveId(p.id)}
                role="button"
                tabIndex={0}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') setActiveId(p.id);
                }}
              >
                <Thumb photo={p} />
                <div className="photo-meta">
                  <span className="photo-name" title={p.name}>
                    {p.name}
                  </span>
                  <span className="photo-dim">
                    {p.width}×{p.height}
                    {p.isSample ? ' · 示例' : ''}
                  </span>
                </div>
                <button
                  type="button"
                  className="photo-del"
                  title="移除"
                  onClick={(e) => {
                    e.stopPropagation();
                    removePhoto(p.id);
                  }}
                >
                  <X size={13} />
                </button>
              </div>
            ))}
            {!photos.length ? (
              <div className="side-empty">
                <ImagePlus size={22} />
                <p>把照片拖进来，或点右上角 + 添加</p>
              </div>
            ) : null}
          </div>
          <div className="side-foot">
            <button type="button" className="btn ghost sm block" onClick={() => fileRef.current?.click()}>
              <Upload size={14} /> 添加照片
            </button>
            <p className="side-tip">全部在本机处理 · 不上传 · 不压缩 · 无水印 · 无限张数</p>
          </div>
        </aside>

        {/* ------------------------------ 中：画布预览 ------------------------------ */}
        <main
          className="stage"
          onDragOver={(e) => {
            e.preventDefault();
            setDragging(true);
          }}
          onDragLeave={(e) => {
            if (e.currentTarget === e.target) setDragging(false);
          }}
          onDrop={onDrop}
        >
          <div className="stage-inner">
            <div className="canvas-glow" />
            <div className={`canvas-shell ${view.zoom > 1.001 ? 'is-zoomed' : ''}`} ref={shellRef}>
              <canvas
                ref={canvasRef}
                className="preview-canvas"
                style={
                  fit.w
                    ? { width: fit.w, height: fit.h, transform: `translate(${view.x}px, ${view.y}px) scale(${view.zoom})` }
                    : { visibility: 'hidden' }
                }
              />
              {fit.w ? <div className="zoom-hint">滚轮缩放 · 按住拖动平移 · 双击复位</div> : null}
              {view.zoom > 1.001 ? <div className="zoom-badge">{Math.round(view.zoom * 100)}%</div> : null}
            </div>
            {dragging ? (
              <div className="drop-veil">
                <ImagePlus size={26} />
                <span>松开鼠标，把照片加入列表</span>
              </div>
            ) : null}
          </div>
          <div className="stage-bar">
            <div className="chips">
              {LAYOUTS.map((l) => (
                <button
                  key={l.id}
                  type="button"
                  className={`chip ${settings.layout === l.id ? 'is-active' : ''}`}
                  onClick={() => setLayout(l.id)}
                >
                  {l.name}
                </button>
              ))}
            </div>
            <div className="stage-info">
              {exportInfo ? (
                <span className="stage-dim">
                  输出 {exportInfo.w} × {exportInfo.h}
                </span>
              ) : null}
              {activePhoto ? <span className="stage-name">{activePhoto.name}</span> : null}
            </div>
          </div>
          {metaBadges.length ? (
            <div className="meta-badges">
              {metaBadges.map((b) => (
                <span key={b} className="meta-badge">
                  {b}
                </span>
              ))}
            </div>
          ) : null}
        </main>

        {/* ------------------------------ 右：检查器 ------------------------------ */}
        <aside className="inspector">
          <div className="tabs">
            {TABS.map((t) => (
              <button
                key={t.id}
                type="button"
                className={`tab ${tab === t.id ? 'is-active' : ''}`}
                onClick={() => setTab(t.id)}
              >
                {t.icon}
                <span>{t.name}</span>
              </button>
            ))}
          </div>
          <div className="panel-scroll">
            {tab === 'layout' ? (
              <>
                {(() => {
                  const photoLandscape = activePhoto ? activePhoto.width >= activePhoto.height : true;
                  const isMoments = settings.layout === 'moments';
                  const effPortrait =
                    !isMoments &&
                    (settings.orientation === 'portrait' || (settings.orientation === 'auto' && !photoLandscape));
                  const evfNeeded = (settings.layout === 'camera' && effPortrait) || (isMoments && !photoLandscape);
                  return (
                    <>
                      <Section title="画幅方向" hint={isMoments ? '拼接版式自动决定' : '自动 = 跟着原图横竖走'}>
                        {isMoments ? (
                          <p className="hint-text">
                            当前是「拼接」版式：画幅不用选，由原图决定——横图分成上下两块，竖图分成左右两块；每块都和原图一样大，一块原图、一块机身。
                          </p>
                        ) : (
                          <>
                            <Segmented
                              value={settings.orientation}
                              options={[
                                { value: 'auto', label: '自动' },
                                { value: 'landscape', label: '横版' },
                                { value: 'portrait', label: '竖版' },
                              ]}
                              onChange={(v) => setSettings((p) => ({ ...p, orientation: v as FrameSettings['orientation'] }))}
                            />
                            <p className="hint-text">
                              {settings.orientation === 'auto'
                                ? '自动：横拍照片出横版成片，竖拍照片出竖版成片（竖版会把机身旋转 90° 竖放，屏幕也变成竖向，正适合竖拍照片）。'
                                : settings.orientation === 'portrait'
                                  ? '竖版成片（1200 宽）：机身旋转 90° 竖放，屏幕变成竖向，正适合竖拍照片。'
                                  : '横版成片（1600 宽）：相机画框遇到竖拍照片会自动切到侧边排布。'}
                            </p>
                          </>
                        )}
                        {evfNeeded ? (
                          <Row label="取景器位置">
                            <Segmented
                              value={settings.evfSide}
                              options={[
                                { value: 'right', label: '在右' },
                                { value: 'left', label: '在左' },
                              ]}
                              onChange={(v) => setSettings((p) => ({ ...p, evfSide: v as FrameSettings['evfSide'] }))}
                            />
                          </Row>
                        ) : null}
                      </Section>
                      {isMoments ? (
                        <Section title="原图位置" hint="两块一样大，只是换边">
                          <Segmented
                            value={settings.momentsPhotoFirst ? 'first' : 'last'}
                            options={
                              photoLandscape
                                ? [
                                    { value: 'last', label: '原图在下' },
                                    { value: 'first', label: '原图在上' },
                                  ]
                                : [
                                    { value: 'last', label: '原图在右' },
                                    { value: 'first', label: '原图在左' },
                                  ]
                            }
                            onChange={(v) => setSettings((p) => ({ ...p, momentsPhotoFirst: v === 'first' }))}
                          />
                          <p className="hint-text">
                            {photoLandscape
                              ? '横图 → 上下两块：机身块 + 原图块，两块同宽同高，原图完整显示不裁切。'
                              : '竖图 → 左右两块：机身块 + 原图块，两块同宽同高，原图完整显示不裁切。'}
                          </p>
                        </Section>
                      ) : null}
                    </>
                  );
                })()}
                <Section title="画框版式" hint="共 5 种 · 拼接版式两块等大">

                  <div className="layout-grid">
                    {LAYOUTS.map((l) => (
                      <button
                        key={l.id}
                        type="button"
                        className={`layout-card ${settings.layout === l.id ? 'is-active' : ''}`}
                        onClick={() => setLayout(l.id)}
                      >
                        <LayoutGlyph kind={l.id} />
                        <span className="layout-name">{l.name}</span>
                        <em>{l.desc}</em>
                      </button>
                    ))}
                  </div>
                </Section>
                <Section title="文字对齐">
                  <Segmented
                    value={settings.caption.align}
                    options={[
                      { value: 'left', label: '左对齐' },
                      { value: 'center', label: '居中' },
                      { value: 'right', label: '右对齐' },
                    ]}
                    onChange={(v) => upd('caption', { align: v })}
                  />
                </Section>
                <Section title="氛围特效" hint="可自由叠加">
                  <Slider
                    label="液态玻璃"
                    value={settings.effects.glass}
                    min={0}
                    max={100}
                    onChange={(v) => upd('effects', { glass: v })}
                    display={`${settings.effects.glass}%`}
                  />
                  <Slider
                    label="胶片漏光"
                    value={settings.effects.film}
                    min={0}
                    max={100}
                    onChange={(v) => upd('effects', { film: v })}
                    display={`${settings.effects.film}%`}
                  />
                  <p className="hint-text">液态玻璃会给文案和画面加上磨砂玻璃质感底板与高光描边；搭配「风格 → 背景 → 液态玻璃」效果更明显。</p>
                </Section>
              </>
            ) : null}

            {tab === 'style' ? (
              <>
                <Section title="背景">
                  <Segmented
                    value={settings.bg.mode}
                    options={[
                      { value: 'blur', label: '虚化' },
                      { value: 'glass', label: '液态玻璃' },
                      { value: 'solid', label: '纯色' },
                      { value: 'gradient', label: '渐变' },
                    ]}
                    onChange={(v) => upd('bg', { mode: v })}
                  />
                  {settings.bg.mode === 'blur' || settings.bg.mode === 'glass' ? (
                    <div className="stack">
                      <Slider label="模糊强度" value={settings.bg.blur} min={0} max={100} onChange={(v) => upd('bg', { blur: v })} />
                      <Slider label="亮度" value={settings.bg.brightness} min={-50} max={50} onChange={(v) => upd('bg', { brightness: v })} display={`${settings.bg.brightness > 0 ? '+' : ''}${settings.bg.brightness}`} />
                      <Slider label="饱和度" value={settings.bg.saturation} min={-50} max={80} onChange={(v) => upd('bg', { saturation: v })} display={`${settings.bg.saturation > 0 ? '+' : ''}${settings.bg.saturation}`} />
                      <Slider label="压暗遮罩" value={settings.bg.dim} min={0} max={80} onChange={(v) => upd('bg', { dim: v })} display={`${settings.bg.dim}%`} />
                      <Slider label="极光色彩" value={settings.bg.aurora} min={0} max={100} onChange={(v) => upd('bg', { aurora: v })} display={`${settings.bg.aurora}%`} />
                    </div>
                  ) : null}
                  {settings.bg.mode === 'solid' ? (
                    <Row label="背景颜色">
                      <ColorInline value={settings.bg.solid} onChange={(v) => upd('bg', { solid: v })} />
                    </Row>
                  ) : null}
                  {settings.bg.mode === 'gradient' ? (
                    <div className="stack">
                      <Row label="起始色">
                        <ColorInline value={settings.bg.from} onChange={(v) => upd('bg', { from: v })} />
                      </Row>
                      <Row label="结束色">
                        <ColorInline value={settings.bg.to} onChange={(v) => upd('bg', { to: v })} />
                      </Row>
                      <Slider label="角度" value={settings.bg.angle} min={0} max={360} onChange={(v) => upd('bg', { angle: v })} display={`${settings.bg.angle}°`} />
                    </div>
                  ) : null}
                </Section>
                <Section title="质感">
                  <Slider label="暗角" value={settings.bg.vignette} min={0} max={100} onChange={(v) => upd('bg', { vignette: v })} display={`${settings.bg.vignette}%`} />
                  <Slider label="胶片颗粒" value={settings.bg.grain} min={0} max={100} onChange={(v) => upd('bg', { grain: v })} display={`${settings.bg.grain}%`} />
                </Section>
                <Section title="强调色" hint="用于装饰条、辉光与极光">
                  <ColorSwatches presets={ACCENT_PRESETS} value={settings.accent} onChange={setAccent} />
                </Section>
              </>
            ) : null}

            {tab === 'device' ? (
              <>
                <Section title="当前设备" hint="已按 EXIF 自动匹配">
                  <div className="device-hero">
                    <div className="device-hero-mark">
                      <Camera size={18} />
                    </div>
                    <div className="device-hero-text">
                      <strong>{dev.name}</strong>
                      <em>
                        {dev.brand} · {dev.id}
                      </em>
                    </div>
                  </div>
                  <Row label="机身配色">
                    <Segmented
                      value={getColorway(dev, settings.device.colorway) as string}
                      options={colorwaysOf(dev).map((c) => ({ value: c.key as string, label: c.label }))}
                      onChange={(v) => upd('device', { colorway: v })}
                    />
                  </Row>
                  <div className="stack">
                    <Slider label="屏幕玻璃反光" value={settings.device.reflection} min={0} max={100} onChange={(v) => upd('device', { reflection: v })} display={`${settings.device.reflection}%`} />
                    <Slider label="屏幕辉光" value={settings.device.glow} min={0} max={100} onChange={(v) => upd('device', { glow: v })} display={`${settings.device.glow}%`} />
                    <Slider label="机身投影" value={settings.device.shadow} min={0} max={100} onChange={(v) => upd('device', { shadow: v })} display={`${settings.device.shadow}%`} />
                  </div>
                </Section>
                <Section title="机型库" hint={`已载入 ${devices.length} 款`}>
                  <div className="device-list">
                    {devices.map((d) => (
                      <button
                        key={d.id}
                        type="button"
                        className={`device-pill ${d.id === settings.device.id ? 'is-active' : ''}`}
                        onClick={() => upd('device', { id: d.id, colorway: d.defaultColorway })}
                      >
                        {d.name}
                      </button>
                    ))}
                  </div>
                  <p className="hint-text">
                    想加新机型：把机型 JSON 丢进用户数据目录的 <code>devices</code> 文件夹，重启后自动出现在这里，不用改代码。格式说明见项目里的 <code>docs/ADD-DEVICE.md</code>。
                  </p>
                  {isElectron ? (
                    <button type="button" className="btn ghost sm" onClick={() => api.openDevicesDir()}>
                      <FolderOpen size={14} /> 打开机型文件夹
                    </button>
                  ) : null}
                </Section>
              </>
            ) : null}

            {tab === 'text' ? (
              <>
                <Section title="机型行样式" hint="把机型名里的品牌词换成 Logo">
                  <Segmented
                    value={settings.caption.modelMode}
                    options={[
                      { value: 'text', label: '纯文字' },
                      { value: 'logo', label: 'Logo + 型号' },
                      { value: 'logoOnly', label: '仅 Logo' },
                    ]}
                    onChange={(v) => upd('caption', { modelMode: v as FrameSettings['caption']['modelMode'] })}
                  />
                  <p className="hint-text">
                    「Logo + 型号」会把机型行里的品牌词（SONY）换成你自己的 Logo，后面接型号（α6000）；没上传 Logo 时自动回退成纯文字。
                  </p>
                </Section>
                <Section title="文案内容" hint="留空 = 自动读取 EXIF">
                  <div className="trows">
                    <CaptionRow
                      check={settings.caption.showModel}
                      onCheck={(v) => upd('caption', { showModel: v })}
                      label="机型"
                      value={settings.caption.model}
                      auto={texts.model}
                      onChange={(v) => upd('caption', { model: v })}
                    />
                    <CaptionRow
                      check={settings.caption.showLens}
                      onCheck={(v) => upd('caption', { showLens: v })}
                      label="镜头"
                      value={settings.caption.lens}
                      auto={texts.lens}
                      onChange={(v) => upd('caption', { lens: v })}
                    />
                    <CaptionRow
                      check={settings.caption.showParams}
                      onCheck={(v) => upd('caption', { showParams: v })}
                      label="拍摄参数"
                      value={settings.caption.params}
                      auto={texts.params}
                      onChange={(v) => upd('caption', { params: v })}
                    />
                    <CaptionRow
                      check={settings.caption.showDate}
                      onCheck={(v) => upd('caption', { showDate: v })}
                      label="日期时间"
                      value={settings.caption.date}
                      auto={texts.date}
                      onChange={(v) => upd('caption', { date: v })}
                    />
                    <CaptionRow
                      check={settings.caption.showLocation}
                      onCheck={(v) => upd('caption', { showLocation: v })}
                      label="地点"
                      value={settings.caption.location}
                      auto={texts.location || '手动填写，如：杭州 · 西湖'}
                      onChange={(v) => upd('caption', { location: v })}
                    />
                    <CaptionRow
                      check={settings.caption.showCustom}
                      onCheck={(v) => upd('caption', { showCustom: v })}
                      label="自定义一行"
                      value={settings.caption.custom}
                      auto={texts.custom || '署名 / 一句话 / 你的 ID'}
                      onChange={(v) => upd('caption', { custom: v })}
                    />
                  </div>
                </Section>
                <Section title="字体排版">
                  <Row label="字体">
                    <select className="select" value={settings.caption.font} onChange={(e) => upd('caption', { font: e.target.value as FontKey })}>
                      {FONT_OPTIONS.map((f) => (
                        <option key={f.key} value={f.key}>
                          {f.label} · {f.sample}
                        </option>
                      ))}
                    </select>
                  </Row>
                  <div className="stack">
                    <Slider label="字号" value={settings.caption.size} min={0.7} max={1.6} step={0.01} onChange={(v) => upd('caption', { size: v })} display={`×${settings.caption.size.toFixed(2)}`} />
                    <Slider label="字重" value={settings.caption.weight} min={400} max={800} step={100} onChange={(v) => upd('caption', { weight: v })} display={`${settings.caption.weight}`} />
                    <Slider label="字距" value={settings.caption.spacing * 100} min={-2} max={20} step={0.5} onChange={(v) => upd('caption', { spacing: v / 100 })} display={`${(settings.caption.spacing * 100).toFixed(1)}%`} />
                    <Slider label="行高" value={settings.caption.lineHeight} min={1.1} max={1.9} step={0.02} onChange={(v) => upd('caption', { lineHeight: v })} display={settings.caption.lineHeight.toFixed(2)} />
                  </div>
                  <Row label="文字颜色">
                    <ColorInline value={settings.caption.color} onChange={(v) => upd('caption', { color: v })} />
                  </Row>
                </Section>
                <Section title="附加块" hint="机身旁：Logo / 图片 / 文字">
                  <Row label="内容">
                    <Segmented
                      value={settings.extra.kind}
                      options={[
                        { value: 'auto', label: '自动' },
                        { value: 'logo', label: 'Logo' },
                        { value: 'image', label: '图片' },
                        { value: 'text', label: '文字' },
                        { value: 'none', label: '不放' },
                      ]}
                      onChange={(v) => upd('extra', { kind: v as ExtraKind })}
                    />
                  </Row>
                  <p className="hint-text">
                    自动：机型行已带 Logo 时这里自动隐藏不重复；机型行是纯文字时这里显示 Logo。也可以手动选「图片」「文字」或「不放」。
                  </p>
                  {settings.extra.kind === 'auto' &&
                  settings.logo.dataUrl &&
                  settings.caption.showModel &&
                  settings.caption.modelMode !== 'text' ? (
                    <p className="hint-text">现在机型行已经内嵌 Logo，所以附加块自动隐藏了；想在这里放图片或写字，把上面的「内容」改成 图片 / 文字 即可。</p>
                  ) : null}

                  {settings.extra.kind === 'auto' || settings.extra.kind === 'logo' ? (
                    <>
                      <input
                        ref={logoFileRef}
                        type="file"
                        accept="image/png,image/svg+xml,image/webp,image/jpeg"
                        hidden
                        onChange={(e) => {
                          const f = e.target.files?.[0];
                          if (f) onLogoFile(f);
                          e.currentTarget.value = '';
                        }}
                      />
                      {settings.logo.dataUrl ? (
                        <div className="logo-preview">
                          <div className="logo-thumb">
                            <img src={settings.logo.dataUrl} alt="logo" />
                          </div>
                          <div className="logo-actions">
                            <button type="button" className="btn ghost sm" onClick={() => logoFileRef.current?.click()}>
                              更换
                            </button>
                            <button type="button" className="btn ghost sm danger" onClick={() => upd('logo', { dataUrl: '' })}>
                              <Trash2 size={13} /> 移除
                            </button>
                          </div>
                        </div>
                      ) : (
                        <button type="button" className="btn ghost block" onClick={() => logoFileRef.current?.click()}>
                          <Upload size={14} /> 选择 PNG / SVG 图片
                        </button>
                      )}
                      <button type="button" className="btn ghost block logo-builtin" onClick={applyBuiltinLogo} title="已去除水印，白色跟随文字颜色">
                        <span className="logo-builtin-tile">
                          <img src={sonyLogoWhiteUrl} alt="SONY" />
                        </span>
                        使用内置 SONY 标志
                      </button>
                    </>
                  ) : null}

                  {settings.extra.kind === 'image' ? (
                    <>
                      <input
                        ref={extraFileRef}
                        type="file"
                        accept="image/png,image/jpeg,image/webp,image/svg+xml"
                        hidden
                        onChange={(e) => {
                          const f = e.target.files?.[0];
                          if (f) onExtraImageFile(f);
                          e.currentTarget.value = '';
                        }}
                      />
                      {settings.extra.imageUrl ? (
                        <div className="logo-preview">
                          <div className="logo-thumb">
                            <img src={settings.extra.imageUrl} alt="附加图片" />
                          </div>
                          <div className="logo-actions">
                            <button type="button" className="btn ghost sm" onClick={() => extraFileRef.current?.click()}>
                              更换
                            </button>
                            <button type="button" className="btn ghost sm danger" onClick={() => upd('extra', { imageUrl: '' })}>
                              <Trash2 size={13} /> 移除
                            </button>
                          </div>
                        </div>
                      ) : (
                        <button type="button" className="btn ghost block" onClick={() => extraFileRef.current?.click()}>
                          <Upload size={14} /> 选择图片（签名 / 徽章 / 贴纸…）
                        </button>
                      )}
                      <Slider label="图片圆角" value={settings.extra.imageRadius} min={0} max={50} onChange={(v) => upd('extra', { imageRadius: v })} display={`${settings.extra.imageRadius}%`} />
                    </>
                  ) : null}

                  {settings.extra.kind === 'text' ? (
                    <>
                      <textarea
                        className="txt area"
                        rows={3}
                        value={settings.extra.text}
                        placeholder={'第一行，例如：Shot by …\n第二行，可以写地点或一句话'}
                        onChange={(e) => upd('extra', { text: e.target.value })}
                        spellCheck={false}
                      />
                      <Row label="字体">
                        <select className="select" value={settings.extra.textFont} onChange={(e) => upd('extra', { textFont: e.target.value as FontKey })}>
                          {FONT_OPTIONS.map((f) => (
                            <option key={f.key} value={f.key}>
                              {f.label} · {f.sample}
                            </option>
                          ))}
                        </select>
                      </Row>
                      <div className="stack">
                        <Slider label="文字大小" value={settings.extra.textSize} min={0.4} max={2.4} step={0.05} onChange={(v) => upd('extra', { textSize: v })} display={`×${settings.extra.textSize.toFixed(2)}`} />
                        <Slider label="字重" value={settings.extra.textWeight} min={400} max={800} step={100} onChange={(v) => upd('extra', { textWeight: v })} display={`${settings.extra.textWeight}`} />
                        <Slider label="字距" value={settings.extra.textSpacing * 100} min={-2} max={20} step={0.5} onChange={(v) => upd('extra', { textSpacing: v / 100 })} display={`${(settings.extra.textSpacing * 100).toFixed(1)}%`} />
                        <Slider label="行高" value={settings.extra.textLineHeight} min={1.1} max={1.9} step={0.02} onChange={(v) => upd('extra', { textLineHeight: v })} display={settings.extra.textLineHeight.toFixed(2)} />
                      </div>
                      <Row label="文字颜色">
                        <ColorInline value={settings.extra.textColor} onChange={(v) => upd('extra', { textColor: v })} />
                      </Row>
                      <Row label="对齐">
                        <Segmented
                          value={settings.extra.textAlign}
                          options={[
                            { value: 'left', label: '左' },
                            { value: 'center', label: '中' },
                            { value: 'right', label: '右' },
                          ]}
                          onChange={(v) => upd('extra', { textAlign: v as FrameSettings['extra']['textAlign'] })}
                        />
                      </Row>
                    </>
                  ) : null}

                  {extraResolved !== 'none' ? (
                    <>
                      <div className="stack">
                        {extraResolved !== 'text' ? (
                          <Slider
                            label={extraResolved === 'image' ? '图片大小' : 'Logo 尺寸'}
                            value={settings.logo.size}
                            min={0.3}
                            max={3.5}
                            step={0.05}
                            onChange={(v) => upd('logo', { size: v })}
                            display={`×${settings.logo.size.toFixed(2)}`}
                          />
                        ) : null}
                        <Slider label="角度微调" value={settings.logo.rotate} min={-30} max={30} step={1} onChange={(v) => upd('logo', { rotate: v })} display={`${settings.logo.rotate}°`} />
                        <Slider label="不透明度" value={Math.round(settings.logo.opacity * 100)} min={10} max={100} onChange={(v) => upd('logo', { opacity: v / 100 })} display={`${Math.round(settings.logo.opacity * 100)}%`} />
                      </div>
                      <Row label="位置">
                        <select className="select" value={settings.logo.pos} onChange={(e) => upd('logo', { pos: e.target.value as LogoPos })}>
                          {LOGO_POS.map((o) => (
                            <option key={o.value} value={o.value}>
                              {o.label}
                            </option>
                          ))}
                        </select>
                      </Row>
                      {settings.logo.pos === 'free' ? (
                        <p className="hint-text">在预览画面里直接按住它拖动摆位置（不会拖出画面）；双击它回到右下角默认位置。</p>
                      ) : null}
                      {extraResolved === 'logo' ? (
                        <div className="switch-row">
                          <span>单色（跟随文字颜色）</span>
                          <Switch checked={settings.logo.mono} onChange={(v) => upd('logo', { mono: v })} label="单色" />
                        </div>
                      ) : null}
                    </>
                  ) : null}
                </Section>
              </>
            ) : null}

            {tab === 'export' ? (
              <>
                <Section title="导出设置">
                  <Row label="格式">
                    <Segmented
                      value={settings.export.format}
                      options={[
                        { value: 'jpeg', label: 'JPEG' },
                        { value: 'png', label: 'PNG' },
                        { value: 'webp', label: 'WebP' },
                      ]}
                      onChange={(v) => upd('export', { format: v })}
                    />
                  </Row>
                  {settings.export.format !== 'png' ? (
                    <Slider
                      label="画质"
                      value={Math.round(settings.export.quality * 100)}
                      min={70}
                      max={100}
                      onChange={(v) => upd('export', { quality: v / 100 })}
                      display={`${Math.round(settings.export.quality * 100)}%`}
                    />
                  ) : null}
                  <Row label="输出长边">
                    <select
                      className="select"
                      value={String(settings.export.longSide)}
                      onChange={(e) => upd('export', { longSide: Number(e.target.value) })}
                    >
                      <option value="0">自动（按原图分辨率智能匹配）</option>
                      <option value="3000">3000 px</option>
                      <option value="4000">4000 px</option>
                      <option value="5000">5000 px</option>
                      <option value="6000">6000 px</option>
                      <option value="8000">8000 px</option>
                    </select>
                  </Row>
                  <Row label="文件名">
                    <FieldInput
                      value={settings.export.namePattern}
                      placeholder="{name}_framelab"
                      onChange={(v) => upd('export', { namePattern: v })}
                      mono
                    />
                  </Row>
                  <p className="hint-text">
                    变量：<code>{'{name}'}</code> 原文件名、<code>{'{date}'}</code> 日期。留空自动使用「原名_framelab」。
                  </p>
                </Section>
                <div className="export-box">
                  {exportInfo ? (
                    <div className="export-dim">
                      <span>当前输出</span>
                      <strong>
                        {exportInfo.w} × {exportInfo.h} px
                      </strong>
                    </div>
                  ) : null}
                  <button type="button" className="btn primary lg block" onClick={exportCurrent} disabled={!activePhoto || !!busy}>
                    <Download size={17} /> 导出原图（当前照片）
                  </button>
                  <button type="button" className="btn ghost block" onClick={exportAll} disabled={!photos.length || !!busy}>
                    <FolderOpen size={16} /> 批量导出全部（{photos.length} 张）
                  </button>
                  <p className="hint-text center">原图分辨率 · 无水印 · 不限次数 · 不收费 · 全部在本机完成</p>
                </div>
              </>
            ) : null}
          </div>
        </aside>
      </div>

      {busy ? (
        <div className="busy-veil">
          <div className="busy-card">
            <div className="busy-ring" />
            <div className="busy-text">
              <strong>{busy.label}</strong>
              {busy.total > 1 ? (
                <span>
                  {busy.cur + 1} / {busy.total}
                </span>
              ) : null}
            </div>
          </div>
        </div>
      ) : null}
      {toast ? <div className="toast">{toast}</div> : null}

      <input
        ref={fileRef}
        type="file"
        multiple
        accept="image/jpeg,image/png,image/webp,image/avif,image/bmp"
        hidden
        onChange={(e) => {
          const fs = e.target.files;
          if (fs && fs.length) addFiles(fs);
          e.currentTarget.value = '';
        }}
      />
    </div>
  );
}

/* ------------------------------ 子组件 ------------------------------ */

function Thumb({ photo }: { photo: Photo }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const c = ref.current;
    if (!c) return;
    const g = c.getContext('2d');
    if (!g) return;
    const S = 96;
    if (c.width !== S) {
      c.width = S;
      c.height = S;
    }
    g.clearRect(0, 0, S, S);
    const s = Math.max(S / photo.width, S / photo.height);
    const w = photo.width * s;
    const h = photo.height * s;
    try {
      g.drawImage(photo.image, (S - w) / 2, (S - h) / 2, w, h);
    } catch (_) {}
  }, [photo]);
  return <canvas ref={ref} className="thumb" width={96} height={96} />;
}

function CaptionRow({
  check,
  onCheck,
  label,
  value,
  auto,
  onChange,
}: {
  check: boolean;
  onCheck: (v: boolean) => void;
  label: string;
  value: string;
  auto: string;
  onChange: (v: string) => void;
}) {
  return (
    <div className={`trow ${check ? 'is-on' : ''}`}>
      <Switch checked={check} onChange={onCheck} label={label} />
      <div className="trow-main">
        <span className="trow-label">{label}</span>
        <input
          className="txt"
          type="text"
          value={value}
          placeholder={auto}
          onChange={(e) => onChange(e.target.value)}
          spellCheck={false}
          title="留空则自动读取；输入内容可作为所有照片的统一文案"
        />
      </div>
    </div>
  );
}

function LayoutGlyph({ kind }: { kind: LayoutId }) {
  const ac = 'var(--accent)';
  return (
    <svg viewBox="0 0 92 66" className="glyph" aria-hidden="true">
      {kind === 'camera' ? (
        <>
          <rect x="8" y="9" width="76" height="34" rx="5" fill="rgba(255,255,255,0.07)" stroke="rgba(255,255,255,0.18)" />
          <rect x="15" y="15" width="42" height="22" rx="2" fill={ac} opacity="0.55" />
          <circle cx="70" cy="22" r="6" fill="rgba(255,255,255,0.10)" />
          <rect x="68" y="31" width="10" height="4" rx="2" fill="rgba(255,255,255,0.14)" />
          <rect x="8" y="50" width="22" height="3" rx="1.5" fill={ac} />
          <rect x="8" y="56" width="44" height="2.5" rx="1.2" fill="rgba(255,255,255,0.28)" />
          <rect x="8" y="61" width="30" height="2.5" rx="1.2" fill="rgba(255,255,255,0.16)" />
        </>
      ) : null}
      {kind === 'split' ? (
        <>
          <rect x="8" y="6" width="76" height="27" rx="3" fill="rgba(255,255,255,0.10)" stroke="rgba(255,255,255,0.16)" />
          <rect x="8" y="38" width="40" height="20" rx="4" fill="rgba(255,255,255,0.07)" stroke="rgba(255,255,255,0.18)" />
          <rect x="13" y="43" width="20" height="10" rx="1.5" fill={ac} opacity="0.55" />
          <rect x="54" y="41" width="14" height="3" rx="1.5" fill={ac} />
          <rect x="54" y="47" width="26" height="2.5" rx="1.2" fill="rgba(255,255,255,0.28)" />
          <rect x="54" y="52" width="20" height="2.5" rx="1.2" fill="rgba(255,255,255,0.16)" />
        </>
      ) : null}
      {kind === 'card' ? (
        <>
          <rect x="17" y="4" width="58" height="58" rx="3" fill="rgba(255,255,255,0.14)" stroke="rgba(255,255,255,0.2)" />
          <rect x="22" y="9" width="48" height="29" rx="1.5" fill={ac} opacity="0.55" />
          <rect x="22" y="43" width="18" height="2.6" rx="1.3" fill="rgba(255,255,255,0.42)" />
          <rect x="22" y="49" width="32" height="2.4" rx="1.2" fill="rgba(255,255,255,0.24)" />
          <rect x="22" y="54" width="24" height="2.4" rx="1.2" fill="rgba(255,255,255,0.16)" />
        </>
      ) : null}
      {kind === 'minimal' ? (
        <>
          <rect x="20" y="8" width="52" height="30" rx="3" fill="rgba(255,255,255,0.12)" stroke="rgba(255,255,255,0.16)" />
          <rect x="36" y="44" width="20" height="3" rx="1.5" fill={ac} />
          <rect x="26" y="51" width="40" height="2.6" rx="1.3" fill="rgba(255,255,255,0.3)" />
          <rect x="32" y="57" width="28" height="2.4" rx="1.2" fill="rgba(255,255,255,0.16)" />
        </>
      ) : null}
      {kind === 'moments' ? (
        <>
          {/* 两块等大：上=机身块（左机身右文字），下=原图块 */}
          <rect x="14" y="3" width="64" height="28" rx="2.5" fill="rgba(255,255,255,0.06)" stroke="rgba(255,255,255,0.16)" />
          <rect x="18" y="9" width="24" height="16" rx="2.5" fill="rgba(255,255,255,0.1)" stroke="rgba(255,255,255,0.2)" />
          <rect x="22" y="12" width="12" height="10" rx="1" fill={ac} opacity="0.6" />
          <rect x="47" y="10" width="10" height="2.4" rx="1.2" fill={ac} />
          <rect x="47" y="15" width="25" height="2.8" rx="1.4" fill="rgba(255,255,255,0.4)" />
          <rect x="47" y="20.5" width="18" height="2.4" rx="1.2" fill="rgba(255,255,255,0.2)" />
          <rect x="14" y="35" width="64" height="28" rx="2.5" fill="rgba(255,255,255,0.12)" stroke="rgba(255,255,255,0.16)" />
          <circle cx="32" cy="45" r="4" fill="rgba(255,255,255,0.16)" />
          <path d="M20 58 L32 48 L41 55 L50 50 L72 58 Z" fill="rgba(255,255,255,0.14)" />
        </>
      ) : null}
    </svg>
  );
}
