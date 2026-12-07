/* SK Project Monitor – live activity notifications (Script/activity-notifier.js)
   Watches the Firestore collections each role is allowed to see and turns every transaction (added / updated / removed)
   into a notification through the existing SKNotify layer (Script/notifications.js). Nothing in notifications.js changes.

   Who hears about what
     admin      new resident registrations (Users), and everything the Treasurer and Secretary do:
                Budget, Income, Expenses, FinancialDocuments, BankStatements, Meetings, Resolutions, SecretaryDocuments,
                KKMembers, YouthOrganizations
     treasurer  Budget, Expenses, FinancialDocuments and Projects changed by someone else
     secretary  Meetings, Resolutions, SecretaryDocuments, Projects, and notices/documents posted by the admin
     resident   Published announcements, public documents, project updates and completed projects
   Feedback is NOT watched here: the website form (public-data.js) and the resident portal (resident.js) write an admin alert into
   the Notifications collection themselves, and the admin gets it from there. Replies to residents come from admin-core.js.

   How duplicates are avoided
     • Your own changes never notify you (updatedBy / createdBy = you, or the write is still pending).
     • Each notice has a key, so reloading the page or opening a second tab never repeats it.
     • On page load only the last 7 days are replayed, so changes made while you were offline still arrive.
     • Resident keys match the ones admin-core.js already uses, so those notices are not doubled. */
import { auth, db } from "./firebase-config.js";
import { collection, query, where, onSnapshot, getDocs } from "https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js";

const WINDOW_MS = 7 * 24 * 3600 * 1000;
const META = new Set(["createdAt", "updatedAt", "createdBy", "updatedBy"]);

const peso = (n) => "\u20B1" + Number(n || 0).toLocaleString("en-PH", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const q = (s) => `\u201C${s}\u201D`;
const cap = (s) => (s ? s.charAt(0).toUpperCase() + s.slice(1) : s);
const sk = (k) => String(k || "").toLowerCase().replace(/[^a-z0-9]+/g, "-").slice(0, 60);   // same helper as admin-core.js
const ms = (t) => (t && t.toMillis ? t.toMillis() : t && t.seconds ? t.seconds * 1000 : 0);
const hit = (changed, ...f) => !changed || f.some((x) => changed.includes(x));              // unknown diff (first load) counts as a hit
const notSecretary = (d) => d.source !== "secretary";                                         // secretary mirrors already notify residents themselves

/* ---------- What to watch ----------
   roles.<role> = { href, only(d, act, changed), ignore: [fields that alone don't matter], make(d, act, changed) → { text, key? } | null } */
const W = [
  { col: "Users", noun: "resident account", icon: "user-plus", type: "account", label: (d) => q(d.name || d.email || "new user"),
    roles: { admin: { href: "user-management.html",
      only: (d, act) => act === "added" && !d.skMember && (!d.role || d.role === "resident"),
      make: (d) => ({ text: `New resident registered: ${d.name || d.email}.` }) } } },

  { col: "Budget", noun: "budget line", icon: "wallet", label: (d) => `${q(d.name || "Unnamed")}${d.allocated != null ? " (" + peso(d.allocated) + ")" : ""}`,
    roles: { admin: { href: "budget-management.html", ignore: ["utilized"] }, treasurer: { href: "budget-management.html", ignore: ["utilized"] } } },
  { col: "Income", noun: "income record", icon: "arrow-down-circle", label: (d) => `${d.ref || "entry"} \u2014 ${d.source || "income"} (${peso(d.amount)})`,
    roles: { admin: { href: "reports-analytics.html" } } },
  { col: "Expenses", noun: "voucher", icon: "receipt", label: (d) => `${d.dv || "voucher"} to ${d.payee || "payee"} (${peso(d.amount)}, ${d.status || "Pending"})`,
    roles: { admin: { href: "reports-analytics.html", ignore: ["cleared"] }, treasurer: { href: "expense-disbursement.html", ignore: ["cleared"] } } },
  { col: "FinancialDocuments", noun: "financial document", icon: "folder-check", label: (d) => `${d.code || ""} ${q(d.title || "Untitled")} (${d.status || "For Review"})`,
    roles: { admin: { href: "documentation.html" }, treasurer: { href: "financial-documents.html" } } },
  { col: "BankStatements", noun: "bank statement", icon: "building-2", label: (d) => `balance ${peso(d.balance)}`,
    roles: { admin: { href: "reports-analytics.html" } } },

  { col: "Meetings", noun: "meeting", icon: "calendar-days", label: (d) => `${q(d.title || "Untitled")}${d.date ? " on " + d.date : ""}${d.status && d.status !== "Scheduled" ? " (" + d.status + ")" : ""}`,
    roles: { admin: { href: "dashboard.html" }, secretary: { href: "meeting-management.html" } } },
  { col: "Resolutions", noun: "resolution", icon: "scroll-text", label: (d) => `${d.resolutionNo || ""} ${q(d.title || "Untitled")} (${d.status || "Draft"})`,
    roles: { admin: { href: "dashboard.html" }, secretary: { href: "sk-resolutions.html" } } },
  { col: "SecretaryDocuments", noun: "document", icon: "folder-clock", label: (d) => `${q(d.title || "Untitled")}${d.category ? " (" + d.category + ")" : ""}${d.status ? ", " + d.status : ""}`,
    roles: { admin: { href: "documentation.html" }, secretary: { href: "dashboard.html" } } },
  { col: "KKMembers", noun: "KK member", icon: "user-plus", label: (d) => q(d.name || d.fullName || "member"), roles: { admin: { href: "dashboard.html" } } },
  { col: "YouthOrganizations", noun: "youth organization", icon: "building-2", label: (d) => q(d.name || "organization"), roles: { admin: { href: "dashboard.html" } } },

  /* Admin-authored content: the other roles are told. */
  { col: "Projects", noun: "project", icon: "folder-kanban", type: "announcement", label: (d) => `${q(d.title || "Untitled")}${d.status ? " is " + d.status : ""}`,
    roles: {
      treasurer: { href: "dashboard.html", only: (d, a, ch) => a === "added" || hit(ch, "status", "allocation") },
      secretary: { href: "dashboard.html", only: (d, a, ch) => a === "added" || hit(ch, "status") },
      resident: { href: "dashboard.html", only: (d, a, ch) => a === "added" || hit(ch, "status"),
        make: (d, a) => ({ key: "proj-" + sk(d.title) + "-" + sk(d.status), text: a === "added" ? `New SK project: ${d.title}.` : `Project update: ${d.title} is now ${d.status}.` }) } } },
  { col: "Monitoring", noun: "project record", icon: "party-popper", type: "announcement", label: (d) => q(d.project || ""),
    roles: { resident: { href: "dashboard.html", only: (d) => d.state === "Completed", make: (d) => ({ key: "mon-done-" + sk(d.project), text: `Project completed: ${d.project}.` }) } } },
  { col: "Announcements", noun: "announcement", icon: "megaphone", type: "announcement", label: (d) => q(d.title || "Untitled"),
    roles: {
      secretary: { href: "dashboard.html", only: (d, a) => a !== "removed" && d.visibility === "Published" && notSecretary(d), make: (d) => ({ text: `New announcement posted: ${d.title}.` }) },
      resident: { href: "dashboard.html", where: ["visibility", "==", "Published"], only: (d, a) => a !== "removed" && d.visibility === "Published" && notSecretary(d),
        make: (d) => ({ key: "ann-" + sk(d.title) + "-" + (d.date || ""), text: `New announcement: ${d.title}.` }) } } },
  { col: "Documents", noun: "document", icon: "file-text", type: "announcement", label: (d) => q(d.title || "Untitled"),
    roles: {
      secretary: { href: "dashboard.html", only: (d, a) => a !== "removed" && d.visibility === "Public" && notSecretary(d), make: (d) => ({ text: `New public document: ${d.title}.` }) },
      resident: { href: "dashboard.html", where: ["visibility", "==", "Public"], only: (d, a) => a !== "removed" && d.visibility === "Public" && notSecretary(d),
        make: (d) => ({ key: "doc-" + sk(d.title) + "-" + (d.filed || ""), text: `New public document: ${d.title}${d.type ? " (" + d.type + ")" : ""}.` }) } } }
];

/* ---------- Start-up: wait for the role, the notification layer and the signed-in user ---------- */
if (!window.__skActivityNotifier) { window.__skActivityNotifier = true; start().catch((e) => console.warn("[notifier]", e)); }

async function start() {
  if (!window.SKAuth) return;
  const role = await SKAuth.ready;
  if (!role) return;
  const N = await new Promise((res) => { let t = 0; const iv = setInterval(() => { if (window.SKNotify) { clearInterval(iv); res(window.SKNotify); } else if (++t > 150) { clearInterval(iv); res(null); } }, 100); });
  if (!N) { console.warn("[notifier] Script/notifications.js did not load, so live notices are off."); return; }
  await auth.authStateReady();
  const me = auth.currentUser; if (!me) return;
  const myEmail = ((window.SKAuth.current() || {}).email || me.email || "").toLowerCase();

  /* One-off check (look in the browser console, filter "notifier"): can this role read its Notifications, and do the bell and counters exist? */
  setTimeout(async () => {
    try {
      const qy = role === "resident" ? query(collection(db, "Notifications"), where("to", "==", myEmail)) : query(collection(db, "Notifications"), where("role", "==", role));
      const snap = await getDocs(qy), first = snap.docs[0] && snap.docs[0].data();
      const counters = Array.from(document.querySelectorAll("[data-unread]"));
      console.info(`[notifier] role=${role} | Notifications readable for this role: ${snap.size}` +
        (first ? ` | newest sample fields: ${Object.keys(first).join(",")} | at is ${typeof first.at}${first.at && first.at.toMillis ? " (Timestamp)" : ""}` : "") +
        ` | counters on page: ${counters.length} showing "${counters.map((c) => c.textContent).join(",")}" | SKNotify functions: ${Object.keys(N).filter((k) => typeof N[k] === "function").join(",")}`);
    } catch (e) { console.warn(`[notifier] cannot read Notifications as ${role}: ${e && e.code || e}`); }
  }, 3500);

  const names = new Map();                                    // uid → name (admins can read the Users collection)
  let usersReady = Promise.resolve();
  if (role === "admin") { let done; usersReady = new Promise((r) => (done = r)); setTimeout(done, 4000); window.__skUsersDone = done; }

  const send = (item) => {
    if (role === "admin") N.push(N.ADMIN, item);
    else if (role === "resident") N.push(myEmail, item);
    else N.broadcast(role, item);                              // treasurer / secretary
  };

  function deliver(w, cfg, d, id, act, old, first) {
    const actor = d.updatedBy || d.createdBy;
    const stamp = ms(d.updatedAt) || ms(d.createdAt);
    if (act !== "removed") {
      if (actor && actor === me.uid) return;                  // my own change
      if (first && (!stamp || stamp < Date.now() - WINDOW_MS)) return;
    }
    const changed = act === "updated" && old ? Object.keys(Object.assign({}, old, d)).filter((k) => !META.has(k) && JSON.stringify(old[k]) !== JSON.stringify(d[k])) : null;
    if (act === "updated" && changed && !changed.length) return;
    if (act === "updated" && changed && cfg.ignore && changed.every((k) => cfg.ignore.includes(k))) return;
    if (cfg.only && !cfg.only(d, act, changed)) return;
    if (act === "removed" && role === "resident") return;      // residents are not told about deletions
    const made = act === "removed" ? {} : cfg.make ? cfg.make(d, act, changed) : {};   // removals always use the plain wording
    if (!made) return;
    const who = names.get(actor);
    const text = made.text || (who ? `${who} ${act} ${w.noun}: ${w.label(d)}.` : `${cap(w.noun)} ${act}: ${w.label(d)}.`);
    const key = made.key || (act === "removed" ? `w-${w.col}-${id}-removed-${stamp || 0}` : `w-${w.col}-${id}-${stamp}`);
    send({ key, icon: w.icon || "bell", type: w.type || "general", href: cfg.href || "dashboard.html", text });
  }

  W.forEach((w) => {
    const cfg = w.roles[role]; if (!cfg) return;               // this role does not watch this collection
    const prev = new Map(); let first = true;
    onSnapshot(cfg.where ? query(collection(db, w.col), where(...cfg.where)) : collection(db, w.col), (snap) => {   // residents must filter: the rules only allow reading Published / Public items
      const isFirst = first; first = false;
      if (w.col === "Users" && role === "admin") snap.docs.forEach((s) => names.set(s.id, s.data().name || s.data().email));
      snap.docChanges().forEach((ch) => {
        const d = ch.doc.data(), id = ch.doc.id, pending = ch.doc.metadata.hasPendingWrites;
        const old = prev.get(id);
        if (ch.type === "removed") { prev.delete(id); if (!isFirst && !pending) usersReady.then(() => deliver(w, cfg, d, id, "removed", null, false)); return; }
        prev.set(id, d);
        if (pending) return;                                   // local write still waiting for the server timestamp
        const created = ms(d.createdAt), updated = ms(d.updatedAt);
        const act = !updated || Math.abs(updated - created) < 3000 ? "added" : "updated";
        usersReady.then(() => deliver(w, cfg, d, id, act, old, isFirst));
      });
      if (w.col === "Users" && window.__skUsersDone) window.__skUsersDone();
    }, (err) => console.debug(`[notifier] ${w.col} is not readable for ${role}: ${err && err.code || err}`));   // rules decide what a role may read
  });
}