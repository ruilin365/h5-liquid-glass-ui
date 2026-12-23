/* demo.js — 模板演示页：参数面板 / 主题 / 背景切换（非组件必需，可整份删掉） */
(function () {
  'use strict';

  var GLASS = window.LiquidGlass || {
    supported: false,
    defaults: {},
    getParams: function () { return {}; },
    setParams: function () { return {}; },
    reset: function () { return {}; }
  };

  /* ---------- 参数定义（顺序即面板顺序；def 来自 glass.js 默认值） ---------- */
  var DEFS = [
    { group: '边缘折射' },
    { key: 'edgeRefraction', label: '边缘折射强度', note: '相对短边一半，只作用轮廓一圈', min: 0, max: 0.9, step: 0.01 },
    { key: 'edgeFalloff', label: '边缘折射带宽度', note: '相对短边一半', min: 0.1, max: 1, step: 0.01 },
    { key: 'dispersion', label: '色散（边缘彩边）', note: 'px；只在边缘，R 外 / B 内', min: 0, max: 5, step: 0.05 },
    { group: '整体折射' },
    { key: 'amount', label: '整体缩放', note: '0 = 只要边缘一圈', min: 0, max: 0.15, step: 0.005 },
    { key: 'falloff', label: '基础折射带宽度', note: '相对短边一半', min: 0.1, max: 1, step: 0.01 },
    { group: '模糊与饱和度' },
    { key: 'saturate', label: '饱和度', note: 'saturate()', min: 1, max: 2, step: 0.05 },
    { key: 'dockBlur', label: '底栏磨砂', note: 'blur 半径（px）', min: 0, max: 30, step: 1 },
    { key: 'lensBlur', label: '滑块模糊', note: 'px；一般 0（只要折射）', min: 0, max: 10, step: 0.5 },
    { key: 'knobBlur', label: '开关拇指模糊', note: 'px；一般 0', min: 0, max: 10, step: 0.5 }
  ];

  var controlsEl = document.getElementById('controls');
  var jsonOut = document.getElementById('jsonOut');
  var toastEl = document.getElementById('toast');
  var inputs = {};

  /* ---------- 初始参数：默认值 + URL hash 覆盖 ---------- */
  var initial = {};
  var defaults = GLASS.defaults || {};
  Object.keys(defaults).forEach(function (k) { initial[k] = defaults[k]; });

  var hashVals = {};
  (location.hash || '').slice(1).split('&').forEach(function (kv) {
    var parts = kv.split('=');
    if (parts.length !== 2) return;
    var k = decodeURIComponent(parts[0]);
    var raw = decodeURIComponent(parts[1]);
    hashVals[k] = raw;
    var v = parseFloat(raw);
    if (Object.prototype.hasOwnProperty.call(defaults, k) && isFinite(v)) initial[k] = v;
  });
  GLASS.setParams(initial);

  /* ---------- 构建面板 ---------- */
  DEFS.forEach(function (it) {
    if (it.group) {
      var g = document.createElement('div');
      g.className = 'panel-group';
      g.textContent = it.group;
      controlsEl.appendChild(g);
      return;
    }
    var def = it.def !== undefined ? it.def : defaults[it.key];
    if (def === undefined) def = 0;

    var row = document.createElement('div');
    row.className = 'p-row';

    var label = document.createElement('label');
    label.innerHTML = it.label + '<em>' + it.note + '</em>';

    var range = document.createElement('input');
    range.type = 'range';
    range.min = it.min; range.max = it.max; range.step = it.step;
    range.value = def;
    range.setAttribute('aria-label', it.label);

    var num = document.createElement('input');
    num.type = 'number';
    num.min = it.min; num.max = it.max; num.step = it.step;
    num.value = def;
    num.setAttribute('aria-label', it.label);

    function apply(v) {
      v = Math.max(it.min, Math.min(it.max, v));
      var obj = {};
      obj[it.key] = v;
      GLASS.setParams(obj);
      range.value = v;
      if (document.activeElement !== num) num.value = +v.toFixed(3);
      updateJson();
    }

    range.addEventListener('input', function () {
      num.value = range.value;
      apply(parseFloat(range.value));
    });
    num.addEventListener('change', function () {
      var v = parseFloat(num.value);
      if (!isFinite(v)) { num.value = +range.value; return; }
      apply(v);
      num.value = +Math.max(it.min, Math.min(it.max, v)).toFixed(3);
    });

    inputs[it.key] = { range: range, num: num, def: def };

    row.appendChild(label);
    row.appendChild(range);
    row.appendChild(num);
    controlsEl.appendChild(row);
  });

  function updateJson() {
    var p = GLASS.getParams();
    jsonOut.value = JSON.stringify(p, null, 1);
  }

  function refreshInputs(params) {
    Object.keys(inputs).forEach(function (k) {
      var it = inputs[k];
      var v = params[k] !== undefined ? params[k] : it.def;
      it.range.value = v;
      it.num.value = +(+v).toFixed(3);
    });
    updateJson();
  }

  refreshInputs(initial);

  /* ---------- 重置 / 复制 ---------- */
  document.getElementById('resetBtn').addEventListener('click', function () {
    var reset = GLASS.reset();
    refreshInputs(reset);
    try { history.replaceState(null, '', location.pathname + location.search); } catch (e) { /* file:// 可能被拦，忽略 */ }
    toast('已重置为默认参数');
  });

  document.getElementById('copyBtn').addEventListener('click', function () {
    var text = JSON.stringify(GLASS.getParams());
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(function () { toast('已复制参数 JSON'); }, function () { fallbackCopy(text); });
    } else {
      fallbackCopy(text);
    }
  });

  function fallbackCopy(text) {
    jsonOut.value = text;
    jsonOut.select();
    try { document.execCommand('copy'); toast('已复制参数 JSON'); } catch (e) { toast('请手动复制文本框内容'); }
  }

  var toastTimer = 0;
  function toast(msg) {
    if (!toastEl) return;
    toastEl.textContent = msg;
    toastEl.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { toastEl.classList.remove('show'); }, 1400);
  }

  /* ---------- 背景切换 ---------- */
  var BG = [
    { id: 'aurora', name: '极光' },
    { id: 'sunset', name: '日落' },
    { id: 'stripes', name: '条纹（看折射）' }
  ];
  var bgIdx = 0;
  var bgBtn = document.getElementById('bgBtn');
  function applyBg(idx) {
    bgIdx = (idx + BG.length) % BG.length;
    document.body.setAttribute('data-bg', BG[bgIdx].id);
    bgBtn.textContent = '背景：' + BG[bgIdx].name;
  }
  applyBg(0);
  if (hashVals.bg) {
    for (var bi = 0; bi < BG.length; bi++) {
      if (BG[bi].id === hashVals.bg) { applyBg(bi); break; }
    }
  }
  bgBtn.addEventListener('click', function () { applyBg(bgIdx + 1); });

  /* ---------- 主题切换 ---------- */
  var themeBtn = document.getElementById('themeBtn');
  function applyTheme(dark) {
    document.body.classList.toggle('dark-mode', dark);
    themeBtn.textContent = dark ? '切换浅色' : '切换深色';
  }
  var preferDark = window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches;
  applyTheme(hashVals.theme ? hashVals.theme === 'dark' : !!preferDark);
  themeBtn.addEventListener('click', function () {
    applyTheme(!document.body.classList.contains('dark-mode'));
  });

  /* ---------- 开关变化提示（可选钩子示例） ---------- */
  document.addEventListener('change', function (e) {
    var t = e.target;
    if (t && t.classList && t.classList.contains('win-switch')) {
      var label = t.getAttribute('aria-label') || '开关';
      toast(label + (t.classList.contains('win-switch-on') ? '：开' : '：关'));
    }
  });
})();
