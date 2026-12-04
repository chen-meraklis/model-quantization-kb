// 全站冒烟测试：页面加载无报错、关键资源无 4xx/5xx、无横向溢出、favicon 可用、无障碍无严重问题。
// 三维对照工具额外检查 WebGL 场景渲染与传输体积预算。
import { test, expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

const PAGES = [
  '/index.html',
  '/concepts.html',
  '/concepts-objects.html',
  '/concepts-number.html',
  '/concepts-granularity.html',
  '/concepts-error.html',
  '/concepts-scheme.html',
  '/runtime.html',
  '/modes.html',
  '/methods.html',
  '/recipe.html',
  '/pipeline.html',
  '/practices.html',
  '/hardware.html',
  '/benchmarks.html',
  '/algorithms.html',
  '/styleguide.html'
];

const VIEWPORTS = [
  { name: 'desktop-1440', width: 1440, height: 900 },
  { name: 'mobile-390', width: 390, height: 844 }
];

// IDE 预览宿主会注入 /@vite/client 请求，本地跑测试时忽略它。
function isIgnored(url) {
  return url.includes('@vite/client');
}

function watchProblems(page) {
  const problems = [];
  page.on('console', message => {
    if (message.type() === 'error' && !isIgnored(message.location()?.url || '')) problems.push(`console: ${message.text()}`);
  });
  page.on('pageerror', error => problems.push(`pageerror: ${error.message}`));
  page.on('response', response => {
    if (response.status() >= 400 && !isIgnored(response.url())) problems.push(`http ${response.status()}: ${response.url()}`);
  });
  return problems;
}

// 滚动揭示动画的半透明中间态会被 axe 误判为对比度问题，
// 因此扫描前先逐屏滚到底再回顶部并等待动画结束。
// 必须用 behavior: 'instant'：站点设置了 html { scroll-behavior: smooth }，
// 默认的平滑滚动在慢速 CI 上滚不到底，会让未揭示的元素漏检。
async function settleReveal(page) {
  await page.evaluate(async () => {
    for (let y = 0; y <= document.body.scrollHeight; y += 400) {
      window.scrollTo({ top: y, behavior: 'instant' });
      await new Promise(resolve => setTimeout(resolve, 60));
    }
    window.scrollTo({ top: 0, behavior: 'instant' });
  });
  await page.waitForTimeout(1200);
}

for (const path of PAGES) {
  test(`加载无报错：${path}`, async ({ page }) => {
    const problems = watchProblems(page);
    await page.goto(path, { waitUntil: 'load' });
    await expect(page.locator('main')).toBeVisible();
    const icon = await page.locator('link[rel="icon"]').getAttribute('href');
    expect(icon, '页面应声明 favicon').toBeTruthy();
    expect(problems, problems.join('\n')).toEqual([]);
  });

  for (const viewport of VIEWPORTS) {
    test(`无横向溢出：${path} @ ${viewport.name}`, async ({ page }) => {
      await page.setViewportSize({ width: viewport.width, height: viewport.height });
      await page.goto(path, { waitUntil: 'load' });
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      expect(overflow, `${path} 在 ${viewport.width}px 下出现横向溢出`).toBeLessThanOrEqual(1);
    });
  }
}

for (const theme of ['light', 'dark']) {
  for (const path of PAGES) {
    test(`无障碍无严重问题：${path} @ ${theme}`, async ({ page }) => {
      await page.setViewportSize({ width: 1440, height: 900 });
      await page.addInitScript(value => {
        try { localStorage.setItem('mqkb-theme', value); } catch { /* ignore */ }
      }, theme);
      await page.goto(path, { waitUntil: 'load' });
      await settleReveal(page);
      const results = await new AxeBuilder({ page }).analyze();
      const blocking = results.violations
        .filter(violation => ['critical', 'serious'].includes(violation.impact))
        .map(violation => `${violation.id}（${violation.nodes.length} 处）：${violation.help}`);
      expect(blocking, blocking.join('\n')).toEqual([]);
    });
  }
}

test('三维对照工具：场景渲染且传输体积在预算内', async ({ page }) => {
  const problems = watchProblems(page);
  await page.goto('/3d/', { waitUntil: 'load' });
  await expect(page.locator('#loading')).toBeHidden({ timeout: 30_000 });
  await expect(page.locator('canvas#scene')).toBeVisible();

  const webgl = await page.evaluate(() => {
    const canvas = document.querySelector('canvas#scene');
    const context = canvas.getContext('webgl2') || canvas.getContext('webgl');
    return Boolean(context && !context.isContextLost());
  });
  expect(webgl, 'WebGL 上下文应可用').toBe(true);

  const bytes = await page.evaluate(() =>
    performance.getEntriesByType('resource').reduce((total, entry) => total + (entry.transferSize || 0), 0)
  );
  // 未压缩约 1.2 MB；开启 gzip/brotli 后远低于此，预算留出余量。
  expect(bytes, `三维页传输 ${bytes} 字节，超出预算`).toBeLessThan(1_500_000);
  expect(problems, problems.join('\n')).toEqual([]);
});
