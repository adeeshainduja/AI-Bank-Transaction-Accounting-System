/**
 * API Client foundation for AI Bank Transaction Accounting System.
 * Connects to the FastAPI backend.
 */

console.log("[API] api.js loaded");
const API_BASE_URL = "http://127.0.0.1:8000/api/v1";

/**
 * Custom application error class that preserves HTTP status and backend message details.
 */
class ApiError extends Error {
  constructor(message, status = 500, details = null, rawData = null) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.details = details;
    this.data = rawData || (details && typeof details === "object" ? details : null);
  }
}

/**
 * Core HTTP request handler wrapping native fetch().
 *
 * @param {string} path - API endpoint path (e.g. '/health' or '/companies')
 * @param {object} options - Fetch options (method, headers, body, etc.)
 * @returns {Promise<any>} Parsed response data
 */
async function request(path, options = {}) {
  const url = path.startsWith("http") ? path : `${API_BASE_URL}${path}`;

  const defaultHeaders = {
    "Content-Type": "application/json",
  };

  try {
    const token = localStorage.getItem("ai_accounting_access_token");
    if (token) {
      defaultHeaders["Authorization"] = `Bearer ${token}`;
    }
    const companyId =
      (typeof Auth !== "undefined" && typeof Auth.getActiveCompanyId === "function")
        ? Auth.getActiveCompanyId()
        : (window.AppContext?.currentCompanyId ?? null);
    if (companyId) {
      defaultHeaders["X-Company-ID"] = String(companyId);
    }
  } catch (_) {}

  const config = {
    ...options,
    headers: {
      ...defaultHeaders,
      ...(options.headers || {}),
    },
  };

  let response;
  try {
    response = await fetch(url, config);
  } catch (networkError) {
    throw new ApiError(
      "Unable to communicate with the server. Please check your network connection.",
      0,
      networkError.message
    );
  }

  // Handle 204 No Content
  if (response.status === 204) {
    return null;
  }

  let data = null;
  const contentType = response.headers.get("content-type");
  if (contentType && contentType.includes("application/json")) {
    try {
      data = await response.json();
    } catch {
      data = null;
    }
  } else {
    try {
      data = await response.text();
    } catch {
      data = null;
    }
  }

  if (!response.ok) {
    let errorMessage = "An unexpected error occurred.";
    let errorDetails = null;

    if (data && typeof data === "object") {
      errorMessage = data.message || (typeof data.detail === "string" ? data.detail : null) || errorMessage;
      errorDetails = data.details || (Array.isArray(data.detail) ? data.detail : null);

      if (Array.isArray(errorDetails) && errorDetails.length > 0) {
        const detailStr = errorDetails
          .map(err => {
            const field = err.field || (Array.isArray(err.loc) ? err.loc.slice(-1)[0] : "field");
            const msg = err.message || err.msg || "invalid";
            return `${field}: ${msg}`;
          })
          .join("; ");
        if (detailStr) {
          errorMessage = `${errorMessage || "Validation failed"} (${detailStr})`;
        }
      }
    } else if (typeof data === "string" && data.trim()) {
      errorMessage = data;
    }

    // Specific status messages
    switch (response.status) {
      case 400:
        errorMessage = errorMessage || "Bad Request.";
        break;
      case 401:
        errorMessage = errorMessage || "Authentication required.";
        break;
      case 403:
        errorMessage = errorMessage || "Permission denied.";
        break;
      case 404:
        errorMessage = errorMessage || "Resource not found.";
        break;
      case 422:
        errorMessage = errorMessage || "Validation failed.";
        break;
      case 500:
        errorMessage = errorMessage || "Internal server error.";
        break;
    }

    throw new ApiError(errorMessage, response.status, errorDetails || data, data);
  }

  return data;
}

/**
 * GET request helper
 */
async function apiGet(path) {
  return request(path, { method: "GET" });
}

/**
 * POST request helper
 */
async function apiPost(path, data) {
  return request(path, {
    method: "POST",
    body: data ? JSON.stringify(data) : undefined,
  });
}

/**
 * PUT request helper
 */
async function apiPut(path, data) {
  return request(path, {
    method: "PUT",
    body: data ? JSON.stringify(data) : undefined,
  });
}

/**
 * PATCH request helper
 */
async function apiPatch(path, data) {
  return request(path, {
    method: "PATCH",
    body: data ? JSON.stringify(data) : undefined,
  });
}

/**
 * DELETE request helper
 */
async function apiDelete(path) {
  return request(path, { method: "DELETE" });
}

/**
 * File upload helper for multipart/form-data.
 * Native fetch automatically computes Content-Type and multipart boundary when body is FormData.
 *
 * @param {string} path - API endpoint path
 * @param {FormData} formData - Instance of FormData containing files and fields
 * @returns {Promise<any>}
 */
async function apiUpload(path, formData) {
  const url = path.startsWith("http") ? path : `${API_BASE_URL}${path}`;
  let response;

  const uploadHeaders = {};
  try {
    const token = localStorage.getItem("ai_accounting_access_token");
    if (token) {
      uploadHeaders["Authorization"] = `Bearer ${token}`;
    }
    const companyId =
      (typeof Auth !== "undefined" && typeof Auth.getActiveCompanyId === "function")
        ? Auth.getActiveCompanyId()
        : (window.AppContext?.currentCompanyId ?? null);
    if (companyId) {
      uploadHeaders["X-Company-ID"] = String(companyId);
    }
  } catch (_) {}

  try {
    response = await fetch(url, {
      method: "POST",
      headers: uploadHeaders,
      body: formData,
    });
  } catch (networkError) {
    throw new ApiError(
      "Unable to communicate with the server. Please check your network connection.",
      0,
      networkError.message
    );
  }

  let data = null;
  const contentType = response.headers.get("content-type");
  if (contentType && contentType.includes("application/json")) {
    try {
      data = await response.json();
    } catch {
      data = null;
    }
  } else {
    try {
      data = await response.text();
    } catch {
      data = null;
    }
  }

  if (!response.ok) {
    let errorMessage = "File upload failed.";
    let errorDetails = null;

    if (data && typeof data === "object") {
      errorMessage = data.message || data.detail || errorMessage;
      errorDetails = data.details || data;
    } else if (typeof data === "string" && data.trim()) {
      errorMessage = data;
    }

    throw new ApiError(errorMessage, response.status, errorDetails || data, data);
  }

  return data;
}

/**
 * Check backend health status without throwing an unhandled exception.
 *
 * @returns {Promise<{ ok: boolean, data?: object, error?: string }>}
 */
async function checkBackendHealth() {
  try {
    const health = await apiGet("/health");
    return { ok: true, data: health };
  } catch (error) {
    return { ok: false, error: error.message };
  }
}

/**
 * File download helper for binary/CSV/XLSX blobs.
 * Injects Authorization and X-Company-ID headers, validates response,
 * and triggers a client-side file save with proper filename.
 *
 * @param {string} path - API endpoint path
 * @param {string} defaultFilename - Fallback filename if Content-Disposition header is omitted
 * @returns {Promise<{ filename: string, size: number }>}
 */
async function apiDownload(path, defaultFilename = "download") {
  const url = path.startsWith("http") ? path : `${API_BASE_URL}${path}`;
  const downloadHeaders = {};

  try {
    const token = localStorage.getItem("ai_accounting_access_token");
    if (token) {
      downloadHeaders["Authorization"] = `Bearer ${token}`;
    }
    const companyId =
      (typeof Auth !== "undefined" && typeof Auth.getActiveCompanyId === "function")
        ? Auth.getActiveCompanyId()
        : (window.AppContext?.currentCompanyId ?? null);
    if (companyId) {
      downloadHeaders["X-Company-ID"] = String(companyId);
    }
  } catch (_) {}

  let response;
  try {
    response = await fetch(url, {
      method: "GET",
      headers: downloadHeaders,
    });
  } catch (networkError) {
    throw new ApiError(
      "Unable to communicate with the server. Please check your network connection.",
      0,
      networkError.message
    );
  }

  if (!response.ok) {
    let errorMessage = `File download failed (${response.status}).`;
    try {
      const errData = await response.json();
      errorMessage = errData.detail || errData.message || errorMessage;
    } catch (_) {
      try {
        const text = await response.text();
        if (text && text.trim()) errorMessage = text;
      } catch (_) {}
    }
    throw new ApiError(errorMessage, response.status);
  }

  let filename = defaultFilename;
  const disposition = response.headers.get("content-disposition");
  if (disposition && disposition.includes("filename=")) {
    const match = disposition.match(/filename[^;=\n]*=((['"]).*?\2|[^;\n]*)/);
    if (match && match[1]) {
      filename = match[1].replace(/['"]/g, "").trim();
    }
  }

  const blob = await response.blob();
  const blobUrl = window.URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = blobUrl;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  window.URL.revokeObjectURL(blobUrl);
  a.remove();
  return { filename, size: blob.size };
}
