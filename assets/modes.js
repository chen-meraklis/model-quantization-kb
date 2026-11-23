/* ==========================================================================
   量化模式页 — 清单渲染
   传统 script（IIFE），只依赖 data.js 暴露的 RAW。
   §02 四张模式表与 §07 枚举表均由数据渲染，避免手写副本与条目数据漂移。
   单元格字段约定：{na} 渲染为「尚未收录」占位；仅允许 <a href="…">…</a> 链接，
   其余文本一律转义。风险分级与 site.js riskBadge 保持一致。
   ========================================================================== */
(function () {
  'use strict';

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function $(s, r) { return (r || document).querySelector(s); }
  function el(id) { return document.getElementById(id); }

  /* 与 site.js riskLabel / riskClass 一致 */
  function riskLabel(r) { return r >= 4 ? '高' : r === 3 ? '中' : r === 2 ? '较低' : '低'; }
  function riskClass(r) { return r >= 4 ? 'high' : r === 3 ? 'mid' : 'low'; }
  function riskBadge(r) { return '<span class="badge ' + riskClass(r) + '">' + riskLabel(r) + '</span>'; }

  var NA = '<span class="cell-na" title="知识库尚未收录统一数值">—</span>';
  /* 只放行 curated 数据里的链接与 {na} 占位，其余转义 */
  function cell(value) {
    var s = String(value == null ? '' : value);
    var re = /<a href="([^"]*)">([^<]*)<\/a>|\{na\}/g;
    var out = '', last = 0, m;
    while ((m = re.exec(s))) {
      out += esc(s.slice(last, m.index));
      out += m[0] === '{na}' ? NA : '<a href="' + esc(m[1]) + '">' + esc(m[2]) + '</a>';
      last = re.lastIndex;
    }
    return out + esc(s.slice(last));
  }
  function nameCell(r) {
    return '<td><a href="algorithms.html#algo-' + esc(r.id) + '">' + esc(r.name) + '</a></td>';
  }
  function rowOpen(r) { return '<tr id="algo-' + esc(r.id) + '">'; }

  function tableWa(rows) {
    var h = '<table><thead><tr><th>模式</th><th>权重</th><th>激活</th><th>参数获取</th><th>备注</th><th>风险</th></tr></thead><tbody>';
    rows.forEach(function (r) {
      h += rowOpen(r) + nameCell(r) +
        '<td>' + cell(r.w) + '</td><td>' + cell(r.a) + '</td><td>' + cell(r.acq) + '</td><td>' + cell(r.note) + '</td>' +
        '<td>' + riskBadge(r.risk) + '</td></tr>';
    });
    return h + '</tbody></table>';
  }
  function tableKv(rows) {
    var h = '<table><thead><tr><th>模式</th><th>作用张量</th><th>量化参数</th><th>目标</th><th>风险</th></tr></thead><tbody>';
    rows.forEach(function (r) {
      h += rowOpen(r) + nameCell(r) +
        '<td>' + cell(r.tensor) + '</td><td>' + cell(r.param) + '</td><td>' + cell(r.goal) + '</td>' +
        '<td>' + riskBadge(r.risk) + '</td></tr>';
    });
    return h + '</tbody></table>';
  }
  function tableFa(rows) {
    var h = '<table><thead><tr><th>模式</th><th>Q 分支</th><th>K 分支</th><th>V 分支</th><th>参数获取</th><th>风险</th></tr></thead><tbody>';
    rows.forEach(function (r) {
      h += rowOpen(r) + nameCell(r) +
        '<td>' + cell(r.q) + '</td><td>' + cell(r.k) + '</td><td>' + cell(r.v) + '</td><td>' + cell(r.acq) + '</td>' +
        '<td>' + riskBadge(r.risk) + '</td></tr>';
    });
    return h + '</tbody></table>';
  }
  function tableEnum(rows) {
    var h = '<table><thead><tr><th>枚举</th><th>命名拆解</th><th>说明</th></tr></thead><tbody>';
    rows.forEach(function (r) {
      var label = r.href ? '<a href="' + esc(r.href) + '">' + esc(r.label) + '</a>' : esc(r.label);
      h += '<tr><td class="num">' + esc(r.e) + '</td><td>' + label + '</td><td>' + cell(r.note) + '</td></tr>';
    });
    return h + '</tbody></table>';
  }

  function fill(key, html) {
    var host = $('[data-modes="' + key + '"]');
    if (host) host.innerHTML = html;
  }
  function render() {
    var groups = { linear: [], sparse: [], kv: [], fa: [] };
    (window.RAW || []).forEach(function (r) {
      if (r.cat === '模式' && groups[r.grp]) groups[r.grp].push(r);
    });
    fill('linear', tableWa(groups.linear));
    fill('sparse', tableWa(groups.sparse));
    fill('kv', tableKv(groups.kv));
    fill('fa', tableFa(groups.fa));
    var enumNode = el('modeEnumData');
    if (enumNode) {
      try { fill('enum', tableEnum(JSON.parse(enumNode.textContent))); } catch (e) { /* 数据损坏时保留回退提示 */ }
    }
    /* 表格为后渲染，原生锚点滚动可能早于渲染；渲染后按 hash 重新定位 */
    if (location.hash) {
      var target = el(decodeURIComponent(location.hash.slice(1)));
      if (target) target.scrollIntoView();
    }
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', render);
  else render();
})();
