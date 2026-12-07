/* SK Project Monitor – Resident module (demo: data lives in localStorage, no backend yet)
   Load order on every resident page: Script/session.js → Script/notifications.js → Script/resident.js → Script/admin-core.js */
(function () {
  "use strict";
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));
  const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const pad = (n) => String(n).padStart(2, "0");
  const day = (n) => { const d = new Date(); d.setDate(d.getDate() + n); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
  const fdate = (d) => new Date(d + "T00:00:00").toLocaleDateString("en-PH", { month: "short", day: "numeric", year: "numeric" });
  const mon = (d) => new Date(d + "T00:00:00").toLocaleDateString("en-PH", { month: "short" });
  const toast = (m) => (window.showToast ? window.showToast(m) : alert(m));
  const icons = () => window.lucide && window.lucide.createIcons();

  const page = document.body.dataset.page;
  const app = $("#app");
  const me = (window.SKAuth && window.SKAuth.current()) || { email: "resident@skmonitor.ph", name: "Jessa Marie Flores", verified: true };
  const demo = me.email === "resident@skmonitor.ph";
  const N = window.SKNotify;   // shared notification layer (Script/notifications.js)

  /* ---------- Shared catalogue (admin-managed in the real system) ---------- */
  const EVENTS = [
    { id: "e1", title: "Youth Sports League Opening", cat: "Sports", date: day(6), time: "8:00 AM", venue: "Poblacion Covered Court", cap: 120, taken: 84 },
    { id: "e2", title: "Barangay Clean-Up and Tree Planting", cat: "Environment", date: day(10), time: "6:30 AM", venue: "Riverside Park", cap: 80, taken: 52 },
    { id: "e3", title: "Career Orientation Talk", cat: "Education", date: day(15), time: "2:00 PM", venue: "Barangay Hall, 2nd Floor", cap: 60, taken: 31 },
    { id: "e4", title: "Mental Health Awareness Forum", cat: "Health", date: day(21), time: "1:00 PM", venue: "Poblacion Elementary School Gym", cap: 150, taken: 97 },
    { id: "e5", title: "Youth Leadership Training", cat: "Leadership", date: day(28), time: "9:00 AM", venue: "Barangay Hall", cap: 50, taken: 50 }
  ];
  const PROGRAMS = [
    { id: "p1", name: "SK Educational Assistance", icon: "graduation-cap", ages: "15–24", slots: 60, deadline: day(20), desc: "Financial help for tuition, books and school projects.", reqs: ["Certificate of enrollment or registration", "Latest grades or report card", "Barangay certificate of residency", "One valid ID (any)"] },
    { id: "p2", name: "Skills Training Voucher", icon: "wrench", ages: "17–30", slots: 40, deadline: day(32), desc: "Free short courses in partner training centers.", reqs: ["Completed application form", "Barangay certificate of residency", "Valid ID", "1×1 photo"] },
    { id: "p3", name: "Youth Livelihood Starter Kit", icon: "store", ages: "18–30", slots: 25, deadline: day(45), desc: "Starter equipment and a short business orientation.", reqs: ["One-page business idea", "Barangay certificate of residency", "Valid ID", "Certificate of orientation attendance"] },
    { id: "p4", name: "Sports Development Clinic", icon: "trophy", ages: "15–30", slots: 80, deadline: day(14), desc: "Weekend coaching in basketball, volleyball and athletics.", reqs: ["Medical or physical fitness clearance", "Parent or guardian consent (under 18)", "Valid ID"] }
  ];
  const STAGES = ["Submitted", "Document check", "Evaluation", "Decision"];
  const ORGS = [
    { id: "o1", name: "Poblacion Youth Volunteers", focus: "Community service", members: 48, adviser: "Elena Rivera", contact: "volunteers@poblacion.example" },
    { id: "o2", name: "Kabataan Athletes Club", focus: "Sports", members: 72, adviser: "Kgd. Marco Dela Cruz", contact: "athletes@poblacion.example" },
    { id: "o3", name: "Tinig Kabataan Arts Collective", focus: "Arts and culture", members: 35, adviser: "Kgd. Liza Ramos", contact: "arts@poblacion.example" },
    { id: "o4", name: "Green Youth Brigade", focus: "Environment", members: 41, adviser: "Kgd. Paolo Reyes", contact: "green@poblacion.example" },
    { id: "o5", name: "Poblacion Student Alliance", focus: "Education", members: 57, adviser: "Kgd. Anna Lim", contact: "students@poblacion.example" }
  ];
  const CONSULTS = [
    { id: "c1", title: "2027 Youth Budget Priorities", date: day(8), venue: "Barangay Hall", mode: "In person" },
    { id: "c2", title: "Safe Spaces for Young People", date: day(14), venue: "Online (Zoom link sent after joining)", mode: "Online" },
    { id: "c3", title: "Sports Facility Improvements", date: day(23), venue: "Poblacion Covered Court", mode: "In person" }
  ];
  const SURVEYS = [
    { id: "s1", title: "Youth Needs Assessment 2027", mins: 2, qs: [
      { q: "Which area should the SK prioritize next year?", o: ["Education", "Sports", "Livelihood", "Health"] },
      { q: "How do you prefer to get announcements?", o: ["Facebook page", "SMS", "Poster boards", "This website"] }] },
    { id: "s2", title: "Barangay Facilities Satisfaction", mins: 2, qs: [
      { q: "How would you rate the covered court?", o: ["Very good", "Good", "Needs repair", "Unusable"] },
      { q: "How often do you use barangay facilities?", o: ["Weekly", "Monthly", "Rarely", "Never"] }] }
  ];

  /* ---------- Per-resident data ---------- */
  const KEY = "sk_resident:" + me.email;
  const seed = () => ({
    seq: 1100,
    profile: { name: me.name, email: me.email, phone: me.phone || "", birthdate: me.birthdate || "", sex: me.sex || "", purok: me.purok || "", address: demo ? "Rizal St., Brgy. Poblacion" : "", occupation: demo ? "College student" : "" },
    verif: { status: me.verified ? "Verified" : "Unverified", idType: "", idNo: "" },
    subs: demo ? [
      { ref: "FB-1021", type: "Feedback", subject: "Thank you for the scholarship forum", body: "The forum explained the requirements clearly. Please hold another one before enrollment.", meta: "Programs · rated 5/5", date: day(-12), status: "Resolved", reply: "Thank you, Jessa! We will schedule another forum before the next enrollment period." },
      { ref: "SG-1034", type: "Suggestion", subject: "Evening study hall at the barangay hall", body: "Many students have no quiet place to study after 6 PM. A supervised study hall would help.", meta: "Facilities", date: day(-4), status: "In review" },
      { ref: "CP-1040", type: "Complaint", subject: "Broken streetlight near the Purok 3 court", body: "The streetlight beside the court has been off for a week. The area is very dark at night.", meta: "Safety and security · Purok 3 court", date: day(-2), status: "Received" },
      { ref: "IQ-1018", type: "Inquiry", subject: "Joining Kabataan Athletes Club", body: "What are the membership requirements and fees?", meta: "Kabataan Athletes Club", date: day(-18), status: "Resolved", reply: "Membership is free. Bring a valid ID to the next Saturday practice." }
    ] : [],
    regs: demo ? [{ eid: "e1", date: day(-3), status: "Confirmed", shirt: "M" }] : [],
    history: demo ? [
      { title: "Youth Month Fun Run", date: day(-120), venue: "Poblacion Plaza", status: "Attended" },
      { title: "Barangay Assembly 2026 (Youth Sector)", date: day(-75), venue: "Barangay Hall", status: "Attended" },
      { title: "First Aid Training", date: day(-45), venue: "Health Center", status: "Absent" }] : [],
    apps: demo ? [{ ref: "AP-1008", pid: "p1", date: day(-9), stage: 2 }] : [],
    joined: [], surveys: [],
    notifs: demo ? [
      { id: "n1", icon: "calendar-check", text: "You're confirmed for Youth Sports League Opening.", date: day(-3), read: false, href: "activities-events.html#registrations" },
      { id: "n2", icon: "message-square", text: "The SK replied to your feedback “Thank you for the scholarship forum”.", date: day(-11), read: false, href: "my-submissions.html" },
      { id: "n3", icon: "megaphone", text: "SK Educational Assistance is open for applications.", date: day(-14), read: false, href: "youth-programs.html#available" },
      { id: "n4", icon: "badge-check", text: "Your account was verified by the SK office.", date: day(-20), read: true, href: "account-verification.html" }
    ] : [{ id: "n0", icon: "hand-heart", text: "Welcome to the Resident Portal. Verify your account to apply for programs.", date: day(0), read: false, href: "account-verification.html" }]
  });
  let db = null;
  try { db = JSON.parse(localStorage.getItem(KEY)); } catch (e) { /* ignore */ }
  if (!db) { db = seed(); save(); }
  if (N && db.notifs && db.notifs.length) { N.importLegacy(me.email, db.notifs); db.notifs = []; save(); }   // move old notifications into the shared inbox
  function save() { try { localStorage.setItem(KEY, JSON.stringify(db)); } catch (e) { /* ignore */ } }
  const ref = (p) => p + "-" + ++db.seq;
  /* ---------- Notifications: every transaction goes through notify() ----------
     notify(text, icon, href, type, adminText) tells THIS resident, and (when adminText is given) also drops an alert in the SK admin inbox. */
  const ADMIN_PAGE = { submission: "feedback-management.html", verify: "dashboard.html", registration: "dashboard.html", application: "dashboard.html", vote: "dashboard.html", account: "dashboard.html" };
  const notify = (text, icon, href, type, adminText) => {
    if (!N) return;
    N.push(me.email, { text, icon, href, type: type || "general" });
    if (adminText) N.push(N.ADMIN, { text: `${me.name}: ${adminText}`, icon, href: ADMIN_PAGE[type] || "dashboard.html", type: type || "general" });
  };

  /* ---------- Small view helpers ---------- */
  const TONE = { Verified: "ok", Confirmed: "ok", Attended: "ok", Resolved: "ok", Approved: "ok", Received: "info", Submitted: "info", "In review": "warn", "Pending review": "warn", Waitlisted: "warn", Unverified: "warn", "Document check": "warn", Evaluation: "warn", Cancelled: "bad", Withdrawn: "bad", Absent: "bad", "Not approved": "bad" };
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
  const slotsLeft = (e) => Math.max(0, e.cap - e.taken - (myReg(e.id) ? 1 : 0));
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
  const progName = (id) => (PROGRAMS.find((p) => p.id === id) || {}).name || id;

  const eventCard = (e) => {
    const mine = myReg(e.id), l = slotsLeft(e);
    return `<article class="tile"><div class="tile-top"><div class="date-chip"><small>${mon(e.date)}</small><b>${+e.date.slice(8)}</b></div><div><h3>${esc(e.title)}</h3><span class="badge plain">${e.cat}</span></div></div>
      <ul class="meta"><li><i data-lucide="clock"></i>${e.time}</li><li><i data-lucide="map-pin"></i>${esc(e.venue)}</li><li><i data-lucide="users"></i>${l ? l + " slots left" : "Full. Waitlist open"}</li></ul>
      <div class="progress-bar"><span style="width:${Math.min(100, ((e.cap - l) / e.cap) * 100)}%"></span></div>
      <div class="tile-foot">${mine ? badge(mine.status) : `<button class="btn dark sm" data-do="goRegister:${e.id}"><i data-lucide="calendar-plus"></i>${l ? "Register" : "Join waitlist"}</button>`}</div></article>`;
  };

  /* ---------- Pages ---------- */
  const PAGES = {
    dashboard() {
      const h = new Date().getHours(), hi = h < 12 ? "Good morning" : h < 18 ? "Good afternoon" : "Good evening";
      const first = me.name.split(" ")[0];
      const upcoming = db.regs.filter((r) => r.status !== "Cancelled").map((r) => ({ r, e: EVENTS.find((x) => x.id === r.eid) })).filter((x) => x.e).sort((a, b) => a.e.date.localeCompare(b.e.date));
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
          : st === "Pending review" ? `<div class="notice" style="margin-top:20px"><i data-lucide="clock"></i><span>We received your ${esc(db.verif.idType)}. Reviews usually take up to 2 working days.</span><button class="btn ghost sm" data-do="demoApprove">Simulate approval (demo)</button></div>`
          : `<div style="margin-top:20px">${panel("Submit your ID", "id-card", `<form data-form="verify"><div class="form-grid">${fld("idType", "ID type", { type: "select", opts: ["PhilSys National ID", "Student ID", "Driver's License", "Voter's ID", "Barangay ID", "Passport"], req: 1 })}${fld("idNo", "ID number", { req: 1 })}</div>${drop("idPhoto", "Click to upload a clear photo of your ID", 1)}${drop("proof", "Proof of residency (optional): utility bill or barangay certificate")}<div class="actions"><button class="btn dark" type="submit"><i data-lucide="send"></i>Submit for review</button></div></form>`)}</div>`);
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
      const regRows = db.regs.map((r, i) => ({ r, i, e: EVENTS.find((x) => x.id === r.eid) })).filter((x) => x.e);
      return { banner: banner("Activities and Events", "See what's coming up, reserve your slot and keep track of what you've joined."), tabs: [
        { ...goto("upcoming", "Upcoming Activities", "calendar-days"), html: `<div class="cards">${EVENTS.map(eventCard).join("")}</div>` },
        { ...goto("register", "Event Registration", "calendar-plus"), html: panel("Register for an activity", "calendar-plus", `<form data-form="register"><div class="form-grid">${fld("event", "Activity", { type: "select", req: 1, ph: "Choose an activity", opts: EVENTS.map((e) => [e.id, `${e.title} · ${fdate(e.date)}`]) })}${fld("phone", "Contact number", { req: 1, value: db.profile.phone })}${fld("shirt", "Shirt size", { type: "select", opts: ["XS", "S", "M", "L", "XL"], value: "M" })}${fld("note", "Notes for the organizers (optional)", { full: 1 })}</div><div class="actions"><button class="btn dark" type="submit"><i data-lucide="ticket"></i>Confirm registration</button></div></form>`) },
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
        { ...goto("directory", "Organization Directory", "building-2"), html: `<div class="filters"><input id="org-q" type="search" placeholder="Search by name or focus" aria-label="Search organizations"></div><div class="cards" id="org-cards">${ORGS.map((o) => `<article class="tile" data-text="${esc((o.name + " " + o.focus).toLowerCase())}"><div class="tile-top"><div><h3>${o.name}</h3><span class="badge plain">${o.focus}</span></div></div><ul class="meta"><li><i data-lucide="users"></i>${o.members} members</li><li><i data-lucide="user-round"></i>Adviser: ${o.adviser}</li><li><i data-lucide="mail"></i>${o.contact}</li></ul><div class="tile-foot"><button class="btn dark sm" data-do="goInquire:${o.id}">Send inquiry</button></div></article>`).join("")}</div>` },
        { ...goto("inquiries", "Registration Inquiries", "mail"), html: panel("Send an inquiry", "mail", `<form data-form="inquiry"><div class="form-grid">${fld("org", "Organization", { type: "select", opts: ORGS.map((o) => o.name).concat(["Register a new youth organization"]) })}${fld("subject", "Subject", { req: 1 })}${fld("message", "Message", { type: "textarea", req: 1, full: 1 })}</div><div class="actions"><button class="btn dark" type="submit"><i data-lucide="send"></i>Send inquiry</button></div></form>`) +
          `<div style="margin-top:20px">${panel("My inquiries", "inbox", inq.length ? tbl(["Reference", "Organization", "Subject", "Date", "Status"], inq.map((s) => `<tr><td><b>${s.ref}</b></td><td>${esc(s.meta)}</td><td>${esc(s.subject)}</td><td>${fdate(s.date)}</td><td>${badge(s.status)}</td></tr>`).join("")) : empty("mail", "No inquiries yet", "Your questions to organizations will be listed here."))}</div>` }
      ] };
    },

    "voting-station"() {
      if (!window.SKVotes) return banner("Voting Station", "Voting is unavailable right now. Please reload the page.");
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
    notify(`${type} received: ${subject}. Reference ${s.ref}.`, "inbox", "my-submissions.html", "submission");   // the admin is alerted by Script/activity-notifier.js when the Feedback document arrives
    save(); pushSubs(); toast(`${type} sent. Your reference is ${s.ref}.`); draw();
  }

  /* ---------- Form handlers ---------- */
  const FORMS = {
    feedback: (d) => submit("Feedback", "FB", d.subject, d.message, `${d.topic} · rated ${d.rating}/5`),
    suggestion: (d) => submit("Suggestion", "SG", d.title, d.details, d.category),
    complaint: (d) => submit("Complaint", "CP", d.subject, d.details, [d.category, d.where, d.anon ? "name withheld" : ""].filter(Boolean).join(" · ")),
    consult: (d) => { const c = CONSULTS.find((x) => x.id === d.cid); submit("Consultation", "YC", "Views on: " + c.title, d.views, c.title); },
    survey: (d) => { const s = SURVEYS.find((x) => x.id === d.sid); db.surveys.push(s.id); submit("Survey", "SV", s.title, s.qs.map((q, i) => `${q.q}\n→ ${d["q" + i]}`).join("\n\n"), "Survey responses"); },
    inquiry: (d) => submit("Inquiry", "IQ", d.subject, d.message, d.org),
    box: (d) => submit(d.kind, d.kind === "Suggestion" ? "SG" : "FB", d.subject, d.message, `Feedback box · ${d.topic}`),
    vote(d) {
      if (!window.SKVotes) return toast("Voting is unavailable right now.");
      if (db.verif.status !== "Verified") return toast("Verify your account first to vote.");
      const poll = SKVotes.get(d.pid), r = SKVotes.vote(d.pid, me.email, d.opt);
      if (!r.ok) return toast(r.error);
      const pick = poll.options.find((o) => o.id === d.opt).label;
      notify(`Your vote in “${poll.title}” was ${r.changed ? "changed to" : "recorded:"} ${pick}.`, "vote", "voting-station.html#results", "vote");
      save(); toast(r.changed ? "Vote updated." : "Vote recorded. Thank you!"); location.hash = "results"; draw();
    },
    register(d) {
      const e = EVENTS.find((x) => x.id === d.event);
      if (myReg(e.id)) return toast("You're already registered for this activity.");
      const full = slotsLeft(e) === 0;
      db.regs.unshift({ eid: e.id, date: day(0), status: full ? "Waitlisted" : "Confirmed", shirt: d.shirt, phone: d.phone });
      notify(`${full ? "You're on the waitlist for" : "You're confirmed for"} ${e.title}.`, "calendar-check", "activities-events.html#registrations", "event", `${full ? "joined the waitlist for" : "registered for"} ${e.title}`);
      save(); toast(full ? "Added to the waitlist." : "Registration confirmed."); location.hash = "registrations"; draw();
    },
    apply(d) {
      if (db.apps.some((a) => a.pid === d.pid && !a.withdrawn)) return toast("You already have an application for this program.");
      const a = { ref: ref("AP"), pid: d.pid, date: day(0), stage: 0 };
      db.apps.unshift(a);
      notify(`Application ${a.ref} for ${progName(d.pid)} was submitted.`, "file-check", "youth-programs.html#tracking", "program", `submitted application ${a.ref} for ${progName(d.pid)}`);
      save(); toast(`Application submitted. Reference ${a.ref}.`); location.hash = "tracking"; draw();
    },
    profile(d) {
      Object.assign(db.profile, { name: d.name, phone: d.phone, birthdate: d.birthdate, sex: d.sex, purok: d.purok, address: d.address, occupation: d.occupation });
      save(); if (window.SKAuth) SKAuth.update({ name: d.name, phone: d.phone, purok: d.purok });
      $$("[data-user=name]").forEach((n) => (n.textContent = d.name));
      notify("Your profile was updated.", "user-round-check", "my-profile.html", "account");
      toast("Profile saved."); draw();
    },
    verify(d) {
      db.verif = { status: "Pending review", idType: d.idType, idNo: d.idNo };
      notify("Your ID was submitted. The SK office will review it within 2 working days.", "badge-check", "account-verification.html", "account", `submitted an ID for verification (${d.idType})`);
      save(); toast("Submitted for review."); draw();
    }
  };

  /* ---------- Profile photo: crop to a square, shrink, store ---------- */
  function savePhoto(file) {
    if (!window.SKAuth) return toast("Photos can't be saved right now.");
    if (!/^image\//.test(file.type)) return toast("Please choose an image file (JPG or PNG).");
    if (file.size > 5 * 1024 * 1024) return toast("That image is over 5 MB. Please choose a smaller one.");
    const fr = new FileReader();
    fr.onerror = () => toast("Couldn't read that image.");
    fr.onload = () => {
      const img = new Image();
      img.onerror = () => toast("That file doesn't look like a valid image.");
      img.onload = () => {
        const size = 256, c = document.createElement("canvas"); c.width = c.height = size;
        const side = Math.min(img.width, img.height), sx = (img.width - side) / 2, sy = (img.height - side) / 2;
        c.getContext("2d").drawImage(img, sx, sy, side, side, 0, 0, size, size);
        if (SKAuth.setPhoto(c.toDataURL("image/jpeg", 0.85))) { notify("Your profile photo was updated.", "image", "my-profile.html", "account"); toast("Profile photo updated."); draw(); }
        else toast("Couldn't save the photo. Browser storage may be full.");
      };
      img.src = fr.result;
    };
    fr.readAsDataURL(file);
  }

  /* ---------- Button actions ---------- */
  const jump = (hash, field, value) => { location.hash = hash; const el = field && $(field); if (el) { el.value = value; el.focus({ preventScroll: true }); } };
  const ACT = {
    goRegister: (id) => jump("register", "#pane-register select[name=event]", id),
    goApply: (id) => jump("applications", "#pane-applications select[name=pid]", id),
    goReq: (id) => { jump("requirements"); const d = $("#req-" + id); if (d) { d.open = true; d.scrollIntoView({ block: "center" }); } },
    goInquire: (id) => jump("inquiries", "#pane-inquiries select[name=org]", (ORGS.find((o) => o.id === id) || {}).name),
    join: (id) => { db.joined.push(id); const c = CONSULTS.find((x) => x.id === id); notify(`You joined the consultation “${c.title}”.`, "users-round", "community-participation.html#consultations", "submission", `joined the consultation “${c.title}”`); save(); toast("You're in. See you there."); draw(); },
    leave: (id) => { db.joined = db.joined.filter((x) => x !== id); const c = CONSULTS.find((x) => x.id === id); if (c) notify(`You cancelled your spot in “${c.title}”.`, "user-round-x", "community-participation.html#consultations", "submission"); save(); toast("Consultation spot cancelled."); draw(); },
    cancelReg: (i) => { const r = db.regs[+i], e = EVENTS.find((x) => x.id === r.eid); if (!confirm(`Cancel your registration for “${e.title}”?`)) return; r.status = "Cancelled"; notify(`You cancelled your registration for ${e.title}.`, "calendar-x", "activities-events.html#registrations", "event", `cancelled registration for ${e.title}`); save(); toast("Registration cancelled."); draw(); },
    removePhoto: () => { if (window.SKAuth) SKAuth.setPhoto(""); toast("Profile photo removed."); draw(); },
    cert: (i) => toast(`Preparing certificate for “${db.history[+i].title}” (demo).`),
    withdrawApp: (i) => { const a = db.apps[+i]; if (!confirm(`Withdraw application ${a.ref}?`)) return; a.withdrawn = true; notify(`You withdrew application ${a.ref} for ${progName(a.pid)}.`, "file-x", "youth-programs.html#tracking", "program", `withdrew application ${a.ref} for ${progName(a.pid)}`); save(); toast("Application withdrawn."); draw(); },
    withdraw: (r) => { const s = db.subs.find((x) => x.ref === r); if (!confirm(`Withdraw ${s.ref}? The SK office will no longer act on it.`)) return; s.status = "Withdrawn"; if (N && !demo) N.cloudReady(({ F, DB }) => F.updateDoc(F.doc(DB, "Feedback", fid(s)), { status: "Withdrawn" }).catch((e) => console.warn("[resident] could not update", s.ref, e && e.code || e))); notify(`You withdrew ${s.ref}: ${s.subject}.`, "undo-2", "my-submissions.html", "submission", `withdrew ${s.ref} (${s.subject})`); save(); toast("Submission withdrawn."); draw(); },
    read: (id) => { const n = inbox().find((x) => x.id === id); if (!n) return; N.markRead(me.email, id, true); if (n.href) location.href = n.href; },
    toggleRead: (id) => { const n = inbox().find((x) => x.id === id); if (n) N.markRead(me.email, id, !n.read); },
    delNotif: (id) => N.remove(me.email, id),
    clearNotifs: () => { if (!confirm("Delete all your notifications?")) return; N.clear(me.email, "resident"); toast("Notifications cleared."); },
    readAll: () => { N.markAll(me.email, "resident"); toast("All notifications marked as read."); },
    demoApprove: () => { db.verif.status = "Verified"; notify("Your account was verified by the SK office.", "badge-check", "account-verification.html", "account"); save(); toast("Account verified (demo)."); draw(); },
    view(r) {
      const s = db.subs.find((x) => x.ref === r), dlg = $("#sub-dlg");
      dlg.innerHTML = `<div class="dlg"><div><h3>${esc(s.subject)}</h3><span class="muted">${s.ref} · ${s.type} · ${fdate(s.date)}</span></div>${badge(s.status)}${s.meta ? `<span class="muted">${esc(s.meta)}</span>` : ""}<div class="box">${esc(s.body)}</div>${s.reply ? `<div><b>Reply from the SK office</b></div><div class="box reply">${esc(s.reply)}</div>` : `<p class="muted">No reply yet. The SK office usually answers within 5 working days.</p>`}<div class="actions"><button class="btn dark sm" data-do="close">Close</button></div></div>`;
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
    if (!N || demo) return;
    N.cloudReady(({ F, DB }) => db.subs.filter((s) => !s.synced && !sending.has(s.ref)).forEach((s) => {
      sending.add(s.ref);
      const anon = /name withheld/.test(s.meta || ""), cat = CAT[s.type] || "Other";
      F.setDoc(F.doc(DB, "Feedback", fid(s)), { sender: (anon ? "Anonymous" : me.name).slice(0, 80), email: me.email.toLowerCase(), category: cat, type: s.type, ref: s.ref, subject: String(s.subject).slice(0, 150), message: String(s.body).slice(0, 2000), meta: String(s.meta || "").slice(0, 300), status: TO_ADMIN[s.status] || "Pending", source: "resident", createdAt: F.serverTimestamp() })
        .then(() => { s.synced = true; sending.delete(s.ref); save(); })
        .catch((e) => { sending.delete(s.ref); console.warn("[resident] could not send " + s.ref + " to the SK office:", e && e.code || e); });
    }));
  }
  function pullSubs() {
    if (!N || demo) return;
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
      // when the SK office verifies the account (Users/<uid>.verified), reflect it here
      F.onSnapshot(F.doc(DB, "Users", user.uid), (s) => {
        const u = s.exists() ? s.data() : null;
        if (u && u.verified === true && db.verif.status !== "Verified") {
          db.verif.status = "Verified"; save(); if (window.SKAuth) SKAuth.update({ verified: true });
          if (["dashboard", "account-verification", "my-profile", "voting-station"].includes(page)) draw();
          sync();
        }
      }, () => {});
    });
  }
  pushSubs(); pullSubs();

  /* ---------- Reminders (sent once each, de-duplicated by key) ---------- */
  function reminders() {
    if (!N) return;
    db.regs.filter((r) => r.status !== "Cancelled").forEach((r) => {
      const e = EVENTS.find((x) => x.id === r.eid); if (!e) return;
      const left = Math.round((new Date(e.date + "T00:00:00") - new Date(day(0) + "T00:00:00")) / 864e5);
      if (left >= 0 && left <= 3) N.push(me.email, { key: "rem-ev-" + e.id, icon: "alarm-clock", type: "event", href: "activities-events.html#registrations", text: `Reminder: ${e.title} is ${left === 0 ? "today" : left === 1 ? "tomorrow" : "in " + left + " days"} at ${e.time}, ${e.venue}.` });
    });
    if (window.SKVotes && db.verif.status === "Verified") SKVotes.list().filter((p) => SKVotes.isOpen(p) && !SKVotes.myVote(p.id, me.email)).forEach((p) => {
      N.push(me.email, { key: "poll-open-" + p.id, icon: "vote", type: "vote", href: "voting-station.html", text: `Voting is open: “${p.title}”. Cast your vote before ${fdate(p.closes)}.` });
    });
  }
  reminders();
  if (N) N.onChange(() => { if (page === "notifications" || page === "dashboard") draw(); });

  draw();
  window.addEventListener("hashchange", show);
  document.addEventListener("sk:ready", sync);
})();