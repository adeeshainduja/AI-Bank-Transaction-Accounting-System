"""
Test script for Google Gemini AI transaction classification fallback.
Uses synthetic bank transaction data without production records.
"""

import os
import sys

# Ensure backend root is in PYTHONPATH
sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), "..")))

from app.core.config import settings
from app.services.ai_classifier import AIClassifier, GeminiClassificationResult


def run_synthetic_test():
    print("=" * 65)
    print("AI Bank Transaction Accounting System - Gemini Classifier Test")
    print("=" * 65)

    status = AIClassifier.get_status()
    print(f"Provider:        {status['provider']}")
    print(f"Model:           {status['model']}")
    print(f"Status:          {status['status']}")
    print(f"AI Fallback:     {status['ai_fallback']}")
    print("-" * 65)

    # Synthetic ambiguous incoming transaction
    synthetic_tx = {
        "transaction_date": "2025-04-01",
        "direction": "IN",
        "amount": "91512.72",
        "currency": "LKR",
        "transaction_type": "Transfer",
        "description": "ERM1279007695",
        "bank_name": "Commercial Bank",
        "allowed_chart_of_accounts": [
            {"code": "1200", "name": "Accounts Receivable", "type": "ASSET"},
            {"code": "1250", "name": "Payment Gateway Clearing", "type": "ASSET"},
            {"code": "2200", "name": "Loans Payable", "type": "LIABILITY"},
            {"code": "3200", "name": "Director Current Account", "type": "EQUITY"},
            {"code": "4200", "name": "Service Revenue", "type": "INCOME"},
            {"code": "6700", "name": "Cloud Hosting", "type": "EXPENSE"},
        ],
    }

    print(f"Synthetic Input:")
    print(f"  Description:  {synthetic_tx['description']}")
    print(f"  Direction:    {synthetic_tx['direction']}")
    print(f"  Amount:       {synthetic_tx['amount']} {synthetic_tx['currency']}")
    print("-" * 65)

    client = AIClassifier.get_client()
    if not client:
        print("[NOTICE] GEMINI_API_KEY is not configured in environment.")
        print("Demonstrating structured schema validation on expected synthetic model output:")
        mock_output = GeminiClassificationResult(
            classification="UNKNOWN_INCOMING",
            normalized_merchant=None,
            contact_type=None,
            suggested_coa_code=None,
            confidence=25,
            requires_review=True,
            reason="Reference-only incoming transfer has insufficient context to determine its accounting purpose.",
        )
        print(f"Classification:  {mock_output.classification}")
        print(f"COA suggestion:  {mock_output.suggested_coa_code or 'None'}")
        print(f"Confidence:      {mock_output.confidence}%")
        print(f"Requires review: {mock_output.requires_review}")
        print(f"Reason:          {mock_output.reason}")
    else:
        print("Calling live Gemini API with structured output schema...")
        result = AIClassifier.classify_payload(synthetic_tx)
        if result:
            print(f"Classification:  {result.classification}")
            print(f"COA suggestion:  {result.suggested_coa_code or 'None'}")
            print(f"Confidence:      {result.confidence}%")
            print(f"Requires review: {result.requires_review}")
            print(f"Reason:          {result.reason}")
        else:
            print("[ERROR] Gemini API call returned None.")

    print("=" * 65)


if __name__ == "__main__":
    run_synthetic_test()
