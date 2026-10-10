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
  let currentMetricCard = 'all'; // 'all' (Active Rules), 'auto_apply', 'user_confirmed', 'matched', 'review_only', 'needs_attention'
  let rulesLoadFailed = false;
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
        await renderCurrentView();
        updateMetrics();
        const tbody = document.getElementById('rulesTableBody');
        if (tbody) {
          tbody.innerHTML = `
            <tr>
              <td colspan="15" style="text-align:center;padding:48px 20px;">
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

      rulesLoadFailed = false;
      let summaryMetrics = null;
      const [resRules, resCoa, resSummary] = await Promise.allSettled([
        apiGet(`/rules?company_id=${companyId}&limit=500`),
        apiGet(`/coa?company_id=${companyId}`),
        apiGet(`/rules/summary?company_id=${companyId}`)
      ]);

      if (resRules.status === "rejected") {
        rulesLoadFailed = true;
      }

      if (resSummary.status === "fulfilled" && resSummary.value) {
        summaryMetrics = resSummary.value;
      }

      if (resCoa.status === "fulfilled" && Array.isArray(resCoa.value)) {
        coaAccounts = resCoa.value;
      } else {
        coaAccounts = [];
      }
      populateCoaDropdowns();

      if (resRules.status === "fulfilled" && Array.isArray(resRules.value)) {
        rulesData = resRules.value.map(r => {
          const matchedCoa = coaAccounts.find(a => a.id === r.account_id);
          const coaName = matchedCoa ? `${matchedCoa.account_code} · ${matchedCoa.account_name}` : (r.account_id ? `Account #${r.account_id}` : 'Unassigned');
          const isCoaActive = matchedCoa ? (matchedCoa.status === 'ACTIVE' || matchedCoa.is_active !== false) : false;

          let issueReason = null;
          if (!r.match_pattern || !r.match_pattern.trim()) {
            issueReason = 'Missing match pattern';
          } else if (!r.account_id || !matchedCoa) {
            issueReason = 'Missing or invalid target COA';
          } else if (!isCoaActive) {
            issueReason = 'Target COA is inactive';
          }
          const hasIssue = !!issueReason;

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
            lastUsed: r.last_used_at
              ? (typeof formatDateTime === "function" ? formatDateTime(r.last_used_at) : r.last_used_at.replace("T", " ").slice(0, 16))
              : ((r.times_used || 0) > 0 ? "—" : "Never"),
            status: r.is_active ? "Active" : "Inactive",
            priority: r.priority || 100,
            company: `Company #${companyId}`,
            userConfirmed: !!r.user_confirmed,
            needsAttention: hasIssue,
            attentionReason: issueReason,
            createdDate: r.created_at ? r.created_at.slice(0, 10) : "—",
            description: ""
          };
        });
      } else {
        rulesData = [];
      }

      await renderCurrentView();
      updateMetrics(summaryMetrics);
    } catch (e) {
      console.warn("[ClassificationRules] Error loading data from API:", e);
      rulesData = [];
      rulesLoadFailed = true;
      await renderCurrentView();
      updateMetrics(null);
    }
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

  function updateMetrics(summaryMetrics = null) {
    const setEl = (id, val) => {
      const el = document.getElementById(id);
      if (el) el.textContent = val;
    };

    const tableActiveCount = rulesData.filter(r => r.status === 'Active').length;
    const tableAutoApplyCount = rulesData.filter(r => r.autoApply && r.status === 'Active').length;
    const tableAttentionCount = rulesData.filter(r => r.needsAttention).length;

    if (summaryMetrics && typeof summaryMetrics === 'object') {
      const activeVal = summaryMetrics.active_rules !== undefined && summaryMetrics.active_rules !== null
        ? summaryMetrics.active_rules
        : tableActiveCount;
      const autoApplyVal = summaryMetrics.auto_apply !== undefined && summaryMetrics.auto_apply !== null
        ? summaryMetrics.auto_apply
        : tableAutoApplyCount;
      const matchedVal = summaryMetrics.transactions_matched !== undefined && summaryMetrics.transactions_matched !== null
        ? summaryMetrics.transactions_matched
        : "—";

      setEl('metricActiveRules', activeVal);
      setEl('metricActive', activeVal);
      setEl('metricAutoApply', autoApplyVal);
      setEl('metricConfirmed', summaryMetrics.user_confirmed ?? rulesData.filter(r => r.userConfirmed).length);
      setEl('metricMatched', matchedVal);
      setEl('metricReviewOnly', summaryMetrics.review_only ?? rulesData.filter(r => !r.autoApply && r.status === 'Active').length);
      setEl('metricAttention', summaryMetrics.needs_attention ?? tableAttentionCount);
    } else {
      // Summary endpoint failed or unavailable
      const confirmed = rulesData.filter(r => r.userConfirmed).length;
      const reviewOnly = rulesData.filter(r => !r.autoApply && r.status === 'Active').length;

      setEl('metricActiveRules', tableActiveCount);
      setEl('metricActive', tableActiveCount);
      setEl('metricAutoApply', tableAutoApplyCount);
      setEl('metricConfirmed', confirmed);
      setEl('metricMatched', "—");
      setEl('metricReviewOnly', reviewOnly);
      setEl('metricAttention', tableAttentionCount);
    }
  }

  function updateEmptyState(icon, title, desc, showReset = true) {
    const emptyState = document.getElementById('emptyState');
    const emptyIcon = document.getElementById('emptyStateIcon');
    const emptyTitle = document.getElementById('emptyStateTitle');
    const emptyDesc = document.getElementById('emptyStateDesc');
    const resetBtn = document.getElementById('emptyResetBtn');

    if (emptyState) emptyState.style.display = 'block';
    if (emptyIcon) emptyIcon.textContent = icon;
    if (emptyTitle) emptyTitle.textContent = title;
    if (emptyDesc) emptyDesc.textContent = desc;
    if (resetBtn) resetBtn.style.display = showReset ? 'inline-flex' : 'none';
  }

  function hasActiveCustomFilters() {
    const searchVal = (document.getElementById('ruleSearch')?.value || '').trim();
    const statusVal = document.getElementById('statusFilter')?.value || 'all';
    const matchTypeVal = document.getElementById('matchTypeFilter')?.value || 'all';
    const directionVal = document.getElementById('directionFilter')?.value || 'all';
    const autoApplyVal = document.getElementById('autoApplyFilter')?.value || 'all';
    const accountVal = document.getElementById('accountFilter')?.value || 'all';
    return (
      searchVal.length > 0 ||
      statusVal !== 'all' ||
      matchTypeVal !== 'all' ||
      directionVal !== 'all' ||
      autoApplyVal !== 'all' ||
      accountVal !== 'all' ||
      currentFilterChip !== null
    );
  }

  function getFilteredRules() {
    const searchVal = (document.getElementById('ruleSearch')?.value || '').trim().toLowerCase();
    const statusVal = document.getElementById('statusFilter')?.value || 'all';
    const matchTypeVal = document.getElementById('matchTypeFilter')?.value || 'all';
    const directionVal = document.getElementById('directionFilter')?.value || 'all';
    const autoApplyVal = document.getElementById('autoApplyFilter')?.value || 'all';
    const accountVal = document.getElementById('accountFilter')?.value || 'all';

    return rulesData.filter(r => {
      // 1. Metric card base drill-down dataset
      if (currentMetricCard === 'auto_apply') {
        if (!r.autoApply || r.status !== 'Active') return false;
      } else if (currentMetricCard === 'user_confirmed') {
        if (!r.userConfirmed) return false;
      } else if (currentMetricCard === 'review_only') {
        if (r.autoApply || r.status !== 'Active') return false;
      } else if (currentMetricCard === 'needs_attention') {
        if (!r.needsAttention) return false;
      } else {
        // 'all' / Active Rules card
        if (r.status !== 'Active') return false;
      }

      // 2. Search query filter
      if (searchVal) {
        const queryMatch =
          r.name.toLowerCase().includes(searchVal) ||
          r.pattern.toLowerCase().includes(searchVal) ||
          r.targetCOA.toLowerCase().includes(searchVal) ||
          (r.merchant && r.merchant.toLowerCase().includes(searchVal));
        if (!queryMatch) return false;
      }

      // 3. Dropdown filters
      if (statusVal !== 'all' && r.status !== statusVal) return false;
      if (matchTypeVal !== 'all' && r.matchType !== matchTypeVal) return false;
      if (directionVal !== 'all' && r.direction !== directionVal) return false;
      if (autoApplyVal === 'yes' && !r.autoApply) return false;
      if (autoApplyVal === 'no' && r.autoApply) return false;
      if (accountVal !== 'all' && String(r.account_id) !== String(accountVal)) return false;

      // 4. Quick chip filter
      if (currentFilterChip) {
        if (currentFilterChip === 'active' && r.status !== 'Active') return false;
        if (currentFilterChip === 'auto_apply' && (!r.autoApply || r.status !== 'Active')) return false;
        if (currentFilterChip === 'in_rules' && r.direction !== 'IN') return false;
        if (currentFilterChip === 'out_rules' && r.direction !== 'OUT') return false;
        if (currentFilterChip === 'exact_match' && r.matchType !== 'EXACT') return false;
        if (currentFilterChip === 'merchant_rules' && (!r.merchant || r.merchant === 'None')) return false;
        if (currentFilterChip === 'recently_used' && (!r.lastUsed || r.lastUsed === 'Never' || r.lastUsed === '—')) return false;
        if (currentFilterChip === 'unused' && r.timesUsed > 0) return false;
      }

      return true;
    });
  }

  let page = 1;
  let pageSize = 25;
  let totalFilteredRulesCount = 0;

  function renderTable() {
    const rulesTable = document.getElementById('rulesTable');
    const matchedTable = document.getElementById('matchedTransactionsTable');
    const tbody = document.getElementById('rulesTableBody');
    const emptyState = document.getElementById('emptyState');
    const selectAllCheckbox = document.getElementById('selectAllCheckbox');
    const paginationSummary = document.getElementById('paginationSummary');
    const prevBtn = document.getElementById('prevPageBtn');
    const nextBtn = document.getElementById('nextPageBtn');
    const currBtn = document.getElementById('currentPageBtn');
    const chipRow = document.querySelector('.chip-row');
    const searchInput = document.getElementById('ruleSearch');

    if (matchedTable) matchedTable.style.display = 'none';
    if (chipRow) chipRow.style.display = 'flex';
    if (searchInput) searchInput.placeholder = 'Search rule name, pattern, merchant or target account...';

    // Restore rule filters
    const matchTypeSelect = document.getElementById('matchTypeFilter');
    const autoApplySelect = document.getElementById('autoApplyFilter');
    const accountSelect = document.getElementById('accountFilter');
    const statusSelect = document.getElementById('statusFilter');
    if (matchTypeSelect) matchTypeSelect.style.display = 'inline-block';
    if (autoApplySelect) autoApplySelect.style.display = 'inline-block';
    if (accountSelect) accountSelect.style.display = 'inline-block';
    if (statusSelect) statusSelect.style.display = 'inline-block';

    if (!tbody) return;

    const filtered = getFilteredRules();
    totalFilteredRulesCount = filtered.length;
    const totalPages = Math.max(1, Math.ceil(totalFilteredRulesCount / pageSize));
    if (page > totalPages) page = totalPages;
    if (page < 1) page = 1;

    tbody.innerHTML = '';

    if (totalFilteredRulesCount === 0) {
      if (rulesTable) rulesTable.style.display = 'none';
      if (rulesLoadFailed && currentMetricCard === 'needs_attention') {
        updateEmptyState('error', 'Unable to load rules requiring attention.', 'An error occurred while fetching classification rules from the server. Please try again.', false);
        if (paginationSummary) paginationSummary.textContent = 'Showing 0 of 0';
      } else {
        const hasCustomFilters = hasActiveCustomFilters();
        if (hasCustomFilters) {
          updateEmptyState('search_off', 'No matching rules found', 'No classification rules matched your current search filters.', true);
          if (paginationSummary) {
            paginationSummary.textContent = currentMetricCard === 'needs_attention' ? 'Showing 0 of 0' : 'Showing 0 rules';
          }
        } else {
          if (currentMetricCard === 'auto_apply') {
            updateEmptyState('bolt', 'No auto-apply rules', 'No active classification rules are currently configured with auto-apply enabled.', false);
            if (paginationSummary) paginationSummary.textContent = 'Showing 0 rules';
          } else if (currentMetricCard === 'user_confirmed') {
            updateEmptyState('verified_user', 'No user-confirmed rules', 'No classification rules have been created or confirmed from manual classification decisions.', false);
            if (paginationSummary) paginationSummary.textContent = 'Showing 0 rules';
          } else if (currentMetricCard === 'review_only') {
            updateEmptyState('rate_review', 'No review-only classification rules', 'No classification rules are currently configured for suggestion-only review.', false);
            if (paginationSummary) paginationSummary.textContent = 'Showing 0 rules';
          } else if (currentMetricCard === 'needs_attention') {
            updateEmptyState('task_alt', 'No classification rules need attention.', 'All active rules are currently valid.', false);
            if (paginationSummary) paginationSummary.textContent = 'Showing 0 of 0';
          } else {
            updateEmptyState('check_circle', 'No active classification rules', 'There are currently no active classification rules configured for this company.', false);
            if (paginationSummary) paginationSummary.textContent = 'Showing 0 rules';
          }
        }
      }
      if (selectAllCheckbox) selectAllCheckbox.checked = false;
      if (prevBtn) prevBtn.disabled = true;
      if (nextBtn) nextBtn.disabled = true;
      if (currBtn) currBtn.textContent = '1';
      updateBulkBar();
      return;
    }

    if (emptyState) emptyState.style.display = 'none';
    if (rulesTable) rulesTable.style.display = 'table';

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

      const attentionPill = r.needsAttention && r.attentionReason
        ? `<div style="margin-top:4px"><span class="badge" style="background:#fef3f2;color:#b42318;font-weight:600;font-size:10px;display:inline-flex;align-items:center;gap:3px;"><span class="material-symbols-outlined" style="font-size:12px">warning</span>${escapeHtml(r.attentionReason)}</span></div>`
        : '';

      tr.innerHTML = `
        <td class="center"><input type="checkbox" class="checkbox row-checkbox" data-id="${r.id}" ${selectedIds.has(r.id) ? 'checked' : ''}></td>
        <td>${statusBadge}</td>
        <td class="mono center">${r.priority}</td>
        <td>
          <a href="#/classification-rules/${r.id}" style="font-weight:600;color:var(--text);text-decoration:none">${escapeHtml(r.name)}</a>
          ${attentionPill}
        </td>
        <td><span class="pill">${escapeHtml(r.matchType)}</span></td>
        <td class="mono" style="font-size:11px;font-weight:600">${escapeHtml(r.pattern || '—')}</td>
        <td class="center"><span class="pill">${escapeHtml(r.direction)}</span></td>
        <td>${escapeHtml(r.merchant)}</td>
        <td>${escapeHtml(r.classification)}</td>
        <td>${escapeHtml(r.targetCOA)}</td>
        <td class="center" style="font-weight:700">${r.confidence}%</td>
        <td class="center">${autoApplyBadge}</td>
        <td class="right mono" style="font-weight:600">${r.timesUsed}</td>
        <td style="font-size:11px;color:var(--muted)">${r.lastUsed}</td>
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

  async function renderMatchedTransactions() {
    const rulesTable = document.getElementById('rulesTable');
    const matchedTable = document.getElementById('matchedTransactionsTable');
    const tbody = document.getElementById('matchedTransactionsTableBody');
    const emptyState = document.getElementById('emptyState');
    const paginationSummary = document.getElementById('paginationSummary');
    const prevBtn = document.getElementById('prevPageBtn');
    const nextBtn = document.getElementById('nextPageBtn');
    const currBtn = document.getElementById('currentPageBtn');
    const chipRow = document.querySelector('.chip-row');
    const bulkBar = document.getElementById('bulkBar');
    const searchInput = document.getElementById('ruleSearch');

    if (rulesTable) rulesTable.style.display = 'none';
    if (bulkBar) bulkBar.style.display = 'none';
    if (chipRow) chipRow.style.display = 'none';
    if (matchedTable) matchedTable.style.display = 'table';
    if (searchInput) searchInput.placeholder = 'Search matched transaction narrative, merchant, or rule...';

    // Hide rule-specific filters that do not apply to transactions
    const matchTypeSelect = document.getElementById('matchTypeFilter');
    const autoApplySelect = document.getElementById('autoApplyFilter');
    const accountSelect = document.getElementById('accountFilter');
    const statusSelect = document.getElementById('statusFilter');
    if (matchTypeSelect) matchTypeSelect.style.display = 'none';
    if (autoApplySelect) autoApplySelect.style.display = 'none';
    if (accountSelect) accountSelect.style.display = 'none';
    if (statusSelect) statusSelect.style.display = 'none';

    const companyId = (typeof Auth !== "undefined" && Auth.getActiveCompanyId()) || null;
    if (!companyId) {
      if (tbody) tbody.innerHTML = '';
      if (matchedTable) matchedTable.style.display = 'none';
      updateEmptyState('domain_disabled', 'No company selected', 'Select an active company to view matched transactions.', false);
      if (paginationSummary) paginationSummary.textContent = 'Showing 0 transactions';
      if (prevBtn) prevBtn.disabled = true;
      if (nextBtn) nextBtn.disabled = true;
      if (currBtn) currBtn.textContent = '1';
      return;
    }

    const searchVal = (document.getElementById('ruleSearch')?.value || '').trim();
    const directionVal = document.getElementById('directionFilter')?.value || 'all';
    const startIdx = (page - 1) * pageSize;

    try {
      let url = `/rules/matched-transactions?company_id=${companyId}&skip=${startIdx}&limit=${pageSize}`;
      if (searchVal) url += `&search=${encodeURIComponent(searchVal)}`;
      if (directionVal !== 'all') url += `&direction=${encodeURIComponent(directionVal)}`;

      const res = await apiGet(url);
      const total = res && typeof res.total === 'number' ? res.total : 0;
      const items = res && Array.isArray(res.items) ? res.items : [];

      totalFilteredRulesCount = total;
      const totalPages = Math.max(1, Math.ceil(total / pageSize));
      if (page > totalPages) page = totalPages;
      if (page < 1) page = 1;

      if (!tbody) return;
      tbody.innerHTML = '';

      if (total === 0) {
        if (matchedTable) matchedTable.style.display = 'none';
        if (searchVal || directionVal !== 'all') {
          updateEmptyState('search_off', 'No matching transactions found', 'No matched transactions matched your current search filters.', true);
        } else {
          updateEmptyState('done_all', 'No current transactions have been matched by classification rules', 'No current bank transactions in this company have been resolved by deterministic classification rules.', false);
        }
        if (paginationSummary) paginationSummary.textContent = 'Showing 0 transactions';
        if (prevBtn) prevBtn.disabled = true;
        if (nextBtn) nextBtn.disabled = true;
        if (currBtn) currBtn.textContent = '1';
        return;
      }

      if (emptyState) emptyState.style.display = 'none';
      if (matchedTable) matchedTable.style.display = 'table';

      const from = startIdx + 1;
      const to = Math.min(startIdx + pageSize, total);
      if (paginationSummary) {
        paginationSummary.textContent = `Showing ${from}–${to} of ${total} transactions`;
      }
      if (prevBtn) prevBtn.disabled = page <= 1;
      if (nextBtn) nextBtn.disabled = page >= totalPages;
      if (currBtn) currBtn.textContent = page;

      tbody.innerHTML = items.map(t => `
        <tr>
          <td class="mono" style="font-size:11px;white-space:nowrap">${escapeHtml(t.transaction_date || '—')}</td>
          <td style="font-weight:600;color:var(--text);max-width:280px">${escapeHtml(t.original_description)}</td>
          <td><span class="pill" style="font-weight:600;background:#eef4ff;color:#0051d5;border-color:#b2ccff">${escapeHtml(t.matched_rule)}</span></td>
          <td class="center"><span class="pill">${escapeHtml(t.direction)}</span></td>
          <td class="right mono" style="font-weight:700">${escapeHtml(t.currency)} ${t.amount.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</td>
          <td>${escapeHtml(t.classification)}</td>
          <td style="font-size:11px">${escapeHtml(t.target_coa)}</td>
          <td class="center" style="font-weight:700">${t.confidence}%</td>
          <td style="font-size:11px;color:var(--muted)">${escapeHtml(t.bank_account)}</td>
          <td style="font-size:11px;color:var(--muted);white-space:nowrap">${t.matched_at ? (typeof formatDateTime === 'function' ? formatDateTime(t.matched_at) : t.matched_at.replace('T', ' ').slice(0, 16)) : '—'}</td>
        </tr>
      `).join('');
    } catch (err) {
      console.error("[ClassificationRules] Error loading matched transactions:", err);
      if (tbody) tbody.innerHTML = '';
      if (matchedTable) matchedTable.style.display = 'none';
      updateEmptyState('error', 'Unable to load this classification detail', 'An error occurred while fetching matched transactions from the server. Please try again.', false);
      if (paginationSummary) paginationSummary.textContent = 'Showing 0 transactions';
      if (prevBtn) prevBtn.disabled = true;
      if (nextBtn) nextBtn.disabled = true;
      if (currBtn) currBtn.textContent = '1';
    }
  }

  async function renderCurrentView() {
    if (currentMetricCard === 'matched') {
      await renderMatchedTransactions();
    } else {
      renderTable();
    }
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
    renderCurrentView();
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
        renderCurrentView();
      });
      addListener(el, 'change', () => {
        selectedIds.clear();
        page = 1;
        renderCurrentView();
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
        renderCurrentView();
      });
    });

    // Summary cards metric filter clicking
    document.querySelectorAll('.summary-card').forEach(card => {
      addListener(card, 'click', () => {
        const filterType = card.getAttribute('data-filter');
        document.querySelectorAll('.summary-card').forEach(c => c.classList.remove('active-metric'));
        card.classList.add('active-metric');

        currentMetricCard = filterType;
        currentFilterChip = null;
        document.querySelectorAll('#quickChips .chip').forEach(b => b.classList.remove('active'));
        selectedIds.clear();
        page = 1;
        renderCurrentView();
      });
    });

    const prevBtn = document.getElementById('prevPageBtn');
    addListener(prevBtn, 'click', () => {
      if (page > 1) {
        page--;
        renderCurrentView();
      }
    });

    const nextBtn = document.getElementById('nextPageBtn');
    addListener(nextBtn, 'click', () => {
      const totalPages = Math.max(1, Math.ceil(totalFilteredRulesCount / pageSize));
      if (page < totalPages) {
        page++;
        renderCurrentView();
      }
    });

    const pageSizeSelect = document.getElementById('pageSizeSelect');
    addListener(pageSizeSelect, 'change', (e) => {
      pageSize = parseInt(e.target.value, 10) || 25;
      page = 1;
      renderCurrentView();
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
      renderCurrentView();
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
