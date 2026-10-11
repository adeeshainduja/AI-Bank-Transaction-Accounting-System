/**
 * Client-Side Hash Router for AI Bank Transaction Accounting System SPA.
 * Manages route transitions, view rendering into #pageContent, and page controller lifecycles.
 */

(function () {
  "use strict";

  // Route definitions mapping paths to views and page controllers
  const ROUTE_CONFIGS = {
    "dashboard": {
      view: "views/dashboard.html",
      controller: "dashboard",
      nav: "dashboard",
      title: "Dashboard",
      subtitle: "Overview of bank transactions and classification performance"
    },
    "bank-accounts": {
      view: "views/bank-accounts.html",
      controller: "bank-accounts",
      nav: "bank-accounts",
      title: "Bank Accounts",
      subtitle: "Configured financial institutions and active operational ledgers"
    },
    "upload-statement": {
      view: "views/upload-statement.html",
      controller: "upload-statement",
      nav: "upload-statement",
      title: "Upload Statement",
      subtitle: "Ingest bank statement files for automated processing"
    },
    "statement-imports": {
      view: "views/statement-imports.html",
      controller: "statement-imports",
      nav: "statement-imports",
      title: "Statement Imports",
      subtitle: "Parsed statement batches, integrity status, and audit ledgers"
    },
    "statement-import-detail": {
      view: "views/statement-import-detail.html",
      controller: "statement-import-detail",
      nav: "statement-imports",
      title: "Statement Import Details",
      subtitle: "Statement batch parsing breakdown, file integrity, and reconciliation"
    },
    "transactions": {
      view: "views/transactions.html",
      controller: "transactions",
      nav: "transactions",
      title: "Transactions Ledger",
      subtitle: "Normalized bank transaction feeds and classification states"
    },
    "transaction-detail": {
      view: "views/transaction-detail.html",
      controller: "transaction-detail",
      nav: "transactions",
      title: "Transaction Details",
      subtitle: "Single transaction inspection, accounting posting, and audit trail"
    },
    "transaction-audit-detail": {
      view: "views/transaction-audit-detail.html",
      controller: "transaction-audit-detail",
      nav: "transactions",
      title: "Transaction Audit & Classification",
      subtitle: "Original bank record, classification evidence, and accounting treatment"
    },
    "review-queue": {
      view: "views/review-queue.html",
      controller: "review-queue",
      nav: "review-queue",
      title: "Review Queue",
      subtitle: "Transactions requiring human triage and decision confirmation"
    },
    "review-detail": {
      view: "views/review-detail.html",
      controller: "review-detail",
      nav: "review-queue",
      title: "Review Transaction",
      subtitle: "Triage bank transaction, confirm classification, or assign rule"
    },
    "classification-rules": {
      view: "views/classification-rules.html",
      controller: "classification-rules",
      nav: "classification-rules",
      title: "Classification Rules",
      subtitle: "Automated pattern matching and rule precedence engine"
    },
    "classification-rule-detail": {
      view: "views/classification-rule-detail.html",
      controller: "classification-rule-detail",
      nav: "classification-rules",
      title: "Classification Rule Details",
      subtitle: "Rule condition criteria, targeting, and match performance"
    },
    "contacts-merchants": {
      view: "views/contacts-merchants.html",
      controller: "contacts-merchants",
      nav: "contacts-merchants",
      title: "Contacts & Merchants",
      subtitle: "Entity directory and default accounting classifications"
    },
    "contact-detail": {
      view: "views/contact-detail.html",
      controller: "contact-detail",
      nav: "contacts-merchants",
      title: "Contact Details",
      subtitle: "Merchant entity profile, historical transactions, and default accounts"
    },
    "chart-of-accounts": {
      view: "views/chart-of-accounts.html",
      controller: "chart-of-accounts",
      nav: "chart-of-accounts",
      title: "Chart of Accounts",
      subtitle: "General ledger account hierarchy and balance classifications"
    },
    "account-detail": {
      view: "views/account-detail.html",
      controller: "account-detail",
      nav: "chart-of-accounts",
      title: "Account Details",
      subtitle: "Ledger account specifications, posting entries, and activity"
    },
    "import-summary": {
      view: "views/import-summary.html",
      controller: "import-summary",
      nav: "import-summary",
      title: "Import Summary",
      subtitle: "Batch upload logs, parsing reconciliation, and audit histories"
    },
    "import-summary-detail": {
      view: "views/import-summary-detail.html",
      controller: "import-summary-detail",
      nav: "import-summary",
      title: "Import Summary Report",
      subtitle: "Reconciliation analysis and data health breakdown"
    },
    "audit-log": {
      view: "views/audit-log.html",
      controller: "audit-log",
      nav: "audit-log",
      title: "Audit Log",
      subtitle: "Immutable activity audit trail and security event ledger"
    },
    "audit-event-detail": {
      view: "views/audit-event-detail.html",
      controller: "audit-event-detail",
      nav: "audit-log",
      title: "Audit Event Details",
      subtitle: "Security event forensic inspection and change trace"
    },
    "companies": {
      view: "views/companies.html",
      controller: "companies",
      nav: "companies",
      title: "Companies Management",
      subtitle: "Multi-tenant tenant management, company workspaces, and isolation"
    },
    "company-detail": {
      view: "views/company-detail.html",
      controller: "company-detail",
      nav: "companies",
      title: "Company Workspace",
      subtitle: "Company profile, feature module licenses, and user access"
    },
    "users-roles": {
      view: "views/users-roles.html",
      controller: "users-roles",
      nav: "users-roles",
      title: "Users & Roles",
      subtitle: "System access privileges, RBAC role definitions, and user directories"
    },
    "user-detail": {
      view: "views/user-detail.html",
      controller: "user-detail",
      nav: "users-roles",
      title: "User Profile & Access",
      subtitle: "User credentials, assigned roles, and company affiliations"
    },
    "role-detail": {
      view: "views/role-detail.html",
      controller: "role-detail",
      nav: "users-roles",
      title: "Role & Permissions",
      subtitle: "Granular capability matrix and security role specifications"
    },
    "settings": {
      view: "views/settings.html",
      controller: "settings",
      nav: "settings",
      title: "Settings",
      subtitle: "Global accounting policies, system preferences, and security configurations"
    }
  };

  // Authoritative route classifications
  const PLATFORM_ROUTES = new Set([
    "companies",
    "company-detail",
    "users-roles",
    "user-detail",
    "role-detail",
    "settings",
    "audit-log"
  ]);

  const COMPANY_SCOPED_ROUTES = new Set([
    "dashboard",
    "bank-accounts",
    "upload-statement",
    "statement-imports",
    "statement-import-detail",
    "transactions",
    "transaction-detail",
    "transaction-audit-detail",
    "review-queue",
    "review-detail",
    "classification-rules",
    "classification-rule-detail",
    "contacts-merchants",
    "contact-detail",
    "chart-of-accounts",
    "account-detail",
    "import-summary",
    "import-summary-detail",
    "audit-event-detail"
  ]);

  function escapeHtml(str) {
    if (!str) return "";
    return String(str)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#039;");
  }

  async function renderCompanyRequiredState(container, routeKey, config) {
    let hasCompanies = true;
    try {
      const token = typeof Auth !== "undefined" ? Auth.getAccessToken() : null;
      if (token) {
        const base = typeof API_BASE_URL !== "undefined" ? API_BASE_URL : "http://127.0.0.1:8000/api/v1";
        const res = await fetch(`${base}/companies?is_active=true`, {
          headers: { "Authorization": `Bearer ${token}` }
        });
        if (res.ok) {
          const comps = await res.json();
          if (Array.isArray(comps) && comps.length === 0) {
            hasCompanies = false;
          }
        }
      }
    } catch (_) {}

    if (!hasCompanies) {
      container.innerHTML = `
        <div style="background:#fff;border:1px solid var(--border,#e4e7ec);border-radius:12px;padding:48px 24px;text-align:center;max-width:640px;margin:40px auto;box-shadow:var(--shadow,0 1px 3px rgba(16,24,40,.06));">
          <div style="width:56px;height:56px;border-radius:28px;background:#eff6ff;color:var(--blue,#2563eb);display:inline-flex;align-items:center;justify-content:center;margin-bottom:16px;">
            <span class="material-symbols-outlined" style="font-size:28px;">business</span>
          </div>
          <h2 style="font-size:20px;font-weight:700;margin:0 0 8px;color:var(--text,#172033);">No company has been created yet.</h2>
          <p style="font-size:13px;color:var(--muted,#667085);margin:0 0 24px;line-height:1.5;">
            Create your first company to begin using the accounting system.
          </p>
          <a href="#/companies" class="btn primary" style="min-height:38px;padding:8px 18px;display:inline-flex;align-items:center;gap:8px;font-size:13px;font-weight:600;border-radius:8px;text-decoration:none;">
            <span class="material-symbols-outlined" style="font-size:18px;">add_business</span>Create Company
          </a>
        </div>
      `;
      return;
    }

    const sectionName = config.title || "accounting data";
    container.innerHTML = `
      <div style="background:#fff;border:1px solid var(--border,#e4e7ec);border-radius:12px;padding:48px 24px;text-align:center;max-width:640px;margin:40px auto;box-shadow:var(--shadow,0 1px 3px rgba(16,24,40,.06));">
        <div style="width:56px;height:56px;border-radius:28px;background:#eff6ff;color:var(--blue,#2563eb);display:inline-flex;align-items:center;justify-content:center;margin-bottom:16px;">
          <span class="material-symbols-outlined" style="font-size:28px;">domain</span>
        </div>
        <h2 style="font-size:20px;font-weight:700;margin:0 0 8px;color:var(--text,#172033);">No company selected</h2>
        <p style="font-size:13px;color:var(--muted,#667085);margin:0 0 24px;line-height:1.5;">
          Select a company workspace before accessing ${escapeHtml(sectionName.toLowerCase())}.
        </p>
        <div style="display:flex;align-items:center;justify-content:center;gap:12px;flex-wrap:wrap;">
          <button id="routerSelectCompanyBtn" class="btn primary" type="button" style="min-height:38px;padding:8px 18px;display:inline-flex;align-items:center;gap:8px;font-size:13px;font-weight:600;border-radius:8px;cursor:pointer;">
            <span class="material-symbols-outlined" style="font-size:18px;">domain</span>Select Company
          </button>
          <a href="#/companies" class="btn secondary" style="min-height:38px;padding:8px 18px;display:inline-flex;align-items:center;gap:8px;font-size:13px;font-weight:600;border-radius:8px;text-decoration:none;">
            <span class="material-symbols-outlined" style="font-size:18px;">arrow_forward</span>Go to Companies
          </a>
        </div>
      </div>
    `;

    const selectBtn = document.getElementById("routerSelectCompanyBtn");
    if (selectBtn) {
      selectBtn.addEventListener("click", () => {
        if (window.AppShell && typeof window.AppShell.openCompanySelectorModal === "function") {
          window.AppShell.openCompanySelectorModal();
        } else {
          window.location.hash = "#/companies";
        }
      });
    }
  }

  let activeController = null;
  let isNavigating = false;

  /**
   * Parse the current hash and return route key and parameters.
   */
  function parseCurrentHash() {
    let hash = window.location.hash || "";
    if (hash.startsWith("#")) hash = hash.substring(1);
    if (hash.startsWith("/")) hash = hash.substring(1);

    if (!hash) {
      return { routeKey: "dashboard", params: {} };
    }

    const [pathPart, queryPart] = hash.split("?");
    const params = {};
    if (queryPart) {
      const q = new URLSearchParams(queryPart);
      q.forEach((val, key) => {
        params[key] = val;
      });
    }

    const cleanPath = pathPart.replace(/^\/+|\/+$/g, "");
    const segments = cleanPath.split("/").filter(Boolean);

    if (segments.length === 0) {
      return { routeKey: "dashboard", params };
    }

    // Detail route matching
    if (segments[0] === "statement-imports" && segments[1]) {
      return { routeKey: "statement-import-detail", params: { ...params, id: segments[1] } };
    }
    if (segments[0] === "companies" && segments[1]) {
      return { routeKey: "company-detail", params: { ...params, id: segments[1] } };
    }
    if (segments[0] === "transactions" && segments[1] && segments[2] === "audit") {
      return { routeKey: "transaction-audit-detail", params: { ...params, id: segments[1] } };
    }
    if (segments[0] === "transactions" && segments[1]) {
      return { routeKey: "transaction-detail", params: { ...params, id: segments[1] } };
    }
    if (segments[0] === "review-queue" && segments[1]) {
      return { routeKey: "review-detail", params: { ...params, id: segments[1] } };
    }
    if (segments[0] === "classification-rules" && segments[1]) {
      return { routeKey: "classification-rule-detail", params: { ...params, id: segments[1] } };
    }
    if (segments[0] === "contacts-merchants" && segments[1]) {
      return { routeKey: "contact-detail", params: { ...params, id: segments[1] } };
    }
    if (segments[0] === "chart-of-accounts" && segments[1]) {
      return { routeKey: "account-detail", params: { ...params, id: segments[1] } };
    }
    if (segments[0] === "import-summary" && segments[1]) {
      return { routeKey: "import-summary-detail", params: { ...params, id: segments[1] } };
    }
    if (segments[0] === "audit-log" && segments[1]) {
      return { routeKey: "audit-event-detail", params: { ...params, id: segments[1] } };
    }
    if (segments[0] === "users-roles") {
      if (segments[1] === "user" && segments[2]) {
        return { routeKey: "user-detail", params: { ...params, id: segments[2] } };
      }
      if (segments[1] === "role" && segments[2]) {
        return { routeKey: "role-detail", params: { ...params, id: segments[2] } };
      }
    }

    if (ROUTE_CONFIGS[segments[0]]) {
      return { routeKey: segments[0], params };
    }

    // Default to dashboard if unrecognized
    return { routeKey: "dashboard", params };
  }

  /**
   * Dynamically loads a page controller script if not already loaded.
   */
  function loadControllerScript(controllerName) {
    if (window.PageControllers && window.PageControllers[controllerName]) {
      return Promise.resolve(window.PageControllers[controllerName]);
    }

    return new Promise((resolve) => {
      const selector = `script[data-controller="${controllerName}"]`;
      const existing = document.querySelector(selector);
      if (existing) {
        resolve(window.PageControllers ? window.PageControllers[controllerName] : null);
        return;
      }

      const script = document.createElement("script");
      script.src = `assets/js/pages/${controllerName}.js?_v=${Date.now()}`;
      script.setAttribute("data-controller", controllerName);
      script.onload = () => {
        resolve(window.PageControllers ? window.PageControllers[controllerName] : null);
      };
      script.onerror = () => {
        console.warn(`[Router] Could not load page controller for ${controllerName}`);
        resolve(null);
      };
      document.body.appendChild(script);
    });
  }

  /**
   * Main route change dispatcher.
   */
  async function handleRouteChange() {
    if (isNavigating) return;
    isNavigating = true;

    try {
      // Authoritative auth & AppContext verification before page rendering
      if (typeof Auth !== "undefined" && typeof Auth.ensureAuthContext === "function") {
        await Auth.ensureAuthContext();
      }

      if (typeof Auth !== "undefined" && typeof Auth.isAuthenticated === "function") {
        if (!Auth.isAuthenticated()) {
          window.location.replace("login.html");
          return;
        }
      }

      const { routeKey, params } = parseCurrentHash();
      window._currentRouteParams = params || {};
      window._currentRouteParamId = params && params.id ? params.id : null;
      const config = ROUTE_CONFIGS[routeKey] || ROUTE_CONFIGS["dashboard"];

      // Destroy previously active controller
      if (activeController && typeof activeController.destroy === "function") {
        try {
          activeController.destroy();
        } catch (err) {
          console.warn("[Router] Controller destroy error:", err);
        }
        activeController = null;
      }

      const container = document.getElementById("pageContent");
      if (!container) {
        console.error("[Router] Container #pageContent not found in DOM");
        return;
      }

      // CENTRAL COMPANY GUARD:
      // Verify active company context for company-scoped routes
      const isCompanyScoped = COMPANY_SCOPED_ROUTES.has(routeKey);
      const activeCompanyId = (typeof Auth !== "undefined" && typeof Auth.getActiveCompanyId === "function")
        ? Auth.getActiveCompanyId()
        : (window.AppContext?.currentCompanyId ?? null);

      if (isCompanyScoped && !activeCompanyId) {
        // Update topbar title and subtitle
        const topTitleEl = document.getElementById("topbarPageTitle");
        const topSubtitleEl = document.getElementById("topbarSubtitle");
        if (topTitleEl && config.title) topTitleEl.textContent = config.title;
        if (topSubtitleEl) topSubtitleEl.textContent = "Company workspace required";

        // Synchronize active navigation element
        const navTarget = config.nav || routeKey;
        document.body.setAttribute("data-page", navTarget);
        if (window.AppShell && typeof window.AppShell.updateActive === "function") {
          window.AppShell.updateActive();
        }

        // Render company required state and stop execution (prevent controller execution / API calls)
        await renderCompanyRequiredState(container, routeKey, config);
        window.scrollTo(0, 0);
        return;
      }

      // Fetch view HTML with cache: "no-cache" to prevent stale template cache
      const response = await fetch(config.view, { cache: "no-cache" });
      if (!response.ok) {
        throw new Error(`Failed to load view template: ${config.view} (${response.status})`);
      }
      const viewHtml = await response.text();

      // Render view inside #pageContent
      container.innerHTML = viewHtml;

      // Update topbar page title and subtitle (shell remains unchanged)
      const topTitleEl = document.getElementById("topbarPageTitle");
      const topSubtitleEl = document.getElementById("topbarSubtitle");
      if (topTitleEl && config.title) {
        topTitleEl.textContent = config.title;
      }
      if (topSubtitleEl && config.subtitle) {
        topSubtitleEl.textContent = config.subtitle;
      }

      // Update active nav and data-page attribute for shell synchronization
      const navTarget = config.nav || routeKey;
      document.body.setAttribute("data-page", navTarget);

      if (window.AppShell && typeof window.AppShell.updateActive === "function") {
        window.AppShell.updateActive();
      }

      // Load controller and initialize
      const controller = await loadControllerScript(config.controller);
      activeController = controller;

      if (controller && typeof controller.init === "function") {
        try {
          await controller.init(params);
        } catch (err) {
          console.error(`[Router] Error initializing controller for ${routeKey}:`, err);
        }
      }

      // Scroll to top
      window.scrollTo(0, 0);
    } catch (err) {
      console.error("[Router] Route error:", err);
      const container = document.getElementById("pageContent");
      if (container) {
        container.innerHTML = `
          <div style="text-align:center;padding:48px 20px;max-width:540px;margin:40px auto;background:#fff;border-radius:12px;border:1px solid #e4e7ec;box-shadow:0 1px 3px rgba(16,24,40,.06);">
            <span class="material-symbols-outlined" style="font-size:48px;color:#ef4444;display:block;margin-bottom:12px;">error_outline</span>
            <h2 style="font-size:18px;margin:0 0 8px;color:#172033;">Error Loading Page</h2>
            <p style="font-size:13px;color:#667085;margin:0 0 20px;line-height:1.5;">${err.message || "An unexpected error occurred while loading this view."}</p>
            <a href="#/dashboard" class="btn primary" style="display:inline-flex;align-items:center;gap:6px;padding:8px 16px;border-radius:8px;background:#111827;color:#fff;text-decoration:none;font-weight:600;font-size:12px;">
              <span class="material-symbols-outlined" style="font-size:16px;">arrow_back</span> Return to Dashboard
            </a>
          </div>
        `;
      }
    } finally {
      isNavigating = false;
    }
  }

  /**
   * Global click interceptor to prevent full-page navigation for internal SPA routes.
   */
  function initClickInterceptor() {
    document.addEventListener("click", (e) => {
      const link = e.target.closest("a");
      if (!link) return;

      const href = link.getAttribute("href");
      if (!href) return;

      // Handle sidebar data-nav links
      const dataNav = link.getAttribute("data-nav");
      if (dataNav && (!href.startsWith("#") || href === "#")) {
        e.preventDefault();
        window.location.hash = "#/" + dataNav;
        return;
      }

      // Handle relative .html links to keep SPA experience without reloading
      if (
        href.endsWith(".html") &&
        !href.startsWith("http://") &&
        !href.startsWith("https://") &&
        !href.startsWith("//")
      ) {
        const pageName = href.replace(".html", "").split("?")[0].split("#")[0];
        if (ROUTE_CONFIGS[pageName]) {
          e.preventDefault();
          const queryPart = href.includes("?") ? "?" + href.split("?")[1] : "";
          window.location.hash = "#/" + pageName + queryPart;
          return;
        }
      }
    });
  }

  /**
   * Router initialization entry point.
   */
  function initRouter() {
    initClickInterceptor();
    window.addEventListener("hashchange", handleRouteChange);

    // Initial route handling
    if (!window.location.hash || window.location.hash === "#" || window.location.hash === "#/") {
      window.location.hash = "#/dashboard";
    } else {
      handleRouteChange();
    }
  }

  // Self-initialize on DOM ready
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", initRouter);
  } else {
    initRouter();
  }

  window.Router = {
    navigate(route) {
      window.location.hash = route.startsWith("#") ? route : "#/" + route;
    },
    getCurrentRoute: parseCurrentHash,
    reload: handleRouteChange
  };
})();
