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

    const query = (document.getElementById("searchInput")?.value || "").trim().toLowerCase();
    const statusVal = document.getElementById("statusFilter")?.value || "";
    const confVal = document.getElementById("confidenceFilter")?.value || "";
    const dirVal = document.getElementById("directionFilter")?.value || "";

    const filtered = items.filter(item => {
      if (query) {
        const text = `${item.narrative} ${item.question} ${item.suggestion} ${item.account}`.toLowerCase();
        if (!text.includes(query)) return false;
      }
      if (statusVal && item.status !== statusVal) return false;
      if (dirVal && item.flow !== dirVal) return false;

      if (confVal === "low" && item.confidence >= 70) return false;
      if (confVal === "medium" && (item.confidence < 70 || item.confidence >= 90)) return false;
      if (confVal === "high" && item.confidence < 90) return false;

      if (activeChip === "low" && item.confidence >= 70) return false;
      if (activeChip === "medium" && (item.confidence < 70 || item.confidence >= 90)) return false;
      if (activeChip === "unclassified" && item.suggestion !== "Unclassified") return false;
      if (activeChip === "unknown" && item.counterparty !== "unknown") return false;

      return true;
    });

    totalFilteredCount = filtered.length;
    const totalPages = Math.max(1, Math.ceil(totalFilteredCount / pageSize));
    if (page > totalPages) page = totalPages;
    if (page < 1) page = 1;

    if (filtered.length === 0) {
      tbody.innerHTML = "";
      if (emptyState) emptyState.classList.add("show");
      if (tableFooter) tableFooter.style.display = "grid";
      if (tableCount) tableCount.textContent = "Showing 0 review items";
      if (prevBtn) prevBtn.disabled = true;
      if (nextBtn) nextBtn.disabled = true;
      if (currBtn) currBtn.textContent = "1";
      return;
    }

    if (emptyState) emptyState.classList.remove("show");
    if (tableFooter) tableFooter.style.display = "grid";

    const startIdx = (page - 1) * pageSize;
    const paged = filtered.slice(startIdx, startIdx + pageSize);
    const from = startIdx + 1;
    const to = Math.min(startIdx + pageSize, totalFilteredCount);

    if (tableCount) tableCount.textContent = `Showing ${from}–${to} of ${totalFilteredCount} review items`;
    if (prevBtn) prevBtn.disabled = page <= 1;
    if (nextBtn) nextBtn.disabled = page >= totalPages;
    if (currBtn) currBtn.textContent = page;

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

      return `
        <tr class="${isHighlighted ? 'focused' : ''}" data-id="${item.id}">
          <td class="center">
            <input class="checkbox row-check" type="checkbox" data-id="${item.id}" ${isChecked ? 'checked' : ''}>
          </td>
          <td><span class="${priorityClass}">${item.priorityLabel}</span></td>
          <td class="mono">${item.date}</td>
          <td><div class="narrative" title="${item.narrative}">${item.narrative}</div></td>
          <td><span class="flow ${item.flow.toLowerCase()}">${item.flow}</span></td>
          <td class="right amount ${item.flow.toLowerCase()}">${item.flow === 'IN' ? '+' : '-'}${item.amount.toLocaleString('en-US', {minimumFractionDigits: 2})}</td>
          <td><span class="tag">${item.suggestion}</span></td>
          <td>
            <div class="confidence">
              <div class="confidence-track">
                <div class="confidence-fill ${fillClass}" style="width:${item.confidence}%"></div>
              </div>
              <span style="color:${confColor};font-weight:700">${item.confidence}%</span>
            </div>
          </td>
          <td><div class="question-cell" title="${item.question}">${item.question}</div></td>
          <td style="color:var(--muted);font-size:10px">${item.account}</td>
          <td><span class="tag status-${item.status.toLowerCase()}">${item.status}</span></td>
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
      const companyId = (typeof Auth !== "undefined" && Auth.getActiveCompanyId()) || null;
      if (!companyId) {
        items = [];
        render();
        return;
      }

      let reviewsUrl = `/reviews?company_id=${companyId}`;
      if (filterStmtId) {
        reviewsUrl += `&statement_import_id=${filterStmtId}`;
      }

      const [reviews, summary, companies, banks, batches] = await Promise.allSettled([
        apiGet(reviewsUrl),
        apiGet(`/reviews/summary?company_id=${companyId}`),
        apiGet(`/companies`),
        apiGet(`/bank-accounts?company_id=${companyId}`),
        apiGet(`/statement-imports?company_id=${companyId}`)
      ]);

      if (reviews.status === "fulfilled" && Array.isArray(reviews.value)) {
        items = reviews.value;
      } else {
        items = [];
      }

      if (summary.status === "fulfilled" && summary.value) {
        const s = summary.value;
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
        compSelect.innerHTML = '<option value="">All Companies</option>' + companies.value.map(c => `<option value="${c.id}">${c.name}</option>`).join("");
        if (companyId) compSelect.value = String(companyId);
      }

      const bankSelect = document.getElementById("bankFilter");
      if (bankSelect && banks.status === "fulfilled" && Array.isArray(banks.value)) {
        bankSelect.innerHTML = '<option value="">All Bank Accounts</option>' + banks.value.map(b => `<option value="${b.id}">${b.bank_name} •••• ${b.masked_account_number || ""}</option>`).join("");
      }

      const batchSelect = document.getElementById("batchFilter");
      if (batchSelect && batches.status === "fulfilled" && Array.isArray(batches.value)) {
        batchSelect.innerHTML = '<option value="">All Statement Imports</option>' + batches.value.map(imp => `<option value="${imp.id}">Batch #${imp.id} - ${imp.file_name}</option>`).join("");
        if (filterStmtId) batchSelect.value = filterStmtId;
      }
    } catch (e) {
      console.warn("Unable to load reviews from API", e);
      items = [];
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
          filterStmtId = el.value || null;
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
      if (st) st.value = "";
      const c = document.getElementById("confidenceFilter");
      if (c) c.value = "";
      const d = document.getElementById("directionFilter");
      if (d) d.value = "";
      activeChip = "";
      document.querySelectorAll(".chip[data-chip]").forEach(chip => chip.classList.remove("active"));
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
        render();
      }
    });

    const nextBtn = document.getElementById("nextPageBtn");
    addListener(nextBtn, "click", () => {
      const totalPages = Math.max(1, Math.ceil(totalFilteredCount / pageSize));
      if (page < totalPages) {
        page++;
        render();
      }
    });

    const perPageSelect = document.getElementById("perPageSelect");
    addListener(perPageSelect, "change", (e) => {
      pageSize = parseInt(e.target.value, 10) || 50;
      page = 1;
      render();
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
    const bulkConfirmBtn = document.getElementById("bulkConfirmBtn");
    addListener(bulkConfirmBtn, "click", async () => {
      if (selectedIds.size === 0) return;
      const ids = Array.from(selectedIds);
      try {
        await Promise.all(ids.map(id => apiPost(`/reviews/${id}/resolve`, { user_answer: "Bulk confirmed by reviewer", status: "RESOLVED" })));
        selectedIds.clear();
        updateBulkBar();
        await loadData();
      } catch (err) {
        alert("Failed to bulk resolve: " + (err.message || err));
      }
    });
  }

  async function init(params = {}) {
    console.log("[PageController] Initializing review-queue with params:", params);
    filterStmtId = params.statement_import_id || null;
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
