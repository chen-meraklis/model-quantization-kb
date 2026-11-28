/* ==========================================================================
   核心概念页交互组件（只在本页加载）
   - scheme：四坐标方案构造器
   - bits：位实验室（INT8 / FP8 E4M3 / MXFP8 / NVFP4 / MXFP4）
   - timing：静态 / 动态统计时机
   - clip：离群值裁剪阈值
   显存横条在首页 assets/memviz.js，不在本页。
   ========================================================================== */
(function (global) {
  'use strict';

  var NS = 'http://www.w3.org/2000/svg';
  var MINUS = '\u2212';

  function $(s, r) { return (r || document).querySelector(s); }
  function $$(s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); }
  function clamp(v, lo, hi) { return Math.max(lo, Math.min(hi, v)); }
  function fmt(v, d) {
    var n = Math.abs(v).toFixed(d == null ? 3 : d);
    return (v < 0 ? MINUS : '') + n;
  }
  function sign(v, d) {
    if (Math.abs(v) < Math.pow(10, -(d == null ? 4 : d)) / 2) return '0';
    return (v > 0 ? '+' : MINUS) + Math.abs(v).toFixed(d == null ? 4 : d);
  }
  function fmtLevel(v, d) {
    if (Object.is(v, -0)) return MINUS + (0).toFixed(d == null ? 5 : d);
    return fmt(v, d);
  }
  function fmtQ(v) {
    if (Object.is(v, -0)) return MINUS + '0';
    if (typeof v !== 'number' || !isFinite(v)) return 'NaN';
    var neg = v < 0;
    var t = Math.abs(v).toFixed(6).replace(/\.?0+$/, '');
    return (neg ? MINUS : '') + t;
  }
  function pct(v, d) { return (v * 100).toFixed(d == null ? 1 : d) + '%'; }
  function svgEl(tag, attrs, text) {
    var n = document.createElementNS(NS, tag);
    if (attrs) {
      Object.keys(attrs).forEach(function (k) { n.setAttribute(k, attrs[k]); });
    }
    if (text != null) n.textContent = text;
    return n;
  }
  function bindGroup(root, attr, cb) {
    var btns = $$('[' + attr + ']', root);
    btns.forEach(function (btn) {
      btn.addEventListener('click', function () {
        btns.forEach(function (b) {
          b.classList.remove('on');
          b.setAttribute('aria-pressed', 'false');
        });
        btn.classList.add('on');
        btn.setAttribute('aria-pressed', 'true');
        cb(btn.getAttribute(attr));
      });
    });
  }

  /* ======================================================================
     01 方案构造器
     ====================================================================== */
  var SC_MODULES = {
    embedding: {
      label: 'Embedding · 嵌入',
      roles: ['weights'],
      formats: ['int8', 'int4'],
      grans: ['per-tensor', 'per-channel'],
      timings: ['static'],
      defaultRoles: ['weights'],
      defaultGrans: ['per-channel'],
      why: 'Embedding 通常仅量化权重；查表属于访存瓶颈，量化主要用于缩减存储体积。'
    },
    attention: {
      label: 'Attention · 注意力',
      roles: ['q_act', 'kv_act', 'attn_out'],
      formats: ['int8', 'fp8', 'mxfp8'],
      grans: ['per-token', 'per-head'],
      timings: ['static', 'dynamic'],
      defaultRoles: ['q_act', 'kv_act'],
      defaultGrans: ['per-token', 'per-head'],
      why: 'Attention 的 Q/K/V 是激活；误差会直接影响注意力分布，通常按 token 或 head 统计。'
    },
    linear: {
      label: 'Linear · 线性层',
      roles: ['weights', 'input_activations', 'output_activations', 'bias'],
      formats: ['int8', 'int4', 'fp8', 'mxfp8', 'mxfp4', 'bf16'],
      grans: ['per-tensor', 'per-channel', 'per-token', 'per-group'],
      timings: ['static', 'dynamic'],
      defaultRoles: ['weights', 'input_activations'],
      defaultGrans: ['per-channel', 'per-tensor'],
      why: 'Linear 覆盖大部分权重与激活，是 W8A8 的主要场景；但它不覆盖 Attention 与 KV Cache。'
    },
    moe: {
      label: 'MoE · 专家层',
      roles: ['expert_weights', 'expert_activations'],
      formats: ['int8', 'int4', 'fp8', 'mxfp8', 'mxfp4'],
      grans: ['per-channel', 'per-group'],
      timings: ['static', 'dynamic'],
      defaultRoles: ['expert_weights', 'expert_activations'],
      defaultGrans: ['per-group'],
      why: 'MoE 需明确专家覆盖与统计轴；分组收益还要结合专家分布和实际负载评测。'
    },
    kvcache: {
      label: 'KV Cache · 缓存',
      roles: ['kv_cache'],
      formats: ['int8', 'fp8'],
      grans: ['per-channel', 'per-token', 'per-head'],
      timings: ['static', 'dynamic'],
      defaultRoles: ['kv_cache'],
      defaultGrans: ['per-channel'],
      why: 'KV Cache 省的是随序列增长的成本，不是权重；长上下文下它常比权重更早耗尽显存。'
    }
  };

  var SC_ROLE = {
    weights: 'weights · 权重',
    input_activations: 'input_activations',
    output_activations: 'output_activations',
    bias: 'bias / norm · 保留',
    q_act: 'Q 激活',
    kv_act: 'K / V 激活',
    attn_out: 'Attention 输出',
    expert_weights: '专家权重',
    expert_activations: '专家激活',
    kv_cache: 'kv_cache · K / V'
  };
  var SC_FORMAT = {
    int8: { label: 'INT8', full: 'INT8 · 定点', mem: '2×', risk: '低', riskCls: 'low' },
    int4: { label: 'INT4', full: 'INT4 · 定点', mem: '4×', risk: '高', riskCls: 'high' },
    fp8: { label: 'FP8 E4M3', full: 'FP8 E4M3 · 浮点', mem: '2×', risk: '低', riskCls: 'low' },
    mxfp8: { label: 'MXFP8', full: 'MXFP8 · 块指数', mem: '2×', risk: '中', riskCls: 'mid' },
    mxfp4: { label: 'MXFP4', full: 'MXFP4 · 块指数', mem: '4×', risk: '高', riskCls: 'high' },
    bf16: { label: 'BF16', full: 'BF16 · 保留', mem: '1×', risk: '无', riskCls: 'low' }
  };
  var SC_GRAN = {
    'per-tensor': 'per-tensor',
    'per-channel': 'per-channel',
    'per-token': 'per-token',
    'per-head': 'per-head',
    'per-group': 'per-group(128)'
  };
  var SC_TIME = { static: '静态', dynamic: '动态' };
  var SC_MODULE_SHORT = {
    embedding: 'Embedding', attention: 'Attention', linear: 'Linear', moe: 'MoE', kvcache: 'KV Cache'
  };
  var SC_ROLE_SHORT = {
    weights: 'weights',
    input_activations: 'input_activations',
    output_activations: 'output_activations',
    bias: 'bias/norm',
    q_act: 'Q',
    kv_act: 'K/V',
    attn_out: 'attn_out',
    expert_weights: 'expert_weights',
    expert_activations: 'expert_activations',
    kv_cache: 'kv_cache'
  };

  function scPreset(name) {
    if (name === 'w8a8') {
      return { module: 'linear', roles: ['weights', 'input_activations'], format: 'int8', grans: ['per-channel', 'per-tensor'], timing: 'static' };
    }
    if (name === 'kv8') {
      return { module: 'kvcache', roles: ['kv_cache'], format: 'int8', grans: ['per-channel'], timing: 'static' };
    }
    return { module: 'attention', roles: ['q_act', 'kv_act'], format: 'fp8', grans: ['per-token', 'per-head'], timing: 'dynamic' };
  }

  function scheme(root) {
    var axes = {
      roles: $('[data-sc-opts="roles"]', root),
      format: $('[data-sc-opts="format"]', root),
      grans: $('[data-sc-opts="grans"]', root),
      timing: $('[data-sc-opts="timing"]', root)
    };
    var out = $('[data-sc-out]', root);
    var live = $('[data-sc-live]', root);
    if (!axes.roles || !out) return;

    var state = scPreset('w8a8');

    function defaultFor(mod, key) {
      var m = SC_MODULES[mod];
      if (key === 'roles') return m.defaultRoles.slice();
      if (key === 'format') return m.formats[0];
      if (key === 'grans') return m.defaultGrans.slice();
      return m.timings[0];
    }

    function normalize() {
      var m = SC_MODULES[state.module];
      state.roles = (state.roles || []).filter(function (r) { return m.roles.indexOf(r) >= 0; });
      if (state.format && m.formats.indexOf(state.format) < 0) state.format = '';
      state.grans = (state.grans || []).filter(function (g) { return m.grans.indexOf(g) >= 0; });
      if (state.timing && m.timings.indexOf(state.timing) < 0) state.timing = '';
    }

    function optionButton(text, active, disabled) {
      var b = document.createElement('button');
      b.type = 'button';
      b.textContent = text;
      if (active) { b.classList.add('on'); b.setAttribute('aria-pressed', 'true'); }
      else b.setAttribute('aria-pressed', 'false');
      if (disabled) b.disabled = true;
      return b;
    }

    function clearPresets() {
      $$('[data-sc-preset]', root).forEach(function (b) {
        b.classList.remove('on');
        b.setAttribute('aria-pressed', 'false');
      });
    }

    function renderAxes() {
      var m = SC_MODULES[state.module];

      axes.roles.innerHTML = '';
      m.roles.forEach(function (r) {
        var b = optionButton(SC_ROLE[r], state.roles.indexOf(r) >= 0);
        b.setAttribute('data-sc-role', r);
        b.addEventListener('click', function () {
          var i = state.roles.indexOf(r);
          if (i >= 0) {
            if (state.roles.length === 1) return;
            state.roles.splice(i, 1);
          } else {
            state.roles.push(r);
          }
          clearPresets();
          render('data-sc-role="' + r + '"');
        });
        axes.roles.appendChild(b);
      });

      axes.format.innerHTML = '';
      m.formats.forEach(function (f) {
        var b = optionButton(SC_FORMAT[f].full, state.format === f);
        b.setAttribute('data-sc-format', f);
        b.addEventListener('click', function () {
          state.format = f;
          normalize();
          clearPresets();
          render('data-sc-format="' + f + '"');
        });
        axes.format.appendChild(b);
      });

      axes.grans.innerHTML = '';
      m.grans.forEach(function (g) {
        var b = optionButton(SC_GRAN[g], state.grans.indexOf(g) >= 0);
        b.setAttribute('data-sc-gran', g);
        b.addEventListener('click', function () {
          var i = state.grans.indexOf(g);
          if (i >= 0) {
            if (state.grans.length === 1) return;
            state.grans.splice(i, 1);
          } else {
            state.grans.push(g);
          }
          clearPresets();
          render('data-sc-gran="' + g + '"');
        });
        axes.grans.appendChild(b);
      });

      axes.timing.innerHTML = '';
      m.timings.forEach(function (t) {
        var b = optionButton(SC_TIME[t], state.timing === t);
        b.setAttribute('data-sc-timing', t);
        b.addEventListener('click', function () {
          state.timing = t;
          clearPresets();
          render('data-sc-timing="' + t + '"');
        });
        axes.timing.appendChild(b);
      });
    }

    function renderOut() {
      var m = SC_MODULES[state.module];
      var fmtLabel = state.format ? SC_FORMAT[state.format].label : null;
      var parts = [
        SC_MODULE_SHORT[state.module],
        state.roles.length ? state.roles.map(function (r) { return SC_ROLE_SHORT[r]; }).join(' + ') : null,
        fmtLabel,
        state.grans.length ? state.grans.map(function (g) { return SC_GRAN[g]; }).join(' + ') : null,
        state.timing ? SC_TIME[state.timing] : null
      ].filter(Boolean);

      var complete = state.roles.length && state.format && state.grans.length && state.timing;
      out.innerHTML =
        '<div class="sc-scheme">' + parts.join('<em> · </em>') +
        (complete ? '' : '<em>（方案不完整）</em>') + '</div>' +
        '<div class="sc-check">' +
        checkChip('模块', !!state.module) +
        checkChip('张量', state.roles.length > 0) +
        checkChip('格式', !!state.format) +
        checkChip('粒度', state.grans.length > 0) +
        checkChip('时序', !!state.timing) +
        '</div>' +
        '<p class="sc-why">' + (complete
          ? m.why
          : '只写 W8A8 这类简写无法说明粒度、时序与覆盖范围；补齐维度后可形成摘要，复现还需完整实现与实验记录。') + '</p>';

      var warn = warnings();
      if (warn) out.insertAdjacentHTML('beforeend', '<p class="sc-warn">' + warn + '</p>');
    }

    function checkChip(label, ok) {
      return '<span' + (ok ? '' : ' class="miss"') + '>' + label + '</span>';
    }

    function warnings() {
      var list = [];
      if (!state.format) return '';
      if (state.roles.indexOf('bias') >= 0) {
        list.push('bias / norm 通常保留 BF16 / FP16，不建议随权重一起压。');
      }
      if (state.module === 'kvcache' && state.format === 'fp8') {
        list.push('FP8 KV 需确认目标引擎、硬件与模型的支持。');
      }
      if ((state.format === 'mxfp8' || state.format === 'mxfp4') &&
          (state.module === 'attention' || state.module === 'kvcache')) {
        list.push('MX 格式要求末维 32 对齐，注意力路径要确认 head_dim。');
      }
      if (state.module === 'embedding' && state.timing === 'dynamic') {
        list.push('Embedding 通常静态量化，动态统计收益有限。');
      }
      if (state.format === 'int4' && state.roles.length &&
          state.roles.every(function (r) { return r.indexOf('activations') >= 0 || r === 'q_act' || r === 'kv_act'; })) {
        list.push('INT4 激活风险高，通常只用于权重。');
      }
      return list.join(' ');
    }

    function renderLive() {
      if (!live) return;
      var f = state.format ? SC_FORMAT[state.format] : null;
      var mem = live.querySelector('[data-l="mem"]');
      var risk = live.querySelector('[data-l="risk"]');
      var runtime = live.querySelector('[data-l="runtime"]');
      var cover = live.querySelector('[data-l="cover"]');
      if (cover) cover.textContent = SC_MODULES[state.module].label.split(' · ')[0];
      if (mem) mem.textContent = f ? f.mem : '—';
      if (risk) {
        risk.textContent = f ? (state.format === 'bf16' ? '保留基线' : '需要评测') : '—';
        risk.className = f ? 'is-' + f.riskCls : '';
      }
      if (runtime) runtime.textContent = !state.timing ? '—' : state.timing === 'dynamic' ? '在线更新' : '离线固定';
    }

    function render(focusAttr) {
      normalize();
      $$('[data-sc-module]', root).forEach(function (n) {
        var on = n.getAttribute('data-sc-module') === state.module;
        n.classList.toggle('on', on);
        n.setAttribute('aria-pressed', on ? 'true' : 'false');
      });
      var now = $('[data-sc-module-now]', root);
      if (now) now.textContent = SC_MODULES[state.module].label;
      renderAxes();
      renderOut();
      renderLive();
      if (focusAttr) {
        var focusEl = root.querySelector('[' + focusAttr + ']');
        if (focusEl) focusEl.focus();
      }
    }

    $$('[data-sc-module]', root).forEach(function (n) {
      n.addEventListener('click', function () {
        state.module = n.getAttribute('data-sc-module');
        state.roles = defaultFor(state.module, 'roles').slice();
        state.format = defaultFor(state.module, 'format');
        state.grans = defaultFor(state.module, 'grans').slice();
        state.timing = defaultFor(state.module, 'timing');
        clearPresets();
        render();
      });
    });

    bindGroup(root, 'data-sc-preset', function (name) {
      state = scPreset(name);
      render();
    });

    var clear = $('[data-sc-clear]', root);
    if (clear) {
      clear.addEventListener('click', function () {
        state.roles = [];
        state.format = '';
        state.grans = [];
        state.timing = '';
        clearPresets();
        render();
      });
    }

    render();
  }

  /* ======================================================================
     02 位实验室
     ====================================================================== */
  var BC = global.BitCodes;
  var FP8_FIELDS = ['sign', 'exp', 'exp', 'exp', 'exp', 'man', 'man', 'man'];
  var INT8_FIELDS = ['sign', 'int', 'int', 'int', 'int', 'int', 'int', 'int'];
  var FP4_FIELDS = ['sign', 'exp', 'exp', 'man'];
  var NV_BLOCK_SCALES = BC ? BC.NV_BLOCK_SCALES : [];

  function intBits(u, n) {
    var out = [];
    for (var i = n - 1; i >= 0; i--) out.push((u >> i) & 1);
    return out;
  }
  function bitsToU(bits) {
    var u = 0;
    bits.forEach(function (b) { u = (u << 1) | b; });
    return u;
  }

  function bitConfig(key) {
    if (key === 'int8') {
      return {
        key: key, name: 'INT8', bits: 8, fields: INT8_FIELDS,
        legend: [['sign', '符号 1'], ['int', '数值 7（补码）']],
        aux: null, range: '±1.008', note: '1 个 scale 覆盖整个张量 / 通道'
      };
    }
    if (key === 'fp8') {
      return {
        key: key, name: 'FP8 E4M3', bits: 8, fields: FP8_FIELDS,
        legend: [['sign', '符号 1'], ['exp', '指数 4'], ['man', '尾数 3']],
        aux: null, range: '±448', note: '指数承担动态范围，尾数决定精细度'
      };
    }
    if (key === 'mxfp8') {
      return {
        key: key, name: 'MXFP8', bits: 8, fields: FP8_FIELDS,
        legend: [['sign', '符号 1'], ['exp', '指数 4'], ['man', '尾数 3']],
        aux: 'e8m0', range: '块内自适应', note: '每 32 个元素共享 1 个 E8M0 块指数'
      };
    }
    if (key === 'nvfp4') {
      return {
        key: key, name: 'NVFP4', bits: 4, fields: FP4_FIELDS,
        legend: [['sign', '符号 1'], ['exp', '指数 2'], ['man', '尾数 1']],
        aux: 'fp8scale', range: '块内自适应', note: '每 16 个元素共享 1 个 FP8 块 scale'
      };
    }
    return {
      key: 'mxfp4', name: 'MXFP4', bits: 4, fields: FP4_FIELDS,
      legend: [['sign', '符号 1'], ['exp', '指数 2'], ['man', '尾数 1']],
      aux: 'e8m0', range: '块内自适应', note: '每 32 个元素共享 1 个 E8M0 块指数'
    };
  }

  function bitOpt(state) {
    return { auxExp: state.auxExp, blockScale: state.blockScale };
  }

  function bits(root) {
    var cellsHost = $('[data-bit-cells]', root);
    var legendHost = $('[data-bit-legend]', root);
    var auxHost = $('[data-bit-aux]', root);
    var axisHost = $('[data-bit-axis]', root);
    var slider = $('[data-bit-slider]', root);
    var wOut = $('[data-bit-w]', root);
    var compareHost = $('[data-bit-compare]', root);
    if (!cellsHost || !axisHost) return;

    var minIn = $('[data-bit-min]', root);
    var maxIn = $('[data-bit-max]', root);
    var mapNote = $('[data-bit-map]', root);
    var state = {
      fmt: 'int8',
      w: 0.1173,
      bits: [],
      auxExp: 127,
      blockScale: 0.15625,
      amin: -1,
      amax: 1,
      span: { lo: -1, hi: 1 }
    };

    function syncSlider() {
      if (state.amin > state.amax) {
        var swap = state.amin;
        state.amin = state.amax;
        state.amax = swap;
      }
      state.span = { lo: state.amin, hi: state.amax };
      if (state.w < state.amin) state.w = state.amin;
      if (state.w > state.amax) state.w = state.amax;
      if (!slider) return;
      slider.min = '0';
      slider.max = String(BC.SLIDER_STEPS);
      slider.step = '1';
      slider.value = String(sliderFromW(state.w));
    }

    function sliderFromW(w) {
      var lo = state.span.lo, hi = state.span.hi;
      if (w <= lo) return 0;
      if (w >= hi) return BC.SLIDER_STEPS;
      return Math.round((w - lo) / (hi - lo) * BC.SLIDER_STEPS);
    }

    function encodeFromW() {
      var hit = BC.quantize(state.fmt, bitOpt(state), state.w, state.amin, state.amax);
      state.bits = intBits(hit.u, bitConfig(state.fmt).bits);
    }

    function viewModel() {
      var grid = BC.quantGrid(state.fmt, bitOpt(state), state.amin, state.amax);
      var u = bitsToU(state.bits);
      var d = BC.decode(state.fmt, u, bitOpt(state));
      var q = state.fmt === 'int8' ? (u < 128 ? u : u - 256) : d.value;
      var dequant = d.nan ? NaN : q * grid.scale;
      return { grid: grid, u: u, q: q, raw: d.raw, nan: d.nan, dequant: dequant, err: d.nan ? NaN : dequant - state.w };
    }

    function renderCells() {
      var cfg = bitConfig(state.fmt);
      var need = cfg.bits;
      if (cellsHost.children.length !== need) {
        cellsHost.innerHTML = '';
        for (var i = 0; i < need; i++) {
          var b = document.createElement('button');
          b.type = 'button';
          b.className = 'bit-cell';
          b.setAttribute('data-field', cfg.fields[i]);
          b.setAttribute('data-index', String(need - 1 - i));
          b.addEventListener('click', function () {
            var idx = Number(this.getAttribute('data-i'));
            state.bits[idx] = state.bits[idx] ? 0 : 1;
            render();
          });
          cellsHost.appendChild(b);
        }
      }
      $$('.bit-cell', cellsHost).forEach(function (b, i) {
        b.setAttribute('data-field', cfg.fields[i]);
        b.setAttribute('data-index', String(need - 1 - i));
        b.setAttribute('data-i', String(i));
        var on = state.bits[i] === 1;
        b.classList.toggle('is-on', on);
        b.textContent = on ? '1' : '0';
        b.setAttribute('aria-pressed', on ? 'true' : 'false');
        b.setAttribute('aria-label', '第 ' + (need - 1 - i) + ' 位，当前 ' + (on ? 1 : 0) + '，点击翻转');
      });

      legendHost.innerHTML = cfg.legend.map(function (l) {
        return '<span><i data-field="' + l[0] + '"></i>' + l[1] + '</span>';
      }).join('');
    }

    function renderAux() {
      var cfg = bitConfig(state.fmt);
      auxHost.innerHTML = '';
      if (cfg.aux === 'e8m0') {
        var label = document.createElement('span');
        label.innerHTML = '块指数 E8M0 <span class="sub">第二层 · × 1 / 32 元素</span>';
        auxHost.appendChild(label);
        var wrap = document.createElement('div');
        wrap.className = 'bit-cells';
        var be = state.auxExp;
        for (var i = 7; i >= 0; i--) {
          var b = document.createElement('button');
          b.type = 'button';
          b.className = 'bit-cell' + (((be >> i) & 1) ? ' is-on' : '');
          b.setAttribute('data-field', 'exp');
          b.textContent = String((be >> i) & 1);
          b.setAttribute('aria-label', '块指数第 ' + i + ' 位，点击翻转');
          (function (bit) {
            b.addEventListener('click', function () {
              state.auxExp = state.auxExp ^ (1 << bit);
              encodeFromW();
              renderAux();
              render();
            });
          })(i);
          wrap.appendChild(b);
        }
        auxHost.appendChild(wrap);
        var mult = Math.pow(2, state.auxExp - 127);
        var out = document.createElement('b');
        out.textContent = '块 scale = 2^' + (state.auxExp - 127) + ' = ' + (mult >= 1 ? mult.toFixed(3) : mult.toFixed(5));
        auxHost.appendChild(out);
      } else if (cfg.aux === 'fp8scale') {
        var lab = document.createElement('span');
        lab.innerHTML = '块 scale（FP8 E4M3）<span class="sub">第二层 · × 1 / 16 元素</span>';
        auxHost.appendChild(lab);
        var input = document.createElement('input');
        input.type = 'range';
        input.min = '0';
        input.max = String(NV_BLOCK_SCALES.length - 1);
        input.step = '1';
        input.value = String(Math.max(0, NV_BLOCK_SCALES.indexOf(state.blockScale)));
        input.setAttribute('aria-label', 'NVFP4 块 scale');
        input.addEventListener('input', function () {
          state.blockScale = NV_BLOCK_SCALES[Number(input.value)];
          encodeFromW();
          auxOut.textContent = state.blockScale.toFixed(5);
          render();
        });
        auxHost.appendChild(input);
        var auxOut = document.createElement('b');
        auxOut.textContent = state.blockScale.toFixed(5);
        auxHost.appendChild(auxOut);
      } else {
        auxHost.innerHTML = '<span>无共享块参数：每个权重独立编码</span>';
      }
    }

    function renderAxis() {
      var cfg = bitConfig(state.fmt);
      var vm = viewModel();
      var W = 620, H = 150, X0 = 26, X1 = 596, AX = 92;
      axisHost.innerHTML = '';
      var svg = svgEl('svg', {
        viewBox: '0 0 ' + W + ' ' + H, role: 'img',
        'aria-label': cfg.name + ' 在张量 scale 下的格点，以及当前权重的吸附位置'
      });
      axisHost.appendChild(svg);

      var reach = Math.max(vm.grid.amax, Math.abs(state.w), isFinite(vm.dequant) ? Math.abs(vm.dequant) : 0);
      if (!(reach > 0)) reach = 1;
      var dom = reach * 1.08;
      var x = d3.scaleLinear().domain([-dom, dom]).range([X0, X1]);
      var labels = [-vm.grid.amax, 0, vm.grid.amax];

      var x0 = x(clamp(state.amin, -dom, dom));
      var x1 = x(clamp(state.amax, -dom, dom));
      svg.appendChild(svgEl('rect', {
        x: Math.min(x0, x1), y: AX - 16, width: Math.max(1, Math.abs(x1 - x0)), height: 32,
        fill: '#e7f3f4'
      }));
      svg.appendChild(svgEl('line', { x1: X0, x2: X1, y1: AX, y2: AX, stroke: '#d0d5dd' }));
      labels.forEach(function (v) {
        if (v < -dom || v > dom) return;
        svg.appendChild(svgEl('line', { x1: x(v), x2: x(v), y1: AX - 4, y2: AX + 4, stroke: '#98a2b3' }));
        svg.appendChild(svgEl('text', {
          x: x(v), y: AX + 20, 'text-anchor': 'middle', 'font-size': 10, fill: '#98a2b3'
        }, v === 0 ? '0' : fmtQ(v)));
      });

      var tickOpacity = state.fmt === 'int8' ? 0.28 : 0.55;
      vm.grid.levels.forEach(function (e) {
        if (e.real < -dom || e.real > dom) return;
        svg.appendChild(svgEl('line', {
          x1: x(e.real), x2: x(e.real), y1: AX - 8, y2: AX + 8,
          stroke: '#0e7c86', 'stroke-width': 1, opacity: tickOpacity
        }));
      });

      var reals = vm.grid.levels.map(function (e) { return e.real; }).sort(function (a, b) { return a - b; });
      var minStep = Infinity;
      var maxStep = 0;
      for (var si = 1; si < reals.length; si++) {
        var gap = reals[si] - reals[si - 1];
        if (gap > 1e-12 && gap < minStep) minStep = gap;
        if (gap > maxStep) maxStep = gap;
      }
      var stepNote = !(maxStep > 0) ? '' : (Math.abs(maxStep - minStep) < 1e-8
        ? '格距 ' + fmtQ(minStep)
        : '格距 ' + fmtQ(minStep) + ' … ' + fmtQ(maxStep));
      svg.appendChild(svgEl('text', {
        x: X0, y: 18, 'font-size': 10.5, fill: '#6b7889'
      }, 'q × scale 后的实际格点。' + stepNote + '。scale 变大，格距一起变大'));
      svg.appendChild(svgEl('text', { x: X1, y: 18, 'font-size': 10, fill: '#98a2b3', 'text-anchor': 'end' }, cfg.name));

      var xw = x(clamp(state.w, -dom, dom));
      var shown = isFinite(vm.dequant) ? vm.dequant : 0;
      var xd = x(clamp(shown, -dom, dom));
      svg.appendChild(svgEl('line', {
        x1: xw, x2: xw, y1: 48, y2: AX, stroke: '#0b4a7a',
        'stroke-dasharray': '3 3', opacity: .55
      }));
      svg.appendChild(svgEl('line', {
        x1: xw, x2: vm.nan ? xw : xd, y1: AX, y2: AX, stroke: '#b42318',
        'stroke-width': 3, 'stroke-linecap': 'round'
      }));
      svg.appendChild(svgEl('circle', {
        cx: xw, cy: 44, r: 5, fill: '#fff', stroke: '#0b4a7a', 'stroke-width': 1.8
      }));
      svg.appendChild(svgEl('text', {
        x: clamp(xw, X0 + 60, X1 - 60), y: 33, 'text-anchor': 'middle', 'font-size': 10, fill: '#0b4a7a'
      }, 'w = ' + fmt(state.w, 4)));
      if (vm.nan) {
        svg.appendChild(svgEl('text', { x: X1, y: 137, 'text-anchor': 'end', 'font-size': 11, fill: '#b42318' }, '当前编码为 NaN，无有限还原值'));
        return;
      }
      svg.appendChild(svgEl('text', { x: clamp(xd, X0 + 60, X1 - 60), y: 137, 'text-anchor': 'middle', 'font-size': 11, fill: '#0e7c86' }, 'ŵ = ' + fmtLevel(vm.dequant, 5)));
      svg.appendChild(svgEl('circle', {
        cx: xd, cy: AX, r: 4.6, fill: '#0e7c86', stroke: '#fff', 'stroke-width': 1.4
      }));
    }

    function qText(vm) {
      if (vm.nan) return 'NaN';
      if (state.fmt === 'int8') return fmtQ(vm.q);
      if (vm.grid.block !== 1 && isFinite(vm.grid.block)) {
        return fmtQ(vm.raw) + ' × ' + fmtQ(vm.grid.block) + ' = ' + fmtQ(vm.q);
      }
      return fmtQ(vm.q);
    }

    function mapText(grid) {
      var qmax = fmtQ(grid.qmax);
      var base = grid.symmetric
        ? '对称 minmax：最小 → −qmax，最大 → +qmax。scale = |端点| / qmax（qmax = ' + qmax + '）。'
        : '对称 minmax：按绝对值较大的一端对齐。scale = max(|最小|, |最大|) / qmax（qmax = ' + qmax + '）。较大的一端落到 ±qmax，较小的一端落不到相反端。';
      if (state.fmt === 'nvfp4') {
        base += ' 块 scale 是另一层：q = E2M1 × 块 scale，ŵ = q × 张量 scale。';
      } else if (state.fmt === 'mxfp4' || state.fmt === 'mxfp8') {
        base += ' 块指数是另一层：q = 元素 × 2^(E8M0−127)，ŵ = q × 张量 scale。';
      }
      if (bitConfig(state.fmt).aux) base += ' 本实验固定覆盖范围：修改块参数时，张量 scale 会重新定标。';
      return base;
    }

    function renderReadouts() {
      var vm = viewModel();
      var code = $('[data-bit-code]', root);
      var qOut = $('[data-bit-q]', root);
      var scaleOut = $('[data-bit-scale]', root);
      var deq = $('[data-bit-deq]', root);
      var errOut = $('[data-bit-err]', root);
      if (wOut) wOut.textContent = fmt(state.w, 4);
      if (code) {
        var label = BC.formatCode(state.fmt, vm.u);
        code.textContent = vm.nan ? label.text + ' · NaN' : label.text;
      }
      if (qOut) qOut.textContent = qText(vm);
      if (scaleOut) scaleOut.textContent = fmtQ(vm.grid.scale);
      if (deq) deq.textContent = vm.nan ? 'NaN' : fmtLevel(vm.dequant, 5);
      if (errOut) {
        errOut.textContent = vm.nan ? '—' : sign(vm.err, 5);
        errOut.classList.toggle('is-bad', Math.abs(vm.err) > 1e-9);
      }
      if (mapNote) mapNote.textContent = mapText(vm.grid);
      renderCompare();
    }

    function renderCompare() {
      if (!compareHost) return;
      var keys = ['int8', 'fp8', 'nvfp4', 'mxfp8', 'mxfp4'];
      var items = keys.map(function (k) {
        var auxExp = state.fmt === k ? state.auxExp : 127;
        var hit = BC.quantize(k, { auxExp: auxExp, blockScale: state.blockScale }, state.w, state.amin, state.amax);
        return { k: k, deq: hit.dequant, err: hit.err };
      });
      var maxErr = d3.max(items, function (d) { return Math.abs(d.err) || 0; }) || 1e-9;
      compareHost.innerHTML = items.map(function (d) {
        var width = Math.round(Math.abs(d.err) / maxErr * 100);
        return '<div class="bit-cmp' + (d.k === state.fmt ? ' is-current' : '') + '">' +
          '<span class="k">' + bitConfig(d.k).name + '</span>' +
          '<b>' + (isFinite(d.deq) ? fmtLevel(d.deq, 5) : 'NaN') + '</b>' +
          '<small>|误差| ' + (isFinite(d.err) ? fmtQ(Math.abs(d.err)) : '—') + '</small>' +
          '<div class="bar"><i style="width:' + width + '%"></i></div>' +
          '</div>';
      }).join('');
    }

    function render() {
      renderCells();
      renderAxis();
      renderReadouts();
    }

    $$('[data-bit-fmt]', root).forEach(function (btn) {
      btn.addEventListener('click', function () {
        $$('[data-bit-fmt]', root).forEach(function (b) {
          b.classList.remove('on');
          b.setAttribute('aria-pressed', 'false');
        });
        btn.classList.add('on');
        btn.setAttribute('aria-pressed', 'true');
        state.fmt = btn.getAttribute('data-bit-fmt');
        state.auxExp = 127;
        syncSlider();
        encodeFromW();
        renderAux();
        render();
      });
    });

    var reset = $('[data-bit-reset]', root);
    if (reset) reset.addEventListener('click', function () { encodeFromW(); render(); });

    if (slider) {
      slider.addEventListener('input', function () {
        state.w = BC.sliderWeight(Number(slider.value), state.span.lo, state.span.hi);
        encodeFromW();
        render();
      });
    }

    function onBounds() {
      if (!minIn || !maxIn) return;
      if (minIn.value === '' || maxIn.value === '') return;
      var lo = Number(minIn.value);
      var hi = Number(maxIn.value);
      if (!isFinite(lo) || !isFinite(hi)) return;
      state.amin = lo;
      state.amax = hi;
      syncSlider();
      if (state.amin !== lo) minIn.value = String(state.amin);
      if (state.amax !== hi) maxIn.value = String(state.amax);
      encodeFromW();
      render();
    }
    if (minIn) minIn.addEventListener('input', onBounds);
    if (maxIn) maxIn.addEventListener('input', onBounds);

    var cfg0 = bitConfig(state.fmt);
    state.bits = intBits(0, cfg0.bits);
    syncSlider();
    encodeFromW();
    renderAux();
    render();
  }


  function timing(root) {
    var batches = [
      { label: '范围较小', values: [0.12, -0.28, 0.44, -0.11, 0.31, -0.52] },
      { label: '接近校准范围', values: [0.15, -0.22, 0.93, -0.48, 0.27, -0.81] },
      { label: '超过校准范围', values: [0.15, -0.22, 1.8, -1.26, 0.27, -0.48] }
    ];
    var host = $('[data-tm-compare]', root);
    var controls = document.createElement('div');
    controls.className = 'qv-controls';
    controls.innerHTML = '<span class="lab">当前输入批次</span><div class="qseg" role="group" aria-label="激活输入批次">' + batches.map(function (batch, index) {
      return '<button type="button" data-timing-batch="' + index + '" aria-pressed="' + (index === 0) + '" class="' + (index === 0 ? 'on' : '') + '">' + batch.label + '</button>';
    }).join('') + '</div>';
    host.before(controls);
    function render(index) {
      var values = batches[index].values;
      var dynamicRange = Math.max.apply(null, values.map(Math.abs));
      function panel(dynamic) {
        var range = dynamic ? dynamicRange : 1;
        var stats = global.QuantMath.quantize(values, range, 127);
        return '<div class="timing-card"><h3>' + (dynamic ? '动态 · 当前张量计算' : '静态 · 复用离线校准') + '</h3><p>' + (dynamic ? '先统计 → 更新 scale → 量化' : '校准范围固定 → 直接量化') + '</p><dl><div><dt>覆盖范围</dt><dd>±' + range.toFixed(2) + '</dd></div><div><dt>scale</dt><dd>' + stats.scale.toFixed(6) + '</dd></div><div><dt>范围外元素</dt><dd>' + stats.clipped + ' / ' + values.length + '</dd></div><div><dt>还原 RMSE</dt><dd>' + stats.rmse.toFixed(6) + '</dd></div></dl><div class="timing-values"><span>本批还原值</span><code>' + stats.entries.map(function (entry) { return entry.restored.toFixed(3); }).join(' · ') + '</code></div></div>';
      }
      host.innerHTML = '<div class="timing-input"><b>两边共同输入 · 一个 2×3 激活张量</b><code>' + values.slice(0, 3).join(' / ') + '<br>' + values.slice(3).join(' / ') + '</code><span>整张张量共享 1 个 scale；就近舍入，居中取偶数。</span></div><div class="timing-panels">' + panel(false) + panel(true) + '</div>';
    }
    bindGroup(root, 'data-timing-batch', function (value) { render(Number(value)); });
    render(0);
  }

  var QMAX = 7;

  function weightFixture() {
    var act = [0.55, 9.4, 0.40, 8.6, 0.70, 10, 8.2, 0.50];
    var small = [];
    var i;
    for (i = 0; i < 50; i++) small.push(-0.55 + 1.10 * (i / 49));
    [0.82, -0.82, 0.9, -0.9, 0.96, -0.96, 1, -1, 0.88, -0.88].forEach(function (v) {
      small.push(v);
    });
    var at = { 2: 8.4, 18: -8.8, 35: 9.2, 60: -10 };
    var w = new Array(64);
    var si = 0;
    for (i = 0; i < 64; i++) {
      if (at[i] != null) w[i] = at[i];
      else w[i] = small[si++];
    }
    return { w: w, act: act };
  }

  function maxAbs(arr) {
    var m = 0;
    for (var i = 0; i < arr.length; i++) {
      var a = Math.abs(arr[i]);
      if (a > m) m = a;
    }
    return m;
  }

  function quantize(values, hot, amaxOverride, clipAbs) {
    var used = new Array(values.length);
    var clipped = 0;
    for (var i = 0; i < values.length; i++) {
      var v = values[i];
      if (clipAbs != null && Math.abs(v) > clipAbs) {
        used[i] = v < 0 ? -clipAbs : clipAbs;
        clipped++;
      } else {
        used[i] = v;
      }
    }
    var amax = amaxOverride != null ? amaxOverride : maxAbs(used);
    var scale = amax > 0 ? amax / QMAX : 0;
    var body = new Array(16).fill(0);
    var hotBins = new Array(16).fill(0);
    var bodySq = 0;
    var bodyN = 0;
    var tailMax = 0;
    var allSq = 0;
    for (i = 0; i < values.length; i++) {
      var q = scale > 0 ? Math.round(used[i] / scale) : 0;
      if (q > QMAX) q = QMAX;
      if (q < -QMAX) q = -QMAX;
      var slot = q + 8;
      if (hot && hot[i]) hotBins[slot]++;
      else body[slot]++;
      var err = q * scale - values[i];
      allSq += err * err;
      if (hot && hot[i]) {
        var ae = Math.abs(err);
        if (ae > tailMax) tailMax = ae;
      } else {
        bodySq += err * err;
        bodyN++;
      }
    }
    return {
      scale: scale,
      amax: amax,
      body: body,
      hot: hotBins,
      clipped: clipped,
      bodyRmse: bodyN ? Math.sqrt(bodySq / bodyN) : 0,
      tailMax: tailMax,
      rmse: Math.sqrt(allSq / values.length)
    };
  }

  function emptyBins(result) {
    var n = 0;
    for (var i = 0; i < 16; i++) {
      if (result.body[i] + result.hot[i] === 0) n++;
    }
    return n;
  }

  function binCount(result, q) {
    return result.body[q + 8] + result.hot[q + 8];
  }

  function fwht(v) {
    var a = v.slice();
    var n = a.length;
    var len, i, j, x, y;
    for (len = 1; len < n; len <<= 1) {
      for (i = 0; i < n; i += len * 2) {
        for (j = 0; j < len; j++) {
          x = a[i + j];
          y = a[i + j + len];
          a[i + j] = x + y;
          a[i + j + len] = x - y;
        }
      }
    }
    var s = Math.sqrt(n);
    for (i = 0; i < n; i++) a[i] /= s;
    return a;
  }

  /* t = 0 是原向量，t = 1 是归一化 Hadamard。中间走二者张成的平面，长度不变。 */
  function rotateValues(v, t) {
    if (t <= 0) return v.slice();
    var y = fwht(v);
    if (t >= 1) return y;
    var n2 = 0;
    var dot = 0;
    var i;
    for (i = 0; i < v.length; i++) {
      n2 += v[i] * v[i];
      dot += v[i] * y[i];
    }
    var n = Math.sqrt(n2);
    var proj = dot / n;
    var u1 = new Array(v.length);
    var perp = new Array(v.length);
    var p2 = 0;
    for (i = 0; i < v.length; i++) {
      u1[i] = v[i] / n;
      perp[i] = y[i] - proj * u1[i];
      p2 += perp[i] * perp[i];
    }
    var p = Math.sqrt(p2) || 1;
    var phi = Math.atan2(p, proj);
    var c = Math.cos(t * phi);
    var s = Math.sin(t * phi);
    var out = new Array(v.length);
    for (i = 0; i < v.length; i++) out[i] = n * (c * u1[i] + s * (perp[i] / p));
    return out;
  }

  function channelMax(w) {
    var maxW = [];
    for (var c = 0; c < 8; c++) {
      var m = 0;
      for (var i = 0; i < 8; i++) m = Math.max(m, Math.abs(w[c * 8 + i]));
      maxW.push(m);
    }
    return maxW;
  }

  function smoothShift(w, act, alpha) {
    var maxW = channelMax(w);
    var s = [];
    var c, i;
    for (c = 0; c < 8; c++) {
      s.push(Math.pow(act[c], alpha) / Math.pow(maxW[c], 1 - alpha));
    }
    var xPeak = [];
    var wPeak = [];
    for (c = 0; c < 8; c++) {
      xPeak.push(act[c] / s[c]);
      wPeak.push(maxW[c] * s[c]);
    }
    var shifted = new Array(w.length);
    for (i = 0; i < w.length; i++) shifted[i] = w[i] * s[Math.floor(i / 8)];
    return { xPeak: xPeak, wPeak: wPeak, w: shifted };
  }

  function hotFlags(values, line) {
    return values.map(function (v) { return Math.abs(v) > line; });
  }

  function outlier(root) {
    var stage = $('[data-out-stage]', root);
    var line = $('[data-out-line]', root);
    if (!stage) return;

    var fix = weightFixture();
    var baseHot = hotFlags(fix.w, 1);
    var direct = quantize(fix.w, baseHot, null, null);
    var bodyScale = quantize(fix.w, baseHot, 1, null);
    var balance = smoothShift(fix.w, fix.act, 0.5);
    var hotLine = Math.max(maxAbs(balance.xPeak), maxAbs(balance.wPeak));
    var state = { tab: 'direct', T: 4, alpha: 0, turn: 0 };

    function binsHtml(result, maxN, side) {
      var html = '';
      for (var q = -8; q <= 7; q++) {
        var bi = result.body[q + 8];
        var hi = result.hot[q + 8];
        var n = bi + hi;
        html += '<div class="out-bin" data-q="' + q + '" data-n="' + n + '" data-side="' + side + '">' +
          '<em>' + (n ? String(n) : '') + '</em>' +
          '<div class="out-bar">' +
          '<i class="is-hot" style="height:' + (hi / maxN * 100).toFixed(2) + '%"></i>' +
          '<i class="is-body" style="height:' + (bi / maxN * 100).toFixed(2) + '%"></i>' +
          '</div><span>' + fmt(q, 0) + '</span></div>';
      }
      return '<div class="out-bins-wrap"><div class="out-bins" data-out-bins="' + side + '">' + html + '</div></div>';
    }

    function col(title, sub, result, maxN, side) {
      return '<div class="out-col"><h3>' + title + ' <span>' + sub + '</span></h3>' +
        binsHtml(result, maxN, side) + '</div>';
    }

    function slider(id, label, min, max, step, value, k) {
      return '<div class="out-control"><label for="' + id + '">' + label + '</label>' +
        '<input id="' + id + '" type="range" min="' + min + '" max="' + max + '" step="' + step +
        '" value="' + value + '" data-out-slider="' + k + '">' +
        '<output data-out-readout="' + k + '"></output></div>';
    }

    function stats(items) {
      return '<div class="qv-live">' + items.map(function (it) {
        return '<div><span>' + it[0] + '</span><b data-k="' + it[2] + '">' + it[1] + '</b></div>';
      }).join('') + '</div>';
    }

    function chans(peaks, side, axis) {
      return '<div class="out-chans" data-out-chans="' + side + '">' + peaks.map(function (v, i) {
        var hot = v > hotLine + 1e-6;
        return '<div class="out-chan"><span>' + (i + 1) + '</span>' +
          '<div class="out-track"><i class="' + (hot ? 'is-hot' : '') + '" style="width:' +
          Math.min(100, v / axis * 100).toFixed(2) + '%"></i></div>' +
          '<b data-ch="' + i + '">' + fmt(v, 2) + '</b></div>';
      }).join('') + '</div>';
    }

    var clipSamples = [];
    (function () {
      for (var t = 1; t <= 10.0001; t += 0.1) {
        var tv = Math.round(t * 10) / 10;
        var m = quantize(fix.w, baseHot, null, tv);
        clipSamples.push({ T: tv, body: m.bodyRmse, tail: m.tailMax });
      }
    })();
    var clipBodyMax = 0;
    var clipTailMax = 0;
    clipSamples.forEach(function (d) {
      if (d.body > clipBodyMax) clipBodyMax = d.body;
      if (d.tail > clipTailMax) clipTailMax = d.tail;
    });

    function curve(T) {
      function row(key, maxV, label, color, y0) {
        var nearest = clipSamples[0];
        clipSamples.forEach(function (d) {
          if (Math.abs(d.T - T) < Math.abs(nearest.T - T)) nearest = d;
        });
        var xT = 36 + (T - 1) / 9 * 560;
        var y = y0 + 8 + (1 - (maxV > 0 ? nearest[key] / maxV : 0)) * 36;
        var d = clipSamples.map(function (s, i) {
          var x = 36 + (s.T - 1) / 9 * 560;
          var yy = y0 + 8 + (1 - (maxV > 0 ? s[key] / maxV : 0)) * 36;
          return (i ? 'L' : 'M') + x.toFixed(1) + ',' + yy.toFixed(1);
        }).join('');
        return '<text x="8" y="' + (y0 + 22) + '" font-size="13" fill="#344054">' + label + '</text>' +
          '<path d="' + d + '" fill="none" stroke="' + color + '" stroke-width="1.8"/>' +
          '<line x1="' + xT.toFixed(1) + '" x2="' + xT.toFixed(1) + '" y1="' + y0 + '" y2="' + (y0 + 48) +
          '" stroke="#0b4a7a" stroke-dasharray="3 3" opacity="0.55"/>' +
          '<circle cx="' + xT.toFixed(1) + '" cy="' + y.toFixed(1) + '" r="3.2" fill="' + color + '"/>';
      }
      return '<div class="out-curve"><svg viewBox="0 0 620 108" role="img" aria-label="主体误差与尾部误差随阈值变化">' +
        row('body', clipBodyMax, '主体', '#0b4a7a', 0) +
        row('tail', clipTailMax, '尾部', '#b42318', 54) +
        '</svg></div>';
    }

    function peakCount(result) {
      var m = 1;
      for (var i = 0; i < 16; i++) m = Math.max(m, result.body[i] + result.hot[i]);
      return m;
    }

    function view() {
      var html = '';
      var note = '';
      if (state.tab === 'direct') {
        html = '<div class="out-cols">' +
          col('窄范围参照', '覆盖 ±1，裁剪极值', bodyScale, peakCount(bodyScale), 'before') +
          col('完整范围', '直接覆盖 ±10', direct, peakCount(direct), 'after') +
          '</div>' +
          stats([
            ['直接 scale', fmt(direct.scale, 2), 'scale'],
            ['0 这一格', String(binCount(direct, 0)), 'zero'],
            ['空格子', String(emptyBins(direct)), 'empty'],
            ['主体 RMSE', fmt(direct.bodyRmse, 2), 'rmse']
          ]);
        note = '直接量化的 scale 是 ' + fmt(direct.scale, 2) + '。' +
          binCount(direct, 0) + ' 个权重落在 0 这一格，' + emptyBins(direct) + ' 个格子是空的。';
      } else if (state.tab === 'clip') {
        var clipped = quantize(fix.w, baseHot, null, state.T);
        html = slider('outT', '阈值 T', 1, 10, 0.1, state.T, 'T') +
          '<div class="out-cols">' +
          col('处理前', '直接量化', direct, peakCount(direct), 'before') +
          col('处理后', '裁到 ±' + fmt(state.T, 1), clipped, peakCount(clipped), 'after') +
          '</div>' +
          curve(state.T) +
          stats([
            ['裁掉', String(clipped.clipped), 'clipped'],
            ['格距', fmt(clipped.scale, 2), 'scale'],
            ['主体误差', fmt(clipped.bodyRmse, 2), 'body'],
            ['尾部误差', fmt(clipped.tailMax, 2), 'tail']
          ]);
        note = '裁掉 ' + clipped.clipped + ' 个，格距 ' + fmt(clipped.scale, 2) +
          '。主体误差 ' + fmt(clipped.bodyRmse, 2) + '，尾部误差 ' + fmt(clipped.tailMax, 2) + '。';
      } else if (state.tab === 'smooth') {
        var ends = smoothShift(fix.w, fix.act, 0);
        var ends1 = smoothShift(fix.w, fix.act, 1);
        var now = smoothShift(fix.w, fix.act, state.alpha);
        var axis = Math.max(maxAbs(ends.xPeak), maxAbs(ends.wPeak), maxAbs(ends1.xPeak), maxAbs(ends1.wPeak), 1);
        var hotW = hotFlags(now.w, hotLine);
        var bins = quantize(now.w, hotW, null, null);
        html = slider('outA', 'α', 0, 1, 0.01, state.alpha, 'alpha') +
          '<div class="out-cols">' +
          '<div class="out-col"><h3>激活通道 <span>幅值</span></h3>' + chans(now.xPeak, 'act', axis) + '</div>' +
          '<div class="out-col"><h3>权重通道 <span>幅值</span></h3>' + chans(now.wPeak, 'weight', axis) + '</div>' +
          '</div>' +
          '<div class="out-col" style="margin-top:14px"><h3>权重落入的格子</h3>' +
          binsHtml(bins, peakCount(bins), 'after') + '</div>' +
          stats([
            ['激活峰值', fmt(maxAbs(now.xPeak), 2), 'xpeak'],
            ['权重峰值', fmt(maxAbs(now.wPeak), 2), 'wpeak'],
            ['权重 scale', fmt(bins.scale, 2), 'scale'],
            ['0 这一格', String(binCount(bins, 0)), 'zero']
          ]);
        var same = Math.abs(maxAbs(now.xPeak) - maxAbs(now.wPeak)) <= 1e-6 * Math.max(1, maxAbs(now.xPeak));
        note = '激活峰值 ' + fmt(maxAbs(now.xPeak), 2) + '，权重峰值 ' + fmt(maxAbs(now.wPeak), 2) +
          (same ? '。两侧一样高。' : '。');
      } else {
        var turned = rotateValues(fix.w, state.turn);
        var before = quantize(fix.w, hotFlags(fix.w, hotLine), null, null);
        var after = quantize(turned, hotFlags(turned, hotLine), null, null);
        html = slider('outR', '旋转', 0, 1, 0.01, state.turn, 'turn') +
          '<div class="out-cols">' +
          col('处理前', '未旋转', before, peakCount(before), 'before') +
          col('处理后', '当前角度', after, peakCount(after), 'after') +
          '</div>' +
          stats([
            ['最大绝对值', fmt(maxAbs(turned), 2), 'amax'],
            ['scale', fmt(after.scale, 2), 'scale'],
            ['误差', fmt(after.rmse, 2), 'rmse'],
            ['用到的格子', String(16 - emptyBins(after)), 'used']
          ]);
        note = '最大绝对值 ' + fmt(maxAbs(turned), 2) + '，scale ' + fmt(after.scale, 2) +
          '，误差 ' + fmt(after.rmse, 2) + '。';
      }
      return { html: html, note: note };
    }

    function splitControl(html) {
      if (state.tab === 'direct') return { control: '', rest: html };
      var cut = html.indexOf('</div>') + 6;
      return { control: html.slice(0, cut), rest: html.slice(cut) };
    }

    function render() {
      var built = view();
      var parts = splitControl(built.html);
      stage.innerHTML = parts.control + '<div data-out-body></div>';
      var body = $('[data-out-body]', stage);
      var range = $('[data-out-slider]', stage);
      var readout = $('[data-out-readout]', stage);
      function paint(nextHtml, nextNote, readoutValue) {
        body.innerHTML = nextHtml;
        if (line) line.textContent = nextNote;
        if (readout && readoutValue != null) readout.textContent = readoutValue;
      }
      paint(parts.rest, built.note, range ? (state.tab === 'clip' ? fmt(Number(range.value), 1) : fmt(Number(range.value), 2)) : null);
      if (range) {
        range.addEventListener('input', function () {
          var v = Number(range.value);
          if (state.tab === 'clip') state.T = v;
          else if (state.tab === 'smooth') state.alpha = v;
          else state.turn = v;
          var again = view();
          var againParts = splitControl(again.html);
          paint(againParts.rest, again.note, state.tab === 'clip' ? fmt(v, 1) : fmt(v, 2));
        });
      }
    }

    bindGroup(root, 'data-out-tab', function (tab) {
      state.tab = tab;
      render();
    });
    render();
  }

  /* ======================================================================
     启动
     ====================================================================== */
  function init() {
    $$('[data-viz]').forEach(function (root) {
      var kind = root.getAttribute('data-viz');
      if (kind === 'scheme') scheme(root);
      else if (kind === 'bits') bits(root);
      else if (kind === 'timing') timing(root);
      else if (kind === 'outlier') outlier(root);
    });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init, { once: true });
  } else {
    init();
  }
})(window);
