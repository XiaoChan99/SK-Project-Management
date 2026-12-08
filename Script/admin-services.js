/* SK Project Monitor – admin pages for the Resident Services (Script/admin-services.js)
   Loaded by admin-core.js on admin pages. Each page is picked by <body data-page="...">:
     event-management        Events                    (activities residents can join)
     event-registrations     EventRegistrations        (who joined; mark attendance, promote from the waitlist)
     program-management      Programs                  (youth programs residents can apply to)
     program-applications    ProgramApplications       (review applications, set the stage and the decision)
     verification-requests   Verifications             (review IDs; approving sets Users/<uid>.verified = true)
     consultation-management Consultations             (+ who joined)
     survey-management       Surveys                   (+ live results)
     voting-management       Polls                     (+ live results; residents vote in the Voting Station)
   Uses the table engine in admin-core.js (window.SKCrud) and the Firestore layer in admin-store.js. */
import { SKStore } from "./admin-store.js";
import { db } from "./firebase-config.js";
import { doc, setDoc, deleteDoc, serverTimestamp } from "https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js";

if (window.SKCrud) {
  const { init, fmt, esc } = window.SKCrud;
  const page = document.body.dataset.page;
  const $ = (id) => document.getElementById(id);
  const set = (id, text) => { const el = $(id); if (el) el.textContent = text; };
  const notify = (fn) => (window.SKNotifyLater ? window.SKNotifyLater(fn) : window.SKNotify && fn(window.SKNotify));
  const sk = (k) => String(k || "").toLowerCase().replace(/[^a-z0-9]+/g, "-").slice(0, 60);
  const pad2 = (n) => String(n).padStart(2, "0");
  const today = () => { const d = new Date(); return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`; };
  const tsIso = (t) => { const d = t && t.toDate ? t.toDate() : null; return d ? `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}` : ""; };
  const lines = (v) => String(v || "").split(/\r?\n/).map((s) => s.trim()).filter(Boolean);
  const dup = (rows, row, key, value) => rows.some((r) => r !== row && String(r[key]).trim().toLowerCase() === String(value).trim().toLowerCase());
  const person = (r) => `<strong>${esc(r.name || r.email || "Resident")}</strong>${r.email ? `<br><small>${esc(r.email)}</small>` : ""}`;
  const tell = (email, item) => notify((N) => email && N.push(email, item));        // a notice for one resident
  const tellAll = (item) => notify((N) => N.broadcast("resident", item));            // a notice for every resident
  const list = (arr) => (arr && arr.length ? `<ul style="margin:0;padding-left:18px">${arr.map((x) => `<li>${esc(x)}</li>`).join("")}</ul>` : "");
  const bars = (rows) => rows.map(({ label, n, pct }) => `<div style="margin:8px 0"><div style="display:flex;justify-content:space-between;gap:10px;font-size:.88rem"><span>${esc(label)}</span><span>${n} \u00B7 ${pct}%</span></div>${fmt.bar(pct)}</div>`).join("");

  /* ================= ACTIVITIES & EVENTS ================= */
  const EV_STATUS = ["Open", "Closed", "Cancelled"], EV_TONE = { Open: "ok", Closed: "plain", Cancelled: "danger" };
  const EV_CATS = ["Sports", "Environment", "Education", "Health", "Leadership", "Livelihood", "Community", "Other"];
  if (page === "event-management") {
    let seats = {};
    const h = init({
      collection: "Events", noun: "activity", titleField: "title", statusField: "status", statuses: EV_STATUS, newHash: "#new-activity",
      fields: [
        { name: "title", label: "Activity name", req: 1, full: 1, ph: "e.g., Youth Sports League Opening" },
        { name: "cat", label: "Category", type: "select", opts: EV_CATS },
        { name: "status", label: "Status", type: "select", opts: EV_STATUS, hint: "Closed stops new sign-ups. Cancelled hides it from residents." },
        { name: "date", label: "Date", type: "date", req: 1, default: today(), show: (v) => fmt.date(v) },
        { name: "time", label: "Time", req: 1, default: "8:00 AM", ph: "8:00 AM" },
        { name: "venue", label: "Venue", req: 1, full: 1, ph: "e.g., Poblacion Covered Court" },
        { name: "cap", label: "Available slots", type: "number", req: 1, min: 1, default: 50, hint: "When every slot is taken, new sign-ups join the waitlist." },
        { name: "summary", label: "Details", type: "textarea", full: 1, ph: "What residents should know or bring..." }
      ],
      columns: [
        { label: "Activity", render: (r) => `<strong>${esc(r.title)}</strong><br><small>${esc(r.cat || "")}</small>` },
        { label: "When", render: (r) => `${fmt.date(r.date)}<br><small>${esc(r.time || "")}</small>` },
        { label: "Venue", render: (r) => esc(r.venue) },
        { label: "Slots", render: (r) => { const t = seats[r.id] || 0, p = r.cap ? (t / r.cap) * 100 : 0; return `${t} / ${r.cap}${fmt.bar(p)}`; } },
        { label: "Status", render: (r) => fmt.badge(EV_TONE[r.status], r.status) }
      ],
      search: (r) => [r.title, r.cat, r.venue, r.status].join(" "),
      validate(d, rows, row) {
        if (!d.title) return "Please enter the activity name.";
        if (!(d.cap >= 1)) return "There must be at least 1 slot.";
        return "";
      },
      after({ action, data, before }) {
        if (action === "delete" || !data) return;
        if (action === "create" && data.status === "Open")
          tellAll({ key: "ev-new-" + sk(data.title) + "-" + data.date, icon: "calendar-days", type: "event", href: "activities-events.html#upcoming", text: `New activity: ${data.title} on ${fmt.date(data.date)}. Reserve your slot.` });
        if (action === "update" && data.status === "Cancelled" && before.status !== "Cancelled")
          tellAll({ key: "ev-cancel-" + sk(data.title) + "-" + data.date, icon: "calendar-x", type: "event", href: "activities-events.html#registrations", text: `Cancelled: ${data.title} (${fmt.date(data.date)}) will not push through.` });
      },
      stats(rows) {
        const up = rows.filter((r) => r.status === "Open" && r.date >= today()).length;
        set("st-a", rows.length); set("st-b", up); set("st-c", Object.values(seats).reduce((s, n) => s + n, 0)); set("st-d", rows.filter((r) => r.status === "Cancelled").length);
      }
    });
    SKStore("EventSeats").subscribe((rows) => { seats = {}; rows.forEach((r) => { seats[r.eid] = (seats[r.eid] || 0) + 1; }); if (h) h.redraw(); }, () => {});
  }

  /* ================= EVENT REGISTRATIONS ================= */
  const REG_STATUS = ["Confirmed", "Waitlisted", "Attended", "Absent", "Cancelled"], REG_TONE = { Confirmed: "ok", Waitlisted: "warn", Attended: "ok", Absent: "danger", Cancelled: "plain" };
  if (page === "event-registrations") init({
    collection: "EventRegistrations", noun: "registration", titleField: "eventTitle", statusField: "status", statuses: REG_STATUS, canAdd: false,
    fields: [
      { name: "name", label: "Resident", viewOnly: 1 }, { name: "email", label: "Email", viewOnly: 1 },
      { name: "eventTitle", label: "Activity", viewOnly: 1, full: 1 }, { name: "phone", label: "Contact number", viewOnly: 1 }, { name: "shirt", label: "Shirt size", viewOnly: 1 },
      { name: "note", label: "Notes", viewOnly: 1 },
      { name: "status", label: "Status", type: "select", opts: REG_STATUS, hint: "Confirmed gives the resident a slot; Attended / Absent is the attendance record." }
    ],
    columns: [
      { label: "Resident", render: person },
      { label: "Activity", render: (r) => esc(r.eventTitle) },
      { label: "Registered", render: (r) => fmt.date(tsIso(r.createdAt)) },
      { label: "Shirt", render: (r) => esc(r.shirt || "\u2014") },
      { label: "Status", render: (r) => fmt.badge(REG_TONE[r.status], r.status) }
    ],
    search: (r) => [r.name, r.email, r.eventTitle, r.status].join(" "),
    after({ action, data, before }) {
      if (action !== "update" || !data || before.status === data.status) return;
      const seatId = before.eid + "__" + before.uid;
      if (data.status === "Confirmed" && before.status !== "Confirmed") setDoc(doc(db, "EventSeats", seatId), { eid: before.eid, uid: before.uid, createdAt: serverTimestamp() }).catch((e) => console.warn("[seat]", e && e.code || e));
      if (data.status === "Cancelled" || data.status === "Waitlisted") deleteDoc(doc(db, "EventSeats", seatId)).catch(() => {});
      const text = { Confirmed: `You're confirmed for ${before.eventTitle}.`, Waitlisted: `You're on the waitlist for ${before.eventTitle}.`, Attended: `Thanks for joining ${before.eventTitle}. Your attendance was recorded.`, Absent: `You were marked absent for ${before.eventTitle}.`, Cancelled: `Your registration for ${before.eventTitle} was cancelled by the SK office.` }[data.status];
      tell(before.email, { key: `reg-${before.id}-${data.status}-${Date.now().toString(36)}`, icon: "calendar-check", type: "event", href: "activities-events.html#registrations", text });
    },
    stats(rows) {
      set("st-a", rows.length); set("st-b", rows.filter((r) => r.status === "Confirmed").length); set("st-c", rows.filter((r) => r.status === "Waitlisted").length); set("st-d", rows.filter((r) => r.status === "Attended").length);
    }
  });

  /* ================= YOUTH PROGRAMS ================= */
  const PR_STATUS = ["Open", "Closed"], PR_TONE = { Open: "ok", Closed: "plain" };
  const PR_ICONS = ["graduation-cap", "wrench", "store", "trophy", "book-open", "heart-pulse", "palette", "laptop", "sprout", "hand-heart"];
  if (page === "program-management") init({
    collection: "Programs", noun: "program", titleField: "name", statusField: "status", statuses: PR_STATUS, newHash: "#new-program",
    fields: [
      { name: "name", label: "Program name", req: 1, full: 1, ph: "e.g., SK Educational Assistance" },
      { name: "icon", label: "Icon", type: "select", opts: PR_ICONS },
      { name: "status", label: "Status", type: "select", opts: PR_STATUS, hint: "Closed hides the Apply button from residents." },
      { name: "ages", label: "Age range", req: 1, default: "15\u201330", ph: "15\u201324" },
      { name: "slots", label: "Slots", type: "number", req: 1, min: 1, default: 30 },
      { name: "deadline", label: "Apply by", type: "date", req: 1, show: (v) => fmt.date(v) },
      { name: "desc", label: "Description", type: "textarea", full: 1, ph: "What the program gives to the youth..." },
      { name: "reqs", label: "Requirements (one per line)", type: "textarea", rows: 5, full: 1, ph: "Certificate of residency\nValid ID",
        parse: lines, format: (v) => (Array.isArray(v) ? v.join("\n") : v), show: (v) => list(v) }
    ],
    columns: [
      { label: "Program", render: (r) => `<strong>${esc(r.name)}</strong><br><small>Ages ${esc(r.ages || "")}</small>` },
      { label: "Slots", render: (r) => esc(r.slots) },
      { label: "Apply by", render: (r) => fmt.date(r.deadline) },
      { label: "Requirements", render: (r) => `${(r.reqs || []).length} item${(r.reqs || []).length === 1 ? "" : "s"}` },
      { label: "Status", render: (r) => fmt.badge(PR_TONE[r.status], r.status) }
    ],
    search: (r) => [r.name, r.desc, r.ages, r.status].join(" "),
    validate(d, rows, row) {
      if (!d.name) return "Please enter the program name.";
      if (dup(rows, row, "name", d.name)) return "A program with that name already exists.";
      if (!d.reqs.length) return "List at least one requirement so residents know what to prepare.";
      return "";
    },
    after({ action, data, before }) {
      if (action === "delete" || !data || data.status !== "Open") return;
      if (action === "update" && before.status === "Open") return;
      tellAll({ key: "prog-open-" + sk(data.name) + "-" + data.deadline, icon: "graduation-cap", type: "program", href: "youth-programs.html#available", text: `${data.name} is open for applications until ${fmt.date(data.deadline)}.` });
    },
    stats(rows) { set("st-a", rows.length); set("st-b", rows.filter((r) => r.status === "Open").length); set("st-c", rows.reduce((s, r) => s + (+r.slots || 0), 0)); set("st-d", rows.filter((r) => r.deadline && r.deadline < today() && r.status === "Open").length); }
  });

  /* ================= PROGRAM APPLICATIONS ================= */
  const STAGES = ["Submitted", "Document check", "Evaluation", "Decision"];
  const appStatus = (a) => (a.withdrawn ? "Withdrawn" : a.stage >= 3 ? a.result || "Approved" : STAGES[a.stage] || "Submitted");
  const APP_TONE = { Submitted: "info", "Document check": "warn", Evaluation: "warn", Approved: "ok", Declined: "danger", Withdrawn: "plain" };
  if (page === "program-applications") init({
    collection: "ProgramApplications", noun: "application", titleField: "ref", statusField: "stage", statusOf: appStatus, statuses: ["Submitted", "Document check", "Evaluation", "Approved", "Declined", "Withdrawn"], canAdd: false,
    fields: [
      { name: "ref", label: "Reference", viewOnly: 1 }, { name: "programName", label: "Program", viewOnly: 1 },
      { name: "name", label: "Applicant", viewOnly: 1 }, { name: "email", label: "Email", viewOnly: 1 },
      { name: "reason", label: "Why they are applying", viewOnly: 1, full: 1 },
      { name: "docs", label: "Attached files", viewOnly: 1, full: 1, show: (v) => list((v || []).map((d) => d.name + (d.size ? ` (${Math.round(d.size / 1024)} KB)` : ""))) },
      { name: "stage", label: "Stage", type: "select", opts: STAGES, format: (v) => STAGES[v] || STAGES[0], parse: (v) => Math.max(0, STAGES.indexOf(v)), show: (v) => esc(STAGES[v] || "") },
      { name: "result", label: "Decision", type: "select", opts: ["Approved", "Declined"], ph: "Not decided yet", hint: "Only set this when the stage is Decision." }
    ],
    columns: [
      { label: "Reference", render: (r) => `<strong>${esc(r.ref)}</strong>` },
      { label: "Applicant", render: person },
      { label: "Program", render: (r) => esc(r.programName) },
      { label: "Filed", render: (r) => fmt.date(tsIso(r.createdAt)) },
      { label: "Status", render: (r) => fmt.badge(APP_TONE[appStatus(r)], appStatus(r)) }
    ],
    search: (r) => [r.ref, r.name, r.email, r.programName, appStatus(r)].join(" "),
    validate(d, rows, row) {
      if (row && row.withdrawn) return "This application was withdrawn by the resident and can't be changed.";
      if (d.stage >= 3 && !d.result) return "Choose Approved or Declined for the decision.";
      if (d.stage < 3 && d.result) return "A decision can only be set when the stage is Decision.";
      return "";
    },
    after({ action, data, before }) {
      if (action !== "update" || !data) return;
      if (before.stage === data.stage && (before.result || "") === (data.result || "")) return;
      const text = data.stage >= 3 ? `Your application ${before.ref} for ${before.programName} was ${String(data.result).toLowerCase()}.` : `Your application ${before.ref} for ${before.programName} is now at: ${STAGES[data.stage]}.`;
      tell(before.email, { key: `app-${before.id}-${data.stage}-${data.result || "x"}`, icon: data.result === "Declined" ? "file-x" : "file-check", type: "program", href: "youth-programs.html#tracking", text });
    },
    stats(rows) {
      set("st-a", rows.length); set("st-b", rows.filter((r) => !r.withdrawn && r.stage < 3).length); set("st-c", rows.filter((r) => !r.withdrawn && r.stage >= 3 && r.result === "Approved").length); set("st-d", rows.filter((r) => r.withdrawn).length);
    }
  });

  /* ================= ACCOUNT VERIFICATION ================= */
  const VF_STATUS = ["Pending", "Verified", "Rejected"], VF_TONE = { Pending: "warn", Verified: "ok", Rejected: "danger" };
  if (page === "verification-requests") init({
    collection: "Verifications", noun: "request", titleField: "name", statusField: "status", statuses: VF_STATUS, canAdd: false, canDelete: false,
    fields: [
      { name: "name", label: "Resident", viewOnly: 1 }, { name: "email", label: "Email", viewOnly: 1 },
      { name: "idType", label: "ID type", viewOnly: 1 }, { name: "idNo", label: "ID number", viewOnly: 1 },
      { name: "idPhoto", label: "ID photo", viewOnly: 1, full: 1, show: (v) => (/^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(v || "") ? `<img src="${v}" alt="Submitted ID" style="max-width:100%;border-radius:10px;border:1px solid #cfe0c8">` : "No photo attached") },
      { name: "status", label: "Decision", type: "select", opts: VF_STATUS, hint: "Verified lets the resident register for events, apply to programs and vote." },
      { name: "note", label: "Note to the resident", type: "textarea", full: 1, ph: "Required when rejecting, e.g. the photo is blurry." }
    ],
    columns: [
      { label: "Resident", render: person },
      { label: "ID", render: (r) => `${esc(r.idType)}<br><small>${esc(r.idNo)}</small>` },
      { label: "Submitted", render: (r) => fmt.date(tsIso(r.updatedAt || r.createdAt)) },
      { label: "Status", render: (r) => fmt.badge(VF_TONE[r.status], r.status) }
    ],
    search: (r) => [r.name, r.email, r.idType, r.status].join(" "),
    validate: (d) => (d.status === "Rejected" && !d.note ? "Tell the resident why the ID was rejected." : ""),
    after({ action, data, before }) {
      if (action !== "update" || !data || before.status === data.status) return;
      if (data.status === "Verified" || before.status === "Verified")
        SKStore("Users").update(before.id, { verified: data.status === "Verified" }).catch((e) => console.warn("[verify] could not update the user:", e && e.code || e));
      const text = data.status === "Verified" ? "Your account was verified by the SK office. You can now join events, apply to programs and vote."
        : data.status === "Rejected" ? `Your ID could not be verified${data.note ? ": " + data.note : "."} Please submit it again.` : "Your ID is back in the review queue.";
      tell(before.email, { key: `verify-${before.id}-${data.status}-${Date.now().toString(36)}`, icon: "badge-check", type: "account", href: "account-verification.html", text });
    },
    stats(rows) { set("st-a", rows.length); set("st-b", rows.filter((r) => r.status === "Pending").length); set("st-c", rows.filter((r) => r.status === "Verified").length); set("st-d", rows.filter((r) => r.status === "Rejected").length); }
  });

  /* ================= YOUTH CONSULTATIONS ================= */
  const CO_STATUS = ["Open", "Closed"], CO_TONE = { Open: "ok", Closed: "plain" };
  if (page === "consultation-management") {
    let joins = {};
    const h = init({
      collection: "Consultations", noun: "consultation", titleField: "title", statusField: "status", statuses: CO_STATUS, newHash: "#new-consultation",
      fields: [
        { name: "title", label: "Consultation title", req: 1, full: 1, ph: "e.g., 2027 Youth Budget Priorities" },
        { name: "date", label: "Date", type: "date", req: 1, default: today(), show: (v) => fmt.date(v) },
        { name: "mode", label: "Mode", type: "select", opts: ["In person", "Online", "Hybrid"] },
        { name: "venue", label: "Venue or link", req: 1, full: 1, ph: "Barangay Hall, or the meeting link" },
        { name: "status", label: "Status", type: "select", opts: CO_STATUS },
        { name: "summary", label: "What will be discussed", type: "textarea", full: 1 }
      ],
      columns: [
        { label: "Consultation", render: (r) => `<strong>${esc(r.title)}</strong><br><small>${esc(r.mode || "")}</small>` },
        { label: "Date", render: (r) => fmt.date(r.date) },
        { label: "Venue", render: (r) => esc(r.venue) },
        { label: "Joined", render: (r) => joins[r.id] || 0 },
        { label: "Status", render: (r) => fmt.badge(CO_TONE[r.status], r.status) }
      ],
      search: (r) => [r.title, r.venue, r.mode, r.status].join(" "),
      validate: (d) => (d.title ? "" : "Please enter the consultation title."),
      after({ action, data, before }) {
        if (action === "delete" || !data || data.status !== "Open") return;
        if (action === "update" && before.status === "Open") return;
        tellAll({ key: "consult-" + sk(data.title) + "-" + data.date, icon: "users-round", type: "event", href: "community-participation.html#consultations", text: `New youth consultation: ${data.title} on ${fmt.date(data.date)}. Join or share your views.` });
      },
      stats(rows) { set("st-a", rows.length); set("st-b", rows.filter((r) => r.status === "Open").length); set("st-c", Object.values(joins).reduce((s, n) => s + n, 0)); set("st-d", rows.filter((r) => r.status === "Closed").length); }
    });
    SKStore("ConsultationJoins").subscribe((rows) => { joins = {}; rows.forEach((r) => { joins[r.cid] = (joins[r.cid] || 0) + 1; }); if (h) h.redraw(); }, () => {});
  }

  /* ================= COMMUNITY SURVEYS ================= */
  const SV_STATUS = ["Open", "Closed"], SV_TONE = { Open: "ok", Closed: "plain" };
  const parseQs = (v) => lines(v).map((ln) => { const [q, rest] = ln.split("|"); return { q: (q || "").trim(), o: String(rest || "").split(";").map((s) => s.trim()).filter(Boolean) }; });
  if (page === "survey-management") {
    let resp = [];
    const tally = (s) => (s.qs || []).map((q, i) => {
      const mine = resp.filter((r) => r.sid === s.id), counts = q.o.map((o) => mine.filter((r) => ((r.answers || [])[i] || {}).a === o).length), total = counts.reduce((a, b) => a + b, 0);
      return `<div style="margin:14px 0"><b>${esc(q.q)}</b>${bars(q.o.map((o, k) => ({ label: o, n: counts[k], pct: total ? Math.round((counts[k] / total) * 100) : 0 })))}</div>`;
    }).join("");
    const h = init({
      collection: "Surveys", noun: "survey", titleField: "title", statusField: "status", statuses: SV_STATUS, newHash: "#new-survey",
      fields: [
        { name: "title", label: "Survey title", req: 1, full: 1, ph: "e.g., Youth Needs Assessment 2027" },
        { name: "mins", label: "Minutes to answer", type: "number", min: 1, default: 2 },
        { name: "status", label: "Status", type: "select", opts: SV_STATUS },
        { name: "qs", label: "Questions (one per line)", type: "textarea", rows: 6, req: 1, full: 1, ph: "Which area should the SK prioritize? | Education; Sports; Livelihood; Health",
          hint: "Write each question, then a | and its choices separated by semicolons.",
          parse: parseQs, format: (v) => (Array.isArray(v) ? v.map((q) => `${q.q} | ${q.o.join("; ")}`).join("\n") : v), show: (v) => list((v || []).map((q) => `${q.q} (${q.o.join(", ")})`)) },
        { name: "results", label: "Results so far", viewOnly: 1, full: 1, show: (v, row) => tally(row) || "No questions yet." }
      ],
      columns: [
        { label: "Survey", render: (r) => `<strong>${esc(r.title)}</strong><br><small>${(r.qs || []).length} questions \u00B7 about ${esc(r.mins || 2)} min</small>` },
        { label: "Responses", render: (r) => resp.filter((x) => x.sid === r.id).length },
        { label: "Status", render: (r) => fmt.badge(SV_TONE[r.status], r.status) }
      ],
      search: (r) => [r.title, r.status].join(" "),
      validate(d) {
        if (!d.title) return "Please enter the survey title.";
        if (!d.qs.length) return "Add at least one question.";
        if (d.qs.some((q) => !q.q || q.o.length < 2)) return "Every question needs a | and at least two choices separated by semicolons.";
        return "";
      },
      after({ action, data, before }) {
        if (action === "delete" || !data || data.status !== "Open") return;
        if (action === "update" && before.status === "Open") return;
        tellAll({ key: "survey-" + sk(data.title), icon: "clipboard-list", type: "general", href: "community-participation.html#surveys", text: `New survey: ${data.title}. It takes about ${data.mins || 2} minutes.` });
      },
      stats(rows) { set("st-a", rows.length); set("st-b", rows.filter((r) => r.status === "Open").length); set("st-c", resp.length); set("st-d", rows.filter((r) => r.status === "Closed").length); }
    });
    SKStore("SurveyResponses").subscribe((rows) => { resp = rows; if (h) h.redraw(); }, () => {});
  }

  /* ================= VOTING STATION (polls) ================= */
  const PL_STATUS = ["Open", "Closed"], PL_TONE = { Open: "ok", Closed: "plain" };
  if (page === "voting-management") {
    let votes = [];
    const counts = (p) => { const c = {}; (p.options || []).forEach((o) => { c[o.id] = 0; }); votes.filter((v) => v.pid === p.id).forEach((v) => { if (v.optionId in c) c[v.optionId]++; }); return c; };
    const total = (p) => votes.filter((v) => v.pid === p.id).length;
    const results = (p) => { const c = counts(p), t = total(p); return bars((p.options || []).map((o) => ({ label: o.label, n: c[o.id], pct: t ? Math.round((c[o.id] / t) * 100) : 0 }))) + `<p class="muted" style="margin-top:8px">${t} vote${t === 1 ? "" : "s"} cast</p>`; };
    const leader = (p) => { const c = counts(p), best = Math.max(0, ...Object.values(c)); if (!best) return "\u2014"; const o = (p.options || []).find((x) => c[x.id] === best); return o ? esc(o.label) : "\u2014"; };
    const h = init({
      collection: "Polls", noun: "poll", titleField: "title", statusField: "status", statuses: PL_STATUS, newHash: "#new-poll",
      fields: [
        { name: "title", label: "Poll question", req: 1, full: 1, ph: "e.g., Which program should the SK fund first in 2027?" },
        { name: "closes", label: "Voting closes on", type: "date", req: 1, show: (v) => fmt.date(v) },
        { name: "status", label: "Status", type: "select", opts: PL_STATUS, hint: "Closing a poll stops new votes and changes." },
        { name: "desc", label: "Short description", type: "textarea", full: 1 },
        { name: "options", label: "Choices (one per line)", type: "textarea", rows: 5, req: 1, full: 1, ph: "Scholarship grants\nSports clinic\nLivelihood kits",
          hint: "Keep the order of the lines when you edit an open poll, or the existing votes will point to the wrong choice.",
          parse: (v) => lines(v).map((label, i) => ({ id: "o" + (i + 1), label })), format: (v) => (Array.isArray(v) ? v.map((o) => o.label).join("\n") : v), show: (v) => list((v || []).map((o) => o.label)) },
        { name: "results", label: "Live results", viewOnly: 1, full: 1, show: (v, row) => results(row) }
      ],
      columns: [
        { label: "Poll", render: (r) => `<strong>${esc(r.title)}</strong><br><small>${(r.options || []).length} choices</small>` },
        { label: "Closes", render: (r) => `${fmt.date(r.closes)}${r.status === "Open" && r.closes && r.closes < today() ? `<br><small style="color:#b42318">Past the closing date</small>` : ""}` },
        { label: "Votes", render: (r) => total(r) },
        { label: "Leading", render: leader },
        { label: "Status", render: (r) => fmt.badge(PL_TONE[r.status], r.status) }
      ],
      search: (r) => [r.title, r.desc, r.status].join(" "),
      validate(d) {
        if (!d.title) return "Please enter the poll question.";
        if (d.options.length < 2) return "A poll needs at least two choices.";
        return "";
      },
      after({ action, data, before }) {
        if (action === "delete" || !data || data.status !== "Open") return;
        if (action === "update" && before.status === "Open") return;
        tellAll({ key: "poll-open-" + sk(data.title) + "-" + data.closes, icon: "vote", type: "vote", href: "voting-station.html", text: `Voting is open: \u201C${data.title}\u201D. Cast your vote before ${fmt.date(data.closes)}.` });
      },
      stats(rows) { set("st-a", rows.length); set("st-b", rows.filter((r) => r.status === "Open").length); set("st-c", votes.length); set("st-d", rows.filter((r) => r.status === "Closed").length); }
    });
    SKStore("Votes").subscribe((rows) => { votes = rows; if (h) h.redraw(); }, () => {});
  }
}