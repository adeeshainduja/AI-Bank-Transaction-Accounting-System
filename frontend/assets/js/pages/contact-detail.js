/**
 * Page Controller for contact-detail
 * Route: #contact-detail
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
        renderDetailEmptyState(".main", "No Contact / Merchant Selected", "No contact / merchant ID was provided or no record was selected.", "contacts-merchants.html", "Return to Contacts & Merchants");
        return;
      }
      try {
        if (typeof apiGet === "function") {
          const data = await apiGet(`/contacts/${recordId}`);
          if (!data || !data.id) {
            renderDetailEmptyState(".main", "Contact / Merchant Not Found", "No contact / merchant record found with ID #" + recordId + " in the database.", "contacts-merchants.html", "Return to Contacts & Merchants");
            return;
          }
        }
      } catch (err) {
        renderDetailEmptyState(".main", "Contact / Merchant Not Found", "No contact / merchant record found with ID #" + recordId + " in the database.", "contacts-merchants.html", "Return to Contacts & Merchants");
      }
    })();

    // Known Counterparty details directory
    const contactsRegistry = {
      1: {
        id: 1,
        name: "Amazon Web Services",
        legalName: "Amazon Web Services EMEA SARL",
        type: "SUPPLIER",
        email: "aws-billing@amazon.com",
        phone: "+352 2789 0057",
        taxNumber: "LU26375245",
        status: "Active",
        userConfirmed: true,
        defaultCOA: "6700 · Cloud Hosting",
        secondaryCOA: "None",
        classification: "Cloud Hosting",
        notes: "Monthly infrastructure cloud hosting billing. Invoiced in USD settled in LKR.",
        txnCount: 17,
        totalOutflow: "LKR 201,440.00",
        totalInflow: "LKR 0.00",
        rulesCount: 1,
        lastSeen: "05 Oct 2026",
        patterns: [
          { matchType: "PREFIX", text: "AWS EMEA", direction: "OUT", confidence: 99, matchedCount: 17, lastUsed: "05 Oct 2026" },
          { matchType: "CONTAINS", text: "AMAZON WEB SERVICES", direction: "OUT", confidence: 97, matchedCount: 4, lastUsed: "12 Sep 2026" }
        ]
      },
      2: {
        id: 2,
        name: "PayHere (PVT) Ltd",
        legalName: "PayHere Private Limited",
        type: "MERCHANT",
        email: "support@payhere.lk",
        phone: "+94 11 760 1234",
        taxNumber: "PV-109283-7000",
        status: "Active",
        userConfirmed: true,
        defaultCOA: "1250 · Payment Gateway Clearing",
        secondaryCOA: "None",
        classification: "Payment Gateway Settlement",
        notes: "E-commerce customer payment gateway settlement batches.",
        txnCount: 48,
        totalOutflow: "LKR 0.00",
        totalInflow: "LKR 2,484,770.55",
        rulesCount: 1,
        lastSeen: "04 Oct 2026",
        patterns: [
          { matchType: "PREFIX", text: "PAYHERE_FT", direction: "IN", confidence: 98, matchedCount: 48, lastUsed: "04 Oct 2026" }
        ]
      },
      4: {
        id: 4,
        name: "Reshanthi Silva",
        legalName: "Reshanthi Silva",
        type: "EMPLOYEE",
        email: "reshanthi.s@apextech.lk",
        phone: "+94 71 889 1234",
        taxNumber: "199482103940",
        status: "Active",
        userConfirmed: true,
        defaultCOA: "6100 · Salary Expense",
        secondaryCOA: "None",
        classification: "Salary",
        notes: "Lead UI/UX Designer. Monthly payroll direct deposit.",
        txnCount: 6,
        totalOutflow: "LKR 510,000.00",
        totalInflow: "LKR 0.00",
        rulesCount: 1,
        lastSeen: "28 Sep 2026",
        patterns: [
          { matchType: "CONTAINS", text: "reshanti salary", direction: "OUT", confidence: 98, matchedCount: 6, lastUsed: "28 Sep 2026" }
        ]
      }
    };

    let activeContact = contactsRegistry[1];

    function showToast(msg) {
      const toast = document.getElementById('toastNotification');
      document.getElementById('toastMessage').textContent = msg;
      toast.classList.add('show');
      setTimeout(() => toast.classList.remove('show'), 3200);
    }

    function initPage() {
      const _hashQuery = window.location.hash.includes("?") ? window.location.hash.split("?")[1] : ""; const params = new URLSearchParams(_hashQuery || window.location.search);
      const contactId = parseInt((window._currentRouteParamId || (window._currentRouteParams && window._currentRouteParams.id) || params.get('id')), 10);
      if (contactId && contactsRegistry[contactId]) {
        activeContact = contactsRegistry[contactId];
      }

      renderContactDetails();
      setupEventListeners();
    }

    function renderContactDetails() {
      // Header & Breadcrumb
      document.getElementById('breadcrumbContactName').textContent = activeContact.name;
      document.getElementById('detailContactName').textContent = activeContact.name;
      document.getElementById('detailLegalName').textContent = activeContact.legalName || 'Registered Counterparty';

      // Badges
      const badgeType = document.getElementById('badgeType');
      badgeType.textContent = activeContact.type;
      badgeType.className = `badge ${activeContact.type.toLowerCase()}`;

      const badgeStatus = document.getElementById('badgeStatus');
      badgeStatus.textContent = `• ${activeContact.status}`;
      badgeStatus.className = `badge ${activeContact.status === 'Active' ? 'active' : 'inactive'}`;

      // Summary Strip
      document.getElementById('sumTxnCount').textContent = activeContact.txnCount;
      document.getElementById('sumTotalOutflow').textContent = activeContact.totalOutflow;
      document.getElementById('sumTotalInflow').textContent = activeContact.totalInflow;
      document.getElementById('sumRulesCount').textContent = activeContact.rulesCount;
      document.getElementById('sumLastSeen').textContent = activeContact.lastSeen;
      document.getElementById('sumDefaultCOA').textContent = activeContact.defaultCOA.split(' · ')[0] || '6700';

      // Contact Profile
      document.getElementById('profContactName').textContent = activeContact.name;
      document.getElementById('profLegalName').textContent = activeContact.legalName || '—';
      document.getElementById('profType').textContent = activeContact.type;
      document.getElementById('profEmail').textContent = activeContact.email || '—';
      document.getElementById('profPhone').textContent = activeContact.phone || '—';
      document.getElementById('profTaxNumber').textContent = activeContact.taxNumber || '—';
      document.getElementById('profStatus').textContent = activeContact.status;
      document.getElementById('profNotes').textContent = activeContact.notes || 'No accounting notes recorded.';

      // Account Mapping
      document.getElementById('mapDefaultCOA').textContent = activeContact.defaultCOA;
      document.getElementById('mapSecondaryCOA').textContent = activeContact.secondaryCOA || 'None';
      document.getElementById('mapClassification').textContent = activeContact.classification || 'Cloud Hosting';
      document.getElementById('relCOALinkText').textContent = activeContact.defaultCOA;

      renderPatternsTable();
    }

    function renderPatternsTable() {
      const tbody = document.getElementById('patternsTableBody');
      tbody.innerHTML = '';
      if (!activeContact.patterns || activeContact.patterns.length === 0) {
        tbody.innerHTML = `<tr><td colspan="6" style="text-align:center;color:var(--muted);padding:14px">No narrative patterns registered.</td></tr>`;
        return;
      }

      activeContact.patterns.forEach(p => {
        const tr = document.createElement('tr');
        tr.innerHTML = `
          <td><span class="prop-code" style="font-size:10px">${p.matchType}</span></td>
          <td><code style="font-weight:700">${escapeHtml(p.text)}</code></td>
          <td style="text-align:center"><span class="tag-flow ${p.direction.toLowerCase()}">${p.direction}</span></td>
          <td style="text-align:center;font-weight:700;color:var(--green)">${p.confidence}%</td>
          <td style="text-align:right;font-weight:700" class="mono">${p.matchedCount || 0}</td>
          <td style="color:var(--muted);font-size:10px">${p.lastUsed || 'Recent'}</td>
        `;
        tbody.appendChild(tr);
      });
      document.getElementById('healthPatternsCount').textContent = activeContact.patterns.length;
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
      // Mobile sidebar toggle
      const menuBtn = document.getElementById('menuBtn');
      if (menuBtn) {
        menuBtn.addEventListener('click', () => {
          document.body.classList.toggle('menu-open');
        });
      }

      // Create Rule Action Button
      document.getElementById('createRuleBtn').addEventListener('click', () => {
        const pat = activeContact.patterns[0] ? encodeURIComponent(activeContact.patterns[0].text) : '';
        const coa = activeContact.defaultCOA ? encodeURIComponent(activeContact.defaultCOA) : '';
        window.location.href = `classification-rules.html?contact=${encodeURIComponent(activeContact.name)}&pattern=${pat}&targetCOA=${coa}`;
      });

      // Edit Contact Modal controls
      const editContactBtn = document.getElementById('editContactBtn');
      const editContactModal = document.getElementById('editContactModal');
      const editModalCloseBtn = document.getElementById('editModalCloseBtn');
      const editCancelBtn = document.getElementById('editCancelBtn');
      const editContactForm = document.getElementById('editContactForm');

      editContactBtn.addEventListener('click', () => {
        document.getElementById('editName').value = activeContact.name;
        document.getElementById('editLegalName').value = activeContact.legalName || '';
        document.getElementById('editType').value = activeContact.type;
        document.getElementById('editEmail').value = activeContact.email || '';
        document.getElementById('editPhone').value = activeContact.phone || '';
        document.getElementById('editTaxNumber').value = activeContact.taxNumber || '';
        document.getElementById('editDefaultCOA').value = activeContact.defaultCOA;
        document.getElementById('editNotes').value = activeContact.notes || '';
        editContactModal.classList.add('show');
      });

      editModalCloseBtn.addEventListener('click', () => editContactModal.classList.remove('show'));
      editCancelBtn.addEventListener('click', () => editContactModal.classList.remove('show'));

      editContactForm.addEventListener('submit', (e) => {
        e.preventDefault();
        activeContact.name = document.getElementById('editName').value.trim();
        activeContact.legalName = document.getElementById('editLegalName').value.trim();
        activeContact.type = document.getElementById('editType').value;
        activeContact.email = document.getElementById('editEmail').value.trim();
        activeContact.phone = document.getElementById('editPhone').value.trim();
        activeContact.taxNumber = document.getElementById('editTaxNumber').value.trim();
        activeContact.defaultCOA = document.getElementById('editDefaultCOA').value;
        activeContact.notes = document.getElementById('editNotes').value.trim();

        renderContactDetails();
        editContactModal.classList.remove('show');
        showToast('Contact profile updated successfully.');
      });

      // Add Pattern Modal controls
      const addPatternBtn = document.getElementById('addPatternBtn');
      const addPatternModal = document.getElementById('addPatternModal');
      const patternCloseBtn = document.getElementById('patternCloseBtn');
      const patternCancelBtn = document.getElementById('patternCancelBtn');
      const addPatternForm = document.getElementById('addPatternForm');

      addPatternBtn.addEventListener('click', () => {
        document.getElementById('addPatternForm').reset();
        document.getElementById('patConfidence').value = '98';
        addPatternModal.classList.add('show');
      });

      patternCloseBtn.addEventListener('click', () => addPatternModal.classList.remove('show'));
      patternCancelBtn.addEventListener('click', () => addPatternModal.classList.remove('show'));

      addPatternForm.addEventListener('submit', (e) => {
        e.preventDefault();
        const newPat = {
          matchType: document.getElementById('patMatchType').value,
          text: document.getElementById('patText').value.trim(),
          direction: document.getElementById('patDirection').value,
          confidence: parseInt(document.getElementById('patConfidence').value, 10) || 95,
          matchedCount: 0,
          lastUsed: "Just added"
        };
        activeContact.patterns.push(newPat);
        renderPatternsTable();
        addPatternModal.classList.remove('show');
        showToast(`Pattern "${newPat.text}" registered. (Classification rules remain separate)`);
      });

      // More Options Overflow Menu
      const moreOptionsBtn = document.getElementById('moreOptionsBtn');
      const moreDropdown = document.getElementById('moreDropdown');

      moreOptionsBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        const rect = moreOptionsBtn.getBoundingClientRect();
        moreDropdown.style.top = `${rect.bottom + window.scrollY + 4}px`;
        moreDropdown.style.left = `${Math.min(rect.left + window.scrollX - 90, window.innerWidth - 190)}px`;
        moreDropdown.classList.toggle('show');
      });

      document.addEventListener('click', (e) => {
        if (!e.target.closest('#moreDropdown') && !e.target.closest('#moreOptionsBtn')) {
          moreDropdown.classList.remove('show');
        }
      });

      document.getElementById('menuTxns').addEventListener('click', () => {
        moreDropdown.classList.remove('show');
        window.location.href = `transactions.html?search=${encodeURIComponent(activeContact.name)}`;
      });
      document.getElementById('menuAuditHistory').addEventListener('click', () => {
        moreDropdown.classList.remove('show');
        window.location.hash = "#/audit-log";
      });

      // Deactivate actions
      const deactivateConfirmModal = document.getElementById('deactivateConfirmModal');
      const cancelDeactBtn = document.getElementById('cancelDeactBtn');
      const confirmDeactBtn = document.getElementById('confirmDeactBtn');

      document.getElementById('menuDeactivate').addEventListener('click', () => {
        moreDropdown.classList.remove('show');
        document.getElementById('deactivateTitle').textContent = `Deactivate ${activeContact.name}?`;
        deactivateConfirmModal.classList.add('show');
      });

      cancelDeactBtn.addEventListener('click', () => deactivateConfirmModal.classList.remove('show'));
      confirmDeactBtn.addEventListener('click', () => {
        activeContact.status = 'Inactive';
        renderContactDetails();
        deactivateConfirmModal.classList.remove('show');
        showToast(`Contact "${activeContact.name}" deactivated.`);
      });

      // Global search & keyboard shortcuts
      document.addEventListener('keydown', (e) => {
        if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
          e.preventDefault();
          const gs = document.getElementById('globalSearchInput') || document.getElementById('globalSearch');
          if (gs) gs.focus();
        }
        if (e.key === 'Escape') {
          editContactModal.classList.remove('show');
          addPatternModal.classList.remove('show');
          deactivateConfirmModal.classList.remove('show');
          moreDropdown.classList.remove('show');
        }
      });
    }

    initPage();
  // --- Original Page Logic End ---

  async function init(params = {}) {
    console.log("[PageController] Initializing contact-detail with params:", params);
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
    console.log("[PageController] Destroying contact-detail");
    while (_activeCleanup.length > 0) {
      const cleanup = _activeCleanup.pop();
      try { cleanup(); } catch (e) { console.warn(e); }
    }
  }

  window.PageControllers = window.PageControllers || {};
  window.PageControllers["contact-detail"] = { init, destroy };

  if (typeof module !== "undefined" && module.exports) {
    module.exports = { init, destroy };
  }
})();
