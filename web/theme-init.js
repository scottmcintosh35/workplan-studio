'use strict';
// Appearance: Light (default), Dark or Match system, saved in this browser. Loaded in <head> without
// defer so the theme is set before the page is drawn, which avoids a flash of the wrong colors.
(() => {
  const key = 'workplan-theme', root = document.documentElement, system = matchMedia('(prefers-color-scheme: dark)');
  const choice = () => {
    try { const v = localStorage.getItem(key); return v === 'dark' || v === 'system' ? v : 'light'; } catch { return 'light'; }
  };
  const apply = v => { root.dataset.theme = v === 'dark' || (v === 'system' && system.matches) ? 'dark' : 'light'; };
  apply(choice());
  system.addEventListener('change', () => apply(choice()));
  // Another tab changed the setting.
  addEventListener('storage', e => { if (e.key === key) { apply(choice()); sync(); } });
  function sync() { for (const s of document.querySelectorAll('select.theme-choice')) s.value = choice(); }
  document.addEventListener('change', e => {
    if (!e.target.matches?.('select.theme-choice')) return;
    try { localStorage.setItem(key, e.target.value); } catch { /* storage blocked: applies to this page only */ }
    apply(e.target.value); sync();
  });
  document.addEventListener('DOMContentLoaded', sync);
})();
