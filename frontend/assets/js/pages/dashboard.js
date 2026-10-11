/**
 * Page Controller for dashboard
 * Route: #dashboard
 */

(function () {
  "use strict";

  let _activeCleanup = [];

  function registerCleanup(fn) {
    if (typeof fn === "function") _activeCleanup.push(fn);
  }

  // Dashboard Period State
  let _currentLoadedCompanyId = null;
  let _availablePeriods = [];
  let _defaultPeriod = null;
  let _selectedPeriodKey = null;
  let _periodSource = "AUTO"; // "AUTO" or "USER"
  let _currentRouteParams = {};

  // --- Original Page Logic Start ---
/**
 * Dashboard specific controller & live data loader.
 * Connects directly to the FastAPI /api/v1/dashboard/summary endpoint.
 */




/**
 * Mobile sidebar drawer toggle and backdrop/outside click handling.
 */
function initMobileSidebar() {
  const sidebar = document.getElementById("sidebar");
  const menuBtn = document.getElementById("menuBtn");

  if (!sidebar || !menuBtn) return;

  menuBtn.addEventListener("click", (e) => {
    e.stopPropagation();
    sidebar.classList.toggle("open");
  });

  document.addEventListener("click", (e) => {
    if (
      sidebar.classList.contains("open") &&
      !sidebar.contains(e.target) &&
      !menuBtn.contains(e.target)
    ) {
      sidebar.classList.remove("open");
    }
  });

  window.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && sidebar.classList.contains("open")) {
      sidebar.classList.remove("open");
    }
  });
}

/**
 * Initialize period selector and action controls at the top of the dashboard.
 */
function initDashboardControls() {
  const periodSelect = document.getElementById("dashboard-period-select");
  const retryBtn = document.getElementById("dashboard-retry-btn");

  if (periodSelect) {
    periodSelect.addEventListener("change", (e) => {
      _periodSource = "USER";
      loadDashboard(e.target.value);
    });
  }
  if (retryBtn) {
    retryBtn.addEventListener("click", () => loadDashboard());
  }

  initTransactionFilters();
}

/**
 * Resolve start_date and end_date based on selected period key.
 * Supports:
 * - "YYYY-MM" (e.g. "2026-09", "2026-10")
 * - "quick:this_month"
 * - "quick:last_month"
 * - "quick:this_quarter"
 * - "quick:this_year"
 */
function resolvePeriodDates(periodKey) {
  const now = new Date();
  const currentYear = now.getFullYear();
  const currentMonth = now.getMonth() + 1;

  if (periodKey === "quick:this_month") {
    const yStr = String(currentYear);
    const mStr = String(currentMonth).padStart(2, "0");
    const lastDay = new Date(currentYear, currentMonth, 0).getDate();
    return {
      startDate: `${yStr}-${mStr}-01`,
      endDate: `${yStr}-${mStr}-${String(lastDay).padStart(2, "0")}`,
      label: new Date(currentYear, currentMonth - 1, 1).toLocaleString("en-US", { month: "long", year: "numeric" }),
      monthKey: `${yStr}-${mStr}`,
      isMonthly: true,
      year: currentYear,
      month: currentMonth,
    };
  }

  if (periodKey === "quick:last_month") {
    let lastM = currentMonth - 1;
    let lastY = currentYear;
    if (lastM <= 0) {
      lastM = 12;
      lastY -= 1;
    }
    const yStr = String(lastY);
    const mStr = String(lastM).padStart(2, "0");
    const lastDay = new Date(lastY, lastM, 0).getDate();
    return {
      startDate: `${yStr}-${mStr}-01`,
      endDate: `${yStr}-${mStr}-${String(lastDay).padStart(2, "0")}`,
      label: new Date(lastY, lastM - 1, 1).toLocaleString("en-US", { month: "long", year: "numeric" }),
      monthKey: `${yStr}-${mStr}`,
      isMonthly: true,
      year: lastY,
      month: lastM,
    };
  }

  if (periodKey === "quick:this_quarter") {
    const q = Math.floor((currentMonth - 1) / 3);
    const startM = q * 3 + 1;
    const endM = startM + 2;
    const yStr = String(currentYear);
    const lastDay = new Date(currentYear, endM, 0).getDate();
    return {
      startDate: `${yStr}-${String(startM).padStart(2, "0")}-01`,
      endDate: `${yStr}-${String(endM).padStart(2, "0")}-${String(lastDay).padStart(2, "0")}`,
      label: `Q${q + 1} ${currentYear}`,
      monthKey: null,
      isMonthly: false,
      year: currentYear,
      month: null,
    };
  }

  if (periodKey === "quick:this_year") {
    const yStr = String(currentYear);
    return {
      startDate: `${yStr}-01-01`,
      endDate: `${yStr}-12-31`,
      label: `FY ${currentYear}`,
      monthKey: null,
      isMonthly: false,
      year: currentYear,
      month: null,
    };
  }

  // Monthly: "YYYY-MM"
  if (periodKey && periodKey.includes("-")) {
    const [yStr, mStr] = periodKey.split("-");
    const year = parseInt(yStr, 10);
    const month = parseInt(mStr, 10);
    const lastDay = new Date(year, month, 0).getDate();
    const d = new Date(year, month - 1, 1);
    const label = d.toLocaleString("en-US", { month: "long", year: "numeric" });
    return {
      startDate: `${yStr}-${mStr.padStart(2, "0")}-01`,
      endDate: `${yStr}-${mStr.padStart(2, "0")}-${String(lastDay).padStart(2, "0")}`,
      label: label,
      monthKey: `${yStr}-${mStr.padStart(2, "0")}`,
      isMonthly: true,
      year: year,
      month: month,
    };
  }

  // Fallback to current month
  const yStr = String(currentYear);
  const mStr = String(currentMonth).padStart(2, "0");
  const lastDay = new Date(currentYear, currentMonth, 0).getDate();
  return {
    startDate: `${yStr}-${mStr}-01`,
    endDate: `${yStr}-${mStr}-${String(lastDay).padStart(2, "0")}`,
    label: new Date(currentYear, currentMonth - 1, 1).toLocaleString("en-US", { month: "long", year: "numeric" }),
    monthKey: `${yStr}-${mStr}`,
    isMonthly: true,
    year: currentYear,
    month: currentMonth,
  };
}

/**
 * Dynamically fetch available reporting periods for the active company and populate select.
 */
async function loadAvailablePeriods(companyId, preferredYear = null, preferredMonth = null) {
  const periodSelect = document.getElementById("dashboard-period-select");
  const periodBadge = document.getElementById("dashboard-period-badge");

  if (!periodSelect) return null;

  try {
    periodSelect.disabled = true;
    const data = await apiGet(`/dashboard/periods?company_id=${companyId}`);
    _availablePeriods = data.periods || [];
    _defaultPeriod = data.default_period || null;

    periodSelect.innerHTML = "";

    // Quick periods
    const quickGroup = document.createElement("optgroup");
    quickGroup.label = "Quick Periods";
    const quickOpts = [
      { value: "quick:this_month", text: "This Month" },
      { value: "quick:last_month", text: "Last Month" },
      { value: "quick:this_quarter", text: "This Quarter" },
      { value: "quick:this_year", text: "This Year" },
    ];
    quickOpts.forEach(o => {
      const opt = document.createElement("option");
      opt.value = o.value;
      opt.textContent = o.text;
      quickGroup.appendChild(opt);
    });
    periodSelect.appendChild(quickGroup);

    // Monthly accounting periods
    const monthlyGroup = document.createElement("optgroup");
    monthlyGroup.label = "Monthly Accounting Periods";

    _availablePeriods.forEach(p => {
      const opt = document.createElement("option");
      opt.value = p.period_key;
      const countSuffix = p.transaction_count > 0 ? ` (${p.transaction_count} tx)` : "";
      opt.textContent = `${p.label}${countSuffix}`;
      monthlyGroup.appendChild(opt);
    });
    periodSelect.appendChild(monthlyGroup);

    // Determine initial chosen period key
    let chosenKey = null;

    if (preferredYear && preferredMonth) {
      const prefKey = `${preferredYear}-${String(preferredMonth).padStart(2, "0")}`;
      const periodObj = _availablePeriods.find(p => p.period_key === prefKey);

      const now = new Date();
      const currentCalKey = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;

      // A period from URL is treated as deliberate USER choice ONLY IF:
      // 1) The user explicitly selected it via dropdown (_periodSource === "USER"), OR
      // 2) It actually contains transactions (periodObj && periodObj.transaction_count > 0), OR
      // 3) It is NOT the current calendar month that was auto-injected by previous frontend sessions
      const isStaleAutoCurrentMonth = (_periodSource !== "USER") && (prefKey === currentCalKey) && (!periodObj || periodObj.transaction_count === 0);

      if (!isStaleAutoCurrentMonth && (_periodSource === "USER" || (periodObj && periodObj.transaction_count > 0) || prefKey !== currentCalKey)) {
        if (!periodObj) {
          const d = new Date(preferredYear, preferredMonth - 1, 1);
          const label = d.toLocaleString("en-US", { month: "long", year: "numeric" });
          const customOpt = document.createElement("option");
          customOpt.value = prefKey;
          customOpt.textContent = label;
          monthlyGroup.appendChild(customOpt);
        }
        chosenKey = prefKey;
        _periodSource = "USER";
      } else if (_defaultPeriod && _defaultPeriod.period_key) {
        chosenKey = _defaultPeriod.period_key;
        _periodSource = "AUTO";
      } else {
        chosenKey = currentCalKey;
        _periodSource = "AUTO";
      }
    } else if (_defaultPeriod && _defaultPeriod.period_key) {
      chosenKey = _defaultPeriod.period_key;
      _periodSource = "AUTO";
    } else {
      const now = new Date();
      chosenKey = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
      _periodSource = "AUTO";
    }

    periodSelect.value = chosenKey;
    _selectedPeriodKey = chosenKey;

    if (periodBadge) {
      if (_periodSource === "AUTO" && _defaultPeriod && _defaultPeriod.is_fallback && _defaultPeriod.period_key === chosenKey) {
        periodBadge.style.display = "inline-flex";
        periodBadge.textContent = "Latest Available Period";
        periodBadge.title = "Current calendar month has no transactions, so latest accounting period is shown.";
      } else {
        periodBadge.style.display = "none";
      }
    }

    return chosenKey;
  } catch (err) {
    console.error("[Dashboard] Error loading available periods:", err);
    throw err;
  } finally {
    periodSelect.disabled = false;
  }
}

function renderZeroCompanyState() {
  const container = document.querySelector(".main");
  if (!container) return;
  container.innerHTML = `
    <div style="background:#fff;border:1px solid var(--border);border-radius:12px;padding:48px 24px;text-align:center;max-width:680px;margin:40px auto;box-shadow:var(--shadow);">
      <div style="width:56px;height:56px;border-radius:28px;background:#eff6ff;color:var(--blue);display:inline-flex;align-items:center;justify-content:center;margin-bottom:16px;">
        <span class="material-symbols-outlined" style="font-size:28px;">business</span>
      </div>
      <h2 style="font-size:20px;font-weight:700;margin:0 0 8px;color:var(--text);">No company has been created yet.</h2>
      <p style="font-size:13px;color:var(--muted);margin:0 0 24px;line-height:1.5;">
        Create your first company to begin using the accounting system.
      </p>
      <a href="#/companies" class="btn primary" style="min-height:38px;padding:8px 18px;display:inline-flex;align-items:center;gap:8px;font-size:13px;font-weight:600;border-radius:8px;">
        <span class="material-symbols-outlined" style="font-size:18px;">add_business</span>Create Company
      </a>
    </div>
  `;
}

function renderCompanySelectionState(companies) {
  const container = document.querySelector(".main");
  if (!container) return;

  const escapeHtml = (str) => {
    if (!str) return "";
    return String(str).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  };

  const optionsHtml = companies.map(c => `<option value="${c.id}">${escapeHtml(c.name)}</option>`).join("");

  container.innerHTML = `
    <div style="background:#fff;border:1px solid var(--border);border-radius:12px;padding:48px 24px;text-align:center;max-width:540px;margin:40px auto;box-shadow:var(--shadow);">
      <div style="width:56px;height:56px;border-radius:28px;background:#eff6ff;color:var(--blue);display:inline-flex;align-items:center;justify-content:center;margin-bottom:16px;">
        <span class="material-symbols-outlined" style="font-size:28px;">domain</span>
      </div>
      <h2 style="font-size:20px;font-weight:700;margin:0 0 8px;color:var(--text);">No company selected</h2>
      <p style="font-size:13px;color:var(--muted);margin:0 0 24px;line-height:1.5;">
        Select a company workspace to view its accounting dashboard.
      </p>
      <div style="display:flex;flex-direction:column;gap:12px;max-width:360px;margin:0 auto;">
        <div style="position:relative;text-align:left;">
          <select id="dashboard-company-select" style="width:100%;min-height:38px;padding:8px 34px 8px 12px;font-size:13px;font-weight:600;border:1px solid var(--border);border-radius:8px;background:var(--surface);color:var(--text);outline:none;appearance:none;cursor:pointer;">
            <option value="" disabled selected>-- Select a company --</option>
            ${optionsHtml}
          </select>
          <span class="material-symbols-outlined" style="position:absolute;right:10px;top:10px;color:#98a2b3;pointer-events:none;font-size:18px;">expand_more</span>
        </div>
        <div style="display:flex;gap:8px;justify-content:center;">
          <button id="dashboard-confirm-company-btn" class="btn primary" style="flex:1;min-height:38px;padding:8px 18px;display:inline-flex;align-items:center;justify-content:center;gap:8px;font-size:13px;font-weight:600;border-radius:8px;" disabled>
            <span class="material-symbols-outlined" style="font-size:18px;">login</span>Enter Workspace
          </button>
          <a href="#/companies" class="btn secondary" style="min-height:38px;padding:8px 16px;display:inline-flex;align-items:center;justify-content:center;font-size:13px;font-weight:600;border-radius:8px;text-decoration:none;">
            Go to Companies
          </a>
        </div>
      </div>
    </div>
  `;

  const select = document.getElementById("dashboard-company-select");
  const btn = document.getElementById("dashboard-confirm-company-btn");
  if (select && btn) {
    select.addEventListener("change", () => {
      btn.disabled = !select.value;
    });
    btn.addEventListener("click", async () => {
      const selectedId = parseInt(select.value, 10);
      const chosen = companies.find(c => c.id === selectedId);
      if (chosen) {
        btn.disabled = true;
        btn.innerHTML = '<span class="material-symbols-outlined" style="font-size:18px;animation:spin 1s linear infinite;">progress_activity</span>Loading...';
        if (typeof Auth !== "undefined" && typeof Auth.setActiveCompany === "function") {
          await Auth.setActiveCompany(chosen);
        }
        await reloadDashboardView();
      }
    });
  }
}

function renderCompanyErrorState(message) {
  const container = document.querySelector(".main");
  if (!container) return;

  const escapeHtml = (str) => {
    if (!str) return "";
    return String(str).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  };

  container.innerHTML = `
    <div style="background:#fff;border:1px solid var(--border);border-radius:12px;padding:48px 24px;text-align:center;max-width:540px;margin:40px auto;box-shadow:var(--shadow);">
      <div style="width:56px;height:56px;border-radius:28px;background:#fef2f2;color:#b42318;display:inline-flex;align-items:center;justify-content:center;margin-bottom:16px;">
        <span class="material-symbols-outlined" style="font-size:28px;">error</span>
      </div>
      <h2 style="font-size:20px;font-weight:700;margin:0 0 8px;color:var(--text);">Unable to load company information</h2>
      <p style="font-size:13px;color:var(--muted);margin:0 0 24px;line-height:1.5;">
        ${escapeHtml(message || "A network or server error occurred while retrieving companies.")}
      </p>
      <button class="btn secondary" id="dashboard-retry-company-btn" style="min-height:38px;padding:8px 18px;display:inline-flex;align-items:center;gap:8px;font-size:13px;font-weight:600;border-radius:8px;">
        <span class="material-symbols-outlined" style="font-size:18px;">refresh</span>Try Again
      </button>
    </div>
  `;
  const retryBtn = document.getElementById("dashboard-retry-company-btn");
  if (retryBtn) {
    retryBtn.addEventListener("click", () => loadDashboard());
  }
}

async function reloadDashboardView() {
  const container = document.getElementById("pageContent");
  if (container) {
    try {
      const res = await fetch("views/dashboard.html", { cache: "no-cache" });
      if (res.ok) {
        container.innerHTML = await res.text();
        initDashboardControls();
        await loadDashboard();
        return;
      }
    } catch (_) {}
  }
  await loadDashboard();
}

/**
 * Main dashboard loader: fetches real aggregated data from FastAPI and renders all UI tiers.
 */
async function loadDashboard(overridePeriodKey = null) {
  const errorBanner = document.getElementById("dashboard-error-banner");
  if (errorBanner) errorBanner.style.display = "none";

  let companyId = (typeof AppContext !== "undefined" && AppContext.currentCompanyId !== undefined && AppContext.currentCompanyId !== null)
    ? AppContext.currentCompanyId
    : ((typeof Auth !== "undefined" && typeof Auth.getActiveCompanyId === "function" && Auth.getActiveCompanyId()) || null);

  if (!companyId) {
    if (typeof Auth !== "undefined" && typeof Auth.resolveCompanyContext === "function") {
      const result = await Auth.resolveCompanyContext();
      if (result.status === "RESOLVED") {
        companyId = result.companyId;
      } else if (result.status === "MULTIPLE_COMPANIES") {
        renderCompanySelectionState(result.companies);
        return;
      } else if (result.status === "NO_COMPANIES") {
        renderZeroCompanyState();
        return;
      } else {
        renderCompanyErrorState(result.message || "Unable to load company information.");
        return;
      }
    } else {
      renderZeroCompanyState();
      return;
    }
  }

  const periodSelect = document.getElementById("dashboard-period-select");
  const periodBadge = document.getElementById("dashboard-period-badge");
  const periodSublabel = document.getElementById("dashboard-period-sublabel");
  const emptyPeriodBanner = document.getElementById("dashboard-empty-period-banner");
  const emptyPeriodText = document.getElementById("dashboard-empty-period-text");

  // If company changed, reload available periods
  if (_currentLoadedCompanyId !== companyId || !_availablePeriods || _availablePeriods.length === 0) {
    _currentLoadedCompanyId = companyId;
    const preferredYear = _currentRouteParams?.year ? parseInt(_currentRouteParams.year, 10) : null;
    const preferredMonth = _currentRouteParams?.month ? parseInt(_currentRouteParams.month, 10) : null;
    const initKey = await loadAvailablePeriods(companyId, preferredYear, preferredMonth);
    if (!overridePeriodKey) {
      overridePeriodKey = initKey;
    }
  }

  const activeKey = overridePeriodKey || (periodSelect ? periodSelect.value : _selectedPeriodKey) || "quick:this_month";
  _selectedPeriodKey = activeKey;
  if (periodSelect && periodSelect.value !== activeKey) {
    periodSelect.value = activeKey;
  }

  const periodDates = resolvePeriodDates(activeKey);
  const { startDate, endDate, label, monthKey, isMonthly, year, month } = periodDates;

  // Update period sublabel
  if (periodSublabel) {
    periodSublabel.textContent = label;
  }

  // Update period badge
  if (periodBadge) {
    if (_periodSource === "AUTO" && _defaultPeriod && _defaultPeriod.is_fallback && _defaultPeriod.period_key === monthKey) {
      periodBadge.style.display = "inline-flex";
    } else {
      periodBadge.style.display = "none";
    }
  }

  // URL state synchronization (without full reload)
  if (isMonthly && year && month) {
    const currentHash = window.location.hash;
    const targetHash = `#/dashboard?year=${year}&month=${month}`;
    if (currentHash !== targetHash && !currentHash.includes(`year=${year}&month=${month}`)) {
      history.replaceState(null, "", targetHash);
    }
  }

  if (periodSelect) periodSelect.disabled = true;

  const params = new URLSearchParams({
    company_id: String(companyId),
    start_date: startDate,
    end_date: endDate,
  });

  try {
    const data = await apiGet(`/dashboard/summary?${params.toString()}`);

    // Handle Empty Period State
    if (emptyPeriodBanner) {
      if (data.overview && data.overview.total_transactions === 0) {
        emptyPeriodBanner.style.display = "flex";
        if (emptyPeriodText) {
          emptyPeriodText.textContent = `No transactions found for ${label}. Displaying zero-balance metrics.`;
        }
      } else {
        emptyPeriodBanner.style.display = "none";
      }
    }

    renderCompanyInfo(data.company);
    renderOverview(data.overview);
    renderClassification(data.classification);
    renderCategories(data.categories, data.overview.money_out);
    renderCashFlow(data.cash_flow, monthKey);
    renderReviewItems(data.review_items);
    renderBankAccounts(data.bank_accounts, null);
    renderImports(data.recent_imports);
    renderTransactions(data.recent_transactions);
  } catch (error) {
    console.error("[Dashboard] Load error:", error);
    if (error && error.status === 404) {
      if (typeof localStorage !== "undefined") {
        localStorage.removeItem("ai_accounting_company_id");
      }
      if (typeof AppContext !== "undefined") {
        AppContext.currentCompanyId = null;
        AppContext.currentCompany = null;
      }
      if (typeof Auth !== "undefined" && typeof Auth.resolveCompanyContext === "function") {
        const recheck = await Auth.resolveCompanyContext();
        if (recheck.status === "RESOLVED") {
          return loadDashboard();
        } else if (recheck.status === "MULTIPLE_COMPANIES") {
          renderCompanySelectionState(recheck.companies);
          return;
        } else if (recheck.status === "NO_COMPANIES") {
          renderZeroCompanyState();
          return;
        } else {
          renderCompanyErrorState(recheck.message || "Unable to load company information.");
          return;
        }
      }
      renderZeroCompanyState();
      return;
    }
    if (errorBanner) {
      const bannerText = errorBanner.querySelector("span:not(.material-symbols-outlined)");
      if (bannerText) {
        if (error.status === 403) {
          bannerText.textContent = "Access denied: You do not have permission to view this company's dashboard.";
        } else if (error.status === 0) {
          bannerText.textContent = "Unable to connect to backend. Please verify your connection.";
        } else {
          bannerText.textContent = error.message || "Failed to load dashboard data.";
        }
      }
      errorBanner.style.display = "flex";
    }
  } finally {
    if (periodSelect) periodSelect.disabled = false;
  }
}

/**
 * Format currency strings nicely with standard comma separation (e.g. LKR 3,420,000.00).
 */
function formatMoney(amount, currency = "LKR") {
  const num = typeof amount === "number" ? amount : parseFloat(amount || 0);
  if (isNaN(num)) return `${currency} 0.00`;
  const formatted = new Intl.NumberFormat("en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(num);
  return `${currency} ${formatted}`;
}

/**
 * Format user-friendly status badge label.
 */
function formatStatusLabel(status) {
  if (!status) return "";
  return status
    .toLowerCase()
    .split("_")
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(" ");
}

/**
 * Render Company Title/Subtitle
 */
function renderCompanyInfo(company) {
  const subtitle = document.getElementById("dashboard-company-subtitle");
  if (subtitle && company && company.name) {
    subtitle.textContent = `${company.name} — Overview of bank transactions & accounting`;
  }
}

/**
 * Render Overview Metrics Cards
 */
function renderOverview(overview) {
  if (!overview) return;

  const totalEl = document.getElementById("dashboard-total-transactions");
  const inEl = document.getElementById("dashboard-money-in");
  const outEl = document.getElementById("dashboard-money-out");
  const reviewEl = document.getElementById("dashboard-needs-review");
  const reviewCountEl = document.getElementById("dashboard-review-count");
  const periodCountEl = document.getElementById("dashboard-review-period-count");
  const globalCountEl = document.getElementById("dashboard-review-global-count");
  const reviewBadgeStatus = document.getElementById("dashboard-review-badge-status");
  const reviewBtnText = document.getElementById("dashboard-review-btn-text");

  if (totalEl) totalEl.textContent = new Intl.NumberFormat().format(overview.total_transactions);
  if (inEl) inEl.textContent = formatMoney(overview.money_in);
  if (outEl) outEl.textContent = formatMoney(overview.money_out);

  const periodReviewCount = overview.needs_review || 0;
  const globalReviewCount = (overview.total_unresolved_reviews !== undefined && overview.total_unresolved_reviews !== null)
    ? overview.total_unresolved_reviews
    : periodReviewCount;

  if (reviewEl) reviewEl.textContent = new Intl.NumberFormat().format(periodReviewCount);
  if (reviewCountEl) reviewCountEl.textContent = new Intl.NumberFormat().format(periodReviewCount);
  if (periodCountEl) periodCountEl.textContent = new Intl.NumberFormat().format(periodReviewCount);
  if (globalCountEl) globalCountEl.textContent = `${new Intl.NumberFormat().format(globalReviewCount)} total unresolved`;

  if (reviewBadgeStatus) {
    if (periodReviewCount > 0) {
      reviewBadgeStatus.textContent = "Action Required";
      reviewBadgeStatus.className = "badge warning";
      reviewBadgeStatus.style.display = "inline-flex";
    } else if (globalReviewCount > 0) {
      reviewBadgeStatus.textContent = "Period Clear";
      reviewBadgeStatus.className = "badge info";
      reviewBadgeStatus.style.display = "inline-flex";
    } else {
      reviewBadgeStatus.textContent = "All Clear";
      reviewBadgeStatus.className = "badge success";
      reviewBadgeStatus.style.display = "inline-flex";
    }
  }

  // NOTE: We intentionally do NOT overwrite #dashboard-review-badge here.
  // The sidebar Review Queue badge is global and managed by app-shell.js (/reviews/summary).

  if (reviewBtnText) {
    reviewBtnText.textContent = periodReviewCount > 0 ? `Review ${periodReviewCount} Transactions` : "Open Review Queue";
  }

  // Net Cash Flow update
  const netEl = document.getElementById("dashboard-net-cash-flow");
  if (netEl) {
    const net = parseFloat(overview.money_in || 0) - parseFloat(overview.money_out || 0);
    const sign = net >= 0 ? "+" : "-";
    netEl.textContent = `${sign}${formatMoney(Math.abs(net))}`;
    netEl.className = net >= 0 ? "green" : "amber";
  }
}

/**
 * Render AI Engine and Confidence Section
 */
function renderClassification(cls) {
  if (!cls) return;

  const autoEl = document.getElementById("dashboard-auto-classified");
  const userEl = document.getElementById("dashboard-user-confirmed");
  const needsEl = document.getElementById("dashboard-unresolved-count");
  const rateEl = document.getElementById("dashboard-classification-rate");
  const highEl = document.getElementById("dashboard-high-confidence");
  const medEl = document.getElementById("dashboard-medium-confidence");
  const lowEl = document.getElementById("dashboard-low-confidence");
  const barEl = document.getElementById("dashboard-coverage-bar");

  if (autoEl) autoEl.textContent = cls.auto_classified;
  if (userEl) userEl.textContent = cls.user_confirmed;
  if (needsEl) needsEl.textContent = cls.needs_review;
  if (rateEl) rateEl.textContent = `${cls.classification_rate.toFixed(1)}%`;
  if (highEl) highEl.textContent = cls.high_confidence;
  if (medEl) medEl.textContent = cls.medium_confidence;
  if (lowEl) lowEl.textContent = cls.low_confidence;

  if (barEl) {
    const total = cls.high_confidence + cls.medium_confidence + cls.low_confidence;
    if (total > 0) {
      const highPct = ((cls.high_confidence / total) * 100).toFixed(1);
      const medPct = ((cls.medium_confidence / total) * 100).toFixed(1);
      const lowPct = ((cls.low_confidence / total) * 100).toFixed(1);
      barEl.innerHTML = `
        <span style="width:${highPct}%;background:var(--green)"></span>
        <span style="width:${medPct}%;background:var(--blue)"></span>
        <span style="width:${lowPct}%;background:#98a2b3"></span>
      `;
    } else {
      barEl.innerHTML = `<span style="width:100%;background:#e5e7eb"></span>`;
    }
  }
}

/**
 * Render Category Breakdown
 */
function renderCategories(categories, totalMoneyOut) {
  const container = document.getElementById("dashboard-category-breakdown");
  if (!container) return;

  if (!categories || categories.length === 0) {
    container.innerHTML = `<div class="empty-state">No classified outgoing transactions for this period.</div>`;
    return;
  }

  container.innerHTML = categories
    .map((cat, idx) => {
      const pct = Math.min(Math.max(cat.percentage, 0), 100);
      const opacity = idx === 0 ? "1" : (1 - idx * 0.1).toFixed(2);
      return `
        <div>
          <div class="bar-head">
            <span>${cat.name}</span>
            <strong>${formatMoney(cat.amount)} <span class="muted">(${pct.toFixed(1)}%)</span></strong>
          </div>
          <div class="bar-track">
            <div class="bar-fill" style="width:${pct}%;opacity:${opacity}"></div>
          </div>
        </div>
      `;
    })
    .join("");
}

/**
 * Render Cash Flow SVG Chart
 */
function renderCashFlow(cashFlow, activeMonthKey = null) {
  const svg = document.getElementById("dashboard-cash-flow-svg");
  if (!svg) return;

  if (!cashFlow || cashFlow.length === 0) {
    svg.innerHTML = `<text x="310" y="115" text-anchor="middle" fill="#98a2b3" font-size="12">No cash flow movement recorded</text>`;
    return;
  }

  // Calculate highest monthly money value to scale heights
  let maxVal = 0;
  cashFlow.forEach((item) => {
    const valIn = parseFloat(item.money_in || 0);
    const valOut = parseFloat(item.money_out || 0);
    if (valIn > maxVal) maxVal = valIn;
    if (valOut > maxVal) maxVal = valOut;
  });

  const chartCeiling = maxVal > 0 ? maxVal * 1.15 : 1000000;
  const zeroY = 184;
  const usableHeight = 150; // pixels from y=34 to y=184

  // Month names formatter from "YYYY-MM"
  const monthNames = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

  let gridLines = `
    <line x1="50" y1="25" x2="600" y2="25" stroke="#e4e7ec" stroke-dasharray="4 4"/>
    <line x1="50" y1="78" x2="600" y2="78" stroke="#e4e7ec" stroke-dasharray="4 4"/>
    <line x1="50" y1="131" x2="600" y2="131" stroke="#e4e7ec" stroke-dasharray="4 4"/>
    <line x1="50" y1="184" x2="600" y2="184" stroke="#d0d5dd"/>
    <text x="40" y="29" text-anchor="end" fill="#98a2b3" font-size="10">${(chartCeiling / 1000000).toFixed(1)}M</text>
    <text x="40" y="82" text-anchor="end" fill="#98a2b3" font-size="10">${((chartCeiling * 0.66) / 1000000).toFixed(1)}M</text>
    <text x="40" y="135" text-anchor="end" fill="#98a2b3" font-size="10">${((chartCeiling * 0.33) / 1000000).toFixed(1)}M</text>
    <text x="40" y="188" text-anchor="end" fill="#98a2b3" font-size="10">0</text>
  `;

  let barsSvg = "";
  const barWidth = 22;
  const pairGap = 4;
  const startX = 76;
  const stepX = 88;

  cashFlow.forEach((cf, idx) => {
    const xBase = startX + idx * stepX;
    const valIn = parseFloat(cf.money_in || 0);
    const valOut = parseFloat(cf.money_out || 0);

    const hIn = chartCeiling > 0 ? (valIn / chartCeiling) * usableHeight : 0;
    const hOut = chartCeiling > 0 ? (valOut / chartCeiling) * usableHeight : 0;

    const yIn = zeroY - hIn;
    const yOut = zeroY - hOut;

    const [yr, mo] = cf.period.split("-");
    const label = monthNames[parseInt(mo, 10) - 1] || cf.period;
    const isSelected = activeMonthKey ? cf.period === activeMonthKey : idx === cashFlow.length - 1;

    const fillIn = isSelected ? "#0f9f6e" : "#86efac";
    const fillOut = isSelected ? "#111827" : "#94a3b8";

    barsSvg += `
      ${isSelected ? `<rect x="${xBase - 5}" y="20" width="${barWidth * 2 + pairGap + 10}" height="${usableHeight + 14}" rx="6" fill="#f1f5f9" opacity="0.8"/>` : ""}
      <rect x="${xBase}" y="${yIn}" width="${barWidth}" height="${hIn}" rx="3" fill="${fillIn}">
        <title>${cf.period} Money In: ${formatMoney(valIn)}</title>
      </rect>
      <rect x="${xBase + barWidth + pairGap}" y="${yOut}" width="${barWidth}" height="${hOut}" rx="3" fill="${fillOut}">
        <title>${cf.period} Money Out: ${formatMoney(valOut)}</title>
      </rect>
      <text x="${xBase + barWidth + 2}" y="207" text-anchor="middle" fill="${isSelected ? '#111827' : '#667085'}" font-size="10" ${isSelected ? 'font-weight="700"' : ''}>${label}</text>
    `;
  });

  svg.innerHTML = gridLines + barsSvg;
}

/**
 * Render Unresolved Review Items
 */
function renderReviewItems(items) {
  const container = document.getElementById("dashboard-review-items");
  if (!container) return;

  if (!items || items.length === 0) {
    container.innerHTML = `<div class="empty-state">No transactions currently need review for this period. Excellent work!</div>`;
    return;
  }

  container.innerHTML = items
    .map((item) => {
      const isIncoming = item.direction === "IN";
      const sign = isIncoming ? "+" : "-";
      const amountClass = isIncoming ? "amount in" : "amount";
      const confBadge = item.confidence != null ? `${item.confidence.toFixed(0)}% confidence` : "Unrated";
      const tag = item.suggested_classification || "Action Required";

      return `
        <div class="queue-item">
          <div class="queue-main">
            <div class="queue-meta">
              <span class="queue-ref">${item.description}</span>
              <span>•</span>
              <span>${item.date}</span>
              <span class="badge warning">${tag}</span>
              <span>${confBadge}</span>
            </div>
            <div class="queue-reason">${item.reason || "Requires human review & confirmation."}</div>
          </div>
          <div class="queue-action">
            <div class="${amountClass}">${sign}${formatMoney(item.amount)}</div>
            <a class="btn primary" href="#/review-queue?transaction_id=${item.transaction_id}">Review</a>
          </div>
        </div>
      `;
    })
    .join("");
}

/**
 * Render Bank Accounts List & Populate Top Bank Selector
 */
function renderBankAccounts(accounts, selectedBankId) {
  const container = document.getElementById("dashboard-bank-accounts");
  const countLabel = document.getElementById("dashboard-bank-accounts-count");
  const bankSelect = document.getElementById("dashboard-bank-select");

  if (countLabel) {
    countLabel.textContent = `${accounts ? accounts.length : 0} active accounts`;
  }

  // Populate the topbar dropdown if it only has default option
  if (bankSelect && accounts) {
    const currentVal = bankSelect.value;
    bankSelect.innerHTML = `<option value="">All Bank Accounts</option>` +
      accounts
        .map((acc) => `<option value="${acc.id}" ${currentVal == acc.id ? "selected" : ""}>${acc.bank_name} ${acc.masked_account_number}</option>`)
        .join("");
  }

  if (!container) return;

  if (!accounts || accounts.length === 0) {
    container.innerHTML = `<div class="empty-state">No bank accounts configured yet.</div>`;
    return;
  }

  container.innerHTML = accounts
    .map((acc) => {
      // Generate initials logo
      const initials = acc.bank_name
        .split(" ")
        .map((w) => w[0])
        .slice(0, 3)
        .join("")
        .toUpperCase();

      return `
        <div class="bank-item">
          <div class="bank-left">
            <div class="bank-logo">${initials}</div>
            <div>
              <div class="bank-name">${acc.bank_name}</div>
              <div class="bank-number">${acc.masked_account_number}</div>
            </div>
          </div>
          <div class="bank-right">
            <div class="bank-balance">${formatMoney(acc.balance, acc.currency)}</div>
            <div class="bank-sync">Active</div>
          </div>
        </div>
      `;
    })
    .join("");
}

/**
 * Render Statement Imports Table
 */
function renderImports(imports) {
  const tbody = document.getElementById("dashboard-imports-tbody");
  if (!tbody) return;

  if (!imports || imports.length === 0) {
    tbody.innerHTML = `<tr><td colspan="6" class="center muted" style="padding:24px">No statements imported yet.</td></tr>`;
    return;
  }

  tbody.innerHTML = imports
    .map((imp) => {
      let badgeClass = "badge info";
      if (imp.status === "COMPLETED") badgeClass = "badge success";
      else if (imp.status === "NEEDS_REVIEW") badgeClass = "badge warning";

      return `
        <tr>
          <td class="strong">${imp.period}</td>
          <td>${imp.bank_name} (${imp.masked_account_number})</td>
          <td class="right strong">${imp.transaction_count}</td>
          <td class="right green strong">${imp.auto_classified}</td>
          <td class="right strong">${imp.needs_review}</td>
          <td><span class="${badgeClass}">${formatStatusLabel(imp.status)}</span></td>
        </tr>
      `;
    })
    .join("");
}

/**
 * Render Recent Transactions Table
 */
function renderTransactions(transactions) {
  const tbody = document.getElementById("dashboard-transactions-table");
  const countEl = document.getElementById("rowCount");
  const categorySelect = document.getElementById("category");
  const bankFilterSelect = document.getElementById("bank");

  if (!tbody) return;

  if (!transactions || transactions.length === 0) {
    tbody.innerHTML = `<tr><td colspan="9" class="center muted" style="padding:24px">No transactions available for the selected period.</td></tr>`;
    if (countEl) countEl.textContent = "Showing 0 sample transactions";
    return;
  }

  // Populate dynamic category and bank filters in the table toolbar
  if (categorySelect) {
    const cats = Array.from(new Set(transactions.map((t) => t.classification).filter(Boolean)));
    categorySelect.innerHTML = `<option value="">All Categories</option>` +
      cats.map((c) => `<option value="${c}">${c}</option>`).join("");
  }
  if (bankFilterSelect) {
    const banks = Array.from(new Set(transactions.map((t) => t.bank_name).filter(Boolean)));
    bankFilterSelect.innerHTML = `<option value="">All Banks</option>` +
      banks.map((b) => `<option value="${b}">${b}</option>`).join("");
  }

  tbody.innerHTML = transactions
    .map((t) => {
      const isIncoming = t.direction === "IN";
      const sign = isIncoming ? "+" : "-";
      const amountClass = isIncoming ? "right amount in" : "right amount";
      const dirBadge = isIncoming
        ? `<span class="badge success">IN</span>`
        : `<span class="badge neutral">OUT</span>`;

      // Status badge
      let statusBadge = `<span class="badge success">${formatStatusLabel(t.status)}</span>`;
      if (t.status === "NEEDS_REVIEW") {
        statusBadge = `<span class="badge warning">Needs Review</span>`;
      } else if (t.status === "NEW") {
        statusBadge = `<span class="badge neutral">New</span>`;
      }

      // Confidence bar
      const confNum = t.confidence != null ? t.confidence : 0;
      const confClass = confNum < 70 ? "confidence-fill low" : "confidence-fill";
      const confColor = confNum < 70 ? "" : 'class="green"';

      const actionHtml = t.status === "NEEDS_REVIEW"
        ? `<a class="btn primary" style="min-height:30px;padding:5px 9px" href="review-queue.html?transaction_id=${t.id}">Review</a>`
        : `<a class="link" href="transaction-detail.html?id=${t.id}">View</a>`;

      return `
        <tr data-category="${t.classification || ''}" data-status="${t.status}" data-bank="${t.bank_name}">
          <td class="muted">${t.date}</td>
          <td class="strong">${t.original_description}</td>
          <td>${t.merchant_name || '<span class="muted">Unknown</span>'}</td>
          <td class="${amountClass}">${sign}${formatMoney(t.amount)}</td>
          <td class="center">${dirBadge}</td>
          <td>${t.classification || '<span class="muted">Unclassified</span>'}</td>
          <td>
            <div class="confidence">
              <div class="confidence-track"><div class="${confClass}" style="width:${confNum}%"></div></div>
              <strong ${confColor}>${confNum > 0 ? confNum.toFixed(0) + "%" : "—"}</strong>
            </div>
          </td>
          <td>${statusBadge}</td>
          <td class="right">${actionHtml}</td>
        </tr>
      `;
    })
    .join("");

  if (countEl) {
    countEl.textContent = `Showing ${transactions.length} transactions`;
  }

  // Re-bind quick table filters for the freshly rendered rows
  initTransactionFilters();
}

/**
 * Filter the loaded transactions table in-memory via toolbar search and select boxes.
 */
function initTransactionFilters() {
  const searchInput = document.getElementById("search");
  const categorySelect = document.getElementById("category");
  const statusSelect = document.getElementById("status");
  const bankSelect = document.getElementById("bank");
  const rowCountSpan = document.getElementById("rowCount");
  const txTable = document.getElementById("txTable");

  if (!txTable) return;

  const rows = Array.from(txTable.querySelectorAll("tbody tr"));

  function filterTransactions() {
    const query = searchInput ? searchInput.value.trim().toLowerCase() : "";
    const category = categorySelect ? categorySelect.value : "";
    const status = statusSelect ? statusSelect.value : "";
    const bank = bankSelect ? bankSelect.value : "";

    let visibleCount = 0;

    rows.forEach((row) => {
      const rowText = row.innerText.toLowerCase();
      const rowCategory = row.dataset.category || "";
      const rowStatus = row.dataset.status || "";
      const rowBank = row.dataset.bank || "";

      const matchesQuery = !query || rowText.includes(query);
      const matchesCategory = !category || rowCategory === category;
      const matchesStatus = !status || rowStatus === status;
      const matchesBank = !bank || rowBank === bank;

      const show = matchesQuery && matchesCategory && matchesStatus && matchesBank;
      row.style.display = show ? "" : "none";
      if (show) visibleCount++;
    });

    if (rowCountSpan) {
      rowCountSpan.textContent = `Showing ${visibleCount} of ${rows.length} transactions`;
    }
  }

  [searchInput, categorySelect, statusSelect, bankSelect].forEach((el) => {
    if (!el) return;
    el.oninput = filterTransactions;
    el.onchange = filterTransactions;
  });
}

  // --- Original Page Logic End ---

  async function init(params = {}) {
    console.log("[PageController] Initializing dashboard with params:", params);
    _currentRouteParams = params || {};
    if (params && params.id) {
      window._currentRouteParamId = params.id;
    }

    if (typeof initMobileSidebar === "function") {
      initMobileSidebar();
    }
    if (typeof initDashboardControls === "function") {
      initDashboardControls();
    }
    if (typeof loadDashboard === "function") {
      await loadDashboard();
    }
  }

  function destroy() {
    console.log("[PageController] Destroying dashboard");
    _currentLoadedCompanyId = null;
    _currentRouteParams = {};
    _periodSource = "AUTO";
    while (_activeCleanup.length > 0) {
      const cleanup = _activeCleanup.pop();
      try { cleanup(); } catch (e) { console.warn(e); }
    }
  }

  window.PageControllers = window.PageControllers || {};
  window.PageControllers["dashboard"] = { init, destroy };

  if (typeof module !== "undefined" && module.exports) {
    module.exports = { init, destroy };
  }
})();
