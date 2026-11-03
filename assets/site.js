/* ==========================================================================
   大模型量化知识库 — 站点脚本
   传统 script（IIFE），只依赖 data.js 暴露的 RAW / STEPS。
   负责：顶栏 / 面包屑 / 页脚上下页 / 全站搜索 / 目录折叠 / 阅读进度 / 回到顶部
   ========================================================================== */
(function () {
  'use strict';

  var PAGES = [
    { k: 'home', href: 'index.html', label: '首页', d: '站点导览：从概念、链路到实测的完整知识路径' },
    { k: 'concepts', href: 'concepts.html', label: '核心概念', d: '方案描述维度、量化粒度、数值格式与命名规则' },
    { k: 'runtime', href: 'runtime.html', label: '运行链路', d: '一次推理的执行步骤与量化落点' },
    { k: 'methods', href: 'methods.html', label: '方法与机制', d: 'RTN / GPTQ / AWQ / SmoothQuant 等算法原理' },
    { k: 'algorithms', href: 'algorithms.html', label: '算法库', d: '结构化条目，按类别、环节、风险检索' },
    { k: 'modes', href: 'modes.html', label: '量化模式', d: '量化模式的配置、收益与约束' },
    { k: 'practices', href: 'practices.html', label: '工程实践', d: '校准、显存、精度回归与常见故障处理' },
    { k: 'pipeline', href: 'pipeline.html', label: '端到端流程', d: '从模型分析到部署交付的流程与产物' },
    { k: 'hardware', href: 'hardware.html', label: '硬件与部署', d: '硬件平台、推理引擎与导出格式的对应关系' },
    { k: 'benchmarks', href: 'benchmarks.html', label: '实测数据', d: '公开实测数据与吞吐 / 精度权衡' },
    { k: 'glossary', href: 'glossary.html', label: '术语表', d: '术语速查与相近概念辨析' }
  ];

  var CAT_ORDER = ['量化模式', '量化算法', '离群值抑制', '敏感层分析', '注意力头分析', '自动调优',
    '校准数据', '执行调度', '导出格式', '部署引擎', '模型适配', '精度评测', '落地案例'];

  var CAT_COLOR = {
    '量化模式': '#0e7c86', '量化算法': '#0b4a7a', '离群值抑制': '#7a4fa0', '敏感层分析': '#b26a00',
    '注意力头分析': '#a05a2c', '自动调优': '#1d7a4c', '校准数据': '#8a6a1f', '执行调度': '#2b648d',
    '导出格式': '#4c6578', '部署引擎': '#0f7b6c', '模型适配': '#6b5b95', '精度评测': '#b43a2f',
    '落地案例': '#1d7a4c'
  };

  var REPO = 'https://gitcode.com/Ascend/msmodelslim/blob/master/';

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

  function riskLabel(r) { return r >= 4 ? '高' : r === 3 ? '中' : r === 2 ? '较低' : '低'; }
  function riskClass(r) { return r >= 4 ? 'high' : r === 3 ? 'mid' : 'low'; }
  function riskBadge(r, text) {
    return '<span class="badge ' + riskClass(r) + '">' + (text || riskLabel(r)) + '</span>';
  }
  function catBadge(c) {
    return '<span class="badge cat" style="color:' + (CAT_COLOR[c] || '#4c6578') +
      ';border-color:' + (CAT_COLOR[c] || '#4c6578') + '33;background:' + (CAT_COLOR[c] || '#4c6578') + '12">' +
      esc(c) + '</span>';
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

    var hdr = el('siteHeader');
    if (hdr) {
      hdr.className = 'site-header';
      hdr.innerHTML =
        '<div class="wrap"><div class="bar">' +
        '<a class="brand" href="index.html" aria-label="大模型量化知识库首页">' +
        '<span class="mark">QK</span>' +
        '<span class="txt"><b>大模型量化知识库</b><span>Quantization Knowledge Base</span></span></a>' +
        '<nav class="nav" id="siteNav" aria-label="主导航">' + PAGES.map(function (p) {
          return '<a href="' + p.href + '"' + (p.k === page ? ' class="on" aria-current="page"' : '') + '>' + p.label + '</a>';
        }).join('') + '</nav>' +
        '<div class="ext">' +
        '<button class="icon-btn search-trigger" id="searchTrigger" type="button" aria-label="搜索全站内容">' +
        ICON_SEARCH + '<span class="btn-label">搜索</span><kbd>Ctrl K</kbd></button>' +
        '<span class="badge ghost">公开技术资料</span>' +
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

  /* 顶栏交互：抽屉菜单、滚动阴影 */
  function bindHeader() {
    var hdr = el('siteHeader');
    if (!hdr) return;
    var menu = el('menuBtn');

    function close() {
      if (!hdr.classList.contains('nav-open')) return;
      hdr.classList.remove('nav-open');
      if (menu) { menu.setAttribute('aria-expanded', 'false'); menu.setAttribute('aria-label', '展开导航菜单'); }
    }
    function toggle() {
      var open = hdr.classList.toggle('nav-open');
      if (menu) {
        menu.setAttribute('aria-expanded', open ? 'true' : 'false');
        menu.setAttribute('aria-label', open ? '收起导航菜单' : '展开导航菜单');
      }
    }

    if (menu) menu.addEventListener('click', function (e) { e.stopPropagation(); toggle(); });
    var nav = el('siteNav');
    if (nav) nav.addEventListener('click', function (e) { if (e.target.closest('a')) close(); });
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

  /* ---------------- 统计 ----------------
     页面上的条目 / 模式 / 术语 / 类别计数只从这里推导。
     量化与分析方案 = 量化算法 + 离群值抑制 + 敏感层分析 + 注意力头分析（原先写死的 35）。
     模式族按条目 id / 名称划分，与模式页 2.1–2.4 的表一致，不再另写一套 14+1+7。 */
  var SCHEME_CATS = ['量化算法', '离群值抑制', '敏感层分析', '注意力头分析'];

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
    var byCat = {};
    var families = { linear: 0, sparse: 0, kv: 0, fa: 0 };
    RAW.forEach(function (r) {
      if (r.cat) byCat[r.cat] = (byCat[r.cat] || 0) + 1;
      if (r.cat === '量化模式') families[modeFamily(r)]++;
    });
    var byGroup = termCensus();
    var termN = 0;
    Object.keys(byGroup).forEach(function (g) { termN += byGroup[g]; });
    var schemes = RAW.filter(function (r) { return SCHEME_CATS.indexOf(r.cat) >= 0; }).length;
    return {
      entries: RAW.length,
      categories: Object.keys(byCat).length,
      schemes: schemes,
      algos: schemes,
      modes: families.linear + families.sparse + families.kv + families.fa,
      modeLinear: families.linear,
      modeSparse: families.sparse,
      modeKv: families.kv,
      modeFa: families.fa,
      steps: (window.STEPS || []).length,
      terms: termN,
      termGroups: Object.keys(byGroup).length,
      byCat: byCat,
      byGroup: byGroup
    };
  }

  function countValue(c, key) {
    if (key.indexOf('cat:') === 0) return c.byCat[key.slice(4)];
    if (key.indexOf('term:') === 0) return c.byGroup[key.slice(5)];
    return c[key];
  }

  function fillCatSelect() {
    var sel = el('fCat');
    if (!sel || !window.RAW) return;
    var present = {};
    window.RAW.forEach(function (r) { if (r.cat) present[r.cat] = true; });
    var cats = CAT_ORDER.filter(function (cat) { return present[cat]; });
    Object.keys(present).forEach(function (cat) {
      if (cats.indexOf(cat) < 0) cats.push(cat);
    });
    var cur = sel.value || 'all';
    var html = '<option value="all">全部类别 · ' + window.RAW.length + '</option>';
    cats.forEach(function (cat) {
      var n = window.RAW.filter(function (r) { return r.cat === cat; }).length;
      html += '<option value="' + esc(cat) + '">' + esc(cat) + ' · ' + n + '</option>';
    });
    sel.innerHTML = html;
    if (sel.querySelector('option[value="' + cur.replace(/"/g, '') + '"]')) sel.value = cur;
  }

  function fillStats() {
    var c = counts();
    $$('[data-count]').forEach(function (n) {
      var v = countValue(c, n.getAttribute('data-count') || '');
      if (v != null) n.textContent = String(v);
    });
    var catHost = el('catCounts');
    if (catHost) {
      var cats = CAT_ORDER.filter(function (cat) { return c.byCat[cat]; });
      Object.keys(c.byCat).forEach(function (cat) {
        if (cats.indexOf(cat) < 0) cats.push(cat);
      });
      catHost.innerHTML = cats.map(function (cat) {
        return '<span class="badge ghost">' + esc(cat) + ' · ' + c.byCat[cat] + '</span>';
      }).join('');
    }
    fillCatSelect();
  }

  function pageBlurb(p) {
    var c = counts();
    if (p.k === 'algorithms') return c.entries + ' 条结构化条目，' + c.categories + ' 个类别';
    if (p.k === 'modes') return c.modes + ' 条量化模式的配置、收益与约束';
    if (p.k === 'glossary') return c.terms + ' 条术语，' + c.termGroups + ' 组';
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
      out = out.replace(/^(\s*)([\w.\-]+)(\s*:)/, function (m, a, b, c2) {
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
          try { document.execCommand('copy'); } catch (e) { }
          document.body.removeChild(ta); done();
        }
      });
    });
  }

  /* ---------------- 算法库 ---------------- */
  var algoState = { q: '', cat: 'all', step: 'all', risk: 'all', sort: 'cat' };

  function algoDetail(r) {
    function row(label, val) {
      if (!val) return '';
      return '<dt>' + label + '</dt><dd>' + esc(val) + '</dd>';
    }
    return '<div class="algo-body">' +
      '<dl class="kv">' +
      row('技术原理', r.p) +
      row('优点', r.pros) +
      row('代价与局限', r.cons) +
      row('适配模型', r.scope) +
      row('精度表现', r.prec) +
      row('算力开销', r.comp) +
      row('硬件平台', r.hw) +
      row('落地约束', r.lim) +
      row('配置要点', r.cfg) +
      '</dl>' +
      '<div class="flexrow" style="margin-top:14px">' +
      (r.steps || []).map(function (s) { return stepChip(s); }).join('') +
      '<a class="badge ghost" href="pipeline.html">查看完整流程</a>' +
      '</div>' +
      (r.src ? '<div class="src">来源：' + esc(r.src) + '</div>' : '') +
      '</div>';
  }

  function algoMatches(r) {
    var st = algoState;
    if (st.cat !== 'all' && r.cat !== st.cat) return false;
    if (st.step !== 'all' && (r.steps || []).indexOf(st.step) < 0) return false;
    if (st.risk !== 'all') {
      if (st.risk === 'high' && r.risk < 4) return false;
      if (st.risk === 'mid' && r.risk !== 3) return false;
      if (st.risk === 'low' && r.risk >= 3) return false;
    }
    if (st.q) {
      var hay = [r.name, r.en, r.cat, r.p, r.pros, r.cons, r.scope, r.prec, r.comp, r.hw, r.lim, r.cfg]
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
      var d = CAT_ORDER.indexOf(a.cat) - CAT_ORDER.indexOf(b.cat);
      return d !== 0 ? d : a.name.localeCompare(b.name, 'zh');
    });

    var html = '', lastCat = '';
    list.forEach(function (r) {
      if (algoState.sort === 'cat' && r.cat !== lastCat) {
        lastCat = r.cat;
        var n = list.filter(function (x) { return x.cat === r.cat; }).length;
        html += '<div class="group-head"><span class="dot" style="background:' + (CAT_COLOR[r.cat] || '#4c6578') + '"></span>' +
          '<b>' + esc(r.cat) + '</b><span class="muted small">' + n + ' 条</span></div>';
      }
      html += '<details class="algo" id="algo-' + esc(r.id) + '">' +
        '<summary>' +
        '<span class="title"><b>' + esc(r.name) + '</b><span>' + esc(r.en || '') + '</span>' +
        '<em>' + esc(truncate(r.p, 74)) + '</em></span>' +
        '<span>' + catBadge(r.cat) + '</span>' +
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
    var q = el('fQ'), cat = el('fCat'), step = el('fStep'), risk = el('fRisk'), sort = el('fSort');
    if (q) q.addEventListener('input', function () { algoState.q = q.value.trim().toLowerCase(); renderAlgos(); });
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
      algoState = { q: '', cat: 'all', step: 'all', risk: 'all', sort: 'cat' };
      if (q) q.value = ''; if (cat) cat.value = 'all'; if (step) step.value = 'all';
      if (risk) risk.value = 'all'; if (sort) sort.value = 'cat';
      renderAlgos();
    });

    var qpStep = '';
    try { qpStep = new URLSearchParams(location.search).get('step') || ''; } catch (e) { qpStep = ''; }
    if (qpStep && step && step.querySelector('option[value="' + qpStep + '"]')) {
      algoState.step = qpStep;
      step.value = qpStep;
      renderAlgos();
    }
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
        return '<a class="badge ghost" href="' + REPO + d[1] + '" target="_blank" rel="noopener">' + esc(d[0]) + '</a>';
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
        flowCell('产出物', '#1d7a4c', s.outputs) +
        flowCell('风险边界', '#b26a00', s.risks) +
        '</div>' +
        '<details class="step-cfg"><summary>关键配置与作用</summary>' +
        '<pre><code data-lang="bash">' + esc(s.cmd) + '</code></pre></details>' +
        '<div class="step-foot">' +
        (chips ? '<span class="badge cat">相关条目</span>' + chips + more : '') +
        (docs ? '<span class="badge cat">延伸阅读</span>' + docs : '') +
        '</div></article>';
    }).join('');
    applyHighlight();
  }

  /* ---------------- 模式卡片 ----------------
     只渲染 RAW 里 cat 为「量化模式」的条目。不再在这里追加内联模式。 */
  function renderModes() {
    var host = el('modeCards');
    if (!host || !window.RAW) return;
    var list = window.RAW.filter(function (r) { return r.cat === '量化模式'; });
    host.innerHTML = list.map(function (r) {
      return '<details class="algo" id="algo-' + esc(r.id) + '">' +
        '<summary><span class="title"><b>' + esc(r.name) + '</b><span>' + esc(r.en || '') + '</span>' +
        '<em>' + esc(truncate(r.p, 76)) + '</em></span>' +
        '<span class="riskcell">风险' + riskBadge(r.risk) + '</span>' +
        '<span class="arrow">▶</span></summary>' + algoDetail(r) + '</details>';
    }).join('');
  }

  /* ---------------- 硬件 / 格式 / 案例 ---------------- */
  function renderCardList(hostId, cat) {
    var host = el(hostId);
    if (!host || !window.RAW) return;
    var list = window.RAW.filter(function (r) { return r.cat === cat; });
    host.innerHTML = list.map(function (r) {
      return '<details class="algo" id="algo-' + esc(r.id) + '">' +
        '<summary><span class="title"><b>' + esc(r.name) + '</b><span>' + esc(r.en || '') + '</span>' +
        '<em>' + esc(truncate(r.p, 80)) + '</em></span>' +
        '<span class="riskcell">风险' + riskBadge(r.risk) + '</span>' +
        '<span class="arrow">▶</span></summary>' + algoDetail(r) + '</details>';
    }).join('');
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
    try { qp = new URLSearchParams(location.search).get('q') || ''; } catch (e) { qp = ''; }
    if (qp) input.value = qp;
    apply();
  }

  /* ---------------- 动图播放控制 ---------------- */
  function bindMotion() {
    $$('.motion').forEach(function (fig) {
      var btn = fig.querySelector('.mbtn');
      if (!btn) return;
      btn.addEventListener('click', function () {
        var paused = fig.classList.toggle('paused');
        btn.textContent = paused ? '播放' : '暂停';
        btn.setAttribute('aria-pressed', paused ? 'true' : 'false');
      });
    });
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
    var targets = $$('.page-head, section.block, .hero .inner, .kpis, .panel');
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
  var SEARCH = { index: null, open: false, sel: 0, items: [] };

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
      if (r.cat === '量化模式') href = 'modes.html#algo-' + r.id;
      else if (r.cat === '部署引擎' || r.cat === '导出格式') href = 'hardware.html#algo-' + r.id;
      else if (r.cat === '落地案例') href = 'benchmarks.html#algo-' + r.id;
      else href = 'algorithms.html#algo-' + r.id;
      idx.push({
        g: r.cat === '量化模式' ? '量化模式' : '条目',
        t: r.name, s: r.en || r.cat, href: href,
        k: [r.name, r.en, r.cat, r.p, r.pros, r.cons, r.scope, r.cfg].join(' ').toLowerCase()
      });
    });

    (window.STEPS || []).forEach(function (s) {
      idx.push({
        g: '流程环节', t: s.no + ' ' + s.title, s: s.phase + ' · ' + s.brief,
        href: 'pipeline.html#' + s.id,
        k: [s.title, s.brief, s.phase, (s.ops || []).join(' ')].join(' ').toLowerCase()
      });
    });

    $$('#termList .term').forEach(function (t) {
      var name = t.querySelector('b');
      if (!name) return;
      var nm = name.textContent.trim();
      var en = t.querySelector('.en'), p = t.querySelector('p');
      idx.push({
        g: '术语', t: nm, s: (en ? en.textContent : '') || (p ? p.textContent : ''),
        href: 'glossary.html?q=' + encodeURIComponent(nm),
        k: [nm, en ? en.textContent : '', p ? p.textContent : ''].join(' ').toLowerCase()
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
  function boot() {
    renderChrome();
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
    renderCardList('engineCards', '部署引擎');
    renderCardList('formatCards', '导出格式');
    renderCardList('caseCards', '落地案例');
    applyHighlight();
    bindTermFilter();
    bindMotion();
    bindToc();
    mountIcons();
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
