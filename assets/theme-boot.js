/* 主题启动：必须在 CSS 前执行，避免深色模式首帧闪烁。 */
(function () {
  'use strict';
  var KEY = 'mqkb-theme';
  var LEGACY_KEY = 'arch-viz-theme-v2';
  var root = document.documentElement;
  var media = window.matchMedia ? window.matchMedia('(prefers-color-scheme: dark)') : null;

  function valid(theme) { return theme === 'dark' || theme === 'light'; }
  function stored() {
    try {
      return localStorage.getItem(KEY) || localStorage.getItem(LEGACY_KEY) || '';
    } catch (e) { return ''; }
  }
  function system() { return media && media.matches ? 'dark' : 'light'; }
  function apply(theme, persist) {
    if (!valid(theme)) theme = 'light';
    root.dataset.theme = theme;
    root.style.colorScheme = theme;
    if (persist) {
      try {
        localStorage.setItem(KEY, theme);
        localStorage.setItem(LEGACY_KEY, theme);
      } catch (e) { /* ignore */ }
    }
    document.dispatchEvent(new CustomEvent('mqkb-themechange', { detail: { theme: theme } }));
  }
  function read() {
    var saved = stored();
    return valid(saved) ? saved : system();
  }

  apply(read(), false);
  if (media && media.addEventListener) {
    media.addEventListener('change', function () {
      if (!valid(stored())) apply(system(), false);
    });
  }

  window.MQKBTheme = {
    current: function () { return root.dataset.theme === 'dark' ? 'dark' : 'light'; },
    set: function (theme) { apply(theme, true); },
    toggle: function () { apply(this.current() === 'dark' ? 'light' : 'dark', true); }
  };
})();
