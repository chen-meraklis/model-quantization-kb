/* ==========================================================================
   硬件与部署 — 交互渲染
   传统 script（IIFE）。h-format 四张格式卡与 h-choose 选型检视器共用页内
   #hwFormatData JSON，避免格式能力两处手写。curated 文本按可信数据处理。
   h-gate 覆盖矩阵用 wf/engine.js 声明式 heat 图，无需本脚本。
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

  function readFormats() {
    var node = el('hwFormatData');
    if (!node) return [];
    try { return JSON.parse(node.textContent).formats || []; } catch (e) { return []; }
  }
  function rows(f) {
    return '<p class="row"><b>能力上限</b> ' + f.cap + '</p>' +
      '<p class="row limit"><b>明显限制</b> ' + f.limit + '</p>';
  }

  function renderFormatCards(formats) {
    var host = $('[data-hw="formatcards"]');
    if (!host) return;
    host.innerHTML = formats.map(function (f) {
      return '<div class="hw-format-card" id="algo-' + esc(f.id) + '" data-format="' + esc(f.id) + '">' +
        '<h3><a href="algorithms.html#algo-' + esc(f.id) + '">' + esc(f.name) + '</a></h3>' +
        '<p class="consumers">主要消费方：' + esc(f.consumers) + '</p>' + rows(f) + '</div>';
    }).join('');
  }

  function initChoose(formats) {
    var section = el('h-choose');
    if (!section) return;
    var nodes = $$('.hw-choose-node', section);
    var insp = $('[data-hw="chooseinsp"]', section);
    if (!nodes.length || !insp) return;
    var byId = {};
    formats.forEach(function (f) { byId[f.id] = f; });

    function select(id) {
      var f = byId[id];
      nodes.forEach(function (n) { n.classList.toggle('is-active', n.getAttribute('data-node') === id); });
      $$('.hw-format-card').forEach(function (c) { c.classList.toggle('is-active', c.getAttribute('data-format') === id); });
      if (!f) { insp.innerHTML = '<p class="hw-choose-hint">点击上图任一格式节点查看能力与限制。</p>'; return; }
      insp.innerHTML = '<h3>' + esc(f.name) + '</h3>' +
        '<p class="row"><b>主要消费方</b> ' + esc(f.consumers) + '</p>' + rows(f) +
        '<p class="row"><a href="#algo-' + esc(f.id) + '">查看格式详情 →</a></p>';
    }
    nodes.forEach(function (n) {
      n.addEventListener('click', function () { select(n.getAttribute('data-node')); });
      n.addEventListener('keydown', function (e) {
        if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); select(n.getAttribute('data-node')); }
      });
    });
    select(null);
  }

  function init() {
    var formats = readFormats();
    renderFormatCards(formats);
    initChoose(formats);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
