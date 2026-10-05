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
