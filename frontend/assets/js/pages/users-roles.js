/**
 * Page Controller for users-roles
 * Route: #users-roles
 */

(function () {
  "use strict";

  let _activeCleanup = [];

  function registerCleanup(fn) {
    if (typeof fn === "function") _activeCleanup.push(fn);
  }

  let users = [];
  let roles = [];
  let companiesList = [];
  let selectedUserIds = new Set();
  let currentChip = "all";
  let editingUserId = null;

  async function loadData() {
    try {
      const [resUsers, resRoles, resCompanies] = await Promise.allSettled([
        apiGet('/users'),
        apiGet('/permissions/roles'),
        apiGet('/companies')
      ]);

      // 1. Process Companies
      if (resCompanies.status === "fulfilled" && Array.isArray(resCompanies.value)) {
        companiesList = resCompanies.value;
      } else {
        companiesList = [];
      }
      populateCompanyDropdowns();

      // 2. Process Users
      let rawUserList = [];
      if (resUsers.status === "fulfilled" && resUsers.value) {
        if (Array.isArray(resUsers.value)) {
          rawUserList = resUsers.value;
        } else if (Array.isArray(resUsers.value.items)) {
          rawUserList = resUsers.value.items;
        }
      }

      users = rawUserList.map(u => {
        const isSuper = !!u.is_super_admin;
        const rawStatus = (u.status || (u.is_active ? "ACTIVE" : "INACTIVE")).toUpperCase();
        let formattedStatus = "Active";
        if (rawStatus === "INACTIVE") formattedStatus = "Inactive";
        else if (rawStatus === "INVITED") formattedStatus = "Invited";
        else if (rawStatus === "LOCKED") formattedStatus = "Locked";

        const compName = isSuper ? "—" : (u.company_name || u.company || (companiesList.find(c => c.id === u.company_id)?.name) || "—");

        return {
          id: u.id,
          name: u.name,
          email: u.email,
          phone: u.phone || "—",
          scope: isSuper ? "PLATFORM" : "COMPANY",
          is_super_admin: isSuper,
          company: compName,
          company_id: u.company_id || null,
          role: isSuper ? "Super Administrator" : (u.role || "User"),
          status: formattedStatus,
          rawStatus: rawStatus,
          reviewAccess: isSuper ? "Platform" : "Queue Verification",
          accountingAccess: isSuper ? "Platform / N/A" : "Full",
          postingPermission: isSuper ? "Yes" : (u.role === "Administrator" ? "Yes" : "No"),
          lastLogin: u.last_login_at ? (typeof formatDateTime === "function" ? formatDateTime(u.last_login_at) : u.last_login_at.replace("T", " ").slice(0, 16)) : "Never",
          mfa: u.mfa_required ? "Enabled" : "Disabled"
        };
      });

      // 3. Process Roles
      if (resRoles.status === "fulfilled" && Array.isArray(resRoles.value)) {
        roles = resRoles.value.map(r => ({
          id: r.id,
          name: r.name,
          users: users.filter(u => u.role === r.name).length,
          companies: r.company_id ? (companiesList.find(c => c.id === r.company_id)?.name || `ID ${r.company_id}`) : "All / System",
          review: r.permission_keys && r.permission_keys.includes("reviews.resolve") ? "Full" : "View Only",
          rules: r.permission_keys && r.permission_keys.includes("rules.manage") ? "Full" : "No",
          coa: r.permission_keys && r.permission_keys.includes("coa.manage") ? "Full" : "View Only",
          reports: r.permission_keys && r.permission_keys.includes("reports.view") ? "Full" : "View Only",
          userManagement: r.permission_keys && r.permission_keys.includes("users.manage") ? "Yes" : "No",
          posting: r.permission_keys && r.permission_keys.includes("journals.post") ? "Authorized" : "Disabled",
          status: r.is_active ? "Active" : "Inactive",
          desc: r.description || ""
        }));
        const rolesCountEl = document.getElementById("tabRolesCount");
        if (rolesCountEl) rolesCountEl.textContent = roles.length;
      }

    } catch (e) {
      console.warn("[UsersRoles] Error loading data from API:", e);
      users = [];
      roles = [];
    }

    renderUsersTable();
    renderRolesTable();
    updateMetrics();
  }

  function populateCompanyDropdowns() {
    const compFilter = document.getElementById("companyFilter");
    const uCompany = document.getElementById("uCompany");
    const rScope = document.getElementById("rScope");

    if (compFilter) {
      const currentVal = compFilter.value;
      compFilter.innerHTML = '<option value="All">All Companies</option>';
      companiesList.forEach(c => {
        const opt = document.createElement("option");
        opt.value = c.name;
        opt.textContent = c.name;
        compFilter.appendChild(opt);
      });
      if (currentVal) compFilter.value = currentVal;
    }

    if (uCompany) {
      uCompany.innerHTML = '<option value="">Select Company</option>';
      companiesList.forEach(c => {
        const opt = document.createElement("option");
        opt.value = c.id;
        opt.textContent = `${c.name} (${c.currency || 'USD'})`;
        uCompany.appendChild(opt);
      });

      const activeCompId = typeof Auth !== "undefined" && Auth.getCompanyId ? Auth.getCompanyId() : null;
      if (activeCompId) {
        uCompany.value = activeCompId;
      }
    }

    if (rScope) {
      rScope.innerHTML = '<option value="">All Assigned Companies</option>';
      companiesList.forEach(c => {
        const opt = document.createElement("option");
        opt.value = c.id;
        opt.textContent = c.name;
        rScope.appendChild(opt);
      });
    }
  }

  function switchTab(tab) {
    const usersPane = document.getElementById("tabPaneUsers");
    const rolesPane = document.getElementById("tabPaneRoles");
    const tabUsersBtn = document.getElementById("tabUsersBtn");
    const tabRolesBtn = document.getElementById("tabRolesBtn");

    if (!usersPane || !rolesPane) return;

    if (tab === 'users') {
      usersPane.classList.add("active");
      rolesPane.classList.remove("active");
      if (tabUsersBtn) tabUsersBtn.classList.add("active");
      if (tabRolesBtn) tabRolesBtn.classList.remove("active");
    } else {
      usersPane.classList.remove("active");
      rolesPane.classList.add("active");
      if (tabUsersBtn) tabUsersBtn.classList.remove("active");
      if (tabRolesBtn) tabRolesBtn.classList.add("active");
    }
  }

  let usersPage = 1;
  let usersPageSize = 25;
  let totalFilteredUsersCount = 0;

  function renderUsersTable() {
    const tbody = document.getElementById("usersTableBody");
    const empty = document.getElementById("usersEmptyState");
    if (!tbody) return;

    const searchInput = document.getElementById("userSearchInput");
    const searchVal = searchInput ? searchInput.value.toLowerCase().trim() : "";
    const compFilter = document.getElementById("companyFilter");
    const compVal = compFilter ? compFilter.value : "All";
    const roleFilter = document.getElementById("roleFilter");
    const roleVal = roleFilter ? roleFilter.value : "All";
    const statusFilter = document.getElementById("statusFilter");
    const statusVal = statusFilter ? statusFilter.value : "All";
    const activityFilter = document.getElementById("activityFilter");
    const activityVal = activityFilter ? activityFilter.value : "All";

    const filtered = users.filter(u => {
      const matchesSearch = !searchVal ||
        u.name.toLowerCase().includes(searchVal) ||
        u.email.toLowerCase().includes(searchVal) ||
        u.role.toLowerCase().includes(searchVal);

      const matchesComp = compVal === "All" || u.company === compVal;

      const matchesRole = roleVal === "All" || u.role === roleVal || (roleVal === "Administrator" && (u.role === "Super Administrator" || u.is_super_admin));

      const matchesStatus = statusVal === "All" || u.status === statusVal;

      let matchesActivity = true;
      if (activityVal === "never") matchesActivity = u.lastLogin === "Never";

      let matchesChip = true;
      if (currentChip === "Active") matchesChip = u.status === "Active";
      else if (currentChip === "Administrator") matchesChip = (u.role === "Administrator" || u.role === "Super Administrator" || u.is_super_admin);
      else if (currentChip === "Accountant") matchesChip = u.role === "Accountant";
      else if (currentChip === "Reviewer") matchesChip = u.role === "Reviewer";
      else if (currentChip === "Read Only") matchesChip = u.role === "Read Only";
      else if (currentChip === "Invited") matchesChip = u.status === "Invited";
      else if (currentChip === "Inactive") matchesChip = (u.status === "Inactive" || u.status === "Locked");

      return matchesSearch && matchesComp && matchesRole && matchesStatus && matchesActivity && matchesChip;
    });

    totalFilteredUsersCount = filtered.length;
    const totalPages = Math.max(1, Math.ceil(totalFilteredUsersCount / usersPageSize));
    if (usersPage > totalPages) usersPage = totalPages;
    if (usersPage < 1) usersPage = 1;

    tbody.innerHTML = "";

    const prevBtn = document.getElementById("prevPageBtn");
    const nextBtn = document.getElementById("nextPageBtn");
    const currBtn = document.getElementById("currentPageBtn");
    const tableResultCount = document.getElementById("tableResultCount");
    const pagInfo = document.getElementById("paginationInfo");

    if (totalFilteredUsersCount === 0) {
      if (empty) empty.classList.add("show");
      if (tableResultCount) tableResultCount.textContent = "Showing 0 users";
      if (pagInfo) pagInfo.textContent = "Showing 0 users";
      if (prevBtn) prevBtn.disabled = true;
      if (nextBtn) nextBtn.disabled = true;
      if (currBtn) currBtn.textContent = "1";
      return;
    }

    if (empty) empty.classList.remove("show");

    const startIdx = (usersPage - 1) * usersPageSize;
    const paged = filtered.slice(startIdx, startIdx + usersPageSize);
    const from = startIdx + 1;
    const to = Math.min(startIdx + usersPageSize, totalFilteredUsersCount);

    const countText = `Showing ${from}–${to} of ${totalFilteredUsersCount} users`;
    if (tableResultCount) tableResultCount.textContent = countText;
    if (pagInfo) pagInfo.textContent = countText;

    if (prevBtn) prevBtn.disabled = usersPage <= 1;
    if (nextBtn) nextBtn.disabled = usersPage >= totalPages;
    if (currBtn) currBtn.textContent = usersPage;

    paged.forEach(u => {
      const tr = document.createElement("tr");

      let statusBadgeClass = "badge-inactive";
      if (u.status === "Active") statusBadgeClass = "badge-active";
      else if (u.status === "Invited") statusBadgeClass = "badge-invited";
      else if (u.status === "Locked") statusBadgeClass = "badge-locked";

      const postingBadge = (u.postingPermission === "Yes" || u.postingPermission === "Authorized") ?
        `<span class="badge badge-allowed"><span class="material-symbols-outlined" style="font-size:12px;">check</span>Yes</span>` :
        `<span class="badge badge-denied">No</span>`;

      const mfaBadge = u.mfa === "Enabled" ?
        `<span class="badge badge-mfa"><span class="material-symbols-outlined" style="font-size:12px;">verified_user</span>Enabled</span>` :
        `<span class="badge badge-mfa-off">Disabled</span>`;

      const isPlatform = (u.scope === "PLATFORM");
      const scopeBadge = isPlatform ?
        `<span class="badge badge-info" style="font-weight:600;">Platform</span>` :
        `<span class="badge badge-soft">Company</span>`;

      const isChecked = selectedUserIds.has(u.id);

      tr.innerHTML = `
        <td><input type="checkbox" ${isChecked ? 'checked' : ''} onchange="toggleSelectUser(${u.id}, this.checked)"></td>
        <td><span class="badge ${statusBadgeClass}">${u.status}</span></td>
        <td>
          <div class="user-cell">
            <div class="user-avatar">${u.name.substring(0, 2).toUpperCase()}</div>
            <div>
              <strong><a href="#/users/${u.id}" style="color: var(--blue); font-weight: 600;">${u.name}</a></strong>
            </div>
          </div>
        </td>
        <td>${u.email}</td>
        <td>${scopeBadge}</td>
        <td>${u.company}</td>
        <td><span class="badge ${u.role.includes('Administrator') ? 'badge-admin' : 'badge-role'}">${u.role}</span></td>
        <td>${u.reviewAccess === 'Platform' ? '<span class="badge badge-info">Platform</span>' : (u.reviewAccess === 'Yes' ? '<span class="badge badge-allowed">Yes</span>' : '<span class="badge badge-denied">No</span>')}</td>
        <td>${u.accountingAccess}</td>
        <td>${postingBadge}</td>
        <td style="color: var(--muted);">${u.lastLogin}</td>
        <td>${mfaBadge}</td>
        <td style="text-align: right;">
          <div class="row-actions" style="justify-content: flex-end;">
            <a href="#/users/${u.id}" class="action-btn" title="View details">
              <span class="material-symbols-outlined">visibility</span>View
            </a>
            <button class="action-btn" type="button" onclick="openEditUser(${u.id})" title="Edit user">
              <span class="material-symbols-outlined">edit</span>Edit
            </button>
            ${u.status === 'Locked' ? `
              <button class="action-btn" type="button" onclick="unlockUser(${u.id})" title="Unlock account" style="color: var(--green);">
                <span class="material-symbols-outlined">lock_open</span>Unlock
              </button>
            ` : ''}
            ${u.status === 'Active' ? `
              <button class="action-btn" type="button" onclick="disableUser(${u.id})" title="Deactivate user" style="color: var(--red);">
                <span class="material-symbols-outlined">block</span>
              </button>
            ` : (u.status === 'Inactive' ? `
              <button class="action-btn" type="button" onclick="unlockUser(${u.id})" title="Reactivate user" style="color: var(--green);">
                <span class="material-symbols-outlined">check_circle</span>
              </button>
            ` : '')}
          </div>
        </td>
      `;
      tbody.appendChild(tr);
    });
  }

  function renderRolesTable() {
    const tbody = document.getElementById("rolesTableBody");
    if (!tbody) return;
    tbody.innerHTML = "";

    roles.forEach(r => {
      const tr = document.createElement("tr");

      const postingBadge = r.posting.includes("Authorized") ?
        `<span class="badge badge-allowed">Authorized</span>` :
        `<span class="badge badge-denied">Disabled</span>`;

      tr.innerHTML = `
        <td>
          <strong><a href="#/roles/${r.id}" style="color: var(--blue);">${r.name}</a></strong>
          <div style="font-size: 10px; color: var(--muted); max-width: 260px;">${r.desc}</div>
        </td>
        <td><span class="badge badge-info">${r.users} users</span></td>
        <td>${r.companies}</td>
        <td>${r.review}</td>
        <td>${r.rules}</td>
        <td>${r.coa}</td>
        <td>${r.reports}</td>
        <td>${r.userManagement === 'Yes' ? '<span class="badge badge-allowed">Yes</span>' : '<span class="badge badge-denied">No</span>'}</td>
        <td>${postingBadge}</td>
        <td><span class="badge badge-active">${r.status}</span></td>
        <td style="text-align: right;">
          <div class="row-actions" style="justify-content: flex-end;">
            <a href="#/roles/${r.id}" class="action-btn">
              <span class="material-symbols-outlined">visibility</span>View
            </a>
          </div>
        </td>
      `;
      tbody.appendChild(tr);
    });
  }

  function updateMetrics() {
    const total = users.length;
    const active = users.filter(u => u.status === 'Active').length;
    const admins = users.filter(u => u.role === 'Administrator' || u.role === 'Super Administrator' || u.is_super_admin).length;
    const accountants = users.filter(u => u.role === 'Accountant').length;
    const reviewers = users.filter(u => u.role === 'Reviewer').length;
    const readOnly = users.filter(u => u.role === 'Read Only').length;
    const invited = users.filter(u => u.status === 'Invited').length;
    const inactive = users.filter(u => u.status === 'Inactive' || u.status === 'Locked').length;

    const setEl = (id, val) => {
      const el = document.getElementById(id);
      if (el) el.textContent = val;
    };

    setEl("metricTotalUsers", total);
    setEl("metricActiveUsers", active);
    setEl("metricAdmins", admins);
    setEl("metricFinance", accountants);
    setEl("metricReviewers", reviewers);
    setEl("metricInactive", inactive);
    setEl("tabUsersCount", total);

    setEl("chipAllCount", total);
    setEl("chipActiveCount", active);
    setEl("chipAdminCount", admins);
    setEl("chipAccountantCount", accountants);
    setEl("chipReviewerCount", reviewers);
    setEl("chipReadOnlyCount", readOnly);
    setEl("chipInvitedCount", invited);
    setEl("chipInactiveCount", inactive);
  }

  function handleUserSearch() {
    usersPage = 1;
    renderUsersTable();
  }

  function resetUserFilters() {
    const s = document.getElementById("userSearchInput");
    if (s) s.value = "";
    const c = document.getElementById("companyFilter");
    if (c) c.value = "All";
    const r = document.getElementById("roleFilter");
    if (r) r.value = "All";
    const st = document.getElementById("statusFilter");
    if (st) st.value = "All";
    const a = document.getElementById("activityFilter");
    if (a) a.value = "All";
    currentChip = "all";
    document.querySelectorAll(".chip").forEach(el => el.classList.remove("active"));
    const allChip = document.querySelector('[data-chip="all"]');
    if (allChip) allChip.classList.add("active");
    usersPage = 1;
    renderUsersTable();
  }

  function filterByChip(chip) {
    currentChip = chip;
    document.querySelectorAll(".chip").forEach(c => c.classList.remove("active"));
    const btn = document.querySelector(`[data-chip="${chip}"]`);
    if (btn) btn.classList.add("active");
    usersPage = 1;
    renderUsersTable();
  }

  function toggleSelectAll(masterCb) {
    if (masterCb && masterCb.checked) {
      users.forEach(u => selectedUserIds.add(u.id));
    } else {
      selectedUserIds.clear();
    }
    renderUsersTable();
    updateBulkBar();
  }

  function toggleSelectUser(id, checked) {
    if (checked) selectedUserIds.add(id);
    else selectedUserIds.delete(id);
    updateBulkBar();
  }

  function updateBulkBar() {
    const bar = document.getElementById("bulkBar");
    const countEl = document.getElementById("selectedCount");
    if (!bar) return;
    const count = selectedUserIds.size;
    if (countEl) countEl.textContent = count;
    if (count > 0) {
      bar.classList.add("show");
    } else {
      bar.classList.remove("show");
    }
  }

  async function bulkAction(type) {
    if (selectedUserIds.size === 0) return;
    const ids = Array.from(selectedUserIds);

    if (type === 'export') {
      exportUsersToCsv(users.filter(u => selectedUserIds.has(u.id)));
      showToast(`Exported ${ids.length} selected users`);
    } else if (type === 'activate') {
      try {
        await Promise.all(ids.map(id => apiPut(`/users/${id}`, { status: "ACTIVE", is_active: true })));
        showToast(`Activated ${ids.length} users`);
        selectedUserIds.clear();
        updateBulkBar();
        await loadData();
      } catch (err) {
        showToast("Error updating users: " + (err.message || err));
      }
    } else if (type === 'disable') {
      if (confirm(`Disable ${ids.length} selected users?`)) {
        try {
          await Promise.all(ids.map(id => apiPut(`/users/${id}`, { status: "INACTIVE", is_active: false })));
          showToast(`Disabled ${ids.length} users`);
          selectedUserIds.clear();
          updateBulkBar();
          await loadData();
        } catch (err) {
          showToast("Error disabling users: " + (err.message || err));
        }
      }
    }
  }

  function openAddUserModal() {
    if (companiesList.length === 0) {
      alert("Please create at least one company before adding company users. Platform Super Administrator is provisioned during bootstrap.");
      return;
    }
    editingUserId = null;
    const title = document.getElementById("userModalTitle");
    if (title) title.textContent = "Add New Company User";
    const form = document.getElementById("addUserForm");
    if (form) form.reset();

    const pwdReq = document.getElementById("uPasswordRequired");
    if (pwdReq) pwdReq.style.display = "inline";

    const pwdInp = document.getElementById("uPassword");
    if (pwdInp) pwdInp.required = true;

    populateCompanyDropdowns();
    applyRolePermissions("Administrator");
    const modal = document.getElementById("addUserModal");
    if (modal) modal.classList.add("show");
  }

  function closeAddUserModal() {
    const modal = document.getElementById("addUserModal");
    if (modal) modal.classList.remove("show");
  }

  function openEditUser(id) {
    const u = users.find(x => x.id === id);
    if (!u) return;
    editingUserId = id;

    const title = document.getElementById("userModalTitle");
    if (title) title.textContent = `Edit User: ${u.name}`;

    const setVal = (fid, val) => {
      const el = document.getElementById(fid);
      if (el) el.value = val || "";
    };

    setVal("uFullName", u.name);
    setVal("uEmail", u.email);
    setVal("uPhone", u.phone === "—" ? "" : u.phone);

    const compEl = document.getElementById("uCompany");
    if (compEl && u.company_id) compEl.value = u.company_id;

    setVal("uRole", u.role === "Super Administrator" ? "Administrator" : u.role);
    setVal("uStatus", u.status);

    const pwdReq = document.getElementById("uPasswordRequired");
    if (pwdReq) pwdReq.style.display = "none";
    const pwdInp = document.getElementById("uPassword");
    if (pwdInp) {
      pwdInp.value = "";
      pwdInp.required = false;
    }

    applyRolePermissions(u.role);
    const modal = document.getElementById("addUserModal");
    if (modal) modal.classList.add("show");
  }

  function applyRolePermissions(role) {
    const postCb = document.getElementById("pPostJournals");
    const setCb = (id, val) => {
      const el = document.getElementById(id);
      if (el) el.checked = val;
    };

    if (role === "Administrator") {
      setCb("pBankAccounts", true);
      setCb("pUploadStatements", true);
      setCb("pReviewTx", true);
      setCb("pManageRules", true);
      setCb("pManageContacts", true);
      setCb("pManageCOA", true);
      setCb("pViewReports", true);
      setCb("pExportData", true);
      setCb("pManageUsers", true);
    } else if (role === "Operations Lead") {
      setCb("pBankAccounts", false);
      setCb("pUploadStatements", true);
      setCb("pReviewTx", true);
      setCb("pManageRules", true);
      setCb("pManageContacts", true);
      setCb("pManageCOA", false);
      setCb("pViewReports", true);
      setCb("pExportData", true);
      setCb("pManageUsers", false);
      if (postCb) postCb.checked = false;
    } else if (role === "Accountant") {
      setCb("pBankAccounts", true);
      setCb("pUploadStatements", true);
      setCb("pReviewTx", true);
      setCb("pManageRules", false);
      setCb("pManageContacts", true);
      setCb("pManageCOA", true);
      setCb("pViewReports", true);
      setCb("pExportData", true);
      setCb("pManageUsers", false);
      if (postCb) postCb.checked = false;
    } else if (role === "Reviewer") {
      setCb("pBankAccounts", false);
      setCb("pUploadStatements", false);
      setCb("pReviewTx", true);
      setCb("pManageRules", false);
      setCb("pManageContacts", false);
      setCb("pManageCOA", false);
      setCb("pViewReports", false);
      setCb("pExportData", false);
      setCb("pManageUsers", false);
      if (postCb) postCb.checked = false;
    } else if (role === "Read Only") {
      document.querySelectorAll("#addUserModal input[type='checkbox']").forEach(cb => {
        if (cb.id !== 'uMfa') cb.checked = false;
      });
    }
  }

  async function handleSaveUser(e) {
    if (e && e.preventDefault) e.preventDefault();

    const name = document.getElementById("uFullName")?.value.trim();
    const email = document.getElementById("uEmail")?.value.trim();
    const phone = document.getElementById("uPhone")?.value.trim();
    const companyVal = document.getElementById("uCompany")?.value;
    const role = document.getElementById("uRole")?.value;
    const statusVal = document.getElementById("uStatus")?.value || "Active";
    const password = document.getElementById("uPassword")?.value.trim();

    if (!name || !email) {
      alert("Name and email are required.");
      return;
    }

    const company_id = companyVal ? parseInt(companyVal, 10) : undefined;
    const upperStatus = statusVal.toUpperCase();

    try {
      if (editingUserId) {
        const payload = {
          name,
          email,
          phone: phone || undefined,
          role,
          status: upperStatus,
          is_active: upperStatus === "ACTIVE"
        };
        if (password && password.length >= 6) {
          payload.password = password;
        }
        await apiPut(`/users/${editingUserId}`, payload);
        showToast(`Updated user: ${name}`);
      } else {
        if (!password || password.length < 6) {
          alert("A temporary password of at least 6 characters is required.");
          return;
        }
        const payload = {
          name,
          email,
          phone: phone || undefined,
          role,
          company_id,
          password,
          status: upperStatus
        };
        await apiPost("/users", payload);
        showToast(`Created user: ${name}`);
      }

      closeAddUserModal();
      await loadData();
    } catch (err) {
      console.error("[UsersRoles] Save user failed:", err);
      alert("Failed to save user: " + (err.message || err));
    }
  }

  async function disableUser(id) {
    const u = users.find(x => x.id === id);
    if (!u) return;
    if (!confirm(`Deactivate user account for ${u.name}?`)) return;

    try {
      await apiPut(`/users/${id}`, { status: "INACTIVE", is_active: false });
      showToast(`Account deactivated for ${u.name}`);
      await loadData();
    } catch (err) {
      alert("Error deactivating user: " + (err.message || err));
    }
  }

  async function unlockUser(id) {
    const u = users.find(x => x.id === id);
    if (!u) return;

    try {
      await apiPut(`/users/${id}`, { status: "ACTIVE", is_active: true });
      showToast(`Account activated for ${u.name}`);
      await loadData();
    } catch (err) {
      alert("Error activating user: " + (err.message || err));
    }
  }

  // Create Role
  function openCreateRoleModal() {
    const modal = document.getElementById("createRoleModal");
    const form = document.getElementById("createRoleForm");
    if (form) form.reset();
    populateCompanyDropdowns();
    if (modal) modal.classList.add("show");
  }

  function closeCreateRoleModal() {
    const modal = document.getElementById("createRoleModal");
    if (modal) modal.classList.remove("show");
  }

  async function handleSaveRole(e) {
    if (e && e.preventDefault) e.preventDefault();

    const name = document.getElementById("rName")?.value.trim();
    const desc = document.getElementById("rDesc")?.value.trim();
    const scopeVal = document.getElementById("rScope")?.value;
    const company_id = scopeVal ? parseInt(scopeVal, 10) : undefined;

    if (!name) {
      alert("Role name is required.");
      return;
    }

    const permMapping = [
      { id: "rp_bank_view", key: "bank_accounts.view" },
      { id: "rp_bank_manage", key: "bank_accounts.create" },
      { id: "rp_stmt_upload", key: "statements.upload" },
      { id: "rp_stmt_view", key: "statements.view" },
      { id: "rp_tx_view", key: "transactions.view" },
      { id: "rp_tx_review", key: "transactions.classify" },
      { id: "rp_tx_confirm", key: "transactions.confirm_classification" },
      { id: "rp_tx_split", key: "transactions.override_classification" },
      { id: "rp_tx_export", key: "transactions.export" },
      { id: "rp_ai_queue", key: "reviews.view" },
      { id: "rp_ai_resolve", key: "reviews.resolve" },
      { id: "rp_ai_rules", key: "rules.view" },
      { id: "rp_ai_contacts", key: "contacts.view" },
      { id: "rp_coa_view", key: "coa.view" },
      { id: "rp_coa_manage", key: "coa.create" },
      { id: "rp_coa_map", key: "coa.map" },
      { id: "rp_rep_view", key: "dashboard.view" },
      { id: "rp_rep_export", key: "dashboard.export" },
      { id: "rp_audit_view", key: "audit.view" },
      { id: "rp_comp_view", key: "companies.view" },
      { id: "rp_comp_manage", key: "companies.create" },
      { id: "rp_user_manage", key: "users.view" },
      { id: "rp_jrn_draft", key: "journals.create_draft" },
      { id: "rp_jrn_review", key: "journals.view" },
      { id: "rp_jrn_post", key: "journals.post" },
      { id: "rp_jrn_void", key: "journals.void" }
    ];

    const permission_keys = [];
    permMapping.forEach(m => {
      const el = document.getElementById(m.id);
      if (el && el.checked) {
        permission_keys.push(m.key);
      }
    });

    try {
      await apiPost("/permissions/roles", {
        name,
        description: desc || undefined,
        company_id,
        permission_keys
      });
      showToast(`Created role: ${name}`);
      closeCreateRoleModal();
      await loadData();
    } catch (err) {
      alert("Error creating role: " + (err.message || err));
    }
  }

  function exportUsersToCsv(list) {
    const dataList = list || users;
    let csv = "ID,Name,Email,Company,Role,Status,PostingPermission,LastLogin,MFA\n";
    dataList.forEach(u => {
      csv += `"${u.id}","${u.name}","${u.email}","${u.company}","${u.role}","${u.status}","${u.postingPermission}","${u.lastLogin}","${u.mfa}"\n`;
    });
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const link = document.createElement("a");
    link.href = URL.createObjectURL(blob);
    link.download = `users_directory_${new Date().toISOString().slice(0, 10)}.csv`;
    link.click();
  }

  let toastTimeout;
  function showToast(msg) {
    const toast = document.getElementById("toast");
    const toastMsg = document.getElementById("toastMsg");
    if (!toast || !toastMsg) return;
    toastMsg.textContent = msg;
    toast.classList.add("show");
    clearTimeout(toastTimeout);
    toastTimeout = setTimeout(() => {
      toast.classList.remove("show");
    }, 3500);
  }

  function setupKeyboardShortcuts() {
    const handler = (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        const inp = document.getElementById("userSearchInput");
        if (inp) inp.focus();
      }
      if (e.key === "Escape") {
        closeAddUserModal();
        closeCreateRoleModal();
      }
    };
    document.addEventListener("keydown", handler);
    registerCleanup(() => document.removeEventListener("keydown", handler));
  }

  // Bind globals for inline onclick
  window.openAddUserModal = openAddUserModal;
  window.closeAddUserModal = closeAddUserModal;
  window.openEditUser = openEditUser;
  window.disableUser = disableUser;
  window.disableUserDemo = disableUser; // alias for backwards compatibility
  window.unlockUser = unlockUser;
  window.openCreateRoleModal = openCreateRoleModal;
  window.closeCreateRoleModal = closeCreateRoleModal;
  window.handleSaveUser = handleSaveUser;
  window.handleSaveRole = handleSaveRole;
  window.bulkAction = bulkAction;
  window.filterByChip = filterByChip;
  window.resetUserFilters = resetUserFilters;
  window.switchTab = switchTab;
  window.toggleSelectAll = toggleSelectAll;
  window.toggleSelectUser = toggleSelectUser;
  window.handleUserSearch = handleUserSearch;
  window.applyRolePermissions = applyRolePermissions;

  async function init(params = {}) {
    console.log("[PageController] Initializing users-roles");

    // Wire Add User button
    const openAddUserBtn = document.getElementById("openAddUserBtn");
    if (openAddUserBtn) {
      const clickHandler = () => openAddUserModal();
      openAddUserBtn.addEventListener("click", clickHandler);
      registerCleanup(() => openAddUserBtn.removeEventListener("click", clickHandler));
    }

    // Wire Export Users button
    const exportUsersBtn = document.getElementById("exportUsersBtn");
    if (exportUsersBtn) {
      const exportHandler = () => {
        exportUsersToCsv();
        showToast("User directory exported to CSV");
      };
      exportUsersBtn.addEventListener("click", exportHandler);
      registerCleanup(() => exportUsersBtn.removeEventListener("click", exportHandler));
    }

    // Wire Create Role button
    const openCreateRoleBtn = document.getElementById("openCreateRoleBtn");
    if (openCreateRoleBtn) {
      const roleHandler = () => openCreateRoleModal();
      openCreateRoleBtn.addEventListener("click", roleHandler);
      registerCleanup(() => openCreateRoleBtn.removeEventListener("click", roleHandler));
    }

    // Pagination controls
    const prevBtn = document.getElementById("prevPageBtn");
    if (prevBtn) {
      const prevHandler = () => {
        if (usersPage > 1) {
          usersPage--;
          renderUsersTable();
        }
      };
      prevBtn.addEventListener("click", prevHandler);
      registerCleanup(() => prevBtn.removeEventListener("click", prevHandler));
    }

    const nextBtn = document.getElementById("nextPageBtn");
    if (nextBtn) {
      const nextHandler = () => {
        const totalPages = Math.max(1, Math.ceil(totalFilteredUsersCount / usersPageSize));
        if (usersPage < totalPages) {
          usersPage++;
          renderUsersTable();
        }
      };
      nextBtn.addEventListener("click", nextHandler);
      registerCleanup(() => nextBtn.removeEventListener("click", nextHandler));
    }

    const perPageSelect = document.getElementById("perPageSelect");
    if (perPageSelect) {
      const perPageHandler = (e) => {
        usersPageSize = parseInt(e.target.value, 10) || 25;
        usersPage = 1;
        renderUsersTable();
      };
      perPageSelect.addEventListener("change", perPageHandler);
      registerCleanup(() => perPageSelect.removeEventListener("change", perPageHandler));
    }

    setupKeyboardShortcuts();
    await loadData();
  }

  function destroy() {
    console.log("[PageController] Destroying users-roles");
    while (_activeCleanup.length > 0) {
      const cleanup = _activeCleanup.pop();
      try { cleanup(); } catch (e) { console.warn(e); }
    }
  }

  window.PageControllers = window.PageControllers || {};
  window.PageControllers["users-roles"] = { init, destroy };

  if (typeof module !== "undefined" && module.exports) {
    module.exports = { init, destroy };
  }
})();
