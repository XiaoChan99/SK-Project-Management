(async function () {
  const basePath = "../Layout/";
  const slots = [
    ["header-placeholder", `${basePath}header.html`],
    ["sidebar-placeholder", `${basePath}sidebar.html`],
    ["footer-placeholder", `${basePath}footer.html`]
  ];

  /* ---------- 1. Load shared partials ---------- */
  await Promise.all(slots.map(async ([id, url]) => {
    const el = document.getElementById(id);
    if (!el) return;
    try {
      const res = await fetch(url);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      el.innerHTML = await res.text();
    } catch (err) {
      console.warn(`Could not load ${url}:`, err.message, "- open the site through a local web server, not file://");
    }
  }));

  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));
  const icons = () => window.lucide && window.lucide.createIcons();

  const yearEl = $("#year");
  if (yearEl) yearEl.textContent = new Date().getFullYear();

  /* ---------- 2. Toast ---------- */
  window.showToast = function (message) {
    let toast = $("#admin-toast");
    if (!toast) {
      toast = document.createElement("div");
      toast.id = "admin-toast";
      toast.className = "toast";
      toast.setAttribute("role", "status");
      document.body.appendChild(toast);
    }
    toast.innerHTML = `<i data-lucide="circle-check"></i><span></span>`;
    toast.querySelector("span").textContent = message;
    icons();
    toast.classList.add("show");
    clearTimeout(toast._t);
    toast._t = setTimeout(() => toast.classList.remove("show"), 3000);
  };

  /* ---------- 3. Sidebar active link + mobile drawer ---------- */
  const currentPage = document.body.dataset.page;
  let activeLink = null;
  $$("#sidebar-links a").forEach((a) => {
    if (a.dataset.page === currentPage) {
      a.classList.add("active");
      a.setAttribute("aria-current", "page");
      activeLink = a;
    }
    a.addEventListener("click", () => setDrawer(false));
  });

  const drawer = $("#drawer"), overlay = $("#overlay"), menuBtn = $("#menu-btn"), closeBtn = $("#close-btn");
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
  window.addEventListener("resize", () => { if (window.innerWidth > 1020) setDrawer(false); });

  // keep the active link visible in the sidebar
  if (activeLink) activeLink.scrollIntoView({ block: "nearest" });

  /* ---------- 4. Header dropdowns ---------- */
  const dropdowns = [["notif-btn", "notif-panel"], ["user-btn", "user-panel"]]
    .map(([b, p]) => [$("#" + b), $("#" + p)]).filter(([b, p]) => b && p);
  function closeDropdowns(except) {
    dropdowns.forEach(([b, p]) => {
      if (p === except) return;
      p.classList.remove("open");
      b.setAttribute("aria-expanded", "false");
    });
  }
  dropdowns.forEach(([btn, panel]) => {
    btn.addEventListener("click", (e) => {
      e.stopPropagation();
      const open = !panel.classList.contains("open");
      closeDropdowns(panel);
      panel.classList.toggle("open", open);
      btn.setAttribute("aria-expanded", String(open));
    });
    panel.addEventListener("click", (e) => e.stopPropagation());
  });
  document.addEventListener("click", () => closeDropdowns());
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") { closeDropdowns(); setDrawer(false); }
    const typing = /input|textarea|select/i.test(document.activeElement.tagName);
    if (e.key === "/" && !typing) {
      const s = $("#global-search");
      if (s) { e.preventDefault(); s.focus(); }
    }
  });

  /* ---------- 5. Global search ---------- */
  const gs = $("#global-search");
  if (gs) {
    gs.addEventListener("keydown", (e) => {
      if (e.key !== "Enter") return;
      const q = gs.value.trim().toLowerCase();
      if (!q) return;
      const page = $$("#sidebar-links a").find((a) => a.textContent.toLowerCase().includes(q));
      if (page) { location.href = page.getAttribute("href"); return; }
      const tableSearch = $(".tool-search input");
      if (tableSearch) {
        tableSearch.value = gs.value;
        tableSearch.dispatchEvent(new Event("input"));
        tableSearch.closest(".panel").scrollIntoView({ behavior: "smooth", block: "start" });
        window.showToast(`Filtered records for “${gs.value.trim()}”.`);
      } else {
        window.showToast("No matching page or record found.");
      }
    });
  }

  /* ---------- 6. Breadcrumbs + date ---------- */
  const wrap = $(".wrap");
  if (wrap && !$(".crumbs")) {
    const pageName = activeLink ? activeLink.textContent.replace(/\d+$/, "").trim() : (document.title.split("|")[0] || "").trim();
    const group = activeLink ? activeLink.closest(".nav-group") : null;
    const groupName = group ? $(".nav-label", group).textContent : "";
    const today = new Date().toLocaleDateString("en-PH", { weekday: "long", year: "numeric", month: "long", day: "numeric" });
    const crumbs = document.createElement("div");
    crumbs.className = "crumbs";
    crumbs.innerHTML = `<nav aria-label="Breadcrumb"><a href="dashboard.html" aria-label="Dashboard"><i data-lucide="house"></i></a>` +
      (groupName && currentPage !== "dashboard" ? `<i data-lucide="chevron-right"></i><span>${groupName}</span>` : "") +
      `<i data-lucide="chevron-right"></i><b>${pageName}</b></nav>` +
      `<span class="today"><i data-lucide="calendar"></i> ${today}</span>`;
    wrap.prepend(crumbs);
  }

  /* ---------- 7. Row actions ---------- */
  const ACTIONS = {
    view: ["eye", "View"],
    edit: ["pencil", "Edit"],
    download: ["download", "Download"],
    reply: ["reply", "Reply"],
    delete: ["trash-2", "Delete"]
  };
  $$("table[data-actions]").forEach((table) => {
    const keys = table.dataset.actions.split(",").map((s) => s.trim()).filter((k) => ACTIONS[k]);
    const headRow = $("thead tr", table);
    if (!headRow || !keys.length) return;
    headRow.insertAdjacentHTML("beforeend", `<th class="act">Actions</th>`);
    $$("tbody tr", table).forEach((tr) => {
      const btns = keys.map((k) => `<button type="button" class="icon-act ${k === "delete" ? "danger" : ""}" data-act="${k}" title="${ACTIONS[k][1]}" aria-label="${ACTIONS[k][1]}"><i data-lucide="${ACTIONS[k][0]}"></i></button>`).join("");
      tr.insertAdjacentHTML("beforeend", `<td class="row-actions">${btns}</td>`);
    });
    table.addEventListener("click", (e) => {
      const btn = e.target.closest("[data-act]");
      if (!btn) return;
      const tr = btn.closest("tr");
      const name = tr.cells[0].textContent.trim();
      const act = btn.dataset.act;
      if (act === "delete") {
        if (!confirm(`Delete “${name}”? This cannot be undone.`)) return;
        tr.remove();
        table.dispatchEvent(new Event("rows-changed"));
        window.showToast(`“${name}” was removed.`);
      } else {
        const verb = { view: "Opening", edit: "Editing", download: "Preparing download for", reply: "Replying to" }[act];
        window.showToast(`${verb} “${name}” (demo).`);
      }
    });
  });

  /* ---------- 8. Table search / filter / row count ---------- */
  $$(".panel").forEach((panel) => {
    const table = $("table", panel);
    const head = $(".panel-head", panel);
    if (!table || !head || table.dataset.tools === "off") return;
    const bodyRows = () => $$("tbody tr:not(.empty-row)", table);
    if (bodyRows().length < 3) return;

    const statuses = [...new Set($$(".badge", table).map((b) => b.textContent.trim()))];
    const tools = document.createElement("div");
    tools.className = "panel-tools";
    tools.innerHTML = `<label class="tool-search"><i data-lucide="search"></i><input type="search" placeholder="Search this table…" aria-label="Search table"></label>` +
      (statuses.length > 1 ? `<select class="tool-select" aria-label="Filter by status"><option value="">All statuses</option>${statuses.map((s) => `<option>${s}</option>`).join("")}</select>` : "");
    head.appendChild(tools);

    const foot = document.createElement("div");
    foot.className = "table-foot";
    $(".table-wrap", panel).after(foot);

    const input = $("input", tools), select = $("select", tools);
    const cols = $$("thead th", table).length;
    function apply() {
      const q = input.value.toLowerCase().trim();
      const st = select ? select.value : "";
      let shown = 0;
      const rows = bodyRows();
      rows.forEach((tr) => {
        const okText = !q || tr.textContent.toLowerCase().includes(q);
        const okStatus = !st || $$(".badge", tr).some((b) => b.textContent.trim() === st);
        tr.style.display = okText && okStatus ? "" : "none";
        if (okText && okStatus) shown++;
      });
      let empty = $(".empty-row", table);
      if (!shown) {
        if (!empty) {
          empty = document.createElement("tr");
          empty.className = "empty-row";
          empty.innerHTML = `<td colspan="${cols}">No matching records found.</td>`;
          $("tbody", table).appendChild(empty);
        }
      } else if (empty) empty.remove();
      foot.innerHTML = `<span>Showing ${shown} of ${rows.length} record${rows.length === 1 ? "" : "s"}</span><span>${st || q ? "Filtered" : "All records"}</span>`;
    }
    input.addEventListener("input", apply);
    if (select) select.addEventListener("change", apply);
    table.addEventListener("rows-changed", apply);
    apply();
  });

  /* ---------- 9. Forms, demo buttons ---------- */
  $$("form.admin-form").forEach((form) => {
    form.addEventListener("submit", (e) => {
      e.preventDefault();
      window.showToast(form.dataset.msg || "Changes saved.");
      if (form.dataset.reset !== "off") form.reset();
    });
  });
  $$("[data-toast]").forEach((el) => el.addEventListener("click", (e) => {
    if (el.tagName === "A" && el.getAttribute("href") === "#") e.preventDefault();
    window.showToast(el.dataset.toast);
  }));
  $$("[data-print]").forEach((el) => el.addEventListener("click", () => window.print()));
  $$(".dropzone input[type=file]").forEach((inp) => inp.addEventListener("change", () => {
    const lbl = inp.closest(".dropzone").querySelector("span");
    if (inp.files[0] && lbl) lbl.textContent = inp.files[0].name;
  }));

  icons();
})();