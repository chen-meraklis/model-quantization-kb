// ESLint 扁平配置：按「浏览器经典脚本 / 浏览器 ES Module / Node 脚本」三类分别声明运行环境。
// 第三方代码（3d/vendor、assets/vendor）与本地参考素材不参与检查。
import js from '@eslint/js';
import globals from 'globals';

export default [
  {
    ignores: [
      '3d/vendor/**',
      'assets/vendor/**',
      'node_modules/**',
      '_refs/**',
      'msmodelslim_src/**',
      '.trae-html-share-packages/**',
      '.webfront/**',
      '审计报告/**'
    ]
  },
  js.configs.recommended,
  {
    // 空 catch 是站内既有的降级写法（localStorage 不可用、数据损坏、复制命令失败等），保留。
    rules: { 'no-empty': ['error', { allowEmptyCatch: true }] }
  },
  {
    // 站点页面直接引入的经典脚本（IIFE），依赖 d3 与其他脚本挂到 window 上的全局对象。
    files: ['assets/*.js', 'assets/wf/*.js'],
    languageOptions: {
      ecmaVersion: 2022,
      sourceType: 'script',
      globals: {
        ...globals.browser,
        d3: 'readonly',
        BitCodes: 'readonly',
        MemViz: 'readonly',
        QViz: 'readonly',
        QuantMath: 'readonly',
        RecipeData: 'readonly',
        AlgoViz: 'readonly'
      }
    }
  },
  {
    // UMD 包装：浏览器里挂到 window，Node 里走 module.exports（bitcodes 自检还用到 require/process）。
    files: ['assets/bitcodes.js', 'assets/quant-math.js'],
    languageOptions: {
      ecmaVersion: 2022,
      sourceType: 'script',
      globals: { ...globals.browser, ...globals.node }
    }
  },
  {
    // 浏览器 ES Module：运行链路页与三维对照工具。
    files: ['assets/runtime/*.js', '3d/**/*.js', '3d/**/*.mjs'],
    languageOptions: {
      ecmaVersion: 2022,
      sourceType: 'module',
      globals: { ...globals.browser }
    }
  },
  {
    // Playwright 用例在 Node 里跑，但 page.evaluate 回调在浏览器上下文执行，两侧全局都要声明。
    files: ['tests/e2e/**/*.mjs'],
    languageOptions: {
      ecmaVersion: 2022,
      sourceType: 'module',
      globals: { ...globals.node, ...globals.browser }
    }
  },
  {
    // Node 侧脚本、测试与配置文件。
    files: ['scripts/**/*.mjs', 'tests/**/*.mjs', 'serve.mjs', 'eslint.config.js', 'playwright.config.js'],
    languageOptions: {
      ecmaVersion: 2022,
      sourceType: 'module',
      globals: { ...globals.node }
    }
  }
];
