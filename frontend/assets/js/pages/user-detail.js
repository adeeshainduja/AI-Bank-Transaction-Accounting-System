/**
 * Page Controller for user-detail
 * Route: #user-detail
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
        renderDetailEmptyState(".main", "No User Selected", "No user ID was provided or no record was selected.", "users-roles.html", "Return to Users & Roles");
        return;
      }
      try {
        if (typeof apiGet === "function") {
          const data = await apiGet(`/users/${recordId}`);
          if (!data || !data.id) {
            renderDetailEmptyState(".main", "User Not Found", "No user record found with ID #" + recordId + " in the database.", "users-roles.html", "Return to Users & Roles");
            return;
          }
          const name = data.full_name || data.name || "User";
          const email = data.email || "—";
          const roleName = data.role || (data.is_super_admin ? "Administrator" : "User");
          const status = data.status || "ACTIVE";
          const headName = document.getElementById("headUserName");
          if (headName) headName.textContent = name;
          const breadName = document.getElementById("breadUserName");
          if (breadName) breadName.textContent = name;
          const headEmail = document.getElementById("headUserEmail");
          if (headEmail) headEmail.textContent = email;
          const kvName = document.getElementById("kvFullName");
          if (kvName) kvName.textContent = name;
          const kvEm = document.getElementById("kvEmail");
          if (kvEm) kvEm.textContent = email;
          const kvPh = document.getElementById("kvPhone");
          if (kvPh) kvPh.textContent = data.phone || "—";
          const kvRo = document.getElementById("kvRole");
          if (kvRo) kvRo.textContent = roleName;
          const kvCo = document.getElementById("kvCompany");
          if (kvCo) kvCo.textContent = data.is_super_admin ? "Platform (All)" : (data.company_name || "—");
          const sumCo = document.getElementById("sumCompany");
          if (sumCo) sumCo.textContent = data.is_super_admin ? "Platform (All)" : (data.company_name || "—");
          const kvCr = document.getElementById("kvCreated");
          if (kvCr) kvCr.textContent = data.created_at ? (typeof formatDateTime === "function" ? formatDateTime(data.created_at) : data.created_at.replace("T", " ").slice(0, 16)) : "—";
          const kvLog = document.getElementById("kvLastLogin");
          if (kvLog) kvLog.textContent = data.last_login_at ? (typeof formatDateTime === "function" ? formatDateTime(data.last_login_at) : data.last_login_at.replace("T", " ").slice(0, 16)) : "Never logged in";
          const sumChanges = document.getElementById("sumChanges");
          if (sumChanges) sumChanges.textContent = "0";
          const sumStatus = document.getElementById("sumStatus");
          if (sumStatus) sumStatus.textContent = status;
          const headBadge = document.getElementById("headStatusBadge");
          if (headBadge) headBadge.textContent = status;
        }
      } catch (err) {
        renderDetailEmptyState(".main", "User Not Found", "No user record found with ID #" + recordId + " in the database.", "users-roles.html", "Return to Users & Roles");
      }
    })();

    // URL Parameter parsing
    const urlParams = new URLSearchParams(window.location.search);
    const userId = (window._currentRouteParamId || (window._currentRouteParams && window._currentRouteParams.id) || urlParams.get('id')) || '';

    // Toggle More dropdown menu
    function toggleMoreMenu(e) {
      e.stopPropagation();
      document.getElementById("moreMenu").classList.toggle("show");
    }

    document.addEventListener("click", () => {
      document.getElementById("moreMenu").classList.remove("show");
    });

    // Modals
    function openEditModal() {
      document.getElementById("editUserModal").classList.add("show");
    }
    function closeEditModal() {
      document.getElementById("editUserModal").classList.remove("show");
    }

    function openResetPasswordModal() {
      document.getElementById("resetPasswordModal").classList.add("show");
    }
    function closeResetPasswordModal() {
      document.getElementById("resetPasswordModal").classList.remove("show");
    }

    function openDisableModal() {
      document.getElementById("disableUserModal").classList.add("show");
    }
    function closeDisableModal() {
      document.getElementById("disableUserModal").classList.remove("show");
    }

    function getUserId() {
      const _hashQuery = window.location.hash.includes("?") ? window.location.hash.split("?")[1] : "";
      const params = new URLSearchParams(_hashQuery || window.location.search);
      return (window._currentRouteParamId || (window._currentRouteParams && window._currentRouteParams.id) || params.get("id"));
    }

    async function handleSaveEdit(e) {
      e.preventDefault();
      const userId = getUserId();
      const name = document.getElementById("euName").value;
      const email = document.getElementById("euEmail").value;
      try {
        if (typeof apiPut === "function" && userId) {
          await apiPut(`/users/${userId}`, { name, email });
        }
        document.getElementById("headUserName").textContent = name;
        document.getElementById("breadUserName").textContent = name;
        document.getElementById("headUserEmail").textContent = email;
        document.getElementById("kvFullName").textContent = name;
        document.getElementById("kvEmail").textContent = email;
        closeEditModal();
        showToast("User profile updated successfully");
      } catch (err) {
        showToast("Error updating user: " + (err.message || err));
      }
    }

    function confirmResetPassword() {
      closeResetPasswordModal();
      showToast("Password reset link sent to sue@example.com");
    }

    async function confirmDisableUser() {
      const userId = getUserId();
      try {
        if (typeof apiPut === "function" && userId) {
          await apiPut(`/users/${userId}`, { status: "INACTIVE", is_active: false });
        }
        closeDisableModal();
        document.getElementById("headStatusBadge").className = "badge badge-inactive";
        document.getElementById("headStatusBadge").textContent = "Inactive";
        document.getElementById("sumStatus").className = "summary-val";
        document.getElementById("sumStatus").textContent = "Inactive";
        showToast("User account has been disabled");
      } catch (err) {
        showToast("Error disabling user: " + (err.message || err));
      }
    }

    function handleResendInvite() {
      showToast("Invitation email re-sent to sue@example.com");
    }

    // Toast utility
    let toastTimer;
    function showToast(msg) {
      const t = document.getElementById("toast");
      document.getElementById("toastMsg").textContent = msg;
      t.classList.add("show");
      clearTimeout(toastTimer);
      toastTimer = setTimeout(() => t.classList.remove("show"), 3500);
    }

    // Keyboard shortcuts & Mobile menu
    document.addEventListener("keydown", (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        const s = document.getElementById("globalSearchInput") || document.getElementById("globalSearch");
        if (s) s.focus();
      }
      if (e.key === "Escape") {
        closeEditModal();
        closeResetPasswordModal();
        closeDisableModal();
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
  window.closeEditModal = typeof closeEditModal !== 'undefined' ? closeEditModal : () => {};
  window.closeDisableModal = typeof closeDisableModal !== 'undefined' ? closeDisableModal : () => {};
  window.toggleMoreMenu = typeof toggleMoreMenu !== 'undefined' ? toggleMoreMenu : () => {};
  window.closeResetPasswordModal = typeof closeResetPasswordModal !== 'undefined' ? closeResetPasswordModal : () => {};
  window.confirmDisableUser = typeof confirmDisableUser !== 'undefined' ? confirmDisableUser : () => {};
  window.openResetPasswordModal = typeof openResetPasswordModal !== 'undefined' ? openResetPasswordModal : () => {};
  window.handleResendInvite = typeof handleResendInvite !== 'undefined' ? handleResendInvite : () => {};
  window.openDisableModal = typeof openDisableModal !== 'undefined' ? openDisableModal : () => {};
  window.openEditModal = typeof openEditModal !== 'undefined' ? openEditModal : () => {};
  window.confirmResetPassword = typeof confirmResetPassword !== 'undefined' ? confirmResetPassword : () => {};

  // --- Original Page Logic End ---

  async function init(params = {}) {
    console.log("[PageController] Initializing user-detail with params:", params);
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
    console.log("[PageController] Destroying user-detail");
    while (_activeCleanup.length > 0) {
      const cleanup = _activeCleanup.pop();
      try { cleanup(); } catch (e) { console.warn(e); }
    }
  }

  window.PageControllers = window.PageControllers || {};
  window.PageControllers["user-detail"] = { init, destroy };

  if (typeof module !== "undefined" && module.exports) {
    module.exports = { init, destroy };
  }
})();
