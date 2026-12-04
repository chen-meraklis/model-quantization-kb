/* ==========================================================================
   大模型量化知识库 — 站点脚本
   传统 script（IIFE），只依赖 data.js 暴露的 RAW / STEPS。
   负责：顶栏 / 面包屑 / 页脚上下页 / 全站搜索 / 目录折叠 / 阅读进度 / 回到顶部
   ========================================================================== */
(function () {
  'use strict';

  var PAGES = [
    { k: 'home', href: 'index.html', label: '首页', d: '站点导览：从概念、链路到实测的完整知识路径' },
    { k: 'concepts', group: 'basics', href: 'concepts.html', label: '核心概念', d: '方案描述维度、量化粒度、数值格式与命名规则' },
    { k: 'concepts-objects', parent: 'concepts', href: 'concepts-objects.html', label: '量化对象', d: '权重/激活/KV Cache 三个量化落点' },
    { k: 'concepts-number', parent: 'concepts', href: 'concepts-number.html', label: '数值与映射', d: '数值格式、scale/零点、取整裁剪' },
    { k: 'concepts-granularity', parent: 'concepts', href: 'concepts-granularity.html', label: '粒度与参数', d: 'per-* 粒度、静态/动态、PTQ/QAT' },
    { k: 'concepts-error', parent: 'concepts', href: 'concepts-error.html', label: '误差与控制', d: '误差传播、离群值、平滑/旋转、混合精度' },
    { k: 'concepts-scheme', parent: 'concepts', href: 'concepts-scheme.html', label: '组成方案', d: '把维度组合成完整方案摘要' },
    { k: 'runtime', group: 'basics', href: 'runtime.html', label: '二维架构', d: '逐层探索模型结构、运行流程与量化落点' },
    { k: 'modes', group: 'selection', href: 'modes.html', label: '量化模式', d: '量化模式的配置、收益与约束' },
    { k: 'methods', group: 'selection', href: 'methods.html', label: '方法与机制', d: 'RTN / GPTQ / AWQ / SmoothQuant 等算法原理' },
    { k: 'recipe', group: 'selection', href: 'recipe.html', label: '配方拼图', d: '参考 Ascend/msmodelslim 交互式拼装并导出 YAML 量化配方' },
    { k: 'pipeline', group: 'delivery', href: 'pipeline.html', label: '端到端流程', d: '从模型分析到部署交付的流程与产物' },
    { k: 'practices', group: 'delivery', href: 'practices.html', label: '工程实践', d: '校准、显存、精度回归与常见故障处理' },
    { k: 'hardware', group: 'delivery', href: 'hardware.html', label: '硬件与部署', d: '硬件平台、推理引擎与导出格式的对应关系' },
    { k: 'benchmarks', group: 'reference', href: 'benchmarks.html', label: '实测数据', d: '公开实测数据与吞吐 / 精度权衡' },
    { k: 'algorithms', group: 'reference', href: 'algorithms.html', label: '术语与条目', d: '按主题查定义、实现配置、约束与来源' }
  ];

  var GROUPS = [
    { id: 'basics', label: '基础理解' },
    { id: 'selection', label: '选择方案' },
    { id: 'delivery', label: '实施交付' },
    { id: 'reference', label: '验证查阅' }
  ];


  var ICON_SEARCH = '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="7"></circle>' +
    '<path d="M16.6 16.6 21 21"></path></svg>';
  var ICON_MENU = '<svg class="i-menu" viewBox="0 0 24 24" aria-hidden="true">' +
    '<path d="M4 7h16M4 12h16M4 17h16"></path></svg>';
  var ICON_CLOSE = '<svg class="i-close" viewBox="0 0 24 24" aria-hidden="true">' +
    '<path d="M6 6l12 12M18 6 6 18"></path></svg>';

  /* ---------------- 图标库：统一 24×24 线性图标 ----------------
     用法：<span class="ic" data-icon="target"></span>，由 mountIcons() 注入。
     语义色由 .ic 的修饰类决定（teal / amber / green / purple / red / grey）。 */
  var ICONS = {
    target: '<circle cx="12" cy="12" r="8"/><circle cx="12" cy="12" r="3.2"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3"/>',
    route: '<circle cx="5" cy="6" r="2"/><circle cx="19" cy="18" r="2"/><path d="M7 6h4a3 3 0 0 1 3 3v6a3 3 0 0 0 3 3"/>',
    layers: '<path d="M12 3 3 8l9 5 9-5-9-5z"/><path d="M3 12l9 5 9-5"/><path d="M3 16l9 5 9-5"/>',
    cpu: '<rect x="7" y="7" width="10" height="10" rx="2"/><rect x="10" y="10" width="4" height="4" rx="1"/><path d="M10 3v4M14 3v4M10 17v4M14 17v4M3 10h4M3 14h4M17 10h4M17 14h4"/>',
    chart: '<path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/>',
    book: '<path d="M4 4.5A2.5 2.5 0 0 1 6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5z"/><path d="M8 2v20"/>',
    list: '<path d="M9 6h11M9 12h11M9 18h11"/><circle cx="4.5" cy="6" r="1.2"/><circle cx="4.5" cy="12" r="1.2"/><circle cx="4.5" cy="18" r="1.2"/>',
    sliders: '<path d="M4 7h9M17 7h3M4 17h3M11 17h9"/><circle cx="15" cy="7" r="2.2"/><circle cx="9" cy="17" r="2.2"/>',
    tool: '<path d="M14.5 3.5a5 5 0 0 0 6 6L9 21h-3v-3L17.5 6.5a5 5 0 0 1-3-3z"/>',
    flow: '<rect x="3" y="4" width="7" height="5" rx="1.5"/><rect x="14" y="15" width="7" height="5" rx="1.5"/><rect x="3" y="15" width="7" height="5" rx="1.5"/><path d="M10 6.5h4a3 3 0 0 1 3 3V15"/><path d="M6.5 9v6"/>',
    cube: '<path d="M12 2.8 20 7v10l-8 4.2L4 17V7z"/><path d="M4 7l8 4 8-4M12 11v10"/>',
    alert: '<path d="M12 3 2.8 20h18.4L12 3z"/><path d="M12 9v5M12 17.2v.2"/>',
    check: '<circle cx="12" cy="12" r="9"/><path d="m8 12.2 2.6 2.6L16.2 9"/>',
    info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v6M12 7.4v.2"/>',
    spark: '<path d="M12 2.5l2.2 6.2 6.3 2.3-6.3 2.3L12 19.5l-2.2-6.2L3.5 11l6.3-2.3z"/>',
    gauge: '<path d="M4.5 17a8 8 0 1 1 15 0"/><path d="m12 13 4-3.6"/><circle cx="12" cy="14" r="1.4"/>',
    memory: '<rect x="3" y="6" width="18" height="12" rx="2"/><path d="M7 6v12M12 6v12M17 6v12"/>',
    shield: '<path d="M12 3 4.5 6v6c0 4.2 3.1 7.6 7.5 9 4.4-1.4 7.5-4.8 7.5-9V6z"/><path d="m9 12 2 2 4-4"/>',
    eye: '<path d="M2.5 12S6 5.8 12 5.8 21.5 12 21.5 12 18 18.2 12 18.2 2.5 12 2.5 12z"/><circle cx="12" cy="12" r="2.6"/>',
    bolt: '<path d="M13.5 2.5 5 13.5h5.5L10 21.5 19 10h-5.5z"/>',
    scale: '<path d="M12 3v18M7 21h10M5 7h14"/><path d="M5 7 2.5 13h5zM19 7l-2.5 6h5z"/>',
    search: '<circle cx="11" cy="11" r="7"/><path d="m16.6 16.6 4.4 4.4"/>',
    arrow: '<path d="M4 12h15M13 6l6 6-6 6"/>',
    compass: '<circle cx="12" cy="12" r="9"/><path d="m15.5 8.5-2 5-5 2 2-5z"/>',
    grid: '<rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/>',
    doc: '<path d="M6 2.5h7l5 5V21.5H6z"/><path d="M13 2.5v5h5M9 12h6M9 16h6"/>',
    clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3.2 2"/>',
    trend: '<path d="M3 17.5 9 11l4 4 8-8.5"/><path d="M15 6.5h6v6"/>',
    layers2: '<rect x="3" y="4" width="18" height="5" rx="1.5"/><rect x="3" y="12" width="18" height="3.5" rx="1.2"/><rect x="3" y="18" width="18" height="2.5" rx="1"/>'
  };

  function mountIcons(root) {
    $$('[data-icon]', root).forEach(function (n) {
      var k = n.getAttribute('data-icon');
      if (!ICONS[k] || n.querySelector('svg')) return;
      n.insertAdjacentHTML('afterbegin', '<svg viewBox="0 0 24 24" aria-hidden="true">' + ICONS[k] + '</svg>');
    });
  }

  /* ---------------- 基础工具 ---------------- */
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function $(s, r) { return (r || document).querySelector(s); }
  function $$(s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); }
  function el(id) { return document.getElementById(id); }
  function pageIndex() {
    var k = document.body.getAttribute('data-page') || '';
    for (var i = 0; i < PAGES.length; i++) if (PAGES[i].k === k) return i;
    return -1;
  }
  /* 二级页（如概念五站）的上级页：面包屑与顶栏沿用上级页的分组 */
  function parentPage(page) {
    if (!page || !page.parent) return null;
    return PAGES.filter(function (p) { return p.k === page.parent; })[0] || null;
  }
  function groupOf(page) {
    if (!page) return null;
    var owner = page.group ? page : parentPage(page);
    return owner && GROUPS.filter(function (g) { return g.id === owner.group; })[0] || null;
  }

  function riskLabel(r) { return r >= 4 ? '高' : r === 3 ? '中' : r === 2 ? '较低' : '低'; }
  function riskClass(r) { return r >= 4 ? 'high' : r === 3 ? 'mid' : 'low'; }
  function riskBadge(r, text) {
    return '<span class="badge ' + riskClass(r) + '">' + (text || riskLabel(r)) + '</span>';
  }
  function catBadge(r) {
    var c = kindColor(r.axis, r.cat);
    return '<span class="badge cat" style="color:' + c +
      ';border-color:' + c + '33;background:' + c + '12">' +
      esc(kindLabel(r)) + '</span>';
  }
  function stepChip(id, link) {
    var s = (window.STEPS || []).filter(function (x) { return x.id === id; })[0];
    if (!s) return '';
    var txt = s.no + ' ' + s.title;
    return link === false
      ? '<span class="badge step">' + esc(txt) + '</span>'
      : '<a class="badge step" href="pipeline.html#' + id + '">' + esc(txt) + '</a>';
  }
  function truncate(s, n) {
    s = String(s || '');
    return s.length > n ? s.slice(0, n) + '…' : s;
  }

  /* ---------------- 顶栏 / 面包屑 ---------------- */
  function renderChrome() {
    var page = document.body.getAttribute('data-page') || '';
    var cur = PAGES.filter(function (p) { return p.k === page; })[0];
    var curGroup = groupOf(cur), curParent = parentPage(cur);

    var hdr = el('siteHeader');
    if (hdr) {
      hdr.className = 'site-header';
      hdr.innerHTML =
        '<div class="wrap"><div class="bar">' +
        '<a class="brand" href="index.html">' +
        '<span class="mark">QK</span>' +
        '<span class="txt"><b>大模型量化知识库</b><span>Quantization Knowledge Base</span></span></a>' +
        '<nav class="nav" id="siteNav" aria-label="主导航">' +
        '<a href="index.html"' + (page === 'home' ? ' class="on" aria-current="page"' : '') + '>首页</a>' + GROUPS.map(function (group) {
          var active = curGroup && curGroup.id === group.id;
          return '<details class="nav-group' + (active ? ' active' : '') + '"' + (active ? ' open' : '') + '><summary>' + group.label +
            '<svg class="nav-caret" viewBox="0 0 12 12" aria-hidden="true"><path d="M2.5 4.5 6 8l3.5-3.5"/></svg></summary>' +
            '<div class="nav-group-links">' + PAGES.filter(function (p) { return p.group === group.id; }).map(function (p) {
              return '<a href="' + p.href + '"' + (p.k === page ? ' class="on" aria-current="page"' : '') + '><b>' + p.label + '</b><span>' + p.d + '</span></a>';
            }).join('') + (group.id === 'basics' ? '<a href="3d/"><b>三维架构</b><span>模型结构对照工具</span></a>' : '') + '</div></details>';
        }).join('') + '</nav>' +
        '<div class="ext">' +
        '<button class="icon-btn theme-btn" id="themeToggle" type="button" aria-label="切换深色主题" aria-pressed="false">' +
        '<span class="theme-icon" aria-hidden="true"></span><span class="btn-label">主题</span></button>' +
        '<button class="icon-btn search-trigger" id="searchTrigger" type="button" aria-label="搜索 Ctrl K 全站内容">' +
        ICON_SEARCH + '<span class="btn-label">搜索</span><kbd>Ctrl K</kbd></button>' +
        '<button class="icon-btn menu-btn" id="menuBtn" type="button" aria-label="展开导航菜单" ' +
        'aria-expanded="false" aria-controls="siteNav">' + ICON_MENU + ICON_CLOSE + '</button>' +
        '</div>' +
        '</div></div>';
    }

    var cb = el('crumbs');
    if (cb && cur) {
      cb.className = 'crumb';
      var sub = document.body.getAttribute('data-crumb') || '';
      if (sub === cur.label) sub = '';
      var parts;
      if (cur.k === 'home' && !sub) {
        parts = ['<span class="cur">首页</span>'];
      } else {
        parts = ['<a href="index.html">首页</a>'];
        if (curGroup) parts.push('<a href="index.html#category-' + curGroup.id + '">' + curGroup.label + '</a>');
        if (curParent) parts.push('<a href="' + curParent.href + '">' + curParent.label + '</a>');
        if (sub) {
          parts.push(cur.k === 'home' ? esc(sub) : '<a href="' + cur.href + '">' + cur.label + '</a>');
          parts.push('<span class="cur">' + esc(sub) + '</span>');
        } else {
          parts.push('<span class="cur">' + cur.label + '</span>');
        }
      }
      cb.innerHTML = '<div class="wrap">' + parts.join('<span class="sep">/</span>') + '</div>';
    }
  }

  /* 主题切换：主题本身在 head 中先行应用，这里只同步控件状态。 */
  function bindTheme() {
    var btn = el('themeToggle');
    if (!btn || !window.MQKBTheme) return;
    function sync() {
      var dark = window.MQKBTheme.current() === 'dark';
      btn.setAttribute('aria-pressed', dark ? 'true' : 'false');
      btn.setAttribute('aria-label', dark ? '切换到浅色主题' : '切换到深色主题');
      btn.title = dark ? '浅色主题' : '深色主题';
    }
    btn.addEventListener('click', function () { window.MQKBTheme.toggle(); });
    document.addEventListener('mqkb-themechange', sync);
    sync();
  }

  /* 顶栏交互：抽屉菜单、滚动阴影 */
  function bindHeader() {
    var hdr = el('siteHeader');
    if (!hdr) return;
    var menu = el('menuBtn');
    var groups = $$('.nav-group', hdr);

    function closeGroups(except) {
      groups.forEach(function (group) { if (group !== except) group.open = false; });
    }

    groups.forEach(function (group) {
      group.addEventListener('toggle', function () { if (group.open) closeGroups(group); });
    });
    document.addEventListener('click', function (event) { if (!hdr.contains(event.target)) closeGroups(); });
    hdr.addEventListener('keydown', function (event) {
      if (event.key !== 'Escape') return;
      var opened = groups.filter(function (group) { return group.open; })[0];
      closeGroups();
      if (opened) opened.querySelector('summary').focus();
    });

    function close() {
      if (!hdr.classList.contains('nav-open')) return;
      hdr.classList.remove('nav-open');
      document.body.classList.remove('nav-open');
      if (menu) { menu.setAttribute('aria-expanded', 'false'); menu.setAttribute('aria-label', '展开导航菜单'); }
    }
    function toggle() {
      var open = hdr.classList.toggle('nav-open');
      document.body.classList.toggle('nav-open', open);
      if (menu) {
        menu.setAttribute('aria-expanded', open ? 'true' : 'false');
        menu.setAttribute('aria-label', open ? '收起导航菜单' : '展开导航菜单');
      }
    }

    if (menu) menu.addEventListener('click', function (e) { e.stopPropagation(); toggle(); });
    var nav = el('siteNav');
    if (nav) nav.addEventListener('click', function (e) { if (e.target.closest('a')) { close(); closeGroups(); } });
    document.addEventListener('click', function (e) { if (!hdr.contains(e.target)) close(); });
    document.addEventListener('keydown', function (e) { if (e.key === 'Escape') close(); });
    window.addEventListener('resize', function () { if (window.innerWidth > 1260) close(); });

    var ticking = false;
    function onScroll() {
      var y = window.pageYOffset || document.documentElement.scrollTop;
      hdr.classList.toggle('is-scrolled', y > 4);
      ticking = false;
    }
    window.addEventListener('scroll', function () {
      if (!ticking) { ticking = true; requestAnimationFrame(onScroll); }
    }, { passive: true });
    onScroll();
  }

  /* 键盘用户跳到正文 */
  function mountSkipLink() {
    var main = $('main');
    if (!main || $('.skip-link')) return;
    if (!main.id) main.id = 'main';
    if (!main.hasAttribute('tabindex')) main.setAttribute('tabindex', '-1');
    var a = document.createElement('a');
    a.className = 'skip-link';
    a.href = '#main';
    a.textContent = '跳到正文';
    document.body.insertBefore(a, document.body.firstChild);
  }

  /* 阅读进度条 */
  function mountProgress() {
    if ($('.read-progress')) return;
    var bar = document.createElement('div');
    bar.className = 'read-progress';
    bar.setAttribute('aria-hidden', 'true');
    bar.innerHTML = '<span></span>';
    document.body.appendChild(bar);
    var fill = bar.firstChild, ticking = false;

    function update() {
      var doc = document.documentElement;
      var max = doc.scrollHeight - window.innerHeight;
      var y = window.pageYOffset || doc.scrollTop;
      var p = max > 0 ? Math.min(1, Math.max(0, y / max)) : 0;
      fill.style.transform = 'scaleX(' + p.toFixed(4) + ')';
      ticking = false;
    }
    window.addEventListener('scroll', function () {
      if (!ticking) { ticking = true; requestAnimationFrame(update); }
    }, { passive: true });
    window.addEventListener('resize', update);
    update();
  }

  /* 回到顶部 */
  function mountToTop() {
    if ($('.to-top')) return;
    var b = document.createElement('button');
    b.type = 'button';
    b.className = 'to-top';
    b.setAttribute('aria-label', '回到顶部');
    b.innerHTML = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" ' +
      'stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
      '<path d="M12 19V5M5 12l7-7 7 7"></path></svg>';
    document.body.appendChild(b);
    b.addEventListener('click', function () {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    });

    var ticking = false;
    function update() {
      var y = window.pageYOffset || document.documentElement.scrollTop;
      b.classList.toggle('show', y > 680);
      ticking = false;
    }
    window.addEventListener('scroll', function () {
      if (!ticking) { ticking = true; requestAnimationFrame(update); }
    }, { passive: true });
    update();
  }

  /* 页脚上 / 下一页 */
  function mountPageNav() {
    var i = pageIndex();
    var host = $('footer .wrap');
    if (i < 0 || !host || host.querySelector('.page-nav')) return;

    var prev = PAGES[i - 1], next = PAGES[i + 1];
    var html = '<nav class="page-nav" aria-label="翻页">';
    html += prev
      ? '<a class="pn prev" href="' + prev.href + '"><span>← 上一页</span><b>' + prev.label + '</b></a>'
      : '<span></span>';
    html += next
      ? '<a class="pn next" href="' + next.href + '"><span>下一页 →</span><b>' + next.label + '</b></a>'
      : '<span></span>';
    html += '</nav>';
    host.insertAdjacentHTML('afterbegin', html);
  }

  /* 章节锚点链接 */
  function sectionAnchors() {
    $$('section.block[id]').forEach(function (sec) {
      var kids = sec.children, h2 = null;
      for (var i = 0; i < kids.length; i++) {
        if (kids[i].tagName === 'H2') { h2 = kids[i]; break; }
      }
      if (!h2 || h2.querySelector('.anchor-link')) return;
      var a = document.createElement('a');
      a.className = 'anchor-link';
      a.href = '#' + sec.id;
      a.setAttribute('aria-label', '本节链接：' + h2.textContent.trim());
      a.innerHTML = '<span aria-hidden="true">#</span>';
      h2.appendChild(a);
    });
  }

  /* ---------------- 分类轴与统计 ----------------
     轴和类别定义在 data.js 的 AXES。页面上的条数只从 RAW 推导。
     模式族按条目 id / 名称划分，与模式页 2.1–2.4 的表一致。
     pair 只用来把同一技术的模式登记和算法登记互相指出来，不从总数里扣掉。 */
  function axisList() { return window.AXES || []; }

  function kindMeta(axis, cat) {
    var list = axisList();
    for (var i = 0; i < list.length; i++) {
      if (list[i].name !== axis) continue;
      var kinds = list[i].kinds || [];
      for (var j = 0; j < kinds.length; j++) {
        if (kinds[j].name === cat) return { axis: list[i], kind: kinds[j], index: i * 100 + j };
      }
    }
    return null;
  }

  function kindLabel(r) {
    if (r && r.axis && r.cat) return r.axis + ' · ' + r.cat;
    return (r && r.cat) || '';
  }

  function kindColor(axis, cat) {
    var m = kindMeta(axis, cat);
    if (m && m.kind.color) return m.kind.color;
    if (m && m.axis.color) return m.axis.color;
    return '#4c6578';
  }

  function axisColor(name) {
    var list = axisList();
    for (var i = 0; i < list.length; i++) if (list[i].name === name) return list[i].color || '#4c6578';
    return '#4c6578';
  }

  function oldKindName(r) {
    var m = kindMeta(r.axis, r.cat);
    return (m && m.kind.old) || '';
  }

  function kindIndex(r) {
    var m = kindMeta(r.axis, r.cat);
    return m ? m.index : 9999;
  }

  function modeFamily(r) {
    if (/^m-fa/.test(r.id)) return 'fa';
    if (r.id === 'm-c8') return 'kv';
    if (/稀疏|SVD/i.test((r.name || '') + ' ' + (r.en || ''))) return 'sparse';
    return 'linear';
  }

  function termCensus() {
    var byGroup = {};
    (window.TERMS || []).forEach(function (t) {
      if (!t || !t.g) return;
      byGroup[t.g] = (byGroup[t.g] || 0) + 1;
    });
    return byGroup;
  }

  function counts() {
    var RAW = window.RAW || [];
    var byKind = {};
    var byAxis = {};
    var families = { linear: 0, sparse: 0, kv: 0, fa: 0 };
    var pairIds = {};
    var paired = 0;
    RAW.forEach(function (r) {
      var label = kindLabel(r);
      if (label) byKind[label] = (byKind[label] || 0) + 1;
      if (r.axis) byAxis[r.axis] = (byAxis[r.axis] || 0) + 1;
      if (r.cat === '模式') families[modeFamily(r)]++;
      if (r.pair) {
        pairIds[r.pair] = true;
        paired++;
      }
    });
    var byGroup = termCensus();
    var termN = 0;
    Object.keys(byGroup).forEach(function (g) { termN += byGroup[g]; });
    var kindN = Object.keys(byKind).length;
    return {
      entries: RAW.length,
      axes: axisList().length || Object.keys(byAxis).length,
      kinds: kindN,
      categories: kindN,
      pairs: Object.keys(pairIds).length,
      paired: paired,
      algos: RAW.filter(function (r) { return r.axis === '对象' && r.cat === '算法'; }).length,
      modes: families.linear + families.sparse + families.kv + families.fa,
      modeLinear: families.linear,
      modeSparse: families.sparse,
      modeKv: families.kv,
      modeFa: families.fa,
      steps: (window.STEPS || []).length,
      terms: termN,
      termGroups: Object.keys(byGroup).length,
      byKind: byKind,
      byAxis: byAxis,
      byGroup: byGroup
    };
  }

  function countValue(c, key) {
    if (key.indexOf('axis:') === 0) return c.byAxis[key.slice(5)];
    if (key.indexOf('kind:') === 0) return c.byKind[key.slice(5)];
    if (key.indexOf('term:') === 0) return c.byGroup[key.slice(5)];
    return c[key];
  }

  function fillAxisSelect() {
    var sel = el('fAxis');
    if (!sel || !window.RAW) return;
    var cur = algoState.axis || sel.value || 'all';
    var c = counts();
    var html = '<option value="all">全部轴</option>';
    axisList().forEach(function (a) {
      var n = c.byAxis[a.name] || 0;
      if (!n) return;
      html += '<option value="' + esc(a.name) + '">' + esc(a.name) + '</option>';
    });
    sel.innerHTML = html;
    sel.value = html.indexOf('value="' + cur + '"') >= 0 ? cur : 'all';
    algoState.axis = sel.value;
  }

  function fillCatSelect() {
    var sel = el('fCat');
    if (!sel || !window.RAW) return;
    var axis = algoState.axis || 'all';
    var cur = algoState.cat || 'all';
    var html = '<option value="all">' + (axis === 'all' ? '全部类别' : '该轴全部类别') + '</option>';
    var curOk = cur === 'all';
    axisList().forEach(function (a) {
      if (axis !== 'all' && a.name !== axis) return;
      var opts = '';
      (a.kinds || []).forEach(function (k) {
        var n = window.RAW.filter(function (r) { return r.axis === a.name && r.cat === k.name; }).length;
        if (!n) return;
        if (k.name === cur) curOk = true;
        opts += '<option value="' + esc(k.name) + '">' + esc(a.name) + ' · ' + esc(k.name) + '</option>';
      });
      if (opts) html += '<optgroup label="' + esc(a.name) + '">' + opts + '</optgroup>';
    });
    sel.innerHTML = html;
    if (!curOk) {
      algoState.cat = 'all';
      cur = 'all';
    }
    sel.value = cur;
  }

  function fillStats() {
    var nodes = $$('[data-count]');
    if (nodes.length) {
      var c = counts();
      nodes.forEach(function (n) {
        var v = countValue(c, n.getAttribute('data-count') || '');
        if (v != null) n.textContent = String(v);
      });
    }
    fillAxisSelect();
    fillCatSelect();
  }

  function pageBlurb(p) {
    return p.d;
  }

  /* ---------------- 代码块 ---------------- */
  function highlight(src, lang) {
    return src.split('\n').map(function (line) {
      var out = esc(line);
      if (/^\s*(#|\/\/)/.test(line)) return '<span class="tok-com">' + out + '</span>';
      if (lang === 'json') {
        out = out.replace(/(&quot;[^&]*?&quot;)(\s*:)?/g, function (m, str, colon) {
          return colon
            ? '<span class="tok-key">' + str + '</span>' + colon
            : '<span class="tok-str">' + str + '</span>';
        });
        out = out.replace(/(:\s*)(-?\d+(?:\.\d+)?)/g, function (m, a, b) {
          return a + '<span class="tok-num">' + b + '</span>';
        });
        return out;
      }
      out = out.replace(/^(\s*)([\w.-]+)(\s*:)/, function (m, a, b, c2) {
        return a + '<span class="tok-key">' + b + '</span>' + c2;
      });
      out = out.replace(/(^|\s)(--?[A-Za-z][\w-]*)/g, function (m, a, b) {
        return a + '<span class="tok-fn">' + b + '</span>';
      });
      return out;
    }).join('\n');
  }
  function applyHighlight() {
    $$('pre > code[data-lang]').forEach(function (code) {
      if (code.getAttribute('data-hl') === '1') return;
      code.innerHTML = highlight(code.textContent, code.getAttribute('data-lang'));
      code.setAttribute('data-hl', '1');
    });
  }
  function bindCopy() {
    $$('.codebar').forEach(function (bar) {
      var btn = bar.querySelector('.copy-btn');
      var pre = bar.nextElementSibling;
      if (!btn || !pre) return;
      btn.addEventListener('click', function () {
        var text = pre.innerText;
        function done() { btn.textContent = '已复制'; setTimeout(function () { btn.textContent = '复制'; }, 1400); }
        if (navigator.clipboard && navigator.clipboard.writeText) {
          navigator.clipboard.writeText(text).then(done, done);
        } else {
          var ta = document.createElement('textarea');
          ta.value = text; document.body.appendChild(ta); ta.select();
          try { document.execCommand('copy'); } catch { }
          document.body.removeChild(ta); done();
        }
      });
    });
  }

  /* ---------------- 条目索引 ---------------- */
  var algoState = { q: '', axis: 'all', cat: 'all', step: 'all', risk: 'all', sort: 'cat' };

  function algoDetail(r) {
    var unrecorded = [];
    function row(label, val) {
      if (!val) return '';
      var trimmed = String(val).trim();
      if (trimmed === '知识库尚未给出统一数值' || trimmed === '知识库尚未给出统一数值。') {
        unrecorded.push(label);
        return '';
      }
      return '<dt>' + label + '</dt><dd>' + esc(val) + '</dd>';
    }
    var rows = row('实现概要', r.p) +
      row('优点', r.pros) +
      row('代价与局限', r.cons) +
      row('适配模型', r.scope) +
      row('精度证据', r.prec) +
      row('算力开销', r.comp) +
      row('硬件平台', r.hw) +
      row('落地约束', r.lim) +
      row('配置要点', r.cfg);
    if (unrecorded.length) {
      rows += '<dt>暂无公开记录</dt><dd class="muted">' + esc(unrecorded.join('、')) + '（本库尚未收录统一数值，不作推测）</dd>';
    }
    return '<div class="algo-body">' +
      (r.viz ? '<div class="entry-viz" data-entry-viz="' + esc(r.viz) + '"></div>' : '') +
      '<dl class="kv">' + rows + '</dl>' +
      '<div class="flexrow" style="margin-top:14px">' +
      (r.steps || []).map(function (s) { return stepChip(s); }).join('') +
      '<a class="badge ghost" href="pipeline.html">查看完整流程</a>' +
      '</div>' +
      '<div class="flexrow" style="margin-top:14px"><b class="small">主题正文</b>' + (r.read || []).map(function (reference) {
        return '<a class="badge ghost" href="' + esc(reference[1]) + '">' + esc(reference[0]) + '</a>';
      }).join('') + '</div>' +
      (r.src ? '<div class="src">来源：' + (r.sources || []).map(function (reference) {
        var external = /^https:\/\//.test(reference[1]);
        return '<a href="' + esc(reference[1]) + '"' + (external ? ' target="_blank" rel="noopener"' : '') + '>' + esc(reference[0]) + '</a>';
      }).join(' · ') + '</div>' : '') +
      pairNote(r) +
      '</div>';
  }

  function pairMates(r) {
    if (!r.pair) return [];
    return (window.RAW || []).filter(function (o) { return o.id !== r.id && o.pair === r.pair; });
  }

  function pairNote(r) {
    var mates = pairMates(r);
    if (!mates.length) return '';
    var links = mates.map(function (o) {
      return '<a class="badge ghost" href="algorithms.html#algo-' + esc(o.id) + '">' +
        esc(kindLabel(o)) + ' · ' + esc(o.name) + '</a>';
    }).join('');
    return '<div class="flexrow" style="margin-top:10px"><span class="badge cat">同一技术的另一类登记</span>' + links + '</div>' +
      '<p class="small muted" style="margin:6px 0 0">模式写位宽和动静态配置，算法写方法。</p>';
  }

  function algoMatches(r) {
    var st = algoState;
    if (st.axis !== 'all' && r.axis !== st.axis) return false;
    if (st.cat !== 'all' && r.cat !== st.cat) return false;
    if (st.step !== 'all' && (r.steps || []).indexOf(st.step) < 0) return false;
    if (st.risk !== 'all') {
      if (st.risk === 'high' && r.risk < 4) return false;
      if (st.risk === 'mid' && r.risk !== 3) return false;
      if (st.risk === 'low' && r.risk >= 3) return false;
    }
    if (st.q) {
      var hay = [r.name, r.en, r.axis, r.cat, kindLabel(r), oldKindName(r), r.p, r.pros, r.cons, r.scope, r.prec, r.comp, r.hw, r.lim, r.cfg]
        .join(' ').toLowerCase();
      if (hay.indexOf(st.q) < 0) return false;
    }
    return true;
  }

  function renderAlgos() {
    var host = el('algoList');
    // 数据未到时保留 HTML 里的静态目录，避免把条目名清掉。
    if (!host || !window.RAW) return;
    var list = window.RAW.filter(algoMatches);

    if (algoState.sort === 'risk-desc') list.sort(function (a, b) { return b.risk - a.risk || a.name.localeCompare(b.name, 'zh'); });
    else if (algoState.sort === 'risk-asc') list.sort(function (a, b) { return a.risk - b.risk || a.name.localeCompare(b.name, 'zh'); });
    else if (algoState.sort === 'name') list.sort(function (a, b) { return a.name.localeCompare(b.name, 'zh'); });
    else list.sort(function (a, b) {
      var d = kindIndex(a) - kindIndex(b);
      return d !== 0 ? d : a.name.localeCompare(b.name, 'zh');
    });

    var html = '', lastAxis = '', lastCat = '';
    list.forEach(function (r) {
      if (algoState.sort === 'cat' && r.axis !== lastAxis) {
        lastAxis = r.axis;
        lastCat = '';
        html += '<div class="group-head axis"><span class="dot" style="background:' + axisColor(r.axis) + '"></span>' +
          '<b>' + esc(r.axis) + '</b></div>';
      }
      if (algoState.sort === 'cat' && r.cat !== lastCat) {
        lastCat = r.cat;
        html += '<div class="group-head kind"><span class="dot" style="background:' + kindColor(r.axis, r.cat) + '"></span>' +
          '<b>' + esc(r.cat) + '</b></div>';
      }
      html += '<details class="algo" id="algo-' + esc(r.id) + '">' +
        '<summary>' +
        '<span class="title"><b>' + esc(r.name) + '</b><span>' + esc(r.en || '') + '</span>' +
        '<em>' + esc(truncate(r.p, 74)) + '</em></span>' +
        '<span>' + catBadge(r) + (r.viz ? ' <span class="badge viz">图解</span>' : '') + '</span>' +
        '<span class="riskcell">风险' + riskBadge(r.risk) + '</span>' +
        '<span class="arrow">▶</span>' +
        '</summary>' + algoDetail(r) + '</details>';
    });

    host.innerHTML = list.length ? html
      : '<div class="card empty">没有匹配的条目，试试减少筛选条件或更换关键词。</div>';

    var cnt = el('algoCount');
    if (cnt) cnt.innerHTML = '显示 <b>' + list.length + '</b> 条';
  }

  function bindAlgoFilters() {
    if (!el('algoList')) return;
    var q = el('fQ'), axis = el('fAxis'), cat = el('fCat'), step = el('fStep'), risk = el('fRisk'), sort = el('fSort');
    if (q) q.addEventListener('input', function () { algoState.q = q.value.trim().toLowerCase(); renderAlgos(); });
    if (axis) axis.addEventListener('change', function () {
      algoState.axis = axis.value;
      algoState.cat = 'all';
      fillCatSelect();
      renderAlgos();
    });
    if (cat) cat.addEventListener('change', function () { algoState.cat = cat.value; renderAlgos(); });
    if (step) step.addEventListener('change', function () { algoState.step = step.value; renderAlgos(); });
    if (risk) risk.addEventListener('change', function () { algoState.risk = risk.value; renderAlgos(); });
    if (sort) sort.addEventListener('change', function () { algoState.sort = sort.value; renderAlgos(); });

    var expand = el('expandAll');
    if (expand) expand.addEventListener('click', function () {
      var all = $$('#algoList details.algo');
      var open = all.some(function (d) { return !d.open; });
      all.forEach(function (d) { d.open = open; });
      expand.textContent = open ? '收起全部' : '展开全部';
    });

    var reset = el('resetFilters');
    if (reset) reset.addEventListener('click', function () {
      algoState = { q: '', axis: 'all', cat: 'all', step: 'all', risk: 'all', sort: 'cat' };
      if (q) q.value = ''; if (axis) axis.value = 'all'; if (step) step.value = 'all';
      if (risk) risk.value = 'all'; if (sort) sort.value = 'cat';
      fillCatSelect();
      renderAlgos();
    });

    var qpStep = '';
    try { qpStep = new URLSearchParams(location.search).get('step') || ''; } catch { qpStep = ''; }
    if (qpStep && step && step.querySelector('option[value="' + qpStep + '"]')) {
      algoState.step = qpStep;
      step.value = qpStep;
      renderAlgos();
    }
  }

  function bindReference() {
    var host = el('termList'), input = el('referenceQ');
    if (!host || !input || !window.RAW) return;
    var topics = [
      { name: '数值表示', hint: '格式、位宽与量化参数' },
      { name: '粒度与参数获取', hint: '共享范围、静态与动态' },
      { name: '模式与结构', hint: '权重、激活与注意力缓存' },
      { name: '算法与机制', hint: '平滑、旋转、舍入与补偿' },
      { name: '工程与部署', hint: '校准、调优、导出与引擎' },
      { name: '评测与案例', hint: '精度、性能与复现证据' }
    ];
    var associations = {
      'W8A8': ['m-w8a8s', 'm-w8a8d', 'm-w8a8fp8', 'm-w8a8mx'],
      'W4A4': ['m-w4a4', 'm-w4a4mx', 'm-w4a4ds'],
      'W4A8': ['m-w4a8', 'm-w4a8mx'],
      'W4A16': ['m-w4a16'], 'W8A16': ['m-w8a16'],
      'NVFP4': ['m-nvfp4'], 'PD-Mix': ['m-w8a8mix', 'a-pdmix'],
      'KVCache 量化': ['m-c8', 'a-kvcache'],
      'FA 量化': ['a-fa3', 'm-fa8h', 'm-fa8d', 'm-fafp8', 'm-famx4', 'm-faq8kv8', 'm-faqkmx8', 'm-fafp8kv8'],
      '稀疏量化（S）': ['m-w8a8spr', 'm-floatsparse', 'a-floatsparse'],
      'RTN': ['a-rtn'], 'QAT': ['a-qat'], '2:4 结构化稀疏': ['a-sparse-24'],
      'MinMax': ['a-minmax'], 'SmoothQuant': ['o-smoothquant'],
      'Iterative Smooth': ['o-iterative-smooth'], 'Flex Smooth Quant': ['o-flex-smooth'],
      'AWQ': ['o-awq', 'o-flex-awq-ssz'], 'GPTQ': ['a-gptq'],
      '旋转类方法': ['o-quarot', 'o-adapt-rotation'],
      '敏感层分析': ['s-std', 's-quantile', 's-kurtosis', 's-attn-mse', 's-layer-mse', 's-model-mse'],
      '注意力头分析': ['s-ra-compress'],
      '校准集': ['c-mix-calib', 'c-custom-calib', 'c-calib-scale', 'c-calib-risk'],
      '自动调优': ['t-standing-high', 't-standing-high-exp', 't-binary-fallback'],
      'AscendV1': ['f-ascendv1'], 'compressed-tensors': ['f-compressed-tensors'],
      'AISBench': ['v-aisbench'], '伪量化': ['v-msmodelslim-eval']
    };
    var records = window.RAW;
    var assigned = {};
    var cards = $$('.term', host).map(function (term, index) {
      var name = $('b', term).textContent;
      var group = window.TERMS[index].g;
      if (group === '工程与评测') group = /^(AISBench|badcase)$/.test(name) ? '评测与案例' : '工程与部署';
      var entries = records.filter(function (record) { return (associations[name] || []).indexOf(record.id) >= 0; });
      entries.forEach(function (record) { assigned[record.id] = true; });
      return { id: 'term-' + (index + 1), name: name, group: group, definition: term.innerHTML, entries: entries };
    });
    records.filter(function (record) { return !assigned[record.id]; }).forEach(function (record) {
      var group = record.cat === '模式' ? '模式与结构'
        : ['算法', '抑制', '分析'].indexOf(record.cat) >= 0 ? '算法与机制'
        : ['评测', '案例'].indexOf(record.cat) >= 0 ? '评测与案例' : '工程与部署';
      cards.push({ id: 'entry-' + record.id, name: record.name, group: group,
        definition: '<b>' + esc(record.name) + '</b><span class="en">' + esc(record.en || '') + '</span><p>' + esc(record.p) + '</p>', entries: [record] });
    });
    cards.forEach(function (card) {
      var plain = document.createElement('div');
      plain.innerHTML = card.definition;
      card.search = (plain.textContent + ' ' + card.entries.map(function (record) {
        return [record.name, record.en, record.cat, record.p, record.cfg, record.hw, record.lim, record.scope, record.pros, record.cons, record.prec, record.comp].join(' ');
      }).join(' ')).toLowerCase();
    });
    var state = { topic: 'all', q: '', step: 'all', risk: 'all' };
    var step = el('referenceStep'), risk = el('referenceRisk');
    (window.STEPS || []).forEach(function (item) {
      var option = document.createElement('option');
      option.value = item.id;
      option.textContent = item.no + ' ' + item.title;
      step.appendChild(option);
    });
    function matchingEntries(card) {
      return card.entries.filter(function (record) {
        return (state.step === 'all' || (record.steps || []).indexOf(state.step) >= 0) &&
          (state.risk === 'all' || riskClass(record.risk) === state.risk);
      });
    }
    function matches(card) {
      return (!state.q || card.search.indexOf(state.q) >= 0) &&
        (state.step === 'all' && state.risk === 'all' || matchingEntries(card).length > 0);
    }
    function render() {
      var matched = cards.filter(matches);
      var visible = matched.filter(function (card) { return state.topic === 'all' || card.group === state.topic; });
      var availableTopics = [{ name: 'all', label: '全部主题' }].concat(topics);
      el('referenceTopics').innerHTML = availableTopics.map(function (topic) {
        var total = matched.filter(function (card) { return topic.name === 'all' || card.group === topic.name; }).length;
        return '<button type="button" class="reference-topic" data-topic="' + esc(topic.name) + '" aria-pressed="' + (state.topic === topic.name) + '">' + esc(topic.label || topic.name) + '<span>' + total + '</span></button>';
      }).join('');
      host.innerHTML = topics.map(function (topic) {
        var rows = visible.filter(function (card) { return card.group === topic.name; });
        if (!rows.length) return '';
        return '<section class="reference-group"><div class="reference-group-head"><h3>' + esc(topic.name) + '</h3><span>' + esc(topic.hint) + ' · ' + rows.length + ' 项</span></div><div class="reference-grid">' + rows.map(function (card) {
          var entries = matchingEntries(card);
          return '<article class="reference-item" id="' + card.id + '"><div class="term reference-definition">' + card.definition + '</div>' +
            (entries.length ? '<div class="reference-implementations"><span class="reference-caption">实现与约束 · ' + entries.length + '</span>' + entries.map(function (record) {
              return '<details class="algo" id="algo-' + esc(record.id) + '"><summary><span class="title"><b>' + esc(record.name) + '</b>' + (record.viz ? ' <span class="badge viz">图解</span>' : '') + '</span><span class="riskcell">风险' + riskBadge(record.risk) + '</span><span class="arrow">▶</span></summary>' + algoDetail(record) + '</details>';
            }).join('') + '</div>' : '') + '</article>';
        }).join('') + '</div></section>';
      }).join('') || '<div class="card empty"><b>没有匹配的术语或实现</b><p>试试更短的关键词，或使用“重置筛选”查看全部主题。</p></div>';
      el('referenceCount').textContent = '显示 ' + visible.length + ' / ' + cards.length + ' 项 · ' + visible.reduce(function (total, card) { return total + matchingEntries(card).length; }, 0) + ' 条实现';
    }
    input.addEventListener('input', function () { state.q = input.value.trim().toLowerCase(); render(); });
    el('referenceTopics').addEventListener('click', function (event) {
      var button = event.target.closest('[data-topic]');
      if (!button) return;
      state.topic = button.getAttribute('data-topic');
      render();
      var selected = $$('[data-topic]', el('referenceTopics')).filter(function (item) { return item.getAttribute('data-topic') === state.topic; })[0];
      if (selected) selected.focus();
    });
    step.addEventListener('change', function () { state.step = step.value; render(); });
    risk.addEventListener('change', function () { state.risk = risk.value; render(); });
    function reset() {
      state = { topic: 'all', q: '', step: 'all', risk: 'all' };
      input.value = ''; step.value = 'all'; risk.value = 'all';
    }
    el('referenceReset').addEventListener('click', function () { reset(); render(); input.focus(); });
    function revealHash() {
      var anchor = location.hash.slice(1);
      if (!cards.some(function (card) { return card.id === anchor || card.entries.some(function (record) { return 'algo-' + record.id === anchor; }); })) return;
      reset(); render(); openFromHash();
    }
    var params = new URLSearchParams(location.search);
    input.value = params.get('q') || '';
    state.q = input.value.trim().toLowerCase();
    if ((window.STEPS || []).some(function (item) { return item.id === params.get('step'); })) state.step = step.value = params.get('step');
    if (state.step !== 'all') el('referenceStep').closest('details').open = true;
    render();
    revealHash();
    window.addEventListener('hashchange', revealHash);
  }

  function openFromHash() {
    if (!location.hash) return;
    var id = location.hash.slice(1);
    var node = document.getElementById(id);
    if (node && node.tagName === 'DETAILS') node.open = true;
    if (node) setTimeout(function () { node.scrollIntoView({ block: 'start' }); }, 60);
  }

  /* ---------------- 流程详情 ---------------- */
  function renderSteps() {
    var host = el('stepDetails');
    // 环节数据未到时保留 HTML 里的静态目录。
    if (!host || !window.STEPS) return;
    var RAW = window.RAW || [];

    function flowCell(kind, color, items) {
      if (!(items || []).length) return '';
      return '<div class="sf"><div class="sf-k"><i style="background:' + color + '"></i>' + kind + '</div><ul>' +
        items.map(function (x) { return '<li>' + esc(x) + '</li>'; }).join('') + '</ul></div>';
    }

    host.innerHTML = (window.STEPS || []).map(function (s) {
      var rel = RAW.filter(function (r) { return (r.steps || []).indexOf(s.id) >= 0; });
      var chips = rel.slice(0, 6).map(function (r) {
        return '<a class="badge ghost" href="algorithms.html#algo-' + esc(r.id) + '">' + esc(r.name) + '</a>';
      }).join('');
      var more = rel.length > 6
        ? '<a class="badge ghost" href="algorithms.html?step=' + encodeURIComponent(s.id) + '">查看全部</a>' : '';
      var docs = (s.docs || []).map(function (d) {
        var reference = window.sourceReference(d[1]);
        return '<a class="badge ghost" href="' + esc(reference[1]) + '" target="_blank" rel="noopener">' + esc(d[0]) + '</a>';
      }).join('');

      return '<article class="step-card" id="' + s.id + '">' +
        '<div class="step-head">' +
        '<div class="step-no" style="background:' + s.color + '">' + s.no + '</div>' +
        '<div style="min-width:0">' +
        '<h3>' + esc(s.title) + '</h3>' +
        '<p class="small muted mb0">' + esc(s.brief) + '</p>' +
        '<div class="meta">' +
        '<span class="badge ghost">' + esc(s.phase) + '</span>' +
        '<span class="badge step">关联条目 ' + rel.length + '</span>' +
        '</div></div></div>' +
        '<div class="step-flow">' +
        flowCell('目标', '#0b4a7a', s.objective) +
        flowCell('关键动作', '#0e7c86', s.ops) +
        ((s.read || []).length ? '<div class="sf"><div class="sf-k">主题详解</div><ul>' + s.read.map(function (link) { return '<li><a href="' + esc(link[1]) + '">' + esc(link[0]) + '</a></li>'; }).join('') + '</ul></div>' : '') +
        flowCell('产出物', '#1d7a4c', s.outputs) +
        flowCell('风险边界', '#b26a00', s.risks) +
        '</div>' +
        '<details class="step-cfg"><summary>关键配置与作用</summary>' +
        '<pre><code data-lang="bash">' + esc(s.cmd) + '</code></pre></details>' +
        '<div class="step-foot">' +
        (s.id === 's5' ? '<a class="badge cat" href="recipe.html">打开配方拼图在线生成 YAML →</a>' : '') +
        (chips ? '<span class="badge cat">相关条目</span>' + chips + more : '') +
        (docs ? '<span class="badge cat">延伸阅读</span>' + docs : '') +
        '</div></article>';
    }).join('');
    applyHighlight();
  }

  /* ---------------- 跨页目录 ----------------
     模式、引擎、格式的全文只在条目索引展开。这些页只留名称和锚点，
     整段替换静态目录，避免无脚本列表和脚本列表同时出现。 */
  function renderPointerList(hostId, list) {
    var host = el(hostId);
    if (!host || !window.RAW) return;
    host.innerHTML = '<div class="card"><ul class="small mb0">' + list.map(function (r) {
      return '<li id="algo-' + esc(r.id) + '"><a href="algorithms.html#algo-' + esc(r.id) + '"><b>' +
        esc(r.name) + '</b></a><span class="muted"> · ' + esc(r.en || '') + '</span></li>';
    }).join('') + '</ul></div>';
  }

  function renderModes() {
    if (!el('modeCards') || !window.RAW) return;
    renderPointerList('modeCards', window.RAW.filter(function (r) {
      return r.axis === '对象' && r.cat === '模式';
    }));
  }

  function renderCardList(hostId, cat) {
    if (!el(hostId) || !window.RAW) return;
    renderPointerList(hostId, window.RAW.filter(function (r) { return r.cat === cat; }));
  }

  /* 案例锚点留在实测叙述上。这里只生成跳转，不再展开第二套详情。 */
  function renderCasePointers() {
    var host = el('caseCards');
    if (!host || !window.RAW) return;
    var list = window.RAW.filter(function (r) { return r.cat === '案例'; });
    host.innerHTML = '<div class="card"><ul class="small mb0">' + list.map(function (r) {
      return '<li><a href="#algo-' + esc(r.id) + '"><b>' + esc(r.name) + '</b></a>' +
        '<span class="muted"> · ' + esc(r.en || '') + '</span></li>';
    }).join('') + '</ul></div>';
  }

  /* ---------------- 术语过滤 ---------------- */
  function bindTermFilter() {
    var input = el('termQ');
    if (!input) return;
    var items = $$('#termList .term');
    var cnt = el('termCount');

    function apply() {
      var q = input.value.trim().toLowerCase();
      var shown = 0;
      items.forEach(function (it) {
        var hit = !q || it.textContent.toLowerCase().indexOf(q) >= 0;
        it.classList.toggle('hidden', !hit);
        if (hit) shown++;
      });
      if (cnt) {
        var total = counts().terms || items.length;
        cnt.innerHTML = q
          ? ('匹配 <b>' + shown + '</b> / ' + total + ' 条')
          : ('<b>' + total + '</b> 条');
      }
    }

    input.addEventListener('input', apply);

    var qp = '';
    try { qp = new URLSearchParams(location.search).get('q') || ''; } catch { qp = ''; }
    if (qp) input.value = qp;
    apply();
  }

  /* ---------------- 动图播放控制 ----------------
     默认静止；滚动进入视口后才播放，离开视口即暂停。
     用户手动暂停后不再自动恢复；收起的 <details> 展开进入视口时同样生效。 */
  function bindMotion() {
    $$('.motion').forEach(function (fig) {
      var btn = fig.querySelector('.mbtn');
      var userPaused = false;
      function setPaused(paused) {
        fig.classList.toggle('paused', paused);
        if (!btn) return;
        btn.textContent = paused ? '播放' : '暂停';
        btn.setAttribute('aria-pressed', paused ? 'true' : 'false');
      }
      if (btn) btn.addEventListener('click', function () {
        userPaused = !fig.classList.contains('paused');
        setPaused(userPaused);
      });
      if (!('IntersectionObserver' in window)) { setPaused(false); return; }
      setPaused(true);
      var io = new IntersectionObserver(function (entries) {
        entries.forEach(function (entry) {
          if (!entry.isIntersecting) setPaused(true);
          else if (!userPaused) setPaused(false);
        });
      }, { threshold: 0.3 });
      io.observe(fig);
    });
  }

  /* ---------------- 本页跳转 ----------------
     <body data-jumps> 的长页在页头下方生成一行章节入口；只在没有侧栏目录的页面使用。 */
  function mountPageJumps() {
    var head = $('.page-head');
    if (!document.body.hasAttribute('data-jumps') || !head || el('toc')) return;
    var links = $$('main section.block[id] > h2').map(function (h2) {
      var clone = h2.cloneNode(true);
      $$('.num, .anchor-link', clone).forEach(function (n) { n.parentNode.removeChild(n); });
      var num = h2.querySelector('.num');
      var title = clone.textContent.replace(/\s+/g, ' ').trim();
      if (!title) return '';
      return '<a href="#' + h2.parentNode.id + '">' + (num ? '<b>' + esc(num.textContent.trim()) + '</b>' : '') + esc(title) + '</a>';
    }).filter(Boolean);
    if (links.length < 3) return;
    var nav = document.createElement('nav');
    nav.className = 'page-jumps';
    nav.setAttribute('aria-label', '本页章节');
    nav.innerHTML = '<span>本页</span>' + links.join('');
    head.insertAdjacentElement('afterend', nav);
  }

  /* ---------------- 窄屏图表滑动提示 ---------------- */
  function bindScrollHints() {
    var figs = $$('.vz, .motion, .flow-figure, .qv');
    function sync() {
      figs.forEach(function (fig) {
        var box = fig.classList.contains('vz') ? fig.querySelector('.vz-body') :
          fig.classList.contains('qv') ? fig.querySelector('.qv-canvas') : fig;
        if (!box) return;
        var over = box.scrollWidth - box.clientWidth > 4;
        fig.classList.toggle('is-scrollable', over);
        if (over) {
          if (!box.hasAttribute('tabindex')) {
            box.setAttribute('tabindex', '0');
            box.setAttribute('data-scroll-tab', '');
          }
        } else if (box.hasAttribute('data-scroll-tab')) {
          box.removeAttribute('tabindex');
          box.removeAttribute('data-scroll-tab');
        }

        var hint = null;
        for (var i = 0; i < fig.children.length; i++) {
          if (fig.children[i].classList.contains('scroll-hint')) { hint = fig.children[i]; break; }
        }

        if (over && !hint) {
          hint = document.createElement('span');
          hint.className = 'scroll-hint';
          hint.setAttribute('aria-hidden', 'true');
          hint.textContent = '左右滑动查看完整图';
          var cap = fig.querySelector('figcaption, .figure-cap');
          if (cap) fig.insertBefore(hint, cap); else fig.appendChild(hint);
        } else if (!over && hint) {
          fig.removeChild(hint);
        }
      });
    }
    sync();
    var t = null;
    window.addEventListener('resize', function () {
      clearTimeout(t);
      t = setTimeout(sync, 160);
    });
    /* 折叠区展开后图区宽度才确定，需要重新判断是否可横向滚动 */
    document.addEventListener('toggle', function () { setTimeout(sync, 60); }, true);
  }

  /* ---------------- 目录高亮 + 折叠 ---------------- */
  function bindToc() {
    var toc = el('toc');
    if (!toc) return;
    var links = $$('a[href^="#"]', toc);

    var toggle = document.createElement('button');
    toggle.type = 'button';
    toggle.className = 'toc-toggle';
    toggle.setAttribute('aria-expanded', 'false');
    toggle.innerHTML = '<span>本页目录</span><i>▾</i>';
    toc.insertBefore(toggle, toc.firstChild);

    toggle.addEventListener('click', function () {
      var open = toc.classList.toggle('open');
      toggle.setAttribute('aria-expanded', open ? 'true' : 'false');
    });
    links.forEach(function (a) {
      a.addEventListener('click', function () {
        toc.classList.remove('open');
        toggle.setAttribute('aria-expanded', 'false');
      });
    });

    var map = {};
    links.forEach(function (a) { map[a.getAttribute('href').slice(1)] = a; });
    var secs = Object.keys(map).map(function (id) { return document.getElementById(id); })
      .filter(Boolean);
    if (!secs.length || !('IntersectionObserver' in window)) return;
    var io = new IntersectionObserver(function (entries) {
      entries.forEach(function (e) {
        if (!e.isIntersecting) return;
        links.forEach(function (a) { a.classList.remove('on'); });
        var a = map[e.target.id];
        if (a) a.classList.add('on');
      });
    }, { rootMargin: '-88px 0px -70% 0px', threshold: 0 });
    secs.forEach(function (s) { io.observe(s); });
  }

  /* ---------------- 滚动进入 ---------------- */
  function revealOnScroll() {
    if (!('IntersectionObserver' in window)) return;
    if (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    var targets = $$('.page-head, section.block:not(#reference), .hero .inner, .kpis, .panel');
    if (!targets.length) return;
    var io = new IntersectionObserver(function (entries) {
      entries.forEach(function (e) {
        if (!e.isIntersecting) return;
        e.target.classList.add('in');
        io.unobserve(e.target);
      });
    }, { rootMargin: '0px 0px -6% 0px', threshold: 0.04 });
    targets.forEach(function (t) {
      t.classList.add('reveal');
      io.observe(t);
    });
  }

  /* ---------------- 全站搜索 ---------------- */
  var SEARCH = { index: null, ready: null, open: false, sel: 0, items: [] };

  /* 搜索索引要读 RAW / STEPS / TERMS，但多数页面不再静态引入数据脚本。
     首次打开搜索时按需注入；版本号由 scripts/sync-versions.mjs 统一维护。 */
  var LAZY_DATA = {
    data: 'assets/data.js?v=15',
    glossary: 'assets/glossary-data.js?v=1'
  };
  var lazyScripts = {};

  function loadScript(src) {
    if (lazyScripts[src]) return lazyScripts[src];
    lazyScripts[src] = new Promise(function (resolve, reject) {
      var node = document.createElement('script');
      node.src = src;
      node.onload = function () { resolve(); };
      node.onerror = function () { reject(new Error('无法加载 ' + src)); };
      document.head.appendChild(node);
    });
    return lazyScripts[src];
  }

  function ensureSearchData() {
    var need = [];
    if (!window.RAW) need.push(LAZY_DATA.data);
    if (!window.TERMS) need.push(LAZY_DATA.glossary);
    if (!need.length) return Promise.resolve();
    return Promise.all(need.map(loadScript)).catch(function () {
      /* 加载失败时降级为只索引页面与工具，不阻断搜索面板 */
    });
  }

  function searchReady() {
    if (!SEARCH.ready) {
      SEARCH.ready = ensureSearchData().then(function () { buildSearchIndex(); });
    }
    return SEARCH.ready;
  }

  function buildSearchIndex() {
    if (SEARCH.index) return SEARCH.index;
    var idx = [];
    PAGES.forEach(function (p) {
      var blurb = pageBlurb(p);
      idx.push({
        g: '页面', t: p.label, s: blurb, href: p.href,
        k: (p.label + ' ' + p.d + ' ' + blurb).toLowerCase()
      });
    });
    idx.push({
      g: '工具', t: '3D 架构对照工具', s: '双模型三维剖面 · 量化着色 · 导览',
      href: '3d/', k: '3d 架构 对照 工具 三维 模型 剖面 量化 导览'
    });

    (window.RAW || []).forEach(function (r) {
      var href;
      if (r.cat === '模式') href = 'modes.html#algo-' + r.id;
      else if (r.cat === '引擎' || r.cat === '格式') href = 'hardware.html#algo-' + r.id;
      else if (r.cat === '案例') href = 'benchmarks.html#algo-' + r.id;
      else href = 'algorithms.html#algo-' + r.id;
      idx.push({
        g: kindLabel(r),
        t: r.name, s: (r.en ? r.en + ' · ' : '') + kindLabel(r), href: href,
        k: [r.name, r.en, r.axis, r.cat, kindLabel(r), oldKindName(r), r.p, r.pros, r.cons, r.scope, r.cfg].join(' ').toLowerCase()
      });
    });

    (window.STEPS || []).forEach(function (s) {
      idx.push({
        g: '流程环节', t: s.no + ' ' + s.title, s: s.phase + ' · ' + s.brief,
        href: 'pipeline.html#' + s.id,
        k: [s.title, s.brief, s.phase, (s.ops || []).join(' ')].join(' ').toLowerCase()
      });
    });

    (window.TERMS || []).forEach(function (term) {
      var nm = term.name;
      idx.push({
        g: '术语', t: nm, s: term.g,
        href: 'algorithms.html?q=' + encodeURIComponent(nm),
        k: [nm, term.g].join(' ').toLowerCase()
      });
    });

    SEARCH.index = idx;
    return idx;
  }

  function searchRank(q) {
    var idx = buildSearchIndex();
    if (!q) {
      return idx.filter(function (x) { return x.g === '页面' || x.g === '工具'; }).slice(0, 12);
    }
    var ql = q.toLowerCase(), hits = [];
    idx.forEach(function (x) {
      var pos = x.t.toLowerCase().indexOf(ql);
      var score = pos === 0 ? 0 : pos > 0 ? 1 : (x.k.indexOf(ql) >= 0 ? 2 : -1);
      if (score < 0) return;
      hits.push({ x: x, score: score, len: x.t.length });
    });
    hits.sort(function (a, b) { return a.score - b.score || a.len - b.len; });
    return hits.slice(0, 24).map(function (h) { return h.x; });
  }

  function renderResults(q) {
    var host = el('cmdkResults');
    if (!host) return;
    searchReady().then(function () {
      var list = searchRank(q);
      SEARCH.items = list;
      SEARCH.sel = 0;
      if (!list.length) {
        host.innerHTML = '<div class="cmdk-empty">没有匹配结果，换个关键词试试。</div>';
        return;
      }
      var html = '', group = '';
      // 有查询时结果按相关度排序，不再插入分组标题（右侧标签已标明类型）
      var showGroups = !q;
      list.forEach(function (x, i) {
        if (showGroups && x.g !== group) {
          group = x.g;
          html += '<div class="cmdk-group">' + esc(group) + '</div>';
        }
        html += '<a class="cmdk-item" role="option" href="' + esc(x.href) + '" data-i="' + i + '"' +
          ' aria-selected="' + (i === 0 ? 'true' : 'false') + '">' +
          '<span class="ci-main"><b>' + esc(x.t) + '</b><span>' + esc(x.s || '') + '</span></span>' +
          '<span class="ci-meta">' + esc(x.g) + '</span></a>';
      });
      host.innerHTML = html;
      host.scrollTop = 0;
    });
  }

  function moveSelection(step) {
    var items = $$('.cmdk-item', el('cmdkResults'));
    if (!items.length) return;
    SEARCH.sel = (SEARCH.sel + step + items.length) % items.length;
    items.forEach(function (a, i) { a.setAttribute('aria-selected', i === SEARCH.sel ? 'true' : 'false'); });
    var cur = items[SEARCH.sel];
    if (!cur) return;
    var box = el('cmdkResults');
    var top = cur.offsetTop, bottom = top + cur.offsetHeight;
    if (top < box.scrollTop) box.scrollTop = top - 6;
    else if (bottom > box.scrollTop + box.clientHeight) box.scrollTop = bottom - box.clientHeight + 6;
  }

  function openSearch() {
    var box = el('cmdk'), input = el('cmdkInput');
    if (!box) return;
    box.classList.add('open');
    box.setAttribute('aria-hidden', 'false');
    document.body.classList.add('cmdk-open');
    SEARCH.open = true;
    if (input) {
      input.value = '';
      renderResults('');
      setTimeout(function () { input.focus(); }, 40);
    }
  }
  function closeSearch() {
    var box = el('cmdk'), input = el('cmdkInput');
    if (!box || !SEARCH.open) return;
    box.classList.remove('open');
    box.setAttribute('aria-hidden', 'true');
    document.body.classList.remove('cmdk-open');
    SEARCH.open = false;
    if (input) input.blur();
  }

  function mountSearch() {
    if (el('cmdk')) return;
    var box = document.createElement('div');
    box.className = 'cmdk';
    box.id = 'cmdk';
    box.setAttribute('role', 'dialog');
    box.setAttribute('aria-modal', 'true');
    box.setAttribute('aria-label', '全站搜索');
    box.setAttribute('aria-hidden', 'true');
    box.innerHTML =
      '<div class="cmdk-panel">' +
      '<div class="cmdk-head">' + ICON_SEARCH +
      '<input class="cmdk-input" id="cmdkInput" type="search" autocomplete="off" spellcheck="false" ' +
      'placeholder="搜索页面、算法、模式、流程环节、术语…" aria-label="搜索关键词">' +
      '<span class="cmdk-esc">Esc</span></div>' +
      '<div class="cmdk-results" id="cmdkResults" role="listbox" aria-label="搜索结果"></div>' +
      '<div class="cmdk-foot"><span><kbd>↑</kbd> <kbd>↓</kbd> 选择</span>' +
      '<span><kbd>Enter</kbd> 打开</span><span><kbd>Esc</kbd> 关闭</span></div>' +
      '</div>';
    document.body.appendChild(box);

    var trigger = el('searchTrigger');
    if (trigger) trigger.addEventListener('click', openSearch);

    var input = el('cmdkInput');
    box.addEventListener('click', function (e) { if (e.target === box) closeSearch(); });
    if (input) {
      input.addEventListener('input', function () { renderResults(input.value.trim()); });
      input.addEventListener('keydown', function (e) {
        if (e.key === 'ArrowDown') { e.preventDefault(); moveSelection(1); }
        else if (e.key === 'ArrowUp') { e.preventDefault(); moveSelection(-1); }
        else if (e.key === 'Enter') {
          var it = SEARCH.items[SEARCH.sel];
          if (it) { e.preventDefault(); location.href = it.href; }
        } else if (e.key === 'Escape') { closeSearch(); }
      });
    }

    document.addEventListener('keydown', function (e) {
      var tag = (e.target.tagName || '').toLowerCase();
      var typing = tag === 'input' || tag === 'textarea' || tag === 'select' || e.target.isContentEditable;
      if ((e.ctrlKey || e.metaKey) && (e.key === 'k' || e.key === 'K')) {
        e.preventDefault();
        if (SEARCH.open) closeSearch(); else openSearch();
        return;
      }
      if (e.key === '/' && !typing && !SEARCH.open) { e.preventDefault(); openSearch(); return; }
      if (e.key === 'Escape' && SEARCH.open) closeSearch();
    });
  }

  /* ---------------- 启动 ---------------- */
  /* 新手术语提示：.qt[data-term] 悬浮 / 点击 / 聚焦气泡，释义来自 window.GLOSS */
  function mountTermTips() {
    var nodes = document.querySelectorAll('.qt[data-term]');
    if (!nodes.length) return;
    var gloss = window.GLOSS || {};
    var pop = document.createElement('div');
    pop.className = 'qt-pop';
    pop.id = 'qt-pop';
    pop.setAttribute('role', 'tooltip');
    pop.hidden = true;
    document.body.appendChild(pop);
    var active = null, hideTimer = null;

    function show(node) {
      var g = gloss[node.getAttribute('data-term')];
      if (!g) return;
      pop.innerHTML = '<span class="qt-pop-n"></span><span class="qt-pop-d"></span><a class="qt-pop-a">查看条目 →</a>';
      pop.querySelector('.qt-pop-n').textContent = g.n;
      pop.querySelector('.qt-pop-d').textContent = g.d;
      pop.querySelector('.qt-pop-a').href = 'algorithms.html?q=' + encodeURIComponent(g.q || g.n);
      pop.hidden = false;
      var r = node.getBoundingClientRect();
      var pw = pop.offsetWidth, ph = pop.offsetHeight;
      var vw = document.documentElement.clientWidth;
      var left = Math.min(Math.max(8, r.left), vw - pw - 8) + window.pageXOffset;
      var top = r.bottom + window.pageYOffset + 6;
      if (r.bottom + ph + 14 > window.innerHeight) top = r.top + window.pageYOffset - ph - 6;
      pop.style.left = left + 'px';
      pop.style.top = Math.max(window.pageYOffset + 4, top) + 'px';
      node.setAttribute('aria-describedby', 'qt-pop');
      active = node;
    }
    function hide() {
      pop.hidden = true;
      if (active) active.removeAttribute('aria-describedby');
      active = null;
    }
    function scheduleHide() { hideTimer = setTimeout(hide, 160); }
    function cancelHide() { if (hideTimer) { clearTimeout(hideTimer); hideTimer = null; } }

    Array.prototype.forEach.call(nodes, function (node) {
      if (!node.hasAttribute('tabindex')) node.setAttribute('tabindex', '0');
      node.addEventListener('mouseenter', function () { cancelHide(); show(node); });
      node.addEventListener('mouseleave', scheduleHide);
      node.addEventListener('focus', function () { cancelHide(); show(node); });
      node.addEventListener('blur', function () { if (active === node) hide(); });
      node.addEventListener('click', function (e) { e.preventDefault(); if (active === node) hide(); else show(node); });
      node.addEventListener('keydown', function (e) { if (e.key === 'Escape') hide(); });
    });
    pop.addEventListener('mouseenter', cancelHide);
    pop.addEventListener('mouseleave', scheduleHide);
    document.addEventListener('click', function (e) {
      if (active && !pop.contains(e.target) && !(e.target.closest && e.target.closest('.qt'))) hide();
    });
    document.addEventListener('keydown', function (e) { if (e.key === 'Escape') hide(); });
    window.addEventListener('scroll', function () { if (active) hide(); }, { passive: true });
  }

  function boot() {
    renderChrome();
    bindTheme();
    bindHeader();
    mountSkipLink();
    mountSearch();
    mountProgress();
    mountToTop();

    fillStats();
    applyHighlight();
    bindCopy();
    renderAlgos();
    bindAlgoFilters();
    renderSteps();
    applyHighlight();
    renderModes();
    renderCardList('engineCards', '引擎');
    renderCardList('formatCards', '格式');
    renderCasePointers();
    applyHighlight();
    bindTermFilter();
    bindReference();
    bindMotion();
    bindToc();
    mountIcons();
    mountTermTips();
    mountPageJumps();
    bindScrollHints();
    mountPageNav();
    sectionAnchors();
    revealOnScroll();
    openFromHash();
    window.addEventListener('hashchange', openFromHash);
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot);
  } else {
    boot();
  }
})();
