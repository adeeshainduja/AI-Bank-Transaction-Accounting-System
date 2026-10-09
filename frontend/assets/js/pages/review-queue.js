/**
 * Page Controller for review-queue
 * Route: #review-queue
 */

(function () {
  "use strict";

  let _activeCleanup = [];

  function registerCleanup(fn) {
    if (typeof fn === "function") _activeCleanup.push(fn);
  }

  let items = [];
  let selectedIds = new Set();
  let activeChip = "";
  let filterStmtId = null;
  let highlightTxId = null;

  let page = 1;
  let pageSize = 50;
  let totalFilteredCount = 0;
  let totalSummaryCount = 0;
  let summaryCounts = { pending: 0, low_confidence: 0, medium_confidence: 0, unclassified: 0, resolved_today: 0 };

  let loadError = null;

  function parseStatementImportId(val) {
    if (val === null || val === undefined) return null;
    const str = String(val).trim();
    if (!str || str.toLowerCase() === "all" || str.toLowerCase() === "null" || str.toLowerCase() === "undefined") {
      return null;
    }
    const digits = str.replace(/[^0-9]/g, "");
    if (!digits) return null;
    const num = parseInt(digits, 10);
    return Number.isInteger(num) && num > 0 ? num : null;
  }

  function mapStatusToApi(val) {
    if (val === null || val === undefined) return null;
    const str = String(val).trim();
    if (!str || str.toLowerCase() === "all" || str.toLowerCase() === "null" || str.toLowerCase() === "undefined") {
      return null;
    }
    const upper = str.toUpperCase();
    if (upper === "PENDING" || upper === "PENDING REVIEW") return "PENDING";
    if (upper === "RESOLVED" || upper === "CONFIRMED") return "RESOLVED";
    if (upper === "SKIPPED") return "SKIPPED";
    return null;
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

  function exportToCsv(data, filename) {
    if (!data || !data.length) {
      alert("No data available to export.");
      return;
    }
    const headers = ["ID", "TxID", "Date", "Narrative", "Flow", "Amount", "Suggestion", "Confidence", "Question", "Account", "Status"];
    const rows = data.map(i => [
      i.id,
      i.txId,
      `"${(i.date || '').replace(/"/g, '""')}"`,
      `"${(i.narrative || '').replace(/"/g, '""')}"`,
      i.flow,
      i.amount,
      `"${(i.suggestion || '').replace(/"/g, '""')}"`,
      `${i.confidence}%`,
      `"${(i.question || '').replace(/"/g, '""')}"`,
      `"${(i.account || '').replace(/"/g, '""')}"`,
      i.status
    ]);
    const csvContent = "data:text/csv;charset=utf-8," + [headers.join(","), ...rows.map(r => r.join(","))].join("\n");
    const encodedUri = encodeURI(csvContent);
    const link = document.createElement("a");
    link.setAttribute("href", encodedUri);
    link.setAttribute("download", filename || "review_queue.csv");
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  }

  function render() {
    const tbody = document.getElementById("reviewTableBody");
    const emptyState = document.getElementById("emptyState");
    const tableFooter = document.getElementById("tableFooter");
    const tableCount = document.getElementById("tableCount");
    const reviewNextBtn = document.getElementById("reviewNextBtn");
    const prevBtn = document.getElementById("prevPageBtn");
    const nextBtn = document.getElementById("nextPageBtn");
    const currBtn = document.getElementById("currentPageBtn");

    if (!tbody) return;

    if (loadError) {
      tbody.innerHTML = `<tr><td colspan="12" style="text-align:center;padding:36px;color:var(--red)"><span class="material-symbols-outlined" style="vertical-align:middle;margin-right:8px">error</span>Error loading review items: ${escapeHtml(loadError)}</td></tr>`;
      if (emptyState) emptyState.classList.remove("show");
      if (tableFooter) tableFooter.style.display = "none";
      return;
    }

    const query = (document.getElementById("searchInput")?.value || "").trim().toLowerCase();
    const statusVal = (document.getElementById("statusFilter")?.value || "").trim().toUpperCase();
    const confVal = (document.getElementById("confidenceFilter")?.value || "").trim().toLowerCase();
    const dirVal = (document.getElementById("directionFilter")?.value || "").trim().toUpperCase();
    const bankVal = (document.getElementById("bankFilter")?.value || "").trim();

    const filtered = items.filter(item => {
      if (query) {
        const text = `${item.narrative || ''} ${item.question || ''} ${item.suggestion || ''} ${item.account || ''} ${item.counterparty || ''}`.toLowerCase();
        if (!text.includes(query)) return false;
      }
      if (statusVal && (item.status || "").toUpperCase() !== statusVal) return false;
      if (dirVal && (item.flow || item.direction || "").toUpperCase() !== dirVal) return false;
      if (bankVal && String(item.bank_account_id) !== bankVal) return false;

      if (confVal === "low" && item.confidence >= 70) return false;
      if (confVal === "medium" && (item.confidence < 70 || item.confidence >= 90)) return false;
      if (confVal === "high" && item.confidence < 90) return false;

      if (activeChip === "low" && item.confidence >= 70) return false;
      if (activeChip === "medium" && (item.confidence < 70 || item.confidence >= 90)) return false;
      if (activeChip === "unclassified" && (item.suggestion || "").toLowerCase() !== "unclassified") return false;
      if (activeChip === "unknown" && (item.counterparty || "").toLowerCase() !== "unknown") return false;

      return true;
    });

    let totalCount = totalSummaryCount || items.length;
    if (activeChip === "low" && summaryCounts.low_confidence !== undefined) {
      totalCount = summaryCounts.low_confidence;
    } else if (activeChip === "medium" && summaryCounts.medium_confidence !== undefined) {
      totalCount = summaryCounts.medium_confidence;
    } else if (activeChip === "unclassified" && summaryCounts.unclassified !== undefined) {
      totalCount = summaryCounts.unclassified;
    } else if (statusVal === "RESOLVED") {
      totalCount = summaryCounts.resolved_today || items.length;
    } else if (statusVal === "PENDING" && summaryCounts.pending !== undefined) {
      totalCount = summaryCounts.pending;
    }

    totalFilteredCount = Math.max(totalCount, items.length);
    const totalPages = Math.max(1, Math.ceil(totalFilteredCount / pageSize));
    if (page > totalPages) page = totalPages;
    if (page < 1) page = 1;

    if (items.length === 0) {
      tbody.innerHTML = "";
      if (emptyState) emptyState.classList.add("show");
      if (tableFooter) tableFooter.style.display = "grid";
      if (tableCount) tableCount.textContent = "Showing 0 review items";
      if (prevBtn) prevBtn.disabled = true;
      if (nextBtn) nextBtn.disabled = true;
      if (currBtn) currBtn.textContent = String(page);
      return;
    }

    if (emptyState) emptyState.classList.remove("show");
    if (tableFooter) tableFooter.style.display = "grid";

    const paged = items;
    const startIdx = (page - 1) * pageSize;
    const from = startIdx + 1;
    const to = Math.min(startIdx + paged.length, totalFilteredCount);

    if (tableCount) tableCount.textContent = `Showing ${from}–${to} of ${totalFilteredCount} review items`;
    if (prevBtn) prevBtn.disabled = page <= 1;
    if (nextBtn) nextBtn.disabled = page >= totalPages;
    if (currBtn) currBtn.textContent = String(page);

    if (reviewNextBtn && paged.length > 0) {
      reviewNextBtn.href = `#/review-queue/${paged[0].id}`;
    }

    tbody.innerHTML = paged.map(item => {
      const isChecked = selectedIds.has(item.id);
      const isHighlighted = highlightTxId && String(item.txId) === String(highlightTxId);

      let priorityClass = "priority-badge neutral";
      if (item.priority === "high" || item.confidence < 70) priorityClass = "priority-badge high";
      else if (item.priority === "medium") priorityClass = "priority-badge medium";

      let fillClass = item.confidence < 70 ? "low" : (item.confidence < 90 ? "medium" : "");
      let confColor = item.confidence < 70 ? "var(--red)" : (item.confidence < 90 ? "var(--amber)" : "var(--green)");

      const flowClass = (item.flow || "out").toLowerCase();
      const statusClass = (item.status || "pending").toLowerCase();

      return `
        <tr class="${isHighlighted ? 'focused' : ''}" data-id="${item.id}">
          <td class="center">
            <input class="checkbox row-check" type="checkbox" data-id="${item.id}" ${isChecked ? 'checked' : ''}>
          </td>
          <td><span class="${priorityClass}">${item.priorityLabel || 'Medium'}</span></td>
          <td class="mono">${item.date || '—'}</td>
          <td><div class="narrative" title="${escapeHtml(item.narrative)}">${escapeHtml(item.narrative)}</div></td>
          <td><span class="flow ${flowClass}">${item.flow || 'OUT'}</span></td>
          <td class="right amount ${flowClass}">${item.flow === 'IN' ? '+' : '-'}${Number(item.amount || 0).toLocaleString('en-US', {minimumFractionDigits: 2})}</td>
          <td><span class="tag">${escapeHtml(item.suggestion || 'Unclassified')}</span></td>
          <td>
            <div class="confidence">
              <div class="confidence-track">
                <div class="confidence-fill ${fillClass}" style="width:${item.confidence}%"></div>
              </div>
              <span style="color:${confColor};font-weight:700">${item.confidence}%</span>
            </div>
          </td>
          <td><div class="question-cell" title="${escapeHtml(item.question)}">${escapeHtml(item.question)}</div></td>
          <td style="color:var(--muted);font-size:10px">${escapeHtml(item.account || '')}</td>
          <td><span class="tag status-${statusClass}">${item.status || 'PENDING'}</span></td>
          <td class="right">
            <a class="action-btn" href="#/review-queue/${item.id}">
              <span class="material-symbols-outlined" style="font-size:13px">fact_check</span>
              Review
            </a>
          </td>
        </tr>
      `;
    }).join("");
  }

  function updateBulkBar() {
    const bulkBar = document.getElementById("bulkBar");
    const countEl = document.getElementById("selectedCount");
    if (!bulkBar) return;
    const count = selectedIds.size;
    if (countEl) countEl.textContent = count;
    bulkBar.classList.toggle("show", count > 0);
  }

  async function loadData() {
    try {
      loadError = null;
      const compSelectVal = document.getElementById("companyFilter")?.value;
      const companyId = (compSelectVal && Number(compSelectVal) > 0 ? Number(compSelectVal) : null)
        || (typeof Auth !== "undefined" && typeof Auth.getActiveCompanyId === "function" && Auth.getActiveCompanyId())
        || (window.AppContext && window.AppContext.currentCompanyId)
        || localStorage.getItem("ai_accounting_company_id")
        || sessionStorage.getItem("ai_accounting_company_id")
        || null;

      if (!companyId) {
        items = [];
        render();
        return;
      }

      const currentLimit = Math.min(Math.max(pageSize || 50, 1), 500);
      const currentOffset = Math.max((page - 1) * currentLimit, 0);

      const params = new URLSearchParams();
      params.set("company_id", String(companyId));
      params.set("limit", String(currentLimit));
      params.set("skip", String(currentOffset));

      const cleanStmtId = parseStatementImportId(filterStmtId);
      if (cleanStmtId) {
        params.set("statement_import_id", String(cleanStmtId));
      }

      const statusSelectVal = document.getElementById("statusFilter")?.value;
      const statusApi = mapStatusToApi(statusSelectVal);
      if (statusApi) {
        params.set("status", statusApi);
      }

      const summaryParams = new URLSearchParams();
      summaryParams.set("company_id", String(companyId));
      if (cleanStmtId) {
        summaryParams.set("statement_import_id", String(cleanStmtId));
      }

      const reviewsUrl = `/reviews?${params.toString()}`;
      const summaryUrl = `/reviews/summary?${summaryParams.toString()}`;

      const [reviews, summary, companies, banks, batches] = await Promise.allSettled([
        apiGet(reviewsUrl),
        apiGet(summaryUrl),
        apiGet(`/companies`),
        apiGet(`/bank-accounts?company_id=${encodeURIComponent(companyId)}`),
        apiGet(`/statement-imports?company_id=${encodeURIComponent(companyId)}`)
      ]);

      if (reviews.status === "fulfilled" && Array.isArray(reviews.value)) {
        items = reviews.value;
      } else {
        items = [];
        const reason = reviews.reason;
        if (reason && reason.details && Array.isArray(reason.details)) {
          const fieldMsgs = reason.details
            .map(d => `${d.field || (Array.isArray(d.loc) ? d.loc.slice(-1)[0] : 'field')}: ${d.message || d.msg || 'invalid'}`)
            .join("; ");
          loadError = `Request validation failed (${fieldMsgs})`;
        } else {
          loadError = (reason && (reason.message || reason)) || "Failed to load review items";
        }
        console.error("[ReviewQueue] Failed to load reviews from API:", reviews.reason);
      }

      if (summary.status === "fulfilled" && summary.value) {
        const s = summary.value;
        summaryCounts = {
          pending: Number(s.pending || 0),
          low_confidence: Number(s.low_confidence || 0),
          medium_confidence: Number(s.medium_confidence || 0),
          unclassified: Number(s.unclassified || 0),
          resolved_today: Number(s.resolved_today || 0)
        };
        totalSummaryCount = summaryCounts.pending;

        const setVal = (id, val) => {
          const el = document.getElementById(id);
          if (el) el.textContent = val ?? 0;
        };
        setVal("metricPending", s.pending);
        setVal("metricLow", s.low_confidence);
        setVal("metricMedium", s.medium_confidence);
        setVal("metricUnclassified", s.unclassified);
        setVal("metricResolvedToday", s.resolved_today);
      }

      // Populate filters
      const compSelect = document.getElementById("companyFilter");
      if (compSelect && companies.status === "fulfilled" && Array.isArray(companies.value)) {
        compSelect.innerHTML = '<option value="">All Companies</option>' + companies.value.map(c => `<option value="${c.id}">${escapeHtml(c.name)}</option>`).join("");
        if (companyId) compSelect.value = String(companyId);
      }

      const bankSelect = document.getElementById("bankFilter");
      if (bankSelect && banks.status === "fulfilled" && Array.isArray(banks.value)) {
        bankSelect.innerHTML = '<option value="">All Bank Accounts</option>' + banks.value.map(b => {
          const last4 = b.masked_account_number || (b.account_number ? b.account_number.slice(-4) : "");
          return `<option value="${b.id}">${escapeHtml(b.bank_name)} •••• ${last4}</option>`;
        }).join("");
      }

      const batchSelect = document.getElementById("batchFilter");
      if (batchSelect && batches.status === "fulfilled" && Array.isArray(batches.value)) {
        batchSelect.innerHTML = '<option value="">All Statement Imports</option>' + batches.value.map(imp => `<option value="${imp.id}">Batch #${imp.id} - ${escapeHtml(imp.file_name)}</option>`).join("");
        if (cleanStmtId) batchSelect.value = String(cleanStmtId);
      }

      if (window.AppShell && typeof window.AppShell.refreshBadge === "function") {
        window.AppShell.refreshBadge();
      }
    } catch (e) {
      console.warn("Unable to load reviews from API", e);
      items = [];
      loadError = e.message || String(e);
    }

    render();
  }

  function setupEventListeners() {
    const addListener = (el, evt, fn) => {
      if (el) {
        el.addEventListener(evt, fn);
        registerCleanup(() => el.removeEventListener(evt, fn));
      }
    };

    ['searchInput', 'statusFilter', 'confidenceFilter', 'directionFilter', 'companyFilter', 'bankFilter', 'batchFilter'].forEach(id => {
      const el = document.getElementById(id);
      addListener(el, 'input', () => { page = 1; render(); });
      addListener(el, 'change', () => {
        page = 1;
        if (id === 'batchFilter') {
          filterStmtId = parseStatementImportId(el.value);
          loadData();
        } else if (id === 'statusFilter') {
          loadData();
        } else if (id === 'companyFilter') {
          if (typeof Auth !== 'undefined' && typeof Auth.setActiveCompanyId === 'function' && el.value) {
            Auth.setActiveCompanyId(el.value);
          }
          loadData();
        } else {
          render();
        }
      });
    });

    const resetFiltersBtn = document.getElementById("resetFiltersBtn");
    addListener(resetFiltersBtn, "click", () => {
      const s = document.getElementById("searchInput");
      if (s) s.value = "";
      const st = document.getElementById("statusFilter");
      if (st) st.value = "PENDING";
      const c = document.getElementById("confidenceFilter");
      if (c) c.value = "";
      const d = document.getElementById("directionFilter");
      if (d) d.value = "";
      const b = document.getElementById("bankFilter");
      if (b) b.value = "";
      const bf = document.getElementById("batchFilter");
      if (bf) bf.value = "";
      filterStmtId = null;
      activeChip = "";
      document.querySelectorAll(".chip[data-chip]").forEach(chip => chip.classList.remove("active"));
      page = 1;
      loadData();
    });

    // Summary cards interactive filtering
    const metricPendingCard = document.getElementById("metricPendingCard");
    addListener(metricPendingCard, "click", () => {
      const st = document.getElementById("statusFilter");
      if (st) st.value = "PENDING";
      const cf = document.getElementById("confidenceFilter");
      if (cf) cf.value = "";
      activeChip = "";
      document.querySelectorAll(".chip[data-chip]").forEach(chip => chip.classList.remove("active"));
      page = 1;
      render();
    });

    const metricLowCard = document.getElementById("metricLowCard");
    addListener(metricLowCard, "click", () => {
      const st = document.getElementById("statusFilter");
      if (st) st.value = "PENDING";
      const cf = document.getElementById("confidenceFilter");
      if (cf) cf.value = "";
      activeChip = "low";
      document.querySelectorAll(".chip[data-chip]").forEach(chip => {
        chip.classList.toggle("active", chip.getAttribute("data-chip") === "low");
      });
      page = 1;
      render();
    });

    const metricMediumCard = document.getElementById("metricMediumCard");
    addListener(metricMediumCard, "click", () => {
      const st = document.getElementById("statusFilter");
      if (st) st.value = "PENDING";
      const cf = document.getElementById("confidenceFilter");
      if (cf) cf.value = "";
      activeChip = "medium";
      document.querySelectorAll(".chip[data-chip]").forEach(chip => {
        chip.classList.toggle("active", chip.getAttribute("data-chip") === "medium");
      });
      page = 1;
      render();
    });

    const metricUnclassifiedCard = document.getElementById("metricUnclassifiedCard");
    addListener(metricUnclassifiedCard, "click", () => {
      const st = document.getElementById("statusFilter");
      if (st) st.value = "PENDING";
      const cf = document.getElementById("confidenceFilter");
      if (cf) cf.value = "";
      activeChip = "unclassified";
      document.querySelectorAll(".chip[data-chip]").forEach(chip => {
        chip.classList.toggle("active", chip.getAttribute("data-chip") === "unclassified");
      });
      page = 1;
      render();
    });

    document.querySelectorAll(".chip[data-chip]").forEach(chip => {
      addListener(chip, "click", () => {
        const val = chip.getAttribute("data-chip");
        if (activeChip === val) {
          activeChip = "";
          chip.classList.remove("active");
        } else {
          document.querySelectorAll(".chip[data-chip]").forEach(c => c.classList.remove("active"));
          activeChip = val;
          chip.classList.add("active");
        }
        page = 1;
        render();
      });
    });

    const prevBtn = document.getElementById("prevPageBtn");
    addListener(prevBtn, "click", () => {
      if (page > 1) {
        page--;
        loadData();
      }
    });

    const nextBtn = document.getElementById("nextPageBtn");
    addListener(nextBtn, "click", () => {
      const totalPages = Math.max(1, Math.ceil(totalFilteredCount / pageSize));
      if (page < totalPages) {
        page++;
        loadData();
      }
    });

    const perPageSelect = document.getElementById("perPageSelect");
    addListener(perPageSelect, "change", (e) => {
      pageSize = parseInt(e.target.value, 10) || 50;
      page = 1;
      loadData();
    });

    const selectAll = document.getElementById("selectAll");
    addListener(selectAll, "change", () => {
      const isChecked = selectAll.checked;
      if (isChecked) {
        items.forEach(i => selectedIds.add(i.id));
      } else {
        selectedIds.clear();
      }
      render();
      updateBulkBar();
    });

    const tbody = document.getElementById("reviewTableBody");
    if (tbody) {
      addListener(tbody, "change", (e) => {
        if (e.target.classList.contains("row-check")) {
          const id = parseInt(e.target.getAttribute("data-id"), 10);
          if (e.target.checked) selectedIds.add(id);
          else selectedIds.delete(id);
          updateBulkBar();
        }
      });
    }

    const clearSelectionBtn = document.getElementById("clearSelectionBtn");
    addListener(clearSelectionBtn, "click", () => {
      selectedIds.clear();
      render();
      updateBulkBar();
    });

    // Bulk resolve
    const bulkConfirmBtn = document.getElementById("bulkConfirmBtn") || document.getElementById("bulkMarkResolvedBtn");
    addListener(bulkConfirmBtn, "click", async () => {
      if (selectedIds.size === 0) return;
      const ids = Array.from(selectedIds);
      try {
        await Promise.all(ids.map(id => apiPost(`/reviews/${id}/resolve`, { user_answer: "Bulk confirmed by reviewer", status: "RESOLVED" })));
        selectedIds.clear();
        updateBulkBar();
        await loadData();
        if (window.AppShell && typeof window.AppShell.refreshBadge === "function") {
          window.AppShell.refreshBadge();
        }
      } catch (err) {
        alert("Failed to bulk resolve: " + (err.message || err));
      }
    });

    // Export buttons
    const exportQueueBtn = document.getElementById("exportQueueBtn");
    addListener(exportQueueBtn, "click", () => {
      exportToCsv(items, "review_queue.csv");
    });

    const bulkExportSelectedBtn = document.getElementById("bulkExportSelectedBtn");
    addListener(bulkExportSelectedBtn, "click", () => {
      if (selectedIds.size === 0) return;
      const selectedItems = items.filter(i => selectedIds.has(i.id));
      exportToCsv(selectedItems, "selected_review_items.csv");
    });
  }

  async function init(params = {}) {
    console.log("[PageController] Initializing review-queue with params:", params);
    filterStmtId = parseStatementImportId(params.statement_import_id);
    highlightTxId = params.transaction_id || null;

    setupEventListeners();
    await loadData();
  }

  function destroy() {
    console.log("[PageController] Destroying review-queue");
    while (_activeCleanup.length > 0) {
      const cleanup = _activeCleanup.pop();
      try { cleanup(); } catch (e) { console.warn(e); }
    }
  }

  window.PageControllers = window.PageControllers || {};
  window.PageControllers["review-queue"] = { init, destroy };

  if (typeof module !== "undefined" && module.exports) {
    module.exports = { init, destroy };
  }
})();
