// Core Treasury State & UI Renderer (localStorage backed)
window.TreasurerApp = (function () {
  const STORAGE_KEY = 'sk_treasurer_data_v1';

  const defaultData = {
    budgets: [
      { id: 'B1', code: '5-02-99-010', program: 'Youth Sports & Wellness Development', expenseClass: 'MOOE', allocated: 120000 },
      { id: 'B2', code: '5-02-02-010', program: 'Educational Assistance & Digital Literacy', expenseClass: 'MOOE', allocated: 150000 },
      { id: 'B3', code: '5-02-99-030', program: 'Environmental & Coastal Clean-Up Drive', expenseClass: 'MOOE', allocated: 65000 },
      { id: 'B4', code: '1-07-05-030', program: 'SK Youth Hub IT & Office Equipment', expenseClass: 'CO', allocated: 95000 },
      { id: 'B5', code: '5-01-01-010', program: 'SK Officials Mandatory Honoraria', expenseClass: 'PS', allocated: 110000 }
    ],
    incomes: [
      { id: 'I1', date: '2026-01-15', ref: 'OR-2026-001', source: 'Barangay General Fund (Q1 10% SK Share)', category: '10% SK Share', amount: 185000, account: 'LandBank SK Account' },
      { id: 'I2', date: '2026-04-12', ref: 'OR-2026-002', source: 'Barangay General Fund (Q2 10% SK Share)', category: '10% SK Share', amount: 185000, account: 'LandBank SK Account' },
      { id: 'I3', date: '2026-07-18', ref: 'OR-2026-003', source: 'Municipal Youth Development Grant', category: 'Grant / Subsidy', amount: 50000, account: 'LandBank SK Account' }
    ],
    expenses: [
      { id: 'E1', date: '2026-02-10', dv: 'DV-2026-001', payee: 'Argao Sports & Trophies', programId: 'B1', particulars: 'Inter-Sitio Basketball Uniforms & Balls', amount: 48500, status: 'Approved', cleared: true },
      { id: 'E2', date: '2026-03-22', dv: 'DV-2026-002', payee: 'Cebu Tech Educational Supply', programId: 'B2', particulars: 'School Supplies & Scholarship Kits', amount: 72000, status: 'Approved', cleared: true },
      { id: 'E3', date: '2026-05-14', dv: 'DV-2026-003', payee: 'Coastal Hardware & Trading', programId: 'B3', particulars: 'Trash Bins, Sacks & Cleaning Tools', amount: 24300, status: 'Approved', cleared: true },
      { id: 'E4', date: '2026-08-05', dv: 'DV-2026-004', payee: 'DataCore IT Solutions', programId: 'B4', particulars: 'Desktop Workstation & Printer for SK Office', amount: 64000, status: 'Approved', cleared: false },
      { id: 'E5', date: '2026-11-28', dv: 'DV-2026-005', payee: 'Youth Leadership Training Center', programId: 'B2', particulars: 'Year-End Youth Governance Seminar Catering', amount: 18500, status: 'Pending', cleared: false }
    ],
    documents: [
      { id: 'D1', code: 'RES-2026-01', title: 'SK Resolution Approving FY 2026 Annual Budget', type: 'SK Resolution', date: '2026-01-08', status: 'Verified' },
      { id: 'D2', code: 'DV-2026-001', title: 'Sports League Voucher, Canvass & Official Receipts', type: 'Disbursement Voucher', date: '2026-02-12', status: 'Verified' },
      { id: 'D3', code: 'BNK-2026-10', title: 'LandBank Monthly Bank Statement (October 2026)', type: 'Bank Statement', date: '2026-11-03', status: 'Verified' },
      { id: 'D4', code: 'LIQ-2026-04', title: 'Youth Governance Seminar Cash Advance Liquidation', type: 'Liquidation Report', date: '2026-11-29', status: 'For Review' }
    ],
    bankStatementBalance: 275200
  };

  function getData() {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(defaultData));
      return JSON.parse(JSON.stringify(defaultData));
    }
    return JSON.parse(raw);
  }

  function saveData(data) {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
  }

  function fmt(num) {
    return '₱' + Number(num || 0).toLocaleString('en-PH', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  }

  function getProgramSpent(data, programId) {
    return data.expenses
      .filter(e => e.programId === programId && e.status === 'Approved')
      .reduce((sum, e) => sum + Number(e.amount), 0);
  }

  function openModal(id) {
    const el = document.getElementById(id);
    if (el) el.classList.add('open');
  }

  function closeModal(id) {
    const el = document.getElementById(id);
    if (el) el.classList.remove('open');
  }

  function renderDashboard() {
    const data = getData();
    const totalBudget = data.budgets.reduce((s, b) => s + Number(b.allocated), 0);
    const totalIncome = data.incomes.reduce((s, i) => s + Number(i.amount), 0);
    const totalExpense = data.expenses.filter(e => e.status === 'Approved').reduce((s, e) => s + Number(e.amount), 0);
    const netBalance = totalIncome - totalExpense;
    const utilPct = totalBudget > 0 ? ((totalExpense / totalBudget) * 100).toFixed(1) : 0;

    document.getElementById('kpiTotalBudget').textContent = fmt(totalBudget);
    document.getElementById('kpiTotalIncome').textContent = fmt(totalIncome);
    document.getElementById('kpiTotalExpense').textContent = fmt(totalExpense);
    document.getElementById('kpiUtilizationSub').textContent = `${utilPct}% of annual budget utilized`;
    document.getElementById('kpiNetBalance').textContent = fmt(netBalance);

    const barsEl = document.getElementById('dashboardBudgetBars');
    barsEl.innerHTML = data.budgets.map(b => {
      const spent = getProgramSpent(data, b.id);
      const pct = Math.min(100, Math.round((spent / b.allocated) * 100));
      return `
        <div>
          <div style="display:flex; justify-content:space-between; font-size:13px;">
            <span style="font-weight:600;">${b.program}</span>
            <span style="color:var(--muted);">${fmt(spent)} / ${fmt(b.allocated)} (${pct}%)</span>
          </div>
          <div class="progress"><div class="progress-bar" style="width:${pct}%"></div></div>
        </div>
      `;
    }).join('');

    const alertsEl = document.getElementById('dashboardAlerts');
    const pendingDVs = data.expenses.filter(e => e.status === 'Pending');
    const pendingDocs = data.documents.filter(d => d.status !== 'Verified');
    let alertsHtml = '';
    pendingDVs.forEach(dv => {
      alertsHtml += `<div style="padding:10px 12px; border-radius:8px; background:#fef3c7; color:#92400e; font-size:13px;">
        <strong>Pending DV (${dv.dv}):</strong> ${dv.particulars} (${fmt(dv.amount)})
      </div>`;
    });
    pendingDocs.forEach(doc => {
      alertsHtml += `<div style="padding:10px 12px; border-radius:8px; background:#dbeafe; color:#1e40af; font-size:13px;">
        <strong>Audit Review (${doc.code}):</strong> ${doc.title}
      </div>`;
    });
    if (!alertsHtml) {
      alertsHtml = `<div style="padding:12px; border-radius:8px; background:#dcfce7; color:#166534; font-size:13px;">All vouchers and financial documents are up to date.</div>`;
    }
    alertsEl.innerHTML = alertsHtml;

    const recentBody = document.getElementById('dashboardRecentTable');
    const combined = [
      ...data.incomes.map(i => ({ date: i.date, ref: i.ref, desc: i.source, type: 'Income', amount: i.amount, status: 'Received' })),
      ...data.expenses.map(e => ({ date: e.date, ref: e.dv, desc: e.particulars, type: 'Expense', amount: e.amount, status: e.status }))
    ].sort((a, b) => b.date.localeCompare(a.date)).slice(0, 6);

    recentBody.innerHTML = combined.map(row => `
      <tr>
        <td>${row.date}</td>
        <td><strong>${row.ref}</strong></td>
        <td>${row.desc}</td>
        <td><span class="badge ${row.type === 'Income' ? 'badge-success' : 'badge-info'}">${row.type}</span></td>
        <td style="font-weight:600; color:${row.type === 'Income' ? 'var(--success)' : 'var(--text)'};">${row.type === 'Income' ? '+' : '-'}${fmt(row.amount)}</td>
        <td><span class="badge ${row.status === 'Pending' ? 'badge-warning' : 'badge-success'}">${row.status}</span></td>
      </tr>
    `).join('');
  }

  function renderBudgetPage() {
    const data = getData();
    const q = (document.getElementById('budgetSearch')?.value || '').toLowerCase();
    const filtered = data.budgets.filter(b => b.program.toLowerCase().includes(q) || b.expenseClass.toLowerCase().includes(q) || b.code.toLowerCase().includes(q));
    document.getElementById('budgetTableBody').innerHTML = filtered.map(b => {
      const spent = getProgramSpent(data, b.id);
      const rem = b.allocated - spent;
      const pct = Math.min(100, Math.round((spent / b.allocated) * 100));
      return `
        <tr>
          <td><strong>${b.code}</strong></td>
          <td>${b.program}</td>
          <td><span class="badge badge-info">${b.expenseClass}</span></td>
          <td>${fmt(b.allocated)}</td>
          <td>${fmt(spent)}</td>
          <td style="font-weight:600; color:${rem < 0 ? 'var(--danger)' : 'var(--success)'};">${fmt(rem)}</td>
          <td style="min-width:120px;">
            <div style="font-size:11px; color:var(--muted);">${pct}%</div>
            <div class="progress"><div class="progress-bar" style="width:${pct}%"></div></div>
          </td>
          <td>
            <button class="btn btn-danger btn-sm" onclick="TreasurerApp.deleteItem('budgets','${b.id}')">Delete</button>
          </td>
        </tr>
      `;
    }).join('');
  }

  function saveBudgetItem(e) {
    e.preventDefault();
    const data = getData();
    data.budgets.push({
      id: 'B' + Date.now(),
      code: document.getElementById('bCode').value.trim(),
      program: document.getElementById('bProgram').value.trim(),
      expenseClass: document.getElementById('bClass').value,
      allocated: parseFloat(document.getElementById('bAllocated').value)
    });
    saveData(data);
    closeModal('budgetModal');
    e.target.reset();
    renderBudgetPage();
  }

  function renderIncomePage() {
    const data = getData();
    const q = (document.getElementById('incomeSearch')?.value || '').toLowerCase();
    const filtered = data.incomes.filter(i => i.ref.toLowerCase().includes(q) || i.source.toLowerCase().includes(q));
    document.getElementById('incomeTableBody').innerHTML = filtered.map(i => `
      <tr>
        <td>${i.date}</td>
        <td><strong>${i.ref}</strong></td>
        <td>${i.source}</td>
        <td><span class="badge badge-success">${i.category}</span></td>
        <td style="font-weight:600; color:var(--success);">${fmt(i.amount)}</td>
        <td>${i.account || 'LandBank SK Account'}</td>
        <td><button class="btn btn-danger btn-sm" onclick="TreasurerApp.deleteItem('incomes','${i.id}')">Delete</button></td>
      </tr>
    `).join('');
  }

  function saveIncomeItem(e) {
    e.preventDefault();
    const data = getData();
    data.incomes.push({
      id: 'I' + Date.now(),
      date: document.getElementById('iDate').value,
      ref: document.getElementById('iRef').value.trim(),
      source: document.getElementById('iSource').value.trim(),
      category: document.getElementById('iCategory').value,
      amount: parseFloat(document.getElementById('iAmount').value),
      account: 'LandBank SK Account'
    });
    saveData(data);
    closeModal('incomeModal');
    e.target.reset();
    renderIncomePage();
  }

  function renderExpensePage() {
    const data = getData();
    const progSelect = document.getElementById('eProgramSelect');
    if (progSelect) {
      progSelect.innerHTML = data.budgets.map(b => `<option value="${b.id}">${b.code} — ${b.program}</option>`).join('');
    }
    const q = (document.getElementById('expenseSearch')?.value || '').toLowerCase();
    const statusFilter = document.getElementById('expenseStatusFilter')?.value || 'ALL';
    const filtered = data.expenses.filter(ex => {
      const matchQ = ex.dv.toLowerCase().includes(q) || ex.payee.toLowerCase().includes(q) || ex.particulars.toLowerCase().includes(q);
      const matchS = statusFilter === 'ALL' || ex.status === statusFilter;
      return matchQ && matchS;
    });
    document.getElementById('expenseTableBody').innerHTML = filtered.map(ex => {
      const prog = data.budgets.find(b => b.id === ex.programId);
      return `
        <tr>
          <td>${ex.date}</td>
          <td><strong>${ex.dv}</strong></td>
          <td>${ex.payee}<div style="font-size:12px; color:var(--muted);">${ex.particulars}</div></td>
          <td>${prog ? prog.program : 'General SK Fund'}</td>
          <td style="font-weight:600;">${fmt(ex.amount)}</td>
          <td><span class="badge ${ex.status === 'Approved' ? 'badge-success' : 'badge-warning'}">${ex.status}</span></td>
          <td style="display:flex; gap:6px;">
            ${ex.status === 'Pending' ? `<button class="btn btn-outline btn-sm" onclick="TreasurerApp.approveExpense('${ex.id}')">Approve</button>` : ''}
            <button class="btn btn-danger btn-sm" onclick="TreasurerApp.deleteItem('expenses','${ex.id}')">Delete</button>
          </td>
        </tr>
      `;
    }).join('');
  }

  function saveExpenseItem(e) {
    e.preventDefault();
    const data = getData();
    data.expenses.push({
      id: 'E' + Date.now(),
      date: document.getElementById('eDate').value,
      dv: document.getElementById('eDv').value.trim(),
      payee: document.getElementById('ePayee').value.trim(),
      programId: document.getElementById('eProgramSelect').value,
      particulars: document.getElementById('eParticulars').value.trim(),
      amount: parseFloat(document.getElementById('eAmount').value),
      status: document.getElementById('eStatus').value,
      cleared: false
    });
    saveData(data);
    closeModal('expenseModal');
    e.target.reset();
    renderExpensePage();
  }

  function approveExpense(id) {
    const data = getData();
    const item = data.expenses.find(e => e.id === id);
    if (item) item.status = 'Approved';
    saveData(data);
    renderExpensePage();
  }

  function renderReportsPage() {
    const data = getData();
    const rows = data.budgets.map(b => {
      const actual = getProgramSpent(data, b.id);
      const variance = b.allocated - actual;
      const pct = b.allocated > 0 ? ((actual / b.allocated) * 100).toFixed(1) : '0.0';
      return `
        <tr>
          <td><strong>${b.program}</strong> (${b.expenseClass})</td>
          <td>${fmt(b.allocated)}</td>
          <td>${fmt(actual)}</td>
          <td style="color:${variance < 0 ? 'var(--danger)' : 'var(--success)'};">${fmt(variance)}</td>
          <td>${pct}%</td>
        </tr>
      `;
    }).join('');
    document.getElementById('sreTableBody').innerHTML = rows;
  }

  function exportCSV() {
    const data = getData();
    let csv = 'Type,Date,Reference,Party/Source,Particulars,Amount,Status\n';
    data.incomes.forEach(i => {
      csv += `Income,${i.date},"${i.ref}","${i.source}","${i.category}",${i.amount},Received\n`;
    });
    data.expenses.forEach(e => {
      csv += `Expense,${e.date},"${e.dv}","${e.payee}","${e.particulars}",${e.amount},${e.status}\n`;
    });
    const blob = new Blob([csv], { type: 'text/csv' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'SK_Treasury_Ledger_2026.csv';
    a.click();
  }

  function renderDocumentsPage() {
    const data = getData();
    const q = (document.getElementById('docSearch')?.value || '').toLowerCase();
    const filtered = data.documents.filter(d => d.code.toLowerCase().includes(q) || d.title.toLowerCase().includes(q));
    document.getElementById('documentsTableBody').innerHTML = filtered.map(d => `
      <tr>
        <td><strong>${d.code}</strong></td>
        <td>${d.title}</td>
        <td>${d.type}</td>
        <td>${d.date}</td>
        <td><span class="badge ${d.status === 'Verified' ? 'badge-success' : 'badge-warning'}">${d.status}</span></td>
        <td>
          ${d.status !== 'Verified' ? `<button class="btn btn-outline btn-sm" onclick="TreasurerApp.verifyDoc('${d.id}')">Mark Verified</button>` : ''}
          <button class="btn btn-danger btn-sm" onclick="TreasurerApp.deleteItem('documents','${d.id}')">Delete</button>
        </td>
      </tr>
    `).join('');
  }

  function saveDocumentItem(e) {
    e.preventDefault();
    const data = getData();
    data.documents.push({
      id: 'D' + Date.now(),
      code: document.getElementById('dCode').value.trim(),
      title: document.getElementById('dTitle').value.trim(),
      type: document.getElementById('dType').value,
      date: new Date().toISOString().slice(0, 10),
      status: document.getElementById('dStatus').value
    });
    saveData(data);
    closeModal('docModal');
    e.target.reset();
    renderDocumentsPage();
  }

  function verifyDoc(id) {
    const data = getData();
    const doc = data.documents.find(d => d.id === id);
    if (doc) doc.status = 'Verified';
    saveData(data);
    renderDocumentsPage();
  }

  function renderBankPage() {
    const data = getData();
    const totalIncome = data.incomes.reduce((s, i) => s + Number(i.amount), 0);
    const totalExpense = data.expenses.filter(e => e.status === 'Approved').reduce((s, e) => s + Number(e.amount), 0);
    const bookBal = totalIncome - totalExpense;
    const bankBal = Number(data.bankStatementBalance || 0);
    const diff = bankBal - bookBal;

    document.getElementById('reconBookBal').textContent = fmt(bookBal);
    document.getElementById('reconBankBal').textContent = fmt(bankBal);
    document.getElementById('reconDiff').textContent = fmt(diff);
    document.getElementById('reconStatusText').textContent = diff === 0 ? 'Reconciled & Balanced' : 'Outstanding checks / deposits in transit';

    document.getElementById('bankReconTableBody').innerHTML = data.expenses.filter(e => e.status === 'Approved').map(e => `
      <tr>
        <td>${e.date}</td>
        <td><strong>${e.dv}</strong></td>
        <td>${e.payee} — ${e.particulars}</td>
        <td>${fmt(e.amount)}</td>
        <td><span class="badge ${e.cleared ? 'badge-success' : 'badge-warning'}">${e.cleared ? 'Cleared Bank' : 'Outstanding'}</span></td>
        <td><button class="btn btn-outline btn-sm" onclick="TreasurerApp.toggleCleared('${e.id}')">${e.cleared ? 'Unmark' : 'Mark Cleared'}</button></td>
      </tr>
    `).join('');
  }

  function updateBankStatement() {
    const val = parseFloat(document.getElementById('bankStatementInput').value);
    if (isNaN(val)) return;
    const data = getData();
    data.bankStatementBalance = val;
    saveData(data);
    renderBankPage();
  }

  function toggleCleared(id) {
    const data = getData();
    const item = data.expenses.find(e => e.id === id);
    if (item) item.cleared = !item.cleared;
    saveData(data);
    renderBankPage();
  }

  function deleteItem(collection, id) {
    const data = getData();
    data[collection] = data[collection].filter(item => item.id !== id);
    saveData(data);
    location.reload();
  }

  function resetDemoData() {
    localStorage.removeItem(STORAGE_KEY);
    location.reload();
  }

  function init(page) {
    if (page === 'dashboard') renderDashboard();
    if (page === 'budget') renderBudgetPage();
    if (page === 'income') renderIncomePage();
    if (page === 'expense') renderExpensePage();
    if (page === 'reports') renderReportsPage();
    if (page === 'documents') renderDocumentsPage();
    if (page === 'bank') renderBankPage();
  }

  return {
    init, openModal, closeModal, resetDemoData, deleteItem,
    renderBudgetPage, saveBudgetItem,
    renderIncomePage, saveIncomeItem,
    renderExpensePage, saveExpenseItem, approveExpense,
    renderReportsPage, exportCSV,
    renderDocumentsPage, saveDocumentItem, verifyDoc,
    renderBankPage, updateBankStatement, toggleCleared
  };
})();
