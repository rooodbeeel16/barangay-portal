/* admin-shell.js — turns the fixed admin sidebar into a drawer below 1024px. */
(function () {
  var sidebar = document.querySelector('aside');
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
})();
