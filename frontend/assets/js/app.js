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
  window.addEventListener("keydown", (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
      const searchInput = document.getElementById("search");
      if (searchInput) {
        e.preventDefault();
        searchInput.focus();
        if (searchInput.select) {
          searchInput.select();
        }
      }
    }
  });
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

