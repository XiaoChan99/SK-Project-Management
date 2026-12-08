/* SK Project Monitor – Resident module (Script/resident.js)
   Everything here is live Firestore data: events, programs, organizations, consultations, surveys, polls and votes come from the SK office;
   registrations, applications, verification, survey answers and votes are saved under the signed-in resident's own uid.
   Every transaction ends in a SweetAlert2 message (success, warning, error or confirmation).
   Load order on every resident page: Script/session.js → Script/notifications.js → Script/resident.js → Script/admin-core.js */
(function () {
  "use strict";
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));
  const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const pad = (n) => String(n).padStart(2, "0");
  const day = (n) => { const d = new Date(); d.setDate(d.getDate() + n); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
  const fdate = (d) => (d ? new Date(d + "T00:00:00").toLocaleDateString("en-PH", { month: "short", day: "numeric", year: "numeric" }) : "—");
  const mon = (d) => (d ? new Date(d + "T00:00:00").toLocaleDateString("en-PH", { month: "short" }) : "—");
  /* ---------- SweetAlert2 messages for every transaction ---------- */
  const SWC = { heightAuto: false, confirmButtonColor: "#225808" };
  const hasSwal = () => !!window.Swal;
  const toast = (m, icon) => (hasSwal() ? Swal.fire({ toast: true, position: "top-end", icon: icon || "success", title: m, showConfirmButton: false, timer: 2800, timerProgressBar: true }) : Promise.resolve());
  const ok = (title, text) => { dirty = false; if (pendingDraw) { pendingDraw = false; draw(); } return hasSwal() ? Swal.fire({ ...SWC, icon: "success", title, text, timer: 2800, timerProgressBar: true, confirmButtonText: "Done" }) : Promise.resolve(); };
  const oops = (text, title) => (hasSwal() ? Swal.fire({ ...SWC, icon: "error", title: title || "Something went wrong", text }) : Promise.resolve());
  const warn = (text, title) => (hasSwal() ? Swal.fire({ ...SWC, icon: "info", title: title || "Heads up", text }) : Promise.resolve());
  const ask = async (title, text, yes) => { if (!hasSwal()) return false; const r = await Swal.fire({ ...SWC, icon: "question", title, text, showCancelButton: true, confirmButtonText: yes || "Yes", cancelButtonText: "Cancel", reverseButtons: true }); return r.isConfirmed; };
  const icons = () => window.lucide && window.lucide.createIcons();

  const page = document.body.dataset.page;
  const app = $("#app");
  const me = (window.SKAuth && window.SKAuth.current()) || null;
  if (!me || !me.email) {
    if (app) app.innerHTML = '<p style="padding:32px;text-align:center">Please sign in to open the Resident Portal. Taking you to the sign-in page…</p>';
    setTimeout(() => { location.href = "../Auth/login.html"; }, 1500);
    return;
  }
  const N = window.SKNotify;   // shared notification layer (Script/notifications.js)

  /* ---------- Live catalogues (all of this comes from Firestore and is managed by the SK office) ---------- */
  let EVENTS = [], ALLEV = [], PROGRAMS = [], ALLPROG = [], ORGS = [], CONSULTS = [], SURVEYS = [], POLLS = [], VOTES = [], SEATS = {};
  let myUid = "", userVerified = false, vdoc = null, dirty = false, pendingDraw = false;
  const STAGES = ["Submitted", "Document check", "Evaluation", "Decision"];
  /* The voting rules the Voting Station page uses, backed by the Polls and Votes collections */
  const SKVotes = {
    list: () => POLLS,
    get: (id) => POLLS.find((p) => p.id === id),
    isOpen: (p) => p.status === "Open" && (!p.closes || p.closes >= day(0)),
    myVote: (pid) => { const v = VOTES.find((x) => x.pid === pid && x.uid === myUid); return v ? v.optionId : null; },
    tally: (pid) => {
      const p = POLLS.find((x) => x.id === pid), counts = {}; ((p && p.options) || []).forEach((o) => { counts[o.id] = 0; });
      let total = 0; VOTES.forEach((v) => { if (v.pid === pid && v.optionId in counts) { counts[v.optionId]++; total++; } });
      return { counts, total };
    }
  };

  /* ---------- Per-resident data ---------- */
  const KEY = "sk_resident:" + me.email;
  let stored = null;
  try { stored = JSON.parse(localStorage.getItem(KEY)); } catch (e) { /* ignore */ }
  /* Only the send queue for submissions is kept in this browser. Everything else is read live from Firestore. */
  let db = {
    subs: stored && Array.isArray(stored.subs) ? stored.subs : [],
    profile: { name: me.name || "", email: me.email, phone: me.phone || "", birthdate: me.birthdate || "", sex: me.sex || "", purok: me.purok || "", address: "", occupation: "" },
    verif: { status: me.verified ? "Verified" : "Unverified", idType: "", idNo: "", note: "", rejected: false },
    regs: [], history: [], apps: [], joined: [], surveys: []
  };
  function save() { try { localStorage.setItem(KEY, JSON.stringify({ subs: db.subs })); } catch (e) { /* ignore */ } }
  const ref = (p) => p + "-" + Date.now().toString(36).toUpperCase().slice(-6);   // unique across devices
  /* ---------- Notifications: every transaction goes through notify() ----------
     notify(text, icon, href, type, adminText) tells THIS resident, and (when adminText is given) also drops an alert in the SK admin inbox. */
  const ADMIN_PAGE = { submission: "feedback-management.html", event: "event-registrations.html", program: "program-applications.html", account: "verification-requests.html", vote: "voting-management.html" };
  const notify = (text, icon, href, type, adminText) => {
    if (!N) return;
    N.push(me.email, { text, icon, href, type: type || "general" });
    if (adminText) N.push(N.ADMIN, { text: `${me.name}: ${adminText}`, icon, href: ADMIN_PAGE[type] || "dashboard.html", type: type || "general" });
  };

  /* ---------- Small view helpers ---------- */
  const TONE = { Verified: "ok", Confirmed: "ok", Attended: "ok", Resolved: "ok", Approved: "ok", Received: "info", Submitted: "info", "In review": "warn", "Pending review": "warn", Waitlisted: "warn", Unverified: "warn", "Document check": "warn", Evaluation: "warn", Cancelled: "bad", Withdrawn: "bad", Absent: "bad", Declined: "bad", Rejected: "bad", Closed: "plain", "Not approved": "bad" };
  const badge = (s) => `<span class="badge ${TONE[s] || "plain"}">${esc(s)}</span>`;
  let uid = 0;
  const fld = (name, label, o = {}) => {
    const id = "f" + ++uid, req = o.req ? " required" : "", full = o.full ? " full" : "";
    let ctl;
    if (o.type === "select") ctl = `<select id="${id}" name="${name}"${req}>${o.ph ? `<option value="">${o.ph}</option>` : ""}${o.opts.map((x) => { const v = Array.isArray(x) ? x[0] : x, l = Array.isArray(x) ? x[1] : x; return `<option value="${esc(v)}"${String(o.value) === String(v) ? " selected" : ""}>${esc(l)}</option>`; }).join("")}</select>`;
    else if (o.type === "textarea") ctl = `<textarea id="${id}" name="${name}" rows="${o.rows || 4}"${req}>${esc(o.value || "")}</textarea>`;
    else ctl = `<input id="${id}" name="${name}" type="${o.type || "text"}" value="${esc(o.value || "")}"${req}${o.ro ? " readonly" : ""}>`;
    return `<div class="fg${full}"><label for="${id}">${label}</label>${ctl}${o.hint ? `<small>${o.hint}</small>` : ""}</div>`;
  };
  const drop = (name, label, req) => `<label class="dropzone"><i data-lucide="upload-cloud"></i><span>${label}</span><input type="file" name="${name}"${req ? " required" : ""}></label>`;
  const banner = (title, desc, actions) => `<section class="page-banner"><div><h1>${title}</h1><p>${desc}</p></div>${actions ? `<div class="banner-actions">${actions}</div>` : ""}</section>`;
  const panel = (title, icon, body, extra) => `<section class="panel"><div class="panel-head"><h2><i data-lucide="${icon}"></i>${title}</h2>${extra || ""}</div>${body}</section>`;
  const empty = (icon, title, sub) => `<div class="empty-state"><i data-lucide="${icon}"></i><b>${title}</b><span>${sub}</span></div>`;
  const tbl = (head, rows) => `<div class="table-wrap"><table data-tools="off"><thead><tr>${head.map((h) => `<th>${h}</th>`).join("")}</tr></thead><tbody>${rows}</tbody></table></div>`;
  const stat = (icon, label, val, sub) => `<div class="stat-card"><div class="top"><span>${label}</span><i data-lucide="${icon}"></i></div><b>${val}</b><small>${sub}</small></div>`;
  const feed = (items) => `<ul class="feed">${items.join("")}</ul>`;
  const formTab = (form, title, icon, note, fields, btn) => panel(title, icon, `<p class="muted lead">${note}</p><form data-form="${form}"><div class="form-grid">${fields}</div><div class="actions"><button class="btn dark" type="submit"><i data-lucide="send"></i>${btn}</button></div></form>`);
  const goto = (id, label, icon) => ({ id, label, icon });

  const myReg = (eid) => db.regs.find((r) => r.eid === eid && r.status !== "Cancelled");
  const slotsLeft = (e) => Math.max(0, e.cap - (SEATS[e.id] || 0));
  const appStatus = (a) => (a.withdrawn ? "Withdrawn" : a.stage >= 3 ? a.result || "Approved" : STAGES[a.stage]);
  const unread = () => (N ? N.unread(me.email, "resident") : 0);
  const inbox = () => (N ? N.list(me.email, "resident") : []);
  const nview = { f: "all" };
  const NTYPES = [["all", "All"], ["unread", "Unread"], ["event", "Activities and events"], ["program", "Programs"], ["submission", "My submissions"], ["vote", "Voting"], ["account", "Account"], ["announcement", "Announcements"]];
  const nfilter = (list) => list.filter((n) => nview.f === "all" || (nview.f === "unread" ? !n.read : (n.type || "general") === nview.f));
  const nrows = () => {
    const rows = nfilter(inbox());
    return rows.length ? rows.map((n) => `<div class="n-row" style="display:flex;align-items:center;gap:6px"><button class="n-item ${n.read ? "" : "unread"}" style="flex:1;min-width:0" data-do="read:${n.id}"><span class="ic"><i data-lucide="${esc(n.icon)}"></i></span><span><b>${esc(n.text)}</b><small>${esc(N.ago(n.at))}</small></span></button><span class="row-actions"><button class="icon-act" data-do="toggleRead:${n.id}" title="${n.read ? "Mark as unread" : "Mark as read"}" aria-label="${n.read ? "Mark as unread" : "Mark as read"}"><i data-lucide="${n.read ? "mail" : "mail-open"}"></i></button><button class="icon-act" data-do="delNotif:${n.id}" title="Delete" aria-label="Delete"><i data-lucide="trash-2"></i></button></span></div>`).join("") : empty("bell", nview.f === "all" ? "You're all caught up" : "Nothing here", nview.f === "all" ? "New updates will show here." : "No notifications match this filter.");
  };
  const progName = (id) => (ALLPROG.find((p) => p.id === id) || {}).name || id;

  const eventCard = (e) => {
    const mine = myReg(e.id), l = slotsLeft(e);
    return `<article class="tile"><div class="tile-top"><div class="date-chip"><small>${mon(e.date)}</small><b>${+e.date.slice(8)}</b></div><div><h3>${esc(e.title)}</h3><span class="badge plain">${e.cat}</span></div></div>
      <ul class="meta"><li><i data-lucide="clock"></i>${e.time}</li><li><i data-lucide="map-pin"></i>${esc(e.venue)}</li><li><i data-lucide="users"></i>${l ? l + " slots left" : "Full. Waitlist open"}</li></ul>
      <div class="progress-bar"><span style="width:${Math.min(100, ((e.cap - l) / e.cap) * 100)}%"></span></div>
      <div class="tile-foot">${mine ? badge(mine.status) : e.closed ? badge("Closed") : `<button class="btn dark sm" data-do="goRegister:${e.id}"><i data-lucide="calendar-plus"></i>${l ? "Register" : "Join waitlist"}</button>`}</div></article>`;
  };

  /* ---------- Pages ---------- */
  const PAGES = {
    dashboard() {
      const h = new Date().getHours(), hi = h < 12 ? "Good morning" : h < 18 ? "Good afternoon" : "Good evening";
      const first = me.name.split(" ")[0];
      const upcoming = db.regs.filter((r) => r.status !== "Cancelled").map((r) => ({ r, e: ALLEV.find((x) => x.id === r.eid) })).filter((x) => x.e).sort((a, b) => a.e.date.localeCompare(b.e.date));
      const open = db.subs.filter((s) => s.status === "Received" || s.status === "In review").length;
      const active = db.apps.filter((a) => !a.withdrawn && a.stage < 3).length;
      return banner(`${hi}, ${esc(first)}`, "Here's what's happening with your youth activities in Brgy. Poblacion.",
        `<a class="btn" href="activities-events.html#upcoming"><i data-lucide="calendar-days"></i>See upcoming activities</a><a class="btn outline" href="community-participation.html#feedback"><i data-lucide="messages-square"></i>Send feedback</a>`) +
        (db.verif.status !== "Verified" ? `<div class="notice"><i data-lucide="triangle-alert"></i><span>${db.verif.status === "Pending review" ? "Your ID is being reviewed by the SK office." : "Verify your account so the SK office can confirm your residency."}</span><a class="btn dark sm" href="account-verification.html">${db.verif.status === "Pending review" ? "View status" : "Verify now"}</a></div>` : "") +
        `<div class="stats-grid">${stat("ticket", "Event registrations", upcoming.length, "Upcoming and confirmed")}${stat("file-pen", "Program applications", active, "Still in progress")}${stat("inbox", "Open submissions", open, "Waiting for a reply")}${stat("bell", "Unread notifications", unread(), "From the SK office")}</div>
        <div class="quick-grid">
          <a class="quick" href="community-participation.html#feedback"><span class="qi"><i data-lucide="messages-square"></i></span><span><b>Send feedback</b><small>Tell the SK what you think</small></span></a>
          <a class="quick" href="youth-programs.html#available"><span class="qi"><i data-lucide="graduation-cap"></i></span><span><b>Browse programs</b><small>${PROGRAMS.length} open for application</small></span></a>
          <a class="quick" href="community-participation.html#surveys"><span class="qi"><i data-lucide="clipboard-list"></i></span><span><b>Answer a survey</b><small>${SURVEYS.length - db.surveys.length} waiting for you</small></span></a>
          <a class="quick" href="youth-organizations.html#directory"><span class="qi"><i data-lucide="building-2"></i></span><span><b>Find an organization</b><small>${ORGS.length} youth groups</small></span></a></div>
        <div class="two even">${panel("Your upcoming activities", "calendar-check", upcoming.length ? feed(upcoming.slice(0, 4).map(({ r, e }) => `<li><div class="ic"><i data-lucide="calendar-days"></i></div><div><b>${esc(e.title)}</b><small>${fdate(e.date)} · ${e.time} · ${badge(r.status)}</small></div></li>`)) : empty("calendar-plus", "No registrations yet", "Pick an activity to join."), `<a class="btn ghost sm" href="activities-events.html#registrations">View all</a>`)}
        ${panel("Recent notifications", "bell", inbox().length ? feed(inbox().slice(0, 4).map((n) => `<li><div class="ic"><i data-lucide="${esc(n.icon)}"></i></div><div><b>${esc(n.text)}</b><small>${esc(N.ago(n.at))}</small></div></li>`)) : empty("bell", "All caught up", "New updates will show here."), `<a class="btn ghost sm" href="notifications.html">View all</a>`)}</div>`;
    },

    "my-profile"() {
      const p = db.profile;
      return banner("My Profile", "Keep your details current so the SK office can reach you.") +
        `<div class="two"><section class="panel"><div class="panel-head"><h2><i data-lucide="user-round"></i>Personal details</h2></div><form data-form="profile"><div class="form-grid">
          ${fld("name", "Full name", { value: p.name, req: 1 })}${fld("email", "Email", { value: p.email, ro: 1, hint: "Your email is your sign-in and can't be changed here." })}
          ${fld("phone", "Mobile number", { value: p.phone })}${fld("birthdate", "Birthdate", { type: "date", value: p.birthdate })}
          ${fld("sex", "Sex", { type: "select", ph: "Select", opts: ["Female", "Male", "Prefer not to say"], value: p.sex })}${fld("purok", "Purok", { type: "select", ph: "Select", opts: [1, 2, 3, 4, 5, 6, 7].map((n) => "Purok " + n), value: p.purok })}
          ${fld("address", "Street address", { value: p.address, full: 1 })}${fld("occupation", "School or occupation", { value: p.occupation, full: 1 })}</div>
          <div class="actions"><button class="btn dark" type="submit"><i data-lucide="save"></i>Save changes</button></div></form></section>
        <aside class="panel me-card">${(() => { const ph = window.SKAuth ? SKAuth.photo() : ""; return `<span class="avatar xl"${ph ? ` style="background-image:url('${ph}');background-size:cover;background-position:center"` : ""}>${ph ? "" : esc(me.initials || me.name.split(" ").map((w) => w[0]).slice(0, 2).join(""))}</span><div class="photo-actions"><label class="btn dark sm" style="cursor:pointer"><i data-lucide="camera"></i>${ph ? "Change photo" : "Upload photo"}<input type="file" id="photo-file" accept="image/*" hidden></label>${ph ? `<button class="btn ghost sm" type="button" data-do="removePhoto"><i data-lucide="trash-2"></i>Remove</button>` : ""}</div><small class="muted">JPG or PNG, up to 5 MB</small>`; })()}<b>${esc(p.name)}</b><span class="muted">${esc(p.email)}</span>${badge(db.verif.status)}
          <dl class="kv"><dt>Purok</dt><dd>${esc(p.purok || "Not set")}</dd><dt>Mobile</dt><dd>${esc(p.phone || "Not set")}</dd><dt>Submissions</dt><dd>${db.subs.length}</dd><dt>Registrations</dt><dd>${db.regs.length}</dd></dl>
          ${db.verif.status !== "Verified" ? `<a class="btn dark sm" href="account-verification.html" style="margin-top:12px">Verify account</a>` : ""}</aside></div>`;
    },

    "account-verification"() {
      const st = db.verif.status, n = st === "Verified" ? 3 : st === "Pending review" ? 2 : 1;
      const steps = ["Email confirmed", "ID submitted", "SK review"].map((l, i) => `<li class="${i < n ? "done" : i === n ? "now" : ""}">${l}</li>`).join("");
      return banner("Account Verification", "Confirm you live in Brgy. Poblacion to unlock program applications and event slots.") +
        panel("Verification status", "badge-check", `<ol class="steps" style="--n:3">${steps}</ol>`, badge(st)) +
        (st === "Verified" ? `<div class="notice ok" style="margin-top:20px"><i data-lucide="circle-check"></i><span>Your account is verified. Nothing else is needed.</span></div>`
          : st === "Pending review" ? `<div class="notice" style="margin-top:20px"><i data-lucide="clock"></i><span>We received your ${esc(db.verif.idType)}. Reviews usually take up to 2 working days.</span></div>`
          : `${db.verif.rejected ? `<div class="notice" style="margin-top:20px"><i data-lucide="circle-alert"></i><span>The SK office couldn't verify your last ID${db.verif.note ? ": " + esc(db.verif.note) : "."} Please submit it again.</span></div>` : ""}<div style="margin-top:20px">${panel("Submit your ID", "id-card", `<form data-form="verify"><div class="form-grid">${fld("idType", "ID type", { type: "select", opts: ["PhilSys National ID", "Student ID", "Driver's License", "Voter's ID", "Barangay ID", "Passport"], req: 1 })}${fld("idNo", "ID number", { req: 1 })}</div>${drop("idPhoto", "Click to upload a clear photo of your ID", 1)}${drop("proof", "Proof of residency (optional): utility bill or barangay certificate")}<div class="actions"><button class="btn dark" type="submit"><i data-lucide="send"></i>Submit for review</button></div></form>`)}</div>`);
    },

    "community-participation"() {
      const joined = (id) => db.joined.includes(id);
      return { banner: banner("Community Participation", "Tell the SK what you think, join consultations and answer surveys that shape youth programs."), tabs: [
        { ...goto("feedback", "Feedback", "messages-square"), html: formTab("feedback", "Send feedback", "messages-square", "Share what's working and what isn't. The SK office reads every message.",
          fld("subject", "Subject", { req: 1, full: 1 }) + fld("topic", "About", { type: "select", opts: ["Projects", "Programs", "Barangay services", "Events", "Website"] }) + fld("rating", "Your rating", { type: "select", opts: [["5", "5 · Excellent"], ["4", "4 · Good"], ["3", "3 · Fair"], ["2", "2 · Poor"], ["1", "1 · Very poor"]] }) + fld("message", "Message", { type: "textarea", req: 1, full: 1 }), "Send feedback") },
        { ...goto("suggestions", "Suggestions", "lightbulb"), html: formTab("suggestion", "Suggest an idea", "lightbulb", "Have an idea for a project, program or activity? Describe it and who it would help.",
          fld("title", "Idea title", { req: 1, full: 1 }) + fld("category", "Category", { type: "select", opts: ["Programs", "Activities", "Facilities", "Livelihood", "Other"] }) + fld("details", "Details", { type: "textarea", req: 1, full: 1 }), "Send suggestion") },
        { ...goto("complaints", "Complaints", "flag"), html: formTab("complaint", "File a complaint", "flag", "Report a concern about safety, a facility, a program or the conduct of an official or member. Include when and where it happened.",
          fld("subject", "Subject", { req: 1, full: 1 }) + fld("category", "Category", { type: "select", opts: ["Safety and security", "Facilities", "Program concern", "Conduct of an official or member", "Other"] }) + fld("where", "Location or date") + fld("details", "What happened", { type: "textarea", req: 1, full: 1 }) + `<label class="check full"><input type="checkbox" name="anon"> Keep my name out of the public record</label>`, "File complaint") },
        { ...goto("consultations", "Youth Consultations", "users-round"), html: panel("Open consultations", "users-round", `<div class="cards">${CONSULTS.map((c) => `<article class="tile"><div class="tile-top"><div class="date-chip"><small>${mon(c.date)}</small><b>${+c.date.slice(8)}</b></div><div><h3>${c.title}</h3><span class="badge plain">${c.mode}</span></div></div><ul class="meta"><li><i data-lucide="map-pin"></i>${c.venue}</li></ul><div class="tile-foot">${joined(c.id) ? `${badge("Confirmed")}<button class="btn ghost sm" data-do="leave:${c.id}">Cancel</button>` : `<button class="btn dark sm" data-do="join:${c.id}"><i data-lucide="user-plus"></i>Join</button>`}</div></article>`).join("")}</div>`) +
          `<div style="margin-top:20px">${formTab("consult", "Share your views", "message-circle", "Can't attend? Send your input and it will be added to the consultation record.", fld("cid", "Consultation", { type: "select", opts: CONSULTS.map((c) => [c.id, c.title]) }) + fld("views", "Your views", { type: "textarea", req: 1, full: 1 }), "Send views")}</div>` },
        { ...goto("surveys", "Community Surveys", "clipboard-list"), html: `<div class="cards">${SURVEYS.map((s) => { const done = db.surveys.includes(s.id); return `<form class="tile" data-form="survey"><input type="hidden" name="sid" value="${s.id}"><div class="tile-top"><div><h3>${s.title}</h3><span class="muted">${s.qs.length} questions · about ${s.mins} min</span></div>${done ? badge("Submitted") : ""}</div>${done ? `<p>Thanks, your answers were recorded.</p>` : s.qs.map((q, i) => `<fieldset class="q"><legend>${q.q}</legend><div class="opts">${q.o.map((o) => `<label class="opt"><input type="radio" name="q${i}" value="${esc(o)}" required><span>${o}</span></label>`).join("")}</div></fieldset>`).join("") + `<div class="tile-foot"><button class="btn dark sm" type="submit">Submit answers</button></div>`}</form>`; }).join("")}</div>` }
      ] };
    },

    "activities-events"() {
      const regRows = db.regs.map((r, i) => ({ r, i, e: ALLEV.find((x) => x.id === r.eid) })).filter((x) => x.e);
      return { banner: banner("Activities and Events", "See what's coming up, reserve your slot and keep track of what you've joined."), tabs: [
        { ...goto("upcoming", "Upcoming Activities", "calendar-days"), html: `<div class="cards">${EVENTS.map(eventCard).join("")}</div>` },
        { ...goto("register", "Event Registration", "calendar-plus"), html: panel("Register for an activity", "calendar-plus", `<form data-form="register"><div class="form-grid">${fld("event", "Activity", { type: "select", req: 1, ph: "Choose an activity", opts: EVENTS.filter((e) => !e.closed).map((e) => [e.id, `${e.title} · ${fdate(e.date)}`]) })}${fld("phone", "Contact number", { req: 1, value: db.profile.phone })}${fld("shirt", "Shirt size", { type: "select", opts: ["XS", "S", "M", "L", "XL"], value: "M" })}${fld("note", "Notes for the organizers (optional)", { full: 1 })}</div><div class="actions"><button class="btn dark" type="submit"><i data-lucide="ticket"></i>Confirm registration</button></div></form>`) },
        { ...goto("registrations", "My Registrations", "ticket"), html: panel("My registrations", "ticket", regRows.length ? tbl(["Activity", "Date", "Venue", "Status", ""], regRows.map(({ r, i, e }) => `<tr><td><b>${esc(e.title)}</b></td><td>${fdate(e.date)} · ${e.time}</td><td>${esc(e.venue)}</td><td>${badge(r.status)}</td><td class="row-actions">${r.status !== "Cancelled" ? `<button class="icon-act danger" data-do="cancelReg:${i}" title="Cancel registration" aria-label="Cancel registration"><i data-lucide="x"></i></button>` : ""}</td></tr>`).join("")) : empty("ticket", "No registrations yet", "Choose an activity under Upcoming Activities.")) },
        { ...goto("history", "Event History", "history"), html: panel("Events you joined", "history", db.history.length ? tbl(["Activity", "Date", "Venue", "Attendance", ""], db.history.map((h, i) => `<tr><td><b>${esc(h.title)}</b></td><td>${fdate(h.date)}</td><td>${esc(h.venue)}</td><td>${badge(h.status)}</td><td class="row-actions">${h.status === "Attended" ? `<button class="icon-act" data-do="cert:${i}" title="Download certificate" aria-label="Download certificate"><i data-lucide="download"></i></button>` : ""}</td></tr>`).join("")) : empty("history", "No past events yet", "Events you attend will be listed here.")) }
      ] };
    },

    "youth-programs"() {
      const applied = (pid) => db.apps.some((a) => a.pid === pid && !a.withdrawn);
      return { banner: banner("Youth Programs", "Programs funded by the SK. Check the requirements, apply, and follow your application."), tabs: [
        { ...goto("available", "Available Programs", "graduation-cap"), html: `<div class="cards">${PROGRAMS.map((p) => `<article class="tile"><div class="tile-top"><span class="prog-ic"><i data-lucide="${p.icon}"></i></span><span class="badge plain">Ages ${p.ages}</span></div><div><h3>${p.name}</h3><p>${p.desc}</p></div><ul class="meta"><li><i data-lucide="users"></i>${p.slots} slots</li><li><i data-lucide="calendar-clock"></i>Apply by ${fdate(p.deadline)}</li></ul><div class="tile-foot">${applied(p.id) ? badge("Submitted") : `<button class="btn dark sm" data-do="goApply:${p.id}">Apply</button>`}<button class="btn ghost sm" data-do="goReq:${p.id}">Requirements</button></div></article>`).join("")}</div>` },
        { ...goto("requirements", "Program Requirements", "list-checks"), html: PROGRAMS.map((p) => `<details class="req" id="req-${p.id}"><summary><span class="prog-ic" style="width:36px;height:36px"><i data-lucide="${p.icon}"></i></span>${p.name}</summary><div class="body"><ul class="checklist">${p.reqs.map((r) => `<li><i data-lucide="circle-check"></i>${r}</li>`).join("")}</ul><div><button class="btn dark sm" data-do="goApply:${p.id}">Apply for this program</button></div></div></details>`).join("") },
        { ...goto("applications", "Applications", "file-pen"), html: panel("New application", "file-pen", `<form data-form="apply"><div class="form-grid">${fld("pid", "Program", { type: "select", req: 1, ph: "Choose a program", opts: PROGRAMS.map((p) => [p.id, p.name]) })}${fld("reason", "Why are you applying?", { type: "textarea", req: 1, full: 1 })}</div>${drop("docs", "Click to attach your requirements (PDF or image)", 1)}<div class="actions"><button class="btn dark" type="submit"><i data-lucide="send"></i>Submit application</button></div></form>`) +
          `<div style="margin-top:20px">${panel("My applications", "folder-open", db.apps.length ? tbl(["Reference", "Program", "Date", "Status", ""], db.apps.map((a, i) => `<tr><td><b>${a.ref}</b></td><td>${esc(progName(a.pid))}</td><td>${fdate(a.date)}</td><td>${badge(appStatus(a))}</td><td class="row-actions">${!a.withdrawn && a.stage < 3 ? `<button class="icon-act danger" data-do="withdrawApp:${i}" title="Withdraw" aria-label="Withdraw application"><i data-lucide="undo-2"></i></button>` : ""}</td></tr>`).join("")) : empty("folder-open", "No applications yet", "Choose a program above to apply."))}</div>` },
        { ...goto("tracking", "Application Tracking", "route"), html: db.apps.length ? `<div class="cards" style="grid-template-columns:repeat(auto-fill,minmax(340px,1fr))">${db.apps.map((a) => `<article class="tile"><div class="tile-top"><div><h3>${esc(progName(a.pid))}</h3><span class="muted">${a.ref} · filed ${fdate(a.date)}</span></div>${badge(appStatus(a))}</div>${a.withdrawn ? `<p>You withdrew this application.</p>` : `<ol class="steps">${STAGES.map((s, i) => `<li class="${i < a.stage || a.stage >= 3 ? "done" : i === a.stage ? "now" : ""}">${s}</li>`).join("")}</ol>`}</article>`).join("")}</div>` : panel("Application tracking", "route", empty("route", "Nothing to track yet", "Submit an application and its progress will appear here.")) }
      ] };
    },

    "youth-organizations"() {
      const inq = db.subs.filter((s) => s.type === "Inquiry");
      return { banner: banner("Youth Organizations", "Find a youth group in Brgy. Poblacion, or ask how to register your own."), tabs: [
        { ...goto("directory", "Organization Directory", "building-2"), html: `<div class="filters"><input id="org-q" type="search" placeholder="Search by name or focus" aria-label="Search organizations"></div><div class="cards" id="org-cards">${ORGS.map((o) => `<article class="tile" data-text="${esc((o.name + " " + o.focus).toLowerCase())}"><div class="tile-top"><div><h3>${o.name}</h3><span class="badge plain">${o.focus}</span></div></div><ul class="meta"><li><i data-lucide="user-round"></i>Contact: ${o.adviser}</li>${o.contact ? `<li><i data-lucide="mail"></i>${o.contact}</li>` : ""}${o.address ? `<li><i data-lucide="map-pin"></i>${o.address}</li>` : ""}</ul><div class="tile-foot"><button class="btn dark sm" data-do="goInquire:${o.id}">Send inquiry</button></div></article>`).join("")}</div>` },
        { ...goto("inquiries", "Registration Inquiries", "mail"), html: panel("Send an inquiry", "mail", `<form data-form="inquiry"><div class="form-grid">${fld("org", "Organization", { type: "select", opts: ORGS.map((o) => o.name).concat(["Register a new youth organization"]) })}${fld("subject", "Subject", { req: 1 })}${fld("message", "Message", { type: "textarea", req: 1, full: 1 })}</div><div class="actions"><button class="btn dark" type="submit"><i data-lucide="send"></i>Send inquiry</button></div></form>`) +
          `<div style="margin-top:20px">${panel("My inquiries", "inbox", inq.length ? tbl(["Reference", "Organization", "Subject", "Date", "Status"], inq.map((s) => `<tr><td><b>${s.ref}</b></td><td>${esc(s.meta)}</td><td>${esc(s.subject)}</td><td>${fdate(s.date)}</td><td>${badge(s.status)}</td></tr>`).join("")) : empty("mail", "No inquiries yet", "Your questions to organizations will be listed here."))}</div>` }
      ] };
    },

    "voting-station"() {
        const verified = db.verif.status === "Verified";
      const polls = SKVotes.list(), openPolls = polls.filter((p) => SKVotes.isOpen(p));
      const mine = (p) => SKVotes.myVote(p.id, me.email);
      const optName = (p, id) => ((p.options.find((o) => o.id === id)) || {}).label || "";
      const voteCard = (p) => {
        const pick = mine(p);
        return panel(esc(p.title), "vote", `<p class="muted lead">${esc(p.desc)}</p>
          <form data-form="vote"><input type="hidden" name="pid" value="${p.id}">
            <div class="vote-opts" role="radiogroup" aria-label="${esc(p.title)}">${p.options.map((o) => `<label class="vote-opt"><input type="radio" name="opt" value="${o.id}"${pick === o.id ? " checked" : ""}${verified ? " required" : " disabled"}><span><b>${esc(o.label)}</b>${o.desc ? `<small>${esc(o.desc)}</small>` : ""}</span></label>`).join("")}</div>
            <div class="actions"><button class="btn dark" type="submit"${verified ? "" : " disabled"}><i data-lucide="vote"></i>${pick ? "Change my vote" : "Submit my vote"}</button><small class="muted">One vote per resident. You can change it until voting closes.</small></div>
          </form>`, `<span class="badge ${pick ? "ok" : "info"}">${pick ? "You voted" : "Closes " + fdate(p.closes)}</span>`);
      };
      const resultBars = (p) => {
        const t = SKVotes.tally(p.id), top = Math.max.apply(null, p.options.map((o) => t.counts[o.id]));
        const rows = p.options.slice().sort((a, b) => t.counts[b.id] - t.counts[a.id]).map((o) => {
          const n = t.counts[o.id], pct = t.total ? Math.round((n / t.total) * 100) : 0, lead = n === top && n > 0;
          return `<div class="hbar"><div class="hrow"><span>${esc(o.label)}${mine(p) === o.id ? ` <span class="badge plain">Your vote</span>` : ""}${lead ? ` <span class="badge ok">${SKVotes.isOpen(p) ? "Leading" : "Winner"}</span>` : ""}</span><span>${n} vote${n === 1 ? "" : "s"} · ${pct}%</span></div><div class="progress-bar"><span style="width:${pct}%"></span></div></div>`;
        }).join("");
        return panel(esc(p.title), "chart-column", `<div class="hbars">${rows}</div><p class="muted" style="margin-top:14px">${t.total} vote${t.total === 1 ? "" : "s"} cast · ${SKVotes.isOpen(p) ? "Open until " + fdate(p.closes) : "Voting closed"}</p>`, `<span class="badge ${SKVotes.isOpen(p) ? "info" : "plain"}">${SKVotes.isOpen(p) ? "Open" : "Closed"}</span>`);
      };
      const myBox = db.subs.filter((s) => (s.meta || "").indexOf("Feedback box") === 0);
      const noVerify = verified ? "" : `<div class="notice"><i data-lucide="triangle-alert"></i><span>Only verified residents can vote. Verify your account to take part.</span><a class="btn dark sm" href="account-verification.html">Verify now</a></div>`;
      const visible = polls.filter((p) => mine(p) || !SKVotes.isOpen(p));
      return { banner: banner("Voting Station", "Vote for the programs you want the SK to prioritize, and drop your suggestions in the feedback box."), tabs: [
        { ...goto("vote", "Vote", "vote"), html: noVerify + (openPolls.length ? openPolls.map(voteCard).join('<div style="height:20px"></div>') : panel("No open polls", "vote", empty("vote", "No polls are open right now", "Check back soon. The SK posts a new poll before each planning period."))) },
        { ...goto("results", "Results", "chart-column"), html: (visible.length ? visible.map(resultBars).join('<div style="height:20px"></div>') : "") + (openPolls.some((p) => !mine(p)) ? `<div class="notice" style="margin-top:${visible.length ? 20 : 0}px"><i data-lucide="eye-off"></i><span>Results for open polls appear after you vote, so nobody is swayed by the running tally.</span><a class="btn dark sm" href="#vote">Go vote</a></div>` : "") },
        { ...goto("feedback-box", "Feedback Box", "inbox"), html: formTab("box", "Drop something in the box", "inbox", "Share a suggestion or feedback about SK programs. It goes straight to the SK office and appears under My Submissions.",
          fld("kind", "This is a", { type: "select", opts: ["Suggestion", "Feedback"] }) + fld("topic", "About", { type: "select", opts: ["Priority programs", "Activities and events", "Facilities", "Livelihood", "Other"] }) + fld("subject", "Subject", { req: 1, full: 1 }) + fld("message", "Your message", { type: "textarea", req: 1, full: 1 }), "Drop in box") +
          `<div style="margin-top:20px">${panel("Your recent box submissions", "history", myBox.length ? feed(myBox.slice(0, 5).map((x) => `<li><div class="ic"><i data-lucide="${x.type === "Suggestion" ? "lightbulb" : "messages-square"}"></i></div><div><b>${esc(x.subject)}</b><small>${x.ref} · ${fdate(x.date)}</small></div>${badge(x.status)}</li>`)) : empty("inbox", "Nothing in the box yet", "Your suggestions will show up here."))}</div>` }
      ] };
    },

    notifications() {
      const all = inbox();
      return banner("Notifications", "Updates on your registrations, applications and submissions.", (unread() ? `<button class="btn" data-do="readAll"><i data-lucide="check-check"></i>Mark all as read</button>` : "") + (all.length ? `<button class="btn ghost" data-do="clearNotifs"><i data-lucide="trash-2"></i>Clear all</button>` : "")) +
        panel("Inbox", "bell", `<div class="filters"><select data-nfilter aria-label="Filter notifications">${NTYPES.map(([v, l]) => `<option value="${v}"${nview.f === v ? " selected" : ""}>${l}${v === "unread" ? ` (${unread()})` : ""}</option>`).join("")}</select></div><div class="n-list" id="n-list">${nrows()}</div>`);
    },

    "my-submissions"() {
      const c = (st) => db.subs.filter((s) => s.status === st).length;
      return banner("My Submissions", "Everything you've sent to the SK office, with the latest status.") +
        `<div class="stats-grid">${stat("inbox", "Total sent", db.subs.length, "All types")}${stat("hourglass", "Waiting", c("Received") + c("In review"), "Received or in review")}${stat("circle-check", "Resolved", c("Resolved"), "Answered by the SK")}</div>` +
        panel("All submissions", "inbox", `<div class="filters"><input data-filter="q" type="search" placeholder="Search by subject or reference" aria-label="Search submissions" value="${esc(view.q)}"><select data-filter="type" aria-label="Filter by type"><option value="">All types</option>${["Feedback", "Suggestion", "Complaint", "Consultation", "Survey", "Inquiry"].map((t) => `<option${view.type === t ? " selected" : ""}>${t}</option>`).join("")}</select><select data-filter="status" aria-label="Filter by status"><option value="">All statuses</option>${["Received", "In review", "Resolved", "Withdrawn"].map((t) => `<option${view.status === t ? " selected" : ""}>${t}</option>`).join("")}</select></div>` + tbl(["Reference", "Type", "Subject", "Date", "Status", ""], subsRows()));
    }
  };

  /* ---------- Submissions table (filterable without a full redraw) ---------- */
  const view = { q: "", type: "", status: "" };
  function subsRows() {
    const q = view.q.toLowerCase().trim();
    const rows = db.subs.filter((s) => (!view.type || s.type === view.type) && (!view.status || s.status === view.status) && (!q || (s.subject + " " + s.ref).toLowerCase().includes(q)));
    return rows.length ? rows.map((s) => `<tr><td><b>${s.ref}</b></td><td>${s.type}</td><td>${esc(s.subject)}</td><td>${fdate(s.date)}</td><td>${badge(s.status)}</td><td class="row-actions"><button class="icon-act" data-do="view:${s.ref}" title="View" aria-label="View"><i data-lucide="eye"></i></button>${s.status === "Received" ? `<button class="icon-act danger" data-do="withdraw:${s.ref}" title="Withdraw" aria-label="Withdraw"><i data-lucide="undo-2"></i></button>` : ""}</td></tr>`).join("") : `<tr><td colspan="6" class="empty-row">No submissions match your filters.</td></tr>`;
  }

  /* ---------- Create a submission ---------- */
  function submit(type, pre, subject, body, meta) {
    const s = { ref: ref(pre), type, subject, body, meta, date: day(0), status: "Received" };
    db.subs.unshift(s);
    notify(`${type} received: ${subject}. Reference ${s.ref}.`, "inbox", "my-submissions.html", "submission", `new ${type.toLowerCase()} “${subject}” (${s.ref})`);
    save(); pushSubs(); draw(); ok(`${type} sent`, `Your reference number is ${s.ref}. You can follow it under My Submissions.`);
  }

  /* ---------- Form handlers ---------- */
  const FORMS = {
    feedback: (d) => submit("Feedback", "FB", d.subject, d.message, `${d.topic} · rated ${d.rating}/5`),
    suggestion: (d) => submit("Suggestion", "SG", d.title, d.details, d.category),
    complaint: (d) => submit("Complaint", "CP", d.subject, d.details, [d.category, d.where, d.anon ? "name withheld" : ""].filter(Boolean).join(" · ")),
    consult: (d) => { const c = CONSULTS.find((x) => x.id === d.cid); if (!c) return warn("Choose a consultation first.", "Pick a consultation"); submit("Consultation", "YC", "Views on: " + c.title, d.views, c.title); },
    survey: (d) => {
      const sv = SURVEYS.find((x) => x.id === d.sid);
      if (!sv) return oops("That survey is no longer open.", "Survey closed");
      if (db.surveys.includes(sv.id)) return warn("You already answered this survey. Thank you!", "Already submitted");
      const answers = sv.qs.map((q, i) => ({ q: q.q, a: d["q" + i] || "" }));
      if (answers.some((a) => !a.a)) return warn("Please answer every question before you submit.", "Almost there");
      cloud(({ F, DB, user }) => F.setDoc(F.doc(DB, "SurveyResponses", sv.id + "__" + user.uid), { sid: sv.id, surveyTitle: sv.title, uid: user.uid, email: me.email.toLowerCase(), name: me.name, answers, createdAt: F.serverTimestamp() })
        .then(() => { notify(`Your answers to “${sv.title}” were recorded. Thank you!`, "clipboard-check", "community-participation.html#surveys", "submission"); ok("Survey submitted", `Thank you for answering “${sv.title}”.`); })
        .catch((e) => fail(e, "Couldn't submit your survey")));
    },
    inquiry: (d) => submit("Inquiry", "IQ", d.subject, d.message, d.org),
    box: (d) => submit(d.kind, d.kind === "Suggestion" ? "SG" : "FB", d.subject, d.message, `Feedback box · ${d.topic}`),
    vote(d) {
      if (db.verif.status !== "Verified") return warn("Only verified residents can vote. Verify your account first.", "Verification needed");
      const poll = SKVotes.get(d.pid);
      if (!poll || !SKVotes.isOpen(poll)) return warn("Voting for this poll has closed.", "Poll closed");
      if (!d.opt) return warn("Choose one option to vote.", "Pick an option");
      const had = SKVotes.myVote(poll.id);
      if (had === d.opt) return warn("That is already your vote.", "No change");
      const pick = (poll.options.find((o) => o.id === d.opt) || {}).label || "";
      cloud(({ F, DB, user }) => {
        const r = F.doc(DB, "Votes", poll.id + "__" + user.uid);
        (had ? F.updateDoc(r, { optionId: d.opt, updatedAt: F.serverTimestamp() }) : F.setDoc(r, { pid: poll.id, uid: user.uid, optionId: d.opt, createdAt: F.serverTimestamp(), updatedAt: F.serverTimestamp() }))
          .then(() => { notify(`Your vote in “${poll.title}” was ${had ? "changed to" : "recorded:"} ${pick}.`, "vote", "voting-station.html#results", "vote"); location.hash = "results"; ok(had ? "Vote updated" : "Vote recorded", `You voted for “${pick}”. Thank you!`); })
          .catch((e) => fail(e, "Couldn't record your vote"));
      });
    },
    register(d) {
      const e = ALLEV.find((x) => x.id === d.event);
      if (!e) return warn("Choose an activity first.", "Pick an activity");
      if (db.verif.status !== "Verified") return warn("Only verified residents can register for activities. Verify your account first.", "Verification needed");
      if (e.status === "Cancelled" || e.closed) return warn("Sign-ups for this activity are closed.", "Registration closed");
      if (e.date < day(0)) return warn("This activity already took place.", "Too late");
      if (myReg(e.id)) return warn("You're already registered for this activity.", "Already registered");
      const full = slotsLeft(e) === 0, status = full ? "Waitlisted" : "Confirmed", prior = db.regs.find((r) => r.eid === e.id);
      cloud(({ F, DB, user }) => {
        const id = e.id + "__" + user.uid, regRef = F.doc(DB, "EventRegistrations", id), batch = F.writeBatch(DB);
        const extra = { phone: String(d.phone || "").slice(0, 30), shirt: String(d.shirt || "").slice(0, 5), note: String(d.note || "").slice(0, 300) };
        if (prior) batch.update(regRef, { status, ...extra, updatedAt: F.serverTimestamp() });
        else batch.set(regRef, { eid: e.id, eventTitle: e.title, uid: user.uid, email: me.email.toLowerCase(), name: me.name, ...extra, status, createdAt: F.serverTimestamp(), updatedAt: F.serverTimestamp() });
        if (!full) batch.set(F.doc(DB, "EventSeats", id), { eid: e.id, uid: user.uid, createdAt: F.serverTimestamp() });
        batch.commit().then(() => {
          notify(`${full ? "You're on the waitlist for" : "You're confirmed for"} ${e.title}.`, "calendar-check", "activities-events.html#registrations", "event", `${full ? "joined the waitlist for" : "registered for"} ${e.title}`);
          location.hash = "registrations";
          ok(full ? "Added to the waitlist" : "Registration confirmed", full ? `${e.title} is full. We'll tell you if a slot opens.` : `You're in for ${e.title} on ${fdate(e.date)}.`);
        }).catch((err) => fail(err, "Couldn't register you"));
      });
    },
    apply(d, f) {
      const p = ALLPROG.find((x) => x.id === d.pid);
      if (!p) return warn("Choose a program first.", "Pick a program");
      if (db.verif.status !== "Verified") return warn("Only verified residents can apply. Verify your account first.", "Verification needed");
      if (p.status !== "Open" || (p.deadline && p.deadline < day(0))) return warn("Applications for this program are closed.", "Applications closed");
      if (db.apps.some((a) => a.pid === p.id && !a.withdrawn)) return warn("You already have an application for this program. Check Application Tracking.", "Already applied");
      const files = $$("input[type=file]", f).flatMap((i) => Array.from(i.files)).map((x) => ({ name: x.name.slice(0, 120), size: x.size })).slice(0, 10);
      const refNo = "AP-" + Date.now().toString(36).toUpperCase().slice(-6);
      cloud(({ F, DB, user }) => F.addDoc(F.collection(DB, "ProgramApplications"), { ref: refNo, pid: p.id, programName: p.name, uid: user.uid, email: me.email.toLowerCase(), name: me.name, reason: String(d.reason || "").slice(0, 1500), docs: files, stage: 0, result: "", withdrawn: false, createdAt: F.serverTimestamp(), updatedAt: F.serverTimestamp() })
        .then(() => { notify(`Application ${refNo} for ${p.name} was submitted.`, "file-check", "youth-programs.html#tracking", "program", `submitted application ${refNo} for ${p.name}`); location.hash = "tracking"; ok("Application submitted", `Your reference number is ${refNo}. Follow it under Application Tracking.`); })
        .catch((e) => fail(e, "Couldn't submit your application")));
    },
    profile(d) {
      const name = String(d.name || "").trim();
      if (name.length < 2) return warn("Please enter your full name.", "Name needed");
      if (d.phone && !/^[0-9+()\-\s]{7,20}$/.test(d.phone)) return warn("That mobile number doesn't look right.", "Check your number");
      if (d.birthdate && d.birthdate > day(0)) return warn("Your birthdate can't be in the future.", "Check your birthdate");
      const patch = { name, phone: d.phone || "", birthdate: d.birthdate || "", sex: d.sex || "", purok: d.purok || "", address: String(d.address || "").slice(0, 200), occupation: String(d.occupation || "").slice(0, 120) };
      cloud(({ F, DB, user }) => F.updateDoc(F.doc(DB, "Users", user.uid), { ...patch, updatedAt: F.serverTimestamp(), updatedBy: user.uid })
        .then(() => {
          Object.assign(db.profile, patch); me.name = name; if (window.SKAuth) SKAuth.update({ name, phone: patch.phone, purok: patch.purok });
          $$("[data-user=name]").forEach((n) => (n.textContent = name));
          notify("Your profile was updated.", "user-round-check", "my-profile.html", "account"); draw(); ok("Profile saved", "Your details were updated.");
        }).catch((e) => fail(e, "Couldn't save your profile")));
    },
    async verify(d, f) {
      const input = f.querySelector("input[name=idPhoto]"), file = input && input.files && input.files[0];
      if (!file) return warn("Please attach a clear photo of your ID.", "ID photo needed");
      let photo;
      try { photo = await imgData(file, 1100, 0.72); if (photo.length > 380000) photo = await imgData(file, 800, 0.6); }
      catch (e) { return oops(e.message, "Check your photo"); }
      if (photo.length > 390000) return oops("That photo is too large even after shrinking it. Try a smaller picture.", "Photo too large");
      cloud(({ F, DB, user }) => {
        const r = F.doc(DB, "Verifications", user.uid), base = { idType: d.idType, idNo: String(d.idNo || "").trim().slice(0, 60), idPhoto: photo, status: "Pending", note: "", updatedAt: F.serverTimestamp() };
        const op = vdoc && vdoc.status === "Rejected" ? F.updateDoc(r, base) : F.setDoc(r, { uid: user.uid, email: me.email.toLowerCase(), name: me.name, ...base, createdAt: F.serverTimestamp() });
        op.then(() => { notify("Your ID was submitted. The SK office will review it within 2 working days.", "badge-check", "account-verification.html", "account", `submitted an ID for verification (${d.idType})`); ok("Submitted for review", "The SK office usually replies within 2 working days."); })
          .catch((e) => fail(e, "Couldn't submit your ID"));
      });
    }
  };

  /* A photo (ID or similar) shrunk to a JPEG data-URL so it fits in a Firestore document */
  function imgData(file, max, q) {
    return new Promise((resolve, reject) => {
      if (!/^image\/(jpeg|png|webp)$/.test(file.type)) return reject(new Error("Please upload your ID as a photo (JPG, PNG or WebP), not a PDF."));
      if (file.size > 12 * 1024 * 1024) return reject(new Error("That file is over 12 MB. Please choose a smaller photo."));
      const url = URL.createObjectURL(file), img = new Image();
      img.onload = () => {
        const k = Math.min(1, max / Math.max(img.width, img.height)), c = document.createElement("canvas");
        c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
        const g = c.getContext("2d"); g.fillStyle = "#fff"; g.fillRect(0, 0, c.width, c.height); g.drawImage(img, 0, 0, c.width, c.height);
        URL.revokeObjectURL(url); resolve(c.toDataURL("image/jpeg", q));
      };
      img.onerror = () => { URL.revokeObjectURL(url); reject(new Error("That file doesn't look like a valid image.")); };
      img.src = url;
    });
  }
  function squarePhoto(file, size) {
    return new Promise((resolve, reject) => {
      if (!/^image\/(jpeg|png|webp)$/.test(file.type)) return reject(new Error("Please choose a JPG, PNG or WebP image."));
      if (file.size > 5 * 1024 * 1024) return reject(new Error("That image is over 5 MB. Please choose a smaller one."));
      const url = URL.createObjectURL(file), img = new Image();
      img.onload = () => {
        const c = document.createElement("canvas"); c.width = c.height = size;
        const side = Math.min(img.width, img.height), sx = (img.width - side) / 2, sy = (img.height - side) / 2, g = c.getContext("2d");
        g.fillStyle = "#fff"; g.fillRect(0, 0, size, size); g.drawImage(img, sx, sy, side, side, 0, 0, size, size);
        URL.revokeObjectURL(url); resolve(c.toDataURL("image/jpeg", 0.85));
      };
      img.onerror = () => { URL.revokeObjectURL(url); reject(new Error("That file doesn't look like a valid image.")); };
      img.src = url;
    });
  }

  /* ---------- Profile photo: crop to a square, shrink, store ---------- */
  function savePhotoCloud(url, done) {
    cloud(({ F, DB, user }) => F.updateDoc(F.doc(DB, "Users", user.uid), { photoURL: url, updatedAt: F.serverTimestamp(), updatedBy: user.uid })
      .then(() => done && done()).catch((e) => fail(e, "Couldn't save the photo")));
  }
  async function savePhoto(file) {
    let url;
    try { url = await squarePhoto(file, 256); } catch (e) { return oops(e.message, "Check your photo"); }
    savePhotoCloud(url, () => { if (window.SKAuth) SKAuth.setPhoto(url); notify("Your profile photo was updated.", "image", "my-profile.html", "account"); draw(); ok("Profile photo updated", "Your new photo now shows in the header too."); });
  }

  /* ---------- Button actions ---------- */
  const jump = (hash, field, value) => { location.hash = hash; const el = field && $(field); if (el) { el.value = value; el.focus({ preventScroll: true }); } };
  function printCertificate(h) {
    if (!h || h.status !== "Attended") return;
    const w = window.open("", "_blank");
    if (!w) return warn("Please allow pop-ups for this site so we can open your certificate.", "Pop-up blocked");
    w.document.write(`<!doctype html><html><head><meta charset="utf-8"><title>Certificate of Participation</title><style>@page{size:landscape;margin:0}body{margin:0;font-family:Georgia,serif;color:#1d2b12;display:grid;place-items:center;min-height:100vh;background:#fff}.c{box-sizing:border-box;width:94vw;max-width:1000px;border:10px double #225808;padding:56px 40px;text-align:center}h1{margin:6px 0;font-size:40px;color:#225808}p{margin:10px 0;font-size:18px}.n{font-size:36px;margin:22px 0;border-bottom:2px solid #225808;display:inline-block;padding:0 30px 6px}small{color:#56664a}</style></head><body><div class="c"><small>Sangguniang Kabataan</small><h1>Certificate of Participation</h1><p>This certifies that</p><div class="n">${esc(me.name)}</div><p>attended <b>${esc(h.title)}</b><br>held on ${esc(fdate(h.date))}${h.venue ? " at " + esc(h.venue) : ""}.</p><p><small>Issued ${esc(fdate(day(0)))} through the SK Project Monitor Resident Portal.</small></p></div><script>setTimeout(function(){window.print()},300)<\/script></body></html>`);
    w.document.close();
  }
  const ACT = {
    goRegister: (id) => jump("register", "#pane-register select[name=event]", id),
    goApply: (id) => jump("applications", "#pane-applications select[name=pid]", id),
    goReq: (id) => { jump("requirements"); const d = $("#req-" + id); if (d) { d.open = true; d.scrollIntoView({ block: "center" }); } },
    goInquire: (id) => jump("inquiries", "#pane-inquiries select[name=org]", (ORGS.find((o) => o.id === id) || {}).name),
    join: (id) => {
      const c = CONSULTS.find((x) => x.id === id); if (!c) return;
      if (db.joined.includes(id)) return warn("You already joined this consultation.", "Already joined");
      cloud(({ F, DB, user }) => F.setDoc(F.doc(DB, "ConsultationJoins", id + "__" + user.uid), { cid: id, title: c.title, uid: user.uid, email: me.email.toLowerCase(), name: me.name, createdAt: F.serverTimestamp() })
        .then(() => { notify(`You joined the consultation “${c.title}”.`, "users-round", "community-participation.html#consultations", "submission", `joined the consultation “${c.title}”`); ok("You're in", `See you at “${c.title}” on ${fdate(c.date)}.`); })
        .catch((e) => fail(e, "Couldn't join the consultation")));
    },
    leave: async (id) => {
      const c = CONSULTS.find((x) => x.id === id) || {};
      if (!(await ask("Cancel your spot?", `You'll no longer be listed for “${c.title || "this consultation"}”.`, "Yes, cancel my spot"))) return;
      cloud(({ F, DB, user }) => F.deleteDoc(F.doc(DB, "ConsultationJoins", id + "__" + user.uid))
        .then(() => { notify(`You cancelled your spot in “${c.title}”.`, "user-round-x", "community-participation.html#consultations", "submission"); ok("Spot cancelled", "You can join again any time before the consultation."); })
        .catch((e) => fail(e, "Couldn't cancel")));
    },
    cancelReg: async (i) => {
      const r = db.regs[+i], e = r && ALLEV.find((x) => x.id === r.eid); if (!r || !e) return;
      if (!(await ask("Cancel your registration?", `You'll give up your ${r.status === "Waitlisted" ? "waitlist spot" : "slot"} for “${e.title}”.`, "Yes, cancel it"))) return;
      cloud(({ F, DB, user }) => {
        const b = F.writeBatch(DB);
        b.update(F.doc(DB, "EventRegistrations", r.id), { status: "Cancelled", updatedAt: F.serverTimestamp() });
        if (r.status === "Confirmed") b.delete(F.doc(DB, "EventSeats", r.eid + "__" + user.uid));
        b.commit().then(() => { notify(`You cancelled your registration for ${e.title}.`, "calendar-x", "activities-events.html#registrations", "event", `cancelled registration for ${e.title}`); ok("Registration cancelled", `Your registration for “${e.title}” was cancelled.`); })
          .catch((err) => fail(err, "Couldn't cancel"));
      });
    },
    removePhoto: async () => {
      if (!(await ask("Remove your profile photo?", "Your initials will show instead.", "Yes, remove it"))) return;
      savePhotoCloud("", () => { if (window.SKAuth) SKAuth.setPhoto(""); draw(); ok("Photo removed", "Your profile photo was removed."); });
    },
    cert: (i) => printCertificate(db.history[+i]),
    withdrawApp: async (i) => {
      const a = db.apps[+i]; if (!a) return;
      if (!(await ask(`Withdraw application ${a.ref}?`, "The SK office will stop reviewing it.", "Yes, withdraw it"))) return;
      cloud(({ F, DB }) => F.updateDoc(F.doc(DB, "ProgramApplications", a.id), { withdrawn: true, updatedAt: F.serverTimestamp() })
        .then(() => { notify(`You withdrew application ${a.ref} for ${progName(a.pid)}.`, "file-x", "youth-programs.html#tracking", "program", `withdrew application ${a.ref} for ${progName(a.pid)}`); ok("Application withdrawn", `${a.ref} was withdrawn.`); })
        .catch((e) => fail(e, "Couldn't withdraw")));
    },
    withdraw: async (r) => {
      const sb = db.subs.find((x) => x.ref === r); if (!sb) return;
      if (!(await ask(`Withdraw ${sb.ref}?`, "The SK office will no longer act on it.", "Yes, withdraw it"))) return;
      cloud(({ F, DB }) => F.updateDoc(F.doc(DB, "Feedback", fid(sb)), { status: "Withdrawn" })
        .then(() => { sb.status = "Withdrawn"; save(); notify(`You withdrew ${sb.ref}: ${sb.subject}.`, "undo-2", "my-submissions.html", "submission", `withdrew ${sb.ref} (${sb.subject})`); draw(); ok("Submission withdrawn", `${sb.ref} was withdrawn.`); })
        .catch((e) => fail(e, "Couldn't withdraw")));
    },
    read: (id) => { const n = inbox().find((x) => x.id === id); if (!n) return; N.markRead(me.email, id, true); if (n.href) location.href = n.href; },
    toggleRead: (id) => { const n = inbox().find((x) => x.id === id); if (n) { N.markRead(me.email, id, !n.read); toast(n.read ? "Marked as unread." : "Marked as read."); } },
    delNotif: (id) => { N.remove(me.email, id); toast("Notification removed."); },
    clearNotifs: async () => {
      if (!(await ask("Delete all your notifications?", "This only clears your own list.", "Yes, delete all"))) return;
      N.clear(me.email, "resident"); toast("Notifications cleared.");
    },
    readAll: () => { N.markAll(me.email, "resident"); toast("All notifications marked as read."); },
    view(r) {
      const sb = db.subs.find((x) => x.ref === r), dlg = $("#sub-dlg"); if (!sb) return;
      dlg.innerHTML = `<div class="dlg"><div><h3>${esc(sb.subject)}</h3><span class="muted">${sb.ref} · ${sb.type} · ${fdate(sb.date)}</span></div>${badge(sb.status)}${sb.meta ? `<span class="muted">${esc(sb.meta)}</span>` : ""}<div class="box">${esc(sb.body)}</div>${sb.reply ? `<div><b>Reply from the SK office</b></div><div class="box reply">${esc(sb.reply)}</div>` : `<p class="muted">No reply yet. The SK office usually answers within 5 working days.</p>`}<div class="actions"><button class="btn dark sm" data-do="close">Close</button></div></div>`;
      dlg.showModal();
    },
    close: () => $("#sub-dlg").close()
  };

  document.addEventListener("submit", (e) => { const f = e.target.closest("form[data-form]"); if (!f) return; e.preventDefault(); FORMS[f.dataset.form](Object.fromEntries(new FormData(f)), f); });
  document.addEventListener("click", (e) => { const b = e.target.closest("[data-do]"); if (!b) return; const [a, ...rest] = b.dataset.do.split(":"); if (ACT[a]) ACT[a](rest.join(":"), b); });
  document.addEventListener("input", (e) => {
    const t = e.target;
    if (t.matches("[data-filter]")) { view[t.dataset.filter] = t.value; const tb = $("table tbody"); if (tb) { tb.innerHTML = subsRows(); icons(); } }
    if (t.id === "org-q") { const q = t.value.toLowerCase().trim(); $$("#org-cards .tile").forEach((c) => (c.hidden = q && !c.dataset.text.includes(q))); }
  });
  document.addEventListener("change", (e) => { const t = e.target; if (t.matches("[data-nfilter]")) { nview.f = t.value; const l = $("#n-list"); if (l) { l.innerHTML = nrows(); icons(); } return; } if (t.id === "photo-file" && t.files[0]) { savePhoto(t.files[0]); t.value = ""; return; } if (t.matches(".dropzone input[type=file]") && t.files[0]) t.closest(".dropzone").querySelector("span").textContent = t.files[0].name; });

  /* ---------- Render + tabs + chrome sync ---------- */
  let curTab = "";
  function draw() {
    dirty = false; pendingDraw = false;
    const p = PAGES[page] ? PAGES[page]() : "";
    const dlg = $("#sub-dlg") || Object.assign(document.body.appendChild(document.createElement("dialog")), { id: "sub-dlg" });
    if (typeof p === "string") app.innerHTML = p;
    else app.innerHTML = p.banner + `<nav class="subtabs" aria-label="Sections">${p.tabs.map((t) => `<a href="#${t.id}" data-tab="${t.id}"><i data-lucide="${t.icon}"></i>${t.label}</a>`).join("")}</nav>` + p.tabs.map((t) => `<section class="tab-pane" id="pane-${t.id}" hidden>${t.html}</section>`).join("");
    icons(); show();
  }
  function show() {
    const panes = $$(".tab-pane");
    if (panes.length) {
      let id = location.hash.slice(1);
      if (!panes.some((p) => p.id === "pane-" + id)) id = panes[0].id.slice(5);
      curTab = id;
      panes.forEach((p) => (p.hidden = p.id !== "pane-" + id));
      $$(".subtabs a").forEach((a) => { const on = a.dataset.tab === id; a.classList.toggle("on", on); on ? a.setAttribute("aria-current", "page") : a.removeAttribute("aria-current"); });
    }
    sync();
  }
  function sync() {
    // sidebar: highlight the sub-link for the open tab only
    $$("#sidebar-links a").forEach((a) => {
      if (a.dataset.page !== page) return;
      const h = (a.getAttribute("href").split("#")[1] || "");
      const on = !curTab || h === curTab;
      a.classList.toggle("active", on); on ? a.setAttribute("aria-current", "page") : a.removeAttribute("aria-current");
    });
    // breadcrumb + title
    const tab = $(".subtabs a.on"), crumb = $(".crumbs nav b");
    if (tab && crumb) crumb.textContent = tab.textContent.trim();
    // unread counts, verification status, header notification list
    if (N) N.bindHeader();
    const sv = $("#side-verif"); if (sv) sv.textContent = db.verif.status;
    icons();
  }

  /* ---------- Firestore sync: my submissions <-> the admin's "Feedback" collection ----------
     • New submissions are saved to Feedback/<email>__<ref> (the admin sees them in Feedback Management; the matching alert goes to the Notifications collection).
     • The admin's status changes and replies come back here live, so My Submissions always shows the latest. */
  const CAT = { Feedback: "Suggestion", Suggestion: "Suggestion", Complaint: "Concern", Inquiry: "Question", Consultation: "Other", Survey: "Other" };   // the only categories your Firestore rules accept
  const TO_ADMIN = { Received: "Pending", "In review": "In Action", Resolved: "Answered", Withdrawn: "Withdrawn" };
  const TO_RES = { Pending: "Received", "In Action": "In review", Answered: "Resolved", Withdrawn: "Withdrawn" };
  const fid = (s) => (me.email + "__" + s.ref).toLowerCase().replace(/[^a-z0-9_-]/g, "_");
  const ymd = (t) => `${t.getFullYear()}-${pad(t.getMonth() + 1)}-${pad(t.getDate())}`;
  const sending = new Set();   // refs being uploaded right now (kept in memory only)
  function pushSubs() {
    if (!N) return;
    N.cloudReady(({ F, DB }) => db.subs.filter((s) => !s.synced && !sending.has(s.ref)).forEach((s) => {
      sending.add(s.ref);
      const anon = /name withheld/.test(s.meta || ""), cat = CAT[s.type] || "Other";
      F.setDoc(F.doc(DB, "Feedback", fid(s)), { sender: (anon ? "Anonymous" : me.name).slice(0, 80), email: me.email.toLowerCase(), category: cat, type: s.type, ref: s.ref, subject: String(s.subject).slice(0, 150), message: String(s.body).slice(0, 2000), meta: String(s.meta || "").slice(0, 300), status: TO_ADMIN[s.status] || "Pending", source: "resident", createdAt: F.serverTimestamp() })
        .then(() => { s.synced = true; sending.delete(s.ref); save(); })
        .catch((e) => { sending.delete(s.ref); console.warn("[resident] could not send " + s.ref + " to the SK office:", e && e.code || e); toast(`${s.ref} is saved on this device but couldn't reach the SK office yet. We'll retry.`, "warning"); });
    }));
  }
  function pullSubs() {
    if (!N) return;
    N.cloudReady(({ F, DB, user }) => {
      F.onSnapshot(F.query(F.collection(DB, "Feedback"), F.where("email", "==", me.email.toLowerCase())), (snap) => {
        let changed = false;
        snap.docs.forEach((d) => {
          const x = d.data(), st = TO_RES[x.status] || "Received";
          let s = db.subs.find((q) => q.ref === x.ref);
          if (!s) { s = { ref: x.ref, type: x.type || "Feedback", subject: x.subject || "", body: x.message || "", meta: x.meta || "", date: ymd(x.createdAt && x.createdAt.toDate ? x.createdAt.toDate() : new Date()), status: st, synced: true }; db.subs.push(s); changed = true; }
          if (!s.synced) { s.synced = true; changed = true; }
          if (s.status !== st) { s.status = st; changed = true; }
          if ((x.reply || "") !== (s.reply || "")) { s.reply = x.reply || ""; changed = true; }
        });
        if (changed) { db.subs.sort((a, b) => (a.date < b.date ? 1 : -1)); save(); if (page === "my-submissions" || page === "dashboard") draw(); }
      }, () => {});
      // the resident's own Users document: verified flag, profile details and photo
      F.onSnapshot(F.doc(DB, "Users", user.uid), (s) => {
        const u = s.exists() ? s.data() : null;
        userVerified = !!(u && u.verified === true);
        if (u) syncProfile(u);
        applyVerif(); refresh();
      }, () => {});
    });
  }
  pushSubs(); pullSubs();

  /* ---------- Live Firestore data ---------- */
  const clean = (v) => String(v == null ? "" : v).replace(/[<>]/g, "");          // text from the SK office is shown as plain text
  const cloud = (fn) => { if (!N) return oops("The data layer didn't load. Please refresh the page.", "Couldn't connect"); return N.cloudReady(fn); };
  const fail = (e, title) => {
    console.warn("[resident]", e && e.code || e);
    const denied = e && e.code === "permission-denied";
    return oops(denied ? (db.verif.status !== "Verified" ? "Your account needs to be verified by the SK office before you can do this." : "The SK office hasn't allowed that action.") : "We couldn't save that. Check your internet connection and try again.", title || "Couldn't save");
  };
  const tsYmd = (t) => ymd(t && t.toDate ? t.toDate() : new Date());
  const softDraw = () => { if (dirty) { pendingDraw = true; return; } draw(); };   // never wipe a form while someone is typing
  document.addEventListener("input", (e) => { if (e.target.closest && e.target.closest("#app form")) dirty = true; });
  let tRefresh = 0;
  const refresh = () => { clearTimeout(tRefresh); tRefresh = setTimeout(() => { reminders(); softDraw(); sync(); }, 60); };

  const applyVerif = () => {
    const st = userVerified ? "Verified" : vdoc ? (vdoc.status === "Pending" ? "Pending review" : vdoc.status === "Verified" ? "Verified" : "Unverified") : "Unverified", was = db.verif.status;
    db.verif = { status: st, idType: vdoc ? vdoc.idType || "" : "", idNo: vdoc ? vdoc.idNo || "" : "", note: vdoc && vdoc.status === "Rejected" && !userVerified ? vdoc.note || "" : "", rejected: !!(vdoc && vdoc.status === "Rejected" && !userVerified) };
    if (st === "Verified" && was !== "Verified") { if (window.SKAuth) SKAuth.update({ verified: true }); if (was) toast("Your account is verified. You can now join events, apply to programs and vote."); }
  };
  const syncProfile = (u) => {
    ["name", "phone", "birthdate", "sex", "purok", "address", "occupation"].forEach((k) => { if (u[k] != null && u[k] !== "") db.profile[k] = u[k]; });
    if (u.name) me.name = u.name;
    if (window.SKAuth && SKAuth.photo) {
      if (u.photoURL && SKAuth.photo() !== u.photoURL) SKAuth.setPhoto(u.photoURL);
      else if (!u.photoURL && SKAuth.photo()) savePhotoCloud(SKAuth.photo());     // a photo set on this device earlier: keep it in the account
    }
  };
  const rebuildHistory = () => {
    db.history = db.regs.filter((r) => r.status === "Attended" || r.status === "Absent").map((r) => { const e = ALLEV.find((x) => x.id === r.eid) || {}; return { title: e.title || r.title || "Activity", date: e.date || r.date, venue: e.venue || "", status: r.status }; })
      .sort((a, b) => (a.date < b.date ? 1 : -1));
  };

  if (N) N.cloudReady(({ F, DB, user }) => {
    myUid = user.uid;
    const col = (n) => F.collection(DB, n), mine = (n) => F.query(col(n), F.where("uid", "==", user.uid));
    const watch = (q, fn, label) => F.onSnapshot(q, (snap) => { fn(snap.docs.map((d) => ({ id: d.id, ...d.data() }))); refresh(); }, (e) => console.warn("[resident] " + label + ": " + (e && e.code || e)));
    const byDate = (a, b) => String(a.date).localeCompare(String(b.date));

    watch(col("Events"), (rows) => {
      ALLEV = rows.map((e) => ({ id: e.id, title: clean(e.title), cat: clean(e.cat || "Activity"), date: e.date || "", time: clean(e.time), venue: clean(e.venue), cap: +e.cap || 0, status: e.status || "Open", closed: e.status === "Closed" }));
      EVENTS = ALLEV.filter((e) => e.status !== "Cancelled" && e.date >= day(0)).sort(byDate);
      rebuildHistory();
    }, "Events");
    watch(col("EventSeats"), (rows) => { SEATS = {}; rows.forEach((r) => { SEATS[r.eid] = (SEATS[r.eid] || 0) + 1; }); }, "EventSeats");
    watch(col("Programs"), (rows) => {
      ALLPROG = rows.map((p) => ({ id: p.id, name: clean(p.name), icon: /^[a-z0-9-]{2,30}$/.test(p.icon || "") ? p.icon : "graduation-cap", ages: clean(p.ages), slots: +p.slots || 0, deadline: p.deadline || "", desc: clean(p.desc), reqs: (p.reqs || []).map(clean), status: p.status || "Open" }));
      PROGRAMS = ALLPROG.filter((p) => p.status === "Open" && (!p.deadline || p.deadline >= day(0))).sort((a, b) => String(a.deadline).localeCompare(String(b.deadline)));
    }, "Programs");
    watch(F.query(col("YouthOrganizations"), F.where("status", "in", ["Active", "Registered"])), (rows) => {
      ORGS = rows.map((o) => ({ id: o.id, name: clean(o.name), focus: clean(o.orgType || "Youth group"), adviser: clean(o.contactPerson || "SK office"), contact: clean(o.contactDetails), address: clean(o.address) })).sort((a, b) => a.name.localeCompare(b.name));
    }, "YouthOrganizations");
    watch(col("Consultations"), (rows) => {
      CONSULTS = rows.filter((c) => c.status !== "Closed").map((c) => ({ id: c.id, title: clean(c.title), date: c.date || "", venue: clean(c.venue), mode: clean(c.mode || "In person") })).sort(byDate);
    }, "Consultations");
    watch(col("Surveys"), (rows) => {
      SURVEYS = rows.filter((x) => x.status === "Open").map((x) => ({ id: x.id, title: clean(x.title), mins: +x.mins || 2, qs: (x.qs || []).map((q) => ({ q: clean(q.q), o: (q.o || []).map(clean) })) }));
    }, "Surveys");
    watch(col("Polls"), (rows) => {
      POLLS = rows.map((p) => ({ id: p.id, title: clean(p.title), desc: clean(p.desc), closes: p.closes || "", status: p.status || "Open", options: (p.options || []).map((o) => ({ id: o.id, label: clean(o.label), desc: clean(o.desc) })) })).sort((a, b) => String(b.closes).localeCompare(String(a.closes)));
    }, "Polls");
    watch(col("Votes"), (rows) => { VOTES = rows; }, "Votes");

    watch(mine("EventRegistrations"), (rows) => {
      db.regs = rows.map((r) => ({ id: r.id, eid: r.eid, title: r.eventTitle, date: tsYmd(r.createdAt), status: r.status, shirt: r.shirt || "", phone: r.phone || "" })).sort((a, b) => (a.date < b.date ? 1 : -1));
      rebuildHistory();
    }, "EventRegistrations");
    watch(mine("ProgramApplications"), (rows) => {
      db.apps = rows.map((a) => ({ id: a.id, ref: a.ref, pid: a.pid, date: tsYmd(a.createdAt), stage: +a.stage || 0, result: a.result || "", withdrawn: !!a.withdrawn })).sort((a, b) => (a.date < b.date ? 1 : -1));
    }, "ProgramApplications");
    watch(mine("ConsultationJoins"), (rows) => { db.joined = rows.map((r) => r.cid); }, "ConsultationJoins");
    watch(mine("SurveyResponses"), (rows) => { db.surveys = rows.map((r) => r.sid); }, "SurveyResponses");
    F.onSnapshot(F.doc(DB, "Verifications", user.uid), (snap) => { vdoc = snap.exists() ? snap.data() : null; applyVerif(); refresh(); }, (e) => console.warn("[resident] Verifications: " + (e && e.code || e)));
  });

  /* ---------- Reminders (sent once each, de-duplicated by key) ---------- */
  function reminders() {
    if (!N) return;
    if (!me.verified && db.verif.status !== "Verified") N.push(me.email, { key: "welcome", icon: "hand-heart", type: "account", href: "account-verification.html", text: "Welcome to the Resident Portal. Verify your account to join events, apply to programs and vote." });
    db.regs.filter((r) => r.status === "Confirmed").forEach((r) => {
      const e = ALLEV.find((x) => x.id === r.eid); if (!e || !e.date) return;
      const left = Math.round((new Date(e.date + "T00:00:00") - new Date(day(0) + "T00:00:00")) / 864e5);
      if (left >= 0 && left <= 3) N.push(me.email, { key: "rem-ev-" + e.id, icon: "alarm-clock", type: "event", href: "activities-events.html#registrations", text: `Reminder: ${e.title} is ${left === 0 ? "today" : left === 1 ? "tomorrow" : "in " + left + " days"} at ${e.time}, ${e.venue}.` });
    });
    if (db.verif.status === "Verified") SKVotes.list().filter((p) => SKVotes.isOpen(p) && !SKVotes.myVote(p.id)).forEach((p) => {
      N.push(me.email, { key: "poll-open-" + p.id, icon: "vote", type: "vote", href: "voting-station.html", text: `Voting is open: “${p.title}”. Cast your vote before ${fdate(p.closes)}.` });
    });
  }
  if (N) N.onChange(() => { if (page === "notifications" || page === "dashboard") draw(); });

  draw();
  window.addEventListener("hashchange", () => { dirty = false; if (pendingDraw) draw(); else show(); });
  document.addEventListener("sk:ready", sync);
})();