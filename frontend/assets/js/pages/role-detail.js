/**
 * Page Controller for role-detail
 * Route: #role-detail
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
        renderDetailEmptyState(".main", "No Role Selected", "No role ID was provided or no record was selected.", "users-roles.html", "Return to Users & Roles");
        return;
      }
      try {
        if (typeof apiGet === "function") {
          const data = await apiGet(`/permissions/roles/${recordId}`);
          if (!data || !data.id) {
            renderDetailEmptyState(".main", "Role Not Found", "No role record found with ID #" + recordId + " in the database.", "users-roles.html", "Return to Users & Roles");
            return;
          }
          const roleName = data.name || "Role";
          const desc = data.description || "—";
          const isSys = data.is_system_role;
          const headRole = document.getElementById("headRoleName");
          if (headRole) headRole.textContent = roleName;
          const breadRole = document.getElementById("breadRoleName");
          if (breadRole) breadRole.textContent = roleName;
          const kvRole = document.getElementById("kvRoleName");
          if (kvRole) kvRole.textContent = roleName;
          const sumScope = document.getElementById("sumScope");
          if (sumScope) sumScope.textContent = isSys ? "System Global" : (data.company_name || "Company Specific");
        }
      } catch (err) {
        renderDetailEmptyState(".main", "Role Not Found", "No role record found with ID #" + recordId + " in the database.", "users-roles.html", "Return to Users & Roles");
      }
    })();

    // Dropdown menu
    function toggleMoreMenu(e) {
      e.stopPropagation();
      document.getElementById("moreMenu").classList.toggle("show");
    }

    document.addEventListener("click", () => {
      document.getElementById("moreMenu").classList.remove("show");
    });

    // Modals
    function openEditRoleModal() {
      document.getElementById("editRoleModal").classList.add("show");
    }
    function closeEditRoleModal() {
      document.getElementById("editRoleModal").classList.remove("show");
    }

    function openAssignUsersModal() {
      document.getElementById("assignUsersModal").classList.add("show");
    }
    function closeAssignUsersModal() {
      document.getElementById("assignUsersModal").classList.remove("show");
    }

    function openDeactivateRoleModal() {
      document.getElementById("deactivateRoleModal").classList.add("show");
    }
    function closeDeactivateRoleModal() {
      document.getElementById("deactivateRoleModal").classList.remove("show");
    }

    function handleSaveRoleEdit(e) {
      e.preventDefault();
      const name = document.getElementById("erName").value;
      document.getElementById("headRoleName").textContent = name;
      document.getElementById("breadRoleName").textContent = name;
      document.getElementById("kvRoleName").textContent = name;
      closeEditRoleModal();
      showToast("Role definition updated successfully");
    }

    function confirmAssignUsers() {
      closeAssignUsersModal();
      showToast("User assignments updated successfully");
    }

    function confirmDeactivateRole() {
      closeDeactivateRoleModal();
      document.getElementById("headStatusBadge").className = "badge badge-inactive";
      document.getElementById("headStatusBadge").textContent = "Inactive";
      document.getElementById("sumRoleStatus").className = "summary-val";
      document.getElementById("sumRoleStatus").textContent = "Inactive";
      showToast("Role deactivated. Reassignment task generated.");
    }

    function duplicateRoleDemo() {
      showToast("Draft copy of Operations Lead created in configuration");
    }

    function exportPermissionsDemo() {
      showToast("Role permission matrix exported to JSON / CSV");
    }

    // Toast Utility
    let toastTimer;
    function showToast(msg) {
      const t = document.getElementById("toast");
      document.getElementById("toastMsg").textContent = msg;
      t.classList.add("show");
      clearTimeout(toastTimer);
      toastTimer = setTimeout(() => t.classList.remove("show"), 3500);
    }

    // Keyboard Shortcuts & Mobile Menu
    document.addEventListener("keydown", (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        const s = document.getElementById("globalSearchInput") || document.getElementById("globalSearch");
        if (s) s.focus();
      }
      if (e.key === "Escape") {
        closeEditRoleModal();
        closeAssignUsersModal();
        closeDeactivateRoleModal();
        document.getElementById("moreMenu").classList.remove("show");
        document.body.classList.remove("menu-open");
      }
    });

    const menuBtn = document.getElementById("menuBtn");
    if (menuBtn) {
      menuBtn.addEventListener("click", () => {
        document.body.classList.toggle("menu-open");
      });
    }
  
  // Export functions to window for inline onclick handlers
  window.closeEditRoleModal = typeof closeEditRoleModal !== 'undefined' ? closeEditRoleModal : () => {};
  window.closeDeactivateRoleModal = typeof closeDeactivateRoleModal !== 'undefined' ? closeDeactivateRoleModal : () => {};
  window.openEditRoleModal = typeof openEditRoleModal !== 'undefined' ? openEditRoleModal : () => {};
  window.toggleMoreMenu = typeof toggleMoreMenu !== 'undefined' ? toggleMoreMenu : () => {};
  window.closeAssignUsersModal = typeof closeAssignUsersModal !== 'undefined' ? closeAssignUsersModal : () => {};
  window.confirmAssignUsers = typeof confirmAssignUsers !== 'undefined' ? confirmAssignUsers : () => {};
  window.confirmDeactivateRole = typeof confirmDeactivateRole !== 'undefined' ? confirmDeactivateRole : () => {};
  window.duplicateRoleDemo = typeof duplicateRoleDemo !== 'undefined' ? duplicateRoleDemo : () => {};
  window.openAssignUsersModal = typeof openAssignUsersModal !== 'undefined' ? openAssignUsersModal : () => {};
  window.openDeactivateRoleModal = typeof openDeactivateRoleModal !== 'undefined' ? openDeactivateRoleModal : () => {};
  window.exportPermissionsDemo = typeof exportPermissionsDemo !== 'undefined' ? exportPermissionsDemo : () => {};

  // --- Original Page Logic End ---

  async function init(params = {}) {
    console.log("[PageController] Initializing role-detail with params:", params);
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
    console.log("[PageController] Destroying role-detail");
    while (_activeCleanup.length > 0) {
      const cleanup = _activeCleanup.pop();
      try { cleanup(); } catch (e) { console.warn(e); }
    }
  }

  window.PageControllers = window.PageControllers || {};
  window.PageControllers["role-detail"] = { init, destroy };

  if (typeof module !== "undefined" && module.exports) {
    module.exports = { init, destroy };
  }
})();
