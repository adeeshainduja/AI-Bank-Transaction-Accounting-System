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

  // DOM Elements
  const breadcrumbPeriod = document.getElementById("breadcrumbPeriod");
  const batchPillText = document.getElementById("batchPillText");
  const statementTitle = document.getElementById("statementTitle");
  const dayPill = document.getElementById("dayPill");
  const metaBank = document.getElementById("metaBank");
  const metaAccount = document.getElementById("metaAccount");
  const metaUpload = document.getElementById("metaUpload");
  const metaFile = document.getElementById("metaFile");

  const viewOriginalFileBtn = document.getElementById("viewOriginalFileBtn");
  const downloadOriginalFileBtn = document.getElementById("downloadOriginalFileBtn");
  const exportCsvBtn = document.getElementById("exportCsvBtn");
  const auditHashBtn = document.getElementById("auditHashBtn");
  const reviewBatchBtn = document.getElementById("reviewBatchBtn");
  const reviewAttentionBtn = document.getElementById("reviewAttentionBtn");
  const bottomReviewBtn = document.getElementById("bottomReviewBtn");

  const attentionSection = document.getElementById("attentionSection");
  const attentionTitle = document.getElementById("attentionTitle");
  const attentionBadge = document.getElementById("attentionBadge");
  const attentionCopy = document.getElementById("attentionCopy");

  // Metrics
  const metricTotalExtracted = document.getElementById("metricTotalExtracted");
  const metricTotalCredits = document.getElementById("metricTotalCredits");
  const metricTotalDebits = document.getElementById("metricTotalDebits");
  const metricAutoClassified = document.getElementById("metricAutoClassified");
  const metricAutoClassifiedPct = document.getElementById("metricAutoClassifiedPct");
  const metricNeedsConfirmation = document.getElementById("metricNeedsConfirmation");
  const metricNeedsConfirmationPct = document.getElementById("metricNeedsConfirmationPct");
  const metricDuplicates = document.getElementById("metricDuplicates");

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
  const topCategoriesContainer = document.getElementById("topCategoriesContainer");
  const historyListContainer = document.getElementById("historyListContainer");

  // Review Queue Preview
  const reviewCountHeading = document.getElementById("reviewCountHeading");
  const reviewTableBody = document.querySelector(".review-section tbody");

  // Ledger Table
  const searchInput = document.getElementById("transactionSearch");
  const directionFilter = document.getElementById("directionFilter");
  const filterButtons = Array.from(document.querySelectorAll(".filter-btn[data-filter]"));
  const ledgerTableBody = document.querySelector("#ledgerTable tbody");
  const paginationText = document.getElementById("paginationText");
  const paginationControls = document.getElementById("paginationControls");
  const dockReadinessText = document.getElementById("dockReadinessText");

  // Overflow menu
  const overflowTrigger = document.getElementById("overflowTrigger");
  const overflowMenu = document.getElementById("overflowMenu");

  // State
  let currentDetail = null;
  let activeStatusFilter = "all";
  let currentPage = 1;
  let pageSize = 25;
  let searchTimeout = null;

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

  function escapeHtml(val) {
    return String(val ?? "")
      .replaceAll("&", "&amp;")
      .replaceAll("<", "&lt;")
      .replaceAll(">", "&gt;")
      .replaceAll('"', "&quot;")
      .replaceAll("'", "&#039;");
  }

  if (!importId) {
    if (statementTitle) statementTitle.textContent = "Statement Import ID is missing";
    alert("Statement import ID is missing in URL parameter (?id=...).");
    return;
  }

  // Setup static links with ID
  if (reviewBatchBtn) reviewBatchBtn.href = `review-queue.html?statement_import_id=${importId}`;
  if (reviewAttentionBtn) reviewAttentionBtn.href = `review-queue.html?statement_import_id=${importId}`;
  if (bottomReviewBtn) bottomReviewBtn.href = `review-queue.html?statement_import_id=${importId}`;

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
    try {
      currentDetail = await apiGet(`/statement-imports/${importId}/detail`);
      renderDetail(currentDetail);
    } catch (err) {
      console.error("Failed to load statement import detail:", err);
      if (statementTitle) statementTitle.textContent = "Unable to load statement import";
      alert(`Error loading statement import: ${err.message}`);
    }
  }

  function renderDetail(data) {
    const imp = data.import;
    const bank = data.bank_account;
    const coa = data.chart_account;
    const summ = data.summary;
    const recon = data.reconciliation;
    const conf = data.classification;
    const currency = bank.currency || "LKR";

    // Header & Context
    const periodLabel = imp.statement_start_date
      ? new Date(imp.statement_start_date).toLocaleDateString("en-GB", { month: "long", year: "numeric" })
      : "Statement";

    if (breadcrumbPeriod) breadcrumbPeriod.textContent = periodLabel;
    if (batchPillText) batchPillText.textContent = `Batch #${imp.id} · ${imp.import_status}`;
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

    if (metaBank) metaBank.textContent = bank.bank_name;
    if (metaAccount) metaAccount.innerHTML = `${bank.account_name} <strong>${bank.masked_account_number}</strong>`;

    const uploadDateFormatted = new Date(imp.uploaded_at).toLocaleDateString("en-GB", {
      day: "2-digit",
      month: "short",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    });
    if (metaUpload) metaUpload.innerHTML = `Uploaded ${uploadDateFormatted} by <strong>${data.uploaded_by_name || "Finance Lead"}</strong>`;

    const fileSizeStr = data.file_size_formatted ? ` (${data.file_size_formatted})` : "";
    if (metaFile) metaFile.textContent = `${imp.file_name}${fileSizeStr}`;

    // Attention Section
    if (summ.needs_review > 0) {
      if (attentionSection) attentionSection.style.display = "flex";
      if (attentionBadge) attentionBadge.textContent = `${summ.needs_review} Queue Items`;
      if (attentionCopy) {
        attentionCopy.innerHTML = `<strong>${summ.auto_classified} of ${summ.total_transactions}</strong> transactions classified automatically (${summ.classification_rate}%). ${summ.needs_review} items require human confirmation before downstream accounting actions.`;
      }
      if (dockReadinessText) {
        dockReadinessText.innerHTML = `<strong>Batch Readiness:</strong> ${summ.needs_review} transactions pending confirmation before final accounting actions.`;
      }
    } else {
      if (attentionSection) {
        attentionSection.style.display = "flex";
        attentionSection.style.background = "var(--green-bg)";
        attentionSection.style.borderColor = "#abefc6";
      }
      if (attentionTitle) {
        attentionTitle.innerHTML = `<span style="color:var(--green)">Extraction & Classification Complete</span>`;
      }
      if (attentionBadge) {
        attentionBadge.textContent = "Reconciled";
        attentionBadge.style.background = "#abefc6";
        attentionBadge.style.color = "var(--green)";
      }
      if (attentionCopy) {
        attentionCopy.innerHTML = `All <strong>${summ.total_transactions}</strong> transactions have been fully extracted and classified. No manual review is required.`;
      }
      if (dockReadinessText) {
        dockReadinessText.innerHTML = `<strong>Batch Readiness:</strong> All transactions verified and ready for accounting workflow.`;
      }
    }

    // Metrics Cards
    if (metricTotalExtracted) metricTotalExtracted.textContent = summ.total_transactions;
    if (metricTotalCredits) metricTotalCredits.textContent = `+${formatMoney(recon.total_credit, currency)}`;
    if (metricTotalDebits) metricTotalDebits.textContent = `-${formatMoney(recon.total_debit, currency)}`;
    if (metricAutoClassified) metricAutoClassified.textContent = summ.auto_classified;
    if (metricAutoClassifiedPct) metricAutoClassifiedPct.textContent = `${summ.classification_rate}%`;
    if (metricNeedsConfirmation) metricNeedsConfirmation.textContent = summ.needs_review;
    const reviewPct = summ.total_transactions > 0 ? (summ.needs_review / summ.total_transactions * 100).toFixed(1) : 0;
    if (metricNeedsConfirmationPct) metricNeedsConfirmationPct.textContent = `${reviewPct}%`;
    if (metricDuplicates) metricDuplicates.textContent = summ.possible_duplicates;

    // Statement Info Card
    if (infoHash) {
      if (data.file_hash) {
        infoHash.textContent = `SHA256: ${data.file_hash}`;
        infoHash.style.display = "block";
      } else {
        infoHash.style.display = "none";
      }
    }
    if (infoBank) infoBank.textContent = bank.bank_name;
    if (infoAccount) infoAccount.textContent = `${bank.account_name} ${bank.masked_account_number}`;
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
    if (infoUploadedBy) infoUploadedBy.textContent = data.uploaded_by_name || "Finance Lead";

    // Reconciliation Card
    if (recon.is_reconciled) {
      if (reconStatusBadge) {
        reconStatusBadge.className = "recon-status";
        reconStatusBadge.innerHTML = '<span class="dot"></span>100% Math Match';
      }
      if (reconDesc) {
        reconDesc.textContent = "Opening balance plus total credits minus total debits matches the extracted closing balance.";
      }
    } else {
      if (reconStatusBadge) {
        reconStatusBadge.className = "recon-status";
        reconStatusBadge.style.background = "var(--red-bg)";
        reconStatusBadge.style.color = "var(--red)";
        reconStatusBadge.innerHTML = `<span class="dot" style="background:var(--red)"></span>Reconciliation Error (${recon.difference} ${currency})`;
      }
      if (reconDesc) {
        reconDesc.textContent = `Reconciliation discrepancy detected! Difference: ${recon.difference} ${currency}.`;
      }
    }

    if (eqOpening) eqOpening.textContent = formatMoney(recon.opening_balance || 0, currency);
    if (eqOpeningDate) eqOpeningDate.textContent = imp.statement_start_date || "Start Date";
    if (eqCredits) eqCredits.textContent = `+${formatMoney(recon.total_credit, currency)}`;
    if (eqCreditsSub) eqCreditsSub.textContent = `${summ.credit_count} Transactions`;
    if (eqDebits) eqDebits.textContent = `-${formatMoney(recon.total_debit, currency)}`;
    if (eqDebitsSub) eqDebitsSub.textContent = `${summ.debit_count} Transactions`;
    if (eqCalculated) eqCalculated.textContent = formatMoney(recon.calculated_closing_balance || recon.statement_closing_balance, currency);
    if (eqDifference) eqDifference.textContent = `Difference: ${recon.difference} ${currency}`;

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
    if (legendReview) legendReview.innerHTML = `<span class="dot"></span>Needs Review (${summ.needs_review} / ${(100 - summ.classification_rate).toFixed(1)}%)`;

    if (confHigh) confHigh.textContent = conf.high_confidence;
    if (confMed) confMed.textContent = conf.medium_confidence;
    if (confLow) confLow.textContent = conf.low_confidence;

    // Top Categories
    if (topCategoriesContainer) {
      if (!data.top_categories || data.top_categories.length === 0) {
        topCategoriesContainer.innerHTML = '<div style="color:var(--muted);font-size:10px;">No categorized entries yet.</div>';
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
        historyListContainer.innerHTML = '<div style="color:var(--muted);font-size:10px;">No processing history available.</div>';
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

    // Review Preview Section
    if (reviewCountHeading) reviewCountHeading.textContent = `Items Needing Review (${summ.needs_review} Transactions)`;
    if (reviewTableBody) {
      if (!data.review_preview || data.review_preview.length === 0) {
        reviewTableBody.innerHTML = `
          <tr>
            <td colspan="7" style="text-align:center;color:var(--muted);padding:18px;">
              All transactions have been classified or confirmed. No items require review.
            </td>
          </tr>
        `;
      } else {
        reviewTableBody.innerHTML = data.review_preview
          .map((r) => {
            const isCredit = r.direction === "IN";
            const amtClass = isCredit ? "amount-in" : "amount-out";
            const amtSign = isCredit ? "+" : "-";
            const fillWidth = Math.min(Math.max(r.confidence || 40, 5), 100);
            return `
              <tr class="review-row">
                <td class="mono">${escapeHtml(r.transaction_date)}</td>
                <td><strong>${escapeHtml(r.original_description)}</strong></td>
                <td class="right ${amtClass}">${amtSign}${formatMoney(r.amount, currency)}</td>
                <td><span class="tag review">${escapeHtml(r.suggested_classification || "Unclassified")}</span></td>
                <td>
                  <div class="confidence">
                    <div class="confidence-track"><div class="confidence-fill ${r.confidence_color}" style="width:${fillWidth}%"></div></div>
                    <span style="color:var(--${r.confidence_color})">${Math.round(r.confidence)}%</span>
                  </div>
                </td>
                <td>${escapeHtml(r.review_reason || r.question || "Pending triage")}</td>
                <td class="right"><a class="table-action review" href="review-queue.html?transaction_id=${r.transaction_id}">Resolve</a></td>
              </tr>
            `;
          })
          .join("");
      }
    }
  }

  // Load Paginated Ledger Transactions
  async function loadTransactions() {
    if (!ledgerTableBody) return;
    ledgerTableBody.innerHTML = `
      <tr>
        <td colspan="11" style="text-align:center;color:var(--muted);padding:20px;">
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
          <td colspan="11" style="text-align:center;color:var(--red);padding:20px;">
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
          <td colspan="11" style="text-align:center;color:var(--muted);padding:20px;">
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
        const isCredit = t.direction === "IN";
        const dirTagClass = isCredit ? "tag in" : "tag out";
        const isReview = t.processing_status === "NEEDS_REVIEW";
        const rowClass = isReview ? 'class="review-row"' : "";
        const statusTagClass = isReview ? "tag review" : (t.processing_status === "AUTO_CLASSIFIED" ? "tag auto" : "tag");
        const statusText = isReview ? "Review" : (t.processing_status === "AUTO_CLASSIFIED" ? "Auto" : "Extracted");

        const debitStr = Number(t.debit_amount) > 0 ? formatMoney(t.debit_amount, t.currency) : "—";
        const creditStr = Number(t.credit_amount) > 0 ? formatMoney(t.credit_amount, t.currency) : "—";

        const confVal = t.confidence != null ? Math.round(t.confidence) : null;
        let confHtml = "—";
        if (confVal != null) {
          confHtml = `
            <div class="confidence">
              <div class="confidence-track"><div class="confidence-fill ${t.confidence_color}" style="width:${confVal}%"></div></div>
              <span style="color:var(--${t.confidence_color})">${confVal}%</span>
            </div>
          `;
        }

        const actionHtml = isReview
          ? `<a class="table-action review" href="review-queue.html?transaction_id=${t.id}">Review</a>`
          : `<a class="table-action" href="transaction-detail.html?id=${t.id}">View</a>`;

        return `
          <tr ${rowClass}>
            <td class="mono">${escapeHtml(t.transaction_date)}</td>
            <td><strong>${escapeHtml(t.original_description)}</strong></td>
            <td class="mono">${escapeHtml(t.transaction_reference || "—")}</td>
            <td class="center"><span class="${dirTagClass}">${t.direction}</span></td>
            <td class="right amount-out mono">${debitStr}</td>
            <td class="right amount-in mono">${creditStr}</td>
            <td>${escapeHtml(t.merchant_name || "—")}</td>
            <td><span class="tag">${escapeHtml(t.classification || "Unclassified")}</span></td>
            <td>${confHtml}</td>
            <td><span class="${statusTagClass}">${statusText}</span></td>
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

  // Keyboard shortcut Ctrl+K to search
  window.addEventListener("keydown", (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
      e.preventDefault();
      if (searchInput) searchInput.focus();
    }
  });

  // Initial load
  await loadDetail();
  await loadTransactions();
});
