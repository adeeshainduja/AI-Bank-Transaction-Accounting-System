/**
 * Authentication & Authorization Controller for AI Bank Transaction Accounting System.
 * Manages JWT tokens, current user, permission checking, company context, and routing.
 */

(function () {
  "use strict";

  const STORAGE_KEYS = {
    ACCESS_TOKEN: "ai_accounting_access_token",
    REFRESH_TOKEN: "ai_accounting_refresh_token",
    CURRENT_USER: "ai_accounting_user",
    ACTIVE_COMPANY_ID: "ai_accounting_company_id"
  };

  const API_AUTH_BASE = (typeof API_BASE_URL !== "undefined" ? API_BASE_URL : "http://127.0.0.1:8000/api/v1") + "/auth";

  // Route to required permission map
  const ROUTE_PERMISSIONS = {
    "dashboard": "dashboard.view",
    "bank-accounts": "bank_accounts.view",
    "upload-statement": "statements.upload",
    "statement-imports": "statements.view",
    "statement-import-detail": "statements.view",
    "transactions": "transactions.view",
    "transaction-detail": "transactions.view",
    "transaction-audit-detail": "transactions.view",
    "review-queue": "reviews.view",
    "review-detail": "reviews.view",
    "classification-rules": "rules.view",
    "classification-rule-detail": "rules.view",
    "contacts-merchants": "contacts.view",
    "contact-detail": "contacts.view",
    "chart-of-accounts": "coa.view",
    "account-detail": "coa.view",
    "import-summary": "statements.view",
    "import-summary-detail": "statements.view",
    "audit-log": "audit.view",
    "audit-event-detail": "audit.view",
    "companies": "companies.view",
    "company-detail": "companies.view",
    "users-roles": "users.view",
    "user-detail": "users.view",
    "settings": "system.settings"
  };

  const Auth = {
    getAccessToken() {
      return localStorage.getItem(STORAGE_KEYS.ACCESS_TOKEN);
    },

    getRefreshToken() {
      return localStorage.getItem(STORAGE_KEYS.REFRESH_TOKEN);
    },

    isLoggingOut: false,

    getCurrentUser() {
      if (window.AppContext && window.AppContext.user) {
        return window.AppContext.user;
      }
      if (!this.getAccessToken()) {
        return null;
      }
      try {
        const raw = localStorage.getItem(STORAGE_KEYS.CURRENT_USER);
        const parsed = raw ? JSON.parse(raw) : null;
        if (parsed && window.AppContext && !window.AppContext.user) {
          window.AppContext.user = parsed.user || parsed;
        }
        return parsed;
      } catch (_) {
        return null;
      }
    },

    getActiveCompanyId() {
      let id = window.AppContext?.currentCompanyId;

      if (id === null || id === undefined || id === "") {
        const stored = localStorage.getItem(STORAGE_KEYS.ACTIVE_COMPANY_ID) || sessionStorage.getItem(STORAGE_KEYS.ACTIVE_COMPANY_ID);
        if (stored) {
          id = stored;
        }
      }

      if (id === null || id === undefined || id === "") {
        return null;
      }

      const parsed = Number(id);
      return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
    },

    isAuthenticated() {
      return !!this.getAccessToken();
    },

    hasPermission(permissionKey) {
      const user = this.getCurrentUser();
      if (!user) return false;
      if (user.is_super_admin) return true;
      if (!Array.isArray(user.permissions)) return false;
      return user.permissions.includes(permissionKey);
    },

    setSession(tokenData, userData = null) {
      if (tokenData && tokenData.access_token) {
        localStorage.setItem(STORAGE_KEYS.ACCESS_TOKEN, tokenData.access_token);
      }
      if (tokenData && tokenData.refresh_token) {
        localStorage.setItem(STORAGE_KEYS.REFRESH_TOKEN, tokenData.refresh_token);
      }
      if (userData) {
        localStorage.setItem(STORAGE_KEYS.CURRENT_USER, JSON.stringify(userData));
        if (userData.current_company && userData.current_company.id) {
          localStorage.setItem(STORAGE_KEYS.ACTIVE_COMPANY_ID, String(userData.current_company.id));
          sessionStorage.setItem(STORAGE_KEYS.ACTIVE_COMPANY_ID, String(userData.current_company.id));
        } else if (!userData.is_super_admin) {
          localStorage.removeItem(STORAGE_KEYS.ACTIVE_COMPANY_ID);
          sessionStorage.removeItem(STORAGE_KEYS.ACTIVE_COMPANY_ID);
        }
        if (window.AppContext) {
          window.AppContext.user = userData.user || userData;
          window.AppContext.isSuperAdmin = !!userData.is_super_admin;
          window.AppContext.currentCompany = userData.current_company ?? null;
          window.AppContext.currentCompanyId = userData.current_company?.id ?? null;
          window.AppContext.companyTimezone = userData.company_timezone || userData.current_company?.timezone || null;
          window.AppContext.permissions = Array.isArray(userData.permissions) ? userData.permissions : [];
          window.AppContext.companyModules = Array.isArray(userData.company_modules) ? userData.company_modules : [];
        }
      }
    },

    clearSession() {
      localStorage.removeItem(STORAGE_KEYS.ACCESS_TOKEN);
      localStorage.removeItem(STORAGE_KEYS.REFRESH_TOKEN);
      localStorage.removeItem(STORAGE_KEYS.CURRENT_USER);
      localStorage.removeItem(STORAGE_KEYS.ACTIVE_COMPANY_ID);
      sessionStorage.removeItem(STORAGE_KEYS.ACTIVE_COMPANY_ID);
      _authContextPromise = null;
      if (window.AppContext) {
        window.AppContext.user = null;
        window.AppContext.isSuperAdmin = false;
        window.AppContext.currentCompany = null;
        window.AppContext.currentCompanyId = null;
        window.AppContext.permissions = [];
        window.AppContext.companyModules = [];
      }
    },

    async login(email, password) {
      const res = await fetch(`${API_AUTH_BASE}/login`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, password })
      });

      const data = await res.json();
      if (!res.ok) {
        const errorMsg = data.message || data.detail || "Login failed.";
        throw new Error(errorMsg);
      }

      this.setSession(data);
      // Fetch profile and effective permissions
      const userData = await this.fetchCurrentUser();
      if (userData && userData.is_super_admin) {
        // Platform Super Admin starts in Platform Administration mode without active company context
        localStorage.removeItem(STORAGE_KEYS.ACTIVE_COMPANY_ID);
        sessionStorage.removeItem(STORAGE_KEYS.ACTIVE_COMPANY_ID);
        if (window.AppContext) {
          window.AppContext.currentCompany = null;
          window.AppContext.currentCompanyId = null;
        }
      }
      return data;
    },

    async fetchCurrentUser() {
      if (this.isLoggingOut) return null;
      const token = this.getAccessToken();
      if (!token) return null;

      const headers = {
        "Authorization": `Bearer ${token}`
      };
      const companyId = this.getActiveCompanyId();
      if (companyId) {
        headers["X-Company-ID"] = String(companyId);
      }

      const res = await fetch(`${API_AUTH_BASE}/me`, { headers });
      if (!res.ok) {
        if (res.status === 401) {
          if (this.isLoggingOut) {
            this.clearSession();
            return null;
          }
          const refreshed = await this.refreshToken();
          if (refreshed) {
            return this.fetchCurrentUser();
          } else {
            this.clearSession();
            return null;
          }
        }
        return null;
      }

      const userData = await res.json();
      localStorage.setItem(STORAGE_KEYS.CURRENT_USER, JSON.stringify(userData));

      if (window.AppContext) {
        window.AppContext.user = userData.user || userData;
        window.AppContext.isSuperAdmin = !!userData.is_super_admin;
        window.AppContext.permissions = Array.isArray(userData.permissions) ? userData.permissions : [];
        window.AppContext.companyModules = Array.isArray(userData.company_modules) ? userData.company_modules : [];
      }

      if (userData.current_company && userData.current_company.id) {
        localStorage.setItem(STORAGE_KEYS.ACTIVE_COMPANY_ID, String(userData.current_company.id));
        sessionStorage.setItem(STORAGE_KEYS.ACTIVE_COMPANY_ID, String(userData.current_company.id));
        if (window.AppContext) {
          window.AppContext.currentCompany = userData.current_company;
          window.AppContext.currentCompanyId = userData.current_company.id;
          window.AppContext.companyTimezone = userData.company_timezone || userData.current_company?.timezone || null;
        }
      } else if (!userData.is_super_admin) {
        localStorage.removeItem(STORAGE_KEYS.ACTIVE_COMPANY_ID);
        sessionStorage.removeItem(STORAGE_KEYS.ACTIVE_COMPANY_ID);
        if (window.AppContext) {
          window.AppContext.currentCompany = null;
          window.AppContext.currentCompanyId = null;
        }
      }

      return userData;
    },

    _isRefreshing: false,

    async refreshToken() {
      if (this.isLoggingOut || this._isRefreshing) return false;
      const refresh = this.getRefreshToken();
      if (!refresh) return false;

      this._isRefreshing = true;
      try {
        const res = await fetch(`${API_AUTH_BASE}/refresh`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ refresh_token: refresh })
        });
        if (!res.ok) {
          this.clearSession();
          return false;
        }
        const data = await res.json();
        this.setSession(data);
        return true;
      } catch (_) {
        this.clearSession();
        return false;
      } finally {
        this._isRefreshing = false;
      }
    },

    /**
     * Resolves the active company context distinguishing 3 states:
     * - CASE 1: 0 companies in DB -> { status: "NO_COMPANIES", companies: [] }
     * - CASE 2: No active company selected -> { status: "NO_COMPANY_SELECTED", companies }
     * - CASE 3: Active company already selected and valid -> { status: "RESOLVED", companyId, company }
     */
    async resolveCompanyContext() {
      const token = this.getAccessToken();
      if (!token) return { status: "UNAUTHENTICATED" };

      const user = this.getCurrentUser();
      const isSuperAdmin = user ? !!user.is_super_admin : (window.AppContext?.isSuperAdmin ?? false);

      let storedId = this.getActiveCompanyId();

      // Normal company user tied to user.company_id
      if (!isSuperAdmin && user && user.company_id) {
        storedId = user.company_id;
      }

      // Fetch active accessible companies to validate
      let companies = [];
      try {
        const headers = { "Authorization": `Bearer ${token}` };
        const base = typeof API_BASE_URL !== "undefined" ? API_BASE_URL : "http://127.0.0.1:8000/api/v1";
        const res = await fetch(`${base}/companies?is_active=true`, { headers });
        if (!res.ok) {
          return { status: "ERROR", message: "Unable to load company information." };
        }
        companies = await res.json();
        if (!Array.isArray(companies)) {
          return { status: "ERROR", message: "Unable to load company information." };
        }
      } catch (err) {
        console.error("[Auth] Failed to fetch accessible companies:", err);
        return { status: "ERROR", message: err.message || "Unable to load company information." };
      }

      // Case 1: No active companies exist in the system
      if (companies.length === 0) {
        localStorage.removeItem(STORAGE_KEYS.ACTIVE_COMPANY_ID);
        sessionStorage.removeItem(STORAGE_KEYS.ACTIVE_COMPANY_ID);
        if (window.AppContext) {
          window.AppContext.currentCompanyId = null;
          window.AppContext.currentCompany = null;
        }
        return { status: "NO_COMPANIES", companies: [] };
      }

      // Case 3: Stored company ID is present - validate that it actually exists and is active
      if (storedId) {
        const matched = companies.find(c => c.id === storedId && c.is_active);
        if (matched) {
          if (!window.AppContext?.currentCompany || window.AppContext?.currentCompanyId !== matched.id) {
            if (window.AppContext) {
              window.AppContext.currentCompanyId = matched.id;
              window.AppContext.currentCompany = matched;
            }
          }
          return { status: "RESOLVED", companyId: matched.id, company: matched };
        } else {
          // Stored ID is stale/invalid/inactive! Clear ONLY stale company key.
          console.warn(`[Auth] Stored company ID ${storedId} is invalid or inactive. Clearing stale context.`);
          localStorage.removeItem(STORAGE_KEYS.ACTIVE_COMPANY_ID);
          sessionStorage.removeItem(STORAGE_KEYS.ACTIVE_COMPANY_ID);
          if (window.AppContext) {
            window.AppContext.currentCompanyId = null;
            window.AppContext.currentCompany = null;
          }
          storedId = null;
        }
      }

      // Case 2: No active company currently selected (Never auto-select silently)
      return { status: "NO_COMPANY_SELECTED", companies };
    },

    /**
     * Explicitly enter a company workspace.
     */
    async enterCompanyWorkspace(company) {
      if (!company || !company.id) return;
      const cid = Number(company.id);
      localStorage.setItem(STORAGE_KEYS.ACTIVE_COMPANY_ID, String(cid));
      sessionStorage.setItem(STORAGE_KEYS.ACTIVE_COMPANY_ID, String(cid));

      if (window.AppContext) {
        window.AppContext.currentCompanyId = cid;
        window.AppContext.currentCompany = company;
        if (company.timezone) {
          window.AppContext.companyTimezone = company.timezone;
        }
      }

      // Notify backend switch-company to synchronize active company in token claims
      try {
        const token = this.getAccessToken();
        if (token) {
          const res = await fetch(`${API_AUTH_BASE}/switch-company`, {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              "Authorization": `Bearer ${token}`
            },
            body: JSON.stringify({ company_id: cid })
          });
          if (res.ok) {
            const tokenData = await res.json();
            if (tokenData.access_token) {
              localStorage.setItem(STORAGE_KEYS.ACCESS_TOKEN, tokenData.access_token);
            }
          }
        }
      } catch (e) {
        console.warn("[Auth] switch-company notification warning:", e);
      }

      // Update topbar display & sync exit workspace controls
      if (window.AppShell && typeof window.AppShell.syncTopbarCompanyContext === "function") {
        window.AppShell.syncTopbarCompanyContext();
      } else {
        const compEl = document.getElementById("topbarCompanyName");
        if (compEl) compEl.textContent = company.name;
        const exitBtn = document.getElementById("topbarExitWorkspaceBtn");
        if (exitBtn) exitBtn.style.display = "inline-flex";
      }

      // Refresh sidebar review badge for newly selected company
      if (window.AppShell && typeof window.AppShell.loadReviewQueueBadge === "function") {
        window.AppShell.loadReviewQueueBadge();
      }

      // Navigate to dashboard
      window.location.hash = "#/dashboard";
    },

    /**
     * Set active company context (alias to enterCompanyWorkspace).
     */
    async setActiveCompany(company) {
      return this.enterCompanyWorkspace(company);
    },

    /**
     * Explicitly exit the company workspace and return to Platform Administration mode.
     */
    async exitCompanyWorkspace() {
      // Clear ONLY active company context
      localStorage.removeItem(STORAGE_KEYS.ACTIVE_COMPANY_ID);
      sessionStorage.removeItem(STORAGE_KEYS.ACTIVE_COMPANY_ID);

      if (window.AppContext) {
        window.AppContext.currentCompanyId = null;
        window.AppContext.currentCompany = null;
      }

      // Notify backend switch-company to return to platform scope
      try {
        const token = this.getAccessToken();
        if (token) {
          const res = await fetch(`${API_AUTH_BASE}/switch-company`, {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              "Authorization": `Bearer ${token}`
            },
            body: JSON.stringify({ company_id: null })
          });
          if (res.ok) {
            const tokenData = await res.json();
            if (tokenData.access_token) {
              localStorage.setItem(STORAGE_KEYS.ACCESS_TOKEN, tokenData.access_token);
            }
          }
        }
      } catch (e) {
        console.warn("[Auth] switch-company (platform) notification warning:", e);
      }

      // Update topbar display
      if (window.AppShell && typeof window.AppShell.syncTopbarCompanyContext === "function") {
        window.AppShell.syncTopbarCompanyContext();
      } else {
        const compEl = document.getElementById("topbarCompanyName");
        if (compEl) compEl.textContent = "Platform Administration";
        const exitBtn = document.getElementById("topbarExitWorkspaceBtn");
        if (exitBtn) exitBtn.style.display = "none";
      }

      // Clear sidebar review queue badge in Platform Administration mode
      if (window.AppShell && typeof window.AppShell.loadReviewQueueBadge === "function") {
        window.AppShell.loadReviewQueueBadge();
      }

      // Return to Companies page or re-render
      window.location.hash = "#/companies";
    },

    async switchCompany(newCompanyId) {
      const token = this.getAccessToken();
      const cid = (newCompanyId !== null && newCompanyId !== undefined && newCompanyId !== "" && newCompanyId !== "platform") ? parseInt(newCompanyId, 10) : null;
      const res = await fetch(`${API_AUTH_BASE}/switch-company`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Authorization": `Bearer ${token}`
        },
        body: JSON.stringify({ company_id: cid })
      });

      if (!res.ok) {
        const err = await res.json();
        throw new Error(err.message || err.detail || "Unable to switch company");
      }

      const data = await res.json();
      this.setSession(data);
      if (cid) {
        localStorage.setItem(STORAGE_KEYS.ACTIVE_COMPANY_ID, String(cid));
        sessionStorage.setItem(STORAGE_KEYS.ACTIVE_COMPANY_ID, String(cid));
      } else {
        localStorage.removeItem(STORAGE_KEYS.ACTIVE_COMPANY_ID);
        sessionStorage.removeItem(STORAGE_KEYS.ACTIVE_COMPANY_ID);
      }
      await this.fetchCurrentUser();
      window.location.reload();
    },

    async logout() {
      if (this.isLoggingOut) return;
      this.isLoggingOut = true;
      try {
        const refresh = this.getRefreshToken();
        if (refresh) {
          try {
            await fetch(`${API_AUTH_BASE}/logout`, {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ refresh_token: refresh })
            });
          } catch (backendErr) {
            console.warn("[Auth] Backend logout request failed:", backendErr);
          }
        }
      } catch (err) {
        console.warn("[Auth] Logout error:", err);
      } finally {
        this.clearSession();
        this.isLoggingOut = false;
        window.location.replace("login.html");
      }
    },

    enforcePageAccess() {
      const path = window.location.pathname.split("/").pop().replace(".html", "") || "dashboard";
      const publicPages = ["login", "403"];
      if (publicPages.includes(path)) {
        return;
      }

      if (!this.isAuthenticated()) {
        const returnUrl = encodeURIComponent(window.location.href);
        window.location.href = `login.html?redirect=${returnUrl}`;
        return;
      }

      const user = this.getCurrentUser();
      const requiredPerm = ROUTE_PERMISSIONS[path];
      if (requiredPerm && user && !user.is_super_admin) {
        if (!this.hasPermission(requiredPerm)) {
          window.location.href = `403.html?missing=${encodeURIComponent(requiredPerm)}`;
          return;
        }
      }
    }
  };

  let _authContextPromise = null;

  Auth.ensureAuthContext = function() {
    if (_authContextPromise) return _authContextPromise;
    _authContextPromise = (async () => {
      console.debug("[AUTH] ensureAuthContext:start");
      const token = Auth.getAccessToken();
      if (!token) {
        if (window.AppContext) {
          window.AppContext.user = null;
          window.AppContext.isSuperAdmin = false;
          window.AppContext.currentCompany = null;
          window.AppContext.currentCompanyId = null;
          window.AppContext.permissions = [];
          window.AppContext.companyModules = [];
        }
        return null;
      }
      try {
        const userData = await Auth.fetchCurrentUser();
        console.debug("[AUTH] ensureAuthContext:complete");
        return userData;
      } catch (e) {
        console.warn("[Auth] Failed to ensure auth context:", e);
        return null;
      } finally {
        _authContextPromise = null;
      }
    })();
    return _authContextPromise;
  };

  const AppContext = {
    user: null,
    isSuperAdmin: false,
    currentCompany: null,
    currentCompanyId: null,
    permissions: [],
    companyModules: []
  };

  window.Auth = Auth;
  window.AppContext = AppContext;
})();
