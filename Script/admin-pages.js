/* SK Project Monitor – Admin pages (modules 3–12) */
const STATUS = ["Planned", "Ongoing", "Completed", "Delayed"];
const sum = (a, k) => a.reduce((s, x) => s + (+x[k] || 0), 0);
const C = (k, l, f) => ({ k, l, f });
const P = () => Store.get("projects");
const money = (v) => peso(v);
const dl = (d) => Math.ceil((new Date(d + "T00:00:00") - new Date(today() + "T00:00:00")) / 864e5);
const pLink = (v, r) => `<a href="project-management.html?s=project-details&id=${r.id}">${esc(v)}</a>`;
const goto = (u, ms) => setTimeout(() => (location.href = u), ms || 700);

/* ===== 3. ADMIN DASHBOARD ===== */
PAGES["dashboard"] = () => {
  const p = P(), by = (s) => p.filter((x) => x.status === s).length, bud = sum(p, "budget"), sp = sum(p, "spent");
  const col = { Planned: "#C4CC82", Ongoing: "#99BD49", Completed: "#225808", Delayed: "#b3261e" };
  let acc = 0; const grad = STATUS.map((s) => { const a = (acc / p.length) * 100; acc += by(s); return `${col[s]} ${a}% ${(acc / p.length) * 100}%`; }).join(",");
  const cats = Store.get("categories").map((c) => ({ n: c.name, b: sum(p.filter((x) => x.category === c.name), "budget"), s: sum(p.filter((x) => x.category === c.name), "spent") })).filter((c) => c.b), mx = Math.max(...cats.map((c) => c.b), 1);
  const due = p.filter((x) => x.status !== "Completed").sort((a, b) => a.end.localeCompare(b.end)).slice(0, 5);
  return {
    title: "Admin Dashboard",
    html: `<nav class="subnav" aria-label="Dashboard sections"><a href="#overview">Dashboard Overview</a><a href="#statistics">Project Statistics</a><a href="#activities">Recent Activities</a><a href="#notifications">Notifications</a></nav>
    <section id="overview"><h2 class="sec-title">Dashboard Overview</h2><div class="grid g-stats">${stat("folder-kanban", "Total projects", p.length, `${by("Ongoing")} ongoing`)}${stat("circle-check", "Completed", by("Completed"), `${Math.round((by("Completed") / p.length) * 100) || 0}% completion rate`)}${stat("triangle-alert", "Delayed", by("Delayed"), "Needs attention", by("Delayed") ? "bad" : "")}${stat("wallet", "Budget used", peso(sp), `of ${peso(bud)} (${Math.round((sp / bud) * 100) || 0}%)`)}</div>
    <div class="card"><h3><i data-lucide="calendar-clock"></i> Upcoming Deadlines</h3><div class="table-wrap"><table><thead><tr><th>Project</th><th>Status</th><th>Progress</th><th>Due</th></tr></thead><tbody>${due.map((x) => `<tr><td>${pLink(x.name, x)}</td><td>${badge(x.status)}</td><td>${progress(x.progress)}</td><td>${fdate(x.end)} ${dl(x.end) < 0 ? '<span class="badge bad">Overdue</span>' : ""}</td></tr>`).join("")}</tbody></table></div></div></section>
    <section id="statistics"><h2 class="sec-title">Project Statistics</h2><div class="grid g-2"><div class="card"><h3><i data-lucide="chart-pie"></i> Projects by Status</h3><div class="donut-wrap"><div class="donut" style="background:conic-gradient(${grad})" data-c="${p.length}"></div><ul class="legend">${STATUS.map((s) => `<li><i style="background:${col[s]}"></i>${s}: <b>${by(s)}</b></li>`).join("")}</ul></div></div>
    <div class="card"><h3><i data-lucide="chart-column"></i> Budget by Category</h3><div class="hbars">${cats.map((c) => `<div class="row"><span>${esc(c.n)}</span><div class="stack"><i style="width:${(c.b / mx) * 100}%"></i><u style="width:${(c.s / mx) * 100}%"></u></div><b>${peso(c.s)}</b></div>`).join("")}</div><p class="hint">Dark bar = spent · light bar = allocated</p></div></div></section>
    <section id="activities"><h2 class="sec-title">Recent Activities</h2><div class="card"><ul class="feed">${Store.get("logs").slice(0, 8).map((l) => `<li><div class="ic"><i data-lucide="activity"></i></div><div>${esc(l.action)}<small>${esc(l.user)} · ${esc(l.time)}</small></div></li>`).join("")}</ul><a href="user-management.html?s=users-logs">View all activity logs →</a></div></section>
    <section id="notifications"><h2 class="sec-title">Notifications</h2><div class="card"><ul class="feed">${Store.get("notifications").map((n) => `<li><div class="ic"><i data-lucide="${n.icon}"></i></div><div>${esc(n.text)}<small>${esc(n.time)}</small></div></li>`).join("")}</ul></div></section>`
  };
};

/* ===== 4. PROJECT MANAGEMENT ===== */
PAGES["projects"] = () => ({
  title: "All Projects", desc: "Create, view, edit and remove SK projects.", actions: linkBtn("project-management.html?s=project-form", "plus", "Create Project"),
  html: table("projects", {
    title: "Projects", file: "projects", rows: P, filters: [{ k: "status", l: "All statuses", opts: STATUS }, { k: "category", l: "All categories", opts: Store.get("categories").map((c) => c.name) }],
    cols: [C("name", "Project", pLink), C("category", "Category"), C("status", "Status", badge), C("progress", "Progress", progress), C("budget", "Budget", money), C("end", "Target end", fdate)],
    actions: [["view", "eye", "View"], ["edit", "pencil", "Edit"], ["del", "trash-2", "Delete", "btn-danger"]],
    onAction(a, id, r) { if (a === "view") location.href = "project-management.html?s=project-details&id=" + id; if (a === "edit") location.href = "project-management.html?s=project-edit&id=" + id; if (a === "del" && confirm(`Delete "${r.name}"?`)) { Store.set("projects", P().filter((x) => x.id !== id)); Store.log("Deleted project " + r.name, "Projects"); toast("Project deleted"); redraw(); } }
  })
});
const projectForm = (cur) => {
  const v = cur || { status: "Planned", progress: 0, start: today() };
  return {
    title: cur ? "Edit Project" : "Create Project", desc: cur ? "Update project details." : "Add a new SK project to the system.",
    html: `<div class="card"><form id="pf" novalidate><div class="form-grid">${fld("name", "Project name", { value: v.name, req: 1, full: 1 })}${fld("category", "Category", { type: "select", opts: Store.get("categories").map((c) => c.name), value: v.category })}${fld("status", "Status", { type: "select", opts: STATUS, value: v.status })}${fld("lead", "Project lead", { type: "select", opts: Store.get("users").map((u) => u.name), value: v.lead })}${fld("location", "Location", { value: v.location })}${fld("start", "Start date", { type: "date", value: v.start, req: 1 })}${fld("end", "Target end date", { type: "date", value: v.end, req: 1 })}${fld("budget", "Budget (₱)", { type: "number", min: 0, value: v.budget, req: 1 })}${fld("progress", "Progress (%)", { type: "number", min: 0, max: 100, value: v.progress })}${fld("description", "Description", { type: "textarea", value: v.description, full: 1 })}</div><div class="actions"><button class="btn btn-primary"><i data-lucide="save"></i> Save project</button><a class="btn btn-ghost" href="project-management.html?s=projects">Cancel</a></div></form></div>`,
    init() { onForm("pf", (d) => { const o = { ...d, budget: +d.budget, progress: +d.progress, spent: cur ? cur.spent : 0, id: cur ? cur.id : uid("p") }; Store.set("projects", cur ? P().map((x) => (x.id === cur.id ? o : x)) : P().concat(o)); Store.log((cur ? "Updated project " : "Created project ") + o.name, "Projects"); toast("Project saved"); goto("project-management.html?s=projects"); }); }
  };
};
PAGES["project-form"] = () => projectForm(null);
PAGES["project-edit"] = () => {
  const cur = P().find((x) => x.id === Q.get("id"));
  if (cur) return projectForm(cur);
  return { title: "Edit Project", desc: "Choose a project to edit.", html: `<div class="card"><div class="form-grid">${fld("epick", "Project", { type: "select", opts: projOpts() })}</div><div class="actions"><button class="btn btn-primary" id="egol"><i data-lucide="pencil"></i> Edit selected project</button></div></div>`, init() { $("#egol").onclick = () => (location.href = "project-management.html?s=project-edit&id=" + $("#epick").value); } };
};
PAGES["project-details"] = () => {
  const all = P(), p = all.find((x) => x.id === Q.get("id")) || all[0];
  if (!p) return { title: "Project Details", html: `<div class="card empty">No projects yet.</div>` };
  const ms = Store.get("milestones").filter((m) => m.pid === p.id), ex = Store.get("expenses").filter((e) => e.pid === p.id), team = Store.get("assignments")[p.id] || [];
  return {
    title: "Project Details", desc: "Full information about a project.", actions: `<a class="btn btn-ghost" href="project-management.html?s=project-edit&id=${p.id}"><i data-lucide="pencil"></i> Edit</a>`,
    html: `<div class="toolbar"><select id="pick" aria-label="Choose project">${all.map((x) => `<option value="${x.id}" ${x.id === p.id ? "selected" : ""}>${esc(x.name)}</option>`).join("")}</select></div>
    <div class="grid g-2"><div class="card"><div class="card-head"><h3>${esc(p.name)}</h3>${badge(p.status)}</div><p style="margin-bottom:12px;color:var(--muted)">${esc(p.description)}</p><dl class="kv"><dt>Category</dt><dd>${esc(p.category)}</dd><dt>Lead</dt><dd>${esc(p.lead)}</dd><dt>Location</dt><dd>${esc(p.location)}</dd><dt>Schedule</dt><dd>${fdate(p.start)} – ${fdate(p.end)}</dd><dt>Team</dt><dd>${team.map(esc).join(", ") || "—"}</dd></dl></div>
    <div class="card"><h3><i data-lucide="gauge"></i> Progress & Budget</h3><p>Progress</p>${progress(p.progress)}<p style="margin-top:12px">Budget used: ${peso(p.spent)} of ${peso(p.budget)}</p>${bar(p.spent, p.budget)}</div></div>
    <div class="grid g-2"><div class="card"><h3><i data-lucide="flag"></i> Milestones</h3><ul class="timeline">${ms.map((m) => `<li class="${m.done ? "done" : ""}"><b>${esc(m.title)}</b><br><small>${fdate(m.due)} · ${m.done ? "Done" : "Pending"}</small></li>`).join("") || "<li>No milestones.</li>"}</ul></div>
    <div class="card"><h3><i data-lucide="receipt"></i> Expenses</h3><div class="table-wrap"><table><thead><tr><th>Date</th><th>Item</th><th>Amount</th></tr></thead><tbody>${ex.map((e) => `<tr><td>${fdate(e.date)}</td><td>${esc(e.item)}</td><td>${peso(e.amount)}</td></tr>`).join("") || `<tr><td class="empty" colspan="3">No expenses.</td></tr>`}</tbody></table></div></div></div>`,
    init() { $("#pick").onchange = (e) => (location.href = "project-management.html?s=project-details&id=" + e.target.value); }
  };
};
PAGES["project-categories"] = () => {
  const cs = Store.get("categories"), p = P();
  return {
    title: "Project Categories", desc: "Group projects by program area.",
    html: `<div class="grid g-3">${cs.map((c) => { const n = p.filter((x) => x.category === c.name); return `<div class="card stat"><div class="ic"><i data-lucide="${c.icon}"></i></div><div><b>${esc(c.name)}</b><span>${n.length} project${n.length === 1 ? "" : "s"} · ${peso(sum(n, "budget"))}</span><br>${n.length ? "" : `<button class="btn btn-danger btn-sm" data-del="${c.id}"><i data-lucide="trash-2"></i> Remove</button>`}</div></div>`; }).join("")}</div>
    <div class="card"><h3><i data-lucide="plus"></i> Add Category</h3><form id="cf" novalidate><div class="form-grid">${fld("name", "Category name", { req: 1 })}${fld("icon", "Icon", { type: "select", opts: [["folder", "Folder"], ["book-open", "Book"], ["users", "People"], ["music", "Arts"], ["hammer", "Infrastructure"], ["shield", "Safety"]] })}</div><div class="actions"><button class="btn btn-primary"><i data-lucide="plus"></i> Add category</button></div></form></div>`,
    init() { onForm("cf", (d) => { Store.set("categories", cs.concat({ id: uid("c"), name: d.name, icon: d.icon })); toast("Category added"); goto("project-management.html?s=project-categories", 400); }); $$("[data-del]").forEach((b) => (b.onclick = () => { Store.set("categories", cs.filter((c) => c.id !== b.dataset.del)); location.reload(); })); }
  };
};
PAGES["project-assignments"] = () => {
  const users = Store.get("users").filter((u) => u.status === "Active"), as = Store.get("assignments");
  return {
    title: "Project Assignments", desc: "Assign SK officials to each project. Changes save automatically.",
    html: `<div class="grid g-3">${P().map((p) => `<div class="card"><h3>${esc(p.name)}</h3>${badge(p.status)}<div style="margin-top:10px;display:grid;gap:6px">${users.map((u) => `<label class="check" style="display:flex;gap:8px"><input type="checkbox" data-p="${p.id}" value="${esc(u.name)}" ${(as[p.id] || []).includes(u.name) ? "checked" : ""}> ${esc(u.name)} <small style="color:var(--muted)">${esc(u.role)}</small></label>`).join("")}</div></div>`).join("")}</div>`,
    init() { $$("[data-p]").forEach((c) => (c.onchange = () => { as[c.dataset.p] = $$(`[data-p="${c.dataset.p}"]:checked`).map((x) => x.value); Store.set("assignments", as); Store.log("Updated assignments for " + pname(c.dataset.p), "Projects"); toast("Assignment saved"); })); }
  };
};

/* ===== 5. PROJECT MONITORING ===== */
PAGES["monitoring-tracker"] = () => ({
  title: "Monitoring Tracker", desc: "Track status, deadlines and latest monitoring updates for every project.",
  html: table("trk", {
    title: "Project Tracker", file: "monitoring-tracker", filters: [{ k: "status", l: "All statuses", opts: STATUS }],
    rows: () => P().map((p) => { const r = Store.get("records").filter((x) => x.pid === p.id).sort((a, b) => b.date.localeCompare(a.date))[0], d = dl(p.end); return { ...p, last: r ? r.date : "", health: p.status === "Completed" ? "Completed" : d < 0 ? "Overdue" : d <= 30 ? "Due soon" : "On schedule" }; }),
    cols: [C("name", "Project", pLink), C("status", "Status", badge), C("progress", "Progress", progress), C("end", "Target end", fdate), C("health", "Schedule", (v) => `<span class="badge ${v === "Overdue" ? "bad" : v === "Due soon" ? "warn" : v === "Completed" ? "ok" : ""}">${v}</span>`), C("last", "Last update", fdate)]
  })
});
PAGES["project-progress"] = () => ({
  title: "Project Progress", desc: "Update completion percentage per project.", actions: `<button class="btn btn-primary" id="saveall"><i data-lucide="save"></i> Save all</button>`,
  html: `<div class="grid g-2">${P().map((p) => `<div class="card"><div class="card-head"><h3>${esc(p.name)}</h3>${badge(p.status)}</div><div class="pct"><input type="range" min="0" max="100" step="5" value="${p.progress}" data-id="${p.id}" aria-label="Progress of ${esc(p.name)}"><b data-v="${p.id}">${p.progress}%</b></div></div>`).join("")}</div>`,
  init() { $$("[data-id]").forEach((r) => (r.oninput = () => ($(`[data-v="${r.dataset.id}"]`).textContent = r.value + "%"))); $("#saveall").onclick = () => { Store.set("projects", P().map((p) => { const v = +$(`[data-id="${p.id}"]`).value; return { ...p, progress: v, status: v >= 100 ? "Completed" : p.status === "Planned" && v > 0 ? "Ongoing" : p.status === "Completed" && v < 100 ? "Ongoing" : p.status }; })); Store.log("Updated project progress", "Monitoring"); toast("Progress saved"); goto("project-monitoring.html?s=project-progress", 600); }; }
});
PAGES["project-milestones"] = () => {
  const ms = Store.get("milestones");
  return {
    title: "Project Milestones", desc: "Tick milestones as they are completed.",
    html: `<div class="grid g-2">${P().map((p) => `<div class="card"><h3>${esc(p.name)}</h3><ul class="timeline">${ms.filter((m) => m.pid === p.id).map((m) => `<li class="${m.done ? "done" : ""}"><label class="check" style="display:flex;gap:8px"><input type="checkbox" data-m="${m.id}" ${m.done ? "checked" : ""}> <span><b>${esc(m.title)}</b><br><small>Due ${fdate(m.due)}</small></span></label></li>`).join("") || "<li>No milestones yet.</li>"}</ul></div>`).join("")}</div>
    <div class="card"><h3><i data-lucide="plus"></i> Add Milestone</h3><form id="mf" novalidate><div class="form-grid">${fld("pid", "Project", { type: "select", opts: projOpts() })}${fld("title", "Milestone", { req: 1 })}${fld("due", "Due date", { type: "date", req: 1 })}</div><div class="actions"><button class="btn btn-primary"><i data-lucide="plus"></i> Add milestone</button></div></form></div>`,
    init() { $$("[data-m]").forEach((c) => (c.onchange = () => { Store.set("milestones", ms.map((m) => (m.id === c.dataset.m ? { ...m, done: c.checked } : m))); toast("Milestone updated"); c.closest("li").classList.toggle("done", c.checked); })); onForm("mf", (d) => { Store.set("milestones", ms.concat({ id: uid("m"), pid: d.pid, title: d.title, due: d.due, done: false })); toast("Milestone added"); goto("project-monitoring.html?s=project-milestones", 400); }); }
  };
};
PAGES["monitoring-records"] = () => ({
  title: "Monitoring Records", desc: "Log field monitoring visits and observations.",
  html: `<div class="card"><h3><i data-lucide="clipboard-pen"></i> New Record</h3><form id="rf" novalidate><div class="form-grid">${fld("pid", "Project", { type: "select", opts: projOpts() })}${fld("date", "Date", { type: "date", value: today(), req: 1 })}${fld("officer", "Monitoring officer", { type: "select", opts: Store.get("users").map((u) => u.name) })}${fld("status", "Status", { type: "select", opts: ["On track", "At risk", "Delayed"] })}${fld("note", "Observations", { type: "textarea", rows: 3, full: 1, req: 1 })}</div><div class="actions"><button class="btn btn-primary"><i data-lucide="save"></i> Save record</button></div></form></div>` +
    table("rec", { title: "Records", file: "monitoring-records", filters: [{ k: "status", l: "All statuses", opts: ["On track", "At risk", "Delayed"] }], rows: () => Store.get("records").map((r) => ({ ...r, project: pname(r.pid) })).sort((a, b) => b.date.localeCompare(a.date)), cols: [C("date", "Date", fdate), C("project", "Project"), C("officer", "Officer"), C("status", "Status", badge), C("note", "Observations")], actions: [["del", "trash-2", "Delete", "btn-danger"]], onAction(a, id) { Store.set("records", Store.get("records").filter((r) => r.id !== id)); toast("Record deleted"); redraw(); } }),
  init() { onForm("rf", (d, f) => { Store.set("records", Store.get("records").concat({ id: uid("r"), ...d })); Store.log("Added monitoring record for " + pname(d.pid), "Monitoring"); toast("Record saved"); f.reset(); redraw(); }); }
});
PAGES["project-evaluation"] = () => {
  const crit = ["Relevance", "Timeliness", "Budget efficiency", "Impact", "Participation"];
  return {
    title: "Project Evaluation", desc: "Rate completed or ongoing projects (1 = poor, 5 = excellent).",
    html: `<div class="card"><h3><i data-lucide="star"></i> New Evaluation</h3><form id="ef" novalidate><div class="form-grid">${fld("pid", "Project", { type: "select", opts: projOpts() })}${crit.map((c, i) => fld("c" + i, c, { type: "select", opts: [5, 4, 3, 2, 1] })).join("")}${fld("remarks", "Remarks", { type: "textarea", rows: 3, full: 1 })}</div><div class="actions"><button class="btn btn-primary"><i data-lucide="save"></i> Submit evaluation</button></div></form></div>` +
      table("ev", { title: "Evaluations", file: "evaluations", rows: () => Store.get("evaluations").map((e) => ({ ...e, project: pname(e.pid) })), cols: [C("date", "Date", fdate), C("project", "Project"), C("score", "Score (/5)", (v) => `<b>${Number(v).toFixed(1)}</b>`), C("evaluator", "Evaluator"), C("remarks", "Remarks")], actions: [["del", "trash-2", "Delete", "btn-danger"]], onAction(a, id) { Store.set("evaluations", Store.get("evaluations").filter((e) => e.id !== id)); redraw(); } }),
    init() { onForm("ef", (d, f) => { const score = crit.reduce((s, c, i) => s + +d["c" + i], 0) / crit.length; Store.set("evaluations", Store.get("evaluations").concat({ id: uid("e"), pid: d.pid, date: today(), score: +score.toFixed(1), evaluator: Store.get("profile").name, remarks: d.remarks })); toast(`Evaluation saved (${score.toFixed(1)}/5)`); f.reset(); redraw(); }); }
  };
};

/* ===== 6. BUDGET MANAGEMENT ===== */
PAGES["budget-allocation"] = () => {
  const p = P(), tot = DATA.fund, al = sum(p, "budget");
  return {
    title: "Budget Allocation", desc: "How the annual SK fund is allocated across projects.", actions: linkBtn("project-management.html?s=project-edit", "pencil", "Edit a project budget", "btn-ghost"),
    html: `<div class="grid g-stats">${stat("landmark", "Annual SK fund", peso(tot))}${stat("hand-coins", "Allocated", peso(al), Math.round((al / tot) * 100) + "% of fund")}${stat("piggy-bank", "Unallocated", peso(tot - al), "", tot - al < 0 ? "bad" : "")}</div>` +
      table("alloc", { title: "Allocation per Project", file: "budget-allocation", rows: () => P().map((x) => ({ ...x, share: ((x.budget / tot) * 100).toFixed(1) + "%" })), cols: [C("name", "Project", pLink), C("category", "Category"), C("budget", "Allocated", money), C("share", "Share of fund")] })
  };
};
PAGES["project-expenses"] = () => ({
  title: "Project Expenses", desc: "Record and review expenses. Project spending updates automatically.",
  html: `<div class="card"><h3><i data-lucide="receipt"></i> Add Expense</h3><form id="xf" novalidate><div class="form-grid">${fld("pid", "Project", { type: "select", opts: projOpts() })}${fld("date", "Date", { type: "date", value: today(), req: 1 })}${fld("item", "Description", { req: 1 })}${fld("category", "Type", { type: "select", opts: ["Supplies", "Equipment", "Honorarium", "Food", "Venue", "Printing", "Transportation", "Assistance", "Other"] })}${fld("amount", "Amount (₱)", { type: "number", min: 1, req: 1 })}</div><div class="actions"><button class="btn btn-primary"><i data-lucide="plus"></i> Add expense</button></div></form></div>` +
    table("exp", { title: "Expense Ledger", file: "expenses", filters: [{ k: "category", l: "All types", opts: ["Supplies", "Equipment", "Honorarium", "Food", "Venue", "Printing", "Transportation", "Assistance", "Other"] }], rows: () => Store.get("expenses").map((e) => ({ ...e, project: pname(e.pid) })).sort((a, b) => b.date.localeCompare(a.date)), cols: [C("date", "Date", fdate), C("project", "Project"), C("item", "Description"), C("category", "Type"), C("amount", "Amount", money)], actions: [["del", "trash-2", "Delete", "btn-danger"]],
      onAction(a, id, r) { if (!confirm("Delete this expense?")) return; Store.set("projects", P().map((p) => (p.id === r.pid ? { ...p, spent: Math.max(0, p.spent - r.amount) } : p))); Store.set("expenses", Store.get("expenses").filter((e) => e.id !== id)); toast("Expense deleted"); redraw(); } }),
  init() { onForm("xf", (d, f) => { const amt = +d.amount; Store.set("expenses", Store.get("expenses").concat({ id: uid("x"), ...d, amount: amt })); Store.set("projects", P().map((p) => (p.id === d.pid ? { ...p, spent: p.spent + amt } : p))); Store.log(`Added expense ${d.item} (${peso(amt)})`, "Budget"); toast("Expense added"); f.reset(); redraw(); }); }
});
PAGES["budget-utilization"] = () => ({
  title: "Budget Utilization", desc: "How much of each project budget has been used. Amber ≥ 85%, red ≥ 100%.",
  html: table("util", { title: "Utilization per Project", file: "budget-utilization", rows: () => P().map((p) => ({ ...p, left: p.budget - p.spent, pct: Math.round((p.spent / p.budget) * 100) })).sort((a, b) => b.pct - a.pct), cols: [C("name", "Project", pLink), C("budget", "Budget", money), C("spent", "Spent", money), C("left", "Remaining", money), C("pct", "Utilization", (v, r) => bar(r.spent, r.budget))] })
});
PAGES["financial-summaries"] = () => {
  const p = P(), cats = Store.get("categories");
  return {
    title: "Financial Summaries", desc: "Overall financial position of the SK fund.",
    html: `<div class="grid g-stats">${stat("landmark", "SK fund", peso(DATA.fund))}${stat("hand-coins", "Allocated", peso(sum(p, "budget")))}${stat("receipt", "Spent", peso(sum(p, "spent")))}${stat("piggy-bank", "Fund balance", peso(DATA.fund - sum(p, "spent")))}</div>` +
      table("fin", { title: "Summary by Category", file: "financial-summary", rows: () => Store.get("categories").map((c) => { const n = P().filter((x) => x.category === c.name); return { id: c.id, category: c.name, count: n.length, budget: sum(n, "budget"), spent: sum(n, "spent"), balance: sum(n, "budget") - sum(n, "spent") }; }), cols: [C("category", "Category"), C("count", "Projects"), C("budget", "Allocated", money), C("spent", "Spent", money), C("balance", "Balance", money)] })
  };
};

/* ===== 7. DOCUMENTATION ===== */
PAGES["doc-accomplishments"] = () => ({
  title: "Accomplishment Reports", desc: "Submit and track accomplishment reports.",
  html: `<div class="card"><h3><i data-lucide="file-plus"></i> New Report</h3><form id="af" novalidate><div class="form-grid">${fld("title", "Report title", { req: 1, full: 1 })}${fld("pid", "Project", { type: "select", opts: projOpts() })}${fld("status", "Status", { type: "select", opts: ["Submitted", "Approved"] })}</div><div class="actions"><button class="btn btn-primary"><i data-lucide="save"></i> Save report</button></div></form></div>` +
    table("acc", { title: "Reports", file: "accomplishment-reports", rows: () => Store.get("accReports").map((r) => ({ ...r, project: pname(r.pid) })), filters: [{ k: "status", l: "All statuses", opts: ["Submitted", "Approved"] }], cols: [C("title", "Title"), C("project", "Project"), C("author", "Author"), C("date", "Date", fdate), C("status", "Status", badge)], actions: [["ok", "check", "Approve", "btn-ghost", (r) => r.status !== "Approved"], ["del", "trash-2", "Delete", "btn-danger"]], onAction(a, id) { const l = Store.get("accReports"); Store.set("accReports", a === "ok" ? l.map((r) => (r.id === id ? { ...r, status: "Approved" } : r)) : l.filter((r) => r.id !== id)); toast("Updated"); redraw(); } }),
  init() { onForm("af", (d, f) => { Store.set("accReports", Store.get("accReports").concat({ id: uid("a"), ...d, date: today(), author: Store.get("profile").name })); toast("Report saved"); f.reset(); redraw(); }); }
});
PAGES["doc-photos"] = () => {
  const ph = Store.get("photos");
  return {
    title: "Activity Photos", desc: "Photo documentation of project activities (demo stores titles only).",
    html: `<div class="card"><h3><i data-lucide="image-plus"></i> Add Photo</h3><form id="pf2" novalidate><div class="form-grid">${fld("title", "Caption", { req: 1 })}${fld("pid", "Project", { type: "select", opts: projOpts() })}<div class="field"><label for="file">Photo file</label><input type="file" id="file" accept="image/*"></div></div><div class="actions"><button class="btn btn-primary"><i data-lucide="upload"></i> Add photo</button></div></form></div>
    <div class="gallery">${ph.map((x) => `<div class="photo"><div class="img"><i data-lucide="image"></i></div><div><b>${esc(x.title)}</b><small>${esc(pname(x.pid))} · ${fdate(x.date)}</small><button class="btn btn-danger btn-sm" data-del="${x.id}" style="margin-top:6px"><i data-lucide="trash-2"></i></button></div></div>`).join("")}</div>`,
    init() { onForm("pf2", (d) => { Store.set("photos", ph.concat({ id: uid("ph"), title: d.title, pid: d.pid, date: today() })); toast("Photo added"); goto("documentation.html?s=doc-photos", 400); }); $$("[data-del]").forEach((b) => (b.onclick = () => { Store.set("photos", ph.filter((x) => x.id !== b.dataset.del)); location.reload(); })); }
  };
};
const docCols = [C("name", "File"), C("type", "Type", (v) => `<span class="badge">${v}</span>`), C("project", "Project"), C("folder", "Folder"), C("size", "Size"), C("date", "Uploaded", fdate), C("by", "By")];
const docRows = (only) => () => Store.get("docs").filter((d) => !only || d.pid).map((d) => ({ ...d, project: d.pid ? pname(d.pid) : "—" }));
PAGES["doc-project-documents"] = () => ({ title: "Project Documents", desc: "Documents attached to projects.", html: table("pd", { title: "Project Documents", file: "project-documents", rows: docRows(true), filters: [{ k: "project", l: "All projects", opts: P().map((p) => p.name) }, { k: "type", l: "All types", opts: ["PDF", "DOCX", "XLSX", "Image"] }], cols: docCols }) });
PAGES["doc-repository"] = () => ({
  title: "Document Repository", desc: "Central storage for all SK documents.",
  html: `<div class="card"><h3><i data-lucide="upload"></i> Upload Document</h3><form id="df" novalidate><div class="form-grid"><div class="field"><label for="file">File</label><input type="file" id="file" required></div>${fld("folder", "Folder", { type: "select", opts: ["Budget", "Financial", "Plans", "Policies", "Reports", "Other"] })}${fld("pid", "Project (optional)", { type: "select", opts: [["", "None"]].concat(projOpts()) })}</div><div class="actions"><button class="btn btn-primary"><i data-lucide="upload"></i> Upload</button></div></form></div>` +
    table("repo", { title: "All Documents", file: "document-repository", rows: docRows(false), filters: [{ k: "folder", l: "All folders", opts: ["Budget", "Financial", "Plans", "Policies", "Reports", "Other"] }, { k: "type", l: "All types", opts: ["PDF", "DOCX", "XLSX", "Image"] }], cols: docCols, actions: [["del", "trash-2", "Delete", "btn-danger"]], onAction(a, id) { Store.set("docs", Store.get("docs").filter((d) => d.id !== id)); toast("Document removed"); redraw(); } }),
  init() { onForm("df", (d, f) => { const fl = $("#file").files[0], ext = (fl.name.split(".").pop() || "").toUpperCase(); Store.set("docs", Store.get("docs").concat({ id: uid("d"), name: fl.name, type: ["PDF", "DOCX", "XLSX"].includes(ext) ? ext : "Image", folder: d.folder, pid: d.pid, size: Math.max(1, Math.round(fl.size / 1024)) + " KB", date: today(), by: Store.get("profile").name })); toast("Document added to repository"); f.reset(); redraw(); }); }
});

/* ===== 8. REPORTS & ANALYTICS ===== */
const REPORTS = {
  project: { t: "Project Report", f: "project-report", cols: [C("name", "Project"), C("category", "Category"), C("status", "Status"), C("progress", "Progress (%)"), C("budget", "Budget"), C("spent", "Spent"), C("lead", "Lead")], rows: P },
  monitoring: { t: "Monitoring Report", f: "monitoring-report", cols: [C("date", "Date"), C("project", "Project"), C("officer", "Officer"), C("status", "Status"), C("note", "Observations")], rows: () => Store.get("records").map((r) => ({ ...r, project: pname(r.pid) })) },
  financial: { t: "Financial Report", f: "financial-report", cols: [C("date", "Date"), C("project", "Project"), C("item", "Description"), C("category", "Type"), C("amount", "Amount")], rows: () => Store.get("expenses").map((e) => ({ ...e, project: pname(e.pid) })) },
  accomplishment: { t: "Accomplishment Report", f: "accomplishment-report", cols: [C("title", "Report"), C("project", "Project"), C("author", "Author"), C("date", "Date"), C("status", "Status")], rows: () => Store.get("accReports").map((r) => ({ ...r, project: pname(r.pid) })) }
};
const reportPage = (key, desc, stats) => () => {
  const r = REPORTS[key];
  return { title: r.t + "s", desc, html: `<div class="grid g-stats">${stats()}</div>` + table("rep", { title: r.t, file: r.f, rows: r.rows, cols: r.cols }) };
};
PAGES["reports-project"] = reportPage("project", "Overview of all projects.", () => { const p = P(); return stat("folder-kanban", "Projects", p.length) + stat("circle-check", "Completed", p.filter((x) => x.status === "Completed").length) + stat("gauge", "Average progress", Math.round(sum(p, "progress") / p.length) + "%"); });
PAGES["reports-monitoring"] = reportPage("monitoring", "Field monitoring findings.", () => { const r = Store.get("records"); return stat("clipboard-list", "Records", r.length) + stat("triangle-alert", "At risk / delayed", r.filter((x) => x.status !== "On track").length, "", "warn"); });
PAGES["reports-financial"] = reportPage("financial", "Expense ledger for the fund.", () => { const e = Store.get("expenses"); return stat("receipt", "Transactions", e.length) + stat("wallet", "Total spent", peso(sum(e, "amount"))); });
PAGES["reports-accomplishment"] = reportPage("accomplishment", "Submitted and approved accomplishment reports.", () => { const a = Store.get("accReports"); return stat("file-check", "Reports", a.length) + stat("circle-check", "Approved", a.filter((x) => x.status === "Approved").length); });
PAGES["reports-export"] = () => ({
  title: "Export PDF / Excel", desc: "Download any report. Excel exports open as CSV; PDF opens the print dialog.",
  html: `<div class="card"><form id="xf" novalidate><div class="form-grid">${fld("r", "Report", { type: "select", opts: Object.entries(REPORTS).map(([k, v]) => [k, v.t]) })}</div><div class="actions"><button type="button" class="btn btn-primary" id="x-xls"><i data-lucide="file-spreadsheet"></i> Export to Excel</button><button type="button" class="btn btn-ghost" id="x-pdf"><i data-lucide="file-text"></i> Export to PDF</button></div></form></div>`,
  init() { const cur = () => REPORTS[$("#r").value], rows = (r) => r.rows().map((x) => Object.fromEntries(r.cols.map((c) => [c.k, x[c.k]]))); $("#x-xls").onclick = () => { const r = cur(); downloadCSV(r.f, r.cols, rows(r)); }; $("#x-pdf").onclick = () => { const r = cur(); printReport(r.t, r.cols, rows(r)); }; }
});

/* ===== 9. ANNOUNCEMENTS ===== */
PAGES["announcement-create"] = () => {
  const cur = Store.get("announcements").find((a) => a.id === Q.get("id")), v = cur || { audience: "Public", status: "Draft" };
  return {
    title: cur ? "Edit Announcement" : "Create Announcement", desc: "Compose a notice for the public website or SK officials.",
    html: `<div class="card"><form id="nf" novalidate><div class="form-grid">${fld("title", "Title", { value: v.title, req: 1, full: 1 })}${fld("audience", "Audience", { type: "select", opts: ["Public", "Officials"], value: v.audience })}${fld("status", "Status", { type: "select", opts: ["Draft", "Published"], value: v.status })}${fld("body", "Message", { type: "textarea", rows: 6, value: v.body, req: 1, full: 1 })}</div><div class="actions"><button class="btn btn-primary"><i data-lucide="send"></i> Save announcement</button><a class="btn btn-ghost" href="announcements.html?s=announcement-manage">Cancel</a></div></form></div>`,
    init() { onForm("nf", (d) => { const l = Store.get("announcements"), o = { ...d, id: cur ? cur.id : uid("n"), date: today(), author: Store.get("profile").name }; Store.set("announcements", cur ? l.map((a) => (a.id === cur.id ? o : a)) : l.concat(o)); Store.log("Saved announcement " + d.title, "Announcements"); toast("Announcement saved"); goto("announcements.html?s=announcement-manage"); }); }
  };
};
PAGES["announcement-manage"] = () => ({
  title: "Manage Announcements", desc: "Edit, publish, unpublish or delete announcements.", actions: linkBtn("announcements.html?s=announcement-create", "plus", "New Announcement"),
  html: table("ann", { title: "Announcements", file: "announcements", filters: [{ k: "status", l: "All statuses", opts: ["Draft", "Published"] }, { k: "audience", l: "All audiences", opts: ["Public", "Officials"] }], rows: () => Store.get("announcements"), cols: [C("title", "Title"), C("audience", "Audience"), C("author", "Author"), C("date", "Date", fdate), C("status", "Status", badge)], actions: [["edit", "pencil", "Edit"], ["pub", "send", "Publish / unpublish"], ["del", "trash-2", "Delete", "btn-danger"]],
    onAction(a, id) { const l = Store.get("announcements"); if (a === "edit") return (location.href = "announcements.html?s=announcement-create&id=" + id); if (a === "del" && !confirm("Delete this announcement?")) return; Store.set("announcements", a === "del" ? l.filter((x) => x.id !== id) : l.map((x) => (x.id === id ? { ...x, status: x.status === "Published" ? "Draft" : "Published" } : x))); toast("Announcement updated"); redraw(); } })
});
PAGES["announcement-published"] = () => ({
  title: "Published Announcements", desc: "What visitors currently see on the public website.",
  html: `<div class="grid">${Store.get("announcements").filter((a) => a.status === "Published").map((a) => `<div class="card ann"><div class="card-head"><h3>${esc(a.title)}</h3>${badge(a.audience)}</div><p>${esc(a.body)}</p><p class="hint">${fdate(a.date)} · ${esc(a.author)}</p></div>`).join("") || `<div class="card empty">Nothing published yet.</div>`}</div>`
});

/* ===== 10. FEEDBACK ===== */
const fbTable = (type, title) => () => ({
  title, desc: type ? `Messages from the public marked as "${type}".` : "All messages from the public feedback form.",
  html: table("fb", { title, file: "feedback", filters: (type ? [] : [{ k: "type", l: "All types", opts: ["Suggestion", "Concern", "Question"] }]).concat([{ k: "status", l: "All statuses", opts: ["New", "In review", "Resolved"] }]), rows: () => Store.get("feedback").filter((f) => !type || f.type === type), cols: [C("date", "Date", fdate), C("name", "From"), C("type", "Type"), C("subject", "Subject", (v, r) => `<b>${esc(v)}</b><br><small>${esc(r.message)}</small>`), C("status", "Status", badge)], actions: [["rev", "eye", "Mark in review", "btn-ghost", (r) => r.status === "New"], ["ok", "check", "Mark resolved", "btn-ghost", (r) => r.status !== "Resolved"], ["del", "trash-2", "Delete", "btn-danger"]],
    onAction(a, id) { const l = Store.get("feedback"); Store.set("feedback", a === "del" ? l.filter((f) => f.id !== id) : l.map((f) => (f.id === id ? { ...f, status: a === "ok" ? "Resolved" : "In review" } : f))); toast("Feedback updated"); redraw(); } })
});
PAGES["feedback-submitted"] = fbTable("", "Submitted Feedback");
PAGES["feedback-suggestions"] = fbTable("Suggestion", "Suggestions");
PAGES["feedback-concerns"] = fbTable("Concern", "Community Concerns");
PAGES["feedback-reports"] = () => {
  const f = Store.get("feedback"), grp = (k, vals) => vals.map((v) => `<div class="row"><span>${v}</span><div class="stack"><i style="width:${(f.filter((x) => x[k] === v).length / (f.length || 1)) * 100}%"></i></div><b>${f.filter((x) => x[k] === v).length}</b></div>`).join("");
  return {
    title: "Feedback Reports", desc: "Summary of community feedback.", actions: `<button class="btn btn-ghost" id="exp"><i data-lucide="file-spreadsheet"></i> Export Excel</button>`,
    html: `<div class="grid g-stats">${stat("message-square", "Total feedback", f.length)}${stat("inbox", "New", f.filter((x) => x.status === "New").length, "", "warn")}${stat("circle-check", "Resolved", f.filter((x) => x.status === "Resolved").length)}</div><div class="grid g-2"><div class="card"><h3>By Type</h3><div class="hbars">${grp("type", ["Suggestion", "Concern", "Question"])}</div></div><div class="card"><h3>By Status</h3><div class="hbars">${grp("status", ["New", "In review", "Resolved"])}</div></div></div>`,
    init() { $("#exp").onclick = () => downloadCSV("feedback-report", ["date", "name", "type", "subject", "status"].map((k) => ({ k, l: k })), f); }
  };
};

/* ===== 11. USER MANAGEMENT ===== */
PAGES["users-accounts"] = () => ({
  title: "User Accounts", desc: "Manage who can access the system.",
  html: `<div class="card"><h3><i data-lucide="user-plus"></i> Add User</h3><form id="uf" novalidate><div class="form-grid">${fld("name", "Full name", { req: 1 })}${fld("email", "Email", { type: "email", req: 1 })}${fld("role", "Role", { type: "select", opts: Store.get("roles").map((r) => r.id) })}</div><div class="actions"><button class="btn btn-primary"><i data-lucide="plus"></i> Create account</button></div><p class="hint">In production the new user receives an email to set their password.</p></form></div>` +
    table("usr", { title: "Accounts", file: "users", filters: [{ k: "role", l: "All roles", opts: Store.get("roles").map((r) => r.id) }, { k: "status", l: "All statuses", opts: ["Active", "Inactive"] }], rows: () => Store.get("users"), cols: [C("name", "Name"), C("email", "Email"), C("role", "Role"), C("status", "Status", badge), C("last", "Last login", fdate)], actions: [["tog", "power", "Activate / deactivate"], ["del", "trash-2", "Delete", "btn-danger"]], onAction(a, id) { const l = Store.get("users"); if (a === "del" && !confirm("Delete this account?")) return; Store.set("users", a === "del" ? l.filter((u) => u.id !== id) : l.map((u) => (u.id === id ? { ...u, status: u.status === "Active" ? "Inactive" : "Active" } : u))); Store.log("Changed user account", "Users"); toast("Account updated"); redraw(); } }),
  init() { onForm("uf", (d, f) => { Store.set("users", Store.get("users").concat({ id: uid("u"), ...d, status: "Active", last: "" })); Store.log("Created user account for " + d.name, "Users"); toast("Account created"); f.reset(); redraw(); }); }
});
PAGES["users-roles"] = () => ({
  title: "User Roles", desc: "Roles available in the system.",
  html: `<div class="grid g-3">${Store.get("roles").map((r) => `<div class="card"><h3><i data-lucide="shield"></i> ${esc(r.id)}</h3><p>${esc(r.desc)}</p><p class="hint" style="margin-top:10px">${Store.get("users").filter((u) => u.role === r.id).length} user(s) · ${(Store.get("perms")[r.id] || []).length} permissions</p></div>`).join("")}</div>`
});
PAGES["users-permissions"] = () => {
  const roles = Store.get("roles").map((r) => r.id), pm = Store.get("perms");
  return {
    title: "Permissions", desc: "Choose what each role can do. Changes save automatically; Administrator is locked.",
    html: `<div class="card"><div class="table-wrap"><table class="perm-table"><thead><tr><th>Permission</th>${roles.map((r) => `<th>${esc(r)}</th>`).join("")}</tr></thead><tbody>${DATA.permList.map((p) => `<tr><td>${p}</td>${roles.map((r) => `<td><input type="checkbox" data-r="${esc(r)}" data-p="${esc(p)}" ${(pm[r] || []).includes(p) ? "checked" : ""} ${r === "Administrator" ? "disabled" : ""} aria-label="${esc(r)}: ${esc(p)}"></td>`).join("")}</tr>`).join("")}</tbody></table></div></div>`,
    init() { $$("[data-r]").forEach((c) => (c.onchange = () => { const r = c.dataset.r; pm[r] = $$(`[data-r="${r}"]:checked`).map((x) => x.dataset.p); Store.set("perms", pm); Store.log("Changed permissions for " + r, "Users"); toast("Permissions saved"); })); }
  };
};
PAGES["users-logs"] = () => ({ title: "Activity Logs", desc: "Audit trail of actions performed in the system.", html: table("log", { title: "Activity Log", file: "activity-logs", filters: [{ k: "module", l: "All modules", opts: ["Projects", "Monitoring", "Budget", "Documentation", "Reports", "Announcements", "Users", "Settings"] }], rows: () => Store.get("logs"), cols: [C("time", "Date & time"), C("user", "User"), C("module", "Module", (v) => `<span class="badge">${v}</span>`), C("action", "Action")] }) });

/* ===== 12. SYSTEM SETTINGS ===== */
PAGES["settings-website"] = () => {
  const s = Store.get("site");
  return {
    title: "Website Settings", desc: "Information shown on the public website.",
    html: `<div class="card"><form id="sf" novalidate><div class="form-grid">${fld("name", "Site name", { value: s.name, req: 1 })}${fld("tagline", "Tagline", { value: s.tagline })}${fld("email", "Contact email", { type: "email", value: s.email })}${fld("phone", "Contact number", { value: s.phone })}${fld("address", "Office address", { value: s.address, full: 1 })}</div>${toggle("maintenance", "Maintenance mode", "Temporarily hide the public website.", s.maintenance)}<div class="actions"><button class="btn btn-primary"><i data-lucide="save"></i> Save settings</button></div></form></div>`,
    init() { onForm("sf", (d) => { Store.set("site", { ...d, maintenance: $("#maintenance").checked }); Store.log("Updated website settings", "Settings"); toast("Settings saved"); }); }
  };
};
PAGES["settings-profile"] = () => {
  const v = Store.get("profile");
  return {
    title: "Profile Settings", desc: "Your display details in the admin area. Manage your password from My Account.", actions: linkBtn(ADMIN_CONFIG.accountUrl, "shield-check", "Change password", "btn-ghost"),
    html: `<div class="card"><form id="pr" novalidate><div class="form-grid">${fld("name", "Full name", { value: v.name, req: 1 })}${fld("email", "Email", { type: "email", value: v.email, req: 1 })}${fld("phone", "Contact number", { value: v.phone })}${fld("position", "Position", { value: v.position })}</div><div class="actions"><button class="btn btn-primary"><i data-lucide="save"></i> Save profile</button></div></form></div>`,
    init() { onForm("pr", (d) => { Store.set("profile", d); toast("Profile saved"); goto("system-settings.html?s=settings-profile", 500); }); }
  };
};
PAGES["settings-notifications"] = () => {
  const n = Store.get("notifSettings"), rows = [["emailDeadline", "Deadline reminders", "Email when a project is near or past its end date."], ["emailFeedback", "New feedback", "Email when the public submits feedback."], ["emailBudget", "Budget alerts", "Email when a project reaches 85% of its budget."], ["inAppAll", "In-app notifications", "Show alerts under the bell icon."], ["weeklyDigest", "Weekly digest", "Summary of project activity every Monday."]];
  return { title: "Notification Settings", desc: "Choose which alerts you receive. Changes save automatically.", html: `<div class="card">${rows.map(([k, l, s]) => toggle(k, l, s, n[k])).join("")}</div>`, init() { $$(".switch input").forEach((c) => (c.onchange = () => { n[c.id] = c.checked; Store.set("notifSettings", n); toast("Preference saved"); })); } };
};
PAGES["settings-backup"] = () => ({
  title: "Backup and Recovery", desc: "Create backups and restore data. (Demo: backups are simulated.)", actions: `<button class="btn btn-primary" id="mk"><i data-lucide="database-backup"></i> Create backup now</button>`,
  html: table("bk", { title: "Backup History", exp: false, search: false, rows: () => Store.get("backups"), cols: [C("name", "File"), C("type", "Type"), C("date", "Created"), C("size", "Size")], actions: [["rs", "rotate-ccw", "Restore"], ["del", "trash-2", "Delete", "btn-danger"]], onAction(a, id, r) { if (a === "rs") return confirm(`Restore ${r.name}? Current data will be replaced.`) && toast("Restore started (demo)"); Store.set("backups", Store.get("backups").filter((b) => b.id !== id)); redraw(); } }) +
    `<div class="card"><h3><i data-lucide="triangle-alert"></i> Reset Demo Data</h3><p>Clears everything you changed in this browser and restores the original sample data.</p><div class="actions"><button class="btn btn-danger" id="rst"><i data-lucide="trash-2"></i> Reset demo data</button></div></div>`,
  init() { $("#mk").onclick = () => { const d = new Date(); Store.set("backups", [{ id: uid("b"), name: `backup-${today()}-${String(d.getHours()).padStart(2, "0")}${String(d.getMinutes()).padStart(2, "0")}.zip`, type: "Manual", date: d.toISOString().slice(0, 16).replace("T", " "), size: "14.5 MB" }].concat(Store.get("backups"))); Store.log("Created manual backup", "Settings"); toast("Backup created"); redraw(); }; $("#rst").onclick = () => { if (confirm("Reset all demo data?")) { Store.reset(); toast("Demo data reset"); goto("dashboard.html", 500); } }; }
});

document.addEventListener("DOMContentLoaded", boot);