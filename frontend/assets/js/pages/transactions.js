/**
 * Page Controller for transactions
 * Route: #transactions
 */

(function () {
  "use strict";

  let _activeCleanup = [];
  let _pageInit = null;
  let _pageDestroyed = false;

  function registerCleanup(fn) {
    if (typeof fn === "function") _activeCleanup.push(fn);
  }

  // --- Original Page Logic Start ---
/**
 * Transactions Ledger controller for AI Bank Transaction Accounting System.
 * Connects frontend/transactions.html to FastAPI transactions endpoints.
 */

(function () {
  "use strict";

  // State Management
  const state = {
    companyId: null,
    bankAccountId: null,
    statementImportId: null,
    period: null,
    flow: "",
    status: "",
    activeChip: "",
    search: "",
    page: 1,
    pageSize: 50,
    totalPages: 1,
    totalRecords: 0,
    selectedIds: new Set(),
    activeTransactionId: null,
    transactions: [],
    companies: [],
    bankAccounts: [],
    statementImports: [],
    contacts: [],
    chartOfAccounts: [],
    searchDebounceTimer: null,
  };

  // DOM Elements
  const el = {};

  function refreshElements() {
    el.menuBtn = document.getElementById("menuBtn");
    el.sidebar = document.getElementById("sidebar");
    el.globalSearch = document.getElementById("globalSearchInput") || document.getElementById("globalSearch");

    // Summary Metrics
    el.totalTransactionsMetric = document.getElementById("totalTransactionsMetric");
    el.totalInflowMetric = document.getElementById("totalInflowMetric");
    el.totalOutflowMetric = document.getElementById("totalOutflowMetric");
    el.autoClassifiedMetric = document.getElementById("autoClassifiedMetric");
    el.autoClassifiedRate = document.getElementById("autoClassifiedRate");
    el.needsReviewMetric = document.getElementById("needsReviewMetric");
    el.needsReviewCount = document.getElementById("needsReviewCount");
    el.needsReviewPill = document.getElementById("needsReviewPill");
    el.userConfirmedMetric = document.getElementById("userConfirmedMetric");

    // Filters
    el.searchInput = document.getElementById("searchInput");
    el.companyFilter = document.getElementById("companyFilter");
    el.bankFilter = document.getElementById("bankFilter");
    el.batchFilter = document.getElementById("batchFilter");
    el.cycleFilter = document.getElementById("cycleFilter");
    el.flowFilter = document.getElementById("flowFilter");
    el.statusFilter = document.getElementById("statusFilter");
    el.resetFiltersBtn = document.getElementById("resetFiltersBtn");
    el.chips = Array.from(document.querySelectorAll(".chip[data-chip]"));

    // Density
    el.comfortableBtn = document.getElementById("comfortableBtn");
    el.compactBtn = document.getElementById("compactBtn");

    // Bulk Bar
    el.bulkBar = document.getElementById("bulkBar");
    el.selectedCount = document.getElementById("selectedCount");
    el.bulkAssignBtn = document.getElementById("bulkAssignBtn");
    el.bulkMarkReviewBtn = document.getElementById("bulkMarkReviewBtn");
    el.bulkExportBtn = document.getElementById("bulkExportBtn");
    el.clearSelectionBtn = document.getElementById("clearSelectionBtn");

    // Table
    el.transactionTable = document.getElementById("transactionTable");
    el.selectAll = document.getElementById("selectAll");
    el.tableBody = document.getElementById("transactionTableBody");
    el.tableCount = document.getElementById("tableCount");

    // Pagination
    el.paginationControls = document.getElementById("paginationControls");
    el.prevPageBtn = document.getElementById("prevPageBtn");
    el.nextPageBtn = document.getElementById("nextPageBtn");
    el.perPageSelect = document.getElementById("perPageSelect");

    // Export
    el.exportBtn = document.getElementById("exportBtn");
    el.exportMenu = document.getElementById("exportMenu");
    el.exportCsvBtn = document.getElementById("exportCsvBtn");
    el.exportExcelBtn = document.getElementById("exportExcelBtn");

    // Audit Drawer
    el.auditDrawer = document.getElementById("auditDrawer");
    el.closeAuditBtn = document.getElementById("closeAuditBtn");
    el.auditConfidence = document.getElementById("auditConfidence");
    el.auditRef = document.getElementById("auditRef");
    el.auditNarrative = document.getElementById("auditNarrative");
    el.auditDate = document.getElementById("auditDate");
    el.auditBalance = document.getElementById("auditBalance");
    el.auditAmount = document.getElementById("auditAmount");
    el.auditAccount = document.getElementById("auditAccount");
    el.auditEntity = document.getElementById("auditEntity");
    el.auditClassification = document.getElementById("auditClassification");
    el.auditReason = document.getElementById("auditReason");
    el.auditTier = document.getElementById("auditTier");
    el.counterpartySelect = document.getElementById("counterpartySelect");
    el.classificationSelect = document.getElementById("classificationSelect");
    el.auditMemo = document.getElementById("auditMemo");
    el.confirmClassificationBtn = document.getElementById("confirmClassificationBtn");
    el.splitTransactionBtn = document.getElementById("splitTransactionBtn");
    el.keepInReviewBtn = document.getElementById("keepInReviewBtn");
    el.viewFullDetailLink = document.getElementById("viewFullDetailLink");
  }

  /**
   * Resolve active company ID using Auth / AppContext / Storage single source of truth
   */
  function resolveActiveCompanyId() {
    if (typeof Auth !== "undefined" && typeof Auth.getActiveCompanyId === "function") {
      const authCid = Auth.getActiveCompanyId();
      if (authCid) return Number(authCid);
    }
    if (window.AppContext && window.AppContext.currentCompanyId) {
      return Number(window.AppContext.currentCompanyId);
    }
    return null;
  }

  /**
   * Parse query parameters from route params or current URL, resetting filters to clean defaults
   */
  function parseQueryParams(routeParams = {}) {
    const _hashQuery = window.location.hash.includes("?") ? window.location.hash.split("?")[1] : "";
    const params = new URLSearchParams(_hashQuery || window.location.search);

    const getVal = (key) => (routeParams && routeParams[key] !== undefined ? routeParams[key] : params.get(key));

    const cid = getVal("company_id");
    if (cid) {
      state.companyId = parseInt(cid, 10);
    } else {
      state.companyId = resolveActiveCompanyId();
    }

    const baid = getVal("bank_account_id");
    state.bankAccountId = baid ? parseInt(baid, 10) : null;

    const siid = getVal("statement_import_id");
    state.statementImportId = siid ? parseInt(siid, 10) : null;

    state.status = getVal("status") || "";
    state.flow = (getVal("flow") || "").toUpperCase();
    state.activeChip = getVal("chip") || "";
    state.period = getVal("period") || null;
    state.search = getVal("search") || "";
    const txid = getVal("transaction_id");
    state.activeTransactionId = txid ? parseInt(txid, 10) : null;
    state.page = 1;
    state.selectedIds.clear();
  }

  /**
   * Escape HTML to prevent injection
   */
  function escapeHtml(str) {
    if (!str) return "";
    return String(str)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#039;");
  }

  /**
   * Format currency values nicely
   */
  function formatMoney(amount, currency = "LKR", isPositive = null) {
    const num = parseFloat(amount) || 0;
    const formatted = Math.abs(num).toLocaleString("en-US", {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    });
    let sign = "";
    if (isPositive === true || (isPositive === null && num > 0)) sign = "+";
    else if (isPositive === false || (isPositive === null && num < 0)) sign = "-";
    return `${sign}${currency} ${formatted}`;
  }

  /**
   * Initialize dropdown options from backend
   */
  async function loadMetadata() {
    try {
      if (!state.companyId) {
        state.companyId = resolveActiveCompanyId();
      }

      if (!state.companyId) {
        if (el.companyFilter) {
          el.companyFilter.innerHTML = '<option value="">No company selected</option>';
          el.companyFilter.disabled = true;
        }
        return;
      }

      // 1. Companies
      const companies = await apiGet("/companies");
      state.companies = Array.isArray(companies) ? companies : [];
      if (el.companyFilter) {
        el.companyFilter.innerHTML = "";
        const activeComp = state.companies.find((comp) => comp.id === state.companyId);
        if (activeComp) {
          const opt = document.createElement("option");
          opt.value = activeComp.id;
          opt.textContent = activeComp.name;
          opt.selected = true;
          el.companyFilter.appendChild(opt);
          el.companyFilter.value = String(activeComp.id);
          el.companyFilter.disabled = true;
        } else {
          state.companies.forEach((comp) => {
            const opt = document.createElement("option");
            opt.value = comp.id;
            opt.textContent = comp.name;
            if (state.companyId && state.companyId === comp.id) {
              opt.selected = true;
            }
            el.companyFilter.appendChild(opt);
          });
          el.companyFilter.value = String(state.companyId);
        }
      }

      // 2. Bank Accounts
      await reloadBankAccounts();

      // 3. Statement Imports
      await reloadStatementImports();

      // 4. Contacts & Chart of Accounts for Audit Drawer
      await reloadAuditDropdowns();

    } catch (err) {
      console.error("Failed to load metadata:", err);
    }
  }

  async function reloadBankAccounts() {
    try {
      if (_pageDestroyed || !el.bankFilter) return;
      el.bankFilter.innerHTML = '<option value="">All Bank Accounts</option>';
      if (!state.companyId) return;

      const accounts = await apiGet(`/bank-accounts?company_id=${state.companyId}`);
      if (_pageDestroyed || !el.bankFilter) return;
      state.bankAccounts = Array.isArray(accounts) ? accounts : [];

      state.bankAccounts.forEach((acc) => {
        const opt = document.createElement("option");
        opt.value = acc.id;
        opt.textContent = `${acc.bank_name} ${acc.masked_account_number || ""} (${acc.currency})`;
        if (state.bankAccountId && state.bankAccountId === acc.id) {
          opt.selected = true;
        }
        el.bankFilter.appendChild(opt);
      });
    } catch (err) {
      console.error("Failed to load bank accounts:", err);
    }
  }

  async function reloadStatementImports() {
    try {
      if (_pageDestroyed || !el.batchFilter || !state.companyId) return;
      el.batchFilter.innerHTML = '<option value="">All Statement Imports</option>';
      let path = "/statement-imports?";
      const params = new URLSearchParams();
      params.append("company_id", state.companyId);
      if (state.bankAccountId) params.append("bank_account_id", state.bankAccountId);

      const imports = await apiGet(path + params.toString());
      if (_pageDestroyed || !el.batchFilter) return;
      state.statementImports = Array.isArray(imports) ? imports : [];

      state.statementImports.forEach((imp) => {
        const opt = document.createElement("option");
        opt.value = imp.id;
        opt.textContent = `Batch #${imp.id} - ${imp.file_name}`;
        if (state.statementImportId && state.statementImportId === imp.id) {
          opt.selected = true;
        }
        el.batchFilter.appendChild(opt);
      });
    } catch (err) {
      console.error("Failed to load statement imports:", err);
    }
  }

  async function reloadAuditDropdowns() {
    try {
      if (_pageDestroyed || !state.companyId) return;

      // Contacts
      const contacts = await apiGet(`/contacts?company_id=${state.companyId}`);
      if (_pageDestroyed) return;
      state.contacts = Array.isArray(contacts) ? contacts : [];
      if (el.counterpartySelect) {
        el.counterpartySelect.innerHTML = '<option value="">Select existing counterparty...</option>';
        state.contacts.forEach((c) => {
          const opt = document.createElement("option");
          opt.value = c.id;
          opt.textContent = `${c.name} (${c.type})`;
          el.counterpartySelect.appendChild(opt);
        });
      }

      // Chart of Accounts
      const coas = await apiGet(`/chart-of-accounts?company_id=${state.companyId}&is_active=true`);
      if (_pageDestroyed) return;
      state.chartOfAccounts = Array.isArray(coas) ? coas : [];
      if (el.classificationSelect) {
        el.classificationSelect.innerHTML = '<option value="">Select classification...</option>';
        state.chartOfAccounts.forEach((coa) => {
          const opt = document.createElement("option");
          opt.value = coa.id;
          opt.textContent = `${coa.account_code} - ${coa.account_name} (${coa.account_type})`;
          el.classificationSelect.appendChild(opt);
        });
      }
    } catch (err) {
      console.error("Failed to load audit drawer dropdowns:", err);
    }
  }

  /**
   * Build query parameters for summary and transaction listing
   */
  function buildFilterQuery() {
    const params = new URLSearchParams();
    if (state.companyId) params.append("company_id", state.companyId);
    if (state.bankAccountId) params.append("bank_account_id", state.bankAccountId);
    if (state.statementImportId) params.append("statement_import_id", state.statementImportId);
    if (state.search) params.append("search", state.search);
    if (state.flow && state.flow.toUpperCase() !== "ALL") params.append("direction", state.flow);
    if (state.status && state.status.toUpperCase() !== "ALL") params.append("status", state.status);
    if (state.activeChip && state.activeChip.toLowerCase() !== "all") params.append("chip", state.activeChip);
    if (state.period) params.append("period", state.period);
    return params;
  }

  /**
   * Fetch and render summary metrics
   */
  async function fetchSummary() {
    try {
      if (_pageDestroyed) return;
      if (!state.companyId) {
        if (el.totalTransactionsMetric) el.totalTransactionsMetric.textContent = "0";
        if (el.totalInflowMetric) el.totalInflowMetric.textContent = "—";
        if (el.totalOutflowMetric) el.totalOutflowMetric.textContent = "—";
        if (el.autoClassifiedMetric) el.autoClassifiedMetric.textContent = "0";
        if (el.autoClassifiedRate) el.autoClassifiedRate.textContent = "0%";
        if (el.needsReviewCount) el.needsReviewCount.textContent = "0";
        if (el.needsReviewPill) el.needsReviewPill.style.display = "none";
        if (el.userConfirmedMetric) el.userConfirmedMetric.textContent = "0";
        return;
      }
      // Build summary params: scope to current company / account / batch / search / period
      // Note: Do not restrict summary aggregates by quick chip so cards represent full metrics
      const params = new URLSearchParams();
      params.append("company_id", state.companyId);
      if (state.bankAccountId) params.append("bank_account_id", state.bankAccountId);
      if (state.statementImportId) params.append("statement_import_id", state.statementImportId);
      if (state.search) params.append("search", state.search);
      if (state.period) params.append("period", state.period);

      const summary = await apiGet(`/transactions/summary?${params.toString()}`);

      if (_pageDestroyed || !summary) return;

      if (el.totalTransactionsMetric) el.totalTransactionsMetric.textContent = (summary.total_transactions || 0).toLocaleString();
      if (el.totalInflowMetric) el.totalInflowMetric.textContent = formatMoney(summary.total_inflow, "LKR", true);
      if (el.totalOutflowMetric) el.totalOutflowMetric.textContent = formatMoney(summary.total_outflow, "LKR", false);
      if (el.autoClassifiedMetric) el.autoClassifiedMetric.textContent = (summary.auto_classified || 0).toLocaleString();
      if (el.autoClassifiedRate) el.autoClassifiedRate.textContent = `${summary.classification_rate || 0}%`;

      if (el.needsReviewCount) el.needsReviewCount.textContent = (summary.needs_review || 0).toLocaleString();
      if (el.needsReviewPill) {
        if ((summary.needs_review || 0) > 0) {
          el.needsReviewPill.style.display = "inline-flex";
          el.needsReviewPill.textContent = "Action Required";
        } else {
          el.needsReviewPill.style.display = "none";
        }
      }

      if (el.userConfirmedMetric) el.userConfirmedMetric.textContent = (summary.user_confirmed || 0).toLocaleString();

      // Update chip badge if present
      if (el.chips && el.chips.length > 0) {
        const reviewChip = el.chips.find((c) => c.dataset.chip === "review");
        if (reviewChip) {
          const badge = reviewChip.querySelector("span:last-child");
          if (badge) badge.textContent = summary.needs_review || 0;
        }

        const dupChip = el.chips.find((c) => c.dataset.chip === "duplicates");
        if (dupChip) {
          dupChip.textContent = `Possible Duplicates (${summary.possible_duplicates || 0})`;
        }
      }

    } catch (err) {
      console.error("Failed to fetch transaction summary:", err);
      if (el.totalTransactionsMetric) el.totalTransactionsMetric.textContent = "—";
      if (el.totalInflowMetric) el.totalInflowMetric.textContent = "—";
      if (el.totalOutflowMetric) el.totalOutflowMetric.textContent = "—";
      if (el.autoClassifiedMetric) el.autoClassifiedMetric.textContent = "—";
      if (el.needsReviewCount) el.needsReviewCount.textContent = "—";
      if (el.userConfirmedMetric) el.userConfirmedMetric.textContent = "—";
    }
  }

  /**
   * Fetch and render transaction ledger
   */
  async function fetchTransactions() {
    try {
      if (_pageDestroyed) return;
      if (!state.companyId) {
        state.transactions = [];
        state.totalPages = 1;
        state.totalRecords = 0;
        if (el.tableBody) {
          el.tableBody.innerHTML = `<tr><td colspan="11" style="text-align:center;padding:28px;color:var(--muted)">No company selected. Select a company workspace to view transactions.</td></tr>`;
        }
        renderPagination();
        return;
      }
      if (el.tableBody) {
        el.tableBody.innerHTML = `<tr><td colspan="11" style="text-align:center;padding:28px;color:var(--muted)">Loading transactions...</td></tr>`;
      }

      const params = buildFilterQuery();
      params.append("page", state.page);
      params.append("page_size", state.pageSize);

      const res = await apiGet(`/transactions?${params.toString()}`);
      if (_pageDestroyed) return;

      let items = [];
      let total = 0;
      let pages = 1;

      if (res && Array.isArray(res.items)) {
        items = res.items;
        total = Number(res.total ?? res.items.length);
        pages = Number(res.pages ?? Math.max(1, Math.ceil(total / state.pageSize)));
      } else if (res && Array.isArray(res.data)) {
        items = res.data;
        total = Number(res.total ?? res.data.length);
        pages = Number(res.pages ?? Math.max(1, Math.ceil(total / state.pageSize)));
      } else if (Array.isArray(res)) {
        items = res;
        total = res.length;
        pages = Math.max(1, Math.ceil(total / state.pageSize));
      } else {
        throw new Error("Unexpected API response format from transactions endpoint");
      }

      state.transactions = items;
      state.totalPages = pages;
      state.totalRecords = total;

      renderTable();
      renderPagination();
      updateSelectionUI();

      // If activeTransactionId is set and matching item exists, auto-open drawer
      if (state.activeTransactionId) {
        openAudit(state.activeTransactionId);
      } else if (state.transactions.length > 0 && el.auditDrawer && !el.auditDrawer.classList.contains("hidden")) {
        const found = state.transactions.some((t) => t.id === state.activeTransactionId);
        if (!found) {
          openAudit(state.transactions[0].id);
        }
      }

    } catch (err) {
      console.error("Failed to fetch transactions:", err);
      if (el.tableBody) {
        el.tableBody.innerHTML = `<tr><td colspan="11" style="text-align:center;padding:28px;color:var(--red)"><span class="material-symbols-outlined" style="vertical-align:middle;margin-right:6px">error</span>Failed to load transactions: ${escapeHtml(err.message || String(err))}</td></tr>`;
      }
      if (el.tableCount) {
        el.tableCount.textContent = "Showing 0 transactions";
      }
    }
  }

  /**
   * Render table rows
   */
  function renderTable() {
    if (_pageDestroyed) return;
    if (!state.transactions || state.transactions.length === 0) {
      if (el.tableBody) {
        el.tableBody.innerHTML = `<tr><td colspan="11" style="text-align:center;padding:36px;color:var(--muted)">No transactions match the selected filters.</td></tr>`;
      }
      if (el.tableCount) {
        el.tableCount.textContent = "Showing 0 transactions";
      }
      return;
    }

    const startIdx = (state.page - 1) * state.pageSize + 1;
    const endIdx = Math.min(state.page * state.pageSize, state.totalRecords);
    el.tableCount.textContent = `Showing ${startIdx}–${endIdx} of ${state.totalRecords} transactions`;

    const html = state.transactions.map((tx) => {
      const isChecked = state.selectedIds.has(tx.id);
      const isFocused = state.activeTransactionId === tx.id;
      const isFlowIn = tx.flow === "IN";

      // Status pill
      let statusBadge = `<span class="tag auto">Auto</span>`;
      let actionBtnText = "View Details";
      let actionBtnClass = "action-link";

      if (tx.status === "review" || tx.requires_review) {
        statusBadge = `<span class="tag review">Needs Review</span>`;
        actionBtnText = "Review";
        actionBtnClass = "action-link review";
      } else if (tx.status === "confirmed") {
        statusBadge = `<span class="tag confirmed"><span class="material-symbols-outlined" style="font-size:11px">verified</span>Confirmed</span>`;
      } else if (tx.status === "new") {
        statusBadge = `<span class="tag" style="background:#e0e7ff;color:#3730a3">New</span>`;
      }

      // Confidence display
      let confDisplay = `<span style="color:var(--muted)">—</span>`;
      if (tx.confidence !== null && tx.confidence !== undefined) {
        const confVal = Math.round(tx.confidence);
        const fillClass = confVal < 70 ? "low" : (confVal < 90 ? "medium" : "");
        const colorVar = confVal < 70 ? "var(--red)" : (confVal < 90 ? "var(--blue)" : "var(--green)");

        confDisplay = `
          <div class="confidence">
            <div class="confidence-track">
              <div class="confidence-fill ${fillClass}" style="width:${confVal}%"></div>
            </div>
            <span style="color:${colorVar}">${confVal}%</span>
          </div>
        `;
      }

      const entityColor = tx.normalized_entity === "Unknown Counterparty" ? "var(--red);font-style:italic" : "inherit";

      return `
        <tr class="${isFocused ? 'focused' : ''}" data-id="${tx.id}">
          <td class="center">
            <input class="checkbox row-check" type="checkbox" data-id="${tx.id}" ${isChecked ? 'checked' : ''}>
          </td>
          <td class="mono">${escapeHtml(tx.transaction_date)}</td>
          <td><div class="narrative" title="${escapeHtml(tx.original_description)}">${escapeHtml(tx.original_description)}</div></td>
          <td class="mono">${escapeHtml(tx.transaction_reference || '—')}</td>
          <td><span class="flow ${isFlowIn ? 'in' : 'out'}">${escapeHtml(tx.flow)}</span></td>
          <td class="right amount ${isFlowIn ? 'in' : 'out'}">${isFlowIn ? '+' : '-'}${parseFloat(tx.amount).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</td>
          <td><div class="entity" style="color:${entityColor}">${escapeHtml(tx.normalized_entity)}</div></td>
          <td><span class="tag">${escapeHtml(tx.classification || 'Unclassified')}</span></td>
          <td>${confDisplay}</td>
          <td>${statusBadge}</td>
          <td class="right">
            <a class="${actionBtnClass}" href="#/transactions/${tx.id}">${actionBtnText}</a>
          </td>
        </tr>
      `;
    }).join("");

    if (el.tableBody) {
      el.tableBody.innerHTML = html;

      // Attach row events
      el.tableBody.querySelectorAll(".row-check").forEach((cb) => {
        cb.addEventListener("change", (e) => {
          const id = parseInt(e.target.dataset.id, 10);
          if (e.target.checked) state.selectedIds.add(id);
          else state.selectedIds.delete(id);
          updateSelectionUI();
        });
      });
    }
  }

  /**
   * Render pagination controls
   */
  function renderPagination() {
    if (_pageDestroyed || !el.paginationControls) return;
    el.paginationControls.innerHTML = "";

    const prevBtn = document.createElement("button");
    prevBtn.className = "page-btn";
    prevBtn.textContent = "Previous";
    prevBtn.disabled = state.page <= 1;
    prevBtn.addEventListener("click", () => {
      if (state.page > 1) {
        state.page--;
        fetchTransactions();
      }
    });
    el.paginationControls.appendChild(prevBtn);

    const currPageBtn = document.createElement("button");
    currPageBtn.className = "page-btn active";
    currPageBtn.setAttribute("aria-current", "page");
    currPageBtn.textContent = state.page || 1;
    el.paginationControls.appendChild(currPageBtn);

    const nextBtn = document.createElement("button");
    nextBtn.className = "page-btn";
    nextBtn.textContent = "Next";
    nextBtn.disabled = state.page >= state.totalPages;
    nextBtn.addEventListener("click", () => {
      if (state.page < state.totalPages) {
        state.page++;
        fetchTransactions();
      }
    });
    el.paginationControls.appendChild(nextBtn);
  }

  /**
   * Update row selections and bulk action bar
   */
  function updateSelectionUI() {
    const count = state.selectedIds.size;
    if (el.selectedCount) el.selectedCount.textContent = count;
    if (el.bulkBar) el.bulkBar.classList.toggle("show", count > 0);

    const visibleChecks = el.tableBody ? Array.from(el.tableBody.querySelectorAll(".row-check")) : [];
    const allChecked = visibleChecks.length > 0 && visibleChecks.every((cb) => cb.checked);
    const someChecked = visibleChecks.some((cb) => cb.checked);

    if (el.selectAll) {
      el.selectAll.checked = allChecked;
      el.selectAll.indeterminate = someChecked && !allChecked;
    }
  }

  /**
   * Open Transaction Audit Drawer with backend detail
   */
  async function openAudit(id) {
    state.activeTransactionId = id;

    // Highlight row
    if (el.tableBody) {
      el.tableBody.querySelectorAll("tr").forEach((row) => {
        row.classList.toggle("focused", row.dataset.id === String(id));
      });
    }

    try {
      if (el.auditDrawer) el.auditDrawer.classList.remove("hidden");
      if (el.auditConfidence) el.auditConfidence.textContent = "Loading...";

      const detail = await apiGet(`/transactions/${id}/detail`);
      if (!detail) return;

      // Header
      if (el.auditConfidence) el.auditConfidence.textContent = `${detail.confidence}% AI CONF`;
      if (el.auditRef) el.auditRef.textContent = `Ref: ${detail.transaction_reference} · ${detail.import_batch}`;

      // Source Bank Data (Immutable)
      if (el.auditNarrative) el.auditNarrative.textContent = detail.original_description;
      if (el.auditDate) el.auditDate.textContent = detail.transaction_date;
      if (el.auditBalance) el.auditBalance.textContent = detail.balance;
      if (el.auditAmount) {
        el.auditAmount.textContent = detail.formatted_amount;
        el.auditAmount.style.color = detail.amount_color;
      }
      if (el.auditAccount) el.auditAccount.textContent = detail.bank_account;

      // Diagnostics
      if (el.auditTier) el.auditTier.textContent = detail.confidence_tier;
      if (el.auditReason) el.auditReason.innerHTML = `<strong>Reason:</strong> ${escapeHtml(detail.reason)}`;
      if (el.auditEntity) {
        el.auditEntity.textContent = detail.normalized_entity;
        el.auditEntity.style.color = detail.normalized_entity === "Unknown Counterparty" ? "var(--red)" : "var(--text)";
      }
      if (el.auditClassification) el.auditClassification.textContent = detail.classification;

      // Review Fields
      if (el.counterpartySelect) {
        if (detail.counterparty_id) {
          el.counterpartySelect.value = String(detail.counterparty_id);
        } else {
          const match = state.contacts.find((c) => c.name.toLowerCase() === (detail.normalized_entity || "").toLowerCase());
          el.counterpartySelect.value = match ? String(match.id) : "";
        }
      }

      if (el.classificationSelect) {
        if (detail.suggested_account_id) {
          el.classificationSelect.value = String(detail.suggested_account_id);
        } else {
          const match = state.chartOfAccounts.find((coa) => coa.account_name.toLowerCase() === (detail.classification || "").toLowerCase());
          el.classificationSelect.value = match ? String(match.id) : "";
        }
      }

      if (el.auditMemo) el.auditMemo.value = "";

      if (el.viewFullDetailLink) {
        el.viewFullDetailLink.href = `transaction-detail.html?id=${id}`;
      }

      // Button state
      if (el.confirmClassificationBtn) {
        if (detail.user_confirmed) {
          el.confirmClassificationBtn.innerHTML = `<span class="material-symbols-outlined">verified</span> Classification Confirmed`;
        } else {
          el.confirmClassificationBtn.innerHTML = `<span class="material-symbols-outlined">verified</span> Confirm Classification`;
        }
      }

    } catch (err) {
      console.error("Failed to load transaction detail:", err);
    }
  }

  /**
   * Submit Single Classification Confirmation
   */
  async function submitConfirmClassification() {
    if (!state.activeTransactionId) return;

    const contactId = el.counterpartySelect.value ? parseInt(el.counterpartySelect.value, 10) : null;
    const accountId = el.classificationSelect.value ? parseInt(el.classificationSelect.value, 10) : null;
    const memo = el.auditMemo.value.trim() || null;

    const contactObj = state.contacts.find((c) => c.id === contactId);
    const coaObj = state.chartOfAccounts.find((coa) => coa.id === accountId);

    const payload = {
      contact_id: contactId,
      merchant_name: contactObj ? contactObj.name : null,
      suggested_account_id: accountId,
      classification_type: coaObj ? coaObj.account_name : null,
      audit_memo: memo,
    };

    el.confirmClassificationBtn.disabled = true;
    el.confirmClassificationBtn.textContent = "Saving...";

    try {
      await apiPost(`/transactions/${state.activeTransactionId}/confirm-classification`, payload);

      if (typeof showToast === "function") {
        showToast("Classification confirmed successfully.");
      } else {
        alert("Classification confirmed successfully.");
      }

      // Refresh drawer and transaction row
      await openAudit(state.activeTransactionId);
      await fetchSummary();
      await fetchTransactions();

    } catch (err) {
      alert(`Error confirming classification: ${err.message}`);
    } finally {
      el.confirmClassificationBtn.disabled = false;
    }
  }

  /**
   * Handle Bulk Actions
   */
  async function handleBulkMarkReview() {
    if (state.selectedIds.size === 0) return;
    const ids = Array.from(state.selectedIds);

    if (!confirm(`Mark ${ids.length} selected transaction(s) for review?`)) return;

    try {
      await apiPost("/transactions/bulk/mark-review", {
        transaction_ids: ids,
        question: "Marked for review by user via bulk action",
      });

      state.selectedIds.clear();
      updateSelectionUI();
      await fetchSummary();
      await fetchTransactions();

      if (typeof showToast === "function") {
        showToast(`Marked ${ids.length} transactions for review.`);
      }
    } catch (err) {
      alert(`Bulk action failed: ${err.message}`);
    }
  }

  /**
   * Export transactions matching current filters
   * @param {string} format - "csv" or "xlsx"
   */
  async function exportTransactions(format = "csv") {
    if (el.exportMenu) el.exportMenu.classList.remove("open");

    const hasPerm = typeof Auth === "undefined" || !Auth.hasPermission || Auth.hasPermission("transactions.export");
    if (!hasPerm) {
      if (typeof showToast === "function") {
        showToast("You do not have permission to export transactions.", "error");
      }
      return;
    }

    if (!state.companyId) {
      if (typeof showToast === "function") {
        showToast("Select a company before exporting transactions.", "error");
      }
      return;
    }

    if (state.totalRecords === 0) {
      if (typeof showToast === "function") {
        showToast("No transactions available to export.", "error");
      }
      return;
    }

    const labelEl = document.getElementById("exportBtnLabel");
    const originalText = labelEl ? labelEl.textContent : "Export";

    try {
      if (el.exportBtn) el.exportBtn.disabled = true;
      if (labelEl) labelEl.textContent = "Exporting...";

      const params = buildFilterQuery();
      params.append("format", format);

      const defaultFilename = `transactions_${state.companyId}_${new Date().toISOString().slice(0, 10)}.${format}`;
      if (typeof apiDownload === "function") {
        await apiDownload(`/transactions/export?${params.toString()}`, defaultFilename);
      } else {
        const url = `${API_BASE_URL}/transactions/export?${params.toString()}`;
        const token = localStorage.getItem("ai_accounting_access_token");
        const headers = {};
        if (token) headers["Authorization"] = `Bearer ${token}`;
        if (state.companyId) headers["X-Company-ID"] = String(state.companyId);

        const res = await fetch(url, { headers });
        if (!res.ok) {
          let errText = `Export failed (${res.status}).`;
          try {
            const errJson = await res.json();
            errText = errJson.detail || errJson.message || errText;
          } catch (_) {}
          throw new Error(errText);
        }

        const blob = await res.blob();
        const blobUrl = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = blobUrl;
        a.download = defaultFilename;
        document.body.appendChild(a);
        a.click();
        setTimeout(() => { a.remove(); URL.revokeObjectURL(blobUrl); }, 1000);
      }

      if (typeof showToast === "function") {
        showToast(`Transactions exported successfully (${format.toUpperCase()}).`);
      }
    } catch (err) {
      console.error("[Transactions] Export error:", err);
      const msg = err.message || "Unable to export transactions. Please try again.";
      if (typeof showToast === "function") {
        showToast(msg, "error");
      }
    } finally {
      if (el.exportBtn) el.exportBtn.disabled = false;
      if (labelEl) labelEl.textContent = originalText;
    }
  }

  function addListener(target, evt, fn) {
    if (target) {
      target.addEventListener(evt, fn);
      registerCleanup(() => {
        try { target.removeEventListener(evt, fn); } catch (_) {}
      });
    }
  }

  /**
   * Wire Event Listeners
   */
  function initEvents() {
    // Select All
    addListener(el.selectAll, "change", () => {
      const isChecked = el.selectAll.checked;
      if (el.tableBody) {
        el.tableBody.querySelectorAll(".row-check").forEach((cb) => {
          cb.checked = isChecked;
          const id = parseInt(cb.dataset.id, 10);
          if (isChecked) state.selectedIds.add(id);
          else state.selectedIds.delete(id);
        });
      }
      updateSelectionUI();
    });

    // Clear Selection
    addListener(el.clearSelectionBtn, "click", () => {
      state.selectedIds.clear();
      if (el.selectAll) {
        el.selectAll.checked = false;
        el.selectAll.indeterminate = false;
      }
      if (el.tableBody) {
        el.tableBody.querySelectorAll(".row-check").forEach((cb) => (cb.checked = false));
      }
      updateSelectionUI();
    });

    // Search with debounce (~300ms)
    function onSearchInput(val) {
      clearTimeout(state.searchDebounceTimer);
      state.search = val.trim();
      state.page = 1;
      state.searchDebounceTimer = setTimeout(() => {
        fetchSummary();
        fetchTransactions();
      }, 300);
    }

    addListener(el.searchInput, "input", (e) => onSearchInput(e.target.value));
    if (el.globalSearch) {
      addListener(el.globalSearch, "input", (e) => {
        if (el.searchInput) el.searchInput.value = e.target.value;
        onSearchInput(e.target.value);
      });
    }

    // Filter Change Handlers
    addListener(el.companyFilter, "change", async (e) => {
      state.companyId = e.target.value ? parseInt(e.target.value, 10) : null;
      state.bankAccountId = null;
      state.statementImportId = null;
      state.page = 1;
      await reloadBankAccounts();
      await reloadStatementImports();
      await reloadAuditDropdowns();
      fetchSummary();
      fetchTransactions();
    });

    addListener(el.bankFilter, "change", async (e) => {
      state.bankAccountId = e.target.value ? parseInt(e.target.value, 10) : null;
      state.statementImportId = null;
      state.page = 1;
      await reloadStatementImports();
      fetchSummary();
      fetchTransactions();
    });

    addListener(el.batchFilter, "change", (e) => {
      state.statementImportId = e.target.value ? parseInt(e.target.value, 10) : null;
      state.page = 1;
      fetchSummary();
      fetchTransactions();
    });

    addListener(el.flowFilter, "change", (e) => {
      state.flow = e.target.value;
      state.page = 1;
      fetchSummary();
      fetchTransactions();
    });

    addListener(el.statusFilter, "change", (e) => {
      state.status = e.target.value;
      state.page = 1;
      fetchSummary();
      fetchTransactions();
    });

    // Chips
    if (Array.isArray(el.chips)) {
      el.chips.forEach((chip) => {
        addListener(chip, "click", () => {
          const chipVal = chip.dataset.chip;
          if (state.activeChip === chipVal) {
            state.activeChip = "";
            chip.classList.remove("active");
          } else {
            state.activeChip = chipVal;
            el.chips.forEach((c) => c.classList.toggle("active", c === chip));
          }
          state.page = 1;
          fetchSummary();
          fetchTransactions();
        });
      });
    }

    // Reset Filters
    addListener(el.resetFiltersBtn, "click", () => {
      state.search = "";
      state.bankAccountId = null;
      state.statementImportId = null;
      state.period = null;
      state.flow = "";
      state.status = "";
      state.activeChip = "";
      state.page = 1;

      // Keep active company context intact or restore if empty
      state.companyId = state.companyId || resolveActiveCompanyId();
      if (el.companyFilter) {
        el.companyFilter.value = state.companyId ? String(state.companyId) : "";
      }

      if (el.searchInput) el.searchInput.value = "";
      if (el.globalSearch) el.globalSearch.value = "";
      if (el.bankFilter) el.bankFilter.value = "";
      if (el.batchFilter) el.batchFilter.value = "";
      if (el.cycleFilter) el.cycleFilter.value = "";
      if (el.flowFilter) el.flowFilter.value = "";
      if (el.statusFilter) el.statusFilter.value = "";
      if (el.chips) el.chips.forEach((c) => c.classList.remove("active"));

      fetchSummary();
      fetchTransactions();
    });

    // Needs Review Metric Click
    addListener(el.needsReviewMetric, "click", () => {
      if (state.activeChip === "review") {
        state.activeChip = "";
        if (el.chips) el.chips.forEach((c) => c.classList.remove("active"));
      } else {
        state.activeChip = "review";
        if (el.chips) el.chips.forEach((c) => c.classList.toggle("active", c.dataset.chip === "review"));
      }
      state.page = 1;
      fetchSummary();
      fetchTransactions();
    });

    // Page Size
    addListener(el.perPageSelect, "change", (e) => {
      state.pageSize = parseInt(e.target.value, 10);
      state.page = 1;
      fetchTransactions();
    });

    // Density
    addListener(el.compactBtn, "click", () => {
      if (el.comfortableBtn) el.comfortableBtn.classList.remove("active");
      if (el.compactBtn) el.compactBtn.classList.add("active");
      document.querySelectorAll("#transactionTable td").forEach((cell) => {
        cell.style.paddingTop = cell.style.paddingBottom = "5px";
      });
    });

    addListener(el.comfortableBtn, "click", () => {
      if (el.compactBtn) el.compactBtn.classList.remove("active");
      if (el.comfortableBtn) el.comfortableBtn.classList.add("active");
      document.querySelectorAll("#transactionTable td").forEach((cell) => {
        cell.style.paddingTop = cell.style.paddingBottom = "9px";
      });
    });

    // Audit Drawer Controls
    addListener(el.closeAuditBtn, "click", () => {
      if (el.auditDrawer) el.auditDrawer.classList.add("hidden");
      if (el.tableBody) el.tableBody.querySelectorAll("tr").forEach((r) => r.classList.remove("focused"));
      state.activeTransactionId = null;
    });

    addListener(el.confirmClassificationBtn, "click", submitConfirmClassification);

    addListener(el.keepInReviewBtn, "click", async () => {
      if (!state.activeTransactionId) return;
      try {
        await apiPost("/transactions/bulk/mark-review", {
          transaction_ids: [state.activeTransactionId],
          question: "Kept in review by auditor",
        });
        await openAudit(state.activeTransactionId);
        await fetchSummary();
        await fetchTransactions();
      } catch (err) {
        alert(`Failed to keep in review: ${err.message}`);
      }
    });

    // Bulk Bar Buttons
    addListener(el.bulkMarkReviewBtn, "click", handleBulkMarkReview);
    addListener(el.bulkExportBtn, "click", () => exportTransactions("csv"));

    // Export Dropdown
    addListener(el.exportBtn, "click", (e) => {
      e.stopPropagation();
      if (el.exportMenu) el.exportMenu.classList.toggle("open");
    });

    addListener(el.exportCsvBtn, "click", (e) => {
      e.stopPropagation();
      if (el.exportMenu) el.exportMenu.classList.remove("open");
      exportTransactions("csv");
    });

    addListener(el.exportExcelBtn, "click", (e) => {
      e.stopPropagation();
      if (el.exportMenu) el.exportMenu.classList.remove("open");
      exportTransactions("xlsx");
    });

    addListener(document, "click", (e) => {
      if (el.exportMenu && el.exportBtn && !el.exportMenu.contains(e.target) && !el.exportBtn.contains(e.target)) {
        el.exportMenu.classList.remove("open");
      }
    });

    // Mobile Sidebar
    addListener(el.menuBtn, "click", () => document.body.classList.toggle("menu-open"));

    // Keyboard Shortcuts (Ctrl+K, Esc)
    addListener(window, "keydown", (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        if (el.searchInput) el.searchInput.focus();
      }
      if (e.key === "Escape") {
        if (el.exportMenu) el.exportMenu.classList.remove("open");
        document.body.classList.remove("menu-open");
      }
    });
  }

  // Initialize
  async function init(params = {}) {
    refreshElements();
    parseQueryParams(params);
    initEvents();

    // Check export permission to visually update button
    if (window.Auth && typeof window.Auth.hasPermission === "function") {
      if (!window.Auth.hasPermission("transactions.export") && el.exportBtn) {
        el.exportBtn.title = "Permission required: transactions.export";
      }
    }

    // Set active chip button state
    if (el.chips && el.chips.length > 0) {
      el.chips.forEach((c) => {
        c.classList.toggle("active", Boolean(state.activeChip) && c.dataset.chip === state.activeChip);
      });
    }

    await loadMetadata();
    await fetchSummary();
    await fetchTransactions();
  }

  _pageInit = init;
  try {
    delete window.initTransactionsPage;
  } catch (_) {}
})();

  // --- Original Page Logic End ---

  async function init(params = {}) {
    console.log("[PageController] Initializing transactions with params:", params);
    if (params && params.id) {
      window._currentRouteParamId = params.id;
    }
    _pageDestroyed = false;
    if (typeof _pageInit === "function") {
      await _pageInit(params);
    }
  }

  function destroy() {
    console.log("[PageController] Destroying transactions");
    _pageDestroyed = true;
    if (typeof state !== "undefined" && state.searchDebounceTimer) {
      clearTimeout(state.searchDebounceTimer);
    }
    while (_activeCleanup.length > 0) {
      const cleanup = _activeCleanup.pop();
      try { cleanup(); } catch (e) { console.warn(e); }
    }
  }

  window.PageControllers = window.PageControllers || {};
  window.PageControllers["transactions"] = { init, destroy };

  if (typeof module !== "undefined" && module.exports) {
    module.exports = { init, destroy };
  }
})();
