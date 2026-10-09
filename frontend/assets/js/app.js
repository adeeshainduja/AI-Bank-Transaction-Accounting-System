/**
 * Shared frontend application utilities and global listeners.
 */

document.addEventListener("DOMContentLoaded", () => {
  initGlobalKeyboardShortcuts();
});

/**
 * Global keyboard shortcuts (e.g. Ctrl/Cmd + K for quick search focus)
 */
function initGlobalKeyboardShortcuts() {
  // Global search shortcut removed from app shell
}

/**
 * Format currency string nicely for UI presentation.
 * @param {number|string} amount
 * @param {string} currency
 * @returns {string}
 */
function formatCurrency(amount, currency = "LKR") {
  const numeric = typeof amount === "number" ? amount : parseFloat(amount);
  if (isNaN(numeric)) return "0.00";
  return `${currency} ${numeric.toLocaleString("en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

/**
 * Render standard empty / not found state on detail pages when record does not exist.
 */
function renderDetailEmptyState(mainSelector, title, message, backUrl, backLabel) {
  const main = document.querySelector(mainSelector || "main");
  if (!main) return;
  main.innerHTML = `
    <div style="text-align:center;padding:64px 20px;max-width:560px;margin:40px auto;background:#fff;border-radius:12px;border:1px solid var(--border,#e4e7ec);box-shadow:0 1px 3px rgba(16,24,40,.06);">
      <span class="material-symbols-outlined" style="font-size:48px;color:var(--muted,#667085);display:block;margin-bottom:12px;">info</span>
      <h2 style="font-size:18px;margin:0 0 8px;color:var(--text,#0b1c30)">${title || "No Record Found"}</h2>
      <p style="font-size:13px;color:var(--muted,#667085);margin:0 0 24px;line-height:1.5;">${message || "No data exists in the database for this item or the database is currently empty."}</p>
      <a href="${backUrl || 'javascript:history.back()'}" class="btn primary" style="display:inline-flex;align-items:center;gap:6px;padding:8px 16px;border-radius:8px;background:var(--navy,#111827);color:#fff;text-decoration:none;font-weight:600;font-size:12px;">
        <span class="material-symbols-outlined" style="font-size:16px">arrow_back</span> ${backLabel || "Go Back"}
      </a>
    </div>
  `;
}

/**
 * Validate IANA timezone string against the browser's Intl implementation.
 * @param {string} tz
 * @returns {boolean}
 */
function isValidTimeZone(tz) {
  if (!tz || typeof tz !== "string") return false;
  try {
    Intl.DateTimeFormat(undefined, { timeZone: tz });
    return true;
  } catch (_) {
    return false;
  }
}

/**
 * Resolve effective display timezone following system hierarchy:
 * 1. Company timezone (from current company context)
 * 2. Authenticated user's configured timezone
 * 3. Browser runtime timezone fallback
 * 4. UTC as ultimate fallback
 * @returns {string}
 */
function getEffectiveTimezone() {
  // 1. Company timezone
  const compTz = window.AppContext?.currentCompany?.timezone
    || window.AppContext?.user?.current_company?.timezone
    || window.AppContext?.companyTimezone;
  if (compTz && isValidTimeZone(compTz)) {
    return compTz;
  }

  // 2. User configured timezone
  const userTz = window.AppContext?.user?.timezone;
  if (userTz && isValidTimeZone(userTz)) {
    return userTz;
  }

  // 3. Browser timezone
  try {
    const browserTz = Intl.DateTimeFormat().resolvedOptions().timeZone;
    if (browserTz && isValidTimeZone(browserTz)) {
      return browserTz;
    }
  } catch (_) {}

  // 4. UTC fallback
  return "UTC";
}

/**
 * Safely parse date input ensuring UTC interpretation when no timezone offset is provided.
 * Database timestamps are stored in UTC; strings lacking 'Z' or offset must be parsed as UTC.
 * @param {string|number|Date} input
 * @returns {Date|null}
 */
function parseUtcDate(input) {
  if (!input) return null;
  if (input instanceof Date) return isNaN(input.getTime()) ? null : input;

  let str = String(input).trim();
  if (!str) return null;

  // Normalize space separation to ISO 'T'
  if (str.includes(" ") && !str.includes("T")) {
    str = str.replace(" ", "T");
  }

  // If naive ISO without offset or 'Z' (e.g. "2026-10-09T00:04:00" or "2026-10-09T00:04:00.123456"),
  // treat as UTC because all database timestamps are UTC
  if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?$/.test(str)) {
    str += "Z";
  }

  const d = new Date(str);
  return isNaN(d.getTime()) ? null : d;
}

/**
 * Centralized, shared timezone-aware datetime formatter for the accounting system.
 * Converts stored UTC timestamps to company/user/browser timezone before display.
 * @param {string|number|Date} input
 * @param {object} [options]
 * @param {string} [options.format] - "YYYY-MM-DD HH:mm" (default), "date-only", "time-only", "human"
 * @param {string} [options.timeZone] - Explicit timezone override if needed
 * @param {boolean} [options.includeSeconds] - Whether to include seconds
 * @param {string} [options.fallback] - String to return if date is invalid (default: "—")
 * @returns {string}
 */
function formatDateTime(input, options = {}) {
  const d = parseUtcDate(input);
  if (!d) return options.fallback !== undefined ? options.fallback : "—";

  const timeZone = options.timeZone || getEffectiveTimezone();

  try {
    if (options.format === "date-only") {
      const parts = new Intl.DateTimeFormat("en-GB", {
        timeZone,
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
      }).formatToParts(d);
      const m = {};
      parts.forEach((p) => { m[p.type] = p.value; });
      return `${m.year}-${m.month}-${m.day}`;
    }

    if (options.format === "time-only") {
      const parts = new Intl.DateTimeFormat("en-GB", {
        timeZone,
        hour: "2-digit",
        minute: "2-digit",
        second: options.includeSeconds ? "2-digit" : undefined,
        hour12: false,
      }).formatToParts(d);
      const m = {};
      parts.forEach((p) => { m[p.type] = p.value; });
      return options.includeSeconds ? `${m.hour}:${m.minute}:${m.second}` : `${m.hour}:${m.minute}`;
    }

    if (options.format === "human") {
      return new Intl.DateTimeFormat("en-GB", {
        timeZone,
        day: "2-digit",
        month: "short",
        year: "numeric",
        hour: "2-digit",
        minute: "2-digit",
        second: options.includeSeconds ? "2-digit" : undefined,
        hour12: true,
      }).format(d);
    }

    // Default: "YYYY-MM-DD HH:mm" (with optional seconds)
    const parts = new Intl.DateTimeFormat("en-GB", {
      timeZone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: options.includeSeconds ? "2-digit" : undefined,
      hour12: false,
    }).formatToParts(d);
    const m = {};
    parts.forEach((p) => { m[p.type] = p.value; });
    return options.includeSeconds
      ? `${m.year}-${m.month}-${m.day} ${m.hour}:${m.minute}:${m.second}`
      : `${m.year}-${m.month}-${m.day} ${m.hour}:${m.minute}`;
  } catch (err) {
    console.warn("[DateTimeFormatter] Conversion error:", err);
    return d.toISOString().replace("T", " ").slice(0, 16);
  }
}

// Expose on global window object for universal SPA availability
window.getEffectiveTimezone = getEffectiveTimezone;
window.parseUtcDate = parseUtcDate;
window.formatDateTime = formatDateTime;
