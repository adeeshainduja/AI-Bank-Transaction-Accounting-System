/**
 * Page Controller for import-summary-detail
 * Route: #import-summary-detail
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
        renderDetailEmptyState(".main", "No Statement Import Selected", "No statement import ID was provided or no record was selected.", "import-summary.html", "Return to Import Summary");
        return;
      }
      try {
        if (typeof apiGet === "function") {
          const data = await apiGet(`/statement-imports/${recordId}`);
          if (!data || !data.id) {
            renderDetailEmptyState(".main", "Statement Import Not Found", "No statement import record found with ID #" + recordId + " in the database.", "import-summary.html", "Return to Import Summary");
            return;
          }
        }
      } catch (err) {
        renderDetailEmptyState(".main", "Statement Import Not Found", "No statement import record found with ID #" + recordId + " in the database.", "import-summary.html", "Return to Import Summary");
      }
    })();

    function showToast(msg) {
      const toast = document.getElementById('toastNotification');
      document.getElementById('toastMessage').textContent = msg;
      toast.classList.add('show');
      setTimeout(() => toast.classList.remove('show'), 3200);
    }

    document.getElementById('exportReportBtn').addEventListener('click', () => {
      showToast('Exported analytical report for Import #45 to CSV/PDF');
    });

    // Mobile sidebar
    const menuBtn = document.getElementById('menuBtn');
    if (menuBtn) {
      menuBtn.addEventListener('click', () => {
        document.body.classList.toggle('menu-open');
      });
    }

    // Global search
    document.addEventListener('keydown', (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        const gs = document.getElementById('globalSearchInput') || document.getElementById('globalSearch');
        if (gs) gs.focus();
      }
    });
  // --- Original Page Logic End ---

  async function init(params = {}) {
    console.log("[PageController] Initializing import-summary-detail with params:", params);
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
    console.log("[PageController] Destroying import-summary-detail");
    while (_activeCleanup.length > 0) {
      const cleanup = _activeCleanup.pop();
      try { cleanup(); } catch (e) { console.warn(e); }
    }
  }

  window.PageControllers = window.PageControllers || {};
  window.PageControllers["import-summary-detail"] = { init, destroy };

  if (typeof module !== "undefined" && module.exports) {
    module.exports = { init, destroy };
  }
})();
