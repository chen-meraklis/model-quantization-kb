/* ==========================================================================
   方法与机制 — 交互渲染
   传统 script（IIFE）。md2 补偿位置点阵与 md6 元数据解剖均由页内 JSON 驱动，
   明细表同源渲染进 details.fold，避免页内二次手写。curated 文本含 <code>/<a>，
   按可信数据处理；算法名等纯文本一律转义。
   ========================================================================== */
(function () {
  'use strict';

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function $(s, r) { return (r || document).querySelector(s); }
  function $$(s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); }
  function el(id) { return document.getElementById(id); }
  function readJson(id) {
    var node = el(id);
    if (!node) return null;
    try { return JSON.parse(node.textContent); } catch (e) { return null; }
  }

  /* ---------------- md2 补偿位置点阵 ---------------- */
  function initMd2() {
    var data = readJson('md2Data');
    var host = $('[data-md="matrix"]');
    if (!data || !host) return;
    var stages = data.stages, algos = data.algos;
    var selected = 0;

    var grid = '<div class="md-matrix-scroll"><div class="md-matrix-grid" role="grid" aria-label="算法误差补偿位置点阵">';
    grid += '<div role="columnheader">算法 ＼ 阶段</div>';
    stages.forEach(function (s) { grid += '<div class="md-stage-h" role="columnheader">' + esc(s) + '</div>'; });
    algos.forEach(function (a, i) {
      grid += '<div class="md-algo-cell" role="rowheader" data-i="' + i + '">' +
        '<button class="md-algo-btn" type="button" data-i="' + i + '" aria-pressed="false"><b>' + esc(a.name) + '</b><span>' + esc(a.en) + '</span></button></div>';
      a.s.forEach(function (v) {
        grid += '<div class="md-dot-cell" role="gridcell"><span class="md-dot s' + v + '"></span></div>';
      });
    });
    grid += '</div></div>';
    grid += '<div class="md-matrix-legend">' +
      '<span class="lg"><span class="md-dot s0"></span>不涉及</span>' +
      '<span class="lg"><span class="md-dot s1"></span>相关</span>' +
      '<span class="lg"><span class="md-dot s2"></span>主要补偿位置</span>' +
      '<span class="tip">强度为示意，完整做法见下方明细</span></div>';
    grid += '<div class="md-inspector" data-md="inspector" aria-live="polite"></div>';
    host.innerHTML = grid;

    var insp = $('[data-md="inspector"]', host);
    function renderInspector() {
      var a = algos[selected];
      var link = a.href ? '<a class="badge ghost" href="' + esc(a.href) + '">条目详情 →</a>' : '';
      insp.innerHTML = '<div class="md-insp-head"><h3>' + esc(a.name) + '</h3><span class="badge cat">' + esc(a.en) + '</span>' + link + '</div>' +
        '<div class="md-insp-grid">' +
        '<div class="md-fact"><div class="md-fact-k">补偿位置与做法</div><p>' + a.method + '</p></div>' +
        '<div class="md-fact"><div class="md-fact-k">主要成本来源</div><p>' + a.cost + '</p></div>' +
        '<div class="md-fact is-warn"><div class="md-fact-k">前提 / 失效边界</div><p>' + a.limit + '</p></div>' +
        '</div>';
    }
    function select(i) {
      selected = i;
      $$('.md-algo-cell', host).forEach(function (c) {
        var on = Number(c.getAttribute('data-i')) === i;
        c.classList.toggle('is-active', on);
        $('.md-algo-btn', c).setAttribute('aria-pressed', on ? 'true' : 'false');
      });
      renderInspector();
    }
    host.addEventListener('click', function (e) {
      var btn = e.target.closest('.md-algo-btn');
      if (btn) select(Number(btn.getAttribute('data-i')));
    });
    host.addEventListener('keydown', function (e) {
      if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
      var btn = e.target.closest('.md-algo-btn');
      if (!btn) return;
      e.preventDefault();
      var next = (Number(btn.getAttribute('data-i')) + (e.key === 'ArrowDown' ? 1 : algos.length - 1)) % algos.length;
      select(next);
      $('.md-algo-btn[data-i="' + next + '"]', host).focus();
    });
    select(0);

    var fold = $('[data-md="md2fold"]');
    if (fold) {
      var t = '<div class="table-wrap"><table><thead><tr><th>算法</th><th>补偿位置与做法</th><th>主要成本来源</th><th>前提 / 失效边界</th></tr></thead><tbody>';
      algos.forEach(function (a) {
        var name = a.href ? '<a href="' + esc(a.href) + '">' + esc(a.name) + '</a>' : esc(a.name);
        t += '<tr><td><strong>' + name + '</strong><br><span class="small muted">' + esc(a.en) + '</span></td><td>' + a.method + '</td><td>' + a.cost + '</td><td>' + a.limit + '</td></tr>';
      });
      fold.innerHTML = t + '</tbody></table></div>';
    }
  }

  /* ---------------- md2 GPTQ 机制图解步进 ---------------- */
  function initGptqViz() {
    var root = $('[data-gptq]');
    if (!root) return;
    var steps = [
      { t: 'RTN 基线', x: 'RTN 把每个权重独立舍入到最近格点；单行示例中四个 +0.4 误差没有人接手，输出总和偏离 −1.6。' },
      { t: '第 1 步：校准集前向传播', x: '先用代表性校准样本跑前向传播，收集目标线性层的输入激活 X；它不是训练标签，而是衡量各输入通道重要性的证据。' },
      { t: '第 2 步：统计 Hessian 近似', x: '用 H = 2XXᵀ + λI 近似输出对权重误差的敏感程度。λ 是对角阻尼，用来缓解病态矩阵；H 同时描述通道强弱与列间相关性。' },
      { t: '第 3 步：预计算逆矩阵分解', x: '对 H⁻¹ 做一次 Cholesky 类分解。后续每量化一列，都复用这份分解来回答：剩下哪些列最应该接住当前误差。' },
      { t: '第 4 步：按块逐列量化', x: '权重列被分成已经量化、当前块、后续自由列三段。当前列量化后先更新块内剩余列，避免每一步都对整张矩阵做昂贵写回。' },
      { t: '第 5 步：第一列误差被后续列接手', x: '教学示例中 1.4 → 1 使输出少 0.4；GPTQ 不丢弃这个缺口，而是按 H⁻¹ 的列相关性把 +0.4 补偿写回尚未量化的列。' },
      { t: '第 6 步：补偿继续传递', x: '后续列先接收补偿再取整，例如第二列从 1.4 调整到 1.8 后量化为 2。亏欠与过量会在列间交替抵消，不再单向累积。' },
      { t: '第 7 步：看最终偏差', x: '这个玩具行最终变成 [1,2,1,2]，总和偏差只有 +0.4；RTN 为 −1.6。数值只是机制示例，不代表真实模型精度收益。' }
    ];
    var parts = $$('[data-part]', root);
    var prev = $('[data-gptq-prev]', root);
    var next = $('[data-gptq-next]', root);
    var play = $('[data-gptq-play]', root);
    var count = $('[data-gptq-count]', root);
    var title = $('[data-gptq-step-title]', root);
    var text = $('[data-gptq-step-text]', root);
    var current = 0;
    var timer = null;
    var reduced = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    var playLabel = reduced ? '看结果' : '播放';

    function stop() {
      if (timer) window.clearInterval(timer);
      timer = null;
      if (play) play.textContent = playLabel;
    }
    function setStep(i) {
      current = Math.max(0, Math.min(steps.length - 1, i));
      root.setAttribute('data-step', String(current));
      parts.forEach(function (part) {
        var n = Number(part.getAttribute('data-part'));
        part.classList.toggle('is-active', n === current);
        part.classList.toggle('is-seen', n < current);
      });
      title.textContent = steps[current].t;
      text.textContent = steps[current].x;
      count.textContent = (current + 1) + ' / ' + steps.length;
      prev.setAttribute('aria-disabled', current === 0 ? 'true' : 'false');
      next.setAttribute('aria-disabled', current === steps.length - 1 ? 'true' : 'false');
      if (current === steps.length - 1) stop();
    }
    function go(delta) {
      var target = current + delta;
      if (target < 0 || target >= steps.length) return;
      stop();
      setStep(target);
    }

    prev.addEventListener('click', function () { go(-1); });
    next.addEventListener('click', function () { go(1); });
    play.addEventListener('click', function () {
      if (timer) { stop(); return; }
      if (reduced) { setStep(steps.length - 1); return; }
      if (current === steps.length - 1) setStep(0);
      play.textContent = '暂停';
      timer = window.setInterval(function () { setStep(current + 1); }, 2400);
    });
    root.addEventListener('keydown', function (e) {
      if (!e.target.closest('.md-gptq-controls')) return;
      if (e.key === 'ArrowLeft') { e.preventDefault(); go(-1); }
      if (e.key === 'ArrowRight') { e.preventDefault(); go(1); }
    });

    play.textContent = playLabel;
    root.classList.add('is-enhanced');
    setStep(0);
  }

  /* ---------------- md6 元数据解剖 ---------------- */
  function initMd6() {
    var data = readJson('md6Data');
    var host = $('[data-md="anatomy"]');
    if (!data || !host) return;
    var fields = data.fields;
    var byId = {};
    fields.forEach(function (f) { byId[f.key] = f; });
    var selected = fields[0].key;

    /* 包裹代码块里的可点键 */
    var code = $('[data-md6code]', host);
    if (code) {
      var html = esc(code.textContent);
      Object.keys(data.codeKeys).forEach(function (k) {
        var re = new RegExp('&quot;' + k + '&quot;', 'g');
        html = html.replace(re, '<button class="md-key" type="button" data-field="' + esc(data.codeKeys[k]) + '">&quot;' + k + '&quot;</button>');
      });
      code.innerHTML = html;
    }

    var chips = $('[data-md="chips"]', host);
    if (chips) {
      chips.innerHTML = '<span class="lab">点选字段查看约束（代码块中高亮键可直接点击）</span>' +
        fields.map(function (f) { return '<button class="md-chip" type="button" data-field="' + esc(f.key) + '">' + esc(f.label) + '</button>'; }).join('');
    }
    var insp = $('[data-md="md6insp"]', host);
    function renderInspector() {
      var f = byId[selected];
      insp.innerHTML = '<h3>' + esc(f.label) + '</h3>' +
        '<div class="md-fact"><div class="md-fact-k">必须写清的内容</div><p>' + f.must + '</p></div>' +
        '<div class="md-fact is-warn"><div class="md-fact-k">写错的后果</div><p>' + f.bad + '</p></div>';
    }
    function select(key) {
      if (!byId[key]) return;
      selected = key;
      $$('.md-chip', host).forEach(function (c) { c.classList.toggle('is-active', c.getAttribute('data-field') === key); });
      $$('.md-key', host).forEach(function (k) { k.classList.toggle('is-active', k.getAttribute('data-field') === key); });
      renderInspector();
    }
    host.addEventListener('click', function (e) {
      var node = e.target.closest('[data-field]');
      if (node) select(node.getAttribute('data-field'));
    });
    select(selected);

    var fold = $('[data-md="md6fold"]');
    if (fold) {
      var t = '<div class="table-wrap"><table><thead><tr><th>描述字段</th><th>必须写清的内容</th><th>写错的后果</th></tr></thead><tbody>';
      fields.forEach(function (f) { t += '<tr><td>' + esc(f.label) + '</td><td>' + f.must + '</td><td>' + f.bad + '</td></tr>'; });
      fold.innerHTML = t + '</tbody></table></div>';
    }
  }

  function init() { initMd2(); initGptqViz(); initMd6(); }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
