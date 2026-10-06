import os
import time
import logging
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
# 4. AI CLASSIFIER SERVICE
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

        timeout_sec = getattr(settings, "gemini_timeout_seconds", 20)
        config = types.GenerateContentConfig(
            system_instruction=SYSTEM_INSTRUCTION,
            response_mime_type="application/json",
            response_schema=GeminiClassificationResult,
            temperature=0.1,
            http_options=types.HttpOptions(timeout=timeout_sec),
        )

        max_retries = 2
        last_error = None

        for attempt in range(max_retries + 1):
            try:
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

                return result

            except APIError as api_err:
                last_error = api_err
                status_code = getattr(api_err, "code", 0)
                # Never retry client errors (400, 401, 403, 404)
                if status_code in (400, 401, 403, 404):
                    logger.error(f"Permanent Gemini API error (status {status_code}): {api_err.message}")
                    break
                logger.warning(f"Transient Gemini API error (attempt {attempt + 1}/{max_retries + 1}): {api_err}")
                if attempt < max_retries:
                    time.sleep(0.5 * (2 ** attempt))

            except Exception as exc:
                last_error = exc
                logger.warning(f"Error during Gemini classification (attempt {attempt + 1}/{max_retries + 1}): {exc}")
                if attempt < max_retries:
                    time.sleep(0.5 * (2 ** attempt))

        logger.error(f"Gemini classification failed after {max_retries + 1} attempts. Last error: {last_error}")
        return None
