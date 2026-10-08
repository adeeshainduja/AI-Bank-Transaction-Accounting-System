/**
 * Page Controller for account-detail
 * Route: #account-detail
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
        renderDetailEmptyState(".main", "No Account Selected", "No account ID was provided or no record was selected.", "chart-of-accounts.html", "Return to Chart of Accounts");
        return;
      }
      try {
        if (typeof apiGet === "function") {
          const data = await apiGet(`/chart-of-accounts/${recordId}`);
          if (!data || !data.id) {
            renderDetailEmptyState(".main", "Account Not Found", "No account record found with ID #" + recordId + " in the database.", "chart-of-accounts.html", "Return to Chart of Accounts");
            return;
          }
        }
      } catch (err) {
        renderDetailEmptyState(".main", "Account Not Found", "No account record found with ID #" + recordId + " in the database.", "chart-of-accounts.html", "Return to Chart of Accounts");
      }
    })();

    function showToast(msg) {
      const toast = document.getElementById('toastNotification');
      document.getElementById('toastMessage').textContent = msg;
      toast.classList.add('show');
      setTimeout(() => toast.classList.remove('show'), 3200);
    }

    function setupEventListeners() {
      // Mobile sidebar toggle
      const menuBtn = document.getElementById('menuBtn');
      if (menuBtn) {
        menuBtn.addEventListener('click', () => {
          document.body.classList.toggle('menu-open');
        });
      }

      // View Usage action
      document.getElementById('viewUsageBtn').addEventListener('click', () => {
        navigateTo("#/transactions?search=6700");
      });

      // Edit Account modal
      const editAccountBtn = document.getElementById('editAccountBtn');
      const editModal = document.getElementById('editModal');
      const editCloseBtn = document.getElementById('editCloseBtn');
      const editCancelBtn = document.getElementById('editCancelBtn');
      const editForm = document.getElementById('editForm');

      editAccountBtn.addEventListener('click', () => {
        editModal.classList.add('show');
      });

      editCloseBtn.addEventListener('click', () => editModal.classList.remove('show'));
      editCancelBtn.addEventListener('click', () => editModal.classList.remove('show'));

      editForm.addEventListener('submit', (e) => {
        e.preventDefault();
        const code = document.getElementById('editCode').value.trim();
        const name = document.getElementById('editName').value.trim();
        const desc = document.getElementById('editDesc').value.trim();

        document.getElementById('breadcrumbAccountTitle').textContent = `${code} · ${name}`;
        document.getElementById('detailAccountName').textContent = `${code} · ${name}`;
        document.getElementById('detailSubtext').textContent = desc;
        document.getElementById('profCode').textContent = code;
        document.getElementById('profName').textContent = name;
        document.getElementById('profDesc').textContent = desc;

        editModal.classList.remove('show');
        showToast('Account record updated successfully.');
      });

      // Overflow menu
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

      document.getElementById('menuDuplicate').addEventListener('click', () => {
        moreDropdown.classList.remove('show');
        // Duplicate account: redirect to chart-of-accounts with blank code
        navigateTo("#/chart-of-accounts?duplicate=6700");
      });

      document.getElementById('menuAuditHistory').addEventListener('click', () => {
        moreDropdown.classList.remove('show');
        window.location.hash = "#/audit-log";
      });

      // Deactivate modal
      const deactivateModal = document.getElementById('deactivateModal');
      const cancelDeactBtn = document.getElementById('cancelDeactBtn');
      const confirmDeactBtn = document.getElementById('confirmDeactBtn');

      document.getElementById('menuDeactivate').addEventListener('click', () => {
        moreDropdown.classList.remove('show');
        deactivateModal.classList.add('show');
      });

      cancelDeactBtn.addEventListener('click', () => deactivateModal.classList.remove('show'));
      confirmDeactBtn.addEventListener('click', () => {
        document.getElementById('badgeStatus').textContent = '• Inactive';
        document.getElementById('badgeStatus').className = 'badge inactive';
        document.getElementById('sumStatus').textContent = 'Inactive';
        document.getElementById('sumStatus').className = 'summary-item-val';
        deactivateModal.classList.remove('show');
        showToast('Account 6700 deactivated. Past mappings preserved.');
      });

      // Shortcuts
      document.addEventListener('keydown', (e) => {
        if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
          e.preventDefault();
          const gs = document.getElementById('globalSearchInput') || document.getElementById('globalSearch');
          if (gs) gs.focus();
        }
        if (e.key === 'Escape') {
          editModal.classList.remove('show');
          deactivateModal.classList.remove('show');
          moreDropdown.classList.remove('show');
        }
      });
    }

    setupEventListeners();
  // --- Original Page Logic End ---

  async function init(params = {}) {
    console.log("[PageController] Initializing account-detail with params:", params);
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
    console.log("[PageController] Destroying account-detail");
    while (_activeCleanup.length > 0) {
      const cleanup = _activeCleanup.pop();
      try { cleanup(); } catch (e) { console.warn(e); }
    }
  }

  window.PageControllers = window.PageControllers || {};
  window.PageControllers["account-detail"] = { init, destroy };

  if (typeof module !== "undefined" && module.exports) {
    module.exports = { init, destroy };
  }
})();
