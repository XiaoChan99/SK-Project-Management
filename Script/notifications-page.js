/* SK Project Monitor – Notifications page (Script/notifications-page.js)
   Reads the Notifications collection directly and shows each signed-in person ONLY their own:
     • notices sent to their email            where to == <my email>
     • notices for their role                 where role == admin | treasurer | secretary | resident
   (these are exactly the two things the Firestore rules let a person read, so one role can never see another's notices)
   Read / removed marks are kept per person in NotificationState/<email> (fields pageRead and pageHidden).
   Load on every role's notifications.html:  <script type="module" src="../Script/notifications-page.js"></script>
   The page needs <div id="nf-app"></div>. */
import { auth, db } from "./firebase-config.js";
import { collection, query, where, onSnapshot, doc, setDoc } from "https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js";

const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));
const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const icons = () => window.lucide && window.lucide.createIcons();
const safeHref = (h) => (typeof h === "string" && /^[A-Za-z0-9_\-./]+(\.html)?(#[A-Za-z0-9_-]+)?$/.test(h) && !/^(https?:|javascript:|\/\/)/i.test(h) ? h : "");
const safeIcon = (i) => (/^[a-z0-9-]{2,40}$/.test(i || "") ? i : "bell");
const TYPES = { general: "General", announcement: "Announcement", submission: "Submission", account: "Account", event: "Event", program: "Program", vote: "Vote" };
const TONE = { announcement: "info", submission: "warn", account: "ok", event: "info", program: "info", vote: "plain", general: "plain" };
const toMs = (a) => {                                  // "at" may be an ISO string, a number, a Date or a Firestore Timestamp
  if (!a) return 0;
  if (a.toMillis) return a.toMillis();
  if (a.seconds) return a.seconds * 1000;
  if (typeof a === "number") return a;
  const t = Date.parse(a); return isNaN(t) ? 0 : t;
};
const ago = (ms) => {
  if (!ms) return "";
  const s = Math.max(0, (Date.now() - ms) / 1000);
  if (s < 60) return "Just now";
  if (s < 3600) return Math.floor(s / 60) + " min ago";
  if (s < 86400) return Math.floor(s / 3600) + " hr ago";
  if (s < 7 * 86400) return Math.floor(s / 86400) + " day" + (s >= 2 * 86400 ? "s" : "") + " ago";
  return new Date(ms).toLocaleDateString("en-PH", { month: "short", day: "numeric", year: "numeric" });
};

if (!document.getElementById("nf-style")) {
  const st = document.createElement("style"); st.id = "nf-style";
  st.textContent = `
.nf-tools{display:flex;gap:10px;align-items:center;flex-wrap:wrap}
.nf-tools select{padding:8px 12px;border:1px solid #cfe0c8;border-radius:10px;background:#fff;font:inherit;font-size:.88rem}
.nf-list{list-style:none;margin:0;padding:0}
.nf-item{display:flex;align-items:flex-start;gap:12px;padding:14px 18px;border-top:1px solid #e3ecd9}
.nf-item:first-child{border-top:0}
.nf-item.unread{background:#f4faea}
.nf-ic{flex:none;width:38px;height:38px;border-radius:12px;background:#e4efe0;color:#225808;display:grid;place-items:center}
.nf-ic svg{width:18px;height:18px}
.nf-main{flex:1;min-width:0;color:inherit;text-decoration:none;display:block}
.nf-main b{display:block;font-weight:600;line-height:1.4;word-break:break-word}
.nf-item:not(.unread) .nf-main b{font-weight:500}
.nf-meta{display:flex;gap:8px;align-items:center;margin-top:5px;font-size:.78rem;color:#56664a;flex-wrap:wrap}
.nf-dot{width:9px;height:9px;border-radius:50%;background:#225808;flex:none;margin-top:6px}
.nf-act{display:flex;gap:4px;flex:none}
.nf-empty{padding:34px 18px;text-align:center;color:#56664a}
.nf-empty svg{width:34px;height:34px;opacity:.5;margin-bottom:6px}
.nf-foot{display:flex;justify-content:space-between;padding:12px 18px;border-top:1px solid #e3ecd9;font-size:.82rem;color:#56664a}`;
  document.head.appendChild(st);
}

(async function start() {
  const mount = document.getElementById("nf-app");
  if (!mount) return;
  if (!window.SKAuth) { mount.innerHTML = `<p class="nf-empty">Script/session.js did not load, so your account could not be identified.</p>`; return; }
  const role = await SKAuth.ready;
  if (!role) return;
  await auth.authStateReady();
  const user = auth.currentUser;
  if (!user) return;
  const email = (user.email || "").toLowerCase();
  const TITLE = { admin: "Admin notifications", treasurer: "Treasurer notifications", secretary: "Secretary notifications", resident: "My notifications" };

  mount.innerHTML = `
    <section class="page-banner"><div><span class="tag"><i data-lucide="bell"></i> UPDATES</span><h1>${esc(TITLE[role] || "Notifications")}</h1>
      <p>Alerts for your account and your role only. Newest first.</p></div></section>
    <section class="panel">
      <div class="panel-head"><h2><i data-lucide="inbox"></i> Inbox <span id="nf-count" class="badge plain" style="margin-left:8px">0</span></h2>
        <div class="nf-tools"><select id="nf-filter" aria-label="Filter notifications"></select>
          <button type="button" class="btn ghost" id="nf-readall"><i data-lucide="check-check"></i> Mark all as read</button></div></div>
      <ul class="nf-list" id="nf-list"><li class="nf-empty">Loading notifications…</li></ul>
      <div class="nf-foot"><span id="nf-foot-l"></span><span id="nf-foot-r"></span></div>
    </section>`;
  icons();

  /* ---------- live data: only what the rules allow this person to read ---------- */
  const src = { mine: new Map(), role: new Map(), fb: new Map() };
  let marks = { pageRead: {}, pageHidden: {} }, loaded = { mine: false, role: false, fb: role !== "admin" }, failed = "";
  const col = collection(db, "Notifications");
  const listen = (key, qy) => onSnapshot(qy, (snap) => {
    src[key] = new Map(snap.docs.map((d) => [d.id, d.data()])); loaded[key] = true; draw();
  }, (err) => { loaded[key] = true; failed = err && err.code === "permission-denied" ? "Your account isn't allowed to read these notifications (check the Firestore rules)." : "Couldn't load notifications. Check your connection and refresh."; console.warn("[notifications]", key, err && err.code || err); draw(); });
  listen("mine", query(col, where("to", "==", email)));
  listen("role", query(col, where("role", "==", role)));
  /* Admin only: the Feedback collection itself (the website form and the resident portal both save there). Each message shows as a notice. */
  if (role === "admin") onSnapshot(collection(db, "Feedback"), (snap) => { src.fb = new Map(snap.docs.map((d) => [d.id, d.data()])); loaded.fb = true; draw(); },
    (err) => { loaded.fb = true; console.warn("[notifications] Feedback:", err && err.code || err); draw(); });
  onSnapshot(doc(db, "NotificationState", email), (s) => { const d = s.exists() ? s.data() : {}; marks = { pageRead: d.pageRead || {}, pageHidden: d.pageHidden || {} }; draw(); }, () => {});

  const saveMarks = (patch) => setDoc(doc(db, "NotificationState", email), patch, { merge: true }).catch((e) => console.warn("[notifications] could not save:", e && e.code || e));
  const all = () => {
    const m = new Map([...src.role, ...src.mine]);
    const base = Array.from(m, ([id, d]) => ({ id, ...d, ms: toMs(d.at) }));
    /* Feedback documents become notices unless a Notifications alert for the same message already exists */
    const fromFeedback = [];
    src.fb.forEach((f, id) => {
      const ms = toMs(f.createdAt), subj = String(f.subject || "").toLowerCase();
      if (base.some((n) => n.type === "submission" && n.text && subj && String(n.text).toLowerCase().includes(subj) && Math.abs(n.ms - ms) < 10 * 60 * 1000)) return;
      const who = String(f.sender || "").trim() || "A website visitor", what = String(f.category || "feedback").toLowerCase();
      fromFeedback.push({ id: "fb:" + id, icon: "message-square", type: "submission", href: "feedback-management.html", ms,
        text: `New ${what} from ${who}: ${String(f.subject || "(no subject)").slice(0, 120)}${f.status && f.status !== "Pending" ? " (" + f.status + ")" : ""}` });
    });
    return base.concat(fromFeedback).filter((n) => !marks.pageHidden[n.id]).sort((a, b) => b.ms - a.ms).slice(0, 150);
  };

  /* ---------- draw ---------- */
  const sel = $("#nf-filter"), list = $("#nf-list");
  let filter = "all";
  function draw() {
    const rows = all(), unread = rows.filter((n) => !marks.pageRead[n.id]);
    /* the header bell and sidebar counters are owned by Script/notifications.js, which counts exactly the same notices */
    const types = [...new Set(rows.map((n) => n.type || "general"))];
    sel.innerHTML = `<option value="all">All (${rows.length})</option><option value="unread">Unread (${unread.length})</option>` + types.map((t) => `<option value="${esc(t)}">${esc(TYPES[t] || t)}</option>`).join("");
    if (![...sel.options].some((o) => o.value === filter)) filter = "all";
    sel.value = filter;
    const shown = rows.filter((n) => filter === "all" || (filter === "unread" ? !marks.pageRead[n.id] : (n.type || "general") === filter));
    $("#nf-count").textContent = unread.length + " unread";
    $("#nf-readall").disabled = !unread.length;
    if (!loaded.mine || !loaded.role || !loaded.fb) list.innerHTML = `<li class="nf-empty">Loading notifications…</li>`;
    else if (failed && !rows.length) list.innerHTML = `<li class="nf-empty"><i data-lucide="cloud-off"></i><div>${esc(failed)}</div></li>`;
    else list.innerHTML = shown.length ? shown.map((n) => {
      const isNew = !marks.pageRead[n.id], href = safeHref(n.href), t = n.type || "general";
      const body = `<b>${esc(n.text)}</b><span class="nf-meta"><span class="badge ${TONE[t] || "plain"}">${esc(TYPES[t] || t)}</span><span title="${n.ms ? esc(new Date(n.ms).toLocaleString("en-PH")) : ""}">${esc(ago(n.ms))}</span></span>`;
      return `<li class="nf-item${isNew ? " unread" : ""}" data-id="${esc(n.id)}"><span class="nf-ic"><i data-lucide="${safeIcon(n.icon)}"></i></span>` +
        (href ? `<a class="nf-main" href="${esc(href)}" data-open>${body}</a>` : `<span class="nf-main">${body}</span>`) +
        `<span class="nf-act">${isNew ? `<button type="button" class="icon-act" data-read title="Mark as read" aria-label="Mark as read"><i data-lucide="check"></i></button>` : ""}<button type="button" class="icon-act danger" data-hide title="Remove from my list" aria-label="Remove from my list"><i data-lucide="x"></i></button></span></li>`;
    }).join("") : `<li class="nf-empty"><i data-lucide="bell-off"></i><div>${filter === "all" ? "You have no notifications yet." : "Nothing matches this filter."}</div></li>`;
    $("#nf-foot-l").textContent = loaded.mine && loaded.role && loaded.fb ? `Showing ${shown.length} of ${rows.length}` : "";
    $("#nf-foot-r").textContent = role === "resident" ? "Sent to you and to all residents" : role === "admin" ? "Sent to you, to the admin role, and website feedback" : `Sent to you and to the ${role} role`;
    icons();
  }

  /* ---------- actions ---------- */
  sel.addEventListener("change", () => { filter = sel.value; draw(); });
  $("#nf-readall").addEventListener("click", () => {
    const patch = {}; all().forEach((n) => { if (!marks.pageRead[n.id]) patch[n.id] = true; });
    marks.pageRead = Object.assign({}, marks.pageRead, patch); draw(); saveMarks({ pageRead: patch });
  });
  list.addEventListener("click", async (e) => {
    const li = e.target.closest(".nf-item"); if (!li) return;
    const id = li.dataset.id;
    if (e.target.closest("[data-read]")) { marks.pageRead[id] = true; draw(); saveMarks({ pageRead: { [id]: true } }); return; }
    if (e.target.closest("[data-hide]")) {
      let ok = true;
      if (window.Swal) { const r = await Swal.fire({ icon: "question", title: "Remove this notification?", text: "It will disappear from your list only.", showCancelButton: true, confirmButtonText: "Remove", confirmButtonColor: "#225808", heightAuto: false }); ok = r.isConfirmed; }
      if (ok) { marks.pageHidden[id] = true; draw(); saveMarks({ pageHidden: { [id]: true } }); }
      return;
    }
    const a = e.target.closest("[data-open]");
    if (a) { e.preventDefault(); marks.pageRead[id] = true; await Promise.race([saveMarks({ pageRead: { [id]: true } }), new Promise((r) => setTimeout(r, 1500))]); location.href = a.getAttribute("href"); }
  });
})();