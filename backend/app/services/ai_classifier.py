import os
import time
import logging
import collections
import random
import re
import threading
from decimal import Decimal
from typing import Optional, Literal, Dict, Any, List
from pydantic import BaseModel, Field

from google import genai
from google.genai import types
from google.genai.errors import APIError

from app.core.config import settings

logger = logging.getLogger(__name__)


# ============================================================================
# 1. STRUCTURED OUTPUT SCHEMA
# ============================================================================

class GeminiClassificationResult(BaseModel):
    classification: str
    normalized_merchant: Optional[str] = None
    contact_type: Optional[
        Literal[
            "CUSTOMER",
            "SUPPLIER",
            "EMPLOYEE",
            "DIRECTOR",
            "BANK",
            "PAYMENT_GATEWAY",
            "OTHER",
        ]
    ] = None
    suggested_coa_code: Optional[str] = None
    confidence: int = Field(ge=0, le=100)
    requires_review: bool
    reason: str


# ============================================================================
# 2. SYSTEM INSTRUCTION - STRICT ACCOUNTING RULES
# ============================================================================

SYSTEM_INSTRUCTION = """You are a transaction classification assistant for a business accounting system.
Your role is to infer the likely economic meaning of one bank transaction.

Important accounting rules:
- IN means money entered the bank account.
- OUT means money left the bank account.
- IN does NOT automatically mean income.
- OUT does NOT automatically mean expense.
- Loans are not income or ordinary expense.
- Director or owner funding is not automatically revenue.
- Internal transfers are not income or expense.
- Cash deposits require source context.
- Supplier payments may reduce Accounts Payable or be operating expenses.
- Salary payments may reduce accrued salaries or be payroll expenses.
- Payment gateway settlements (e.g., PayHere, Stripe) represent clearing activity rather than gross revenue.
- If evidence is insufficient or ambiguous (such as reference-only transfers, alphanumeric codes, unclear personal names), set requires_review=true and use low confidence (< 70).
- Never invent a merchant.
- Never invent an invoice.
- Never invent an account code.
- Only suggest COA codes explicitly supplied in the allowed account list, or null if no appropriate account code exists.
- Return only the requested structured JSON response. Keep reason concise (1-2 sentences)."""


# ============================================================================
# 3. RISKY / AMBIGUOUS CATEGORIES REQUIRING HUMAN REVIEW
# ============================================================================

RISKY_OR_AMBIGUOUS_KEYWORDS = (
    "DIRECTOR",
    "OWNER",
    "LOAN",
    "INTERNAL_TRANSFER",
    "TRANSFER",
    "CASH_DEPOSIT",
    "CASH",
    "REFUND",
    "UNKNOWN",
    "UNKNOWN_INCOMING",
    "UNKNOWN_OUTGOING",
    "SUSPENSE",
    "UNCATEGORIZED",
    "CLEARING",
    "INTERCOMPANY",
    "DIVIDEND",
    "DRAWING",
    "INVESTMENT",
)


def is_risky_or_ambiguous(classification: str, reason: str = "") -> bool:
    """Return True if classification or reason touches risky/ambiguous accounting categories."""
    combined = f"{classification} {reason}".upper().replace(" ", "_")
    return any(keyword in combined for keyword in RISKY_OR_AMBIGUOUS_KEYWORDS)


# ============================================================================
# 4. ERROR DEFINITIONS, RETRY EXTRACTOR & RATE LIMITER
# ============================================================================

NON_RETRYABLE_STATUS_CODES = {400, 401, 403, 404, 422}
RETRYABLE_STATUS_CODES = {429, 500, 502, 503, 504}


def _extract_retry_delay(err: Exception) -> Optional[float]:
    """
    Extract retry delay in seconds from an exception or response.
    Preference order:
    1. Gemini RetryInfo retryDelay (structured protobuf/dict)
    2. HTTP Retry-After header / response attributes
    3. Regex matching in error message/string representation
    """
    # 1. Inspect Gemini / Google RPC RetryInfo in error details
    details = getattr(err, "details", None)
    if details:
        if isinstance(details, (list, tuple)):
            detail_list = details
        else:
            detail_list = [details]

        for item in detail_list:
            if isinstance(item, dict):
                delay_val = item.get("retryDelay") or item.get("retry_delay")
                if delay_val:
                    try:
                        if isinstance(delay_val, str):
                            return float(delay_val.rstrip("sS \t\n"))
                        return float(delay_val)
                    except (ValueError, TypeError):
                        pass

            delay_attr = getattr(item, "retry_delay", None) or getattr(item, "retryDelay", None)
            if delay_attr is not None:
                try:
                    if hasattr(delay_attr, "seconds"):
                        secs = float(delay_attr.seconds)
                        nanos = float(getattr(delay_attr, "nanos", 0))
                        return secs + (nanos / 1e9)
                    if isinstance(delay_attr, str):
                        return float(delay_attr.rstrip("sS \t\n"))
                    return float(delay_attr)
                except (ValueError, TypeError):
                    pass

    # 2. Inspect HTTP Retry-After header
    response = getattr(err, "response", None)
    headers = None
    if response is not None:
        headers = getattr(response, "headers", None)
    if headers is None:
        headers = getattr(err, "headers", None)

    if headers and hasattr(headers, "get"):
        retry_after = headers.get("Retry-After") or headers.get("retry-after")
        if retry_after:
            try:
                return float(str(retry_after).strip())
            except (ValueError, TypeError):
                pass

    # 3. String / message regex search
    err_str = f"{getattr(err, 'message', '')} {str(err)}"
    match = re.search(r"retry(?:_?delay)?[\"':\s=]+([0-9]+(?:\.[0-9]+)?)\s*s?", err_str, re.IGNORECASE)
    if match:
        try:
            return float(match.group(1))
        except (ValueError, TypeError):
            pass

    match_ra = re.search(r"retry-after[\"':\s=]+([0-9]+(?:\.[0-9]+)?)", err_str, re.IGNORECASE)
    if match_ra:
        try:
            return float(match_ra.group(1))
        except (ValueError, TypeError):
            pass

    return None


class GeminiRateLimiter:
    """
    Thread-safe sliding-window rate limiter for Gemini API requests.
    Enforces a maximum number of requests per 60-second window across the application.
    """

    def __init__(self, window_seconds: float = 60.0):
        self._window_seconds = window_seconds
        self._lock = threading.Lock()
        self._timestamps: collections.deque = collections.deque()

    def acquire(self) -> None:
        """
        Wait if necessary to ensure the request rate stays within configured limits.
        """
        max_rpm = getattr(settings, "gemini_max_requests_per_minute", 5)
        try:
            max_rpm = int(max_rpm)
        except (ValueError, TypeError):
            max_rpm = 5

        if max_rpm <= 0:
            return

        while True:
            wait_time = 0.0
            with self._lock:
                now = time.monotonic()
                while self._timestamps and (now - self._timestamps[0]) >= self._window_seconds:
                    self._timestamps.popleft()

                if len(self._timestamps) < max_rpm:
                    self._timestamps.append(now)
                    return

                oldest = self._timestamps[0]
                wait_time = max(0.05, (oldest + self._window_seconds) - now + 0.05)

            if wait_time > 0:
                logger.info(
                    "Gemini rate limiter: throttling request for %.2fs to respect %d req/min limit",
                    wait_time,
                    max_rpm,
                )
                time.sleep(wait_time)


# Global singleton rate limiter
_gemini_rate_limiter = GeminiRateLimiter()


# ============================================================================
# 5. AI CLASSIFIER SERVICE
# ============================================================================

class AIClassifier:
    """
    Google Gemini AI transaction classification service.
    Acts as a controlled fallback when deterministic matching (rules, history, merchants) cannot
    confidently classify a transaction.
    """

    @classmethod
    def get_client(cls) -> Optional[genai.Client]:
        """Initialize Google GenAI Client with server-side configured API key."""
        api_key = settings.gemini_api_key or os.getenv("GEMINI_API_KEY")
        if not api_key or not api_key.strip():
            return None
        return genai.Client(api_key=api_key.strip())

    @classmethod
    def get_status(cls) -> Dict[str, Any]:
        """Return safe AI status for health / settings without exposing API keys."""
        api_key = settings.gemini_api_key or os.getenv("GEMINI_API_KEY")
        is_configured = bool(api_key and len(api_key.strip()) > 0)
        return {
            "enabled": bool(settings.gemini_classification_enabled),
            "provider": "Gemini",
            "model": settings.gemini_model,
            "configured": is_configured,
            "status": "Connected" if is_configured else "Not Configured",
            "ai_fallback": "Enabled" if settings.gemini_classification_enabled else "Disabled",
        }

    @classmethod
    def prepare_input(
        cls,
        transaction_date: str,
        direction: str,
        amount: str,
        currency: str,
        description: str,
        transaction_type: Optional[str] = None,
        normalized_description: Optional[str] = None,
        bank_name: Optional[str] = None,
        allowed_coa: Optional[List[Dict[str, str]]] = None,
        known_merchant_matches: Optional[List[str]] = None,
        historical_candidates: Optional[List[Dict[str, Any]]] = None,
    ) -> Dict[str, Any]:
        """Prepare minimal sanitized input for Gemini classification."""
        return {
            "transaction_date": str(transaction_date),
            "direction": str(direction).upper(),
            "amount": str(amount),
            "currency": currency or "LKR",
            "transaction_type": transaction_type or "Transfer",
            "description": description or "",
            "normalized_description": normalized_description or (description or "").strip().upper(),
            "bank_name": bank_name or "Commercial Bank",
            "known_merchant_matches": known_merchant_matches or [],
            "historical_candidates": historical_candidates or [],
            "allowed_chart_of_accounts": allowed_coa or [],
        }

    @classmethod
    def classify_payload(
        cls,
        payload: Dict[str, Any],
        client_override: Optional[genai.Client] = None,
    ) -> Optional[GeminiClassificationResult]:
        """
        Call Gemini structured classification with conservative retries and timeout protection.
        Returns validated GeminiClassificationResult or None on failure.
        """
        if not settings.gemini_classification_enabled:
            logger.info("Gemini classification is disabled in configuration.")
            return None

        client = client_override or cls.get_client()
        if not client:
            logger.warning("Gemini client could not be initialized (no API key configured).")
            return None

        allowed_coa_list = payload.get("allowed_chart_of_accounts", [])
        allowed_codes = {acc["code"] for acc in allowed_coa_list if "code" in acc}

        prompt = (
            f"Analyze and classify this bank transaction into structured accounting format.\n"
            f"Allowed Chart of Accounts for this company:\n{allowed_coa_list}\n\n"
            f"Transaction details:\n"
            f"Date: {payload.get('transaction_date')}\n"
            f"Direction: {payload.get('direction')}\n"
            f"Amount: {payload.get('amount')} {payload.get('currency')}\n"
            f"Type: {payload.get('transaction_type')}\n"
            f"Raw Description: {payload.get('description')}\n"
            f"Bank Name: {payload.get('bank_name')}\n"
        )

        timeout_sec = getattr(settings, "gemini_timeout_seconds", 60)
        timeout_ms = int(timeout_sec * 1000)

        config = types.GenerateContentConfig(
            system_instruction=SYSTEM_INSTRUCTION,
            response_mime_type="application/json",
            response_schema=GeminiClassificationResult,
            temperature=0.1,
            http_options=types.HttpOptions(timeout=timeout_ms),
        )

        max_retries = 2
        last_error = None

        for attempt in range(max_retries + 1):
            try:
                # Proactively pace requests to configured rate limit
                _gemini_rate_limiter.acquire()

                logger.info(
                    "Gemini classification request: attempt=%d/%d model=%s timeout=%ss (%dms)",
                    attempt + 1,
                    max_retries + 1,
                    settings.gemini_model,
                    timeout_sec,
                    timeout_ms,
                )

                response = client.models.generate_content(
                    model=settings.gemini_model,
                    contents=prompt,
                    config=config,
                )

                if not response or not response.text:
                    raise ValueError("Gemini returned empty response text.")

                # Validate structured response
                result = GeminiClassificationResult.model_validate_json(response.text)

                # Validate suggested COA code against the company's allowed list
                if result.suggested_coa_code and result.suggested_coa_code not in allowed_codes:
                    logger.warning(
                        f"Gemini suggested unallowed COA code '{result.suggested_coa_code}'. Discarding suggested COA code."
                    )
                    result.suggested_coa_code = None

                # Safety check: Force review for risky/ambiguous categories regardless of score
                if is_risky_or_ambiguous(result.classification, result.reason):
                    result.requires_review = True

                # Confidence policy enforcement
                if result.confidence < 90:
                    result.requires_review = True

                logger.info(
                    "Gemini classification succeeded: model=%s attempt=%d/%d classification=%s",
                    settings.gemini_model,
                    attempt + 1,
                    max_retries + 1,
                    result.classification,
                )
                return result

            except APIError as api_err:
                last_error = api_err
                status_code = getattr(api_err, "code", None) or getattr(api_err, "status_code", None) or 0
                err_text = f"{getattr(api_err, 'message', '')} {str(api_err)}".upper()
                if not status_code:
                    if "RESOURCE_EXHAUSTED" in err_text or "429" in err_text:
                        status_code = 429
                    elif "UNAVAILABLE" in err_text or "503" in err_text:
                        status_code = 503
                    elif "INVALID_ARGUMENT" in err_text or "400" in err_text:
                        status_code = 400
                    elif "PERMISSION_DENIED" in err_text or "403" in err_text:
                        status_code = 403
                    elif "NOT_FOUND" in err_text or "404" in err_text:
                        status_code = 404
                    elif "UNAUTHENTICATED" in err_text or "401" in err_text:
                        status_code = 401

                # Never retry non-retryable client errors (400, 401, 403, 404, 422)
                if status_code in NON_RETRYABLE_STATUS_CODES or (400 <= status_code < 500 and status_code != 429):
                    logger.error(
                        "Permanent Gemini API error: status=%s attempt=%d/%d - non-retryable",
                        status_code,
                        attempt + 1,
                        max_retries + 1,
                    )
                    break

                # 429 RESOURCE_EXHAUSTED: inspect retryDelay, Retry-After header, or safe fallback
                if status_code == 429:
                    extracted_delay = _extract_retry_delay(api_err)
                    base_delay = extracted_delay if (extracted_delay is not None and extracted_delay > 0) else 25.0
                    jitter = round(random.uniform(0.5, 2.0), 2)
                    delay = base_delay + jitter
                    logger.warning(
                        "Gemini temporary error: status=429 attempt=%d/%d retry_in=%.1fs",
                        attempt + 1,
                        max_retries + 1,
                        delay,
                    )
                    if attempt < max_retries:
                        time.sleep(delay)
                        continue
                    break

                # 503 UNAVAILABLE, 500, 502, 504: exponential backoff (~2s, ~5s + jitter)
                if status_code in RETRYABLE_STATUS_CODES or status_code >= 500:
                    base_delay = 2.0 if attempt == 0 else 5.0
                    jitter = round(random.uniform(0.1, 0.5), 2)
                    delay = base_delay + jitter
                    logger.warning(
                        "Gemini temporary error: status=%s attempt=%d/%d retry_in=%.1fs",
                        status_code,
                        attempt + 1,
                        max_retries + 1,
                        delay,
                    )
                    if attempt < max_retries:
                        time.sleep(delay)
                        continue
                    break

                # Unexpected API error fallback
                logger.warning(
                    "Unexpected Gemini API error: status=%s attempt=%d/%d",
                    status_code,
                    attempt + 1,
                    max_retries + 1,
                )
                if attempt < max_retries:
                    time.sleep(2.0 + round(random.uniform(0.1, 0.5), 2))
                    continue
                break

            except Exception as exc:
                last_error = exc
                base_delay = 2.0 if attempt == 0 else 5.0
                jitter = round(random.uniform(0.1, 0.5), 2)
                delay = base_delay + jitter
                logger.warning(
                    "Gemini temporary error: status=NETWORK_TIMEOUT attempt=%d/%d retry_in=%.1fs",
                    attempt + 1,
                    max_retries + 1,
                    delay,
                )
                if attempt < max_retries:
                    time.sleep(delay)
                    continue
                break

        logger.error(
            "Gemini classification failed after %d attempts. Escalating to Review Queue.",
            max_retries + 1,
        )
        return None
