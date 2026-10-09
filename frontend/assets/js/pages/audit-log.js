/**
 * Page Controller for audit-log
 * Route: #audit-log
 */

(function () {
  "use strict";

  let _activeCleanup = [];

  function registerCleanup(fn) {
    if (typeof fn === "function") _activeCleanup.push(fn);
  }

  const state = {
    page: 1,
    pageSize: 50,
    total: 0,
    totalPages: 1,
    items: [],
    loading: false,
    exporting: false,
    expandedRowId: null,
    filters: {
      search: "",
      company: "all",
      actor: "all",
      category: "all",
      severity: "all",
      chip: "all",
    },
  };

  function getActiveCompanyId() {
    try {
      if (typeof Auth !== "undefined" && typeof Auth.getActiveCompanyId === "function") {
        return Auth.getActiveCompanyId() || null;
      }
      return window.AppContext?.currentCompanyId ?? null;
    } catch (_) {
      return null;
    }
  }

  function getEntityUrl(entityType, rawId) {
    if (!rawId) return "#";
    const cleanId = String(rawId).replace(/[^0-9]/g, "");
    switch (entityType) {
      case "Statement Import":
        return cleanId ? `#/statement-imports/${cleanId}` : "#/statement-imports";
      case "Bank Transaction":
        return cleanId ? `#/transactions/${cleanId}` : "#/transactions";
      case "Review Item":
        return cleanId ? `#/review-queue/${cleanId}` : "#/review-queue";
      case "Classification Rule":
        return cleanId ? `#/classification-rules/${cleanId}` : "#/classification-rules";
      case "Contact":
        return cleanId ? `#/contacts-merchants/${cleanId}` : "#/contacts-merchants";
      case "Chart of Account":
        return cleanId ? `#/chart-of-accounts/${cleanId}` : "#/chart-of-accounts";
      case "Bank Account":
        return cleanId ? `#/bank-accounts?id=${cleanId}` : "#/bank-accounts";
      case "Company":
        return `#/companies`;
      case "User":
        return `#/users-roles`;
      default:
        return "#";
    }
  }

  function getSeverityBadge(sev) {
    const s = String(sev || "Info").toLowerCase();
    let cls = "badge-info";
    let icon = "info";
    if (s === "success") {
      cls = "badge-success";
      icon = "check_circle";
    } else if (s === "warning") {
      cls = "badge-warning";
      icon = "warning";
    } else if (s === "error") {
      cls = "badge-error";
      icon = "error";
    } else if (s === "security") {
      cls = "badge-security";
      icon = "shield";
    }
    return `<span class="badge ${cls}"><span class="material-symbols-outlined" style="font-size:12px;">${icon}</span>${sev || "Info"}</span>`;
  }

  function getSourceBadge(source) {
    const src = source || "USER";
    return `<span class="source-badge src-${src}">${src}</span>`;
  }

  function showToast(msg, icon = "check_circle") {
    const toast = document.getElementById("toast");
    const msgEl = document.getElementById("toastMsg");
    const iconEl = document.getElementById("toastIcon");
    if (!toast || !msgEl) return;
    msgEl.textContent = msg;
    if (iconEl) iconEl.textContent = icon;
    toast.classList.add("show");
    setTimeout(() => {
      toast.classList.remove("show");
    }, 3200);
  }

  function buildQueryParams(forExport = false) {
    const params = new URLSearchParams();
    const activeCompanyId = getActiveCompanyId();

    if (state.filters.company && state.filters.company !== "all") {
      params.set("company_id", state.filters.company);
    } else if (activeCompanyId) {
      params.set("company_id", activeCompanyId);
    }

    if (state.filters.search) {
      params.set("search", state.filters.search);
    }
    if (state.filters.actor && state.filters.actor !== "all") {
      params.set("actor", state.filters.actor);
    }
    if (state.filters.category && state.filters.category !== "all") {
      params.set("entity_type", state.filters.category);
    }
    if (state.filters.severity && state.filters.severity !== "all") {
      params.set("severity", state.filters.severity);
    }
    if (state.filters.chip && state.filters.chip !== "all") {
      params.set("chip", state.filters.chip);
    }

    if (!forExport) {
      params.set("page", String(state.page));
      params.set("page_size", String(state.pageSize));
    }

    return params.toString();
  }

  async function loadCompanies() {
    const sel = document.getElementById("companyFilter");
    if (!sel) return;
    try {
      if (typeof apiGet === "function") {
        const comps = await apiGet("/companies");
        if (Array.isArray(comps)) {
          const currentVal = sel.value;
          sel.innerHTML =
            '<option value="all">All Companies</option>' +
            comps.map((c) => `<option value="${c.id}">${c.name}</option>`).join("");
          if (currentVal && currentVal !== "all") sel.value = currentVal;
        }
      }
    } catch (_) {}
  }

  function setMetric(id, val) {
    const el = document.getElementById(id);
    if (el) el.textContent = Number(val || 0).toLocaleString();
  }

  async function loadSummaryMetrics() {
    try {
      const activeCompanyId = getActiveCompanyId();
      let query = "";
      if (state.filters.company && state.filters.company !== "all") {
        query = `?company_id=${state.filters.company}`;
      } else if (activeCompanyId) {
        query = `?company_id=${activeCompanyId}`;
      }
      if (typeof apiGet === "function") {
        const data = await apiGet(`/audit-logs/summary${query}`);
        if (data) {
          setMetric("kpiToday", data.today);
          setMetric("kpiUser", data.user);
          setMetric("kpiSystem", data.system);
          setMetric("kpiClassification", data.classification);
          setMetric("kpiSecurity", data.security);
          setMetric("kpiErrors", data.errors);
        }
      }
    } catch (e) {
      console.warn("Unable to load audit summary metrics:", e);
    }
  }

  async function loadData() {
    if (state.loading) return;
    state.loading = true;

    const tbody = document.getElementById("auditTbody");
    if (tbody && state.items.length === 0) {
      tbody.innerHTML =
        '<tr><td colspan="11" style="text-align:center;padding:28px;color:var(--muted)">Loading audit events...</td></tr>';
    }

    try {
      const q = buildQueryParams(false);
      if (typeof apiGet === "function") {
        const res = await apiGet(`/audit-logs?${q}`);
        if (res && Array.isArray(res.items)) {
          state.items = res.items;
          state.total = Number(res.total || 0);
          state.page = Number(res.page || 1);
          state.pageSize = Number(res.page_size || state.pageSize);
          state.totalPages = Number(res.total_pages || 1);
        } else if (Array.isArray(res)) {
          state.items = res;
          state.total = res.length;
          state.page = 1;
          state.totalPages = 1;
        } else {
          state.items = [];
          state.total = 0;
          state.page = 1;
          state.totalPages = 1;
        }
      }
      renderTable();
    } catch (err) {
      console.error("Failed to load audit logs:", err);
      state.items = [];
      state.total = 0;
      state.totalPages = 1;
      renderTable();
      showToast(err.message || "Unable to load audit logs", "warning");
    } finally {
      state.loading = false;
    }
  }

  function renderTable() {
    const tbody = document.getElementById("auditTbody");
    const emptyState = document.getElementById("emptyState");
    const pageInfo = document.getElementById("pageInfo");
    const activeCountLabel = document.getElementById("activeCountLabel");
    const prevBtn = document.getElementById("prevPageBtn");
    const nextBtn = document.getElementById("nextPageBtn");
    const currBtn = document.getElementById("currentPageBtn");

    if (state.total === 0) {
      if (pageInfo) pageInfo.textContent = "Showing 0 audit events";
      if (activeCountLabel) activeCountLabel.textContent = "Showing 0 events";
    } else {
      const start = (state.page - 1) * state.pageSize + 1;
      const end = Math.min(state.page * state.pageSize, state.total);
      if (pageInfo) pageInfo.textContent = `Showing ${start}–${end} of ${state.total} audit events`;
      if (activeCountLabel) activeCountLabel.textContent = `Showing ${start}–${end} of ${state.total} events`;
    }

    if (prevBtn) {
      prevBtn.disabled = state.page <= 1;
    }
    if (nextBtn) {
      nextBtn.disabled = state.page >= state.totalPages;
    }
    if (currBtn) {
      currBtn.textContent = state.page || 1;
    }

    if (!tbody) return;

    if (state.items.length === 0) {
      tbody.innerHTML = "";
      if (emptyState) emptyState.classList.add("show");
      return;
    }

    if (emptyState) emptyState.classList.remove("show");

    const rowsHtml = state.items
      .map((item) => {
        const isExpanded = state.expandedRowId === item.id;
        const entityUrl = getEntityUrl(item.entity_type, item.entity_id);
        const sev = item.severity || "Info";
        const timeStr = typeof formatDateTime === "function"
          ? formatDateTime(item.timestamp, { includeSeconds: true })
          : (item.timestamp ? String(item.timestamp).replace("T", " ").slice(0, 19) : "—");
        const actorName =
          item.user_name ||
          (item.ai_or_user === "AI" ? "AI Engine" : item.user_id ? `User #${item.user_id}` : "System");
        const companyName = item.company_name || `Company #${item.company_id}`;
        const desc = item.description || `${item.action} on ${item.entity_type} #${item.entity_id}`;
        const oldStr = item.old_value ? JSON.stringify(item.old_value) : "—";
        const newStr = item.new_value ? JSON.stringify(item.new_value) : "—";

        return `
          <tr data-id="${item.id}" class="${isExpanded ? "expanded-parent" : ""}" style="cursor:pointer;">
            <td style="font-family:monospace;font-size:10px;color:var(--muted);">${timeStr}</td>
            <td>${getSeverityBadge(sev)}</td>
            <td>${getSourceBadge(item.ai_or_user || "USER")}</td>
            <td><strong class="code-text">${item.action}</strong></td>
            <td><strong>${actorName}</strong></td>
            <td>${item.entity_type}</td>
            <td><a href="${entityUrl}" class="entity-link" onclick="event.stopPropagation();">#${item.entity_id}</a></td>
            <td style="max-width:320px;overflow:hidden;text-overflow:ellipsis;" title="${desc}">${desc}</td>
            <td>${companyName}</td>
            <td style="font-family:monospace;font-size:10px;color:var(--muted);">Web App</td>
            <td style="text-align:right;">
              <a href="#/audit-log/${item.id}" class="btn btn-secondary" style="height:26px;padding:0 8px;font-size:10px;" onclick="event.stopPropagation();">
                <span class="material-symbols-outlined" style="font-size:13px;">visibility</span>View
              </a>
            </td>
          </tr>
          <tr class="expand-row ${isExpanded ? "open" : ""}" id="expand-${item.id}">
            <td colspan="11">
              <div class="expand-content">
                <div class="expand-grid">
                  <div class="expand-box">
                    <div class="expand-box-title">Previous State (Before)</div>
                    <div style="font-family:monospace;font-size:10px;color:var(--red);word-break:break-all;">${oldStr}</div>
                  </div>
                  <div class="expand-box">
                    <div class="expand-box-title">New State (After)</div>
                    <div style="font-family:monospace;font-size:10px;color:var(--green);word-break:break-all;">${newStr}</div>
                  </div>
                  <div class="expand-box">
                    <div class="expand-box-title">Execution Context</div>
                    <div style="font-size:10px;display:flex;flex-direction:column;gap:4px;">
                      <div><strong>Actor:</strong> ${actorName} (${item.user_email || "No email"})</div>
                      <div><strong>Source Mode:</strong> ${item.ai_or_user || "USER"}</div>
                      <div><strong>Action Code:</strong> ${item.action}</div>
                    </div>
                  </div>
                  <div class="expand-box">
                    <div class="expand-box-title">Related Record</div>
                    <div style="font-size:10px;display:flex;flex-direction:column;gap:4px;">
                      <div><strong>Entity:</strong> ${item.entity_type} (#${item.entity_id})</div>
                      <div><a href="${entityUrl}" class="entity-link"><span class="material-symbols-outlined" style="font-size:13px;">open_in_new</span>Open Business Entity</a></div>
                    </div>
                  </div>
                </div>
              </div>
            </td>
          </tr>
        `;
      })
      .join("");

    tbody.innerHTML = rowsHtml;

    tbody.querySelectorAll("tr[data-id]").forEach((tr) => {
      tr.addEventListener("click", () => {
        const id = parseInt(tr.getAttribute("data-id"), 10);
        state.expandedRowId = state.expandedRowId === id ? null : id;
        renderTable();
      });
    });
  }

  async function handleExport(format = "csv") {
    if (state.exporting) return;

    if (state.total === 0) {
      showToast("No audit events match the current filters.", "warning");
      return;
    }

    state.exporting = true;
    const exportBtn = document.getElementById("exportAuditBtn");
    const exportBtnText = document.getElementById("exportBtnText");
    const exportIcon = document.getElementById("exportIcon");

    if (exportBtn) exportBtn.disabled = true;
    if (exportBtnText) exportBtnText.textContent = "Exporting...";
    if (exportIcon) exportIcon.textContent = "hourglass_top";

    try {
      const q = buildQueryParams(true);
      const fmt = format.toLowerCase();
      const url = `/audit-logs/export?${q}&format=${fmt}`;
      const defaultFilename = `audit_log_${new Date().toISOString().slice(0, 10)}.${fmt}`;

      if (typeof apiDownload === "function") {
        const result = await apiDownload(url, defaultFilename);
        showToast(`Exported ${result.filename} successfully`, "check_circle");
      } else {
        throw new Error("apiDownload helper is unavailable");
      }
    } catch (err) {
      console.error("Export error:", err);
      showToast(err.message || "Failed to export audit logs", "warning");
    } finally {
      state.exporting = false;
      if (exportBtn) exportBtn.disabled = false;
      if (exportBtnText) exportBtnText.textContent = "Export Audit";
      if (exportIcon) exportIcon.textContent = "download";
    }
  }

  function bindEvents() {
    // Search input
    const searchInput = document.getElementById("searchInput");
    if (searchInput) {
      let timer = null;
      const onSearch = (e) => {
        clearTimeout(timer);
        timer = setTimeout(() => {
          state.filters.search = e.target.value.trim();
          state.page = 1;
          loadData();
        }, 300);
      };
      searchInput.addEventListener("input", onSearch);
      registerCleanup(() => searchInput.removeEventListener("input", onSearch));
    }

    // Company filter
    const companyFilter = document.getElementById("companyFilter");
    if (companyFilter) {
      const onCompanyChange = (e) => {
        state.filters.company = e.target.value;
        state.page = 1;
        loadData();
        loadSummaryMetrics();
      };
      companyFilter.addEventListener("change", onCompanyChange);
      registerCleanup(() => companyFilter.removeEventListener("change", onCompanyChange));
    }

    // Actor filter
    const actorFilter = document.getElementById("actorFilter");
    if (actorFilter) {
      const onActorChange = (e) => {
        state.filters.actor = e.target.value;
        state.page = 1;
        loadData();
      };
      actorFilter.addEventListener("change", onActorChange);
      registerCleanup(() => actorFilter.removeEventListener("change", onActorChange));
    }

    // Category / Event filter
    const categoryFilter = document.getElementById("categoryFilter");
    if (categoryFilter) {
      const onCatChange = (e) => {
        state.filters.category = e.target.value;
        state.page = 1;
        loadData();
      };
      categoryFilter.addEventListener("change", onCatChange);
      registerCleanup(() => categoryFilter.removeEventListener("change", onCatChange));
    }

    // Severity filter
    const severityFilter = document.getElementById("severityFilter");
    if (severityFilter) {
      const onSevChange = (e) => {
        state.filters.severity = e.target.value;
        state.page = 1;
        loadData();
      };
      severityFilter.addEventListener("change", onSevChange);
      registerCleanup(() => severityFilter.removeEventListener("change", onSevChange));
    }

    // Reset filters button
    const resetBtn = document.getElementById("resetFiltersBtn");
    if (resetBtn) {
      const onReset = () => {
        state.filters = {
          search: "",
          company: "all",
          actor: "all",
          category: "all",
          severity: "all",
          chip: "all",
        };
        state.page = 1;
        if (searchInput) searchInput.value = "";
        if (companyFilter) companyFilter.value = "all";
        if (actorFilter) actorFilter.value = "all";
        if (categoryFilter) categoryFilter.value = "all";
        if (severityFilter) severityFilter.value = "all";

        document.querySelectorAll(".chip").forEach((c) => c.classList.remove("active"));
        const allChip = document.querySelector('.chip[data-chip="all"]');
        if (allChip) allChip.classList.add("active");

        loadData();
        loadSummaryMetrics();
        showToast("Filters reset to default view");
      };
      resetBtn.addEventListener("click", onReset);
      registerCleanup(() => resetBtn.removeEventListener("click", onReset));
    }

    // Quick Chips
    document.querySelectorAll(".chip").forEach((chip) => {
      const onChipClick = () => {
        document.querySelectorAll(".chip").forEach((c) => c.classList.remove("active"));
        chip.classList.add("active");
        state.filters.chip = chip.getAttribute("data-chip") || "all";
        state.page = 1;
        loadData();
      };
      chip.addEventListener("click", onChipClick);
      registerCleanup(() => chip.removeEventListener("click", onChipClick));
    });

    // Summary Metric Cards Click Filters
    document.querySelectorAll(".kpi-card[data-metric-filter]").forEach((card) => {
      const onCardClick = () => {
        const filterKey = card.getAttribute("data-metric-filter");
        state.filters.chip = filterKey;
        state.page = 1;

        document.querySelectorAll(".chip").forEach((c) => {
          if (c.getAttribute("data-chip") === filterKey) c.classList.add("active");
          else c.classList.remove("active");
        });

        loadData();
        showToast(`Filtered by ${card.querySelector(".kpi-label span")?.textContent || filterKey}`);
      };
      card.addEventListener("click", onCardClick);
      registerCleanup(() => card.removeEventListener("click", onCardClick));
    });

    // Export Dropdown
    const exportBtn = document.getElementById("exportAuditBtn");
    const exportMenu = document.getElementById("exportMenu");
    if (exportBtn && exportMenu) {
      const onExportToggle = (e) => {
        e.stopPropagation();
        exportMenu.classList.toggle("show");
      };
      exportBtn.addEventListener("click", onExportToggle);
      registerCleanup(() => exportBtn.removeEventListener("click", onExportToggle));

      const onDocClick = () => {
        exportMenu.classList.remove("show");
      };
      document.addEventListener("click", onDocClick);
      registerCleanup(() => document.removeEventListener("click", onDocClick));

      document.querySelectorAll(".dropdown-item[data-export]").forEach((item) => {
        const onItemClick = (e) => {
          e.stopPropagation();
          exportMenu.classList.remove("show");
          handleExport(item.getAttribute("data-export") || "csv");
        };
        item.addEventListener("click", onItemClick);
        registerCleanup(() => item.removeEventListener("click", onItemClick));
      });
    }

    // Pagination: Previous Button
    const prevBtn = document.getElementById("prevPageBtn");
    if (prevBtn) {
      const onPrev = () => {
        if (state.page > 1) {
          state.page--;
          loadData();
        }
      };
      prevBtn.addEventListener("click", onPrev);
      registerCleanup(() => prevBtn.removeEventListener("click", onPrev));
    }

    // Pagination: Next Button
    const nextBtn = document.getElementById("nextPageBtn");
    if (nextBtn) {
      const onNext = () => {
        if (state.page < state.totalPages) {
          state.page++;
          loadData();
        }
      };
      nextBtn.addEventListener("click", onNext);
      registerCleanup(() => nextBtn.removeEventListener("click", onNext));
    }

    // Pagination: Per Page Selector
    const perPageSelect = document.getElementById("perPageSelect");
    if (perPageSelect) {
      const onPerPage = (e) => {
        state.pageSize = parseInt(e.target.value, 10) || 25;
        state.page = 1;
        loadData();
      };
      perPageSelect.addEventListener("change", onPerPage);
      registerCleanup(() => perPageSelect.removeEventListener("change", onPerPage));
    }
  }

  async function init(params = {}) {
    console.log("[PageController] Initializing audit-log with params:", params);
    destroy();

    bindEvents();
    await loadCompanies();
    await loadSummaryMetrics();
    await loadData();
  }

  function destroy() {
    console.log("[PageController] Destroying audit-log");
    while (_activeCleanup.length > 0) {
      const cleanup = _activeCleanup.pop();
      try {
        cleanup();
      } catch (e) {
        console.warn(e);
      }
    }
  }

  window.PageControllers = window.PageControllers || {};
  window.PageControllers["audit-log"] = { init, destroy };

  if (typeof module !== "undefined" && module.exports) {
    module.exports = { init, destroy };
  }
})();
