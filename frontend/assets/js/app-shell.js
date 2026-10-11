/**
 * Standard Master Application Shell Controller (app-shell.js)
 * Unified shell controller responsible for:
 * 1. Injecting standard Master Sidebar
 * 2. Injecting standard Master Topbar
 * 3. Detecting current page and highlighting active navigation
 * 4. Authenticating and loading current user & company context (/auth/me)
 * 5. Permission-based sidebar filtering
 * 6. Live Review Queue badge synchronization (/reviews/summary)
 * 7. Mobile responsive drawer & global keyboard shortcuts
 * 8. User logout
 */

(function () {
  "use strict";

  const API_BASE = typeof API_BASE_URL !== "undefined" ? API_BASE_URL : "http://127.0.0.1:8000/api/v1";

  // Navigation mapping: Maps page filenames to sidebar data-nav targets
  const PAGE_NAV_MAP = {
    "dashboard": "dashboard",
    "dashboard.html": "dashboard",
    "bank-accounts": "bank-accounts",
    "bank-accounts.html": "bank-accounts",
    "upload-statement": "upload-statement",
    "upload-statement.html": "upload-statement",
    "statement-imports": "statement-imports",
    "statement-imports.html": "statement-imports",
    "statement-import-detail": "statement-imports",
    "statement-import-detail.html": "statement-imports",
    "transactions": "transactions",
    "transactions.html": "transactions",
    "transaction-detail": "transactions",
    "transaction-detail.html": "transactions",
    "transaction-audit-detail": "transactions",
    "transaction-audit-detail.html": "transactions",
    "review-queue": "review-queue",
    "review-queue.html": "review-queue",
    "review-detail": "review-queue",
    "review-detail.html": "review-queue",
    "classification-rules": "classification-rules",
    "classification-rules.html": "classification-rules",
    "classification-rule-detail": "classification-rules",
    "classification-rule-detail.html": "classification-rules",
    "contacts-merchants": "contacts-merchants",
    "contacts-merchants.html": "contacts-merchants",
    "contact-detail": "contacts-merchants",
    "contact-detail.html": "contacts-merchants",
    "chart-of-accounts": "chart-of-accounts",
    "chart-of-accounts.html": "chart-of-accounts",
    "account-detail": "chart-of-accounts",
    "account-detail.html": "chart-of-accounts",
    "import-summary": "import-summary",
    "import-summary.html": "import-summary",
    "import-summary-detail": "import-summary",
    "import-summary-detail.html": "import-summary",
    "audit-log": "audit-log",
    "audit-log.html": "audit-log",
    "audit-event-detail": "audit-log",
    "audit-event-detail.html": "audit-log",
    "companies": "companies",
    "companies.html": "companies",
    "company-detail": "companies",
    "company-detail.html": "companies",
    "users-roles": "users-roles",
    "users-roles.html": "users-roles",
    "user-detail": "users-roles",
    "user-detail.html": "users-roles",
    "role-detail": "users-roles",
    "role-detail.html": "users-roles",
    "settings": "settings",
    "settings.html": "settings"
  };

  const PAGE_TITLES = {
    "dashboard": { title: "Dashboard", sub: "Overview of bank transactions and classification performance" },
    "bank-accounts": { title: "Bank Accounts", sub: "Connected financial institutions and operational accounts" },
    "upload-statement": { title: "Upload Statement", sub: "Ingest bank statement files for automated processing" },
    "statement-imports": { title: "Statement Imports", sub: "Parsed statement batches, integrity status, and audit ledgers" },
    "statement-import-detail": { title: "Statement Import Detail", sub: "Reconciliation analysis, ledger items, and statement integrity" },
    "transactions": { title: "Transactions Ledger", sub: "Normalized bank transaction feeds and classification states" },
    "transaction-detail": { title: "Transaction Detail", sub: "Inspect transaction metadata, classification history, and journal status" },
    "transaction-audit-detail": { title: "Transaction Audit", sub: "Immutable compliance timeline and raw ledger audit record" },
    "review-queue": { title: "Review Queue", sub: "Transactions requiring human triage and decision confirmation" },
    "review-detail": { title: "Review Transaction", sub: "Review AI classification recommendation and confirm journal mapping" },
    "classification-rules": { title: "Classification Rules", sub: "Deterministic pattern matching rules and priority hierarchy" },
    "classification-rule-detail": { title: "Classification Rule Detail", sub: "Inspect and configure deterministic pattern matching rule" },
    "contacts-merchants": { title: "Contacts & Merchants", sub: "Entity directories, default accounts, and merchant resolution" },
    "contact-detail": { title: "Contact Detail", sub: "Default accounts, categorization preferences, and entity profile" },
    "chart-of-accounts": { title: "Chart of Accounts", sub: "General ledger account hierarchy and balance classifications" },
    "account-detail": { title: "Account Detail", sub: "General ledger account specifications and transaction activity" },
    "import-summary": { title: "Import Summary", sub: "Cross-account reconciliation metrics and import health telemetry" },
    "import-summary-detail": { title: "Import Summary Detail", sub: "Detailed reconciliation metrics and batch diagnostics" },
    "audit-log": { title: "Audit Log", sub: "Immutable compliance timeline of user actions and AI decisions" },
    "audit-event-detail": { title: "Audit Event Detail", sub: "Detailed compliance log and action payload verification" },
    "companies": { title: "Companies", sub: "Multi-tenant company profiles and entity workspaces" },
    "company-detail": { title: "Company Detail", sub: "Workspace configuration, currency, and entity parameters" },
    "users-roles": { title: "Users & Roles", sub: "Access governance, role definitions, and granular user permissions" },
    "user-detail": { title: "User Detail", sub: "User profile, role assignment, and direct permission overrides" },
    "role-detail": { title: "Role Detail", sub: "Granular system permission assignments and scope" },
    "settings": { title: "Settings", sub: "System configuration, AI engine parameters, and integrations" }
  };

  // Master Sidebar HTML Template
  const MASTER_SIDEBAR_HTML = `
<aside class="sidebar" id="appSidebar">
  <div class="brand">
    <div class="brand-row">
      <div class="brand-icon"><span class="material-symbols-outlined">account_balance</span></div>
      AI Accounting
    </div>
    <div class="brand-sub">Bank Transaction Intelligence</div>
  </div>
  <div class="nav-wrap">
    <div class="nav-section">
      <a class="nav-link" data-nav="dashboard" data-module="dashboard" data-perm="dashboard.view" href="#/dashboard">
        <span class="material-symbols-outlined">grid_view</span>Dashboard
      </a>
    </div>
    <div class="nav-section">
      <div class="nav-title">Banking</div>
      <a class="nav-link" data-nav="bank-accounts" data-module="bank_accounts" data-perm="bank_accounts.view" href="#/bank-accounts">
        <span class="material-symbols-outlined">account_balance_wallet</span>Bank Accounts
      </a>
      <a class="nav-link" data-nav="upload-statement" data-module="upload_statement" data-perm="statements.upload" href="#/upload-statement">
        <span class="material-symbols-outlined">upload_file</span>Upload Statement
      </a>
      <a class="nav-link" data-nav="statement-imports" data-module="statement_imports" data-perm="statements.view" href="#/statement-imports">
        <span class="material-symbols-outlined">history</span>Statement Imports
      </a>
      <a class="nav-link" data-nav="transactions" data-module="transactions" data-perm="transactions.view" href="#/transactions">
        <span class="material-symbols-outlined">receipt_long</span>Transactions
      </a>
    </div>
    <div class="nav-section">
      <div class="nav-title">AI Classification</div>
      <a class="nav-link" data-nav="review-queue" data-module="review_queue" data-perm="reviews.view" href="#/review-queue">
        <span class="material-symbols-outlined">rate_review</span>Review Queue<span class="nav-badge" id="dashboard-review-badge">0</span>
      </a>
      <a class="nav-link" data-nav="classification-rules" data-module="classification_rules" data-perm="rules.view" href="#/classification-rules">
        <span class="material-symbols-outlined">tune</span>Classification Rules
      </a>
      <a class="nav-link" data-nav="contacts-merchants" data-module="contacts_merchants" data-perm="contacts.view" href="#/contacts-merchants">
        <span class="material-symbols-outlined">storefront</span>Contacts / Merchants
      </a>
    </div>
    <div class="nav-section">
      <div class="nav-title">Accounting</div>
      <a class="nav-link" data-nav="chart-of-accounts" data-module="chart_of_accounts" data-perm="coa.view" href="#/chart-of-accounts">
        <span class="material-symbols-outlined">account_tree</span>Chart of Accounts
      </a>
    </div>
    <div class="nav-section">
      <div class="nav-title">Reports</div>
      <a class="nav-link" data-nav="import-summary" data-module="import_summary" data-perm="statements.view" href="#/import-summary">
        <span class="material-symbols-outlined">summarize</span>Import Summary
      </a>
      <a class="nav-link" data-nav="audit-log" data-module="audit_log" data-perm="audit.view" href="#/audit-log">
        <span class="material-symbols-outlined">verified</span>Audit Log
      </a>
    </div>
    <div class="nav-section">
      <div class="nav-title">Management</div>
      <a class="nav-link" data-nav="companies" data-super-only="true" href="#/companies">
        <span class="material-symbols-outlined">corporate_fare</span>Companies
      </a>
      <a class="nav-link" data-nav="users-roles" data-module="users_roles" data-perm="users.view" href="#/users-roles">
        <span class="material-symbols-outlined">group</span>Users & Roles
      </a>
      <a class="nav-link" data-nav="settings" data-module="settings" data-perm="system.settings" href="#/settings">
        <span class="material-symbols-outlined">settings</span>Settings
      </a>
    </div>
    <div class="nav-section">
      <div class="nav-title">Integrations</div>
      <div class="nav-disabled"><span class="material-symbols-outlined">sync_alt</span>Zoho / External<span class="coming">Coming later</span></div>
    </div>
  </div>
</aside>
`;

  // Master Topbar HTML Template (Search removed completely)
  const MASTER_TOPBAR_HTML = `
<header class="topbar" id="appTopbar">
  <div class="topbar-left">
    <button class="icon-btn mobile-menu" id="menuBtn" type="button" aria-label="Toggle navigation menu">
      <span class="material-symbols-outlined">menu</span>
    </button>
    <div class="top-title" id="topbarTitleArea">
      <h1 id="topbarPageTitle">Dashboard</h1>
      <p id="topbarSubtitle">Overview of bank transactions and classification performance</p>
    </div>
  </div>

  <div class="top-actions">
    <!-- Notification Button -->
    <button class="icon-btn" id="topbarNotifyBtn" type="button" aria-label="Notifications" title="Notifications">
      <span class="material-symbols-outlined">notifications</span>
      <span class="notify-dot"></span>
    </button>

    <!-- Help Button -->
    <button class="icon-btn" id="topbarHelpBtn" type="button" aria-label="Help" title="Help">
      <span class="material-symbols-outlined">help_outline</span>
    </button>

    <!-- Separator -->
    <div class="topbar-separator"></div>

    <!-- User Profile & Company Context -->
    <div class="profile" id="topbarProfile">
      <div class="avatar" id="topbarUserAvatar">
        <span class="material-symbols-outlined">person</span>
      </div>
      <div>
        <strong id="topbarUserName">System Administrator</strong>
        <span id="topbarUserRole">Administrator</span>
        <span id="topbarCompanyName" style="display:block;color:var(--blue,#2563eb);font-size:10px;font-weight:600;line-height:1.2;">Platform Administration</span>
      </div>
      <button class="icon-btn" id="logoutButton" data-action="logout" type="button" aria-label="Log out" title="Log out" style="width:30px;height:30px;margin-left:4px;border:none;background:transparent;cursor:pointer;">
        <span class="material-symbols-outlined" style="font-size:17px;color:var(--muted,#667085);">logout</span>
      </button>
    </div>
  </div>
</header>
`;

  function getRawPageKey() {
    const hash = window.location.hash || "";
    if (hash.startsWith("#/") || hash.startsWith("#")) {
      const cleanHash = hash.replace(/^#\/?/, "").split("?")[0].split("/")[0];
      if (cleanHash && PAGE_NAV_MAP[cleanHash]) return cleanHash;
    }
    const filename = window.location.pathname.split("/").pop() || "dashboard.html";
    return filename.split("?")[0].split("#")[0].replace(".html", "") || "dashboard";
  }

  function getCurrentPageKey() {
    const bodyPage = document.body.getAttribute("data-page");
    if (bodyPage && PAGE_NAV_MAP[bodyPage]) {
      return PAGE_NAV_MAP[bodyPage];
    }
    const cleanName = getRawPageKey();
    return PAGE_NAV_MAP[cleanName] || "dashboard";
  }

  function injectSidebar() {
    const placeholder = document.getElementById("appSidebar");
    if (placeholder) {
      placeholder.outerHTML = MASTER_SIDEBAR_HTML;
      return;
    }

    const existingSidebar = document.getElementById("sidebar") || document.querySelector("aside.sidebar");
    if (existingSidebar) {
      existingSidebar.outerHTML = MASTER_SIDEBAR_HTML;
      return;
    }

    // Prepend to body
    const div = document.createElement("div");
    div.innerHTML = MASTER_SIDEBAR_HTML;
    document.body.insertBefore(div.firstElementChild, document.body.firstChild);
  }

  function injectTopbar() {
    const placeholder = document.getElementById("appTopbar");
    if (placeholder) {
      placeholder.outerHTML = MASTER_TOPBAR_HTML;
    } else {
      const existingHeader = document.querySelector("header.topbar, header.header, #masterTopbar");
      if (existingHeader) {
        existingHeader.outerHTML = MASTER_TOPBAR_HTML;
      } else {
        const appContainer = document.querySelector("#appMain, .app-main, .app") || document.body;
        const div = document.createElement("div");
        div.innerHTML = MASTER_TOPBAR_HTML;
        appContainer.insertBefore(div.firstElementChild, appContainer.firstChild);
      }
    }
  }

  function updateActiveNavigation() {
    const activeKey = getCurrentPageKey();
    const rawKey = getRawPageKey();
    const navLinks = document.querySelectorAll(".sidebar .nav-link[data-nav], #sidebar .nav-link[data-nav]");
    navLinks.forEach((link) => {
      const targetNav = link.getAttribute("data-nav");
      if (targetNav === activeKey) {
        link.classList.add("active");
      } else {
        link.classList.remove("active");
      }
    });

    // Update topbar title according to specific page or active section
    const titleEl = document.getElementById("topbarPageTitle");
    const subEl = document.getElementById("topbarSubtitle");
    const titleConfig = PAGE_TITLES[rawKey] || PAGE_TITLES[activeKey];
    if (titleConfig) {
      if (titleEl) titleEl.textContent = titleConfig.title;
      if (subEl) subEl.textContent = titleConfig.sub;
    }
  }

  function initMobileMenu() {
    let backdrop = document.querySelector(".sidebar-backdrop");
    if (!backdrop) {
      backdrop = document.createElement("div");
      backdrop.className = "sidebar-backdrop";
      document.body.appendChild(backdrop);
    }

    const sidebar = document.getElementById("sidebar") || document.querySelector(".sidebar");
    const menuBtn = document.getElementById("menuBtn");

    function openSidebar() {
      if (sidebar) sidebar.classList.add("open");
      document.body.classList.add("menu-open");
      backdrop.classList.add("active");
    }

    function closeSidebar() {
      if (sidebar) sidebar.classList.remove("open");
      document.body.classList.remove("menu-open");
      backdrop.classList.remove("active");
    }

    if (menuBtn) {
      menuBtn.addEventListener("click", (e) => {
        e.preventDefault();
        e.stopPropagation();
        if (sidebar && sidebar.classList.contains("open")) {
          closeSidebar();
        } else {
          openSidebar();
        }
      });
    }

    backdrop.addEventListener("click", closeSidebar);

    window.addEventListener("keydown", (e) => {
      if (e.key === "Escape") {
        closeSidebar();
      }
    });
  }

  function initGlobalKeyboard() {
    // Global search input has been removed from the shared topbar
  }

  async function loadReviewQueueBadge() {
    const badgeElements = document.querySelectorAll("#dashboard-review-badge, #sidebarReviewBadge, .sidebar .nav-badge");
    if (!badgeElements.length) return;

    try {
      const token = localStorage.getItem("ai_accounting_access_token");
      const activeCid = (window.AppContext && window.AppContext.currentCompanyId)
        || (typeof Auth !== "undefined" && typeof Auth.getActiveCompanyId === "function" && Auth.getActiveCompanyId())
        || null;

      // In Platform Administration mode or when no company is selected, hide the company badge
      if (!activeCid) {
        badgeElements.forEach((el) => {
          el.textContent = "0";
          el.style.display = "none";
        });
        return;
      }

      const headers = { "Accept": "application/json" };
      if (token) {
        headers["Authorization"] = `Bearer ${token}`;
      }
      headers["X-Company-ID"] = String(activeCid);

      const url = `${API_BASE}/reviews/summary?company_id=${encodeURIComponent(activeCid)}`;
      const res = await fetch(url, { headers });
      if (res.ok) {
        const data = await res.json();
        const pending = typeof data.pending === "number" ? data.pending : 0;
        badgeElements.forEach((el) => {
          el.textContent = String(pending);
          el.style.display = pending > 0 ? "grid" : "none";
        });
      }
    } catch (_) {
      badgeElements.forEach((el) => {
        el.style.display = "none";
      });
    }
  }

  async function loadUserAndCompanyContext() {
    const token = localStorage.getItem("ai_accounting_access_token");
    const path = window.location.pathname.split("/").pop().replace(".html", "") || "dashboard";
    const publicPages = ["login", "403"];

    if (!token && !publicPages.includes(path)) {
      window.location.replace(`login.html?redirect=${encodeURIComponent(window.location.href)}`);
      return;
    }

    try {
      let userData = null;
      if (typeof Auth !== "undefined" && typeof Auth.ensureAuthContext === "function") {
        userData = await Auth.ensureAuthContext();
      } else if (typeof Auth !== "undefined" && typeof Auth.fetchCurrentUser === "function") {
        userData = await Auth.fetchCurrentUser();
      } else {
        const reqHeaders = {
          "Authorization": `Bearer ${token}`
        };
        const activeCid = (window.AppContext && window.AppContext.currentCompanyId) || (typeof Auth !== "undefined" && Auth.getActiveCompanyId && Auth.getActiveCompanyId());
        if (activeCid) {
          reqHeaders["X-Company-ID"] = String(activeCid);
        }
        const res = await fetch(`${API_BASE}/auth/me`, { headers: reqHeaders });
        if (res.ok) {
          userData = await res.json();
        } else if (res.status === 401 && !publicPages.includes(path)) {
          if (typeof Auth !== "undefined" && typeof Auth.clearSession === "function") {
            Auth.clearSession();
          } else {
            localStorage.removeItem("ai_accounting_access_token");
            localStorage.removeItem("ai_accounting_refresh_token");
            localStorage.removeItem("ai_accounting_user");
            localStorage.removeItem("ai_accounting_company_id");
            sessionStorage.removeItem("ai_accounting_company_id");
          }
          window.location.replace(`login.html?redirect=${encodeURIComponent(window.location.href)}`);
          return;
        }
      }

      if (userData) {
        if (window.AppContext) {
          window.AppContext.user = userData.user || userData;
          window.AppContext.isSuperAdmin = !!userData.is_super_admin;
          if (userData.current_company) {
            window.AppContext.currentCompany = userData.current_company;
            window.AppContext.currentCompanyId = userData.current_company.id;
          }
        }
        applyUserData(userData);
        await loadReviewQueueBadge();
      }
    } catch (err) {
      console.warn("Unable to load auth context:", err);
    }
  }

  function applyUserData(user) {
    const name = user.name || user.full_name || "User";
    const role = user.role_name || user.role || (user.is_super_admin ? "Administrator" : "Viewer");
    let company = (window.AppContext && window.AppContext.currentCompany && window.AppContext.currentCompany.name)
      || user.company_name
      || (user.current_company && user.current_company.name);
    if (!company) {
      company = user.is_super_admin ? "Platform Administration" : "No company selected";
    }

    // Topbar Profile
    const nameEl = document.getElementById("topbarUserName");
    const roleEl = document.getElementById("topbarUserRole");
    if (nameEl) nameEl.textContent = name;
    if (roleEl) roleEl.textContent = role;

    syncTopbarCompanyContext();

    // Bridge legacy dashboard elements
    const dashName = document.getElementById("dashboard-user-name");
    const dashRole = document.getElementById("dashboard-user-role");
    const dashComp = document.getElementById("dashboard-company-subtitle");
    if (dashName) dashName.textContent = name;
    if (dashRole) dashRole.textContent = role;
    if (dashComp && !dashComp.dataset.modified) {
      dashComp.textContent = `${company} — Overview of bank transactions & classification`;
      dashComp.dataset.modified = "true";
    }

    // Layer 1 + Layer 2 Navigation Filtering
    const isSuperAdmin = !!user.is_super_admin;
    const permissions = Array.isArray(user.permissions) ? user.permissions : [];
    const companyModules = Array.isArray(user.company_modules) ? user.company_modules : [];

    // 1. Companies section: Platform Super Admin ONLY
    document.querySelectorAll('.sidebar .nav-link[data-nav="companies"], .sidebar .nav-link[data-super-only="true"]').forEach((link) => {
      link.style.display = isSuperAdmin ? "flex" : "none";
    });

    // 2. Module & Permission combined filtering (Effective access: COMPANY_PAGE_ENABLED && USER_HAS_PERMISSION)
    document.querySelectorAll(".sidebar .nav-link[data-module]").forEach((link) => {
      const moduleKey = link.getAttribute("data-module");
      const requiredPerm = link.getAttribute("data-perm");

      if (isSuperAdmin) {
        link.style.display = "flex";
        return;
      }

      const isModuleEnabled = !moduleKey || companyModules.includes(moduleKey);
      const hasPermission = !requiredPerm || permissions.includes(requiredPerm);

      if (isModuleEnabled && hasPermission) {
        link.style.display = "flex";
      } else {
        link.style.display = "none";
      }
    });

    // 3. Frontend Route Guard: block access to companies or disabled module pages for non-super admins
    const currentRaw = getRawPageKey();
    if (!isSuperAdmin) {
      if (currentRaw === "companies" || currentRaw === "company-detail") {
        window.location.href = "403.html";
        return;
      }

      const PAGE_TO_MODULE = {
        "dashboard": "dashboard",
        "bank-accounts": "bank_accounts",
        "upload-statement": "upload_statement",
        "statement-imports": "statement_imports",
        "statement-import-detail": "statement_imports",
        "transactions": "transactions",
        "transaction-detail": "transactions",
        "transaction-audit-detail": "transactions",
        "review-queue": "review_queue",
        "review-detail": "review_queue",
        "classification-rules": "classification_rules",
        "classification-rule-detail": "classification_rules",
        "contacts-merchants": "contacts_merchants",
        "contact-detail": "contacts_merchants",
        "chart-of-accounts": "chart_of_accounts",
        "account-detail": "chart_of_accounts",
        "import-summary": "import_summary",
        "import-summary-detail": "import_summary",
        "audit-log": "audit_log",
        "audit-event-detail": "audit_log",
        "users-roles": "users_roles",
        "user-detail": "users_roles",
        "role-detail": "users_roles",
        "settings": "settings"
      };

      const requiredModule = PAGE_TO_MODULE[currentRaw];
      if (requiredModule && !companyModules.includes(requiredModule)) {
        window.location.href = "403.html";
        return;
      }
    }

  }

  function syncTopbarCompanyContext() {
    const isSuper = (window.AppContext && window.AppContext.isSuperAdmin)
      || (typeof Auth !== "undefined" && Auth.getCurrentUser()?.is_super_admin);
    const activeCid = (window.AppContext && window.AppContext.currentCompanyId)
      || (typeof Auth !== "undefined" && typeof Auth.getActiveCompanyId === "function" && Auth.getActiveCompanyId())
      || null;
    const companyObj = window.AppContext?.currentCompany;
    const compName = companyObj?.name;

    const compEl = document.getElementById("topbarCompanyName");
    const exitBtn = document.getElementById("topbarExitWorkspaceBtn");

    if (compEl) {
      if (activeCid && compName) {
        compEl.innerHTML = `${compName} <span class="material-symbols-outlined" style="font-size:12px;opacity:0.7;">expand_more</span>`;
      } else {
        compEl.innerHTML = `${isSuper ? "Platform Administration" : "No company selected"} <span class="material-symbols-outlined" style="font-size:12px;opacity:0.7;">expand_more</span>`;
      }
    }

    if (exitBtn) {
      if (isSuper && activeCid) {
        exitBtn.style.display = "inline-flex";
      } else {
        exitBtn.style.display = "none";
      }
    }
  }

  async function openCompanySelectorModal() {
    let modal = document.getElementById("companyWorkspaceSelectorModal");
    if (!modal) {
      modal = document.createElement("div");
      modal.id = "companyWorkspaceSelectorModal";
      modal.style.cssText = "position:fixed;top:0;left:0;right:0;bottom:0;background:rgba(16,24,40,0.5);z-index:9999;display:flex;align-items:center;justify-content:center;padding:16px;";
      document.body.appendChild(modal);
    }

    modal.style.display = "flex";
    modal.innerHTML = `
      <div style="background:#fff;border-radius:12px;border:1px solid #e4e7ec;box-shadow:0 12px 24px rgba(16,24,40,.12);width:100%;max-width:520px;overflow:hidden;animation:fadeIn 0.15s ease-out;">
        <div style="display:flex;align-items:center;justify-content:space-between;padding:16px 20px;border-bottom:1px solid #e4e7ec;">
          <div style="display:flex;align-items:center;gap:8px;">
            <span class="material-symbols-outlined" style="color:#2563eb;font-size:20px;">domain</span>
            <h3 style="font-size:16px;font-weight:700;margin:0;color:#172033;">Select Company Workspace</h3>
          </div>
          <button type="button" id="closeCompanySelectorModalBtn" style="border:none;background:transparent;cursor:pointer;color:#667085;padding:4px;border-radius:4px;display:flex;">
            <span class="material-symbols-outlined" style="font-size:20px;">close</span>
          </button>
        </div>
        <div id="companySelectorList" style="padding:20px;max-height:360px;overflow-y:auto;display:flex;flex-direction:column;gap:10px;">
          <div style="text-align:center;padding:24px;color:#667085;font-size:13px;">
            <span class="material-symbols-outlined" style="animation:spin 1s linear infinite;font-size:24px;color:#2563eb;display:block;margin-bottom:8px;">progress_activity</span>
            Loading accessible companies...
          </div>
        </div>
        <div style="padding:12px 20px;border-top:1px solid #e4e7ec;background:#f8fafc;display:flex;align-items:center;justify-content:space-between;">
          <a href="#/companies" id="manageCompaniesLink" style="font-size:12px;color:#2563eb;font-weight:600;text-decoration:none;display:flex;align-items:center;gap:4px;">
            <span class="material-symbols-outlined" style="font-size:16px;">settings</span> Manage Companies
          </a>
          <button type="button" id="exitWorkspaceModalBtn" class="btn secondary" style="font-size:12px;padding:6px 12px;display:none;">
            Exit to Platform Administration
          </button>
        </div>
      </div>
    `;

    const closeBtn = document.getElementById("closeCompanySelectorModalBtn");
    if (closeBtn) closeBtn.onclick = () => { modal.style.display = "none"; };
    modal.onclick = (e) => { if (e.target === modal) modal.style.display = "none"; };
    const manageLink = document.getElementById("manageCompaniesLink");
    if (manageLink) manageLink.onclick = () => { modal.style.display = "none"; };

    const activeCid = (typeof Auth !== "undefined" && typeof Auth.getActiveCompanyId === "function") ? Auth.getActiveCompanyId() : null;
    const exitBtn = document.getElementById("exitWorkspaceModalBtn");
    if (exitBtn) {
      if (activeCid) {
        exitBtn.style.display = "inline-flex";
        exitBtn.onclick = async () => {
          modal.style.display = "none";
          if (typeof Auth !== "undefined" && typeof Auth.exitCompanyWorkspace === "function") {
            await Auth.exitCompanyWorkspace();
          }
        };
      } else {
        exitBtn.style.display = "none";
      }
    }

    try {
      const token = typeof Auth !== "undefined" ? Auth.getAccessToken() : null;
      const res = await fetch(`${API_BASE}/companies?is_active=true`, {
        headers: token ? { "Authorization": `Bearer ${token}` } : {}
      });
      if (!res.ok) throw new Error("Failed to load companies");
      const companies = await res.json();

      const listEl = document.getElementById("companySelectorList");
      if (!listEl) return;

      if (!Array.isArray(companies) || companies.length === 0) {
        listEl.innerHTML = `
          <div style="text-align:center;padding:24px;color:#667085;">
            <span class="material-symbols-outlined" style="font-size:32px;color:#94a3b8;display:block;margin-bottom:8px;">domain_disabled</span>
            <p style="margin:0 0 12px;font-size:13px;font-weight:600;">No companies available</p>
            <a href="#/companies" class="btn primary" style="font-size:12px;padding:6px 14px;text-decoration:none;display:inline-flex;align-items:center;gap:6px;">
              <span class="material-symbols-outlined" style="font-size:16px;">add_business</span> Create Company
            </a>
          </div>
        `;
        return;
      }

      listEl.innerHTML = companies.map(c => {
        const isActive = activeCid && Number(c.id) === Number(activeCid);
        return `
          <div style="display:flex;align-items:center;justify-content:space-between;padding:12px 14px;border:1px solid ${isActive ? '#2563eb' : '#e4e7ec'};background:${isActive ? '#eff6ff' : '#fff'};border-radius:8px;gap:12px;">
            <div style="min-width:0;flex:1;">
              <div style="font-weight:700;font-size:13px;color:#172033;display:flex;align-items:center;gap:6px;">
                <span class="material-symbols-outlined" style="font-size:18px;color:#2563eb;">business</span>
                <span style="white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${c.name}</span>
                ${isActive ? '<span style="background:#2563eb;color:#fff;font-size:10px;padding:1px 6px;border-radius:4px;font-weight:600;">Active</span>' : ''}
              </div>
              <div style="font-size:11px;color:#667085;margin-top:2px;">
                ${c.base_currency || c.currency || 'LKR'} &bull; ${c.country || 'LK'}
              </div>
            </div>
            <div>
              ${isActive ? `
                <button type="button" class="btn secondary" style="font-size:11px;height:30px;padding:0 10px;" onclick="document.getElementById('companyWorkspaceSelectorModal').style.display='none';window.location.hash='#/dashboard';">
                  Current
                </button>
              ` : `
                <button type="button" class="btn primary" style="font-size:11px;height:30px;padding:0 12px;display:inline-flex;align-items:center;gap:4px;" onclick="window._enterWorkspaceFromModal(${c.id})">
                  <span class="material-symbols-outlined" style="font-size:14px;">login</span> Enter Workspace
                </button>
              `}
            </div>
          </div>
        `;
      }).join("");

      window._enterWorkspaceFromModal = async (cid) => {
        const chosen = companies.find(item => item.id === cid);
        if (chosen) {
          modal.style.display = "none";
          if (typeof Auth !== "undefined" && typeof Auth.enterCompanyWorkspace === "function") {
            await Auth.enterCompanyWorkspace(chosen);
          }
        }
      };
    } catch (err) {
      const listEl = document.getElementById("companySelectorList");
      if (listEl) {
        listEl.innerHTML = `<div style="text-align:center;padding:24px;color:#b42318;font-size:13px;">Failed to load companies: ${err.message}</div>`;
      }
    }
  }

  // Delegated event handling for logout and company workspace controls across SPA
  document.addEventListener("click", async (event) => {
    const exitBtn = event.target.closest("#topbarExitWorkspaceBtn");
    if (exitBtn) {
      event.preventDefault();
      event.stopPropagation();
      if (typeof Auth !== "undefined" && typeof Auth.exitCompanyWorkspace === "function") {
        await Auth.exitCompanyWorkspace();
      }
      return;
    }

    const companyWrap = event.target.closest("#topbarCompanyBadgeWrap");
    if (companyWrap) {
      event.preventDefault();
      event.stopPropagation();
      openCompanySelectorModal();
      return;
    }

    const logoutBtn = event.target.closest('[data-action="logout"], #logoutButton, #topbarLogoutBtn');
    if (!logoutBtn) return;
    event.preventDefault();
    event.stopPropagation();
    if (typeof Auth !== "undefined" && typeof Auth.logout === "function") {
      await Auth.logout();
    } else {
      localStorage.removeItem("ai_accounting_access_token");
      localStorage.removeItem("ai_accounting_refresh_token");
      localStorage.removeItem("ai_accounting_user");
      localStorage.removeItem("ai_accounting_company_id");
      sessionStorage.removeItem("ai_accounting_company_id");
      window.location.replace("login.html");
    }
  });

  let shellInitialized = false;

  function initShell() {
    if (shellInitialized) return;
    shellInitialized = true;

    injectSidebar();
    injectTopbar();
    updateActiveNavigation();
    initMobileMenu();
    initGlobalKeyboard();
    loadReviewQueueBadge();
    loadUserAndCompanyContext();
  }

  // Self-initialize immediately if placeholders are in DOM, or on DOMContentLoaded
  if (document.getElementById("appSidebar") || document.getElementById("appTopbar") || document.readyState !== "loading") {
    initShell();
  } else {
    document.addEventListener("DOMContentLoaded", initShell);
  }

  window.AppShell = {
    init: initShell,
    refreshBadge: loadReviewQueueBadge,
    updateActive: updateActiveNavigation,
    syncTopbarCompanyContext: syncTopbarCompanyContext,
    openCompanySelectorModal: openCompanySelectorModal
  };
})();
