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
    try { return JSON.parse(node.textContent); } catch { return null; }
  }

  /* ---------------- md2 补偿位置点阵 ---------------- */
  function initMd2() {
    var data = readJson('md2Data');
    var host = $('[data-md="matrix"]');
    if (!data || !host) return;
    var stages = data.stages, algos = data.algos;
    var selected = 0;

    var grid = '<div class="md-matrix-scroll"><div class="md-matrix-grid" role="grid" aria-label="算法误差补偿位置点阵">';
    grid += '<div class="md-row" role="row"><div role="columnheader">算法 ＼ 阶段</div>';
    stages.forEach(function (s) { grid += '<div class="md-stage-h" role="columnheader">' + esc(s) + '</div>'; });
    grid += '</div>';
    algos.forEach(function (a, i) {
      grid += '<div class="md-row" role="row"><div class="md-algo-cell" role="rowheader" data-i="' + i + '">' +
        '<button class="md-algo-btn" type="button" data-i="' + i + '" aria-pressed="false"><b>' + esc(a.name) + '</b><span>' + esc(a.en) + '</span></button></div>';
      a.s.forEach(function (v) {
        grid += '<div class="md-dot-cell" role="gridcell"><span class="md-dot s' + v + '"></span></div>';
      });
      grid += '</div>';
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


  /* ---------------- 顶部图解算法目录 ---------------- */
  function initVizIndex() {
    var host = $('[data-md="vizIndex"]');
    if (!host || !window.RAW) return;
    var meta = {
      gridmap: ['格点映射与裁剪', '理解 scale / zero-point、clip 与反量化误差。'],
      rtn: ['RTN 直接取整', '先看无量化补偿的基线：每个权重独立落到最近格点。'],
      gptq: ['GPTQ 二阶补偿', '看校准、Hessian 与逐列误差补偿怎样串起来。'],
      outlier: ['离群值迁移与保护', '看 SmoothQuant / AWQ 为什么先处理激活尖峰。'],
      rotation: ['旋转摊平离群值', '看坐标旋转如何把尖峰能量摊平再量化。'],
      iterative: ['迭代 / 搜索型补偿', '看初始解、误差评估、候选调整与接受改善。'],
      kvpath: ['KV Cache 读写路径', '看缓存在哪里写入、压缩、读取，以及误差怎样传播。'],
      fapath: ['FA 注意力计算路径', '看 Q/K/V 分支、粒度参数与低精度注意力算子。'],
      pdmix: ['Prefill / Decode 分阶段', '看同一份权重参数如何配合两套激活参数运行。'],
      sparsestruct: ['稀疏 / 低秩结构压缩', '看结构约束、专用内核与残差支路为何决定真实收益。'],
      sensitivity: ['敏感度到回退决策', '看统计口径、排序候选与回退复测怎样形成闭环。']
    };
    var preferred = ['a-rtn','a-gptq','a-linear','o-smoothquant','o-quarot','a-ssz','a-kvcache','a-fa3','a-pdmix','a-svdquant','s-layer-mse'];
    var groups = {};
    window.RAW.forEach(function (r) {
      if (!r.viz || !meta[r.viz]) return;
      if (!groups[r.viz]) groups[r.viz] = [];
      groups[r.viz].push(r);
    });
    host.innerHTML = Object.keys(meta).map(function (type) {
      var rows = groups[type] || [];
      if (!rows.length) return '';
      rows.sort(function (a, b) {
        var ai = preferred.indexOf(a.id), bi = preferred.indexOf(b.id);
        return (ai < 0 ? 99 : ai) - (bi < 0 ? 99 : bi) || a.name.localeCompare(b.name, 'zh');
      });
      var links = rows.slice(0, 4).map(function (r) {
        return '<a href="algorithms.html#algo-' + esc(r.id) + '">' + esc(r.name) + '</a>';
      }).join('');
      var more = rows.length > 4 ? '<span>+' + (rows.length - 4) + ' 相关条目</span>' : '';
      return '<div class="md-viz-card">' +
        '<span class="badge cat">图解</span><h3><a href="algorithms.html#algo-' + esc(rows[0].id) + '">' + esc(meta[type][0]) + '</a></h3><p>' + esc(meta[type][1]) + '</p>' +
        '<div class="md-viz-links">' + links + more + '</div></div>';
    }).join('');
  }

  function init() {
    if (window.location.hash === '#gptq-viz') {
      window.location.replace('algorithms.html#algo-a-gptq');
      return;
    }
    initVizIndex(); initMd2(); initMd6();
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
