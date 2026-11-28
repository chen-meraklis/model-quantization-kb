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

  function init() {
    if (window.location.hash === '#gptq-viz') {
      window.location.replace('algorithms.html#algo-a-gptq');
      return;
    }
    initMd2(); initMd6();
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
