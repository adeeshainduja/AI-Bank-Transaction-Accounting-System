/**
 * Page Controller for transaction-audit-detail
 * Route: #transaction-audit-detail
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
        renderDetailEmptyState(".main", "No Transaction Audit Selected", "No transaction audit ID was provided or no record was selected.", "transactions.html", "Return to Transactions");
        return;
      }
      try {
        if (typeof apiGet === "function") {
          const data = await apiGet(`/transactions/${recordId}/detail`);
          if (!data || !data.id) {
            renderDetailEmptyState(".main", "Transaction Audit Not Found", "No transaction audit record found with ID #" + recordId + " in the database.", "transactions.html", "Return to Transactions");
            return;
          }
        }
      } catch (err) {
        renderDetailEmptyState(".main", "Transaction Audit Not Found", "No transaction audit record found with ID #" + recordId + " in the database.", "transactions.html", "Return to Transactions");
      }
    })();

    // Copy/Notification Helper
    function showToast(msg, icon = "check_circle") {
      const toast = document.getElementById("toast");
      const msgEl = document.getElementById("toastMsg");
      const iconEl = document.getElementById("toastIcon");
      msgEl.textContent = msg;
      iconEl.textContent = icon;
      toast.classList.add("show");
      setTimeout(() => { toast.classList.remove("show"); }, 3500);
    }

    // Apply suggestions to form
    function applySuggestion(contact, type, purpose, classification, coa) {
      if (contact) document.getElementById("contactSelect").value = contact;
      if (type) document.getElementById("counterpartyType").value = type;
      if (purpose) document.getElementById("txPurpose").value = purpose;
      if (classification) document.getElementById("classType").value = classification;
      if (coa) document.getElementById("coaSelect").value = coa;
      showToast(`Populated form with suggested "${classification}"`);
    }

    function applyHistoricalPattern(contact, coa, purpose, classification) {
      document.getElementById("contactSelect").value = contact;
      document.getElementById("coaSelect").value = coa;
      document.getElementById("txPurpose").value = purpose;
      document.getElementById("classType").value = classification;
      showToast(`Applied historical pattern from ${contact}`);
    }

    // Split Modal Math
    function calculateSplitTotal() {
      const original = 91512.72;
      let total = 0;
      document.querySelectorAll(".split-amt").forEach(inp => {
        total += parseFloat(inp.value) || 0;
      });
      const remaining = original - total;
      document.getElementById("splitTotalAllocated").textContent = `LKR ${total.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
      const remEl = document.getElementById("splitRemainingLabel");
      if (Math.abs(remaining) < 0.01) {
        remEl.textContent = "Remaining to Allocate: LKR 0.00 (Balanced)";
        remEl.style.color = "var(--green)";
      } else {
        remEl.textContent = `Remaining to Allocate: LKR ${remaining.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
        remEl.style.color = "var(--red)";
      }
    }

    document.addEventListener("DOMContentLoaded", () => {
      // Parse ?id= query param
      const urlParams = new URLSearchParams(window.location.search);
      const txId = (window._currentRouteParamId || (window._currentRouteParams && window._currentRouteParams.id) || urlParams.get("id")) || "1052";

      document.getElementById("crumbTxId").textContent = `#${txId}`;
      document.getElementById("txHeaderId").textContent = `#${txId}`;
      document.getElementById("pagerTxId").textContent = txId;

      // Pager demo
      document.getElementById("prevTxBtn").addEventListener("click", () => {
        const prev = Math.max(1, parseInt(txId) - 1);
        window.location.hash = `#/transactions/${prev}`;
      });
      document.getElementById("nextTxBtn").addEventListener("click", () => {
        const next = parseInt(txId) + 1;
        window.location.hash = `#/transactions/${next}`;
      });

      // Create Rule Checkbox toggle
      const ruleCheck = document.getElementById("createRuleCheck");
      const rulePanel = document.getElementById("rulePanel");
      ruleCheck.addEventListener("change", () => {
        rulePanel.classList.toggle("open", ruleCheck.checked);
      });

      // Confirm Classification Action (Real API Persistence)
      async function handleConfirm() {
        try {
          if (typeof apiPost === "function") {
            await apiPost(`/transactions/${txId}/confirm-classification`, {});
          }
          showToast("Classification confirmed. Review item resolved. Raw bank transaction unchanged. No journal entry created.", "verified");
          const badge = document.getElementById("badgeReview");
          if (badge) {
            badge.className = "badge badge-success";
            badge.innerHTML = `<span class="material-symbols-outlined" style="font-size:12px;">check_circle</span>Confirmed`;
          }
        } catch (err) {
          showToast("Failed to confirm classification: " + (err.message || err), "error");
        }
      }

      document.getElementById("formConfirmBtn").addEventListener("click", handleConfirm);
      document.getElementById("bottomConfirmBtn").addEventListener("click", handleConfirm);

      // Keep in Review Action (Real API Persistence)
      async function handleKeepInReview() {
        try {
          if (typeof apiPost === "function") {
            await apiPost(`/transactions/bulk/mark-review`, { transaction_ids: [parseInt(txId, 10)], question: "Kept in Review Queue by user" });
          }
          showToast("Transaction marked to remain in Review Queue for further documentation", "queue");
        } catch (err) {
          showToast("Error updating review state: " + (err.message || err), "error");
        }
      }
      document.getElementById("formKeepReviewBtn").addEventListener("click", handleKeepInReview);
      document.getElementById("bottomKeepReviewBtn").addEventListener("click", handleKeepInReview);
      document.getElementById("keepInReviewTopBtn").addEventListener("click", handleKeepInReview);

      // Skip Demo
      function handleSkip() {
        showToast("Skipped transaction #1052. Proceeding to next review item.", "skip_next");
      }
      document.getElementById("formSkipBtn").addEventListener("click", handleSkip);
      document.getElementById("bottomSkipBtn").addEventListener("click", handleSkip);

      // Split Modal Handlers
      const splitModal = document.getElementById("splitModal");
      function openSplit() { splitModal.classList.add("show"); calculateSplitTotal(); }
      function closeSplit() { splitModal.classList.remove("show"); }

      document.getElementById("formSplitBtn").addEventListener("click", openSplit);
      document.getElementById("openSplitModalBtn").addEventListener("click", () => {
        document.getElementById("moreMenu").classList.remove("show");
        openSplit();
      });
      document.getElementById("closeSplitModalBtn").addEventListener("click", closeSplit);
      document.getElementById("cancelSplitModalBtn").addEventListener("click", closeSplit);
      document.getElementById("saveSplitBtn").addEventListener("click", () => {
        closeSplit();
        showToast("Saved split allocations for Transaction #1052", "check");
      });

      // More menu dropdown
      const moreBtn = document.getElementById("moreMenuBtn");
      const moreMenu = document.getElementById("moreMenu");
      moreBtn.addEventListener("click", (e) => {
        e.stopPropagation();
        moreMenu.classList.toggle("show");
      });
      document.addEventListener("click", () => { moreMenu.classList.remove("show"); });

      // View Audit Trail
      document.getElementById("viewAuditTrailBtn").addEventListener("click", () => {
        window.location.href = `audit-log.html?search=1052`;
      });
      document.getElementById("flagDuplicateBtn").addEventListener("click", () => {
        showToast("Flagged as potential duplicate for operator review", "flag");
      });

      // Mobile Menu Toggle
      const menuBtn = document.getElementById("menuBtn");
      if (menuBtn) {
        menuBtn.addEventListener("click", () => {
          document.body.classList.toggle("menu-open");
        });
      }

      // Keyboard Shortcuts
      document.addEventListener("keydown", (e) => {
        if (e.key === "Escape") {
          closeSplit();
          moreMenu.classList.remove("show");
        }
        if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
          const gs = document.getElementById("globalSearchInput") || document.getElementById("globalSearch");
          if (gs) gs.focus();
        }
      });
    });
  
  // Export functions to window for inline onclick handlers
  window.applySuggestion = typeof applySuggestion !== 'undefined' ? applySuggestion : () => {};
  window.applyHistoricalPattern = typeof applyHistoricalPattern !== 'undefined' ? applyHistoricalPattern : () => {};

  // --- Original Page Logic End ---

  async function init(params = {}) {
    console.log("[PageController] Initializing transaction-audit-detail with params:", params);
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
    console.log("[PageController] Destroying transaction-audit-detail");
    while (_activeCleanup.length > 0) {
      const cleanup = _activeCleanup.pop();
      try { cleanup(); } catch (e) { console.warn(e); }
    }
  }

  window.PageControllers = window.PageControllers || {};
  window.PageControllers["transaction-audit-detail"] = { init, destroy };

  if (typeof module !== "undefined" && module.exports) {
    module.exports = { init, destroy };
  }
})();
