# 新增机型（不用改代码）

FrameLab 的机身是按一份 **JSON 描述**实时绘制出来的。只要给出一份符合规范的 JSON，
任何一台相机都能出现在「设备」面板里，并参与 EXIF 自动匹配。

## 两种放法

1. **运行时热加载（推荐给自己加机型）**
   把 `xxx.json` 放进 FrameLab 的用户数据目录下的 `devices/` 文件夹：
   - 文件夹位置：点「设备 → 打开机型文件夹」即可打开；
   - 一般在 `%APPDATA%\FrameLab\devices\`；
   - 放进去后**重启软件**，就会出现在「机型库」里，并参与自动匹配。
2. **内置到源码里（适合贡献给项目）**
   把 JSON 转成 `src/core/devices/xxx.ts` 并在 `src/core/devices/index.ts` 里
   `registerDevice(...)`，或者直接把 `import` 出来的对象 `registerDevice` 即可。

> `examples/devices/` 里有两份可以直接复制的示例。

## 坐标系（很重要）

- 以**机身宽度**为 1 个单位，**x 向右 0 → 1**。
- **y 向下**，单位同样是机身宽度；所以机身的 y 范围是 `0 → 1 / aspect`。
  例如 `aspect = 1.72`（宽高比 1.72:1）时，机身高度是 `0.5814`。
- 所有长度（宽、高、圆角、字号）都用「机身宽度的比例」，所以缩放到任何输出尺寸比例都不变。
- `y` 允许为负，用来画高出机身顶边的拨轮。

## 字段表

| 字段 | 必填 | 说明 |
| --- | --- | --- |
| `id` | ✅ | 唯一标识，小写字母与短横线，如 `sony-a6000` |
| `brand` | ✅ | 品牌，如 `Sony` |
| `model` | ✅ | 机型短名，如 `α6000` |
| `name` | ✅ | 展示名，如 `SONY α6000`（EXIF 文案的默认机型名） |
| `aliases` | ✅ | 可用于匹配 EXIF `Make/Model` 的别名数组，不区分大小写、忽略空格与符号 |
| `aspect` | ✅ | 机身宽高比 = 宽 ÷ 高 |
| `radius` | | 机身圆角，默认 `0.078` |
| `topPlate` | | 顶部金属板高度，默认 `0.11` |
| `defaultColorway` | ✅ | 默认配色 key，必须在 `palettes` 里 |
| `palettes` | ✅ | 配色表，每个 key 是一套颜色，见下 |
| `screen` | ✅ | 屏幕（照片嵌进去的矩形）：`{ x, y, w, h }`，建议用 3:2 比例 |
| `bezel` | | 屏幕外框（比屏幕大一圈）：`{ x, y, w, h }` |
| `evf` | | 电子取景器：`{ x, y, w, h }`，可省略 |
| `dials` | | 顶部拨轮数组：`{ cx, w, h, top }`，`top` 可为负 |
| `buttons` | | 按键数组，见下 |
| `marks` | | 机身上的小字，见下 |
| `grip` | | 右侧握柄：`{ x, y, w, h }`，可省略 |
| `image` | | 用实拍机身图代替矢量绘制：`{ src, width, height, screenFrac, glassFrac? }`，见下 |

### 用实拍机身图（`image`）

如果有一张去好底（透明 PNG）的机身背面图，可以直接用图片当机身：

```jsonc
"image": {
  "src": "图片地址（打包进项目时用 import 得到的 URL）",
  "width": 1130,
  "height": 600,
  "screenFrac": { "x": 0.127, "y": 0.342, "w": 0.454, "h": 0.57 },  // 照片嵌入区（相对图片宽高的 0..1）
  "glassFrac": { "x": 0.065, "y": 0.342, "w": 0.579, "h": 0.57 }  // 可选：屏幕玻璃总区域，会先盖成黑底
}
```

- `screenFrac` 建议做成 3:2（例如 w=0.454、h=0.57，图片宽高比 aspect=1.8833 时正好 3:2）。
- 使用 `image` 时，`aspect` 必须等于图片宽高比，`screen` 也要按同一矩形填写（单位是机身宽度），
  内置的 `src/core/devices/a6000.ts` 就是完整示例。

### palettes 每个配色包含

| 键 | 说明 |
| --- | --- |
| `body` / `bodyHi` / `bodyLo` | 机身主色、上亮部、下暗部 |
| `top` / `topHi` / `topLo` | 顶部金属板中调、高光、暗部 |
| `rubber` | 橡胶件颜色 |
| `text` | 机身上小字颜色 |
| `bezel` | 屏幕外框底色 |
| `screenBg` | 屏幕未覆盖区域底色 |

颜色用十六进制或 `rgba()` 字符串。想要「银色机身」就把 `top*` 设成亮银灰；
「黑色机身」就把 `top*` 设成深灰。

### buttons 支持三种

```jsonc
{ "kind": "key",   "x": 0.775, "y": 0.176, "w": 0.088, "h": 0.04, "r": 0.02, "label": "MENU" }
{ "kind": "wheel", "cx": 0.836, "cy": 0.408 }
{ "kind": "play",  "x": 0.772, "y": 0.498, "w": 0.092, "h": 0.038, "r": 0.019 }
```

- `key`：圆角矩形按键，`label` 为按键上的小字（可省略）。
- `wheel`：圆形滚轮（含四向箭头与中心键），用 `cx / cy` 定位。
- `play`：带回放三角图标的按键。

### marks 小字

```jsonc
{ "x": 0.288, "y": 0.071, "text": "SONY", "size": 0.0185, "weight": 700,
  "spacing": 0.2, "color": "rgba(44,49,56,0.78)", "align": "left", "font": "sans" }
```

- `size` 是字号（机身宽度比例）。
- `align` 可为 `left / center / right`；`font` 可为 `sans / mono / serif`。

## 一个完整示例

```json
{
  "id": "sony-a7m4",
  "brand": "Sony",
  "model": "α7 IV",
  "name": "SONY α7 IV",
  "aliases": ["ILCE-7M4", "A7M4", "A7 IV"],
  "aspect": 1.66,
  "radius": 0.086,
  "topPlate": 0.098,
  "defaultColorway": "black",
  "palettes": {
    "black": {
      "body": "#0f1012", "bodyHi": "#25282d", "bodyLo": "#060708",
      "top": "#2b2e33", "topHi": "#50555d", "topLo": "#14161a",
      "rubber": "#0a0b0c", "text": "rgba(224,229,236,0.70)",
      "bezel": "#08090b", "screenBg": "#040506"
    }
  },
  "screen": { "x": 0.07, "y": 0.165, "w": 0.585, "h": 0.39 },
  "bezel": { "x": 0.05, "y": 0.145, "w": 0.625, "h": 0.43 },
  "evf": { "x": 0.04, "y": -0.03, "w": 0.2, "h": 0.175 },
  "dials": [
    { "cx": 0.815, "w": 0.16, "h": 0.085, "top": -0.05 }
  ],
  "buttons": [
    { "kind": "key", "x": 0.775, "y": 0.17, "w": 0.09, "h": 0.04, "r": 0.02, "label": "MENU" },
    { "kind": "wheel", "cx": 0.836, "cy": 0.4 }
  ],
  "marks": [
    { "x": 0.29, "y": 0.066, "text": "SONY", "size": 0.019, "weight": 700, "spacing": 0.2, "color": "rgba(255,255,255,0.5)" }
  ]
}
```

## 小技巧

- 先复制 `examples/devices/sony-a7m4.json` 改名字最快。
- 屏幕 `w : h` 用 3:2（例如 `0.585 : 0.39`）最接近相机 LCD，照片不会出现黑边。
- 屏幕矩形必须落在机身内：`screen.x + screen.w <= 1`、`screen.y + screen.h <= 1 / aspect`，否则会被判为无效而不加载。
- 校验失败时，软件会在开发者工具控制台（`Ctrl+Shift+I`）打印原因，按提示改即可。
