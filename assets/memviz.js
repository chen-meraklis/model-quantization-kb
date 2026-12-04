/* 可复用显存横条：权重、激活、KV 三段分开。
   权重体积只随权重位宽变；激活位宽不进入权重。 */
(function () {
  'use strict';

  var NS = 'http://www.w3.org/2000/svg';
  var MODELS = {
    qwen7b: { label: '7B 级', L: 28, H: 4, d: 128, hidden: 3584, weights: 14, note: '28 层 · 4 KV 头' },
    qwen32b: { label: '32B 级', L: 64, H: 8, d: 128, hidden: 5120, weights: 64, note: '64 层 · 8 KV 头' },
    llama70b: { label: '70B 级', L: 80, H: 8, d: 128, hidden: 8192, weights: 140, note: '80 层 · 8 KV 头' }
  };
  var BIT_BYTES = [2, 1, 0.5];
  var BIT_NAME = { 2: 'FP16', 1: 'INT8', 0.5: 'INT4' };
  var GAP = 3;

  function svgEl(tag, attrs, text) {
    var n = document.createElementNS(NS, tag);
    if (attrs) Object.keys(attrs).forEach(function (k) { n.setAttribute(k, attrs[k]); });
    if (text != null) n.textContent = text;
    return n;
  }

  function fmtS(S) {
    return S >= 1024 ? Math.round(S / 1024) + 'K' : String(S);
  }

  function gbText(v) {
    var s;
    if (v >= 10) s = v.toFixed(1);
    else if (v >= 1) s = v.toFixed(2);
    else s = v.toFixed(3);
    return s.replace(/(\.\d*?)0+$/, '$1').replace(/\.$/, '');
  }

  function bitName(bytes) { return BIT_NAME[bytes] || String(bytes); }

  function textWidth(node) {
    try { return node.getComputedTextLength(); } catch (e) { return 0; }
  }

  function create(root, options) {
    if (!root) return null;
    options = options || {};
    var host = root.querySelector('[data-mem-chart]');
    var sub = root.querySelector('[data-mem-sub]');
    var sInput = root.querySelector('[data-mem-s]');
    var sOut = root.querySelector('[data-mem-s-out]');
    var bInput = root.querySelector('[data-mem-batch]');
    var bOut = root.querySelector('[data-mem-batch-out]');
    if (!host) return null;

    var state = {
      model: 'qwen32b',
      S: 32768,
      batch: 1,
      w: 1,
      a: 1,
      kv: 2
    };
    if (options.initialState) {
      Object.keys(options.initialState).forEach(function (k) { state[k] = options.initialState[k]; });
    }

    function weightGB(m, bytes) { return m.weights * (bytes / 2); }
    function actGB(m, bytes) { return state.batch * state.S * m.hidden * bytes / 1e9; }
    function kvGB(m, bytes) { return 2 * m.L * m.H * m.d * state.S * state.batch * bytes / 1e9; }

    function pack(m, wB, aB, kB) {
      var w = weightGB(m, wB);
      var a = actGB(m, aB);
      var k = kvGB(m, kB);
      return { w: w, a: a, k: k, total: w + a + k };
    }

    function draw() {
      var m = MODELS[state.model] || MODELS.qwen32b;
      var base = pack(m, 2, 2, 2);
      var cur = pack(m, state.w, state.a, state.kv);
      var saved = base.total - cur.total;
      var peak = Math.max(base.total, cur.total, 1);
      var X0 = 132;
      var X1 = 980;
      var axisW = X1 - X0;
      var pxPerGB = (axisW * 0.82 - GAP * 2) / peak;
      var top = 32;
      var rowH = 70;
      var n = 2;
      var W = 1060;
      var H = top + n * rowH + 28;

      host.innerHTML = '';
      var svg = svgEl('svg', {
        viewBox: '0 0 ' + W + ' ' + H,
        role: 'img',
        'aria-label': 'FP16 参照与当前设置的简化存储横条。权重、一份中间激活、KV 三段分开。当前权重 ' +
          gbText(cur.w) + ' GB，激活 ' + gbText(cur.a) + ' GB，KV ' + gbText(cur.k) + ' GB'
      });
      host.appendChild(svg);

      function xOf(gb) { return X0 + gb * pxPerGB; }

      var domain = axisW / pxPerGB;
      var step = domain > 200 ? 50 : domain > 80 ? 20 : domain > 40 ? 10 : domain > 16 ? 5 : domain > 8 ? 2 : 1;
      var g;
      for (g = 0; g <= domain + 1e-6; g += step) {
        var gx = xOf(g);
        if (gx > X1 + 1) break;
        svg.appendChild(svgEl('line', {
          x1: gx, x2: gx, y1: 26, y2: top + n * rowH - 10, stroke: '#eef1f5'
        }));
        svg.appendChild(svgEl('text', {
          x: gx, y: 16, 'text-anchor': 'middle', 'font-size': 10.5, fill: '#98a2b3'
        }, g === 0 ? '0' : gbText(g)));
      }
      svg.appendChild(svgEl('text', {
        x: X1, y: 16, 'text-anchor': 'end', 'font-size': 10.5, fill: '#98a2b3'
      }, 'GB'));

      // 记录文字占位，参考线穿过时在此处断开，避免虚线压住读数。
      var labelBoxes = [];

      function refLine(x, y1, y2) {
        return svgEl('line', {
          x1: x, x2: x, y1: y1, y2: y2,
          stroke: '#b42318', 'stroke-width': 1.2, 'stroke-dasharray': '4 4'
        });
      }

      function row(spec, i) {
        var y = top + i * rowH;
        var barY = y + 4;
        var barH = 26;
        if (spec.current) {
          svg.appendChild(svgEl('rect', {
            x: 8, y: y, width: W - 16, height: rowH - 6, rx: 6, fill: '#f4f8fb'
          }));
        }
        svg.appendChild(svgEl('text', {
          x: X0 - 12, y: barY + 16, 'text-anchor': 'end',
          'font-size': 12, 'font-weight': spec.current ? 650 : 500,
          fill: spec.current ? '#101828' : '#344054'
        }, spec.label));

        var parts = [
          { key: 'w', name: '权重', gb: spec.pack.w, fill: '#0b4a7a', ink: '#fff' },
          { key: 'a', name: '激活', gb: spec.pack.a, fill: '#e0a24a', ink: '#4a2e00' },
          { key: 'k', name: 'KV', gb: spec.pack.k, fill: '#9fd2d6', ink: '#073b3f' }
        ];
        var x = X0;
        var endX = X0;
        parts.forEach(function (p) {
          var scaled = p.gb * pxPerGB;
          var wpx = p.gb > 0 ? Math.max(scaled, 1.5) : 0;
          var rect = svgEl('rect', {
            x: x, y: barY, width: wpx, height: barH, rx: 3, fill: p.fill,
            'data-row': spec.current ? 'cur' : 'base',
            'data-seg': p.key,
            'data-gb': String(p.gb)
          });
          svg.appendChild(rect);
          if (scaled > 72) {
            svg.appendChild(svgEl('text', {
              x: x + wpx / 2, y: barY + 17, 'text-anchor': 'middle',
              'font-size': 11, fill: p.ink
            }, p.name + ' ' + gbText(p.gb)));
          }
          if (wpx > 0) {
            endX = x + wpx;
            x += wpx + GAP;
          }
        });

        var total = svgEl('text', {
          x: endX + 8, y: barY + 17, 'font-size': 12.5, 'font-weight': 650
        });
        total.appendChild(svgEl('tspan', { fill: '#101828' }, gbText(spec.pack.total) + ' GB'));
        if (spec.current && saved > 0.05) {
          total.appendChild(svgEl('tspan', {
            fill: '#1d7a4c', dx: 8, 'font-size': 11, 'font-weight': 650
          }, '省 ' + gbText(saved) + ' GB'));
        }
        svg.appendChild(total);
        labelBoxes.push({ x0: endX + 8, x1: endX + 8 + textWidth(total), y0: barY + 5, y1: barY + 22 });

        var note = svgEl('text', { x: X0, y: barY + barH + 16, 'font-size': 12.5 });
        parts.forEach(function (p, idx) {
          var fill = p.key === 'w' ? '#0b4a7a' : p.key === 'a' ? '#8a5a10' : '#0e6c74';
          note.appendChild(svgEl('tspan', { fill: fill, dx: idx === 0 ? 0 : 12 }, p.name + ' ' + gbText(p.gb)));
        });
        svg.appendChild(note);
        labelBoxes.push({ x0: X0, x1: X0 + textWidth(note), y0: barY + barH + 5, y1: barY + barH + 21 });
      }

      row({ label: 'FP16 参照', pack: base, current: false }, 0);
      row({ label: '当前', pack: cur, current: true }, 1);

      if (48 * pxPerGB <= axisW) {
        var lineX = xOf(48);
        var lineTop = 22, lineBottom = top + (n - 1) * rowH + 30;
        var cuts = labelBoxes
          .filter(function (box) { return lineX > box.x0 - 4 && lineX < box.x1 + 4; })
          .map(function (box) { return [box.y0, box.y1]; })
          .sort(function (a, b) { return a[0] - b[0]; });
        var cursor = lineTop;
        cuts.forEach(function (cut) {
          if (cut[0] > cursor) svg.appendChild(refLine(lineX, cursor, cut[0]));
          cursor = Math.max(cursor, cut[1]);
        });
        if (cursor < lineBottom) svg.appendChild(refLine(lineX, cursor, lineBottom));
        svg.appendChild(svgEl('text', {
          x: lineX > X1 - 110 ? lineX - 6 : lineX + 6,
          y: 30,
          'text-anchor': lineX > X1 - 110 ? 'end' : 'start',
          'font-size': 10.5, fill: '#b42318'
        }, '48 GB 参考线'));
      }

      var legY = top + n * rowH + 6;
      [
        { x: X0, fill: '#0b4a7a', label: '权重' },
        { x: X0 + 88, fill: '#e0a24a', label: '激活' },
        { x: X0 + 176, fill: '#9fd2d6', label: 'KV' }
      ].forEach(function (it) {
        svg.appendChild(svgEl('rect', { x: it.x, y: legY, width: 14, height: 14, rx: 3, fill: it.fill }));
        svg.appendChild(svgEl('text', {
          x: it.x + 20, y: legY + 12, 'font-size': 13, fill: '#344054'
        }, it.label));
      });
      svg.appendChild(svgEl('line', {
        x1: X0 + 248, x2: X0 + 268, y1: legY + 7, y2: legY + 7,
        stroke: '#b42318', 'stroke-width': 1.4, 'stroke-dasharray': '4 3'
      }));
      svg.appendChild(svgEl('text', {
        x: X0 + 274, y: legY + 12, 'font-size': 13, fill: '#344054'
      }, '48 GB 参考线'));

      if (sub) {
        sub.textContent = m.label + ' · ' + m.note + ' · ' + fmtS(state.S) + ' · batch ' + state.batch;
      }
      var live = root.querySelector('[data-mem-live]');
      if (live) {
        live.querySelector('[data-l="w"]').textContent = gbText(cur.w) + ' GB';
        live.querySelector('[data-l="a"]').textContent = gbText(cur.a) + ' GB';
        live.querySelector('[data-l="kv"]').textContent = gbText(cur.k) + ' GB';
        live.querySelector('[data-l="total"]').textContent = gbText(cur.total) + ' GB';
        var saveEl = live.querySelector('[data-l="save"]');
        if (Math.abs(saved) < 0.005) {
          saveEl.textContent = '与 FP16 相同';
          saveEl.classList.remove('is-save');
        } else if (saved > 0) {
          saveEl.textContent = '省 ' + gbText(saved) + ' GB';
          saveEl.classList.add('is-save');
        } else {
          saveEl.textContent = '多 ' + gbText(-saved) + ' GB';
          saveEl.classList.remove('is-save');
        }
      }
    }

    function bindBits(input, key, out) {
      if (!input) return;
      function apply(redraw) {
        var idx = Number(input.value);
        state[key] = BIT_BYTES[idx];
        var name = bitName(state[key]);
        if (out) out.textContent = name;
        input.setAttribute('aria-valuetext', name);
        if (redraw !== false) draw();
      }
      input.addEventListener('input', function () { apply(true); });
      apply(false);
    }

    root.querySelectorAll('[data-mem-model]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        root.querySelectorAll('[data-mem-model]').forEach(function (b) {
          b.classList.remove('on');
          b.setAttribute('aria-pressed', 'false');
        });
        btn.classList.add('on');
        btn.setAttribute('aria-pressed', 'true');
        state.model = btn.getAttribute('data-mem-model');
        draw();
      });
    });

    if (sInput) {
      sInput.addEventListener('input', function () {
        state.S = Number(sInput.value);
        if (sOut) sOut.textContent = fmtS(state.S);
        draw();
      });
    }
    if (bInput) {
      bInput.addEventListener('input', function () {
        state.batch = Number(bInput.value);
        if (bOut) bOut.textContent = String(state.batch);
        draw();
      });
    }

    bindBits(root.querySelector('[data-mem-w]'), 'w', root.querySelector('[data-mem-w-out]'));
    bindBits(root.querySelector('[data-mem-a]'), 'a', root.querySelector('[data-mem-a-out]'));
    bindBits(root.querySelector('[data-mem-kv]'), 'kv', root.querySelector('[data-mem-kv-out]'));
    draw();

    return {
      state: state,
      draw: draw,
      setBits: function (bits) {
        if (!bits) return;
        if (bits.w) state.w = bits.w;
        if (bits.a) state.a = bits.a;
        if (bits.kv) state.kv = bits.kv;
        draw();
      },
      setModel: function (model) {
        if (MODELS[model]) {
          state.model = model;
          draw();
        }
      }
    };
  }

  window.MemViz = {
    create: create,
    MODELS: MODELS,
    BIT_BYTES: BIT_BYTES
  };

  var homeRoot = document.querySelector('[data-mem]');
  if (homeRoot) create(homeRoot);
})();
