/**
 * Page Controller for classification-rule-detail
 * Route: #classification-rule-detail
 */

(function () {
  "use strict";

  let _activeCleanup = [];

  function registerCleanup(fn) {
    if (typeof fn === "function") _activeCleanup.push(fn);
  }

  // --- Original Page Logic Start ---
// Detail loader and empty state enforcement
    (async function initDetailGuard() {
      const _hashQuery = window.location.hash.includes("?") ? window.location.hash.split("?")[1] : ""; const params = new URLSearchParams(_hashQuery || window.location.search);
      const recordId = (window._currentRouteParamId || (window._currentRouteParams && window._currentRouteParams.id) || params.get("id"));
      if (!recordId) {
        renderDetailEmptyState(".main", "No Classification Rule Selected", "No classification rule ID was provided or no record was selected.", "classification-rules.html", "Return to Classification Rules");
        return;
      }
      try {
        if (typeof apiGet === "function") {
          const data = await apiGet(`/rules/${recordId}`);
          if (!data || !data.id) {
            renderDetailEmptyState(".main", "Classification Rule Not Found", "No classification rule record found with ID #" + recordId + " in the database.", "classification-rules.html", "Return to Classification Rules");
            return;
          }
        }
      } catch (err) {
        renderDetailEmptyState(".main", "Classification Rule Not Found", "No classification rule record found with ID #" + recordId + " in the database.", "classification-rules.html", "Return to Classification Rules");
      }
    })();

    // Known rules dataset
    const rulesRegistry = {
      1: {
        id: 1,
        name: "AWS Cloud Services",
        matchType: "PREFIX",
        pattern: "AWS EMEA",
        direction: "OUT",
        merchant: "Amazon Web Services",
        counterparty: "Amazon Web Services EMEA SARL",
        classification: "Cloud Hosting",
        targetCOA: "6700 · Cloud Hosting",
        secondaryCOA: "None",
        confidence: 99,
        autoApply: true,
        timesUsed: 17,
        lastUsed: "05 Oct 2026",
        status: "Active",
        priority: 100,
        company: "Apex Technologies Pvt Ltd",
        userConfirmed: true,
        createdDate: "12 Sep 2026",
        createdBy: "Sue",
        description: "PREFIX rule for AWS EMEA outward transactions."
      },
      2: {
        id: 2,
        name: "PayHere Settlement",
        matchType: "PREFIX",
        pattern: "PAYHERE_FT",
        direction: "IN",
        merchant: "PayHere",
        counterparty: "PayHere (Pvt) Ltd",
        classification: "Payment Gateway Settlement",
        targetCOA: "1250 · Payment Gateway Clearing",
        secondaryCOA: "None",
        confidence: 98,
        autoApply: true,
        timesUsed: 42,
        lastUsed: "04 Oct 2026",
        status: "Active",
        priority: 95,
        company: "Apex Technologies Pvt Ltd",
        userConfirmed: true,
        createdDate: "15 Aug 2026",
        createdBy: "Sue",
        description: "PREFIX rule for PayHere inward customer payment settlements."
      },
      3: {
        id: 3,
        name: "Salary Transfer — Reshanthi",
        matchType: "CONTAINS",
        pattern: "reshanti salary",
        direction: "OUT",
        merchant: "Reshanthi Fernando",
        counterparty: "Reshanthi Fernando (Staff)",
        classification: "Salary",
        targetCOA: "6100 · Salary Expense",
        secondaryCOA: "None",
        confidence: 98,
        autoApply: true,
        timesUsed: 12,
        lastUsed: "28 Sep 2026",
        status: "Active",
        priority: 90,
        company: "Apex Technologies Pvt Ltd",
        userConfirmed: true,
        createdDate: "01 Jul 2026",
        createdBy: "Sue",
        description: "CONTAINS rule for monthly Reshanthi payroll bank transfer."
      },
      4: {
        id: 4,
        name: "Dialog Corporate Bill",
        matchType: "CONTAINS",
        pattern: "Dialog Axiata",
        direction: "OUT",
        merchant: "Dialog Axiata",
        counterparty: "Dialog Axiata PLC",
        classification: "Utilities / Telecom",
        targetCOA: "6430 · Telephone / Internet",
        secondaryCOA: "None",
        confidence: 96,
        autoApply: true,
        timesUsed: 9,
        lastUsed: "22 Sep 2026",
        status: "Active",
        priority: 85,
        company: "Apex Technologies Pvt Ltd",
        userConfirmed: true,
        createdDate: "10 Jun 2026",
        createdBy: "Sue",
        description: "CONTAINS rule for corporate mobile & broadband settlements."
      },
      5: {
        id: 5,
        name: "Cash Deposit Review",
        matchType: "PREFIX",
        pattern: "Cash Deposit",
        direction: "IN",
        merchant: "None",
        counterparty: "Counterparty Unknown",
        classification: "Cash Deposit",
        targetCOA: "None",
        secondaryCOA: "None",
        confidence: 60,
        autoApply: false,
        timesUsed: 5,
        lastUsed: "02 Oct 2026",
        status: "Needs Review",
        priority: 70,
        company: "Apex Technologies Pvt Ltd",
        userConfirmed: false,
        createdDate: "01 Sep 2026",
        createdBy: "Sue",
        description: "Cash deposits require source verification. Inward credits are not automatic revenue."
      }
    };

    // Current Active Rule
    let activeRule = rulesRegistry[1];

    function showToast(msg) {
      const toast = document.getElementById('toastNotification');
      document.getElementById('toastMessage').textContent = msg;
      toast.classList.add('show');
      setTimeout(() => toast.classList.remove('show'), 3200);
    }

    function initPage() {
      // Parse ?id= parameter
      const _hashQuery = window.location.hash.includes("?") ? window.location.hash.split("?")[1] : ""; const params = new URLSearchParams(_hashQuery || window.location.search);
      const ruleId = parseInt((window._currentRouteParamId || (window._currentRouteParams && window._currentRouteParams.id) || params.get('id')), 10);
      if (ruleId && rulesRegistry[ruleId]) {
        activeRule = rulesRegistry[ruleId];
      }

      renderRuleDetails();
      setupEventListeners();
      runPatternTest();
    }

    function renderRuleDetails() {
      // Header & Breadcrumb
      document.getElementById('breadcrumbRuleName').textContent = activeRule.name;
      document.getElementById('detailRuleName').textContent = activeRule.name;
      document.getElementById('detailSubtext').textContent = activeRule.description || `${activeRule.matchType} rule for ${activeRule.pattern}`;

      // Badges
      const badgeStatus = document.getElementById('badgeStatus');
      badgeStatus.textContent = `• ${activeRule.status}`;
      badgeStatus.className = `badge ${activeRule.status === 'Active' ? 'active' : (activeRule.status === 'Inactive' ? 'inactive' : 'suggestion')}`;

      const badgeAutoApply = document.getElementById('badgeAutoApply');
      badgeAutoApply.textContent = activeRule.autoApply ? 'Auto Apply' : 'Suggestion Only';
      badgeAutoApply.className = `badge ${activeRule.autoApply ? 'auto-apply' : 'suggestion'}`;

      document.getElementById('badgeConfidence').textContent = `${activeRule.confidence}% Confidence`;
      document.getElementById('badgePriority').textContent = `Priority ${activeRule.priority}`;

      // Disable/Enable Button
      const disableBtnText = document.getElementById('disableBtnText');
      const disableIcon = document.getElementById('disableIcon');
      if (activeRule.status === 'Active') {
        disableBtnText.textContent = 'Disable Rule';
        disableIcon.textContent = 'pause_circle';
      } else {
        disableBtnText.textContent = 'Enable Rule';
        disableIcon.textContent = 'play_circle';
      }

      // Summary Strip
      document.getElementById('sumTimesUsed').textContent = activeRule.timesUsed;
      document.getElementById('sumConfirmed').textContent = activeRule.timesUsed;
      document.getElementById('sumLastUsed').textContent = activeRule.lastUsed;
      document.getElementById('sumCreatedBy').textContent = activeRule.createdBy || 'Sue';
      document.getElementById('sumPriority').textContent = activeRule.priority;

      // Rule Definition Card
      document.getElementById('defRuleName').textContent = activeRule.name;
      document.getElementById('defMatchType').textContent = activeRule.matchType;
      document.getElementById('defPattern').textContent = activeRule.pattern;
      document.getElementById('defDirection').textContent = `${activeRule.direction} (${activeRule.direction === 'OUT' ? 'Outgoing' : (activeRule.direction === 'IN' ? 'Incoming' : 'Any')})`;
      document.getElementById('defMinAmount').textContent = activeRule.minAmount ? `LKR ${activeRule.minAmount}` : 'None';
      document.getElementById('defMaxAmount').textContent = activeRule.maxAmount ? `LKR ${activeRule.maxAmount}` : 'None';
      document.getElementById('defPriority').textContent = `${activeRule.priority} (Runs before similarity & AI)`;
      document.getElementById('defConfidence').textContent = `${activeRule.confidence}%`;
      document.getElementById('defAutoApply').textContent = activeRule.autoApply ? 'Yes (Direct classification)' : 'No (Human review required)';
      document.getElementById('defStatus').textContent = activeRule.status;
      document.getElementById('defDescription').textContent = activeRule.description;

      // Resulting Classification Card
      document.getElementById('resMerchant').textContent = activeRule.merchant;
      document.getElementById('resClassification').textContent = activeRule.classification;
      document.getElementById('resTargetCOA').textContent = activeRule.targetCOA;
      document.getElementById('resSecondaryCOA').textContent = activeRule.secondaryCOA || 'None';
      document.getElementById('resCounterparty').textContent = activeRule.counterparty || activeRule.merchant;

      // Right Side Cards
      document.getElementById('ctxPriority').textContent = `${activeRule.priority} (Evaluated before AI Fallback)`;
      document.getElementById('ctxAutoApply').textContent = activeRule.autoApply ? 'Enabled' : 'Suggestion Only';
      document.getElementById('ctxLastUsed').textContent = activeRule.lastUsed;
      document.getElementById('ctxCreatedDate').textContent = activeRule.createdDate || '12 Sep 2026';
      document.getElementById('ctxUpdatedDate').textContent = activeRule.createdDate || '12 Sep 2026';

      document.getElementById('safeDirection').textContent = activeRule.direction;
      document.getElementById('safeCOA').textContent = `Account ${activeRule.targetCOA} exists and accepts transactional postings`;

      document.getElementById('relMerchantName').textContent = activeRule.merchant;
      document.getElementById('relAccountName').textContent = activeRule.targetCOA;
      document.getElementById('relTransactionsLink').href = `transactions.html?search=${encodeURIComponent(activeRule.pattern)}`;
    }

    // Pattern Match Preview Simulator
    function runPatternTest() {
      const input = document.getElementById('testDescriptionInput').value;
      const testDir = document.getElementById('testDirectionSelect').value;
      const statusDisplay = document.getElementById('testStatusDisplay');
      const detailDisplay = document.getElementById('testDetailDisplay');

      // Direction check
      let directionMatches = (activeRule.direction === 'ANY' || activeRule.direction === testDir);

      let textMatches = false;
      let syntaxError = null;

      try {
        const pattern = activeRule.pattern;
        const normInput = input.trim();

        if (activeRule.matchType === 'PREFIX') {
          textMatches = normInput.toLowerCase().startsWith(pattern.toLowerCase());
        } else if (activeRule.matchType === 'CONTAINS') {
          textMatches = normInput.toLowerCase().includes(pattern.toLowerCase());
        } else if (activeRule.matchType === 'EXACT') {
          textMatches = normInput.toLowerCase() === pattern.toLowerCase();
        } else if (activeRule.matchType === 'REGEX') {
          const reg = new RegExp(pattern, 'i');
          textMatches = reg.test(normInput);
        } else if (activeRule.matchType === 'NORMALIZED_MERCHANT') {
          textMatches = normInput.toLowerCase().includes(activeRule.merchant.toLowerCase());
        } else {
          textMatches = normInput.toLowerCase().includes(pattern.toLowerCase());
        }
      } catch (err) {
        syntaxError = err.message;
      }

      if (syntaxError) {
        statusDisplay.className = 'test-result-status error';
        statusDisplay.innerHTML = `<span class="material-symbols-outlined">error</span><span>Invalid Regular Expression</span>`;
        detailDisplay.innerHTML = `Regex parsing error: <strong>${escapeHtml(syntaxError)}</strong>`;
        return;
      }

      if (textMatches && directionMatches) {
        statusDisplay.className = 'test-result-status match';
        statusDisplay.innerHTML = `<span class="material-symbols-outlined">check_circle</span><span>Matched</span>`;
        detailDisplay.innerHTML = `
          Pattern: <strong>${escapeHtml(activeRule.pattern)}</strong> &bull; Match Type: <strong>${activeRule.matchType}</strong> &bull; Direction: <strong>${testDir}</strong><br>
          Rule would classify as: <strong style="color:var(--blue)">${escapeHtml(activeRule.targetCOA)}</strong>
        `;
      } else {
        statusDisplay.className = 'test-result-status no-match';
        statusDisplay.innerHTML = `<span class="material-symbols-outlined">cancel</span><span>No Match</span>`;
        let reason = 'Text pattern did not match';
        if (textMatches && !directionMatches) {
          reason = `Text matched but direction mismatch (Rule specifies ${activeRule.direction}, test was ${testDir})`;
        }
        detailDisplay.innerHTML = `
          Pattern: <strong>${escapeHtml(activeRule.pattern)}</strong> &bull; Match Type: <strong>${activeRule.matchType}</strong> &bull; Reason: <strong>${reason}</strong>
        `;
      }
    }

    function escapeHtml(str) {
      if (!str) return '';
      return String(str)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');
    }

    function setupEventListeners() {
      // Mobile sidebar menu toggle
      const menuBtn = document.getElementById('menuBtn');
      if (menuBtn) {
        menuBtn.addEventListener('click', () => {
          document.body.classList.toggle('menu-open');
        });
      }

      // Simulator controls
      document.getElementById('runTestBtn').addEventListener('click', runPatternTest);
      document.getElementById('testDescriptionInput').addEventListener('keyup', (e) => {
        if (e.key === 'Enter') runPatternTest();
      });
      document.getElementById('testDirectionSelect').addEventListener('change', runPatternTest);

      document.getElementById('testDefaultChip').addEventListener('click', () => {
        document.getElementById('testDescriptionInput').value = `${activeRule.pattern} 937291 cloud bill`;
        document.getElementById('testDirectionSelect').value = activeRule.direction === 'ANY' ? 'OUT' : activeRule.direction;
        runPatternTest();
      });
      document.getElementById('testNonMatchChip').addEventListener('click', () => {
        document.getElementById('testDescriptionInput').value = 'GOOGLE CLOUD SERVICE';
        runPatternTest();
      });
      document.getElementById('testNoiseChip').addEventListener('click', () => {
        document.getElementById('testDescriptionInput').value = `PAYMENT ${activeRule.pattern} INV#9412`;
        runPatternTest();
      });

      // Edit Rule Modal controls
      const editRuleBtn = document.getElementById('editRuleBtn');
      const editRuleModal = document.getElementById('editRuleModal');
      const editModalCloseBtn = document.getElementById('editModalCloseBtn');
      const editModalCancelBtn = document.getElementById('editModalCancelBtn');
      const editRuleForm = document.getElementById('editRuleForm');

      editRuleBtn.addEventListener('click', () => {
        document.getElementById('editFormRuleName').value = activeRule.name;
        document.getElementById('editFormMatchType').value = activeRule.matchType;
        document.getElementById('editFormPattern').value = activeRule.pattern;
        document.getElementById('editFormDirection').value = activeRule.direction;
        document.getElementById('editFormMerchant').value = activeRule.merchant;
        document.getElementById('editFormClassification').value = activeRule.classification;
        document.getElementById('editFormTargetCOA').value = activeRule.targetCOA;
        document.getElementById('editFormPriority').value = activeRule.priority;
        document.getElementById('editFormConfidence').value = activeRule.confidence;
        document.getElementById('editFormDescription').value = activeRule.description || '';
        editRuleModal.classList.add('show');
      });

      editModalCloseBtn.addEventListener('click', () => editRuleModal.classList.remove('show'));
      editModalCancelBtn.addEventListener('click', () => editRuleModal.classList.remove('show'));

      editRuleForm.addEventListener('submit', (e) => {
        e.preventDefault();
        activeRule.name = document.getElementById('editFormRuleName').value.trim();
        activeRule.matchType = document.getElementById('editFormMatchType').value;
        activeRule.pattern = document.getElementById('editFormPattern').value.trim();
        activeRule.direction = document.getElementById('editFormDirection').value;
        activeRule.merchant = document.getElementById('editFormMerchant').value.trim() || 'None';
        activeRule.classification = document.getElementById('editFormClassification').value.trim();
        activeRule.targetCOA = document.getElementById('editFormTargetCOA').value;
        activeRule.priority = parseInt(document.getElementById('editFormPriority').value, 10) || 100;
        activeRule.confidence = parseInt(document.getElementById('editFormConfidence').value, 10) || 95;
        activeRule.description = document.getElementById('editFormDescription').value.trim();

        renderRuleDetails();
        runPatternTest();
        editRuleModal.classList.remove('show');
        showToast('Rule updated successfully.');
      });

      // Disable Rule Button & Modal
      const disableRuleBtn = document.getElementById('disableRuleBtn');
      const disableConfirmModal = document.getElementById('disableConfirmModal');
      const cancelDisableBtn = document.getElementById('cancelDisableBtn');
      const confirmDisableBtn = document.getElementById('confirmDisableBtn');

      disableRuleBtn.addEventListener('click', () => {
        if (activeRule.status === 'Active') {
          document.getElementById('disableDialogTitle').textContent = `Disable ${activeRule.name}?`;
          document.getElementById('disableDialogText').textContent = 
            `This rule will stop automatically classifying future transactions. Existing classifications will not be changed.`;
          confirmDisableBtn.textContent = 'Disable Rule';
          disableConfirmModal.classList.add('show');
        } else {
          // Re-enable rule
          activeRule.status = 'Active';
          renderRuleDetails();
          showToast(`Rule "${activeRule.name}" enabled.`);
        }
      });

      cancelDisableBtn.addEventListener('click', () => disableConfirmModal.classList.remove('show'));
      confirmDisableBtn.addEventListener('click', () => {
        activeRule.status = 'Inactive';
        activeRule.autoApply = false;
        renderRuleDetails();
        disableConfirmModal.classList.remove('show');
        showToast(`Rule "${activeRule.name}" disabled.`);
      });

      // More Options Overflow Menu
      const moreOptionsBtn = document.getElementById('moreOptionsBtn');
      const moreDropdown = document.getElementById('moreDropdown');

      moreOptionsBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        const rect = moreOptionsBtn.getBoundingClientRect();
        moreDropdown.style.top = `${rect.bottom + window.scrollY + 4}px`;
        moreDropdown.style.left = `${Math.min(rect.left + window.scrollX - 90, window.innerWidth - 180)}px`;
        moreDropdown.classList.toggle('show');
      });

      document.addEventListener('click', (e) => {
        if (!e.target.closest('#moreDropdown') && !e.target.closest('#moreOptionsBtn')) {
          moreDropdown.classList.remove('show');
        }
      });

      document.getElementById('menuDup').addEventListener('click', () => {
        moreDropdown.classList.remove('show');
        showToast(`Duplicated ${activeRule.name} as a new draft rule.`);
      });
      document.getElementById('menuExport').addEventListener('click', () => {
        moreDropdown.classList.remove('show');
        showToast(`Exported definition for ${activeRule.name} to JSON.`);
      });
      document.getElementById('menuAuditHistory').addEventListener('click', () => {
        window.location.hash = "#/audit-log";
      });
      document.getElementById('menuDeactivate').addEventListener('click', () => {
        moreDropdown.classList.remove('show');
        activeRule.status = 'Inactive';
        activeRule.autoApply = false;
        renderRuleDetails();
        showToast(`Rule "${activeRule.name}" deactivated.`);
      });

      // Global search Ctrl+K
      document.addEventListener('keydown', (e) => {
        if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
          e.preventDefault();
          const gs = document.getElementById('globalSearchInput') || document.getElementById('globalSearch');
          if (gs) gs.focus();
        }
      });
    }

    // Launch
    initPage();
  // --- Original Page Logic End ---

  async function init(params = {}) {
    console.log("[PageController] Initializing classification-rule-detail with params:", params);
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
    console.log("[PageController] Destroying classification-rule-detail");
    while (_activeCleanup.length > 0) {
      const cleanup = _activeCleanup.pop();
      try { cleanup(); } catch (e) { console.warn(e); }
    }
  }

  window.PageControllers = window.PageControllers || {};
  window.PageControllers["classification-rule-detail"] = { init, destroy };

  if (typeof module !== "undefined" && module.exports) {
    module.exports = { init, destroy };
  }
})();
