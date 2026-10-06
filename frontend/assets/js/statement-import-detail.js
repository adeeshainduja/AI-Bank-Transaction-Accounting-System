/**
 * Statement Import Detail Controller
 * Connects frontend/statement-import-detail.html to FastAPI endpoints:
 * - GET /api/v1/statement-imports/{id}/detail
 * - GET /api/v1/statement-imports/{id}/file
 * - GET /api/v1/statement-imports/{id}/transactions/export
 * - GET /api/v1/transactions?statement_import_id={id}&page=...
 */

document.addEventListener("DOMContentLoaded", async () => {
  const params = new URLSearchParams(window.location.search);
  const importId = params.get("id");

  // DOM Elements - Shell & State
  const loadingState = document.getElementById("loadingState");
  const errorState = document.getElementById("errorState");
  const errorMessage = document.getElementById("errorMessage");
  const retryBtn = document.getElementById("retryBtn");
  const mainContentArea = document.getElementById("mainContentArea");

  // Header & Metadata
  const headerImportTitle = document.getElementById("headerImportTitle");
  const breadcrumbPeriod = document.getElementById("breadcrumbPeriod");
  const batchPillText = document.getElementById("batchPillText");
  const statementTitle = document.getElementById("statementTitle");
  const dayPill = document.getElementById("dayPill");
  const metaBank = document.getElementById("metaBank");
  const metaAccount = document.getElementById("metaAccount");
  const metaUpload = document.getElementById("metaUpload");
  const metaFile = document.getElementById("metaFile");

  // Action Buttons
  const viewOriginalFileBtn = document.getElementById("viewOriginalFileBtn");
  const downloadOriginalFileBtn = document.getElementById("downloadOriginalFileBtn");
  const exportCsvBtn = document.getElementById("exportCsvBtn");
  const auditHashBtn = document.getElementById("auditHashBtn");
  const reviewBatchBtn = document.getElementById("reviewBatchBtn");
  const reviewBatchBtnText = document.getElementById("reviewBatchBtnText");
  const reviewAttentionBtn = document.getElementById("reviewAttentionBtn");
  const bottomReviewBtn = document.getElementById("bottomReviewBtn");
  const bottomReviewBtnText = document.getElementById("bottomReviewBtnText");

  // Attention Section
  const attentionSection = document.getElementById("attentionSection");
  const attentionTitle = document.getElementById("attentionTitle");
  const attentionBadge = document.getElementById("attentionBadge");
  const attentionCopy = document.getElementById("attentionCopy");

  // Metrics (Top Summary)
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
  const metricDuplicatesIcon = document.getElementById("metricDuplicatesIcon");
  const metricDuplicatesSub = document.getElementById("metricDuplicatesSub");

  // Statement Information Card
  const infoHash = document.getElementById("infoHash");
  const infoBank = document.getElementById("infoBank");
  const infoAccount = document.getElementById("infoAccount");
  const infoCurrency = document.getElementById("infoCurrency");
  const infoPeriod = document.getElementById("infoPeriod");
  const infoCoa = document.getElementById("infoCoa");
  const infoUploadedBy = document.getElementById("infoUploadedBy");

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

  // Classification Card
  const classProgressMeta = document.getElementById("classProgressMeta");
  const segmentedBar = document.getElementById("segmentedBar");
  const legendAuto = document.getElementById("legendAuto");
  const legendReview = document.getElementById("legendReview");
  const confHigh = document.getElementById("confHigh");
  const confMed = document.getElementById("confMed");
  const confLow = document.getElementById("confLow");

  // Top Categories & History
  const topCategoriesCurrency = document.getElementById("topCategoriesCurrency");
  const topCategoriesContainer = document.getElementById("topCategoriesContainer");
  const historyListContainer = document.getElementById("historyListContainer");

  // Review Section
  const reviewSection = document.getElementById("reviewSection");

  // Ledger Table & Filters
  const searchInput = document.getElementById("transactionSearch");
  const directionFilter = document.getElementById("directionFilter");
  const filterBtnAll = document.getElementById("filterBtnAll");
  const filterBtnReview = document.getElementById("filterBtnReview");
  const filterBtnAuto = document.getElementById("filterBtnAuto");
  const filterBtnExtracted = document.getElementById("filterBtnExtracted");
  const filterButtons = Array.from(document.querySelectorAll(".filter-btn[data-filter]"));
  const ledgerTableBody = document.querySelector("#ledgerTable tbody");
  const paginationText = document.getElementById("paginationText");
  const paginationControls = document.getElementById("paginationControls");
  const dockReadinessText = document.getElementById("dockReadinessText");

  // Overflow Menu
  const overflowTrigger = document.getElementById("overflowTrigger");
  const overflowMenu = document.getElementById("overflowMenu");

  // State
  let currentDetail = null;
  let activeStatusFilter = "all";
  let currentPage = 1;
  let pageSize = 25;
  let searchTimeout = null;

  // Safe Render Helpers (Requirement 4)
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
    } catch {
      return `${currency} ${numeric.toLocaleString("en-US", {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2,
      })}`;
    }
  }

  // Friendly status formatter (Requirement 14)
  function formatStatus(status) {
    const map = {
      "NEW": "New",
      "EXTRACTED": "Extracted",
      "AUTO_CLASSIFIED": "Auto Classified",
      "NEEDS_REVIEW": "Needs Review",
      "CONFIRMED": "Confirmed",
      "DUPLICATE": "Duplicate",
      "ERROR": "Error"
    };
    return map[status] || displayValue(status, "Extracted");
  }

  function getStatusTagClass(status) {
    const s = String(status || "").toUpperCase();
    if (s === "AUTO_CLASSIFIED") return "tag auto";
    if (s === "NEEDS_REVIEW") return "tag review";
    if (s === "CONFIRMED") return "tag confirmed";
    if (s === "DUPLICATE") return "tag duplicate";
    return "tag extracted";
  }

  // Safe confidence formatter (Requirement 15)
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

  // Check URL ID parameter (Requirement 19)
  if (!importId) {
    if (loadingState) loadingState.style.display = "none";
    if (errorState) {
      errorState.style.display = "flex";
      if (errorMessage) errorMessage.textContent = "Statement Import ID is missing in the URL (?id=...). Please navigate from Statement Imports.";
    }
    return;
  }

  // Setup static links with dynamic ID
  const queueUrl = `review-queue.html?statement_import_id=${importId}`;
  if (reviewBatchBtn) reviewBatchBtn.href = queueUrl;
  if (reviewAttentionBtn) reviewAttentionBtn.href = queueUrl;
  if (bottomReviewBtn) bottomReviewBtn.href = queueUrl;

  if (viewOriginalFileBtn) {
    viewOriginalFileBtn.addEventListener("click", () => {
      window.open(`${API_BASE_URL}/statement-imports/${importId}/file`, "_blank");
    });
  }

  if (downloadOriginalFileBtn) {
    downloadOriginalFileBtn.addEventListener("click", () => {
      window.location.href = `${API_BASE_URL}/statement-imports/${importId}/file?download=true`;
    });
  }

  if (exportCsvBtn) {
    exportCsvBtn.addEventListener("click", () => {
      window.location.href = `${API_BASE_URL}/statement-imports/${importId}/transactions/export`;
    });
  }

  if (auditHashBtn) {
    auditHashBtn.addEventListener("click", () => {
      if (currentDetail?.file_hash) {
        alert(`Audit SHA-256 Fingerprint:\n${currentDetail.file_hash}`);
      } else {
        alert("No cryptographic hash recorded for this import.");
      }
    });
  }

  if (retryBtn) {
    retryBtn.addEventListener("click", () => {
      loadAll();
    });
  }

  // Overflow menu toggle
  if (overflowTrigger && overflowMenu) {
    overflowTrigger.addEventListener("click", (e) => {
      e.stopPropagation();
      overflowMenu.classList.toggle("open");
    });

    document.addEventListener("click", (e) => {
      if (!overflowMenu.contains(e.target) && !overflowTrigger.contains(e.target)) {
        overflowMenu.classList.remove("open");
      }
    });
  }

  // Load Main Detail
  async function loadDetail() {
    currentDetail = await apiGet(`/statement-imports/${importId}/detail`);
    renderDetail(currentDetail);
  }

  function renderDetail(data) {
    const imp = data.import;
    const bank = data.bank_account;
    const coa = data.chart_account;
    const summ = data.summary;
    const recon = data.reconciliation;
    const conf = data.classification;
    const currency = bank?.currency || "LKR";

    // Header & Context
    const periodLabel = imp.statement_start_date
      ? new Date(imp.statement_start_date).toLocaleDateString("en-GB", { month: "long", year: "numeric" })
      : "Statement";

    if (headerImportTitle) headerImportTitle.textContent = imp.period_title || `${periodLabel} Statement #${imp.id}`;
    if (breadcrumbPeriod) breadcrumbPeriod.textContent = periodLabel;
    if (batchPillText) batchPillText.textContent = `Batch #${imp.id} · ${formatStatus(imp.import_status)}`;
    if (statementTitle) statementTitle.textContent = imp.period_title || `${periodLabel} Statement`;

    // Days calculation
    if (imp.statement_start_date && imp.statement_end_date) {
      const s = new Date(imp.statement_start_date);
      const e = new Date(imp.statement_end_date);
      const diff = Math.floor((e - s) / 86400000) + 1;
      if (dayPill) dayPill.textContent = `${diff} Days`;
    } else {
      if (dayPill) dayPill.textContent = "Period";
    }

    if (metaBank) metaBank.textContent = displayValue(bank?.bank_name);
    if (metaAccount) metaAccount.innerHTML = `${displayValue(bank?.account_name)} <strong>${displayValue(bank?.masked_account_number)}</strong>`;

    const uploadDateFormatted = imp.uploaded_at ? new Date(imp.uploaded_at).toLocaleDateString("en-GB", {
      day: "2-digit",
      month: "short",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    }) : "—";
    if (metaUpload) metaUpload.innerHTML = `Uploaded ${uploadDateFormatted} by <strong>${displayValue(data.uploaded_by_name, "Finance Lead")}</strong>`;

    const fileSizeStr = data.file_size_formatted ? ` (${data.file_size_formatted})` : "";
    if (metaFile) metaFile.textContent = `${displayValue(imp.file_name)}${fileSizeStr}`;

    // Update Action Button texts
    const reviewCount = summ.needs_review || 0;
    if (reviewBatchBtnText) {
      reviewBatchBtnText.textContent = reviewCount > 0 ? `Review Queue (${reviewCount})` : "Review Queue";
    }
    if (bottomReviewBtnText) {
      bottomReviewBtnText.textContent = reviewCount > 0 ? `Review Remaining ${reviewCount} Items` : "Open Review Queue";
    }

    // Attention Section (Requirement 9)
    if (reviewCount > 0) {
      if (attentionSection) attentionSection.style.display = "flex";
      if (attentionBadge) attentionBadge.textContent = `${reviewCount} Queue Items`;
      if (attentionCopy) {
        attentionCopy.innerHTML = `<strong>${summ.auto_classified} of ${summ.total_transactions}</strong> transactions classified automatically (${summ.classification_rate}%). ${reviewCount} items require human review in this import before final accounting actions.`;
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

    // Metrics Cards (Requirements 8, 9, 17)
    if (metricTotalExtracted) metricTotalExtracted.textContent = summ.total_transactions;
    if (metricImportStatus) metricImportStatus.textContent = `Status: ${formatStatus(imp.import_status)}`;
    if (metricTotalCredits) metricTotalCredits.textContent = `+${formatMoney(recon.total_credit, currency)}`;
    if (metricCreditsCount) metricCreditsCount.textContent = `${summ.credit_count || 0} incoming entries`;
    if (metricTotalDebits) metricTotalDebits.textContent = `-${formatMoney(recon.total_debit, currency)}`;
    if (metricDebitsCount) metricDebitsCount.textContent = `${summ.debit_count || 0} outgoing entries`;
    if (metricAutoClassified) metricAutoClassified.textContent = summ.auto_classified;
    if (metricAutoClassifiedPct) metricAutoClassifiedPct.textContent = `${summ.classification_rate}%`;
    if (metricNeedsConfirmation) metricNeedsConfirmation.textContent = reviewCount;
    const reviewPct = summ.total_transactions > 0 ? ((reviewCount / summ.total_transactions) * 100).toFixed(1) : "0.0";
    if (metricNeedsConfirmationPct) metricNeedsConfirmationPct.textContent = `${reviewPct}%`;
    if (metricDuplicates) metricDuplicates.textContent = summ.possible_duplicates ?? 0;
    if (metricDuplicatesSub) {
      if (recon.is_reconciled) {
        metricDuplicatesSub.textContent = "Balance fully reconciled";
      } else {
        metricDuplicatesSub.textContent = `Variance: ${recon.difference} ${currency}`;
      }
    }

    // Statement Info Card
    if (infoHash) {
      if (data.file_hash) {
        infoHash.textContent = `SHA256: ${data.file_hash}`;
        infoHash.style.display = "block";
      } else {
        infoHash.style.display = "none";
      }
    }
    if (infoBank) infoBank.textContent = displayValue(bank?.bank_name);
    if (infoAccount) infoAccount.textContent = `${displayValue(bank?.account_name)} ${displayValue(bank?.masked_account_number)}`;
    if (infoCurrency) infoCurrency.textContent = `${currency}`;
    if (infoPeriod) {
      infoPeriod.textContent = imp.statement_start_date && imp.statement_end_date
        ? `${imp.statement_start_date} – ${imp.statement_end_date}`
        : "—";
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
        reconStatusBadge.innerHTML = `<span class="dot" style="background:var(--red)"></span>Discrepancy: ${recon.difference} ${currency}`;
      }
      if (reconDesc) {
        reconDesc.textContent = `Reconciliation variance detected! Difference: ${recon.difference} ${currency}.`;
      }
    }

    if (eqOpening) eqOpening.textContent = formatMoney(recon.opening_balance || 0, currency);
    if (eqOpeningDate) eqOpeningDate.textContent = imp.statement_start_date || "Start Date";
    if (eqCredits) eqCredits.textContent = `+${formatMoney(recon.total_credit, currency)}`;
    if (eqCreditsSub) eqCreditsSub.textContent = `${summ.credit_count || 0} Transactions`;
    if (eqDebits) eqDebits.textContent = `-${formatMoney(recon.total_debit, currency)}`;
    if (eqDebitsSub) eqDebitsSub.textContent = `${summ.debit_count || 0} Transactions`;
    if (eqCalculated) eqCalculated.textContent = formatMoney(recon.statement_closing_balance || recon.calculated_closing_balance, currency);
    if (eqDifference) eqDifference.textContent = `Variance: ${recon.difference} ${currency}`;

    if (integrityMatched) integrityMatched.textContent = `${recon.running_balance_rows_matched} of ${recon.running_balance_rows_checked}`;
    if (integrityGapText) {
      integrityGapText.textContent = recon.running_balance_rows_matched === recon.running_balance_rows_checked ? "Zero Gaps" : "Discrepancy in Rows";
    }

    // Classification Engine Card
    if (classProgressMeta) classProgressMeta.textContent = `${summ.total_transactions} Transactions`;
    if (segmentedBar) {
      segmentedBar.innerHTML = `
        <div class="auto" style="width:${summ.classification_rate}%"></div>
        <div class="review" style="width:${100 - summ.classification_rate}%"></div>
      `;
    }
    if (legendAuto) legendAuto.innerHTML = `<span class="dot"></span>Auto Classified (${summ.auto_classified} / ${summ.classification_rate}%)`;
    if (legendReview) legendReview.innerHTML = `<span class="dot"></span>Needs Review (${reviewCount} / ${(100 - summ.classification_rate).toFixed(1)}%)`;

    if (confHigh) confHigh.textContent = conf.high_confidence;
    if (confMed) confMed.textContent = conf.medium_confidence;
    if (confLow) confLow.textContent = conf.low_confidence;

    // Top Categories
    if (topCategoriesCurrency) topCategoriesCurrency.textContent = `${currency} Total`;
    if (topCategoriesContainer) {
      if (!data.top_categories || data.top_categories.length === 0) {
        topCategoriesContainer.innerHTML = '<div style="color:var(--muted);font-size:12px;">No categorized entries yet.</div>';
      } else {
        topCategoriesContainer.innerHTML = data.top_categories
          .map((cat) => {
            const isUnresolved = cat.name.toLowerCase().includes("unresolved");
            const barClass = isUnresolved ? "bar-fill amber" : "bar-fill";
            const textStyle = isUnresolved ? 'style="color:var(--amber)"' : "";
            return `
              <div>
                <div class="category-head">
                  <strong ${textStyle}>${escapeHtml(cat.name)} (${cat.transaction_count} txns)</strong>
                  <span ${textStyle}>${formatMoney(cat.amount, currency)}</span>
                </div>
                <div class="bar"><div class="${barClass}" style="width:${Math.min(cat.percentage, 100)}%"></div></div>
              </div>
            `;
          })
          .join("");
      }
    }

    // Processing History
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

    // Review Section - Dynamic State & Compact Empty State (Requirements 7, 9, 10)
    renderReviewSection(reviewCount, data.review_preview, currency);

    // Filter Buttons counts (Requirement 8)
    const extractedCount = summ.extracted ?? (summ.total_transactions - summ.auto_classified - reviewCount);
    if (filterBtnAll) filterBtnAll.textContent = `All (${summ.total_transactions})`;
    if (filterBtnReview) filterBtnReview.textContent = `Needs Review (${reviewCount})`;
    if (filterBtnAuto) filterBtnAuto.textContent = `Auto Classified (${summ.auto_classified})`;
    if (filterBtnExtracted) filterBtnExtracted.textContent = `Extracted (${extractedCount})`;
  }

  // Render Review Section (Requirements 7, 9, 10)
  function renderReviewSection(reviewCount, reviewPreviewItems, currency) {
    if (!reviewSection) return;

    if (reviewCount === 0 || !reviewPreviewItems || reviewPreviewItems.length === 0) {
      // Compact Empty State (Requirement 10)
      reviewSection.innerHTML = `
        <div class="compact-review-empty">
          <div class="compact-empty-left">
            <span class="material-symbols-outlined check-icon">check_circle</span>
            <div>
              <strong>✓ No transactions in this import currently require review.</strong>
              <p>All extracted transactions have been auto-classified or verified.</p>
            </div>
          </div>
          <a class="btn" href="review-queue.html">Open Review Queue</a>
        </div>
      `;
    } else {
      // Active Review Table (Requirement 7 & 9)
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
            <td class="right"><a class="btn-table-action review" href="review-queue.html?transaction_id=${r.transaction_id}">Triage</a></td>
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
          <a class="btn primary" href="review-queue.html?statement_import_id=${importId}">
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

  // Load Paginated Ledger Transactions (Requirements 3, 4, 5, 6, 8, 11, 12, 13, 14, 15, 16)
  async function loadTransactions() {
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
      const queryParams = new URLSearchParams({
        statement_import_id: String(importId),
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

      const res = await apiGet(`/transactions?${queryParams.toString()}`);
      renderTransactions(res);
    } catch (err) {
      console.error("Failed to load transactions:", err);
      ledgerTableBody.innerHTML = `
        <tr>
          <td colspan="14" style="text-align:center;color:var(--red);padding:24px;">
            Unable to load transactions: ${escapeHtml(err.message)}
          </td>
        </tr>
      `;
    }
  }

  function renderTransactions(data) {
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
      if (paginationText) paginationText.textContent = `Showing 0 of 0 transactions`;
      if (paginationControls) paginationControls.innerHTML = "";
      return;
    }

    const startIdx = (currentPage - 1) * pageSize + 1;
    const endIdx = Math.min(currentPage * pageSize, total);
    if (paginationText) {
      paginationText.textContent = `Showing ${startIdx} to ${endIdx} of ${total} transactions`;
    }

    ledgerTableBody.innerHTML = items
      .map((t) => {
        // Flow / Direction Mapping (Requirement 6)
        const isCredit = t.direction === "IN" || t.flow === "IN";
        const flowValue = isCredit ? "IN" : "OUT";
        const flowTagClass = isCredit ? "tag in" : "tag out";

        // Amount, Debit, Credit Mapping (Requirement 5)
        const currency = t.currency || "LKR";
        const amtNumeric = Math.abs(Number(t.amount || 0));
        const formattedAmount = `${isCredit ? "+" : "-"}${currency} ${amtNumeric.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
        const amountClass = isCredit ? "amount-in" : "amount-out";

        // OUT goes under Debit; IN goes under Credit
        const debitDisplay = !isCredit && t.amount
          ? `${currency} ${Number(t.debit_amount || t.amount).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
          : "—";

        const creditDisplay = isCredit && t.amount
          ? `${currency} ${Number(t.credit_amount || t.amount).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
          : "—";

        const balanceDisplay = (t.balance !== null && t.balance !== undefined && t.balance !== "—")
          ? `${currency} ${Number(t.balance).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
          : "—";

        // Status mapping (Requirement 14)
        const rawStatus = t.processing_status || t.raw_status || (t.requires_review ? "NEEDS_REVIEW" : "EXTRACTED");
        const statusText = formatStatus(rawStatus);
        const statusTagClass = getStatusTagClass(rawStatus);
        const isReviewRow = rawStatus === "NEEDS_REVIEW";
        const rowClass = isReviewRow ? 'class="review-row"' : "";

        // Safe type & reference (Requirement 4)
        const typeDisplay = displayValue(t.transaction_type);
        const refDisplay = displayValue(t.transaction_reference);
        const merchantDisplay = displayValue(t.merchant_name || t.normalized_entity);
        const classificationDisplay = displayValue(t.classification, "Unclassified");

        // Action button (Requirement 16)
        const actionHtml = `
          <a class="btn-table-action" href="transaction-audit-detail.html?id=${t.id}">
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
            <!-- AI Classification Data (Requirement 13) -->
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
    if (!paginationControls) return;
    paginationControls.innerHTML = "";
    if (pages <= 1) return;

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

    for (let p = 1; p <= pages; p++) {
      const pageBtn = document.createElement("button");
      pageBtn.className = `page-btn ${p === currentPage ? "active" : ""}`;
      pageBtn.textContent = String(p);
      pageBtn.addEventListener("click", () => {
        currentPage = p;
        loadTransactions();
      });
      paginationControls.appendChild(pageBtn);
    }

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

  // Filter Buttons
  filterButtons.forEach((btn) => {
    btn.addEventListener("click", () => {
      activeStatusFilter = btn.dataset.filter;
      filterButtons.forEach((b) => b.classList.toggle("active", b === btn));
      currentPage = 1;
      loadTransactions();
    });
  });

  // Search Debounce
  if (searchInput) {
    searchInput.addEventListener("input", () => {
      clearTimeout(searchTimeout);
      searchTimeout = setTimeout(() => {
        currentPage = 1;
        loadTransactions();
      }, 300);
    });
  }

  // Direction Filter
  if (directionFilter) {
    directionFilter.addEventListener("change", () => {
      currentPage = 1;
      loadTransactions();
    });
  }

  // Mobile menu button
  const menuBtn = document.getElementById("menuBtn");
  if (menuBtn) {
    menuBtn.addEventListener("click", () => {
      document.body.classList.toggle("menu-open");
    });
  }

  // Initial Load Coordinator (Requirements 20 & 21)
  async function loadAll() {
    try {
      if (loadingState) loadingState.style.display = "flex";
      if (errorState) errorState.style.display = "none";
      if (mainContentArea) mainContentArea.style.display = "none";

      await loadDetail();
      await loadTransactions();

      if (loadingState) loadingState.style.display = "none";
      if (mainContentArea) mainContentArea.style.display = "block";
    } catch (err) {
      console.error("Failed to initialize statement import detail:", err);
      if (loadingState) loadingState.style.display = "none";
      if (errorState) {
        errorState.style.display = "flex";
        if (errorMessage) errorMessage.textContent = `Unable to load statement import: ${err.message || "Server error"}`;
      }
    }
  }

  await loadAll();
});
