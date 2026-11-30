/* SK Project Monitor – Admin Voting Management (demo)
   Renders polls + live results from Script/voting.js. Load order: session.js → voting.js → voting-admin.js → admin-core.js */
(function () {
  "use strict";
  if (!window.SKVotes) return;
  const $ = (s, r = document) => r.querySelector(s);
  const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const fdate = (d) => new Date(d + "T00:00:00").toLocaleDateString("en-PH", { month: "short", day: "numeric", year: "numeric" });
  const plus = (n) => { const d = new Date(); d.setDate(d.getDate() + n); return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0"); };
  const toast = (m) => (window.showToast ? window.showToast(m) : alert(m));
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
      ? `<button class="btn ghost sm" data-act="close" data-id="${p.id}"><i data-lucide="lock"></i> Close voting</button>`
      : `<button class="btn ghost sm" data-act="reopen" data-id="${p.id}"><i data-lucide="lock-open"></i> Reopen 7 days</button>`;
    return `<section class="panel" style="margin-bottom:20px"><div class="panel-head"><h2><i data-lucide="chart-column"></i> ${esc(p.title)}</h2><span class="badge ${open ? "ok" : "plain"}">${open ? "Open · closes " + fdate(p.closes) : "Closed"}</span></div>
      ${p.desc ? `<p class="muted" style="margin-bottom:14px">${esc(p.desc)}</p>` : ""}
      <div class="hbars">${bars}</div>
      <p class="muted" style="margin:14px 0">${t.total} vote${t.total === 1 ? "" : "s"} cast</p>
      <div class="actions" style="display:flex;gap:8px;flex-wrap:wrap">${toggle}
        <button class="btn ghost sm" data-act="reset" data-id="${p.id}"><i data-lucide="rotate-ccw"></i> Reset votes</button>
        <button class="btn ghost sm" data-act="delete" data-id="${p.id}"><i data-lucide="trash-2"></i> Delete</button></div></section>`;
  }

  function draw() {
    stats();
    const polls = SKVotes.list();
    $("#v-list").innerHTML = polls.length ? polls.map(pollPanel).join("") :
      `<section class="panel"><div class="empty-state"><i data-lucide="vote"></i><b>No polls yet</b><span>Create your first poll using the form.</span></div></section>`;
    icons();
  }

  document.addEventListener("click", (e) => {
    const b = e.target.closest("[data-act]"); if (!b) return;
    const id = b.dataset.id, p = SKVotes.get(id); if (!p) return;
    const a = b.dataset.act;
    if (a === "close") { SKVotes.setStatus(id, "closed"); toast("Voting closed."); }
    if (a === "reopen") { SKVotes.extend(id, plus(7)); toast("Voting reopened for 7 days."); }
    if (a === "reset") { if (!confirm(`Reset all votes in “${p.title}”? This cannot be undone.`)) return; SKVotes.resetVotes(id); toast("Votes reset."); }
    if (a === "delete") { if (!confirm(`Delete the poll “${p.title}” and its votes?`)) return; SKVotes.remove(id); toast("Poll deleted."); }
    draw();
  });

  const form = $("#v-form");
  form.elements.closes.min = plus(0);
  form.elements.closes.value = plus(14);
  form.addEventListener("submit", (e) => {
    e.preventDefault();
    const f = form.elements;
    const r = SKVotes.create({ title: f.title.value, desc: f.desc.value, closes: f.closes.value, options: f.options.value.split("\n") });
    if (!r.ok) return toast(r.error);
    form.reset(); f.closes.value = plus(14);
    toast("Poll published. Residents can vote now.");
    draw();
  });

  draw();
})();