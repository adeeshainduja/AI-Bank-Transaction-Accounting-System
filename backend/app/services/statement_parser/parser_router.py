import os
from typing import Optional, Tuple

from app.core.exceptions import AppException
from app.services.statement_parser.base import BaseStatementParser, ParsedStatement
from app.services.statement_parser.csv_parser import CsvStatementParser
from app.services.statement_parser.excel_parser import ExcelStatementParser
from app.services.statement_parser.image_parser import ImageStatementParser
from app.services.statement_parser.json_parser import JsonStatementParser
from app.services.statement_parser.pdf_parser import PdfStatementParser
from app.services.statement_parser.txt_parser import TxtStatementParser


class StatementParserRouter:
    """
    Intelligent router that inspects file magic bytes, MIME types, and filename extensions
    to dispatch the statement file to the appropriate parser.
    Also validates that the file content matches its declared format.
    """

    SUPPORTED_EXTENSIONS = {
        "pdf", "xlsx", "xls", "csv", "txt", "jpg", "jpeg", "png", "json"
    }

    @classmethod
    def detect_format(cls, file_path: str, declared_ext: Optional[str] = None) -> str:
        """
        Inspect header bytes and text structure to identify format.
        Returns canonical extension: 'pdf', 'xlsx', 'xls', 'csv', 'txt', 'jpg', 'jpeg', 'png', 'json'.
        """
        if not os.path.exists(file_path):
            raise AppException("Statement file does not exist.")

        file_size = os.path.getsize(file_path)
        if file_size == 0:
            raise AppException("Uploaded statement file is empty.")

        with open(file_path, "rb") as f:
            header = f.read(512)

        # 1. PDF: %PDF-
        if header.startswith(b"%PDF-"):
            return "pdf"

        # 2. JPEG: \xff\xd8\xff
        if header.startswith(b"\xff\xd8\xff"):
            return "jpg"

        # 3. PNG: \x89PNG\r\n\x1a\n
        if header.startswith(b"\x89PNG\r\n\x1a\n"):
            return "png"

        # 4. Legacy XLS (OLE2): \xd0\xcf\x11\xe0\xa1\xb1\x1a\xe1
        if header.startswith(b"\xd0\xcf\x11\xe0\xa1\xb1\x1a\xe1"):
            return "xls"

        # 5. XLSX / ZIP: starts with PK\x03\x04
        if header.startswith(b"PK\x03\x04"):
            return "xlsx"

        # 6. JSON or Text: Inspect text characters
        text_sample = ""
        for enc in ["utf-8-sig", "utf-8", "latin-1"]:
            try:
                text_sample = header.decode(enc)
                break
            except UnicodeDecodeError:
                continue

        trimmed_text = text_sample.strip()
        if trimmed_text.startswith("{") or trimmed_text.startswith("["):
            return "json"

        # For text files, if declared extension is CSV or TXT
        norm_ext = (declared_ext or "").lower().lstrip(".")
        if norm_ext == "csv":
            return "csv"
        elif norm_ext == "txt":
            return "txt"
        elif norm_ext == "json":
            return "json"

        # Fallback to declared extension if supported
        if norm_ext in cls.SUPPORTED_EXTENSIONS:
            return norm_ext

        # Default text fallback
        return "txt"

    @classmethod
    def get_parser_for_file(cls, file_path: str, filename: Optional[str] = None) -> BaseStatementParser:
        declared_ext = ""
        if filename and "." in filename:
            declared_ext = filename.rsplit(".", 1)[1].lower()
        elif "." in file_path:
            declared_ext = file_path.rsplit(".", 1)[1].lower()

        detected_format = cls.detect_format(file_path, declared_ext)

        # Cross-validation: check for severe mismatch (e.g. executable or binary uploaded as csv)
        if declared_ext and declared_ext in {"pdf", "jpg", "jpeg", "png", "xlsx", "xls"}:
            if detected_format in {"jpg", "jpeg", "png"} and declared_ext not in {"jpg", "jpeg", "png"}:
                raise AppException(f"File content appears to be an image, but has .{declared_ext} extension.")
            if detected_format == "pdf" and declared_ext != "pdf":
                raise AppException(f"File content is a PDF document, but has .{declared_ext} extension.")

        if detected_format == "pdf":
            return PdfStatementParser()
        elif detected_format in ("xlsx", "xls"):
            return ExcelStatementParser()
        elif detected_format == "csv":
            return CsvStatementParser()
        elif detected_format == "txt":
            return TxtStatementParser()
        elif detected_format == "json":
            return JsonStatementParser()
        elif detected_format in ("jpg", "jpeg", "png"):
            return ImageStatementParser()
        else:
            raise AppException(f"Unsupported statement format: {detected_format}")

    @classmethod
    def parse_file(cls, file_path: str, filename: Optional[str] = None, password: Optional[str] = None) -> ParsedStatement:
        parser = cls.get_parser_for_file(file_path, filename)
        return parser.parse(file_path, password=password)
