# FrameLab · 画框工坊

> 把照片嵌进相机，把参数写进画框。
>
> 本地离线运行的照片画框 / 相机参数排版工具 — **原图画质 · 无水印 · 不限张数 · 完全免费**。

![FrameLab 界面](docs/screenshots/app-ui.png)

FrameLab 是一款为摄影爱好者准备的桌面软件：拖入照片，它会自动读取 EXIF（机型、镜头、焦段、
光圈、快门、ISO、拍摄时间），把照片放进一台根据参数自动匹配的相机机身屏幕里，再配上一套
讲究的排版和几档可调的氛围特效，最后一键导出原图分辨率的成片。

所有处理都在你自己的电脑上完成：**不联网、不上传、不压缩、不加水印、不限张数、不收费**。

---

## ✨ 功能特性

- **相机画框**：内置 SONY α6000 **石墨灰**实拍级机身图（从效果截图中抠出的透明底 PNG），照片嵌进机身屏幕，
  带屏幕玻璃反光、屏幕辉光、机身剪影柔和投影；成片再大，机身细节也清晰自然。
- **EXIF 自动识别**：自动匹配机型库里的机身（内置 SONY α6000，可自由扩展），
  读取镜头、焦段、光圈、快门、ISO、拍摄时间、GPS，读不到也能手动补填。
- **四种版式**：相机画框 / 上下分屏 / 拍立得卡片 / 极简留白；竖图会自动切换为侧边分屏排布。
- **背景风格**：照片虚化、液态玻璃、纯色、渐变；可调模糊、亮度、饱和度、压暗、极光色彩。
- **氛围特效**：液态玻璃底板与玻璃文案条、胶片漏光、暗角、胶片颗粒。
- **字体排版**：5 套内置字体（Inter / Space Grotesk / Playfair Display / JetBrains Mono /
  系统黑体），字号、字重、字距、行高、颜色、对齐方式全可调。
- **Logo 自定义**：上传 PNG / SVG 作为署名，尺寸、位置、不透明度、单色跟随文字颜色可调。
- **原图导出**：JPEG / PNG / WebP，画质可调，输出长边默认按原图分辨率智能匹配（最高 8000px），
  批量导出整批照片。
- **机型可扩展**：往用户数据目录丢一个机型 JSON 就能新增一台相机，不用改代码
  （见 [docs/ADD-DEVICE.md](docs/ADD-DEVICE.md)）。
- **预览可缩放**：预览画布默认自适应窗口（再大的原图也不会超出屏幕），支持 50%–400% 缩放；
  点「适应」一键还原，或按住 Ctrl 滚动鼠标滚轮缩放。
- **内置 SONY 标志**：顶栏使用 SONY 字标（已去水印透明化）；「文字 → Logo」里也有一键使用内置 SONY 标志的按钮，
  与大尺寸、位置、单色跟随文字颜色等参数配合使用。
- **纯本地**：图片只在你电脑内存里处理，不经过任何服务器。

| 相机画框 | 上下分屏 |
| --- | --- |
| ![camera](docs/screenshots/layout-camera.png) | ![split](docs/screenshots/layout-split.png) |

| 拍立得卡片 | 极简留白 | 液态玻璃 |
| --- | --- | --- |
| ![card](docs/screenshots/layout-card.png) | ![minimal](docs/screenshots/layout-minimal.png) | ![glass](docs/screenshots/style-glass.png) |

---

## 🚀 直接使用（Windows）

到本仓库的 [Releases 页面](https://github.com/zhenniupili-design/framelab/releases/latest) 下载：

- `FrameLab-1.0.0-portable.exe` — 便携版，双击即用，不需要安装，可以直接发给朋友。
- `FrameLab-1.0.0-setup.exe` — 安装版，会创建开始菜单和桌面快捷方式。

支持 Windows 10 / 11（64 位）。首次打开会自动载入一张示例照片方便试手，把你自己的照片
拖进窗口即可开始。照片只在本机处理，关闭软件后不会留下任何副本。

---

## 🛠 从源码运行 / 打包

需要 Node.js 18+。

```bash
npm install
npm run dev            # 浏览器开发模式（仅调试界面）
npm start              # 构建前端 + 启动 Electron 桌面应用
npm run dist:portable  # 打包便携版 exe → release/
npm run dist           # 打包便携版 + 安装版
```

修改图标资源后可以用 `scripts/make-icon.cjs` 重新生成 `build/icon.png` / `build/icon.ico`。

---

## 🧱 技术栈与目录结构

- **桌面外壳**：Electron（`electron/main.cjs`、`electron/preload.cjs`）
- **界面**：React 19 + TypeScript + Vite，自绘暗色界面，图标来自 [lucide](https://lucide.dev/)（ISC）
- **渲染引擎**：纯 Canvas 2D 程序化绘制，无任何图片素材依赖（`src/core/render.ts`）
- **EXIF**：自己维护的 EXIF 读取封装，基于 [exifr](https://github.com/MikeKovarik/exifr)（MIT）
- **字体**：Inter / Space Grotesk / Playfair Display / JetBrains Mono（均为 SIL OFL 1.1，已随项目内置）

```
framelab/
├─ electron/            桌面主进程（窗口、保存对话框、外部机型加载）
├─ src/
│  ├─ core/
│  │  ├─ render.ts      排版几何 + Canvas 渲染管线（背景 / 机身 / 文案 / Logo / 颗粒）
│  │  ├─ export.ts      导出与批量保存
│  │  ├─ exif.ts        EXIF 读取与照片载入
│  │  ├─ sample.ts      示例照片生成
│  │  ├─ types.ts       设置数据结构与默认值
│  │  ├─ color.ts       颜色工具
│  │  ├─ fonts.ts       字体加载与字体栈
│  │  └─ devices/       机型描述规范 + 绘制器 + 内置机型
│  ├─ ui/controls.tsx   通用控件
│  ├─ App.tsx           应用主体
│  └─ styles.css        界面样式
├─ examples/devices/    外部机型 JSON 示例
├─ docs/ADD-DEVICE.md   新增机型教程
└─ scripts/             图标生成脚本
```

---

## 📦 发行说明

- 版本：1.0.0
- 平台：Windows 10 / 11 x64
- 许可：MIT（见 [LICENSE](LICENSE)）

## 素材与商标说明

- 机身图由用户提供的效果截图抠图处理而来（见 scripts/prepare-assets.cjs），SONY 字标图片由用户提供并去除了第三方水印，均仅用于个人使用与功能演示；
  如相关权利人对素材使用有异议，请通过 Issue 联系，我们会立即替换或移除。
- SONY、α6000 等为索尼公司商标，本项目与该品牌无任何关联或授权关系。

## 声明

FrameLab 为独立实现的原创项目，与任何第三方商业软件无关，也不包含任何第三方软件的
代码、素材或字体文件。界面中出现的品牌名称（如 SONY、α6000）仅用于标识用户自己的拍摄
设备，相关商标归其各自权利人所有。
