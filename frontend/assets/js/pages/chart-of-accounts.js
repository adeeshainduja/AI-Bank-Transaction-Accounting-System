/**
 * Page Controller for Chart of Accounts
 * Route: #chart-of-accounts
 */

(function () {
  "use strict";

  let _activeCleanup = [];

  function registerCleanup(fn) {
    if (typeof fn === "function") _activeCleanup.push(fn);
  }

  // Live Chart of Accounts loaded from API
  let accountsData = [];
  let currentView = "tree"; // 'tree' or 'table'
  let currentFilterChip = null;
  let selectedAccountIds = new Set();
  let activeDropdownAccountId = null;
  let editingAccountId = null;

  function escapeHtml(str) {
    if (!str) return "";
    return String(str)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function showToast(msg) {
    const toastNotification = document.getElementById("toastNotification");
    const toastMessage = document.getElementById("toastMessage");
    if (!toastNotification || !toastMessage) return;
    toastMessage.textContent = msg;
    toastNotification.classList.add("show");
    setTimeout(() => toastNotification.classList.remove("show"), 3200);
  }

  function getActiveCompanyId() {
    if (typeof Auth !== "undefined" && typeof Auth.getActiveCompanyId === "function") {
      const cid = Auth.getActiveCompanyId();
      if (cid) return cid;
    }
    if (window.AppContext && window.AppContext.currentCompanyId) {
      return window.AppContext.currentCompanyId;
    }
    return null;
  }

  function getActiveCompanyName() {
    if (typeof Auth !== "undefined" && typeof Auth.getCurrentCompany === "function") {
      const c = Auth.getCurrentCompany();
      if (c && c.name) return c.name;
    }
    if (window.AppContext && window.AppContext.currentCompanyName) {
      return window.AppContext.currentCompanyName;
    }
    return null;
  }

  function updateMetrics() {
    const assets = accountsData.filter((a) => a.type === "ASSET").length;
    const liabilities = accountsData.filter((a) => a.type === "LIABILITY").length;
    const equity = accountsData.filter((a) => a.type === "EQUITY").length;
    const income = accountsData.filter((a) => a.type === "INCOME").length;
    const expenses = accountsData.filter((a) => a.type === "EXPENSE").length;

    const elTotal = document.getElementById("metricTotal");
    const elAssets = document.getElementById("metricAssets");
    const elLiabilities = document.getElementById("metricLiabilities");
    const elEquity = document.getElementById("metricEquity");
    const elIncome = document.getElementById("metricIncome");
    const elExpenses = document.getElementById("metricExpenses");

    if (elTotal) elTotal.textContent = accountsData.length;
    if (elAssets) elAssets.textContent = assets;
    if (elLiabilities) elLiabilities.textContent = liabilities;
    if (elEquity) elEquity.textContent = equity;
    if (elIncome) elIncome.textContent = income;
    if (elExpenses) elExpenses.textContent = expenses;

    const active = accountsData.filter((a) => a.status === "ACTIVE").length;
    const inactive = accountsData.filter((a) => a.status === "INACTIVE").length;
    const suggested = accountsData.filter((a) => a.status === "SUGGESTED").length;

    const stripActive = document.getElementById("stripActiveCount");
    const stripInactive = document.getElementById("stripInactiveCount");
    const stripSuggested = document.getElementById("stripSuggestedCount");

    if (stripActive) stripActive.textContent = active;
    if (stripInactive) stripInactive.textContent = inactive;
    if (stripSuggested) stripSuggested.textContent = suggested;

    const scopeEl = document.getElementById("scopeCompanyName");
    if (scopeEl) {
      const cname = getActiveCompanyName();
      scopeEl.textContent = cname ? cname : (getActiveCompanyId() ? `Company #${getActiveCompanyId()}` : "No company selected");
    }
  }

  function populateParentSelect(excludeAccountId = null) {
    const parentSelect = document.getElementById("formParent");
    if (!parentSelect) return;

    parentSelect.innerHTML = '<option value="">-- Top Level (No Parent) --</option>';
    accountsData.forEach((a) => {
      if (excludeAccountId && a.id === excludeAccountId) return;
      const opt = document.createElement("option");
      opt.value = a.id;
      opt.textContent = `${a.code} · ${a.name} (${a.type})`;
      parentSelect.appendChild(opt);
    });
  }

  function getFilteredAccounts() {
    const accountSearch = document.getElementById("accountSearch");
    const typeFilter = document.getElementById("typeFilter");
    const statusFilter = document.getElementById("statusFilter");
    const parentFilter = document.getElementById("parentFilter");
    const usageFilter = document.getElementById("usageFilter");

    const query = accountSearch ? (accountSearch.value || "").trim().toLowerCase() : "";
    const type = typeFilter ? typeFilter.value : "all";
    const status = statusFilter ? statusFilter.value : "all";
    const parent = parentFilter ? parentFilter.value : "all";
    const usage = usageFilter ? usageFilter.value : "all";

    return accountsData.filter((a) => {
      if (query) {
        const matchQuery =
          a.code.toLowerCase().includes(query) ||
          a.name.toLowerCase().includes(query) ||
          (a.parent && String(a.parent).toLowerCase().includes(query));
        if (!matchQuery) return false;
      }

      if (type !== "all" && a.type !== type) return false;
      if (status !== "all" && a.status !== status) return false;

      if (parent !== "all") {
        if (String(a.parentId) !== parent && a.parent !== parent) return false;
      }

      if (usage !== "all") {
        if (usage === "transactions" && a.txnCount === 0) return false;
        if (usage === "rules" && a.rulesCount === 0) return false;
        if (usage === "bank" && a.bankAccountsCount === 0) return false;
        if (usage === "unused" && (a.txnCount > 0 || a.rulesCount > 0 || a.bankAccountsCount > 0)) return false;
      }

      if (currentFilterChip) {
        if (["ASSET", "LIABILITY", "INCOME", "EXPENSE"].includes(currentFilterChip)) {
          if (a.type !== currentFilterChip) return false;
        } else if (currentFilterChip === "bank_accounts") {
          if (a.bankAccountsCount === 0 && a.code !== "1100") return false;
        } else if (currentFilterChip === "frequent") {
          if (a.txnCount < 15) return false;
        } else if (currentFilterChip === "suggested") {
          if (a.status !== "SUGGESTED") return false;
        } else if (currentFilterChip === "unused") {
          if (a.txnCount > 0 || a.rulesCount > 0) return false;
        }
      }

      return true;
    });
  }

  function updateBulkBar() {
    const bulkBar = document.getElementById("bulkBar");
    const bulkCount = document.getElementById("bulkCount");
    const selectAllCheckbox = document.getElementById("selectAllCheckbox");
    if (!bulkBar || !bulkCount) return;

    const count = selectedAccountIds.size;
    if (count > 0 && currentView === "table") {
      bulkBar.classList.add("show");
      bulkCount.textContent = `${count} account${count > 1 ? "s" : ""} selected`;
    } else {
      bulkBar.classList.remove("show");
    }

    if (selectAllCheckbox) {
      const filtered = getFilteredAccounts();
      selectAllCheckbox.checked = count > 0 && count === filtered.length;
    }
  }

  function renderViews() {
    const treeViewContainer = document.getElementById("treeViewContainer");
    const tableViewContainer = document.getElementById("tableViewContainer");
    const emptyState = document.getElementById("emptyState");
    if (!treeViewContainer || !tableViewContainer || !emptyState) return;

    const companyId = getActiveCompanyId();
    if (!companyId) {
      treeViewContainer.style.display = "none";
      tableViewContainer.style.display = "none";
      emptyState.classList.add("show");
      emptyState.innerHTML = `
        <div class="empty-icon"><span class="material-symbols-outlined">domain_disabled</span></div>
        <h3>No Company Selected</h3>
        <p>Create or select a company before configuring the Chart of Accounts.</p>
        <a href="#/companies" class="btn btn-primary" style="margin-top:12px;display:inline-flex;align-items:center;gap:6px;">Go to Companies</a>
      `;
      updateBulkBar();
      return;
    }

    const filtered = getFilteredAccounts();
    if (filtered.length === 0) {
      treeViewContainer.style.display = "none";
      tableViewContainer.style.display = "none";
      emptyState.classList.add("show");
      emptyState.innerHTML = `
        <div class="empty-icon"><span class="material-symbols-outlined">search_off</span></div>
        <h3>No matching accounts found</h3>
        <p>${accountsData.length === 0 ? "No accounts have been created yet. Click Create Account or Import COA to begin." : "No accounts matched your current search filters."}</p>
        ${accountsData.length > 0 ? '<button class="btn btn-secondary" id="emptyResetBtn" type="button">Clear Filters</button>' : ''}
      `;
      const btn = document.getElementById("emptyResetBtn");
      if (btn) btn.onclick = resetFilters;
    } else {
      emptyState.classList.remove("show");
      if (currentView === "tree") {
        treeViewContainer.style.display = "block";
        tableViewContainer.style.display = "none";
        renderTreeView(filtered);
      } else {
        treeViewContainer.style.display = "none";
        tableViewContainer.style.display = "block";
        renderTableView(filtered);
      }
    }
    updateBulkBar();
  }

  function renderTreeView(filtered) {
    const treeViewContainer = document.getElementById("treeViewContainer");
    if (!treeViewContainer) return;
    treeViewContainer.innerHTML = "";
    const filteredIds = new Set(filtered.map((a) => a.id));

    const typeGroups = [
      { key: "ASSET", title: "1000 · Assets", color: "type-asset" },
      { key: "LIABILITY", title: "2000 · Liabilities", color: "type-liability" },
      { key: "EQUITY", title: "3000 · Equity", color: "type-equity" },
      { key: "INCOME", title: "4000 · Income", color: "type-income" },
      { key: "EXPENSE", title: "6000 · Expenses", color: "type-expense" },
    ];

    typeGroups.forEach((tg) => {
      const groupAccounts = accountsData.filter((a) => a.type === tg.key && filteredIds.has(a.id));
      if (groupAccounts.length === 0) return;

      const groupDiv = document.createElement("div");
      groupDiv.className = "tree-group expanded";

      const countLabel = `${groupAccounts.length} account${groupAccounts.length > 1 ? "s" : ""}`;

      groupDiv.innerHTML = `
        <div class="tree-group-header">
          <div class="tree-group-title">
            <span class="material-symbols-outlined tree-toggle-icon">chevron_right</span>
            <span>${tg.title}</span>
            <span class="type-badge ${tg.color}">${tg.key}</span>
          </div>
          <div style="font-size:10px;color:var(--muted)">${countLabel}</div>
        </div>
        <div class="tree-node-list"></div>
      `;

      const listDiv = groupDiv.querySelector(".tree-node-list");

      groupAccounts.forEach((acc) => {
        const row = document.createElement("div");
        const indentClass = acc.level === 2 ? "tree-indent-2" : acc.level === 1 ? "tree-indent-1" : "";
        row.className = `tree-node-row ${indentClass}`;

        const directBadge = acc.directMapping
          ? `<span class="mapping-badge direct" title="Classifications can map directly to this account">Direct</span>`
          : `<span class="mapping-badge" title="Summary Header Account">Header</span>`;

        let statusClass = "active";
        if (acc.status === "INACTIVE") statusClass = "inactive";
        if (acc.status === "SUGGESTED") statusClass = "suggested";

        let usageText = "";
        if (acc.txnCount > 0) usageText += `${acc.txnCount} txns`;
        if (acc.rulesCount > 0) usageText += (usageText ? " • " : "") + `${acc.rulesCount} rule`;
        if (!usageText) usageText = "Unused";

        row.innerHTML = `
          <div class="tree-node-left">
            <span class="tree-code">${acc.code}</span>
            <a href="#/account-detail?code=${acc.code}" class="tree-name" title="View account detail">${escapeHtml(acc.name)}</a>
            ${directBadge}
          </div>
          <div class="tree-node-meta">
            <span style="font-size:10px;color:var(--muted)">${usageText}</span>
            <span class="status-pill ${statusClass}">&bull; ${acc.status}</span>
            <button type="button" class="action-icon-btn row-more-btn" data-id="${acc.id}" title="Account options">
              <span class="material-symbols-outlined" style="font-size:16px">more_vert</span>
            </button>
          </div>
        `;
        listDiv.appendChild(row);
      });

      // Expand/collapse toggle
      groupDiv.querySelector(".tree-group-header").addEventListener("click", () => {
        groupDiv.classList.toggle("expanded");
      });

      treeViewContainer.appendChild(groupDiv);
    });
  }

  function renderTableView(filtered) {
    const coaTableBody = document.getElementById("coaTableBody");
    const summaryEl = document.getElementById("tablePaginationSummary");
    if (!coaTableBody) return;

    coaTableBody.innerHTML = "";
    filtered.forEach((acc) => {
      const tr = document.createElement("tr");
      const isChecked = selectedAccountIds.has(acc.id);
      const typeClass = `type-${acc.type.toLowerCase()}`;
      const statusClass = acc.status.toLowerCase();

      tr.innerHTML = `
        <td class="center">
          <input type="checkbox" class="checkbox row-checkbox" data-id="${acc.id}" ${isChecked ? "checked" : ""}>
        </td>
        <td class="mono" style="font-weight:700">
          <a href="#/account-detail?code=${acc.code}" style="color:var(--text)">${acc.code}</a>
        </td>
        <td>
          <a href="#/account-detail?code=${acc.code}" style="font-weight:600;color:var(--text)">${escapeHtml(acc.name)}</a>
        </td>
        <td style="color:var(--muted);font-size:10px">
          ${acc.parent ? escapeHtml(acc.parent) : "— (Root)"}
        </td>
        <td>
          <span class="type-badge ${typeClass}">${acc.type}</span>
        </td>
        <td>
          <span class="status-pill ${statusClass}">&bull; ${acc.status}</span>
        </td>
        <td class="center mono">
          ${acc.bankAccountsCount > 0 ? `<strong>${acc.bankAccountsCount}</strong>` : "0"}
        </td>
        <td class="right mono" style="font-weight:600">
          ${acc.txnCount}
        </td>
        <td class="center mono">
          ${acc.rulesCount > 0 ? `<strong style="color:var(--blue)">${acc.rulesCount}</strong>` : "0"}
        </td>
        <td style="color:var(--muted);font-size:10px">
          ${acc.lastUsed}
        </td>
        <td class="center">
          <div class="action-btn-group">
            <a href="#/account-detail?code=${acc.code}" class="action-btn">View</a>
            <button type="button" class="action-icon-btn row-more-btn" data-id="${acc.id}" title="Options">
              <span class="material-symbols-outlined" style="font-size:16px">more_vert</span>
            </button>
          </div>
        </td>
      `;
      coaTableBody.appendChild(tr);
    });

    if (summaryEl) {
      summaryEl.textContent = `Showing 1–${filtered.length} of ${accountsData.length} accounts`;
    }
  }

  function resetFilters() {
    const accountSearch = document.getElementById("accountSearch");
    const typeFilter = document.getElementById("typeFilter");
    const statusFilter = document.getElementById("statusFilter");
    const parentFilter = document.getElementById("parentFilter");
    const usageFilter = document.getElementById("usageFilter");

    if (accountSearch) accountSearch.value = "";
    if (typeFilter) typeFilter.value = "all";
    if (statusFilter) statusFilter.value = "all";
    if (parentFilter) parentFilter.value = "all";
    if (usageFilter) usageFilter.value = "all";
    currentFilterChip = null;

    document.querySelectorAll("#quickChips .chip").forEach((b) => b.classList.remove("active"));
    document.querySelectorAll("#metricsStrip .summary-card").forEach((c) => c.classList.remove("active-metric"));
    const allCard = document.querySelector('#metricsStrip .summary-card[data-filter="all"]');
    if (allCard) allCard.classList.add("active-metric");

    selectedAccountIds.clear();
    renderViews();
    showToast("Filters reset");
  }

  function openCreateAccountModal() {
    const companyId = getActiveCompanyId();
    if (!companyId) {
      alert("Please create or select a company before creating Chart of Accounts entries.");
      return;
    }

    editingAccountId = null;
    const modal = document.getElementById("accountModal");
    const modalTitle = document.getElementById("modalTitle");
    const form = document.getElementById("accountForm");
    const errBox = document.getElementById("accountModalError");

    if (modalTitle) modalTitle.textContent = "Create Chart of Accounts Record";
    if (form) form.reset();
    if (errBox) {
      errBox.style.display = "none";
      errBox.textContent = "";
    }

    populateParentSelect(null);

    const directCheck = document.getElementById("formAllowDirectMapping");
    const activeCheck = document.getElementById("formActive");
    const formType = document.getElementById("formType");
    const formNormal = document.getElementById("formNormalBalance");

    if (directCheck) directCheck.checked = true;
    if (activeCheck) activeCheck.checked = true;
    if (formType) formType.value = "EXPENSE";
    if (formNormal) formNormal.value = "DEBIT";

    if (modal) modal.classList.add("show");
    const codeInput = document.getElementById("formCode");
    if (codeInput) codeInput.focus();
  }

  function openEditAccountModal(id) {
    const acc = accountsData.find((x) => x.id === id);
    if (!acc) return;

    editingAccountId = id;
    const modal = document.getElementById("accountModal");
    const modalTitle = document.getElementById("modalTitle");
    const errBox = document.getElementById("accountModalError");

    if (modalTitle) modalTitle.textContent = `Edit Account: ${acc.code} · ${acc.name}`;
    if (errBox) {
      errBox.style.display = "none";
      errBox.textContent = "";
    }

    populateParentSelect(id);

    const formCode = document.getElementById("formCode");
    const formName = document.getElementById("formName");
    const formType = document.getElementById("formType");
    const formParent = document.getElementById("formParent");
    const formNormal = document.getElementById("formNormalBalance");
    const formDirect = document.getElementById("formAllowDirectMapping");
    const formActive = document.getElementById("formActive");
    const formDesc = document.getElementById("formDescription");

    if (formCode) formCode.value = acc.code;
    if (formName) formName.value = acc.name;
    if (formType) formType.value = acc.type;
    if (formParent) formParent.value = acc.parentId || "";
    if (formNormal) formNormal.value = acc.normal;
    if (formDirect) formDirect.checked = acc.directMapping;
    if (formActive) formActive.checked = acc.status === "ACTIVE";
    if (formDesc) formDesc.value = acc.description || "";

    if (modal) modal.classList.add("show");
  }

  function openDeactivateModal(id) {
    const acc = accountsData.find((x) => x.id === id);
    if (!acc) return;

    const modal = document.getElementById("deactivateModal");
    const title = document.getElementById("deactivateTitle");
    const depBox = document.getElementById("deactivateDependencyBox");
    const depList = document.getElementById("deactivateDependenciesList");

    if (title) title.textContent = `Deactivate ${acc.code} · ${acc.name}?`;
    if (depList) depList.innerHTML = "";

    if (depBox) {
      if (acc.txnCount > 0 || acc.rulesCount > 0 || acc.bankAccountsCount > 0) {
        depBox.style.display = "block";
        if (acc.txnCount > 0 && depList) depList.innerHTML += `<li>${acc.txnCount} historical transactions</li>`;
        if (acc.rulesCount > 0 && depList) depList.innerHTML += `<li>${acc.rulesCount} active classification rules</li>`;
        if (acc.bankAccountsCount > 0 && depList) depList.innerHTML += `<li>${acc.bankAccountsCount} linked bank account</li>`;
      } else {
        depBox.style.display = "none";
      }
    }

    if (modal) modal.classList.add("show");
  }

  function duplicateAccount(id) {
    const src = accountsData.find((x) => x.id === id);
    if (!src) return;
    openCreateAccountModal();

    const formCode = document.getElementById("formCode");
    const formName = document.getElementById("formName");
    const formType = document.getElementById("formType");
    const formParent = document.getElementById("formParent");
    const formNormal = document.getElementById("formNormalBalance");
    const formDirect = document.getElementById("formAllowDirectMapping");

    if (formCode) formCode.value = "";
    if (formName) formName.value = `${src.name} (Copy)`;
    if (formType) formType.value = src.type;
    if (formParent) formParent.value = src.parentId || "";
    if (formNormal) formNormal.value = src.normal;
    if (formDirect) formDirect.checked = src.directMapping;
  }

  async function saveAccount(createAnother) {
    const codeEl = document.getElementById("formCode");
    const nameEl = document.getElementById("formName");
    const typeEl = document.getElementById("formType");
    const parentEl = document.getElementById("formParent");
    const normalEl = document.getElementById("formNormalBalance");
    const directEl = document.getElementById("formAllowDirectMapping");
    const activeEl = document.getElementById("formActive");
    const descEl = document.getElementById("formDescription");
    const errBox = document.getElementById("accountModalError");
    const saveBtn = document.getElementById("modalSaveBtn");

    const code = codeEl ? codeEl.value.trim() : "";
    const name = nameEl ? nameEl.value.trim() : "";
    const type = typeEl ? typeEl.value : "EXPENSE";
    const parentIdVal = parentEl ? parentEl.value : "";
    const normal = normalEl ? normalEl.value : "DEBIT";
    const directMapping = directEl ? directEl.checked : true;
    const isActive = activeEl ? activeEl.checked : true;
    const description = descEl ? descEl.value.trim() : "";

    if (errBox) {
      errBox.style.display = "none";
      errBox.textContent = "";
    }

    // Validation
    if (!code || !name) {
      if (errBox) {
        errBox.textContent = "Account Code and Account Name are required.";
        errBox.style.display = "block";
      } else {
        alert("Account Code and Account Name are required.");
      }
      return;
    }

    // Duplicate check client-side
    const duplicate = accountsData.find((a) => a.code === code && a.id !== editingAccountId);
    if (duplicate) {
      const msg = `Account Code ${code} already exists (${duplicate.name}). Account codes must be unique.`;
      if (errBox) {
        errBox.textContent = msg;
        errBox.style.display = "block";
      } else {
        alert(msg);
      }
      return;
    }

    const companyId = getActiveCompanyId();
    if (!companyId) {
      alert("Please create or select a company first.");
      return;
    }

    const payload = {
      company_id: parseInt(companyId, 10),
      account_code: code,
      account_name: name,
      account_type: type,
      parent_account_id: parentIdVal ? parseInt(parentIdVal, 10) : null,
      normal_balance: normal,
      is_active: isActive,
      status: isActive ? "ACTIVE" : "INACTIVE",
      description: description || null,
    };

    if (saveBtn) {
      saveBtn.disabled = true;
      saveBtn.textContent = "Saving...";
    }

    try {
      if (editingAccountId) {
        if (typeof apiPut === "function") {
          await apiPut(`/chart-of-accounts/${editingAccountId}`, payload);
        }
        showToast(`Account ${code} · ${name} updated.`);
      } else {
        if (typeof apiPost === "function") {
          await apiPost("/chart-of-accounts", payload);
        }
        showToast(`Account ${code} · ${name} created successfully.`);
      }

      await loadData();

      if (createAnother) {
        if (codeEl) codeEl.value = "";
        if (nameEl) nameEl.value = "";
        if (codeEl) codeEl.focus();
        editingAccountId = null;
      } else {
        const modal = document.getElementById("accountModal");
        if (modal) modal.classList.remove("show");
      }
    } catch (err) {
      console.error("[COA] Failed to save account:", err);
      const errMsg = err?.message || err?.detail || "Failed to save Chart of Accounts entry.";
      if (errBox) {
        errBox.textContent = errMsg;
        errBox.style.display = "block";
      } else {
        alert(errMsg);
      }
    } finally {
      if (saveBtn) {
        saveBtn.disabled = false;
        saveBtn.textContent = "Save Account";
      }
    }
  }

  function openImportCOAModal() {
    const companyId = getActiveCompanyId();
    if (!companyId) {
      alert("Please create or select a company before importing Chart of Accounts.");
      return;
    }

    const modal = document.getElementById("importCOAModal");
    const form = document.getElementById("importCOAForm");
    const alertBox = document.getElementById("importValidationAlert");
    const resultBox = document.getElementById("importResultBox");
    const fileInput = document.getElementById("coaImportFile");
    const submitBtn = document.getElementById("importSubmitBtn");

    if (form) form.reset();
    if (fileInput) fileInput.value = "";
    if (alertBox) {
      alertBox.style.display = "none";
      alertBox.textContent = "";
    }
    if (resultBox) resultBox.style.display = "none";
    if (submitBtn) {
      submitBtn.disabled = false;
      submitBtn.innerHTML = '<span class="material-symbols-outlined" style="font-size:15px;">upload</span>Import Accounts';
    }

    if (modal) modal.classList.add("show");
  }

  async function handleDownloadTemplate() {
    const baseUrl = typeof API_BASE_URL !== "undefined" ? API_BASE_URL : "http://127.0.0.1:8000/api/v1";
    const templateUrl = `${baseUrl}/chart-of-accounts/template`;

    try {
      const token = localStorage.getItem("ai_accounting_access_token");
      const headers = {};
      if (token) headers["Authorization"] = `Bearer ${token}`;

      const res = await fetch(templateUrl, { headers });
      if (!res.ok) throw new Error("Template download request failed");

      const blob = await res.blob();
      const blobUrl = window.URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = blobUrl;
      a.download = "chart_of_accounts_template.csv";
      document.body.appendChild(a);
      a.click();
      window.URL.revokeObjectURL(blobUrl);
      a.remove();
      showToast("Template downloaded");
    } catch (err) {
      console.warn("API template download fallback to client generation:", err);
      const fallbackCsv =
        "account_code,account_name,account_type,parent_account_code,normal_balance,description,status\n" +
        "1000,Current Assets,ASSET,,DEBIT,Operational assets,ACTIVE\n" +
        "1010,Operating Bank Account,ASSET,1000,DEBIT,Primary commercial bank account,ACTIVE\n" +
        "1200,Accounts Receivable,ASSET,1000,DEBIT,Customer trade receivables,ACTIVE\n" +
        "2000,Current Liabilities,LIABILITY,,CREDIT,Short-term financial obligations,ACTIVE\n" +
        "2100,Accounts Payable,LIABILITY,2000,CREDIT,Vendor trade payables,ACTIVE\n" +
        "3000,Share Capital,EQUITY,,CREDIT,Owner / shareholder capital,ACTIVE\n" +
        "4000,Sales Revenue,INCOME,,CREDIT,Primary operating income,ACTIVE\n" +
        "6000,Operating Expenses,EXPENSE,,DEBIT,General & administrative expenses,ACTIVE\n" +
        "6100,Bank & Processing Fees,EXPENSE,6000,DEBIT,Bank transaction charges,ACTIVE\n";
      const blob = new Blob([fallbackCsv], { type: "text/csv;charset=utf-8;" });
      const blobUrl = window.URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = blobUrl;
      a.download = "chart_of_accounts_template.csv";
      document.body.appendChild(a);
      a.click();
      window.URL.revokeObjectURL(blobUrl);
      a.remove();
      showToast("Template downloaded");
    }
  }

  async function handleImportSubmit(e) {
    if (e && e.preventDefault) e.preventDefault();

    const companyId = getActiveCompanyId();
    if (!companyId) {
      alert("Please select a company first.");
      return;
    }

    const fileInput = document.getElementById("coaImportFile");
    const alertBox = document.getElementById("importValidationAlert");
    const resultBox = document.getElementById("importResultBox");
    const submitBtn = document.getElementById("importSubmitBtn");
    const errorsList = document.getElementById("importErrorsList");

    if (alertBox) {
      alertBox.style.display = "none";
      alertBox.textContent = "";
    }
    if (resultBox) resultBox.style.display = "none";

    const file = fileInput?.files?.[0];
    if (!file) {
      if (alertBox) {
        alertBox.textContent = "Please select a file to import (.csv, .xlsx, or .xls).";
        alertBox.style.background = "#fef3f2";
        alertBox.style.color = "#b42318";
        alertBox.style.display = "block";
      }
      return;
    }

    // Check extension
    const validExtensions = [".csv", ".xlsx", ".xls"];
    const fileName = file.name.toLowerCase();
    const isValidExt = validExtensions.some((ext) => fileName.endsWith(ext));
    if (!isValidExt) {
      if (alertBox) {
        alertBox.textContent = "Invalid file type. Supported formats are .csv, .xlsx, and .xls.";
        alertBox.style.background = "#fef3f2";
        alertBox.style.color = "#b42318";
        alertBox.style.display = "block";
      }
      return;
    }

    // Check file size (max 10MB)
    if (file.size > 10 * 1024 * 1024) {
      if (alertBox) {
        alertBox.textContent = "File size exceeds 10MB limit.";
        alertBox.style.background = "#fef3f2";
        alertBox.style.color = "#b42318";
        alertBox.style.display = "block";
      }
      return;
    }

    const formData = new FormData();
    formData.append("company_id", companyId);
    formData.append("file", file);

    if (submitBtn) {
      submitBtn.disabled = true;
      submitBtn.innerHTML = '<span class="material-symbols-outlined" style="font-size:15px;">hourglass_top</span>Importing...';
    }

    try {
      if (typeof apiUpload !== "function") {
        throw new Error("apiUpload helper is not available.");
      }

      const res = await apiUpload("/chart-of-accounts/import", formData);
      console.log("[COA] Import response:", res);

      // Render summary
      const totalRows = res.total_rows || 0;
      const imported = res.imported || 0;
      const skipped = res.skipped || 0;
      const failed = res.failed || 0;

      const elTotal = document.getElementById("importTotalRows");
      const elSuccess = document.getElementById("importSuccessCount");
      const elSkipped = document.getElementById("importSkippedCount");
      const elFailed = document.getElementById("importFailedCount");

      if (elTotal) elTotal.textContent = totalRows;
      if (elSuccess) elSuccess.textContent = imported;
      if (elSkipped) elSkipped.textContent = skipped;
      if (elFailed) elFailed.textContent = failed;

      if (errorsList) {
        errorsList.innerHTML = "";
        if (Array.isArray(res.errors) && res.errors.length > 0) {
          res.errors.forEach((err) => {
            const item = document.createElement("div");
            item.style.padding = "2px 0";
            item.textContent = `• Row ${err.row || "?"}${err.account_code ? ` [${err.account_code}]` : ""}: ${err.reason || err.error || "Validation error"}`;
            errorsList.appendChild(item);
          });
        }
      }

      if (resultBox) resultBox.style.display = "block";

      if (imported > 0) {
        showToast(`Successfully imported ${imported} accounts.`);
        await loadData();
      }

      if (failed === 0 && imported > 0) {
        if (alertBox) {
          alertBox.textContent = `All ${imported} accounts imported successfully!`;
          alertBox.style.background = "#ecfdf3";
          alertBox.style.color = "#067647";
          alertBox.style.display = "block";
        }
      }
    } catch (err) {
      console.error("[COA] Import error:", err);
      const errMsg = err?.message || err?.detail || "Import failed. Please check the file format.";
      if (alertBox) {
        alertBox.textContent = errMsg;
        alertBox.style.background = "#fef3f2";
        alertBox.style.color = "#b42318";
        alertBox.style.display = "block";
      }
    } finally {
      if (submitBtn) {
        submitBtn.disabled = false;
        submitBtn.innerHTML = '<span class="material-symbols-outlined" style="font-size:15px;">upload</span>Import Accounts';
      }
    }
  }

  async function loadData() {
    try {
      const companyId = getActiveCompanyId();
      if (!companyId) {
        accountsData = [];
        updateMetrics();
        renderViews();
        return;
      }

      if (typeof apiGet === "function") {
        const res = await apiGet(`/chart-of-accounts?company_id=${companyId}`);
        if (Array.isArray(res)) {
          // Build lookup for parent code display
          const accountMap = new Map();
          res.forEach((a) => accountMap.set(a.id, a));

          accountsData = res.map((a) => {
            const parentObj = a.parent_account_id ? accountMap.get(a.parent_account_id) : null;
            const parentLabel = parentObj ? `${parentObj.account_code} · ${parentObj.account_name}` : null;

            return {
              id: a.id,
              code: a.account_code,
              name: a.account_name,
              type: a.account_type,
              parentId: a.parent_account_id || null,
              parent: parentLabel,
              level: a.parent_account_id ? 1 : 0,
              status: a.is_active ? (a.status || "ACTIVE") : "INACTIVE",
              normal: a.normal_balance || (["ASSET", "EXPENSE"].includes(a.account_type) ? "DEBIT" : "CREDIT"),
              directMapping: true,
              description: a.description || "",
              txnCount: 0,
              rulesCount: 0,
              bankAccountsCount: 0,
              lastUsed: "—",
            };
          });
        } else {
          accountsData = [];
        }
      }
    } catch (e) {
      console.warn("Unable to load COA from API", e);
      accountsData = [];
    }
    updateMetrics();
    renderViews();
  }

  function setupEventListeners() {
    function addTrackedListener(el, evt, handler) {
      if (!el) return;
      el.addEventListener(evt, handler);
      registerCleanup(() => el.removeEventListener(evt, handler));
    }

    // Primary Page Action Buttons: Create Account
    const createBtn1 = document.getElementById("createAccountButton");
    const createBtn2 = document.getElementById("createAccountBtn");
    const createBtns = document.querySelectorAll('[data-action="create-account"]');

    if (createBtn1) addTrackedListener(createBtn1, "click", openCreateAccountModal);
    if (createBtn2 && createBtn2 !== createBtn1) addTrackedListener(createBtn2, "click", openCreateAccountModal);
    createBtns.forEach((btn) => {
      if (btn !== createBtn1 && btn !== createBtn2) {
        addTrackedListener(btn, "click", openCreateAccountModal);
      }
    });

    // Primary Page Action Buttons: Import COA
    const importBtn1 = document.getElementById("importCOAButton");
    const importBtn2 = document.getElementById("importCOABtn");
    const importBtns = document.querySelectorAll('[data-action="import-coa"]');

    if (importBtn1) addTrackedListener(importBtn1, "click", openImportCOAModal);
    if (importBtn2 && importBtn2 !== importBtn1) addTrackedListener(importBtn2, "click", openImportCOAModal);
    importBtns.forEach((btn) => {
      if (btn !== importBtn1 && btn !== importBtn2) {
        addTrackedListener(btn, "click", openImportCOAModal);
      }
    });

    // Account Modal Controls
    const accountModal = document.getElementById("accountModal");
    const modalCloseBtn = document.getElementById("modalCloseBtn");
    const modalCancelBtn = document.getElementById("modalCancelBtn");
    const accountForm = document.getElementById("accountForm");
    const modalSaveAndCreateAnotherBtn = document.getElementById("modalSaveAndCreateAnotherBtn");

    if (modalCloseBtn && accountModal) {
      addTrackedListener(modalCloseBtn, "click", () => accountModal.classList.remove("show"));
    }
    if (modalCancelBtn && accountModal) {
      addTrackedListener(modalCancelBtn, "click", () => accountModal.classList.remove("show"));
    }
    if (accountForm) {
      addTrackedListener(accountForm, "submit", (e) => {
        e.preventDefault();
        saveAccount(false);
      });
    }
    if (modalSaveAndCreateAnotherBtn) {
      addTrackedListener(modalSaveAndCreateAnotherBtn, "click", () => saveAccount(true));
    }

    // Import Modal Controls
    const importModal = document.getElementById("importCOAModal");
    const importModalCloseBtn = document.getElementById("importModalCloseBtn");
    const importCancelBtn = document.getElementById("importCancelBtn");
    const importForm = document.getElementById("importCOAForm");
    const downloadTemplateBtn = document.getElementById("downloadTemplateBtn");

    if (importModalCloseBtn && importModal) {
      addTrackedListener(importModalCloseBtn, "click", () => importModal.classList.remove("show"));
    }
    if (importCancelBtn && importModal) {
      addTrackedListener(importCancelBtn, "click", () => importModal.classList.remove("show"));
    }
    if (downloadTemplateBtn) {
      addTrackedListener(downloadTemplateBtn, "click", handleDownloadTemplate);
    }
    if (importForm) {
      addTrackedListener(importForm, "submit", handleImportSubmit);
    }

    // Auto normal balance selection on type change
    const formType = document.getElementById("formType");
    const formNormal = document.getElementById("formNormalBalance");
    if (formType && formNormal) {
      addTrackedListener(formType, "change", (e) => {
        const val = e.target.value;
        if (["ASSET", "EXPENSE"].includes(val)) formNormal.value = "DEBIT";
        else formNormal.value = "CREDIT";
      });
    }

    // View Toggle
    const viewTreeBtn = document.getElementById("viewTreeBtn");
    const viewTableBtn = document.getElementById("viewTableBtn");
    if (viewTreeBtn && viewTableBtn) {
      addTrackedListener(viewTreeBtn, "click", () => {
        currentView = "tree";
        viewTreeBtn.classList.add("active");
        viewTableBtn.classList.remove("active");
        renderViews();
      });
      addTrackedListener(viewTableBtn, "click", () => {
        currentView = "table";
        viewTableBtn.classList.add("active");
        viewTreeBtn.classList.remove("active");
        renderViews();
      });
    }

    // Filter controls
    const accountSearch = document.getElementById("accountSearch");
    const typeFilter = document.getElementById("typeFilter");
    const statusFilter = document.getElementById("statusFilter");
    const parentFilter = document.getElementById("parentFilter");
    const usageFilter = document.getElementById("usageFilter");
    const resetFiltersBtn = document.getElementById("resetFiltersBtn");
    const emptyResetBtn = document.getElementById("emptyResetBtn");

    [accountSearch, typeFilter, statusFilter, parentFilter, usageFilter].forEach((el) => {
      if (el) {
        addTrackedListener(el, "input", () => {
          selectedAccountIds.clear();
          renderViews();
        });
      }
    });

    if (resetFiltersBtn) addTrackedListener(resetFiltersBtn, "click", resetFilters);
    if (emptyResetBtn) addTrackedListener(emptyResetBtn, "click", resetFilters);

    // Quick Chips
    const chipButtons = document.querySelectorAll("#quickChips .chip");
    chipButtons.forEach((btn) => {
      addTrackedListener(btn, "click", () => {
        const chipType = btn.getAttribute("data-chip");
        if (currentFilterChip === chipType) {
          currentFilterChip = null;
          btn.classList.remove("active");
        } else {
          chipButtons.forEach((b) => b.classList.remove("active"));
          currentFilterChip = chipType;
          btn.classList.add("active");
        }
        selectedAccountIds.clear();
        renderViews();
      });
    });

    // Select All Checkbox
    const selectAllCheckbox = document.getElementById("selectAllCheckbox");
    if (selectAllCheckbox) {
      addTrackedListener(selectAllCheckbox, "change", (e) => {
        const filtered = getFilteredAccounts();
        if (e.target.checked) {
          filtered.forEach((a) => selectedAccountIds.add(a.id));
        } else {
          selectedAccountIds.clear();
        }
        renderViews();
      });
    }

    // Table row checkbox delegation
    const coaTableBody = document.getElementById("coaTableBody");
    if (coaTableBody) {
      addTrackedListener(coaTableBody, "change", (e) => {
        if (e.target.classList.contains("row-checkbox")) {
          const id = parseInt(e.target.getAttribute("data-id"), 10);
          if (e.target.checked) selectedAccountIds.add(id);
          else selectedAccountIds.delete(id);
          updateBulkBar();
        }
      });
    }

    // Row more menu button delegation
    const rowDropdown = document.getElementById("rowDropdown");
    function handleDocClick(e) {
      const btn = e.target.closest(".row-more-btn");
      if (btn && rowDropdown) {
        e.stopPropagation();
        const id = parseInt(btn.getAttribute("data-id"), 10);
        activeDropdownAccountId = id;
        const rect = btn.getBoundingClientRect();
        rowDropdown.style.top = `${rect.bottom + window.scrollY + 4}px`;
        rowDropdown.style.left = `${Math.min(rect.left + window.scrollX - 120, window.innerWidth - 190)}px`;
        rowDropdown.classList.add("show");
      } else if (rowDropdown && !e.target.closest("#rowDropdown")) {
        rowDropdown.classList.remove("show");
      }
    }
    document.addEventListener("click", handleDocClick);
    registerCleanup(() => document.removeEventListener("click", handleDocClick));

    // Dropdown items
    const menuView = document.getElementById("menuView");
    const menuEdit = document.getElementById("menuEdit");
    const menuDuplicate = document.getElementById("menuDuplicate");
    const menuUsage = document.getElementById("menuUsage");
    const menuDeactivate = document.getElementById("menuDeactivate");

    if (menuView) {
      addTrackedListener(menuView, "click", () => {
        if (activeDropdownAccountId) {
          const acc = accountsData.find((x) => x.id === activeDropdownAccountId);
          if (acc) window.location.href = `#/account-detail?code=${acc.code}`;
        }
      });
    }
    if (menuEdit) {
      addTrackedListener(menuEdit, "click", () => {
        if (activeDropdownAccountId) openEditAccountModal(activeDropdownAccountId);
        if (rowDropdown) rowDropdown.classList.remove("show");
      });
    }
    if (menuDuplicate) {
      addTrackedListener(menuDuplicate, "click", () => {
        if (activeDropdownAccountId) duplicateAccount(activeDropdownAccountId);
        if (rowDropdown) rowDropdown.classList.remove("show");
      });
    }
    if (menuUsage) {
      addTrackedListener(menuUsage, "click", () => {
        if (activeDropdownAccountId) {
          const acc = accountsData.find((x) => x.id === activeDropdownAccountId);
          if (acc) window.location.href = `#/transactions?search=${encodeURIComponent(acc.code)}`;
        }
      });
    }
    if (menuDeactivate) {
      addTrackedListener(menuDeactivate, "click", () => {
        if (activeDropdownAccountId) openDeactivateModal(activeDropdownAccountId);
        if (rowDropdown) rowDropdown.classList.remove("show");
      });
    }

    // Deactivate Modal Actions
    const deactivateModal = document.getElementById("deactivateModal");
    const cancelDeactBtn = document.getElementById("cancelDeactBtn");
    const confirmDeactBtn = document.getElementById("confirmDeactBtn");

    if (cancelDeactBtn && deactivateModal) {
      addTrackedListener(cancelDeactBtn, "click", () => deactivateModal.classList.remove("show"));
    }
    if (confirmDeactBtn && deactivateModal) {
      addTrackedListener(confirmDeactBtn, "click", async () => {
        if (activeDropdownAccountId) {
          const acc = accountsData.find((x) => x.id === activeDropdownAccountId);
          if (acc) {
            try {
              if (typeof apiPatch === "function") {
                await apiPatch(`/chart-of-accounts/${acc.id}/deactivate`);
              }
              showToast(`Account ${acc.code} · ${acc.name} deactivated.`);
              await loadData();
            } catch (err) {
              console.error("[COA] Deactivate error:", err);
              showToast(err?.message || "Failed to deactivate account.");
            }
          }
        }
        deactivateModal.classList.remove("show");
      });
    }

    // Bulk actions
    const bulkClearBtn = document.getElementById("bulkClearBtn");
    const bulkActivateBtn = document.getElementById("bulkActivateBtn");
    const bulkDeactivateBtn = document.getElementById("bulkDeactivateBtn");
    const bulkExportBtn = document.getElementById("bulkExportBtn");

    if (bulkClearBtn) {
      addTrackedListener(bulkClearBtn, "click", () => {
        selectedAccountIds.clear();
        renderViews();
      });
    }
    if (bulkActivateBtn) {
      addTrackedListener(bulkActivateBtn, "click", () => {
        selectedAccountIds.forEach((id) => {
          const a = accountsData.find((x) => x.id === id);
          if (a) a.status = "ACTIVE";
        });
        updateMetrics();
        renderViews();
        showToast(`${selectedAccountIds.size} accounts activated`);
      });
    }
    if (bulkDeactivateBtn) {
      addTrackedListener(bulkDeactivateBtn, "click", () => {
        selectedAccountIds.forEach((id) => {
          const a = accountsData.find((x) => x.id === id);
          if (a) {
            a.status = "INACTIVE";
            a.directMapping = false;
          }
        });
        updateMetrics();
        renderViews();
        showToast(`${selectedAccountIds.size} accounts deactivated`);
      });
    }
    if (bulkExportBtn) {
      addTrackedListener(bulkExportBtn, "click", () => {
        showToast(`Exported ${selectedAccountIds.size} accounts`);
      });
    }

    // Keyboard Shortcuts
    function handleKeyDown(e) {
      if (e.key === "Escape") {
        if (accountModal) accountModal.classList.remove("show");
        if (importModal) importModal.classList.remove("show");
        if (deactivateModal) deactivateModal.classList.remove("show");
        if (rowDropdown) rowDropdown.classList.remove("show");
      }
    }
    document.addEventListener("keydown", handleKeyDown);
    registerCleanup(() => document.removeEventListener("keydown", handleKeyDown));
  }

  async function init(params = {}) {
    console.log("[PageController] Initializing chart-of-accounts with params:", params);
    if (params && params.id) {
      window._currentRouteParamId = params.id;
    }

    setupEventListeners();
    await loadData();
  }

  function destroy() {
    console.log("[PageController] Destroying chart-of-accounts");
    while (_activeCleanup.length > 0) {
      const cleanup = _activeCleanup.pop();
      try {
        cleanup();
      } catch (e) {
        console.warn("[COA] Cleanup error:", e);
      }
    }
  }

  window.PageControllers = window.PageControllers || {};
  window.PageControllers["chart-of-accounts"] = { init, destroy };

  if (typeof module !== "undefined" && module.exports) {
    module.exports = { init, destroy };
  }
})();
