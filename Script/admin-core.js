(async function () {
  const basePath = "../Layout/";
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));
  const reduceMotion = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  /* ---------- 0. Bone structure (skeleton) loading ----------
     Real data stays hidden (see admin.css, body:not(.is-ready)) and animated bones
     are drawn over each data block until the page is ready. */
  const BONES = {
    stat: [
      "left:20px;top:22px;width:42%;height:12px",
      "right:20px;top:18px;width:42px;height:42px;border-radius:13px",
      "left:20px;top:58px;width:58%;height:30px;border-radius:10px",
      "left:20px;bottom:20px;width:72%;height:10px"
    ],
    quick: [
      "left:16px;top:50%;margin-top:-22px;width:44px;height:44px;border-radius:13px",
      "left:74px;top:calc(50% - 16px);width:55%;height:12px",
      "left:74px;top:calc(50% + 6px);width:38%;height:10px"
    ],
    feed: [
      "left:0;top:12px;width:36px;height:36px;border-radius:11px",
      "left:48px;top:16px;width:72%;height:12px",
      "left:48px;top:36px;width:34%;height:10px"
    ],
    timeline: [
      "left:0;top:2px;width:62%;height:13px",
      "left:0;top:24px;width:40%;height:10px"
    ],
    hbar: [
      "left:0;top:2px;width:42%;height:13px",
      "right:0;top:2px;width:26%;height:13px",
      "left:0;bottom:0;width:100%;height:10px;border-radius:999px"
    ],
    sw: [
      "left:0;top:16px;width:44%;height:13px",
      "left:0;top:38px;width:66%;height:10px",
      "right:0;top:50%;margin-top:-13px;width:46px;height:26px;border-radius:999px"
    ]
  };
  const COLW = [72, 58, 46, 64, 52, 68];
  function addBones(el, specs) {
    if (el.querySelector(":scope > .bone")) return;
    specs.forEach((css) => {
      const b = document.createElement("span");
      b.className = "bone";
      b.setAttribute("aria-hidden", "true");
      b.style.cssText = css;
      el.appendChild(b);
    });
  }
  function makeBones() {
    $$(".stat-card").forEach((el) => addBones(el, BONES.stat));
    $$(".quick").forEach((el) => addBones(el, BONES.quick));
    $$(".feed li").forEach((el) => addBones(el, BONES.feed));
    $$(".timeline li").forEach((el) => addBones(el, BONES.timeline));
    $$(".hbar").forEach((el) => addBones(el, BONES.hbar));
    $$(".switch-row").forEach((el) => addBones(el, BONES.sw));
    $$("tbody td").forEach((td, i) => {
      if (td.colSpan > 1) return;
      const col = td.cellIndex;
      let css;
      if (td.classList.contains("row-actions")) {
        const n = td.querySelectorAll("button").length || 2;
        const parts = [];
        for (let k = 0; k < n; k++) parts.push(`right:${16 + k * 36}px;top:50%;margin-top:-16px;width:32px;height:32px;border-radius:9px`);
        addBones(td, parts);
        return;
      }
      if (td.querySelector(".badge")) css = "left:16px;top:50%;margin-top:-11px;width:78px;height:22px;border-radius:999px";
      else if (td.querySelector(".progress-bar") && !td.textContent.trim()) css = "left:16px;top:50%;margin-top:-4px;width:min(110px,70%);height:9px;border-radius:999px";
      else css = `left:16px;top:50%;margin-top:-6px;width:${col === 0 ? 72 : COLW[(col + i) % COLW.length]}%;max-width:calc(100% - 32px);height:12px`;
      addBones(td, [css]);
    });
  }
  makeBones();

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
      el.dataset.failed = "1";
      console.warn(`Could not load ${url}:`, err.message, "- open the site through a local web server, not file://");
    }
  }));

  const icons = () => window.lucide && window.lucide.createIcons();

  /* Seal image: tries the usual folders; set window.SK_SEAL before this script to force a path */
  const SEALS = [window.SK_SEAL, "../Images/bg.jpeg", "../Image/bg.jpeg", "../Assets/bg.jpeg", "../Public/bg.jpeg", "../bg.jpeg", "bg.jpeg"].filter(Boolean);
  $$("img.seal").forEach((img) => {
    let i = 0;
    img.addEventListener("error", () => {
      if (++i < SEALS.length) img.src = SEALS[i];
      else { const m = document.createElement("span"); m.className = "mark"; m.textContent = "SK"; img.replaceWith(m); }
    });
    if (img.complete && img.naturalWidth === 0) img.dispatchEvent(new Event("error"));
  });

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

  /* ---------- 10. Icons (retry if the Lucide CDN script is slow) ---------- */
  icons();
  if (!window.lucide) {
    let tries = 0;
    const t = setInterval(() => {
      if (window.lucide) { icons(); clearInterval(t); }
      else if (++tries > 25) clearInterval(t);
    }, 200);
  }
  window.addEventListener("load", icons);

  /* ---------- 11. Reveal: swap bones for data ---------- */
  makeBones(); // cover cells created above (row actions)
  const groups = [".stat-card", ".quick", ".feed li", ".timeline li", ".hbar", ".switch-row", "tbody tr", ".col-chart .bar-fill"];
  groups.forEach((sel) => {
    $$(sel).forEach((el, i) => el.style.setProperty("--i", Math.min(i, 12)));
  });
  // number count-up for simple stat values (₱ amounts, counts, percentages)
  function countUp(el) {
    const m = el.textContent.trim().match(/^(₱?)([\d,]+(?:\.\d+)?)(%?)$/);
    if (!m) return;
    const end = parseFloat(m[2].replace(/,/g, ""));
    const dec = (m[2].split(".")[1] || "").length, hasComma = m[2].includes(",");
    const fmt = (v) => (hasComma ? v.toLocaleString("en-US", { minimumFractionDigits: dec, maximumFractionDigits: dec }) : v.toFixed(dec));
    const start = performance.now(), dur = 900;
    (function tick(now) {
      const p = Math.min((now - start) / dur, 1), eased = 1 - Math.pow(1 - p, 3);
      el.textContent = m[1] + fmt(end * eased) + m[3];
      if (p < 1) requestAnimationFrame(tick); else el.textContent = m[1] + m[2] + m[3];
    })(start);
  }
  const wait = reduceMotion ? 250 : 900;
  setTimeout(() => {
    document.body.classList.add("is-ready");
    if (!reduceMotion) $$(".stat-card b").forEach(countUp);
  }, wait);
})();