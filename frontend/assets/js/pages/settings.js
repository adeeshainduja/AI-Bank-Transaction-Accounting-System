/**
 * Page Controller for settings
 * Route: #settings
 */

(function () {
  "use strict";

  let _activeCleanup = [];

  function registerCleanup(fn) {
    if (typeof fn === "function") _activeCleanup.push(fn);
  }

  // --- Original Page Logic Start ---
document.addEventListener("DOMContentLoaded", function () {
      // -------------------------------------------------------------
      // 1. Data Store for Multi-Company Settings
      // -------------------------------------------------------------
      function createCompanySettings(company) {
        if (!company) return null;
        const fyStartDay = company.financial_year_start_day ? String(company.financial_year_start_day).padStart(2, '0') : "01";
        const fyStartMonth = company.financial_year_start_month ? String(company.financial_year_start_month).padStart(2, '0') : "01";
        const fyStart = `${fyStartDay}/${fyStartMonth}`;
        let fyEnd = "31/12";
        if (fyStartMonth === "04" && fyStartDay === "01") fyEnd = "31/03";
        else if (fyStartMonth === "07" && fyStartDay === "01") fyEnd = "30/06";
        else if (fyStartMonth === "10" && fyStartDay === "01") fyEnd = "30/09";

        return {
          name: company.name || "",
          currency: company.base_currency || "",
          timezone: company.timezone || "",
          dateFormat: "DD/MM/YYYY",
          numberFormat: "1,234,567.89",
          language: "en",
          fyStart: fyStart,
          fyEnd: fyEnd,
          companyDetailId: String(company.id || ""),
          bankMapping: "",
          directMapping: true,
          requireAccountMapping: true,
          requireContactMapping: false,
          highThreshold: 90,
          medThreshold: 70,
          medAction: "review",
          autoClassifyHigh: true,
          aiFallback: true,
          learnFromConfirmed: true,
          allowRuleCreation: true,
          autoCreateRule: false,
          maxFileSize: "25",
          autoParse: true,
          autoStartCls: true,
          validateDateRange: true,
          validateBankAcc: true,
          openingBalMethod: "printed",
          dupDetection: true,
          dupFpAccount: true,
          dupFpDate: true,
          dupFpAmount: true,
          dupFpDesc: true,
          dupFpRef: true,
          dupFpRunning: true,
          dupAction: "review",
          dupWarnOverlap: true,
          recEnable: true,
          recRunning: true,
          recTolerance: "0.01",
          recOnError: "review",
          revTrigs: {
            medium: true, low: true, unknownMerchant: true, noCoa: true,
            ambiguousLoan: true, cashDeposit: true, internalTransfer: true,
            duplicate: true, mixed: true
          },
          revPrio: { lowConf: "HIGH", dup: "HIGH", unknownMerchant: "MEDIUM", medConf: "MEDIUM" },
          revExplicitConfirm: true,
          revAllowSkip: true,
          revShowCreateRule: true,
          notifQueueLimit: 50,
          notifRecipient: "finance",
          retPolicy: "keep"
        };
      }

      // In-memory working copies per company
      const companyStore = {};
      let currentCompanyKey = null;
      let isDirty = false;

      // -------------------------------------------------------------
      // 2. Navigation & Hash Routing
      // -------------------------------------------------------------
      const navItems = document.querySelectorAll(".settings-nav-item");
      const sections = document.querySelectorAll(".settings-section");

      function activateSection(sectionId) {
        navItems.forEach(item => {
          if (item.dataset.section === sectionId) {
            item.classList.add("active");
          } else {
            item.classList.remove("active");
          }
        });

        sections.forEach(sec => {
          if (sec.id === `sec-${sectionId}`) {
            sec.classList.add("active");
          } else {
            sec.classList.remove("active");
          }
        });
      }

      navItems.forEach(item => {
        item.addEventListener("click", () => {
          activateSection(item.dataset.section);
        });
      });

      activateSection("general");

      // -------------------------------------------------------------
      // 3. Populate Form from Store
      // -------------------------------------------------------------
      function renderNoCompanyState() {
        const noCompBanner = document.getElementById("noCompanyBanner");
        if (noCompBanner) noCompBanner.style.display = "flex";

        const genCompanyDisplay = document.getElementById("genCompanyDisplay");
        if (genCompanyDisplay) genCompanyDisplay.textContent = "No company configured";

        const manageLink = document.getElementById("manageCompanyLink");
        if (manageLink) manageLink.href = "#/companies";

        const genName = document.getElementById("genCompanyName");
        if (genName) { genName.value = ""; genName.placeholder = "No company configured"; genName.disabled = true; }

        const genCurr = document.getElementById("genBaseCurrency");
        if (genCurr) { genCurr.value = ""; genCurr.disabled = true; }

        const genTz = document.getElementById("genTimezone");
        if (genTz) { genTz.value = ""; genTz.disabled = true; }

        const genFyStart = document.getElementById("genFyStart");
        if (genFyStart) { genFyStart.value = ""; genFyStart.placeholder = "—"; genFyStart.disabled = true; }

        const genFyEnd = document.getElementById("genFyEnd");
        if (genFyEnd) { genFyEnd.value = ""; genFyEnd.placeholder = "—"; genFyEnd.disabled = true; }

        // Disable company-specific section controls
        const companySelectors = "#sec-accounting input, #sec-accounting select, #sec-classification input, #sec-classification select, #sec-statement input, #sec-statement select, #sec-duplicate input, #sec-duplicate select, #sec-reconciliation input, #sec-reconciliation select, #sec-review input, #sec-review select";
        document.querySelectorAll(companySelectors).forEach(el => { el.disabled = true; });
      }

      function loadCompanySettings(compKey) {
        const data = compKey ? companyStore[compKey] : null;
        if (!data) {
          renderNoCompanyState();
          return;
        }

        const noCompBanner = document.getElementById("noCompanyBanner");
        if (noCompBanner) noCompBanner.style.display = "none";

        // Re-enable company inputs
        const companySelectors = "#sec-accounting input, #sec-accounting select, #sec-classification input, #sec-classification select, #sec-statement input, #sec-statement select, #sec-duplicate input, #sec-duplicate select, #sec-reconciliation input, #sec-reconciliation select, #sec-review input, #sec-review select, #genCompanyName, #genBaseCurrency, #genTimezone, #genFyStart, #genFyEnd";
        document.querySelectorAll(companySelectors).forEach(el => { el.disabled = false; });

        // General
        document.getElementById("genCompanyDisplay").textContent = data.name;
        document.getElementById("manageCompanyLink").href = `company-detail.html?id=${data.companyDetailId}`;
        document.getElementById("genCompanyName").value = data.name;
        document.getElementById("genBaseCurrency").value = data.currency;
        document.getElementById("genTimezone").value = data.timezone;
        document.getElementById("genDateFormat").value = data.dateFormat;
        document.getElementById("genNumberFormat").value = data.numberFormat;
        document.getElementById("genLanguage").value = data.language;
        document.getElementById("genFyStart").value = data.fyStart;
        document.getElementById("genFyEnd").value = data.fyEnd;

        // Accounting
        document.getElementById("accDefaultBankMapping").value = data.bankMapping;
        document.getElementById("accDefaultCurrency").value = data.currency;
        document.getElementById("accAllowDirectMapping").checked = data.directMapping;
        document.getElementById("accRequireAccountMapping").checked = data.requireAccountMapping;
        document.getElementById("accRequireContactMapping").checked = data.requireContactMapping;

        // Classification
        document.getElementById("clsHighThreshold").value = data.highThreshold;
        document.getElementById("clsMedThreshold").value = data.medThreshold;
        document.getElementById("clsMedAction").value = data.medAction;
        document.getElementById("clsAutoClassifyHigh").checked = data.autoClassifyHigh;
        document.getElementById("clsEnableAiFallback").checked = data.aiFallback;
        document.getElementById("clsLearnFromConfirmed").checked = data.learnFromConfirmed;
        document.getElementById("clsAllowRuleCreation").checked = data.allowRuleCreation;
        document.getElementById("clsAutoCreateRule").checked = data.autoCreateRule;

        updateThresholdBadges();

        // Statement Processing
        document.getElementById("stmtMaxFileSize").value = data.maxFileSize;
        document.getElementById("stmtAutoParse").checked = data.autoParse;
        document.getElementById("stmtAutoStartClassification").checked = data.autoStartCls;
        document.getElementById("stmtValidateDateRange").checked = data.validateDateRange;
        document.getElementById("stmtValidateBankAccount").checked = data.validateBankAcc;
        document.getElementById("stmtOpeningBalanceMethod").value = data.openingBalMethod;

        // Duplicate
        document.getElementById("dupEnableDetection").checked = data.dupDetection;
        document.getElementById("dupFpAccount").checked = data.dupFpAccount;
        document.getElementById("dupFpDate").checked = data.dupFpDate;
        document.getElementById("dupFpAmount").checked = data.dupFpAmount;
        document.getElementById("dupFpDesc").checked = data.dupFpDesc;
        document.getElementById("dupFpRef").checked = data.dupFpRef;
        document.getElementById("dupFpRunning").checked = data.dupFpRunning;
        document.getElementById("dupAction").value = data.dupAction;
        document.getElementById("dupWarnOverlap").checked = data.dupWarnOverlap;

        // Reconciliation
        document.getElementById("recEnable").checked = data.recEnable;
        document.getElementById("recValidateRunning").checked = data.recRunning;
        document.getElementById("recTolerance").value = data.recTolerance;
        document.getElementById("recOnError").value = data.recOnError;

        // Review Workflow
        document.getElementById("revTrigMedium").checked = data.revTrigs.medium;
        document.getElementById("revTrigLow").checked = data.revTrigs.low;
        document.getElementById("revTrigUnknownMerchant").checked = data.revTrigs.unknownMerchant;
        document.getElementById("revTrigNoCoa").checked = data.revTrigs.noCoa;
        document.getElementById("revTrigAmbiguousLoan").checked = data.revTrigs.ambiguousLoan;
        document.getElementById("revTrigCashDeposit").checked = data.revTrigs.cashDeposit;
        document.getElementById("revTrigInternalTransfer").checked = data.revTrigs.internalTransfer;
        document.getElementById("revTrigPossibleDuplicate").checked = data.revTrigs.duplicate;
        document.getElementById("revTrigMixedTx").checked = data.revTrigs.mixed;

        document.getElementById("revPrioLowConf").value = data.revPrio.lowConf;
        document.getElementById("revPrioDuplicate").value = data.revPrio.dup;
        document.getElementById("revPrioUnknownMerchant").value = data.revPrio.unknownMerchant;
        document.getElementById("revPrioMedConf").value = data.revPrio.medConf;

        document.getElementById("revRequireExplicitConfirm").checked = data.revExplicitConfirm;
        document.getElementById("revAllowSkip").checked = data.revAllowSkip;
        document.getElementById("revShowCreateRule").checked = data.revShowCreateRule;

        // Notifications
        document.getElementById("notifQueueLimit").value = data.notifQueueLimit;
        document.getElementById("notifRecipientGroup").value = data.notifRecipient;

        // Retention
        document.getElementById("retSourceFilesPolicy").value = data.retPolicy;

        markClean();
      }

      // Initial load
      async function initCompaniesAndSettings() {
        const compSelect = document.getElementById("companySelect");
        if (!compSelect) return;
        try {
          if (typeof apiGet === "function") {
            const companies = await apiGet("/companies");
            if (Array.isArray(companies) && companies.length > 0) {
              compSelect.innerHTML = companies.map(c => `<option value="${c.id}">${c.name}</option>`).join("");
              companies.forEach(c => {
                companyStore[String(c.id)] = createCompanySettings(c);
              });
              currentCompanyKey = String(companies[0].id);
              loadCompanySettings(currentCompanyKey);
              return;
            }
          }
        } catch (e) {
          console.warn("Unable to load companies for settings", e);
        }
        compSelect.innerHTML = '<option value="" disabled selected>No companies available</option>';
        currentCompanyKey = null;
        renderNoCompanyState();
      }

      initCompaniesAndSettings();
      window.initSettingsPage = initCompaniesAndSettings;

      // -------------------------------------------------------------
      // 4. Threshold Logic & Validation
      // -------------------------------------------------------------
      const highInp = document.getElementById("clsHighThreshold");
      const medInp = document.getElementById("clsMedThreshold");
      const errBox = document.getElementById("thresholdErrorBox");
      const errTxt = document.getElementById("thresholdErrorMsg");
      const badgeHigh = document.getElementById("badgeHighStatus");
      const badgeMed = document.getElementById("badgeMedStatus");

      function updateThresholdBadges() {
        const highVal = parseInt(highInp.value, 10);
        const medVal = parseInt(medInp.value, 10);
        if (!isNaN(highVal)) {
          badgeHigh.textContent = `${highVal}% - 100%`;
        }
        if (!isNaN(medVal) && !isNaN(highVal)) {
          badgeMed.textContent = `${medVal}% - ${Math.max(medVal, highVal - 1)}%`;
        }
      }

      function validateThresholds() {
        const highVal = parseInt(highInp.value, 10);
        const medVal = parseInt(medInp.value, 10);

        if (isNaN(highVal) || isNaN(medVal)) {
          errBox.style.display = "flex";
          errTxt.textContent = "Please enter valid numeric percentage values.";
          return false;
        }

        if (highVal <= medVal) {
          errBox.style.display = "flex";
          errTxt.textContent = "High-confidence threshold must be greater than the medium-confidence threshold.";
          return false;
        }

        if (highVal > 100 || highVal < 1 || medVal < 1 || medVal >= 100) {
          errBox.style.display = "flex";
          errTxt.textContent = "Threshold percentages must be between 1% and 100%.";
          return false;
        }

        errBox.style.display = "none";
        updateThresholdBadges();
        return true;
      }

      highInp.addEventListener("input", () => {
        validateThresholds();
        markDirty();
      });

      medInp.addEventListener("input", () => {
        validateThresholds();
        markDirty();
      });

      // -------------------------------------------------------------
      // 5. Dirty State & Unsaved Bar
      // -------------------------------------------------------------
      const unsavedBar = document.getElementById("unsavedBar");

      function markDirty() {
        if (!isDirty) {
          isDirty = true;
          unsavedBar.classList.add("show");
        }
      }

      function markClean() {
        isDirty = false;
        unsavedBar.classList.remove("show");
      }

      // Attach change & input listeners to inputs in settings content
      const contentContainer = document.querySelector(".settings-content");
      contentContainer.addEventListener("input", (e) => {
        if (e.target.matches("input, select, textarea")) {
          markDirty();
        }
      });
      contentContainer.addEventListener("change", (e) => {
        if (e.target.matches("input, select, textarea")) {
          markDirty();
        }
      });

      // Currency change special feedback
      document.getElementById("genBaseCurrency").addEventListener("change", (e) => {
        document.getElementById("accDefaultCurrency").value = e.target.value;
      });

      // -------------------------------------------------------------
      // 6. Save & Discard Handlers
      // -------------------------------------------------------------
      async function saveSettings() {
        if (!validateThresholds()) {
          activateSection("classification");
          showToast("Validation failed. Check threshold requirements.", "error");
          return;
        }

        if (!currentCompanyKey || !companyStore[currentCompanyKey]) {
          showToast("No active company configured to save.", "error");
          return;
        }

        // Save active fields into companyStore[currentCompanyKey]
        const data = companyStore[currentCompanyKey];
        data.name = document.getElementById("genCompanyName").value;
        data.currency = document.getElementById("genBaseCurrency").value;
        data.timezone = document.getElementById("genTimezone").value;
        data.dateFormat = document.getElementById("genDateFormat").value;
        data.numberFormat = document.getElementById("genNumberFormat").value;
        data.language = document.getElementById("genLanguage").value;
        data.fyStart = document.getElementById("genFyStart").value;
        data.fyEnd = document.getElementById("genFyEnd").value;

        data.bankMapping = document.getElementById("accDefaultBankMapping").value;
        data.directMapping = document.getElementById("accAllowDirectMapping").checked;
        data.requireAccountMapping = document.getElementById("accRequireAccountMapping").checked;
        data.requireContactMapping = document.getElementById("accRequireContactMapping").checked;

        data.highThreshold = parseInt(document.getElementById("clsHighThreshold").value, 10);
        data.medThreshold = parseInt(document.getElementById("clsMedThreshold").value, 10);
        data.medAction = document.getElementById("clsMedAction").value;
        data.autoClassifyHigh = document.getElementById("clsAutoClassifyHigh").checked;
        data.aiFallback = document.getElementById("clsEnableAiFallback").checked;
        data.learnFromConfirmed = document.getElementById("clsLearnFromConfirmed").checked;
        data.allowRuleCreation = document.getElementById("clsAllowRuleCreation").checked;
        data.autoCreateRule = document.getElementById("clsAutoCreateRule").checked;

        data.maxFileSize = document.getElementById("stmtMaxFileSize").value;
        data.autoParse = document.getElementById("stmtAutoParse").checked;
        data.autoStartCls = document.getElementById("stmtAutoStartClassification").checked;
        data.validateDateRange = document.getElementById("stmtValidateDateRange").checked;
        data.validateBankAcc = document.getElementById("stmtValidateBankAccount").checked;
        data.openingBalMethod = document.getElementById("stmtOpeningBalanceMethod").value;

        data.dupDetection = document.getElementById("dupEnableDetection").checked;
        data.dupFpAccount = document.getElementById("dupFpAccount").checked;
        data.dupFpDate = document.getElementById("dupFpDate").checked;
        data.dupFpAmount = document.getElementById("dupFpAmount").checked;
        data.dupFpDesc = document.getElementById("dupFpDesc").checked;
        data.dupFpRef = document.getElementById("dupFpRef").checked;
        data.dupFpRunning = document.getElementById("dupFpRunning").checked;
        data.dupAction = document.getElementById("dupAction").value;
        data.dupWarnOverlap = document.getElementById("dupWarnOverlap").checked;

        data.recEnable = document.getElementById("recEnable").checked;
        data.recRunning = document.getElementById("recValidateRunning").checked;
        data.recTolerance = document.getElementById("recTolerance").value;
        data.recOnError = document.getElementById("recOnError").value;

        data.revTrigs.medium = document.getElementById("revTrigMedium").checked;
        data.revTrigs.low = document.getElementById("revTrigLow").checked;
        data.revTrigs.unknownMerchant = document.getElementById("revTrigUnknownMerchant").checked;
        data.revTrigs.noCoa = document.getElementById("revTrigNoCoa").checked;
        data.revTrigs.ambiguousLoan = document.getElementById("revTrigAmbiguousLoan").checked;
        data.revTrigs.cashDeposit = document.getElementById("revTrigCashDeposit").checked;
        data.revTrigs.internalTransfer = document.getElementById("revTrigInternalTransfer").checked;
        data.revTrigs.duplicate = document.getElementById("revTrigPossibleDuplicate").checked;
        data.revTrigs.mixed = document.getElementById("revTrigMixedTx").checked;

        data.revPrio.lowConf = document.getElementById("revPrioLowConf").value;
        data.revPrio.dup = document.getElementById("revPrioDuplicate").value;
        data.revPrio.unknownMerchant = document.getElementById("revPrioUnknownMerchant").value;
        data.revPrio.medConf = document.getElementById("revPrioMedConf").value;

        data.revExplicitConfirm = document.getElementById("revRequireExplicitConfirm").checked;
        data.revAllowSkip = document.getElementById("revAllowSkip").checked;
        data.revShowCreateRule = document.getElementById("revShowCreateRule").checked;

        data.notifQueueLimit = parseInt(document.getElementById("notifQueueLimit").value, 10);
        data.notifRecipient = document.getElementById("notifRecipientGroup").value;
        data.retPolicy = document.getElementById("retSourceFilesPolicy").value;

        // Sync display name
        document.getElementById("genCompanyDisplay").textContent = data.name;

        const targetCid = data.companyDetailId || currentCompanyKey;
        if (targetCid && typeof apiPatch === "function") {
          try {
            await apiPatch(`/companies/${targetCid}`, {
              name: data.name,
              base_currency: data.currency,
              timezone: data.timezone,
            });
          } catch (err) {
            console.warn("[Settings] Backend patch warning:", err);
          }
        }

        markClean();
        showToast("Settings saved successfully.");
      }

      function discardChanges() {
        loadCompanySettings(currentCompanyKey);
        showToast("Changes discarded.", "info");
      }

      document.getElementById("topSaveBtn").addEventListener("click", saveSettings);
      document.getElementById("saveChangesBottomBtn").addEventListener("click", saveSettings);
      document.getElementById("discardChangesBtn").addEventListener("click", discardChanges);

      // -------------------------------------------------------------
      // 7. Company Selector Switch
      // -------------------------------------------------------------
      const compSelect = document.getElementById("companySelect");
      compSelect.addEventListener("change", (e) => {
        const nextCompany = e.target.value;
        if (isDirty) {
          const confirmSwitch = confirm("You have unsaved changes for this company. Switching will discard them. Continue?");
          if (!confirmSwitch) {
            compSelect.value = currentCompanyKey;
            return;
          }
        }
        currentCompanyKey = nextCompany;
        loadCompanySettings(currentCompanyKey);
        showToast(`Loaded settings for ${companyStore[currentCompanyKey].name}`);
      });

      // -------------------------------------------------------------
      // 8. Health Check Demo (GET /api/v1/health simulation)
      // -------------------------------------------------------------
      const healthBtn = document.getElementById("btnRunHealthCheck");
      if (healthBtn) {
        healthBtn.addEventListener("click", async () => {
          healthBtn.disabled = true;
          healthBtn.innerHTML = '<span class="material-symbols-outlined" style="animation:spin 1s infinite linear;">sync</span> Checking...';

          try {
            const res = await apiGet('/health');
            showToast(`Health check passed: Database ${res.database || 'connected'}, Status: ${res.status}`);
          } catch (e) {
            showToast(`Health check failed: ${e.message}`, "error");
          } finally {
            healthBtn.disabled = false;
            healthBtn.innerHTML = '<span class="material-symbols-outlined">sync</span> Run Health Check';
          }
        });
      }

      // -------------------------------------------------------------
      // 9. Export Buttons Simulation
      // -------------------------------------------------------------
      const exportBindings = [
        { id: "btnExportConfig", msg: "Company configuration exported (JSON)." },
        { id: "btnExportRules", msg: "Classification rules exported (CSV)." },
        { id: "btnExportContacts", msg: "Contacts / Merchants exported (CSV)." },
        { id: "btnExportCoa", msg: "Chart of Accounts exported (CSV)." },
        { id: "btnExportAudit", msg: "Audit log archive exported (JSON)." }
      ];

      exportBindings.forEach(binding => {
        const el = document.getElementById(binding.id);
        if (el) {
          el.addEventListener("click", () => showToast(binding.msg));
        }
      });

      // Configure Zoho click
      document.getElementById("btnConfigureZoho").addEventListener("click", () => {
        showToast("Zoho Books integration will be configured in Phase 2. Currently offline.", "info");
      });

      // -------------------------------------------------------------
      // 10. Toast Notification
      // -------------------------------------------------------------
      const toast = document.getElementById("toast");
      const toastMsg = document.getElementById("toastMessage");
      const toastIcon = document.getElementById("toastIcon");
      let toastTimer = null;

      function showToast(message, type = "success") {
        if (toastTimer) clearTimeout(toastTimer);
        toastMsg.textContent = message;

        if (type === "error") {
          toastIcon.textContent = "error";
          toastIcon.style.color = "#fecdca";
        } else if (type === "info") {
          toastIcon.textContent = "info";
          toastIcon.style.color = "#b2ccff";
        } else {
          toastIcon.textContent = "check_circle";
          toastIcon.style.color = "#a6f4c5";
        }

        toast.classList.add("show");
        toastTimer = setTimeout(() => {
          toast.classList.remove("show");
        }, 3200);
      }

      // -------------------------------------------------------------
      // 11. Mobile Menu & Keyboard Shortcuts
      // -------------------------------------------------------------
      const menuBtn = document.getElementById("menuBtn");
      if (menuBtn) {
        menuBtn.addEventListener("click", () => document.body.classList.toggle("menu-open"));
      }

      document.addEventListener("keydown", (e) => {
        if (e.key === "Escape") {
          document.body.classList.remove("menu-open");
        }
        if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
          e.preventDefault();
          const searchInput = document.getElementById("globalSearchInput") || document.getElementById("globalSearch");
          if (searchInput) searchInput.focus();
        }
      });

      // -------------------------------------------------------------
      // 12. Load AI Status
      // -------------------------------------------------------------
      async function loadAiStatus() {
        try {
          const res = await fetch("http://127.0.0.1:8000/api/v1/ai/status");
          if (res.ok) {
            const data = await res.json();
            const providerEl = document.getElementById("aiProviderName");
            if (providerEl) providerEl.textContent = data.provider || "Google Gemini";
            const modelEl = document.getElementById("aiModelName");
            if (modelEl) modelEl.textContent = data.model || "gemini-3.8-flash";
            const statusEl = document.getElementById("aiConfiguredStatus");
            if (statusEl) statusEl.textContent = data.status || (data.configured ? "Connected" : "Not Configured");
            const fbEl = document.getElementById("aiFallbackStatus");
            if (fbEl) fbEl.textContent = data.ai_fallback || (data.enabled ? "Enabled" : "Disabled");

            const badge = document.getElementById("aiStatusBadge");
            if (badge) {
              if (data.configured) {
                badge.textContent = "Connected";
                badge.className = "badge badge-active";
                badge.style.background = "#ecfdf3";
                badge.style.color = "#027a48";
              } else {
                badge.textContent = "Not Configured";
                badge.className = "badge badge-amber";
                badge.style.background = "#fffaeb";
                badge.style.color = "#b54708";
              }
            }
          }
        } catch (_) {
          const badge = document.getElementById("aiStatusBadge");
          if (badge) {
            badge.textContent = "Offline / Server Disconnected";
            badge.style.background = "#fef3f2";
            badge.style.color = "#b42318";
          }
        }
      }
      loadAiStatus();
    });
  // --- Original Page Logic End ---

  async function init(params = {}) {
    console.log("[PageController] Initializing settings with params:", params);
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
    console.log("[PageController] Destroying settings");
    while (_activeCleanup.length > 0) {
      const cleanup = _activeCleanup.pop();
      try { cleanup(); } catch (e) { console.warn(e); }
    }
  }

  window.PageControllers = window.PageControllers || {};
  window.PageControllers["settings"] = { init, destroy };

  if (typeof module !== "undefined" && module.exports) {
    module.exports = { init, destroy };
  }
})();
