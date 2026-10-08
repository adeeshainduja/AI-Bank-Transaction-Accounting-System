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
      const companyId = (window._currentRouteParamId || (window._currentRouteParams && window._currentRouteParams.id) || params.get("id")) || (typeof Auth !== "undefined" && Auth.getActiveCompanyId()) || "1";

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

        const infoDisp = document.getElementById("infoDisplayName");
        if (infoDisp) infoDisp.textContent = company.display_name || company.name;
        const infoLegal = document.getElementById("infoLegalName");
        if (infoLegal) infoLegal.textContent = company.name;
        const infoReg = document.getElementById("infoRegNo");
        if (infoReg) infoReg.textContent = company.registration_number || "—";
        const infoTax = document.getElementById("infoTaxNo");
        if (infoTax) infoTax.textContent = company.tax_number || "—";

        // Load Bank Accounts
        try {
          const banks = await apiGet(`/bank-accounts?company_id=${companyId}`);
          const bankBody = document.getElementById("companyBankAccountsBody");
          const metricBanks = document.getElementById("metricBankAccounts");
          if (metricBanks) metricBanks.textContent = (banks || []).length;
          if (banks && banks.length > 0 && bankBody) {
            bankBody.innerHTML = banks.map(b => `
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
        } catch (_) {}

        // Load Statement Imports
        try {
          const imports = await apiGet(`/statement-imports?company_id=${companyId}`);
          const impBody = document.getElementById("companyImportsBody");
          const metricImp = document.getElementById("metricImports");
          if (metricImp) metricImp.textContent = (imports || []).length;
          if (imports && imports.length > 0 && impBody) {
            impBody.innerHTML = imports.map(i => `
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
          const txBody = document.getElementById("companyTransactionsBody");
          const metricTx = document.getElementById("metricTransactions");
          if (metricTx) metricTx.textContent = (txRes && txRes.total) || txList.length;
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
