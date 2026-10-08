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

  // --- Original Page Logic Start ---
// Live Users Database from API
    let initialUsers = [];

    // Defined Roles Matrix
    let initialRoles = [
      {
        id: 1,
        name: "Administrator",
        users: 0,
        companies: "—",
        review: "Full",
        rules: "Full",
        coa: "Full",
        reports: "Full",
        userManagement: "Yes",
        posting: "Configured (Yes)",
        status: "Active",
        desc: "Manage companies, users, bank accounts, statements, reviews, rules, and system configuration. Posting permission managed separately."
      },
      {
        id: 2,
        name: "Operations Lead",
        users: 0,
        companies: "—",
        review: "Full",
        rules: "Full",
        coa: "View Only",
        reports: "Full",
        userManagement: "No",
        posting: "No",
        status: "Active",
        desc: "Upload statements, view transactions, review classifications, manage rules and contacts, view COA and audit logs."
      },
      {
        id: 3,
        name: "Accountant",
        users: 0,
        companies: "—",
        review: "Full",
        rules: "View Only",
        coa: "Full Mappings",
        reports: "Full",
        userManagement: "No",
        posting: "Assigned Separately",
        status: "Active",
        desc: "View bank accounts, review transactions, manage COA mappings, view reports and audit logs."
      },
      {
        id: 4,
        name: "Reviewer",
        users: 0,
        companies: "—",
        review: "Queue Verification",
        rules: "No",
        coa: "View Only",
        reports: "View Only",
        userManagement: "No",
        posting: "No",
        status: "Active",
        desc: "View transactions, review queue, confirm classifications, view counterparties and COA. Cannot modify system rules or settings."
      },
      {
        id: 5,
        name: "Read Only",
        users: 0,
        companies: "—",
        review: "View Only",
        rules: "View Only",
        coa: "View Only",
        reports: "View Only",
        userManagement: "No",
        posting: "No",
        status: "Active",
        desc: "Auditor read-only inspection access without data mutation, rule changes, or journal export privileges."
      }
    ];

    let users = [...initialUsers];
    let selectedUserIds = new Set();
    let currentChip = "all";

    async function loadData() {
      try {
        if (typeof apiGet === "function") {
          const [resUsers, resRoles] = await Promise.allSettled([
            apiGet('/users'),
            apiGet('/permissions/roles')
          ]);

          let rawUserList = [];
          if (resUsers.status === "fulfilled" && resUsers.value) {
            if (Array.isArray(resUsers.value)) {
              rawUserList = resUsers.value;
            } else if (Array.isArray(resUsers.value.items)) {
              rawUserList = resUsers.value.items;
            }
          }

          if (rawUserList.length > 0) {
            users = rawUserList.map(u => {
              const isSuper = !!u.is_super_admin;
              const formattedStatus = u.status ? (u.status.charAt(0).toUpperCase() + u.status.slice(1).toLowerCase()) : (u.is_active ? "Active" : "Inactive");
              return {
                id: u.id,
                name: u.name,
                email: u.email,
                phone: u.phone || "—",
                scope: u.scope || (isSuper ? "PLATFORM" : "COMPANY"),
                is_super_admin: isSuper,
                company: isSuper ? "—" : (u.company || u.company_name || "—"),
                role: isSuper ? "Super Administrator" : (u.role || "User"),
                status: formattedStatus,
                reviewAccess: isSuper ? "Platform" : "Queue Verification",
                accountingAccess: isSuper ? "Platform / N/A" : "Full",
                postingPermission: isSuper ? "Yes" : (u.role === "Administrator" ? "Yes" : "No"),
                lastLogin: u.last_login_at ? u.last_login_at.replace("T", " ").slice(0, 16) : "Never",
                mfa: u.mfa_required ? "Enabled" : "Disabled",
                reviews: 0,
                classificationChanges: 0
              };
            });
          } else {
            users = [];
          }

          if (resRoles.status === "fulfilled" && Array.isArray(resRoles.value)) {
            initialRoles = resRoles.value.map(r => ({
              id: r.id,
              name: r.name,
              users: users.filter(u => u.role === r.name).length,
              companies: "—",
              review: "Full",
              rules: "Full",
              coa: "Full",
              reports: "Full",
              userManagement: r.is_system_role ? "Yes" : "No",
              posting: r.name === "Administrator" ? "Authorized" : "Disabled",
              status: "Active",
              desc: r.description || ""
            }));
            const rolesCountEl = document.getElementById("tabRolesCount");
            if (rolesCountEl) rolesCountEl.textContent = initialRoles.length;
          }
        }
      } catch (e) {
        console.warn("Unable to load users & roles from API", e);
        users = [];
      }
      renderUsersTable();
      renderRolesTable();
      updateMetrics();
    }

    // Initialize UI
    document.addEventListener("DOMContentLoaded", function() {
      loadData();
      setupKeyboardShortcuts();
      setupMobileMenu();
    });

    // Tab switching
    function switchTab(tab) {
      const usersPane = document.getElementById("tabPaneUsers");
      const rolesPane = document.getElementById("tabPaneRoles");
      const tabUsersBtn = document.getElementById("tabUsersBtn");
      const tabRolesBtn = document.getElementById("tabRolesBtn");

      if (tab === 'users') {
        usersPane.classList.add("active");
        rolesPane.classList.remove("active");
        tabUsersBtn.classList.add("active");
        tabRolesBtn.classList.remove("active");
      } else {
        usersPane.classList.remove("active");
        rolesPane.classList.add("active");
        tabUsersBtn.classList.remove("active");
        tabRolesBtn.classList.add("active");
      }
    }

    // Render Users Table
    function renderUsersTable() {
      const tbody = document.getElementById("usersTableBody");
      const empty = document.getElementById("usersEmptyState");
      const searchVal = document.getElementById("userSearchInput").value.toLowerCase();
      const compVal = document.getElementById("companyFilter").value;
      const roleVal = document.getElementById("roleFilter").value;
      const statusVal = document.getElementById("statusFilter").value;
      const activityVal = document.getElementById("activityFilter").value;

      const filtered = users.filter(u => {
        // Search
        const matchesSearch = !searchVal || 
          u.name.toLowerCase().includes(searchVal) ||
          u.email.toLowerCase().includes(searchVal) ||
          u.role.toLowerCase().includes(searchVal);

        // Company
        const matchesComp = compVal === "All" || u.company === compVal;

        // Role
        const matchesRole = roleVal === "All" || u.role === roleVal || (roleVal === "Administrator" && (u.role === "Super Administrator" || u.is_super_admin));

        // Status
        const matchesStatus = statusVal === "All" || u.status === statusVal;

        // Activity filter
        let matchesActivity = true;
        if (activityVal === "today") matchesActivity = u.lastLogin.includes("05 Oct 2026");
        else if (activityVal === "never") matchesActivity = u.lastLogin === "Never";

        // Chip filter
        let matchesChip = true;
        if (currentChip === "Active") matchesChip = u.status === "Active";
        else if (currentChip === "Administrator") matchesChip = (u.role === "Administrator" || u.role === "Super Administrator" || u.is_super_admin);
        else if (currentChip === "Accountant") matchesChip = u.role === "Accountant";
        else if (currentChip === "Reviewer") matchesChip = u.role === "Reviewer";
        else if (currentChip === "Read Only") matchesChip = u.role === "Read Only";
        else if (currentChip === "Invited") matchesChip = u.status === "Invited";
        else if (currentChip === "Inactive") matchesChip = (u.status === "Inactive" || u.status === "Locked");
        else if (currentChip === "recent") matchesChip = u.lastLogin.includes("05 Oct");

        return matchesSearch && matchesComp && matchesRole && matchesStatus && matchesActivity && matchesChip;
      });

      tbody.innerHTML = "";

      if (filtered.length === 0) {
        empty.classList.add("show");
      } else {
        empty.classList.remove("show");
      }

      const countText = `Showing ${filtered.length} of ${users.length} users`;
      const tableResultCount = document.getElementById("tableResultCount");
      if (tableResultCount) tableResultCount.textContent = countText;
      const pagCount = document.getElementById("pagCount");
      if (pagCount) pagCount.textContent = filtered.length;
      const pagInfo = document.getElementById("paginationInfo");
      if (pagInfo) pagInfo.textContent = countText;

      filtered.forEach(u => {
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
          (u.mfa === "Pending" ? `<span class="badge badge-invited">Pending</span>` : `<span class="badge badge-mfa-off">Disabled</span>`);

        const isPlatform = (u.scope === "PLATFORM" || u.scope === "Platform");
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
              ` : `
                <button class="action-btn" type="button" onclick="resetPasswordDemo('${u.email}')" title="Reset password">
                  <span class="material-symbols-outlined">lock_reset</span>
                </button>
              `}
              ${u.status === 'Invited' ? `
                <button class="action-btn" type="button" onclick="resendInviteDemo('${u.email}')" title="Resend invitation" style="color: var(--blue);">
                  <span class="material-symbols-outlined">send</span>
                </button>
              ` : ''}
              ${u.status === 'Active' ? `
                <button class="action-btn" type="button" onclick="disableUserDemo(${u.id})" title="Disable user" style="color: var(--red);">
                  <span class="material-symbols-outlined">block</span>
                </button>
              ` : ''}
            </div>
          </td>
        `;
        tbody.appendChild(tr);
      });
    }

    // Render Roles Table
    function renderRolesTable() {
      const tbody = document.getElementById("rolesTableBody");
      tbody.innerHTML = "";

      initialRoles.forEach(r => {
        const tr = document.createElement("tr");

        const postingBadge = r.posting.includes("Yes") ? 
          `<span class="badge badge-allowed">Authorized</span>` : 
          (r.posting.includes("Separately") ? `<span class="badge badge-invited">Separate Assignment</span>` : `<span class="badge badge-denied">Disabled</span>`);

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
              <button class="action-btn" type="button" onclick="editRoleModal(${r.id})">
                <span class="material-symbols-outlined">edit</span>Edit
              </button>
              <button class="action-btn" type="button" onclick="duplicateRoleDemo('${r.name}')" title="Duplicate Role">
                <span class="material-symbols-outlined">content_copy</span>
              </button>
            </div>
          </td>
        `;
        tbody.appendChild(tr);
      });
    }

    // Update KPI numbers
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

      // Filter chips counts
      setEl("chipAllCount", `(${total})`);
      setEl("chipActiveCount", `(${active})`);
      setEl("chipAdminCount", `(${admins})`);
      setEl("chipAccountantCount", `(${accountants})`);
      setEl("chipReviewerCount", `(${reviewers})`);
      setEl("chipReadOnlyCount", `(${readOnly})`);
      setEl("chipInvitedCount", `(${invited})`);
      setEl("chipInactiveCount", `(${inactive})`);
    }

    // Filtering logic
    function handleUserSearch() {
      renderUsersTable();
    }

    function resetUserFilters() {
      document.getElementById("userSearchInput").value = "";
      document.getElementById("companyFilter").value = "All";
      document.getElementById("roleFilter").value = "All";
      document.getElementById("statusFilter").value = "All";
      document.getElementById("activityFilter").value = "All";
      currentChip = "all";
      document.querySelectorAll(".chip").forEach(c => c.classList.remove("active"));
      document.querySelector('[data-chip="all"]').classList.add("active");
      renderUsersTable();
    }

    function filterByChip(chip) {
      currentChip = chip;
      document.querySelectorAll(".chip").forEach(c => c.classList.remove("active"));
      const btn = document.querySelector(`[data-chip="${chip}"]`);
      if (btn) btn.classList.add("active");
      renderUsersTable();
    }

    // Bulk selection
    function toggleSelectAll(masterCb) {
      if (masterCb.checked) {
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
      const count = selectedUserIds.size;
      document.getElementById("selectedCount").textContent = count;
      if (count > 0) {
        bar.classList.add("show");
      } else {
        bar.classList.remove("show");
      }
    }

    function bulkAction(type) {
      if (selectedUserIds.size === 0) return;
      if (type === 'export') {
        showToast(`Exported ${selectedUserIds.size} users to CSV`);
      } else if (type === 'resend') {
        showToast(`Re-sent invitation emails to ${selectedUserIds.size} users`);
      } else if (type === 'activate') {
        users.forEach(u => { if (selectedUserIds.has(u.id)) u.status = 'Active'; });
        renderUsersTable();
        updateMetrics();
        showToast(`Activated ${selectedUserIds.size} selected users`);
      } else if (type === 'disable') {
        users.forEach(u => { if (selectedUserIds.has(u.id)) u.status = 'Inactive'; });
        renderUsersTable();
        updateMetrics();
        showToast(`Disabled ${selectedUserIds.size} selected users`);
      }
      selectedUserIds.clear();
      updateBulkBar();
    }

    // Add / Edit User Modal
    let editingUserId = null;

    document.getElementById("openAddUserBtn").addEventListener("click", async () => {
      // Check if companies exist
      try {
        const companies = (typeof apiGet === "function") ? await apiGet("/companies") : [];
        if (!companies || companies.length === 0) {
          alert("Create a company before adding company users. System/Super Administrators are platform users provisioned via bootstrap.");
          return;
        }
      } catch (_) {}

      editingUserId = null;
      document.getElementById("userModalTitle").textContent = "Add New Company User";
      document.getElementById("addUserForm").reset();
      applyRolePermissions("Administrator");
      document.getElementById("addUserModal").classList.add("show");
    });

    function closeAddUserModal() {
      document.getElementById("addUserModal").classList.remove("show");
    }

    function openEditUser(id) {
      const u = users.find(x => x.id === id);
      if (!u) return;
      editingUserId = id;
      document.getElementById("userModalTitle").textContent = `Edit User: ${u.name}`;
      document.getElementById("uFullName").value = u.name;
      document.getElementById("uEmail").value = u.email;
      document.getElementById("uPhone").value = u.phone || "";
      document.getElementById("uCompany").value = u.company;
      document.getElementById("uRole").value = u.role;
      document.getElementById("uStatus").value = u.status;
      document.getElementById("uMfa").checked = u.mfa === "Enabled";
      document.getElementById("pPostJournals").checked = u.postingPermission === "Yes";
      applyRolePermissions(u.role);
      document.getElementById("addUserModal").classList.add("show");
    }

    function applyRolePermissions(role) {
      const postCb = document.getElementById("pPostJournals");
      if (role === "Administrator") {
        document.getElementById("pBankAccounts").checked = true;
        document.getElementById("pUploadStatements").checked = true;
        document.getElementById("pReviewTx").checked = true;
        document.getElementById("pManageRules").checked = true;
        document.getElementById("pManageContacts").checked = true;
        document.getElementById("pManageCOA").checked = true;
        document.getElementById("pViewReports").checked = true;
        document.getElementById("pExportData").checked = true;
        document.getElementById("pManageUsers").checked = true;
        // Keep posting separate!
      } else if (role === "Operations Lead") {
        document.getElementById("pBankAccounts").checked = false;
        document.getElementById("pUploadStatements").checked = true;
        document.getElementById("pReviewTx").checked = true;
        document.getElementById("pManageRules").checked = true;
        document.getElementById("pManageContacts").checked = true;
        document.getElementById("pManageCOA").checked = false;
        document.getElementById("pViewReports").checked = true;
        document.getElementById("pExportData").checked = true;
        document.getElementById("pManageUsers").checked = false;
        postCb.checked = false;
      } else if (role === "Accountant") {
        document.getElementById("pBankAccounts").checked = true;
        document.getElementById("pUploadStatements").checked = true;
        document.getElementById("pReviewTx").checked = true;
        document.getElementById("pManageRules").checked = false;
        document.getElementById("pManageContacts").checked = true;
        document.getElementById("pManageCOA").checked = true;
        document.getElementById("pViewReports").checked = true;
        document.getElementById("pExportData").checked = true;
        document.getElementById("pManageUsers").checked = false;
        postCb.checked = false;
      } else if (role === "Reviewer") {
        document.getElementById("pBankAccounts").checked = false;
        document.getElementById("pUploadStatements").checked = false;
        document.getElementById("pReviewTx").checked = true;
        document.getElementById("pManageRules").checked = false;
        document.getElementById("pManageContacts").checked = false;
        document.getElementById("pManageCOA").checked = false;
        document.getElementById("pViewReports").checked = false;
        document.getElementById("pExportData").checked = false;
        document.getElementById("pManageUsers").checked = false;
        postCb.checked = false;
      } else if (role === "Read Only") {
        document.querySelectorAll("#addUserModal input[type='checkbox']").forEach(cb => {
          if (cb.id !== 'uMfa') cb.checked = false;
        });
      }
    }

    function handleSaveUser(e) {
      e.preventDefault();
      const name = document.getElementById("uFullName").value.trim();
      const email = document.getElementById("uEmail").value.trim();
      const phone = document.getElementById("uPhone").value.trim();
      const company = document.getElementById("uCompany").value;
      const role = document.getElementById("uRole").value;
      const status = document.getElementById("uStatus").value;
      const mfa = document.getElementById("uMfa").checked ? "Enabled" : "Disabled";
      const posting = document.getElementById("pPostJournals").checked ? "Yes" : "No";

      if (editingUserId) {
        const u = users.find(x => x.id === editingUserId);
        if (u) {
          u.name = name;
          u.email = email;
          u.phone = phone;
          u.company = company;
          u.role = role;
          u.status = status;
          u.mfa = mfa;
          u.postingPermission = posting;
          showToast(`Updated user: ${name}`);
        }
      } else {
        const newUser = {
          id: Date.now(),
          name,
          email,
          phone,
          company,
          role,
          status,
          reviewAccess: "Yes",
          accountingAccess: "Limited",
          postingPermission: posting,
          lastLogin: "Never",
          mfa,
          reviews: 0,
          classificationChanges: 0
        };
        users.unshift(newUser);
        showToast(`Created user: ${name}`);
      }

      closeAddUserModal();
      renderUsersTable();
      updateMetrics();
    }

    function sendDemoInvitation() {
      const email = document.getElementById("uEmail").value.trim() || "user@example.com";
      showToast(`Invitation sent successfully to ${email}`);
    }

    // Single User Actions
    function resetPasswordDemo(email) {
      showToast(`Password reset link dispatched to ${email}`);
    }

    function resendInviteDemo(email) {
      showToast(`Invitation re-sent successfully to ${email}`);
    }

    function disableUserDemo(id) {
      const u = users.find(x => x.id === id);
      if (u) {
        if (confirm(`Disable user account for ${u.name}? They will not be able to log in until reactivated.`)) {
          u.status = "Inactive";
          renderUsersTable();
          updateMetrics();
          showToast(`Account disabled for ${u.name}`);
        }
      }
    }

    function unlockUser(id) {
      const u = users.find(x => x.id === id);
      if (u) {
        u.status = "Active";
        renderUsersTable();
        updateMetrics();
        showToast(`Account unlocked for ${u.name}`);
      }
    }

    // Role Modal
    document.getElementById("openCreateRoleBtn").addEventListener("click", openCreateRoleModal);

    async function openCreateRoleModal() {
      try {
        const companies = (typeof apiGet === "function") ? await apiGet("/companies") : [];
        if (!companies || companies.length === 0) {
          alert("Platform system roles (Administrator, Operations Lead, Accountant, Reviewer, Read Only) are already active. Creating custom company roles requires a company to be created first.");
          return;
        }
      } catch (_) {}

      document.getElementById("roleModalTitle").textContent = "Create Security Role";
      document.getElementById("createRoleForm").reset();
      document.getElementById("createRoleModal").classList.add("show");
    }

    function closeCreateRoleModal() {
      document.getElementById("createRoleModal").classList.remove("show");
    }

    function editRoleModal(id) {
      const r = initialRoles.find(x => x.id === id);
      if (!r) return;
      document.getElementById("roleModalTitle").textContent = `Edit Role: ${r.name}`;
      document.getElementById("rName").value = r.name;
      document.getElementById("rDesc").value = r.desc;
      document.getElementById("createRoleModal").classList.add("show");
    }

    function duplicateRoleDemo(name) {
      document.getElementById("roleModalTitle").textContent = `Duplicate Role: Copy of ${name}`;
      document.getElementById("rName").value = `Copy of ${name}`;
      document.getElementById("rDesc").value = `Custom role derived from ${name} baseline.`;
      document.getElementById("createRoleModal").classList.add("show");
    }

    function handleSaveRole(e) {
      e.preventDefault();
      const name = document.getElementById("rName").value.trim();
      closeCreateRoleModal();
      showToast(`Security role "${name}" saved successfully`);
    }

    function handleSaveAndAssign() {
      const name = document.getElementById("rName").value.trim() || "New Role";
      closeCreateRoleModal();
      showToast(`Role "${name}" saved. Redirecting to user assignments...`);
    }

    // Export Users CSV
    document.getElementById("exportUsersBtn").addEventListener("click", () => {
      let csv = "ID,Name,Email,Company,Role,Status,PostingPermission,LastLogin,MFA\n";
      users.forEach(u => {
        csv += `"${u.id}","${u.name}","${u.email}","${u.company}","${u.role}","${u.status}","${u.postingPermission}","${u.lastLogin}","${u.mfa}"\n`;
      });
      const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
      const link = document.createElement("a");
      link.href = URL.createObjectURL(blob);
      link.download = `users_directory_${new Date().toISOString().slice(0, 10)}.csv`;
      link.click();
      showToast("User directory exported to CSV");
    });

    // Toast Utility
    let toastTimeout;
    function showToast(msg) {
      const toast = document.getElementById("toast");
      document.getElementById("toastMsg").textContent = msg;
      toast.classList.add("show");
      clearTimeout(toastTimeout);
      toastTimeout = setTimeout(() => {
        toast.classList.remove("show");
      }, 3500);
    }

    // Keyboard shortcuts & mobile menu
    function setupKeyboardShortcuts() {
      document.addEventListener("keydown", (e) => {
        if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
          e.preventDefault();
          const inp = document.getElementById("globalSearchInput") || document.getElementById("globalSearch") || document.getElementById("userSearchInput");
          if (inp) inp.focus();
        }
        if (e.key === "Escape") {
          closeAddUserModal();
          closeCreateRoleModal();
          document.body.classList.remove("menu-open");
        }
      });
    }

    function setupMobileMenu() {
      const btn = document.getElementById("menuBtn");
      if (btn) {
        btn.addEventListener("click", () => {
          document.body.classList.toggle("menu-open");
        });
      }
    }
  
  // Export functions to window for inline onclick handlers
  window.openCreateRoleModal = typeof openCreateRoleModal !== 'undefined' ? openCreateRoleModal : () => {};
  window.closeAddUserModal = typeof closeAddUserModal !== 'undefined' ? closeAddUserModal : () => {};
  window.sendDemoInvitation = typeof sendDemoInvitation !== 'undefined' ? sendDemoInvitation : () => {};
  window.bulkAction = typeof bulkAction !== 'undefined' ? bulkAction : () => {};
  window.filterByChip = typeof filterByChip !== 'undefined' ? filterByChip : () => {};
  window.closeCreateRoleModal = typeof closeCreateRoleModal !== 'undefined' ? closeCreateRoleModal : () => {};
  window.resetUserFilters = typeof resetUserFilters !== 'undefined' ? resetUserFilters : () => {};
  window.switchTab = typeof switchTab !== 'undefined' ? switchTab : () => {};
  window.handleSaveAndAssign = typeof handleSaveAndAssign !== 'undefined' ? handleSaveAndAssign : () => {};

  // --- Original Page Logic End ---

  async function init(params = {}) {
    console.log("[PageController] Initializing users-roles with params:", params);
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
