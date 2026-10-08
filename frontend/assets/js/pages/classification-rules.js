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

  // --- Original Page Logic Start ---
// Live Classification Rules loaded from API
    let rulesData = [];

    let selectedIds = new Set();
    let currentFilterChip = null;
    let pendingToggleRule = null;
    let activeDropdownRuleId = null;
    let editingRuleId = null;

    // DOM Elements
    const rulesTableBody = document.getElementById('rulesTableBody');
    const selectAllCheckbox = document.getElementById('selectAllCheckbox');
    const bulkBar = document.getElementById('bulkBar');
    const bulkCount = document.getElementById('bulkCount');
    const emptyState = document.getElementById('emptyState');
    const toastNotification = document.getElementById('toastNotification');
    const toastMessage = document.getElementById('toastMessage');

    // Filter Elements
    const ruleSearch = document.getElementById('ruleSearch');
    const statusFilter = document.getElementById('statusFilter');
    const matchTypeFilter = document.getElementById('matchTypeFilter');
    const directionFilter = document.getElementById('directionFilter');
    const autoApplyFilter = document.getElementById('autoApplyFilter');
    const accountFilter = document.getElementById('accountFilter');
    const companyFilter = document.getElementById('companyFilter');
    const resetFiltersBtn = document.getElementById('resetFiltersBtn');
    const emptyResetBtn = document.getElementById('emptyResetBtn');

    // Modals
    const ruleModal = document.getElementById('ruleModal');
    const disableAutoApplyModal = document.getElementById('disableAutoApplyModal');
    const deactivateRuleModal = document.getElementById('deactivateRuleModal');
    const rowDropdown = document.getElementById('rowDropdown');

    async function loadData() {
      try {
        const companyId = (typeof Auth !== "undefined" && Auth.getActiveCompanyId()) || null;
        if (!companyId) {
          rulesData = [];
          renderTable();
          updateMetrics();
          const tbody = document.getElementById('rulesTbody');
          if (tbody) {
            tbody.innerHTML = `
              <tr>
                <td colspan="11" style="text-align:center;padding:48px 20px;">
                  <div style="max-width:480px;margin:0 auto;">
                    <span class="material-symbols-outlined" style="font-size:36px;color:var(--muted);display:block;margin-bottom:10px;">domain_disabled</span>
                    <div style="font-size:14px;font-weight:700;color:var(--text);margin-bottom:6px;">No company selected</div>
                    <div style="font-size:12px;color:var(--muted);line-height:1.4;margin-bottom:16px;">
                      Create or select a company before configuring classification rules.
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
          const res = await apiGet(`/rules?company_id=${companyId}`);
          if (Array.isArray(res)) {
            rulesData = res.map(r => ({
              id: r.id,
              name: r.rule_name,
              matchType: r.pattern_type || "CONTAINS",
              pattern: r.pattern || "",
              direction: r.direction || "OUT",
              merchant: "None",
              classification: r.rule_name,
              targetCOA: r.account_id ? `Account #${r.account_id}` : "None",
              secondaryCOA: "None",
              confidence: Math.round(parseFloat(r.confidence_score || 1) * 100),
              autoApply: !!r.auto_apply,
              timesUsed: 0,
              lastUsed: "—",
              status: r.is_active ? "Active" : "Inactive",
              priority: r.priority || 50,
              company: `Company #${companyId}`,
              userConfirmed: true,
              createdDate: r.created_at ? r.created_at.slice(0, 10) : "—",
              description: ""
            }));
          } else {
            rulesData = [];
          }
        }
      } catch (e) {
        console.warn("Unable to load rules from API", e);
        rulesData = [];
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
      const active = rulesData.filter(r => r.status === 'Active').length;
      const autoApply = rulesData.filter(r => r.autoApply && r.status === 'Active').length;
      const userConfirmed = rulesData.filter(r => r.userConfirmed).length;
      const totalMatched = rulesData.reduce((acc, r) => acc + (r.timesUsed || 0), 0);
      const reviewOnly = rulesData.filter(r => !r.autoApply && r.status === 'Active').length;
      const attention = rulesData.filter(r => r.status === 'Needs Review').length;

      document.getElementById('metricActiveRules').textContent = active;
      document.getElementById('metricAutoApply').textContent = autoApply;
      document.getElementById('metricConfirmed').textContent = userConfirmed;
      document.getElementById('metricMatched').textContent = totalMatched.toLocaleString();
      document.getElementById('metricReviewOnly').textContent = reviewOnly;
      document.getElementById('metricAttention').textContent = attention;
    }

    function getFilteredRules() {
      const query = (ruleSearch.value || '').trim().toLowerCase();
      const st = statusFilter.value;
      const mt = matchTypeFilter.value;
      const dir = directionFilter.value;
      const aa = autoApplyFilter.value;
      const acc = accountFilter.value;

      return rulesData.filter(r => {
        // Query search
        if (query) {
          const matchQuery = 
            r.name.toLowerCase().includes(query) ||
            r.pattern.toLowerCase().includes(query) ||
            r.merchant.toLowerCase().includes(query) ||
            r.targetCOA.toLowerCase().includes(query) ||
            r.classification.toLowerCase().includes(query);
          if (!matchQuery) return false;
        }

        // Status
        if (st !== 'all' && r.status !== st) return false;

        // Match Type
        if (mt !== 'all' && r.matchType !== mt) return false;

        // Direction
        if (dir !== 'all' && r.direction !== dir) return false;

        // Auto Apply
        if (aa === 'yes' && !r.autoApply) return false;
        if (aa === 'no' && r.autoApply) return false;

        // Account
        if (acc !== 'all') {
          if (acc === 'none' && r.targetCOA !== 'None') return false;
          if (acc !== 'none' && !r.targetCOA.startsWith(acc)) return false;
        }

        // Quick Chips
        if (currentFilterChip === 'active' && r.status !== 'Active') return false;
        if (currentFilterChip === 'auto_apply' && !r.autoApply) return false;
        if (currentFilterChip === 'in_rules' && r.direction !== 'IN') return false;
        if (currentFilterChip === 'out_rules' && r.direction !== 'OUT') return false;
        if (currentFilterChip === 'exact_match' && r.matchType !== 'EXACT') return false;
        if (currentFilterChip === 'merchant_rules' && (!r.merchant || r.merchant === 'None')) return false;
        if (currentFilterChip === 'recently_used' && (r.timesUsed === 0 || r.lastUsed === 'Never')) return false;
        if (currentFilterChip === 'unused' && r.timesUsed > 0) return false;

        return true;
      });
    }

    function renderTable() {
      const filtered = getFilteredRules();
      rulesTableBody.innerHTML = '';

      if (filtered.length === 0) {
        emptyState.classList.add('show');
        document.getElementById('rulesTable').style.display = 'none';
      } else {
        emptyState.classList.remove('show');
        document.getElementById('rulesTable').style.display = 'table';

        filtered.forEach(rule => {
          const tr = document.createElement('tr');
          const isChecked = selectedIds.has(rule.id);
          if (isChecked) tr.classList.add('focused');

          // Status class
          let statusClass = 'active';
          if (rule.status === 'Inactive') statusClass = 'inactive';
          if (rule.status === 'Needs Review') statusClass = 'needs-review';

          // Match type tag style
          const mtLower = rule.matchType.toLowerCase();

          // Flow badge
          let flowClass = 'flow any';
          if (rule.direction === 'IN') flowClass = 'flow in';
          if (rule.direction === 'OUT') flowClass = 'flow out';

          tr.innerHTML = `
            <td class="center">
              <input type="checkbox" class="checkbox row-checkbox" data-id="${rule.id}" ${isChecked ? 'checked' : ''}>
            </td>
            <td>
              <span class="status-pill ${statusClass}">
                <span style="font-size:10px">&bull;</span> ${rule.status}
              </span>
            </td>
            <td class="center">
              <span style="font-weight:700;color:var(--muted)">${rule.priority}</span>
            </td>
            <td>
              <a href="#/classification-rules/${rule.id}" style="font-weight:700;color:var(--text);display:block" title="View rule detail">
                ${escapeHtml(rule.name)}
              </a>
              <span style="font-size:9px;color:var(--muted)">${escapeHtml(rule.description || 'Deterministic rule')}</span>
            </td>
            <td>
              <span class="match-tag ${mtLower}">${rule.matchType}</span>
            </td>
            <td>
              <span class="pattern-code" title="${escapeHtml(rule.pattern)}">${escapeHtml(rule.pattern)}</span>
            </td>
            <td class="center">
              <span class="${flowClass}">${rule.direction}</span>
            </td>
            <td>
              <span style="font-weight:600">${escapeHtml(rule.merchant || '—')}</span>
            </td>
            <td>
              <span>${escapeHtml(rule.classification)}</span>
            </td>
            <td>
              <span style="font-family:monospace;font-size:10px;font-weight:600;color:${rule.targetCOA === 'None' ? 'var(--amber)' : 'var(--text)'}">
                ${escapeHtml(rule.targetCOA)}
              </span>
            </td>
            <td class="center">
              <span style="font-weight:700;color:${rule.confidence >= 95 ? 'var(--green)' : (rule.confidence >= 80 ? 'var(--blue)' : 'var(--amber)')}">
                ${rule.confidence}%
              </span>
            </td>
            <td class="center">
              <label class="switch" title="${rule.autoApply ? 'Auto Apply Enabled' : 'Suggestion Only'}">
                <input type="checkbox" class="auto-apply-switch" data-id="${rule.id}" ${rule.autoApply ? 'checked' : ''}>
                <span class="slider"></span>
              </label>
            </td>
            <td class="right mono" style="font-weight:700">
              ${rule.timesUsed}
            </td>
            <td style="color:var(--muted);font-size:10px">
              ${rule.lastUsed}
            </td>
            <td class="center">
              <div class="action-btn-group">
                <a href="#/classification-rules/${rule.id}" class="action-btn">
                  <span>View</span>
                </a>
                <button type="button" class="action-icon-btn row-more-btn" data-id="${rule.id}" title="Rule Options">
                  <span class="material-symbols-outlined" style="font-size:16px">more_vert</span>
                </button>
              </div>
            </td>
          `;

          rulesTableBody.appendChild(tr);
        });
      }

      document.getElementById('paginationSummary').textContent = 
        `Showing ${filtered.length} of ${rulesData.length} rules`;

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
      const count = selectedIds.size;
      if (count > 0) {
        bulkBar.classList.add('show');
        bulkCount.textContent = `${count} rule${count > 1 ? 's' : ''} selected`;
      } else {
        bulkBar.classList.remove('show');
      }
      selectAllCheckbox.checked = count > 0 && count === getFilteredRules().length;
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
        document.getElementById('rulesTable').classList.remove('compact');
        denseComfortable.classList.add('active');
        denseCompact.classList.remove('active');
      });
      denseCompact.addEventListener('click', () => {
        document.getElementById('rulesTable').classList.add('compact');
        denseCompact.classList.add('active');
        denseComfortable.classList.remove('active');
      });

      // Filter changes
      [ruleSearch, statusFilter, matchTypeFilter, directionFilter, autoApplyFilter, accountFilter, companyFilter].forEach(el => {
        el.addEventListener('input', () => {
          selectedIds.clear();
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
          selectedIds.clear();
          renderTable();
        });
      });

      // Select All Checkbox
      selectAllCheckbox.addEventListener('change', (e) => {
        const filtered = getFilteredRules();
        if (e.target.checked) {
          filtered.forEach(r => selectedIds.add(r.id));
        } else {
          selectedIds.clear();
        }
        renderTable();
      });

      // Row checkbox & Auto apply toggle delegation
      rulesTableBody.addEventListener('change', (e) => {
        if (e.target.classList.contains('row-checkbox')) {
          const id = parseInt(e.target.getAttribute('data-id'), 10);
          if (e.target.checked) selectedIds.add(id);
          else selectedIds.delete(id);
          updateBulkBar();
          const tr = e.target.closest('tr');
          if (tr) tr.classList.toggle('focused', e.target.checked);
        }

        if (e.target.classList.contains('auto-apply-switch')) {
          const id = parseInt(e.target.getAttribute('data-id'), 10);
          const rule = rulesData.find(r => r.id === id);
          if (!rule) return;

          if (!e.target.checked) {
            // Turning OFF: Show confirmation modal
            e.preventDefault();
            e.target.checked = true; // keep checked until confirmed
            pendingToggleRule = { rule, input: e.target, newState: false };
            document.getElementById('disableModalRuleNameText').textContent = 
              `Disable Auto Apply for "${rule.name}"? Future matching transactions will be suggested but not automatically classified. Existing historical records remain unchanged.`;
            disableAutoApplyModal.classList.add('show');
          } else {
            // Turning ON: Enforce Safety Check
            if (rule.targetCOA === 'None' || !rule.targetCOA) {
              e.preventDefault();
              e.target.checked = false;
              alert('Safety check: Auto Apply cannot be enabled without a valid Target Chart of Accounts account.');
              return;
            }
            rule.autoApply = true;
            updateMetrics();
            showToast(`Auto Apply enabled for "${rule.name}"`);
          }
        }
      });

      // More Options menu button click
      rulesTableBody.addEventListener('click', (e) => {
        const btn = e.target.closest('.row-more-btn');
        if (btn) {
          e.stopPropagation();
          const id = parseInt(btn.getAttribute('data-id'), 10);
          activeDropdownRuleId = id;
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
        if (activeDropdownRuleId) window.location.hash = `#/classification-rules/${activeDropdownRuleId}`;
      });
      document.getElementById('menuEdit').addEventListener('click', () => {
        if (activeDropdownRuleId) openEditRuleModal(activeDropdownRuleId);
        rowDropdown.classList.remove('show');
      });
      document.getElementById('menuDuplicate').addEventListener('click', () => {
        if (activeDropdownRuleId) duplicateRule(activeDropdownRuleId);
        rowDropdown.classList.remove('show');
      });
      document.getElementById('menuUsage').addEventListener('click', () => {
        if (activeDropdownRuleId) {
          const rule = rulesData.find(r => r.id === activeDropdownRuleId);
          window.location.href = `transactions.html?search=${encodeURIComponent(rule ? rule.pattern : '')}`;
        }
      });
      document.getElementById('menuAudit').addEventListener('click', () => {
        window.location.href = `audit-log.html`;
      });
      document.getElementById('menuDeactivate').addEventListener('click', () => {
        if (activeDropdownRuleId) openDeactivateModal(activeDropdownRuleId);
        rowDropdown.classList.remove('show');
      });

      // Disable Auto Apply Modal Actions
      document.getElementById('cancelDisableAutoApplyBtn').addEventListener('click', () => {
        disableAutoApplyModal.classList.remove('show');
        pendingToggleRule = null;
      });
      document.getElementById('confirmDisableAutoApplyBtn').addEventListener('click', () => {
        if (pendingToggleRule) {
          pendingToggleRule.rule.autoApply = false;
          pendingToggleRule.input.checked = false;
          updateMetrics();
          showToast(`Auto Apply disabled for "${pendingToggleRule.rule.name}"`);
        }
        disableAutoApplyModal.classList.remove('show');
        pendingToggleRule = null;
      });

      // Deactivate Modal Actions
      document.getElementById('cancelDeactivateBtn').addEventListener('click', () => {
        deactivateRuleModal.classList.remove('show');
      });
      document.getElementById('confirmDeactivateBtn').addEventListener('click', () => {
        if (activeDropdownRuleId) {
          const rule = rulesData.find(r => r.id === activeDropdownRuleId);
          if (rule) {
            rule.status = 'Inactive';
            rule.autoApply = false;
            updateMetrics();
            renderTable();
            showToast(`Rule "${rule.name}" deactivated.`);
          }
        }
        deactivateRuleModal.classList.remove('show');
      });

      // Bulk Buttons
      document.getElementById('bulkClearBtn').addEventListener('click', () => {
        selectedIds.clear();
        renderTable();
      });
      document.getElementById('bulkEnableBtn').addEventListener('click', () => {
        selectedIds.forEach(id => {
          const r = rulesData.find(x => x.id === id);
          if (r) r.status = 'Active';
        });
        updateMetrics();
        renderTable();
        showToast(`${selectedIds.size} rules activated`);
      });
      document.getElementById('bulkDisableBtn').addEventListener('click', () => {
        selectedIds.forEach(id => {
          const r = rulesData.find(x => x.id === id);
          if (r) {
            r.status = 'Inactive';
            r.autoApply = false;
          }
        });
        updateMetrics();
        renderTable();
        showToast(`${selectedIds.size} rules deactivated`);
      });
      document.getElementById('bulkSuggestionOnlyBtn').addEventListener('click', () => {
        selectedIds.forEach(id => {
          const r = rulesData.find(x => x.id === id);
          if (r) r.autoApply = false;
        });
        updateMetrics();
        renderTable();
        showToast(`${selectedIds.size} rules set to suggestion only`);
      });
      document.getElementById('bulkExportBtn').addEventListener('click', () => {
        showToast(`Exported ${selectedIds.size} rule definitions to CSV`);
      });

      // Header Actions
      document.getElementById('createRuleBtn').addEventListener('click', openCreateRuleModal);
      document.getElementById('importRulesBtn').addEventListener('click', () => {
        showToast('Rule CSV/JSON import wizard ready');
      });

      // Rule Form Modal Controls
      document.getElementById('modalCloseBtn').addEventListener('click', () => ruleModal.classList.remove('show'));
      document.getElementById('modalCancelBtn').addEventListener('click', () => ruleModal.classList.remove('show'));
      document.getElementById('ruleForm').addEventListener('submit', (e) => {
        e.preventDefault();
        saveRuleModal(true);
      });
      document.getElementById('modalSaveSuggestionBtn').addEventListener('click', () => {
        saveRuleModal(false);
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
      });
      const globalSearch = document.getElementById('globalSearchInput') || document.getElementById('globalSearch');
      if (globalSearch) {
        globalSearch.addEventListener('input', (e) => {
          ruleSearch.value = e.target.value;
          renderTable();
        });
      }
    }

    function resetFilters() {
      ruleSearch.value = '';
      statusFilter.value = 'all';
      matchTypeFilter.value = 'all';
      directionFilter.value = 'all';
      autoApplyFilter.value = 'all';
      accountFilter.value = 'all';
      companyFilter.value = 'all';
      currentFilterChip = null;
      document.querySelectorAll('#quickChips .chip').forEach(b => b.classList.remove('active'));
      document.querySelectorAll('#metricsStrip .summary-card').forEach(c => c.classList.remove('active-metric'));
      document.querySelector('#metricsStrip .summary-card[data-filter="all"]').classList.add('active-metric');
      selectedIds.clear();
      renderTable();
      showToast('Filters reset');
    }

    function applyMetricFilter(filterKey) {
      statusFilter.value = 'all';
      autoApplyFilter.value = 'all';
      currentFilterChip = null;
      document.querySelectorAll('#quickChips .chip').forEach(b => b.classList.remove('active'));

      if (filterKey === 'active') {
        statusFilter.value = 'Active';
      } else if (filterKey === 'auto_apply') {
        autoApplyFilter.value = 'yes';
      } else if (filterKey === 'review_only') {
        autoApplyFilter.value = 'no';
      } else if (filterKey === 'needs_attention') {
        statusFilter.value = 'Needs Review';
      }
      renderTable();
    }

    function openCreateRuleModal() {
      const companyId = (typeof Auth !== "undefined" && Auth.getActiveCompanyId()) || null;
      if (!companyId) {
        alert("Please create or select a company before creating classification rules.");
        return;
      }
      editingRuleId = null;
      document.getElementById('modalTitle').textContent = 'Create Classification Rule';
      document.getElementById('ruleForm').reset();
      document.getElementById('formPriority').value = '100';
      document.getElementById('formConfidence').value = '98';
      document.getElementById('formAutoApply').checked = false;
      document.getElementById('formActive').checked = true;
      ruleModal.classList.add('show');
    }

    function openEditRuleModal(id) {
      const rule = rulesData.find(r => r.id === id);
      if (!rule) return;
      editingRuleId = id;
      document.getElementById('modalTitle').textContent = `Edit Rule: ${rule.name}`;

      document.getElementById('formRuleName').value = rule.name;
      document.getElementById('formMatchType').value = rule.matchType;
      document.getElementById('formPattern').value = rule.pattern;
      document.getElementById('formDirection').value = rule.direction;
      document.getElementById('formMerchant').value = rule.merchant === 'None' ? '' : rule.merchant;
      document.getElementById('formClassificationType').value = rule.classification;
      document.getElementById('formTargetCOA').value = rule.targetCOA;
      document.getElementById('formPriority').value = rule.priority || 100;
      document.getElementById('formConfidence').value = rule.confidence;
      document.getElementById('formAutoApply').checked = rule.autoApply;
      document.getElementById('formActive').checked = rule.status === 'Active';
      document.getElementById('formDescription').value = rule.description || '';

      ruleModal.classList.add('show');
    }

    function openDeactivateModal(id) {
      const rule = rulesData.find(r => r.id === id);
      if (!rule) return;
      document.getElementById('deactivateModalTitle').textContent = `Deactivate "${rule.name}"?`;
      document.getElementById('deactivateModalText').textContent = 
        `This will set "${rule.name}" to Inactive. Future matching transactions will skip this rule and fall back to subsequent patterns or AI. Past transactions are not modified.`;
      deactivateRuleModal.classList.add('show');
    }

    function duplicateRule(id) {
      const src = rulesData.find(r => r.id === id);
      if (!src) return;
      const dup = {
        ...src,
        id: Date.now(),
        name: `${src.name} (Copy)`,
        autoApply: false, // safety
        timesUsed: 0,
        lastUsed: "Never",
        status: "Active",
        createdDate: "05 Oct 2026"
      };
      rulesData.unshift(dup);
      updateMetrics();
      renderTable();
      showToast(`Duplicated as "${dup.name}"`);
    }

    function saveRuleModal(enableAutoApply) {
      const name = document.getElementById('formRuleName').value.trim();
      const matchType = document.getElementById('formMatchType').value;
      const pattern = document.getElementById('formPattern').value.trim();
      const direction = document.getElementById('formDirection').value;
      const merchant = document.getElementById('formMerchant').value.trim() || 'None';
      const classification = document.getElementById('formClassificationType').value;
      const targetCOA = document.getElementById('formTargetCOA').value;
      const priority = parseInt(document.getElementById('formPriority').value, 10) || 100;
      const confidence = parseInt(document.getElementById('formConfidence').value, 10) || 90;
      const autoApplyChecked = document.getElementById('formAutoApply').checked;
      const isActive = document.getElementById('formActive').checked;
      const description = document.getElementById('formDescription').value.trim();

      // Frontend Validations
      if (!name) {
        alert('Rule Name is required.');
        return;
      }
      if (!pattern && matchType !== 'NORMALIZED_MERCHANT') {
        alert('Match Pattern is required for this match type.');
        return;
      }
      if (confidence < 0 || confidence > 100) {
        alert('Confidence must be between 0 and 100.');
        return;
      }

      const finalAutoApply = enableAutoApply && autoApplyChecked;
      if (finalAutoApply && (!targetCOA || targetCOA === 'None')) {
        alert('Validation Guard: Target Chart of Accounts is required when Auto Apply is enabled.');
        return;
      }

      const companyId = (typeof Auth !== "undefined" && Auth.getActiveCompanyId()) || null;
      if (!companyId) {
        alert("Please create or select a company first.");
        return;
      }

      if (editingRuleId) {
        // Edit existing
        const rule = rulesData.find(r => r.id === editingRuleId);
        if (rule) {
          rule.name = name;
          rule.matchType = matchType;
          rule.pattern = pattern;
          rule.direction = direction;
          rule.merchant = merchant;
          rule.classification = classification;
          rule.targetCOA = targetCOA;
          rule.priority = priority;
          rule.confidence = confidence;
          rule.autoApply = finalAutoApply;
          rule.status = isActive ? 'Active' : 'Inactive';
          rule.description = description;
        }
        showToast(`Rule "${name}" updated successfully.`);
        ruleModal.classList.remove('show');
        updateMetrics();
        renderTable();
      } else {
        // Parse COA account_id if available
        let accountId = null;
        if (targetCOA && targetCOA.includes("#")) {
          const match = targetCOA.match(/#(\d+)/);
          if (match) accountId = parseInt(match[1], 10);
        }

        if (!accountId) {
          showToast('Please select a valid target Chart of Accounts entry with an account ID (#id).', 'warning');
          return;
        }

        const payload = {
          company_id: companyId,
          rule_name: name,
          pattern_type: matchType,
          pattern: pattern,
          direction: direction,
          account_id: accountId,
          priority: priority,
          confidence_score: (confidence / 100).toFixed(2),
          auto_apply: finalAutoApply,
          is_active: isActive
        };

        if (typeof apiPost === "function") {
          apiPost('/rules', payload).then(created => {
            const newRule = {
              id: created ? created.id : Date.now(),
              name,
              matchType,
              pattern,
              direction,
              merchant,
              classification,
              targetCOA: targetCOA || 'None',
              secondaryCOA: 'None',
              confidence,
              autoApply: finalAutoApply,
              timesUsed: 0,
              lastUsed: 'Never',
              status: isActive ? 'Active' : 'Inactive',
              priority,
              company: `Company #${companyId}`,
              userConfirmed: true,
              createdDate: new Date().toISOString().slice(0, 10),
              description
            };
            rulesData.unshift(newRule);
            showToast(`Rule "${name}" created successfully.`);
            ruleModal.classList.remove('show');
            updateMetrics();
            renderTable();
          }).catch(err => {
            alert(err.message || "Failed to save classification rule");
          });
        } else {
          const newRule = {
            id: Date.now(),
            name,
            matchType,
            pattern,
            direction,
            merchant,
            classification,
            targetCOA: targetCOA || 'None',
            secondaryCOA: 'None',
            confidence,
            autoApply: finalAutoApply,
            timesUsed: 0,
            lastUsed: 'Never',
            status: isActive ? 'Active' : 'Inactive',
            priority,
            company: `Company #${companyId}`,
            userConfirmed: true,
            createdDate: new Date().toISOString().slice(0, 10),
            description
          };
          rulesData.unshift(newRule);
          showToast(`Rule "${name}" created successfully.`);
          ruleModal.classList.remove('show');
          updateMetrics();
          renderTable();
        }
      }
    }

    // Start application
    init();
  // --- Original Page Logic End ---

  async function init(params = {}) {
    console.log("[PageController] Initializing classification-rules with params:", params);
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
