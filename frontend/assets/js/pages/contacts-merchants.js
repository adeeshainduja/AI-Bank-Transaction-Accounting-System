/**
 * Page Controller for contacts-merchants
 * Route: #/contacts-merchants
 */

(function () {
  "use strict";

  let _activeCleanup = [];

  function registerCleanup(fn) {
    if (typeof fn === "function") _activeCleanup.push(fn);
  }

  let contactsData = [];
  let coaAccounts = [];
  let selectedContactIds = new Set();
  let currentFilterChip = null;
  let activeDropdownContactId = null;
  let editingContactId = null;
  let currentPage = 1;
  let pageSize = 50;

  function escapeHtml(str) {
    if (!str) return "";
    return String(str)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function formatCurrency(val) {
    const num = parseFloat(val);
    if (isNaN(num)) return "0.00";
    return num.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  }

  function showToast(msg, type = "success") {
    const toastMessage = document.getElementById("toastMessage");
    const toastNotification = document.getElementById("toastNotification");
    if (toastMessage && toastNotification) {
      toastMessage.textContent = msg;
      toastNotification.style.background = type === "error" ? "var(--red, #b42318)" : "";
      toastNotification.classList.add("show");
      setTimeout(() => {
        toastNotification.classList.remove("show");
        toastNotification.style.background = "";
      }, 3200);
    }
  }

  async function loadData() {
    const tbody = document.getElementById("contactsTableBody");
    const emptyState = document.getElementById("emptyState");

    try {
      const companyId = (typeof Auth !== "undefined" && Auth.getActiveCompanyId()) || null;
      if (!companyId) {
        contactsData = [];
        coaAccounts = [];
        renderTable();
        updateMetrics();
        if (tbody) {
          tbody.innerHTML = `
            <tr>
              <td colspan="12" style="text-align:center;padding:48px 20px;">
                <div style="max-width:480px;margin:0 auto;">
                  <span class="material-symbols-outlined" style="font-size:36px;color:var(--muted);display:block;margin-bottom:10px;">domain_disabled</span>
                  <div style="font-size:14px;font-weight:700;color:var(--text);margin-bottom:6px;">No company selected</div>
                  <div style="font-size:12px;color:var(--muted);line-height:1.4;margin-bottom:16px;">
                    Select an active company before managing contacts and counterparties.
                  </div>
                  <a href="#/companies" class="btn btn-primary" style="font-size:11px;">Go to Companies</a>
                </div>
              </td>
            </tr>
          `;
        }
        return;
      }

      // Show transient loading state
      if (tbody) {
        tbody.innerHTML = `
          <tr>
            <td colspan="12" style="text-align:center;padding:36px 20px;color:var(--muted);">
              <span class="material-symbols-outlined" style="font-size:24px;vertical-align:middle;animation:spin 1s linear infinite;margin-right:8px;">progress_activity</span>
              Loading contacts and merchants...
            </td>
          </tr>
        `;
      }

      const [resContacts, resCoa, resSummary] = await Promise.allSettled([
        apiGet(`/contacts?company_id=${companyId}&limit=500`),
        apiGet(`/chart-of-accounts?company_id=${companyId}`),
        apiGet(`/contacts/summary?company_id=${companyId}`)
      ]);

      if (resCoa.status === "fulfilled" && Array.isArray(resCoa.value)) {
        coaAccounts = resCoa.value;
      } else {
        coaAccounts = [];
      }
      populateCoaDropdowns();

      if (resContacts.status === "fulfilled" && Array.isArray(resContacts.value)) {
        contactsData = resContacts.value.map(c => {
          const defaultCoaStr = (c.default_account_code && c.default_account_name)
            ? `${c.default_account_code} · ${c.default_account_name}`
            : null;

          return {
            id: c.id,
            company_id: c.company_id,
            name: c.name,
            legalName: c.name,
            type: c.type || "OTHER",
            email: c.email || "",
            phone: c.phone || "",
            taxNumber: c.tax_number || "",
            default_account_id: c.default_account_id || null,
            default_account_code: c.default_account_code || null,
            default_account_name: c.default_account_name || null,
            defaultCOA: defaultCoaStr,
            matched_patterns: Array.isArray(c.matched_patterns) ? c.matched_patterns : [],
            transactionsCount: Number(c.transactions_count) || 0,
            totalInflow: c.total_inflow || "0.00",
            totalOutflow: c.total_outflow || "0.00",
            lastSeen: c.last_seen || null,
            rulesCount: Number(c.rules_count) || 0,
            is_active: Boolean(c.is_active),
            status: c.is_active ? (defaultCoaStr ? "Active" : "Needs Mapping") : "Inactive",
          };
        });
      } else {
        throw new Error(resContacts.reason?.message || "Failed to load contacts");
      }

      if (resSummary.status === "fulfilled" && resSummary.value) {
        updateMetrics(resSummary.value);
      } else {
        updateMetrics();
      }

      renderTable();
    } catch (e) {
      console.error("[Contacts] Error loading data from API:", e);
      contactsData = [];
      if (tbody) {
        tbody.innerHTML = `
          <tr>
            <td colspan="12" style="text-align:center;padding:36px 20px;color:var(--red);">
              <span class="material-symbols-outlined" style="font-size:24px;vertical-align:middle;margin-right:8px;">error</span>
              Unable to load contacts and merchants.
            </td>
          </tr>
        `;
      }
      if (emptyState) emptyState.style.display = "none";
    }
  }

  function populateCoaDropdowns() {
    const defaultSelect = document.getElementById("formDefaultCOA");
    const bulkSelect = document.getElementById("bulkCOASelect");
    const accountFilter = document.getElementById("accountFilter");

    const buildOptions = (includeNone = true) => {
      let html = includeNone ? '<option value="">-- Needs Mapping (None) --</option>' : '';
      coaAccounts.forEach(acc => {
        html += `<option value="${acc.id}">${acc.account_code} · ${acc.account_name} (${acc.account_type || acc.type || ''})</option>`;
      });
      return html;
    };

    if (defaultSelect) {
      defaultSelect.innerHTML = buildOptions(true);
    }
    if (bulkSelect) {
      bulkSelect.innerHTML = buildOptions(false);
    }

    if (accountFilter) {
      let filterHtml = '<option value="all">All Default Accounts</option>';
      filterHtml += '<option value="none">Needs Mapping (None)</option>';
      coaAccounts.forEach(acc => {
        filterHtml += `<option value="${acc.id}">${acc.account_code} · ${acc.account_name}</option>`;
      });
      accountFilter.innerHTML = filterHtml;
    }
  }

  function updateMetrics(summaryData = null) {
    const setEl = (id, val) => {
      const el = document.getElementById(id);
      if (el) el.textContent = val;
    };

    if (summaryData) {
      setEl("metricTotal", summaryData.total ?? 0);
      setEl("metricSuppliers", summaryData.suppliers ?? 0);
      setEl("metricCustomers", summaryData.customers ?? 0);
      setEl("metricEmployees", summaryData.employees ?? 0);
      setEl("metricDirectors", summaryData.directors ?? 0);
      setEl("metricUnmapped", summaryData.unmapped ?? 0);
    } else {
      const suppliers = contactsData.filter(c => c.type === "SUPPLIER").length;
      const customers = contactsData.filter(c => c.type === "CUSTOMER").length;
      const employees = contactsData.filter(c => c.type === "EMPLOYEE").length;
      const directors = contactsData.filter(c => c.type === "DIRECTOR").length;
      const unmapped = contactsData.filter(c => !c.default_account_code || c.status === "Needs Mapping").length;

      setEl("metricTotal", contactsData.length);
      setEl("metricSuppliers", suppliers);
      setEl("metricCustomers", customers);
      setEl("metricEmployees", employees);
      setEl("metricDirectors", directors);
      setEl("metricUnmapped", unmapped);
    }
  }

  function getFilteredContacts() {
    const contactSearch = document.getElementById("contactSearch");
    const typeFilter = document.getElementById("typeFilter");
    const statusFilter = document.getElementById("statusFilter");
    const accountFilter = document.getElementById("accountFilter");
    const hasRulesFilter = document.getElementById("hasRulesFilter");
    const activityFilter = document.getElementById("activityFilter");

    const query = (contactSearch?.value || "").trim().toLowerCase();
    const type = typeFilter?.value || "all";
    const status = statusFilter?.value || "all";
    const account = accountFilter?.value || "all";
    const hasRules = hasRulesFilter?.value || "all";
    const activity = activityFilter?.value || "all";

    const now = new Date();
    const thisMonthStart = new Date(now.getFullYear(), now.getMonth(), 1).toISOString().slice(0, 10);
    const last90Start = new Date(now.getTime() - 90 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);

    return contactsData.filter(c => {
      // Quick Chip filter
      if (currentFilterChip) {
        if (currentFilterChip === "SUPPLIER" && c.type !== "SUPPLIER") return false;
        if (currentFilterChip === "CUSTOMER" && c.type !== "CUSTOMER") return false;
        if (currentFilterChip === "EMPLOYEE" && c.type !== "EMPLOYEE") return false;
        if (currentFilterChip === "DIRECTOR" && c.type !== "DIRECTOR") return false;
        if (currentFilterChip === "BANK" && c.type !== "BANK") return false;
        if ((currentFilterChip === "unmapped" || currentFilterChip === "needs_mapping") && (c.default_account_code && c.status !== "Needs Mapping")) return false;
        if (currentFilterChip === "frequent" && c.transactionsCount <= 0) return false;
      }

      // Search query
      if (query) {
        const patternsMatch = c.matched_patterns && c.matched_patterns.some(p => p.toLowerCase().includes(query));
        const matchQuery =
          c.name.toLowerCase().includes(query) ||
          (c.email && c.email.toLowerCase().includes(query)) ||
          (c.phone && c.phone.toLowerCase().includes(query)) ||
          (c.taxNumber && c.taxNumber.toLowerCase().includes(query)) ||
          (c.defaultCOA && c.defaultCOA.toLowerCase().includes(query)) ||
          patternsMatch;

        if (!matchQuery) return false;
      }

      // Type filter
      if (type !== "all" && c.type !== type) return false;

      // Status filter
      if (status !== "all" && c.status !== status) return false;

      // Account filter
      if (account === "none") {
        if (c.default_account_code) return false;
      } else if (account !== "all") {
        if (String(c.default_account_id) !== String(account)) return false;
      }

      // Rules coverage filter
      if (hasRules === "yes" && c.rulesCount === 0) return false;
      if (hasRules === "no" && c.rulesCount > 0) return false;

      // Activity filter
      if (activity === "this_month") {
        if (!c.lastSeen || c.lastSeen < thisMonthStart) return false;
      } else if (activity === "last_90") {
        if (!c.lastSeen || c.lastSeen < last90Start) return false;
      } else if (activity === "never") {
        if (c.transactionsCount > 0) return false;
      }

      return true;
    });
  }

  function renderTable() {
    const tbody = document.getElementById("contactsTableBody");
    const emptyState = document.getElementById("emptyState");
    const selectAllCheckbox = document.getElementById("selectAllCheckbox");
    const paginationSummary = document.getElementById("paginationSummary");
    const paginationContainer = document.querySelector(".table-footer .pagination");
    if (!tbody) return;

    const filtered = getFilteredContacts();
    tbody.innerHTML = "";

    if (filtered.length === 0) {
      if (emptyState) emptyState.style.display = "block";
      if (selectAllCheckbox) selectAllCheckbox.checked = false;
      if (paginationSummary) paginationSummary.textContent = "Showing 0 of 0 contacts";
      if (paginationContainer) paginationContainer.innerHTML = "";
      updateBulkBar();
      return;
    }

    if (emptyState) emptyState.style.display = "none";

    // Pagination calculations
    const totalCount = filtered.length;
    const totalPages = Math.max(1, Math.ceil(totalCount / pageSize));
    if (currentPage > totalPages) currentPage = totalPages;
    if (currentPage < 1) currentPage = 1;

    const startIndex = (currentPage - 1) * pageSize;
    const endIndex = Math.min(totalCount, startIndex + pageSize);
    const pageItems = filtered.slice(startIndex, endIndex);

    if (paginationSummary) {
      paginationSummary.textContent = `Showing ${startIndex + 1}–${endIndex} of ${totalCount} contacts`;
    }

    renderPaginationControls(paginationContainer, totalPages);

    pageItems.forEach(c => {
      const tr = document.createElement("tr");
      tr.className = selectedContactIds.has(c.id) ? "focused" : "";

      // 1. Status badge
      let statusBadge = `<span class="status-pill active"><span class="material-symbols-outlined" style="font-size:10px">check_circle</span>Active</span>`;
      if (c.status === "Inactive") {
        statusBadge = `<span class="status-pill inactive"><span class="material-symbols-outlined" style="font-size:10px">cancel</span>Inactive</span>`;
      } else if (c.status === "Needs Mapping") {
        statusBadge = `<span class="status-pill needs-mapping"><span class="material-symbols-outlined" style="font-size:10px">warning</span>Needs Mapping</span>`;
      }

      // 2. Type badge
      const typeClass = `type-${(c.type || "other").toLowerCase()}`;
      const typeBadge = `<span class="type-badge ${typeClass}">${c.type}</span>`;

      // 3. Matched Patterns
      let patternsHtml = `<span style="color:var(--muted-2);font-size:11px">—</span>`;
      if (c.matched_patterns && c.matched_patterns.length > 0) {
        const visiblePatterns = c.matched_patterns.slice(0, 3);
        const overflow = c.matched_patterns.length - visiblePatterns.length;
        patternsHtml = `
          <div style="display:flex;gap:4px;flex-wrap:wrap;align-items:center">
            ${visiblePatterns.map(p => `<span style="font-size:9px;background:var(--soft);padding:1px 6px;border-radius:4px;border:1px solid var(--border);font-family:monospace">${escapeHtml(p)}</span>`).join("")}
            ${overflow > 0 ? `<span style="font-size:9px;color:var(--muted);font-weight:600">+${overflow}</span>` : ""}
          </div>
        `;
      }

      // 4. Default COA
      let coaHtml = `<span style="color:var(--amber);font-size:10px;font-weight:600;display:inline-flex;align-items:center;gap:3px"><span class="material-symbols-outlined" style="font-size:12px">warning</span>Needs Mapping</span>`;
      if (c.defaultCOA) {
        coaHtml = `<span style="font-weight:500;font-size:11px">${escapeHtml(c.defaultCOA)}</span>`;
      }

      // 5. Contact subtext for Email and Phone
      let contactMeta = "";
      if (c.email || c.phone) {
        contactMeta = `
          <div style="font-size:10px;color:var(--muted);margin-top:2px;display:flex;gap:8px;flex-wrap:wrap">
            ${c.email ? `<span title="Email: ${escapeHtml(c.email)}"><span class="material-symbols-outlined" style="font-size:11px;vertical-align:-1px;margin-right:2px">mail</span>${escapeHtml(c.email)}</span>` : ""}
            ${c.phone ? `<span title="Phone: ${escapeHtml(c.phone)}"><span class="material-symbols-outlined" style="font-size:11px;vertical-align:-1px;margin-right:2px">call</span>${escapeHtml(c.phone)}</span>` : ""}
          </div>
        `;
      }

      // 6. Transactions drill-down link
      const txCountHtml = c.transactionsCount > 0
        ? `<a href="#/transactions?search=${encodeURIComponent(c.name)}" style="font-weight:600;color:var(--blue);text-decoration:none">${c.transactionsCount.toLocaleString()}</a>`
        : `<span style="color:var(--muted-2)">0</span>`;

      // 7. Rules drill-down link
      const rulesCountHtml = c.rulesCount > 0
        ? `<a href="#/classification-rules?search=${encodeURIComponent(c.name)}" style="font-weight:600;color:var(--blue);background:var(--soft-blue);padding:2px 7px;border-radius:10px;text-decoration:none">${c.rulesCount}</a>`
        : `<span style="color:var(--muted-2);font-size:11px">0</span>`;

      // Exactly 12 columns matching 12 thead th elements
      tr.innerHTML = `
        <td class="center"><input type="checkbox" class="checkbox row-checkbox" data-id="${c.id}" ${selectedContactIds.has(c.id) ? "checked" : ""}></td>
        <td>${statusBadge}</td>
        <td>
          <a href="#/contacts-merchants/${c.id}" style="font-weight:600;color:var(--text);text-decoration:none">${escapeHtml(c.name)}</a>
          ${contactMeta}
        </td>
        <td>${typeBadge}</td>
        <td>${patternsHtml}</td>
        <td>${coaHtml}</td>
        <td class="right">${txCountHtml}</td>
        <td class="right mono">LKR ${formatCurrency(c.totalInflow)}</td>
        <td class="right mono">LKR ${formatCurrency(c.totalOutflow)}</td>
        <td>${c.lastSeen ? escapeHtml(c.lastSeen) : '<span style="color:var(--muted-2)">—</span>'}</td>
        <td class="center">${rulesCountHtml}</td>
        <td class="center">
          <button class="btn-icon row-more-btn" data-id="${c.id}" title="Actions">
            <span class="material-symbols-outlined">more_vert</span>
          </button>
        </td>
      `;
      tbody.appendChild(tr);
    });

    if (selectAllCheckbox) {
      selectAllCheckbox.checked = pageItems.length > 0 && pageItems.every(c => selectedContactIds.has(c.id));
    }
    updateBulkBar();
  }

  function renderPaginationControls(container, totalPages) {
    if (!container) return;
    container.innerHTML = "";

    const prevBtn = document.createElement("button");
    prevBtn.className = "page-btn";
    prevBtn.innerHTML = "&lsaquo;";
    prevBtn.disabled = currentPage <= 1;
    prevBtn.onclick = () => {
      if (currentPage > 1) {
        currentPage--;
        renderTable();
      }
    };
    container.appendChild(prevBtn);

    const startP = Math.max(1, currentPage - 2);
    const endP = Math.min(totalPages, startP + 4);

    for (let p = startP; p <= endP; p++) {
      const pBtn = document.createElement("button");
      pBtn.className = `page-btn ${p === currentPage ? "active" : ""}`;
      pBtn.textContent = p;
      pBtn.onclick = () => {
        currentPage = p;
        renderTable();
      };
      container.appendChild(pBtn);
    }

    const nextBtn = document.createElement("button");
    nextBtn.className = "page-btn";
    nextBtn.innerHTML = "&rsaquo;";
    nextBtn.disabled = currentPage >= totalPages;
    nextBtn.onclick = () => {
      if (currentPage < totalPages) {
        currentPage++;
        renderTable();
      }
    };
    container.appendChild(nextBtn);
  }

  function updateBulkBar() {
    const bulkBar = document.getElementById("bulkBar");
    const bulkCount = document.getElementById("bulkCount");
    if (!bulkBar) return;
    const count = selectedContactIds.size;
    if (bulkCount) bulkCount.textContent = `${count} contact${count === 1 ? "" : "s"} selected`;
    bulkBar.classList.toggle("show", count > 0);
  }

  function addPatternRow(pattern = { matchType: "PREFIX", text: "", direction: "OUT", confidence: 95 }) {
    const patternRepeater = document.getElementById("patternRepeater");
    if (!patternRepeater) return;
    const row = document.createElement("div");
    row.className = "pattern-row";
    row.innerHTML = `
      <select class="form-select pattern-match-type" style="height:30px;font-size:10px">
        <option value="PREFIX" ${pattern.matchType === "PREFIX" ? "selected" : ""}>PREFIX</option>
        <option value="CONTAINS" ${pattern.matchType === "CONTAINS" ? "selected" : ""}>CONTAINS</option>
        <option value="EXACT" ${pattern.matchType === "EXACT" ? "selected" : ""}>EXACT</option>
        <option value="REGEX" ${pattern.matchType === "REGEX" ? "selected" : ""}>REGEX</option>
        <option value="NORMALIZED_MERCHANT" ${pattern.matchType === "NORMALIZED_MERCHANT" ? "selected" : ""}>NORMALIZED</option>
      </select>
      <input type="text" class="form-input pattern-text" style="height:30px;font-size:10px" placeholder="E.g. DIALOG AXIATA" value="${escapeHtml(pattern.text)}">
      <select class="form-select pattern-direction" style="height:30px;font-size:10px">
        <option value="OUT" ${pattern.direction === "OUT" ? "selected" : ""}>OUT</option>
        <option value="IN" ${pattern.direction === "IN" ? "selected" : ""}>IN</option>
        <option value="ANY" ${pattern.direction === "ANY" ? "selected" : ""}>ANY</option>
      </select>
      <input type="number" class="form-input pattern-confidence" style="height:30px;font-size:10px" value="${pattern.confidence || 95}" min="1" max="100">
      <button type="button" class="btn-icon-del" title="Remove pattern">&times;</button>
    `;
    patternRepeater.appendChild(row);
  }

  function openCreateContactModal() {
    const companyId = (typeof Auth !== "undefined" && Auth.getActiveCompanyId()) || null;
    if (!companyId) {
      showToast("Please select an active company first.", "error");
      return;
    }
    editingContactId = null;
    const title = document.getElementById("contactModalTitle");
    if (title) title.textContent = "Create Contact / Merchant";
    const form = document.getElementById("contactForm");
    if (form) form.reset();

    const activeCb = document.getElementById("formActive");
    if (activeCb) activeCb.checked = true;

    populateCoaDropdowns();

    const patternRepeater = document.getElementById("patternRepeater");
    if (patternRepeater) {
      const existingRows = patternRepeater.querySelectorAll(".pattern-row:not(.pattern-row-head)");
      existingRows.forEach(r => r.remove());
      addPatternRow();
    }

    const modal = document.getElementById("contactModal");
    if (modal) modal.classList.add("show");
  }

  function openEditContactModal(id) {
    const c = contactsData.find(x => x.id === id);
    if (!c) return;
    editingContactId = id;

    const title = document.getElementById("contactModalTitle");
    if (title) title.textContent = `Edit Contact: ${c.name}`;

    populateCoaDropdowns();

    const setVal = (fid, val) => {
      const el = document.getElementById(fid);
      if (el) el.value = val || "";
    };

    setVal("formContactName", c.name);
    setVal("formLegalName", c.legalName || c.name);
    setVal("formType", c.type);
    setVal("formEmail", c.email);
    setVal("formPhone", c.phone);
    setVal("formTaxNumber", c.taxNumber);

    const coaSelect = document.getElementById("formDefaultCOA");
    if (coaSelect) {
      coaSelect.value = c.default_account_id ? String(c.default_account_id) : "";
    }

    const activeCb = document.getElementById("formActive");
    if (activeCb) activeCb.checked = c.is_active;

    const patternRepeater = document.getElementById("patternRepeater");
    if (patternRepeater) {
      const existingRows = patternRepeater.querySelectorAll(".pattern-row:not(.pattern-row-head)");
      existingRows.forEach(r => r.remove());
      if (c.matched_patterns && c.matched_patterns.length > 0) {
        c.matched_patterns.forEach(p => addPatternRow({ matchType: "PREFIX", text: p, direction: "OUT", confidence: 95 }));
      } else {
        addPatternRow({ matchType: "PREFIX", text: c.name, direction: "OUT", confidence: 95 });
      }
    }

    const modal = document.getElementById("contactModal");
    if (modal) modal.classList.add("show");
  }

  function openDeactivateModal(id) {
    const c = contactsData.find(x => x.id === id);
    if (!c) return;
    activeDropdownContactId = id;
    const title = document.getElementById("deactivateTitle");
    if (title) title.textContent = `Deactivate ${c.name}?`;
    const modal = document.getElementById("deactivateModal");
    if (modal) modal.classList.add("show");
  }

  async function saveContact(andCreateRule) {
    const nameInput = document.getElementById("formContactName");
    const name = nameInput ? nameInput.value.trim() : "";
    if (!name) {
      showToast("Contact Name is required.", "error");
      return;
    }

    const type = document.getElementById("formType")?.value || "OTHER";
    const emailVal = document.getElementById("formEmail")?.value.trim() || null;
    const phoneVal = document.getElementById("formPhone")?.value.trim() || null;
    const taxNumberVal = document.getElementById("formTaxNumber")?.value.trim() || null;
    const coaVal = document.getElementById("formDefaultCOA")?.value;
    const default_account_id = coaVal ? parseInt(coaVal, 10) : null;
    const isActive = document.getElementById("formActive")?.checked ?? true;

    const companyId = (typeof Auth !== "undefined" && Auth.getActiveCompanyId()) || null;
    if (!companyId) {
      showToast("Please select an active company first.", "error");
      return;
    }

    try {
      if (editingContactId) {
        const payload = {
          name,
          type,
          email: emailVal,
          phone: phoneVal,
          tax_number: taxNumberVal,
          default_account_id,
          is_active: isActive
        };
        await apiPut(`/contacts/${editingContactId}`, payload);
        showToast(`Contact "${name}" updated successfully.`);
      } else {
        const payload = {
          company_id: parseInt(companyId, 10),
          name,
          type,
          email: emailVal,
          phone: phoneVal,
          tax_number: taxNumberVal,
          default_account_id,
          is_active: isActive
        };
        await apiPost("/contacts", payload);
        showToast(`Contact "${name}" created successfully.`);
      }

      const modal = document.getElementById("contactModal");
      if (modal) modal.classList.remove("show");

      await loadData();

      if (andCreateRule) {
        window.location.hash = `#/classification-rules?search=${encodeURIComponent(name)}`;
      }
    } catch (err) {
      console.error("[Contacts] Save contact failed:", err);
      const errMsg = err?.message || err?.detail || "Failed to save contact.";
      showToast(errMsg, "error");
    }
  }

  async function handleConfirmDeactivate() {
    if (!activeDropdownContactId) return;
    const modal = document.getElementById("deactivateModal");

    try {
      await apiPatch(`/contacts/${activeDropdownContactId}/deactivate`);
      showToast("Contact deactivated successfully.");
      if (modal) modal.classList.remove("show");
      await loadData();
    } catch (err) {
      showToast("Failed to deactivate contact: " + (err.message || err), "error");
    }
  }

  async function handleToggleActivate(id) {
    const c = contactsData.find(x => x.id === id);
    if (!c) return;

    try {
      if (c.is_active) {
        openDeactivateModal(id);
      } else {
        await apiPatch(`/contacts/${id}/activate`);
        showToast(`Contact "${c.name}" activated successfully.`);
        await loadData();
      }
    } catch (err) {
      showToast("Failed to toggle status: " + (err.message || err), "error");
    }
  }

  async function handleBulkActivate() {
    if (selectedContactIds.size === 0) return;
    const ids = Array.from(selectedContactIds);
    try {
      await Promise.all(ids.map(id => apiPatch(`/contacts/${id}/activate`)));
      showToast(`${ids.length} contacts activated.`);
      selectedContactIds.clear();
      await loadData();
    } catch (err) {
      showToast("Bulk activate error: " + (err.message || err), "error");
    }
  }

  async function handleBulkDeactivate() {
    if (selectedContactIds.size === 0) return;
    const ids = Array.from(selectedContactIds);
    try {
      await Promise.all(ids.map(id => apiPatch(`/contacts/${id}/deactivate`)));
      showToast(`${ids.length} contacts deactivated.`);
      selectedContactIds.clear();
      await loadData();
    } catch (err) {
      showToast("Bulk deactivate error: " + (err.message || err), "error");
    }
  }

  async function handleBulkAssignCoa() {
    if (selectedContactIds.size === 0) return;
    const coaVal = document.getElementById("bulkCOASelect")?.value;
    if (!coaVal) {
      showToast("Please select a Chart of Accounts entry.", "error");
      return;
    }
    const coaId = parseInt(coaVal, 10);
    const ids = Array.from(selectedContactIds);

    try {
      await Promise.all(ids.map(id => apiPut(`/contacts/${id}`, { default_account_id: coaId })));
      showToast(`Assigned account to ${ids.length} contacts.`);
      const modal = document.getElementById("bulkCOAModal");
      if (modal) modal.classList.remove("show");
      selectedContactIds.clear();
      await loadData();
    } catch (err) {
      showToast("Bulk assign error: " + (err.message || err), "error");
    }
  }

  function handleBulkExport() {
    const list = contactsData.filter(c => selectedContactIds.has(c.id));
    const target = list.length > 0 ? list : contactsData;
    let csv = "ID,Name,Type,DefaultAccount,Email,Phone,TaxNumber,Transactions,TotalInflow,TotalOutflow,LastSeen,Rules,Status\n";
    target.forEach(c => {
      csv += `"${c.id}","${escapeHtml(c.name)}","${c.type}","${escapeHtml(c.defaultCOA || 'None')}","${escapeHtml(c.email)}","${escapeHtml(c.phone)}","${escapeHtml(c.taxNumber)}","${c.transactionsCount}","${c.totalInflow}","${c.totalOutflow}","${c.lastSeen || ''}","${c.rulesCount}","${c.status}"\n`;
    });
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const link = document.createElement("a");
    link.href = URL.createObjectURL(blob);
    link.download = `contacts_export_${new Date().toISOString().slice(0, 10)}.csv`;
    link.click();
    showToast(`Exported ${target.length} contacts to CSV`);
  }

  function resetFilters() {
    const s = document.getElementById("contactSearch");
    if (s) s.value = "";
    const t = document.getElementById("typeFilter");
    if (t) t.value = "all";
    const st = document.getElementById("statusFilter");
    if (st) st.value = "all";
    const acc = document.getElementById("accountFilter");
    if (acc) acc.value = "all";
    const hr = document.getElementById("hasRulesFilter");
    if (hr) hr.value = "all";
    const act = document.getElementById("activityFilter");
    if (act) act.value = "all";

    currentFilterChip = null;
    currentPage = 1;
    document.querySelectorAll("#quickChips .chip").forEach(b => b.classList.remove("active"));
    document.querySelectorAll("#metricsStrip .summary-card").forEach(c => c.classList.remove("active-metric"));
    const allMetric = document.querySelector('#metricsStrip .summary-card[data-filter="all"]');
    if (allMetric) allMetric.classList.add("active-metric");

    selectedContactIds.clear();
    renderTable();
    showToast("Filters reset");
  }

  function openImportContactsModal() {
    const companyId = (typeof Auth !== "undefined" && Auth.getActiveCompanyId()) || null;
    if (!companyId) {
      showToast("Please select an active company first.", "error");
      return;
    }

    const modal = document.getElementById("importContactsModal");
    const form = document.getElementById("importContactsForm");
    const alertBox = document.getElementById("contactImportAlert");
    const resultBox = document.getElementById("contactImportResultBox");
    const fileInput = document.getElementById("contactImportFile");
    const submitBtn = document.getElementById("importSubmitBtn");
    const compNameInput = document.getElementById("importActiveCompanyName");

    if (form) form.reset();
    if (fileInput) fileInput.value = "";
    if (alertBox) {
      alertBox.style.display = "none";
      alertBox.textContent = "";
    }
    if (resultBox) resultBox.style.display = "none";
    if (compNameInput) {
      const compName = (window.AppContext && window.AppContext.currentCompany?.name) || `Company #${companyId}`;
      compNameInput.value = compName;
    }
    if (submitBtn) {
      submitBtn.disabled = false;
      submitBtn.innerHTML = '<span class="material-symbols-outlined" style="font-size:15px;">upload</span>Import Contacts';
    }

    if (modal) modal.classList.add("show");
  }

  function closeImportContactsModal() {
    const modal = document.getElementById("importContactsModal");
    if (modal) modal.classList.remove("show");
  }

  async function handleDownloadContactTemplate() {
    const baseUrl = typeof API_BASE_URL !== "undefined" ? API_BASE_URL : "http://127.0.0.1:8000/api/v1";
    const templateUrl = `${baseUrl}/contacts/template`;

    try {
      const token = localStorage.getItem("ai_accounting_access_token");
      const headers = {};
      if (token) headers["Authorization"] = `Bearer ${token}`;

      const res = await fetch(templateUrl, { headers });
      if (!res.ok) throw new Error("Template download failed");

      const blob = await res.blob();
      const blobUrl = window.URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = blobUrl;
      a.download = "contacts_import_template.csv";
      document.body.appendChild(a);
      a.click();
      window.URL.revokeObjectURL(blobUrl);
      a.remove();
      showToast("Contacts template downloaded");
    } catch (err) {
      console.warn("[Contacts] Fallback to client CSV generation:", err);
      const fallbackCsv =
        "name,type,email,phone,tax_number,default_coa_code,status\n" +
        "Acme Supplies Ltd,SUPPLIER,billing@acme.com,+1-555-0199,TX-98765,6000,ACTIVE\n" +
        "Global Tech Corp,CUSTOMER,finance@globaltech.com,+1-555-0144,TX-12345,4000,ACTIVE\n" +
        "John Doe,EMPLOYEE,john.doe@company.com,+1-555-0155,,6100,ACTIVE\n" +
        "Jane Smith,DIRECTOR,jane.smith@company.com,+1-555-0166,,3200,ACTIVE\n";
      const blob = new Blob([fallbackCsv], { type: "text/csv;charset=utf-8;" });
      const blobUrl = window.URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = blobUrl;
      a.download = "contacts_import_template.csv";
      document.body.appendChild(a);
      a.click();
      window.URL.revokeObjectURL(blobUrl);
      a.remove();
      showToast("Contacts template downloaded");
    }
  }

  async function handleImportContactsSubmit(e) {
    if (e && e.preventDefault) e.preventDefault();

    const companyId = (typeof Auth !== "undefined" && Auth.getActiveCompanyId()) || null;
    if (!companyId) {
      showToast("Please select an active company first.", "error");
      return;
    }

    const fileInput = document.getElementById("contactImportFile");
    const alertBox = document.getElementById("contactImportAlert");
    const resultBox = document.getElementById("contactImportResultBox");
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
        alertBox.textContent = "Please select a CSV or Excel file to import.";
        alertBox.style.background = "#fef3f2";
        alertBox.style.color = "#b42318";
        alertBox.style.display = "block";
      }
      return;
    }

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

      const res = await apiUpload("/contacts/import", formData);
      console.log("[Contacts] Import response:", res);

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
            item.textContent = `• Row ${err.row || "?"}${err.name ? ` [${err.name}]` : ""}: ${err.reason || "Validation issue"}`;
            errorsList.appendChild(item);
          });
        }
      }

      if (resultBox) resultBox.style.display = "block";

      if (imported > 0) {
        showToast(`Successfully imported ${imported} contacts.`);
        await loadData();
      }

      if (failed === 0 && imported > 0) {
        if (alertBox) {
          alertBox.textContent = `All ${imported} contacts imported successfully!`;
          alertBox.style.background = "#ecfdf3";
          alertBox.style.color = "#067647";
          alertBox.style.display = "block";
        }
      } else if (failed > 0) {
        if (alertBox) {
          alertBox.textContent = `Import finished with ${failed} failed row(s) and ${skipped} skipped.`;
          alertBox.style.background = "#fff8e6";
          alertBox.style.color = "#b54708";
          alertBox.style.display = "block";
        }
      }
    } catch (err) {
      console.error("[Contacts] Failed to import:", err);
      const errMsg = err?.message || err?.detail || "Failed to import contacts.";
      if (alertBox) {
        alertBox.textContent = errMsg;
        alertBox.style.background = "#fef3f2";
        alertBox.style.color = "#b42318";
        alertBox.style.display = "block";
      } else {
        showToast(errMsg, "error");
      }
    } finally {
      if (submitBtn) {
        submitBtn.disabled = false;
        submitBtn.innerHTML = '<span class="material-symbols-outlined" style="font-size:15px;">upload</span>Import Contacts';
      }
    }
  }

  function setupEventListeners() {
    const addListener = (el, evt, fn) => {
      if (el) {
        el.addEventListener(evt, fn);
        registerCleanup(() => el.removeEventListener(evt, fn));
      }
    };

    // Mobile sidebar
    addListener(document.getElementById("menuBtn"), "click", () => {
      document.body.classList.toggle("menu-open");
    });

    // Density toggle
    const denseComfortable = document.getElementById("denseComfortable");
    const denseCompact = document.getElementById("denseCompact");
    addListener(denseComfortable, "click", () => {
      document.getElementById("contactsTable")?.classList.remove("compact");
      denseComfortable?.classList.add("active");
      denseCompact?.classList.remove("active");
    });
    addListener(denseCompact, "click", () => {
      document.getElementById("contactsTable")?.classList.add("compact");
      denseCompact?.classList.add("active");
      denseComfortable?.classList.remove("active");
    });

    // Filter elements
    ["contactSearch", "typeFilter", "statusFilter", "accountFilter", "hasRulesFilter", "activityFilter"].forEach(id => {
      const el = document.getElementById(id);
      addListener(el, "input", () => {
        currentPage = 1;
        selectedContactIds.clear();
        renderTable();
      });
      addListener(el, "change", () => {
        currentPage = 1;
        selectedContactIds.clear();
        renderTable();
      });
    });

    // Page size change
    const pageSizeSelect = document.getElementById("pageSizeSelect");
    if (pageSizeSelect) {
      addListener(pageSizeSelect, "change", (e) => {
        pageSize = parseInt(e.target.value, 10) || 50;
        currentPage = 1;
        renderTable();
      });
    }

    addListener(document.getElementById("resetFiltersBtn"), "click", resetFilters);
    addListener(document.getElementById("emptyResetBtn"), "click", resetFilters);

    // Summary strip metric cards click filters
    document.querySelectorAll("#metricsStrip .summary-card").forEach(card => {
      addListener(card, "click", () => {
        const filterVal = card.getAttribute("data-filter");
        document.querySelectorAll("#metricsStrip .summary-card").forEach(c => c.classList.remove("active-metric"));
        card.classList.add("active-metric");

        const typeFilter = document.getElementById("typeFilter");
        const statusFilter = document.getElementById("statusFilter");
        const accountFilter = document.getElementById("accountFilter");

        if (filterVal === "all") {
          if (typeFilter) typeFilter.value = "all";
          if (statusFilter) statusFilter.value = "all";
          if (accountFilter) accountFilter.value = "all";
          currentFilterChip = null;
        } else if (filterVal === "NEEDS_MAPPING") {
          if (typeFilter) typeFilter.value = "all";
          if (statusFilter) statusFilter.value = "all";
          if (accountFilter) accountFilter.value = "none";
          currentFilterChip = "unmapped";
        } else {
          if (typeFilter) typeFilter.value = filterVal;
          if (statusFilter) statusFilter.value = "all";
          if (accountFilter) accountFilter.value = "all";
          currentFilterChip = filterVal;
        }

        // Highlight matching chip if available
        document.querySelectorAll("#quickChips .chip").forEach(b => {
          b.classList.toggle("active", b.getAttribute("data-chip") === currentFilterChip);
        });

        currentPage = 1;
        selectedContactIds.clear();
        renderTable();
      });
    });

    // Quick chips
    document.querySelectorAll("#quickChips .chip").forEach(btn => {
      addListener(btn, "click", () => {
        const chipType = btn.getAttribute("data-chip");
        if (currentFilterChip === chipType) {
          currentFilterChip = null;
          btn.classList.remove("active");
        } else {
          document.querySelectorAll("#quickChips .chip").forEach(b => b.classList.remove("active"));
          currentFilterChip = chipType;
          btn.classList.add("active");
        }
        currentPage = 1;
        selectedContactIds.clear();
        renderTable();
      });
    });

    // Select all
    addListener(document.getElementById("selectAllCheckbox"), "change", (e) => {
      const filtered = getFilteredContacts();
      const startIndex = (currentPage - 1) * pageSize;
      const endIndex = Math.min(filtered.length, startIndex + pageSize);
      const pageItems = filtered.slice(startIndex, endIndex);

      if (e.target.checked) {
        pageItems.forEach(c => selectedContactIds.add(c.id));
      } else {
        pageItems.forEach(c => selectedContactIds.delete(c.id));
      }
      renderTable();
    });

    // Table body delegation
    const contactsTableBody = document.getElementById("contactsTableBody");
    if (contactsTableBody) {
      addListener(contactsTableBody, "change", (e) => {
        if (e.target.classList.contains("row-checkbox")) {
          const id = parseInt(e.target.getAttribute("data-id"), 10);
          if (e.target.checked) selectedContactIds.add(id);
          else selectedContactIds.delete(id);
          updateBulkBar();
          e.target.closest("tr")?.classList.toggle("focused", e.target.checked);
        }
      });

      addListener(contactsTableBody, "click", (e) => {
        const btn = e.target.closest(".row-more-btn");
        if (btn) {
          e.stopPropagation();
          const id = parseInt(btn.getAttribute("data-id"), 10);
          activeDropdownContactId = id;
          const c = contactsData.find(x => x.id === id);

          const rowDropdown = document.getElementById("rowDropdown");
          const menuDeact = document.getElementById("menuDeactivate");
          if (menuDeact && c) {
            if (c.is_active) {
              menuDeact.className = "dropdown-item danger";
              menuDeact.innerHTML = '<span class="material-symbols-outlined">person_off</span>Deactivate Contact';
            } else {
              menuDeact.className = "dropdown-item";
              menuDeact.innerHTML = '<span class="material-symbols-outlined">check_circle</span>Activate Contact';
            }
          }

          if (rowDropdown) {
            const rect = btn.getBoundingClientRect();
            rowDropdown.style.top = `${rect.bottom + window.scrollY + 4}px`;
            rowDropdown.style.left = `${Math.min(rect.left + window.scrollX - 100, window.innerWidth - 180)}px`;
            rowDropdown.classList.add("show");
          }
        }
      });
    }

    // Dropdown items
    addListener(document.getElementById("menuView"), "click", () => {
      if (activeDropdownContactId) window.location.hash = `#/contacts-merchants/${activeDropdownContactId}`;
      document.getElementById("rowDropdown")?.classList.remove("show");
    });
    addListener(document.getElementById("menuEdit"), "click", () => {
      if (activeDropdownContactId) openEditContactModal(activeDropdownContactId);
      document.getElementById("rowDropdown")?.classList.remove("show");
    });
    addListener(document.getElementById("menuCreateRule"), "click", () => {
      if (activeDropdownContactId) {
        const c = contactsData.find(x => x.id === activeDropdownContactId);
        window.location.hash = `#/classification-rules?search=${encodeURIComponent(c?.name || "")}`;
      }
      document.getElementById("rowDropdown")?.classList.remove("show");
    });
    addListener(document.getElementById("menuTransactions"), "click", () => {
      if (activeDropdownContactId) {
        const c = contactsData.find(x => x.id === activeDropdownContactId);
        window.location.hash = `#/transactions?search=${encodeURIComponent(c?.name || "")}`;
      }
      document.getElementById("rowDropdown")?.classList.remove("show");
    });
    addListener(document.getElementById("menuDeactivate"), "click", () => {
      if (activeDropdownContactId) handleToggleActivate(activeDropdownContactId);
      document.getElementById("rowDropdown")?.classList.remove("show");
    });

    // Close dropdown on outside click
    const docClickHandler = (e) => {
      if (!e.target.closest("#rowDropdown") && !e.target.closest(".row-more-btn")) {
        document.getElementById("rowDropdown")?.classList.remove("show");
      }
    };
    document.addEventListener("click", docClickHandler);
    registerCleanup(() => document.removeEventListener("click", docClickHandler));

    // Deactivate Modal
    addListener(document.getElementById("cancelDeactivateBtn"), "click", () => {
      document.getElementById("deactivateModal")?.classList.remove("show");
    });
    addListener(document.getElementById("confirmDeactivateBtn"), "click", handleConfirmDeactivate);

    // Bulk buttons
    addListener(document.getElementById("bulkClearBtn"), "click", () => {
      selectedContactIds.clear();
      renderTable();
    });
    addListener(document.getElementById("bulkActivateBtn"), "click", handleBulkActivate);
    addListener(document.getElementById("bulkDeactivateBtn"), "click", handleBulkDeactivate);
    addListener(document.getElementById("bulkAssignCOABtn"), "click", () => {
      document.getElementById("bulkCOAModal")?.classList.add("show");
    });
    addListener(document.getElementById("cancelBulkCOABtn"), "click", () => {
      document.getElementById("bulkCOAModal")?.classList.remove("show");
    });
    addListener(document.getElementById("confirmBulkCOABtn"), "click", handleBulkAssignCoa);
    addListener(document.getElementById("bulkExportBtn"), "click", handleBulkExport);

    // Header buttons
    addListener(document.getElementById("createContactBtn"), "click", openCreateContactModal);
    const importBtn = document.getElementById("importContactsButton") || document.getElementById("importContactsBtn");
    addListener(importBtn, "click", openImportContactsModal);

    // Import modal controls
    addListener(document.getElementById("importContactsModalCloseBtn"), "click", closeImportContactsModal);
    addListener(document.getElementById("importCancelBtn"), "click", closeImportContactsModal);
    addListener(document.getElementById("downloadContactTemplateBtn"), "click", handleDownloadContactTemplate);
    addListener(document.getElementById("importContactsForm"), "submit", handleImportContactsSubmit);

    // Modal controls
    addListener(document.getElementById("modalCloseBtn"), "click", () => {
      document.getElementById("contactModal")?.classList.remove("show");
    });
    addListener(document.getElementById("modalCancelBtn"), "click", () => {
      document.getElementById("contactModal")?.classList.remove("show");
    });
    addListener(document.getElementById("contactForm"), "submit", (e) => {
      e.preventDefault();
      saveContact(false);
    });
    addListener(document.getElementById("modalSaveAndCreateRuleBtn"), "click", () => {
      saveContact(true);
    });
    addListener(document.getElementById("addPatternRowBtn"), "click", () => addPatternRow());

    const patternRepeater = document.getElementById("patternRepeater");
    if (patternRepeater) {
      addListener(patternRepeater, "click", (e) => {
        const delBtn = e.target.closest(".btn-icon-del");
        if (delBtn) {
          delBtn.closest(".pattern-row")?.remove();
        }
      });
    }

    // Keyboard shortcut
    const keyHandler = (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        document.getElementById("contactSearch")?.focus();
      }
      if (e.key === "Escape") {
        document.getElementById("contactModal")?.classList.remove("show");
        document.getElementById("deactivateModal")?.classList.remove("show");
        document.getElementById("bulkCOAModal")?.classList.remove("show");
        document.getElementById("rowDropdown")?.classList.remove("show");
      }
    };
    document.addEventListener("keydown", keyHandler);
    registerCleanup(() => document.removeEventListener("keydown", keyHandler));
  }

  async function init(params = {}) {
    console.log("[PageController] Initializing contacts-merchants");
    setupEventListeners();
    await loadData();
  }

  function destroy() {
    console.log("[PageController] Destroying contacts-merchants");
    while (_activeCleanup.length > 0) {
      const cleanup = _activeCleanup.pop();
      try { cleanup(); } catch (e) { console.warn(e); }
    }
  }

  window.PageControllers = window.PageControllers || {};
  window.PageControllers["contacts-merchants"] = { init, destroy };

  if (typeof module !== "undefined" && module.exports) {
    module.exports = { init, destroy };
  }
})();
