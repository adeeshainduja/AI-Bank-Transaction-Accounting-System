/**
 * Page Controller for transaction-detail
 * Route: #transaction-detail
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
        renderDetailEmptyState(".main", "No Transaction Selected", "No transaction ID was provided or no record was selected.", "transactions.html", "Return to Transactions");
        return;
      }
      try {
        if (typeof apiGet === "function") {
          const data = await apiGet(`/transactions/${recordId}/detail`);
          if (!data || !data.id) {
            renderDetailEmptyState(".main", "Transaction Not Found", "No transaction record found with ID #" + recordId + " in the database.", "transactions.html", "Return to Transactions");
            return;
          }
        }
      } catch (err) {
        renderDetailEmptyState(".main", "Transaction Not Found", "No transaction record found with ID #" + recordId + " in the database.", "transactions.html", "Return to Transactions");
      }
    })();

    (function () {
      "use strict";

      // 1. URL Parameter extraction
      const urlParams = new URLSearchParams(window.location.search);
      const rawId = (window._currentRouteParamId || (window._currentRouteParams && window._currentRouteParams.id) || urlParams.get("id"));
      const currentTxId = rawId ? parseInt(rawId, 10) : 1052;

      // Update Prev / Next Links dynamically
      const prevId = Math.max(1, currentTxId - 1);
      const nextId = currentTxId + 1;
      const prevLink = document.getElementById("prevTxLink");
      const nextLink = document.getElementById("nextTxLink");
      const topBreadcrumb = document.getElementById("topBreadcrumb");
      const pageTitle = document.getElementById("pageTitle");
      const bottomBarTitle = document.getElementById("bottomBarTitle");

      if (prevLink) {
        prevLink.href = `transaction-detail.html?id=${prevId}`;
        prevLink.innerHTML = `<span class="material-symbols-outlined" style="font-size:14px">chevron_left</span> Prev (#${prevId})`;
      }
      if (nextLink) {
        nextLink.href = `transaction-detail.html?id=${nextId}`;
        nextLink.innerHTML = `Next (#${nextId}) <span class="material-symbols-outlined" style="font-size:14px">chevron_right</span>`;
      }
      if (topBreadcrumb) topBreadcrumb.textContent = `Transaction #${currentTxId}`;
      if (pageTitle) pageTitle.textContent = `Transaction #${currentTxId}`;
      if (bottomBarTitle) bottomBarTitle.textContent = `Transaction #${currentTxId} classification is ready for confirmation.`;

      // 2. Toast System
      const toast = document.getElementById("toastNotification");
      const toastMsg = document.getElementById("toastMsg");
      let toastTimer = null;

      function showToast(message) {
        if (!toast) return;
        toastMsg.textContent = message;
        toast.classList.add("show");
        clearTimeout(toastTimer);
        toastTimer = setTimeout(() => {
          toast.classList.remove("show");
        }, 3200);
      }

      // 3. Overflow Menu toggle
      const overflowBtn = document.getElementById("overflowBtn");
      const overflowMenu = document.getElementById("overflowMenu");

      if (overflowBtn && overflowMenu) {
        overflowBtn.addEventListener("click", (e) => {
          e.stopPropagation();
          overflowMenu.classList.toggle("open");
        });

        document.addEventListener("click", (e) => {
          if (!overflowMenu.contains(e.target) && !overflowBtn.contains(e.target)) {
            overflowMenu.classList.remove("open");
          }
        });
      }

      // 4. Scroll to Edit Classification & Highlight Form
      function scrollToEdit() {
        const overrideCard = document.getElementById("overrideCard");
        if (overrideCard) {
          overrideCard.scrollIntoView({ behavior: "smooth", block: "center" });
          overrideCard.style.transition = "box-shadow 0.3s ease, border-color 0.3s ease";
          overrideCard.style.borderColor = "var(--blue)";
          overrideCard.style.boxShadow = "0 0 0 4px rgba(0,81,213,0.15)";
          setTimeout(() => {
            overrideCard.style.borderColor = "var(--border)";
            overrideCard.style.boxShadow = "var(--shadow)";
          }, 1500);
          const firstInput = overrideCard.querySelector("select, input");
          if (firstInput) firstInput.focus();
        }
      }

      const editClassBtn = document.getElementById("editClassBtn");
      const bottomEditBtn = document.getElementById("bottomEditBtn");
      if (editClassBtn) editClassBtn.addEventListener("click", scrollToEdit);
      if (bottomEditBtn) bottomEditBtn.addEventListener("click", scrollToEdit);

      // 5. Confirm Classification Action (Real API Persistence)
      async function handleConfirmClassification() {
        const coaSelect = document.getElementById("overrideCoa");
        const merchantInput = document.getElementById("overrideMerchant");
        const memoInput = document.getElementById("overrideMemo");
        const payload = {};
        if (coaSelect && coaSelect.value) payload.suggested_account_id = parseInt(coaSelect.value, 10);
        if (merchantInput && merchantInput.value.trim()) payload.merchant_name = merchantInput.value.trim();
        if (memoInput && memoInput.value.trim()) payload.audit_memo = memoInput.value.trim();

        try {
          if (typeof apiPost === "function") {
            await apiPost(`/transactions/${currentTxId}/confirm-classification`, payload);
          }
          const statusBadge = document.getElementById("statusBadge");
          const figStatus = document.getElementById("figStatus");
          const bottomConfirmBtn = document.getElementById("bottomConfirmBtn");
          const confirmClassBtn = document.getElementById("confirmClassBtn");

          if (statusBadge) {
            statusBadge.className = "badge confirmed";
            statusBadge.innerHTML = `<span class="material-symbols-outlined" style="font-size:12px">verified</span>User Confirmed`;
          }
          if (figStatus) {
            figStatus.textContent = "Confirmed by User";
          }
          if (bottomConfirmBtn) {
            bottomConfirmBtn.disabled = true;
            bottomConfirmBtn.innerHTML = `<span class="material-symbols-outlined">check</span> Confirmed`;
          }
          if (confirmClassBtn) {
            confirmClassBtn.disabled = true;
            confirmClassBtn.innerHTML = `<span class="material-symbols-outlined">check</span> Confirmed`;
          }

          showToast(`Transaction #${currentTxId} classification confirmed.`);
        } catch (err) {
          showToast("Failed to confirm classification: " + (err.message || err));
        }
      }

      const confirmClassBtn = document.getElementById("confirmClassBtn");
      const bottomConfirmBtn = document.getElementById("bottomConfirmBtn");
      if (confirmClassBtn) confirmClassBtn.addEventListener("click", handleConfirmClassification);
      if (bottomConfirmBtn) bottomConfirmBtn.addEventListener("click", handleConfirmClassification);

      // 6. Keep in Review Queue Action
      async function handleKeepInReview() {
        try {
          if (typeof apiPost === "function") {
            await apiPost(`/transactions/bulk/mark-review`, { transaction_ids: [currentTxId], question: "Kept in Review Queue by user" });
          }
          showToast(`Transaction #${currentTxId} kept in Review Queue for audit review.`);
        } catch (err) {
          showToast("Error updating review state: " + (err.message || err));
        }
      }
      const bottomKeepReviewBtn = document.getElementById("bottomKeepReviewBtn");
      const menuMarkReviewBtn = document.getElementById("menuMarkReviewBtn");
      if (bottomKeepReviewBtn) bottomKeepReviewBtn.addEventListener("click", handleKeepInReview);
      if (menuMarkReviewBtn) {
        menuMarkReviewBtn.addEventListener("click", () => {
          if (overflowMenu) overflowMenu.classList.remove("open");
          handleKeepInReview();
        });
      }

      // 7. Report extraction issue
      const menuReportIssueBtn = document.getElementById("menuReportIssueBtn");
      if (menuReportIssueBtn) {
        menuReportIssueBtn.addEventListener("click", () => {
          if (overflowMenu) overflowMenu.classList.remove("open");
          showToast("Issue flagged for administrative data extraction inspection.");
        });
      }

      // 8. Split transaction link demo note
      const splitTxBtn = document.getElementById("splitTxBtn");
      if (splitTxBtn) {
        splitTxBtn.addEventListener("click", () => {
          alert("Split Transaction workflow is scheduled for the full accounting module.");
        });
      }

      // 9. Apply override button
      const saveOverrideBtn = document.getElementById("saveOverrideBtn");
      if (saveOverrideBtn) {
        saveOverrideBtn.addEventListener("click", () => {
          const coaSelect = document.getElementById("overrideCoa");
          const merchantInput = document.getElementById("overrideMerchant");
          const memoInput = document.getElementById("overrideMemo");
          const selectedCoa = coaSelect ? coaSelect.options[coaSelect.selectedIndex].text : "";

          // Update header / fig strip
          const figMerchant = document.getElementById("figMerchant");
          const figCoa = document.getElementById("figCoa");
          const normEntity = document.getElementById("normEntity");
          const normCoa = document.getElementById("normCoa");

          if (merchantInput && merchantInput.value.trim()) {
            if (figMerchant) figMerchant.textContent = merchantInput.value.trim();
            if (normEntity) normEntity.textContent = merchantInput.value.trim();
          }
          if (coaSelect && coaSelect.value) {
            const shortCoa = selectedCoa.split("(")[0].trim();
            if (figCoa) figCoa.textContent = shortCoa;
            if (normCoa) normCoa.textContent = shortCoa;
          }

          showToast("Classification override saved. Click 'Confirm Classification' to approve.");
        });
      }

      // 10. Mobile Menu Sidebar Toggle
      const menuBtn = document.getElementById("menuBtn");
      const sidebar = document.getElementById("sidebar");
      if (menuBtn) {
        menuBtn.addEventListener("click", () => {
          document.body.classList.toggle("menu-open");
        });
      }

      document.addEventListener("click", (e) => {
        if (
          window.innerWidth <= 900 &&
          document.body.classList.contains("menu-open") &&
          sidebar &&
          !sidebar.contains(e.target) &&
          menuBtn &&
          !menuBtn.contains(e.target)
        ) {
          document.body.classList.remove("menu-open");
        }
      });

      // 11. Keyboard shortcuts: Ctrl+K for search, Escape to close menus
      const globalSearch = document.getElementById("globalSearchInput") || document.getElementById("globalSearch");
      window.addEventListener("keydown", (e) => {
        if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
          e.preventDefault();
          if (globalSearch) globalSearch.focus();
        }
        if (e.key === "Escape") {
          if (overflowMenu) overflowMenu.classList.remove("open");
          document.body.classList.remove("menu-open");
        }
      });

    })();
  // --- Original Page Logic End ---

  async function init(params = {}) {
    console.log("[PageController] Initializing transaction-detail with params:", params);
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
    console.log("[PageController] Destroying transaction-detail");
    while (_activeCleanup.length > 0) {
      const cleanup = _activeCleanup.pop();
      try { cleanup(); } catch (e) { console.warn(e); }
    }
  }

  window.PageControllers = window.PageControllers || {};
  window.PageControllers["transaction-detail"] = { init, destroy };

  if (typeof module !== "undefined" && module.exports) {
    module.exports = { init, destroy };
  }
})();
