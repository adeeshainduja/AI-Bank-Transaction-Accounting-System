/**
 * Page Controller for chart-of-accounts
 * Route: #chart-of-accounts
 */

(function () {
  "use strict";

  let _activeCleanup = [];

  function registerCleanup(fn) {
    if (typeof fn === "function") _activeCleanup.push(fn);
  }

  // --- Original Page Logic Start ---
// Live Chart of Accounts loaded from API
    let accountsData = [];

    let currentView = 'tree'; // 'tree' or 'table'
    let currentFilterChip = null;
    let selectedAccountIds = new Set();
    let activeDropdownAccountId = null;
    let editingAccountId = null;

    // DOM Elements
    const treeViewContainer = document.getElementById('treeViewContainer');
    const tableViewContainer = document.getElementById('tableViewContainer');
    const coaTableBody = document.getElementById('coaTableBody');
    const emptyState = document.getElementById('emptyState');
    const bulkBar = document.getElementById('bulkBar');
    const bulkCount = document.getElementById('bulkCount');
    const selectAllCheckbox = document.getElementById('selectAllCheckbox');
    const toastNotification = document.getElementById('toastNotification');
    const toastMessage = document.getElementById('toastMessage');

    // Filter controls
    const accountSearch = document.getElementById('accountSearch');
    const typeFilter = document.getElementById('typeFilter');
    const statusFilter = document.getElementById('statusFilter');
    const parentFilter = document.getElementById('parentFilter');
    const usageFilter = document.getElementById('usageFilter');
    const resetFiltersBtn = document.getElementById('resetFiltersBtn');
    const emptyResetBtn = document.getElementById('emptyResetBtn');

    // Modals
    const accountModal = document.getElementById('accountModal');
    const deactivateModal = document.getElementById('deactivateModal');
    const rowDropdown = document.getElementById('rowDropdown');

    async function loadData() {
      try {
        if (typeof apiGet === "function") {
          const companyId = (typeof Auth !== "undefined" && Auth.getActiveCompanyId()) || 1;
          const res = await apiGet(`/chart-of-accounts?company_id=${companyId}`);
          if (Array.isArray(res)) {
            accountsData = res.map(a => ({
              id: a.id,
              code: a.account_code,
              name: a.account_name,
              type: a.account_type,
              parent: a.parent_account_id ? String(a.parent_account_id) : null,
              level: a.parent_account_id ? 1 : 0,
              status: a.is_active ? "ACTIVE" : "INACTIVE",
              normal: ["ASSET", "EXPENSE"].includes(a.account_type) ? "DEBIT" : "CREDIT",
              directMapping: true,
              txnCount: 0,
              rulesCount: 0,
              bankAccountsCount: 0,
              lastUsed: "—"
            }));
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
      const assets = accountsData.filter(a => a.type === 'ASSET').length;
      const liabilities = accountsData.filter(a => a.type === 'LIABILITY').length;
      const equity = accountsData.filter(a => a.type === 'EQUITY').length;
      const income = accountsData.filter(a => a.type === 'INCOME').length;
      const expenses = accountsData.filter(a => a.type === 'EXPENSE').length;

      document.getElementById('metricTotal').textContent = accountsData.length;
      document.getElementById('metricAssets').textContent = assets;
      document.getElementById('metricLiabilities').textContent = liabilities;
      document.getElementById('metricEquity').textContent = equity;
      document.getElementById('metricIncome').textContent = income;
      document.getElementById('metricExpenses').textContent = expenses;

      const active = accountsData.filter(a => a.status === 'ACTIVE').length;
      const inactive = accountsData.filter(a => a.status === 'INACTIVE').length;
      const suggested = accountsData.filter(a => a.status === 'SUGGESTED').length;

      document.getElementById('stripActiveCount').textContent = active;
      document.getElementById('stripInactiveCount').textContent = inactive;
      document.getElementById('stripSuggestedCount').textContent = suggested;
    }

    function getFilteredAccounts() {
      const query = (accountSearch.value || '').trim().toLowerCase();
      const type = typeFilter.value;
      const status = statusFilter.value;
      const parent = parentFilter.value;
      const usage = usageFilter.value;

      return accountsData.filter(a => {
        if (query) {
          const matchQuery =
            a.code.toLowerCase().includes(query) ||
            a.name.toLowerCase().includes(query) ||
            (a.parent && a.parent.toLowerCase().includes(query));
          if (!matchQuery) return false;
        }

        if (type !== 'all' && a.type !== type) return false;
        if (status !== 'all' && a.status !== status) return false;

        if (parent !== 'all') {
          if (a.parent !== parent) return false;
        }

        if (usage !== 'all') {
          if (usage === 'transactions' && a.txnCount === 0) return false;
          if (usage === 'rules' && a.rulesCount === 0) return false;
          if (usage === 'bank' && a.bankAccountsCount === 0) return false;
          if (usage === 'unused' && (a.txnCount > 0 || a.rulesCount > 0 || a.bankAccountsCount > 0)) return false;
        }

        if (currentFilterChip) {
          if (['ASSET', 'LIABILITY', 'INCOME', 'EXPENSE'].includes(currentFilterChip)) {
            if (a.type !== currentFilterChip) return false;
          } else if (currentFilterChip === 'bank_accounts') {
            if (a.bankAccountsCount === 0 && a.code !== '1100') return false;
          } else if (currentFilterChip === 'frequent') {
            if (a.txnCount < 15) return false;
          } else if (currentFilterChip === 'suggested') {
            if (a.status !== 'SUGGESTED') return false;
          } else if (currentFilterChip === 'unused') {
            if (a.txnCount > 0 || a.rulesCount > 0) return false;
          }
        }

        return true;
      });
    }

    function renderViews() {
      const filtered = getFilteredAccounts();
      if (filtered.length === 0) {
        treeViewContainer.style.display = 'none';
        tableViewContainer.style.display = 'none';
        emptyState.classList.add('show');
      } else {
        emptyState.classList.remove('show');
        if (currentView === 'tree') {
          treeViewContainer.style.display = 'block';
          tableViewContainer.style.display = 'none';
          renderTreeView(filtered);
        } else {
          treeViewContainer.style.display = 'none';
          tableViewContainer.style.display = 'block';
          renderTableView(filtered);
        }
      }
      updateBulkBar();
    }

    function renderTreeView(filtered) {
      treeViewContainer.innerHTML = '';
      const filteredIds = new Set(filtered.map(a => a.id));

      const typeGroups = [
        { key: 'ASSET', title: '1000 · Assets', color: 'type-asset' },
        { key: 'LIABILITY', title: '2000 · Liabilities', color: 'type-liability' },
        { key: 'EQUITY', title: '3000 · Equity', color: 'type-equity' },
        { key: 'INCOME', title: '4000 · Income', color: 'type-income' },
        { key: 'EXPENSE', title: '6000 · Expenses', color: 'type-expense' }
      ];

      typeGroups.forEach(tg => {
        const groupAccounts = accountsData.filter(a => a.type === tg.key && filteredIds.has(a.id));
        if (groupAccounts.length === 0) return;

        const groupDiv = document.createElement('div');
        groupDiv.className = 'tree-group expanded';

        const countLabel = `${groupAccounts.length} account${groupAccounts.length > 1 ? 's' : ''}`;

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

        const listDiv = groupDiv.querySelector('.tree-node-list');

        groupAccounts.forEach(acc => {
          const row = document.createElement('div');
          const indentClass = acc.level === 2 ? 'tree-indent-2' : (acc.level === 1 ? 'tree-indent-1' : '');
          row.className = `tree-node-row ${indentClass}`;

          let directBadge = acc.directMapping 
            ? `<span class="mapping-badge direct" title="Classifications can map directly to this account">Direct</span>` 
            : `<span class="mapping-badge" title="Summary Header Account">Header</span>`;

          let statusClass = 'active';
          if (acc.status === 'INACTIVE') statusClass = 'inactive';
          if (acc.status === 'SUGGESTED') statusClass = 'suggested';

          let usageText = '';
          if (acc.txnCount > 0) usageText += `${acc.txnCount} txns`;
          if (acc.rulesCount > 0) usageText += (usageText ? ' • ' : '') + `${acc.rulesCount} rule`;
          if (!usageText) usageText = 'Unused';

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
        groupDiv.querySelector('.tree-group-header').addEventListener('click', () => {
          groupDiv.classList.toggle('expanded');
        });

        treeViewContainer.appendChild(groupDiv);
      });
    }

    function renderTableView(filtered) {
      coaTableBody.innerHTML = '';
      filtered.forEach(acc => {
        const tr = document.createElement('tr');
        const isChecked = selectedAccountIds.has(acc.id);

        let typeClass = `type-${acc.type.toLowerCase()}`;
        let statusClass = acc.status.toLowerCase();

        tr.innerHTML = `
          <td class="center">
            <input type="checkbox" class="checkbox row-checkbox" data-id="${acc.id}" ${isChecked ? 'checked' : ''}>
          </td>
          <td class="mono" style="font-weight:700">
            <a href="#/account-detail?code=${acc.code}" style="color:var(--text)">${acc.code}</a>
          </td>
          <td>
            <a href="#/account-detail?code=${acc.code}" style="font-weight:600;color:var(--text)">${escapeHtml(acc.name)}</a>
          </td>
          <td style="color:var(--muted);font-size:10px">
            ${acc.parent ? escapeHtml(acc.parent) : '— (Root)'}
          </td>
          <td>
            <span class="type-badge ${typeClass}">${acc.type}</span>
          </td>
          <td>
            <span class="status-pill ${statusClass}">&bull; ${acc.status}</span>
          </td>
          <td class="center mono">
            ${acc.bankAccountsCount > 0 ? `<strong>${acc.bankAccountsCount}</strong>` : '0'}
          </td>
          <td class="right mono" style="font-weight:600">
            ${acc.txnCount}
          </td>
          <td class="center mono">
            ${acc.rulesCount > 0 ? `<strong style="color:var(--blue)">${acc.rulesCount}</strong>` : '0'}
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
      document.getElementById('tablePaginationSummary').textContent = 
        `Showing 1–${filtered.length} of ${accountsData.length} accounts`;
    }

    function escapeHtml(str) {
      if (!str) return '';
      return String(str).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
    }

    function updateBulkBar() {
      const count = selectedAccountIds.size;
      if (count > 0 && currentView === 'table') {
        bulkBar.classList.add('show');
        bulkCount.textContent = `${count} account${count > 1 ? 's' : ''} selected`;
      } else {
        bulkBar.classList.remove('show');
      }
      selectAllCheckbox.checked = count > 0 && count === getFilteredAccounts().length;
    }

    function setupEventListeners() {
      // Mobile sidebar toggle
      const menuBtn = document.getElementById('menuBtn');
      if (menuBtn) {
        menuBtn.addEventListener('click', () => {
          document.body.classList.toggle('menu-open');
        });
      }

      // View Toggle
      const viewTreeBtn = document.getElementById('viewTreeBtn');
      const viewTableBtn = document.getElementById('viewTableBtn');
      viewTreeBtn.addEventListener('click', () => {
        currentView = 'tree';
        viewTreeBtn.classList.add('active');
        viewTableBtn.classList.remove('active');
        renderViews();
      });
      viewTableBtn.addEventListener('click', () => {
        currentView = 'table';
        viewTableBtn.classList.add('active');
        viewTreeBtn.classList.remove('active');
        renderViews();
      });

      // Filter changes
      [accountSearch, typeFilter, statusFilter, parentFilter, usageFilter].forEach(el => {
        el.addEventListener('input', () => {
          selectedAccountIds.clear();
          renderViews();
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
          selectedAccountIds.clear();
          renderViews();
        });
      });

      // Select All Checkbox
      selectAllCheckbox.addEventListener('change', (e) => {
        const filtered = getFilteredAccounts();
        if (e.target.checked) {
          filtered.forEach(a => selectedAccountIds.add(a.id));
        } else {
          selectedAccountIds.clear();
        }
        renderViews();
      });

      // Table row checkbox delegation
      coaTableBody.addEventListener('change', (e) => {
        if (e.target.classList.contains('row-checkbox')) {
          const id = parseInt(e.target.getAttribute('data-id'), 10);
          if (e.target.checked) selectedAccountIds.add(id);
          else selectedAccountIds.delete(id);
          updateBulkBar();
        }
      });

      // More Options menu button click delegation (works in both Tree and Table)
      document.addEventListener('click', (e) => {
        const btn = e.target.closest('.row-more-btn');
        if (btn) {
          e.stopPropagation();
          const id = parseInt(btn.getAttribute('data-id'), 10);
          activeDropdownAccountId = id;
          const rect = btn.getBoundingClientRect();
          rowDropdown.style.top = `${rect.bottom + window.scrollY + 4}px`;
          rowDropdown.style.left = `${Math.min(rect.left + window.scrollX - 120, window.innerWidth - 190)}px`;
          rowDropdown.classList.add('show');
        } else if (!e.target.closest('#rowDropdown')) {
          rowDropdown.classList.remove('show');
        }
      });

      // Dropdown Actions
      document.getElementById('menuView').addEventListener('click', () => {
        if (activeDropdownAccountId) {
          const acc = accountsData.find(x => x.id === activeDropdownAccountId);
          window.location.href = `account-detail.html?code=${acc.code}`;
        }
      });
      document.getElementById('menuEdit').addEventListener('click', () => {
        if (activeDropdownAccountId) openEditAccountModal(activeDropdownAccountId);
        rowDropdown.classList.remove('show');
      });
      document.getElementById('menuDuplicate').addEventListener('click', () => {
        if (activeDropdownAccountId) duplicateAccount(activeDropdownAccountId);
        rowDropdown.classList.remove('show');
      });
      document.getElementById('menuUsage').addEventListener('click', () => {
        if (activeDropdownAccountId) {
          const acc = accountsData.find(x => x.id === activeDropdownAccountId);
          window.location.href = `transactions.html?search=${encodeURIComponent(acc.code)}`;
        }
      });
      document.getElementById('menuDeactivate').addEventListener('click', () => {
        if (activeDropdownAccountId) openDeactivateModal(activeDropdownAccountId);
        rowDropdown.classList.remove('show');
      });

      // Deactivate Modal Actions
      document.getElementById('cancelDeactBtn').addEventListener('click', () => {
        deactivateModal.classList.remove('show');
      });
      document.getElementById('confirmDeactBtn').addEventListener('click', () => {
        if (activeDropdownAccountId) {
          const acc = accountsData.find(x => x.id === activeDropdownAccountId);
          if (acc) {
            acc.status = 'INACTIVE';
            acc.directMapping = false;
            updateMetrics();
            renderViews();
            showToast(`Account ${acc.code} · ${acc.name} deactivated.`);
          }
        }
        deactivateModal.classList.remove('show');
      });

      // Suggested Account Banner Action Buttons
      document.getElementById('approveSuggestedBtn').addEventListener('click', () => {
        const newAcc = {
          id: Date.now(),
          code: "6650",
          name: "AI & Cloud API Services",
          type: "EXPENSE",
          parent: "6000",
          level: 1,
          status: "ACTIVE",
          normal: "DEBIT",
          directMapping: true,
          txnCount: 0,
          rulesCount: 0,
          bankAccountsCount: 0,
          lastUsed: "Just approved"
        };
        accountsData.push(newAcc);
        document.getElementById('suggestedAccountBanner').style.display = 'none';
        updateMetrics();
        renderViews();
        showToast('Suggested account 6650 approved & activated.');
      });
      document.getElementById('rejectSuggestedBtn').addEventListener('click', () => {
        document.getElementById('suggestedAccountBanner').style.display = 'none';
        showToast('Suggested account suggestion dismissed.');
      });

      // Bulk toolbar
      document.getElementById('bulkClearBtn').addEventListener('click', () => {
        selectedAccountIds.clear();
        renderViews();
      });
      document.getElementById('bulkActivateBtn').addEventListener('click', () => {
        selectedAccountIds.forEach(id => {
          const a = accountsData.find(x => x.id === id);
          if (a) a.status = 'ACTIVE';
        });
        updateMetrics();
        renderViews();
        showToast(`${selectedAccountIds.size} accounts activated`);
      });
      document.getElementById('bulkDeactivateBtn').addEventListener('click', () => {
        selectedAccountIds.forEach(id => {
          const a = accountsData.find(x => x.id === id);
          if (a) {
            a.status = 'INACTIVE';
            a.directMapping = false;
          }
        });
        updateMetrics();
        renderViews();
        showToast(`${selectedAccountIds.size} accounts deactivated`);
      });
      document.getElementById('bulkExportBtn').addEventListener('click', () => {
        showToast(`Exported ${selectedAccountIds.size} accounts to CSV`);
      });

      // Modal Controls
      document.getElementById('createAccountBtn').addEventListener('click', openCreateAccountModal);
      document.getElementById('importCOABtn').addEventListener('click', () => showToast('COA CSV/Excel template import wizard ready'));
      document.getElementById('modalCloseBtn').addEventListener('click', () => accountModal.classList.remove('show'));
      document.getElementById('modalCancelBtn').addEventListener('click', () => accountModal.classList.remove('show'));

      document.getElementById('accountForm').addEventListener('submit', (e) => {
        e.preventDefault();
        saveAccount(false);
      });
      document.getElementById('modalSaveAndCreateAnotherBtn').addEventListener('click', () => {
        saveAccount(true);
      });

      // Auto normal balance selection on type change
      document.getElementById('formType').addEventListener('change', (e) => {
        const val = e.target.value;
        const norm = document.getElementById('formNormalBalance');
        if (['ASSET', 'EXPENSE'].includes(val)) norm.value = 'DEBIT';
        else norm.value = 'CREDIT';
      });

      // Global search & shortcuts
      document.addEventListener('keydown', (e) => {
        if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
          e.preventDefault();
          const gs = document.getElementById('globalSearchInput') || document.getElementById('globalSearch');
          if (gs) gs.focus();
        }
        if (e.key === 'Escape') {
          accountModal.classList.remove('show');
          deactivateModal.classList.remove('show');
          rowDropdown.classList.remove('show');
        }
      });
      const globalSearch = document.getElementById('globalSearchInput') || document.getElementById('globalSearch');
      if (globalSearch) {
        globalSearch.addEventListener('input', (e) => {
          accountSearch.value = e.target.value;
          renderViews();
        });
      }
    }

    function resetFilters() {
      accountSearch.value = '';
      typeFilter.value = 'all';
      statusFilter.value = 'all';
      parentFilter.value = 'all';
      usageFilter.value = 'all';
      currentFilterChip = null;
      document.querySelectorAll('#quickChips .chip').forEach(b => b.classList.remove('active'));
      document.querySelectorAll('#metricsStrip .summary-card').forEach(c => c.classList.remove('active-metric'));
      document.querySelector('#metricsStrip .summary-card[data-filter="all"]').classList.add('active-metric');
      selectedAccountIds.clear();
      renderViews();
      showToast('Filters reset');
    }

    function openCreateAccountModal() {
      editingAccountId = null;
      document.getElementById('modalTitle').textContent = 'Create Chart of Accounts Record';
      document.getElementById('accountForm').reset();
      document.getElementById('formAllowDirectMapping').checked = true;
      document.getElementById('formActive').checked = true;
      accountModal.classList.add('show');
    }

    function openEditAccountModal(id) {
      const acc = accountsData.find(x => x.id === id);
      if (!acc) return;
      editingAccountId = id;
      document.getElementById('modalTitle').textContent = `Edit Account: ${acc.code} · ${acc.name}`;

      document.getElementById('formCode').value = acc.code;
      document.getElementById('formName').value = acc.name;
      document.getElementById('formType').value = acc.type;
      document.getElementById('formParent').value = acc.parent ? `${acc.parent} · Parent` : '';
      document.getElementById('formNormalBalance').value = acc.normal;
      document.getElementById('formAllowDirectMapping').checked = acc.directMapping;
      document.getElementById('formActive').checked = acc.status === 'ACTIVE';

      accountModal.classList.add('show');
    }

    function openDeactivateModal(id) {
      const acc = accountsData.find(x => x.id === id);
      if (!acc) return;
      document.getElementById('deactivateTitle').textContent = `Deactivate ${acc.code} · ${acc.name}?`;

      const depBox = document.getElementById('deactivateDependencyBox');
      const depList = document.getElementById('deactivateDependenciesList');
      depList.innerHTML = '';

      if (acc.txnCount > 0 || acc.rulesCount > 0 || acc.bankAccountsCount > 0) {
        depBox.style.display = 'block';
        if (acc.txnCount > 0) depList.innerHTML += `<li>${acc.txnCount} historical transactions</li>`;
        if (acc.rulesCount > 0) depList.innerHTML += `<li>${acc.rulesCount} active classification rules</li>`;
        if (acc.bankAccountsCount > 0) depList.innerHTML += `<li>${acc.bankAccountsCount} linked bank account</li>`;
      } else {
        depBox.style.display = 'none';
      }

      deactivateModal.classList.add('show');
    }

    function duplicateAccount(id) {
      const src = accountsData.find(x => x.id === id);
      if (!src) return;
      openCreateAccountModal();
      document.getElementById('formCode').value = ''; // MUST be blank per rule
      document.getElementById('formName').value = `${src.name} (Copy)`;
      document.getElementById('formType').value = src.type;
      document.getElementById('formNormalBalance').value = src.normal;
      document.getElementById('formAllowDirectMapping').checked = src.directMapping;
    }

    function saveAccount(createAnother) {
      const code = document.getElementById('formCode').value.trim();
      const name = document.getElementById('formName').value.trim();
      const type = document.getElementById('formType').value;
      const normal = document.getElementById('formNormalBalance').value;
      const directMapping = document.getElementById('formAllowDirectMapping').checked;
      const isActive = document.getElementById('formActive').checked;

      // Validation
      if (!code || !name) {
        alert('Account Code and Account Name are required.');
        return;
      }

      // Check duplicate code
      const duplicate = accountsData.find(a => a.code === code && a.id !== editingAccountId);
      if (duplicate) {
        alert(`Account Code ${code} already exists (${duplicate.name}). Account codes must be unique.`);
        return;
      }

      if (editingAccountId) {
        const acc = accountsData.find(x => x.id === editingAccountId);
        if (acc) {
          acc.code = code;
          acc.name = name;
          acc.type = type;
          acc.normal = normal;
          acc.directMapping = directMapping;
          acc.status = isActive ? 'ACTIVE' : 'INACTIVE';
        }
        showToast(`Account ${code} · ${name} updated.`);
      } else {
        const newAcc = {
          id: Date.now(),
          code,
          name,
          type,
          parent: type === 'ASSET' ? '1000' : (type === 'EXPENSE' ? '6000' : '2000'),
          level: 1,
          status: isActive ? 'ACTIVE' : 'INACTIVE',
          normal,
          directMapping,
          txnCount: 0,
          rulesCount: 0,
          bankAccountsCount: 0,
          lastUsed: "Never"
        };
        accountsData.push(newAcc);
        showToast(`Account ${code} · ${name} created.`);
      }

      updateMetrics();
      renderViews();

      if (createAnother) {
        document.getElementById('formCode').value = '';
        document.getElementById('formName').value = '';
        document.getElementById('formCode').focus();
      } else {
        accountModal.classList.remove('show');
      }
    }

    init();
  // --- Original Page Logic End ---

  async function init(params = {}) {
    console.log("[PageController] Initializing chart-of-accounts with params:", params);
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
    console.log("[PageController] Destroying chart-of-accounts");
    while (_activeCleanup.length > 0) {
      const cleanup = _activeCleanup.pop();
      try { cleanup(); } catch (e) { console.warn(e); }
    }
  }

  window.PageControllers = window.PageControllers || {};
  window.PageControllers["chart-of-accounts"] = { init, destroy };

  if (typeof module !== "undefined" && module.exports) {
    module.exports = { init, destroy };
  }
})();
