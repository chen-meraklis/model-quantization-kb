// Stylelint：只启用「可能出错」类规则（stylelint-config-recommended），
// 不做风格统一，避免把既有紧凑写法（3d/style.css 单行规则）整体重排。
export default {
  extends: ['stylelint-config-recommended'],
  rules: {
    // 站内 CSS 采用「基础层 + 覆盖层」写法（site.css 的 v3 覆盖层、runtime.css 的响应式覆盖、
    // quant-hero.css 的窄屏覆盖），重复选择器与后置的低特异性选择器都是有意为之。
    'no-duplicate-selectors': null,
    'no-descending-specificity': null
  },
  ignores: [
    '3d/vendor/**',
    'assets/vendor/**',
    'node_modules/**',
    '_refs/**',
    'msmodelslim_src/**',
    '.webfront/**',
    '.trae-html-share-packages/**'
  ]
};
