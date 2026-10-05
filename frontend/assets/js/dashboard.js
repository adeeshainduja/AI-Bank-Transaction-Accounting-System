/**
 * Dashboard specific controller & data loader.
 * Handles search, filters, mobile sidebar drawer, and FastAPI health testing.
 */

document.addEventListener("DOMContentLoaded", () => {
  initMobileSidebar();
  initTransactionFilters();
  loadDashboard();
});

/**
 * Mobile sidebar drawer toggle and backdrop/outside click handling.
 */
function initMobileSidebar() {
  const sidebar = document.getElementById("sidebar");
  const menuBtn = document.getElementById("menuBtn");

  if (!sidebar || !menuBtn) return;

  // Toggle button click
  menuBtn.addEventListener("click", (e) => {
    e.stopPropagation();
    sidebar.classList.toggle("open");
  });

  // Close when clicking outside of the sidebar on mobile
  document.addEventListener("click", (e) => {
    if (
      sidebar.classList.contains("open") &&
      !sidebar.contains(e.target) &&
      !menuBtn.contains(e.target)
    ) {
      sidebar.classList.remove("open");
    }
  });

  // Close when Escape key is pressed
  window.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && sidebar.classList.contains("open")) {
      sidebar.classList.remove("open");
    }
  });
}

/**
 * Client-side search and filters for the Recent Transactions table.
 * Preserves the existing sample row UX while preparing for future backend pagination.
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

      const show =
        matchesQuery && matchesCategory && matchesStatus && matchesBank;
      row.style.display = show ? "" : "none";
      if (show) visibleCount++;
    });

    if (rowCountSpan) {
      rowCountSpan.textContent = `Showing ${visibleCount} of ${rows.length} sample transactions`;
    }
  }

  [searchInput, categorySelect, statusSelect, bankSelect].forEach((el) => {
    if (!el) return;
    el.addEventListener("input", filterTransactions);
    el.addEventListener("change", filterTransactions);
  });
}

/**
 * Dashboard Data Loader.
 * Checks FastAPI connection and tests health.
 * Keeps demo values intact until real summary endpoints are implemented.
 */
async function loadDashboard() {
  try {
    // 1. Backend Connection Test
    const healthResult = await checkBackendHealth();

    if (healthResult.ok) {
      console.log("Backend connected");
    } else {
      console.error("Backend unavailable");
    }

    // 2. Future Dashboard API Loading:
    // When GET /api/v1/dashboard/summary is implemented in subsequent phases:
    // const summary = await apiGet('/dashboard/summary');
    // updateDashboardMetrics(summary);
    //
    // Demo values remain active and undisturbed for now.
  } catch (error) {
    console.error("Dashboard initialization error:", error);
  }
}
