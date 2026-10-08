/**
 * Page Controller for companies
 * Route: #companies
 */

(function () {
  "use strict";

  let _activeCleanup = [];

  function registerCleanup(fn) {
    if (typeof fn === "function") _activeCleanup.push(fn);
  }

  // --- Original Page Logic Start ---
// Live Companies loaded from API
    let COMPANIES_DATA = [];
    let selectedCompanyIds = new Set();
    let currentFilters = {
      search: "",
      status: "all",
      country: "all",
      currency: "all",
      setup: "all",
      chip: "all"
    };
    let companyToDeactivate = null;

    const ALL_MODULES = [
      { key: "dashboard", name: "Dashboard" },
      { key: "bank_accounts", name: "Bank Accounts" },
      { key: "upload_statement", name: "Upload" },
      { key: "statement_imports", name: "Imports" },
      { key: "transactions", name: "Transactions" },
      { key: "review_queue", name: "Review Queue" },
      { key: "classification_rules", name: "Rules" },
      { key: "contacts_merchants", name: "Contacts" },
      { key: "chart_of_accounts", name: "COA" },
      { key: "import_summary", name: "Summary" },
      { key: "audit_log", name: "Audit Log" },
      { key: "users_roles", name: "Users & Roles" },
      { key: "settings", name: "Settings" }
    ];

    const STANDARD_MODULES = [
      "dashboard", "bank_accounts", "upload_statement", "statement_imports",
      "transactions", "review_queue", "classification_rules", "contacts_merchants"
    ];

    function showToast(msg, icon = "check_circle") {
      const toast = document.getElementById("toast");
      if (!toast) return;
      document.getElementById("toastMsg").textContent = msg;
      document.getElementById("toastIcon").textContent = icon;
      toast.classList.add("show");
      setTimeout(() => toast.classList.remove("show"), 3200);
    }

    function renderStatusBadge(st) {
      if (st === "Active") {
        return `<span class="badge badge-active"><span class="material-symbols-outlined" style="font-size:12px;">check_circle</span>Active</span>`;
      } else if (st === "Setup Required") {
        return `<span class="badge badge-setup"><span class="material-symbols-outlined" style="font-size:12px;">pending_actions</span>Setup Required</span>`;
      }
      return `<span class="badge badge-inactive"><span class="material-symbols-outlined" style="font-size:12px;">pause</span>Inactive</span>`;
    }

    function getFilteredCompanies() {
      return COMPANIES_DATA.filter(c => {
        if (currentFilters.search) {
          const q = currentFilters.search.toLowerCase();
          const match = `${c.name} ${c.legal_name || ''} ${c.reg_no || ''} ${c.tax_no || ''}`.toLowerCase();
          if (!match.includes(q)) return false;
        }

        if (currentFilters.status !== "all" && c.status.toLowerCase() !== currentFilters.status.toLowerCase()) return false;
        if (currentFilters.country !== "all" && c.country !== currentFilters.country) return false;
        if (currentFilters.currency !== "all" && c.currency !== currentFilters.currency) return false;

        return true;
      });
    }

    let page = 1;
    let pageSize = 25;
    let totalFilteredCompaniesCount = 0;

    function renderTable() {
      const filtered = getFilteredCompanies();
      const tbody = document.getElementById("companiesTbody");
      const emptyState = document.getElementById("emptyState");
      const activeCountLabel = document.getElementById("activeCountLabel");
      const pageInfo = document.getElementById("pageInfo");
      const prevBtn = document.getElementById("prevPageBtn");
      const nextBtn = document.getElementById("nextPageBtn");
      const currBtn = document.getElementById("currentPageBtn");

      totalFilteredCompaniesCount = filtered.length;
      const totalPages = Math.max(1, Math.ceil(totalFilteredCompaniesCount / pageSize));
      if (page > totalPages) page = totalPages;
      if (page < 1) page = 1;

      if (totalFilteredCompaniesCount === 0) {
        tbody.innerHTML = "";
        if (activeCountLabel) activeCountLabel.textContent = "Showing 0 of 0 companies";
        if (pageInfo) pageInfo.textContent = "Showing 0 companies";
        if (prevBtn) prevBtn.disabled = true;
        if (nextBtn) nextBtn.disabled = true;
        if (currBtn) currBtn.textContent = "1";
        if (emptyState) emptyState.classList.add("show");
        return;
      }

      if (emptyState) emptyState.classList.remove("show");

      const startIdx = (page - 1) * pageSize;
      const paged = filtered.slice(startIdx, startIdx + pageSize);
      const from = startIdx + 1;
      const to = Math.min(startIdx + pageSize, totalFilteredCompaniesCount);

      if (activeCountLabel) activeCountLabel.textContent = `Showing ${from}–${to} of ${COMPANIES_DATA.length} companies`;
      if (pageInfo) pageInfo.textContent = `Showing ${from}–${to} of ${totalFilteredCompaniesCount} companies`;
      if (prevBtn) prevBtn.disabled = page <= 1;
      if (nextBtn) nextBtn.disabled = page >= totalPages;
      if (currBtn) currBtn.textContent = page;

      tbody.innerHTML = paged.map(c => {
        const isChecked = selectedCompanyIds.has(c.id);
        const modCount = Array.isArray(c.enabled_modules) ? c.enabled_modules.length : 0;
        return `
          <tr data-id="${c.id}">
            <td style="text-align:center;">
              <input type="checkbox" class="comp-check" data-id="${c.id}" ${isChecked ? 'checked' : ''}>
            </td>
            <td>${renderStatusBadge(c.status)}</td>
            <td>
              <a href="#/companies/${c.id}" style="color:var(--text);font-weight:700;display:flex;align-items:center;gap:7px;">
                <span class="material-symbols-outlined" style="font-size:16px;color:var(--blue);">apartment</span>
                <div>
                  <div>${c.name}</div>
                  <div style="font-size:9px;color:var(--muted);font-weight:400;">${c.legal_name || ''}</div>
                </div>
              </a>
            </td>
            <td style="font-family:monospace;font-size:10px;">${c.reg_no || '—'}</td>
            <td>${c.country_name || c.country} (${c.country})</td>
            <td><strong style="color:var(--blue);">${c.currency}</strong></td>
            <td style="text-align:right;">
              <a href="#/bank-accounts?company_id=${c.id}" style="color:var(--blue);font-weight:600;">${c.bank_accounts_count || 0}</a>
            </td>
            <td style="text-align:right;">
              <a href="#/statement-imports?company_id=${c.id}" style="color:var(--text);font-weight:600;">${c.statement_imports_count || 0}</a>
            </td>
            <td style="text-align:right;font-weight:700;">${(c.transactions_count || 0).toLocaleString()}</td>
            <td style="text-align:right;">
              <a href="#/users-roles?company_id=${c.id}" style="color:var(--text);">${c.users_count ?? 0}</a>
            </td>
            <td>
              <span class="badge" style="background:#eef4ff;color:var(--blue);font-weight:600;">${modCount} / 13 Modules</span>
            </td>
            <td style="font-family:monospace;font-size:10px;color:var(--muted);">${c.last_activity || 'Active'}</td>
            <td style="text-align:right;">
              <div style="display:inline-flex;gap:4px;">
                <button type="button" class="btn btn-secondary" style="height:26px;padding:0 7px;font-size:10px;color:var(--blue);font-weight:600;" onclick="enterCompanyContextDirect(${c.id})" title="Enter Company Context">
                  <span class="material-symbols-outlined" style="font-size:13px;">login</span>Enter
                </button>
                <a href="#/companies/${c.id}" class="btn btn-secondary" style="height:26px;padding:0 7px;font-size:10px;" title="View Details">
                  <span class="material-symbols-outlined" style="font-size:13px;">visibility</span>View
                </a>
                <button type="button" class="btn btn-secondary" style="height:26px;padding:0 7px;font-size:10px;" onclick="openEditCompany(${c.id})" title="Edit Configuration">
                  <span class="material-symbols-outlined" style="font-size:13px;">edit</span>
                </button>
                ${c.status === 'Active' ? `
                  <button type="button" class="btn btn-danger" style="height:26px;padding:0 6px;font-size:10px;" onclick="openDeactivateCompany(${c.id})" title="Deactivate Company">
                    <span class="material-symbols-outlined" style="font-size:13px;">power_settings_new</span>
                  </button>
                ` : `
                  <button type="button" class="btn btn-secondary" style="height:26px;padding:0 6px;font-size:10px;color:var(--green);" onclick="activateCompanyDirect(${c.id})" title="Activate Company">
                    <span class="material-symbols-outlined" style="font-size:13px;">check_circle</span>
                  </button>
                `}
              </div>
            </td>
          </tr>
        `;
      }).join("");

      tbody.querySelectorAll(".comp-check").forEach(cb => {
        cb.addEventListener("change", (e) => {
          const id = parseInt(e.target.getAttribute("data-id"));
          if (e.target.checked) selectedCompanyIds.add(id);
          else selectedCompanyIds.delete(id);
          updateBulkBar();
        });
      });
    }

    function renderMatrix() {
      const tbody = document.getElementById("accessMatrixTbody");
      if (!tbody) return;

      tbody.innerHTML = COMPANIES_DATA.map(c => {
        const enabledMods = new Set(c.enabled_modules || []);
        const moduleCells = ALL_MODULES.map(m => {
          const isEnabled = enabledMods.has(m.key);
          return `
            <td>
              <input type="checkbox" class="matrix-toggle" data-cid="${c.id}" data-mod="${m.key}" ${isEnabled ? 'checked' : ''} title="${m.name}">
            </td>
          `;
        }).join("");

        return `
          <tr data-cid="${c.id}">
            <td class="col-comp">
              <strong>${c.name}</strong>
              <div style="font-size:9px;color:var(--muted);">${c.currency} &bull; ID #${c.id}</div>
            </td>
            <td class="col-stat">${renderStatusBadge(c.status)}</td>
            ${moduleCells}
            <td>
              <button class="btn btn-primary" style="height:24px;padding:0 8px;font-size:10px;" onclick="saveMatrixRow(${c.id})">
                Save
              </button>
            </td>
          </tr>
        `;
      }).join("");
    }

    window.saveMatrixRow = async function(companyId) {
      const row = document.querySelector(`tr[data-cid="${companyId}"]`);
      if (!row) return;

      const checkedMods = [];
      row.querySelectorAll('.matrix-toggle:checked').forEach(cb => {
        checkedMods.push(cb.getAttribute("data-mod"));
      });

      try {
        await apiPut(`/companies/${companyId}/modules`, { modules: checkedMods });
        showToast(`Updated module permissions for Company #${companyId}`);
        const comp = COMPANIES_DATA.find(c => c.id === companyId);
        if (comp) comp.enabled_modules = checkedMods;
        renderTable();
      } catch (err) {
        showToast(err.message || "Failed to update company modules", "error");
      }
    };

    function updateBulkBar() {
      const bar = document.getElementById("bulkBar");
      const count = selectedCompanyIds.size;
      const cntText = document.getElementById("selectedCountText");
      if (cntText) cntText.textContent = `${count} Companies Selected`;
      if (count > 0 && bar) bar.classList.add("show");
      else if (bar) bar.classList.remove("show");
    }

    function openAddCompany() {
      document.getElementById("modalTitle").textContent = "Add Company";
      document.getElementById("formCompanyId").value = "";
      document.getElementById("inpName").value = "";
      document.getElementById("inpLegalName").value = "";
      document.getElementById("inpRegNo").value = "";
      document.getElementById("inpTaxNo").value = "";
      document.getElementById("inpCountry").value = "LK";
      document.getElementById("inpCurrency").value = "LKR";
      document.getElementById("inpFyStartMonth").value = "4";
      document.getElementById("inpTimezone").value = "Asia/Colombo";
      
      // Reset module checkboxes to standard minimum
      document.querySelectorAll('#companyForm input[name="module_key"]').forEach(cb => {
        cb.checked = true;
      });

      // Reset admin fields
      const inpCreateAdmin = document.getElementById("inpCreateAdmin");
      if (inpCreateAdmin) inpCreateAdmin.checked = false;
      const adminWrap = document.getElementById("adminFieldsWrap");
      if (adminWrap) adminWrap.style.display = "none";
      const adminName = document.getElementById("inpAdminName");
      if (adminName) adminName.value = "";
      const adminEmail = document.getElementById("inpAdminEmail");
      if (adminEmail) adminEmail.value = "";
      const adminPassword = document.getElementById("inpAdminPassword");
      if (adminPassword) adminPassword.value = "";
      const adminPhone = document.getElementById("inpAdminPhone");
      if (adminPhone) adminPhone.value = "";

      const adminContainer = document.getElementById("adminCreateContainer");
      if (adminContainer) adminContainer.style.display = "block";

      document.getElementById("currencyEditWarning").style.display = "none";
      document.getElementById("companyModal").classList.add("show");
    }

    function openEditCompany(id) {
      const c = COMPANIES_DATA.find(item => item.id === id);
      if (!c) return;

      document.getElementById("modalTitle").textContent = `Edit Company: ${c.name}`;
      document.getElementById("formCompanyId").value = c.id;
      document.getElementById("inpName").value = c.name;
      document.getElementById("inpLegalName").value = c.legal_name || "";
      document.getElementById("inpRegNo").value = c.reg_no || "";
      document.getElementById("inpTaxNo").value = c.tax_no || "";
      document.getElementById("inpCountry").value = c.country;
      document.getElementById("inpCurrency").value = c.currency;
      document.getElementById("inpFyStartMonth").value = "4";
      document.getElementById("inpTimezone").value = c.timezone || "Asia/Colombo";

      // Populate module checkboxes
      const enabled = new Set(c.enabled_modules || []);
      document.querySelectorAll('#companyForm input[name="module_key"]').forEach(cb => {
        cb.checked = enabled.has(cb.value);
      });

      // Hide admin creator when editing
      const adminContainer = document.getElementById("adminCreateContainer");
      if (adminContainer) adminContainer.style.display = "none";

      document.getElementById("companyModal").classList.add("show");
    }

    window.openDeactivateCompany = function(id) {
      const c = COMPANIES_DATA.find(item => item.id === id);
      if (!c) return;
      companyToDeactivate = c;
      document.getElementById("deactivateTargetName").textContent = `Deactivate ${c.name}?`;
      document.getElementById("deactivateModal").classList.add("show");
    };

    window.activateCompanyDirect = async function(id) {
      try {
        await apiPatch(`/companies/${id}/activate`);
        showToast("Company successfully activated");
        await loadData();
      } catch (err) {
        showToast(err.message || "Failed to activate company", "error");
      }
    };

    window.enterCompanyContextDirect = async function(id) {
      try {
        if (typeof Auth !== "undefined" && typeof Auth.switchCompany === "function") {
          await Auth.switchCompany(id);
        } else {
          window.location.hash = "#/dashboard";
        }
      } catch (err) {
        showToast(err.message || "Failed to enter company context", "error");
      }
    };

    function updateMetricCounts() {
      const total = COMPANIES_DATA.length;
      const active = COMPANIES_DATA.filter(c => c.status === "Active").length;
      const totalBanks = COMPANIES_DATA.reduce((acc, c) => acc + (c.bank_accounts_count || 0), 0);
      const totalImports = COMPANIES_DATA.reduce((acc, c) => acc + (c.statement_imports_count || 0), 0);
      const totalUsers = COMPANIES_DATA.reduce((acc, c) => acc + (c.users_count || 0), 0);

      const elTot = document.getElementById("kpiTotalCompanies");
      if (elTot) elTot.textContent = total;
      const elAct = document.getElementById("kpiActiveCompanies");
      if (elAct) elAct.textContent = active;
      const elBnk = document.getElementById("kpiBankAccounts");
      if (elBnk) elBnk.textContent = totalBanks;
      const elImp = document.getElementById("kpiImports");
      if (elImp) elImp.textContent = totalImports;
      const elUsr = document.getElementById("kpiUsers");
      if (elUsr) elUsr.textContent = totalUsers;
      const elSet = document.getElementById("kpiPendingSetup");
      if (elSet) elSet.textContent = total - active;
    }

    async function loadData() {
      try {
        const res = await apiGet('/companies');
        if (Array.isArray(res)) {
          COMPANIES_DATA = res.map(c => ({
            id: c.id,
            name: c.name,
            legal_name: c.display_name || c.name,
            reg_no: c.registration_number || "—",
            tax_no: c.tax_number || "—",
            country: c.country || "LK",
            country_name: c.country === "AU" ? "Australia" : (c.country === "LK" ? "Sri Lanka" : c.country),
            currency: c.base_currency || "LKR",
            bank_accounts_count: 0,
            statement_imports_count: 0,
            transactions_count: 0,
            users_count: c.users_count || 0,
            enabled_modules: Array.isArray(c.enabled_modules) ? c.enabled_modules : ALL_MODULES.map(m => m.key),
            status: c.is_active ? "Active" : "Inactive",
            timezone: c.timezone || "Asia/Colombo",
            last_activity: "Active"
          }));
        } else {
          COMPANIES_DATA = [];
        }
      } catch (e) {
        console.warn("Unable to load companies from API", e);
        COMPANIES_DATA = [];
      }
      renderTable();
      renderMatrix();
      updateMetricCounts();
    }

    function initPage() {
      loadData();

      // View Tab Switching
      const tabDir = document.getElementById("tabBtnDirectory");
      const tabMat = document.getElementById("tabBtnMatrix");
      const viewDir = document.getElementById("viewDirectory");
      const viewMat = document.getElementById("viewMatrix");

      if (tabDir && tabMat) {
        tabDir.addEventListener("click", () => {
          tabDir.classList.add("active");
          tabMat.classList.remove("active");
          if (viewDir) viewDir.style.display = "block";
          if (viewMat) viewMat.style.display = "none";
        });

        tabMat.addEventListener("click", () => {
          tabMat.classList.add("active");
          tabDir.classList.remove("active");
          if (viewDir) viewDir.style.display = "none";
          if (viewMat) viewMat.style.display = "block";
          renderMatrix();
        });
      }

      // Matrix Refresh Button
      const matRef = document.getElementById("matrixRefreshBtn");
      if (matRef) {
        matRef.addEventListener("click", () => {
          loadData();
          showToast("Matrix refreshed");
        });
      }

      // Preset buttons in modal
      const presetAll = document.getElementById("presetAllBtn");
      const presetStd = document.getElementById("presetStandardBtn");
      const presetClr = document.getElementById("presetClearBtn");

      if (presetAll) {
        presetAll.addEventListener("click", () => {
          document.querySelectorAll('#companyForm input[name="module_key"]').forEach(cb => cb.checked = true);
        });
      }
      if (presetStd) {
        presetStd.addEventListener("click", () => {
          document.querySelectorAll('#companyForm input[name="module_key"]').forEach(cb => {
            cb.checked = STANDARD_MODULES.includes(cb.value);
          });
        });
      }
      if (presetClr) {
        presetClr.addEventListener("click", () => {
          document.querySelectorAll('#companyForm input[name="module_key"]').forEach(cb => cb.checked = false);
        });
      }

      // Toggle Admin Fields
      const inpCreateAdmin = document.getElementById("inpCreateAdmin");
      const adminWrap = document.getElementById("adminFieldsWrap");
      if (inpCreateAdmin && adminWrap) {
        inpCreateAdmin.addEventListener("change", (e) => {
          adminWrap.style.display = e.target.checked ? "grid" : "none";
        });
      }

      // Search & Filters
      const searchInput = document.getElementById("searchInput");
      const statusFilter = document.getElementById("statusFilter");
      const countryFilter = document.getElementById("countryFilter");
      const currencyFilter = document.getElementById("currencyFilter");

      function applyFilters() {
        if (searchInput) currentFilters.search = searchInput.value.trim();
        if (statusFilter) currentFilters.status = statusFilter.value;
        if (countryFilter) currentFilters.country = countryFilter.value;
        if (currencyFilter) currentFilters.currency = currencyFilter.value;
        page = 1;
        renderTable();
      }

      if (searchInput) searchInput.addEventListener("input", applyFilters);
      if (statusFilter) statusFilter.addEventListener("change", applyFilters);
      if (countryFilter) countryFilter.addEventListener("change", applyFilters);
      if (currencyFilter) currencyFilter.addEventListener("change", applyFilters);

      const resetBtn = document.getElementById("resetBtn");
      if (resetBtn) {
        resetBtn.addEventListener("click", () => {
          if (searchInput) searchInput.value = "";
          if (statusFilter) statusFilter.value = "all";
          if (countryFilter) countryFilter.value = "all";
          if (currencyFilter) currencyFilter.value = "all";
          page = 1;
          applyFilters();
          showToast("Filters reset to default view");
        });
      }

      const prevBtn = document.getElementById("prevPageBtn");
      if (prevBtn) {
        prevBtn.addEventListener("click", () => {
          if (page > 1) {
            page--;
            renderTable();
          }
        });
      }

      const nextBtn = document.getElementById("nextPageBtn");
      if (nextBtn) {
        nextBtn.addEventListener("click", () => {
          const totalPages = Math.max(1, Math.ceil(totalFilteredCompaniesCount / pageSize));
          if (page < totalPages) {
            page++;
            renderTable();
          }
        });
      }

      const perPageSelect = document.getElementById("perPageSelect");
      if (perPageSelect) {
        perPageSelect.addEventListener("change", (e) => {
          pageSize = parseInt(e.target.value, 10) || 25;
          page = 1;
          renderTable();
        });
      }

      // Add Company Buttons
      const addCompanyBtn = document.getElementById("addCompanyBtn");
      if (addCompanyBtn) addCompanyBtn.addEventListener("click", openAddCompany);

      const emptyAddBtn = document.getElementById("emptyAddBtn");
      if (emptyAddBtn) emptyAddBtn.addEventListener("click", openAddCompany);

      // Modal Close Handlers
      const companyModal = document.getElementById("companyModal");
      const closeModalBtn = document.getElementById("closeModalBtn");
      const cancelModalBtn = document.getElementById("cancelModalBtn");
      if (closeModalBtn) closeModalBtn.addEventListener("click", () => companyModal.classList.remove("show"));
      if (cancelModalBtn) cancelModalBtn.addEventListener("click", () => companyModal.classList.remove("show"));

      // Company Form Submit
      let navigateAfterSave = false;
      const saveAndConfigBtn = document.getElementById("saveAndConfigBtn");
      const saveCompanyBtn = document.getElementById("saveCompanyBtn");
      if (saveAndConfigBtn) saveAndConfigBtn.addEventListener("click", () => { navigateAfterSave = true; });
      if (saveCompanyBtn) saveCompanyBtn.addEventListener("click", () => { navigateAfterSave = false; });

      const companyForm = document.getElementById("companyForm");
      if (companyForm) {
        companyForm.addEventListener("submit", async (e) => {
          e.preventDefault();
          const editId = document.getElementById("formCompanyId").value;
          const name = document.getElementById("inpName").value.trim();
          const legalName = document.getElementById("inpLegalName").value.trim();
          const regNo = document.getElementById("inpRegNo").value.trim();
          const taxNo = document.getElementById("inpTaxNo").value.trim();
          const country = document.getElementById("inpCountry").value;
          const currency = document.getElementById("inpCurrency").value;
          const fyMonth = parseInt(document.getElementById("inpFyStartMonth").value || "4");
          const timezone = document.getElementById("inpTimezone").value;

          // Selected modules
          const selectedModules = [];
          document.querySelectorAll('#companyForm input[name="module_key"]:checked').forEach(cb => {
            selectedModules.push(cb.value);
          });

          // Optional Admin
          const createAdmin = document.getElementById("inpCreateAdmin") && document.getElementById("inpCreateAdmin").checked;
          const adminName = createAdmin ? (document.getElementById("inpAdminName").value.trim() || null) : null;
          const adminEmail = createAdmin ? (document.getElementById("inpAdminEmail").value.trim() || null) : null;
          const adminPassword = createAdmin ? (document.getElementById("inpAdminPassword").value || null) : null;
          const adminPhone = createAdmin ? (document.getElementById("inpAdminPhone").value.trim() || null) : null;

          if (createAdmin && (!adminEmail || !adminPassword || adminPassword.length < 8)) {
            alert("Please provide a valid Admin Email and Password (at least 8 characters).");
            return;
          }

          try {
            if (editId) {
              await apiPut(`/companies/${editId}`, {
                name: name,
                display_name: legalName || name,
                registration_number: regNo || null,
                tax_number: taxNo || null,
                country: country,
                base_currency: currency,
                timezone: timezone
              });

              // Update modules if edited
              await apiPut(`/companies/${editId}/modules`, { modules: selectedModules });
              showToast(`Updated company "${name}"`);
              companyModal.classList.remove("show");
              await loadData();
              if (navigateAfterSave) {
                window.location.hash = `#/companies/${editId}`;
              }
            } else {
              const payload = {
                name: name,
                display_name: legalName || name,
                registration_number: regNo || null,
                tax_number: taxNo || null,
                country: country,
                base_currency: currency,
                financial_year_start_month: fyMonth,
                financial_year_start_day: 1,
                timezone: timezone,
                enabled_modules: selectedModules
              };

              if (createAdmin) {
                payload.admin_name = adminName;
                payload.admin_email = adminEmail;
                payload.admin_password = adminPassword;
                payload.admin_phone = adminPhone;
              }

              const created = await apiPost('/companies', payload);
              showToast(`Created company "${name}" successfully!`);
              companyModal.classList.remove("show");
              await loadData();

              if (created && created.id) {
                if (window.AppContext) {
                  window.AppContext.currentCompanyId = created.id;
                  window.AppContext.currentCompany = created;
                }
                if (typeof Auth !== "undefined" && typeof Auth.fetchCurrentUser === "function") {
                  Auth.fetchCurrentUser().catch(() => {});
                }
              }

              if (navigateAfterSave && created && created.id) {
                window.location.hash = `#/companies/${created.id}`;
              }
            }
          } catch (err) {
            console.error("Failed to save company:", err);
            showToast(err.message || "Failed to save company", "error");
          }
        });
      }

      // Deactivate Modal Handlers
      const deactivateModal = document.getElementById("deactivateModal");
      const closeDeactivateModalBtn = document.getElementById("closeDeactivateModalBtn");
      const cancelDeactivateBtn = document.getElementById("cancelDeactivateBtn");
      const confirmDeactivateBtn = document.getElementById("confirmDeactivateBtn");

      if (closeDeactivateModalBtn) closeDeactivateModalBtn.addEventListener("click", () => deactivateModal.classList.remove("show"));
      if (cancelDeactivateBtn) cancelDeactivateBtn.addEventListener("click", () => deactivateModal.classList.remove("show"));

      if (confirmDeactivateBtn) {
        confirmDeactivateBtn.addEventListener("click", async () => {
          if (companyToDeactivate) {
            try {
              await apiPatch(`/companies/${companyToDeactivate.id}/deactivate`);
              showToast(`Deactivated ${companyToDeactivate.name}. Records preserved.`);
              deactivateModal.classList.remove("show");
              await loadData();
            } catch (err) {
              showToast(err.message || "Failed to deactivate company", "error");
            }
          }
        });
      }

      // Mobile Menu
      const menuBtn = document.getElementById("menuBtn");
      if (menuBtn) {
        menuBtn.addEventListener("click", () => document.body.classList.toggle("menu-open"));
      }

      // Keyboard Shortcuts
      document.addEventListener("keydown", (e) => {
        if (e.key === "Escape") {
          companyModal.classList.remove("show");
          deactivateModal.classList.remove("show");
          exportMenu.classList.remove("show");
        }
        if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
          e.preventDefault();
          const sInp = document.getElementById("searchInput");
          if (sInp) sInp.focus();
        }
      });
    }

    if (document.readyState === "loading") {
      document.addEventListener("DOMContentLoaded", initPage);
    }
  // --- Original Page Logic End ---

  async function init(params = {}) {
    console.log("[PageController] Initializing companies with params:", params);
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
    console.log("[PageController] Destroying companies");
    while (_activeCleanup.length > 0) {
      const cleanup = _activeCleanup.pop();
      try { cleanup(); } catch (e) { console.warn(e); }
    }
  }

  window.PageControllers = window.PageControllers || {};
  window.PageControllers["companies"] = { init, destroy };

  if (typeof module !== "undefined" && module.exports) {
    module.exports = { init, destroy };
  }
})();
