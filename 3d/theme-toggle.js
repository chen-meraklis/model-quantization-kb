const KEY = 'arch-viz-theme-v2';

function readTheme() {
  try {
    const saved = localStorage.getItem(KEY);
    if (saved === 'light' || saved === 'dark') return saved;
  } catch { /* ignore */ }
  return 'light';
}

function applyTheme(id, persist = true) {
  document.body.dataset.theme = id;
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', id === 'light' ? '#efe8dc' : '#0b131e');
  document.querySelectorAll('.theme-switch [data-theme]').forEach((btn) => {
    btn.setAttribute('aria-pressed', btn.dataset.theme === id ? 'true' : 'false');
  });
  if (persist) try { localStorage.setItem(KEY, id); } catch { /* ignore */ }
}

// 嵌入知识库时固定浅色，与宿主页面保持一致，也不覆盖用户在本页保存的主题。
const embedded = document.documentElement.dataset.embed === '1';
applyTheme(embedded ? 'light' : readTheme(), !embedded);
document.querySelectorAll('.theme-switch [data-theme]').forEach((btn) => {
  btn.addEventListener('click', () => applyTheme(btn.dataset.theme));
});
