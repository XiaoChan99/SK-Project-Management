/* SK Project Monitor – notifications layer (Script/notifications.js)  ->  window.SKNotify
   Everything lives in Firestore:
     Notifications/<id>          { to, role, icon, text, href, type, at, by }       (create-only, as your rules require)
     NotificationState/<email>   { pageRead:{id:true}, pageHidden:{id:true} }       (each person's own read / removed marks)
   A person sees only: notices sent to their email (to == email) and notices for their role (role == admin|treasurer|secretary|resident).
   Public API (the same names admin-core.js, resident.js, secretary.js, treasurer.js and activity-notifier.js already call):
     push(target, item) · broadcast(role, item) · ADMIN · list(email, role) · unread(email, role) · markRead(email, id, bool)
     markAll(email, role) · remove(email, id) · clear(email, role) · ago(at) · onChange(fn) · cloudReady(fn) · importLegacy(email, rows) · bindHeader()
   item = { key?, icon, type, href, text } – a key makes the notice send only once. */
(function () {
  "use strict";
  const BASE = document.currentScript ? document.currentScript.src.replace(/[^/]*$/, "") : new URL("../Script/", location.href).href;
  const FS = "https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js";
  const ADMIN = "@admin";
  const lc = (s) => String(s == null ? "" : s).trim().toLowerCase();
  const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const warn = (e) => console.warn("[SKNotify]", (e && e.code) || e);
  const toMs = (a) => { if (!a) return 0; if (a.toMillis) return a.toMillis(); if (a.seconds) return a.seconds * 1000; if (typeof a === "number") return a; const t = Date.parse(a); return isNaN(t) ? 0 : t; };
  const safeHref = (h) => (typeof h === "string" && /^[A-Za-z0-9_\-./]+(\.html)?(#[A-Za-z0-9_-]+)?$/.test(h) && !/^(https?:|javascript:|\/\/)/i.test(h) ? h : "");
  const safeIcon = (i) => (/^[a-z0-9-]{2,40}$/.test(i || "") ? i : "bell");

  const N = {}; let ctx = null; const readyQ = [], subs = [];
  const store = { mine: new Map(), role: new Map(), fb: new Map(), read: {}, hidden: {} };
  let unsubs = [], bound = false;

  /* ---------- tiny helpers ---------- */
  N.ADMIN = ADMIN;
  N.ago = (at) => {
    const ms = toMs(at); if (!ms) return "";
    const s = Math.max(0, (Date.now() - ms) / 1000);
    if (s < 60) return "Just now";
    if (s < 3600) return Math.floor(s / 60) + " min ago";
    if (s < 86400) return Math.floor(s / 3600) + " hr ago";
    if (s < 7 * 86400) { const d = Math.floor(s / 86400); return d + " day" + (d > 1 ? "s" : "") + " ago"; }
    return new Date(ms).toLocaleDateString("en-PH", { month: "short", day: "numeric", year: "numeric" });
  };
  N.cloudReady = (fn) => { if (ctx) { try { fn(ctx); } catch (e) { warn(e); } } else readyQ.push(fn); };
  N.onChange = (fn) => { subs.push(fn); return () => { const i = subs.indexOf(fn); if (i >= 0) subs.splice(i, 1); }; };
  const emit = () => { subs.slice().forEach((f) => { try { f(); } catch (e) { warn(e); } }); render(); };

  /* ---------- legacy notices that older versions kept in this browser ---------- */
  const lgKey = (e) => "sk-legacy-notifs:" + lc(e);
  const lgGet = (e) => { try { return JSON.parse(localStorage.getItem(lgKey(e)) || "[]"); } catch (x) { return []; } };
  const lgSet = (e, rows) => { try { localStorage.setItem(lgKey(e), JSON.stringify(rows.slice(0, 100))); } catch (x) { /* storage blocked */ } };
  N.importLegacy = (email, rows) => {
    if (!email || !Array.isArray(rows) || !rows.length) return;
    const cur = lgGet(email), ids = new Set(cur.map((r) => r.id));
    rows.forEach((r, i) => { const id = "L" + (r.id || i + "-" + toMs(r.at)); if (!ids.has(id)) cur.push({ id, icon: r.icon, text: r.text, href: r.href, type: r.type, at: toMs(r.at), read: !!r.read }); });
    lgSet(email, cur); emit();
  };

  /* ---------- reading ---------- */
  function items(email, role) {
    email = lc(email || (ctx && ctx.user.email)); role = role || (ctx && ctx.role) || "";
    const out = [], seen = new Set();
    const add = (id, d) => {
      if (seen.has(id) || store.hidden[id]) return;
      if (!(lc(d.to) === email || (d.role && d.role === role))) return;     // only my own notices and my role's notices
      seen.add(id);
      out.push({ id, to: d.to || null, role: d.role || null, icon: d.icon || "bell", text: d.text || "", href: d.href || "", type: d.type || "general", at: toMs(d.at), read: !!store.read[id] });
    };
    store.mine.forEach((d, id) => add(id, d)); store.role.forEach((d, id) => add(id, d));
    /* Admins: every message in the Feedback collection counts as a notice too (unless a Notifications alert for it already exists),
       so the bell, the sidebar counter and the Notifications page always agree. */
    if (role === "admin") store.fb.forEach((f, fid) => {
      const id = "fb:" + fid; if (store.hidden[id]) return;
      const ms = toMs(f.createdAt), subj = String(f.subject || "").toLowerCase();
      if (out.some((n) => n.type === "submission" && subj && String(n.text).toLowerCase().includes(subj) && Math.abs(n.at - ms) < 10 * 60 * 1000)) return;
      const who = String(f.sender || "").trim() || "A website visitor", what = String(f.category || "feedback").toLowerCase();
      out.push({ id, to: null, role: "admin", icon: "message-square", type: "submission", href: "feedback-management.html", at: ms, read: !!store.read[id],
        text: `New ${what} from ${who}: ${String(f.subject || "(no subject)").slice(0, 120)}${f.status && f.status !== "Pending" ? " (" + f.status + ")" : ""}` });
    });
    lgGet(email).forEach((r) => { if (!store.hidden[r.id]) out.push({ id: r.id, to: email, role: null, icon: r.icon || "bell", text: r.text || "", href: r.href || "", type: r.type || "general", at: toMs(r.at), read: !!r.read }); });
    return out.sort((a, b) => b.at - a.at);
  }
  N.list = (email, role) => items(email, role);
  N.unread = (email, role) => items(email, role).filter((n) => !n.read).length;

  /* ---------- read / removed marks ---------- */
  const saveMarks = (patch) => N.cloudReady(({ F, DB, user }) => F.setDoc(F.doc(DB, "NotificationState", lc(user.email)), patch, { merge: true }).catch(warn));
  const legacyEdit = (email, fn) => { const rows = lgGet(email); fn(rows); lgSet(email, rows); };
  N.markRead = (email, id, val) => {
    val = val !== false;
    if (String(id).charAt(0) === "L") legacyEdit(email, (rows) => rows.forEach((r) => { if (r.id === id) r.read = val; }));
    else { store.read[id] = val; saveMarks({ pageRead: { [id]: val } }); }
    emit();
  };
  N.markAll = (email, role) => {
    const patch = {}; items(email, role).forEach((n) => { if (!n.read) { patch[n.id] = true; store.read[n.id] = true; } });
    legacyEdit(email, (rows) => rows.forEach((r) => { r.read = true; }));
    if (Object.keys(patch).length) saveMarks({ pageRead: patch });
    emit();
  };
  N.remove = (email, id) => {
    if (String(id).charAt(0) === "L") legacyEdit(email, (rows) => { const i = rows.findIndex((r) => r.id === id); if (i >= 0) rows.splice(i, 1); });
    else { store.hidden[id] = true; saveMarks({ pageHidden: { [id]: true } }); }
    emit();
  };
  N.clear = (email, role) => {
    const patch = {}; items(email, role).forEach((n) => { if (n.id.charAt(0) !== "L") { patch[n.id] = true; store.hidden[n.id] = true; } });
    lgSet(email, []);
    if (Object.keys(patch).length) saveMarks({ pageHidden: patch });
    emit();
  };

  /* ---------- sending ---------- */
  const SENT = "sk-notify-sent"; const inflight = new Set();
  const sentGet = () => { try { return JSON.parse(localStorage.getItem(SENT) || "{}"); } catch (e) { return {}; } };
  const sentAdd = (id) => { try { const m = sentGet(), cut = Date.now() - 30 * 86400000; Object.keys(m).forEach((k) => { if (m[k] < cut) delete m[k]; }); m[id] = Date.now(); localStorage.setItem(SENT, JSON.stringify(m)); } catch (e) { /* ignore */ } };
  function send(scope, to, role, item) {
    if (!item || !item.text) return;
    N.cloudReady(({ F, DB, user }) => {
      const body = { to, role, icon: safeIcon(item.icon), text: String(item.text).slice(0, 400), href: item.href || "", type: item.type || "general", at: new Date().toISOString(), by: lc(user.email) };
      if (!item.key) return F.addDoc(F.collection(DB, "Notifications"), body).catch(warn);
      const id = ("k_" + scope + "__" + item.key).replace(/[^A-Za-z0-9_@.-]/g, "_").slice(0, 180);   // same key = same document = sent only once
      if (inflight.has(id) || sentGet()[id]) return;
      inflight.add(id);
      return F.setDoc(F.doc(DB, "Notifications", id), body).then(() => sentAdd(id)).catch((e) => { if (e && e.code === "permission-denied") sentAdd(id); else warn(e); }).finally(() => inflight.delete(id));
    });
  }
  N.push = (target, item) => { if (!target) return; if (target === ADMIN) send("admin", null, "admin", item); else send(lc(target), lc(target), null, item); };
  N.broadcast = (role, item) => { if (role) send(role, null, role, item); };

  /* ---------- header bell, dropdown list and sidebar counters ---------- */
  const LISTS = { admin: "adm-notif-list", treasurer: "tre-notif-list", secretary: "sec-notif-list", resident: "res-notif-list" };   // resident.js may draw its own list; ours only fills it when it is empty
  const BOXES = "#adm-notif-list,#tre-notif-list,#sec-notif-list,#res-notif-list";
  if (!document.getElementById("nfh-style")) {
    const st = document.createElement("style"); st.id = "nfh-style";
    st.textContent = `
#adm-notif-list,#tre-notif-list,#sec-notif-list{max-height:min(62vh,430px);overflow-y:auto}
.nfh-item{display:flex;gap:10px;align-items:flex-start;width:100%;margin:0;padding:11px 14px;border:0;border-top:1px solid #e3ecd9;border-radius:0;background:transparent;text-align:left;cursor:pointer;font:inherit;color:inherit;box-shadow:none}
.nfh-item:hover{background:#eef6e3}
.nfh-item.unread{background:#f4faea}
.nfh-ic{flex:none;width:32px;height:32px;border-radius:10px;background:#e4efe0;color:#225808;display:grid;place-items:center}
.nfh-ic svg{width:16px;height:16px}
.nfh-tx{min-width:0;flex:1}
.nfh-tx b{display:block;font-weight:500;font-size:.85rem;line-height:1.35;word-break:break-word}
.nfh-item.unread .nfh-tx b{font-weight:700}
.nfh-tx small{display:block;margin-top:3px;color:#56664a;font-size:.73rem}
.nfh-dot{flex:none;width:8px;height:8px;border-radius:50%;background:#225808;margin-top:6px}
.nfh-empty{padding:20px 14px;text-align:center;color:#56664a;font-size:.86rem}
.nfh-all{display:block;width:100%;padding:10px 14px;border:0;border-top:1px solid #e3ecd9;background:transparent;color:#225808;font:inherit;font-size:.82rem;font-weight:600;cursor:pointer;text-align:center}
.nfh-all:hover{background:#eef6e3}`;
    document.head.appendChild(st);
  }
  let lastLabel = "0", watched = new WeakSet();
  const paintCounters = (label) => {
    lastLabel = label;
    document.querySelectorAll("[data-unread]").forEach((el) => {
      if (el.textContent !== label) el.textContent = label;
      el.removeAttribute("hidden"); el.title = label + " unread";
      if (!watched.has(el)) {                       // if some other script writes a different number into the counter, put ours back
        watched.add(el);
        new MutationObserver(() => { if (el.textContent !== lastLabel) el.textContent = lastLabel; }).observe(el, { childList: true, characterData: true, subtree: true });
      }
    });
  };
  let lastLog = "";
  function render() {
    if (!bound) return;
    const rows = ctx ? items() : [], un = rows.filter((n) => !n.read).length;
    paintCounters(un > 99 ? "99+" : String(un));
    const sig = un + "/" + rows.length; if (ctx && sig !== lastLog) { lastLog = sig; console.info(`[SKNotify] ${ctx.role}: ${un} unread of ${rows.length} notices`); }
    const box = ctx && document.getElementById(LISTS[ctx.role]);
    if (!box) return;
    if (ctx.role === "resident" && box.innerHTML.trim()) return;   // resident.js already drew it
    box.innerHTML = rows.length
      ? rows.slice(0, 6).map((n) => `<button type="button" class="nfh-item ${n.read ? "" : "unread"}" data-nid="${esc(n.id)}" data-href="${esc(safeHref(n.href))}"><span class="nfh-ic"><i data-lucide="${safeIcon(n.icon)}"></i></span><span class="nfh-tx"><b>${esc(n.text)}</b><small>${esc(N.ago(n.at))}</small></span>${n.read ? "" : '<span class="nfh-dot"></span>'}</button>`).join("") +
        (un ? `<button type="button" class="nfh-all" data-readall>Mark all as read</button>` : "")
      : `<div class="nfh-empty">You're all caught up.</div>`;
    if (window.lucide) window.lucide.createIcons();
  }
  N.debug = () => ({ role: ctx && ctx.role, email: ctx && ctx.user.email, total: ctx ? items().length : 0, unread: ctx ? N.unread() : 0, readMarks: Object.keys(store.read).length, hidden: Object.keys(store.hidden).length });
  N.bindHeader = () => {
    bound = true;
    document.querySelectorAll(BOXES).forEach((b) => {
      if (b.__nfBound) return; b.__nfBound = true;
      b.addEventListener("click", (e) => {
        if (e.target.closest("[data-readall]")) { N.markAll(ctx && ctx.user.email, ctx && ctx.role); return; }
        const it = e.target.closest("[data-nid]"); if (!it) return;
        N.markRead(ctx && ctx.user.email, it.dataset.nid, true);
        if (it.dataset.href) location.href = it.dataset.href;
      });
    });
    render();
  };

  /* ---------- connect to Firestore as the signed-in person ---------- */
  function teardown() { unsubs.forEach((u) => { try { u(); } catch (e) { /* ignore */ } }); unsubs = []; store.mine = new Map(); store.role = new Map(); store.fb = new Map(); store.read = {}; store.hidden = {}; }
  (async function init() {
    try {
      const [{ auth, db }, F] = await Promise.all([import(BASE + "firebase-config.js"), import(FS)]);
      auth.onAuthStateChanged(async (user) => {
        teardown();
        if (!user) { ctx = null; emit(); return; }
        let role = ""; try { role = (window.SKAuth && (await window.SKAuth.ready)) || ""; } catch (e) { /* no role yet */ }
        if (!role && window.SKAuth && SKAuth.role) role = SKAuth.role() || "";
        ctx = { F, DB: db, user, role };
        readyQ.splice(0).forEach((fn) => { try { fn(ctx); } catch (e) { warn(e); } });
        const email = lc(user.email), col = F.collection(db, "Notifications");
        const watch = (key, qy) => F.onSnapshot(qy, (s) => { store[key] = new Map(s.docs.map((d) => [d.id, d.data()])); emit(); }, warn);
        unsubs.push(watch("mine", F.query(col, F.where("to", "==", email))));
        if (role) unsubs.push(watch("role", F.query(col, F.where("role", "==", role))));
        if (role === "admin") unsubs.push(watch("fb", F.collection(db, "Feedback")));
        unsubs.push(F.onSnapshot(F.doc(db, "NotificationState", email), (s) => { const d = s.exists() ? s.data() : {}; store.read = d.pageRead || {}; store.hidden = d.pageHidden || {}; emit(); }, warn));
        emit();
      });
    } catch (e) { console.error("[SKNotify] could not start - check that Script/firebase-config.js exists:", e); }
  })();

  /* ---------- self-binding ----------
     Pages that load this file themselves (like notifications.html) never get a bindHeader() call from admin-core.js, and the header and
     sidebar are injected after this script runs. So watch for them for a few seconds and connect (or repair) the bell, the dropdown and
     the counters on our own. It is safe to do this on every page: bindHeader() can be called any number of times. */
  (function autoBind() {
    const SEL = "[data-unread]," + BOXES;
    const needsWork = () => {
      if (!document.querySelector(SEL)) return false;           // header/sidebar not on the page yet
      if (!bound) return true;
      const boxes = Array.from(document.querySelectorAll(BOXES));
      if (boxes.some((b) => !b.__nfBound || (ctx && !b.innerHTML.trim()))) return true;
      return Array.from(document.querySelectorAll("[data-unread]")).some((c) => c.textContent !== lastLabel);
    };
    let ticks = 0;
    const iv = setInterval(() => { if (needsWork()) N.bindHeader(); if (++ticks > 60) clearInterval(iv); }, 350);   // about 20 seconds
  })();

  window.SKNotify = N;
})();