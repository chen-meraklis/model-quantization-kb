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

// 已知无障碍债务（接入 CI 之前就存在）：CI 只在报告里列出，不阻断；
// 一旦出现清单之外的严重/关键规则即失败，防止新增问题。清理这些债务需要单独一轮设计系统调整。
const KNOWN_A11Y_RULES = new Set([
  'color-contrast',
  'label-content-name-mismatch',
  'link-in-text-block',
  'nested-interactive',
  'aria-required-parent',
  'aria-required-children',
  'aria-prohibited-attr',
  'select-name',
  'svg-img-alt',
  'scrollable-region-focusable',
  'label'
]);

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

  test(`无障碍无新增严重问题：${path}`, async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto(path, { waitUntil: 'load' });
    const results = await new AxeBuilder({ page }).analyze();
    const blocking = results.violations.filter(violation => ['critical', 'serious'].includes(violation.impact));
    const known = blocking.filter(violation => KNOWN_A11Y_RULES.has(violation.id));
    const fresh = blocking
      .filter(violation => !KNOWN_A11Y_RULES.has(violation.id))
      .map(violation => `${violation.id}（${violation.nodes.length} 处）：${violation.help}`);
    if (known.length) {
      console.log(`[a11y 已知债务] ${path}：${known.map(violation => `${violation.id}×${violation.nodes.length}`).join(' ')}`);
    }
    expect(fresh, fresh.join('\n')).toEqual([]);
  });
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
