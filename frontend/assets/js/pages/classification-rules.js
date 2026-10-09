/**
 * Page Controller for classification-rules
 * Route: #classification-rules
 */

(function () {
  "use strict";

  let _activeCleanup = [];

  function registerCleanup(fn) {
    if (typeof fn === "function") _activeCleanup.push(fn);
  }

  let rulesData = [];
  let coaAccounts = [];
  let selectedIds = new Set();
  let currentFilterChip = null;
  let activeDropdownRuleId = null;
  let editingRuleId = null;

  function escapeHtml(str) {
    if (!str) return "";
    return String(str)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function showToast(msg) {
    const toastMessage = document.getElementById('toastMessage');
    const toastNotification = document.getElementById('toastNotification');
    if (toastMessage && toastNotification) {
      toastMessage.textContent = msg;
      toastNotification.classList.add('show');
      setTimeout(() => toastNotification.classList.remove('show'), 3200);
    }
  }

  async function loadData() {
    try {
      const companyId = (typeof Auth !== "undefined" && Auth.getActiveCompanyId()) || null;
      if (!companyId) {
        rulesData = [];
        coaAccounts = [];
        renderTable();
        updateMetrics();
        const tbody = document.getElementById('rulesTableBody');
        if (tbody) {
          tbody.innerHTML = `
            <tr>
              <td colspan="11" style="text-align:center;padding:48px 20px;">
                <div style="max-width:480px;margin:0 auto;">
                  <span class="material-symbols-outlined" style="font-size:36px;color:var(--muted);display:block;margin-bottom:10px;">domain_disabled</span>
                  <div style="font-size:14px;font-weight:700;color:var(--text);margin-bottom:6px;">No company selected</div>
                  <div style="font-size:12px;color:var(--muted);line-height:1.4;margin-bottom:16px;">
                    Select an active company before configuring classification rules.
                  </div>
                  <a href="#/companies" class="btn btn-primary" style="font-size:11px;">Go to Companies</a>
                </div>
              </td>
            </tr>
          `;
        }
        return;
      }

      const [resRules, resCoa] = await Promise.allSettled([
        apiGet(`/rules?company_id=${companyId}`),
        apiGet(`/coa?company_id=${companyId}`)
      ]);

      if (resCoa.status === "fulfilled" && Array.isArray(resCoa.value)) {
        coaAccounts = resCoa.value;
      } else {
        coaAccounts = [];
      }
      populateCoaDropdowns();

      if (resRules.status === "fulfilled" && Array.isArray(resRules.value)) {
        rulesData = resRules.value.map(r => {
          const matchedCoa = coaAccounts.find(a => a.id === r.account_id);
          const coaName = matchedCoa ? `${matchedCoa.account_code} · ${matchedCoa.account_name}` : `Account #${r.account_id}`;

          return {
            id: r.id,
            name: r.rule_name,
            matchType: r.match_type || "CONTAINS",
            pattern: r.match_pattern || "",
            direction: r.direction || "OUT",
            merchant: r.merchant_name || "None",
            classification: r.classification_type || "Expense",
            account_id: r.account_id,
            targetCOA: coaName,
            secondaryCOA: "None",
            confidence: Math.round(parseFloat(r.confidence || 1) * 100),
            autoApply: !!r.auto_apply,
            timesUsed: r.times_used || 0,
            lastUsed: r.last_used_at ? (typeof formatDateTime === "function" ? formatDateTime(r.last_used_at) : r.last_used_at.replace("T", " ").slice(0, 16)) : "Never",
            status: r.is_active ? "Active" : "Inactive",
            priority: r.priority || 100,
            company: `Company #${companyId}`,
            userConfirmed: !!r.user_confirmed,
            createdDate: r.created_at ? r.created_at.slice(0, 10) : "—",
            description: ""
          };
        });
      } else {
        rulesData = [];
      }
    } catch (e) {
      console.warn("[ClassificationRules] Error loading data from API:", e);
      rulesData = [];
    }

    renderTable();
    updateMetrics();
  }

  function populateCoaDropdowns() {
    const targetSelect = document.getElementById('formTargetCOA');
    const filterSelect = document.getElementById('accountFilter');

    if (targetSelect) {
      let html = '<option value="">-- Select Target Account --</option>';
      coaAccounts.forEach(acc => {
        html += `<option value="${acc.id}">${acc.account_code} · ${acc.account_name} (${acc.type})</option>`;
      });
      targetSelect.innerHTML = html;
    }

    if (filterSelect) {
      const currentVal = filterSelect.value;
      let html = '<option value="all">All Accounts</option>';
      coaAccounts.forEach(acc => {
        html += `<option value="${acc.id}">${acc.account_code} · ${acc.account_name}</option>`;
      });
      filterSelect.innerHTML = html;
      if (currentVal) filterSelect.value = currentVal;
    }
  }

  function updateMetrics() {
    const total = rulesData.length;
    const active = rulesData.filter(r => r.status === 'Active').length;
    const autoApply = rulesData.filter(r => r.autoApply && r.status === 'Active').length;
    const inactive = rulesData.filter(r => r.status === 'Inactive').length;

    const setEl = (id, val) => {
      const el = document.getElementById(id);
      if (el) el.textContent = val;
    };

    setEl('metricTotal', total);
    setEl('metricActive', active);
    setEl('metricAutoApply', autoApply);
    setEl('metricInactive', inactive);
  }

  function getFilteredRules() {
    const searchVal = (document.getElementById('ruleSearch')?.value || '').trim().toLowerCase();
    const statusVal = document.getElementById('statusFilter')?.value || 'all';
    const matchTypeVal = document.getElementById('matchTypeFilter')?.value || 'all';
    const directionVal = document.getElementById('directionFilter')?.value || 'all';
    const autoApplyVal = document.getElementById('autoApplyFilter')?.value || 'all';
    const accountVal = document.getElementById('accountFilter')?.value || 'all';

    return rulesData.filter(r => {
      if (searchVal) {
        const queryMatch =
          r.name.toLowerCase().includes(searchVal) ||
          r.pattern.toLowerCase().includes(searchVal) ||
          r.targetCOA.toLowerCase().includes(searchVal);
        if (!queryMatch) return false;
      }

      if (statusVal !== 'all' && r.status !== statusVal) return false;
      if (matchTypeVal !== 'all' && r.matchType !== matchTypeVal) return false;
      if (directionVal !== 'all' && r.direction !== directionVal) return false;
      if (autoApplyVal === 'yes' && !r.autoApply) return false;
      if (autoApplyVal === 'no' && r.autoApply) return false;
      if (accountVal !== 'all' && String(r.account_id) !== String(accountVal)) return false;

      if (currentFilterChip) {
        if (currentFilterChip === 'Active' && r.status !== 'Active') return false;
        if (currentFilterChip === 'Auto-Apply' && (!r.autoApply || r.status !== 'Active')) return false;
        if (currentFilterChip === 'Inactive' && r.status !== 'Inactive') return false;
      }

      return true;
    });
  }

  let page = 1;
  let pageSize = 25;
  let totalFilteredRulesCount = 0;

  function renderTable() {
    const tbody = document.getElementById('rulesTableBody');
    const emptyState = document.getElementById('emptyState');
    const selectAllCheckbox = document.getElementById('selectAllCheckbox');
    const paginationSummary = document.getElementById('paginationSummary');
    const prevBtn = document.getElementById('prevPageBtn');
    const nextBtn = document.getElementById('nextPageBtn');
    const currBtn = document.getElementById('currentPageBtn');
    if (!tbody) return;

    const filtered = getFilteredRules();
    totalFilteredRulesCount = filtered.length;
    const totalPages = Math.max(1, Math.ceil(totalFilteredRulesCount / pageSize));
    if (page > totalPages) page = totalPages;
    if (page < 1) page = 1;

    tbody.innerHTML = '';

    if (totalFilteredRulesCount === 0) {
      if (emptyState) emptyState.style.display = 'block';
      if (selectAllCheckbox) selectAllCheckbox.checked = false;
      if (paginationSummary) paginationSummary.textContent = 'Showing 0 rules';
      if (prevBtn) prevBtn.disabled = true;
      if (nextBtn) nextBtn.disabled = true;
      if (currBtn) currBtn.textContent = '1';
      updateBulkBar();
      return;
    }

    if (emptyState) emptyState.style.display = 'none';

    const startIdx = (page - 1) * pageSize;
    const paged = filtered.slice(startIdx, startIdx + pageSize);
    const from = startIdx + 1;
    const to = Math.min(startIdx + pageSize, totalFilteredRulesCount);

    if (paginationSummary) {
      paginationSummary.textContent = `Showing ${from}–${to} of ${totalFilteredRulesCount} rules`;
    }
    if (prevBtn) prevBtn.disabled = page <= 1;
    if (nextBtn) nextBtn.disabled = page >= totalPages;
    if (currBtn) currBtn.textContent = page;

    paged.forEach(r => {
      const tr = document.createElement('tr');
      tr.className = selectedIds.has(r.id) ? 'focused' : '';

      const statusBadge = r.status === 'Active'
        ? `<span class="status-pill active"><span class="material-symbols-outlined" style="font-size:10px">check_circle</span>Active</span>`
        : `<span class="status-pill inactive"><span class="material-symbols-outlined" style="font-size:10px">cancel</span>Inactive</span>`;

      const autoApplyBadge = r.autoApply
        ? `<span class="badge" style="background:#ecfdf3;color:#027a48;font-weight:700">AUTO</span>`
        : `<span class="badge" style="background:#f2f4f7;color:#667085">MANUAL</span>`;

      tr.innerHTML = `
        <td class="center"><input type="checkbox" class="checkbox row-checkbox" data-id="${r.id}" ${selectedIds.has(r.id) ? 'checked' : ''}></td>
        <td>${statusBadge}</td>
        <td>
          <a href="#/classification-rules/${r.id}" style="font-weight:600;color:var(--text);text-decoration:none">${escapeHtml(r.name)}</a>
        </td>
        <td><span class="pill">${escapeHtml(r.matchType)}</span></td>
        <td class="mono" style="font-size:11px;font-weight:600">${escapeHtml(r.pattern)}</td>
        <td><span class="pill">${escapeHtml(r.direction)}</span></td>
        <td>${escapeHtml(r.targetCOA)}</td>
        <td class="center">${autoApplyBadge}</td>
        <td class="center" style="font-weight:700">${r.confidence}%</td>
        <td class="mono center">${r.priority}</td>
        <td class="center">
          <button class="btn-icon row-more-btn" data-id="${r.id}" title="Actions">
            <span class="material-symbols-outlined">more_vert</span>
          </button>
        </td>
      `;
      tbody.appendChild(tr);
    });

    if (selectAllCheckbox) {
      selectAllCheckbox.checked = filtered.length > 0 && filtered.every(r => selectedIds.has(r.id));
    }
    updateBulkBar();
  }

  function updateBulkBar() {
    const bulkBar = document.getElementById('bulkBar');
    const bulkCount = document.getElementById('bulkCount');
    if (!bulkBar) return;
    const count = selectedIds.size;
    if (bulkCount) bulkCount.textContent = count;
    bulkBar.classList.toggle('show', count > 0);
  }

  function openCreateRuleModal(initialData = {}) {
    const companyId = (typeof Auth !== "undefined" && Auth.getActiveCompanyId()) || null;
    if (!companyId) {
      alert("Please select or create an active company first.");
      return;
    }

    editingRuleId = null;
    const title = document.getElementById('ruleModalTitle');
    if (title) title.textContent = 'Create Classification Rule';
    const form = document.getElementById('ruleForm');
    if (form) form.reset();

    populateCoaDropdowns();

    if (initialData.pattern) {
      const pInp = document.getElementById('formPattern');
      if (pInp) pInp.value = initialData.pattern;
    }
    if (initialData.name) {
      const nInp = document.getElementById('formRuleName');
      if (nInp) nInp.value = initialData.name;
    }

    const modal = document.getElementById('ruleModal');
    if (modal) modal.classList.add('show');
  }

  function openEditRuleModal(id) {
    const rule = rulesData.find(r => r.id === id);
    if (!rule) return;
    editingRuleId = id;

    const title = document.getElementById('ruleModalTitle');
    if (title) title.textContent = `Edit Rule: ${rule.name}`;

    populateCoaDropdowns();

    const setVal = (fid, val) => {
      const el = document.getElementById(fid);
      if (el) el.value = val ?? '';
    };

    setVal('formRuleName', rule.name);
    setVal('formMatchType', rule.matchType);
    setVal('formPattern', rule.pattern);
    setVal('formDirection', rule.direction);
    setVal('formPriority', rule.priority);
    setVal('formConfidence', rule.confidence);

    const coaSelect = document.getElementById('formTargetCOA');
    if (coaSelect && rule.account_id) {
      coaSelect.value = rule.account_id;
    }

    const autoCb = document.getElementById('formAutoApply');
    if (autoCb) autoCb.checked = rule.autoApply;

    const activeCb = document.getElementById('formActive');
    if (activeCb) activeCb.checked = rule.status === 'Active';

    const modal = document.getElementById('ruleModal');
    if (modal) modal.classList.add('show');
  }

  async function saveRuleModal(enableAutoApply) {
    const name = document.getElementById('formRuleName')?.value.trim();
    const matchType = document.getElementById('formMatchType')?.value || 'CONTAINS';
    const pattern = document.getElementById('formPattern')?.value.trim();
    const direction = document.getElementById('formDirection')?.value || 'OUT';
    const targetCOA = document.getElementById('formTargetCOA')?.value;
    const priority = parseInt(document.getElementById('formPriority')?.value, 10) || 100;
    const confidence = parseInt(document.getElementById('formConfidence')?.value, 10) || 95;
    const autoApplyChecked = document.getElementById('formAutoApply')?.checked ?? true;
    const isActive = document.getElementById('formActive')?.checked ?? true;

    if (!name) {
      alert('Rule Name is required.');
      return;
    }
    if (!pattern && matchType !== 'NORMALIZED_MERCHANT') {
      alert('Match Pattern is required.');
      return;
    }
    if (!targetCOA) {
      alert('Target Chart of Accounts is required.');
      return;
    }

    const companyId = (typeof Auth !== "undefined" && Auth.getActiveCompanyId()) || null;
    if (!companyId) {
      alert("Please select an active company first.");
      return;
    }

    const finalAutoApply = enableAutoApply && autoApplyChecked;
    const account_id = parseInt(targetCOA, 10);
    const confidenceDecimal = (confidence / 100).toFixed(4);

    try {
      if (editingRuleId) {
        const payload = {
          rule_name: name,
          match_type: matchType,
          match_pattern: pattern,
          direction: direction || undefined,
          account_id: account_id,
          priority: priority,
          confidence: confidenceDecimal,
          auto_apply: finalAutoApply,
          is_active: isActive
        };
        await apiPut(`/rules/${editingRuleId}`, payload);
        showToast(`Rule "${name}" updated successfully.`);
      } else {
        const payload = {
          company_id: parseInt(companyId, 10),
          rule_name: name,
          match_type: matchType,
          match_pattern: pattern,
          direction: direction || undefined,
          account_id: account_id,
          priority: priority,
          confidence: confidenceDecimal,
          auto_apply: finalAutoApply,
          is_active: isActive
        };
        await apiPost('/rules', payload);
        showToast(`Rule "${name}" created successfully.`);
      }

      const modal = document.getElementById('ruleModal');
      if (modal) modal.classList.remove('show');
      await loadData();
    } catch (err) {
      console.error("[ClassificationRules] Save failed:", err);
      alert("Failed to save rule: " + (err.message || err));
    }
  }

  async function handleToggleRuleStatus(id) {
    const r = rulesData.find(x => x.id === id);
    if (!r) return;
    const newStatus = r.status !== 'Active';

    try {
      await apiPut(`/rules/${id}`, { is_active: newStatus });
      showToast(`Rule set to ${newStatus ? 'Active' : 'Inactive'}`);
      await loadData();
    } catch (err) {
      alert("Failed to update rule status: " + (err.message || err));
    }
  }

  async function handleDeleteRule(id) {
    const r = rulesData.find(x => x.id === id);
    if (!r) return;
    if (!confirm(`Permanently delete rule "${r.name}"?`)) return;

    try {
      await apiDelete(`/rules/${id}`);
      showToast(`Rule "${r.name}" deleted.`);
      await loadData();
    } catch (err) {
      alert("Failed to delete rule: " + (err.message || err));
    }
  }

  async function handleBulkActivate() {
    if (selectedIds.size === 0) return;
    const ids = Array.from(selectedIds);
    try {
      await Promise.all(ids.map(id => apiPut(`/rules/${id}`, { is_active: true })));
      showToast(`${ids.length} rules activated.`);
      selectedIds.clear();
      await loadData();
    } catch (err) {
      alert("Bulk activate error: " + (err.message || err));
    }
  }

  async function handleBulkDeactivate() {
    if (selectedIds.size === 0) return;
    const ids = Array.from(selectedIds);
    if (!confirm(`Deactivate ${ids.length} selected rules?`)) return;
    try {
      await Promise.all(ids.map(id => apiPut(`/rules/${id}`, { is_active: false })));
      showToast(`${ids.length} rules deactivated.`);
      selectedIds.clear();
      await loadData();
    } catch (err) {
      alert("Bulk deactivate error: " + (err.message || err));
    }
  }

  async function handleBulkDelete() {
    if (selectedIds.size === 0) return;
    const ids = Array.from(selectedIds);
    if (!confirm(`Permanently delete ${ids.length} selected rules?`)) return;
    try {
      await Promise.all(ids.map(id => apiDelete(`/rules/${id}`)));
      showToast(`${ids.length} rules deleted.`);
      selectedIds.clear();
      await loadData();
    } catch (err) {
      alert("Bulk delete error: " + (err.message || err));
    }
  }

  function handleBulkExport() {
    const list = rulesData.filter(r => selectedIds.has(r.id));
    const target = list.length > 0 ? list : rulesData;
    let csv = "ID,Name,MatchType,Pattern,Direction,TargetAccount,AutoApply,Confidence,Priority,Status\n";
    target.forEach(r => {
      csv += `"${r.id}","${r.name}","${r.matchType}","${r.pattern}","${r.direction}","${r.targetCOA}","${r.autoApply}","${r.confidence}%","${r.priority}","${r.status}"\n`;
    });
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const link = document.createElement("a");
    link.href = URL.createObjectURL(blob);
    link.download = `rules_export_${new Date().toISOString().slice(0, 10)}.csv`;
    link.click();
    showToast(`Exported ${target.length} rules to CSV`);
  }

  function resetFilters() {
    const s = document.getElementById('ruleSearch');
    if (s) s.value = '';
    const st = document.getElementById('statusFilter');
    if (st) st.value = 'all';
    const m = document.getElementById('matchTypeFilter');
    if (m) m.value = 'all';
    const d = document.getElementById('directionFilter');
    if (d) d.value = 'all';
    const a = document.getElementById('autoApplyFilter');
    if (a) a.value = 'all';
    const acc = document.getElementById('accountFilter');
    if (acc) acc.value = 'all';
    currentFilterChip = null;
    document.querySelectorAll('#quickChips .chip').forEach(b => b.classList.remove('active'));
    selectedIds.clear();
    page = 1;
    renderTable();
    showToast('Filters reset');
  }

  function setupEventListeners() {
    const addListener = (el, evt, fn) => {
      if (el) {
        el.addEventListener(evt, fn);
        registerCleanup(() => el.removeEventListener(evt, fn));
      }
    };

    // Filter controls
    ['ruleSearch', 'statusFilter', 'matchTypeFilter', 'directionFilter', 'autoApplyFilter', 'accountFilter'].forEach(id => {
      const el = document.getElementById(id);
      addListener(el, 'input', () => {
        selectedIds.clear();
        page = 1;
        renderTable();
      });
      addListener(el, 'change', () => {
        selectedIds.clear();
        page = 1;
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
        selectedIds.clear();
        page = 1;
        renderTable();
      });
    });

    const prevBtn = document.getElementById('prevPageBtn');
    addListener(prevBtn, 'click', () => {
      if (page > 1) {
        page--;
        renderTable();
      }
    });

    const nextBtn = document.getElementById('nextPageBtn');
    addListener(nextBtn, 'click', () => {
      const totalPages = Math.max(1, Math.ceil(totalFilteredRulesCount / pageSize));
      if (page < totalPages) {
        page++;
        renderTable();
      }
    });

    const pageSizeSelect = document.getElementById('pageSizeSelect');
    addListener(pageSizeSelect, 'change', (e) => {
      pageSize = parseInt(e.target.value, 10) || 25;
      page = 1;
      renderTable();
    });

    // Select all
    addListener(document.getElementById('selectAllCheckbox'), 'change', (e) => {
      const filtered = getFilteredRules();
      if (e.target.checked) {
        filtered.forEach(r => selectedIds.add(r.id));
      } else {
        selectedIds.clear();
      }
      renderTable();
    });

    // Table body delegation
    const rulesTableBody = document.getElementById('rulesTableBody');
    if (rulesTableBody) {
      addListener(rulesTableBody, 'change', (e) => {
        if (e.target.classList.contains('row-checkbox')) {
          const id = parseInt(e.target.getAttribute('data-id'), 10);
          if (e.target.checked) selectedIds.add(id);
          else selectedIds.delete(id);
          updateBulkBar();
          e.target.closest('tr')?.classList.toggle('focused', e.target.checked);
        }
      });

      addListener(rulesTableBody, 'click', (e) => {
        const btn = e.target.closest('.row-more-btn');
        if (btn) {
          e.stopPropagation();
          const id = parseInt(btn.getAttribute('data-id'), 10);
          activeDropdownRuleId = id;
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

    // Dropdown actions
    addListener(document.getElementById('menuView'), 'click', () => {
      if (activeDropdownRuleId) window.location.hash = `#/classification-rules/${activeDropdownRuleId}`;
      document.getElementById('rowDropdown')?.classList.remove('show');
    });
    addListener(document.getElementById('menuEdit'), 'click', () => {
      if (activeDropdownRuleId) openEditRuleModal(activeDropdownRuleId);
      document.getElementById('rowDropdown')?.classList.remove('show');
    });
    addListener(document.getElementById('menuToggleActive'), 'click', () => {
      if (activeDropdownRuleId) handleToggleRuleStatus(activeDropdownRuleId);
      document.getElementById('rowDropdown')?.classList.remove('show');
    });
    addListener(document.getElementById('menuDelete'), 'click', () => {
      if (activeDropdownRuleId) handleDeleteRule(activeDropdownRuleId);
      document.getElementById('rowDropdown')?.classList.remove('show');
    });

    const docClickHandler = (e) => {
      if (!e.target.closest('#rowDropdown') && !e.target.closest('.row-more-btn')) {
        document.getElementById('rowDropdown')?.classList.remove('show');
      }
    };
    document.addEventListener('click', docClickHandler);
    registerCleanup(() => document.removeEventListener('click', docClickHandler));

    // Bulk buttons
    addListener(document.getElementById('bulkClearBtn'), 'click', () => {
      selectedIds.clear();
      renderTable();
    });
    addListener(document.getElementById('bulkActivateBtn'), 'click', handleBulkActivate);
    addListener(document.getElementById('bulkDeactivateBtn'), 'click', handleBulkDeactivate);
    addListener(document.getElementById('bulkDeleteBtn'), 'click', handleBulkDelete);
    addListener(document.getElementById('bulkExportBtn'), 'click', handleBulkExport);

    // Create Rule button
    addListener(document.getElementById('createRuleBtn'), 'click', () => openCreateRuleModal());

    // Modal controls
    addListener(document.getElementById('modalCloseBtn'), 'click', () => {
      document.getElementById('ruleModal')?.classList.remove('show');
    });
    addListener(document.getElementById('modalCancelBtn'), 'click', () => {
      document.getElementById('ruleModal')?.classList.remove('show');
    });
    addListener(document.getElementById('ruleForm'), 'submit', (e) => {
      e.preventDefault();
      saveRuleModal(true);
    });
    addListener(document.getElementById('modalSaveManualBtn'), 'click', () => {
      saveRuleModal(false);
    });

    // Keyboard shortcuts
    const keyHandler = (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        document.getElementById('ruleSearch')?.focus();
      }
      if (e.key === 'Escape') {
        document.getElementById('ruleModal')?.classList.remove('show');
        document.getElementById('rowDropdown')?.classList.remove('show');
      }
    };
    document.addEventListener('keydown', keyHandler);
    registerCleanup(() => document.removeEventListener('keydown', keyHandler));
  }

  async function init(params = {}) {
    console.log("[PageController] Initializing classification-rules with params:", params);
    setupEventListeners();
    await loadData();

    if (params && (params.contact || params.pattern)) {
      openCreateRuleModal({
        name: params.contact ? `Rule: ${params.contact}` : '',
        pattern: params.pattern || params.contact || ''
      });
    }
  }

  function destroy() {
    console.log("[PageController] Destroying classification-rules");
    while (_activeCleanup.length > 0) {
      const cleanup = _activeCleanup.pop();
      try { cleanup(); } catch (e) { console.warn(e); }
    }
  }

  window.PageControllers = window.PageControllers || {};
  window.PageControllers["classification-rules"] = { init, destroy };

  if (typeof module !== "undefined" && module.exports) {
    module.exports = { init, destroy };
  }
})();
