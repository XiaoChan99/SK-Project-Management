/* SK Project Monitor – Secretary module (live Firestore data)
   Load as a module on every Secretary page, after session.js and notifications.js:
     <script type="module" src="../Script/secretary.js"></script>
   The page to run comes from <body data-page="secretary-…">. Forms and tables are the ones already in each page; this file
   saves what the Secretary enters into Firestore and draws the lists from it (with loading placeholders).

   Firestore collections written by each module
     Meetings            meeting-management   { title, meetingType, date, time, venue, presiding, agenda[], status, attendance[], minutes, minutesStatus, attachments[], announced }
     Resolutions         sk-resolutions       { resolutionNo, title, description, date, status, approval{}, signedFile, publicFile, visibility, publishedAt, mirrorId }
     SecretaryDocuments  document-management  { title, category, docDate, owner, access, status, attachments[], published, publicFile, mirrorId }
     KKMembers           kk-membership        { fullName, birthdate, address, contact, registrationDate, retainUntil, status, consent }
     YouthOrganizations  youth-organizations  { name, orgType, status, contactPerson, contactDetails, address, attachments[] }
     ActivityLogs        every module         create-only audit trail (who did what, when)
     Counters            resolutions          atomic resolution numbers (SK-RES-YYYY-NNN)
     Documents / Announcements                public copies written when something is published (source: "secretary")
     Notifications       every module         alerts for the council (admins) and residents, through SKNotify
   Files need no Firebase Storage. The browser reads each file, shrinks photos, cuts it into pieces and keeps the pieces in Firestore:
     Files/<id> + Files/<id>/parts/<n>               working copies (Secretary and council only)
     PublicFiles/<id> + PublicFiles/<id>/parts/<n>   published copies (anyone can open them through file.html)  */
import { SKStore, friendly } from "./admin-store.js";
import { db } from "./firebase-config.js";
import { doc, collection, query, where, getDoc, getDocs, setDoc, deleteDoc, runTransaction, serverTimestamp } from "https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js";

/* ===================== constants ===================== */
const YEAR = new Date().getFullYear();
const COLS = { meetings: "Meetings", resolutions: "Resolutions", docs: "SecretaryDocuments", kk: "KKMembers", orgs: "YouthOrganizations", logs: "ActivityLogs" };
const NEEDS = {
  "secretary-dashboard": ["meetings", "resolutions", "docs", "kk", "orgs", "logs"],
  "secretary-meetings": ["meetings"], "secretary-resolutions": ["resolutions"], "secretary-documents": ["docs"],
  "secretary-members": ["kk", "logs"], "secretary-orgs": ["orgs"], "secretary-publication": ["resolutions", "docs", "meetings", "logs"]
};
const MINUTES_STATUS = ["Not started", "Draft", "For Confirmation", "Confirmed", "Archived"];
const MAX_BYTES = 5 * 1024 * 1024;          // per file, after images are shrunk
const CHUNK = 700000;                        // base64 characters per Firestore document (a document can hold about 1 MB)
const ALLOWED = /^(application\/pdf|image\/(png|jpe?g|webp)|application\/(msword|vnd\.openxmlformats-officedocument\.(wordprocessingml\.document|spreadsheetml\.sheet))|text\/plain)$/;
const MIRROR_TYPE = { Resolutions: "Resolution", Planning: "Plan", Financial: "Financial", Accomplishments: "Report", Meetings: "Report", Administrative: "Report", Other: "Report" };
const PH_MOBILE = /^(09\d{9}|\+639\d{9})$/;

const store = {}; Object.keys(COLS).forEach((k) => (store[k] = SKStore(COLS[k])));
const mirrorDocs = SKStore("Documents"), mirrorNotices = SKStore("Announcements");
const D = { meetings: [], resolutions: [], docs: [], kk: [], orgs: [], logs: [] };
const loaded = new Set();
let failure = "", currentPage = "";

/* ===================== helpers ===================== */
const $ = (id) => document.getElementById(id);
const val = (id) => { const el = $(id); return el ? String(el.value).trim().replace(/[ \t]+/g, " ") : ""; };
const raw = (id) => { const el = $(id); return el ? String(el.value) : ""; };
const setVal = (id, v) => { const el = $(id); if (el) el.value = v == null ? "" : v; };
const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const lc = (s) => String(s == null ? "" : s).toLowerCase();
const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };
const fdate = (d) => { if (!d) return "\u2014"; const t = new Date(String(d).slice(0, 10) + "T00:00:00"); return isNaN(t) ? esc(d) : t.toLocaleDateString("en-PH", { month: "short", day: "numeric", year: "numeric" }); };
const fmonth = (d) => { if (!d) return "\u2014"; const t = new Date(String(d).slice(0, 10) + "T00:00:00"); return isNaN(t) ? esc(d) : t.toLocaleDateString("en-PH", { month: "short", year: "numeric" }); };
const ftime = (t) => { if (!t) return ""; const [h, m] = String(t).split(":").map(Number); if (isNaN(h)) return esc(t); return `${((h + 11) % 12) + 1}:${String(m || 0).padStart(2, "0")} ${h >= 12 ? "PM" : "AM"}`; };
const icons = () => { if (window.lucide) window.lucide.createIcons(); };
const me = () => (window.SKAuth && SKAuth.current()) || {};
const ready = () => (NEEDS[currentPage] || []).every((k) => loaded.has(k));
const tsMs = (t) => (t && t.toMillis ? t.toMillis() : t && t.seconds ? t.seconds * 1000 : Date.now());
const ageOf = (dob) => { const b = new Date(dob + "T00:00:00"); if (isNaN(b)) return null; const n = new Date(); let a = n.getFullYear() - b.getFullYear(); if (n < new Date(n.getFullYear(), b.getMonth(), b.getDate())) a--; return a; };
const slug = (s) => String(s || "file").replace(/[^A-Za-z0-9._-]+/g, "_").slice(0, 80);
const att = (l) => (Array.isArray(l) ? l : []);
const badge = (tone, text) => `<span class="badge ${tone}">${esc(text)}</span>`;
const STATUS_TONE = { Draft: "warn", "Under Review": "info", Approved: "ok", Published: "ok", Archived: "plain", Scheduled: "info", Completed: "ok", Postponed: "warn", Cancelled: "bad", Active: "ok", Inactive: "warn", Transferred: "info", Pending: "warn", Recorded: "ok" };
const sb = (s) => badge(STATUS_TONE[s] || "plain", s);
const ib = (act, id, icon, title, cls = "") => `<button type="button" class="icon-act ${cls}" data-act="${act}" data-id="${esc(id)}" title="${esc(title)}" aria-label="${esc(title)}"><i data-lucide="${icon}"></i></button>`;
const setText = (id, v) => { const el = $(id); if (el) el.textContent = v; };

function say(kind, title, text) {
  if (window.Swal) return Swal.fire({ icon: kind, title, text, confirmButtonColor: "#225808", heightAuto: false });
  alert(title + (text ? "\n" + text : "")); return Promise.resolve();
}
function toast(msg) { if (window.Swal) Swal.fire({ toast: true, position: "top-end", icon: "success", title: msg, showConfirmButton: false, timer: 2400, timerProgressBar: true }); else if (window.showToast) window.showToast(msg); }
async function ask(title, text, yes, danger = true) {
  if (window.Swal) { const r = await Swal.fire({ icon: danger ? "warning" : "question", title, text, showCancelButton: true, confirmButtonText: yes || "Yes", cancelButtonText: "Cancel", reverseButtons: true, confirmButtonColor: danger ? "#b42318" : "#225808", cancelButtonColor: "#56664a", heightAuto: false }); return r.isConfirmed; }
  return confirm(title + (text ? "\n" + text : ""));
}
async function askText(title, label) {
  if (window.Swal) {
    const r = await Swal.fire({ title, input: "textarea", inputLabel: label, showCancelButton: true, confirmButtonColor: "#225808", heightAuto: false, inputValidator: (v) => (!String(v).trim() ? "Please write a short reason." : undefined) });
    return r.isConfirmed ? String(r.value || "").trim() : null;
  }
  const v = prompt(title + "\n" + label); return v == null ? null : v.trim();
}
const fail = (e) => say("error", "Could not save", e && e.message && !e.code ? e.message : friendly(e));
/* Runs a save with the button disabled so a double click cannot save twice. */
async function busy(btn, fn) {
  if (btn && btn.disabled) return;
  const old = btn ? btn.innerHTML : ""; if (btn) { btn.disabled = true; btn.textContent = "Saving\u2026"; }
  try { return await fn(); } catch (e) { fail(e); } finally { if (btn) { btn.disabled = false; btn.innerHTML = old; icons(); } }
}

/* Notifications: the council (admins) and residents */
const tell = (text, icon, href) => { return; /* Script/activity-notifier.js now notifies the admins from the live Firestore data, so this would double up. */ const N = window.SKNotify; if (N) N.push(N.ADMIN, { icon, type: "general", href: href || "dashboard.html", text: `${me().name || "The SK Secretary"}: ${text}` }); };
const tellResidents = (text, icon, key, href) => { const N = window.SKNotify; if (N) N.broadcast("resident", { key, icon, type: "announcement", href: href || "dashboard.html", text }); };

/* Audit trail: create-only records of every important action */
async function log(action, recordType, recordId, summary) {
  try { await store.logs.add({ actorName: me().name || "Secretary", actorEmail: me().email || "", action, recordType, recordId: recordId || "", summary: String(summary || "").slice(0, 300) }); }
  catch (e) { console.warn("[secretary] could not write the activity log:", e && e.code || e); }
}
async function historyHtml(recordId) {
  try {
    const snap = await getDocs(query(collection(db, "ActivityLogs"), where("recordId", "==", recordId)));
    const rows = snap.docs.map((d) => d.data()).sort((a, b) => tsMs(b.createdAt) - tsMs(a.createdAt));
    return rows.length ? `<ul class="history">${rows.map((r) => `<li><strong>${esc(r.action)}</strong> \u2014 ${esc(r.summary || "")}<br><span class="muted">${esc(r.actorName || "")} \u2022 ${new Date(tsMs(r.createdAt)).toLocaleString("en-PH")}</span></li>`).join("")}</ul>` : `<p class="muted">No activity recorded yet.</p>`;
  } catch (e) { return `<p class="muted">History is not available right now.</p>`; }
}

/* ===================== loading bones ===================== */
const bone = (w, h = 12, extra = "") => `<span class="sec-bone" style="width:${w}%;height:${h}px;${extra}"></span>`;
const skel = (cols, n = 4) => Array.from({ length: n }, (_, i) => `<tr aria-hidden="true">${Array.from({ length: cols }, (_, c) => `<td>${bone(c === 0 ? 70 : 38 + ((c * 17 + i * 11) % 45))}</td>`).join("")}</tr>`).join("");
const state = (cols) => (failure ? `<tr><td colspan="${cols}" style="padding:18px;color:var(--danger)">${esc(failure)}</td></tr>` : !ready() ? skel(cols) : "");
const empty = (cols, msg) => `<tr><td colspan="${cols}" style="padding:18px;color:var(--muted)">${msg}</td></tr>`;
const liBones = (n = 3) => Array.from({ length: n }, (_, i) => `<li aria-hidden="true">${bone(72 - i * 9)}<div style="height:8px"></div>${bone(42 + i * 7, 9)}</li>`).join("");
const fill = (id, html) => { const el = $(id); if (el) el.innerHTML = html; };

/* ===================== files (kept in Firestore, no Storage needed) ===================== */
const newId = () => (window.crypto && crypto.randomUUID ? crypto.randomUUID().replace(/-/g, "") : Date.now().toString(36) + Math.random().toString(36).slice(2, 10));
/* Photos are scaled down and re-saved as JPEG so they fit comfortably; everything else is stored as it is. */
async function shrinkImage(file) {
  if (!/^image\/(png|jpe?g|webp)$/.test(file.type) || typeof createImageBitmap !== "function") return file;
  try {
    const bmp = await createImageBitmap(file), scale = Math.min(1, 1800 / Math.max(bmp.width, bmp.height));
    if (scale === 1 && file.size <= 1.5 * 1024 * 1024) return file;
    const c = document.createElement("canvas"); c.width = Math.round(bmp.width * scale); c.height = Math.round(bmp.height * scale);
    c.getContext("2d").drawImage(bmp, 0, 0, c.width, c.height);
    const blob = await new Promise((r) => c.toBlob(r, "image/jpeg", 0.82));
    return blob && blob.size < file.size ? new File([blob], file.name.replace(/\.\w+$/, "") + ".jpg", { type: "image/jpeg" }) : file;
  } catch (e) { return file; }
}
const toBase64 = (blob) => new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(String(r.result).split(",")[1] || ""); r.onerror = () => rej(new Error("The file could not be read.")); r.readAsDataURL(blob); });
async function putFile(coll, id, blob, meta) {
  const b64 = await toBase64(blob), n = Math.max(1, Math.ceil(b64.length / CHUNK));
  await setDoc(doc(db, coll, id), Object.assign({}, meta, { size: blob.size, chunks: n, createdAt: serverTimestamp() }));
  for (let k = 0; k < n; k++) await setDoc(doc(db, coll, id, "parts", String(k).padStart(3, "0")), { i: k, data: b64.slice(k * CHUNK, (k + 1) * CHUNK) });
}
async function getFile(coll, id) {
  const m = await getDoc(doc(db, coll, id)); if (!m.exists()) throw new Error("The file was not found. It may have been removed.");
  const meta = m.data(), snap = await getDocs(collection(db, coll, id, "parts"));
  const parts = snap.docs.map((d) => d.data()).sort((a, b) => a.i - b.i);
  if (parts.length !== meta.chunks) throw new Error("The file is incomplete. Upload it again.");
  const arrays = parts.map((p) => { const bin = atob(p.data), u = new Uint8Array(bin.length); for (let k = 0; k < bin.length; k++) u[k] = bin.charCodeAt(k); return u; });
  return { meta, blob: new Blob(arrays, { type: meta.type || "application/octet-stream" }) };
}
async function removeFile(coll, id) {
  const snap = await getDocs(collection(db, coll, id, "parts"));
  await Promise.all(snap.docs.map((d) => deleteDoc(d.ref))); await deleteDoc(doc(db, coll, id));
}
const prepared = new WeakMap();
/* Checks a file (type and size, after photos are shrunk) WITHOUT writing anything, so a refused file never leaves a record behind. */
async function prepare(f) {
  if (prepared.has(f)) return prepared.get(f);
  if (!ALLOWED.test(f.type)) throw new Error(`${f.name}: only PDF, Word, Excel, image or text files are allowed.`);
  const blob = await shrinkImage(f);
  if (blob.size > MAX_BYTES) throw new Error(`${f.name} is ${(blob.size / 1048576).toFixed(1)} MB. The limit is 5 MB. Compress it, or paste a link to the file instead.`);
  prepared.set(f, blob); return blob;
}
const checkFiles = (files) => Promise.all(files.map(prepare));
async function uploadFiles(folder, id, files) {
  const out = [];
  for (const f of files) {
    const blob = await prepare(f);
    const fileId = newId();
    await putFile("Files", fileId, blob, { name: blob.name || f.name, type: blob.type || f.type, folder, ref: id });
    out.push({ name: blob.name || f.name, fileId, size: blob.size, type: blob.type || f.type });
  }
  return out;
}
const linkFile = (url) => { if (!url) return null; if (!/^https?:\/\//i.test(url)) throw new Error("A file link must start with http:// or https://"); return { name: new URL(url).hostname + " (link)", link: url }; };
const filesOf = (id) => { const el = $(id); return el && el.files ? [...el.files] : []; };
async function openFile(a, download) {
  if (!a) return;
  if (a.link) return void window.open(a.link, "_blank", "noopener");
  const win = download ? null : window.open("", "_blank");               // opened straight away so the browser does not block it
  try {
    const { meta, blob } = await getFile("Files", a.fileId), url = URL.createObjectURL(blob);
    if (download) { const l = document.createElement("a"); l.href = url; l.download = a.name || meta.name || "file"; l.click(); }
    else if (win) { win.opener = null; win.location.href = url; }
    setTimeout(() => URL.revokeObjectURL(url), 60000);
  } catch (e) { if (win) win.close(); say("error", "Could not open the file", e && e.message && !e.code ? e.message : friendly(e)); }
}
/* A published copy goes to PublicFiles so residents can open it (through file.html); the working file stays private. */
async function makePublicCopy(a) {
  if (!a) return null;
  if (a.link) return { name: a.name, link: a.link, url: a.link };
  const { meta, blob } = await getFile("Files", a.fileId), pid = newId();
  await putFile("PublicFiles", pid, blob, { name: meta.name, type: meta.type });
  return { name: a.name, fileId: pid, type: meta.type, size: meta.size, url: new URL("../file.html?f=" + pid, location.href).href };
}
const dropPublicCopy = (a) => { if (a && a.fileId) removeFile("PublicFiles", a.fileId).catch(() => {}); };
const dropFiles = (list) => att(list).forEach((a) => a.fileId && removeFile("Files", a.fileId).catch(() => {}));
const fileBtns = (list, key) => att(list).map((a, i) => `<button type="button" class="file-link" data-file="${key}" data-i="${i}">${esc(a.name)}</button>`).join(" \u00B7 ") || '<span class="muted">\u2014</span>';

/* ===================== pop-ups (used for the less common actions) ===================== */
function modalShell(title, body, wide) {
  const back = document.createElement("div"); back.className = "modal-backdrop";
  back.innerHTML = `<div class="modal${wide ? " wide" : ""}" role="dialog" aria-modal="true" aria-label="${esc(title)}"><div class="modal-header"><h3>${esc(title)}</h3><button type="button" class="icon-close" data-x aria-label="Close">\u00D7</button></div>${body}</div>`;
  back.addEventListener("click", (e) => { if (e.target === back || e.target.closest("[data-x]")) back.remove(); });
  document.body.appendChild(back); return back;
}
function infoModal(title, html) { const m = modalShell(title, html + '<div class="modal-actions"><button type="button" class="btn ghost" data-x>Close</button></div>', true); icons(); return m; }
const dl = (pairs) => `<dl class="detail">${pairs.filter((p) => p[1] !== undefined && p[1] !== "" && p[1] !== null).map(([k, v]) => `<dt>${esc(k)}</dt><dd>${v}</dd>`).join("")}</dl>`;
/* A small form pop-up: fields = [{ name, label, type, req, opts, full, default, hint, rows }] */
function formModal({ title, fields, values = {}, submit = "Save", onSubmit }) {
  const field = (f) => {
    const id = "mf_" + f.name, v = values[f.name] !== undefined ? values[f.name] : f.default !== undefined ? f.default : "";
    const lab = `<label for="${id}">${esc(f.label)}${f.req ? ' <span style="color:var(--danger)">*</span>' : ""}</label>`, hint = f.hint ? `<small class="muted">${esc(f.hint)}</small>` : "";
    const ctl = f.type === "textarea" ? `<textarea id="${id}" name="${f.name}" rows="${f.rows || 3}">${esc(v)}</textarea>`
      : f.type === "select" ? `<select id="${id}" name="${f.name}">${f.opts.map((o) => `<option${o === v ? " selected" : ""}>${esc(o)}</option>`).join("")}</select>`
      : f.type === "attach" ? `<div class="attach"><input type="file" id="${id}" name="${f.name}"><input type="url" data-link placeholder="\u2026or paste a link"></div>`
      : `<input id="${id}" name="${f.name}" type="${f.type || "text"}" value="${esc(v)}"${f.max ? ` max="${f.max}"` : ""}>`;
    return `<div class="form-group${f.full ? " full" : ""}">${lab}${ctl}${hint}</div>`;
  };
  const back = modalShell(title, `<form novalidate><div class="form-grid">${fields.map(field).join("")}</div><div class="form-error" role="alert"></div><div class="modal-actions"><button type="button" class="btn ghost" data-x>Cancel</button><button class="btn dark" type="submit">${esc(submit)}</button></div></form>`);
  const form = back.querySelector("form"), err = back.querySelector(".form-error"), btn = form.querySelector('[type="submit"]');
  form.addEventListener("submit", async (e) => {
    e.preventDefault(); err.textContent = "";
    const v = {};
    fields.forEach((f) => { const el = form.elements[f.name]; v[f.name] = f.type === "attach" ? { file: el.files[0] || null, link: form.querySelector("[data-link]").value.trim() } : f.type === "textarea" ? el.value.trim() : String(el.value).trim(); });
    for (const f of fields) if (f.req && f.type !== "attach" && !v[f.name]) { err.textContent = `${f.label} is required.`; return; }
    btn.disabled = true; const old = btn.textContent; btn.textContent = "Saving\u2026";
    try { await onSubmit(v); back.remove(); } catch (ex) { err.textContent = ex && ex.message && !ex.code ? ex.message : friendly(ex); btn.disabled = false; btn.textContent = old; }
  });
  return back;
}

/* ===================== MEETINGS ===================== */
const mtg = (id) => D.meetings.find((m) => m.id === id);
const counts = (list) => { const c = { Present: 0, Absent: 0, Excused: 0 }; att(list).forEach((a) => (c[a.status] = (c[a.status] || 0) + 1)); return c; };
let attendList = [], recSel = "";

const agendaItems = () => [...document.querySelectorAll("#agenda li span")].map((s) => s.textContent.trim()).filter(Boolean);
function addAgendaItem(text) {
  const li = document.createElement("li");
  li.innerHTML = '<i data-lucide="grip-vertical"></i><span></span><button type="button" class="icon-act danger" aria-label="Remove item" data-agenda-del><i data-lucide="x"></i></button>';
  li.querySelector("span").textContent = text; $("agenda").appendChild(li); icons();
}
function resetMeetingForm() {
  $("m-title").closest("form").reset(); setVal("m-id", ""); fill("agenda", ""); setVal("m-files", "");
  $("m-save").innerHTML = '<i data-lucide="save"></i> Save meeting'; $("m-cancel").hidden = true; $("m-note").className = "editing-note"; icons();
}
function editMeeting(m) {
  setVal("m-id", m.id); setVal("m-title", m.title); setVal("m-type", m.meetingType); setVal("m-pres", m.presiding); setVal("m-date", m.date); setVal("m-time", m.time); setVal("m-venue", m.venue);
  fill("agenda", ""); att(m.agenda).forEach(addAgendaItem);
  $("m-save").innerHTML = '<i data-lucide="save"></i> Update meeting'; $("m-cancel").hidden = false;
  const n = $("m-note"); n.textContent = `Editing \u201C${m.title}\u201D. New files you attach are added to the ones already saved.`; n.className = "editing-note on";
  icons(); $("m-title").scrollIntoView({ behavior: "smooth", block: "center" });
}
async function saveMeeting(btn) {
  const id = val("m-id"), v = { title: val("m-title"), meetingType: val("m-type"), presiding: val("m-pres"), date: raw("m-date"), time: raw("m-time"), venue: val("m-venue"), agenda: agendaItems() };
  if (!v.title) return say("warning", "Title needed", "Give the meeting a title.");
  if (!v.date || !v.time) return say("warning", "Date and time needed", "Choose the date and time of the meeting.");
  if (!id && v.date < today()) return say("warning", "Pick today or a later date", "A new meeting cannot be scheduled in the past.");
  await busy(btn, async () => {
    const files = filesOf("m-files");
    if (id) {
      const m = mtg(id); if (!m) throw new Error("That meeting no longer exists.");
      await store.meetings.update(id, Object.assign({}, v, { attachments: att(m.attachments).concat(await uploadFiles("meetings", id, files)) }));
      await log("Meeting updated", "Meeting", id, `${v.title} (${v.date})`);
    } else {
      await checkFiles(files);
      const r = await store.meetings.add(Object.assign({}, v, { status: "Scheduled", minutesStatus: "Not started", minutes: "", attendance: [], attachments: [], announced: false }));
      if (files.length) { try { await store.meetings.update(r.id, { attachments: await uploadFiles("meetings", r.id, files) }); } catch (e) { await store.meetings.remove(r.id).catch(() => {}); throw e; } }
      await log("Meeting scheduled", "Meeting", r.id, `${v.title} on ${v.date} ${v.time}`);
      tell(`scheduled ${v.meetingType}: \u201C${v.title}\u201D on ${fdate(v.date)} at ${ftime(v.time)}, ${v.venue || "venue to be announced"}.`, "calendar-plus", "dashboard.html");
    }
    resetMeetingForm(); toast(id ? "Meeting updated." : "Meeting scheduled.");
  });
}
/* attendance + minutes form */
const rosterFromLast = () => { const last = D.meetings.filter((x) => att(x.attendance).length).sort((a, b) => String(b.date).localeCompare(String(a.date)))[0]; return last ? att(last.attendance).map((a) => ({ name: a.name, position: a.position, present: true })) : []; };
function drawAttend() {
  $("attend").innerHTML = attendList.length ? attendList.map((a, i) => `<label class="att-row"><input type="checkbox" data-att="${i}"${a.present ? " checked" : ""}><span>${esc(a.name)} <small>(${esc(a.position)})</small></span></label>`).join("") : '<span class="muted">No attendees yet. Add them below.</span>';
}
function selectRecordMeeting(id) {
  recSel = id; const m = mtg(id);
  if (!m) { attendList = []; setVal("am-notes", ""); setVal("am-status", "Not started"); $("am-held").checked = false; drawAttend(); return; }
  attendList = att(m.attendance).length ? att(m.attendance).map((a) => ({ name: a.name, position: a.position, present: a.status === "Present" })) : rosterFromLast();
  setVal("am-notes", m.minutes || ""); setVal("am-status", m.minutesStatus || "Not started"); $("am-held").checked = m.status === "Completed"; drawAttend();
}
async function saveRecord(btn) {
  const id = val("am-meeting"), m = mtg(id);
  if (!m) return say("warning", "Choose a meeting", "Pick the meeting whose attendance and minutes you are recording.");
  const minutes = raw("am-notes").trim(), status = val("am-status"), held = $("am-held").checked;
  if (held && !attendList.length) return say("warning", "Add the attendees", "Add at least one attendee before marking the meeting as held.");
  if (["Confirmed", "Archived"].includes(status) && minutes.length < 20) return say("warning", "Write the minutes first", "The minutes need to be written before they are confirmed or archived.");
  await busy(btn, async () => {
    const attendance = attendList.map((a) => ({ name: a.name, position: a.position, status: a.present ? "Present" : "Absent" }));
    const attachments = att(m.attachments).concat(await uploadFiles("meetings", id, filesOf("am-files")));
    await store.meetings.update(id, { attendance, minutes, minutesStatus: status, attachments, status: held ? "Completed" : m.status });
    const c = counts(attendance);
    await log("Minutes & attendance saved", "Meeting", id, `${m.title}: ${c.Present} present, ${c.Absent} absent; minutes ${status}`);
    if (status !== (m.minutesStatus || "Not started") && ["Confirmed", "Archived"].includes(status)) tell(`${status.toLowerCase()} the minutes of \u201C${m.title}\u201D.`, "notebook-pen", "dashboard.html");
    setVal("am-files", ""); toast("Attendance and minutes saved.");
  });
}
function renderMeetings() {
  const sel = $("am-meeting");
  if (sel) {
    const list = D.meetings.filter((m) => m.status !== "Cancelled").sort((a, b) => String(b.date).localeCompare(String(a.date)));
    const sig = list.map((m) => m.id + m.title + m.date).join("|");
    if (sel.dataset.sig !== sig) {
      const keep = sel.value || recSel; sel.dataset.sig = sig;
      sel.innerHTML = list.length ? `<option value="">Choose a meeting\u2026</option>` + list.map((m) => `<option value="${esc(m.id)}">${esc(m.title)}, ${fdate(m.date)}</option>`).join("") : `<option value="">No meetings yet</option>`;
      if (keep && list.some((m) => m.id === keep)) sel.value = keep;
    }
    if (ready() && sel.value !== recSel && !document.activeElement?.closest?.("[data-sec=record]")) selectRecordMeeting(sel.value);
  }
  const rows = [...D.meetings].sort((a, b) => String(b.date + (b.time || "")).localeCompare(String(a.date + (a.time || ""))));
  $("rows").innerHTML = state(8) || (rows.length ? rows.map((m) => {
    const open = m.status === "Scheduled" || m.status === "Postponed", c = counts(m.attendance), total = att(m.attendance).length;
    return `<tr><td><strong>${esc(m.title)}</strong><div class="muted">${sb(m.status)}${m.announced ? " Announced" : ""}</div></td><td>${esc(m.meetingType)}</td><td>${fdate(m.date)} \u00B7 ${ftime(m.time)}</td><td>${esc(m.venue || "\u2014")}</td><td>${esc(m.presiding || "\u2014")}</td>
      <td>${total ? `${c.Present} of ${total}` : '<span class="muted">Not recorded</span>'}</td><td>${badge(m.minutesStatus === "Confirmed" || m.minutesStatus === "Archived" ? "ok" : m.minutesStatus === "Not started" || !m.minutesStatus ? "plain" : "warn", m.minutesStatus || "Not started")}</td>
      <td class="row-actions">${ib("mtg:view", m.id, "eye", "Details")}${open ? ib("mtg:edit", m.id, "pencil", "Edit") + ib(m.announced ? "mtg:unannounce" : "mtg:announce", m.id, m.announced ? "eye-off" : "megaphone", m.announced ? "Remove the public notice" : "Announce to residents") + ib("mtg:cancel", m.id, "calendar-x", "Cancel or postpone", "danger") : ""}</td></tr>`;
  }).join("") : empty(8, "No meetings yet. Schedule one with the form above."));
}
async function viewMeeting(m) {
  const c = counts(m.attendance);
  infoModal(m.title, dl([["Type", esc(m.meetingType)], ["When", `${fdate(m.date)} ${ftime(m.time)}`], ["Venue", esc(m.venue)], ["Presiding", esc(m.presiding || "\u2014")], ["Status", sb(m.status) + (m.statusNote ? ` <span class="muted">${esc(m.statusNote)}</span>` : "")],
    ["Agenda", att(m.agenda).length ? `<ol style="margin:0;padding-left:18px">${att(m.agenda).map((l) => `<li>${esc(l)}</li>`).join("")}</ol>` : "\u2014"],
    ["Attendance", att(m.attendance).length ? `${c.Present} present \u2022 ${c.Absent} absent<br>${att(m.attendance).map((a) => `${esc(a.name)} <span class="muted">(${esc(a.position)} \u2013 ${esc(a.status)})</span>`).join("<br>")}` : "Not recorded yet"],
    ["Minutes", m.minutes ? `${esc(m.minutesStatus)}<br>${esc(m.minutes)}` : "Not recorded yet"], ["Files", fileBtns(m.attachments, "meetings:" + m.id)]]) + `<h4>History</h4>` + await historyHtml(m.id));
}
async function announceMeeting(m) {
  if (!(await ask(m.announced ? "Announce again?" : "Announce to residents?", `A public notice for \u201C${m.title}\u201D will be posted and residents will be notified.`, "Yes, announce", false))) return;
  try {
    const body = `${m.meetingType} on ${fdate(m.date)} at ${ftime(m.time)}, ${m.venue || "venue to be announced"}.${att(m.agenda).length ? "\n\nAgenda:\n" + att(m.agenda).map((a, i) => `${i + 1}. ${a}`).join("\n") : ""}`;
    const n = await mirrorNotices.add({ title: `Notice: ${m.title}`, date: today(), visibility: "Published", body, source: "secretary", meetingId: m.id });
    await store.meetings.update(m.id, { announced: true, announcedAt: today(), noticeId: n.id });
    await log("Meeting announced", "Meeting", m.id, m.title);
    tellResidents(`Meeting notice: ${m.title} on ${fdate(m.date)}, ${ftime(m.time)} at ${m.venue || "the venue to be announced"}.`, "calendar-days", "mtg-" + m.id + "-" + m.date);
    toast("Notice published.");
  } catch (e) { fail(e); }
}
async function unannounceMeeting(m, reason) {
  if (reason == null) reason = await askText("Remove the public notice?", "Give a reason. It is saved in the activity log.");
  if (reason == null) return false;
  try {
    if (m.noticeId) await mirrorNotices.remove(m.noticeId).catch(() => {});
    await store.meetings.update(m.id, { announced: false, noticeId: null });
    await log("Meeting notice removed", "Meeting", m.id, `${m.title}: ${reason}`); return true;
  } catch (e) { fail(e); return false; }
}
async function cancelMeeting(m) {
  const res = window.Swal ? await Swal.fire({ title: "Cancel or postpone?", input: "select", inputOptions: { Cancelled: "Cancel the meeting", Postponed: "Postpone the meeting" }, inputValue: "Postponed", showCancelButton: true, confirmButtonColor: "#225808", heightAuto: false }) : { isConfirmed: confirm("Cancel this meeting?"), value: "Cancelled" };
  if (!res.isConfirmed) return;
  const reason = await askText(res.value === "Cancelled" ? "Reason for cancelling" : "Reason for postponing", "This is saved in the activity log.");
  if (reason === null) return;
  try {
    await store.meetings.update(m.id, { status: res.value, statusNote: reason });
    await log(`Meeting ${res.value.toLowerCase()}`, "Meeting", m.id, `${m.title}: ${reason}`);
    tell(`${res.value.toLowerCase()} \u201C${m.title}\u201D (${reason}).`, "calendar-x", "dashboard.html");
    if (m.announced) {
      await mirrorNotices.add({ title: `${res.value}: ${m.title}`, date: today(), visibility: "Published", body: `The ${String(m.meetingType).toLowerCase()} scheduled for ${fdate(m.date)} has been ${res.value.toLowerCase()}. ${reason}`, source: "secretary", meetingId: m.id });
      tellResidents(`${res.value}: ${m.title} (${fdate(m.date)}).`, "calendar-x", "mtg-" + res.value + "-" + m.id);
    }
  } catch (e) { fail(e); }
}

/* ===================== RESOLUTIONS ===================== */
const resol = (id) => D.resolutions.find((r) => r.id === id);
async function nextResolutionNo(year) {
  const prefix = `SK-RES-${year}-`;
  const base = D.resolutions.map((r) => (String(r.resolutionNo).startsWith(prefix) ? parseInt(String(r.resolutionNo).slice(prefix.length), 10) || 0 : 0)).reduce((a, b) => Math.max(a, b), 0);
  const ref = doc(db, "Counters", "resolutions-" + year);
  const n = await runTransaction(db, async (tx) => { const s = await tx.get(ref); const next = Math.max(s.exists() ? s.data().seq : 0, base) + 1; tx.set(ref, { seq: next, year, updatedAt: serverTimestamp() }); return next; });
  return prefix + String(n).padStart(3, "0");
}
const previewNo = () => { const y = (raw("r-date") || today()).slice(0, 4), p = `SK-RES-${y}-`; const n = D.resolutions.map((r) => (String(r.resolutionNo).startsWith(p) ? parseInt(String(r.resolutionNo).slice(p.length), 10) || 0 : 0)).reduce((a, b) => Math.max(a, b), 0) + 1; return p + String(n).padStart(3, "0"); };
function resetResolutionForm() {
  $("r-title").closest("form").reset(); setVal("r-id", ""); setVal("r-file", ""); setVal("r-date", today());
  $("r-save").innerHTML = '<i data-lucide="save"></i> Save draft'; $("r-cancel").hidden = true; $("r-note").className = "editing-note"; setVal("r-no", ""); $("r-no").placeholder = "Assigned when you save"; icons();
}
function editResolution(r) {
  setVal("r-id", r.id); setVal("r-no", r.resolutionNo); setVal("r-date", r.date); setVal("r-title", r.title); setVal("r-desc", r.description); setVal("r-link", "");
  $("r-save").innerHTML = '<i data-lucide="save"></i> Update draft'; $("r-cancel").hidden = false;
  const n = $("r-note"); n.textContent = `Editing draft ${r.resolutionNo}. Choose a new file or link only if you want to replace the signed copy.`; n.className = "editing-note on"; icons(); $("r-title").scrollIntoView({ behavior: "smooth", block: "center" });
}
async function doSubmitResolution(id, r) {
  await store.resolutions.update(id, { status: "Under Review", submittedAt: today() });
  await log("Submitted for review", "Resolution", id, `${r.resolutionNo}: ${r.title}`);
  tell(`submitted ${r.resolutionNo} \u201C${r.title}\u201D for council review.`, "scroll-text", "dashboard.html");
}
async function saveResolution(btn, andSubmit) {
  const id = val("r-id"), title = val("r-title"), description = raw("r-desc").trim(), date = raw("r-date") || today();
  if (!title) return say("warning", "Title needed", "Give the resolution a title.");
  if (!description) return say("warning", "Description needed", "Write the resolution text.");
  if (andSubmit && description.length < 40) return say("warning", "Resolution text is too short", "Write the full resolution text before submitting it for review.");
  if (andSubmit && !(await ask("Submit for review?", "The resolution will be sent for council review and can no longer be edited.", "Yes, submit", false))) return;
  await busy(btn, async () => {
    const file = filesOf("r-file")[0], link = linkFile(val("r-link"));
    let signed = file ? (await uploadFiles("resolutions", id || "new-" + Date.now(), [file]))[0] : link;
    let rid = id, rec;
    if (id) {
      rec = resol(id); if (!rec || rec.status !== "Draft") throw new Error("Only drafts can be edited.");
      await store.resolutions.update(id, Object.assign({ title, description, date }, signed ? { signedFile: signed } : {}));
      await log("Draft edited", "Resolution", id, `${rec.resolutionNo}: ${title}`);
    } else {
      const no = await nextResolutionNo(Number(date.slice(0, 4)) || YEAR);
      const ref = await store.resolutions.add({ resolutionNo: no, title, description, date, status: "Draft", visibility: "Private", signedFile: signed || null });
      rid = ref.id; rec = { resolutionNo: no, title };
      await log("Draft created", "Resolution", rid, `${no}: ${title}`);
    }
    if (andSubmit) await doSubmitResolution(rid, rec);
    resetResolutionForm(); toast(andSubmit ? `${rec.resolutionNo} submitted for review.` : `${rec.resolutionNo} saved as a draft.`);
  });
}
function renderResolutions() {
  if ($("r-no") && !val("r-id")) $("r-no").placeholder = ready() ? "Next: " + previewNo() : "Assigned when you save";
  const rows = [...D.resolutions].sort((a, b) => String(b.resolutionNo).localeCompare(String(a.resolutionNo)));
  $("rows").innerHTML = state(6) || (rows.length ? rows.map((r) => {
    const ap = r.approval || {};
    const acts = { Draft: ib("res:edit", r.id, "pencil", "Edit draft") + ib("res:submit", r.id, "send", "Submit for review") + ib("res:del", r.id, "trash-2", "Delete draft", "danger"),
      "Under Review": ib("res:approve", r.id, "circle-check", "Record the council outcome") + ib("res:signed", r.id, "file-up", "Signed copy"),
      Approved: ib("res:signed", r.id, "file-up", "Signed copy") + ib("res:publish", r.id, "globe", "Publish") + ib("res:archive", r.id, "archive", "Archive"),
      Published: ib("res:unpublish", r.id, "eye-off", "Unpublish") + ib("res:archive", r.id, "archive", "Archive"), Archived: "" }[r.status] || "";
    return `<tr><td><strong>${esc(r.resolutionNo)}</strong></td><td>${esc(r.title)}${r.signedFile ? `<div><button type="button" class="file-link" data-file="resolutions:${esc(r.id)}:signed">${esc(r.signedFile.name)}</button></div>` : ""}</td><td>${fdate(r.date)}</td>
      <td>${ap.outcome ? `${esc(ap.approvedBy || "Council")} \u00B7 ${fdate(ap.approvedOn)}` : r.status === "Draft" ? "Not yet approved" : "Pending"}</td><td>${sb(r.status)}</td>
      <td class="row-actions">${ib("res:view", r.id, "eye", "Details")}${acts}</td></tr>`;
  }).join("") : empty(6, "No resolutions yet. Use the form above to start a draft."));
}
async function viewResolution(r) {
  const ap = r.approval || {};
  infoModal(`${r.resolutionNo} \u2014 ${r.title}`, dl([["Number", `<strong>${esc(r.resolutionNo)}</strong>`], ["Date", fdate(r.date)], ["Status", sb(r.status)], ["Resolution text", esc(r.description)], ["Submitted for review", r.submittedAt ? fdate(r.submittedAt) : ""],
    ["Council outcome", ap.outcome ? `${esc(ap.outcome)} on ${fdate(ap.approvedOn)} \u2014 ${esc(ap.approvedBy || "")}${ap.remarks ? "<br>" + esc(ap.remarks) : ""}` : ""], ["Returned note", r.returnNote ? esc(r.returnNote) : ""],
    ["Signed copy", r.signedFile ? `<button type="button" class="file-link" data-file="resolutions:${esc(r.id)}:signed">${esc(r.signedFile.name)}</button>` : "None yet"], ["Published", r.status === "Published" ? fdate(r.publishedAt) : ""]]) + `<h4>History</h4>` + await historyHtml(r.id));
}
async function submitResolution(r) {
  if ((r.description || "").length < 40) return say("warning", "Resolution text is too short", "Write the full resolution text before submitting it for review.");
  if (!(await ask("Submit for review?", `${r.resolutionNo} will be sent for council review and can no longer be edited.`, "Yes, submit", false))) return;
  try { await doSubmitResolution(r.id, r); toast("Submitted for review."); } catch (e) { fail(e); }
}
function recordOutcome(r) {
  formModal({ title: `Council outcome \u2014 ${r.resolutionNo}`, submit: "Save outcome",
    fields: [{ name: "outcome", label: "Outcome", type: "select", opts: ["Approved", "Returned for revision"], full: 1 }, { name: "approvedOn", label: "Date of council action", type: "date", req: 1, default: today(), max: today() },
      { name: "approvedBy", label: "Approving body / session", req: 1, default: "SK Council, Regular Session" }, { name: "remarks", label: "Remarks / vote summary", type: "textarea", full: 1 }],
    onSubmit: async (v) => {
      if (v.approvedOn > today()) throw new Error("The date of council action cannot be in the future.");
      if (v.outcome === "Approved") {
        await store.resolutions.update(r.id, { status: "Approved", approval: { outcome: "Approved", approvedOn: v.approvedOn, approvedBy: v.approvedBy, remarks: v.remarks } });
        await log("Approval recorded", "Resolution", r.id, `${r.resolutionNo} approved by ${v.approvedBy} on ${v.approvedOn}`);
        tell(`recorded the approval of ${r.resolutionNo} \u201C${r.title}\u201D.`, "circle-check", "dashboard.html");
      } else {
        await store.resolutions.update(r.id, { status: "Draft", returnNote: `${v.approvedBy}: ${v.remarks || "Returned for revision."}`, approval: null });
        await log("Returned for revision", "Resolution", r.id, `${r.resolutionNo}: ${v.remarks || ""}`);
      }
    } });
}
function signedCopy(r) {
  formModal({ title: `Signed copy \u2014 ${r.resolutionNo}`, submit: "Save", fields: [{ name: "file", label: "Signed or approved resolution", type: "attach", full: 1, hint: r.signedFile ? `Current: ${r.signedFile.name}. Choosing a new file replaces it.` : "Upload the scanned signed copy (PDF or image) or paste a link." }],
    onSubmit: async (v) => {
      const next = v.file.file ? (await uploadFiles("resolutions", r.id, [v.file.file]))[0] : linkFile(v.file.link);
      if (!next) throw new Error("Choose a file or paste a link.");
      if (r.signedFile && r.signedFile.fileId) dropFiles([r.signedFile]);
      await store.resolutions.update(r.id, { signedFile: next });
      await log("Signed copy saved", "Resolution", r.id, `${r.resolutionNo}: ${next.name}`);
    } });
}
async function publishResolution(r, o = {}) {
  if (r.status !== "Approved") return say("warning", "Not approved yet", "Only approved resolutions can be published.");
  if (!r.signedFile) return say("warning", "Add the signed copy first", "Upload the signed or approved copy before publishing.");
  if (!o.confirmed && !(await ask("Publish to the public portal?", `${r.resolutionNo} will be visible to residents. The working file stays private.`, "Yes, publish", false))) return;
  try {
    const date = o.date || today(), pub = await makePublicCopy(r.signedFile, "resolutions", r.id);
    const m = await mirrorDocs.add({ title: `${r.resolutionNo} \u2014 ${r.title}`, type: "Resolution", reference: r.resolutionNo, filed: date, visibility: "Public", link: pub.url || pub.link || "", source: "secretary", sourceId: r.id });
    await store.resolutions.update(r.id, { status: "Published", visibility: "Public", publishedAt: date, publicFile: pub, mirrorId: m.id });
    await log("Published", "Resolution", r.id, `${r.resolutionNo} released to the public portal`);
    tell(`published ${r.resolutionNo} \u201C${r.title}\u201D to the public portal.`, "megaphone", "documentation.html");
    tellResidents(`New SK resolution published: ${r.resolutionNo} \u2014 ${r.title}.`, "scroll-text", "res-" + r.id + "-pub");
    toast("Published."); return true;
  } catch (e) { fail(e); }
}
async function unpublishResolution(r, reason, next = "Approved") {
  if (reason == null) reason = await askText("Unpublish this resolution?", "Give a reason. It is saved in the activity log.");
  if (reason == null) return false;
  try {
    if (r.mirrorId) await mirrorDocs.remove(r.mirrorId).catch(() => {});
    dropPublicCopy(r.publicFile);
    await store.resolutions.update(r.id, { status: next, visibility: "Private", publicFile: null, mirrorId: null, publishedAt: null });
    await log(next === "Archived" ? "Unpublished & archived" : "Unpublished", "Resolution", r.id, `${r.resolutionNo}: ${reason}`); return true;
  } catch (e) { fail(e); return false; }
}
async function archiveResolution(r) {
  if (!(await ask("Archive this resolution?", "It is kept for reference and removed from the public portal.", "Yes, archive", false))) return;
  if (r.status === "Published") { if (await unpublishResolution(r, "Archived by the Secretary", "Archived")) toast("Archived."); return; }
  try { await store.resolutions.update(r.id, { status: "Archived" }); await log("Archived", "Resolution", r.id, r.resolutionNo); toast("Archived."); } catch (e) { fail(e); }
}
async function deleteResolution(r) {
  if (!(await ask("Delete this draft?", `${r.resolutionNo} will be removed. The number is not reused.`, "Yes, delete"))) return;
  try { if (r.signedFile) dropFiles([r.signedFile]); await store.resolutions.remove(r.id); await log("Draft deleted", "Resolution", r.id, `${r.resolutionNo}: ${r.title}`); } catch (e) { fail(e); }
}

/* ===================== DOCUMENTS ===================== */
const dcm = (id) => D.docs.find((d) => d.id === id);
let docCat = "";
const publishable = (d) => d.access === "Public when approved";
function resetDocForm() {
  $("d-title").closest("form").reset(); setVal("d-id", ""); setVal("d-file", ""); $("d-save").innerHTML = '<i data-lucide="save"></i> Save document'; $("d-cancel").hidden = true; $("d-note").className = "editing-note"; setVal("d-date", today()); icons();
}
function editDoc(d) {
  setVal("d-id", d.id); setVal("d-title", d.title); setVal("d-cat", d.category); setVal("d-date", d.docDate); setVal("d-owner", d.owner); setVal("d-acc", d.access);
  $("d-save").innerHTML = '<i data-lucide="save"></i> Update document'; $("d-cancel").hidden = false;
  const n = $("d-note"); n.textContent = `Editing \u201C${d.title}\u201D. New files or links you add are kept with the ones already saved.`; n.className = "editing-note on"; icons(); $("d-title").scrollIntoView({ behavior: "smooth", block: "center" });
}
async function saveDocument(btn) {
  const id = val("d-id"), v = { title: val("d-title"), category: val("d-cat"), docDate: raw("d-date") || today(), owner: val("d-owner") || me().name || "Secretary", access: val("d-acc") };
  if (!v.title) return say("warning", "Title needed", "Give the document a title.");
  const link = linkFile(val("d-link")), files = filesOf("d-file");
  await busy(btn, async () => {
    if (id) {
      const d = dcm(id); if (!d) throw new Error("That document no longer exists.");
      if (d.published && !publishable(Object.assign({}, d, v))) throw new Error("Unpublish this document before changing its access.");
      const extra = (await uploadFiles("documents", id, files)).concat(link ? [link] : []);
      await store.docs.update(id, Object.assign({}, v, { attachments: att(d.attachments).concat(extra) }));
      await log("Document updated", "Document", id, v.title);
    } else {
      await checkFiles(files);
      const r = await store.docs.add(Object.assign({}, v, { status: "Draft", attachments: [], published: false }));
      try {
        const extra = (await uploadFiles("documents", r.id, files)).concat(link ? [link] : []);
        if (extra.length) await store.docs.update(r.id, { attachments: extra });
      } catch (e) { await store.docs.remove(r.id).catch(() => {}); throw e; }
      await log("Document filed", "Document", r.id, `${v.title} (${v.category})`);
    }
    setVal("d-link", ""); resetDocForm(); toast(id ? "Document updated." : "Document saved.");
  });
}
function pubState(d) {
  if (d.published) return badge("ok", "Published");
  if (d.access === "Confidential") return badge("plain", "Not for release");
  if (d.status === "Approved" && publishable(d)) return badge("info", "Ready to publish");
  return badge("warn", d.status === "For Approval" ? "For approval" : d.status === "Approved" ? "Approved (internal)" : d.status);
}
function renderDocuments() {
  document.querySelectorAll("#doc-chips .chip").forEach((c) => c.setAttribute("aria-pressed", String((c.dataset.cat || "") === docCat)));
  const rows = D.docs.filter((d) => !docCat || d.category === docCat);
  $("rows").innerHTML = state(7) || (rows.length ? rows.map((d) => `<tr><td><strong>${esc(d.title)}</strong><div>${fileBtns(d.attachments, "docs:" + d.id)}</div></td><td>${esc(d.category)}</td><td>${fdate(d.docDate)}</td><td>${esc(d.owner || "\u2014")}</td>
    <td>${badge(d.access === "Confidential" ? "bad" : d.access === "Public when approved" ? "ok" : "info", d.access === "Public when approved" ? "Public when approved" : d.access)}</td><td>${pubState(d)}</td>
    <td class="row-actions">${ib("doc:view", d.id, "eye", "Details and files")}${d.status !== "Archived" ? ib("doc:edit", d.id, "pencil", "Edit") : ""}${d.status === "Draft" ? ib("doc:submit", d.id, "send", "Send for approval") : ""}${d.status === "For Approval" ? ib("doc:approve", d.id, "circle-check", "Mark approved") : ""}${d.status !== "Archived" ? ib("doc:archive", d.id, "archive", "Archive") : ""}${!d.published ? ib("doc:del", d.id, "trash-2", "Delete", "danger") : ""}</td></tr>`).join("")
    : empty(7, docCat ? `No ${esc(docCat.toLowerCase())} documents yet.` : "No documents yet. Upload one with the form above."));
}
async function viewDocument(d) {
  infoModal(d.title, dl([["Category", esc(d.category)], ["Date", fdate(d.docDate)], ["Owner", esc(d.owner || "")], ["Access", esc(d.access)], ["Status", sb(d.status) + (d.published ? " " + badge("ok", "Published") : "")],
    ["Files", att(d.attachments).length ? att(d.attachments).map((a, i) => `${esc(a.name)} \u2014 <button type="button" class="file-link" data-file="docs:${esc(d.id)}" data-i="${i}">Preview</button> \u00B7 <button type="button" class="file-link" data-file="docs:${esc(d.id)}" data-i="${i}" data-dl="1">Download</button>`).join("<br>") : "No file attached"]]) + `<h4>History</h4>` + await historyHtml(d.id));
}
async function docStatus(d, status, verb) {
  if (status === "For Approval" && !att(d.attachments).length && !(await ask("No file attached", "Send it for approval without a file?", "Yes, continue", false))) return;
  try {
    await store.docs.update(d.id, { status }); await log(verb, "Document", d.id, d.title);
    if (status === "For Approval") tell(`sent \u201C${d.title}\u201D (${d.category}) for approval.`, "folder-clock", "documentation.html");
  } catch (e) { fail(e); }
}
async function archiveDocument(d) {
  if (!(await ask("Archive this document?", d.published ? "It is also removed from the public portal." : "It is kept for reference.", "Yes, archive", false))) return;
  try { if (d.published) await unpublishDocument(d, "Archived by the Secretary", true); await store.docs.update(d.id, { status: "Archived" }); await log("Archived", "Document", d.id, d.title); } catch (e) { fail(e); }
}
async function deleteDocument(d) {
  if (!(await ask("Delete this document?", `\u201C${d.title}\u201D and its files will be removed permanently.`, "Yes, delete"))) return;
  try { dropFiles(d.attachments); await store.docs.remove(d.id); await log("Document deleted", "Document", d.id, d.title); } catch (e) { fail(e); }
}
async function publishDocument(d, o = {}) {
  if (d.status !== "Approved") return say("warning", "Not approved yet", "Only approved documents can be published.");
  if (!publishable(d)) return say("warning", "Not marked for the public", "Confidential and internal documents cannot be published. Change the access to \u201CPublic when approved\u201D first if it is meant for residents.");
  const a = att(d.attachments)[0]; if (!a) return say("warning", "No file attached", "Attach the publication-ready file first.");
  if (!o.confirmed && !(await ask("Publish to the public portal?", `\u201C${d.title}\u201D will be visible to residents.`, "Yes, publish", false))) return;
  try {
    const date = o.date || today(), pub = await makePublicCopy(a, "documents", d.id);
    const m = await mirrorDocs.add({ title: d.title, type: MIRROR_TYPE[d.category] || "Report", reference: "", filed: date, visibility: "Public", link: pub.url || pub.link || "", source: "secretary", sourceId: d.id });
    await store.docs.update(d.id, { published: true, publishedAt: date, publicFile: pub, mirrorId: m.id });
    await log("Published", "Document", d.id, `${d.title} (${d.category})`);
    tell(`published \u201C${d.title}\u201D (${d.category}) to the public portal.`, "megaphone", "documentation.html");
    tellResidents(`New public document: ${d.title}.`, "file-text", "docpub-" + d.id);
    toast("Published."); return true;
  } catch (e) { fail(e); }
}
async function unpublishDocument(d, reason, silent) {
  if (reason == null) reason = await askText("Unpublish this document?", "Give a reason. It is saved in the activity log.");
  if (reason == null) return false;
  try {
    if (d.mirrorId) await mirrorDocs.remove(d.mirrorId).catch(() => {});
    dropPublicCopy(d.publicFile);
    await store.docs.update(d.id, { published: false, publicFile: null, mirrorId: null, publishedAt: null });
    await log("Unpublished", "Document", d.id, `${d.title}: ${reason}`); if (!silent) toast("Unpublished."); return true;
  } catch (e) { fail(e); return false; }
}

/* ===================== KK MEMBERS ===================== */
const kkm = (id) => D.kk.find((m) => m.id === id);
const nameKey = (n) => lc(n).replace(/[^a-z0-9]+/g, " ").trim();
const plusYears = (d, n) => { const t = new Date(d + "T00:00:00"); t.setFullYear(t.getFullYear() + n); return `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, "0")}-${String(t.getDate()).padStart(2, "0")}`; };
function resetKKForm() {
  $("k-name").closest("form").reset(); setVal("k-id", ""); $("k-consent").disabled = false; $("k-save").innerHTML = '<i data-lucide="save"></i> Save member'; $("k-cancel").hidden = true; $("k-note").className = "editing-note"; setVal("k-reg", today()); icons();
}
function editKK(m) {
  setVal("k-id", m.id); setVal("k-name", m.fullName); setVal("k-dob", m.birthdate); setVal("k-status", m.status); setVal("k-addr", m.address); setVal("k-contact", m.contact); setVal("k-reg", m.registrationDate); setVal("k-keep", m.retainUntil);
  $("k-consent").checked = !!m.consent; $("k-consent").disabled = true;
  $("k-save").innerHTML = '<i data-lucide="save"></i> Update member'; $("k-cancel").hidden = false;
  const n = $("k-note"); n.textContent = `Editing a member record. The change is added to the activity history (field names only).`; n.className = "editing-note on"; icons(); $("k-name").scrollIntoView({ behavior: "smooth", block: "center" });
}
function validContact(c) { if (!c) return ""; if (c.includes("@")) return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(c) ? "" : "Enter a valid email address, or leave the contact blank."; return PH_MOBILE.test(c.replace(/[\s-]/g, "")) ? "" : "Enter a valid Philippine mobile number (for example 0917 123 4567), an email address, or leave it blank."; }
async function saveKK(btn) {
  const id = val("k-id"), m = id ? kkm(id) : null;
  const v = { fullName: val("k-name"), birthdate: raw("k-dob"), status: val("k-status"), address: val("k-addr"), contact: val("k-contact"), registrationDate: raw("k-reg") || today(), retainUntil: raw("k-keep") };
  if (!v.fullName || !v.birthdate) return say("warning", "Name and date of birth needed", "Fill in the member\u2019s full name and date of birth.");
  if (!v.address) return say("warning", "Address needed", "Enter the member\u2019s address.");
  const cErr = validContact(v.contact); if (cErr) return say("warning", "Check the contact", cErr);
  if (!id && !$("k-consent").checked) return say("warning", "Consent needed", "Confirm that the member agreed to the collection and use of these details before registering them.");
  if (D.kk.some((x) => nameKey(x.fullName) === nameKey(v.fullName) && x.birthdate === v.birthdate && x.id !== id)) return say("warning", "Already registered", "A member with the same name and date of birth is already in the registry.");
  const age = ageOf(v.birthdate);
  if (age !== null && (age < 15 || age > 30) && v.status === "Active" && !(await ask("Outside the usual KK age range", `This member is ${age}. KK membership normally covers youth aged 15 to 30. Save anyway?`, "Yes, save", false))) return;
  if (!v.retainUntil) v.retainUntil = plusYears(v.registrationDate, 5);
  await busy(btn, async () => {
    const data = Object.assign({}, v, { nameKey: nameKey(v.fullName) });
    if (!m) {
      const r = await store.kk.add(Object.assign(data, { consent: true, consentDate: today() }));
      await log("KK member registered", "KKMember", r.id, "New member registered");
      tell(`registered a new KK member (total ${D.kk.length + 1}).`, "user-plus", "dashboard.html");
    } else {
      const L = { fullName: "name", birthdate: "date of birth", address: "address", contact: "contact", registrationDate: "registration date", retainUntil: "retain until", status: "status" };
      const changed = Object.keys(L).filter((k) => String(m[k] || "") !== String(v[k] || "")).map((k) => L[k]);
      if (changed.length) { await store.kk.update(id, data); await log("KK member updated", "KKMember", id, "Changed: " + changed.join(", ")); }   // field names only, never the personal values
    }
    resetKKForm(); toast(m ? "Member updated." : "Member registered.");
  });
}
function renderKK() {
  const rows = [...D.kk].sort((a, b) => String(a.fullName).localeCompare(String(b.fullName)));
  $("rows").innerHTML = state(8) || (rows.length ? rows.map((m) => { const a = ageOf(m.birthdate), flag = m.status === "Active" && a !== null && (a < 15 || a > 30);
    return `<tr><td><strong>${esc(m.fullName)}</strong>${flag ? ` <span class="badge warn" title="Age ${a}: outside the usual 15\u201330">check age</span>` : ""}</td><td>${fdate(m.birthdate)}</td><td>${esc(m.address)}</td><td>${fdate(m.registrationDate)}</td>
      <td>${m.consent ? badge("ok", "On file") : badge("warn", "Missing")}</td><td>${fmonth(m.retainUntil)}</td><td>${sb(m.status)}</td><td class="row-actions">${ib("kk:view", m.id, "eye", "Details and history")}${ib("kk:edit", m.id, "pencil", "Edit")}</td></tr>`; }).join("")
    : empty(8, "No KK members registered yet."));
  const hist = D.logs.filter((l) => l.recordType === "KKMember").slice(0, 6);
  fill("kkHistory", !ready() ? liBones(3) : hist.length ? hist.map((l) => `<li><span class="ic"><i data-lucide="${/regist/i.test(l.action) ? "user-plus" : /export/i.test(l.action) ? "file-down" : "user-pen"}"></i></span><div><b>${esc(l.action)}</b><small>${esc(l.summary || "")} \u00B7 ${new Date(tsMs(l.createdAt)).toLocaleDateString("en-PH", { month: "short", day: "numeric" })} \u00B7 ${esc(l.actorName)}</small></div></li>`).join("") : '<li><div><b>No activity yet</b><small>Registrations and changes appear here.</small></div></li>');
}
async function viewKK(m) {
  const a = ageOf(m.birthdate);
  infoModal(m.fullName, dl([["Date of birth", `${fdate(m.birthdate)}${a !== null ? ` (${a} years old)` : ""}`], ["Address", esc(m.address)], ["Contact", esc(m.contact || "")], ["Registered", fdate(m.registrationDate)], ["Retain until", fdate(m.retainUntil)], ["Status", sb(m.status)],
    ["Data privacy consent", m.consent ? `Recorded ${fdate(m.consentDate)}` : "Not recorded"]]) + `<h4>Activity history</h4>` + await historyHtml(m.id) + `<p class="muted" style="margin-top:10px">History shows which fields changed, not the personal values.</p>`);
}
async function exportKK() {
  const rows = [...D.kk].sort((a, b) => String(a.fullName).localeCompare(String(b.fullName))); if (!rows.length) return say("info", "Nothing to export", "There are no KK members yet.");
  if (!(await ask("Generate the masterlist?", `${rows.length} member record(s) with personal details will be saved to a file. Keep it secure and share it only with authorized officials.`, "Yes, generate", false))) return;
  const q = (v) => `"${String(v == null ? "" : v).replace(/"/g, '""')}"`;
  let csv = "\uFEFFNo.,Name,Birthdate,Age,Address,Contact,Registration Date,Retain Until,Status\n";
  rows.forEach((m, i) => (csv += [i + 1, q(m.fullName), q(m.birthdate), ageOf(m.birthdate), q(m.address), q(m.contact), q(m.registrationDate), q(m.retainUntil), q(m.status)].join(",") + "\n"));
  const l = document.createElement("a"); l.href = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" })); l.download = `KK_Masterlist_${today()}.csv`; l.click();
  await log("Masterlist exported", "KKMember", "", `${rows.length} records exported`);
}

/* ===================== YOUTH ORGANIZATIONS ===================== */
const orgOf = (id) => D.orgs.find((o) => o.id === id);
function resetOrgForm() { $("o-name").closest("form").reset(); setVal("o-id", ""); setVal("o-files", ""); $("o-save").innerHTML = '<i data-lucide="save"></i> Save organization'; $("o-cancel").hidden = true; $("o-note").className = "editing-note"; icons(); }
function editOrg(o) {
  setVal("o-id", o.id); setVal("o-name", o.name); setVal("o-type", o.orgType); setVal("o-status", o.status); setVal("o-person", o.contactPerson); setVal("o-contact", o.contactDetails); setVal("o-addr", o.address);
  $("o-save").innerHTML = '<i data-lucide="save"></i> Update organization'; $("o-cancel").hidden = false;
  const n = $("o-note"); n.textContent = `Editing \u201C${o.name}\u201D. New files you attach are added to the ones already saved.`; n.className = "editing-note on"; icons(); $("o-name").scrollIntoView({ behavior: "smooth", block: "center" });
}
async function saveOrg(btn) {
  const id = val("o-id"), v = { name: val("o-name"), orgType: val("o-type"), status: val("o-status"), contactPerson: val("o-person"), contactDetails: val("o-contact"), address: val("o-addr") };
  if (!v.name) return say("warning", "Name needed", "Enter the organization\u2019s name.");
  if (!v.contactPerson) return say("warning", "Contact person needed", "Enter who the SK should contact.");
  const cErr = validContact(v.contactDetails); if (cErr) return say("warning", "Check the contact details", cErr);
  if (D.orgs.some((x) => lc(x.name) === lc(v.name) && x.id !== id)) return say("warning", "Already registered", "An organization with that name is already in the registry.");
  await busy(btn, async () => {
    const files = filesOf("o-files");
    if (id) {
      const o = orgOf(id); if (!o) throw new Error("That organization no longer exists.");
      await store.orgs.update(id, Object.assign({}, v, { attachments: att(o.attachments).concat(await uploadFiles("organizations", id, files)) })); await log("Organization updated", "Organization", id, v.name);
    } else {
      await checkFiles(files);
      const r = await store.orgs.add(Object.assign({}, v, { registrationDate: today(), attachments: [] }));
      if (files.length) { try { await store.orgs.update(r.id, { attachments: await uploadFiles("organizations", r.id, files) }); } catch (e) { await store.orgs.remove(r.id).catch(() => {}); throw e; } }
      await log("Organization registered", "Organization", r.id, `${v.name} (${v.orgType})`);
      tell(`registered the youth organization \u201C${v.name}\u201D (${v.orgType}).`, "building-2", "dashboard.html");
    }
    resetOrgForm(); toast(id ? "Organization updated." : "Organization registered.");
  });
}
function renderOrgs() {
  const rows = [...D.orgs].sort((a, b) => String(a.name).localeCompare(String(b.name)));
  $("rows").innerHTML = state(6) || (rows.length ? rows.map((o) => `<tr><td><strong>${esc(o.name)}</strong>${att(o.attachments).length ? `<div>${fileBtns(o.attachments, "orgs:" + o.id)}</div>` : ""}</td><td>${esc(o.orgType)}</td><td>${esc(o.contactPerson)}<div class="muted">${esc(o.contactDetails || "")}</div></td><td>${esc(o.address || "\u2014")}</td><td>${sb(o.status)}</td>
    <td class="row-actions">${ib("org:view", o.id, "eye", "Details")}${ib("org:edit", o.id, "pencil", "Edit")}${ib("org:del", o.id, "trash-2", "Delete", "danger")}</td></tr>`).join("") : empty(6, "No youth organizations registered yet."));
  const by = {}; D.orgs.forEach((o) => (by[o.orgType] = (by[o.orgType] || 0) + 1));
  const total = D.orgs.length || 1, top = Object.entries(by).sort((a, b) => b[1] - a[1]);
  fill("orgBars", !ready() ? liBones(3) : top.length ? top.map(([t, n]) => `<div class="hbar"><div class="hrow"><span>${esc(t)}</span><span>${n}</span></div><div class="progress-bar"><span style="width:${Math.round((n / total) * 100)}%"></span></div></div>`).join("") : '<p class="muted">Registered organizations are grouped by type here.</p>');
}
async function viewOrg(o) {
  infoModal(o.name, dl([["Type", esc(o.orgType)], ["Status", sb(o.status)], ["Contact person", esc(o.contactPerson)], ["Contact details", esc(o.contactDetails || "")], ["Address", esc(o.address || "")], ["Registered", fdate(o.registrationDate)], ["Files", fileBtns(o.attachments, "orgs:" + o.id)]]) + `<h4>History</h4>` + await historyHtml(o.id));
}
async function deleteOrg(o) {
  if (!(await ask("Delete this organization?", `${o.name} and its files will be removed.`, "Yes, delete"))) return;
  try { dropFiles(o.attachments); await store.orgs.remove(o.id); await log("Organization deleted", "Organization", o.id, o.name); } catch (e) { fail(e); }
}

/* ===================== PUBLIC PUBLICATION ===================== */
function pubChoices() {
  const out = [];
  D.resolutions.filter((r) => r.status === "Approved").forEach((r) => out.push({ v: "res:" + r.id, label: `${r.resolutionNo}: ${r.title}${r.signedFile ? "" : " (signed copy missing)"}`, cat: "Resolutions" }));
  D.docs.filter((d) => d.status === "Approved" && publishable(d) && !d.published).forEach((d) => out.push({ v: "doc:" + d.id, label: `${d.title} (${d.category})${att(d.attachments).length ? "" : " (file missing)"}`, cat: d.category === "Planning" ? "Planning" : d.category === "Accomplishments" ? "Accomplishments" : d.category === "Resolutions" ? "Resolutions" : "Announcements" }));
  D.meetings.filter((m) => m.status === "Scheduled" && m.date >= today() && !m.announced).forEach((m) => out.push({ v: "mtg:" + m.id, label: `Meeting announcement: ${m.title}`, cat: "Announcements" }));
  return out;
}
async function savePublication(btn) {
  const pick = val("p-doc"); if (!pick) return say("warning", "Choose something to publish", "Only approved, publication-ready items are listed. Approve a resolution or document first.");
  const date = raw("p-date") || today(); if (date > today()) return say("warning", "Pick today or an earlier date", "Scheduling a future release is not supported yet.");
  const [kind, id] = pick.split(":");
  await btn_run(btn, async () => {
    const ok = kind === "res" ? await publishResolution(resol(id), { date, confirmed: false }) : kind === "doc" ? await publishDocument(dcm(id), { date }) : await announceMeeting(mtg(id));
    if (ok !== false) $("p-doc").value = "";
  });
}
const btn_run = (btn, fn) => busy(btn, fn);
function renderPublication() {
  const sel = $("p-doc");
  if (sel) {
    const list = pubChoices(), sig = list.map((c) => c.v + c.label).join("|");
    if (sel.dataset.sig !== sig) { const keep = sel.value; sel.dataset.sig = sig; sel.innerHTML = list.length ? '<option value="">Choose an approved item\u2026</option>' + list.map((c) => `<option value="${esc(c.v)}" data-cat="${esc(c.cat)}">${esc(c.label)}</option>`).join("") : '<option value="">Nothing is ready to publish</option>'; if (keep && list.some((c) => c.v === keep)) sel.value = keep; }
    if (!raw("p-date")) setVal("p-date", today());
  }
  const rows = [];
  D.resolutions.filter((r) => r.status === "Published").forEach((r) => rows.push({ k: "res", id: r.id, title: `${r.resolutionNo}: ${r.title}`, cat: "Resolutions", date: r.publishedAt }));
  D.docs.filter((d) => d.published).forEach((d) => rows.push({ k: "doc", id: d.id, title: d.title, cat: d.category === "Planning" ? "Planning" : d.category === "Accomplishments" ? "Accomplishments" : d.category, date: d.publishedAt }));
  D.meetings.filter((m) => m.announced).forEach((m) => rows.push({ k: "mtg", id: m.id, title: `Notice: ${m.title}`, cat: "Announcements", date: m.announcedAt }));
  rows.sort((a, b) => String(b.date).localeCompare(String(a.date)));
  $("rows").innerHTML = state(6) || (rows.length ? rows.map((r) => `<tr><td><strong>${esc(r.title)}</strong></td><td>${esc(r.cat)}</td><td>${fdate(r.date)}</td><td>Public</td><td>${badge("ok", "Live")}</td>
    <td class="row-actions">${r.k === "res" ? ib("res:view", r.id, "eye", "Details") + ib("res:unpublish", r.id, "eye-off", "Unpublish") + ib("res:archive", r.id, "archive", "Archive") : r.k === "doc" ? ib("doc:view", r.id, "eye", "Details") + ib("doc:unpublish", r.id, "eye-off", "Unpublish") + ib("doc:archive", r.id, "archive", "Archive") : ib("mtg:view", r.id, "eye", "Details") + ib("mtg:unannounce", r.id, "eye-off", "Remove the notice")}</td></tr>`).join("") : empty(6, "Nothing is published yet."));
  const aud = D.logs.filter((l) => /publish|announced|notice removed|archived/i.test(l.action)).slice(0, 6);
  fill("pubAudit", !ready() ? liBones(3) : aud.length ? aud.map((l) => `<li><span class="ic"><i data-lucide="${/unpublish|removed/i.test(l.action) ? "eye-off" : /archiv/i.test(l.action) ? "archive" : "globe"}"></i></span><div><b>${esc(l.summary || l.action)}</b><small>${esc(l.action)} \u00B7 ${new Date(tsMs(l.createdAt)).toLocaleDateString("en-PH", { month: "short", day: "numeric" })} \u00B7 ${esc(l.actorName)}</small></div></li>`).join("") : '<li><div><b>No publication activity yet</b><small>Publishing and unpublishing are recorded here.</small></div></li>');
}

/* ===================== DASHBOARD ===================== */
function renderDashboard() {
  const ok = ready(), t = today();
  const up = D.meetings.filter((m) => m.status === "Scheduled" && m.date >= t).sort((a, b) => String(a.date + (a.time || "")).localeCompare(String(b.date + (b.time || ""))));
  const thisMonth = t.slice(0, 7), review = D.resolutions.filter((r) => r.status === "Under Review").length;
  setText("stRes", D.resolutions.length); setText("stResSub", `${review} awaiting review`); setText("stMeet", D.meetings.length); setText("stMeetSub", `${up.length} upcoming`);
  setText("stKK", D.kk.length); setText("stKKSub", `${D.kk.filter((m) => String(m.registrationDate || "").startsWith(thisMonth)).length} added this month`); setText("stOrgs", D.orgs.length); setText("stOrgsSub", `${D.orgs.filter((o) => o.status === "Active").length} active`);
  setText("qNext", ok ? "Next: " + (() => { const p = `SK-RES-${YEAR}-`; const n = D.resolutions.map((r) => (String(r.resolutionNo).startsWith(p) ? parseInt(String(r.resolutionNo).slice(p.length), 10) || 0 : 0)).reduce((a, b) => Math.max(a, b), 0) + 1; return p + String(n).padStart(3, "0"); })() : "\u00A0");
  setText("qReady", ok ? `${pubChoices().length} item${pubChoices().length === 1 ? "" : "s"} ready` : "\u00A0");
  fill("dashUpcoming", !ok ? liBones(3) : up.length ? up.slice(0, 4).map((m) => `<li><b>${esc(m.title)}</b><small>${fdate(m.date)} \u00B7 ${ftime(m.time)} \u00B7 ${esc(m.venue || "venue to be announced")}</small></li>`).join("") : '<li><b>No upcoming meetings</b><small>Schedule one under Meeting Management.</small></li>');
  const docs = [...D.docs].slice(0, 4);
  fill("dashDocs", !ok ? liBones(3) : docs.length ? docs.map((d) => `<li><span class="ic"><i data-lucide="${d.status === "Draft" || d.status === "For Approval" ? "file-clock" : "file-up"}"></i></span><div><b>${esc(d.title)}${d.status === "For Approval" ? " \u2014 awaiting approval" : ""}</b><small>${esc(d.category)} \u00B7 ${fdate(d.docDate)} \u00B7 ${esc(d.status)}</small></div></li>`).join("") : '<li><div><b>No documents yet</b><small>Files you upload appear here.</small></div></li>');
  fill("dashActivity", !ok ? liBones(3) : D.logs.length ? D.logs.slice(0, 5).map((l) => `<li><span class="ic"><i data-lucide="check-circle-2"></i></span><div><b>${esc(l.summary || l.action)}</b><small>${esc(l.action)} \u00B7 ${new Date(tsMs(l.createdAt)).toLocaleDateString("en-PH", { month: "short", day: "numeric" })} \u00B7 ${esc(l.actorName)}</small></div></li>`).join("") : '<li><div><b>No activity yet</b><small>Your actions are recorded here.</small></div></li>');
}

/* ===================== alerts, sidebar, wiring ===================== */
let alerted = false;
function secretaryAlerts() {
  const N = window.SKNotify; if (!N) return; const t = today();
  D.meetings.filter((m) => m.status === "Scheduled").forEach((m) => { const left = Math.round((new Date(m.date + "T00:00:00") - new Date(t + "T00:00:00")) / 864e5); if (left >= 0 && left <= 3) N.broadcast("secretary", { key: `mtg-soon-${m.id}-${m.date}`, icon: "alarm-clock", type: "general", href: "meeting-management.html", text: `${m.title} is ${left === 0 ? "today" : left === 1 ? "tomorrow" : "in " + left + " days"} at ${ftime(m.time)}, ${m.venue || "venue to be announced"}.` }); });
  D.meetings.filter((m) => m.status !== "Cancelled" && m.date < t && !["Confirmed", "Archived"].includes(m.minutesStatus || "Not started")).forEach((m) => N.broadcast("secretary", { key: "minutes-due-" + m.id, icon: "notebook-pen", type: "general", href: "meeting-management.html", text: `Minutes of \u201C${m.title}\u201D (${fdate(m.date)}) still need to be confirmed.` }));
  D.resolutions.filter((r) => r.status === "Under Review").forEach((r) => N.broadcast("secretary", { key: "res-review-" + r.id, icon: "scroll-text", type: "general", href: "sk-resolutions.html", text: `${r.resolutionNo} is waiting for the council outcome.` }));
}
function paintSidebar() {
  const n = D.docs.filter((d) => ["Draft", "For Approval"].includes(d.status)).length;
  const set = () => { const el = $("side-pending"); if (!el) return false; el.textContent = n; return true; };
  if (!set()) { const mo = new MutationObserver(() => { if (set()) mo.disconnect(); }); mo.observe(document.documentElement, { childList: true, subtree: true }); }
}
const PAGES = { "secretary-dashboard": renderDashboard, "secretary-meetings": renderMeetings, "secretary-resolutions": renderResolutions, "secretary-documents": renderDocuments, "secretary-members": renderKK, "secretary-orgs": renderOrgs, "secretary-publication": renderPublication };
function render() {
  const fn = PAGES[currentPage]; if (fn) { try { fn(); } catch (e) { console.warn("[secretary] render:", e); } }
  if (loaded.has("meetings") && loaded.has("resolutions") && !alerted) { alerted = true; secretaryAlerts(); }
  if (loaded.has("docs")) paintSidebar();
  icons();
}
function init(page) {
  currentPage = page || document.body.dataset.page || "";
  if (!PAGES[currentPage]) return;
  if ($("r-date") && !raw("r-date")) setVal("r-date", today());
  if ($("d-date") && !raw("d-date")) setVal("d-date", today());
  if ($("k-reg") && !raw("k-reg")) setVal("k-reg", today());
  render();
  const need = new Set(NEEDS[currentPage]); need.add("docs");               // documents also feed the sidebar counter
  need.forEach((k) => store[k].subscribe((rows) => { D[k] = rows; loaded.add(k); failure = ""; render(); }, (err) => { failure = friendly(err); render(); }));
}

/* one place for every button and form */
const fileFrom = (key, i) => {
  const [coll, id, sub] = key.split(":"), rec = { meetings: mtg, resolutions: resol, docs: dcm, orgs: orgOf }[coll](id); if (!rec) return null;
  return sub === "signed" ? rec.signedFile : att(rec.attachments)[Number(i)];
};
const ACT = {
  "mtg:view": (id) => viewMeeting(mtg(id)), "mtg:edit": (id) => editMeeting(mtg(id)), "mtg:announce": (id) => announceMeeting(mtg(id)), "mtg:unannounce": (id) => unannounceMeeting(mtg(id)), "mtg:cancel": (id) => cancelMeeting(mtg(id)), "mtg:cancel-edit": () => resetMeetingForm(),
  "res:view": (id) => viewResolution(resol(id)), "res:edit": (id) => editResolution(resol(id)), "res:submit": (id) => submitResolution(resol(id)), "res:approve": (id) => recordOutcome(resol(id)), "res:signed": (id) => signedCopy(resol(id)),
  "res:publish": (id) => publishResolution(resol(id)), "res:unpublish": (id) => unpublishResolution(resol(id)), "res:archive": (id) => archiveResolution(resol(id)), "res:del": (id) => deleteResolution(resol(id)), "res:cancel-edit": () => resetResolutionForm(),
  "res:save-submit": () => saveResolution($("r-submit"), true),
  "doc:view": (id) => viewDocument(dcm(id)), "doc:edit": (id) => editDoc(dcm(id)), "doc:submit": (id) => docStatus(dcm(id), "For Approval", "Sent for approval"), "doc:approve": (id) => docStatus(dcm(id), "Approved", "Marked approved"),
  "doc:archive": (id) => archiveDocument(dcm(id)), "doc:del": (id) => deleteDocument(dcm(id)), "doc:unpublish": (id) => unpublishDocument(dcm(id)), "doc:cancel-edit": () => resetDocForm(),
  "kk:view": (id) => viewKK(kkm(id)), "kk:edit": (id) => editKK(kkm(id)), "kk:export": () => exportKK(), "kk:cancel-edit": () => resetKKForm(),
  "org:view": (id) => viewOrg(orgOf(id)), "org:edit": (id) => editOrg(orgOf(id)), "org:del": (id) => deleteOrg(orgOf(id)), "org:cancel-edit": () => resetOrgForm()
};
document.addEventListener("click", (e) => {
  const f = e.target.closest("[data-file]");
  if (f) { openFile(fileFrom(f.dataset.file, f.dataset.i), !!f.dataset.dl); return; }
  if (e.target.closest("[data-agenda-del]")) { e.target.closest("li").remove(); return; }
  const chip = e.target.closest("#doc-chips .chip"); if (chip) { docCat = chip.dataset.cat || ""; render(); return; }
  if (e.target.closest("#all-present")) { attendList.forEach((a) => (a.present = true)); drawAttend(); return; }
  if (e.target.closest("#at-add")) {
    const n = val("at-name"); if (!n) return say("warning", "Name needed", "Type the attendee\u2019s name first.");
    attendList.push({ name: n, position: val("at-pos"), present: true }); setVal("at-name", ""); drawAttend(); return;
  }
  const b = e.target.closest("[data-act]"); if (!b) return;
  const fn = ACT[b.dataset.act]; if (fn) { e.preventDefault(); Promise.resolve(fn(b.dataset.id)).catch((x) => fail(x)); }
});
document.addEventListener("change", (e) => {
  if (e.target.matches("[data-att]")) { attendList[Number(e.target.dataset.att)].present = e.target.checked; return; }
  if (e.target.id === "am-meeting") { selectRecordMeeting(e.target.value); return; }
  if (e.target.id === "r-date") render();
});
document.addEventListener("keydown", (e) => {
  if (e.target.id === "ag-in" && e.key === "Enter") { e.preventDefault(); const t = e.target.value.trim(); if (t) { addAgendaItem(t); e.target.value = ""; } }
});
document.addEventListener("submit", (e) => {
  const form = e.target.closest("form[data-sec]"); if (!form) return;
  e.preventDefault();
  const btn = form.querySelector('[type="submit"]'), kind = form.dataset.sec;
  ({ meeting: () => saveMeeting(btn), record: () => saveRecord(btn), resolution: () => saveResolution(btn, false), document: () => saveDocument(btn), member: () => saveKK(btn), org: () => saveOrg(btn), publication: () => savePublication(btn) }[kind] || (() => {}))();
});

window.SecretaryApp = { init, render };
if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", () => init()); else init();