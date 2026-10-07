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
<aside class="sidebar" id="sidebar">
  <div class="brand">
    <div class="brand-row">
      <div class="brand-icon"><span class="material-symbols-outlined">account_balance</span></div>
      AI Accounting
    </div>
    <div class="brand-sub">Bank Transaction Intelligence</div>
  </div>
  <div class="nav-wrap">
    <div class="nav-section">
      <a class="nav-link" data-nav="dashboard" data-module="dashboard" data-perm="dashboard.view" href="dashboard.html">
        <span class="material-symbols-outlined">grid_view</span>Dashboard
      </a>
    </div>
    <div class="nav-section">
      <div class="nav-title">Banking</div>
      <a class="nav-link" data-nav="bank-accounts" data-module="bank_accounts" data-perm="bank_accounts.view" href="bank-accounts.html">
        <span class="material-symbols-outlined">account_balance_wallet</span>Bank Accounts
      </a>
      <a class="nav-link" data-nav="upload-statement" data-module="upload_statement" data-perm="statements.upload" href="upload-statement.html">
        <span class="material-symbols-outlined">upload_file</span>Upload Statement
      </a>
      <a class="nav-link" data-nav="statement-imports" data-module="statement_imports" data-perm="statements.view" href="statement-imports.html">
        <span class="material-symbols-outlined">history</span>Statement Imports
      </a>
      <a class="nav-link" data-nav="transactions" data-module="transactions" data-perm="transactions.view" href="transactions.html">
        <span class="material-symbols-outlined">receipt_long</span>Transactions
      </a>
    </div>
    <div class="nav-section">
      <div class="nav-title">AI Classification</div>
      <a class="nav-link" data-nav="review-queue" data-module="review_queue" data-perm="reviews.view" href="review-queue.html">
        <span class="material-symbols-outlined">rate_review</span>Review Queue<span class="nav-badge" id="dashboard-review-badge">0</span>
      </a>
      <a class="nav-link" data-nav="classification-rules" data-module="classification_rules" data-perm="rules.view" href="classification-rules.html">
        <span class="material-symbols-outlined">tune</span>Classification Rules
      </a>
      <a class="nav-link" data-nav="contacts-merchants" data-module="contacts_merchants" data-perm="contacts.view" href="contacts-merchants.html">
        <span class="material-symbols-outlined">storefront</span>Contacts / Merchants
      </a>
    </div>
    <div class="nav-section">
      <div class="nav-title">Accounting</div>
      <a class="nav-link" data-nav="chart-of-accounts" data-module="chart_of_accounts" data-perm="coa.view" href="chart-of-accounts.html">
        <span class="material-symbols-outlined">account_tree</span>Chart of Accounts
      </a>
    </div>
    <div class="nav-section">
      <div class="nav-title">Reports</div>
      <a class="nav-link" data-nav="import-summary" data-module="import_summary" data-perm="statements.view" href="import-summary.html">
        <span class="material-symbols-outlined">summarize</span>Import Summary
      </a>
      <a class="nav-link" data-nav="audit-log" data-module="audit_log" data-perm="audit.view" href="audit-log.html">
        <span class="material-symbols-outlined">verified</span>Audit Log
      </a>
    </div>
    <div class="nav-section">
      <div class="nav-title">Management</div>
      <a class="nav-link" data-nav="companies" data-super-only="true" href="companies.html">
        <span class="material-symbols-outlined">corporate_fare</span>Companies
      </a>
      <a class="nav-link" data-nav="users-roles" data-module="users_roles" data-perm="users.view" href="users-roles.html">
        <span class="material-symbols-outlined">group</span>Users & Roles
      </a>
      <a class="nav-link" data-nav="settings" data-module="settings" data-perm="system.settings" href="settings.html">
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

  // Master Topbar HTML Template
  const MASTER_TOPBAR_HTML = `
<header class="topbar" id="masterTopbar">
  <div style="display:flex;align-items:center;gap:10px;">
    <button class="icon-btn mobile-menu" id="menuBtn" type="button" aria-label="Toggle navigation menu">
      <span class="material-symbols-outlined">menu</span>
    </button>
    <div class="top-title" id="topbarTitleArea">
      <h1 id="topbarPageTitle">Dashboard</h1>
      <p id="topbarSubtitle">Overview of bank transactions and classification performance</p>
      <div class="breadcrumb" id="topbarBreadcrumb" style="display:none;">
        <span id="topBreadcrumb"></span>
        <span id="crumbTxId"></span>
        <span id="crumbCompanyName"></span>
        <span id="breadUserName"></span>
        <span id="breadRoleName"></span>
        <span id="crumbEventId"></span>
        <span id="headerImportTitle"></span>
        <span id="breadcrumbRuleName"></span>
        <span id="breadcrumbContactName"></span>
        <span id="breadcrumbAccountTitle"></span>
      </div>
    </div>
  </div>

  <div class="top-actions">
    <!-- Custom Page Controls Slot (Month / Bank selectors on dashboard, etc.) -->
    <div id="topbarCustomControls" class="topbar-custom-controls" style="display:flex;align-items:center;gap:8px;"></div>

    <!-- Global Search -->
    <div class="top-search" id="topbarSearchContainer" style="position:relative;display:flex;align-items:center;">
      <span class="material-symbols-outlined" style="position:absolute;left:10px;color:var(--muted,#667085);font-size:18px;pointer-events:none;">search</span>
      <input type="text" id="globalSearch" placeholder="Search transactions, accounts..." aria-label="Search" style="padding:7px 32px 7px 34px;border:1px solid #d0d5dd;border-radius:8px;font-size:12px;background:#fff;outline:none;width:220px;color:var(--text,#172033);">
      <span class="kbd" style="position:absolute;right:8px;font-size:9px;background:#f2f4f7;border:1px solid #d0d5dd;border-radius:4px;padding:1px 4px;color:var(--muted,#667085);font-weight:600;pointer-events:none;">Ctrl K</span>
    </div>

    <!-- Notification Button -->
    <button class="icon-btn" id="topbarNotifyBtn" type="button" aria-label="Notifications" title="Notifications">
      <span class="material-symbols-outlined">notifications</span>
      <span class="notify-dot"></span>
    </button>

    <!-- Help Button -->
    <button class="icon-btn" id="topbarHelpBtn" type="button" aria-label="Help" title="Help">
      <span class="material-symbols-outlined">help_outline</span>
    </button>

    <!-- User Profile & Company Context -->
    <div class="profile" id="topbarProfile">
      <div class="avatar" id="topbarUserAvatar">
        <span class="material-symbols-outlined">person</span>
      </div>
      <div>
        <strong id="topbarUserName">Loading...</strong>
        <span id="topbarUserRole">Loading...</span>
        <span id="topbarCompanyName" style="display:block;color:var(--blue,#2563eb);font-size:10px;font-weight:600;line-height:1.2;"></span>
      </div>
      <button class="icon-btn" id="topbarLogoutBtn" title="Logout" style="width:30px;height:30px;margin-left:4px;border:none;background:transparent;cursor:pointer;" aria-label="Logout">
        <span class="material-symbols-outlined" style="font-size:17px;color:var(--muted,#667085);">logout</span>
      </button>
    </div>
  </div>
</header>
`;

  function getRawPageKey() {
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
    // Preserve any custom controls if present in existing topbar (e.g. month-select, bank-select on dashboard)
    const existingMonth = document.getElementById("dashboard-month-select");
    const existingBank = document.getElementById("dashboard-bank-select");
    const existingHeaderCompany = document.getElementById("headerCompanyBtn");

    if (existingMonth && existingMonth.parentNode) {
      existingMonth.parentNode.removeChild(existingMonth);
    }
    if (existingBank && existingBank.parentNode) {
      existingBank.parentNode.removeChild(existingBank);
    }
    if (existingHeaderCompany && existingHeaderCompany.parentNode) {
      existingHeaderCompany.parentNode.removeChild(existingHeaderCompany);
    }

    const placeholder = document.getElementById("appTopbar");
    if (placeholder) {
      placeholder.outerHTML = MASTER_TOPBAR_HTML;
    } else {
      const existingHeader = document.querySelector("header.topbar, header.header, #masterTopbar");
      if (existingHeader) {
        existingHeader.outerHTML = MASTER_TOPBAR_HTML;
      } else {
        const appContainer = document.querySelector(".app, .app-main") || document.body;
        const div = document.createElement("div");
        div.innerHTML = MASTER_TOPBAR_HTML;
        appContainer.insertBefore(div.firstElementChild, appContainer.firstChild);
      }
    }

    // Move preserved dashboard controls into topbar custom controls slot
    const customSlot = document.getElementById("topbarCustomControls");
    if (customSlot) {
      if (existingMonth && existingBank) {
        if (!document.getElementById("dashboard-month-select")) {
          const wrapMonth = document.createElement("div");
          wrapMonth.className = "control";
          wrapMonth.style.padding = "0 8px";
          wrapMonth.innerHTML = `<span class="material-symbols-outlined">calendar_today</span>`;
          wrapMonth.appendChild(existingMonth);

          const wrapBank = document.createElement("div");
          wrapBank.className = "control";
          wrapBank.style.padding = "0 8px";
          wrapBank.innerHTML = `<span class="material-symbols-outlined">account_balance</span>`;
          wrapBank.appendChild(existingBank);

          customSlot.appendChild(wrapMonth);
          customSlot.appendChild(wrapBank);
        }
      } else if (existingHeaderCompany) {
        if (!document.getElementById("headerCompanyBtn")) {
          customSlot.appendChild(existingHeaderCompany);
        }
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
    window.addEventListener("keydown", (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        const searchInput =
          document.getElementById("globalSearch") ||
          document.getElementById("globalSearchInput") ||
          document.getElementById("search");
        if (searchInput) {
          e.preventDefault();
          searchInput.focus();
          if (searchInput.select) searchInput.select();
        }
      }
    });
  }

  async function loadReviewQueueBadge() {
    const badgeElements = document.querySelectorAll("#dashboard-review-badge, #sidebarReviewBadge, .sidebar .nav-badge");
    if (!badgeElements.length) return;

    try {
      const res = await fetch(`${API_BASE}/reviews/summary`, {
        headers: { "Accept": "application/json" }
      });
      if (res.ok) {
        const data = await res.json();
        const pending = typeof data.pending === "number" ? data.pending : 0;
        badgeElements.forEach((el) => {
          el.textContent = pending > 99 ? "99+" : String(pending);
          el.style.display = "grid";
        });
      }
    } catch (_) {
      // Keep initial 0
    }
  }

  async function loadUserAndCompanyContext() {
    const token = localStorage.getItem("ai_accounting_access_token");
    const path = window.location.pathname.split("/").pop().replace(".html", "") || "dashboard";
    const publicPages = ["login", "403"];

    if (!token && !publicPages.includes(path)) {
      window.location.href = `login.html?redirect=${encodeURIComponent(window.location.href)}`;
      return;
    }

    try {
      let userData = null;
      if (typeof Auth !== "undefined" && typeof Auth.fetchCurrentUser === "function") {
        userData = await Auth.fetchCurrentUser();
      } else {
        const res = await fetch(`${API_BASE}/auth/me`, {
          headers: {
            "Authorization": `Bearer ${token}`,
            "X-Company-ID": localStorage.getItem("ai_accounting_company_id") || "1"
          }
        });
        if (res.ok) {
          userData = await res.json();
        } else if (res.status === 401 && !publicPages.includes(path)) {
          localStorage.clear();
          window.location.href = `login.html?redirect=${encodeURIComponent(window.location.href)}`;
          return;
        }
      }

      if (userData) {
        applyUserData(userData);
      }
    } catch (err) {
      console.warn("Unable to load auth context:", err);
      // Fallback to local storage if available
      try {
        const cached = JSON.parse(localStorage.getItem("ai_accounting_user") || "null");
        if (cached) applyUserData(cached);
      } catch (_) {}
    }
  }

  function applyUserData(user) {
    const name = user.name || user.full_name || "User";
    const role = user.role_name || user.role || (user.is_super_admin ? "Administrator" : "Viewer");
    const company = user.company_name || "DKS Techno Holdings";

    // Topbar Profile
    const nameEl = document.getElementById("topbarUserName");
    const roleEl = document.getElementById("topbarUserRole");
    const compEl = document.getElementById("topbarCompanyName");
    if (nameEl) nameEl.textContent = name;
    if (roleEl) roleEl.textContent = role;
    if (compEl) compEl.textContent = company;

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

    // Logout handler
    const logoutBtn = document.getElementById("topbarLogoutBtn");
    if (logoutBtn) {
      logoutBtn.addEventListener("click", () => {
        if (typeof Auth !== "undefined" && typeof Auth.logout === "function") {
          Auth.logout();
        } else {
          localStorage.clear();
          window.location.href = "login.html";
        }
      });
    }
  }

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
    updateActive: updateActiveNavigation
  };
})();
