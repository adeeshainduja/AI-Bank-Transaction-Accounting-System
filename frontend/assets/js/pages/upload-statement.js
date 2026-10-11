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

  // Step 03: Account Detection Elements
  const detectionStatusBadge = document.getElementById("detectionStatusBadge");
  const detectionInitialState = document.getElementById("detectionInitialState");
  const detectionAnalyzingState = document.getElementById("detectionAnalyzingState");
  const detectionSuccessState = document.getElementById("detectionSuccessState");
  const detectionFailedState = document.getElementById("detectionFailedState");
  const detectionAmbiguousState = document.getElementById("detectionAmbiguousState");
  const manualAccountWrapper = document.getElementById("manualAccountWrapper");

  const detectedBankName = document.getElementById("detectedBankName");
  const detectedAccountName = document.getElementById("detectedAccountName");
  const detectedMaskedNumber = document.getElementById("detectedMaskedNumber");
  const detectedMeta = document.getElementById("detectedMeta");
  const confirmDetectedBtn = document.getElementById("confirmDetectedBtn");
  const confirmBtnLabel = document.getElementById("confirmBtnLabel");
  const changeDetectedBtn = document.getElementById("changeDetectedBtn");
  const toggleManualAccountBtn = document.getElementById("toggleManualAccountBtn");

  const accountMismatchWarning = document.getElementById("accountMismatchWarning");
  const confirmMismatchCheck = document.getElementById("confirmMismatchCheck");

  // Side Target Account elements
  const sideBank = document.getElementById("sideBank");
  const sideAccount = document.getElementById("sideAccount");
  const sideCurrency = document.getElementById("sideCurrency");
  const sideCoa = document.getElementById("sideCoa");
  const sideBalance = document.getElementById("sideBalance");
  const sideLastUpload = document.getElementById("sideLastUpload");
  const sideTargetStatus = document.getElementById("sideTargetStatus");
  const recentBank = document.getElementById("recentBank");
  const recentListContainer = document.querySelector(".recent-list");

  const menuBtn = document.getElementById("menuBtn");

  const maxFileSize = 25 * 1024 * 1024;
  const allowedExtensions = ["pdf", "xlsx", "xls", "csv", "txt", "jpg", "jpeg", "png", "json"];

  // State
  let currentCompanyAccounts = [];
  let detectedAccountInfo = null; // Stored result from /detect-account
  let accountSelectionMode = "none"; // 'auto' | 'manual' | 'none'
  let isAccountConfirmed = false;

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

  function setDetectionPanels({ initial = false, analyzing = false, success = false, failed = false, ambiguous = false }) {
    if (detectionInitialState) detectionInitialState.style.display = initial ? "block" : "none";
    if (detectionAnalyzingState) detectionAnalyzingState.style.display = analyzing ? "block" : "none";
    if (detectionSuccessState) detectionSuccessState.style.display = success ? "block" : "none";
    if (detectionFailedState) detectionFailedState.style.display = failed ? "block" : "none";
    if (detectionAmbiguousState) detectionAmbiguousState.style.display = ambiguous ? "block" : "none";
  }

  function resetDetectionState() {
    detectedAccountInfo = null;
    accountSelectionMode = "none";
    isAccountConfirmed = false;
    setDetectionPanels({ initial: true });
    if (manualAccountWrapper) manualAccountWrapper.style.display = "none";
    if (accountMismatchWarning) accountMismatchWarning.classList.remove("show");
    if (confirmMismatchCheck) confirmMismatchCheck.checked = false;
    if (detectionStatusBadge) {
      detectionStatusBadge.textContent = "Auto-Detect";
      detectionStatusBadge.className = "section-code";
    }
    if (confirmBtnLabel) confirmBtnLabel.textContent = "Confirm Account";
    if (sideTargetStatus) {
      sideTargetStatus.innerHTML = '<span class="dot"></span>Pending Upload';
      sideTargetStatus.style.background = "#ecfdf3";
      sideTargetStatus.style.color = "#067647";
      sideTargetStatus.style.borderColor = "#abefc6";
    }
  }

  function resetFile() {
    fileInput.value = "";
    filePreview.classList.remove("show");
    clearMessage();
    resetDetectionState();
  }

  async function triggerAccountDetection(file) {
    if (!file || !companySelect.value) return;

    setDetectionPanels({ analyzing: true });
    if (detectionStatusBadge) {
      detectionStatusBadge.textContent = "Analyzing...";
      detectionStatusBadge.className = "section-code";
    }

    const formData = new FormData();
    formData.append("company_id", companySelect.value);
    formData.append("file", file);
    if (protectedToggle.checked && pdfPassword.value.trim()) {
      formData.append("file_password", pdfPassword.value.trim());
    }

    try {
      const result = await apiUpload("/statement-imports/detect-account", formData);
      detectedAccountInfo = result;

      if (result.matched && result.matched_account_id) {
        // High confidence or single unique medium match
        accountSelectionMode = "auto";
        isAccountConfirmed = true;

        if (detectedBankName) detectedBankName.textContent = result.matched_account_name || "Bank Account";
        if (detectedAccountName) {
          detectedAccountName.innerHTML = `${escapeHtml(result.matched_account_type || "")} · <span id="detectedMaskedNumber">${escapeHtml(result.masked_account_number || "••••")}</span>`;
        }
        if (detectedMeta) {
          const rawNumDisplay = result.statement_account_number ? `Raw statement ref: ${escapeHtml(result.statement_account_number)} · ` : "";
          detectedMeta.textContent = `${rawNumDisplay}Confidence: ${result.match_confidence || "HIGH"} · Currency: ${result.matched_currency || "LKR"}`;
        }
        if (confirmBtnLabel) confirmBtnLabel.textContent = "✓ Confirmed";

        setDetectionPanels({ success: true });
        if (manualAccountWrapper) manualAccountWrapper.style.display = "none";
        if (detectionStatusBadge) {
          detectionStatusBadge.textContent = "✓ Matched";
          detectionStatusBadge.className = "section-code";
        }

        // Sync bankAccountSelect
        if (bankAccountSelect) {
          bankAccountSelect.value = String(result.matched_account_id);
          updateSelectedAccount();
        }

        if (sideTargetStatus) {
          sideTargetStatus.innerHTML = '<span class="dot"></span>✓ Matched Automatically';
          sideTargetStatus.style.background = "#ecfdf3";
          sideTargetStatus.style.color = "#067647";
          sideTargetStatus.style.borderColor = "#abefc6";
        }
      } else if (result.match_confidence === "AMBIGUOUS" || (result.candidate_accounts && result.candidate_accounts.length > 1)) {
        // Ambiguous match (Requirement 9)
        accountSelectionMode = "manual";
        isAccountConfirmed = false;
        setDetectionPanels({ ambiguous: true });
        if (manualAccountWrapper) manualAccountWrapper.style.display = "block";
        if (detectionStatusBadge) {
          detectionStatusBadge.textContent = "Multiple Matches";
          detectionStatusBadge.className = "section-code";
        }
        checkAccountMismatch();
      } else {
        // Not found / unknown (Requirement 7)
        accountSelectionMode = "manual";
        isAccountConfirmed = false;
        setDetectionPanels({ failed: true });
        if (manualAccountWrapper) manualAccountWrapper.style.display = "block";
        if (detectionStatusBadge) {
          detectionStatusBadge.textContent = "Manual Required";
          detectionStatusBadge.className = "section-code";
        }
        checkAccountMismatch();
      }
    } catch (err) {
      console.warn("Account detection request failed, falling back to manual:", err);
      accountSelectionMode = "manual";
      isAccountConfirmed = false;
      setDetectionPanels({ failed: true });
      if (manualAccountWrapper) manualAccountWrapper.style.display = "block";
      if (detectionStatusBadge) {
        detectionStatusBadge.textContent = "Manual Selection";
        detectionStatusBadge.className = "section-code";
      }
    }
  }

  function checkAccountMismatch() {
    if (!accountMismatchWarning) return;
    if (!detectedAccountInfo || !detectedAccountInfo.statement_account_number) {
      accountMismatchWarning.classList.remove("show");
      if (confirmMismatchCheck) confirmMismatchCheck.checked = false;
      return;
    }

    const selectedId = Number(bankAccountSelect ? bankAccountSelect.value : 0);
    const selectedAcc = currentCompanyAccounts.find((a) => a.id === selectedId);

    if (!selectedAcc || !selectedAcc.account_number) {
      accountMismatchWarning.classList.remove("show");
      return;
    }

    const normStmt = (detectedAccountInfo.statement_account_number || "").replace(/[\s\-_/.]+/g, "").toUpperCase();
    const normAcc = (selectedAcc.account_number || "").replace(/[\s\-_/.]+/g, "").toUpperCase();

    // Check match by exact, or suffix if length >= 4
    let isMismatch = false;
    if (normStmt && normAcc) {
      if (normStmt === normAcc) {
        isMismatch = false;
      } else if (normStmt.length >= 4 && normAcc.endsWith(normStmt)) {
        isMismatch = false;
      } else if (normAcc.length >= 4 && normStmt.endsWith(normAcc)) {
        isMismatch = false;
      } else {
        isMismatch = true;
      }
    }

    if (isMismatch) {
      accountMismatchWarning.classList.add("show");
    } else {
      accountMismatchWarning.classList.remove("show");
      if (confirmMismatchCheck) confirmMismatchCheck.checked = false;
    }
  }

  function setFile(file) {
    clearMessage();
    if (!file) return;

    const ext = file.name.split(".").pop().toLowerCase();
    if (!allowedExtensions.includes(ext)) {
      showMessage("Unsupported file type. Use PDF, XLSX, XLS, CSV, TXT, JPG, JPEG, PNG, or JSON.", "error");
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
      if (ext === "pdf") {
        icon.textContent = "picture_as_pdf";
      } else if (ext === "csv" || ext === "xlsx" || ext === "xls") {
        icon.textContent = "table_chart";
      } else if (["jpg", "jpeg", "png"].includes(ext)) {
        icon.textContent = "image";
      } else if (ext === "json") {
        icon.textContent = "data_object";
      } else {
        icon.textContent = "description";
      }
    }

    filePreview.classList.add("show");

    // Initiate automatic bank account detection
    triggerAccountDetection(file);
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
      const activeCid = (typeof Auth !== "undefined" && typeof Auth.getActiveCompanyId === "function" && Auth.getActiveCompanyId())
        || (window.AppContext && window.AppContext.currentCompanyId)
        || null;
      if (!activeCid) return;

      const imports = await apiGet(`/statement-imports?company_id=${activeCid}&bank_account_id=${bankAccountId}&limit=4`);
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
      const activeCid = (typeof Auth !== "undefined" && typeof Auth.getActiveCompanyId === "function" && Auth.getActiveCompanyId())
        || (window.AppContext && window.AppContext.currentCompanyId)
        || null;

      if (!activeCid) {
        companySelect.innerHTML = '<option value="">No company selected</option>';
        companySelect.disabled = true;
        bankAccountSelect.innerHTML = '<option value="">No bank accounts available</option>';
        bankAccountSelect.disabled = true;
        currentCompanyAccounts = [];
        updateSelectedAccount();
        showMessage("Select a company workspace before uploading a statement.", "info");
        if (processBtn) processBtn.disabled = true;
        return;
      }

      const companies = await apiGet("/companies");
      companySelect.innerHTML = "";

      if (!companies || companies.length === 0) {
        companySelect.innerHTML = '<option value="">No companies available</option>';
        companySelect.disabled = true;
        bankAccountSelect.innerHTML = '<option value="">No bank accounts available</option>';
        bankAccountSelect.disabled = true;
        currentCompanyAccounts = [];
        updateSelectedAccount();
        showMessage("Create a company and bank account before uploading a statement.", "info");
        if (processBtn) processBtn.disabled = true;
        return;
      }

      const activeComp = (companies || []).find(c => Number(c.id) === Number(activeCid));
      if (!activeComp) {
        companySelect.innerHTML = '<option value="">Active company not found</option>';
        companySelect.disabled = true;
        bankAccountSelect.innerHTML = '<option value="">No bank accounts available</option>';
        bankAccountSelect.disabled = true;
        currentCompanyAccounts = [];
        updateSelectedAccount();
        showMessage("Selected company workspace not found. Please re-select workspace.", "error");
        if (processBtn) processBtn.disabled = true;
        return;
      }

      const opt = document.createElement("option");
      opt.value = activeComp.id;
      opt.textContent = activeComp.name;
      opt.selected = true;
      companySelect.appendChild(opt);
      companySelect.disabled = true;

      // Load bank accounts
      await loadBankAccountsForCompany(activeComp.id, preselectedAccountId);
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
    resetDetectionState();
    await loadBankAccountsForCompany(companySelect.value);
  });

  bankAccountSelect.addEventListener("change", () => {
    updateSelectedAccount();
    if (accountSelectionMode !== "auto") {
      accountSelectionMode = "manual";
      if (sideTargetStatus && bankAccountSelect.value) {
        sideTargetStatus.innerHTML = '<span class="dot"></span>Manually Selected';
        sideTargetStatus.style.background = "#eff6ff";
        sideTargetStatus.style.color = "#1d4ed8";
        sideTargetStatus.style.borderColor = "#bfdbfe";
      }
    }
    checkAccountMismatch();
  });

  if (toggleManualAccountBtn) {
    toggleManualAccountBtn.addEventListener("click", () => {
      accountSelectionMode = "manual";
      if (manualAccountWrapper) manualAccountWrapper.style.display = "block";
      if (detectionInitialState) detectionInitialState.style.display = "none";
      if (detectionStatusBadge) detectionStatusBadge.textContent = "Manual Selection";
      if (sideTargetStatus && bankAccountSelect.value) {
        sideTargetStatus.innerHTML = '<span class="dot"></span>Manually Selected';
        sideTargetStatus.style.background = "#eff6ff";
        sideTargetStatus.style.color = "#1d4ed8";
        sideTargetStatus.style.borderColor = "#bfdbfe";
      }
    });
  }

  if (changeDetectedBtn) {
    changeDetectedBtn.addEventListener("click", () => {
      accountSelectionMode = "manual";
      if (manualAccountWrapper) manualAccountWrapper.style.display = "block";
      checkAccountMismatch();
      if (detectionStatusBadge) detectionStatusBadge.textContent = "Manual Override";
      if (sideTargetStatus && bankAccountSelect.value) {
        sideTargetStatus.innerHTML = '<span class="dot"></span>Manual Override';
        sideTargetStatus.style.background = "#eff6ff";
        sideTargetStatus.style.color = "#1d4ed8";
        sideTargetStatus.style.borderColor = "#bfdbfe";
      }
    });
  }

  if (confirmDetectedBtn) {
    confirmDetectedBtn.addEventListener("click", () => {
      isAccountConfirmed = true;
      if (confirmBtnLabel) confirmBtnLabel.textContent = "✓ Confirmed";
      if (sideTargetStatus) {
        sideTargetStatus.innerHTML = '<span class="dot"></span>✓ Confirmed';
        sideTargetStatus.style.background = "#ecfdf3";
        sideTargetStatus.style.color = "#067647";
        sideTargetStatus.style.borderColor = "#abefc6";
      }
    });
  }

  if (confirmMismatchCheck) {
    confirmMismatchCheck.addEventListener("change", () => {
      clearMessage();
    });
  }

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

  function escapeHtml(str) {
    if (str === null || str === undefined) return "";
    return String(str)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#039;");
  }

  // Duplicate modal elements
  const duplicateModal = document.getElementById("duplicateModal");
  const duplicateModalTitle = document.getElementById("duplicateModalTitle");
  const duplicateModalBadge = document.getElementById("duplicateModalBadge");
  const duplicateModalIcon = document.getElementById("duplicateModalIcon");
  const duplicateModalMessage = document.getElementById("duplicateModalMessage");
  const duplicateModalDetails = document.getElementById("duplicateModalDetails");
  const duplicateModalSubtext = document.getElementById("duplicateModalSubtext");
  const duplicateModalFoot = document.getElementById("duplicateModalFoot");
  const closeDuplicateModalBtn = document.getElementById("closeDuplicateModalBtn");

  function closeDuplicateModal() {
    const modal = document.getElementById("duplicateModal") || duplicateModal;
    if (modal) {
      modal.classList.remove("show");
      modal.style.display = "none";
    }
  }

  if (closeDuplicateModalBtn) {
    closeDuplicateModalBtn.addEventListener("click", () => {
      closeDuplicateModal();
      resetFile();
    });
  }

  if (duplicateModal) {
    duplicateModal.addEventListener("click", (e) => {
      if (e.target === duplicateModal) {
        closeDuplicateModal();
        resetFile();
      }
    });
  }

  function showDuplicateModal({ title, icon, iconType, message, details, subtext, buttons }) {
    const modal = document.getElementById("duplicateModal") || duplicateModal;
    if (!modal) {
      console.warn("[UploadStatement] Duplicate modal element not found in DOM");
      return;
    }

    const titleEl = document.getElementById("duplicateModalTitle") || duplicateModalTitle;
    const badgeEl = document.getElementById("duplicateModalBadge") || duplicateModalBadge;
    const iconEl = document.getElementById("duplicateModalIcon") || duplicateModalIcon;
    const msgEl = document.getElementById("duplicateModalMessage") || duplicateModalMessage;
    const detailsEl = document.getElementById("duplicateModalDetails") || duplicateModalDetails;
    const subtextEl = document.getElementById("duplicateModalSubtext") || duplicateModalSubtext;
    const footEl = document.getElementById("duplicateModalFoot") || duplicateModalFoot;

    if (titleEl) titleEl.textContent = title;
    if (iconEl) iconEl.textContent = icon || "warning";
    if (badgeEl) badgeEl.className = `modal-icon-badge ${iconType || "warning"}`;
    if (msgEl) msgEl.textContent = message;

    if (detailsEl) {
      detailsEl.innerHTML = (details || [])
        .map(
          (d) => `
          <div class="modal-detail-item">
            <span class="modal-detail-label">${escapeHtml(d.label)}</span>
            <span class="modal-detail-val">${escapeHtml(String(d.value != null ? d.value : "—"))}</span>
          </div>
        `
        )
        .join("");
    }

    if (subtextEl) {
      subtextEl.textContent = subtext || "";
    }

    if (footEl) {
      footEl.innerHTML = "";
      (buttons || []).forEach((btnConfig) => {
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = btnConfig.className || "btn";
        btn.textContent = btnConfig.text;
        if (btnConfig.style) btn.style.cssText = btnConfig.style;
        btn.addEventListener("click", btnConfig.onClick);
        footEl.appendChild(btn);
      });
    }

    modal.classList.add("show");
    modal.style.display = "flex";
  }

  function handleCase1ExactDuplicate(response) {
    const existingId = response.existing_import_id || response.import_id;
    const existingBatch = response.existing_batch || (existingId ? `#${existingId}` : "—");
    const existingPeriod = response.existing_period || (periodText ? periodText.textContent : "—");
    const existingCount = response.existing_tx_count != null ? response.existing_tx_count : (response.transaction_count != null ? response.transaction_count : "—");
    const existingUploadedAt = response.existing_uploaded_at || "Previously imported";

    showDuplicateModal({
      title: "Duplicate Statement Detected",
      icon: "warning",
      iconType: "error",
      message: "This bank statement has already been imported.",
      details: [
        { label: "Existing Batch", value: existingBatch },
        { label: "Statement Period", value: existingPeriod },
        { label: "Transaction Count", value: existingCount },
        { label: "Uploaded At", value: existingUploadedAt },
      ],
      subtext: "No new data will be imported.",
      buttons: [
        {
          text: "View Existing Import",
          className: "btn primary",
          onClick: () => {
            closeDuplicateModal();
            window.location.hash = `#/statement-imports/${existingId}`;
          },
        },
        {
          text: "Cancel",
          className: "btn",
          onClick: () => {
            closeDuplicateModal();
            resetFile();
          },
        },
      ],
    });

    const bannerMsg = `<strong>Duplicate Statement Detected</strong><br>` +
      `This bank statement has already been imported (${existingBatch}). No new data will be imported.<br>` +
      (existingId ? `<div style="margin-top:10px;"><a href="#/statement-imports/${existingId}" class="btn primary" style="padding:6px 12px;font-size:12px;border-radius:6px;font-weight:600">View Existing Import</a></div>` : "");
    showMessage(bannerMsg, "error");
    // Note: Do NOT call resetFile() here, as it calls clearMessage() which immediately wipes the banner!
    // resetFile() will be executed when the user clicks 'Cancel' or dismisses the duplicate modal.
  }

  function handleCase2Overlapping(response) {
    const totalCount = response.transaction_count || 0;
    const alreadyImported = response.already_imported_count != null ? response.already_imported_count : response.possible_duplicates_count;
    const newCount = response.new_transactions_count != null ? response.new_transactions_count : (totalCount - (response.possible_duplicates_count || 0));
    const duplicatesCount = response.possible_duplicates_count || alreadyImported;
    const targetImportId = response.import_id;

    showDuplicateModal({
      title: "Overlapping Transactions Detected",
      icon: "warning",
      iconType: "warning",
      message: "This statement contains some transactions that were already imported.",
      details: [
        { label: "Total Transactions", value: totalCount },
        { label: "Already Imported", value: alreadyImported },
        { label: "New Transactions", value: newCount },
        { label: "Possible Duplicates", value: duplicatesCount },
      ],
      subtext: "Only new transactions will be added. Existing transactions will not be duplicated.",
      buttons: [
        {
          text: "Continue Import",
          className: "btn primary",
          onClick: () => {
            closeDuplicateModal();
            renderUploadSuccess(response);
          },
        },
        {
          text: "Review Duplicates",
          className: "btn",
          onClick: () => {
            closeDuplicateModal();
            window.location.hash = `#/transactions?statement_import_id=${targetImportId}&chip=duplicates`;
          },
        },
        {
          text: "Cancel",
          className: "btn",
          onClick: () => {
            closeDuplicateModal();
            resetFile();
            clearMessage();
          },
        },
      ],
    });
  }

  function handleCase3PossibleDuplicates(response) {
    const totalCount = response.transaction_count || 0;
    const duplicatesCount = response.possible_duplicates_count || 0;
    const newCount = response.new_transactions_count != null ? response.new_transactions_count : (totalCount - duplicatesCount);
    const targetImportId = response.import_id;

    showDuplicateModal({
      title: "Possible Duplicate Transactions Found",
      icon: "warning",
      iconType: "warning",
      message: "We found transactions that may already exist.",
      details: [
        { label: "Possible Duplicates", value: duplicatesCount },
        { label: "New Transactions", value: newCount },
      ],
      subtext: "Please review the possible duplicates before confirming the import.",
      buttons: [
        {
          text: "Review Transactions",
          className: "btn primary",
          onClick: () => {
            closeDuplicateModal();
            window.location.hash = `#/transactions?statement_import_id=${targetImportId}&chip=duplicates`;
          },
        },
        {
          text: "Continue with New Transactions Only",
          className: "btn",
          onClick: () => {
            closeDuplicateModal();
            renderUploadSuccess(response);
          },
        },
        {
          text: "Cancel",
          className: "btn",
          onClick: () => {
            closeDuplicateModal();
            resetFile();
            clearMessage();
          },
        },
      ],
    });
  }

  function renderUploadSuccess(response) {
    let statusMsg = `<strong>Statement imported successfully!</strong><br>` +
      `• <strong>${response.transaction_count}</strong> raw transactions extracted<br>` +
      `• Total Inflow (Credits): <strong>${formatMoney(response.total_credit)}</strong><br>` +
      `• Total Outflow (Debits): <strong>${formatMoney(response.total_debit)}</strong><br>` +
      `• Possible duplicates flagged: <strong>${response.possible_duplicates_count}</strong><br>` +
      `• Import Status: <span class="badge ${response.reconciliation_passed ? 'badge-success' : 'badge-warning'}">${response.import_status}</span>`;

    if (!response.reconciliation_passed && response.reconciliation_error) {
      statusMsg += `<br><span style="color:var(--amber)">⚠ Note: ${escapeHtml(response.reconciliation_error)}</span>`;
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
    loadRecentCycles(Number(bankAccountSelect.value));
  }

  // Process / Upload Form Submit
  processBtn.addEventListener("click", async () => {
    clearMessage();

    if (!companySelect.value) {
      showMessage("Select a company before processing the statement.", "error");
      return;
    }

    if (!bankAccountSelect.value) {
      showMessage("Target bank account must be resolved before processing. Please select or confirm an account.", "error");
      if (manualAccountWrapper) manualAccountWrapper.style.display = "block";
      return;
    }

    if (!fileInput.files.length) {
      showMessage("Choose a bank statement file before processing.", "error");
      return;
    }

    // Account mismatch confirmation check (Requirement 10)
    if (accountMismatchWarning && accountMismatchWarning.classList.contains("show")) {
      if (!confirmMismatchCheck || !confirmMismatchCheck.checked) {
        showMessage("Detected bank account does not match the selected account. Please check 'Confirm manual override' to proceed.", "error");
        accountMismatchWarning.scrollIntoView({ behavior: "smooth", block: "nearest" });
        return;
      }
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

    if (confirmMismatchCheck && confirmMismatchCheck.checked) {
      formData.append("confirm_mismatch", "true");
    }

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
      const rawResponse = await apiUpload("/statement-imports/upload", formData);
      const response = (rawResponse && rawResponse.data && typeof rawResponse.data === "object" && !Array.isArray(rawResponse.data))
        ? rawResponse.data
        : rawResponse;

      // Duplicate Detection User Confirmation Flows (Exact duplicate check MUST run FIRST)
      const isExactDuplicate = Boolean(
        response && (
          response.is_exact_duplicate === true ||
          response.duplicate_case === "EXACT_DUPLICATE" ||
          (response.possible_duplicates_count > 0 && response.possible_duplicates_count === response.transaction_count && response.existing_import_id) ||
          (response.already_imported_count > 0 && response.already_imported_count === response.transaction_count && response.existing_import_id)
        )
      );

      if (isExactDuplicate) {
        handleCase1ExactDuplicate(response);
        return;
      }

      if (response && response.duplicate_case === "OVERLAPPING") {
        handleCase2Overlapping(response);
        return;
      }

      if (response && (response.duplicate_case === "POSSIBLE_DUPLICATES" || (response.possible_duplicates_count > 0 && !response.is_exact_duplicate))) {
        handleCase3PossibleDuplicates(response);
        return;
      }

      // Normal upload completion without duplicate issues
      renderUploadSuccess(response);
    } catch (error) {
      // Check if error represents duplicate statement detection (HTTP 409 Conflict or duplicate payload)
      const errData = error.data || (typeof error.details === "object" ? error.details : {}) || {};
      const isExactDupError = Boolean(
        error.status === 409 ||
        errData.is_exact_duplicate === true ||
        errData.duplicate_case === "EXACT_DUPLICATE" ||
        (error.message && (
          error.message.toLowerCase().includes("already been imported") ||
          error.message.toLowerCase().includes("duplicate statement") ||
          error.message.toLowerCase().includes("has already been imported")
        ))
      );

      if (isExactDupError) {
        handleCase1ExactDuplicate({
          existing_import_id: errData.existing_import_id || errData.import_id,
          existing_batch: errData.existing_batch || (errData.existing_import_id ? `#${errData.existing_import_id}` : undefined),
          existing_period: errData.existing_period,
          existing_tx_count: errData.existing_tx_count || errData.transaction_count,
          existing_uploaded_at: errData.existing_uploaded_at,
          message: error.message || "This bank statement has already been imported.",
          transaction_count: errData.transaction_count,
        });
        return;
      }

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

  // --- Original Page Logic End ---

  async function init(params = {}) {
    console.log("[PageController] Initializing upload-statement with params:", params);
    if (params && params.id) {
      window._currentRouteParamId = params.id;
    }

    if (typeof initUploadStatement === "function") {
      await initUploadStatement(params);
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
