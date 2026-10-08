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

    getCurrentUser() {
      try {
        const raw = localStorage.getItem(STORAGE_KEYS.CURRENT_USER);
        return raw ? JSON.parse(raw) : null;
      } catch (_) {
        return null;
      }
    },

    getActiveCompanyId() {
      const stored = localStorage.getItem(STORAGE_KEYS.ACTIVE_COMPANY_ID);
      if (stored) return parseInt(stored, 10);
      const user = this.getCurrentUser();
      return user && user.company_id ? user.company_id : null;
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
      if (tokenData.access_token) {
        localStorage.setItem(STORAGE_KEYS.ACCESS_TOKEN, tokenData.access_token);
      }
      if (tokenData.refresh_token) {
        localStorage.setItem(STORAGE_KEYS.REFRESH_TOKEN, tokenData.refresh_token);
      }
      if (tokenData.company_id) {
        localStorage.setItem(STORAGE_KEYS.ACTIVE_COMPANY_ID, String(tokenData.company_id));
      }
      if (userData) {
        localStorage.setItem(STORAGE_KEYS.CURRENT_USER, JSON.stringify(userData));
      }
    },

    clearSession() {
      localStorage.removeItem(STORAGE_KEYS.ACCESS_TOKEN);
      localStorage.removeItem(STORAGE_KEYS.REFRESH_TOKEN);
      localStorage.removeItem(STORAGE_KEYS.CURRENT_USER);
      localStorage.removeItem(STORAGE_KEYS.ACTIVE_COMPANY_ID);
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
      // Fetch full profile and effective permissions
      await this.fetchCurrentUser();
      return data;
    },

    async fetchCurrentUser() {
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
      if (userData.company_id) {
        localStorage.setItem(STORAGE_KEYS.ACTIVE_COMPANY_ID, String(userData.company_id));
      } else {
        localStorage.removeItem(STORAGE_KEYS.ACTIVE_COMPANY_ID);
      }
      return userData;
    },

    async refreshToken() {
      const refresh = this.getRefreshToken();
      if (!refresh) return false;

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
      }
    },

    async switchCompany(newCompanyId) {
      const token = this.getAccessToken();
      const res = await fetch(`${API_AUTH_BASE}/switch-company`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Authorization": `Bearer ${token}`
        },
        body: JSON.stringify({ company_id: newCompanyId })
      });

      if (!res.ok) {
        const err = await res.json();
        throw new Error(err.message || err.detail || "Unable to switch company");
      }

      const data = await res.json();
      this.setSession(data);
      await this.fetchCurrentUser();
      window.location.reload();
    },

    async logout() {
      const refresh = this.getRefreshToken();
      if (refresh) {
        try {
          await fetch(`${API_AUTH_BASE}/logout`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ refresh_token: refresh })
          });
        } catch (_) {}
      }
      this.clearSession();
      window.location.href = "login.html";
    },

    /**
     * Enforce client-side route protection. Redirects to login.html if unauthenticated,
     * or 403.html if user lacks permission for the current page.
     */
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

  // Run protection check as early as script loads
  Auth.enforcePageAccess();

  window.Auth = Auth;
})();
