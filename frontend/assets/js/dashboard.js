/**
 * Dashboard specific controller & live data loader.
 * Connects directly to the FastAPI /api/v1/dashboard/summary endpoint.
 */


document.addEventListener("DOMContentLoaded", () => {
  initMobileSidebar();
  initDashboardControls();
  loadDashboard();
});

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
 * Initialize month and bank account selection controls at the top of the dashboard.
 */
function initDashboardControls() {
  const monthSelect = document.getElementById("dashboard-month-select");
  const bankSelect = document.getElementById("dashboard-bank-select");
  const retryBtn = document.getElementById("dashboard-retry-btn");

  if (monthSelect) {
    monthSelect.addEventListener("change", () => loadDashboard());
  }
  if (bankSelect) {
    bankSelect.addEventListener("change", () => loadDashboard());
  }
  if (retryBtn) {
    retryBtn.addEventListener("click", () => loadDashboard());
  }

  initTransactionFilters();
}

/**
 * Calculate start_date and end_date based on selected "YYYY-MM" value.
 */
function getPeriodDates(yearMonthStr) {
  if (!yearMonthStr) {
    const now = new Date();
    yearMonthStr = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
  }
  const [yearStr, monthStr] = yearMonthStr.split("-");
  const year = parseInt(yearStr, 10);
  const month = parseInt(monthStr, 10);

  const startDate = `${yearStr}-${monthStr.padStart(2, "0")}-01`;
  // Last day of month
  const lastDay = new Date(year, month, 0).getDate();
  const endDate = `${yearStr}-${monthStr.padStart(2, "0")}-${String(lastDay).padStart(2, "0")}`;

  return { startDate, endDate };
}

/**
 * Main dashboard loader: fetches real aggregated data from FastAPI and renders all UI tiers.
 */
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
      <h2 style="font-size:20px;font-weight:700;margin:0 0 8px;color:var(--text);">Select Active Company</h2>
      <p style="font-size:13px;color:var(--muted);margin:0 0 24px;line-height:1.5;">
        Choose an active company workspace to view financial records and transaction intelligence.
      </p>
      <div style="display:flex;flex-direction:column;gap:12px;max-width:360px;margin:0 auto;">
        <div style="position:relative;text-align:left;">
          <select id="dashboard-company-select" style="width:100%;min-height:38px;padding:8px 34px 8px 12px;font-size:13px;font-weight:600;border:1px solid var(--border);border-radius:8px;background:var(--surface);color:var(--text);outline:none;appearance:none;cursor:pointer;">
            <option value="" disabled selected>-- Select a company --</option>
            ${optionsHtml}
          </select>
          <span class="material-symbols-outlined" style="position:absolute;right:10px;top:10px;color:#98a2b3;pointer-events:none;font-size:18px;">expand_more</span>
        </div>
        <button id="dashboard-confirm-company-btn" class="btn primary" style="min-height:38px;padding:8px 18px;display:inline-flex;align-items:center;justify-content:center;gap:8px;font-size:13px;font-weight:600;border-radius:8px;" disabled>
          <span class="material-symbols-outlined" style="font-size:18px;">check</span>Continue to Dashboard
        </button>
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
  const container = document.getElementById("pageContent") || document.querySelector(".main");
  if (container && document.getElementById("pageContent")) {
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

async function loadDashboard() {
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

  const monthSelect = document.getElementById("dashboard-month-select");
  const bankSelect = document.getElementById("dashboard-bank-select");

  const selectedMonth = monthSelect ? monthSelect.value : "2026-10";
  const { startDate, endDate } = getPeriodDates(selectedMonth);
  const selectedBankId = bankSelect && bankSelect.value ? bankSelect.value : null;

  const params = new URLSearchParams({
    company_id: String(companyId),
    start_date: startDate,
    end_date: endDate,
  });

  if (selectedBankId) {
    params.append("bank_account_id", selectedBankId);
  }

  try {
    const data = await apiGet(`/dashboard/summary?${params.toString()}`);
    console.log("Backend connected. Dashboard summary received:", data);

    renderCompanyInfo(data.company);
    renderOverview(data.overview);
    renderClassification(data.classification);
    renderCategories(data.categories, data.overview.money_out);
    renderCashFlow(data.cash_flow);
    renderReviewItems(data.review_items);
    renderBankAccounts(data.bank_accounts, selectedBankId);
    renderImports(data.recent_imports);
    renderTransactions(data.recent_transactions);
  } catch (error) {
    console.error("Dashboard data load error:", error);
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
  const reviewBadge = document.getElementById("dashboard-review-badge");
  const reviewBtnText = document.getElementById("dashboard-review-btn-text");

  if (totalEl) totalEl.textContent = new Intl.NumberFormat().format(overview.total_transactions);
  if (inEl) inEl.textContent = formatMoney(overview.money_in);
  if (outEl) outEl.textContent = formatMoney(overview.money_out);

  const count = overview.needs_review || 0;
  if (reviewEl) reviewEl.textContent = count;
  if (reviewCountEl) reviewCountEl.textContent = count;
  if (reviewBadge) reviewBadge.textContent = count;
  if (reviewBtnText) {
    reviewBtnText.textContent = count > 0 ? `Review ${count} Transactions` : "Open Review Queue";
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
function renderCashFlow(cashFlow) {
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
    const isCurrent = idx === cashFlow.length - 1;

    barsSvg += `
      <rect x="${xBase}" y="${yIn}" width="${barWidth}" height="${hIn}" rx="3" fill="#0f9f6e">
        <title>${cf.period} Money In: ${formatMoney(valIn)}</title>
      </rect>
      <rect x="${xBase + barWidth + pairGap}" y="${yOut}" width="${barWidth}" height="${hOut}" rx="3" fill="#111827">
        <title>${cf.period} Money Out: ${formatMoney(valOut)}</title>
      </rect>
      <text x="${xBase + barWidth + 2}" y="207" text-anchor="middle" fill="${isCurrent ? '#172033' : '#667085'}" font-size="10" ${isCurrent ? 'font-weight="700"' : ''}>${label}</text>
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
    container.innerHTML = `<div class="empty-state">No transactions currently need review. Excellent work!</div>`;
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
            <a class="btn primary" href="review-queue.html?transaction_id=${item.transaction_id}">Review</a>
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
