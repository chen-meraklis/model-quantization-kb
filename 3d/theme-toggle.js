const KEY = 'mqkb-theme';
const LEGACY_KEY = 'arch-viz-theme-v2';

function readTheme() {
  try {
    const saved = localStorage.getItem(KEY) || localStorage.getItem(LEGACY_KEY);
    if (saved === 'light' || saved === 'dark') return saved;
  } catch { /* ignore */ }
  return window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

function applyTheme(id, persist = true) {
  document.body.dataset.theme = id;
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', id === 'light' ? '#efe8dc' : '#0b131e');
  document.querySelectorAll('.theme-switch [data-theme]').forEach((btn) => {
    btn.setAttribute('aria-pressed', btn.dataset.theme === id ? 'true' : 'false');
  });
  if (persist) try {
    localStorage.setItem(KEY, id);
    localStorage.setItem(LEGACY_KEY, id);
  } catch { /* ignore */ }
}

// 嵌入知识库时沿用同一套本地主题，保持主站与三维工具一致。
const embedded = document.documentElement.dataset.embed === '1';
applyTheme(readTheme(), !embedded);
document.querySelectorAll('.theme-switch [data-theme]').forEach((btn) => {
  btn.addEventListener('click', () => applyTheme(btn.dataset.theme));
});
