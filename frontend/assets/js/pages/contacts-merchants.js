/**
 * Page Controller for contacts-merchants
 * Route: #contacts-merchants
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

  function escapeHtml(str) {
    if (!str) return "";
    return String(str)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function showToast(msg, type = "success") {
    const toastMessage = document.getElementById('toastMessage');
    const toastNotification = document.getElementById('toastNotification');
    if (toastMessage && toastNotification) {
      toastMessage.textContent = msg;
      toastNotification.style.background = type === "error" ? "var(--red, #b42318)" : "";
      toastNotification.classList.add('show');
      setTimeout(() => {
        toastNotification.classList.remove('show');
        toastNotification.style.background = "";
      }, 3200);
    }
  }

  async function loadData() {
    try {
      const companyId = (typeof Auth !== "undefined" && Auth.getActiveCompanyId()) || null;
      if (!companyId) {
        contactsData = [];
        coaAccounts = [];
        renderTable();
        updateMetrics();
        const tbody = document.getElementById('contactsTableBody');
        if (tbody) {
          tbody.innerHTML = `
            <tr>
              <td colspan="11" style="text-align:center;padding:48px 20px;">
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

      const [resContacts, resCoa] = await Promise.allSettled([
        apiGet(`/contacts?company_id=${companyId}`),
        apiGet(`/chart-of-accounts?company_id=${companyId}`)
      ]);

      if (resCoa.status === "fulfilled" && Array.isArray(resCoa.value)) {
        coaAccounts = resCoa.value;
      } else {
        coaAccounts = [];
      }
      populateCoaDropdowns();

      if (resContacts.status === "fulfilled" && Array.isArray(resContacts.value)) {
        contactsData = resContacts.value.map(c => {
          const matchedCoa = coaAccounts.find(a => a.id === c.default_account_id);
          const defaultCoaStr = matchedCoa ? `${matchedCoa.account_code} · ${matchedCoa.account_name}` : "None";

          return {
            id: c.id,
            name: c.name,
            legalName: c.name,
            type: c.type || "OTHER",
            patterns: [],
            default_account_id: c.default_account_id || null,
            defaultCOA: defaultCoaStr,
            secondaryCOA: "None",
            email: c.email || "",
            phone: c.phone || "",
            taxNumber: c.tax_number || "",
            transactionsCount: 0,
            totalInflow: 0.00,
            totalOutflow: 0.00,
            lastSeen: "—",
            rulesCount: 0,
            status: c.is_active ? (c.default_account_id ? "Active" : "Needs Mapping") : "Inactive",
            userConfirmed: true,
            company: `Company #${companyId}`,
            notes: ""
          };
        });
      } else {
        contactsData = [];
      }
    } catch (e) {
      console.warn("[Contacts] Error loading data from API:", e);
      contactsData = [];
    }
    renderTable();
    updateMetrics();
  }

  function populateCoaDropdowns() {
    const defaultSelect = document.getElementById('formDefaultCOA');
    const bulkSelect = document.getElementById('bulkCOASelect');

    const buildOptions = (includeNone = true) => {
      let html = includeNone ? '<option value="">-- Needs Mapping (None) --</option>' : '';
      coaAccounts.forEach(acc => {
        html += `<option value="${acc.id}">${acc.account_code} · ${acc.account_name} (${acc.type})</option>`;
      });
      return html;
    };

    if (defaultSelect) {
      defaultSelect.innerHTML = buildOptions(true);
    }
    if (bulkSelect) {
      bulkSelect.innerHTML = buildOptions(false);
    }
  }

  function updateMetrics() {
    const suppliers = contactsData.filter(c => c.type === 'SUPPLIER').length;
    const customers = contactsData.filter(c => c.type === 'CUSTOMER').length;
    const employees = contactsData.filter(c => c.type === 'EMPLOYEE').length;
    const directors = contactsData.filter(c => c.type === 'DIRECTOR').length;
    const unmapped = contactsData.filter(c => !c.default_account_id || c.status === 'Needs Mapping').length;

    const setEl = (id, val) => {
      const el = document.getElementById(id);
      if (el) el.textContent = val;
    };

    setEl('metricTotal', contactsData.length);
    setEl('metricSuppliers', suppliers);
    setEl('metricCustomers', customers);
    setEl('metricEmployees', employees);
    setEl('metricDirectors', directors);
    setEl('metricUnmapped', unmapped);
  }

  function getFilteredContacts() {
    const contactSearch = document.getElementById('contactSearch');
    const typeFilter = document.getElementById('typeFilter');
    const statusFilter = document.getElementById('statusFilter');

    const query = (contactSearch?.value || '').trim().toLowerCase();
    const type = typeFilter?.value || 'all';
    const status = statusFilter?.value || 'all';

    return contactsData.filter(c => {
      if (query) {
        const matchQuery =
          c.name.toLowerCase().includes(query) ||
          (c.legalName && c.legalName.toLowerCase().includes(query)) ||
          (c.email && c.email.toLowerCase().includes(query)) ||
          (c.phone && c.phone.toLowerCase().includes(query)) ||
          (c.defaultCOA && c.defaultCOA.toLowerCase().includes(query));
        if (!matchQuery) return false;
      }

      if (type !== 'all' && c.type !== type) return false;
      if (status !== 'all' && c.status !== status) return false;

      if (currentFilterChip) {
        if (currentFilterChip === 'SUPPLIER' && c.type !== 'SUPPLIER') return false;
        if (currentFilterChip === 'CUSTOMER' && c.type !== 'CUSTOMER') return false;
        if (currentFilterChip === 'EMPLOYEE' && c.type !== 'EMPLOYEE') return false;
        if (currentFilterChip === 'DIRECTOR' && c.type !== 'DIRECTOR') return false;
        if (currentFilterChip === 'Needs Mapping' && c.status !== 'Needs Mapping') return false;
      }

      return true;
    });
  }

  function renderTable() {
    const tbody = document.getElementById('contactsTableBody');
    const emptyState = document.getElementById('emptyState');
    const selectAllCheckbox = document.getElementById('selectAllCheckbox');
    if (!tbody) return;

    const filtered = getFilteredContacts();
    tbody.innerHTML = '';

    if (filtered.length === 0) {
      if (emptyState) emptyState.style.display = 'block';
      if (selectAllCheckbox) selectAllCheckbox.checked = false;
      updateBulkBar();
      return;
    }

    if (emptyState) emptyState.style.display = 'none';

    filtered.forEach(c => {
      const tr = document.createElement('tr');
      tr.className = selectedContactIds.has(c.id) ? 'focused' : '';

      let statusBadge = `<span class="status-pill active"><span class="material-symbols-outlined" style="font-size:10px">check_circle</span>Active</span>`;
      if (c.status === 'Inactive') {
        statusBadge = `<span class="status-pill inactive"><span class="material-symbols-outlined" style="font-size:10px">cancel</span>Inactive</span>`;
      } else if (c.status === 'Needs Mapping') {
        statusBadge = `<span class="status-pill needs-mapping"><span class="material-symbols-outlined" style="font-size:10px">warning</span>Needs Mapping</span>`;
      }

      const typeClass = `type-${(c.type || 'other').toLowerCase()}`;
      const typeBadge = `<span class="type-badge ${typeClass}">${c.type}</span>`;

      tr.innerHTML = `
        <td class="center"><input type="checkbox" class="checkbox row-checkbox" data-id="${c.id}" ${selectedContactIds.has(c.id) ? 'checked' : ''}></td>
        <td>${statusBadge}</td>
        <td>
          <a href="#/contacts-merchants/${c.id}" style="font-weight:600;color:var(--text);text-decoration:none">${escapeHtml(c.name)}</a>
        </td>
        <td>${typeBadge}</td>
        <td>${escapeHtml(c.defaultCOA)}</td>
        <td>${escapeHtml(c.email || '—')}</td>
        <td>${escapeHtml(c.phone || '—')}</td>
        <td class="mono">${escapeHtml(c.taxNumber || '—')}</td>
        <td class="center">
          <button class="btn-icon row-more-btn" data-id="${c.id}" title="Actions">
            <span class="material-symbols-outlined">more_vert</span>
          </button>
        </td>
      `;
      tbody.appendChild(tr);
    });

    if (selectAllCheckbox) {
      selectAllCheckbox.checked = filtered.length > 0 && filtered.every(c => selectedContactIds.has(c.id));
    }
    updateBulkBar();
  }

  function updateBulkBar() {
    const bulkBar = document.getElementById('bulkBar');
    const bulkCount = document.getElementById('bulkCount');
    if (!bulkBar) return;
    const count = selectedContactIds.size;
    if (bulkCount) bulkCount.textContent = count;
    bulkBar.classList.toggle('show', count > 0);
  }

  function addPatternRow(pattern = { matchType: 'PREFIX', text: '', direction: 'OUT', confidence: 95 }) {
    const patternRepeater = document.getElementById('patternRepeater');
    if (!patternRepeater) return;
    const row = document.createElement('div');
    row.className = 'pattern-row';
    row.innerHTML = `
      <select class="form-select pattern-match-type" style="height:30px;font-size:10px">
        <option value="PREFIX" ${pattern.matchType === 'PREFIX' ? 'selected' : ''}>PREFIX</option>
        <option value="CONTAINS" ${pattern.matchType === 'CONTAINS' ? 'selected' : ''}>CONTAINS</option>
        <option value="EXACT" ${pattern.matchType === 'EXACT' ? 'selected' : ''}>EXACT</option>
        <option value="REGEX" ${pattern.matchType === 'REGEX' ? 'selected' : ''}>REGEX</option>
        <option value="NORMALIZED_MERCHANT" ${pattern.matchType === 'NORMALIZED_MERCHANT' ? 'selected' : ''}>NORMALIZED</option>
      </select>
      <input type="text" class="form-input pattern-text" style="height:30px;font-size:10px" placeholder="E.g. AWS EMEA" value="${escapeHtml(pattern.text)}">
      <select class="form-select pattern-direction" style="height:30px;font-size:10px">
        <option value="OUT" ${pattern.direction === 'OUT' ? 'selected' : ''}>OUT</option>
        <option value="IN" ${pattern.direction === 'IN' ? 'selected' : ''}>IN</option>
        <option value="ANY" ${pattern.direction === 'ANY' ? 'selected' : ''}>ANY</option>
      </select>
      <input type="number" class="form-input pattern-confidence" style="height:30px;font-size:10px" value="${pattern.confidence || 95}" min="1" max="100">
      <button type="button" class="btn-icon-del" title="Remove pattern">&times;</button>
    `;
    patternRepeater.appendChild(row);
  }

  function openCreateContactModal() {
    const companyId = (typeof Auth !== "undefined" && Auth.getActiveCompanyId()) || null;
    if (!companyId) {
      showToast("Please select or create an active company first.", "error");
      return;
    }
    editingContactId = null;
    const title = document.getElementById('contactModalTitle');
    if (title) title.textContent = 'Create Contact / Merchant';
    const form = document.getElementById('contactForm');
    if (form) form.reset();

    const activeCb = document.getElementById('formActive');
    if (activeCb) activeCb.checked = true;

    populateCoaDropdowns();

    const patternRepeater = document.getElementById('patternRepeater');
    if (patternRepeater) {
      const existingRows = patternRepeater.querySelectorAll('.pattern-row:not(.pattern-row-head)');
      existingRows.forEach(r => r.remove());
      addPatternRow();
    }

    const modal = document.getElementById('contactModal');
    if (modal) modal.classList.add('show');
  }

  function openEditContactModal(id) {
    const c = contactsData.find(x => x.id === id);
    if (!c) return;
    editingContactId = id;

    const title = document.getElementById('contactModalTitle');
    if (title) title.textContent = `Edit Contact: ${c.name}`;

    populateCoaDropdowns();

    const setVal = (fid, val) => {
      const el = document.getElementById(fid);
      if (el) el.value = val || '';
    };

    setVal('formContactName', c.name);
    setVal('formLegalName', c.legalName);
    setVal('formType', c.type);
    setVal('formEmail', c.email);
    setVal('formPhone', c.phone);
    setVal('formTaxNumber', c.taxNumber);

    const coaSelect = document.getElementById('formDefaultCOA');
    if (coaSelect && c.default_account_id) {
      coaSelect.value = c.default_account_id;
    }

    const activeCb = document.getElementById('formActive');
    if (activeCb) activeCb.checked = c.status !== 'Inactive';

    const modal = document.getElementById('contactModal');
    if (modal) modal.classList.add('show');
  }

  function openDeactivateModal(id) {
    const c = contactsData.find(x => x.id === id);
    if (!c) return;
    activeDropdownContactId = id;
    const title = document.getElementById('deactivateTitle');
    if (title) title.textContent = `Deactivate ${c.name}?`;
    const modal = document.getElementById('deactivateModal');
    if (modal) modal.classList.add('show');
  }

  async function saveContact(andCreateRule) {
    const nameInput = document.getElementById('formContactName');
    const name = nameInput ? nameInput.value.trim() : '';
    if (!name) {
      showToast('Contact Name is required.', 'error');
      return;
    }

    const type = document.getElementById('formType')?.value || 'OTHER';
    const email = document.getElementById('formEmail')?.value.trim() || null;
    const phone = document.getElementById('formPhone')?.value.trim() || null;
    const taxNumber = document.getElementById('formTaxNumber')?.value.trim() || null;
    const coaVal = document.getElementById('formDefaultCOA')?.value;
    const default_account_id = coaVal ? parseInt(coaVal, 10) : null;
    const isActive = document.getElementById('formActive')?.checked ?? true;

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
          email,
          phone,
          tax_number: taxNumber,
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
          email,
          phone,
          tax_number: taxNumber,
          default_account_id,
          is_active: isActive
        };
        await apiPost('/contacts', payload);
        showToast(`Contact "${name}" created successfully.`);
      }

      const modal = document.getElementById('contactModal');
      if (modal) modal.classList.remove('show');

      await loadData();

      if (andCreateRule) {
        window.location.hash = `#/classification-rules?contact=${encodeURIComponent(name)}`;
      }
    } catch (err) {
      console.error("[Contacts] Save contact failed:", err);
      showToast("Failed to save contact: " + (err.message || err), "error");
    }
  }

  async function handleConfirmDeactivate() {
    if (!activeDropdownContactId) return;
    const modal = document.getElementById('deactivateModal');

    try {
      await apiPatch(`/contacts/${activeDropdownContactId}/deactivate`);
      showToast("Contact deactivated successfully.");
      if (modal) modal.classList.remove('show');
      await loadData();
    } catch (err) {
      showToast("Failed to deactivate contact: " + (err.message || err), "error");
    }
  }

  async function handleBulkActivate() {
    if (selectedContactIds.size === 0) return;
    const ids = Array.from(selectedContactIds);
    try {
      await Promise.all(ids.map(id => apiPut(`/contacts/${id}`, { is_active: true })));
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
    const coaVal = document.getElementById('bulkCOASelect')?.value;
    if (!coaVal) {
      showToast("Please select a Chart of Accounts entry.", "error");
      return;
    }
    const coaId = parseInt(coaVal, 10);
    const ids = Array.from(selectedContactIds);

    try {
      await Promise.all(ids.map(id => apiPut(`/contacts/${id}`, { default_account_id: coaId })));
      showToast(`Assigned account to ${ids.length} contacts.`);
      const modal = document.getElementById('bulkCOAModal');
      if (modal) modal.classList.remove('show');
      selectedContactIds.clear();
      await loadData();
    } catch (err) {
      showToast("Bulk assign error: " + (err.message || err), "error");
    }
  }

  function handleBulkExport() {
    const list = contactsData.filter(c => selectedContactIds.has(c.id));
    const target = list.length > 0 ? list : contactsData;
    let csv = "ID,Name,Type,DefaultAccount,Email,Phone,TaxNumber,Status\n";
    target.forEach(c => {
      csv += `"${c.id}","${c.name}","${c.type}","${c.defaultCOA}","${c.email}","${c.phone}","${c.taxNumber}","${c.status}"\n`;
    });
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const link = document.createElement("a");
    link.href = URL.createObjectURL(blob);
    link.download = `contacts_export_${new Date().toISOString().slice(0, 10)}.csv`;
    link.click();
    showToast(`Exported ${target.length} contacts to CSV`);
  }

  function resetFilters() {
    const s = document.getElementById('contactSearch');
    if (s) s.value = '';
    const t = document.getElementById('typeFilter');
    if (t) t.value = 'all';
    const st = document.getElementById('statusFilter');
    if (st) st.value = 'all';
    currentFilterChip = null;
    document.querySelectorAll('#quickChips .chip').forEach(b => b.classList.remove('active'));
    document.querySelectorAll('#metricsStrip .summary-card').forEach(c => c.classList.remove('active-metric'));
    const allMetric = document.querySelector('#metricsStrip .summary-card[data-filter="all"]');
    if (allMetric) allMetric.classList.add('active-metric');
    selectedContactIds.clear();
    renderTable();
    showToast('Filters reset');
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
        alertBox.textContent = "Please select a CSV file to import.";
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
    addListener(document.getElementById('menuBtn'), 'click', () => {
      document.body.classList.toggle('menu-open');
    });

    // Density toggle
    const denseComfortable = document.getElementById('denseComfortable');
    const denseCompact = document.getElementById('denseCompact');
    addListener(denseComfortable, 'click', () => {
      document.getElementById('contactsTable')?.classList.remove('compact');
      denseComfortable?.classList.add('active');
      denseCompact?.classList.remove('active');
    });
    addListener(denseCompact, 'click', () => {
      document.getElementById('contactsTable')?.classList.add('compact');
      denseCompact?.classList.add('active');
      denseComfortable?.classList.remove('active');
    });

    // Filter elements
    ['contactSearch', 'typeFilter', 'statusFilter', 'accountFilter', 'hasRulesFilter', 'activityFilter'].forEach(id => {
      const el = document.getElementById(id);
      addListener(el, 'input', () => {
        selectedContactIds.clear();
        renderTable();
      });
      addListener(el, 'change', () => {
        selectedContactIds.clear();
        renderTable();
      });
    });

    addListener(document.getElementById('resetFiltersBtn'), 'click', resetFilters);
    addListener(document.getElementById('emptyResetBtn'), 'click', resetFilters);

    // Quick chips
    document.querySelectorAll('#quickChips .chip').forEach(btn => {
      addListener(btn, 'click', () => {
        const chipType = btn.getAttribute('data-chip');
        if (currentFilterChip === chipType) {
          currentFilterChip = null;
          btn.classList.remove('active');
        } else {
          document.querySelectorAll('#quickChips .chip').forEach(b => b.classList.remove('active'));
          currentFilterChip = chipType;
          btn.classList.add('active');
        }
        selectedContactIds.clear();
        renderTable();
      });
    });

    // Select all
    addListener(document.getElementById('selectAllCheckbox'), 'change', (e) => {
      const filtered = getFilteredContacts();
      if (e.target.checked) {
        filtered.forEach(c => selectedContactIds.add(c.id));
      } else {
        selectedContactIds.clear();
      }
      renderTable();
    });

    // Table body delegation
    const contactsTableBody = document.getElementById('contactsTableBody');
    if (contactsTableBody) {
      addListener(contactsTableBody, 'change', (e) => {
        if (e.target.classList.contains('row-checkbox')) {
          const id = parseInt(e.target.getAttribute('data-id'), 10);
          if (e.target.checked) selectedContactIds.add(id);
          else selectedContactIds.delete(id);
          updateBulkBar();
          e.target.closest('tr')?.classList.toggle('focused', e.target.checked);
        }
      });

      addListener(contactsTableBody, 'click', (e) => {
        const btn = e.target.closest('.row-more-btn');
        if (btn) {
          e.stopPropagation();
          const id = parseInt(btn.getAttribute('data-id'), 10);
          activeDropdownContactId = id;
          const rowDropdown = document.getElementById('rowDropdown');
          if (rowDropdown) {
            const rect = btn.getBoundingClientRect();
            rowDropdown.style.top = `${rect.bottom + window.scrollY + 4}px`;
            rowDropdown.style.left = `${Math.min(rect.left + window.scrollX - 100, window.innerWidth - 180)}px`;
            rowDropdown.classList.add('show');
          }
        }
      });
    }

    // Dropdown items
    addListener(document.getElementById('menuView'), 'click', () => {
      if (activeDropdownContactId) window.location.hash = `#/contacts-merchants/${activeDropdownContactId}`;
      document.getElementById('rowDropdown')?.classList.remove('show');
    });
    addListener(document.getElementById('menuEdit'), 'click', () => {
      if (activeDropdownContactId) openEditContactModal(activeDropdownContactId);
      document.getElementById('rowDropdown')?.classList.remove('show');
    });
    addListener(document.getElementById('menuCreateRule'), 'click', () => {
      if (activeDropdownContactId) {
        const c = contactsData.find(x => x.id === activeDropdownContactId);
        window.location.hash = `#/classification-rules?contact=${encodeURIComponent(c?.name || '')}`;
      }
      document.getElementById('rowDropdown')?.classList.remove('show');
    });
    addListener(document.getElementById('menuTransactions'), 'click', () => {
      if (activeDropdownContactId) {
        const c = contactsData.find(x => x.id === activeDropdownContactId);
        window.location.hash = `#/transactions?search=${encodeURIComponent(c?.name || '')}`;
      }
      document.getElementById('rowDropdown')?.classList.remove('show');
    });
    addListener(document.getElementById('menuDeactivate'), 'click', () => {
      if (activeDropdownContactId) openDeactivateModal(activeDropdownContactId);
      document.getElementById('rowDropdown')?.classList.remove('show');
    });

    // Close dropdown on outside click
    const docClickHandler = (e) => {
      if (!e.target.closest('#rowDropdown') && !e.target.closest('.row-more-btn')) {
        document.getElementById('rowDropdown')?.classList.remove('show');
      }
    };
    document.addEventListener('click', docClickHandler);
    registerCleanup(() => document.removeEventListener('click', docClickHandler));

    // Deactivate Modal
    addListener(document.getElementById('cancelDeactivateBtn'), 'click', () => {
      document.getElementById('deactivateModal')?.classList.remove('show');
    });
    addListener(document.getElementById('confirmDeactivateBtn'), 'click', handleConfirmDeactivate);

    // Bulk buttons
    addListener(document.getElementById('bulkClearBtn'), 'click', () => {
      selectedContactIds.clear();
      renderTable();
    });
    addListener(document.getElementById('bulkActivateBtn'), 'click', handleBulkActivate);
    addListener(document.getElementById('bulkDeactivateBtn'), 'click', handleBulkDeactivate);
    addListener(document.getElementById('bulkAssignCOABtn'), 'click', () => {
      document.getElementById('bulkCOAModal')?.classList.add('show');
    });
    addListener(document.getElementById('cancelBulkCOABtn'), 'click', () => {
      document.getElementById('bulkCOAModal')?.classList.remove('show');
    });
    addListener(document.getElementById('confirmBulkCOABtn'), 'click', handleBulkAssignCoa);
    addListener(document.getElementById('bulkExportBtn'), 'click', handleBulkExport);

    // Header buttons
    addListener(document.getElementById('createContactBtn'), 'click', openCreateContactModal);
    const importBtn = document.getElementById('importContactsButton') || document.getElementById('importContactsBtn');
    addListener(importBtn, 'click', openImportContactsModal);

    // Import modal controls
    addListener(document.getElementById('importContactsModalCloseBtn'), 'click', closeImportContactsModal);
    addListener(document.getElementById('importCancelBtn'), 'click', closeImportContactsModal);
    addListener(document.getElementById('downloadContactTemplateBtn'), 'click', handleDownloadContactTemplate);
    addListener(document.getElementById('importContactsForm'), 'submit', handleImportContactsSubmit);

    // Modal controls
    addListener(document.getElementById('modalCloseBtn'), 'click', () => {
      document.getElementById('contactModal')?.classList.remove('show');
    });
    addListener(document.getElementById('modalCancelBtn'), 'click', () => {
      document.getElementById('contactModal')?.classList.remove('show');
    });
    addListener(document.getElementById('contactForm'), 'submit', (e) => {
      e.preventDefault();
      saveContact(false);
    });
    addListener(document.getElementById('modalSaveAndCreateRuleBtn'), 'click', () => {
      saveContact(true);
    });
    addListener(document.getElementById('addPatternRowBtn'), 'click', () => addPatternRow());

    const patternRepeater = document.getElementById('patternRepeater');
    if (patternRepeater) {
      addListener(patternRepeater, 'click', (e) => {
        const delBtn = e.target.closest('.btn-icon-del');
        if (delBtn) {
          delBtn.closest('.pattern-row')?.remove();
        }
      });
    }

    // Keyboard shortcut
    const keyHandler = (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        document.getElementById('contactSearch')?.focus();
      }
      if (e.key === 'Escape') {
        document.getElementById('contactModal')?.classList.remove('show');
        document.getElementById('deactivateModal')?.classList.remove('show');
        document.getElementById('bulkCOAModal')?.classList.remove('show');
        document.getElementById('rowDropdown')?.classList.remove('show');
      }
    };
    document.addEventListener('keydown', keyHandler);
    registerCleanup(() => document.removeEventListener('keydown', keyHandler));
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
