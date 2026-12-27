/* theme.js — one Tailwind theme for every page. Load right after the Tailwind CDN script.
   Radius scale: 10px for controls, 14px for surfaces, full for status pills and avatars. */
tailwind.config = {
  theme: {
    extend: {
      fontFamily: { sans: ['"Public Sans"', 'system-ui', 'sans-serif'] },
      borderRadius: {
        sm: '6px', DEFAULT: '10px', md: '10px', lg: '10px', xl: '10px',
        '2xl': '14px', '3xl': '14px',
      },
      colors: {
        navy: { DEFAULT: '#17365c', dark: '#0f2744', soft: '#e9eff6' },
      },
    },
  },
};

/* Light / dark theme for admin pages and public pages marked <html data-themed>.
   Runs in <head>, before first paint, so there is no flash. Follows the device
   setting until a theme switch is used; one saved choice covers both sides. */
(function () {
  if (location.pathname.indexOf('/admin/') === -1 && !document.documentElement.hasAttribute('data-themed')) return;
  var KEY = 'adminTheme';
  var root = document.documentElement;
  try { if (localStorage.getItem('adminNavCollapsed') === '1') root.classList.add('nav-collapsed'); } catch (e) {}
  var device = window.matchMedia('(prefers-color-scheme: dark)');
  function stored() { try { return localStorage.getItem(KEY); } catch (e) { return null; } }
  function apply() {
    var saved = stored();
    var dark = saved ? saved === 'dark' : device.matches;
    root.classList.toggle('dark', dark);
    document.dispatchEvent(new CustomEvent('themechange', { detail: { dark: dark } }));
  }
  window.AdminTheme = {
    isDark: function () { return root.classList.contains('dark'); },
    toggle: function () {
      var next = root.classList.contains('dark') ? 'light' : 'dark';
      var swap = function () {
        try { localStorage.setItem(KEY, next); } catch (e) {}
        root.classList.toggle('dark', next === 'dark');
        document.dispatchEvent(new CustomEvent('themechange', { detail: { dark: next === 'dark' } }));
      };
      var still = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      if (document.startViewTransition && !still) document.startViewTransition(swap); else swap();
    },
  };
  apply();

  // Icon buttons marked data-theme-toggle (the public navigation)
  document.addEventListener('DOMContentLoaded', function () {
    document.querySelectorAll('[data-theme-toggle]').forEach(function (button) {
      var sync = function () {
        var dark = root.classList.contains('dark');
        var label = dark ? 'Switch to light mode' : 'Switch to dark mode';
        button.setAttribute('aria-label', label);
        button.title = label;
        button.querySelector('i').className = 'fa-solid ' + (dark ? 'fa-sun' : 'fa-moon');
      };
      button.addEventListener('click', window.AdminTheme.toggle);
      document.addEventListener('themechange', sync);
      sync();
    });
  });
  device.addEventListener('change', apply);
  window.addEventListener('storage', function (e) { if (e.key === KEY) apply(); });
})();
