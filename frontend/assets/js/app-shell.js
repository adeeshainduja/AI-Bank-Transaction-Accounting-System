/**
 * Standard Master Application Shell Controller (app-shell.js)
 * Provides consistent sidebar, topbar, active states, mobile drawer, and review badge loading.
 */

(function () {
  "use strict";

  const PAGE_MAP = {
    "dashboard": "dashboard",
    "bank-accounts": "bank-accounts",
    "upload-statement": "upload-statement",
    "statement-imports": "statement-imports",
    "statement-import-detail": "statement-imports",
    "transactions": "transactions",
    "transaction-detail": "transactions",
    "transaction-audit-detail": "transactions",
    "review-queue": "review-queue",
    "review-detail": "review-queue",
    "classification-rules": "classification-rules",
    "classification-rule-detail": "classification-rules",
    "contacts-merchants": "contacts-merchants",
    "contact-detail": "contacts-merchants",
    "chart-of-accounts": "chart-of-accounts",
    "account-detail": "chart-of-accounts",
    "import-summary": "import-summary",
    "import-summary-detail": "import-summary",
    "audit-log": "audit-log",
    "audit-event-detail": "audit-log",
    "companies": "companies",
    "company-detail": "companies",
    "users-roles": "users-roles",
    "user-detail": "users-roles",
    "role-detail": "users-roles",
    "settings": "settings"
  };

  /**
   * Determine the current page identifier from data-page or location path.
   */
  function getCurrentPageKey() {
    const bodyPage = document.body.getAttribute("data-page");
    if (bodyPage && PAGE_MAP[bodyPage]) {
      return PAGE_MAP[bodyPage];
    }
    const path = window.location.pathname.split("/").pop().replace(".html", "") || "dashboard";
    return PAGE_MAP[path] || path;
  }

  /**
   * Highlight the active sidebar navigation item.
   */
  function updateActiveNavigation() {
    const activeKey = getCurrentPageKey();
    const navLinks = document.querySelectorAll(".sidebar .nav-link[data-nav], #sidebar .nav-link[data-nav]");
    navLinks.forEach((link) => {
      const targetNav = link.getAttribute("data-nav");
      if (targetNav === activeKey) {
        link.classList.add("active");
      } else {
        link.classList.remove("active");
      }
    });
  }

  /**
   * Initialize mobile drawer and backdrop controls.
   */
  function initMobileMenu() {
    let backdrop = document.querySelector(".sidebar-backdrop");
    if (!backdrop) {
      backdrop = document.createElement("div");
      backdrop.className = "sidebar-backdrop";
      document.body.appendChild(backdrop);
    }

    const sidebar = document.getElementById("sidebar") || document.querySelector(".sidebar");
    const menuBtn = document.getElementById("menuBtn") || document.querySelector(".mobile-menu, .mobile-menu-btn");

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

  /**
   * Initialize global keyboard shortcut (Ctrl/Cmd + K) for search fields.
   */
  function initGlobalKeyboard() {
    window.addEventListener("keydown", (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        const searchInput =
          document.getElementById("globalSearchInput") ||
          document.getElementById("search") ||
          document.querySelector(".top-search input, .topbar-search input");
        if (searchInput) {
          e.preventDefault();
          searchInput.focus();
          if (searchInput.select) searchInput.select();
        }
      }
    });
  }

  /**
   * Fetch and display the actual pending Review Queue count from the backend.
   */
  async function loadReviewQueueBadge() {
    const badgeElements = document.querySelectorAll("#reviewQueueBadge, #navReviewBadge, .nav-badge[data-badge='review']");
    if (!badgeElements.length) return;

    try {
      const baseUrl = typeof API_BASE_URL !== "undefined" ? API_BASE_URL : "http://127.0.0.1:8000/api/v1";
      const res = await fetch(`${baseUrl}/reviews?status=PENDING&limit=500`, {
        headers: { "Accept": "application/json" }
      });
      if (res.ok) {
        const data = await res.json();
        const count = Array.isArray(data) ? data.length : 0;
        badgeElements.forEach((el) => {
          if (count > 0) {
            el.textContent = count > 99 ? "99+" : String(count);
            el.style.display = "inline-flex";
          } else {
            el.textContent = "";
            el.style.display = "none";
          }
        });
      }
    } catch (_) {
      // Graceful fallback: hide badge on network/offline error
    }
  }

  /**
   * Main shell initialization routine.
   */
  function initShell() {
    updateActiveNavigation();
    initMobileMenu();
    initGlobalKeyboard();
    loadReviewQueueBadge();
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", initShell);
  } else {
    initShell();
  }

  window.AppShell = {
    refreshBadge: loadReviewQueueBadge,
    updateActive: updateActiveNavigation
  };
})();
