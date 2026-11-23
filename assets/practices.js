/* ==========================================================================
   工程实践 — 分诊交互
   传统 script（IIFE）。p4 分诊图四个分组可点选，联动折叠对照表过滤；
   点击症状行高亮。数据全部来自现有 SVG 与表格的 data-group 标注，零新增。
   ========================================================================== */
(function () {
  'use strict';

  function $(s, r) { return (r || document).querySelector(s); }
  function $$(s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); }

  function init() {
    var section = document.getElementById('p4');
    if (!section) return;
    var groups = $$('.pr-triage-group', section);
    var fold = $('details.fold', section);
    var rows = $$('.pr-table tbody tr', section);
    var bar = $('[data-pr="filterbar"]', section);
    if (!groups.length || !fold || !rows.length) return;

    var labels = {};
    groups.forEach(function (g) { labels[g.getAttribute('data-group')] = g.getAttribute('data-label') || g.getAttribute('data-group'); });
    var active = null;

    function apply() {
      var count = 0;
      rows.forEach(function (tr) {
        var hit = !active || tr.getAttribute('data-group') === active;
        tr.classList.toggle('pr-hidden', !hit);
        if (hit && active) count++;
      });
      groups.forEach(function (g) { g.classList.toggle('is-active', g.getAttribute('data-group') === active); });
      if (bar) {
        if (active) {
          bar.innerHTML = '<span class="lab">已过滤：' + labels[active] + '（' + count + ' 项）</span>' +
            '<button class="pr-reset" type="button" data-pr="reset">显示全部</button>';
        } else {
          bar.innerHTML = '<span class="lab">全部症状（' + rows.length + ' 项）</span><span>点击上图分组可过滤</span>';
        }
      }
    }
    function toggle(key) {
      active = active === key ? null : key;
      if (active) fold.open = true;
      apply();
    }

    groups.forEach(function (g) {
      g.addEventListener('click', function () { toggle(g.getAttribute('data-group')); });
      g.addEventListener('keydown', function (e) {
        if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); toggle(g.getAttribute('data-group')); }
      });
    });
    rows.forEach(function (tr) {
      tr.addEventListener('click', function () {
        rows.forEach(function (r) { r.classList.remove('pr-hit'); });
        tr.classList.add('pr-hit');
      });
    });
    if (bar) bar.addEventListener('click', function (e) {
      if (e.target.closest('[data-pr="reset"]')) { active = null; apply(); }
    });
    apply();
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
