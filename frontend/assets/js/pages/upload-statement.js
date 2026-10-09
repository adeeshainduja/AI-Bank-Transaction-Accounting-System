/**
 * Page Controller for upload-statement
 * Route: #upload-statement
 */

(function () {
  "use strict";

  let _activeCleanup = [];

  function registerCleanup(fn) {
    if (typeof fn === "function") _activeCleanup.push(fn);
  }

  // --- Original Page Logic Start ---
/**
 * Statement Upload logic for AI Bank Transaction Accounting System.
 * Connects frontend/upload-statement.html to FastAPI endpoints:
 * - GET /companies
 * - GET /bank-accounts?company_id=...
 * - GET /statement-imports?bank_account_id=...
 * - POST /statement-imports/upload
 */

async function initUploadStatement() {
  // Elements
  const companySelect = document.getElementById("companySelect");
  const bankAccountSelect = document.getElementById("bankAccountSelect");
  const coaCodeBadge = document.getElementById("coaCodeBadge");
  const coaLinkText = document.getElementById("coaLinkText");

  const monthSelect = document.getElementById("monthSelect");
  const yearSelect = document.getElementById("yearSelect");
  const periodText = document.getElementById("periodText");
  const periodDays = document.getElementById("periodDays");
  const customRangeBtn = document.getElementById("customRangeBtn");
  const customRange = document.getElementById("customRange");
  const customStart = document.getElementById("customStart");
  const customEnd = document.getElementById("customEnd");

  const fileInput = document.getElementById("fileInput");
  const uploadBox = document.getElementById("uploadBox");
  const filePreview = document.getElementById("filePreview");
  const fileName = document.getElementById("fileName");
  const fileMeta = document.getElementById("fileMeta");
  const fileIcon = document.getElementById("fileIcon");
  const replaceFileBtn = document.getElementById("replaceFileBtn");
  const removeFileBtn = document.getElementById("removeFileBtn");

  const protectedToggle = document.getElementById("protectedToggle");
  const pdfPassword = document.getElementById("pdfPassword");

  const duplicateCheck = document.getElementById("duplicateCheck");
  const balanceCheck = document.getElementById("balanceCheck");
  const classificationCheck = document.getElementById("classificationCheck");

  const messageBox = document.getElementById("messageBox");
  const processBtn = document.getElementById("processBtn");

  // Side Target Account elements
  const sideBank = document.getElementById("sideBank");
  const sideAccount = document.getElementById("sideAccount");
  const sideCurrency = document.getElementById("sideCurrency");
  const sideCoa = document.getElementById("sideCoa");
  const sideBalance = document.getElementById("sideBalance");
  const sideLastUpload = document.getElementById("sideLastUpload");
  const recentBank = document.getElementById("recentBank");
  const recentListContainer = document.querySelector(".recent-list");

  const menuBtn = document.getElementById("menuBtn");

  const maxFileSize = 25 * 1024 * 1024;
  const allowedExtensions = ["pdf", "xlsx", "xls", "csv", "txt"];

  // State
  let currentCompanyAccounts = [];

  function formatMoney(value, currency = "USD") {
    const numeric = Number(value || 0);
    try {
      return new Intl.NumberFormat("en-US", {
        style: "currency",
        currency: currency,
        minimumFractionDigits: 2,
      }).format(numeric);
    } catch {
      return `${currency} ${numeric.toLocaleString(undefined, {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2,
      })}`;
    }
  }

  function showMessage(htmlOrText, type = "info") {
    messageBox.className = `message ${type}`;
    messageBox.innerHTML = htmlOrText;
    messageBox.scrollIntoView({ behavior: "smooth", block: "nearest" });
  }

  function clearMessage() {
    messageBox.className = "message";
    messageBox.innerHTML = "";
  }

  function resetFile() {
    fileInput.value = "";
    filePreview.classList.remove("show");
    clearMessage();
  }

  function setFile(file) {
    clearMessage();
    if (!file) return;

    const ext = file.name.split(".").pop().toLowerCase();
    if (!allowedExtensions.includes(ext)) {
      showMessage("Unsupported file type. Use PDF, XLSX, XLS, CSV, or TXT.", "error");
      resetFile();
      return;
    }

    if (file.size > maxFileSize) {
      showMessage("The selected file is larger than 25 MB.", "error");
      resetFile();
      return;
    }

    fileName.textContent = file.name;
    fileMeta.textContent = `${ext.toUpperCase()} · ${(file.size / 1024).toFixed(1)} KB · Ready for upload`;

    const icon = fileIcon.querySelector(".material-symbols-outlined");
    if (icon) {
      icon.textContent = ext === "pdf" ? "picture_as_pdf" : ext === "csv" ? "table" : "description";
    }

    filePreview.classList.add("show");
  }

  function updatePeriod() {
    if (customRange.classList.contains("show")) {
      if (customStart.value && customEnd.value) {
        const start = new Date(customStart.value + "T00:00:00");
        const end = new Date(customEnd.value + "T00:00:00");
        const diff = Math.floor((end - start) / 86400000) + 1;

        if (diff > 0) {
          periodText.textContent =
            start.toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" }) +
            " – " +
            end.toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" });
          periodDays.textContent = `${diff} days`;
        }
      }
      return;
    }

    const month = Number(monthSelect.value);
    const year = Number(yearSelect.value);
    const start = new Date(year, month, 1);
    const end = new Date(year, month + 1, 0);
    const days = end.getDate();

    periodText.textContent =
      start.toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" }) +
      " – " +
      end.toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" });

    periodDays.textContent = `${days} days`;
  }

  function updateSelectedAccount() {
    const selectedId = Number(bankAccountSelect ? bankAccountSelect.value : 0);
    const account = currentCompanyAccounts.find((a) => a.id === selectedId);

    if (!account) {
      if (coaCodeBadge) coaCodeBadge.textContent = "COA not selected";
      if (coaLinkText) coaLinkText.textContent = "No bank account selected";
      if (sideBank) sideBank.textContent = "—";
      if (sideAccount) sideAccount.textContent = "—";
      if (sideCurrency) sideCurrency.textContent = "—";
      if (sideCoa) sideCoa.textContent = "Not mapped";
      if (sideBalance) sideBalance.textContent = "LKR 0.00";
      if (sideLastUpload) sideLastUpload.textContent = "No previous statement";
      if (recentBank) recentBank.textContent = "—";
      if (recentListContainer) {
        recentListContainer.innerHTML = `
          <div style="font-size:12px;color:var(--muted);padding:8px 0;">
            No statements uploaded yet for this account.
          </div>
        `;
      }
      return;
    }

    const coaName = account.chart_account
      ? `${account.chart_account.account_code} · ${account.chart_account.account_name}`
      : "Not mapped";
    const coaCode = account.chart_account ? account.chart_account.account_code : "Unlinked";

    if (coaCodeBadge) coaCodeBadge.textContent = coaCode;
    if (coaLinkText) coaLinkText.textContent = `Linked to COA: ${coaName}`;

    const last4 = (account.account_number || "").slice(-4) || "••••";
    if (sideBank) sideBank.textContent = account.bank_name;
    if (sideAccount) sideAccount.textContent = `${account.account_name} (•••• ${last4})`;
    if (sideCurrency) sideCurrency.textContent = account.currency;
    if (sideCoa) sideCoa.textContent = coaName;
    if (sideBalance) sideBalance.textContent = formatMoney(account.current_balance || account.opening_balance, account.currency);
    if (recentBank) recentBank.textContent = account.bank_name.replace(" of Ceylon PLC", "").replace(" PLC", "");

    // Load recent cycles for this account
    loadRecentCycles(account.id);
  }

  async function loadRecentCycles(bankAccountId) {
    if (!recentListContainer) return;
    try {
      const imports = await apiGet(`/statement-imports?bank_account_id=${bankAccountId}&limit=4`);
      if (!imports || imports.length === 0) {
        sideLastUpload.textContent = "No previous statements uploaded";
        recentListContainer.innerHTML = `
          <div style="font-size:12px;color:var(--muted);padding:8px 0;">
            No statements uploaded yet for this account.
          </div>
        `;
        return;
      }

      // Update last upload note on target card
      const latest = imports[0];
      const latestDateStr = latest.statement_end_date || latest.uploaded_at.split("T")[0];
      const latestMonthYear = new Date(latestDateStr).toLocaleDateString("en-GB", { month: "short", year: "numeric" });
      sideLastUpload.textContent = `Last upload: ${latestMonthYear} · ${latest.transaction_count} txs · ${latest.import_status}`;

      // Populate recent cycles list
      recentListContainer.innerHTML = imports
        .map((imp) => {
          const d = imp.statement_end_date ? new Date(imp.statement_end_date) : new Date(imp.uploaded_at);
          const title = d.toLocaleDateString("en-GB", { month: "long", year: "numeric" });
          const statusClass = imp.import_status === "RECONCILIATION_ERROR" || imp.import_status === "NEEDS_REVIEW"
            ? "color:var(--amber)"
            : "";
          return `
            <div class="recent-item">
              <div>
                <strong>${title}</strong>
                <span>${imp.transaction_count} Transactions</span>
              </div>
              <div class="recent-status" style="${statusClass}">${imp.import_status}</div>
            </div>
          `;
        })
        .join("");
    } catch (err) {
      console.warn("Could not load recent statement cycles:", err);
    }
  }

  async function loadCompanies(preselectedAccountId) {
    try {
      const companies = await apiGet("/companies");
      companySelect.innerHTML = "";

      if (!companies || companies.length === 0) {
        companySelect.innerHTML = '<option value="">No companies available</option>';
        bankAccountSelect.innerHTML = '<option value="">No bank accounts available</option>';
        currentCompanyAccounts = [];
        updateSelectedAccount();
        showMessage("Create a company and bank account before uploading a statement.", "info");
        if (processBtn) processBtn.disabled = true;
        return;
      }

      const activeCid = (typeof Auth !== "undefined" && typeof Auth.getActiveCompanyId === "function" && Auth.getActiveCompanyId())
        || (window.AppContext && window.AppContext.currentCompanyId)
        || null;

      companies.forEach((comp, idx) => {
        const opt = document.createElement("option");
        opt.value = comp.id;
        opt.textContent = comp.name;
        if (activeCid && Number(comp.id) === Number(activeCid)) {
          opt.selected = true;
        } else if (!activeCid && idx === 0) {
          opt.selected = true;
        }
        companySelect.appendChild(opt);
      });

      // Load bank accounts
      await loadBankAccountsForCompany(companySelect.value, preselectedAccountId);
    } catch (error) {
      showMessage(`Failed to load companies: ${error.message}`, "error");
    }
  }

  async function loadBankAccountsForCompany(companyId, preselectedAccountId) {
    try {
      if (!companyId) {
        bankAccountSelect.innerHTML = '<option value="">No bank accounts available</option>';
        currentCompanyAccounts = [];
        updateSelectedAccount();
        if (processBtn) processBtn.disabled = true;
        return;
      }

      bankAccountSelect.innerHTML = '<option value="">Loading accounts...</option>';
      const accounts = await apiGet(`/bank-accounts?company_id=${companyId}`);
      currentCompanyAccounts = accounts || [];
      bankAccountSelect.innerHTML = "";

      if (currentCompanyAccounts.length === 0) {
        bankAccountSelect.innerHTML = '<option value="">No active bank accounts for this company</option>';
        updateSelectedAccount();
        showMessage("Add a bank account before uploading.", "info");
        if (processBtn) processBtn.disabled = true;
        return;
      }

      if (processBtn) processBtn.disabled = false;
      currentCompanyAccounts.forEach((acc) => {
        const opt = document.createElement("option");
        opt.value = acc.id;
        const last4 = (acc.account_number || "").slice(-4);
        opt.textContent = `${acc.bank_name} — ${acc.account_name} (•••• ${last4}) — ${acc.currency}`;
        bankAccountSelect.appendChild(opt);
      });

      if (preselectedAccountId) {
        const found = currentCompanyAccounts.find((a) => a.id === Number(preselectedAccountId));
        if (found) {
          bankAccountSelect.value = String(found.id);
        }
      }

      updateSelectedAccount();
    } catch (error) {
      showMessage(`Failed to load bank accounts: ${error.message}`, "error");
    }
  }

  // Handle URL Parameter ?bank_account_id=...
  const urlParams = new URLSearchParams(window.location.search);
  const paramAccountId = urlParams.get("bank_account_id");

  // Initial Data Load
  (async function init() {
    if (paramAccountId) {
      try {
        const account = await apiGet(`/bank-accounts/${paramAccountId}`);
        if (account && account.company_id) {
          await loadCompanies();
          companySelect.value = String(account.company_id);
          await loadBankAccountsForCompany(account.company_id, paramAccountId);
          return;
        }
      } catch (e) {
        console.warn("Could not preselect account via query param:", e);
      }
    }
    await loadCompanies();
    updatePeriod();
  })();

  // Event Listeners
  companySelect.addEventListener("change", async () => {
    await loadBankAccountsForCompany(companySelect.value);
  });

  bankAccountSelect.addEventListener("change", updateSelectedAccount);

  uploadBox.addEventListener("click", () => fileInput.click());

  fileInput.addEventListener("change", () => {
    setFile(fileInput.files[0]);
  });

  ["dragenter", "dragover"].forEach((eventName) => {
    uploadBox.addEventListener(eventName, (e) => {
      e.preventDefault();
      uploadBox.classList.add("dragover");
    });
  });

  ["dragleave", "drop"].forEach((eventName) => {
    uploadBox.addEventListener(eventName, (e) => {
      e.preventDefault();
      uploadBox.classList.remove("dragover");
    });
  });

  uploadBox.addEventListener("drop", (e) => {
    const file = e.dataTransfer.files[0];
    if (!file) return;

    const transfer = new DataTransfer();
    transfer.items.add(file);
    fileInput.files = transfer.files;
    setFile(file);
  });

  replaceFileBtn.addEventListener("click", () => fileInput.click());
  removeFileBtn.addEventListener("click", resetFile);

  protectedToggle.addEventListener("change", () => {
    pdfPassword.classList.toggle("show", protectedToggle.checked);
    if (!protectedToggle.checked) pdfPassword.value = "";
  });

  [monthSelect, yearSelect].forEach((ctrl) => {
    ctrl.addEventListener("change", updatePeriod);
  });

  customRangeBtn.addEventListener("click", () => {
    customRange.classList.toggle("show");
    if (customRange.classList.contains("show")) {
      customRangeBtn.textContent = "Use calendar month";
    } else {
      customRangeBtn.innerHTML =
        '<span class="material-symbols-outlined" style="font-size:13px">tune</span> Custom date range';
    }
    updatePeriod();
  });

  [customStart, customEnd].forEach((ctrl) => {
    ctrl.addEventListener("change", updatePeriod);
  });

  // Process / Upload Form Submit
  processBtn.addEventListener("click", async () => {
    clearMessage();

    if (!companySelect.value) {
      showMessage("Select a company before processing the statement.", "error");
      return;
    }

    if (!bankAccountSelect.value) {
      showMessage("Select the target bank account.", "error");
      return;
    }

    if (!fileInput.files.length) {
      showMessage("Choose a bank statement file before processing.", "error");
      return;
    }

    if (protectedToggle.checked && !pdfPassword.value.trim()) {
      showMessage("Enter the statement password or turn off Protected PDF.", "error");
      return;
    }

    const file = fileInput.files[0];
    const formData = new FormData();
    formData.append("company_id", companySelect.value);
    formData.append("bank_account_id", bankAccountSelect.value);
    formData.append("file", file);
    formData.append("check_duplicates", duplicateCheck.checked ? "true" : "false");
    formData.append("validate_running_balance", balanceCheck.checked ? "true" : "false");
    formData.append("start_classification", classificationCheck.checked ? "true" : "false");

    if (protectedToggle.checked && pdfPassword.value.trim()) {
      formData.append("file_password", pdfPassword.value.trim());
    }

    if (customRange.classList.contains("show") && customStart.value && customEnd.value) {
      formData.append("statement_start_date", customStart.value);
      formData.append("statement_end_date", customEnd.value);
    } else {
      const month = Number(monthSelect.value);
      const year = Number(yearSelect.value);
      const startDate = new Date(year, month, 1);
      const endDate = new Date(year, month + 1, 0);
      formData.append("statement_start_date", startDate.toISOString().split("T")[0]);
      formData.append("statement_end_date", endDate.toISOString().split("T")[0]);
    }

    // Processing UI state
    processBtn.disabled = true;
    processBtn.innerHTML =
      '<span class="material-symbols-outlined" style="animation:spin 1s linear infinite">hourglass_top</span><span>Parsing Statement & Extracting Transactions...</span>';

    try {
      const response = await apiUpload("/statement-imports/upload", formData);

      let statusMsg = `<strong>Statement imported successfully!</strong><br>` +
        `• <strong>${response.transaction_count}</strong> raw transactions extracted<br>` +
        `• Total Inflow (Credits): <strong>${formatMoney(response.total_credit)}</strong><br>` +
        `• Total Outflow (Debits): <strong>${formatMoney(response.total_debit)}</strong><br>` +
        `• Possible duplicates flagged: <strong>${response.possible_duplicates_count}</strong><br>` +
        `• Import Status: <span class="badge ${response.reconciliation_passed ? 'badge-success' : 'badge-warning'}">${response.import_status}</span>`;

      if (!response.reconciliation_passed && response.reconciliation_error) {
        statusMsg += `<br><span style="color:var(--amber)">⚠ Note: ${response.reconciliation_error}</span>`;
      }

      if (response.account_number_mismatch) {
        statusMsg += `<br><span style="color:var(--amber)">⚠ Note: The statement account number differs from the ledger account number. Verified flag set for manual inspection.</span>`;
      }

      if (response.duplicate_import_warning) {
        statusMsg += `<br><span style="color:var(--amber)">⚠ <strong>Duplicate Statement Warning:</strong> ${escapeHtml(response.duplicate_import_warning)}</span>`;
      }

      statusMsg += `<div style="margin-top:12px;display:flex;gap:10px;flex-wrap:wrap;">` +
        `<a href="#/statement-imports/${response.import_id}" class="btn primary" style="padding:6px 12px;font-size:12px;border-radius:6px;font-weight:600">View Import Details</a>` +
        `<a href="#/transactions?statement_import_id=${response.import_id}" class="btn" style="background:#fff;border:1px solid var(--border);padding:6px 12px;font-size:12px;border-radius:6px;font-weight:600">Review Transactions</a>` +
        `<a href="#/statement-imports" class="btn" style="background:#fff;border:1px solid var(--border);padding:6px 12px;font-size:12px;border-radius:6px;font-weight:600">All Statement Imports</a>` +
        `</div>`;

      showMessage(statusMsg, response.reconciliation_passed ? "info" : "error");

      // Invalidate & refresh shell review queue badge immediately
      if (window.AppShell && typeof window.AppShell.refreshBadge === "function") {
        window.AppShell.refreshBadge();
      }

      // Reset file input after successful upload
      resetFile();

      // Refresh side targets and cycles
      await loadRecentCycles(Number(bankAccountSelect.value));
    } catch (error) {
      showMessage(`Statement import failed: ${error.message}`, "error");
    } finally {
      processBtn.disabled = false;
      processBtn.innerHTML =
        '<span>Process Statement & Extract Transactions</span><span class="material-symbols-outlined">arrow_forward</span>';
    }
  });

  // Mobile navigation toggles
  if (menuBtn) {
    menuBtn.addEventListener("click", () => {
      document.body.classList.toggle("menu-open");
    });
  }

  document.addEventListener("click", (e) => {
    if (
      window.innerWidth <= 900 &&
      document.body.classList.contains("menu-open") &&
      !document.getElementById("sidebar").contains(e.target) &&
      menuBtn &&
      !menuBtn.contains(e.target)
    ) {
      document.body.classList.remove("menu-open");
    }
  });

  window.addEventListener("keydown", (e) => {
    if (e.key === "Escape") {
      document.body.classList.remove("menu-open");
    }
  });
}

if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", () => { initUploadStatement(); });
}

  // --- Original Page Logic End ---

  async function init(params = {}) {
    console.log("[PageController] Initializing upload-statement with params:", params);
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
    console.log("[PageController] Destroying upload-statement");
    while (_activeCleanup.length > 0) {
      const cleanup = _activeCleanup.pop();
      try { cleanup(); } catch (e) { console.warn(e); }
    }
  }

  window.PageControllers = window.PageControllers || {};
  window.PageControllers["upload-statement"] = { init, destroy };

  if (typeof module !== "undefined" && module.exports) {
    module.exports = { init, destroy };
  }
})();
