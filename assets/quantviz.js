/* ==========================================================================
   量化基础演示引擎（依赖本地 d3 v7）
   - staircase：连续值 → 还原值的阶梯映射，带扫描探针
   - rows：多通道权重吸附到整数格，per-tensor / per-row 对比
   - matrix：四张独立热力图：原始值、量化值、还原值、误差
   所有数值均为对称整数量化的真实计算结果。
   ========================================================================== */
(function (global) {
  'use strict';
  if (!global.d3) return;

  var MINUS = '\u2212';

  function fmt(v, d) {
    var n = Math.abs(v).toFixed(d == null ? 3 : d);
    return (v < 0 ? MINUS : '') + n;
  }
  function sign(v, d) {
    if (Math.abs(v) < Math.pow(10, -(d == null ? 4 : d)) / 2) return '0';
    return (v > 0 ? '+' : MINUS) + Math.abs(v).toFixed(d == null ? 4 : d);
  }
  function levelsOf(bits) { return Math.pow(2, bits - 1) - 1; }

  function quant(v, scale, levels) {
    var code = Math.round(v / scale);
    code = Math.max(-(levels + 1), Math.min(levels, code));
    var deq = code * scale;
    return { code: code, deq: deq, err: deq - v };
  }

  function makeRand(seed) {
    var s = seed;
    return function () {
      s = (s * 16807) % 2147483647;
      return (s - 1) / 2147483646;
    };
  }
  function gauss(rand) {
    return (rand() + rand() + rand() + rand() - 2) / 2;
  }
  function clamp(v, lo, hi) { return Math.max(lo, Math.min(hi, v)); }

  function svgIn(host, w, h, label) {
    return d3.select(host).append('svg')
      .attr('viewBox', '0 0 ' + w + ' ' + h)
      .attr('role', 'img')
      .attr('aria-label', label || '量化演示')
      .attr('preserveAspectRatio', 'xMidYMid meet');
  }

  /* 数值滚动：让读数随状态变化连续变化，而不是瞬间跳变 */
  function countTo(node, to, d) {
    if (!node) return;
    var from = typeof node._qv === 'number' ? node._qv : to;
    node._qv = to;
    var start = null, dur = 420;
    function step(ts) {
      if (start === null) start = ts;
      var t = Math.min(1, (ts - start) / dur);
      var e = 1 - Math.pow(1 - t, 3);
      node.textContent = (d === 'int' ? Math.round(from + (to - from) * e) : (from + (to - from) * e).toFixed(d));
      if (t < 1) global.requestAnimationFrame(step);
    }
    global.requestAnimationFrame(step);
  }

  function bindSeg(root, attr, onPick) {
    var btns = root.querySelectorAll('[' + attr + ']');
    Array.prototype.forEach.call(btns, function (btn) {
      btn.addEventListener('click', function () {
        Array.prototype.forEach.call(btns, function (b) {
          b.classList.remove('on');
          b.setAttribute('aria-pressed', 'false');
        });
        btn.classList.add('on');
        btn.setAttribute('aria-pressed', 'true');
        onPick(btn.getAttribute(attr));
      });
    });
  }

  /* ------------------------------------------------------------------------
     1. staircase：阶梯映射 + 扫描探针
     ---------------------------------------------------------------------- */
  function stage(root) {
    var host = root.querySelector('[data-qv-canvas]');
    var live = root.querySelector('[data-qv-live]');
    var meta = root.querySelector('[data-qv-meta]');
    if (!host) return;

    var MAXW = 0.8834;
    var bits = 8;
    var W = 560, H = 300, X0 = 62, Y0 = 34, SIZE = 228;
    var x = d3.scaleLinear().domain([-1, 1]).range([X0, X0 + SIZE]);
    var y = d3.scaleLinear().domain([-1, 1]).range([Y0 + SIZE, Y0]);

    var rand = makeRand(20261102);
    var data = d3.range(72).map(function () {
      return clamp(gauss(rand) * 0.30, -0.82, 0.82);
    });

    var svg = svgIn(host, W, H, '连续权重值被量化成阶梯状的还原值');

    /* 网格与坐标 */
    var grid = svg.append('g');
    [-1, -0.5, 0, 0.5, 1].forEach(function (v) {
      grid.append('line')
        .attr('x1', x(-1)).attr('x2', x(1)).attr('y1', y(v)).attr('y2', y(v))
        .attr('stroke', v === 0 ? '#dbe2ea' : '#eef1f6');
      grid.append('line')
        .attr('y1', y(-1)).attr('y2', y(1)).attr('x1', x(v)).attr('x2', x(v))
        .attr('stroke', v === 0 ? '#dbe2ea' : '#eef1f6');
      grid.append('text')
        .attr('x', x(v)).attr('y', y(-1) + 15).attr('text-anchor', 'middle')
        .attr('font-size', 10).attr('fill', '#98a2b3').text(v === 0 ? '0' : String(v));
      grid.append('text')
        .attr('x', x(-1) - 7).attr('y', y(v) + 3.5).attr('text-anchor', 'end')
        .attr('font-size', 10).attr('fill', '#98a2b3').text(v === 0 ? '0' : String(v));
    });
    svg.append('text').attr('x', x(0.5)).attr('y', H - 4).attr('text-anchor', 'middle')
      .attr('font-size', 10.5).attr('fill', '#6b7889').text('原始值 w');
    svg.append('text').attr('x', X0 - 46).attr('y', 20).attr('font-size', 10.5)
      .attr('fill', '#6b7889').text('还原值 ŵ');

    /* 理想线 */
    svg.append('line')
      .attr('x1', x(-1)).attr('y1', y(-1)).attr('x2', x(1)).attr('y2', y(1))
      .attr('stroke', '#c3d0dc').attr('stroke-width', 1.2).attr('stroke-dasharray', '5 4');
    svg.append('text').attr('x', x(0.12)).attr('y', y(0.78)).attr('font-size', 10)
      .attr('fill', '#98a2b3').attr('transform', 'rotate(-45 ' + x(0.12) + ' ' + y(0.78) + ')')
      .text('理想线 ŵ = w');

    /* 误差须 */
    var whisk = svg.append('g');
    var dots = svg.append('g');
    var stepPath = svg.append('path')
      .attr('fill', 'none').attr('stroke', '#0b4a7a').attr('stroke-width', 2)
      .attr('stroke-linejoin', 'round');

    /* 探针 */
    var probe = svg.append('g');
    var guide = probe.append('line').attr('stroke', '#98a2b3').attr('stroke-width', 1)
      .attr('stroke-dasharray', '3 3');
    var errBar = probe.append('line').attr('stroke', '#b42318').attr('stroke-width', 3)
      .attr('stroke-linecap', 'round');
    var dotReal = probe.append('circle').attr('r', 5).attr('fill', '#0e7c86')
      .attr('stroke', '#fff').attr('stroke-width', 1.5);
    var dotOrig = probe.append('circle').attr('r', 5).attr('fill', '#fff')
      .attr('stroke', '#0b4a7a').attr('stroke-width', 1.8);

    /* 右侧说明 */
    var side = svg.append('g').attr('transform', 'translate(316,44)');
    side.append('text').attr('font-size', 11).attr('fill', '#344054').attr('font-weight', 600)
      .text('读数随探针移动');
    var rowsSide = [
      ['原始值 w', 'wVal'],
      ['整数码 code', 'wCode'],
      ['还原值 ŵ', 'wDeq'],
      ['误差 ŵ − w', 'wErr']
    ];
    rowsSide.forEach(function (r, i) {
      var g = side.append('g').attr('transform', 'translate(0,' + (26 + i * 45) + ')');
      g.append('text').attr('font-size', 10).attr('fill', '#98a2b3').text(r[0]);
      g.append('text').attr('class', 'sv-' + r[1]).attr('y', 19)
        .attr('font-size', 15).attr('font-weight', 650).attr('fill', '#101828')
        .attr('font-family', 'monospace');
    });
    side.append('rect').attr('x', 0).attr('y', 204).attr('width', 10).attr('height', 10)
      .attr('rx', 2).attr('fill', '#0e7c86');
    side.append('text').attr('x', 16).attr('y', 213).attr('font-size', 10)
      .attr('fill', '#6b7889').text('还原值（落在整数格上）');
    side.append('rect').attr('x', 0).attr('y', 224).attr('width', 10).attr('height', 10)
      .attr('rx', 2).attr('fill', '#b42318');
    side.append('text').attr('x', 16).attr('y', 233).attr('font-size', 10)
      .attr('fill', '#6b7889').text('误差（与理想线的距离）');

    var sVal = svg.append('text').attr('x', 316).attr('y', 288).attr('font-size', 10)
      .attr('fill', '#98a2b3');

    var randDots = makeRand(7788);
    var dotSel = dots.selectAll('circle').data(data).enter().append('circle')
      .attr('r', 2.5).attr('fill', '#0e7c86').attr('opacity', 0.8)
      .attr('cx', function (d) { return x(d); });

    var whiskSel = whisk.selectAll('line').data(data).enter().append('line')
      .attr('stroke', '#b42318').attr('stroke-width', 1).attr('opacity', 0.26)
      .attr('x1', function (d) { return x(d); }).attr('x2', function (d) { return x(d); });

    var cur = { scale: 0, levels: 0 };
    var paused = false;
    var timer = null;
    var probeV = 0.1173;

    function applyProbe(v) {
      probeV = v;
      var q = quant(v, cur.scale, cur.levels);
      guide.attr('x1', x(v)).attr('x2', x(v)).attr('y1', y(-1)).attr('y2', y(1));
      dotOrig.attr('cx', x(v)).attr('cy', y(v));
      dotReal.attr('cx', x(v)).attr('cy', y(q.deq));
      errBar.attr('x1', x(v)).attr('x2', x(v)).attr('y1', y(v)).attr('y2', y(q.deq));
      side.select('.sv-wVal').text(fmt(v, 4));
      side.select('.sv-wCode').text(String(q.code).replace('-', MINUS));
      side.select('.sv-wDeq').text(fmt(q.deq, 4));
      side.select('.sv-wErr').text(sign(q.err, 4)).attr('fill', Math.abs(q.err) < 1e-9 ? '#6b7889' : '#b42318');
    }

    function play() {
      if (timer) timer.stop();
      if (global.matchMedia('(prefers-reduced-motion: reduce)').matches) {
        applyProbe(0.1173);
        return;
      }
      var t0 = null;
      timer = d3.timer(function (elapsed) {
        if (t0 === null) t0 = elapsed;
        var t = ((elapsed - t0) % 12000) / 12000;
        var p = t < 0.5 ? t * 2 : 2 - t * 2;
        applyProbe(-MAXW + p * MAXW * 2);
      });
    }

    function render(animate) {
      cur.levels = levelsOf(bits);
      cur.scale = MAXW / cur.levels;
      var s = cur.scale, L = cur.levels;

      var stepData = d3.range(0, 481).map(function (i) {
        var v = -MAXW + (i / 480) * MAXW * 2;
        return { x: v, y: quant(v, s, L).deq };
      });
      var line = d3.line().x(function (d) { return x(d.x); }).y(function (d) { return y(d.y); });
      stepPath.attr('d', line(stepData));
      stepPath.attr('opacity', 0).transition().duration(260).attr('opacity', 1);

      if (animate) {
        dotSel.transition().duration(480).attr('cy', function (d) { return y(quant(d, s, L).deq); });
        whiskSel.transition().duration(480)
          .attr('y1', function (d) { return y(d); })
          .attr('y2', function (d) { return y(quant(d, s, L).deq); });
      } else {
        dotSel.attr('cy', function (d) { return y(quant(d, s, L).deq); });
        whiskSel.attr('y1', function (d) { return y(d); }).attr('y2', function (d) { return y(quant(d, s, L).deq); });
      }

      sVal.text('INT' + bits + ' · scale = ' + s.toFixed(bits === 8 ? 5 : 4) + ' · ' + (L * 2 + 2) + ' 个整数码');
      if (meta) {
        meta.textContent = '每格 scale = ' + s.toFixed(bits === 8 ? 5 : 4) + '；' +
          (L * 2 + 2) + ' 个可用整数；单权重 ' + (16 / bits) + '× 更小';
      }
      if (live) {
        var q = quant(0.1173, s, L);
        live.querySelector('[data-l="scale"]').textContent = s.toFixed(bits === 8 ? 5 : 4);
        live.querySelector('[data-l="codes"]').textContent = String(L * 2 + 2);
        live.querySelector('[data-l="mem"]').textContent = (16 / bits) + '×';
        live.querySelector('[data-l="err"]').textContent = sign(q.err, 4);
      }
      applyProbe(probeV);
    }

    bindSeg(root, 'data-qv-bits', function (v) {
      bits = parseInt(v, 10);
      render(true);
    });

    var pauseBtn = root.querySelector('[data-qv-pause]');
    if (pauseBtn) {
      pauseBtn.addEventListener('click', function () {
        paused = !paused;
        pauseBtn.textContent = paused ? '继续' : '暂停';
        pauseBtn.setAttribute('aria-pressed', paused ? 'true' : 'false');
        if (paused) { if (timer) timer.stop(); }
        else { play(); }
      });
    }

    render(false);
    play();
  }

  /* ------------------------------------------------------------------------
     2. rows：多通道权重吸附，per-tensor vs per-row
     ---------------------------------------------------------------------- */
  function rows(root) {
    var host = root.querySelector('[data-qv-canvas]');
    var live = root.querySelector('[data-qv-live]');
    var meta = root.querySelector('[data-qv-meta]');
    if (!host) return;

    var W = 1040, H = 372, X0 = 118, X1 = 1016, DOM = 3.6;
    var bits = 8, gran = 'tensor';
    var x = d3.scaleLinear().domain([-DOM, DOM]).range([X0, X1]);

    var rand = makeRand(40917);
    var lanes = [];
    for (var r = 0; r < 4; r++) {
      var arr = [];
      for (var c = 0; c < 14; c++) arr.push(clamp(gauss(rand) * 0.26, -0.75, 0.75));
      lanes.push(arr);
    }
    lanes[1][5] = 3.42;
    lanes[2][9] = -2.71;

    var svg = svgIn(host, W, H, '四个通道的权重分别吸附到整数格，对比 per-tensor 与 per-row 的误差');
    var laneY = function (i) { return 66 + i * 76; };

    var tickLayer = svg.append('g');
    var whiskLayer = svg.append('g');
    var dotLayer = svg.append('g');
    var ringLayer = svg.append('g');
    var scaleLayer = svg.append('g');

    var laneData = [];
    lanes.forEach(function (arr, i) {
      laneData.push({ idx: i, vals: arr, y: laneY(i) });
    });

    /* 通道标签与轴线 */
    laneData.forEach(function (d) {
      svg.append('line').attr('x1', X0 - 8).attr('x2', X1).attr('y1', d.y).attr('y2', d.y)
        .attr('stroke', '#e4e7ec');
      svg.append('text').attr('x', 10).attr('y', d.y - 8).attr('font-size', 11.5)
        .attr('fill', '#344054').attr('font-weight', 600).text('通道 ' + (d.idx + 1));
    });
    svg.append('text').attr('x', (X0 + X1) / 2).attr('y', H - 10).attr('text-anchor', 'middle')
      .attr('font-size', 10.5).attr('fill', '#98a2b3').text('权重值（同一横轴，±3.6）');

    var allDots = [];
    laneData.forEach(function (lane) {
      lane.vals.forEach(function (v) {
        allDots.push({ v: v, lane: lane });
      });
    });

    var ringSel = ringLayer.selectAll('circle').data(allDots).enter().append('circle')
      .attr('r', 3.6).attr('fill', 'none').attr('stroke', '#0b4a7a')
      .attr('stroke-width', 1.2).attr('opacity', 0.65)
      .attr('cx', function (d) { return x(d.v); })
      .attr('cy', function (d) { return d.lane.y - 13; });

    var dotSel = dotLayer.selectAll('circle').data(allDots).enter().append('circle')
      .attr('r', 3.8).attr('fill', '#0e7c86')
      .attr('cx', function (d) { return x(d.v); })
      .attr('cy', function (d) { return d.lane.y - 13; });

    var errSel = whiskLayer.selectAll('line').data(allDots).enter().append('line')
      .attr('stroke', '#b42318').attr('stroke-width', 2.4).attr('stroke-linecap', 'round')
      .attr('opacity', 0.45)
      .attr('y1', function (d) { return d.lane.y - 13; })
      .attr('y2', function (d) { return d.lane.y - 13; })
      .attr('x1', function (d) { return x(d.v); })
      .attr('x2', function (d) { return x(d.v); });

    function scalesFor() {
      if (gran === 'row') {
        return lanes.map(function (arr) {
          var m = d3.max(arr, function (v) { return Math.abs(v); });
          return m / levelsOf(bits);
        });
      }
      var m = d3.max(lanes, function (arr) {
        return d3.max(arr, function (v) { return Math.abs(v); });
      });
      return [m / levelsOf(bits), m / levelsOf(bits), m / levelsOf(bits), m / levelsOf(bits)];
    }

    function render(animate) {
      var L = levelsOf(bits);
      var scales = scalesFor();
      var totalErr = 0, maxErr = 0, zeros = 0;

      /* 刻度梳 */
      tickLayer.selectAll('*').remove();
      laneData.forEach(function (lane, i) {
        var s = scales[i];
        var kMax = Math.floor(DOM / s);
        var stride = Math.max(1, Math.ceil(kMax / 110));
        var g = tickLayer.append('g');
        for (var k = -kMax; k <= kMax; k += stride) {
          var v = k * s;
          g.append('line')
            .attr('x1', x(v)).attr('x2', x(v))
            .attr('y1', lane.y + 4).attr('y2', lane.y + 9)
            .attr('stroke', '#b9c9d6').attr('opacity', bits === 8 ? 0.45 : 0.75);
        }
      });

      /* scale 标注 */
      scaleLayer.selectAll('*').remove();
      laneData.forEach(function (lane, i) {
        scaleLayer.append('text')
          .attr('x', 10).attr('y', lane.y + 20).attr('font-size', 9.5)
          .attr('fill', '#0e7c86').attr('font-family', 'monospace')
          .text('scale ' + scales[i].toFixed(5));
      });

      allDots.forEach(function (d) {
        var s = scales[d.lane.idx];
        var q = quant(d.v, s, L);
        d.q = q;
        totalErr += q.err * q.err;
        maxErr = Math.max(maxErr, Math.abs(q.err));
        if (q.deq === 0) zeros++;
      });

      var apply = function (sel, fn) {
        if (animate) sel.transition().duration(480).attr('cx', fn);
        else sel.attr('cx', fn);
      };
      apply(dotSel, function (d) { return x(d.q.deq); });
      if (animate) {
        errSel.transition().duration(480)
          .attr('x1', function (d) { return x(d.v); })
          .attr('x2', function (d) { return x(d.q.deq); });
      } else {
        errSel.attr('x1', function (d) { return x(d.v); })
          .attr('x2', function (d) { return x(d.q.deq); });
      }

      var rmse = Math.sqrt(totalErr / allDots.length);
      if (live) {
        var nScale = gran === 'row' ? 4 : 1;
        live.querySelector('[data-l="scale"]').textContent = String(nScale);
        live.querySelector('[data-l="max"]').textContent = maxErr.toFixed(4);
        live.querySelector('[data-l="rmse"]').textContent = rmse.toFixed(4);
        live.querySelector('[data-l="zero"]').textContent = zeros + ' / ' + allDots.length;
      }
      if (meta) {
        meta.textContent = gran === 'row'
          ? 'per-row：每个通道各自一个 scale（共 4 个）'
          : 'per-tensor：整个张量共用一个 scale（共 1 个）';
      }
    }

    bindSeg(root, 'data-qv-bits', function (v) { bits = parseInt(v, 10); render(true); });
    bindSeg(root, 'data-qv-gran', function (v) { gran = v; render(true); });

    render(false);
  }

  /* ------------------------------------------------------------------------
     3. matrix：四张独立热力图，各看一个量
     ---------------------------------------------------------------------- */
  function matrix(root) {
    var host = root.querySelector('[data-qv-canvas]');
    var live = root.querySelector('[data-qv-live]');
    var meta = root.querySelector('[data-qv-meta]');
    if (!host) return;

    var N = 8, CELL = 36, GAP = 2, LX = 22;
    var grid = N * (CELL + GAP) - GAP;
    var panelW = LX + grid + 8;
    var head = 34;
    var legend = 36;
    var panelH = head + grid + legend;
    var GX = 26, GY = 22;
    var W = panelW * 2 + GX + 8;
    var H = panelH * 2 + GY + 8;
    var state = { bits: 4, mode: 'tensor' };

    var rand = makeRand(99117);
    var vals = [];
    for (var r0 = 0; r0 < N; r0++) {
      var row = [];
      for (var c0 = 0; c0 < N; c0++) {
        var v = gauss(rand) * 0.55;
        if (c0 === 2) v *= 2.6;
        row.push(clamp(v, -2.2, 2.2));
      }
      vals.push(row);
    }
    vals[3][2] = 3.42;

    var svg = svgIn(host, W, H, '四张 8×8 热力图：原始值、量化值、还原值，以及还原值减原始值');
    var negC = d3.rgb('#1d4f91');
    var midC = d3.rgb('#f4f7fb');
    var posC = d3.rgb('#b42318');

    function diverge(t) {
      var u = Math.max(-1, Math.min(1, t));
      if (u <= 0) return d3.interpolateRgb(negC, midC)(1 + u);
      return d3.interpolateRgb(midC, posC)(u);
    }
    function ink(t) { return Math.abs(t) > 0.55 ? '#fff' : '#1d2939'; }
    function codeText(code) { return (code < 0 ? MINUS : '') + Math.abs(code); }

    var specs = [
      { id: 'w', title: '原始值', note: '量化前' },
      { id: 'q', title: '量化值', note: '取整后的整数' },
      { id: 'deq', title: '还原值', note: '量化值 × scale' },
      { id: 'diff', title: '误差', note: '还原 − 原始' }
    ];
    var panels = specs.map(function (spec, i) {
      var col = i % 2, row = Math.floor(i / 2);
      var ox = 4 + col * (panelW + GX);
      var oy = 4 + row * (panelH + GY);
      var g = svg.append('g').attr('transform', 'translate(' + ox + ',' + oy + ')');
      g.append('text').attr('x', 0).attr('y', 14).attr('font-size', 13).attr('font-weight', 650)
        .attr('fill', '#101828').attr('font-family', 'inherit').text(spec.title);
      g.append('text').attr('x', 52).attr('y', 14).attr('font-size', 11).attr('fill', '#667085')
        .attr('font-family', 'inherit').text(spec.note);
      for (var k = 0; k < N; k++) {
        g.append('text')
          .attr('x', LX + k * (CELL + GAP) + CELL / 2).attr('y', head - 4)
          .attr('text-anchor', 'middle').attr('font-size', 9).attr('fill', '#98a2b3')
          .text('c' + (k + 1));
        g.append('text')
          .attr('x', 0).attr('y', head + k * (CELL + GAP) + CELL / 2 + 3)
          .attr('font-size', 9).attr('fill', '#98a2b3')
          .text('t' + (k + 1));
      }
      var cells = g.append('g').attr('class', 'cells');
      var boxes = g.append('g').attr('class', 'boxes').attr('pointer-events', 'none');
      var legendY = head + grid + 14;
      var gradId = 'qvMx' + spec.id;
      var defs = g.append('defs');
      var grad = defs.append('linearGradient').attr('id', gradId).attr('x1', '0').attr('x2', '1');
      grad.append('stop').attr('offset', '0%').attr('stop-color', '#1d4f91');
      grad.append('stop').attr('offset', '50%').attr('stop-color', '#f4f7fb');
      grad.append('stop').attr('offset', '100%').attr('stop-color', '#b42318');
      g.append('rect').attr('x', LX).attr('y', legendY).attr('width', 120).attr('height', 7)
        .attr('rx', 3.5).attr('fill', 'url(#' + gradId + ')').attr('stroke', '#e4e7ec');
      var leftLab = g.append('text').attr('class', 'leg-l').attr('x', LX).attr('y', legendY + 18)
        .attr('font-size', 10).attr('fill', '#667085');
      var rightLab = g.append('text').attr('class', 'leg-r').attr('x', LX + 120).attr('y', legendY + 18)
        .attr('text-anchor', 'end').attr('font-size', 10).attr('fill', '#667085');
      return { spec: spec, cells: cells, boxes: boxes, leftLab: leftLab, rightLab: rightLab, ox: ox, oy: oy };
    });

    function partitions() {
      var out = [];
      var i, j;
      if (state.mode === 'tensor') {
        out.push({ x: 0, y: 0, w: N, h: N, label: '整个张量' });
      } else if (state.mode === 'token') {
        for (i = 0; i < N; i++) out.push({ x: 0, y: i, w: N, h: 1, label: 'token ' + (i + 1) });
      } else if (state.mode === 'channel') {
        for (j = 0; j < N; j++) out.push({ x: j, y: 0, w: 1, h: N, label: 'channel ' + (j + 1) });
      } else {
        for (i = 0; i < N; i += 2) {
          for (j = 0; j < N; j += 2) out.push({ x: j, y: i, w: 2, h: 2, label: '组' });
        }
      }
      return out;
    }

    function scaleOf(part) {
      var L = levelsOf(state.bits), m = 0;
      for (var r = part.y; r < part.y + part.h; r++) {
        for (var c = part.x; c < part.x + part.w; c++) m = Math.max(m, Math.abs(vals[r][c]));
      }
      return m / L;
    }

    function tensorMaxError() {
      var L = levelsOf(state.bits), m = 0, e = 0;
      vals.forEach(function (row) { row.forEach(function (v) { m = Math.max(m, Math.abs(v)); }); });
      var s = m / L;
      vals.forEach(function (row) {
        row.forEach(function (v) { e = Math.max(e, Math.abs(quant(v, s, L).err)); });
      });
      return e || 1e-6;
    }

    function valueOf(id, d) {
      if (id === 'w') return d.w;
      if (id === 'q') return d.code;
      if (id === 'deq') return d.deq;
      return d.deq - d.w;
    }
    function textOf(id, d) {
      if (id === 'q') return codeText(d.code);
      if (id === 'diff') return sign(d.deq - d.w, 2);
      return fmt(valueOf(id, d), 2);
    }

    function render() {
      var L = levelsOf(state.bits);
      var parts = partitions();
      parts.forEach(function (p) { p.scale = scaleOf(p); });

      var errs = [];
      var zero = 0;
      var absW = 0;
      for (var r = 0; r < N; r++) {
        for (var c = 0; c < N; c++) {
          var p = parts.find(function (q) {
            return r >= q.y && r < q.y + q.h && c >= q.x && c < q.x + q.w;
          });
          var qq = quant(vals[r][c], p.scale, L);
          absW = Math.max(absW, Math.abs(vals[r][c]));
          errs.push({
            r: r, c: c, w: vals[r][c], code: qq.code, deq: qq.deq,
            err: qq.err, abs: Math.abs(qq.err), scale: p.scale,
            outlier: r === 3 && c === 2
          });
          if (qq.deq === 0) zero++;
        }
      }
      var errLim = tensorMaxError();
      var lim = { w: absW || 1, q: L, deq: absW || 1, diff: errLim };

      panels.forEach(function (panel) {
        var id = panel.spec.id;
        var sel = panel.cells.selectAll('g.cell').data(errs, function (d) { return d.r + '-' + d.c; });
        var entered = sel.enter().append('g').attr('class', 'cell')
          .attr('transform', function (d) {
            return 'translate(' + (LX + d.c * (CELL + GAP)) + ',' + (head + d.r * (CELL + GAP)) + ')';
          });
        entered.append('rect').attr('class', 'bg').attr('width', CELL).attr('height', CELL).attr('rx', 4)
          .attr('fill', '#f4f7fb');
        entered.append('text').attr('class', 'n').attr('x', CELL / 2).attr('y', CELL / 2 + 4)
          .attr('text-anchor', 'middle').attr('font-size', 11).attr('font-weight', 650);
        entered.append('rect').attr('class', 'out').attr('width', CELL).attr('height', CELL).attr('rx', 4)
          .attr('fill', 'none').attr('stroke', '#0e7c86').attr('stroke-width', 1.6)
          .attr('pointer-events', 'none');
        entered.append('title');

        var all = sel.merge(entered);
        all.select('.bg').attr('fill', function (d) { return diverge(valueOf(id, d) / lim[id]); });
        all.select('.n').text(function (d) { return textOf(id, d); })
          .attr('fill', function (d) { return ink(valueOf(id, d) / lim[id]); });
        all.select('.out').attr('display', function (d) { return d.outlier ? null : 'none'; });
        all.select('title').text(function (d) {
          return 't' + (d.r + 1) + ' c' + (d.c + 1) + ' ' + panel.spec.title + ' ' + textOf(id, d);
        });

        var ov = panel.boxes.selectAll('rect').data(parts, function (d) { return d.label + d.x + '-' + d.y; });
        ov.exit().remove();
        ov.enter().append('rect')
          .attr('fill', 'none').attr('stroke', '#0b4a7a').attr('stroke-width', 1.2)
          .attr('stroke-dasharray', '4 3').attr('rx', 3)
          .attr('x', function (d) { return LX + d.x * (CELL + GAP) - 2; })
          .attr('y', function (d) { return head + d.y * (CELL + GAP) - 2; })
          .attr('width', function (d) { return d.w * (CELL + GAP) - GAP + 4; })
          .attr('height', function (d) { return d.h * (CELL + GAP) - GAP + 4; });

        var lo, hi;
        if (id === 'q') { lo = codeText(-L); hi = codeText(L); }
        else if (id === 'diff') { lo = sign(-errLim, 2); hi = sign(errLim, 2); }
        else { lo = fmt(-absW, 2); hi = fmt(absW, 2); }
        panel.leftLab.text(lo);
        panel.rightLab.text(hi);
      });

      var sum = d3.sum(errs, function (d) { return d.err * d.err; });
      var rmse = Math.sqrt(sum / errs.length);
      var maxErr = d3.max(errs, function (d) { return d.abs; });
      if (live) {
        live.querySelector('[data-l="scale"]').textContent = String(parts.length);
        countTo(live.querySelector('[data-l="max"]'), maxErr, 4);
        countTo(live.querySelector('[data-l="rmse"]'), rmse, 4);
        live.querySelector('[data-l="zero"]').textContent = zero + ' / 64';
      }
      if (meta) {
        var mName = { tensor: 'per-tensor', token: 'per-token', channel: 'per-channel', group: 'per-group' }[state.mode];
        var mScope = {
          tensor: '整个张量共用 1 个 scale',
          token: '每个 token 一个 scale',
          channel: '每个 channel 一个 scale',
          group: '每 2×2 一个 scale'
        }[state.mode];
        meta.textContent = mName + ' · ' + mScope + ' · 共 ' + parts.length +
          ' 个。青框是离群值。原始值这张图不随粒度变化；另外三张会变。';
      }
    }

    bindSeg(root, 'data-qv-bits', function (v) { state.bits = parseInt(v, 10); render(); });
    bindSeg(root, 'data-qv-mode', function (v) { state.mode = v; render(); });
    render();
  }

  /* ------------------------------------------------------------------------
     4. axis：对称 vs 非对称，码点分配与 zero-point
     ---------------------------------------------------------------------- */
  function axis(root) {
    var host = root.querySelector('[data-qv-canvas]');
    var live = root.querySelector('[data-qv-live]');
    var meta = root.querySelector('[data-qv-meta]');
    if (!host) return;

    var MAXV = 6, W = 560, H = 350, X0 = 64, X1 = 516;
    var mode = 'sym';
    var x = d3.scaleLinear().domain([0, MAXV]).range([X0, X1]);
    var svg = svgIn(host, W, H, '对称与非对称量化的码点分配对比');

    /* 单边分布的直方图 */
    var rand = makeRand(3311);
    var vals = d3.range(260).map(function () { return MAXV * Math.pow(rand(), 2.2); });
    var bins = d3.bin().domain([0, MAXV]).thresholds(d3.range(0, MAXV + 0.001, MAXV / 24))(vals);
    var hmax = d3.max(bins, function (b) { return b.length; });
    var bw = (X1 - X0) / bins.length;
    svg.append('text').attr('x', X0).attr('y', 28).attr('font-size', 10.5)
      .attr('fill', '#6b7889').text('激活分布（单边，集中在 0 附近）');
    bins.forEach(function (b, i) {
      var h = 74 * b.length / hmax;
      svg.append('rect')
        .attr('x', X0 + i * bw + 1).attr('y', 110 - h)
        .attr('width', Math.max(1, bw - 2)).attr('height', h).attr('rx', 2)
        .attr('fill', '#cfe0ee');
    });

    /* 数值轴 */
    svg.append('line').attr('x1', X0).attr('x2', X1).attr('y1', 140).attr('y2', 140)
      .attr('stroke', '#d0d5dd');
    d3.range(0, 7).forEach(function (v) {
      svg.append('line').attr('x1', x(v)).attr('x2', x(v)).attr('y1', 136).attr('y2', 146)
        .attr('stroke', '#98a2b3');
      svg.append('text').attr('x', x(v)).attr('y', 160).attr('text-anchor', 'middle')
        .attr('font-size', 10).attr('fill', '#98a2b3').text(v);
    });
    svg.append('text').attr('x', X0 - 8).attr('y', 144).attr('text-anchor', 'end')
      .attr('font-size', 10).attr('fill', '#6b7889').text('值');

    /* 码点条 */
    svg.append('text').attr('x', X0).attr('y', 186).attr('font-size', 10)
      .attr('fill', '#6b7889').text('INT8 码点');
    svg.append('rect').attr('x', X0).attr('y', 194).attr('width', X1 - X0).attr('height', 24)
      .attr('rx', 4).attr('fill', '#f4f6f9');
    var unused = svg.append('rect').attr('x', X0).attr('y', 194).attr('height', 24)
      .attr('rx', 4).attr('fill', '#fde8e6');
    var used = svg.append('rect').attr('y', 194).attr('height', 24)
      .attr('rx', 4).attr('fill', '#0b4a7a');
    var unusedLabel = svg.append('text').attr('x', X0 + (X1 - X0) / 4).attr('y', 210)
      .attr('text-anchor', 'middle').attr('font-size', 10).attr('fill', '#b42318')
      .text('负半轴码点未使用');
    var zpLine = svg.append('line').attr('y1', 190).attr('y2', 224)
      .attr('stroke', '#0e7c86').attr('stroke-width', 1.4);
    var zpText = svg.append('text').attr('y', 238).attr('text-anchor', 'middle')
      .attr('font-size', 10).attr('fill', '#0e7c86');

    /* 样例表 */
    var tblY = 264;
    var cols = [X0, 190, 300, 420];
    ['原始值', '整数码', '还原值', '误差'].forEach(function (t, i) {
      svg.append('text').attr('x', cols[i]).attr('y', tblY).attr('font-size', 10)
        .attr('fill', '#98a2b3').text(t);
    });
    var sampleVals = [0.35, 1.35, 4.20];
    var tableRows = sampleVals.map(function (v, i) {
      var y0 = tblY + 22 + i * 22;
      var tds = cols.map(function (cx) {
        return svg.append('text').attr('x', cx).attr('y', y0)
          .attr('font-size', 11).attr('font-family', 'monospace').attr('fill', '#344054');
      });
      return { v: v, tds: tds };
    });

    function conf() {
      if (mode === 'sym') {
        var s = MAXV / 127;
        return { scale: s, zp: 0, used: 128, err: s / 2, code: function (v) { return Math.round(v / s); }, deq: function (c) { return c * s; } };
      }
      var s2 = MAXV / 255;
      return { scale: s2, zp: -128, used: 256, err: s2 / 2, code: function (v) { return Math.round(v / s2) - 128; }, deq: function (c) { return (c + 128) * s2; } };
    }

    function render() {
      var c = conf();
      var startCode = mode === 'sym' ? 128 : 0;
      var usedX = X0 + (startCode / 256) * (X1 - X0);
      var usedW = (c.used / 256) * (X1 - X0);

      used.transition().duration(420).attr('x', usedX).attr('width', usedW);
      unused.transition().duration(420).attr('x', X0).attr('width', X1 - X0 - usedW);
      unusedLabel.transition().duration(300).attr('opacity', mode === 'sym' ? 1 : 0);
      var zpX = X0 + ((c.zp + 128) / 256) * (X1 - X0);
      zpLine.transition().duration(420).attr('x1', zpX).attr('x2', zpX);
      zpText.attr('text-anchor', mode === 'sym' ? 'middle' : 'start');
      zpText.transition().duration(420).attr('x', zpX).text('zero-point = ' + c.zp);

      tableRows.forEach(function (r) {
        var code = c.code(r.v);
        r.tds[0].text(fmt(r.v, 4));
        r.tds[1].text(String(code));
        r.tds[2].text(fmt(c.deq(code), 4));
        r.tds[3].text(sign(c.deq(code) - r.v, 4)).attr('fill', '#b42318');
      });

      if (live) {
        live.querySelector('[data-l="scale"]').textContent = c.scale.toFixed(5);
        live.querySelector('[data-l="codes"]').textContent = String(c.used);
        live.querySelector('[data-l="zp"]').textContent = String(c.zp);
        countTo(live.querySelector('[data-l="err"]'), c.err, 4);
      }
      if (meta) {
        meta.textContent = mode === 'sym'
          ? '对称：零点固定为 0，负半轴 128 个码点留给不存在的负值'
          : '非对称：有符号 INT8 的 zero-point = −128，256 个码点覆盖 [0, 6]';
      }
    }

    bindSeg(root, 'data-qv-sym', function (v) { mode = v; render(); });
    render();
  }

  global.QViz = { stage: stage, rows: rows, matrix: matrix, axis: axis };

  document.addEventListener('DOMContentLoaded', function () {
    var roots = document.querySelectorAll('[data-viz]');
    Array.prototype.forEach.call(roots, function (root) {
      var kind = root.getAttribute('data-viz');
      if (kind === 'staircase') stage(root);
      else if (kind === 'rows') rows(root);
      else if (kind === 'matrix') matrix(root);
      else if (kind === 'axis') axis(root);
    });
  });
})(window);
