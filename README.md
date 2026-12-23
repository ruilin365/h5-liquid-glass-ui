# 液态玻璃 UI 模板 · Liquid Glass UI (H5)

悬浮底栏 + 玻璃滑块 + 开关（磨砂轨道 / 玻璃拇指），带**边缘折射**与**轻微色散彩边**的纯前端 H5 模板。
零依赖、零构建，直接打开 `index.html` 就能看效果，也可以只拷贝 `css/liquid-glass.css`、`js/glass.js`、`js/ui.js` 三份文件进自己的项目。

> 来源：这套底栏 / 滑块 / 开关的液态玻璃效果，来自锁屏软件 [ClockLockScreen](https://github.com/ruilin365/ClockLockScreen) 的设置界面；因为它是纯前端实现，开发时顺手把公共部分抽出来单独开源成这份 H5 模板。
>
> 原理：`glass.js` 按圆角矩形 SDF 生成位移贴图 → SVG `feDisplacementMap`（R/G/B 三路做色散）→ CSS `backdrop-filter: url(#filter)`，由浏览器合成器实时采样元素背后的真实画面。
> 不依赖 WPF、不截图、不闪烁、不重影；仅 Chromium 内核支持 `backdrop-filter: url()`（Chrome / Edge / WebView2），其它浏览器自动退化为普通 `blur` 磨砂。

![浅色 · 极光背景](previews/light-aurora.png)

| 浅色 · 日落背景 | 深色 · 条纹背景（看折射与色散） |
| --- | --- |
| ![浅色 · 日落](previews/light-sunset.png) | ![深色 · 条纹](previews/dark-stripes.png) |

## 特性

- **悬浮底栏（.app-dock）**：底栏底板磨砂（`blur 10px`）+ 边缘向内折射 + R/G/B 色散彩边；底栏本体透明。
- **玻璃滑块（.dock-indicator）**：只折射不模糊，叠在图标上层、文字清晰；主色半透明 + 顶部高光。
- **拖动交互（js/ui.js）**：按下镜片弹起放大（109×85，上下各超出底栏 9.5px），拖动跟手、越界橡皮筋、速度越快越拉宽压扁（jelly），松手按甩动方向吸附最近项并落下回弹；镜片附近图标放大。
- **开关（.win-switch）**：轨道磨砂（`blur 8px`、开启进度渐变到主色），拇指是清透玻璃珠；点击切换，按住左右拖动过一半松手也切换。
- **深浅主题**：根节点加 `.dark-mode` 即切换（`.app-dock` / `.win-switch` 的配色变量自动切换），并适配 `prefers-color-scheme` 的演示开关。
- **参数面板**：演示页右侧实时调 9 个参数（边缘折射 / 色散 / 整体缩放 / 模糊 / 饱和度…），可一键重置、复制 JSON。
- **URL hash 覆盖**：`index.html#theme=dark&bg=stripes&edgeRefraction=0.35&dispersion=3`（`theme=dark|light`、`bg=aurora|sunset|stripes`）。

## 快速开始

```bash
# 直接双击打开即可（无需服务器；file:// 可运行）
index.html
```

引入自己的项目（最小三件套）：

```html
<link rel="stylesheet" href="css/liquid-glass.css">

<!-- 底栏：容器需是已定位（position: relative / absolute / fixed）的舞台 -->
<nav class="app-dock">
  <span class="dock-indicator"></span>
  <button class="nav-item nav-active" type="button">图标 + 文字</button>
  <button class="nav-item" type="button">图标 + 文字</button>
</nav>

<!-- 开关 -->
<button class="win-switch win-switch-on" type="button" role="switch" aria-checked="true">
  <span class="win-switch-knob"></span>
</button>

<script src="js/glass.js"></script>
<script src="js/ui.js"></script>
```

- `glass.js` 自动扫描 `.app-dock`、`.app-dock .dock-indicator`、`.win-switch .win-switch-knob`，`MutationObserver` 自动接管后插入的节点，`ResizeObserver` 在尺寸变化时重算贴图。
- `ui.js` 负责底栏镜片的弹簧拖动、开关的点击/拖动切换、底栏项点击切 `.nav-active`。只想要静态玻璃外观可以不加 `ui.js`。
- 底栏里的图标建议用 19×19 的线稿 SVG（`stroke="currentColor"`），选中项加 `.nav-active`。

## 参数（`window.LiquidGlassParams` 或 `LiquidGlass.setParams({...})`）

| key | 默认 | 说明 |
| --- | --- | --- |
| `edgeRefraction` | `0.15` | 边缘向内折射强度（× 元素短边一半；只作用轮廓一圈） |
| `edgeFalloff` | `0.2` | 边缘折射带宽度（× 短边一半） |
| `dispersion` | `1.2` | 色散（彩边）强度 px；只在边缘，R 向外 / B 向内 |
| `amount` | `0` | 基础整体径向缩放（0 = 只要边缘一圈折射） |
| `falloff` | `0.5` | 基础折射带宽度（× 短边一半） |
| `saturate` | `1.4` | 饱和度 `saturate()` |
| `dockBlur` | `10` | 底栏磨砂 blur 半径（px） |
| `lensBlur` | `0` | 滑块模糊 px（一般 0 = 只折射） |
| `knobBlur` | `0` | 开关拇指模糊 px（一般 0） |

运行时 API：

```js
window.LiquidGlass.setParams({ edgeRefraction: 0.2, dispersion: 1.6 }); // 实时生效
window.LiquidGlass.getParams();   // 当前参数
window.LiquidGlass.reset();       // 回默认
window.LiquidGlass.supported;     // 当前浏览器是否支持折射
```

也可以先在页面引入 `glass.js` 之前设置 `window.LiquidGlassParams = { edgeRefraction: 0.2 };`。
用演示页面板调好参数后点「复制 JSON」，把结果填进 `LiquidGlassParams` 或 `setParams` 即可。

> 注意：参数作用于本页面上所有玻璃元素（底栏 / 滑块 / 开关拇指共用一份）。`edgeRefraction` 是从 0.25 收窄到 0.15 的默认值——想要更轻微就继续减小。

## 文件结构

```
h5-liquid-glass-ui/
├─ index.html              演示页（底栏 + 开关 + 实时参数面板）
├─ css/
│  ├─ liquid-glass.css     组件样式（底栏、滑块、开关、深浅主题变量）
│  └─ demo.css             演示页布局与面板样式（可删）
├─ js/
│  ├─ glass.js             折射 / 色散引擎（自动扫描 + API）
│  ├─ ui.js                底栏镜片弹簧拖动、开关点击/拖动（可删）
│  └─ demo.js              演示页参数面板、背景/主题切换（可删）
├─ previews/               演示截图
└─ LICENSE                 MIT
```

## 从 WPF + WebView2 迁移

如果原本是 WPF 宿主 + WebView2 加载本地页面：玻璃效果本身完全是前端实现（CSS 变量 + `glass.js` 的 SVG 位移贴图 + `backdrop-filter`），WPF 只负责窗口、托盘等外壳，不参与玻璃渲染。
所以把页面对应的 HTML / CSS / JS 拷出来就是货真价实的 H5，无需任何宿主配合：
- 网页直接用浏览器打开、嵌入 WebView2、或部署成普通网站都可以；
- 在 WebView2 里使用时建议关闭透明窗口/背景（`DefaultBackgroundColor` 用不透明色），确保 `backdrop-filter` 采样的是页面背景而非透明窗口；
- 玻璃层不要放在 `transform` / `filter` / `isolation` 等会截断 backdrop root 的父级里（本模板的底栏本就避开了这个问题：底板放 `::before`，滑块是兄弟节点）。

## 浏览器兼容

- ✅ Chrome / Edge / 其它 Chromium 内核（含 WebView2）：完整折射 + 色散。
- ⚠️ Firefox / Safari：`CSS.supports('backdrop-filter', 'url(#x)')` 为 false，`glass.js` 直接退出，CSS 保留 `blur()` 磨砂兜底（无折射、无彩边，其余样式和交互正常）。
- 每个附着元素首次 / `resize` 时会在 canvas 上生成 3 张位移贴图（R/G/B），元素特别大或页面里玻璃元素很多时，生成耗时与显存占用会上升；常规底栏 / 开关尺寸很轻量。

## 许可

[MIT](LICENSE) · 欢迎当模板随便改、随便用。

---

## English (short)

A zero-dependency, build-free **H5 template** for liquid-glass UI: floating dock + glass thumb, and glass switches, with edge refraction and a subtle chromatic fringe.

- **How it works**: `js/glass.js` builds displacement maps from a rounded-rect SDF → SVG `feDisplacementMap` (three R/G/B passes for dispersion) → CSS `backdrop-filter: url(#filter)`. The browser compositor samples the real backdrop live — no WPF, no screenshots, no flicker.
- **Run**: open `index.html` directly. Or copy `css/liquid-glass.css`, `js/glass.js` and `js/ui.js` into your own project.
- **Markup**: `.app-dock` + `.dock-indicator` + `.nav-item`s for the dock; `.win-switch` + `.win-switch-knob` for switches; add `.dark-mode` on any ancestor for the dark theme.
- **Tune**: drag the panel on the right (9 live parameters), copy the JSON, then feed it via `window.LiquidGlassParams = {...}` before `glass.js`, or `window.LiquidGlass.setParams({...})` at runtime. URL hash overrides also work: `#theme=dark&bg=stripes&edgeRefraction=0.35&dispersion=3`.
- **Support**: Chromium-based browsers (Chrome / Edge / WebView2) get full refraction; others gracefully fall back to plain `backdrop-filter: blur()`.

MIT licensed — free to use as a template.

This template was extracted from the settings UI of [ClockLockScreen](https://github.com/ruilin365/ClockLockScreen) (a Windows lock-screen tool) and open-sourced separately.
