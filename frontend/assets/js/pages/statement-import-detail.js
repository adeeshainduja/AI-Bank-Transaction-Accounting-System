/**
 * Page Controller for statement-import-detail
 * Route: #statement-import-detail (#/statement-imports/:id)
 */

(function () {
  "use strict";

  const BASE_URL = typeof API_BASE_URL !== "undefined" ? API_BASE_URL : "http://127.0.0.1:8000/api/v1";

  // State
  let currentImportId = null;
  let currentDetail = null;
  let activeStatusFilter = "all";
  let currentPage = 1;
  let pageSize = 50;
  let searchTimeout = null;
  let _activeCleanup = [];

  function registerCleanup(fn) {
    if (typeof fn === "function") _activeCleanup.push(fn);
  }

  // --- Safe Helper Functions ---

  function resolveImportId(params) {
    if (params && params.id) return String(params.id);
    if (window._currentRouteParamId) return String(window._currentRouteParamId);
    if (window._currentRouteParams && window._currentRouteParams.id) return String(window._currentRouteParams.id);

    // Hash path extraction fallback: #/statement-imports/24
    const hash = window.location.hash || "";
    const cleanHash = hash.replace(/^#\/?/, "");
    const parts = cleanHash.split("?")[0].split("/").filter(Boolean);
    if (parts[0] === "statement-imports" && parts[1]) {
      return String(parts[1]);
    }

    // Query param fallback (?id=24 or #...?id=24)
    const hashQuery = hash.includes("?") ? hash.split("?")[1] : "";
    const searchParams = new URLSearchParams(hashQuery || window.location.search);
    if (searchParams.get("id")) return String(searchParams.get("id"));

    return null;
  }

  function displayValue(value, fallback = "—") {
    if (value === null || value === undefined || value === "") {
      return fallback;
    }
    return String(value);
  }

  function escapeHtml(val) {
    return String(val ?? "")
      .replaceAll("&", "&amp;")
      .replaceAll("<", "&lt;")
      .replaceAll(">", "&gt;")
      .replaceAll('"', "&quot;")
      .replaceAll("'", "&#039;");
  }

  function formatMoney(value, currency = "LKR") {
    const numeric = Number(value ?? 0);
    if (!Number.isFinite(numeric)) return `${currency} 0.00`;
    try {
      return new Intl.NumberFormat("en-US", {
        style: "currency",
        currency: currency,
        currencyDisplay: "code",
        minimumFractionDigits: 2,
        maximumFractionDigits: 2,
      }).format(numeric);
    } catch (_) {
      return `${currency} ${numeric.toLocaleString("en-US", {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2,
      })}`;
    }
  }

  function formatStatus(status) {
    const map = {
      "NEW": "New",
      "EXTRACTED": "Extracted",
      "AUTO_CLASSIFIED": "Auto Classified",
      "NEEDS_REVIEW": "Needs Review",
      "CONFIRMED": "Confirmed",
      "DUPLICATE": "Duplicate",
      "RECONCILED": "Reconciled",
      "RECONCILIATION_ERROR": "Reconciliation Error",
      "ERROR": "Error",
    };
    return map[status] || displayValue(status, "Extracted");
  }

  function getStatusTagClass(status) {
    const s = String(status || "").toUpperCase();
    if (s === "AUTO_CLASSIFIED") return "tag auto";
    if (s === "NEEDS_REVIEW") return "tag review";
    if (s === "CONFIRMED") return "tag confirmed";
    if (s === "DUPLICATE") return "tag duplicate";
    if (s === "RECONCILED") return "tag auto";
    if (s === "RECONCILIATION_ERROR" || s === "ERROR") return "tag duplicate";
    return "tag extracted";
  }

  function formatConfidenceHtml(confidence) {
    if (confidence === null || confidence === undefined || confidence === "") {
      return "—";
    }
    const val = Number(confidence);
    if (isNaN(val)) return "—";
    const pct = Math.round(val);
    const color = pct >= 90 ? "green" : (pct >= 70 ? "amber" : "red");
    const label = pct >= 90 ? "High" : (pct >= 70 ? "Medium" : "Low");
    return `
      <div class="confidence" title="${label} confidence (${pct}%)">
        <div class="confidence-track"><div class="confidence-fill ${color}" style="width:${Math.min(pct, 100)}%"></div></div>
        <span style="color:var(--${color});font-weight:600;">${pct}%</span>
      </div>
    `;
  }

  function showToast(msg, icon = "info") {
    const toast = document.getElementById("toast");
    if (!toast) {
      console.log("[Toast]", msg);
      return;
    }
    const msgEl = document.getElementById("toastMsg");
    const iconEl = document.getElementById("toastIcon");
    if (msgEl) msgEl.textContent = msg;
    if (iconEl) iconEl.textContent = icon;
    toast.classList.add("show");
    setTimeout(() => toast.classList.remove("show"), 3500);
  }

  // --- Dynamic DOM State Toggling ---

  function showLoading() {
    const pageState = document.getElementById("pageState");
    const loadingState = document.getElementById("loadingState");
    const errorState = document.getElementById("errorState");
    const statementContent = document.getElementById("statementContent");
    const mainContentArea = document.getElementById("mainContentArea");

    if (pageState) pageState.style.display = "block";
    if (loadingState) loadingState.style.display = "flex";
    if (errorState) errorState.style.display = "none";
    if (statementContent) {
      statementContent.hidden = true;
      statementContent.style.display = "none";
    }
    if (mainContentArea) mainContentArea.style.display = "none";
  }

  function showError(message, heading = "Unable to load statement import") {
    const pageState = document.getElementById("pageState");
    const loadingState = document.getElementById("loadingState");
    const errorState = document.getElementById("errorState");
    const errorHeading = document.getElementById("errorHeading");
    const errorMessage = document.getElementById("errorMessage");
    const statementContent = document.getElementById("statementContent");
    const mainContentArea = document.getElementById("mainContentArea");

    if (loadingState) loadingState.style.display = "none";
    if (pageState) pageState.style.display = "block";
    if (errorHeading) errorHeading.textContent = heading;
    if (errorMessage) errorMessage.textContent = message;
    if (errorState) errorState.style.display = "flex";
    if (statementContent) {
      statementContent.hidden = true;
      statementContent.style.display = "none";
    }
    if (mainContentArea) mainContentArea.style.display = "none";
  }

  function showContent() {
    const pageState = document.getElementById("pageState");
    const loadingState = document.getElementById("loadingState");
    const errorState = document.getElementById("errorState");
    const statementContent = document.getElementById("statementContent");
    const mainContentArea = document.getElementById("mainContentArea");

    if (pageState) pageState.style.display = "none";
    if (loadingState) loadingState.style.display = "none";
    if (errorState) errorState.style.display = "none";
    if (statementContent) {
      statementContent.hidden = false;
      statementContent.style.display = "block";
    }
    if (mainContentArea) mainContentArea.style.display = "block";
  }

  // --- API Load Logic ---

  async function loadStatementImport() {
    showLoading();

    if (!currentImportId) {
      console.warn("[StatementImportDetail] Statement import ID is missing.");
      showError("Statement import ID is missing in the URL route (#/statement-imports/:id).", "Missing Parameter");
      return;
    }

    console.log("[StatementImportDetail] Fetching import detail for ID:", currentImportId);

    try {
      let data = null;

      // 1. Try comprehensive detail endpoint
      try {
        if (typeof apiGet === "function") {
          data = await apiGet(`/statement-imports/${encodeURIComponent(currentImportId)}/detail`);
        } else {
          const token = localStorage.getItem("ai_accounting_access_token");
          const companyId = (typeof Auth !== "undefined" && typeof Auth.getActiveCompanyId === "function")
            ? Auth.getActiveCompanyId()
            : (window.AppContext?.currentCompanyId ?? null);
          const headers = { "Accept": "application/json" };
          if (token) headers["Authorization"] = `Bearer ${token}`;
          if (companyId) headers["X-Company-ID"] = String(companyId);

          const res = await fetch(`${BASE_URL}/statement-imports/${encodeURIComponent(currentImportId)}/detail`, { headers });
          if (!res.ok) throw new Error(`HTTP ${res.status}`);
          data = await res.json();
        }
      } catch (errDetail) {
        console.warn("[StatementImportDetail] Detail endpoint error, trying basic endpoint:", errDetail);

        // 2. Fallback to basic statement import endpoint
        if (typeof apiGet === "function") {
          data = await apiGet(`/statement-imports/${encodeURIComponent(currentImportId)}`);
        } else {
          const token = localStorage.getItem("ai_accounting_access_token");
          const companyId = (typeof Auth !== "undefined" && typeof Auth.getActiveCompanyId === "function")
            ? Auth.getActiveCompanyId()
            : (window.AppContext?.currentCompanyId ?? null);
          const headers = { "Accept": "application/json" };
          if (token) headers["Authorization"] = `Bearer ${token}`;
          if (companyId) headers["X-Company-ID"] = String(companyId);

          const res = await fetch(`${BASE_URL}/statement-imports/${encodeURIComponent(currentImportId)}`, { headers });
          if (!res.ok) {
            const errBody = await res.json().catch(() => ({}));
            const err = new Error(errBody.detail || errBody.message || `HTTP ${res.status}`);
            err.status = res.status;
            throw err;
          }
          data = await res.json();
        }
      }

      if (!data) {
        throw new Error("Received empty response from the server.");
      }

      currentDetail = data;

      // Render primary statement view
      renderStatementImport(data);

      // Unhide content and terminate loading state
      showContent();

      // Load transactions asynchronously in background without blocking view
      loadTransactions().catch((err) => {
        console.warn("[StatementImportDetail] Background transaction load error:", err);
      });

    } catch (error) {
      console.error("[StatementImportDetail] Failed to load statement import:", error);

      const status = error.status || (error.message && error.message.includes("404") ? 404 : (error.message && error.message.includes("403") ? 403 : 500));
      if (status === 404) {
        showError(`Statement import #${currentImportId} was not found.`, "Import Not Found (404)");
      } else if (status === 403) {
        showError("You do not have permission to view this statement import in the current company context.", "Access Denied (403)");
      } else if (status >= 500) {
        showError("The server encountered an error while loading this statement import. Please try again.", "Server Error (500)");
      } else {
        showError(error.message || "Unable to communicate with the server.", "Unable to load statement import");
      }
    }
  }

  // --- Render Statement Detail ---

  function renderStatementImport(data) {
    const imp = data.import ?? data.data?.import ?? data;
    const bank = data.bank_account ?? data.data?.bank_account ?? {
      bank_name: imp.bank_name || "Commercial Bank",
      account_name: imp.file_name || "Corporate Account",
      masked_account_number: imp.statement_account_number || "—",
      currency: imp.currency || "LKR",
    };
    const coa = data.chart_account ?? data.data?.chart_account ?? null;
    const summ = data.summary ?? data.data?.summary ?? {
      total_transactions: imp.transaction_count || 0,
      credit_count: 0,
      debit_count: 0,
      auto_classified: 0,
      needs_review: 0,
      confirmed: 0,
      extracted: imp.transaction_count || 0,
      possible_duplicates: 0,
      classification_rate: 0,
    };
    const recon = data.reconciliation ?? data.data?.reconciliation ?? {
      opening_balance: imp.opening_balance,
      total_credit: imp.total_credit,
      total_debit: imp.total_debit,
      closing_balance: imp.closing_balance,
      calculated_closing_balance: imp.closing_balance,
      difference: "0.00",
      running_balance_rows_checked: imp.transaction_count || 0,
      running_balance_rows_matched: imp.transaction_count || 0,
      is_reconciled: imp.import_status === "RECONCILED",
    };
    const conf = data.classification ?? data.data?.classification ?? {
      high_confidence: summ.auto_classified || 0,
      medium_confidence: 0,
      low_confidence: summ.needs_review || 0,
    };
    const currency = bank.currency || imp.currency || "LKR";

    // Setup Review Queue Links with current Import ID (SPA hash based)
    const queueUrl = `#/review-queue?statement_import_id=${encodeURIComponent(currentImportId)}`;
    const reviewBatchBtn = document.getElementById("reviewBatchBtn");
    const reviewAttentionBtn = document.getElementById("reviewAttentionBtn");
    const bottomReviewBtn = document.getElementById("bottomReviewBtn");
    if (reviewBatchBtn) reviewBatchBtn.href = queueUrl;
    if (reviewAttentionBtn) reviewAttentionBtn.href = queueUrl;
    if (bottomReviewBtn) bottomReviewBtn.href = queueUrl;

    // Header & Context
    const headerImportTitle = document.getElementById("headerImportTitle");
    const breadcrumbPeriod = document.getElementById("breadcrumbPeriod");
    const batchPillText = document.getElementById("batchPillText");
    const statementTitle = document.getElementById("statementTitle");
    const dayPill = document.getElementById("dayPill");
    const metaBank = document.getElementById("metaBank");
    const metaAccount = document.getElementById("metaAccount");
    const metaUpload = document.getElementById("metaUpload");
    const metaFile = document.getElementById("metaFile");

    let periodLabel = "Statement";
    if (imp.statement_start_date) {
      const d = new Date(imp.statement_start_date);
      periodLabel = !isNaN(d) ? d.toLocaleDateString("en-GB", { month: "long", year: "numeric" }) : imp.statement_start_date;
    }

    if (headerImportTitle) headerImportTitle.textContent = imp.period_title || `${periodLabel} Statement #${imp.id}`;
    if (breadcrumbPeriod) breadcrumbPeriod.textContent = periodLabel;
    if (batchPillText) batchPillText.textContent = `Batch #${imp.id} · ${formatStatus(imp.import_status)}`;
    if (statementTitle) statementTitle.textContent = imp.period_title || `${periodLabel} Statement`;

    // Day count calculation
    if (imp.statement_start_date && imp.statement_end_date) {
      const s = new Date(imp.statement_start_date);
      const e = new Date(imp.statement_end_date);
      const diff = Math.floor((e - s) / 86400000) + 1;
      if (dayPill) dayPill.textContent = diff > 0 ? `${diff} Days` : "Period";
    } else {
      if (dayPill) dayPill.textContent = "Period";
    }

    if (metaBank) metaBank.textContent = displayValue(bank.bank_name);
    if (metaAccount) metaAccount.innerHTML = `${displayValue(bank.account_name)} <strong>${displayValue(bank.masked_account_number || bank.account_number)}</strong>`;

    const uploadDateFormatted = typeof formatDateTime === "function"
      ? formatDateTime(imp.uploaded_at, { format: "human" })
      : (imp.uploaded_at ? new Date(imp.uploaded_at).toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" }) : "—");
    if (metaUpload) metaUpload.innerHTML = `Uploaded ${uploadDateFormatted} by <strong>${displayValue(data.uploaded_by_name, "Finance Lead")}</strong>`;

    const fileSizeStr = data.file_size_formatted ? ` (${data.file_size_formatted})` : "";
    if (metaFile) metaFile.textContent = `${displayValue(imp.file_name)}${fileSizeStr}`;

    // Update Action Button texts
    const reviewCount = Number(summ.needs_review ?? 0);
    const reviewBatchBtnText = document.getElementById("reviewBatchBtnText");
    const bottomReviewBtnText = document.getElementById("bottomReviewBtnText");
    if (reviewBatchBtnText) {
      reviewBatchBtnText.textContent = reviewCount > 0 ? `Review Queue (${reviewCount})` : "Review Queue";
    }
    if (bottomReviewBtnText) {
      bottomReviewBtnText.textContent = reviewCount > 0 ? `Review Remaining ${reviewCount} Items` : "Open Review Queue";
    }

    // Attention Section
    const attentionSection = document.getElementById("attentionSection");
    const attentionBadge = document.getElementById("attentionBadge");
    const attentionCopy = document.getElementById("attentionCopy");
    const dockReadinessText = document.getElementById("dockReadinessText");

    if (reviewCount > 0) {
      if (attentionSection) attentionSection.style.display = "flex";
      if (attentionBadge) attentionBadge.textContent = `${reviewCount} Queue Items`;
      if (attentionCopy) {
        attentionCopy.innerHTML = `<strong>${summ.auto_classified ?? 0} of ${summ.total_transactions ?? 0}</strong> transactions classified automatically (${summ.classification_rate ?? 0}%). ${reviewCount} items require human review in this import before final accounting actions.`;
      }
      if (dockReadinessText) {
        dockReadinessText.innerHTML = `<strong>Batch Readiness:</strong> ${reviewCount} transactions pending triage in this import before journal posting.`;
      }
    } else {
      if (attentionSection) attentionSection.style.display = "none";
      if (dockReadinessText) {
        dockReadinessText.innerHTML = `<strong>Batch Readiness:</strong> All transactions verified and ready for accounting workflow.`;
      }
    }

    // Top Summary Metrics
    const metricTotalExtracted = document.getElementById("metricTotalExtracted");
    const metricImportStatus = document.getElementById("metricImportStatus");
    const metricTotalCredits = document.getElementById("metricTotalCredits");
    const metricCreditsCount = document.getElementById("metricCreditsCount");
    const metricTotalDebits = document.getElementById("metricTotalDebits");
    const metricDebitsCount = document.getElementById("metricDebitsCount");
    const metricAutoClassified = document.getElementById("metricAutoClassified");
    const metricAutoClassifiedPct = document.getElementById("metricAutoClassifiedPct");
    const metricNeedsConfirmation = document.getElementById("metricNeedsConfirmation");
    const metricNeedsConfirmationPct = document.getElementById("metricNeedsConfirmationPct");
    const metricDuplicates = document.getElementById("metricDuplicates");
    const metricDuplicatesSub = document.getElementById("metricDuplicatesSub");

    if (metricTotalExtracted) metricTotalExtracted.textContent = displayValue(summ.total_transactions, "0");
    if (metricImportStatus) metricImportStatus.textContent = `Status: ${formatStatus(imp.import_status)}`;
    if (metricTotalCredits) metricTotalCredits.textContent = `+${formatMoney(recon.total_credit, currency)}`;
    if (metricCreditsCount) metricCreditsCount.textContent = `${summ.credit_count ?? 0} incoming entries`;
    if (metricTotalDebits) metricTotalDebits.textContent = `-${formatMoney(recon.total_debit, currency)}`;
    if (metricDebitsCount) metricDebitsCount.textContent = `${summ.debit_count ?? 0} outgoing entries`;
    if (metricAutoClassified) metricAutoClassified.textContent = displayValue(summ.auto_classified, "0");
    if (metricAutoClassifiedPct) metricAutoClassifiedPct.textContent = `${summ.classification_rate ?? 0}%`;
    if (metricNeedsConfirmation) metricNeedsConfirmation.textContent = displayValue(reviewCount, "0");

    const reviewPct = (summ.total_transactions && Number(summ.total_transactions) > 0)
      ? ((reviewCount / Number(summ.total_transactions)) * 100).toFixed(1)
      : "0.0";
    if (metricNeedsConfirmationPct) metricNeedsConfirmationPct.textContent = `${reviewPct}%`;

    if (metricDuplicates) metricDuplicates.textContent = displayValue(summ.possible_duplicates, "0");
    if (metricDuplicatesSub) {
      if (recon.is_reconciled) {
        metricDuplicatesSub.textContent = "Balance fully reconciled";
      } else {
        metricDuplicatesSub.textContent = `Variance: ${displayValue(recon.difference, "0.00")} ${currency}`;
      }
    }

    // Information Card
    const infoHash = document.getElementById("infoHash");
    const infoBank = document.getElementById("infoBank");
    const infoAccount = document.getElementById("infoAccount");
    const infoCurrency = document.getElementById("infoCurrency");
    const infoPeriod = document.getElementById("infoPeriod");
    const infoCoa = document.getElementById("infoCoa");
    const infoUploadedBy = document.getElementById("infoUploadedBy");

    if (infoHash) {
      if (data.file_hash) {
        infoHash.textContent = `SHA256: ${data.file_hash}`;
        infoHash.style.display = "block";
      } else {
        infoHash.style.display = "none";
      }
    }
    if (infoBank) infoBank.textContent = displayValue(bank.bank_name);
    if (infoAccount) infoAccount.textContent = `${displayValue(bank.account_name)} ${displayValue(bank.masked_account_number || bank.account_number)}`;
    if (infoCurrency) infoCurrency.textContent = `${currency}`;
    if (infoPeriod) {
      infoPeriod.textContent = imp.statement_start_date && imp.statement_end_date
        ? `${imp.statement_start_date} – ${imp.statement_end_date}`
        : (imp.statement_start_date || "—");
    }
    if (infoCoa) {
      if (coa) {
        infoCoa.textContent = `${coa.account_code} · ${coa.account_name} (${coa.account_type})`;
      } else {
        infoCoa.textContent = "Not mapped";
      }
    }
    if (infoUploadedBy) infoUploadedBy.textContent = displayValue(data.uploaded_by_name, "Finance Lead");

    // Reconciliation Card
    const reconStatusBadge = document.getElementById("reconStatusBadge");
    const reconDesc = document.getElementById("reconDesc");
    const eqOpening = document.getElementById("eqOpening");
    const eqOpeningDate = document.getElementById("eqOpeningDate");
    const eqCredits = document.getElementById("eqCredits");
    const eqCreditsSub = document.getElementById("eqCreditsSub");
    const eqDebits = document.getElementById("eqDebits");
    const eqDebitsSub = document.getElementById("eqDebitsSub");
    const eqCalculated = document.getElementById("eqCalculated");
    const eqDifference = document.getElementById("eqDifference");
    const integrityMatched = document.getElementById("integrityMatched");
    const integrityGapText = document.getElementById("integrityGapText");

    if (recon.is_reconciled) {
      if (reconStatusBadge) {
        reconStatusBadge.className = "recon-status";
        reconStatusBadge.style.background = "var(--green-bg)";
        reconStatusBadge.style.color = "var(--green)";
        reconStatusBadge.innerHTML = '<span class="dot"></span>100% Math Match (0.00 Variance)';
      }
      if (reconDesc) {
        reconDesc.textContent = "Opening balance plus total credits minus total debits matches the extracted closing balance.";
      }
    } else {
      if (reconStatusBadge) {
        reconStatusBadge.className = "recon-status";
        reconStatusBadge.style.background = "var(--red-bg)";
        reconStatusBadge.style.color = "var(--red)";
        reconStatusBadge.innerHTML = `<span class="dot" style="background:var(--red)"></span>Discrepancy: ${displayValue(recon.difference, "0.00")} ${currency}`;
      }
      if (reconDesc) {
        reconDesc.textContent = `Reconciliation variance detected! Difference: ${displayValue(recon.difference, "0.00")} ${currency}.`;
      }
    }

    if (eqOpening) eqOpening.textContent = formatMoney(recon.opening_balance ?? 0, currency);
    if (eqOpeningDate) eqOpeningDate.textContent = displayValue(imp.statement_start_date, "Start Date");
    if (eqCredits) eqCredits.textContent = `+${formatMoney(recon.total_credit, currency)}`;
    if (eqCreditsSub) eqCreditsSub.textContent = `${summ.credit_count ?? 0} Transactions`;
    if (eqDebits) eqDebits.textContent = `-${formatMoney(recon.total_debit, currency)}`;
    if (eqDebitsSub) eqDebitsSub.textContent = `${summ.debit_count ?? 0} Transactions`;
    if (eqCalculated) eqCalculated.textContent = formatMoney(recon.statement_closing_balance ?? recon.calculated_closing_balance, currency);
    if (eqDifference) eqDifference.textContent = `Variance: ${displayValue(recon.difference, "0.00")} ${currency}`;

    if (integrityMatched) integrityMatched.textContent = `${recon.running_balance_rows_matched ?? 0} of ${recon.running_balance_rows_checked ?? 0}`;
    if (integrityGapText) {
      integrityGapText.textContent = recon.running_balance_rows_matched === recon.running_balance_rows_checked ? "Zero Gaps" : "Discrepancy in Rows";
    }

    // Classification Progress Card
    const classProgressMeta = document.getElementById("classProgressMeta");
    const segmentedBar = document.getElementById("segmentedBar");
    const legendAuto = document.getElementById("legendAuto");
    const legendReview = document.getElementById("legendReview");
    const confHigh = document.getElementById("confHigh");
    const confMed = document.getElementById("confMed");
    const confLow = document.getElementById("confLow");

    if (classProgressMeta) classProgressMeta.textContent = `${displayValue(summ.total_transactions, "0")} Transactions`;
    const classRate = Number(summ.classification_rate ?? 0);
    if (segmentedBar) {
      segmentedBar.innerHTML = `
        <div class="auto" style="width:${classRate}%"></div>
        <div class="review" style="width:${100 - classRate}%"></div>
      `;
    }
    if (legendAuto) legendAuto.innerHTML = `<span class="dot"></span>Auto Classified (${summ.auto_classified ?? 0} / ${classRate}%)`;
    if (legendReview) legendReview.innerHTML = `<span class="dot"></span>Needs Review (${reviewCount} / ${(100 - classRate).toFixed(1)}%)`;

    if (confHigh) confHigh.textContent = displayValue(conf.high_confidence, "0");
    if (confMed) confMed.textContent = displayValue(conf.medium_confidence, "0");
    if (confLow) confLow.textContent = displayValue(conf.low_confidence, "0");

    // Top Categories
    const topCategoriesCurrency = document.getElementById("topCategoriesCurrency");
    const topCategoriesContainer = document.getElementById("topCategoriesContainer");
    if (topCategoriesCurrency) topCategoriesCurrency.textContent = `${currency} Total`;
    if (topCategoriesContainer) {
      if (!data.top_categories || data.top_categories.length === 0) {
        topCategoriesContainer.innerHTML = '<div style="color:var(--muted);font-size:12px;">No categorized entries yet.</div>';
      } else {
        topCategoriesContainer.innerHTML = data.top_categories
          .map((cat) => {
            const isUnresolved = (cat.name || "").toLowerCase().includes("unresolved");
            const barClass = isUnresolved ? "bar-fill amber" : "bar-fill";
            const textStyle = isUnresolved ? 'style="color:var(--amber)"' : "";
            return `
              <div>
                <div class="category-head">
                  <strong ${textStyle}>${escapeHtml(cat.name)} (${cat.transaction_count} txns)</strong>
                  <span ${textStyle}>${formatMoney(cat.amount, currency)}</span>
                </div>
                <div class="bar"><div class="${barClass}" style="width:${Math.min(cat.percentage ?? 0, 100)}%"></div></div>
              </div>
            `;
          })
          .join("");
      }
    }

    // Processing History
    const historyListContainer = document.getElementById("historyListContainer");
    if (historyListContainer) {
      if (!data.processing_history || data.processing_history.length === 0) {
        historyListContainer.innerHTML = '<div style="color:var(--muted);font-size:12px;">No processing history available.</div>';
      } else {
        historyListContainer.innerHTML = data.processing_history
          .map((h) => `
            <div class="history-item">
              <span class="history-time">${escapeHtml(h.time)}</span>
              <span>${escapeHtml(h.message || h.event)}</span>
            </div>
          `)
          .join("");
      }
    }

    // Review Section - Dynamic State & Compact Empty State
    renderReviewSection(reviewCount, data.review_preview, currency);

    // Filter Buttons counts
    const filterBtnAll = document.getElementById("filterBtnAll");
    const filterBtnReview = document.getElementById("filterBtnReview");
    const filterBtnAuto = document.getElementById("filterBtnAuto");
    const filterBtnExtracted = document.getElementById("filterBtnExtracted");
    const totalTx = Number(summ.total_transactions ?? 0);
    const autoTx = Number(summ.auto_classified ?? 0);
    const extractedCount = Number(summ.extracted ?? (totalTx - autoTx - reviewCount));
    if (filterBtnAll) filterBtnAll.textContent = `All (${totalTx})`;
    if (filterBtnReview) filterBtnReview.textContent = `Needs Review (${reviewCount})`;
    if (filterBtnAuto) filterBtnAuto.textContent = `Auto Classified (${autoTx})`;
    if (filterBtnExtracted) filterBtnExtracted.textContent = `Extracted (${extractedCount})`;
  }

  // --- Render Review Section ---

  function renderReviewSection(reviewCount, reviewPreviewItems, currency) {
    const reviewSection = document.getElementById("reviewSection");
    if (!reviewSection) return;

    if (reviewCount === 0 || !reviewPreviewItems || reviewPreviewItems.length === 0) {
      reviewSection.innerHTML = `
        <div class="compact-review-empty">
          <div class="compact-empty-left">
            <span class="material-symbols-outlined check-icon">check_circle</span>
            <div>
              <strong>✓ No transactions in this import currently require review.</strong>
              <p>All extracted transactions have been auto-classified or verified.</p>
            </div>
          </div>
          <a class="btn" href="#/review-queue">Open Review Queue</a>
        </div>
      `;
    } else {
      const rowsHtml = reviewPreviewItems.map((r) => {
        const isCredit = r.direction === "IN";
        const amtClass = isCredit ? "amount-in" : "amount-out";
        const amtSign = isCredit ? "+" : "-";
        return `
          <tr class="review-row">
            <td class="mono">${escapeHtml(r.transaction_date)}</td>
            <td><strong>${escapeHtml(r.original_description)}</strong></td>
            <td class="right ${amtClass} mono">${amtSign}${formatMoney(r.amount, currency)}</td>
            <td><span class="tag review">${escapeHtml(r.suggested_classification || "Unclassified")}</span></td>
            <td>${formatConfidenceHtml(r.confidence)}</td>
            <td>${escapeHtml(r.review_reason || r.question || "Pending triage")}</td>
            <td class="right"><a class="btn-table-action review" href="#/review-queue?transaction_id=${r.transaction_id}">Triage</a></td>
          </tr>
        `;
      }).join("");

      reviewSection.innerHTML = `
        <div class="section-head-row">
          <div>
            <div class="section-title-with-dot">
              <span class="amber-dot"></span>
              <h2>Items Needing Review in This Import (${reviewCount})</h2>
            </div>
            <p>Transactions flagged for counterparty, account purpose, or split resolution.</p>
          </div>
          <a class="btn primary" href="#/review-queue?statement_import_id=${encodeURIComponent(currentImportId)}">
            Launch Batch Review Queue
            <span class="material-symbols-outlined">arrow_forward</span>
          </a>
        </div>
        <div class="table-scroll">
          <table class="transaction-table">
            <thead>
              <tr>
                <th>Date</th>
                <th>Bank Narrative</th>
                <th class="right">Amount</th>
                <th>Suggestion</th>
                <th>Confidence</th>
                <th>Review Reason</th>
                <th class="right">Action</th>
              </tr>
            </thead>
            <tbody>
              ${rowsHtml}
            </tbody>
          </table>
        </div>
      `;
    }
  }

  // --- Load Paginated Ledger Transactions ---

  async function loadTransactions() {
    const ledgerTableBody = document.querySelector("#ledgerTable tbody");
    if (!ledgerTableBody) return;

    ledgerTableBody.innerHTML = `
      <tr>
        <td colspan="14" style="text-align:center;color:var(--muted);padding:24px;">
          <div class="loading-spinner" style="margin:0 auto 10px;"></div>
          Loading transactions...
        </td>
      </tr>
    `;

    try {
      const searchInput = document.getElementById("transactionSearch");
      const directionFilter = document.getElementById("directionFilter");

      const queryParams = new URLSearchParams({
        statement_import_id: String(currentImportId),
        page: String(currentPage),
        page_size: String(pageSize),
      });

      if (searchInput && searchInput.value.trim()) {
        queryParams.append("search", searchInput.value.trim());
      }
      if (activeStatusFilter && activeStatusFilter !== "all") {
        queryParams.append("status", activeStatusFilter);
      }
      if (directionFilter && directionFilter.value) {
        queryParams.append("direction", directionFilter.value);
      }

      let data = null;
      if (typeof apiGet === "function") {
        data = await apiGet(`/transactions?${queryParams.toString()}`);
      } else {
        const token = localStorage.getItem("ai_accounting_access_token");
        const companyId = (typeof Auth !== "undefined" && typeof Auth.getActiveCompanyId === "function")
          ? Auth.getActiveCompanyId()
          : (window.AppContext?.currentCompanyId ?? null);
        const headers = { "Accept": "application/json" };
        if (token) headers["Authorization"] = `Bearer ${token}`;
        if (companyId) headers["X-Company-ID"] = String(companyId);

        const res = await fetch(`${BASE_URL}/transactions?${queryParams.toString()}`, { headers });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        data = await res.json();
      }

      renderTransactions(data);
    } catch (err) {
      console.error("[StatementImportDetail] Failed to load transactions:", err);
      ledgerTableBody.innerHTML = `
        <tr>
          <td colspan="14" style="text-align:center;color:var(--red);padding:24px;">
            Unable to load transactions: ${escapeHtml(err.message || "Request failed")}
          </td>
        </tr>
      `;
    }
  }

  function renderTransactions(data) {
    const ledgerTableBody = document.querySelector("#ledgerTable tbody");
    const paginationText = document.getElementById("paginationText");
    if (!ledgerTableBody) return;

    const items = data.items || [];
    const total = data.total || 0;
    const pages = data.pages || 1;

    if (items.length === 0) {
      ledgerTableBody.innerHTML = `
        <tr>
          <td colspan="14" style="text-align:center;color:var(--muted);padding:28px;">
            No transactions found matching the selected criteria.
          </td>
        </tr>
      `;
      if (paginationText) paginationText.textContent = "Showing 0 transactions";
      renderPaginationControls(1);
      return;
    }

    const startIdx = (currentPage - 1) * pageSize + 1;
    const endIdx = Math.min(currentPage * pageSize, total);
    if (paginationText) {
      paginationText.textContent = `Showing ${startIdx}–${endIdx} of ${total} transactions`;
    }

    ledgerTableBody.innerHTML = items
      .map((t) => {
        const isCredit = t.direction === "IN" || t.flow === "IN";
        const flowValue = isCredit ? "IN" : "OUT";
        const flowTagClass = isCredit ? "tag in" : "tag out";

        const currency = t.currency || "LKR";
        const amtNumeric = Math.abs(Number(t.amount || 0));
        const formattedAmount = `${isCredit ? "+" : "-"}${currency} ${amtNumeric.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
        const amountClass = isCredit ? "amount-in" : "amount-out";

        const debitDisplay = !isCredit && (t.debit_amount != null || t.amount != null)
          ? `${currency} ${Number(t.debit_amount ?? t.amount).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
          : "—";

        const creditDisplay = isCredit && (t.credit_amount != null || t.amount != null)
          ? `${currency} ${Number(t.credit_amount ?? t.amount).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
          : "—";

        const balanceDisplay = (t.balance !== null && t.balance !== undefined && t.balance !== "—")
          ? `${currency} ${Number(t.balance).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
          : "—";

        const rawStatus = t.processing_status || t.raw_status || (t.requires_review ? "NEEDS_REVIEW" : "EXTRACTED");
        const statusText = formatStatus(rawStatus);
        const statusTagClass = getStatusTagClass(rawStatus);
        const isReviewRow = rawStatus === "NEEDS_REVIEW";
        const rowClass = isReviewRow ? 'class="review-row"' : "";

        const typeDisplay = displayValue(t.transaction_type ?? t.type);
        const refDisplay = displayValue(t.transaction_reference ?? t.reference);
        const merchantDisplay = displayValue(t.merchant_name ?? t.normalized_entity);
        const classificationDisplay = displayValue(t.classification, "Unclassified");

        const actionHtml = `
          <a class="btn-table-action" href="#/transactions/${t.id}">
            View Details
          </a>
        `;

        return `
          <tr ${rowClass}>
            <!-- Source Bank Data -->
            <td class="mono" style="white-space:nowrap;">${escapeHtml(t.transaction_date)}</td>
            <td style="max-width:260px;"><strong>${escapeHtml(t.original_description)}</strong></td>
            <td class="center"><span class="${flowTagClass}">${flowValue}</span></td>
            <td class="right ${amountClass} mono" style="white-space:nowrap;">${formattedAmount}</td>
            <td class="right amount-out mono" style="white-space:nowrap;">${debitDisplay}</td>
            <td class="right amount-in mono" style="white-space:nowrap;">${creditDisplay}</td>
            <td class="right mono" style="white-space:nowrap;">${balanceDisplay}</td>
            <td class="center">${escapeHtml(typeDisplay)}</td>
            <td class="mono" style="white-space:nowrap;">${escapeHtml(refDisplay)}</td>
            <!-- AI Classification Data -->
            <td class="cell-divider">${escapeHtml(merchantDisplay)}</td>
            <td><span class="tag">${escapeHtml(classificationDisplay)}</span></td>
            <td>${formatConfidenceHtml(t.confidence)}</td>
            <td><span class="${statusTagClass}">${escapeHtml(statusText)}</span></td>
            <td class="right">${actionHtml}</td>
          </tr>
        `;
      })
      .join("");

    renderPaginationControls(pages);
  }

  function renderPaginationControls(pages) {
    const paginationControls = document.getElementById("paginationControls");
    if (!paginationControls) return;
    paginationControls.innerHTML = "";

    const prevBtn = document.createElement("button");
    prevBtn.className = "page-btn";
    prevBtn.textContent = "Previous";
    prevBtn.disabled = currentPage <= 1;
    prevBtn.addEventListener("click", () => {
      if (currentPage > 1) {
        currentPage--;
        loadTransactions();
      }
    });
    paginationControls.appendChild(prevBtn);

    const currBtn = document.createElement("button");
    currBtn.className = "page-btn active";
    currBtn.setAttribute("aria-current", "page");
    currBtn.textContent = String(currentPage || 1);
    paginationControls.appendChild(currBtn);

    const nextBtn = document.createElement("button");
    nextBtn.className = "page-btn";
    nextBtn.textContent = "Next";
    nextBtn.disabled = currentPage >= pages;
    nextBtn.addEventListener("click", () => {
      if (currentPage < pages) {
        currentPage++;
        loadTransactions();
      }
    });
    paginationControls.appendChild(nextBtn);
  }

  // --- Setup Static Event Listeners ---

  function initEvents() {
    const retryBtn = document.getElementById("retryBtn");
    if (retryBtn) {
      const onRetry = () => loadStatementImport();
      retryBtn.addEventListener("click", onRetry);
      registerCleanup(() => retryBtn.removeEventListener("click", onRetry));
    }

    const viewOriginalFileBtn = document.getElementById("viewOriginalFileBtn");
    if (viewOriginalFileBtn) {
      const onViewFile = async () => {
        try {
          const token = localStorage.getItem("ai_accounting_access_token");
          const companyId = (typeof Auth !== "undefined" && typeof Auth.getActiveCompanyId === "function")
            ? Auth.getActiveCompanyId()
            : (window.AppContext?.currentCompanyId ?? null);
          const headers = {};
          if (token) headers["Authorization"] = `Bearer ${token}`;
          if (companyId) headers["X-Company-ID"] = String(companyId);

          const res = await fetch(`${BASE_URL}/statement-imports/${encodeURIComponent(currentImportId)}/file`, { headers });
          if (!res.ok) throw new Error("Unable to view file");
          const blob = await res.blob();
          const blobUrl = URL.createObjectURL(blob);
          window.open(blobUrl, "_blank");
        } catch (e) {
          showToast("Error opening file: " + e.message, "error");
        }
      };
      viewOriginalFileBtn.addEventListener("click", onViewFile);
      registerCleanup(() => viewOriginalFileBtn.removeEventListener("click", onViewFile));
    }

    const downloadOriginalFileBtn = document.getElementById("downloadOriginalFileBtn");
    if (downloadOriginalFileBtn) {
      const onDownloadFile = async () => {
        try {
          const token = localStorage.getItem("ai_accounting_access_token");
          const companyId = (typeof Auth !== "undefined" && typeof Auth.getActiveCompanyId === "function")
            ? Auth.getActiveCompanyId()
            : (window.AppContext?.currentCompanyId ?? null);
          const headers = {};
          if (token) headers["Authorization"] = `Bearer ${token}`;
          if (companyId) headers["X-Company-ID"] = String(companyId);

          const res = await fetch(`${BASE_URL}/statement-imports/${encodeURIComponent(currentImportId)}/file?download=true`, { headers });
          if (!res.ok) throw new Error("Unable to download file");
          const blob = await res.blob();
          const blobUrl = URL.createObjectURL(blob);
          const a = document.createElement("a");
          a.href = blobUrl;
          const fileName = currentDetail?.import?.file_name || currentDetail?.file_name || "statement_file";
          a.download = fileName;
          document.body.appendChild(a);
          a.click();
          setTimeout(() => { a.remove(); URL.revokeObjectURL(blobUrl); }, 1000);
        } catch (e) {
          showToast("Error downloading file: " + e.message, "error");
        }
      };
      downloadOriginalFileBtn.addEventListener("click", onDownloadFile);
      registerCleanup(() => downloadOriginalFileBtn.removeEventListener("click", onDownloadFile));
    }

    const exportCsvBtn = document.getElementById("exportCsvBtn");
    if (exportCsvBtn) {
      const onExportCsv = async () => {
        try {
          const token = localStorage.getItem("ai_accounting_access_token");
          const companyId = (typeof Auth !== "undefined" && typeof Auth.getActiveCompanyId === "function")
            ? Auth.getActiveCompanyId()
            : (window.AppContext?.currentCompanyId ?? null);
          const headers = {};
          if (token) headers["Authorization"] = `Bearer ${token}`;
          if (companyId) headers["X-Company-ID"] = String(companyId);

          const res = await fetch(`${BASE_URL}/statement-imports/${encodeURIComponent(currentImportId)}/transactions/export`, { headers });
          if (!res.ok) throw new Error("Unable to export transactions");
          const blob = await res.blob();
          const blobUrl = URL.createObjectURL(blob);
          const a = document.createElement("a");
          a.href = blobUrl;
          a.download = `statement_${currentImportId}_transactions.csv`;
          document.body.appendChild(a);
          a.click();
          setTimeout(() => { a.remove(); URL.revokeObjectURL(blobUrl); }, 1000);
        } catch (e) {
          showToast("Error exporting CSV: " + e.message, "error");
        }
      };
      exportCsvBtn.addEventListener("click", onExportCsv);
      registerCleanup(() => exportCsvBtn.removeEventListener("click", onExportCsv));
    }

    const auditHashBtn = document.getElementById("auditHashBtn");
    if (auditHashBtn) {
      const onAuditHash = () => {
        const hash = currentDetail?.file_hash || currentDetail?.import?.file_hash;
        if (hash) {
          showToast(`Audit SHA-256 Fingerprint: ${hash}`, "fingerprint");
        } else {
          showToast("No cryptographic hash recorded for this import.", "info");
        }
      };
      auditHashBtn.addEventListener("click", onAuditHash);
      registerCleanup(() => auditHashBtn.removeEventListener("click", onAuditHash));
    }

    const overflowTrigger = document.getElementById("overflowTrigger");
    const overflowMenu = document.getElementById("overflowMenu");
    if (overflowTrigger && overflowMenu) {
      const toggleMenu = (e) => {
        e.stopPropagation();
        overflowMenu.classList.toggle("open");
      };
      const closeMenu = (e) => {
        if (!overflowMenu.contains(e.target) && !overflowTrigger.contains(e.target)) {
          overflowMenu.classList.remove("open");
        }
      };
      overflowTrigger.addEventListener("click", toggleMenu);
      document.addEventListener("click", closeMenu);
      registerCleanup(() => {
        overflowTrigger.removeEventListener("click", toggleMenu);
        document.removeEventListener("click", closeMenu);
      });
    }

    const filterButtons = Array.from(document.querySelectorAll(".filter-btn[data-filter]"));
    filterButtons.forEach((btn) => {
      const onFilterClick = () => {
        activeStatusFilter = btn.dataset.filter;
        filterButtons.forEach((b) => b.classList.toggle("active", b === btn));
        currentPage = 1;
        loadTransactions();
      };
      btn.addEventListener("click", onFilterClick);
      registerCleanup(() => btn.removeEventListener("click", onFilterClick));
    });

    const searchInput = document.getElementById("transactionSearch");
    if (searchInput) {
      const onSearchInput = () => {
        clearTimeout(searchTimeout);
        searchTimeout = setTimeout(() => {
          currentPage = 1;
          loadTransactions();
        }, 300);
      };
      searchInput.addEventListener("input", onSearchInput);
      registerCleanup(() => {
        searchInput.removeEventListener("input", onSearchInput);
        clearTimeout(searchTimeout);
      });
    }

    const directionFilter = document.getElementById("directionFilter");
    if (directionFilter) {
      const onDirectionChange = () => {
        currentPage = 1;
        loadTransactions();
      };
      directionFilter.addEventListener("change", onDirectionChange);
      registerCleanup(() => directionFilter.removeEventListener("change", onDirectionChange));
    }

    const perPageSelect = document.getElementById("perPageSelect");
    if (perPageSelect) {
      const onPerPageChange = (e) => {
        pageSize = parseInt(e.target.value, 10) || 50;
        currentPage = 1;
        loadTransactions();
      };
      perPageSelect.addEventListener("change", onPerPageChange);
      registerCleanup(() => perPageSelect.removeEventListener("change", onPerPageChange));
    }
  }

  // --- Page Controller API ---

  async function init(params = {}) {
    console.log("[PageController] Initializing statement-import-detail with params:", params);

    // Clean up previous event bindings
    destroy();

    // Resolve import ID from all available sources
    currentImportId = resolveImportId(params);
    if (currentImportId) {
      window._currentRouteParamId = currentImportId;
    }

    // Reset pagination and filter state
    currentPage = 1;
    activeStatusFilter = "all";

    // Bind event handlers
    initEvents();

    // Load data from backend
    await loadStatementImport();
  }

  function destroy() {
    console.log("[PageController] Destroying statement-import-detail");
    while (_activeCleanup.length > 0) {
      const cleanup = _activeCleanup.pop();
      try { cleanup(); } catch (e) { console.warn(e); }
    }
    clearTimeout(searchTimeout);
  }

  // Register in SPA global registry
  window.PageControllers = window.PageControllers || {};
  window.PageControllers["statement-import-detail"] = { init, destroy };

  if (typeof module !== "undefined" && module.exports) {
    module.exports = { init, destroy };
  }
})();
