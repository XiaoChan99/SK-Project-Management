/* SK Project Monitor – Notification layer (Firebase Firestore, with a local fallback)
   Shared by residents AND admins. Load AFTER session.js and BEFORE resident.js / admin-core.js (classic <script>, no type="module").

   Every transaction calls one of these:
     SKNotify.push(email, { text, icon, href, type, key })   notify one person (key = send-once tag)
     SKNotify.push(SKNotify.ADMIN, { ... })                  notify ALL admins/staff
     SKNotify.broadcast("resident", { ... })                 notify every resident (or "admin")
   Reading / managing (bell, dropdown, Notifications page):
     list, unread, markRead, markAll, remove, clear, onChange, bindHeader, ago

   Firestore layout
     Notifications/{id}        : { to: "<email>" | null, role: "admin" | "resident" | null, icon, text, href, type, at, by }
                                  to = one person; role = everyone with that role. Items are never edited (only created).
     NotificationState/{email} : { read: { <id>: true|false }, gone: { <id>: true } }     -> each person's own read/deleted marks

   Modes: "cloud" (signed in with Firebase), "local" (browser-only fallback if Firebase can't be reached),
   "pending" (waiting for Firebase sign-in to resolve; writes are queued, reads are empty for a moment). */
(function () {
  "use strict";
  const PFX = "sk_notifs:", BC = "sk_notifs_broadcast", ADMIN = "admin@skmonitor.ph";
  const COL = "Notifications", STATE = "NotificationState", FB = "10.14.1";
  const key = (e) => String(e || "").trim().toLowerCase();
  const read = (k, d) => { try { const v = JSON.parse(localStorage.getItem(k)); return v == null ? d : v; } catch (e) { return d; } };
  const write = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* storage full or blocked */ } };
  const uid = (p) => p + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  const safe = (id) => String(id).replace(/[^A-Za-z0-9_-]/g, "_");
  const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const MAX = 100;
  const sessionUser = () => { const s = window.SKAuth && SKAuth.current(); return s ? { email: key(s.email), role: SKAuth.role() } : null; };

  /* ---------- change events (same tab + other tabs/windows in local mode) ---------- */
  const subs = [];
  const emit = () => subs.forEach((f) => { try { f(); } catch (e) { /* ignore */ } });
  window.addEventListener("storage", (e) => { if (mode === "local" && e.key && (e.key.indexOf(PFX) === 0 || e.key === BC)) emit(); });

  /* =====================================================================
     LOCAL MODE (localStorage) – used only when Firebase is unavailable
     ===================================================================== */
  const box = (email) => { const b = read(PFX + key(email), null) || {}; b.items = b.items || []; b.bcRead = b.bcRead || {}; b.bcGone = b.bcGone || {}; return b; };
  const lsave = (email, b) => { b.items = b.items.slice(0, MAX); write(PFX + key(email), b); emit(); };
  const L = {
    push(email, n) {
      const b = box(email);
      if (n.key && b.items.some((x) => x.key === n.key)) return null;
      const item = { id: uid("n"), icon: n.icon || "bell", text: String(n.text), href: n.href || "", type: n.type || "general", at: n.at || new Date().toISOString(), read: false };
      if (n.key) item.key = n.key;
      b.items.unshift(item); lsave(email, b); return item;
    },
    broadcast(role, n) {
      const all = read(BC, []);
      if (n.key && all.some((x) => x.key === n.key)) return null;
      const item = { id: uid("b"), role, icon: n.icon || "megaphone", text: String(n.text), href: n.href || "", type: n.type || "announcement", at: n.at || new Date().toISOString() };
      if (n.key) item.key = n.key;
      all.unshift(item); write(BC, all.slice(0, MAX)); emit(); return item;
    },
    list(email, role) {
      const b = box(email);
      const bc = read(BC, []).filter((x) => x.role === role && !b.bcGone[x.id]).map((x) => Object.assign({}, x, { read: !!b.bcRead[x.id], broadcast: true }));
      return b.items.concat(bc).sort((a, c) => (a.at < c.at ? 1 : -1));
    },
    markRead(email, id, v) {
      const b = box(email);
      if (id[0] === "b") { if (v) b.bcRead[id] = true; else delete b.bcRead[id]; }
      else { const n = b.items.find((x) => x.id === id); if (n) n.read = v; }
      lsave(email, b);
    },
    markAll(email, role) { const b = box(email); b.items.forEach((n) => (n.read = true)); read(BC, []).filter((x) => x.role === role).forEach((x) => (b.bcRead[x.id] = true)); lsave(email, b); },
    remove(email, id) { const b = box(email); if (id[0] === "b") b.bcGone[id] = true; else b.items = b.items.filter((x) => x.id !== id); lsave(email, b); },
    clear(email, role) { const b = box(email); b.items = []; read(BC, []).filter((x) => x.role === role).forEach((x) => (b.bcGone[x.id] = true)); lsave(email, b); }
  };

  /* =====================================================================
     CLOUD MODE (Firestore) – live listeners keep an in-memory cache, so list()/unread() stay synchronous
     ===================================================================== */
  let mode = "pending", cu = null, F = null, DB = null;
  let cache = [], direct = [], roleItems = [], st = { read: {}, gone: {} };
  const unsubs = [], pend = [];

  const rebuild = () => {
    const seen = {};
    cache = direct.concat(roleItems).filter((x) => (seen[x.id] ? false : (seen[x.id] = true)) && !st.gone[safe(x.id)])
      .map((x) => Object.assign({}, x, { read: !!st.read[safe(x.id)], broadcast: !x.to }))
      .sort((a, c) => (a.at < c.at ? 1 : -1)).slice(0, MAX);
    emit();
  };
  const stateRef = () => F.doc(DB, STATE, cu.email);
  const setState = (patch) => F.setDoc(stateRef(), patch, { merge: true }).catch((e) => console.warn("[SKNotify] state write failed:", e && e.code || e));

  const C = {
    push(to, n) {
      const toAdmins = key(to) === key(ADMIN);
      const data = { to: toAdmins ? null : key(to), role: toAdmins ? "admin" : null, icon: n.icon || "bell", text: String(n.text).slice(0, 380), href: n.href || "", type: n.type || "general", at: n.at || new Date().toISOString(), by: cu.email };
      const ref = n.key ? F.doc(DB, COL, safe((toAdmins ? "admin" : key(to)) + "__" + n.key)) : F.doc(F.collection(DB, COL));
      // a send-once key that already exists is rejected by the rules (create-only): that is the intended "already sent"
      return F.setDoc(ref, data).catch((e) => { if (!(n.key && e && e.code === "permission-denied")) console.warn("[SKNotify] could not send notification:", e && e.code || e); });
    },
    broadcast(role, n) {
      const data = { to: null, role, icon: n.icon || "megaphone", text: String(n.text).slice(0, 380), href: n.href || "", type: n.type || "announcement", at: n.at || new Date().toISOString(), by: cu.email };
      const ref = n.key ? F.doc(DB, COL, safe("bc-" + role + "__" + n.key)) : F.doc(F.collection(DB, COL));
      return F.setDoc(ref, data).catch((e) => { if (!(n.key && e && e.code === "permission-denied")) console.warn("[SKNotify] could not broadcast:", e && e.code || e); });
    },
    markRead(id, v) { st.read[safe(id)] = v; rebuild(); setState({ read: { [safe(id)]: v } }); },
    markAll() { const p = {}; cache.forEach((n) => { p[safe(n.id)] = true; st.read[safe(n.id)] = true; }); rebuild(); setState({ read: p }); },
    remove(id) { st.gone[safe(id)] = true; rebuild(); setState({ gone: { [safe(id)]: true } }); },
    clear() { const p = {}; cache.forEach((n) => { p[safe(n.id)] = true; st.gone[safe(n.id)] = true; }); rebuild(); setState({ gone: p }); }
  };

  function toLocal(reason) {
    if (mode === "local") return;
    if (reason) console.warn("[SKNotify] Firestore unavailable, using browser-only notifications:", reason);
    unsubs.splice(0).forEach((u) => { try { u(); } catch (e) { /* ignore */ } });
    mode = "local"; flush(); emit();
  }
  function flush() { pend.splice(0).forEach((fn) => { try { fn(); } catch (e) { /* ignore */ } }); }

  /* Start live sync for a signed-in Firebase user. `f` is the firebase-firestore module, `db` the Firestore instance. */
  function startCloud(f, db, user) {
    F = f; DB = db; cu = { email: key(user.email), role: SKAuth.role(), uid: user.uid };
    const col = f.collection(db, COL), fail = (e) => toLocal(e && e.code || e);
    const docs = (s) => s.docs.map((d) => Object.assign({ id: d.id }, d.data()));
    unsubs.push(f.onSnapshot(f.query(col, f.where("to", "==", cu.email)), (s) => { direct = docs(s); rebuild(); }, fail));
    unsubs.push(f.onSnapshot(f.query(col, f.where("role", "==", cu.role)), (s) => { roleItems = docs(s); rebuild(); }, fail));
    unsubs.push(f.onSnapshot(stateRef(), (s) => { const d = s.exists() ? s.data() : {}; st = { read: d.read || {}, gone: d.gone || {} }; rebuild(); }, fail));
    mode = "cloud"; flush(); emit();
  }

  function init() {
    if (!window.SKAuth || !SKAuth.current()) { mode = "local"; return; }
    let done = false;
    const timer = setTimeout(() => { if (!done) { done = true; toLocal("sign-in did not resolve in time"); } }, 15000);
    (SKAuth.ready || Promise.resolve(SKAuth.role())).then((role) => {   // wait until the role has been read from Firestore
      if (!role) { if (!done) { done = true; clearTimeout(timer); toLocal("role not confirmed"); } return; }
      connect();
    });
    function connect() { Promise.all([import("./firebase-config.js"), import("https://www.gstatic.com/firebasejs/" + FB + "/firebase-auth.js"), import("https://www.gstatic.com/firebasejs/" + FB + "/firebase-firestore.js")])
      .then(([cfg, a, f]) => a.onAuthStateChanged(cfg.auth, (user) => {
        if (done || !user) return;
        done = true; clearTimeout(timer);
        try { startCloud(f, f.getFirestore(cfg.auth.app), user); } catch (e) { toLocal(e); }
      }))
      .catch((e) => { if (!done) { done = true; clearTimeout(timer); toLocal(e); } }); }
  }

  /* =====================================================================
     Public API
     ===================================================================== */
  const route = (localFn, cloudFn) => { const go = () => (mode === "cloud" ? cloudFn() : localFn()); if (mode === "pending") pend.push(go); else return go(); return null; };
  const SKNotify = {
    ADMIN,
    mode: () => mode,
    push(email, n) { if (!email || !n || !n.text) return null; return route(() => (key(email) === key(ADMIN) ? L.broadcast("admin", n) : L.push(email, n)), () => C.push(email, n)); },
    broadcast(role, n) { if (!role || !n || !n.text) return null; return route(() => L.broadcast(role, n), () => C.broadcast(role, n)); },
    list(email, role) { return mode === "cloud" ? cache : mode === "local" ? L.list(email, role) : []; },
    unread: (email, role) => SKNotify.list(email, role).filter((n) => !n.read).length,
    markRead(email, id, isRead) { const v = isRead !== false; route(() => L.markRead(email, id, v), () => C.markRead(id, v)); },
    markAll(email, role) { route(() => L.markAll(email, role), () => C.markAll()); },
    remove(email, id) { route(() => L.remove(email, id), () => C.remove(id)); },
    clear(email, role) { route(() => L.clear(email, role), () => C.clear()); },

    /* One-time move of the old per-resident notifications (kept inside sk_resident:<email>) into the inbox. */
    importLegacy(email, arr) {
      if (!arr || !arr.length) return;
      route(() => {
        const b = box(email);
        arr.slice().reverse().forEach((n) => b.items.unshift({ id: uid("n"), icon: n.icon || "bell", text: n.text, href: n.href || "", type: n.type || "general", at: (n.date || new Date().toISOString().slice(0, 10)) + "T08:00:00", read: !!n.read }));
        b.items.sort((a, c) => (a.at < c.at ? 1 : -1)); lsave(email, b);
      }, () => arr.forEach((n, i) => {
        const k = "legacy-" + (n.id || i), id = safe(cu.email + "__" + k);
        C.push(cu.email, { key: k, icon: n.icon, text: n.text, href: n.href, type: n.type, at: (n.date || new Date().toISOString().slice(0, 10)) + "T08:00:00" });
        if (n.read) setState({ read: { [id]: true } });
      }));
    },

    /* Run fn({ F, DB, user }) once Firestore is connected (waits while sign-in resolves; never runs in local mode).
       Used by other modules to save their own records (e.g. resident submissions) next to the notification. */
    cloudReady(fn) { const go = () => { if (mode === "cloud") fn({ F, DB, user: cu }); }; if (mode === "pending") pend.push(go); else go(); },

    onChange(fn) { subs.push(fn); },

    ago(iso) {
      const t = new Date(iso); if (isNaN(t)) return "";
      const s = Math.round((Date.now() - t.getTime()) / 1000);
      if (s < 60) return "Just now";
      if (s < 3600) return Math.floor(s / 60) + " min ago";
      if (s < 86400) return Math.floor(s / 3600) + " hr ago";
      if (s < 172800) return "Yesterday";
      if (s < 604800) return Math.floor(s / 86400) + " days ago";
      return t.toLocaleDateString("en-PH", { month: "short", day: "numeric", year: "numeric" });
    },

    /* Fill the bell badge and the header dropdown for whoever is signed in (admin or resident). */
    bindHeader() {
      const me = cu || sessionUser(); if (!me || !me.role) return;
      const list = SKNotify.list(me.email, me.role), u = list.filter((n) => !n.read).length;
      document.querySelectorAll("[data-unread]").forEach((n) => { n.textContent = u > 99 ? "99+" : u; n.style.display = u ? "" : "none"; });
      const host = document.getElementById({ admin: "adm-notif-list", treasurer: "tre-notif-list", secretary: "sec-notif-list" }[me.role] || "res-notif-list");
      if (host) {
        host.innerHTML = list.slice(0, 4).map((n) => `<a class="dd-item" href="${esc(n.href || "#")}"${n.read ? "" : ' style="font-weight:600"'}><span class="ic"><i data-lucide="${esc(n.icon)}"></i></span><span><b>${esc(n.text)}</b><small>${esc(SKNotify.ago(n.at))}</small></span></a>`).join("") || `<div class="dd-item">No notifications yet.</div>`;
        if (window.lucide) window.lucide.createIcons();
      }
    },

    _startCloud: startCloud   // exposed for testing
  };
  window.SKNotify = SKNotify;

  /* ---------- Demo seed for the admin inbox (local mode only, once) ---------- */
  function seedLocalAdmin() {
    if (read("sk_notifs_seeded_admin", false) || mode !== "local") return;
    const d = (n) => { const x = new Date(); x.setDate(x.getDate() - n); return x.toISOString(); };
    L.broadcast("admin", { key: "seed-1", icon: "message-square", text: "New suggestion from Jessa Marie Flores", href: "feedback-management.html", type: "submission", at: d(5) });
    L.broadcast("admin", { key: "seed-2", icon: "file-clock", text: "2027 CBYDP draft awaiting review", href: "documentation.html", type: "general", at: d(7) });
    write("sk_notifs_seeded_admin", true);
  }
  SKNotify.onChange(() => SKNotify.bindHeader());
  SKNotify.onChange(seedLocalAdmin);

  /* ---------- Keep the header live ---------- */
  const refresh = () => SKNotify.bindHeader();
  document.addEventListener("sk:ready", refresh);
  document.addEventListener("DOMContentLoaded", refresh);
  new MutationObserver((ms) => { if (ms.some((m) => Array.from(m.addedNodes).some((n) => n.nodeType === 1 && (n.id === "notif-panel" || (n.querySelector && n.querySelector("#res-notif-list, #adm-notif-list, [data-unread]")))))) refresh(); })
    .observe(document.documentElement, { childList: true, subtree: true });

  init();
})();