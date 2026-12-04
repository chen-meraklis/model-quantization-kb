// Playwright 冒烟测试配置：自动拉起本地静态服务（serve.mjs），只跑 Chromium。
// 用法：npm run test:e2e（首次需要 npx playwright install chromium）。
import { defineConfig, devices } from '@playwright/test';

const PORT = Number(process.env.PORT || 8123);
const baseURL = `http://127.0.0.1:${PORT}`;

export default defineConfig({
  testDir: './tests/e2e',
  timeout: 90_000,
  expect: { timeout: 10_000 },
  fullyParallel: true,
  // 无障碍扫描较重，CI 上限制并发避免资源争抢导致的偶发超时。
  workers: process.env.CI ? 2 : undefined,
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [['github'], ['list']] : [['list']],
  use: {
    baseURL,
    trace: 'off'
  },
  projects: [
    {
      name: 'chromium',
      use: {
        ...devices['Desktop Chrome'],
        // 无显卡环境（CI）下用软件光栅化跑 WebGL，三维对照工具才能真正渲染。
        launchOptions: {
          args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist']
        }
      }
    }
  ],
  webServer: {
    command: `node serve.mjs ${PORT}`,
    url: `${baseURL}/`,
    reuseExistingServer: !process.env.CI,
    timeout: 30_000
  }
});
