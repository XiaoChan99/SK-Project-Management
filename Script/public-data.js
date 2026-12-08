/* SK Project Monitor – public landing page data (Firestore → page) and the feedback form.
   Everything an admin publishes shows up here live. Visitors don't need to sign in. */
import { db, auth } from "./firebase-config.js";
import {
    collection, query, where, onSnapshot, doc, getDoc, addDoc, serverTimestamp
} from "https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js";

const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));
const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const icons = () => window.lucide && window.lucide.createIcons();
const peso = (n) => "\u20B1" + Number(n || 0).toLocaleString("en-PH");
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const parts = (iso) => { const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso || ""); return m ? { y: +m[1], m: +m[2] - 1, d: +m[3] } : null; };
const date = (iso) => { const p = parts(iso); return p ? `${MONTHS[p.m]} ${p.d}, ${p.y}` : ""; };
const range = (a, b) => {
    const s = parts(a), e = parts(b);
    if (!s) return "Schedule to be announced";
    if (!e || a === b) return date(a);
    if (s.y === e.y) return `${MONTHS[s.m]} ${s.d} \u2013 ${MONTHS[e.m]} ${e.d}, ${e.y}`;
    return `${date(a)} \u2013 ${date(b)}`;
};
const empty = (icon, title, text, dark) =>
    `<div class="empty" style="margin:0"><i data-lucide="${icon}"></i><h4>${esc(title)}</h4><p>${esc(text)}</p></div>`;
const failed = (what) => empty("cloud-off", `Couldn't load ${what}`, "Please check your connection and refresh the page.");
const bar = (pct) => `<div style="height:8px;border-radius:99px;background:#e0ebc4;overflow:hidden"><span style="display:block;height:100%;width:${Math.max(0, Math.min(100, pct))}%;background:var(--primary);border-radius:99px"></span></div>`;
const STAGE = { Upcoming: "Planning", Ongoing: "Implementation", Completed: "Completion" };
const TONE = { Upcoming: "#8ABB63", Ongoing: "#d98f1f", Completed: "#518123" };

/* ---------- live subscriptions ---------- */
const listen = (q, onData, onFail) => onSnapshot(q,
    (snap) => onData(snap.docs.map((d) => ({ id: d.id, ...d.data() }))),
    (err) => { console.warn("[public] load failed:", err.code || err.message); onFail(err); });

/* ---------- Projects: transparency board, kanban, accomplishments ---------- */
let projects = [];
const byStart = (a, b) => String(b.start || "").localeCompare(String(a.start || ""));

function drawProjects() {
    const list = projects.slice().sort(byStart);

    // Transparency board
    const order = { Ongoing: 0, Upcoming: 1, Completed: 2 };
    const board = list.slice().sort((a, b) => (order[a.status] ?? 3) - (order[b.status] ?? 3) || byStart(a, b));
    $("#board-body").innerHTML = board.length ? board.map((p) =>
        `<div class="brow"><strong>${esc(p.title)}</strong><span>${esc(STAGE[p.status] || p.status || "\u2014")}</span><span>${esc(range(p.start, p.end))}</span>` +
        `<span><span style="display:inline-block;padding:3px 12px;border-radius:99px;font-size:.78rem;font-weight:700;background:${TONE[p.status] || "#C4CC82"};color:#0C1805">${esc(p.status || "\u2014")}</span></span></div>`).join("")
        : empty("folder-open", "No transparency records yet", "Nothing has been published. Please check again later.");

    // Kanban
    ["Upcoming", "Ongoing", "Completed"].forEach((st) => {
        const key = st.toLowerCase(), rows = list.filter((p) => p.status === st);
        const col = $(`#col-${key}`); if (!col) return;
        const head = col.parentElement.querySelector(".cnt"); if (head) head.textContent = rows.length;
        col.innerHTML = rows.length ? rows.map((p) =>
            `<div class="pcard"><b>${esc(p.title)}</b>` +
            `<small style="color:var(--muted)">${esc(range(p.start, p.end))}${p.committee ? " \u00B7 " + esc(p.committee) : ""}</small>` +
            (p.summary ? `<p style="font-size:.9rem">${esc(p.summary)}</p>` : "") +
            (Number(p.allocation) > 0 ? `<small style="color:var(--primary);font-weight:700">Budget: ${esc(peso(p.allocation))}</small>` : "") + `</div>`).join("")
            : `<p class="mini">No ${key} projects yet</p>`;
    });

    // Accomplishments = completed projects
    const done = list.filter((p) => p.status === "Completed").sort((a, b) => String(b.end || b.start || "").localeCompare(String(a.end || a.start || "")));
    $("#acc-tl").innerHTML = done.length ? done.map((p) =>
        `<div class="tl-item"><h3 style="color:var(--primary)">${esc(p.title)}</h3>` +
        `<small style="color:var(--muted)">${esc(range(p.start, p.end))}${p.committee ? " \u00B7 " + esc(p.committee) : ""}</small>` +
        (p.summary ? `<p>${esc(p.summary)}</p>` : "") + `</div>`).join("")
        : `<div class="tl-item">${empty("clipboard-list", "No accomplishments published yet", "Completed projects will appear here as a timeline.")}</div>`;
    icons();
}
listen(collection(db, "Projects"), (rows) => { projects = rows; drawProjects(); }, () => {
    $("#board-body").innerHTML = failed("projects"); $("#acc-tl").innerHTML = `<div class="tl-item">${failed("accomplishments")}</div>`;
    ["upcoming", "ongoing", "completed"].forEach((k) => { const c = $(`#col-${k}`); if (c) c.innerHTML = `<p class="mini">Couldn't load projects</p>`; });
    icons();
});

/* ---------- SK organizational structure (About) ----------
   Reads the SK officials straight from the Users collection, decided by the "role" field:
   admin, treasurer and secretary are SK members; residents are never queried. Adding, editing or disabling an SK account
   in User Management redraws this chart live for every visitor.
   Tiers: 1 SK Chairperson (top) → 2 Treasurer + Secretary (middle) → 3 Kagawads / councilors and any other admin seat. */
const SK_ROLES = ["admin", "treasurer", "secretary"];
let council = [];
const safePhoto = (u) => (typeof u === "string" && (/^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(u) || /^https:\/\/[^\s'"()<>]+$/.test(u)) ? u : "");
const initialsOf = (s) => String(s || "").trim().split(/\s+/).slice(0, 2).map((w) => w.charAt(0)).join("").toUpperCase() || "SK";
const tierOf = (t) => (/chair/i.test(t) ? 0 : /treasurer|secretary/i.test(t) ? 1 : 2);
const seatOrder = (m) => (/treasurer/i.test(m.title) ? 0 : /secretary/i.test(m.title) ? 1 : /kagawad/i.test(m.title) ? 0 : 1);
const byName = (a, b) => String(a.name).localeCompare(String(b.name), "en", { sensitivity: "base" });
const TIER_LABEL = ["SK Chairperson", "SK Treasurer and Secretary", "SK Kagawads (councilors)"];
/* Splits a long tier into evenly sized rows (at most `max` per row) so the chart stays tidy as the council grows. */
const rowsOf = (list, max) => { const n = Math.ceil(list.length / max), per = Math.ceil(list.length / n), out = []; for (let i = 0; i < list.length; i += per) out.push(list.slice(i, i + per)); return out; };
function orgNode(m) {
    const u = safePhoto(m.photoURL);
    const pic = u ? `<img src="${esc(u)}" alt="Photo of ${esc(m.name)}" loading="lazy" decoding="async">` : `<span class="ini" aria-hidden="true">${esc(initialsOf(m.name))}</span>`;
    return `<li class="org-node"><div class="org-card"><div class="org-ph">${pic}</div><div><b class="org-name">${esc(m.name)}</b><span class="org-role">${esc(m.title || "SK Member")}</span></div></div></li>`;
}
function drawCouncil() {
    const box = $("#sk-tree"); if (!box) return;
    const list = council.filter((m) => m && m.name && (m.status || "Active") !== "Disabled");
    const cnt = $("#sk-count"); if (cnt) cnt.textContent = list.length ? `${list.length} member${list.length === 1 ? "" : "s"}` : "No members yet";
    if (!list.length) { box.innerHTML = empty("users", "The council has not been published yet", "SK officials will appear here once they are added by the administrators."); icons(); return; }
    const tiers = [[], [], []];
    list.forEach((m) => tiers[tierOf(m.title)].push(m));
    tiers.forEach((g) => g.sort((a, b) => seatOrder(a) - seatOrder(b) || byName(a, b)));
    let html = "", shown = 0;
    tiers.forEach((g, t) => {
        if (!g.length) return;
        const below = tiers.slice(t + 1).some((x) => x.length);
        rowsOf(g, t === 2 ? 7 : 4).forEach((row) => {
            /* "pair" = exactly two officers side by side (Treasurer + Secretary): they branch off a centre spine that continues down to the councilors */
            const pair = t === 1 && row.length === 2;
            html += `<ul class="org-tier t${t}${shown++ ? " up" : ""}${pair ? " pair" : ""}${pair && below ? " cont" : ""}" role="list" aria-label="${TIER_LABEL[t]}">${row.map(orgNode).join("")}</ul>`;
        });
    });
    box.innerHTML = html;
    icons();
}
/* Treasurer and Secretary come from the role itself; an admin account is placed by its title (Chairperson or Kagawad). */
const toMember = (u) => ({ id: u.id, name: u.name, status: u.status, photoURL: u.photoURL,
    title: u.role === "treasurer" ? "SK Treasurer" : u.role === "secretary" ? "SK Secretary" : (u.title || "SK Member") });
listen(query(collection(db, "Users"), where("role", "in", SK_ROLES)), (rows) => { council = rows.map(toMember); drawCouncil(); }, (err) => {
    $("#sk-tree").innerHTML = err && err.code === "permission-denied"
        ? empty("lock", "The council chart is not available yet", "The SK has not opened the organizational structure for public viewing.")
        : failed("the organizational structure");
    const cnt = $("#sk-count"); if (cnt) cnt.textContent = "Unavailable";
    icons();
});

/* ---------- Budget ---------- */
listen(collection(db, "Budget"), (rows) => {
    const fund = rows.reduce((s, r) => s + (+r.allocated || 0), 0), used = rows.reduce((s, r) => s + (+r.utilized || 0), 0);
    const set = (id, v, sub) => { const b = $("#" + id), s = $("#" + id + "-sub"); if (b) b.textContent = v; if (s) s.textContent = sub; };
    if (!rows.length) {
        ["bud-total", "bud-used", "bud-bal"].forEach((id) => set(id, "\u2014", "Awaiting publication"));
        $("#budget-chart").innerHTML = empty("wallet", "No budget records yet", "There are currently no published budget records.");
    } else {
        const p = fund ? (used / fund) * 100 : 0;
        set("bud-total", peso(fund), "Approved allocation"); set("bud-used", peso(used), p.toFixed(1) + "% of total budget"); set("bud-bal", peso(fund - used), (fund ? 100 - p : 0).toFixed(1) + "% remaining");
        $("#budget-chart").innerHTML = `<div style="display:grid;gap:16px;margin-top:6px">` + rows.slice().sort((a, b) => (+b.allocated || 0) - (+a.allocated || 0)).map((r) => {
            const pct = r.allocated > 0 ? (r.utilized / r.allocated) * 100 : 0;
            return `<div><div style="display:flex;justify-content:space-between;gap:12px;flex-wrap:wrap;font-weight:600;margin-bottom:6px"><span>${esc(r.name)}</span><span style="color:var(--muted);font-weight:500">${esc(peso(r.utilized))} / ${esc(peso(r.allocated))} \u00B7 ${pct.toFixed(0)}%</span></div>${bar(pct)}</div>`;
        }).join("") + `</div>`;
    }
    icons();
}, (err) => {
    const closed = err.code === "permission-denied";
    $("#budget-chart").innerHTML = closed ? empty("lock", "Budget details are not public", "The SK has not released budget figures for public viewing.") : failed("budget records");
    icons();
});

/* ---------- Announcements (Published only) ---------- */
listen(query(collection(db, "Announcements"), where("visibility", "==", "Published")), (rows) => {
    const list = rows.sort((a, b) => String(b.date || "").localeCompare(String(a.date || ""))).slice(0, 8);
    $("#ann-feed").innerHTML = list.length ? list.map((a) =>
        `<div class="post"><span class="pi"><i data-lucide="bell"></i></span><div><b>${esc(a.title)}</b>` +
        `<div style="color:var(--muted);font-size:.8rem;margin:2px 0 4px">${esc(date(a.date))}</div>` +
        (a.body ? `<p style="color:var(--muted);font-size:.92rem;white-space:pre-line">${esc(a.body)}</p>` : "") + `</div></div>`).join("")
        : `<div class="post"><span class="pi"><i data-lucide="bell-off"></i></span><div><b>No announcements available</b><p style="color:var(--muted);font-size:.9rem">There are currently no published announcements. Please check again later.</p></div></div>`;
    icons();
}, () => { $("#ann-feed").innerHTML = `<div class="post"><span class="pi"><i data-lucide="cloud-off"></i></span><div><b>Couldn't load announcements</b><p style="color:var(--muted);font-size:.9rem">Please refresh the page.</p></div></div>`; icons(); });

/* ---------- Documents (Public only) with search + type filter ---------- */
let docs = [], docType = "all", docQ = "";
const TYPE_OF = { plans: "Plan", financial: "Financial", reports: "Report" };
const FILE_ICON = { Financial: "file-spreadsheet", Plan: "clipboard-list", Resolution: "scroll-text", Report: "file-text", Draft: "file-pen" };
function drawDocs() {
    const list = docs.filter((d) => (docType === "all" || d.type === TYPE_OF[docType]) && (!docQ || [d.title, d.type, d.reference].join(" ").toLowerCase().includes(docQ)))
        .sort((a, b) => String(b.filed || "").localeCompare(String(a.filed || "")));
    $("#docs-list").innerHTML = list.length ? list.map((d) =>
        `<div class="file"><span class="fi"><i data-lucide="${FILE_ICON[d.type] || "file-text"}"></i></span>` +
        `<div><b>${esc(d.title)}</b><small style="color:var(--muted)">${esc(d.type || "Document")}${d.reference ? " \u00B7 " + esc(d.reference) : ""}${d.filed ? " \u00B7 " + esc(date(d.filed)) : ""}</small></div>` +
        (d.link && /^https?:\/\//i.test(d.link) ? `<a href="${esc(d.link)}" target="_blank" rel="noopener" style="color:var(--primary);font-weight:700">View file</a>` : `<small style="color:var(--muted)">No file</small>`) + `</div>`).join("")
        : `<div class="file" style="border:0"><div class="empty" style="grid-column:1/-1;margin:0;width:100%"><i data-lucide="file-text"></i><h4>${docs.length ? "No matching documents" : "No documents available"}</h4><p>${docs.length ? "Try a different search or filter." : "There are currently no documents available for public viewing."}</p></div></div>`;
    icons();
}
listen(query(collection(db, "Documents"), where("visibility", "==", "Public")), (rows) => { docs = rows; drawDocs(); },
    () => { $("#docs-list").innerHTML = `<div class="file" style="border:0">${failed("documents")}</div>`; icons(); });
$("#doc-search").addEventListener("input", (e) => { docQ = e.target.value.toLowerCase().trim(); drawDocs(); });
$("#doc-filters").addEventListener("click", (e) => { const b = e.target.closest("button"); if (b) { docType = b.dataset.s; drawDocs(); } });

/* ---------- Contact details + feedback switch (Settings/portal) ---------- */
const form = $("#feedback-form");
getDoc(doc(db, "Settings", "portal")).then((snap) => {
    const s = snap.exists() ? snap.data() : {};
    $$("[data-ct]").forEach((el) => { const v = s[el.dataset.ct]; if (v) el.textContent = v; });
    if (s.acceptFeedback === false) {
        $$("input,select,textarea,button", form).forEach((el) => (el.disabled = true));
        const note = document.createElement("p");
        note.className = "status"; note.setAttribute("role", "status");
        note.innerHTML = `<i data-lucide="info"></i><span>Feedback is not being accepted right now. Please check back later.</span>`;
        form.appendChild(note); icons();
    }
}).catch(() => { /* contact details simply stay on their placeholders */ });

/* ---------- Feedback form → Feedback collection + an alert in Notifications for the SK admins ---------- */
const COOLDOWN_MS = 30000;
const clip = (s, n) => String(s == null ? "" : s).trim().slice(0, n);
/* Matches the Notifications rules: visitors may only create an admin alert with by == "website";
   a signed-in user must use their own email in "by". */
async function alertAdmins({ name, category, subject }) {
    const who = clip(name, 60) || "A website visitor", what = clip(category, 30).toLowerCase() || "feedback";
    const me = auth.currentUser && auth.currentUser.email ? auth.currentUser.email.toLowerCase() : "";
    return addDoc(collection(db, "Notifications"), {
        to: null, role: "admin", icon: "message-square", type: "submission", href: "feedback-management.html",
        text: clip(`New ${what} from ${who}: ${clip(subject, 120) || "(no subject)"}`, 300),
        at: new Date().toISOString(), by: me || "website"
    });
}
form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const val = (id) => form.querySelector("#" + id).value.trim();
    const v = { name: val("name"), email: val("email"), category: val("category"), subject: val("subject"), message: val("message") };
    const fail = (t) => Swal.fire({ icon: "error", title: "Check your entries", text: t, confirmButtonColor: "#225808", heightAuto: false });
    if (!v.category) return fail("Please select a feedback category.");
    if (!v.subject) return fail("Please enter a subject.");
    if (v.subject.length > 150) return fail("The subject is too long (150 characters maximum).");
    if (!v.message) return fail("Please write your message.");
    if (v.message.length > 2000) return fail("Your message is too long (2,000 characters maximum).");
    if (v.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v.email)) return fail("That email address doesn't look right.");
    let last = 0; try { last = +localStorage.getItem("sk_fb_last") || 0; } catch { /* storage blocked */ }
    if (Date.now() - last < COOLDOWN_MS) return fail("Please wait a few seconds before sending another message.");

    const btn = form.querySelector('button[type="submit"]'), html = btn.innerHTML;
    btn.disabled = true; btn.textContent = "Sending\u2026";
    try {
        const data = { sender: (v.name || "Anonymous").slice(0, 80), category: v.category, subject: v.subject, message: v.message, status: "Pending", type: "Website feedback", source: "website", createdAt: serverTimestamp() };
        if (v.email) data.email = v.email.slice(0, 120);
        await addDoc(collection(db, "Feedback"), data);
        try { await alertAdmins({ name: v.name, category: v.category, subject: v.subject }); } catch (e) { console.warn("[feedback] saved, but the admin alert failed:", e && e.code || e); }
        try { localStorage.setItem("sk_fb_last", String(Date.now())); } catch { /* ignore */ }
        form.reset();
        Swal.fire({ icon: "success", title: "Thank you!", text: "Your feedback was received. The SK council will review it.", confirmButtonColor: "#225808", heightAuto: false });
    } catch (err) {
        const denied = err.code === "permission-denied";
        Swal.fire({ icon: "error", title: "Couldn't send your feedback", confirmButtonColor: "#225808", heightAuto: false,
            text: denied ? "Feedback can't be submitted right now. Please try again later." : "Something went wrong. Check your connection and try again." });
    } finally {
        btn.disabled = false; btn.innerHTML = html; icons();
    }
});