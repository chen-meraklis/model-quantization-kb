(function () {
  'use strict';
  var root = document.querySelector('[data-viz="snap"]');
  if (!root) return;
  var current = 0.66015625;
  var stage = 0;
  var timer;
  var reduced = window.matchMedia('(prefers-reduced-motion: reduce)');
  var playing = !reduced.matches;
  var visible = false;
  var play = root.querySelector('[data-qh-play]');
  function query(selector) { return root.querySelector(selector); }
  function format(value) { return value.toFixed(4); }
  function stop() { playing = false; clearTimeout(timer); }
  function render() {
    var q = window.QuantMath.quantize([current], 2.875, 7);
    var result = q.entries[0];
    root.dataset.stage = String(stage);
    query('[data-qh-original]').textContent = format(result.value);
    query('[data-qh-code]').textContent = String(result.code);
    query('[data-qh-restored]').textContent = format(result.restored);
    query('[data-qh-error]').textContent = (result.error > 0 ? '+' : '') + format(result.error);
    var scale = q.scale;
    var RANGE = 2.875;
    var pad = 2.2 * scale;
    var left = Math.min(result.value, result.restored) - pad;
    var right = Math.max(result.value, result.restored) + pad;
    function xTop(v) { return 20 + (v - left) / (right - left) * 520; }
    function xBot(v) { return 20 + (v + RANGE) / (2 * RANGE) * 520; }
    var originalX = xTop(result.value);
    var restoredX = xTop(result.restored);
    var codeX = xBot(result.code * scale);
    var ticks = '';
    for (var c = -7; c <= 7; c++) {
      var tx = xBot(c * scale);
      var on = c === result.code;
      ticks += '<line x1="' + tx + '" x2="' + tx + '" y1="' + (on ? 102 : 106) + '" y2="' + (on ? 122 : 118) + '" stroke="' + (on ? 'var(--brand-2)' : 'var(--ink-4)') + '" stroke-width="' + (on ? 3 : 1.5) + '"/>' +
        '<text x="' + tx + '" y="136" text-anchor="middle" font-size="11" fill="' + (on ? 'var(--brand-2)' : 'var(--ink-4)') + '" font-weight="' + (on ? 700 : 400) + '">' + c + '</text>';
    }
    var opTick = stage >= 1 ? 1 : 0.35;
    var opRest = stage >= 2 ? 1 : 0.35;
    var oLeft = originalX <= restoredX;
    var oAnchor = oLeft ? 'end' : 'start', oDx = oLeft ? -8 : 8;
    var rAnchor = oLeft ? 'start' : 'end', rDx = oLeft ? 8 : -8;
    function tri(x, fill) { return '<path d="M' + x + ' 44 L' + (x - 5) + ' 52 L' + (x + 5) + ' 52 Z" fill="' + fill + '"/>'; }
    query('[data-qh-ruler]').innerHTML = '<svg viewBox="0 0 560 146" role="img" aria-label="BF16 连续轴与固定 INT4 刻度轴的斜线映射">' +
      '<text x="20" y="14" font-size="10" fill="var(--ink-4)">BF16 · 连续（局部放大）</text>' +
      '<line x1="20" x2="540" y1="44" y2="44" stroke="var(--line)"/>' +
      '<line x1="20" x2="20" y1="40" y2="48" stroke="var(--ink-4)"/><line x1="540" x2="540" y1="40" y2="48" stroke="var(--ink-4)"/>' +
      '<text x="20" y="66" font-size="10" fill="var(--ink-4)">' + left.toFixed(2) + '</text>' +
      '<text x="540" y="66" text-anchor="end" font-size="10" fill="var(--ink-4)">' + right.toFixed(2) + '</text>' +
      '<line x1="' + originalX + '" y1="44" x2="' + codeX + '" y2="112" stroke="var(--ink-4)" stroke-width="1.5" opacity="' + opTick + '"/>' +
      '<g opacity="' + opRest + '"><line x1="' + codeX + '" y1="112" x2="' + restoredX + '" y2="44" stroke="var(--brand-2)" stroke-width="1.5"/>' +
      '<line x1="' + originalX + '" x2="' + restoredX + '" y1="44" y2="44" stroke="var(--amber)" stroke-width="4"/>' +
      tri(restoredX, 'var(--brand-2)') +
      '<text x="' + (restoredX + rDx) + '" y="30" text-anchor="' + rAnchor + '" font-size="12" fill="var(--brand-2)">还原 ' + format(result.restored) + '</text></g>' +
      tri(originalX, 'var(--brand)') +
      '<text x="' + (originalX + oDx) + '" y="30" text-anchor="' + oAnchor + '" font-size="12" fill="var(--brand)">原值 ' + format(result.value) + '</text>' +
      '<text x="20" y="92" font-size="10" fill="var(--ink-4)">INT4 · 固定刻度</text>' +
      '<line x1="20" x2="540" y1="112" y2="112" stroke="var(--line)"/>' +
      '<g opacity="' + opTick + '">' + ticks + '</g>' +
      '</svg>';
    root.querySelectorAll('[data-qh-step]').forEach(function (button) { button.setAttribute('aria-pressed', String(Number(button.dataset.qhStep) === stage)); });
    play.textContent = playing ? '暂停演示' : stage === 2 ? '重播演示 ↻' : '继续演示';
    play.setAttribute('aria-pressed', String(playing));
  }
  function schedule() {
    clearTimeout(timer);
    if (!playing || !visible || document.hidden) return;
    timer = setTimeout(function () {
      if (stage === 2) stop();
      else stage++;
      render();
      schedule();
    }, 3000);
  }
  root.querySelectorAll('[data-qh-step]').forEach(function (button) {
    button.addEventListener('click', function () { stop(); stage = Number(button.dataset.qhStep); render(); });
  });
  var randomBtn = root.querySelector('[data-qh-random]');
  if (randomBtn) randomBtn.addEventListener('click', function () {
    stop();
    current = Math.round((Math.random() * 2 - 1) * 2.875 * 10000) / 10000;
    stage = 2;
    render();
  });
  play.addEventListener('click', function () {
    if (playing) stop();
    else { playing = true; if (stage === 2) stage = 0; }
    render(); schedule();
  });
  document.addEventListener('visibilitychange', schedule);
  reduced.addEventListener('change', function () { if (reduced.matches) { stop(); stage = 2; render(); } });
  if ('IntersectionObserver' in window) {
    new IntersectionObserver(function (entries) { visible = entries[0].isIntersecting; schedule(); }, { threshold: 0.3 }).observe(root);
  } else { visible = true; }
  if (reduced.matches) stage = 2;
  render(); schedule();
})();
