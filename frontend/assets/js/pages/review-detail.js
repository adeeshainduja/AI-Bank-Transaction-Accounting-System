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

  let currentReviewId = null;
  let currentReviewData = null;
  let toastTimer = null;

  function showToast(message, isError = false) {
    const toast = document.getElementById("toastNotification");
    const toastMsg = document.getElementById("toastMsg");
    if (!toast) return;
    const icon = toast.querySelector(".material-symbols-outlined");
    if (icon) {
      if (isError) {
        icon.textContent = "error";
        icon.style.color = "#f43f5e";
      } else {
        icon.textContent = "check_circle";
        icon.style.color = "#10b981";
      }
    }
    if (toastMsg) toastMsg.textContent = message;
    toast.classList.add("show");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      toast.classList.remove("show");
    }, 4000);
  }

  function escapeHtml(str) {
    if (!str) return "";
    return String(str)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#039;");
  }

  function populateReviewData(data) {
    currentReviewData = data;
    const tx = data.transaction || {};
    const bankTxId = data.bank_transaction_id || tx.id || "";
    const revId = data.id || currentReviewId;

    // 1. Navigation & Breadcrumb
    const topBreadcrumb = document.getElementById("topBreadcrumb");
    if (topBreadcrumb) topBreadcrumb.textContent = `Review #${revId}`;

    const prevLink = document.getElementById("prevReviewLink");
    const nextLink = document.getElementById("nextReviewLink");
    const navPos = document.getElementById("navPosition");
    if (prevLink) prevLink.href = `#/review-queue/${Math.max(1, revId - 1)}`;
    if (nextLink) nextLink.href = `#/review-queue/${revId + 1}`;
    if (navPos) navPos.textContent = `Item #${revId}`;

    // 2. Header & Titles
    const pageTitle = document.getElementById("pageTitle");
    if (pageTitle) pageTitle.textContent = `Review Transaction #${bankTxId || revId}`;

    const bottomBarTitle = document.getElementById("bottomBarTitle");
    if (bottomBarTitle) bottomBarTitle.textContent = `Review #${revId} is waiting for user confirmation.`;

    // 3. Badges
    const statusBadge = document.getElementById("statusBadge");
    const confirmBtn = document.getElementById("confirmClassBtn");
    const bottomConfirmBtn = document.getElementById("bottomConfirmBtn");
    const isResolved = ((data.status || "").toUpperCase() === "RESOLVED");

    if (statusBadge) {
      const st = (data.status || "PENDING").toUpperCase();
      if (st === "RESOLVED") {
        statusBadge.className = "badge confirmed";
        statusBadge.innerHTML = `<span class="material-symbols-outlined" style="font-size:12px">check_circle</span>Resolved`;
      } else if (st === "SKIPPED") {
        statusBadge.className = "badge batch";
        statusBadge.innerHTML = `<span class="material-symbols-outlined" style="font-size:12px">skip_next</span>Skipped`;
      } else {
        statusBadge.className = "badge review";
        statusBadge.innerHTML = `<span class="material-symbols-outlined" style="font-size:12px">flag</span>Needs Review`;
      }
    }

    if (isResolved) {
      if (confirmBtn) {
        confirmBtn.disabled = true;
        confirmBtn.innerHTML = `<span class="material-symbols-outlined">check</span> Confirmed`;
      }
      if (bottomConfirmBtn) {
        bottomConfirmBtn.disabled = true;
        bottomConfirmBtn.innerHTML = `<span class="material-symbols-outlined">check</span> Confirmed`;
      }
    }

    const confBadge = document.getElementById("confidenceBadge");
    if (confBadge) {
      const conf = Number(data.confidence || 0);
      confBadge.textContent = `${conf}% Confidence`;
      confBadge.className = conf < 70 ? "badge low" : (conf < 90 ? "badge review" : "badge confirmed");
    }

    const bankAccountSub = document.getElementById("bankAccountSub");
    if (bankAccountSub) {
      const bankName = tx.bank_name || "Bank Account";
      const accNum = tx.account_number ? `•••• ${tx.account_number}` : "";
      bankAccountSub.textContent = `${bankName} ${accNum}`.trim();
    }

    const postedDateSub = document.getElementById("postedDateSub");
    if (postedDateSub) {
      postedDateSub.textContent = tx.date || "—";
    }

    // 4. Figures Strip
    const figAmount = document.getElementById("figAmount");
    if (figAmount) {
      const amt = Number(tx.amount || 0);
      const isCredit = (tx.flow || "").toUpperCase() === "IN";
      const sign = isCredit ? "+" : "-";
      const curr = tx.currency || "LKR";
      figAmount.textContent = `${sign}${curr} ${amt.toLocaleString('en-US', { minimumFractionDigits: 2 })}`;
      figAmount.className = isCredit ? "fig-value green" : "fig-value red";
    }

    const figDirection = document.getElementById("figDirection");
    if (figDirection) {
      const dir = (tx.flow || "OUT").toUpperCase();
      figDirection.textContent = dir;
    }

    const figDate = document.getElementById("figDate");
    if (figDate) {
      figDate.textContent = tx.date || "—";
    }

    const figConfidence = document.getElementById("figConfidence");
    if (figConfidence) {
      const conf = Number(data.confidence || 0);
      figConfidence.textContent = `${conf}%`;
      figConfidence.className = conf < 70 ? "fig-value red" : (conf < 90 ? "fig-value amber" : "fig-value green");
    }

    const figSuggestion = document.getElementById("figSuggestion");
    if (figSuggestion) {
      const sug = (data.suggested_classification || "").trim();
      if (!sug || sug.toUpperCase() === "UNKNOWN") {
        figSuggestion.textContent = "UNKNOWN (Requires Decision)";
        figSuggestion.style.color = "var(--amber)";
      } else {
        figSuggestion.textContent = sug;
      }
    }

    const figReason = document.getElementById("figReason");
    if (figReason) {
      figReason.textContent = data.question ? "Needs Human Review" : "Requires Confirmation";
    }

    // 5. Raw Transaction Card
    const rawNarrative = document.getElementById("rawNarrative");
    if (rawNarrative) rawNarrative.textContent = tx.raw_description || tx.clean_description || "—";

    const rawDate = document.getElementById("rawDate");
    if (rawDate) rawDate.textContent = tx.date || "—";

    const rawReference = document.getElementById("rawReference");
    if (rawReference) rawReference.textContent = tx.reference || "—";

    const rawCredit = document.getElementById("rawCredit");
    if (rawCredit) {
      const amt = Number(tx.amount || 0);
      const isCredit = (tx.flow || "").toUpperCase() === "IN";
      rawCredit.textContent = isCredit ? `+LKR ${amt.toLocaleString('en-US', { minimumFractionDigits: 2 })}` : "—";
      rawCredit.className = isCredit ? "spec-v green" : "spec-v";
    }

    // 6. Review Question
    const reviewQuestion = document.getElementById("reviewQuestion");
    if (reviewQuestion) {
      reviewQuestion.textContent = data.question || "What is the source or purpose of this transaction?";
    }

    // 7. Right Context Panel
    const ctxReviewId = document.getElementById("ctxReviewId");
    if (ctxReviewId) ctxReviewId.textContent = `#RQ-${revId}`;

    const ctxTxId = document.getElementById("ctxTxId");
    if (ctxTxId) ctxTxId.textContent = `#TX-${bankTxId}`;

    const ctxStatus = document.getElementById("ctxStatus");
    if (ctxStatus) {
      const st = (data.status || "PENDING").toUpperCase();
      ctxStatus.textContent = st;
      ctxStatus.style.color = st === "RESOLVED" ? "var(--green)" : (st === "SKIPPED" ? "var(--muted)" : "var(--amber)");
    }

    const ctxPriority = document.getElementById("ctxPriority");
    if (ctxPriority) {
      const conf = Number(data.confidence || 0);
      if (conf < 40) {
        ctxPriority.textContent = "HIGH (Low Conf)";
        ctxPriority.style.color = "var(--red)";
      } else if (conf < 70) {
        ctxPriority.textContent = "MEDIUM";
        ctxPriority.style.color = "var(--amber)";
      } else {
        ctxPriority.textContent = "LOW";
        ctxPriority.style.color = "var(--green)";
      }
    }

    // 8. Overflow & Linked Links
    const menuTxLink = document.getElementById("menuTxLink");
    if (menuTxLink && bankTxId) menuTxLink.href = `#/transactions/${bankTxId}`;

    const linkCoaDisplay = document.getElementById("linkCoaDisplay");
    if (linkCoaDisplay && data.suggested_account_name) {
      linkCoaDisplay.textContent = `${data.suggested_account_name}`;
    }

    // If suggested account exists, pre-select in COA dropdown
    const selectCoa = document.getElementById("selectCoa");
    if (selectCoa && data.suggested_account_id) {
      selectCoa.value = String(data.suggested_account_id);
      if (!selectCoa.value) {
        for (let opt of selectCoa.options) {
          if (opt.value === String(data.suggested_account_id) || opt.text.includes(data.suggested_account_name || "")) {
            selectCoa.value = opt.value;
            break;
          }
        }
      }
    }

    // Prefill purpose only if suggestion is valid (do NOT prefill UNKNOWN)
    const selectPurpose = document.getElementById("selectPurpose");
    if (selectPurpose) {
      const sugClass = (data.suggested_classification || "").trim();
      if (sugClass && sugClass.toUpperCase() !== "UNKNOWN" && sugClass.toUpperCase() !== "UNCLASSIFIED") {
        selectPurpose.value = sugClass;
      } else {
        selectPurpose.value = "";
        selectPurpose.placeholder = "Enter classification purpose (e.g. Sales Revenue)";
      }
    }
  }

  // Action: Confirm Classification
  async function handleConfirm() {
    if (!currentReviewId) return;

    const statusBadge = document.getElementById("statusBadge");
    const ctxStatus = document.getElementById("ctxStatus");
    const timelineCurrent = document.getElementById("timelineCurrent");
    const confirmBtn = document.getElementById("confirmClassBtn");
    const bottomConfirmBtn = document.getElementById("bottomConfirmBtn");

    const purpose = (document.getElementById("selectPurpose")?.value || "").trim();
    const classType = document.getElementById("selectClassType")?.value || "REVENUE";
    const memo = (document.getElementById("auditMemoInput")?.value || "").trim();
    const selectedCoaId = document.getElementById("selectCoa")?.value;
    const coaIdNum = selectedCoaId ? parseInt(selectedCoaId, 10) : null;

    // Validation (Section 5 & 6): Require valid classification and COA before sending POST
    if (!purpose || purpose.toUpperCase() === "UNKNOWN" || purpose.toUpperCase() === "UNCLASSIFIED") {
      showToast("Select a classification and target account before confirming.", true);
      const selectPurpose = document.getElementById("selectPurpose");
      if (selectPurpose) selectPurpose.focus();
      return;
    }

    if (!coaIdNum || isNaN(coaIdNum) || coaIdNum <= 0) {
      showToast("Select a target account before confirming.", true);
      const selectCoa = document.getElementById("selectCoa");
      if (selectCoa) selectCoa.focus();
      return;
    }

    try {
      if (confirmBtn) confirmBtn.disabled = true;
      if (bottomConfirmBtn) bottomConfirmBtn.disabled = true;

      const payload = {
        user_answer: `Confirmed: ${purpose} (${classType})${memo ? `. Memo: ${memo}` : ""}`.trim(),
        status: "RESOLVED",
        confirmed_account_id: coaIdNum,
        confirmed_classification: purpose,
        create_rule: document.getElementById("createRuleCheckbox")?.checked || false
      };

      await apiPost(`/reviews/${currentReviewId}/resolve`, payload);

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
      if (confirmBtn) {
        confirmBtn.disabled = true;
        confirmBtn.innerHTML = `<span class="material-symbols-outlined">check</span> Confirmed`;
      }
      if (bottomConfirmBtn) {
        bottomConfirmBtn.disabled = true;
        bottomConfirmBtn.innerHTML = `<span class="material-symbols-outlined">check</span> Confirmed`;
      }

      showToast("Classification confirmed and saved to database.");

      if (window.AppShell && typeof window.AppShell.refreshBadge === "function") {
        window.AppShell.refreshBadge();
      }

      // Re-query next pending review dynamically for the company
      const companyId = currentReviewData?.company_id || currentReviewData?.transaction?.company_id || (window.Auth && window.Auth.getActiveCompanyId ? window.Auth.getActiveCompanyId() : null);
      if (companyId) {
        try {
          const pendingRes = await apiGet(`/reviews?company_id=${companyId}&status=PENDING&limit=10`);
          const items = Array.isArray(pendingRes) ? pendingRes : (pendingRes?.items || []);
          const nextItem = items.find(it => it.id !== currentReviewId);
          const nextLink = document.getElementById("nextReviewLink");
          if (nextLink) {
            if (nextItem) {
              nextLink.href = `#/review-queue/${nextItem.id}`;
              nextLink.title = `Next pending review: #${nextItem.id}`;
            } else {
              nextLink.href = `#/review-queue`;
              nextLink.title = "No more pending reviews";
            }
          }
        } catch (_) {}
      }
    } catch (err) {
      let safeMsg = "Failed to confirm review: An internal server error occurred";
      if (err) {
        if (err.details && typeof err.details === "string") {
          safeMsg = err.details;
        } else if (err.details && err.details.detail) {
          safeMsg = typeof err.details.detail === "string" ? err.details.detail : JSON.stringify(err.details.detail);
        } else if (err.message) {
          safeMsg = err.message;
        }
      }
      showToast(safeMsg, true);
      if (confirmBtn) confirmBtn.disabled = false;
      if (bottomConfirmBtn) bottomConfirmBtn.disabled = false;
    }
  }

  // Action: Skip
  async function handleSkip() {
    if (!currentReviewId) return;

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

      if (window.AppShell && typeof window.AppShell.refreshBadge === "function") {
        window.AppShell.refreshBadge();
      }
    } catch (err) {
      let safeMsg = "Failed to skip review.";
      if (err) {
        if (err.details && typeof err.details === "string") safeMsg = err.details;
        else if (err.details?.detail) safeMsg = typeof err.details.detail === "string" ? err.details.detail : JSON.stringify(err.details.detail);
        else if (err.message) safeMsg = err.message;
      }
      showToast(safeMsg, true);
    }
  }

  function handleKeepPending() {
    showToast("Review item maintained in Pending status for further investigation.");
  }

  function setupEventListeners() {
    const confirmClassBtn = document.getElementById("confirmClassBtn");
    const bottomConfirmBtn = document.getElementById("bottomConfirmBtn");
    const saveDecisionBtn = document.getElementById("saveDecisionBtn");
    if (confirmClassBtn) {
      confirmClassBtn.addEventListener("click", handleConfirm);
      registerCleanup(() => confirmClassBtn.removeEventListener("click", handleConfirm));
    }
    if (bottomConfirmBtn) {
      bottomConfirmBtn.addEventListener("click", handleConfirm);
      registerCleanup(() => bottomConfirmBtn.removeEventListener("click", handleConfirm));
    }
    if (saveDecisionBtn) {
      saveDecisionBtn.addEventListener("click", handleConfirm);
      registerCleanup(() => saveDecisionBtn.removeEventListener("click", handleConfirm));
    }

    const skipBtn = document.getElementById("skipBtn");
    const bottomSkipBtn = document.getElementById("bottomSkipBtn");
    if (skipBtn) {
      skipBtn.addEventListener("click", handleSkip);
      registerCleanup(() => skipBtn.removeEventListener("click", handleSkip));
    }
    if (bottomSkipBtn) {
      bottomSkipBtn.addEventListener("click", handleSkip);
      registerCleanup(() => bottomSkipBtn.removeEventListener("click", handleSkip));
    }

    const keepPendingBtn = document.getElementById("keepPendingBtn");
    const bottomKeepPendingBtn = document.getElementById("bottomKeepPendingBtn");
    if (keepPendingBtn) {
      keepPendingBtn.addEventListener("click", handleKeepPending);
      registerCleanup(() => keepPendingBtn.removeEventListener("click", handleKeepPending));
    }
    if (bottomKeepPendingBtn) {
      bottomKeepPendingBtn.addEventListener("click", handleKeepPending);
      registerCleanup(() => bottomKeepPendingBtn.removeEventListener("click", handleKeepPending));
    }

    // Overflow Menu
    const overflowBtn = document.getElementById("overflowBtn");
    const overflowMenu = document.getElementById("overflowMenu");
    if (overflowBtn && overflowMenu) {
      const toggleMenu = (e) => {
        e.stopPropagation();
        overflowMenu.classList.toggle("open");
      };
      const closeMenu = (e) => {
        if (!overflowMenu.contains(e.target) && !overflowBtn.contains(e.target)) {
          overflowMenu.classList.remove("open");
        }
      };
      overflowBtn.addEventListener("click", toggleMenu);
      document.addEventListener("click", closeMenu);
      registerCleanup(() => {
        overflowBtn.removeEventListener("click", toggleMenu);
        document.removeEventListener("click", closeMenu);
      });
    }

    // Create Rule Toggle
    const createRuleCheckbox = document.getElementById("createRuleCheckbox");
    const ruleConfigBox = document.getElementById("ruleConfigBox");
    if (createRuleCheckbox && ruleConfigBox) {
      const handleRuleToggle = () => {
        ruleConfigBox.classList.toggle("show", createRuleCheckbox.checked);
      };
      createRuleCheckbox.addEventListener("change", handleRuleToggle);
      registerCleanup(() => createRuleCheckbox.removeEventListener("change", handleRuleToggle));
    }

    // Flag Duplicate Action
    const menuFlagDuplicateBtn = document.getElementById("menuFlagDuplicateBtn");
    if (menuFlagDuplicateBtn) {
      const handleFlag = () => {
        if (overflowMenu) overflowMenu.classList.remove("open");
        showToast("Item marked as potential duplicate. Retaining in review queue.");
      };
      menuFlagDuplicateBtn.addEventListener("click", handleFlag);
      registerCleanup(() => menuFlagDuplicateBtn.removeEventListener("click", handleFlag));
    }

    // Split Transaction Toggle & Calculation
    const toggleSplitBtn = document.getElementById("toggleSplitBtn");
    const splitEditorBox = document.getElementById("splitEditorBox");
    const splitRowsContainer = document.getElementById("splitRowsContainer");
    const addSplitRowBtn = document.getElementById("addSplitRowBtn");
    const splitStatusText = document.getElementById("splitStatusText");
    const splitDiffText = document.getElementById("splitDiffText");

    function calculateSplits() {
      if (!splitRowsContainer) return;
      const totalAmount = currentReviewData?.transaction?.amount ? Number(currentReviewData.transaction.amount) : 91512.72;
      const inputs = Array.from(splitRowsContainer.querySelectorAll(".split-amt"));
      const sum = inputs.reduce((acc, inp) => acc + (parseFloat(inp.value) || 0), 0);
      const diff = Math.round((totalAmount - sum) * 100) / 100;

      if (splitStatusText && splitDiffText) {
        if (Math.abs(diff) < 0.01) {
          splitStatusText.style.color = "var(--green)";
          splitStatusText.textContent = `✓ Splits Equal Total: LKR ${totalAmount.toLocaleString('en-US', { minimumFractionDigits: 2 })}`;
          splitDiffText.textContent = "Difference: 0.00";
        } else {
          splitStatusText.style.color = "var(--red)";
          splitStatusText.textContent = `⚠ Splits Sum: LKR ${sum.toLocaleString('en-US', { minimumFractionDigits: 2 })}`;
          splitDiffText.textContent = `Difference: ${diff > 0 ? '+' : ''}${diff.toFixed(2)}`;
        }
      }
    }

    if (toggleSplitBtn && splitEditorBox) {
      const handleSplitToggle = () => {
        splitEditorBox.classList.toggle("show");
        calculateSplits();
      };
      toggleSplitBtn.addEventListener("click", handleSplitToggle);
      registerCleanup(() => toggleSplitBtn.removeEventListener("click", handleSplitToggle));
    }

    if (splitRowsContainer) {
      splitRowsContainer.addEventListener("input", calculateSplits);
      registerCleanup(() => splitRowsContainer.removeEventListener("input", calculateSplits));
    }

    if (addSplitRowBtn && splitRowsContainer) {
      const handleAddRow = () => {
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
      };
      addSplitRowBtn.addEventListener("click", handleAddRow);
      registerCleanup(() => addSplitRowBtn.removeEventListener("click", handleAddRow));
    }
  }

  window.applyCandidate = function (name, coaCode, classType) {
    const selectCoa = document.getElementById("selectCoa");
    const selectClassType = document.getElementById("selectClassType");
    const linkCoaDisplay = document.getElementById("linkCoaDisplay");

    if (selectCoa) selectCoa.value = coaCode;
    if (selectClassType) selectClassType.value = classType;
    if (linkCoaDisplay) linkCoaDisplay.textContent = `${coaCode} · ${name}`;

    showToast(`Applied candidate classification: ${name} (${coaCode})`);
  };

  async function loadDetailData(recordId) {
    try {
      const data = await apiGet(`/reviews/${recordId}`);
      if (!data || !data.id) {
        if (typeof renderDetailEmptyState === "function") {
          renderDetailEmptyState(".main", "Review Item Not Found", "No review item record found with ID #" + recordId + " in the database.", "#/review-queue", "Return to Review Queue");
        }
        return;
      }

      const companyId = data.company_id || data.transaction?.company_id || (window.Auth && window.Auth.getActiveCompanyId ? window.Auth.getActiveCompanyId() : null);

      // Load active Chart of Accounts for this company
      if (companyId) {
        try {
          const coaList = await apiGet(`/chart-of-accounts?company_id=${companyId}&is_active=true`);
          const selectCoa = document.getElementById("selectCoa");
          if (selectCoa && Array.isArray(coaList) && coaList.length > 0) {
            selectCoa.innerHTML = '<option value="">Select COA Account...</option>';
            coaList.forEach(c => {
              const opt = document.createElement("option");
              opt.value = c.id;
              opt.textContent = `${c.account_code} · ${c.account_name} (${c.account_type || ""})`;
              selectCoa.appendChild(opt);
            });
          }
        } catch (coaErr) {
          console.warn("[ReviewDetail] Failed to load COA list:", coaErr);
        }

        // Dynamically find next pending review for the same company (Section 22)
        try {
          const pendingRes = await apiGet(`/reviews?company_id=${companyId}&status=PENDING&limit=10`);
          const items = Array.isArray(pendingRes) ? pendingRes : (pendingRes?.items || []);
          const nextItem = items.find(it => it.id !== recordId);
          const nextLink = document.getElementById("nextReviewLink");
          if (nextLink) {
            if (nextItem) {
              nextLink.href = `#/review-queue/${nextItem.id}`;
              nextLink.title = `Next pending review: #${nextItem.id}`;
            } else {
              nextLink.href = `#/review-queue`;
              nextLink.title = "No more pending reviews";
            }
          }
        } catch (nextErr) {
          console.warn("[ReviewDetail] Failed to resolve next pending review:", nextErr);
        }
      }

      populateReviewData(data);
    } catch (err) {
      console.error("[ReviewDetail] Failed to load review item:", err);
      if (typeof renderDetailEmptyState === "function") {
        renderDetailEmptyState(".main", "Review Item Not Found", "Unable to load review record #" + recordId + ": " + (err.message || err), "#/review-queue", "Return to Review Queue");
      }
    }
  }

  async function init(params = {}) {
    console.log("[PageController] Initializing review-detail with params:", params);
    const hashQuery = window.location.hash.includes("?") ? window.location.hash.split("?")[1] : "";
    const qParams = new URLSearchParams(hashQuery || window.location.search);
    const rawId = params.id || window._currentRouteParamId || (window._currentRouteParams && window._currentRouteParams.id) || qParams.get("id");

    if (!rawId) {
      if (typeof renderDetailEmptyState === "function") {
        renderDetailEmptyState(".main", "No Review Item Selected", "No review item ID was provided or no record was selected.", "#/review-queue", "Return to Review Queue");
      }
      return;
    }

    currentReviewId = parseInt(rawId, 10);
    window._currentRouteParamId = currentReviewId;

    setupEventListeners();
    await loadDetailData(currentReviewId);
  }

  function destroy() {
    console.log("[PageController] Destroying review-detail");
    clearTimeout(toastTimer);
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
