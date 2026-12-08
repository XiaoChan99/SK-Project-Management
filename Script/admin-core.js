/* SK Project Monitor – Admin area (Firebase Firestore + SweetAlert2)
   Load as: <script type="module" src="../Script/admin-core.js"> after session.js and the SweetAlert2 script. */
import { auth, db } from "./firebase-config.js";
import { doc as fsDoc, onSnapshot as fsOnSnapshot, collection as fsCollection, setDoc as fsSetDoc, deleteDoc as fsDeleteDoc } from "https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js";
import { SKStore, SKDoc, friendly, createStaffAccount } from "./admin-store.js";

/* ===== Notifications (Script/notifications.js is loaded here if the page didn't already include it) =====
   notify(fn) runs fn(SKNotify) as soon as the notification layer is ready. Failures never block an admin action. */
const _nq = [];
const notify = (fn) => { const run = (n) => { try { fn(n); } catch (e) { console.warn("[notify]", e); } }; if (window.SKNotify) run(window.SKNotify); else _nq.push(run); };
if (!window.SKNotify) {
  const sc = document.createElement("script");
  sc.src = new URL("./notifications.js", import.meta.url).href;
  sc.onload = () => { _nq.splice(0).forEach((f) => f(window.SKNotify)); if (window.SKNotify) SKNotify.bindHeader(); };
  document.head.appendChild(sc);
}
window.SKNotifyLater = notify;

/* ===== SweetAlert2 helpers (Yes/No, success, error, toast) ===== */
const SW = { confirmButtonColor: "#225808", cancelButtonColor: "#56664a", heightAuto: false };
const hasSwal = () => typeof window.Swal !== "undefined";
const SKAlert = {
  toast(msg, icon = "success") {
    if (!hasSwal()) { alert(msg); return Promise.resolve(); }
    return Swal.fire({ toast: true, position: "top-end", icon, title: msg, showConfirmButton: false, timer: 2800, timerProgressBar: true });
  },
  success(title, text) {
    if (!hasSwal()) { alert(title + (text ? "\n" + text : "")); return Promise.resolve(); }
    return Swal.fire({ ...SW, icon: "success", title, text, timer: 1800, timerProgressBar: true, showConfirmButton: false });
  },
  error(text, title = "Oops!") {
    if (!hasSwal()) { alert(text); return Promise.resolve(); }
    return Swal.fire({ ...SW, icon: "error", title, text });
  },
  async confirm(title, text, yes = "Yes, delete it") {
    if (!hasSwal()) return confirm(title + (text ? "\n" + text : ""));
    const r = await Swal.fire({ ...SW, icon: "warning", title, text, showCancelButton: true, confirmButtonText: yes, cancelButtonText: "No, cancel", reverseButtons: true, focusCancel: true });
    return r.isConfirmed;
  }
};
window.SKAlert = SKAlert;

/* ===== Profile-photo styles (injected once so admin.css needs no change) ===== */
if (!document.getElementById("pf-style")) {
  const st = document.createElement("style");
  st.id = "pf-style";
  st.textContent = `
.pf-av{display:inline-grid;place-items:center;flex:none;width:36px;height:36px;border-radius:50%;background:#e4efe0 center/cover no-repeat;color:#225808;font:700 13px/1 system-ui,sans-serif;overflow:hidden}
.pf-av.lg{width:84px;height:84px;font-size:26px;border:2px solid #cfe0c8}
.pf-av svg{width:34px;height:34px;opacity:.55}
.pf-name{display:flex;align-items:center;gap:10px}
.pf-row{display:flex;align-items:center;gap:16px;flex-wrap:wrap}
.pf-ctl{display:flex;flex-wrap:wrap;gap:8px;align-items:center}
.pf-ctl .btn{padding:8px 14px;font-size:13px;cursor:pointer}
.pf-ctl small{flex-basis:100%}
.pf-ctl [hidden]{display:none!important}
.pf-img{width:96px;height:96px;border-radius:50%;object-fit:cover;display:block}
.avatar.has-photo{background-size:cover!important;background-position:center!important;background-repeat:no-repeat!important;color:transparent!important;font-size:0!important}`;
  document.head.appendChild(st);
}
window.showToast = (m) => SKAlert.toast(m);

/* ===== Table CRUD engine (Projects, Monitoring, Budget, Announcements, Documents, Feedback, Users) =====
   Turns an empty <table id="crud-table" data-tools="off"> into a Create / Read / Update / Delete table backed by a
   Firestore collection, with search, status filter, a form dialog and a details dialog. */
(function () {
  "use strict";
  const $ = (s, r = document) => r.querySelector(s);
  const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const icons = () => window.lucide && window.lucide.createIcons();

  /* ---------- Formatting helpers shared with the page configs ---------- */
  const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const parts = (iso) => { const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso || ""); return m ? { y: +m[1], m: +m[2] - 1, d: +m[3] } : null; };
  const fmt = {
    peso: (n) => "\u20B1" + Number(n || 0).toLocaleString("en-PH"),
    date: (iso) => { const p = parts(iso); return p ? `${MONTHS[p.m]} ${p.d}, ${p.y}` : "\u2014"; },
    short: (iso) => { const p = parts(iso); return p ? `${MONTHS[p.m]} ${p.d}` : "\u2014"; },
    range: (a, b) => {
      const s = parts(a), e = parts(b);
      if (!s) return "\u2014";
      if (!e || iso(s) === iso(e)) return fmt.date(a);
      if (s.y === e.y) return `${MONTHS[s.m]} ${s.d} \u2013 ${MONTHS[e.m]} ${e.d}, ${e.y}`;
      return `${fmt.date(a)} \u2013 ${fmt.date(b)}`;
    },
    badge: (tone, text) => `<span class="badge ${tone || "plain"}">${esc(text)}</span>`,
    bar: (pct) => `<div class="progress-bar"><span style="width:${Math.max(0, Math.min(100, pct))}%"></span></div>`
  };
  function iso(p) { return p.y + "-" + String(p.m + 1).padStart(2, "0") + "-" + String(p.d).padStart(2, "0"); }

  /* ---------- Profile photo helpers (stored in Firestore as a small data-URL, no Firebase Storage needed) ---------- */
  const safePhoto = (u) => (typeof u === "string" && (/^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(u) || /^https:\/\/[^\s'"()<>]+$/.test(u)) ? u : "");
  const initialsOf = (s) => String(s || "").trim().split(/\s+/).slice(0, 2).map((w) => w.charAt(0)).join("").toUpperCase() || "SK";
  const avatarHtml = (r) => { const u = safePhoto(r.photoURL); return u ? `<span class="pf-av" style="background-image:url('${u}')"></span>` : `<span class="pf-av">${esc(initialsOf(r.name || r.email))}</span>`; };
  function toAvatar(file) {                    // crops to a centred square, 256x256 JPEG (about 15-30 KB)
    return new Promise((resolve, reject) => {
      if (!/^image\/(jpeg|png|webp)$/.test(file.type)) return reject(new Error("Please choose a JPG, PNG or WebP image."));
      if (file.size > 5 * 1024 * 1024) return reject(new Error("That image is over 5 MB. Please choose a smaller one."));
      const url = URL.createObjectURL(file), img = new Image();
      img.onload = () => {
        const size = 256, c = document.createElement("canvas"); c.width = c.height = size;
        const side = Math.min(img.width, img.height), sx = (img.width - side) / 2, sy = (img.height - side) / 2, g = c.getContext("2d");
        g.fillStyle = "#fff"; g.fillRect(0, 0, size, size); g.drawImage(img, sx, sy, side, side, 0, 0, size, size);
        URL.revokeObjectURL(url); resolve(c.toDataURL("image/jpeg", 0.85));
      };
      img.onerror = () => { URL.revokeObjectURL(url); reject(new Error("That file doesn't look like a valid image.")); };
      img.src = url;
    });
  }

  /* ---------- Field → HTML ---------- */
  let fid = 0;
  function fieldHtml(f, row) {
    const id = "cf" + ++fid, v = row ? row[f.name] : f.default;
    const val = v == null ? "" : (f.format && row ? f.format(v) : v), req = f.req ? " required" : "", full = f.full ? " full" : "", ro = f.readonly || (f.lockOnEdit && row);
    if (f.type === "photo") {
      const u = safePhoto(val);
      return `<div class="fg full"><label for="${id}">${esc(f.label)}</label><div class="pf-row"><span class="pf-av lg" data-pf-preview${u ? ` style="background-image:url('${u}')"` : ""}>${u ? "" : '<i data-lucide="user-round"></i>'}</span>` +
        `<div class="pf-ctl"><input type="hidden" name="${f.name}" value="${esc(u)}" data-pf-value><input type="file" id="${id}" accept="image/jpeg,image/png,image/webp" data-pf-file hidden>` +
        `<label for="${id}" class="btn ghost"><i data-lucide="upload"></i> <span data-pf-label>${u ? "Change photo" : "Upload photo"}</span></label>` +
        `<button type="button" class="btn ghost" data-pf-remove${u ? "" : " hidden"}><i data-lucide="trash-2"></i> Remove</button>` +
        `${f.hint ? `<small>${esc(f.hint)}</small>` : ""}</div></div></div>`;
    }
    let ctl;
    if (f.type === "select") {
      const opts = typeof f.opts === "function" ? f.opts(row) : f.opts;
      ctl = `<select id="${id}" name="${f.name}"${req}${ro ? " disabled" : ""}>${f.ph ? `<option value="">${esc(f.ph)}</option>` : ""}${opts.map((o) => `<option${String(o) === String(val) ? " selected" : ""}>${esc(o)}</option>`).join("")}</select>`;
    } else if (f.type === "textarea") {
      ctl = `<textarea id="${id}" name="${f.name}" rows="${f.rows || 3}"${req}${ro ? " readonly" : ""}${f.ph ? ` placeholder="${esc(f.ph)}"` : ""}>${esc(val)}</textarea>`;
    } else {
      const extra = (f.min != null ? ` min="${f.min}"` : "") + (f.max != null ? ` max="${f.max}"` : "") + (f.step ? ` step="${f.step}"` : "") + (f.suggest ? ` list="${id}-list"` : "") + (f.ph ? ` placeholder="${esc(f.ph)}"` : "") + (ro ? " readonly" : "");
      ctl = `<input id="${id}" name="${f.name}" type="${f.type || "text"}" value="${esc(val)}"${req}${extra}>` +
        (f.suggest ? `<datalist id="${id}-list">${f.suggest().map((o) => `<option value="${esc(o)}"></option>`).join("")}</datalist>` : "");
    }
    return `<div class="fg${full}"><label for="${id}">${esc(f.label)}</label>${ctl}${f.hint ? `<small>${esc(f.hint)}</small>` : ""}</div>`;
  }

  /* ---------- The engine ---------- */
  function init(cfg) {
    const table = $("#crud-table");
    if (!table) return;
    const panel = table.closest(".panel"), head = $(".panel-head", panel), wrap = $(".table-wrap", panel);
    const store = SKStore(cfg.collection);
    const st = (r) => (cfg.statusOf ? cfg.statusOf(r) : r[cfg.statusField]);
    const ttl = (r) => r[cfg.titleField] || r.email || "this record";
    let rows = [], loaded = false;
    const view = { q: "", status: "" };

    table.innerHTML = `<thead><tr>${cfg.columns.map((c) => `<th>${c.label}</th>`).join("")}<th class="act">Actions</th></tr></thead><tbody></tbody>`;
    const tbody = $("tbody", table);

    /* search + status filter */
    const tools = document.createElement("div");
    tools.className = "panel-tools";
    tools.innerHTML = `<label class="tool-search"><i data-lucide="search"></i><input type="search" placeholder="Search ${esc(cfg.noun)}s\u2026" aria-label="Search ${esc(cfg.noun)}s"></label>` +
      (cfg.statusField ? `<select class="tool-select" aria-label="Filter by status"><option value="">All statuses</option>${cfg.statuses.map((s) => `<option>${esc(s)}</option>`).join("")}</select>` : "");
    head.appendChild(tools);
    const foot = document.createElement("div");
    foot.className = "table-foot";
    wrap.after(foot);
    $("input", tools).addEventListener("input", (e) => { view.q = e.target.value.toLowerCase().trim(); draw(); });
    const sel = $("select", tools);
    if (sel) sel.addEventListener("change", () => { view.status = sel.value; draw(); });

    function draw() {
      const cols = cfg.columns.length + 1;
      const shown = rows.filter((r) => (!view.status || st(r) === view.status) && (!view.q || cfg.search(r).toLowerCase().includes(view.q)));
      const btn = (a, id, icon, label, cls) => `<button type="button" class="icon-act${cls ? " " + cls : ""}" data-crud-act="${a}" data-id="${id}" title="${label}" aria-label="${label}"><i data-lucide="${icon}"></i></button>`;
      tbody.innerHTML = !loaded ? `<tr class="empty-row"><td colspan="${cols}">Loading records\u2026</td></tr>`
        : shown.length ? shown.map((r) => `<tr>${cfg.columns.map((c) => `<td>${c.render(r)}</td>`).join("")}<td class="row-actions">${btn("view", r.id, "eye", "View")}${btn("edit", r.id, "pencil", "Edit")}${cfg.canDelete === false ? "" : btn("delete", r.id, "trash-2", "Delete", "danger")}</td></tr>`).join("")
        : `<tr class="empty-row"><td colspan="${cols}">${rows.length ? "No matching records found." : (cfg.canAdd === false ? `No ${esc(cfg.noun)}s yet.` : `No ${esc(cfg.noun)}s yet. Use the button at the top to add one.`)}</td></tr>`;
      foot.innerHTML = loaded ? `<span>Showing ${shown.length} of ${rows.length} record${rows.length === 1 ? "" : "s"}</span><span>${view.q || view.status ? "Filtered" : "All records"}</span>` : `<span>Loading\u2026</span>`;
      if (cfg.stats) cfg.stats(rows);
      icons();
    }

    /* dialog (one element reused for the form and for details) */
    const dlg = document.createElement("dialog");
    dlg.className = "crud-dlg";
    document.body.appendChild(dlg);
    /* Only the read-only details view closes on a backdrop click, so a stray click never throws away typed data. */
    dlg.addEventListener("click", (e) => { if (e.target === dlg && dlg.dataset.mode === "view") dlg.close(); });
    dlg.addEventListener("click", (e) => { if (e.target.closest("[data-close]")) dlg.close(); });

    /* A native modal <dialog> sits above everything, so hide it while a SweetAlert shows, then bring it back with the typed values intact. */
    async function overDialog(fn) {
      const was = dlg.open;
      if (was) dlg.close();
      await fn();
      if (was) { dlg.showModal(); icons(); }
    }

    function openForm(row) {
      const title = (row ? "Edit " : "New ") + cfg.noun;
      const fields = cfg.fields.filter((f) => !(f.editOnly && !row));
      dlg.dataset.mode = "form";
      dlg.innerHTML = `<form class="crud-form" novalidate><div class="crud-head"><h3>${esc(title)}</h3><button type="button" class="icon-act" data-close aria-label="Close"><i data-lucide="x"></i></button></div>
        <div class="crud-body"><div class="form-grid">${fields.map((f) => fieldHtml(f, row)).join("")}</div></div>
        <div class="crud-foot"><button type="button" class="btn ghost" data-close>Cancel</button><button type="submit" class="btn dark"><i data-lucide="save"></i> ${row ? "Save changes" : "Save " + esc(cfg.noun)}</button></div></form>`;
      const form = $("form", dlg);
      form.addEventListener("submit", async (e) => {
        e.preventDefault();
        if (!form.checkValidity()) { await overDialog(() => SKAlert.error("Please fill in all required fields.", "Check your entries")); return; }
        const fd = new FormData(form), data = {};
        fields.forEach((f) => {
          if (f.readonly || (f.lockOnEdit && row)) return;
          let v = fd.get(f.name); v = v == null ? "" : String(v).trim();
          data[f.name] = f.parse ? f.parse(v) : f.type === "number" ? (v === "" ? 0 : Number(v)) : v;
        });
        const problem = cfg.validate ? cfg.validate(data, rows, row) : "";
        if (problem) { await overDialog(() => SKAlert.error(problem, "Check your entries")); return; }
        const submit = $('button[type="submit"]', form);
        submit.disabled = true;
        let res;
        const before = row ? Object.assign({}, row) : null;   // state before this save (used by cfg.after for notifications)
        try {
          res = row ? await store.update(row.id, data) : cfg.create ? await cfg.create(data) : await store.add(data);
        } catch (ex) {
          submit.disabled = false;
          await overDialog(() => SKAlert.error(friendly(ex), "Couldn't save"));
          return;
        }
        dlg.close();
        if (cfg.after) { try { cfg.after({ action: row ? "update" : "create", data, before, res }); } catch (e) { console.warn(e); } }
        const name = data[cfg.titleField] || (row ? ttl(row) : cfg.noun);
        SKAlert.success(row ? "Changes saved" : "Added successfully", typeof res === "string" ? res : `\u201C${name}\u201D was ${row ? "updated" : "added"}.`);
      });
      if (!dlg.open) dlg.showModal(); icons();
      const first = $('input:not([readonly]):not([type="hidden"]):not([type="file"]), select:not([disabled]), textarea:not([readonly])', dlg); if (first) first.focus();
    }

    function openView(row) {
      const body = cfg.fields.map((f) => { const raw = row[f.name], shown = f.show ? f.show(raw, row) : esc(raw); return `<dt>${esc(f.label)}</dt><dd>${shown === "" || shown == null ? "\u2014" : shown}</dd>`; }).join("");
      dlg.dataset.mode = "view";
      dlg.innerHTML = `<div class="crud-form"><div class="crud-head"><h3>${esc(ttl(row))}</h3><button type="button" class="icon-act" data-close aria-label="Close"><i data-lucide="x"></i></button></div>
        <div class="crud-body"><dl class="crud-kv">${body}</dl></div>
        <div class="crud-foot"><button type="button" class="btn ghost" data-close>Close</button><button type="button" class="btn dark" data-edit="${row.id}"><i data-lucide="pencil"></i> Edit</button></div></div>`;
      if (!dlg.open) dlg.showModal(); icons();
    }
    dlg.addEventListener("click", (e) => { const b = e.target.closest("[data-edit]"); if (!b) return; const r = rows.find((x) => x.id === b.dataset.edit); if (r) openForm(r); });

    /* profile photo: choose / replace / remove (works on the add and edit forms) */
    const pfSet = (box, url) => {
      const prev = $("[data-pf-preview]", box), val = $("[data-pf-value]", box), rm = $("[data-pf-remove]", box), lbl = $("[data-pf-label]", box);
      val.value = url;
      if (url) { prev.style.backgroundImage = `url('${url}')`; prev.innerHTML = ""; } else { prev.style.backgroundImage = ""; prev.innerHTML = '<i data-lucide="user-round"></i>'; icons(); }
      rm.hidden = !url; if (lbl) lbl.textContent = url ? "Change photo" : "Upload photo";
    };
    dlg.addEventListener("change", async (e) => {
      const inp = e.target.closest("[data-pf-file]"); if (!inp || !inp.files[0]) return;
      const box = inp.closest(".fg"), file = inp.files[0]; inp.value = "";
      try { pfSet(box, await toAvatar(file)); }
      catch (ex) { await overDialog(() => SKAlert.error(ex.message, "Check your photo")); }
    });
    dlg.addEventListener("click", (e) => { const b = e.target.closest("[data-pf-remove]"); if (b) pfSet(b.closest(".fg"), ""); });

    table.addEventListener("click", async (e) => {
      const b = e.target.closest("[data-crud-act]"); if (!b) return;
      const row = rows.find((x) => x.id === b.dataset.id); if (!row) return;
      const act = b.dataset.crudAct;
      if (act === "view") openView(row);
      if (act === "edit") openForm(row);
      if (act === "delete") {
        const ok = await SKAlert.confirm(`Delete \u201C${ttl(row)}\u201D?`, "This cannot be undone.");
        if (!ok) return;
        try {
          await store.remove(row.id);
          if (cfg.after) { try { cfg.after({ action: "delete", data: null, before: Object.assign({}, row) }); } catch (e) { console.warn(e); } }
          SKAlert.success("Deleted", `\u201C${ttl(row)}\u201D was removed.`);
        } catch (ex) { SKAlert.error(friendly(ex), "Couldn't delete"); }
      }
    });
    document.addEventListener("click", (e) => { if (e.target.closest('[data-crud="new"]')) openForm(null); });

    draw();
    store.subscribe((list) => { rows = list; loaded = true; draw(); },
      (err) => { rows = []; loaded = true; draw(); SKAlert.error(friendly(err), "Couldn't load records"); });
    if (cfg.newHash && location.hash === cfg.newHash) openForm(null);
  }

  window.SKCrud = { init, fmt, esc, safePhoto, avatarHtml };
})();

/* SK Project Monitor – CRUD setup for Project Management, Project Monitoring and Budget Management.
   Needs Script/admin-crud.js. Each page is picked by <body data-page="...">. */
(function () {
  "use strict";
  if (!window.SKCrud) return;
  const { init, fmt, esc, safePhoto, avatarHtml } = SKCrud;
  const $ = (id) => document.getElementById(id);
  const set = (id, text) => { const el = $(id); if (el) el.textContent = text; };
  const sum = (rows, k) => rows.reduce((s, r) => s + (+r[k] || 0), 0);
  const dup = (rows, row, key, value) => rows.some((r) => r !== row && String(r[key]).trim().toLowerCase() === String(value).trim().toLowerCase());
  const page = document.body.dataset.page;
  const sk = (k) => String(k || "").toLowerCase().replace(/[^a-z0-9]+/g, "-").slice(0, 60);   // short id used to send each notice only once

  /* ================= PROJECT MANAGEMENT ================= */
  const PROJECT_STATUS = ["Upcoming", "Ongoing", "Completed"];
  const PROJECT_TONE = { Upcoming: "info", Ongoing: "warn", Completed: "ok" };

  if (page === "project-management") init({
    collection: "Projects", noun: "project", titleField: "title", statusField: "status", statuses: PROJECT_STATUS,
    fields: [
      { name: "title", label: "Project name", req: 1, full: 1, ph: "e.g., Barangay Youth Book Drive" },
      { name: "committee", label: "Committee", type: "select", opts: ["Education & Youth", "Sports & Recreation", "Environment & DRRM", "Health & Governance"] },
      { name: "status", label: "Status", type: "select", opts: PROJECT_STATUS },
      { name: "start", label: "Start date", type: "date", req: 1, show: (v) => fmt.date(v) },
      { name: "end", label: "End date", type: "date", hint: "Leave blank for a one-day activity.", show: (v) => (v ? fmt.date(v) : "") },
      { name: "allocation", label: "Allocated budget (\u20B1)", type: "number", req: 1, min: 0, step: "any", full: 1, ph: "50000", show: (v) => fmt.peso(v) },
      { name: "summary", label: "Summary", type: "textarea", full: 1, ph: "Brief description of target youth and deliverables..." }
    ],
    columns: [
      { label: "Project Title", render: (r) => `<strong>${esc(r.title)}</strong>` },
      { label: "Schedule", render: (r) => fmt.range(r.start, r.end) },
      { label: "Allocation", render: (r) => fmt.peso(r.allocation) },
      { label: "Status", render: (r) => fmt.badge(PROJECT_TONE[r.status], r.status) }
    ],
    search: (r) => [r.title, r.committee, r.status, r.summary].join(" "),
    after({ action, data, before }) {
      if (action === "delete") return;
      const changed = action === "create" || before.status !== data.status;
      if (!changed) return;
      notify((N) => N.broadcast("resident", { key: "proj-" + sk(data.title) + "-" + sk(data.status), icon: "folder-kanban", type: "announcement", href: "dashboard.html",
        text: action === "create" ? `New SK project: ${data.title}${data.start ? " (starts " + fmt.date(data.start) + ")" : ""}.` : `Project update: ${data.title} is now ${data.status}.` }));
    },
    validate(d, rows, row) {
      if (!d.title) return "Please enter a project name.";
      if (dup(rows, row, "title", d.title)) return "A project with that name already exists.";
      if (d.allocation < 0) return "The budget can't be negative.";
      if (d.end && d.end < d.start) return "The end date can't be before the start date.";
      return "";
    },
    stats(rows) {
      const n = (s) => rows.filter((r) => r.status === s).length;
      set("st-total", rows.length); set("st-ongoing", n("Ongoing")); set("st-upcoming", n("Upcoming")); set("st-completed", n("Completed"));
    }
  });

  /* ================= PROJECT MONITORING ================= */
  const MON_STATE = ["Scheduled", "In Progress", "On Track", "Delayed", "Completed"];
  const MON_TONE = { Scheduled: "info", "In Progress": "warn", "On Track": "ok", Delayed: "bad", Completed: "ok" };

  let projectTitles = [];
  if (page === "project-monitoring") SKStore("Projects").subscribe((r) => { projectTitles = r.map((p) => p.title).filter(Boolean); });

  if (page === "project-monitoring") init({
    collection: "Monitoring", noun: "monitoring record", titleField: "project", statusField: "state", statuses: MON_STATE,
    fields: [
      { name: "project", label: "Project", req: 1, full: 1, ph: "Pick from the list or type a name", suggest: () => projectTitles },
      { name: "phase", label: "Current phase", req: 1, full: 1, ph: "e.g., Venue preparation" },
      { name: "completion", label: "Completion (%)", type: "number", req: 1, min: 0, max: 100, step: 1, show: (v) => v + "%" },
      { name: "state", label: "State", type: "select", opts: MON_STATE },
      { name: "inspected", label: "Last inspection", type: "date", req: 1, show: (v) => fmt.date(v) },
      { name: "milestoneDate", label: "Next milestone date", type: "date", show: (v) => (v ? fmt.date(v) : "") },
      { name: "milestone", label: "Next milestone", full: 1, ph: "e.g., Finals and awarding" },
      { name: "notes", label: "Inspection notes", type: "textarea", full: 1, ph: "Findings, issues, follow-ups..." }
    ],
    columns: [
      { label: "Project", render: (r) => `<strong>${esc(r.project)}</strong>` },
      { label: "Current Phase", render: (r) => esc(r.phase) },
      { label: "Completion", render: (r) => `${r.completion}% \u2014 ${fmt.bar(r.completion)}` },
      { label: "Last Inspection", render: (r) => fmt.date(r.inspected) },
      { label: "State", render: (r) => fmt.badge(MON_TONE[r.state], r.state) }
    ],
    search: (r) => [r.project, r.phase, r.state, r.milestone, r.notes].join(" "),
    after({ action, data, before }) {
      if (action === "delete" || !data) return;
      if (data.state === "Delayed" && (!before || before.state !== "Delayed")) notify((N) => N.push(N.ADMIN, { key: "mon-delay-" + sk(data.project) + "-" + (data.inspected || ""), icon: "triangle-alert", type: "general", href: "project-monitoring.html", text: `Delayed: ${data.project} (${data.phase || "no phase"}, ${data.completion}% done).` }));
      if (data.state === "Completed" && (!before || before.state !== "Completed")) notify((N) => N.broadcast("resident", { key: "mon-done-" + sk(data.project), icon: "party-popper", type: "announcement", href: "dashboard.html", text: `Project completed: ${data.project}.` }));
    },
    validate(d, rows, row) {
      if (!d.project) return "Please enter the project name.";
      if (d.completion < 0 || d.completion > 100) return "Completion must be between 0 and 100.";
      if (d.state === "Completed" && d.completion !== 100) return "A Completed record must be at 100% completion.";
      return "";
    },
    stats(rows) {
      set("st-tracked", rows.length);
      set("st-avg", rows.length ? Math.round(sum(rows, "completion") / rows.length) + "%" : "0%");
      const last = rows.filter((r) => r.inspected).sort((a, b) => b.inspected.localeCompare(a.inspected))[0];
      set("st-last", last ? fmt.short(last.inspected) : "\u2014"); set("st-last-sub", last ? last.project : "No inspections yet");
      const next = rows.filter((r) => r.milestoneDate && r.state !== "Completed").sort((a, b) => a.milestoneDate.localeCompare(b.milestoneDate))[0];
      set("st-next", next ? fmt.short(next.milestoneDate) : "\u2014"); set("st-next-sub", next ? (next.milestone || next.project) : "No upcoming milestone");
    }
  });

  /* ================= BUDGET MANAGEMENT ================= */
  const BUD_STATUS = ["Active", "Published", "Within Limit"];
  const BUD_TONE = { Active: "warn", Published: "ok", "Within Limit": "info" };
  const pct = (r) => (r.allocated > 0 ? (r.utilized / r.allocated) * 100 : 0);

  if (page === "budget-management") init({
    collection: "Budget", noun: "budget line", titleField: "name", statusField: "status", statuses: BUD_STATUS,
    fields: [
      { name: "name", label: "Budget line", req: 1, full: 1, ph: "e.g., Youth Sports & Recreation" },
      { name: "allocated", label: "Allocated (\u20B1)", type: "number", req: 1, min: 0, step: "any", show: (v) => fmt.peso(v) },
      { name: "utilized", label: "Utilized (\u20B1)", type: "number", req: 1, min: 0, step: "any", default: 0, show: (v) => fmt.peso(v) },
      { name: "status", label: "Status", type: "select", opts: BUD_STATUS, full: 1 },
      { name: "notes", label: "Notes", type: "textarea", full: 1, ph: "Optional remarks for the ledger" }
    ],
    columns: [
      { label: "Budget Line", render: (r) => `<strong>${esc(r.name)}</strong>` },
      { label: "Allocated", render: (r) => fmt.peso(r.allocated) },
      { label: "Utilized", render: (r) => fmt.peso(r.utilized) },
      { label: "Balance", render: (r) => fmt.peso(r.allocated - r.utilized) },
      { label: "Utilization", render: (r) => `<span title="${pct(r).toFixed(1)}%">${fmt.bar(pct(r))}</span>` },
      { label: "Status", render: (r) => fmt.badge(BUD_TONE[r.status], r.status) }
    ],
    search: (r) => [r.name, r.status, r.notes].join(" "),
    after({ action, data, before }) {
      /* The treasurer is told about admin budget changes by Script/activity-notifier.js (live Firestore watcher). */
      if (action === "delete" || !data || !(data.allocated > 0)) return;
      const p = (data.utilized / data.allocated) * 100;
      if (p >= 90) notify((N) => N.push(N.ADMIN, { key: "bud-" + sk(data.name) + "-" + (p >= 100 ? "full" : "90"), icon: "wallet", type: "general", href: "budget-management.html", text: `Budget alert: ${data.name} is ${p.toFixed(0)}% used (${fmt.peso(data.allocated - data.utilized)} left).` }));
    },
    validate(d, rows, row) {
      if (!d.name) return "Please enter a budget line name.";
      if (dup(rows, row, "name", d.name)) return "A budget line with that name already exists.";
      if (d.allocated < 0 || d.utilized < 0) return "Amounts can't be negative.";
      if (d.utilized > d.allocated) return "Utilized can't be more than the allocated amount.";
      return "";
    },
    stats(rows) {
      const fund = sum(rows, "allocated"), used = sum(rows, "utilized"), p = fund ? (used / fund) * 100 : 0;
      set("st-fund", fmt.peso(fund)); set("st-spent", fmt.peso(used)); set("st-bal", fmt.peso(fund - used));
      set("st-spent-sub", p.toFixed(1) + "% of total budget"); set("st-bal-sub", (fund ? 100 - p : 0).toFixed(1) + "% remaining");
    }
  });

  /* ================= shared helpers for the pages below ================= */
  const pad2 = (n) => String(n).padStart(2, "0");
  const today = () => { const d = new Date(); return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`; };
  const tsIso = (t) => { const d = t && t.toDate ? t.toDate() : null; return d ? `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}` : ""; };
  const count = (rows, f, v) => rows.filter((r) => f(r) === v).length;

  /* ================= ANNOUNCEMENTS ================= */
  const ANN = ["Published", "Scheduled", "Draft"], ANN_TONE = { Published: "ok", Scheduled: "info", Draft: "plain" };
  if (page === "announcements") init({
    collection: "Announcements", noun: "notice", titleField: "title", statusField: "visibility", statuses: ANN, newHash: "#post-notice",
    fields: [
      { name: "title", label: "Headline", req: 1, full: 1, ph: "e.g., Youth Volunteer Call" },
      { name: "date", label: "Date", type: "date", req: 1, default: today(), show: (v) => fmt.date(v) },
      { name: "visibility", label: "Visibility", type: "select", opts: ANN },
      { name: "body", label: "Message", type: "textarea", rows: 5, full: 1, ph: "Write notice details, venue, and schedule..." }
    ],
    columns: [
      { label: "Title", render: (r) => `<strong>${esc(r.title)}</strong>` },
      { label: "Date", render: (r) => fmt.date(r.date) },
      { label: "Visibility", render: (r) => fmt.badge(ANN_TONE[r.visibility], r.visibility) }
    ],
    search: (r) => [r.title, r.body, r.visibility].join(" "),
    after({ action, data, before }) {
      if (action === "delete" || data.visibility !== "Published") return;
      if (action === "update" && before.visibility === "Published") return;
      notify((N) => N.broadcast("resident", { key: "ann-" + sk(data.title) + "-" + (data.date || ""), icon: "megaphone", type: "announcement", href: "dashboard.html", text: `New announcement: ${data.title}.` }));
    },
    validate: (d) => (d.title ? "" : "Please enter a headline."),
    stats(rows) {
      set("st-total", rows.length); set("st-published", count(rows, (r) => r.visibility, "Published")); set("st-scheduled", count(rows, (r) => r.visibility, "Scheduled"));
    }
  });

  /* ================= DOCUMENTATION ================= */
  const DOC_VIS = ["Public", "Under Review"], DOC_TONE = { Public: "ok", "Under Review": "warn" };
  if (page === "documentation") init({
    collection: "Documents", noun: "document", titleField: "title", statusField: "visibility", statuses: DOC_VIS, newHash: "#upload-doc",
    fields: [
      { name: "title", label: "Document title", req: 1, full: 1, ph: "e.g., Q4 Liquidation Report" },
      { name: "type", label: "Type", type: "select", opts: ["Resolution", "Plan", "Financial", "Report", "Draft"] },
      { name: "reference", label: "Reference no.", ph: "e.g., SK-RES-2026-09" },
      { name: "filed", label: "Date filed", type: "date", req: 1, default: today(), show: (v) => fmt.date(v) },
      { name: "visibility", label: "Visibility", type: "select", opts: DOC_VIS },
      { name: "link", label: "File link", type: "url", full: 1, ph: "https://drive.google.com/...", hint: "Paste a shareable link to the PDF or DOCX (Google Drive, OneDrive, etc.).",
        show: (v) => (v ? `<a href="${esc(v)}" target="_blank" rel="noopener">Open file</a>` : "") }
    ],
    columns: [
      { label: "Document Title", render: (r) => `<strong>${esc(r.title)}</strong>${r.link ? ` <a href="${esc(r.link)}" target="_blank" rel="noopener" title="Open file">\u2197</a>` : ""}` },
      { label: "Type", render: (r) => esc(r.type) },
      { label: "Reference", render: (r) => esc(r.reference || "\u2014") },
      { label: "Date Filed", render: (r) => fmt.date(r.filed) },
      { label: "Status", render: (r) => fmt.badge(DOC_TONE[r.visibility], r.visibility) }
    ],
    search: (r) => [r.title, r.type, r.reference, r.visibility].join(" "),
    after({ action, data, before }) {
      if (action === "delete") return;
      if (data.visibility === "Public" && !(before && before.visibility === "Public")) notify((N) => N.broadcast("resident", { key: "doc-" + sk(data.title) + "-" + (data.filed || ""), icon: "file-text", type: "announcement", href: "dashboard.html", text: `New public document: ${data.title}${data.type ? " (" + data.type + ")" : ""}.` }));
      if (action === "create" && data.visibility === "Under Review") notify((N) => N.push(N.ADMIN, { key: "doc-rev-" + sk(data.title), icon: "file-clock", type: "general", href: "documentation.html", text: `Document awaiting review: ${data.title}.` }));
    },
    validate(d) {
      if (!d.title) return "Please enter the document title.";
      if (d.link && !/^https?:\/\//i.test(d.link)) return "The file link must start with http:// or https://";
      return "";
    },
    stats(rows) {
      set("st-total", rows.length); set("st-public", count(rows, (r) => r.visibility, "Public")); set("st-review", count(rows, (r) => r.visibility, "Under Review"));
    }
  });

  /* ================= FEEDBACK ================= */
  const FB = ["Pending", "In Action", "Answered", "Withdrawn"], FB_TONE = { Pending: "warn", "In Action": "info", Answered: "ok", Withdrawn: "plain" };
  if (page === "feedback-management") init({
    collection: "Feedback", noun: "feedback", titleField: "subject", statusField: "status", statuses: FB, canAdd: false,
    fields: [
      { name: "sender", label: "Sender", req: 1, ph: "Name or Anonymous" },
      { name: "email", label: "Sender email (optional)", type: "email", readonly: 1 },
      { name: "category", label: "Category", type: "select", opts: ["Suggestion", "Question", "Concern", "Compliment"] },
      { name: "type", label: "Submitted as", readonly: 1, hint: "Set automatically (website form or Resident Portal)." },
      { name: "ref", label: "Reference no.", readonly: 1 },
      { name: "subject", label: "Subject", req: 1, full: 1 },
      { name: "message", label: "Message", type: "textarea", rows: 4, full: 1 },
      { name: "status", label: "Status", type: "select", opts: FB, default: "Pending" },
      { name: "reply", label: "Council reply", type: "textarea", rows: 4, full: 1, ph: "Write the response sent to the sender..." }
    ],
    columns: [
      { label: "Sender", render: (r) => `<strong>${esc(r.sender || "Anonymous")}</strong>` },
      { label: "Category", render: (r) => esc(r.category) },
      { label: "Subject", render: (r) => esc(r.subject) },
      { label: "Submitted", render: (r) => fmt.date(tsIso(r.createdAt)) },
      { label: "Status", render: (r) => fmt.badge(FB_TONE[r.status || "Pending"], r.status || "Pending") }
    ],
    statusOf: (r) => r.status || "Pending",
    search: (r) => [r.sender, r.category, r.subject, r.message, r.status].join(" "),
    after({ action, data, before }) {
      if (action !== "update" || !before || !before.email) return;      // we can only reach residents who sent their email
      const was = before.status || "Pending", subj = data.subject || before.subject;
      if (data.status === "Answered" && (was !== "Answered" || (data.reply || "") !== (before.reply || ""))) notify((N) => N.push(before.email, { icon: "message-square", type: "submission", href: "my-submissions.html", text: `The SK replied to your feedback “${subj}”.` }));
      else if (data.status === "In Action" && was !== "In Action") notify((N) => N.push(before.email, { icon: "hourglass", type: "submission", href: "my-submissions.html", text: `Your feedback “${subj}” is now being acted on.` }));
    },
    validate(d) {
      if (!d.subject) return "Please enter a subject.";
      if (d.status === "Answered" && !d.reply) return "Write a reply before marking this as Answered.";
      return "";
    },
    stats(rows) {
      const s = (r) => r.status || "Pending";
      set("st-total", rows.length); set("st-pending", count(rows, s, "Pending")); set("st-answered", count(rows, s, "Answered")); set("st-action", count(rows, s, "In Action"));
    }
  });

  /* ================= USER MANAGEMENT (the "Users" collection: SK member accounts, roles and status) ================= */
  const USR_TONE = { Active: "ok", Disabled: "bad" };
  /* Only Sangguniang Kabataan members can be added here (residents register themselves on the public site).
   Seats follow the SK structure: 1 Chairperson, 7 Kagawads, 1 Secretary, 1 Treasurer. */
  const SK_POSITIONS = ["SK Chairperson", "SK Kagawad", "SK Secretary", "SK Treasurer"];
  const SK_SEATS = { "SK Chairperson": 1, "SK Kagawad": 7, "SK Secretary": 1, "SK Treasurer": 1 };
  const isSK = (r) => r.role === "admin" || r.role === "treasurer" || r.role === "secretary";
  const PH_MOBILE = /^(09\d{9}|\+639\d{9})$/;
  function skMemberCheck(d, rows, row) {
    if (d.phone && !PH_MOBILE.test(String(d.phone).replace(/[\s-]/g, ""))) return "Enter a valid Philippine mobile number, for example 0917 123 4567.";
    if (row && d.title === row.title) return "";                        // editing without changing the position
    if (SK_POSITIONS.indexOf(d.title) < 0) return "Choose one of the SK positions: Chairperson, Kagawad, Secretary or Treasurer.";
    const taken = rows.filter((r) => isSK(r) && (r.status || "Active") !== "Disabled" && r.title === d.title && (!row || r.id !== row.id)).length;
    if (taken >= SK_SEATS[d.title]) return `The SK already has ${taken} active ${d.title}${taken > 1 ? "s" : ""} (the limit is ${SK_SEATS[d.title]}). Disable or change an existing account first.`;
    return "";
  }
  const cap = (s) => (s ? s.charAt(0).toUpperCase() + s.slice(1) : "");
  if (page === "user-management") init({
    collection: "Users", noun: "SK member", titleField: "name", statusField: "status", statuses: ["Active", "Disabled"], canDelete: false,
    statusOf: (r) => r.status || "Active",
    async create(d) {
      if (SK_POSITIONS.indexOf(d.title) < 0) throw new Error("Only SK positions can be added here.");   // never create a non-SK account from this page
      const r = await createStaffAccount({ name: d.name, email: d.email, title: d.title, phone: d.phone, photoURL: d.photoURL, role: d.title === "SK Treasurer" ? "treasurer" : d.title === "SK Secretary" ? "secretary" : "admin" });   // Treasurer and Secretary get their own portals
      return r.emailed
        ? `Account created for ${d.name}. A link to set their password was emailed to ${d.email}.`
        : `Account created for ${d.name}, but the setup email couldn't be sent. Ask them to use \u201CForgot password\u201D on the login page.`;
    },
    fields: [
      { name: "photoURL", label: "Profile photo", type: "photo", hint: "Optional. JPG, PNG or WebP, up to 5 MB. It is cropped to a square and shown in the header after they sign in.", show: (v) => (safePhoto(v) ? `<img class="pf-img" src="${esc(safePhoto(v))}" alt="Profile photo">` : "") },
      { name: "name", label: "Full name", req: 1, full: 1, lockOnEdit: 1, ph: "e.g., Maria Santos" },
      { name: "email", label: "Email", type: "email", req: 1, full: 1, lockOnEdit: 1, ph: "name@email.com", hint: "Used to sign in. New members get an email to set their own password." },
      { name: "title", label: "Position", type: "select", req: 1, full: 1, default: "SK Kagawad",
        opts: (row) => (row && row.title && SK_POSITIONS.indexOf(row.title) < 0 ? [row.title].concat(SK_POSITIONS) : SK_POSITIONS),
        hint: "SK members only. Limits: 1 Chairperson, 7 Kagawads, 1 Secretary, 1 Treasurer. Shown in the header after they sign in." },
      { name: "phone", label: "Mobile number", type: "tel", full: 1, ph: "0917 123 4567", hint: "Optional. Used by the SK office only." },
      { name: "role", label: "Role", type: "select", opts: ["Resident", "Admin", "Treasurer", "Secretary"], editOnly: 1, format: cap, parse: (v) => v.toLowerCase(), show: cap, hint: "The portal this account opens after sign-in. It is read from this role in Firestore." },
      { name: "status", label: "Account status", type: "select", opts: ["Active", "Disabled"], default: "Active", editOnly: 1, hint: "Disabled accounts can't sign in." },
      { name: "verified", label: "Verified resident", type: "select", opts: ["Yes", "No"], editOnly: 1, format: (v) => (v ? "Yes" : "No"), parse: (v) => v === "Yes", show: (v) => (v ? "Yes" : "No") }
    ],
    columns: [
      { label: "Name", render: (r) => `<span class="pf-name">${avatarHtml(r)}<span><strong>${esc(r.name || r.email)}</strong>${r.title ? `<br><small>${esc(r.title)}</small>` : ""}</span></span>` },
      { label: "Role", render: (r) => fmt.badge(isSK(r) ? "info" : "plain", r.role === "admin" ? "SK Member" : r.role === "treasurer" ? "SK Treasurer" : r.role === "secretary" ? "SK Secretary" : "Resident") },
      { label: "Email", render: (r) => esc(r.email) },
      { label: "Status", render: (r) => fmt.badge(USR_TONE[r.status || "Active"], r.status || "Active") }
    ],
    search: (r) => [r.name, r.email, r.role, r.title, r.status, r.purok].join(" "),
    after({ action, data, before }) {
      if (action === "create") { notify((N) => N.push(N.ADMIN, { icon: "user-plus", type: "general", href: "user-management.html", text: `New SK member account created: ${data.name} (${data.title || "SK Staff"}).` })); return; }
      if (action !== "update" || !before || !before.email) return;
      if (data.verified === true && !before.verified) notify((N) => N.push(before.email, { key: "verified-" + sk(before.email), icon: "badge-check", type: "account", href: "account-verification.html", text: "Your account was verified by the SK office. You can now apply for programs and vote." }));
      if (data.role === "admin" && before.role !== "admin") notify((N) => N.push(before.email, { icon: "shield-check", type: "account", href: "dashboard.html", text: "You were given SK admin access." }));
      if (data.role === "treasurer" && before.role !== "treasurer") notify((N) => N.push(before.email, { icon: "landmark", type: "account", href: "dashboard.html", text: "You were given SK Treasurer access." }));
      if (data.role === "secretary" && before.role !== "secretary") notify((N) => N.push(before.email, { icon: "clipboard-signature", type: "account", href: "dashboard.html", text: "You were given SK Secretary access." }));
    },
    validate(d, rows, row) {
      if (!row) {
        if (!d.name) return "Please enter the member's full name.";
        if (!d.email) return "Please enter an email address.";
        if (!d.title) return "Please choose the member's position.";
        if (rows.some((r) => (r.email || "").toLowerCase() === d.email.toLowerCase())) return "An account with that email already exists.";
        return skMemberCheck(d, rows, null);
      }
      const skErr = skMemberCheck(d, rows, row);
      if (skErr) return skErr;
      const me = auth.currentUser && auth.currentUser.uid;
      if (row.id === me && (d.role !== "admin" || d.status === "Disabled")) return "You can't remove your own admin access or disable your own account.";
      return "";
    },
    stats(rows) {
      const role = (r) => r.role || "resident";
      set("st-total", rows.length); set("st-admins", rows.filter(isSK).length); set("st-residents", count(rows, role, "resident"));
      set("st-disabled", count(rows, (r) => r.status || "Active", "Disabled"));
    }
  });


  /* ---- Public council chart (About → "SK Organizational Structure") ----
     The public site must not read "Users" (emails, phone numbers, residents), so every ACTIVE SK member is mirrored into the
     "Council" collection with only name, title and photo. It is rebuilt from Users whenever this page loads or Users change:
     add a member, change a position or photo, or disable an account here and the public chart follows by itself. */
  if (page === "user-management") {
    let users = null, mirror = null, busy = false, again = false, warned = false;
    const wanted = (rows) => {
      const m = new Map();
      rows.forEach((r) => {
        if (!isSK(r) || (r.status || "Active") === "Disabled" || !r.name) return;   // the role field decides: residents are never included
        /* role is the authority for Treasurer and Secretary; an admin account is placed by its title (Chairperson or Kagawad) */
        const title = r.role === "treasurer" ? "SK Treasurer" : r.role === "secretary" ? "SK Secretary" : r.title;
        if (SK_POSITIONS.indexOf(title) < 0) return;                                // an admin without an SK position can't be placed in the chart
        m.set(r.id, { name: String(r.name).trim(), title, photoURL: safePhoto(r.photoURL) });
      });
      return m;
    };
    const warn = (err) => { if (warned) return; warned = true; console.warn("[council] Couldn't update the public SK chart. Check that the Firestore rules allow admins to write the Council collection:", err && err.code || err); };
    const syncCouncil = async () => {
      if (!users || !users.length || !mirror) return;                     // wait for real data from both collections
      if (busy) { again = true; return; }
      busy = true;
      try {
        const target = wanted(users), jobs = [];
        target.forEach((v, id) => {
          const cur = mirror.get(id);
          if (!cur || cur.name !== v.name || cur.title !== v.title || (cur.photoURL || "") !== v.photoURL) jobs.push(fsSetDoc(fsDoc(db, "Council", id), Object.assign({ updatedAt: new Date().toISOString() }, v)));
        });
        mirror.forEach((_, id) => { if (!target.has(id)) jobs.push(fsDeleteDoc(fsDoc(db, "Council", id))); });
        await Promise.all(jobs);
      } catch (err) { warn(err); }
      finally { busy = false; if (again) { again = false; syncCouncil(); } }
    };
    SKStore("Users").subscribe((rows) => { users = rows; syncCouncil(); }, () => {});
    fsOnSnapshot(fsCollection(db, "Council"), (snap) => { mirror = new Map(snap.docs.map((d) => [d.id, d.data()])); syncCouncil(); }, warn);
  }


  /* ================= SYSTEM SETTINGS (one document: Settings/portal) ================= */
  if (page === "system-settings") {
    const ref = SKDoc("Settings", "portal");
    const fields = () => Array.from(document.querySelectorAll("[data-setting]"));
    ref.get().then((s) => {
      if (!s) return;
      fields().forEach((el) => { const v = s[el.dataset.setting]; if (v === undefined) return; if (el.type === "checkbox") el.checked = !!v; else el.value = v; });
    }).catch((err) => SKAlert.error(friendly(err), "Couldn't load settings"));
    document.querySelectorAll("form[data-managed]").forEach((form) => form.addEventListener("submit", async (e) => {
      e.preventDefault();
      if (!form.checkValidity()) { form.reportValidity(); return; }
      const data = {};
      form.querySelectorAll("[data-setting]").forEach((el) => { data[el.dataset.setting] = el.type === "checkbox" ? el.checked : el.value.trim(); });
      const btn = form.querySelector('button[type="submit"]'); btn.disabled = true;
      try { await ref.save(data); SKAlert.success("Saved", form.dataset.msg || "Settings saved."); }
      catch (err) { SKAlert.error(friendly(err), "Couldn't save"); }
      finally { btn.disabled = false; }
    }));
  }
})();

/* ===== Admin Voting page (polls + live results) ===== */
/* SK Project Monitor – Admin Voting Management (demo)
   Renders polls + live results from Script/voting.js. Load order: session.js → voting.js → voting-admin.js → admin-core.js */
(function () {
  "use strict";
  if (!window.SKVotes || !document.getElementById("v-form")) return;   // only on the admin Voting page
  const $ = (s, r = document) => r.querySelector(s);
  const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const fdate = (d) => new Date(d + "T00:00:00").toLocaleDateString("en-PH", { month: "short", day: "numeric", year: "numeric" });
  const plus = (n) => { const d = new Date(); d.setDate(d.getDate() + n); return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0"); };
    const icons = () => window.lucide && window.lucide.createIcons();

  function stats() {
    const polls = SKVotes.list(), open = polls.filter(SKVotes.isOpen);
    const stat = (icon, label, val, sub) => `<div class="stat-card"><div class="top"><span>${label}</span><i data-lucide="${icon}"></i></div><b>${val}</b><small>${sub}</small></div>`;
    $("#v-stats").innerHTML =
      stat("vote", "Open polls", open.length, "Accepting votes now") +
      stat("archive", "Closed polls", polls.length - open.length, "Results are final") +
      stat("users", "Votes cast", SKVotes.totalVotes(), "Across all polls") +
      stat("trophy", "Top pick", topPick(open[0] || polls[0]), open[0] ? "In " + esc(open[0].title) : "Latest poll");
  }
  function topPick(p) {
    if (!p) return "None";
    const t = SKVotes.tally(p.id);
    const best = p.options.slice().sort((a, b) => t.counts[b.id] - t.counts[a.id])[0];
    return t.total && best ? esc(best.label.length > 22 ? best.label.slice(0, 20) + "…" : best.label) : "None yet";
  }

  function pollPanel(p) {
    const t = SKVotes.tally(p.id), open = SKVotes.isOpen(p), top = Math.max.apply(null, p.options.map((o) => t.counts[o.id]));
    const bars = p.options.slice().sort((a, b) => t.counts[b.id] - t.counts[a.id]).map((o) => {
      const n = t.counts[o.id], pct = t.total ? Math.round((n / t.total) * 100) : 0;
      return `<div class="hbar"><div class="hrow"><span>${esc(o.label)}${n === top && n > 0 ? ` <span class="badge ok">${open ? "Leading" : "Winner"}</span>` : ""}</span><span>${n} · ${pct}%</span></div><div class="progress-bar"><span style="width:${pct}%"></span></div></div>`;
    }).join("");
    const toggle = open
      ? `<button class="btn ghost sm" data-vote-act="close" data-id="${p.id}"><i data-lucide="lock"></i> Close voting</button>`
      : `<button class="btn ghost sm" data-vote-act="reopen" data-id="${p.id}"><i data-lucide="lock-open"></i> Reopen 7 days</button>`;
    return `<section class="panel" style="margin-bottom:20px"><div class="panel-head"><h2><i data-lucide="chart-column"></i> ${esc(p.title)}</h2><span class="badge ${open ? "ok" : "plain"}">${open ? "Open · closes " + fdate(p.closes) : "Closed"}</span></div>
      ${p.desc ? `<p class="muted" style="margin-bottom:14px">${esc(p.desc)}</p>` : ""}
      <div class="hbars">${bars}</div>
      <p class="muted" style="margin:14px 0">${t.total} vote${t.total === 1 ? "" : "s"} cast</p>
      <div class="actions" style="display:flex;gap:8px;flex-wrap:wrap">${toggle}
        <button class="btn ghost sm" data-vote-act="reset" data-id="${p.id}"><i data-lucide="rotate-ccw"></i> Reset votes</button>
        <button class="btn ghost sm" data-vote-act="delete" data-id="${p.id}"><i data-lucide="trash-2"></i> Delete</button></div></section>`;
  }

  function draw() {
    stats();
    const polls = SKVotes.list();
    $("#v-list").innerHTML = polls.length ? polls.map(pollPanel).join("") :
      `<section class="panel"><div class="empty-state"><i data-lucide="vote"></i><b>No polls yet</b><span>Create your first poll using the form.</span></div></section>`;
    icons();
  }

  document.addEventListener("click", async (e) => {
    const b = e.target.closest("[data-vote-act]"); if (!b) return;
    const id = b.dataset.id, p = SKVotes.get(id); if (!p) return;
    const a = b.dataset.voteAct;
    if (a === "close") { if (!(await SKAlert.confirm(`Close voting on \u201C${p.title}\u201D?`, "Residents will no longer be able to vote.", "Yes, close it"))) return; SKVotes.setStatus(id, "closed"); SKAlert.success("Voting closed"); }
    if (a === "reopen") { if (!(await SKAlert.confirm(`Reopen \u201C${p.title}\u201D?`, "Voting will stay open for 7 more days.", "Yes, reopen it"))) return; SKVotes.extend(id, plus(7)); SKAlert.success("Voting reopened", "Open for 7 days."); }
    if (a === "reset") { if (!(await SKAlert.confirm(`Reset all votes in \u201C${p.title}\u201D?`, "This cannot be undone.", "Yes, reset votes"))) return; SKVotes.resetVotes(id); SKAlert.success("Votes reset"); }
    if (a === "delete") { if (!(await SKAlert.confirm(`Delete the poll \u201C${p.title}\u201D?`, "Its votes will be deleted too. This cannot be undone."))) return; SKVotes.remove(id); SKAlert.success("Poll deleted"); }
    draw();
  });

  const form = $("#v-form");
  form.elements.closes.min = plus(0);
  form.elements.closes.value = plus(14);
  form.addEventListener("submit", (e) => {
    e.preventDefault();
    const f = form.elements;
    const r = SKVotes.create({ title: f.title.value, desc: f.desc.value, closes: f.closes.value, options: f.options.value.split("\n") });
    if (!r.ok) return SKAlert.error(r.error, "Check your entries");
    form.reset(); f.closes.value = plus(14);
    SKAlert.success("Poll published", "Residents can vote now.");
    draw();
  });

  draw();
})();

/* ===== Admin Notifications page (Admin/notifications.html) ===== */
(function () {
  "use strict";
  const ROLE = document.body.dataset.role;
  if (!/^(notifications|treasury-notifications|secretary-notifications)$/.test(document.body.dataset.page) || (ROLE !== "admin" && ROLE !== "treasurer" && ROLE !== "secretary")) return;
  const app = document.getElementById("app"); if (!app) return;
  const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const TYPES = [["all", "All"], ["unread", "Unread"], ["submission", "Submissions"], ["event", "Events"], ["program", "Programs"], ["account", "Accounts"], ["general", "General"]];
  const TONE = { submission: "info", event: "ok", program: "warn", account: "plain", general: "plain" };
  let f = "all", N = null;
  const me = () => (window.SKAuth && SKAuth.current() || {}).email || "";
  const all = () => (N ? N.list(me(), ROLE) : []);
  function draw() {
    const list = all(), unread = list.filter((n) => !n.read).length;
    const rows = list.filter((n) => f === "all" || (f === "unread" ? !n.read : (n.type || "general") === f));
    app.innerHTML = `<section class="panel"><div class="panel-head"><h2><i data-lucide="bell"></i> Notifications</h2>
      <div class="panel-tools"><select class="tool-select" id="n-filter" aria-label="Filter notifications">${TYPES.map(([v, l]) => `<option value="${v}"${f === v ? " selected" : ""}>${l}${v === "unread" ? " (" + unread + ")" : ""}</option>`).join("")}</select>
      <button type="button" class="btn ghost sm" data-n-act="readAll"${unread ? "" : " disabled"}><i data-lucide="check-check"></i> Mark all as read</button>
      <button type="button" class="btn ghost sm" data-n-act="clear"${list.length ? "" : " disabled"}><i data-lucide="trash-2"></i> Clear all</button></div></div>
      <div class="table-wrap"><table data-tools="off"><thead><tr><th>Notification</th><th>Type</th><th>When</th><th class="act">Actions</th></tr></thead><tbody>${
        rows.length ? rows.map((n) => `<tr><td><a href="${esc(n.href || "#")}" data-n-act="open" data-id="${n.id}" style="display:flex;gap:10px;align-items:center;text-decoration:none;color:inherit"><i data-lucide="${esc(n.icon)}"></i><span${n.read ? "" : ' style="font-weight:700"'}>${esc(n.text)}</span></a></td><td><span class="badge ${TONE[n.type] || "plain"}">${esc(n.type || "general")}</span></td><td>${esc(N.ago(n.at))}</td><td class="row-actions"><button type="button" class="icon-act" data-n-act="toggle" data-id="${n.id}" title="${n.read ? "Mark as unread" : "Mark as read"}" aria-label="${n.read ? "Mark as unread" : "Mark as read"}"><i data-lucide="${n.read ? "mail" : "mail-open"}"></i></button><button type="button" class="icon-act" data-n-act="del" data-id="${n.id}" title="Delete" aria-label="Delete"><i data-lucide="trash-2"></i></button></td></tr>`).join("")
        : `<tr class="empty-row"><td colspan="4">${list.length ? "No notifications match this filter." : "You're all caught up."}</td></tr>`}</tbody></table></div></section>`;
    if (window.lucide) window.lucide.createIcons();
  }
  app.addEventListener("change", (e) => { if (e.target.id === "n-filter") { f = e.target.value; draw(); } });
  app.addEventListener("click", async (e) => {
    const b = e.target.closest("[data-n-act]"); if (!b || !N) return;
    const a = b.dataset.nAct, id = b.dataset.id, n = all().find((x) => x.id === id);
    if (a === "open") { N.markRead(me(), id, true); return; }               // the link itself navigates
    if (a === "toggle" && n) N.markRead(me(), id, !n.read);
    if (a === "del") N.remove(me(), id);
    if (a === "readAll") N.markAll(me(), ROLE);
    if (a === "clear" && await SKAlert.confirm("Delete all notifications?", "This only clears your own inbox.", "Yes, clear them")) N.clear(me(), ROLE);
  });
  draw();
  notify((n) => { N = n; N.onChange(draw); draw(); });
})();

/* ===== Admin layout loader ===== */
(async function () {
  /* Role guard: send the user to their own area if this page isn't for their role.
     Without Script/session.js nobody can be identified, so stop here instead of showing every role's menus. */
  if (!window.SKAuth) {
    console.error("SK Project Monitor: Script/session.js did not load, so the signed-in role is unknown. Check the <script src=\"../Script/session.js\"> path on this page.");
    document.body.insertAdjacentHTML("afterbegin", '<div role="alert" style="margin:16px;padding:14px 16px;border-radius:12px;background:#fdecea;color:#7a1a14;font:600 14px system-ui">The page could not identify your account because <code>Script/session.js</code> did not load. Check that the file exists next to the other scripts, then refresh.</div>');
    document.body.classList.add("is-ready");
    return;
  }
  {
    const role = await SKAuth.ready;                 // the account's role, read from Firestore (Users/<uid>.role)
    if (!role) {
      document.body.insertAdjacentHTML("afterbegin", '<div role="alert" style="margin:16px;padding:16px 18px;border-radius:12px;background:#fdecea;color:#7a1a14;font:600 14px/1.5 system-ui"><div style="font-size:15px;margin-bottom:6px">We couldn\u2019t confirm your account\u2019s role.</div><div style="font-weight:500">Your portal is decided by the role saved on your account in the database, and it could not be read (no profile, no valid role, no connection, or the database rules are not published yet). Open the browser console for the exact reason. <a href="../Auth/login.html" data-signout style="color:#7a1a14;text-decoration:underline">Sign out and try again</a>.</div></div>');
      document.body.classList.add("is-ready");
      return;
    }
    const pageRole = document.body.dataset.role || "admin";
    if (!SKAuth.guard(pageRole)) return;             // this page belongs to another role: go to the portal for the Firestore role
  }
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

  /* ---------- 1b. Keep only this role's header, sidebar and footer items ----------
     session.js already does this as the partials arrive; doing it here as well means the menus are right even if that
     observer was late, so a Secretary never sees the Admin, Treasurer or Resident navigation. */
  (function enforceRole() {
    const role = SKAuth.role(), s = SKAuth.current();
    const LABEL = { admin: "SK Admin", treasurer: "SK Treasurer", secretary: "SK Secretary", resident: "Resident" };
    $$("[data-role]").forEach((el) => { if (el.tagName !== "BODY" && (!role || el.dataset.role.split(/\s+/).indexOf(role) < 0)) el.remove(); });
    if (s) $$("[data-user]").forEach((n) => { if (n.dataset.user !== "initials") n.textContent = s[n.dataset.user] || (n.dataset.user === "title" ? LABEL[role] || "" : ""); });
  })();

  const icons = () => window.lucide && window.lucide.createIcons();

  /* ---------- Header avatar: show the uploaded profile photo (Users/<uid>.photoURL), live ---------- */
  (function headerPhoto() {
    const ok = (u) => (typeof u === "string" && (/^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(u) || /^https:\/\/[^\s'"()<>]+$/.test(u)) ? u : "");
    const paint = (url) => $$('.avatar[data-user="initials"]').forEach((el) => { el.classList.toggle("has-photo", !!url); el.style.backgroundImage = url ? `url("${url}")` : ""; });
    const local = () => { try { return ok(window.SKAuth && SKAuth.photo ? SKAuth.photo() : ""); } catch (e) { return ""; } };
    paint(local());                                   // residents who set a photo on this device
    auth.authStateReady().then(() => {
      const u = auth.currentUser; if (!u) return;
      fsOnSnapshot(fsDoc(db, "Users", u.uid), (s) => { const d = s.exists() ? s.data() : null; paint(ok(d && d.photoURL) || local()); }, () => {});
    });
  })();

  /* ---------- Live notifications for every collection this role may see ---------- */
  import("./activity-notifier.js").catch((e) => console.warn("[notifier] could not start:", e));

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

  /* ---------- 2. Toast: window.showToast is defined at the top of this file (SweetAlert2) ---------- */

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
    table.addEventListener("click", async (e) => {
      const btn = e.target.closest("[data-act]");
      if (!btn) return;
      const tr = btn.closest("tr");
      const name = tr.cells[0].textContent.trim();
      const act = btn.dataset.act;
      if (act === "delete") {
        if (!(await SKAlert.confirm(`Delete “${name}”?`, "This cannot be undone."))) return;
        tr.remove();
        table.dispatchEvent(new Event("rows-changed"));
        SKAlert.success("Deleted", `“${name}” was removed.`);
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
  $$("form.admin-form:not([data-managed])").forEach((form) => {
    form.addEventListener("submit", (e) => {
      e.preventDefault();
      SKAlert.success("Saved", form.dataset.msg || "Changes saved.");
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