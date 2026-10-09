import os
from decimal import Decimal
from typing import List, Optional

from app.core.enums import Direction
from app.core.exceptions import AppException
from app.services.statement_parser.base import BaseStatementParser, ParsedStatement, ParsedTransaction
from app.services.statement_parser.common import post_process_statement


class ImageStatementParser(BaseStatementParser):
    """
    Parser for image-based bank statements (JPG, JPEG, PNG) and scanned image documents.
    Validates file headers and attempts structured parsing.
    If OCR / text extraction cannot reliably produce valid financial records,
    raises a clear, actionable user-facing message.
    """

    RELIABLE_OCR_AVAILABLE = False  # Set to True when pytesseract / Vision OCR pipeline is configured

    def parse(self, file_path: str, password: Optional[str] = None) -> ParsedStatement:
        if not os.path.exists(file_path):
            raise AppException("The statement image file does not exist.")

        file_size = os.path.getsize(file_path)
        if file_size == 0:
            raise AppException("The statement image file is empty.")

        # Validate image headers
        self._validate_image_signature(file_path)

        # Attempt extraction if OCR pipeline is available
        if self.RELIABLE_OCR_AVAILABLE:
            stmt = self._attempt_ocr_extraction(file_path)
            if stmt and stmt.transactions:
                return post_process_statement(stmt)

        # In environments without configured OCR or where extraction is unverified:
        raise AppException(
            "Statement image could not be reliably parsed. Please upload a clearer image or another statement format."
        )

    def _validate_image_signature(self, file_path: str) -> None:
        """Verify image header bytes."""
        try:
            with open(file_path, "rb") as f:
                header = f.read(16)
        except Exception as e:
            raise AppException(f"Failed to read image file: {str(e)}")

        is_jpeg = header.startswith(b"\xff\xd8\xff")
        is_png = header.startswith(b"\x89PNG\r\n\x1a\n")

        if not (is_jpeg or is_png):
            raise AppException(
                "Invalid image format. Supported image types are JPG, JPEG, and PNG."
            )

    def _attempt_ocr_extraction(self, file_path: str) -> Optional[ParsedStatement]:
        """Placeholder for OCR extraction integration."""
        return None
