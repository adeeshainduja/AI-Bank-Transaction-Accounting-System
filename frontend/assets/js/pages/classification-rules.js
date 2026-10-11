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
  let suggestedRulesData = [];
  let problematicSuggestions = [];
  let activeSuggestionCandidate = null;
  let coaAccounts = [];
  let selectedIds = new Set();
  let currentFilterChip = null;
  let currentMetricCard = 'all'; // 'all' (Active Rules), 'manual', 'review_confirmed', 'auto_generated', 'matched', 'needs_attention'
  let rulesLoadFailed = false;
  let activeDropdownRuleId = null;
  let editingRuleId = null;
  let isCompactDensity = false;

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
        suggestedRulesData = [];
        problematicSuggestions = [];
        coaAccounts = [];
        await renderCurrentView();
        updateMetrics();
        const tbody = document.getElementById('rulesTableBody');
        if (tbody) {
          tbody.innerHTML = `
            <tr>
              <td colspan="16" style="text-align:center;padding:48px 20px;">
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
      const [resRules, resSuggested, resProblematic, resCoa, resSummary] = await Promise.allSettled([
        apiGet(`/rules?company_id=${companyId}&limit=500`),
        apiGet(`/rules/suggested?company_id=${companyId}`),
        apiGet(`/rules/suggested?company_id=${companyId}&include_problematic=true`),
        apiGet(`/chart-of-accounts?company_id=${companyId}`),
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

      if (resSuggested.status === "fulfilled" && Array.isArray(resSuggested.value)) {
        suggestedRulesData = resSuggested.value;
      } else {
        suggestedRulesData = [];
      }

      if (resProblematic.status === "fulfilled" && Array.isArray(resProblematic.value)) {
        problematicSuggestions = resProblematic.value;
      } else {
        problematicSuggestions = [];
      }

      if (resRules.status === "fulfilled" && Array.isArray(resRules.value)) {
        rulesData = resRules.value.map(r => {
          const matchedCoa = coaAccounts.find(a => a.id === r.account_id);
          const coaName = r.target_coa_display
            ? r.target_coa_display
            : (matchedCoa ? `${matchedCoa.account_code} · ${matchedCoa.account_name}` : (r.account_id ? `Account #${r.account_id}` : 'Unassigned'));
          const isCoaActive = r.is_coa_valid !== undefined ? r.is_coa_valid : (matchedCoa ? (matchedCoa.status === 'ACTIVE' || matchedCoa.is_active !== false) : false);

          let issueReason = r.issue_reason || null;
          if (!issueReason) {
            if (!r.match_pattern || !r.match_pattern.trim()) {
              issueReason = 'Missing match pattern';
            } else if (!r.account_id || !matchedCoa) {
              issueReason = 'Missing or invalid target COA';
            } else if (!isCoaActive) {
              issueReason = 'Target COA is inactive';
            }
          }
          const hasIssue = r.has_issue !== undefined ? r.has_issue : !!issueReason;
          const safeAutoApply = hasIssue ? false : !!r.auto_apply;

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
            autoApply: safeAutoApply,
            timesUsed: r.times_used || 0,
            lastUsed: r.last_used_at
              ? (typeof formatDateTime === "function" ? formatDateTime(r.last_used_at) : r.last_used_at.replace("T", " ").slice(0, 16))
              : ((r.times_used || 0) > 0 ? "—" : "Never"),
            status: r.is_active ? "Active" : "Inactive",
            source: (r.source || "MANUAL").toUpperCase(),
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
      suggestedRulesData = [];
      problematicSuggestions = [];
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
    const tableManualCount = rulesData.filter(r => r.source === 'MANUAL').length;
    const tableReviewConfirmedCount = rulesData.filter(r => r.source === 'REVIEW_CONFIRMED').length;
    const tableAutoGeneratedCount = rulesData.filter(r => r.source === 'AUTO_GENERATED').length + suggestedRulesData.length;
    const tableAttentionCount = rulesData.filter(r => r.needsAttention).length + problematicSuggestions.length;

    if (summaryMetrics && typeof summaryMetrics === 'object') {
      const activeVal = summaryMetrics.active_rules !== undefined && summaryMetrics.active_rules !== null
        ? summaryMetrics.active_rules
        : tableActiveCount;
      const manualVal = summaryMetrics.manual_rules !== undefined && summaryMetrics.manual_rules !== null
        ? summaryMetrics.manual_rules
        : tableManualCount;
      const reviewConfirmedVal = summaryMetrics.review_confirmed_rules !== undefined && summaryMetrics.review_confirmed_rules !== null
        ? summaryMetrics.review_confirmed_rules
        : tableReviewConfirmedCount;
      const autoGeneratedVal = summaryMetrics.auto_generated_rules !== undefined && summaryMetrics.auto_generated_rules !== null
        ? summaryMetrics.auto_generated_rules
        : tableAutoGeneratedCount;
      const matchedVal = summaryMetrics.transactions_matched !== undefined && summaryMetrics.transactions_matched !== null
        ? summaryMetrics.transactions_matched
        : "—";
      const attentionVal = summaryMetrics.needs_attention !== undefined && summaryMetrics.needs_attention !== null
        ? summaryMetrics.needs_attention
        : tableAttentionCount;

      setEl('metricActiveRules', activeVal);
      setEl('metricManualRules', manualVal);
      setEl('metricReviewConfirmed', reviewConfirmedVal);
      setEl('metricAutoGenerated', autoGeneratedVal);
      setEl('metricMatched', matchedVal);
      setEl('metricAttention', attentionVal);
    } else {
      setEl('metricActiveRules', tableActiveCount);
      setEl('metricManualRules', tableManualCount);
      setEl('metricReviewConfirmed', tableReviewConfirmedCount);
      setEl('metricAutoGenerated', tableAutoGeneratedCount);
      setEl('metricMatched', "—");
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

    let baseRules = [];
    if (currentMetricCard === 'needs_attention') {
      const companyId = (typeof Auth !== "undefined" && Auth.getActiveCompanyId()) || null;
      const problematicRuleItems = rulesData.filter(r => r.needsAttention);
      const problematicSuggestionItems = problematicSuggestions.map(s => ({
        id: `sug_${s.id}`,
        isSuggestion: true,
        suggestionId: s.id,
        name: s.merchant && s.merchant !== 'Unknown' && s.merchant !== 'None' ? `Suggestion: ${s.merchant}` : `Suggestion: ${s.pattern}`,
        matchType: 'CONTAINS',
        pattern: s.pattern,
        direction: s.direction,
        merchant: s.merchant,
        classification: s.suggested_classification,
        account_id: s.account_id,
        targetCOA: s.suggested_coa,
        secondaryCOA: 'None',
        confidence: s.confidence,
        autoApply: false,
        timesUsed: s.confirmations,
        lastUsed: '—',
        status: 'Needs Review',
        source: 'AUTO_GENERATED',
        priority: 50,
        company: `Company #${companyId}`,
        userConfirmed: false,
        needsAttention: true,
        attentionReason: s.conflict_reason || 'Requires attention',
        createdDate: s.created_at ? s.created_at.slice(0, 10) : '—',
        description: ''
      }));
      baseRules = [...problematicRuleItems, ...problematicSuggestionItems];
    } else if (currentMetricCard === 'manual') {
      baseRules = rulesData.filter(r => r.source === 'MANUAL');
    } else if (currentMetricCard === 'review_confirmed') {
      baseRules = rulesData.filter(r => r.source === 'REVIEW_CONFIRMED');
    } else if (currentMetricCard === 'auto_generated') {
      baseRules = rulesData.filter(r => r.source === 'AUTO_GENERATED');
    } else {
      // 'all' / Active Rules card
      baseRules = rulesData.filter(r => r.status === 'Active');
    }

    return baseRules.filter(r => {
      // 2. Search query filter
      if (searchVal) {
        const queryMatch =
          r.name.toLowerCase().includes(searchVal) ||
          r.pattern.toLowerCase().includes(searchVal) ||
          r.targetCOA.toLowerCase().includes(searchVal) ||
          (r.merchant && r.merchant.toLowerCase().includes(searchVal)) ||
          (r.classification && r.classification.toLowerCase().includes(searchVal));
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

    const suggestedTable = document.getElementById('suggestedRulesTable');
    if (suggestedTable) suggestedTable.style.display = 'none';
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
          if (currentMetricCard === 'manual') {
            updateEmptyState('edit_note', 'No manually created rules', 'No rules have been created manually via Create Rule.', false);
            if (paginationSummary) paginationSummary.textContent = 'Showing 0 rules';
          } else if (currentMetricCard === 'review_confirmed') {
            updateEmptyState('verified_user', 'No review-confirmed rules', 'No rules have been created from user-confirmed review queue decisions.', false);
            if (paginationSummary) paginationSummary.textContent = 'Showing 0 rules';
          } else if (currentMetricCard === 'auto_generated') {
            updateEmptyState('smart_toy', 'No auto-generated rules', 'No auto-generated rules or learned candidates are currently available.', false);
            if (paginationSummary) paginationSummary.textContent = 'Showing 0 rules';
          } else if (currentMetricCard === 'needs_attention') {
            updateEmptyState('task_alt', 'No classification rules need attention.', 'All active rules and suggestions are currently valid.', false);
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
      paginationSummary.textContent = currentMetricCard === 'needs_attention'
        ? `Showing ${from}–${to} of ${totalFilteredRulesCount}`
        : `Showing ${from}–${to} of ${totalFilteredRulesCount} rules`;
    }
    if (prevBtn) prevBtn.disabled = page <= 1;
    if (nextBtn) nextBtn.disabled = page >= totalPages;
    if (currBtn) currBtn.textContent = page;

    paged.forEach(r => {
      const tr = document.createElement('tr');
      tr.className = selectedIds.has(r.id) ? 'focused' : '';

      const statusBadge = r.isSuggestion
        ? `<span class="status-pill needs-review"><span class="material-symbols-outlined" style="font-size:10px">warning</span>Suggested</span>`
        : (r.status === 'Active'
          ? `<span class="status-pill active"><span class="material-symbols-outlined" style="font-size:10px">check_circle</span>Active</span>`
          : `<span class="status-pill inactive"><span class="material-symbols-outlined" style="font-size:10px">cancel</span>Inactive</span>`);

      const originBadge = r.source === 'MANUAL'
        ? `<span class="badge" style="background:#eef4ff;color:#0051d5;font-weight:600">Manual</span>`
        : (r.source === 'REVIEW_CONFIRMED'
          ? `<span class="badge" style="background:#f4f7fb;color:#344054;font-weight:600">Review</span>`
          : (r.source === 'AUTO_GENERATED'
            ? `<span class="badge" style="background:#f0fdf4;color:#067647;font-weight:600">Auto</span>`
            : `<span class="badge" style="background:#f2f4f7;color:#667085;font-weight:600">${escapeHtml(r.source || 'Manual')}</span>`));

      const autoApplyBadge = r.autoApply
        ? `<span class="badge" style="background:#ecfdf3;color:#027a48;font-weight:700">AUTO</span>`
        : `<span class="badge" style="background:#f2f4f7;color:#667085">MANUAL</span>`;

      const attentionPill = r.needsAttention && r.attentionReason
        ? `<div style="margin-top:4px"><span class="badge" style="background:#fef3f2;color:#b42318;font-weight:600;font-size:10px;display:inline-flex;align-items:center;gap:3px;"><span class="material-symbols-outlined" style="font-size:12px">warning</span>${escapeHtml(r.attentionReason)}</span></div>`
        : '';

      const nameCell = r.isSuggestion
        ? `<span style="font-weight:600;color:var(--text)">${escapeHtml(r.name)}</span>${attentionPill}`
        : `<a href="#/classification-rules/${r.id}" style="font-weight:600;color:var(--text);text-decoration:none">${escapeHtml(r.name)}</a>${attentionPill}`;

      const actionCell = r.isSuggestion
        ? `<button class="btn btn-secondary review-problematic-sug-btn" data-id="${r.suggestionId}" type="button" style="min-height:24px;padding:0 6px;font-size:9px;">
             <span class="material-symbols-outlined" style="font-size:12px">edit</span>Resolve
           </button>`
        : `<button class="btn-icon row-more-btn" data-id="${r.id}" title="Actions">
             <span class="material-symbols-outlined">more_vert</span>
           </button>`;

      const checkboxCell = r.isSuggestion
        ? `<span class="material-symbols-outlined" style="font-size:14px;color:var(--amber)">lightbulb</span>`
        : `<input type="checkbox" class="checkbox row-checkbox" data-id="${r.id}" ${selectedIds.has(r.id) ? 'checked' : ''}>`;

      tr.innerHTML = `
        <td class="center">${checkboxCell}</td>
        <td>${statusBadge}</td>
        <td>${originBadge}</td>
        <td class="mono center">${r.priority}</td>
        <td>${nameCell}</td>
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
        <td class="center">${actionCell}</td>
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

    const suggestedTable = document.getElementById('suggestedRulesTable');
    if (suggestedTable) suggestedTable.style.display = 'none';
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
      return;
    }

    const searchVal = encodeURIComponent((document.getElementById('ruleSearch')?.value || '').trim());
    const dirVal = encodeURIComponent(document.getElementById('directionFilter')?.value || 'all');

    try {
      const skip = (page - 1) * pageSize;
      const resp = await apiGet(`/rules/matched-transactions?company_id=${companyId}&skip=${skip}&limit=${pageSize}&search=${searchVal}&direction=${dirVal}`);
      const items = (resp && resp.items) ? resp.items : [];
      const total = (resp && resp.total !== undefined) ? resp.total : items.length;

      if (!tbody) return;
      tbody.innerHTML = '';

      if (items.length === 0) {
        matchedTable.style.display = 'none';
        updateEmptyState('done_all', 'No current transactions have been matched by classification rules.', 'Deterministic rules have not yet been applied to any transactions in this company.', false);
        if (paginationSummary) paginationSummary.textContent = 'Showing 0 matched transactions';
        if (prevBtn) prevBtn.disabled = true;
        if (nextBtn) nextBtn.disabled = true;
        if (currBtn) currBtn.textContent = '1';
        return;
      }

      if (emptyState) emptyState.style.display = 'none';
      matchedTable.style.display = 'table';

      const totalPages = Math.max(1, Math.ceil(total / pageSize));
      const from = skip + 1;
      const to = Math.min(skip + pageSize, total);
      if (paginationSummary) paginationSummary.textContent = `Showing ${from}–${to} of ${total} matched transactions`;
      if (prevBtn) prevBtn.disabled = page <= 1;
      if (nextBtn) nextBtn.disabled = page >= totalPages;
      if (currBtn) currBtn.textContent = page;

      items.forEach(tx => {
        const tr = document.createElement('tr');
        const dirBadge = tx.direction === 'IN'
          ? `<span class="badge" style="background:#ecfdf3;color:#027a48;font-weight:700">IN</span>`
          : `<span class="badge" style="background:#fffaeb;color:#b54708;font-weight:700">OUT</span>`;

        tr.innerHTML = `
          <td style="font-size:11px;color:var(--text);white-space:nowrap">${escapeHtml(tx.transaction_date ? tx.transaction_date.slice(0, 10) : '—')}</td>
          <td style="font-weight:600;color:var(--text);max-width:280px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis" title="${escapeHtml(tx.original_description)}">${escapeHtml(tx.original_description)}</td>
          <td><span class="badge" style="background:#eef4ff;color:#0051d5;font-weight:600">${escapeHtml(tx.matched_rule)}</span></td>
          <td class="center">${dirBadge}</td>
          <td class="right mono" style="font-weight:600">${tx.currency || 'LKR'} ${Number(tx.amount || 0).toLocaleString(undefined, {minimumFractionDigits: 2, maximumFractionDigits: 2})}</td>
          <td><span class="pill">${escapeHtml(tx.classification || 'Expense')}</span></td>
          <td><span style="font-weight:600;color:var(--text)">${escapeHtml(tx.target_coa || 'Unassigned')}</span></td>
          <td class="center" style="font-weight:700">${tx.confidence || 100}%</td>
          <td style="font-size:11px;color:var(--muted)">${escapeHtml(tx.bank_account || '—')}</td>
          <td style="font-size:10px;color:var(--muted)">${escapeHtml(tx.matched_at ? tx.matched_at.replace('T', ' ').slice(0, 16) : '—')}</td>
        `;
        tbody.appendChild(tr);
      });
    } catch (err) {
      console.error("[ClassificationRules] Error loading matched transactions:", err);
      if (tbody) tbody.innerHTML = '';
      if (matchedTable) matchedTable.style.display = 'none';
      updateEmptyState('error', 'Unable to load matched transactions', err.message || 'Server error', false);
    }
  }

  function renderSuggestedRules() {
    const rulesTable = document.getElementById('rulesTable');
    const matchedTable = document.getElementById('matchedTransactionsTable');
    const suggestedTable = document.getElementById('suggestedRulesTable');
    const tbody = document.getElementById('suggestedRulesTableBody');
    const emptyState = document.getElementById('emptyState');
    const chipRow = document.querySelector('.chip-row');
    const bulkBar = document.getElementById('bulkBar');
    const searchInput = document.getElementById('ruleSearch');
    const paginationSummary = document.getElementById('paginationSummary');
    const prevBtn = document.getElementById('prevPageBtn');
    const nextBtn = document.getElementById('nextPageBtn');
    const currBtn = document.getElementById('currentPageBtn');

    if (rulesTable) rulesTable.style.display = 'none';
    if (matchedTable) matchedTable.style.display = 'none';
    if (bulkBar) bulkBar.style.display = 'none';
    if (chipRow) chipRow.style.display = 'none';
    if (searchInput) searchInput.placeholder = 'Search pattern, merchant, suggested classification or COA...';

    // Hide rule-specific filters that do not apply to suggestions
    const matchTypeSelect = document.getElementById('matchTypeFilter');
    const autoApplySelect = document.getElementById('autoApplyFilter');
    const accountSelect = document.getElementById('accountFilter');
    const statusSelect = document.getElementById('statusFilter');
    if (matchTypeSelect) matchTypeSelect.style.display = 'none';
    if (autoApplySelect) autoApplySelect.style.display = 'none';
    if (accountSelect) accountSelect.style.display = 'none';
    if (statusSelect) statusSelect.style.display = 'none';

    if (!tbody) return;
    tbody.innerHTML = '';

    const searchVal = (document.getElementById('ruleSearch')?.value || '').trim().toLowerCase();
    const dirVal = document.getElementById('directionFilter')?.value || 'all';

    let items = suggestedRulesData.filter(s => {
      if (dirVal !== 'all' && s.direction !== dirVal) return false;
      if (searchVal) {
        const qMatch =
          (s.pattern || '').toLowerCase().includes(searchVal) ||
          (s.merchant || '').toLowerCase().includes(searchVal) ||
          (s.suggested_classification || '').toLowerCase().includes(searchVal) ||
          (s.suggested_coa || '').toLowerCase().includes(searchVal);
        if (!qMatch) return false;
      }
      return true;
    });

    if (items.length === 0) {
      // If there are permanent auto-generated rules, fall back to showing them
      const autoGenRules = rulesData.filter(r => r.source === 'AUTO_GENERATED');
      if (autoGenRules.length > 0 && !searchVal) {
        if (suggestedTable) suggestedTable.style.display = 'none';
        renderTable();
        return;
      }

      if (suggestedTable) suggestedTable.style.display = 'none';
      updateEmptyState('smart_toy', 'No auto-generated rule candidates ready', 'When recurring classifications are confirmed consistently by human review, suggestions ready for approval will appear here.', false);
      if (paginationSummary) paginationSummary.textContent = 'Showing 0 suggestions';
      if (prevBtn) prevBtn.disabled = true;
      if (nextBtn) nextBtn.disabled = true;
      if (currBtn) currBtn.textContent = '1';
      return;
    }

    if (emptyState) emptyState.style.display = 'none';
    if (suggestedTable) suggestedTable.style.display = 'table';

    if (paginationSummary) paginationSummary.textContent = `Showing ${items.length} suggestions ready for approval`;
    if (prevBtn) prevBtn.disabled = true;
    if (nextBtn) nextBtn.disabled = true;
    if (currBtn) currBtn.textContent = '1';

    items.forEach(s => {
      const tr = document.createElement('tr');
      const dirBadge = s.direction === 'IN'
        ? `<span class="badge" style="background:#ecfdf3;color:#027a48;font-weight:700">IN</span>`
        : `<span class="badge" style="background:#fffaeb;color:#b54708;font-weight:700">OUT</span>`;

      tr.innerHTML = `
        <td class="mono" style="font-size:11px;font-weight:700;color:var(--text)">${escapeHtml(s.pattern)}</td>
        <td class="center">${dirBadge}</td>
        <td style="font-weight:600;color:var(--text)">${escapeHtml(s.merchant || '—')}</td>
        <td><span class="pill">${escapeHtml(s.suggested_classification || 'Expense')}</span></td>
        <td><span style="font-weight:600;color:var(--text)">${escapeHtml(s.suggested_coa || 'Unassigned')}</span></td>
        <td class="center mono" style="font-weight:700">${s.confirmations || 0}</td>
        <td class="center" style="font-weight:700">${s.confidence || 98}%</td>
        <td style="font-size:11px;color:var(--muted)">${escapeHtml(s.evidence || `${s.confirmations} consistent user confirmations`)}</td>
        <td class="center" style="white-space:nowrap">
          <button class="btn btn-primary accept-suggestion-btn" data-id="${s.id}" type="button" style="min-height:26px;padding:0 8px;font-size:10px;margin-right:4px;">
            <span class="material-symbols-outlined" style="font-size:13px">check</span>Accept & Add Rule
          </button>
          <button class="btn btn-secondary edit-suggestion-btn" data-id="${s.id}" type="button" style="min-height:26px;padding:0 7px;font-size:10px;margin-right:4px;">
            <span class="material-symbols-outlined" style="font-size:13px">edit</span>Edit
          </button>
          <button class="btn btn-secondary dismiss-suggestion-btn" data-id="${s.id}" type="button" style="min-height:26px;padding:0 7px;font-size:10px;color:var(--muted);">
            <span class="material-symbols-outlined" style="font-size:13px">close</span>Dismiss
          </button>
        </td>
      `;
      tbody.appendChild(tr);
    });
  }

  async function renderCurrentView() {
    if (currentMetricCard === 'matched') {
      await renderMatchedTransactions();
    } else if (currentMetricCard === 'auto_generated') {
      if (suggestedRulesData.length > 0) {
        renderSuggestedRules();
      } else {
        renderTable();
      }
    } else {
      renderTable();
    }
  }

  function updateBulkBar() {
    const bulkBar = document.getElementById('bulkBar');
    const bulkCount = document.getElementById('bulkCount');
    if (!bulkBar) return;
    const count = selectedIds.size;
    if (bulkCount) bulkCount.textContent = `${count} rules selected`;
    bulkBar.classList.toggle('show', count > 0);
  }

  function openCreateRuleModal(initialData = {}) {
    const companyId = (typeof Auth !== "undefined" && Auth.getActiveCompanyId()) || null;
    if (!companyId) {
      alert("Please select or create an active company first.");
      return;
    }

    editingRuleId = null;
    activeSuggestionCandidate = null;
    const title = document.getElementById('modalTitle');
    if (title) title.textContent = 'Create Classification Rule';
    const saveBtn = document.getElementById('modalSaveEnableBtn');
    if (saveBtn) saveBtn.textContent = 'Save & Enable';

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
    activeSuggestionCandidate = null;

    const title = document.getElementById('modalTitle');
    if (title) title.textContent = `Edit Rule: ${rule.name}`;

    const saveBtn = document.getElementById('modalSaveEnableBtn');
    if (saveBtn) saveBtn.textContent = 'Save Changes';

    populateCoaDropdowns();

    const setVal = (fid, val) => {
      const el = document.getElementById(fid);
      if (el) el.value = val ?? '';
    };

    setVal('formRuleName', rule.name);
    setVal('formMatchType', rule.matchType);
    setVal('formPattern', rule.pattern);
    setVal('formDirection', rule.direction);
    setVal('formMerchant', rule.merchant !== 'None' ? rule.merchant : '');
    setVal('formClassificationType', rule.classification);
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

  function openSuggestedRuleModal(suggestion, isEditMode = false) {
    const companyId = (typeof Auth !== "undefined" && Auth.getActiveCompanyId()) || null;
    if (!companyId) {
      alert("Please select or create an active company first.");
      return;
    }

    activeSuggestionCandidate = suggestion;
    editingRuleId = null;

    const title = document.getElementById('modalTitle');
    if (title) title.textContent = isEditMode ? 'Edit Suggested Rule Before Adding' : 'Accept & Add Rule';

    const saveBtn = document.getElementById('modalSaveEnableBtn');
    if (saveBtn) saveBtn.textContent = 'Accept & Add Rule';

    populateCoaDropdowns();

    const setVal = (fid, val) => {
      const el = document.getElementById(fid);
      if (el) el.value = val ?? '';
    };

    const ruleName = suggestion.merchant && suggestion.merchant !== 'Unknown' && suggestion.merchant !== 'None'
      ? `Rule: ${suggestion.merchant}`
      : `Learned: ${suggestion.pattern}`;

    setVal('formRuleName', ruleName);
    setVal('formMatchType', 'CONTAINS');
    setVal('formPattern', suggestion.pattern);
    setVal('formDirection', suggestion.direction || 'OUT');
    setVal('formMerchant', suggestion.merchant !== 'None' && suggestion.merchant !== 'Unknown' ? suggestion.merchant : '');
    setVal('formClassificationType', suggestion.suggested_classification || 'Expense');
    setVal('formConfidence', suggestion.confidence || 98);
    setVal('formPriority', 50);

    const coaSelect = document.getElementById('formTargetCOA');
    if (coaSelect && suggestion.account_id) {
      coaSelect.value = suggestion.account_id;
    }

    const autoCb = document.getElementById('formAutoApply');
    if (autoCb) autoCb.checked = true;

    const activeCb = document.getElementById('formActive');
    if (activeCb) activeCb.checked = true;

    const modal = document.getElementById('ruleModal');
    if (modal) modal.classList.add('show');
  }

  async function handleDismissSuggestion(id) {
    const s = suggestedRulesData.find(x => x.id === id);
    if (!s) return;
    const companyId = (typeof Auth !== "undefined" && Auth.getActiveCompanyId()) || null;
    if (!companyId) return;

    if (!confirm(`Dismiss suggested rule for pattern "${s.pattern}"?`)) return;

    try {
      await apiPost(`/rules/suggested/${id}/dismiss?company_id=${companyId}`);
      showToast("Suggested rule dismissed.");
      await loadData();
    } catch (err) {
      console.error("[ClassificationRules] Dismiss failed:", err);
      alert("Failed to dismiss suggested rule: " + (err.message || err));
    }
  }

  async function handleToggleRuleStatus(id) {
    const rule = rulesData.find(r => r.id === id);
    if (!rule) return;
    const newActive = rule.status !== 'Active';
    try {
      if (newActive) {
        await apiPost(`/rules/${id}/activate`);
        showToast(`Rule "${rule.name}" activated.`);
      } else {
        await apiPost(`/rules/${id}/deactivate`);
        showToast(`Rule "${rule.name}" deactivated.`);
      }
      await loadData();
    } catch (err) {
      console.error("[ClassificationRules] Toggle status error:", err);
      alert("Failed to update rule status: " + (err.message || err));
    }
  }

  async function handleDeleteRule(id) {
    const rule = rulesData.find(r => r.id === id);
    if (!rule) return;
    if (!confirm(`Are you sure you want to delete rule "${rule.name}"?`)) return;
    try {
      await apiDelete(`/rules/${id}`);
      showToast(`Rule "${rule.name}" deleted.`);
      await loadData();
    } catch (err) {
      console.error("[ClassificationRules] Delete rule error:", err);
      alert("Failed to delete rule: " + (err.message || err));
    }
  }

  async function saveRuleModal(enableAutoApply) {
    const name = document.getElementById('formRuleName')?.value.trim();
    const matchType = document.getElementById('formMatchType')?.value || 'CONTAINS';
    const pattern = document.getElementById('formPattern')?.value.trim();
    const direction = document.getElementById('formDirection')?.value || 'OUT';
    const merchant = document.getElementById('formMerchant')?.value.trim();
    const classificationType = document.getElementById('formClassificationType')?.value || null;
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
      if (activeSuggestionCandidate) {
        const payload = {
          rule_name: name,
          match_type: matchType,
          match_pattern: pattern,
          direction: direction || undefined,
          merchant_name: merchant || undefined,
          classification_type: classificationType || undefined,
          account_id: account_id,
          priority: priority,
          confidence: confidenceDecimal,
          auto_apply: finalAutoApply
        };
        await apiPost(`/rules/suggested/${activeSuggestionCandidate.id}/accept?company_id=${companyId}`, payload);
        showToast("Rule added successfully. Future matching transactions can use this rule.");
        activeSuggestionCandidate = null;
        const modal = document.getElementById('ruleModal');
        if (modal) modal.classList.remove('show');
        await loadData();
        return;
      }

      if (editingRuleId) {
        const payload = {
          rule_name: name,
          match_type: matchType,
          match_pattern: pattern,
          direction: direction || undefined,
          merchant_name: merchant || undefined,
          classification_type: classificationType || undefined,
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
          merchant_name: merchant || undefined,
          classification_type: classificationType || undefined,
          account_id: account_id,
          priority: priority,
          confidence: confidenceDecimal,
          auto_apply: finalAutoApply,
          is_active: isActive,
          source: 'MANUAL'
        };
        await apiPost('/rules', payload);
        showToast(`Rule "${name}" created successfully.`);
      }

      const modal = document.getElementById('ruleModal');
      if (modal) modal.classList.remove('show');
      await loadData();
    } catch (err) {
      console.error("[ClassificationRules] Save error:", err);
      alert("Failed to save classification rule: " + (err.message || err));
    }
  }

  async function handleBulkActivate() {
    if (selectedIds.size === 0) return;
    const ids = Array.from(selectedIds);
    if (!confirm(`Activate ${ids.length} selected rules?`)) return;
    try {
      await Promise.all(ids.map(id => apiPost(`/rules/${id}/activate`)));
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
      await Promise.all(ids.map(id => apiPost(`/rules/${id}/deactivate`)));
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
    let csv = "ID,Name,Source,MatchType,Pattern,Direction,TargetAccount,AutoApply,Confidence,Priority,Status\n";
    target.forEach(r => {
      csv += `"${r.id}","${r.name}","${r.source}","${r.matchType}","${r.pattern}","${r.direction}","${r.targetCOA}","${r.autoApply}","${r.confidence}%","${r.priority}","${r.status}"\n`;
    });
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const link = document.createElement("a");
    link.href = URL.createObjectURL(blob);
    link.download = `rules_export_${new Date().toISOString().slice(0, 10)}.csv`;
    link.click();
    showToast(`Exported ${target.length} rules to CSV`);
  }

  async function handleBulkSuggestionOnly() {
    if (selectedIds.size === 0) return;
    const ids = Array.from(selectedIds);
    if (!confirm(`Convert ${ids.length} selected rules to Suggestion Only (Review Only)?`)) return;
    try {
      await Promise.all(ids.map(id => apiPut(`/rules/${id}`, { auto_apply: false })));
      showToast(`${ids.length} rules set to Suggestion Only.`);
      selectedIds.clear();
      await loadData();
    } catch (err) {
      showToast("Bulk update error: " + (err.message || err));
    }
  }

  function handleImportRules() {
    const input = document.createElement("input");
    input.type = "file";
    input.accept = ".csv";
    input.onchange = async (e) => {
      const file = e.target.files[0];
      if (!file) return;
      const companyId = (typeof Auth !== "undefined" && Auth.getActiveCompanyId()) || null;
      if (!companyId) {
        showToast("No active company selected.");
        return;
      }
      const formData = new FormData();
      formData.append("company_id", companyId);
      formData.append("file", file);
      try {
        const token = (typeof Auth !== "undefined" && typeof Auth.getToken === "function") ? Auth.getToken() : localStorage.getItem("token");
        const resp = await fetch("/api/v1/rules/import", {
          method: "POST",
          headers: token ? { "Authorization": `Bearer ${token}` } : {},
          body: formData,
        });
        const resJson = await resp.json();
        if (!resp.ok) throw new Error(resJson.detail || "Import failed");
        showToast(resJson.message || "Rules imported successfully.");
        await loadData();
      } catch (err) {
        showToast("Import error: " + (err.message || err));
      }
    };
    input.click();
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

    // Density controls
    const btnComfortable = document.getElementById('denseComfortable');
    const btnCompact = document.getElementById('denseCompact');
    function applyDensity(compact) {
      isCompactDensity = compact;
      const rulesTable = document.getElementById('rulesTable');
      const matchedTable = document.getElementById('matchedTransactionsTable');
      const suggestedTable = document.getElementById('suggestedRulesTable');
      [rulesTable, matchedTable, suggestedTable].forEach(tbl => {
        if (tbl) {
          if (compact) tbl.classList.add('compact');
          else tbl.classList.remove('compact');
        }
      });
      if (btnComfortable && btnCompact) {
        btnComfortable.classList.toggle('active', !compact);
        btnCompact.classList.toggle('active', compact);
      }
    }
    addListener(btnComfortable, 'click', () => applyDensity(false));
    addListener(btnCompact, 'click', () => applyDensity(true));

    // Quick chips
    document.querySelectorAll('#quickChips .chip').forEach(btn => {
      addListener(btn, 'click', () => {
        const chipType = btn.getAttribute('data-chip');
        if (currentMetricCard === 'matched' || currentMetricCard === 'auto_generated') {
          currentMetricCard = 'all';
          document.querySelectorAll('.summary-card').forEach(c => c.classList.remove('active-metric'));
          document.querySelector('.summary-card[data-filter="all"]')?.classList.add('active-metric');
        }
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

    // Suggested rules table body delegation
    const suggestedTableBody = document.getElementById('suggestedRulesTableBody');
    if (suggestedTableBody) {
      addListener(suggestedTableBody, 'click', (e) => {
        const acceptBtn = e.target.closest('.accept-suggestion-btn');
        if (acceptBtn) {
          const id = parseInt(acceptBtn.getAttribute('data-id'), 10);
          const item = suggestedRulesData.find(x => x.id === id);
          if (item) openSuggestedRuleModal(item, false);
          return;
        }

        const editBtn = e.target.closest('.edit-suggestion-btn');
        if (editBtn) {
          const id = parseInt(editBtn.getAttribute('data-id'), 10);
          const item = suggestedRulesData.find(x => x.id === id);
          if (item) openSuggestedRuleModal(item, true);
          return;
        }

        const dismissBtn = e.target.closest('.dismiss-suggestion-btn');
        if (dismissBtn) {
          const id = parseInt(dismissBtn.getAttribute('data-id'), 10);
          handleDismissSuggestion(id);
          return;
        }
      });
    }

    // Rules table body delegation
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
        const probBtn = e.target.closest('.review-problematic-sug-btn');
        if (probBtn) {
          const sugId = parseInt(probBtn.getAttribute('data-id'), 10);
          const item = problematicSuggestions.find(x => x.id === sugId);
          if (item) openSuggestedRuleModal(item, true);
          return;
        }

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
    addListener(document.getElementById('bulkEnableBtn'), 'click', handleBulkActivate);
    addListener(document.getElementById('bulkDisableBtn'), 'click', handleBulkDeactivate);
    addListener(document.getElementById('bulkActivateBtn'), 'click', handleBulkActivate);
    addListener(document.getElementById('bulkDeactivateBtn'), 'click', handleBulkDeactivate);
    addListener(document.getElementById('bulkDeleteBtn'), 'click', handleBulkDelete);
    addListener(document.getElementById('bulkExportBtn'), 'click', handleBulkExport);
    addListener(document.getElementById('bulkSuggestionOnlyBtn'), 'click', handleBulkSuggestionOnly);

    // Import and Create Rule buttons
    addListener(document.getElementById('importRulesBtn'), 'click', handleImportRules);
    addListener(document.getElementById('createRuleBtn'), 'click', () => openCreateRuleModal());

    // Modal controls
    addListener(document.getElementById('modalCloseBtn'), 'click', () => {
      activeSuggestionCandidate = null;
      editingRuleId = null;
      document.getElementById('ruleModal')?.classList.remove('show');
    });
    addListener(document.getElementById('modalCancelBtn'), 'click', () => {
      activeSuggestionCandidate = null;
      editingRuleId = null;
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
        activeSuggestionCandidate = null;
        editingRuleId = null;
        document.getElementById('ruleModal')?.classList.remove('show');
        document.getElementById('rowDropdown')?.classList.remove('show');
      }
    };
    document.addEventListener('keydown', keyHandler);
    registerCleanup(() => document.removeEventListener('keydown', keyHandler));

    // Company change listener
    const onCompanyChanged = () => {
      selectedIds.clear();
      page = 1;
      loadData();
    };
    window.addEventListener('company-changed', onCompanyChanged);
    registerCleanup(() => window.removeEventListener('company-changed', onCompanyChanged));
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
