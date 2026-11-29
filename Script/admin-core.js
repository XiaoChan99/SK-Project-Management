(async function () {
  const basePath = "../Admin/";
  const slots = [
    ["header-placeholder", `${basePath}header.html`],
    ["sidebar-placeholder", `${basePath}sidebar.html`],
    ["footer-placeholder", `${basePath}footer.html`]
  ];

  for (const [id, url] of slots) {
    const el = document.getElementById(id);
    if (!el) continue;
    try {
      const res = await fetch(url);
      if (res.ok) el.innerHTML = await res.text();
    } catch (_) {}
  }

  const yearEl = document.getElementById("year");
  if (yearEl) yearEl.textContent = new Date().getFullYear();

  const currentPage = document.body.dataset.page;
  document.querySelectorAll("#sidebar-links a").forEach(a => {
    if (a.dataset.page === currentPage) {
      a.classList.add("active");
      a.setAttribute("aria-current", "page");
    }
  });

  const drawer = document.getElementById("drawer");
  const overlay = document.getElementById("overlay");
  const menuBtn = document.getElementById("menu-btn");
  const closeBtn = document.getElementById("close-btn");

  function setDrawer(open) {
    if (!drawer || !overlay) return;
    drawer.classList.toggle("open", open);
    overlay.classList.toggle("open", open);
    document.body.classList.toggle("locked", open);
    if (menuBtn) menuBtn.setAttribute("aria-expanded", String(open));
  }

  if (menuBtn) menuBtn.addEventListener("click", () => setDrawer(true));
  if (closeBtn) closeBtn.addEventListener("click", () => setDrawer(false));
  if (overlay) overlay.addEventListener("click", () => setDrawer(false));
  document.addEventListener("keydown", e => {
    if (e.key === "Escape") setDrawer(false);
  });
  window.addEventListener("resize", () => {
    if (window.innerWidth > 1020) setDrawer(false);
  });

  if (window.lucide) window.lucide.createIcons();
})();
