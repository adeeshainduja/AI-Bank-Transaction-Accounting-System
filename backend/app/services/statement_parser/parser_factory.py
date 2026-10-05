from typing import Optional
from app.core.exceptions import AppException
from app.services.statement_parser.base import BaseStatementParser
from app.services.statement_parser.csv_parser import CsvStatementParser
from app.services.statement_parser.excel_parser import ExcelStatementParser
from app.services.statement_parser.pdf_parser import PdfStatementParser


class ParserFactory:
    @staticmethod
    def get_parser(file_extension: str) -> BaseStatementParser:
        ext = file_extension.lower().lstrip(".")
        if ext in ("csv", "txt"):
            return CsvStatementParser()
        elif ext in ("xlsx", "xls"):
            return ExcelStatementParser()
        elif ext == "pdf":
            return PdfStatementParser()
        else:
            raise AppException(f"Unsupported statement file format: .{ext}")
