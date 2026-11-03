/* ==========================================================================
   首页首图：bf16 权重 → 低精度格点
   两条路径共用一套坐标系，便于直接对比：
   - 整型：对称 minmax，等距整数格（INT4 / INT8）
   - 非整型：块共享 scale，E2M1 非等距浮点格（MXFP4 / NVFP4）

   四个阶段：读取 bf16 → 选 scale → 压缩 → 反量化还原
   所有位移交给 CSS 过渡（380ms），线段与误差条用 rAF 补间，
   误差单独放在底部悬浮图层里，便于跨精度观察分布差异。
   ========================================================================== */
(function () {
  'use strict';

  var NS = 'http://www.w3.org/2000/svg';

  /* ---------- 画布与坐标 ---------- */
  var W = 600;
  var H = 376;
  var X0 = 24;
  var X1 = 576;
  var CX = (X0 + X1) / 2;
  var HALF = (X1 - X0) / 2;
  var DOM = 3.15;            // 横轴可视范围 ±3.15
  var MAX_ABS = 2.87;        // 权重绝对值上限，也是 minmax 的边界
  var AXIS_Y = 216;
  var HOME_Y = 96;
  var RESULT_Y = 168;
  var GRID_TOP = 186;
  var GRID_BOTTOM = AXIS_Y;
  var ERR_Y = 210;           // 轴上的误差段
  var PANEL_Y = 258;
  var PANEL_H = 112;
  var ERR_BASE = 318;
  var ERR_PX = 26;

  var WEIGHTS = [-2.87, -1.93, -0.98, 0.1173, 0.66, 0.86, 1.79, 2.87];
  var E2M1 = [0, 0.5, 1, 1.5, 2, 3, 4, 6];

  var reduced = false;
  try {
    reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  } catch (e) {
    reduced = false;
  }

  var STAGE_MS = 380;
  var STAGE_DELAY = 16;

  /* ---------- 小工具 ---------- */
  function el(tag, attrs) {
    var node = document.createElementNS(NS, tag);
    if (attrs) {
      for (var key in attrs) {
        if (Object.prototype.hasOwnProperty.call(attrs, key)) node.setAttribute(key, attrs[key]);
      }
    }
    return node;
  }

  function textNode(x, y, str, cls, attrs) {
    var node = el('text', attrs || {});
    node.setAttribute('x', x);
    node.setAttribute('y', y);
    if (cls) node.setAttribute('class', cls);
    node.textContent = str;
    return node;
  }

  function xOf(v) {
    return CX + (v / DOM) * HALF;
  }

  function minus(v) {
    return String(v).replace('-', '\u2212');
  }

  function fmt(v, d) {
    var n = Math.abs(v).toFixed(d == null ? 3 : d);
    return (v < 0 ? '\u2212' : '') + n;
  }

  function pad(n, width) {
    var s = String(n);
    while (s.length < width) s = '0' + s;
    return s;
  }

  function clamp(v, lo, hi) {
    return Math.max(lo, Math.min(hi, v));
  }

  /* bf16 = FP32 的高 16 位（就近舍入） */
  function bf16Of(v) {
    var f = new Float32Array(1);
    var u = new Uint32Array(f.buffer);
    f[0] = v;
    var raw = u[0];
    var bits = ((raw + 0x7fff + ((raw >>> 16) & 1)) >>> 16) & 0xffff;
    return {
      sign: String((bits >>> 15) & 1),
      exp: pad(((bits >>> 7) & 0xff).toString(2), 8),
      man: pad((bits & 0x7f).toString(2), 7),
      hex: '0x' + pad(bits.toString(16).toUpperCase(), 4)
    };
  }

  /* ---------- 量化规则 ---------- */
  function mxScale(maxAbs) {
    // E8M0 只能存 2 的幂：向上取到能让 maxAbs/scale ≤ 6 的一档
    return Math.pow(2, Math.ceil(Math.log2(maxAbs / 6)));
  }

  function e4m3(v) {
    // 朴素 E4M3 舍入：1 符号 + 4 指数 + 3 尾数
    if (v <= 0) return 0;
    var e = Math.floor(Math.log2(v));
    var m = v / Math.pow(2, e);
    var k = Math.round((m - 1) * 8);
    if (k >= 8) { e += 1; k = 0; }
    return Math.pow(2, e) * (1 + k / 8);
  }

  function nearestLevel(v, scale) {
    var target = Math.abs(v) / scale;
    var best = 0;
    var idx = 0;
    var dist = Infinity;
    for (var i = 0; i < E2M1.length; i++) {
      var d = Math.abs(target - E2M1[i]);
      if (d < dist) { dist = d; best = E2M1[i]; idx = i; }
    }
    return { level: best, idx: idx, sign: v < 0 ? -1 : 1 };
  }

  function configFor(key) {
    var maxAbs = MAX_ABS;
    if (key === 'int4' || key === 'int8') {
      var bits = key === 'int4' ? 4 : 8;
      var limit = Math.pow(2, bits - 1) - 1;
      return {
        key: key,
        kind: 'int',
        bits: bits,
        limit: limit,
        scale: maxAbs / limit,
        name: 'INT' + bits
      };
    }
    var block = key === 'mxfp4' ? 32 : 16;
    return {
      key: key,
      kind: 'float',
      bits: 4,
      block: block,
      scale: key === 'mxfp4' ? mxScale(maxAbs) : e4m3(maxAbs / 6),
      name: key === 'mxfp4' ? 'MXFP4' : 'NVFP4',
      effBits: key === 'mxfp4' ? 4 + 8 / 32 : 4 + 8 / 16
    };
  }

  function quantize(w, cfg) {
    if (cfg.kind === 'int') {
      var q = clamp(Math.round(w / cfg.scale), -cfg.limit, cfg.limit);
      return { code: q, key: String(q), restored: q * cfg.scale, err: q * cfg.scale - w };
    }
    var hit = nearestLevel(w, cfg.scale);
    var code = hit.sign * hit.level;
    return {
      code: code,
      key: String(code),
      restored: code * cfg.scale,
      err: code * cfg.scale - w,
      level: hit.level
    };
  }

  function codeText(v) {
    if (Math.abs(v) < 1e-9) return '0';
    return (v > 0 ? '+' : '\u2212') + String(Math.abs(v));
  }

  /* ---------- 动效：SVG 几何属性补间 ---------- */
  function tweenAttrs(node, target, dur) {
    if (node.__raf) cancelAnimationFrame(node.__raf);
    var keys = Object.keys(target);
    var from = {};
    keys.forEach(function (k) {
      var cur = parseFloat(node.getAttribute(k));
      from[k] = isNaN(cur) ? target[k] : cur;
    });
    if (reduced || !dur) {
      keys.forEach(function (k) { node.setAttribute(k, target[k]); });
      return;
    }
    var t0 = null;
    function step(ts) {
      if (t0 === null) t0 = ts;
      var t = Math.min(1, (ts - t0) / dur);
      var e = 1 - Math.pow(1 - t, 3);
      keys.forEach(function (k) {
        node.setAttribute(k, (from[k] + (target[k] - from[k]) * e).toFixed(2));
      });
      if (t < 1) node.__raf = requestAnimationFrame(step);
      else node.__raf = null;
    }
    node.__raf = requestAnimationFrame(step);
  }

  /* ---------- 主渲染 ---------- */
  function mount(root) {
    var canvas = root.querySelector('[data-qh-canvas]');
    var caption = root.querySelector('[data-qh-caption]');
    var dots = root.querySelector('[data-qh-stepdots]');
    var strategy = root.querySelector('[data-qh-strategy]');
    var errBtn = root.querySelector('[data-qh-err]');
    var forceSwap = false;
    if (!canvas || !caption) return;

    var svg = el('svg', {
      viewBox: '0 0 ' + W + ' ' + H,
      role: 'img',
      'aria-label': 'bf16 权重被映射到整型或非整型低精度格点，并展示还原误差'
    });
    canvas.appendChild(svg);

    /* 阴影只服务误差图层 */
    var defs = el('defs');
    var filter = el('filter', {
      id: 'qhShadow', x: '-20%', y: '-20%', width: '140%', height: '170%'
    });
    var shadow = el('feDropShadow', {
      dx: '0', dy: '6', stdDeviation: '8',
      'flood-color': '#101828', 'flood-opacity': '.10'
    });
    filter.appendChild(shadow);
    defs.appendChild(filter);
    svg.appendChild(defs);

    /* ---------- 1. bf16 位串 ---------- */
    var bitG = el('g', { class: 'qh-bit' });
    svg.appendChild(bitG);
    bitG.appendChild(textNode(24, 18, '① 读取 bf16 · 以 0.1173 为例', 'qh-bit-title'));

    var bits = bf16Of(0.1173);
    var cellX = [];
    var cursor = 24;
    var cells = [];
    for (var i = 0; i < 16; i++) {
      if (i === 1 || i === 9) cursor += 4;
      var field = i === 0 ? 'sign' : (i < 9 ? 'exp' : 'man');
      var cell = el('rect', {
        x: cursor, y: 26, width: 10, height: 16, rx: 2,
        class: 'qh-bitcell qh-bit-' + field
      });
      bitG.appendChild(cell);
      cells.push(cell);
      cellX.push(cursor);
      cursor += 12;
    }

    var signCenter = cellX[0] + 5;
    var expCenter = (cellX[1] + cellX[8] + 10) / 2;
    var manCenter = (cellX[9] + cellX[15] + 10) / 2;
    bitG.appendChild(textNode(signCenter, 55, '符号', 'qh-bit-sub'));
    bitG.appendChild(textNode(expCenter, 55, '指数 8 位', 'qh-bit-sub'));
    bitG.appendChild(textNode(manCenter, 55, '尾数 7 位', 'qh-bit-sub'));

    bitG.appendChild(textNode(236, 37, bits.sign + ' ' + bits.exp + ' ' + bits.man, 'qh-bit-str'));
    bitG.appendChild(textNode(236, 54, bits.hex + ' · 16 bit / 权重', 'qh-bit-hint'));
    bitG.appendChild(textNode(576, 37, '指数定范围 · 尾数定精度', 'qh-bit-hint qh-end'));

    var beam = el('rect', {
      x: 24, y: 24, width: 14, height: 20, rx: 3, class: 'qh-readbeam'
    });
    bitG.appendChild(beam);

    /* ---------- 2. minmax 边界与轴 ---------- */
    var boundary = el('g', { class: 'qh-boundary' });
    svg.appendChild(boundary);
    var boundLabels = [];
    [-MAX_ABS, MAX_ABS].forEach(function (v, idx) {
      boundary.appendChild(el('line', {
        x1: xOf(v), x2: xOf(v), y1: HOME_Y - 12, y2: AXIS_Y,
        class: 'qh-bound'
      }));
      var label = textNode(xOf(v), 234, '', 'qh-bound-label', {
        'text-anchor': 'middle'
      });
      boundary.appendChild(label);
      boundLabels.push(label);
    });

    var axisG = el('g');
    svg.appendChild(axisG);
    axisG.appendChild(el('line', {
      x1: X0, x2: X1, y1: AXIS_Y, y2: AXIS_Y, class: 'qh-axis'
    }));
    axisG.appendChild(el('line', {
      x1: xOf(0), x2: xOf(0), y1: AXIS_Y - 7, y2: AXIS_Y + 7, class: 'qh-zero'
    }));
    axisG.appendChild(textNode(xOf(0), 234, '0', 'qh-zero-label', { 'text-anchor': 'middle' }));

    /* ---------- 3. 网格 / 浮点档位 ---------- */
    var gridLayer = el('g', { class: 'qh-grid' });
    svg.appendChild(gridLayer);

    var rulerG = el('g', { class: 'qh-ruler' });
    svg.appendChild(rulerG);
    var rulerLine = el('line', { class: 'qh-ruler-line', y1: 246, y2: 246, x1: 0, x2: 0 });
    var rulerA = el('line', { class: 'qh-ruler-line', y1: 242, y2: 250, x1: 0, x2: 0 });
    var rulerB = el('line', { class: 'qh-ruler-line', y1: 242, y2: 250, x1: 0, x2: 0 });
    var rulerText = textNode(0, 250, '', 'qh-ruler-text');
    rulerG.appendChild(rulerLine);
    rulerG.appendChild(rulerA);
    rulerG.appendChild(rulerB);
    rulerG.appendChild(rulerText);
    var rulerHint = textNode(576, 250, '', 'qh-hint qh-end');
    rulerG.appendChild(rulerHint);

    /* ---------- 4. 连接线、原位圈、误差段、还原点 ---------- */
    var linkLayer = el('g');
    var homeLayer = el('g');
    var errLayer = el('g', { class: 'qh-errsegs' });
    var dotLayer = el('g');
    svg.appendChild(linkLayer);
    svg.appendChild(homeLayer);
    svg.appendChild(errLayer);
    svg.appendChild(dotLayer);

    var items = WEIGHTS.map(function (w, idx) {
      var link = el('line', {
        x1: xOf(w), y1: HOME_Y + 6, x2: xOf(w), y2: RESULT_Y,
        class: 'qh-link'
      });
      linkLayer.appendChild(link);

      var home = el('circle', {
        cx: xOf(w), cy: HOME_Y, r: 5.2, class: 'qh-home'
      });
      homeLayer.appendChild(home);

      var seg = el('line', {
        x1: xOf(w), x2: xOf(w), y1: ERR_Y, y2: ERR_Y, class: 'qh-errseg'
      });
      errLayer.appendChild(seg);

      var target = el('circle', {
        cx: xOf(w), cy: AXIS_Y - 7, r: 2.4, class: 'qh-target'
      });
      errLayer.appendChild(target);

      var group = el('g', { class: 'qh-dot' });
      group.appendChild(el('circle', { cx: 0, cy: 0, r: 5.6, class: 'qh-dot-core' }));
      var valEl = textNode(0, -13, '', 'qh-val');
      var codeEl = textNode(0, -13, '', 'qh-code');
      group.appendChild(valEl);
      group.appendChild(codeEl);
      dotLayer.appendChild(group);

      return {
        w: w,
        index: idx,
        link: link,
        home: home,
        seg: seg,
        target: target,
        group: group,
        valEl: valEl,
        codeEl: codeEl,
        stack: 0,
        stackN: 1
      };
    });

    /* ---------- 5. 误差图层 ---------- */
    var panel = el('g', { class: 'qh-errpanel' });
    svg.appendChild(panel);
    panel.appendChild(el('rect', {
      x: 12, y: PANEL_Y, width: W - 24, height: PANEL_H, rx: 14,
      class: 'qh-panel-bg', filter: 'url(#qhShadow)'
    }));
    panel.appendChild(textNode(28, 278, '误差图层', 'qh-panel-title'));
    panel.appendChild(textNode(92, 278, 'ŵ − w · 颜色按 |误差| 分档', 'qh-panel-sub'));
    var stats = textNode(568, 278, '', 'qh-panel-stats', { 'text-anchor': 'end' });
    panel.appendChild(stats);

    panel.appendChild(el('line', {
      x1: 40, x2: 560, y1: ERR_BASE, y2: ERR_BASE, class: 'qh-err-base'
    }));
    panel.appendChild(textNode(34, ERR_BASE + 4, '0', 'qh-panel-axis', { 'text-anchor': 'end' }));

    var bars = items.map(function (item) {
      var bar = el('rect', {
        x: xOf(item.w) - 2.2, y: ERR_BASE - 2, width: 4.4, height: 2,
        rx: 2, class: 'qh-bar', fill: '#1d7a4c'
      });
      var title = el('title');
      bar.appendChild(title);
      panel.appendChild(bar);
      return { node: bar, title: title };
    });

    var empty = textNode(300, ERR_BASE + 4, '压缩后显示每个权重的误差', 'qh-panel-empty', {
      'text-anchor': 'middle'
    });
    panel.appendChild(empty);

    var legend = [[28, '小'], [72, '中'], [116, '大']];
    var legendColors = ['#1d7a4c', '#9a6200', '#b42318'];
    legend.forEach(function (row, i) {
      panel.appendChild(el('rect', {
        x: row[0], y: 352, width: 9, height: 9, rx: 2, fill: legendColors[i]
      }));
      panel.appendChild(textNode(row[0] + 14, 360, row[1], 'qh-panel-axis'));
    });
    var errScale = textNode(568, 360, '', 'qh-panel-axis', { 'text-anchor': 'end' });
    panel.appendChild(errScale);

    /* ---------- 状态 ---------- */
    var fmtKey = 'int4';
    var stage = 0;
    var playing = !reduced;
    var timer = null;
    var errOn = true;
    var prevStage = -1;

    function buildGrid(cfg, animate) {
      gridLayer.textContent = '';
      if (cfg.kind === 'int') {
        var step = cfg.scale;
        var px = (step / (DOM * 2)) * (X1 - X0);
        if (cfg.limit <= 10) {
          for (var k = -cfg.limit; k <= cfg.limit; k++) {
            var rect = el('rect', {
              x: xOf((k - 0.5) * step),
              y: GRID_TOP,
              width: Math.max(0.7, px),
              height: GRID_BOTTOM - GRID_TOP,
              rx: 2,
              class: 'qh-cell' + (Math.abs(k) % 2 === 0 ? '' : ' is-alt')
            });
            gridLayer.appendChild(rect);
          }
        } else {
          gridLayer.appendChild(el('rect', {
            x: xOf(-MAX_ABS), y: GRID_TOP,
            width: xOf(MAX_ABS) - xOf(-MAX_ABS),
            height: GRID_BOTTOM - GRID_TOP,
            rx: 3, class: 'qh-band'
          }));
          var stride = 8;
          for (var c = -cfg.limit; c <= cfg.limit; c += stride) {
            var xx = xOf(c * step);
            if (xx < xOf(-MAX_ABS) || xx > xOf(MAX_ABS)) continue;
            gridLayer.appendChild(el('line', {
              x1: xx, x2: xx, y1: GRID_BOTTOM - 8, y2: GRID_BOTTOM,
              class: 'qh-tick'
            }));
          }
        }
      } else {
        /* 非整型：E2M1 档位，间距天然不等 */
        var levels = [];
        E2M1.forEach(function (lv) { levels.push(-lv * cfg.scale); });
        for (var j = E2M1.length - 1; j >= 1; j--) levels.push(E2M1[j] * cfg.scale);
        levels.forEach(function (value) {
          var lx = xOf(value);
          gridLayer.appendChild(el('line', {
            x1: lx, x2: lx, y1: GRID_TOP + 8, y2: GRID_BOTTOM,
            class: 'qh-ftick'
          }));
          gridLayer.appendChild(el('circle', {
            cx: lx, cy: GRID_TOP + 8, r: 2, class: 'qh-fdot'
          }));
        });
      }
      if (animate && gridLayer.childNodes.length) {
        gridLayer.style.opacity = '0';
        requestAnimationFrame(function () {
          gridLayer.style.opacity = '';
        });
      }
    }

    function updateRuler(cfg) {
      var scale = cfg.scale;
      var px = (scale / (DOM * 2)) * (X1 - X0);
      var narrow = px < 16;
      rulerLine.style.display = narrow ? 'none' : '';
      rulerA.style.display = narrow ? 'none' : '';
      rulerB.style.display = narrow ? 'none' : '';
      if (narrow) {
        rulerText.setAttribute('x', 300);
        rulerText.setAttribute('text-anchor', 'middle');
        rulerText.textContent = '一格 = ' + fmt(scale, 4) + '，只有约 ' + Math.max(1, Math.round(px)) + ' 像素宽';
      } else {
        var a = xOf(0);
        var b = xOf(scale);
        rulerLine.setAttribute('x1', a);
        rulerLine.setAttribute('x2', b);
        rulerA.setAttribute('x1', a);
        rulerA.setAttribute('x2', a);
        rulerB.setAttribute('x1', b);
        rulerB.setAttribute('x2', b);
        rulerText.setAttribute('x', b + 7);
        rulerText.setAttribute('text-anchor', 'start');
        if (b > X1 - 120) {
          rulerText.setAttribute('x', a - 7);
          rulerText.setAttribute('text-anchor', 'end');
        }
        rulerText.textContent = cfg.kind === 'int'
          ? 'scale ' + fmt(scale, 4)
          : '块 scale ' + fmt(scale, cfg.key === 'nvfp4' ? 5 : 3);
      }
      rulerHint.textContent = cfg.kind === 'int'
        ? '每一格 = 一个整数码'
        : '档位间距不等';
      boundLabels[0].textContent = (cfg.kind === 'int' ? 'min ' : '块 min ') + fmt(-MAX_ABS, 2);
      boundLabels[1].textContent = (cfg.kind === 'int' ? 'max ' : '块 max ') + fmt(MAX_ABS, 2);
    }

    function layout(itemsData, cfg) {
      /* 落到同一格的点纵向排开，避免完全重叠 */
      var groups = {};
      itemsData.forEach(function (it) {
        if (!groups[it.key]) groups[it.key] = [];
        groups[it.key].push(it);
      });
      Object.keys(groups).forEach(function (key) {
        var arr = groups[key];
        arr.forEach(function (it, i) {
          it.stack = i;
          it.stackN = arr.length;
        });
      });
    }

    function updateCaption(cfg, data) {
      var errs = data.map(function (it) { return Math.abs(it.err); });
      var maxErr = Math.max.apply(null, errs);
      var html;
      if (stage === 0) {
        html = '<b>1· 读取 bf16</b>　每个权重以 1 位符号 + 8 位指数 + 7 位尾数读入；这 ' +
          WEIGHTS.length + ' 个值是训练得到的实数。';
      } else if (stage === 1) {
        if (cfg.kind === 'int') {
          html = '<b>2· minmax 定 scale</b>　取通道内绝对值最大的权重 ' + fmt(MAX_ABS, 2) +
            '，按 2<sup>(' + cfg.bits + '−1)</sup>−1 = ' + cfg.limit +
            ' 等分：scale = ' + fmt(cfg.scale, 4) +
            '。整段 [−' + fmt(MAX_ABS, 2) + ', +' + fmt(MAX_ABS, 2) + '] 被线性映射到 [−' +
            cfg.limit + ', +' + cfg.limit + ']。';
        } else if (cfg.key === 'mxfp4') {
          var exp = Math.round(Math.log2(cfg.scale));
          html = '<b>2· 取块内共享指数</b>　每 ' + cfg.block +
            ' 个元素一块，取块内 |w| 最大值，用 8 bit E8M0 存一个 2 的幂作块 scale：2<sup>' +
            (exp < 0 ? '−' + Math.abs(exp) : exp) + '</sup> = ' +
            fmt(cfg.scale, 3) + '。块内所有元素共用这把尺子。';
        } else {
          html = '<b>2· 取块 scale</b>　每 ' + cfg.block +
            ' 个元素一块，块 scale 用 FP8 E4M3 表示（' + fmt(cfg.scale, 5) +
            '），另有 FP32 全局 scale 兜底；块内元素共用这个 scale。';
        }
      } else if (stage === 2) {
        if (cfg.kind === 'int') {
          html = '<b>3· 取整压缩</b>　q = round(w / scale)，每个权重只保留最近的整数码；元素从 16 bit 压到 ' +
            cfg.bits + ' bit。';
        } else {
          html = '<b>3· 压到 E2M1</b>　每个元素存 4 bit 浮点（1 符号 + 2 指数 + 1 尾数），可表示 ±{0, 0.5, 1, 1.5, 2, 3, 4, 6} × scale；格点不等距，大值更疏。';
        }
      } else {
        if (cfg.kind === 'int') {
          html = '<b>4· 反量化</b>　ŵ = q × scale，红段就是误差。对称 minmax 下误差上限是半格 scale/2 = ' +
            fmt(cfg.scale / 2, cfg.scale < 0.1 ? 4 : 3) + '。';
        } else {
          html = '<b>4· 反量化</b>　ŵ = 档位 × 块 scale。误差并不均匀：0.1173 被吞成 0，而最大权重只能落到最近的档位，最大误差 ' +
            fmt(maxErr, 3) + '。';
        }
      }
      caption.innerHTML = html;
      caption.classList.remove('is-swap');
      void caption.offsetWidth;
      caption.classList.add('is-swap');

      var stepNodes = dots ? dots.querySelectorAll('i') : [];
      for (var i = 0; i < stepNodes.length; i++) {
        stepNodes[i].classList.toggle('is-on', i <= stage);
      }
    }

    function updateReadout(cfg, data) {
      var scale = root.querySelector('[data-qh="scale"]');
      var codes = root.querySelector('[data-qh="codes"]');
      var bitsOut = root.querySelector('[data-qh="bits"]');
      var errOut = root.querySelector('[data-qh="err"]');
      var maxErr = Math.max.apply(null, data.map(function (it) { return Math.abs(it.err); }));

      var labels = {
        int: ['scale（每格多宽）', '可用整数码', '单权重体积', '最大还原误差'],
        float: ['块 scale', '块大小', '等效位宽', '最大还原误差']
      }[cfg.kind];
      ['scale', 'codes', 'bits', 'err'].forEach(function (k, i) {
        var node = root.querySelector('[data-qh-label="' + k + '"]');
        if (node) node.textContent = labels[i];
      });

      if (scale) {
        scale.textContent = cfg.kind === 'int'
          ? fmt(cfg.scale, 4)
          : fmt(cfg.scale, cfg.key === 'nvfp4' ? 5 : 3) + (cfg.key === 'mxfp4' ? ' = 2\u207B\u00B9' : ' (FP8)');
      }
      if (codes) {
        codes.textContent = cfg.kind === 'int'
          ? (cfg.bits === 4 ? '15 / 16' : '255 / 256')
          : cfg.block + ' 元素 / 块';
      }
      if (bitsOut) {
        bitsOut.textContent = cfg.kind === 'int'
          ? cfg.bits + ' bit'
          : (cfg.key === 'mxfp4' ? '4.25 bit' : '4.5 bit');
      }
      if (errOut) errOut.textContent = fmt(maxErr, 4);
    }

    function updatePanel(cfg, data) {
      var maxErr = Math.max.apply(null, data.map(function (it) { return Math.abs(it.err); }));
      var sum = 0;
      var zeros = 0;
      data.forEach(function (it) {
        sum += it.err * it.err;
        if (Math.abs(it.restored) < 1e-9) zeros++;
      });
      var rmse = Math.sqrt(sum / data.length);
      var k = maxErr > 1e-9 ? ERR_PX / maxErr : 0;

      data.forEach(function (it, i) {
        var ratio = maxErr > 1e-9 ? Math.abs(it.err) / maxErr : 0;
        var color = ratio < 0.34 ? '#1d7a4c' : (ratio < 0.67 ? '#9a6200' : '#b42318');
        var h = Math.max(1.5, Math.abs(it.err) * k);
        var y = it.err >= 0 ? ERR_BASE - h : ERR_BASE;
        var bar = bars[i];
        tweenAttrs(bar.node, { y: y, height: h }, STAGE_MS);
        bar.node.setAttribute('fill', color);
        bar.title.textContent = 'w = ' + fmt(it.w, it.w === 0.1173 ? 4 : 2) +
          ' · 误差 ' + fmt(it.err, 4) + ' · 还原 ' + fmt(it.restored, 4);
      });

      stats.textContent = stage >= 2
        ? 'max ' + fmt(maxErr, maxErr < 0.02 ? 4 : 3) + ' · RMSE ' + fmt(rmse, maxErr < 0.02 ? 4 : 3) +
          ' · 归零 ' + zeros + ' / ' + data.length
        : '——';
      errScale.textContent = stage >= 2
        ? '误差轴 ±' + fmt(maxErr, maxErr < 0.02 ? 4 : 3)
        : '误差 = ŵ − w';
    }

    function paint() {
      var cfg = configFor(fmtKey);
      var data = WEIGHTS.map(function (w, idx) {
        var item = Object.assign({}, items[idx], quantize(w, cfg));
        item.w = w;
        return item;
      });
      layout(data, cfg);

      root.setAttribute('data-stage', String(stage));
      root.setAttribute('data-branch', cfg.kind);
      var swapLabel = stage >= 2 && ((stage === 3 && prevStage !== 3) || forceSwap);
      forceSwap = false;

      data.forEach(function (it, i) {
        var node = items[i];
        var toX = xOf(it.restored);
        var ry = RESULT_Y + (it.stack - (it.stackN - 1) / 2) * 14;
        var x = stage >= 2 ? toX : xOf(it.w);
        var y = stage >= 2 ? ry : HOME_Y;

        node.group.style.transitionDelay = (i * STAGE_DELAY) + 'ms';
        node.group.style.transform = 'translate(' + x.toFixed(2) + 'px,' + y.toFixed(2) + 'px)';

        node.valEl.textContent = fmt(it.w, it.w === 0.1173 ? 4 : 2);
        node.valEl.classList.toggle('is-key',
          Math.abs(Math.abs(it.w) - MAX_ABS) < 1e-9 || it.w === 0.1173);

        var label;
        if (stage >= 3) {
          label = 'ŵ ' + fmt(it.restored, cfg.kind === 'int' ? 2 : 3);
        } else if (cfg.kind === 'int') {
          label = minus(it.code);
          if (it.stackN > 1 && it.stack === 0) label += ' ×' + it.stackN;
        } else {
          label = codeText(it.code);
          if (it.stackN > 1 && it.stack === 0) label += ' ×' + it.stackN;
        }
        node.codeEl.textContent = label;
        node.codeEl.style.display = it.stack === 0 ? '' : 'none';
        if (swapLabel) {
          node.codeEl.classList.remove('is-swap');
          void node.codeEl.getBoundingClientRect();
          node.codeEl.classList.add('is-swap');
        } else if (stage !== 3) {
          node.codeEl.classList.remove('is-swap');
        }

        if (stage >= 3) {
          /* 还原值标签较长，居中排列，行高在下一轮统一避让 */
          node.codeEl.setAttribute('x', 0);
          node.codeEl.setAttribute('text-anchor', 'middle');
        } else {
          /* 码值较短，放在圆点外侧；靠右时改为左对齐，避免出界 */
          var nearRight = toX > X1 - 52;
          node.codeEl.setAttribute('x', nearRight ? -10 : 10);
          node.codeEl.setAttribute('text-anchor', nearRight ? 'end' : 'start');
          node.codeEl.setAttribute('y', -13);
        }
        node.valEl.setAttribute('x', 0);
        node.valEl.setAttribute('text-anchor', 'middle');

        tweenAttrs(node.link, {
          x1: xOf(it.w), y1: HOME_Y + 6,
          x2: toX, y2: ry
        }, STAGE_MS);
        tweenAttrs(node.seg, {
          x1: xOf(it.w), x2: toX
        }, STAGE_MS);
        tweenAttrs(node.target, { cx: toX }, STAGE_MS);
        node.home.setAttribute('cx', xOf(it.w));
      });

      /* 长标签按实际字宽做两行避让，窄屏也不会压字 */
      if (stage >= 3) {
        var rowsEnd = [-Infinity, -Infinity];
        var labelList = [];
        data.forEach(function (it, i) {
          if (items[i].codeEl.style.display === 'none') return;
          labelList.push({ node: items[i].codeEl, x: xOf(it.restored) });
        });
        labelList.sort(function (a, b) { return a.x - b.x; });
        labelList.forEach(function (entry) {
          var width = 40;
          try {
            var measured = entry.node.getComputedTextLength();
            if (measured) width = measured;
          } catch (e) { /* 测量失败时退回估算值 */ }
          var half = width / 2 + 5;
          var row = (entry.x - half < rowsEnd[0]) ? 1 : 0;
          rowsEnd[row] = entry.x + half;
          entry.node.setAttribute('y', row === 0 ? -13 : -30);
        });
      } else if (stage < 2) {
        /* bf16 原值标签同样可能撞在一起，按字宽分两行 */
        var valEnd = [-Infinity, -Infinity];
        var valList = items.map(function (node, i) {
          return { node: node.valEl, x: xOf(data[i].w) };
        }).sort(function (a, b) { return a.x - b.x; });
        valList.forEach(function (entry) {
          var width = 26;
          try {
            var measured = entry.node.getComputedTextLength();
            if (measured) width = measured;
          } catch (e) { /* 测量失败时退回估算值 */ }
          var half = width / 2 + 3;
          var row = (entry.x - half < valEnd[0]) ? 1 : 0;
          valEnd[row] = entry.x + half;
          entry.node.setAttribute('y', row === 0 ? -13 : -30);
        });
      }

      /* 每次换档都可能改写同一 code 的分组，重新算一遍叠放 */
      gridLayer.style.opacity = '';

      updateReadout(cfg, data);
      updatePanel(cfg, data);
      updateCaption(cfg, data);

      if (strategy) {
        strategy.textContent = {
          int4: '整型 · 对称 minmax · 元素 16 → 4 bit',
          int8: '整型 · 对称 minmax · 元素 16 → 8 bit',
          mxfp4: '非整型 · 块共享指数 E8M0 · 元素 16 → 4 bit',
          nvfp4: '非整型 · 块 scale FP8 E4M3 · 元素 16 → 4 bit'
        }[fmtKey];
      }

      if (stage === 0 && prevStage !== 0 && !reduced) {
        beam.classList.remove('is-run');
        void beam.getBoundingClientRect();
        beam.classList.add('is-run');
      }
      prevStage = stage;
    }

    function render(animateGrid) {
      buildGrid(configFor(fmtKey), animateGrid);
      updateRuler(configFor(fmtKey));
      paint();
    }

    function setStage(next) {
      stage = (next + 4) % 4;
      paint();
    }

    function setPlaying(next) {
      playing = next;
      var btn = root.querySelector('[data-qh-play]');
      if (btn) {
        btn.textContent = next ? '暂停' : '播放';
        btn.setAttribute('aria-pressed', next ? 'true' : 'false');
      }
      if (timer) clearTimeout(timer);
      timer = null;
      if (next) tick();
    }

    function tick() {
      if (!playing) return;
      var last = stage === 3;
      timer = setTimeout(function () {
        if (!playing) return;
        setStage(last ? 0 : stage + 1);
        tick();
      }, last ? 3400 : 2800);
    }

    /* ---------- 控件 ---------- */
    var playBtn = root.querySelector('[data-qh-play]');
    var prevBtn = root.querySelector('[data-qh-prev]');
    var nextBtn = root.querySelector('[data-qh-next]');

    if (playBtn) {
      playBtn.addEventListener('click', function () {
        setPlaying(!playing);
      });
    }
    if (prevBtn) {
      prevBtn.addEventListener('click', function () {
        setPlaying(false);
        setStage(stage - 1);
      });
    }
    if (nextBtn) {
      nextBtn.addEventListener('click', function () {
        setPlaying(false);
        setStage(stage + 1);
      });
    }

    if (errBtn) {
      errBtn.addEventListener('click', function () {
        errOn = !errOn;
        root.classList.toggle('is-err-off', !errOn);
        errBtn.setAttribute('aria-pressed', errOn ? 'true' : 'false');
      });
    }

    var fmtButtons = root.querySelectorAll('[data-qh-fmt]');
    Array.prototype.forEach.call(fmtButtons, function (button) {
      button.addEventListener('click', function () {
        fmtKey = button.getAttribute('data-qh-fmt');
        Array.prototype.forEach.call(fmtButtons, function (other) {
          var active = other === button;
          other.classList.toggle('on', active);
          other.setAttribute('aria-pressed', active ? 'true' : 'false');
        });
        forceSwap = true;
        render(true);
      });
    });

    /* ---------- 截图 / 调试钩子：?qh=0..3&fmt=int4|mxfp4 ---------- */
    try {
      var params = new URLSearchParams(window.location.search);
      if (params.has('qh')) {
        stage = Math.max(0, Math.min(3, parseInt(params.get('qh'), 10) || 0));
        playing = false;
      }
      var wanted = params.get('fmt') || (params.has('bits') ? 'int' + params.get('bits') : null);
      if (wanted && ['int4', 'int8', 'mxfp4', 'nvfp4'].indexOf(wanted) >= 0) {
        fmtKey = wanted;
        Array.prototype.forEach.call(fmtButtons, function (button) {
          var active = button.getAttribute('data-qh-fmt') === fmtKey;
          button.classList.toggle('on', active);
          button.setAttribute('aria-pressed', active ? 'true' : 'false');
        });
      }
    } catch (e) {
      /* 无参启动：默认自动播放 */
    }

    render(false);
    setPlaying(playing);
  }

  function init() {
    Array.prototype.forEach.call(document.querySelectorAll('[data-viz="snap"]'), mount);
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init, { once: true });
  } else {
    init();
  }
})();
