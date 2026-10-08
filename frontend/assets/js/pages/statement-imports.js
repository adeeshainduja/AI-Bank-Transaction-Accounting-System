/**
 * Page Controller for statement-imports
 * Route: #statement-imports
 */

(function () {
  "use strict";

  let _activeCleanup = [];

  function registerCleanup(fn) {
    if (typeof fn === "function") _activeCleanup.push(fn);
  }

  // --- Original Page Logic Start ---
// Live statement imports loaded from API
    let allImports = [];

    function formatLKR(val) {
      const num = parseFloat(val) || 0;
      return "LKR " + num.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    }

    function renderStatusBadge(st) {
      if (st === "RECONCILED") {
        return `<span class="badge badge-reconciled"><span class="material-symbols-outlined" style="font-size:12px;">check_circle</span>Reconciled</span>`;
      } else if (st === "NEEDS_REVIEW") {
        return `<span class="badge badge-review"><span class="material-symbols-outlined" style="font-size:12px;">flag</span>Needs Review</span>`;
      } else if (st === "FAILED") {
        return `<span class="badge badge-failed"><span class="material-symbols-outlined" style="font-size:12px;">error</span>Failed</span>`;
      }
      return `<span class="badge badge-pending">${st}</span>`;
    }

    function renderTable(items) {
      const tbody = document.getElementById("importsTbody");
      if (!items || items.length === 0) {
        tbody.innerHTML = `<tr><td colspan="10" style="text-align:center;padding:24px;color:var(--muted);">No statement imports found.</td></tr>`;
        return;
      }

      tbody.innerHTML = items.map(imp => `
        <tr>
          <td><strong style="font-family:monospace;color:var(--blue);">#${imp.id}</strong></td>
          <td>
            <a href="#/statement-imports/${imp.id}" style="color:var(--text);font-weight:600;display:flex;align-items:center;gap:6px;">
              <span class="material-symbols-outlined" style="font-size:16px;color:var(--muted);">description</span>
              ${imp.file_name}
            </a>
          </td>
          <td>${imp.bank_name ? imp.bank_name + ' •••• ' : 'Account •••• '}${String(imp.statement_account_number || '').slice(-4) || '—'}</td>
          <td>${imp.period || '—'}</td>
          <td style="text-align:right;font-weight:700;">${imp.transaction_count}</td>
          <td style="text-align:right;color:var(--green);font-weight:700;">+${formatLKR(imp.total_credit)}</td>
          <td style="text-align:right;color:var(--text);font-weight:700;">-${formatLKR(imp.total_debit)}</td>
          <td style="text-align:center;">${renderStatusBadge(imp.import_status)}</td>
          <td style="font-family:monospace;font-size:10px;color:var(--muted);">${imp.uploaded_at ? imp.uploaded_at.replace('T', ' ').slice(0, 16) : '—'}</td>
          <td style="text-align:right;">
            <div style="display:inline-flex;gap:4px;">
              <a href="#/statement-imports/${imp.id}" class="btn btn-secondary" style="height:26px;padding:0 8px;font-size:10px;">
                <span class="material-symbols-outlined" style="font-size:13px;">visibility</span>View
              </a>
              <a href="#/transactions?statement_import_id=${imp.id}" class="btn btn-secondary" style="height:26px;padding:0 8px;font-size:10px;" title="View Transactions in Ledger">
                <span class="material-symbols-outlined" style="font-size:13px;">swap_horiz</span>Ledger
              </a>
            </div>
          </td>
        </tr>
      `).join("");
    }

    async function loadData() {
      try {
        if (typeof apiGet === "function") {
          const res = await apiGet("/statement-imports");
          if (Array.isArray(res)) {
            allImports = res;
          }
        }
      } catch (e) {
        console.warn("Unable to load statement imports", e);
        allImports = [];
      }

      // Update metrics
      document.getElementById("metricTotalImports").textContent = allImports.length;
      const totalTx = allImports.reduce((acc, cur) => acc + (cur.transaction_count || 0), 0);
      document.getElementById("metricTotalExtracted").textContent = totalTx.toLocaleString();
      const reconciledCount = allImports.filter(i => i.import_status === "RECONCILED").length;
      document.getElementById("metricReconciled").textContent = `${reconciledCount} / ${allImports.length}`;
      const needsReviewCount = allImports.filter(i => i.import_status === "NEEDS_REVIEW").length;
      document.getElementById("metricNeedsReview").textContent = needsReviewCount;

      renderTable(allImports);
    }

    document.addEventListener("DOMContentLoaded", () => {
      loadData();

      // Search & Filters
      const searchInput = document.getElementById("searchInput");
      const statusFilter = document.getElementById("statusFilter");
      const companyFilter = document.getElementById("companyFilter");

      function applyFilter() {
        const q = (searchInput.value || "").toLowerCase();
        const st = statusFilter.value;
        const comp = companyFilter.value;

        const filtered = allImports.filter(item => {
          if (q && !item.file_name.toLowerCase().includes(q) && !String(item.statement_account_number || '').includes(q)) return false;
          if (st !== "all" && item.import_status !== st) return false;
          if (comp !== "all" && String(item.company_id) !== comp) return false;
          return true;
        });

        renderTable(filtered);
        document.getElementById("tableCountLabel").textContent = `Showing ${filtered.length} statement imports`;
      }

      searchInput.addEventListener("input", applyFilter);
      statusFilter.addEventListener("change", applyFilter);
      companyFilter.addEventListener("change", applyFilter);

      document.getElementById("resetBtn").addEventListener("click", () => {
        searchInput.value = "";
        statusFilter.value = "all";
        companyFilter.value = "all";
        applyFilter();
      });

      // Mobile Menu
      const menuBtn = document.getElementById("menuBtn");
      if (menuBtn) {
        menuBtn.addEventListener("click", () => {
          document.body.classList.toggle("menu-open");
        });
      }
    });
  // --- Original Page Logic End ---

  async function init(params = {}) {
    console.log("[PageController] Initializing statement-imports with params:", params);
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
    console.log("[PageController] Destroying statement-imports");
    while (_activeCleanup.length > 0) {
      const cleanup = _activeCleanup.pop();
      try { cleanup(); } catch (e) { console.warn(e); }
    }
  }

  window.PageControllers = window.PageControllers || {};
  window.PageControllers["statement-imports"] = { init, destroy };

  if (typeof module !== "undefined" && module.exports) {
    module.exports = { init, destroy };
  }
})();
