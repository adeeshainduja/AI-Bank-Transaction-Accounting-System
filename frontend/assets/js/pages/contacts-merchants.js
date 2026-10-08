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

  // --- Original Page Logic Start ---
// Live Counterparties loaded from API
    let contactsData = [];

    let selectedContactIds = new Set();
    let currentFilterChip = null;
    let activeDropdownContactId = null;
    let editingContactId = null;

    // DOM Elements
    const contactsTableBody = document.getElementById('contactsTableBody');
    const selectAllCheckbox = document.getElementById('selectAllCheckbox');
    const bulkBar = document.getElementById('bulkBar');
    const bulkCount = document.getElementById('bulkCount');
    const emptyState = document.getElementById('emptyState');
    const toastNotification = document.getElementById('toastNotification');
    const toastMessage = document.getElementById('toastMessage');

    // Filter Elements
    const contactSearch = document.getElementById('contactSearch');
    const typeFilter = document.getElementById('typeFilter');
    const statusFilter = document.getElementById('statusFilter');
    const accountFilter = document.getElementById('accountFilter');
    const hasRulesFilter = document.getElementById('hasRulesFilter');
    const activityFilter = document.getElementById('activityFilter');
    const companyFilter = document.getElementById('companyFilter');
    const resetFiltersBtn = document.getElementById('resetFiltersBtn');
    const emptyResetBtn = document.getElementById('emptyResetBtn');

    // Modals
    const contactModal = document.getElementById('contactModal');
    const deactivateModal = document.getElementById('deactivateModal');
    const bulkCOAModal = document.getElementById('bulkCOAModal');
    const rowDropdown = document.getElementById('rowDropdown');
    const patternRepeater = document.getElementById('patternRepeater');

    async function loadData() {
      try {
        const companyId = (typeof Auth !== "undefined" && Auth.getActiveCompanyId()) || null;
        if (!companyId) {
          contactsData = [];
          renderTable();
          updateMetrics();
          const tbody = document.getElementById('contactsTbody');
          if (tbody) {
            tbody.innerHTML = `
              <tr>
                <td colspan="11" style="text-align:center;padding:48px 20px;">
                  <div style="max-width:480px;margin:0 auto;">
                    <span class="material-symbols-outlined" style="font-size:36px;color:var(--muted);display:block;margin-bottom:10px;">domain_disabled</span>
                    <div style="font-size:14px;font-weight:700;color:var(--text);margin-bottom:6px;">No company selected</div>
                    <div style="font-size:12px;color:var(--muted);line-height:1.4;margin-bottom:16px;">
                      Create or select a company before managing contacts and merchants.
                    </div>
                    <a href="#/companies" class="btn btn-primary" style="font-size:11px;">Go to Companies</a>
                  </div>
                </td>
              </tr>
            `;
          }
          return;
        }

        if (typeof apiGet === "function") {
          const res = await apiGet(`/contacts?company_id=${companyId}`);
          if (Array.isArray(res)) {
            contactsData = res.map(c => ({
              id: c.id,
              name: c.name,
              legalName: c.name,
              type: c.type || "OTHER",
              patterns: [],
              defaultCOA: c.default_account_id ? `Account #${c.default_account_id}` : "None",
              secondaryCOA: "None",
              email: c.email || "",
              phone: c.phone || "",
              taxNumber: c.tax_number || "",
              transactionsCount: 0,
              totalInflow: 0.00,
              totalOutflow: 0.00,
              lastSeen: "—",
              rulesCount: 0,
              status: c.is_active ? "Active" : "Inactive",
              userConfirmed: true,
              company: "",
              notes: ""
            }));
          } else {
            contactsData = [];
          }
        }
      } catch (e) {
        console.warn("Unable to load contacts from API", e);
        contactsData = [];
      }
      renderTable();
      updateMetrics();
    }

    async function init() {
      setupEventListeners();
      await loadData();
    }

    function showToast(msg) {
      toastMessage.textContent = msg;
      toastNotification.classList.add('show');
      setTimeout(() => toastNotification.classList.remove('show'), 3200);
    }

    function updateMetrics() {
      const suppliers = contactsData.filter(c => c.type === 'SUPPLIER').length;
      const customers = contactsData.filter(c => c.type === 'CUSTOMER').length;
      const employees = contactsData.filter(c => c.type === 'EMPLOYEE').length;
      const directors = contactsData.filter(c => c.type === 'DIRECTOR').length;
      const unmapped = contactsData.filter(c => !c.defaultCOA || c.defaultCOA === 'None' || c.status === 'Needs Mapping').length;

      document.getElementById('metricTotal').textContent = contactsData.length;
      document.getElementById('metricSuppliers').textContent = suppliers;
      document.getElementById('metricCustomers').textContent = customers;
      document.getElementById('metricEmployees').textContent = employees;
      document.getElementById('metricDirectors').textContent = directors;
      document.getElementById('metricUnmapped').textContent = unmapped;
    }

    function getFilteredContacts() {
      const query = (contactSearch.value || '').trim().toLowerCase();
      const type = typeFilter.value;
      const status = statusFilter.value;
      const acc = accountFilter.value;
      const hasRules = hasRulesFilter.value;

      return contactsData.filter(c => {
        // Query search
        if (query) {
          const matchQuery =
            c.name.toLowerCase().includes(query) ||
            (c.legalName && c.legalName.toLowerCase().includes(query)) ||
            (c.email && c.email.toLowerCase().includes(query)) ||
            (c.phone && c.phone.toLowerCase().includes(query)) ||
            (c.defaultCOA && c.defaultCOA.toLowerCase().includes(query)) ||
            c.patterns.some(p => p.text.toLowerCase().includes(query));
          if (!matchQuery) return false;
        }

        // Type
        if (type !== 'all' && c.type !== type) return false;

        // Status
        if (status !== 'all' && c.status !== status) return false;

        // Account
        if (acc !== 'all') {
          if (acc === 'none' && c.defaultCOA !== 'None' && c.defaultCOA !== '') return false;
          if (acc !== 'none' && !c.defaultCOA.startsWith(acc)) return false;
        }

        // Has Rules
        if (hasRules === 'yes' && c.rulesCount === 0) return false;
        if (hasRules === 'no' && c.rulesCount > 0) return false;

        // Quick Chips
        if (currentFilterChip) {
          if (['SUPPLIER', 'CUSTOMER', 'EMPLOYEE', 'DIRECTOR', 'BANK'].includes(currentFilterChip)) {
            if (c.type !== currentFilterChip) return false;
          } else if (currentFilterChip === 'unmapped') {
            if (c.defaultCOA && c.defaultCOA !== 'None') return false;
          } else if (currentFilterChip === 'frequent') {
            if (c.transactionsCount < 10) return false;
          } else if (currentFilterChip === 'needs_mapping') {
            if (c.status !== 'Needs Mapping' && c.defaultCOA && c.defaultCOA !== 'None') return false;
          }
        }

        return true;
      });
    }

    function formatLKR(val) {
      if (!val || val === 0) return 'LKR 0.00';
      return 'LKR ' + val.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    }

    function renderTable() {
      const filtered = getFilteredContacts();
      contactsTableBody.innerHTML = '';

      if (filtered.length === 0) {
        emptyState.classList.add('show');
        document.getElementById('contactsTable').style.display = 'none';
      } else {
        emptyState.classList.remove('show');
        document.getElementById('contactsTable').style.display = 'table';

        filtered.forEach(c => {
          const tr = document.createElement('tr');
          const isChecked = selectedContactIds.has(c.id);
          if (isChecked) tr.classList.add('focused');

          // Status class
          let statusClass = 'active';
          if (c.status === 'Inactive') statusClass = 'inactive';
          if (c.status === 'Needs Mapping') statusClass = 'needs-mapping';

          // Type badge style
          const typeLower = c.type.toLowerCase();
          const typeBadgeClass = `type-${typeLower}`;

          // Patterns HTML
          let patternsHtml = '';
          if (c.patterns && c.patterns.length > 0) {
            const firstTwo = c.patterns.slice(0, 2);
            firstTwo.forEach(p => {
              patternsHtml += `<span class="pattern-pill" title="${escapeHtml(p.text)}">${escapeHtml(p.text)}</span>`;
            });
            if (c.patterns.length > 2) {
              patternsHtml += `<span class="pattern-pill more">+${c.patterns.length - 2}</span>`;
            }
          } else {
            patternsHtml = '<span style="color:var(--muted);font-size:10px">—</span>';
          }

          tr.innerHTML = `
            <td class="center">
              <input type="checkbox" class="checkbox row-checkbox" data-id="${c.id}" ${isChecked ? 'checked' : ''}>
            </td>
            <td>
              <span class="status-pill ${statusClass}">
                <span style="font-size:10px">&bull;</span> ${c.status}
              </span>
            </td>
            <td>
              <a href="#/contacts-merchants/${c.id}" style="font-weight:700;color:var(--text);display:block" title="View contact detail">
                ${escapeHtml(c.name)}
              </a>
              <span style="font-size:9px;color:var(--muted)">${escapeHtml(c.legalName || c.email || 'Counterparty')}</span>
            </td>
            <td>
              <span class="type-badge ${typeBadgeClass}">${c.type}</span>
            </td>
            <td>
              ${patternsHtml}
            </td>
            <td>
              <span style="font-family:monospace;font-size:10px;font-weight:600;color:${c.defaultCOA === 'None' || !c.defaultCOA ? 'var(--amber)' : 'var(--blue)'}">
                ${escapeHtml(c.defaultCOA || 'Needs Mapping')}
              </span>
            </td>
            <td class="right mono" style="font-weight:700">
              ${c.transactionsCount}
            </td>
            <td class="right mono" style="color:var(--green)">
              ${formatLKR(c.totalInflow)}
            </td>
            <td class="right mono" style="color:var(--text)">
              ${formatLKR(c.totalOutflow)}
            </td>
            <td style="color:var(--muted);font-size:10px">
              ${c.lastSeen}
            </td>
            <td class="center">
              ${c.rulesCount > 0 
                ? `<span style="font-size:9px;font-weight:700;color:var(--blue)">${c.rulesCount} Active</span>` 
                : `<span style="font-size:9px;color:var(--muted)">None</span>`}
            </td>
            <td class="center">
              <div class="action-btn-group">
                <a href="#/contacts-merchants/${c.id}" class="action-btn">
                  <span>View</span>
                </a>
                <button type="button" class="action-icon-btn row-more-btn" data-id="${c.id}" title="More Actions">
                  <span class="material-symbols-outlined" style="font-size:16px">more_vert</span>
                </button>
              </div>
            </td>
          `;

          contactsTableBody.appendChild(tr);
        });
      }

      document.getElementById('paginationSummary').textContent = 
        `Showing ${filtered.length} of ${contactsData.length} contacts`;

      updateBulkBar();
    }

    function escapeHtml(str) {
      if (!str) return '';
      return String(str)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');
    }

    function updateBulkBar() {
      const count = selectedContactIds.size;
      if (count > 0) {
        bulkBar.classList.add('show');
        bulkCount.textContent = `${count} contact${count > 1 ? 's' : ''} selected`;
      } else {
        bulkBar.classList.remove('show');
      }
      selectAllCheckbox.checked = count > 0 && count === getFilteredContacts().length;
    }

    function setupEventListeners() {
      // Mobile sidebar menu toggle
      const menuBtn = document.getElementById('menuBtn');
      if (menuBtn) {
        menuBtn.addEventListener('click', () => {
          document.body.classList.toggle('menu-open');
        });
      }

      // Density toggle
      const denseComfortable = document.getElementById('denseComfortable');
      const denseCompact = document.getElementById('denseCompact');
      denseComfortable.addEventListener('click', () => {
        document.getElementById('contactsTable').classList.remove('compact');
        denseComfortable.classList.add('active');
        denseCompact.classList.remove('active');
      });
      denseCompact.addEventListener('click', () => {
        document.getElementById('contactsTable').classList.add('compact');
        denseCompact.classList.add('active');
        denseComfortable.classList.remove('active');
      });

      // Filter changes
      [contactSearch, typeFilter, statusFilter, accountFilter, hasRulesFilter, activityFilter, companyFilter].forEach(el => {
        el.addEventListener('input', () => {
          selectedContactIds.clear();
          renderTable();
        });
      });

      resetFiltersBtn.addEventListener('click', resetFilters);
      emptyResetBtn.addEventListener('click', resetFilters);

      // Quick Chips
      const chipButtons = document.querySelectorAll('#quickChips .chip');
      chipButtons.forEach(btn => {
        btn.addEventListener('click', () => {
          const chipType = btn.getAttribute('data-chip');
          if (currentFilterChip === chipType) {
            currentFilterChip = null;
            btn.classList.remove('active');
          } else {
            chipButtons.forEach(b => b.classList.remove('active'));
            currentFilterChip = chipType;
            btn.classList.add('active');
          }
          selectedContactIds.clear();
          renderTable();
        });
      });

      // Select All Checkbox
      selectAllCheckbox.addEventListener('change', (e) => {
        const filtered = getFilteredContacts();
        if (e.target.checked) {
          filtered.forEach(c => selectedContactIds.add(c.id));
        } else {
          selectedContactIds.clear();
        }
        renderTable();
      });

      // Row Checkbox
      contactsTableBody.addEventListener('change', (e) => {
        if (e.target.classList.contains('row-checkbox')) {
          const id = parseInt(e.target.getAttribute('data-id'), 10);
          if (e.target.checked) selectedContactIds.add(id);
          else selectedContactIds.delete(id);
          updateBulkBar();
          const tr = e.target.closest('tr');
          if (tr) tr.classList.toggle('focused', e.target.checked);
        }
      });

      // More Options menu button click
      contactsTableBody.addEventListener('click', (e) => {
        const btn = e.target.closest('.row-more-btn');
        if (btn) {
          e.stopPropagation();
          const id = parseInt(btn.getAttribute('data-id'), 10);
          activeDropdownContactId = id;
          const rect = btn.getBoundingClientRect();
          rowDropdown.style.top = `${rect.bottom + window.scrollY + 4}px`;
          rowDropdown.style.left = `${Math.min(rect.left + window.scrollX - 100, window.innerWidth - 180)}px`;
          rowDropdown.classList.add('show');
        }
      });

      // Close dropdown when clicking outside
      document.addEventListener('click', (e) => {
        if (!e.target.closest('#rowDropdown') && !e.target.closest('.row-more-btn')) {
          rowDropdown.classList.remove('show');
        }
      });

      // Dropdown Actions
      document.getElementById('menuView').addEventListener('click', () => {
        if (activeDropdownContactId) window.location.hash = `#/contacts-merchants/${activeDropdownContactId}`;
      });
      document.getElementById('menuEdit').addEventListener('click', () => {
        if (activeDropdownContactId) openEditContactModal(activeDropdownContactId);
        rowDropdown.classList.remove('show');
      });
      document.getElementById('menuCreateRule').addEventListener('click', () => {
        if (activeDropdownContactId) {
          const c = contactsData.find(x => x.id === activeDropdownContactId);
          const firstPat = c.patterns[0] ? encodeURIComponent(c.patterns[0].text) : '';
          window.location.href = `classification-rules.html?contact=${encodeURIComponent(c.name)}&pattern=${firstPat}`;
        }
      });
      document.getElementById('menuTransactions').addEventListener('click', () => {
        if (activeDropdownContactId) {
          const c = contactsData.find(x => x.id === activeDropdownContactId);
          window.location.href = `transactions.html?search=${encodeURIComponent(c.name)}`;
        }
      });
      document.getElementById('menuDeactivate').addEventListener('click', () => {
        if (activeDropdownContactId) openDeactivateModal(activeDropdownContactId);
        rowDropdown.classList.remove('show');
      });

      // Deactivate Modal Actions
      document.getElementById('cancelDeactivateBtn').addEventListener('click', () => {
        deactivateModal.classList.remove('show');
      });
      document.getElementById('confirmDeactivateBtn').addEventListener('click', () => {
        if (activeDropdownContactId) {
          const c = contactsData.find(x => x.id === activeDropdownContactId);
          if (c) {
            c.status = 'Inactive';
            updateMetrics();
            renderTable();
            showToast(`Contact "${c.name}" deactivated.`);
          }
        }
        deactivateModal.classList.remove('show');
      });

      // Bulk Toolbar Actions
      document.getElementById('bulkClearBtn').addEventListener('click', () => {
        selectedContactIds.clear();
        renderTable();
      });
      document.getElementById('bulkActivateBtn').addEventListener('click', () => {
        selectedContactIds.forEach(id => {
          const c = contactsData.find(x => x.id === id);
          if (c) c.status = 'Active';
        });
        updateMetrics();
        renderTable();
        showToast(`${selectedContactIds.size} contacts activated`);
      });
      document.getElementById('bulkDeactivateBtn').addEventListener('click', () => {
        selectedContactIds.forEach(id => {
          const c = contactsData.find(x => x.id === id);
          if (c) c.status = 'Inactive';
        });
        updateMetrics();
        renderTable();
        showToast(`${selectedContactIds.size} contacts deactivated`);
      });
      document.getElementById('bulkAssignCOABtn').addEventListener('click', () => {
        bulkCOAModal.classList.add('show');
      });
      document.getElementById('cancelBulkCOABtn').addEventListener('click', () => {
        bulkCOAModal.classList.remove('show');
      });
      document.getElementById('confirmBulkCOABtn').addEventListener('click', () => {
        const coa = document.getElementById('bulkCOASelect').value;
        selectedContactIds.forEach(id => {
          const c = contactsData.find(x => x.id === id);
          if (c) {
            c.defaultCOA = coa;
            if (c.status === 'Needs Mapping') c.status = 'Active';
          }
        });
        updateMetrics();
        renderTable();
        bulkCOAModal.classList.remove('show');
        showToast(`Assigned ${coa} to ${selectedContactIds.size} contacts`);
      });
      document.getElementById('bulkExportBtn').addEventListener('click', () => {
        showToast(`Exported ${selectedContactIds.size} contacts to CSV`);
      });

      // Header Actions
      document.getElementById('createContactBtn').addEventListener('click', openCreateContactModal);
      document.getElementById('importContactsBtn').addEventListener('click', () => {
        showToast('Contact CSV/ERP import wizard ready');
      });

      // Contact Form Modal Controls
      document.getElementById('modalCloseBtn').addEventListener('click', () => contactModal.classList.remove('show'));
      document.getElementById('modalCancelBtn').addEventListener('click', () => contactModal.classList.remove('show'));
      document.getElementById('contactForm').addEventListener('submit', (e) => {
        e.preventDefault();
        saveContact(false);
      });
      document.getElementById('modalSaveAndCreateRuleBtn').addEventListener('click', () => {
        saveContact(true);
      });

      document.getElementById('addPatternRowBtn').addEventListener('click', () => {
        addPatternRow();
      });

      // Pattern row deletion delegation
      patternRepeater.addEventListener('click', (e) => {
        const delBtn = e.target.closest('.btn-icon-del');
        if (delBtn) {
          const row = delBtn.closest('.pattern-row');
          if (row) row.remove();
        }
      });

      // Metric Strip filter clicks
      document.querySelectorAll('#metricsStrip .summary-card').forEach(card => {
        card.addEventListener('click', () => {
          document.querySelectorAll('#metricsStrip .summary-card').forEach(c => c.classList.remove('active-metric'));
          card.classList.add('active-metric');
          const filterKey = card.getAttribute('data-filter');
          applyMetricFilter(filterKey);
        });
      });

      // Global Search Keyboard Shortcut (Ctrl+K or Cmd+K)
      document.addEventListener('keydown', (e) => {
        if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
          e.preventDefault();
          const gs = document.getElementById('globalSearchInput') || document.getElementById('globalSearch');
          if (gs) gs.focus();
        }
        if (e.key === 'Escape') {
          contactModal.classList.remove('show');
          deactivateModal.classList.remove('show');
          bulkCOAModal.classList.remove('show');
          rowDropdown.classList.remove('show');
        }
      });
      const globalSearch = document.getElementById('globalSearchInput') || document.getElementById('globalSearch');
      if (globalSearch) {
        globalSearch.addEventListener('input', (e) => {
          contactSearch.value = e.target.value;
          renderTable();
        });
      }
    }

    function resetFilters() {
      contactSearch.value = '';
      typeFilter.value = 'all';
      statusFilter.value = 'all';
      accountFilter.value = 'all';
      hasRulesFilter.value = 'all';
      activityFilter.value = 'all';
      companyFilter.value = 'all';
      currentFilterChip = null;
      document.querySelectorAll('#quickChips .chip').forEach(b => b.classList.remove('active'));
      document.querySelectorAll('#metricsStrip .summary-card').forEach(c => c.classList.remove('active-metric'));
      document.querySelector('#metricsStrip .summary-card[data-filter="all"]').classList.add('active-metric');
      selectedContactIds.clear();
      renderTable();
      showToast('Filters reset');
    }

    function applyMetricFilter(filterKey) {
      typeFilter.value = 'all';
      statusFilter.value = 'all';
      currentFilterChip = null;
      document.querySelectorAll('#quickChips .chip').forEach(b => b.classList.remove('active'));

      if (['SUPPLIER', 'CUSTOMER', 'EMPLOYEE', 'DIRECTOR'].includes(filterKey)) {
        typeFilter.value = filterKey;
      } else if (filterKey === 'NEEDS_MAPPING') {
        statusFilter.value = 'Needs Mapping';
      }
      renderTable();
    }

    function addPatternRow(pattern = { matchType: 'PREFIX', text: '', direction: 'OUT', confidence: 95 }) {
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
        alert("Please create or select a company before adding contacts or merchants.");
        return;
      }
      editingContactId = null;
      document.getElementById('contactModalTitle').textContent = 'Create Contact / Merchant';
      document.getElementById('contactForm').reset();
      document.getElementById('formActive').checked = true;
      document.getElementById('formUserConfirmed').checked = true;

      // Clear pattern rows
      const existingRows = patternRepeater.querySelectorAll('.pattern-row:not(.pattern-row-head)');
      existingRows.forEach(r => r.remove());
      // Add one default row
      addPatternRow();

      contactModal.classList.add('show');
    }

    function openEditContactModal(id) {
      const c = contactsData.find(x => x.id === id);
      if (!c) return;
      editingContactId = id;
      document.getElementById('contactModalTitle').textContent = `Edit Contact: ${c.name}`;

      document.getElementById('formContactName').value = c.name;
      document.getElementById('formLegalName').value = c.legalName || '';
      document.getElementById('formType').value = c.type;
      document.getElementById('formEmail').value = c.email || '';
      document.getElementById('formPhone').value = c.phone || '';
      document.getElementById('formTaxNumber').value = c.taxNumber || '';
      document.getElementById('formDefaultCOA').value = c.defaultCOA || '';
      document.getElementById('formSecondaryCOA').value = c.secondaryCOA || '';
      document.getElementById('formActive').checked = c.status === 'Active';
      document.getElementById('formUserConfirmed').checked = c.userConfirmed;
      document.getElementById('formNotes').value = c.notes || '';

      // Populate pattern rows
      const existingRows = patternRepeater.querySelectorAll('.pattern-row:not(.pattern-row-head)');
      existingRows.forEach(r => r.remove());

      if (c.patterns && c.patterns.length > 0) {
        c.patterns.forEach(p => addPatternRow(p));
      } else {
        addPatternRow();
      }

      contactModal.classList.add('show');
    }

    function openDeactivateModal(id) {
      const c = contactsData.find(x => x.id === id);
      if (!c) return;
      document.getElementById('deactivateTitle').textContent = `Deactivate ${c.name}?`;
      document.getElementById('deactivateText').textContent = 
        `This counterparty will be marked Inactive and will no longer be suggested for incoming bank narrative mappings. Historical transaction records remain completely unchanged.`;
      deactivateModal.classList.add('show');
    }

    function saveContact(andCreateRule) {
      const name = document.getElementById('formContactName').value.trim();
      if (!name) {
        alert('Contact Name is required.');
        return;
      }

      const legalName = document.getElementById('formLegalName').value.trim();
      const type = document.getElementById('formType').value;
      const email = document.getElementById('formEmail').value.trim();
      const phone = document.getElementById('formPhone').value.trim();
      const taxNumber = document.getElementById('formTaxNumber').value.trim();
      const defaultCOA = document.getElementById('formDefaultCOA').value;
      const secondaryCOA = document.getElementById('formSecondaryCOA').value;
      const isActive = document.getElementById('formActive').checked;
      const userConfirmed = document.getElementById('formUserConfirmed').checked;
      const notes = document.getElementById('formNotes').value.trim();

      // Read pattern rows
      const patterns = [];
      const rowElements = patternRepeater.querySelectorAll('.pattern-row:not(.pattern-row-head)');
      rowElements.forEach(row => {
        const pText = row.querySelector('.pattern-text').value.trim();
        if (pText) {
          patterns.push({
            matchType: row.querySelector('.pattern-match-type').value,
            text: pText,
            direction: row.querySelector('.pattern-direction').value,
            confidence: parseInt(row.querySelector('.pattern-confidence').value, 10) || 95
          });
        }
      });

      let status = isActive ? 'Active' : 'Inactive';
      if (isActive && (!defaultCOA || defaultCOA === 'None')) {
        status = 'Needs Mapping';
      }

      const companyId = (typeof Auth !== "undefined" && Auth.getActiveCompanyId()) || null;
      if (!companyId) {
        alert("Please create or select a company first.");
        return;
      }

      if (editingContactId) {
        const c = contactsData.find(x => x.id === editingContactId);
        if (c) {
          c.name = name;
          c.legalName = legalName;
          c.type = type;
          c.email = email;
          c.phone = phone;
          c.taxNumber = taxNumber;
          c.defaultCOA = defaultCOA || 'None';
          c.secondaryCOA = secondaryCOA || 'None';
          c.patterns = patterns;
          c.status = status;
          c.userConfirmed = userConfirmed;
          c.notes = notes;
        }
        showToast(`Contact "${name}" updated successfully.`);
        contactModal.classList.remove('show');
        updateMetrics();
        renderTable();
      } else {
        const payload = {
          company_id: companyId,
          name: name,
          type: type,
          email: email || null,
          phone: phone || null,
          tax_number: taxNumber || null,
          is_active: isActive
        };

        if (typeof apiPost === "function") {
          apiPost('/contacts', payload).then(created => {
            const newContact = {
              id: created ? created.id : Date.now(),
              name,
              legalName,
              type,
              patterns,
              defaultCOA: defaultCOA || 'None',
              secondaryCOA: secondaryCOA || 'None',
              email,
              phone,
              taxNumber,
              transactionsCount: 0,
              totalInflow: 0.00,
              totalOutflow: 0.00,
              lastSeen: "Never",
              rulesCount: 0,
              status,
              userConfirmed,
              company: `Company #${companyId}`,
              notes
            };
            contactsData.unshift(newContact);
            showToast(`Contact "${name}" created.`);
            contactModal.classList.remove('show');
            updateMetrics();
            renderTable();
          }).catch(err => {
            alert(err.message || "Failed to create contact");
          });
        } else {
          const newContact = {
            id: Date.now(),
            name,
            legalName,
            type,
            patterns,
            defaultCOA: defaultCOA || 'None',
            secondaryCOA: secondaryCOA || 'None',
            email,
            phone,
            taxNumber,
            transactionsCount: 0,
            totalInflow: 0.00,
            totalOutflow: 0.00,
            lastSeen: "Never",
            rulesCount: 0,
            status,
            userConfirmed,
            company: `Company #${companyId}`,
            notes
          };
          contactsData.unshift(newContact);
          showToast(`Contact "${name}" created.`);
          contactModal.classList.remove('show');
          updateMetrics();
          renderTable();
        }
      }

      if (andCreateRule) {
        const pat = patterns[0] ? encodeURIComponent(patterns[0].text) : '';
        const coa = defaultCOA ? encodeURIComponent(defaultCOA) : '';
        window.location.href = `classification-rules.html?contact=${encodeURIComponent(name)}&pattern=${pat}&targetCOA=${coa}`;
      }
    }

    init();
  // --- Original Page Logic End ---

  async function init(params = {}) {
    console.log("[PageController] Initializing contacts-merchants with params:", params);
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
