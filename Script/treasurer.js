/* SK Project Monitor – Treasurer module (live Firestore data, no demo records)
   Load as a module AFTER session.js and notifications.js:  <script type="module" src="../Script/treasurer.js"></script>
   The page to run is read from <body data-page="treasury-…">, so no inline start-up code is needed.

   Firestore collections
     Budget              shared with the admin Budget page   { name, code, expenseClass, allocated, utilized, status, notes }
     Income              { date, ref, source, category, amount, account }
     Expenses            { date, dv, payee, programId (a Budget id), particulars, amount, status: Pending|Approved, cleared }
     FinancialDocuments  { code, title, type, date, status: Verified|For Review … }
     BankStatements      { date, balance }                   the newest one is the current statement balance
   Every change also sends a notification to the admins (see tell()). */
import { SKStore, friendly } from "./admin-store.js";

const YEAR = new Date().getFullYear();
const COLS = { budgets: "Budget", incomes: "Income", expenses: "Expenses", documents: "FinancialDocuments", bank: "BankStatements" };
const store = {}; Object.keys(COLS).forEach((k) => (store[k] = SKStore(COLS[k])));
const D = { budgets: [], incomes: [], expenses: [], documents: [], bank: [] };
const loaded = new Set();
let failure = "", currentPage = "";

/* ---------- helpers ---------- */
const $ = (id) => document.getElementById(id);
const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const num = (v) => { const n = Number(v); return isFinite(n) ? n : 0; };
const fmt = (n) => "\u20B1" + num(n).toLocaleString("en-PH", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };
const lc = (s) => String(s || "").toLowerCase();
const icons = () => { if (window.lucide) window.lucide.createIcons(); };
const progName = (b) => (b ? b.name || b.program || "Unnamed line" : "General SK Fund");
const spentOf = (id) => D.expenses.filter((e) => e.programId === id && e.status === "Approved").reduce((s, e) => s + num(e.amount), 0);
const totals = () => {
  const budget = D.budgets.reduce((s, b) => s + num(b.allocated), 0);
  const income = D.incomes.reduce((s, i) => s + num(i.amount), 0);
  const expense = D.expenses.filter((e) => e.status === "Approved").reduce((s, e) => s + num(e.amount), 0);
  return { budget, income, expense, net: income - expense };
};

function say(kind, title, text) {
  if (window.Swal) return Swal.fire({ icon: kind, title, text, confirmButtonColor: "#225808", heightAuto: false });
  alert(title + (text ? "\n" + text : "")); return Promise.resolve();
}
async function ask(title, text, yes) {
  if (window.Swal) { const r = await Swal.fire({ icon: "warning", title, text, showCancelButton: true, confirmButtonText: yes || "Yes", cancelButtonText: "Cancel", reverseButtons: true, confirmButtonColor: "#b42318", cancelButtonColor: "#56664a", heightAuto: false }); return r.isConfirmed; }
  return confirm(title + (text ? "\n" + text : ""));
}
const fail = (e) => say("error", "Could not save", friendly(e));

/* Tell every admin about a treasury transaction (goes to the Notifications collection). */
function tell(text, icon, href) {
  return;   // Script/activity-notifier.js now notifies the admins from the live Firestore data (every add / update / delete), so this would double up.
  const N = window.SKNotify; if (!N) return;
  const me = (window.SKAuth && SKAuth.current()) || {};
  N.push(N.ADMIN, { icon, type: "general", href: href || "reports-analytics.html", text: `${me.name || "The SK Treasurer"}: ${text}` });
}

/* Keep each budget line's "utilized" in step with the approved vouchers, so the admin Budget page shows the same numbers. */
async function syncUtilized(programId, value) {     // value = the new total spent, worked out BEFORE the change was saved
  const b = D.budgets.find((x) => x.id === programId); if (!b) return;
  value = Math.max(0, Math.round(value * 100) / 100);
  try { await store.budgets.update(programId, { utilized: value }); } catch (e) { console.warn("[treasurer] could not update utilized:", e && e.code || e); }
}

/* ---------- modals ---------- */
function openModal(id) { const el = $(id); if (el) el.classList.add("open"); }
function closeModal(id) { const el = $(id); if (el) el.classList.remove("open"); }

const state = (cols) => (failure ? `<tr><td colspan="${cols}" style="padding:18px;color:var(--danger)">${esc(failure)}</td></tr>` : !ready() ? `<tr><td colspan="${cols}" style="padding:18px;color:var(--muted)">Loading\u2026</td></tr>` : "");
const empty = (cols, msg) => `<tr><td colspan="${cols}" style="padding:18px;color:var(--muted)">${msg}</td></tr>`;
const ready = () => loaded.size >= Object.keys(COLS).length;

/* ---------- Dashboard ---------- */
function renderDashboard() {
  const t = totals(), pct = t.budget > 0 ? ((t.expense / t.budget) * 100).toFixed(1) : "0.0";
  $("kpiTotalBudget").textContent = fmt(t.budget);
  $("kpiTotalIncome").textContent = fmt(t.income);
  $("kpiTotalExpense").textContent = fmt(t.expense);
  $("kpiUtilizationSub").textContent = `${pct}% of annual budget utilized`;
  $("kpiNetBalance").textContent = fmt(t.net);

  $("dashboardBudgetBars").innerHTML = D.budgets.length ? D.budgets.map((b) => {
    const spent = spentOf(b.id), p = num(b.allocated) > 0 ? Math.min(100, Math.round((spent / num(b.allocated)) * 100)) : 0;
    return `<div><div style="display:flex;justify-content:space-between;font-size:13px;"><span style="font-weight:600;">${esc(progName(b))}</span><span style="color:var(--muted);">${fmt(spent)} / ${fmt(b.allocated)} (${p}%)</span></div><div class="progress"><div class="progress-bar" style="width:${p}%"></div></div></div>`;
  }).join("") : `<div style="color:var(--muted);font-size:13px;">${failure ? esc(failure) : ready() ? "No budget lines yet. Add one under Budget Management." : "Loading\u2026"}</div>`;

  const pendingDVs = D.expenses.filter((e) => e.status === "Pending"), pendingDocs = D.documents.filter((d) => d.status !== "Verified");
  let html = "";
  pendingDVs.forEach((dv) => (html += `<div style="padding:10px 12px;border-radius:8px;background:#fef3c7;color:#92400e;font-size:13px;"><strong>Pending DV (${esc(dv.dv)}):</strong> ${esc(dv.particulars)} (${fmt(dv.amount)})</div>`));
  pendingDocs.forEach((d) => (html += `<div style="padding:10px 12px;border-radius:8px;background:#dbeafe;color:#1e40af;font-size:13px;"><strong>Audit Review (${esc(d.code)}):</strong> ${esc(d.title)}</div>`));
  $("dashboardAlerts").innerHTML = html || `<div style="padding:12px;border-radius:8px;background:#dcfce7;color:#166534;font-size:13px;">${ready() ? "All vouchers and financial documents are up to date." : "Loading\u2026"}</div>`;

  const rows = [
    ...D.incomes.map((i) => ({ date: i.date || "", ref: i.ref, desc: i.source, type: "Income", amount: i.amount, status: "Received" })),
    ...D.expenses.map((e) => ({ date: e.date || "", ref: e.dv, desc: e.particulars, type: "Expense", amount: e.amount, status: e.status }))
  ].sort((a, b) => String(b.date).localeCompare(String(a.date))).slice(0, 6);
  $("dashboardRecentTable").innerHTML = state(6) || (rows.length ? rows.map((r) => `
    <tr><td>${esc(r.date)}</td><td><strong>${esc(r.ref)}</strong></td><td>${esc(r.desc)}</td>
    <td><span class="badge ${r.type === "Income" ? "badge-success" : "badge-info"}">${r.type}</span></td>
    <td style="font-weight:600;color:${r.type === "Income" ? "var(--success)" : "var(--text)"};">${r.type === "Income" ? "+" : "-"}${fmt(r.amount)}</td>
    <td><span class="badge ${r.status === "Pending" ? "badge-warning" : "badge-success"}">${esc(r.status)}</span></td></tr>`).join("") : empty(6, "No transactions recorded yet."));
}

/* ---------- Budget ---------- */
function renderBudgetPage() {
  const q = lc($("budgetSearch") && $("budgetSearch").value);
  const rows = D.budgets.filter((b) => lc(progName(b)).includes(q) || lc(b.expenseClass).includes(q) || lc(b.code).includes(q));
  $("budgetTableBody").innerHTML = state(8) || (rows.length ? rows.map((b) => {
    const spent = spentOf(b.id), alloc = num(b.allocated), pct = alloc > 0 ? Math.min(100, Math.round((spent / alloc) * 100)) : 0;
    return `<tr><td><strong>${esc(b.code || "\u2014")}</strong></td><td>${esc(progName(b))}</td><td>${esc(b.expenseClass || "General")}</td><td>${fmt(alloc)}</td><td>${fmt(spent)}</td>
      <td style="font-weight:600;color:${alloc - spent < 0 ? "var(--danger)" : "var(--success)"};">${fmt(alloc - spent)}</td>
      <td style="min-width:120px;"><div style="font-size:11px;color:var(--muted);">${pct}%</div><div class="progress"><div class="progress-bar" style="width:${pct}%"></div></div></td>
      <td><button class="btn btn-danger btn-sm" onclick="TreasurerApp.deleteItem('budgets','${esc(b.id)}')">Delete</button></td></tr>`;
  }).join("") : empty(8, q ? "No budget lines match your search." : "No budget lines yet. Click \u201CAdd Budget Line Item\u201D to start."));
}
async function saveBudgetItem(e) {
  e.preventDefault();
  const code = $("bCode").value.trim(), name = $("bProgram").value.trim(), cls = $("bClass").value, allocated = parseFloat($("bAllocated").value);
  if (!name || !(allocated >= 0)) return say("warning", "Please complete the form", "Enter the program name and a valid amount.");
  if (D.budgets.some((b) => lc(progName(b)) === lc(name))) return say("warning", "Already exists", "A budget line with that name already exists.");
  if (code && D.budgets.some((b) => lc(b.code) === lc(code))) return say("warning", "Already exists", "That account code is already used.");
  try {
    await store.budgets.add({ code, name, expenseClass: cls, allocated, utilized: 0, status: "Active", notes: "" });
    tell(`added budget line \u201C${name}\u201D (${fmt(allocated)}, ${cls}).`, "pie-chart", "budget-management.html");
    closeModal("budgetModal"); e.target.reset();
  } catch (err) { fail(err); }
}

/* ---------- Income ---------- */
function renderIncomePage() {
  const q = lc($("incomeSearch") && $("incomeSearch").value);
  const rows = D.incomes.filter((i) => lc(i.ref).includes(q) || lc(i.source).includes(q)).sort((a, b) => String(b.date).localeCompare(String(a.date)));
  $("incomeTableBody").innerHTML = state(7) || (rows.length ? rows.map((i) => `<tr><td>${esc(i.date)}</td><td><strong>${esc(i.ref)}</strong></td><td>${esc(i.source)}</td>
    <td><span class="badge badge-success">${esc(i.category)}</span></td><td style="font-weight:600;color:var(--success);">${fmt(i.amount)}</td><td>${esc(i.account || "LandBank SK Account")}</td>
    <td><button class="btn btn-danger btn-sm" onclick="TreasurerApp.deleteItem('incomes','${esc(i.id)}')">Delete</button></td></tr>`).join("") : empty(7, q ? "No income records match your search." : "No income recorded yet."));
}
async function saveIncomeItem(e) {
  e.preventDefault();
  const rec = { date: $("iDate").value, ref: $("iRef").value.trim(), source: $("iSource").value.trim(), category: $("iCategory").value, amount: parseFloat($("iAmount").value), account: "LandBank SK Account" };
  if (!rec.date || !rec.ref || !rec.source || !(rec.amount > 0)) return say("warning", "Please complete the form", "Date, reference, source and an amount above zero are required.");
  if (D.incomes.some((i) => lc(i.ref) === lc(rec.ref))) return say("warning", "Duplicate reference", `Reference ${rec.ref} is already recorded.`);
  try {
    await store.incomes.add(rec);
    tell(`recorded income ${rec.ref} \u2014 ${rec.source} (${fmt(rec.amount)}).`, "arrow-down-circle", "reports-analytics.html");
    closeModal("incomeModal"); e.target.reset();
  } catch (err) { fail(err); }
}

/* ---------- Expenses / disbursement vouchers ---------- */
function renderExpensePage() {
  const sel = $("eProgramSelect");
  if (sel) {
    const html = D.budgets.map((b) => `<option value="${esc(b.id)}">${esc(b.code ? b.code + " \u2014 " : "")}${esc(progName(b))}</option>`).join("");
    if (sel.dataset.sig !== html) { const keep = sel.value; sel.innerHTML = html; sel.dataset.sig = html; if (keep) sel.value = keep; }
  }
  const q = lc($("expenseSearch") && $("expenseSearch").value), sf = ($("expenseStatusFilter") && $("expenseStatusFilter").value) || "ALL";
  const rows = D.expenses.filter((x) => (lc(x.dv).includes(q) || lc(x.payee).includes(q) || lc(x.particulars).includes(q)) && (sf === "ALL" || x.status === sf))
    .sort((a, b) => String(b.date).localeCompare(String(a.date)));
  $("expenseTableBody").innerHTML = state(7) || (rows.length ? rows.map((x) => `<tr><td>${esc(x.date)}</td><td><strong>${esc(x.dv)}</strong></td>
    <td>${esc(x.payee)}<div style="font-size:12px;color:var(--muted);">${esc(x.particulars)}</div></td><td>${esc(progName(D.budgets.find((b) => b.id === x.programId)))}</td>
    <td style="font-weight:600;">${fmt(x.amount)}</td><td><span class="badge ${x.status === "Approved" ? "badge-success" : "badge-warning"}">${esc(x.status)}</span></td>
    <td style="display:flex;gap:6px;">${x.status === "Pending" ? `<button class="btn btn-outline btn-sm" onclick="TreasurerApp.approveExpense('${esc(x.id)}')">Approve</button>` : ""}
    <button class="btn btn-danger btn-sm" onclick="TreasurerApp.deleteItem('expenses','${esc(x.id)}')">Delete</button></td></tr>`).join("") : empty(7, q || sf !== "ALL" ? "No vouchers match your filters." : "No disbursement vouchers yet."));
}
const remaining = (programId) => { const b = D.budgets.find((x) => x.id === programId); return b ? num(b.allocated) - spentOf(programId) : Infinity; };
async function saveExpenseItem(e) {
  e.preventDefault();
  const rec = { date: $("eDate").value, dv: $("eDv").value.trim(), payee: $("ePayee").value.trim(), programId: $("eProgramSelect").value, particulars: $("eParticulars").value.trim(), amount: parseFloat($("eAmount").value), status: $("eStatus").value, cleared: false };
  if (!rec.date || !rec.dv || !rec.payee || !rec.particulars || !(rec.amount > 0)) return say("warning", "Please complete the form", "Every field is required and the amount must be above zero.");
  if (!rec.programId) return say("warning", "Choose a budget line", "Add a budget line first, then charge the voucher to it.");
  if (D.expenses.some((x) => lc(x.dv) === lc(rec.dv))) return say("warning", "Duplicate voucher number", `DV ${rec.dv} already exists.`);
  if (rec.status === "Approved" && rec.amount > remaining(rec.programId)) return say("error", "Over budget", `Only ${fmt(remaining(rec.programId))} is left on that budget line.`);
  const base = spentOf(rec.programId);
  try {
    await store.expenses.add(rec);
    if (rec.status === "Approved") await syncUtilized(rec.programId, base + rec.amount);
    tell(`filed voucher ${rec.dv} for ${fmt(rec.amount)} to ${rec.payee} (${rec.status}).`, "receipt", "reports-analytics.html");
    closeModal("expenseModal"); e.target.reset();
  } catch (err) { fail(err); }
}
async function approveExpense(id) {
  const x = D.expenses.find((v) => v.id === id); if (!x) return;
  if (num(x.amount) > remaining(x.programId)) return say("error", "Over budget", `Voucher ${x.dv} is ${fmt(x.amount)} but only ${fmt(remaining(x.programId))} is left on that budget line.`);
  const base = spentOf(x.programId);
  try {
    await store.expenses.update(id, { status: "Approved" });
    await syncUtilized(x.programId, base + num(x.amount));
    tell(`approved voucher ${x.dv} (${fmt(x.amount)}) \u2014 ${x.particulars}.`, "circle-check", "reports-analytics.html");
  } catch (err) { fail(err); }
}

/* ---------- Financial documents ---------- */
function renderDocumentsPage() {
  const q = lc($("docSearch") && $("docSearch").value);
  const rows = D.documents.filter((d) => lc(d.code).includes(q) || lc(d.title).includes(q));
  $("documentsTableBody").innerHTML = state(6) || (rows.length ? rows.map((d) => `<tr><td><strong>${esc(d.code)}</strong></td><td>${esc(d.title)}</td><td>${esc(d.type)}</td><td>${esc(d.date)}</td>
    <td><span class="badge ${d.status === "Verified" ? "badge-success" : "badge-warning"}">${esc(d.status)}</span></td>
    <td style="display:flex;gap:6px;">${d.status !== "Verified" ? `<button class="btn btn-outline btn-sm" onclick="TreasurerApp.verifyDoc('${esc(d.id)}')">Verify</button>` : ""}
    <button class="btn btn-danger btn-sm" onclick="TreasurerApp.deleteItem('documents','${esc(d.id)}')">Delete</button></td></tr>`).join("") : empty(6, q ? "No documents match your search." : "No supporting documents logged yet."));
}
async function saveDocumentItem(e) {
  e.preventDefault();
  const rec = { code: $("dCode").value.trim(), title: $("dTitle").value.trim(), type: $("dType").value, date: today(), status: $("dStatus").value };
  if (!rec.code || !rec.title) return say("warning", "Please complete the form", "Document code and title are required.");
  if (D.documents.some((d) => lc(d.code) === lc(rec.code))) return say("warning", "Duplicate code", `Document ${rec.code} is already logged.`);
  try {
    await store.documents.add(rec);
    tell(`filed ${rec.type} ${rec.code}: ${rec.title} (${rec.status}).`, "folder-check", "documentation.html");
    closeModal("docModal"); e.target.reset();
  } catch (err) { fail(err); }
}
async function verifyDoc(id) {
  const d = D.documents.find((x) => x.id === id); if (!d) return;
  try { await store.documents.update(id, { status: "Verified" }); tell(`verified document ${d.code}: ${d.title}.`, "badge-check", "documentation.html"); } catch (err) { fail(err); }
}

/* ---------- Bank & cash reconciliation ---------- */
function renderBankPage() {
  const t = totals(), book = t.net, bank = D.bank.length ? num(D.bank[0].balance) : 0, diff = bank - book;
  $("reconBookBal").textContent = fmt(book); $("reconBankBal").textContent = fmt(bank); $("reconDiff").textContent = fmt(diff);
  $("reconStatusText").textContent = !D.bank.length ? "Enter the latest bank statement balance" : Math.abs(diff) < 0.005 ? "Reconciled & Balanced" : "Outstanding checks / deposits in transit";
  const rows = D.expenses.filter((x) => x.status === "Approved");
  $("bankReconTableBody").innerHTML = state(6) || (rows.length ? rows.map((x) => `<tr><td>${esc(x.date)}</td><td><strong>${esc(x.dv)}</strong></td><td>${esc(x.payee)} \u2014 ${esc(x.particulars)}</td><td>${fmt(x.amount)}</td>
    <td><span class="badge ${x.cleared ? "badge-success" : "badge-warning"}">${x.cleared ? "Cleared Bank" : "Outstanding"}</span></td>
    <td><button class="btn btn-outline btn-sm" onclick="TreasurerApp.toggleCleared('${esc(x.id)}')">${x.cleared ? "Unmark" : "Mark Cleared"}</button></td></tr>`).join("") : empty(6, "No approved disbursements to reconcile yet."));
}
async function updateBankStatement() {
  const val = parseFloat($("bankStatementInput").value);
  if (isNaN(val)) return say("warning", "Enter an amount", "Type the ending balance from the bank statement.");
  try { await store.bank.add({ date: today(), balance: val }); tell(`updated the bank statement balance to ${fmt(val)}.`, "building-2", "reports-analytics.html"); $("bankStatementInput").value = ""; } catch (err) { fail(err); }
}
async function toggleCleared(id) {
  const x = D.expenses.find((v) => v.id === id); if (!x) return;
  try { await store.expenses.update(id, { cleared: !x.cleared }); } catch (err) { fail(err); }
}

/* ---------- Reports ---------- */
const PERIODS = { FY: [`${YEAR}-01-01`, `${YEAR}-12-31`], Q1: [`${YEAR}-01-01`, `${YEAR}-03-31`], Q2: [`${YEAR}-04-01`, `${YEAR}-06-30`], Q3: [`${YEAR}-07-01`, `${YEAR}-09-30`], Q4: [`${YEAR}-10-01`, `${YEAR}-12-31`] };
const inPeriod = (date, key) => { const r = PERIODS[key] || PERIODS.FY; return date >= r[0] && date <= r[1]; };
function periodKey() { const s = $("reportPeriod"); return s ? s.value : "FY"; }
function renderReportsPage() {
  const sel = $("reportPeriod");
  if (sel && !sel.dataset.ready) {
    sel.innerHTML = `<option value="FY">Full Year ${YEAR} Summary</option><option value="Q1">Q1 (Jan \u2013 Mar ${YEAR})</option><option value="Q2">Q2 (Apr \u2013 Jun ${YEAR})</option><option value="Q3">Q3 (Jul \u2013 Sep ${YEAR})</option><option value="Q4">Q4 (Oct \u2013 Dec ${YEAR})</option>`;
    sel.dataset.ready = "1";
  }
  const key = periodKey();
  const rows = D.budgets.map((b) => {
    const actual = D.expenses.filter((e) => e.programId === b.id && e.status === "Approved" && inPeriod(e.date || "", key)).reduce((s, e) => s + num(e.amount), 0);
    const alloc = num(b.allocated), variance = alloc - actual, pct = alloc > 0 ? ((actual / alloc) * 100).toFixed(1) : "0.0";
    return `<tr><td><strong>${esc(progName(b))}</strong> (${esc(b.expenseClass || "General")})</td><td>${fmt(alloc)}</td><td>${fmt(actual)}</td>
      <td style="color:${variance < 0 ? "var(--danger)" : "var(--success)"};">${fmt(variance)}</td><td>${pct}%</td></tr>`;
  }).join("");
  $("sreTableBody").innerHTML = state(5) || rows || empty(5, "No budget lines to report on yet.");
}
function exportCSV() {
  const key = periodKey(), q = (v) => `"${String(v == null ? "" : v).replace(/"/g, '""')}"`;
  let csv = "Type,Date,Reference,Party/Source,Particulars,Amount,Status\n";
  D.incomes.filter((i) => inPeriod(i.date || "", key)).forEach((i) => (csv += `Income,${q(i.date)},${q(i.ref)},${q(i.source)},${q(i.category)},${num(i.amount)},Received\n`));
  D.expenses.filter((e) => inPeriod(e.date || "", key)).forEach((e) => (csv += `Expense,${q(e.date)},${q(e.dv)},${q(e.payee)},${q(e.particulars)},${num(e.amount)},${q(e.status)}\n`));
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([csv], { type: "text/csv" }));
  a.download = `SK_Treasury_Ledger_${YEAR}_${key}.csv`; a.click();
}

/* ---------- Delete ---------- */
async function deleteItem(collection, id) {
  const gone = D[collection].find((x) => x.id === id); if (!gone) return;
  const label = { budgets: "budget line", incomes: "income record", expenses: "voucher", documents: "document" }[collection] || "record";
  const name = collection === "budgets" ? progName(gone) : gone.source || gone.dv || gone.title || gone.id;
  if (collection === "budgets" && D.expenses.some((x) => x.programId === id)) return say("warning", "Budget line in use", "Vouchers are charged to this line. Delete or move them first.");
  if (!(await ask(`Delete this ${label}?`, `${name} will be removed permanently.`, "Yes, delete"))) return;
  const base = collection === "expenses" ? spentOf(gone.programId) : 0;
  try {
    await store[collection].remove(id);
    if (collection === "expenses" && gone.status === "Approved") await syncUtilized(gone.programId, base - num(gone.amount));
    tell(`removed a ${label}: ${name}.`, "trash-2", "reports-analytics.html");
  } catch (err) { fail(err); }
}

/* ---------- Alerts for the treasurer (sent once each) and the sidebar widget ---------- */
function treasurerAlerts() {
  const N = window.SKNotify; if (!N) return;
  D.expenses.filter((e) => e.status === "Pending").forEach((e) => N.broadcast("treasurer", { key: "dv-pending-" + e.id, icon: "receipt", type: "general", href: "expense-disbursement.html", text: `Voucher ${e.dv} (${fmt(e.amount)}) is waiting for approval.` }));
  D.budgets.forEach((b) => { const p = num(b.allocated) > 0 ? (spentOf(b.id) / num(b.allocated)) * 100 : 0; if (p >= 90) N.broadcast("treasurer", { key: "bud-" + b.id + "-" + (p >= 100 ? "full" : "90"), icon: "triangle-alert", type: "general", href: "budget-management.html", text: `${progName(b)} is ${Math.round(p)}% used.` }); });
  D.documents.filter((d) => d.status !== "Verified").forEach((d) => N.broadcast("treasurer", { key: "doc-review-" + d.id, icon: "file-clock", type: "general", href: "financial-documents.html", text: `${d.code} needs review: ${d.title}.` }));
}
function paintSidebar() {
  const t = totals(), pct = t.budget > 0 ? Math.min(100, (t.expense / t.budget) * 100) : 0;
  const set = () => { const a = $("side-util"), b = $("side-util-bar"); if (!a || !b) return false; a.textContent = pct.toFixed(1) + "%"; b.style.width = pct + "%"; return true; };
  if (!set()) { const mo = new MutationObserver(() => { if (set()) mo.disconnect(); }); mo.observe(document.documentElement, { childList: true, subtree: true }); }
}

/* ---------- Page wiring ---------- */
const PAGES = { "treasury-dashboard": renderDashboard, "treasury-budget": renderBudgetPage, "treasury-income": renderIncomePage, "treasury-expense": renderExpensePage, "treasury-bank": renderBankPage, "treasury-reports": renderReportsPage, "treasury-documents": renderDocumentsPage };
let alerted = false;
function render() {
  const fn = PAGES[currentPage]; if (fn) { try { fn(); } catch (e) { console.warn("[treasurer] render:", e); } }
  if (ready() && !alerted) { alerted = true; treasurerAlerts(); }
  if (ready()) paintSidebar();
  icons();
}
function init(page) {
  currentPage = page || document.body.dataset.page || "";
  if (!PAGES[currentPage]) return;                       // e.g. the notifications page needs no data
  render();
  Object.keys(COLS).forEach((k) => store[k].subscribe((rows) => { D[k] = rows; loaded.add(k); failure = ""; render(); }, (err) => { failure = friendly(err); render(); }));
}

window.TreasurerApp = {
  init, openModal, closeModal, deleteItem, approveExpense, verifyDoc, toggleCleared, updateBankStatement, exportCSV,
  saveBudgetItem, saveIncomeItem, saveExpenseItem, saveDocumentItem,
  renderBudgetPage, renderIncomePage, renderExpensePage, renderDocumentsPage, renderReportsPage, renderBankPage
};
if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", () => init()); else init();