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

  /* ---------------- 按瓶颈选模式 ---------------- */
  function initModePicker() {
    var host = el('modePicker');
    if (!host) return;
    var result = $('[data-mode-picker-result]', host);
    var buttons = Array.prototype.slice.call(host.querySelectorAll('[data-mode-choice]'));
    if (!result || !buttons.length) return;
    var options = {
      weight: {
        title: '权重显存 / Decode 带宽受限',
        primary: '先看 W8A8；需要继续压缩权重时评估 W4A8；激活误差敏感时先退到 W8A16。',
        why: 'Decode 小批量场景常常更受权重读取和显存带宽影响。压缩权重最直接，但低位宽也更容易暴露离群值和敏感层。',
        checks: ['先做 linear 层敏感度分析，决定是否需要回退或混合精度。', '离群值明显时再看 Iterative Smooth / AWQ 等抑制算法。', '在目标后端测 TPOT 与峰值显存，确认反量化没有抵消收益。'],
        links: [['W8A8 静态', 'algorithms.html#algo-m-w8a8s'], ['W4A8', 'algorithms.html#algo-m-w4a8'], ['W8A16', 'algorithms.html#algo-m-w8a16'], ['敏感度图解', 'algorithms.html#algo-s-layer-mse']]
      },
      kv: {
        title: 'KV Cache 显存 / 长上下文受限',
        primary: '先看 KVCache Quant（C8）；它压缩写入缓存的 K / V，不等同于压缩 Attention 计算路径。',
        why: '缓存容量随序列长度和并发增长。上下文越长，KV 量化对显存的意义越大，但缓存误差也会进入后续注意力。',
        checks: ['按目标序列长度、并发和缓存格式实测显存与质量。', '核对后端是否支持对应 KV dtype、scale 布局与读写路径。', '不要把 KV Cache 量化收益直接当成固定吞吐提升。'],
        links: [['KVCache Quant', 'algorithms.html#algo-a-kvcache'], ['C8 模式', 'algorithms.html#algo-m-c8'], ['缓存读写机制', 'methods.html#md5'], ['硬件约束', 'hardware.html#h-gate']]
      },
      attention: {
        title: 'Attention 算力受限',
        primary: '先看 FA3 Quant / FA 量化模式；Q / K / V 分支可按实现分别选择位宽与粒度。',
        why: 'Prefill 或长序列注意力计算占比高时，低精度注意力路径才可能改善计算侧瓶颈。它依赖具体 FA 算子，不是只改缓存。',
        checks: ['确认模型结构与后端 FA 算子支持；本库 FA3 Quant 条目范围为 MLA。', '先做 Attention 敏感度分析，决定敏感头或模块是否回退。', '分别测量 Attention 内核时间与端到端 TTFT / TPOT。'],
        links: [['FA3 Quant', 'algorithms.html#algo-a-fa3'], ['FA 模式表', '#m-fa-list'], ['Attention 敏感度', 'algorithms.html#algo-s-attn-mse'], ['格式 × 引擎', 'hardware.html#h-format']]
      },
      mixed: {
        title: 'Prefill 与 Decode 瓶颈不同',
        primary: '先看 W8A8 PD-Mix：一份权重参数配合分阶段激活参数，常见分工是 Prefill 动态、Decode 静态。',
        why: 'Prefill 偏计算密集，Decode 更受访存与调度影响。单一激活统计策略很难同时匹配两个阶段。',
        checks: ['确认部署框架支持分阶段参数和运行时切换。', '分别验收首 token 时延、Decode 吞吐和端到端精度。', '不支持分阶段调度的后端无法发挥这类方案收益。'],
        links: [['PDMIX 算法', 'algorithms.html#algo-a-pdmix'], ['W8A8 PD-Mix', 'algorithms.html#algo-m-w8a8mix'], ['阶段机制', '#m-stage'], ['硬件约束', 'hardware.html#h-gate']]
      },
      strict: {
        title: '精度优先 / 不容忍明显波动',
        primary: '先看 W8A16，或采用 W8A8 + 敏感层回退；不要用极限位宽作为默认起点。',
        why: '只量化权重、保留高精度激活通常更保守。敏感层回退能进一步降低风险，但会牺牲部分体积与性能收益。',
        checks: ['先建立同环境浮点基线，再比较量化模型。', '用独立任务评测验收，不只看困惑度或单样本输出。', '记录回退层清单及其体积、性能和精度影响。'],
        links: [['W8A16', 'algorithms.html#algo-m-w8a16'], ['W8A8 静态', 'algorithms.html#algo-m-w8a8s'], ['敏感度决策', 'algorithms.html#algo-s-layer-mse'], ['评测口径', 'benchmarks.html#b-eval']]
      }
    };
    function render(key) {
      var item = options[key];
      if (!item) return;
      buttons.forEach(function (b) {
        var on = b.getAttribute('data-mode-choice') === key;
        b.classList.toggle('is-active', on);
        b.setAttribute('aria-pressed', on ? 'true' : 'false');
      });
      result.innerHTML = '<span class="badge cat">首选方向</span><h3>' + esc(item.title) + '</h3>' +
        '<p class="mp-primary">' + esc(item.primary) + '</p>' +
        '<p>' + esc(item.why) + '</p>' +
        '<div class="mp-checks"><b>下一步必须核实</b><ul>' + item.checks.map(function (x) { return '<li>' + esc(x) + '</li>'; }).join('') + '</ul></div>' +
        '<div class="mp-links">' + item.links.map(function (x) { return '<a class="badge ghost" href="' + esc(x[1]) + '">' + esc(x[0]) + ' →</a>'; }).join('') + '</div>';
    }
    buttons.forEach(function (b) {
      b.addEventListener('click', function () { render(b.getAttribute('data-mode-choice')); });
    });
    render('weight');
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
    initModePicker();
    if (location.hash) {
      var target = el(decodeURIComponent(location.hash.slice(1)));
      if (target) target.scrollIntoView();
    }
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', render);
  else render();
})();
