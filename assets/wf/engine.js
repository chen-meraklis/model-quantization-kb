/* ==========================================================================
   Webfront 站点引擎 · 运行时
   目标：把「图表 / 动效」从每页手写 canvas 降级成一段声明式 HTML。

   用法（在 <head> 里 defer 引入，随后任意位置声明即可）：
     <script src="assets/wf/engine.js?v=2" defer></script>

     <figure class="wf-figure">
       <div class="wf-figure-head"><b>标题</b><small>副标题</small></div>
       <div class="wf-chart" data-wf-chart="bar">
         <script type="application/json">
           {"categories":["W8A8","W4A8"],"series":[{"name":"精度","values":[98.2,96.4]}],"unit":"%"}
         </script>
       </div>
       <div class="wf-legend"></div>
     </figure>

   支持的 type：bar（含 stacked）/ line / area / heat / donut。
   所有颜色、字号、时长都来自 engine.css 的变量，不在这里写死。
   ========================================================================== */
(function () {
  'use strict';

  var SVGNS = 'http://www.w3.org/2000/svg';
  var PALETTE = ['var(--wf-c1)', 'var(--wf-c2)', 'var(--wf-c3)', 'var(--wf-c4)', 'var(--wf-c5)', 'var(--wf-c6)'];
  var reduced = false;
  try {
    reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  } catch {
    reduced = false;
  }

  /* ---------------- 小工具 ---------------- */
  function svgEl(tag, attrs) {
    var node = document.createElementNS(SVGNS, tag);
    if (attrs) {
      for (var key in attrs) {
        if (Object.prototype.hasOwnProperty.call(attrs, key) && attrs[key] !== null && attrs[key] !== undefined) {
          node.setAttribute(key, String(attrs[key]));
        }
      }
    }
    return node;
  }

  function clear(node) {
    while (node.firstChild) node.removeChild(node.firstChild);
  }

  function clamp(value, min, max) {
    return value < min ? min : value > max ? max : value;
  }

  function easeOutCubic(t) {
    return 1 - Math.pow(1 - t, 3);
  }

  function tween(duration, onFrame, onDone) {
    if (reduced || !duration) {
      onFrame(1);
      if (onDone) onDone();
      return;
    }
    var start = performance.now();
    function step(now) {
      var t = clamp((now - start) / duration, 0, 1);
      onFrame(easeOutCubic(t));
      if (t < 1) requestAnimationFrame(step);
      else if (onDone) onDone();
    }
    requestAnimationFrame(step);
  }

  function niceMax(value) {
    if (!(value > 0)) return 1;
    var exp = Math.pow(10, Math.floor(Math.log10(value)));
    var f = value / exp;
    var n = f <= 1 ? 1 : f <= 2 ? 2 : f <= 2.5 ? 2.5 : f <= 5 ? 5 : 10;
    return n * exp;
  }

  function fmt(value) {
    var abs = Math.abs(value);
    if (abs >= 10000) return (value / 1000).toFixed(0) + 'k';
    if (abs >= 1000) return (value / 1000).toFixed(1).replace(/\.0$/, '') + 'k';
    if (Number.isInteger(value)) return String(value);
    return String(Math.round(value * 100) / 100);
  }

  function shorten(text, max) {
    text = String(text);
    return text.length > max ? text.slice(0, max - 1) + '…' : text;
  }

  function seriesColor(index) {
    return PALETTE[index % PALETTE.length];
  }

  function defaultHeight(type, width) {
    if (type === 'heat') return 260;
    if (type === 'donut') return 230;
    return width < 520 ? 220 : 280;
  }

  /* ---------------- 图表 ---------------- */
  var CHART_KINDS = { bar: '柱状图', line: '折线图', area: '面积图', heat: '热力图', donut: '环形图' };

  function chartLabel(host, spec, type) {
    if (spec.title) return spec.title;
    var kind = CHART_KINDS[type] || '图表';
    var fig = host.closest ? host.closest('.wf-figure') : null;
    var head = fig && fig.querySelector('.wf-figure-head b');
    var title = head && head.textContent.trim();
    if (title) return title + '（' + kind + '）';
    var series = (spec.series || []).map(function (s) { return s.name; }).filter(Boolean);
    var items = (spec.items || []).map(function (it) { return it.label; }).filter(Boolean);
    var cats = spec.categories || spec.rows || spec.cols || [];
    var parts = [];
    if (series.length) parts.push('系列：' + series.join('、'));
    if (items.length) parts.push('构成：' + items.join('、'));
    if (cats.length) parts.push('分类：' + cats.slice(0, 8).join('、') + (cats.length > 8 ? ' 等' : ''));
    if (spec.unit) parts.push('单位' + String(spec.unit).trim());
    return parts.length ? kind + '，' + parts.join('；') : kind;
  }

  function makeChart(host, spec) {
    if (!host || !spec) return null;
    host.__wfSpec = spec;
    host.classList.add('wf-chart');
    var type = spec.type || host.getAttribute('data-wf-chart') || 'bar';
    var svg = svgEl('svg', { role: 'img', 'aria-label': chartLabel(host, spec, type) });
    var tip = document.createElement('div');
    tip.className = 'wf-tip';
    host.appendChild(svg);
    host.appendChild(tip);

    var state = { t: reduced ? 1 : 0 };

    function measure() {
      var width = Math.max(240, host.clientWidth || 720);
      var height = spec.height || defaultHeight(type, width);
      svg.setAttribute('viewBox', '0 0 ' + width + ' ' + height);
      svg.style.height = height + 'px';
      return { width: width, height: height };
    }

    function setTip(html) {
      if (!html) {
        tip.classList.remove('is-on');
        return;
      }
      tip.innerHTML = html;
      tip.classList.add('is-on');
    }

    function placeTip(x, y) {
      var pad = 10;
      tip.style.left = clamp(x, pad, host.clientWidth - pad) + 'px';
      tip.style.top = Math.max(tip.offsetHeight + pad, y) + 'px';
    }

    function tooltipRows(category, index) {
      var rows = ['<b>' + String(category) + '</b>'];
      (spec.series || []).forEach(function (s, si) {
        var v = s.values[index];
        if (v === undefined || v === null) return;
        rows.push(
          '<div class="row"><span><u style="background:' + seriesColor(si) + '"></u>' +
            String(s.name || '系列 ' + (si + 1)) + '</span><span>' + fmt(v) + (spec.unit || '') + '</span></div>',
        );
      });
      return rows.join('');
    }

    function drawCartesian(width, height) {
      var categories = spec.categories || [];
      var series = spec.series || [];
      var stacked = !!spec.stacked;
      var pad = { top: spec.labels ? 26 : 16, right: 14, bottom: 34, left: spec.leftPad || 44 };
      var plotW = Math.max(20, width - pad.left - pad.right);
      var plotH = Math.max(20, height - pad.top - pad.bottom);
      var n = Math.max(1, categories.length);
      var band = plotW / n;

      var maxValue = 0;
      series.forEach(function (s) {
        var acc = 0;
        (s.values || []).forEach(function (v) {
          maxValue = Math.max(maxValue, stacked ? (acc += Math.abs(v)) : Math.abs(v));
        });
      });
      var yMax = niceMax(maxValue || 1);
      var baseline = pad.top + plotH;
      function y(value) {
        return baseline - (value / yMax) * plotH;
      }

      var root = svgEl('g', { class: 'wf-axis' });
      var ticks = 4;
      for (var i = 0; i <= ticks; i++) {
        var value = (yMax / ticks) * i;
        var ty = y(value);
        root.appendChild(svgEl('line', {
          class: i === 0 ? 'wf-base-line' : 'wf-grid-line',
          x1: pad.left, x2: pad.left + plotW, y1: ty, y2: ty,
        }));
        var label = svgEl('text', { x: pad.left - 8, y: ty + 4, 'text-anchor': 'end' });
        label.textContent = fmt(value);
        root.appendChild(label);
      }

      var maxLabels = Math.max(2, Math.floor(plotW / 48));
      var skip = Math.ceil(n / maxLabels);
      categories.forEach(function (category, i) {
        if (i % skip !== 0 && i !== n - 1) return;
        var label = svgEl('text', {
          x: pad.left + band * i + band / 2,
          y: baseline + 18,
          'text-anchor': 'middle',
        });
        label.textContent = shorten(category, Math.max(3, Math.floor(band / 9)));
        root.appendChild(label);
      });
      svg.appendChild(root);

      if (type === 'bar') {
        var groups = stacked ? 1 : Math.max(1, series.length);
        var gap = 3;
        var barWidth = Math.max(4, Math.min(46, (band * 0.7 - gap * (groups - 1)) / groups));
        categories.forEach(function (category, i) {
          var groupWidth = barWidth * groups + gap * (groups - 1);
          var startX = pad.left + band * i + (band - groupWidth) / 2;
          if (stacked) {
            var acc = 0;
            series.forEach(function (s, si) {
              var v = (s.values[i] || 0) * state.t;
              var top = y(acc + v);
              var bottom = y(acc);
              if (bottom - top > 0.4) {
                root.appendChild(svgEl('rect', {
                  x: startX, y: top, width: barWidth, height: Math.max(1, bottom - top),
                  rx: 3, fill: seriesColor(si),
                }));
              }
              acc += v;
            });
          } else {
            series.forEach(function (s, si) {
              var v = (s.values[i] || 0) * state.t;
              var x = startX + si * (barWidth + gap);
              var top = y(Math.max(0, v));
              if (baseline - top > 0.4) {
                root.appendChild(svgEl('rect', {
                  x: x, y: top, width: barWidth, height: Math.max(1, baseline - top),
                  rx: 3, fill: seriesColor(si),
                }));
              }
              if (spec.labels && barWidth > 26 && band > 54) {
                var text = svgEl('text', {
                  x: x + barWidth / 2, y: top - 6, 'text-anchor': 'middle', class: 'wf-value-label',
                });
                text.textContent = fmt(s.values[i]) + (spec.unit || '');
                root.appendChild(text);
              }
            });
          }
        });
      } else {
        series.forEach(function (s, si) {
          var points = (s.values || []).map(function (v, i) {
            return [pad.left + band * i + band / 2, y(Math.max(0, v) * state.t)];
          });
          if (!points.length) return;
          var d = 'M' + points.map(function (p) { return p[0].toFixed(1) + ' ' + p[1].toFixed(1); }).join('L');
          if (type === 'area') {
            var area = d +
              'L' + points[points.length - 1][0].toFixed(1) + ' ' + baseline +
              'L' + points[0][0].toFixed(1) + ' ' + baseline + 'Z';
            root.appendChild(svgEl('path', {
              d: area, fill: seriesColor(si), 'fill-opacity': 0.14, stroke: 'none',
            }));
          }
          root.appendChild(svgEl('path', {
            d: d, fill: 'none', stroke: seriesColor(si), 'stroke-width': 2.2,
            'stroke-linejoin': 'round', 'stroke-linecap': 'round',
          }));
          if (spec.dots !== false && band > 22) {
            points.forEach(function (p) {
              root.appendChild(svgEl('circle', {
                cx: p[0], cy: p[1], r: 3, fill: 'var(--card)', stroke: seriesColor(si), 'stroke-width': 2,
              }));
            });
          }
        });
      }

      if (!reduced && spec.hover !== false) {
        var hit = svgEl('rect', {
          x: pad.left, y: pad.top, width: plotW, height: plotH, fill: 'transparent',
        });
        hit.addEventListener('pointermove', function (event) {
          var rect = svg.getBoundingClientRect();
          var scale = width / rect.width;
          var localX = (event.clientX - rect.left) * scale;
          var index = clamp(Math.floor((localX - pad.left) / band), 0, n - 1);
          setTip(tooltipRows(categories[index], index));
          placeTip(
            ((pad.left + band * index + band / 2) / scale) + rect.left - host.getBoundingClientRect().left,
            (event.clientY - host.getBoundingClientRect().top) - 4,
          );
        });
        hit.addEventListener('pointerleave', function () { setTip(null); });
        svg.appendChild(hit);
      }
    }

    function drawHeat(width, height) {
      var rows = spec.rows || [];
      var cols = spec.cols || [];
      var values = spec.values || [];
      var pad = { top: 10, right: 10, bottom: 30, left: spec.leftPad || 66 };
      var plotW = Math.max(20, width - pad.left - pad.right);
      var plotH = Math.max(20, height - pad.top - pad.bottom);
      var cellW = plotW / Math.max(1, cols.length);
      var cellH = plotH / Math.max(1, rows.length);
      var flat = [];
      values.forEach(function (row) { row.forEach(function (v) { if (typeof v === 'number') flat.push(v); }); });
      var min = Math.min.apply(null, flat.concat([0]));
      var max = Math.max.apply(null, flat.concat([1]));
      var span = max - min || 1;

      var g = svgEl('g', { class: 'wf-axis' });
      cols.forEach(function (col, i) {
        var label = svgEl('text', {
          x: pad.left + cellW * i + cellW / 2, y: 16, 'text-anchor': 'middle',
        });
        label.textContent = shorten(col, Math.max(3, Math.floor(cellW / 9)));
        g.appendChild(label);
      });
      rows.forEach(function (row, r) {
        var label = svgEl('text', {
          x: pad.left - 8, y: pad.top + cellH * r + cellH / 2 + 4, 'text-anchor': 'end',
        });
        label.textContent = shorten(row, 10);
        g.appendChild(label);
        cols.forEach(function (col, c) {
          var value = (values[r] || [])[c];
          if (typeof value !== 'number') return;
          var ratio = (value - min) / span;
          g.appendChild(svgEl('rect', {
            x: pad.left + cellW * c + 1.5,
            y: pad.top + cellH * r + 1.5,
            width: Math.max(1, cellW - 3),
            height: Math.max(1, cellH - 3) * state.t,
            rx: 4,
            fill: 'var(--brand)',
            'fill-opacity': (0.08 + 0.82 * ratio).toFixed(3),
          }));
          if (cellW > 40 && cellH > 20) {
            var text = svgEl('text', {
              x: pad.left + cellW * c + cellW / 2,
              y: pad.top + cellH * r + cellH / 2 + 4,
              'text-anchor': 'middle',
              fill: ratio > 0.55 ? '#fff' : 'var(--ink-2)',
              'font-size': 11,
            });
            text.textContent = fmt(value);
            g.appendChild(text);
          }
        });
      });
      svg.appendChild(g);
    }

    function drawDonut(width, height) {
      var items = spec.items || [];
      var total = items.reduce(function (a, item) { return a + Math.max(0, item.value); }, 0) || 1;
      var cx = width * 0.32;
      var cy = height / 2 + 2;
      var radius = Math.min(width * 0.28, height / 2 - 12);
      var inner = radius * 0.62;
      var g = svgEl('g');
      var angle = -Math.PI / 2;

      items.forEach(function (item, i) {
        var sweep = (Math.max(0, item.value) / total) * Math.PI * 2 * state.t;
        var a0 = angle + 0.012;
        var a1 = angle + sweep - 0.012;
        angle += sweep;
        if (a1 <= a0) return;
        var large = a1 - a0 > Math.PI ? 1 : 0;
        var p = [
          [cx + radius * Math.cos(a0), cy + radius * Math.sin(a0)],
          [cx + radius * Math.cos(a1), cy + radius * Math.sin(a1)],
          [cx + inner * Math.cos(a1), cy + inner * Math.sin(a1)],
          [cx + inner * Math.cos(a0), cy + inner * Math.sin(a0)],
        ];
        var d = 'M' + p[0][0].toFixed(1) + ' ' + p[0][1].toFixed(1) +
          'A' + radius + ' ' + radius + ' 0 ' + large + ' 1 ' + p[1][0].toFixed(1) + ' ' + p[1][1].toFixed(1) +
          'L' + p[2][0].toFixed(1) + ' ' + p[2][1].toFixed(1) +
          'A' + inner + ' ' + inner + ' 0 ' + large + ' 0 ' + p[3][0].toFixed(1) + ' ' + p[3][1].toFixed(1) + 'Z';
        g.appendChild(svgEl('path', { d: d, fill: seriesColor(i) }));
      });

      if (spec.center) {
        var value = svgEl('text', {
          x: cx, y: cy + 2, 'text-anchor': 'middle', 'font-size': 22, 'font-weight': 700, fill: 'var(--ink)',
        });
        value.textContent = spec.center.value;
        g.appendChild(value);
        var note = svgEl('text', {
          x: cx, y: cy + 20, 'text-anchor': 'middle', 'font-size': 11, fill: 'var(--ink-4)',
        });
        note.textContent = spec.center.label || '';
        g.appendChild(note);
      }

      var listX = width * 0.62;
      var lineY = Math.max(20, cy - (items.length * 22) / 2);
      items.forEach(function (item, i) {
        g.appendChild(svgEl('rect', { x: listX, y: lineY - 9, width: 9, height: 9, rx: 3, fill: seriesColor(i) }));
        var name = svgEl('text', { x: listX + 14, y: lineY, fill: 'var(--ink-3)', 'font-size': 11.5 });
        name.textContent = shorten(item.label, 12);
        g.appendChild(name);
        var amount = svgEl('text', {
          x: width - 14, y: lineY, 'text-anchor': 'end', fill: 'var(--ink)', 'font-size': 11.5, 'font-weight': 600,
        });
        amount.textContent = fmt(item.value) + (spec.unit || '');
        g.appendChild(amount);
        lineY += 22;
      });
      svg.appendChild(g);
    }

    function render() {
      var size = measure();
      clear(svg);
      if (type === 'heat') drawHeat(size.width, size.height);
      else if (type === 'donut') drawDonut(size.width, size.height);
      else drawCartesian(size.width, size.height);
    }

    function play() {
      state.t = reduced ? 1 : 0;
      render();
      tween(760, function (t) {
        state.t = t;
        render();
      });
    }

    var pending = null;
    var observer = null;
    if (typeof ResizeObserver === 'function') {
      observer = new ResizeObserver(function () {
        if (pending) clearTimeout(pending);
        pending = setTimeout(render, 90);
      });
      observer.observe(host);
    }
    host.__wfRedraw = render;

    if (reduced) {
      state.t = 1;
      render();
    } else if ('IntersectionObserver' in window) {
      state.t = 0;
      render();
      var io = new IntersectionObserver(function (entries) {
        entries.forEach(function (entry) {
          if (!entry.isIntersecting) return;
          io.disconnect();
          play();
        });
      }, { threshold: 0.25 });
      io.observe(host);
    } else {
      play();
    }

    return { render: render, spec: spec };
  }

  function readSpec(host) {
    var script = host.querySelector('script[type="application/json"]');
    var raw = script ? script.textContent : host.getAttribute('data-spec');
    if (!raw) return null;
    try {
      var value = JSON.parse(raw);
      return value;
    } catch (error) {
      host.innerHTML = '<div class="wf-note is-warn">图表配置不是合法 JSON：' + String(error.message) + '</div>';
      return null;
    }
  }

  /* ---------------- 动效 ---------------- */
  function initReveal(root) {
    var nodes = [].slice.call(root.querySelectorAll('[data-wf-reveal]'));
    if (!nodes.length) return;
    if (reduced || !('IntersectionObserver' in window)) {
      nodes.forEach(function (node) { node.classList.add('is-in'); });
      return;
    }
    nodes.forEach(function (node) {
      var siblings = node.parentElement ? [].slice.call(node.parentElement.children) : [];
      var index = Math.max(0, siblings.indexOf(node));
      node.style.transitionDelay = Math.min(index, 5) * 55 + 'ms';
    });
    var io = new IntersectionObserver(function (entries) {
      entries.forEach(function (entry) {
        if (!entry.isIntersecting) return;
        var node = entry.target;
        node.classList.add('is-in');
        io.unobserve(node);
        setTimeout(function () { node.style.transitionDelay = ''; }, 900);
      });
    }, { rootMargin: '0px 0px -6% 0px', threshold: 0.06 });
    nodes.forEach(function (node) { io.observe(node); });
  }

  function initCounters(root) {
    var nodes = [].slice.call(root.querySelectorAll('[data-wf-count]'));
    if (!nodes.length) return;
    nodes.forEach(function (node) {
      var target = parseFloat(node.getAttribute('data-wf-count'));
      if (!isFinite(target)) return;
      var decimals = parseInt(node.getAttribute('data-decimals') || '0', 10);
      var prefix = node.getAttribute('data-prefix') || '';
      var suffix = node.getAttribute('data-suffix') || '';
      var write = function (value) {
        node.textContent = prefix + value.toFixed(decimals) + suffix;
      };
      if (reduced) {
        write(target);
        return;
      }
      write(0);
      var run = function () {
        tween(900, function (t) { write(target * t); });
      };
      if (!('IntersectionObserver' in window)) {
        run();
        return;
      }
      var io = new IntersectionObserver(function (entries) {
        entries.forEach(function (entry) {
          if (!entry.isIntersecting) return;
          io.disconnect();
          run();
        });
      }, { threshold: 0.4 });
      io.observe(node);
    });
  }

  function initSteps(root) {
    var containers = [].slice.call(root.querySelectorAll('[data-wf-steps]'));
    containers.forEach(function (container) {
      var steps = [].slice.call(container.querySelectorAll('[data-wf-step]'));
      if (!steps.length || !('IntersectionObserver' in window)) return;
      var io = new IntersectionObserver(function (entries) {
        entries.forEach(function (entry) {
          if (!entry.isIntersecting) return;
          var index = steps.indexOf(entry.target);
          steps.forEach(function (step, i) { step.classList.toggle('is-active', i === index); });
          container.setAttribute('data-wf-active', String(index));
          container.dispatchEvent(new CustomEvent('wf:step', { detail: { index: index, step: entry.target }, bubbles: true }));
        });
      }, { rootMargin: '-45% 0px -45% 0px', threshold: 0 });
      steps.forEach(function (step) { io.observe(step); });
    });
  }

  function initTabs(root) {
    var groups = [].slice.call(root.querySelectorAll('[data-wf-tabs]'));
    groups.forEach(function (group) {
      var buttons = [].slice.call(group.querySelectorAll('[data-wf-tab]'));
      var panels = [].slice.call(group.querySelectorAll('[data-wf-panel]'));
      function select(name) {
        buttons.forEach(function (button) {
          button.setAttribute('aria-selected', String(button.getAttribute('data-wf-tab') === name));
        });
        panels.forEach(function (panel) {
          panel.hidden = panel.getAttribute('data-wf-panel') !== name;
        });
      }
      buttons.forEach(function (button) {
        button.setAttribute('role', 'tab');
        button.addEventListener('click', function () { select(button.getAttribute('data-wf-tab')); });
      });
      if (buttons[0]) select(buttons[0].getAttribute('data-wf-tab'));
    });
  }

  function initCharts(root) {
    var hosts = [].slice.call(root.querySelectorAll('[data-wf-chart]'));
    hosts.forEach(function (host) {
      if (host.__wfSpec) return;
      var spec = readSpec(host);
      if (!spec) return;
      spec.type = spec.type || host.getAttribute('data-wf-chart') || 'bar';
      makeChart(host, spec);
      if (spec.legend !== false) renderLegend(host, spec);
    });
  }

  function renderLegend(host, spec) {
    var figure = host.closest('.wf-figure');
    var legend = figure ? figure.querySelector('.wf-legend') : null;
    if (!legend) return;
    var items = [];
    if (spec.type === 'donut') {
      items = (spec.items || []).map(function (item, i) {
        return [seriesColor(i), item.label];
      });
    } else {
      items = (spec.series || []).map(function (s, i) {
        return [seriesColor(i), s.name || '系列 ' + (i + 1)];
      });
    }
    if (items.length < 2 && spec.type !== 'donut') {
      legend.innerHTML = '';
      return;
    }
    legend.innerHTML = items.map(function (item) {
      return '<span><i style="background:' + item[0] + '"></i>' + String(item[1]) + '</span>';
    }).join('');
  }

  /* ---------------- 启动 ---------------- */
  var started = false;

  function start() {
    if (started) return;
    started = true;
    document.documentElement.classList.add('wf-js');
    initTabs(document);
    initReveal(document);
    initCounters(document);
    initSteps(document);
    initCharts(document);
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', start, { once: true });
  } else {
    start();
  }

  var resizeTimer = null;
  window.addEventListener('resize', function () {
    if (resizeTimer) clearTimeout(resizeTimer);
    resizeTimer = setTimeout(function () {
      [].slice.call(document.querySelectorAll('[data-wf-chart]')).forEach(function (host) {
        if (host.__wfRedraw) host.__wfRedraw();
      });
    }, 140);
  });

  window.WF = {
    version: '1.0.0',
    chart: makeChart,
    refresh: function (scope) {
      var root = scope || document;
      initCharts(root);
      initReveal(root);
      initCounters(root);
    },
    palette: PALETTE,
    format: fmt,
  };
})();
