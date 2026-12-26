/**
 * 设备（相机机身）描述规范
 * ------------------------------------------------------------
 * 坐标系：以「机身宽度」为 1 个单位。x 向右为 0→1，y 向下为 0→1/aspect。
 * 所有长度（宽高、圆角、字号）都以机身宽度为单位，这样任意缩放下比例一致。
 *
 * 新增机型只需写一个 JSON/TS 对象（见 docs/ADD-DEVICE.md）：
 *  - 可以放 src/core/devices/ 里由 import 注册（内置机型）
 *  - 也可以丢进用户数据目录的 devices/ 文件夹（运行时热加载，无需重新打包）
 */

export interface RectW {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface DevicePalette {
  /** 机身主色 */
  body: string;
  bodyHi: string;
  bodyLo: string;
  /** 顶部金属板上沿/中/下 */
  top: string;
  topHi: string;
  topLo: string;
  /** 蒙皮/防滑橡胶 */
  rubber: string;
  /** 机身上小字颜色 */
  text: string;
  /** 屏幕边框底色 */
  bezel: string;
  /** 屏幕未覆盖处的底色 */
  screenBg: string;
}

export interface DialSpec {
  /** 圆心 x（宽度单位） */
  cx: number;
  w: number;
  h: number;
  /** 顶部 y（可为负，表示高出机身顶边） */
  top: number;
  kind?: 'knurled' | 'smooth';
}

export interface ButtonSpec {
  kind?: 'key' | 'wheel' | 'play';
  /** 左上角 x / y（宽度单位） */
  x?: number;
  y?: number;
  w?: number;
  h?: number;
  r?: number;
  label?: string;
  /** wheel 用：圆心与半径 */
  cx?: number;
  cy?: number;
}

export interface TextMark {
  x: number;
  y: number;
  text: string;
  size: number;
  color?: string;
  weight?: number;
  align?: 'left' | 'center' | 'right';
  spacing?: number;
  opacity?: number;
  font?: 'sans' | 'mono' | 'serif';
}

export interface DeviceSpec {
  id: string;
  brand: string;
  /** 机型短名，如 α6000 */
  model: string;
  /** 展示名，如 SONY α6000 */
  name: string;
  /** EXIF Model / Make 可匹配的别名（不区分大小写） */
  aliases: string[];
  /** 机身宽高比（宽 / 高） */
  aspect: number;
  /** 机身圆角 */
  radius?: number;
  /** 顶部金属板高度（宽度单位） */
  topPlate?: number;
  palettes: Record<string, DevicePalette>;
  defaultColorway: string;
  /** 取景屏（照片画进这里），3:2 比例最佳 */
  screen: RectW;
  /** 屏幕外框（比屏幕大一圈） */
  bezel?: RectW;
  /** 电子取景器（可选） */
  evf?: RectW & { rim?: number };
  dials?: DialSpec[];
  buttons?: ButtonSpec[];
  marks?: TextMark[];
  /** 右侧握柄（可选） */
  grip?: RectW;
  /**
   * 实拍机身图（可选）。给了 image 就用图片绘制机身，不再走矢量绘制。
   * screenFrac 为照片嵌入区在图片中的归一化矩形（0..1，相对图片宽/高）。
   */
  image?: {
    src: string;
    width: number;
    height: number;
    screenFrac: RectW;
    /** 屏幕玻璃整体范围（用于先把原图的灰色屏幕盖成黑底） */
    glassFrac?: RectW;
  };
  /** 结构版本，预留 */
  schemaVersion?: number;
}

export interface DeviceDrawOptions {
  colorway?: string;
  /** 屏幕玻璃反光 0..100 */
  reflection?: number;
  /** 屏幕辉光 0..100 */
  glow?: number;
  /** 实拍机身图（已解码的 Image） */
  image?: HTMLImageElement | null;
  /** 把照片画进屏幕的回调，rect 为屏幕矩形（px，当前变换空间） */
  paintScreen?: (screen: RectW) => void;
}
