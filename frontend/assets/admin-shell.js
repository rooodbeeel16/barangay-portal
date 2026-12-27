/* admin-shell.js — theme switch, phone drawer and phone-friendly tables for admin pages. */
(function () {
  var sidebar = document.querySelector('aside');

  // Light / dark switch: above the user block in the sidebar, floating on the login page
  if (window.AdminTheme) {
    var theme = document.createElement('button');
    theme.type = 'button';
    theme.className = 'theme-toggle';
    theme.setAttribute('role', 'switch');
    theme.innerHTML = '<i class="fa-solid" aria-hidden="true"></i><span>Dark mode</span><span class="theme-track" aria-hidden="true"></span>';
    var sync = function () {
      var dark = window.AdminTheme.isDark();
      theme.setAttribute('aria-checked', String(dark));
      theme.querySelector('i').className = 'fa-solid ' + (dark ? 'fa-moon' : 'fa-sun');
    };
    theme.addEventListener('click', window.AdminTheme.toggle);
    document.addEventListener('themechange', sync);
    sync();
    if (sidebar) sidebar.insertBefore(theme, sidebar.lastElementChild);
    else document.body.appendChild(theme);
  }

  var header = document.querySelector('main > header');
  if (!sidebar || !header) return;

  document.body.classList.add('has-admin-shell');
  sidebar.classList.add('admin-sidebar-el');
  sidebar.id = sidebar.id || 'adminSidebar';

  var button = document.createElement('button');
  button.type = 'button';
  button.className = 'admin-menu-btn';
  button.setAttribute('aria-label', 'Open menu');
  button.setAttribute('aria-controls', sidebar.id);
  button.setAttribute('aria-expanded', 'false');
  button.innerHTML = '<i class="fa-solid fa-bars" aria-hidden="true"></i>';
  header.insertBefore(button, header.firstChild);

  var scrim = document.createElement('div');
  scrim.className = 'admin-scrim';
  document.body.appendChild(scrim);

  function setOpen(open) {
    document.body.classList.toggle('nav-open', open);
    button.setAttribute('aria-expanded', String(open));
    if (open) {
      var current = sidebar.querySelector('.nav-link.active') || sidebar.querySelector('a');
      setTimeout(function () { if (current) current.focus(); }, 60);
    }
  }
  button.addEventListener('click', function () { setOpen(true); });
  scrim.addEventListener('click', function () { setOpen(false); });
  document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape' && document.body.classList.contains('nav-open')) {
      setOpen(false);
      button.focus();
    }
  });

  // Wide tables scroll inside their own box instead of stretching the page
  document.querySelectorAll('main table').forEach(function (table) {
    var parent = table.parentElement;
    if (getComputedStyle(parent).overflowX !== 'visible') return;
    var box = document.createElement('div');
    box.className = 'table-scroll';
    parent.insertBefore(box, table);
    box.appendChild(table);
  });

  // On phones each row is shown as a card, so every cell needs its column name
  function makeCards(table) {
    var heads = table.querySelectorAll('thead th');
    var body = table.tBodies[0];
    if (!heads.length || !body) return;
    var labels = Array.prototype.map.call(heads, function (th) { return th.textContent.trim(); });
    table.classList.add('cards');
    var label = function () {
      Array.prototype.forEach.call(body.rows, function (row) {
        var titled = false;
        Array.prototype.forEach.call(row.cells, function (cell, i) {
          if (cell.colSpan > 1) return;
          var name = labels[i] || '';
          cell.setAttribute('data-label', name);
          var actions = /^(actions?)?$/i.test(name) && !!cell.querySelector('button, a');
          cell.classList.toggle('cell-actions', actions);
          // The first named column heads the card
          var title = !titled && !actions && name !== '';
          cell.classList.toggle('cell-title', title);
          if (title) titled = true;
        });
      });
    };
    label();
    new MutationObserver(label).observe(body, { childList: true });
  }
  document.querySelectorAll('main table').forEach(makeCards);

  // The resident popup builds its request table after it opens
  var popupTable = document.getElementById('residentModalRequests');
  if (popupTable) {
    new MutationObserver(function () {
      popupTable.querySelectorAll('table:not(.cards)').forEach(makeCards);
    }).observe(popupTable, { childList: true });
  }
})();
