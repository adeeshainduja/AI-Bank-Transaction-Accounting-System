/**
 * Page Controller for import-summary
 * Route: #import-summary
 */

(function () {
  "use strict";

  let _activeCleanup = [];

  function registerCleanup(fn) {
    if (typeof fn === "function") _activeCleanup.push(fn);
  }

  // --- Original Page Logic Start ---
// Live Import Performance Dataset from API
    let importsData = [];

    let currentChip = null;

    function showToast(msg) {
      const toast = document.getElementById('toastNotification');
      document.getElementById('toastMessage').textContent = msg;
      toast.classList.add('show');
      setTimeout(() => toast.classList.remove('show'), 3200);
    }

    function formatLKR(val) {
      return 'LKR ' + val.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    }

    function getFilteredImports() {
      const query = document.getElementById('summarySearch').value.toLowerCase().trim();
      const bank = document.getElementById('bankAccountFilter').value;
      const status = document.getElementById('importStatusFilter').value;
      const recon = document.getElementById('reconciliationFilter').value;

      return importsData.filter(i => {
        if (query) {
          const match = 
            i.id.toString().includes(query) ||
            i.period.toLowerCase().includes(query) ||
            i.account.toLowerCase().includes(query) ||
            i.file.toLowerCase().includes(query);
          if (!match) return false;
        }

        if (bank !== 'all' && i.account !== bank) return false;
        if (status !== 'all' && i.status !== status) return false;
        if (recon !== 'all' && i.reconciliation !== recon) return false;

        if (currentChip === 'needs_review' && i.status !== 'Needs Review') return false;
        if (currentChip === 'reconciled' && i.reconciliation !== 'Matched') return false;
        if (currentChip === 'completed' && i.status !== 'Completed') return false;
        if (currentChip === 'this_month' && !i.period.includes('October 2026')) return false;

        return true;
      });
    }

    function renderTable() {
      const tbody = document.getElementById('importsTableBody');
      const empty = document.getElementById('emptyState');
      const filtered = getFilteredImports();
      tbody.innerHTML = '';

      if (filtered.length === 0) {
        document.getElementById('importsTable').style.display = 'none';
        empty.classList.add('show');
        return;
      }

      document.getElementById('importsTable').style.display = 'table';
      empty.classList.remove('show');

      filtered.forEach(i => {
        const tr = document.createElement('tr');
        tr.innerHTML = `
          <td class="mono" style="font-weight:700">
            <a href="#/import-summary/${i.id}" style="color:var(--blue)">#${i.id}</a>
          </td>
          <td style="font-weight:600">${i.period}</td>
          <td>${i.account}</td>
          <td style="font-family:monospace;font-size:10px">${i.file}</td>
          <td class="right mono" style="font-weight:700">${i.txnCount}</td>
          <td class="right mono" style="color:var(--green)">${formatLKR(i.moneyIn)}</td>
          <td class="right mono" style="color:var(--text)">${formatLKR(i.moneyOut)}</td>
          <td class="right mono" style="color:var(--muted)">${formatLKR(i.opening)}</td>
          <td class="right mono" style="color:var(--text);font-weight:600">${formatLKR(i.closing)}</td>
          <td class="center">
            <span class="badge green">&bull; ${i.reconciliation}</span>
          </td>
          <td class="center mono" style="font-weight:700;color:var(--blue)">${i.classRate}</td>
          <td class="center mono" style="font-weight:700;color:${i.reviewCount > 0 ? 'var(--amber)' : 'var(--muted)'}">
            ${i.reviewCount}
          </td>
          <td class="center mono">${i.duplicates}</td>
          <td>
            <span class="badge ${i.status === 'Completed' ? 'green' : 'amber'}">${i.status}</span>
          </td>
          <td style="color:var(--muted);font-size:10px">${i.importedAt}</td>
          <td class="center">
            <a href="#/import-summary/${i.id}" class="action-btn">
              <span>View</span>
            </a>
          </td>
        `;
        tbody.appendChild(tr);
      });
    }

    function setupEventListeners() {
      // Mobile menu
      const menuBtn = document.getElementById('menuBtn');
      if (menuBtn) {
        menuBtn.addEventListener('click', () => {
          document.body.classList.toggle('menu-open');
        });
      }

      // Search & Filters
      ['summarySearch', 'bankAccountFilter', 'importStatusFilter', 'reconciliationFilter', 'companyFilter'].forEach(id => {
        document.getElementById(id).addEventListener('input', renderTable);
      });

      document.getElementById('resetFiltersBtn').addEventListener('click', () => {
        document.getElementById('summarySearch').value = '';
        document.getElementById('bankAccountFilter').value = 'all';
        document.getElementById('importStatusFilter').value = 'all';
        document.getElementById('reconciliationFilter').value = 'all';
        currentChip = null;
        document.querySelectorAll('#quickChips .chip').forEach(b => b.classList.remove('active'));
        renderTable();
        showToast('Filters reset');
      });

      // Quick Chips
      const chipButtons = document.querySelectorAll('#quickChips .chip');
      chipButtons.forEach(btn => {
        btn.addEventListener('click', () => {
          const chipType = btn.getAttribute('data-chip');
          if (currentChip === chipType) {
            currentChip = null;
            btn.classList.remove('active');
          } else {
            chipButtons.forEach(b => b.classList.remove('active'));
            currentChip = chipType;
            btn.classList.add('active');
          }
          renderTable();
        });
      });

      // Export Menu
      const exportMenuBtn = document.getElementById('exportMenuBtn');
      const exportDropdown = document.getElementById('exportDropdown');

      exportMenuBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        const rect = exportMenuBtn.getBoundingClientRect();
        exportDropdown.style.top = `${rect.bottom + window.scrollY + 4}px`;
        exportDropdown.style.left = `${Math.min(rect.left + window.scrollX - 40, window.innerWidth - 210)}px`;
        exportDropdown.classList.toggle('show');
      });

      document.addEventListener('click', (e) => {
        if (!e.target.closest('#exportDropdown') && !e.target.closest('#exportMenuBtn')) {
          exportDropdown.classList.remove('show');
        }
      });

      // CSV Export Handlers
      document.getElementById('exportSummaryCSV').addEventListener('click', () => {
        exportDropdown.classList.remove('show');
        downloadCSV('import_summary_oct_2026.csv', 'Import ID,Period,Bank Account,Transactions,Money In,Money Out,Reconciliation,Status\n45,Oct 2026,Commercial Bank 6580,42,761583.35,997627.00,Matched,Needs Review\n44,Sep 2026,Commercial Bank 6580,68,1120400.00,980150.00,Matched,Completed');
        showToast('Import Summary CSV exported');
      });

      document.getElementById('exportDetailCSV').addEventListener('click', () => {
        exportDropdown.classList.remove('show');
        downloadCSV('import_details.csv', 'Import ID,Period,File,Transactions,Status\n45,Oct 2026,Commercial_Bank_Oct_2026.pdf,42,Needs Review');
        showToast('Import Detail CSV exported');
      });

      document.getElementById('exportReconReport').addEventListener('click', () => {
        exportDropdown.classList.remove('show');
        showToast('Reconciliation Health Report exported');
      });

      document.getElementById('exportReviewSummary').addEventListener('click', () => {
        exportDropdown.classList.remove('show');
        showToast('Review Queue Summary exported');
      });

      // Global search & shortcuts
      document.addEventListener('keydown', (e) => {
        if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
          e.preventDefault();
          const gs = document.getElementById('globalSearchInput') || document.getElementById('globalSearch');
          if (gs) gs.focus();
        }
      });
      const globalSearch = document.getElementById('globalSearchInput') || document.getElementById('globalSearch');
      if (globalSearch) {
        globalSearch.addEventListener('input', (e) => {
          document.getElementById('summarySearch').value = e.target.value;
          renderTable();
        });
      }
    }

    function downloadCSV(filename, text) {
      const blob = new Blob([text], { type: 'text/csv' });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = filename;
      a.click();
    }

    function updateKPICards() {
      const totalImports = importsData.length;
      const totalTx = importsData.reduce((acc, i) => acc + (i.txnCount || 0), 0);
      const totalIn = importsData.reduce((acc, i) => acc + (i.moneyIn || 0), 0);
      const totalOut = importsData.reduce((acc, i) => acc + (i.moneyOut || 0), 0);
      const reconciled = importsData.filter(i => i.reconciliation === "Matched").length;
      const needsReview = importsData.reduce((acc, i) => acc + (i.reviewCount || 0), 0);

      const kpis = document.querySelectorAll("#kpiGrid .kpi-val");
      if (kpis.length >= 8) {
        kpis[0].textContent = totalImports;
        kpis[1].textContent = totalTx.toLocaleString();
        kpis[2].textContent = formatLKR(totalIn);
        kpis[3].textContent = formatLKR(totalOut);
        kpis[4].textContent = `${reconciled} / ${totalImports}`;
        kpis[5].textContent = needsReview;
        kpis[6].textContent = totalTx > 0 ? `${(((totalTx - needsReview) / totalTx) * 100).toFixed(1)}%` : "0.0%";
        kpis[7].textContent = "0";
      const totalSub = document.getElementById("totalImportsSub");
      if (totalSub) totalSub.textContent = `${totalImports} total imports logged`;
      }
    }

    async function loadData() {
      try {
        const companyId = (typeof Auth !== "undefined" && Auth.getActiveCompanyId()) || null;
        if (!companyId) {
          importsData = [];
          renderTable();
          updateMetrics();
          return;
        }

        if (typeof apiGet === "function") {
          const res = await apiGet(`/statement-imports?company_id=${companyId}`);
          if (Array.isArray(res)) {
            importsData = res.map(i => ({
              id: i.id,
              period: i.period || "Current Cycle",
              account: `Bank Account •••• ${String(i.statement_account_number || '').slice(-4) || '—'}`,
              file: i.file_name,
              txnCount: i.transaction_count || 0,
              moneyIn: parseFloat(i.total_credit || 0),
              moneyOut: parseFloat(i.total_debit || 0),
              opening: 0.00,
              closing: 0.00,
              reconciliation: i.import_status === "RECONCILED" ? "Matched" : "Unmatched",
              classRate: "0.0%",
              reviewCount: 0,
              duplicates: 0,
              status: i.import_status === "RECONCILED" ? "Completed" : "Needs Review",
              importedAt: typeof formatDateTime === "function" ? formatDateTime(i.uploaded_at) : (i.uploaded_at ? i.uploaded_at.replace("T", " ").slice(0, 16) : "—")
            }));
          } else {
            importsData = [];
          }
        }
      } catch (e) {
        console.warn("Unable to load imports from API", e);
        importsData = [];
      }
      renderTable();
      updateKPICards();
    }

    setupEventListeners();
    loadData();
  // --- Original Page Logic End ---

  async function init(params = {}) {
    console.log("[PageController] Initializing import-summary with params:", params);
    // If route provided an ID parameter, ensure URL params reflect it
    if (params && params.id) {
      window._currentRouteParamId = params.id;
    }

    // Trigger page-specific initializers if defined
    if (typeof loadData === "function") {
      try { await loadData(); } catch(e) { console.warn(e); }
    }
    if (typeof initPage === "function") {
      try { await initPage(); } catch(e) { console.warn(e); }
    }
    if (typeof initBankAccountsPage === "function") {
      try { await initBankAccountsPage(); } catch(e) { console.warn(e); }
    }
    if (typeof initDashboardControls === "function") {
      try { initDashboardControls(); } catch(e) { console.warn(e); }
    }
    if (typeof loadDashboard === "function") {
      try { await loadDashboard(); } catch(e) { console.warn(e); }
    }
    if (typeof initDetailGuard === "function") {
      try { await initDetailGuard(); } catch(e) { console.warn(e); }
    }
    if (typeof setupKeyboardShortcuts === "function") {
      try { setupKeyboardShortcuts(); } catch(e) { console.warn(e); }
    }
    if (typeof initUploadStatement === "function") {
      try { await initUploadStatement(); } catch(e) { console.warn(e); }
    }
    if (typeof initTransactionsPage === "function") {
      try { await initTransactionsPage(); } catch(e) { console.warn(e); }
    }
  }

  function destroy() {
    console.log("[PageController] Destroying import-summary");
    while (_activeCleanup.length > 0) {
      const cleanup = _activeCleanup.pop();
      try { cleanup(); } catch (e) { console.warn(e); }
    }
  }

  window.PageControllers = window.PageControllers || {};
  window.PageControllers["import-summary"] = { init, destroy };

  if (typeof module !== "undefined" && module.exports) {
    module.exports = { init, destroy };
  }
})();
