from fastapi import APIRouter
from app.services.ai_classifier import AIClassifier

router = APIRouter(prefix="/ai", tags=["AI Intelligence"])


@router.get("/status", summary="Get current AI provider and configuration status")
def get_ai_status():
    """
    Return safe AI intelligence status without exposing secret API keys.
    Used by dashboard, settings, and health monitoring interfaces.
    """
    return AIClassifier.get_status()
