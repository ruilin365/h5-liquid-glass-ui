/* ============================================================
   液态玻璃（折射）—— 纯前端 SVG 位移方案 + 边缘折射 / 色散（H5 模板版）
   不依赖 WPF / WebView2，任何 Chromium 内核浏览器（Chrome / Edge / WebView2）直接可用：
   - 位移贴图（圆角矩形 SDF + smoothstep）+ SVG feDisplacementMap
   - 通过 CSS backdrop-filter: url(#filter) blur() saturate() 采样背后的真实画面
     由浏览器合成器在渲染时实时采样（不需要截图、不会闪烁或重影）
   - 自动扫描三类元素：.app-dock（底栏底板，放 ::before）、.app-dock .dock-indicator（滑块）、
     .win-switch .win-switch-knob（开关拇指）
   - 仅 Chromium 支持 backdrop-filter: url()；不支持时直接退出，
     CSS 里保留的 blur + saturate 兜底继续生效
   - 运行时参数：window.LiquidGlass.setParams({...}) / window.LiquidGlassParams（引入前设置）

   参数（PARAMS）：
     amount      0      基础整体径向缩放（0 = 不要整体位移，只保留边缘一圈折射）
     falloff     0.5    基础折射带宽度（相对元素短边一半）
     saturate    1.4    饱和度
     edgeRefraction 0.15 边缘向内折射（相对元素短边一半；原 WebGL 库的
                        「边缘强折射」：沿轮廓法线向内的浅折射，pow(1-x, 2.2) 集中在边缘）
     edgeFalloff 0.2    边缘折射带宽度（相对元素短边一半）
     dispersion  1.2    色散强度（px）：R/G/B 三通道采样位置分离
                        （只在边缘折射带内，沿外法线偏移 chroma = dispersion * edgeCurve，
                         R 向外、B 向内，内部无色散；像印刷套色错位）
     dockBlur    10     底栏磨砂（模糊加在底栏上，滑块不加模糊）
     lensBlur    0      滑块不模糊（只折射）
     knobBlur    0      开关拇指不模糊

   色散实现：同一元素生成 3 张位移贴图（R/G/B 各一张，位移量不同）→
     3 个 feDisplacementMap → feColorMatrix 各取一个通道 → feComposite 相加。
   ============================================================ */
(function () {
  'use strict';

  var NS = 'http://www.w3.org/2000/svg';

  /* 可覆盖的默认参数：页面可在引入本脚本之前设置 window.LiquidGlassParams = {...}，
     也可以运行时调 window.LiquidGlass.setParams({...}) */
  var DEFAULT_PARAMS = {
    amount: 0,             // 基础整体径向缩放（0 = 只要边缘一圈折射）
    falloff: 0.5,          // 基础折射带宽度（相对短边一半）
    saturate: 1.4,         // 饱和度 saturate()
    edgeRefraction: 0.15,  // 边缘向内折射强度（× 短边一半）
    edgeFalloff: 0.2,      // 边缘折射带宽度（× 短边一半；只作用轮廓一圈）
    dispersion: 1.2,       // 色散强度（px；只在边缘，R 向外 / B 向内）
    dockBlur: 10,          // 底栏：磨砂 blur 半径（px）
    lensBlur: 0,           // 滑块：不模糊，只折射
    knobBlur: 0            // 开关拇指：不模糊，与滑块一致
  };

  function pickParams(src) {
    var out = {};
    if (!src) return out;
    Object.keys(DEFAULT_PARAMS).forEach(function (k) {
      var v = Number(src[k]);
      if (isFinite(v)) out[k] = v;
    });
    return out;
  }

  var PARAMS = Object.assign({}, DEFAULT_PARAMS, pickParams(window.LiquidGlassParams));

  function makeStub() {
    return {
      supported: false,
      defaults: Object.assign({}, DEFAULT_PARAMS),
      getParams: function () { return Object.assign({}, PARAMS); },
      setParams: function (p) { Object.assign(PARAMS, pickParams(p)); },
      reset: function () { PARAMS = Object.assign({}, DEFAULT_PARAMS); },
      rescan: function () {}
    };
  }

  // 仅 Chromium 内核支持 backdrop-filter: url(#svgFilter)；其它浏览器保留 CSS blur 兜底
  if (typeof CSS === 'undefined' || !CSS.supports || !CSS.supports('backdrop-filter', 'url(#x)')) {
    window.LiquidGlass = makeStub();
    return;
  }

  /* ---------- 工具 ---------- */
  function smoothStep(a, b, t) {
    t = Math.max(0, Math.min(1, (t - a) / (b - a)));
    return t * t * (3 - 2 * t);
  }

  function clamp01(v) {
    return v < 0 ? 0 : (v > 1 ? 1 : v);
  }

  function roundedRectSDF(px, py, halfW, halfH, r) {
    var qx = Math.abs(px) - halfW + r;
    var qy = Math.abs(py) - halfH + r;
    var ax = Math.max(qx, 0);
    var ay = Math.max(qy, 0);
    return Math.min(Math.max(qx, qy), 0) + Math.sqrt(ax * ax + ay * ay) - r;
  }

  /* ---------- 隐藏的 SVG filter 容器 ---------- */
  var svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('aria-hidden', 'true');
  svg.style.cssText = 'position:fixed;left:0;top:0;width:0;height:0;pointer-events:none;';
  var defs = document.createElementNS(NS, 'defs');
  svg.appendChild(defs);
  document.body.appendChild(svg);

  /* ---------- 位移贴图（三通道各一张：R / G / B 采样偏移） ---------- */
  var canvases = [null, null, null];
  var ctxs = [null, null, null];
  var images = [null, null, null];

  function buildChannelMap(ch, w, h, dxArr, dyArr, scale) {
    var canvas = canvases[ch];
    if (!canvas || canvas.width !== w || canvas.height !== h) {
      canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      canvases[ch] = canvas;
      ctxs[ch] = canvas.getContext('2d');
      images[ch] = ctxs[ch].createImageData(w, h);
    }
    var data = images[ch].data;
    for (var i = 0, j = 0; i < data.length; i += 4, j++) {
      data[i] = (dxArr[j] / scale + 0.5) * 255;
      data[i + 1] = (dyArr[j] / scale + 0.5) * 255;
      data[i + 2] = 0;
      data[i + 3] = 255;
    }
    ctxs[ch].putImageData(images[ch], 0, 0);
    return { url: canvas.toDataURL(), scale: scale };
  }

  function buildDisplacementMaps(w, h, p) {
    var n = w * h;
    var dxR = new Float32Array(n), dyR = new Float32Array(n);
    var dxG = new Float32Array(n), dyG = new Float32Array(n);
    var dxB = new Float32Array(n), dyB = new Float32Array(n);

    var halfW = w / 2;
    var halfH = h / 2;
    var radius = Math.min(w, h) / 2;        // 胶囊 / 圆
    var minHalf = Math.min(halfW, halfH);
    var falloff = Math.max(1, Math.min(w, h) * p.falloff);
    var edgeFalloff = Math.max(1, minHalf * p.edgeFalloff);
    var edgeAmp = p.edgeRefraction * minHalf;   // 边缘额外折射最大位移（px，沿内法线）
    var disp = p.dispersion;
    var e = 1.35;

    var maxR = 0, maxG = 0, maxB = 0;
    var idx = 0;
    for (var y = 0; y < h; y++) {
      var py = y - halfH + 0.5;
      for (var x = 0; x < w; x++) {
        var px = x - halfW + 0.5;

        var sd = roundedRectSDF(px, py, halfW, halfH, radius);
        var inside = -sd;
        var u = clamp01(inside / falloff);
        // 基础径向折射（原 H5 调好的观感）
        var strength = 1 - smoothStep(0, 1, u);
        var s = 1 - strength * p.amount;
        var baseX = (x - halfW) * (s - 1);
        var baseY = (y - halfH) * (s - 1);

        // 边缘法线（SDF 数值梯度，指向外）
        var gx = roundedRectSDF(px + e, py, halfW, halfH, radius) -
                 roundedRectSDF(px - e, py, halfW, halfH, radius);
        var gy = roundedRectSDF(px, py + e, halfW, halfH, radius) -
                 roundedRectSDF(px, py - e, halfW, halfH, radius);
        var gl = Math.sqrt(gx * gx + gy * gy);
        var nx = 0, ny = 0;
        if (gl > 1e-6) { nx = gx / gl; ny = gy / gl; }

        // 边缘强折射：沿内法线向内，pow(1-x, 2.2) 集中在轮廓附近
        var edgeDepth = Math.max(inside, 0);
        var rx = clamp01(edgeDepth / edgeFalloff);
        var edgeProfile = Math.pow(1 - rx, 2.2);
        var edgeShift = edgeAmp * edgeProfile;

        // 基础折射向量 + 边缘折射向量（采样偏移，向内）
        var lx = baseX - nx * edgeShift;
        var ly = baseY - ny * edgeShift;

        // 色散（沿外法线）：只贴在轮廓最外一圈（独立窄带，不波及内部文字/内容），
        // R 向外、B 向内相对 G 错开，像印刷套色错位
        var chromaSupport = Math.max(2, minHalf * 0.14);
        var rxc = clamp01(edgeDepth / chromaSupport);
        var edgeCurve = Math.pow(1 - rxc, 2.2);
        var chroma = disp * edgeCurve;
        var cx = nx * chroma;
        var cy = ny * chroma;

        var rxDx = lx + cx, rxDy = ly + cy;
        var gxDx = lx, gyDy = ly;
        var bxDx = lx - cx, bxDy = ly - cy;

        dxR[idx] = rxDx; dyR[idx] = rxDy;
        dxG[idx] = gxDx; dyG[idx] = gyDy;
        dxB[idx] = bxDx; dyB[idx] = bxDy;

        var a;
        a = Math.abs(rxDx); if (a > maxR) maxR = a;
        a = Math.abs(rxDy); if (a > maxR) maxR = a;
        a = Math.abs(gxDx); if (a > maxG) maxG = a;
        a = Math.abs(gyDy); if (a > maxG) maxG = a;
        a = Math.abs(bxDx); if (a > maxB) maxB = a;
        a = Math.abs(bxDy); if (a > maxB) maxB = a;
        idx++;
      }
    }

    // 三通道共用同一 scale：位移相同的内部像素三张图编码完全一致，
    // 避免各自归一化产生的取整/量化差把彩边带到内部文字与图标上
    var maxAll = Math.max(maxR, maxG, maxB);
    var scale = maxAll > 0.0001 ? maxAll * 2 : 1;
    var mR = buildChannelMap(0, w, h, dxR, dyR, scale);
    var mG = buildChannelMap(1, w, h, dxG, dyG, scale);
    var mB = buildChannelMap(2, w, h, dxB, dyB, scale);
    return [mR, mG, mB];
  }

  /* ---------- filter 实例（R/G/B 三路位移 + 通道合成） ---------- */
  var CHANNEL_MATRIX = [
    '1 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 1 0',
    '0 0 0 0 0  0 1 0 0 0  0 0 0 0 0  0 0 0 1 0',
    '0 0 0 0 0  0 0 0 0 0  0 0 1 0 0  0 0 0 1 0'
  ];

  var seq = 0;

  function createFilterState() {
    var id = 'glass-' + (++seq);
    var filter = document.createElementNS(NS, 'filter');
    filter.setAttribute('id', id);
    filter.setAttribute('filterUnits', 'userSpaceOnUse');
    filter.setAttribute('colorInterpolationFilters', 'sRGB');
    filter.setAttribute('x', '0');
    filter.setAttribute('y', '0');
    filter.setAttribute('width', '10');
    filter.setAttribute('height', '10');

    var imagesEl = [];
    var disps = [];
    var mats = [];
    for (var c = 0; c < 3; c++) {
      var feImage = document.createElementNS(NS, 'feImage');
      feImage.setAttribute('width', '10');
      feImage.setAttribute('height', '10');
      feImage.setAttribute('result', 'MAP' + c);
      filter.appendChild(feImage);
      imagesEl.push(feImage);

      var feDisp = document.createElementNS(NS, 'feDisplacementMap');
      feDisp.setAttribute('in', 'SourceGraphic');
      feDisp.setAttribute('in2', 'MAP' + c);
      feDisp.setAttribute('xChannelSelector', 'R');
      feDisp.setAttribute('yChannelSelector', 'G');
      feDisp.setAttribute('result', 'DISP' + c);
      filter.appendChild(feDisp);
      disps.push(feDisp);

      var feMat = document.createElementNS(NS, 'feColorMatrix');
      feMat.setAttribute('in', 'DISP' + c);
      feMat.setAttribute('type', 'matrix');
      feMat.setAttribute('values', CHANNEL_MATRIX[c]);
      feMat.setAttribute('result', 'CH' + c);
      filter.appendChild(feMat);
      mats.push(feMat);
    }

    var sum = document.createElementNS(NS, 'feComposite');
    sum.setAttribute('in', 'CH0');
    sum.setAttribute('in2', 'CH1');
    sum.setAttribute('operator', 'arithmetic');
    sum.setAttribute('k1', '0');
    sum.setAttribute('k2', '1');
    sum.setAttribute('k3', '1');
    sum.setAttribute('k4', '0');
    sum.setAttribute('result', 'SUM01');
    filter.appendChild(sum);

    var sum2 = document.createElementNS(NS, 'feComposite');
    sum2.setAttribute('in', 'SUM01');
    sum2.setAttribute('in2', 'CH2');
    sum2.setAttribute('operator', 'arithmetic');
    sum2.setAttribute('k1', '0');
    sum2.setAttribute('k2', '1');
    sum2.setAttribute('k3', '1');
    sum2.setAttribute('k4', '0');
    filter.appendChild(sum2);

    defs.appendChild(filter);

    return { id: id, filter: filter, feImages: imagesEl, feDisps: disps, w: -1, h: -1 };
  }

  function disposeFilter(st) {
    if (st.filter.parentNode) {
      st.filter.parentNode.removeChild(st.filter);
    }
  }

  function updateFilter(st, w, h) {
    w = Math.max(2, Math.round(w));
    h = Math.max(2, Math.round(h));
    if (st.w === w && st.h === h) {
      return;
    }
    st.w = w;
    st.h = h;
    var maps = buildDisplacementMaps(w, h, PARAMS);
    for (var c = 0; c < 3; c++) {
      var feImage = st.feImages[c];
      feImage.setAttribute('href', maps[c].url);
      feImage.setAttribute('width', w);
      feImage.setAttribute('height', h);
      st.feDisps[c].setAttribute('scale', maps[c].scale.toFixed(2));
    }
    st.filter.setAttribute('width', w);
    st.filter.setAttribute('height', h);
  }

  /* ---------- 附着到元素 ---------- */
  var states = new Map();
  var attached = new WeakSet();

  function attach(el, kind, apply) {
    if (attached.has(el)) {
      return;
    }
    attached.add(el);
    var st = { el: el, kind: kind, filter: createFilterState(), apply: apply };
    states.set(el, st);
    ro.observe(el);
    apply(st);
  }

  function ensureAlive(st) {
    if (st.el.isConnected) {
      return true;
    }
    ro.unobserve(st.el);
    states.delete(st.el);
    disposeFilter(st.filter);
    return false;
  }

  // 底栏底板（::before 用 CSS 变量接收 filter）
  function applyDock(st) {
    if (!ensureAlive(st)) return;
    var w = st.el.offsetWidth, h = st.el.offsetHeight;
    if (w < 2 || h < 2) return;
    updateFilter(st.filter, w, h);
    st.el.style.setProperty(
      '--glass-dock-filter',
      'blur(' + PARAMS.dockBlur + 'px) url(#' + st.filter.id + ') saturate(' + PARAMS.saturate + ')'
    );
  }

  // 底栏滑块（镜片）
  function applyLens(st) {
    if (!ensureAlive(st)) return;
    var w = st.el.offsetWidth, h = st.el.offsetHeight;
    if (w < 2 || h < 2) return;
    updateFilter(st.filter, w, h);
    var lensFilter = 'url(#' + st.filter.id + ') saturate(' + PARAMS.saturate + ')';
    if (PARAMS.lensBlur > 0) {
      lensFilter = 'url(#' + st.filter.id + ') blur(' + PARAMS.lensBlur + 'px) saturate(' + PARAMS.saturate + ')';
    }
    st.el.style.setProperty('--glass-lens-filter', lensFilter);
  }

  // 开关拇指
  function applyKnob(st) {
    if (!ensureAlive(st)) return;
    var w = st.el.offsetWidth, h = st.el.offsetHeight;
    if (w < 2 || h < 2) return;
    updateFilter(st.filter, w, h);
    var knobFilter = 'url(#' + st.filter.id + ') saturate(' + PARAMS.saturate + ')';
    if (PARAMS.knobBlur > 0) {
      knobFilter = 'url(#' + st.filter.id + ') blur(' + PARAMS.knobBlur + 'px) saturate(' + PARAMS.saturate + ')';
    }
    st.el.style.setProperty('--glass-knob-filter', knobFilter);
  }

  var ro = new ResizeObserver(function (entries) {
    for (var i = 0; i < entries.length; i++) {
      var st = states.get(entries[i].target);
      if (st) {
        st.apply(st);
      }
    }
  });

  /* ---------- 扫描 / 动态元素 ---------- */
  var scanScheduled = false;

  function scan() {
    var docks = document.querySelectorAll('.app-dock');
    for (var i = 0; i < docks.length; i++) {
      (function (dock) {
        attach(dock, 'dock', applyDock);
      })(docks[i]);
    }
    var lenses = document.querySelectorAll('.app-dock .dock-indicator');
    for (var j = 0; j < lenses.length; j++) {
      (function (lens) {
        attach(lens, 'lens', applyLens);
      })(lenses[j]);
    }
    var knobs = document.querySelectorAll('.win-switch .win-switch-knob');
    for (var k = 0; k < knobs.length; k++) {
      (function (knob) {
        attach(knob, 'knob', applyKnob);
      })(knobs[k]);
    }
  }

  function scheduleScan() {
    if (scanScheduled) return;
    scanScheduled = true;
    requestAnimationFrame(function () {
      scanScheduled = false;
      scan();
    });
  }

  function start() {
    scan();
    new MutationObserver(scheduleScan).observe(document.documentElement, {
      childList: true,
      subtree: true
    });
    window.addEventListener('resize', scheduleScan);
  }

  /* ---------- 对外 API ---------- */
  function applyAll() {
    // 强制重算位移贴图（尺寸缓存清掉），并重新写入各元素的 CSS 滤镜变量
    states.forEach(function (st) {
      st.w = -1;
      st.h = -1;
      st.apply(st);
    });
  }

  window.LiquidGlass = {
    supported: true,
    defaults: Object.assign({}, DEFAULT_PARAMS),
    getParams: function () { return Object.assign({}, PARAMS); },
    setParams: function (p) {
      var clean = pickParams(p);
      Object.keys(clean).forEach(function (k) { PARAMS[k] = clean[k]; });
      applyAll();
      return Object.assign({}, PARAMS);
    },
    reset: function () {
      PARAMS = Object.assign({}, DEFAULT_PARAMS);
      applyAll();
      return Object.assign({}, PARAMS);
    },
    // DOM 新增了 .app-dock / .dock-indicator / .win-switch-knob 后手动扫描（一般 MutationObserver 已自动处理）
    rescan: function () { scan(); }
  };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', start);
  } else {
    start();
  }
})();
