/* ============================================================
   ui.js — 液态玻璃模板交互（无依赖）
     1) 底栏玻璃镜片（.app-dock / .dock-indicator）：
        - 按下：镜片弹起放大、底栏轻微膨胀，镜片弹到按下的目标
        - 拖动：镜片弹簧跟手，越界橡皮筋阻尼；速度越快越拉宽压扁（jelly）
        - 松手：按甩动方向吸附最近项，镜片回弹变小
     2) 开关（.win-switch）：
        - 点击切换；也可按住左右拖动，进度过半松手即切换
     3) 底栏项点击：切换 .nav-active
   监听挂在 document 上做事件委托，动态插入的 DOM 也能用。
   ============================================================ */
(function () {
  'use strict';
  if (window.__lgUiInit) return;
  window.__lgUiInit = true;

  /* ---------- 拖动后吞掉浏览器补发的 click ---------- */
  var swallowNativeClick = false;
  var swallowTimer = 0;

  function armSwallow() {
    swallowNativeClick = true;
    clearTimeout(swallowTimer);
    swallowTimer = setTimeout(function () { swallowNativeClick = false; }, 150);
  }

  function tap(el) {
    if (!el) return;
    setTimeout(function () {
      swallowNativeClick = false;
      clearTimeout(swallowTimer);
      el.click();
    }, 0);
  }

  document.addEventListener('click', function (e) {
    if (swallowNativeClick && e.isTrusted) {
      swallowNativeClick = false;
      clearTimeout(swallowTimer);
      e.preventDefault();
      e.stopImmediatePropagation();
    }
  }, true);

  document.addEventListener('dragstart', function (e) { e.preventDefault(); }, true);

  function clamp(v, min, max) { return Math.max(min, Math.min(max, v)); }

  function indexOfActive(list) {
    for (var i = 0; i < list.length; i++) {
      if (list[i].classList.contains('active') || list[i].classList.contains('nav-active')) return i;
    }
    return 0;
  }

  /* ============================================================
     弹簧（同 Flutter SpringDescription）
     ============================================================ */
  function springCfg(stiffness, ratio, mass) {
    mass = mass || 1;
    return { stiffness: stiffness, damping: 2 * ratio * Math.sqrt(stiffness * mass), mass: mass };
  }

  // 吸附到目标项：400ms 带一点回弹
  var TRAVEL_SPRING = springCfg(247, 0.85);
  // 拖动时镜片跟手：stiffness 1024, ratio 0.9
  var FOLLOW_SPRING = springCfg(1024, 0.9);
  // 镜片弹起 / 落下：250ms
  var LIFT_SPRING = springCfg(631, 0.9);
  // jelly（拉宽压扁）
  var JELLY_SPRING = springCfg(100, 0.4);
  // 按下时底栏膨胀
  var PRESS_SPRING = springCfg(311, 0.593);
  // 拖出边界时底栏横向拉伸：120ms
  var TRACK_SPRING = springCfg(2741, 1);

  function makeSpring(value, cfg) {
    return { value: value, target: value, velocity: 0, stiffness: cfg.stiffness, damping: cfg.damping, mass: cfg.mass };
  }

  function springTo(s, target, cfg) {
    s.target = target;
    if (cfg) {
      s.stiffness = cfg.stiffness;
      s.damping = cfg.damping;
      s.mass = cfg.mass;
    }
  }

  function stepSpring(s, dt) {
    var sub = Math.max(1, Math.ceil(dt / (1 / 240)));
    var h = dt / sub;
    var accel = 0;
    for (var i = 0; i < sub; i++) {
      accel = (-s.stiffness * (s.value - s.target) - s.damping * s.velocity) / s.mass;
      s.velocity += accel * h;
      s.value += s.velocity * h;
    }
    return accel;
  }

  function springActive(s) {
    return Math.abs(s.velocity) > 0.0004 || Math.abs(s.value - s.target) > 0.0004;
  }

  /* ============================================================
     底栏玻璃镜片
     ============================================================ */
  var DOCK_OVERDRAG = 0.35;   // 拖过两端时的橡皮筋上限（单位：项）
  var DOCK_LENS_LIFT_W = 19;  // 按下 / 拖动时镜片比单个按钮加宽的总量（左右各 9.5）
  var DOCK_LENS_LIFT_H = 19;  // 按下 / 拖动时镜片超出底栏上下的总量（上下各 9.5）
  var DOCK_JELLY_ASPECT = 1.4;

  var dockState = null;

  function rubberBand(overshoot, limit) {
    var abs = Math.abs(overshoot);
    var sign = overshoot < 0 ? -1 : 1;
    var pull = 1 - 1 / (abs * 0.55 / limit + 1);
    return limit * pull * sign;
  }

  function measureDock(d) {
    if (!d.items.length) return;
    var first = d.items[0];
    d.itemW = first.offsetWidth || 90;
    d.itemH = first.offsetHeight || 56;
    d.padLeft = first.offsetLeft;
    d.padTop = first.offsetTop;
    d.dockW = d.box.offsetWidth || 370;
    d.dockH = d.box.offsetHeight || 66;
  }

  function dockPosAt(d, clientX) {
    var rect = d.box.getBoundingClientRect();
    var scaleX = d.scaleX || 1;
    var localX = (clientX - rect.left) / scaleX - d.padLeft;
    var raw = localX / d.itemW - 0.5;
    var last = d.items.length - 1;
    if (raw < 0) return rubberBand(raw, DOCK_OVERDRAG);
    if (raw > last) return last + rubberBand(raw - last, DOCK_OVERDRAG);
    return raw;
  }

  function dockLensRect(d) {
    var lift = clamp(d.lift.value, 0, 1);
    var stretch = d.jelly.value;
    // 静息：镜片正好填满单个按钮格（左右留白 = 上下留白）
    var baseW = d.itemW + DOCK_LENS_LIFT_W * lift;
    var dockOverflow = Math.max(0, d.dockH - d.itemH) + DOCK_LENS_LIFT_H;
    var baseH = d.itemH + dockOverflow * lift;
    // 拖动时整体放大并弹到底栏外面，速度越快越拉宽压扁
    var w = Math.max(8, baseW * (1 + stretch));
    var h = Math.max(8, baseH * (1 - stretch * DOCK_JELLY_ASPECT));
    var center = (d.lensSpring.value + 0.5) * d.itemW;
    var x = d.padLeft + center - w / 2;
    var y = d.padTop + (d.itemH - h) / 2;
    return { x: x, y: y, w: w, h: h };
  }

  function applyDockFrame(d) {
    var r = dockLensRect(d);
    d.lens.style.width = r.w.toFixed(2) + 'px';
    d.lens.style.height = r.h.toFixed(2) + 'px';
    d.lens.style.transform = 'translate3d(' + r.x.toFixed(2) + 'px,' + r.y.toFixed(2) + 'px,0)';

    var lift = clamp(d.lift.value, 0, 1);
    d.box.classList.toggle('lens-lifted', lift > 0.02);

    // 按下时整条底栏轻微膨胀 + 拖出边界时的横向拉伸
    var swell = 1 + d.swell.value * Math.min(1 / 8, 16 / Math.max(1, d.dockW));
    var sx = swell * (1 + Math.abs(d.barPull.value) / Math.max(1, d.dockW) * 0.5);
    d.scaleX = sx;
    d.scaleY = swell;
    d.box.style.setProperty('--dock-sx', sx.toFixed(4));
    d.box.style.setProperty('--dock-sy', swell.toFixed(4));

    // 镜片范围内的图标 / 文字跟着放大
    var lensCenter = (d.lensSpring.value + 0.5) * d.itemW;
    for (var i = 0; i < d.items.length; i++) {
      var ic = (i + 0.5) * d.itemW;
      var closeness = clamp(1 - Math.abs(ic - lensCenter) / (d.itemW * 0.75), 0, 1);
      var scale = 1 + 0.16 * lift * closeness;
      d.items[i].style.setProperty('--item-scale', scale.toFixed(3));
    }
  }

  function dockNeedsFrames(d) {
    return d.pointerId !== null ||
      springActive(d.lensSpring) || springActive(d.lift) || springActive(d.jelly) ||
      springActive(d.swell) || springActive(d.barPull);
  }

  function stepDock(d, dt) {
    var accel = stepSpring(d.lensSpring, dt);

    // 等镜片升到位并且弹到目标附近，镜片才落下
    if (d.dropping && d.pointerId === null &&
        d.lift.value >= 0.975 &&
        Math.abs(d.lensSpring.target - d.lensSpring.value) <= 0.04) {
      d.dropping = false;
      springTo(d.lift, 0, LIFT_SPRING);
    }
    stepSpring(d.lift, dt);

    // 速度越快拉得越长，刹车越猛压得越扁
    var v = d.lensSpring.velocity;
    var braking = Math.max(0, -accel * (v < 0 ? -1 : 1));
    var jellyTarget = 0.2 * Math.tanh(Math.abs(v) / 3) - 0.15 * Math.tanh(braking / 25);
    if (Math.abs(jellyTarget - d.jelly.target) > 0.0004) d.jelly.target = jellyTarget;
    stepSpring(d.jelly, dt);
    stepSpring(d.swell, dt);
    stepSpring(d.barPull, dt);

    applyDockFrame(d);
  }

  function startDockLoop(d) {
    if (d.raf) return;
    d.lastFrame = performance.now();
    function tick(now) {
      if (dockState !== d) { d.raf = 0; return; }
      var dt = clamp((now - d.lastFrame) / 1000, 0.001, 0.05);
      d.lastFrame = now;
      stepDock(d, dt);
      if (dockNeedsFrames(d)) {
        d.raf = requestAnimationFrame(tick);
      } else {
        d.raf = 0;
        applyDockFrame(d);
      }
    }
    d.raf = requestAnimationFrame(tick);
  }

  function ensureDock(box) {
    box = box || document.querySelector('.app-dock');
    if (!box) { dockState = null; return null; }
    var lens = box.querySelector('.dock-indicator');
    var items = Array.prototype.slice.call(box.querySelectorAll(':scope > .nav-item'));
    if (!lens || !items.length) { dockState = null; return null; }
    if (dockState && dockState.box === box && dockState.lens === lens && dockState.items.length === items.length) {
      return dockState;
    }
    var active = indexOfActive(items);
    dockState = {
      box: box,
      lens: lens,
      items: items,
      activeIdx: active,
      lensSpring: makeSpring(active, TRAVEL_SPRING),
      lift: makeSpring(0, LIFT_SPRING),
      jelly: makeSpring(0, JELLY_SPRING),
      swell: makeSpring(0, PRESS_SPRING),
      barPull: makeSpring(0, TRACK_SPRING),
      pointerId: null,
      pressedIdx: null,
      dragging: false,
      dropping: false,
      pressX: 0,
      lastX: 0,
      lastT: 0,
      pointerVx: 0,
      raf: 0,
      lastFrame: 0,
      itemW: 90,
      itemH: 56,
      padLeft: 5,
      padTop: 5,
      dockW: 370,
      dockH: 66,
      scaleX: 1,
      scaleY: 1
    };
    measureDock(dockState);
    applyDockFrame(dockState);

    // 选中项变化（点击 / 外部改 class）后镜片跟着滑过去
    var state = dockState;
    var mo = new MutationObserver(function () {
      if (dockState !== state || state.pointerId !== null) return;
      var idx = indexOfActive(state.items);
      if (idx !== state.activeIdx) {
        state.activeIdx = idx;
        springTo(state.lensSpring, idx, TRAVEL_SPRING);
        startDockLoop(state);
      }
    });
    mo.observe(box, { subtree: true, attributes: true, attributeFilter: ['class'] });
    state.mo = mo;
    return dockState;
  }

  function scheduleEnsureDock() {
    if (scheduleEnsureDock._scheduled) return;
    scheduleEnsureDock._scheduled = true;
    requestAnimationFrame(function () {
      scheduleEnsureDock._scheduled = false;
      var d = ensureDock();
      if (d) { measureDock(d); startDockLoop(d); }
    });
  }

  /* ============================================================
     开关 / 底栏拖动
     ============================================================ */
  var sw = null;

  function setSwitch(el, on) {
    el.classList.toggle('win-switch-on', !!on);
    el.setAttribute('aria-checked', on ? 'true' : 'false');
  }

  document.addEventListener('pointerdown', function (e) {
    if (e.button !== undefined && e.button !== 0) return;
    swallowNativeClick = false;
    clearTimeout(swallowTimer);
    var target = e.target;
    if (!target || !target.closest) return;

    // 开关按下：记录起点，等待移动或松手
    var swBtn = target.closest('.win-switch');
    if (swBtn && !swBtn.disabled && !sw) {
      sw = {
        el: swBtn,
        pointerId: e.pointerId,
        startX: e.clientX,
        startOn: swBtn.classList.contains('win-switch-on'),
        moved: false,
        progress: swBtn.classList.contains('win-switch-on') ? 1 : 0
      };
      return;
    }

    // 底栏：按下即弹起，并弹到按下的目标项
    var dockBox = target.closest('.app-dock');
    if (dockBox) {
      var d = ensureDock(dockBox);
      if (!d || d.pointerId !== null) return;
      measureDock(d);
      var pressed = clamp(Math.round(dockPosAt(d, e.clientX)), 0, d.items.length - 1);
      d.pointerId = e.pointerId;
      d.pressedIdx = pressed;
      d.pressX = e.clientX;
      d.lastX = e.clientX;
      d.lastT = performance.now();
      d.pointerVx = 0;
      d.dragging = false;
      d.dropping = false;
      springTo(d.lift, 1, LIFT_SPRING);
      springTo(d.lensSpring, pressed, TRAVEL_SPRING);
      springTo(d.swell, 1, PRESS_SPRING);
      startDockLoop(d);
    }
  }, { passive: true });

  document.addEventListener('pointermove', function (e) {
    // 开关拖动
    if (sw && e.pointerId === sw.pointerId) {
      var dx = e.clientX - sw.startX;
      if (!sw.moved && Math.abs(dx) > 4) {
        sw.moved = true;
        sw.el.classList.add('dragging');
        sw.rect = sw.el.getBoundingClientRect();
      }
      if (sw.moved) {
        e.preventDefault();
        var pad = 4, thumb = 24;
        var usable = sw.rect.width - pad * 2 - thumb;
        var p = clamp((e.clientX - sw.rect.left - pad - thumb / 2) / usable, 0, 1);
        sw.progress = p;
        sw.el.style.setProperty('--drag-x', (pad + thumb / 2 + p * usable) + 'px');
        sw.el.style.setProperty('--sw-on', p.toFixed(3));
      }
      return;
    }

    // 底栏镜片跟手
    var d = dockState;
    if (d && d.pointerId === e.pointerId) {
      var now = performance.now();
      var tdx = now - d.lastT;
      if (tdx > 0) {
        d.pointerVx = (e.clientX - d.lastX) / tdx * 1000;
        d.lastX = e.clientX;
        d.lastT = now;
      }
      if (!d.dragging && Math.abs(e.clientX - d.pressX) > 5) {
        d.dragging = true;
        d.box.classList.add('dragging');
      }
      if (d.dragging) {
        e.preventDefault();
        var pos = dockPosAt(d, e.clientX);
        springTo(d.lensSpring, pos, FOLLOW_SPRING);
        d.pressedIdx = clamp(Math.round(clamp(pos, 0, d.items.length - 1)), 0, d.items.length - 1);

        // 指针拖出底栏外框时，底栏本身被横向拉长
        var rect = d.box.getBoundingClientRect();
        var overshootPx = e.clientX - clamp(e.clientX, rect.left, rect.right);
        var limit = Math.min(rect.width, rect.height) * 7 / 32;
        springTo(d.barPull, rubberBand(overshootPx, limit), TRACK_SPRING);
        startDockLoop(d);
      }
    }
  }, { passive: false });

  function finishDrag(e) {
    // 开关松手
    if (sw && (!e || e.pointerId === sw.pointerId)) {
      var cur = sw;
      sw = null;
      cur.el.classList.remove('dragging');
      cur.el.style.removeProperty('--drag-x');
      cur.el.style.removeProperty('--sw-on');
      if (cur.moved) {
        armSwallow();
        var wantOn = cur.progress >= 0.5;
        if (wantOn !== cur.startOn) {
          setSwitch(cur.el, wantOn);
          cur.el.dispatchEvent(new CustomEvent('change', { bubbles: true, detail: { on: wantOn } }));
        }
      }
    }

    // 底栏松手
    var d = dockState;
    if (!d || d.pointerId === null) return;
    if (e && e.pointerId !== d.pointerId) return;
    var wasDrag = d.dragging;
    var cancelled = e && e.type === 'pointercancel';
    d.pointerId = null;
    d.dragging = false;
    d.box.classList.remove('dragging');
    springTo(d.swell, 0, PRESS_SPRING);
    springTo(d.barPull, 0, TRACK_SPRING);

    var last = d.items.length - 1;
    var idx;
    if (cancelled) {
      idx = d.activeIdx;
    } else if (wasDrag) {
      // 甩一下最多越过手指下一项，按 100ms 投影速度
      var lead = d.pointerVx / d.itemW * 0.1;
      var from = d.pressedIdx === null ? d.activeIdx : d.pressedIdx;
      idx = clamp(Math.round(d.lensSpring.target + lead), Math.max(0, from - 1), Math.min(last, from + 1));
      idx = clamp(idx, 0, last);
    } else {
      idx = d.pressedIdx === null ? d.activeIdx : d.pressedIdx;
    }
    d.pressedIdx = null;
    d.dropping = true;
    springTo(d.lensSpring, idx, TRAVEL_SPRING);
    startDockLoop(d);

    if (wasDrag && !cancelled) {
      armSwallow();
      if (idx !== d.activeIdx) {
        d.activeIdx = idx;
        tap(d.items[idx]);
      }
    }
  }

  document.addEventListener('pointerup', finishDrag);
  document.addEventListener('pointercancel', finishDrag);

  /* ---------- 点击：开关切换 / 底栏项选中 ---------- */
  document.addEventListener('click', function (e) {
    var t = e.target;
    if (!t || !t.closest) return;
    var swBtn = t.closest('.win-switch');
    if (swBtn) {
      if (swBtn.disabled) return;
      var next = !swBtn.classList.contains('win-switch-on');
      setSwitch(swBtn, next);
      swBtn.dispatchEvent(new CustomEvent('change', { bubbles: true, detail: { on: next } }));
      return;
    }
    var navItem = t.closest('.app-dock .nav-item');
    if (navItem) {
      e.preventDefault();
      var box = navItem.closest('.app-dock');
      var items = box.querySelectorAll(':scope > .nav-item');
      for (var i = 0; i < items.length; i++) {
        items[i].classList.toggle('nav-active', items[i] === navItem);
        items[i].classList.toggle('active', items[i] === navItem);
      }
    }
  });

  /* ---------- 启动 / 监听 DOM 变化（动态底栏也能接管） ---------- */
  if (document.documentElement) {
    new MutationObserver(scheduleEnsureDock).observe(document.documentElement, { childList: true, subtree: true });
  }
  window.addEventListener('resize', scheduleEnsureDock);
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', scheduleEnsureDock);
  } else {
    scheduleEnsureDock();
  }
})();
