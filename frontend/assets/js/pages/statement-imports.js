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

  let allImports = [];

  function formatMoney(val) {
    const num = parseFloat(val) || 0;
    return num.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  }

  function renderStatusBadge(st) {
    if (st === "RECONCILED") {
      return `<span class="badge badge-reconciled"><span class="material-symbols-outlined" style="font-size:12px;">check_circle</span>Reconciled</span>`;
    } else if (st === "NEEDS_REVIEW") {
      return `<span class="badge badge-review"><span class="material-symbols-outlined" style="font-size:12px;">flag</span>Needs Review</span>`;
    } else if (st === "FAILED" || st === "RECONCILIATION_ERROR") {
      return `<span class="badge badge-failed"><span class="material-symbols-outlined" style="font-size:12px;">error</span>Failed</span>`;
    }
    return `<span class="badge badge-pending">${st}</span>`;
  }

  function renderTable(items) {
    const tbody = document.getElementById("importsTbody");
    if (!tbody) return;

    if (!items || items.length === 0) {
      tbody.innerHTML = `<tr><td colspan="10" style="text-align:center;padding:32px;color:var(--muted);">No statement imports found for this selection.</td></tr>`;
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
        <td style="text-align:right;color:var(--green);font-weight:700;">+${formatMoney(imp.total_credit)}</td>
        <td style="text-align:right;color:var(--text);font-weight:700;">-${formatMoney(imp.total_debit)}</td>
        <td style="text-align:center;">${renderStatusBadge(imp.import_status)}</td>
        <td style="font-family:monospace;font-size:10px;color:var(--muted);">${typeof formatDateTime === 'function' ? formatDateTime(imp.uploaded_at) : (imp.uploaded_at ? imp.uploaded_at.replace('T', ' ').slice(0, 16) : '—')}</td>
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
      const companyId = (typeof Auth !== "undefined" && Auth.getActiveCompanyId()) || null;
      if (!companyId) {
        allImports = [];
        const setEl = (id, val) => {
          const el = document.getElementById(id);
          if (el) el.textContent = val;
        };
        setEl("metricTotalImports", "0");
        setEl("metricTotalExtracted", "0");
        setEl("metricReconciled", "0 / 0");
        setEl("metricNeedsReview", "0");
        applyFilter();
        return;
      }

      let url = `/statement-imports?company_id=${companyId}`;
      if (typeof apiGet === "function") {
        const res = await apiGet(url);
        if (Array.isArray(res)) {
          allImports = res;
        } else {
          allImports = [];
        }
      }
    } catch (e) {
      console.warn("Unable to load statement imports", e);
      allImports = [];
    }

    // Update metrics
    const setEl = (id, val) => {
      const el = document.getElementById(id);
      if (el) el.textContent = val;
    };

    setEl("metricTotalImports", allImports.length);
    const totalTx = allImports.reduce((acc, cur) => acc + (cur.transaction_count || 0), 0);
    setEl("metricTotalExtracted", totalTx.toLocaleString());
    const reconciledCount = allImports.filter(i => i.import_status === "RECONCILED").length;
    setEl("metricReconciled", `${reconciledCount} / ${allImports.length}`);
    const needsReviewCount = allImports.filter(i => i.import_status === "NEEDS_REVIEW").length;
    setEl("metricNeedsReview", needsReviewCount);

    applyFilter();
  }

  let currentPage = 1;
  let pageSize = 25;
  let currentFiltered = [];

  function renderPagedView() {
    const total = currentFiltered.length;
    const totalPages = Math.max(1, Math.ceil(total / pageSize));
    if (currentPage > totalPages) currentPage = totalPages;
    if (currentPage < 1) currentPage = 1;

    const startIdx = (currentPage - 1) * pageSize;
    const pagedItems = currentFiltered.slice(startIdx, startIdx + pageSize);
    renderTable(pagedItems);

    const pageInfo = document.getElementById("pageInfo");
    if (pageInfo) {
      if (total === 0) {
        pageInfo.textContent = "Showing 0 statement imports";
      } else {
        const from = startIdx + 1;
        const to = Math.min(startIdx + pageSize, total);
        pageInfo.textContent = `Showing ${from}–${to} of ${total} statement imports`;
      }
    }

    const prevBtn = document.getElementById("prevPageBtn");
    const nextBtn = document.getElementById("nextPageBtn");
    const currBtn = document.getElementById("currentPageBtn");

    if (prevBtn) prevBtn.disabled = currentPage <= 1;
    if (nextBtn) nextBtn.disabled = currentPage >= totalPages;
    if (currBtn) currBtn.textContent = currentPage;
  }

  function applyFilter() {
    const searchInput = document.getElementById("searchInput");
    const statusFilter = document.getElementById("statusFilter");
    const companyFilter = document.getElementById("companyFilter");

    const q = (searchInput?.value || "").toLowerCase().trim();
    const st = statusFilter?.value || "all";
    const comp = companyFilter?.value || "all";

    currentFiltered = allImports.filter(item => {
      if (q && !item.file_name.toLowerCase().includes(q) && !String(item.statement_account_number || '').includes(q)) return false;
      if (st !== "all" && item.import_status !== st) return false;
      if (comp !== "all" && String(item.company_id) !== comp) return false;
      return true;
    });

    currentPage = 1;
    renderPagedView();

    const countLabel = document.getElementById("tableCountLabel");
    if (countLabel) countLabel.textContent = `Showing ${currentFiltered.length} of ${allImports.length} statement imports`;
  }

  function setupEventListeners() {
    const addListener = (el, evt, fn) => {
      if (el) {
        el.addEventListener(evt, fn);
        registerCleanup(() => el.removeEventListener(evt, fn));
      }
    };

    const searchInput = document.getElementById("searchInput");
    const statusFilter = document.getElementById("statusFilter");
    const companyFilter = document.getElementById("companyFilter");
    const resetBtn = document.getElementById("resetBtn");

    addListener(searchInput, "input", applyFilter);
    addListener(statusFilter, "change", applyFilter);
    addListener(companyFilter, "change", applyFilter);

    addListener(resetBtn, "click", () => {
      if (searchInput) searchInput.value = "";
      if (statusFilter) statusFilter.value = "all";
      if (companyFilter) companyFilter.value = "all";
      applyFilter();
    });

    const prevBtn = document.getElementById("prevPageBtn");
    addListener(prevBtn, "click", () => {
      if (currentPage > 1) {
        currentPage--;
        renderPagedView();
      }
    });

    const nextBtn = document.getElementById("nextPageBtn");
    addListener(nextBtn, "click", () => {
      const totalPages = Math.max(1, Math.ceil(currentFiltered.length / pageSize));
      if (currentPage < totalPages) {
        currentPage++;
        renderPagedView();
      }
    });

    const perPageSelect = document.getElementById("perPageSelect");
    addListener(perPageSelect, "change", (e) => {
      pageSize = parseInt(e.target.value, 10) || 25;
      currentPage = 1;
      renderPagedView();
    });

    const menuBtn = document.getElementById("menuBtn");
    addListener(menuBtn, "click", () => {
      document.body.classList.toggle("menu-open");
    });
  }

  async function init(params = {}) {
    console.log("[PageController] Initializing statement-imports with params:", params);
    setupEventListeners();
    await loadData();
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
