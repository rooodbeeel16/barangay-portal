/* admin-shell.js — theme switch, phone drawer and phone-friendly tables for admin pages. */
// Confirmation modal. Resolves true when confirmed, false on Cancel, Escape or a click outside.
function confirmDialog(options) {
  return new Promise(function (resolve) {
    var dialog = document.createElement('dialog');
    dialog.className = 'dlg confirm-dialog' + (options.danger ? ' is-danger' : '');
    dialog.setAttribute('aria-labelledby', 'confirmDialogTitle');
    dialog.setAttribute('aria-describedby', 'confirmDialogMessage');
    dialog.innerHTML =
      '<div class="dlg-head">' +
        '<h3 class="dlg-title"><i class="fa-solid ' + (options.danger ? 'fa-triangle-exclamation' : 'fa-circle-question') + '" aria-hidden="true"></i><span id="confirmDialogTitle"></span></h3>' +
        '<button type="button" class="dlg-close" aria-label="Close"><i class="fa-solid fa-xmark" aria-hidden="true"></i></button>' +
      '</div>' +
      '<div class="dlg-body"><p id="confirmDialogMessage"></p></div>' +
      '<div class="dlg-foot">' +
        '<button type="button" class="dlg-btn dlg-cancel confirm-cancel" autofocus>Cancel</button>' +
        '<button type="button" class="dlg-btn confirm-ok ' + (options.danger ? 'dlg-danger' : 'dlg-primary') + '"></button>' +
      '</div>';
    dialog.querySelector('.dlg-close').addEventListener('click', function () { dialog.close(); });
    // textContent, so names typed by users are never read as HTML
    dialog.querySelector('#confirmDialogTitle').textContent = options.title;
    dialog.querySelector('p').textContent = options.message;
    dialog.querySelector('.confirm-ok').textContent = options.confirmText || 'Confirm';

    dialog.querySelector('.confirm-cancel').addEventListener('click', function () { dialog.close(); });
    dialog.querySelector('.confirm-ok').addEventListener('click', function () { dialog.close('ok'); });
    dialog.addEventListener('click', function (e) { if (e.target === dialog) dialog.close(); });
    // Keep Escape from also closing whatever is open behind this dialog
    dialog.addEventListener('keydown', function (e) { if (e.key === 'Escape') e.stopPropagation(); });
    dialog.addEventListener('close', function () {
      dialog.remove();
      resolve(dialog.returnValue === 'ok');
    });

    document.body.appendChild(dialog);
    dialog.showModal();
  });
}

(function () {
  var sidebar = document.querySelector('aside');

  var header = document.querySelector('main > header');
  var bell = document.getElementById('notifContainer');

  if (window.AdminTheme && bell) {
    // Light / dark button beside the notification bell; theme.js wires up data-theme-toggle
    var icon = document.createElement('button');
    icon.type = 'button';
    icon.className = 'theme-icon-btn';
    icon.setAttribute('data-theme-toggle', '');
    icon.innerHTML = '<i class="fa-solid" aria-hidden="true"></i>';
    bell.parentNode.insertBefore(icon, bell);
  } else if (window.AdminTheme) {
    // The login page has no header, so a labelled switch floats in the corner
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
    document.body.appendChild(theme);
  }

  if (!sidebar || !header) return;

  document.body.classList.add('has-admin-shell');
  sidebar.classList.add('admin-sidebar-el');
  sidebar.id = sidebar.id || 'adminSidebar';

  // Desktop: shrink the sidebar to icons only, remembered across pages
  var collapse = document.createElement('button');
  collapse.type = 'button';
  collapse.className = 'nav-collapse';
  collapse.innerHTML = '<i class="fa-solid" aria-hidden="true"></i>';
  var syncCollapse = function () {
    var collapsed = document.documentElement.classList.contains('nav-collapsed');
    var label = collapsed ? 'Expand menu' : 'Collapse menu';
    collapse.setAttribute('aria-label', label);
    collapse.setAttribute('aria-expanded', String(!collapsed));
    collapse.title = label;
    collapse.querySelector('i').className = 'fa-solid ' + (collapsed ? 'fa-angles-right' : 'fa-angles-left');
    // With the text hidden, the name shows as a tooltip instead
    sidebar.querySelectorAll('.nav-link').forEach(function (link) {
      if (collapsed) link.title = link.textContent.trim();
      else link.removeAttribute('title');
    });
  };
  collapse.addEventListener('click', function () {
    var collapsed = document.documentElement.classList.toggle('nav-collapsed');
    try { localStorage.setItem('adminNavCollapsed', collapsed ? '1' : '0'); } catch (e) {}
    syncCollapse();
    window.dispatchEvent(new Event('resize')); // charts and the document preview refit
  });
  syncCollapse();
  var brand = sidebar.firstElementChild;
  (brand.firstElementChild || brand).appendChild(collapse);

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

// A profile photo that fails to load is replaced by the user's initial
document.addEventListener('error', function (e) {
  var box = e.target.tagName === 'IMG' && e.target.closest('#profileAvatar, #sidebarAvatar');
  if (!box) return;
  var name = document.getElementById('profileName') || document.getElementById('sidebarName');
  box.textContent = ((name && name.textContent.trim()) || '?').charAt(0).toUpperCase();
}, true);
