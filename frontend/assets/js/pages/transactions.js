/**
 * Page Controller for transactions
 * Route: #transactions
 */

(function () {
  "use strict";

  let _activeCleanup = [];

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
    activeChip: "review",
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
  const el = {
    // Top Bar & Navigation
    menuBtn: document.getElementById("menuBtn"),
    sidebar: document.getElementById("sidebar"),
    globalSearch: document.getElementById("globalSearchInput") || document.getElementById("globalSearch"),

    // Summary Metrics
    totalTransactionsMetric: document.getElementById("totalTransactionsMetric"),
    totalInflowMetric: document.getElementById("totalInflowMetric"),
    totalOutflowMetric: document.getElementById("totalOutflowMetric"),
    autoClassifiedMetric: document.getElementById("autoClassifiedMetric"),
    autoClassifiedRate: document.getElementById("autoClassifiedRate"),
    needsReviewMetric: document.getElementById("needsReviewMetric"),
    needsReviewCount: document.getElementById("needsReviewCount"),
    needsReviewPill: document.getElementById("needsReviewPill"),
    userConfirmedMetric: document.getElementById("userConfirmedMetric"),

    // Filters
    searchInput: document.getElementById("searchInput"),
    companyFilter: document.getElementById("companyFilter"),
    bankFilter: document.getElementById("bankFilter"),
    batchFilter: document.getElementById("batchFilter"),
    cycleFilter: document.getElementById("cycleFilter"),
    flowFilter: document.getElementById("flowFilter"),
    statusFilter: document.getElementById("statusFilter"),
    resetFiltersBtn: document.getElementById("resetFiltersBtn"),
    chips: Array.from(document.querySelectorAll(".chip[data-chip]")),

    // Density
    comfortableBtn: document.getElementById("comfortableBtn"),
    compactBtn: document.getElementById("compactBtn"),

    // Bulk Bar
    bulkBar: document.getElementById("bulkBar"),
    selectedCount: document.getElementById("selectedCount"),
    bulkAssignBtn: document.getElementById("bulkAssignBtn"),
    bulkMarkReviewBtn: document.getElementById("bulkMarkReviewBtn"),
    bulkExportBtn: document.getElementById("bulkExportBtn"),
    clearSelectionBtn: document.getElementById("clearSelectionBtn"),

    // Table
    transactionTable: document.getElementById("transactionTable"),
    selectAll: document.getElementById("selectAll"),
    tableBody: document.getElementById("transactionTableBody"),
    tableCount: document.getElementById("tableCount"),

    // Pagination
    paginationControls: document.getElementById("paginationControls"),
    prevPageBtn: document.getElementById("prevPageBtn"),
    nextPageBtn: document.getElementById("nextPageBtn"),
    perPageSelect: document.getElementById("perPageSelect"),

    // Export
    exportBtn: document.getElementById("exportBtn"),
    exportMenu: document.getElementById("exportMenu"),
    exportCsvBtn: document.getElementById("exportCsvBtn"),
    exportExcelBtn: document.getElementById("exportExcelBtn"),

    // Audit Drawer
    auditDrawer: document.getElementById("auditDrawer"),
    closeAuditBtn: document.getElementById("closeAuditBtn"),
    auditConfidence: document.getElementById("auditConfidence"),
    auditRef: document.getElementById("auditRef"),
    auditNarrative: document.getElementById("auditNarrative"),
    auditDate: document.getElementById("auditDate"),
    auditBalance: document.getElementById("auditBalance"),
    auditAmount: document.getElementById("auditAmount"),
    auditAccount: document.getElementById("auditAccount"),
    auditEntity: document.getElementById("auditEntity"),
    auditClassification: document.getElementById("auditClassification"),
    auditReason: document.getElementById("auditReason"),
    auditTier: document.getElementById("auditTier"),
    counterpartySelect: document.getElementById("counterpartySelect"),
    classificationSelect: document.getElementById("classificationSelect"),
    auditMemo: document.getElementById("auditMemo"),
    confirmClassificationBtn: document.getElementById("confirmClassificationBtn"),
    splitTransactionBtn: document.getElementById("splitTransactionBtn"),
    keepInReviewBtn: document.getElementById("keepInReviewBtn"),
    viewFullDetailLink: document.getElementById("viewFullDetailLink"),
  };

  /**
   * Parse query parameters from the current URL
   */
  function parseQueryParams() {
    const _hashQuery = window.location.hash.includes("?") ? window.location.hash.split("?")[1] : ""; const params = new URLSearchParams(_hashQuery || window.location.search);
    if (params.get("company_id")) state.companyId = parseInt(params.get("company_id"), 10);
    if (params.get("bank_account_id")) state.bankAccountId = parseInt(params.get("bank_account_id"), 10);
    if (params.get("statement_import_id")) state.statementImportId = parseInt(params.get("statement_import_id"), 10);
    if (params.get("status")) state.status = params.get("status");
    if (params.get("flow")) state.flow = params.get("flow").toUpperCase();
    if (params.get("chip")) state.activeChip = params.get("chip");
    if (params.get("transaction_id")) state.activeTransactionId = parseInt(params.get("transaction_id"), 10);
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
      // 1. Companies
      const companies = await apiGet("/companies");
      state.companies = Array.isArray(companies) ? companies : [];
      el.companyFilter.innerHTML = '<option value="">All Companies</option>';
      state.companies.forEach((comp) => {
        const opt = document.createElement("option");
        opt.value = comp.id;
        opt.textContent = comp.name;
        if (state.companyId && state.companyId === comp.id) {
          opt.selected = true;
        }
        el.companyFilter.appendChild(opt);
      });

      // Default to first company if none selected in URL
      if (!state.companyId && state.companies.length > 0) {
        state.companyId = state.companies[0].id;
        el.companyFilter.value = String(state.companyId);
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
      el.bankFilter.innerHTML = '<option value="">All Bank Accounts</option>';
      if (!state.companyId) return;

      const accounts = await apiGet(`/bank-accounts?company_id=${state.companyId}`);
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
      el.batchFilter.innerHTML = '<option value="">All Statement Imports</option>';
      let path = "/statement-imports?";
      const params = new URLSearchParams();
      if (state.companyId) params.append("company_id", state.companyId);
      if (state.bankAccountId) params.append("bank_account_id", state.bankAccountId);

      const imports = await apiGet(path + params.toString());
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
      if (!state.companyId) return;

      // Contacts
      const contacts = await apiGet(`/contacts?company_id=${state.companyId}`);
      state.contacts = Array.isArray(contacts) ? contacts : [];
      el.counterpartySelect.innerHTML = '<option value="">Select existing counterparty...</option>';
      state.contacts.forEach((c) => {
        const opt = document.createElement("option");
        opt.value = c.id;
        opt.textContent = `${c.name} (${c.type})`;
        el.counterpartySelect.appendChild(opt);
      });

      // Chart of Accounts
      const coas = await apiGet(`/chart-of-accounts?company_id=${state.companyId}&is_active=true`);
      state.chartOfAccounts = Array.isArray(coas) ? coas : [];
      el.classificationSelect.innerHTML = '<option value="">Select classification...</option>';
      state.chartOfAccounts.forEach((coa) => {
        const opt = document.createElement("option");
        opt.value = coa.id;
        opt.textContent = `${coa.account_code} - ${coa.account_name} (${coa.account_type})`;
        el.classificationSelect.appendChild(opt);
      });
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
    if (state.flow) params.append("direction", state.flow);
    if (state.status) params.append("status", state.status);
    if (state.activeChip) params.append("chip", state.activeChip);
    if (state.period) params.append("period", state.period);
    return params;
  }

  /**
   * Fetch and render summary metrics
   */
  async function fetchSummary() {
    try {
      const params = buildFilterQuery();
      const summary = await apiGet(`/transactions/summary?${params.toString()}`);

      if (!summary) return;

      el.totalTransactionsMetric.textContent = (summary.total_transactions || 0).toLocaleString();
      el.totalInflowMetric.textContent = formatMoney(summary.total_inflow, "LKR", true);
      el.totalOutflowMetric.textContent = formatMoney(summary.total_outflow, "LKR", false);
      el.autoClassifiedMetric.textContent = (summary.auto_classified || 0).toLocaleString();
      el.autoClassifiedRate.textContent = `${summary.classification_rate || 0}%`;

      el.needsReviewCount.textContent = (summary.needs_review || 0).toLocaleString();
      if ((summary.needs_review || 0) > 0) {
        el.needsReviewPill.style.display = "inline-flex";
        el.needsReviewPill.textContent = "Action Required";
      } else {
        el.needsReviewPill.style.display = "none";
      }

      el.userConfirmedMetric.textContent = (summary.user_confirmed || 0).toLocaleString();

      // Update chip badge if present
      const reviewChip = el.chips.find((c) => c.dataset.chip === "review");
      if (reviewChip) {
        const badge = reviewChip.querySelector("span:last-child");
        if (badge) badge.textContent = summary.needs_review || 0;
      }

      const dupChip = el.chips.find((c) => c.dataset.chip === "duplicates");
      if (dupChip) {
        dupChip.textContent = `Possible Duplicates (${summary.possible_duplicates || 0})`;
      }

    } catch (err) {
      console.error("Failed to fetch transaction summary:", err);
    }
  }

  /**
   * Fetch and render transaction ledger
   */
  async function fetchTransactions() {
    try {
      el.tableBody.innerHTML = `<tr><td colspan="11" style="text-align:center;padding:28px;color:var(--muted)">Loading transactions...</td></tr>`;

      const params = buildFilterQuery();
      params.append("page", state.page);
      params.append("page_size", state.pageSize);

      const res = await apiGet(`/transactions?${params.toString()}`);

      state.transactions = res.items || [];
      state.totalPages = res.pages || 1;
      state.totalRecords = res.total || 0;

      renderTable();
      renderPagination();
      updateSelectionUI();

      // If activeTransactionId is set and matching item exists, auto-open drawer
      if (state.activeTransactionId) {
        openAudit(state.activeTransactionId);
      } else if (state.transactions.length > 0 && !el.auditDrawer.classList.contains("hidden")) {
        // Keep currently selected or select first
        const found = state.transactions.some((t) => t.id === state.activeTransactionId);
        if (!found) {
          openAudit(state.transactions[0].id);
        }
      }

    } catch (err) {
      console.error("Failed to fetch transactions:", err);
      el.tableBody.innerHTML = `<tr><td colspan="11" style="text-align:center;padding:28px;color:var(--red)">Failed to load transactions: ${escapeHtml(err.message)}</td></tr>`;
    }
  }

  /**
   * Render table rows
   */
  function renderTable() {
    if (!state.transactions || state.transactions.length === 0) {
      el.tableBody.innerHTML = `<tr><td colspan="11" style="text-align:center;padding:36px;color:var(--muted)">No transactions match the selected filters.</td></tr>`;
      el.tableCount.textContent = `Showing 0 of 0 transactions`;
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

  /**
   * Render pagination controls
   */
  function renderPagination() {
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

    // Dynamic numeric pages
    const maxVisible = 5;
    let startPage = Math.max(1, state.page - Math.floor(maxVisible / 2));
    let endPage = Math.min(state.totalPages, startPage + maxVisible - 1);
    if (endPage - startPage + 1 < maxVisible) {
      startPage = Math.max(1, endPage - maxVisible + 1);
    }

    for (let p = startPage; p <= endPage; p++) {
      const pageBtn = document.createElement("button");
      pageBtn.className = `page-btn ${p === state.page ? "active" : ""}`;
      pageBtn.textContent = p;
      pageBtn.addEventListener("click", () => {
        if (state.page !== p) {
          state.page = p;
          fetchTransactions();
        }
      });
      el.paginationControls.appendChild(pageBtn);
    }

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
    el.selectedCount.textContent = count;
    el.bulkBar.classList.toggle("show", count > 0);

    const visibleChecks = Array.from(el.tableBody.querySelectorAll(".row-check"));
    const allChecked = visibleChecks.length > 0 && visibleChecks.every((cb) => cb.checked);
    const someChecked = visibleChecks.some((cb) => cb.checked);

    el.selectAll.checked = allChecked;
    el.selectAll.indeterminate = someChecked && !allChecked;
  }

  /**
   * Open Transaction Audit Drawer with backend detail
   */
  async function openAudit(id) {
    state.activeTransactionId = id;

    // Highlight row
    el.tableBody.querySelectorAll("tr").forEach((row) => {
      row.classList.toggle("focused", row.dataset.id === String(id));
    });

    try {
      el.auditDrawer.classList.remove("hidden");
      el.auditConfidence.textContent = "Loading...";

      const detail = await apiGet(`/transactions/${id}/detail`);
      if (!detail) return;

      // Header
      el.auditConfidence.textContent = `${detail.confidence}% AI CONF`;
      el.auditRef.textContent = `Ref: ${detail.transaction_reference} · ${detail.import_batch}`;

      // Source Bank Data (Immutable)
      el.auditNarrative.textContent = detail.original_description;
      el.auditDate.textContent = detail.transaction_date;
      el.auditBalance.textContent = detail.balance;
      el.auditAmount.textContent = detail.formatted_amount;
      el.auditAmount.style.color = detail.amount_color;
      el.auditAccount.textContent = detail.bank_account;

      // Diagnostics
      el.auditTier.textContent = detail.confidence_tier;
      el.auditReason.innerHTML = `<strong>Reason:</strong> ${escapeHtml(detail.reason)}`;
      el.auditEntity.textContent = detail.normalized_entity;
      el.auditEntity.style.color = detail.normalized_entity === "Unknown Counterparty" ? "var(--red)" : "var(--text)";
      el.auditClassification.textContent = detail.classification;

      // Review Fields
      if (detail.counterparty_id) {
        el.counterpartySelect.value = String(detail.counterparty_id);
      } else {
        // Try match by name
        const match = state.contacts.find((c) => c.name.toLowerCase() === (detail.normalized_entity || "").toLowerCase());
        el.counterpartySelect.value = match ? String(match.id) : "";
      }

      if (detail.suggested_account_id) {
        el.classificationSelect.value = String(detail.suggested_account_id);
      } else {
        // Try match by name
        const match = state.chartOfAccounts.find((coa) => coa.account_name.toLowerCase() === (detail.classification || "").toLowerCase());
        el.classificationSelect.value = match ? String(match.id) : "";
      }

      el.auditMemo.value = "";

      if (el.viewFullDetailLink) {
        el.viewFullDetailLink.href = `transaction-detail.html?id=${id}`;
      }

      // Button state
      if (detail.user_confirmed) {
        el.confirmClassificationBtn.innerHTML = `<span class="material-symbols-outlined">verified</span> Classification Confirmed`;
      } else {
        el.confirmClassificationBtn.innerHTML = `<span class="material-symbols-outlined">verified</span> Confirm Classification`;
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

  /**
   * Wire Event Listeners
   */
  function initEvents() {
    // Select All
    el.selectAll.addEventListener("change", () => {
      const isChecked = el.selectAll.checked;
      el.tableBody.querySelectorAll(".row-check").forEach((cb) => {
        cb.checked = isChecked;
        const id = parseInt(cb.dataset.id, 10);
        if (isChecked) state.selectedIds.add(id);
        else state.selectedIds.delete(id);
      });
      updateSelectionUI();
    });

    // Clear Selection
    el.clearSelectionBtn.addEventListener("click", () => {
      state.selectedIds.clear();
      el.selectAll.checked = false;
      el.selectAll.indeterminate = false;
      el.tableBody.querySelectorAll(".row-check").forEach((cb) => (cb.checked = false));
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

    el.searchInput.addEventListener("input", (e) => onSearchInput(e.target.value));
    if (el.globalSearch) {
      el.globalSearch.addEventListener("input", (e) => {
        el.searchInput.value = e.target.value;
        onSearchInput(e.target.value);
      });
    }

    // Filter Change Handlers
    el.companyFilter.addEventListener("change", async (e) => {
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

    el.bankFilter.addEventListener("change", async (e) => {
      state.bankAccountId = e.target.value ? parseInt(e.target.value, 10) : null;
      state.statementImportId = null;
      state.page = 1;
      await reloadStatementImports();
      fetchSummary();
      fetchTransactions();
    });

    el.batchFilter.addEventListener("change", (e) => {
      state.statementImportId = e.target.value ? parseInt(e.target.value, 10) : null;
      state.page = 1;
      fetchSummary();
      fetchTransactions();
    });

    el.flowFilter.addEventListener("change", (e) => {
      state.flow = e.target.value;
      state.page = 1;
      fetchSummary();
      fetchTransactions();
    });

    el.statusFilter.addEventListener("change", (e) => {
      state.status = e.target.value;
      state.page = 1;
      fetchSummary();
      fetchTransactions();
    });

    // Chips
    el.chips.forEach((chip) => {
      chip.addEventListener("click", () => {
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

    // Reset Filters
    el.resetFiltersBtn.addEventListener("click", () => {
      state.search = "";
      state.bankAccountId = null;
      state.statementImportId = null;
      state.period = null;
      state.flow = "";
      state.status = "";
      state.activeChip = "";
      state.page = 1;

      el.searchInput.value = "";
      if (el.globalSearch) el.globalSearch.value = "";
      el.bankFilter.value = "";
      el.batchFilter.value = "";
      el.cycleFilter.value = "";
      el.flowFilter.value = "";
      el.statusFilter.value = "";
      el.chips.forEach((c) => c.classList.remove("active"));

      fetchSummary();
      fetchTransactions();
    });

    // Needs Review Metric Click
    el.needsReviewMetric.addEventListener("click", () => {
      state.activeChip = "review";
      el.chips.forEach((c) => c.classList.toggle("active", c.dataset.chip === "review"));
      state.page = 1;
      fetchSummary();
      fetchTransactions();
    });

    // Page Size
    el.perPageSelect.addEventListener("change", (e) => {
      state.pageSize = parseInt(e.target.value, 10);
      state.page = 1;
      fetchTransactions();
    });

    // Density
    el.compactBtn.addEventListener("click", () => {
      el.comfortableBtn.classList.remove("active");
      el.compactBtn.classList.add("active");
      document.querySelectorAll("#transactionTable td").forEach((cell) => {
        cell.style.paddingTop = cell.style.paddingBottom = "5px";
      });
    });

    el.comfortableBtn.addEventListener("click", () => {
      el.compactBtn.classList.remove("active");
      el.comfortableBtn.classList.add("active");
      document.querySelectorAll("#transactionTable td").forEach((cell) => {
        cell.style.paddingTop = cell.style.paddingBottom = "9px";
      });
    });

    // Audit Drawer Controls
    el.closeAuditBtn.addEventListener("click", () => {
      el.auditDrawer.classList.add("hidden");
      el.tableBody.querySelectorAll("tr").forEach((r) => r.classList.remove("focused"));
      state.activeTransactionId = null;
    });

    el.confirmClassificationBtn.addEventListener("click", submitConfirmClassification);

    el.keepInReviewBtn.addEventListener("click", async () => {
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
    if (el.bulkMarkReviewBtn) el.bulkMarkReviewBtn.addEventListener("click", handleBulkMarkReview);
    if (el.bulkExportBtn) el.bulkExportBtn.addEventListener("click", () => exportTransactions("csv"));

    // Export Dropdown
    if (el.exportBtn) {
      el.exportBtn.addEventListener("click", (e) => {
        e.stopPropagation();
        if (el.exportMenu) el.exportMenu.classList.toggle("open");
      });
    }

    if (el.exportCsvBtn) {
      el.exportCsvBtn.addEventListener("click", (e) => {
        e.stopPropagation();
        if (el.exportMenu) el.exportMenu.classList.remove("open");
        exportTransactions("csv");
      });
    }

    if (el.exportExcelBtn) {
      el.exportExcelBtn.addEventListener("click", (e) => {
        e.stopPropagation();
        if (el.exportMenu) el.exportMenu.classList.remove("open");
        exportTransactions("xlsx");
      });
    }

    document.addEventListener("click", (e) => {
      if (el.exportMenu && el.exportBtn && !el.exportMenu.contains(e.target) && !el.exportBtn.contains(e.target)) {
        el.exportMenu.classList.remove("open");
      }
    });

    // Mobile Sidebar
    if (el.menuBtn) {
      el.menuBtn.addEventListener("click", () => document.body.classList.toggle("menu-open"));
    }

    // Keyboard Shortcuts (Ctrl+K, Esc)
    window.addEventListener("keydown", (e) => {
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
  async function init() {
    // Check export permission to visually update button
    if (window.Auth && typeof window.Auth.hasPermission === "function") {
      if (!window.Auth.hasPermission("transactions.export") && el.exportBtn) {
        el.exportBtn.title = "Permission required: transactions.export";
      }
    }

    parseQueryParams();
    initEvents();

    // Set active chip button state
    el.chips.forEach((c) => {
      c.classList.toggle("active", c.dataset.chip === state.activeChip);
    });

    await loadMetadata();
    await fetchSummary();
    await fetchTransactions();
  }

  window.initTransactionsPage = init;

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
})();

  // --- Original Page Logic End ---

  async function init(params = {}) {
    console.log("[PageController] Initializing transactions with params:", params);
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
    console.log("[PageController] Destroying transactions");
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
