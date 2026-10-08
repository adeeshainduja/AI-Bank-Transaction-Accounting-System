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

  // --- Original Page Logic Start ---
(function () {
      "use strict";

      // Live dataset loaded from API
      let items = [];
      let selectedIds = new Set();
      let activeChip = "";
      const urlParams = new URLSearchParams(window.location.search);
      const filterStmtId = urlParams.get("statement_import_id");
      const highlightTxId = urlParams.get("transaction_id");

      // DOM
      const tbody = document.getElementById("reviewTableBody");
      const emptyState = document.getElementById("emptyState");
      const tableFooter = document.getElementById("tableFooter");
      const tableCount = document.getElementById("tableCount");
      const selectAll = document.getElementById("selectAll");
      const bulkBar = document.getElementById("bulkBar");
      const selectedCount = document.getElementById("selectedCount");
      const clearSelectionBtn = document.getElementById("clearSelectionBtn");
      const searchInput = document.getElementById("searchInput");
      const globalSearch = document.getElementById("globalSearchInput") || document.getElementById("globalSearch");
      const statusFilter = document.getElementById("statusFilter");
      const confidenceFilter = document.getElementById("confidenceFilter");
      const directionFilter = document.getElementById("directionFilter");
      const resetFiltersBtn = document.getElementById("resetFiltersBtn");
      const chips = document.querySelectorAll(".chip[data-chip]");
      const reviewNextBtn = document.getElementById("reviewNextBtn");

      // If statement_import_id in URL, set batch filter
      if (filterStmtId) {
        const batchSelect = document.getElementById("batchFilter");
        if (batchSelect) batchSelect.value = filterStmtId;
      }

      function render() {
        const query = searchInput.value.trim().toLowerCase();
        const statusVal = statusFilter.value;
        const confVal = confidenceFilter.value;
        const dirVal = directionFilter.value;

        const filtered = items.filter(item => {
          // search
          if (query) {
            const text = `${item.narrative} ${item.question} ${item.suggestion} ${item.account}`.toLowerCase();
            if (!text.includes(query)) return false;
          }
          // status
          if (statusVal && item.status !== statusVal) return false;
          // direction
          if (dirVal && item.flow !== dirVal) return false;
          // confidence tier
          if (confVal === "low" && item.confidence >= 70) return false;
          if (confVal === "medium" && (item.confidence < 70 || item.confidence >= 90)) return false;
          if (confVal === "high" && item.confidence < 90) return false;

          // quick chip
          if (activeChip === "low" && item.confidence >= 70) return false;
          if (activeChip === "medium" && (item.confidence < 70 || item.confidence >= 90)) return false;
          if (activeChip === "unclassified" && item.suggestion !== "Unclassified") return false;
          if (activeChip === "unknown" && item.counterparty !== "unknown") return false;
          if (activeChip === "loan" && item.category !== "loan") return false;
          if (activeChip === "cash" && item.category !== "cash") return false;
          if (activeChip === "duplicate" && item.category !== "duplicate") return false;
          if (activeChip === "manual" && item.category !== "manual") return false;

          return true;
        });

        if (filtered.length === 0) {
          tbody.innerHTML = "";
          emptyState.classList.add("show");
          tableFooter.style.display = "none";
          tableCount.textContent = "Showing 0 review items";
          return;
        }

        emptyState.classList.remove("show");
        tableFooter.style.display = "flex";
        tableCount.textContent = `Showing 1–${filtered.length} of ${filtered.length} review items`;

        // Update Review Next button URL to first filtered item
        if (filtered.length > 0 && reviewNextBtn) {
          reviewNextBtn.href = `review-detail.html?id=${filtered[0].id}`;
        }

        tbody.innerHTML = filtered.map(item => {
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

        // Row checkboxes
        tbody.querySelectorAll(".row-check").forEach(cb => {
          cb.addEventListener("change", (e) => {
            const id = parseInt(e.target.dataset.id, 10);
            if (e.target.checked) selectedIds.add(id);
            else selectedIds.delete(id);
            updateSelection();
          });
        });
      }

      function updateSelection() {
        const count = selectedIds.size;
        selectedCount.textContent = count;
        bulkBar.classList.toggle("show", count > 0);

        const visibleChecks = Array.from(tbody.querySelectorAll(".row-check"));
        selectAll.checked = visibleChecks.length > 0 && visibleChecks.every(cb => cb.checked);
        selectAll.indeterminate = visibleChecks.some(cb => cb.checked) && !selectAll.checked;
      }

      // Select All
      selectAll.addEventListener("change", () => {
        const isChecked = selectAll.checked;
        tbody.querySelectorAll(".row-check").forEach(cb => {
          cb.checked = isChecked;
          const id = parseInt(cb.dataset.id, 10);
          if (isChecked) selectedIds.add(id);
          else selectedIds.delete(id);
        });
        updateSelection();
      });

      clearSelectionBtn.addEventListener("click", () => {
        selectedIds.clear();
        selectAll.checked = false;
        selectAll.indeterminate = false;
        tbody.querySelectorAll(".row-check").forEach(cb => cb.checked = false);
        updateSelection();
      });

      // Filter events
      [searchInput, statusFilter, confidenceFilter, directionFilter].forEach(el => {
        el.addEventListener("input", render);
        el.addEventListener("change", render);
      });

      if (globalSearch) {
        globalSearch.addEventListener("input", () => {
          searchInput.value = globalSearch.value;
          render();
        });
      }

      // Quick filter chips
      chips.forEach(chip => {
        chip.addEventListener("click", () => {
          const val = chip.dataset.chip;
          if (activeChip === val) {
            activeChip = "";
            chip.classList.remove("active");
          } else {
            activeChip = val;
            chips.forEach(c => c.classList.toggle("active", c === chip));
          }
          render();
        });
      });

      // Reset
      resetFiltersBtn.addEventListener("click", () => {
        searchInput.value = "";
        if (globalSearch) globalSearch.value = "";
        statusFilter.value = "";
        confidenceFilter.value = "";
        directionFilter.value = "";
        activeChip = "";
        chips.forEach(c => c.classList.remove("active"));
        render();
      });

      // Metric Card click filters
      document.getElementById("metricPendingCard").addEventListener("click", () => {
        statusFilter.value = "PENDING";
        render();
      });
      document.getElementById("metricLowCard").addEventListener("click", () => {
        activeChip = "low";
        chips.forEach(c => c.classList.toggle("active", c.dataset.chip === "low"));
        render();
      });
      document.getElementById("metricMediumCard").addEventListener("click", () => {
        activeChip = "medium";
        chips.forEach(c => c.classList.toggle("active", c.dataset.chip === "medium"));
        render();
      });
      document.getElementById("metricUnclassifiedCard").addEventListener("click", () => {
        activeChip = "unclassified";
        chips.forEach(c => c.classList.toggle("active", c.dataset.chip === "unclassified"));
        render();
      });
      document.getElementById("metricDuplicatesCard").addEventListener("click", () => {
        activeChip = "duplicate";
        chips.forEach(c => c.classList.toggle("active", c.dataset.chip === "duplicate"));
        render();
      });

      // Bulk Actions demo toasts
      document.getElementById("bulkMarkResolvedBtn").addEventListener("click", () => {
        if (selectedIds.size === 0) return;
        items.forEach(it => {
          if (selectedIds.has(it.id)) it.status = "RESOLVED";
        });
        alert(`Marked ${selectedIds.size} items as resolved.`);
        selectedIds.clear();
        updateSelection();
        render();
      });

      document.getElementById("bulkKeepPendingBtn").addEventListener("click", () => {
        alert(`${selectedIds.size} items maintained in review queue.`);
        selectedIds.clear();
        updateSelection();
      });

      document.getElementById("bulkExportSelectedBtn").addEventListener("click", () => {
        alert(`Exporting ${selectedIds.size} selected review items to CSV.`);
      });

      document.getElementById("exportQueueBtn").addEventListener("click", () => {
        alert("Exporting active review queue to CSV.");
      });

      // Density
      const compBtn = document.getElementById("comfortableBtn");
      const compactBtn = document.getElementById("compactBtn");
      compactBtn.addEventListener("click", () => {
        compBtn.classList.remove("active");
        compactBtn.classList.add("active");
        document.querySelectorAll("#reviewTable td").forEach(c => c.style.paddingTop = c.style.paddingBottom = "5px");
      });
      compBtn.addEventListener("click", () => {
        compactBtn.classList.remove("active");
        compBtn.classList.add("active");
        document.querySelectorAll("#reviewTable td").forEach(c => c.style.paddingTop = c.style.paddingBottom = "9px");
      });

      // Mobile Menu
      const menuBtn = document.getElementById("menuBtn");
      if (menuBtn) {
        menuBtn.addEventListener("click", () => document.body.classList.toggle("menu-open"));
      }

      // Keyboard
      window.addEventListener("keydown", (e) => {
        if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
          e.preventDefault();
          if (globalSearch) globalSearch.focus();
        }
      });

      async function loadData() {
        try {
          const companyId = (typeof Auth !== "undefined" && Auth.getActiveCompanyId()) || null;
          if (!companyId) {
            items = [];
            render();
            return;
          }

          if (typeof apiGet === "function") {
            const [reviews, summary, companies, banks, batches] = await Promise.allSettled([
              apiGet(`/reviews?company_id=${companyId}`),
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
              const pendingEl = document.getElementById("metricPending");
              const lowEl = document.getElementById("metricLow");
              const medEl = document.getElementById("metricMedium");
              const unclassEl = document.getElementById("metricUnclassified");
              const doneEl = document.getElementById("metricResolvedToday");
              if (pendingEl) pendingEl.textContent = s.pending || 0;
              if (lowEl) lowEl.textContent = s.low_confidence || 0;
              if (medEl) medEl.textContent = s.medium_confidence || 0;
              if (unclassEl) unclassEl.textContent = s.unclassified || 0;
              if (doneEl) doneEl.textContent = s.resolved_today || 0;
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
            }
          }
        } catch (e) {
          console.warn("Unable to load reviews from API", e);
          items = [];
        }
        render();
      }

      loadData();
    })();
  // --- Original Page Logic End ---

  async function init(params = {}) {
    console.log("[PageController] Initializing review-queue with params:", params);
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
