/* ==========================================================================
   核心概念页交互组件（只在本页加载）
   - scheme：四坐标方案构造器
   - bits：位实验室（INT8 / FP8 E4M3 / MXFP8 / NVFP4 / MXFP4）
   - timing：静态 / 动态统计时机
   - clip：离群值裁剪阈值
   - kv：KV Cache 显存估算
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
  function pct(v, d) { return (v * 100).toFixed(d == null ? 1 : d) + '%'; }
  function makeRand(seed) {
    var s = seed;
    return function () {
      s = (s * 16807) % 2147483647;
      return (s - 1) / 2147483646;
    };
  }
  function gauss(rand) { return (rand() + rand() + rand() + rand() - 2) / 2; }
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
      why: 'Embedding 通常只压权重；查表是访存瓶颈，量化主要省体积。'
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
      why: 'MoE 要按专家分别统计；专家负载不均时，per-group 比 per-tensor 更稳。'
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
          : '只写 W8A8 这类简写无法说明粒度、时序与覆盖范围；补齐四个维度后，方案才可复现。') + '</p>';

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
        list.push('FP8 KV 的引擎支持少于 INT8，部署前先确认。');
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
        risk.textContent = f ? f.risk : '—';
        risk.className = f ? 'is-' + f.riskCls : '';
      }
      if (runtime) runtime.textContent = state.timing === 'dynamic' ? '每批归约' : '0 额外统计';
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
  var INT_SCALE = 1 / 127;
  var E2M1 = [0, 0.5, 1, 1.5, 2, 3, 4, 6];
  var FP8_FIELDS = ['sign', 'exp', 'exp', 'exp', 'exp', 'man', 'man', 'man'];
  var INT8_FIELDS = ['sign', 'int', 'int', 'int', 'int', 'int', 'int', 'int'];
  var FP4_FIELDS = ['sign', 'exp', 'exp', 'man'];
  var NV_BLOCK_SCALES = [0.0625, 0.078125, 0.09375, 0.109375, 0.125, 0.140625, 0.15625, 0.1875, 0.25];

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
  function fp8Value(u) {
    var s = (u >> 7) & 1, e = (u >> 3) & 15, m = u & 7;
    if (e === 15 && m === 7) return NaN;
    var v = e === 0 ? (m / 8) * Math.pow(2, -6) : (1 + m / 8) * Math.pow(2, e - 7);
    return s ? -v : v;
  }
  function e2m1Value(u) {
    var s = (u >> 3) & 1, e = (u >> 1) & 3, m = u & 1;
    var v = e === 0 ? m / 2 : (1 + m / 2) * Math.pow(2, e - 1);
    return s ? -v : v;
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

  function bitCodebook(state) {
    var cfg = bitConfig(state.fmt);
    var mult = 1;
    if (cfg.aux === 'e8m0') {
      var be = state.auxExp;
      if (be >= 255) return [];
      mult = Math.pow(2, be - 127);
    } else if (cfg.aux === 'fp8scale') {
      mult = state.blockScale;
    }
    var out = [];
    var max = Math.pow(2, cfg.bits);
    for (var u = 0; u < max; u++) {
      var v;
      if (cfg.key === 'int8') {
        var code = u < 128 ? u : u - 256;
        v = code * INT_SCALE;
      } else if (cfg.key === 'fp8' || cfg.key === 'mxfp8') {
        v = fp8Value(u);
      } else {
        v = e2m1Value(u);
      }
      if (!isFinite(v)) continue;
      v *= mult;
      out.push({ u: u, bits: intBits(u, cfg.bits), value: v });
    }
    return out;
  }

  function nearestCode(book, w) {
    var best = book[0], dist = Infinity;
    book.forEach(function (e) {
      var d = Math.abs(e.value - w);
      if (d < dist) { dist = d; best = e; }
    });
    return best;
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

    var state = {
      fmt: 'int8',
      w: 0.1173,
      bits: [],
      auxExp: 127,
      blockScale: 0.15625
    };

    function encodeFromW() {
      var book = bitCodebook(state);
      if (!book.length) { state.bits = []; return; }
      var hit = nearestCode(book, state.w);
      state.bits = hit.bits.slice();
    }

    function decodeCurrent() {
      var cfg = bitConfig(state.fmt);
      var u = bitsToU(state.bits);
      var mult = 1;
      if (cfg.aux === 'e8m0') mult = Math.pow(2, state.auxExp - 127);
      else if (cfg.aux === 'fp8scale') mult = state.blockScale;
      var raw;
      if (cfg.key === 'int8') raw = (u < 128 ? u : u - 256) * INT_SCALE;
      else if (cfg.key === 'fp8' || cfg.key === 'mxfp8') raw = fp8Value(u);
      else raw = e2m1Value(u);
      return { u: u, value: raw * mult, raw: raw, nan: !isFinite(raw) };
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
        label.innerHTML = '共享块指数 E8M0 <span class="sub">× 1 / 32 元素</span>';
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
        lab.innerHTML = '块 scale（FP8 E4M3）<span class="sub">× 1 / 16 元素</span>';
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
      var cur = decodeCurrent();
      var book = bitCodebook(state);
      var W = 620, H = 150, X0 = 26, X1 = 596, AX = 92;
      axisHost.innerHTML = '';
      var svg = svgEl('svg', {
        viewBox: '0 0 ' + W + ' ' + H, role: 'img',
        'aria-label': cfg.name + ' 的可表示格点与当前权重吸附位置'
      });
      axisHost.appendChild(svg);

      var dom = state.fmt === 'mxfp4' ? 1.6 : 1.2;
      var x = d3.scaleLinear().domain([-dom, dom]).range([X0, X1]);

      svg.appendChild(svgEl('line', { x1: X0, x2: X1, y1: AX, y2: AX, stroke: '#d0d5dd' }));
      [-1, -0.5, 0, 0.5, 1].forEach(function (v) {
        svg.appendChild(svgEl('line', { x1: x(v), x2: x(v), y1: AX - 4, y2: AX + 4, stroke: '#98a2b3' }));
        svg.appendChild(svgEl('text', {
          x: x(v), y: AX + 20, 'text-anchor': 'middle', 'font-size': 10, fill: '#98a2b3'
        }, v === 0 ? '0' : String(v)));
      });

      var tickOpacity = state.fmt === 'int8' ? 0.28 : 0.42;
      book.forEach(function (e) {
        if (e.value < -dom || e.value > dom) return;
        svg.appendChild(svgEl('line', {
          x1: x(e.value), x2: x(e.value), y1: AX - 8, y2: AX + 8,
          stroke: '#0e7c86', 'stroke-width': 1, opacity: tickOpacity
        }));
      });

      svg.appendChild(svgEl('text', { x: X0, y: 18, 'font-size': 10.5, fill: '#6b7889' }, '刻度表示该格式可表示的数值；格点越密，量化误差越小'));
      svg.appendChild(svgEl('text', { x: X1, y: 18, 'font-size': 10, fill: '#98a2b3', 'text-anchor': 'end' }, cfg.name));

      var xw = x(clamp(state.w, -dom, dom));
      var xd = x(clamp(cur.value, -dom, dom));
      svg.appendChild(svgEl('line', {
        x1: xw, x2: xw, y1: 48, y2: AX, stroke: '#0b4a7a',
        'stroke-dasharray': '3 3', opacity: .55
      }));
      svg.appendChild(svgEl('line', {
        x1: xw, x2: xd, y1: AX, y2: AX, stroke: '#b42318',
        'stroke-width': 3, 'stroke-linecap': 'round'
      }));
      svg.appendChild(svgEl('circle', {
        cx: xw, cy: 44, r: 5, fill: '#fff', stroke: '#0b4a7a', 'stroke-width': 1.8
      }));
      svg.appendChild(svgEl('text', {
        x: xw, y: 33, 'text-anchor': 'middle', 'font-size': 10, fill: '#0b4a7a'
      }, 'w'));
      svg.appendChild(svgEl('circle', {
        cx: xd, cy: AX, r: 4.6, fill: '#0e7c86', stroke: '#fff', 'stroke-width': 1.4
      }));
    }

    function renderReadouts() {
      var cfg = bitConfig(state.fmt);
      var cur = decodeCurrent();
      var err = cur.value - state.w;
      var code = $('[data-bit-code]', root);
      var deq = $('[data-bit-deq]', root);
      var errOut = $('[data-bit-err]', root);
      var count = $('[data-bit-count]', root);
      var range = $('[data-bit-range]', root);
      if (wOut) wOut.textContent = fmt(state.w, 4);
      if (code) {
        if (cur.nan) code.textContent = 'NaN';
        else if (state.fmt === 'int8') {
          code.textContent = 'q = ' + (cur.u < 128 ? cur.u : cur.u - 256) + ' · 0x' + cur.u.toString(16).toUpperCase();
        } else {
          code.textContent = '0x' + cur.u.toString(16).toUpperCase() + ' · ' + cur.u;
        }
      }
      if (deq) deq.textContent = cur.nan ? 'NaN' : fmt(cur.value, 5);
      if (errOut) {
        errOut.textContent = cur.nan ? '—' : sign(err, 5);
        errOut.classList.toggle('is-bad', Math.abs(err) > 1e-9);
      }
      if (count) count.textContent = String(bitCodebook(state).length);
      if (range) {
        if (cfg.aux) {
          var maxAbs = d3.max(bitCodebook(state), function (e) { return Math.abs(e.value); }) || 0;
          range.textContent = '±' + fmt(maxAbs, maxAbs >= 10 ? 0 : 4).replace(MINUS, '');
        } else {
          range.textContent = cfg.range;
        }
      }
      renderCompare(err);
    }

    function renderCompare(err) {
      if (!compareHost) return;
      var keys = ['int8', 'fp8', 'nvfp4', 'mxfp8', 'mxfp4'];
      var items = keys.map(function (k) {
        var auxExp = state.fmt === k ? state.auxExp : (k === 'mxfp4' ? 125 : 127);
        var s = { fmt: k, w: state.w, auxExp: auxExp, blockScale: state.blockScale };
        var book = bitCodebook(s);
        var hit = book.length ? nearestCode(book, state.w) : null;
        return { k: k, deq: hit ? hit.value : NaN, err: hit ? hit.value - state.w : NaN };
      });
      var maxErr = d3.max(items, function (d) { return Math.abs(d.err) || 0; }) || 1e-9;
      compareHost.innerHTML = items.map(function (d) {
        var w = Math.max(2, Math.round(Math.abs(d.err) / maxErr * 100));
        return '<div class="bit-cmp' + (d.k === state.fmt ? ' is-current' : '') + '">' +
          '<span class="k">' + bitConfig(d.k).name + '</span>' +
          '<b>' + (isFinite(d.deq) ? fmt(d.deq, 5) : 'NaN') + '</b>' +
          '<div class="bar"><i style="width:' + w + '%"></i></div>' +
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
        if (state.fmt === 'mxfp4') state.auxExp = 125;
        else state.auxExp = 127;
        encodeFromW();
        renderAux();
        render();
      });
    });

    if (slider) {
      slider.addEventListener('input', function () {
        state.w = Number(slider.value) / 1000;
        encodeFromW();
        render();
      });
    }

    var cfg0 = bitConfig(state.fmt);
    state.bits = intBits(0, cfg0.bits);
    encodeFromW();
    renderAux();
    render();
  }

  /* ======================================================================
     04 统计时机
     ====================================================================== */
  function timing(root) {
    var host = $('[data-tm-compare]', root);
    if (!host) return;

    var data = [
      [0.12, -0.28, 0.44, -0.11, 0.31, -0.52, 0.08, 0.61, -0.35, 0.19, -0.07, 0.26],
      [0.15, -0.22, 0.38, -0.09, 0.27, -0.48, 0.11, 0.95, -0.31, 0.21, -0.05, 0.24],
      [0.10, -0.31, 0.41, -0.13, 0.29, -0.45, 0.06, 0.33, -0.38, 0.17, -0.09, 0.22]
    ];

    function scaleOf(arr) {
      return d3.max(arr, function (v) { return Math.abs(v); }) / 127;
    }
    var globalScale = scaleOf([].concat.apply([], data));
    var tokenScales = data.map(scaleOf);
    var maxScale = d3.max(tokenScales) || globalScale;

    function gridPx(scale) {
      return (7 + (scale / maxScale) * 9).toFixed(1) + 'px';
    }

    function dotsHtml(arr) {
      return arr.map(function (v) {
        var x = ((v + 1) / 2) * 100;
        var cls = Math.abs(v) > 0.9 ? ' is-outlier' : '';
        return '<i class="tm-dot' + cls + '" style="left:' + x.toFixed(2) + '%"></i>';
      }).join('');
    }

    function stepsHtml(steps) {
      return steps.map(function (s) {
        return '<div class="tm-step' + (s.free ? ' free' : ' cost') + '">' +
          '<b>' + s.t + '</b><span>' + s.s + '</span></div>';
      }).join('<i class="tm-arrow" aria-hidden="true">→</i>');
    }

    function panel(mode) {
      var isStatic = mode === 'static';
      var steps = isStatic ? [
        { t: '校准数据', s: '离线样本' },
        { t: '统计 min/max', s: '一次' },
        { t: '冻结 scale', s: '随权重保存' },
        { t: '推理', s: '直接乘加，无额外统计', free: true }
      ] : [
        { t: '本 token 激活', s: '输入相关' },
        { t: '在线统计', s: '一次归约' },
        { t: '本 token scale', s: '不落盘' },
        { t: '计算', s: '多一次归约' }
      ];

      var rows = data.map(function (arr, i) {
        var scale = isStatic ? globalScale : tokenScales[i];
        var outlier = i === 1 ? '<em>离群</em>' : '';
        return '<div class="tm-token">' +
          '<span class="lab">token ' + (i + 1) + outlier + '</span>' +
          '<div class="tm-track" style="--grid:' + gridPx(scale) + '">' + dotsHtml(arr) + '</div>' +
          '<span class="tm-scale-pill">格距 ' + scale.toFixed(4) + '</span>' +
          '</div>';
      }).join('');

      var caption = isStatic
        ? '<b>共用同一个 scale：</b>token 2 的离群值把 scale 撑大，token 1 / 3 也被迫使用粗格距。'
        : '<b>每个 token 独立 scale：</b>token 2 的离群值只影响自己的 scale，token 1 / 3 仍用细格距。';

      return '<section class="tm-panel' + (isStatic ? '' : ' is-dynamic') + '">' +
        '<header class="tm-panel-head">' +
        '<b>' + (isStatic ? '静态' : '动态') + '</b>' +
        '<span>' + (isStatic ? '一次校准，所有 token 共用同一个 scale' : '每个 token 独立统计，各用独立 scale') + '</span>' +
        '<em>' + (isStatic ? '1 个 scale' : '3 个 scale') + '</em>' +
        '</header>' +
        '<div class="tm-steps">' + stepsHtml(steps) + '</div>' +
        '<div class="tm-token-list">' + rows + '</div>' +
        '<p class="tm-caption">' + caption + '</p>' +
        '</section>';
    }

    host.innerHTML = panel('static') + panel('dynamic');
  }

  /* ======================================================================
     06 离群值裁剪
     ====================================================================== */
  function clip(root) {
    var host = $('[data-clip-canvas]', root);
    var slider = $('[data-clip-slider]', root);
    var tOut = $('[data-clip-t]', root);
    if (!host) return;

    var state = { bits: 8, T: 5 };
    var rand = makeRand(20261103);
    var vals = [];
    for (var i = 0; i < 320; i++) vals.push(Math.abs(gauss(rand) * 0.78));
    vals = vals.map(function (v) { return Math.min(v, 3.6); });
    vals.push(4.6, 5.3, 6.4, 9.2, 10.4);

    function metrics(T) {
      var qmax = Math.pow(2, state.bits - 1) - 1;
      var scale = T / qmax;
      var errs = vals.map(function (v) {
        var clipped = Math.min(v, T);
        var code = Math.round(clipped / scale);
        var deq = code * scale;
        return { v: v, deq: deq, err: deq - v, clipped: v > T };
      });
      var body = errs.filter(function (e) { return !e.clipped; });
      var tail = errs.filter(function (e) { return e.clipped; });
      function rmse(arr) {
        if (!arr.length) return 0;
        return Math.sqrt(d3.sum(arr, function (e) { return e.err * e.err; }) / arr.length);
      }
      return {
        errs: errs, scale: scale, body: rmse(body), tailRMSE: rmse(tail),
        tailMax: d3.max(tail, function (e) { return Math.abs(e.err); }) || 0,
        count: tail.length
      };
    }

    function draw() {
      var m = metrics(state.T);
      var W = 700, H = 322;
      var BODY_X0 = 46, BODY_X1 = 432, TAIL_X0 = 474, TAIL_X1 = 676;
      var TOP = 30, BOT = 148, CURVE_TOP = 192, CURVE_BOT = 276;

      host.innerHTML = '';
      var svg = svgEl('svg', { viewBox: '0 0 ' + W + ' ' + H, role: 'img', 'aria-label': '离群值裁剪阈值与主体 / 尾部误差的权衡' });
      host.appendChild(svg);

      var bodyBin = 34;
      var bodyW = (BODY_X1 - BODY_X0) / bodyBin;
      var bodyCounts = new Array(bodyBin).fill(0);
      vals.forEach(function (v) {
        if (v <= 4.2) {
          var bi = Math.min(bodyBin - 1, Math.floor(v / 4.2 * bodyBin));
          bodyCounts[bi]++;
        }
      });
      var yBody = d3.scaleLinear().domain([0, d3.max(bodyCounts) || 1]).range([BOT, TOP]);
      var bodyX = d3.scaleLinear().domain([0, 4.2]).range([BODY_X0, BODY_X1]);
      var tailX = d3.scaleLinear().domain([4.2, 11]).range([TAIL_X0, TAIL_X1]);

      /* 被裁剪区域底色 */
      if (state.T <= 4.2) {
        svg.appendChild(svgEl('rect', {
          x: bodyX(state.T), y: TOP - 4, width: BODY_X1 - bodyX(state.T), height: BOT - TOP + 4,
          fill: '#fef3f2', opacity: .7
        }));
        svg.appendChild(svgEl('rect', {
          x: TAIL_X0, y: TOP - 4, width: TAIL_X1 - TAIL_X0, height: BOT - TOP + 4,
          fill: '#fef3f2', opacity: .7
        }));
      } else {
        svg.appendChild(svgEl('rect', {
          x: tailX(state.T), y: TOP - 4, width: TAIL_X1 - tailX(state.T), height: BOT - TOP + 4,
          fill: '#fef3f2', opacity: .7
        }));
      }

      bodyCounts.forEach(function (n, i) {
        var x0 = BODY_X0 + i * bodyW;
        var center = (i + 0.5) / bodyBin * 4.2;
        svg.appendChild(svgEl('rect', {
          x: x0 + 1, y: yBody(n), width: Math.max(1, bodyW - 2), height: BOT - yBody(n),
          rx: 2, fill: center > state.T ? '#e97d74' : '#a9cbe3'
        }));
      });

      /* 尾部元素用点阵单独纵轴，避免被主体数量淹没 */
      var tailVals = vals.filter(function (v) { return v > 4.2; }).sort(function (a, b) { return b - a; });
      svg.appendChild(svgEl('line', { x1: TAIL_X0, x2: TAIL_X1, y1: BOT, y2: BOT, stroke: '#d0d5dd' }));
      tailVals.forEach(function (v, i) {
        var level = i % 5;
        var x = tailX(v);
        var y = BOT - 10 - level * 13;
        svg.appendChild(svgEl('line', {
          x1: x, x2: x, y1: BOT, y2: y, stroke: '#e97d74', 'stroke-width': 1, opacity: .45
        }));
        svg.appendChild(svgEl('circle', {
          cx: x, cy: y, r: 4, fill: v > state.T ? '#b42318' : '#e97d74',
          stroke: '#fff', 'stroke-width': 1.2
        }));
      });
      svg.appendChild(svgEl('text', {
        x: TAIL_X1, y: TOP + 8, 'text-anchor': 'end', 'font-size': 9, fill: '#98a2b3'
      }, '尾部单独纵轴 · 每个点 = 1 个元素'));

      svg.appendChild(svgEl('line', { x1: BODY_X0, x2: BODY_X1, y1: BOT, y2: BOT, stroke: '#d0d5dd' }));
      [0, 1, 2, 3, 4].forEach(function (v) {
        svg.appendChild(svgEl('text', { x: bodyX(v), y: BOT + 16, 'text-anchor': 'middle', 'font-size': 9.5, fill: '#98a2b3' }, String(v)));
      });
      [4, 6, 8, 10].forEach(function (v) {
        svg.appendChild(svgEl('text', { x: tailX(v), y: BOT + 16, 'text-anchor': 'middle', 'font-size': 9.5, fill: '#98a2b3' }, String(v)));
      });
      svg.appendChild(svgEl('text', { x: (BODY_X0 + BODY_X1) / 2, y: BOT + 32, 'text-anchor': 'middle', 'font-size': 9.5, fill: '#98a2b3' }, '主体分布'));
      svg.appendChild(svgEl('text', { x: (TAIL_X0 + TAIL_X1) / 2, y: BOT + 32, 'text-anchor': 'middle', 'font-size': 9.5, fill: '#98a2b3' }, '尾部离群值'));

      svg.appendChild(svgEl('path', {
        d: 'M' + (BODY_X1 + 4) + ',84 l12,-12 M' + (BODY_X1 + 4) + ',84 l12,12 M' + (TAIL_X0 - 4) + ',84 l-12,-12 M' + (TAIL_X0 - 4) + ',84 l-12,12',
        stroke: '#98a2b3', fill: 'none', 'stroke-width': 1.2
      }));

      var tx = state.T <= 4.2 ? bodyX(state.T) : tailX(state.T);
      svg.appendChild(svgEl('line', {
        x1: tx, x2: tx, y1: TOP - 4, y2: BOT, stroke: '#0b4a7a',
        'stroke-width': 1.4, 'stroke-dasharray': '4 3'
      }));
      svg.appendChild(svgEl('text', {
        x: tx, y: TOP - 12, 'text-anchor': 'middle', 'font-size': 10, fill: '#0b4a7a'
      }, 'T = ' + state.T.toFixed(1)));

      /* 两条权衡曲线：各自归一化，只看趋势 */
      var samples = d3.range(1.5, 11.001, 0.1).map(function (T) {
        var mm = metrics(T);
        return { T: T, body: mm.body, tail: mm.tailMax };
      });
      var bodyMax = d3.max(samples, function (d) { return d.body; }) || 1;
      var tailMax = d3.max(samples, function (d) { return d.tail; }) || 1;
      var cx = d3.scaleLinear().domain([1.5, 11]).range([BODY_X0, TAIL_X1]);
      var cy = d3.scaleLinear().domain([0, 1]).range([CURVE_BOT, CURVE_TOP]);
      var bodyLine = d3.line().x(function (d) { return cx(d.T); }).y(function (d) { return cy(d.body / bodyMax); });
      var tailLine = d3.line().x(function (d) { return cx(d.T); }).y(function (d) { return cy(d.tail / tailMax); });

      svg.appendChild(svgEl('line', { x1: BODY_X0, x2: TAIL_X1, y1: CURVE_BOT, y2: CURVE_BOT, stroke: '#eef1f6' }));
      svg.appendChild(svgEl('path', { d: bodyLine(samples), fill: 'none', stroke: '#0b4a7a', 'stroke-width': 1.6 }));
      svg.appendChild(svgEl('path', { d: tailLine(samples), fill: 'none', stroke: '#b42318', 'stroke-width': 1.6 }));

      var crossing = samples.reduce(function (a, b) {
        return Math.abs(b.body / bodyMax - b.tail / tailMax) < Math.abs(a.body / bodyMax - a.tail / tailMax) ? b : a;
      });
      var crossY = (crossing.body / bodyMax + crossing.tail / tailMax) / 2;
      svg.appendChild(svgEl('circle', { cx: cx(crossing.T), cy: cy(crossY), r: 3.2, fill: '#1d7a4c' }));
      svg.appendChild(svgEl('text', {
        x: cx(crossing.T) + 6, y: cy(crossY) - 6, 'font-size': 9.5, fill: '#1d7a4c'
      }, '平衡点 ≈ ' + crossing.T.toFixed(1)));

      var current = samples.reduce(function (a, b) {
        return Math.abs(b.T - state.T) < Math.abs(a.T - state.T) ? b : a;
      });
      svg.appendChild(svgEl('line', {
        x1: cx(state.T), x2: cx(state.T), y1: CURVE_TOP - 6, y2: CURVE_BOT,
        stroke: '#0b4a7a', 'stroke-width': 1, 'stroke-dasharray': '3 3', opacity: .55
      }));
      svg.appendChild(svgEl('circle', {
        cx: cx(state.T), cy: cy(current.body / bodyMax), r: 3.2, fill: '#0b4a7a'
      }));
      svg.appendChild(svgEl('circle', {
        cx: cx(state.T), cy: cy(current.tail / tailMax), r: 3.2, fill: '#b42318'
      }));

      svg.appendChild(svgEl('text', { x: BODY_X0, y: CURVE_TOP - 8, 'font-size': 9.5, fill: '#0b4a7a' }, '主体 RMSE'));
      svg.appendChild(svgEl('text', { x: BODY_X0 + 74, y: CURVE_TOP - 8, 'font-size': 9.5, fill: '#b42318' }, '尾部最大误差'));
      svg.appendChild(svgEl('text', { x: TAIL_X1, y: CURVE_TOP - 8, 'text-anchor': 'end', 'font-size': 9, fill: '#98a2b3' }, '各自归一化 · 只看趋势'));
      svg.appendChild(svgEl('text', { x: TAIL_X1, y: CURVE_BOT + 14, 'text-anchor': 'end', 'font-size': 9.5, fill: '#98a2b3' }, '阈值 T'));

      var live = $('[data-clip-live]', root);
      if (live) {
        live.querySelector('[data-l="body"]').textContent = m.body.toFixed(4);
        live.querySelector('[data-l="tail"]').textContent = m.tailMax.toFixed(4);
        live.querySelector('[data-l="scale"]').textContent = m.scale.toFixed(5);
        live.querySelector('[data-l="count"]').textContent = m.count + ' / ' + vals.length;
      }
      if (tOut) tOut.textContent = state.T.toFixed(1);
    }

    if (slider) {
      slider.addEventListener('input', function () {
        state.T = Number(slider.value);
        draw();
      });
    }
    bindGroup(root, 'data-clip-bits', function (b) {
      state.bits = Number(b);
      draw();
    });
    draw();
  }

  /* ======================================================================
     08 KV Cache 计算器
     ====================================================================== */
  function kv(root) {
    var host = $('[data-kv-chart]', root);
    var formula = $('[data-kv-formula]', root);
    var sInput = $('[data-kv-s]', root);
    var sOut = $('[data-kv-s-out]', root);
    var bInput = $('[data-kv-batch]', root);
    var bOut = $('[data-kv-batch-out]', root);
    if (!host) return;

    var MODELS = {
      qwen7b: { label: '7B 级', L: 28, H: 4, d: 128, weights: 14, note: '28 层 · 4 KV 头' },
      qwen32b: { label: '32B 级', L: 64, H: 8, d: 128, weights: 64, note: '64 层 · 8 KV 头' },
      llama70b: { label: '70B 级', L: 80, H: 8, d: 128, weights: 140, note: '80 层 · 8 KV 头' }
    };
    var state = { model: 'qwen32b', S: 32768, batch: 1, bytes: 2 };

    function kvAt(S) {
      var m = MODELS[state.model];
      return 2 * m.L * m.H * m.d * S * state.batch * state.bytes / 1e9;
    }
    function fmtS(S) {
      return S >= 1024 ? Math.round(S / 1024) + 'K' : String(S);
    }

    function gbText(v) {
      if (Math.abs(v) >= 10) return v.toFixed(0);
      return v.toFixed(1);
    }

    function draw() {
      var m = MODELS[state.model];
      var marks = [4096, 16384, 32768, 131072];
      var rows = marks.map(function (S) { return { S: S, current: S === state.S }; });
      if (marks.indexOf(state.S) < 0) {
        rows.push({ S: state.S, current: true });
        rows.sort(function (a, b) { return a.S - b.S; });
      }
      var kept = m.weights / 2;
      var maxEnd = m.weights;
      rows.forEach(function (row) { maxEnd = Math.max(maxEnd, kept + kvAt(row.S)); });
      maxEnd *= 1.08;

      var n = rows.length;
      var rowH = 42;
      var top = 48;
      var X0 = 168, X1 = 960;
      var W = 1060;
      var H = top + n * rowH + 46;
      host.innerHTML = '';
      var svg = svgEl('svg', {
        viewBox: '0 0 ' + W + ' ' + H,
        role: 'img',
        'aria-label': '量化后的固定权重与随序列变长的 KV 显存，横条对比'
      });
      host.appendChild(svg);

      var x = d3.scaleLinear().domain([0, maxEnd]).range([X0, X1]);
      var ticks = d3.ticks(0, maxEnd, 4);
      ticks.forEach(function (g) {
        svg.appendChild(svgEl('line', {
          x1: x(g), x2: x(g), y1: 32, y2: top + n * rowH - 8, stroke: '#eef1f5'
        }));
        svg.appendChild(svgEl('text', {
          x: x(g), y: 24, 'text-anchor': 'middle', 'font-size': 10.5, fill: '#98a2b3'
        }, gbText(g)));
      });
      svg.appendChild(svgEl('text', {
        x: X1, y: 24, 'text-anchor': 'end', 'font-size': 10.5, fill: '#98a2b3'
      }, 'GB'));

      var lineX = x(m.weights);

      rows.forEach(function (row, i) {
        var y = top + i * rowH;
        var kv = kvAt(row.S);
        var barY = y + 8;
        var barH = 22;
        if (row.current) {
          svg.appendChild(svgEl('rect', {
            x: 12, y: y + 2, width: W - 24, height: rowH - 4, rx: 6, fill: '#f4f8fb'
          }));
        }
        svg.appendChild(svgEl('text', {
          x: X0 - 14, y: barY + 15, 'text-anchor': 'end',
          'font-size': 12, 'font-weight': row.current ? 650 : 500,
          fill: row.current ? '#101828' : '#344054'
        }, fmtS(row.S) + (row.current ? ' · 当前' : '')));

        var wEnd = x(kept);
        var kEnd = x(kept + kv);
        svg.appendChild(svgEl('rect', {
          x: X0, y: barY, width: Math.max(1, wEnd - X0), height: barH, rx: 3, fill: '#0b4a7a'
        }));
        if (kv > 0) {
          svg.appendChild(svgEl('rect', {
            x: wEnd, y: barY, width: Math.max(1, kEnd - wEnd), height: barH, rx: 3, fill: '#9fd2d6'
          }));
        }
        if (wEnd - X0 > 52) {
          svg.appendChild(svgEl('text', {
            x: X0 + (wEnd - X0) / 2, y: barY + 15, 'text-anchor': 'middle',
            'font-size': 11, fill: '#fff'
          }, '权重 ' + gbText(kept)));
        }
        if (kEnd - wEnd > 46) {
          svg.appendChild(svgEl('text', {
            x: wEnd + (kEnd - wEnd) / 2, y: barY + 15, 'text-anchor': 'middle',
            'font-size': 11, fill: '#073b3f'
          }, 'KV ' + gbText(kv)));
        }
        svg.appendChild(svgEl('text', {
          x: kEnd + 8, y: barY + 15, 'font-size': 12.5, 'font-weight': 650, fill: '#101828'
        }, gbText(kept + kv) + ' GB'));
      });

      svg.appendChild(svgEl('line', {
        x1: lineX, x2: lineX, y1: 30, y2: top + n * rowH - 8,
        stroke: '#b42318', 'stroke-width': 1.15, 'stroke-dasharray': '4 3'
      }));
      svg.appendChild(svgEl('text', {
        x: lineX > X1 - 130 ? lineX - 6 : lineX + 6, y: 42,
        'text-anchor': lineX > X1 - 130 ? 'end' : 'start',
        'font-size': 10.5, fill: '#b42318'
      }, 'FP16 权重 ' + m.weights + ' GB'));

      var legY = top + n * rowH + 16;
      svg.appendChild(svgEl('rect', { x: X0, y: legY, width: 10, height: 10, rx: 2, fill: '#0b4a7a' }));
      svg.appendChild(svgEl('text', {
        x: X0 + 16, y: legY + 9, 'font-size': 10.5, fill: '#667085'
      }, '量化后权重（FP16 的一半，固定）'));
      svg.appendChild(svgEl('rect', { x: X0 + 230, y: legY, width: 10, height: 10, rx: 2, fill: '#9fd2d6' }));
      svg.appendChild(svgEl('text', {
        x: X0 + 246, y: legY + 9, 'font-size': 10.5, fill: '#667085'
      }, 'KV（随序列、batch、精度变化）'));
      svg.appendChild(svgEl('line', {
        x1: X0 + 470, x2: X0 + 486, y1: legY + 5, y2: legY + 5,
        stroke: '#b42318', 'stroke-width': 1.15, 'stroke-dasharray': '3 2'
      }));
      svg.appendChild(svgEl('text', {
        x: X0 + 492, y: legY + 9, 'font-size': 10.5, fill: '#667085'
      }, 'FP16 权重'));

      var cur = kvAt(state.S);
      var tokenKB = 2 * m.L * m.H * m.d * state.bytes / 1024;
      if (formula) {
        formula.innerHTML = 'KV ≈ 2 × L × H<sub>kv</sub> × d<sub>head</sub> × S × B × bytes = ' +
          '2 × <b>' + m.L + '</b> × <b>' + m.H + '</b> × <b>' + m.d + '</b> × <b>' + fmtS(state.S) +
          '</b> × <b>' + state.batch + '</b> × <b>' + state.bytes + ' B</b> = <b>' + cur.toFixed(2) + ' GB</b>';
      }
      var live = $('[data-kv-live]', root);
      if (live) {
        live.querySelector('[data-l="kv"]').textContent = cur.toFixed(2) + ' GB';
        live.querySelector('[data-l="token"]').textContent = tokenKB.toFixed(0) + ' KB';
        live.querySelector('[data-l="weights"]').textContent = m.weights + ' GB';
        live.querySelector('[data-l="ratio"]').textContent = (cur / m.weights * 100).toFixed(1) + '%';
      }
    }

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
    bindGroup(root, 'data-kv-model', function (m) {
      state.model = m;
      draw();
    });
    bindGroup(root, 'data-kv-bytes', function (b) {
      state.bytes = Number(b);
      draw();
    });

    if (sOut) sOut.textContent = fmtS(state.S);
    if (bOut) bOut.textContent = String(state.batch);
    draw();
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
      else if (kind === 'clip') clip(root);
      else if (kind === 'kv') kv(root);
    });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init, { once: true });
  } else {
    init();
  }
})(window);
