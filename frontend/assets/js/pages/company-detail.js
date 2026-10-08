/**
 * Page Controller for company-detail
 * Route: #company-detail
 */

(function () {
  "use strict";

  let _activeCleanup = [];

  function registerCleanup(fn) {
    if (typeof fn === "function") _activeCleanup.push(fn);
  }

  // --- Original Page Logic Start ---
function showToast(msg, icon = "check_circle") {
      const toast = document.getElementById("toast");
      document.getElementById("toastMsg").textContent = msg;
      document.getElementById("toastIcon").textContent = icon;
      toast.classList.add("show");
      setTimeout(() => toast.classList.remove("show"), 3200);
    }

    document.addEventListener("DOMContentLoaded", async () => {
      const _hashQuery = window.location.hash.includes("?") ? window.location.hash.split("?")[1] : ""; const params = new URLSearchParams(_hashQuery || window.location.search);
      const companyId = (window._currentRouteParamId || (window._currentRouteParams && window._currentRouteParams.id) || params.get("id")) || (typeof Auth !== "undefined" && Auth.getActiveCompanyId()) || null;
      if (!companyId) {
        renderDetailEmptyState(".main", "No Company Selected", "Please select a company from the Companies directory.", "companies.html", "Return to Companies");
        return;
      }

      try {
        const company = await apiGet(`/companies/${companyId}`);
        if (!company || !company.id) {
          renderDetailEmptyState(".main", "Company Not Found", `Company #${companyId} was not found in the database.`, "companies.html", "Return to Companies");
          return;
        }

        // Populate Company Info
        const headerTitle = document.getElementById("headerCompanyTitle");
        if (headerTitle) headerTitle.textContent = company.name;
        const pageTitle = document.getElementById("pageCompanyTitle");
        if (pageTitle) pageTitle.textContent = company.name;
        const crumb = document.getElementById("crumbCompanyName");
        if (crumb) crumb.textContent = company.name;
        const companyNameHeading = document.getElementById("companyNameHeading");
        if (companyNameHeading) companyNameHeading.textContent = company.name;
        const badgeCountry = document.getElementById("badgeCountry");
        if (badgeCountry) badgeCountry.textContent = company.country || "—";
        const badgeCurrency = document.getElementById("badgeCurrency");
        if (badgeCurrency) badgeCurrency.textContent = company.base_currency || "—";
        const companySubtext = document.getElementById("companySubtext");
        if (companySubtext) companySubtext.textContent = `Company ID #${company.id} • ${company.country || 'Global'} • Base Currency: ${company.base_currency || 'LKR'}`;

        const infoDisp = document.getElementById("infoDisplayName");
        if (infoDisp) infoDisp.textContent = company.display_name || company.name;
        const infoLegal = document.getElementById("infoLegalName");
        if (infoLegal) infoLegal.textContent = company.name;
        const infoReg = document.getElementById("infoRegNo");
        if (infoReg) infoReg.textContent = company.registration_number || "—";
        const infoTax = document.getElementById("infoTaxNo");
        if (infoTax) infoTax.textContent = company.tax_number || "—";
        const infoCountry = document.getElementById("infoCountry");
        if (infoCountry) infoCountry.textContent = company.country || "—";
        const infoCurrency = document.getElementById("infoCurrency");
        if (infoCurrency) infoCurrency.textContent = company.base_currency || "—";
        const infoFyPeriod = document.getElementById("infoFyPeriod");
        if (infoFyPeriod) infoFyPeriod.textContent = (company.financial_year_start && company.financial_year_end) ? `${company.financial_year_start} – ${company.financial_year_end}` : "—";
        const infoTimezone = document.getElementById("infoTimezone");
        if (infoTimezone) infoTimezone.textContent = company.timezone || "—";
        const infoEmail = document.getElementById("infoEmail");
        if (infoEmail) infoEmail.textContent = company.email || "—";
        const infoPhone = document.getElementById("infoPhone");
        if (infoPhone) infoPhone.textContent = company.phone || "—";
        const infoAddress = document.getElementById("infoAddress");
        if (infoAddress) infoAddress.textContent = company.address || "—";

        // Update all links pointing to company-dependent resources with the real company.id
        const scopedRoutes = [
          '#/bank-accounts',
          '#/transactions',
          '#/statement-imports',
          '#/audit-log',
          '#/classification-rules',
          '#/contacts-merchants',
          '#/review-queue',
          '#/chart-of-accounts',
          '#/import-summary',
          '#/users-roles'
        ];
        document.querySelectorAll('a[href]').forEach(a => {
          const raw = a.getAttribute('href') || '';
          if (scopedRoutes.some(r => raw.startsWith(r))) {
            const base = raw.split('?')[0];
            a.href = `${base}?company_id=${company.id}`;
          }
        });

        // Real setup health trackers
        let banksCount = 0;
        let importsCount = 0;
        let txCount = 0;
        let coaCount = 0;
        let usersCount = 0;
        let rulesCount = 0;
        let contactsCount = 0;
        let needsReviewCount = 0;
        let classifiedCount = 0;

        // Load Bank Accounts
        try {
          const banks = await apiGet(`/bank-accounts?company_id=${companyId}`);
          const bankList = Array.isArray(banks) ? banks : (banks && banks.items) || [];
          banksCount = bankList.length;
          const bankBody = document.getElementById("companyBankAccountsBody");
          const metricBanks = document.getElementById("metricBankAccounts");
          if (metricBanks) metricBanks.textContent = banksCount;
          if (bankList.length > 0 && bankBody) {
            bankBody.innerHTML = bankList.map(b => `
              <tr>
                <td><strong>${b.bank_name}</strong></td>
                <td style="font-family:monospace;">${b.masked_account_number || '•••• ' + String(b.account_number).slice(-4)}</td>
                <td>${b.currency || 'LKR'}</td>
                <td style="text-align:right;font-weight:700;">${formatCurrency(b.balance || 0, b.currency || 'LKR')}</td>
                <td style="font-family:monospace;font-size:10px;">—</td>
                <td style="text-align:right;font-weight:700;">0</td>
                <td style="text-align:center;"><span class="badge badge-active">${b.is_active ? 'Active' : 'Inactive'}</span></td>
                <td style="text-align:right;"><a href="#/bank-accounts?id=${b.id}" class="btn btn-secondary" style="height:24px;padding:0 6px;font-size:9px;">View</a></td>
              </tr>
            `).join('');
          }
          const defaultBankEl = document.getElementById("infoDefaultBankAccount");
          if (defaultBankEl) {
            defaultBankEl.textContent = bankList.length > 0 ? bankList[0].bank_name + ' (' + (bankList[0].account_number ? String(bankList[0].account_number).slice(-4) : 'Primary') + ')' : 'None configured';
          }
        } catch (_) {}

        // Load Statement Imports
        try {
          const imports = await apiGet(`/statement-imports?company_id=${companyId}`);
          const impList = Array.isArray(imports) ? imports : (imports && imports.items) || [];
          importsCount = impList.length;
          const impBody = document.getElementById("companyImportsBody");
          const metricImp = document.getElementById("metricImports");
          if (metricImp) metricImp.textContent = importsCount;
          if (impList.length > 0 && impBody) {
            impBody.innerHTML = impList.map(i => `
              <tr>
                <td><a href="#/statement-imports/${i.id}" style="color:var(--blue);font-weight:700;">Import #${i.id}</a></td>
                <td>${i.period || 'Current Cycle'}</td>
                <td>${i.file_name}</td>
                <td style="text-align:right;font-weight:700;">${i.transaction_count || 0}</td>
                <td style="text-align:center;"><span class="badge badge-active">${i.import_status}</span></td>
                <td style="text-align:center;"><span class="badge badge-review">0</span></td>
                <td style="text-align:right;"><a href="#/statement-imports/${i.id}" class="btn btn-secondary" style="height:24px;padding:0 6px;font-size:9px;">View</a></td>
              </tr>
            `).join('');
          }
        } catch (_) {}

        // Load Transactions
        try {
          const txRes = await apiGet(`/transactions?company_id=${companyId}&page_size=5`);
          const txList = (txRes && txRes.items) || (Array.isArray(txRes) ? txRes : []);
          txCount = (txRes && typeof txRes.total === "number") ? txRes.total : txList.length;
          const txBody = document.getElementById("companyTransactionsBody");
          const metricTx = document.getElementById("metricTransactions");
          if (metricTx) metricTx.textContent = txCount;
          if (txList && txList.length > 0 && txBody) {
            txBody.innerHTML = txList.map(t => `
              <tr>
                <td style="font-family:monospace;font-size:10px;">${t.transaction_date || t.date || '—'}</td>
                <td>${t.original_description || '—'}</td>
                <td><span style="background:var(--green-bg);color:var(--green);padding:1px 5px;border-radius:3px;font-weight:700;font-size:9px;">${t.direction || 'OUT'}</span></td>
                <td>${t.confidence ? t.confidence + '%' : '—'}</td>
                <td style="text-align:right;"><a href="#/transactions/${t.id}" class="btn btn-secondary" style="height:24px;padding:0 6px;font-size:9px;">View</a></td>
              </tr>
            `).join('');
          }
        } catch (_) {}

        // Load Chart of Accounts
        try {
          const coaRes = await apiGet(`/chart-of-accounts?company_id=${companyId}`);
          const coaList = Array.isArray(coaRes) ? coaRes : (coaRes && coaRes.items) || [];
          coaCount = coaList.length;
          const metricCoa = document.getElementById("metricCoa");
          if (metricCoa) metricCoa.textContent = coaCount;
          const infoCoaAccounts = document.getElementById("infoCoaAccounts");
          if (infoCoaAccounts) infoCoaAccounts.innerHTML = `<a href="#/chart-of-accounts?company_id=${companyId}" style="color:var(--blue);">${coaCount} Active Accounts</a>`;
        } catch (_) {}

        // Load Company Users
        try {
          const usersRes = await apiGet(`/users?company_id=${companyId}`);
          const usersList = (usersRes && usersRes.items) || (Array.isArray(usersRes) ? usersRes : []);
          usersCount = usersList.length;
          const metricUsers = document.getElementById("metricUsers");
          if (metricUsers) metricUsers.textContent = usersCount;
        } catch (_) {}

        // Load Classification Rules
        try {
          const rulesRes = await apiGet(`/rules?company_id=${companyId}`);
          const rulesList = Array.isArray(rulesRes) ? rulesRes : (rulesRes && rulesRes.items) || [];
          rulesCount = rulesList.length;
        } catch (_) {}

        // Load Contacts & Payees
        try {
          const contactsRes = await apiGet(`/contacts?company_id=${companyId}`);
          const contactsList = Array.isArray(contactsRes) ? contactsRes : (contactsRes && contactsRes.items) || [];
          contactsCount = contactsList.length;
        } catch (_) {}

        // Load Reviews
        try {
          const revRes = await apiGet(`/reviews?company_id=${companyId}&status=PENDING`);
          const revList = Array.isArray(revRes) ? revRes : (revRes && revRes.items) || [];
          needsReviewCount = (revRes && typeof revRes.total === "number") ? revRes.total : revList.length;
          const metricNeedsReview = document.getElementById("metricNeedsReview");
          if (metricNeedsReview) metricNeedsReview.textContent = needsReviewCount;
        } catch (_) {}

        // Compute Setup Health
        const isProfileComplete = !!(company.name && company.base_currency && company.country && company.timezone);
        let setupScore = 0;
        if (isProfileComplete) setupScore++;
        if (banksCount > 0) setupScore++;
        if (coaCount > 0) setupScore++;
        if (usersCount > 0) setupScore++;
        if (rulesCount > 0) setupScore++;
        if (contactsCount > 0) setupScore++;

        const setupPercent = Math.round((setupScore / 6) * 100);

        const setupHealthPercentage = document.getElementById("setupHealthPercentage");
        if (setupHealthPercentage) setupHealthPercentage.textContent = `${setupPercent}% Complete`;
        const setupHealthBarFill = document.getElementById("setupHealthBarFill");
        if (setupHealthBarFill) setupHealthBarFill.style.width = `${setupPercent}%`;

        const setupHealthProfile = document.getElementById("setupHealthProfile");
        if (setupHealthProfile) {
          setupHealthProfile.textContent = isProfileComplete ? "Complete" : "Incomplete";
          setupHealthProfile.className = isProfileComplete ? "badge badge-active" : "badge badge-inactive";
        }
        const setupHealthBankAccounts = document.getElementById("setupHealthBankAccounts");
        if (setupHealthBankAccounts) {
          setupHealthBankAccounts.textContent = banksCount > 0 ? `Configured (${banksCount})` : "Not configured";
          setupHealthBankAccounts.className = banksCount > 0 ? "badge badge-active" : "badge badge-inactive";
        }
        const setupHealthCoa = document.getElementById("setupHealthCoa");
        if (setupHealthCoa) {
          setupHealthCoa.textContent = coaCount > 0 ? `Configured (${coaCount})` : "Not configured";
          setupHealthCoa.className = coaCount > 0 ? "badge badge-active" : "badge badge-inactive";
        }
        const setupHealthUsers = document.getElementById("setupHealthUsers");
        if (setupHealthUsers) {
          setupHealthUsers.textContent = usersCount > 0 ? `Configured (${usersCount})` : "0 users";
          setupHealthUsers.className = usersCount > 0 ? "badge badge-active" : "badge badge-inactive";
        }
        const setupHealthRules = document.getElementById("setupHealthRules");
        if (setupHealthRules) {
          setupHealthRules.textContent = rulesCount > 0 ? `Configured (${rulesCount})` : "Not configured";
          setupHealthRules.className = rulesCount > 0 ? "badge badge-active" : "badge badge-inactive";
        }
        const setupHealthContacts = document.getElementById("setupHealthContacts");
        if (setupHealthContacts) {
          setupHealthContacts.textContent = contactsCount > 0 ? `Configured (${contactsCount})` : "Not configured";
          setupHealthContacts.className = contactsCount > 0 ? "badge badge-active" : "badge badge-inactive";
        }

        const setupHealthSummary = document.getElementById("setupHealthSummary");
        if (setupHealthSummary) {
          setupHealthSummary.textContent = setupPercent === 100 ? "Ready for automated accounting operations" : `${setupScore} of 6 onboarding milestones completed`;
        }

        // Processing Health Metrics
        const metricClassRate = document.getElementById("metricClassRate");
        const procClassRate = document.getElementById("procClassificationRate");
        const procReconHealth = document.getElementById("procReconciliationHealth");
        const procNeedsReview = document.getElementById("procNeedsReview");
        const procDuplicates = document.getElementById("procDuplicates");
        const procParsingErrors = document.getElementById("procParsingErrors");

        if (txCount === 0) {
          if (metricClassRate) metricClassRate.textContent = "N/A";
          if (procClassRate) procClassRate.textContent = "N/A";
          if (procReconHealth) procReconHealth.textContent = "N/A";
        } else {
          // If transactions exist, calculate actual rate or show metric
          if (metricClassRate) metricClassRate.textContent = "0.0%";
          if (procClassRate) procClassRate.textContent = "0.0%";
          if (procReconHealth) procReconHealth.textContent = importsCount > 0 ? "Reconciled" : "Pending";
        }
        if (procNeedsReview) procNeedsReview.textContent = `${needsReviewCount} items`;
        if (procDuplicates) procDuplicates.textContent = "0 flagged";
        if (procParsingErrors) procParsingErrors.textContent = "0 errors";

        // Load Company Module Access Control
        try {
          let currentUser = null;
          if (typeof Auth !== "undefined" && typeof Auth.getCurrentUser === "function") {
            currentUser = Auth.getCurrentUser();
          }
          const isSuperAdmin = currentUser && !!currentUser.is_super_admin;

          const superBadge = document.getElementById("superAdminBadge");
          const adminActions = document.getElementById("moduleAdminActions");
          if (superBadge) {
            superBadge.textContent = isSuperAdmin ? "Super Admin Mode" : "Tenant Scoped (Read-Only)";
            superBadge.className = isSuperAdmin ? "badge badge-active" : "badge badge-info";
          }
          if (adminActions && !isSuperAdmin) {
            adminActions.style.display = "none";
          }

          async function loadModuleStatus() {
            const modules = await apiGet(`/companies/${companyId}/modules`);
            if (Array.isArray(modules)) {
              const coreList = ["dashboard", "bank_accounts", "upload_statement", "statement_imports", "transactions"];
              const classList = ["review_queue", "classification_rules", "contacts_merchants", "chart_of_accounts"];
              const reportList = ["import_summary", "audit_log", "users_roles", "settings"];

              function renderModCard(m) {
                return `
                  <div class="mod-item-card">
                    <input type="checkbox" data-mod="${m.key}" ${m.enabled ? 'checked' : ''} ${!isSuperAdmin ? 'disabled' : ''}>
                    <div class="mod-item-body">
                      <div class="mod-item-top">
                        <strong>${m.name}</strong>
                        <span class="badge ${m.enabled ? 'badge-active' : 'badge-inactive'}" style="font-size:9px;">
                          ${m.enabled ? 'Enabled' : 'Disabled'}
                        </span>
                      </div>
                      <div class="mod-item-desc">${m.description || ''}</div>
                      ${m.updated_at ? `<div class="mod-item-meta">Updated: ${m.updated_at.slice(0, 10)} ${m.updated_by ? 'by ' + m.updated_by : ''}</div>` : ''}
                    </div>
                  </div>
                `;
              }

              const gridCore = document.getElementById("gridCoreBanking");
              const gridAi = document.getElementById("gridAiAccounting");
              const gridReports = document.getElementById("gridReportsGov");

              if (gridCore) gridCore.innerHTML = modules.filter(m => coreList.includes(m.key)).map(renderModCard).join('');
              if (gridAi) gridAi.innerHTML = modules.filter(m => classList.includes(m.key)).map(renderModCard).join('');
              if (gridReports) gridReports.innerHTML = modules.filter(m => reportList.includes(m.key)).map(renderModCard).join('');
            }
          }

          await loadModuleStatus();

          // Preset Buttons
          const selectAllBtn = document.getElementById("detailModSelectAll");
          const standardBtn = document.getElementById("detailModStandard");
          const saveBtn = document.getElementById("saveModulesBtn");

          if (selectAllBtn) {
            selectAllBtn.addEventListener("click", () => {
              document.querySelectorAll('#moduleAccessCard input[type="checkbox"]').forEach(cb => {
                if (!cb.disabled) cb.checked = true;
              });
            });
          }

          if (standardBtn) {
            standardBtn.addEventListener("click", () => {
              const stdKeys = ["dashboard", "bank_accounts", "upload_statement", "statement_imports", "transactions", "review_queue", "classification_rules", "contacts_merchants"];
              document.querySelectorAll('#moduleAccessCard input[type="checkbox"]').forEach(cb => {
                if (!cb.disabled) cb.checked = stdKeys.includes(cb.getAttribute("data-mod"));
              });
            });
          }

          if (saveBtn) {
            saveBtn.addEventListener("click", async () => {
              const checkedKeys = [];
              document.querySelectorAll('#moduleAccessCard input[type="checkbox"]:checked').forEach(cb => {
                checkedKeys.push(cb.getAttribute("data-mod"));
              });

              try {
                await apiPut(`/companies/${companyId}/modules`, { modules: checkedKeys });
                showToast("Company module access updated successfully!");
                await loadModuleStatus();
              } catch (err) {
                showToast(err.message || "Failed to update module access", "error");
              }
            });
          }

        } catch (mErr) {
          console.warn("Unable to load company modules:", mErr);
        }

      } catch (err) {
        renderDetailEmptyState(".main", "Company Not Found", `Company #${companyId} was not found in the database.`, "companies.html", "Return to Companies");
      }

      // Dropdown & UI handlers
      const moreBtn = document.getElementById("moreBtn");
      const moreMenu = document.getElementById("moreMenu");
      if (moreBtn && moreMenu) {
        moreBtn.addEventListener("click", (e) => {
          e.stopPropagation();
          moreMenu.classList.toggle("show");
        });
        document.addEventListener("click", () => moreMenu.classList.remove("show"));
      }
    });
  // --- Original Page Logic End ---

  async function init(params = {}) {
    console.log("[PageController] Initializing company-detail with params:", params);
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
    console.log("[PageController] Destroying company-detail");
    while (_activeCleanup.length > 0) {
      const cleanup = _activeCleanup.pop();
      try { cleanup(); } catch (e) { console.warn(e); }
    }
  }

  window.PageControllers = window.PageControllers || {};
  window.PageControllers["company-detail"] = { init, destroy };

  if (typeof module !== "undefined" && module.exports) {
    module.exports = { init, destroy };
  }
})();
