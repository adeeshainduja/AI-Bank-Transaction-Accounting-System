/**
 * Page Controller for review-detail
 * Route: #review-detail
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
        renderDetailEmptyState(".main", "No Review Item Selected", "No review item ID was provided or no record was selected.", "review-queue.html", "Return to Review Queue");
        return;
      }
      try {
        if (typeof apiGet === "function") {
          const data = await apiGet(`/reviews/${recordId}`);
          if (!data || !data.id) {
            renderDetailEmptyState(".main", "Review Item Not Found", "No review item record found with ID #" + recordId + " in the database.", "review-queue.html", "Return to Review Queue");
            return;
          }
        }
      } catch (err) {
        renderDetailEmptyState(".main", "Review Item Not Found", "No review item record found with ID #" + recordId + " in the database.", "review-queue.html", "Return to Review Queue");
      }
    })();

    (function () {
      "use strict";

      // 1. Dynamic Query Params
      const urlParams = new URLSearchParams(window.location.search);
      const rawId = (window._currentRouteParamId || (window._currentRouteParams && window._currentRouteParams.id) || urlParams.get("id"));
      const currentReviewId = rawId ? parseInt(rawId, 10) : 12;

      // Update Nav
      const prevId = Math.max(1, currentReviewId - 1);
      const nextId = currentReviewId + 1;
      const prevLink = document.getElementById("prevReviewLink");
      const nextLink = document.getElementById("nextReviewLink");
      const topBreadcrumb = document.getElementById("topBreadcrumb");
      const pageTitle = document.getElementById("pageTitle");
      const bottomBarTitle = document.getElementById("bottomBarTitle");
      const ctxReviewId = document.getElementById("ctxReviewId");

      if (prevLink) prevLink.href = `review-detail.html?id=${prevId}`;
      if (nextLink) nextLink.href = `review-detail.html?id=${nextId}`;
      if (topBreadcrumb) topBreadcrumb.textContent = `Review #${currentReviewId}`;
      if (ctxReviewId) ctxReviewId.textContent = `#RQ-${currentReviewId}`;
      if (bottomBarTitle) bottomBarTitle.textContent = `Review #${currentReviewId} is waiting for user confirmation.`;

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
        }, 3600);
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

      // 4. Create Rule Toggle
      const createRuleCheckbox = document.getElementById("createRuleCheckbox");
      const ruleConfigBox = document.getElementById("ruleConfigBox");
      if (createRuleCheckbox && ruleConfigBox) {
        createRuleCheckbox.addEventListener("change", () => {
          ruleConfigBox.classList.toggle("show", createRuleCheckbox.checked);
        });
      }

      // 5. Split Transaction Toggle & Calculation
      const toggleSplitBtn = document.getElementById("toggleSplitBtn");
      const splitEditorBox = document.getElementById("splitEditorBox");
      const splitRowsContainer = document.getElementById("splitRowsContainer");
      const addSplitRowBtn = document.getElementById("addSplitRowBtn");
      const splitStatusText = document.getElementById("splitStatusText");
      const splitDiffText = document.getElementById("splitDiffText");
      const totalAmount = 91512.72;

      if (toggleSplitBtn && splitEditorBox) {
        toggleSplitBtn.addEventListener("click", () => {
          splitEditorBox.classList.toggle("show");
          calculateSplits();
        });
      }

      function calculateSplits() {
        if (!splitRowsContainer) return;
        const inputs = Array.from(splitRowsContainer.querySelectorAll(".split-amt"));
        const sum = inputs.reduce((acc, inp) => acc + (parseFloat(inp.value) || 0), 0);
        const diff = Math.round((totalAmount - sum) * 100) / 100;

        if (Math.abs(diff) < 0.01) {
          splitStatusText.style.color = "var(--green)";
          splitStatusText.textContent = `✓ Splits Equal Total: LKR ${totalAmount.toLocaleString('en-US', {minimumFractionDigits: 2})}`;
          splitDiffText.textContent = "Difference: 0.00";
        } else {
          splitStatusText.style.color = "var(--red)";
          splitStatusText.textContent = `⚠ Splits Sum: LKR ${sum.toLocaleString('en-US', {minimumFractionDigits: 2})}`;
          splitDiffText.textContent = `Difference: ${diff > 0 ? '+' : ''}${diff.toFixed(2)}`;
        }
      }

      if (splitRowsContainer) {
        splitRowsContainer.addEventListener("input", calculateSplits);
        splitRowsContainer.addEventListener("click", (e) => {
          if (e.target.closest(".remove-split")) {
            const row = e.target.closest(".split-row");
            if (splitRowsContainer.querySelectorAll(".split-row").length > 1) {
              row.remove();
              calculateSplits();
            } else {
              alert("At least one split allocation row is required.");
            }
          }
        });
      }

      if (addSplitRowBtn && splitRowsContainer) {
        addSplitRowBtn.addEventListener("click", () => {
          const div = document.createElement("div");
          div.className = "split-row";
          div.innerHTML = `
            <select class="split-coa">
              <option value="4200">4200 · Service Revenue</option>
              <option value="4300">4300 · Other Income</option>
              <option value="3200">3200 · Director Funds</option>
            </select>
            <input type="text" class="split-desc" placeholder="Sub-purpose...">
            <input type="number" class="split-amt" value="0.00" step="0.01">
            <button class="icon-btn remove-split" type="button"><span class="material-symbols-outlined" style="font-size:14px;color:var(--red)">close</span></button>
          `;
          splitRowsContainer.appendChild(div);
          calculateSplits();
        });
      }

      // 6. Candidate Classifications Click-to-Apply
      window.applyCandidate = function (name, coaCode, classType) {
        const selectCoa = document.getElementById("selectCoa");
        const selectClassType = document.getElementById("selectClassType");
        const linkCoaDisplay = document.getElementById("linkCoaDisplay");

        if (selectCoa) selectCoa.value = coaCode;
        if (selectClassType) selectClassType.value = classType;
        if (linkCoaDisplay) linkCoaDisplay.textContent = `${coaCode} · ${name}`;

        showToast(`Applied candidate classification: ${name} (${coaCode})`);
      };

      // 7. Actions: Confirm Classification
      async function handleConfirm() {
        const statusBadge = document.getElementById("statusBadge");
        const ctxStatus = document.getElementById("ctxStatus");
        const timelineCurrent = document.getElementById("timelineCurrent");
        const confirmBtn = document.getElementById("confirmClassBtn");
        const bottomConfirmBtn = document.getElementById("bottomConfirmBtn");
        const saveDecisionBtn = document.getElementById("saveDecisionBtn");

        const purpose = document.getElementById("selectPurpose")?.value || "";
        const classType = document.getElementById("selectClassType")?.value || "REVENUE";
        const memo = document.getElementById("auditMemoInput")?.value || "";

        try {
          if (confirmBtn) confirmBtn.disabled = true;
          if (bottomConfirmBtn) bottomConfirmBtn.disabled = true;

          await apiPost(`/reviews/${currentReviewId}/resolve`, {
            user_answer: `Confirmed: ${purpose} (${classType}). Memo: ${memo}`,
            status: "RESOLVED"
          });

          if (statusBadge) {
            statusBadge.className = "badge confirmed";
            statusBadge.innerHTML = `<span class="material-symbols-outlined" style="font-size:12px">check_circle</span>Resolved`;
          }
          if (ctxStatus) {
            ctxStatus.textContent = "RESOLVED";
            ctxStatus.style.color = "var(--green)";
          }
          if (timelineCurrent) {
            timelineCurrent.textContent = "Classification confirmed · Review resolved";
            timelineCurrent.style.color = "var(--green)";
          }
          if (confirmBtn) confirmBtn.innerHTML = `<span class="material-symbols-outlined">check</span> Confirmed`;
          if (bottomConfirmBtn) bottomConfirmBtn.innerHTML = `<span class="material-symbols-outlined">check</span> Confirmed`;

          showToast("Classification confirmed and saved to database.");
        } catch (err) {
          alert("Failed to confirm review: " + (err.message || err));
          if (confirmBtn) confirmBtn.disabled = false;
          if (bottomConfirmBtn) bottomConfirmBtn.disabled = false;
        }
      }

      const confirmClassBtn = document.getElementById("confirmClassBtn");
      const bottomConfirmBtn = document.getElementById("bottomConfirmBtn");
      const saveDecisionBtn = document.getElementById("saveDecisionBtn");
      if (confirmClassBtn) confirmClassBtn.addEventListener("click", handleConfirm);
      if (bottomConfirmBtn) bottomConfirmBtn.addEventListener("click", handleConfirm);
      if (saveDecisionBtn) saveDecisionBtn.addEventListener("click", handleConfirm);

      // 8. Actions: Skip
      async function handleSkip() {
        const statusBadge = document.getElementById("statusBadge");
        const ctxStatus = document.getElementById("ctxStatus");

        try {
          await apiPost(`/reviews/${currentReviewId}/resolve`, {
            user_answer: "Skipped by reviewer for triage later",
            status: "SKIPPED"
          });

          if (statusBadge) {
            statusBadge.className = "badge batch";
            statusBadge.textContent = "Skipped";
          }
          if (ctxStatus) {
            ctxStatus.textContent = "SKIPPED";
            ctxStatus.style.color = "var(--muted)";
          }
          showToast("Review item marked as Skipped in database.");
        } catch (err) {
          alert("Failed to skip review: " + (err.message || err));
        }
      }
      const skipBtn = document.getElementById("skipBtn");
      const bottomSkipBtn = document.getElementById("bottomSkipBtn");
      if (skipBtn) skipBtn.addEventListener("click", handleSkip);
      if (bottomSkipBtn) bottomSkipBtn.addEventListener("click", handleSkip);

      // 9. Actions: Keep Pending
      function handleKeepPending() {
        showToast("Review item maintained in Pending status for further investigation.");
      }
      const keepPendingBtn = document.getElementById("keepPendingBtn");
      const bottomKeepPendingBtn = document.getElementById("bottomKeepPendingBtn");
      if (keepPendingBtn) keepPendingBtn.addEventListener("click", handleKeepPending);
      if (bottomKeepPendingBtn) bottomKeepPendingBtn.addEventListener("click", handleKeepPending);

      // 10. Flag Duplicate Action
      const menuFlagDuplicateBtn = document.getElementById("menuFlagDuplicateBtn");
      if (menuFlagDuplicateBtn) {
        menuFlagDuplicateBtn.addEventListener("click", () => {
          if (overflowMenu) overflowMenu.classList.remove("open");
          showToast("Item marked as potential duplicate. Retaining in review queue.");
        });
      }

      // 11. Mobile Sidebar & Shortcuts
      const menuBtn = document.getElementById("menuBtn");
      if (menuBtn) {
        menuBtn.addEventListener("click", () => document.body.classList.toggle("menu-open"));
      }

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
  
      function applyCandidate(category, coa, classType) {
        const catSel = document.getElementById("targetCategorySelect") || document.getElementById("categorySelect");
        const coaSel = document.getElementById("targetCoaSelect") || document.getElementById("coaSelect");
        if (catSel) catSel.value = classType || category;
        if (coaSel) coaSel.value = coa;
        if (typeof showToast === "function") showToast("Applied candidate: " + category + " (" + coa + ")");
      }

  
  // Export functions to window for inline onclick handlers
  window.applyCandidate = typeof applyCandidate !== 'undefined' ? applyCandidate : () => {};

  // --- Original Page Logic End ---

  async function init(params = {}) {
    console.log("[PageController] Initializing review-detail with params:", params);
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
    console.log("[PageController] Destroying review-detail");
    while (_activeCleanup.length > 0) {
      const cleanup = _activeCleanup.pop();
      try { cleanup(); } catch (e) { console.warn(e); }
    }
  }

  window.PageControllers = window.PageControllers || {};
  window.PageControllers["review-detail"] = { init, destroy };

  if (typeof module !== "undefined" && module.exports) {
    module.exports = { init, destroy };
  }
})();
