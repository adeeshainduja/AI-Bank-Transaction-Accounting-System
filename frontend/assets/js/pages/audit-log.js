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

  // --- Original Page Logic Start ---
// Live Audit Events loaded from API
    let AUDIT_EVENTS = [];

    let currentFilters = {
      search: "",
      company: "all",
      actor: "all",
      category: "all",
      severity: "all",
      entityType: "all",
      source: "all",
      dateRange: "all",
      chip: "all"
    };

    let currentPage = 1;
    let perPage = 50;
    let expandedRowId = null;

    // Helper: format entity URL
    function getEntityUrl(entityType, rawId) {
      if (!rawId) return "#";
      const cleanId = String(rawId).replace(/[^0-9]/g, "");
      switch(entityType) {
        case "Statement Import": return cleanId ? `#/statement-imports/${cleanId}` : "#/statement-imports";
        case "Bank Transaction": return cleanId ? `#/transactions/${cleanId}` : "#/transactions";
        case "Review Item": return cleanId ? `#/review-queue/${cleanId}` : "#/review-queue";
        case "Classification Rule": return cleanId ? `#/classification-rules/${cleanId}` : "#/classification-rules";
        case "Contact": return cleanId ? `#/contacts-merchants/${cleanId}` : "#/contacts-merchants";
        case "Chart of Account": return cleanId ? `#/chart-of-accounts/${cleanId}` : "#/chart-of-accounts";
        case "Bank Account": return cleanId ? `#/bank-accounts?id=${cleanId}` : "#/bank-accounts";
        case "Company": return `#/companies`;
        case "User": return `#/users-roles`;
        default: return "#";
      }
    }

    // Helper: badge HTML
    function getSeverityBadge(sev) {
      const s = String(sev).toLowerCase();
      let cls = "badge-info";
      let icon = "info";
      if (s === "success") { cls = "badge-success"; icon = "check_circle"; }
      else if (s === "warning") { cls = "badge-warning"; icon = "warning"; }
      else if (s === "error") { cls = "badge-error"; icon = "error"; }
      else if (s === "security") { cls = "badge-security"; icon = "shield"; }
      return `<span class="badge ${cls}"><span class="material-symbols-outlined" style="font-size:12px;">${icon}</span>${sev}</span>`;
    }

    function getSourceBadge(source) {
      return `<span class="source-badge src-${source}">${source}</span>`;
    }

    // Filter Logic
    function getFilteredEvents() {
      return AUDIT_EVENTS.filter(item => {
        // Search query
        if (currentFilters.search) {
          const q = currentFilters.search.toLowerCase();
          const matchStr = `${item.event} ${item.actor} ${item.entity} ${item.entityId} ${item.description} ${item.company} ${item.origin}`.toLowerCase();
          if (!matchStr.includes(q)) return false;
        }

        // Company
        if (currentFilters.company !== "all" && item.company !== currentFilters.company) return false;

        // Actor
        if (currentFilters.actor !== "all" && item.actor !== currentFilters.actor) return false;

        // Category
        if (currentFilters.category !== "all" && item.category !== currentFilters.category) return false;

        // Severity
        if (currentFilters.severity !== "all" && item.severity !== currentFilters.severity) return false;

        // Entity Type
        if (currentFilters.entityType !== "all" && item.entityType !== currentFilters.entityType) return false;

        // Source
        if (currentFilters.source !== "all" && item.source !== currentFilters.source) return false;

        // Date range
        if (currentFilters.dateRange === "today") {
          if (!item.timeRaw.startsWith("2026-10-05")) return false;
        } else if (currentFilters.dateRange === "yesterday") {
          if (!item.timeRaw.startsWith("2026-10-04")) return false;
        }

        // Chip presets
        if (currentFilters.chip === "classification" && item.category !== "Classification") return false;
        if (currentFilters.chip === "user-confirmations" && !(item.source === "USER" && item.event.includes("CONFIRM"))) return false;
        if (currentFilters.chip === "rule-changes" && item.category !== "Rule") return false;
        if (currentFilters.chip === "import-events" && item.category !== "Import") return false;
        if (currentFilters.chip === "security" && item.severity !== "Security") return false;
        if (currentFilters.chip === "warnings" && item.severity !== "Warning") return false;
        if (currentFilters.chip === "errors" && item.severity !== "Error") return false;
        if (currentFilters.chip === "today" && !item.timeRaw.startsWith("2026-10-05")) return false;

        return true;
      });
    }

    // Render Table
    function updateMetricCounts() {
      document.getElementById("kpiToday").textContent = AUDIT_EVENTS.filter(e => e.timeRaw && e.timeRaw.slice(0, 10) === new Date().toISOString().slice(0, 10)).length;
      document.getElementById("kpiUser").textContent = AUDIT_EVENTS.filter(e => e.source === "USER").length;
      document.getElementById("kpiSystem").textContent = AUDIT_EVENTS.filter(e => e.source === "SYSTEM").length;
      document.getElementById("kpiClassification").textContent = AUDIT_EVENTS.filter(e => e.category === "Classification").length;
      document.getElementById("kpiSecurity").textContent = AUDIT_EVENTS.filter(e => e.severity === "Security").length;
      document.getElementById("kpiErrors").textContent = AUDIT_EVENTS.filter(e => e.severity === "Error" || e.severity === "Warning").length;
    }

    async function loadData() {
      try {
        const companyId = (typeof Auth !== "undefined" && Auth.getActiveCompanyId()) || null;
        if (!companyId) {
          AUDIT_EVENTS = [];
          renderTable();
          updateKPIs();
          return;
        }

        if (typeof apiGet === "function") {
          const res = await apiGet(`/audit-logs?company_id=${companyId}`);
          if (Array.isArray(res)) {
            AUDIT_EVENTS = res.map(a => ({
              id: a.id,
              timestamp: a.timestamp ? a.timestamp.replace('T', ' ').slice(0, 19) : "—",
              timeRaw: a.timestamp || "",
              severity: "Info",
              source: a.ai_or_user || "USER",
              event: a.action,
              actor: a.ai_or_user === "AI" ? "AI Engine" : "User",
              actorId: a.user_id ? String(a.user_id) : "system",
              entity: a.entity_type,
              entityId: `#${a.entity_id}`,
              entityRawId: a.entity_id,
              entityType: a.entity_type,
              description: `${a.action} on ${a.entity_type} #${a.entity_id}`,
              company: "Current Company",
              origin: "Web App",
              category: a.entity_type,
              oldValue: JSON.stringify(a.old_value || {}),
              newValue: JSON.stringify(a.new_value || {}),
              metadata: {}
            }));
          } else {
            AUDIT_EVENTS = [];
          }
        }
      } catch (e) {
        console.warn("Unable to load audit logs from API", e);
        AUDIT_EVENTS = [];
      }
        AUDIT_EVENTS = [];
      }
      updateMetricCounts();
      renderAuditTable();
    }

    function renderAuditTable() {
      const filtered = getFilteredEvents();
      const tbody = document.getElementById("auditTbody");
      const emptyState = document.getElementById("emptyState");
      const activeCountLabel = document.getElementById("activeCountLabel");
      const pageInfo = document.getElementById("pageInfo");

      activeCountLabel.textContent = `Showing ${filtered.length} of ${AUDIT_EVENTS.length} events`;

      if (filtered.length === 0) {
        tbody.innerHTML = "";
        emptyState.classList.add("show");
        pageInfo.textContent = "Showing 0 of 0 events";
        return;
      }

      emptyState.classList.remove("show");
      pageInfo.textContent = `Showing 1–${Math.min(filtered.length, perPage)} of ${AUDIT_EVENTS.length} audit events`;

      const rowsHtml = filtered.map(item => {
        const entityUrl = getEntityUrl(item.entityType, item.entityRawId);
        const isExpanded = expandedRowId === item.id;

        return `
          <tr data-id="${item.id}" class="${isExpanded ? 'expanded-parent' : ''}">
            <td style="font-family:monospace;font-size:10px;color:var(--muted);">${item.timestamp}</td>
            <td>${getSeverityBadge(item.severity)}</td>
            <td>${getSourceBadge(item.source)}</td>
            <td><strong class="code-text">${item.event}</strong></td>
            <td><strong>${item.actor}</strong></td>
            <td>${item.entity}</td>
            <td><a href="${entityUrl}" class="entity-link" onclick="event.stopPropagation();">${item.entityId}</a></td>
            <td style="max-width:320px;overflow:hidden;text-overflow:ellipsis;" title="${item.description}">${item.description}</td>
            <td>${item.company}</td>
            <td style="font-family:monospace;font-size:10px;color:var(--muted);">${item.origin}</td>
            <td style="text-align:right;">
              <a href="#/audit-log/${item.id}" class="btn btn-secondary" style="height:26px;padding:0 8px;font-size:10px;" onclick="event.stopPropagation();">
                <span class="material-symbols-outlined" style="font-size:13px;">visibility</span>View
              </a>
            </td>
          </tr>
          <tr class="expand-row ${isExpanded ? 'open' : ''}" id="expand-${item.id}">
            <td colspan="11">
              <div class="expand-content">
                <div class="expand-grid">
                  <div class="expand-box">
                    <div class="expand-box-title">Previous State (Before)</div>
                    <div style="font-family:monospace;font-size:10px;color:var(--red);">${item.oldValue}</div>
                  </div>
                  <div class="expand-box">
                    <div class="expand-box-title">New State (After)</div>
                    <div style="font-family:monospace;font-size:10px;color:var(--green);">${item.newValue}</div>
                  </div>
                  <div class="expand-box">
                    <div class="expand-box-title">Execution Metadata</div>
                    <div style="font-family:monospace;font-size:10px;color:var(--muted);">${JSON.stringify(item.metadata, null, 1)}</div>
                  </div>
                  <div class="expand-box">
                    <div class="expand-box-title">Related Record</div>
                    <div style="font-size:10px;display:flex;flex-direction:column;gap:4px;">
                      <div><strong>Entity:</strong> ${item.entity} (${item.entityId})</div>
                      <div><strong>Actor ID:</strong> ${item.actorId}</div>
                      <div><a href="${entityUrl}" class="entity-link"><span class="material-symbols-outlined" style="font-size:13px;">open_in_new</span>Open Business Entity</a></div>
                    </div>
                  </div>
                </div>
              </div>
            </td>
          </tr>
        `;
      }).join("");

      tbody.innerHTML = rowsHtml;

      // Attach row expansion listeners
      tbody.querySelectorAll("tr[data-id]").forEach(tr => {
        tr.addEventListener("click", () => {
          const id = parseInt(tr.getAttribute("data-id"));
          expandedRowId = expandedRowId === id ? null : id;
          renderAuditTable();
        });
      });
    }

    // Export Handler (Pure vanilla in-browser CSV download)
    function exportToCsv(type) {
      let eventsToExport = AUDIT_EVENTS;
      let filename = "audit_log_view.csv";

      if (type === "visible") {
        eventsToExport = getFilteredEvents();
        filename = "audit_log_filtered.csv";
      } else if (type === "security") {
        eventsToExport = AUDIT_EVENTS.filter(e => e.severity === "Security");
        filename = "audit_security_events.csv";
      } else if (type === "classification") {
        eventsToExport = AUDIT_EVENTS.filter(e => e.category === "Classification");
        filename = "audit_classification_changes.csv";
      } else if (type === "all") {
        eventsToExport = AUDIT_EVENTS;
        filename = "audit_full_trail.csv";
      }

      if (eventsToExport.length === 0) {
        showToast("No records match the selected export criteria", "warning");
        return;
      }

      const headers = ["Timestamp", "Severity", "Source", "Event", "Actor", "Actor ID", "Entity", "Entity ID", "Description", "Company", "Origin", "Old Value", "New Value"];
      const rows = eventsToExport.map(e => [
        `"${e.timestamp}"`,
        `"${e.severity}"`,
        `"${e.source}"`,
        `"${e.event}"`,
        `"${e.actor}"`,
        `"${e.actorId}"`,
        `"${e.entity}"`,
        `"${e.entityId}"`,
        `"${e.description.replace(/"/g, '""')}"`,
        `"${e.company}"`,
        `"${e.origin}"`,
        `"${e.oldValue.replace(/"/g, '""')}"`,
        `"${e.newValue.replace(/"/g, '""')}"`
      ]);

      const csvContent = "\uFEFF" + [headers.join(","), ...rows.map(r => r.join(","))].join("\r\n");
      const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8;" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);

      showToast(`Exported ${eventsToExport.length} audit records to CSV`, "check_circle");
    }

    // Toast UI
    function showToast(msg, icon = "check_circle") {
      const toast = document.getElementById("toast");
      const msgEl = document.getElementById("toastMsg");
      const iconEl = document.getElementById("toastIcon");
      msgEl.textContent = msg;
      iconEl.textContent = icon;
      toast.classList.add("show");
      setTimeout(() => { toast.classList.remove("show"); }, 3200);
    }

    // DOM Ready Setup
    document.addEventListener("DOMContentLoaded", () => {
      loadData();

      // Search input
      const searchInput = document.getElementById("searchInput");
      searchInput.addEventListener("input", (e) => {
        currentFilters.search = e.target.value.trim();
        renderAuditTable();
      });

      // Global search bar
      const globalSearch = document.getElementById("globalSearchInput") || document.getElementById("globalSearch");
      if (globalSearch) {
        globalSearch.addEventListener("input", (e) => {
          searchInput.value = e.target.value;
          currentFilters.search = e.target.value.trim();
          renderAuditTable();
        });
      }

      // Filter select dropdowns
      document.getElementById("companyFilter").addEventListener("change", (e) => {
        currentFilters.company = e.target.value;
        renderAuditTable();
      });
      document.getElementById("actorFilter").addEventListener("change", (e) => {
        currentFilters.actor = e.target.value;
        renderAuditTable();
      });
      document.getElementById("categoryFilter").addEventListener("change", (e) => {
        currentFilters.category = e.target.value;
        renderAuditTable();
      });
      document.getElementById("severityFilter").addEventListener("change", (e) => {
        currentFilters.severity = e.target.value;
        renderAuditTable();
      });
      document.getElementById("entityTypeFilter").addEventListener("change", (e) => {
        currentFilters.entityType = e.target.value;
        renderAuditTable();
      });
      document.getElementById("sourceFilter").addEventListener("change", (e) => {
        currentFilters.source = e.target.value;
        renderAuditTable();
      });
      document.getElementById("dateRangeFilter").addEventListener("change", (e) => {
        currentFilters.dateRange = e.target.value;
        renderAuditTable();
      });

      // Advanced filters toggle
      const advBtn = document.getElementById("advancedFiltersToggle");
      const advPanel = document.getElementById("advancedFilterRow");
      advBtn.addEventListener("click", () => {
        advPanel.classList.toggle("open");
        advBtn.classList.toggle("active");
      });

      // Reset filters button
      document.getElementById("resetFiltersBtn").addEventListener("click", () => {
        currentFilters = {
          search: "",
          company: "all",
          actor: "all",
          category: "all",
          severity: "all",
          entityType: "all",
          source: "all",
          dateRange: "all",
          chip: "all"
        };
        document.getElementById("searchInput").value = "";
        const gsInput = document.getElementById("globalSearchInput") || document.getElementById("globalSearch");
        if (gsInput) gsInput.value = "";
        document.getElementById("companyFilter").value = "all";
        document.getElementById("actorFilter").value = "all";
        document.getElementById("categoryFilter").value = "all";
        document.getElementById("severityFilter").value = "all";
        document.getElementById("entityTypeFilter").value = "all";
        document.getElementById("sourceFilter").value = "all";
        document.getElementById("dateRangeFilter").value = "all";

        document.querySelectorAll(".chip").forEach(c => c.classList.remove("active"));
        const allChip = document.querySelector('.chip[data-chip="all"]');
        if (allChip) allChip.classList.add("active");

        renderAuditTable();
        showToast("Filters reset to default view");
      });

      // Quick Chips
      document.querySelectorAll(".chip").forEach(chip => {
        chip.addEventListener("click", () => {
          document.querySelectorAll(".chip").forEach(c => c.classList.remove("active"));
          chip.classList.add("active");
          currentFilters.chip = chip.getAttribute("data-chip");
          renderAuditTable();
        });
      });

      // Summary Metric Cards Click Filters
      document.querySelectorAll(".kpi-card[data-metric-filter]").forEach(card => {
        card.addEventListener("click", () => {
          const filterKey = card.getAttribute("data-metric-filter");
          if (filterKey === "today") currentFilters.chip = "today";
          else if (filterKey === "user") { currentFilters.actor = "Sue"; document.getElementById("actorFilter").value = "Sue"; }
          else if (filterKey === "system") { currentFilters.source = "SYSTEM"; document.getElementById("sourceFilter").value = "SYSTEM"; }
          else if (filterKey === "classification") currentFilters.chip = "classification";
          else if (filterKey === "security") currentFilters.chip = "security";
          else if (filterKey === "errors") currentFilters.chip = "errors";

          document.querySelectorAll(".chip").forEach(c => {
            if (c.getAttribute("data-chip") === currentFilters.chip) c.classList.add("active");
            else c.classList.remove("active");
          });

          renderAuditTable();
          showToast(`Filtered by ${card.querySelector(".kpi-label span").textContent}`);
        });
      });

      // Export Menu
      const exportBtn = document.getElementById("exportAuditBtn");
      const exportMenu = document.getElementById("exportMenu");
      exportBtn.addEventListener("click", (e) => {
        e.stopPropagation();
        exportMenu.classList.toggle("show");
      });

      document.querySelectorAll(".dropdown-item[data-export]").forEach(item => {
        item.addEventListener("click", (e) => {
          e.stopPropagation();
          exportMenu.classList.remove("show");
          exportToCsv(item.getAttribute("data-export"));
        });
      });

      // Document click & Escape to close menus
      document.addEventListener("click", () => {
        exportMenu.classList.remove("show");
      });

      document.addEventListener("keydown", (e) => {
        if (e.key === "Escape") {
          exportMenu.classList.remove("show");
        }
        if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
          e.preventDefault();
          document.getElementById("searchInput").focus();
        }
      });

      // Mobile Menu Toggle
      const menuBtn = document.getElementById("menuBtn");
      if (menuBtn) {
        menuBtn.addEventListener("click", () => {
          document.body.classList.toggle("menu-open");
        });
      }

      // Pagination demo controls
      document.querySelectorAll(".page-btn[data-page]").forEach(btn => {
        btn.addEventListener("click", () => {
          document.querySelectorAll(".page-btn[data-page]").forEach(b => b.classList.remove("active"));
          btn.classList.add("active");
          currentPage = parseInt(btn.getAttribute("data-page"));
          showToast(`Page ${currentPage} loaded`);
        });
      });
      document.getElementById("perPageSelect").addEventListener("change", (e) => {
        perPage = parseInt(e.target.value);
        renderAuditTable();
      });
    });
  // --- Original Page Logic End ---

  async function init(params = {}) {
    console.log("[PageController] Initializing audit-log with params:", params);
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
    console.log("[PageController] Destroying audit-log");
    while (_activeCleanup.length > 0) {
      const cleanup = _activeCleanup.pop();
      try { cleanup(); } catch (e) { console.warn(e); }
    }
  }

  window.PageControllers = window.PageControllers || {};
  window.PageControllers["audit-log"] = { init, destroy };

  if (typeof module !== "undefined" && module.exports) {
    module.exports = { init, destroy };
  }
})();
