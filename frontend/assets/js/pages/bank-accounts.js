/**
 * Page Controller for bank-accounts
 * Route: #bank-accounts
 */

(function () {
  "use strict";

  let _activeCleanup = [];

  function registerCleanup(fn) {
    if (typeof fn === "function") _activeCleanup.push(fn);
  }

  // --- Original Page Logic Start ---
/**
 * Bank Accounts controller & API integration.
 * Connects frontend/bank-accounts.html to the FastAPI backend.
 */


// In-memory accounts cache for responsive search, filtering, and drawer lookups
let bankAccountsCache = [];
let currentViewingAccountId = null;

document.addEventListener("DOMContentLoaded", () => {
  initMobileSidebar();
  initBankAccountsPage();
});

/**
 * Mobile sidebar drawer toggle.
 */
function initMobileSidebar() {
  const menuBtn = document.getElementById("menuBtn");
  if (menuBtn) {
    menuBtn.addEventListener("click", () => {
      document.body.classList.toggle("menu-open");
    });
  }

  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") {
      document.body.classList.remove("menu-open");
      closeDrawer();
      closeModal();
      closeDeactivateModal();
    }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
      const search = document.getElementById("search");
      if (search) {
        e.preventDefault();
        search.focus();
        if (search.select) search.select();
      }
    }
  });
}

/**
 * Initialize page components, event listeners, and load live data.
 */
async function initBankAccountsPage() {
  initEventListeners();
  await loadCompanyInfo();
  await loadChartOfAccountsOptions();
  await loadBankAccounts();
}

/**
 * Event listeners for search, filter dropdowns, modals, and drawers.
 */
function initEventListeners() {
  const searchInput = document.getElementById("search");
  const statusFilter = document.getElementById("status");
  const currencyFilter = document.getElementById("currency");
  const refreshBtn = document.getElementById("refreshBtn");
  const addBtn = document.getElementById("addBtn");
  const closeDrawerBtn = document.getElementById("closeDrawer");
  const drawerOverlay = document.getElementById("drawerOverlay");

  const closeModalBtn = document.getElementById("closeModal");
  const cancelModalBtn = document.getElementById("cancelModal");
  const modalOverlay = document.getElementById("modalOverlay");
  const accountForm = document.getElementById("accountForm");

  const editBtn = document.getElementById("dEditBtn");
  const deactivateBtn = document.getElementById("dDeactivateBtn");
  const confirmDeactivateBtn = document.getElementById("confirmDeactivateBtn");
  const cancelDeactivateBtn = document.getElementById("cancelDeactivateBtn");
  const deactivateModal = document.getElementById("deactivateModalOverlay");

  if (searchInput) {
    searchInput.addEventListener("input", filterAccounts);
  }
  if (statusFilter) {
    statusFilter.addEventListener("change", filterAccounts);
  }
  if (currencyFilter) {
    currencyFilter.addEventListener("change", filterAccounts);
  }
  if (refreshBtn) {
    refreshBtn.addEventListener("click", () => loadBankAccounts());
  }

  // Drawer
  if (closeDrawerBtn) closeDrawerBtn.addEventListener("click", closeDrawer);
  if (drawerOverlay) {
    drawerOverlay.addEventListener("click", (e) => {
      if (e.target === drawerOverlay) closeDrawer();
    });
  }

  // Add / Edit Modal
  if (addBtn) addBtn.addEventListener("click", () => openAccountModal());
  if (closeModalBtn) closeModalBtn.addEventListener("click", closeModal);
  if (cancelModalBtn) cancelModalBtn.addEventListener("click", closeModal);
  if (modalOverlay) {
    modalOverlay.addEventListener("click", (e) => {
      if (e.target === modalOverlay) closeModal();
    });
  }
  if (accountForm) {
    accountForm.addEventListener("submit", handleAccountFormSubmit);
  }

  // Drawer Action Buttons
  if (editBtn) {
    editBtn.addEventListener("click", () => {
      if (currentViewingAccountId) {
        const acc = bankAccountsCache.find((a) => a.id === currentViewingAccountId);
        if (acc) {
          closeDrawer();
          openAccountModal(acc);
        }
      }
    });
  }
  if (deactivateBtn) {
    deactivateBtn.addEventListener("click", () => {
      if (currentViewingAccountId) {
        openDeactivateModal(currentViewingAccountId);
      }
    });
  }

  // Deactivate confirmation modal
  if (cancelDeactivateBtn) cancelDeactivateBtn.addEventListener("click", closeDeactivateModal);
  if (confirmDeactivateBtn) confirmDeactivateBtn.addEventListener("click", handleDeactivateSubmit);
  if (deactivateModal) {
    deactivateModal.addEventListener("click", (e) => {
      if (e.target === deactivateModal) closeDeactivateModal();
    });
  }
}

function getActiveCompany() {
  if (typeof AppContext !== "undefined" && AppContext.currentCompanyId !== undefined) {
    return AppContext.currentCompanyId;
  }
  return (typeof Auth !== "undefined" && Auth.getActiveCompanyId()) || null;
}

/**
 * Fetch and render company details for header & breadcrumbs.
 */
async function loadCompanyInfo() {
  const companyId = getActiveCompany();
  const crumbEl = document.getElementById("companyCrumb");
  const headerCompanyEl = document.getElementById("headerCompanyBtn");
  const entityChipEl = document.getElementById("entityChip");

  if (!companyId) {
    if (crumbEl) crumbEl.textContent = "Platform / ";
    if (headerCompanyEl) headerCompanyEl.innerHTML = `<span class="material-symbols-outlined">business</span>No Company`;
    if (entityChipEl) entityChipEl.innerHTML = `<span class="material-symbols-outlined" style="color:var(--muted)">business</span>No Company Selected`;
    return;
  }

  try {
    const company = await apiGet(`/companies/${companyId}`);
    if (crumbEl) crumbEl.textContent = `${company.name} / `;
    if (headerCompanyEl) {
      headerCompanyEl.innerHTML = `<span class="material-symbols-outlined">business</span>${company.name}`;
    }
    if (entityChipEl) {
      entityChipEl.innerHTML = `<span class="material-symbols-outlined" style="color:var(--blue)">business</span>${company.name}`;
    }
  } catch (err) {
    console.warn("Unable to load company details:", err);
  }
}

/**
 * Load active Asset accounts for mapping to bank accounts.
 */
async function loadChartOfAccountsOptions() {
  const coaSelect = document.getElementById("accountCoa");
  if (!coaSelect) return;

  const companyId = getActiveCompany();
  if (!companyId) {
    coaSelect.innerHTML = `<option value="">Create a company first</option>`;
    return;
  }

  try {
    const coaList = await apiGet(
      `/chart-of-accounts?company_id=${companyId}&account_type=ASSET&is_active=true`
    );
    coaSelect.innerHTML =
      `<option value="">Select account...</option>` +
      (coaList || [])
        .map((a) => `<option value="${a.id}">${a.account_code} – ${a.account_name}</option>`)
        .join("");
  } catch (err) {
    console.error("Failed to load Chart of Accounts options:", err);
    coaSelect.innerHTML = `<option value="">Unable to load accounts</option>`;
  }
}

function renderZeroCompanyState() {
  const tbody = document.getElementById("bankAccountsTableBody");
  if (tbody) {
    tbody.innerHTML = `
      <tr>
        <td colspan="9" style="text-align:center;padding:48px 20px;">
          <div style="max-width:480px;margin:0 auto;">
            <span class="material-symbols-outlined" style="font-size:36px;color:var(--muted);display:block;margin-bottom:10px;">domain_disabled</span>
            <div style="font-size:14px;font-weight:700;color:var(--text);margin-bottom:6px;">No company configured.</div>
            <div style="font-size:12px;color:var(--muted);line-height:1.4;margin-bottom:16px;">
              Create a company before adding bank accounts.
            </div>
            <a href="#/companies" class="btn primary" style="font-size:11px;">Create Company</a>
          </div>
        </td>
      </tr>
    `;
  }
  const countEl = document.getElementById("count");
  if (countEl) countEl.textContent = "Showing 0 of 0 accounts";

  // Reset top metrics
  const combBalEl = document.getElementById("metricCombinedBalance");
  const totalAccEl = document.getElementById("metricTotalAccounts");
  const activeAccEl = document.getElementById("metricActiveAccounts");
  const stmtsMonthEl = document.getElementById("metricStatementsMonth");
  const needsReviewEl = document.getElementById("metricNeedsReview");

  if (combBalEl) combBalEl.textContent = "—";
  if (totalAccEl) totalAccEl.textContent = "0";
  if (activeAccEl) activeAccEl.textContent = "0";
  if (stmtsMonthEl) stmtsMonthEl.textContent = "0";
  if (needsReviewEl) needsReviewEl.textContent = "0";
}

/**
 * Main Loader: fetches both summary metrics and enriched accounts list from backend.
 */
async function loadBankAccounts() {
  const companyId = getActiveCompany();
  if (!companyId) {
    renderZeroCompanyState();
    return;
  }

  setLoadingState(true);
  try {
    // 1. Fetch summary metrics
    const summary = await apiGet(`/bank-accounts/summary?company_id=${companyId}`);
    renderSummaryMetrics(summary);

    // 2. Fetch enriched accounts list
    const accounts = await apiGet(`/bank-accounts?company_id=${companyId}`);
    bankAccountsCache = accounts || [];

    // Populate currency filter options dynamically
    populateCurrencyFilter(bankAccountsCache);

    // Render table
    filterAccounts();
  } catch (err) {
    console.error("Error loading bank accounts:", err);
    if (err && err.status === 404) {
      renderZeroCompanyState();
    } else if (err && err.status === 403) {
      showErrorMessage("Access denied: You do not have permission to view bank accounts for this company.");
    } else if (err && err.status === 0) {
      showErrorMessage("Unable to connect to server. Please verify your connection.");
    } else {
      showErrorMessage((err && err.message) || "Unable to load bank accounts.");
    }
  } finally {
    setLoadingState(false);
  }
}

/**
 * Render top summary metrics cards.
 */
function renderSummaryMetrics(summary) {
  const combBalEl = document.getElementById("metricCombinedBalance");
  const totalAccEl = document.getElementById("metricTotalAccounts");
  const activeAccEl = document.getElementById("metricActiveAccounts");
  const stmtsMonthEl = document.getElementById("metricStatementsMonth");
  const needsReviewEl = document.getElementById("metricNeedsReview");

  if (combBalEl) combBalEl.textContent = formatMoney(summary.combined_balance);
  if (totalAccEl) totalAccEl.textContent = summary.total_accounts;
  if (activeAccEl) activeAccEl.textContent = `${summary.active_accounts} / ${summary.total_accounts}`;
  if (stmtsMonthEl) stmtsMonthEl.textContent = summary.statements_this_month;
  if (needsReviewEl) needsReviewEl.textContent = summary.needs_review;
}

/**
 * Populate currency filter options dynamically based on active currencies in the accounts.
 */
function populateCurrencyFilter(accounts) {
  const currencySelect = document.getElementById("currency");
  if (!currencySelect) return;

  const currentVal = currencySelect.value;
  const currencies = Array.from(new Set(accounts.map((a) => a.currency).filter(Boolean)));
  if (!currencies.includes("LKR")) currencies.unshift("LKR");

  currencySelect.innerHTML =
    `<option value="">All Currencies</option>` +
    currencies.map((c) => `<option value="${c}" ${currentVal === c ? "selected" : ""}>${c}</option>`).join("");
}

/**
 * Filter bank accounts in memory by Search, Status, and Currency.
 */
function filterAccounts() {
  const searchInput = document.getElementById("search");
  const statusFilter = document.getElementById("status");
  const currencyFilter = document.getElementById("currency");
  const countEl = document.getElementById("count");

  const query = searchInput ? searchInput.value.trim().toLowerCase() : "";
  const statusVal = statusFilter ? statusFilter.value : "";
  const currencyVal = currencyFilter ? currencyFilter.value : "";

  const filtered = bankAccountsCache.filter((acc) => {
    const statusText = acc.is_active ? "Active" : "Inactive";
    const matchesStatus = !statusVal || statusText === statusVal;
    const matchesCurrency = !currencyVal || acc.currency === currencyVal;

    const coaStr = acc.chart_account
      ? `${acc.chart_account.account_code} ${acc.chart_account.account_name}`.toLowerCase()
      : "";
    const searchTarget = `${acc.bank_name} ${acc.account_name} ${acc.account_number} ${acc.masked_account_number} ${coaStr}`.toLowerCase();
    const matchesQuery = !query || searchTarget.includes(query);

    return matchesStatus && matchesCurrency && matchesQuery;
  });

  renderBankAccountsTable(filtered);

  if (countEl) {
    countEl.textContent = `Showing ${filtered.length} of ${bankAccountsCache.length} accounts`;
  }
}

/**
 * Render the main Bank Accounts Table.
 */
function renderBankAccountsTable(accounts) {
  const tbody = document.getElementById("bankAccountsTableBody");
  if (!tbody) return;

  if (!accounts || accounts.length === 0) {
    tbody.innerHTML = `
      <tr>
        <td colspan="9" style="text-align:center;padding:36px;color:var(--muted)">
          <div style="font-size:13px;font-weight:600;color:#0b1c30;margin-bottom:6px">No bank accounts configured</div>
          <div>Add your first bank account to begin importing statements and processing transactions.</div>
          <button class="btn btn-primary primary" type="button" style="margin-top:14px" onclick="openAccountModal()">
            <span class="material-symbols-outlined">add</span>Add Bank Account
          </button>
        </td>
      </tr>
    `;
    return;
  }

  tbody.innerHTML = accounts
    .map((acc) => {
      const statusClass = acc.is_active ? "status" : "status amber";
      const statusText = acc.is_active ? "Active" : "Inactive";
      const coaHtml = acc.chart_account
        ? `<span class="coa"><span class="dot"></span>${acc.chart_account.account_code} – ${acc.chart_account.account_name}</span>`
        : `<span class="sub">Unmapped</span>`;

      const lastStmtHtml = acc.last_statement_period
        ? `<a class="link" href="#/statement-imports?bank_account_id=${acc.id}">${acc.last_statement_period}</a>`
        : `<span class="sub">—</span>`;

      const txnsHtml = acc.transaction_count > 0
        ? `<a class="link" href="#/transactions?bank_account_id=${acc.id}">${acc.transaction_count} Txns</a>`
        : `<span class="sub">0 Txns</span>`;

      return `
        <tr class="account-row" data-id="${acc.id}">
          <td>
            <div class="bankcell">
              <div class="bankicon"><span class="material-symbols-outlined">account_balance</span></div>
              <div>
                <strong>${acc.bank_name}</strong>
                <div class="sub">${acc.account_name}</div>
              </div>
            </div>
          </td>
          <td class="mono">${acc.masked_account_number}</td>
          <td><span class="pill">${acc.currency}</span></td>
          <td class="right">
            <strong class="mono">${formatMoney(acc.current_balance, acc.currency)}</strong>
            <div class="sub">${acc.last_statement_date ? 'Statement: ' + acc.last_statement_date : 'Opening: ' + formatMoney(acc.opening_balance, acc.currency)}</div>
          </td>
          <td>${coaHtml}</td>
          <td>${lastStmtHtml}</td>
          <td class="right">${txnsHtml}</td>
          <td class="center"><span class="${statusClass}"><span class="dot"></span>${statusText}</span></td>
          <td class="right">
            <button class="small" onclick="openAccountDrawer(${acc.id})">View</button>
          </td>
        </tr>
      `;
    })
    .join("");

  // Row click opens drawer as well
  tbody.querySelectorAll(".account-row").forEach((row) => {
    row.addEventListener("click", (e) => {
      if (!e.target.closest("a, button")) {
        const accId = parseInt(row.dataset.id, 10);
        openAccountDrawer(accId);
      }
    });
  });
}

/**
 * Open and populate View Account Drawer using GET /api/v1/bank-accounts/{id}/summary.
 */
async function openAccountDrawer(accountId) {
  currentViewingAccountId = accountId;
  const overlay = document.getElementById("drawerOverlay");

  // Elements
  const dBank = document.getElementById("dBank");
  const dName = document.getElementById("dName");
  const dNumber = document.getElementById("dNumber");
  const dInstitution = document.getElementById("dInstitution");
  const dBranch = document.getElementById("dBranch");
  const dCurrency = document.getElementById("dCurrency");
  const dOpening = document.getElementById("dOpening");
  const dBalance = document.getElementById("dBalance");
  const dCoa = document.getElementById("dCoa");
  const dStmts = document.getElementById("dStmts");
  const dTxns = document.getElementById("dTxns");
  const dAutoClassified = document.getElementById("dAutoClassified");
  const dRequiresReview = document.getElementById("dRequiresReview");
  const dUploadBtn = document.getElementById("dUploadBtn");
  const dDeactivateBtn = document.getElementById("dDeactivateBtn");

  // Immediate UI open with cached basics
  const cached = bankAccountsCache.find((a) => a.id === accountId);
  if (cached) {
    if (dBank) dBank.textContent = cached.bank_name;
    if (dName) dName.textContent = cached.account_name;
    if (dNumber) dNumber.textContent = `Account No: ${cached.masked_account_number}`;
    if (dInstitution) dInstitution.textContent = cached.bank_name;
    if (dBranch) dBranch.textContent = cached.branch_name || "—";
    if (dCurrency) dCurrency.textContent = cached.currency;
    if (dOpening) dOpening.textContent = formatMoney(cached.opening_balance, cached.currency);
    if (dBalance) dBalance.textContent = formatMoney(cached.current_balance, cached.currency);
    if (dCoa) {
      dCoa.textContent = cached.chart_account
        ? `${cached.chart_account.account_code} – ${cached.chart_account.account_name}`
        : "Unmapped";
    }
  }

  if (dUploadBtn) {
    dUploadBtn.href = `upload-statement.html?bank_account_id=${accountId}`;
  }
  if (dDeactivateBtn && cached) {
    dDeactivateBtn.style.display = cached.is_active ? "inline-flex" : "none";
  }

  if (overlay) {
    overlay.classList.add("open");
    document.body.style.overflow = "hidden";
  }

  // Fetch full live detail & statistics
  try {
    const detail = await apiGet(`/bank-accounts/${accountId}/summary`);
    const acc = detail.account;
    const stats = detail.statistics;

    if (dBank) dBank.textContent = acc.bank_name;
    if (dName) dName.textContent = acc.account_name;
    if (dNumber) dNumber.textContent = `Account No: ${acc.masked_account_number}`;
    if (dInstitution) dInstitution.textContent = acc.bank_name;
    if (dBranch) dBranch.textContent = acc.branch_name || "—";
    if (dCurrency) dCurrency.textContent = acc.currency;
    if (dOpening) dOpening.textContent = formatMoney(acc.opening_balance, acc.currency);
    if (dBalance) dBalance.textContent = formatMoney(acc.current_balance, acc.currency);
    if (dCoa) {
      dCoa.textContent = detail.chart_account
        ? `${detail.chart_account.account_code} – ${detail.chart_account.account_name}`
        : "Unmapped";
    }

    if (dStmts) dStmts.textContent = stats.statements_imported;
    if (dTxns) dTxns.textContent = stats.transactions_processed;
    if (dAutoClassified) dAutoClassified.textContent = stats.auto_classified;
    if (dRequiresReview) dRequiresReview.textContent = stats.requires_review;
  } catch (err) {
    console.error("Failed to load account detail statistics:", err);
  }
}

function closeDrawer() {
  const overlay = document.getElementById("drawerOverlay");
  if (overlay) overlay.classList.remove("open");
  document.body.style.overflow = "";
}

/**
 * Open Modal for Adding or Editing an account.
 */
function openAccountModal(editAccount = null) {
  const modal = document.getElementById("modalOverlay");
  const modalTitle = document.getElementById("modalTitle");
  const form = document.getElementById("accountForm");
  const formError = document.getElementById("formErrorMessage");
  const editIdInput = document.getElementById("editAccountId");

  if (formError) formError.style.display = "none";
  if (form) form.reset();

  if (editAccount) {
    if (modalTitle) modalTitle.textContent = "Edit Bank Account";
    if (editIdInput) editIdInput.value = editAccount.id;

    document.getElementById("accountBankName").value = editAccount.bank_name;
    document.getElementById("accountBranchName").value = editAccount.branch_name || "";
    document.getElementById("accountName").value = editAccount.account_name;
    document.getElementById("accountNumber").value = editAccount.account_number;
    document.getElementById("accountCurrency").value = editAccount.currency;
    document.getElementById("accountOpeningBalance").value = editAccount.opening_balance;
    if (editAccount.chart_account) {
      document.getElementById("accountCoa").value = editAccount.chart_account.id;
    }
  } else {
    if (modalTitle) modalTitle.textContent = "Add Bank Account";
    if (editIdInput) editIdInput.value = "";
  }

  if (modal) {
    modal.classList.add("open");
    document.body.style.overflow = "hidden";
  }
}

function closeModal() {
  const modal = document.getElementById("modalOverlay");
  if (modal) modal.classList.remove("open");
  document.body.style.overflow = "";
}

/**
 * Handle form submission for Add or Edit.
 */
async function handleAccountFormSubmit(e) {
  e.preventDefault();

  const formError = document.getElementById("formErrorMessage");
  const submitBtn = document.getElementById("saveAccountBtn");
  const editId = document.getElementById("editAccountId").value;

  const bankName = document.getElementById("accountBankName").value.trim();
  const branchName = document.getElementById("accountBranchName").value.trim();
  const accountName = document.getElementById("accountName").value.trim();
  const accountNumber = document.getElementById("accountNumber").value.trim();
  const currency = document.getElementById("accountCurrency").value;
  const openingBalance = document.getElementById("accountOpeningBalance").value.trim() || "0.00";
  const coaIdVal = document.getElementById("accountCoa").value;

  if (!bankName || !accountName || !accountNumber || !currency) {
    if (formError) {
      formError.textContent = "Please fill in all required fields.";
      formError.style.display = "block";
    }
    return;
  }

  const activeCompanyId = getActiveCompany();
  if (!activeCompanyId) {
    if (formError) {
      formError.textContent = "Please create or select a company before adding bank accounts.";
      formError.style.display = "block";
    }
    return;
  }

  const payload = {
    company_id: activeCompanyId,
    bank_name: bankName,
    branch_name: branchName || null,
    account_name: accountName,
    account_number: accountNumber,
    currency: currency,
    chart_account_id: coaIdVal ? parseInt(coaIdVal, 10) : null,
    opening_balance: openingBalance,
  };

  try {
    if (submitBtn) {
      submitBtn.disabled = true;
      submitBtn.textContent = "Saving...";
    }
    if (formError) formError.style.display = "none";

    if (editId) {
      // Update
      await apiPut(`/bank-accounts/${editId}`, payload);
      showToast("Bank account updated successfully.");
    } else {
      // Create
      await apiPost("/bank-accounts", payload);
      showToast("Bank account added successfully.");
    }

    closeModal();
    await loadBankAccounts();
  } catch (err) {
    console.error("Account save error:", err);
    if (formError) {
      formError.textContent = err.message || "Failed to save bank account.";
      formError.style.display = "block";
    }
  } finally {
    if (submitBtn) {
      submitBtn.disabled = false;
      submitBtn.textContent = "Save Bank Account";
    }
  }
}

/**
 * Deactivation modal management.
 */
let pendingDeactivateId = null;

function openDeactivateModal(accountId) {
  pendingDeactivateId = accountId;
  const modal = document.getElementById("deactivateModalOverlay");
  if (modal) {
    modal.classList.add("open");
    document.body.style.overflow = "hidden";
  }
}

function closeDeactivateModal() {
  pendingDeactivateId = null;
  const modal = document.getElementById("deactivateModalOverlay");
  if (modal) modal.classList.remove("open");
  document.body.style.overflow = "";
}

async function handleDeactivateSubmit() {
  if (!pendingDeactivateId) return;

  const confirmBtn = document.getElementById("confirmDeactivateBtn");
  try {
    if (confirmBtn) {
      confirmBtn.disabled = true;
      confirmBtn.textContent = "Deactivating...";
    }

    await apiPatch(`/bank-accounts/${pendingDeactivateId}/deactivate`);
    showToast("Bank account deactivated.");

    closeDeactivateModal();
    closeDrawer();
    await loadBankAccounts();
  } catch (err) {
    console.error("Deactivate error:", err);
    alert(err.message || "Failed to deactivate account.");
  } finally {
    if (confirmBtn) {
      confirmBtn.disabled = false;
      confirmBtn.textContent = "Deactivate";
    }
  }
}

/**
 * Presentation Helpers
 */
function formatMoney(amount, currency = "LKR") {
  const num = typeof amount === "number" ? amount : parseFloat(amount || 0);
  if (isNaN(num)) return `${currency} 0.00`;
  const formatted = new Intl.NumberFormat("en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(num);
  return `${currency} ${formatted}`;
}

function setLoadingState(isLoading) {
  const tbody = document.getElementById("bankAccountsTableBody");
  if (isLoading && tbody) {
    tbody.innerHTML = `<tr><td colspan="9" style="text-align:center;padding:28px;color:var(--muted)">Loading bank accounts...</td></tr>`;
  }
}

function showErrorMessage(msg) {
  const tbody = document.getElementById("bankAccountsTableBody");
  if (tbody) {
    tbody.innerHTML = `
      <tr>
        <td colspan="9" style="text-align:center;padding:28px;color:var(--red)">
          <div>${msg}</div>
          <button class="btn secondary" style="margin-top:10px" onclick="loadBankAccounts()">Retry</button>
        </td>
      </tr>
    `;
  }
}

function showToast(message) {
  const toast = document.createElement("div");
  toast.textContent = message;
  toast.style.position = "fixed";
  toast.style.bottom = "24px";
  toast.style.right = "24px";
  toast.style.background = "#111827";
  toast.style.color = "#fff";
  toast.style.padding = "10px 18px";
  toast.style.borderRadius = "8px";
  toast.style.fontSize = "12px";
  toast.style.fontWeight = "600";
  toast.style.boxShadow = "0 4px 12px rgba(0,0,0,0.15)";
  toast.style.zIndex = "999";
  document.body.appendChild(toast);

  setTimeout(() => {
    toast.style.transition = "opacity 0.3s";
    toast.style.opacity = "0";
    setTimeout(() => toast.remove(), 300);
  }, 3000);
}

// Export for inline onclick bindings
window.openAccountModal = openAccountModal;
window.openAccountDrawer = openAccountDrawer;
window.loadBankAccounts = loadBankAccounts;

  // --- Original Page Logic End ---

  async function init(params = {}) {
    console.log("[PageController] Initializing bank-accounts with params:", params);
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
    console.log("[PageController] Destroying bank-accounts");
    while (_activeCleanup.length > 0) {
      const cleanup = _activeCleanup.pop();
      try { cleanup(); } catch (e) { console.warn(e); }
    }
  }

  window.PageControllers = window.PageControllers || {};
  window.PageControllers["bank-accounts"] = { init, destroy };

  if (typeof module !== "undefined" && module.exports) {
    module.exports = { init, destroy };
  }
})();
