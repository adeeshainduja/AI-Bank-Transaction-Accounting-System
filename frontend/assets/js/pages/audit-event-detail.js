/**
 * Page Controller for audit-event-detail
 * Route: #audit-event-detail
 */

(function () {
  "use strict";

  let _activeCleanup = [];

  function registerCleanup(fn) {
    if (typeof fn === "function") _activeCleanup.push(fn);
  }

  // --- Original Page Logic Start ---
    let currentAuditData = null;

    async function initDetailGuard() {
      const _hashQuery = window.location.hash.includes("?") ? window.location.hash.split("?")[1] : "";
      const params = new URLSearchParams(_hashQuery || window.location.search);
      const recordId = (window._currentRouteParamId || (window._currentRouteParams && window._currentRouteParams.id) || params.get("id"));
      if (!recordId) {
        renderDetailEmptyState(".main", "No Audit Event Selected", "No audit event ID was provided or no record was selected.", "audit-log.html", "Return to Audit Log");
        return;
      }
      try {
        if (typeof apiGet === "function") {
          const data = await apiGet(`/audit-logs/${recordId}`);
          if (!data || !data.id) {
            renderDetailEmptyState(".main", "Audit Event Not Found", "No audit event record found with ID #" + recordId + " in the database.", "audit-log.html", "Return to Audit Log");
            return;
          }
          currentAuditData = data;
          const stripId = document.getElementById("stripEventId");
          if (stripId) stripId.textContent = `#${data.id}`;
          const crumbId = document.getElementById("crumbEventId");
          if (crumbId) crumbId.textContent = `Event #${data.id}`;
          const pagerCurr = document.getElementById("pagerCurrent");
          if (pagerCurr) pagerCurr.textContent = data.id;
          const stripComp = document.getElementById("stripCompany");
          if (stripComp) stripComp.textContent = data.company_name || (data.company_id ? `Company #${data.company_id}` : "Platform Global");
          const infoComp = document.getElementById("infoCompany");
          if (infoComp) infoComp.textContent = data.company_name || (data.company_id ? `Company #${data.company_id}` : "Platform Global");
        }
      } catch (err) {
        renderDetailEmptyState(".main", "Audit Event Not Found", "No audit event record found with ID #" + recordId + " in the database.", "audit-log.html", "Return to Audit Log");
      }
    }

    // Copy Helper
    function copyText(val) {
      navigator.clipboard.writeText(val).then(() => {
        showToast(`Copied ${val} to clipboard`);
      }).catch(() => {
        showToast(`Failed to copy to clipboard`, "warning");
      });
    }

    // Toast UI
    function showToast(msg, icon = "check_circle") {
      const toast = document.getElementById("toast");
      const msgEl = document.getElementById("toastMsg");
      const iconEl = document.getElementById("toastIcon");
      if (msgEl) msgEl.textContent = msg;
      if (iconEl) iconEl.textContent = icon;
      if (toast) {
        toast.classList.add("show");
        setTimeout(() => { toast.classList.remove("show"); }, 3200);
      }
    }

    // Export Event Detail JSON
    function exportEventJson() {
      const eventData = currentAuditData || {
        audit_event_id: window._currentRouteParamId || "N/A",
        timestamp: new Date().toISOString(),
        details: "No event data loaded"
      };

      const eventId = eventData.id || eventData.audit_event_id || "event";
      const jsonStr = "data:text/json;charset=utf-8," + encodeURIComponent(JSON.stringify(eventData, null, 2));
      const a = document.createElement("a");
      a.href = jsonStr;
      a.download = `audit_event_${eventId}.json`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      showToast(`Exported Audit Event #${eventId} JSON`, "download");
    }

    document.addEventListener("DOMContentLoaded", () => {
      // Parse ?id= param
      const urlParams = new URLSearchParams(window.location.search);
      const eventId = (window._currentRouteParamId || (window._currentRouteParams && window._currentRouteParams.id) || urlParams.get("id")) || "8821";

      document.getElementById("stripEventId").textContent = `#${eventId}`;
      document.getElementById("crumbEventId").textContent = `Event #${eventId}`;
      document.getElementById("pagerCurrent").textContent = eventId;

      // Event Pager demo buttons
      const prevBtn = document.getElementById("prevEventBtn");
      const nextBtn = document.getElementById("nextEventBtn");

      prevBtn.addEventListener("click", () => {
        const prevId = Math.max(1, parseInt(eventId) - 1);
        window.location.hash = `#/audit-log/${prevId}`;
      });

      nextBtn.addEventListener("click", () => {
        const nextId = parseInt(eventId) + 1;
        window.location.hash = `#/audit-log/${nextId}`;
      });

      // Export Event button
      document.getElementById("exportEventBtn").addEventListener("click", exportEventJson);

      // Mobile Menu Toggle
      const menuBtn = document.getElementById("menuBtn");
      if (menuBtn) {
        menuBtn.addEventListener("click", () => {
          document.body.classList.toggle("menu-open");
        });
      }

      // Keyboard navigation
      document.addEventListener("keydown", (e) => {
        if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
          const gs = document.getElementById("globalSearchInput") || document.getElementById("globalSearch");
          if (gs) gs.focus();
        }
      });
    });
  
  // Export functions to window for inline onclick handlers
  window.copyText = typeof copyText !== 'undefined' ? copyText : () => {};

  // --- Original Page Logic End ---

  async function init(params = {}) {
    console.log("[PageController] Initializing audit-event-detail with params:", params);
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
    console.log("[PageController] Destroying audit-event-detail");
    while (_activeCleanup.length > 0) {
      const cleanup = _activeCleanup.pop();
      try { cleanup(); } catch (e) { console.warn(e); }
    }
  }

  window.PageControllers = window.PageControllers || {};
  window.PageControllers["audit-event-detail"] = { init, destroy };

  if (typeof module !== "undefined" && module.exports) {
    module.exports = { init, destroy };
  }
})();
