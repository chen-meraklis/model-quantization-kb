(function () {
  'use strict';
  var root = document.querySelector('[data-viz="snap"]');
  if (!root) return;
  var samples = [0.1171875, 0.66015625, 1.7890625];
  var selected = 1;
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
    var result = window.QuantMath.quantize([samples[selected]], 2.875, 7).entries[0];
    root.dataset.stage = String(stage);
    query('[data-qh-original]').textContent = format(result.value);
    query('[data-qh-code]').textContent = String(result.code);
    query('[data-qh-restored]').textContent = format(result.restored);
    query('[data-qh-error]').textContent = (result.error > 0 ? '+' : '') + format(result.error);
    query('[data-qh-caption]').textContent = [
      '① 原来的数：这是一个实际 BF16 权重，先记住它的位置。',
      '② 低位存储：用 4 bit 的整数码表示附近刻度，本例存下的是整数 ' + result.code + '。',
      '③ 按共享比例还原后，数值变成 ' + format(result.restored) + '；原值与还原值的距离就是误差。'
    ][stage];
    var left = Math.min(result.value, result.restored) - 0.12;
    var right = Math.max(result.value, result.restored) + 0.12;
    function position(value) { return 42 + (value - left) / (right - left) * 476; }
    var originalX = position(result.value);
    var restoredX = position(result.restored);
    query('[data-qh-ruler]').innerHTML = '<svg viewBox="0 0 560 100" role="img" aria-label="原值 ' + format(result.value) + ' 与还原值 ' + format(result.restored) + ' 的局部距离"><line x1="20" x2="540" y1="50" y2="50" stroke="var(--line)"/><line x1="' + originalX + '" x2="' + restoredX + '" y1="50" y2="50" stroke="var(--amber)" stroke-width="5"/><circle cx="' + originalX + '" cy="50" r="6" fill="var(--brand)"/><circle cx="' + restoredX + '" cy="50" r="6" fill="var(--brand-2)"/><text x="' + originalX + '" y="24" text-anchor="middle" fill="var(--brand)">原值 ' + format(result.value) + '</text><text x="' + restoredX + '" y="85" text-anchor="middle" fill="var(--brand-2)">还原 ' + format(result.restored) + '</text></svg>';
    root.querySelectorAll('[data-qh-step]').forEach(function (button) { button.setAttribute('aria-pressed', String(Number(button.dataset.qhStep) === stage)); });
    root.querySelectorAll('[data-qh-sample]').forEach(function (button) { button.setAttribute('aria-pressed', String(Number(button.dataset.qhSample) === selected)); });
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
  root.querySelectorAll('[data-qh-sample]').forEach(function (button) {
    button.addEventListener('click', function () { stop(); selected = Number(button.dataset.qhSample); stage = 2; render(); });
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
